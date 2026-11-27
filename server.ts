import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  canAccessClaim,
  hashPassword,
  SafeAuthUser,
  signSessionToken,
  StoredUser,
  toSafeUser,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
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
  RoleView,
} from './src/types.ts';

interface AuthenticatedRequest extends Request {
  user?: SafeAuthUser;
}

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
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // Not a JSON-wrapped error message
    }
    return err.message;
  }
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

  async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const storedUser = await dbStore.findUserById(payload.sub);
    if (!storedUser) {
      res.status(401).json({ error: 'User account not found.' });
      return;
    }
    req.user = toSafeUser(storedUser);
    next();
  }

  function requireRole(...roles: RoleView[]) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!roles.includes(req.user.role)) {
        res.status(403).json({
          error: `Access denied. This action requires ${roles.join(' or ')} permissions.`,
        });
        return;
      }
      next();
    };
  }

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

  // Public Authentication Endpoints
  app.get('/api/auth/demo-accounts', async (_req: Request, res: Response) => {
    try {
      const demos = await dbStore.listDemoUsers();
      res.json({
        accounts: demos.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          subtitle: u.subtitle || u.role,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.post('/api/auth/signup', async (req: Request, res: Response) => {
    try {
      const { name, email, password, role, policyNumber, hospitalName } = req.body as {
        name?: string;
        email?: string;
        password?: string;
        role?: RoleView;
        policyNumber?: string;
        hospitalName?: string;
      };

      const cleanName = name?.trim();
      const cleanEmail = email?.trim().toLowerCase();
      if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'Valid full name and email address are required.' });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      const allowedRoles: RoleView[] = ['patient', 'hospital', 'reviewer'];
      const chosenRole: RoleView = role && allowedRoles.includes(role) ? role : 'patient';

      const existing = await dbStore.findUserByEmail(cleanEmail);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const linkedPolicies = policyNumber?.trim() ? [policyNumber.trim().toUpperCase()] : [];
      const newUser: StoredUser = {
        id: `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        email: cleanEmail,
        passwordHash,
        role: chosenRole,
        hospitalName: chosenRole === 'hospital' ? hospitalName?.trim() || 'Network Hospital Desk' : undefined,
        linkedPolicyNumbers: linkedPolicies,
        isDemo: false,
        createdAt: new Date().toISOString(),
      };

      await dbStore.createUser(newUser);
      const safeUser = toSafeUser(newUser);
      const token = signSessionToken(safeUser);
      res.status(201).json({ token, user: safeUser });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const cleanEmail = email?.trim().toLowerCase();
      if (!cleanEmail || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = await dbStore.findUserByEmail(cleanEmail);
      if (!user || !user.passwordHash) {
        res.status(401).json({
          error: user?.isDemo
            ? 'This is a demo account. Use the Quick Demo Switcher below to sign in.'
            : 'Invalid email or password.',
        });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const safeUser = toSafeUser(user);
      const token = signSessionToken(safeUser);
      res.json({ token, user: safeUser });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.post('/api/auth/demo', async (req: Request, res: Response) => {
    try {
      const { userId } = req.body as { userId?: string };
      if (!userId) {
        res.status(400).json({ error: 'Demo userId is required.' });
        return;
      }
      const user = await dbStore.findUserById(userId);
      if (!user || !user.isDemo) {
        res.status(404).json({ error: 'Demo account not found.' });
        return;
      }
      const safeUser = toSafeUser(user);
      const token = signSessionToken(safeUser);
      res.json({ token, user: safeUser });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  app.get('/api/claims', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const allClaims = await dbStore.listClaims();
      const visibleClaims = allClaims.filter((c) => canAccessClaim(req.user!, c));
      res.json({ claims: visibleClaims });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/claims/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }
      if (!canAccessClaim(req.user!, claim)) {
        res.status(403).json({ error: 'You do not have permission to view this claim.' });
        return;
      }
      res.json({ claim });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/guidelines', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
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

  app.get(
    '/api/audit-logs',
    requireAuth,
    requireRole('hospital', 'reviewer'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const claimId = typeof req.query.claimId === 'string' ? req.query.claimId : undefined;
        const auditEvents = await dbStore.listAuditEvents(claimId);
        res.json({ auditEvents });
      } catch (err) {
        res.status(500).json({ error: getErrorMessage(err) });
      }
    }
  );

  // Create a brand new claim (Hospital Desk only)
  app.post(
    '/api/claims',
    requireAuth,
    requireRole('hospital'),
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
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
        patientEmail: body.patientEmail?.trim().toLowerCase() || undefined,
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
            actorName: req.user?.name || 'Hospital Intake Coordinator',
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

      // Immediately run AI audit, while ensuring the claim is always persisted even if AI audit hits a transient error
      let auditWarning: string | undefined;
      try {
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
      } catch (auditErr) {
        const presentTypes = new Set(draftClaim.documents.map((d) => d.docType));
        draftClaim.missingDocuments = draftClaim.requiredDocuments.filter(
          (reqDoc) => !presentTypes.has(reqDoc as DocType)
        );
        draftClaim.pendingAction = 'Run Completeness & Policy Audit from Hospital Desk';
        draftClaim.delayReason =
          'Claim saved successfully; automated AI audit deferred due to temporary service load.';
        auditWarning = `Claim saved, but AI audit could not finish (${getErrorMessage(auditErr)}). You can re-run the audit from the workspace.`;
      }

      await dbStore.insertClaim(draftClaim);
      res.status(201).json({ claim: draftClaim, ...(auditWarning ? { warning: auditWarning } : {}) });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  // Upload & Vision-OCR extract an additional document onto an existing claim (Hospital Desk only)
  app.post(
    '/api/claims/:id/documents',
    requireAuth,
    requireRole('hospital'),
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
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
        actorName: req.user?.name || 'Hospital Insurance Desk',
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

  // Re-run full Gemini Policy, LOS & Billing Audit (Hospital or Reviewer)
  app.post(
    '/api/claims/:id/audit',
    requireAuth,
    requireRole('hospital', 'reviewer'),
    async (req: AuthenticatedRequest, res: Response) => {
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

  // Human Reviewer Adjudication (Approve / Query / Reject — Reviewer role only)
  app.post(
    '/api/claims/:id/decision',
    requireAuth,
    requireRole('reviewer'),
    async (req: AuthenticatedRequest, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }

      if (claim.status === 'Approved' || claim.status === 'Rejected') {
        res.status(409).json({
          error: `Claim ${claim.claimNumber} is already ${claim.status}. Finalized decisions cannot be changed.`,
        });
        return;
      }

      const { decision, rationale, adjustedAdmissibleAmount } = req.body as {
        decision: 'Approve' | 'Query' | 'Reject';
        rationale?: string;
        adjustedAdmissibleAmount?: number;
      };
      const verifiedReviewerName = req.user!.name;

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
          coverageSummary: `Your claim has been approved by our medical reviewer (${verifiedReviewerName}).`,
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
        actorName: verifiedReviewerName,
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

  // Multilingual Voice & Text Status Copilot (Authenticated owner, hospital, or reviewer)
  app.post(
    '/api/claims/:id/voice-query',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    try {
      const claim = await dbStore.getClaimById(String(req.params.id));
      if (!claim) {
        res.status(404).json({ error: 'Claim not found' });
        return;
      }
      if (!canAccessClaim(req.user!, claim)) {
        res.status(403).json({ error: 'You do not have permission to query this claim.' });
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
