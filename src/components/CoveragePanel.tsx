"use client";

import { CheckCircle2, Compass, HelpCircle, History } from "lucide-react";
import type { AnalysisResult } from "@/lib/engine/types";

interface CoveragePanelProps {
  result: AnalysisResult;
}

export function CoveragePanel({ result }: CoveragePanelProps) {
  const { coverage, claims, earlier, later } = result;

  return (
    <div className="space-y-4">
      {/* Question Scope Drift */}
      <section className="rounded-xl border border-[#e6e2da] bg-white p-4 shadow-xs">
        <h3 className="flex items-center gap-2 font-serif-legal text-sm font-bold text-slate-900">
          <Compass className="h-4 w-4 text-amber-700" />
          Question Scope Drift ({coverage.drift.length})
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Places where the later examiner asked a broader or shifted question, preventing direct impeachment.
        </p>
        {coverage.drift.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400 italic">No scope drift detected between examinations.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {coverage.drift.map((d, i) => (
              <div key={i} className="rounded-lg border border-amber-200/70 bg-amber-50/40 p-3 text-xs space-y-1.5">
                <p className="text-slate-800">{d.text}</p>
                <p className="text-amber-950 font-medium">
                  <span className="uppercase tracking-wider text-[10px] text-amber-700 mr-1.5">Follow-up:</span>
                  {d.followUp}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Memory Retreats */}
      <section className="rounded-xl border border-[#e6e2da] bg-white p-4 shadow-xs">
        <h3 className="flex items-center gap-2 font-serif-legal text-sm font-bold text-slate-900">
          <History className="h-4 w-4 text-indigo-700" />
          Memory Retreats ({coverage.memoryRetreats.length})
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Statements of non-memory (“I don&apos;t remember”) following an earlier specific answer. Not a logical contradiction, but relevant under FRE 801(d)(1)(A).
        </p>
        {coverage.memoryRetreats.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400 italic">No memory retreats detected.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {coverage.memoryRetreats.map((m, i) => (
              <div key={i} className="rounded-lg border border-indigo-200/70 bg-indigo-50/40 p-3 text-xs text-indigo-950">
                {m.text}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Consistent Testimony */}
      <section className="rounded-xl border border-[#e6e2da] bg-white p-4 shadow-xs">
        <h3 className="flex items-center gap-2 font-serif-legal text-sm font-bold text-slate-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          Consistent Testimony ({coverage.consistent.length})
        </h3>
        {coverage.consistent.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400 italic">No explicitly matched consistent pairs.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {coverage.consistent.map((f) => {
              const cE = claims[f.earlier];
              const cL = claims[f.later];
              return (
                <div key={f.id} className="rounded-lg border border-emerald-200/70 bg-emerald-50/30 p-3 text-xs space-y-1">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <span className="font-mono text-[10px] font-semibold text-slate-500 mr-1.5">
                        {earlier.shortLabel} Q{cE?.turn}
                      </span>
                      <span className="text-slate-800">“{cE?.quote}”</span>
                    </div>
                    <div>
                      <span className="font-mono text-[10px] font-semibold text-slate-500 mr-1.5">
                        {later.shortLabel} Q{cL?.turn}
                      </span>
                      <span className="text-slate-800">“{cL?.quote}”</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-900">{f.explanation}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Not Revisited / New Topics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-[#e6e2da] bg-white p-4 shadow-xs">
          <h3 className="flex items-center gap-2 font-serif-legal text-sm font-bold text-slate-900">
            <HelpCircle className="h-4 w-4 text-slate-500" />
            Not Revisited in {later.shortLabel} ({coverage.notRevisited.length})
          </h3>
          {coverage.notRevisited.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400 italic">All earlier topics were revisited.</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
              {coverage.notRevisited.map((n, i) => (
                <li key={i} className="rounded-md bg-slate-50 px-2.5 py-1.5 border border-slate-200/70">
                  {n.label}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[#e6e2da] bg-white p-4 shadow-xs">
          <h3 className="flex items-center gap-2 font-serif-legal text-sm font-bold text-slate-900">
            <HelpCircle className="h-4 w-4 text-slate-500" />
            New in {later.shortLabel} ({coverage.newInLater.length})
          </h3>
          {coverage.newInLater.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400 italic">No net-new topics introduced.</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
              {coverage.newInLater.map((n, i) => (
                <li key={i} className="rounded-md bg-slate-50 px-2.5 py-1.5 border border-slate-200/70">
                  {n.label}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
