import { certificateCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/** A certificate number's own characters; anything else is not drawn on a Lawexa card. */
const NUMBER = /^[A-Za-z0-9-]{4,40}$/;

/**
 * The share card for a certificate's check page (B2). It names no one
 * (Techlead, 2 December 2026, decision (b)): the check runs in the browser.
 * The number comes from the address, so only a number-shaped one is drawn.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return linkCardImage(certificateCard(NUMBER.test(number) ? number.toUpperCase() : null));
}
