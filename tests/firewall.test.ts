import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLE_CASES } from "../src/data/samples";
import { runEngine } from "../src/lib/engine";
import { ExtractionSchema, stripForbiddenScoreKeys } from "../src/lib/schema";

describe("Hard-Rule Firewall: zero LLM imports in engine & zero score pass-through", () => {
  it("enforces zero LLM/network imports across every file in src/lib/engine/", () => {
    const engineDir = path.resolve(import.meta.dirname, "../src/lib/engine");
    const files = fs.readdirSync(engineDir).filter((f) => f.endsWith(".ts"));
    expect(files).toHaveLength(5);

    const forbidden = [
      /from\s+["'][^"']*\/llm\b/,
      /from\s+["']@anthropic-ai/,
      /from\s+["']openai/,
      /from\s+["']@google/,
      /\bfetch\s*\(/,
    ];

    for (const file of files) {
      const src = fs.readFileSync(path.join(engineDir, file), "utf8");
      for (const re of forbidden) {
        expect(src, `${file} violated engine firewall: ${re}`).not.toMatch(re);
      }
    }
  });

  it("recursively strips hallucinated confidence/severity/score keys before Zod validation", () => {
    const polluted = {
      confidence: 0.99,
      severity: "CRITICAL",
      claims: [
        {
          id: "c1",
          turn: 1,
          quote: "I was at home all evening.",
          proposition: "At home all evening",
          qud: "Was the witness at home all evening?",
          answerType: "polar",
          answer: "yes",
          valueText: null,
          unit: null,
          whenText: null,
          windowText: "all evening",
          meridiem: null,
          nonAssertion: false,
          readings: [],
          assumptions: [],
          confidenceScore: 98,
          likelihood: 0.95,
          severityRating: "HIGH",
          probability: 0.99,
        },
      ],
    };

    const stripped: string[] = [];
    const clean = stripForbiddenScoreKeys(polluted, stripped);
    expect(stripped).toEqual(
      expect.arrayContaining([
        "confidence",
        "severity",
        "claims[0].confidenceScore",
        "claims[0].likelihood",
        "claims[0].severityRating",
        "claims[0].probability",
      ]),
    );
    const parsed = ExtractionSchema.safeParse(clean);
    expect(parsed.success).toBe(true);
    expect(JSON.stringify(parsed.data)).not.toMatch(/confidence|severity|probability|likelihood/i);
  });

  it("produces deterministic scores invariant to injected score keys & emits suggested cross-exam questions", () => {
    const webb = SAMPLE_CASES[0];
    const cleanOutputs = stripForbiddenScoreKeys(
      JSON.parse(JSON.stringify({ ...webb.outputs, confidence: 1, severity: "LOW" })),
    ) as typeof webb.outputs;

    const r1 = runEngine(webb.earlier, webb.later, webb.outputs, {
      mode: "replay",
      replayNote: null,
      providers: ["test"],
      llmCalls: 0,
      durationMs: 1,
      warnings: [],
    });
    const r2 = runEngine(webb.earlier, webb.later, cleanOutputs, {
      mode: "replay",
      replayNote: null,
      providers: ["test"],
      llmCalls: 0,
      durationMs: 1,
      warnings: [],
    });

    expect(r1.issues.map((i) => i.score)).toEqual(r2.issues.map((i) => i.score));
    for (const issue of r1.issues) {
      expect(issue.findings[0].crossExamQuestion).toBeTruthy();
      expect(issue.findings[0].crossExamQuestion).toContain("Q");
    }
  });
});
