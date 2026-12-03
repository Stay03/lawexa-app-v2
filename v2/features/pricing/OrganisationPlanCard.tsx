'use client';

import { Mail } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { TCurrency } from '@/types/payment';
import { tierBenefits, type Period } from './model';
import {
  ORGANISATION_MIN_SEATS,
  organisationContactHref,
  organisationPriceView,
  type OrganisationPrice,
} from './organisation-plans';
import { BenefitList, MoreBenefits } from './PlanCard';

/**
 * OrganisationPlanCard — one organisation plan at the chosen period, set like
 * `PlanCard` so the two groups read as one page: the name, the price for the
 * first three seats, what a seat after them costs, the tier's benefit lines
 * (each seat gets the individual plan's), and "Contact us", since buying for
 * a firm is not built yet.
 */
export function OrganisationPlanCard({
  plan,
  period,
  currency,
  recommended,
}: {
  plan: OrganisationPrice;
  period: Period | null;
  currency: TCurrency;
  recommended: boolean;
}) {
  const price = organisationPriceView(plan, period, currency);
  const benefits = tierBenefits(plan.key);

  return (
    <Card
      className={cn(
        'h-full gap-0 py-0',
        recommended && 'bg-primary/[0.045] ring-2 ring-primary dark:bg-primary/[0.07]',
      )}
    >
      <div className="flex flex-col gap-1.5 px-5 pt-5">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight text-foreground">{plan.name}</h2>
          {recommended ? <Badge className="shrink-0">Recommended</Badge> : null}
        </div>
        <p className="text-[13px] leading-snug text-muted-foreground">
          For firms of {ORGANISATION_MIN_SEATS} or more. Every seat gets {plan.name}.
        </p>
      </div>

      <div
        key={`${plan.key}-${period}-${currency}`}
        className="px-5 pt-5 pb-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
      >
        <p className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="pricing-figure text-[2.5rem] text-foreground">{price.amount}</span>
          <span className="text-sm text-muted-foreground">{price.per}</span>
        </p>
        <p className="mt-2 text-[13px] leading-snug text-muted-foreground tabular-nums">{price.extraSeat}</p>
      </div>

      <div className="mx-5 border-t border-foreground/10" />

      <div className="flex flex-1 flex-col gap-3 px-5 py-5">
        {benefits ? (
          <>
            <BenefitList lines={benefits.highlighted} />
            {benefits.more.length > 0 ? <MoreBenefits lines={benefits.more} /> : null}
          </>
        ) : null}
      </div>

      <div className="px-5 pb-5">
        <Button
          asChild
          variant={recommended ? 'default' : 'outline'}
          className="h-11 w-full text-[15px] md:h-10 md:text-sm"
        >
          <a href={organisationContactHref(plan)}>
            <Mail aria-hidden />
            Contact us
          </a>
        </Button>
      </div>
    </Card>
  );
}
