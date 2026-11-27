import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, ScanEye, Upload, X } from 'lucide-react';
import { ClaimRecord } from '../types';
import { authFetch } from '../utils/api';
import { SAMPLE_DOCUMENTS } from '../utils/formatters';

interface NewClaimModalProps {
  open: boolean;
  onClose: () => void;
  onClaimCreated: (claim: ClaimRecord, warning?: string) => void;
  onError: (msg: string) => void;
}

export const NewClaimModal: React.FC<NewClaimModalProps> = ({
  open,
  onClose,
  onClaimCreated,
  onError,
}) => {
  const [patientName, setPatientName] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [policyNumber, setPolicyNumber] = useState('POL-SH-558120');
  const [hospitalName, setHospitalName] = useState('Metro Heart & Multispecialty Hospital');
  const [diagnosis, setDiagnosis] = useState('');
  const [admissionDate, setAdmissionDate] = useState('2026-11-24');
  const [dischargeDate, setDischargeDate] = useState('2026-11-27');
  const [estimatedAmount, setEstimatedAmount] = useState('');
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSamplePath, setSelectedSamplePath] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setModalError(null);
    }
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    if (!selectedFile && !selectedSamplePath && !rawText.trim() && !patientName.trim()) {
      const msg = 'Provide a scanned document, choose a sample scan, or enter patient intake details.';
      setModalError(msg);
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      if (patientName.trim()) formData.append('patientName', patientName.trim());
      if (patientEmail.trim()) formData.append('patientEmail', patientEmail.trim());
      if (policyNumber.trim()) formData.append('policyNumber', policyNumber.trim());
      if (hospitalName.trim()) formData.append('hospitalName', hospitalName.trim());
      if (diagnosis.trim()) formData.append('diagnosis', diagnosis.trim());
      if (admissionDate) formData.append('admissionDate', admissionDate);
      if (dischargeDate) formData.append('dischargeDate', dischargeDate);
      if (estimatedAmount.trim()) formData.append('estimatedAmount', estimatedAmount.trim());
      if (rawText.trim()) formData.append('rawText', rawText.trim());
      if (selectedFile) {
        formData.append('file', selectedFile);
      } else if (selectedSamplePath) {
        formData.append('samplePath', selectedSamplePath);
      }

      const res = await authFetch('/api/claims', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create claim.');
      }

      onClaimCreated(data.claim, data.warning);
      onClose();
      setPatientName('');
      setPatientEmail('');
      setDiagnosis('');
      setEstimatedAmount('');
      setRawText('');
      setSelectedFile(null);
      setSelectedSamplePath('');
      setModalError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create new claim.';
      setModalError(msg);
      onError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">New Cashless Claim Intake</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a handwritten prescription or scanned bill — ClearWard extracts fields and audits coverage automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {modalError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-[#DC2626]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{modalError}</span>
              </div>
              <button
                type="button"
                onClick={() => setModalError(null)}
                className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
                aria-label="Dismiss modal error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* Quick Sample Scan Selection */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              1. Upload Document or Use a Sample Medical Scan
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-3">
              {SAMPLE_DOCUMENTS.map((sample) => {
                const active = selectedSamplePath === sample.path;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      setSelectedSamplePath(active ? '' : sample.path);
                      setSelectedFile(null);
                    }}
                    className={`p-3 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F766E]/5 border-[#0F766E] text-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold">{sample.title}</div>
                    <div className="text-[11px] text-slate-500 mt-1">{sample.docType}</div>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-center gap-2 px-4 py-3 border border-dashed border-slate-300 rounded-lg bg-slate-50/70 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              <Upload className="w-4 h-4 text-slate-400" />
              <span>
                {selectedFile
                  ? `Selected: ${selectedFile.name}`
                  : 'Or upload your own JPG, PNG, WebP, or PDF packet'}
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

          {/* Optional Structured Overrides */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Patient Name (Optional if in scan)
              </label>
              <input
                type="text"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Auto-extracted from scan"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Patient Email (Optional, links to patient login)
              </label>
              <input
                type="email"
                value={patientEmail}
                onChange={(e) => setPatientEmail(e.target.value)}
                placeholder="patient@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Policy Number
              </label>
              <input
                type="text"
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Hospital Name
              </label>
              <input
                type="text"
                value={hospitalName}
                onChange={(e) => setHospitalName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Estimated Claim Amount (₹)
              </label>
              <input
                type="number"
                value={estimatedAmount}
                onChange={(e) => setEstimatedAmount(e.target.value)}
                placeholder="Auto-summed from bill"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Admission Date
              </label>
              <input
                type="date"
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Discharge / Expected Date
              </label>
              <input
                type="date"
                value={dischargeDate}
                onChange={(e) => setDischargeDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Unstructured Clinical Summary / Bill Text (Optional)
            </label>
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Or paste raw clinical notes, itemized charges, or pre-auth summary..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extracting & Auditing...</span>
                </>
              ) : (
                <>
                  <ScanEye className="w-4 h-4" />
                  <span>Submit & Run AI Audit</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
