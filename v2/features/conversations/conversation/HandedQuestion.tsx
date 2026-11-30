'use client';

import { useParams } from 'next/navigation';
import { useSyncExternalStore } from 'react';

import { handedQuestion } from './conv-init';
import { TranscriptSkeleton } from './skeletons';

/** The chat's question bubble, as UserMessageRow draws it (plain tint). */
export const HANDED_BUBBLE = 'bg-muted text-foreground rounded-3xl px-5 py-2.5 whitespace-pre-wrap break-words';
/** Where UserMessageRow cuts a long question (USER_MESSAGE_TRUNCATE_LENGTH). */
const HANDED_TRUNCATE_LENGTH = 1000;

/** sessionStorage has no change event within its own tab: read once per render. */
const noChange = () => () => {};

/**
 * The chat's loading screen, over a first message from the homepage: the
 * question itself, in the bubble the chat draws, where the grey bars were
 * (Lucy's check, 28 November 2026: grey bars, then the words). The engine is
 * born holding the same question (initialHandoff), so the screen that replaces
 * this draws it in the same place. Any other open keeps the skeleton. The
 * server, which has no sessionStorage, always draws the skeleton.
 */
export function HandedQuestionOrSkeleton({ conversationId }: { conversationId: string }) {
  const text = useSyncExternalStore(noChange, () => handedQuestion(conversationId), () => null);
  if (!text) return <TranscriptSkeleton />;
  // The chat's own question bubble (UserMessageBubble, plain tint), drawn here
  // without importing the row: this file is in the shell every page loads
  // (move-first.tsx). A pin keeps the two the same (home-first-frame.test.ts).
  const long = text.length > HANDED_TRUNCATE_LENGTH;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-end">
        <div className={HANDED_BUBBLE}>
          {long ? <div className="relative max-h-[200px] overflow-hidden">{text.slice(0, HANDED_TRUNCATE_LENGTH)}</div> : text}
        </div>
      </div>
    </div>
  );
}

/** The route's loading screen: the chat id from the route. */
export function RouteHandedQuestion() {
  const params = useParams<{ conversationId?: string }>();
  const conversationId = params?.conversationId;
  return conversationId ? <HandedQuestionOrSkeleton conversationId={conversationId} /> : <TranscriptSkeleton />;
}
