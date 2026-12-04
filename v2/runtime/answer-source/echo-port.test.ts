import { test } from 'node:test';
import assert from 'node:assert/strict';

import { echoChannelPort, type EchoLike } from './echo-port';
import { ReverbAnswerSource } from './reverb-source';

/* The answer source's way into Echo (thread 0f1d0f02). The recorded e2e run
 * (3 Dec 2026) found that a second join of an already-joined answer channel
 * never heard "joined", so it fell back to SSE, and that one source leaving
 * unsubscribed the channel another still read. A fake Echo that behaves as
 * laravel-echo 2.4.0 does: one cached channel object per name, and
 * `subscribed` waits for the NEXT "subscription succeeded". TEST DATA. */

class FakeChannel {
  subscribedCallbacks: (() => void)[] = [];
  listeners = new Map<string, ((payload: unknown) => void)[]>();
  subscribed(callback: () => void) {
    this.subscribedCallbacks.push(callback);
    return this;
  }
  error() {
    return this;
  }
  listen(event: string, callback: (payload: unknown) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), callback]);
    return this;
  }
  stopListening(event: string, callback?: (payload: unknown) => void) {
    this.listeners.set(event, callback ? (this.listeners.get(event) ?? []).filter((c) => c !== callback) : []);
    return this;
  }
  /** The server's "subscription succeeded", once. */
  succeed() {
    for (const callback of this.subscribedCallbacks) callback();
  }
  send(event: string, payload: unknown) {
    for (const callback of this.listeners.get(event) ?? []) callback(payload);
  }
}

function fakeEcho() {
  const channels = new Map<string, FakeChannel>();
  const pusherSubscribed = new Set<string>();
  const left: string[] = [];
  const echo: EchoLike = {
    private(name) {
      let channel = channels.get(name);
      if (!channel) channels.set(name, (channel = new FakeChannel()));
      return channel;
    },
    leave(name) {
      left.push(name);
      channels.delete(name);
      pusherSubscribed.delete(`private-${name}`);
    },
    connector: { pusher: { channel: (name: string) => (pusherSubscribed.has(name) ? { subscribed: true } : undefined) } },
  };
  /** The channel's subscription succeeds on the server: Echo's callbacks run and pusher-js marks it joined. */
  const succeed = (name: string) => {
    pusherSubscribed.add(`private-${name}`);
    channels.get(name)?.succeed();
  };
  return { echo, channels, succeed, left };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const handlers = (log: string[], tag: string) => ({
  onJoined: () => log.push(`${tag}:joined`),
  onRefused: () => log.push(`${tag}:refused`),
  onEvent: (name: string) => log.push(`${tag}:${name}`),
});

test('(a) a second join of a channel already joined is told it joined, at once', async () => {
  const { echo, succeed } = fakeEcho();
  const port = echoChannelPort(echo)!;
  const log: string[] = [];
  port.join('answers.TEST-1', handlers(log, 'first'));
  succeed('answers.TEST-1');
  assert.deepEqual(log, ['first:joined']);
  port.join('private-answers.TEST-1', handlers(log, 'second'));
  await settle();
  assert.deepEqual(log, ['first:joined', 'second:joined'], 'the event will not come again, so the port says it');
});

test('(b) two sources on one channel: the first leaving keeps the second hearing frames', async () => {
  const { echo, channels, succeed, left } = fakeEcho();
  const port = echoChannelPort(echo)!;
  const log: string[] = [];
  const first = port.join('answers.TEST-2', handlers(log, 'first'));
  succeed('answers.TEST-2');
  port.join('answers.TEST-2', handlers(log, 'second'));
  await settle();
  first.leave();
  assert.deepEqual(left, [], 'the channel stays: the second source still reads it');
  channels.get('answers.TEST-2')!.send('.answer.frame', { v: 1 });
  assert.deepEqual(log.filter((line) => line.endsWith('answer.frame')), ['second:answer.frame'], 'only the source still there hears it');
});

test('(c) the last source leaving unsubscribes the channel', async () => {
  const { echo, succeed, left } = fakeEcho();
  const port = echoChannelPort(echo)!;
  const log: string[] = [];
  const first = port.join('answers.TEST-3', handlers(log, 'first'));
  succeed('answers.TEST-3');
  const second = port.join('answers.TEST-3', handlers(log, 'second'));
  await settle();
  first.leave();
  second.leave();
  second.leave();
  assert.deepEqual(left, ['answers.TEST-3'], 'left once, by the last');
});

test('(d) a join that never succeeds still moves the answer to SSE after 2 s, without blocking the tab', () => {
  const { echo } = fakeEcho();
  const port = echoChannelPort(echo)!;
  const timers: { callback: () => void; ms: number }[] = [];
  let sse = 0;
  let blocked = 0;
  const source = new ReverbAnswerSource('TEST-4', 'answers.TEST-4', {
    channel: port,
    fetchAfter: async () => ({ events: [], running: true }),
    openSse: () => {
      sse += 1;
      return { readyState: 0, onerror: null, addEventListener() {}, close() {} };
    },
    onBlocked: () => { blocked += 1; },
    setTimer: (callback, ms) => timers.push({ callback, ms }),
    clearTimer: () => {},
  });
  timers.find((timer) => timer.ms === 2_000)!.callback();
  assert.equal(sse, 1, 'SSE carries the answer');
  assert.equal(blocked, 0, 'a slow join does not keep the tab on SSE');
  source.close();
});

test('(h) a connected connection dropping is reported; reconnecting is reported separately', () => {
  const { echo } = fakeEcho();
  const bound: ((states: { previous: string; current: string }) => void)[] = [];
  (echo as { connector: unknown }).connector = {
    pusher: {
      connection: {
        bind: (_event: string, callback: (states: { previous: string; current: string }) => void) => bound.push(callback),
        unbind: () => {},
      },
    },
  };
  const port = echoChannelPort(echo)!;
  let drops = 0;
  let backs = 0;
  port.onDropped!(() => { drops += 1; });
  port.onReconnect(() => { backs += 1; });
  const change = (previous: string, current: string) => bound.forEach((callback) => callback({ previous, current }));
  change('connecting', 'connected');
  assert.equal(drops, 0, 'connecting the first time is not a drop');
  change('connected', 'unavailable');
  change('unavailable', 'connecting');
  assert.equal(drops, 1, 'one drop');
  change('connecting', 'connected');
  assert.equal(backs, 1, 'and one return');
});

test('(i) every answer of the tab gets the same port, so the first to leave keeps the channel for the others', async () => {
  const { echo, channels, succeed, left } = fakeEcho();
  const log: string[] = [];
  // As openAnswerSource does: each source asks for the port when it opens.
  const first = echoChannelPort(echo)!.join('answers.TEST-5', handlers(log, 'first'));
  succeed('answers.TEST-5');
  echoChannelPort(echo)!.join('answers.TEST-5', handlers(log, 'second'));
  await settle();
  first.leave();
  assert.deepEqual(left, [], 'the second source still reads the channel');
  channels.get('answers.TEST-5')!.send('.answer.frame', { v: 1 });
  assert.deepEqual(log.filter((line) => line.endsWith('answer.frame')), ['second:answer.frame']);
});

test('(j) the connection reads as down only once pusher-js has given up for now', () => {
  for (const [state, down] of [['unavailable', true], ['failed', true], ['connecting', false], ['connected', false], ['initialized', false]] as const) {
    const { echo } = fakeEcho();
    (echo as { connector: unknown }).connector = { pusher: { connection: { state, bind() {}, unbind() {} } } };
    assert.equal(echoChannelPort(echo)!.connectionDown!(), down, state);
  }
});

