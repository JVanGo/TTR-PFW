import type { SupabaseClient } from "@supabase/supabase-js";

/** What a stored ranking was calculated from. */
export interface RankingStamp {
  /** The database's change counter at the time (see fetchDataVersion). */
  version: string | null;
  /** The UTC day it was calculated on: inactivity and the weekly arrows depend on today's date. */
  day: string;
}

/**
 * Changes whenever anything is written to the tables behind the ranking,
 * by whatever route (see the ranking_data_version migration). Null if it
 * can't be read: the ranking itself must not fail over this.
 */
export async function fetchDataVersion(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.rpc("ranking_data_version");
  if (error) {
    console.error(`fetchDataVersion: ${error.message}`);
    return null;
  }
  return data as string;
}

/** Whether the stored ranking no longer matches the data or the date. */
export function isRankingOutdated(stored: RankingStamp, now: RankingStamp): boolean {
  if (stored.day !== now.day) return true;
  return now.version != null && stored.version !== now.version;
}
