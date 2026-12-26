"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { rankingHref, type DtrRange } from "@/lib/dtr-ranges";

interface Props {
  clubs: string[];
  initialSearch: string;
  dtrRange: DtrRange | null;
  searchPlaceholder: string;
  searchAriaLabel: string;
  clubFilterAriaLabel: string;
  allClubsLabel: string;
}

/**
 * The ranking view without a club is server-paginated — unlike
 * RankingTable, there's no full row list in the browser to filter locally,
 * so search and club selection navigate to a fresh server render instead of
 * updating in place. Picking a club hands off to ClubRankingView, which
 * receives just that club's players.
 */
export function RankingBrowserControls({
  clubs,
  initialSearch,
  dtrRange,
  searchPlaceholder,
  searchAriaLabel,
  clubFilterAriaLabel,
  allClubsLabel,
}: Props) {
  const router = useRouter();
  const [search, setSearch] = useState(initialSearch);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          router.push(rankingHref({ dtr: dtrRange, search: search.trim() }));
        }}
      >
        <input
          type="search"
          inputMode="search"
          placeholder={searchPlaceholder}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="border-input bg-background focus:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:ring-2 focus:outline-none"
          aria-label={searchAriaLabel}
        />
      </form>
      <select
        defaultValue=""
        onChange={(e) => {
          router.push(rankingHref({ dtr: dtrRange, club: e.target.value }));
        }}
        className="border-input bg-background focus:ring-ring rounded-md border px-3 py-2 text-sm shadow-sm focus:ring-2 focus:outline-none"
        aria-label={clubFilterAriaLabel}
      >
        <option value="">{allClubsLabel}</option>
        {clubs.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </div>
  );
}
