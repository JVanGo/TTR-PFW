import type { SupabaseClient } from "@supabase/supabase-js";

/** Rated matches a player needs this season to appear in the gains list. */
export const MIN_MATCHES_FOR_GAIN = 5;
/** Length of the "top players" and "biggest gains" lists. */
export const TOP_COUNT = 5;

/** The parts of a ranking row the club statistics need. */
export interface ClubPlayer {
  id: string;
  name: string;
  dtr: number;
  isYouth: boolean;
}

export interface ClubSummary {
  players: number;
  youth: number;
  medianDtr: number;
}

export interface SeasonRow {
  player_id: string;
  match_date: string;
  competition: string;
  ttr_delta: number;
  k_factor: number | null;
}

export interface PlayerGain {
  id: string;
  name: string;
  matches: number;
  gain: number;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** The key numbers of one club, from its (at least one) players. */
export function summarizeClub(players: Pick<ClubPlayer, "dtr" | "isYouth">[]): ClubSummary {
  return {
    players: players.length,
    youth: players.filter((p) => p.isYouth).length,
    medianDtr: median(players.map((p) => p.dtr)),
  };
}

/**
 * How many of `players` played a rated match this season, and who gained the
 * most DTR. A gain is the sum of all changes up to `todayIso` (matches and
 * bonuses); the Ersteinstufung minimum is a correction rather than a gain, so
 * it's left out. Only rows with a K-factor are rated matches.
 */
export function computeClubActivity(
  players: Pick<ClubPlayer, "id" | "name">[],
  rows: SeasonRow[],
  todayIso: string,
): { activePlayers: number; topGains: PlayerGain[] } {
  const totals = new Map<string, { matches: number; change: number }>();
  for (const r of rows) {
    if (r.match_date > todayIso || r.competition === "Ersteinstufung-Mindestwert") continue;
    const total = totals.get(r.player_id) ?? { matches: 0, change: 0 };
    if (r.k_factor != null) total.matches++;
    total.change += r.ttr_delta;
    totals.set(r.player_id, total);
  }

  const seasons = players.map((p) => {
    const total = totals.get(p.id);
    return {
      id: p.id,
      name: p.name,
      matches: total?.matches ?? 0,
      gain: Math.round(total?.change ?? 0),
    };
  });

  return {
    activePlayers: seasons.filter((s) => s.matches > 0).length,
    topGains: seasons
      .filter((s) => s.matches >= MIN_MATCHES_FOR_GAIN && s.gain > 0)
      .sort((a, b) => b.gain - a.gain || a.name.localeCompare(b.name))
      .slice(0, TOP_COUNT),
  };
}

/** This season's `matches` rows for just the given players. */
export async function fetchSeasonRowsForPlayers(
  supabase: SupabaseClient,
  season: string,
  playerIds: string[],
): Promise<SeasonRow[]> {
  // The ids travel in the request's address, so they go out in small groups.
  const GROUP_SIZE = 50;
  const PAGE_SIZE = 1000;
  const groups: string[][] = [];
  for (let i = 0; i < playerIds.length; i += GROUP_SIZE) {
    groups.push(playerIds.slice(i, i + GROUP_SIZE));
  }

  const results = await Promise.all(
    groups.map(async (ids) => {
      const out: SeasonRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from("matches")
          .select("player_id, match_date, competition, ttr_delta, k_factor")
          .eq("season", season)
          .in("player_id", ids)
          .order("id")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(`fetchSeasonRowsForPlayers: ${error.message}`);
        out.push(...((data ?? []) as SeasonRow[]));
        if (!data || data.length < PAGE_SIZE) return out;
      }
    }),
  );
  return results.flat();
}
