import { describe, expect, it } from "vitest";

import {
  decideByDtrBand,
  decideByRatingWindow,
  ratingForClass,
  type DtrBandSpec,
} from "./small-category-dtr";

describe("decideByRatingWindow", () => {
  // The example from docs/small-category-rule.md.
  const field = [1745, 1700, 1660, 1650, 1610, 1590, 1560, 1550, 1530, 1520, 1400, 1300];

  it("reduces a winner with fewer than 6 entrants at most 100 below them (themselves included)", () => {
    expect(decideByRatingWindow(1745, field)).toEqual({ reduced: true, count: 4 });
  });

  it("gives the full bonus to a placer with 6 or more such entrants", () => {
    expect(decideByRatingWindow(1610, field)).toEqual({ reduced: false, count: 10 });
  });

  it("counts an entrant exactly 100 below as an equal", () => {
    expect(decideByRatingWindow(1700, [1700, 1600, 1600, 1600, 1600, 1600]).reduced).toBe(false);
  });
});

describe("ratingForClass", () => {
  it("stands in with the middle of the class's DTR band", () => {
    expect(ratingForClass("C1")).toBe(1450);
    expect(ratingForClass("A1")).toBe(2400);
  });
});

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
