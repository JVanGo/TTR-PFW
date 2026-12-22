import { describe, expect, it } from "vitest";
import { isRankingOutdated } from "@/lib/ranking-freshness";

const stored = { version: "10-20-30", day: "2026-12-22" };

describe("isRankingOutdated", () => {
  it("keeps the stored ranking while nothing changed", () => {
    expect(isRankingOutdated(stored, { ...stored })).toBe(false);
  });

  it("is outdated once the data changed", () => {
    expect(isRankingOutdated(stored, { ...stored, version: "10-21-30" })).toBe(true);
  });

  it("is outdated on a new day", () => {
    expect(isRankingOutdated(stored, { ...stored, day: "2026-12-23" })).toBe(true);
  });

  it("keeps the stored ranking when the version can't be read", () => {
    expect(isRankingOutdated(stored, { ...stored, version: null })).toBe(false);
  });

  it("is outdated when it was stored without a version and one is known now", () => {
    expect(isRankingOutdated({ ...stored, version: null }, stored)).toBe(true);
  });
});
