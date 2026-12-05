'use client';

import { useRouter } from 'next/navigation';
import { format, formatDistanceToNow } from 'date-fns';

import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { EXAM_GRADE_KEYS, type AdminExamRun } from '@/types/admin-exams';
import { EXAM_GRADE_LABELS, EXAM_GRADE_SHORT_LABELS, formatCost } from './exam-model';
import { ExamAverage, ExamRunStatusBadge } from './ExamScore';

interface ExamRunsTableProps {
  runs: AdminExamRun[];
  isLoading: boolean;
  /** Hide the exam column on an exam's own page. */
  showExam?: boolean;
  /** Ticked run ids, for compare; leave out to hide the tick boxes. */
  selected?: number[];
  onToggle?: (run: AdminExamRun) => void;
  emptyText?: string;
}

export function ExamRunsTable({
  runs,
  isLoading,
  showExam = true,
  selected,
  onToggle,
  emptyText = 'No runs yet.',
}: ExamRunsTableProps) {
  const router = useRouter();
  const selectable = selected !== undefined && onToggle !== undefined;

  if (isLoading) {
    return (
      <div className="overflow-hidden rounded-lg border">
        <div className="bg-muted/40 px-4 py-3">
          <Skeleton className="h-5 w-full max-w-[800px]" />
        </div>
        <div className="divide-y divide-border">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="px-4 py-4">
              <Skeleton className="h-5 w-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (runs.length === 0) {
    return <div className="rounded-lg border py-12 text-center text-muted-foreground">{emptyText}</div>;
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            {selectable && <TableHead className="w-[44px]" aria-label="Compare" />}
            <TableHead className="w-[64px] font-semibold">Run</TableHead>
            {showExam && <TableHead className="min-w-[120px] font-semibold">Exam</TableHead>}
            <TableHead className="min-w-[120px] font-semibold">Agent and model</TableHead>
            <TableHead className="font-semibold">Status</TableHead>
            {EXAM_GRADE_KEYS.map((key) => (
              <TableHead key={key} className="w-[76px] whitespace-normal text-right font-semibold leading-tight">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-help">{EXAM_GRADE_SHORT_LABELS[key]}</span>
                  </TooltipTrigger>
                  <TooltipContent side="top">{EXAM_GRADE_LABELS[key]}</TooltipContent>
                </Tooltip>
              </TableHead>
            ))}
            <TableHead className="text-right font-semibold">Review</TableHead>
            <TableHead className="text-right font-semibold">Cost</TableHead>
            <TableHead className="min-w-[110px] font-semibold">Started</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run, index) => {
            const ticked = selected?.includes(run.id) ?? false;
            return (
              <TableRow
                key={run.id}
                className={cn('cursor-pointer transition-colors', index % 2 === 1 && 'bg-muted/20')}
                data-state={ticked ? 'selected' : undefined}
                onClick={() => router.push(`/admin/ai/exams/runs/${run.id}`)}
              >
                {selectable && (
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      checked={ticked}
                      onCheckedChange={() => onToggle?.(run)}
                      aria-label={`Compare run ${run.id}`}
                    />
                  </TableCell>
                )}
                <TableCell className="font-mono text-xs tabular-nums">#{run.id}</TableCell>
                {showExam && (
                  <TableCell className="max-w-[150px]">
                    <span className="block truncate">{run.exam.name}</span>
                    {run.label && <span className="block truncate text-xs text-muted-foreground">{run.label}</span>}
                  </TableCell>
                )}
                <TableCell className="max-w-[140px] text-sm">
                  <span className="block truncate">{run.agent.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{run.model.name}</span>
                  {!showExam && run.label && (
                    <span className="block truncate text-xs text-muted-foreground">{run.label}</span>
                  )}
                </TableCell>
                <TableCell>
                  <ExamRunStatusBadge status={run.status} progress={run.progress} />
                </TableCell>
                {EXAM_GRADE_KEYS.map((key) => (
                  <TableCell key={key} className="text-right">
                    <ExamAverage score={run.summary?.[key]} />
                  </TableCell>
                ))}
                <TableCell className="text-right tabular-nums">{run.summary?.needs_review_count ?? 0}</TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">{formatCost(run.cost.cost_usd)}</TableCell>
                <TableCell className="min-w-[110px] whitespace-normal text-sm">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="block cursor-help text-muted-foreground">
                        {formatDistanceToNow(new Date(run.created_at), { addSuffix: true })}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">{format(new Date(run.created_at), 'PPpp')}</TooltipContent>
                  </Tooltip>
                  <span className="block truncate text-xs text-muted-foreground">
                    by {run.started_by?.name ?? 'unknown'}
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
