import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { ChatMessage, ConversationMessage } from '@/types/chat';
import type { RecordingMessageMeta } from '@/types/recording';
import { laterRecording } from './recording-rows';
import { adoptServerFields } from './server-fields';
import type { EngineMessage } from './types';

/* A chat's Take Notes message takes the finished notes after Stop (Studio run, 11 December 2026). TEST DATA. */

const live: RecordingMessageMeta = {
  recording_uuid: 'rec-1',
  duration_seconds: null,
  speaker_count: null,
  audio_file: null,
  transcript_file: null,
  stage: 'recording',
  live_notes: { version: 3, summary: 'TEST DATA lease talk', key_points: ['Rent review has no cap'], decisions: [], action_items: [], updated_at: null },
  notes: null,
};

const done: RecordingMessageMeta = {
  ...live,
  stage: 'done',
  duration_seconds: 245,
  speaker_count: 2,
  audio_file: { id: 1, name: 'TEST DATA recording.webm', size: 1024 },
  transcript_file: { id: 2, name: 'TEST DATA transcript.txt', size: 512 },
  notes: { topic: 'TEST DATA Harbour Road lease issues', summary: 'TEST DATA', key_points: [], decisions: [], action_items: [{ owner: 'Kemi', text: 'TEST DATA write to the solicitors' }] },
};

const notesRow = (id: string, recording: RecordingMessageMeta, extra: Partial<ChatMessage> = {}) =>
  ({ id, role: 'user', content: 'Noting this meeting', recording, ...extra }) as unknown as EngineMessage;
const serverRow = (id: number, recording: RecordingMessageMeta) =>
  ({ id: `msg_${id}`, role: 'user', content: 'Notes: TEST DATA', recording }) as unknown as ConversationMessage;

test('the finished notes, files and speakers replace the live meta', () => {
  assert.equal(laterRecording(live, done), done);
  assert.equal(laterRecording(undefined, done), done);
});

test('nothing is taken when the server has no copy, the same meta, or an earlier stage', () => {
  assert.equal(laterRecording(live, undefined), null);
  assert.equal(laterRecording(done, { ...done }), null);
  assert.equal(laterRecording(done, live), null, 'a read that left before Stop never undoes the notes');
  assert.equal(laterRecording({ ...live, stage: 'summarising' }, live), null);
});

test('a failed recording replaces the live meta, and newer live notes replace older ones', () => {
  const failed = { ...live, stage: 'failed' as const };
  assert.equal(laterRecording(live, failed), failed);
  const newer = { ...live, live_notes: { ...live.live_notes!, version: 4 } };
  assert.equal(laterRecording(live, newer), newer);
});

test('a Take Notes message read from history takes the server copy after Stop', () => {
  const rows = [notesRow('msg_1', live), { id: 'msg_2', role: 'assistant', content: 'TEST DATA' } as unknown as EngineMessage];
  const next = adoptServerFields(rows, [serverRow(1, done)]);
  assert.notEqual(next, rows);
  assert.equal((next[0] as ChatMessage).recording, done);
  assert.equal(next[0].id, 'msg_1');
  assert.equal(next[1], rows[1]);
});

test('a Take Notes row this client drew takes it by its saved id', () => {
  const rows = [notesRow('local-7', live, { savedId: 1 } as Partial<ChatMessage>)];
  const next = adoptServerFields(rows, [serverRow(1, done)]);
  assert.equal((next[0] as ChatMessage).recording, done);
  assert.equal(next[0].id, 'local-7');
});

test('the same rows come back when the read changed nothing', () => {
  const rows = [notesRow('msg_1', done)];
  assert.equal(adoptServerFields(rows, [serverRow(1, { ...done })]), rows);
  const older = [notesRow('msg_1', done)];
  assert.equal(adoptServerFields(older, [serverRow(1, live)]), older);
  const other = [notesRow('msg_1', live)];
  assert.equal(adoptServerFields(other, [serverRow(9, done)]), other, 'another message’s copy is not this one');
});

/* Every move is a broadcast without notes now (Backend cb99dea6), so the chat
 * reads itself about once a minute while listening and once per change after
 * Stop, and two reads can come back in either order. */

test('a read that comes back older does not take newer notes back', () => {
  const v6 = { ...done, notes: { ...done.notes!, version: 6 } };
  const v7 = { ...done, notes: { ...done.notes!, topic: 'TEST DATA edited', version: 7 } };
  assert.equal(laterRecording(v6, v7), v7);
  assert.equal(laterRecording(v7, v6), null);
  const l4 = { ...live, live_notes: { ...live.live_notes!, version: 4 } };
  assert.equal(laterRecording(l4, live), null, 'live notes version 3 after 4');
});
