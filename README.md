# Deposition Contradiction Detector

A litigation-grade deposition contradiction detector that compares two sworn transcripts from the same witness, separates **Direct**, **Inferential**, and **False Positive** contradictions, keeps false positives out of counsel's primary workflow (while keeping them auditable), and computes **100% deterministic, auditable confidence scores**, with zero LLM score, severity, or probability pass-through.

> **Docs:** [docs/approach.md](docs/approach.md) (QUD + Natural Logic foundations) · [docs/journal.md](docs/journal.md) (engineering evolution) · [benchmarks/latest-report.md](benchmarks/latest-report.md) (blind live benchmark report)

---

## [▶ Watch the Walkthrough Video on YouTube](https://www.youtube.com/watch?v=dNBv4yDhYBU)

*(Local copy also bundled in [docs/walkthrough.mp4](docs/walkthrough.mp4).)*

---

## One-Command Start & How to Use

```bash
./run.sh
```

Works from any directory, first try: checks for Node.js (`>= 20.9`) and `npm` (installing Node 22 LTS automatically in user-space if missing), installs dependencies (`npm ci`), rebuilds `.next` only when `src/` changed, picks a free port starting at `3000`, and starts Next.js.

### `npm` Commands 
```bash
npm run start               # auto-installs deps if missing, builds if needed, picks a free port, and starts
npm run dev                 # hot-reload development server
npm run check               # typecheck + 29 unit/firewall tests + offline benchmark + production build
npm test                    # run Vitest suite offline
npm run benchmark           # verify sample suite integrity + zero-circularity + blind suite schema
npm run benchmark -- --live # run 6-case blind live benchmark using your configured API key
```


### Using the Workspace
1. **Instant Offline Sample Mode:** Open the printed URL (default `http://localhost:3000`), or visit the live Vercel deployment with zero environment variables configured. All **6 curated cases** ([src/data/samples.json](src/data/samples.json)) run immediately through the live deterministic engine: **Marcus Webb** (assignment benchmark), **Elena Torres** (tolerance demo), **Dr. Aris Thorne** (med-mal, court-reporter citations), **Victor Halvorsen** (insider trading), **Priya Nair** (trade secret), and **Officer Ray Castellano** (civil rights).
2. **Inspect & Verify Findings:** Click any quote card to jump to and highlight both verbatim passages in the source depositions on the left. Open **Score breakdown** to audit `D × C × R × G` and the exact flip point, **Cross-exam** for a grounded impeachment question, or **Verify logic** to correct a reading and recompute in `<2ms` in browser.
3. **Run Custom Transcripts Live:** Click **Edit / Upload** to paste or upload `.txt` transcripts, then click **API Key** in the top bar to paste a session-only key (held strictly in browser memory, never written to disk or `localStorage`, and isolated per session key in serverless memory), or set `ANTHROPIC_API_KEY` (default priority), `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY` in `.env.local`.
4. **Export:** Pin priority findings and use **Export & Tools** to copy a Markdown report, download `.md`, or print/save to PDF with SHA-256 transcript fingerprints.

---

## Architecture: LLM as Reader, Code as Judge

![Deposition Contradiction Detector Architecture](docs/architecture.svg)

### Fast, Cheap & Abort-Safe Pipeline
- **3 calls (2 round-trips) by default** on cold transcripts (2 parallel blind extractions → 1 answer-blind alignment), or **2 calls** when editing Deposition II (Deposition I loads from the per-transcript cache).
- **Long transcripts (>6,000 words / >18 turns)** automatically chunk into overlapping windows with bounded concurrency so recall does not drop on 200-page records.
- When a **second distinct provider key** is configured (or thorough mode is enabled), the pipeline automatically runs a decorrelated second extraction pass + recall cross-check.
- **Cancel stops paid requests:** Clicking **Cancel** propagates `AbortSignal` all the way to the upstream provider `fetch()`, and automatic `429/529` exponential backoff handles rate limits cleanly.

### How the Three Types & Deterministic Scores Work (`D × C × R × G`)
**Hard-Rule Firewall:** `src/lib/engine/` has zero LLM or network imports (enforced by [tests/firewall.test.ts](tests/firewall.test.ts)), and `stripForbiddenScoreKeys()` recursively strips any `confidence`/`score`/`severity`/`probability` keys from raw LLM output before Zod validation.

- **DIRECT:** Conflict follows from word meaning (`lexical`) alone under default reading + pragmatic halos, with no record-anchored innocent reading.
- **INFERENTIAL:** Conflict requires a `world` premise or faces a record-anchored innocent reading (displayed as *"Likely witness explanation"*).
- **FALSE POSITIVE:** Compatible under default reading or pragmatic halos; routed out of the main view into the auditable **False Positives** tab with explicit reason codes (`TOLERANCE`, `SCOPE`, `COMPATIBLE`, `DIFFERENT_TIME`, `DIFFERENT_QUESTION`, `CONSISTENT`).

Every penalty in `D × C × R × G` uses **two doubt sizes** (`×0.9` small doubt, `×0.6` real doubt) plus **one linguistic tolerance rule** (`halo = ½ granularity`, Lasersohn 1999 / Krifka 2007):

| Factor | Meaning | Values |
|---|---|---|
| **D** (Derivation) | Unstated steps required | Lexical `1.0` · Strict world premise `×0.9` · Default world premise `×0.6` · Record-anchored reconciliation `×0.6` |
| **C** (Commitment) | Weaker shield across the pair | Asserted `1.0` · Plausibility shield (`"I think"`) `×0.9` · Possibility shield (`"might"`) `×0.6` |
| **R** (Residual) | Unexplained share of time/quantity gap | `1 − (halo₁ + halo₂) / gap` (`≤ 0` → `TOLERANCE` FP); `1.0` for polar claims |
| **G** (Grounding) | Alignment guesses / single-pass | `×0.9` per unstated time-frame or referent guess |

---

## Blind Live Benchmark

Tested blind on **6 unseen cases** in [benchmarks/blind-suite.json](benchmarks/blind-suite.json) (criminal alibi, commercial wire fraud, ER triage delay, OSHA safety guard, lidar recall, and a **consistent-witness control** with 0 real contradictions) using `gemini-2.5-flash` in fast 2-round-trip mode (~3 calls / 3-11s per cold case):

| Metric | Blind Held-Out Result (`gemini-2.5-flash`) |
|---|---|
| Look-alike false positives kept out of brief | **100% (7 / 7)** |
| Consistent-witness control false alarms | **0** (`0D / 0I / 2FP`) |
| Reported findings that are real (**Precision**) | **89% (8 / 9)** |
| Real contradictions found (**Recall**) | **80% (8 / 10)** |
| Direct vs. Inferential exact type match | **63% (5 / 8)** |

> **Honest note on misses:** On the blind run, 2 missed contradictions (`04-triage-delay`, `06-sensor-recall`) came from single-pass extraction variability on `gemini-2.5-flash`, and 3 `DIRECT` vs. `INFERENTIAL` disagreements were 1-step boundary calls (e.g., classifying `"stayed at loading dock all night"` vs. `"drove van to 5th St"` as a `world` premise instead of `lexical`). Every single look-alike tolerance (`9:00` vs `9:07`, `25` vs `24`, `60 mph` vs `62 mph`) was suppressed cleanly with zero control false alarms.

---

## Lean Repository Layout

```text
├── benchmarks/
│   ├── blind-suite.json    # 6 unseen blind cases (incl. consistent-witness control)
│   └── latest-report.md    # Latest live blind benchmark report
├── docs/
│   ├── walkthrough.mp4     # 6-minute 1080p demo & architecture walkthrough (voice + subtitles)
│   ├── architecture.svg    # Animated architecture flow diagram
│   ├── approach.md         # Formal QUD + Natural Logic design
│   └── journal.md          # Engineering evolution & courtroom/scale tradeoffs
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
- **True 50/50 Full-Viewport Split:** Full-height source transcripts on the left with `page:line` citations, objection stripping, and click-to-highlight pulse beside independently scrollable findings on the right.
- **Plain-English Verify Logic (`<2ms` Recompute):** Inspect how each deposition was read, flip a misread `Yes`/`No` answer, or switch between *"Word meaning alone"* and *"Requires a real-world assumption"* in browser. Every attorney edit logs into the exported report and resets in one click.
- **Trial Prep Controls:** Deterministic **Suggested Cross-Examination Questions**, **Pin / Hide counsel triage**, **Stale-Transcript warning**, **tab-scoped reload persistence (`sessionStorage`)**, live SSE stage progress with **Cancel**, and Markdown/PDF report export with SHA-256 provenance.