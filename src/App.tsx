import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, LogOut, Plus, X } from 'lucide-react';
import { AuditLogView } from './components/AuditLogView';
import { AuthView } from './components/AuthView';
import { GuidelinesView } from './components/GuidelinesView';
import { HospitalDeskView } from './components/HospitalDeskView';
import { NewClaimModal } from './components/NewClaimModal';
import { PatientTrackerView } from './components/PatientTrackerView';
import { ReviewerWorkbenchView } from './components/ReviewerWorkbenchView';
import {
  AuditEvent,
  AuthUser,
  ClaimRecord,
  DemoAccountSummary,
  HealthStatus,
  LosGuidelineRule,
  PolicyClauseRule,
  RoleView,
  TopSection,
} from './types';
import { authFetch, setSessionToken, setUnauthorizedHandler } from './utils/api';
import { formatINR, getStatusStyle } from './utils/formatters';

function getRoleDisplayName(role: RoleView): string {
  switch (role) {
    case 'hospital':
      return 'Hospital Desk';
    case 'reviewer':
      return 'TPA Reviewer';
    default:
      return 'Patient';
  }
}

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [section, setSection] = useState<TopSection>('workspace');
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [selectedClaimId, setSelectedClaimId] = useState<string>('');
  const [policyClauses, setPolicyClauses] = useState<PolicyClauseRule[]>([]);
  const [losGuidelines, setLosGuidelines] = useState<LosGuidelineRule[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showNewClaimModal, setShowNewClaimModal] = useState(false);

  function showError(msg: string) {
    setSuccessMsg(null);
    setErrorMsg(msg);
  }

  function showSuccess(msg: string) {
    setErrorMsg(null);
    setSuccessMsg(msg);
  }

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => setSuccessMsg(null), 6000);
    return () => window.clearTimeout(timer);
  }, [successMsg]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSessionToken(null);
      setAuthUser(null);
      setClaims([]);
      setAuditEvents([]);
      setSuccessMsg(null);
      setErrorMsg('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/auth/demo-accounts');
        const data = await res.json();
        if (res.ok && Array.isArray(data.accounts)) {
          setDemoAccounts(data.accounts);
        }
      } catch {
        // Demo accounts list optional
      }
    })();
  }, []);

  async function loadProtectedWorkspace(user: AuthUser) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const requests: Promise<Response>[] = [
        fetch('/api/health'),
        authFetch('/api/claims'),
        authFetch('/api/guidelines'),
      ];
      if (user.role !== 'patient') {
        requests.push(authFetch('/api/audit-logs'));
      }

      const responses = await Promise.all(requests);
      const [healthData, claimsData, guidesData, auditData] = await Promise.all(
        responses.map((r) => r.json())
      );

      setHealth(healthData);
      const list: ClaimRecord[] = claimsData.claims || [];
      setClaims(list);
      setSelectedClaimId(list[0]?.id ?? '');
      setPolicyClauses(guidesData.policyClauses || []);
      setLosGuidelines(guidesData.losGuidelines || []);
      setAuditEvents(auditData?.auditEvents || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load workspace data.'
      );
    } finally {
      setLoading(false);
    }
  }

  function handleAuthenticated(token: string, user: AuthUser) {
    setSessionToken(token);
    setAuthUser(user);
    setSection('workspace');
    void loadProtectedWorkspace(user);
  }

  function handleSignOut() {
    setSessionToken(null);
    setAuthUser(null);
    setClaims([]);
    setSelectedClaimId('');
    setAuditEvents([]);
    setSection('workspace');
    setErrorMsg(null);
    setSuccessMsg(null);
  }

  async function refreshAuditLogs() {
    if (!authUser || authUser.role === 'patient') return;
    try {
      const res = await authFetch('/api/audit-logs');
      const data = await res.json();
      if (res.ok && data.auditEvents) {
        setAuditEvents(data.auditEvents);
      }
    } catch {
      // Non-critical background refresh
    }
  }

  async function refreshClaimsFromServer(preferredClaimId?: string) {
    try {
      const res = await authFetch('/api/claims');
      const data = await res.json();
      if (res.ok && Array.isArray(data.claims)) {
        setClaims(data.claims);
        if (preferredClaimId) {
          setSelectedClaimId(preferredClaimId);
        }
      }
    } catch {
      // Optimistic state already holds the updated claim
    }
  }

  function handleClaimUpdated(updated: ClaimRecord) {
    setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedClaimId(updated.id);
    void refreshClaimsFromServer(updated.id);
    void refreshAuditLogs();
  }

  function handleClaimCreated(created: ClaimRecord, warning?: string) {
    setClaims((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
    setSelectedClaimId(created.id);
    setSection('workspace');
    if (warning) {
      showError(warning);
    } else {
      showSuccess(
        `Claim ${created.claimNumber} for ${created.patientName} saved and audited successfully.`
      );
    }
    void refreshClaimsFromServer(created.id);
    void refreshAuditLogs();
  }

  if (!authUser) {
    return (
      <AuthView
        demoAccounts={demoAccounts}
        onAuthenticated={handleAuthenticated}
      />
    );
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
            MediFlow
          </button>

          {/* Zone 2: Role-scoped single-line nav links */}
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
            {authUser.role !== 'patient' && (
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
            )}
          </nav>

          {/* Zone 3: Signed-in Account / Login Name & Primary CTA */}
          <div className="flex items-center gap-4 shrink-0">
            {authUser && (
              <div className="hidden sm:block text-xs text-right">
                <div className="font-semibold text-slate-900">{authUser.name}</div>
                <div className="text-slate-500">
                  {getRoleDisplayName(authUser.role)} · <span className="font-mono">{authUser.email}</span>
                </div>
              </div>
            )}

            {authUser.role === 'hospital' ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setShowNewClaimModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Claim Intake
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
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

        {successMsg && (
          <div
            role="status"
            className="flex items-center justify-between gap-4 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Reviewer Dashboard Summary Cards (Top of Page for Reviewers) */}
        {authUser.role === 'reviewer' && section === 'workspace' && (() => {
          const humanReviewCount = claims.filter((c) => c.status === 'Human Review' || c.status === 'AI Triage' || c.status === 'Intake').length;
          const queryRaisedCount = claims.filter((c) => c.status === 'Query Raised').length;
          const approvedCount = claims.filter((c) => c.status === 'Approved').length;
          const rejectedCount = claims.filter((c) => c.status === 'Rejected').length;
          return (
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs text-slate-500 font-medium">Human Review</div>
                <div className="text-2xl font-bold font-mono text-[#0F766E] mt-1">
                  {humanReviewCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Pending TPA adjudication</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs text-slate-500 font-medium">Query Raised</div>
                <div className="text-2xl font-bold font-mono text-[#D97706] mt-1">
                  {queryRaisedCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Waiting on hospital desk</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs text-slate-500 font-medium">Approved</div>
                <div className="text-2xl font-bold font-mono text-[#16A34A] mt-1">
                  {approvedCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Cleared for settlement</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs text-slate-500 font-medium">Rejected</div>
                <div className="text-2xl font-bold font-mono text-[#DC2626] mt-1">
                  {rejectedCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Under policy exclusion</div>
              </div>
            </section>
          );
        })()}

        {/* Authenticated Workspace Toolbar: Clean Responsive Claims Grid */}
        {section === 'workspace' ? (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Available Claims ({claims.length})</span>
              <span className="text-slate-400 font-normal">Click a claim card to inspect and adjudicate</span>
            </div>
            {claims.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                No linked claims found for <span className="font-mono">{authUser.email}</span>.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {claims.map((c) => {
                  const isSelected = activeClaim && c.id === activeClaim.id;
                  const st = getStatusStyle(c.status);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedClaimId(c.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-md ring-2 ring-slate-900/20'
                          : 'bg-slate-50/80 text-slate-900 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="font-mono font-semibold">{c.claimNumber}</span>
                        <span
                          className={`font-medium px-2 py-0.5 rounded text-[10px] ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-white border border-slate-200 ' + st.textColor
                          }`}
                        >
                          {st.label}
                        </span>
                      </div>
                      <div
                        className={`text-xs font-semibold truncate ${
                          isSelected ? 'text-slate-100' : 'text-slate-900'
                        }`}
                      >
                        {c.patientName}
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums mt-1 ${
                          isSelected ? 'text-emerald-300' : 'text-slate-600'
                        }`}
                      >
                        {formatINR(c.claimedAmount)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
            Viewing <span className="font-semibold text-slate-900">{section === 'guidelines' ? 'Guidelines & Rules' : 'Audit Trail'}</span>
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
        ) : section === 'audit' && authUser.role !== 'patient' ? (
          <AuditLogView
            auditEvents={auditEvents}
            onSelectClaim={(claimId) => {
              setSelectedClaimId(claimId);
              setSection('workspace');
            }}
          />
        ) : !activeClaim ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <h2 className="text-lg font-semibold text-slate-900">
              {authUser.role === 'patient'
                ? 'No Linked Claims Found'
                : 'No Claims Loaded'}
            </h2>
            <p className="text-sm text-slate-500 mt-1 mb-4 max-w-md mx-auto">
              {authUser.role === 'patient'
                ? 'Only claims matching your registered email or policy number appear here. Sign out to log in with another account.'
                : 'Start by submitting a new cashless hospitalization packet.'}
            </p>
            {authUser.role === 'hospital' && (
              <button
                type="button"
                onClick={() => setShowNewClaimModal(true)}
                className="px-4 py-2 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] cursor-pointer"
              >
                New Claim Intake
              </button>
            )}
          </div>
        ) : (
          <>
            {authUser.role === 'hospital' && (
              <HospitalDeskView
                claim={activeClaim}
                onClaimUpdated={handleClaimUpdated}
                onSuccess={showSuccess}
                onError={showError}
              />
            )}
            {authUser.role === 'reviewer' && (
              <ReviewerWorkbenchView
                claim={activeClaim}
                currentUser={authUser}
                onClaimUpdated={handleClaimUpdated}
                onSuccess={showSuccess}
                onError={showError}
              />
            )}
            {authUser.role === 'patient' && (
              <PatientTrackerView claim={activeClaim} onError={showError} />
            )}
          </>
        )}
      </main>

      {authUser.role === 'hospital' && (
        <NewClaimModal
          open={showNewClaimModal}
          onClose={() => setShowNewClaimModal(false)}
          onClaimCreated={handleClaimCreated}
          onError={showError}
        />
      )}
    </div>
  );
}
