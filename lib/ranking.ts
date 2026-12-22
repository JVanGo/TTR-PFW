import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import {
  fetchFinalTtrByPlayer,
  fetchLatestTtrAndChangeByPlayer,
  fetchTtrAsOfByPlayer,
} from "@/lib/supabase/latestTtr";
import { fetchDataVersion, type RankingStamp } from "@/lib/ranking-freshness";
import { fetchLatestSnapshot } from "@/lib/verbandsrangliste";
import { createPublicClient } from "@/lib/supabase/public";
import { estimateTtr, isPlayerClass, type PlayerClass } from "@/lib/conversions";
import { klassierungForDtr, type Klassierung } from "@/lib/klassierung";
import { AGE_CATEGORIES, type AgeCategory } from "@/lib/age-categories";
import {
  ersteinstufungFor,
  isMatchInactive as computeIsMatchInactive,
} from "@/lib/import/ttr-simulation";
import { RETURNING_PLAYER_PFW_OVERRIDES } from "@/lib/import/season-start-overrides";
import { previousSeasonLabel, WEEK_CHANGE_DAYS } from "@/lib/season";
import { nameKey } from "@/lib/name-key";
import { identityKey } from "@/lib/identity-key";

function isAgeCategory(value: string | null): value is AgeCategory {
  return value != null && (AGE_CATEGORIES as readonly string[]).includes(value);
}

/** Tag used to invalidate the cached ranking after an admin edit or import. */
export const RANKING_CACHE_TAG = "ranking";

export const CURRENT_SEASON = "2026-2027";

export interface RankingRow {
  id: string;
  rank: number;
  name: string;
  club: string | null;
  /** No rated match in 24+ months (see DëschTennisRating.pdf's Inaktivitätsabzug) — always false for youth players, who are exempt. */
  isMatchInactive: boolean;
  dtr: number;
  klassierung: Klassierung;
  /** Non-null age_category (youth per the PDF's Ersteinstufung categories) — used by the Lineup Builder. */
  isYouth: boolean;
  isKader: boolean;
  /** The raw age category behind `isYouth`, or null for an adult — used by the Lineup Builder's competition age-eligibility filter. */
  ageCategory: AgeCategory | null;
  /** DTR on the newest Verbandsrangliste snapshot this season, or null if not on it — used by the Lineup Builder's NL teams. */
  snapshotDtr: number | null;
  /** DTR change from the latest WEEK_CHANGE_DAYS days of games, or null for none (or no change). */
  weekChange: number | null;
}

interface PlayerRow {
  id: string;
  name: string;
  name_key: string;
  class: string;
  pfw: number;
  club: string | null;
  is_active: boolean;
  classement_points: number | null;
  age_category: string | null;
  is_kader: boolean;
  last_match_date: string | null;
  inactivity_exempt: boolean;
}

/**
 * The one place a player's current DTR is computed: their latest simulated
 * rating this season; or, if they haven't played yet this season, their own
 * settled final rating from the season immediately prior (matches.player_id
 * already IS this table's own id, so this needs none of the R2 identity
 * resolution the season simulation does for the same lookup); or, failing
 * that too (no prior-season history at all), the season-starting rating
 * that seeds the simulation for everyone. Both `/ranking` and the player
 * profile page read from here so the numbers shown always agree.
 *
 * With `asOfIso`, computes the DTR as it stood at the end of that day
 * instead (see fetchTtrAsOfByPlayer), for taking the Verbandsrangliste
 * snapshot; `snapshotDtr` is then left null.
 */
export async function computeRankingRows(
  supabase: SupabaseClient,
  asOfIso?: string,
): Promise<RankingRow[]> {
  const [allPlayers, { latest: latestTtrByPlayer, changeSince }, snapshot] = await Promise.all([
    fetchAllRows<PlayerRow>(
      supabase,
      "players",
      "id, name, name_key, class, pfw, club, is_active, classement_points, age_category, is_kader, last_match_date, inactivity_exempt",
    ),
    asOfIso
      ? fetchTtrAsOfByPlayer(supabase, CURRENT_SEASON, asOfIso).then((latest) => ({
          latest,
          changeSince: new Map<string, number>(),
        }))
      : fetchLatestTtrAndChangeByPlayer(
          supabase,
          CURRENT_SEASON,
          new Date().toISOString().slice(0, 10),
          WEEK_CHANGE_DAYS,
        ),
    asOfIso ? null : fetchLatestSnapshot(supabase, CURRENT_SEASON),
  ]);
  // Last season is finished, so only its final ratings are needed.
  // Downloading all of its ~82,000 rows here (until 2026-12-22) slowed the
  // whole site down for several seconds on every recalculation.
  const priorSeasonTtrByPlayer = await fetchFinalTtrByPlayer(
    supabase,
    previousSeasonLabel(CURRENT_SEASON),
  );

  // A player who's dropped off FLTT's own official ranking list is excluded
  // from the ranking entirely (not just badged) — filtered out here, before
  // ranks are assigned, so remaining players' rank numbers have no gaps.
  const players = allPlayers.filter((p) => p.is_active);
  const todayIso = new Date().toISOString().slice(0, 10);

  // Matched by name+club, not flttPlayerId — this file deliberately stays
  // Mongo-free (it's on the hot path for every page load), so it can't do
  // the simulation's own flttPlayerId resolution. Only matters for a
  // returning player who hasn't played any matches yet this season; once
  // they have, their simulated rating (fed by this same override, see
  // ttr-simulation-io.ts) takes over via latestTtrByPlayer above.
  const returningPfwOverrideByIdentity = new Map(
    RETURNING_PLAYER_PFW_OVERRIDES.map((o) => [identityKey(nameKey(o.name), o.club), o.pfw]),
  );

  const withDtr = players.map((p) => {
    const kl: PlayerClass = isPlayerClass(p.class) ? p.class : "D3";
    const ageCategory = isAgeCategory(p.age_category) ? p.age_category : null;
    const effectivePfw =
      returningPfwOverrideByIdentity.get(identityKey(p.name_key, p.club)) ?? Number(p.pfw);
    const seasonStart = estimateTtr(effectivePfw, kl, p.classement_points);

    let dtr: number;
    if (latestTtrByPlayer.has(p.id)) {
      dtr = latestTtrByPlayer.get(p.id)!;
    } else if (priorSeasonTtrByPlayer.has(p.id)) {
      dtr = priorSeasonTtrByPlayer.get(p.id)!;
    } else if (seasonStart != null) {
      dtr = seasonStart;
    } else if (kl === "D3") {
      // No classement points on file and never promoted past D3 — a true
      // beginner, with nothing to go on but their age bracket's own
      // starting point.
      dtr = ersteinstufungFor(ageCategory);
    } else {
      // Already placed above D3 by FLTT, just missing a points value in our
      // data — use that class's own zero-point anchor rather than guessing
      // a beginner's rating for someone who plainly isn't one.
      dtr = estimateTtr(effectivePfw, kl, 0)!;
    }

    return {
      id: p.id,
      name: p.name,
      club: p.club,
      isMatchInactive:
        ageCategory == null &&
        !p.inactivity_exempt &&
        computeIsMatchInactive(p.last_match_date, todayIso),
      dtr,
      klassierung: klassierungForDtr(dtr),
      isYouth: ageCategory != null,
      isKader: p.is_kader,
      ageCategory,
      snapshotDtr: snapshot?.dtrByPlayer.get(p.id) ?? null,
      weekChange: changeSince.get(p.id) ?? null,
    };
  });

  withDtr.sort((a, b) => {
    if (b.dtr !== a.dtr) return b.dtr - a.dtr;
    return a.name.localeCompare(b.name);
  });

  return withDtr.map((p, i) => ({ ...p, rank: i + 1 }));
}

interface StoredRanking {
  rows: RankingRow[];
  /** ISO time of the calculation. */
  calculatedAt: string;
  stamp: RankingStamp;
}

/**
 * Building the ranking reads every player and every match of the season
 * (several seconds), so the result is stored and shared by all visitors. It
 * is recalculated when the data changed or a new day began: admin edits do
 * so at once (`RANKING_CACHE_TAG`), everything else is noticed within
 * minutes by app/api/refresh-ranking. The 1-day `revalidate` is a safety net
 * in case that check ever stops running.
 *
 * Bump the "-v9" suffix whenever RankingRow changes shape: Vercel keeps
 * stored entries across deploys (a "-v1" entry was served for hours without
 * a newly added field, 2026-09-12).
 */
async function calculateRanking(): Promise<StoredRanking> {
  const supabase = createPublicClient();
  const calculatedAt = new Date().toISOString();
  // Read before the data: a write during the calculation then shows up as
  // a newer version, and the next check recalculates.
  const version = await fetchDataVersion(supabase);
  const rows = await computeRankingRows(supabase);
  return { rows, calculatedAt, stamp: { version, day: calculatedAt.slice(0, 10) } };
}
// unstable_cache makes the function's compiled source text part of the key.
// That text differs between the pages and app/api/refresh-ranking, which
// left each with its own copy (found 2026-12-22), so pin it.
calculateRanking.toString = () => "calculateRanking";

const getCachedRanking = unstable_cache(calculateRanking, ["ranking-rows-v9", CURRENT_SEASON], {
  revalidate: 86400,
  tags: [RANKING_CACHE_TAG],
});

/** The stored ranking, read only once per request (a page's title and body both use it). */
export const getStoredRanking = cache(getCachedRanking);

export async function getRankingRows(): Promise<RankingRow[]> {
  return (await getStoredRanking()).rows;
}
