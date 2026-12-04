'use client';

import { useState, type FormEvent } from 'react';
import { format } from 'date-fns';
import { Flag, Loader2, UserCheck } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useReviewExamTurn } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';
import { cn } from '@/lib/utils';
import type { ExamHumanVerdict, ExamTurnGrades } from '@/types/admin-exams';

/** A person's verdict on a turn: pass or fail, the note, who and when. */
export function ExamReviewedNote({ grades }: { grades: ExamTurnGrades }) {
  if (!grades.human_verdict) return null;
  const passed = grades.human_verdict === 'pass';
  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted/30 p-3 text-sm">
      <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 space-y-1">
        <p>
          <span className={cn('font-medium', passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive')}>
            {passed ? 'Passed' : 'Failed'} on review
          </span>
          <span className="text-muted-foreground">
            {' '}
            by {grades.reviewed_by?.name ?? 'unknown'}
            {grades.reviewed_at && `, ${format(new Date(grades.reviewed_at), 'PPp')}`}
          </span>
        </p>
        {grades.human_note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{grades.human_note}</p>}
      </div>
    </div>
  );
}

/** The graders flagged this turn for a person: why, and a button to give the verdict. */
export function ExamNeedsReview({
  runId,
  turnId,
  grades,
}: {
  runId: number;
  turnId: number;
  grades: ExamTurnGrades;
}) {
  const [open, setOpen] = useState(false);
  if (!grades.needs_human_review) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
      <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
        <Flag className="mr-1 h-3 w-3" />
        Needs review
      </Badge>
      {grades.review_reason && <span className="min-w-0 flex-1 text-muted-foreground">{grades.review_reason}</span>}
      <Button size="sm" variant="outline" className="ml-auto" onClick={() => setOpen(true)}>
        Review
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Review this answer</DialogTitle>
            <DialogDescription>
              Your verdict is saved with your name and the time, and clears the review flag.
            </DialogDescription>
          </DialogHeader>
          {open && <ReviewForm runId={runId} turnId={turnId} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReviewForm({ runId, turnId, onDone }: { runId: number; turnId: number; onDone: () => void }) {
  const [verdict, setVerdict] = useState<ExamHumanVerdict | null>(null);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const reviewMutation = useReviewExamTurn(runId);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!verdict) {
      setProblem('Pick pass or fail.');
      return;
    }
    reviewMutation.mutate(
      { turnId, data: { human_verdict: verdict, human_note: note.trim() } },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onDone();
        },
        onError: (error) => {
          const apiError = extractApiError(error);
          setProblem(apiError.message);
          toast.error(apiError.message);
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Verdict">
        {(['pass', 'fail'] as const).map((option) => (
          <Button
            key={option}
            type="button"
            role="radio"
            aria-checked={verdict === option}
            variant={verdict === option ? (option === 'pass' ? 'default' : 'destructive') : 'outline'}
            onClick={() => setVerdict(option)}
          >
            {option === 'pass' ? 'Pass' : 'Fail'}
          </Button>
        ))}
      </div>
      <div className="space-y-2">
        <Label htmlFor="exam-review-note">Note</Label>
        <Textarea
          id="exam-review-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why, for whoever reads this run later"
          rows={4}
        />
      </div>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={reviewMutation.isPending}>
          {reviewMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save review
        </Button>
      </DialogFooter>
    </form>
  );
}
