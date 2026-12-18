import { describe, expect, it } from "vitest";
import {
  checkTemporalNetwork,
  parseTimeInterval,
  parseTranscript,
  recomputeResult,
  runEngine,
} from "../src/lib/engine";
import type { Claim } from "../src/lib/engine/types";
import { buildImpeachmentMemo } from "../src/lib/exportMemo";
import type { LlmOutputs } from "../src/lib/schema";

const META = {
  mode: "replay" as const,
  replayNote: "upgrade test",
  providers: ["test"],
  llmCalls: 0,
  durationMs: 1,
  promptVersion: "v1.2",
  transcriptHashes: { earlier: "aaaa1111bbbb2222", later: "cccc3333dddd4444" },
  warnings: [],
};

describe("court-reporter parser (page:line & objections)", () => {
  it("extracts page:line citations and strips counsel objections from witness answers", () => {
    const raw = `Deposition of Jane Doe — May 2, 2024
Page 14
10  BY MR. CARTER:
11  Q: Did you sign the contract on Tuesday?
12  MR. SMITH: Objection, form. Calls for speculation.
13  A: Yes, I signed it before lunch.
14  THE COURT: Noted.`;

    const parsed = parseTranscript(raw, "earlier", "Dep 1");
    expect(parsed.turns).toHaveLength(1);
    expect(parsed.turns[0].citation).toBe("p. 14:11");
    expect(parsed.turns[0].question).toBe("Did you sign the contract on Tuesday?");
    expect(parsed.turns[0].answer).toBe("Yes, I signed it before lunch.");
    expect(parsed.turns[0].objections).toEqual([
      "MR. SMITH: Objection, form. Calls for speculation.",
      "THE COURT: Noted.",
    ]);
  });
});

describe("Simple Temporal Network (STN) multi-hop cycle detection", () => {
  const makeTimeClaim = (id: string, text: string): Claim => ({
    id,
    side: "earlier",
    turn: 1,
    quote: text,
    span: { start: 0, end: text.length },
    proposition: text,
    qud: text,
    answerType: "time",
    answer: null,
    value: parseTimeInterval(text, "pm"),
    when: null,
    window: null,
    hedges: [],
    commitment: 1.0,
    commitmentCue: null,
    nonAssertion: false,
    readings: [],
    assumptions: [],
    stability: "stable",
    stabilityNote: null,
  });

  it("detects a 3-statement temporal impossibility (left 8:05 + 45m drive + arrived 8:15)", () => {
    const claims: Record<string, Claim> = {
      E1: makeTimeClaim("E1", "8:05 pm"), // 1205 +/- 2.5
      L1: makeTimeClaim("L1", "8:15 pm"), // 1215 +/- 2.5
    };
    // Drive requires >= 45 min, max span with halos is (1217.5 - 1202.5) = 15 min -> 30 min deficit!
    const cycles = checkTemporalNetwork(claims, [], [
      { fromId: "E1", toId: "L1", minMinutes: 45, label: "45 min drive" },
    ]);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].deficitMinutes).toBeGreaterThanOrEqual(25);
    expect(cycles[0].claimIds).toContain("E1");
    expect(cycles[0].claimIds).toContain("L1");
  });

  it("returns no cycles when the timeline is jointly consistent", () => {
    const claims: Record<string, Claim> = {
      E1: makeTimeClaim("E1", "8:00 pm"),
      L1: makeTimeClaim("L1", "9:00 pm"),
    };
    const cycles = checkTemporalNetwork(claims, [], [
      { fromId: "E1", toId: "L1", minMinutes: 45, label: "45 min drive" },
    ]);
    expect(cycles).toHaveLength(0);
  });
});

describe("Smoke-vs-Scope guard & instant client recomputation", () => {
  it("escalates an inverted ENTAILS arrow to VERIFY_DIRECTION and resolves to DIRECT on flip", () => {
    const t1 = "Deposition of X — April 1, 2024\nQ: Using phone?\nA: No.";
    const t2 = "Deposition of X — October 1, 2024\nQ: Doing what?\nA: I was typing on my phone.";

    const extE = {
      claims: [{
        id: "c1", turn: 1, quote: "No.", proposition: "Not using phone",
        qud: "Was the witness using their phone?", answerType: "polar" as const, answer: "no" as const,
        valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
        nonAssertion: false, readings: [], assumptions: [],
      }],
    };
    const extL = {
      claims: [{
        id: "c1", turn: 1, quote: "I was typing on my phone.", proposition: "Typing on phone",
        qud: "Was the witness typing on their phone?", answerType: "polar" as const, answer: "yes" as const,
        valueText: null, unit: null, whenText: null, windowText: null, meridiem: null,
        nonAssertion: false, readings: [], assumptions: [],
      }],
    };

    // Intentionally inverted arrow: E1 -> L1 instead of L1 -> E1
    const llm: LlmOutputs = {
      extraction: { earlier: extE, later: extL },
      extractionCheck: { earlier: extE, later: extL },
      alignment: {
        clusters: [{ label: "Phone use", members: ["E1", "L1"] }],
        relations: [{
          from: "E1", to: "L1", kind: "ENTAILS", basis: "lexical", strength: "strict",
          gloss: "Typing on a phone entails using the phone.", underReadings: [],
        }],
      },
      smoke: {
        flags: [{ earlierTurn: 1, laterTurn: 1, summary: "Denied using phone vs admitted typing on phone" }],
      },
      recheck: null,
    };

    const res = runEngine(t1, t2, llm, META);
    expect(res.counts.review).toBe(1);
    expect(res.review[0].kind).toBe("VERIFY_DIRECTION");
    expect(res.review[0].relationPair).toEqual({ earlierId: "E1", laterId: "L1" });

    // Flip arrow via instant recomputeResult
    const flipped = recomputeResult(res, res.claims, {
      ...res.alignment!,
      relations: res.alignment!.relations.map((r) => ({ ...r, from: r.to, to: r.from })),
    });
    expect(flipped.counts.review).toBe(0);
    expect(flipped.counts.direct).toBe(1);
    expect(flipped.issues[0].score).toBe(100);

    // Provenance memo includes hashes & overrides
    const memo = buildImpeachmentMemo(flipped, ["Flipped ENTAILS arrow between E1 and L1"]);
    expect(memo).toContain("Attorney Logic Overrides");
    expect(memo).toContain("aaaa1111bbbb2222");
    expect(memo).toContain("v1.2.0");
  });
});
