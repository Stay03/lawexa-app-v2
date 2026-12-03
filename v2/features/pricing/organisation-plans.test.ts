import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ORGANISATION_MIN_SEATS,
  ORGANISATION_PRICES,
  organisationContactHref,
  organisationPeriod,
  organisationPlans,
  organisationPriceView,
  organisationSavingHint,
  parsePlanGroup,
  planGroupParam,
} from './organisation-plans';

/* Organisation plans on the pricing page (thread 6e0079a3; Arthur's terms, 07:04Z 3 Dec 2026). */

test('the prices are the ones Arthur and Techlead set, in both currencies', () => {
  const row = (currency: 'NGN' | 'USD') =>
    ORGANISATION_PRICES[currency].map((plan) => [plan.name, plan.monthly, plan.annual, plan.extraSeatMonthly]);
  assert.deepEqual(row('NGN'), [
    ['Basic', 20_000, 196_000, 6_667],
    ['Pro', 50_000, 520_000, 16_667],
    ['Plus', 100_000, 1_050_000, 33_333],
    ['AI Counsel', 200_000, 2_040_000, 66_667],
  ]);
  assert.deepEqual(row('USD'), [
    ['Basic', 41, 408, 13.67],
    ['Pro', 167, 1_666, 55.67],
    ['Plus', 300, 3_000, 100],
    ['AI Counsel', 500, 5_000, 166.67],
  ]);
  assert.equal(ORGANISATION_MIN_SEATS, 3);
});

test('an extra seat is a third of the monthly price, to the nearest unit the currency shows', () => {
  for (const [currency, step] of [['NGN', 1], ['USD', 0.01]] as const) {
    for (const plan of ORGANISATION_PRICES[currency]) {
      assert.ok(Math.abs(plan.extraSeatMonthly - plan.monthly / 3) <= step / 2 + 1e-9, `${currency} ${plan.name}`);
    }
  }
});

test('a card prints the price for three seats, the period, and the extra seat', () => {
  const pro = organisationPlans('NGN').find((plan) => plan.key === 'pro')!;
  assert.deepEqual(organisationPriceView(pro, 'monthly', 'NGN'), {
    amount: '₦50,000',
    per: 'a month for 3 seats',
    extraSeat: '₦16,667 a month for each seat after the third',
  });
  assert.equal(organisationPriceView(pro, 'annually', 'NGN').amount, '₦520,000');
  assert.equal(organisationPriceView(pro, 'annually', 'NGN').per, 'a year for 3 seats');
  const usdBasic = organisationPlans('USD')[0];
  assert.equal(organisationPriceView(usdBasic, 'monthly', 'USD').extraSeat, '$13.67 a month for each seat after the third');
  // Daily is a test period for individual plans; an organisation card shows monthly.
  assert.equal(organisationPeriod('daily'), 'monthly');
  assert.equal(organisationPeriod(null), 'monthly');
});

test('the yearly hint comes from the organisation prices', () => {
  // Basic 18%, Pro 13%, Plus 13%, AI Counsel 15% in Naira.
  assert.equal(organisationSavingHint(organisationPlans('NGN')), 'save up to 18%');
  assert.equal(organisationSavingHint([]), null);
});

test('"Contact us" mails the enterprise address with the plan in the subject', () => {
  assert.equal(
    organisationContactHref({ name: 'AI Counsel' }),
    'mailto:enterprise@lawexa.com?subject=Organisation%20plan%3A%20AI%20Counsel',
  );
});

test('the group is in the URL: Individual is the bare URL, anything unknown is Individual', () => {
  assert.equal(parsePlanGroup(null), 'individual');
  assert.equal(parsePlanGroup('organisation'), 'organisation');
  assert.equal(parsePlanGroup('firm'), 'individual');
  assert.equal(planGroupParam('individual'), null);
  assert.equal(planGroupParam('organisation'), 'organisation');
});

test('the organisation view keeps the switches, drops checkout, and offers no daily period', () => {
  const screen = readFileSync(join(process.cwd(), 'v2', 'features', 'pricing', 'PricingScreen.tsx'), 'utf8');
  assert.match(screen, /const periods = periodsOnSale\(tiers, offersDaily && !organisation\);/);
  assert.match(screen, /\{organisation \? \(\s*<OrganisationPlans period=\{period\} currency=\{currency\} \/>/);
  const card = readFileSync(join(process.cwd(), 'v2', 'features', 'pricing', 'OrganisationPlanCard.tsx'), 'utf8');
  assert.match(card, /Contact us/);
  assert.doesNotMatch(card, /onChoose|checkout/);
});
