'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Lock, Scale, WifiOff } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CaseViewLimitError } from '@/types/case';
import { signInHref } from '@/v2/runtime/sign-in-href';
import { AccountOfferButtons, SeePlansButton } from '@/v2/shell/AccountOfferButtons';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { formatCaseDate } from '../case-row-model';
import { caseEndBody } from './guest-fade';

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
  if (reader) return <CaseEnd reader={reader} more={null} />;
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
 * How a locked case ends, the case's one offer at every width (look D; Stay,
 * 14 December 2026, thread 0030534a): a centred close in the reading column,
 * straight under the fading principle, like the end of a printed report. A
 * diamond rule, the title, what a plan opens, one action and a quiet line under
 * it. It replaced the bar along the screen's foot, so the judgment panel beside
 * it on a computer carries no offer of its own. A case with no principles ends
 * on it too, in the summary's place (`more` null).
 */
export function CaseEnd({ reader, more }: { reader: CaseLockReader; more: number | null }) {
  const pathname = usePathname();
  return (
    <div id={GUEST_OFFER_ID} className="flex scroll-mt-6 flex-col items-center pt-6 pb-4 text-center">
      <div aria-hidden className="flex items-center gap-3">
        <span className="h-px w-16 bg-gradient-to-r from-transparent to-primary/50" />
        <span className="size-1.5 rotate-45 bg-primary/70" />
        <span className="h-px w-16 bg-gradient-to-l from-transparent to-primary/50" />
      </div>
      <h2 className="mt-7 font-[family-name:var(--font-fraunces)] text-[1.5rem] leading-[1.15] font-semibold tracking-[-0.015em] text-balance text-foreground sm:text-[1.75rem]">
        {CASE_OFFER_TITLE}
      </h2>
      <p className="mt-3 max-w-[31rem] text-[0.9375rem] leading-relaxed text-balance text-muted-foreground">
        {caseEndBody(reader, more)}
      </p>
      <Link
        href={reader === 'member' ? '/pricing' : '/register'}
        className={cn(
          'v2-interactive mt-7 inline-flex h-11 items-center justify-center rounded-full bg-primary px-7 text-[0.9375rem] font-medium text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-colors hover:bg-primary/90',
          FOCUS_RING,
        )}
      >
        {reader === 'member' ? 'See plans' : 'Create a free account'}
      </Link>
      {reader === 'member' ? (
        <p className="mt-4 text-sm text-muted-foreground">Auto-renews monthly. Cancel anytime.</p>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link
            href={signInHref(pathname)}
            className={cn(
              'v2-interactive font-medium whitespace-nowrap text-foreground underline decoration-foreground/25 underline-offset-[3px] transition-colors hover:decoration-foreground/70',
              FOCUS_RING,
            )}
          >
            Sign in
          </Link>
        </p>
      )}
    </div>
  );
}

/** The offer's anchor, for the locked reader's "Full judgment" button. */
export const GUEST_OFFER_ID = 'case-guest-offer';

/**
 * The offer's words (Techlead, 13 December 2026: an old title said
 * "Subscribe" over a "Create an account" button, so a guest could not tell
 * what it costs). A guest starts free; a member already has the account.
 */
export const CASE_OFFER_TITLE = 'Read the full case';
export const CASE_OFFER_BODY_GUEST = 'Start with a free account, then pick a Lawexa plan.';
export const CASE_OFFER_BODY_MEMBER = 'Every principle, the summary and the full judgment come with a Lawexa plan.';

/** The offer alone, for the judgment panel's sheet on a phone, which covers the
 *  page's end ({@link CaseEnd}). It keeps the same title. */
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
        <p className="text-sm font-semibold text-foreground">{CASE_OFFER_TITLE}</p>
        <p className="max-w-md text-sm text-muted-foreground">
          {reader === 'member' ? CASE_OFFER_BODY_MEMBER : CASE_OFFER_BODY_GUEST}
        </p>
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
