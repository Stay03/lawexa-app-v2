'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { AdminExamRun, AdminExamRunDetail } from '@/types/admin-exams';
import { formatCost, stopReasonLabel } from './exam-model';
import { ExamRunStatusBadge } from './ExamScore';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm">{children}</dd>
    </div>
  );
}

/** Which exam, agent and model a run used, who started it, its state and cost. */
export function ExamRunHeader({
  run,
  actions,
  title,
}: {
  run: AdminExamRun | AdminExamRunDetail;
  actions?: ReactNode;
  title?: string;
}) {
  const promptText = 'prompt_text' in run ? run.prompt_text : null;
  const showStop = run.status === 'failed' && (run.stop_reason !== null || run.error !== null);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
        <div className="min-w-0 flex-1 space-y-1">
          <CardTitle className="break-words">
            {title ?? `Run #${run.id}`}
            {run.label && <span className="font-normal text-muted-foreground"> ({run.label})</span>}
          </CardTitle>
          <Link href={`/admin/ai/exams/${run.exam.id}`} className="text-sm text-primary hover:underline">
            {run.exam.name}
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ExamRunStatusBadge status={run.status} progress={run.progress} />
          {actions}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
          <Fact label="Agent">
            <Link href={`/admin/ai/agents/${run.agent.id}`} className="text-primary hover:underline">
              {run.agent.name}
            </Link>
          </Fact>
          <Fact label="Model used">{run.model.name}</Fact>
          <Fact label="Graded by">{run.grader_model?.name ?? '-'}</Fact>
          <Fact label="Turn notes">{run.options.turn_notes === 'on' ? 'On' : 'Off'}</Fact>
          <Fact label="Started by">{run.started_by?.name ?? 'unknown'}</Fact>
          <Fact label="Started">{run.started_at ? format(new Date(run.started_at), 'PPp') : 'Not yet'}</Fact>
          <Fact label="Finished">{run.finished_at ? format(new Date(run.finished_at), 'PPp') : '-'}</Fact>
          <Fact label="Cost">
            <span className="tabular-nums">
              {formatCost(run.cost.cost_usd)} + {formatCost(run.cost.grader_cost_usd)} grading
            </span>
          </Fact>
          <Fact label="Calls">
            <span className="tabular-nums">
              {run.cost.calls} of {run.cost.cap}
            </span>
          </Fact>
          <Fact label="Prompt version">
            <span className="font-mono text-xs">{run.prompt_hash ? run.prompt_hash.slice(0, 8) : '-'}</span>
          </Fact>
        </dl>
        {showStop && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 space-y-1">
              <p className="font-medium">
                Stopped{run.stop_reason ? `: ${stopReasonLabel(run.stop_reason)}` : ''}
              </p>
              {run.error && <p className="break-words">{run.error}</p>}
            </div>
          </div>
        )}
        {promptText && (
          <Collapsible>
            <CollapsibleTrigger className="text-sm text-primary hover:underline">
              Prompt the run sent{run.prompt_hash ? ` (${run.prompt_hash.slice(0, 8)})` : ''}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-3 text-xs">
                {promptText}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  );
}
