import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DictationController, type DictationHandlers, type DictationState } from './dictation-controller';

/* Card 0783301b: leaving the page mid-dictation dropped the words. Now they go
 * to the box's draft, and are there when the person comes back. TEST DATA. */

const read = (...parts: string[]) =>
  readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

/** A controller already in `state`, as a dictation in progress leaves it (no microphone in a test). */
function controllerIn(state: Partial<DictationState>) {
  const controller = new DictationController();
  const kept: string[] = [];
  const handlers: DictationHandlers = { onSend: () => assert.fail('nothing is sent'), onProblem: () => {}, onLeave: (words) => kept.push(words) };
  controller.connect(handlers);
  (controller as unknown as { set: (next: Partial<DictationState>) => void }).set(state);
  return { controller, kept };
}

test('leaving while listening keeps the words heard so far, the ones still being heard too', () => {
  const { controller, kept } = controllerIn({ phase: 'listening', text: 'TEST DATA the tenancy ended', partial: 'in March' });
  controller.dispose();
  assert.deepEqual(kept, ['TEST DATA the tenancy ended in March']);
  assert.equal(controller.getSnapshot().phase, 'idle', 'the dictation is over');
});

test('leaving while paused, or while a spoken send waits for Undo, keeps the words and sends nothing', () => {
  for (const phase of ['paused', 'countdown'] as const) {
    const { controller, kept } = controllerIn({ phase, text: 'TEST DATA draft a notice to quit' });
    controller.dispose();
    assert.deepEqual(kept, ['TEST DATA draft a notice to quit'], phase);
  }
});

test('nothing to keep: no words, still starting, or no dictation at all', () => {
  for (const state of [{ phase: 'listening', text: '  ', partial: '' }, { phase: 'starting' }, { phase: 'idle' }] as const) {
    const { controller, kept } = controllerIn(state);
    controller.dispose();
    assert.deepEqual(kept, [], state.phase);
  }
});

test('the hook hands the words over on a page change and on a reload or a closed tab', () => {
  const hook = read('v2', 'features', 'dictation', 'use-dictation.ts');
  assert.match(hook, /const leave = \(\) => dictation\.dispose\(\);\s*window\.addEventListener\('pagehide', leave\);\s*return \(\) => \{\s*window\.removeEventListener\('pagehide', leave\);\s*leave\(\);/);
});

test('each box with a saved draft keeps the words in it', () => {
  const chat = read('v2', 'features', 'conversations', 'conversation', 'ConversationComposer.tsx');
  assert.match(chat, /onLeave: \(words\) => updateInput\(\(current\) => joinText\(current, words\)\),/);
  const home = read('v2', 'shell', 'designs', 'HomeComposer.tsx');
  assert.match(home, /onLeave: \(words\) => onValueChange\(joinText\(value, words\)\),/);
  const channel = read('v2', 'features', 'channels', 'composer', 'ChannelComposer.tsx');
  assert.match(channel, /onLeave: \(words\) => \{\s*const text = joinText\(value, words\);\s*setValue\(text\);\s*saveChannelDraft\(viewerId, channel\.uuid, \{ text, reply: replyQuote, attachments: draftFiles \}\);/);
  // The channel's own save on unmount is declared before the dictation, so the words are the last write.
  assert.ok(channel.indexOf("window.addEventListener('pagehide', flush);") < channel.indexOf('useDictation({'));
});
