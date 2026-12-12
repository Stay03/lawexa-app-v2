import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFinishedNotes, readLiveNotes, readRecordingMeta } from '@/lib/utils/recording-meta';
import { clearLiveNotes, drawsAsNotes, heldNotesFor, newerFinishedNotes, pickNewer, putLiveNotes } from './live-notes-store';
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

/* Tap to edit, Add to board and suggestions (Backend's server side, 12
 * December 2026): the finished notes carry item ids, due dates and tasks,
 * the suggestions, and the note they are saved as. */

const boardNotes = {
  topic: 'TEST DATA moot prep',
  summary: 'TEST DATA summary',
  key_points: [],
  decisions: [],
  action_items: [
    { id: 'a1', owner: 'Kemi', text: 'Send the draft', due_date: '2026-12-15', task: null },
    { id: 'a2', owner: null, text: 'Book the room', due_date: 'Friday', task: { uuid: 't9', stage: 'working' } },
  ],
  suggestions: [
    { id: 's1', kind: 'minutes', label: 'Write meeting minutes', prompt: 'Write meeting minutes from these notes', answer_message_ref: null },
    { id: 's2', kind: 'unknown_kind', label: 'x', prompt: 'y', answer_message_ref: null },
    { id: 's3', kind: 'research_issue', label: 'Research the issue', prompt: 'Research the limitation issue', answer_message_ref: 'msg-uuid' },
  ],
  note: { id: 812, uuid: '812', slug: 'notes-test-data-moot-prep', can_edit: false, edited_at: null },
};

test('finished notes keep item ids, due dates, tasks, known suggestions and their note', () => {
  const read = readFinishedNotes(boardNotes);
  assert.deepEqual(read?.action_items, [
    { owner: 'Kemi', text: 'Send the draft', id: 'a1', due_date: '2026-12-15', task: null },
    { owner: null, text: 'Book the room', id: 'a2', due_date: null, task: { uuid: 't9', stage: 'working' } },
  ]);
  assert.deepEqual(read?.suggestions?.map((s) => [s.id, s.answer_message_ref]), [
    ['s1', null],
    ['s3', 'msg-uuid'],
  ]);
  assert.deepEqual(read?.note, { id: 812, uuid: '812', slug: 'notes-test-data-moot-prep', can_edit: false, edited_at: null });
  // No speech: no suggestions and no note.
  assert.equal(readFinishedNotes({ ...boardNotes, suggestions: [], note: null })?.note, null);
});

test('after Stop, finished notes keep moving at the same live version, and an older notes version is dropped', () => {
  clearLiveNotes();
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec2', live_notes: live(5, 'last'), notes: { ...boardNotes, version: 6 } }), true);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec2', live_notes: live(5, 'last') }), false);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec2', live_notes: live(5, 'last'), notes: { ...boardNotes, topic: 'TEST DATA edited', version: 7 } }), true);
  assert.equal(heldNotesFor('TEST-rec2')?.notes?.topic, 'TEST DATA edited');
  // A late arrival of version 6 does not take the edit back.
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec2', live_notes: live(5, 'last'), notes: { ...boardNotes, version: 6 } }), false);
  assert.equal(putLiveNotes({ recording_uuid: 'TEST-rec2', live_notes: live(4, 'older'), notes: finished }), false);
  clearLiveNotes();
});

test("the newer finished notes show, with the reader's own edit right from the message", () => {
  const fromMessage = readFinishedNotes({ ...boardNotes, version: 5, note: { ...boardNotes.note, can_edit: true } });
  const withTask = readFinishedNotes({
    ...boardNotes,
    version: 6,
    action_items: [{ ...boardNotes.action_items[0], task: { uuid: 't1', stage: 'queued' } }],
  });
  // The broadcast is newer: it wins, keeping the message's can_edit.
  const shown = newerFinishedNotes(fromMessage, withTask);
  assert.equal(shown?.action_items[0].task?.uuid, 't1');
  assert.equal(shown?.note?.can_edit, true);
  // A message read again at a higher version wins over an older broadcast.
  const reread = readFinishedNotes({ ...boardNotes, version: 7 });
  assert.equal(newerFinishedNotes(reread, withTask), reread);
  // Same version (or a server from before versions): the broadcast, unless the message holds a later edit.
  const sameNoVersion = readFinishedNotes(boardNotes);
  const taskNoVersion = readFinishedNotes({ ...boardNotes, action_items: [{ ...boardNotes.action_items[0], task: { uuid: 't2', stage: 'queued' } }] });
  assert.equal(newerFinishedNotes(sameNoVersion, taskNoVersion)?.action_items[0].task?.uuid, 't2');
  const editedMessage = readFinishedNotes({ ...boardNotes, note: { ...boardNotes.note, edited_at: '2026-12-12T03:00:00Z' } });
  assert.equal(newerFinishedNotes(editedMessage, taskNoVersion), editedMessage);
  // Either side missing.
  assert.equal(newerFinishedNotes(null, withTask), withTask);
  assert.equal(newerFinishedNotes(fromMessage, null), fromMessage);
});
