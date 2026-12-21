import { describe, expect, it } from "vitest";
import { nameMatcher } from "./name-search";

describe("nameMatcher", () => {
  it("ignores word order, accents and capitals", () => {
    expect(nameMatcher("Zlatko Rajcic")("RAJCIC Zlatko")).toBe(true);
    expect(nameMatcher("goedert noe")("GOEDERT Noé")).toBe(true);
    expect(nameMatcher("Noé")("BAMBERG Noe")).toBe(true);
  });

  it("matches parts of a name, but needs every word", () => {
    expect(nameMatcher("raj zla")("RAJCIC Zlatko")).toBe(true);
    expect(nameMatcher("Rajcic Peter")("RAJCIC Zlatko")).toBe(false);
  });

  it("matches everyone for an empty search", () => {
    expect(nameMatcher("  ")("RAJCIC Zlatko")).toBe(true);
  });
});
