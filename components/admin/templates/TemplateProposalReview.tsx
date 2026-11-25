'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTemplateProposal } from '@/lib/hooks/useAdminTemplates';
import { extractApiError } from '@/lib/utils/api-error';
import type { AdminTemplateProposal } from '@/types/admin-templates';
import { changesLine, compareRows, proposalRefusal, proposalRefusalLine } from './leak-model';
import { TemplateLeakBadge } from './TemplatesTable';

function dayLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Lawexa's proposed rewrite of a template (Backend, 25 November 2026): the
 * live text and the proposal side by side, paragraph by paragraph, the
 * changed ones marked; Approve makes the proposal the text (the old text is
 * kept as a version), Reject drops it. Unsaved edits on the page hold
 * Approve: the server refuses a proposal once the text changed under it.
 */
export function TemplateProposalReview({
  uuid,
  liveText,
  proposal,
  unsavedEdits,
}: {
  uuid: string;
  liveText: string;
  proposal: AdminTemplateProposal;
  unsavedEdits: boolean;
}) {
  const rows = useMemo(() => compareRows(liveText, proposal.text), [liveText, proposal.text]);
  const decide = useTemplateProposal(uuid);
  const [rejecting, setRejecting] = useState(false);
  const deciding = decide.isPending;
  // A refused approve (422): the text changed under the rewrite, or nothing waits. Said here, beside the buttons.
  const refusedErrors = decide.error && decide.variables === 'approve' ? extractApiError(decide.error).errors : null;
  const refused = proposalRefusal(refusedErrors);

  return (
    <section aria-labelledby="proposal-title" className="space-y-3 rounded-lg border border-primary/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="proposal-title" className="text-base font-semibold">
              Lawexa proposes a rewrite
            </h2>
            <TemplateLeakBadge status={proposal.leak_status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {[`Proposed ${dayLabel(proposal.proposed_at)}`, changesLine(rows), proposal.layout_kept ? 'Layout kept' : 'Layout changed'].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" disabled={deciding} onClick={() => setRejecting(true)}>
            <X aria-hidden className="size-4" />
            Reject
          </Button>
          <Button size="sm" className="gap-1.5" disabled={deciding || unsavedEdits || refused !== null} onClick={() => decide.mutate('approve')}>
            {deciding && decide.variables === 'approve' ? (
              <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <CheckCircle2 aria-hidden className="size-4" />
            )}
            Approve rewrite
          </Button>
        </div>
      </div>
      {refused ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-400">
          {proposalRefusalLine(refused, refusedErrors)}
        </p>
      ) : unsavedEdits ? (
        <p className="text-xs text-muted-foreground">Save or undo your edits to the text first: the rewrite was made from the saved text.</p>
      ) : null}

      <div className="max-h-[560px] overflow-auto rounded-md border">
        <div className="grid min-w-[640px] grid-cols-2 text-sm leading-relaxed">
          <div className="sticky top-0 z-10 border-b bg-muted/60 px-3 py-2 text-xs font-medium text-muted-foreground backdrop-blur">Live text</div>
          <div className="sticky top-0 z-10 border-b border-l bg-muted/60 px-3 py-2 text-xs font-medium text-muted-foreground backdrop-blur">Proposed</div>
          {rows.map((row, at) => (
            <div key={at} className="contents">
              <p
                className={cn(
                  'whitespace-pre-wrap border-b px-3 py-2',
                  row.changed && row.live !== null && 'bg-red-50 dark:bg-red-950/40',
                  row.live === null && 'bg-muted/30',
                )}
              >
                {row.live ?? <span className="text-xs text-muted-foreground">New paragraph</span>}
              </p>
              <p
                className={cn(
                  'whitespace-pre-wrap border-b border-l px-3 py-2',
                  row.changed && row.proposed !== null && 'bg-green-50 dark:bg-green-950/40',
                  row.proposed === null && 'bg-muted/30',
                )}
              >
                {row.proposed ?? <span className="text-xs text-muted-foreground">Removed</span>}
              </p>
            </div>
          ))}
        </div>
      </div>

      <AlertDialog open={rejecting} onOpenChange={setRejecting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject the rewrite</AlertDialogTitle>
            <AlertDialogDescription>The proposed text is dropped and the template keeps its live text. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deciding}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deciding}
              onClick={(event) => {
                event.preventDefault();
                decide.mutate('reject', { onSettled: () => setRejecting(false) });
              }}
            >
              {deciding ? <Loader2 aria-hidden className="mr-2 size-4 animate-spin motion-reduce:animate-none" /> : null}
              Reject
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
