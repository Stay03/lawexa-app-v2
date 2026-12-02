import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Recording, RecordingListPage } from '@/types/recording';
import { failedLine, finishedNow, NOT_RECORDED_LINE, notRecorded, withoutRecording, withRecording, withStage } from './recordings-list-model';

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
  // Pin rewritten 2 Dec 2026: a recording no sound reached gets Remove instead (thread 1819cd6d).
  assert.match(list, /\) : recording\.stage === 'failed' \? \(\s*<RetryButton recording=\{recording\} \/>\s*\) : null\}/);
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

/* Arthur's choice 2 (2 December 2026, thread 1819cd6d): a recording no sound
 * reached (failed at "join", no audio file; Lucy's a61e43e5 was one) says so,
 * offers Remove and no Try again. TEST DATA throughout. */

test('a recording no sound reached is told apart from a failure Try again can fix', () => {
  const empty = row('e', { stage: 'failed', failed_step: 'join', duration_seconds: null, error: 'TEST No audio arrived.' });
  assert.equal(notRecorded(empty), true);
  assert.equal(NOT_RECORDED_LINE, 'Not recorded: no sound reached Lawexa');
  // A join that failed with audio on the server can still be saved by Try again.
  assert.equal(notRecorded({ ...empty, audio_file: { id: 1, name: 'TEST.webm', size: 10 } }), false);
  assert.equal(notRecorded({ ...empty, failed_step: 'transcribe' }), false);
  // A server that does not send failed_step yet: the row stays as it was.
  assert.equal(notRecorded({ ...empty, failed_step: undefined }), false);
  assert.equal(notRecorded({ ...empty, stage: 'done' }), false);
});

test('a removed recording leaves the list and the total drops by one', () => {
  const before = pages([row('a')], [row('e', { stage: 'failed', failed_step: 'join' }), row('b')]);
  before.pages[1].pagination.total = 3;
  const after = withoutRecording(before, 'e');
  assert.deepEqual(after?.pages[1]?.data.map((r) => r.uuid), ['b']);
  assert.equal(after?.pages[1]?.pagination.total, 2);
  assert.equal(after?.pages[0], before.pages[0], 'other pages are untouched');
  assert.equal(withoutRecording(before, 'zz'), before, 'not listed: the same object');
  assert.equal(withoutRecording(undefined, 'e'), undefined, 'no list loaded yet');
});

test('the row offers Remove, which deletes it, and a 404 takes the row away too', () => {
  const list = readFileSync(join(process.cwd(), 'v2', 'features', 'recording', 'RecordingsList.tsx'), 'utf8');
  assert.match(list, /const empty = notRecorded\(recording\);/);
  assert.match(list, /\{empty \? \(\s*<RemoveButton recording=\{recording\} \/>/);
  // The line is the whole message: it wraps on a phone instead of being cut.
  assert.match(list, /empty \? 'line-clamp-2' : 'truncate'/);
  assert.match(list, /if \(notRecorded\(recording\)\) return NOT_RECORDED_LINE;/);
  assert.match(list, /mutationFn: \(\) => recordingsApi\.remove\(recording\.uuid\)/);
  assert.match(list, /if \(extractApiError\(error\)\.status === 404\) drop\(\);/);
  const api = readFileSync(join(process.cwd(), 'lib', 'api', 'recordings.ts'), 'utf8');
  assert.match(api, /apiClient\.delete<ApiResponse<null>>\(`\/recordings\/\$\{uuid\}`\)/);
});
