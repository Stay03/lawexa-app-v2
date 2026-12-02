import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { JSONContent } from '@tiptap/core';

import { templateDoc, templateMarkdown } from './template-doc';

/** Every text run in the document, with its marks' types, in order. */
function runs(node: JSONContent): { text: string; marks: string[] }[] {
  if (node.type === 'text') return [{ text: node.text ?? '', marks: (node.marks ?? []).map((mark) => mark.type) }];
  return (node.content ?? []).flatMap(runs);
}

test('a library template reads as a template: centred lines and bold, not typed tags', () => {
  const doc = templateDoc([
    { type: 'text', text: '<p style="text-align: center">**FOUNDERS AGREEMENT**</p>\n\n**BETWEEN:**' },
  ]);
  const [title, between] = doc.content ?? [];
  assert.equal(title.type, 'paragraph');
  assert.equal(title.attrs?.textAlign, 'center');
  assert.deepEqual(runs(title), [{ text: 'FOUNDERS AGREEMENT', marks: ['bold'] }]);
  assert.deepEqual(runs(between), [{ text: 'BETWEEN:', marks: ['bold'] }]);
  assert.ok(!JSON.stringify(doc).includes('<p'), 'no tag is left as text');
});

test('a blank is its own run, marked with its name, inside the run\'s other marks', () => {
  const doc = templateDoc([
    { type: 'text', text: '**' },
    { type: 'blank', name: "LANDLORD'S FULL NAME" },
    { type: 'text', text: '** of ' },
    { type: 'blank', name: 'ADDRESS' },
    { type: 'text', text: ' in [2024] LPELR' },
  ]);
  const all = runs(doc);
  assert.deepEqual(all, [
    { text: "LANDLORD'S FULL NAME", marks: ['blank', 'bold'] },
    { text: ' of ', marks: [] },
    { text: 'ADDRESS', marks: ['blank'] },
    { text: ' in [2024] LPELR', marks: [] },
  ]);
  const blank = (doc.content?.[0].content ?? [])[0];
  assert.deepEqual(blank.marks?.[0], { type: 'blank', attrs: { name: "LANDLORD'S FULL NAME" } });
});

test('a blank name that looks like Markdown stays the name (tokens, not brackets)', () => {
  const { markdown, names } = templateMarkdown([
    { type: 'blank', name: 'PARTY A' },
    { type: 'text', text: '(the Seller)' },
  ]);
  assert.ok(!markdown.includes('[PARTY A]'));
  assert.deepEqual(names, ['PARTY A']);
  assert.deepEqual(runs(templateDoc([{ type: 'blank', name: 'PARTY A' }, { type: 'text', text: '(the Seller)' }])), [
    { text: 'PARTY A', marks: ['blank'] },
    { text: '(the Seller)', marks: [] },
  ]);
});

test('a signature fence is the signing table, its blanks still marked', () => {
  const doc = templateDoc([
    { type: 'text', text: '```signature\n' },
    { type: 'blank', name: 'SELLER' },
    { type: 'text', text: ' | ' },
    { type: 'blank', name: 'BUYER' },
    { type: 'text', text: '\n```' },
  ]);
  const table = (doc.content ?? []).find((node) => node.type === 'table');
  assert.ok(table, 'a table');
  assert.equal(table.attrs?.signature, true);
  const names = runs(table).filter((run) => run.marks.includes('blank')).map((run) => run.text);
  assert.deepEqual(names, ['SELLER', 'BUYER']);
});

test('a blank inside a centred or justified line is still its chip (live template 178)', () => {
  const doc = templateDoc([
    { type: 'text', text: '<p style="text-align: center"><strong>' },
    { type: 'blank', name: 'PARTY A' },
    { type: 'text', text: '</strong></p>\n\n<p style="text-align: justify">made on the ____ day of ' },
    { type: 'blank', name: 'YEAR' },
    { type: 'text', text: '.</p>' },
  ]);
  const [centred, justified] = doc.content ?? [];
  assert.equal(centred.attrs?.textAlign, 'center');
  assert.deepEqual(runs(centred), [{ text: 'PARTY A', marks: ['blank', 'bold'] }]);
  assert.equal(justified.attrs?.textAlign, 'justify');
  assert.deepEqual(runs(justified), [
    { text: 'made on the ____ day of ', marks: [] },
    { text: 'YEAR', marks: ['blank'] },
    { text: '.', marks: [] },
  ]);
});
