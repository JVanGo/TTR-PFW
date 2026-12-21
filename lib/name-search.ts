import { nameKey } from "@/lib/name-key";

/**
 * A test for "does this player's name match what was typed?", ignoring
 * accents, capitals and word order: every word typed has to appear somewhere
 * in the name. Same rule as the Home page search (lib/search.ts), for lists
 * already in memory. An empty search matches everyone.
 */
export function nameMatcher(query: string): (name: string) => boolean {
  const words = nameKey(query).split(" ").filter(Boolean);
  if (words.length === 0) return () => true;
  return (name) => {
    const key = nameKey(name);
    return words.every((word) => key.includes(word));
  };
}
