/**
 * FLTT's official two-letter club codes, from the "Kodifizierung der Vereine"
 * table in the federation's 2026-2027 yearbook (Annuaire, page 190), keyed by
 * this app's own `players.club` spelling. FLTT shortens the same club names
 * the same way in tournament labels ("TOU Hueschtert-F.").
 */
const CLUB_CODES: Record<string, string> = {
  Äischen: "AS",
  "Altwis-Gaasp.": "AG",
  Berbuerg: "BB",
  Bartreng: "BT",
  "Beetebuerg-P.": "BP",
  Biekerech: "BK",
  Biissen: "BS",
  Biwer: "BW",
  Briddel: "BR",
  Buerglënster: "BL",
  Cado: "CD",
  Diddeleng: "DL",
  "Éiter-Waldbr.": "EW",
  Ell: "EL",
  Ëlwen: "EN",
  "Ënsber-H.": "EH",
  "Esch Abol": "EA",
  Ettelbréck: "ET",
  Feelen: "FE",
  Féngeg: "FG",
  Fluessweiler: "FW",
  Fréiseng: "FR",
  "Gilsdref-V.": "GV",
  Gréiwemaacher: "GW",
  "Groussbus-M.": "GM",
  Habscht: "HB",
  Helleng: "HE",
  Houschent: "HT",
  Housen: "HS",
  Houwald: "HW",
  "Hueschtert-F.": "HF",
  Iechternach: "JN",
  Käerch: "KH",
  Kauneref: "KA",
  Kordall: "KD",
  Leideleng: "LD",
  Lénger: "LG",
  Lenneng: "LN",
  Lënster: "LR",
  Lëntgen: "LT",
  Mäertert: "MR",
  Mamer: "MM",
  Meechtem: "MT",
  Méischdref: "MD",
  Mëllerdall: "ML",
  Miedernach: "MN",
  Mondorf: "MO",
  Nacher: "NC",
  Nidderkäerjeng: "NK",
  Nidderpallen: "NP",
  Noumer: "NM",
  Nouspelt: "NT",
  Osper: "OS",
  Ouljen: "OL",
  Préizerdaul: "PD",
  Rammerech: "RA",
  Recken: "RK",
  Réimech: "RM",
  Rued: "RT",
  Sandweiler: "SA",
  Scheierbierg: "SB",
  Schandel: "SD",
  Schëffleng: "SG",
  Stroossen: "ST",
  Uewerdonwen: "UD",
  Union: "UN",
  Viichten: "VT",
  Weimeschhaff: "WM",
  Welschent: "WL",
  Wëlwerwolz: "WW",
  Wëntger: "WG",
  Wolz: "WZ",
  Zéisseng: "ZE",
  Zolwer: "ZO",
};

/** The club's official code, or null for an unknown (or no) club. */
export function clubCode(club: string | null | undefined): string | null {
  return (club && CLUB_CODES[club.normalize("NFC").trim()]) || null;
}

/** "HANSEN Finja" + "Diddeleng" -> "HANSEN Finja (DL)"; just the name without a known club. */
export function nameWithClubCode(name: string, club: string | null | undefined): string {
  const code = clubCode(club);
  return code ? `${name} (${code})` : name;
}

/**
 * The short form of a stored competition label, for display only:
 * - "CH SEN N2-D5 (R1)" -> "CH SEN", "CH CAD (R2)" -> "CH CAD"
 * - "TOU Recken" -> "TOU RK"
 * - other half-season and stage markers go too: "NL1 (R2)" -> "NL1"
 */
export function shortCompetition(competition: string): string {
  const label = competition.replace(/\s*\([^)]*\)\s*$/, "");
  const tournamentHost = label.match(/^TOU (.+)$/)?.[1];
  if (tournamentHost) return `TOU ${clubCode(tournamentHost) ?? tournamentHost}`;
  return label.replace(/^(CH SEN) [ND]\d.*$/, "$1");
}
