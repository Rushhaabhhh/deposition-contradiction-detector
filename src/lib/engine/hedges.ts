import { COMMITMENT } from "./config";
import type { Hedge } from "./types";

/**
 * Hedge classification (Prince, Frader & Bosk 1982):
 *  - approximators/rounders/adaptors change the VALUE ("around 10") -> handled by halos, no score effect
 *  - shields change the speaker's COMMITMENT ("I think I went out") -> factor C
 * Classification is done by code from the verbatim quote. The LLM is not consulted.
 */

const PLAUSIBILITY = [
  "i think", "i believe", "i guess", "i suppose", "i assume", "as far as i know",
  "as far as i can remember", "to my knowledge", "if i recall", "if i remember",
  "i'm not sure", "i am not sure", "probably", "i don't think", "i do not think",
  "i'd say", "i would say", "i'm pretty sure", "i'm fairly sure",
];
const POSSIBILITY = ["might have", "might've", "might", "may have", "maybe", "perhaps", "possibly", "could have", "could've"];
const APPROXIMATORS = [
  "around", "about", "approximately", "roughly", "or so", "give or take", "or something",
  "sort of", "kind of", "something like", "close to", "nearly", "almost", "-ish",
];
const NON_MEMORY = [
  "i don't remember", "i do not remember", "i don't recall", "i do not recall",
  "i can't remember", "i cannot remember", "i can't recall", "i cannot recall", "no recollection",
];

const VALUE_TOKEN = /^(\d{1,2}([:.]\d{2})?(am|pm)?|midnight|noon|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirty|fifteen|o'clock|\d+)$/;

function norm(s: string) {
  return s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9:'.\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function findAll(text: string, phrase: string): number[] {
  const out: number[] = [];
  const re = new RegExp(`(^|[^a-z'])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^a-z'])`, "g");
  for (const m of text.matchAll(re)) out.push(m.index! + m[1].length);
  return out;
}

/** True if a token within `radius` words of position is a time/number value. */
function nearValue(text: string, pos: number, len: number, radius = 2): boolean {
  const before = text.slice(0, pos).trim().split(" ").filter(Boolean).slice(-radius);
  const after = text.slice(pos + len).trim().split(" ").filter(Boolean).slice(0, radius + 1);
  return [...before, ...after].some((t) => VALUE_TOKEN.test(t.replace(/[.,]$/, "")));
}

export function classifyHedges(quote: string): Hedge[] {
  const t = norm(quote);
  const hedges: Hedge[] = [];
  const used: [number, number][] = [];
  const free = (a: number, b: number) => used.every(([x, y]) => b <= x || a >= y);
  const take = (phrase: string, pos: number, cls: Hedge["cls"]) => {
    if (!free(pos, pos + phrase.length)) return;
    used.push([pos, pos + phrase.length]);
    hedges.push({ cue: phrase, cls });
  };

  for (const p of PLAUSIBILITY) for (const pos of findAll(t, p)) take(p, pos, "plausibility");
  for (const p of POSSIBILITY) {
    for (const pos of findAll(t, p)) {
      // "maybe 10:30" / "midnight maybe" scope over a value -> approximator (rounder)
      const rounder = (p === "maybe" || p === "perhaps") && nearValue(t, pos, p.length);
      take(p, pos, rounder ? "approximator" : "possibility");
    }
  }
  for (const p of APPROXIMATORS) for (const pos of findAll(t, p)) take(p, pos, "approximator");
  return hedges;
}

/** Commitment = the weakest shield present (approximators do not reduce commitment). */
export function commitmentOf(hedges: Hedge[]): { value: number; cue: string | null } {
  let value: number = COMMITMENT.asserted;
  let cue: string | null = null;
  for (const h of hedges) {
    const v = h.cls === "plausibility" ? COMMITMENT.plausibility : h.cls === "possibility" ? COMMITMENT.possibility : 1;
    if (v < value) {
      value = v;
      cue = h.cue;
    }
  }
  return { value, cue };
}

export function hasNonMemoryCue(quote: string): boolean {
  const t = norm(quote);
  return NON_MEMORY.some((p) => findAll(t, p).length > 0);
}
