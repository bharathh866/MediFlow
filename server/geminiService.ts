import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  BillLineItem,
  ClaimRecord,
  ClauseEvaluation,
  DocType,
  LosAssessment,
  LosGuidelineRule,
  PatientPlainSummary,
  PolicyClauseRule,
} from '../src/types.ts';

function getAiClient(apiVersion?: 'v1' | 'v1beta'): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('high demand');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 800));
    }
  }
  throw lastError;
}

async function generateJsonWithFallback(
  ai: GoogleGenAI,
  contents: unknown,
  config: Record<string, unknown>
) {
  try {
    return await withTransientRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contents as never,
        config: {
          ...config,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const shouldFallback =
      msg.includes('503') ||
      msg.includes('UNAVAILABLE') ||
      msg.includes('429') ||
      msg.includes('high demand');
    if (!shouldFallback) {
      throw err;
    }
    return await withTransientRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: contents as never,
        config,
      })
    );
  }
}

export interface ExtractedDocumentResult {
  docType: DocType;
  ocrConfidence: number;
  rawSummary: string;
  patientName?: string;
  patientAge?: number;
  patientGender?: string;
  hospitalName?: string;
  diagnosis?: string;
  icd10Code?: string;
  procedureName?: string;
  admissionDate?: string;
  dischargeDate?: string;
  roomCategory?: string;
  doctorName?: string;
  medications: string[];
  extractedLineItems: Array<{
    description: string;
    category: BillLineItem['category'];
    billedAmount: number;
  }>;
}

export async function extractClaimDocument(params: {
  base64Data?: string;
  mimeType?: string;
  rawText?: string;
  hintDocType?: string;
}): Promise<ExtractedDocumentResult> {
  const ai = getAiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.base64Data && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.base64Data,
      },
    });
  }

  parts.push({
    text: `You are a medical claims Vision OCR & extraction specialist.
Inspect the provided hospital document (which may be a handwritten doctor's prescription, scanned itemized bill, discharge summary, diagnostic report, or policy schedule) and extract every visible structured field accurately.
${params.hintDocType ? `Document type hint: ${params.hintDocType}` : ''}
${params.rawText ? `Additional raw text provided:\n${params.rawText}` : ''}

Rules:
- Preserve exact Indian Rupee (INR) or stated amounts if shown on bills.
- If dates are visible, normalize to YYYY-MM-DD when possible.
- Assign a realistic ocrConfidence (0 to 100) reflecting handwriting clarity / legibility.
- For itemized bills, extract each line item with a valid category from: "Room & Nursing", "ICU / CCU", "Surgery / Procedure", "Implant / Prosthetic", "Diagnostics & Labs", "Pharmacy & Drugs", "Consumables & PPE".`,
  });

  const response = await generateJsonWithFallback(ai, { parts }, {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        docType: {
          type: Type.STRING,
          description:
            'One of: Handwritten Prescription, Itemized Bill, Discharge Summary, Diagnostic Report, Policy Schedule',
        },
        ocrConfidence: { type: Type.INTEGER },
        rawSummary: { type: Type.STRING },
        patientName: { type: Type.STRING },
        patientAge: { type: Type.INTEGER },
        patientGender: { type: Type.STRING },
        hospitalName: { type: Type.STRING },
        diagnosis: { type: Type.STRING },
        icd10Code: { type: Type.STRING },
        procedureName: { type: Type.STRING },
        admissionDate: { type: Type.STRING },
        dischargeDate: { type: Type.STRING },
        roomCategory: { type: Type.STRING },
        doctorName: { type: Type.STRING },
        medications: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        extractedLineItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              description: { type: Type.STRING },
              category: { type: Type.STRING },
              billedAmount: { type: Type.NUMBER },
            },
            required: ['description', 'category', 'billedAmount'],
          },
        },
      },
      required: ['docType', 'ocrConfidence', 'rawSummary', 'medications', 'extractedLineItems'],
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as ExtractedDocumentResult;
  return {
    docType: (parsed.docType as DocType) || 'Handwritten Prescription',
    ocrConfidence: Math.min(100, Math.max(0, Number(parsed.ocrConfidence) || 85)),
    rawSummary: parsed.rawSummary || 'Document parsed by ClearWard Vision OCR.',
    patientName: parsed.patientName,
    patientAge: parsed.patientAge,
    patientGender: parsed.patientGender,
    hospitalName: parsed.hospitalName,
    diagnosis: parsed.diagnosis,
    icd10Code: parsed.icd10Code,
    procedureName: parsed.procedureName,
    admissionDate: parsed.admissionDate,
    dischargeDate: parsed.dischargeDate,
    roomCategory: parsed.roomCategory,
    doctorName: parsed.doctorName,
    medications: Array.isArray(parsed.medications) ? parsed.medications : [],
    extractedLineItems: Array.isArray(parsed.extractedLineItems) ? parsed.extractedLineItems : [],
  };
}

export interface FullAuditResult {
  missingDocuments: string[];
  clauseEvaluations: ClauseEvaluation[];
  losAssessment: LosAssessment;
  billItems: BillLineItem[];
  claimedAmount: number;
  admissibleAmount: number;
  estimatedPatientOwed: number;
  aiConfidence: number;
  aiRecommendation: 'Approve' | 'Human Review' | 'Query' | 'Reject';
  pendingAction: string;
  delayReason: string;
  patientPlainSummary: PatientPlainSummary;
}

export async function runFullClaimAudit(
  claim: ClaimRecord,
  policyClauses: PolicyClauseRule[],
  losGuidelines: LosGuidelineRule[]
): Promise<FullAuditResult> {
  const ai = getAiClient();

  const prompt = `You are ClearWard's Senior Medical Claims Adjudication & Audit Copilot.
Audit the following cashless hospitalization claim against the Policy Clauses and Clinical Length-of-Stay (LOS) Guideline Table.

CLAIM SNAPSHOT:
- Claim Number: ${claim.claimNumber}
- Patient: ${claim.patientName}, ${claim.patientAge}y ${claim.patientGender}
- Plan: ${claim.planName} | Network Status: ${claim.networkStatus} | Room Cap/Day: ₹${claim.policyRoomCapPerDay} | Co-Pay: ${claim.coPayPercent}%
- Hospital: ${claim.hospitalName} | Room Occupied: ${claim.roomCategory}
- Diagnosis: ${claim.diagnosis} (${claim.icd10Code}) | Procedure: ${claim.procedureName}
- Stay: ${claim.admissionDate} to ${claim.dischargeDate} (${claim.stayDays} days)
- Uploaded Documents (${claim.documents.length}):
${claim.documents
  .map(
    (d) =>
      `  * [${d.docType}] ${d.fileName} (OCR ${d.ocrConfidence}%): ${d.rawSummary} | Fields: ${JSON.stringify(d.extractedFields)}`
  )
  .join('\n')}
- Itemized Bill Lines (${claim.billItems.length}):
${claim.billItems
  .map((b) => `  * ${b.id}: ${b.description} [${b.category}] — Billed ₹${b.billedAmount}`)
  .join('\n')}

POLICY CLAUSES CATALOG:
${policyClauses
  .map((c) => `- ${c.clauseId} (${c.title}): ${c.citationText} | Cap: ${c.standardCap}`)
  .join('\n')}

CLINICAL LOS GUIDELINE TABLE:
${losGuidelines
  .map(
    (g) =>
      `- ${g.id} | ${g.diagnosisGroup} (${g.icd10Range}): Expected ${g.expectedMinDays}-${g.expectedMaxDays} days (ICU max ${g.icuAllowedDays}). Extension Criteria: ${g.extensionCriteria}`
  )
  .join('\n')}

INSTRUCTIONS:
1. Check required documents ("Handwritten Prescription", "Itemized Bill", "Discharge Summary", "Diagnostic Report", "Policy Schedule"). List genuinely missing critical documents in missingDocuments (be accurate to the uploaded docs list above, and do not mark documents already uploaded as missing).
2. Audit every bill item for "Duplicate", "Inflated Tariff", "Non-Medical Consumable", "Mismatch", or "Valid". Compute tariffCap and admissibleAmount conservatively per the policy clauses (e.g. Clause 4.2(b) room rent cap, Clause 4.5 PPE/consumables exclusion, Clause 5.1 implant cap, Clause 5.3 co-pay).
3. Validate stayDays (${claim.stayDays}) against the best-matching LOS guideline row.
4. Cite exact Clause IDs (e.g., "Clause 4.2(b)") in clauseEvaluations.
5. Set aiRecommendation:
   - "Query" if critical documents are missing
   - "Human Review" if aiConfidence < 80 OR any billing anomaly / LOS exceedance exists
   - "Approve" only if packet is complete, LOS is within guideline, and confidence >= 85
6. Write warm, plain-language patientPlainSummary explaining what is covered, what the patient owes, what is missing, and the next step.`;

  const response = await generateJsonWithFallback(ai, prompt, {
    responseMimeType: 'application/json',
    responseSchema: {
        type: Type.OBJECT,
        properties: {
          missingDocuments: { type: Type.ARRAY, items: { type: Type.STRING } },
          clauseEvaluations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                clauseId: { type: Type.STRING },
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                status: { type: Type.STRING },
                citationText: { type: Type.STRING },
                explanation: { type: Type.STRING },
                deductionAmount: { type: Type.NUMBER },
              },
              required: [
                'clauseId',
                'title',
                'category',
                'status',
                'citationText',
                'explanation',
                'deductionAmount',
              ],
            },
          },
          losAssessment: {
            type: Type.OBJECT,
            properties: {
              guidelineId: { type: Type.STRING },
              diagnosisGroup: { type: Type.STRING },
              actualDays: { type: Type.NUMBER },
              expectedMinDays: { type: Type.NUMBER },
              expectedMaxDays: { type: Type.NUMBER },
              status: { type: Type.STRING },
              clinicalJustificationRequired: { type: Type.BOOLEAN },
              explanation: { type: Type.STRING },
            },
            required: [
              'guidelineId',
              'diagnosisGroup',
              'actualDays',
              'expectedMinDays',
              'expectedMaxDays',
              'status',
              'clinicalJustificationRequired',
              'explanation',
            ],
          },
          billItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                description: { type: Type.STRING },
                category: { type: Type.STRING },
                billedAmount: { type: Type.NUMBER },
                tariffCap: { type: Type.NUMBER },
                admissibleAmount: { type: Type.NUMBER },
                anomalyType: { type: Type.STRING },
                anomalyReason: { type: Type.STRING },
              },
              required: [
                'id',
                'description',
                'category',
                'billedAmount',
                'tariffCap',
                'admissibleAmount',
                'anomalyType',
                'anomalyReason',
              ],
            },
          },
          claimedAmount: { type: Type.NUMBER },
          admissibleAmount: { type: Type.NUMBER },
          estimatedPatientOwed: { type: Type.NUMBER },
          aiConfidence: { type: Type.INTEGER },
          aiRecommendation: { type: Type.STRING },
          pendingAction: { type: Type.STRING },
          delayReason: { type: Type.STRING },
          patientPlainSummary: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              coverageSummary: { type: Type.STRING },
              whatIsCovered: { type: Type.ARRAY, items: { type: Type.STRING } },
              whatYouOwe: { type: Type.STRING },
              missingOrPending: { type: Type.ARRAY, items: { type: Type.STRING } },
              nextStep: { type: Type.STRING },
            },
            required: [
              'headline',
              'coverageSummary',
              'whatIsCovered',
              'whatYouOwe',
              'missingOrPending',
              'nextStep',
            ],
          },
        },
        required: [
          'missingDocuments',
          'clauseEvaluations',
          'losAssessment',
          'billItems',
          'claimedAmount',
          'admissibleAmount',
          'estimatedPatientOwed',
          'aiConfidence',
          'aiRecommendation',
          'pendingAction',
          'delayReason',
          'patientPlainSummary',
        ],
      },
    });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as FullAuditResult;
  return parsed;
}

export async function transcribeAudioQuery(
  base64Audio: string,
  mimeType: string
): Promise<string> {
  const cleanMimeType = mimeType.split(';')[0].trim() || 'audio/webm';
  const audioContents = {
    parts: [
      {
        inlineData: {
          mimeType: cleanMimeType,
          data: base64Audio,
        },
      },
      {
        text: 'Transcribe this patient or family member voice query accurately in the spoken language. Return only the spoken words.',
      },
    ],
  };

  const betaAi = getAiClient('v1beta');
  try {
    const response = await withTransientRetry(() =>
      betaAi.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: audioContents,
      })
    );
    return (response.text ?? '').trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const shouldFallback =
      msg.includes('404') ||
      msg.includes('NOT_FOUND') ||
      msg.includes('not found') ||
      msg.includes('503') ||
      msg.includes('UNAVAILABLE');
    if (!shouldFallback) {
      throw err;
    }
    const defaultAi = getAiClient();
    try {
      const fallbackResponse = await withTransientRetry(() =>
        defaultAi.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: audioContents,
        })
      );
      return (fallbackResponse.text ?? '').trim();
    } catch {
      const liteResponse = await withTransientRetry(() =>
        defaultAi.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: audioContents,
        })
      );
      return (liteResponse.text ?? '').trim();
    }
  }
}

export async function answerPatientClaimQuery(
  claim: ClaimRecord,
  question: string,
  language: string
): Promise<{ answerText: string; citedClauses: string[] }> {
  const ai = getAiClient();

  const prompt = `You are ClearWard's compassionate, plain-language Patient Claim Status Copilot.
Answer the patient's or family member's question in ${language} using ONLY the verified facts of their claim below.
Keep the answer concise (3–5 clear sentences), avoid medical/insurance jargon, state who currently holds the claim (${claim.currentOwner}), any delay reason, what is covered (₹${claim.admissibleAmount.toLocaleString('en-IN')}) vs. patient share (₹${claim.estimatedPatientOwed.toLocaleString('en-IN')}), and cite relevant policy clauses.

CLAIM DATA:
- Claim Number: ${claim.claimNumber}
- Patient: ${claim.patientName} | Diagnosis: ${claim.diagnosis}
- Status: ${claim.status} | Current Owner: ${claim.currentOwner}
- Pending Action: ${claim.pendingAction}
- Delay Reason: ${claim.delayReason}
- Total Bill: ₹${claim.claimedAmount} | Covered by Insurance: ₹${claim.admissibleAmount} | Patient Share: ₹${claim.estimatedPatientOwed}
- Missing Documents: ${claim.missingDocuments.length ? claim.missingDocuments.join(', ') : 'None'}
- Evaluated Clauses: ${claim.clauseEvaluations.map((c) => `${c.clauseId} (${c.status}): ${c.explanation}`).join(' | ')}

PATIENT QUESTION:
"${question}"`;

  const requestConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        answerText: { type: Type.STRING },
        citedClauses: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['answerText', 'citedClauses'],
    },
  };

  let response;
  try {
    response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: requestConfig,
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
      response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: requestConfig,
        })
      );
    } else {
      throw err;
    }
  }

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    answerText: string;
    citedClauses: string[];
  };
  return {
    answerText: parsed.answerText || claim.patientPlainSummary.headline,
    citedClauses: Array.isArray(parsed.citedClauses) ? parsed.citedClauses : [],
  };
}

export async function synthesizeSpeechResponse(
  text: string,
  language: string
): Promise<string | null> {
  const betaAi = getAiClient('v1beta');
  try {
    const response = await withTransientRetry(() =>
      betaAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: `Calm, clear, reassuring hospital claim coordinator speaking in ${language}`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      })
    );
    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
    return base64Audio;
  } catch (err) {
    console.warn('[ClearWard TTS] Speech synthesis fallback:', err instanceof Error ? err.message : err);
    return null;
  }
}
