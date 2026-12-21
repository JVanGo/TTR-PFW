import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { DtrDistributionChart } from "@/components/about/DtrDistributionChart";
import { bucketizeDtr } from "@/lib/dtr-distribution";
import {
  MIN_MATCHES_FOR_GAIN,
  TOP_COUNT,
  type ClubPlayer,
  type ClubSummary,
  type PlayerGain,
} from "@/lib/club-stats";

interface Props {
  club: string;
  summary: ClubSummary;
  /** The club's players, highest DTR first. */
  players: ClubPlayer[];
  activePlayers: number;
  topGains: PlayerGain[];
}

export function ClubDetails({ club, summary, players, activePlayers, topGains }: Props) {
  const t = useTranslations("ClubsPage");

  return (
    <>
      <Link href="/ranking" className="text-muted-foreground text-sm hover:underline">
        {t("backToRanking")}
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{club}</h1>
      <Link
        href={`/ranking?club=${encodeURIComponent(club)}`}
        className="mt-1 inline-block text-sm font-medium underline underline-offset-4"
      >
        {t("playerListLink")}
      </Link>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label={t("players")} value={summary.players} />
        <Tile label={t("youth")} value={summary.youth} />
        <Tile label={t("medianDtr")} value={summary.medianDtr} />
        <Tile
          label={t("activeThisSeason")}
          value={activePlayers}
          detail={t("ofPlayers", { count: summary.players })}
        />
      </div>

      <h2 className="mt-8 text-lg font-semibold">{t("distribution")}</h2>
      <div className="mt-3 rounded-md border p-2">
        <DtrDistributionChart buckets={bucketizeDtr(players.map((p) => p.dtr))} />
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("topPlayers")}</h2>
          <ol className="rounded-md border text-sm">
            {players.slice(0, TOP_COUNT).map((p) => (
              <PlayerLine key={p.id} id={p.id} name={p.name}>
                {p.dtr}
              </PlayerLine>
            ))}
          </ol>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("topGains")}</h2>
          {topGains.length > 0 ? (
            <ol className="rounded-md border text-sm">
              {topGains.map((g) => (
                <PlayerLine key={g.id} id={g.id} name={g.name}>
                  <span className="text-emerald-600">+{g.gain}</span>
                </PlayerLine>
              ))}
            </ol>
          ) : (
            <p className="bg-muted/40 text-muted-foreground rounded-md border p-4 text-sm">
              {t("noGains")}
            </p>
          )}
          <p className="text-muted-foreground mt-2 text-xs">
            {t("gainsNote", { count: MIN_MATCHES_FOR_GAIN })}
          </p>
        </section>
      </div>

      <p className="text-muted-foreground mt-6 text-xs">{t("note")}</p>
    </>
  );
}

function Tile({ label, value, detail }: { label: string; value: number; detail?: string }) {
  return (
    <div className="rounded-md border p-4">
      <p className="text-muted-foreground text-xs uppercase">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {detail && <p className="text-muted-foreground text-sm">{detail}</p>}
    </div>
  );
}

function PlayerLine({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <li className="flex items-baseline justify-between gap-3 border-t px-3 py-2 first:border-t-0">
      <Link href={`/player/${id}`} className="hover:underline">
        {name}
      </Link>
      <span className="font-medium tabular-nums">{children}</span>
    </li>
  );
}
