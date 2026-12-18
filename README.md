# Deposition Contradiction Detector

A production-ready legal deposition review workspace that compares two sworn transcripts from the same witness, separates **Direct**, **Inferential**, and **False Positive** contradictions, keeps false positives out of counsel's primary workflow (while keeping them auditable), and computes **100% deterministic, auditable confidence scores** — with zero LLM score, severity, or probability pass-through.

> **Docs:** See [docs/approach.md](docs/approach.md) for the formal QUD + Natural Logic foundations, [docs/journal.md](docs/journal.md) for the full engineering evolution, and [benchmarks/latest-report.md](benchmarks/latest-report.md) for the blind live benchmark report.

---

## One-Command Start

```bash
npm start
# or
./run.sh
```

Works from any directory: verifies dependencies, rebuilds `.next` only when source changed, automatically picks a free port starting at `3000`, and opens the app.

- **Zero-Key Sample Mode (Offline):** **6 curated cases** stored in a single data file ([src/data/samples.json](src/data/samples.json)) — **Marcus Webb** (assignment benchmark), **Elena Torres** (tolerance demo), **Dr. Aris Thorne** (med-mal, court-reporter citations), **Victor Halvorsen** (insider trading), **Priya Nair** (trade secret), and **Officer Ray Castellano** (civil rights) — run immediately offline through the live deterministic engine.
- **Live Analysis on Any Custom Transcript:** Click **API Key** in the top bar to paste a session-only key (held in browser memory only — never written to disk or `localStorage`), or copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`.

---

## Architecture: LLM as Reader, Code as Judge

```text
Transcripts ─▶ [1] Court-Reporter Parser (code: Q/A, page:line, objection stripping)
            ─▶ [2] Blind Parallel Extraction (LLM: 2 parallel calls; map-reduce chunking >6k words / >18 turns)
            ─▶ [3] Score Firewall + Verification Gate (code: strips score keys, verifies verbatim spans & halos)
            ─▶ [4] Answer-Blind Alignment (LLM: 1 call relating neutral QUDs — witness answers withheld)
            ─▶ [5] Deterministic Engine (code: Natural Logic set algebra, STN temporal check, D×C×R×G score)
            ─▶ [6] Lawyer UI (50/50 full-height split, inline logic overrides, cross-exam prompts, Pin/Dismiss)
```

### Fast, Cheap & Abort-Safe Pipeline
- **3 calls (2 round-trips) by default** on cold transcripts (2 parallel blind extractions → 1 answer-blind alignment), or **2 calls** when Editing Deposition II (Deposition I loads from the per-transcript cache).
- When a **second distinct provider key** is configured (or thorough mode is enabled), automatically runs a decorrelated second extraction pass + recall cross-check.
- **Cancel stops paid requests:** Clicking **Cancel** propagates `AbortSignal` all the way to the upstream provider `fetch()`, and automatic `429/529` exponential backoff handles rate limits cleanly.

### How the Three Types & Deterministic Scores Work (`D × C × R × G`)
**Hard-Rule Firewall:** `src/lib/engine/` has zero LLM or network imports (enforced by [tests/firewall.test.ts](tests/firewall.test.ts)), and `stripForbiddenScoreKeys()` recursively strips any `confidence`/`score`/`severity`/`probability` keys from raw LLM output before Zod validation.

- **DIRECT:** Conflict follows from word meaning (`lexical`) alone under default reading + pragmatic halos, with no record-anchored innocent reading.
- **INFERENTIAL:** Conflict requires a `world` premise or faces a record-anchored innocent reading (displayed as *"Likely witness explanation"*).
- **FALSE POSITIVE:** Compatible under default reading or pragmatic halos; routed out of the main view into the auditable **Filtered** tab with explicit reason codes (`TOLERANCE`, `SCOPE`, `COMPATIBLE`, `DIFFERENT_TIME`, `DIFFERENT_QUESTION`, `CONSISTENT`).

Every penalty in `D × C × R × G` is one of **two doubt sizes** (`×0.9` small doubt, `×0.6` real doubt) plus **one linguistic tolerance rule** (`halo = ½ granularity`, Lasersohn 1999 / Krifka 2007):

| Factor | Meaning | Values |
|---|---|---|
| **D** (Derivation) | Unstated steps required | Lexical `1.0` · Strict world premise `×0.9` · Default world premise `×0.6` · Record-anchored reconciliation `×0.6` |
| **C** (Commitment) | Weaker shield across the pair | Asserted `1.0` · Plausibility shield (`"I think"`) `×0.9` · Possibility shield (`"might"`) `×0.6` |
| **R** (Residual) | Unexplained share of time/quantity gap | `1 − (halo₁ + halo₂) / gap` (`≤ 0` → `TOLERANCE` FP); `1.0` for polar claims |
| **G** (Grounding) | Alignment guesses / single-pass | `×0.9` per unstated time-frame or referent guess |

---

## Blind Live Benchmark

Tested blind on **6 unseen cases** in [benchmarks/blind-suite.json](benchmarks/blind-suite.json) (criminal alibi, commercial wire fraud, ER triage delay, OSHA safety guard, lidar recall, and a **consistent-witness control** with 0 real contradictions) using `gemini-2.5-flash` in fast 2-round-trip mode (~3 calls / 4–10s per cold case):

| Metric | Blind Held-Out Result (`gemini-2.5-flash`) |
|---|---|
| Look-alike false positives kept out of brief | **100% (7 / 7)** |
| Consistent-witness control false alarms | **0** (`0D / 0I / 2FP`) |
| Reported findings that are real (**Precision**) | **89% (8 / 9)** |
| Real contradictions found (**Recall**) | **80% (8 / 10)** |
| Direct vs. Inferential exact type match | **63% (5 / 8)** |

> **Honest note on misses:** On the blind run, 2 missed contradictions (`04-triage-delay`, `06-sensor-recall`) came from single-pass extraction variability on `gemini-2.5-flash`, and 3 `DIRECT` vs. `INFERENTIAL` disagreements were 1-step boundary calls (e.g., classifying `"stayed at loading dock all night"` vs. `"drove van to 5th St"` as a `world` premise instead of `lexical`). Every single look-alike tolerance (`9:00` vs `9:07`, `25` vs `24`, `60 mph` vs `62 mph`) was suppressed cleanly with zero control false alarms.

Run benchmarks and checks yourself:
```bash
npm run check               # typecheck + 29 tests + offline benchmark + production build
npm run benchmark           # offline sample integrity + zero-circularity + blind suite validation
npm run benchmark -- --live # live blind benchmark using your configured API key
```

## Lean Repository Layout

```text
├── benchmarks/
│   ├── blind-suite.json    # 6 unseen blind cases (incl. consistent-witness control)
│   └── latest-report.md    # Latest live blind benchmark report
├── docs/                   # approach.md & journal.md
├── scripts/
│   ├── start.mjs           # One-command launcher (auto-install, build, free port)
│   └── benchmark.ts        # Offline & live benchmark runner
├── src/
│   ├── app/                # Next.js App Router pages & /api/analyze, /api/status
│   ├── components/         # 50/50 split Workbench, TranscriptPane, IssueCard, ApiKeyDialog
│   ├── data/
│   │   ├── samples.json    # All 6 curated sample cases in one JSON file
│   │   └── samples.ts      # Typed loader & replay matcher
│   └── lib/
│       ├── engine/         # 5 pure deterministic modules: types, text, verify, judge, index
│       ├── llm/            # Multi-provider client, prompts, cache, fast 2-round-trip pipeline
│       ├── exportMemo.ts   # Markdown/PDF report + SHA-256 provenance
│       └── schema.ts       # Zod schemas + recursive score-key firewall
└── tests/                  # engine, samples, firewall, upgrades, webb
```

---

## Lawyer-Ready UX Highlights
- **True 50/50 Full-Viewport Split:** Full-height source transcripts on the left with `page:line` citations, objection stripping, and smooth click-to-highlight pulse beside independently scrollable findings on the right.
- **Inline Editable Logic (`<2ms` Recompute):** Inspect extracted QUDs, flip `yes`/`no` polarity, toggle `lexical` ↔ `world` basis, or flip `ENTAILS` arrows in browser with an auditable attorney-override log.
- **Trial Prep Controls:** Deterministic **Suggested Cross-Examination Questions**, **Pin / Hide counsel triage**, **Stale-Transcript warning**, **tab-scoped reload persistence (`sessionStorage`)**, live SSE stage progress with **Cancel**, and Markdown/PDF report export with SHA-256 provenance.

---

> *Decision support only — not legal advice. Verify all citations against the certified court reporter transcript before use in court.*
