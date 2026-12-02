import { privateCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

const KINDS = { note: 'Note', chat: 'Chat', space: 'Space', folder: 'Folder' } as const;

/**
 * The share card for a private note, chat, Space or folder (B2, thread
 * 44c7dd83): the kind and "Private", and nothing about the thing itself. It
 * reads no data, so it cannot leak any.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  return linkCardImage(privateCard(KINDS[kind as keyof typeof KINDS] ?? 'Note'));
}
