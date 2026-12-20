import { KLASSIERUNG_BOUNDARIES, KLASSIERUNG_BANDS, type Klassierung } from "@/lib/klassierung";

// Alternatives to the live small-category rule (which judges by FLTT
// classes), each opt-in via SMALL_CATEGORY_RULE — the decisions themselves,
// kept free of file access so the season simulation can use them. Which
// category a placement is in and who entered it is worked out in
// tournament-entries.ts and ttr-simulation-io.ts. Rule texts for the
// DëschtennisRating document: docs/small-category-rule.md.
//
//  - "dtr-band" (Jeff, 2026-12-20): the category's "higher" group is judged
//    by each player's DTR band before the tournament instead of FLTT class.
//  - "rating-window" (Jeff, 2026-12-20, parked for later): no bands at all —
//    a placer is reduced when fewer than 6 entrants of their category
//    (themselves included) had a DTR no more than RATING_WINDOW below theirs.

export const SMALL_CATEGORY_THRESHOLD = 6;

/** "rating-window" rule: how far below the placer an entrant still counts as their equal. */
export const RATING_WINDOW = 100;

export type SmallCategoryAlternative = "dtr-band" | "rating-window";

/** Who entered a category: rebuilt from the day's games (see ttr-simulation-io.ts). */
export interface DrawSpec {
  source: string;
  category: string;
  /** Adult: FLTT classes the draw is open to. null = youth (entrants = the placer's connected group). */
  drawClasses: Klassierung[] | null;
}

export interface DtrBandSpec extends DrawSpec {
  /** Weakest DTR band in the category's "higher" group. */
  thresholdBand: Klassierung;
  /** A-B1 / A1-A3: a placer is judged by how many entrants share their own DTR band. */
  perBand: boolean;
}

interface CheckBase {
  /** Every entrant (placer included): simulation key + FLTT class on the day, the fallback for a player with no DTR. */
  entrants: { key: string; flttClass: Klassierung | null }[];
  /** What the FLTT-class rule decided, kept for comparison. */
  flttClassReduced: boolean;
}

/** What a placement carries into the simulation when an alternative rule is on. */
export type SmallCategoryCheck =
  | (CheckBase & { rule: "dtr-band"; spec: DtrBandSpec })
  | (CheckBase & { rule: "rating-window"; spec: DrawSpec });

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

/**
 * The rating-window rule for one placer. `entrantRatings` is every entrant's
 * DTR before the tournament (the placer's included). Reduced when fewer than
 * 6 of them are at most RATING_WINDOW below the placer, or above.
 */
export function decideByRatingWindow(
  placerRating: number,
  entrantRatings: number[],
): { reduced: boolean; count: number } {
  const floor = placerRating - RATING_WINDOW;
  const count = entrantRatings.filter((r) => r >= floor).length;
  return { reduced: count < SMALL_CATEGORY_THRESHOLD, count };
}

/** Stand-in DTR for an entrant with none: the middle of their FLTT class's DTR band. */
export function ratingForClass(cls: Klassierung): number {
  const band = KLASSIERUNG_BOUNDARIES.find((b) => b.label === cls)!;
  return band.max == null ? band.min + 50 : Math.round((band.min + band.max) / 2);
}
