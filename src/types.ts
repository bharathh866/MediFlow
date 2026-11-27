export type RoleView = 'hospital' | 'reviewer' | 'patient';

export type TopSection = 'workspace' | 'guidelines' | 'audit';

export type ClaimStatus =
  | 'Intake'
  | 'AI Triage'
  | 'Human Review'
  | 'Query Raised'
  | 'Approved'
  | 'Rejected';

export type ClaimOwner =
  | 'Hospital Desk'
  | 'AI Copilot'
  | 'TPA Reviewer'
  | 'Settlement Desk';

export type DocType =
  | 'Handwritten Prescription'
  | 'Itemized Bill'
  | 'Discharge Summary'
  | 'Diagnostic Report'
  | 'Policy Schedule';

export interface ClaimDocument {
  id: string;
  claimId: string;
  docType: DocType;
  fileName: string;
  uploadedAt: string;
  sourceType: 'image' | 'text' | 'sample';
  previewUrl?: string;
  ocrConfidence: number;
  extractedFields: Record<string, string | number | boolean | string[]>;
  rawSummary: string;
}

export interface BillLineItem {
  id: string;
  description: string;
  category:
    | 'Room & Nursing'
    | 'ICU / CCU'
    | 'Surgery / Procedure'
    | 'Implant / Prosthetic'
    | 'Diagnostics & Labs'
    | 'Pharmacy & Drugs'
    | 'Consumables & PPE';
  billedAmount: number;
  tariffCap: number;
  admissibleAmount: number;
  anomalyType:
    | 'Valid'
    | 'Duplicate'
    | 'Inflated Tariff'
    | 'Non-Medical Consumable'
    | 'Mismatch';
  anomalyReason: string;
}

export interface ClauseEvaluation {
  clauseId: string;
  title: string;
  category:
    | 'Waiting Period'
    | 'Network Status'
    | 'Room Sub-Limit'
    | 'Exclusions'
    | 'Implant Sub-Limit'
    | 'Co-Pay'
    | 'Medical Necessity';
  status: 'pass' | 'warning' | 'fail';
  citationText: string;
  explanation: string;
  deductionAmount: number;
}

export interface LosAssessment {
  guidelineId: string;
  diagnosisGroup: string;
  actualDays: number;
  expectedMinDays: number;
  expectedMaxDays: number;
  status: 'within_guideline' | 'borderline' | 'exceeds_guideline';
  clinicalJustificationRequired: boolean;
  explanation: string;
}

export interface PatientPlainSummary {
  headline: string;
  coverageSummary: string;
  whatIsCovered: string[];
  whatYouOwe: string;
  missingOrPending: string[];
  nextStep: string;
}

export interface AuditEvent {
  id: string;
  claimId: string;
  claimNumber: string;
  timestamp: string;
  actorRole: 'Hospital Desk' | 'AI Copilot' | 'TPA Reviewer' | 'System';
  actorName: string;
  action: string;
  rationale: string;
  citedClauses: string[];
  previousStatus?: ClaimStatus;
  newStatus: ClaimStatus;
}

export interface ClaimRecord {
  id: string;
  claimNumber: string;
  patientName: string;
  patientEmail?: string;
  patientAge: number;
  patientGender: string;
  policyNumber: string;
  insurerName: string;
  planName: string;
  hospitalName: string;
  networkStatus: 'Network' | 'Non-Network';
  diagnosis: string;
  icd10Code: string;
  procedureName: string;
  admissionDate: string;
  dischargeDate: string;
  stayDays: number;
  roomCategory: string;
  policyRoomCapPerDay: number;
  sumInsured: number;
  claimedAmount: number;
  admissibleAmount: number;
  estimatedPatientOwed: number;
  coPayPercent: number;
  status: ClaimStatus;
  currentOwner: ClaimOwner;
  pendingAction: string;
  delayReason: string;
  aiConfidence: number;
  aiRecommendation: 'Approve' | 'Human Review' | 'Query' | 'Reject';
  missingDocuments: string[];
  requiredDocuments: string[];
  documents: ClaimDocument[];
  billItems: BillLineItem[];
  clauseEvaluations: ClauseEvaluation[];
  losAssessment: LosAssessment;
  patientPlainSummary: PatientPlainSummary;
  auditTrail: AuditEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface PolicyClauseRule {
  clauseId: string;
  title: string;
  category: string;
  ruleSummary: string;
  citationText: string;
  standardCap: string;
}

export interface LosGuidelineRule {
  id: string;
  diagnosisGroup: string;
  icd10Range: string;
  expectedMinDays: number;
  expectedMaxDays: number;
  icuAllowedDays: number;
  extensionCriteria: string;
}

export interface HealthStatus {
  ok: boolean;
  storageMode: 'mongodb' | 'memory';
  dbName: string;
  hasGeminiKey: boolean;
  mongoNote?: string | null;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: RoleView;
  hospitalName?: string;
  linkedPolicyNumbers: string[];
  isDemo?: boolean;
  createdAt: string;
}

export interface DemoAccountSummary {
  id: string;
  name: string;
  email: string;
  role: RoleView;
  subtitle: string;
}
