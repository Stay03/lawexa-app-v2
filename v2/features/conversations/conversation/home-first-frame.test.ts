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
  assert.match(read('app', 'v2', 'c', '[conversationId]', 'loading.tsx'), /<ConversationFrame>\s*<HandedQuestionOrSkeleton \/>\s*<\/ConversationFrame>/);
  assert.match(read('v2', 'features', 'conversations', 'conversation', 'useConversationController.ts'), /initialHandoff: handoffSeed,/);
});
