'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookmarkPlus, Check, FileText, Loader2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { extractApiError } from '@/lib/utils/api-error';
import { myTemplatesApi } from '@/lib/api/private-items';
import type { MyTemplateDetail } from '@/types/private-items';
import type { TemplateSaveEntry } from '@/types/template-save';
import { CheckBlanks } from '@/v2/features/private-items/CheckBlanks';
import { privateItemsQueries } from '@/v2/features/private-items/queries';
import { TemplatePreview } from '@/v2/features/private-items/TemplatePreview';
import { UseInChat } from '@/v2/features/private-items/UseInChat';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { useV2ChatContext } from '../chat-context';
import { useCanActForSelf } from '../read-only';

type Opened = { what: 'preview' | 'blanks' | 'use'; uuid: string; name: string };

/**
 * TemplateSaveCard — "Save as my template" for the samples an answer used
 * (Arthur's option B, thread b2cb6b2a; Backend's contract, 10 December 2026):
 * one row per file the reader uploaded, at most three, under the answer.
 *
 * A tap saves the file the way "Save as my template" on a sent document does
 * (POST /my/templates/from-file). The row shows it saved at once, from the
 * answer's uuid, on every row for that file (`settleTemplateSave`); the server
 * writes the same onto the saved answers, so a reload agrees. A saved row
 * opens the template in the chat; when it is gone (a 404) the row says so.
 * A refusal shows the server's sentence.
 *
 * Only the chat's owner sees it (`ownsChat`): the server saves only the
 * reader's own upload, so another Space member's tap would fail. Nor in the
 * admin view (useCanActForSelf), or under a template draft's card.
 */
export function TemplateSaveCardView({ saves }: { saves: readonly TemplateSaveEntry[] }) {
  const chat = useV2ChatContext();
  const canActForSelf = useCanActForSelf();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const [failures, setFailures] = useState<Readonly<Record<number, string>>>({});
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set());
  const [opened, setOpened] = useState<Opened | null>(null);

  if (!canActForSelf || !chat?.ownsChat || !chat.conversationId) return null;
  const { conversationId, settleTemplateSave } = chat;

  const clearFailure = (fileId: number) =>
    setFailures((all) => Object.fromEntries(Object.entries(all).filter(([id]) => Number(id) !== fileId)));

  const save = async (entry: TemplateSaveEntry) => {
    if (busy !== null) return;
    clearFailure(entry.fileId);
    setBusy(entry.fileId);
    try {
      const template = await myTemplatesApi.fromFile(entry.fileId, conversationId);
      settleTemplateSave(entry.fileId, template.uuid);
      void queryClient.invalidateQueries({ queryKey: privateItemsQueries.templates });
    } catch (error) {
      setFailures((all) => ({ ...all, [entry.fileId]: extractApiError(error).message || 'The template was not saved. Try again.' }));
    } finally {
      setBusy(null);
    }
  };

  const open = async (entry: TemplateSaveEntry, uuid: string) => {
    if (busy !== null) return;
    clearFailure(entry.fileId);
    setBusy(entry.fileId);
    try {
      const template: MyTemplateDetail = await queryClient.fetchQuery(privateItemsQueries.template(uuid));
      setOpened({ what: 'preview', uuid, name: template.name });
    } catch (error) {
      const problem = extractApiError(error);
      // Owner-only read: a 404 is a template deleted since (Backend, 10 December 2026).
      if (problem.status === 404) setDeleted((all) => new Set(all).add(uuid));
      else setFailures((all) => ({ ...all, [entry.fileId]: problem.message || 'The template did not open. Try again.' }));
    } finally {
      setBusy(null);
    }
  };

  const close = () => setOpened(null);

  return (
    <section
      aria-label={saves.length === 1 ? 'Save as my template' : 'Save as my templates'}
      className="mt-3 divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
    >
      {saves.map((entry) => {
        const running = busy === entry.fileId;
        const failure = failures[entry.fileId];
        const gone = entry.template !== null && deleted.has(entry.template);
        const saved = gone ? null : entry.template;
        return (
          <div key={entry.fileId} className="px-3.5 py-3">
            {/* On a phone the button takes its own row and the name may take two lines, so the name shows. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <FileText className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm leading-snug font-semibold break-words text-foreground sm:line-clamp-1">
                  {entry.fileName}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  {saved ? <Check aria-hidden className="size-3.5 shrink-0 text-primary" /> : null}
                  <span className="truncate">
                    {gone ? 'Deleted from My templates' : saved ? 'Saved to My templates' : 'Reuse this sample in future drafts'}
                  </span>
                </span>
              </span>
              {gone ? null : saved ? (
                <button
                  type="button"
                  onClick={() => void open(entry, saved)}
                  aria-disabled={busy !== null}
                  aria-label={`Open the template made from ${entry.fileName}`}
                  className={cn(
                    'v2-interactive flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-secondary px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary/70 aria-disabled:opacity-60 sm:w-auto',
                    FOCUS_RING,
                  )}
                >
                  {running ? <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" /> : null}
                  Open
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void save(entry)}
                  aria-disabled={busy !== null}
                  aria-label={`Save ${entry.fileName} as my template`}
                  className={cn(
                    'v2-interactive flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-secondary px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary/70 aria-disabled:opacity-60 sm:w-auto',
                    FOCUS_RING,
                  )}
                >
                  {running ? (
                    <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <BookmarkPlus aria-hidden className="size-4" />
                  )}
                  {/* One label on a phone and a computer (Arthur, 15 December 2026, thread ad187c98). */}
                  Save template
                </button>
              )}
            </div>
            {failure ? (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {failure}
              </p>
            ) : null}
          </div>
        );
      })}

      {opened?.what === 'preview' ? (
        <TemplatePreview
          uuid={opened.uuid}
          open
          onClose={close}
          onUse={() => setOpened({ ...opened, what: 'use' })}
          onEditBlanks={() => setOpened({ ...opened, what: 'blanks' })}
        />
      ) : null}
      {opened?.what === 'blanks' ? <CheckBlanks uuid={opened.uuid} open onClose={close} /> : null}
      {opened?.what === 'use' ? <UseInChat kind="template" uuid={opened.uuid} name={opened.name} open onClose={close} /> : null}
    </section>
  );
}
