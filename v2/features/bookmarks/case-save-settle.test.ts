import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient } from '@tanstack/react-query';

import { casesQueries } from '@/v2/features/cases/queries';
import type { CaseDetailResponse } from '@/types/case';
import { settleCaseBookmark, writeBookmarkEverywhere } from './cache';

/* Lucy's check (1 December 2026, thread 230e9498): Save showed "Saved 2";
 * after a re-read the page held the case as not saved with 2 saves, so the
 * next tap meant "save", drew "Saved 3", and the server, which toggles, removed
 * the bookmark. A reload showed "Save 1". TEST DATA throughout. */

const KEY = casesQueries.detail('test-kogi-v-simon').queryKey;
const detail = (is_bookmarked: boolean, bookmarks_count: number) =>
  ({ success: true, message: 'ok', data: { id: 24706, slug: 'test-kogi-v-simon', title: 'TEST DATA', is_bookmarked, bookmarks_count } }) as unknown as CaseDetailResponse;
const shown = (client: QueryClient) => {
  const data = client.getQueryData<CaseDetailResponse>(KEY)?.data as unknown as { is_bookmarked: boolean; bookmarks_count: number };
  return [data.is_bookmarked, data.bookmarks_count];
};

test('the stale screen: a tap meant "save", the server removed it; its answer wins, and the case is read again', () => {
  const client = new QueryClient();
  client.setQueryData(KEY, detail(false, 2)); // the stale re-read
  writeBookmarkEverywhere(client, 24706, true); // the tap's guess
  assert.deepEqual(shown(client), [true, 3], 'what Lucy saw');
  const corrected = settleCaseBookmark(client, 24706, true, false);
  assert.equal(corrected, true);
  assert.deepEqual(shown(client), [false, 2], 'not pressed; the count is put back');
  assert.equal(client.getQueryState(KEY)?.isInvalidated, true, 'read again, so the server sets the true count');
});

test('when the server did what the tap meant, nothing more is written or read', () => {
  const client = new QueryClient();
  client.setQueryData(KEY, detail(true, 2));
  assert.equal(settleCaseBookmark(client, 24706, true, true), false);
  assert.equal(settleCaseBookmark(client, 24706, true, undefined), false, 'no answer to go on');
  assert.deepEqual(shown(client), [true, 2]);
  assert.equal(client.getQueryState(KEY)?.isInvalidated, false);
});

test("the case page's Save settles with the server's answer", () => {
  const source = readFileSync(join(process.cwd(), 'v2', 'features', 'bookmarks', 'mutations.ts'), 'utf8');
  assert.match(source, /onSuccess: \(answer, \{ next \}\) => \{\s*settleCaseBookmark\(queryClient, caseId, next, answer\.data\?\.bookmarked\);/);
});
