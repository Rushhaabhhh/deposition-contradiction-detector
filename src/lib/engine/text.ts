import {
  COMMITMENT,
  DAY_PARTS,
  quantityHalo,
  timeHaloMinutes,
  type Hedge,
  type Interval,
  type ParsedTranscript,
  type Side,
  type Turn,
} from "./types";

/**
 * Deterministic text analysis (zero LLM):
 *  1. Court-reporter Q/A transcript parser (page:line citations + objection stripping)
 *  2. Verbatim quote span locator
 *  3. Clock-time & quantity interval arithmetic with pragmatic halos
 *  4. Hedge classification (approximators vs. shields, Prince/Frader/Bosk 1982)
 */

// ── 1. Transcript Parsing & Verbatim Span Matching ──────────────────────────

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

const DATE_RE =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i;
const NUMERIC_DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const Q_RE = /^\s*(?:Q|QUESTION)\s*[:.)]\s*(.*)$/i;
const A_RE = /^\s*(?:A|ANSWER)\s*[:.)]\s*(.*)$/i;
const WITNESS_RE = /deposition\s+of\s+([A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*){0,3})/i;
const PAGE_RE = /^\s*(?:[-—=*\s]*)?page\s+(\d+)(?:[-—=*\s]*)?$/i;
const LINE_NUM_RE = /^\s*(\d{1,2})\s{2,}(.*)$/;
const INLINE_CITE_RE = /^\s*(?:\[p?\.?\s*(\d+:\d+)\]|p\.\s*(\d+:\d+))\s+(.*)$/i;
const EXAMINER_RE = /^\s*BY\s+(?:MR|MS|MRS|DR|ATTORNEY)\.?\s+[A-Z][A-Z\s.'-]+:\s*$/i;
const OBJECTION_RE =
  /^\s*(?:(?:MR|MS|MRS|DR)\.?\s+[A-Z][A-Z\s.'-]*|COUNSEL|THE\s+COURT|THE\s+VIDEOGRAPHER):\s*(.+)$/;

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export function parseDate(text: string): { iso: string; label: string; short: string } | null {
  const m = text.match(DATE_RE);
  if (m) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    const day = Number(m[2]);
    const year = Number(m[3]);
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { iso, label: `${cap(m[1])} ${day}, ${year}`, short: `${cap(m[1]).slice(0, 3)} ${year}` };
  }
  const n = text.match(NUMERIC_DATE_RE);
  if (n) {
    const month = Number(n[2]) - 1;
    const name = cap(MONTHS[month] ?? "");
    return { iso: `${n[1]}-${n[2]}-${n[3]}`, label: `${name} ${Number(n[3])}, ${n[1]}`, short: `${name.slice(0, 3)} ${n[1]}` };
  }
  return null;
}

export function parseTranscript(raw: string, side: Side, fallbackLabel: string): ParsedTranscript {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const header: string[] = [];
  const turns: Turn[] = [];
  let current: { q: string[]; a: string[]; citation: string | null; objections: string[] } | null = null;
  let mode: "q" | "a" | null = null;
  let currentPage: number | null = null;

  const flush = () => {
    if (current && (current.q.length || current.a.length)) {
      turns.push({
        index: turns.length + 1,
        question: current.q.join(" ").replace(/\s+/g, " ").trim(),
        answer: current.a.join(" ").replace(/\s+/g, " ").trim(),
        ...(current.citation ? { citation: current.citation } : {}),
        ...(current.objections.length ? { objections: current.objections } : {}),
      });
    }
  };

  for (const rawLine of lines) {
    const pageMatch = rawLine.match(PAGE_RE);
    if (pageMatch) {
      currentPage = Number(pageMatch[1]);
      continue;
    }

    let line = rawLine;
    let lineCite: string | null = null;

    const inlineCite = line.match(INLINE_CITE_RE);
    if (inlineCite) {
      lineCite = `p. ${inlineCite[1] ?? inlineCite[2]}`;
      line = inlineCite[3];
    } else {
      const ln = line.match(LINE_NUM_RE);
      if (ln && Number(ln[1]) >= 1 && Number(ln[1]) <= 25) {
        if (currentPage !== null) lineCite = `p. ${currentPage}:${ln[1]}`;
        line = ln[2];
      }
    }

    if (EXAMINER_RE.test(line)) continue;

    const obj = line.match(OBJECTION_RE);
    if (obj && current) {
      current.objections.push(line.trim());
      continue;
    }

    const q = line.match(Q_RE);
    const a = line.match(A_RE);
    if (q) {
      flush();
      current = { q: [q[1]], a: [], citation: lineCite, objections: [] };
      mode = "q";
    } else if (a) {
      if (!current) current = { q: [], a: [], citation: lineCite, objections: [] };
      if (!current.citation && lineCite) current.citation = lineCite;
      current.a.push(a[1]);
      mode = "a";
    } else if (line.trim()) {
      if (!current) header.push(line.trim());
      else if (mode === "q") current.q.push(line.trim());
      else if (mode === "a") current.a.push(line.trim());
    }
  }
  flush();

  const headerText = header.join(" ");
  const date = parseDate(headerText) ?? null;
  const witness = headerText.match(WITNESS_RE)?.[1]?.trim() ?? null;
  return {
    side,
    raw,
    title: header[0] ?? fallbackLabel,
    witness,
    dateISO: date?.iso ?? null,
    dateLabel: date?.label ?? fallbackLabel,
    shortLabel: date?.short ?? fallbackLabel,
    turns: turns.filter((t) => t.answer.length > 0),
  };
}

export function orderTranscripts(a: string, b: string) {
  const pa = parseTranscript(a, "earlier", "Deposition 1");
  const pb = parseTranscript(b, "earlier", "Deposition 2");
  const swap = pa.dateISO && pb.dateISO ? pa.dateISO > pb.dateISO : false;
  const [first, second] = swap ? [b, a] : [a, b];
  return {
    swapped: swap,
    earlier: parseTranscript(first, "earlier", swap ? "Deposition 2" : "Deposition 1"),
    later: parseTranscript(second, "later", swap ? "Deposition 1" : "Deposition 2"),
  };
}

export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B`´]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const q = normalizeForMatch(quote).replace(/^["'\s]+|["'.,;:!?\s]+$/g, "");
  if (!q) return null;
  const map: number[] = [];
  let norm = "";
  let lastSpace = false;
  for (let i = 0; i < text.length; i++) {
    let ch = text[i];
    if (/[\u2018\u2019\u201B`´]/.test(ch)) ch = "'";
    else if (/[\u201C\u201D\u201F]/.test(ch)) ch = '"';
    else if (/[\u2013\u2014]/.test(ch)) ch = "-";
    ch = ch.toLowerCase();
    if (/\s/.test(ch)) {
      if (lastSpace) continue;
      ch = " ";
      lastSpace = true;
    } else lastSpace = false;
    norm += ch;
    map.push(i);
  }
  const idx = norm.indexOf(q);
  if (idx < 0) return null;
  return { start: map[idx], end: map[idx + q.length - 1] + 1 };
}

// ── 2. Time & Quantity Interval Arithmetic ──────────────────────────────────

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, dozen: 12,
};

interface TimePoint {
  minutes: number;
  minuteOfHour: number;
}

function toMinutes(hour: number, minute: number, mer: "am" | "pm" | null, hint: "am" | "pm" | null): number {
  let h = hour;
  const m = mer ?? hint;
  if (h === 12) h = m === "am" ? 24 : 12;
  else if (m === "pm") h += 12;
  else if (m === "am") {
    if (h <= 5) h += 24;
  } else if (h >= 1 && h <= 11) h += 12;
  return h * 60 + minute;
}

function wordNumber(w: string): number | null {
  if (/^\d+$/.test(w)) return Number(w);
  if (w in NUM_WORDS) return NUM_WORDS[w];
  const parts = w.split("-");
  if (parts.length === 2 && parts[0] in NUM_WORDS && parts[1] in NUM_WORDS) return NUM_WORDS[parts[0]] + NUM_WORDS[parts[1]];
  return null;
}

export function parseTimePoints(text: string, hint: "am" | "pm" | null = null): TimePoint[] {
  const s = text.toLowerCase().replace(/[\u2013\u2014]/g, "-");
  const points: { pos: number; p: TimePoint }[] = [];
  const taken: [number, number][] = [];
  const free = (a: number, b: number) => taken.every(([x, y]) => b <= x || a >= y);
  const add = (pos: number, len: number, p: TimePoint) => {
    if (!free(pos, pos + len)) return;
    taken.push([pos, pos + len]);
    points.push({ pos, p });
  };

  for (const m of s.matchAll(/\bmidnight\b/g)) add(m.index!, m[0].length, { minutes: 1440, minuteOfHour: 0 });
  for (const m of s.matchAll(/\bnoon\b/g)) add(m.index!, m[0].length, { minutes: 720, minuteOfHour: 0 });

  for (const m of s.matchAll(/\b(half|quarter)\s+(past|to|after|before)\s+([a-z]+|\d{1,2})\b/g)) {
    const h = wordNumber(m[3]);
    if (h === null || h < 1 || h > 12) continue;
    const delta = m[1] === "half" ? 30 : 15;
    const forward = m[2] === "past" || m[2] === "after";
    const hour = forward ? h : h - 1 || 12;
    const minute = forward ? delta : 60 - delta;
    add(m.index!, m[0].length, { minutes: toMinutes(hour, minute, null, hint), minuteOfHour: minute });
  }

  for (const m of s.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|o'clock)?(?![\d])(?!\s*(?:st|nd|rd|th)\b)/g)) {
    const before = s.slice(Math.max(0, m.index! - 12), m.index!);
    if (/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+$/.test(before)) continue;
    const hour = Number(m[1]);
    if (hour < 0 || hour > 23) continue;
    const minute = m[2] ? Number(m[2]) : 0;
    if (minute > 59) continue;
    const merRaw = m[3]?.replace(/[\s.]/g, "") ?? null;
    const mer = merRaw === "am" ? "am" : merRaw === "pm" ? "pm" : null;
    const minutes = hour > 12 ? hour * 60 + minute : toMinutes(hour, minute, mer, hint);
    add(m.index!, m[0].length, { minutes, minuteOfHour: minute });
  }

  for (const m of s.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:[\s-](fifteen|thirty|forty-five|o'clock))?\b/g)) {
    const hour = NUM_WORDS[m[1]];
    const minute = m[2] === "fifteen" ? 15 : m[2] === "thirty" ? 30 : m[2] === "forty-five" ? 45 : 0;
    add(m.index!, m[0].length, { minutes: toMinutes(hour, minute, null, hint), minuteOfHour: minute });
  }

  return points.sort((a, b) => a.pos - b.pos).map((x) => x.p);
}

export function parseTimeInterval(text: string | null, hint: "am" | "pm" | null = null): Interval | null {
  if (!text) return null;
  const pts = parseTimePoints(text, hint);
  if (!pts.length) return null;
  const lo = pts.reduce((a, b) => (b.minutes < a.minutes ? b : a));
  const hi = pts.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  return {
    lo: lo.minutes,
    hi: hi.minutes,
    haloLo: timeHaloMinutes(lo.minuteOfHour),
    haloHi: timeHaloMinutes(hi.minuteOfHour),
    text,
    kind: "time",
  };
}

const VAGUE_QUANTITIES: Record<string, [number, number]> = {
  "a couple": [2, 3], couple: [2, 3], "a few": [2, 4], few: [2, 4], several: [3, 7], "a handful": [3, 6],
};

export function parseQuantityInterval(text: string | null, unit: string | null = null): Interval | null {
  if (!text) return null;
  const s = text.toLowerCase();
  for (const [k, [a, b]] of Object.entries(VAGUE_QUANTITIES)) {
    if (new RegExp(`\\b${k}\\b`).test(s)) return { lo: a, hi: b, haloLo: 0, haloHi: 0, text, kind: "quantity", unit };
  }
  const nums: number[] = [];
  for (const m of s.matchAll(/\b\d+(?:\.\d+)?\b|\b[a-z]+(?:-[a-z]+)?\b/g)) {
    const w = m[0];
    const n = /^\d/.test(w) ? Number(w) : wordNumber(w);
    if (n !== null) nums.push(n);
  }
  if (!nums.length) return null;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  return { lo, hi, haloLo: quantityHalo(lo), haloHi: quantityHalo(hi), text, kind: "quantity", unit };
}

export function parseWindow(text: string | null, hint: "am" | "pm" | null = null): Interval | null {
  if (!text) return null;
  const s = text.toLowerCase();
  const keys = Object.keys(DAY_PARTS).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (s.includes(k) || (k === "night" && /\bnight\b/.test(s))) {
      const d = DAY_PARTS[k];
      return { lo: d.start, hi: d.end, haloLo: d.halo, haloHi: d.halo, text, kind: "window" };
    }
  }
  const t = parseTimeInterval(text, hint);
  return t ? { ...t, kind: "window" } : null;
}

export function formatClock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${h24 < 12 ? "am" : "pm"}`;
}

export function formatAmount(v: number, iv: Interval): string {
  if (iv.kind === "quantity") return `${+v.toFixed(2)}${iv.unit ? " " + iv.unit : ""}`;
  return formatClock(v);
}

export function formatSpan(iv: Interval): string {
  if (iv.lo === iv.hi) return formatAmount(iv.lo, iv);
  return `${formatAmount(iv.lo, iv)}–${formatAmount(iv.hi, iv)}`;
}

export function formatDuration(minutes: number, unit: "minutes" | string = "minutes"): string {
  if (unit !== "minutes") return `${+minutes.toFixed(2)}${unit ? " " + unit : ""}`;
  const m = Math.round(minutes * 10) / 10;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}

export interface Gap {
  raw: number;
  allowance: number;
  direction: "a<b" | "b<a" | "overlap";
}

export function intervalGap(a: Interval, b: Interval): Gap {
  if (a.hi < b.lo) return { raw: b.lo - a.hi, allowance: a.haloHi + b.haloLo, direction: "a<b" };
  if (b.hi < a.lo) return { raw: a.lo - b.hi, allowance: b.haloHi + a.haloLo, direction: "b<a" };
  return { raw: 0, allowance: 0, direction: "overlap" };
}

export function residual(g: Gap): number {
  if (g.raw <= 0 || g.raw <= g.allowance) return 0;
  return 1 - g.allowance / g.raw;
}

export function temporalRelation(a: Interval | null, b: Interval | null): "overlap" | "disjoint" | "borderline" | "unknown" {
  if (!a || !b) return "unknown";
  const g = intervalGap(a, b);
  if (g.direction === "overlap") return "overlap";
  return g.raw > g.allowance ? "disjoint" : "borderline";
}

// ── 3. Hedge Classification (Approximators vs. Shields) ─────────────────────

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

function normHedge(s: string) {
  return s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9:'.\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function findAll(text: string, phrase: string): number[] {
  const out: number[] = [];
  const re = new RegExp(`(^|[^a-z'])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^a-z'])`, "g");
  for (const m of text.matchAll(re)) out.push(m.index! + m[1].length);
  return out;
}

function nearValue(text: string, pos: number, len: number, radius = 2): boolean {
  const before = text.slice(0, pos).trim().split(" ").filter(Boolean).slice(-radius);
  const after = text.slice(pos + len).trim().split(" ").filter(Boolean).slice(0, radius + 1);
  return [...before, ...after].some((t) => VALUE_TOKEN.test(t.replace(/[.,]$/, "")));
}

export function classifyHedges(quote: string): Hedge[] {
  const t = normHedge(quote);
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
      const rounder = (p === "maybe" || p === "perhaps") && nearValue(t, pos, p.length);
      take(p, pos, rounder ? "approximator" : "possibility");
    }
  }
  for (const p of APPROXIMATORS) for (const pos of findAll(t, p)) take(p, pos, "approximator");
  return hedges;
}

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
  const t = normHedge(quote);
  return NON_MEMORY.some((p) => findAll(t, p).length > 0);
}
