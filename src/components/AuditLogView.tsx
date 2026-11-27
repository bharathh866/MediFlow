import React, { useMemo, useState } from 'react';
import { AuditEvent } from '../types';
import { formatDateTime } from '../utils/formatters';

interface AuditLogViewProps {
  auditEvents: AuditEvent[];
  onSelectClaim: (claimId: string) => void;
}

export const AuditLogView: React.FC<AuditLogViewProps> = ({
  auditEvents,
  onSelectClaim,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    return auditEvents.filter((ev) => {
      if (roleFilter !== 'ALL' && ev.actorRole !== roleFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        ev.claimNumber.toLowerCase().includes(q) ||
        ev.action.toLowerCase().includes(q) ||
        ev.rationale.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q)
      );
    });
  }, [auditEvents, roleFilter, search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Cross-Claim Adjudication Audit Trail
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chronological record of AI triage runs, hospital uploads, and reviewer decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by claim #, actor, or rationale..."
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 w-56"
          />

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {['ALL', 'Hospital Desk', 'AI Copilot', 'TPA Reviewer'].map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  roleFilter === role
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {role === 'ALL' ? 'All Actors' : role}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg text-sm text-slate-500">
          No audit events match your current filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-3 font-medium">Timestamp</th>
                <th className="py-2.5 px-3 font-medium">Claim</th>
                <th className="py-2.5 px-3 font-medium">Actor</th>
                <th className="py-2.5 px-3 font-medium">Action & Rationale</th>
                <th className="py-2.5 pl-3 font-medium">Cited Clauses</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatDateTime(ev.timestamp)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onSelectClaim(ev.claimId)}
                      className="font-mono font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      {ev.claimNumber}
                    </button>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-medium text-slate-900">{ev.actorRole}</div>
                    <div className="text-slate-500">{ev.actorName}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{ev.action}</div>
                    <div className="text-slate-600 mt-0.5">{ev.rationale}</div>
                  </td>
                  <td className="py-3 pl-3 font-mono text-slate-600 whitespace-nowrap">
                    {ev.citedClauses.length > 0 ? ev.citedClauses.join(', ') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
