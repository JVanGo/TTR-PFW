import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  SIMILAR_DTR_MARGIN,
  winPercent,
  type OpponentLevel,
  type PlayerStats as Stats,
  type WinLoss,
} from "@/lib/player-stats";

const LEVELS: OpponentLevel[] = ["higher", "similar", "lower"];

interface Props {
  stats: Stats;
  formatDate: (iso: string) => string;
}

export function PlayerStats({ stats, formatDate }: Props) {
  const t = useTranslations("PlayerStats");
  const { overall, bestWin, byOpponentLevel, bySets } = stats;
  const vsHigherRated = byOpponentLevel.higher;
  const hasHigherRated = vsHigherRated.wins + vsHigherRated.losses > 0;
  const hasSets = bySets.some((s) => s.wins + s.losses > 0);

  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-semibold">{t("title")}</h2>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-md border p-4">
          <p className="text-muted-foreground text-xs uppercase">{t("winRate")}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {t("percent", { value: winPercent(overall) })}
          </p>
          <p className="text-muted-foreground text-sm">{t("record", { ...overall })}</p>
        </div>
        <div className="rounded-md border p-4">
          <p className="text-muted-foreground text-xs uppercase">{t("vsHigherRated")}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {hasHigherRated ? t("wins", { count: vsHigherRated.wins }) : "—"}
          </p>
          <p className="text-muted-foreground text-sm">
            {hasHigherRated
              ? t("outOfGames", { count: vsHigherRated.wins + vsHigherRated.losses })
              : t("noHigherRated")}
          </p>
        </div>
        <div className="rounded-md border p-4">
          <p className="text-muted-foreground text-xs uppercase">{t("bestWin")}</p>
          {bestWin ? (
            <>
              <p className="mt-1 text-xl font-semibold tabular-nums">
                {t("dtrValue", { value: String(bestWin.opponentDtr) })}
              </p>
              <p className="text-muted-foreground text-sm">
                {bestWin.opponentPlayerId ? (
                  <Link href={`/player/${bestWin.opponentPlayerId}`} className="hover:underline">
                    {bestWin.opponentName}
                  </Link>
                ) : (
                  bestWin.opponentName
                )}
                {" · "}
                {formatDate(bestWin.date)}
              </p>
            </>
          ) : (
            <p className="mt-1 text-xl font-semibold">—</p>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-md border p-4">
          <h3 className="mb-3 text-sm font-medium">{t("byOpponentLevel")}</h3>
          <ul className="space-y-3">
            {LEVELS.map((level) => (
              <WinBar key={level} label={t(`level.${level}`)} record={byOpponentLevel[level]} />
            ))}
          </ul>
        </div>
        {hasSets && (
          <div className="rounded-md border p-4">
            <h3 className="mb-3 text-sm font-medium">{t("bySets")}</h3>
            <ul className="space-y-3">
              {bySets.map((s) => (
                <WinBar key={s.sets} label={t("sets", { count: s.sets })} record={s} />
              ))}
            </ul>
          </div>
        )}
      </div>

      <p className="text-muted-foreground mt-3 text-xs">
        {t("note", { margin: SIMILAR_DTR_MARGIN })}
      </p>
    </section>
  );
}

/** One labelled row; the filled part of the bar is the share of games won. */
function WinBar({ label, record }: { label: string; record: WinLoss }) {
  const t = useTranslations("PlayerStats");
  const percent = winPercent(record);
  const hasGames = record.wins + record.losses > 0;

  return (
    <li className="text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="tabular-nums">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {hasGames ? (
            <>
              {t("record", { wins: record.wins, losses: record.losses })}
              {" · "}
              <span className="text-foreground font-medium">
                {t("percent", { value: percent })}
              </span>
            </>
          ) : (
            t("noGames")
          )}
        </span>
      </div>
      <div className="bg-muted mt-1 h-2 overflow-hidden rounded-full" aria-hidden="true">
        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} />
      </div>
    </li>
  );
}
