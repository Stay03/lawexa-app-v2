import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { caseListOrder, casesApi } from '@/lib/api/cases';
import { noteCountedRead, noteReadAhead } from './case-view';
import { trendingApi } from '@/lib/api/trending';
import type { CaseListParams } from '@/types/case';
import type { TrendingParams } from '@/types/trending';
import { GC_TIMES, STALE_TIMES } from '@/v2/runtime/query';
import {
  CITED_BY_PAGE_SIZE,
  CITED_BY_PREVIEW_COUNT,
  citedByParams,
  type CitedByQuery,
} from './cited-by/model';

/**
 * EXEMPLAR — the pattern every v2 feature copies (standards §2).
 *
 * A hierarchical query-key factory whose LEAVES are `queryOptions()` objects.
 * One typed definition per query, shared verbatim by `useQuery`,
 * `useSuspenseQuery`, `prefetchQuery`, `getQueryData`, etc. — so a component, an
 * RSC prefetch, and a cache read can never drift on key or fetcher. No inline
 * keys anywhere; no bespoke `useCases`-style hooks (a hook, if one is even
 * needed, is a thin wrapper over these).
 *
 * Structure convention (mirror it in every feature):
 *  - `all`        the feature's root key segment (a value, not a function).
 *  - `lists()`    the "all lists" key — the invalidation handle for every list
 *                 variant (`queryClient.invalidateQueries({ queryKey: casesQueries.lists() })`).
 *  - `list(p)`    a concrete list query (leaf → `queryOptions`).
 *  - `details()`  the "all details" key — invalidation handle for every detail.
 *  - `detail(id)` a concrete detail query (leaf → `queryOptions`).
 *
 * Wraps the existing `lib/api/cases.ts` fetchers unchanged — the data layer
 * (api + types) is reused across v1/v2; only this query-policy wrapper is new.
 *
 * `enabled` is deliberately NOT baked into the leaves: it's a call-site concern
 * (`useQuery({ ...casesQueries.detail(slug), enabled: !!slug })`) and would make
 * the same object illegal for `useSuspenseQuery`, which these leaves must also
 * serve.
 *
 * DEVICE CACHE. A leaf with `meta: { persist: 'list' | 'gated' }` is kept in
 * IndexedDB for the viewer (`runtime/persist/`). Only leaves in the plan's
 * allowlist carry it (`runtime/persist/allowlist.test.ts` pins the set). When a
 * kept leaf's KEY or the SHAPE of its answer changes, bump
 * `PERSIST_SCHEMA_VERSION` in `runtime/persist/policy.ts`, or devices paint the
 * old shape until it is refetched.
 *
 * ── THREE DETAIL SHAPES, AND WHY THEY ARE SEPARATE ──────────────────────────
 * `GET /cases/{slug}` returns a different payload per `include_*` combination,
 * so the shape is part of the identity of the request and each shape is its own
 * cache entry. v2 asks for exactly three, one per reading surface:
 *
 *   `preview(slug)`  no includes  — the chat hover-card. Deliberately the lean
 *                    payload: a transcript can mention a dozen cases and a
 *                    hover must not pull a dozen judgments' worth of related
 *                    citations.
 *   `detail(slug)`   similar + cited + cited_by — the case page.
 *   `report(slug)`   full_report only — the full-judgment page. v1 also asked
 *                    for the related sets here and then rendered none of them;
 *                    dropped.
 *
 * THE COST OF THAT SPLIT IS A BACKEND QUESTION, NOT A FRONTEND ONE. Every one
 * of those requests is a separate `GET /cases/{slug}`, and that endpoint appears
 * to record a view and to count against the plan's monthly view limit — so
 * hovering a case mention, opening the case, then opening its report may spend
 * three views on one reading. We cannot tell from here, and we will not guess by
 * withholding a request the reader needs. It is raised in
 * `docs/v2-docs/backend-ask-2026-07-25-cases-read-endpoints.md`; if views are
 * per-request, `preview` is the one to move behind a cheaper endpoint.
 *
 * ── NO `REFETCH_ON_VISIT` ON THESE LISTS (unlike conversations) ─────────────
 * That flag exists so a list can answer "what is new since I was last here?" for
 * data the USER or their teammates change from another tab or device. Nobody
 * publishes a case from another tab: the library changes when our editors add to
 * it, on a cadence of days. So the `reference` tier (10 minutes) is the honest
 * lever here, and a per-navigation refetch of every loaded infinite page would
 * be pure cost with nothing to announce. The one thing a user CAN change from
 * here — a bookmark — is written straight into this cache by the bookmark
 * mutation, so it never waits on a refetch either.
 */

/** The list page's page size — shared by the client query and the RSC prefetch,
 *  so the server-hydrated entry and the client's first request are one key. */
export const CASES_PAGE_SIZE = 15;

/**
 * The list's viewer partition. `is_bookmarked` is per-user, so a cached page of
 * cases belongs to the account that fetched it — the same rule (and the same
 * reasoning) as `conversationsQueries`. Required, not optional: forgetting it is
 * then a type error rather than a silent cross-account leak.
 */
export interface ViewerScoped {
  viewerId: number | null;
}

/** A search term for a case read, or undefined: an empty or blank one is no
 *  search, so every caller names "no search" the same way in the key. */
export function searchTermOf(searchQuery: string | undefined): string | undefined {
  return searchQuery?.trim() || undefined;
}

export const casesQueries = {
  all: ['cases'] as const,

  lists: () => [...casesQueries.all, 'list'] as const,

  /**
   * Paginated case list. Reference tier — cases change rarely, and the 10-min
   * staleTime / 30-min gcTime also preserves list scroll position on back-nav.
   */
  list: ({ viewerId, ...params }: CaseListParams & ViewerScoped) =>
    queryOptions({
      meta: { persist: 'list' },
      queryKey: [...casesQueries.lists(), params, { viewerId }] as const,
      queryFn: () => casesApi.getList(params),
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.reference,
    }),

  /**
   * The `/cases` browse list. A SEPARATE key from `list()` — TanStack forbids
   * sharing a key between `useQuery` and `useInfiniteQuery` (standards §2), and
   * the shapes genuinely differ (`{ pages }` vs one envelope).
   *
   * The order is part of the key's params (`caseListOrder`: newest judgment
   * first without a search term), so the RSC prefetch, which reads its request
   * back off this key, asks for the same order as the client. A device's kept
   * copy under the old key is not read again: the key's shape is unchanged, so
   * `PERSIST_SCHEMA_VERSION` stays.
   */
  infiniteList: ({
    viewerId,
    ...rest
  }: Omit<CaseListParams, 'page' | 'sort' | 'order'> & ViewerScoped) => {
    const params: Omit<CaseListParams, 'page'> = { ...rest, ...caseListOrder(rest.search) };
    return infiniteQueryOptions({
      meta: { persist: 'list' },
      queryKey: [
        ...casesQueries.lists(),
        'infinite',
        params,
        { viewerId },
      ] as const,
      queryFn: ({ pageParam }) =>
        casesApi.getList({ ...params, per_page: CASES_PAGE_SIZE, page: pageParam }),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => {
        const { current_page, last_page } = lastPage.pagination;
        return current_page < last_page ? current_page + 1 : undefined;
      },
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.list,
    });
  },

  /**
   * The Trending view of the same surface. Its own feature endpoint
   * (`/trending/cases`) with its own row shape, keyed under `lists()` so a
   * bookmark write and a blanket list invalidation reach it too.
   */
  infiniteTrending: ({
    viewerId,
    ...params
  }: Omit<TrendingParams, 'page'> & ViewerScoped) =>
    infiniteQueryOptions({
      queryKey: [
        ...casesQueries.lists(),
        'trending',
        params,
        { viewerId },
      ] as const,
      queryFn: ({ pageParam }) =>
        trendingApi.getCases({ ...params, per_page: CASES_PAGE_SIZE, page: pageParam }),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => {
        const { current_page, last_page } = lastPage.pagination;
        return current_page < last_page ? current_page + 1 : undefined;
      },
      // Trending is a ranking over recent views, so it moves faster than the
      // library itself — but not per-minute. `standard` keeps it honest across a
      // session without re-ranking under the reader.
      staleTime: STALE_TIMES.standard,
      gcTime: GC_TIMES.list,
    }),

  details: () => [...casesQueries.all, 'detail'] as const,

  /**
   * The LEAN case payload — no related sets. Used by the chat hover-card only
   * (`CasePreview`). Reference tier: a second open is instant from cache.
   */
  preview: (slug: string) =>
    queryOptions({
      meta: { persist: 'gated' },
      queryKey: [...casesQueries.details(), slug, 'preview'] as const,
      queryFn: () => casesApi.getBySlug(slug),
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.reference,
    }),

  /**
   * The CASE PAGE payload — the case plus its three citation sets.
   *
   * `searchQuery` is analytics only: v1 forwards the list's search terms as `?q=`
   * so the backend can attribute a read to the search that produced it. It is
   * part of the key because it is part of the request, but a case opened from a
   * different search is the same case — so the row that matters (the case) is
   * identical in both entries and the duplication is bounded by how many
   * distinct searches led here in one session.
   *
   * ONE SPELLING OF "NO SEARCH" (speed step 4, 17 October 2026). The library
   * row passed `''` and the case page `undefined`, so a read started on the
   * row filled `{ q: '' }` while the page read `{ q: null }`, never found it,
   * and read the case a second time (backend's cache log). An empty or blank
   * search is no search: both are `null` in the key and absent in the request.
   */
  detail: (slug: string, searchQuery?: string) => {
    const q = searchTermOf(searchQuery);
    return queryOptions({
      meta: { persist: 'gated' },
      queryKey: [...casesQueries.details(), slug, 'full', { q: q ?? null }] as const,
      // An ordinary read counts the open's view itself (`case-view.ts`).
      queryFn: async () => {
        const answer = await casesApi.getBySlug(slug, {
          includeSimilarCases: true,
          includeCitedCases: true,
          includeCitedBy: true,
          searchQuery: q,
        });
        noteCountedRead(slug, q);
        return answer;
      },
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.reference,
    });
  },

  /**
   * The same case page payload, read BEFORE the reader opens the case (a
   * finger or a resting mouse on a search row). It fills `detail`'s exact key,
   * so the case route's loading boundary can draw the case the moment the row
   * is tapped. The request carries the prefetch header, so the API counts no
   * view for it; the open's own server read counts the one view.
   *
   * NO `meta.persist`: a prefetched answer stays in memory and never reaches
   * the device cache. `signal` lets a finger that moves on cancel the read.
   */
  prefetchDetail: (slug: string, searchQuery?: string) => ({
    queryKey: casesQueries.detail(slug, searchQuery).queryKey,
    // A read ahead counts no view, so the page that draws it counts the open
    // once (`case-view.ts`).
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const q = searchTermOf(searchQuery);
      const answer = await casesApi.getBySlug(slug, {
        includeSimilarCases: true,
        includeCitedCases: true,
        includeCitedBy: true,
        searchQuery: q,
        prefetch: true,
        signal,
      });
      noteReadAhead(slug, q);
      return answer;
    },
    staleTime: STALE_TIMES.reference,
  }),

  /**
   * The judgment read before the reader opens a principle's panel (a resting
   * mouse or focus on the principle), into `report`'s exact key. Only for a
   * reader the case came whole to (the panel's own rule): the request carries
   * the prefetch header, so it is answered from its own rate bucket and counts
   * no view (Backend, 11 December 2026). In memory only, like `prefetchDetail`.
   */
  prefetchReport: (slug: string) => ({
    queryKey: casesQueries.report(slug).queryKey,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      casesApi.getBySlug(slug, { includeFullReport: true, prefetch: true, signal }),
    staleTime: STALE_TIMES.reference,
  }),

  /** The FULL-JUDGMENT payload — the case plus `full_report`, nothing else. */
  report: (slug: string) =>
    queryOptions({
      meta: { persist: 'gated' },
      queryKey: [...casesQueries.details(), slug, 'report'] as const,
      queryFn: () => casesApi.getBySlug(slug, { includeFullReport: true }),
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.reference,
    }),

  /**
   * The case page's "Cited by" section: the most-cited citing cases, one short
   * page (`GET /cases/{slug}/cited-by?sort=most_cited`). The case payload's own
   * `cited_by` is capped at 50 rows in no stated order, so for a case cited
   * hundreds of times those rows are an arbitrary slice; this asks for the ones
   * a reader most needs. Viewer-scoped because each row carries
   * `is_bookmarked`.
   */
  citedByPreview: (slug: string, { viewerId }: ViewerScoped) =>
    queryOptions({
      meta: { persist: 'list' },
      queryKey: [...casesQueries.all, 'cited-by', slug, 'preview', { viewerId }] as const,
      queryFn: () =>
        casesApi.getCitedBy(slug, {
          sort: 'most_cited',
          per_page: CITED_BY_PREVIEW_COUNT,
        }),
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.reference,
    }),

  /**
   * The whole reverse-citation list in the "See all" panel, 50 rows a page.
   * Sort, search, court and year are part of the request, so each combination
   * is its own entry; the key holds the BUILT params, so a blank search and no
   * search are one entry. Reference tier: reopening the panel, or stepping
   * back to the case from a citing one, is instant.
   */
  infiniteCitedBy: (slug: string, { viewerId, ...query }: CitedByQuery & ViewerScoped) => {
    const params = citedByParams(query);
    return infiniteQueryOptions({
      meta: { persist: 'list' },
      queryKey: [...casesQueries.all, 'cited-by', slug, 'infinite', params, { viewerId }] as const,
      queryFn: ({ pageParam }) =>
        casesApi.getCitedBy(slug, {
          ...params,
          per_page: CITED_BY_PAGE_SIZE,
          page: pageParam,
        }),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => {
        const { current_page, last_page } = lastPage.pagination;
        return current_page < last_page ? current_page + 1 : undefined;
      },
      staleTime: STALE_TIMES.reference,
      gcTime: GC_TIMES.list,
    });
  },
};
