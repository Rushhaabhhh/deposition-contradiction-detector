"use client";

import { Clock } from "lucide-react";
import { formatClock } from "@/lib/engine/time";
import type { AnalysisResult, Claim, Interval } from "@/lib/engine/types";
import type { HighlightTarget } from "./TranscriptPane";

interface TimelineViewProps {
  result: AnalysisResult;
  onHighlight: (target: HighlightTarget) => void;
}

interface TimeEntry {
  claim: Claim;
  iv: Interval;
}

export function TimelineView({ result, onHighlight }: TimelineViewProps) {
  const entries: TimeEntry[] = [];
  for (const c of Object.values(result.claims)) {
    const iv = c.value?.kind === "time" ? c.value : c.when?.kind === "time" ? c.when : null;
    if (iv) entries.push({ claim: c, iv });
  }

  if (!entries.length) {
    return (
      <div className="rounded-xl border border-[#e6e2da] bg-white p-8 text-center text-sm text-slate-500">
        No clock-time statements were extracted from these transcripts.
      </div>
    );
  }

  const minT = Math.min(...entries.map((e) => e.iv.lo - e.iv.haloLo)) - 30;
  const maxT = Math.max(...entries.map((e) => e.iv.hi + e.iv.haloHi)) + 30;
  const span = Math.max(60, maxT - minT);
  const pct = (m: number) => `${Math.max(0, Math.min(100, ((m - minT) / span) * 100))}%`;

  // Generate hourly tick marks
  const firstHour = Math.ceil(minT / 60) * 60;
  const ticks: number[] = [];
  for (let t = firstHour; t <= maxT; t += 60) ticks.push(t);

  const earlierEntries = entries.filter((e) => e.claim.side === "earlier");
  const laterEntries = entries.filter((e) => e.claim.side === "later");

  const renderTrack = (label: string, list: TimeEntry[], toneColor: string, haloColor: string) => (
    <div className="space-y-2.5">
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      {list.length === 0 ? (
        <p className="text-xs text-slate-400 italic">No clock-time statements.</p>
      ) : (
        <div className="space-y-2">
          {list.map(({ claim, iv }) => {
            const haloLeft = pct(iv.lo - iv.haloLo);
            const haloWidth = `${Math.max(2, ((iv.hi + iv.haloHi - (iv.lo - iv.haloLo)) / span) * 100)}%`;
            const coreLeft = pct(iv.lo);
            const coreWidth = `${Math.max(1.5, ((iv.hi - iv.lo) / span) * 100)}%`;
            return (
              <button
                key={claim.id}
                type="button"
                onClick={() =>
                  onHighlight({ side: claim.side, turn: claim.turn, span: claim.span, tone: "neutral" })
                }
                className="block w-full rounded-lg border border-[#ece8e0] bg-[#fcfbf8] p-3 text-left hover:border-slate-400 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-medium text-slate-900 truncate">“{claim.quote}”</span>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    Q{claim.turn} · {formatClock(iv.lo)}
                    {iv.hi !== iv.lo ? `–${formatClock(iv.hi)}` : ""} (±{iv.haloHi}m halo)
                  </span>
                </div>
                <div className="relative h-4 rounded-full bg-slate-100 overflow-hidden">
                  {/* Pragmatic halo */}
                  <div
                    className={`absolute top-0.5 bottom-0.5 rounded-full ${haloColor}`}
                    style={{ left: haloLeft, width: haloWidth }}
                    title={`Pragmatic halo: ${formatClock(iv.lo - iv.haloLo)} to ${formatClock(iv.hi + iv.haloHi)}`}
                  />
                  {/* Stated core */}
                  <div
                    className={`absolute top-1 bottom-1 rounded-full ${toneColor}`}
                    style={{ left: coreLeft, width: coreWidth }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="rounded-xl border border-[#e6e2da] bg-white p-4 space-y-5 shadow-xs">
      <div className="flex items-start justify-between gap-4 border-b border-[#efece6] pb-3">
        <div>
          <h3 className="font-serif-legal text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-600" />
            Time-Anchored Testimony &amp; Pragmatic Halos
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Dark bar = stated time. Shaded band = pragmatic halo (half the granularity of the stated value). Overlapping halos explain why “around 8” vs. “8:05” is dismissed as tolerance.
          </p>
        </div>
      </div>

      {/* STN Multi-Hop Temporal Cycles */}
      {result.temporalCycles && result.temporalCycles.length > 0 && (
        <div className="space-y-2">
          {result.temporalCycles.map((cyc) => (
            <div
              key={cyc.id}
              className="rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-950"
            >
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-rose-700 mr-2">
                Multi-Hop Timeline Cycle (STN)
              </span>
              {cyc.description}
            </div>
          ))}
        </div>
      )}

      {/* Axis ticks */}
      <div className="relative h-5 border-b border-[#efece6] text-[10px] font-mono text-slate-400">
        {ticks.map((t) => (
          <span
            key={t}
            className="absolute -translate-x-1/2"
            style={{ left: pct(t) }}
          >
            {formatClock(t)}
          </span>
        ))}
      </div>

      {renderTrack(result.earlier.dateLabel, earlierEntries, "bg-slate-800", "bg-slate-300/80")}
      {renderTrack(result.later.dateLabel, laterEntries, "bg-amber-700", "bg-amber-200/90")}
    </div>
  );
}
