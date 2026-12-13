import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { ToolMessage } from '@/types/chat';
import { detectEmptyResult } from '../tools/tool-content';
import { readStatuteSections, sectionRow, type StatuteSection } from './statute-sections';

/* search_statutes with section search on returns sections[] (Backend, 13 Dec 2026). TEST DATA. */

function section(overrides: Partial<StatuteSection> = {}): StatuteSection {
  return {
    statute: {
      id: 7,
      slug: 'test-data-companies-act-2020',
      title: 'Test Data Companies and Allied Matters Act 2020',
      short_title: 'Test Data Companies Act',
      year: 2020,
      country: { name: 'Nigeria', code: 'NG' },
    },
    label: 'Section 54',
    title: 'Fiduciary interests of a secretary',
    path: 'section-54',
    parent_context: 'Part IV',
    text: 'TEST DATA. A secretary stands in a fiduciary relationship towards the company.',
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

test('a section row reads "label: heading", the Act and Part, and links to the section', () => {
  assert.deepEqual(sectionRow(section()), {
    key: 'test-data-companies-act-2020/section-54',
    href: '/statutes/test-data-companies-act-2020/section-54',
    title: 'Section 54: Fiduciary interests of a secretary',
    meta: 'Test Data Companies Act · Part IV',
    excerpt: 'TEST DATA. A secretary stands in a fiduciary relationship towards the company.',
  });
});

test('a provision with no heading shows its label alone, and an Act with no short title its title', () => {
  const row = sectionRow(
    section({
      label: 'Third Schedule',
      title: null,
      path: 'third-schedule',
      parent_context: null,
      statute: { ...section().statute, short_title: null },
    }),
  );
  assert.equal(row.title, 'Third Schedule');
  assert.equal(row.meta, 'Test Data Companies and Allied Matters Act 2020');
  assert.equal(row.href, '/statutes/test-data-companies-act-2020/third-schedule');
});

test('the excerpt is cut to 280 characters at a word', () => {
  const long = `TEST DATA ${'provision words '.repeat(100)}`.trim();
  const excerpt = sectionRow(section({ text: long })).excerpt ?? '';
  assert.ok(excerpt.length <= 281, `excerpt is ${excerpt.length} characters`);
  assert.ok(excerpt.endsWith('…'));
  assert.ok(!excerpt.includes('  '));
});

test('empty text gives no excerpt line', () => {
  assert.equal(sectionRow(section({ text: '' })).excerpt, null);
});

test('readStatuteSections keeps well-formed sections and returns null when there are none', () => {
  assert.equal(readStatuteSections({ statutes: [] }), null);
  assert.equal(readStatuteSections({ sections: [] }), null);
  assert.equal(readStatuteSections({ sections: [{ label: 'Section 1' }] }), null);
  const sections = readStatuteSections({ sections: [section(), { label: 'broken' }, section({ path: 'section-55' })] });
  assert.deepEqual(
    sections?.map((s) => s.path),
    ['section-54', 'section-55'],
  );
});

test('an empty section search says no statutes matched; a found one says nothing', () => {
  assert.equal(detectEmptyResult(searchStep({ sections: [], total: 0 })), 'No statutes matched');
  assert.equal(detectEmptyResult(searchStep({ sections: [section()], total: 1 })), null);
  assert.equal(detectEmptyResult(searchStep({ statutes: [], total: 0 })), 'No statutes matched');
});
