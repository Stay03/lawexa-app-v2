import { CAMPUS_NAMES, PERSONAS } from '@/lib/wrapped/copy';
import type { WrappedCampus, WrappedPersonaKey } from '@/lib/wrapped/types';
import type {
  WrappedAdminCounts,
  WrappedAdminStudent,
  WrappedAdminSummary,
  WrappedStoryFunnel,
  WrappedStudentStatus,
} from '@/types/wrapped-admin';

/**
 * The Wrapped admin page as data: the funnel, the two splits and the student
 * list's view, read from Backend's summary and student list (thread 384c,
 * e717a1af). Everything here is pure, so the page only draws.
 *
 * ── ONE FUNNEL PER STORY ───────────────────────────────────────────────────
 * Most students have the short story, which shows cards 1, 7 and 8, so one
 * funnel over both would count them at cards they never see (techlead's
 * review). Each story gets its own funnel from `reached_by_story`, and each
 * step says how many of that story's students got there, and how many of the
 * step before. A share of nothing is no share at all, so a zero base shows a
 * dash, never "0%" or "NaN%".
 *
 * ── LABELS FALL BACK TO THE KEY ───────────────────────────────────────────
 * Persona and campus keys are named from the story's own copy. A key the copy
 * does not know (a new persona, a campus spelled another way) shows as sent,
 * so a count is never dropped for want of a label.
 */

/** The story's last card. `reached` always covers 1 to this. */
export const STORY_CARDS = 8;

/** A whole percentage, or null when the base is zero. */
export function percentOf(count: number, base: number): number | null {
  if (!Number.isFinite(count) || !Number.isFinite(base) || base <= 0) return null;
  return Math.round((count / base) * 100);
}

export function percentText(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

export interface FunnelStep {
  key: string;
  label: string;
  count: number;
  /** Of the students who have a Wrapped. */
  ofHave: number | null;
  /** Of the step before; null on the first step. */
  ofPrevious: number | null;
}

/** The cards each story shows (Backend 318a345a): the short story is for students with little activity. */
export const STORY_CARD_NUMBERS: Record<string, readonly number[]> = {
  full: [1, 2, 3, 4, 5, 6, 7, 8],
  short: [1, 7, 8],
};

/** Card 8 is the share card in both Bar Finals stories; a general edition's cards are its slides, in order. */
function cardLabel(card: number, general: boolean): string {
  if (general) return `Reached slide ${card}`;
  return card === STORY_CARDS ? 'Reached the share card' : `Reached card ${card}`;
}

/**
 * have → opened → each card the story shows → finished → shared, each step
 * against the story's own `have` and the step before. `general` for a general
 * edition (Wrapped 2026), whose stories show the cards the server counted.
 */
export function storyFunnelSteps(story: string, funnel: WrappedStoryFunnel, general = false): FunnelStep[] {
  const raw: { key: string; label: string; count: number }[] = [
    { key: 'have', label: 'Have this story', count: funnel.have },
    { key: 'opened', label: 'Opened it', count: funnel.opened },
  ];
  // Bar Finals: the story's own cards. Otherwise whichever cards the server counted, in order.
  const cards =
    (general ? undefined : STORY_CARD_NUMBERS[story]) ??
    Object.keys(funnel.reached)
      .map(Number)
      .filter((card) => Number.isInteger(card) && card > 0)
      .sort((a, b) => a - b);
  for (const card of cards) {
    raw.push({ key: `card-${card}`, label: cardLabel(card, general), count: funnel.reached[String(card)] ?? 0 });
  }
  raw.push({ key: 'finished', label: 'Finished', count: funnel.finished });
  raw.push({ key: 'shared', label: 'Shared', count: funnel.shared });

  return raw.map((step, index) => ({
    ...step,
    ofHave: percentOf(step.count, funnel.have),
    ofPrevious: index === 0 ? null : percentOf(step.count, raw[index - 1].count),
  }));
}

export interface StoryFunnel {
  story: string;
  title: string;
  /** What the story is, under its title. */
  note: string;
  have: number;
  steps: FunnelStep[];
}

const STORY_NOTES: Record<string, string> = {
  full: 'All eight cards.',
  short: 'For students with little activity: cards 1, 7 and the share card.',
};

/** One funnel per story, the full story first. An edition with no per-story counts shows none. */
export function storyFunnels(summary: WrappedAdminSummary, general = false): StoryFunnel[] {
  const stories = summary.reached_by_story ?? {};
  const order = (story: string) => (story === 'full' ? 0 : story === 'short' ? 1 : 2);
  return Object.entries(stories)
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([story, funnel]) => ({
      story,
      title: `${storyLabel(story)} story`,
      // The notes describe Bar Finals' two stories; a general edition's slides vary.
      note: general ? '' : (STORY_NOTES[story] ?? ''),
      have: funnel.have,
      steps: storyFunnelSteps(story, funnel, general),
    }));
}

/** The key Backend uses for students with no campus. */
export const NO_CAMPUS = 'unknown';

export function personaLabel(key: string): string {
  return PERSONAS[key as WrappedPersonaKey]?.name ?? key;
}

export function campusLabel(key: string | null): string {
  if (!key || key === NO_CAMPUS) return 'No campus';
  return CAMPUS_NAMES[key as WrappedCampus] ?? key;
}

/** The list filters by any campus key except "unknown", which the server does not take (Backend 8ef3c301). */
export function isFilterableCampus(key: string): boolean {
  return key !== NO_CAMPUS;
}

/**
 * A student with little activity gets the short story, which shows cards 1, 7
 * and 8 (Backend 8ef3c301, Irish 32bcb65c). The funnel counts a card as
 * reached once the student is at it or past it.
 */
export function storyLabel(story: string): string {
  if (story === 'full') return 'Full';
  if (story === 'short') return 'Short';
  return story;
}

export interface SplitRow extends WrappedAdminCounts {
  key: string;
  label: string;
  openedRate: number | null;
  finishedRate: number | null;
  sharedRate: number | null;
}

/**
 * One row per persona or campus, most students first. The "no campus" row goes
 * last whatever its size: it is the remainder, not a place.
 */
export function splitRows(
  groups: Record<string, WrappedAdminCounts>,
  labelOf: (key: string) => string
): SplitRow[] {
  return Object.entries(groups)
    .map(([key, counts]) => ({
      key,
      label: labelOf(key),
      have: counts.have,
      opened: counts.opened,
      finished: counts.finished,
      shared: counts.shared,
      openedRate: percentOf(counts.opened, counts.have),
      finishedRate: percentOf(counts.finished, counts.have),
      sharedRate: percentOf(counts.shared, counts.have),
    }))
    .sort((a, b) => {
      if ((a.key === NO_CAMPUS) !== (b.key === NO_CAMPUS)) return a.key === NO_CAMPUS ? 1 : -1;
      return b.have - a.have || a.label.localeCompare(b.label);
    });
}

// ── The student list's view, kept in the URL ───────────────────────────────

export const STUDENT_STATUSES: readonly WrappedStudentStatus[] = ['opened', 'not_opened', 'finished', 'shared'];

export const STUDENT_STATUS_LABELS: Record<WrappedStudentStatus, string> = {
  opened: 'Opened',
  not_opened: 'Not opened',
  finished: 'Finished',
  shared: 'Shared',
};

export const STUDENTS_PER_PAGE = 25;

export interface StudentView {
  /** The edition's key (`?edition=`, Wrapped 2026 when absent). */
  edition: string;
  status: WrappedStudentStatus | null;
  persona: string | null;
  campus: string | null;
  search: string;
  page: number;
}

/** The view a URL asks for. Anything it cannot read falls back to "all". */
export function readStudentView(params: Pick<URLSearchParams, 'get'>): StudentView {
  const status = params.get('status');
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    edition: editionOf(params.get('edition')).key,
    status: STUDENT_STATUSES.find((value) => value === status) ?? null,
    persona: params.get('persona') || null,
    campus: params.get('campus') || null,
    search: params.get('search') ?? '',
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
}

/** The query-string keys a new search deletes, so a narrower list opens on its first page. */
export const SEARCH_RESETS: readonly string[] = ['page'];

/** A filter change: written, and the page reset. */
export function filterUpdate(
  patch: Partial<Pick<StudentView, 'status' | 'persona' | 'campus'>>
): Record<string, string | null> {
  const updates: Record<string, string | null> = { page: null };
  for (const [key, value] of Object.entries(patch)) updates[key] = value ?? null;
  return updates;
}

export const CLEAR_FILTERS: Record<string, string | null> = {
  status: null,
  persona: null,
  campus: null,
  search: null,
  page: null,
};

export function pageUpdate(page: number): Record<string, string | null> {
  return { page: page > 1 ? String(page) : null };
}

export function isFiltered(view: StudentView): boolean {
  return Boolean(view.status || view.persona || view.campus || view.search.trim());
}

/** How far a student got, in words. */
export function progressText(
  student: Pick<WrappedAdminStudent, 'first_opened_at' | 'last_card' | 'finished_at'>,
  general = false,
): string {
  if (!student.first_opened_at) return 'Not opened';
  if (student.finished_at) return 'Finished';
  if (!student.last_card) return 'Opened';
  // A general edition's story length varies with the student, so only the slide is named.
  return general ? `Slide ${student.last_card}` : `Card ${student.last_card} of ${STORY_CARDS}`;
}

const LAGOS_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "6 Nov, 13:05 WAT", or null for no time or one that does not parse. */
export function lagosTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${LAGOS_TIME.format(date)} WAT`;
}

/** The line under the page title: from when the opens are counted. */
export function trackingLine(trackingSince: string | null): string {
  const since = lagosTime(trackingSince);
  return since ? `Opens counted since ${since}. Opens before then were not recorded.` : 'No opens recorded yet.';
}

// ── Editions ───────────────────────────────────────────────────────────────

/**
 * The editions the page can show (Arthur, 2 December 2026, thread f833c285),
 * Wrapped 2026 first and by default. Both server reads take `?edition=`
 * (WrappedAnalyticsRequest checks it against config('wrapped.editions')).
 *
 * A general edition (Wrapped 2026, `builder: general` on the server) splits
 * its students by character and by track instead of persona and campus; its
 * cards are its slides in order. In a general edition the server fills a
 * student's `persona` with the character and `campus` with the track, and the
 * list's `persona` and `campus` filters read those two (Backend 21757648), so
 * the page keeps one pair of URL keys for both editions.
 */
export interface WrappedEdition {
  key: string;
  label: string;
  general: boolean;
}

export const WRAPPED_EDITIONS: readonly WrappedEdition[] = [
  { key: 'wrapped-2026', label: 'Wrapped 2026', general: true },
  { key: 'bar-finals-2026', label: 'Bar Finals 2026', general: false },
];

export const DEFAULT_EDITION = WRAPPED_EDITIONS[0];

/** The edition a URL asks for; anything else is the default. */
export function editionOf(key: string | null | undefined): WrappedEdition {
  return WRAPPED_EDITIONS.find((edition) => edition.key === key) ?? DEFAULT_EDITION;
}

/** Choosing another edition: its own list from the start, so every filter and the page go. The default leaves no key. */
export function editionUpdate(edition: string): Record<string, string | null> {
  return { ...CLEAR_FILTERS, edition: edition === DEFAULT_EDITION.key ? null : edition };
}

export interface SplitNames {
  /** The split tables' titles. */
  first: string;
  second: string;
  /** Each table's first column, and the student list's column of the same thing. */
  firstHeading: string;
  secondHeading: string;
  /** The list filters' "no filter" choice. */
  anyFirst: string;
  anySecond: string;
}

/** What the two splits and their list filters are called, by edition. */
export function splitNames(edition: WrappedEdition): SplitNames {
  return edition.general
    ? {
        first: 'By character',
        second: 'By track',
        firstHeading: 'Character',
        secondHeading: 'Track',
        anyFirst: 'Any character',
        anySecond: 'Any track',
      }
    : {
        first: 'By personality',
        second: 'By campus',
        firstHeading: 'Personality',
        secondHeading: 'Campus',
        anyFirst: 'Any personality',
        anySecond: 'Any campus',
      };
}

/** The key Backend uses for students with no character. */
export const NO_CHARACTER = 'none';

/** A general edition's character key is its name; "none" and "unknown" read as words. */
export function characterLabel(key: string | null): string {
  if (!key || key === NO_CHARACTER) return 'No character';
  return key;
}

/** The list filters by a character's name; "none" is no character, which the server does not filter by. */
export function isFilterableCharacter(key: string): boolean {
  return key !== NO_CHARACTER;
}

/** "Undergraduates" from "undergraduates", "Law school" from "law_school"; "unknown" or nothing is "No track". */
export function trackLabel(key: string | null): string {
  if (!key || key === NO_CAMPUS) return 'No track';
  const words = key.replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Bar Finals 2026" from "bar-finals-2026"; any other key as sent. */
export function editionLabel(edition: string): string {
  return WRAPPED_EDITIONS.find((known) => known.key === edition)?.label ?? edition;
}

// ── Opens per day and shares per platform (Backend 21757648) ───────────────

export interface DayOpens {
  /** A Lagos date, "2026-11-06". */
  date: string;
  opens: number;
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * First opens per day, from the first day with opens to the last, every day
 * between included. The server sends only days with opens, so a missing day
 * is a day with none. A key that is not a date is left out.
 */
export function opensPerDay(byDay: Record<string, number> | undefined): DayOpens[] {
  const dates = Object.keys(byDay ?? {})
    .filter((date) => DATE_KEY.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)))
    .sort();
  if (!byDay || dates.length === 0) return [];
  const days: DayOpens[] = [];
  const last = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`);
  for (let time = Date.parse(`${dates[0]}T00:00:00Z`); time <= last; time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    days.push({ date, opens: byDay[date] ?? 0 });
  }
  return days;
}

const DAY_LABEL = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** "6 Nov" from "2026-11-06". The date is already Lagos's, so it is read as is. */
export function dayLabel(date: string): string {
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(time) ? date : DAY_LABEL.format(new Date(time));
}

/** The share targets the Wrapped 2026 story offers (lib/wrapped26/progress.ts). */
const PLATFORM_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  x: 'X',
  linkedin: 'LinkedIn',
  save: 'Saved the image',
};

/** The card each target gets (lib/wrapped26/share-card.ts FORMAT_FOR). */
const FORMAT_LABELS: Record<string, string> = {
  story: 'Tall card',
  square: 'Square card',
  landscape: 'Wide card',
};

export function platformLabel(key: string): string {
  return PLATFORM_LABELS[key] ?? key;
}

export function formatLabel(key: string): string {
  return FORMAT_LABELS[key] ?? key;
}

export interface PlatformRow {
  key: string;
  label: string;
  count: number;
  /** Of the shares whose platform is known. */
  ofKnown: number | null;
  /** This platform's card formats, most first. */
  formats: { key: string; label: string; count: number }[];
}

export interface PlatformShares {
  rows: PlatformRow[];
  /** Shares whose platform is known: the rows' sum. */
  known: number;
  /** Every share (`totals.shares`), when more than `known`. */
  allShares: number | null;
}

/**
 * Shares per platform, most first, each with its card formats. Platforms are
 * known only from when the app began reporting them, so when every share
 * outnumbers them the page says so instead of a share that seems to vanish.
 */
export function platformShares(
  byChannel: Record<string, number>,
  byFormat: Record<string, number> | undefined,
  totalShares: number
): PlatformShares {
  const formats = new Map<string, { key: string; label: string; count: number }[]>();
  for (const [pair, count] of Object.entries(byFormat ?? {})) {
    const split = pair.indexOf(':');
    if (split <= 0) continue;
    const platform = pair.slice(0, split);
    const format = pair.slice(split + 1);
    const list = formats.get(platform) ?? [];
    list.push({ key: format, label: formatLabel(format), count });
    formats.set(platform, list);
  }
  const known = Object.values(byChannel).reduce((sum, count) => sum + count, 0);
  const rows = Object.entries(byChannel)
    .map(([key, count]) => ({
      key,
      label: platformLabel(key),
      count,
      ofKnown: percentOf(count, known),
      formats: (formats.get(key) ?? []).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { rows, known, allShares: totalShares > known ? totalShares : null };
}
