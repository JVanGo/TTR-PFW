import { getTranslations, getFormatter } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { DtrRangeSelect } from "@/components/ranking/DtrRangeSelect";
import { DTR_RANGES, isInDtrRange, rankingHref, type DtrRange } from "@/lib/dtr-ranges";

interface Props {
  selected: DtrRange | null;
  /** DTRs of everyone the other filters (club, search) leave in the list. */
  dtrs: number[];
  club: string;
  search: string;
}

/** The DTR range filter: buttons, or a dropdown on phones, where the buttons
 * would push the player list off the screen. */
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
    <>
      <DtrRangeSelect
        options={entries.map((p) => ({
          label: `${p === entries[0] ? t("allDropdown") : p.label} (${format.number(p.count)})`,
          href: p.href,
        }))}
        selectedHref={(entries.find((p) => p.active) ?? entries[0]).href}
        ariaLabel={t("ariaLabel")}
        className="sm:hidden"
      />
      <nav aria-label={t("ariaLabel")} className="hidden flex-wrap gap-2 sm:flex">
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
    </>
  );
}
