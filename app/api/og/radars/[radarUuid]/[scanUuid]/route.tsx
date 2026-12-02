import { fetchScanForMetadata } from '@/lib/api/server';
import { radarCard, siteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a radar report (B2): "Radar report · radar", the
 * report's title, its opening. Read through the same public
 * `fetchScanForMetadata` as the page's tags; a private or unknown report gets
 * the site's card.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ radarUuid: string; scanUuid: string }> }) {
  const { radarUuid, scanUuid } = await params;
  const scan = await fetchScanForMetadata(radarUuid, scanUuid);
  if (!scan) return linkCardImage(siteCard('home'), { fallback: true });
  return linkCardImage(radarCard({ title: scan.title, radar: scan.radar?.name ?? null, report: scan.report }), { canTurnPrivate: true });
}
