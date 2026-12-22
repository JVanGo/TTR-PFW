import { describe, expect, it } from "vitest";
import { clubCode, nameWithClubCode, shortCompetition } from "./club-codes";

describe("clubCode", () => {
  it("finds a club however its accents are encoded", () => {
    expect(clubCode("Lëntgen")).toBe("LT");
    expect(clubCode("Lëntgen".normalize("NFD"))).toBe("LT");
  });

  it("returns null for an unknown or missing club", () => {
    expect(clubCode("ADATT")).toBeNull();
    expect(clubCode(null)).toBeNull();
  });
});

describe("nameWithClubCode", () => {
  it("adds the code in brackets, or leaves the name alone", () => {
    expect(nameWithClubCode("TEST Player", "Recken")).toBe("TEST Player (RK)");
    expect(nameWithClubCode("Tournament — 1st place", null)).toBe("Tournament — 1st place");
  });
});

describe("shortCompetition", () => {
  it.each([
    ["CH SEN N2-D5 (R1)", "CH SEN"],
    ["CH SEN D6 (R2)", "CH SEN"],
    ["CH CAD (R3)", "CH CAD"],
    ["CH JEU/MIN (R1)", "CH JEU/MIN"],
    ["CH DAM (PO)", "CH DAM"],
    ["NL 1 (R1)", "NL 1"],
    ["TOU Hueschtert-F.", "TOU HF"],
    ["TOU ADATT", "TOU ADATT"],
    ["Ch Nat : Mess A", "Ch Nat : Mess A"],
    ["Inaktivitätsabzug", "Inaktivitätsabzug"],
  ])("%s -> %s", (full, short) => {
    expect(shortCompetition(full)).toBe(short);
  });
});
