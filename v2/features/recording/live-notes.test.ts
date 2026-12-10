import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFinishedNotes, readLiveNotes, readRecordingMeta } from '@/lib/utils/recording-meta';
import { clearLiveNotes, drawsAsNotes, heldNotesFor, pickNewer, putLiveNotes } from './live-notes-store';
import { LiveSegmentSender, SEGMENT_BATCH_MAX } from './live-segments';
import { isNotesMessage, recordingNotesView } from './recording-notes-model';

/* Take Notes' live notes (Arthur's spec f1204b64; Backend's contract,
 * 9 December 2026). TEST DATA throughout. */

const live = (version: number, summary = 'Frustration ends a contract when no one is at fault.') => ({
  version,
  summary,
  key_points: ['Taylor v Caldwell: subject matter destroyed'],
  decisions: [],
  action_items: ['Read chapter 12'],
  updated_at: '2026-12-09T01:00:00Z',
});

const finished = {
  topic: 'Week 9 lecture, frustration of contract',
  summary: 'Dr Bello set out when a contract is discharged by frustration.',
  key_points: ['Krell v Henry: shared purpose fails'],
  decisions: ['The tutorial covers the 1943 Act'],
  action_items: [{ owner: 'You', text: 'read chapter 12' }, 'post the past exam question', { owner: null, text: '' }],
};

test('the message metadata reads the stage, the live notes and the finished notes; an older message keeps its shape', () => {
  const meta = readRecordingMeta({ type: 'recording', recording_uuid: 'TEST-rec', stage: 'recording', live_notes: live(3) });
  assert.equal(meta?.stage, 'recording');
  assert.equal(meta?.live_notes?.version, 3);
  assert.equal(meta?.notes, undefined);

  const old = readRecordingMeta({ type: 'recording', recording_uuid: 'TEST-old', duration_seconds: 60 });
  assert.deepEqual(Object.keys(old ?? {}).sort(), ['audio_file', 'duration_seconds', 'recording_uuid', 'speaker_count', 'transcript_file']);
  assert.equal(isNotesMessage(old), false);
  assert.equal(isNotesMessage(meta), true);

  // An unknown stage is dropped, not passed on.
  assert.equal(readRecordingMeta({ type: 'recording', recording_uuid: 'TEST-x', stage: 'paused' })?.stage, undefined);
});

test('live notes need a version; empty lines are dropped', () => {
  assert.equal(readLiveNotes({ summary: 'no version' }), null);
  assert.deepEqual(readLiveNotes({ version: 1, summary: '  ', key_points: ['a', '', 3], decisions: null, action_items: ['b'] }), {
    version: 1,
    summary: null,
    key_points: ['a'],
    decisions: [],
    action_items: ['b'],
    updated_at: null,
  });
});

test('finished notes need a topic and a summary; action items take an owner or a plain line', () => {
  assert.equal(readFinishedNotes({ summary: 'no topic' }), null);
  assert.deepEqual(readFinishedNotes(finished)?.action_items, [
    { owner: 'You', text: 'read chapter 12' },
    { owner: null, text: 'post the past exam question' },
  ]);
});

test('a broadcast replaces the held notes only with a higher version, so late arrivals cannot go back', () => {
  clearLiveNotes();
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec', live_notes: live(2, 'second') }), true);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec', live_notes: live(1, 'first, late') }), false);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec', live_notes: live(2, 'same again') }), false);
  assert.equal(heldNotesFor('TEST-rec')?.live.summary, 'second');
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec', live_notes: live(3, 'third'), notes: finished }), true);
  assert.equal(heldNotesFor('TEST-rec')?.notes?.topic, finished.topic);
  // Unreadable payloads change nothing.
  assert.equal(putLiveNotes({ live_notes: live(9) }), false);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec', live_notes: { summary: 'x' } }), false);
  clearLiveNotes();
});

test('the message and the broadcast: the newer live notes win', () => {
  assert.equal(pickNewer(live(4), live(2))?.version, 4);
  assert.equal(pickNewer(live(1), live(5))?.version, 5);
  assert.equal(pickNewer(null, live(1))?.version, 1);
  assert.equal(pickNewer(undefined, undefined), null);
});

test('the card: listening, writing after Stop, failed, then "Notes: {topic}"; an old message keeps the recording card', () => {
  const base = { duration_seconds: 2880, speaker_count: 3 };
  assert.equal(recordingNotesView({ ...base, stage: 'recording' }, null, null).kind, 'live');
  assert.equal(recordingNotesView({ ...base, stage: 'summarising' }, live(4), null).kind, 'writing');
  assert.equal(recordingNotesView({ ...base, stage: 'done' }, live(4), null).kind, 'writing');
  assert.equal(recordingNotesView({ ...base, stage: 'failed', error: 'It failed.' }, null, null).kind, 'failed');
  const done = recordingNotesView({ ...base, stage: 'done' }, live(4), readFinishedNotes(finished));
  assert.equal(done.kind, 'final');
  assert.equal(done.kind === 'final' && done.title, 'Notes: Week 9 lecture, frustration of contract');
  assert.equal(done.kind === 'final' && done.subtitle, '48 min · 3 speakers');
  assert.equal(recordingNotesView({ ...base }, null, null).kind, 'card');
});

test('settled lines go in numbered batches of at most 50; a failed batch goes again; 409 ends the sending', async () => {
  const sent: number[][] = [];
  let fail: 'no' | 'once' | 'stopped' = 'no';
  const stopped = new Error('stopped');
  const sender = new LiveSegmentSender(
    async (batch) => {
      if (fail === 'once') {
        fail = 'no';
        throw new Error('network');
      }
      if (fail === 'stopped') throw stopped;
      sent.push(batch.map((segment) => segment.seq));
    },
    (error) => error === stopped,
  );

  for (let line = 0; line < SEGMENT_BATCH_MAX + 5; line += 1) sender.push(`line ${line}`, line);
  sender.push('   ', 99);
  await sender.flush();
  assert.deepEqual(sent.map((batch) => batch.length), [50, 5]);
  assert.equal(sent[1][4], 54);

  sender.push('after a drop', 60);
  fail = 'once';
  await sender.flush();
  assert.equal(sender.pending().length, 1, 'kept for the next send');
  await sender.flush();
  assert.deepEqual(sent.at(-1), [55]);

  sender.push('after stop', 70);
  fail = 'stopped';
  await sender.flush();
  sender.push('ignored', 71);
  assert.equal(sender.pending().length, 0);
});

test('the numbering carries on from the stored count after a reload; it never restarts at 0', async () => {
  let stored = 7;
  const store = { read: () => stored, write: (next: number) => { stored = next; } };
  const sent: number[] = [];
  const sender = new LiveSegmentSender(async (batch) => { sent.push(...batch.map((segment) => segment.seq)); }, () => false, store);
  sender.push('after the reload', 1);
  sender.push('and on', 2);
  await sender.flush();
  assert.deepEqual(sent, [7, 8]);
  assert.equal(stored, 9);
});

test('"No speech recorded" has a topic and no summary: still the finished notes', () => {
  const notes = readFinishedNotes({ topic: 'No speech recorded', summary: '', key_points: [], decisions: [], action_items: [] });
  assert.equal(notes?.topic, 'No speech recorded');
  assert.equal(recordingNotesView({ stage: 'done', duration_seconds: 30, speaker_count: null }, null, notes).kind, 'final');
});

test('a chat message posted at Start with no stage turns into the notes when its first live update arrives', () => {
  clearLiveNotes();
  // As Backend posts it at Start (10 December 2026): no stage, live_notes and notes null.
  const atStart = readRecordingMeta({
    type: 'recording',
    recording_uuid: 'TEST-rec-start',
    source: 'mic',
    duration_seconds: null,
    speaker_count: null,
    audio_file: null,
    transcript_file: null,
    live_notes: null,
    notes: null,
  });
  assert.equal(drawsAsNotes(atStart), false);

  // Another recording's update leaves it alone.
  putLiveNotes({ recording_uuid: 'TEST-rec-other', target: { type: 'conversation', uuid: 'TEST-chat' }, version: 1, live_notes: live(1) });
  assert.equal(drawsAsNotes(atStart), false);

  putLiveNotes({ recording_uuid: 'TEST-rec-start', target: { type: 'conversation', uuid: 'TEST-chat' }, version: 1, live_notes: live(1) });
  assert.equal(drawsAsNotes(atStart), true);
  // The card then shows the live notes, not the plain recording card.
  const held = heldNotesFor('TEST-rec-start');
  assert.equal(recordingNotesView({ duration_seconds: null, speaker_count: null }, held?.live ?? null, null).kind, 'live');
});

test('an older recording message with nothing held keeps its card; one whose metadata says notes is notes', () => {
  clearLiveNotes();
  assert.equal(drawsAsNotes(readRecordingMeta({ type: 'recording', recording_uuid: 'TEST-old', duration_seconds: 60 })), false);
  assert.equal(drawsAsNotes(readRecordingMeta({ type: 'recording', recording_uuid: 'TEST-new', stage: 'recording' })), true);
  assert.equal(drawsAsNotes(null), false);
  assert.equal(drawsAsNotes(undefined), false);
});
