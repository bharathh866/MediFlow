import { useEffect, useState } from 'react';
import { AlertCircle, Plus, X } from 'lucide-react';
import { AuditLogView } from './components/AuditLogView';
import { GuidelinesView } from './components/GuidelinesView';
import { HospitalDeskView } from './components/HospitalDeskView';
import { NewClaimModal } from './components/NewClaimModal';
import { PatientTrackerView } from './components/PatientTrackerView';
import { ReviewerWorkbenchView } from './components/ReviewerWorkbenchView';
import {
  AuditEvent,
  ClaimRecord,
  HealthStatus,
  LosGuidelineRule,
  PolicyClauseRule,
  RoleView,
  TopSection,
} from './types';
import { formatINR, getStatusStyle } from './utils/formatters';

export default function App() {
  const [section, setSection] = useState<TopSection>('workspace');
  const [roleView, setRoleView] = useState<RoleView>('reviewer');
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [selectedClaimId, setSelectedClaimId] = useState<string>('');
  const [policyClauses, setPolicyClauses] = useState<PolicyClauseRule[]>([]);
  const [losGuidelines, setLosGuidelines] = useState<LosGuidelineRule[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNewClaimModal, setShowNewClaimModal] = useState(false);

  async function loadInitialData() {
    setLoading(true);
    try {
      const [healthRes, claimsRes, guidesRes, auditRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/claims'),
        fetch('/api/guidelines'),
        fetch('/api/audit-logs'),
      ]);

      const [healthData, claimsData, guidesData, auditData] = await Promise.all([
        healthRes.json(),
        claimsRes.json(),
        guidesRes.json(),
        auditRes.json(),
      ]);

      setHealth(healthData);
      const list: ClaimRecord[] = claimsData.claims || [];
      setClaims(list);
      if (list.length > 0 && !selectedClaimId) {
        setSelectedClaimId(list[0].id);
      }
      setPolicyClauses(guidesData.policyClauses || []);
      setLosGuidelines(guidesData.losGuidelines || []);
      setAuditEvents(auditData.auditEvents || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load claims workspace.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInitialData();
  }, []);

  async function refreshAuditLogs() {
    try {
      const res = await fetch('/api/audit-logs');
      const data = await res.json();
      if (res.ok && data.auditEvents) {
        setAuditEvents(data.auditEvents);
      }
    } catch {
      // Non-critical background refresh
    }
  }

  function handleClaimUpdated(updated: ClaimRecord) {
    setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedClaimId(updated.id);
    void refreshAuditLogs();
  }

  function handleClaimCreated(created: ClaimRecord) {
    setClaims((prev) => [created, ...prev]);
    setSelectedClaimId(created.id);
    setSection('workspace');
    void refreshAuditLogs();
  }

  const activeClaim = claims.find((c) => c.id === selectedClaimId) ?? claims[0];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F7] text-[#0F172A]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setSection('workspace')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ClearWard
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setSection('workspace')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'workspace'
                  ? 'border-[#0F766E] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={() => setSection('guidelines')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'guidelines'
                  ? 'border-[#0F766E] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Guidelines &amp; Rules
            </button>
            <button
              type="button"
              onClick={() => setSection('audit')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'audit'
                  ? 'border-[#0F766E] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Audit Trail
            </button>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setShowNewClaimModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Claim Intake
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6 space-y-6">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-center justify-between gap-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-[#DC2626]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-500 hover:text-red-700 cursor-pointer"
              aria-label="Dismiss alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            <div className="h-16 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        ) : section === 'guidelines' ? (
          <GuidelinesView
            policyClauses={policyClauses}
            losGuidelines={losGuidelines}
            health={health}
          />
        ) : section === 'audit' ? (
          <AuditLogView
            auditEvents={auditEvents}
            onSelectClaim={(claimId) => {
              setSelectedClaimId(claimId);
              setSection('workspace');
              setRoleView('reviewer');
            }}
          />
        ) : !activeClaim ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <h2 className="text-lg font-semibold text-slate-900">No Claims Loaded</h2>
            <p className="text-sm text-slate-500 mt-1 mb-4">
              Start by submitting a new cashless hospitalization packet.
            </p>
            <button
              type="button"
              onClick={() => setShowNewClaimModal(true)}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] cursor-pointer"
            >
              New Claim Intake
            </button>
          </div>
        ) : (
          <>
            {/* Workspace Toolbar: Claim Selector + Role Switcher */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              {/* Active Claim Selector Strip */}
              <div className="flex flex-wrap items-center gap-2">
                {claims.map((c) => {
                  const isSelected = c.id === activeClaim.id;
                  const st = getStatusStyle(c.status);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedClaimId(c.id)}
                      className={`text-left px-3.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50/70 text-slate-800 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold">{c.claimNumber}</span>
                        <span aria-hidden="true" className="opacity-40">
                          ·
                        </span>
                        <span
                          className={`font-medium ${
                            isSelected ? 'text-emerald-300' : st.textColor
                          }`}
                        >
                          {st.label}
                        </span>
                      </div>
                      <div
                        className={`text-xs mt-0.5 truncate max-w-[200px] ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {c.patientName} · {formatINR(c.claimedAmount)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Unified Role Switcher */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto shrink-0">
                {(
                  [
                    { id: 'hospital', label: 'Hospital Desk' },
                    { id: 'reviewer', label: 'Claims Reviewer' },
                    { id: 'patient', label: 'Patient Tracker' },
                  ] as const
                ).map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setRoleView(role.id)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      roleView === role.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {role.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Role Content */}
            {roleView === 'hospital' && (
              <HospitalDeskView
                claim={activeClaim}
                onClaimUpdated={handleClaimUpdated}
                onError={setErrorMsg}
              />
            )}
            {roleView === 'reviewer' && (
              <ReviewerWorkbenchView
                claim={activeClaim}
                onClaimUpdated={handleClaimUpdated}
                onError={setErrorMsg}
              />
            )}
            {roleView === 'patient' && (
              <PatientTrackerView claim={activeClaim} onError={setErrorMsg} />
            )}
          </>
        )}
      </main>

      <NewClaimModal
        open={showNewClaimModal}
        onClose={() => setShowNewClaimModal(false)}
        onClaimCreated={handleClaimCreated}
        onError={setErrorMsg}
      />
    </div>
  );
}
