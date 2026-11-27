# MediFlow / ClearWard — AI Cashless Claims, Discharge & Claim-Status Copilot

**ClearWard** (project documentation: **MediFlow**) is an AI-powered cashless hospitalization claims, discharge verification, and patient status copilot. It bridges the **Hospital Insurance Desk**, **TPA / Insurance Claims Reviewer**, and **Patient & Family** in a single unified workspace—eliminating paperwork bounce-backs, exposing hidden billing or length-of-stay anomalies, and explaining every decision with exact policy citations.

---

## Documentation Index

- **[mediflow.md](./mediflow.md)** — Project overview, implemented features, technology stack, and demo walkthrough
- **[architecture.md](./architecture.md)** — System architecture, data flow, MongoDB schema, and Gemini AI pipeline
- **[api-reference.md](./api-reference.md)** — Express REST API endpoints, payloads, and responses
- **[mongodb-setup.md](./mongodb-setup.md)** — Step-by-step MongoDB Atlas connection & troubleshooting guide

---

## Problem Statement & Solution

Cashless hospitalization frequently stalls on missing or inconsistent paperwork, leaving patients waiting hours or days for discharge clearance without knowing who currently holds the claim or why it is delayed.

ClearWard resolves this across three coordinated views:

1. **Hospital Desk** — Runs pre-submission completeness checks, extracts structured fields from handwritten prescriptions and scanned itemized bills via Vision OCR, and responds to insurer queries.
2. **Claims Reviewer Workbench** — Audits extracted packets against policy clauses (with exact citations), clinical Length-of-Stay (LOS) guidelines, and billing anomaly detectors, routing uncertain or flagged claims to a human reviewer with an immutable audit trail.
3. **Patient & Family Tracker** — Shows real-time claim ownership, pending actions, delay reasons, plain-language out-of-pocket breakdowns, and a multilingual voice & text status copilot.

---

## Implemented Capabilities

### Core Scope
- **Structured Multi-Format Document Extraction** (`server/geminiService.ts`): Parses uploaded images (`JPG`, `PNG`, `WebP`), `PDF` files, built-in sample scans, or raw clinical text into normalized patient, diagnosis, ICD-10, date, medication, and itemized billing line items with OCR confidence scores.
- **Clause-Cited Policy Coverage Checks**: Evaluates waiting periods (`Clause 2.1`), network status (`Clause 3.4`), room-rent proportionality (`Clause 4.2(b)`), non-medical consumables (`Clause 4.5`), implant caps (`Clause 5.1`), senior co-pay (`Clause 5.3`), and medical necessity (`Clause 6.2`).
- **Missing Document & Billing Anomaly Detection**: Flags missing mandatory packet items (`Handwritten Prescription`, `Itemized Bill`, `Discharge Summary`, `Diagnostic Report`, `Policy Schedule`) and detects `Duplicate` lab charges, `Inflated Tariff` rates, `Non-Medical Consumable` exclusions, and clinical `Mismatch` entries.
- **Claim Journey & Human-in-the-Loop Reviewer Screen**: Tracks `currentOwner` (`Hospital Desk`, `AI Copilot`, `TPA Reviewer`, `Settlement Desk`), `pendingAction`, and `delayReason`, with `Approve`, `Raise Query`, and `Reject` adjudication controls persisted to an audit trail.

### Bonus Capabilities (All 3 Implemented)
1. **Length-of-Stay (LOS) Validation**: Validates inpatient stay days against a clinical LOS guideline benchmark table (`LOS-CARD-01`, `LOS-SURG-02`, `LOS-INF-03`, `LOS-ORTHO-04`, `LOS-RESP-05`, `LOS-SURG-06`) and flags extensions lacking clinical justification.
2. **Vision Agent for Handwritten Prescriptions & Scanned Bills**: Multimodal `gemini-4-hydrogen` OCR pipeline with 3 built-in realistic sample scans in `src/assets/images/` for instant one-click testing.
3. **Multilingual Voice & Text Status Copilot**: Supports `English`, `Hindi`, `Tamil`, `Telugu`, `Bengali`, `Marathi`, and `Spanish` via browser microphone recording (`gemini-3.5-transcribe`), claim-grounded Q&A (`gemini-4-hydrogen`), and spoken `.wav` audio responses (`gemini-3.8-flash-lite-tts`).

---

## Technology Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion | Three-role workspace UI, clinical tables, document inspector, and audio recorder |
| **Backend** | Node.js, Express, TypeScript (`tsx`), Multer | Unified server on Port `3000` serving REST APIs, multipart uploads, and Vite SPA |
| **Database** | MongoDB (`mongodb` Node.js driver) | Primary persistence for `claims`, `policy_clauses`, `los_guidelines`, and `audit_events` (with seeded in-memory fallback when `MONGODB_URI` is unset/unreachable) |
| **AI — Vision & Reasoning** | `@google/genai` (`gemini-4-hydrogen`) | Multimodal OCR extraction, structured JSON policy/LOS/billing audit, and multilingual Q&A |
| **AI — Speech & Audio** | `@google/genai` (`gemini-3.5-transcribe`, `gemini-3.8-flash-lite-tts`) | Multilingual audio transcription (STT) and spoken `.wav` TTS responses |

---

## Pre-Seeded Demo Claims

| Claim # | Patient | Condition / Procedure | Workflow Status & Owner | Highlighted Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `CLM-2026-8412` | Rajesh Verma (58M) | Acute Coronary Syndrome / PTCA Stent | `Human Review` · `TPA Reviewer` | Duplicate CBC lab (`₹1,800`), PPE kit (`₹8,500`), Deluxe room excess (`₹16,000`), LOS within 2–4 day guideline |
| `CLM-2026-8390` | Meera Krishnan (47F) | Cholelithiasis / Lap. Cholecystectomy | `Query Raised` · `Hospital Desk` | Missing pre-op USG Abdomen report & surgeon pre-op note |
| `CLM-2026-8455` | Arjun Nair (34M) | Dengue Hemorrhagic Fever | `Human Review` · `TPA Reviewer` | 5-day stay vs. 2–3 day LOS benchmark (`LOS-INF-03`) + duplicate platelet test + inflated PPE kit (`64%` AI confidence) |
| `CLM-2026-8310` | Lakshmi Narayanan (66F) | Osteoarthritis / Total Knee Replacement | `Approved` · `Settlement Desk` | Implant sub-limit (`Clause 5.1`) + 10% senior co-pay (`Clause 5.3`) explained in plain language |

---

## Environment Variables

Configured in `.env.example` and managed via **Settings > Secrets**:

- `GEMINI_API_KEY`: Server-side Google Gemini API key (required for Vision OCR, AI Audit, Transcription, Q&A, and TTS).
- `MONGODB_URI`: MongoDB Atlas connection string (`mongodb+srv://...`).
- `MONGODB_DB_NAME`: Target MongoDB database name (defaults to `clearward`).
- `APP_URL`: Hosted preview/application URL.
