import type { Alignment, RelationKindT, Smoke } from "../schema";

/**
 * Scoring constants & types — single source of truth for the deterministic engine.
 * Every penalty is one of two doubt sizes (SMALL_DOUBT = 0.9, REAL_DOUBT = 0.6)
 * plus one linguistic halo rule (half the stated granularity).
 */

export const SMALL_DOUBT = 0.9;
export const REAL_DOUBT = 0.6;

export const DERIVATION = {
  lexical: 1.0,
  worldStrict: SMALL_DOUBT,
  worldDefault: REAL_DOUBT,
  anchoredReconciliation: REAL_DOUBT,
} as const;

export const COMMITMENT = {
  asserted: 1.0,
  plausibility: SMALL_DOUBT,
  possibility: REAL_DOUBT,
} as const;

export const GROUNDING_PER_ASSUMPTION = SMALL_DOUBT;
export const GROUNDING_SINGLE_RUN = SMALL_DOUBT;
export const BANDS = { high: 75, medium: 45 } as const;

/** Halo = half the granularity of a stated clock time (Lasersohn 1999; Krifka 2007). */
export function timeHaloMinutes(minute: number): number {
  if (minute === 0) return 30;
  if (minute === 30) return 15;
  if (minute === 15 || minute === 45) return 7.5;
  if (minute % 5 === 0) return 2.5;
  return 0.5;
}

/** Halo = half the granularity of a stated quantity, capped at 10% of magnitude. */
export function quantityHalo(value: number): number {
  const abs = Math.abs(value);
  if (abs === 0) return 0;
  if (!Number.isInteger(abs)) {
    const decimals = (abs.toString().split(".")[1] ?? "").length;
    return 0.5 * Math.pow(10, -decimals);
  }
  let g = 1;
  while (abs % (g * 10) === 0) g *= 10;
  if (g === 1 && abs % 5 === 0) g = 5;
  return Math.min(g / 2, Math.max(0.5, 0.1 * abs));
}

export const DAY_PARTS: Record<string, { start: number; end: number; halo: number }> = {
  morning: { start: 5 * 60, end: 12 * 60, halo: 60 },
  afternoon: { start: 12 * 60, end: 17 * 60, halo: 60 },
  evening: { start: 17 * 60, end: 24 * 60, halo: 60 },
  night: { start: 20 * 60, end: 30 * 60, halo: 60 },
  "all day": { start: 6 * 60, end: 24 * 60, halo: 60 },
};

export type Side = "earlier" | "later";

export interface Turn {
  index: number;
  question: string;
  answer: string;
  citation?: string | null;
  objections?: string[];
}

export interface ParsedTranscript {
  side: Side;
  raw: string;
  title: string;
  witness: string | null;
  dateISO: string | null;
  dateLabel: string;
  shortLabel: string;
  turns: Turn[];
}

export interface Interval {
  lo: number;
  hi: number;
  haloLo: number;
  haloHi: number;
  text: string;
  kind: "time" | "quantity" | "window";
  unit?: string | null;
}

export type HedgeClass = "plausibility" | "possibility" | "approximator";

export interface Hedge {
  cue: string;
  cls: HedgeClass;
}

export type Stability = "stable" | "single" | "unstable";

export interface Claim {
  id: string;
  side: Side;
  turn: number;
  quote: string;
  span: { start: number; end: number } | null;
  proposition: string;
  qud: string;
  answerType: "polar" | "time" | "quantity" | "free";
  answer: "yes" | "no" | null;
  value: Interval | null;
  when: Interval | null;
  window: Interval | null;
  hedges: Hedge[];
  commitment: number;
  commitmentCue: string | null;
  nonAssertion: boolean;
  readings: { id: string; gloss: string; anchor: string }[];
  assumptions: { kind: string; detail: string }[];
  stability: Stability;
  stabilityNote: string | null;
}

export type ReasonCode =
  | "TOLERANCE"
  | "SCOPE"
  | "COMPATIBLE"
  | "DIFFERENT_TIME"
  | "DIFFERENT_QUESTION"
  | "CONSISTENT";

export interface LedgerLine {
  factor: "D" | "C" | "R" | "G";
  label: string;
  multiplier: number;
  rationale: string;
}

export interface Score {
  value: number;
  band: "High" | "Medium" | "Low";
  D: number;
  C: number;
  R: number;
  G: number;
  ledger: LedgerLine[];
}

export interface NormalizedRelation {
  kind: RelationKindT;
  basis: "lexical" | "world";
  strength: "strict" | "default";
  gloss: string;
  fromEarlier: boolean;
}

export interface Finding {
  id: string;
  earlier: string;
  later: string;
  relation: NormalizedRelation;
  status: "conflict" | "dismissed" | "consistent" | "review";
  type: "DIRECT" | "INFERENTIAL" | null;
  reason: ReasonCode | null;
  headline: string;
  explanation: string;
  premise: string | null;
  reconciliation: { gloss: string; anchor: string; side: Side } | null;
  score: Score | null;
  flipPoint: string | null;
  crossExamQuestion?: string | null;
  crossCheck: { agreed: boolean; summary: string } | null;
  gap: { raw: number; allowance: number; unit: string } | null;
}

export interface Annotation {
  kind: "MEMORY_RETREAT" | "SCOPE_DRIFT";
  text: string;
  claimIds: string[];
}

export interface Issue {
  id: string;
  label: string;
  type: "DIRECT" | "INFERENTIAL";
  score: number;
  band: Score["band"];
  findings: Finding[];
  annotations: Annotation[];
}

export interface TemporalCycle {
  id: string;
  claimIds: string[];
  description: string;
  deficitMinutes: number;
}

export interface ReviewItem {
  id: string;
  kind:
    | "UNSTABLE_EXTRACTION"
    | "UNVERIFIED_QUOTE"
    | "UNRESOLVED_FLAG"
    | "BORDERLINE"
    | "UNSUPPORTED_RELATION"
    | "VERIFY_DIRECTION";
  text: string;
  claimIds: string[];
  turns: { side: Side; turn: number }[];
  relationPair?: { earlierId: string; laterId: string };
}

export interface Coverage {
  consistent: Finding[];
  notRevisited: { label: string; claimIds: string[] }[];
  newInLater: { label: string; claimIds: string[] }[];
  drift: { text: string; followUp: string; claimIds: string[] }[];
  memoryRetreats: Annotation[];
}

export interface AnalysisMeta {
  mode: "live" | "replay";
  replayNote: string | null;
  providers: string[];
  llmCalls: number;
  durationMs: number;
  engineVersion: string;
  promptVersion?: string;
  transcriptHashes?: { earlier: string; later: string };
  warnings: string[];
}

export interface AnalysisResult {
  earlier: ParsedTranscript;
  later: ParsedTranscript;
  claims: Record<string, Claim>;
  alignment?: Alignment;
  smoke?: Smoke | null;
  issues: Issue[];
  dismissed: Finding[];
  review: ReviewItem[];
  temporalCycles?: TemporalCycle[];
  coverage: Coverage;
  counts: { direct: number; inferential: number; dismissed: number; review: number };
  meta: AnalysisMeta;
}
