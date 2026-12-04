'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ListChecks, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';

import { AdminPagination } from '@/components/admin';
import { ExamConfirmDialog } from '@/components/admin/exams/ExamConfirmDialog';
import { ExamFormSheet } from '@/components/admin/exams/ExamFormSheet';
import { ExamsTable } from '@/components/admin/exams/ExamsTable';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminExams, useDeleteExam } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';
import type { AdminExam, AdminExamsParams } from '@/types/admin-exams';

function ExamsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminExam | null>(null);
  const [deleting, setDeleting] = useState<AdminExam | null>(null);
  const deleteMutation = useDeleteExam();

  const params = useMemo<AdminExamsParams>(
    () => ({
      page: Number(searchParams.get('page')) || 1,
      per_page: Number(searchParams.get('per_page')) || 15,
      search: searchParams.get('search') || undefined,
    }),
    [searchParams],
  );
  const [search, setSearch] = useState(params.search ?? '');
  const { data, isLoading } = useAdminExams(params);

  const updateParams = useCallback(
    (updates: Partial<AdminExamsParams>) => {
      const next = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') next.delete(key);
        else next.set(key, String(value));
      });
      const query = next.toString();
      router.push(query ? `/admin/ai/exams?${query}` : '/admin/ai/exams');
    },
    [router, searchParams],
  );

  const confirmDelete = () => {
    if (!deleting) return;
    deleteMutation.mutate(deleting.id, {
      onSuccess: (response) => {
        toast.success(response.message);
        setDeleting(null);
      },
      onError: (error) => toast.error(extractApiError(error).message),
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="min-w-0 space-y-1">
            <CardTitle>AI Exams</CardTitle>
            <CardDescription>
              Scripted test chats run against an agent and model, then graded turn by turn.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/admin/ai/exams/runs">
                <ListChecks className="mr-2 h-4 w-4" />
                All runs
              </Link>
            </Button>
            {data?.abilities?.update && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                New exam
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="relative max-w-sm"
            onSubmit={(event) => {
              event.preventDefault();
              updateParams({ search: search.trim(), page: undefined });
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search exams"
              className="pl-9"
              aria-label="Search exams"
            />
          </form>

          <ExamsTable
            exams={data?.data ?? []}
            isLoading={isLoading}
            onEdit={(exam) => {
              setEditing(exam);
              setFormOpen(true);
            }}
            onDelete={setDeleting}
          />

          {data?.pagination && (
            <AdminPagination
              pagination={data.pagination}
              onPageChange={(page) => updateParams({ page })}
              itemLabel="exams"
            />
          )}
        </CardContent>
      </Card>

      <ExamFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        exam={editing}
        onCreated={(exam) => router.push(`/admin/ai/exams/${exam.id}`)}
      />

      <ExamConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete exam"
        description={
          <p>
            Delete <span className="font-semibold text-foreground">{deleting?.name}</span>, its chats and all its runs?
            This cannot be undone.
          </p>
        }
        confirmLabel="Delete exam"
        pending={deleteMutation.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

export default function ExamsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>AI Exams</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </CardContent>
          </Card>
        </div>
      }
    >
      <ExamsPageContent />
    </Suspense>
  );
}
