import { isInviteCode, readInviteCode } from '@/components/join/join-model';
import { fetchInviteForMetadata } from '@/lib/api/server';
import { inviteCard, liveQuizInviteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a Space invite link (B2): "Invitation · Tunde Bakare
 * invited you to", the Space (or #channel), and how many are already there.
 * Read through the same public invite read as the page's tags. A link into
 * a live quiz game draws the live quiz card instead while the game is on.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = readInviteCode((await params).code);
  const invite = isInviteCode(code) ? await fetchInviteForMetadata(code) : null;
  if (!invite) return linkCardImage(inviteCard({ inviter: null, place: 'a Space on Lawexa', memberCount: null, initials: [] }), { fallback: true });
  // A link into a live quiz game says so while the game is on (thread 44c7dd83). Not kept: a game ends.
  if (invite.liveGame) {
    return linkCardImage(liveQuizInviteCard({ host: invite.inviterName, quizTitle: invite.liveGame.quizTitle, space: invite.spaceName }), {
      canTurnPrivate: true,
    });
  }
  return linkCardImage(
    inviteCard({
      inviter: invite.inviterName,
      place: invite.channelName ? `#${invite.channelName}` : invite.spaceName,
      memberCount: invite.memberCount,
      initials: [],
    }),
    { canTurnPrivate: true },
  );
}
