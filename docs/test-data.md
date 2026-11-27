# ClearWard Test Data & Live Preview Verification Guide

This document provides ready-to-use test accounts, live persisted claims, and copy-pasteable intake payloads covering every functional requirement in the ClearWard preview.

---

## 1. Test Accounts & Role-Based Access (RBAC)

Use the **Quick Demo Switcher** (for demo accounts) or standard **Email & Password** sign-in on the login screen:

| Role | Name | Email / Credentials | Scope in Preview |
| :--- | :--- | :--- | :--- |
| **Hospital Desk** | Metro Heart Billing Desk | `desk@metroheart.demo` (Demo Switcher) | All claims, **New Claim Intake**, **Upload & Vision OCR**, **Guidelines & Rules**, **Audit Trail** |
| **TPA Reviewer** | Dr. Kavita Rao (Claims MD) | `kavita.rao@apexhealth.demo` (Demo Switcher) | All claims, **Reviewer Workbench** (`Approve` / `Raise Query` / `Reject`), **Guidelines & Rules**, **Audit Trail** |
| **Patient (Pre-seeded)** | Rajesh Verma | `rajesh.verma@patient.demo` (Demo Switcher) | Scoped to `CLM-2026-8412` (`POL-SH-992410`) + **Patient Tracker & Voice Copilot** |
| **Patient (Pre-seeded)** | Meera Krishnan | `meera.krishnan@patient.demo` (Demo Switcher) | Scoped to `CLM-2026-8390` (`POL-NV-441082`) + **Query Raised** status |
| **Patient (Live Test User)** | Vikram Sethi | `vikram.sethi@testpatient.demo` / `TestUser@2026` | Scoped strictly to `CLM-2026-9081` (`POL-SH-640199`) — created & verified against live MongoDB |

---

## 2. Live Verified Test Claim (`CLM-2026-9081`)

Submitted and persisted in MongoDB Atlas (`clearward.claims` ID: `claim-117738`) through the live intake, document upload, audit, and reviewer endpoints:

- **Patient**: Vikram Sethi (`64M`, `vikram.sethi@testpatient.demo`, Policy `POL-SH-640199`)
- **Condition & Procedure**: Acute Appendicitis with Localized Peritonitis (`K35.80`) — Emergency Laparoscopic Appendectomy
- **Stay**: `2026-11-18` to `2026-11-25` (**7 days**)
- **Total Billed**: `₹1,70,000` | **Reviewer Adjusted Admissible**: `₹98,000` | **Est. Patient Share**: `₹72,000`
- **Current Status & Owner**: `Query Raised` · `Hospital Desk`
- **Attached Documents (2)**: `Itemized Bill` (98% OCR) + `Diagnostic Report` (95% OCR)
- **Audit Trail Events (4)**:
  1. `Created Claim via Vision OCR (Itemized Bill)`
  2. `Completed Initial Audit (75% Confidence)`
  3. `Uploaded & Extracted Diagnostic Report`
  4. `Raised Formal Query to Hospital`

---

## 3. Feature-by-Feature Test Data & How to Check Each

### A. Structured & Unstructured Document Ingestion
**What to test**: Image/PDF upload, built-in sample scans, and unstructured clinical/bill text extraction.

1. Sign in as **Hospital Desk** (`desk@metroheart.demo`).
2. Click **New Claim Intake** in the top-right header.
3. **Option 1 (Sample Scans)**: Click any of the 3 built-in medical scans:
   - *Handwritten Doctor's Prescription* (`sample_handwritten_rx_1795789707421.jpg`)
   - *Scanned Hospital Itemized Bill* (`sample_scanned_bill_1795789707417.jpg`)
   - *Discharge Summary* (`sample_discharge_summary_1795789708163.jpg`)
4. **Option 2 (Copy-Paste Unstructured Text)** — Paste into *Unstructured Clinical Summary / Bill Text*:
   ```text
   PATIENT: Vikram Sethi, 64M | Policy: POL-SH-640199 (Network Hospital)
   DIAGNOSIS: Acute Appendicitis with Localized Peritonitis (ICD-10: K35.80)
   PROCEDURE: Emergency Laparoscopic Appendectomy
   ADMISSION: 2026-11-18 | DISCHARGE: 2026-11-25 (7 days inpatient stay; no ICU complications documented after Day 2)
   ROOM: Deluxe Suite @ Rs 12,500/day x 7 days = Rs 87,500
   ITEMIZED BILL:
   1. Deluxe Suite Room Rent (7 days @ 12,500/day): Rs 87,500
   2. Laparoscopic Appendectomy Surgeon & OT Package: Rs 52,000
   3. CBC & CRP Lab Panel (Day 1): Rs 1,600
   4. CBC & CRP Lab Panel (Duplicate Entry Day 1): Rs 1,600
   5. PPE Kit, Sanitizer, Thermometer & Non-Medical Admission Kit: Rs 6,400
   6. Unlinked Orthopedic Knee Brace (Mismatch with Appendectomy): Rs 9,500
   7. Post-op Antibiotics & IV Fluids: Rs 11,400
   TOTAL BILLED: Rs 170,000
   ```
5. **Expected Result**: Green success banner appears, modal closes, new claim appears at the top of the workspace claim strip, and **Attached Packet Documents** displays extracted fields and OCR confidence.

---

### B. Policy Coverage Validation (Clause Citations)
**What to test**: Exact policy clause evaluation and financial deductions.

| Clause | Test Claim to Open | Expected Finding in Reviewer Workbench |
| :--- | :--- | :--- |
| `Clause 2.1` (Waiting Period) | `CLM-2026-8310` (Lakshmi Narayanan) | Tenure > 24 months verified (`pass`) |
| `Clause 3.4` (Network Status) | `CLM-2026-8412` (Rajesh Verma) | Network provider cashless eligible |
| `Clause 4.2(b)` (Room Cap & Proration) | `CLM-2026-9081` (Vikram Sethi) or `CLM-2026-8412` | Deluxe room > `₹8,000/day` triggers deduction (`-₹31,500` on `CLM-2026-9081`) |
| `Clause 4.5` (Non-Medical Consumables) | `CLM-2026-9081` or `CLM-2026-8412` | PPE / Admission Kit excluded (`-₹6,400` / `-₹8,500`) |
| `Clause 5.1` (Implant Sub-Limit) | `CLM-2026-8310` (Lakshmi Narayanan) | Knee implant capped per schedule (`warning`) |
| `Clause 5.3` (Senior Co-Pay 10%) | `CLM-2026-9081` (64M) or `CLM-2026-8310` (66F) | 10% senior co-pay applied |
| `Clause 6.2` (Medical Necessity) | `CLM-2026-9081` or `CLM-2026-8455` | Flagged due to unsupported extra stay days / unlinked charges |

Also open **Guidelines & Rules** in the top navigation to inspect all **7 Policy Clauses** and **Storage: MongoDB (`clearward`)**.

---

### C. Medical Necessity & Length-of-Stay (LOS) Validation
**What to test**: Clinical stay benchmarking against the 6 LOS guideline rows.

- **Within Guideline**: Open `CLM-2026-8390` (Meera Krishnan — `2 days` vs `1–3 days` in `LOS-SURG-02`) or `CLM-2026-8310` (Lakshmi Narayanan — `4 days` vs `3–5 days` in `LOS-ORTHO-04`).
- **Exceeds Benchmark**: Open `CLM-2026-9081` (Vikram Sethi — `7 days` vs `1–3 days` in `LOS-SURG-06`) or `CLM-2026-8455` (Arjun Nair — `5 days` vs `2–4 days` in `LOS-INF-03`).
- **Expected Result**: **Clinical Length-of-Stay Validation** card highlights actual days vs. guideline range and states that clinical justification is required.

---

### D. Billing Anomalies & Missing Document Detection
**What to test**: Line-item anomaly detection and packet completeness resolution.

1. **Billing Anomalies**: Switch to **TPA Reviewer** (`kavita.rao@apexhealth.demo`) and open `CLM-2026-9081` (Vikram Sethi) or `CLM-2026-8412` (Rajesh Verma). Check **Itemized Billing Anomaly Audit** for:
   - `Inflated Tariff` — Deluxe Suite Room Rent
   - `Duplicate` — CBC & CRP Lab Panel (Duplicate Entry Day 1)
   - `Non-Medical Consumable` — PPE Kit, Sanitizer, Thermometer & Non-Medical Admission Kit
   - `Mismatch` — Unlinked Orthopedic Knee Brace
2. **Missing Document Resolution**: Switch to **Hospital Desk**, select `CLM-2026-8390` (Meera Krishnan), choose `Diagnostic Report`, and paste:
   ```text
   USG Abdomen Report: Multiple calculi (largest 14mm) in gallbladder lumen with mild wall thickening (4mm). Common bile duct normal (5mm). Pre-op fitness cleared.
   ```
   Click **Extract Document & Update Claim** and verify the checklist updates and the green notification appears.

---

### E. Human Reviewer Adjudication & Audit Trail
**What to test**: Human-in-the-loop decisions and immutable audit persistence.

1. Sign in as **TPA Reviewer** (`kavita.rao@apexhealth.demo`) and select `CLM-2026-9081` or `CLM-2026-8455`.
2. Verify **Raise Query** / **Reject** require a rationale (try clicking without rationale to verify the red error alert).
3. Enter an **Admissible Override (₹)** (e.g., `98000`) and a rationale, then click **Approve** or **Raise Query**.
4. Open **Audit Trail** in the top navigation bar to verify the new event is persisted in MongoDB and click any row to jump back to that claim.

---

### F. Patient Status Tracker & Multilingual Voice Copilot
**What to test**: Patient-only RBAC isolation, status clarity, and multilingual Q&A / voice replies.

1. Sign out and log in as **`vikram.sethi@testpatient.demo`** / **`TestUser@2026`** (or pick **Rajesh Verma** / **Meera Krishnan** from the Demo Switcher).
2. Confirm **only the patient's own claim(s)** load in the workspace (`1` claim for Vikram: `CLM-2026-9081`) and **Audit Trail** is hidden.
3. Verify the **4-Step Claim Journey Stepper** highlights the current owner (`Hospital Desk` or `TPA Reviewer`), **Delay Reason**, and **Financial Clarity** (`Total Bill` vs. `Insurer Covers` vs. `Your Est. Share`).
4. In **Multilingual Voice & Status Copilot**, test:
   - Language: `English` → Click *"Why is my claim delayed and who holds it right now?"*
   - Language: `Hindi` → Send: `मेरा क्लेम क्यों रुका है और मुझे कितना देना होगा?`
   - Microphone button (**Speak** → ask *"How much will I have to pay out of pocket?"* → **Stop**) to test live audio transcription (`gemini-3.5-transcribe`) and spoken `.wav` reply (`gemini-3.8-flash-lite-tts`).
