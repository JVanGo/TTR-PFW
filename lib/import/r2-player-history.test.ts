import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mapPlayerHistoryToSeasonData,
  playerIdFromHistoryKey,
  withR2Retry,
  type PlayerHistory,
  type PlayerHistorySeason,
  type RencontresRawRow,
} from "./r2-player-history";

function row(overrides: Partial<RencontresRawRow> & { isoDate: string }): RencontresRawRow {
  return {
    id: "row",
    season: "25-26",
    rowType: "match",
    date: overrides.isoDate,
    competition: "CH SEN N2-D5 (R1)",
    round: "",
    matchLabel: "",
    playerRanking: "",
    points: "",
    score: "3-0",
    opponentRanking: "",
    opponent: "OPPONENT Name",
    rowNumber: 1,
    playerScore: 3,
    opponentScore: 0,
    won: true,
    tournamentPlacement: null,
    rawCells: [],
    ...overrides,
  };
}

function season(overrides: Partial<PlayerHistorySeason> & { season: string }): PlayerHistorySeason {
  return {
    rencontresRows: [],
    performanceRows: [],
    matches: [],
    tournamentPlacements: [],
    unifiedMatches: [],
    ...overrides,
  };
}

function history(seasons: PlayerHistorySeason[]): PlayerHistory {
  return {
    player: { flttPlayerId: "1", name: "TEST Player", flttUrl: "" },
    sourceUrl: "",
    currentSeason: "25-26",
    excludedSeasons: [],
    seasons,
    matches: [],
    tournamentPlacements: [],
    unifiedMatches: [],
    unmatchedPerformanceRows: [],
    crawledAt: "2026-01-01T00:00:00Z",
  };
}

describe("mapPlayerHistoryToSeasonData", () => {
  it("falls back to the earliest match's plain playerRanking when no row carries the richer snapshot", () => {
    const h = history([
      season({
        season: "25-26",
        rencontresRows: [
          row({ isoDate: "2026-01-03", playerRanking: "C2", points: "" }),
          row({ isoDate: "2026-02-01", playerRanking: "B2", points: "" }),
        ],
      }),
    ]);
    const mapped = mapPlayerHistoryToSeasonData(h, "25-26");
    expect(mapped.seasonStartSnapshot).toBeNull();
    expect(mapped.earliestKnownClass).toBe("C2");
  });

  it("prefers the richer seasonStartSnapshot over the plain-ranking fallback when both exist", () => {
    const h = history([
      season({
        season: "25-26",
        rencontresRows: [
          row({
            isoDate: "2026-01-03",
            playerRanking: "C2",
            points: JSON.stringify({
              score: 3,
              licence1: { licenceNumber: "1" },
              licence2: null,
              performance: "155.48",
              rgl: 1026,
              points: 0,
              ranking: "C2",
              forfeit: false,
              pointsTemp: 0,
            }),
          }),
        ],
      }),
    ]);
    const mapped = mapPlayerHistoryToSeasonData(h, "25-26");
    expect(mapped.seasonStartSnapshot).not.toBeNull();
    // The plain-ranking fallback is still computed independently — the
    // priority chain in ttr-simulation-io.ts is what decides seasonStart
    // wins over earliestKnownClass, not this function.
    expect(mapped.earliestKnownClass).toBe("C2");
  });

  it("is null when no match row has a recognizable class", () => {
    const h = history([
      season({
        season: "25-26",
        rencontresRows: [row({ isoDate: "2026-01-03", playerRanking: "" })],
      }),
    ]);
    const mapped = mapPlayerHistoryToSeasonData(h, "25-26");
    expect(mapped.earliestKnownClass).toBeNull();
  });
});

describe("playerIdFromHistoryKey", () => {
  it("reads a classic numeric ID", () => {
    expect(playerIdFromHistoryKey("player-histories/17057.json")).toBe("17057");
  });

  it("reads a whole licence UUID, not just its trailing digits", () => {
    expect(
      playerIdFromHistoryKey("player-histories/116c3bd6-1148-48db-864d-9894a2b4d098.json"),
    ).toBe("116c3bd6-1148-48db-864d-9894a2b4d098");
  });

  it("skips the manifest and anything outside the folder", () => {
    expect(playerIdFromHistoryKey("player-histories/manifest.json")).toBeNull();
    expect(playerIdFromHistoryKey("other/17057.json")).toBeNull();
  });
});

describe("withR2Retry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("survives a slow spell of five failed attempts", async () => {
    let calls = 0;
    const fn = vi.fn(() =>
      ++calls <= 5 ? new Promise<string>(() => {}) : Promise.resolve("file"),
    );
    const result = withR2Retry(fn);
    await vi.runAllTimersAsync();
    expect(await result).toBe("file");
    expect(fn).toHaveBeenCalledTimes(6);
  });

  it("gives up after six attempts", async () => {
    const fn = vi.fn(() => Promise.reject(new Error("ECONNRESET")));
    const check = expect(withR2Retry(fn)).rejects.toThrow("ECONNRESET");
    await vi.runAllTimersAsync();
    await check;
    expect(fn).toHaveBeenCalledTimes(6);
  });

  it("does not retry a permanent error such as bad credentials", async () => {
    const denied = Object.assign(new Error("denied"), { $metadata: { httpStatusCode: 403 } });
    const fn = vi.fn(() => Promise.reject(denied));
    await expect(withR2Retry(fn)).rejects.toThrow("denied");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
