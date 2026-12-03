import { liveQuizCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../_card/link-card';

export const runtime = 'nodejs';

/** The share card for a live quiz link (B2): a live game has no public read yet, so it names none. */
export async function GET() {
  return linkCardImage(liveQuizCard());
}
