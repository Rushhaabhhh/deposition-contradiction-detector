# Engineering Journal — Deposition Contradiction Detector

A chronological record of how this system evolved from a broken single-file React prototype into a courtroom-ready, deterministic legal impeachment workbench — capturing every design iteration, why earlier approaches failed, real bugs discovered during live testing, and how the architecture scales to millions of queries per day.

---

## Phase 0 — Diagnosis of the Broken Prototype

**Starting artifact:** A standalone React component (`DepositionChecker`) hardcoding the March 2023 and September 2023 depositions of Marcus Webb.

### What was broken
1. **Runtime & security failure:** Called `https://api.anthropic.com/v1/messages` directly from browser `fetch` with no `x-api-key` or `anthropic-version` header (fails on 401/CORS; fixing it client-side would expose the secret key). No runnable project scaffold.
2. **Fragile single-shot extraction:** Asked one prompt to find, classify (`DIRECT` / `INFERENTIAL` / `FALSE_POSITIVE`), and invent `HIGH` / `MEDIUM` / `LOW` severity simultaneously at `max_tokens: 1000`, parsed with regex-stripped `JSON.parse`.
3. **Confirmation bias & noisy output (9 chips for ~4 real issues):**
   - *Hargrove Street* was flagged `DIRECT / HIGH` even though March asked about the *warehouse* and September asked about the *general area* (scope drift), and duplicated as `INFERENTIAL / MEDIUM`.
   - *Sleep time* (`"Around 10, maybe 10:30"` vs. `"Midnight maybe. I had trouble sleeping."`) was mislabeled `DIRECT / LOW` despite an innocent reconciliation in the witness's own words.
   - *Daniel Cho* appeared 3 separate times instead of 1 grouped issue.
   - *False positives* (`grey Honda Civic` vs. `driven through that part of town`; `never heard of him` vs. `don't think I'd met him face to face`) were dumped into the lawyer's main feed alongside real impeachment material.
4. **Zero deterministic scoring:** No quote grounding, no time arithmetic, no hedge analysis, and no explainable confidence logic.
5. **Unusable legal UI:** Hardcoded `<pre>` blocks, no editing/uploading, no source highlighting, no false-positive separation, no export.

---

## Phase 1 — Early Architectural Iterations (and Why Each Was Rejected)

Before writing production code, we pressure-tested four candidate architectures:

### Iteration 1A: Direct LLM Judge + Code Scoring Overlay (Approach A)
- **Idea:** Keep a pairwise LLM judge and compute a score overlay in code.
- **Why rejected:** The contradiction bucket (`DIRECT` vs `INFERENTIAL` vs `FALSE_POSITIVE`) is still an uncalibrated LLM guess. Showing the LLM both answers while asking *"find contradictions"* introduces documented confirmation and position bias (Zheng et al. 2023).
- **What survived:** Demoted to a read-only **smoke detector** (recall safety net) that can *never* create a `DIRECT` finding or a score.

### Iteration 1B: Closed-Ontology Neuro-Symbolic + 3-Tier Axiom Library (Approach C)
- **Idea:** Translate statements into a closed ontology of ~10 predicates (`LOCATED_AT`, `ACQUAINTANCE_LEVEL`, `SLEEP_ONSET`, etc.) and run a 3-tier axiom table.
- **Why rejected:**
  1. **Rule factory:** Every new case domain (car accidents, contracts, medical malpractice) requires writing new predicates and axioms — creating gaps and escapes.
  2. **Translation bottleneck:** As LINC and Logic-LM (2023) demonstrated, LLM→formal-logic translation errors dominate neuro-symbolic failure modes.

### Iteration 1C: Supervaluationism over Precisification Space $\Omega$
- **Idea:** Define a weighted space $\Omega$ of admissible interpretations; conflict mass $1 \to \text{DIRECT}$, $0 \to \text{FALSE POSITIVE}$, $(0,1) \to \text{INFERENTIAL}$.
- **Why rejected:**
  1. **Conflated type with uncertainty:** Treated `INFERENTIAL` as "indeterminate," whereas inferential legal contradictions can be nearly certain (e.g., *"both hands on the steering wheel"* vs. *"typing a reply on my phone"* → `INFERENTIAL 90`).
  2. **Arbitrary weights:** Uniform priors over readings and $k \in \{1, 1.5, 2\}$ produced fake precision (`0.375`).
  3. **Unbounded readings & double-counted hedges:** Without requiring verbatim anchors, any `DIRECT` conflict could be worn down by an invented reading, and hedges both widened intervals and lowered commitment.

### Decisions on RAG and Local NLI (Approach B)
- **RAG: No.** Depositions of this length fit in context; at 300-page scale, contradictory statements are often *not* nearest neighbors in embedding space (*"my wife was in Portland"* vs. *"we had dinner at home"*). Symbolic blocking (entities + time windows) is the right candidate generator at scale.
- **Local DeBERTa-MNLI: Deferred.** Adds a ~1 GB PyTorch dependency (breaking one-command `npm start`) while performing poorly on clock-time tolerance (`8:00` vs `8:05`), scope drift (`warehouse` vs `area`), and Q&A ellipsis.

---

## Phase 2 — The Chosen Foundation: QUD-Aligned Natural Logic (v1.0)

**Core principle:** *LLM as the reader, deterministic code as the judge.*

### Linguistic & Legal Foundations
1. **Questions Under Discussion (Roberts 1996/2012):** Two statements directly conflict only if they answer the same question (same partition of possible worlds). Explains *question scope drift* (`warehouse` vs. `area`).
2. **Natural Logic (MacCartney & Manning 2007/2009):** Six typed relations (`SAME`, `NEGATION`, `ENTAILS`, `EXCLUDES`, `ORDER`, `INDEPENDENT`) with `basis` (`lexical` vs. `world`) and `strength` (`strict` vs. `default`).
3. **Pragmatic Halos & Granularity (Lasersohn 1999; Krifka 2002/2007):** One tolerance rule — `halo = ½ granularity` of the stated value (round hour ±30m, half hour ±15m, quarter ±7.5m, 5-min mark ±2.5m). Eliminates ad-hoc thresholds.
4. **Approximators vs. Shields (Prince, Frader & Bosk 1982):** Rounders (`"around"`, `"maybe 10:30"`) widen the *value*; plausibility/possibility shields (`"I think"`, `"might"`) lower *commitment* (`C`). Never double-counted.
5. **FRE 801(d)(1)(A) Memory Retreats:** `"I don't remember"` cannot create a logical contradiction, but retreating to non-memory after an earlier specific answer is surfaced as a `MEMORY_RETREAT` annotation.

### Pipeline & Deterministic Score (`D × C × R × G`)
- **Answer-blind alignment:** The LLM relates *neutral QUDs* without ever seeing the witness's answers.
- **Two doubt constants:** Small doubt = `×0.9`, Real doubt = `×0.6`.
  - **D (Derivation):** `1.0` lexical, `×0.9` strict world premise, `×0.6` default world premise, `×0.6` record-anchored innocent reading.
  - **C (Commitment):** `1.0` asserted, `×0.9` plausibility shield, `×0.6` possibility shield.
  - **R (Residual):** $1 - (\text{halo}_1 + \text{halo}_2)/\text{raw gap}$ (`≤ 0` → `DISMISSED (TOLERANCE)`).
  - **G (Grounding):** `×0.9` per unstated alignment guess or single-pass extraction.
- **Marcus Webb benchmark result:** 9 noisy chips collapsed into **4 reviewable issues** (`Evening DIRECT 90` with Tom folded at `32` + `MEMORY_RETREAT`; `Cho DIRECT 90`; `Hargrove INFERENTIAL 49` + `SCOPE_DRIFT`; `Sleep INFERENTIAL 27`) and **4 audited dismissals** (`COMPATIBLE`, `SCOPE`, `DIFFERENT_QUESTION`, `CONSISTENT`).

---

## Phase 3 — Real Bugs Discovered During Testing & Live LLM Runs (v1.0 → v1.2)

### Bug 1: `"maybe"` matched the `"May"` month-date guard (`time.ts`)
- **Discovery:** Unit test for `"Around 10, maybe 10:30"` returned `hi = 10:00 pm` instead of `10:30 pm`.
- **Root cause:** The date guard regex `(jan|...|may)[a-z]*\s+` matched `"maybe "` right before `"10:30"` and skipped `10:30` as a calendar date!
- **Fix:** Anchored exact month names with `\b` word boundaries.

### Bug 2: Wh-questions extracted as `answerType: "free"` on live Gemini (`prompts.ts v1.1`)
- **Discovery:** Testing a custom modified Elena Torres + John Wills transcript live against `gemini-2.5-flash` dropped the green/red traffic signal and phone-typing contradictions into `Review`.
- **Root cause:** Inspecting `.cache/analyses/09d7c72fe5d26b373377b9d8.json` showed Gemini faithfully copied open-ended Wh-questions (*"What color was the traffic signal?"*, *"What were you doing right before impact?"*) and marked them `answerType: "free"` (and emitted `answer: null` for `"Maybe but not aware."`).
- **Fix:**
  - Updated `extractionPrompt` (`v1.1`) with explicit **Wh-question → Polar QUD reduction** rules and 5 concrete few-shot examples so every non-scalar factual claim is framed as a yes/no `polar` QUD (`"Was the traffic signal green?" → yes`).
  - Hardened `verify.ts` so any polar claim with `answer === null` routes safely to `Review`.
  - **Verified live:** Green/red light returned `DIRECT 81`, phone/hands returned `INFERENTIAL 81`, `8 pm` vs `8:35 pm` returned `DIRECT 6 (Low)`, John Wills / J. Wills returned `INFERENTIAL 32`, and `30 mph` vs `32 mph` was dismissed as `TOLERANCE`.

### Bug 3: Inverted `ENTAILS` arrow on live alignment (`prompts.ts v1.2`)
- **Discovery:** In the same live Gemini run, the model wrote `gloss: "Typing a reply on a phone entails using the phone."` while setting `from: E_using_phone` → `to: L_typing_phone` (defaulting to always putting `E*` in `from`), which caused `decide.ts` to dismiss it as `SCOPE`.
- **Fix:** Updated `alignmentPrompt` (`v1.2`) with explicit directional examples showing `from` MUST be the narrower/stronger claim (`L* → E*` whenever the later statement entails the earlier one).

---

## Phase 4 — Courtroom-Grade & Scale-Ready Upgrades (Engine v1.1.0, Current)

Following a full production readiness audit (1M+ queries/day + courtroom liberty-critical stakes), we implemented **6 high-ROI, zero-dependency upgrades** without breaking `npm start` or adding external infrastructure:

| # | Upgrade | Files Changed | Problem Solved |
|---|---|---|---|
| **1** | **Inline Editable Logical Forms + `<2ms` Browser Recompute** | `engine/index.ts`, `IssueCard.tsx`, `Workbench.tsx` | Lets counsel inspect extracted QUDs, flip polarity / `lexical↔world` basis / `ENTAILS` direction, recompute deterministically in browser with zero LLM calls, and log every override in an audit banner + memo. |
| **2** | **Smoke-vs-Scope Entailment Guard (`VERIFY_DIRECTION`)** | `engine/decide.ts`, `engine/types.ts`, `Workbench.tsx` | Asymmetric fail-safe: if an `ENTAILS` pair is dismissed as `SCOPE` *while* the smoke detector flagged that turn pair (and no conflict exists on that pair), escalates to `Review` with a one-click **"Flip Entailment Arrow & Recompute"** button. |
| **3** | **Court-Reporter Transcript Parser (`page:line` & Objections)** | `engine/parse.ts`, `TranscriptPane.tsx` | Parses `Page N`, leading line numbers (`1–25`), and inline `[p. 14:12]` citations; strips counsel objections (`MR. SMITH: Objection, form.`, `THE COURT:`) out of witness answer spans so verbatim matching and hedge detection never score attorney colloquy. |
| **4** | **Lightweight Simple Temporal Network (STN)** | `engine/stn.ts`, `engine/decide.ts`, `TimelineView.tsx` | Pure-TypeScript Bellman-Ford negative-cycle detector over time intervals and duration/ordering constraints — catches 3+ statement temporal impossibilities (Approach D) in `<1 ms` with zero Z3 dependency. |
| **5** | **Per-Transcript Extraction Cache + Auto-Chunking (>12 turns)** | `llm/cache.ts`, `llm/pipeline.ts`, `api/analyze/route.ts` | Splits caching into per-transcript extraction + pair cache (editing Dep II reuses Dep I's extraction for free), adds `DISABLE_DISK_CACHE=true` in-memory LRU mode for privacy, enforces 250k char input limits, and auto-chunks long transcripts into overlapping 10-turn windows (2-turn overlap, max 4 concurrent). |
| **6** | **Live SSE Stage Streaming + SHA-256 Provenance** | `api/analyze/route.ts`, `Workbench.tsx`, `exportMemo.ts`, `app/page.tsx` | Streams real-time pipeline stages (`Parsing → Extracting → Verifying → Aligning → Scoring`) via Web `ReadableStream` SSE, and stamps exported Impeachment Memos with SHA-256 transcript fingerprints, `engineVersion`, `promptVersion`, doubt constants, and attorney overrides. |

**Verification:** `npm run typecheck`, `npm test` (**19/19 tests passing** across `engine.test.ts`, `webb.test.ts`, `upgrades.test.ts`), and `npm run build` all pass cleanly.

---

## Phase 5 — Benchmarking Against Reference Submissions & v1.2 Synthesis (Current)

After benchmarking our v1.1 system against two peer architectures (a strict zero-circularity heuristic firewall approach and a 2-call blind-evaluated approach), we adopted the highest-leverage practical patterns from both **without compromising our QUD + Natural Logic + `D × C × R × G` foundation**:

1. **Fast 2-Round-Trip Pipeline (3× faster & cheaper):** Reduced single-provider live runs from 6–7 calls to **3 calls across 2 round-trips** (2 parallel blind extractions → 1 answer-blind alignment; 2 calls when Deposition I hits cache), with map-reduce chunking (`>6,000` words / `>18` turns) and automatic `429/529` exponential backoff. When a second distinct provider key is present, dual-pass + smoke cross-checking activates automatically.
2. **Hard-Rule Firewall Tests (`tests/firewall.test.ts` + `stripForbiddenScoreKeys`):** Added recursive stripping of any `confidence`/`score`/`severity`/`probability` keys prior to Zod validation, plus an automated test asserting zero LLM/network imports across every file in `src/lib/engine/`.
3. **Blind Held-Out Evaluation Harness (`eval/cases-heldout/` + `scripts/eval.ts`):** Added 6 unseen held-out cases — including a **Consistent-Witness Control Case** — and ran them blind against `gemini-2.5-flash` (**100% false-positive suppression 7/7**, **0 control false alarms**, **89% precision**, **80% recall**, **~4–10s per cold case**).
4. **In-App Session-Only API Settings + Cancel Abort + Counsel Triage:** Added `ApiKeyDialog` (Anthropic/Gemini/OpenAI/OpenRouter, memory-only), end-to-end `AbortController` cancellation stopping paid upstream `fetch()` calls, `sessionStorage` reload persistence, stale-transcript warnings, deterministic suggested cross-examination questions, `Pin`/`Hide` triage, and free-port probing in `scripts/start.mjs` + `./run.sh`.

---

## Phase 6 — Enterprise Scale Roadmap (1M+ Queries/Day, Deliberately Deferred from v1)

When scaling beyond a single-node deployment to AmLaw 100 / criminal-litigation workloads:
1. **Tiered Model Cascade:** Self-hosted, grammar-constrained fine-tuned 8B–14B extractors (vLLM) for 90% of turns, escalating only dual-pass disagreements to frontier models (20×–40× cost reduction).
2. **Extract-Once, Index-Forever + Hybrid Blocking:** Ingest each 300-page deposition once into Postgres/pgvector; block cross-deposition candidate QUDs by canonical entities + time windows before batched answer-blind alignment.
3. **Async DAG & Tenant Isolation:** Move SSE pipeline to Temporal/Kafka workers, swap `cache.ts` to per-firm KMS-encrypted Redis/S3, and run VPC-private / Zero-Data-Retention (ZDR) inference.
4. **Empirical Calibration:** Fit `SMALL_DOUBT` / `REAL_DOUBT` on a 5,000-pair lawyer-annotated gold set and gate every model/prompt release on per-type Precision, Recall, ECE, and Review-lane rate.
