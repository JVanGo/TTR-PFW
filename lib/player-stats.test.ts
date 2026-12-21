import { describe, expect, it } from "vitest";
import {
  computePlayerStats,
  dtrBeforeEachMatch,
  winPercent,
  type MatchForStats,
} from "./player-stats";

function game(overrides: Partial<MatchForStats> = {}): MatchForStats {
  return {
    match_date: "2026-09-12",
    opponent_name: "TEST Opponent",
    opponent_player_id: "opp",
    opponent_ttr: 1250,
    score: "3-1",
    result: "W",
    ttr_delta: 5,
    new_ttr: 1205,
    k_factor: 16,
    ...overrides,
  };
}

describe("dtrBeforeEachMatch", () => {
  it("uses the whole group's change for games settled together", () => {
    const rows = [
      game({ ttr_delta: 10, new_ttr: 1215 }),
      game({ ttr_delta: 5, new_ttr: 1215 }),
      game({ match_date: "2026-09-19", ttr_delta: -5, new_ttr: 1210 }),
    ];
    expect(dtrBeforeEachMatch(rows)).toEqual([1200, 1200, 1215]);
  });

  it("keeps two settlements on the same day apart", () => {
    const rows = [game({ ttr_delta: 10, new_ttr: 1210 }), game({ ttr_delta: -4, new_ttr: 1206 })];
    expect(dtrBeforeEachMatch(rows)).toEqual([1200, 1210]);
  });
});

describe("computePlayerStats", () => {
  it("returns null without rated games", () => {
    expect(computePlayerStats([])).toBeNull();
    expect(computePlayerStats([game({ k_factor: null, result: "FF" })])).toBeNull();
  });

  it("ignores forfeits and bonus rows", () => {
    const stats = computePlayerStats([
      game(),
      game({ k_factor: null, result: "FF", score: "3-0" }),
      game({ k_factor: null, opponent_ttr: null, score: null }),
    ]);
    expect(stats?.overall).toEqual({ wins: 1, losses: 0 });
  });

  it("compares against the DTR before the matchday, not after it", () => {
    // Started at 1200 and settled at 1230, so 1260 was more than 50 above.
    const stats = computePlayerStats([
      game({ opponent_ttr: 1260, ttr_delta: 15, new_ttr: 1230 }),
      game({ opponent_ttr: 1200, ttr_delta: 15, new_ttr: 1230 }),
    ]);
    expect(stats?.byOpponentLevel.higher).toEqual({ wins: 1, losses: 0 });
    expect(stats?.byOpponentLevel.similar).toEqual({ wins: 1, losses: 0 });
  });

  it("finds the best win and ignores losses to stronger players", () => {
    const stats = computePlayerStats([
      game({ opponent_name: "A", opponent_ttr: 1300 }),
      game({ opponent_name: "B", opponent_ttr: 1400 }),
      game({ opponent_name: "C", opponent_ttr: 1600, result: "L", score: "0-3" }),
    ]);
    expect(stats?.bestWin).toMatchObject({ opponentName: "B", opponentDtr: 1400 });
  });

  it("has no best win when every game was lost", () => {
    expect(computePlayerStats([game({ result: "L", score: "1-3" })])?.bestWin).toBeNull();
  });

  it("counts opponents up to 50 points away as similar", () => {
    const at = (opponent_ttr: number, result = "W") =>
      game({ opponent_ttr, result, ttr_delta: 0, new_ttr: 1200 });
    const stats = computePlayerStats([at(1251), at(1250, "L"), at(1150), at(1149), at(1000, "L")]);
    expect(stats?.byOpponentLevel).toEqual({
      higher: { wins: 1, losses: 0 },
      similar: { wins: 1, losses: 1 },
      lower: { wins: 1, losses: 1 },
    });
  });

  it("counts best-of-7 games overall but not by number of sets", () => {
    const stats = computePlayerStats([
      game({ score: "3-0" }),
      game({ score: "2-3", result: "L" }),
      game({ score: "4-1" }),
    ]);
    expect(stats?.overall).toEqual({ wins: 2, losses: 1 });
    expect(stats?.bySets).toEqual([
      { sets: 3, wins: 1, losses: 0 },
      { sets: 4, wins: 0, losses: 0 },
      { sets: 5, wins: 0, losses: 1 },
    ]);
  });
});

describe("winPercent", () => {
  it("rounds to a whole percentage and handles no games", () => {
    expect(winPercent({ wins: 2, losses: 1 })).toBe(67);
    expect(winPercent({ wins: 0, losses: 0 })).toBe(0);
  });
});
