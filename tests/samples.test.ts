import { describe, expect, it } from "vitest";
import { SAMPLE_CASES } from "../src/data/samples";
import { runEngine } from "../src/lib/engine";

const META = {
  mode: "replay" as const,
  replayNote: "suite check",
  providers: ["replay"],
  llmCalls: 0,
  durationMs: 1,
  warnings: [],
};

describe("all 6 curated sample cases (verbatim integrity & 3-bucket coverage)", () => {
  it("contains 6 unique curated cases starting with Marcus Webb", () => {
    expect(SAMPLE_CASES).toHaveLength(6);
    expect(SAMPLE_CASES[0].id).toBe("webb");
    expect(new Set(SAMPLE_CASES.map((c) => c.id)).size).toBe(6);
  });

  for (const sc of SAMPLE_CASES) {
    it(`${sc.title}: verbatim quotes verified, all 3 buckets exercised, exact D×C×R×G math`, () => {
      const res = runEngine(sc.earlier, sc.later, sc.outputs, META);
      expect(res.review.filter((r) => r.kind === "UNVERIFIED_QUOTE")).toEqual([]);
      expect(res.counts.direct).toBeGreaterThanOrEqual(1);
      expect(res.counts.inferential).toBeGreaterThanOrEqual(1);
      expect(res.counts.dismissed).toBeGreaterThanOrEqual(1);

      for (const issue of res.issues) {
        expect(issue.score).toBeGreaterThanOrEqual(1);
        expect(issue.score).toBeLessThanOrEqual(100);
        for (const f of issue.findings) {
          const s = f.score!;
          expect(s.value).toBe(Math.max(1, Math.min(100, Math.round(s.D * s.C * s.R * s.G * 100))));
        }
      }
    });
  }
});
