'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Lock, Scale, WifiOff } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CaseViewLimitError } from '@/types/case';
import { AccountOfferButtons, SeePlansButton } from '@/v2/shell/AccountOfferButtons';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { formatCaseDate } from '../case-row-model';

/** The reading column every case surface shares — heading, document, states. */
export const CASE_COLUMN = 'mx-auto w-full max-w-3xl px-4 pb-24 pt-5 sm:pt-8';

/**
 * The case-page skeleton: the document's real geometry — heading block, action
 * row, and a few paragraphs of body — so the hand-off to the real case moves
 * nothing.
 *
 * It pulses in every caller, route fallback included (standards §8i). A wait is
 * a wait: the reader cannot tell an RSC payload from a query, so showing them
 * two different appearances only prints a seam into the middle of the load.
 */
export function CaseDocumentSkeleton({
  header,
}: {
  /** The heading block already known (a tapped row's `CaseHeader`,
   *  `CaseFallback`), drawn in place of its silhouette. */
  header?: ReactNode;
} = {}) {
  return (
    <div aria-hidden className="flex flex-col gap-9">
      {/* The header silhouette: kicker · name · citation · topic · actions. */}
      {header ?? (
        <div className="flex flex-col gap-3 border-b border-border/60 pb-6">
          <Skeleton className="h-4 w-48 rounded" />
          <Skeleton className="h-[1.2em] w-4/5 rounded-lg doc-title" />
          <Skeleton className="h-6 w-2/5 rounded" />
          <Skeleton className="h-[1.4375rem] w-3/5 rounded" />
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-[5.6rem] rounded-full" />
            <Skeleton className="h-9 w-[8.3rem] rounded-full" />
            <Skeleton className="h-9 w-[5.5rem] rounded-full" />
            <Skeleton className="h-9 w-[6.9rem] rounded-full" />
          </div>
        </div>
      )}

      {/* The principles and the summary: a section heading, then lines at the
          reading text's own pitch (`.doc-prose`, 17px/1.75, 18px/1.8 from md),
          so the text starts where the bars did. */}
      <SkeletonSection lines={[100, 96, 99, 70]} />
      <SkeletonSection lines={[100, 97, 99, 92, 100, 68]} />
    </div>
  );
}

/** A section heading bar and its lines, spaced as `CaseDocument` spaces them. */
function SkeletonSection({ lines }: { lines: readonly number[] }) {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-32 rounded" />
      <div className="space-y-[0.8rem] md:space-y-[0.9rem]">
        {lines.map((width, index) => (
          <Skeleton
            key={index}
            className="h-[1.0625rem] rounded md:h-[1.125rem]"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    </div>
  );
}

function PageState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: typeof Scale;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-2xl bg-secondary text-muted-foreground"
      >
        <Icon className="size-6" />
      </span>
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{title}</p>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function CaseErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <PageState
      icon={WifiOff}
      title="Couldn't load this case"
      description="Something went wrong while loading the case. Please try again."
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

export function CaseNotFoundState() {
  return (
    <PageState
      icon={Scale}
      title="Case not found"
      description="This case does not exist, or it has been removed from the library."
      action={
        <Button asChild size="sm" variant="outline">
          <Link href="/cases">Browse cases</Link>
        </Button>
      }
    />
  );
}

/**
 * The SOFT limit — the case loaded, but the plan's monthly allowance is spent so
 * the summary is withheld. Everything else on the page (title, court, holding,
 * citations) still renders, which is the difference between a paywall and a
 * dead end: the reader can still tell whether this is the case they wanted.
 *
 * Gold, not red. A limit is an invitation to upgrade, not a failure — the same
 * distinction the composer's block banner draws.
 */
export function ViewLimitNotice({
  message,
  reader = null,
}: {
  message?: string;
  /** Who the case is locked for; null for the monthly limit. */
  reader?: CaseLockReader | null;
}) {
  if (reader) return <LockedSummaryNotice reader={reader} />;
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-5">
      <span
        aria-hidden
        className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"
      >
        <Lock className="size-5" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">
          Summary hidden — monthly limit reached
        </p>
        <p className="max-w-md text-sm text-muted-foreground">
          {message ||
            'You have used all your case views for this month. Upgrade to keep reading full summaries.'}
        </p>
      </div>
      <Link
        href="/pricing"
        className={cn(
          'v2-interactive inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90',
          FOCUS_RING,
        )}
      >
        Upgrade plan
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </div>
  );
}

/** Who a case is locked for: a guest, or a signed-in reader without a paid
 *  plan (`member`). */
export type CaseLockReader = 'guest' | 'member';

/**
 * A LOCKED case (v2 Stage 1, item 1; server guest-locks, 27 November 2026): a
 * guest, or a signed-in reader without a paid plan, gets the case without its
 * summary. That is not a monthly limit, so it does not say so; it says what a
 * plan gives. A guest gets the way in (an account, or signing in); a member
 * gets the plans. The card is for a case with no principles; with principles,
 * the offer sits inline under their fade ({@link GuestOffer}).
 */
function LockedSummaryNotice({ reader }: { reader: CaseLockReader }) {
  return (
    <div
      id={GUEST_OFFER_ID}
      className="flex scroll-mt-6 flex-col items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-5 xl:hidden"
    >
      <GuestOfferContent reader={reader} />
    </div>
  );
}

/** The offer's anchor, for the guest's "Full judgment" button. */
export const GUEST_OFFER_ID = 'case-guest-offer';

/**
 * The account offer under a guest's fading principles (A2, the pick of 19
 * October 2026, 13:06 UTC): inline under a thin rule, no card, so the fade
 * runs straight into it.
 */
export function GuestOffer({ reader }: { reader: CaseLockReader }) {
  return (
    <div
      id={GUEST_OFFER_ID}
      className="flex scroll-mt-6 flex-col items-start gap-3 border-t border-border/60 pt-5 xl:hidden"
    >
      <GuestOfferContent reader={reader} />
    </div>
  );
}

/** The bar's anchor, for the guest's "Full judgment" button on a computer. */
export const OFFER_BAR_ID = 'case-offer-bar';

/**
 * A locked case's ONE offer on a computer (xl and up; Stay, 13 December 2026,
 * thread 0030534a, option 3): a bar along the foot of the screen, under the
 * reading and the judgment panel alike, open or closed. Neither column shows an
 * offer of its own there (`xl:hidden` on the page's offers and on the panel's
 * pinned one). Below xl the page and the sheet keep their own offers, as before.
 * It overlaps the end of the page by its own height (`-mt-16`), so it adds no
 * scroll; the column and the panel keep that room clear (CaseScreen).
 */
export function CaseOfferBar({
  reader,
  besideColumn,
}: {
  reader: CaseLockReader;
  /** No panel open: the bar's contents start where the reading column's do. */
  besideColumn: boolean;
}) {
  return (
    <div
      id={OFFER_BAR_ID}
      role="region"
      aria-label="Subscribe"
      className="sticky bottom-0 z-30 -mt-16 hidden h-16 items-center border-t border-foreground/15 bg-popover shadow-[0_-12px_32px_-24px_rgba(0,0,0,0.35)] xl:flex"
    >
      <div className={cn('flex w-full min-w-0 items-center gap-4', besideColumn ? 'mx-auto max-w-3xl px-4' : 'px-6')}>
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
        >
          <Lock className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-[family-name:var(--font-fraunces)] text-[1.0625rem] leading-snug font-semibold text-foreground">
            {CASE_BAR_TITLE}
          </p>
          <p className="truncate text-sm text-muted-foreground">{reader === 'member' ? CASE_BAR_BODY_MEMBER : CASE_BAR_BODY_GUEST}</p>
        </div>
        {reader === 'member' ? <SeePlansButton /> : <AccountOfferButtons className="flex-nowrap" />}
      </div>
    </div>
  );
}

/**
 * The bar's words (Techlead, 13 December 2026: its old title said
 * "Subscribe" over a "Create an account" button, so a guest could not tell
 * what it costs). A guest starts free; a member already has the account.
 */
export const CASE_BAR_TITLE = 'Read the full case';
export const CASE_BAR_BODY_GUEST = 'Start with a free account, then pick a Lawexa plan.';
export const CASE_BAR_BODY_MEMBER = 'Every principle, the summary and the full judgment come with a Lawexa plan.';

/** The offer's words, the same for both readers (agreed 27 November 2026);
 *  only the buttons differ. */
export const CASE_LOCK_TITLE = 'Subscribe to read the full case';
export const CASE_LOCK_BODY = 'The full principles and the summary come with a Lawexa plan.';

/** The offer alone, for a surface with its own frame (the judgment panel). */
export function GuestOfferContent({ reader }: { reader: CaseLockReader }) {
  return (
    <>
      <span
        aria-hidden
        className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"
      >
        <Lock className="size-5" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{CASE_LOCK_TITLE}</p>
        <p className="max-w-md text-sm text-muted-foreground">{CASE_LOCK_BODY}</p>
      </div>
      {reader === 'member' ? <SeePlansButton /> : <AccountOfferButtons />}
    </>
  );
}

/**
 * The HARD limit — a 429, so no case data arrived at all. This replaces the page
 * rather than a section of it, and it says the two things a blocked reader needs:
 * how much they have used, and when it resets.
 */
export function CaseHardLimitState({
  limit,
  message,
}: {
  limit: CaseViewLimitError;
  message?: string;
}) {
  const resets = formatCaseDate(limit.resets_at, 'long');

  return (
    <PageState
      icon={Lock}
      title="Monthly view limit reached"
      description={
        message || 'You have used all your case views for this month.'
      }
      action={
        <div className="flex flex-col items-center gap-4">
          <p className="text-sm text-muted-foreground">
            <span className="tabular-nums text-foreground">
              {limit.used} / {limit.plan_limit}
            </span>{' '}
            views used
            {resets ? (
              <>
                {' · '}resets{' '}
                <span className="text-foreground">{resets}</span>
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/cases">Browse cases</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/pricing">
                Upgrade plan
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      }
    />
  );
}
