import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { backgroundJobsApi } from '@/lib/api/background-jobs';
import { chatApi } from '@/lib/api/chat';
import type {
  ConversationData,
  ConversationsListResponse,
  ListConversationsParams,
} from '@/types/chat';
import { GC_TIMES, REFETCH_ON_VISIT, STALE_TIMES } from '@/v2/runtime/query';
import { awaitsBackgroundJob } from './conversation/background-jobs/model';
import { SPACE_CHAT_POLL_MS, stopsPolling } from './conversation/space-turn';
import { noteTransport } from '@/v2/runtime/answer-source/transports';

/**
 * Conversations query policy — copies the `v2/features/cases/queries.ts`
 * exemplar exactly: a hierarchical key factory whose leaves are `queryOptions()`
 * objects, wrapping the shared `lib/api/chat.ts` fetcher unchanged (the same data
 * layer v1 uses). Only this query-policy wrapper is new.
 *
 * Structure convention (mirrored from the exemplar):
 *  - `all`             the feature root key segment (a value, not a function).
 *  - `lists()`         the "all lists" invalidation handle for every list variant.
 *  - `list(p)`         a concrete list query (leaf → `queryOptions`).
 *  - `recents()`       the home "recents" PEEK — a single fixed-size page (Design B
 *                      home). Delegates to `list()`, so every `recents()` caller
 *                      resolves to ONE cache entry and never refetches.
 *  - `infiniteRecents()` the sidebar + drawer Recents — a paginated infinite list
 *                      (owner #26). Its own cache entry, shared by BOTH chrome
 *                      surfaces (identical key), so the rail and the drawer read
 *                      the same accumulating pages and load-more only once.
 *
 * `enabled` is intentionally NOT baked into the leaves — it's a call-site concern
 * (`useInfiniteQuery({ ...conversationsQueries.infiniteRecents(), enabled })`), the
 * same policy the exemplar documents (a leaf must stay legal for the suspense form).
 */

/**
 * The recents PEEK params — newest active conversations first, one small page. A
 * module constant so every `recents()` caller produces a structurally-identical
 * query key and shares the single cache entry.
 */
const RECENTS_PARAMS: ListConversationsParams = {
  per_page: 10,
  status: 'active',
  sort_by: 'last_message_at',
  sort_order: 'desc',
};

/**
 * The infinite-Recents params — same sort/filter as the peek, but a larger first
 * page (owner #26: "initial page ~20") and no `page` (the infinite query threads
 * that per fetch). A module constant so the sidebar and drawer produce identical
 * keys and share ONE accumulating cache entry.
 *
 * EXPORTED + `satisfies` (not annotated) so the wave-4 server prefetcher
 * (`server.ts`) reads the SAME concrete params to build its query string — one
 * source of truth for the infinite-recents key, no client/server drift. `satisfies`
 * keeps the literal types (`status: 'active'`, …) the fetcher needs.
 */
export const INFINITE_RECENTS_PARAMS = {
  per_page: 20,
  status: 'active',
  sort_by: 'last_message_at',
  sort_order: 'desc',
} satisfies Omit<ListConversationsParams, 'page'>;

/**
 * Options for the full conversations LIST PAGE (`/conversations`, wave-5). Only
 * `search` varies at the call site — the rest of the params are fixed below.
 */
export interface ConversationsListPageOptions extends ViewerScoped {
  /** Title search (`?search=`). Empty / whitespace is treated as no filter. */
  search?: string;
}

/**
 * VIEWER PARTITION — carried by every list key, not just the transcript's.
 *
 * `viewerId` is NOT a request parameter (the request is authorized by the bearer
 * token); it is a CACHE PARTITION, and it is REQUIRED so that forgetting it is a
 * type error rather than a silent leak.
 *
 * WHY IT IS NEEDED WHEN A GUARD ALREADY EXISTS. `V2CacheIdentityGuard` empties the
 * whole v2 cache whenever the verified viewer changes, which does close this today.
 * But it is ONE component carrying the promise for seven feature families: the v2
 * QueryClient is a module singleton, v1's sign-out clears only v1's client, and v1
 * login and logout are soft navigations — so any future path that changes the user
 * without waking that guard hands the next person the previous person's
 * conversation titles and previews. Partitioning makes the wrong list unreadable
 * rather than merely un-rendered; the guard stays as the second layer.
 *
 * `null` (signed out) is its own partition, so a guest can never read a signed-in
 * list either.
 */
export interface ViewerScoped {
  /** The server-verified viewer id (`V2SessionSnapshot.userId`), `null` if signed out. */
  viewerId: number | null;
}

/**
 * The list page's fixed page size. Matches v1's `/conversations` (`per_page 15`)
 * — a smaller page than the sidebar peek because the page is a fuller row and the
 * user scrolls it deliberately (the sentinel loads more).
 */
const LIST_PAGE_PER_PAGE = 15;

/**
 * Thrown by {@link conversationsQueries.detail}'s fetcher when the server hands back
 * a record flagged `is_confidential`. A confidential conversation's CONTENT is
 * device-owned (IndexedDB, `v2/runtime/chat-engine/confidential-transcript.ts`) and
 * must never enter a shared cache, so the fetcher refuses to RETURN such a record —
 * throwing is what keeps it out of the cache entirely (a resolved value would be
 * stored). The conversation screen catches this and falls back to the device-owned
 * transcript path, which is the only place that content legitimately lives.
 *
 * In practice the server 404s confidential conversations by design; this exists so
 * the "no confidential content in the query cache" guarantee holds STRUCTURALLY
 * rather than by trusting that behaviour.
 */
export class ConfidentialConversationError extends Error {
  constructor() {
    super('confidential');
    this.name = 'ConfidentialConversationError';
  }
}

/** Read an HTTP status off an unknown (axios-shaped) error, or `undefined`. */
function httpStatusOf(error: unknown): number | undefined {
  const response = (error as { response?: { status?: number } } | null | undefined)?.response;
  return typeof response?.status === 'number' ? response.status : undefined;
}

/**
 * How recent a read of a conversation must be to count as this arrival's check.
 * A tap starts the read about 2 s before the screen mounts on a first open, and
 * about 3 s on a reload of a discarded tab; 10 s covers both. A longer window
 * only delays the "continued in another tab" check for a reopen inside it.
 * The tap's prefetch uses it as its `staleTime`, so a tap on a chat read within
 * the window sends nothing.
 */
export const VISIT_CHECK_WINDOW_MS = 10_000;

/**
 * `refetchOnMount` for the transcript, from its entry's `dataUpdatedAt`: the
 * visit check (`REFETCH_ON_VISIT`), except when a read landed within
 * {@link VISIT_CHECK_WINDOW_MS}, which is then this arrival's check. `true` there
 * is TanStack's normal rule (refetch only when stale), which never fires on data
 * younger than the 60 s stale time.
 */
export function checkOnArrival(dataUpdatedAt: number): boolean | typeof REFETCH_ON_VISIT {
  return dataUpdatedAt > 0 && Date.now() - dataUpdatedAt < VISIT_CHECK_WINDOW_MS
    ? true
    : REFETCH_ON_VISIT;
}

/**
 * Identity of a conversation-detail cache entry. `viewerId` is NOT a request
 * parameter — the request is authorized by the bearer token — it is a CACHE
 * PARTITION (see the `detail()` docblock).
 */
export interface ConversationDetailOptions {
  conversationId: string;
  /** The server-verified viewer id (`V2SessionSnapshot.userId`), `null` if signed out. */
  viewerId: number | null;
}

export const conversationsQueries = {
  all: ['conversations'] as const,

  lists: () => [...conversationsQueries.all, 'list'] as const,

  /**
   * Paginated conversation list. STANDARD tier — a 60s staleTime keeps a
   * revisit instant without letting the list drift for long; conversation
   * titles/order change often enough that the reference tier would be too stale.
   *
   * `GC_TIMES.list` RETENTION (orthogonal to the staleTime above). Leaving the
   * page unmounts the last observer; on TanStack's 5-minute default gcTime the
   * entry is then dropped, so any return past that is a genuinely COLD query —
   * a full skeleton over rows we used to have. 30 minutes covers the whole
   * working session, so the retained rows paint instantly and the refresh lands
   * behind them (the "never skeleton over cached content" rule).
   *
   * `REFETCH_ON_VISIT` is what guarantees that refresh actually happens. The 60s
   * staleTime alone did NOT: an arrival inside the minute sent no request at all,
   * so a conversation created in another tab or on another device never appeared
   * (owner, July 25 — see the constant for the full reasoning). One page, so one
   * request per arrival at the home.
   */
  list: ({ viewerId, ...params }: ListConversationsParams & ViewerScoped) =>
    queryOptions({
      meta: { persist: 'list' },
      queryKey: [...conversationsQueries.lists(), params, { viewerId }] as const,
      queryFn: () => chatApi.listConversations(params),
      staleTime: STALE_TIMES.standard,
      gcTime: GC_TIMES.list,
      refetchOnMount: REFETCH_ON_VISIT,
    }),

  /** The read-only Recents PEEK (single page) shared by the Design B home panel. */
  recents: ({ viewerId }: ViewerScoped) =>
    conversationsQueries.list({ ...RECENTS_PARAMS, viewerId }),

  /**
   * The infinite Recents list backing the sidebar rail + mobile drawer (owner
   * #26). Pages accumulate as the user scrolls the sidebar's own scroll region;
   * `getNextPageParam` reads the API's `pagination` envelope (current/last page),
   * matching v1's `useInfiniteConversations`. STANDARD tier, same reasoning as
   * `list()`. `enabled` stays a call-site concern (guests never fetch).
   *
   * `GC_TIMES.list` matters MORE here than anywhere: this entry accumulates
   * pages as the user scrolls the rail, and on the default gcTime every one of
   * them is thrown away five minutes after the last v2 surface unmounts (a
   * detour into v1). Retention rebuilds the rail at its previous depth instead
   * of at page 1.
   *
   * DELIBERATELY NO `REFETCH_ON_VISIT`. The sidebar and drawer live in the v2
   * LAYOUT, which is preserved across soft navigation — so this query does not
   * remount when the user moves between pages, and `refetchOnMount` would never
   * fire on the arrivals the flag exists for. It WOULD fire once per full page
   * load, immediately re-fetching the page the server just prefetched into the
   * `HydrationBoundary` (`server.ts`). That is cost with no benefit, so it is left
   * off. This rail stays fresh through the `conversationsCache` writers, the
   * window-focus refetch, and its 60s staleTime.
   */
  infiniteRecents: ({ viewerId }: ViewerScoped) =>
    infiniteQueryOptions({
      meta: { persist: 'list' },
      queryKey: [
        ...conversationsQueries.lists(),
        'infinite',
        INFINITE_RECENTS_PARAMS,
        { viewerId },
      ] as const,
      queryFn: ({ pageParam }) =>
        chatApi.listConversations({ ...INFINITE_RECENTS_PARAMS, page: pageParam }),
      initialPageParam: 1,
      getNextPageParam: (lastPage: ConversationsListResponse) => {
        const { current_page, last_page } = lastPage.pagination;
        return current_page < last_page ? current_page + 1 : undefined;
      },
      staleTime: STALE_TIMES.standard,
      gcTime: GC_TIMES.list,
    }),

  /**
   * The infinite list backing the `/conversations` PAGE (wave-5). Deliberately
   * DIFFERENT params from the recents rail: it omits `status`, so ARCHIVED rows
   * appear inline (the list page is the only surface where archived
   * conversations are reachable — v1-keep-drop §E), and pages at `per_page 15`
   * (v1 parity). Optional `search` maps to `?search=` for the title search.
   *
   * KEY FAMILY. Its queryKey lives under `lists()` (the same prefix
   * `infiniteRecents()` uses), so every `conversationsCache` write
   * (send-bump / create-upsert / title-patch / delete-remove) fans out to this
   * entry too via `setQueriesData({ queryKey: lists() })` — that free
   * propagation is the whole reason wave-5 follows wave-4. The `params` object
   * (no `status`, `per_page 15`, optional `search`) can never collide with the
   * recents key (`status:'active'`, `per_page 20`), and each distinct `search`
   * is its own cache entry that also receives the fan-out.
   *
   * A single `params` object feeds BOTH the queryKey and the queryFn, so the key
   * and the request can never drift. STANDARD tier — same reasoning as `list()`.
   * `enabled` stays a call-site concern (guests never fetch).
   *
   * `GC_TIMES.list` is what makes "go read a conversation, come back" render the
   * SAME list at the SAME scroll depth instead of a cold skeleton — the exact
   * return the `NewRowsPill` then reconciles: retained rows paint immediately,
   * the mount refetch lands behind them, and anything that arrived above the
   * user's position is announced rather than spliced in under their eyes.
   * (Each distinct `search` is its own entry and retains independently, so
   * clearing a search also returns to a warm unfiltered list.)
   *
   * `REFETCH_ON_VISIT` is what makes that announcement possible AT ALL. Retention
   * on its own was only half the promise: the rows came back warm, but an arrival
   * inside the 60s staleTime asked the server NOTHING, so a conversation created in
   * another tab could never appear and the pill had nothing to count. This is the
   * surface the owner tested, and the one where the cost is highest — TanStack
   * refetches every loaded page, so a reader five pages deep pays five requests on
   * return. Accepted deliberately: five pages deep is precisely where silently
   * showing stale rows is worst.
   */
  infiniteList: ({ search, viewerId }: ConversationsListPageOptions) => {
    const trimmed = search?.trim();
    const params: ListConversationsParams = {
      per_page: LIST_PAGE_PER_PAGE,
      sort_by: 'last_message_at',
      sort_order: 'desc',
      ...(trimmed ? { search: trimmed } : {}),
    };
    return infiniteQueryOptions({
      meta: { persist: 'list' },
      queryKey: [
        ...conversationsQueries.lists(),
        'infinite',
        params,
        { viewerId },
      ] as const,
      queryFn: ({ pageParam }) =>
        chatApi.listConversations({ ...params, page: pageParam }),
      initialPageParam: 1,
      getNextPageParam: (lastPage: ConversationsListResponse) => {
        const { current_page, last_page } = lastPage.pagination;
        return current_page < last_page ? current_page + 1 : undefined;
      },
      staleTime: STALE_TIMES.standard,
      // Long retention for the UNFILTERED list only (review F5). Each distinct
      // `search` is its own entry, and the 300ms debounce commits intermediate
      // strings — pinning those for 30 minutes would retain dozens of dead
      // entries for no benefit, since the warm-on-return value comes from the
      // unfiltered entry. Filtered searches keep the 5-minute default.
      gcTime: trimmed ? undefined : GC_TIMES.list,
      refetchOnMount: REFETCH_ON_VISIT,
    });
  },

  /**
   * The "all conversation details" invalidation handle. Deliberately a SIBLING of
   * `lists()`, not a child: every `conversationsCache` writer fans out over
   * `setQueriesData({ queryKey: lists() })`, and those writers understand only the
   * two LIST shapes. Keeping details outside that prefix means a list write can
   * never reach a transcript entry (and vice versa).
   */
  details: () => [...conversationsQueries.all, 'detail'] as const,

  /**
   * ONE conversation's full transcript — the entry that makes re-opening a
   * conversation paint instantly instead of re-downloading it.
   *
   * VIEWER-PARTITIONED KEY (privacy — read this before changing it). The key ends
   * with the server-verified viewer id, so two different signed-in users on ONE
   * device can never read each other's cached transcript. This is not paranoia:
   * the v2 QueryClient is a MODULE SINGLETON (`v2/runtime/query-provider.tsx`) and
   * v1's logout (`lib/hooks/useAuth.ts`) calls `queryClient.clear()` on the
   * NEAREST provider — the v1 client — then soft-navigates to `/login`. The v2
   * cache therefore SURVIVES a sign-out on this device. Partitioning by viewer is
   * what makes that survival harmless for transcripts: user B's render asks for a
   * different key and gets a cold entry. (`null` — signed out — is its own
   * partition.) The id is only ever the DAL's `verifySession()` value threaded
   * through `<V2SessionProvider>`; it never authorizes anything, the backend still
   * authorizes every fetch on its own.
   *
   * NEVER CONFIDENTIAL. A confidential conversation's content lives only in the
   * device-owned IndexedDB transcript and 404s from the server by design; the
   * fetcher additionally refuses to return any record flagged `is_confidential`
   * (see {@link ConfidentialConversationError}), so no confidential content can
   * reach this cache even if the backend's behaviour changes. The screen also
   * leaves this query DISABLED for a conversation it already knows is
   * confidential, so the request is never even made.
   *
   * `REFETCH_ON_VISIT` — AND WHY IT ONLY EARNS ITS KEEP NOW. Arriving at a
   * conversation re-checks it, exactly as arriving at a list does. Until the engine
   * could act on the answer this would have bought a request and no visible change:
   * `adoptConversationHistory` declined every snapshot newer than the rows it held.
   * It now MERGES instead — messages the server has and the screen does not are
   * appended, and nothing on screen is replaced — so the request produces the
   * behaviour the user expects: open a conversation you continued in another tab and
   * the new messages are there, at the bottom.
   *
   * The engine still declines to merge into a screen that drew rows of its own (the
   * user's own message has no server identity until the backend ask lands — see
   * `rowsAreServerOnly` in engine.ts). That bound lives THERE, not here: this leaf's
   * job is only to make sure fresh data arrives.
   *
   * Cached first, then update, is preserved: the mount flow reads the transcript
   * with `ensureQueryData`, which returns the cached record without waiting, so the
   * engine is seeded and painted before this refetch is even issued.
   *
   * ONE CHECK PER ARRIVAL, SENT AT THE TAP WHEN THERE IS ONE. A tap on a chat link
   * starts this read in the click (`warm.ts`, from the move-first provider), about
   * 2 s before the screen mounts on a first open (trace, 9 October 2026). The
   * answer lands in about 0.3 s, so a plain `'always'` would send the same read
   * again on mount. `refetchOnMount` is therefore {@link checkOnArrival}: no mount
   * read when a read landed within {@link VISIT_CHECK_WINDOW_MS}, the visit check
   * otherwise. A mount that finds the tap's read still in flight joins it
   * (TanStack returns the running promise to a fetch without `cancelRefetch`). A
   * copy restored from the device keeps its old `dataUpdatedAt`, so it still gets
   * its check, and the persister re-reads every `'gated'` restore on its own.
   *
   * FRESHNESS. `STALE_TIMES.standard` (60s): a conversation the viewer is not
   * actively driving changes only from another tab/device, and the mount +
   * window-focus refetches then reconcile it. What keeps it from being
   * STALE-WRONG after the viewer's OWN turn is explicit invalidation at the turn
   * boundaries, wired in `useConversationController` — a connect marks the entry
   * invalid (`refetchType: 'none'`, because the live stream is the truth on
   * screen) and the terminal `completed` revalidates it, so the cached transcript
   * converges on server truth before the next open.
   *
   * `GC_TIMES.list` (30 min) — the same session-retention reasoning as the lists:
   * "read a conversation, go research, come back" must return to a warm
   * transcript, and TanStack's 5-minute default expires well inside that window.
   * Retention is bounded by how many conversations one viewer opens in half an
   * hour, which is what keeps the memory cost of holding transcripts acceptable.
   */
  detail: ({ conversationId, viewerId }: ConversationDetailOptions) =>
    queryOptions({
      meta: { persist: 'gated' },
      queryKey: [
        ...conversationsQueries.details(),
        conversationId,
        { viewerId },
      ] as const,
      queryFn: async (): Promise<ConversationData> => {
        // The steps' results are left out and fetched when a step is opened
        // (tools/use-tool-result.ts): they were most of a long chat's download.
        const response = await chatApi.getConversation(conversationId, { lazyResults: true });
        // Mirrors the engine's former inline check exactly, so the screen's error
        // copy is unchanged: a non-success envelope surfaces the API's message.
        if (!response.success || !response.data.messages) {
          throw new Error(response.message || 'Failed to load conversation');
        }
        if (response.data.is_confidential) throw new ConfidentialConversationError();
        return response.data;
      },
      staleTime: STALE_TIMES.standard,
      gcTime: GC_TIMES.list,
      refetchOnMount: (query) => checkOnArrival(query.state.dataUpdatedAt),
      // A missing / forbidden / device-owned conversation is a settled answer, not
      // a blip: retrying it only delays the "not available" screen. Everything else
      // keeps the client's default single retry.
      retry: (failureCount, error) => {
        if (error instanceof ConfidentialConversationError) return false;
        const status = httpStatusOf(error);
        if (status !== undefined && status >= 400 && status < 500) return false;
        return failureCount < 1;
      },
    }),

  /**
   * The "all conversation statuses" handle: a third sibling of `lists()` and
   * `details()`, so no list or transcript writer can reach a status entry.
   */
  statuses: () => [...conversationsQueries.all, 'status'] as const,

  /**
   * An open space chat's status (`GET /conversations/{uuid}/status`, without
   * its messages): whose turn is running, and whether a turn began since the
   * last read (Spaces F4, backend B4 has no push channel). The screen enables
   * it only for a space chat that is not streaming (the engine owns liveness
   * then); `enabled` stays a call-site concern.
   *
   * LIVE AND NEVER KEPT. `STALE_TIMES.live` and no retention (`gcTime: 0`): a
   * status is true for four seconds and worth nothing to the next open. No
   * `meta.persist`, so it never reaches the device cache. No retry: the next
   * beat is the retry.
   *
   * THE BEAT. Every {@link SPACE_CHAT_POLL_MS}, paused in a hidden tab
   * (`refetchIntervalInBackground` stays false) and read once on return. A
   * refusal (403, 404) stops it for good (`stopsPolling`): the reader is no
   * longer let in, and asking every four seconds would not change that.
   */
  status: ({ conversationId, viewerId }: ConversationDetailOptions) =>
    queryOptions({
      queryKey: [...conversationsQueries.statuses(), conversationId, { viewerId }] as const,
      queryFn: async () => {
        const status = await chatApi.getStatus(conversationId, { withoutMessages: true });
        // How a turn this chat is running is delivered (answer-source/transports.ts).
        noteTransport(status.data, conversationId);
        return status;
      },
      staleTime: STALE_TIMES.live,
      gcTime: 0,
      retry: false,
      refetchInterval: (query) => (stopsPolling(query.state.error) ? false : SPACE_CHAT_POLL_MS),
      refetchOnWindowFocus: (query) => !stopsPolling(query.state.error),
    }),

  allBackgroundJobs: () => [...conversationsQueries.all, 'background-jobs'] as const,

  backgroundJobsOf: (conversationId: string) =>
    [...conversationsQueries.allBackgroundJobs(), conversationId] as const,

  /**
   * The reader's background jobs in a chat (`GET /conversations/{uuid}/
   * background-jobs`; Backend's shapes 063d9cc3): what the label under the
   * message that started each one shows, and whether the chat still waits on
   * Lawexa's return.
   *
   * Read as the chat opens, again when a notification names the chat (the
   * spine), and every {@link BACKGROUND_JOBS_POLL_MS} while a job runs or
   * Lawexa has not come back to one (`awaitsBackgroundJob`), as the doc asks:
   * a modest poll, paused in a hidden tab. Not at all otherwise. A refusal
   * (403, 404: a chat that has no jobs to show this reader) stops it.
   */
  backgroundJobs: ({ conversationId, viewerId }: ConversationDetailOptions) =>
    queryOptions({
      queryKey: [...conversationsQueries.backgroundJobsOf(conversationId), { viewerId }] as const,
      queryFn: () => backgroundJobsApi.list(conversationId),
      staleTime: STALE_TIMES.live,
      gcTime: GC_TIMES.list,
      retry: false,
      refetchInterval: (query) =>
        !stopsPolling(query.state.error) && awaitsBackgroundJob(query.state.data?.data.background_jobs ?? [])
          ? BACKGROUND_JOBS_POLL_MS
          : false,
      refetchOnWindowFocus: (query) => !stopsPolling(query.state.error),
    }),
};

/** How often a chat waiting on a background job asks for its jobs again. */
export const BACKGROUND_JOBS_POLL_MS = 10_000;
