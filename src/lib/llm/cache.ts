import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Extraction, LlmOutputs } from "../schema";
import { PROMPT_VERSION } from "./prompts";

const CACHE_DIR = path.join(process.cwd(), ".cache", "analyses");
const EXT_CACHE_DIR = path.join(process.cwd(), ".cache", "extractions");

/** In-memory LRU fallback (always used when DISABLE_DISK_CACHE=true). */
const memAnalyses = new Map<string, CachedAnalysis>();
const memExtractions = new Map<string, Extraction>();
const MAX_MEM_ENTRIES = 100;

function diskEnabled(): boolean {
  if (process.env.VERCEL === "1") return false;
  return process.env.DISABLE_DISK_CACHE?.toLowerCase() !== "true";
}

function setMem<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_MEM_ENTRIES) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, value);
}

export function sha256Short(text: string): string {
  return crypto.createHash("sha256").update(text.replace(/\r\n?/g, "\n").trim()).digest("hex").slice(0, 16);
}

export interface CachedAnalysis {
  key: string;
  providers: string[];
  llmCalls: number;
  outputs: LlmOutputs;
}

export function cacheKey(earlierRaw: string, laterRaw: string, providerKey: string): string {
  return crypto
    .createHash("sha256")
    .update(`${PROMPT_VERSION}\n${providerKey}\n---\n${earlierRaw.trim()}\n---\n${laterRaw.trim()}`)
    .digest("hex")
    .slice(0, 24);
}

export function extractionCacheKey(
  transcriptRaw: string,
  providerKey: string,
  variant: "primary" | "check",
): string {
  return crypto
    .createHash("sha256")
    .update(`${PROMPT_VERSION}\n${providerKey}\n${variant}\n---\n${transcriptRaw.trim()}`)
    .digest("hex")
    .slice(0, 24);
}

export function readExtractionCache(key: string): Extraction | null {
  const hit = memExtractions.get(key);
  if (hit) return hit;
  if (!diskEnabled()) return null;
  try {
    const file = path.join(EXT_CACHE_DIR, `${key}.json`);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Extraction;
    setMem(memExtractions, key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function writeExtractionCache(key: string, value: Extraction): void {
  setMem(memExtractions, key, value);
  if (!diskEnabled()) return;
  try {
    fs.mkdirSync(EXT_CACHE_DIR, { recursive: true });
    fs.writeFileSync(path.join(EXT_CACHE_DIR, `${key}.json`), JSON.stringify(value, null, 2));
  } catch {
    // Non-fatal
  }
}

export function readCache(key: string): CachedAnalysis | null {
  const hit = memAnalyses.get(key);
  if (hit) return hit;
  if (!diskEnabled()) return null;
  try {
    const file = path.join(CACHE_DIR, `${key}.json`);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as CachedAnalysis;
    setMem(memAnalyses, key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function writeCache(entry: CachedAnalysis): void {
  setMem(memAnalyses, entry.key, entry);
  if (!diskEnabled()) return;
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(path.join(CACHE_DIR, `${entry.key}.json`), JSON.stringify(entry, null, 2));
  } catch {
    // Non-fatal
  }
}
