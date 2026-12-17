'use client';

import { Clock, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * What the box is doing about the chat's files (`files-ready.ts`):
 *
 *   ask      the person sent before every file was read: the question, with
 *            Go ahead and Wait
 *   uploads  Go ahead while a file still uploads: the message goes the
 *            moment the upload answers
 *   files    Wait: the message goes by itself once every file is read
 *   null     only the progress line, while a file is uploading or being read
 *
 * One small row above the box, in the same grid collapse as the box's other
 * rows, so it opens and closes without a jump.
 */
export type FilesAsk = 'ask' | 'uploads' | 'files' | null;

export function FilesReadyStrip({
  line,
  question,
  ask,
  onGoAhead,
  onWait,
  onCancel,
}: {
  /** "4 of 6 files ready · reading page 2 of 6", or null when no file is left to read. */
  line: string | null;
  question: string | null;
  ask: FilesAsk;
  onGoAhead: () => void;
  onWait: () => void;
  onCancel: () => void;
}) {
  const asking = ask === 'ask' && question !== null;
  const holding = ask === 'uploads' || ask === 'files';
  const open = asking || holding || line !== null;
  const held = ask === 'uploads' ? 'Sends when the upload finishes' : 'Sends when every file is read';

  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className="overflow-hidden" inert={!open}>
        <div
          className={cn(
            'mb-2 px-1 transition-opacity duration-200 ease-out motion-reduce:transition-none',
            open ? 'opacity-100' : 'opacity-0',
          )}
        >
          {asking ? (
            <div
              role="alertdialog"
              aria-label="Files still being read"
              className="bg-background flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-sm"
            >
              <span className="min-w-0 flex-1 basis-56">{question}</span>
              <span className="flex shrink-0 gap-2">
                <Button type="button" size="sm" variant="outline" onClick={onWait}>
                  Wait
                </Button>
                <Button type="button" size="sm" onClick={onGoAhead}>
                  Go ahead
                </Button>
              </span>
            </div>
          ) : (
            // Only a hold is announced: a count read out at every poll would talk over the chat.
            <div
              {...(holding && { role: 'status' })}
              className="text-muted-foreground flex min-h-6 items-center gap-1.5 text-xs tabular-nums"
            >
              {holding ? (
                <Clock aria-hidden className="size-3.5 shrink-0" />
              ) : (
                <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
              )}
              <span className="min-w-0 flex-1 truncate">
                {holding ? (line ? `${held} · ${line}` : held) : line}
              </span>
              {holding ? (
                <span className="flex shrink-0 gap-1">
                  {ask === 'files' ? (
                    <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onGoAhead}>
                      Go ahead now
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onCancel}>
                    Cancel
                  </Button>
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
