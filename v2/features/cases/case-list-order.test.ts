import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { caseListOrder } from '@/lib/api/cases';
import type { CaseListResponse } from '@/types/case';
import { casesQueries } from './queries';

/* The case list shows the most recent judgment first, not the most recently
 * added (Stay, 6 December 2026, 15:15 UTC, thread 935ae1a9). A search keeps the
 * API's relevance order. */

const read = (...parts: string[]) =>
  readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

const PAGE = {
  success: true,
  message: 'FIXTURE',
  data: [],
  pagination: { current_page: 1, last_page: 1, per_page: 15, total: 0, from: null, to: null },
} as unknown as CaseListResponse;

/** The query string of each list request sent through the client. */
async function sentParams(run: (client: QueryClient) => Promise<void>) {
  const sent: Array<Record<string, unknown>> = [];
  const client = new QueryClient();
  const adapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async (config) => {
    sent.push({ ...(config.params as Record<string, unknown>) });
    return { data: PAGE, status: 200, statusText: 'OK', headers: {}, config };
  };
  try {
    await run(client);
  } finally {
    apiClient.defaults.adapter = adapter;
    client.clear();
  }
  return sent;
}

test('no search term: newest judgment first; a search keeps relevance order', () => {
  for (const search of [undefined, '', '   ']) {
    assert.deepEqual(caseListOrder(search), { sort: 'judgment_date', order: 'desc' }, JSON.stringify(search));
  }
  assert.deepEqual(caseListOrder('negligence'), {});
  assert.deepEqual(caseListOrder(' negligence '), {});
});

test('the library list asks the API for newest judgment first, and a search asks for no order', async () => {
  const sent = await sentParams(async (client) => {
    await client.fetchInfiniteQuery(casesQueries.infiniteList({ viewerId: 1 }));
    await client.fetchInfiniteQuery(casesQueries.infiniteList({ viewerId: 1, tags: 'contract' }));
    await client.fetchInfiniteQuery(casesQueries.infiniteList({ viewerId: 1, search: 'negligence' }));
  });
  assert.equal(sent.length, 3);
  assert.equal(sent[0].sort, 'judgment_date');
  assert.equal(sent[0].order, 'desc');
  // A tag filters the library; it has no relevance to keep.
  assert.equal(sent[1].sort, 'judgment_date');
  assert.equal(sent[1].order, 'desc');
  assert.equal(sent[1].tags, 'contract');
  assert.equal(sent[2].sort, undefined);
  assert.equal(sent[2].order, undefined);
  assert.equal(sent[2].search, 'negligence');
});

test('the order sits in the key the server prefetch reads its request from', () => {
  const browse = casesQueries.infiniteList({ viewerId: 1 }).queryKey[3];
  assert.equal(browse.sort, 'judgment_date');
  assert.equal(browse.order, 'desc');
  const search = casesQueries.infiniteList({ viewerId: 1, search: 'negligence' }).queryKey[3];
  assert.equal(search.sort, undefined);
  assert.equal(search.order, undefined);
  // The prefetch serialises the key's params, so it sends the same order.
  const server = read('v2', 'features', 'cases', 'server.ts');
  assert.match(server, /const keyParams = leaf\.queryKey\[3\];/);
  assert.match(server, /await fetchCasesPage\(\{\s*\.\.\.keyParams,/);
});

test('the classic list sends the same order', () => {
  const page = read('app', '(main)', 'cases', 'page.tsx');
  assert.match(page, /useInfiniteCases\(\{\s*search: search \|\| undefined,\s*tags: tags \|\| undefined,\s*per_page: 15,\s*\.\.\.caseListOrder\(search\),\s*\}\);/);
});
