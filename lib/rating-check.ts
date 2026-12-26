/**
 * The rating check run after every Teilrunde (half-season): is the DTR
 * drifting up or down, are frequent tournament placers overrated, and does
 * the youth growth bonus still fit? Pure maths over stored `matches` rows, so
 * it can be tested without a database. scripts/rating-check.ts feeds it.
 *
 * The report holds totals and averages only, never a player's name: it is
 * posted as a note on a public repository.
 */

const YOUTH_CATEGORIES = ["Junior", "Cadet", "Minime", "Benjamin", "Poussin"] as const;
type YouthCategory = (typeof YOUTH_CATEGORIES)[number];

/** Days after a round ends before it's checked, so late results are in. */
export const ROUND_SETTLE_DAYS = 14;
/** An established player needs this many rated games in the round. */
export const ESTABLISHED_MIN_GAMES = 5;
/** Placements in the 12 months up to the round's end that make a frequent placer. */
export const FREQUENT_PLACER_MIN = 5;
/** Average change per round of established adults that counts as drift (5 DTR a year). */
export const DRIFT_LIMIT = 2.5;
/** Over/underrating (in DTR) worth acting on, if it's also clearly not chance. */
export const GAP_LIMIT = 15;
/** Fewer games than this and a group is shown, but not judged. */
export const MIN_GAMES_TO_JUDGE = 100;

export interface CheckRow {
  player_id: string;
  opponent_player_id: string | null;
  match_date: string;
  competition: string;
  result: string;
  ttr_delta: number;
  k_factor: number | null;
  k_is_newcomer_bonus: boolean | null;
}

export interface Round {
  label: string;
  /** First day of the round. */
  start: string;
  /** First day of the next round. */
  end: string;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function roundEndingOn(end: string): Round {
  const year = Number(end.slice(0, 4));
  return end.endsWith("-01-01")
    ? { label: `August–December ${year - 1}`, start: `${year - 1}-08-01`, end }
    : { label: `January–July ${year}`, start: `${year}-01-01`, end };
}

/** The latest round that ended at least `settleDays` before `todayIso`. */
export function latestFinishedRound(todayIso: string, settleDays = ROUND_SETTLE_DAYS): Round {
  const cutoff = addDays(todayIso, -settleDays);
  const year = Number(cutoff.slice(0, 4));
  return roundEndingOn(cutoff >= `${year}-08-01` ? `${year}-08-01` : `${year}-01-01`);
}

export function previousRound(round: Round): Round {
  return roundEndingOn(round.start);
}

function isTournament(competition: string): boolean {
  return /^TOU( |$)/i.test(competition);
}

const isGame = (r: CheckRow) => r.k_factor != null;
const isPlacement = (r: CheckRow) =>
  r.k_factor == null && r.result !== "FF" && isTournament(r.competition);

/**
 * Whether a row belongs to the round. Games and placements count on
 * [start, end). The adjustments made at a round's end (youth bonus, youth
 * minimum, inactivity) are dated the first day of the next round, but belong
 * to the round they close: (start, end].
 */
export function belongsToRound(r: CheckRow, round: Round): boolean {
  return isGame(r) || isPlacement(r) || r.result === "FF"
    ? r.match_date >= round.start && r.match_date < round.end
    : r.match_date > round.start && r.match_date <= round.end;
}

export interface Gap {
  games: number;
  players: number;
  expectedWinPct: number;
  actualWinPct: number;
  /** DTR points the group is underrated by (negative = overrated), with its 95% range. */
  gap: number;
  low: number;
  high: number;
}

/** Small seeded generator, so the same data always gives the same report. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BINS = 20;
const surprise = (r: CheckRow) => r.ttr_delta / r.k_factor!; // result − win probability
const winChance = (r: CheckRow) =>
  Math.min(1, Math.max(0, (r.result === "W" ? 1 : 0) - surprise(r)));
const binOf = (p: number) => Math.min(BINS - 1, Math.floor(p * BINS));

/**
 * How far actual results differ from predicted ones at each win chance, in
 * the reference games. Favourites win a little less often than the formula
 * says; without taking that out, any group that is usually the underdog
 * would look underrated.
 */
export function favouriteBias(reference: CheckRow[]): number[] {
  const n = new Array<number>(BINS).fill(0);
  const sum = new Array<number>(BINS).fill(0);
  for (const r of reference) {
    const b = binOf(winChance(r));
    n[b]++;
    sum[b] += surprise(r);
  }
  return sum.map((s, i) => (n[i] > 0 ? s / n[i] : 0));
}

/** How many DTR points a group's results say it is under- or overrated by. */
export function ratingGap(rows: CheckRow[], bias: number[], resamples = 400): Gap | null {
  if (rows.length === 0) return null;
  const perPlayer = new Map<string, { surprise: number; weight: number }>();
  let expected = 0;
  let wins = 0;
  for (const r of rows) {
    const p = winChance(r);
    const entry = perPlayer.get(r.player_id) ?? { surprise: 0, weight: 0 };
    entry.surprise += surprise(r) - bias[binOf(p)];
    entry.weight += (p * (1 - p) * Math.LN10) / 150; // change in win chance per DTR point
    perPlayer.set(r.player_id, entry);
    expected += p;
    if (r.result === "W") wins++;
  }
  const players = [...perPlayer.values()];
  const estimate = (list: { surprise: number; weight: number }[]) => {
    const weight = list.reduce((s, e) => s + e.weight, 0);
    return weight > 0 ? list.reduce((s, e) => s + e.surprise, 0) / weight : 0;
  };
  // Whole players are redrawn, not single games: one player's games are not independent.
  const random = seededRandom(rows.length);
  const draws = Array.from({ length: resamples }, () =>
    estimate(players.map(() => players[Math.floor(random() * players.length)])),
  ).sort((a, b) => a - b);
  return {
    games: rows.length,
    players: players.length,
    expectedWinPct: (100 * expected) / rows.length,
    actualWinPct: (100 * wins) / rows.length,
    gap: estimate(players),
    low: draws[Math.floor(resamples * 0.025)],
    high: draws[Math.min(resamples - 1, Math.floor(resamples * 0.975))],
  };
}

export type Verdict = "ok" | "underrated" | "overrated" | "too few games";

export function judgeGap(gap: Gap | null): Verdict {
  if (!gap || gap.games < MIN_GAMES_TO_JUDGE) return "too few games";
  if (gap.gap >= GAP_LIMIT && gap.low > 0) return "underrated";
  if (gap.gap <= -GAP_LIMIT && gap.high < 0) return "overrated";
  return "ok";
}

export interface RoundCheck {
  round: Round;
  activePlayers: number;
  points: {
    placements: number;
    games: number;
    youthGrowth: number;
    youthMinimum: number;
    inactivity: number;
  };
  /** Established adults: average change over the round, and where it came from. */
  established: {
    players: number;
    change: number;
    fromPlacements: number;
    fromAdults: number;
    fromYouth: number;
  };
  frequentPlacers: Gap | null;
  youth: { category: YouthCategory | "All"; gap: Gap | null }[];
}

/**
 * `rows` must reach back 12 months before the round's end (for the placement
 * counts). To compare two rounds, pass the same rows for both: an established
 * adult is one with no newcomer game anywhere in them, so both rounds then
 * use the same group. Adults who only recently passed 30 career games tend to
 * still be gaining, and would hide part of a downward drift.
 */
export function checkRound(
  rows: CheckRow[],
  ageCategoryByPlayer: Map<string, string | null>,
  round: Round,
): RoundCheck {
  const inRound = rows.filter((r) => belongsToRound(r, round));
  const games = inRound.filter(isGame);
  const isYouth = (id: string) =>
    (YOUTH_CATEGORIES as readonly string[]).includes(ageCategoryByPlayer.get(id) ?? "");
  const isAdult = (id: string) => ageCategoryByPlayer.has(id) && !isYouth(id);
  const total = (list: CheckRow[]) => list.reduce((s, r) => s + r.ttr_delta, 0);
  const named = (competition: string) => inRound.filter((r) => r.competition === competition);

  // Established adults: enough games this round, and no newcomer game in all of `rows`.
  const recentNewcomers = new Set(
    rows.filter((r) => r.k_is_newcomer_bonus).map((r) => r.player_id),
  );
  const gamesByPlayer = new Map<string, CheckRow[]>();
  for (const r of games) {
    const list = gamesByPlayer.get(r.player_id);
    if (list) list.push(r);
    else gamesByPlayer.set(r.player_id, [r]);
  }
  const established = new Set(
    [...gamesByPlayer]
      .filter(
        ([id, list]) =>
          isAdult(id) && list.length >= ESTABLISHED_MIN_GAMES && !recentNewcomers.has(id),
      )
      .map(([id]) => id),
  );
  const ofEstablished = inRound.filter((r) => established.has(r.player_id));
  const perPlayer = (list: CheckRow[]) =>
    established.size > 0 ? total(list) / established.size : 0;
  const againstYouth = (r: CheckRow) =>
    r.opponent_player_id != null && isYouth(r.opponent_player_id);

  // Adults against adults: the reference for the favourite bias.
  const adultGames = games.filter(
    (r) => isAdult(r.player_id) && r.opponent_player_id != null && isAdult(r.opponent_player_id),
  );
  const bias = favouriteBias(adultGames);

  // Young placers are left out: they are often underrated, which would hide the effect.
  const yearStart = `${Number(round.end.slice(0, 4)) - 1}${round.end.slice(4)}`;
  const placementCount = new Map<string, number>();
  for (const r of rows)
    if (isPlacement(r) && r.match_date >= yearStart && r.match_date < round.end)
      placementCount.set(r.player_id, (placementCount.get(r.player_id) ?? 0) + 1);

  const youthGames = games.filter(
    (r) => isYouth(r.player_id) && r.opponent_player_id != null && isAdult(r.opponent_player_id),
  );

  return {
    round,
    activePlayers: gamesByPlayer.size,
    points: {
      placements: total(inRound.filter(isPlacement)),
      games: total(games),
      youthGrowth: total(named("Nachwuchs-Spielstärkezuwachs")),
      youthMinimum: total(named("Ersteinstufung-Mindestwert")),
      inactivity: total(named("Inaktivitätsabzug")),
    },
    established: {
      players: established.size,
      change: perPlayer(ofEstablished),
      fromPlacements: perPlayer(ofEstablished.filter(isPlacement)),
      fromAdults: perPlayer(ofEstablished.filter((r) => isGame(r) && !againstYouth(r))),
      fromYouth: perPlayer(ofEstablished.filter((r) => isGame(r) && againstYouth(r))),
    },
    frequentPlacers: ratingGap(
      adultGames.filter((r) => (placementCount.get(r.player_id) ?? 0) >= FREQUENT_PLACER_MIN),
      bias,
    ),
    youth: [
      { category: "All" as const, gap: ratingGap(youthGames, bias) },
      ...YOUTH_CATEGORIES.map((category) => ({
        category,
        gap: ratingGap(
          youthGames.filter((r) => ageCategoryByPlayer.get(r.player_id) === category),
          bias,
        ),
      })),
    ],
  };
}

const signed = (n: number, digits = 1) => {
  const text = Math.abs(n).toFixed(digits);
  return Number(text) === 0 ? text : `${n < 0 ? "−" : "+"}${text}`;
};
const points = (n: number) =>
  `${Math.round(n) > 0 ? "+" : Math.round(n) < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

export function reportTitle(round: Round): string {
  return `Rating check: ${round.label}`;
}

function gapCells(gap: Gap | null): string {
  if (!gap) return "0 | – | – | –";
  return (
    `${gap.games.toLocaleString("en-US")} | ${gap.expectedWinPct.toFixed(1)}% | ` +
    `${gap.actualWinPct.toFixed(1)}% | ${signed(gap.gap, 0)} (${signed(gap.low, 0)} to ${signed(gap.high, 0)})`
  );
}

const VERDICT_TEXT: Record<Verdict, string> = {
  ok: "✅ Fits",
  underrated: "⚠️ Underrated",
  overrated: "⚠️ Overrated",
  "too few games": "Too few games to judge",
};

/** The report as Markdown. `previous` adds a comparison with the round before. */
export function renderReport(check: RoundCheck, previous: RoundCheck | null): string {
  const e = check.established;
  const drifting = Math.abs(e.change) >= DRIFT_LIMIT;
  const placers = judgeGap(check.frequentPlacers);
  const youthFlags = check.youth.filter(
    (y) => y.category !== "All" && ["underrated", "overrated"].includes(judgeGap(y.gap)),
  );
  const compare = (value: string, before: string | undefined) =>
    previous ? `${value} | ${before} |` : `${value} |`;
  const head = previous ? `| | This round | ${previous.round.label} |` : "| | This round |";
  const rule = previous ? "|---|---|---|" : "|---|---|";
  const row = (label: string, pick: (c: RoundCheck) => string) =>
    `| ${label} | ${compare(pick(check), previous ? pick(previous) : undefined)}`;

  return [
    `**${reportTitle(check.round)}**`,
    "",
    "**Summary**",
    `- ${drifting ? "⚠️" : "✅"} **Drift:** established adults changed by ${signed(e.change)} DTR on average` +
      ` (warning from ${DRIFT_LIMIT} either way).`,
    `- ${placers === "ok" ? "✅" : placers === "too few games" ? "–" : "⚠️"} **Frequent placers:** ` +
      (placers === "too few games"
        ? "too few games to judge."
        : `${placers === "ok" ? "no clear sign that they are over- or underrated" : `${placers} by about ${Math.abs(check.frequentPlacers!.gap).toFixed(0)} DTR`}.`),
    `- ${youthFlags.length > 0 ? "⚠️" : "✅"} **Youth bonus:** ` +
      (youthFlags.length > 0
        ? youthFlags
            .map(
              (y) =>
                `${y.category} ${judgeGap(y.gap)} by about ${Math.abs(y.gap!.gap).toFixed(0)} DTR`,
            )
            .join(", ") + "."
        : "no category is clearly over- or underrated."),
    "",
    "**1. Are ratings drifting?**",
    "",
    `Adults with at least ${ESTABLISHED_MIN_GAMES} rated games in the round, without those who were still newcomers ` +
      "(fewer than 30 career games) recently. " +
      "As a group they should stay about level.",
    "",
    head,
    rule,
    row("Players", (c) => c.established.players.toLocaleString("en-US")),
    row("**Average change**", (c) => `**${signed(c.established.change)}**`),
    row("… from placements", (c) => signed(c.established.fromPlacements)),
    row("… from games against adults", (c) => signed(c.established.fromAdults)),
    row("… from games against youth", (c) => signed(c.established.fromYouth)),
    "",
    "**2. Are frequent placers overrated?**",
    "",
    `Adults with ${FREQUENT_PLACER_MIN} or more placements in the last 12 months, in their games against ` +
      "other adults. A minus means overrated.",
    "",
    "| Round | Games | Predicted wins | Actual wins | DTR gap (likely range) | |",
    "|---|---|---|---|---|---|",
    ...[check, ...(previous ? [previous] : [])].map(
      (c) =>
        `| ${c.round.label} | ${gapCells(c.frequentPlacers)} | ${VERDICT_TEXT[judgeGap(c.frequentPlacers)]} |`,
    ),
    "",
    "**3. Does the youth bonus fit?**",
    "",
    "Young players in their games against adults. A plus means underrated, so the bonus is too low.",
    "",
    "| Category | Games | Predicted wins | Actual wins | DTR gap (likely range) | |",
    "|---|---|---|---|---|---|",
    ...check.youth.map(
      (y) => `| ${y.category} | ${gapCells(y.gap)} | ${VERDICT_TEXT[judgeGap(y.gap)]} |`,
    ),
    "",
    "**Points added or removed this round**",
    "",
    head,
    rule,
    row("Tournament placements", (c) => points(c.points.placements)),
    row("Rated games", (c) => points(c.points.games)),
    row("Youth growth bonus", (c) => points(c.points.youthGrowth)),
    row("Youth minimum rating", (c) => points(c.points.youthMinimum)),
    row("Inactivity deduction", (c) => points(c.points.inactivity)),
    row("Players with a rated game", (c) => c.activePlayers.toLocaleString("en-US")),
    "",
    `_⚠️ on a group means a gap of ${GAP_LIMIT} DTR or more that is very unlikely to be chance. ` +
      "Age categories are the ones players have today. This report only reads data; it changes no ratings._",
    "",
  ].join("\n");
}
