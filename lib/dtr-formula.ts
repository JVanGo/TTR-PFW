import type { AgeCategory } from "@/lib/age-categories";

/**
 * The DTR formula itself (DëschTennisRating.pdf): win probability, the
 * per-game change, and the K factor. A leaf module with no imports beyond a
 * type, so both the season simulation (lib/import/ttr-simulation.ts) and the
 * browser-side DTR-Rechner use the exact same maths.
 */

export const BASE_K = 16;
export const CAREER_MATCH_THRESHOLD = 30;
export const CAREER_MATCH_BONUS = 4;
export const INACTIVITY_BONUS = 4;
export const INACTIVITY_BONUS_MATCHES = 15;

// The PDF's own bonus labels give the resulting K directly: "+4 (20) Spieler
// unter 21 Jahre (Espoirs)" and "+8 (24) Spieler unter 15 Jahre (Cadets)" —
// these are NOT cumulative between brackets. A player in the u15 bracket
// gets +8 (K=24) on its own, not +4 stacked with +8 (K=28) — confirmed with
// the site owner. Poussin/Benjamin/Minime/Cadet fall under the u15 bracket;
// Junior/Espoirs fall under the (non-stacking) u21-only bracket.
const AGE_K_BONUS: Record<AgeCategory, number> = {
  Poussin: 8,
  Benjamin: 8,
  Minime: 8,
  Cadet: 8,
  Junior: 4,
  Espoirs: 4,
};

export function ageKBonus(category: AgeCategory | null): number {
  return category ? AGE_K_BONUS[category] : 0;
}

/** Win probability for a player rated `ttrSelf` against `ttrOpponent`. */
export function winProbability(ttrSelf: number, ttrOpponent: number): number {
  return 1 / (1 + Math.pow(10, (ttrOpponent - ttrSelf) / 150));
}

/** TTR change for a single player: (result - expected) * K. */
export function ratingDelta(result: 0 | 1, winProb: number, k: number): number {
  return (result - winProb) * k;
}

export interface KFactorInput {
  ageCategory: AgeCategory | null;
  /** Rated games played before this one, across the player's whole FLTT career. */
  careerMatches: number;
  /** Games left with the +4 returning-player bonus (15 after a 12+ month break). */
  returningGamesLeft: number;
}

export interface KFactorBreakdown {
  k: number;
  ageBonus: number;
  isNewcomerBonus: boolean;
  isReturningBonus: boolean;
}

export function kFactorFor({
  ageCategory,
  careerMatches,
  returningGamesLeft,
}: KFactorInput): KFactorBreakdown {
  const ageBonus = ageKBonus(ageCategory);
  const isNewcomerBonus = careerMatches < CAREER_MATCH_THRESHOLD;
  const isReturningBonus = returningGamesLeft > 0;
  let k = BASE_K + ageBonus;
  if (isNewcomerBonus) k += CAREER_MATCH_BONUS;
  if (isReturningBonus) k += INACTIVITY_BONUS;
  return { k, ageBonus, isNewcomerBonus, isReturningBonus };
}

export interface CalculatorSide {
  dtr: number;
  k: number;
}

export interface CalculatorGame {
  opponent: CalculatorSide;
  won: boolean;
}

export interface CalculatedGame {
  winProbability: number;
  /** Your change for this game, unrounded: (result − P) × K. Only the matchday total is rounded. */
  exactDelta: number;
  /** The opponent's change for this one game (their own K, their own perspective). */
  opponentDelta: number;
  opponentNewDtr: number;
}

export interface CalculatedMatchday {
  games: CalculatedGame[];
  /** Your DTR plus every game's unrounded change; `newDtr` is this, rounded. */
  exactNewDtr: number;
  totalDelta: number;
  newDtr: number;
}

/**
 * One competition on one matchday, settled the way the season simulation settles it: every
 * game uses the ratings from the start of the day, the unrounded changes are
 * added up, and the result is rounded once at the end. A single game is just
 * a matchday with one entry.
 */
export function calculateMatchday(
  self: CalculatorSide,
  games: CalculatorGame[],
): CalculatedMatchday {
  const calculated = games.map(({ opponent, won }) => {
    const p = winProbability(self.dtr, opponent.dtr);
    const exactDelta = ratingDelta(won ? 1 : 0, p, self.k);
    const opponentDelta = Math.round(ratingDelta(won ? 0 : 1, 1 - p, opponent.k));
    return {
      winProbability: p,
      exactDelta,
      opponentDelta,
      opponentNewDtr: opponent.dtr + opponentDelta,
    };
  });
  const exactNewDtr = self.dtr + calculated.reduce((sum, g) => sum + g.exactDelta, 0);
  const newDtr = Math.round(exactNewDtr);
  return { games: calculated, exactNewDtr, totalDelta: newDtr - self.dtr, newDtr };
}

export interface PointsTableRow {
  /** Smallest gap (opponent's DTR − yours) in this row; null = no lower end. */
  fromGap: number | null;
  /** Largest gap in this row; null = no upper end. */
  toGap: number | null;
  win: number;
  loss: number;
}

/**
 * The rounded change for a win and a loss at every rating gap, grouped into
 * rows where neither changes. The change depends only on the gap, not on the
 * ratings themselves, and stops moving past ±(a few hundred) points.
 */
export function pointsTable(k: number, maxGap = 1000): PointsTableRow[] {
  const rows: PointsTableRow[] = [];
  for (let gap = -maxGap; gap <= maxGap; gap++) {
    const p = winProbability(0, gap);
    const win = Math.round(ratingDelta(1, p, k)) + 0;
    const loss = Math.round(ratingDelta(0, p, k)) + 0;
    const last = rows[rows.length - 1];
    if (last && last.win === win && last.loss === loss) last.toGap = gap;
    else rows.push({ fromGap: gap, toGap: gap, win, loss });
  }
  rows[0].fromGap = null;
  rows[rows.length - 1].toGap = null;
  return rows;
}
