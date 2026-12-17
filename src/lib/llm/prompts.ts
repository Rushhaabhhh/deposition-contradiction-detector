import type { Claim, ParsedTranscript } from "../engine/types";

export const PROMPT_VERSION = "v1.2";

function formatTurns(t: ParsedTranscript): string {
  return t.turns
    .map((turn) => `[Turn ${turn.index}]\nQ: ${turn.question}\nA: ${turn.answer}`)
    .join("\n\n");
}

export function extractionSystem(variant: "primary" | "check"): string {
  return variant === "primary"
    ? "You are a legal-linguistics reader extracting atomic factual claims from a single deposition transcript. Return ONLY valid JSON matching the requested schema. Never invent quotes; every quote and reading anchor must appear verbatim in the witness's answers."
    : "You are an independent legal transcript analyst performing a verification pass on one witness deposition. Break each witness answer into atomic claims with neutral Questions Under Discussion (QUDs). Output strictly valid JSON with verbatim quotes from the answers.";
}

export function extractionPrompt(t: ParsedTranscript, variant: "primary" | "check"): string {
  const intro =
    variant === "primary"
      ? "Extract every distinct factual claim made by the witness in the deposition below."
      : "Independently extract each distinct factual statement made by the witness in this transcript.";

  return `${intro}
You are reading ONLY this single transcript. Do not speculate about any other testimony.

Deposition header: ${t.title} (Date: ${t.dateLabel})

Transcript:
${formatTurns(t)}

Rules:
1. Split distinct factual assertions into separate atomic claims, EXCEPT do not split emphasis repetitions (keep "It was green. Definitely green." as one claim) and do not extract clarifying questions asked by the witness (e.g. "Who, John Wills?") as claims.
2. "quote" MUST be a minimal VERBATIM substring of the witness's ANSWER (A:), keeping any hedge words ("I think", "maybe", "around", "might", "probably").
3. CRITICAL — Always frame non-scalar factual claims as "polar" (yes/no) QUDs, even when the lawyer asked a Wh-question ("What color...?", "Where...?", "What were you doing...?"):
   - Example A (color): Q: "What color was the signal?" A: "It was green. Definitely green."
     -> answerType: "polar", qud: "Was the traffic signal green when the witness entered the intersection?", answer: "yes"
   - Example B (action): Q: "What were you doing right before impact?" A: "I was typing a reply on my phone."
     -> answerType: "polar", qud: "Was the witness typing a reply on their phone right before impact?", answer: "yes"
   - Example C (acquaintance): Q: "Are you aware of J. Wills?" A: "Maybe but not aware."
     -> answerType: "polar", qud: "Is the witness aware of a person named J. Wills?", answer: "no" (NEVER leave answer null on a polar claim!)
   - Example D (time): Q: "What time did you leave?" A: "Around 8 pm."
     -> answerType: "time", qud: "What time did the witness leave?", answer: null, valueText: "Around 8 pm", meridiem: "pm"
   - Example E (quantity): Q: "How fast were you driving?" A: "About 30 miles per hour."
     -> answerType: "quantity", qud: "How fast was the witness driving?", answer: null, valueText: "About 30", unit: "mph"
4. "qud" MUST be a neutral question about "the witness" that does NOT reveal whether the witness answered yes or no.
5. "answerType":
   - "polar": ALL factual assertions about actions, states, colors, locations, people, or knowledge (MUST set "answer" to "yes" or "no", never null). Put verbatim time/window text in "whenText"/"windowText" if stated.
   - "time": ONLY when the claim states a clock time (set "valueText" to the verbatim time expression and "meridiem" to "am" or "pm").
   - "quantity": ONLY when the claim states a numeric count/speed/amount (set "valueText" and "unit").
   - "free": ONLY if the statement genuinely cannot be expressed as yes/no, time, or quantity. Almost never needed.
6. "nonAssertion": true ONLY if the witness explicitly says they do not remember / cannot recall (e.g. "I don't remember").
7. "readings": only for genuinely ambiguous words (max 2). Each reading MUST cite a verbatim "anchor" substring from this same transcript's answers (e.g. "I had trouble sleeping" anchoring "went to bed vs fell asleep"). If no anchor exists in the answers, leave "readings" empty [].
8. "assumptions": ONLY list a guess you had to make because NEITHER the question NOR the answer of that turn stated it (e.g. a date omitted from both Q and A, or an ambiguous pronoun like "that"). If the date or entity IS stated in the turn's question or answer, leave "assumptions" as [].

Return JSON with this exact shape:
{
  "claims": [
    {
      "id": "c1",
      "turn": 1,
      "quote": "verbatim span from answer",
      "proposition": "plain sentence about the witness",
      "qud": "neutral question about the witness",
      "answerType": "polar" | "time" | "quantity" | "free",
      "answer": "yes" | "no" | null,
      "valueText": string | null,
      "unit": string | null,
      "whenText": string | null,
      "windowText": string | null,
      "meridiem": "am" | "pm" | null,
      "nonAssertion": boolean,
      "readings": [{ "id": "r1", "gloss": string, "anchor": "verbatim span from answer" }],
      "assumptions": [{ "kind": "time_frame" | "referent" | "other", "detail": string }]
    }
  ]
}`;
}

/**
 * ANSWER-BLIND alignment prompt.
 * Notice that ONLY claim ids, neutral QUDs, answerTypes, and reading glosses are sent.
 * Witness answers and verbatim quotes are deliberately withheld so the model cannot be
 * primed to "find contradictions".
 */
export const ALIGNMENT_SYSTEM =
  "You are a formal semantics analyst comparing Questions Under Discussion (QUDs) across two depositions. You are NOT shown the witness's answers. Your job is solely to group questions by topic and state how pairs of questions logically relate. Return ONLY valid JSON.";

export function alignmentPrompt(earlierClaims: Claim[], laterClaims: Claim[]): string {
  const fmt = (c: Claim) => ({
    id: c.id,
    qud: c.qud,
    answerType: c.answerType,
    readings: c.readings.map((r) => ({ id: `${c.id}.${r.id}`, gloss: r.gloss })),
  });

  return `Group these Questions Under Discussion (QUDs) into topic clusters and identify logical relations between cross-deposition pairs (one E* question and one L* question).
You are deliberately NOT shown the witness's answers. Judge only how the QUESTIONS relate.

Earlier deposition questions (E*):
${JSON.stringify(earlierClaims.map(fmt), null, 2)}

Later deposition questions (L*):
${JSON.stringify(laterClaims.map(fmt), null, 2)}

Allowed relation kinds:
- "SAME": same question (same partition of possible worlds).
- "NEGATION": complementary yes/no questions (cannot both be yes, cannot both be no).
- "ENTAILS": answering yes to "from" implies answering yes to "to" (the narrower/stronger question MUST be "from", and the broader/weaker question MUST be "to"!). DIRECTION IS CRITICAL: "from" can be either E* or L*!
  - Example: if E7 is "using phone?" and L4 is "typing a reply on phone?", typing entails using, so "from": "L4", "to": "E7" (NOT E7 -> L4!).
  - Example: if E9 is "heard of Cho?" and L7 is "knew of Cho?", knowing entails hearing, so "from": "L7", "to": "E9".
  - Example: if E5 is "visited warehouse?" and L6 is "visited area?", warehouse entails area, so "from": "E5", "to": "L6".
- "EXCLUDES": answering yes to both "from" and "to" is impossible.
- "ORDER": for time/quantity questions, "from" <= "to" (e.g. bedtime <= sleep onset).
- "INDEPENDENT": both answers can hold freely (e.g. ordered pizza vs bought groceries; spoke to someone vs waved).

Rules:
1. Every question id (all E* and L*) must appear in exactly one cluster in "clusters".
2. Emit EVERY meaningful cross-deposition relation (one E* and one L*) within each cluster — do not skip secondary pairs (e.g. if one deposition has both "using phone?" and "both hands on wheel?", relate BOTH to "typing a reply on phone?"). Omit unrelated cross-cluster pairs.
3. For mutually exclusive states of the same object (e.g. "Was the light green?" vs "Was the light red?"), use "EXCLUDES" with basis "lexical", strength "strict".
4. "basis": "lexical" if the relation follows from word meaning alone (antonyms, colors, hyponyms, "knew of" => "heard of", "typing on phone" => "using phone"); "world" if it requires real-world/physical/common-sense knowledge (e.g. "typing on phone" excludes "both hands on steering wheel"; "crossed paths with X" => "aware of X").
5. "strength": "strict" if it always holds; "default" if it usually holds with exceptions.
6. "underReadings": if adopting one of the listed alternative readings (e.g. "L4.r1") changes the relation kind, include it here.

Return JSON with this exact shape:
{
  "clusters": [{ "label": "Short topic title", "members": ["E1", "L1"] }],
  "relations": [
    {
      "from": "E1",
      "to": "L1",
      "kind": "SAME" | "NEGATION" | "ENTAILS" | "EXCLUDES" | "ORDER" | "INDEPENDENT",
      "basis": "lexical" | "world",
      "strength": "strict" | "default",
      "gloss": "One plain-English sentence explaining how the two questions relate, without mentioning answers.",
      "underReadings": [{ "reading": "L4.r1", "kind": "ORDER", "gloss": "Bedtime precedes or equals sleep onset." }]
    }
  ]
}`;
}

export const SMOKE_SYSTEM =
  "You are a quick recall-oriented cross-checker scanning two depositions for any potential inconsistencies. Return ONLY valid JSON.";

export function smokePrompt(earlier: ParsedTranscript, later: ParsedTranscript): string {
  return `Scan these two depositions from the same witness and list any turn pairs that might contain an inconsistency or contradiction.

Earlier (${earlier.dateLabel}):
${formatTurns(earlier)}

Later (${later.dateLabel}):
${formatTurns(later)}

Return JSON:
{
  "flags": [
    { "earlierTurn": 1, "laterTurn": 1, "summary": "Brief description of the potential mismatch" }
  ]
}`;
}

export function recheckPrompt(
  pairs: { e: Claim; l: Claim }[],
): string {
  const payload = pairs.map(({ e, l }) => ({
    earlier: { id: e.id, qud: e.qud, answerType: e.answerType },
    later: { id: l.id, qud: l.qud, answerType: l.answerType },
  }));
  return `Label the logical relation between each pair of Questions Under Discussion below. You are NOT shown the witness's answers. Use "INDEPENDENT" if the two questions do not constrain each other.

Pairs:
${JSON.stringify(payload, null, 2)}

Return JSON:
{
  "relations": [
    {
      "from": "E1",
      "to": "L1",
      "kind": "SAME" | "NEGATION" | "ENTAILS" | "EXCLUDES" | "ORDER" | "INDEPENDENT",
      "basis": "lexical" | "world",
      "strength": "strict" | "default",
      "gloss": "One plain-English sentence.",
      "underReadings": []
    }
  ]
}`;
}
