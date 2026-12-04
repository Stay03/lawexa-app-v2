import { test } from 'node:test';
import assert from 'node:assert/strict';

import { QueryClient } from '@tanstack/react-query';

import type { BackgroundJobStatus, BackgroundJobWake } from '@/types/background-jobs';
import { landAgentChainChanged, onAgentChainChanged } from './agents/chain-events';
import { awaitsBackgroundJob } from './background-jobs/model';
import { followPendingStatus, followTurnOnce, readStatusOnTurnSign, type FollowTurnPorts } from './follow-turn';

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
  const screen = { liveRef, streamingNowRef, conversationId: 'TEST-chat' };
  return { statusRead, screen, liveRef, streamingNowRef, attached, reads: () => transcriptReads };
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

/* The turn Lawexa starts when a helper replies (recorded e2e run, 4 Dec 2026,
 * chat 59971a52). The server marks the job's wake "woken" in the same step
 * that starts that turn; the status poll runs only while a wake is pending, so
 * it stopped exactly then and the page never attached. Now the end of the
 * wait, and the server's `agent_chain.changed` push, each read the status once.
 * Real pieces: the jobs model, the chain events, the follow. TEST DATA. */

type Job = { status: BackgroundJobStatus; wake: BackgroundJobWake };

/** The server's status: pending with the woken turn while it runs. */
function serverWithWokenTurn() {
  let running = false;
  let reads = 0;
  return {
    start: () => {
      running = true;
    },
    statusReads: () => reads,
    status: async () => {
      reads += 1;
      return running ? { status: 'pending' as const, execution_id: EXECUTION } : { status: 'completed' as const, execution_id: null };
    },
  };
}

test('the wake turns "woken" with the woken turn already running: the page reads the status once, attaches and streams', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = screenWithSlowTranscript(300);
  const server = serverWithWokenTurn();
  // The controller's status read: what it returns reaches the status effect.
  const readStatus = () => {
    void server.status().then((status) => {
      if (status.status === 'pending') page.statusRead(status.execution_id);
    });
  };
  // The controller's jobs edge: waiting ended, and the screen is idle.
  let wasAwaiting = false;
  const jobsRead = (jobs: Job[]) => {
    const awaiting = awaitsBackgroundJob(jobs);
    const ended = wasAwaiting && !awaiting;
    wasAwaiting = awaiting;
    if (ended && !page.streamingNowRef.current) readStatusOnTurnSign(page.screen, readStatus);
  };
  jobsRead([{ status: 'running', wake: null }]); // the helper works
  jobsRead([{ status: 'succeeded', wake: 'pending' }]); // it replied; Lawexa has not been woken yet
  assert.equal(server.statusReads(), 0, 'still waiting: the regular poll reads the status, not this');
  server.start(); // the woken turn starts and, in the same step, the wake turns "woken"
  jobsRead([{ status: 'succeeded', wake: 'woken' }]);
  await flush();
  t.mock.timers.tick(300);
  await flush();
  assert.equal(server.statusReads(), 1, 'one status read on the edge');
  assert.deepEqual(page.attached, [EXECUTION], 'the woken turn is attached and streams');
});

test('the server’s agent_chain.changed push for the open chat reads the status once and attaches; another chat’s is ignored', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = screenWithSlowTranscript(300);
  const server = serverWithWokenTurn();
  server.start();
  const readStatus = () => {
    void server.status().then((status) => {
      if (status.status === 'pending') page.statusRead(status.execution_id);
    });
  };
  // As the controller subscribes.
  const stop = onAgentChainChanged((event) => {
    if (event.conversation_id !== page.screen.conversationId) return;
    readStatusOnTurnSign(page.screen, readStatus);
  });
  try {
    const queryClient = new QueryClient();
    landAgentChainChanged(queryClient, { conversation_id: 'TEST-another-chat' });
    await flush();
    assert.equal(server.statusReads(), 0, 'another chat');
    landAgentChainChanged(queryClient, { conversation_id: 'TEST-chat' });
    await flush();
    t.mock.timers.tick(300);
    await flush();
    assert.equal(server.statusReads(), 1);
    assert.deepEqual(page.attached, [EXECUTION]);
  } finally {
    stop();
  }
});

test('no status read on a sign while the screen streams, or after it left the chat', () => {
  const page = screenWithSlowTranscript(300);
  let reads = 0;
  page.streamingNowRef.current = true;
  readStatusOnTurnSign(page.screen, () => { reads += 1; });
  page.streamingNowRef.current = false;
  page.liveRef.current = null;
  readStatusOnTurnSign(page.screen, () => { reads += 1; });
  assert.equal(reads, 0);
});
