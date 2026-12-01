import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scheduleHold, skeletonVisible, SKELETON_HOLD_MS } from './skeleton-hold';
import { isRouteSkeletonShown, markRouteSkeleton } from './route-skeleton-state';

const here = dirname(fileURLToPath(import.meta.url));
const repo = (...parts: string[]) => join(here, '..', '..', '..', '..', ...parts);
const read = (...parts: string[]) => readFileSync(repo(...parts), 'utf8');

test('the skeleton waits 200 ms: not at 199 ms, at 200 ms', () => {
  assert.equal(SKELETON_HOLD_MS, 200);
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let done = 0;
    scheduleHold(SKELETON_HOLD_MS, () => done++);
    mock.timers.tick(199);
    assert.equal(done, 0, 'still held at 199 ms');
    mock.timers.tick(1);
    assert.equal(done, 1, 'shown at 200 ms');
  } finally {
    mock.timers.reset();
  }
});

test('a copy that arrives inside the hold means the skeleton never shows', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let done = 0;
    const cancel = scheduleHold(SKELETON_HOLD_MS, () => done++);
    mock.timers.tick(100); // the device copy painted after 100 ms: the wait ends
    cancel();
    mock.timers.tick(1000);
    assert.equal(done, 0);
  } finally {
    mock.timers.reset();
  }
});

test('the skeleton shows only while waiting and once the hold for THIS conversation ran out', () => {
  assert.equal(skeletonVisible(true, 'c1', 'c1'), true);
  assert.equal(skeletonVisible(true, null, 'c1'), false, 'hold still running');
  assert.equal(skeletonVisible(false, 'c1', 'c1'), false, 'content is there');
  assert.equal(skeletonVisible(true, 'c1', 'c2'), false, 'another conversation starts its own hold');
});

test('the route skeleton mark counts mounts, and a release twice does not undercount', () => {
  assert.equal(isRouteSkeletonShown(), false);
  const a = markRouteSkeleton();
  const b = markRouteSkeleton();
  assert.equal(isRouteSkeletonShown(), true);
  a();
  a();
  assert.equal(isRouteSkeletonShown(), true, 'b is still mounted');
  b();
  assert.equal(isRouteSkeletonShown(), false);
});

test('when the route skeleton is up, the screen shows its own at once (no gap between the two)', () => {
  const hold = read('v2', 'features', 'conversations', 'conversation', 'skeleton-hold.ts');
  assert.match(hold, /useState<string \| null>\(\(\) => \(isRouteSkeletonShown\(\) \? scope : null\)\)/);
  // Both chat loading screens (the route's and the v2 segment's) are ChatRouteLoading.
  assert.match(read('app', 'v2', 'c', '[conversationId]', 'loading.tsx'), /<ChatRouteLoading>/);
  const loading = read('v2', 'features', 'conversations', 'conversation', 'ChatRouteLoading.tsx');
  assert.match(loading, /<RouteSkeletonMark \/>/);
});

test('the screen draws nothing while the hold runs, then the skeleton, for transcript and composer alike', () => {
  const controller = read('v2', 'features', 'conversations', 'conversation', 'useConversationController.ts');
  assert.match(controller, /const showHistorySkeleton = useSkeletonHold\(isLoadingHistory, conversationId\);/);
  const screen = read('v2', 'features', 'conversations', 'conversation', 'ConversationScreen.tsx');
  assert.match(screen, /const holdingSkeleton = isLoadingHistory && !showHistorySkeleton;/);
  assert.match(screen, /isLoadingHistory=\{showHistorySkeleton\}/);
  // The composer's skeleton waits only on an unknown owner now: a chat tapped
  // from a list knows its owner from the row and draws its box at once, Send
  // held while the history loads (first-box.test.ts). The box is the shell's
  // dock (message box B); the screen publishes the hold and the ruling.
  assert.match(screen, /publishRouteComposer\(\{[\s\S]*?holdingSkeleton,\s*isOwnerResolved,/);
  const dock = read('v2', 'features', 'conversations', 'conversation', 'ChatDock.tsx');
  assert.match(dock, /content = !surface\.isOwnerResolved \? \(\s*surface\.holdingSkeleton \? null : <ComposerSkeleton \/>/);
});

test('the conversation page stays in the router cache as long as its transcript stays in memory', () => {
  const page = read('app', 'v2', 'c', '[conversationId]', 'page.tsx');
  assert.match(page, /export const unstable_dynamicStaleTime = 1800;/);
  // GC_TIMES.list is 30 minutes: the two windows match.
  assert.match(read('v2', 'runtime', 'query.ts'), /list: 30 \* 60 \* 1000,/);
  // The payload carries no data: the page awaits only its params and its query
  // (no I/O), and passes the id, the URL's `?m=` (a notification's message)
  // and its `?game=` (a Space chat's live quiz).
  assert.match(
    page,
    /const \{ conversationId \} = await params;\s*\n\s*const \{ m, game, side \} = await searchParams;\s*\n\s*return \(\s*<ConversationScreen\s*conversationId=\{conversationId\}\s*jumpTo=\{jumpTarget\(m\)\}\s*initialGameUuid=\{typeof game === 'string' && game !== '' \? game : null\}\s*initialSide=\{sidePanelSsrValue\(side\)\}\s*\/>\s*\);/,
  );
  assert.equal(page.match(/await /g)?.length, 4, 'params twice, searchParams and the metadata fetch, nothing else');
  // No layout of its own that could put data in the payload.
  assert.equal(existsSync(repo('app', 'v2', 'c', 'layout.tsx')), false);
  assert.equal(existsSync(repo('app', 'v2', 'c', '[conversationId]', 'layout.tsx')), false);
});
