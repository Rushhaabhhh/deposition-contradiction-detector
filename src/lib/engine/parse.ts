import type { ParsedTranscript, Side, Turn } from "./types";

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

/**
 * Deterministic Q/A parser with court-reporter transcript support.
 * Handles multi-line Q/A, optional Page N headers, leading line numbers (1–25),
 * inline [page:line] citations, and separates counsel objections/colloquy out of
 * witness answer spans so verbatim matching never scores an attorney's objection.
 */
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

    // Counsel objection / colloquy — keep out of witness answer spans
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

/** Orders two transcripts chronologically (earlier first). Stable if dates are missing. */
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

/** Normalization used for verbatim matching (quotes, dashes, whitespace, case). */
export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B`´]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Finds a verbatim quote inside a text; returns offsets in the ORIGINAL text.
 * Tolerates differences in case, quote style, dashes and whitespace only.
 * Trailing punctuation on the quote is ignored.
 */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const q = normalizeForMatch(quote).replace(/^["'\s]+|["'.,;:!?\s]+$/g, "");
  if (!q) return null;
  // Build normalized text with an index map back to original offsets.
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
