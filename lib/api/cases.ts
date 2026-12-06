import { apiClient } from './client';
import type {
  CaseListResponse,
  CaseDetailResponse,
  CaseListParams,
  CitedByListResponse,
  CitedByParams,
} from '@/types/case';

/** Marks a case read as a prefetch: the API counts no view for it. */
export const CASE_PREFETCH_HEADER = 'X-Lawexa-Prefetch';

/**
 * The order of a case list (Stay, 6 December 2026, thread 935ae1a9): with no
 * search term the most recent judgment comes first, so a reader browsing the
 * library sees the newest law, not the newest upload. A search keeps the API's
 * relevance order. Undated cases come last; the API puts them there, and breaks
 * ties on equal dates by id so pages do not shuffle.
 */
export function caseListOrder(search: string | undefined): Pick<CaseListParams, 'sort' | 'order'> {
  return search?.trim() ? {} : { sort: 'judgment_date', order: 'desc' };
}

/**
 * Case API service for Phase 5 endpoints
 */
export const casesApi = {
  /**
   * Get paginated list of cases
   */
  getList: async (params: CaseListParams = {}): Promise<CaseListResponse> => {
    const response = await apiClient.get<CaseListResponse>('/cases', {
      params: {
        page: params.page ?? 1,
        per_page: params.per_page ?? 15,
        search: params.search || undefined,
        court_id: params.court_id || undefined,
        country_id: params.country_id || undefined,
        year: params.year || undefined,
        tags: params.tags || undefined,
        sort: params.sort || undefined,
        order: params.order || undefined,
      },
    });
    return response.data;
  },

  /**
   * Get single case by slug
   * @param slug - Case slug identifier
   * @param options - Optional query parameters for including related data
   * @param options.searchQuery - Search query for analytics tracking (sent as ?q= parameter)
   */
  getBySlug: async (
    slug: string,
    options: {
      includeFullReport?: boolean;
      includeSimilarCases?: boolean;
      includeCitedCases?: boolean;
      includeCitedBy?: boolean;
      searchQuery?: string;
      /**
       * A read made before the reader opens the case (v2 hover prefetch). The
       * API answers it with the same access rules, from its own rate bucket,
       * and counts no view; the open's own read counts the view.
       */
      prefetch?: boolean;
      signal?: AbortSignal;
    } = {}
  ): Promise<CaseDetailResponse> => {
    const params: Record<string, boolean | string> = {};
    if (options.includeFullReport) params.include_full_report = true;
    if (options.includeSimilarCases) params.include_similar_cases = true;
    if (options.includeCitedCases) params.include_cited_cases = true;
    if (options.includeCitedBy) params.include_cited_by = true;
    if (options.searchQuery) params.q = options.searchQuery;

    const response = await apiClient.get<CaseDetailResponse>(`/cases/${slug}`, {
      params: Object.keys(params).length > 0 ? params : undefined,
      headers: options.prefetch ? { [CASE_PREFETCH_HEADER]: '1' } : undefined,
      signal: options.signal,
    });
    return response.data;
  },

  /**
   * Count one view for a case the reader opened from a read made ahead of the
   * open (a v2 hover prefetch), which counted none. The same throttle as an
   * ordinary read; a repeat inside the API's window stores nothing. `?q=` is
   * the search attribution, as on the read. Answers 204.
   */
  recordView: async (slug: string, searchQuery?: string): Promise<void> => {
    await apiClient.post(`/cases/${slug}/view`, undefined, {
      params: searchQuery ? { q: searchQuery } : undefined,
    });
  },

  /**
   * Get the paged list of later cases that cite this one. The case payload
   * caps `cited_by` at 50 rows; this is the whole list.
   * @param slug - Slug of the cited case
   */
  getCitedBy: async (
    slug: string,
    params: CitedByParams = {}
  ): Promise<CitedByListResponse> => {
    const response = await apiClient.get<CitedByListResponse>(`/cases/${slug}/cited-by`, {
      params: {
        page: params.page ?? 1,
        per_page: params.per_page ?? 50,
        sort: params.sort ?? 'newest',
        search: params.search || undefined,
        court_id: params.court_id,
        year: params.year,
      },
    });
    return response.data;
  },
};
