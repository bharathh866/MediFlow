import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  ScanEye,
  Sparkles,
  Upload,
} from 'lucide-react';
import { ClaimDocument, ClaimRecord, DocType } from '../types';
import { authFetch } from '../utils/api';
import { formatDateTime, formatINR, SAMPLE_DOCUMENTS } from '../utils/formatters';

interface HospitalDeskViewProps {
  claim: ClaimRecord;
  onClaimUpdated: (updated: ClaimRecord) => void;
  onSuccess?: (msg: string) => void;
  onError: (msg: string) => void;
}

const DOC_TYPES: DocType[] = [
  'Handwritten Prescription',
  'Itemized Bill',
  'Discharge Summary',
  'Diagnostic Report',
  'Policy Schedule',
];

export const HospitalDeskView: React.FC<HospitalDeskViewProps> = ({
  claim,
  onClaimUpdated,
  onSuccess,
  onError,
}) => {
  const [selectedDocType, setSelectedDocType] = useState<DocType>('Diagnostic Report');
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSamplePath, setSelectedSamplePath] = useState<string>('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isAuditing, setIsAuditing] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string>(claim.documents[0]?.id ?? '');
  const [brokenPreviews, setBrokenPreviews] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setActiveDocId(claim.documents[0]?.id ?? '');
  }, [claim.id]);

  const activeDoc: ClaimDocument | undefined =
    claim.documents.find((d) => d.id === activeDocId) ?? claim.documents[0];

  const presentDocTypes = new Set(claim.documents.map((d) => d.docType));

  async function handleExtractAndAttach(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile && !selectedSamplePath && !rawText.trim()) {
      onError('Select a file, choose a sample medical scan, or paste clinical text to extract.');
      return;
    }
    setIsExtracting(true);
    try {
      const formData = new FormData();
      formData.append('docType', selectedDocType);
      formData.append('runAudit', 'true');
      if (selectedFile) {
        formData.append('file', selectedFile);
      } else if (selectedSamplePath) {
        formData.append('samplePath', selectedSamplePath);
      }
      if (rawText.trim()) {
        formData.append('rawText', rawText.trim());
      }

      const res = await authFetch(`/api/claims/${encodeURIComponent(claim.id)}/documents`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document extraction failed.');
      }
      onClaimUpdated(data.claim);
      if (data.document?.id) {
        setActiveDocId(data.document.id);
      }
      setSelectedFile(null);
      setSelectedSamplePath('');
      setRawText('');
      onSuccess?.(
        `Extracted ${data.document?.docType || 'document'} and updated claim ${data.claim.claimNumber}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to extract document.');
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleRunAudit() {
    setIsAuditing(true);
    try {
      const res = await authFetch(`/api/claims/${encodeURIComponent(claim.id)}/audit`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI audit failed.');
      }
      onClaimUpdated(data.claim);
      onSuccess?.(
        `AI completeness & policy audit completed for ${data.claim.claimNumber} (${data.claim.aiConfidence}% confidence).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to complete AI audit.');
    } finally {
      setIsAuditing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Status & Completeness Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{claim.claimNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.hospitalName}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.networkStatus} Provider</span>
            </div>
            <h2 className="text-xl font-semibold text-slate-900 mt-1">
              {claim.patientName} — {claim.diagnosis}
            </h2>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleRunAudit}
              disabled={isAuditing || isExtracting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuditing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{isAuditing ? 'Auditing Packet...' : 'Run Completeness & Policy Audit'}</span>
            </button>
          </div>
        </div>

        {/* Packet Completeness Strip */}
        <div className="pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <h3 className="text-xs font-semibold text-slate-500 tracking-wide mb-3">
              Mandatory Claim Packet Checklist
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {claim.requiredDocuments.map((reqDoc) => {
                const isPresent = presentDocTypes.has(reqDoc as DocType);
                return (
                  <div
                    key={reqDoc}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-sm ${
                      isPresent
                        ? 'bg-emerald-50/40 border-emerald-200/80 text-slate-800'
                        : 'bg-amber-50/50 border-amber-200 text-slate-800'
                    }`}
                  >
                    <span className="font-medium truncate pr-2">{reqDoc}</span>
                    {isPresent ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16A34A] whitespace-nowrap shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Attached
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D97706] whitespace-nowrap shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Missing
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
              <span>Current Desk Ownership</span>
              <span className="font-mono tabular-nums">
                AI Confidence: {claim.aiConfidence}%
              </span>
            </div>
            <p className="text-sm font-semibold text-slate-900">
              {claim.currentOwner} · {claim.status}
            </p>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {claim.pendingAction}
            </p>
            {claim.missingDocuments.length > 0 && (
              <p className="text-xs font-medium text-[#D97706] mt-2">
                Missing before release: {claim.missingDocuments.join(', ')}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Main Split: Upload & Vision OCR vs. Extracted Document Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Multimodal Upload & Vision Extraction */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-1">
            <ScanEye className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-base font-semibold text-slate-900">
              Upload & Vision OCR Intake
            </h3>
          </div>
          <p className="text-sm text-slate-500 mb-5">
            Attach scanned bills, handwritten prescriptions, or diagnostic reports. ClearWard extracts structured fields and updates the audit automatically.
          </p>

          <form onSubmit={handleExtractAndAttach} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Document Category
              </label>
              <select
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value as DocType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              >
                {DOC_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
              </select>
            </div>

            {/* File dropzone */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Upload Scanned Image or PDF
              </label>
              <label className="flex flex-col items-center justify-center px-4 py-5 border border-dashed border-slate-300 rounded-lg bg-slate-50/60 hover:bg-slate-50 cursor-pointer transition-colors">
                <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                <span className="text-sm font-medium text-slate-700 text-center">
                  {selectedFile
                    ? selectedFile.name
                    : 'Choose JPG, PNG, WebP, or PDF (max 10 MB)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedFile(f);
                    if (f) setSelectedSamplePath('');
                  }}
                />
              </label>
            </div>

            {/* One-Click Built-In Sample Document Presets */}
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Or Test Vision OCR with a Sample Scan
              </span>
              <div className="space-y-2">
                {SAMPLE_DOCUMENTS.map((sample) => {
                  const isSelected = selectedSamplePath === sample.path;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        setSelectedSamplePath(isSelected ? '' : sample.path);
                        setSelectedDocType(sample.docType);
                        setSelectedFile(null);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F766E]/5 border-[#0F766E] text-slate-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold">{sample.title}</div>
                      <div className="text-slate-500 mt-0.5">{sample.caption}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Raw Clinical Text Paste */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Additional Clinical Note / Unstructured Text (Optional)
              </label>
              <textarea
                rows={3}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste USG Abdomen finding, surgeon note, or itemized line text..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              />
            </div>

            <button
              type="submit"
              disabled={isExtracting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extracting with Gemini Vision & Re-Auditing...</span>
                </>
              ) : (
                <>
                  <ScanEye className="w-4 h-4" />
                  <span>Extract Document & Update Claim</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right: Attached Documents & Structured OCR Extraction */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Attached Packet Documents ({claim.documents.length})
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Total Claimed: {formatINR(claim.claimedAmount)}
            </span>
          </div>

          {claim.documents.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">No documents attached yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Upload a handwritten Rx, scanned bill, or pick a sample document on the left.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Document selector tabs */}
              <div className="flex flex-wrap gap-2 pb-3 border-b border-slate-100">
                {claim.documents.map((doc) => {
                  const active = activeDoc?.id === doc.id;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setActiveDocId(doc.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {doc.docType}
                    </button>
                  );
                })}
              </div>

              {activeDoc && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                  {/* Document Thumbnail / Preview */}
                  <div className="md:col-span-5">
                    {activeDoc.previewUrl && !brokenPreviews[activeDoc.id] ? (
                      <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                        <img
                          src={activeDoc.previewUrl}
                          alt={`${activeDoc.docType} — ${activeDoc.fileName}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenPreviews((prev) => ({ ...prev, [activeDoc.id]: true }))
                          }
                          className="w-full h-auto max-h-80 object-contain bg-white"
                        />
                      </div>
                    ) : (
                      <div className="border border-slate-200 rounded-lg bg-slate-50 p-6 text-center">
                        <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                        <p className="text-xs font-medium text-slate-700 break-all">
                          {activeDoc.fileName}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">Text / PDF Record</p>
                      </div>
                    )}
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <span className="truncate max-w-[160px]">{activeDoc.fileName}</span>
                      <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                        OCR {activeDoc.ocrConfidence}%
                      </span>
                    </div>
                  </div>

                  {/* Extracted Fields Table */}
                  <div className="md:col-span-7 space-y-4">
                    <div>
                      <div className="text-xs text-slate-500 mb-1">
                        Extracted Summary · {formatDateTime(activeDoc.uploadedAt)}
                      </div>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {activeDoc.rawSummary}
                      </p>
                    </div>

                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="py-2 px-3 font-medium">Extracted Field</th>
                            <th className="py-2 px-3 font-medium">Structured Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {Object.entries(activeDoc.extractedFields).map(([k, v]) => (
                            <tr key={k}>
                              <td className="py-2 px-3 text-slate-500 font-medium capitalize">
                                {k.replace(/([A-Z])/g, ' $1')}
                              </td>
                              <td className="py-2 px-3 text-slate-900 font-mono">
                                {Array.isArray(v) ? v.join(', ') : String(v)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
