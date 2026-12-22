import { revalidateTag } from "next/cache";
import { getStoredRanking, RANKING_CACHE_TAG } from "@/lib/ranking";
import { fetchDataVersion, isRankingOutdated } from "@/lib/ranking-freshness";
import { createPublicClient } from "@/lib/supabase/public";

export const dynamic = "force-dynamic";

/**
 * Opened every 5 minutes by the database (see the keep_ranking_fresh
 * migration). Marks the stored ranking as outdated if the data or the date
 * changed since it was calculated. The next request, at the latest this
 * route's own next run, still gets the old ranking right away while the new
 * one is calculated in the background, so no visitor waits for it.
 *
 * Needs no password: it can only cause a recalculation when one is due.
 */
export async function GET() {
  const version = await fetchDataVersion(createPublicClient());
  const { calculatedAt, stamp } = await getStoredRanking();
  const outdated = isRankingOutdated(stamp, {
    version,
    day: new Date().toISOString().slice(0, 10),
  });
  if (outdated) revalidateTag(RANKING_CACHE_TAG, "max");
  return Response.json(
    { outdated, calculatedAt, versionKnown: version != null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
