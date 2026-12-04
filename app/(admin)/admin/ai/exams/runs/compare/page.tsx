'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { ExamCompareTurnRow } from '@/components/admin/exams/ExamCompareTurn';
import { ExamRunHeader } from '@/components/admin/exams/ExamRunHeader';
import { ExamScoreStrip } from '@/components/admin/exams/ExamScore';
import { compareTurnChanged } from '@/components/admin/exams/exam-model';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCompareExamRuns } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';

function CompareContent() {
  const searchParams = useSearchParams();
  const a = Number(searchParams.get('a'));
  const b = Number(searchParams.get('b'));
  const [onlyChanged, setOnlyChanged] = useState(false);
  const { data, isLoading, error } = useCompareExamRuns(a, b);

  const back = (
    <Button variant="ghost" size="sm" asChild>
      <Link href="/admin/ai/exams/runs">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to runs
      </Link>
    </Button>
  );

  if (!a || !b) {
    return (
      <div className="space-y-4">
        {back}
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            Pick two runs of the same exam on the runs page.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-32" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <div className="space-y-4">
        {back}
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            {error ? extractApiError(error).message : 'These runs cannot be compared.'}
          </CardContent>
        </Card>
      </div>
    );
  }

  const compare = data.data;
  const turns = onlyChanged ? compare.turns.filter(compareTurnChanged) : compare.turns;

  return (
    <div className="space-y-6">
      {back}

      <div className="grid gap-4 lg:grid-cols-2">
        <ExamRunHeader run={compare.a} title={`Before: run #${compare.a.id}`} />
        <ExamRunHeader run={compare.b} title={`After: run #${compare.b.id}`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">After, with the change from before</CardTitle>
        </CardHeader>
        <CardContent>
          <ExamScoreStrip
            summary={compare.summary_b ?? compare.b.summary}
            before={compare.summary_a ?? compare.a.summary}
          />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Turn by turn</h2>
        <Tabs value={onlyChanged ? 'changed' : 'all'} onValueChange={(value) => setOnlyChanged(value === 'changed')}>
          <TabsList>
            <TabsTrigger value="all">All turns ({compare.turns.length})</TabsTrigger>
            <TabsTrigger value="changed">
              Only changed ({compare.turns.filter(compareTurnChanged).length})
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {turns.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Every turn was graded the same in both runs.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {turns.map((turn) => (
            <ExamCompareTurnRow key={`${turn.chat_id}-${turn.turn_id}`} turn={turn} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ExamCompareRunsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <CompareContent />
    </Suspense>
  );
}
