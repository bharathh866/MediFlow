import React, { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { AuditEvent } from '../types';
import { formatDateTime, getStatusStyle } from '../utils/formatters';

interface AuditLogViewProps {
  auditEvents: AuditEvent[];
  onSelectClaim: (claimId: string) => void;
}

function getActorBadgeStyle(role: AuditEvent['actorRole']): string {
  switch (role) {
    case 'TPA Reviewer':
      return 'bg-emerald-50 text-[#0F766E] border-emerald-200';
    case 'AI Copilot':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'Hospital Desk':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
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
        ev.actorName.toLowerCase().includes(q) ||
        ev.citedClauses.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [auditEvents, roleFilter, search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-slate-900">
              Cross-Claim Adjudication Audit Trail
            </h2>
            <span className="px-2 py-0.5 text-[11px] font-mono tabular-nums font-medium bg-slate-100 text-slate-600 rounded-md">
              {filtered.length} {filtered.length === 1 ? 'event' : 'events'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Chronological record of AI triage runs, hospital uploads, and reviewer decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by claim #, actor, clause, or rationale..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 w-64"
            />
          </div>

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
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full min-w-[950px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-3 pl-4 pr-4 font-medium whitespace-nowrap w-44">
                  Timestamp
                </th>
                <th className="py-3 px-4 font-medium whitespace-nowrap w-44">
                  Claim & Status
                </th>
                <th className="py-3 px-4 font-medium whitespace-nowrap w-44">
                  Actor
                </th>
                <th className="py-3 px-4 font-medium w-56">
                  Action
                </th>
                <th className="py-3 pl-4 pr-4 font-medium">
                  Rationale & Citations
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filtered.map((ev) => {
                const newStyle = getStatusStyle(ev.newStatus);
                return (
                  <tr key={ev.id} className="hover:bg-slate-50/70 transition-colors align-top">
                    <td className="py-3.5 pl-4 pr-4 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(ev.timestamp)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectClaim(ev.claimId)}
                        className="font-mono font-semibold text-[#0F766E] hover:underline cursor-pointer block truncate max-w-[150px]"
                        title={ev.claimNumber}
                      >
                        {ev.claimNumber}
                      </button>
                      <div className="mt-1 flex items-center gap-1 text-[11px]">
                        {ev.previousStatus && (
                          <>
                            <span className="text-slate-400 truncate max-w-[70px]" title={ev.previousStatus}>{ev.previousStatus}</span>
                            <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
                          </>
                        )}
                        <span className={`font-medium truncate max-w-[90px] ${newStyle.textColor}`} title={ev.newStatus}>
                          {ev.newStatus}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[10px] font-medium border rounded-md truncate max-w-[150px] ${getActorBadgeStyle(
                          ev.actorRole
                        )}`}
                        title={ev.actorRole}
                      >
                        {ev.actorRole}
                      </span>
                      <div className="text-slate-600 mt-1 truncate max-w-[150px]" title={ev.actorName}>
                        {ev.actorName}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-semibold text-slate-900 leading-snug break-words">
                      {ev.action}
                    </td>

                    <td className="py-3.5 pl-4 pr-4">
                      <p className="text-slate-700 leading-relaxed break-words">{ev.rationale}</p>
                      {ev.citedClauses.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {ev.citedClauses.map((clause) => (
                            <span
                              key={clause}
                              className="px-1.5 py-0.5 text-[10px] font-mono bg-teal-50/70 text-[#0F766E] border border-teal-200/80 rounded"
                            >
                              {clause}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
