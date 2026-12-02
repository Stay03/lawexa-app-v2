import { fetchCaseForMetadata } from '@/lib/api/server';
import { caseCard, siteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a case, and for its full judgment (`?view=judgment`), in
 * the one Lawexa card (B2, thread 44c7dd83): "Case · court, year", the case
 * name, and its LELR citation alone (Stay: display_citation only).
 *
 * It reads through the SAME `fetchCaseForMetadata` the page's
 * `generateMetadata` uses (unauthenticated, revalidated), so the unfurl and
 * the tags agree and the pair costs one upstream request. A case that is not
 * readable gets the site's own card, never a broken one.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const view = new URL(request.url).searchParams.get('view') === 'judgment' ? 'judgment' : 'case';
  const detail = await fetchCaseForMetadata(slug);
  return detail ? linkCardImage(caseCard(detail, view)) : linkCardImage(siteCard('home'), { fallback: true });
}
