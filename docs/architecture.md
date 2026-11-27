# System Architecture & Data Design

## High-Level Architecture

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                 React 19 + TypeScript + Tailwind CSS v4 (Port 3000)          │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Header: ClearWard · [Workspace | Guidelines & Rules | Audit Trail] · + │  │
│  ├────────────────────────────────────────────────────────────────────────┤  │
│  │ Workspace Toolbar: Active Claim Selector │ Role Switcher (3 Views)     │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│          │                          │                          │             │
│          ▼                          ▼                          ▼             │
│  ┌────────────────┐       ┌──────────────────┐       ┌──────────────────┐    │
│  │ Hospital Desk  │       │ Claims Reviewer  │       │ Patient Tracker  │    │
│  │ · Checklist    │       │ · Clause Checks  │       │ · 4-Step Journey │    │
│  │ · Vision OCR   │       │ · Billing Audit  │       │ · Cost Split     │    │
│  │ · Sample Scans │       │ · LOS Benchmark  │       │ · Voice Copilot  │    │
│  └───────┬────────┘       │ · Approve/Query  │       └────────┬─────────┘    │
│          │                └─────────┬────────┘                │              │
└──────────┼──────────────────────────┼─────────────────────────┼──────────────┘
           │ REST / Multipart / JSON  │                         │
           ▼                          ▼                         ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                    Node.js + Express Server (server.ts)                      │
│                                                                              │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────────┐  │
│  │ Claims & Audit API   │  │ Gemini AI Pipeline   │  │ Speech & Audio API │  │
│  │ · /api/claims        │  │ (geminiService.ts)   │  │ · /voice-query     │  │
│  │ · /api/guidelines    │  │ · extractClaimDoc    │  │ · STT + Q&A + TTS  │  │
│  │ · /api/audit-logs    │  │ · runFullClaimAudit  │  └─────────┬──────────┘  │
│  └──────────┬───────────┘  └──────────┬───────────┘            │             │
│             │                         │                        │             │
│             ▼                         ▼                        ▼             │
│  ┌────────────────────────────────┐  ┌────────────────────────────────────┐  │
│  │ ClearWardStore (server/db.ts)  │  │ @google/genai Server-Side SDK      │  │
│  │ · MongoDB Atlas (MONGODB_URI)  │  │ · gemini-4-hydrogen                │  │
│  │ · Seeded In-Memory Fallback    │  │ · gemini-3.5-transcribe            │  │
│  │   collections: claims,         │  │ · gemini-3.8-flash-lite-tts        │  │
│  │   policy_clauses,              │  └────────────────────────────────────┘  │
│  │   los_guidelines, audit_events │                                          │
│  └────────────────────────────────┘                                          │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## Repository Structure

- **`server.ts`** — Express entry point, Multer upload middleware (10 MB limit, MIME allowlist), REST endpoints, and Vite dev middleware / production static serving.
- **`server/db.ts`** — `ClearWardStore` managing MongoDB `MongoClient` initialization (with IPv4/TLS options), automatic collection indexing & seeding, and resilient in-memory fallback.
- **`server/seedData.ts`** — Pre-seeded demo claims (`SEED_CLAIMS`), policy clause catalog (`SEED_POLICY_CLAUSES`), and clinical LOS guideline benchmarks (`SEED_LOS_GUIDELINES`).
- **`server/geminiService.ts`** — Server-side `@google/genai` integration for Vision OCR, structured policy/LOS/billing audits, audio transcription, multilingual Q&A, and WAV speech synthesis.
- **`src/types.ts`** — Shared TypeScript contracts between Express APIs and React components.
- **`src/App.tsx`** — Root shell implementing the 3-zone top bar, claim selector, role switcher, and top-level view state.
- **`src/components/HospitalDeskView.tsx`** — Mandatory packet checklist, document uploader, built-in sample scan runner, and structured OCR inspector.
- **`src/components/ReviewerWorkbenchView.tsx`** — Clause-cited coverage ledger, itemized billing anomaly table, LOS range indicator, human adjudication controls, and claim audit log.
- **`src/components/PatientTrackerView.tsx`** — 4-stage journey stepper, financial clarity breakdown, and multilingual microphone/text copilot.
- **`src/components/NewClaimModal.tsx`** — Multimodal claim intake modal that runs immediate Vision extraction and AI audit on submission.
- **`src/components/GuidelinesView.tsx`** — Displays clinical LOS benchmark table, policy clause rules, and active MongoDB connection status.
- **`src/components/AuditLogView.tsx`** — Cross-claim audit ledger with actor filtering and search.
- **`src/utils/formatters.ts`** — Currency (`formatINR`), date formatting, status labels, and sample scan asset metadata.

---

## MongoDB Collections Schema

| Collection | Unique Index | Description |
| :--- | :--- | :--- |
| `claims` | `id` | Full claim packet including embedded `documents`, `billItems`, `clauseEvaluations`, `losAssessment`, `patientPlainSummary`, and `auditTrail` |
| `policy_clauses` | `clauseId` | Standard insurer coverage clauses, citations, and sub-limit caps |
| `los_guidelines` | `id` | Clinical Length-of-Stay min/max days, ICU caps, and extension justification criteria |
| `audit_events` | `timestamp` (desc) | Append-only chronological event stream across all claims and actors |

---

## Claim State & Routing Lifecycle

1. **Intake / AI Triage**: New packets submitted via `POST /api/claims` or `POST /api/claims/:id/documents` pass through `extractClaimDocument()` and `runFullClaimAudit()`.
2. **Automatic Routing**:
   - Missing mandatory documents → Status `Query Raised`, Owner `Hospital Desk`.
   - AI confidence `< 80%`, billing anomaly (`Duplicate`, `Inflated Tariff`, `Non-Medical Consumable`, `Mismatch`), or LOS exceedance → Status `Human Review`, Owner `TPA Reviewer`.
3. **Human Adjudication (`POST /api/claims/:id/decision`)**:
   - `Approve` → Status `Approved`, Owner `Settlement Desk`.
   - `Query` → Status `Query Raised`, Owner `Hospital Desk` (requires rationale).
   - `Reject` → Status `Rejected`, Owner `TPA Reviewer` (requires rationale).

---

## Security Boundaries

- **Zero Browser Secrets**: `GEMINI_API_KEY` and `MONGODB_URI` remain strictly in `process.env` on the Express server.
- **File & Path Confinement**: Uploads are validated against an explicit MIME allowlist and 10 MB size cap; built-in sample scan reads verify resolved paths stay inside `src/assets/images/`.
- **Query Safety**: All MongoDB lookups coerce identifiers to strings and wrap filters in explicit `$eq` objects.
