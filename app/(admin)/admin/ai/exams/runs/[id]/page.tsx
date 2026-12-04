'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Square } from 'lucide-react';
import { toast } from 'sonner';

import { ExamConfirmDialog } from '@/components/admin/exams/ExamConfirmDialog';
import { ExamRunHeader } from '@/components/admin/exams/ExamRunHeader';
import { ExamRunTranscript } from '@/components/admin/exams/ExamRunTranscript';
import { ExamScoreStrip } from '@/components/admin/exams/ExamScore';
import { runIsActive } from '@/components/admin/exams/exam-model';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminExamRun, useCancelExamRun } from '@/lib/hooks/useAdminExams';
import { useBreadcrumbStore } from '@/lib/stores/breadcrumbStore';
import { extractApiError } from '@/lib/utils/api-error';

export default function ExamRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: idParam } = use(params);
  const id = Number(idParam);
  const { data, isLoading, error } = useAdminExamRun(id);
  const cancelMutation = useCancelExamRun();
  const [cancelOpen, setCancelOpen] = useState(false);
  const { setOverride, clearOverride } = useBreadcrumbStore();

  useEffect(() => {
    setOverride(idParam, `Run #${idParam}`);
    return () => clearOverride(idParam);
  }, [idParam, setOverride, clearOverride]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/admin/ai/exams/runs">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to runs
          </Link>
        </Button>
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">Run not found</CardContent>
        </Card>
      </div>
    );
  }

  const run = data.data;
  const active = runIsActive(run.status);
  const chats = run.chats;

  const confirmCancel = () => {
    cancelMutation.mutate(run.id, {
      onSuccess: (response) => {
        toast.success(response.message);
        setCancelOpen(false);
      },
      onError: (failure) => toast.error(extractApiError(failure).message),
    });
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/admin/ai/exams/${run.exam.id}?tab=runs`}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to {run.exam.name}
        </Link>
      </Button>

      <ExamRunHeader
        run={run}
        actions={
          active &&
          run.abilities.run && (
            <Button variant="outline" size="sm" onClick={() => setCancelOpen(true)}>
              <Square className="mr-2 h-4 w-4" />
              Cancel run
            </Button>
          )
        }
      />

      <ExamScoreStrip summary={run.summary} />

      {chats.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {active ? 'The run has not started a chat yet.' : 'This run has no chats.'}
          </CardContent>
        </Card>
      ) : (
        chats.map((chat) => (
          <ExamRunTranscript
            key={chat.chat_id}
            runId={run.id}
            chat={chat}
            running={active}
            canReview={run.abilities.review}
          />
        ))
      )}

      <ExamConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel run"
        description={<p>Stop this run? Answers and grades so far are kept; the rest of the turns are not sent.</p>}
        confirmLabel="Cancel run"
        pending={cancelMutation.isPending}
        onConfirm={confirmCancel}
      />
    </div>
  );
}
