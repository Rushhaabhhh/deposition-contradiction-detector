"use client";

import { useState } from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  EyeOff,
  MessageSquareQuote,
  Scale,
  SlidersHorizontal,
} from "lucide-react";
import type { Claim, Finding, Issue, ParsedTranscript } from "@/lib/engine/types";
import type { HighlightTarget } from "./TranscriptPane";

export interface LogicOverrideAction {
  type: "flip_answer" | "flip_basis" | "flip_direction";
  claimId?: string;
  earlierId: string;
  laterId: string;
  description: string;
}

interface IssueCardProps {
  issue: Issue;
  claims: Record<string, Claim>;
  earlier: ParsedTranscript;
  later: ParsedTranscript;
  onHighlight: (earlierTarget: HighlightTarget, laterTarget: HighlightTarget) => void;
  onOverride?: (action: LogicOverrideAction) => void;
  pinned?: boolean;
  onTogglePin?: () => void;
  onDismissCard?: () => void;
  index?: number;
}

function ScoreBadge({ score, band }: { score: number; band: "High" | "Medium" | "Low" }) {
  const tone =
    band === "High"
      ? "bg-slate-900 text-white"
      : band === "Medium"
        ? "bg-slate-100 text-slate-800 ring-1 ring-slate-300/80"
        : "bg-slate-50 text-slate-600 ring-1 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-sm font-semibold ${tone}`}
      title="Deterministic confidence score (D × C × R × G). Computed by code, never from an LLM."
    >
      {score}
      <span className="font-sans text-xs font-medium opacity-80">{band}</span>
    </span>
  );
}

function FindingDetail({
  finding,
  claims,
  earlier,
  later,
  onHighlight,
  onOverride,
  supporting,
}: {
  finding: Finding;
  claims: Record<string, Claim>;
  earlier: ParsedTranscript;
  later: ParsedTranscript;
  onHighlight: (earlierTarget: HighlightTarget, laterTarget: HighlightTarget) => void;
  onOverride?: (action: LogicOverrideAction) => void;
  supporting?: boolean;
}) {
  const [drawer, setDrawer] = useState<"none" | "score" | "logic" | "crossexam">("none");
  const cE = claims[finding.earlier];
  const cL = claims[finding.later];
  if (!cE || !cL) return null;

  const tone = finding.type === "DIRECT" ? "direct" : "inferential";

  const triggerHighlight = () => {
    onHighlight(
      { side: "earlier", turn: cE.turn, span: cE.span, tone },
      { side: "later", turn: cL.turn, span: cL.span, tone },
    );
  };

  const toggle = (target: "score" | "logic" | "crossexam") =>
    setDrawer((cur) => (cur === target ? "none" : target));

  return (
    <div className={supporting ? "mt-5 pt-5 border-t border-[#f1efe9]" : ""}>
      {supporting && (
        <div className="mb-3 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <CornerDownRight className="h-3.5 w-3.5 text-slate-400" />
            Supporting point · {finding.type}
          </span>
          {finding.score && <ScoreBadge score={finding.score.value} band={finding.score.band} />}
        </div>
      )}

      {/* Side-by-side verbatim quotes */}
      <div
        onClick={triggerHighlight}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && triggerHighlight()}
        className="group grid grid-cols-1 gap-3 sm:grid-cols-2 cursor-pointer"
        title="Click to highlight both quotes in the source transcripts"
      >
        <div className="rounded-xl border border-[#eceae4] bg-[#fbfaf8] px-4 py-3.5 transition-all duration-150 group-hover:border-slate-300 group-hover:bg-white">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
            <span className="font-semibold text-slate-600">{earlier.shortLabel}</span>
            <span className="font-mono text-xs text-slate-500">Q{cE.turn}</span>
          </div>
          <p className="text-[15.5px] leading-relaxed text-slate-900">“{cE.quote}”</p>
        </div>

        <div className="rounded-xl border border-[#eceae4] bg-[#fbfaf8] px-4 py-3.5 transition-all duration-150 group-hover:border-slate-300 group-hover:bg-white">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
            <span className="font-semibold text-slate-600">{later.shortLabel}</span>
            <span className="font-mono text-xs text-slate-500">Q{cL.turn}</span>
          </div>
          <p className="text-[15.5px] leading-relaxed text-slate-900">“{cL.quote}”</p>
        </div>
      </div>

      {/* Clear plain-English explanation */}
      <p className="mt-3.5 text-[14.5px] leading-relaxed text-slate-700">{finding.explanation}</p>

      {/* Inferential bridge or likely explanation */}
      {(finding.reconciliation || finding.premise) && (
        <div className="mt-3 rounded-lg border-l-[3px] border-amber-400 bg-amber-50/45 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-slate-700">
          {finding.reconciliation ? (
            <>
              <span className="font-semibold text-slate-900">Likely witness explanation: </span>
              {finding.reconciliation.gloss}
              <span className="text-slate-500"> (Anchor: “{finding.reconciliation.anchor}”)</span>
            </>
          ) : (
            <>
              <span className="font-semibold text-slate-900">Requires premise: </span>
              {finding.premise}
            </>
          )}
        </div>
      )}

      {/* Quiet disclosure bar */}
      <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-slate-500 no-print">
        {finding.score && (
          <button
            type="button"
            onClick={() => toggle("score")}
            className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
              drawer === "score" ? "text-slate-900" : "hover:text-slate-900"
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            <span>Score breakdown</span>
            {drawer === "score" ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}

        {finding.crossExamQuestion && (
          <button
            type="button"
            onClick={() => toggle("crossexam")}
            className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
              drawer === "crossexam" ? "text-slate-900" : "hover:text-slate-900"
            }`}
          >
            <MessageSquareQuote className="h-3.5 w-3.5" />
            <span>Cross-exam</span>
            {drawer === "crossexam" ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}

        {onOverride && (
          <button
            type="button"
            onClick={() => toggle("logic")}
            className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
              drawer === "logic" ? "text-slate-900" : "hover:text-slate-900"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Verify logic</span>
            {drawer === "logic" ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Expandable Score Ledger */}
      {drawer === "score" && finding.score && (
        <div className="mt-3.5 rounded-xl border border-[#eceae4] bg-[#fbfaf8] p-4 text-[13px] space-y-3 animate-fade-up">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-600">Deterministic formula</span>
            <span className="font-mono font-semibold text-slate-900">
              D({finding.score.D}) × C({finding.score.C}) × R({finding.score.R}) × G({finding.score.G}) = {finding.score.value}
            </span>
          </div>

          <div className="divide-y divide-[#efede7]">
            {finding.score.ledger.map((line, i) => (
              <div key={i} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-400">{line.factor}</span>
                    <span className="font-medium text-slate-800">{line.label}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{line.rationale}</p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-slate-800">
                  ×{line.multiplier}
                </span>
              </div>
            ))}
          </div>

          {finding.flipPoint && (
            <p className="pt-2.5 border-t border-[#efede7] text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Flip point: </span>
              {finding.flipPoint}
            </p>
          )}
        </div>
      )}

      {/* Expandable Suggested Cross-Examination Question */}
      {drawer === "crossexam" && finding.crossExamQuestion && (
        <div className="mt-3.5 rounded-xl border border-[#eceae4] bg-[#fbfaf8] p-4 text-[13.5px] leading-relaxed text-slate-800 animate-fade-up">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Suggested Cross-Examination Question
          </div>
          <p className="italic text-slate-800">{finding.crossExamQuestion}</p>
        </div>
      )}

      {/* Expandable Logic Inspector / Override */}
      {drawer === "logic" && onOverride && (
        <div className="mt-3.5 rounded-xl border border-[#eceae4] bg-[#fbfaf8] p-4 text-xs space-y-3 animate-fade-up">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {[cE, cL].map((c) => (
              <div key={c.id} className="rounded-lg bg-white border border-[#eceae4] p-3">
                <div className="font-mono text-[11px] text-slate-400">{c.id} · {c.answerType}</div>
                <p className="mt-1 text-[13px] text-slate-800 leading-relaxed">{c.qud}</p>
                {c.answerType === "polar" && c.answer && (
                  <div className="mt-2.5 flex items-center justify-between">
                    <span className="font-mono text-xs text-slate-500">
                      Answer: <strong className="text-slate-900">{c.answer}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOverride({
                          type: "flip_answer",
                          claimId: c.id,
                          earlierId: cE.id,
                          laterId: cL.id,
                          description: `Flipped ${c.id} polarity from "${c.answer}" to "${c.answer === "yes" ? "no" : "yes"}"`,
                        })
                      }
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Flip to {c.answer === "yes" ? "no" : "yes"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#efede7]">
            <span className="font-mono text-xs text-slate-600">
              {finding.relation.kind} ({finding.relation.basis} · {finding.relation.strength})
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onOverride({
                    type: "flip_basis",
                    earlierId: cE.id,
                    laterId: cL.id,
                    description: `Switched relation basis (${cE.id}↔${cL.id}) to ${finding.relation.basis === "lexical" ? "world" : "lexical"}`,
                  })
                }
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Switch to {finding.relation.basis === "lexical" ? "world" : "lexical"}
              </button>
              {(finding.relation.kind === "ENTAILS" || finding.relation.kind === "ORDER") && (
                <button
                  type="button"
                  onClick={() =>
                    onOverride({
                      type: "flip_direction",
                      earlierId: cE.id,
                      laterId: cL.id,
                      description: `Reversed ${finding.relation.kind} arrow between ${cE.id} and ${cL.id}`,
                    })
                  }
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Flip arrow
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function IssueCard({
  issue,
  claims,
  earlier,
  later,
  onHighlight,
  onOverride,
  pinned,
  onTogglePin,
  onDismissCard,
  index = 0,
}: IssueCardProps) {
  const [showSupporting, setShowSupporting] = useState(false);
  const isDirect = issue.type === "DIRECT";
  const primary = issue.findings[0];
  const supporting = issue.findings.slice(1);

  return (
    <article
      style={{ animationDelay: `${Math.min(index * 45, 220)}ms` }}
      className={`animate-fade-up rounded-xl border bg-white p-6 transition-shadow duration-200 hover:shadow-[0_4px_20px_rgba(15,23,42,0.05)] ${
        pinned ? "border-slate-900/40 ring-1 ring-slate-900/10" : "border-[#e7e5df]"
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span
              className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                isDirect
                  ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200/80"
                  : "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80"
              }`}
            >
              {issue.type}
            </span>
            {pinned && (
              <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                Pinned
              </span>
            )}
            {issue.annotations.map((ann, idx) => (
              <span
                key={idx}
                title={ann.text}
                className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
              >
                {ann.kind === "MEMORY_RETREAT" ? "Memory retreat" : "Scope drift"}
              </span>
            ))}
          </div>
          <h3 className="font-serif-legal text-xl font-semibold leading-snug text-slate-900">
            {issue.label}
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ScoreBadge score={issue.score} band={issue.band} />
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              title={pinned ? "Unpin from priority brief" : "Pin for cross-examination"}
              className={`rounded-lg p-1.5 transition-colors no-print ${
                pinned
                  ? "bg-slate-900 text-white"
                  : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
            </button>
          )}
          {onDismissCard && (
            <button
              type="button"
              onClick={onDismissCard}
              title="Hide from brief (counsel triage)"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors no-print"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Primary finding */}
      {primary && (
        <FindingDetail
          finding={primary}
          claims={claims}
          earlier={earlier}
          later={later}
          onHighlight={onHighlight}
          onOverride={onOverride}
        />
      )}

      {/* Supporting points disclosure */}
      {supporting.length > 0 && (
        <div className="mt-4 pt-3.5 border-t border-[#f3f1ec]">
          <button
            type="button"
            onClick={() => setShowSupporting((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            <span>
              {showSupporting ? "Hide" : "View"} {supporting.length} supporting{" "}
              {supporting.length === 1 ? "point" : "points"}
            </span>
            {showSupporting ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showSupporting &&
            supporting.map((sf) => (
              <FindingDetail
                key={sf.id}
                finding={sf}
                claims={claims}
                earlier={earlier}
                later={later}
                onHighlight={onHighlight}
                onOverride={onOverride}
                supporting
              />
            ))}
        </div>
      )}
    </article>
  );
}
