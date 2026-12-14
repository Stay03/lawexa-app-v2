import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { ToolMessage } from '@/types/chat';
import { detectEmptyResult } from '../tools/tool-content';
import { readStatuteProvisions, sectionRow, type StatuteProvision } from './statute-sections';

/* search_statutes with section search on returns provisions[] (Backend, section
 * search part 5, 14 Dec 2026). TEST DATA. */

function provision(overrides: Partial<StatuteProvision> = {}): StatuteProvision {
  return {
    statute_id: 7,
    statute_title: 'Test Data Cybercrimes Act 2015',
    statute_slug: 'test-data-cybercrimes-act-2015',
    year: 2015,
    country_code: 'NG',
    node_id: 70,
    node_type: 'section',
    number: '24',
    heading: 'Cyberstalking',
    path: 'Part III',
    text: 'TEST DATA. A person who sends a message that he knows to be false commits an offence.',
    link: 'https://lawexa.com/statutes/test-data-cybercrimes-act-2015/section-24',
    ...overrides,
  };
}

function searchStep(data: Record<string, unknown>): ToolMessage {
  return {
    toolName: 'search_statutes',
    toolStatus: 'complete',
    toolResult: { success: true, data: { data } },
  } as unknown as ToolMessage;
}

test('a provision row reads "Section 24: heading", the Act and Part, and opens the section here', () => {
  assert.deepEqual(sectionRow(provision()), {
    key: 'test-data-cybercrimes-act-2015/70',
    href: '/statutes/test-data-cybercrimes-act-2015/section-24',
    title: 'Section 24: Cyberstalking',
    meta: 'Test Data Cybercrimes Act 2015 · Part III',
    excerpt: 'TEST DATA. A person who sends a message that he knows to be false commits an offence.',
  });
});

test('no heading shows the label alone, no number the kind alone, and an empty path no Part', () => {
  const schedule = sectionRow(
    provision({
      node_type: 'schedule',
      number: null,
      heading: null,
      path: '',
      link: 'https://lawexa.com/statutes/test-data-cybercrimes-act-2015',
    }),
  );
  assert.equal(schedule.title, 'Schedule');
  assert.equal(schedule.meta, 'Test Data Cybercrimes Act 2015');
  assert.equal(schedule.href, '/statutes/test-data-cybercrimes-act-2015');
  assert.equal(sectionRow(provision({ node_type: 'article', number: '1', heading: null })).title, 'Article 1');
  assert.equal(
    sectionRow(provision({ path: 'Part III > Chapter 2' })).meta,
    'Test Data Cybercrimes Act 2015 · Part III > Chapter 2',
  );
});

test('a link off Lawexa, or a broken one, opens the Act page instead', () => {
  assert.equal(
    sectionRow(provision({ link: 'https://example.test/statutes/x/section-1' })).href,
    '/statutes/test-data-cybercrimes-act-2015',
  );
  assert.equal(sectionRow(provision({ link: 'not a link' })).href, '/statutes/test-data-cybercrimes-act-2015');
  assert.equal(
    sectionRow(provision({ link: 'https://www.lawexa.com/statutes/test-data-cybercrimes-act-2015/section-9' })).href,
    '/statutes/test-data-cybercrimes-act-2015/section-9',
  );
});

test('the excerpt is cut to 280 characters at a word', () => {
  const long = `TEST DATA ${'provision words '.repeat(100)}`.trim();
  const excerpt = sectionRow(provision({ text: long })).excerpt ?? '';
  assert.ok(excerpt.length <= 281, `excerpt is ${excerpt.length} characters`);
  assert.ok(excerpt.endsWith('…'));
  assert.ok(!excerpt.includes('  '));
});

test('empty text gives no excerpt line', () => {
  assert.equal(sectionRow(provision({ text: '' })).excerpt, null);
});

test('readStatuteProvisions keeps well-formed provisions and returns null when there are none', () => {
  assert.equal(readStatuteProvisions({ statutes: [] }), null);
  assert.equal(readStatuteProvisions({ provisions: [] }), null);
  assert.equal(readStatuteProvisions({ provisions: [{ node_type: 'section' }] }), null);
  const provisions = readStatuteProvisions({
    provisions: [provision(), { node_type: 'broken' }, provision({ node_id: 71, number: '25' })],
  });
  assert.deepEqual(
    provisions?.map((p) => p.node_id),
    [70, 71],
  );
});

test('an empty provision search says no statutes matched; a found one says nothing', () => {
  assert.equal(detectEmptyResult(searchStep({ provisions: [], total: 0 })), 'No statutes matched');
  assert.equal(detectEmptyResult(searchStep({ provisions: [provision()], total: 1 })), null);
  assert.equal(detectEmptyResult(searchStep({ statutes: [], total: 0 })), 'No statutes matched');
});
