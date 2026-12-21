import { nameKey } from "@/lib/name-key";

/**
 * FLTT sometimes renames a player under the same licence. Only the player's
 * own file switches to the new name, so the weekly sync used to add them as a
 * second player and every opponent's game was counted twice (LIU Jin -> LIU
 * James (Jin), ENTENICH Noah -> RIZZI Noah, both 2026). The old name can
 * still be seen on the older games in that same file: see `formerNames`.
 */
export interface RenamedPlayer {
  flttPlayerId: string;
  oldName: string;
  newName: string;
  club: string | null;
  /** The new name is already on file too, so their games are being counted twice. */
  alreadyDuplicated: boolean;
}

/** The names a player's own games are listed under, other than their current one. */
export function formerNamesOf(currentName: string, namesOnGames: Iterable<string>): string[] {
  const seen = new Set([nameKey(currentName)]);
  const former: string[] = [];
  for (const name of namesOnGames) {
    const key = nameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    former.push(name);
  }
  return former;
}

/**
 * Players we still have on file under a name FLTT no longer uses. A former
 * name that someone else's FLTT file currently carries is left out: our
 * player is then most likely that other person.
 */
export function findRenamedPlayers(
  catalog: { flttPlayerId: string; name: string; formerNames: string[] }[],
  existing: { name: string; name_key: string; club: string | null }[],
): RenamedPlayer[] {
  const currentNames = new Set(catalog.map((c) => nameKey(c.name)));
  const existingByKey = new Map(existing.map((p) => [p.name_key, p]));

  const renamed: RenamedPlayer[] = [];
  for (const c of catalog) {
    for (const formerName of c.formerNames) {
      const key = nameKey(formerName);
      const onFile = existingByKey.get(key);
      if (!onFile || currentNames.has(key)) continue;
      renamed.push({
        flttPlayerId: c.flttPlayerId,
        oldName: onFile.name,
        newName: c.name,
        club: onFile.club,
        alreadyDuplicated: existingByKey.has(nameKey(c.name)),
      });
    }
  }
  return renamed;
}

/** The text of the GitHub note the weekly update opens (see weekly-fltt-update.yml). */
export function renamedPlayersReport(renamed: RenamedPlayer[]): string {
  const lines = renamed.map(
    (r) =>
      `- **${r.oldName}** (${r.club ?? "no club"}) is now called **${r.newName}** at FLTT, ` +
      `licence ${r.flttPlayerId}. ` +
      (r.alreadyDuplicated
        ? "Both names are on the site, so their games are being counted twice."
        : "Not added as a new player; the site still shows the old name."),
  );
  return [
    "The weekly update found players that FLTT has renamed:",
    "",
    ...lines,
    "",
    'To fix it, ask Claude Code: "merge the renamed players from the GitHub note".',
    "",
  ].join("\n");
}
