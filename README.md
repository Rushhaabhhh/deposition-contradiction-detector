# Deposition Contradiction Detector

A production-ready legal impeachment workbench that compares two depositions from the same witness, separates **Direct** contradictions from **Inferential** contradictions, keeps **False Positives** out of the lawyer's primary workflow (while keeping them auditable), and computes every confidence score **deterministically in code** — never passed through from an LLM.

> **Docs:** See [docs/approach.md](docs/approach.md) for the formal architecture and linguistic foundations, and [docs/journal.md](docs/journal.md) for the complete engineering evolution from broken prototype to courtroom-ready v1.1.0.

---

## One-Command Start

```bash
npm start
```

`npm start` installs dependencies if needed, builds the Next.js production bundle if needed, and serves the app at **http://localhost:3000**.

- **Zero-key Reference Replay:** Two bundled cases (**Marcus Webb — Warehouse Alibi** and **Elena Torres — Oak Ave Collision**) run immediately offline; recorded extractions are evaluated live by the deterministic engine.
- **Live Analysis on Any Custom Transcript:** Copy `.env.example` to `.env.local` and set at least one key (`ANTHROPIC_API_KEY` default, or `OPENAI_API_KEY` / `GEMINI_API_KEY`). Configuring a second provider automatically enables decorrelated dual-pass extraction and cross-checking.

```bash
cp .env.example .env.local
```

---

## Architecture: LLM as Reader, Code as Judge

```text
Transcripts ─▶ [1] Court-Reporter Parser (code: Q/A, page:line, objection stripping)
            ─▶ [2] Blind Dual-Pass Extraction (LLM: polar/time/quantity QUDs, auto-chunked >12 turns)
            ─▶ [3] Verification Gate (code: verbatim spans, halos, approximators vs shields, stability)
            ─▶ [4] Answer-Blind Alignment (LLM: QUD clustering + 6 Natural Logic relations, answers hidden)
            ─▶ [5] Deterministic Engine (code: set algebra, STN temporal check, D×C×R×G score, grouping)
            ─▶ [6] Smoke-Detector Cross-Check (LLM recall net + Smoke-vs-Scope entailment guard)
            ─▶ [7] Lawyer UI (annotated reader, inline logic overrides, SSE progress, SHA-256 memo export)
```

### How the Three Types Are Decided (Pure Code)
- **DIRECT:** Conflict follows from word meaning (`lexical`) alone under default reading + pragmatic halos, with no record-anchored innocent reading.
- **INFERENTIAL:** Conflict requires a `world`-knowledge premise or faces a record-anchored innocent reading (displayed as *"Likely explanation from witness"*).
- **FALSE POSITIVE:** Compatible under default reading or pragmatic halos; routed out of the main feed into the auditable **Dismissed** tab with an explicit reason code (`TOLERANCE`, `SCOPE`, `COMPATIBLE`, `DIFFERENT_TIME`, `DIFFERENT_QUESTION`, `CONSISTENT`).

### Deterministic Confidence Score (`D × C × R × G`)
No number from an LLM ever enters the score. Every penalty is one of two sizes (`×0.9` small doubt, `×0.6` real doubt) plus one linguistic tolerance rule (`halo = ½ granularity`, Lasersohn 1999 / Krifka 2007):

| Factor | Meaning | Values |
|---|---|---|
| **D** (Derivation) | Unstated steps required | Lexical `1.0` · Strict world premise `×0.9` · Default world premise `×0.6` · Record-anchored reconciliation `×0.6` |
| **C** (Commitment) | Weaker shield across the pair | Asserted `1.0` · Plausibility shield (`"I think"`) `×0.9` · Possibility shield (`"might"`) `×0.6` |
| **R** (Residual) | Unexplained share of time/quantity gap | `1 − (halo₁ + halo₂) / gap` (`≤ 0` → `DISMISSED (TOLERANCE)`); `1.0` for polar claims |
| **G** (Grounding) | Alignment guesses / single-pass | `×0.9` per unstated time-frame or referent guess; `×0.9` if single-pass |

### Benchmark Results (Marcus Webb)

| Issue | Type | Score | Breakdown |
|---|---|---|---|
| Evening of Nov 3 (home all evening vs. groceries 7:30) | **DIRECT** | **90** (High) | `D(1.0) × C(0.9 "I think") × R(1.0) × G(1.0)` · Tom folded (`32`) + `MEMORY_RETREAT` |
| Acquaintance with Daniel Cho (never heard of vs. knew of) | **DIRECT** | **90** (High) | `D(1.0) × C(1.0) × R(1.0) × G(0.9 time frame)` |
| Hargrove Street (don't know where vs. driven through area) | **INFERENTIAL** | **49** (Medium) | `D(0.6 default) × C(1.0) × R(1.0) × G(0.81 referent + time)` + `SCOPE_DRIFT` |
| Sleep time (10–10:30 vs. midnight) | **INFERENTIAL** | **27** (Low) | `D(0.6 anchored "trouble sleeping") × C(1.0) × R(0.5 90m vs 45m halo) × G(0.9)` |

---

## Courtroom & Scale Features (Engine v1.1.0)
- **Inline Editable Logical Forms:** Inspect extracted QUDs, flip `yes`/`no` polarity, toggle `lexical` vs. `world` basis, or reverse `ENTAILS`/`ORDER` arrows with instant `<2ms` browser recomputation and an attorney-override audit trail.
- **Smoke-vs-Scope Fail-Safe Guard:** Automatically escalates inverted `ENTAILS` arrows to `Review (VERIFY_DIRECTION)` with a one-click flip button if the recall cross-check flagged that turn pair.
- **Court-Reporter Parser:** Supports `Page N`, leading line numbers (`1–25`), inline `[p. 14:12]` citations, and strips counsel objections (`MR. SMITH: Objection...`) out of witness answer spans.
- **Simple Temporal Network (STN):** Pure-TypeScript Bellman-Ford negative-cycle checker catching 3+ statement temporal impossibilities with zero external solver dependencies.
- **Per-Transcript Extraction Cache & Auto-Chunking:** Editing Deposition II reuses Deposition I's cached extraction; `DISABLE_DISK_CACHE=true` runs strictly in-memory; transcripts >12 turns auto-chunk into overlapping 10-turn windows.
- **Live SSE Stage Streaming & SHA-256 Provenance:** Streams pipeline progress in real time and stamps exported Impeachment Memos with SHA-256 transcript fingerprints, versions, constants, and overrides.

---

## Project Structure

```text
├── .github/workflows/ci.yml   # GitHub Actions (typecheck, test, build)
├── docs/
│   ├── approach.md            # Formal design, QUD semantics, & worked scores
│   └── journal.md             # Chronological engineering journal (v0 → v1.1.0)
├── scripts/
│   └── start.mjs              # One-command install/build/serve launcher
├── src/
│   ├── app/
│   │   ├── api/analyze/       # POST /api/analyze (JSON + SSE progress stream)
│   │   ├── api/status/        # GET /api/status (provider status + sample cases)
│   │   ├── layout.tsx
│   │   └── page.tsx           # Server-rendered initial workbench
│   ├── components/            # Workbench, TranscriptPane, IssueCard, TimelineView, CoveragePanel, DismissedPanel
│   └── lib/
│       ├── engine/            # Pure deterministic engine (config, parse, time, hedges, verify, score, stn, decide)
│       ├── fixtures/          # Marcus Webb & Elena Torres reference replay cases
│       ├── llm/               # Multi-provider client, prompts, granular cache, chunked pipeline
│       ├── exportMemo.ts      # Markdown/PDF impeachment memo + SHA-256 provenance
│       └── schema.ts          # Strict Zod schemas for all LLM outputs
└── tests/
    ├── engine.test.ts         # Minimal pairs + fast-check fail-safe invariant property tests
    ├── webb.test.ts           # Reference fixture snapshots (Webb & Torres)
    └── upgrades.test.ts       # Court-reporter parser, STN cycles, Smoke-vs-Scope guard, recompute
```

---

## Verification

```bash
npm run check   # runs typecheck + vitest (19 tests) + next build
```

> *Decision support only — not legal advice. Verify all citations against the certified court reporter transcript before use in court.*
