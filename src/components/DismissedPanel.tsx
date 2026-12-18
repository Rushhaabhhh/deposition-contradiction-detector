"use client";

import type { AnalysisResult, ReasonCode } from "@/lib/engine/types";
import type { HighlightTarget } from "./TranscriptPane";

interface DismissedPanelProps {
  result: AnalysisResult;
  onHighlight: (earlierTarget: HighlightTarget, laterTarget: HighlightTarget) => void;
}

const REASON_LABEL: Record<ReasonCode, string> = {
  TOLERANCE: "Within human imprecision",
  SCOPE: "Different question scope",
  COMPATIBLE: "Both can be true",
  DIFFERENT_TIME: "Different time windows",
  DIFFERENT_QUESTION: "Unrelated topics",
  CONSISTENT: "Consistent testimony",
};

export function DismissedPanel({ result, onHighlight }: DismissedPanelProps) {
  const { dismissed, claims, earlier, later } = result;

  if (!dismissed.length) {
    return (
      <div className="rounded-xl border border-[#e7e5df] bg-white p-10 text-center text-sm text-slate-400">
        No false positives were filtered out in this case.
      </div>
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <p className="text-[13.5px] leading-relaxed text-slate-500 px-0.5">
        Kept out of your main findings because deterministic checks proved both statements can be true or answered different questions. Click any item to inspect it in the transcripts.
      </p>

      {dismissed.map((d) => {
        const cE = claims[d.earlier];
        const cL = claims[d.later];
        return (
          <div
            key={d.id}
            onClick={() => {
              if (cE && cL) {
                onHighlight(
                  { side: "earlier", turn: cE.turn, span: cE.span, tone: "dismissed" },
                  { side: "later", turn: cL.turn, span: cL.span, tone: "dismissed" },
                );
              }
            }}
            role="button"
            tabIndex={0}
            className="rounded-xl border border-[#e7e5df] bg-white p-5 transition-all duration-150 hover:border-slate-300 cursor-pointer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-700 ring-1 ring-slate-300/70">
                  FALSE POSITIVE
                </span>
                <span className="text-xs font-semibold text-slate-600">
                  {d.reason ? REASON_LABEL[d.reason] : "Dismissed"}
                </span>
              </div>
              <span className="font-mono text-xs text-slate-400">{d.reason}</span>
            </div>

            {cE && cL && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 mb-3 text-sm">
                <div className="rounded-lg bg-[#fbfaf8] border border-[#efede7] px-3.5 py-2.5">
                  <span className="font-mono text-xs text-slate-400 block mb-1">
                    {earlier.shortLabel} · Q{cE.turn}
                  </span>
                  <span className="text-slate-800">“{cE.quote}”</span>
                </div>
                <div className="rounded-lg bg-[#fbfaf8] border border-[#efede7] px-3.5 py-2.5">
                  <span className="font-mono text-xs text-slate-400 block mb-1">
                    {later.shortLabel} · Q{cL.turn}
                  </span>
                  <span className="text-slate-800">“{cL.quote}”</span>
                </div>
              </div>
            )}

            <p className="text-[13.5px] leading-relaxed text-slate-600">{d.explanation}</p>
          </div>
        );
      })}
    </div>
  );
}
