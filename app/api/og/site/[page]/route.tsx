import { siteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/** The share card for Lawexa's own pages: home, pricing, and a referral link (B2, thread 44c7dd83). */
export async function GET(_request: Request, { params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  return linkCardImage(siteCard(page === 'pricing' || page === 'referral' ? page : 'home'));
}
