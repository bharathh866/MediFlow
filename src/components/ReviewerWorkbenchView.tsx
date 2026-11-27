import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AuthUser, ClaimRecord } from '../types';
import { authFetch } from '../utils/api';
import { formatDateTime, formatINR, getStatusStyle } from '../utils/formatters';

interface ReviewerWorkbenchViewProps {
  claim: ClaimRecord;
  currentUser: AuthUser;
  onClaimUpdated: (updated: ClaimRecord) => void;
  onSuccess?: (msg: string) => void;
  onError: (msg: string) => void;
}

export const ReviewerWorkbenchView: React.FC<ReviewerWorkbenchViewProps> = ({
  claim,
  currentUser,
  onClaimUpdated,
  onSuccess,
  onError,
}) => {
  const [rationale, setRationale] = useState('');
  const [adjustedAmount, setAdjustedAmount] = useState<string>(String(claim.admissibleAmount));
  const [submittingDecision, setSubmittingDecision] = useState<string | null>(null);

  const statusMeta = getStatusStyle(claim.status);
  const isApproved = claim.status === 'Approved';
  const isRejected = claim.status === 'Rejected';
  const isFinalized = isApproved || isRejected;

  React.useEffect(() => {
    setAdjustedAmount(String(claim.admissibleAmount));
    setRationale('');
  }, [claim.id, claim.admissibleAmount]);

  async function submitDecision(decision: 'Approve' | 'Query' | 'Reject') {
    if (isFinalized) {
      onError(`Claim ${claim.claimNumber} is already ${claim.status} and cannot be changed.`);
      return;
    }
    if ((decision === 'Query' || decision === 'Reject') && !rationale.trim()) {
      onError('Please enter a rationale before raising a Query or Rejecting the claim.');
      return;
    }
    setSubmittingDecision(decision);
    try {
      const parsedAmount = Number(adjustedAmount);
      const res = await authFetch(`/api/claims/${encodeURIComponent(claim.id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          rationale: rationale.trim(),
          adjustedAdmissibleAmount: Number.isFinite(parsedAmount) ? parsedAmount : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record reviewer decision.');
      }
      onClaimUpdated(data.claim);
      setRationale('');
      onSuccess?.(
        `Decision (${decision}) saved for claim ${data.claim.claimNumber}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to submit decision.');
    } finally {
      setSubmittingDecision(null);
    }
  }

  const losPct = Math.min(
    100,
    Math.round((claim.losAssessment.actualDays / Math.max(1, claim.losAssessment.expectedMaxDays + 2)) * 100)
  );

  return (
    <div className="space-y-6">
      {/* Claim Journey & Key Metrics Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div>
            <div className="text-xs text-slate-500">Current Claim Owner</div>
            <div className="text-base font-semibold text-slate-900 mt-1">
              {claim.currentOwner}
            </div>
            <div className={`text-xs font-medium mt-0.5 ${statusMeta.textColor}`}>
              Status: {statusMeta.label}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">Billed vs. Admissible</div>
            <div className="text-base font-semibold text-slate-900 font-mono tabular-nums mt-1">
              {formatINR(claim.admissibleAmount)}{' '}
              <span className="text-xs font-normal text-slate-500">
                / {formatINR(claim.claimedAmount)}
              </span>
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
              Est. Patient Share: {formatINR(claim.estimatedPatientOwed)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">AI Triage & Routing</div>
            <div className="text-base font-semibold text-slate-900 font-mono tabular-nums mt-1">
              {claim.aiConfidence}% Confidence
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              Recommendation: {claim.aiRecommendation}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">Pending Action / Delay Reason</div>
            <div className="text-xs text-slate-800 mt-1 leading-relaxed">
              {claim.delayReason || claim.pendingAction}
            </div>
          </div>
        </div>
      </section>

      {/* Two-Column Reviewer Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Clause-Cited Coverage & Itemized Billing Audit */}
        <div className="lg:col-span-7 space-y-6">
          {/* Policy Clause Coverage Checks */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Policy Coverage & Clause Citations
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {claim.planName} · Policy {claim.policyNumber}
                </p>
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Room Cap: {formatINR(claim.policyRoomCapPerDay)}/day
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {claim.clauseEvaluations.map((clause) => (
                <div key={clause.clauseId} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-mono text-xs font-semibold text-[#0F766E]">
                          {clause.clauseId}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-semibold text-slate-900">{clause.title}</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {clause.explanation}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        Citation: &ldquo;{clause.citationText}&rdquo;
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {clause.status === 'pass' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Pass
                        </span>
                      )}
                      {clause.status === 'warning' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Prorated
                        </span>
                      )}
                      {clause.status === 'fail' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626]">
                          <XCircle className="w-3.5 h-3.5" />
                          Flagged
                        </span>
                      )}
                      {clause.deductionAmount > 0 && (
                        <div className="text-xs font-mono tabular-nums text-slate-700 mt-1">
                          -{formatINR(clause.deductionAmount)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Itemized Billing Audit Table */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Itemized Billing Anomaly Audit
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Flags duplicate lab entries, inflated tariffs, non-medical consumables, and clinical mismatches
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 pr-3 font-medium">Line Item & Finding</th>
                    <th className="py-2.5 px-2 font-medium text-right">Billed</th>
                    <th className="py-2.5 px-2 font-medium text-right">Admissible</th>
                    <th className="py-2.5 pl-2 font-medium text-right">Audit Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {claim.billItems.map((item) => {
                    const isFlagged = item.anomalyType !== 'Valid';
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900">{item.description}</div>
                          <div className="text-slate-500 mt-0.5">
                            {item.category} · {item.anomalyReason}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatINR(item.billedAmount)}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatINR(item.admissibleAmount)}
                        </td>
                        <td className="py-3 pl-2 text-right whitespace-nowrap">
                          {isFlagged ? (
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                item.anomalyType === 'Duplicate' || item.anomalyType === 'Mismatch'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#D97706]'
                              }`}
                            >
                              <AlertCircle className="w-3.5 h-3.5" />
                              {item.anomalyType}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-[#16A34A]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Valid
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right 5 Cols: LOS Benchmark, Human-in-the-Loop Decision, & Audit Trail */}
        <div className="lg:col-span-5 space-y-6">
          {/* Clinical Length-of-Stay Guideline Check */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Clinical Length-of-Stay Validation
              </h3>
              <span className="font-mono text-xs text-slate-500">
                {claim.losAssessment.guidelineId}
              </span>
            </div>

            <div className="flex items-baseline justify-between text-sm mb-2">
              <span className="text-slate-600">{claim.losAssessment.diagnosisGroup}</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {claim.losAssessment.actualDays} days actual
              </span>
            </div>

            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mb-2">
              <div
                className={`h-full rounded-full ${
                  claim.losAssessment.status === 'within_guideline'
                    ? 'bg-[#16A34A]'
                    : claim.losAssessment.status === 'borderline'
                      ? 'bg-[#D97706]'
                      : 'bg-[#DC2626]'
                }`}
                style={{ width: `${losPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums mb-3">
              <span>
                Guideline Range: {claim.losAssessment.expectedMinDays}–
                {claim.losAssessment.expectedMaxDays} days
              </span>
              <span
                className={`font-sans font-semibold ${
                  claim.losAssessment.status === 'within_guideline'
                    ? 'text-[#16A34A]'
                    : 'text-[#DC2626]'
                }`}
              >
                {claim.losAssessment.status === 'within_guideline'
                  ? 'Within Guideline'
                  : 'Exceeds Benchmark'}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {claim.losAssessment.explanation}
            </p>
          </section>

          {/* Human Reviewer Adjudication Panel */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-base font-semibold text-slate-900">
                Reviewer Adjudication
              </h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Every action updates claim ownership, patient updates, and the immutable MongoDB audit trail.
            </p>

            {isFinalized && (
              <div
                className={`mb-4 flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs ${
                  isApproved
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Decision Locked ({claim.status}):</span> Once a
                  claim is approved or rejected, its adjudication state cannot be changed.
                </div>
              </div>
            )}

            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Authenticated Reviewer
                  </label>
                  <div className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium truncate">
                    {currentUser.name}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Admissible Override (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={claim.claimedAmount}
                    value={adjustedAmount}
                    disabled={isFinalized}
                    onChange={(e) => setAdjustedAmount(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reviewer Rationale / Hospital Query Instruction
                </label>
                <textarea
                  rows={3}
                  value={rationale}
                  disabled={isFinalized}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder={
                    isFinalized
                      ? `Claim is finalized as ${claim.status}.`
                      : 'Enter approval note, missing document query, or rejection clause rationale...'
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => submitDecision('Approve')}
                  disabled={isFinalized || submittingDecision !== null}
                  aria-disabled={isFinalized}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#16A34A] rounded-lg transition-colors whitespace-nowrap ${
                    isFinalized
                      ? isApproved
                        ? 'ring-2 ring-emerald-600/30 cursor-not-allowed'
                        : 'opacity-35 cursor-not-allowed'
                      : 'hover:bg-[#15803D] disabled:opacity-60 cursor-pointer'
                  }`}
                >
                  {submittingDecision === 'Approve' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isApproved ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : null}
                  {isApproved ? 'Approved' : 'Approve'}
                </button>
                <button
                  type="button"
                  onClick={() => submitDecision('Query')}
                  disabled={isFinalized || submittingDecision !== null}
                  aria-disabled={isFinalized}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#D97706] rounded-lg transition-colors whitespace-nowrap ${
                    isFinalized
                      ? 'opacity-35 cursor-not-allowed'
                      : 'hover:bg-[#B45309] disabled:opacity-60 cursor-pointer'
                  }`}
                >
                  {submittingDecision === 'Query' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Raise Query
                </button>
                <button
                  type="button"
                  onClick={() => submitDecision('Reject')}
                  disabled={isFinalized || submittingDecision !== null}
                  aria-disabled={isFinalized}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#DC2626] rounded-lg transition-colors whitespace-nowrap ${
                    isFinalized
                      ? isRejected
                        ? 'ring-2 ring-red-600/30 cursor-not-allowed'
                        : 'opacity-35 cursor-not-allowed'
                      : 'hover:bg-[#B91C1C] disabled:opacity-60 cursor-pointer'
                  }`}
                >
                  {submittingDecision === 'Reject' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isRejected ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : null}
                  {isRejected ? 'Rejected' : 'Reject'}
                </button>
              </div>
            </div>
          </section>

          {/* Claim Audit History */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-slate-500" />
              <h3 className="text-base font-semibold text-slate-900">Claim Audit Trail</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {claim.auditTrail.map((ev) => (
                <div key={ev.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {ev.actorRole} · {ev.actorName}
                    </span>
                    <span className="font-mono tabular-nums">{formatDateTime(ev.timestamp)}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-1">{ev.action}</div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{ev.rationale}</p>
                  {ev.citedClauses.length > 0 && (
                    <div className="text-[11px] font-mono text-[#0F766E] mt-1">
                      Clauses: {ev.citedClauses.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
