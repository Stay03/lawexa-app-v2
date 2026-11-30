import { ConversationFrame } from '@/v2/features/conversations/conversation/skeletons';
import { HandedQuestionOrSkeleton } from '@/v2/features/conversations/conversation/HandedQuestion';
import { RouteSkeletonMark } from '@/v2/features/conversations/conversation/route-skeleton-mark';

/**
 * Route-level loading boundary for `/c/[conversationId]`, following the v2
 * loading convention (docs/v2-docs/foundation-standards.md §8).
 *
 * WHAT IT COVERS. The page awaits nothing but its own params — identity comes from
 * `<V2SessionProvider>` in the v2 layout — so this boundary covers only the RSC
 * round trip for the route segment, never a wait on Laravel. The route is dynamic
 * (the layout reads cookies), but the page now exports `unstable_dynamicStaleTime`,
 * so a return trip inside that window is served from the client router cache and
 * NEVER reaches this file. It is the cold-open shape, which is what a route
 * boundary is for.
 *
 * ONE SILHOUETTE, NOT TWO. This draws the SAME transcript shape that `MessageList`
 * draws while it resolves (`v2/features/conversations/conversation/skeletons`). The
 * message box is not in it: the chat's box is the shell's (`ChatDock`, message box
 * B), already on screen from the tap, and it outlives this file, which is deleted
 * when the screen commits.
 *
 * GEOMETRY IS THE SCREEN'S OWN, copied so nothing shifts on hand-off: the reading
 * column (`max-w-2xl`, `px-4 pt-6`) inside the scroll region, the transcript's
 * reserved bottom padding for the floating pill (`--v2-conv-dock-h`, with the same
 * `7rem` pre-measure fallback MessageList uses), exactly as the screen lays it out.
 *
 * `aria-hidden` + `inert` per §8(ii): a Suspense fallback is DELETED (not
 * reconciled) the moment content arrives, so anything focusable or stateful in here
 * would have its focus and caret destroyed mid-interaction. A single `role="status"`
 * node outside the hidden subtree carries the announcement.
 *
 * `RouteSkeletonMark` tells the screen this skeleton is up, so the screen shows
 * its own (identical) skeleton at once instead of holding it (skeleton-hold.ts).
 */
export default function Loading() {
  return (
    // `data-v2-chat-frame`: below the open bar's buttons on a phone, as the
    // screen it stands in for is (shell.css `.v2-shell[data-v2-chat]`).
    <div className="relative flex h-full min-h-0 flex-col" data-v2-chat-frame="">
      <RouteSkeletonMark />
      <span role="status" className="sr-only">
        Loading this conversation
      </span>
      {/* A first message from the homepage shows its question here, not grey bars (HandedQuestion). */}
      <ConversationFrame>
        <HandedQuestionOrSkeleton />
      </ConversationFrame>
    </div>
  );
}
