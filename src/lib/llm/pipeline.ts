import { normalizeForMatch, orderTranscripts, runEngine, verifyExtraction } from "../engine";
import type { AnalysisResult, ParsedTranscript } from "../engine/types";
import { findReplayFixture } from "../fixtures";
import {
  AlignmentSchema,
  ExtractionSchema,
  RecheckSchema,
  SmokeSchema,
  type Extraction,
  type LlmOutputs,
} from "../schema";
import {
  cacheKey,
  extractionCacheKey,
  readCache,
  readExtractionCache,
  sha256Short,
  writeCache,
  writeExtractionCache,
} from "./cache";
import {
  ALIGNMENT_SYSTEM,
  alignmentPrompt,
  extractionPrompt,
  extractionSystem,
  PROMPT_VERSION,
  recheckPrompt,
  SMOKE_SYSTEM,
  smokePrompt,
} from "./prompts";
import { callStructured, getConfiguredProviders, type ProviderConfig } from "./providers";

export class NeedsApiKeyError extends Error {
  constructor() {
    super(
      "No LLM API key is configured. Add ANTHROPIC_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY) to .env.local to analyze custom transcripts, or select one of the bundled sample cases to run in Reference Replay mode.",
    );
    this.name = "NeedsApiKeyError";
  }
}

export interface AnalyzeOptions {
  preferLive?: boolean;
  onProgress?: (stage: string, detail: string) => void;
}

const CHUNK_THRESHOLD = 12;
const CHUNK_SIZE = 10;
const CHUNK_OVERLAP = 2;
const MAX_CONCURRENCY = 4;

/**
 * Extracts claims from a single transcript blindly.
 * - Uses per-transcript extraction cache so editing Dep II never re-extracts Dep I.
 * - Automatically chunks transcripts > 12 turns into overlapping 10-turn windows
 *   with bounded concurrency, deduplicating claims by (turn, normalized quote).
 */
async function extractTranscript(
  provider: ProviderConfig,
  transcript: ParsedTranscript,
  variant: "primary" | "check",
  onCall: () => void,
): Promise<Extraction> {
  const key = extractionCacheKey(transcript.raw, `${provider.id}:${provider.model}`, variant);
  const cached = readExtractionCache(key);
  if (cached) return cached;

  let result: Extraction;
  if (transcript.turns.length <= CHUNK_THRESHOLD) {
    result = await callStructured(
      provider,
      extractionSystem(variant),
      extractionPrompt(transcript, variant),
      ExtractionSchema,
    );
    onCall();
  } else {
    const windows: ParsedTranscript[] = [];
    const step = CHUNK_SIZE - CHUNK_OVERLAP;
    for (let start = 0; start < transcript.turns.length; start += step) {
      const slice = transcript.turns.slice(start, start + CHUNK_SIZE);
      if (!slice.length) break;
      windows.push({ ...transcript, turns: slice });
      if (start + CHUNK_SIZE >= transcript.turns.length) break;
    }

    const chunkResults: Extraction[] = [];
    for (let i = 0; i < windows.length; i += MAX_CONCURRENCY) {
      const batch = windows.slice(i, i + MAX_CONCURRENCY);
      const batchOut = await Promise.all(
        batch.map(async (win) => {
          const out = await callStructured(
            provider,
            extractionSystem(variant),
            extractionPrompt(win, variant),
            ExtractionSchema,
          );
          onCall();
          return out;
        }),
      );
      chunkResults.push(...batchOut);
    }

    const seen = new Set<string>();
    const merged: Extraction["claims"] = [];
    for (const chunk of chunkResults) {
      for (const c of chunk.claims) {
        const sig = `${c.turn}::${normalizeForMatch(c.quote)}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        merged.push({ ...c, id: `c${merged.length + 1}` });
      }
    }
    result = { claims: merged };
  }

  writeExtractionCache(key, result);
  return result;
}

export async function analyzeTranscripts(
  transcriptA: string,
  transcriptB: string,
  options: AnalyzeOptions = {},
): Promise<AnalysisResult> {
  const started = Date.now();
  const emit = options.onProgress ?? (() => {});

  emit("parsing", "Parsing Q/A turns, citations, and chronological order…");
  const { earlier, later } = orderTranscripts(transcriptA, transcriptB);

  if (!earlier.turns.length || !later.turns.length) {
    throw new Error(
      "Both transcripts must contain at least one Q: / A: exchange. Format lines starting with 'Q:' and 'A:'.",
    );
  }

  const transcriptHashes = {
    earlier: sha256Short(earlier.raw),
    later: sha256Short(later.raw),
  };

  const providers = getConfiguredProviders();
  const fixture = findReplayFixture(transcriptA, transcriptB);

  if (fixture && (!providers.length || !options.preferLive)) {
    emit("scoring", "Computing deterministic verdicts and score ledgers…");
    return runEngine(transcriptA, transcriptB, fixture.outputs, {
      mode: "replay",
      replayNote: providers.length
        ? `Reference replay for “${fixture.title}” (toggle Live LLM to re-run with ${providers[0].label}).`
        : `Reference replay for “${fixture.title}” — LLM outputs are recorded; every verdict and confidence score is computed live by the deterministic engine.`,
      providers: [fixture.recordedWith],
      llmCalls: 0,
      durationMs: Math.max(1, Date.now() - started),
      promptVersion: PROMPT_VERSION,
      transcriptHashes,
      warnings: [],
    });
  }

  if (!providers.length) {
    throw new NeedsApiKeyError();
  }

  const primary = providers[0];
  const secondary = providers[1] ?? primary;
  const providerKey = `${primary.id}:${primary.model}|${secondary.id}:${secondary.model}`;
  const key = cacheKey(earlier.raw, later.raw, providerKey);

  const cached = readCache(key);
  if (cached) {
    emit("scoring", "Loaded cached extraction; recomputing deterministic verdicts…");
    return runEngine(transcriptA, transcriptB, cached.outputs, {
      mode: "live",
      replayNote: `Cached LLM extraction (${cached.providers.join(" + ")}); decision engine computed fresh.`,
      providers: cached.providers,
      llmCalls: 0,
      durationMs: Math.max(1, Date.now() - started),
      promptVersion: PROMPT_VERSION,
      transcriptHashes,
      warnings: [],
    });
  }

  const warnings: string[] = [];
  let llmCalls = 0;
  const countCall = () => {
    llmCalls++;
  };

  emit(
    "extracting",
    `Extracting atomic claims blindly (${earlier.turns.length} + ${later.turns.length} turns) via ${primary.label}…`,
  );
  const [extE, extL, checkE, checkL] = await Promise.all([
    extractTranscript(primary, earlier, "primary", countCall),
    extractTranscript(primary, later, "primary", countCall),
    extractTranscript(secondary, earlier, "check", countCall).catch((e) => {
      warnings.push(`Second extraction pass (earlier) failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
    extractTranscript(secondary, later, "check", countCall).catch((e) => {
      warnings.push(`Second extraction pass (later) failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
  ]);

  emit("verifying", "Verifying verbatim quotes, parsing time halos, and classifying hedges…");
  const vE = verifyExtraction(earlier, extE, checkE, "E");
  const vL = verifyExtraction(later, extL, checkL, "L");

  emit("aligning", "Running answer-blind QUD alignment and independent recall cross-check…");
  const [alignment, smoke] = await Promise.all([
    callStructured(primary, ALIGNMENT_SYSTEM, alignmentPrompt(vE.claims, vL.claims), AlignmentSchema).then((r) => {
      llmCalls++;
      return r;
    }),
    callStructured(secondary, SMOKE_SYSTEM, smokePrompt(earlier, later), SmokeSchema)
      .then((r) => {
        llmCalls++;
        return r;
      })
      .catch((e) => {
        warnings.push(`Smoke detector cross-check failed: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
  ]);

  let recheck = null;
  if (smoke && smoke.flags.length) {
    const relatedTurns = new Set<string>();
    for (const rel of alignment.relations) {
      const a = vE.claims.find((c) => c.id === rel.from) ?? vL.claims.find((c) => c.id === rel.from);
      const b = vE.claims.find((c) => c.id === rel.to) ?? vL.claims.find((c) => c.id === rel.to);
      if (a && b && a.side !== b.side) {
        const eT = a.side === "earlier" ? a.turn : b.turn;
        const lT = a.side === "later" ? a.turn : b.turn;
        relatedTurns.add(`${eT}:${lT}`);
      }
    }
    const missingPairs: { e: (typeof vE.claims)[number]; l: (typeof vL.claims)[number] }[] = [];
    for (const f of smoke.flags) {
      if (relatedTurns.has(`${f.earlierTurn}:${f.laterTurn}`)) continue;
      const eClaim = vE.claims.find((c) => c.turn === f.earlierTurn);
      const lClaim = vL.claims.find((c) => c.turn === f.laterTurn);
      if (eClaim && lClaim) missingPairs.push({ e: eClaim, l: lClaim });
    }
    if (missingPairs.length) {
      emit("rechecking", `Checking ${missingPairs.length} additional cross-check pair(s) answer-blind…`);
      recheck = await callStructured(primary, ALIGNMENT_SYSTEM, recheckPrompt(missingPairs), RecheckSchema)
        .then((r) => {
          llmCalls++;
          return r;
        })
        .catch(() => null);
    }
  }

  const outputs: LlmOutputs = {
    extraction: { earlier: extE, later: extL },
    extractionCheck: checkE && checkL ? { earlier: checkE, later: checkL } : null,
    alignment,
    smoke,
    recheck,
  };

  const usedProviders = [...new Set([primary.label, secondary.label])];
  writeCache({ key, providers: usedProviders, llmCalls, outputs });

  emit("scoring", "Computing deterministic verdicts, STN temporal check, and score ledgers…");
  return runEngine(transcriptA, transcriptB, outputs, {
    mode: "live",
    replayNote: null,
    providers: usedProviders,
    llmCalls,
    durationMs: Math.max(1, Date.now() - started),
    promptVersion: PROMPT_VERSION,
    transcriptHashes,
    warnings,
  });
}
