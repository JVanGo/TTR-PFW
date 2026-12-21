/**
 * Read-only: how the DTR distribution looked at the start of each round
 * (Teilrunde: 1 August and 1 January), rebuilt from the stored season
 * results in PRODUCTION. Writes nothing to the database.
 *
 * Who counts in a snapshot: every player who played at least one rated game
 * in that round, with their DTR as it stood on the round's first day (youth
 * growth and starting-value floors dated that day included). A player whose
 * first row of the season comes later starts from their season-start DTR.
 *
 * Output: TTR/dtr-distribution-history.json (gitignored).
 *
 * Usage (PowerShell):
 *   npx tsx scripts/dtr-distribution-history.ts
 */

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import { bucketizeDtr } from "../lib/dtr-distribution";
import { KLASSIERUNG_BANDS, klassierungForDtr } from "../lib/klassierung";

config({ path: ".env.prod-seed", quiet: true });
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE || !/\.supabase\.co/.test(SUPABASE_URL)) {
  console.error("Needs the production Supabase URL and service key in .env.prod-seed");
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

interface Row {
  id: string;
  player_id: string;
  match_date: string;
  new_ttr: number;
  ttr_delta: number;
  k_factor: number | null;
  created_at: string;
}

/** Round starts: [season, first day, first day of the next round]. */
const ROUNDS: { label: string; season: string; start: string; end: string }[] = [
  { label: "1 Aug 2025", season: "2025-2026", start: "2025-08-01", end: "2026-01-01" },
  { label: "1 Jan 2026", season: "2025-2026", start: "2026-01-01", end: "2026-08-01" },
  { label: "1 Aug 2026", season: "2026-2027", start: "2026-08-01", end: "2027-01-01" },
];

async function fetchSeason(season: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("matches")
      .select("id, player_id, match_date, new_ttr, ttr_delta, k_factor, created_at")
      .eq("season", season)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  // created_at is the play order (one row per millisecond, see runSeasonSimulation).
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

async function main() {
  const bySeason = new Map<string, Row[]>();
  for (const s of new Set(ROUNDS.map((r) => r.season))) {
    console.log(`Reading season ${s}...`);
    bySeason.set(s, await fetchSeason(s));
  }
  const lastGame = [...bySeason.values()]
    .flat()
    .filter((r) => r.k_factor != null)
    .reduce((m, r) => (r.match_date > m ? r.match_date : m), "");

  const snapshots = ROUNDS.map((round) => {
    const rows = bySeason.get(round.season)!;
    const seasonStart = new Map<string, number>();
    const atStart = new Map<string, number>();
    const played = new Set<string>();
    for (const r of rows) {
      if (!seasonStart.has(r.player_id)) seasonStart.set(r.player_id, r.new_ttr - r.ttr_delta);
      if (r.match_date <= round.start && !(r.k_factor != null && r.match_date === round.start))
        atStart.set(r.player_id, r.new_ttr);
      if (r.k_factor != null && r.match_date >= round.start && r.match_date < round.end)
        played.add(r.player_id);
    }
    const values = [...played]
      .map((id) => atStart.get(id) ?? seasonStart.get(id)!)
      .sort((a, b) => a - b);
    const bands = Object.fromEntries(KLASSIERUNG_BANDS.map((b) => [b, 0]));
    for (const v of values) bands[klassierungForDtr(v)]++;
    return {
      label: round.label,
      date: round.start,
      players: values.length,
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      median: quantile(values, 0.5),
      p10: quantile(values, 0.1),
      p90: quantile(values, 0.9),
      buckets: bucketizeDtr(values),
      bands,
    };
  });

  for (const s of snapshots)
    console.log(
      `${s.label}: ${s.players} players, median ${s.median.toFixed(0)}, mean ${s.mean.toFixed(0)}, ` +
        `10%-90% ${s.p10.toFixed(0)}-${s.p90.toFixed(0)}`,
    );
  const out = join(process.cwd(), "TTR", "dtr-distribution-history.json");
  writeFileSync(
    out,
    JSON.stringify({ generatedAt: new Date().toISOString(), lastGame, snapshots }, null, 1),
  );

  // Flat row files for the chart page: one row per snapshot and 100-point
  // bucket (the same buckets for every snapshot), per DTR band, and per snapshot.
  const meta = [
    {
      label: "dtr-distribution-history.ts",
      value: readFileSync(__filename, "utf8"),
      type: "code",
      lang: "typescript",
    },
    { label: "Input", value: "Supabase matches table, seasons 2025-2026 and 2026-2027" },
    { label: "Last rated game", value: lastGame },
  ];
  const lo = Math.min(...snapshots.map((s) => s.buckets[0].start));
  const hi = Math.max(...snapshots.map((s) => s.buckets[s.buckets.length - 1].start));
  const bucketRows = snapshots.flatMap((s) => {
    const byStart = new Map(s.buckets.map((b) => [b.start, b.count]));
    const rows = [];
    for (let start = lo; start <= hi; start += 100) {
      const count = byStart.get(start) ?? 0;
      rows.push({
        snapshot: s.label,
        date: s.date,
        bucket: start,
        count,
        share: (100 * count) / s.players,
      });
    }
    return rows;
  });
  const bandRows = snapshots.flatMap((s) =>
    KLASSIERUNG_BANDS.map((band) => ({
      snapshot: s.label,
      band,
      count: s.bands[band],
      share: (100 * s.bands[band]) / s.players,
    })),
  );
  const summaryRows = snapshots.map((s) => ({
    snapshot: s.label,
    date: s.date,
    players: s.players,
    median: Math.round(s.median),
    mean: Math.round(s.mean),
    p10: Math.round(s.p10),
    p90: Math.round(s.p90),
  }));
  for (const [name, rows] of [
    ["dtr-dist-buckets.json", bucketRows],
    ["dtr-dist-bands.json", bandRows],
    ["dtr-dist-summary.json", summaryRows],
  ] as const)
    writeFileSync(join(process.cwd(), "TTR", name), JSON.stringify({ rows, meta }));
  console.log(`Last rated game on file: ${lastGame}. Wrote ${out} and the dtr-dist-*.json files.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
