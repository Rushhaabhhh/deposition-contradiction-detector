import fs from "node:fs";
import path from "node:path";
import { SAMPLE_CASES } from "../src/data/samples";
import { parseTranscript, runEngine } from "../src/lib/engine";
import { analyzeTranscripts } from "../src/lib/llm/pipeline";
import { getConfiguredProviders } from "../src/lib/llm/providers";
import { stripForbiddenScoreKeys } from "../src/lib/schema";

interface BlindCase {
  id: string;
  title: string;
  control: boolean;
  earlier: string;
  later: string;
  expected: { type: "DIRECT" | "INFERENTIAL" | "FALSE_POSITIVE"; t1Turn: number; t2Turn: number; why: string }[];
}

interface BlindSuite {
  version: string;
  description: string;
  cases: BlindCase[];
}

function loadEnv(file: string) {
  const full = path.resolve(process.cwd(), file);
  if (!fs.existsSync(full)) return;
  for (const line of fs.readFileSync(full, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

loadEnv(".env.local");
loadEnv(".env");

const suite: BlindSuite = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "benchmarks/blind-suite.json"), "utf8"),
);
const liveMode = process.argv.includes("--live");

async function run() {
  let failed = 0;
  const assert = (ok: boolean, msg: string) => {
    console.log(`  ${ok ? "OK" : "FAIL"}  ${msg}`);
    if (!ok) failed++;
  };

  console.log("=== Deposition Contradiction Detector — Benchmark Runner ===\n");

  console.log(`1. Sample Suite Integrity & Score-Firewall Invariance (${SAMPLE_CASES.length} cases)`);
  for (const sc of SAMPLE_CASES) {
    const base = runEngine(sc.earlier, sc.later, sc.outputs, {
      mode: "replay",
      replayNote: null,
      providers: ["benchmark"],
      llmCalls: 0,
      durationMs: 1,
      warnings: [],
    });
    const polluted = stripForbiddenScoreKeys(
      JSON.parse(JSON.stringify({ ...sc.outputs, confidence: 99, severity: "HIGH", score: 1 })),
    ) as typeof sc.outputs;
    const clean = runEngine(sc.earlier, sc.later, polluted, {
      mode: "replay",
      replayNote: null,
      providers: ["benchmark"],
      llmCalls: 0,
      durationMs: 1,
      warnings: [],
    });
    const identical =
      JSON.stringify(base.issues.map((i) => i.score)) === JSON.stringify(clean.issues.map((i) => i.score));
    const grounded = base.review.every((r) => r.kind !== "UNVERIFIED_QUOTE");
    assert(
      identical && grounded && base.counts.direct >= 1 && base.counts.inferential >= 1 && base.counts.dismissed >= 1,
      `${sc.id} -> ${base.counts.direct}D / ${base.counts.inferential}I / ${base.counts.dismissed}FP (firewall invariant)`,
    );
  }

  console.log(`\n2. Blind Suite (${suite.cases.length} unseen cases in benchmarks/blind-suite.json)`);
  if (!liveMode) {
    for (const c of suite.cases) {
      const t1 = parseTranscript(c.earlier, "earlier", "Dep 1");
      const t2 = parseTranscript(c.later, "later", "Dep 2");
      const ok = c.expected.every((e) => e.t1Turn <= t1.turns.length && e.t2Turn <= t2.turns.length);
      assert(ok, `${c.id} (${t1.turns.length}+${t2.turns.length} turns, ${c.expected.length} labels)`);
    }
    console.log("\nRun `npm run benchmark -- --live` with an API key set to measure live blind Precision & Recall.");
    if (failed) process.exit(1);
    return;
  }

  const providers = getConfiguredProviders();
  if (!providers.length) {
    console.error("Set ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, or OPENROUTER_API_KEY to run --live.");
    process.exit(1);
  }

  let tp = 0, totalReal = 0, totalReported = 0, fpTotal = 0, fpKeptOut = 0, controlAlarms = 0, typeHit = 0, typeDenom = 0;
  const rows: string[] = [];

  for (const c of suite.cases) {
    const res = await analyzeTranscripts(c.earlier, c.later, { preferLive: true });
    const active = res.issues.flatMap((i) =>
      i.findings.map((f) => ({
        type: f.type!,
        t1Turn: res.claims[f.earlier]?.turn ?? -1,
        t2Turn: res.claims[f.later]?.turn ?? -1,
      })),
    );
    if (c.control) controlAlarms += active.length;

    const matched = new Set<number>();
    for (const exp of c.expected) {
      const idx = active.findIndex((a) => a.t1Turn === exp.t1Turn && a.t2Turn === exp.t2Turn);
      if (exp.type === "FALSE_POSITIVE") {
        fpTotal++;
        if (idx === -1) fpKeptOut++;
      } else {
        totalReal++;
        if (idx >= 0) {
          tp++;
          matched.add(idx);
          typeDenom++;
          if (active[idx].type === exp.type) typeHit++;
        }
      }
    }
    totalReported += active.length;
    rows.push(
      `| ${c.title} | ${res.meta.llmCalls} | ${(res.meta.durationMs / 1000).toFixed(1)}s | ${res.counts.direct}D / ${res.counts.inferential}I / ${res.counts.dismissed}FP |`,
    );
    console.log(`  ${c.id}: ${res.meta.llmCalls} calls (${(res.meta.durationMs / 1000).toFixed(1)}s) -> ${res.counts.direct}D / ${res.counts.inferential}I / ${res.counts.dismissed}FP`);
  }

  const recall = totalReal ? Math.round((tp / totalReal) * 100) : 100;
  const precision = totalReported ? Math.round((tp / totalReported) * 100) : 100;
  const fpSuppression = fpTotal ? Math.round((fpKeptOut / fpTotal) * 100) : 100;
  const typeMatch = typeDenom ? Math.round((typeHit / typeDenom) * 100) : 100;

  const report = [
    "# Blind Benchmark Report",
    "",
    `- **Provider:** ${providers[0].label}`,
    `- **False Positives Suppressed:** ${fpSuppression}% (${fpKeptOut}/${fpTotal})`,
    `- **Consistent-Witness Control Alarms:** ${controlAlarms}`,
    `- **Precision:** ${precision}% (${tp}/${totalReported})`,
    `- **Recall:** ${recall}% (${tp}/${totalReal})`,
    `- **Exact Direct/Inferential Match:** ${typeMatch}% (${typeHit}/${typeDenom})`,
    "",
    "| Case | Calls | Time | Output |",
    "|---|---:|---:|---|",
    ...rows,
    "",
  ].join("\n");

  fs.writeFileSync(path.resolve(process.cwd(), "benchmarks/latest-report.md"), report);
  console.log(`\nSaved benchmarks/latest-report.md (Precision ${precision}%, Recall ${recall}%, FP Suppressed ${fpSuppression}%, Control Alarms ${controlAlarms})`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
