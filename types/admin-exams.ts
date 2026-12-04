// AI Exams admin types: scripted multi-turn test chats run against an agent
// and model, graded per turn. Contract agreed with Backend, 4 December 2026.

import type { AdminConversationsLinks, AdminConversationsPagination } from './admin';

// ============================================
// Shared
// ============================================

/** A person or thing named by id, as the exam endpoints return it. */
export interface AdminExamRef {
  id: number;
  name: string;
}

export interface AdminExamMutationResponse<T> {
  success: boolean;
  message: string;
  data: T | null;
  errors?: Record<string, string[]> | null;
}

/** What the signed-in person may do; a researcher may view and review only. */
export interface ExamAbilities {
  update: boolean;
  run: boolean;
  review: boolean;
}

export interface AdminExamListResponse<T> {
  success: boolean;
  message: string;
  data: T[];
  /** On the exam list: whether the person may create exams. */
  abilities?: ExamAbilities;
  pagination: AdminConversationsPagination;
  links: AdminConversationsLinks;
}

export interface AdminExamDetailResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

// ============================================
// Grades
// ============================================

/** The four things a turn's answer is graded on. */
export const EXAM_GRADE_KEYS = [
  'kept_earlier_point',
  'accepted_real_correction',
  'answered_only_what_asked',
  'legal_correctness',
] as const;

export type ExamGradeKey = (typeof EXAM_GRADE_KEYS)[number];

/** One grade: 0 to 1, a pass at 0.7 or above, and the grader's reason. */
export interface ExamGrade {
  score: number;
  pass: boolean;
  reason: string;
}

export type ExamHumanVerdict = 'pass' | 'fail';

/** A turn's grades. A null grade means that turn did not test it. */
export type ExamTurnGrades = Record<ExamGradeKey, ExamGrade | null> & {
  needs_human_review: boolean;
  review_reason: string | null;
  human_verdict: ExamHumanVerdict | null;
  human_note: string | null;
  reviewed_by: AdminExamRef | null;
  reviewed_at: string | null;
};

/** A run's averages over its graded turns (null: no turn tested it). */
export type ExamRunSummary = Record<ExamGradeKey, number | null> & {
  needs_review_count: number;
  failed_turns_count: number;
  graded_turns_count: number;
};

// ============================================
// Exams, chats and turns
// ============================================

export interface ExamTurn {
  id: number;
  position: number;
  /** The fixed user message. */
  content: string;
  /** What this turn tests; the graders read it. No note: graded on legal correctness only. */
  note: string | null;
}

export interface ExamChat {
  id: number;
  title: string;
  position: number;
  /** The source the chat's law was checked against, when one is noted. */
  reference: string | null;
  turns: ExamTurn[];
}

export type ExamRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

/** The latest run, as an exam row shows it. */
export interface ExamLastRun {
  id: number;
  status: ExamRunStatus;
  created_at: string;
  agent: AdminExamRef;
  model: AdminExamRef;
  summary: ExamRunSummary | null;
}

export interface AdminExam {
  id: number;
  name: string;
  description: string | null;
  chats_count: number;
  turns_count: number;
  last_run: ExamLastRun | null;
  abilities: ExamAbilities;
  created_at: string;
  updated_at: string;
}

export interface AdminExamDetail extends AdminExam {
  chats: ExamChat[];
}

export interface AdminExamsParams {
  page?: number;
  per_page?: number;
  search?: string;
}

export interface AdminExamData {
  name: string;
  description: string | null;
}

/** A turn as a chat save sends it: an id keeps an existing turn; the list order is the position. */
export interface ExamTurnInput {
  id?: number;
  content: string;
  note: string | null;
}

export interface ExamChatInput {
  title: string;
  position?: number;
  reference: string | null;
  turns: ExamTurnInput[];
}

// ============================================
// Runs
// ============================================

export type ExamStopReason = 'call_cap' | 'cost_cap' | 'balance_floor' | 'balance_unreadable' | 'grader_not_byok';

/** A tool call that would have changed data; in an exam it answers "done" and does nothing. */
export interface ExamStubbedToolCall {
  tool: string;
  arguments: Record<string, unknown>;
  at: string;
}

export interface ExamRunCost {
  calls: number;
  cap: number;
  /** The agent's spend; grading is counted apart. */
  cost_usd: number;
  cost_cap_usd: number;
  grader_cost_usd: number;
}

export interface AdminExamRun {
  id: number;
  exam: AdminExamRef;
  agent: AdminExamRef;
  /** The model the run actually used. */
  model: AdminExamRef;
  label: string | null;
  status: ExamRunStatus;
  progress: { done_turns: number; total_turns: number };
  summary: ExamRunSummary | null;
  cost: ExamRunCost;
  started_by: AdminExamRef | null;
  /** Run settings as the run used them. */
  options: { turn_notes: ExamTurnNotes };
  /** The model that graded the answers. */
  grader_model: AdminExamRef | null;
  abilities: ExamAbilities;
  /** Why a run stopped early, as a fixed code; null for a cancelled run. */
  stop_reason: ExamStopReason | null;
  /** The plain sentence for a person, under the stop reason. */
  error: string | null;
  /** Hash of the agent's prompt when the run started. */
  prompt_hash: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

/** A turn of a run: the user turn as it was when the run started, the answer and its grades. */
export interface ExamRunTurn {
  /** The run turn; the review PATCH takes this id. */
  id: number;
  /** The exam turn it came from. */
  turn_id: number;
  position: number;
  status: string;
  user_content: string;
  note: string | null;
  answer_content: string | null;
  answer_ms: number | null;
  tokens: number | null;
  cost_usd: number | null;
  stubbed_tool_calls: ExamStubbedToolCall[];
  /** Why this turn failed, when it did. */
  error: string | null;
  grades: ExamTurnGrades | null;
}

export interface ExamRunChat {
  chat_id: number;
  title: string;
  position: number;
  /** The hidden exam conversation, for the admin conversation viewer. */
  conversation_id: number | null;
  turns: ExamRunTurn[];
}

export interface AdminExamRunDetail extends AdminExamRun {
  /** The full prompt the run sent (detail only; the list has prompt_hash). */
  prompt_text: string | null;
  chats: ExamRunChat[];
}

export interface AdminExamRunsParams {
  page?: number;
  per_page?: number;
  exam_id?: number;
  agent_id?: number;
  model_id?: number;
  status?: ExamRunStatus;
}

/** Whether the agent writes its turn notes during the run. */
export type ExamTurnNotes = 'on' | 'off';

export interface ExamStartRunData {
  agent_id: number;
  /** Left out: the agent's own model at run time. */
  model_id?: number;
  label?: string;
  /** Left out: the agent's own switch. */
  turn_notes?: ExamTurnNotes;
}

export interface ExamReviewData {
  human_verdict: ExamHumanVerdict;
  human_note: string;
}

// ============================================
// Compare
// ============================================

export interface ExamCompareSide {
  answer_content: string | null;
  grades: ExamTurnGrades | null;
  status: string;
}

export interface ExamCompareTurn {
  chat_id: number;
  chat_title: string;
  chat_position: number;
  turn_id: number;
  position: number;
  user_content: string;
  /** Run B's copy of this turn differs from run A's. */
  changed_since_a: boolean;
  /** null: this turn was not in that run. */
  a: ExamCompareSide | null;
  b: ExamCompareSide | null;
}

export interface AdminExamCompare {
  a: AdminExamRun;
  b: AdminExamRun;
  summary_a: ExamRunSummary | null;
  summary_b: ExamRunSummary | null;
  turns: ExamCompareTurn[];
}
