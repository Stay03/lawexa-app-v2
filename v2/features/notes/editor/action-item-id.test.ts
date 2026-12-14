import { test } from 'node:test';
import assert from 'node:assert/strict';

import { getAttributesFromExtensions, getSchema } from '@tiptap/core';

import { ACTION_ITEM_ID_ATTRIBUTE, actionItemId, createNoteExtensions } from './extensions';
import type { CaseMentionSnapshot, CaseMentionStore } from './mention-store';

/* A recording's action item keeps its id through the note editor (Note Taker,
 * Arthur's option A, 14 Dec 2026): read from `<li data-item-id>`, written back
 * on save, and not carried onto a new item made by Enter. */

const SNAPSHOT: CaseMentionSnapshot = {
  open: false,
  query: '',
  loading: false,
  failed: false,
  items: [],
  activeIndex: 0,
  anchor: null,
};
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

const extensions = createNoteExtensions({ placeholder: '', mentionStore: stubStore });
const schema = getSchema(extensions);

function fakeElement(attributes: Record<string, string>): HTMLElement {
  return { getAttribute: (name: string) => attributes[name] ?? null } as unknown as HTMLElement;
}

test('a list item reads its action item id from data-item-id', () => {
  const rule = schema.nodes.listItem.spec.parseDOM?.find((candidate) => candidate.tag === 'li');
  assert.ok(rule && typeof rule.getAttrs === 'function');
  const attrs = rule.getAttrs(fakeElement({ [ACTION_ITEM_ID_ATTRIBUTE]: '01kcxyz' }) as never) as Record<string, unknown>;
  assert.equal(attrs.itemId, '01kcxyz');
});

test('a list item writes its action item id back, and nothing when it has none', () => {
  const paragraph = schema.nodes.paragraph.create(null, schema.text('TEST DATA File the brief'));
  const withId = schema.nodes.listItem.create({ itemId: '01kcxyz' }, paragraph);
  const withoutId = schema.nodes.listItem.create(null, paragraph);
  const render = schema.nodes.listItem.spec.toDOM;
  assert.ok(render);

  const [tagWith, attrsWith] = render(withId) as [string, Record<string, string>];
  const [, attrsWithout] = render(withoutId) as [string, Record<string, string>];
  assert.equal(tagWith, 'li');
  assert.equal(attrsWith[ACTION_ITEM_ID_ATTRIBUTE], '01kcxyz');
  assert.equal(attrsWithout?.[ACTION_ITEM_ID_ATTRIBUTE], undefined);
});

test('a new list item made by Enter does not take the id', () => {
  const attribute = getAttributesFromExtensions(extensions).find((item) => item.type === 'listItem' && item.name === 'itemId');
  assert.ok(attribute);
  assert.equal(attribute.attribute.keepOnSplit, false);
});

test('only an id of letters, digits, - and _ is kept', () => {
  assert.equal(actionItemId('01kcxyz'), '01kcxyz');
  assert.equal(actionItemId('old-0_a'), 'old-0_a');
  assert.equal(actionItemId('bad id'), null);
  assert.equal(actionItemId('"><script>'), null);
  assert.equal(actionItemId('x'.repeat(65)), null);
  assert.equal(actionItemId(null), null);
});
