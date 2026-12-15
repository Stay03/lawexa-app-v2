import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { RecordingActionItem, RecordingNotes, RecordingSuggestion } from '@/types/recording';
import {
  SUGGESTION_GUARD_MS,
  addToBoardFailure,
  boardItemState,
  dueLabel,
  localDay,
  matchSpokenOwner,
  suggestionState,
  taskTitleFor,
  visibleSuggestions,
} from './recording-notes-actions';

/* Note Taker, after Arthur's yes (thread e425b882, 12 December 2026): action
 * items carry a due date and an "Add to board" in a Space, and suggested
 * actions send at once, show as done with a link to the answer, and can run
 * again after a short double-tap guard. */

const suggestion = (over: Partial<RecordingSuggestion> = {}): RecordingSuggestion => ({
  id: 's1',
  kind: 'minutes',
  label: 'Write meeting minutes',
  prompt: 'Write meeting minutes from these notes',
  answer_message_ref: null,
  ...over,
});

const item = (over: Partial<RecordingActionItem> = {}): RecordingActionItem => ({
  id: 'a1',
  owner: 'Kemi',
  text: 'Send the draft',
  due_date: null,
  task: null,
  ...over,
});

test('a due date reads "by 15 Dec" this year and keeps the year otherwise', () => {
  assert.equal(dueLabel('2026-12-15', '2026-12-12'), 'by 15 Dec');
  assert.equal(dueLabel('2027-01-03', '2026-12-12'), 'by 3 Jan 2027');
  assert.equal(dueLabel(null, '2026-12-12'), null);
  assert.equal(dueLabel(undefined, '2026-12-12'), null);
  assert.equal(dueLabel('Friday', '2026-12-12'), null);
  assert.equal(dueLabel('2026-13-01', '2026-12-12'), null);
});

test('a tapped suggestion waits out the guard, then shows as done and can run again', () => {
  const tapped = 1_000;
  assert.deepEqual(suggestionState(suggestion(), null, 0), { kind: 'ready' });
  assert.deepEqual(suggestionState(suggestion(), tapped, tapped + 10), { kind: 'sending' });
  assert.deepEqual(suggestionState(suggestion({ answer_message_ref: 'm9' }), tapped, tapped + 10), { kind: 'sending' });
  assert.deepEqual(suggestionState(suggestion({ answer_message_ref: 'm9' }), tapped, tapped + SUGGESTION_GUARD_MS), {
    kind: 'done',
    answerRef: 'm9',
  });
  assert.deepEqual(suggestionState(suggestion(), tapped, tapped + SUGGESTION_GUARD_MS), { kind: 'ready' });
});

test('a send that has not settled holds the guard past its time, so a second tap cannot send it twice', () => {
  const tapped = 1_000;
  const late = tapped + SUGGESTION_GUARD_MS * 4;
  assert.deepEqual(suggestionState(suggestion(), tapped, late, true), { kind: 'sending' });
  assert.deepEqual(suggestionState(suggestion({ answer_message_ref: 'm9' }), tapped, late, true), { kind: 'sending' });
  assert.deepEqual(suggestionState(suggestion(), tapped, late, false), { kind: 'ready' });
});

test('notes from before suggestions show none, and at most four show', () => {
  const notes = (suggestions?: RecordingSuggestion[]): RecordingNotes => ({
    topic: 'T',
    summary: '',
    key_points: [],
    decisions: [],
    action_items: [],
    suggestions,
  });
  assert.deepEqual(visibleSuggestions(notes()), []);
  const five = ['a', 'b', 'c', 'd', 'e'].map((id) => suggestion({ id }));
  assert.equal(visibleSuggestions(notes(five)).length, 4);
  assert.deepEqual(visibleSuggestions(notes([suggestion({ prompt: '  ' })])), []);
});

test('Add to board shows only in a Space, only on items with an id, and only once', () => {
  assert.deepEqual(boardItemState(item(), false), { kind: 'none' });
  assert.deepEqual(boardItemState(item({ id: undefined }), true), { kind: 'none' });
  assert.deepEqual(boardItemState(item(), true), { kind: 'add' });
  assert.deepEqual(boardItemState(item({ task: { uuid: 't1', stage: 'queued' } }), true), { kind: 'on-board', taskUuid: 't1' });
});

test('a task title is the item text, one line, within the board limit of 200', () => {
  assert.equal(taskTitleFor(item({ text: '  Send\nthe   draft ' })), 'Send the draft');
  const long = taskTitleFor(item({ text: 'x'.repeat(300) }));
  assert.equal(long.length, 200);
  assert.ok(long.endsWith('…'));
});

test("the reader's day is their local date", () => {
  assert.equal(localDay(new Date(2026, 11, 5, 23, 59)), '2026-12-05');
});

test('a spoken owner starts as the one member it fits, and as nobody when unsure', () => {
  const members = [
    { uuid: 'u1', name: 'Kemi Adeyemi' },
    { uuid: 'u2', name: 'Chidere Okafor' },
    { uuid: 'u3', name: 'Tunde Bello' },
    { uuid: 'u4', name: 'Tunde Ade' },
  ];
  assert.equal(matchSpokenOwner('Kemi', members)?.uuid, 'u1');
  assert.equal(matchSpokenOwner('kemi adeyemi', members)?.uuid, 'u1');
  assert.equal(matchSpokenOwner('Chidera', members)?.uuid, 'u2');
  assert.equal(matchSpokenOwner('Tunde', members), null);
  assert.equal(matchSpokenOwner('Tunde Bello', members)?.uuid, 'u3');
  assert.equal(matchSpokenOwner('Ngozi', members), null);
  assert.equal(matchSpokenOwner(null, members), null);
  // Short names get no slip: "Kim" is not "Kemi".
  assert.equal(matchSpokenOwner('Kim', members), null);
});

test("Add to board says why the task wasn't made", () => {
  assert.equal(
    addToBoardFailure({ message: 'This action item is already on the board', errors: null, status: 422 }),
    'This action item is already on the board',
  );
  assert.equal(
    addToBoardFailure({ message: 'The given data was invalid.', errors: { owner: ['The owner must be a member who can own tasks.'] }, status: 422 }),
    'The owner must be a member who can own tasks.',
  );
  assert.match(addToBoardFailure({ message: 'Not found', errors: null, status: 404 }), /isn’t open to you/);
  assert.match(addToBoardFailure({ message: 'Network error. Please try again.', errors: null, status: 0 }), /connection/);
  assert.equal(addToBoardFailure({ message: 'Server Error', errors: null, status: 500 }), 'The task wasn’t added. Try again.');
});
