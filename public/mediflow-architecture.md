# MediFlow: Solution Architecture & Technical Abstract

## 1. Executive Summary & Problem Addressed

### The Problem
Cashless medical claims processing and inpatient discharge workflows in modern healthcare suffer from severe friction, administrative bottlenecks, and information asymmetry. 
* **For Hospital Desks:** Submitting pre-authorization packets involves unstructured paperwork (handwritten prescriptions, itemized bills, physician notes) that frequently leads to missing document queries, delayed discharge sign-offs, and prolonged patient lock-in at hospital beds.
* **For TPA & Insurance Reviewers:** Manual adjudication requires cross-referencing hundreds of pages of policy clauses, NPPA implant price caps, IRDAI non-medical consumable exclusion lists, and length-of-stay (LOS) clinical benchmarks. This manual review cycle creates significant backlogs and operational overhead.
* **For Patients & Families:** Patients experience agonizing opacity regarding what is covered versus what they must pay out of pocket, often blindsided at the discharge counter by unnotified room-rent prorations, non-payable consumables, or missing hospital paperwork.

### The Solution: MediFlow
**MediFlow** is an AI-powered Cashless Claims, Discharge & Claim-Status Copilot that unifies the **Hospital Insurance Desk**, **TPA Claims Reviewer**, and **Patient** into a real-time, transparent collaborative ecosystem—eliminating paperwork bounce-backs, exposing hidden billing or length-of-stay anomalies, and explaining every decision with exact policy citations.

---

## 2. Technological Innovations

MediFlow integrates advanced multimodal AI and cloud-native engineering to achieve deterministic, auditable healthcare adjudication:

1. **Multimodal Vision-OCR & Structured Extraction (`@google/genai`):**
   * Automatically parses messy handwritten doctor prescriptions, scanned itemized hospital bills, and diagnostic imaging reports into validated JSON schemas.
   * Extracts ICD-10 diagnostic codes, room rates, implant identifiers, and itemized billing line items with high confidence scores.

2. **Deterministic Policy Clause & LOS Grounding Engine:**
   * Unlike generic chat assistants prone to hallucination, MediFlow executes structured evaluation loops comparing claim parameters against active policy schedules (e.g., waiting periods, network status, room sub-limits, co-pay rules, and non-payable consumables).
   * Cross-references inpatient length of stay against clinical guidelines (e.g., `LOS-CARD-01` for PTCA stenting or `LOS-SURG-02` for cholecystectomy) to flag unjustified extensions or prompt clinical justification.

3. **Multilingual Voice & Text Status Copilot with Spoken Audio Synthesis:**
   * Empowers patients to query their claim status in 7 languages (English, Hindi, Tamil, Telugu, Bengali, Marathi, Spanish) via text or voice.
   * Utilizes the Gemini audio transcription and text-to-speech pipeline (`gemini-3.5-transcribe` / `gemini-3.8-flash-lite-tts`) to generate natural `.wav` spoken audio replies cited directly in policy terms.

4. **Resilient Dual-Mode Storage Architecture:**
   * Seamlessly bridges cloud-hosted MongoDB Atlas with an automatic, zero-downtime in-memory fallback store. Ensures uninterrupted preview operations even during transient network interruptions or unconfigured database URIs.

---

## 3. System Design & Architectural Components

MediFlow is engineered as a modern, decoupled Single Page Application (SPA) backed by a robust Node.js/Express server and document database.

* **Frontend Presentation Tier (`/src`):** Built with React 19, TypeScript, and Tailwind CSS v4. Features distinct role-tailored workspaces (`HospitalDeskView`, `ReviewerWorkbenchView`, `PatientTrackerView`, `GuidelinesView`, and `AuditLogView`).
* **Backend API Tier (`server.ts` & `/server`):** Express server providing robust REST endpoints for claim intake, Vision-OCR extraction, AI re-auditing, reviewer adjudication (`Approve`, `Query`, `Reject`), voice queries, and immutable audit event logging.
* **State & Data Store (`server/db.ts`):** Manages collections for `claims`, `users`, `policy_clauses`, `los_guidelines`, and `audit_events`. Automatically seeds initial demo records upon first boot.

---

## 4. Security, Access Control & Data Integrity

* **Role-Based Access Control (RBAC):** Strict server-side middleware (`requireAuth`, `requireRole`) enforces role boundaries. Hospital staff manage intake and document uploads; TPA reviewers execute final adjudications; patients are strictly isolated to their own linked claims via email and policy number mapping.
* **Immutability & Audit Trail:** Every action—whether AI triage, hospital document upload, or reviewer decision—appends an immutable record to the cross-claim audit trail with exact timestamps, actor metadata, previous/new status transitions, and cited policy clauses.
* **Finalized Decision Lock:** Once a claim is marked **Approved** or **Rejected**, the decision state is permanently locked both on the UI and backend to prevent unauthorized tampering.
