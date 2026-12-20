import { describe, expect, it } from "vitest";

import { decideByDtrBand, type DtrBandSpec } from "./small-category-dtr";

const b1b2: DtrBandSpec = {
  source: "x.pdf",
  category: "B1-B2",
  drawClasses: ["B1", "B2"],
  thresholdBand: "B1",
  perBand: false,
};

describe("decideByDtrBand", () => {
  it("reduces a higher-band placer when fewer than 6 entrants are B1 or stronger", () => {
    const bands = ["B1", "B1", "A3", "B1", "B1", "B2", "B2", "B3"] as const;
    expect(decideByDtrBand(b1b2, "B1", [...bands])).toEqual({ reduced: true, count: 5 });
  });

  it("gives the full bonus once 6 entrants are in the higher group", () => {
    const bands = ["B1", "B1", "A3", "B1", "B1", "A2", "B2"] as const;
    expect(decideByDtrBand(b1b2, "B1", [...bands])).toEqual({ reduced: false, count: 6 });
  });

  it("never reduces a placer whose DTR band is below the higher group", () => {
    expect(decideByDtrBand(b1b2, "B2", ["B1", "B2"]).reduced).toBe(false);
  });

  it("judges A-B1 placers by their own band's count", () => {
    const aB1: DtrBandSpec = {
      ...b1b2,
      category: "A-B1",
      drawClasses: ["A1", "A2", "A3", "B1"],
      thresholdBand: "A3",
      perBand: true,
    };
    const bands = ["A2", "A2", "A3", "A3", "A3", "A3", "A3", "A3", "B1"] as const;
    expect(decideByDtrBand(aB1, "A2", [...bands])).toEqual({ reduced: true, count: 2 });
    expect(decideByDtrBand(aB1, "A3", [...bands])).toEqual({ reduced: false, count: 6 });
  });
});
