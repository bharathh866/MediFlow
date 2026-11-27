import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { dbStore } from './server/db.ts';
import {
  answerPatientClaimQuery,
  extractClaimDocument,
  runFullClaimAudit,
  synthesizeSpeechResponse,
  transcribeAudioQuery,
} from './server/geminiService.ts';
import {
  AuditEvent,
  BillLineItem,
  ClaimDocument,
  ClaimRecord,
  ClaimStatus,
  DocType,
} from './src/types.ts';

const PORT = 3000;
const SAMPLES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'audio/webm',
  'audio/wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

function resolveSafeSampleImage(samplePath: string): { buffer: Buffer; mimeType: string; fileName: string } | null {
  const fileName = path.basename(samplePath);
  const resolved = path.resolve(SAMPLES_DIR, fileName);
  if (!resolved.startsWith(SAMPLES_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const buffer = fs.readFileSync(resolved);
  const ext = path.extname(resolved).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return { buffer, mimeType, fileName };
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Unexpected server error';
}

function computeStayDays(admissionDate?: string, dischargeDate?: string): number {
  if (!admissionDate || !dischargeDate) return 2;
  const start = new Date(admissionDate);
  const end = new Date(dischargeDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 2;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff);
}

async function startServer() {
  await dbStore.init();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const status = dbStore.getStatus();
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    res.json({
      ok: true,
      storageMode: status.storageMode,
      dbName: status.dbName,
      hasGeminiKey: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
      mongoNote: status.mongoNote,
    });
  });

  app.get('/api/claims', async (_req: Request, res: Response) => {
    try {
      const claims = await dbStore.listClaims();
      res.json({ claims });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/claims/:id', async (req: Request, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }
      res.json({ claim });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/guidelines', async (_req: Request, res: Response) => {
    try {
      const [policyClauses, losGuidelines] = await Promise.all([
        dbStore.listPolicyClauses(),
        dbStore.listLosGuidelines(),
      ]);
      res.json({ policyClauses, losGuidelines });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/audit-logs', async (req: Request, res: Response) => {
    try {
      const claimId = typeof req.query.claimId === 'string' ? req.query.claimId : undefined;
      const auditEvents = await dbStore.listAuditEvents(claimId);
      res.json({ auditEvents });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Create a brand new claim (supports Vision OCR extraction from uploaded file, sample image, or raw text)
  app.post('/api/claims', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, string | undefined>;
      let base64Data: string | undefined;
      let mimeType: string | undefined;
      let fileName = 'intake_note.txt';
      let previewUrl: string | undefined;
      let sourceType: ClaimDocument['sourceType'] = 'text';

      if (req.file) {
        base64Data = req.file.buffer.toString('base64');
        mimeType = req.file.mimetype;
        fileName = req.file.originalname;
        sourceType = 'image';
        if (mimeType.startsWith('image/')) {
          previewUrl = `data:${mimeType};base64,${base64Data}`;
        }
      } else if (body.samplePath) {
        const sample = resolveSafeSampleImage(body.samplePath);
        if (!sample) {
          res.status(400).json({ error: 'Invalid sample document reference.' });
          return;
        }
        base64Data = sample.buffer.toString('base64');
        mimeType = sample.mimeType;
        fileName = sample.fileName;
        previewUrl = `/src/assets/images/${sample.fileName}`;
        sourceType = 'sample';
      }

      const rawText = body.rawText?.trim();
      const hasDocPayload = Boolean(base64Data || rawText);

      let extracted: Awaited<ReturnType<typeof extractClaimDocument>> | null = null;
      if (hasDocPayload) {
        extracted = await extractClaimDocument({
          base64Data,
          mimeType,
          rawText,
          hintDocType: body.docType,
        });
      }

      const now = new Date().toISOString();
      const claimId = `claim-${Date.now().toString().slice(-6)}`;
      const claimNumber = `CLM-2026-${Math.floor(1000 + Math.random() * 8999)}`;

      const admissionDate =
        body.admissionDate?.trim() || extracted?.admissionDate || '2026-11-25';
      const dischargeDate =
        body.dischargeDate?.trim() || extracted?.dischargeDate || '2026-11-27';
      const stayDays = computeStayDays(admissionDate, dischargeDate);

      const billItems: BillLineItem[] = (extracted?.extractedLineItems ?? []).map((item, idx) => ({
        id: `bi-${claimId}-${idx + 1}`,
        description: item.description,
        category: item.category || 'Consumables & PPE',
        billedAmount: Number(item.billedAmount) || 0,
        tariffCap: Number(item.billedAmount) || 0,
        admissibleAmount: Number(item.billedAmount) || 0,
        anomalyType: 'Valid',
        anomalyReason: 'Extracted during intake; pending AI policy audit.',
      }));

      const totalBilled =
        billItems.reduce((sum, item) => sum + item.billedAmount, 0) ||
        Number(body.estimatedAmount) ||
        45000;

      if (billItems.length === 0) {
        billItems.push({
          id: `bi-${claimId}-1`,
          description: body.procedureName?.trim() || 'Initial Inpatient Admission & Care Estimate',
          category: 'Surgery / Procedure',
          billedAmount: totalBilled,
          tariffCap: totalBilled,
          admissibleAmount: totalBilled,
          anomalyType: 'Valid',
          anomalyReason: 'Initial hospital pre-auth estimate.',
        });
      }

      const docs: ClaimDocument[] = [];
      if (extracted) {
        docs.push({
          id: `doc-${claimId}-1`,
          claimId,
          docType: extracted.docType,
          fileName,
          uploadedAt: now,
          sourceType,
          previewUrl,
          ocrConfidence: extracted.ocrConfidence,
          extractedFields: {
            patientName: extracted.patientName || body.patientName || 'Unknown Patient',
            diagnosis: extracted.diagnosis || body.diagnosis || 'Pending Confirmation',
            doctorName: extracted.doctorName || 'Attending Physician',
            medications: extracted.medications,
          },
          rawSummary: extracted.rawSummary,
        });
      }

      const draftClaim: ClaimRecord = {
        id: claimId,
        claimNumber,
        patientName: body.patientName?.trim() || extracted?.patientName || 'New Cashless Patient',
        patientAge: Number(body.patientAge) || extracted?.patientAge || 45,
        patientGender: body.patientGender?.trim() || extracted?.patientGender || 'Male',
        policyNumber: body.policyNumber?.trim() || 'POL-CW-882310',
        insurerName: body.insurerName?.trim() || 'Apex Health General Insurance',
        planName: 'Shield Prime Family Floater (₹10L)',
        hospitalName:
          body.hospitalName?.trim() || extracted?.hospitalName || 'Metro Heart & Multispecialty Hospital',
        networkStatus: 'Network',
        diagnosis: body.diagnosis?.trim() || extracted?.diagnosis || 'Acute Clinical Evaluation',
        icd10Code: extracted?.icd10Code || 'R69',
        procedureName:
          body.procedureName?.trim() || extracted?.procedureName || 'Inpatient Evaluation & Stabilization',
        admissionDate,
        dischargeDate,
        stayDays,
        roomCategory: extracted?.roomCategory || 'Single Standard AC',
        policyRoomCapPerDay: 8000,
        sumInsured: 1000000,
        claimedAmount: totalBilled,
        admissibleAmount: totalBilled,
        estimatedPatientOwed: 0,
        coPayPercent: 0,
        status: 'AI Triage',
        currentOwner: 'AI Copilot',
        pendingAction: 'Running automated policy, LOS, and billing audit',
        delayReason: 'Initial AI completeness verification in progress.',
        aiConfidence: extracted?.ocrConfidence ?? 80,
        aiRecommendation: 'Human Review',
        missingDocuments: [],
        requiredDocuments: [
          'Handwritten Prescription',
          'Itemized Bill',
          'Discharge Summary',
          'Diagnostic Report',
          'Policy Schedule',
        ],
        documents: docs,
        billItems,
        clauseEvaluations: [],
        losAssessment: {
          guidelineId: 'PENDING',
          diagnosisGroup: body.diagnosis?.trim() || extracted?.diagnosis || 'General Inpatient',
          actualDays: stayDays,
          expectedMinDays: 1,
          expectedMaxDays: 3,
          status: 'within_guideline',
          clinicalJustificationRequired: false,
          explanation: 'Pending clinical guideline matching.',
        },
        patientPlainSummary: {
          headline: 'Your claim packet was received and is being checked by our AI Copilot.',
          coverageSummary: 'We are reviewing your uploaded documents against your policy terms.',
          whatIsCovered: ['Initial inpatient estimate submitted by hospital desk.'],
          whatYouOwe: 'Calculating exact covered vs. non-payable items.',
          missingOrPending: [],
          nextStep: 'Policy and length-of-stay checks will complete shortly.',
        },
        auditTrail: [
          {
            id: `aud-${claimId}-1`,
            claimId,
            claimNumber,
            timestamp: now,
            actorRole: 'Hospital Desk',
            actorName: 'Hospital Intake Coordinator',
            action: extracted
              ? `Created Claim via Vision OCR (${extracted.docType})`
              : 'Created New Cashless Claim',
            rationale: extracted?.rawSummary || 'Submitted initial patient & clinical intake.',
            citedClauses: [],
            newStatus: 'AI Triage',
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      // Immediately run AI audit if we have Gemini configured
      const [clauses, losGuidelines] = await Promise.all([
        dbStore.listPolicyClauses(),
        dbStore.listLosGuidelines(),
      ]);
      const audit = await runFullClaimAudit(draftClaim, clauses, losGuidelines);

      const nextStatus: ClaimStatus =
        audit.missingDocuments.length > 0 && audit.aiRecommendation === 'Query'
          ? 'Query Raised'
          : 'Human Review';

      draftClaim.missingDocuments = audit.missingDocuments;
      draftClaim.clauseEvaluations = audit.clauseEvaluations;
      draftClaim.losAssessment = audit.losAssessment;
      draftClaim.billItems = audit.billItems;
      draftClaim.claimedAmount = audit.claimedAmount;
      draftClaim.admissibleAmount = audit.admissibleAmount;
      draftClaim.estimatedPatientOwed = audit.estimatedPatientOwed;
      draftClaim.aiConfidence = audit.aiConfidence;
      draftClaim.aiRecommendation = audit.aiRecommendation;
      draftClaim.pendingAction = audit.pendingAction;
      draftClaim.delayReason = audit.delayReason;
      draftClaim.patientPlainSummary = audit.patientPlainSummary;
      draftClaim.status = nextStatus;
      draftClaim.currentOwner = nextStatus === 'Query Raised' ? 'Hospital Desk' : 'TPA Reviewer';

      draftClaim.auditTrail.unshift({
        id: `aud-${claimId}-2`,
        claimId,
        claimNumber,
        timestamp: new Date().toISOString(),
        actorRole: 'AI Copilot',
        actorName: 'ClearWard Audit Engine',
        action: `Completed Initial Audit (${audit.aiConfidence}% Confidence)`,
        rationale: audit.pendingAction,
        citedClauses: audit.clauseEvaluations.map((c) => c.clauseId),
        previousStatus: 'AI Triage',
        newStatus: nextStatus,
      });

      await dbStore.insertClaim(draftClaim);
      res.status(201).json({ claim: draftClaim });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Upload & Vision-OCR extract an additional document onto an existing claim
  app.post('/api/claims/:id/documents', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }

      const body = req.body as Record<string, string | undefined>;
      let base64Data: string | undefined;
      let mimeType: string | undefined;
      let fileName = body.fileName?.trim() || 'clinical_note.txt';
      let previewUrl: string | undefined;
      let sourceType: ClaimDocument['sourceType'] = 'text';

      if (req.file) {
        base64Data = req.file.buffer.toString('base64');
        mimeType = req.file.mimetype;
        fileName = req.file.originalname;
        sourceType = 'image';
        if (mimeType.startsWith('image/')) {
          previewUrl = `data:${mimeType};base64,${base64Data}`;
        }
      } else if (body.samplePath) {
        const sample = resolveSafeSampleImage(body.samplePath);
        if (!sample) {
          res.status(400).json({ error: 'Invalid sample image path.' });
          return;
        }
        base64Data = sample.buffer.toString('base64');
        mimeType = sample.mimeType;
        fileName = sample.fileName;
        previewUrl = `/src/assets/images/${sample.fileName}`;
        sourceType = 'sample';
      }

      const rawText = body.rawText?.trim();
      if (!base64Data && !rawText) {
        res.status(400).json({ error: 'Please upload a document file, pick a sample scan, or paste text.' });
        return;
      }

      const extracted = await extractClaimDocument({
        base64Data,
        mimeType,
        rawText,
        hintDocType: body.docType,
      });

      const now = new Date().toISOString();
      const newDoc: ClaimDocument = {
        id: `doc-${Date.now()}`,
        claimId: claim.id,
        docType: (body.docType as DocType) || extracted.docType,
        fileName,
        uploadedAt: now,
        sourceType,
        previewUrl,
        ocrConfidence: extracted.ocrConfidence,
        extractedFields: {
          patientName: extracted.patientName || claim.patientName,
          diagnosis: extracted.diagnosis || claim.diagnosis,
          doctorName: extracted.doctorName || 'Attending Clinician',
          medications: extracted.medications,
        },
        rawSummary: extracted.rawSummary,
      };

      claim.documents.push(newDoc);

      // Append extracted bill lines if any new items were scanned
      if (extracted.extractedLineItems.length > 0) {
        extracted.extractedLineItems.forEach((item, idx) => {
          claim.billItems.push({
            id: `bi-${Date.now()}-${idx}`,
            description: item.description,
            category: item.category || 'Consumables & PPE',
            billedAmount: Number(item.billedAmount) || 0,
            tariffCap: Number(item.billedAmount) || 0,
            admissibleAmount: Number(item.billedAmount) || 0,
            anomalyType: 'Valid',
            anomalyReason: `Extracted from ${fileName}; ready for audit.`,
          });
        });
      }

      // Remove matching missing doc notifications
      claim.missingDocuments = claim.missingDocuments.filter(
        (m) => !m.toLowerCase().includes(newDoc.docType.toLowerCase().split(' ')[0])
      );
      claim.updatedAt = now;

      const ev: AuditEvent = {
        id: `aud-${Date.now()}`,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        timestamp: now,
        actorRole: 'Hospital Desk',
        actorName: 'Hospital Insurance Desk',
        action: `Uploaded & Extracted ${newDoc.docType}`,
        rationale: `OCR Confidence ${newDoc.ocrConfidence}% — ${newDoc.rawSummary}`,
        citedClauses: [],
        previousStatus: claim.status,
        newStatus: claim.status,
      };
      claim.auditTrail.unshift(ev);

      // Automatically run updated AI Audit when requested (default true)
      if (body.runAudit !== 'false') {
        const [clauses, losGuidelines] = await Promise.all([
          dbStore.listPolicyClauses(),
          dbStore.listLosGuidelines(),
        ]);
        const audit = await runFullClaimAudit(claim, clauses, losGuidelines);
        claim.missingDocuments = audit.missingDocuments;
        claim.clauseEvaluations = audit.clauseEvaluations;
        claim.losAssessment = audit.losAssessment;
        claim.billItems = audit.billItems;
        claim.claimedAmount = audit.claimedAmount;
        claim.admissibleAmount = audit.admissibleAmount;
        claim.estimatedPatientOwed = audit.estimatedPatientOwed;
        claim.aiConfidence = audit.aiConfidence;
        claim.aiRecommendation = audit.aiRecommendation;
        claim.pendingAction = audit.pendingAction;
        claim.delayReason = audit.delayReason;
        claim.patientPlainSummary = audit.patientPlainSummary;
        claim.status = 'Human Review';
        claim.currentOwner = 'TPA Reviewer';
      }

      await dbStore.saveClaim(claim);
      await dbStore.appendAuditEvent(ev);
      res.json({ claim, document: newDoc });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Re-run full Gemini Policy, LOS & Billing Audit
  app.post('/api/claims/:id/audit', async (req: Request, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }

      const [clauses, losGuidelines] = await Promise.all([
        dbStore.listPolicyClauses(),
        dbStore.listLosGuidelines(),
      ]);

      const audit = await runFullClaimAudit(claim, clauses, losGuidelines);
      const now = new Date().toISOString();
      const prevStatus = claim.status;
      const nextStatus: ClaimStatus =
        audit.missingDocuments.length > 0 && audit.aiRecommendation === 'Query'
          ? 'Query Raised'
          : 'Human Review';

      claim.missingDocuments = audit.missingDocuments;
      claim.clauseEvaluations = audit.clauseEvaluations;
      claim.losAssessment = audit.losAssessment;
      claim.billItems = audit.billItems;
      claim.claimedAmount = audit.claimedAmount;
      claim.admissibleAmount = audit.admissibleAmount;
      claim.estimatedPatientOwed = audit.estimatedPatientOwed;
      claim.aiConfidence = audit.aiConfidence;
      claim.aiRecommendation = audit.aiRecommendation;
      claim.pendingAction = audit.pendingAction;
      claim.delayReason = audit.delayReason;
      claim.patientPlainSummary = audit.patientPlainSummary;
      claim.status = nextStatus;
      claim.currentOwner = nextStatus === 'Query Raised' ? 'Hospital Desk' : 'TPA Reviewer';
      claim.updatedAt = now;

      const ev: AuditEvent = {
        id: `aud-${Date.now()}`,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        timestamp: now,
        actorRole: 'AI Copilot',
        actorName: 'ClearWard Audit Engine',
        action: `Re-evaluated Policy, LOS & Billing (${audit.aiConfidence}% Confidence)`,
        rationale: audit.pendingAction,
        citedClauses: audit.clauseEvaluations.map((c) => c.clauseId),
        previousStatus: prevStatus,
        newStatus: nextStatus,
      };
      claim.auditTrail.unshift(ev);

      await dbStore.saveClaim(claim);
      await dbStore.appendAuditEvent(ev);
      res.json({ claim });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Human Reviewer Adjudication (Approve / Query / Reject)
  app.post('/api/claims/:id/decision', async (req: Request, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }

      const { decision, rationale, reviewerName, adjustedAdmissibleAmount } = req.body as {
        decision: 'Approve' | 'Query' | 'Reject';
        rationale?: string;
        reviewerName?: string;
        adjustedAdmissibleAmount?: number;
      };

      if (!['Approve', 'Query', 'Reject'].includes(decision)) {
        res.status(400).json({ error: 'Decision must be Approve, Query, or Reject.' });
        return;
      }

      if ((decision === 'Query' || decision === 'Reject') && !rationale?.trim()) {
        res.status(400).json({ error: 'A clear rationale is required when raising a Query or Rejecting a claim.' });
        return;
      }

      const now = new Date().toISOString();
      const prevStatus = claim.status;
      const cleanRationale =
        rationale?.trim() ||
        `Verified policy clauses, LOS (${claim.stayDays} days), and itemized billing adjustments.`;

      if (
        typeof adjustedAdmissibleAmount === 'number' &&
        !Number.isNaN(adjustedAdmissibleAmount) &&
        adjustedAdmissibleAmount >= 0
      ) {
        claim.admissibleAmount = Math.min(claim.claimedAmount, Math.round(adjustedAdmissibleAmount));
        claim.estimatedPatientOwed = Math.max(0, claim.claimedAmount - claim.admissibleAmount);
      }

      if (decision === 'Approve') {
        claim.status = 'Approved';
        claim.currentOwner = 'Settlement Desk';
        claim.pendingAction = 'Authorization letter issued to hospital; disbursement queued';
        claim.delayReason = 'No delay — cashless discharge approved.';
        claim.patientPlainSummary = {
          ...claim.patientPlainSummary,
          headline: `Approved: ₹${claim.admissibleAmount.toLocaleString('en-IN')} cleared for cashless discharge.`,
          coverageSummary: `Your claim has been approved by our medical reviewer (${reviewerName || 'Dr. Kavita Rao'}).`,
          whatYouOwe: `Estimated patient payable at discharge counter is ₹${claim.estimatedPatientOwed.toLocaleString('en-IN')}.`,
          missingOrPending: [],
          nextStep: 'Visit the hospital discharge desk to complete sign-off.',
        };
      } else if (decision === 'Query') {
        claim.status = 'Query Raised';
        claim.currentOwner = 'Hospital Desk';
        claim.pendingAction = cleanRationale;
        claim.delayReason = cleanRationale;
        claim.patientPlainSummary = {
          ...claim.patientPlainSummary,
          headline: 'Action needed from your hospital billing desk before discharge approval.',
          coverageSummary: `The insurance reviewer requested clarification: ${cleanRationale}`,
          missingOrPending: [cleanRationale],
          nextStep: 'Hospital staff need to upload the requested document or bill correction.',
        };
      } else {
        claim.status = 'Rejected';
        claim.currentOwner = 'TPA Reviewer';
        claim.admissibleAmount = 0;
        claim.estimatedPatientOwed = claim.claimedAmount;
        claim.pendingAction = 'Claim rejected; appeal option open with additional clinical evidence';
        claim.delayReason = cleanRationale;
        claim.patientPlainSummary = {
          ...claim.patientPlainSummary,
          headline: 'Cashless request could not be approved under current policy terms.',
          coverageSummary: `Reason noted by reviewer: ${cleanRationale}`,
          whatYouOwe: `Full hospital bill of ₹${claim.claimedAmount.toLocaleString('en-IN')} is currently payable unless appealed with new evidence.`,
          nextStep: 'Contact the hospital insurance desk if you wish to submit a clinical appeal.',
        };
      }

      claim.updatedAt = now;

      const ev: AuditEvent = {
        id: `aud-${Date.now()}`,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        timestamp: now,
        actorRole: 'TPA Reviewer',
        actorName: reviewerName?.trim() || 'Dr. Kavita Rao (Claims MD)',
        action:
          decision === 'Approve'
            ? `Approved Cashless Settlement (₹${claim.admissibleAmount.toLocaleString('en-IN')})`
            : decision === 'Query'
              ? 'Raised Formal Query to Hospital'
              : 'Rejected Cashless Claim',
        rationale: cleanRationale,
        citedClauses: claim.clauseEvaluations.map((c) => c.clauseId),
        previousStatus: prevStatus,
        newStatus: claim.status,
      };
      claim.auditTrail.unshift(ev);

      await dbStore.saveClaim(claim);
      await dbStore.appendAuditEvent(ev);
      res.json({ claim });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Multilingual Voice & Text Status Copilot (Transcribe -> Grounded Claim Q&A -> TTS WAV)
  app.post('/api/claims/:id/voice-query', async (req: Request, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }

      const { audioBase64, mimeType, textQuery, language } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        textQuery?: string;
        language?: string;
      };

      const targetLanguage = language?.trim() || 'English';
      let transcript = textQuery?.trim() || '';

      if (audioBase64 && mimeType) {
        transcript = await transcribeAudioQuery(audioBase64, mimeType);
      }

      if (!transcript) {
        res.status(400).json({ error: 'Please record a voice question or type a message.' });
        return;
      }

      const { answerText, citedClauses } = await answerPatientClaimQuery(
        claim,
        transcript,
        targetLanguage
      );
      const speechBase64 = await synthesizeSpeechResponse(answerText, targetLanguage);

      res.json({
        transcript,
        answerText,
        citedClauses,
        language: targetLanguage,
        audioBase64: speechBase64,
        audioMimeType: speechBase64 ? 'audio/wav' : null,
      });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ClearWard] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[ClearWard] Fatal boot error:', err);
  process.exit(1);
});
