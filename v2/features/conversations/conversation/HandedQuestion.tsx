'use client';

import { useParams } from 'next/navigation';
import { useSyncExternalStore } from 'react';

import { handedQuestion } from './conv-init';
import { UserMessageBubble } from './rows/UserMessageRow';
import { TranscriptSkeleton } from './skeletons';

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
export function HandedQuestionOrSkeleton() {
  const params = useParams<{ conversationId?: string }>();
  const conversationId = params?.conversationId ?? null;
  const text = useSyncExternalStore(
    noChange,
    () => (conversationId ? handedQuestion(conversationId) : null),
    () => null,
  );
  if (!text) return <TranscriptSkeleton />;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-end">
        <UserMessageBubble content={text} tint="plain" />
      </div>
    </div>
  );
}
