# Deposition Contradiction Detector: final approach

> [!IMPORTANT]
> **In short:** an LLM reads the transcripts, and code decides the result. The LLM does four small jobs, and each one can be checked by code: pull out the claims, say what question each claim answers, say how two *questions* relate to each other (it never sees the answers when it does this), and act as a smoke detector. Code does everything else. It checks quotes, does the time arithmetic, decides whether two claims can both be true, picks the type, and computes the score. **The type depends on what you have to assume to get the conflict:**
> - **DIRECT:** the conflict follows from word meaning alone.
> - **INFERENTIAL:** the conflict needs an extra premise about how the world works, or a choice between readings that the record itself supports.
> - **FALSE POSITIVE:** normal imprecision or compatible meanings make the conflict go away.
>
> The score is `D × C × R × G`. Every penalty in it is one of two sizes: a small doubt costs ×0.9 and a real doubt costs ×0.6. The only other input is one tolerance rule that comes from linguistics.

---

## 1. The problem, stated exactly

**What a lawyer actually needs.** A short list of places where the witness's sworn story changed, ranked by how defensible each one is. Each item needs exact citations and an argument the lawyer can make in court: "these two can't both be true, and here is why." Things that only *look* like contradictions should be out of the way but still checkable.

**Why it matters legally.** A prior inconsistent statement made under oath at a deposition can be admitted as substantive evidence (FRE 801(d)(1)(A)), not only to attack credibility. Courts also don't require head-on contradiction: an "inconsistency" can be implied, and feigned memory loss can count. So **INFERENTIAL findings matter in court, not just in theory**, and a later "I don't remember" after an earlier detailed answer is worth surfacing.

**What is actually broken in the prototype.**

| Layer | Defect |
|---|---|
| Runtime | It calls `api.anthropic.com` from the browser with no `x-api-key` or `anthropic-version` header. That returns 401 (or a CORS failure), `data.content` is undefined, and the app crashes. Fixing it in the browser would expose the API key. |
| Parsing | It strips JSON with a regex. With `max_tokens: 1000`, the output gets truncated and then `JSON.parse` throws. |
| Logic | One prompt finds, classifies, and rates severity all at once. The LLM sees both transcripts while being asked to "find contradictions," so it is primed to produce them. |
| Output | 9 chips for what is really about 4 issues: Cho appears 3 times and Hargrove twice. Hargrove is marked DIRECT/HIGH even though the two questions were about different places. Civic vs. driving is flagged even though the topics are unrelated. Severity is made up. |
| UI | Hard-coded `<pre>` blocks. No citations, no way to tell why something was flagged, no input of your own transcripts, no export. |

---

## 2. Problems I found in the earlier designs

| # | Flaw | Fix in this design |
|---|---|---|
| F1 | **The supervaluation design mixed up type and uncertainty.** It treated INFERENTIAL as "indeterminate," but the assignment says inferential statements still *can't both be true*. They just need a reasoning step. An inferential conflict can be close to certain. | Type and confidence are **separate axes**. Type = *what kind* of assumption the conflict needs. Confidence = *how strong* the case is. |
| F2 | The weights in Ω (uniform over readings, k ∈ {1, 1.5, 2}) were arbitrary. A mass of 0.375 looks precise but has no grounding. | A **residual-gap ratio** with a single tolerance rule from linguistics. |
| F3 | Nothing limited the alternative readings, so any DIRECT could be worn down by a far-fetched one ("home" = hometown). | Alternative readings only count if they are **anchored in the record** (a cited span that code verifies). |
| F4 | Hedges were counted twice: they both widened the interval and lowered confidence. | **Approximators vs. shields** (Prince, Frader & Bosk 1982). "Around" widens the *value*. "I think" lowers the *commitment*. Each hedge does one thing, never both. |
| F5 | "Non-memory constrains nothing" is legally naive. | It still can't create a contradiction, but it is surfaced as a **memory-retreat** annotation. |
| F6 | Comparing pairs while seeing the answers primes the model toward finding contradictions. | **Answer-blind alignment.** The LLM relates *questions* without seeing the *answers*. |
| F7 | "Are these about the same thing?" was buried inside blocking, yet it is the hardest part. de Marneffe et al. (2008) showed that contradiction detection depends on **event coreference**. | Alignment is a first-class step, built on a formal theory: the Question Under Discussion (QUD). |
| F8 | Making the NLI cross-encoder a default breaks "one command, first try" (torch plus a model download), and it is weak on numbers, scope, and time. | It is an optional plug-in. The default safety net is a cross-check from a **different LLM provider**. |
| F9 | The design had more than ten unrelated multiplier constants. | **Two doubt sizes plus one tolerance rule.** |
| F10 | Pushing every uncertain item to "review" would bury the lawyer in a review queue. | Review only gets items the engine can neither prove nor refute. Its size is a measured metric. |

---

## 3. Approaches considered

| Approach | Pros | Cons | Verdict |
|---|---|---|---|
| A. LLM judges each pair, with a code scoring overlay | Fast to build | The bucket is still the LLM's opinion. Biased. Can't be audited. | Kept only as the **smoke detector** |
| B. NLI cross-encoder | Independent of the LLM | Weak on numbers, scope, and time. Doesn't explain itself. Heavy install. | Optional second vote |
| C. Full logical forms plus a hand-written rule library | Auditable | Turns into a rule factory. Closed ontology. Breaks when parsing goes wrong. | Rejected |
| D. Supervaluation over Ω | Elegant | F1–F3 above | Partly kept: quantifying over readings, but only anchored ones |
| **E. QUD-aligned natural logic: "align, then decide"** | Precise definitions of "same proposition" and of the three types. Few rules. Biases contained. | Bounded by extraction quality, which is mitigated by verification gates | **Chosen** |

---

## 4. The foundation: "align, then decide"

### 4.1 Three ideas from linguistics do most of the work

1. **QUD and partition semantics** (Roberts 1996/2012; Groenendijk & Stokhof 1984). Every assertion answers some question, explicit or implicit. A question splits the possible worlds into cells, one per possible answer. *Two statements are about the same proposition exactly when they answer the same question.* This gives "same proposition" a precise test. It also explains **question drift**: "ever been to the warehouse?" and "ever visited the area?" are different questions with different partitions, so their answers *cannot* directly contradict.
2. **Natural logic** (MacCartney & Manning 2007/2009) provides the vocabulary of relations: equivalence, forward/reverse entailment, negation, alternation, independence. These relations hold because of **word meaning**. de Marneffe et al. found that contradictions from negation, antonymy, and numbers are tractable, while **world-knowledge** contradictions are the hard ones. That split is exactly DIRECT vs. INFERENTIAL.
3. **Pragmatic halos and granularity** (Lasersohn 1999; Krifka 2002/2007). Round values get a loose reading and precise values get a strict one. "8" means roughly 7:30–8:30, while "8:05" means 8:05 give or take a couple of minutes. This produces tolerance in a principled way instead of with ad-hoc constants.

### 4.2 Definitions of the three types

Let *c₁* and *c₂* be verified claims, and let *r* be the relation between the questions they answer.

| Type | Definition |
|---|---|
| **DIRECT** | (a) Under the default reading, plus tolerance, no world exists where both claims hold, **and** (b) that follows only from **lexical** relations (same QUD, negation, antonymy, lexical entailment, quantifier logic), **and** (c) no **record-anchored** alternative reading makes them consistent. |
| **INFERENTIAL** | (a) holds, but the conflict needs either ≥1 **world-knowledge** premise (physical, temporal, or causal, or a common-sense default), or there is a record-anchored reading under which both claims are true. That reading is shown as *"the explanation the witness is likely to give."* |
| **FALSE POSITIVE** | Under the default reading, both claims can be true. Each one carries a *reason code*: `TOLERANCE` (gap ≤ imprecision), `SCOPE` (different but nested questions), `COMPATIBLE` (both events can happen), `DIFFERENT_QUESTION`, or `CONSISTENT` (same answer). |

Checking these against the assignment's own examples:
- "Home all night" vs. "stepped out around 7": *out* negates *home* (lexical), and ∀ against ∃ is a quantifier clash. → **DIRECT** ✓
- "Asleep at 10" vs. "up until midnight": you need the world premise that sleep continues without waking. → **INFERENTIAL** ✓
- "Around 8" vs. "8:05": a 5-minute gap is within the 30-minute halo of a round hour. → **FALSE POSITIVE (TOLERANCE)** ✓

### 4.3 Rules that keep the definitions from leaking

- **Admissible reinterpretation** is limited to three moves: (1) widening a scalar value within its halo, (2) choosing between senses of a word that has more than one meaning, and (3) resolving an underspecified time, reference, or scope. Weakening a quantifier ("all evening" → "most of the evening"), flipping polarity, or inventing events is **never** admissible. This is why "came right back" doesn't save "home all evening."
- **Anchoring.** An alternative reading can demote DIRECT to INFERENTIAL only if it cites a verbatim span from the record, and code verifies that span. Example: "I had trouble sleeping" supports *went to bed ≠ fell asleep*. Underspecified elements with no anchor are filled with the conversational default and logged as alignment assumptions, which feed G in the score. They don't change the type.
- **Hedge scope.** A hedge next to a time or quantity expression is an *approximator*: it widens the value. A hedge over the whole proposition is a *shield*: it lowers commitment. Code decides this from the cue's position. The LLM only finds where the cue is.
- **Non-assertions.** "I don't remember" cannot create a conflict. If it replaces an earlier specific answer, it gets a `MEMORY_RETREAT` annotation.

### 4.4 Decision procedure (all code)

```text
for each pair of related QUDs (q1 ∈ T1, q2 ∈ T2) with relation r   # r is labeled answer-blind
  for each claim pair (c1 answers q1, c2 answers q2):
    if either claim is unverified or unstable         → REVIEW
    if either claim is a non-assertion                → no conflict (+ MEMORY_RETREAT note)
    widen scalar values by halo; resolve vague windows ("evening") the same way
    if consistent(r, c1, c2) under default reading    → FALSE_POSITIVE(reason)
    reconciling = [ρ ∈ anchored readings : consistent under ρ]
    type = DIRECT if r.basis == LEXICAL and not reconciling else INFERENTIAL
    score = D·C·R·G
group conflicts into ISSUES = connected components of related QUDs   (dedupes "Cho ×3")
smoke-detector flags: refuted by engine → DISMISSED with reason; unprovable → REVIEW
```

The consistency check is plain set algebra: interval overlap for times and quantities, polarity with ∀/∃/¬∃ over time windows, and implication or exclusion between polar answers. That comes to about six relation evaluators. **No rule in the code is specific to a topic.** Topic knowledge, such as "warehouse ⊂ area" or "knew of ⇒ heard of," arrives per case as typed relations from the answer-blind step, and each one is shown to the lawyer.

### 4.5 The relation vocabulary (the only thing the alignment step may output)

| Relation | Meaning | Basis options | Example |
|---|---|---|---|
| `SAME` | Same question (same partition) | lexical | "What time did you go to sleep?" ×2 |
| `NEGATION` | Complementary questions | lexical | "home all evening?" / "did you go out?" |
| `ENTAILS` | A=yes ⇒ B=yes | lexical (hyponym, part-whole of meaning) or world | "knew of Cho" ⇒ "heard of Cho" (lexical) |
| `EXCLUDES` | Not both yes | lexical, or world (strict / default) | "asleep at t" ⊥ "awake at t" |
| `ORDER` | Scalar A ≤ scalar B | world (strict / default) | bed time ≤ sleep onset |
| `INDEPENDENT` | Both answers can hold | n/a | "ordered pizza" / "bought groceries" |

Each relation carries a one-line plain-English gloss, which is shown in the UI ("Knowing of someone means having heard of them"). `basis` and `strength` are what decide type and D.

---

## 5. Confidence: every number explained

$$\text{confidence} = D \times C \times R \times G \quad (\text{shown } 0\text{–}100)$$

| Factor | Question it answers | Values |
|---|---|---|
| **D**, derivation | How many unstated steps does the conflict need? | 1.0 for lexical only. Each strict world premise ×0.9. Each default premise ×0.6. A record-anchored reconciling reading ×0.6. |
| **C**, commitment | How firmly did the witness say it? Take the weaker of the two claims. | Asserted 1.0. Plausibility shield ("I think", "I believe") ×0.9. Possibility shield ("might", "maybe" over the whole proposition) ×0.6. |
| **R**, residual | For times and quantities: how much of the gap can imprecision *not* explain? | $R = 1 - \dfrac{\text{halo}_1 + \text{halo}_2}{\text{raw gap}}$. If R ≤ 0 it is a FALSE POSITIVE. R = 1 for polar claims. |
| **G**, grounding | How many alignment guesses did the system make? | ×0.9 for each assumption: unstated time frame, ambiguous referent. |

**Halo rule (the only tolerance parameter):** halo = ½ the granularity of the stated value. Round hour → ±30 min, half hour → ±15, a quarter-hour mark → ±7.5, any other minute → ±2.5. Quantities follow the same rule ("about 30" → ±5, "35" → ±2.5).

**Two doubt sizes:** a small doubt costs ×0.9 and a real doubt costs ×0.6. These are starting priors to be tuned on a gold set. What matters is their *order*, and the UI shows them.

**Scores rank items. Logic dismisses them.** No threshold ever hides a contradiction. The bands are High ≥ 75, Medium 45–74, and Low < 45. Low items are de-emphasized, never removed. Each card also shows the *flip point*. For example: "this becomes a false positive if imprecision is allowed to exceed 90 minutes."

### Predicted results on the Webb transcripts

| Issue | Type | D | C | R | G | Score |
|---|---|---|---|---|---|---|
| **Evening of Nov 3:** "home all evening" vs. "went out ~7:30 for groceries" | DIRECT | 1.0 | 0.9 ("I think") | 1.0 | 1.0 (Nov 3 explicit in both Qs) | **90** |
| ↳ supporting: "I was alone" vs. "waved with Tom in the parking lot" | INFERENTIAL | 0.6 (default) × 0.6 (anchored: "alone" = wife away) | 1.0 | 1.0 | 0.9 | 32 |
| **Daniel Cho:** "never heard of him" vs. "I knew of him… mutual friends" | DIRECT | 1.0 (knew-of ⇒ heard-of is lexical) | 1.0 | 1.0 | 0.9 (Sept time frame not stated) | **90** |
| **Hargrove:** "I don't even know where that is" vs. "driven through that part of town" | INFERENTIAL | 0.6 (default: driving through ⇒ knows where it is) | 1.0 | 1.0 | 0.9 ("that" = street or warehouse) × 0.9 (when he drove) | **49** |
| **Sleep:** "Around 10, maybe 10:30" vs. "Midnight maybe… trouble sleeping" | INFERENTIAL | 0.6 (anchored: bed ~10:30, asleep ~midnight) | 1.0 ("maybe" is an approximator here) | 1 − (15+30)/90 = 0.5 | 0.9 (frame carried from earlier Q) | **27** |

Sleep in words: *the 90-minute gap is half explained by normal imprecision, and the witness's own "trouble sleeping" gives him a ready explanation. It is real, but it is weak.* The lawyer sees that explanation in advance.

---

## 6. The original 9 chips, re-judged

| Original chip | Original label | New verdict | Why |
|---|---|---|---|
| Home all evening vs. groceries 7:30 | DIRECT/HIGH | **DIRECT 90** | out ⊥ home, ∀ vs. ∃ |
| Alone vs. Tom saw me | INFERENTIAL | **Folded into the Evening issue** (supporting, 32) | Waving ≠ speaking. "Alone" has an anchored innocent reading. It places him outside the home, which supports the excursion. |
| Sleep 10–10:30 vs. midnight | DIRECT/LOW | **INFERENTIAL 27** | Wrongly typed before. Anchored reconciling reading. |
| Hargrove "never, don't know where" vs. "driven through area" | DIRECT/HIGH | Split: *visit* part → **DISMISSED (SCOPE)**. *Location knowledge* part → **INFERENTIAL 49** | Warehouse ⊂ area. Plus a **question-drift** note and a suggested follow-up question. |
| Never heard of Cho vs. knew of him | DIRECT/HIGH | **DIRECT 90** | Lexical entailment |
| Home all evening vs. "might have done both" | INFERENTIAL | **Merged** into the Evening issue + `MEMORY_RETREAT` note | Same issue. The pizza detail went from specific to "I don't remember." |
| Hargrove (duplicate) | INFERENTIAL | **Merged** into the Hargrove issue | Same QUD cluster |
| Civic vs. driving | FALSE_POSITIVE | **DISMISSED (DIFFERENT_QUESTION)** | Answer-blind step: the questions are unrelated |
| Never heard of vs. not met face to face | FALSE_POSITIVE | **CONSISTENT** (coverage) | Both deny having met |

**The lawyer sees:** 4 issues (2 DIRECT, 2 INFERENTIAL), a "Dismissed (n)" drawer with reasons, and a **coverage panel**. The coverage panel lists *consistent* testimony, *topics not revisited* (the Civic, the wife in Portland), and *question drift* ("the September examiner never re-asked about the warehouse"). None of the coverage panel needs an LLM.

---

## 7. Architecture

```mermaid
flowchart TD
  A["Transcripts (paste / upload / samples)"] --> B["Parse Q/A turns, dates, citations (code)"]
  B --> C1["Extract claims T1 (LLM, blind)"]
  B --> C2["Extract claims T2 (LLM, blind)"]
  C1 --> V["Verify gate (code): verbatim spans, cue spans, time parsing, dual-run agreement"]
  C2 --> V
  V --> M["Answer-blind alignment (LLM): QUD clusters + typed relations, answers hidden"]
  M --> E["Decision engine (code): halos, set algebra, type, D·C·R·G, issue grouping"]
  B --> S["Smoke detector (LLM, other provider if available): original-style prompt"]
  S --> E
  E --> U["UI: issues, dismissed, review, coverage, timeline, export"]
```

### Who does what, and how much LLM

| Step | Done by | Calls | Why this split |
|---|---|---|---|
| Parse turns, dates, citations | code | 0 | Regular structure |
| Claim extraction (QUD, answer type, value text, polarity, quantifier, hedge cue spans, readings with anchors) | LLM | 2 transcripts × 2 runs = **4** (in parallel) | Reading is where language understanding is needed: ellipsis, "that," over-answering, negation. The second run (a different provider, or a reworded prompt) catches translation errors. |
| Verification, time parsing (`chrono-node`), halos, hedge scope | code | 0 | LLMs are unreliable at arithmetic and at quoting exactly |
| Answer-blind alignment and relations | LLM | **1** | Needs lexical and world knowledge. Hiding the answers removes confirmation bias. |
| Decide type, score, group | code | 0 | The judge |
| Smoke detector | LLM | **1** (+0–1 targeted re-check) | The original prompt, demoted to a recall net. Its flags are refuted (→ Dismissed) or unprovable (→ Review). It can never create a finding or a number. |
| Explanations | code templates + relation glosses | 0 | No LLM-written text inside a verdict |

**Total: about 6–7 structured calls per analysis.** Every call uses temperature 0 and schema enforcement (zod via the Vercel AI SDK `generateObject`, which works across Anthropic, Gemini, and OpenAI). Results are cached by `sha256(transcript, prompt version, model)`. **The LLM output is the only non-deterministic input.** We persist it, so every later run, and every demo without an API key, replays exactly.

**RAG: no.** Two transcripts fit in the context window many times over. At the scale of 300-page depositions, the right approach is chunked extraction plus entity- and time-based blocking. Embeddings could be a recall supplement at most, because contradictory statements are often not close neighbours in embedding space.

---

## 8. Fail-safes

**Invariants**, each enforced by a test:
1. A DIRECT finding requires verified, stable claims, lexical-only derivation, and no anchored reconciliation.
2. A dismissal requires stable claims plus an explicit reason. Nothing is dismissed just because a relation is *missing*: missing relations trigger a targeted answer-blind re-check, or go to REVIEW.
3. No number produced by an LLM ever reaches the confidence score. The schema has no numeric fields except values that code re-parses from verified quotes.
4. **When in doubt, never overclaim and never hide.** If the two runs disagree on a relation's basis or strength, take the weaker one (WORLD over LEXICAL, DEFAULT over STRICT). If they disagree on whether a relation exists, send it to REVIEW.
5. The same snapshot always gives the same output. Swapping the transcript order gives the same issues.
6. Adding an unrelated claim never removes a finding.

| Failure mode | What catches it |
|---|---|
| LLM misquotes or invents a quote | Verbatim check. The claim is dropped and listed under "extraction issues." |
| LLM misreads polarity or quantifier | Dual-run disagreement → REVIEW. The logical form is also visible and editable, and editing it recomputes the result instantly. |
| A relation the system didn't know about | The smoke detector flags it, the targeted re-check runs, otherwise it goes to REVIEW |
| Constants are wrong | The UI shows them along with each finding's flip point. They can be tuned on a gold set. |
| Sarcasm, implicature, aliases across depositions, references to exhibits | **Out of scope**, and documented as such. An entity registry with lawyer confirmation is planned for v2. |

---

## 9. "How can AI understand meaning when even humans struggle?"

It doesn't have to understand everything in one step. The original app asked one model a single hard question: "are these contradictory?" This design splits it into four **narrower questions, each easier and each checkable**:

1. *What does this sentence claim, and how committed is the witness?* Checked by exact spans and a second run.
2. *What question does it answer?* Checked by a second run.
3. *How do two questions relate, and is that because of word meaning or because of how the world works?* Answered without seeing the answers.
4. *Given the values, can both be true?* This one is pure code.

There is evidence behind this split. Systems that parse first and then use a solver (Logic-LM, LINC, 2023) do better on logical reasoning than end-to-end LLMs, and their main errors come from translation, which is why we verify the parse. LLM judges show position and confirmation bias (Zheng et al. 2023). Confidence that an LLM states in words tends to be overconfident (Xiong et al. 2023).

**What it catches that humans tend to miss:** scope drift in the *examiner's* questions, quantifier slippage ("never" → "not face to face"), over-answering ("never heard of him" given in response to "had you met him?"), memory retreats, interactions between several statements (issue clusters plus a timeline view), and exhaustive N×M comparison across long records without getting tired.

---

## 10. Engineering decisions: what changed, what stayed, and why

- **Stack:** Next.js (App Router) + TypeScript (strict) + Tailwind + shadcn/ui. The Vercel AI SDK handles Anthropic (default), Gemini, and OpenAI. `chrono-node` parses times. `vitest` + `fast-check` cover the property tests. The API key stays on the server and the model name comes from environment variables.
- **One command:** `npm start` installs, builds, and serves at `localhost:3000`. With no key, the bundled cases run in **replay mode**, which is clearly labeled. Analyzing *new* transcripts asks for a key rather than faking results.
- **Changed:** the call moved to the server. The single prompt became a pipeline with schema validation. Severity was replaced by computed confidence. Duplicates are now grouped into issues. Transcripts can be edited and uploaded.
- **Kept:** the side-by-side layout, the colour meanings (red = direct, amber = inferential, grey = dismissed), Claude as the default reader, the Webb sample, and the original prompt, which survives as the smoke detector.
- **Deliberately left out of v1:** a materiality axis (alibi vs. car), contradictions within a single transcript, the NLI plug-in, and more than two transcripts. The engine generalizes to all of these.

## 11. UI spec (summary)

- **Workspace:** two transcript panes with turn citations (`Mar Q4`), clickable highlights, and a summary bar: `2 Direct · 2 Inferential · 4 Dismissed · 0 Review`.
- **Issue cards:** a type badge with its one-line definition, a score with its band, both quotes with citations, a **"Why this type"** derivation in plain English, the **"Likely explanation from the witness"** for inferential findings, an expandable **score ledger** (`100 → ×0.9 "I think" → 90`), the flip point, and a suggested follow-up question.
- **Tabs:** Findings · Timeline (March vs. September tracks for Nov 3) · Coverage (consistent / not revisited / question drift) · Dismissed · Review.
- **Export:** an impeachment memo with citations, printable to PDF. A "decision support, not legal advice" footer.

## 12. Testing and evaluation

- **Engine tests with hand-written claim fixtures** (no API needed): CheckList-style minimal pairs per mechanism. These cover negation flips, ∀/∃, "around 8" vs. "8:05", "10" vs. "11", warehouse vs. area, heard of / knew of / met, shield vs. approximator, anchored reconciliation, and non-memory.
- **Property tests:** the six invariants above (order swap, unrelated claims, added hedges).
- **Snapshot test:** the Webb replay must produce exactly the table in section 5.
- **Gold set:** about 40 labeled pairs, with precision and recall reported per type and the review-lane rate. Until that exists I won't claim any accuracy numbers.

---

## 13. Decisions I need from you

1. **Doubt sizes:** 0.9 for a small doubt and 0.6 for a real one. Approve these as v1 priors?
2. **Tom:** fold him into the Evening issue as a supporting point (recommended), or show him as his own card?
3. **Second extraction run:** use a different provider when a second key is present, otherwise the same provider with a reworded prompt. OK?
4. **Bands:** High ≥ 75 / Medium 45–74 / Low < 45?

## References (verify before citing in the video)

Roberts 1996/2012 (QUD) · Groenendijk & Stokhof 1984 (partition semantics) · MacCartney & Manning 2007/2009 (natural logic) · de Marneffe, Rafferty & Manning 2008, *Finding Contradictions in Text* · Lasersohn 1999, *Pragmatic Halos* · Krifka 2002/2007 (round numbers, granularity) · Prince, Frader & Bosk 1982, *On Hedging in Physician-Physician Discourse* · Pan et al. 2023 (Logic-LM) · Olausson et al. 2023 (LINC) · Zheng et al. 2023 (LLM-as-judge bias) · Xiong et al. 2023 (verbalized confidence) · Ribeiro et al. 2020 (CheckList) · FRE 613, 801(d)(1)(A).
