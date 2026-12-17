import type { LlmOutputs } from "../schema";
import { decide } from "./decide";
import { orderTranscripts } from "./parse";
import type { AnalysisMeta, AnalysisResult, Claim } from "./types";
import { verifyExtraction } from "./verify";

export const ENGINE_VERSION = "1.1.0";

/**
 * Pure entry point: transcripts + LLM outputs -> full AnalysisResult.
 * Deterministic: identical inputs always produce identical outputs.
 */
export function runEngine(
  transcriptA: string,
  transcriptB: string,
  llm: LlmOutputs,
  meta: Omit<AnalysisMeta, "engineVersion">,
): AnalysisResult {
  const { earlier, later } = orderTranscripts(transcriptA, transcriptB);

  const vE = verifyExtraction(earlier, llm.extraction.earlier, llm.extractionCheck?.earlier ?? null, "E");
  const vL = verifyExtraction(later, llm.extraction.later, llm.extractionCheck?.later ?? null, "L");

  const claims: Record<string, Claim> = {};
  for (const c of [...vE.claims, ...vL.claims]) claims[c.id] = c;

  const out = decide({
    earlier,
    later,
    claims,
    alignment: llm.alignment,
    smoke: llm.smoke,
    recheck: llm.recheck,
    initialReview: [...vE.review, ...vL.review],
  });

  return {
    earlier,
    later,
    claims,
    alignment: llm.alignment,
    smoke: llm.smoke,
    issues: out.issues,
    dismissed: out.dismissed,
    review: out.review,
    temporalCycles: out.temporalCycles,
    coverage: out.coverage,
    counts: out.counts,
    meta: {
      ...meta,
      engineVersion: ENGINE_VERSION,
    },
  };
}

/**
 * Browser-safe instant deterministic recomputation after an attorney edits
 * a claim's polarity or a relation's kind/basis/direction in the UI.
 * Zero LLM calls; preserves original transcripts & meta.
 */
export function recomputeResult(
  current: AnalysisResult,
  updatedClaims: Record<string, Claim>,
  updatedAlignment: import("../schema").Alignment,
): AnalysisResult {
  const out = decide({
    earlier: current.earlier,
    later: current.later,
    claims: updatedClaims,
    alignment: updatedAlignment,
    smoke: current.smoke ?? null,
    recheck: null,
    initialReview: current.review.filter((r) => r.kind === "UNVERIFIED_QUOTE"),
  });

  return {
    ...current,
    claims: updatedClaims,
    alignment: updatedAlignment,
    issues: out.issues,
    dismissed: out.dismissed,
    review: out.review,
    temporalCycles: out.temporalCycles,
    coverage: out.coverage,
    counts: out.counts,
  };
}

export * from "./config";
export * from "./hedges";
export * from "./parse";
export * from "./score";
export * from "./stn";
export * from "./time";
export * from "./types";
export * from "./verify";
export * from "./decide";
