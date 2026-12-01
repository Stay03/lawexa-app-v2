'use client';

import { usePathname } from 'next/navigation';

import { ChatRouteLoading } from '@/v2/features/conversations/conversation/ChatRouteLoading';
import { HandedQuestionOrSkeleton } from '@/v2/features/conversations/conversation/HandedQuestion';
import { conversationIdOf } from '@/v2/features/conversations/warm';
import { SegmentFallback } from './segment-fallback';

/**
 * The v2 segment boundary's screen. Neutral (empty) unless the address names
 * the destination: then it is that destination's own loading screen.
 *
 * WHY THE CHAT (Lucy's probe, 1 December 2026): on a phone's first send from
 * the home page, the chat route's code was not on the device yet (on a
 * computer the sidebar's chat links had loaded it), so this boundary painted,
 * empty, between the move frame's question and the chat route's own loading
 * screen: the question, a blank quarter second, the question again. The
 * address is already /c/{id} by then, so the screen it stands in for is known,
 * not guessed: the chat frame, with the handed question.
 */
export function DestinationFallback({ label }: { label: string }) {
  const conversationId = conversationIdOf(usePathname() ?? '');
  if (conversationId) {
    return (
      <ChatRouteLoading>
        <HandedQuestionOrSkeleton conversationId={conversationId} />
      </ChatRouteLoading>
    );
  }
  return <SegmentFallback label={label} />;
}
