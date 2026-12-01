import type { ReactNode } from 'react';

import { ConversationFrame } from './skeletons';
import { RouteSkeletonMark } from './route-skeleton-mark';

/**
 * A chat's loading screen: the chat frame, with the question a home send
 * handed over (HandedQuestion), else the transcript skeleton. Drawn by the
 * chat route's own `loading.tsx` and by the v2 segment boundary when the
 * address is a chat (`DestinationFallback`), so both show the same screen.
 */
export function ChatRouteLoading({ children }: { children: ReactNode }) {
  return (
    // `data-v2-chat-frame`: below the open bar's buttons on a phone, as the
    // screen it stands in for is (shell.css `.v2-shell[data-v2-chat]`).
    <div className="relative flex h-full min-h-0 flex-col" data-v2-chat-frame="">
      <RouteSkeletonMark />
      <span role="status" className="sr-only">
        Loading this conversation
      </span>
      <ConversationFrame>{children}</ConversationFrame>
    </div>
  );
}
