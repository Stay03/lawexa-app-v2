import { fetchConversationForMetadata } from '@/lib/api/server';
import { answerCard, privateCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a chat in the one Lawexa card (B2, thread 44c7dd83). A
 * public chat reads "Answer · Asked by …" with its title and its description;
 * a private or deleted one (the public route answers 404 for both) gets the
 * private card, which names nothing about it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  const conversation = await fetchConversationForMetadata(conversationId);
  if (!conversation) return linkCardImage(privateCard('Chat'), { fallback: true });
  return linkCardImage(
    answerCard({ title: conversation.title, description: conversation.meta?.description ?? '', author: conversation.author?.name ?? null }),
    { canTurnPrivate: true },
  );
}
