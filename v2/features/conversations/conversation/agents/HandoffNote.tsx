'use client';

import { Check } from 'lucide-react';

import type { ToolMessage } from '@/types/chat';
import { ChatContent } from '../markdown/ChatContent';
import { sentToWords } from './agent-model';

/**
 * Lawexa's handoff note as the first row of its agents' chain (v4 pictures,
 * Techlead 17 December 2026; option A of v5, Stay 23:17 UTC): Lawexa's "L"
 * face on the chain's rail at the agents' face size, the note, and "Sent to
 * Issue Spotter" as a done tool step where the steps that sent it are known. It has
 * no actions: the note is a line about the agents, not the answer. Without
 * agents under it, or with prose of its own, the note stays Lawexa's plain
 * answer (MessageList).
 */
export function HandoffNote({
  messageId,
  savedId,
  content,
  sent,
}: {
  messageId: string;
  /** The saved id, so a reply's quote can still jump to the note. */
  savedId: number | null;
  content: string;
  /** The `message_agent` steps that sent it; none when the chat holds no such step. */
  sent: readonly ToolMessage[];
}) {
  const sentTo = sentToWords(sent);
  return (
    <div data-message-id={savedId ?? undefined} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3">
      <span
        aria-hidden
        className="bg-background text-primary relative z-10 flex size-6 items-center justify-center rounded-full text-[9.5px] leading-none font-bold inset-ring-[1.5px] inset-ring-primary"
      >
        L
      </span>
      <div className="flex min-w-0 flex-col">
        <ChatContent content={content} messageId={messageId} />
        {sentTo ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <span aria-hidden className="bg-secondary flex size-5 shrink-0 items-center justify-center rounded-full">
              <Check className="size-3" strokeWidth={2.5} />
            </span>
            Sent to {sentTo}
          </p>
        ) : null}
      </div>
    </div>
  );
}
