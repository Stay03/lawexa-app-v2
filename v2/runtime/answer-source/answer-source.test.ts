import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readCatchUp, readTransport, SSE_TRANSPORT, type CatchUp } from './contract';
import { ReverbAnswerSource, type ChannelPort, type SseLike } from './reverb-source';

/* Answers over Reverb, the app's one answer source (thread 0f1d0f02, card
 * 1092261d). A fake channel and a fake catch-up stand in for the server, which
 * does not exist yet. TEST DATA throughout. */

class FakeChannel implements ChannelPort {
  joined: { channel: string; onJoined: () => void; onRefused: () => void; onEvent: (n: string, p: unknown) => void } | null = null;
  left = 0;
  reconnect: (() => void) | null = null;
  join(channel: string, handlers: { onJoined: () => void; onRefused: () => void; onEvent: (n: string, p: unknown) => void }) {
    this.joined = { channel, ...handlers };
    return { leave: () => { this.left += 1; } };
  }
  onReconnect(callback: () => void) {
    this.reconnect = callback;
    return () => { this.reconnect = null; };
  }
  send(name: string, payload: unknown) {
    this.joined?.onEvent(name, payload);
  }
}

class FakeSse implements SseLike {
  readyState = 0;
  status: number | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() { this.closed = true; }
}

const delta = (seq: number, text = `t${seq}`) => ({ event: 'text_delta', data: { seq, delta: text }, seq });

/** A source with every port faked; `afters` are the catch-up answers, in order. */
function setup(afters: CatchUp[] = []) {
  const channel = new FakeChannel();
  const asked: number[] = [];
  const timers: (() => void)[] = [];
  let sse: FakeSse | null = null;
  let blocked = 0;
  const source = new ReverbAnswerSource('TEST-exec-1', 'private-answer.TEST-exec-1', {
    channel,
    fetchAfter: async (_id, after) => {
      asked.push(after);
      return afters.shift() ?? { events: [], running: true };
    },
    openSse: () => (sse = new FakeSse()),
    onBlocked: () => { blocked += 1; },
    setTimer: (callback) => { timers.push(callback); return timers.length; },
    clearTimer: (handle) => { if (typeof handle === 'number') timers[handle - 1] = () => {}; },
  });
  const seen: string[] = [];
  for (const name of ['text_delta', 'completed', 'heartbeat', 'tool_calling']) {
    source.addEventListener(name, (event) => seen.push(`${name}:${event.lastEventId}:${JSON.parse(event.data).delta ?? ''}`));
  }
  return { source, channel, asked, timers, seen, sse: () => sse, blocked: () => blocked };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the transport: Reverb only when the server names it with a channel; anything else is SSE', () => {
  assert.deepEqual(readTransport({ transport: 'reverb', channel: 'private-answer.TEST' }), { mode: 'reverb', channel: 'private-answer.TEST' });
  assert.equal(readTransport({ transport: 'reverb' }), SSE_TRANSPORT, 'no channel');
  assert.equal(readTransport({ transport: 'sse' }), SSE_TRANSPORT);
  assert.equal(readTransport({}), SSE_TRANSPORT, 'today: no field at all');
  assert.equal(readTransport(null), SSE_TRANSPORT);
});

test('joining asks for everything after 0, then plays live events in order', async () => {
  const s = setup([{ events: [delta(1), delta(2)], running: true }]);
  assert.equal(s.channel.joined?.channel, 'private-answer.TEST-exec-1');
  assert.equal(s.source.readyState, 0, 'connecting until joined');
  s.channel.joined!.onJoined();
  assert.equal(s.source.readyState, 1);
  await settle();
  assert.deepEqual(s.asked, [0]);
  s.channel.send('text_delta', { seq: 3, delta: 't3' });
  assert.deepEqual(s.seen, ['text_delta:1:t1', 'text_delta:2:t2', 'text_delta:3:t3']);
});

test('a number already passed on is dropped (a takeover can send one twice)', async () => {
  const s = setup();
  s.channel.joined!.onJoined();
  await settle();
  s.channel.send('text_delta', { seq: 1, delta: 'a' });
  s.channel.send('text_delta', { seq: 1, delta: 'a' });
  s.channel.send('text_delta', { seq: 2, delta: 'b' });
  assert.deepEqual(s.seen, ['text_delta:1:a', 'text_delta:2:b']);
});

test('a gap holds what came early, asks once for what is missing, and plays it all in order', async () => {
  const s = setup([{ events: [], running: true }, { events: [delta(2), delta(3)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.send('text_delta', { seq: 1, delta: 't1' });
  s.channel.send('text_delta', { seq: 4, delta: 't4' }); // 2 and 3 went missing
  s.channel.send('text_delta', { seq: 5, delta: 't5' });
  assert.deepEqual(s.seen, ['text_delta:1:t1'], 'held until the gap is filled');
  await settle();
  assert.deepEqual(s.asked, [0, 1]);
  assert.deepEqual(s.seen.map((line) => line.split(':')[1]), ['1', '2', '3', '4', '5']);
});

test('live events that arrive during the first catch-up wait their turn, and overlaps play once', async () => {
  const s = setup([{ events: [delta(1), delta(2), delta(3)], running: true }]);
  s.channel.joined!.onJoined(); // catch-up in flight
  s.channel.send('text_delta', { seq: 3, delta: 't3' });
  s.channel.send('text_delta', { seq: 4, delta: 't4' });
  await settle();
  await settle();
  assert.deepEqual(s.seen.map((line) => line.split(':')[1]), ['1', '2', '3', '4']);
});

test('after the connection comes back, it asks for everything after the last number it has', async () => {
  const s = setup([{ events: [delta(1)], running: true }, { events: [delta(2), delta(3)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.reconnect!();
  await settle();
  assert.deepEqual(s.asked, [0, 1]);
  assert.deepEqual(s.seen.map((line) => line.split(':')[1]), ['1', '2', '3']);
});

test('a reconnect during a catch-up asks again once that one is answered', async () => {
  const s = setup([{ events: [delta(1)], running: true }, { events: [delta(2)], running: true }]);
  s.channel.joined!.onJoined(); // catch-up after 0 in flight
  s.channel.reconnect!(); // the connection dropped and came back meanwhile
  await settle();
  await settle();
  assert.deepEqual(s.asked, [0, 1]);
  assert.deepEqual(s.seen.map((line) => line.split(':')[1]), ['1', '2']);
});

test('a keep-alive passes on as heartbeat and never moves the numbers', async () => {
  const s = setup();
  s.channel.joined!.onJoined();
  await settle();
  s.channel.send('still_here', {});
  s.channel.send('text_delta', { seq: 1, delta: 'a' });
  assert.deepEqual(s.seen, ['heartbeat::', 'text_delta:1:a']);
});

test('not joined in time: the answer moves to SSE with its listeners, and the session stays on SSE', async () => {
  const s = setup();
  s.timers[0](); // the 2-second join timer fires
  const sse = s.sse();
  assert.ok(sse, 'SSE opened');
  assert.equal(s.blocked(), 1);
  assert.equal(s.channel.left, 1, 'the channel is left');
  assert.equal(sse!.listeners.get('text_delta')?.length, 1, 'listeners moved across');
  sse!.readyState = 2;
  assert.equal(s.source.readyState, 2, 'the callers read SSE state from now on');
  // A late join or event is ignored once on SSE.
  s.channel.joined!.onJoined();
  s.channel.send('text_delta', { seq: 1, delta: 'late' });
  assert.deepEqual(s.seen, []);
});

test('a refused join moves to SSE at once', () => {
  const s = setup();
  s.channel.joined!.onRefused();
  assert.ok(s.sse());
});

test('closing leaves the channel and passes nothing on afterwards', async () => {
  const s = setup();
  s.channel.joined!.onJoined();
  await settle();
  s.source.close();
  assert.equal(s.source.readyState, 2);
  assert.equal(s.channel.left, 1);
  s.channel.send('text_delta', { seq: 1, delta: 'after close' });
  assert.deepEqual(s.seen, []);
});

test('the catch-up answer is read tolerantly: wrapped or bare, bad rows skipped, running by default', () => {
  assert.deepEqual(readCatchUp({ data: { events: [{ event: 'text_delta', data: { seq: 1 }, seq: 1 }], running: false } }), {
    events: [{ event: 'text_delta', data: { seq: 1 }, seq: 1 }],
    running: false,
  });
  assert.deepEqual(readCatchUp({ events: [{ event: 'completed', data: { seq: 9 } }, { nonsense: true }] }).events, [{ event: 'completed', data: { seq: 9 }, seq: 9 }]);
  assert.equal(readCatchUp(null).running, true);
});
