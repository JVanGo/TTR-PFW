/** The columns of a stored `matches` row the statistics need. */
export interface MatchForStats {
  match_date: string;
  opponent_name: string;
  opponent_player_id: string | null;
  opponent_ttr: number | null;
  score: string | null;
  result: string;
  ttr_delta: number;
  new_ttr: number;
  k_factor: number | null;
}

export interface WinLoss {
  wins: number;
  losses: number;
}

export interface BestWin {
  date: string;
  opponentName: string;
  opponentPlayerId: string | null;
  opponentDtr: number;
}

export interface PlayerStats {
  overall: WinLoss;
  /** Games against an opponent whose DTR was higher at the time. */
  vsHigherRated: WinLoss;
  bestWin: BestWin | null;
  /** By the opponent's DTR in 100-point ranges, strongest first; ranges without games are left out. */
  byOpponentDtr: (WinLoss & { start: number; end: number })[];
  /** Best-of-5 games by number of sets played; always 3, 4 and 5. */
  bySets: (WinLoss & { sets: number })[];
}

const RANGE_WIDTH = 100;
const SETS_TO_WIN = 3;

/**
 * The player's own DTR before each game, in the same order as `matches`
 * (which must be in play order). Games are rated together per competition and
 * day, and every row of such a group stores the same settled `new_ttr`, so
 * the starting point is that value minus the whole group's changes — not
 * minus the single game's own change.
 */
export function dtrBeforeEachMatch(
  matches: Pick<MatchForStats, "match_date" | "new_ttr" | "ttr_delta">[],
): number[] {
  const before: number[] = [];
  let start = 0;
  while (start < matches.length) {
    const { match_date, new_ttr } = matches[start];
    let end = start;
    let change = 0;
    while (
      end < matches.length &&
      matches[end].match_date === match_date &&
      matches[end].new_ttr === new_ttr
    ) {
      change += matches[end].ttr_delta;
      end++;
    }
    for (let i = start; i < end; i++) before.push(Math.round(new_ttr - change));
    start = end;
  }
  return before;
}

export function winPercent({ wins, losses }: WinLoss): number {
  const games = wins + losses;
  return games === 0 ? 0 : Math.round((100 * wins) / games);
}

function setsPlayed(score: string | null): number | null {
  const parsed = score?.match(/^(\d+)\s*-\s*(\d+)$/);
  if (!parsed) return null;
  const [a, b] = [Number(parsed[1]), Number(parsed[2])];
  return Math.max(a, b) === SETS_TO_WIN ? a + b : null;
}

/**
 * Win/loss statistics over the rated games in `matches` (in play order).
 * Only rows with a K-factor count, which leaves out forfeits and the
 * bonus/deduction rows. Returns null when there are no rated games.
 */
export function computePlayerStats(matches: MatchForStats[]): PlayerStats | null {
  const overall: WinLoss = { wins: 0, losses: 0 };
  const vsHigherRated: WinLoss = { wins: 0, losses: 0 };
  const ranges = new Map<number, WinLoss>();
  const sets = new Map<number, WinLoss>([3, 4, 5].map((n) => [n, { wins: 0, losses: 0 }]));
  let bestWin: BestWin | null = null;

  const ownDtr = dtrBeforeEachMatch(matches);

  matches.forEach((m, i) => {
    if (m.k_factor == null || (m.result !== "W" && m.result !== "L")) return;
    const outcome = m.result === "W" ? "wins" : "losses";
    overall[outcome]++;

    const length = sets.get(setsPlayed(m.score) ?? -1);
    if (length) length[outcome]++;

    if (m.opponent_ttr == null) return;
    if (m.opponent_ttr > ownDtr[i]) vsHigherRated[outcome]++;

    const start = Math.floor(m.opponent_ttr / RANGE_WIDTH) * RANGE_WIDTH;
    const range = ranges.get(start) ?? { wins: 0, losses: 0 };
    range[outcome]++;
    ranges.set(start, range);

    if (m.result === "W" && (bestWin === null || m.opponent_ttr > bestWin.opponentDtr)) {
      bestWin = {
        date: m.match_date,
        opponentName: m.opponent_name,
        opponentPlayerId: m.opponent_player_id,
        opponentDtr: m.opponent_ttr,
      };
    }
  });

  if (overall.wins + overall.losses === 0) return null;

  return {
    overall,
    vsHigherRated,
    bestWin,
    byOpponentDtr: [...ranges.entries()]
      .sort(([a], [b]) => b - a)
      .map(([start, record]) => ({ start, end: start + RANGE_WIDTH - 1, ...record })),
    bySets: [...sets.entries()].map(([n, record]) => ({ sets: n, ...record })),
  };
}
