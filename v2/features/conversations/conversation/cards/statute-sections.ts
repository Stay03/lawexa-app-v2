import { openingWords } from '../markdown/statute-preview';
import { sectionKey } from './cited-sections';

/**
 * The provisions `search_statutes` returns when the admin turns section search
 * on (Stay, 13 December 2026, thread 949ba0bb; shape from Backend, section
 * search part 5, 14 December 2026). The result then carries `provisions[]`
 * and no `statutes[]`; with the switch off, or a search by filters alone, it
 * is the Act list as before. Each provision the answer cites becomes one row
 * of the same card as an Act (cited-sections.ts).
 */

export interface StatuteProvision {
  statute_id: number;
  statute_title: string;
  statute_slug: string;
  year: number | null;
  country_code: string | null;
  node_id: number;
  /** "section", "article", "rule", "regulation", "schedule", "part"… */
  node_type: string;
  number: string | null;
  heading: string | null;
  /** The Part and Chapter titles above it, joined with " > "; may be "". */
  path: string;
  /** About 1,500 characters around the matched words; may start or end with "…". */
  text: string;
  /** The section's page, or the Act's page with `#akn-{eId}` for a provision with no page of its own. */
  link: string;
}

export interface SectionRow {
  key: string;
  href: string;
  title: string;
  meta: string;
  excerpt: string | null;
}

function isProvision(value: unknown): value is StatuteProvision {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<StatuteProvision>;
  return (
    typeof item.statute_slug === 'string' &&
    typeof item.statute_title === 'string' &&
    typeof item.node_id === 'number' &&
    typeof item.node_type === 'string' &&
    typeof item.link === 'string' &&
    // sectionRow trims the path and reads the text, so a row without them
    // would crash the chat screen (Techlead, 14 December 2026): it is skipped.
    typeof item.path === 'string' &&
    typeof item.text === 'string'
  );
}

/** The provisions in a search result, or null when it holds none. */
export function readStatuteProvisions(data: Record<string, unknown>): StatuteProvision[] | null {
  if (!Array.isArray(data.provisions)) return null;
  const provisions = data.provisions.filter(isProvision);
  return provisions.length > 0 ? provisions : null;
}

/**
 * The in-app address of a provision's link: its path and `#akn-` fragment on a
 * Lawexa host, so the row opens in this app at the spot; the Act's page for
 * anything else.
 */
function provisionHref(provision: StatuteProvision): string {
  const actPage = `/statutes/${provision.statute_slug}`;
  try {
    const url = new URL(provision.link);
    const lawexa = url.hostname === 'lawexa.com' || url.hostname.endsWith('.lawexa.com');
    return lawexa && url.pathname.startsWith('/statutes/') ? `${url.pathname}${url.hash}` : actPage;
  } catch {
    return actPage;
  }
}

/** "Section 24", "Article 1", "Schedule"; the number left off when it has none. */
function provisionLabel(provision: StatuteProvision): string {
  const kind = provision.node_type.trim();
  const word = kind ? kind[0].toUpperCase() + kind.slice(1) : 'Provision';
  const number = provision.number?.trim();
  return number ? `${word} ${number}` : word;
}

/** One provision as the card's row: "Section 24: Cyberstalking", the Act and Part, the opening words. */
export function sectionRow(provision: StatuteProvision): SectionRow {
  const label = provisionLabel(provision);
  const heading = provision.heading?.trim();
  return {
    key: `${provision.statute_slug}/${provision.node_id}`,
    href: provisionHref(provision),
    title: heading ? `${label}: ${heading}` : label,
    meta: [provision.statute_title, provision.path.trim()].filter(Boolean).join(' · '),
    excerpt: openingWords(provision.text),
  };
}

/**
 * The provisions the answer cites, in the search's rank order: a provision whose
 * link matches one of the answer's section links. None cited, none shown.
 */
export function citedProvisions(
  provisions: readonly StatuteProvision[],
  cited: readonly string[],
): StatuteProvision[] {
  if (cited.length === 0) return [];
  const wanted = new Set(cited);
  return provisions.filter((provision) => {
    const key = sectionKey(provision.link);
    return key !== null && wanted.has(key);
  });
}
