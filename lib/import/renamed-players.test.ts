import { describe, expect, it } from "vitest";
import { findRenamedPlayers, formerNamesOf, renamedPlayersReport } from "./renamed-players";

const onFile = (name: string, name_key: string, club: string | null = "Meechtem") => ({
  name,
  name_key,
  club,
});
const liu = { flttPlayerId: "28132", name: "LIU James (Jin)", formerNames: ["LIU Jin"] };

describe("formerNamesOf", () => {
  it("lists each other name once, ignoring accents, capitals and word order", () => {
    expect(
      formerNamesOf("RIZZI Noah", ["RIZZI Noah", "ENTENICH Noah", "Noah Entenich", "Rizzi Noah"]),
    ).toEqual(["ENTENICH Noah"]);
  });
});

describe("findRenamedPlayers", () => {
  it("finds a player we still have under the old name", () => {
    expect(findRenamedPlayers([liu], [onFile("LIU Jin", "jin liu")])).toEqual([
      {
        flttPlayerId: "28132",
        oldName: "LIU Jin",
        newName: "LIU James (Jin)",
        club: "Meechtem",
        alreadyDuplicated: false,
      },
    ]);
  });

  it("says so when both names are already on file", () => {
    const both = [onFile("LIU Jin", "jin liu"), onFile("LIU James (Jin)", "(jin) james liu")];
    expect(findRenamedPlayers([liu], both)[0].alreadyDuplicated).toBe(true);
  });

  it("finds nothing once the players are merged", () => {
    expect(findRenamedPlayers([liu], [onFile("LIU James (Jin)", "(jin) james liu")])).toEqual([]);
  });

  it("leaves out an old name that another FLTT player has now", () => {
    const other = { flttPlayerId: "1", name: "LIU Jin", formerNames: [] };
    expect(findRenamedPlayers([liu, other], [onFile("LIU Jin", "jin liu")])).toEqual([]);
  });
});

describe("renamedPlayersReport", () => {
  it("names both names and the licence", () => {
    const report = renamedPlayersReport(findRenamedPlayers([liu], [onFile("LIU Jin", "jin liu")]));
    expect(report).toContain("**LIU Jin** (Meechtem) is now called **LIU James (Jin)**");
    expect(report).toContain("licence 28132");
  });
});
