'use client';

import { PencilLine } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import type { ExamCompareSide, ExamCompareTurn } from '@/types/admin-exams';
import { ExamAnswer, ExamUserTurn } from './ExamAnswer';
import { ExamGradeChips } from './ExamScore';
import { ExamReviewedNote } from './ExamTurnReview';

function Side({ label, side }: { label: string; side: ExamCompareSide | null }) {
  return (
    <div className="min-w-0 space-y-3 rounded-lg border p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {side ? (
        <>
          <ExamAnswer content={side.answer_content} emptyText="No answer." />
          {side.answer_content && <ExamGradeChips grades={side.grades} />}
          {side.grades && <ExamReviewedNote grades={side.grades} />}
        </>
      ) : (
        <p className="text-sm italic text-muted-foreground">Not in this run.</p>
      )}
    </div>
  );
}

/** One turn of the compare: the user turn once, then before and after side by side (stacked on a phone). */
export function ExamCompareTurnRow({ turn }: { turn: ExamCompareTurn }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0 pb-3">
        <span className="min-w-0 truncate text-sm font-medium">{turn.chat_title}</span>
        <span className="font-mono text-xs text-muted-foreground">turn {turn.position}</span>
        {turn.changed_since_a && (
          <Badge variant="outline" className="ml-auto">
            <PencilLine className="mr-1 h-3 w-3" />
            Changed since run A
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <ExamUserTurn content={turn.user_content} />
        <div className="grid gap-3 lg:grid-cols-2">
          <Side label="Before (A)" side={turn.a} />
          <Side label="After (B)" side={turn.b} />
        </div>
      </CardContent>
    </Card>
  );
}
