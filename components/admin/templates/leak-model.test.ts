import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  changesLine,
  compareRows,
  leakHoldLine,
  leakMarks,
  leakStatusOf,
  leakSummary,
  leftoverSegments,
  paragraphsOf,
  verbatimLine,
} from './leak-model';
import { bulkApproveMessage } from './template-model';

/* The leak check and the proposed rewrite (Backend's template-structural API, 25 November 2026). TEST DATA. */

const LEAK = {
  checked: true,
  passed: false,
  leftovers: [
    { paragraph: 2, text: 'Chidi Okafor', found_by: 'names' },
    { paragraph: 2, text: '₦4,500,000', found_by: 'amounts' },
  ],
  story_paragraphs: [3],
  verbatim_percent: 12.4,
  verbatim_limit_percent: 20,
};

test('paragraphs are the blocks between blank lines, numbered from 1', () => {
  const text = 'TEST DATA. TENANCY AGREEMENT\n\nThis agreement is made on [DATE]\nbetween [LANDLORD]\n\n\n  \nand [TENANT].\r\n\r\nSigned.';
  assert.deepEqual(paragraphsOf(text), ['TEST DATA. TENANCY AGREEMENT', 'This agreement is made on [DATE]\nbetween [LANDLORD]', 'and [TENANT].', 'Signed.']);
  assert.deepEqual(paragraphsOf(''), []);
});

test('an unknown leak status reads as none', () => {
  assert.equal(leakStatusOf('flagged'), 'flagged');
  assert.equal(leakStatusOf('maybe'), null);
  assert.equal(leakStatusOf(null), null);
});

test('the leak marks sit on their paragraphs', () => {
  const marks = leakMarks({ leak: LEAK });
  assert.deepEqual(marks.get(2), { leftovers: [{ text: 'Chidi Okafor', foundBy: 'names' }, { text: '₦4,500,000', foundBy: 'amounts' }], story: false });
  assert.deepEqual(marks.get(3), { leftovers: [], story: true });
  assert.equal(marks.has(1), false);
  assert.equal(leakMarks(null).size, 0);
});

test('leftover words are marked where they sit, any case, overlaps merged', () => {
  const paragraph = 'TEST DATA. The tenant, CHIDI Okafor, pays ₦4,500,000 a year; Chidi Okafor signs.';
  const segments = leftoverSegments(paragraph, ['Chidi Okafor', '₦4,500,000', 'not here']);
  assert.deepEqual(segments.filter((s) => s.leftover).map((s) => s.text), ['CHIDI Okafor', '₦4,500,000', 'Chidi Okafor']);
  assert.equal(segments.map((s) => s.text).join(''), paragraph);
  assert.deepEqual(leftoverSegments('TEST DATA. abcdef', ['bcd', 'cde']), [
    { text: 'TEST DATA. a', leftover: false },
    { text: 'bcde', leftover: true },
    { text: 'f', leftover: false },
  ]);
});

test('the leak view says what was found, in a line', () => {
  assert.equal(leakSummary('flagged', { leak: LEAK }), '2 facts left in; 1 paragraph tells the original case.');
  assert.equal(leakSummary('passed', { leak: { ...LEAK, passed: true, leftovers: [], story_paragraphs: [] } }), 'No facts from the original document were found.');
  assert.equal(leakSummary('unchecked', { leak: { ...LEAK, checked: false } }), 'The leak check has not run on this text.');
  assert.equal(leakSummary(null, null), 'The leak check has not run on this text.');
  assert.equal(verbatimLine({ leak: LEAK }), 'Copied word for word: 12% (limit 20%)');
});

test('the comparison lines up unchanged paragraphs and pairs the changed ones', () => {
  const live = 'TEST DATA. TENANCY\n\nThe tenant is Chidi Okafor.\n\nRent is ₦4,500,000.\n\nSigned.';
  const proposed = 'TEST DATA. TENANCY\n\nThe tenant is [TENANT].\n\nRent is [RENT].\n\nNotices go to [ADDRESS].\n\nSigned.';
  const rows = compareRows(live, proposed);
  assert.deepEqual(rows, [
    { live: 'TEST DATA. TENANCY', proposed: 'TEST DATA. TENANCY', changed: false },
    { live: 'The tenant is Chidi Okafor.', proposed: 'The tenant is [TENANT].', changed: true },
    { live: 'Rent is ₦4,500,000.', proposed: 'Rent is [RENT].', changed: true },
    { live: null, proposed: 'Notices go to [ADDRESS].', changed: true },
    { live: 'Signed.', proposed: 'Signed.', changed: false },
  ]);
  assert.equal(changesLine(rows), '3 of 5 paragraphs change');
  assert.equal(changesLine(compareRows('TEST DATA.', 'TEST DATA.')), 'The proposal is the same text.');
  // A paragraph only removed keeps an empty proposed side.
  assert.deepEqual(compareRows('TEST DATA. A\n\nB', 'TEST DATA. A'), [
    { live: 'TEST DATA. A', proposed: 'TEST DATA. A', changed: false },
    { live: 'B', proposed: null, changed: true },
  ]);
});

test('bulk approve says what it held for a leak review', () => {
  assert.equal(leakHoldLine({ held_for_leak_review: 4 }), '4 held for a leak review (flagged or not checked). Open them from the Leak check filter.');
  assert.equal(leakHoldLine({}), null);
  const message = bulkApproveMessage({ approved: 3, skipped: [{ uuid: 'u1', reason: 'TEST DATA. Flagged.', code: 'leak_flagged' }] });
  assert.equal(message.detail, '1 held for a leak review');
});

test('bulk approve rounds keep the leak hold once, not once a round', async () => {
  const { approveInRounds } = await import('./template-model');
  const answers = [
    { approved: 500, skipped: [], remaining: 120, held_for_leak_review: 4 },
    { approved: 120, skipped: [], remaining: 0, held_for_leak_review: 4 },
  ];
  let calls = 0;
  const result = await approveInRounds({ all_drafts: true }, async () => answers[calls++], () => {});
  assert.equal(result.approved, 620);
  assert.equal(result.held_for_leak_review, 4);
  const none = await approveInRounds({ uuids: ['TEST-DATA'] }, async () => ({ approved: 1, skipped: [] }), () => {});
  assert.equal('held_for_leak_review' in none, false);
});

test('Backend names the checks: a missed blank, or found in review; a fact with no paragraph is listed apart', async () => {
  const { foundByLabel, unplacedLeftovers } = await import('./leak-model');
  assert.equal(foundByLabel('listed_detail'), 'Missed blank');
  assert.equal(foundByLabel('review'), 'Found in review');
  assert.equal(foundByLabel('story_check'), 'Story check');
  const report = { leak: { ...LEAK, leftovers: [...LEAK.leftovers, { paragraph: null, text: 'TEST DATA Lekki', found_by: 'review' }] } };
  assert.deepEqual(unplacedLeftovers(report), [{ text: 'TEST DATA Lekki', foundBy: 'review' }]);
  assert.equal(leakMarks(report).has(0), false);
  assert.equal(leakMarks(report).get(2)?.leftovers.length, 2);
});

test('a refused approve says why, from the code in its errors', async () => {
  const { proposalRefusal, proposalRefusalLine } = await import('./leak-model');
  assert.equal(proposalRefusal({ proposal_stale: ['TEST DATA. Edited after this new version was made.'] }), 'stale');
  assert.equal(proposalRefusal({ proposal_missing: ['TEST DATA. Nothing waits.'] }), 'missing');
  assert.equal(proposalRefusal({ name: ['TEST DATA.'] }), null);
  assert.equal(proposalRefusal(null), null);
  assert.equal(proposalRefusalLine('stale', { proposal_stale: ['TEST DATA. Edited after this new version was made.'] }), 'TEST DATA. Edited after this new version was made.');
  assert.equal(proposalRefusalLine('missing', null), 'No rewrite waits for this template any more.');
});

test('a leak check that could not measure the copied share says nothing about it', () => {
  assert.equal(verbatimLine({ leak: { ...LEAK, verbatim_percent: null } }), null);
});
