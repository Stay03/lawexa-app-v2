import { test } from 'node:test';
import assert from 'node:assert/strict';

import { followPendingStatus, followTurnOnce, type FollowTurnPorts } from './follow-turn';

/* The status poll follows a turn the screen did not start (recorded e2e run,
 * 4 December 2026, chat dca230a6): Lawexa's woken turn ran 39 s and the open
 * page polled "pending" about 9 times without attaching. Each poll result
 * re-runs the controller's effect, and React runs the previous run's cleanup
 * first; the harness below does the same. Fake timers; TEST DATA. */

const POLL_MS = 4_000;
const EXECUTION = 'TEST-woken-turn';

/** Let resolved promises run (the fake clock does not). */
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function screenWithSlowTranscript(readMs: number) {
  const gate = { current: false };
  const liveRef = { current: 'TEST-chat' as string | null };
  const streamingNowRef = { current: false };
  const attached: string[] = [];
  let transcriptReads = 0;
  const ports: FollowTurnPorts = {
    readTranscript: () => {
      transcriptReads += 1;
      return new Promise((resolve) => setTimeout(resolve, readMs));
    },
    adoptTranscript: () => {},
    attach: (id) => {
      attached.push(id);
      streamingNowRef.current = true; // attached: the screen streams, and the poll stops
    },
    readStatus: () => {},
    recover: async () => {},
  };
  const follow = (id: string | null, stillWanted: () => boolean, readStatus: boolean) =>
    followTurnOnce(gate, ports, id, stillWanted, readStatus);
  // As React runs the effect for each new status read: the previous run's cleanup, then the body.
  let cleanup: (() => void) | undefined;
  const statusRead = (executionId: string) => {
    if (streamingNowRef.current) return; // the poll is off while the screen streams
    cleanup?.();
    cleanup = followPendingStatus(executionId, follow, { liveRef, streamingNowRef, conversationId: 'TEST-chat' });
  };
  return { statusRead, liveRef, streamingNowRef, attached, reads: () => transcriptReads };
}

test('a turn is followed once and streams when the transcript read is slower than the 4 s poll', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const screen = screenWithSlowTranscript(6_000);
  // Polls at 0, 4, 8, 12 and 16 s, each saying the same turn is pending.
  for (let poll = 0; poll < 5; poll += 1) {
    screen.statusRead(EXECUTION);
    await flush();
    t.mock.timers.tick(POLL_MS);
    await flush();
  }
  assert.deepEqual(screen.attached, [EXECUTION], 'attached once, to the running turn');
  assert.equal(screen.reads(), 1, 'the later reads found the follow running and left it to finish');
});

test('a follow is dropped when the screen leaves the chat during the transcript read', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const screen = screenWithSlowTranscript(6_000);
  screen.statusRead(EXECUTION);
  screen.liveRef.current = 'TEST-another-chat';
  t.mock.timers.tick(6_000);
  await flush();
  assert.deepEqual(screen.attached, []);
});

test('a follow is dropped when the screen starts its own turn during the transcript read', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const screen = screenWithSlowTranscript(6_000);
  screen.statusRead(EXECUTION);
  screen.streamingNowRef.current = true;
  t.mock.timers.tick(6_000);
  await flush();
  assert.deepEqual(screen.attached, []);
});

test('a quick transcript read attaches on the first poll, as before', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const screen = screenWithSlowTranscript(300);
  screen.statusRead(EXECUTION);
  t.mock.timers.tick(300);
  await flush();
  assert.deepEqual(screen.attached, [EXECUTION]);
});
