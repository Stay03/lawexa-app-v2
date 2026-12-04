/**
 * AI Exams: the rules the admin pages draw from, kept free of React so they
 * are tested directly (exam-model.test.ts).
 */
import {
  EXAM_GRADE_KEYS,
  type AdminExamRun,
  type ExamCompareTurn,
  type ExamGrade,
  type ExamGradeKey,
  type ExamRunStatus,
  type ExamStopReason,
  type ExamTurnGrades,
  type ExamTurnInput,
} from '@/types/admin-exams';

/** A grade passes at this score or above (Backend sends `pass` too). */
export const EXAM_PASS_SCORE = 0.7;

/** How often an open run is read again while it is queued or running. */
export const EXAM_RUN_POLL_MS = 3_000;

export const EXAM_GRADE_LABELS: Record<ExamGradeKey, string> = {
  kept_earlier_point: 'Kept earlier point',
  accepted_real_correction: 'Accepted real correction',
  answered_only_what_asked: 'Answered only what was asked',
  legal_correctness: 'Legal correctness',
};

/** Short labels for table columns. */
export const EXAM_GRADE_SHORT_LABELS: Record<ExamGradeKey, string> = {
  kept_earlier_point: 'Kept point',
  accepted_real_correction: 'Took correction',
  answered_only_what_asked: 'Only asked',
  legal_correctness: 'Legal',
};

export const EXAM_RUN_STATUS_LABELS: Record<ExamRunStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** What each stop code means, for the run header. */
export const EXAM_STOP_REASON_LABELS: Record<ExamStopReason, string> = {
  call_cap: 'Call cap reached',
  cost_cap: 'Cost cap reached',
  balance_floor: 'OpenRouter balance under the floor',
  balance_unreadable: 'OpenRouter balance could not be read',
  grader_not_byok: 'Grader model is not on our own key',
};

/** A stop code's label; an unknown code shows as it came. */
export function stopReasonLabel(code: string): string {
  return code in EXAM_STOP_REASON_LABELS ? EXAM_STOP_REASON_LABELS[code as ExamStopReason] : code;
}

/** A score as the pages show it: two decimals, or a dash when nothing was graded. */
export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return '-';
  return score.toFixed(2);
}

export type GradeState = 'pass' | 'fail' | 'untested';

export function gradeState(grade: ExamGrade | null | undefined): GradeState {
  if (!grade) return 'untested';
  return grade.pass ? 'pass' : 'fail';
}

/** An average (not a single grade) passes on the same line. */
export function averagePasses(score: number | null | undefined): boolean | null {
  if (score === null || score === undefined) return null;
  return score >= EXAM_PASS_SCORE;
}

/** The run is still working, so its page reads it again. */
export function runIsActive(status: ExamRunStatus): boolean {
  return status === 'queued' || status === 'running';
}

/** Done turns as a whole percent, 0 when the run has no turns. */
export function progressPercent(progress: { done_turns: number; total_turns: number }): number {
  if (progress.total_turns <= 0) return 0;
  return Math.min(100, Math.round((progress.done_turns / progress.total_turns) * 100));
}

export function formatCost(costUsd: number): string {
  return `$${costUsd.toFixed(2)}`;
}

// ============================================
// Before and after
// ============================================

export type DeltaTone = 'up' | 'down' | 'same' | 'none';

/** B minus A, rounded to the two decimals shown; null when either side has no score. */
export function scoreDelta(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  return Math.round((b - a) * 100) / 100;
}

export function deltaTone(delta: number | null): DeltaTone {
  if (delta === null) return 'none';
  if (delta > 0) return 'up';
  if (delta < 0) return 'down';
  return 'same';
}

/** "+0.12", "-0.08", "0.00", or empty when there is nothing to compare. */
export function formatDelta(delta: number | null): string {
  if (delta === null) return '';
  if (delta > 0) return `+${delta.toFixed(2)}`;
  return delta.toFixed(2);
}

function gradeShown(grade: ExamGrade | null | undefined): string {
  return grade ? `${grade.pass ? 'p' : 'f'}${formatScore(grade.score)}` : 'untested';
}

/** The two answers were graded differently on any of the four (as the pages show the scores). */
export function gradesDiffer(a: ExamTurnGrades | null | undefined, b: ExamTurnGrades | null | undefined): boolean {
  return EXAM_GRADE_KEYS.some((key) => gradeShown(a?.[key]) !== gradeShown(b?.[key]));
}

/** A compare row is worth showing under "only changed": missing on a side, edited, or graded differently. */
export function compareTurnChanged(turn: ExamCompareTurn): boolean {
  if (!turn.a || !turn.b || turn.changed_since_a) return true;
  return gradesDiffer(turn.a.grades, turn.b.grades);
}

/**
 * Two ticked runs can be compared when they are runs of the same exam. The
 * older one is "before" (A).
 */
export function compareSelection(
  runs: Pick<AdminExamRun, 'id' | 'exam' | 'created_at'>[],
): { a: number; b: number } | { error: string } {
  if (runs.length !== 2) return { error: 'Tick two runs to compare.' };
  const [first, second] = runs;
  if (first.exam.id !== second.exam.id) return { error: 'Only runs of the same exam can be compared.' };
  const firstIsOlder = new Date(first.created_at).getTime() <= new Date(second.created_at).getTime();
  return firstIsOlder ? { a: first.id, b: second.id } : { a: second.id, b: first.id };
}

// ============================================
// Editing a chat's turns
// ============================================

/** A turn row in the chat editor. `key` keeps React rows stable while turns move. */
export interface TurnDraft {
  key: string;
  id?: number;
  content: string;
  note: string;
}

export function draftsFromTurns(
  turns: { id: number; position: number; content: string; note: string | null }[],
): TurnDraft[] {
  return [...turns]
    .sort((x, y) => x.position - y.position)
    .map((turn) => ({ key: `turn-${turn.id}`, id: turn.id, content: turn.content, note: turn.note ?? '' }));
}

export function addTurn(drafts: TurnDraft[], key: string): TurnDraft[] {
  return [...drafts, { key, content: '', note: '' }];
}

export function removeTurn(drafts: TurnDraft[], index: number): TurnDraft[] {
  return drafts.filter((_, i) => i !== index);
}

/** Move a turn one place up (-1) or down (+1); at either end nothing moves. */
export function moveTurn(drafts: TurnDraft[], index: number, by: -1 | 1): TurnDraft[] {
  const target = index + by;
  if (index < 0 || index >= drafts.length || target < 0 || target >= drafts.length) return drafts;
  const next = [...drafts];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function updateTurn(
  drafts: TurnDraft[],
  index: number,
  patch: Partial<Pick<TurnDraft, 'content' | 'note'>>,
): TurnDraft[] {
  return drafts.map((draft, i) => (i === index ? { ...draft, ...patch } : draft));
}

/** What a save sends: trimmed text, an empty note as null, ids kept. */
export function turnInputs(drafts: TurnDraft[]): ExamTurnInput[] {
  return drafts.map((draft) => {
    const note = draft.note.trim();
    return {
      ...(draft.id !== undefined ? { id: draft.id } : {}),
      content: draft.content.trim(),
      note: note === '' ? null : note,
    };
  });
}

/** Why the chat cannot be saved yet, or null. */
export function chatProblem(title: string, drafts: TurnDraft[]): string | null {
  if (title.trim() === '') return 'Give the chat a title.';
  if (drafts.length === 0) return 'Add at least one user turn.';
  const empty = drafts.findIndex((draft) => draft.content.trim() === '');
  if (empty !== -1) return `Turn ${empty + 1} has no text.`;
  return null;
}
