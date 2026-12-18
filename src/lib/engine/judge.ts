import type { Alignment, Recheck, Relation, RelationKindT, Smoke } from "../schema";
import {
  formatClock,
  formatDuration,
  formatSpan,
  intervalGap,
  residual,
  temporalRelation,
  type Gap,
} from "./text";
import {
  BANDS,
  DERIVATION,
  GROUNDING_PER_ASSUMPTION,
  GROUNDING_SINGLE_RUN,
  type Annotation,
  type Claim,
  type Coverage,
  type Finding,
  type Issue,
  type LedgerLine,
  type NormalizedRelation,
  type ParsedTranscript,
  type ReasonCode,
  type ReviewItem,
  type Score,
  type TemporalCycle,
} from "./types";

/**
 * The deterministic judge (zero LLM):
 *  1. Score engine: D × C × R × G with full ledger + flip points
 *  2. Simple Temporal Network (STN): Bellman-Ford multi-hop negative-cycle checker
 *  3. Natural Logic evaluator, issue clustering, Smoke-vs-Scope guard, and coverage
 */

// ── 1. Deterministic Confidence Scoring (D × C × R × G) ─────────────────────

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

export function computeScore(input: ScoreInput): { score: Score; flipPoint: string | null } {
  const { earlier, later, relation, reconciliation, gap, gapUnit } = input;
  const ledger: LedgerLine[] = [];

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
      rationale: "Both statements verified with no unstated alignment guesses.",
    });
  }

  const value = Math.max(1, Math.min(100, Math.round(D * C * R * G * 100)));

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

// ── 2. Simple Temporal Network (STN — Bellman-Ford Negative Cycle Check) ────

export interface DurationConstraint {
  fromId: string;
  toId: string;
  minMinutes: number;
  label?: string;
}

export function checkTemporalNetwork(
  claims: Record<string, Claim>,
  relations: Relation[],
  durations: DurationConstraint[] = [],
): TemporalCycle[] {
  const timeClaims = Object.values(claims).filter(
    (c) => !c.nonAssertion && c.answerType === "time" && c.value?.kind === "time",
  );
  if (timeClaims.length < 3 && durations.length === 0) return [];

  const idToNode = new Map<string, number>();
  const nodeToClaim: (Claim | null)[] = [null];
  for (const c of timeClaims) {
    idToNode.set(c.id, nodeToClaim.length);
    nodeToClaim.push(c);
  }

  const edges: { u: number; v: number; w: number }[] = [];
  for (const c of timeClaims) {
    const idx = idToNode.get(c.id)!;
    const iv = c.value!;
    edges.push({ u: 0, v: idx, w: iv.hi + iv.haloHi });
    edges.push({ u: idx, v: 0, w: -(iv.lo - iv.haloLo) });
  }

  let hasOrderOrDuration = durations.length > 0;
  for (const r of relations) {
    const a = idToNode.get(r.from);
    const b = idToNode.get(r.to);
    if (!a || !b) continue;
    if (r.kind === "ORDER") {
      edges.push({ u: b, v: a, w: 0 });
      hasOrderOrDuration = true;
    } else if (r.kind === "SAME") {
      edges.push({ u: a, v: b, w: 0 });
      edges.push({ u: b, v: a, w: 0 });
    }
  }
  for (const d of durations) {
    const a = idToNode.get(d.fromId);
    const b = idToNode.get(d.toId);
    if (!a || !b) continue;
    edges.push({ u: b, v: a, w: -d.minMinutes });
  }
  if (!hasOrderOrDuration) return [];

  const n = nodeToClaim.length;
  const dist = new Array<number>(n).fill(0);
  const parent = new Array<number>(n).fill(-1);
  let updatedNode = -1;

  for (let iter = 0; iter < n; iter++) {
    updatedNode = -1;
    for (const e of edges) {
      if (dist[e.u] + e.w < dist[e.v] - 1e-9) {
        dist[e.v] = dist[e.u] + e.w;
        parent[e.v] = e.u;
        updatedNode = e.v;
      }
    }
    if (updatedNode === -1) break;
  }
  if (updatedNode === -1) return [];

  let cur = updatedNode;
  for (let i = 0; i < n && parent[cur] !== -1; i++) cur = parent[cur];

  const cycleNodes: number[] = [];
  const seen = new Set<number>();
  while (!seen.has(cur) && cur !== -1) {
    seen.add(cur);
    cycleNodes.push(cur);
    cur = parent[cur];
  }

  let cycleWeight = 0;
  for (const v of cycleNodes) {
    const edge = edges.find((e) => e.u === parent[v] && e.v === v);
    if (edge) cycleWeight += edge.w;
  }

  const involved = cycleNodes.filter((idx) => idx > 0).map((idx) => nodeToClaim[idx]!).filter(Boolean);
  if (involved.length < 2) return [];

  const deficit = Math.max(1, Math.round(Math.abs(cycleWeight)));
  const summary = involved.map((c) => `${c.id} (${formatClock(c.value!.lo)}: “${c.quote}”)`).join(" → ");
  return [
    {
      id: `STN-${involved.map((c) => c.id).join("-")}`,
      claimIds: involved.map((c) => c.id),
      deficitMinutes: deficit,
      description: `Joint timeline impossibility across ${involved.length} time statements (${formatDuration(deficit)} deficit beyond pragmatic halos): ${summary}.`,
    },
  ];
}

// ── 3. Natural Logic Consistency & Decision Procedure ───────────────────────

interface EvalOutcome {
  consistent: boolean;
  reason: ReasonCode | null;
  gap: Gap | null;
  gapUnit: string;
  explanation: string;
}

function evaluateConsistency(
  kind: RelationKindT,
  fromEarlier: boolean,
  earlier: Claim,
  later: Claim,
  gloss: string,
): EvalOutcome {
  if (kind === "INDEPENDENT") {
    return {
      consistent: true,
      reason: "COMPATIBLE",
      gap: null,
      gapUnit: "minutes",
      explanation: gloss || "Both statements can be true at the same time.",
    };
  }

  const bothTime = earlier.answerType === "time" && later.answerType === "time" && earlier.value && later.value;
  const bothQty = earlier.answerType === "quantity" && later.answerType === "quantity" && earlier.value && later.value;

  if (bothTime || bothQty) {
    const a = earlier.value!;
    const b = later.value!;
    const unit = bothTime ? "minutes" : earlier.value!.unit ?? later.value!.unit ?? "units";
    const g = intervalGap(a, b);

    if (kind === "SAME") {
      if (g.direction === "overlap") {
        return { consistent: true, reason: "CONSISTENT", gap: g, gapUnit: unit, explanation: `Stated ranges overlap (${formatSpan(a)} vs ${formatSpan(b)}).` };
      }
      if (residual(g) <= 0) {
        return {
          consistent: true,
          reason: "TOLERANCE",
          gap: g,
          gapUnit: unit,
          explanation: `The ${formatDuration(g.raw, unit)} difference is within the ${formatDuration(g.allowance, unit)} imprecision allowance (${formatSpan(a)} vs ${formatSpan(b)}).`,
        };
      }
      return {
        consistent: false,
        reason: null,
        gap: g,
        gapUnit: unit,
        explanation: `${formatSpan(a)} and ${formatSpan(b)} are separated by ${formatDuration(g.raw, unit)}, exceeding the ${formatDuration(g.allowance, unit)} imprecision allowance.`,
      };
    }

    if (kind === "ORDER") {
      const smaller = fromEarlier ? a : b;
      const larger = fromEarlier ? b : a;
      if (smaller.lo > larger.hi) {
        const ordGap: Gap = { raw: smaller.lo - larger.hi, allowance: smaller.haloLo + larger.haloHi, direction: "b<a" };
        if (residual(ordGap) > 0) {
          return { consistent: false, reason: null, gap: ordGap, gapUnit: unit, explanation: `${formatSpan(smaller)} cannot precede ${formatSpan(larger)} (exceeds by ${formatDuration(ordGap.raw, unit)}).` };
        }
        return { consistent: true, reason: "TOLERANCE", gap: ordGap, gapUnit: unit, explanation: `Order difference of ${formatDuration(ordGap.raw, unit)} is within normal imprecision (${formatDuration(ordGap.allowance, unit)}).` };
      }
      return { consistent: true, reason: "CONSISTENT", gap: null, gapUnit: unit, explanation: `${formatSpan(smaller)} is consistent with being at or before ${formatSpan(larger)}.` };
    }
  }

  if (earlier.answerType === "polar" && later.answerType === "polar" && earlier.answer && later.answer) {
    const eAns = earlier.answer;
    const lAns = later.answer;
    const eTime = earlier.when ?? earlier.window;
    const lTime = later.when ?? later.window;
    if (temporalRelation(eTime, lTime) === "disjoint") {
      return { consistent: true, reason: "DIFFERENT_TIME", gap: null, gapUnit: "minutes", explanation: `The two statements refer to non-overlapping times (${formatSpan(eTime!)} vs ${formatSpan(lTime!)}).` };
    }

    if (kind === "SAME") {
      return eAns !== lAns
        ? { consistent: false, reason: null, gap: null, gapUnit: "minutes", explanation: `Answered “${eAns}” in the earlier deposition and “${lAns}” in the later deposition to the same question.` }
        : { consistent: true, reason: "CONSISTENT", gap: null, gapUnit: "minutes", explanation: `Both depositions answer “${eAns}” to the same question.` };
    }
    if (kind === "NEGATION") {
      return eAns === lAns
        ? { consistent: false, reason: null, gap: null, gapUnit: "minutes", explanation: gloss || "These two questions are direct opposites, so both cannot be answered the same way." }
        : { consistent: true, reason: "CONSISTENT", gap: null, gapUnit: "minutes", explanation: "Answers to complementary questions are consistent with each other." };
    }
    if (kind === "ENTAILS") {
      const fromAns = fromEarlier ? eAns : lAns;
      const toAns = fromEarlier ? lAns : eAns;
      if (fromAns === "yes" && toAns === "no") {
        return { consistent: false, reason: null, gap: null, gapUnit: "minutes", explanation: gloss || "Saying yes to the narrower/stronger claim entails saying yes to the broader one, which was denied." };
      }
      if (fromAns === "no" && toAns === "yes") {
        return { consistent: true, reason: "SCOPE", gap: null, gapUnit: "minutes", explanation: `Denying the narrower question does not contradict affirming the broader one (${gloss || "scope difference"}).` };
      }
      return { consistent: true, reason: "CONSISTENT", gap: null, gapUnit: "minutes", explanation: "Both answers are consistent under the scope relation." };
    }
    if (kind === "EXCLUDES") {
      return eAns === "yes" && lAns === "yes"
        ? { consistent: false, reason: null, gap: null, gapUnit: "minutes", explanation: gloss || "Both statements were affirmed, but they cannot both be true." }
        : { consistent: true, reason: "CONSISTENT", gap: null, gapUnit: "minutes", explanation: "At most one of the mutually exclusive statements was affirmed." };
    }
  }

  return { consistent: true, reason: "COMPATIBLE", gap: null, gapUnit: "minutes", explanation: "The two statements answer different kinds of questions and do not directly clash." };
}

function buildHeadline(earlier: Claim, later: Claim, type: "DIRECT" | "INFERENTIAL"): string {
  const short = (s: string) => (s.length > 72 ? s.slice(0, 69).trimEnd() + "…" : s);
  return `${type === "DIRECT" ? "Direct conflict" : "Inferential conflict"}: “${short(earlier.quote)}” vs. “${short(later.quote)}”`;
}

function buildCrossExamQuestion(
  earlier: ParsedTranscript,
  later: ParsedTranscript,
  cE: Claim,
  cL: Claim,
  type: "DIRECT" | "INFERENTIAL",
  reconciliation: { gloss: string; anchor: string; side: "earlier" | "later" } | null,
): string {
  const eCite = earlier.turns[cE.turn - 1]?.citation ?? `Q${cE.turn}`;
  const lCite = later.turns[cL.turn - 1]?.citation ?? `Q${cL.turn}`;
  if (type === "DIRECT") {
    return `In ${earlier.shortLabel} (${eCite}), you testified under oath: “${cE.quote}” Yet in ${later.shortLabel} (${lCite}), you testified: “${cL.quote}” — both cannot be true. Which sworn statement is accurate?`;
  }
  if (reconciliation) {
    return `In ${earlier.shortLabel} (${eCite}), you said “${cE.quote}”, and in ${later.shortLabel} (${lCite}), you said “${cL.quote}”. Are you asking the jury to believe that ${reconciliation.gloss}?`;
  }
  return `In ${earlier.shortLabel} (${eCite}), you swore “${cE.quote}”, yet in ${later.shortLabel} (${lCite}) you testified “${cL.quote}”. How do you reconcile those two sworn accounts?`;
}

const pairKey = (a: string, b: string) => `${a}::${b}`;

export interface DecideInput {
  earlier: ParsedTranscript;
  later: ParsedTranscript;
  claims: Record<string, Claim>;
  alignment: Alignment;
  smoke: Smoke | null;
  recheck: Recheck | null;
  initialReview: ReviewItem[];
}

export interface DecideOutput {
  issues: Issue[];
  dismissed: Finding[];
  review: ReviewItem[];
  temporalCycles: TemporalCycle[];
  coverage: Coverage;
  counts: { direct: number; inferential: number; dismissed: number; review: number };
}

export function decide(input: DecideInput): DecideOutput {
  const { earlier, later, claims, alignment, smoke, recheck, initialReview } = input;
  const review: ReviewItem[] = [...initialReview];
  const findingsByPair = new Map<string, Finding>();
  const conflicts: Finding[] = [];
  const dismissed: Finding[] = [];
  const consistent: Finding[] = [];
  const memoryRetreats: Annotation[] = [];

  const clusterOf = new Map<string, string>();
  const clusters = alignment.clusters ?? [];
  for (const cl of clusters) {
    for (const id of cl.members) clusterOf.set(id, cl.label);
  }

  const allRelations: Relation[] = [...(alignment.relations ?? [])];
  const seenRelPairs = new Set(
    allRelations.map((r) => {
      const a = claims[r.from];
      const b = claims[r.to];
      if (!a || !b) return "";
      return a.side === "earlier" ? pairKey(a.id, b.id) : pairKey(b.id, a.id);
    }),
  );
  if (recheck) {
    for (const r of recheck.relations) {
      const a = claims[r.from];
      const b = claims[r.to];
      if (!a || !b || a.side === b.side) continue;
      const key = a.side === "earlier" ? pairKey(a.id, b.id) : pairKey(b.id, a.id);
      if (!seenRelPairs.has(key)) {
        seenRelPairs.add(key);
        allRelations.push(r);
      }
    }
  }

  const reviewedClaims = new Set<string>();
  let findingSeq = 1;

  for (const rel of allRelations) {
    const cFrom = claims[rel.from];
    const cTo = claims[rel.to];
    if (!cFrom || !cTo || cFrom.side === cTo.side) continue;

    const fromEarlier = cFrom.side === "earlier";
    const cE = fromEarlier ? cFrom : cTo;
    const cL = fromEarlier ? cTo : cFrom;
    const pKey = pairKey(cE.id, cL.id);
    if (findingsByPair.has(pKey)) continue;

    if (cE.nonAssertion || cL.nonAssertion) {
      if (!cE.nonAssertion && cL.nonAssertion) {
        memoryRetreats.push({
          kind: "MEMORY_RETREAT",
          text: `In ${later.shortLabel} (Q${cL.turn}), the witness retreated to non-memory (“${cL.quote}”) after giving a specific answer in ${earlier.shortLabel} (Q${cE.turn}: “${cE.quote}”).`,
          claimIds: [cE.id, cL.id],
        });
      }
      continue;
    }

    if (cE.stability === "unstable" || cL.stability === "unstable" || cE.answerType === "free" || cL.answerType === "free") {
      if (!reviewedClaims.has(pKey)) {
        reviewedClaims.add(pKey);
        review.push({
          id: `review-${pKey}`,
          kind: cE.stability === "unstable" || cL.stability === "unstable" ? "UNSTABLE_EXTRACTION" : "UNSUPPORTED_RELATION",
          text: `${cE.stabilityNote ?? cL.stabilityNote ?? "Statement could not be mapped cleanly."} Compare ${earlier.shortLabel} Q${cE.turn} (“${cE.quote}”) with ${later.shortLabel} Q${cL.turn} (“${cL.quote}”).`,
          claimIds: [cE.id, cL.id],
          turns: [{ side: "earlier", turn: cE.turn }, { side: "later", turn: cL.turn }],
        });
      }
      continue;
    }

    const normRel: NormalizedRelation = { kind: rel.kind, basis: rel.basis, strength: rel.strength, gloss: rel.gloss, fromEarlier };
    const outcome = evaluateConsistency(rel.kind, fromEarlier, cE, cL, rel.gloss);
    const id = `F${findingSeq++}`;

    if (outcome.consistent) {
      const status = outcome.reason === "CONSISTENT" ? "consistent" : "dismissed";
      const finding: Finding = {
        id,
        earlier: cE.id,
        later: cL.id,
        relation: normRel,
        status,
        type: null,
        reason: outcome.reason,
        headline: status === "consistent" ? `Consistent: “${cE.quote}” and “${cL.quote}”` : `Dismissed (${outcome.reason}): “${cE.quote}” vs. “${cL.quote}”`,
        explanation: outcome.explanation,
        premise: null,
        reconciliation: null,
        score: null,
        flipPoint: null,
        crossCheck: null,
        gap: outcome.gap && outcome.gap.raw > 0 ? { raw: outcome.gap.raw, allowance: outcome.gap.allowance, unit: outcome.gapUnit } : null,
      };
      findingsByPair.set(pKey, finding);
      if (status === "consistent") consistent.push(finding);
      else dismissed.push(finding);
      continue;
    }

    let reconciliation: { gloss: string; anchor: string; side: "earlier" | "later" } | null = null;
    for (const ur of rel.underReadings ?? []) {
      const [cid, rid] = ur.reading.split(".");
      const owner = cid === cE.id ? cE : cid === cL.id ? cL : null;
      const verifiedReading = owner?.readings.find((r) => r.id === rid);
      if (!owner || !verifiedReading) continue;
      if (evaluateConsistency(ur.kind, fromEarlier, cE, cL, ur.gloss).consistent) {
        reconciliation = { gloss: verifiedReading.gloss, anchor: verifiedReading.anchor, side: owner.side };
        break;
      }
    }

    const type: "DIRECT" | "INFERENTIAL" = normRel.basis === "lexical" && !reconciliation ? "DIRECT" : "INFERENTIAL";
    const { score, flipPoint } = computeScore({ earlier: cE, later: cL, relation: normRel, reconciliation, gap: outcome.gap, gapUnit: outcome.gapUnit });
    const premise = type === "INFERENTIAL" ? (reconciliation ? `Assumes the witness did not mean: ${reconciliation.gloss}` : normRel.gloss) : null;

    const finding: Finding = {
      id,
      earlier: cE.id,
      later: cL.id,
      relation: normRel,
      status: "conflict",
      type,
      reason: null,
      headline: buildHeadline(cE, cL, type),
      explanation: outcome.explanation,
      premise,
      reconciliation,
      score,
      flipPoint,
      crossExamQuestion: buildCrossExamQuestion(earlier, later, cE, cL, type, reconciliation),
      crossCheck: null,
      gap: outcome.gap && outcome.gap.raw > 0 ? { raw: outcome.gap.raw, allowance: outcome.gap.allowance, unit: outcome.gapUnit } : null,
    };
    findingsByPair.set(pKey, finding);
    conflicts.push(finding);
  }

  for (const cl of clusters) {
    const eClaims = cl.members.map((id) => claims[id]).filter((c): c is Claim => !!c && c.side === "earlier" && !c.nonAssertion);
    const lNonMem = cl.members.map((id) => claims[id]).filter((c): c is Claim => !!c && c.side === "later" && c.nonAssertion);
    for (const lc of lNonMem) {
      if (eClaims.length > 0 && !memoryRetreats.some((m) => m.claimIds.includes(lc.id))) {
        const ec = eClaims[0];
        memoryRetreats.push({
          kind: "MEMORY_RETREAT",
          text: `In ${later.shortLabel} (Q${lc.turn}), the witness stated non-memory (“${lc.quote}”) on a topic answered specifically in ${earlier.shortLabel} (Q${ec.turn}: “${ec.quote}”).`,
          claimIds: [ec.id, lc.id],
        });
      }
    }
  }

  if (smoke) {
    for (const flag of smoke.flags) {
      const matchingConflict = conflicts.find((f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn);
      if (matchingConflict) {
        matchingConflict.crossCheck = { agreed: true, summary: flag.summary };
        continue;
      }
      const matchingDismissed = dismissed.find((f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn);
      if (matchingDismissed) {
        matchingDismissed.crossCheck = { agreed: false, summary: flag.summary };
        if (matchingDismissed.reason === "SCOPE" && matchingDismissed.relation.kind === "ENTAILS") {
          const cE = claims[matchingDismissed.earlier];
          const cL = claims[matchingDismissed.later];
          review.push({
            id: `verify-dir-${matchingDismissed.earlier}-${matchingDismissed.later}`,
            kind: "VERIFY_DIRECTION",
            text: `Cross-check flagged a conflict (“${flag.summary}”), but entailment direction dismissed ${earlier.shortLabel} Q${cE?.turn} vs ${later.shortLabel} Q${cL?.turn} as SCOPE. Verify whether the entailment arrow is inverted.`,
            claimIds: [matchingDismissed.earlier, matchingDismissed.later],
            turns: [{ side: "earlier", turn: flag.earlierTurn }, { side: "later", turn: flag.laterTurn }],
            relationPair: { earlierId: matchingDismissed.earlier, laterId: matchingDismissed.later },
          });
        }
        continue;
      }
      const matchingConsistent = consistent.find((f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn);
      if (matchingConsistent) {
        dismissed.push({
          ...matchingConsistent,
          id: `FP-${findingSeq++}`,
          status: "dismissed",
          reason: "CONSISTENT",
          headline: `Dismissed (CONSISTENT): ${flag.summary}`,
          crossCheck: { agreed: false, summary: flag.summary },
        });
        continue;
      }

      const eTurnClaims = Object.values(claims).filter((c) => c.side === "earlier" && c.turn === flag.earlierTurn);
      const lTurnClaims = Object.values(claims).filter((c) => c.side === "later" && c.turn === flag.laterTurn);
      if (eTurnClaims.length && lTurnClaims.length) {
        const eClusters = new Set(eTurnClaims.map((c) => clusterOf.get(c.id)).filter(Boolean));
        const lClusters = new Set(lTurnClaims.map((c) => clusterOf.get(c.id)).filter(Boolean));
        if (![...eClusters].some((cl) => lClusters.has(cl)) && eClusters.size > 0 && lClusters.size > 0) {
          dismissed.push({
            id: `FP-${findingSeq++}`,
            earlier: eTurnClaims[0].id,
            later: lTurnClaims[0].id,
            relation: { kind: "INDEPENDENT", basis: "lexical", strength: "strict", gloss: "These two statements answer unrelated questions.", fromEarlier: true },
            status: "dismissed",
            type: null,
            reason: "DIFFERENT_QUESTION",
            headline: `Dismissed (DIFFERENT_QUESTION): ${flag.summary}`,
            explanation: `The earlier turn is about “${[...eClusters][0]}” while the later turn is about “${[...lClusters][0]}”. They do not address the same proposition.`,
            premise: null,
            reconciliation: null,
            score: null,
            flipPoint: null,
            crossCheck: { agreed: false, summary: flag.summary },
            gap: null,
          });
          continue;
        }
      }

      review.push({
        id: `smoke-${flag.earlierTurn}-${flag.laterTurn}`,
        kind: "UNRESOLVED_FLAG",
        text: `Cross-check flagged ${earlier.shortLabel} Q${flag.earlierTurn} vs ${later.shortLabel} Q${flag.laterTurn} (“${flag.summary}”), which the structured engine could not verify or refute.`,
        claimIds: [...eTurnClaims.map((c) => c.id), ...lTurnClaims.map((c) => c.id)],
        turns: [{ side: "earlier", turn: flag.earlierTurn }, { side: "later", turn: flag.laterTurn }],
      });
    }
  }

  const issueMap = new Map<string, Finding[]>();
  for (const f of conflicts) {
    const label = clusterOf.get(f.earlier) ?? clusterOf.get(f.later) ?? `Issue ${f.id}`;
    const list = issueMap.get(label) ?? [];
    list.push(f);
    issueMap.set(label, list);
  }

  const issues: Issue[] = [];
  let issueSeq = 1;
  for (const [label, list] of issueMap.entries()) {
    list.sort((a, b) => (a.type !== b.type ? (a.type === "DIRECT" ? -1 : 1) : (b.score?.value ?? 0) - (a.score?.value ?? 0)));
    const lead = list[0];
    const issueClusterClaims = new Set(clusters.find((c) => c.label === label)?.members ?? list.flatMap((f) => [f.earlier, f.later]));
    const annotations: Annotation[] = [];
    for (const mr of memoryRetreats) if (mr.claimIds.some((id) => issueClusterClaims.has(id))) annotations.push(mr);
    for (const sd of dismissed.filter((d) => d.reason === "SCOPE" && (issueClusterClaims.has(d.earlier) || issueClusterClaims.has(d.later)))) {
      annotations.push({ kind: "SCOPE_DRIFT", text: `Question scope shifted between depositions: ${sd.explanation}`, claimIds: [sd.earlier, sd.later] });
    }
    issues.push({ id: `I${issueSeq++}`, label, type: lead.type!, score: lead.score!.value, band: lead.score!.band, findings: list, annotations });
  }

  issues.sort((a, b) => (a.type !== b.type ? (a.type === "DIRECT" ? -1 : 1) : b.score !== a.score ? b.score - a.score : a.label.localeCompare(b.label)));

  const notRevisited: Coverage["notRevisited"] = [];
  const newInLater: Coverage["newInLater"] = [];
  for (const cl of clusters) {
    const valid = cl.members.filter((id) => !!claims[id]);
    const hasE = valid.some((id) => claims[id].side === "earlier");
    const hasL = valid.some((id) => claims[id].side === "later");
    if (hasE && !hasL) notRevisited.push({ label: cl.label, claimIds: valid });
    else if (!hasE && hasL) newInLater.push({ label: cl.label, claimIds: valid });
  }

  const drift: Coverage["drift"] = dismissed
    .filter((d) => d.reason === "SCOPE")
    .map((d) => {
      const cE = claims[d.earlier];
      const cL = claims[d.later];
      return {
        text: `Scope drift on ${clusterOf.get(d.earlier) ?? "topic"}: ${earlier.shortLabel} Q${cE?.turn} asked a narrower/different question than ${later.shortLabel} Q${cL?.turn}.`,
        followUp: `Re-ask the exact question from ${earlier.shortLabel} Q${cE?.turn}: “${earlier.turns[(cE?.turn ?? 1) - 1]?.question ?? cE?.qud}”`,
        claimIds: [d.earlier, d.later],
      };
    });

  return {
    issues,
    dismissed,
    review,
    temporalCycles: checkTemporalNetwork(claims, allRelations),
    coverage: { consistent, notRevisited, newInLater, drift, memoryRetreats },
    counts: {
      direct: issues.filter((i) => i.type === "DIRECT").length,
      inferential: issues.filter((i) => i.type === "INFERENTIAL").length,
      dismissed: dismissed.length,
      review: review.length,
    },
  };
}
