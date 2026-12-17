import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  classifyHedges,
  commitmentOf,
  hasNonMemoryCue,
  intervalGap,
  locateQuote,
  orderTranscripts,
  parseQuantityInterval,
  parseTimeInterval,
  parseTranscript,
  residual,
  runEngine,
} from "../src/lib/engine";
import type { LlmOutputs } from "../src/lib/schema";

const META = {
  mode: "replay" as const,
  replayNote: "test",
  providers: ["test"],
  llmCalls: 0,
  durationMs: 1,
  warnings: [],
};

describe("parse & locateQuote", () => {
  it("parses multi-line Q/A turns, witness, and date", () => {
    const raw = `
Deposition of Marcus Webb — March 14, 2023

Q: Where were you on the evening of November 3rd?
A: I was at home all evening.
I ordered pizza around 7pm.

Q: What time did you go to sleep?
A: Around 10, maybe 10:30.
`;
    const parsed = parseTranscript(raw, "earlier", "Dep 1");
    expect(parsed.witness).toBe("Marcus Webb");
    expect(parsed.dateISO).toBe("2023-03-14");
    expect(parsed.shortLabel).toBe("Mar 2023");
    expect(parsed.turns).toHaveLength(2);
    expect(parsed.turns[0].answer).toBe("I was at home all evening. I ordered pizza around 7pm.");
  });

  it("orders two transcripts chronologically regardless of input order", () => {
    const mar = "Deposition of A — March 14, 2023\nQ: Hi?\nA: Yes.";
    const sep = "Deposition of A — September 9, 2023\nQ: Hi?\nA: No.";
    const ordered = orderTranscripts(sep, mar);
    expect(ordered.swapped).toBe(true);
    expect(ordered.earlier.dateISO).toBe("2023-03-14");
    expect(ordered.later.dateISO).toBe("2023-09-09");
  });

  it("locates verbatim quotes tolerating smart quotes, dashes, and whitespace", () => {
    const ans = "I\u2019d never heard of him — before this whole thing started.";
    const span = locateQuote(ans, "I'd never heard of him - before this whole thing started");
    expect(span).not.toBeNull();
    expect(ans.slice(span!.start, span!.end)).toContain("never heard of him");
  });
});

describe("time & pragmatic halos (Lasersohn / Krifka)", () => {
  it("treats 'around 8' vs '8:05' as within tolerance (R = 0)", () => {
    const a = parseTimeInterval("around 8", "pm")!;
    const b = parseTimeInterval("8:05", "pm")!;
    const g = intervalGap(a, b);
    expect(g.raw).toBe(5);
    expect(g.allowance).toBe(32.5); // 30 + 2.5
    expect(residual(g)).toBe(0);
  });

  it("computes exact residual for 'Around 10, maybe 10:30' vs 'Midnight maybe'", () => {
    const a = parseTimeInterval("Around 10, maybe 10:30", "pm")!;
    const b = parseTimeInterval("Midnight maybe", "pm")!;
    expect(a.lo).toBe(22 * 60);
    expect(a.hi).toBe(22 * 60 + 30);
    expect(a.haloHi).toBe(15);
    expect(b.lo).toBe(24 * 60);
    expect(b.haloLo).toBe(30);
    const g = intervalGap(a, b);
    expect(g.raw).toBe(90);
    expect(g.allowance).toBe(45);
    expect(residual(g)).toBeCloseTo(0.5, 5);
  });

  it("parses quantities with granularity halos", () => {
    const q1 = parseQuantityInterval("about 30", "mph")!;
    const q2 = parseQuantityInterval("33", "mph")!;
    const g = intervalGap(q1, q2);
    expect(g.raw).toBe(3);
    expect(g.allowance).toBe(3.5); // min(5, 3) + 0.5
    expect(residual(g)).toBe(0);
  });
});

describe("hedges: approximators vs shields (Prince, Frader & Bosk 1982)", () => {
  it("treats 'maybe 10:30' and 'midnight maybe' as approximators (commitment = 1.0)", () => {
    const h1 = classifyHedges("Around 10, maybe 10:30.");
    expect(commitmentOf(h1).value).toBe(1.0);
    const h2 = classifyHedges("It was late. Midnight maybe.");
    expect(commitmentOf(h2).value).toBe(1.0);
  });

  it("treats 'I think' as plausibility shield (0.9) and 'might' as possibility shield (0.6)", () => {
    const h1 = classifyHedges("I think I went out briefly to get some groceries, maybe around 7:30.");
    expect(commitmentOf(h1).value).toBe(0.9);
    expect(commitmentOf(h1).cue).toBe("i think");

    const h2 = classifyHedges("My neighbor, Tom, might have seen me.");
    expect(commitmentOf(h2).value).toBe(0.6);
  });

  it("detects non-memory cues", () => {
    expect(hasNonMemoryCue("I don't remember exactly, it was almost a year ago.")).toBe(true);
    expect(hasNonMemoryCue("I was at home all evening.")).toBe(false);
  });
});

describe("decision engine minimal pairs", () => {
  const t1 = `Deposition of Witness — March 14, 2023
Q: Where were you on November 3rd?
A: I was at home all evening.
Q: What time did you leave?
A: Around 8.
Q: Did you know Daniel Cho?
A: No. I'd never heard of him.
Q: Have you been to the warehouse?
A: No, never.`;

  const t2 = `Deposition of Witness — September 9, 2023
Q: Where were you on November 3rd?
A: I think I went out around 7:30.
Q: What time did you leave?
A: 8:05.
Q: Did you know Daniel Cho?
A: I knew of him.
Q: Have you visited the general area?
A: Yes, I've driven through that area.`;

  it("classifies lexical NEGATION as DIRECT, ENTAILS(yes/no) as DIRECT, ENTAILS(no/yes) as SCOPE dismissed, and 8 vs 8:05 as TOLERANCE dismissed", () => {
    const extE = {
      claims: [
        {
          id: "c1", turn: 1, quote: "I was at home all evening.", proposition: "The witness was at home all evening.",
          qud: "Was the witness at home all evening?", answerType: "polar" as const, answer: "yes" as const,
          valueText: null, unit: null, whenText: null, windowText: "all evening", meridiem: null,
          nonAssertion: false, readings: [], assumptions: [],
        },
        {
          id: "c2", turn: 2, quote: "Around 8.", proposition: "The witness left around 8.",
          qud: "What time did the witness leave?", answerType: "time" as const, answer: null,
          valueText: "Around 8", unit: null, whenText: null, windowText: null, meridiem: "pm" as const,
          nonAssertion: false, readings: [], assumptions: [],
        },
        {
          id: "c3", turn: 3, quote: "I'd never heard of him.", proposition: "The witness had never heard of Daniel Cho.",
          qud: "Had the witness ever heard of Daniel Cho?", answerType: "polar" as const, answer: "no" as const,
          valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
          nonAssertion: false, readings: [], assumptions: [],
        },
        {
          id: "c4", turn: 4, quote: "No, never.", proposition: "The witness had never been to the warehouse.",
          qud: "Had the witness ever been to the warehouse?", answerType: "polar" as const, answer: "no" as const,
          valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
          nonAssertion: false, readings: [], assumptions: [],
        },
      ],
    };

    const extL = {
      claims: [
        {
          id: "c1", turn: 1, quote: "I think I went out around 7:30.", proposition: "The witness went out around 7:30.",
          qud: "Did the witness go out during the evening?", answerType: "polar" as const, answer: "yes" as const,
          valueText: null, unit: null, whenText: "around 7:30", windowText: null, meridiem: "pm" as const,
          nonAssertion: false, readings: [], assumptions: [],
        },
        {
          id: "c2", turn: 2, quote: "8:05.", proposition: "The witness left at 8:05.",
          qud: "What time did the witness leave?", answerType: "time" as const, answer: null,
          valueText: "8:05", unit: null, whenText: null, windowText: null, meridiem: "pm" as const,
          nonAssertion: false, readings: [], assumptions: [],
        },
        {
          id: "c3", turn: 3, quote: "I knew of him.", proposition: "The witness knew of Daniel Cho.",
          qud: "Did the witness know of Daniel Cho?", answerType: "polar" as const, answer: "yes" as const,
          valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
          nonAssertion: false, readings: [], assumptions: [{ kind: "time_frame" as const, detail: "Time frame not restated." }],
        },
        {
          id: "c4", turn: 4, quote: "Yes, I've driven through that area.", proposition: "The witness drove through that area.",
          qud: "Had the witness ever been in the general area?", answerType: "polar" as const, answer: "yes" as const,
          valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
          nonAssertion: false, readings: [], assumptions: [],
        },
      ],
    };

    const llm: LlmOutputs = {
      extraction: { earlier: extE, later: extL },
      extractionCheck: { earlier: extE, later: extL },
      alignment: {
        clusters: [
          { label: "Whereabouts", members: ["E1", "L1"] },
          { label: "Departure time", members: ["E2", "L2"] },
          { label: "Daniel Cho", members: ["E3", "L3"] },
          { label: "Warehouse", members: ["E4", "L4"] },
        ],
        relations: [
          { from: "E1", to: "L1", kind: "NEGATION", basis: "lexical", strength: "strict", gloss: "Staying home all evening excludes going out.", underReadings: [] },
          { from: "E2", to: "L2", kind: "SAME", basis: "lexical", strength: "strict", gloss: "Same departure time question.", underReadings: [] },
          { from: "L3", to: "E3", kind: "ENTAILS", basis: "lexical", strength: "strict", gloss: "Knowing of someone entails having heard of them.", underReadings: [] },
          { from: "E4", to: "L4", kind: "ENTAILS", basis: "lexical", strength: "strict", gloss: "Visiting the warehouse entails being in the general area, not vice versa.", underReadings: [] },
        ],
      },
      smoke: null,
      recheck: null,
    };

    const res = runEngine(t1, t2, llm, META);
    expect(res.counts.direct).toBe(2);
    expect(res.counts.inferential).toBe(0);
    expect(res.counts.dismissed).toBe(2);

    const whereabouts = res.issues.find((i) => i.label === "Whereabouts")!;
    expect(whereabouts.type).toBe("DIRECT");
    expect(whereabouts.score).toBe(90); // 1.0 * 0.9 ("I think") * 1.0 * 1.0

    const cho = res.issues.find((i) => i.label === "Daniel Cho")!;
    expect(cho.type).toBe("DIRECT");
    expect(cho.score).toBe(90); // 1.0 * 1.0 * 1.0 * 0.9 (time_frame assumption)

    expect(res.dismissed.map((d) => d.reason).sort()).toEqual(["SCOPE", "TOLERANCE"]);
  });

  it("demotes to INFERENTIAL only when a reconciling reading has a verbatim anchor", () => {
    const a = "Deposition of X — March 1, 2023\nQ: Sleep?\nA: Around 10, maybe 10:30.";
    const b = "Deposition of X — September 1, 2023\nQ: Sleep?\nA: Midnight maybe. I had trouble sleeping.";

    const makeLlm = (anchor: string): LlmOutputs => {
      const extE = {
        claims: [{
          id: "c1", turn: 1, quote: "Around 10, maybe 10:30.", proposition: "Went to sleep 10-10:30",
          qud: "What time did the witness go to sleep?", answerType: "time" as const, answer: null,
          valueText: "Around 10, maybe 10:30", unit: null, whenText: null, windowText: null, meridiem: "pm" as const,
          nonAssertion: false, readings: [], assumptions: [],
        }],
      };
      const extL = {
        claims: [{
          id: "c1", turn: 1, quote: "Midnight maybe.", proposition: "Fell asleep midnight",
          qud: "What time did the witness go to sleep?", answerType: "time" as const, answer: null,
          valueText: "Midnight maybe", unit: null, whenText: null, windowText: null, meridiem: "pm" as const,
          nonAssertion: false,
          readings: [{ id: "r1", gloss: "went to bed at 10:30 but fell asleep at midnight", anchor }],
          assumptions: [{ kind: "time_frame" as const, detail: "Frame carried from earlier Q." }],
        }],
      };
      return {
        extraction: { earlier: extE, later: extL },
        extractionCheck: { earlier: extE, later: extL },
        alignment: {
          clusters: [{ label: "Sleep", members: ["E1", "L1"] }],
          relations: [{
            from: "E1", to: "L1", kind: "SAME", basis: "lexical", strength: "strict",
            gloss: "Same sleep-time question.",
            underReadings: [{ reading: "L1.r1", kind: "ORDER", gloss: "Bedtime <= sleep onset." }],
          }],
        },
        smoke: null,
        recheck: null,
      };
    };

    const anchored = runEngine(a, b, makeLlm("I had trouble sleeping"), META);
    expect(anchored.issues[0].type).toBe("INFERENTIAL");
    expect(anchored.issues[0].score).toBe(27); // 0.6 * 1.0 * 0.5 * 0.9 * 100 = 27

    const unanchored = runEngine(a, b, makeLlm("fabricated anchor not in transcript"), META);
    expect(unanchored.issues[0].type).toBe("DIRECT");
    expect(unanchored.issues[0].score).toBe(45); // 1.0 * 1.0 * 0.5 * 0.9 * 100 = 45
  });

  it("drops hallucinated quotes into Review and never creates a finding", () => {
    const a = "Deposition of X — March 1, 2023\nQ: Color?\nA: Blue.";
    const b = "Deposition of X — September 1, 2023\nQ: Color?\nA: Red.";
    const llm: LlmOutputs = {
      extraction: {
        earlier: {
          claims: [{
            id: "c1", turn: 1, quote: "It was definitely green.", proposition: "Green",
            qud: "Color?", answerType: "polar", answer: "yes", valueText: null, unit: null,
            whenText: null, windowText: null, meridiem: null, nonAssertion: false, readings: [], assumptions: [],
          }],
        },
        later: { claims: [] },
      },
      extractionCheck: null,
      alignment: { clusters: [], relations: [] },
      smoke: null,
      recheck: null,
    };
    const res = runEngine(a, b, llm, META);
    expect(res.issues).toHaveLength(0);
    expect(res.review.some((r) => r.kind === "UNVERIFIED_QUOTE")).toBe(true);
  });
});

describe("fail-safe invariants (property-based)", () => {
  it("is deterministic, invariant to input order, monotonic, and satisfies DIRECT & score invariants", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<"lexical" | "world">("lexical", "world"),
        fc.constantFrom<"strict" | "default">("strict", "default"),
        fc.boolean(),
        (basis, strength, addUnrelated) => {
          const t1 = "Deposition of W — March 1, 2023\nQ: Home?\nA: I was home.\nQ: Car?\nA: Grey Civic.";
          const t2 = "Deposition of W — September 1, 2023\nQ: Home?\nA: I went out.";
          const extE = {
            claims: [
              {
                id: "c1", turn: 1, quote: "I was home.", proposition: "Home",
                qud: "Home?", answerType: "polar" as const, answer: "yes" as const,
                valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
                nonAssertion: false, readings: [], assumptions: [],
              },
              ...(addUnrelated
                ? [{
                    id: "c2", turn: 2, quote: "Grey Civic.", proposition: "Owned Civic",
                    qud: "Car?", answerType: "polar" as const, answer: "yes" as const,
                    valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
                    nonAssertion: false, readings: [], assumptions: [],
                  }]
                : []),
            ],
          };
          const extL = {
            claims: [{
              id: "c1", turn: 1, quote: "I went out.", proposition: "Went out",
              qud: "Out?", answerType: "polar" as const, answer: "yes" as const,
              valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
              nonAssertion: false, readings: [], assumptions: [],
            }],
          };
          const llm: LlmOutputs = {
            extraction: { earlier: extE, later: extL },
            extractionCheck: { earlier: extE, later: extL },
            alignment: {
              clusters: [
                { label: "Home", members: ["E1", "L1"] },
                ...(addUnrelated ? [{ label: "Car", members: ["E2"] }] : []),
              ],
              relations: [{ from: "E1", to: "L1", kind: "EXCLUDES", basis, strength, gloss: "Cannot be both.", underReadings: [] }],
            },
            smoke: null,
            recheck: null,
          };

          const r1 = runEngine(t1, t2, llm, META);
          const r2 = runEngine(t1, t2, llm, META);
          const rSwapped = runEngine(t2, t1, llm, META);

          // Determinism & order invariance
          expect(r1.issues).toEqual(r2.issues);
          expect(r1.issues).toEqual(rSwapped.issues);

          // Monotonicity: issue is always present whether unrelated claim is added or not
          expect(r1.issues).toHaveLength(1);

          // DIRECT invariant & score bounds
          for (const issue of r1.issues) {
            for (const f of issue.findings) {
              expect(f.score!.value).toBeGreaterThanOrEqual(1);
              expect(f.score!.value).toBeLessThanOrEqual(100);
              const expected = Math.max(1, Math.min(100, Math.round(f.score!.D * f.score!.C * f.score!.R * f.score!.G * 100)));
              expect(f.score!.value).toBe(expected);
              if (f.type === "DIRECT") {
                expect(f.relation.basis).toBe("lexical");
                expect(f.reconciliation).toBeNull();
              }
            }
          }
        },
      ),
    );
  });
});
