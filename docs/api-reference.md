# ClearWard REST API Reference

Base URL: `http://localhost:3000/api` (served alongside the React frontend on port `3000`).

---

## 1. Health & Persistence Status

### `GET /api/health`
Returns server readiness, active storage mode (`mongodb` or `memory`), database name, Gemini API key presence, and any MongoDB connection guidance.

**Response `200 OK`**
```json
{
  "ok": true,
  "storageMode": "mongodb",
  "dbName": "clearward",
  "hasGeminiKey": true,
  "mongoNote": null
}
```

---

## 2. Claims Lifecycle

### `GET /api/claims`
Lists all claims sorted by `updatedAt` descending.

### `GET /api/claims/:id`
Fetches a single `ClaimRecord` by `id`. Returns `404` if not found.

### `POST /api/claims`
Creates a new claim packet. Accepts `multipart/form-data` (optional `file`) or JSON fields (`samplePath`, `rawText`, `patientName`, `policyNumber`, `hospitalName`, `diagnosis`, `admissionDate`, `dischargeDate`, `estimatedAmount`).
- Runs `extractClaimDocument()` (`gemini-4-hydrogen`) when a file, sample scan, or raw text is supplied.
- Automatically runs `runFullClaimAudit()` against policy clauses and LOS guidelines before persisting.
- **Response `201 Created`**: `{ "claim": ClaimRecord }`

### `POST /api/claims/:id/documents`
Attaches and extracts an additional document onto an existing claim. Accepts `multipart/form-data` (`file`, `samplePath`, `rawText`, `docType`, `runAudit`).
- Appends the extracted `ClaimDocument` and any new `BillLineItem` rows.
- Automatically re-runs the full AI audit when `runAudit !== "false"`.
- **Response `200 OK`**: `{ "claim": ClaimRecord, "document": ClaimDocument }`

### `POST /api/claims/:id/audit`
Re-runs the full Gemini Policy, LOS, and Billing Anomaly Audit on the active claim, updates status/owner/patient summary, and appends an audit event.
- **Response `200 OK`**: `{ "claim": ClaimRecord }`

### `POST /api/claims/:id/decision`
Human reviewer adjudication endpoint.

**Request Body**
```json
{
  "decision": "Approve | Query | Reject",
  "rationale": "Verified discharge summary and adjusted non-medical consumables.",
  "reviewerName": "Dr. Kavita Rao (Claims MD)",
  "adjustedAdmissibleAmount": 125800
}
```
- `rationale` is required for `Query` and `Reject` (`400 Bad Request` if omitted).
- **Response `200 OK`**: `{ "claim": ClaimRecord }`

---

## 3. Multilingual Voice & Text Copilot

### `POST /api/claims/:id/voice-query`
Processes a patient voice recording or text question grounded strictly in the active claim's database record.

**Request Body**
```json
{
  "audioBase64": "<optional base64 audio>",
  "mimeType": "audio/webm",
  "textQuery": "Why is my claim delayed?",
  "language": "Hindi"
}
```
- If `audioBase64` + `mimeType` are provided, transcribes speech using `gemini-3.5-transcribe`.
- Generates a plain-language answer in `language` with cited policy clauses using `gemini-4-hydrogen`.
- Synthesizes spoken `.wav` audio using `gemini-3.8-flash-lite-tts`.

**Response `200 OK`**
```json
{
  "transcript": "Why is my claim delayed?",
  "answerText": "...",
  "citedClauses": ["Clause 4.2(b)", "Clause 4.5"],
  "language": "Hindi",
  "audioBase64": "<base64 WAV>",
  "audioMimeType": "audio/wav"
}
```

---

## 4. Reference Rules & Audit Logs

### `GET /api/guidelines`
Returns `{ "policyClauses": PolicyClauseRule[], "losGuidelines": LosGuidelineRule[] }`.

### `GET /api/audit-logs?claimId=<optional>`
Returns `{ "auditEvents": AuditEvent[] }` sorted newest-first (up to 200 records).
