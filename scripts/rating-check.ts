/**
 * Rating check after each Teilrunde (rounds end on 1 January and 1 August):
 * rating drift, frequent tournament placers, and the youth growth bonus.
 * See lib/rating-check.ts for what is measured. Read-only against
 * PRODUCTION: writes nothing to the database.
 *
 * By default it checks the latest round that ended at least 14 days ago (so
 * late results are in). The weekly results update runs it and posts each
 * round's report once, as a GitHub note.
 *
 * Output: TTR/rating-checks/<title>.md (gitignored), or with
 * RATING_CHECK_OUT=<folder>: report.md and title.txt in that folder.
 *
 * Usage (PowerShell):
 *   npx tsx scripts/rating-check.ts
 *   npx tsx scripts/rating-check.ts --as-of 2026-12-24   # treat this date as today
 *   npx tsx scripts/rating-check.ts --title-only         # only write title.txt, no database
 */

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import {
  checkRound,
  latestFinishedRound,
  previousRound,
  renderReport,
  reportTitle,
  type CheckRow,
} from "../lib/rating-check";
import { fetchAllRows } from "../lib/supabase/fetchAll";

config({ path: ".env.prod-seed", quiet: true });

const PAGE = 1000;
const PAGES_AT_ONCE = 6;
/** First day with stored DTR results. */
const HISTORY_START = "2025-08-01";

const args = process.argv.slice(2);
const asOf = args.includes("--as-of")
  ? args[args.indexOf("--as-of") + 1]
  : new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf ?? "") || Number.isNaN(Date.parse(asOf))) {
  console.error("--as-of needs a date like 2026-12-24");
  process.exit(1);
}

async function main() {
  const round = latestFinishedRound(asOf);
  const title = reportTitle(round);
  const outDir = process.env.RATING_CHECK_OUT ?? join(process.cwd(), "TTR", "rating-checks");
  mkdirSync(outDir, { recursive: true });
  if (process.env.RATING_CHECK_OUT) writeFileSync(join(outDir, "title.txt"), title);
  if (args.includes("--title-only")) return console.log(title);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !/\.supabase\.co/.test(url))
    throw new Error("Needs the production Supabase URL and service key in .env.prod-seed");
  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const before = previousRound(round);
  // 12 months before the previous round's end, for its placement counts.
  const from = `${Number(before.end.slice(0, 4)) - 1}${before.end.slice(4)}`;

  console.log(`${title}: reading results from ${from} to ${round.end}...`);
  const { count, error: countError } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .gte("match_date", from)
    .lte("match_date", round.end);
  if (countError) throw new Error(countError.message);
  const pageCount = Math.ceil((count ?? 0) / PAGE);
  const rows: CheckRow[] = [];
  for (let first = 0; first < pageCount; first += PAGES_AT_ONCE) {
    const pages = await Promise.all(
      Array.from({ length: Math.min(PAGES_AT_ONCE, pageCount - first) }, async (_, i) => {
        const start = (first + i) * PAGE;
        const { data, error } = await supabase
          .from("matches")
          .select(
            "player_id, opponent_player_id, match_date, competition, result, ttr_delta, k_factor, k_is_newcomer_bonus",
          )
          .gte("match_date", from)
          .lte("match_date", round.end)
          .order("id")
          .range(start, start + PAGE - 1);
        if (error) throw new Error(error.message);
        return data as CheckRow[];
      }),
    );
    rows.push(...pages.flat());
  }
  if (rows.length !== count)
    throw new Error(`Read ${rows.length} of ${count} results — they changed meanwhile, run again.`);

  const players = await fetchAllRows<{ id: string; age_category: string | null }>(
    supabase,
    "players",
    "id, age_category",
  );
  const categories = new Map(players.map((p) => [p.id, p.age_category]));

  const check = checkRound(rows, categories, round);
  if (check.activePlayers === 0) throw new Error(`No rated games found for ${round.label}.`);
  const previous = before.start >= HISTORY_START ? checkRound(rows, categories, before) : null;
  const report = renderReport(check, previous);

  const file = process.env.RATING_CHECK_OUT
    ? join(outDir, "report.md")
    : join(outDir, `rating-check-${round.start}.md`);
  writeFileSync(file, report);
  console.log(`\n${report}\nWrote ${file}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
