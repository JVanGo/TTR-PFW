import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { dateLocale } from "@/i18n/routing";
import { getRankingRows, CURRENT_SEASON, type RankingRow } from "@/lib/ranking";
import { getCompetitions, type Competition } from "@/lib/competitions";
import { getCompetitionTeamCounts, type ClubTeamCount } from "@/lib/competitionTeamCounts";
import { dtrRangeFromParam, isInDtrRange, type DtrRange } from "@/lib/dtr-ranges";
import { nameMatcher } from "@/lib/name-search";
import { createPublicClient } from "@/lib/supabase/public";
import { fetchLatestSnapshotTeilrunde, snapshotDateFor } from "@/lib/verbandsrangliste";
import { DtrRangePills } from "@/components/ranking/DtrRangePills";
import { ClubRankingView } from "@/components/ranking/ClubRankingView";
import { RankingBrowser } from "@/components/ranking/RankingBrowser";
import { PAGE_SIZE } from "@/components/ranking/RankingTableRows";
import { SiteFooter } from "@/components/SiteFooter";

interface PageProps {
  searchParams: Promise<{ dtr?: string; club?: string; search?: string; page?: string }>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const t = await getTranslations("RankingPage");
  const { club } = await searchParams;
  const known = club && (await getRankingRows()).some((p) => p.club === club);
  return { title: known ? t("clubPageTitle", { club }) : t("pageTitle") };
}

export default async function RankingPage({ searchParams }: PageProps) {
  const t = await getTranslations("RankingPage");
  const locale = await getLocale();
  const sp = await searchParams;
  const initialClub = sp.club ?? "";
  const search = initialClub ? "" : (sp.search ?? "");
  const dtrRange = dtrRangeFromParam(sp.dtr);

  const [all, competitions, teamCountsByCompetition, snapshotTeilrunde] = await Promise.all([
    getRankingRows(),
    getCompetitions(),
    getCompetitionTeamCounts(CURRENT_SEASON),
    fetchLatestSnapshotTeilrunde(createPublicClient(), CURRENT_SEASON),
  ]);
  const snapshotDate =
    snapshotTeilrunde != null ? snapshotDateFor(CURRENT_SEASON, snapshotTeilrunde) : null;

  const matches = nameMatcher(search);
  const listed = initialClub
    ? all.filter((p) => p.club === initialClub)
    : search.trim()
      ? all.filter((p) => matches(p.name))
      : all;

  return (
    <>
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("title")}</h1>
          <p className="text-muted-foreground text-sm">{t("subtitle")}</p>
          {!initialClub && snapshotDate && (
            // A plain link, not next-intl's Link: the PDF lives outside the localized routes.
            <a
              href="/verbandsrangliste.pdf"
              target="_blank"
              rel="noopener"
              className="text-sm font-medium underline underline-offset-4"
            >
              {t("downloadSnapshot", {
                date: new Date(`${snapshotDate}T00:00:00Z`).toLocaleDateString(dateLocale(locale), {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                }),
              })}
            </a>
          )}
          {initialClub && (
            <Link
              href={`/clubs?club=${encodeURIComponent(initialClub)}`}
              className="self-start text-sm font-medium underline underline-offset-4"
            >
              {t("clubStatistics")}
            </Link>
          )}
        </div>

        <div className="mt-5 flex flex-col gap-4">
          <DtrRangePills
            selected={dtrRange}
            dtrs={listed.map((p) => p.dtr)}
            club={initialClub}
            search={search}
          />
          {initialClub ? (
            <RankingFiltered
              all={all}
              rows={listed}
              dtrRange={dtrRange}
              initialClub={initialClub}
              competitions={competitions}
              teamCountsByCompetition={teamCountsByCompetition}
              snapshotDate={snapshotDate}
            />
          ) : (
            <RankingBrowserSection
              all={all}
              listed={listed}
              dtrRange={dtrRange}
              search={search}
              pageParam={sp.page}
            />
          )}
        </div>
      </div>
      <SiteFooter />
    </>
  );
}

/** One club's players, with instant client-side search/pagination and the
 * Lineup Builder. Only that club's players ship (the whole ranking was
 * ~1.1 MB); picking another club in the dropdown loads that club's page
 * instead of filtering locally. */
function RankingFiltered({
  all,
  rows,
  dtrRange,
  initialClub,
  competitions,
  teamCountsByCompetition,
  snapshotDate,
}: {
  all: RankingRow[];
  rows: RankingRow[];
  dtrRange: DtrRange | null;
  initialClub: string;
  competitions: Competition[];
  teamCountsByCompetition: Record<string, Record<string, ClubTeamCount>>;
  snapshotDate: string | null;
}) {
  const clubSet = new Set<string>();
  for (const p of all) {
    if (p.club) clubSet.add(p.club);
  }
  const clubs = Array.from(clubSet).sort((a, b) => a.localeCompare(b));

  return (
    // Keyed by club so following a club link from inside this view (e.g. a
    // name after switching the dropdown) resets it to the linked club.
    <ClubRankingView
      key={initialClub}
      rows={rows}
      dtrRange={dtrRange}
      clubs={clubs}
      initialClub={initialClub}
      competitions={competitions}
      teamCountsByCompetition={teamCountsByCompetition}
      snapshotDate={snapshotDate}
    />
  );
}

/** The landing state (no club): server-paginated instead of shipping every
 * player. The DTR range is applied here, on the server, too. */
function RankingBrowserSection({
  all,
  listed,
  dtrRange,
  search,
  pageParam,
}: {
  all: RankingRow[];
  /** The players matching the search, before the DTR range. */
  listed: RankingRow[];
  dtrRange: DtrRange | null;
  search: string;
  pageParam: string | undefined;
}) {
  const found = dtrRange ? listed.filter((p) => isInDtrRange(p.dtr, dtrRange)) : listed;

  const pageCount = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const requestedPage = Number(pageParam);
  const page = Math.min(pageCount, Math.max(1, Number.isFinite(requestedPage) ? requestedPage : 1));
  const rows = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const clubSet = new Set<string>();
  for (const p of all) {
    if (p.club) clubSet.add(p.club);
  }
  const clubs = Array.from(clubSet).sort((a, b) => a.localeCompare(b));

  return (
    <RankingBrowser
      rows={rows}
      totalCount={found.length}
      page={page}
      pageCount={pageCount}
      clubs={clubs}
      search={search}
      dtrRange={dtrRange}
    />
  );
}
