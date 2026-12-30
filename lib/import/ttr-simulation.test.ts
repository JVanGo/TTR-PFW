import { describe, expect, it } from "vitest";
import {
  compareCompetitionPlayOrder,
  inactivityDeductionAppliedAsOf,
  isReturningAfterBreak,
  isYouthCompetition,
  ersteinstufungFor,
  isRealMatchRow,
  ratingDelta,
  simulateSeason,
  winProbability,
  type RawSeasonMatch,
  type RawSeasonPlacement,
  type SimPlayer,
} from "./ttr-simulation";

function player(overrides: Partial<SimPlayer> & { id: string; name: string }): SimPlayer {
  return {
    nameKey: overrides.name.toLowerCase(),
    startingTtr: 1000,
    ageCategory: null,
    careerMatchesBeforeSeason: 100,
    lastMatchIsoDateBeforeSeason: "2025-01-01",
    // Defaults to "already fully deducted" so tests that don't exercise
    // Inaktivitätsabzug stay inert even against IRRELEVANT_GROWTH_PERIODS's
    // deliberately-far-future catch-up checkpoint (2099) — override to 0 in
    // tests that actually exercise the deduction.
    inactivityDeductionAlreadyApplied: 120,
    ...overrides,
  };
}

function match(
  overrides: Partial<RawSeasonMatch> & { playerNameKey: string; opponentNameKey: string },
): RawSeasonMatch {
  return {
    sortKey: "1",
    isoDate: "2025-09-01",
    competition: "Championnat",
    opponentName: overrides.opponentNameKey,
    score: "3-0",
    won: true,
    isForfeit: false,
    ...overrides,
  };
}

const SEASON_START = "2025-07-01";
const YOUTH_GROWTH_DATE = "2026-01-01";
// Deliberately far outside every test's match dates — for tests that don't
// exercise the youth growth bonus at all, just need a well-formed period.
const IRRELEVANT_GROWTH_PERIODS = [{ start: "2099-01-01", end: "2099-01-02" }];
// Mirrors production's two Teilrunde windows (see YOUTH_GROWTH_PERIODS in
// ttr-simulation-io.ts): Aug 1 - Jan 1, then Jan 1 - Aug 1.
const STANDARD_GROWTH_PERIODS = [
  { start: "2025-08-01", end: "2026-01-01" },
  { start: "2026-01-01", end: "2026-08-01" },
];

describe("winProbability / ratingDelta against the PDF's worked table (K=16)", () => {
  // DëschTennisRating.pdf, page 3: TTR-diff -> (win%, delta on win, delta on loss)
  const cases: [diff: number, winPct: number, winDelta: number, lossDelta: number][] = [
    [0, 50, 8, -8],
    [21, 58, 7, -9],
    [50, 68, 5, -11],
    [100, 82, 3, -13],
    [150, 91, 1, -15],
    [224, 97, 0, -16],
  ];

  it.each(cases)(
    "diff=%i -> %i%% win, +%i on win, %i on loss",
    (diff, winPct, winDelta, lossDelta) => {
      const pa = winProbability(1100, 1100 - diff);
      expect(Math.round(pa * 100)).toBe(winPct);
      expect(Math.round(ratingDelta(1, pa, 16))).toBe(winDelta);
      expect(Math.round(ratingDelta(0, pa, 16))).toBe(lossDelta);
    },
  );
});

describe("ersteinstufungFor", () => {
  it("gives every category its own starting value, per DëschTennisRating.pdf plus the site's own Junior step", () => {
    expect(ersteinstufungFor("Poussin")).toBe(850);
    expect(ersteinstufungFor("Benjamin")).toBe(850);
    expect(ersteinstufungFor("Minime")).toBe(900);
    expect(ersteinstufungFor("Cadet")).toBe(900);
    expect(ersteinstufungFor("Junior")).toBe(950);
    expect(ersteinstufungFor("Espoirs")).toBe(1025);
    expect(ersteinstufungFor(null)).toBe(1025);
  });
});

describe("isRealMatchRow", () => {
  it("is true for a genuine head-to-head competition", () => {
    expect(isRealMatchRow("CH SEN N2-D5 (R1)")).toBe(true);
  });

  it("is false for every synthetic adjustment row the simulation also writes to matches", () => {
    expect(isRealMatchRow("TOU Biissen")).toBe(false);
    expect(isRealMatchRow("TOU")).toBe(false);
    expect(isRealMatchRow("Ersteinstufung-Mindestwert")).toBe(false);
    expect(isRealMatchRow("Nachwuchs-Spielstärkezuwachs")).toBe(false);
    expect(isRealMatchRow("Inaktivitätsabzug")).toBe(false);
  });
});

describe("inactivityDeductionAppliedAsOf", () => {
  it("does not fire when fewer than 24 complete months have elapsed", () => {
    // last match 31 Aug 2022 → 24 full months = 31 Aug 2024; 1 Aug 2024 is only 23 months
    expect(inactivityDeductionAppliedAsOf("2022-08-31", "2024-08-01")).toBe(0);
  });

  it("fires at exactly 24 complete months", () => {
    expect(inactivityDeductionAppliedAsOf("2022-08-31", "2024-08-31")).toBe(80);
  });

  it("fires one day after the 24-month anniversary", () => {
    expect(inactivityDeductionAppliedAsOf("2022-08-31", "2024-09-01")).toBe(80);
  });

  it("escalates to stage 2 at 30 complete months", () => {
    expect(inactivityDeductionAppliedAsOf("2022-01-15", "2024-07-15")).toBe(100);
  });

  it("escalates to stage 3 at 36 complete months", () => {
    expect(inactivityDeductionAppliedAsOf("2022-01-15", "2025-01-15")).toBe(120);
  });
});

describe("isReturningAfterBreak", () => {
  it("is false when fewer than 12 complete months have elapsed", () => {
    expect(isReturningAfterBreak("2023-06-30", "2024-06-01")).toBe(false);
  });

  it("is true at exactly 12 complete months", () => {
    expect(isReturningAfterBreak("2023-06-30", "2024-06-30")).toBe(true);
  });

  it("is false for null (player never played)", () => {
    expect(isReturningAfterBreak(null, "2024-01-01")).toBe(false);
  });
});

describe("simulateSeason", () => {
  it("applies a single graded match symmetrically to both tracked players", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "alice", opponentNameKey: "bob", won: true })];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.matchesGraded).toBe(2);
    const alice = matchRows.find((r) => r.playerId === "a")!;
    const bob = matchRows.find((r) => r.playerId === "b")!;
    expect(alice.result).toBe("W");
    expect(bob.result).toBe("L");
    expect(alice.ttrDelta).toBe(8);
    expect(bob.ttrDelta).toBe(-8);
    expect(alice.newTtr).toBe(1108);
    expect(bob.newTtr).toBe(1092);
  });

  it("dedupes a real match that appears twice (once per Mongo perspective)", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [
      match({ sortKey: "1", playerNameKey: "alice", opponentNameKey: "bob", won: true }),
      match({ sortKey: "2", playerNameKey: "bob", opponentNameKey: "alice", won: false }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.matchesGraded).toBe(2); // one real match, one row per side
    expect(matchRows).toHaveLength(2);
  });

  it("doesn't double-count a match when a name-collision opponent resolves on one side but not the other", () => {
    // Two different real players share the name "Alice" (identityKey =
    // nameKey|club). Resolving Bob from Alice(clubx)'s own row is
    // unambiguous (his name is unique), but resolving "Alice" from Bob's own
    // row failed upstream (ambiguous name, no club match) and fell back to
    // the bare, unqualified nameKey.
    const players = [
      player({ id: "a", name: "Alice", nameKey: "alice|clubx", startingTtr: 1100 }),
      player({ id: "a2", name: "Alice", nameKey: "alice|cluby", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", nameKey: "bob|clubb", startingTtr: 1100 }),
    ];
    const matches = [
      match({ sortKey: "1", playerNameKey: "bob|clubb", opponentNameKey: "alice", won: false }),
      match({
        sortKey: "2",
        playerNameKey: "alice|clubx",
        opponentNameKey: "bob|clubb",
        won: true,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map([["alice", 1050]]),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.matchesGraded).toBe(2); // one real match, one row per side
    expect(matchRows).toHaveLength(2);
    const bobRows = matchRows.filter((r) => r.playerId === "b");
    expect(bobRows).toHaveLength(1);
    // The surviving row came from the successfully-tracked pair (a real
    // opponent), not the untracked/static-fallback placeholder.
    expect(bobRows[0].opponentPlayerId).toBe("a");
  });

  it("keeps a player's rating stable across a matchday: same-day matches don't see each other's movement", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
      player({ id: "c", name: "Carol", startingTtr: 1100 }),
    ];
    // Alice beats both Bob and Carol on the same day.
    const matches = [
      match({ sortKey: "1", playerNameKey: "alice", opponentNameKey: "bob", won: true }),
      match({ sortKey: "2", playerNameKey: "alice", opponentNameKey: "carol", won: true }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const aliceRows = matchRows.filter((r) => r.playerId === "a");
    expect(aliceRows).toHaveLength(2);
    // Both wins are against a same-strength opponent starting the day at 1100
    // -> both individual deltas are +8, not a smaller second delta reflecting
    // an already-higher Alice.
    expect(aliceRows[0].ttrDelta).toBe(8);
    expect(aliceRows[1].ttrDelta).toBe(8);
    // The day settles once: both rows show the same final total (1100+8+8=1116).
    expect(aliceRows[0].newTtr).toBe(1116);
    expect(aliceRows[1].newTtr).toBe(1116);
  });

  it("settles after each competition: a youth competition counts first, the senior match uses its result", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
      player({ id: "c", name: "Carol", startingTtr: 1100 }),
    ];
    // Listed senior-first on purpose: the youth game must still go first.
    const matches = [
      match({
        sortKey: "1",
        competition: "CH SEN N2-D5 (R1)",
        playerNameKey: "alice",
        opponentNameKey: "carol",
      }),
      match({
        sortKey: "2",
        competition: "CH CAD (R1)",
        playerNameKey: "alice",
        opponentNameKey: "bob",
      }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const aliceRows = matchRows.filter((r) => r.playerId === "a");
    expect(aliceRows.map((r) => r.competition)).toEqual(["CH CAD (R1)", "CH SEN N2-D5 (R1)"]);
    expect(aliceRows[0].newTtr).toBe(1108);
    // Alice starts the senior match on 1108, not her start-of-day 1100.
    // ttrDelta is now an exact float; round before comparing to the expected integer.
    const seniorDelta = Math.round(ratingDelta(1, winProbability(1108, 1100), 16));
    expect(Math.round(aliceRows[1].ttrDelta)).toBe(seniorDelta);
    expect(aliceRows[1].newTtr).toBe(1108 + seniorDelta);
    // Carol sees Alice's rating after the youth game.
    expect(matchRows.find((r) => r.playerId === "c")!.opponentTtr).toBe(1108);
  });

  it("orders competitions within a day: youth first, then alphabetically", () => {
    const sorted = [
      "TOU Ell",
      "CH SEN D6",
      "Crit MIN : Elim 2",
      "Ch Rég : C3-D1",
      "Crit MIN : Elim 1",
      "CH CAD",
    ].sort(compareCompetitionPlayOrder);
    expect(sorted).toEqual([
      "CH CAD",
      "Crit MIN : Elim 1",
      "Crit MIN : Elim 2",
      "CH SEN D6",
      "Ch Rég : C3-D1",
      "TOU Ell",
    ]);
    expect(isYouthCompetition("CH JEU/MIN")).toBe(true);
    expect(isYouthCompetition("M•suppl")).toBe(true);
    expect(isYouthCompetition("Ch Nat : Mess A")).toBe(false);
    expect(isYouthCompetition("COU MERSCH")).toBe(false);
  });

  it("uses a same-day opponent's start-of-day rating, not their already-updated rating from an earlier match that day", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
      player({ id: "d", name: "Dave", startingTtr: 1100 }),
    ];
    // Bob beats Dave first, then loses to Alice, all on the same day.
    const matches = [
      match({ sortKey: "1", playerNameKey: "bob", opponentNameKey: "dave", won: true }),
      match({ sortKey: "2", playerNameKey: "alice", opponentNameKey: "bob", won: true }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const aliceRow = matchRows.find((r) => r.playerId === "a")!;
    // If Bob's post-Dave rating (1108) leaked in, Alice's win would be worth
    // slightly more than +8. It must still read Bob's start-of-day 1100.
    expect(aliceRow.opponentTtr).toBe(1100);
    expect(aliceRow.ttrDelta).toBe(8);
  });

  it("processes matches in chronological order so later results see earlier updates", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1100 }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
      player({ id: "c", name: "Carol", startingTtr: 1100 }),
    ];
    const matches = [
      match({
        sortKey: "2",
        isoDate: "2025-09-05",
        playerNameKey: "alice",
        opponentNameKey: "carol",
        won: true,
      }),
      match({
        sortKey: "1",
        isoDate: "2025-09-01",
        playerNameKey: "alice",
        opponentNameKey: "bob",
        won: true,
      }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const aliceRows = matchRows
      .filter((r) => r.playerId === "a")
      .sort((x, y) => x.matchDate.localeCompare(y.matchDate));
    expect(aliceRows[0].matchDate).toBe("2025-09-01");
    expect(aliceRows[0].opponentTtr).toBe(1100);
    expect(aliceRows[0].newTtr).toBe(1108);
    // The second match must start from her post-first-match rating (1108), not her original 1100.
    // ttrDelta is now an exact float; round the derived entering-rating before comparing.
    expect(aliceRows[1].matchDate).toBe("2025-09-05");
    const aliceTtrEnteringSecondMatch = aliceRows[1].newTtr - aliceRows[1].ttrDelta;
    expect(Math.round(aliceTtrEnteringSecondMatch)).toBe(1108);
  });

  it("gives a u15 player K=24 (base 16 + the u15 bracket's own +8, not stacked with u21's +4)", () => {
    const players = [
      player({
        id: "a",
        name: "Cadet Player",
        startingTtr: 1100,
        ageCategory: "Cadet",
        careerMatchesBeforeSeason: 100, // experienced -> no newcomer bonus
        lastMatchIsoDateBeforeSeason: "2025-06-01", // recent -> no inactivity bonus
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "cadet player", opponentNameKey: "bob", won: true })];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const cadet = matchRows.find((r) => r.playerId === "a")!;
    // Equal ratings -> win probability 0.5 -> delta = 0.5 * K. K=16+8=24 -> delta=12.
    expect(cadet.ttrDelta).toBe(12);
    expect(cadet.kFactor).toBe(24);
    expect(cadet.kAgeBonus).toBe(8);
    expect(cadet.kIsNewcomerBonus).toBe(false);
    expect(cadet.kIsReturningBonus).toBe(false);
  });

  it("gives a u21-only player (Junior/Espoirs) K=20, distinct from the u15 bracket's K=24", () => {
    const players = [
      player({
        id: "a",
        name: "Junior Player",
        startingTtr: 1100,
        ageCategory: "Junior",
        careerMatchesBeforeSeason: 100,
        lastMatchIsoDateBeforeSeason: "2025-06-01",
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "junior player", opponentNameKey: "bob", won: true })];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const junior = matchRows.find((r) => r.playerId === "a")!;
    // K=16+4=20 -> delta=10.
    expect(junior.ttrDelta).toBe(10);
    expect(junior.kFactor).toBe(20);
    expect(junior.kAgeBonus).toBe(4);
    expect(junior.kIsNewcomerBonus).toBe(false);
    expect(junior.kIsReturningBonus).toBe(false);
  });

  it("stacks the newcomer and inactivity bonuses on top of the u15 bracket (K=32)", () => {
    const players = [
      player({
        id: "a",
        name: "Cadet Player",
        startingTtr: 1100,
        ageCategory: "Cadet",
        careerMatchesBeforeSeason: 5, // < 30 -> newcomer bonus
        lastMatchIsoDateBeforeSeason: "2023-01-01", // well over 12 months -> inactivity bonus
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "cadet player", opponentNameKey: "bob", won: true })];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const cadet = matchRows.find((r) => r.playerId === "a")!;
    // K=16+8+4+4=32 -> delta=16.
    expect(cadet.ttrDelta).toBe(16);
    expect(cadet.kFactor).toBe(32);
    expect(cadet.kAgeBonus).toBe(8);
    expect(cadet.kIsNewcomerBonus).toBe(true);
    expect(cadet.kIsReturningBonus).toBe(true);
  });

  it("gives a brand-new adult player K=20 (base + newcomer only, not inactivity too)", () => {
    const players = [
      player({
        id: "a",
        name: "New Adult",
        startingTtr: 1100,
        careerMatchesBeforeSeason: 0, // never played -> newcomer bonus
        lastMatchIsoDateBeforeSeason: null, // never played -> not "inactive", just new
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "new adult", opponentNameKey: "bob", won: true })];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const row = matchRows.find((r) => r.playerId === "a")!;
    // K=16+4=20 (not 24) -> delta=10.
    expect(row.ttrDelta).toBe(10);
    expect(row.kFactor).toBe(20);
    expect(row.kAgeBonus).toBe(0);
    expect(row.kIsNewcomerBonus).toBe(true);
    expect(row.kIsReturningBonus).toBe(false);
  });

  it("still gives the inactivity bonus to an experienced player with a real, stale last match", () => {
    const players = [
      player({
        id: "a",
        name: "Rusty Veteran",
        startingTtr: 1100,
        careerMatchesBeforeSeason: 100, // experienced -> no newcomer bonus
        lastMatchIsoDateBeforeSeason: "2023-01-01", // real date, well over 12 months -> inactivity bonus
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [match({ playerNameKey: "rusty veteran", opponentNameKey: "bob", won: true })];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const row = matchRows.find((r) => r.playerId === "a")!;
    // K=16+4=20 -> delta=10.
    expect(row.ttrDelta).toBe(10);
    expect(row.kFactor).toBe(20);
    expect(row.kAgeBonus).toBe(0);
    expect(row.kIsNewcomerBonus).toBe(false);
    expect(row.kIsReturningBonus).toBe(true);
  });

  it("gives the returning bonus when the 12-month break is only reached mid-season", () => {
    const players = [
      player({
        id: "a",
        name: "Late Returner",
        startingTtr: 1100,
        careerMatchesBeforeSeason: 100,
        // 9 months before SEASON_START (no bonus then), 14 months before the match.
        lastMatchIsoDateBeforeSeason: "2024-10-01",
      }),
      player({ id: "b", name: "Bob", startingTtr: 1100 }),
    ];
    const matches = [
      match({
        playerNameKey: "late returner",
        opponentNameKey: "bob",
        isoDate: "2025-12-01",
        won: true,
      }),
    ];
    const { matchRows, playerLastMatchDates } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const row = matchRows.find((r) => r.playerId === "a")!;
    expect(row.kFactor).toBe(20);
    expect(row.kIsReturningBonus).toBe(true);
    // Bob played recently, so his K is unchanged.
    expect(matchRows.find((r) => r.playerId === "b")!.kIsReturningBonus).toBe(false);
    // One of the 15 bonus games used up.
    expect(playerLastMatchDates.find((s) => s.playerId === "a")!.returningGamesLeft).toBe(14);
  });

  it("excludes TOU tournament games from per-game scoring and lists a placement without any points", () => {
    const players = [player({ id: "a", name: "Alice", startingTtr: 1000 })];
    const matches: RawSeasonMatch[] = [
      match({
        playerNameKey: "alice",
        opponentNameKey: "unknown-opponent",
        opponentName: "TOU Opponent",
        competition: "TOU Rued",
        won: true,
      }),
    ];
    const placements: RawSeasonPlacement[] = [
      {
        sortKey: "p1",
        isoDate: "2025-11-16",
        competition: "TOU Rued",
        playerNameKey: "alice",
        place: 3,
      },
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements,
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.tournamentGamesExcluded).toBe(1);
    expect(summary.matchesGraded).toBe(0);
    expect(matchRows).toHaveLength(1);
    expect(matchRows[0].ttrDelta).toBe(0);
    expect(matchRows[0].newTtr).toBe(1000);
  });

  it("gives no points for any place, still counts as activity, and drops the small-category label", () => {
    const players = [player({ id: "a", name: "Alice", startingTtr: 1000 })];
    const placements: RawSeasonPlacement[] = [1, 2, 3].map((place) => ({
      sortKey: `p${place}`,
      isoDate: `2025-11-1${place}`,
      competition: "TOU Rued",
      playerNameKey: "alice",
      place: place as 1 | 2 | 3,
      reduced: true,
    }));
    const { matchRows, playerLastMatchDates } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches: [],
      placements,
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(matchRows.map((r) => r.ttrDelta)).toEqual([0, 0, 0]);
    expect(matchRows.at(-1)!.newTtr).toBe(1000);
    expect(matchRows[0].opponentName).toBe("Tournament — 1st place");
    expect(playerLastMatchDates[0].lastMatchIsoDate).toBe("2025-11-13");
  });

  it("excludes the ladies and girls days (L&G-Day) entirely", () => {
    const { matchRows, summary } = simulateSeason({
      players: [
        player({ id: "a", name: "Alice", startingTtr: 1000 }),
        player({ id: "b", name: "Bob", startingTtr: 1000 }),
      ],
      staticTtrByNameKey: new Map(),
      matches: [
        match({
          playerNameKey: "alice",
          opponentNameKey: "bob",
          opponentName: "Bob",
          competition: "L&G-Day",
          won: false,
        }),
      ],
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.nonRatedGamesExcluded).toBe(1);
    expect(matchRows).toHaveLength(0);
  });

  it("excludes COU FELTEN matches entirely, with no placement bonus substitute", () => {
    const players = [
      player({ id: "a", name: "Alice", startingTtr: 1000 }),
      player({ id: "b", name: "Bob", startingTtr: 1000 }),
    ];
    const matches: RawSeasonMatch[] = [
      match({
        playerNameKey: "alice",
        opponentNameKey: "bob",
        competition: "COU FELTEN (Q)",
        won: true,
      }),
      match({
        sortKey: "2",
        playerNameKey: "alice",
        opponentNameKey: "bob",
        competition: "COU FELTEN (TF)",
        won: true,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(summary.nonRatedGamesExcluded).toBe(2);
    expect(summary.matchesGraded).toBe(0);
    expect(matchRows).toHaveLength(0);
  });

  it("falls back to a static rating for an untracked opponent, and drops the match if none is available", () => {
    const players = [player({ id: "a", name: "Alice", startingTtr: 1100 })];
    const matches = [
      match({
        playerNameKey: "alice",
        opponentNameKey: "stranger",
        opponentName: "Stranger",
        won: true,
      }),
    ];

    const withFallback = simulateSeason({
      players,
      staticTtrByNameKey: new Map([["stranger", 1000]]),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });
    expect(withFallback.summary.matchesGraded).toBe(1);
    expect(withFallback.matchRows).toHaveLength(1);

    const withoutFallback = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });
    expect(withoutFallback.summary.droppedNoOpponentRating).toBe(1);
    expect(withoutFallback.matchRows).toHaveLength(0);
  });

  it("applies the U17 youth growth bonus once at the season's Jan 1, only to eligible categories", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 1000, ageCategory: "Cadet" }),
      player({ id: "b", name: "Espoirs Player", startingTtr: 1000, ageCategory: "Espoirs" }),
      player({ id: "c", name: "Adult Player", startingTtr: 1000, ageCategory: null }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    // One match before the boundary, one after, both against a fixed-strength filler
    // so we can read the pre/post-growth TTR directly off the match rows.
    const matches = [
      match({
        sortKey: "1",
        isoDate: "2025-09-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "2",
        isoDate: "2025-09-01",
        playerNameKey: "espoirs player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "3",
        isoDate: "2025-09-01",
        playerNameKey: "adult player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "4",
        isoDate: "2026-02-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "5",
        isoDate: "2026-02-01",
        playerNameKey: "espoirs player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "6",
        isoDate: "2026-02-01",
        playerNameKey: "adult player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      // The one period under test: [season start, Jan 1) — the 2025-09-01
      // match falls inside it, so the bonus lands on Jan 1.
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    const rowsFor = (id: string) =>
      matchRows
        .filter((r) => r.playerId === id)
        .sort((x, y) => x.matchDate.localeCompare(y.matchDate));
    const growthRowFor = (id: string) =>
      matchRows.find((r) => r.playerId === id && r.competition === "Nachwuchs-Spielstärkezuwachs");

    const cadetGrowth = growthRowFor("a");
    expect(cadetGrowth).toBeDefined();
    expect(cadetGrowth!.matchDate).toBe("2026-01-01");
    expect(cadetGrowth!.ttrDelta).toBe(12);
    expect(cadetGrowth!.result).toBe("W");
    const cadetMatches = rowsFor("a").filter(
      (r) => r.competition !== "Nachwuchs-Spielstärkezuwachs",
    );
    // The second match's starting point reflects the growth bonus already applied.
    // ttrDelta is now an exact float; round the derived entering-rating before comparing.
    expect(Math.round(cadetMatches[1].newTtr - cadetMatches[1].ttrDelta)).toBe(
      cadetMatches[0].newTtr + 12,
    );

    expect(growthRowFor("b")).toBeUndefined(); // Espoirs: no growth bonus
    expect(growthRowFor("c")).toBeUndefined(); // adult: no growth bonus
  });

  it("applies the youth growth bonus at both Teilrunde ends when the player played within each specific window", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 1000, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    // One match in each Teilrunde window: Aug 1 - Jan 1, then Jan 1 - Aug 1.
    const matches = [
      match({
        sortKey: "1",
        isoDate: "2025-09-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
      match({
        sortKey: "2",
        isoDate: "2026-02-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: STANDARD_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const growthRows = matchRows.filter(
      (r) => r.playerId === "a" && r.competition === "Nachwuchs-Spielstärkezuwachs",
    );
    // Bonuses land on each period's END date (Jan 1, then Aug 1) — not Aug 1
    // and Jan 1, which would be the period *start* dates.
    expect(growthRows.map((r) => r.matchDate).sort()).toEqual(["2026-01-01", "2026-08-01"]);
    expect(summary.youthGrowthBonusesApplied).toBe(2);
  });

  it("only credits the Teilrunde a youth player actually played in, not both", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 1000, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    // Cadet Player's only match falls in the second window (Jan 1 - Aug 1) —
    // they were inactive during the first (Aug 1 - Jan 1) and shouldn't be
    // credited for it just because they played *somewhere* this season.
    const matches = [
      match({
        isoDate: "2026-02-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: STANDARD_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const growthRows = matchRows.filter(
      (r) => r.playerId === "a" && r.competition === "Nachwuchs-Spielstärkezuwachs",
    );
    expect(growthRows.map((r) => r.matchDate)).toEqual(["2026-08-01"]);
    expect(summary.youthGrowthBonusesApplied).toBe(1);
  });

  it("does not apply the youth growth bonus to an age-eligible player who never played this season", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 1000, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
      player({ id: "e", name: "Other", startingTtr: 1000 }),
    ];
    // Cadet Player never appears in any match; someone else's match still
    // pushes the timeline past both growth boundaries.
    const matches = [
      match({
        isoDate: "2026-08-01",
        playerNameKey: "filler",
        opponentNameKey: "other",
        won: true,
      }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: STANDARD_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    expect(matchRows.some((r) => r.playerId === "a")).toBe(false);
  });

  it("does not hand out a Teilrunde boundary's adjustments before that boundary has arrived", () => {
    const players = [
      // Below Cadet's own 900 Ersteinstufung, so the floor would be due too
      // if the boundary counted.
      player({ id: "a", name: "Cadet Player", startingTtr: 850, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    const matches = [
      match({
        isoDate: "2025-09-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: STANDARD_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
      // Mid-first-Teilrunde: Jan 1 hasn't happened yet.
      asOfIsoDate: "2025-12-15",
    });

    expect(matchRows.filter((r) => !isRealMatchRow(r.competition))).toEqual([]);
    expect(summary.youthGrowthBonusesApplied).toBe(0);
    expect(summary.ersteinstufungFloorsApplied).toBe(0);
  });

  it("hands out a Teilrunde boundary's adjustments on the day it arrives, and still withholds the next one", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 850, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    const matches = [
      match({
        isoDate: "2025-09-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: STANDARD_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
      asOfIsoDate: "2026-01-01",
    });

    const adjustments = matchRows
      .filter((r) => r.playerId === "a" && !isRealMatchRow(r.competition))
      .map((r) => [r.matchDate, r.competition]);
    // Only the Jan 1 boundary — the second Teilrunde's Aug 1 close is still
    // ahead, so it contributes nothing yet.
    expect(adjustments).toEqual([
      ["2026-01-01", "Ersteinstufung-Mindestwert"],
      ["2026-01-01", "Nachwuchs-Spielstärkezuwachs"],
    ]);
    expect(summary.youthGrowthBonusesApplied).toBe(1);
  });

  it("floors a youth player's DTR back up to their Ersteinstufung at the Teilrunde boundary, before the growth bonus stacks on top", () => {
    const players = [
      // Below Cadet's own 900 Ersteinstufung — a loss can only push this
      // further down, never back above 900, so the floor is guaranteed due.
      player({ id: "a", name: "Cadet Player", startingTtr: 850, ageCategory: "Cadet" }),
      player({ id: "d", name: "Filler", startingTtr: 1000 }),
    ];
    // Played within the growth-bonus window too, so both the floor-reset and
    // the growth bonus are due on the same date (2026-01-01) — this is the
    // ordering the test cares about.
    const matches = [
      match({
        isoDate: "2025-09-01",
        playerNameKey: "cadet player",
        opponentNameKey: "filler",
        won: false,
      }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    const floorRow = matchRows.find(
      (r) => r.playerId === "a" && r.competition === "Ersteinstufung-Mindestwert",
    );
    const growthRow = matchRows.find(
      (r) => r.playerId === "a" && r.competition === "Nachwuchs-Spielstärkezuwachs",
    );
    expect(floorRow).toBeDefined();
    expect(floorRow!.matchDate).toBe("2026-01-01");
    expect(floorRow!.newTtr).toBe(900);
    expect(floorRow!.ttrDelta).toBeGreaterThan(0);
    expect(floorRow!.result).toBe("W");
    expect(summary.ersteinstufungFloorsApplied).toBe(1);

    // The growth bonus's own +12 is computed on top of the floored value
    // (900), not the pre-floor one — proves the floor ran first.
    expect(growthRow).toBeDefined();
    expect(growthRow!.ttrDelta).toBe(12);
    expect(growthRow!.newTtr).toBe(912);
    expect(matchRows.indexOf(floorRow!)).toBeLessThan(matchRows.indexOf(growthRow!));
  });

  it("does not floor a youth player already at or above their Ersteinstufung", () => {
    const players = [
      player({ id: "a", name: "Cadet Player", startingTtr: 950, ageCategory: "Cadet" }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches: [],
      placements: [],
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    expect(matchRows.some((r) => r.competition === "Ersteinstufung-Mindestwert")).toBe(false);
    expect(summary.ersteinstufungFloorsApplied).toBe(0);
  });

  it("never floors Espoirs or adult players — their Ersteinstufung already equals the adult default", () => {
    const players = [
      player({ id: "b", name: "Espoirs Player", startingTtr: 900, ageCategory: "Espoirs" }),
      player({ id: "c", name: "Adult Player", startingTtr: 900, ageCategory: null }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches: [],
      placements: [],
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    expect(matchRows.some((r) => r.competition === "Ersteinstufung-Mindestwert")).toBe(false);
    expect(summary.ersteinstufungFloorsApplied).toBe(0);
  });

  it("floors a Junior player's DTR back up to their own 950 Ersteinstufung, like the younger categories", () => {
    const players = [
      player({ id: "a", name: "Junior Player", startingTtr: 900, ageCategory: "Junior" }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches: [],
      placements: [],
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    const floorRow = matchRows.find((r) => r.competition === "Ersteinstufung-Mindestwert");
    expect(floorRow).toBeDefined();
    expect(floorRow!.newTtr).toBe(950);
    expect(summary.ersteinstufungFloorsApplied).toBe(1);
  });

  it("does not floor a Junior player already at or above 950", () => {
    const players = [
      player({ id: "a", name: "Junior Player", startingTtr: 950, ageCategory: "Junior" }),
    ];
    const { matchRows, summary } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches: [],
      placements: [],
      youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
      seasonStartIsoDate: SEASON_START,
    });

    expect(matchRows.some((r) => r.competition === "Ersteinstufung-Mindestwert")).toBe(false);
    expect(summary.ersteinstufungFloorsApplied).toBe(0);
  });

  it("uses the Ersteinstufung default when a player has no existing rating", () => {
    const players = [
      player({
        id: "a",
        name: "Brand New Cadet",
        startingTtr: null,
        ageCategory: "Cadet",
        careerMatchesBeforeSeason: 0,
        lastMatchIsoDateBeforeSeason: null,
      }),
      player({ id: "b", name: "Bob", startingTtr: 900 }),
    ];
    const matches = [
      match({ playerNameKey: "brand new cadet", opponentNameKey: "bob", won: false }),
    ];
    const { matchRows } = simulateSeason({
      players,
      staticTtrByNameKey: new Map(),
      matches,
      placements: [],
      youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
      seasonStartIsoDate: SEASON_START,
    });

    const row = matchRows.find((r) => r.playerId === "a")!;
    // Cadet Ersteinstufung is 900, same as Bob -> 50% win prob.
    expect(row.opponentTtr).toBe(900);
  });

  describe("Inaktivitätsabzug", () => {
    it("applies -80 exactly at the 24-month checkpoint, not one checkpoint earlier", () => {
      const players = [
        player({
          id: "a",
          name: "Idle Adult",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: SEASON_START,
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows, summary } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        // 23 months, then 24 months after lastMatchIsoDateBeforeSeason.
        youthGrowthPeriods: [
          { start: SEASON_START, end: "2027-06-01" },
          { start: "2027-06-01", end: "2027-07-01" },
        ],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows.filter((r) => r.competition === "Inaktivitätsabzug");
      expect(deductionRows).toHaveLength(1);
      const row = deductionRows[0];
      expect(row.matchDate).toBe("2027-07-01");
      expect(row.ttrDelta).toBe(-80);
      expect(row.newTtr).toBe(920);
      expect(row.result).toBe("L");
      expect(row.opponentName).toBe("Inactivity deduction");
      expect(row.opponentPlayerId).toBeNull();
      expect(row.kFactor).toBeNull();
      expect(row.kAgeBonus).toBeNull();
      expect(row.kIsNewcomerBonus).toBeNull();
      expect(row.kIsReturningBonus).toBeNull();
      expect(summary.inactivityDeductionsApplied).toBe(1);
    });

    it("applies the incremental -20 at 30 months and another -20 at 36 months, capping at -120 total, then never again", () => {
      const players = [
        player({
          id: "a",
          name: "Idle Adult",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: SEASON_START,
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        // 24, 30, 36, and 42 months after lastMatchIsoDateBeforeSeason.
        youthGrowthPeriods: [
          { start: SEASON_START, end: "2027-07-01" },
          { start: "2027-07-01", end: "2028-01-01" },
          { start: "2028-01-01", end: "2028-07-01" },
          { start: "2028-07-01", end: "2029-01-01" },
        ],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows
        .filter((r) => r.competition === "Inaktivitätsabzug")
        .sort((x, y) => x.matchDate.localeCompare(y.matchDate));
      expect(deductionRows.map((r) => [r.matchDate, r.ttrDelta])).toEqual([
        ["2027-07-01", -80],
        ["2028-01-01", -20],
        ["2028-07-01", -20],
      ]);
      expect(deductionRows.reduce((sum, r) => sum + r.ttrDelta, 0)).toBe(-120);
    });

    it("jumps straight to -120 in one row when first checked years after the player went idle", () => {
      const players = [
        player({
          id: "a",
          name: "Long Gone",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: "2015-01-01",
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: "2026-01-01" }],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows.filter((r) => r.competition === "Inaktivitätsabzug");
      expect(deductionRows).toHaveLength(1);
      expect(deductionRows[0].ttrDelta).toBe(-120);
    });

    it("never applies to a youth player (any age category), however long inactive", () => {
      const players = [
        player({
          id: "a",
          name: "Idle Cadet",
          startingTtr: 900,
          ageCategory: "Cadet",
          lastMatchIsoDateBeforeSeason: "2015-01-01",
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows, summary } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: "2026-01-01" }],
        seasonStartIsoDate: SEASON_START,
      });

      expect(matchRows.some((r) => r.competition === "Inaktivitätsabzug")).toBe(false);
      expect(summary.inactivityDeductionsApplied).toBe(0);
    });

    it("never applies to an adult ticked as playing abroad, but still does to an unticked one", () => {
      const players = [
        player({
          id: "abroad",
          name: "Plays Abroad",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: "2015-01-01",
          inactivityDeductionAlreadyApplied: 0,
          inactivityExempt: true,
        }),
        player({
          id: "idle",
          name: "Really Idle",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: "2015-01-01",
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows, playerLastMatchDates } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: "2026-01-01" }],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows.filter((r) => r.competition === "Inaktivitätsabzug");
      expect(deductionRows.map((r) => r.playerId)).toEqual(["idle"]);
      expect(playerLastMatchDates.find((s) => s.playerId === "abroad")?.inactivityExempt).toBe(
        true,
      );
    });

    it("never applies to a player with no prior match at all — nothing to have gone inactive from", () => {
      const players = [
        player({
          id: "a",
          name: "Brand New",
          startingTtr: 1000,
          ageCategory: null,
          careerMatchesBeforeSeason: 0,
          lastMatchIsoDateBeforeSeason: null,
          inactivityDeductionAlreadyApplied: 0,
        }),
      ];
      const { matchRows, summary } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: "2026-01-01" }],
        seasonStartIsoDate: SEASON_START,
      });

      expect(matchRows.some((r) => r.competition === "Inaktivitätsabzug")).toBe(false);
      expect(summary.inactivityDeductionsApplied).toBe(0);
    });

    it("a real match resets the inactivity clock going forward, without reversing an already-applied deduction", () => {
      const players = [
        player({
          id: "a",
          name: "Idle Adult",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: SEASON_START,
          inactivityDeductionAlreadyApplied: 0,
        }),
        player({ id: "b", name: "Filler", startingTtr: 1000 }),
      ];
      // A real match one month after the first (24mo) checkpoint fires,
      // well before the second (30mo) checkpoint would otherwise be due.
      const matches = [
        match({
          isoDate: "2027-08-01",
          playerNameKey: "idle adult",
          opponentNameKey: "filler",
          won: true,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: [
          { start: SEASON_START, end: "2027-07-01" },
          { start: "2027-07-01", end: "2028-01-01" },
        ],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows.filter((r) => r.competition === "Inaktivitätsabzug");
      expect(deductionRows).toHaveLength(1);
      expect(deductionRows[0].matchDate).toBe("2027-07-01");
      expect(deductionRows[0].ttrDelta).toBe(-80);
    });

    it("a forfeit does not reset the inactivity clock — the next checkpoint still fires", () => {
      const players = [
        player({
          id: "a",
          name: "Idle Adult",
          startingTtr: 1000,
          ageCategory: null,
          lastMatchIsoDateBeforeSeason: SEASON_START,
          inactivityDeductionAlreadyApplied: 0,
        }),
        player({ id: "b", name: "Filler", startingTtr: 1000 }),
      ];
      const matches = [
        match({
          isoDate: "2027-08-01",
          playerNameKey: "idle adult",
          opponentNameKey: "filler",
          won: true,
          isForfeit: true,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: [
          { start: SEASON_START, end: "2027-07-01" },
          { start: "2027-07-01", end: "2028-01-01" },
        ],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows
        .filter((r) => r.competition === "Inaktivitätsabzug")
        .sort((x, y) => x.matchDate.localeCompare(y.matchDate));
      expect(deductionRows.map((r) => [r.matchDate, r.ttrDelta])).toEqual([
        ["2027-07-01", -80],
        ["2028-01-01", -20],
      ]);
    });

    it("seeds inactivityDeductionAlreadyApplied so a carried-forward deduction isn't re-applied, only the next stage", () => {
      const players = [
        player({
          id: "a",
          name: "Already Docked",
          startingTtr: 1000,
          ageCategory: null,
          // 30 months before the single checkpoint below -> stage 2 (-100 total) is due.
          lastMatchIsoDateBeforeSeason: "2025-01-01",
          inactivityDeductionAlreadyApplied: 80,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches: [],
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: "2027-07-01" }],
        seasonStartIsoDate: SEASON_START,
      });

      const deductionRows = matchRows.filter((r) => r.competition === "Inaktivitätsabzug");
      expect(deductionRows).toHaveLength(1);
      expect(deductionRows[0].ttrDelta).toBe(-20);
    });
  });

  describe("forfeits", () => {
    it("scores a forfeited match as FF/zero-delta for both tracked sides, ratings unchanged", () => {
      const players = [
        player({ id: "a", name: "Alice", startingTtr: 1100 }),
        player({ id: "b", name: "Bob", startingTtr: 1100 }),
      ];
      const matches = [
        match({
          playerNameKey: "alice",
          opponentNameKey: "bob",
          won: false,
          score: "0-3",
          isForfeit: true,
        }),
      ];
      const { matchRows, summary } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
        seasonStartIsoDate: SEASON_START,
      });

      expect(summary.forfeitsApplied).toBe(2);
      expect(summary.matchesGraded).toBe(0);
      const alice = matchRows.find((r) => r.playerId === "a")!;
      const bob = matchRows.find((r) => r.playerId === "b")!;
      expect(alice.result).toBe("FF");
      expect(bob.result).toBe("FF");
      expect(alice.ttrDelta).toBe(0);
      expect(bob.ttrDelta).toBe(0);
      expect(alice.newTtr).toBe(1100);
      expect(bob.newTtr).toBe(1100);
      expect(alice.kFactor).toBeNull();
      expect(bob.kFactor).toBeNull();
    });

    it("doesn't count a forfeit toward career-match count or consume the inactivity bonus", () => {
      const players = [
        player({
          id: "a",
          name: "Rusty Veteran",
          startingTtr: 1100,
          careerMatchesBeforeSeason: 100,
          lastMatchIsoDateBeforeSeason: "2023-01-01", // stale -> inactivity bonus active
        }),
        player({ id: "b", name: "Bob", startingTtr: 1100 }),
        player({ id: "c", name: "Carol", startingTtr: 1100 }),
      ];
      const matches = [
        match({
          sortKey: "1",
          playerNameKey: "rusty veteran",
          opponentNameKey: "bob",
          won: false,
          score: "0-3",
          isForfeit: true,
        }),
        // A second, real match for the same player right after — if the
        // forfeit had wrongly consumed an inactivity-bonus match or bumped
        // career count, this delta would be smaller than the plain +4
        // inactivity/newcomer-free K=20 -> +10 expected here.
        match({
          sortKey: "2",
          isoDate: "2025-09-02",
          playerNameKey: "rusty veteran",
          opponentNameKey: "carol",
          won: true,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
        seasonStartIsoDate: SEASON_START,
      });

      const realRow = matchRows.find((r) => r.playerId === "a" && r.result !== "FF")!;
      // K=16+4(inactivity)=20 -> delta=10. If the forfeit had consumed the
      // inactivity bonus or nudged career-match bookkeeping, this would differ.
      expect(realRow.ttrDelta).toBe(10);
    });

    it("excludes a forfeit from youth-growth-bonus eligibility for that Teilrunde", () => {
      const players = [
        player({ id: "a", name: "Cadet Player", startingTtr: 1000, ageCategory: "Cadet" }),
        player({ id: "d", name: "Filler", startingTtr: 1000 }),
      ];
      const matches = [
        match({
          isoDate: "2025-09-01",
          playerNameKey: "cadet player",
          opponentNameKey: "filler",
          won: false,
          score: "0-3",
          isForfeit: true,
        }),
      ];
      const { matchRows } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: [{ start: SEASON_START, end: YOUTH_GROWTH_DATE }],
        seasonStartIsoDate: SEASON_START,
      });

      expect(
        matchRows.some(
          (r) => r.playerId === "a" && r.competition === "Nachwuchs-Spielstärkezuwachs",
        ),
      ).toBe(false);
    });

    it("keeps the forfeit flag even when the opponent's (non-forfeit) mirrored row is seen first", () => {
      const players = [
        player({ id: "a", name: "Alice", startingTtr: 1100 }),
        player({ id: "b", name: "Bob", startingTtr: 1100 }),
      ];
      // Same real match, two Mongo perspectives — only Alice's own row was
      // matched against Forfaits.xlsx, but Bob's (opponent) row is listed
      // FIRST here, mimicking arbitrary Mongo fetch order.
      const matches = [
        match({
          sortKey: "1",
          playerNameKey: "bob",
          opponentNameKey: "alice",
          won: true,
          score: "3-0",
          isForfeit: false,
        }),
        match({
          sortKey: "2",
          playerNameKey: "alice",
          opponentNameKey: "bob",
          won: false,
          score: "0-3",
          isForfeit: true,
        }),
      ];
      const { matchRows, summary } = simulateSeason({
        players,
        staticTtrByNameKey: new Map(),
        matches,
        placements: [],
        youthGrowthPeriods: IRRELEVANT_GROWTH_PERIODS,
        seasonStartIsoDate: SEASON_START,
      });

      expect(summary.forfeitsApplied).toBe(2);
      expect(summary.matchesGraded).toBe(0);
      const alice = matchRows.find((r) => r.playerId === "a")!;
      const bob = matchRows.find((r) => r.playerId === "b")!;
      expect(alice.result).toBe("FF");
      expect(bob.result).toBe("FF");
      expect(alice.ttrDelta).toBe(0);
      expect(bob.ttrDelta).toBe(0);
    });
  });
});
