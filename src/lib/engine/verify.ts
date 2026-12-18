import type { Extraction, RawClaim } from "../schema";
import {
  classifyHedges,
  commitmentOf,
  hasNonMemoryCue,
  locateQuote,
  normalizeForMatch,
  parseQuantityInterval,
  parseTimeInterval,
  parseWindow,
} from "./text";
import type { Claim, ParsedTranscript, ReviewItem, Side } from "./types";

/**
 * The verification gate. Turns raw LLM claims into engine claims, or rejects them.
 *  1. The quote must be verbatim in a witness ANSWER (never a question).
 *  2. Reading anchors must be verbatim in the same transcript's answers.
 *  3. Times / quantities are re-parsed by code from the verbatim text.
 *  4. Hedges and commitment are computed by code from the quote.
 *  5. A second independent extraction run is used to check stability.
 */

function tokens(s: string): Set<string> {
  return new Set(normalizeForMatch(s).replace(/[^a-z0-9' ]/g, " ").split(" ").filter((t) => t.length > 1));
}

function jaccard(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function overlapScore(a: RawClaim, b: RawClaim): number {
  const na = normalizeForMatch(a.quote);
  const nb = normalizeForMatch(b.quote);
  if (na.includes(nb) || nb.includes(na)) return 1;
  return jaccard(a.quote, b.quote);
}

function inAnyAnswer(t: ParsedTranscript, text: string): boolean {
  return t.turns.some((turn) => locateQuote(turn.answer, text) !== null);
}

export interface VerifyResult {
  claims: Claim[];
  review: ReviewItem[];
}

export function verifyExtraction(
  t: ParsedTranscript,
  ext: Extraction,
  check: Extraction | null,
  prefix: "E" | "L",
): VerifyResult {
  const side: Side = t.side;
  const claims: Claim[] = [];
  const review: ReviewItem[] = [];
  const seenIds = new Set<string>();

  ext.claims.forEach((raw, i) => {
    const id = `${prefix}${i + 1}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);

    // 1. Verbatim quote, preferring the stated turn, then any other answer.
    let turnIdx = raw.turn;
    let span = t.turns[turnIdx - 1] ? locateQuote(t.turns[turnIdx - 1].answer, raw.quote) : null;
    if (!span) {
      const alt = t.turns.find((turn) => locateQuote(turn.answer, raw.quote));
      if (alt) {
        turnIdx = alt.index;
        span = locateQuote(alt.answer, raw.quote);
      }
    }
    if (!span) {
      review.push({
        id: `unverified-${id}`,
        kind: "UNVERIFIED_QUOTE",
        text: `Dropped an extracted statement because its quote is not verbatim in any answer of the ${t.shortLabel} deposition: “${raw.quote}”.`,
        claimIds: [],
        turns: [{ side, turn: raw.turn }],
      });
      return;
    }
    const turn = t.turns[turnIdx - 1];
    const quote = turn.answer.slice(span.start, span.end);

    // 2. Readings must be anchored in the witness's own words.
    const readings = raw.readings
      .slice(0, 2)
      .filter((r) => r.anchor && inAnyAnswer(t, r.anchor))
      .map((r) => ({ id: r.id, gloss: r.gloss, anchor: r.anchor }));

    // 3. Values re-parsed by code.
    //    Value text must be verbatim in the answer; time-frame text may also come from the question.
    const inAnswer = (s: string | null) => (s && locateQuote(turn.answer, s) ? s : null);
    const inTurn = (s: string | null) => (s && (locateQuote(turn.answer, s) || locateQuote(turn.question, s)) ? s : null);
    const valueText = inAnswer(raw.valueText) ?? quote;
    const value =
      raw.answerType === "time"
        ? parseTimeInterval(valueText, raw.meridiem)
        : raw.answerType === "quantity"
          ? parseQuantityInterval(valueText, raw.unit)
          : null;
    const when = raw.answerType === "polar" ? parseTimeInterval(inTurn(raw.whenText), raw.meridiem) : null;
    const window = raw.answerType === "polar" ? parseWindow(inTurn(raw.windowText), raw.meridiem) : null;

    // 4. Hedges from the quote (code), commitment = weakest shield.
    const hedges = classifyHedges(quote);
    const { value: commitment, cue } = commitmentOf(hedges);

    let answerType = raw.answerType;
    // When a second extraction pass is provided, start as "single" until confirmed;
    // in single-pass fast mode (check === null), treat verified verbatim claims as "stable".
    let stability: Claim["stability"] = check ? "single" : "stable";
    let stabilityNote: string | null = check ? "Only one of the two extraction runs produced this statement." : null;

    // Scalar claims whose value cannot be parsed are not machine-comparable.
    if ((answerType === "time" || answerType === "quantity") && !value) {
      answerType = "free";
    }
    // A polar claim missing a yes/no answer cannot be evaluated cleanly -> mark unstable so it routes to Review.
    if (answerType === "polar" && raw.answer === null && !raw.nonAssertion) {
      stability = "unstable";
      stabilityNote = "Extracted as a yes/no claim without a clear yes/no answer.";
    }
    // A non-assertion must actually contain a non-memory cue.
    let nonAssertion = raw.nonAssertion;
    if (nonAssertion && !hasNonMemoryCue(quote)) {
      nonAssertion = false;
      stability = "unstable";
      stabilityNote = "Marked as 'does not remember', but the quote contains no such words.";
    }

    // 5. Stability against the second run.
    if (check && stability !== "unstable") {
      const candidates = check.claims
        .map((c) => ({ c, s: overlapScore(raw, c) + (c.turn === raw.turn ? 0.01 : 0) }))
        .filter((x) => x.s >= 0.5)
        .sort((a, b) => b.s - a.s);
      if (candidates.length) {
        const disagreements: string[] = [];
        // Several statements may share a quote; accept if ANY candidate agrees on the decisive fields.
        const agrees = candidates.some(({ c }) => {
          const d: string[] = [];
          const typeA = raw.answerType === "free" ? "free" : raw.answerType;
          if (c.answerType !== typeA) d.push(`statement type (${typeA} vs ${c.answerType})`);
          if (c.nonAssertion !== raw.nonAssertion) d.push("whether it is a memory statement");
          if (raw.answerType === "polar" && c.answerType === "polar" && jaccard(raw.qud, c.qud) >= 0.6 && c.answer !== raw.answer)
            d.push(`yes/no answer (${raw.answer} vs ${c.answer})`);
          if (raw.answerType === "time" && c.answerType === "time") {
            const a = value;
            const b = parseTimeInterval(c.valueText, c.meridiem);
            if (a && b && (a.lo !== b.lo || a.hi !== b.hi)) d.push("the time value");
          }
          if (!d.length) return true;
          disagreements.push(...d);
          return false;
        });
        if (agrees) {
          stability = "stable";
          stabilityNote = null;
        } else {
          stability = "unstable";
          stabilityNote = `The two extraction runs disagree on ${[...new Set(disagreements)].join(", ")}.`;
        }
      }
    }

    claims.push({
      id,
      side,
      turn: turnIdx,
      quote,
      span,
      proposition: raw.proposition,
      qud: raw.qud,
      answerType,
      answer: raw.answerType === "polar" ? raw.answer : null,
      value,
      when,
      window,
      hedges,
      commitment,
      commitmentCue: cue,
      nonAssertion,
      readings,
      assumptions: raw.assumptions.slice(0, 2),
      stability,
      stabilityNote,
    });
  });

  return { claims, review };
}
