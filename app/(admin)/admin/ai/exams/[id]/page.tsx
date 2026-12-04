'use client';

import { Suspense, use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Pencil, Play, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { AdminPagination } from '@/components/admin';
import { ExamChatCard } from '@/components/admin/exams/ExamChatCard';
import { ExamChatEditSheet } from '@/components/admin/exams/ExamChatEditSheet';
import { ExamConfirmDialog } from '@/components/admin/exams/ExamConfirmDialog';
import { ExamFormSheet } from '@/components/admin/exams/ExamFormSheet';
import { ExamRunsTable } from '@/components/admin/exams/ExamRunsTable';
import { RunExamDialog } from '@/components/admin/exams/RunExamDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAdminExam, useAdminExamRuns, useDeleteExamChat } from '@/lib/hooks/useAdminExams';
import { useBreadcrumbStore } from '@/lib/stores/breadcrumbStore';
import { extractApiError } from '@/lib/utils/api-error';
import type { ExamChat } from '@/types/admin-exams';

type ExamTab = 'chats' | 'runs';

function ExamRunsTab({ examId }: { examId: number }) {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useAdminExamRuns({ exam_id: examId, page });
  return (
    <div className="space-y-4">
      <ExamRunsTable
        runs={data?.data ?? []}
        isLoading={isLoading}
        showExam={false}
        emptyText="This exam has not been run yet."
      />
      {data?.pagination && <AdminPagination pagination={data.pagination} onPageChange={setPage} itemLabel="runs" />}
    </div>
  );
}

function ExamDetailContent({ idParam }: { idParam: string }) {
  const id = Number(idParam);
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: ExamTab = searchParams.get('tab') === 'runs' ? 'runs' : 'chats';
  const { data, isLoading, error } = useAdminExam(id);
  const { setOverride, clearOverride } = useBreadcrumbStore();
  const deleteChatMutation = useDeleteExamChat(id);

  const [examFormOpen, setExamFormOpen] = useState(false);
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  const [editingChat, setEditingChat] = useState<ExamChat | null>(null);
  const [deletingChat, setDeletingChat] = useState<ExamChat | null>(null);
  const [runOpen, setRunOpen] = useState(false);

  const examName = data?.data?.name;
  useEffect(() => {
    if (examName) setOverride(idParam, examName);
    return () => clearOverride(idParam);
  }, [examName, idParam, setOverride, clearOverride]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/admin/ai/exams">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to exams
          </Link>
        </Button>
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">Exam not found</CardContent>
        </Card>
      </div>
    );
  }

  const exam = data.data;
  const chats = [...exam.chats].sort((a, b) => a.position - b.position);
  const nextPosition = chats.reduce((max, chat) => Math.max(max, chat.position), 0) + 1;

  const confirmDeleteChat = () => {
    if (!deletingChat) return;
    deleteChatMutation.mutate(deletingChat.id, {
      onSuccess: (response) => {
        toast.success(response.message);
        setDeletingChat(null);
      },
      onError: (failure) => toast.error(extractApiError(failure).message),
    });
  };

  const setTab = (next: string) => {
    router.replace(next === 'runs' ? `/admin/ai/exams/${id}?tab=runs` : `/admin/ai/exams/${id}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/admin/ai/exams">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to exams
        </Link>
      </Button>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className="break-words">{exam.name}</CardTitle>
            <CardDescription>
              {exam.description && <span className="block">{exam.description}</span>}
              <span className="text-xs">
                {exam.chats_count} {exam.chats_count === 1 ? 'chat' : 'chats'}, {exam.turns_count}{' '}
                {exam.turns_count === 1 ? 'user turn' : 'user turns'}
              </span>
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {exam.abilities.update && (
              <Button variant="outline" onClick={() => setExamFormOpen(true)}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </Button>
            )}
            {exam.abilities.run && (
              <Button onClick={() => setRunOpen(true)} disabled={exam.turns_count === 0}>
                <Play className="mr-2 h-4 w-4" />
                Run exam
              </Button>
            )}
          </div>
        </CardHeader>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="chats">Chats</TabsTrigger>
          <TabsTrigger value="runs">Runs</TabsTrigger>
        </TabsList>

        <TabsContent value="chats" className="mt-4 space-y-4">
          {chats.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {exam.abilities.update ? 'No chats yet. Add a chat and write the user turns it sends.' : 'No chats yet.'}
              </CardContent>
            </Card>
          ) : (
            chats.map((chat) => (
              <ExamChatCard
                key={chat.id}
                chat={chat}
                editable={exam.abilities.update}
                onEdit={(target) => {
                  setEditingChat(target);
                  setChatSheetOpen(true);
                }}
                onDelete={setDeletingChat}
              />
            ))
          )}
          {exam.abilities.update && (
            <Button
              variant="outline"
              onClick={() => {
                setEditingChat(null);
                setChatSheetOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add chat
            </Button>
          )}
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <ExamRunsTab examId={exam.id} />
        </TabsContent>
      </Tabs>

      <ExamFormSheet open={examFormOpen} onOpenChange={setExamFormOpen} exam={exam} />

      <ExamChatEditSheet
        examId={exam.id}
        open={chatSheetOpen}
        onOpenChange={setChatSheetOpen}
        chat={editingChat}
        nextPosition={nextPosition}
      />

      <ExamConfirmDialog
        open={deletingChat !== null}
        onOpenChange={(open) => !open && setDeletingChat(null)}
        title="Delete chat"
        description={
          <p>
            Delete <span className="font-semibold text-foreground">{deletingChat?.title}</span> and its user turns?
            Past runs keep their own copy of it.
          </p>
        }
        confirmLabel="Delete chat"
        pending={deleteChatMutation.isPending}
        onConfirm={confirmDeleteChat}
      />

      <RunExamDialog
        examId={exam.id}
        examName={exam.name}
        open={runOpen}
        onOpenChange={setRunOpen}
        onStarted={(run) => router.push(`/admin/ai/exams/runs/${run.id}`)}
      />
    </div>
  );
}

export default function ExamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full" />}>
      <ExamDetailContent idParam={id} />
    </Suspense>
  );
}
