"use client";

import { useEffect, useRef } from "react";
import type { ParsedTranscript } from "@/lib/engine/types";

export interface HighlightTarget {
  side: "earlier" | "later";
  turn: number;
  span: { start: number; end: number } | null;
  tone: "direct" | "inferential" | "dismissed" | "neutral";
}

interface TranscriptPaneProps {
  transcript: ParsedTranscript;
  badgeLabel: string;
  highlight: HighlightTarget | null;
}

const TONE_CLASSES: Record<HighlightTarget["tone"], string> = {
  direct: "bg-rose-100 text-rose-950 ring-1 ring-rose-300/90 rounded px-1 py-0.5 animate-highlight-pulse",
  inferential: "bg-amber-100 text-amber-950 ring-1 ring-amber-300/90 rounded px-1 py-0.5 animate-highlight-pulse",
  dismissed: "bg-slate-200 text-slate-900 ring-1 ring-slate-300 rounded px-1 py-0.5",
  neutral: "bg-sky-100 text-sky-950 ring-1 ring-sky-300 rounded px-1 py-0.5",
};

function renderHighlightedAnswer(
  answer: string,
  span: { start: number; end: number } | null,
  tone: HighlightTarget["tone"],
) {
  if (!span || span.start < 0 || span.end > answer.length || span.start >= span.end) {
    return <span>{answer}</span>;
  }
  return (
    <>
      <span>{answer.slice(0, span.start)}</span>
      <mark className={TONE_CLASSES[tone]}>{answer.slice(span.start, span.end)}</mark>
      <span>{answer.slice(span.end)}</span>
    </>
  );
}

export function TranscriptPane({ transcript, badgeLabel, highlight }: TranscriptPaneProps) {
  const turnRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (highlight && highlight.side === transcript.side) {
      const el = turnRefs.current[highlight.turn];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlight, transcript.side]);

  return (
    <div className="flex flex-1 min-h-0 flex-col rounded-xl border border-[#e7e5df] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-[#efede7] bg-[#fbfaf8] px-5 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-white">
            {badgeLabel}
          </span>
          <h3 className="truncate text-sm font-semibold text-slate-900">{transcript.dateLabel}</h3>
        </div>
        <span className="shrink-0 font-mono text-xs text-slate-500">
          {transcript.turns.length} Q&amp;A
        </span>
      </div>

      <div className="clean-scroll flex-1 min-h-0 divide-y divide-[#f2f0ea] overflow-y-auto px-5 py-1.5">
        {transcript.turns.map((turn) => {
          const isTarget = highlight?.side === transcript.side && highlight.turn === turn.index;
          return (
            <div
              key={turn.index}
              ref={(el) => {
                turnRefs.current[turn.index] = el;
              }}
              className={`py-3.5 transition-colors duration-300 ${
                isTarget ? "bg-amber-50/45 -mx-5 px-5" : ""
              }`}
            >
              <div className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 items-baseline">
                <span className="font-mono text-xs font-medium text-slate-400 select-none">
                  {turn.citation ? turn.citation : `Q${turn.index}`}
                </span>
                <p className="text-[13.5px] font-medium leading-relaxed text-slate-500">
                  {turn.question}
                </p>

                {turn.objections && turn.objections.length > 0 && (
                  <>
                    <span />
                    <p className="text-xs italic text-slate-400">
                      [Counsel colloquy omitted from witness answer span]
                    </p>
                  </>
                )}

                <span className="font-mono text-xs font-semibold text-slate-700 select-none">
                  A{turn.index}
                </span>
                <p className="text-[15px] leading-7 text-slate-900">
                  {isTarget
                    ? renderHighlightedAnswer(turn.answer, highlight.span, highlight.tone)
                    : turn.answer}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
