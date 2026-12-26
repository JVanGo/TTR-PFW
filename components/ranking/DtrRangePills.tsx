import { getTranslations, getFormatter } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { DTR_RANGES, isInDtrRange, rankingHref, type DtrRange } from "@/lib/dtr-ranges";

interface Props {
  selected: DtrRange | null;
  /** DTRs of everyone the other filters (club, search) leave in the list. */
  dtrs: number[];
  club: string;
  search: string;
}

export async function DtrRangePills({ selected, dtrs, club, search }: Props) {
  const t = await getTranslations("DtrRangePills");
  const format = await getFormatter();
  const entries = [
    {
      label: t("all"),
      href: rankingHref({ club, search }),
      count: dtrs.length,
      active: selected === null,
    },
    ...DTR_RANGES.map((range) => ({
      label: range.label,
      href: rankingHref({ dtr: range, club, search }),
      count: dtrs.filter((dtr) => isInDtrRange(dtr, range)).length,
      active: selected?.min === range.min,
    })),
  ];

  return (
    <nav aria-label={t("ariaLabel")} className="flex flex-wrap gap-2">
      {entries.map((p) => (
        <Link
          key={p.label}
          href={p.href}
          aria-current={p.active ? "page" : undefined}
          className={
            "rounded-full border px-3 py-1 text-sm whitespace-nowrap transition-colors " +
            (p.active
              ? "border-foreground bg-foreground text-background"
              : "border-input hover:bg-accent hover:text-accent-foreground")
          }
        >
          <span className="font-medium tabular-nums">{p.label}</span>
          <span className="ml-1 tabular-nums opacity-70">({format.number(p.count)})</span>
        </Link>
      ))}
    </nav>
  );
}
