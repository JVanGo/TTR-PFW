import { unstable_cache } from "next/cache";
import { CURRENT_SEASON } from "@/lib/ranking";
import { createPublicClient } from "@/lib/supabase/public";
import {
  fetchLatestSnapshotTeilrunde,
  fetchSnapshotList,
  snapshotDateFor,
  type Teilrunde,
} from "@/lib/verbandsrangliste";
import { buildVerbandsranglistePdf } from "@/lib/verbandsrangliste-pdf";

/**
 * The finished PDF, kept in Next's data cache as base64 (it stores JSON, max
 * 2 MB). Unlike the CDN copy it survives a deploy, so change the key when the
 * PDF's layout changes. Player names are read live, hence the hourly refresh.
 */
const getPdfBase64 = unstable_cache(
  async (season: string, teilrunde: Teilrunde): Promise<string> => {
    const rows = await fetchSnapshotList(createPublicClient(), season, teilrunde);
    const pdf = await buildVerbandsranglistePdf(
      rows,
      season,
      teilrunde,
      snapshotDateFor(season, teilrunde),
    );
    return Buffer.from(pdf).toString("base64");
  },
  ["verbandsrangliste-pdf-v1"],
  { revalidate: 3600 },
);

/**
 * The newest Verbandsrangliste of the current season as a PDF, linked from
 * the Ranking page. Lives outside app/[locale]/ (proxy.ts skips `.pdf`
 * paths, so next-intl never rewrites it). The snapshot is frozen, so the
 * CDN may keep it for an hour.
 */
export async function GET() {
  const teilrunde = await fetchLatestSnapshotTeilrunde(createPublicClient(), CURRENT_SEASON);
  if (teilrunde == null) {
    return new Response("No Verbandsrangliste has been taken for this season yet.", {
      status: 404,
    });
  }

  const pdf = Buffer.from(await getPdfBase64(CURRENT_SEASON, teilrunde), "base64");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Verbandsrangliste-${CURRENT_SEASON}-Teilrunde-${teilrunde}.pdf"`,
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
