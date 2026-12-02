import type { Metadata } from 'next';

import { JoinScreen } from '@/components/join/JoinScreen';
import { isInviteCode, readInviteCode } from '@/components/join/join-model';
import { fetchInviteForMetadata } from '@/lib/api/server';
import { inviteCard, liveQuizInviteCard } from '@/lib/og/link-cards';
import { shareMetadata } from '@/lib/og/share-metadata';

/**
 * `/join/{code}` — the screen an invite link lands on.
 *
 * ── WHY IT LIVES HERE AND NOT UNDER `app/v2/` ──────────────────────────────
 * It was built under `app/v2/` first, with an exception in `proxy.ts` so it
 * would reach people without the opt-in cookie. Then it was opened in a browser
 * signed out, and the top of the page read "Chat · Work · Study" — a stranger
 * with no account was being shown the signed-in app's navigation, because
 * everything under `app/v2/` inherits the `AppShell` layout.
 *
 * The fix was not to fight that layout. It was to notice the page does not
 * belong inside the app at all: it is the doorstep, not a room. Sitting at the
 * app root it inherits only `app/layout.tsx` — providers, no chrome — and it is
 * served to EVERYONE by default, so the proxy exception disappeared with it.
 * `quiz-results` is here for the same reason.
 *
 * THE SCREEN ITSELF THEREFORE LIVES IN `components/join/`, NOT `v2/`. Lint
 * caught the first attempt: v1 code may not import from v2, because the whole
 * point of the strangler-fig layout is that v2 stays separately deletable. A
 * page served to everybody cannot depend on the half of the app only some
 * people see, so the screen uses `components/ui` primitives only.
 *
 * `noindex`: an invite code is a key, and keys do not belong in search results.
 */
/**
 * THE CARD THAT APPEARS WHEN THE LINK IS PASTED INTO WHATSAPP.
 *
 * @arthur, 2026-08-10: the page itself was right and this was still wrong. A
 * static title meant every invite ever sent previewed as "Join on Lawexa" over
 * the site's generic blurb about legal research — so the moment somebody shares
 * an invite, the thing their friend actually reads says nothing about the space
 * they are being invited to. The landing page we spent the afternoon on is the
 * SECOND thing they see. This is the first.
 *
 * So the preview is fetched here, on the server, and the card is written from
 * it. The endpoint is deliberately unauthenticated — WhatsApp's crawler carries
 * no account, which is exactly the case it was built for.
 *
 * `noindex` STAYS. An invite code is a key: it may be unfurled in a chat, and
 * it must never be sitting in a search result. Unfurling and indexing are
 * different things and this allows only the first.
 *
 * ── AND IT SHIPPED BROKEN, FOR ONE CHARACTER (@arthur, 2026-08-11) ─────────
 * `NEXT_PUBLIC_API_URL` is the ORIGIN — `https://prod-api.lawexa.com` — and
 * every other caller in the app appends `/api` itself (`lib/api/client.ts`
 * builds its `baseURL` that way). This function read it as though it already
 * contained `/api`, so the real request went to `/invite-links/{code}`, got a
 * 404, fell into the `!response.ok` branch, and returned the generic card. For
 * every invite ever sent.
 *
 * IT WAS INVISIBLE BECAUSE THE FALLBACK STRING WAS RIGHT. The `??` default has
 * `/api` in it, so a machine with no env var — which is what a quick local
 * check looks like — produced a perfect card, and a machine with the env var
 * set produced a broken one. The env var being SET is the failing case, which
 * is the opposite of where anybody looks.
 *
 * Two rules out of it. Compose the API base through `getApiUrl()` like the rest
 * of the app rather than reading the variable raw, and verify a share card by
 * reading the deployed page's `<meta>` tags — not by opening the page and
 * seeing it look right. The card and the page are different renders and only
 * one of them was ever checked.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const code = readInviteCode((await params).code);
  const fallback: Metadata = {
    title: 'Join on Lawexa',
    description: 'You have been invited to a space on Lawexa.',
    robots: { index: false, follow: false },
  };

  // A value that cannot be a code has nothing to preview.
  if (!isInviteCode(code)) return fallback;

  const invite = await fetchInviteForMetadata(code);
  if (!invite) return fallback;

  // A link into a live quiz game, while the game is on: the tags say what the card says (thread 44c7dd83).
  if (invite.liveGame) {
    const card = liveQuizInviteCard({ host: invite.inviterName, quizTitle: invite.liveGame.quizTitle, space: invite.spaceName });
    const title = `${card.where}: ${card.title}`;
    const description = `Join the game in ${invite.spaceName} on Lawexa.`;
    return {
      title,
      description,
      robots: { index: false, follow: false },
      ...shareMetadata({ card, image: `join/${encodeURIComponent(code)}`, path: `/join/${encodeURIComponent(code)}`, title, description }),
    };
  }

  // The channel is the more specific thing when the link names one.
  const place = invite.channelName ? `#${invite.channelName}` : invite.spaceName;
  const title = invite.inviterName
    ? `${invite.inviterName} invited you to ${place}`
    : `You have been invited to ${place}`;

  // Same rule as the page: never blank, and never a placeholder either.
  const description =
    invite.description ||
    (invite.channelName
      ? `A channel in ${invite.spaceName} on Lawexa.`
      : invite.spaceType === 'study'
        ? `A study space on Lawexa. ${invite.memberCount} already here.`
        : `A work space on Lawexa. ${invite.memberCount} already here.`);

  return {
    title,
    description,
    robots: { index: false, follow: false },
    // The invite's own share card (B2, thread 44c7dd83), through the same read.
    ...shareMetadata({
      card: inviteCard({ inviter: invite.inviterName, place, memberCount: invite.memberCount, initials: [] }),
      image: `join/${encodeURIComponent(code)}`,
      path: `/join/${encodeURIComponent(code)}`,
      title,
      description,
    }),
  };
}

export default async function JoinPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const code = readInviteCode((await params).code);
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <JoinScreen code={code} />
    </main>
  );
}
