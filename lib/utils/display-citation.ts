/**
 * The citation a user sees for a case (Stay, 30 November 2026, thread
 * 95471daa: users see only Lawexa's LELR citation). The server sends it as
 * `display_citation`: the case's LELR, else its one best report citation,
 * else null. `citation` stays the full stored line, which only admin screens
 * show and edit. Until every response carries `display_citation`, the full
 * line is shown, so the server and the app can go live in either order.
 *
 * ── THE LAW REPORT CITATION TOO ────────────────────────────────────────────
 * Arthur asked, Stay agreed (3 December 2026, same thread): the case page
 * and the share card also show the law report citation (NWLR, LPELR, JELR
 * ...), after the Lawexa one; on the case page each has its own copy (Arthur,
 * 13:31 the same day). The server sends no field of its
 * own for it; the full `citation` line holds every citation the case has,
 * joined by ";", so the report citation is the first of those that is not
 * Lawexa's. When the shown citation is not Lawexa's (a case with no LELR),
 * it already is the report citation, and nothing more is shown.
 */
export interface CitationFields {
  citation?: string | null;
  display_citation?: string | null;
}

export function shownCitation(fields: CitationFields | null | undefined): string | null {
  return fields?.display_citation?.trim() || fields?.citation?.trim() || null;
}

/** Lawexa's own citation: "(2026) LELR-24706 (NG-SC)", or the older "(2026) LAWEXA ELR 11797 NG CAPH". */
export function isLawexaCitation(citation: string): boolean {
  return /\bLELR\b|\bLAWEXA\s+ELR\b/i.test(citation);
}

/** The citations in a stored line, in order: "a; b" is two. */
export function citationParts(line: string | null | undefined): string[] {
  return (line ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The law report citation shown after the Lawexa one: the first citation in
 * the full line that is not Lawexa's, or null when the shown citation is not
 * Lawexa's (it is the report citation then), the server sent no
 * `display_citation`, or the case has no other.
 */
export function reportCitation(fields: CitationFields | null | undefined): string | null {
  // Without `display_citation` the whole stored line is shown already, report citations included.
  const shown = fields?.display_citation?.trim();
  if (!shown || !isLawexaCitation(shown)) return null;
  return citationParts(fields?.citation).find((part) => !isLawexaCitation(part) && part !== shown) ?? null;
}

/**
 * Both citations as one line, Lawexa's first: "(2026) LELR-24706 (NG-SC);
 * (2026) 11 NWLR (Pt. 2051) 321". The share card's og:description (the card
 * itself draws a line each).
 */
export function citationLine(shown: string | null, report: string | null): string | null {
  if (!shown) return report;
  return report ? `${shown}; ${report}` : shown;
}
