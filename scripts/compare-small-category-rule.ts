/**
 * Read-only comparison of the two small-category rules for club tournaments:
 * the live one (judged by FLTT classes) and the DTR-band alternative
 * (SMALL_CATEGORY_RULE=dtr-band, see lib/import/small-category-dtr.ts).
 * Runs the current season's simulation twice in memory against PRODUCTION
 * data and writes nothing to the database.
 *
 * Output: a summary on screen, plus two CSV files in TTR/ (gitignored):
 *   small-category-compare-placements-<season>.csv every placement both rules judged
 *   small-category-compare-players-<season>.csv every player whose DTR differs
 *
 * Usage (PowerShell):
 *   npx tsx scripts/compare-small-category-rule.ts
 */

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import { computeSeasonSimulation, SEASON_LABEL } from "../lib/import/ttr-simulation-io";
import type { OutputMatchRow, SmallCategoryDtrOutcome } from "../lib/import/ttr-simulation";
import { fetchAllRows } from "../lib/supabase/fetchAll";
import { klassierungForDtr } from "../lib/klassierung";

config({ path: ".env.prod-seed", quiet: true });
process.env.DATA_SOURCE = "r2";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE || !/\.supabase\.co/.test(SUPABASE_URL)) {
  console.error(
    "Needs the production NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.prod-seed",
  );
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const BONUS = { full: { 1: 12, 2: 8, 3: 4 }, reduced: { 1: 8, 2: 4, 3: 2 } } as const;

/** Each player's DTR after their last row of the season. */
function endRatings(rows: OutputMatchRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.playerId, r.newTtr); // rows come in play order
  return out;
}

function csv(rows: (string | number)[][]): string {
  return rows
    .map((r) =>
      r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(","),
    )
    .join("\n");
}

async function main() {
  const quiet = () => {};
  console.log(
    `Season ${SEASON_LABEL}: running the simulation with the current rule (FLTT classes)...`,
  );
  delete process.env.SMALL_CATEGORY_RULE;
  const current = await computeSeasonSimulation(supabase, quiet);
  console.log("Running it again with the DTR-band rule...");
  process.env.SMALL_CATEGORY_RULE = "dtr-band";
  const logLines: string[] = [];
  const dtr = await computeSeasonSimulation(supabase, (m) => logLines.push(m));
  delete process.env.SMALL_CATEGORY_RULE;
  for (const l of logLines)
    if (/DTR BANDS|Small-category rule|youth draw not rebuilt/.test(l)) console.log(l);

  const players = await fetchAllRows<{ id: string; name: string; club: string | null }>(
    supabase,
    "players",
    "id, name, club",
  );
  const byId = new Map(players.map((p) => [p.id, p]));

  // ---- Placements
  const outcomes: SmallCategoryDtrOutcome[] = dtr.summary.smallCategoryDtr ?? [];
  const tally = { bothFull: 0, bothReduced: 0, nowReduced: 0, nowFull: 0 };
  for (const o of outcomes) {
    if (o.flttClassReduced && o.dtrBandReduced) tally.bothReduced++;
    else if (!o.flttClassReduced && !o.dtrBandReduced) tally.bothFull++;
    else if (o.dtrBandReduced) tally.nowReduced++;
    else tally.nowFull++;
  }
  const pointsShift = outcomes.reduce((sum, o) => {
    const before = (o.flttClassReduced ? BONUS.reduced : BONUS.full)[o.place];
    const after = (o.dtrBandReduced ? BONUS.reduced : BONUS.full)[o.place];
    return sum + (after - before);
  }, 0);

  console.log(`\nPlacements judged by both rules: ${outcomes.length}`);
  console.log(`  full under both:            ${tally.bothFull}`);
  console.log(`  reduced under both:         ${tally.bothReduced}`);
  console.log(`  full -> REDUCED with bands: ${tally.nowReduced}`);
  console.log(`  reduced -> FULL with bands: ${tally.nowFull}`);
  console.log(
    `  bonus points handed out, net change: ${pointsShift >= 0 ? "+" : ""}${pointsShift}`,
  );

  const switched = outcomes.filter((o) => o.flttClassReduced !== o.dtrBandReduced);
  const byCategory = new Map<string, { up: number; down: number }>();
  for (const o of switched) {
    const c = byCategory.get(o.category) ?? { up: 0, down: 0 };
    if (o.dtrBandReduced) c.down++;
    else c.up++;
    byCategory.set(o.category, c);
  }
  console.log("\nSwitches by category (now reduced / now full):");
  for (const [cat, c] of [...byCategory].sort(
    (a, b) => b[1].up + b[1].down - (a[1].up + a[1].down),
  ))
    console.log(`  ${cat.padEnd(32)} ${String(c.down).padStart(3)} / ${c.up}`);

  const withoutDtr = outcomes.reduce((s, o) => s + o.entrantsWithoutDtr, 0);
  const entrants = outcomes.reduce((s, o) => s + o.entrants, 0);
  console.log(
    `\nEntrants with no DTR (judged by FLTT class instead): ${withoutDtr} of ${entrants} entrant slots.`,
  );

  // ---- Players
  const before = endRatings(current.matchRows);
  const after = endRatings(dtr.matchRows);
  const diffs: { id: string; before: number; after: number }[] = [];
  for (const [id, a] of after) {
    const b = before.get(id);
    if (b == null) continue;
    if (Math.abs(a - b) > 1e-9) diffs.push({ id, before: b, after: a });
  }
  diffs.sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before));
  const bandChanges = diffs.filter(
    (d) => klassierungForDtr(d.before) !== klassierungForDtr(d.after),
  );
  console.log(`\nPlayers whose DTR differs at season end: ${diffs.length}`);
  console.log(`  of whom their DTR band changes: ${bandChanges.length}`);
  console.log("  biggest differences:");
  for (const d of diffs.slice(0, 15)) {
    const p = byId.get(d.id);
    const delta = d.after - d.before;
    console.log(
      `    ${(p?.name ?? d.id).padEnd(30)} ${d.before.toFixed(1)} -> ${d.after.toFixed(1)} (${delta >= 0 ? "+" : ""}${delta.toFixed(1)})` +
        `${klassierungForDtr(d.before) !== klassierungForDtr(d.after) ? `  ${klassierungForDtr(d.before)} -> ${klassierungForDtr(d.after)}` : ""}`,
    );
  }

  // ---- CSVs
  const outDir = join(process.cwd(), "TTR");
  writeFileSync(
    join(outDir, `small-category-compare-placements-${SEASON_LABEL}.csv`),
    csv([
      [
        "date",
        "tournament",
        "category",
        "player",
        "place",
        "placer DTR band",
        "counted",
        "entrants",
        "entrants without DTR",
        "FLTT-class rule",
        "DTR-band rule",
        "changed",
      ],
      ...outcomes.map((o) => [
        o.isoDate,
        o.competition,
        o.category,
        o.playerNameKey,
        o.place,
        o.placerBand,
        o.count,
        o.entrants,
        o.entrantsWithoutDtr,
        o.flttClassReduced ? "reduced" : "full",
        o.dtrBandReduced ? "reduced" : "full",
        o.flttClassReduced !== o.dtrBandReduced ? "YES" : "",
      ]),
    ]),
  );
  writeFileSync(
    join(outDir, `small-category-compare-players-${SEASON_LABEL}.csv`),
    csv([
      [
        "player",
        "club",
        "DTR now (FLTT-class rule)",
        "DTR with DTR-band rule",
        "difference",
        "band now",
        "band with DTR-band rule",
      ],
      ...diffs.map((d) => {
        const p = byId.get(d.id);
        return [
          p?.name ?? d.id,
          p?.club ?? "",
          d.before.toFixed(2),
          d.after.toFixed(2),
          (d.after - d.before).toFixed(2),
          klassierungForDtr(d.before),
          klassierungForDtr(d.after),
        ];
      }),
    ]),
  );
  console.log(
    `\nWrote TTR/small-category-compare-placements-${SEASON_LABEL}.csv and TTR/small-category-compare-players-${SEASON_LABEL}.csv`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
