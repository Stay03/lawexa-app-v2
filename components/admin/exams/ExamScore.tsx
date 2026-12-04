'use client';

import { Check, Minus, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  EXAM_GRADE_KEYS,
  type ExamGradeKey,
  type ExamRunStatus,
  type ExamRunSummary,
  type ExamTurnGrades,
} from '@/types/admin-exams';
import {
  EXAM_GRADE_LABELS,
  EXAM_RUN_STATUS_LABELS,
  averagePasses,
  deltaTone,
  formatDelta,
  formatScore,
  gradeState,
  progressPercent,
  scoreDelta,
} from './exam-model';

/** Pass and fail colours: the pass green other admin pages use, with its dark-mode shade. */
const PASS_TEXT = 'text-emerald-700 dark:text-emerald-400';
const FAIL_TEXT = 'text-destructive';

export function ExamRunStatusBadge({
  status,
  progress,
}: {
  status: ExamRunStatus;
  progress?: { done_turns: number; total_turns: number };
}) {
  const percent = progress ? progressPercent(progress) : 0;
  const working = status === 'queued' || status === 'running';
  return (
    <div className="flex min-w-[96px] flex-col gap-1">
      <Badge
        variant={status === 'failed' ? 'destructive' : status === 'completed' ? 'default' : 'secondary'}
        className="w-fit"
      >
        {EXAM_RUN_STATUS_LABELS[status]}
      </Badge>
      {working && progress && (
        <div className="flex items-center gap-2">
          <div
            className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Turns answered"
          >
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {progress.done_turns}/{progress.total_turns}
          </span>
        </div>
      )}
    </div>
  );
}

/** An average score with a tick at 0.70 or above. */
export function ExamAverage({ score }: { score: number | null | undefined }) {
  const passes = averagePasses(score);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-mono text-xs tabular-nums',
        passes === null ? 'text-muted-foreground' : passes ? PASS_TEXT : FAIL_TEXT,
      )}
    >
      {formatScore(score)}
      {passes === true && <Check className="h-3 w-3" aria-label="pass" />}
      {passes === false && <X className="h-3 w-3" aria-label="below 0.70" />}
    </span>
  );
}

/** The four averages of a run, with review and failed counts; given `before`, the change from it. */
export function ExamScoreStrip({ summary, before }: { summary: ExamRunSummary | null; before?: ExamRunSummary | null }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {EXAM_GRADE_KEYS.map((key) => {
        const delta = before !== undefined ? scoreDelta(before?.[key], summary?.[key]) : null;
        const tone = deltaTone(delta);
        return (
          <div key={key} className="min-w-0 rounded-lg border bg-muted/20 p-3">
            <p className="truncate text-xs text-muted-foreground" title={EXAM_GRADE_LABELS[key]}>
              {EXAM_GRADE_LABELS[key]}
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-lg font-semibold">
                <ExamAverage score={summary?.[key]} />
              </span>
              {tone !== 'none' && (
                <span
                  className={cn(
                    'font-mono text-xs tabular-nums',
                    tone === 'up' && PASS_TEXT,
                    tone === 'down' && FAIL_TEXT,
                    tone === 'same' && 'text-muted-foreground',
                  )}
                >
                  {formatDelta(delta)}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <div className="rounded-lg border bg-muted/20 p-3">
        <p className="text-xs text-muted-foreground">Needs review</p>
        <p className="mt-1 text-lg font-semibold tabular-nums">{summary?.needs_review_count ?? 0}</p>
      </div>
      <div className="rounded-lg border bg-muted/20 p-3">
        <p className="text-xs text-muted-foreground">Failed turns</p>
        <p className="mt-1 text-lg font-semibold tabular-nums">{summary?.failed_turns_count ?? 0}</p>
      </div>
    </div>
  );
}

function GradeChip({ gradeKey, grades }: { gradeKey: ExamGradeKey; grades: ExamTurnGrades }) {
  const grade = grades[gradeKey];
  const state = gradeState(grade);
  const label = EXAM_GRADE_LABELS[gradeKey];
  if (!grade) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-1 text-xs text-muted-foreground">
        <Minus className="h-3 w-3" />
        {label}: not tested
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          state === 'pass' ? PASS_TEXT : FAIL_TEXT,
        )}
      >
        {state === 'pass' ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
        <span className="text-foreground">{label}</span>
        <span className="font-mono tabular-nums">{formatScore(grade.score)}</span>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm">
        <p className="font-medium">
          {label}: {formatScore(grade.score)} ({state === 'pass' ? 'pass' : 'below 0.70'})
        </p>
        <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{grade.reason}</p>
      </PopoverContent>
    </Popover>
  );
}

/** A turn's four grades; each opens the grader's reason. */
export function ExamGradeChips({ grades }: { grades: ExamTurnGrades | null }) {
  if (!grades) return <p className="text-xs text-muted-foreground">Not graded yet.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {EXAM_GRADE_KEYS.map((key) => (
        <GradeChip key={key} gradeKey={key} grades={grades} />
      ))}
    </div>
  );
}
