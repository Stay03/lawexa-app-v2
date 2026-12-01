import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { scrollParentOf, type ScrollNode } from './scroll-parent';

/* Lucy's phone check of the home send (1 December 2026, card 4ebbeba6):
 * (1) in 2 of 4 sends the chat showed the question, then an empty page for
 * about 0.25 s, then the question again; (2) offline, the red message covered
 * the suggestion above the box. */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

test('the home send goes to the chat with no marker, and the chat never rewrites its own address', () => {
  const home = read('v2', 'shell', 'designs', 'HomeComposer.tsx');
  assert.match(home, /const target = `\/c\/\$\{result\.conversationId\}`;/);
  assert.doesNotMatch(home, /init=1/);
  const controller = read('v2', 'features', 'conversations', 'conversation', 'useConversationController.ts');
  assert.doesNotMatch(controller, /history\.replaceState\(/, 'a rewrite could land while the move was still landing, and remount the chat');
});

interface Node extends ScrollNode {
  name: string;
  overflow: string;
  parentElement: Node | null;
}
const node = (name: string, overflow: string, scrollHeight: number, clientHeight: number, parentElement: Node | null): Node => ({
  name,
  overflow,
  scrollHeight,
  clientHeight,
  parentElement,
});

test('the error finds the scroll area it sits in: the nearest ancestor that scrolls and has more than it shows', () => {
  const page = node('page', 'visible', 900, 900, null);
  const shell = node('shell', 'auto', 1400, 800, page);
  const dock = node('dock', 'visible', 200, 200, shell);
  const short = node('short', 'auto', 300, 300, dock); // scrollable but nothing to scroll
  const message = node('message', 'visible', 40, 40, short);
  assert.equal(scrollParentOf(message, (n) => n.overflow)?.name, 'shell');
  assert.equal(scrollParentOf(node('alone', 'visible', 1, 1, null), (n) => n.overflow), null);
  assert.equal(scrollParentOf(null, (n: Node) => n.overflow), null);
});

test('when a message appears in the home box, the page scrolls to its end', () => {
  const home = read('v2', 'shell', 'designs', 'HomeComposer.tsx');
  assert.match(home, /const scroller = scrollParentOf\(errorRef\.current\);[\s\S]*?scroller\.scrollTo\(\{ top: scroller\.scrollHeight, behavior: reduced \? 'auto' : 'smooth' \}\);[\s\S]*?\}, \[shownError\]\);/);
  assert.match(home, /<div\s+ref=\{errorRef\}\s+role="alert"/);
});
