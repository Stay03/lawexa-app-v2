import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canSummarise, kindLabel, refusalLine, refusalOf } from './summarise-model';
import { kindOf, readRecordingMeta } from '@/lib/utils/recording-meta';

/* "Summarise" on a recording's card (Arthur, 25 November 2026; Backend 8fbaa1c5). TEST DATA. */

const TRANSCRIPT = { id: 42, name: 'TEST DATA Transcript.docx', size: 24_000 };

test('Summarise is offered to the person who recorded it, once the recording is finished', () => {
  assert.equal(canSummarise({ transcript_file: TRANSCRIPT }, true), true);
  assert.equal(canSummarise({ transcript_file: TRANSCRIPT }, false), false, 'not to anyone else');
  assert.equal(canSummarise({ transcript_file: null }, true), false, 'not while it is still being read');
});

test('a refusal says why, from errors.reason', () => {
  assert.equal(refusalOf({ reason: 'busy' }), 'busy');
  assert.equal(refusalOf({ reason: ['not_done'] }), 'not_done');
  assert.equal(refusalOf({ reason: 'something_new' }), null);
  assert.equal(refusalOf(null), null);
  assert.equal(refusalLine('busy'), 'Lawexa is busy in this chat. Try again once it has answered.');
  assert.equal(refusalLine('not_done'), 'Lawexa is still reading this recording. Try again in a moment.');
  assert.equal(refusalLine('not_allowed'), 'You can no longer post here.');
  assert.equal(refusalLine('target_gone'), 'The chat this recording was in is gone.');
  assert.equal(refusalLine(null, 'TEST DATA. The server said this.'), 'TEST DATA. The server said this.');
  assert.equal(refusalLine(null), 'The summary did not start. Try again.');
});

test('the card says whether it was a voice message or a meeting', () => {
  assert.equal(kindLabel('talk'), 'Voice message');
  assert.equal(kindLabel('meeting'), 'Meeting');
  assert.equal(kindLabel(null), null);
  assert.equal(kindOf('talk'), 'talk');
  assert.equal(kindOf('lecture'), null);
  assert.equal(readRecordingMeta({ type: 'recording', recording_uuid: 'rec-1', kind: 'meeting' })?.kind, 'meeting');
  assert.equal(readRecordingMeta({ type: 'recording', recording_uuid: 'rec-1' })?.kind, null, 'an older card has no kind');
});
