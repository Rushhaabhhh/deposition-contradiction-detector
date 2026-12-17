import { DAY_PARTS, quantityHalo, timeHaloMinutes } from "./config";
import type { Interval } from "./types";

/**
 * Deterministic parsing of the time / quantity expressions witnesses use.
 * The LLM only points at the verbatim text; all arithmetic happens here.
 *
 * Times are minutes from midnight at the START of the reference day.
 * Midnight is 1440 (the end of that day), and 1-5 am is treated as the
 * small hours following the reference evening (1440 + ...), which is how
 * witnesses talk about "that night".
 */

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
  if (h === 12) {
    h = m === "am" ? 24 : 12; // 12am = midnight (end of ref day); bare 12 = noon
  } else if (m === "pm") {
    h += 12;
  } else if (m === "am") {
    if (h <= 5) h += 24; // small hours after the reference evening
  } else {
    // no meridiem anywhere: 1-11 are read as afternoon/evening (testimony default)
    if (h >= 1 && h <= 11) h += 12;
  }
  return h * 60 + minute;
}

function wordNumber(w: string): number | null {
  if (/^\d+$/.test(w)) return Number(w);
  if (w in NUM_WORDS) return NUM_WORDS[w];
  const parts = w.split("-");
  if (parts.length === 2 && parts[0] in NUM_WORDS && parts[1] in NUM_WORDS) return NUM_WORDS[parts[0]] + NUM_WORDS[parts[1]];
  return null;
}

/** Extracts every clock time mentioned in a phrase. */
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

  // half past ten / quarter past seven / quarter to eight
  for (const m of s.matchAll(/\b(half|quarter)\s+(past|to|after|before)\s+([a-z]+|\d{1,2})\b/g)) {
    const h = wordNumber(m[3]);
    if (h === null || h < 1 || h > 12) continue;
    const delta = m[1] === "half" ? 30 : 15;
    const forward = m[2] === "past" || m[2] === "after";
    const hour = forward ? h : h - 1 || 12;
    const minute = forward ? delta : 60 - delta;
    add(m.index!, m[0].length, { minutes: toMinutes(hour, minute, null, hint), minuteOfHour: minute });
  }

  // 7:30, 10:30pm, 8.05 p.m., 7pm, 10 o'clock
  for (const m of s.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|o'clock)?(?![\d])(?!\s*(?:st|nd|rd|th)\b)/g)) {
    const before = s.slice(Math.max(0, m.index! - 12), m.index!);
    if (/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+$/.test(before)) continue; // a date, not a time
    const hour = Number(m[1]);
    if (hour < 0 || hour > 23) continue;
    const minute = m[2] ? Number(m[2]) : 0;
    if (minute > 59) continue;
    const merRaw = m[3]?.replace(/[\s.]/g, "") ?? null;
    const mer = merRaw === "am" ? "am" : merRaw === "pm" ? "pm" : null;
    // A bare number with no colon, meridiem or o'clock is only a time if this is a time phrase.
    const minutes = hour > 12 ? hour * 60 + minute : toMinutes(hour, minute, mer, hint);
    add(m.index!, m[0].length, { minutes, minuteOfHour: minute });
  }

  // ten, ten thirty, seven-thirty, ten o'clock
  for (const m of s.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:[\s-](fifteen|thirty|forty-five|o'clock))?\b/g)) {
    const hour = NUM_WORDS[m[1]];
    const minute = m[2] === "fifteen" ? 15 : m[2] === "thirty" ? 30 : m[2] === "forty-five" ? 45 : 0;
    add(m.index!, m[0].length, { minutes: toMinutes(hour, minute, null, hint), minuteOfHour: minute });
  }

  return points.sort((a, b) => a.pos - b.pos).map((x) => x.p);
}

/** A time expression -> stated interval + halos at each end. */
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

/** A quantity expression -> stated interval + halos. Handles ranges ("10 or 15", "10-15"). */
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

/** A span phrase ("all evening", "from 7 to 9") -> window interval with vague edges. */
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

/** Formats minutes-from-midnight as a clock time ("10:30 pm", "midnight"). */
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
  raw: number; // distance between nearest stated values (0 if they overlap)
  allowance: number; // sum of the halos at the facing ends
  direction: "a<b" | "b<a" | "overlap";
}

/** Distance between two intervals and how much of it normal imprecision explains. */
export function intervalGap(a: Interval, b: Interval): Gap {
  if (a.hi < b.lo) return { raw: b.lo - a.hi, allowance: a.haloHi + b.haloLo, direction: "a<b" };
  if (b.hi < a.lo) return { raw: a.lo - b.hi, allowance: b.haloHi + a.haloLo, direction: "b<a" };
  return { raw: 0, allowance: 0, direction: "overlap" };
}

/** Residual factor R: the share of the gap that imprecision cannot explain. 0 = fully explained. */
export function residual(g: Gap): number {
  if (g.raw <= 0 || g.raw <= g.allowance) return 0;
  return 1 - g.allowance / g.raw;
}

/**
 * Temporal relation between two (optional) time extents.
 * "overlap" if the stated extents overlap, "disjoint" if separated by more than
 * their halos, "borderline" if separated only within the halos.
 */
export function temporalRelation(a: Interval | null, b: Interval | null): "overlap" | "disjoint" | "borderline" | "unknown" {
  if (!a || !b) return "unknown";
  const g = intervalGap(a, b);
  if (g.direction === "overlap") return "overlap";
  return g.raw > g.allowance ? "disjoint" : "borderline";
}
