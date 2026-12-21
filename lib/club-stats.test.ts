import { describe, expect, it } from "vitest";
import { computeClubActivity, median, summarizeClub, type SeasonRow } from "./club-stats";

const player = (id: string, dtr: number, isYouth = false) => ({
  id,
  name: `PLAYER ${id}`,
  dtr,
  isYouth,
});

const row = (player_id: string, ttr_delta: number, overrides: Partial<SeasonRow> = {}) => ({
  player_id,
  match_date: "2026-10-01",
  competition: "CH SEN",
  ttr_delta,
  k_factor: 16,
  ...overrides,
});

const games = (id: string, count: number, delta: number) =>
  Array.from({ length: count }, () => row(id, delta));

const TODAY = "2026-12-21";

describe("median", () => {
  it("takes the middle value, or the mean of the two middle ones", () => {
    expect(median([900, 1500, 1000])).toBe(1000);
    expect(median([1000, 1200, 900, 2000])).toBe(1100);
    expect(median([])).toBe(0);
  });
});

describe("summarizeClub", () => {
  it("counts players and youth and takes the median DTR", () => {
    expect(summarizeClub([player("1", 1000, true), player("2", 1300), player("3", 1100)])).toEqual({
      players: 3,
      youth: 1,
      medianDtr: 1100,
    });
  });
});

describe("computeClubActivity", () => {
  const players = ["a", "b", "c"].map((id) => player(id, 1000));

  it("counts players with a rated match, not those with only a bonus or forfeit", () => {
    const { activePlayers } = computeClubActivity(
      players,
      [row("a", 3), row("b", 8, { k_factor: null, competition: "TOU X" })],
      TODAY,
    );
    expect(activePlayers).toBe(1);
  });

  it("lists gains only, highest first, from five matches on", () => {
    const { topGains } = computeClubActivity(
      players,
      [...games("a", 5, 2), ...games("b", 6, 4), ...games("c", 4, 50)],
      TODAY,
    );
    expect(topGains.map((g) => [g.id, g.gain])).toEqual([
      ["b", 24],
      ["a", 10],
    ]);
    expect(computeClubActivity(players, games("a", 5, -2), TODAY).topGains).toEqual([]);
  });

  it("adds bonuses, but not the starting-value correction or future rows", () => {
    const { topGains } = computeClubActivity(
      players,
      [
        ...games("a", 5, 2),
        row("a", 12, { k_factor: null, competition: "TOU X" }),
        row("a", 100, { k_factor: null, competition: "Ersteinstufung-Mindestwert" }),
        row("a", 40, { k_factor: null, match_date: "2027-08-01" }),
      ],
      TODAY,
    );
    expect(topGains[0]).toMatchObject({ matches: 5, gain: 22 });
  });

  it("stops at five players", () => {
    const many = Array.from({ length: 7 }, (_, i) => player(`p${i}`, 1000));
    const rows = many.flatMap((p, i) => games(p.id, 5, i + 1));
    expect(computeClubActivity(many, rows, TODAY).topGains).toHaveLength(5);
  });
});
