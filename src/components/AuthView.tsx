import React, { useState } from 'react';
import { Loader2, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { AuthUser, DemoAccountSummary, RoleView } from '../types';

interface AuthViewProps {
  demoAccounts: DemoAccountSummary[];
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  demoAccounts,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<RoleView>('patient');
  const [policyNumber, setPolicyNumber] = useState('');
  const [hospitalName, setHospitalName] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoadingId, setDemoLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const payload =
        mode === 'login'
          ? { email, password }
          : { name, email, password, role, policyNumber, hospitalName };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin(userId: string) {
    setError(null);
    setDemoLoadingId(userId);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Demo sign-in failed.');
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setDemoLoadingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8F7] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ClearWard
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Cashless Claims, Discharge &amp; Status Copilot
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Email & Password Sign In / Create Account */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {mode === 'login' ? 'Sign in to ClearWard' : 'Create your ClearWard account'}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Role-scoped access for hospital desks, TPA reviewers, and patients.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'signup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-4 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-[#DC2626]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'signup' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Ananya Sharma"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Account Role
                    </label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as RoleView)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                    >
                      <option value="patient">Patient / Family</option>
                      <option value="hospital">Hospital Insurance Desk</option>
                      <option value="reviewer">TPA Claims Reviewer</option>
                    </select>
                  </div>
                </div>

                {role === 'patient' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Policy Number to Link Claims (Optional)
                    </label>
                    <input
                      type="text"
                      value={policyNumber}
                      onChange={(e) => setPolicyNumber(e.target.value)}
                      placeholder="e.g. POL-SH-992410"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                    />
                  </div>
                )}

                {role === 'hospital' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Hospital Name
                    </label>
                    <input
                      type="text"
                      value={hospitalName}
                      onChange={(e) => setHospitalName(e.target.value)}
                      placeholder="e.g. Metro Heart & Multispecialty Hospital"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@hospital-or-insurer.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'Verifying...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account & Sign In'}
              </span>
            </button>
          </form>
        </section>

        {/* Right: Quick Demo Account Switcher */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-base font-semibold text-slate-900">
              Quick Demo Account Switcher
            </h2>
          </div>
          <p className="text-xs text-slate-500 mb-4 leading-relaxed">
            Test strict server-enforced permissions across each stakeholder role immediately using a pre-seeded demo profile.
          </p>

          <div className="space-y-2.5">
            {demoAccounts.map((acc) => {
              const busy = demoLoadingId === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  disabled={demoLoadingId !== null}
                  onClick={() => void handleDemoLogin(acc.id)}
                  className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-[#0F766E] hover:bg-[#0F766E]/5 transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{acc.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {acc.subtitle} · <span className="font-mono">{acc.email}</span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#0F766E] whitespace-nowrap shrink-0">
                    {busy ? 'Signing in...' : 'Enter'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-start gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              Sessions use server-signed Bearer tokens stored in memory, and patients only see claims linked to their email or policy number.
            </span>
          </div>
        </section>
      </main>
    </div>
  );
};
