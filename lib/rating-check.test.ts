import { describe, expect, it } from "vitest";
import {
  belongsToRound,
  checkRound,
  judgeGap,
  latestFinishedRound,
  previousRound,
  ratingGap,
  renderReport,
  type CheckRow,
  type Round,
} from "./rating-check";

const ROUND: Round = { label: "August–December 2026", start: "2026-08-01", end: "2027-01-01" };

function game(id: string, opponent: string, won: boolean, winChance = 0.5): CheckRow {
  return {
    player_id: id,
    opponent_player_id: opponent,
    match_date: "2026-10-01",
    competition: "CH SEN D1 (R1)",
    result: won ? "W" : "L",
    ttr_delta: 16 * ((won ? 1 : 0) - winChance),
    k_factor: 16,
    k_is_newcomer_bonus: false,
  };
}
function adjustment(id: string, competition: string, date: string, delta: number): CheckRow {
  return {
    player_id: id,
    opponent_player_id: null,
    match_date: date,
    competition,
    result: "W",
    ttr_delta: delta,
    k_factor: null,
    k_is_newcomer_bonus: null,
  };
}

describe("rounds", () => {
  it("waits 14 days after a round ends", () => {
    expect(latestFinishedRound("2027-01-14").label).toBe("January–July 2026");
    expect(latestFinishedRound("2027-01-15")).toEqual(ROUND);
    expect(latestFinishedRound("2027-08-15").label).toBe("January–July 2027");
  });

  it("steps back one round", () => {
    expect(previousRound(ROUND)).toEqual({
      label: "January–July 2026",
      start: "2026-01-01",
      end: "2026-08-01",
    });
  });

  it("counts end-of-round adjustments in the round they close, games in the round they're played", () => {
    const bonus = "Nachwuchs-Spielstärkezuwachs";
    expect(belongsToRound(adjustment("a", bonus, "2027-01-01", 12), ROUND)).toBe(true);
    expect(belongsToRound(adjustment("a", bonus, "2026-08-01", 12), ROUND)).toBe(false);
    expect(belongsToRound({ ...game("a", "b", true), match_date: "2027-01-01" }, ROUND)).toBe(
      false,
    );
    expect(belongsToRound({ ...game("a", "b", true), match_date: "2026-08-01" }, ROUND)).toBe(true);
  });
});

describe("ratingGap", () => {
  const noBias = new Array<number>(20).fill(0);

  it("is zero when results match the prediction", () => {
    const rows = [game("a", "x", true), game("a", "x", false)];
    expect(ratingGap(rows, noBias)!.gap).toBeCloseTo(0);
  });

  it("recovers a known gap: 24% expected but playing 10 points better than rated", () => {
    // Rated 75 below the opponent, really 65 below.
    const chance = (gap: number) => 1 / (1 + 10 ** (gap / 150));
    const n = 10000;
    const wins = Math.round(n * chance(65));
    const rows = Array.from({ length: n }, (_, i) => game(`p${i % 50}`, "x", i < wins, chance(75)));
    expect(ratingGap(rows, noBias, 20)!.gap).toBeGreaterThan(9.5);
    expect(ratingGap(rows, noBias, 20)!.gap).toBeLessThan(10.5);
  });

  it("gives the same range every time", () => {
    const rows = Array.from({ length: 200 }, (_, i) => game(`p${i % 20}`, "x", i % 3 === 0));
    expect(ratingGap(rows, noBias)).toEqual(ratingGap(rows, noBias));
  });

  it("only judges a gap that is large, clear and based on enough games", () => {
    const base = { games: 500, players: 50, expectedWinPct: 50, actualWinPct: 55 };
    expect(judgeGap({ ...base, gap: 20, low: 5, high: 35 })).toBe("underrated");
    expect(judgeGap({ ...base, gap: -20, low: -35, high: -5 })).toBe("overrated");
    expect(judgeGap({ ...base, gap: 20, low: -5, high: 45 })).toBe("ok");
    expect(judgeGap({ ...base, gap: 5, low: 1, high: 9 })).toBe("ok");
    expect(judgeGap({ ...base, games: 99, gap: 80, low: 50, high: 99 })).toBe("too few games");
  });
});

describe("checkRound", () => {
  const categories = new Map<string, string | null>([
    ["adult", null],
    ["other", null],
    ["kid", "Minime"],
  ]);

  it("splits an established adult's change by where it came from", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => game("adult", "other", true)), // +32
      ...Array.from({ length: 2 }, () => game("adult", "kid", false)), // −16
      adjustment("adult", "TOU Recken", "2026-11-01", 12),
      { ...game("adult", "other", false), result: "FF", k_factor: null, ttr_delta: 0 },
    ];
    const { established, points } = checkRound(rows, categories, ROUND);
    expect(established).toEqual({
      players: 1,
      change: 28,
      fromPlacements: 12,
      fromAdults: 32,
      fromYouth: -16,
    });
    expect(points.placements).toBe(12);
  });

  it("leaves out newcomers and adults with few games", () => {
    const rows = [
      ...Array.from({ length: 6 }, () => ({
        ...game("adult", "other", true),
        k_is_newcomer_bonus: true,
      })),
      game("other", "adult", false),
    ];
    expect(checkRound(rows, categories, ROUND).established.players).toBe(0);
  });

  it("leaves out adults who were newcomers in an earlier round", () => {
    const thisRound = Array.from({ length: 6 }, () => game("adult", "other", true));
    const earlier = {
      ...game("adult", "other", true),
      match_date: "2026-03-01",
      k_is_newcomer_bonus: true,
    };
    expect(checkRound(thisRound, categories, ROUND).established.players).toBe(1);
    expect(checkRound([...thisRound, earlier], categories, ROUND).established.players).toBe(0);
  });

  it("measures frequent placers over 12 months, and only in games between adults", () => {
    const placements = Array.from({ length: 5 }, (_, i) =>
      adjustment("adult", "TOU Recken", `2026-0${i + 2}-10`, 12),
    );
    const rows = [...placements, game("adult", "other", true), game("adult", "kid", true)];
    expect(checkRound(rows, categories, ROUND).frequentPlacers!.games).toBe(1);
    expect(checkRound(rows.slice(1), categories, ROUND).frequentPlacers).toBeNull();
  });

  it("writes a report without the previous round when there is none", () => {
    const check = checkRound([game("adult", "other", true)], categories, ROUND);
    const text = renderReport(check, null);
    expect(text).toContain("Rating check: August–December 2026");
    expect(text).not.toMatch(/undefined|NaN/);
  });
});
