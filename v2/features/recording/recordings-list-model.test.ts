import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Recording, RecordingListPage } from '@/types/recording';
import { failedLine, finishedNow, withRecording, withStage } from './recordings-list-model';

/* Try again on a failed recording from the Files page's Recordings tab (Arthur,
 * 30 November 2026: a 21-minute meeting failed to transcribe after the recorder
 * was closed, and nothing on screen could try again). TEST DATA throughout. */

const row = (uuid: string, over: Partial<Recording> = {}): Recording =>
  ({
    uuid,
    title: `TEST DATA ${uuid}`,
    stage: 'done',
    error: null,
    duration_seconds: 60,
    speaker_count: null,
    created_at: '2026-11-30T18:33:00Z',
    target: null,
    audio_file: null,
    transcript_file: null,
    ...over,
  }) as Recording;

const pages = (...lists: Recording[][]) => ({
  pageParams: lists.map((_, i) => i + 1),
  pages: lists.map(
    (data, i): RecordingListPage => ({ success: true, message: 'ok', data, pagination: { current_page: i + 1, last_page: lists.length, per_page: 20, total: 0 } }),
  ),
});

test('the server’s answer to a retry replaces that recording’s row, on whichever page it is', () => {
  const before = pages([row('a')], [row('b', { stage: 'failed', error: 'TEST the transcription service refused it' })]);
  const after = withRecording(before, row('b', { stage: 'transcribing', error: null }));
  assert.equal(after?.pages[1]?.data[0].stage, 'transcribing');
  assert.equal(after?.pages[1]?.data[0].error, null);
  assert.equal(after?.pages[0], before.pages[0], 'other pages are untouched');
});

test('a broadcast stage moves only its own row, and an unchanged stage changes nothing', () => {
  const before = pages([row('a', { stage: 'transcribing' }), row('b', { stage: 'transcribing' })]);
  const after = withStage(before, { uuid: 'a', stage: 'done', error: null });
  assert.equal(after?.pages[0]?.data[0].stage, 'done');
  assert.equal(after?.pages[0]?.data[1].stage, 'transcribing');
  assert.equal(withStage(before, { uuid: 'b', stage: 'transcribing', error: null }), before, 'same stage: the same object');
  assert.equal(withStage(undefined, { uuid: 'a', stage: 'done', error: null }), undefined, 'no list loaded yet');
});

test('a failed row says the server’s sentence, else a plain line', () => {
  assert.equal(failedLine({ error: 'TEST The transcript could not be made. Try again.' }), 'TEST The transcript could not be made. Try again.');
  assert.equal(failedLine({ error: null }), 'Finishing failed');
  assert.equal(failedLine({ error: '  ' }), 'Finishing failed');
});

test('a failed row offers Try again, the same retry the recorder’s card uses', () => {
  const list = readFileSync(join(process.cwd(), 'v2', 'features', 'recording', 'RecordingsList.tsx'), 'utf8');
  assert.match(list, /\{recording\.stage === 'failed' \? <RetryButton recording=\{recording\} \/> : null\}/);
  assert.match(list, /mutationFn: \(\) => recordingsApi\.retry\(recording\.uuid\)/);
  // The row follows the stage without a reload.
  assert.match(list, /onRecordingUpdated\(\(event\) =>/);
});

test('a recording that has just finished is read again once, for its new transcript', () => {
  const list = pages([row('a', { stage: 'transcribing' }), row('b')]);
  assert.equal(finishedNow(list, { uuid: 'a', stage: 'done', error: null }), true, 'moving into done');
  assert.equal(finishedNow(list, { uuid: 'b', stage: 'done', error: null }), false, 'already done: no second read');
  assert.equal(finishedNow(list, { uuid: 'a', stage: 'failed', error: 'TEST it failed again' }), false, 'not done');
  assert.equal(finishedNow(list, { uuid: 'zz', stage: 'done', error: null }), false, 'not in this list');
  assert.equal(finishedNow(undefined, { uuid: 'a', stage: 'done', error: null }), false, 'no list loaded yet');
  const source = readFileSync(join(process.cwd(), 'v2', 'features', 'recording', 'RecordingsList.tsx'), 'utf8');
  assert.match(source, /const before = queryClient\.getQueryData<RecordingPages>\(recordingsListQuery\.queryKey\);[\s\S]*?if \(finishedNow\(before, event\)\) void queryClient\.invalidateQueries\(\{ queryKey: recordingsListQuery\.queryKey \}\);/);
});
