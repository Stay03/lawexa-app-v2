/**
 * Lawexa Wrapped's admin numbers: the two admin reads of Backend's view
 * tracking contract (thread 384c, e717a1af, 6 November 2026). The app reports
 * each step of a student's story (open, each card, the finish, a share) and
 * the server keeps it forward only, so these counts only ever grow. Opens
 * before the tracking went live were never recorded: `tracking_since` says
 * from when the counts run.
 */

/** One group's counts: everyone, a persona, or a campus. */
export interface WrappedAdminCounts {
  have: number;
  opened: number;
  finished: number;
  shared: number;
}

export interface WrappedAdminTotals extends WrappedAdminCounts {
  /** Every share, so one student sharing twice counts twice. `shared` counts students. */
  shares: number;
  /** Students sent the phone notification about Wrapped. */
  notified: number;
  /** Students with Hide from Wrapped on. Their record is gone, so they are not in `have`. */
  hidden: number;
  /** Non-guest sign-ups through this edition's share links (every edition's before Backend 21757648). */
  share_signups: number;
}

/**
 * One story's funnel counts (Backend 318a345a). `reached` covers only the
 * cards that story shows, over that story's students only: the full story
 * 1 to 8, the short story 1, 7 and 8.
 */
export interface WrappedStoryFunnel {
  have: number;
  opened: number;
  reached: Record<string, number>;
  /** Students of this story who finished it, and who shared (Backend 92295bc1). */
  finished: number;
  shared: number;
}

/** `GET /admin/wrapped/summary` */
export interface WrappedAdminSummary {
  edition: string;
  totals: WrappedAdminTotals;
  /**
   * How many reached at least card n, over both stories. Kept by the server for
   * compatibility; the page draws `reached_by_story`, since short-story students
   * never see cards 2 to 6.
   */
  reached: Record<string, number>;
  /** Keyed by story ("full", "short"), as a student's `story`. */
  reached_by_story?: Record<string, WrappedStoryFunnel>;
  /** Keyed by persona key (`section_quoter` ...). */
  by_persona: Record<string, WrappedAdminCounts>;
  /** Keyed by campus; `unknown` holds students with no campus. */
  by_campus: Record<string, WrappedAdminCounts>;
  /** The first open ever recorded, or null before any. */
  tracking_since: string | null;
  /**
   * First opens per Lagos date ("2026-11-06"), sorted by date. Only days with
   * opens appear. Absent before Backend 21757648.
   */
  opens_by_day?: Record<string, number>;
  /**
   * Shares per platform ("whatsapp", "save" ...), most first. Counted only
   * since the app began reporting platforms, so they can add up to less than
   * `totals.shares`.
   */
  shares_by_channel?: Record<string, number>;
  /** Shares per platform and card format ("whatsapp:story"), most first. */
  shares_by_format?: Record<string, number>;
}

export type WrappedStudentStatus = 'opened' | 'not_opened' | 'finished' | 'shared';

export interface WrappedAdminStudent {
  user_id: number;
  /** The admin user page's key (`/admin/users/{uuid}`). Asked of Backend in 384c; a row without it has no link. */
  user_uuid?: string | null;
  name: string;
  email: string;
  /** Bar Finals: the persona key. A general edition: the character's name (Backend 21757648). */
  persona: string | null;
  /** Bar Finals: the campus. A general edition: the track ("undergraduates"). */
  campus: string | null;
  story: string | null;
  /** A general edition's character name, the same as `persona`; null in Bar Finals. */
  character?: string | null;
  /** A general edition's track, the same as `campus`; null in Bar Finals. */
  track?: string | null;
  first_opened_at: string | null;
  last_seen_at: string | null;
  /** The furthest card reached, 1 to 8, or null before an open. */
  last_card: number | null;
  finished_at: string | null;
  shared_at: string | null;
  share_count: number;
  share_signups: number;
}

export interface WrappedAdminStudentPage {
  students: WrappedAdminStudent[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
}

/** `GET /admin/wrapped/students` filters. Empty values are left out of the request. */
export interface WrappedAdminStudentQuery {
  /** The edition's key, always sent (the server's own default is Bar Finals 2026). */
  edition: string;
  status: WrappedStudentStatus | null;
  persona: string | null;
  campus: string | null;
  search: string;
  page: number;
  per_page: number;
}
