import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { CaseDetail, ReportPrinciple } from '@/types/case';
import {
  parseSidePanelValue,
  sidePanelValue,
} from '@/v2/features/conversations/conversation/side-panel/side-panel-value';
import {
  JUDGMENT_FILLER_AFTER,
  JUDGMENT_FILLER_BEFORE,
  judgmentQuote,
  principleOpening,
  readsFullJudgment,
} from './principle-panel';

/* A case principle opens its judgment in a side panel (Stay, 11 December 2026,
 * thread 0030534a). TEST DATA throughout. */

const here = join(process.cwd(), 'v2/features/cases');
const read = (path: string) => readFileSync(join(here, path), 'utf8');

const principle = (id: number, extra: Partial<ReportPrinciple> = {}): ReportPrinciple => ({
  id,
  principle: `TEST DATA principle ${id}`,
  type: 'ratio',
  tag: null,
  law_type: null,
  reviewed: true,
  order: id,
  verbatim_window: `TEST DATA passage round principle ${id}.`,
  verbatim_quote: `TEST DATA quote ${id}`,
  verbatim_quote_key: `test data quote ${id}`,
  ...extra,
});

type PanelCase = Pick<CaseDetail, 'has_full_report' | 'limit_exceeded' | 'locked_preview' | 'report_principles'>;

const whole: PanelCase = {
  has_full_report: true,
  limit_exceeded: false,
  locked_preview: null,
  report_principles: [principle(11), principle(12, { verbatim_quote_key: null }), principle(13, { verbatim_quote_key: null, verbatim_quote: null })],
};

test('a principle finds its passage by the key first, the raw quote second, and nothing without a judgment', () => {
  assert.equal(judgmentQuote(principle(1), true), 'test data quote 1');
  assert.equal(judgmentQuote(principle(1, { verbatim_quote_key: null }), true), 'TEST DATA quote 1');
  assert.equal(judgmentQuote(principle(1, { verbatim_quote_key: '  ', verbatim_quote: null }), true), null);
  assert.equal(judgmentQuote(principle(1), false), null);
});

test('the whole judgment is for a reader the case came whole to, with its judgment', () => {
  assert.equal(readsFullJudgment(whole, false), true);
  assert.equal(readsFullJudgment({ ...whole, has_full_report: false }, false), false);
  assert.equal(readsFullJudgment({ ...whole, limit_exceeded: true }, false), false);
  assert.equal(readsFullJudgment(whole, true), false, 'a locked reader never gets it');
});

test('a full reader opens the judgment at the span; a principle without one opens nothing', () => {
  assert.deepEqual(principleOpening(whole, 11, false), { kind: 'judgment', quote: 'test data quote 11' });
  assert.deepEqual(principleOpening(whole, 12, false), { kind: 'judgment', quote: 'TEST DATA quote 12' });
  assert.equal(principleOpening(whole, 13, false), null);
  assert.equal(principleOpening(whole, 99, false), null, 'a principle the case does not have');
});

test('a locked reader opens the passage alone, and nothing where none was sent', () => {
  const limited: PanelCase = { ...whole, limit_exceeded: true };
  assert.deepEqual(principleOpening(limited, 11, true), { kind: 'locked', passage: 'TEST DATA passage round principle 11.' });
  const bare = { ...limited, report_principles: [principle(11, { verbatim_window: null })] };
  assert.equal(principleOpening(bare, 11, true), null);
});

test("a locked case's first entry opens its passage; an editorial entry, or one without a passage, opens nothing", () => {
  const preview = (source: 'report' | 'editorial', window: string | null) => ({
    ...whole,
    has_full_report: true,
    limit_exceeded: true,
    report_principles: [],
    locked_preview: { reader: 'guest' as const, source, total: 4, first: { text: 'TEST DATA first', verbatim_window: window }, second: { text: 'TEST DATA second…' } },
  });
  assert.deepEqual(principleOpening(preview('report', 'TEST DATA first passage.'), 'first', true), { kind: 'locked', passage: 'TEST DATA first passage.' });
  assert.equal(principleOpening(preview('editorial', 'TEST DATA first passage.'), 'first', true), null);
  assert.equal(principleOpening(preview('report', null), 'first', true), null);
  assert.equal(principleOpening(whole, 'first', false), null, 'a whole case has no locked entry');
});

test('the panel is one ?side= value: principle:{id} or principle:first, and nothing else parses', () => {
  assert.equal(sidePanelValue({ kind: 'principle', ref: 12 }), 'principle:12');
  assert.equal(sidePanelValue({ kind: 'principle', ref: 'first' }), 'principle:first');
  assert.deepEqual(parseSidePanelValue('principle:12'), { kind: 'principle', ref: 12 });
  assert.deepEqual(parseSidePanelValue('principle:first'), { kind: 'principle', ref: 'first' });
  for (const value of ['principle:', 'principle:0', 'principle:-3', 'principle:1.5', 'principle:second', 'principle:99999999999999999999']) {
    assert.equal(parseSidePanelValue(value), null, value);
  }
});

test("the blurred text is fixed made-up text, never the case's: the locked panel reads no judgment", () => {
  assert.ok(JUDGMENT_FILLER_BEFORE.length >= 2 && JUDGMENT_FILLER_AFTER.length >= 2);
  const panel = read('detail/judgment-panel/PrinciplePanel.tsx');
  const locked = panel.slice(panel.indexOf('function LockedPassage'), panel.indexOf('function centre'));
  assert.doesNotMatch(locked, /useQuery|casesQueries|full_report|full_text/);
  assert.match(locked, /<Filler paragraphs=\{JUDGMENT_FILLER_BEFORE\} \/>/);
  assert.match(locked, /<Filler paragraphs=\{JUDGMENT_FILLER_AFTER\} \/>/);
  assert.match(panel, /aria-hidden className="doc-prose pointer-events-none flex flex-col gap-3 blur-\[5px\] select-none"/);
});

test('the rows show the principle alone, and a row is a button only when it opens something', () => {
  const doc = read('detail/CaseDocument.tsx');
  assert.doesNotMatch(doc, /JudgmentPassage|Read it in the judgment/);
  assert.doesNotMatch(doc, /<CaseText value=\{principle\.verbatim_window\}/);
  assert.match(doc, /opens=\{opensFor\(principle\.id\)\}/);
  assert.match(doc, /if \(!opener \|\| ref === null\) \{/);
});

test('the judgment is read ahead only for a reader the case came whole to, with the prefetch header', () => {
  const screen = read('detail/CaseScreen.tsx');
  assert.match(screen, /readAhead: readsWhole\s*\? \(\) => void queryClient\.prefetchQuery\(casesQueries\.prefetchReport\(slug\)\)\s*: undefined/);
  const queries = read('queries.ts');
  assert.match(queries, /prefetchReport: \(slug: string\) => \(\{[\s\S]*?includeFullReport: true, prefetch: true, signal/);
});

test("the locked panel's offer is pinned to the panel's foot, over the blur", () => {
  const panel = read('detail/judgment-panel/PrinciplePanel.tsx');
  const locked = panel.slice(panel.indexOf('function LockedPassage'), panel.indexOf('function centre'));
  // In the page end's look (look D, Techlead 14 Dec), centred and with the gaps closed.
  assert.match(locked, /className="sticky bottom-0 [^"]*from-popover[^"]*"[\s\S]*?<div className="flex flex-col items-center text-center">\s*<CaseEndContent reader=\{reader\} more=\{more\} compact \/>/);
  assert.ok(locked.indexOf('<CaseEndContent') > locked.indexOf('JUDGMENT_FILLER_AFTER'), 'the offer comes after the blurred text');
  assert.doesNotMatch(panel, /GuestOfferContent/);
  // The count comes from the case, as the page's end has it.
  assert.match(read('detail/CaseScreen.tsx'), /more=\{detail \? caseEndMore\(detail\) : 0\}/);
  assert.match(locked, /ref=\{centre\}\s*className="[^"]*scroll-mb-72/);
});

test('the full-judgment page and the panel find the passage with one hook', () => {
  assert.match(read('report/CaseReportScreen.tsx'), /useJudgmentHighlight\(quote\)/);
  assert.match(read('detail/judgment-panel/PrinciplePanel.tsx'), /useJudgmentHighlight\(text \? quote : null\)/);
});

test("the locked passage sits in the judgment's own text with the passage wash, no box (Stay, 13 Dec: option a)", () => {
  const panel = read('detail/judgment-panel/PrinciplePanel.tsx');
  const locked = panel.slice(panel.indexOf('function LockedPassage'), panel.indexOf('function centre'));
  assert.match(locked, /<div ref=\{centre\} className="doc-prose my-3 scroll-mb-72">\s*<CaseText value=\{passage\} marked \/>/);
  assert.doesNotMatch(locked, /blockquote|border-l|rounded-xl|bg-primary\/5/);
  assert.match(read('detail/case-text.tsx'), /<span className="doc-passage-mark">/);
  const css = read('detail/case-document.css');
  const rule = css.slice(css.indexOf('.v2-case-doc .doc-passage-mark {'));
  assert.match(rule, /background-color: color-mix\(in oklab, var\(--primary\) 26%, var\(--popover\)\);/);
  assert.match(rule, /box-decoration-break: clone;/);
});

test("a locked case has no bar along the screen's foot: the case's end is its one offer (Stay, 14 Dec: look D)", () => {
  const screen = read('detail/CaseScreen.tsx');
  assert.match(screen, /const lockReader = detail !== null \? caseLockReader\(detail, role\) : null;/);
  assert.doesNotMatch(screen, /CaseOfferBar|xl:pb-24/);
  const states = read('detail/states.tsx');
  assert.doesNotMatch(states, /CaseOfferBar|OFFER_BAR_ID/);
  // The panel beside it on a computer carries no offer; the phone's sheet,
  // which covers the page's end, keeps its own.
  const panel = read('detail/judgment-panel/PrinciplePanel.tsx');
  assert.match(panel, /<div className="sticky bottom-0 -mx-5 [^"]*from-popover[^"]* xl:hidden">/);
});

test('the panel runs to the foot of the screen, locked or not, and keeps the reading column its measure', () => {
  const screen = read('detail/CaseScreen.tsx');
  assert.match(screen, /'xl:h-\[calc\(100dvh-4\.25rem\)\]',/);
  assert.doesNotMatch(screen, /100dvh-9rem/);
  // The reading column keeps its measure beside the panel.
  assert.match(screen, /showDocked \? 'xl:w-\[min\(34rem,40%\)\]' : 'xl:w-\[min\(44rem,45%\)\]'/);
  // A locked panel shows a passage, and its title says so.
  assert.match(read('detail/judgment-panel/PrinciplePanel.tsx'), /title=\{opening\.kind === 'judgment' \? 'Full judgment' : 'From the judgment'\}/);
  assert.match(read('detail/judgment-panel/PrinciplePanel.tsx'), /"v2-case-doc flex min-h-full flex-col px-5 pt-5 xl:pb-6"/);
});

test("the locked reader's Full judgment button brings the case's end into view", () => {
  const actions = read('detail/CaseActions.tsx');
  const fn = actions.slice(actions.indexOf('function showGuestOffer'));
  assert.doesNotMatch(fn, /OFFER_BAR_ID/);
  assert.match(fn, /const offer = document\.getElementById\(GUEST_OFFER_ID\);/);
  assert.match(fn, /offer\.scrollIntoView\(/);
});
