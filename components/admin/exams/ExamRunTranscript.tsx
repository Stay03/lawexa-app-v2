'use client';

import Link from 'next/link';
import { AlertTriangle, ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ExamRunChat } from '@/types/admin-exams';
import { ExamAnswer, ExamUserTurn } from './ExamAnswer';
import { ExamGradeChips } from './ExamScore';
import { ExamStubbedCalls } from './ExamStubbedCalls';
import { ExamNeedsReview, ExamReviewedNote } from './ExamTurnReview';

/** One chat of a run: each user turn, the answer under it, and the answer's grades. */
export function ExamRunTranscript({
  runId,
  chat,
  running,
  canReview,
}: {
  runId: number;
  chat: ExamRunChat;
  running: boolean;
  canReview: boolean;
}) {
  const turns = [...chat.turns].sort((a, b) => a.position - b.position);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="min-w-0 truncate text-base">{chat.title}</CardTitle>
        {chat.conversation_id && (
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/admin/conversations/${chat.conversation_id}`}>
              <ExternalLink className="mr-2 h-4 w-4" />
              Open conversation
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ol className="space-y-6">
          {turns.map((turn, index) => (
            <li key={turn.id} className="space-y-3 border-l-2 border-border pl-4">
              <p className="font-mono text-xs text-muted-foreground">Turn {index + 1}</p>
              <ExamUserTurn content={turn.user_content} />
              {turn.error ? (
                <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>This turn failed: {turn.error}</span>
                </div>
              ) : (
                <ExamAnswer
                  content={turn.answer_content}
                  emptyText={running ? 'Waiting for the answer.' : 'No answer.'}
                />
              )}
              {(turn.answer_ms !== null || turn.tokens !== null) && (
                <p className="text-xs text-muted-foreground">
                  {turn.answer_ms !== null && `${(turn.answer_ms / 1000).toFixed(1)} s`}
                  {turn.answer_ms !== null && turn.tokens !== null && ', '}
                  {turn.tokens !== null && `${turn.tokens.toLocaleString()} tokens`}
                </p>
              )}
              <ExamStubbedCalls calls={turn.stubbed_tool_calls} />
              {turn.answer_content && <ExamGradeChips grades={turn.grades} />}
              {turn.grades && canReview && <ExamNeedsReview runId={runId} turnId={turn.id} grades={turn.grades} />}
              {turn.grades && <ExamReviewedNote grades={turn.grades} />}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
