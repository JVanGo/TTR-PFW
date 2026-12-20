import { KLASSIERUNG_BANDS, type Klassierung } from "@/lib/klassierung";

// The small-category rule judged by DTR bands instead of FLTT classes — the
// decision itself, kept free of file access so the season simulation can use
// it. Which category a placement is in and who entered it is worked out in
// tournament-entries.ts (dtrBandSpec) and ttr-simulation-io.ts.

export const SMALL_CATEGORY_THRESHOLD = 6;

export interface DtrBandSpec {
  source: string;
  category: string;
  /** Adult: FLTT classes the draw is open to. null = youth (entrants = the placer's connected group). */
  drawClasses: Klassierung[] | null;
  /** Weakest DTR band in the category's "higher" group. */
  thresholdBand: Klassierung;
  /** A-B1 / A1-A3: a placer is judged by how many entrants share their own DTR band. */
  perBand: boolean;
}

/** What a placement carries into the simulation when the DTR-band rule is on. */
export interface DtrBandCheck {
  spec: DtrBandSpec;
  /** Every entrant (placer included): simulation key + FLTT class on the day, the fallback band for a player with no DTR. */
  entrants: { key: string; flttClass: Klassierung | null }[];
  /** What the FLTT-class rule decided, kept for comparison. */
  flttClassReduced: boolean;
}

/** Strength rank of a band: D3 = 0 ... A1 = 11. */
function bandRank(band: Klassierung): number {
  return KLASSIERUNG_BANDS.indexOf(band);
}

/**
 * The DTR-band rule for one placer. `entrantBands` is every entrant's DTR band
 * (the placer's included). Reduced when the placer is in the higher group and
 * fewer than 6 entrants are (per band in A-B1 / A1-A3).
 */
export function decideByDtrBand(
  spec: DtrBandSpec,
  placerBand: Klassierung,
  entrantBands: Klassierung[],
): { reduced: boolean; count: number } {
  const threshold = bandRank(spec.thresholdBand);
  const count = spec.perBand
    ? entrantBands.filter((b) => b === placerBand).length
    : entrantBands.filter((b) => bandRank(b) >= threshold).length;
  if (bandRank(placerBand) < threshold) return { reduced: false, count };
  return { reduced: count < SMALL_CATEGORY_THRESHOLD, count };
}
