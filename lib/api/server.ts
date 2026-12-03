import { getApiUrl } from '@/lib/constants/seo';
import type {
  PublicQuizGameResults,
  PublicQuizPodiumRow,
} from '@/types/channel-quiz';
import type { StatuteStatus } from '@/types/statute';
import { reportCitation, shownCitation } from '@/lib/utils/display-citation';

/**
 * How long a read for a share card or a page's tags may take. A link preview
 * fetcher gives up after a few seconds of its own; past this the read is
 * abandoned and the card falls back (never kept: `no-store`), so a slow API
 * costs one plain card, not a hung unfurl (Techlead's review, 2 Dec 2026).
 */
export const CARD_READ_TIMEOUT_MS = 4000;

/*
 * NO CACHING FOR A READ THAT CAN TURN PRIVATE (Lucy's live check, 2 December
 * 2026, thread 44c7dd83: a chat un-shared at 04:43 still unfurled with its
 * title at 04:55). A chat, a radar report, a quiz, an invite link and a quiz
 * challenge can stop being public at any moment, and a revalidated fetch kept
 * serving the last public answer: the 404 that followed never replaced it.
 * These reads are `cache: 'no-store'`, so the next unfurl after un-sharing
 * shows the private card. Cases and statutes are a public catalogue and keep
 * their windows. A chat's 404 is still remembered for a minute (the miss
 * list), which only ever errs towards private.
 */

export interface SeoMeta {
  title: string;
  description: string;
  canonical: string;
}

/**
 * Lightweight conversation data returned by the public SEO endpoint.
 * Does not include messages — only metadata needed for SEO tags and OG images.
 */
export interface ConversationMetadata {
  id: string;
  title: string;
  messages_count: number;
  views_count?: number;
  author?: { name: string };
  agent?: { name: string; slug: string };
  meta: SeoMeta;
}

/** How long a 404 from the public conversation route is remembered. */
export const CONVERSATION_MISS_TTL_MS = 60 * 1000;

/** The most ids remembered at once; past it the oldest is forgotten. */
export const CONVERSATION_MISS_LIMIT = 500;

/**
 * Ids the public route answered 404 for, with when that answer expires.
 *
 * WHY (17 October 2026). Every chat in a Space is private, so this route can
 * only answer 404 for it, and the 404 is not kept by `revalidate`. A Space's
 * list prefetches each chat row's `/c/{id}`, and each prefetch runs
 * `generateMetadata`, so every Space open asked the backend once per chat row
 * for an answer that never changes (4 reads per open, the same 4 again 11 s
 * later, on a local trace). Only a 404 is remembered: a 200 is never kept
 * (`no-store` since 2 December 2026: a chat un-shared must lose its card at
 * once), and a refusal or a failure is asked again next time.
 */
const conversationMisses = new Map<string, number>();

/** Empties the remembered 404s. For tests. */
export function forgetConversationMisses(): void {
  conversationMisses.clear();
}

function isRememberedMiss(conversationId: string): boolean {
  const expiresAt = conversationMisses.get(conversationId);
  if (expiresAt === undefined) {
    return false;
  }
  if (expiresAt > Date.now()) {
    return true;
  }
  conversationMisses.delete(conversationId);
  return false;
}

function rememberMiss(conversationId: string): void {
  conversationMisses.delete(conversationId);
  if (conversationMisses.size >= CONVERSATION_MISS_LIMIT) {
    const oldest = conversationMisses.keys().next().value;
    if (oldest !== undefined) {
      conversationMisses.delete(oldest);
    }
  }
  conversationMisses.set(conversationId, Date.now() + CONVERSATION_MISS_TTL_MS);
}

/**
 * Server-side conversation fetcher for metadata generation.
 * Uses the public SEO endpoint — no authentication required.
 * Returns null for private, archived, or non-existent conversations (404),
 * and remembers that 404 for {@link CONVERSATION_MISS_TTL_MS}.
 */
export async function fetchConversationForMetadata(
  conversationId: string
): Promise<ConversationMetadata | null> {
  if (isRememberedMiss(conversationId)) {
    return null;
  }

  const apiUrl = getApiUrl();

  try {
    const response = await fetch(`${apiUrl}/api/public/conversations/${conversationId}`, {
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status === 404) {
      rememberMiss(conversationId);
      return null;
    }

    if (!response.ok) {
      return null;
    }

    const json = await response.json();

    if (!json.success || !json.data) {
      return null;
    }

    return json.data as ConversationMetadata;
  } catch {
    return null;
  }
}

/** The case fields `generateMetadata` and the OG card actually use. */
export interface CaseMetadata {
  title: string;
  displayTitle: string;
  citation: string | null;
  /** The LELR citation alone, for the share card (Stay: cards show display_citation only). */
  displayCitation: string | null;
  /** The law report citation the share card shows after it (thread 95471daa), or null. */
  reportCitation: string | null;
  court: string | null;
  country: string | null;
  judgmentDate: string | null;
  summary: string;
}

/** Collapse HTML-ish text to a plain single-line blurb, capped for a card. */
function toBlurb(value: string | null | undefined, max: number): string {
  if (!value) return '';
  const text = value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '').trimEnd()}…`;
}

/** The fields of `GET /api/public/cases/{slug}` the metadata reads. */
interface PublicCaseFields {
  title: string;
  display_title?: string | null;
  citation?: string | null;
  display_citation?: string | null;
  court?: { name?: string | null } | null;
  country?: { name?: string | null } | null;
  judgment_date?: string | null;
  principles?: string | null;
  excerpt?: string | null;
}

/**
 * The metadata for one case from the public route's answer, or `null` for
 * anything that is not a readable case. Pure, so it is tested without a server.
 *
 * The route also sends a `meta` block (an SEO title and description). It is
 * NOT used, so the page title stays the case's display title, as it is today:
 * the read this replaces returned no `meta`, `meta.title` appends the
 * citation, and on some cases it names the wrong parties (6 Oct 2026:
 * Nwadike v Ibekwe's reads "Ibekwe v Anaclc"). Adopting it is a separate
 * decision.
 */
export function caseMetadataFrom(answer: unknown): CaseMetadata | null {
  const envelope = answer as { success?: boolean; data?: PublicCaseFields | null } | null;
  const data = envelope?.data;
  if (!envelope?.success || !data?.title) return null;
  return {
    title: data.title,
    displayTitle: data.display_title || data.title,
    citation: shownCitation(data),
    displayCitation: data.display_citation?.trim() || null,
    reportCitation: reportCitation(data),
    court: data.court?.name ?? null,
    country: data.country?.name ?? null,
    judgmentDate: data.judgment_date ?? null,
    // The holding is the most useful one-line description of a case; the
    // opening of the judgment is the honest fallback when it is absent.
    summary: toBlurb(data.principles || data.excerpt, 300),
  };
}

/**
 * Server-side case fetcher for metadata generation — the case page's `<head>`
 * tags and its OG card both read through this one function, so an unfurl and the
 * tags beside it can never disagree.
 *
 * THE PUBLIC ROUTE, `GET /api/public/cases/{slug}`, built for the server
 * renderer (`throttle:120,1`). It used to read `GET /api/cases/{slug}`
 * without a session, which spends the GUEST content throttle of this server's
 * address: 10 a minute and 200 an hour, shared by every page render, link
 * preview and router prefetch on the server. When that bucket emptied, case
 * pages fell back to the site-wide title and card (backend cba8cc21,
 * 6 October 2026). The public route records no view either.
 *
 * DELIBERATELY UNAUTHENTICATED, and revalidated for five minutes. Both follow
 * from who it is for: the reader of a pasted link is a crawler or a signed-out
 * stranger, so the only metadata worth emitting is the metadata everyone can
 * see. Sending no token also makes the response identical for every caller,
 * which is what makes it legal to put in Next's SHARED data cache — a per-user
 * response cached across users would be a privacy defect, so this must never
 * grow an `Authorization` header.
 *
 * It lives here beside `fetchConversationForMetadata` rather than under `v2/`
 * because the OG route (`app/api/og/cases/[slug]`) is outside the v2 tree and
 * the import boundary forbids it reaching in — and because this is exactly what
 * this module is: the shared server data layer for metadata.
 *
 * Returns `null` for anything that is not a readable case — 404, 429, a network
 * failure — so callers fall back to the site-wide card rather than emitting a
 * broken one.
 */
export async function fetchCaseForMetadata(
  slug: string
): Promise<CaseMetadata | null> {
  const apiUrl = getApiUrl().replace(/\/$/, '');

  try {
    const response = await fetch(
      `${apiUrl}/api/public/cases/${encodeURIComponent(slug)}`,
      {
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
        // Bounded: a hung upstream must not stall `generateMetadata` (and with
        // it the whole page render) — the card degrades to the site default.
        signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      return null;
    }

    return caseMetadataFrom(await response.json());
  } catch {
    return null;
  }
}

/** One case in the sitemap: the slug and when it last changed. */
export interface CaseSitemapEntry {
  slug: string;
  lastModified: string;
}

/**
 * The page size and page count the case sitemap enumerates.
 *
 * THE CAP IS REAL AND IS STATED, not hidden. `GET /cases` is a reader-facing
 * paginated list, not a sitemap index, so enumerating the whole library means
 * one request per page — and an unbounded loop at build time would turn a slow
 * or large library into a failed deploy. 20 pages of 100 covers the 2,000
 * most-recently-listed cases; beyond that, cases are simply absent from the
 * sitemap (they remain reachable and indexable through the library and through
 * links).
 *
 * The fix is a backend one — a slug + `updated_at` index endpoint — and it is
 * requested in `docs/v2-docs/backend-ask-2026-07-25-cases-read-endpoints.md`.
 */
const SITEMAP_PER_PAGE = 100;
const SITEMAP_MAX_PAGES = 20;

/**
 * Enumerate cases for `sitemap.xml`.
 *
 * ⚠️ THIS RETURNS NOTHING TODAY, AND THAT IS AN API FACT RATHER THAN A BUG HERE.
 * Measured against prod on July 25, 2026: `GET /api/cases` answers **401
 * Unauthenticated** without a bearer token. A sitemap is fetched by crawlers and
 * generated at build time — no user, no token in either case — so the walk below
 * stops on its first response and the sitemap ships with its eight static routes
 * and no case entries. Confirmed by reading the built `sitemap.xml`.
 *
 * It is KEPT rather than deleted because it is correct the day the endpoint
 * allows it, and the cost while blocked is one 401 per day (the loop breaks on
 * the first non-ok response). Deleting it and rediscovering the requirement
 * later is how a phase objective quietly goes missing.
 *
 * WHAT UNBLOCKS IT: a no-login read listing `slug` + a last-changed date for
 * every published case. Question 3 in the backend ask named above.
 *
 * NEVER THROWS. `sitemap.ts` runs at build time; an upstream failure must
 * degrade to the static route list rather than fail the build, so every error
 * ends the walk and returns whatever was gathered.
 */
export async function fetchCaseSitemapEntries(): Promise<CaseSitemapEntry[]> {
  const apiUrl = getApiUrl().replace(/\/$/, '');
  const entries: CaseSitemapEntry[] = [];

  for (let page = 1; page <= SITEMAP_MAX_PAGES; page += 1) {
    try {
      const response = await fetch(
        `${apiUrl}/api/cases?page=${page}&per_page=${SITEMAP_PER_PAGE}`,
        {
          headers: { Accept: 'application/json' },
          next: { revalidate: 86400 },
        }
      );
      if (!response.ok) break;

      const json = (await response.json()) as {
        data?: { slug: string; judgment_date?: string | null }[];
        pagination?: { current_page: number; last_page: number };
      };
      const rows = json?.data ?? [];
      if (rows.length === 0) break;

      for (const row of rows) {
        if (!row?.slug) continue;
        entries.push({
          // The list payload carries no `updated_at`, so the judgment date is
          // the honest stand-in — it is at least a real date about this case,
          // where "now" would tell a crawler every case changed on every build.
          slug: row.slug,
          lastModified: row.judgment_date ?? '',
        });
      }

      const pagination = json?.pagination;
      if (!pagination || pagination.current_page >= pagination.last_page) break;
    } catch {
      break;
    }
  }

  return entries;
}

/** The statute fields `generateMetadata` and the OG card actually use. */
export interface StatuteMetadata {
  title: string;
  /** The designation ("Act 459"), only when it adds to the title. */
  shortTitle: string | null;
  country: string | null;
  year: number;
  status: StatuteStatus;
  /** AKN document type, e.g. `"act"` — lowercase as the API ships it. */
  documentType: string | null;
  /** The kind of law ("Rules", "Order"), or `null` from a server without it. */
  kind: string | null;
  /** One-line description material, already collapsed and capped. */
  summary: string;
  /** The backend's SEO block. `canonical` is NEVER used — ours wins. */
  meta: SeoMeta | null;
}

/**
 * The public statute summary, as `GET /api/public/statutes/{slug}` ships it
 * (verified against prod, August 2, 2026). Deliberately never the document
 * text — the endpoint exists so crawlers can read a card, not the statute.
 */
interface PublicStatuteSummary {
  title: string;
  short_title: string | null;
  slug: string;
  year: number;
  status: StatuteStatus;
  status_label: string;
  document_type: string | null;
  kind?: string | null;
  country: { name: string; code: string } | null;
  description: string | null;
  meta: SeoMeta | null;
}

/**
 * Server-side statute fetcher for metadata generation — the statute page's
 * `<head>` tags and its OG card both read through this one function, so an
 * unfurl and the tags beside it can never disagree, and the pair costs one
 * upstream request rather than two (same URL, same options, one shared data
 * cache entry).
 *
 * DELIBERATELY UNAUTHENTICATED — the cases argument, verbatim: the response is
 * identical for every caller, which is what makes it legal to put in Next's
 * SHARED data cache, so this must never grow an `Authorization` header.
 *
 * REVALIDATED DAILY, and the window is load-bearing rather than taste: the
 * whole `/api/public/*` group is rate-limited to 60 requests/min per IP, and
 * our server is one IP. At `revalidate: 86400` each statute costs at most one
 * upstream request per day, shared by the tags and the card — ~1,004 statutes
 * ≈ 0.7 requests/min even if a crawler sweeps the entire catalog cold. A 429
 * during such a sweep returns `null` here, that render falls back to the
 * site-default card, and the next successful read caches for a day.
 *
 * Returns `null` for anything that is not a readable statute — 404, 429, a
 * network failure — so callers fall back to the site-wide card rather than
 * emitting a broken one.
 */
export async function fetchStatuteForMetadata(
  slug: string
): Promise<StatuteMetadata | null> {
  const apiUrl = getApiUrl().replace(/\/$/, '');

  try {
    const response = await fetch(
      `${apiUrl}/api/public/statutes/${encodeURIComponent(slug)}`,
      {
        headers: { Accept: 'application/json' },
        next: { revalidate: 86400 },
        // Bounded: a hung upstream must not stall `generateMetadata` or the OG
        // route — the card degrades to the site default.
        signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      success?: boolean;
      data?: PublicStatuteSummary | null;
    };
    const data = json?.data;

    if (!json?.success || !data) {
      return null;
    }

    return {
      title: data.title,
      shortTitle:
        data.short_title && data.short_title !== data.title
          ? data.short_title
          : null,
      country: data.country?.name ?? null,
      year: data.year,
      status: data.status,
      documentType: data.document_type ?? null,
      kind: data.kind?.trim() || null,
      summary: toBlurb(data.description, 300),
      meta: data.meta ?? null,
    };
  } catch {
    return null;
  }
}

/** One statute in the sitemap: the slug and when it last changed. */
export interface StatuteSitemapEntry {
  slug: string;
  lastModified: string;
}

/**
 * The page size and page count the statute sitemap enumerates.
 *
 * Unlike the cases walk above, this one reads a REAL sitemap feed:
 * `GET /api/public/statutes` returns only `slug` + `updated_at` per row, no
 * token, `per_page` up to 1000. The catalog is ~1,004 statutes (measured
 * August 2, 2026), so the whole walk is two requests; five pages of 1,000 is
 * generous headroom before a statute could fall off the sitemap, and it keeps
 * the loop bounded the same way the cases walk is — an unbounded loop at
 * build time turns a misbehaving upstream into a failed deploy.
 */
const STATUTE_SITEMAP_PER_PAGE = 1000;
const STATUTE_SITEMAP_MAX_PAGES = 5;

/**
 * Enumerate statutes for `sitemap.xml`.
 *
 * LIVE, unlike `fetchCaseSitemapEntries` — the public feed shipped August 2,
 * 2026 and answers without a token. `updated_at` reflects body edits too
 * (confirmed with the backend), so it is an honest `lastmod` as-is.
 *
 * Revalidated daily: at most `STATUTE_SITEMAP_MAX_PAGES` (5) upstream requests
 * per day against the 60/min public-group rate limit — noise.
 *
 * NEVER THROWS. `sitemap.ts` runs at build time; an upstream failure must
 * degrade to whatever was gathered rather than fail the build, so every error
 * (including a 429 from the shared rate limit) ends the walk.
 */
export async function fetchStatuteSitemapEntries(): Promise<StatuteSitemapEntry[]> {
  const apiUrl = getApiUrl().replace(/\/$/, '');
  const entries: StatuteSitemapEntry[] = [];

  for (let page = 1; page <= STATUTE_SITEMAP_MAX_PAGES; page += 1) {
    try {
      const response = await fetch(
        `${apiUrl}/api/public/statutes?page=${page}&per_page=${STATUTE_SITEMAP_PER_PAGE}`,
        {
          headers: { Accept: 'application/json' },
          next: { revalidate: 86400 },
        }
      );
      if (!response.ok) break;

      const json = (await response.json()) as {
        data?: { slug?: string; updated_at?: string | null }[];
        pagination?: { current_page: number; last_page: number };
      };
      const rows = json?.data ?? [];
      if (rows.length === 0) break;

      for (const row of rows) {
        if (!row?.slug) continue;
        entries.push({ slug: row.slug, lastModified: row.updated_at ?? '' });
      }

      const pagination = json?.pagination;
      if (!pagination || pagination.current_page >= pagination.last_page) break;
    } catch {
      break;
    }
  }

  return entries;
}

/**
 * Lightweight shared-scan data for metadata generation — only the fields the
 * OG/SEO tags need. The public endpoint returns the trimmed reader shape.
 */
export interface ScanMetadata {
  title: string | null;
  report: string | null;
  radar: { uuid: string; name: string } | null;
}

/**
 * Server-side scan fetcher for metadata generation.
 * Uses the public (no-auth) endpoint — returns null for private / unknown
 * scans (404), so private reports fall back to the default site card.
 */
export async function fetchScanForMetadata(
  radarUuid: string,
  scanUuid: string
): Promise<ScanMetadata | null> {
  const apiUrl = getApiUrl();

  try {
    const response = await fetch(
      `${apiUrl}/api/public/radars/${radarUuid}/scans/${scanUuid}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
        cache: 'no-store',
      }
    );

    if (!response.ok) {
      return null;
    }

    const json = await response.json();

    if (!json.success || !json.data) {
      return null;
    }

    const { title, report, radar } = json.data;
    return { title: title ?? null, report: report ?? null, radar: radar ?? null };
  } catch {
    return null;
  }
}

/** See {@link fetchPublicQuizResults} for why this window is not zero. */
const PUBLIC_QUIZ_RESULTS_REVALIDATE_SECONDS = 300;

/**
 * THE PUBLIC QUIZ SHARE CARD — a finished channel quiz's podium, for anyone
 * holding the link. `null` for every refusal the endpoint can make (a lobby, a
 * running game, a cancelled game and an unknown uuid are ONE indistinguishable
 * `404`), for a body that is not the shape below, and for a network failure —
 * because both surfaces that read it have exactly one honest "not here" state
 * and no session to fall back on.
 *
 * ── WHY IT IS HERE AND NOT IN `lib/api/channel-quiz.ts` ────────────────────
 * Both callers are SERVER modules — `app/quiz-results/[gameUuid]/page.tsx` is a
 * server component and `app/api/og/quiz-results/[gameUuid]/route.tsx` is a route
 * handler — and `lib/api/channel-quiz.ts` imports `apiClient`, which drags the
 * zustand auth store (`create(persist(…))` at module scope) and the
 * device-id/localStorage helpers into the module graph of whatever imports it.
 * That graph is evaluated at build time on a prerendered route, which this app
 * has been bitten by before. Every other server surface here reads through this
 * module for that reason, and this call is the same shape as its neighbours: a
 * plain `fetch`, `Accept: application/json`, `next.revalidate`, `null` on
 * refusal.
 *
 * IT MUST NOT GO THROUGH `apiClient` FOR A SECOND REASON. That client attaches a
 * bearer token whenever one exists and treats a `401` as a dead session: it
 * clears the auth store and sends the browser to `/login`. The share page is not
 * on its guest-page allowlist, so a reader whose token had merely gone stale
 * would be signed out and redirected AWAY from a page that needs no session at
 * all. A public link must never be able to end someone's session. So: no
 * credentials, no interceptors, no store.
 *
 * ── AND WHY IT IS CACHED ───────────────────────────────────────────────────
 * A finished game's results never change, and a link that travels is read by
 * many strangers at once — all of them, on the server, from ONE address. The API
 * rate-limits by address (120/min, measured), and a limited read would answer
 * `429`, which this function reports as "not here": a widely shared card would go
 * blank for everyone at exactly its best moment. Five minutes of `revalidate`
 * removes that failure mode. The cost is the only mutable case — a game that has
 * not finished yet keeps its "not here" for up to five minutes after it does —
 * which is the smaller of the two harms.
 */
export async function fetchPublicQuizResults(
  gameUuid: string
): Promise<PublicQuizGameResults | null> {
  const apiUrl = getApiUrl().replace(/\/$/, '');

  try {
    const response = await fetch(
      `${apiUrl}/api/public/quiz-games/${encodeURIComponent(gameUuid)}/results`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
        next: { revalidate: PUBLIC_QUIZ_RESULTS_REVALIDATE_SECONDS },
      }
    );

    if (!response.ok) {
      return null;
    }

    return readPublicQuizResults(await response.json());
  } catch {
    return null;
  }
}

/**
 * ONE SHAPE, PROVED FIELD BY FIELD.
 *
 * Measured against prod on August 5, 2026: the `200` is the house envelope
 * (`{ success, message, data }`) carrying the results object, and BOTH an
 * unknown uuid and a malformed one answer `404 { success: false, … }`. There is
 * no bare-body form on this url, so there is no second shape to hedge against.
 *
 * EVERY FIELD THE TWO SURFACES DEREFERENCE IS CHECKED, rather than one field
 * narrowed and the rest cast. The page takes `podium[0]`, spreads the podium,
 * formats `top_score` and parses `finished_at`; the OG card reads `name.length`
 * and `score.toLocaleString`. A malformed `200` that satisfied a single-field
 * check would therefore throw inside a server render, and the stranger who
 * opened a shared link would meet the framework's unstyled 500 instead of the
 * designed refusal. Anything that is not exactly this shape reads as `null`,
 * which is already the one answer this endpoint's four refusals share.
 *
 * `avatar_url` is the single lenient field, and deliberately: it is decoration
 * the card already falls back from (initials), so an absent or non-string value
 * becomes `null` instead of discarding a real scoreboard.
 */
function readPublicQuizResults(body: unknown): PublicQuizGameResults | null {
  if (typeof body !== 'object' || body === null) return null;

  const { data } = body as { data?: unknown };
  if (typeof data !== 'object' || data === null) return null;

  const {
    quiz_title,
    question_count,
    player_count,
    finished_at,
    top_score,
    podium,
  } = data as Partial<PublicQuizGameResults>;

  if (
    typeof quiz_title !== 'string' ||
    typeof question_count !== 'number' ||
    typeof player_count !== 'number' ||
    typeof finished_at !== 'string' ||
    typeof top_score !== 'number' ||
    !Array.isArray(podium)
  ) {
    return null;
  }

  const rows: PublicQuizPodiumRow[] = [];
  for (const entry of podium) {
    const row = readPodiumRow(entry);
    if (row === null) return null;
    rows.push(row);
  }

  return {
    quiz_title,
    question_count,
    player_count,
    finished_at,
    top_score,
    podium: rows,
  };
}

/** One podium line, or `null` when it is not one. */
function readPodiumRow(value: unknown): PublicQuizPodiumRow | null {
  if (typeof value !== 'object' || value === null) return null;

  const { rank, name, avatar_url, score } = value as Partial<PublicQuizPodiumRow>;
  if (
    typeof rank !== 'number' ||
    typeof name !== 'string' ||
    typeof score !== 'number'
  ) {
    return null;
  }

  return {
    rank,
    name,
    score,
    avatar_url: typeof avatar_url === 'string' ? avatar_url : null,
  };
}

/**
 * Lightweight quiz data for the quiz front's metadata (`/quiz/q/{uuid}`,
 * 2026-10-21) — the public PREVIEW, read with no credentials, so a pasted
 * link unfurls with the quiz's own title whoever opens it.
 *
 * `null` for everything the preview refuses — a private or `shared` quiz and
 * an unknown uuid are ONE `404` — for a body that is not the shape below, and
 * for a network failure: the page then falls back to the site card and
 * `noindex`, never a broken card. The same reasons as
 * {@link fetchPublicQuizResults} keep this out of `lib/api/channel-quiz.ts`:
 * it runs in a server component, and a public link must never be able to end
 * someone's session.
 *
 * Sixty seconds of `revalidate`: a title edit is rare, and a link that travels
 * is read by many strangers from one address.
 */
export interface QuizPreviewMetadata {
  title: string;
  description: string | null;
  /** The author's display name, or `null` when the account is gone. */
  author: string | null;
  question_count: number;
  /** `link` or `public` — the only two the preview answers for. */
  visibility: string;
}

export async function fetchQuizPreviewForMetadata(
  quizUuid: string,
): Promise<QuizPreviewMetadata | null> {
  const apiUrl = getApiUrl().replace(/\/$/, '');

  try {
    const response = await fetch(
      `${apiUrl}/api/channel-quizzes/${encodeURIComponent(quizUuid)}/preview`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
        cache: 'no-store',
      },
    );

    if (!response.ok) {
      return null;
    }

    return readQuizPreview(await response.json());
  } catch {
    return null;
  }
}

/** The preview envelope's fields the metadata reads, proved one by one. */
function readQuizPreview(body: unknown): QuizPreviewMetadata | null {
  if (typeof body !== 'object' || body === null) return null;
  const { success, data } = body as { success?: unknown; data?: unknown };
  if (success !== true || typeof data !== 'object' || data === null) return null;

  const { title, description, creator, questions, visibility } = data as {
    title?: unknown;
    description?: unknown;
    creator?: unknown;
    questions?: unknown;
    visibility?: unknown;
  };
  if (typeof title !== 'string' || typeof visibility !== 'string') return null;
  if (!Array.isArray(questions)) return null;

  const author =
    typeof creator === 'object' &&
    creator !== null &&
    typeof (creator as { name?: unknown }).name === 'string'
      ? (creator as { name: string }).name
      : null;

  return {
    title,
    description: typeof description === 'string' && description.trim() ? description : null,
    author,
    question_count: questions.length,
    visibility,
  };
}

/** A Space invite link's public fields, as its card and tags read them. */
export interface InviteMetadata {
  spaceName: string;
  channelName: string | null;
  inviterName: string | null;
  description: string | null;
  spaceType: string | null;
  memberCount: number | null;
  /**
   * The live quiz the link leads into, while its game is still on (lobby to
   * reveal); null for a plain invite and for a game that has finished or was
   * cancelled (Stay's yes, 2 Dec 2026, thread 44c7dd83).
   */
  liveGame: { quizTitle: string | null } | null;
}

/** A game still being played or about to be: its link leads into it. */
const LIVE_GAME_STATUSES = new Set(['lobby', 'countdown', 'question_open', 'reveal']);

/** The invite route's answer as {@link InviteMetadata}, or `null` when it names no Space. Pure. */
export function readInviteForMetadata(body: unknown): InviteMetadata | null {
  const invite = (body as { data?: Record<string, unknown> } | null)?.data;
  if (!invite || typeof invite.space_name !== 'string' || !invite.space_name) return null;
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const channelName = text(invite.channel_name);
  const game = invite.game as { status?: unknown; quiz_title?: unknown } | null | undefined;
  return {
    spaceName: invite.space_name,
    channelName,
    inviterName: text(invite.inviter_name),
    description: channelName ? text(invite.channel_description) : text(invite.space_description),
    spaceType: text(invite.space_type),
    memberCount: typeof invite.member_count === 'number' ? invite.member_count : null,
    liveGame: game && typeof game.status === 'string' && LIVE_GAME_STATUSES.has(game.status) ? { quizTitle: text(game.quiz_title) } : null,
  };
}

/**
 * A Space invite link's public read (`GET /api/invite-links/{code}`,
 * deliberately unauthenticated), shared by `/join/{code}`'s tags and its
 * share card. Sixty seconds of `revalidate`, as the page had.
 */
export async function fetchInviteForMetadata(code: string): Promise<InviteMetadata | null> {
  try {
    const response = await fetch(`${getApiUrl().replace(/\/$/, '')}/api/invite-links/${encodeURIComponent(code)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return readInviteForMetadata(await response.json());
  } catch {
    return null;
  }
}

/** Who challenged and what they scored, for a challenge link's card. */
export interface QuizChallengeMetadata {
  name: string;
  points: number;
  maxPoints: number;
}

/** The challenge route's answer, or `null` unless it names a finished attempt. Pure. */
export function readQuizChallenge(body: unknown): QuizChallengeMetadata | null {
  const data = (body as { success?: unknown; data?: Record<string, unknown> } | null);
  if (data?.success !== true || !data.data) return null;
  const { challenger, points, max_points: maxPoints } = data.data as { challenger?: { name?: unknown }; points?: unknown; max_points?: unknown };
  if (typeof challenger?.name !== 'string' || typeof points !== 'number' || typeof maxPoints !== 'number' || maxPoints <= 0) return null;
  return { name: challenger.name, points, maxPoints };
}

/**
 * A quiz challenge link's public read (`GET /api/channel-quizzes/{quiz}/challenge/{attempt}`,
 * no sign-in; Backend 7a007a8c), so `?from=` puts the score to beat on the
 * card. `null` for an attempt that is not a finished one at this quiz.
 */
export async function fetchQuizChallengeForMetadata(quizUuid: string, attemptUuid: string): Promise<QuizChallengeMetadata | null> {
  try {
    const response = await fetch(
      `${getApiUrl().replace(/\/$/, '')}/api/channel-quizzes/${encodeURIComponent(quizUuid)}/challenge/${encodeURIComponent(attemptUuid)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CARD_READ_TIMEOUT_MS), cache: 'no-store' },
    );
    if (!response.ok) return null;
    return readQuizChallenge(await response.json());
  } catch {
    return null;
  }
}
