/**
 * The citation a user sees for a case (Stay, 30 November 2026, thread
 * 95471daa: users see only Lawexa's LELR citation). The server sends it as
 * `display_citation`: the case's LELR, else its one best report citation,
 * else null. `citation` stays the full stored line, which only admin screens
 * show and edit. Until every response carries `display_citation`, the full
 * line is shown, so the server and the app can go live in either order.
 */
export interface CitationFields {
  citation?: string | null;
  display_citation?: string | null;
}

export function shownCitation(fields: CitationFields | null | undefined): string | null {
  return fields?.display_citation?.trim() || fields?.citation?.trim() || null;
}
