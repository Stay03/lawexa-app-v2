import { sidePanelSsrValue } from '@/v2/features/conversations/conversation/side-panel/side-panel-value';
import type { Metadata } from 'next';
import { privateCard } from '@/lib/og/link-cards';
import { shareMetadata } from '@/lib/og/share-metadata';
import { fetchConversationForMetadata } from '@/lib/api/server';
import { SEO, getAppUrl } from '@/lib/constants/seo';
import { ConversationScreen } from '@/v2/features/conversations/conversation/ConversationScreen';
import { jumpTarget } from '@/v2/features/conversations/conversation/jump-target';

/**
 * v2 `/c/[conversationId]` — server shell. Follows the v2 metadata convention
 * (app/v2/layout.tsx docblock): a server `page.tsx` exporting `generateMetadata`
 * that renders a `'use client'` child. The metadata mirrors v1's `/c/[id]`
 * reference implementation field-for-field (bare `title` so the root
 * "%s | Lawexa" template appends the brand; canonical + OG built from the FRONTEND
 * app URL, never the backend `meta.canonical`; the per-conversation OG card).
 *
 * OWNERSHIP, UNCHANGED IN STRENGTH. This segment no longer calls
 * `verifySession()` — that `await` was an uncached `/auth/me` round trip on every
 * navigation into a conversation (React `cache()` dedupes only within one server
 * render, and a soft navigation re-renders this page without re-rendering the
 * layout), which is what made `loading.tsx` cover a wait on Laravel every time.
 * That shortened the wait but did not remove the boundary; `unstable_dynamicStaleTime`
 * below does, by letting a return trip skip the round trip entirely. The ownership id
 * the client screen checks against is still `verifySession()`'s server-verified
 * `user.id` and nothing else: the v2 layout calls `verifySession()` once and
 * publishes that id through `<V2SessionProvider>`, and `ConversationScreen` reads
 * it from there. Same function, same server, same value — only the delivery
 * changed, from a prop threaded through this page to context threaded through the
 * layout. Cookie presence is never substituted for it, and the backend remains
 * the authority regardless (the transcript fetch 401s on its own).
 */
interface ConversationPageProps {
  params: Promise<{ conversationId: string }>;
  /** `?m={id}`: a message to go to once the chat opens (jump-target.ts).
   *  `?game={uuid}`: a Space chat's live quiz to open over it (a notification). */
  searchParams: Promise<{ m?: string | string[]; game?: string | string[]; side?: string | string[] }>;
}

export async function generateMetadata({ params }: ConversationPageProps): Promise<Metadata> {
  const { conversationId } = await params;
  const appUrl = getAppUrl();
  const conversation = await fetchConversationForMetadata(conversationId);

  // Private / archived / non-existent (API 404) → the site default title
  // (already brand-prefixed, so opt out of the template with `absolute`), and
  // the private card when the link is pasted: it names nothing about the chat
  // (thread 44c7dd83).
  if (!conversation) {
    return {
      title: { absolute: SEO.defaultTitle },
      description: SEO.defaultDescription,
      ...shareMetadata({ card: privateCard('Chat'), image: 'private/chat' }),
    };
  }

  const { meta } = conversation;
  const canonicalUrl = `${appUrl}/c/${conversationId}`;
  const ogImageUrl = `${appUrl}/api/og/c/${conversationId}`;

  return {
    title: meta.title,
    description: meta.description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: meta.title,
      description: meta.description,
      url: canonicalUrl,
      siteName: SEO.siteName,
      type: 'article',
      locale: SEO.locale,
      images: [
        {
          url: ogImageUrl,
          width: SEO.ogImageWidth,
          height: SEO.ogImageHeight,
          alt: conversation.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: meta.title,
      description: meta.description,
      site: SEO.twitterHandle,
      images: [ogImageUrl],
    },
    robots: { index: true, follow: true },
  };
}

/**
 * KEEP THIS PAGE IN THE CLIENT ROUTER CACHE FOR 30 MINUTES. Same lever and same
 * safety argument as `app/v2/conversations/page.tsx`, which carries the full note.
 *
 * WHY 30, NOT 5 (owner's phone test, 7 October 2026). The transcript stays in
 * memory for 30 minutes (`GC_TIMES.list`), but at 5 minutes this payload expired
 * first: a conversation reopened after a 6-minute detour sent the round trip and
 * showed `loading.tsx` over a transcript the app already held (measured on live:
 * 1 of 3 such reopens). Matching the two windows removes that.
 *
 * The transcript itself is already cached (`conversationsQueries.detail`, 30-minute
 * retention, seeded into the engine at construction), so a revisit re-painted it in
 * the first render — but only AFTER a server round trip that this segment does not
 * need, with `loading.tsx` over the top of it. Re-using the payload is what lets
 * that first render actually be the first thing the user sees.
 *
 * WHAT THE PAYLOAD HOLDS. Only this route's metadata (title, canonical, OG card)
 * and `<ConversationScreen conversationId jumpTo>`, which carries no data: the
 * page awaits nothing but its params and its query, neither of which costs I/O,
 * and `jumpTo` is the `?m=` of the URL the router caches it under (a
 * notification's link to a message, jump-target.ts). That is head content, invisible in-app, and
 * `fetchConversationForMetadata` is itself revalidated every 60s server-side.
 * Everything the reader sees comes from the client queries, which this window
 * does not touch: the conversation record is re-read from the server on every
 * arrival (at the tap, or on mount: `checkOnArrival`) and kept in memory for
 * 30 minutes whatever this value is. So raising it changes only the head tags; the
 * browser tab's title can lag by up to 30 minutes.
 *
 * Known, and not caused by this window: a conversation deleted elsewhere while
 * its transcript is still in memory keeps showing that transcript until the
 * page reloads. The re-read answers 404 and the device copy is deleted, but the
 * screen does not switch to "not available" for a record it already holds.
 * That is the same at 300 s.
 */
export const unstable_dynamicStaleTime = 1800;

export default async function V2ConversationPage({ params, searchParams }: ConversationPageProps) {
  // The only remaining awaits: the route params and the query, which cost no I/O.
  const { conversationId } = await params;
  const { m, game, side } = await searchParams;

  return (
    <ConversationScreen
      conversationId={conversationId}
      jumpTo={jumpTarget(m)}
      initialGameUuid={typeof game === 'string' && game !== '' ? game : null}
      initialSide={sidePanelSsrValue(side)}
    />
  );
}
