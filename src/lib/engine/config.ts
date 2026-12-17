/**
 * Every tunable number in the system lives here. Nothing else in the engine
 * contains a magic constant. The UI renders this file's values so a lawyer
 * can see exactly what assumptions produced a score.
 */

/** The two doubt sizes. Every penalty is one of these. */
export const SMALL_DOUBT = 0.9;
export const REAL_DOUBT = 0.6;

/** Derivation strength (factor D). */
export const DERIVATION = {
  lexical: 1.0, // follows from word meaning alone
  worldStrict: SMALL_DOUBT, // physical / logical fact about the world
  worldDefault: REAL_DOUBT, // common-sense default that usually but not always holds
  anchoredReconciliation: REAL_DOUBT, // the record itself supports an innocent reading
} as const;

/** Commitment (factor C), by shield class (Prince, Frader & Bosk 1982). */
export const COMMITMENT = {
  asserted: 1.0,
  plausibility: SMALL_DOUBT, // "I think", "I believe"
  possibility: REAL_DOUBT, // "might", "maybe" scoped over the whole proposition
} as const;

/** Grounding (factor G): each alignment guess costs a small doubt. */
export const GROUNDING_PER_ASSUMPTION = SMALL_DOUBT;
/** A claim produced by only one of the two extraction runs. */
export const GROUNDING_SINGLE_RUN = SMALL_DOUBT;

/** Display bands (scores rank; logic dismisses - bands never hide anything). */
export const BANDS = { high: 75, medium: 45 } as const;

/**
 * Halo rule (Lasersohn 1999, Krifka 2007): halo = half the granularity of the
 * stated value. Granularity is read off how precisely the value was stated.
 */
export function timeHaloMinutes(minute: number): number {
  if (minute === 0) return 30; // round hour  -> +/-30
  if (minute === 30) return 15; // half hour  -> +/-15
  if (minute === 15 || minute === 45) return 7.5; // quarter -> +/-7.5
  if (minute % 5 === 0) return 2.5; // 5-minute mark -> +/-2.5
  return 0.5; // exact minute
}

/**
 * Quantities: granularity is the largest power of ten dividing the number
 * (a trailing 5 means granularity 5). Halo = half of that, capped at 10% of
 * the value so "100" does not stretch to +/-50.
 */
export function quantityHalo(value: number): number {
  const abs = Math.abs(value);
  if (abs === 0) return 0;
  if (!Number.isInteger(abs)) {
    const decimals = (abs.toString().split(".")[1] ?? "").length;
    return 0.5 * Math.pow(10, -decimals);
  }
  let g = 1;
  while (abs % (g * 10) === 0) g *= 10;
  if (g === 1 && abs % 5 === 0) g = 5;
  return Math.min(g / 2, Math.max(0.5, 0.1 * abs));
}

/**
 * Vague day-part windows, in minutes from midnight of the reference day.
 * Window edges are themselves vague, so they carry a halo too.
 */
export const DAY_PARTS: Record<string, { start: number; end: number; halo: number }> = {
  morning: { start: 5 * 60, end: 12 * 60, halo: 60 },
  afternoon: { start: 12 * 60, end: 17 * 60, halo: 60 },
  evening: { start: 17 * 60, end: 24 * 60, halo: 60 },
  night: { start: 20 * 60, end: 30 * 60, halo: 60 },
  "all day": { start: 6 * 60, end: 24 * 60, halo: 60 },
};
