import { openingWords } from '../markdown/statute-preview';

/**
 * The sections `search_statutes` returns when the admin turns section search on
 * (Stay, 13 December 2026, thread 949ba0bb). The result then carries
 * `sections[]` and no `statutes[]`; with the switch off it is the Act list as
 * before. Each section becomes one row of the same card as an Act.
 */

export interface StatuteSection {
  statute: {
    id: number;
    slug: string;
    title: string;
    short_title: string | null;
    year: number | null;
    country: { name: string; code: string } | null;
  };
  /** "Section 54", "Article 1", "Order 3", "Third Schedule". */
  label: string;
  title: string | null;
  /** The segment `/statutes/{slug}/{path}` opens, e.g. `section-54`. */
  path: string;
  parent_context: string | null;
  /** The provision's own words, plain text, up to 1,500 characters. */
  text: string;
}

export interface SectionRow {
  key: string;
  href: string;
  title: string;
  meta: string;
  excerpt: string | null;
}

function isSection(value: unknown): value is StatuteSection {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<StatuteSection>;
  return (
    typeof item.label === 'string' &&
    typeof item.path === 'string' &&
    typeof item.statute?.slug === 'string' &&
    typeof item.statute.title === 'string'
  );
}

/** The sections in a search result, or null when it holds none. */
export function readStatuteSections(data: Record<string, unknown>): StatuteSection[] | null {
  if (!Array.isArray(data.sections)) return null;
  const sections = data.sections.filter(isSection);
  return sections.length > 0 ? sections : null;
}

/** One section as the card's row: "Section 54: heading", the Act and Part, the opening words. */
export function sectionRow(section: StatuteSection): SectionRow {
  const act = section.statute.short_title?.trim() || section.statute.title;
  return {
    key: `${section.statute.slug}/${section.path}`,
    href: `/statutes/${section.statute.slug}/${section.path}`,
    title: section.title ? `${section.label}: ${section.title}` : section.label,
    meta: [act, section.parent_context].filter(Boolean).join(' · '),
    excerpt: openingWords(section.text),
  };
}
