import { z } from "zod";

/**
 * Schemas for everything the LLM is allowed to return. Note what is NOT here:
 * no confidence, no severity, no contradiction type, no numbers except the
 * verbatim text of times/quantities that code re-parses itself.
 */

export const ReadingSchema = z.object({
  id: z.string().describe("Short id, unique within the claim, e.g. r1"),
  gloss: z
    .string()
    .describe("The alternative sense, e.g. 'went to bed (not necessarily fell asleep) around 10-10:30'"),
  anchor: z
    .string()
    .describe("VERBATIM words from this same transcript's answers that support this reading"),
});

export const AssumptionSchema = z.object({
  kind: z.enum(["time_frame", "referent", "other"]),
  detail: z.string().describe("What had to be guessed because neither the question nor the answer states it"),
});

export const RawClaimSchema = z.object({
  id: z.string().describe("c1, c2, ... unique within this transcript"),
  turn: z.number().int().describe("1-based Q/A turn number the quote comes from"),
  quote: z.string().describe("Minimal VERBATIM span of the witness's ANSWER that makes this claim, including any hedge words"),
  proposition: z.string().describe("The claim as one plain declarative sentence about 'the witness'"),
  qud: z
    .string()
    .describe(
      "The question this claim answers, phrased neutrally about 'the witness' so the answer is NOT revealed, e.g. 'Was the witness at home for the entire evening of Nov 3?'",
    ),
  answerType: z.enum(["polar", "time", "quantity", "free"]),
  answer: z.enum(["yes", "no"]).nullable().describe("For polar claims: the witness's answer to the qud"),
  valueText: z
    .string()
    .nullable()
    .describe("For time/quantity claims: the VERBATIM value expression, e.g. 'Around 10, maybe 10:30'"),
  unit: z.string().nullable().describe("For quantity claims: unit, e.g. 'mph', 'drinks'"),
  whenText: z
    .string()
    .nullable()
    .describe("For polar claims about a point in time: the VERBATIM time expression, e.g. 'around 7:30'"),
  windowText: z
    .string()
    .nullable()
    .describe("For polar claims covering a span: the VERBATIM span expression, e.g. 'all evening'"),
  meridiem: z.enum(["am", "pm"]).nullable().describe("If a clock time lacks am/pm, which one context implies"),
  nonAssertion: z.boolean().describe("True if this is a statement of not remembering / not knowing what happened"),
  readings: z.array(ReadingSchema).describe("Only genuinely ambiguous words; max 2; each must cite a verbatim anchor"),
  assumptions: z.array(AssumptionSchema).describe("Alignment guesses you had to make; empty if none"),
});

export const ExtractionSchema = z.object({
  claims: z.array(RawClaimSchema),
});

export const RelationKind = z.enum(["SAME", "NEGATION", "ENTAILS", "EXCLUDES", "ORDER", "INDEPENDENT"]);

export const RelationSchema = z.object({
  from: z.string().describe("Question id, e.g. E3 or L2"),
  to: z.string().describe("Question id from the OTHER deposition"),
  kind: RelationKind,
  basis: z
    .enum(["lexical", "world"])
    .describe("lexical = follows from word meaning alone; world = needs knowledge about how the world works"),
  strength: z.enum(["strict", "default"]).describe("strict = always holds; default = usually holds"),
  gloss: z.string().describe("One plain-English sentence stating the relation, without mentioning any answers"),
  underReadings: z
    .array(
      z.object({
        reading: z.string().describe("Reading id as <questionId>.<readingId>, e.g. L4.r1"),
        kind: RelationKind,
        gloss: z.string(),
      }),
    )
    .describe("How the relation changes if a listed alternative reading is adopted"),
});

export const AlignmentSchema = z.object({
  clusters: z
    .array(z.object({ label: z.string().describe("Short topic label, e.g. 'Whereabouts on the evening of Nov 3'"), members: z.array(z.string()) }))
    .describe("Every question id appears in exactly one cluster"),
  relations: z.array(RelationSchema).describe("Only cross-deposition pairs that are related; omit unrelated pairs"),
});

export const SmokeSchema = z.object({
  flags: z.array(
    z.object({
      earlierTurn: z.number().int(),
      laterTurn: z.number().int(),
      summary: z.string(),
    }),
  ),
});

export const RecheckSchema = z.object({
  relations: z.array(RelationSchema).describe("Exactly one entry per requested pair; use INDEPENDENT if unrelated"),
});

export type Reading = z.infer<typeof ReadingSchema>;
export type RawClaim = z.infer<typeof RawClaimSchema>;
export type Extraction = z.infer<typeof ExtractionSchema>;
export type Relation = z.infer<typeof RelationSchema>;
export type RelationKindT = z.infer<typeof RelationKind>;
export type Alignment = z.infer<typeof AlignmentSchema>;
export type Smoke = z.infer<typeof SmokeSchema>;
export type Recheck = z.infer<typeof RecheckSchema>;

/**
 * Hard-Rule Score Firewall: recursively strips any numeric score/confidence/severity/
 * probability/weight keys an LLM might hallucinate BEFORE Zod validation.
 */
const FORBIDDEN_SCORE_KEY_RE =
  /confidence|score|prob|certainty|severity|rating|weight|likelihood/i;

export function stripForbiddenScoreKeys(value: unknown, stripped: string[] = [], prefix = ""): unknown {
  if (Array.isArray(value)) {
    return value.map((item, idx) => stripForbiddenScoreKeys(item, stripped, `${prefix}[${idx}]`));
  }
  if (value !== null && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (FORBIDDEN_SCORE_KEY_RE.test(key)) {
        stripped.push(path);
        continue;
      }
      clean[key] = stripForbiddenScoreKeys(val, stripped, path);
    }
    return clean;
  }
  return value;
}

/** Everything the LLM produced for one analysis. The engine is a pure function of this + transcripts. */
export interface LlmOutputs {
  extraction: { earlier: Extraction; later: Extraction };
  /** Second, independent extraction run (different provider or reworded prompt). */
  extractionCheck: { earlier: Extraction; later: Extraction } | null;
  alignment: Alignment;
  smoke: Smoke | null;
  recheck: Recheck | null;
}
