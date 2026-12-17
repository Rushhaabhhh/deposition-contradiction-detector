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
  onClearHighlight?: () => void;
}

const TONE_CLASSES: Record<HighlightTarget["tone"], string> = {
  direct: "bg-rose-200/80 text-rose-950 ring-1 ring-rose-400/70 rounded px-0.5",
  inferential: "bg-amber-200/80 text-amber-950 ring-1 ring-amber-400/70 rounded px-0.5",
  dismissed: "bg-slate-200 text-slate-900 ring-1 ring-slate-400/60 rounded px-0.5",
  neutral: "bg-sky-100 text-sky-950 ring-1 ring-sky-300 rounded px-0.5",
};

function renderHighlightedAnswer(answer: string, span: { start: number; end: number } | null, tone: HighlightTarget["tone"]) {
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
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }, [highlight, transcript.side]);

  return (
    <div className="flex flex-col rounded-xl border border-[#e6e2da] bg-white shadow-xs overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#ece8e0] bg-[#fcfbf8] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
              {badgeLabel}
            </span>
            <h3 className="truncate text-sm font-semibold text-slate-900">{transcript.dateLabel}</h3>
          </div>
          {transcript.witness && (
            <p className="mt-0.5 truncate text-xs text-slate-500">Witness: {transcript.witness}</p>
          )}
        </div>
        <span className="shrink-0 font-mono text-[11px] text-slate-500">
          {transcript.turns.length} Q&amp;A
        </span>
      </div>

      <div className="max-h-[340px] divide-y divide-[#f0ede6] overflow-y-auto px-4 py-2">
        {transcript.turns.map((turn) => {
          const isTarget = highlight?.side === transcript.side && highlight.turn === turn.index;
          return (
            <div
              key={turn.index}
              ref={(el) => {
                turnRefs.current[turn.index] = el;
              }}
              className={`py-2.5 transition-colors duration-200 ${
                isTarget ? "bg-amber-50/50 -mx-2 px-2 rounded-lg" : ""
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                  {turn.citation ? `${turn.citation} · Q${turn.index}` : `Q${turn.index}`}
                </span>
                <p className="text-xs font-medium leading-relaxed text-slate-600">{turn.question}</p>
              </div>
              {turn.objections && turn.objections.length > 0 && (
                <div className="mt-1 pl-8 text-[10px] italic text-slate-400">
                  [Colloquy stripped from answer span: {turn.objections.join(" / ")}]
                </div>
              )}
              <div className="mt-1.5 flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 rounded bg-slate-900/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800">
                  A{turn.index}
                </span>
                <p className="text-[13px] leading-relaxed text-slate-900">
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
