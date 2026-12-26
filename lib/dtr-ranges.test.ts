import { describe, expect, it } from "vitest";
import { DTR_RANGES, dtrRangeFromParam, isInDtrRange, rankingHref } from "./dtr-ranges";

describe("DTR ranges", () => {
  it("shows numbers, never class names", () => {
    const labels = DTR_RANGES.map((r) => r.label);
    expect(labels).toContain("1400–1499");
    expect(labels[0]).toBe("< 1000");
    expect(labels.at(-1)).toBe("≥ 2350");
    expect(labels.join(" ")).not.toMatch(/[A-D]\d/);
  });

  it("puts every DTR in exactly one range", () => {
    for (let dtr = 600; dtr <= 2800; dtr++)
      expect(DTR_RANGES.filter((r) => isInDtrRange(dtr, r))).toHaveLength(1);
  });

  it("reads the range from the link and ignores anything else", () => {
    expect(dtrRangeFromParam("1400")?.label).toBe("1400–1499");
    expect(dtrRangeFromParam("0")?.label).toBe("< 1000");
    expect(dtrRangeFromParam("1450")).toBeNull();
    expect(dtrRangeFromParam(undefined)).toBeNull();
  });

  it("keeps the other filters in links", () => {
    expect(rankingHref({})).toBe("/ranking");
    expect(rankingHref({ dtr: DTR_RANGES[0], club: "A & B", search: "", page: 2 })).toBe(
      "/ranking?dtr=0&club=A+%26+B&page=2",
    );
  });
});
