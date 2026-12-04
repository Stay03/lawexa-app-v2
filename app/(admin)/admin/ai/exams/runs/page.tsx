'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { GitCompare } from 'lucide-react';

import { AdminPagination } from '@/components/admin';
import { ExamRunsTable } from '@/components/admin/exams/ExamRunsTable';
import { EXAM_RUN_STATUS_LABELS, compareSelection } from '@/components/admin/exams/exam-model';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminAiAgents, useAdminAiModels } from '@/lib/hooks/useAdminAi';
import { useAdminExamRuns, useAdminExams } from '@/lib/hooks/useAdminExams';
import type { AdminExamRun, AdminExamRunsParams, ExamRunStatus } from '@/types/admin-exams';

const ANY = 'any';
const STATUSES = Object.keys(EXAM_RUN_STATUS_LABELS) as ExamRunStatus[];

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Select value={value ?? ANY} onValueChange={(next) => onChange(next === ANY ? undefined : next)}>
      <SelectTrigger className="w-full sm:w-[180px]" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>Any {label.toLowerCase()}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ExamRunsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [ticked, setTicked] = useState<AdminExamRun[]>([]);

  const params = useMemo<AdminExamRunsParams>(() => {
    const number = (key: string) => (searchParams.get(key) ? Number(searchParams.get(key)) : undefined);
    const status = searchParams.get('status') as ExamRunStatus | null;
    return {
      page: number('page') ?? 1,
      exam_id: number('exam_id'),
      agent_id: number('agent_id'),
      model_id: number('model_id'),
      status: status && STATUSES.includes(status) ? status : undefined,
    };
  }, [searchParams]);

  const { data, isLoading } = useAdminExamRuns(params);
  const { data: examsData } = useAdminExams({ per_page: 100 });
  const { data: agentsData } = useAdminAiAgents({ per_page: 100 });
  const { data: modelsData } = useAdminAiModels({ per_page: 100 });

  const updateParams = useCallback(
    (updates: Partial<Record<keyof AdminExamRunsParams, string | number | undefined>>) => {
      const next = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value === undefined || value === '') next.delete(key);
        else next.set(key, String(value));
      });
      const query = next.toString();
      router.push(query ? `/admin/ai/exams/runs?${query}` : '/admin/ai/exams/runs');
    },
    [router, searchParams],
  );

  const selection = compareSelection(ticked);
  const toggle = (run: AdminExamRun) =>
    setTicked((current) =>
      current.some((item) => item.id === run.id)
        ? current.filter((item) => item.id !== run.id)
        : [...current, run].slice(-2),
    );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="min-w-0 space-y-1">
            <CardTitle>Exam runs</CardTitle>
            <CardDescription>Tick two runs of the same exam to compare them, before and after.</CardDescription>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Button
              disabled={'error' in selection}
              onClick={() => {
                if ('a' in selection) router.push(`/admin/ai/exams/runs/compare?a=${selection.a}&b=${selection.b}`);
              }}
            >
              <GitCompare className="mr-2 h-4 w-4" />
              Compare
            </Button>
            {ticked.length > 0 && 'error' in selection && (
              <span className="text-xs text-muted-foreground">{selection.error}</span>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <FilterSelect
              label="Exam"
              value={params.exam_id?.toString()}
              options={(examsData?.data ?? []).map((exam) => ({ value: String(exam.id), label: exam.name }))}
              onChange={(value) => updateParams({ exam_id: value, page: undefined })}
            />
            <FilterSelect
              label="Agent"
              value={params.agent_id?.toString()}
              options={(agentsData?.data ?? []).map((agent) => ({
                value: String(agent.id),
                label: agent.display_name || agent.name,
              }))}
              onChange={(value) => updateParams({ agent_id: value, page: undefined })}
            />
            <FilterSelect
              label="Model"
              value={params.model_id?.toString()}
              options={(modelsData?.data ?? []).map((model) => ({ value: String(model.id), label: model.name }))}
              onChange={(value) => updateParams({ model_id: value, page: undefined })}
            />
            <FilterSelect
              label="Status"
              value={params.status}
              options={STATUSES.map((status) => ({ value: status, label: EXAM_RUN_STATUS_LABELS[status] }))}
              onChange={(value) => updateParams({ status: value, page: undefined })}
            />
          </div>

          <ExamRunsTable
            runs={data?.data ?? []}
            isLoading={isLoading}
            selected={ticked.map((run) => run.id)}
            onToggle={toggle}
            emptyText="No runs match these filters."
          />

          {data?.pagination && (
            <AdminPagination
              pagination={data.pagination}
              onPageChange={(page) => updateParams({ page })}
              itemLabel="runs"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ExamRunsPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <CardHeader>
            <CardTitle>Exam runs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </CardContent>
        </Card>
      }
    >
      <ExamRunsPageContent />
    </Suspense>
  );
}
