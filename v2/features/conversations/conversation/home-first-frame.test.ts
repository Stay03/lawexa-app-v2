import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { handedQuestion, peekConvInit, readConvInit } from './conv-init';

/* A first message from the homepage shows from the move's first frame (Lucy's
 * check, 28 November 2026): the home box keeps its words until the page
 * changes, the chat's loading screen draws the question instead of grey bars,
 * and the engine is born holding it. TEST DATA throughout. */

function withSessionStorage(run: (store: Map<string, string>) => void) {
  const store = new Map<string, string>();
  const had = 'window' in globalThis;
  if (!had) {
    Object.defineProperty(globalThis, 'window', {
      value: {
        sessionStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => void store.set(k, v),
          removeItem: (k: string) => void store.delete(k),
        },
      },
      configurable: true,
    });
  }
  try {
    run(store);
  } finally {
    if (!had) Reflect.deleteProperty(globalThis, 'window');
  }
}

test('the loading screen and the engine peek at the handoff; the chat page consumes it once', () => {
  withSessionStorage((store) => {
    store.set('conv_init_c1', JSON.stringify({ msg: 'TEST DATA question', exec: 'exec-1', uid: 5, voice: 'voice-1' }));
    assert.equal(handedQuestion('c1'), 'TEST DATA question');
    const peeked = peekConvInit('c1');
    assert.equal(peeked.userMessageId, 5);
    assert.equal(peeked.voiceKey, 'voice-1');
    assert.ok(store.has('conv_init_c1'), 'a peek leaves it for the chat page');
    const read = readConvInit('c1');
    assert.equal(read.message, 'TEST DATA question');
    assert.equal(store.has('conv_init_c1'), false, 'the chat page consumes it, so a reload never replays it');
    assert.equal(handedQuestion('c1'), null);
  });
});

test('no question shows without the execution it belongs to, or with a broken handoff', () => {
  withSessionStorage((store) => {
    store.set('conv_init_c2', JSON.stringify({ msg: 'TEST DATA' }));
    assert.equal(handedQuestion('c2'), null);
    store.set('conv_init_c3', '{not json');
    assert.equal(handedQuestion('c3'), null);
    assert.equal(handedQuestion('missing'), null);
  });
});

test('the pieces are wired: the home box keeps its words, the loading screen draws the question, the engine is seeded', () => {
  const root = process.cwd();
  const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');
  const home = read('v2', 'shell', 'designs', 'HomeComposer.tsx');
  assert.match(home, /onSent\?\.\(\);/);
  assert.doesNotMatch(home, /\/\/ attachment chips\. We are navigating away[\s\S]*onValueChange\(''\);/);
  assert.match(read('v2', 'shell', 'designs', 'HomeFrame.tsx'), /onSent=\{clearSaved\}/);
  // The frame lives in ChatRouteLoading, shared with the v2 segment boundary (destination-fallback.tsx).
  assert.match(read('app', 'v2', 'c', '[conversationId]', 'loading.tsx'), /<ChatRouteLoading>[\s\S]*?<RouteHandedQuestion \/>\s*<\/ChatRouteLoading>/);
  assert.match(read('v2', 'features', 'conversations', 'conversation', 'ChatRouteLoading.tsx'), /<ConversationFrame>\{children\}<\/ConversationFrame>/);
  assert.match(read('v2', 'features', 'conversations', 'conversation', 'useConversationController.ts'), /initialHandoff: handoffSeed,/);
});

test('the home send moves first, with no read-ahead, and the move’s frame draws the question', () => {
  const root = process.cwd();
  const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');
  const home = read('v2', 'shell', 'designs', 'HomeComposer.tsx');
  assert.match(home, /moveFirstTo\(target, 'conversation', \{ readAhead: false \}\);/);
  assert.doesNotMatch(home, /router\.push\(target\);/);
  const move = read('v2', 'shell', 'move-first.tsx');
  assert.match(move, /if \(options\?\.readAhead !== false\) readAhead\(href, kind, header\?\.confidential\);/);
  assert.match(move, /<HandedQuestionOrSkeleton conversationId=\{conversationId\} \/>/);
});

test('the handed bubble is the chat’s own question bubble, and cuts a long question where the chat does', async () => {
  const handed = readFileSync(join(process.cwd(), 'v2', 'features', 'conversations', 'conversation', 'HandedQuestion.tsx'), 'utf8');
  const HANDED_BUBBLE = /export const HANDED_BUBBLE = '([^']*)';/.exec(handed)?.[1];
  const row = readFileSync(join(process.cwd(), 'v2', 'features', 'conversations', 'conversation', 'rows', 'UserMessageRow.tsx'), 'utf8');
  assert.match(row, /plain: cn\('bg-muted', COLOUR_EASE\)/);
  assert.ok(row.includes("'text-foreground rounded-3xl px-5 py-2.5 whitespace-pre-wrap break-words'"));
  assert.equal(HANDED_BUBBLE, 'bg-muted text-foreground rounded-3xl px-5 py-2.5 whitespace-pre-wrap break-words');
  assert.match(row, /const USER_MESSAGE_TRUNCATE_LENGTH = 1000;/);
});
