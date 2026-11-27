import React from 'react';
import { Database } from 'lucide-react';
import { HealthStatus, LosGuidelineRule, PolicyClauseRule } from '../types';

interface GuidelinesViewProps {
  policyClauses: PolicyClauseRule[];
  losGuidelines: LosGuidelineRule[];
  health: HealthStatus | null;
}

export const GuidelinesView: React.FC<GuidelinesViewProps> = ({
  policyClauses,
  losGuidelines,
  health,
}) => {
  return (
    <div className="space-y-6">
      {/* Persistence & Connection Overview */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-[#0F766E] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Policy Rulebook & Clinical Length-of-Stay Benchmarks
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Every ClearWard AI decision cites a verifiable clause and LOS table row below.
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 max-w-sm shrink-0">
          <div>
            Storage:{' '}
            <span className="font-semibold text-slate-900">
              {health?.storageMode === 'mongodb'
                ? `MongoDB (${health.dbName})`
                : 'Local In-Memory Store'}
            </span>
          </div>
          {health?.storageMode !== 'mongodb' && (
            <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
              {health?.mongoNote ||
                'Add MONGODB_URI in Settings > Secrets to persist in your MongoDB cluster.'}
            </div>
          )}
        </div>
      </section>

      {/* Clinical LOS Guideline Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          Clinical Length-of-Stay (LOS) Guideline Table
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Used by ClearWard to validate medical necessity and flag unjustified inpatient extensions.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-3 font-medium">Guideline ID</th>
                <th className="py-2.5 px-3 font-medium">Diagnosis / Procedure Group</th>
                <th className="py-2.5 px-3 font-medium">ICD-10</th>
                <th className="py-2.5 px-3 font-medium text-right">Expected LOS</th>
                <th className="py-2.5 px-3 font-medium text-right">ICU Cap</th>
                <th className="py-2.5 pl-3 font-medium">Extension Justification Criteria</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {losGuidelines.map((g) => (
                <tr key={g.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-3 font-mono font-semibold text-[#0F766E] whitespace-nowrap">
                    {g.id}
                  </td>
                  <td className="py-3 px-3 font-medium text-slate-900">{g.diagnosisGroup}</td>
                  <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                    {g.icd10Range}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {g.expectedMinDays}–{g.expectedMaxDays} days
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {g.icuAllowedDays} days
                  </td>
                  <td className="py-3 pl-3 text-slate-600">{g.extensionCriteria}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Policy Clause Reference Catalog */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          Standard Policy Clauses & Coverage Sub-Limits
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Active clauses referenced during automated claim adjudication.
        </p>

        <div className="divide-y divide-slate-100">
          {policyClauses.map((c) => (
            <div key={c.clauseId} className="py-4 first:pt-0 last:pb-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-mono text-xs font-semibold text-[#0F766E]">
                    {c.clauseId}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-semibold text-slate-900">{c.title}</span>
                </div>
                <span className="font-mono text-xs text-slate-600">{c.standardCap}</span>
              </div>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{c.ruleSummary}</p>
              <p className="text-xs font-mono text-slate-500 mt-1">
                &ldquo;{c.citationText}&rdquo;
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
