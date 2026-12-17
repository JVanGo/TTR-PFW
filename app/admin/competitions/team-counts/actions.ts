"use server";

import "@/lib/import/dommatrix-polyfill";
import { revalidatePath } from "next/cache";
import { extractText, getDocumentProxy } from "unpdf";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { extractTeamCounts } from "@/lib/import/team-counts";

export interface ActionState {
  status: "idle" | "success" | "error";
  message?: string;
}

async function requireAdmin(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) {
    throw new Error("Not authenticated");
  }
  const admin = createAdminClient();
  const { data: allow } = await admin
    .from("admin_emails")
    .select("email")
    .eq("email", user.email.toLowerCase())
    .maybeSingle();
  if (!allow) {
    throw new Error("Not authorised");
  }
  return user.email.toLowerCase();
}

function assertSafePdfUrl(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only https:// URLs are allowed.");
  }
  // Block requests to private/internal networks (cloud metadata, localhost, RFC-1918).
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    /^169\.254\./.test(host) || // link-local / AWS metadata
    /^10\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^192\.168\./.test(host)
  ) {
    throw new Error("URL points to a private or internal address.");
  }
}

async function extractPdfText(url: string): Promise<string> {
  assertSafePdfUrl(url);
  // Some sites block requests carrying Node's default fetch User-Agent (or
  // none at all) — a plain browser-like one avoids that class of failure.
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; TTR-PFW/1.0)" },
  });
  if (!res.ok) throw new Error(`Fetching ${url} failed: HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

export async function importTeamCounts(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const competitionId = (formData.get("competition_id") as string | null)?.trim();
  const season = (formData.get("season") as string | null)?.trim();
  const mainUrl = (formData.get("main_url") as string | null)?.trim();
  const topTierUrl = (formData.get("top_tier_url") as string | null)?.trim() || null;

  if (!competitionId) return { status: "error", message: "Pick a competition." };
  if (!season) return { status: "error", message: "Season is required." };
  if (!mainUrl) return { status: "error", message: "Main schedule PDF URL is required." };

  // Everything below is wrapped in one try/catch — an uncaught exception
  // anywhere in a Server Action crashes the whole page with a generic
  // platform error instead of showing a message, which is worse than any
  // error text we could show instead.
  try {
    const supabase = await createClient();

    // Independent I/O run in parallel — two sequential PDF fetch+parses plus
    // a players query risked tripping Vercel Hobby's 10s function timeout.
    const [mainText, topTierText, players] = await Promise.all([
      extractPdfText(mainUrl),
      topTierUrl ? extractPdfText(topTierUrl) : Promise.resolve(null),
      fetchAllRows<{ club: string | null }>(supabase, "players", "club"),
    ]);

    const clubs = Array.from(new Set(players.map((p) => p.club).filter((c): c is string => !!c)));
    const { counts, adjacentOnlyCounts, unmatched } = extractTeamCounts(
      clubs,
      mainText,
      topTierText,
    );

    if (counts.size > 0) {
      const rows = Array.from(counts, ([club, team_count]) => ({
        competition_id: competitionId,
        club,
        season,
        team_count,
        adjacent_only_team_count: adjacentOnlyCounts.get(club) ?? 0,
      }));
      const { error } = await supabase
        .from("competition_club_team_counts")
        .upsert(rows, { onConflict: "competition_id,club,season" });
      if (error) return { status: "error", message: error.message };
    }

    revalidatePath("/admin/competitions/team-counts");
    revalidatePath("/ranking");

    const found = Array.from(counts, ([club, count]) => {
      const adjacentOnly = adjacentOnlyCounts.get(club) ?? 0;
      return `${club}: ${count}${adjacentOnly > 0 ? ` (${adjacentOnly} in NL1–NL3)` : ""}`;
    }).join(", ");
    const message =
      `Updated ${counts.size} club${counts.size === 1 ? "" : "s"}. ` +
      (counts.size > 0 ? `Found — ${found}. ` : "") +
      (unmatched.length > 0 ? `Not found in either document — ${unmatched.join(", ")}.` : "");
    return { status: "success", message };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  }
}
