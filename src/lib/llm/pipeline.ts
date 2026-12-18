import { findSampleCase } from "@/data/samples";
import { normalizeForMatch, orderTranscripts, runEngine, verifyExtraction } from "../engine";
import type { AnalysisResult, ParsedTranscript } from "../engine/types";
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
import {
  callStructured,
  getConfiguredProviders,
  type ProviderConfig,
  type SessionKeyOverride,
} from "./providers";

export class NeedsApiKeyError extends Error {
  constructor() {
    super(
      "No LLM API key is configured. Add a key via the in-app API Key dialog (session-only) or in .env.local to analyze custom transcripts, or choose one of the 6 bundled cases.",
    );
    this.name = "NeedsApiKeyError";
  }
}

export interface AnalyzeOptions {
  sessionKey?: SessionKeyOverride | null;
  /** Optional thorough mode (runs dual-pass + smoke cross-check even with 1 provider). Default: fast 2-round-trip mode. */
  thorough?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: string, detail: string) => void;
}

const CHUNK_TURN_THRESHOLD = 18;
const CHUNK_WORD_THRESHOLD = 6_000;
const CHUNK_SIZE = 12;
const CHUNK_OVERLAP = 2;
const MAX_CONCURRENCY = 4;

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Extracts claims from a single transcript blindly.
 * - Uses per-transcript extraction cache so editing Dep II never re-extracts Dep I.
 * - Uses map-reduce chunking ONLY when a transcript exceeds 18 turns or 6,000 words.
 */
async function extractTranscript(
  provider: ProviderConfig,
  transcript: ParsedTranscript,
  variant: "primary" | "check",
  onCall: () => void,
  signal?: AbortSignal,
  tenantScope = "server",
): Promise<Extraction> {
  const key = extractionCacheKey(transcript.raw, `${tenantScope}:${provider.id}:${provider.model}`, variant);
  const cached = readExtractionCache(key);
  if (cached) return cached;

  const needsChunking =
    transcript.turns.length > CHUNK_TURN_THRESHOLD || wordCount(transcript.raw) > CHUNK_WORD_THRESHOLD;

  let result: Extraction;
  if (!needsChunking) {
    result = await callStructured(
      provider,
      extractionSystem(variant),
      extractionPrompt(transcript, variant),
      ExtractionSchema,
      signal,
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
            signal,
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

/**
 * Fast, lean 2-round-trip pipeline (3 calls default; 2 calls when Dep I is cached):
 *   Round-trip 1 (parallel, blind): Extract Earlier + Extract Later
 *   Round-trip 2 (answer-blind):    Align QUDs (+ optional smoke check if 2nd provider configured)
 *   Deterministic Judge (code):     Verify quotes, halos, hedges, set algebra, STN, D×C×R×G
 */
export async function analyzeTranscripts(
  transcriptA: string,
  transcriptB: string,
  options: AnalyzeOptions = {},
): Promise<AnalysisResult> {
  const started = Date.now();
  const emit = options.onProgress ?? (() => {});
  const { signal } = options;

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

  const providers = getConfiguredProviders(options.sessionKey);
  const fixture = findSampleCase(transcriptA, transcriptB);

  // If no API key is configured, bundled sample cases run immediately in offline Sample Mode.
  // Whenever any API key is provided (Anthropic prioritized by default), run live automatically.
  if (!providers.length && fixture) {
    emit("scoring", "Computing deterministic verdicts and score ledgers…");
    return runEngine(transcriptA, transcriptB, fixture.outputs, {
      mode: "replay",
      replayNote: `Sample Mode for “${fixture.title}” — LLM outputs are recorded; every verdict and score is computed live in code.`,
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
  const hasDistinctSecondary = providers.length > 1;
  const runDualPass = Boolean(options.thorough || hasDistinctSecondary);
  const secondary = providers[1] ?? primary;
  const tenantScope = options.sessionKey ? `sess:${sha256Short(options.sessionKey.apiKey)}` : "server";

  const providerKey = runDualPass
    ? `${tenantScope}|${primary.id}:${primary.model}|${secondary.id}:${secondary.model}|dual`
    : `${tenantScope}|${primary.id}:${primary.model}|fast`;
  const key = cacheKey(earlier.raw, later.raw, providerKey);

  const cached = readCache(key);
  if (cached) {
    emit("scoring", "Loaded cached extraction; computing deterministic verdicts…");
    return runEngine(transcriptA, transcriptB, cached.outputs, {
      mode: "live",
      replayNote: `Cached extraction (${cached.providers.join(" + ")}); verdicts and scores computed fresh.`,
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

  // Round-trip 1: Parallel blind extraction (1 call per transcript in fast mode; 2 when a 2nd provider is configured)
  emit(
    "extracting",
    `Reading depositions blindly (${earlier.turns.length} + ${later.turns.length} turns) via ${primary.label}…`,
  );

  let extE: Extraction;
  let extL: Extraction;
  let checkE: Extraction | null = null;
  let checkL: Extraction | null = null;

  if (runDualPass) {
    [extE, extL, checkE, checkL] = await Promise.all([
      extractTranscript(primary, earlier, "primary", countCall, signal, tenantScope),
      extractTranscript(primary, later, "primary", countCall, signal, tenantScope),
      extractTranscript(secondary, earlier, "check", countCall, signal, tenantScope).catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        warnings.push(`Second extraction pass (earlier) skipped: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
      extractTranscript(secondary, later, "check", countCall, signal, tenantScope).catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        warnings.push(`Second extraction pass (later) skipped: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
    ]);
  } else {
    [extE, extL] = await Promise.all([
      extractTranscript(primary, earlier, "primary", countCall, signal, tenantScope),
      extractTranscript(primary, later, "primary", countCall, signal, tenantScope),
    ]);
  }

  emit("verifying", "Verifying verbatim quotes, pragmatic halos, and hedges…");
  const vE = verifyExtraction(earlier, extE, checkE, "E");
  const vL = verifyExtraction(later, extL, checkL, "L");

  // Round-trip 2: Answer-blind alignment (always 1 call; + optional smoke cross-check in parallel if dual-pass)
  emit("aligning", "Running answer-blind question alignment…");
  let alignment;
  let smoke = null;

  if (runDualPass) {
    [alignment, smoke] = await Promise.all([
      callStructured(primary, ALIGNMENT_SYSTEM, alignmentPrompt(vE.claims, vL.claims), AlignmentSchema, signal).then(
        (r) => {
          llmCalls++;
          return r;
        },
      ),
      callStructured(secondary, SMOKE_SYSTEM, smokePrompt(earlier, later), SmokeSchema, signal)
        .then((r) => {
          llmCalls++;
          return r;
        })
        .catch((e) => {
          if (e instanceof DOMException && e.name === "AbortError") throw e;
          warnings.push(`Cross-check skipped: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        }),
    ]);
  } else {
    alignment = await callStructured(
      primary,
      ALIGNMENT_SYSTEM,
      alignmentPrompt(vE.claims, vL.claims),
      AlignmentSchema,
      signal,
    );
    llmCalls++;
  }

  // Optional targeted recheck if smoke detector flagged an unaligned turn pair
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
      emit("rechecking", `Checking ${missingPairs.length} cross-check pair(s) answer-blind…`);
      recheck = await callStructured(primary, ALIGNMENT_SYSTEM, recheckPrompt(missingPairs), RecheckSchema, signal)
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

  const usedProviders = runDualPass ? [...new Set([primary.label, secondary.label])] : [primary.label];
  writeCache({ key, providers: usedProviders, llmCalls, outputs });

  emit("scoring", "Computing deterministic verdicts, STN timeline check, and score ledgers…");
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
