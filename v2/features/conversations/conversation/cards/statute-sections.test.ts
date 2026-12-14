import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ToolMessage } from '@/types/chat';
import { detectEmptyResult } from '../tools/tool-content';
import { citedProvisions, readStatuteProvisions, sectionRow, type StatuteProvision } from './statute-sections';
import { citedSectionKeys, citedSectionsByGroup } from './cited-sections';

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

test('a provision with path or text null is skipped, so its row never crashes the chat', () => {
  const provisions = readStatuteProvisions({
    provisions: [
      { ...provision({ node_id: 72 }), path: null },
      { ...provision({ node_id: 73 }), text: null },
      provision({ node_id: 74 }),
    ],
  });
  assert.deepEqual(
    provisions?.map((p) => p.node_id),
    [74],
  );
  assert.equal(readStatuteProvisions({ provisions: [{ ...provision(), path: null }] }), null);
});

test('an empty provision search says no statutes matched; a found one says nothing', () => {
  assert.equal(detectEmptyResult(searchStep({ provisions: [], total: 0 })), 'No statutes matched');
  assert.equal(detectEmptyResult(searchStep({ provisions: [provision()], total: 1 })), null);
  assert.equal(detectEmptyResult(searchStep({ statutes: [], total: 0 })), 'No statutes matched');
});

/* ── Only the sections the answer cites (Stay locked part 5; Techlead, 14 Dec 2026) ── */

const ANSWER =
  'TEST DATA. Under [section 24](https://lawexa.com/statutes/test-data-cybercrimes-act-2015/section-24), ' +
  'and see /statutes/test-data-cybercrimes-act-2015/section-26. The Act itself: ' +
  'https://lawexa.com/statutes/test-data-cybercrimes-act-2015.';

test('an answer cites the sections it links to, absolute or relative, and never an Act page', () => {
  assert.deepEqual(citedSectionKeys(ANSWER), [
    'test-data-cybercrimes-act-2015/section-24',
    'test-data-cybercrimes-act-2015/section-26',
  ]);
  assert.deepEqual(citedSectionKeys('TEST DATA. No links here.'), []);
  assert.deepEqual(citedSectionKeys('[x](https://example.test/statutes/a/section-1)'), [], 'a foreign site is not ours');
});

test('the card keeps the cited provisions in search order and drops the rest', () => {
  const found = [
    provision({ node_id: 72, number: '26', link: 'https://lawexa.com/statutes/test-data-cybercrimes-act-2015/section-26' }),
    provision(),
    provision({ node_id: 90, number: '30', link: 'https://lawexa.com/statutes/test-data-cybercrimes-act-2015/section-30' }),
    provision({ node_id: 99, node_type: 'schedule', number: null, link: 'https://lawexa.com/statutes/test-data-cybercrimes-act-2015' }),
  ];
  assert.deepEqual(
    citedProvisions(found, citedSectionKeys(ANSWER)).map((p) => p.node_id),
    [72, 70],
  );
});

test('an answer that cites no section shows no card', () => {
  assert.deepEqual(citedProvisions([provision()], []), []);
  assert.deepEqual(citedProvisions([provision()], citedSectionKeys('TEST DATA. No links.')), []);
});

test('with the switch off the step is today’s Act list, untouched', () => {
  // No provisions: the reader steps aside and the Act list reads as before.
  assert.equal(readStatuteProvisions({ statutes: [{ id: 1, title: 'Test Data Act', slug: 'test-data-act' }], total: 1 }), null);
  const card = readFileSync(
    join(process.cwd(), 'v2', 'features', 'conversations', 'conversation', 'cards', 'StatuteResultsDisplay.tsx'),
    'utf8',
  );
  assert.match(
    card,
    /const sections = readStatuteProvisions\(innerData\);\s*if \(sections\) return \{ mode: 'sections', sections \};\s*const statutes = \(innerData\.statutes as StatuteInfo\[\]\) \?\? \[\];/,
  );
});

test('each chain reads the answer after it, up to the next question', () => {
  const tool = { id: 't', role: 'tool', content: '', toolName: 'search_statutes' } as never;
  const say = (role: 'user' | 'assistant', content: string) =>
    ({ type: 'single', message: { id: content, role, content } }) as never;
  const groups = [
    say('user', 'TEST DATA question one'),
    { type: 'tool-chain', messages: [tool] } as never,
    say('assistant', ANSWER),
    say('user', 'TEST DATA question two'),
    { type: 'tool-chain', messages: [tool] } as never,
    say('assistant', 'TEST DATA. No sections cited.'),
  ];
  const cited = citedSectionsByGroup(groups);
  assert.deepEqual(cited[1], [
    'test-data-cybercrimes-act-2015/section-24',
    'test-data-cybercrimes-act-2015/section-26',
  ]);
  assert.deepEqual(cited[4], [], 'the second question’s answer cites none');
  assert.deepEqual(cited[0], []);
});

test('the list hands each chain its cited sections and the card reads them', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
  const dir = ['v2', 'features', 'conversations', 'conversation'];
  const list = read(...dir, 'MessageList.tsx');
  assert.match(list, /const citedSections = useMemo\(\(\) => citedSectionsByGroup\(groups\), \[groups\]\);/);
  assert.match(list, /citedSections=\{citedSections\[gi\]\}/);
  assert.match(
    list,
    /<CitedSectionsContext\.Provider value=\{citedSections\}>\s*<CompactToolChain messages=\{steps\} inLastAnswer=\{inLastAnswer\} \/>\s*<\/CitedSectionsContext\.Provider>/,
  );
  const card = read(...dir, 'cards', 'StatuteResultsDisplay.tsx');
  assert.match(card, /const cited = useContext\(CitedSectionsContext\);/);
  assert.match(card, /const shown = citedProvisions\(data\.sections, cited\);\s*if \(shown\.length === 0\) return null;/);
  assert.doesNotMatch(card, /data\.sections\.map\(sectionRow\)/, 'never the whole search list');
});

test('a section with no page of its own is cited and opened by its #akn- fragment (Backend eefb6919)', () => {
  const link = 'https://lawexa.com/statutes/test-data-criminal-code-act-1916#akn-sch_1__sec_1';
  const scheduled = provision({
    statute_slug: 'test-data-criminal-code-act-1916',
    statute_title: 'Test Data Criminal Code Act 1916',
    node_id: 500,
    number: '1',
    heading: 'Interpretation',
    path: 'Schedule',
    link,
  });
  assert.deepEqual(citedSectionKeys(`TEST DATA. See [the Code, s.1](${link}).`), [
    'test-data-criminal-code-act-1916#akn-sch_1__sec_1',
  ]);
  assert.deepEqual(
    citedProvisions([provision(), scheduled], citedSectionKeys(`TEST DATA. See ${link}.`)).map((p) => p.node_id),
    [500],
  );
  assert.equal(sectionRow(scheduled).href, '/statutes/test-data-criminal-code-act-1916#akn-sch_1__sec_1');
  // A fragment that is not an AKN anchor, and an Act page with none, cite nothing.
  assert.deepEqual(citedSectionKeys('TEST DATA https://lawexa.com/statutes/x#top'), []);
  assert.deepEqual(citedSectionKeys('TEST DATA https://lawexa.com/statutes/x'), []);
});
