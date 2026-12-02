import type { Metadata } from 'next';

import { SEO, getAppUrl } from '@/lib/constants/seo';
import { cardDescription, type LinkCard } from './link-cards';

/**
 * A page's share tags: og:* and twitter:* for one Lawexa share card (B2,
 * thread 44c7dd83). The words come from the same card the image draws
 * (lib/og/link-cards.ts), so a pasted link's text and picture agree.
 *
 * `image` is the card's route under `/api/og` ("cases/abc?view=judgment").
 * A private card's tags carry only the card's own words: whatever the page
 * passes as `title` is ignored for it, so nothing about the item can reach
 * og:title, og:description or the twitter tags.
 */
export function shareMetadata({
  card,
  image,
  path,
  title,
  description,
  type = 'website',
}: {
  card: LinkCard;
  /** The image route under `/api/og`, without the leading slash. */
  image: string;
  /** The page's own path, for og:url. */
  path?: string;
  /** The share title; the card's title when absent. */
  title?: string;
  /** The share description; the card's words when absent. */
  description?: string;
  type?: 'website' | 'article';
}): Pick<Metadata, 'openGraph' | 'twitter'> {
  const appUrl = getAppUrl().replace(/\/$/, '');
  const isPrivate = card.where === 'Private';
  const shareTitle = isPrivate ? card.title : (title ?? card.title);
  const shareDescription = isPrivate ? cardDescription(card) : (description ?? cardDescription(card));
  const imageUrl = `${appUrl}/api/og/${image}`;
  return {
    openGraph: {
      title: shareTitle,
      description: shareDescription,
      ...(path ? { url: `${appUrl}${path}` } : {}),
      siteName: SEO.siteName,
      type,
      locale: SEO.locale,
      images: [{ url: imageUrl, width: SEO.ogImageWidth, height: SEO.ogImageHeight, alt: shareTitle }],
    },
    twitter: {
      card: 'summary_large_image',
      title: shareTitle,
      description: shareDescription,
      site: SEO.twitterHandle,
      images: [imageUrl],
    },
  };
}
