import { fetchStatuteForMetadata } from '@/lib/api/server';
import { siteCard, statuteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a statute in the one Lawexa card (B2, thread 44c7dd83):
 * "Statute · country, year" (or its kind: "Rules · …"), the title, and the
 * designation ("Act 459") in gold when it adds to the title. A section link
 * shares this card; its tags name the section.
 *
 * It reads through the SAME `fetchStatuteForMetadata` the page's
 * `generateMetadata` uses (unauthenticated, revalidated daily), so the unfurl
 * and the tags agree and the pair costs one request against the public API's
 * 60-a-minute limit for our whole server.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const detail = await fetchStatuteForMetadata(slug);
  return detail ? linkCardImage(statuteCard(detail)) : linkCardImage(siteCard('home'), { fallback: true });
}
