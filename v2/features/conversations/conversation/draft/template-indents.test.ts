import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { JSONContent } from '@tiptap/core';
import { getSchema } from '@tiptap/core';

import { noteIndent } from '@/lib/notes/note-html';
import { createNoteExtensions } from '@/v2/features/notes/editor/extensions';
import type { CaseMentionSnapshot, CaseMentionStore } from '@/v2/features/notes/editor/mention-store';
import { indentedLine, legalText, markdownToDoc } from './markdown-to-doc';

/* Template sub-clause levels (Stay's option 1, thread 2b658111), in Backend's
 * format: `<p data-indent="1".."4">` alone on its line, optionally with
 * `style="text-align: …"`, either order; a clause at a level also carries
 * `data-hang="1"`. TEST DATA throughout. */

const first = (markdown: string): JSONContent => markdownToDoc(markdown).content?.[0] ?? {};
const text = (node: JSONContent): string => (node.content ?? []).map((child) => child.text ?? '').join('');

test('an indented line is a paragraph at its level; a clause at a level also hangs', () => {
  const clause = first('<p data-indent="2">(a) the Tenant shall pay the rent monthly;</p>');
  assert.equal(clause.type, 'paragraph');
  assert.equal(clause.attrs?.indent, 2);
  assert.equal(clause.attrs?.hang, 1, 'its clause number hangs at its level');
  assert.equal(text(clause), '(a) the Tenant shall pay the rent monthly;');

  const plain = first('<p data-indent="1">TEST DATA words with no clause number</p>');
  assert.equal(plain.attrs?.indent, 1);
  assert.equal(plain.attrs?.hang, undefined);
});

test('an indented line may be aligned too, in either attribute order; a justified clause hangs, a centred one never does', () => {
  for (const line of ['<p data-indent="1" style="text-align: justify">(i) TEST DATA</p>', '<p style="text-align: justify" data-indent="1">(i) TEST DATA</p>']) {
    const node = first(line);
    assert.equal(node.attrs?.indent, 1, line);
    assert.equal(node.attrs?.textAlign, 'justify', line);
    // Fixture v7 (Techlead, 30 November 2026): legal templates justify their clauses, and they hang.
    assert.equal(node.attrs?.hang, 1, line);
  }
  const centred = first('<p data-indent="1" style="text-align: center">(i) TEST DATA</p>');
  assert.equal(centred.attrs?.textAlign, 'center');
  assert.equal(centred.attrs?.hang, undefined);
});

test('only levels 1 to 4 and only the two attributes make an indented line', () => {
  assert.equal(indentedLine('<p data-indent="5">x</p>'), null);
  assert.equal(indentedLine('<p data-indent="0">x</p>'), null);
  assert.equal(indentedLine('<p class="x" data-indent="1">x</p>'), null);
  assert.equal(indentedLine('<p data-indent="1" style="color: red">x</p>'), null);
  assert.equal(indentedLine('<h2 data-indent="1">x</h2>'), null, 'never a heading');
  assert.deepEqual(indentedLine("<p data-indent='3'>x</p>"), { indent: 3, align: null, words: 'x', closed: true });
  assert.deepEqual(indentedLine('<p data-indent="4">still arriv'), { indent: 4, align: null, words: 'still arriv', closed: false });
});

test('the inner words follow the aligned-line rules: bold, a line break, underscores kept', () => {
  const node = first('<p data-indent="2">**Signed** ____ for TEST DATA Ltd<br>Director</p>');
  assert.equal(node.attrs?.indent, 2);
  const bold = node.content?.find((child) => child.marks?.some((mark) => mark.type === 'bold'));
  assert.equal(bold?.text, 'Signed');
  assert.ok(node.content?.some((child) => child.type === 'hardBreak'));
  assert.match(text(node), /____ for TEST DATA Ltd/);
});

test('the legal-text pass leaves an indented line as written, so its clause number is not escaped', () => {
  const line = '<p data-indent="1">1. TEST DATA definitions</p>';
  assert.equal(legalText(line), line);
});

test('a draft still being written shows an indented line whose closing tag has not arrived', () => {
  const node = first('<p data-indent="3">(b) TEST DATA still arriv');
  assert.equal(node.attrs?.indent, 3);
  assert.equal(text(node), '(b) TEST DATA still arriv');
});

// ── The editor, the saved note and the reader ─────────────────────────────

const SNAPSHOT: CaseMentionSnapshot = { open: false, query: '', loading: false, failed: false, items: [], activeIndex: 0, anchor: null };
const stubStore: CaseMentionStore = {
  subscribe: () => () => undefined,
  getSnapshot: () => SNAPSHOT,
  getServerSnapshot: () => SNAPSHOT,
  start: () => undefined,
  update: () => undefined,
  exit: () => undefined,
  moveActive: () => undefined,
  setActive: () => undefined,
  choose: () => undefined,
  handleKeyDown: () => false,
  destroy: () => undefined,
};
const schema = getSchema(createNoteExtensions({ placeholder: '', mentionStore: stubStore }));

test('the editor keeps a level through a save: it writes data-indent with data-hang, and reads back only 1 to 4', () => {
  const doc = schema.nodeFromJSON(markdownToDoc('<p data-indent="2">(a) TEST DATA</p>'));
  doc.check();
  const paragraph = doc.firstChild;
  assert.ok(paragraph);
  assert.equal(paragraph.attrs.indent, 2);
  const toDOM = schema.nodes.paragraph.spec.toDOM;
  assert.ok(toDOM);
  const spec = toDOM(paragraph) as unknown as [string, Record<string, string>, ...unknown[]];
  assert.equal(spec[1]['data-indent'], '2');
  assert.equal(spec[1]['data-hang'], '1');

  const rule = schema.nodes.paragraph.spec.parseDOM?.[0];
  assert.ok(rule);
  const element = (value: string | null) =>
    ({ getAttribute: (name: string) => (name === 'data-indent' ? value : null), style: {} }) as unknown as HTMLElement;
  const attrs = (value: string | null) => (rule.getAttrs ? rule.getAttrs(element(value)) : rule.attrs) as { indent?: number | null };
  assert.equal(attrs('4').indent, 4);
  assert.equal(attrs('5').indent ?? null, null);
  assert.equal(attrs(null).indent ?? null, null);
});

test('a saved note reads the level, and only 1 to 4', () => {
  const element = (value: string | null) => ({ getAttribute: (name: string) => (name === 'data-indent' ? value : null) });
  assert.equal(noteIndent(element('1')), 1);
  assert.equal(noteIndent(element('4')), 4);
  assert.equal(noteIndent(element('5')), null);
  assert.equal(noteIndent(element('two')), null);
  assert.equal(noteIndent(element(null)), null);
});

test('one rule draws a level everywhere the hang is drawn: 2em a level, plus 2em for a clause', () => {
  const here = join(process.cwd(), 'v2', 'features');
  const css = readFileSync(join(here, 'notes', 'legal-text.css'), 'utf8');
  assert.match(css, /p\[data-indent='1'\] \{ padding-left: 2em; \}/);
  assert.match(css, /p\[data-indent='4'\] \{ padding-left: 8em; \}/);
  assert.match(css, /p\[data-indent='2'\]\[data-hang='1'\] \{ padding-left: 6em; \}/);
  assert.match(readFileSync(join(here, 'notes', 'reader', 'NoteContent.tsx'), 'utf8'), /\.\.\.\(node\.indent && \{ 'data-indent': String\(node\.indent\) \}\)/);
  assert.match(readFileSync(join(here, 'conversations', 'conversation', 'draft', 'DraftChangesView.tsx'), 'utf8'), /data-indent=\{indentOf\(node\)\}/);
});
