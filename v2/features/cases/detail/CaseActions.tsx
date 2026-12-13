'use client';

import Link from 'next/link';
import { FileText } from 'lucide-react';

import { cn } from '@/lib/utils';
import { ACTION_PILL, FOCUS_RING } from '@/v2/shell/designs/modules';
import { BookmarkButton } from '@/v2/features/bookmarks/BookmarkButton';
import { AddToFolderButton } from '@/v2/features/folders/picker/AddToFolderButton';
import { ShareButton } from '@/v2/features/sharing/ShareButton';
import { FeedbackButton } from '@/v2/features/feedback/FeedbackButton';
import { GUEST_OFFER_ID, OFFER_BAR_ID } from './states';

/**
 * The case action row — save, share, and the full judgment when one exists.
 *
 * v1 put four buttons here (bookmark, share, feedback, add-to-folder) ABOVE the
 * case, so the first thing a reader met on a judgment was a toolbar. This row
 * sits UNDER the heading block, at the weight of metadata rather than of
 * controls: the case is the page, and the actions are things you do to it.
 *
 * FULL JUDGMENT LEADS the row (3 October 2026). It is the one action that takes
 * the reader further into the case, and as the last of four it was the one
 * that dropped alone onto a second line at phone width. It stays a pill, so
 * the row keeps the weight of metadata; a firmer outline and text mark it as
 * the way on.
 *
 * ADD TO FOLDER landed with the phase-4 folders wave and sits beside the
 * bookmark, which is its nearest relative: both file the case somewhere the
 * reader can find it again. FEEDBACK closes the row (v2 Stage 1, item 5): the
 * one shared report the statute and the note pages offer too.
 */
export function CaseActions({
  caseId,
  slug,
  title,
  isBookmarked,
  bookmarksCount,
  fullReport,
}: {
  caseId: number;
  slug: string;
  title: string;
  isBookmarked: boolean;
  bookmarksCount: number;
  /** `open` goes to the judgment; `offer` (a guest, who gets no report text)
   *  goes to the account offer on this page; null draws no button. */
  fullReport: 'open' | 'offer' | null;
}) {
  const pill = cn(ACTION_PILL, 'border-primary/40 text-foreground hover:border-primary/60', FOCUS_RING);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fullReport === 'open' ? (
        <Link href={`/cases/${slug}/report`} className={pill}>
          <FileText aria-hidden className="size-4 text-primary" />
          Full judgment
        </Link>
      ) : fullReport === 'offer' ? (
        <button type="button" onClick={showGuestOffer} className={pill}>
          <FileText aria-hidden className="size-4 text-primary" />
          Full judgment
        </button>
      ) : null}
      <BookmarkButton
        caseId={caseId}
        isBookmarked={isBookmarked}
        count={bookmarksCount}
        variant="full"
      />
      <AddToFolderButton target={{ type: 'case', contentId: caseId }} />
      <ShareButton title={title} label="Share this case" />
      <FeedbackButton type="case" contentId={caseId} />
    </div>
  );
}

/** Brings the account offer into view and puts focus on its first link, so a
 *  keyboard reader lands where a sighted one looks. On a computer the offer is
 *  the bar along the screen's foot, always in view, so it only takes focus. */
function showGuestOffer() {
  const bar = document.getElementById(OFFER_BAR_ID);
  if (bar && bar.offsetParent !== null) {
    bar.querySelector<HTMLElement>('a')?.focus();
    return;
  }
  const offer = document.getElementById(GUEST_OFFER_ID);
  if (!offer) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  offer.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
  offer.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
}

