import {
  BANDS,
  DERIVATION,
  GROUNDING_PER_ASSUMPTION,
  GROUNDING_SINGLE_RUN,
} from "./config";
import { formatDuration, type Gap, residual } from "./time";
import type { Claim, LedgerLine, NormalizedRelation, Score } from "./types";

export interface ScoreInput {
  earlier: Claim;
  later: Claim;
  relation: NormalizedRelation;
  reconciliation: { gloss: string; anchor: string; side: "earlier" | "later" } | null;
  gap: Gap | null;
  gapUnit: string;
}

export function bandOf(value: number): Score["band"] {
  if (value >= BANDS.high) return "High";
  if (value >= BANDS.medium) return "Medium";
  return "Low";
}

/**
 * Deterministic confidence score: D × C × R × G (0–100).
 * Every factor is computed solely from verified claim properties,
 * the typed relation's basis/strength, and parsed scalar intervals.
 * No number from an LLM ever enters this function.
 */
export function computeScore(input: ScoreInput): { score: Score; flipPoint: string | null } {
  const { earlier, later, relation, reconciliation, gap, gapUnit } = input;
  const ledger: LedgerLine[] = [];

  // 1. D — Derivation strength
  let D = 1.0;
  if (relation.basis === "lexical") {
    ledger.push({
      factor: "D",
      label: "Word meaning alone",
      multiplier: DERIVATION.lexical,
      rationale: relation.gloss || "Conflict follows directly from word meaning.",
    });
  } else if (relation.strength === "strict") {
    D *= DERIVATION.worldStrict;
    ledger.push({
      factor: "D",
      label: "Strict world premise",
      multiplier: DERIVATION.worldStrict,
      rationale: relation.gloss || "Requires a strict physical or logical premise.",
    });
  } else {
    D *= DERIVATION.worldDefault;
    ledger.push({
      factor: "D",
      label: "Common-sense default premise",
      multiplier: DERIVATION.worldDefault,
      rationale: relation.gloss || "Requires a default assumption that usually, but not always, holds.",
    });
  }

  if (reconciliation) {
    D *= DERIVATION.anchoredReconciliation;
    ledger.push({
      factor: "D",
      label: "Record-anchored innocent reading",
      multiplier: DERIVATION.anchoredReconciliation,
      rationale: `Witness's own words (“${reconciliation.anchor}”) support an alternative reading: ${reconciliation.gloss}.`,
    });
  }

  // 2. C — Commitment (weaker of the two claims' shield classes)
  const weaker = earlier.commitment <= later.commitment ? earlier : later;
  const C = weaker.commitment;
  if (C < 1) {
    ledger.push({
      factor: "C",
      label: weaker.commitmentCue ? `Shield “${weaker.commitmentCue}”` : "Hedged commitment",
      multiplier: C,
      rationale: `Witness softened commitment in the ${weaker.side} deposition (“${weaker.commitmentCue ?? "hedged"}”).`,
    });
  } else {
    ledger.push({
      factor: "C",
      label: "Firmly asserted",
      multiplier: 1.0,
      rationale: "Neither statement carries a plausibility or possibility shield over the claim.",
    });
  }

  // 3. R — Residual gap (for time / quantity comparisons)
  let R = 1.0;
  let flipPoint: string | null = null;
  if (gap && gap.raw > 0) {
    R = residual(gap);
    const rawStr = formatDuration(gap.raw, gapUnit);
    const allowStr = formatDuration(gap.allowance, gapUnit);
    ledger.push({
      factor: "R",
      label: `Residual gap (${rawStr} vs ${allowStr} halo)`,
      multiplier: Number(R.toFixed(3)),
      rationale: `Normal imprecision explains ${allowStr} of the ${rawStr} gap; ${Math.round(R * 100)}% remains unexplained.`,
    });
    flipPoint = `Becomes a false positive if imprecision is allowed to exceed ${rawStr}.`;
  } else {
    ledger.push({
      factor: "R",
      label: "Non-scalar (no tolerance band)",
      multiplier: 1.0,
      rationale: "Polar/categorical conflict; no numeric tolerance applies.",
    });
  }

  // 4. G — Grounding (alignment assumptions + single-run extraction)
  let G = 1.0;
  const assumptions = [
    ...earlier.assumptions.map((a) => ({ ...a, side: "earlier" as const })),
    ...later.assumptions.map((a) => ({ ...a, side: "later" as const })),
  ];
  for (const a of assumptions) {
    G *= GROUNDING_PER_ASSUMPTION;
    ledger.push({
      factor: "G",
      label: `Alignment guess (${a.kind.replace("_", " ")})`,
      multiplier: GROUNDING_PER_ASSUMPTION,
      rationale: a.detail,
    });
  }
  if (earlier.stability === "single" || later.stability === "single") {
    G *= GROUNDING_SINGLE_RUN;
    ledger.push({
      factor: "G",
      label: "Single extraction pass",
      multiplier: GROUNDING_SINGLE_RUN,
      rationale: "Only one extraction pass verified this statement.",
    });
  }
  if (G === 1.0) {
    ledger.push({
      factor: "G",
      label: "Explicitly grounded",
      multiplier: 1.0,
      rationale: "Both statements verified across passes with no unstated alignment guesses.",
    });
  }

  const rawScore = D * C * R * G * 100;
  const value = Math.max(1, Math.min(100, Math.round(rawScore)));

  if (!flipPoint) {
    if (reconciliation) {
      flipPoint = `Resolves if the trier of fact accepts the witness's reading: ${reconciliation.gloss}.`;
    } else if (relation.basis === "world" && relation.strength === "default") {
      flipPoint = `Resolves if the default premise does not hold here: ${relation.gloss}`;
    } else if (relation.basis === "world") {
      flipPoint = `Requires the world premise: ${relation.gloss}`;
    } else {
      flipPoint = "Direct lexical conflict — cannot be reconciled by imprecision or reinterpretation.";
    }
  }

  return {
    score: {
      value,
      band: bandOf(value),
      D: Number(D.toFixed(3)),
      C: Number(C.toFixed(3)),
      R: Number(R.toFixed(3)),
      G: Number(G.toFixed(3)),
      ledger,
    },
    flipPoint,
  };
}
