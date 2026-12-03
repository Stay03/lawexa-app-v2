'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, FileText, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { extractApiError } from '@/lib/utils/api-error';
import { templateDraftErrorSentence, templateDraftKindLine, templateDraftStatusLine } from '@/lib/utils/template-draft';
import { templateDraftsApi } from '@/lib/api/template-drafts';
import type { TemplateDraftCard, TemplateDraftStatus } from '@/types/template-draft';
import { privateItemsQueries } from '@/v2/features/private-items/queries';
import { TemplateDocument } from '@/v2/features/private-items/TemplateDocument';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { useV2ChatContext } from '../chat-context';

/**
 * TemplateDraftCardView — a template Lawexa drafted in this chat (the
 * draft_template tool; Arthur, 24 November 2026, thread 9ae498ae), under the
 * answer that drafted it. It follows the skill draft's card (SkillDraftCard).
 *
 * Closed, it reads from the answer's own card: the template's name, its
 * blanks and tags, and its one-line description. Opening it asks for the whole
 * draft (GET /api/template-drafts/{uuid}) and shows the text with its blanks
 * marked, as the template's own page does (TemplateDocument).
 *
 * While the draft waits for the person ("proposed"): Save to my templates
 * keeps it as one of their own, live at once in their chats (everyone may);
 * Suggest for Lawexa's library asks an admin to approve it for everyone (researchers and
 * above, `canSendToAdmin`); Not now sets it aside. The server's answer moves
 * every row showing the draft at once (`settleTemplateDraft`). After that the
 * card says where the draft stands, and follows an admin's approve or delete
 * on the next read of the chat.
 *
 * Only the person who asked gets the draft; anyone else's request is a 404,
 * which the card says plainly. A 422 shows the server's own sentence.
 */
export function TemplateDraftCardView({ card }: { card: TemplateDraftCard }) {
  const chat = useV2ChatContext();
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  const draft = useQuery({
    queryKey: ['template-draft', card.draft],
    queryFn: () => templateDraftsApi.get(card.draft),
    enabled: open,
    retry: (count, error) => extractApiError(error).status >= 500 && count < 2,
    staleTime: 30_000,
  });

  const queryClient = useQueryClient();
  const settle = useMutation({
    mutationFn: async (action: 'mine' | 'save' | 'dismiss'): Promise<{ status: TemplateDraftStatus; template: string | null }> => {
      if (action === 'mine') {
        const saved = await templateDraftsApi.saveMine(card.draft);
        return { status: 'saved_private', template: saved.uuid };
      }
      const response = action === 'save' ? await templateDraftsApi.save(card.draft) : await templateDraftsApi.dismiss(card.draft);
      return { status: response.data.status, template: response.data.template };
    },
    onSuccess: ({ status, template }) => {
      chat?.settleTemplateDraft(card.draft, status, template);
      if (status === 'saved_private') void queryClient.invalidateQueries({ queryKey: privateItemsQueries.templates });
    },
  });

  const statusLine = templateDraftStatusLine(card.status);
  const waiting = card.status === 'proposed';
  const settleError = settle.error ? templateDraftErrorSentence(extractApiError(settle.error)) : null;
  const busy = settle.isPending || chat?.canSend === false;

  return (
    <section
      aria-label={`Template draft: ${card.name}`}
      className="mt-3 overflow-hidden rounded-2xl border border-border bg-card motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
    >
      <div className="flex items-start gap-3 p-3.5">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
          <FileText className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug font-semibold text-foreground">{card.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{templateDraftKindLine(card)}</p>
          {card.description && <p className="mt-1.5 text-[13px] leading-snug text-foreground/80">{card.description}</p>}
        </div>
      </div>

      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((shown) => !shown)}
        className={cn(
          'v2-interactive flex w-full items-center gap-1.5 border-t border-border/70 px-3.5 py-2 text-left text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground',
          FOCUS_RING,
        )}
      >
        <ChevronDown aria-hidden className={cn('size-4 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        {open ? 'Hide the template' : 'Show the template'}
      </button>

      {open && (
        <div id={bodyId} className="max-h-[28rem] overflow-y-auto border-t border-border/70 px-3.5 py-3">
          {draft.isPending ? (
            <div aria-hidden className="space-y-2">
              <Skeleton className="h-3.5 w-11/12 rounded" />
              <Skeleton className="h-3.5 w-4/5 rounded" />
              <Skeleton className="h-3.5 w-2/3 rounded" />
            </div>
          ) : draft.isError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {templateDraftErrorSentence(extractApiError(draft.error))}
            </p>
          ) : (
            <TemplateDocument segments={draft.data.data.segments} />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border/70 px-3.5 py-2.5">
        {waiting ? (
          <>
            <Button type="button" size="sm" disabled={busy} onClick={() => settle.mutate('mine')}>
              {settle.isPending && settle.variables === 'mine' ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
              Save to my templates
            </Button>
            {card.canSendToAdmin ? (
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => settle.mutate('save')}>
                {settle.isPending && settle.variables === 'save' ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
                Suggest for Lawexa&rsquo;s library
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => settle.mutate('dismiss')}>
              Not now
            </Button>
            <p className="min-w-0 basis-full text-xs text-muted-foreground">
              {card.canSendToAdmin
                ? 'My templates: works at once, in your chats only. Lawexa’s library: an admin approves it for everyone.'
                : 'My templates: works at once, in your chats only.'}
            </p>
          </>
        ) : (
          <>
            <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              {card.status === 'pending' || card.status === 'published' || card.status === 'saved_private' ? (
                <Check aria-hidden className="size-3.5 text-primary" />
              ) : null}
              {statusLine}
            </p>
            {card.status === 'saved_private' ? (
              <Link
                href="/settings/templates"
                className={cn('ml-auto text-[13px] font-medium text-primary underline-offset-4 hover:underline', FOCUS_RING)}
              >
                Open My templates
              </Link>
            ) : null}
          </>
        )}
      </div>
      {settleError && (
        <p role="alert" className="px-3.5 pb-2.5 text-[13px] text-destructive">
          {settleError}
        </p>
      )}
    </section>
  );
}
