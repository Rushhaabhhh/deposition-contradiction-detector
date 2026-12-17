import type { RelationKindT } from "../schema";

export type Side = "earlier" | "later";

export interface Turn {
  index: number; // 1-based
  question: string;
  answer: string;
  /** Optional court-reporter page:line citation if present in transcript (e.g. "p. 14:12") */
  citation?: string | null;
  /** Counsel objections/colloquy stripped out of witness answer spans */
  objections?: string[];
}

export interface ParsedTranscript {
  side: Side;
  raw: string;
  title: string;
  witness: string | null;
  dateISO: string | null;
  dateLabel: string; // "March 14, 2023"
  shortLabel: string; // "Mar 2023"
  turns: Turn[];
}

export interface Interval {
  lo: number; // stated lower bound (minutes from ref-day midnight, or quantity)
  hi: number; // stated upper bound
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
  id: string; // E1, L3 ...
  side: Side;
  turn: number;
  quote: string;
  span: { start: number; end: number } | null; // offsets inside the turn's answer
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
  value: number; // 0-100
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
  /** Orientation relative to the pair: true if relation "from" is the earlier claim. */
  fromEarlier: boolean;
}

export interface Finding {
  id: string;
  earlier: string; // claim id
  later: string; // claim id
  relation: NormalizedRelation;
  status: "conflict" | "dismissed" | "consistent" | "review";
  type: "DIRECT" | "INFERENTIAL" | null;
  reason: ReasonCode | null;
  headline: string;
  explanation: string;
  premise: string | null; // the bridge, for INFERENTIAL
  reconciliation: { gloss: string; anchor: string; side: Side } | null;
  score: Score | null;
  flipPoint: string | null;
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
  /** Present when kind === "VERIFY_DIRECTION" so UI can offer one-click arrow flip */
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
  /** Kept so the UI can perform instant <2ms deterministic recomputation on attorney edits */
  alignment?: import("../schema").Alignment;
  smoke?: import("../schema").Smoke | null;
  issues: Issue[];
  dismissed: Finding[];
  review: ReviewItem[];
  temporalCycles?: TemporalCycle[];
  coverage: Coverage;
  counts: { direct: number; inferential: number; dismissed: number; review: number };
  meta: AnalysisMeta;
}
