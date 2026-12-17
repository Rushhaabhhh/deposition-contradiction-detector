"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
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
}

const BAND_STYLE = {
  High: "bg-slate-900 text-white",
  Medium: "bg-slate-700 text-white",
  Low: "bg-slate-200 text-slate-800",
} as const;

function ScoreLedger({ finding }: { finding: Finding }) {
  const [open, setOpen] = useState(false);
  if (!finding.score) return null;
  const s = finding.score;

  return (
    <div className="mt-3 rounded-lg border border-[#ebe7df] bg-[#faf9f6]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100/60 transition-colors"
      >
        <span className="flex items-center gap-2">
          <Scale className="h-3.5 w-3.5 text-slate-500" />
          <span>
            Score ledger:{" "}
            <span className="font-mono text-slate-900">
              D({s.D}) × C({s.C}) × R({s.R}) × G({s.G}) = {s.value}
            </span>
          </span>
        </span>
        {open ? <ChevronUp className="h-3.5 w-3.5 text-slate-500" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-500" />}
      </button>

      {open && (
        <div className="border-t border-[#ebe7df] px-3 py-2.5 space-y-2">
          <div className="divide-y divide-[#efece6]">
            {s.ledger.map((line, i) => (
              <div key={i} className="flex items-start justify-between gap-3 py-1.5 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-slate-200/80 font-mono text-[10px] font-bold text-slate-700">
                      {line.factor}
                    </span>
                    <span className="font-medium text-slate-800">{line.label}</span>
                  </div>
                  <p className="mt-0.5 pl-5.5 text-[11px] text-slate-500">{line.rationale}</p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-slate-900">
                  ×{line.multiplier}
                </span>
              </div>
            ))}
          </div>

          {finding.flipPoint && (
            <div className="rounded-md bg-white border border-[#e6e2da] px-2.5 py-2 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-800">Flip point: </span>
              {finding.flipPoint}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FindingBlock({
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
  const [showLogic, setShowLogic] = useState(false);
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

  return (
    <div className={supporting ? "mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3" : ""}>
      {supporting && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            Supporting point · {finding.type}
          </span>
          {finding.score && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
              Score {finding.score.value} · {finding.score.band}
            </span>
          )}
        </div>
      )}

      {/* Side-by-side verbatim quotes */}
      <div
        onClick={triggerHighlight}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && triggerHighlight()}
        className="group grid grid-cols-1 gap-2.5 sm:grid-cols-2 cursor-pointer"
        title="Click to highlight both quotes in the source transcripts"
      >
        <div className="rounded-lg border border-[#e8e4dc] bg-[#fcfbf8] p-3 group-hover:border-slate-400 transition-colors">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
            <span className="font-semibold text-slate-700">{earlier.shortLabel}</span>
            <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              Q{cE.turn} / A{cE.turn}
            </span>
          </div>
          <p className="text-[13px] leading-relaxed text-slate-900">“{cE.quote}”</p>
        </div>

        <div className="rounded-lg border border-[#e8e4dc] bg-[#fcfbf8] p-3 group-hover:border-slate-400 transition-colors">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
            <span className="font-semibold text-slate-700">{later.shortLabel}</span>
            <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              Q{cL.turn} / A{cL.turn}
            </span>
          </div>
          <p className="text-[13px] leading-relaxed text-slate-900">“{cL.quote}”</p>
        </div>
      </div>

      {/* Why this type */}
      <div className="mt-3 space-y-2 text-xs leading-relaxed">
        <div className="flex items-start gap-2 text-slate-700">
          <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <div>
            <span className="font-semibold text-slate-900">Why {finding.type}: </span>
            {finding.explanation}
          </div>
        </div>

        {finding.premise && (
          <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-amber-950">
            <span className="font-semibold">Bridge premise: </span>
            {finding.premise}
          </div>
        )}

        {finding.reconciliation && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
            <span className="font-semibold text-slate-900">Likely explanation from witness: </span>
            {finding.reconciliation.gloss}
            <span className="ml-1 text-slate-500">
              (Record anchor: “{finding.reconciliation.anchor}”)
            </span>
          </div>
        )}
      </div>

      <ScoreLedger finding={finding} />

      {onOverride && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowLogic((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-900"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{showLogic ? "Hide" : "Inspect / override"} extracted logic</span>
          </button>

          {showLogic && (
            <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/90 p-3 text-[11px] space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded bg-white border border-slate-200 p-2">
                  <div className="font-mono text-[10px] text-slate-500">{cE.id} · QUD ({cE.answerType})</div>
                  <div className="text-slate-800 mt-0.5">{cE.qud}</div>
                  {cE.answerType === "polar" && cE.answer && (
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="font-mono text-slate-600">Answer: <strong>{cE.answer}</strong></span>
                      <button
                        type="button"
                        onClick={() =>
                          onOverride({
                            type: "flip_answer",
                            claimId: cE.id,
                            earlierId: cE.id,
                            laterId: cL.id,
                            description: `Flipped ${cE.id} polarity from "${cE.answer}" to "${cE.answer === "yes" ? "no" : "yes"}"`,
                          })
                        }
                        className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-200"
                      >
                        Flip to {cE.answer === "yes" ? "no" : "yes"}
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded bg-white border border-slate-200 p-2">
                  <div className="font-mono text-[10px] text-slate-500">{cL.id} · QUD ({cL.answerType})</div>
                  <div className="text-slate-800 mt-0.5">{cL.qud}</div>
                  {cL.answerType === "polar" && cL.answer && (
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="font-mono text-slate-600">Answer: <strong>{cL.answer}</strong></span>
                      <button
                        type="button"
                        onClick={() =>
                          onOverride({
                            type: "flip_answer",
                            claimId: cL.id,
                            earlierId: cE.id,
                            laterId: cL.id,
                            description: `Flipped ${cL.id} polarity from "${cL.answer}" to "${cL.answer === "yes" ? "no" : "yes"}"`,
                          })
                        }
                        className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-200"
                      >
                        Flip to {cL.answer === "yes" ? "no" : "yes"}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <span className="font-mono text-slate-700">
                  Relation: <strong>{finding.relation.kind}</strong> ({finding.relation.basis} · {finding.relation.strength})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOverride({
                        type: "flip_basis",
                        earlierId: cE.id,
                        laterId: cL.id,
                        description: `Changed relation basis (${cE.id}↔${cL.id}) from ${finding.relation.basis} to ${finding.relation.basis === "lexical" ? "world" : "lexical"}`,
                      })
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Switch to {finding.relation.basis === "lexical" ? "world premise" : "lexical"}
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
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Flip arrow direction
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function IssueCard({ issue, claims, earlier, later, onHighlight, onOverride }: IssueCardProps) {
  const [showSupporting, setShowSupporting] = useState(false);
  const isDirect = issue.type === "DIRECT";
  const primary = issue.findings[0];
  const supporting = issue.findings.slice(1);

  return (
    <article
      className={`rounded-xl border bg-white p-4 shadow-xs transition-shadow hover:shadow-sm ${
        isDirect ? "border-rose-200/90 border-l-4 border-l-rose-700" : "border-amber-200/90 border-l-4 border-l-amber-600"
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                isDirect
                  ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200"
                  : "bg-amber-50 text-amber-900 ring-1 ring-amber-200"
              }`}
              title={
                isDirect
                  ? "Follows from word meaning alone under default reading with no record-anchored reconciliation."
                  : "Requires a world-knowledge premise or faces a record-anchored innocent reading."
              }
            >
              {isDirect ? <ShieldAlert className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {issue.type}
            </span>
            <h3 className="font-serif-legal text-base font-bold text-slate-900">{issue.label}</h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${BAND_STYLE[issue.band]}`}
            title="Deterministic score: D × C × R × G (0–100). Never from an LLM."
          >
            {issue.score}
            <span className="font-sans text-[10px] font-medium opacity-80">· {issue.band}</span>
          </span>
        </div>
      </div>

      {/* Primary finding */}
      {primary && (
        <FindingBlock
          finding={primary}
          claims={claims}
          earlier={earlier}
          later={later}
          onHighlight={onHighlight}
          onOverride={onOverride}
        />
      )}

      {/* Issue-level annotations (Memory Retreat, Scope Drift) */}
      {issue.annotations.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {issue.annotations.map((ann, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-lg border border-indigo-200/70 bg-indigo-50/50 px-3 py-2 text-xs text-indigo-950"
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <div>
                <span className="font-semibold uppercase tracking-wide text-[10px] text-indigo-700 mr-1.5">
                  {ann.kind.replace("_", " ")}
                </span>
                {ann.text}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Nested supporting findings (e.g., neighbor Tom folded under Evening) */}
      {supporting.length > 0 && (
        <div className="mt-3 pt-2 border-t border-[#efece6]">
          <button
            type="button"
            onClick={() => setShowSupporting((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            <span>
              {showSupporting ? "Hide" : "Show"} {supporting.length} supporting{" "}
              {supporting.length === 1 ? "point" : "points"} in this issue
            </span>
            {showSupporting ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {showSupporting &&
            supporting.map((sf) => (
              <FindingBlock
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
