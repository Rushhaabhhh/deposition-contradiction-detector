import type { Alignment, Recheck, Relation, RelationKindT, Smoke } from "../schema";
import { computeScore } from "./score";
import { checkTemporalNetwork } from "./stn";
import { formatDuration, formatSpan, intervalGap, residual, temporalRelation, type Gap } from "./time";
import type {
  Annotation,
  Claim,
  Coverage,
  Finding,
  Issue,
  NormalizedRelation,
  ParsedTranscript,
  ReasonCode,
  ReviewItem,
  TemporalCycle,
} from "./types";

interface EvalOutcome {
  consistent: boolean;
  reason: ReasonCode | null;
  gap: Gap | null;
  gapUnit: string;
  explanation: string;
}

/**
 * Pure set-algebra evaluator for a single pair (earlier, later) under a relation kind.
 * Returns whether both claims can hold in the same world under this relation.
 */
function evaluateConsistency(
  kind: RelationKindT,
  fromEarlier: boolean,
  earlier: Claim,
  later: Claim,
  gloss: string,
): EvalOutcome {
  // Independent questions never conflict.
  if (kind === "INDEPENDENT") {
    return {
      consistent: true,
      reason: "COMPATIBLE",
      gap: null,
      gapUnit: "minutes",
      explanation: gloss || "Both statements can be true at the same time.",
    };
  }

  // Scalar comparison (time or quantity)
  const bothTime = earlier.answerType === "time" && later.answerType === "time" && earlier.value && later.value;
  const bothQty =
    earlier.answerType === "quantity" && later.answerType === "quantity" && earlier.value && later.value;

  if (bothTime || bothQty) {
    const a = earlier.value!;
    const b = later.value!;
    const unit = bothTime ? "minutes" : earlier.value!.unit ?? later.value!.unit ?? "units";
    const g = intervalGap(a, b);

    if (kind === "SAME") {
      if (g.direction === "overlap") {
        return {
          consistent: true,
          reason: "CONSISTENT",
          gap: g,
          gapUnit: unit,
          explanation: `Stated ranges overlap (${formatSpan(a)} vs ${formatSpan(b)}).`,
        };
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
      // Relation is `from <= to`.
      const smaller = fromEarlier ? a : b;
      const larger = fromEarlier ? b : a;
      // Conflict only if smaller strictly exceeds larger beyond halos.
      if (smaller.lo > larger.hi) {
        const ordGap: Gap = {
          raw: smaller.lo - larger.hi,
          allowance: smaller.haloLo + larger.haloHi,
          direction: "b<a",
        };
        if (residual(ordGap) > 0) {
          return {
            consistent: false,
            reason: null,
            gap: ordGap,
            gapUnit: unit,
            explanation: `${formatSpan(smaller)} cannot precede ${formatSpan(larger)} (exceeds by ${formatDuration(ordGap.raw, unit)}).`,
          };
        }
        return {
          consistent: true,
          reason: "TOLERANCE",
          gap: ordGap,
          gapUnit: unit,
          explanation: `Order difference of ${formatDuration(ordGap.raw, unit)} is within normal imprecision (${formatDuration(ordGap.allowance, unit)}).`,
        };
      }
      return {
        consistent: true,
        reason: "CONSISTENT",
        gap: null,
        gapUnit: unit,
        explanation: `${formatSpan(smaller)} is consistent with being at or before ${formatSpan(larger)}.`,
      };
    }
  }

  // Polar comparison (yes / no answers)
  if (earlier.answerType === "polar" && later.answerType === "polar" && earlier.answer && later.answer) {
    const eAns = earlier.answer;
    const lAns = later.answer;

    // Check temporal extents if both claims carry an explicit time/window.
    const eTime = earlier.when ?? earlier.window;
    const lTime = later.when ?? later.window;
    const tRel = temporalRelation(eTime, lTime);
    if (tRel === "disjoint") {
      return {
        consistent: true,
        reason: "DIFFERENT_TIME",
        gap: null,
        gapUnit: "minutes",
        explanation: `The two statements refer to non-overlapping times (${formatSpan(eTime!)} vs ${formatSpan(lTime!)}).`,
      };
    }

    if (kind === "SAME") {
      if (eAns !== lAns) {
        return {
          consistent: false,
          reason: null,
          gap: null,
          gapUnit: "minutes",
          explanation: `Answered “${eAns}” in the earlier deposition and “${lAns}” in the later deposition to the same question.`,
        };
      }
      return {
        consistent: true,
        reason: "CONSISTENT",
        gap: null,
        gapUnit: "minutes",
        explanation: `Both depositions answer “${eAns}” to the same question.`,
      };
    }

    if (kind === "NEGATION") {
      if (eAns === lAns) {
        return {
          consistent: false,
          reason: null,
          gap: null,
          gapUnit: "minutes",
          explanation: gloss || "These two questions are direct opposites, so both cannot be answered the same way.",
        };
      }
      return {
        consistent: true,
        reason: "CONSISTENT",
        gap: null,
        gapUnit: "minutes",
        explanation: "Answers to complementary questions are consistent with each other.",
      };
    }

    if (kind === "ENTAILS") {
      // from=yes => to=yes. Conflict iff from=yes AND to=no.
      const fromAns = fromEarlier ? eAns : lAns;
      const toAns = fromEarlier ? lAns : eAns;
      if (fromAns === "yes" && toAns === "no") {
        return {
          consistent: false,
          reason: null,
          gap: null,
          gapUnit: "minutes",
          explanation: gloss || "Saying yes to the narrower/stronger claim entails saying yes to the broader one, which was denied.",
        };
      }
      if (fromAns === "no" && toAns === "yes") {
        return {
          consistent: true,
          reason: "SCOPE",
          gap: null,
          gapUnit: "minutes",
          explanation: `Denying the narrower question does not contradict affirming the broader one (${gloss || "scope difference"}).`,
        };
      }
      return {
        consistent: true,
        reason: "CONSISTENT",
        gap: null,
        gapUnit: "minutes",
        explanation: "Both answers are consistent under the scope relation.",
      };
    }

    if (kind === "EXCLUDES") {
      if (eAns === "yes" && lAns === "yes") {
        return {
          consistent: false,
          reason: null,
          gap: null,
          gapUnit: "minutes",
          explanation: gloss || "Both statements were affirmed, but they cannot both be true.",
        };
      }
      return {
        consistent: true,
        reason: "CONSISTENT",
        gap: null,
        gapUnit: "minutes",
        explanation: "At most one of the mutually exclusive statements was affirmed.",
      };
    }
  }

  // Fallback when types don't match cleanly (e.g., polar vs time)
  return {
    consistent: true,
    reason: "COMPATIBLE",
    gap: null,
    gapUnit: "minutes",
    explanation: "The two statements answer different kinds of questions and do not directly clash.",
  };
}

function buildHeadline(earlier: Claim, later: Claim, type: "DIRECT" | "INFERENTIAL"): string {
  const short = (s: string) => (s.length > 72 ? s.slice(0, 69).trimEnd() + "…" : s);
  const tag = type === "DIRECT" ? "Direct conflict" : "Inferential conflict";
  return `${tag}: “${short(earlier.quote)}” vs. “${short(later.quote)}”`;
}

function pairKey(a: string, b: string) {
  return `${a}::${b}`;
}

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

/**
 * Pure deterministic decision engine.
 * Given verified claims + answer-blind alignment + optional smoke/recheck,
 * decides every bucket, score, issue cluster, dismissed reason, review item, and coverage panel.
 */
export function decide(input: DecideInput): DecideOutput {
  const { earlier, later, claims, alignment, smoke, recheck, initialReview } = input;
  const review: ReviewItem[] = [...initialReview];
  const allFindings: Finding[] = [];
  const findingsByPair = new Map<string, Finding>();
  const conflicts: Finding[] = [];
  const dismissed: Finding[] = [];
  const consistent: Finding[] = [];
  const memoryRetreats: Annotation[] = [];

  // Map each claim id to its cluster label
  const clusterOf = new Map<string, string>();
  const clusters = alignment.clusters ?? [];
  for (const cl of clusters) {
    for (const id of cl.members) clusterOf.set(id, cl.label);
  }

  // Merge alignment relations with any recheck relations (deduped by pair, preferring stricter check)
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

  // Track which claims are unstable or free text so we surface them once in Review if paired
  const reviewedClaims = new Set<string>();

  // 1. Evaluate every cross-deposition relation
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

    // Non-assertion gate: cannot create a contradiction, but log MEMORY_RETREAT if later retreats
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

    // Fail-safe gate: unstable or free-text claims go to REVIEW, never DIRECT or silent dismissal
    if (cE.stability === "unstable" || cL.stability === "unstable" || cE.answerType === "free" || cL.answerType === "free") {
      const reasonText =
        cE.stabilityNote ??
        cL.stabilityNote ??
        "Statement could not be mapped to a structured comparison type cleanly.";
      if (!reviewedClaims.has(pKey)) {
        reviewedClaims.add(pKey);
        review.push({
          id: `review-${pKey}`,
          kind: cE.stability === "unstable" || cL.stability === "unstable" ? "UNSTABLE_EXTRACTION" : "UNSUPPORTED_RELATION",
          text: `${reasonText} Compare ${earlier.shortLabel} Q${cE.turn} (“${cE.quote}”) with ${later.shortLabel} Q${cL.turn} (“${cL.quote}”).`,
          claimIds: [cE.id, cL.id],
          turns: [
            { side: "earlier", turn: cE.turn },
            { side: "later", turn: cL.turn },
          ],
        });
      }
      continue;
    }

    const normRel: NormalizedRelation = {
      kind: rel.kind,
      basis: rel.basis,
      strength: rel.strength,
      gloss: rel.gloss,
      fromEarlier,
    };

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
        headline:
          status === "consistent"
            ? `Consistent: “${cE.quote}” and “${cL.quote}”`
            : `Dismissed (${outcome.reason}): “${cE.quote}” vs. “${cL.quote}”`,
        explanation: outcome.explanation,
        premise: null,
        reconciliation: null,
        score: null,
        flipPoint: null,
        crossCheck: null,
        gap: outcome.gap && outcome.gap.raw > 0 ? { raw: outcome.gap.raw, allowance: outcome.gap.allowance, unit: outcome.gapUnit } : null,
      };
      allFindings.push(finding);
      findingsByPair.set(pKey, finding);
      if (status === "consistent") consistent.push(finding);
      else dismissed.push(finding);
      continue;
    }

    // Conflict under default reading! Check if any record-anchored alternative reading reconciles it.
    let reconciliation: { gloss: string; anchor: string; side: "earlier" | "later" } | null = null;
    for (const ur of rel.underReadings ?? []) {
      const [cid, rid] = ur.reading.split(".");
      const owner = cid === cE.id ? cE : cid === cL.id ? cL : null;
      if (!owner) continue;
      const verifiedReading = owner.readings.find((r) => r.id === rid);
      if (!verifiedReading) continue; // unanchored readings are ignored!
      const altOutcome = evaluateConsistency(ur.kind, fromEarlier, cE, cL, ur.gloss);
      if (altOutcome.consistent) {
        reconciliation = {
          gloss: verifiedReading.gloss,
          anchor: verifiedReading.anchor,
          side: owner.side,
        };
        break;
      }
    }

    const type: "DIRECT" | "INFERENTIAL" =
      normRel.basis === "lexical" && !reconciliation ? "DIRECT" : "INFERENTIAL";

    const { score, flipPoint } = computeScore({
      earlier: cE,
      later: cL,
      relation: normRel,
      reconciliation,
      gap: outcome.gap,
      gapUnit: outcome.gapUnit,
    });

    const premise =
      type === "INFERENTIAL"
        ? reconciliation
          ? `Assumes the witness did not mean: ${reconciliation.gloss}`
          : normRel.gloss
        : null;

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
      crossCheck: null,
      gap: outcome.gap && outcome.gap.raw > 0 ? { raw: outcome.gap.raw, allowance: outcome.gap.allowance, unit: outcome.gapUnit } : null,
    };

    allFindings.push(finding);
    findingsByPair.set(pKey, finding);
    conflicts.push(finding);
  }

  // Also detect memory retreats within the same cluster even if no explicit relation was emitted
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

  // 2. Reconcile smoke detector flags (recall safety net)
  if (smoke) {
    for (const flag of smoke.flags) {
      // Find any finding matching these turns
      const matchingConflict = conflicts.find(
        (f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn,
      );
      if (matchingConflict) {
        matchingConflict.crossCheck = { agreed: true, summary: flag.summary };
        continue;
      }

      const matchingDismissed = dismissed.find(
        (f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn,
      );
      if (matchingDismissed) {
        matchingDismissed.crossCheck = { agreed: false, summary: flag.summary };
        // Smoke-vs-Scope Fail-Safe Guard:
        // If there is NO conflict on this turn pair, yet the smoke detector flagged a contradiction
        // on a pair dismissed solely as SCOPE under ENTAILS, an inverted LLM arrow could be hiding
        // a real contradiction -> escalate to Review with a one-click Flip Direction option.
        if (matchingDismissed.reason === "SCOPE" && matchingDismissed.relation.kind === "ENTAILS") {
          const cE = claims[matchingDismissed.earlier];
          const cL = claims[matchingDismissed.later];
          review.push({
            id: `verify-dir-${matchingDismissed.earlier}-${matchingDismissed.later}`,
            kind: "VERIFY_DIRECTION",
            text: `Cross-check flagged a conflict (“${flag.summary}”), but entailment direction dismissed ${earlier.shortLabel} Q${cE?.turn} vs ${later.shortLabel} Q${cL?.turn} as SCOPE. Verify whether the entailment arrow is inverted.`,
            claimIds: [matchingDismissed.earlier, matchingDismissed.later],
            turns: [
              { side: "earlier", turn: flag.earlierTurn },
              { side: "later", turn: flag.laterTurn },
            ],
            relationPair: { earlierId: matchingDismissed.earlier, laterId: matchingDismissed.later },
          });
        }
        continue;
      }

      const matchingConsistent = consistent.find(
        (f) => claims[f.earlier]?.turn === flag.earlierTurn && claims[f.later]?.turn === flag.laterTurn,
      );
      if (matchingConsistent) {
        // Smoke detector flagged something the engine proved consistent -> surface in Dismissed with reason CONSISTENT
        const fp: Finding = {
          ...matchingConsistent,
          id: `FP-${findingSeq++}`,
          status: "dismissed",
          reason: "CONSISTENT",
          headline: `Dismissed (CONSISTENT): ${flag.summary}`,
          crossCheck: { agreed: false, summary: flag.summary },
        };
        dismissed.push(fp);
        continue;
      }

      // Check if turns belong to completely different clusters (e.g., Civic vs. Hargrove)
      const eTurnClaims = Object.values(claims).filter((c) => c.side === "earlier" && c.turn === flag.earlierTurn);
      const lTurnClaims = Object.values(claims).filter((c) => c.side === "later" && c.turn === flag.laterTurn);

      if (eTurnClaims.length && lTurnClaims.length) {
        const eClusters = new Set(eTurnClaims.map((c) => clusterOf.get(c.id)).filter(Boolean));
        const lClusters = new Set(lTurnClaims.map((c) => clusterOf.get(c.id)).filter(Boolean));
        const sharesCluster = [...eClusters].some((cl) => lClusters.has(cl));

        if (!sharesCluster && eClusters.size > 0 && lClusters.size > 0) {
          dismissed.push({
            id: `FP-${findingSeq++}`,
            earlier: eTurnClaims[0].id,
            later: lTurnClaims[0].id,
            relation: {
              kind: "INDEPENDENT",
              basis: "lexical",
              strength: "strict",
              gloss: "These two statements answer unrelated questions.",
              fromEarlier: true,
            },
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

      // Otherwise: smoke detector flagged something the engine could neither confirm nor refute -> REVIEW
      review.push({
        id: `smoke-${flag.earlierTurn}-${flag.laterTurn}`,
        kind: "UNRESOLVED_FLAG",
        text: `Cross-check flagged ${earlier.shortLabel} Q${flag.earlierTurn} vs ${later.shortLabel} Q${flag.laterTurn} (“${flag.summary}”), which the structured engine could not verify or refute.`,
        claimIds: [...eTurnClaims.map((c) => c.id), ...lTurnClaims.map((c) => c.id)],
        turns: [
          { side: "earlier", turn: flag.earlierTurn },
          { side: "later", turn: flag.laterTurn },
        ],
      });
    }
  }

  // 3. Group conflicts into Issues by cluster label (connected components of related QUDs)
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
    // Sort findings inside issue: DIRECT first, then highest score
    list.sort((a, b) => {
      if (a.type !== b.type) return a.type === "DIRECT" ? -1 : 1;
      return (b.score?.value ?? 0) - (a.score?.value ?? 0);
    });
    const lead = list[0];
    const issueClaimIds = new Set(list.flatMap((f) => [f.earlier, f.later]));
    const issueClusterClaims = new Set(
      clusters.find((c) => c.label === label)?.members ?? [...issueClaimIds],
    );

    const annotations: Annotation[] = [];
    // Attach relevant memory retreats
    for (const mr of memoryRetreats) {
      if (mr.claimIds.some((id) => issueClusterClaims.has(id))) {
        annotations.push(mr);
      }
    }
    // Attach scope-drift annotation if any dismissed SCOPE finding lives in this cluster
    const scopeDismissals = dismissed.filter(
      (d) =>
        d.reason === "SCOPE" &&
        (issueClusterClaims.has(d.earlier) || issueClusterClaims.has(d.later)),
    );
    for (const sd of scopeDismissals) {
      annotations.push({
        kind: "SCOPE_DRIFT",
        text: `Question scope shifted between depositions: ${sd.explanation}`,
        claimIds: [sd.earlier, sd.later],
      });
    }

    issues.push({
      id: `I${issueSeq++}`,
      label,
      type: lead.type!,
      score: lead.score!.value,
      band: lead.score!.band,
      findings: list,
      annotations,
    });
  }

  // Sort issues: DIRECT first, then descending score, then deterministic label
  issues.sort((a, b) => {
    if (a.type !== b.type) return a.type === "DIRECT" ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.label.localeCompare(b.label);
  });

  // 4. Coverage panel (consistent, not revisited, new in later, question drift)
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

  const directCount = issues.filter((i) => i.type === "DIRECT").length;
  const inferentialCount = issues.filter((i) => i.type === "INFERENTIAL").length;
  const temporalCycles = checkTemporalNetwork(claims, allRelations);

  return {
    issues,
    dismissed,
    review,
    temporalCycles,
    coverage: {
      consistent,
      notRevisited,
      newInLater,
      drift,
      memoryRetreats,
    },
    counts: {
      direct: directCount,
      inferential: inferentialCount,
      dismissed: dismissed.length,
      review: review.length,
    },
  };
}
