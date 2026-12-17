"use client";

import { FilterX } from "lucide-react";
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
      <div className="rounded-xl border border-[#e6e2da] bg-white p-8 text-center text-sm text-slate-500">
        No false positives were dismissed in this analysis.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600 flex items-start gap-2.5">
        <FilterX className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
        <p>
          These items are <span className="font-semibold text-slate-800">kept out of your primary findings</span> because deterministic checks proved both statements can be true (or answered unrelated questions). Nothing is silently hidden — inspect any item below to audit the proof.
        </p>
      </div>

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
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs hover:border-slate-400 transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-slate-700 ring-1 ring-slate-300/70">
                  {d.reason ?? "FALSE_POSITIVE"}
                </span>
                <span className="text-xs font-semibold text-slate-700">
                  {d.reason ? REASON_LABEL[d.reason] : "False positive"}
                </span>
              </div>
              {d.crossCheck && (
                <span className="text-[11px] text-slate-400">
                  Caught by cross-check &amp; refuted
                </span>
              )}
            </div>

            {cE && cL && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 mb-2.5 text-xs">
                <div className="rounded-lg bg-[#faf9f6] border border-[#ece8e0] p-2.5">
                  <span className="font-mono text-[10px] font-semibold text-slate-500 block mb-0.5">
                    {earlier.shortLabel} · Q{cE.turn}
                  </span>
                  <span className="text-slate-800">“{cE.quote}”</span>
                </div>
                <div className="rounded-lg bg-[#faf9f6] border border-[#ece8e0] p-2.5">
                  <span className="font-mono text-[10px] font-semibold text-slate-500 block mb-0.5">
                    {later.shortLabel} · Q{cL.turn}
                  </span>
                  <span className="text-slate-800">“{cL.quote}”</span>
                </div>
              </div>
            )}

            <p className="text-xs leading-relaxed text-slate-600">{d.explanation}</p>
          </div>
        );
      })}
    </div>
  );
}
