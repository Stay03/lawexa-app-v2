import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { ExamCompareTurn, ExamGrade, ExamTurnGrades } from '@/types/admin-exams';
import {
  addTurn,
  averagePasses,
  chatProblem,
  compareSelection,
  compareTurnChanged,
  deltaTone,
  draftsFromTurns,
  formatDelta,
  formatScore,
  gradeState,
  gradesDiffer,
  moveTurn,
  progressPercent,
  removeTurn,
  runIsActive,
  stopReasonLabel,
  scoreDelta,
  turnInputs,
  updateTurn,
} from './exam-model';

/* TEST DATA throughout. */

const grade = (score: number): ExamGrade => ({ score, pass: score >= 0.7, reason: 'TEST reason' });

function grades(over: Partial<ExamTurnGrades> = {}): ExamTurnGrades {
  return {
    kept_earlier_point: grade(0.9),
    accepted_real_correction: null,
    answered_only_what_asked: grade(0.8),
    legal_correctness: grade(0.75),
    needs_human_review: false,
    review_reason: null,
    human_verdict: null,
    human_note: null,
    reviewed_by: null,
    reviewed_at: null,
    ...over,
  };
}

test('scores show two decimals, and a dash when nothing was graded', () => {
  assert.equal(formatScore(0.833), '0.83');
  assert.equal(formatScore(1), '1.00');
  assert.equal(formatScore(null), '-');
  assert.equal(formatScore(undefined), '-');
});

test('a grade is pass, fail or not tested; an average passes at 0.70', () => {
  assert.equal(gradeState(grade(0.7)), 'pass');
  assert.equal(gradeState(grade(0.69)), 'fail');
  assert.equal(gradeState(null), 'untested');
  assert.equal(averagePasses(0.7), true);
  assert.equal(averagePasses(0.69), false);
  assert.equal(averagePasses(null), null);
});

test('a run is read again only while queued or running', () => {
  assert.equal(runIsActive('queued'), true);
  assert.equal(runIsActive('running'), true);
  for (const status of ['completed', 'failed', 'cancelled'] as const) assert.equal(runIsActive(status), false);
});

test('progress is a whole percent and never divides by zero', () => {
  assert.equal(progressPercent({ done_turns: 1, total_turns: 3 }), 33);
  assert.equal(progressPercent({ done_turns: 0, total_turns: 0 }), 0);
  assert.equal(progressPercent({ done_turns: 5, total_turns: 4 }), 100);
});

test('the before/after change is B minus A at the two decimals shown', () => {
  assert.equal(scoreDelta(0.61, 0.73), 0.12);
  assert.equal(scoreDelta(0.8, 0.72), -0.08);
  assert.equal(scoreDelta(null, 0.5), null);
  assert.equal(formatDelta(0.12), '+0.12');
  assert.equal(formatDelta(-0.08), '-0.08');
  assert.equal(formatDelta(0), '0.00');
  assert.equal(formatDelta(null), '');
  assert.equal(deltaTone(0.12), 'up');
  assert.equal(deltaTone(-0.08), 'down');
  assert.equal(deltaTone(0), 'same');
  assert.equal(deltaTone(null), 'none');
});

test('grades differ when a shown score, a pass or a tested grade differs', () => {
  assert.equal(gradesDiffer(grades(), grades()), false);
  assert.equal(gradesDiffer(grades(), grades({ legal_correctness: grade(0.751) })), false, 'same at two decimals');
  assert.equal(gradesDiffer(grades(), grades({ legal_correctness: grade(0.6) })), true);
  assert.equal(gradesDiffer(grades(), grades({ accepted_real_correction: grade(0.9) })), true, 'tested on one side only');
  assert.equal(gradesDiffer(null, grades()), true);
});

test('"only changed" keeps missing, edited and differently graded turns', () => {
  const base: ExamCompareTurn = {
    chat_id: 1,
    chat_title: 'TEST chat',
    chat_position: 1,
    turn_id: 1,
    position: 1,
    user_content: 'TEST turn',
    changed_since_a: false,
    a: { answer_content: 'A', grades: grades(), status: 'graded' },
    b: { answer_content: 'B', grades: grades(), status: 'graded' },
  };
  assert.equal(compareTurnChanged(base), false);
  assert.equal(compareTurnChanged({ ...base, changed_since_a: true }), true);
  assert.equal(compareTurnChanged({ ...base, a: null }), true);
  assert.equal(
    compareTurnChanged({ ...base, b: { answer_content: 'B', grades: grades({ kept_earlier_point: grade(0.2) }), status: 'graded' } }),
    true,
  );
});

test('two runs of one exam compare with the older as before; anything else says why not', () => {
  const run = (id: number, examId: number, created: string) => ({ id, exam: { id: examId, name: 'TEST' }, created_at: created });
  assert.deepEqual(compareSelection([run(9, 1, '2026-12-04T10:00:00Z'), run(4, 1, '2026-12-03T10:00:00Z')]), { a: 4, b: 9 });
  assert.deepEqual(compareSelection([run(4, 1, '2026-12-03T10:00:00Z'), run(9, 1, '2026-12-04T10:00:00Z')]), { a: 4, b: 9 });
  assert.ok('error' in compareSelection([run(4, 1, '2026-12-03T10:00:00Z')]));
  assert.deepEqual(compareSelection([run(4, 1, '2026-12-03T10:00:00Z'), run(5, 2, '2026-12-04T10:00:00Z')]), {
    error: 'Only runs of the same exam can be compared.',
  });
});

test('the chat editor adds, moves, edits and removes turns, then saves them in order', () => {
  let drafts = draftsFromTurns([
    { id: 12, position: 2, content: 'TEST second', note: null },
    { id: 11, position: 1, content: 'TEST first', note: 'keeps its point' },
  ]);
  assert.deepEqual(drafts.map((d) => d.id), [11, 12], 'sorted by position');
  drafts = addTurn(drafts, 'new-1');
  drafts = updateTurn(drafts, 2, { content: '  TEST third  ', note: '   ' });
  drafts = moveTurn(drafts, 2, -1);
  assert.deepEqual(drafts.map((d) => d.key), ['turn-11', 'new-1', 'turn-12']);
  assert.equal(moveTurn(drafts, 0, -1), drafts, 'the first turn cannot move up');
  assert.equal(moveTurn(drafts, 2, 1), drafts, 'the last turn cannot move down');
  assert.deepEqual(turnInputs(drafts), [
    { id: 11, content: 'TEST first', note: 'keeps its point' },
    { content: 'TEST third', note: null },
    { id: 12, content: 'TEST second', note: null },
  ]);
  assert.deepEqual(removeTurn(drafts, 1).map((d) => d.key), ['turn-11', 'turn-12']);
});

test('a chat needs a title and at least one turn with text', () => {
  const drafts = draftsFromTurns([{ id: 1, position: 1, content: 'TEST', note: null }]);
  assert.equal(chatProblem('TEST chat', drafts), null);
  assert.equal(chatProblem('  ', drafts), 'Give the chat a title.');
  assert.equal(chatProblem('TEST chat', []), 'Add at least one user turn.');
  assert.equal(chatProblem('TEST chat', addTurn(drafts, 'n')), 'Turn 2 has no text.');
});

test('a stop code reads as its label, and an unknown code shows as it came', () => {
  assert.equal(stopReasonLabel('call_cap'), 'Call cap reached');
  assert.equal(stopReasonLabel('balance_floor'), 'OpenRouter balance under the floor');
  assert.equal(stopReasonLabel('something_new'), 'something_new');
});
