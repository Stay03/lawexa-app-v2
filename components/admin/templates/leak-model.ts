import type {
  AdminTemplateBulkApproveResult,
  AdminTemplateLeakFilter,
  AdminTemplateLeakStatus,
  AdminTemplateReadingReport,
} from '@/types/admin-templates';

/**
 * The leak check and the proposed rewrite, for admins (Backend's
 * template-structural API, 25 November 2026). A template made from a real
 * document can still carry its facts: names, amounts, the story of the case.
 * Lawexa checks for them, and for a template already in use it can propose a
 * rewrite that waits for an admin's Approve or Reject. Kept pure, so the
 * rules are tested without a page.
 */

export const LEAK_LABELS: Record<AdminTemplateLeakStatus, string> = {
  passed: 'Passed',
  flagged: 'Flagged',
  unchecked: 'Not checked',
};

/** The list's leak filter, in its order: problems first. */
export const LEAK_FILTERS: readonly { value: AdminTemplateLeakFilter; label: string }[] = [
  { value: 'flagged', label: 'Flagged' },
  { value: 'unchecked', label: 'Not checked' },
  { value: 'passed', label: 'Passed' },
  { value: 'none', label: 'Never checked' },
];

/** A leak status from the server, or `null` for one the app does not know (so the row says nothing rather than something wrong). */
export function leakStatusOf(value: unknown): AdminTemplateLeakStatus | null {
  return value === 'passed' || value === 'flagged' || value === 'unchecked' ? value : null;
}

/** The text as Backend numbers it: blocks split at blank lines, the first one paragraph 1. */
export function paragraphsOf(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n(?:[ \t]*\n)+/)
    .map((paragraph) => paragraph.replace(/^\n+|\n+$/g, ''))
    .filter((paragraph) => paragraph.trim() !== '');
}

export interface ParagraphMarks {
  /** Facts left in this paragraph, each with the words and the check that found them. */
  leftovers: { text: string; foundBy: string }[];
  /** The paragraph tells the original case's story. */
  story: boolean;
}

/** Each paragraph's marks from the leak check, by paragraph number; a paragraph with none is absent. */
export function leakMarks(report: Pick<AdminTemplateReadingReport, 'leak'> | null | undefined): Map<number, ParagraphMarks> {
  const marks = new Map<number, ParagraphMarks>();
  if (!report) return marks;
  const at = (paragraph: number) => {
    const entry = marks.get(paragraph) ?? { leftovers: [], story: false };
    marks.set(paragraph, entry);
    return entry;
  };
  for (const leftover of report.leak.leftovers) {
    if (typeof leftover.paragraph === 'number') at(leftover.paragraph).leftovers.push({ text: leftover.text, foundBy: leftover.found_by });
  }
  for (const paragraph of report.leak.story_paragraphs) at(paragraph).story = true;
  return marks;
}

/** Facts the review found without a usable paragraph number: listed apart, since they cannot be marked in place. */
export function unplacedLeftovers(report: Pick<AdminTemplateReadingReport, 'leak'> | null | undefined): { text: string; foundBy: string }[] {
  if (!report) return [];
  return report.leak.leftovers
    .filter((leftover) => typeof leftover.paragraph !== 'number')
    .map((leftover) => ({ text: leftover.text, foundBy: leftover.found_by }));
}

/** Which check found a fact (Backend, 25 November 2026); an unknown one reads as its own words. */
export function foundByLabel(value: string): string {
  if (value === 'listed_detail') return 'Missed blank';
  if (value === 'review') return 'Found in review';
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Check';
}

/**
 * Why approving a rewrite was refused: Backend's 422 names it in its errors
 * key. `stale`: the text was edited after the rewrite was made (only Reject is
 * left); `missing`: nothing waits any more.
 */
export function proposalRefusal(errors: Record<string, unknown> | null | undefined): 'stale' | 'missing' | null {
  if (!errors) return null;
  if ('proposal_stale' in errors) return 'stale';
  if ('proposal_missing' in errors) return 'missing';
  return null;
}

/** The sentence for a refused approve, from Backend's own message under its code when it sent one. */
export function proposalRefusalLine(kind: 'stale' | 'missing', errors: Record<string, unknown> | null | undefined): string {
  const raw = errors?.[kind === 'stale' ? 'proposal_stale' : 'proposal_missing'];
  const said = Array.isArray(raw) ? raw.find((item) => typeof item === 'string') : typeof raw === 'string' ? raw : null;
  if (said) return String(said);
  return kind === 'stale'
    ? 'The text was edited after this rewrite was made, so it cannot replace it. Reject the rewrite.'
    : 'No rewrite waits for this template any more.';
}

/**
 * A paragraph cut at the leftover words, so each can be marked. Matches ignore
 * case; words not found in the paragraph are left out (the list beside it
 * still names them).
 */
export function leftoverSegments(paragraph: string, leftovers: readonly string[]): { text: string; leftover: boolean }[] {
  const ranges: [number, number][] = [];
  const lower = paragraph.toLowerCase();
  for (const words of leftovers) {
    const needle = words.trim().toLowerCase();
    if (!needle) continue;
    let from = lower.indexOf(needle);
    while (from !== -1) {
      ranges.push([from, from + needle.length]);
      from = lower.indexOf(needle, from + needle.length);
    }
  }
  if (ranges.length === 0) return [{ text: paragraph, leftover: false }];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  const segments: { text: string; leftover: boolean }[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    if (start > at) segments.push({ text: paragraph.slice(at, start), leftover: false });
    segments.push({ text: paragraph.slice(start, end), leftover: true });
    at = end;
  }
  if (at < paragraph.length) segments.push({ text: paragraph.slice(at), leftover: false });
  return segments;
}

/** "Copied word for word: 12% (limit 20%)", or `null` when the check could not measure it. */
export function verbatimLine(report: Pick<AdminTemplateReadingReport, 'leak'>): string | null {
  const { verbatim_percent: percent, verbatim_limit_percent: limit } = report.leak;
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  return `Copied word for word: ${Math.round(percent)}% (limit ${Math.round(limit)}%)`;
}

/** The check's one-line result for the head of the leak view. */
export function leakSummary(status: AdminTemplateLeakStatus | null, report: Pick<AdminTemplateReadingReport, 'leak'> | null | undefined): string {
  if (!report || !report.leak.checked || status === 'unchecked') return 'The leak check has not run on this text.';
  const facts = report.leak.leftovers.length;
  const story = report.leak.story_paragraphs.length;
  if (status === 'passed' || (facts === 0 && story === 0)) return 'No facts from the original document were found.';
  const parts = [
    facts > 0 ? `${facts} ${facts === 1 ? 'fact' : 'facts'} left in` : null,
    story > 0 ? `${story} ${story === 1 ? 'paragraph tells' : 'paragraphs tell'} the original case` : null,
  ].filter(Boolean);
  return `${parts.join('; ')}.`;
}

/** One row of the side-by-side view: the live paragraph and the proposed one, or one side empty when added or removed. */
export interface CompareRow {
  live: string | null;
  proposed: string | null;
  /** The two sides differ (an added or removed paragraph counts). */
  changed: boolean;
}

/**
 * The live text and the proposal, paragraph by paragraph. Unchanged
 * paragraphs line up; a changed one sits beside its replacement; an added or
 * removed one has an empty side. A longest-common-run of equal paragraphs
 * pairs them, then the paragraphs between two equal ones pair in order.
 */
export function compareRows(liveText: string, proposedText: string): CompareRow[] {
  const a = paragraphsOf(liveText);
  const b = paragraphsOf(proposedText);
  const same = (x: string, y: string) => x.trim() === y.trim();
  // lengths[i][j]: the longest run of equal paragraphs in a[i..] and b[j..].
  const lengths: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i][j] = same(a[i], b[j]) ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const rows: CompareRow[] = [];
  let pendingA: string[] = [];
  let pendingB: string[] = [];
  const flush = () => {
    const pairs = Math.max(pendingA.length, pendingB.length);
    for (let k = 0; k < pairs; k += 1) rows.push({ live: pendingA[k] ?? null, proposed: pendingB[k] ?? null, changed: true });
    pendingA = [];
    pendingB = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      flush();
      rows.push({ live: a[i], proposed: b[j], changed: false });
      i += 1;
      j += 1;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      pendingA.push(a[i]);
      i += 1;
    } else {
      pendingB.push(b[j]);
      j += 1;
    }
  }
  pendingA.push(...a.slice(i));
  pendingB.push(...b.slice(j));
  flush();
  return rows;
}

/** "4 of 31 paragraphs change", or that nothing changes. */
export function changesLine(rows: readonly CompareRow[]): string {
  const changed = rows.filter((row) => row.changed).length;
  if (changed === 0) return 'The proposal is the same text.';
  return `${changed} of ${rows.length} ${rows.length === 1 ? 'paragraph changes' : 'paragraphs change'}`;
}

/** Bulk approve's leak hold, said after the counts: "4 held for a leak review". */
export function leakHoldLine(result: Pick<AdminTemplateBulkApproveResult, 'held_for_leak_review'>): string | null {
  const held = result.held_for_leak_review ?? 0;
  return held > 0 ? `${held} held for a leak review (flagged or not checked). Open them from the Leak check filter.` : null;
}
