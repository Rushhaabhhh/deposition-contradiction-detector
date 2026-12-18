import { describe, expect, it } from "vitest";
import { SAMPLE_CASES } from "../src/data/samples";
import { runEngine } from "../src/lib/engine";

const META = {
  mode: "replay" as const,
  replayNote: "fixture test",
  providers: ["replay"],
  llmCalls: 0,
  durationMs: 1,
  warnings: [],
};

describe("reference replay fixtures", () => {
  it("produces the exact Section 5 & 6 results on Marcus Webb", () => {
    const webb = SAMPLE_CASES.find((c) => c.id === "webb")!;
    const res = runEngine(webb.earlier, webb.later, webb.outputs, META);

    expect(res.counts.direct).toBe(2);
    expect(res.counts.inferential).toBe(2);
    expect(res.counts.review).toBe(0);
    expect(res.issues).toHaveLength(4);

    const byLabel = Object.fromEntries(res.issues.map((i) => [i.label, i]));

    // 1. Evening of Nov 3: DIRECT 90, with Tom supporting finding (32) and MEMORY_RETREAT
    const evening = byLabel["Evening of November 3rd (whereabouts)"];
    expect(evening.type).toBe("DIRECT");
    expect(evening.score).toBe(90);
    expect(evening.findings).toHaveLength(2);
    expect(evening.findings[1].type).toBe("INFERENTIAL");
    expect(evening.findings[1].score?.value).toBe(32);
    expect(evening.annotations.some((a) => a.kind === "MEMORY_RETREAT")).toBe(true);

    // 2. Daniel Cho: DIRECT 90
    const cho = byLabel["Acquaintance with Daniel Cho"];
    expect(cho.type).toBe("DIRECT");
    expect(cho.score).toBe(90);

    // 3. Hargrove: INFERENTIAL 49 + SCOPE_DRIFT
    const hargrove = byLabel["Hargrove Street warehouse & area"];
    expect(hargrove.type).toBe("INFERENTIAL");
    expect(hargrove.score).toBe(49);
    expect(hargrove.annotations.some((a) => a.kind === "SCOPE_DRIFT")).toBe(true);

    // 4. Sleep: INFERENTIAL 27
    const sleep = byLabel["Sleep time on November 3rd"];
    expect(sleep.type).toBe("INFERENTIAL");
    expect(sleep.score).toBe(27);

    // Dismissed reasons include COMPATIBLE (pizza/groceries), SCOPE (warehouse/area), DIFFERENT_QUESTION (Civic)
    const reasons = res.dismissed.map((d) => d.reason);
    expect(reasons).toContain("COMPATIBLE");
    expect(reasons).toContain("SCOPE");
    expect(reasons).toContain("DIFFERENT_QUESTION");

    // Coverage panel includes Honda Civic as not revisited and Cho face-to-face as consistent
    expect(res.coverage.notRevisited.some((n) => n.label.includes("Civic"))).toBe(true);
    expect(res.coverage.consistent.length).toBeGreaterThanOrEqual(1);
    expect(res.coverage.drift.length).toBe(1);
  });

  it("dismisses 'around 8' vs '8:05' and '30 mph' vs '32 mph' on Elena Torres, flagging signal (DIRECT 90) and phone (INFERENTIAL 90)", () => {
    const torres = SAMPLE_CASES.find((c) => c.id === "torres")!;
    const res = runEngine(torres.earlier, torres.later, torres.outputs, META);

    expect(res.counts.direct).toBe(1);
    expect(res.counts.inferential).toBe(1);
    expect(res.counts.dismissed).toBe(2);
    expect(res.dismissed.every((d) => d.reason === "TOLERANCE")).toBe(true);

    const signal = res.issues.find((i) => i.label.includes("Traffic signal"))!;
    expect(signal.type).toBe("DIRECT");
    expect(signal.score).toBe(90); // 1.0 * 0.9 ("I think") * 1.0 * 1.0

    const phone = res.issues.find((i) => i.label.includes("Phone"))!;
    expect(phone.type).toBe("INFERENTIAL");
    expect(phone.score).toBe(90); // 0.9 (world strict) * 1.0 * 1.0 * 1.0
  });
});
