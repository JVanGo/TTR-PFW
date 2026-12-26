import { KLASSIERUNG_BOUNDARIES } from "@/lib/klassierung";

/**
 * The DTR ranges offered as filters on the ranking page, lowest first. Same
 * limits as the bands in lib/klassierung.ts, but the site only ever shows the
 * numbers, never the class names.
 */
export interface DtrRange {
  min: number;
  /** Inclusive; null = no upper limit. */
  max: number | null;
  /** What visitors see, e.g. "1400–1499". */
  label: string;
}

function labelFor(min: number, max: number | null): string {
  if (max === null) return `≥ ${min}`;
  if (min === 0) return `< ${max + 1}`;
  return `${min}–${max}`;
}

export const DTR_RANGES: DtrRange[] = KLASSIERUNG_BOUNDARIES.map(({ min, max }) => ({
  min,
  max,
  label: labelFor(min, max),
}));

/** The range a `?dtr=` value stands for (its lower limit), or null if there's none. */
export function dtrRangeFromParam(value: string | undefined): DtrRange | null {
  return DTR_RANGES.find((r) => String(r.min) === value) ?? null;
}

export function isInDtrRange(dtr: number, range: DtrRange): boolean {
  return dtr >= range.min && (range.max === null || dtr < range.max + 1);
}

/** Link to the ranking page that keeps whichever filters are set. */
export function rankingHref(filters: {
  dtr?: DtrRange | null;
  club?: string | null;
  search?: string;
  page?: number;
}): string {
  const params = new URLSearchParams();
  if (filters.dtr) params.set("dtr", String(filters.dtr.min));
  if (filters.club) params.set("club", filters.club);
  if (filters.search) params.set("search", filters.search);
  if (filters.page) params.set("page", String(filters.page));
  const query = params.toString();
  return query ? `/ranking?${query}` : "/ranking";
}
