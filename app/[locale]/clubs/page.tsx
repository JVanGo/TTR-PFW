import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClubDetails } from "@/components/clubs/ClubDetails";
import { SiteFooter } from "@/components/SiteFooter";
import { computeClubActivity, fetchSeasonRowsForPlayers, summarizeClub } from "@/lib/club-stats";
import { CURRENT_SEASON, getRankingRows } from "@/lib/ranking";
import { createPublicClient } from "@/lib/supabase/public";

interface PageProps {
  searchParams: Promise<{ club?: string | string[] }>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const t = await getTranslations("ClubsPage");
  const { club } = await searchParams;
  const known = typeof club === "string" && (await getRankingRows()).some((p) => p.club === club);
  return known ? { title: t("pageTitle", { club }) } : {};
}

/** One club's statistics, picked with `?club=` like the ranking's club view. */
export default async function ClubPage({ searchParams }: PageProps) {
  const { club } = await searchParams;
  if (typeof club !== "string" || !club) notFound();

  // Ranking rows are already sorted by DTR, highest first.
  const players = (await getRankingRows()).filter((p) => p.club === club);
  if (players.length === 0) notFound();

  const rows = await fetchSeasonRowsForPlayers(
    createPublicClient(),
    CURRENT_SEASON,
    players.map((p) => p.id),
  );
  const activity = computeClubActivity(players, rows, new Date().toISOString().slice(0, 10));

  return (
    <>
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <ClubDetails club={club} summary={summarizeClub(players)} players={players} {...activity} />
      </div>
      <SiteFooter />
    </>
  );
}
