'use client';

import { Check } from 'lucide-react';

import type { ToolMessage } from '@/types/chat';
import { ChatContent } from '../markdown/ChatContent';
import { sentToWords } from './agent-model';

/**
 * Lawexa's handoff note as the first row of its agents' chain (v4 pictures,
 * Techlead 17 December 2026): Lawexa's "L" face on the chain's rail, the note,
 * and "Sent to Issue Spotter" where the steps that sent it are known. It has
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
    <div data-message-id={savedId ?? undefined} className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-3.5">
      <span
        aria-hidden
        className="bg-background text-primary flex size-8 items-center justify-center rounded-full text-[11px] font-bold inset-ring-[1.5px] inset-ring-primary"
      >
        L
      </span>
      <div className="flex min-w-0 flex-col gap-1 pt-1">
        <ChatContent content={content} messageId={messageId} />
        {sentTo ? (
          <p className="text-muted-foreground flex items-center gap-1 text-xs">
            <Check aria-hidden className="size-3.5 shrink-0" />
            Sent to {sentTo}
          </p>
        ) : null}
      </div>
    </div>
  );
}
