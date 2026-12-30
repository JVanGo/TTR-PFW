import type { AgeCategory } from "@/lib/import/age-categories";
import {
  decideByDtrBand,
  decideByRatingWindow,
  ratingForClass,
  type SmallCategoryAlternative,
  type SmallCategoryCheck,
} from "@/lib/import/small-category-dtr";
import { klassierungForDtr, type Klassierung } from "@/lib/klassierung";
import { nameKey } from "@/lib/name-key";
import {
  CAREER_MATCH_THRESHOLD,
  INACTIVITY_BONUS_MATCHES,
  kFactorFor,
  ratingDelta,
  winProbability,
  type KFactorBreakdown,
} from "@/lib/dtr-formula";

// Re-exported for existing importers; the formula itself lives in lib/dtr-formula.ts.
export { CAREER_MATCH_THRESHOLD, ratingDelta, winProbability };

/**
 * Simulates the DTR (Dëschtennis-Rating) formula from DëschTennisRating.pdf
 * over an entire season's worth of matches, in true chronological order, so
 * later matches see the effect of earlier ones. Pure and Mongo/Supabase-free
 * so it can be unit tested against the PDF's own worked examples.
 */

const INACTIVITY_MONTHS_THRESHOLD = 12;
const YOUTH_GROWTH_BONUS = 12;
const ERSTEINSTUFUNG_FLOOR_COMPETITION = "Ersteinstufung-Mindestwert";
const ERSTEINSTUFUNG_FLOOR_OPPONENT_LABEL = "Starting ranking floor";

// Inaktivitätsabzug: "-80 Punkte" after 24 months without a match, then
// another "-20" every further 6 months, capped at "-120" after 3 years.
// Stages are cumulative TOTALS (not increments) so a player checked for the
// first time after years away lands on the right total in one step.
const INACTIVITY_DEDUCTION_STAGE_1_MONTHS = 24;
const INACTIVITY_DEDUCTION_STAGE_2_MONTHS = 30;
const INACTIVITY_DEDUCTION_STAGE_3_MONTHS = 36;
const INACTIVITY_DEDUCTION_STAGE_1_TOTAL = 80;
const INACTIVITY_DEDUCTION_STAGE_2_TOTAL = 100;
// Exported for manual season-start overrides (see season-start-overrides.ts)
// that need to mark a player's Inaktivitätsabzug as already fully paid down.
export const INACTIVITY_DEDUCTION_STAGE_3_TOTAL = 120;
export const INACTIVITY_DEDUCTION_COMPETITION = "Inaktivitätsabzug";
const INACTIVITY_DEDUCTION_OPPONENT_LABEL = "Inactivity deduction";

// Tournament bonuses were abolished on 2026-12-28 (Jeff's call): each one was
// new rating created from nothing. Before that: 15/10/5, then 12/8/4 from
// 2026-10-20. Placements stay in the player's history as 0-point rows rather
// than being dropped, because a placement also counts as activity: without
// the row, a player whose only results are placements would get an
// Inaktivitätsabzug or lose the rating they carry into the next season.
export const PLACEMENT_TTR_BONUS: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
// Small-category rule (Jeff, 2026-11-01; 8/4/2 until 2026-12-28): fewer than
// 6 players of the category's higher Klassierung entered. Which placements
// qualify is decided in tournament-entries.ts; no effect while both are 0.
export const REDUCED_PLACEMENT_TTR_BONUS: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
/** Appended to a placement row's label when the reduced bonus applied. */
export const REDUCED_PLACEMENT_LABEL_SUFFIX = " (small category)";

// Competitions that never count towards the rating at all — no per-game
// score, no placement bonus either, unlike TOU club tournaments.
// The ladies and girls days (L&G-Day) since 2026-12-30 (Jeff's call): under
// the old rules players could only gain points there, so losing them for
// taking part was unfair, and counting only gains would inflate ratings.
const NON_RATED_COMPETITION_PREFIXES = ["COU FELTEN", "L&G"];

export function isNonRatedCompetition(competition: string): boolean {
  const upper = competition.toUpperCase();
  return NON_RATED_COMPETITION_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

export function isTournamentCompetition(competition: string): boolean {
  const upper = competition.toUpperCase();
  return upper.startsWith("TOU ") || upper === "TOU";
}

/**
 * True for a stored `matches` row that's a genuine head-to-head game —
 * false for the four synthetic adjustment rows this simulation also writes
 * to the same table (tournament placement bonus, youth growth bonus,
 * Ersteinstufung floor reset, Inaktivitätsabzug). Mirrors the
 * player_season_summary view's own is_real_match filter — keep both in sync.
 */
export function isRealMatchRow(competition: string): boolean {
  return (
    !isTournamentCompetition(competition) &&
    competition !== ERSTEINSTUFUNG_FLOOR_COMPETITION &&
    competition !== "Nachwuchs-Spielstärkezuwachs" &&
    competition !== INACTIVITY_DEDUCTION_COMPETITION
  );
}

interface AgeRule {
  ersteinstufung: number;
  youthGrowth: boolean;
}

// (The age K-bonus lives in lib/dtr-formula.ts's ageKBonus.)
//
// Junior's Ersteinstufung (950) is a site-specific addition beyond the PDF's
// own table, which only names CAD/MIN (900) and BJM/POU (850) — everyone
// U17+ is "adult" (1025) there. Jeff asked for a step between the two
// (2026-08-19): Junior beginners now start at 950 instead of the adult
// default; Espoirs still shares the adult value, matching the PDF as-is.
const AGE_RULES: Record<AgeCategory, AgeRule> = {
  Poussin: { ersteinstufung: 850, youthGrowth: true },
  Benjamin: { ersteinstufung: 850, youthGrowth: true },
  Minime: { ersteinstufung: 900, youthGrowth: true },
  Cadet: { ersteinstufung: 900, youthGrowth: true },
  Junior: { ersteinstufung: 950, youthGrowth: true },
  Espoirs: { ersteinstufung: 1025, youthGrowth: false },
};
const ADULT_RULE: AgeRule = { ersteinstufung: 1025, youthGrowth: false };

function ageRule(category: AgeCategory | null): AgeRule {
  return category ? AGE_RULES[category] : ADULT_RULE;
}

/**
 * The Ersteinstufung (season-starting rating) for an age category, or the
 * adult default for none. Exported so lib/ranking.ts's own "no matches yet"
 * fallback — used to show a DTR for players the simulation hasn't produced
 * any rows for — stays age-aware instead of defaulting every such player to
 * the flat adult value.
 */
export function ersteinstufungFor(category: AgeCategory | null): number {
  return ageRule(category).ersteinstufung;
}

function monthsBetween(fromIso: string, toIso: string): number {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  // A full month has only elapsed if the day-of-month has been reached.
  // e.g. from=Aug 31, to=Sep 1: that's 0 complete months, not 1.
  return to.getDate() < from.getDate() ? months - 1 : months;
}

/**
 * Total Inaktivitätsabzug points that should have been deducted as of
 * `referenceIsoDate`, as a positive magnitude (0/80/100/120) — the caller
 * applies it as a negative delta. `null` (no known match ever) returns 0:
 * inactivity means "was active, then stopped," not "never started" (same
 * reasoning as the newcomer K-bonus).
 */
export function inactivityDeductionAppliedAsOf(
  lastMatchIsoDate: string | null,
  referenceIsoDate: string,
): number {
  if (lastMatchIsoDate == null) return 0;
  const months = monthsBetween(lastMatchIsoDate, referenceIsoDate);
  if (months >= INACTIVITY_DEDUCTION_STAGE_3_MONTHS) return INACTIVITY_DEDUCTION_STAGE_3_TOTAL;
  if (months >= INACTIVITY_DEDUCTION_STAGE_2_MONTHS) return INACTIVITY_DEDUCTION_STAGE_2_TOTAL;
  if (months >= INACTIVITY_DEDUCTION_STAGE_1_MONTHS) return INACTIVITY_DEDUCTION_STAGE_1_TOTAL;
  return 0;
}

/**
 * Whether a player coming back on `referenceIsoDate` has been away 12+
 * months, which earns the returning-player K bonus for their next 15 games.
 * `null` (never played) is a newcomer, not a returner.
 */
export function isReturningAfterBreak(
  lastMatchIsoDate: string | null,
  referenceIsoDate: string,
): boolean {
  return (
    lastMatchIsoDate != null &&
    monthsBetween(lastMatchIsoDate, referenceIsoDate) >= INACTIVITY_MONTHS_THRESHOLD
  );
}

/** Whether the Inaktivitätsabzug badge should show as of `referenceIsoDate`. */
export function isMatchInactive(
  lastMatchIsoDate: string | null,
  referenceIsoDate: string,
): boolean {
  return inactivityDeductionAppliedAsOf(lastMatchIsoDate, referenceIsoDate) > 0;
}

export interface SimPlayer {
  id: string;
  name: string;
  nameKey: string;
  /** Current Estimated TTR, or null if unavailable (e.g. C1-D3 with no classement points yet). */
  startingTtr: number | null;
  ageCategory: AgeCategory | null;
  /** Rated singles played before this season, from Mongo history predating "25-26". */
  careerMatchesBeforeSeason: number;
  /** Date of their last match before this season, if any (for the inactivity bonus and Inaktivitätsabzug). */
  lastMatchIsoDateBeforeSeason: string | null;
  /**
   * Inaktivitätsabzug points already applied as of `lastMatchIsoDateBeforeSeason`
   * (positive magnitude, 0/80/100/120) — only nonzero when `startingTtr` was
   * carried forward from the player's own prior-season final DTR, since
   * that's the only case a deduction could already be silently baked into
   * the starting number. Prevents re-applying a deduction that's already
   * reflected in `startingTtr`.
   */
  inactivityDeductionAlreadyApplied: number;
  /**
   * Ticked "Plays abroad" on the admin player form: the PDF's other
   * Inaktivitätsabzug exemption ("Spieler mit ausländischer
   * Spielberechtigung"), which FLTT's data has no field for. Never deducted,
   * same as youth.
   */
  inactivityExempt?: boolean;
}

export interface RawSeasonMatch {
  /** Stable per-row id (Mongo's own `id` field) — dedup/tiebreak key. */
  sortKey: string;
  isoDate: string;
  competition: string;
  playerNameKey: string;
  opponentNameKey: string;
  opponentName: string;
  score: string | null;
  won: boolean;
  /** True when this row was matched against a Forfaits.xlsx entry as a
   * confirmed clean-sweep forfeit (see lib/import/forfeits.ts) — scored as a
   * zero-delta "FF" instead of a normal win/loss. */
  isForfeit: boolean;
}

export interface RawSeasonPlacement {
  sortKey: string;
  isoDate: string;
  competition: string;
  playerNameKey: string;
  place: 1 | 2 | 3;
  /** Small-category rule applies: REDUCED_PLACEMENT_TTR_BONUS instead of the normal one. */
  reduced?: boolean;
  /** Set only under SMALL_CATEGORY_RULE=dtr-band / rating-window: decide `reduced` from DTRs as they stand before the tournament. */
  smallCategoryCheck?: SmallCategoryCheck;
}

/** One placement judged by an alternative small-category rule, next to what the FLTT-class rule said. */
export interface SmallCategoryAlternativeOutcome {
  rule: SmallCategoryAlternative;
  playerNameKey: string;
  isoDate: string;
  competition: string;
  source: string;
  category: string;
  place: 1 | 2 | 3;
  placerRating: number;
  placerBand: Klassierung;
  /** dtr-band: entrants in the higher group (own band in A-B1 / A1-A3). rating-window: entrants at most RATING_WINDOW below the placer, or above. */
  count: number;
  entrants: number;
  /** Entrants with no DTR at all, judged by their FLTT class instead. */
  entrantsWithoutDtr: number;
  flttClassReduced: boolean;
  alternativeReduced: boolean;
}

export interface SimulationInput {
  players: SimPlayer[];
  /** Fallback static TTR for opponents we can't resolve to a tracked player (e.g. from their catalog PFW). Keyed by nameKey(). */
  staticTtrByNameKey: Map<string, number>;
  matches: RawSeasonMatch[];
  placements: RawSeasonPlacement[];
  /**
   * Each Teilrunde's [start, end) window — a player in a youth-growth age
   * bracket gets the bonus on that period's `end` date only if they played a
   * graded match within that specific window, not merely somewhere this season.
   */
  youthGrowthPeriods: { start: string; end: string }[];
  /** ISO date the season starts (for the inactivity check). */
  seasonStartIsoDate: string;
  /**
   * "Today". A Teilrunde boundary dated after this hasn't arrived yet, so
   * none of the three rules that land on one (youth growth bonus,
   * Ersteinstufung floor, Inaktivitätsabzug) is applied for it — even though
   * that Teilrunde is part of the season being simulated. Omit to apply
   * every boundary regardless of date.
   */
  asOfIsoDate?: string;
}

export interface OutputMatchRow {
  playerId: string;
  matchDate: string;
  competition: string;
  opponentName: string | null;
  opponentPlayerId: string | null;
  opponentTtr: number | null;
  score: string | null;
  result: "W" | "L" | "FF";
  ttrDelta: number;
  newTtr: number;
  /** The Änderungskonstante (K) applied to this match, or null for a tournament-placement bonus. */
  kFactor: number | null;
  /** The age-bracket portion of `kFactor` (0, 4, or 8), or null alongside a null `kFactor`. */
  kAgeBonus: number | null;
  /** Whether the "fewer than 30 career matches" bonus (+4) contributed to `kFactor`, or null alongside a null `kFactor`. */
  kIsNewcomerBonus: boolean | null;
  /** Whether the "12+ months inactive" bonus (+4) contributed to `kFactor`, or null alongside a null `kFactor`. */
  kIsReturningBonus: boolean | null;
}

export interface SimulationSummary {
  matchesGraded: number;
  forfeitsApplied: number;
  tournamentGamesExcluded: number;
  nonRatedGamesExcluded: number;
  placementBonusesApplied: number;
  youthGrowthBonusesApplied: number;
  ersteinstufungFloorsApplied: number;
  inactivityDeductionsApplied: number;
  droppedNoOpponentRating: number;
  unresolvedPlayers: number;
  /** Only under SMALL_CATEGORY_RULE=dtr-band / rating-window. */
  smallCategoryAlternative?: SmallCategoryAlternativeOutcome[];
}

export interface SimulationResult {
  matchRows: OutputMatchRow[];
  summary: SimulationSummary;
  /**
   * Every player's most recent real (non-forfeit) match date, if any, plus
   * their age category — for persisting `players.last_match_date` and
   * deriving `players.is_active` (see isMatchInactive: youth are exempt
   * from Inaktivitätsabzug entirely, regardless of match recency).
   */
  playerLastMatchDates: PlayerEndState[];
}

/**
 * Where each player ends the run: their most recent real (non-forfeit)
 * match date, age category, and the two counters that decide the K of their
 * next game (career games so far, returning-bonus games left) — saved on
 * `players` so the DTR-Rechner can show the exact K.
 */
export interface PlayerEndState {
  playerId: string;
  lastMatchIsoDate: string | null;
  ageCategory: AgeCategory | null;
  careerMatches: number;
  returningGamesLeft: number;
  inactivityExempt: boolean;
}

interface RuntimeState {
  id: string;
  ttr: number;
  ageCategory: AgeCategory | null;
  careerMatches: number;
  inactivityBonusRemaining: number;
  /** Most recent date this player had a real (non-forfeit) result — updated as the season plays out. Drives Inaktivitätsabzug. */
  lastMatchIsoDate: string | null;
  /** Inaktivitätsabzug points applied so far this run (positive magnitude, 0/80/100/120), monotonically non-decreasing. */
  inactivityDeductionApplied: number;
  inactivityExempt: boolean;
}

function kFactorBreakdown(state: RuntimeState): KFactorBreakdown {
  return kFactorFor({
    ageCategory: state.ageCategory,
    careerMatches: state.careerMatches,
    returningGamesLeft: state.inactivityBonusRemaining,
  });
}

type CanonicalSide =
  | { kind: "tracked"; playerNameKey: string; won: boolean }
  | { kind: "untracked"; opponentName: string; won: boolean };

interface CanonicalMatch {
  isoDate: string;
  sortKey: string;
  competition: string;
  /** Score as recorded from `a`'s perspective (e.g. "3-2"), or null if unavailable. */
  score: string | null;
  isForfeit: boolean;
  a: { playerNameKey: string; won: boolean };
  b: CanonicalSide;
}

function reverseScore(score: string | null): string | null {
  if (!score) return null;
  const parts = score.split("-").map((s) => s.trim());
  if (parts.length !== 2) return null;
  return `${parts[1]}-${parts[0]}`;
}

/** The name-only part of an identityKey ("claude schmit|mëllerdall" -> "claude schmit"). */
function bareNameKeyOf(identity: string): string {
  return identity.split("|")[0];
}

/**
 * Mongo stores one row per participant, so a real match between two tracked
 * players shows up twice (once per perspective). Dedupe by (unordered pair of
 * players, date, competition) and keep only the first row seen — the second
 * row encodes the exact same match and would otherwise double-process it.
 *
 * That dedup only fires when BOTH rows resolve their opponent to a tracked
 * identity. Two different real players can share a name (see identityKey) —
 * when that name's own per-match club field doesn't cleanly match either
 * candidate's season catalog club, resolving *that* player as someone
 * else's opponent can fail even though their own row (self-identified via
 * flttPlayerId, not by name) resolves fine. One real match then produces two
 * events: a correctly "tracked" one from the successfully-resolved side, and
 * an "untracked" one from the failing side — double-counting the failing
 * side's own player (they get both their own untracked row AND the mirror
 * row the tracked pair produces for them). A first pass records, for every
 * successfully-tracked row, the (other player, date, competition, this
 * player's bare name) it covers, so the second pass can recognize an
 * untracked row as that same real match and drop it instead of duplicating it.
 */
function canonicalizeMatches(
  matches: RawSeasonMatch[],
  playerNameKeys: Set<string>,
): CanonicalMatch[] {
  const trackedMirrorCoverage = new Set<string>();
  for (const m of matches) {
    if (!playerNameKeys.has(m.opponentNameKey)) continue;
    trackedMirrorCoverage.add(
      `${m.opponentNameKey}|${m.isoDate}|${m.competition}|${bareNameKeyOf(m.playerNameKey)}`,
    );
  }

  // Mongo stores one row per participant, so a tracked-vs-tracked match's two
  // mirrored rows can independently carry different `isForfeit` values — only
  // the forfeiting player's OWN row was matched against Forfaits.xlsx, never
  // their opponent's. The dedup loop below keeps just one of the two raw rows
  // (whichever is encountered first) as canonical; without this map, a
  // forfeit's flag would be silently lost whenever the opponent's
  // (non-flagged) row happened to be the one kept.
  const forfeitByPairKey = new Map<string, boolean>();
  for (const m of matches) {
    if (!m.isForfeit || !playerNameKeys.has(m.opponentNameKey)) continue;
    const pairKey =
      [m.playerNameKey, m.opponentNameKey].sort().join("|") + "|" + m.isoDate + "|" + m.competition;
    forfeitByPairKey.set(pairKey, true);
  }

  const seenPairs = new Set<string>();
  const canonical: CanonicalMatch[] = [];

  for (const m of matches) {
    const opponentTracked = playerNameKeys.has(m.opponentNameKey);
    if (!opponentTracked) {
      const mirrorKey = `${m.playerNameKey}|${m.isoDate}|${m.competition}|${m.opponentNameKey}`;
      if (trackedMirrorCoverage.has(mirrorKey)) continue;
      canonical.push({
        isoDate: m.isoDate,
        sortKey: m.sortKey,
        competition: m.competition,
        score: m.score,
        isForfeit: m.isForfeit,
        a: { playerNameKey: m.playerNameKey, won: m.won },
        b: { kind: "untracked", opponentName: m.opponentName, won: !m.won },
      });
      continue;
    }

    const pairKey =
      [m.playerNameKey, m.opponentNameKey].sort().join("|") + "|" + m.isoDate + "|" + m.competition;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    canonical.push({
      isoDate: m.isoDate,
      sortKey: m.sortKey,
      competition: m.competition,
      score: m.score,
      isForfeit: forfeitByPairKey.get(pairKey) ?? false,
      a: { playerNameKey: m.playerNameKey, won: m.won },
      b: { kind: "tracked", playerNameKey: m.opponentNameKey, won: !m.won },
    });
  }

  return canonical;
}

type SeasonEvent =
  | { kind: "match"; isoDate: string; sortKey: string; match: CanonicalMatch }
  | { kind: "placement"; isoDate: string; sortKey: string; placement: RawSeasonPlacement };

function eventCompetition(event: SeasonEvent): string {
  return event.kind === "match" ? event.match.competition : event.placement.competition;
}

/**
 * True for a youth competition (CH CAD, CH MIN, COU JEU, Ch Nat : POU,
 * Ch Rég : U21, every Critérium, M•supp...). FLTT's data has dates but no
 * times, so when a player plays two competitions on one day, youth counts as
 * played first (Jeff's call, 2026-11-20: youth play in the afternoon, seniors
 * in the evening).
 */
export function isYouthCompetition(competition: string): boolean {
  const upper = competition.toUpperCase();
  return (
    upper.startsWith("CRIT ") ||
    upper.startsWith("M•SUPP") ||
    /(^|[\s:/])(CAD|JEU|MIN|JUN|POU|BJM|U21)([\s/]|$)/.test(upper)
  );
}

/**
 * True for a competition that spans multiple calendar days and must be
 * treated as a single settlement unit — the national championships (CH NAT)
 * can run over two days, but ratings are frozen for the whole event and
 * settled once after the last day.
 */
export function isMultiDayCompetition(competition: string): boolean {
  return competition.toUpperCase().startsWith("CH NAT");
}

/**
 * Within one day: youth competitions first, then everything else, each
 * alphabetically (so Crit MIN : Elim 1 comes before Elim 2, then Fin).
 * Ratings settle after each competition (see the main loop below).
 */
export function compareCompetitionPlayOrder(a: string, b: string): number {
  const youthA = isYouthCompetition(a);
  if (youthA !== isYouthCompetition(b)) return youthA ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortEvents(a: SeasonEvent, b: SeasonEvent): number {
  if (a.isoDate !== b.isoDate) return a.isoDate < b.isoDate ? -1 : 1;
  const byCompetition = compareCompetitionPlayOrder(eventCompetition(a), eventCompetition(b));
  if (byCompetition !== 0) return byCompetition;
  return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0;
}

export function simulateSeason(input: SimulationInput): SimulationResult {
  const states = new Map<string, RuntimeState>();
  const playerByNameKey = new Map<string, SimPlayer>();
  for (const p of input.players) {
    playerByNameKey.set(p.nameKey, p);
    const startingTtr = p.startingTtr ?? ageRule(p.ageCategory).ersteinstufung;
    // Inactivity means "was active, then stopped" — a player with no prior
    // match at all (lastMatchIsoDateBeforeSeason == null) has nothing to have
    // gone inactive from; that's what the newcomer bonus already covers, and
    // stacking both on a brand-new player double-counts the same situation.
    const inactive = isReturningAfterBreak(
      p.lastMatchIsoDateBeforeSeason,
      input.seasonStartIsoDate,
    );
    states.set(p.nameKey, {
      id: p.id,
      ttr: startingTtr,
      ageCategory: p.ageCategory,
      careerMatches: p.careerMatchesBeforeSeason,
      inactivityBonusRemaining: inactive ? INACTIVITY_BONUS_MATCHES : 0,
      lastMatchIsoDate: p.lastMatchIsoDateBeforeSeason,
      inactivityDeductionApplied: p.inactivityDeductionAlreadyApplied,
      inactivityExempt: p.inactivityExempt ?? false,
    });
  }

  const trackedNameKeys = new Set(playerByNameKey.keys());
  const summary: SimulationSummary = {
    matchesGraded: 0,
    forfeitsApplied: 0,
    tournamentGamesExcluded: 0,
    nonRatedGamesExcluded: 0,
    placementBonusesApplied: 0,
    youthGrowthBonusesApplied: 0,
    ersteinstufungFloorsApplied: 0,
    inactivityDeductionsApplied: 0,
    droppedNoOpponentRating: 0,
    unresolvedPlayers: 0,
  };

  const gradedMatches: RawSeasonMatch[] = [];
  for (const m of input.matches) {
    if (isTournamentCompetition(m.competition)) {
      summary.tournamentGamesExcluded++;
      continue;
    }
    if (isNonRatedCompetition(m.competition)) {
      summary.nonRatedGamesExcluded++;
      continue;
    }
    gradedMatches.push(m);
  }

  const canonicalMatches = canonicalizeMatches(gradedMatches, trackedNameKeys);

  // A player only qualifies for a Teilrunde's youth growth bonus if they
  // actually played a graded match within that specific Teilrunde — not just
  // somewhere in the season. Each period's bonus lands on its own `end` date
  // and is scoped to matches on [start, end).
  const playedByPeriodEnd = new Map<string, Set<string>>();
  for (const period of input.youthGrowthPeriods) {
    const played = new Set<string>();
    for (const m of canonicalMatches) {
      if (m.isoDate < period.start || m.isoDate >= period.end) continue;
      if (m.isForfeit) continue; // a forfeit isn't "having played"
      played.add(m.a.playerNameKey);
      if (m.b.kind === "tracked") played.add(m.b.playerNameKey);
    }
    playedByPeriodEnd.set(period.end, played);
  }

  const events: SeasonEvent[] = [
    ...canonicalMatches.map((match) => ({
      kind: "match" as const,
      isoDate: match.isoDate,
      sortKey: match.sortKey,
      match,
    })),
    ...input.placements.map((placement) => ({
      kind: "placement" as const,
      isoDate: placement.isoDate,
      sortKey: placement.sortKey,
      placement,
    })),
  ].sort(sortEvents);

  const matchRows: OutputMatchRow[] = [];
  const growthDatesApplied = new Set<string>();
  // Mid-season the current Teilrunde's own end date is still in the future,
  // and nothing is owed for it until it closes — so boundaries past
  // asOfIsoDate are dropped here rather than guarded at each of the three
  // rules below. That also covers the force-everything flush after the event
  // loop, which calls each rule with the boundary date as its own "today"
  // and would otherwise hand out a future Teilrunde's adjustments today.
  const sortedGrowthDates = [...playedByPeriodEnd.keys()]
    .sort()
    .filter((date) => input.asOfIsoDate == null || date <= input.asOfIsoDate);

  // "Bei Jugendspielern gilt, dass sie, falls sie beim Erstellen einer
  // Rangliste unter ihrem Ersteinstufungswert liegen, ihren DTR-Wert wieder
  // auf diesen Ersteinstufungswert zurückgesetzt bekommen." The PDF names no
  // periodic "Rangliste creation" date of its own, so this reuses the same
  // Teilrunde-boundary dates as the growth bonus (the only recurring
  // recompute point that exists). Unlike the growth bonus, there's no
  // "played this period" condition — a floor-up is just a snapshot check
  // against the player's current rating. Only the categories with their own
  // below-adult Ersteinstufung value are in scope (Poussin/Benjamin/Minime/
  // Cadet/Junior as of the current AGE_RULES table) — Espoirs shares the
  // adult Ersteinstufung and is never floored by this rule.
  const floorDatesApplied = new Set<string>();

  const applyErsteinstufungFloorIfDue = (isoDate: string) => {
    for (const floorDate of sortedGrowthDates) {
      if (floorDatesApplied.has(floorDate) || isoDate < floorDate) continue;
      for (const state of states.values()) {
        const rule = ageRule(state.ageCategory);
        if (rule.ersteinstufung >= ADULT_RULE.ersteinstufung) continue;
        if (state.ttr >= rule.ersteinstufung) continue;
        const newTtr = rule.ersteinstufung;
        matchRows.push({
          playerId: state.id,
          matchDate: floorDate,
          competition: ERSTEINSTUFUNG_FLOOR_COMPETITION,
          opponentName: ERSTEINSTUFUNG_FLOOR_OPPONENT_LABEL,
          opponentPlayerId: null,
          opponentTtr: null,
          score: null,
          result: "W",
          ttrDelta: newTtr - state.ttr,
          newTtr,
          kFactor: null,
          kAgeBonus: null,
          kIsNewcomerBonus: null,
          kIsReturningBonus: null,
        });
        state.ttr = newTtr;
        summary.ersteinstufungFloorsApplied++;
      }
      floorDatesApplied.add(floorDate);
    }
  };

  const applyGrowthIfDue = (isoDate: string) => {
    for (const growthDate of sortedGrowthDates) {
      if (growthDatesApplied.has(growthDate) || isoDate < growthDate) continue;
      const playedThisPeriod = playedByPeriodEnd.get(growthDate)!;
      for (const [key, state] of states) {
        if (!ageRule(state.ageCategory).youthGrowth) continue;
        if (!playedThisPeriod.has(key)) continue;
        const newTtr = state.ttr + YOUTH_GROWTH_BONUS;
        matchRows.push({
          playerId: state.id,
          matchDate: growthDate,
          competition: "Nachwuchs-Spielstärkezuwachs",
          opponentName: "Youth growth bonus",
          opponentPlayerId: null,
          opponentTtr: null,
          score: null,
          result: "W",
          ttrDelta: YOUTH_GROWTH_BONUS,
          newTtr,
          kFactor: null,
          kAgeBonus: null,
          kIsNewcomerBonus: null,
          kIsReturningBonus: null,
        });
        state.ttr = newTtr;
        summary.youthGrowthBonusesApplied++;
      }
      growthDatesApplied.add(growthDate);
    }
  };

  // Same recurring Teilrunde checkpoints as the two rules above — the PDF
  // names no dedicated recompute date for Inaktivitätsabzug either. Youth
  // players (any age category) are exempt, and so are players Jeff ticked
  // as playing abroad (the PDF's "Spieler mit ausländischer
  // Spielberechtigung" exemption — FLTT's data has no field for it). Tracks a cumulative TOTAL per player rather than
  // per-stage flags, so a player checked for the first time after years away
  // jumps straight to the right total in one row instead of one row per stage.
  const inactivityDeductionDatesApplied = new Set<string>();

  const applyInactivityDeductionIfDue = (isoDate: string) => {
    for (const checkpointDate of sortedGrowthDates) {
      if (inactivityDeductionDatesApplied.has(checkpointDate) || isoDate < checkpointDate) continue;
      for (const state of states.values()) {
        if (state.ageCategory != null || state.inactivityExempt) continue;
        const target = inactivityDeductionAppliedAsOf(state.lastMatchIsoDate, checkpointDate);
        if (target <= state.inactivityDeductionApplied) continue;
        const delta = -(target - state.inactivityDeductionApplied);
        const newTtr = state.ttr + delta;
        matchRows.push({
          playerId: state.id,
          matchDate: checkpointDate,
          competition: INACTIVITY_DEDUCTION_COMPETITION,
          opponentName: INACTIVITY_DEDUCTION_OPPONENT_LABEL,
          opponentPlayerId: null,
          opponentTtr: null,
          score: null,
          result: "L",
          ttrDelta: delta,
          newTtr,
          kFactor: null,
          kAgeBonus: null,
          kIsNewcomerBonus: null,
          kIsReturningBonus: null,
        });
        state.ttr = newTtr;
        state.inactivityDeductionApplied = target;
        summary.inactivityDeductionsApplied++;
      }
      inactivityDeductionDatesApplied.add(checkpointDate);
    }
  };

  interface DayRow extends OutputMatchRow {
    settleKey: string;
  }

  // Ratings are stable for a whole competition: every match/placement in one
  // competition is scored using each player's rating as it stood BEFORE that
  // competition began. Its results are summed and applied once, when the
  // competition ends, and every row from it displays the same settled "new TTR"
  // — each row still shows its own individual point change (ttrDelta), just
  // not its own running total. A player in two competitions on one day (e.g.
  // CH CAD, then their senior league match) plays the second one on the rating
  // the first settled to. Multi-day competitions (e.g. CH NAT) accumulate
  // across all their days and settle once after the last day.
  // Until 2026-11-20 the whole day settled once instead.

  // Pre-scan: for multi-day competitions, find the last date each one appears
  // so we know when to settle.
  const multiDayLastDate = new Map<string, string>();
  for (const event of events) {
    const comp = eventCompetition(event);
    if (!isMultiDayCompetition(comp)) continue;
    const existing = multiDayLastDate.get(comp);
    if (!existing || event.isoDate > existing) multiDayLastDate.set(comp, event.isoDate);
  }

  interface MultiDayState {
    delta: Map<string, number>;
    matchCount: Map<string, number>;
    touched: Set<string>;
    rows: DayRow[];
  }
  const multiDayPending = new Map<string, MultiDayState>();

  let i = 0;
  while (i < events.length) {
    const dayIso = events[i].isoDate;
    applyErsteinstufungFloorIfDue(dayIso);
    applyGrowthIfDue(dayIso);
    applyInactivityDeductionIfDue(dayIso);

    // The 12-month break for the returning-player bonus is measured up to
    // the day they actually come back, not just to the season start — a
    // player whose last game was in autumn 2025 and who returns in spring
    // 2027 has been away well over a year, even though 26/27 began less than
    // 12 months after their last game. Checked before any of the day's games
    // are scored, so the bonus applies from their first game back.
    for (let j = i; j < events.length && events[j].isoDate === dayIso; j++) {
      const event = events[j];
      const keys =
        event.kind === "placement"
          ? [event.placement.playerNameKey]
          : event.match.b.kind === "tracked"
            ? [event.match.a.playerNameKey, event.match.b.playerNameKey]
            : [event.match.a.playerNameKey];
      for (const key of keys) {
        const state = states.get(key);
        if (state && isReturningAfterBreak(state.lastMatchIsoDate, dayIso)) {
          state.inactivityBonusRemaining = INACTIVITY_BONUS_MATCHES;
        }
      }
    }

    while (i < events.length && events[i].isoDate === dayIso) {
      const competitionNow = eventCompetition(events[i]);
      const isMultiDay = isMultiDayCompetition(competitionNow);
      // Multi-day competitions only settle on their last day.
      const isLastDay = !isMultiDay || multiDayLastDate.get(competitionNow) === dayIso;

      // For multi-day competitions, reuse the accumulated state from prior days;
      // for single-day competitions, start fresh each time.
      let dayRows: DayRow[];
      let pendingDelta: Map<string, number>;
      let pendingMatchCount: Map<string, number>;
      let touched: Set<string>;

      if (isMultiDay) {
        if (!multiDayPending.has(competitionNow)) {
          multiDayPending.set(competitionNow, {
            delta: new Map(),
            matchCount: new Map(),
            touched: new Set(),
            rows: [],
          });
        }
        const mdState = multiDayPending.get(competitionNow)!;
        dayRows = mdState.rows;
        pendingDelta = mdState.delta;
        pendingMatchCount = mdState.matchCount;
        touched = mdState.touched;
      } else {
        dayRows = [];
        pendingDelta = new Map();
        pendingMatchCount = new Map();
        touched = new Set();
      }

      const addDelta = (key: string, amount: number) => {
        pendingDelta.set(key, (pendingDelta.get(key) ?? 0) + amount);
        touched.add(key);
      };
      const addMatchPlayed = (key: string) => {
        pendingMatchCount.set(key, (pendingMatchCount.get(key) ?? 0) + 1);
      };

      while (
        i < events.length &&
        events[i].isoDate === dayIso &&
        eventCompetition(events[i]) === competitionNow
      ) {
        const event = events[i];
        i++;

        if (event.kind === "placement") {
          const state = states.get(event.placement.playerNameKey);
          if (!state) {
            summary.unresolvedPlayers++;
            continue;
          }
          let reduced = event.placement.reduced ?? false;
          const check = event.placement.smallCategoryCheck;
          if (check) {
            // Ratings are only settled when a competition ends, so every
            // state here still holds its rating from before this tournament.
            // An entrant with no DTR at all stands in with their FLTT class.
            let withoutDtr = 0;
            const ratings: number[] = [];
            const bands: Klassierung[] = [];
            for (const e of check.entrants) {
              const rating = states.get(e.key)?.ttr ?? input.staticTtrByNameKey.get(e.key) ?? null;
              if (rating != null) {
                ratings.push(rating);
                bands.push(klassierungForDtr(rating));
              } else if (e.flttClass) {
                withoutDtr++;
                ratings.push(ratingForClass(e.flttClass));
                bands.push(e.flttClass);
              }
            }
            const placerBand = klassierungForDtr(state.ttr);
            const decided =
              check.rule === "dtr-band"
                ? decideByDtrBand(check.spec, placerBand, bands)
                : decideByRatingWindow(state.ttr, ratings);
            reduced = decided.reduced;
            (summary.smallCategoryAlternative ??= []).push({
              rule: check.rule,
              playerNameKey: event.placement.playerNameKey,
              isoDate: event.placement.isoDate,
              competition: event.placement.competition,
              source: check.spec.source,
              category: check.spec.category,
              place: event.placement.place,
              placerRating: state.ttr,
              placerBand,
              count: decided.count,
              entrants: check.entrants.length,
              entrantsWithoutDtr: withoutDtr,
              flttClassReduced: check.flttClassReduced,
              alternativeReduced: reduced,
            });
          }
          const bonus = (reduced ? REDUCED_PLACEMENT_TTR_BONUS : PLACEMENT_TTR_BONUS)[
            event.placement.place
          ];
          dayRows.push({
            settleKey: event.placement.playerNameKey,
            playerId: state.id,
            matchDate: event.placement.isoDate,
            competition: event.placement.competition,
            opponentName: `Tournament — ${event.placement.place === 1 ? "1st" : event.placement.place === 2 ? "2nd" : "3rd"} place${reduced && bonus > 0 ? REDUCED_PLACEMENT_LABEL_SUFFIX : ""}`,
            opponentPlayerId: null,
            opponentTtr: null,
            score: null,
            result: event.placement.place === 3 ? "L" : "W",
            ttrDelta: bonus,
            newTtr: 0, // filled in once the day settles, below
            kFactor: null,
            kAgeBonus: null,
            kIsNewcomerBonus: null,
            kIsReturningBonus: null,
          });
          addDelta(event.placement.playerNameKey, bonus);
          summary.placementBonusesApplied++;
          continue;
        }

        const { match } = event;
        const stateA = states.get(match.a.playerNameKey);
        if (!stateA) {
          summary.unresolvedPlayers++;
          continue;
        }

        let ttrBSnapshot: number;
        let opponentPlayerId: string | null = null;
        let opponentDisplayName: string;
        let stateB: RuntimeState | null = null;
        let stateBKey: string | null = null;

        if (match.b.kind === "tracked") {
          const found = states.get(match.b.playerNameKey);
          if (!found) {
            summary.unresolvedPlayers++;
            continue;
          }
          stateB = found;
          stateBKey = match.b.playerNameKey;
          ttrBSnapshot = found.ttr; // frozen: not mutated until this day settles
          opponentPlayerId = found.id;
          opponentDisplayName = playerByNameKey.get(match.b.playerNameKey)?.name ?? "";
        } else {
          const fallback = input.staticTtrByNameKey.get(nameKey(match.b.opponentName));
          if (fallback == null) {
            summary.droppedNoOpponentRating++;
            continue;
          }
          ttrBSnapshot = fallback;
          opponentDisplayName = match.b.opponentName;
        }

        const ttrASnapshot = stateA.ttr; // frozen: not mutated until this day settles

        // A confirmed forfeit (see lib/import/forfeits.ts): no rating change for
        // either side, and it doesn't count as a played match — no addDelta/
        // addMatchPlayed, so career-match count and the inactivity bonus are
        // untouched. Still shown in history with the real opponent/score for
        // context, just with result "FF" instead of a computed win/loss.
        if (match.isForfeit) {
          dayRows.push({
            settleKey: match.a.playerNameKey,
            playerId: stateA.id,
            matchDate: match.isoDate,
            competition: match.competition,
            opponentName: match.b.kind === "untracked" ? match.b.opponentName : opponentDisplayName,
            opponentPlayerId,
            opponentTtr: Math.round(ttrBSnapshot),
            score: match.score,
            result: "FF",
            ttrDelta: 0,
            newTtr: 0,
            kFactor: null,
            kAgeBonus: null,
            kIsNewcomerBonus: null,
            kIsReturningBonus: null,
          });
          summary.forfeitsApplied++;

          if (stateB && stateBKey) {
            dayRows.push({
              settleKey: stateBKey,
              playerId: stateB.id,
              matchDate: match.isoDate,
              competition: match.competition,
              opponentName: playerByNameKey.get(match.a.playerNameKey)?.name ?? "",
              opponentPlayerId: stateA.id,
              opponentTtr: Math.round(ttrASnapshot),
              score: reverseScore(match.score),
              result: "FF",
              ttrDelta: 0,
              newTtr: 0,
              kFactor: null,
              kAgeBonus: null,
              kIsNewcomerBonus: null,
              kIsReturningBonus: null,
            });
            summary.forfeitsApplied++;
          }
          continue;
        }

        const breakdownA = kFactorBreakdown(stateA);
        const kA = breakdownA.k;
        const paWinA = winProbability(ttrASnapshot, ttrBSnapshot);
        const resultA: 0 | 1 = match.a.won ? 1 : 0;
        const deltaA = ratingDelta(resultA, paWinA, kA);

        dayRows.push({
          settleKey: match.a.playerNameKey,
          playerId: stateA.id,
          matchDate: match.isoDate,
          competition: match.competition,
          opponentName: match.b.kind === "untracked" ? match.b.opponentName : opponentDisplayName,
          opponentPlayerId,
          opponentTtr: Math.round(ttrBSnapshot),
          score: match.score,
          result: match.a.won ? "W" : "L",
          ttrDelta: deltaA,
          newTtr: 0,
          kFactor: kA,
          kAgeBonus: breakdownA.ageBonus,
          kIsNewcomerBonus: breakdownA.isNewcomerBonus,
          kIsReturningBonus: breakdownA.isReturningBonus,
        });
        addDelta(match.a.playerNameKey, deltaA);
        addMatchPlayed(match.a.playerNameKey);
        summary.matchesGraded++;

        if (stateB && stateBKey) {
          const breakdownB = kFactorBreakdown(stateB);
          const kB = breakdownB.k;
          const paWinB = 1 - paWinA;
          const resultB: 0 | 1 = match.b.won ? 1 : 0;
          const deltaB = ratingDelta(resultB, paWinB, kB);

          dayRows.push({
            settleKey: stateBKey,
            playerId: stateB.id,
            matchDate: match.isoDate,
            competition: match.competition,
            opponentName: playerByNameKey.get(match.a.playerNameKey)?.name ?? "",
            opponentPlayerId: stateA.id,
            opponentTtr: Math.round(ttrASnapshot),
            score: reverseScore(match.score),
            result: match.b.won ? "W" : "L",
            ttrDelta: deltaB,
            newTtr: 0,
            kFactor: kB,
            kAgeBonus: breakdownB.ageBonus,
            kIsNewcomerBonus: breakdownB.isNewcomerBonus,
            kIsReturningBonus: breakdownB.isReturningBonus,
          });
          addDelta(stateBKey, deltaB);
          addMatchPlayed(stateBKey);
          summary.matchesGraded++;
        }
      }

      // Settle the competition: apply every touched player's accumulated change once,
      // rounding the total once per competition (not per individual match).
      // For multi-day competitions this only runs on the last day.
      if (isLastDay) {
        for (const key of touched) {
          const state = states.get(key)!;
          const delta = pendingDelta.get(key) ?? 0;
          const matchesToday = pendingMatchCount.get(key) ?? 0;
          state.ttr = Math.round(state.ttr + delta);
          state.careerMatches += matchesToday;
          state.inactivityBonusRemaining = Math.max(
            0,
            state.inactivityBonusRemaining - matchesToday,
          );
          // `touched` is populated only via addDelta — placements and real
          // graded wins/losses, never forfeits — so this is exactly "had a real
          // result today," the right signal for the Inaktivitätsabzug clock.
          state.lastMatchIsoDate = dayIso;
        }

        for (const { settleKey, ...row } of dayRows) {
          matchRows.push({ ...row, newTtr: states.get(settleKey)?.ttr ?? row.newTtr });
        }

        if (isMultiDay) multiDayPending.delete(competitionNow);
      }
    }
  }

  // A period's bonus is earned by having played within it, not by some
  // later match happening to exist to trigger the check during the loop
  // above — if the season's last recorded match falls before a period's end
  // date (e.g. no match yet on/after Aug 1), that period would otherwise
  // never get applied to anyone. Force each remaining period through once
  // events run out.
  for (const growthDate of sortedGrowthDates) {
    applyErsteinstufungFloorIfDue(growthDate);
    applyGrowthIfDue(growthDate);
    applyInactivityDeductionIfDue(growthDate);
  }

  const playerLastMatchDates = Array.from(states.values(), (s) => ({
    playerId: s.id,
    lastMatchIsoDate: s.lastMatchIsoDate,
    ageCategory: s.ageCategory,
    careerMatches: s.careerMatches,
    returningGamesLeft: s.inactivityBonusRemaining,
    inactivityExempt: s.inactivityExempt,
  }));

  return { matchRows, summary, playerLastMatchDates };
}
