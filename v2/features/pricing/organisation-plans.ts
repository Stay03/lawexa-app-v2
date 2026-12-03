import { calculateAnnualSavingsPct, formatMoneyMajor } from '@/lib/utils/payment-format';
import type { TCurrency } from '@/types/payment';
import { ENTERPRISE_EMAIL, type Period } from './model';

/**
 * Organisation plans: the pricing page's second group, for firms (Stay's ask,
 * thread 6e0079a3; Arthur settled the terms at 07:04, 3 December 2026).
 *
 * ── THE TERMS ──────────────────────────────────────────────────────────────
 * A plan's price covers its first three seats together; each seat after the
 * third costs a third of the monthly price. The annual and US Dollar prices
 * keep the ratio today's individual plans have to their Naira monthly price.
 * Buying is not built yet, so every card's button is "Contact us", a mail to
 * the address the Enterprise tab already uses.
 *
 * ── ONE PLACE FOR EVERY NUMBER ─────────────────────────────────────────────
 * The server's plan list has no organisation plans yet, so the prices live
 * here, in this one object, in whole units of the currency. Change a price
 * here and every card follows. When Backend adds organisation plan rows, the
 * page reads them through `organisationPlans` instead, and only that function
 * changes.
 */

/** The seats every organisation plan includes, and the fewest a firm can have. */
export const ORGANISATION_MIN_SEATS = 3;

export interface OrganisationPrice {
  /** The individual tier this mirrors ("basic", "pro", "plus", "ai-counsel"): its benefit lines are the seat's. */
  key: string;
  name: string;
  /** For the first three seats, together. */
  monthly: number;
  annual: number;
  /** A month, for each seat after the third. */
  extraSeatMonthly: number;
}

export const ORGANISATION_PRICES: Record<TCurrency, readonly OrganisationPrice[]> = {
  NGN: [
    { key: 'basic', name: 'Basic', monthly: 20_000, annual: 196_000, extraSeatMonthly: 6_667 },
    { key: 'pro', name: 'Pro', monthly: 50_000, annual: 520_000, extraSeatMonthly: 16_667 },
    { key: 'plus', name: 'Plus', monthly: 100_000, annual: 1_050_000, extraSeatMonthly: 33_333 },
    { key: 'ai-counsel', name: 'AI Counsel', monthly: 200_000, annual: 2_040_000, extraSeatMonthly: 66_667 },
  ],
  USD: [
    { key: 'basic', name: 'Basic', monthly: 41, annual: 408, extraSeatMonthly: 13.67 },
    { key: 'pro', name: 'Pro', monthly: 167, annual: 1_666, extraSeatMonthly: 55.67 },
    { key: 'plus', name: 'Plus', monthly: 300, annual: 3_000, extraSeatMonthly: 100 },
    { key: 'ai-counsel', name: 'AI Counsel', monthly: 500, annual: 5_000, extraSeatMonthly: 166.67 },
  ],
};

/** The organisation plans sold in `currency`, cheapest first. */
export function organisationPlans(currency: TCurrency): readonly OrganisationPrice[] {
  return [...(ORGANISATION_PRICES[currency] ?? [])].sort((a, b) => a.monthly - b.monthly);
}

/** Organisation plans are sold monthly or yearly; any other period shows monthly. */
export function organisationPeriod(period: Period | null): 'monthly' | 'annually' {
  return period === 'annually' ? 'annually' : 'monthly';
}

export interface OrganisationPriceView {
  /** "₦50,000". */
  amount: string;
  /** "a month for 3 seats". */
  per: string;
  /** "₦16,667 a month for each seat after the third". */
  extraSeat: string;
}

export function organisationPriceView(
  plan: OrganisationPrice,
  period: Period | null,
  currency: TCurrency,
): OrganisationPriceView {
  const yearly = organisationPeriod(period) === 'annually';
  return {
    amount: formatMoneyMajor(yearly ? plan.annual : plan.monthly, currency),
    per: `${yearly ? 'a year' : 'a month'} for ${ORGANISATION_MIN_SEATS} seats`,
    extraSeat: `${formatMoneyMajor(plan.extraSeatMonthly, currency)} a month for each seat after the third`,
  };
}

/**
 * The hint beside "Yearly" on the organisation group: "save 13%", "save up to
 * 18%", or null. Worked from these prices, not the individual plans', whose
 * yearly saving differs.
 */
export function organisationSavingHint(plans: readonly OrganisationPrice[]): string | null {
  const savings = plans
    .map((plan) => calculateAnnualSavingsPct(plan.monthly, plan.annual))
    .filter((saving) => saving > 0);
  if (savings.length === 0) return null;
  const best = Math.max(...savings);
  return savings.every((saving) => saving === best) ? `save ${best}%` : `save up to ${best}%`;
}

/** The mail a card's "Contact us" opens, with the plan named in the subject. */
export function organisationContactHref(plan: Pick<OrganisationPrice, 'name'>): string {
  return `mailto:${ENTERPRISE_EMAIL}?subject=${encodeURIComponent(`Organisation plan: ${plan.name}`)}`;
}

/** The two groups on the Plans tab. Individual is the bare URL. */
export const PLAN_GROUPS = [
  { value: 'individual', label: 'Individual' },
  { value: 'organisation', label: 'Organisation' },
] as const;
export type PlanGroup = (typeof PLAN_GROUPS)[number]['value'];

/** `?group=organisation` opens the organisation plans; anything else is Individual. */
export function parsePlanGroup(raw: string | null): PlanGroup {
  return raw === 'organisation' ? 'organisation' : 'individual';
}

export function planGroupParam(group: PlanGroup): string | null {
  return group === 'individual' ? null : group;
}
