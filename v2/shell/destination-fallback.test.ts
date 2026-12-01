import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { conversationIdOf } from '@/v2/features/conversations/warm';

/* Lucy's probe (1 December 2026, ce4eb347): the first home send in a fresh
 * phone browser showed the question (the move frame), the v2 segment loading
 * screen EMPTY for about 0.27 s (the chat route's code was not on the device
 * yet), then the question again (the chat route's own loading screen). */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

test('the v2 segment boundary draws the chat screen when the address is a chat, and stays empty otherwise', () => {
  const segment = read('app', 'v2', 'loading.tsx');
  assert.match(segment, /return <DestinationFallback label="Loading page" \/>;/);
  const fallback = read('v2', 'shell', 'destination-fallback.tsx');
  assert.match(fallback, /const conversationId = conversationIdOf\(usePathname\(\) \?\? ''\);/);
  assert.match(fallback, /<ChatRouteLoading>\s*<HandedQuestionOrSkeleton conversationId=\{conversationId\} \/>\s*<\/ChatRouteLoading>/);
  assert.match(fallback, /return <SegmentFallback label=\{label\} \/>;/);
});

test('which addresses are a chat', () => {
  assert.equal(conversationIdOf('/c/7a6124e1-5e86-41ed-8973-947407d91c41'), '7a6124e1-5e86-41ed-8973-947407d91c41');
  assert.equal(conversationIdOf('/cases/test-ade-v-bola'), null);
  assert.equal(conversationIdOf('/'), null);
  assert.equal(conversationIdOf('/study'), null);
});

test("the chat route's loading screen and the segment's chat screen are the same component", () => {
  const route = read('app', 'v2', 'c', '[conversationId]', 'loading.tsx');
  assert.match(route, /<ChatRouteLoading>\s*\{\/\*[^*]*\*\/\}\s*<RouteHandedQuestion \/>\s*<\/ChatRouteLoading>/);
});
