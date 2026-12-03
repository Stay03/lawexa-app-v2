import { certificateCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a certificate's check page (B2). It names no one
 * (Techlead, 2 December 2026, decision (b)) and draws nothing from the
 * address: the number in a link is unverified text, and a Lawexa card must
 * never carry words its caller chose. The check page itself shows the result.
 */
export async function GET() {
  return linkCardImage(certificateCard());
}
