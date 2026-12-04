import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readBeat, readCatchUp, readFrame, readTransport, SSE_TRANSPORT, type AnswerEvent, type CatchUp } from './contract';
import { ReverbAnswerSource, type ChannelPort, type SseLike } from './reverb-source';

/* Answers over Reverb, the app's one answer source (thread 0f1d0f02, card
 * 1092261d), against the contract Backend confirmed on 1 December. A fake
 * channel and a fake catch-up stand in for the server. TEST DATA throughout. */

type Handlers = { onJoined: () => void; onRefused: () => void; onEvent: (n: string, p: unknown) => void };

class FakeChannel implements ChannelPort {
  joined: ({ channel: string } & Handlers) | null = null;
  left = 0;
  reconnect: (() => void) | null = null;
  join(channel: string, handlers: Handlers) {
    this.joined = { channel, ...handlers };
    return { leave: () => { this.left += 1; } };
  }
  onReconnect(callback: () => void) {
    this.reconnect = callback;
    return () => { this.reconnect = null; };
  }
  /** pusher-js has given up connecting for now (unavailable or failed). */
  down = false;
  connectionDown() {
    return this.down;
  }
  dropped: (() => void) | null = null;
  onDropped(callback: () => void) {
    this.dropped = callback;
    return () => { this.dropped = null; };
  }
  frame(...events: AnswerEvent[]) {
    this.joined?.onEvent('answer.frame', { v: 1, x: 'TEST-exec-1', events });
  }
  beat(seq: number) {
    this.joined?.onEvent('answer.beat', { v: 1, x: 'TEST-exec-1', seq, id: `${seq}-0` });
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

/** An answer event as the server numbers it: stream id "{seq}-0". */
const ev = (seq: number, type = 'text_delta', extra: Partial<AnswerEvent> = {}): AnswerEvent => ({
  id: `${seq}-0`,
  seq,
  type,
  data: { delta: `t${seq}` },
  ...extra,
});

function setup(afters: CatchUp[] = [], options: { down?: boolean } = {}) {
  const channel = new FakeChannel();
  channel.down = options.down ?? false;
  const asked: string[] = [];
  const timers: { callback: () => void; ms: number; live: boolean }[] = [];
  let sse: FakeSse | null = null;
  let blocked = 0;
  let sseAfter: string | null = null;
  const source = new ReverbAnswerSource('TEST-exec-1', 'answers.TEST-exec-1', {
    channel,
    fetchAfter: async (_id, after) => {
      asked.push(after);
      return afters.shift() ?? { events: [], running: true };
    },
    openSse: (afterId?: string) => { sse = new FakeSse(); sseAfter = afterId ?? null; return sse; },
    onBlocked: () => { blocked += 1; },
    setTimer: (callback, ms) => { timers.push({ callback, ms, live: true }); return timers.length - 1; },
    clearTimer: (handle) => { if (typeof handle === 'number' && timers[handle]) timers[handle].live = false; },
  });
  const seen: string[] = [];
  for (const name of ['text_delta', 'completed', 'heartbeat', 'tool_complete', 'error', 'cancelled', 'timeout']) {
    source.addEventListener(name, (event) => {
      const data = JSON.parse(event.data) as { delta?: string; content?: string };
      seen.push(`${name}:${event.lastEventId}:${data.delta ?? data.content ?? ''}`);
    });
  }
  // "end" is counted apart: the turn closes on it (the chat engine's `end` handler).
  let ends = 0;
  source.addEventListener('end', () => { ends += 1; });
  /** Fire the live timer of this length (the 2 s join or the 12 s silence). */
  const fire = (ms: number) => {
    const timer = [...timers].reverse().find((t) => t.live && t.ms === ms);
    assert.ok(timer, `a live ${ms} ms timer`);
    timer.live = false;
    timer.callback();
  };
  /** Whether a live timer of this length is waiting (the 1.5 s re-ask after a turn's last event). */
  const pending = (ms: number) => timers.some((t) => t.live && t.ms === ms);
  return { source, channel, asked, seen, fire, pending, sse: () => sse, blocked: () => blocked, ends: () => ends, sseAfter: () => sseAfter };
}

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const seqs = (seen: string[]) => seen.filter((line) => !line.startsWith('heartbeat')).map((line) => line.split(':')[1]);

test('the transport: Reverb only when the server names it with a channel; anything else is SSE', () => {
  assert.deepEqual(readTransport({ transport: 'reverb', channel: 'answers.TEST' }), { mode: 'reverb', channel: 'answers.TEST' });
  assert.equal(readTransport({ transport: 'reverb' }), SSE_TRANSPORT, 'no channel');
  assert.equal(readTransport({ transport: 'sse' }), SSE_TRANSPORT);
  assert.equal(readTransport({}), SSE_TRANSPORT, 'today: no field at all');
  assert.equal(readTransport(null), SSE_TRANSPORT);
});

test('joining asks for everything after 0, then plays each frame’s events in order, as SSE delivers them', async () => {
  const s = setup([{ events: [ev(1), ev(2)], running: true }]);
  assert.equal(s.channel.joined?.channel, 'answers.TEST-exec-1');
  assert.equal(s.source.readyState, 0, 'connecting until joined');
  s.channel.joined!.onJoined();
  assert.equal(s.source.readyState, 1);
  await settle();
  assert.deepEqual(s.asked, ['0']);
  s.channel.frame(ev(3), ev(4));
  assert.deepEqual(s.seen, ['text_delta:1-0:t1', 'text_delta:2-0:t2', 'text_delta:3-0:t3', 'text_delta:4-0:t4']);
});

test('an event already passed on is dropped (a crash between relay and save sends one twice)', async () => {
  const s = setup();
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(1));
  s.channel.frame(ev(1), ev(2));
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0']);
});

test('a gap holds what came early, asks after the last id held, and plays it all in order', async () => {
  const s = setup([{ events: [], running: true }, { events: [ev(2), ev(3)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(1));
  s.channel.frame(ev(4), ev(5)); // 2 and 3 went missing
  assert.deepEqual(seqs(s.seen), ['1-0'], 'held until the gap is filled');
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0', '3-0', '4-0', '5-0']);
});

test('catch-up merges text, so its numbers skip: what it returns is taken as it comes', async () => {
  // Deltas 1 to 6 come back as one merged event carrying seq 6.
  const s = setup([{ events: [{ id: '6-0', seq: 6, type: 'text_delta', data: { delta: 'one to six' } }], running: true }]);
  s.channel.joined!.onJoined();
  s.channel.frame(ev(6), ev(7)); // live, while the first catch-up is out
  await settle();
  assert.deepEqual(s.seen, ['text_delta:6-0:one to six', 'text_delta:7-0:t7']);
});

test('a ref stops the line; the catch-up after the previous id brings it in full', async () => {
  const s = setup([
    { events: [], running: true },
    { events: [ev(2, 'completed', { data: { content: 'TEST the whole answer' } })], running: false },
  ]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(1), { id: '2-0', seq: 2, type: 'completed', ref: 'size' });
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.deepEqual(s.seen, ['text_delta:1-0:t1', 'completed:2-0:TEST the whole answer']);
});

test('after the connection comes back, it asks for everything after the last id held', async () => {
  const s = setup([{ events: [ev(1)], running: true }, { events: [ev(2), ev(3)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.reconnect!();
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0', '3-0']);
});

test('a reconnect during a catch-up asks again once that one is answered', async () => {
  const s = setup([{ events: [ev(1)], running: true }, { events: [ev(2)], running: true }]);
  s.channel.joined!.onJoined();
  s.channel.reconnect!();
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0']);
});

test('a beat is alive, not progress; a beat ahead of what is held is a gap', async () => {
  const s = setup([{ events: [ev(1)], running: true }, { events: [ev(2)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.beat(1); // nothing missed
  assert.deepEqual(s.asked, ['0']);
  assert.ok(s.seen.includes('heartbeat::'), 'passed on as heartbeat');
  s.channel.beat(2); // the server is at 2, this reader at 1
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0']);
});

test('12 s with no frame and no beat runs catch-up (and keeps waiting, not SSE)', async () => {
  const s = setup([{ events: [ev(1)], running: true }, { events: [ev(2)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.fire(12_000);
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0']);
  assert.equal(s.sse(), null, 'silence is not a reason to leave Reverb');
});

test('not joined in time: this answer moves to SSE with its listeners; the tab is not blocked (a slow join is not a refusal)', () => {
  const s = setup();
  s.fire(2_000);
  const sse = s.sse();
  assert.ok(sse, 'SSE opened');
  // Techlead's review, 3 Dec 2026: a slow first auth must not put the whole session on SSE.
  assert.equal(s.blocked(), 0);
  assert.equal(s.channel.left, 1, 'the channel is left');
  assert.equal(sse!.listeners.get('text_delta')?.length, 1, 'listeners moved across');
  sse!.readyState = 2;
  assert.equal(s.source.readyState, 2, 'the callers read SSE state from now on');
  s.channel.joined!.onJoined();
  s.channel.frame(ev(1));
  assert.deepEqual(s.seen, [], 'nothing from Reverb once on SSE');
});

test('a refused join (403) moves to SSE at once', () => {
  const s = setup();
  s.channel.joined!.onRefused();
  assert.ok(s.sse());
  assert.equal(s.blocked(), 1, 'a refusal keeps the tab on SSE');
});

test('closing leaves the channel and passes nothing on afterwards', async () => {
  const s = setup();
  s.channel.joined!.onJoined();
  await settle();
  s.source.close();
  assert.equal(s.source.readyState, 2);
  assert.equal(s.channel.left, 1);
  s.channel.frame(ev(1));
  assert.deepEqual(s.seen, []);
});

test('the wire shapes are read tolerantly', () => {
  assert.deepEqual(readFrame({ v: 1, x: 'TEST', events: [ev(1), { seq: 'x' }, { id: '3-0', seq: 3, type: 'completed', ref: 'size' }] }), [
    ev(1),
    { id: '3-0', seq: 3, type: 'completed', ref: 'size' },
  ]);
  assert.deepEqual(readBeat({ v: 1, x: 'TEST', seq: 7, id: '7-0' }), { seq: 7, id: '7-0' });
  assert.equal(readBeat({}), null);
  const caught = readCatchUp({ execution_id: 'TEST', state: 'ended', events: [ev(1)], cursor: { id: '1-0', seq: 1 } });
  assert.equal(caught.running, false);
  assert.deepEqual(caught.events, [ev(1)]);
  assert.equal(readCatchUp(null).running, true);
});

test('each start or status response notes how its answer comes; an answer nothing named is SSE', async () => {
  const { noteTransport, transportFor, forgetTransports } = await import('./transports');
  forgetTransports();
  assert.equal(transportFor('TEST-exec-9'), SSE_TRANSPORT, 'never named');
  noteTransport({ execution_id: 'TEST-exec-9', transport: 'reverb', channel: 'answers.TEST-exec-9' });
  assert.deepEqual(transportFor('TEST-exec-9'), { mode: 'reverb', channel: 'answers.TEST-exec-9' });
  noteTransport({ execution_id: 'TEST-exec-9' }); // a later read without the field
  assert.equal(transportFor('TEST-exec-9'), SSE_TRANSPORT);
  noteTransport({ execution_id: null, transport: 'reverb', channel: 'x' });
  noteTransport(null);
  for (let i = 0; i < 60; i += 1) noteTransport({ execution_id: `TEST-many-${i}`, transport: 'reverb', channel: `answers.${i}` });
  assert.equal(transportFor('TEST-many-0'), SSE_TRANSPORT, 'only the recent answers are kept');
  assert.equal(transportFor('TEST-many-59').mode, 'reverb');
});

test('the chat and the helper panels open their answers through the one source, and every start and status read notes the transport', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
  const engine = read('v2', 'runtime', 'chat-engine', 'engine.ts');
  assert.match(engine, /const es = openAnswerSource\(\{ executionId: execId, getToken \}\);/);
  assert.doesNotMatch(engine, /new AuthedEventSource\(/);
  const starts = engine.match(/await chatApi\.(start|getStatus)\(/g)?.length ?? 0;
  const notes = engine.match(/noteTransport\((response|statusResponse)\.data, convId\);/g)?.length ?? 0;
  assert.equal(notes, starts, 'every start and status read in the engine notes the transport');
  const panel = read('v2', 'features', 'conversations', 'conversation', 'agents', 'use-agent-stream.ts');
  assert.match(panel, /openAnswerSource\(\{ executionId, getToken: /);
  assert.match(read('v2', 'features', 'conversations', 'start-conversation.ts'), /noteTransport\(answer\.data\);/);
  assert.match(read('v2', 'features', 'conversations', 'queries.ts'), /noteTransport\(status\.data, conversationId\);/);
});

test('a helper comes as its parent conversation’s answer does, on answers.{its own execution id}', async () => {
  const { noteTransport, helperTransport, forgetTransports } = await import('./transports');
  forgetTransports();
  // The parent conversation's answer was SSE: so are its helpers.
  noteTransport({ execution_id: 'TEST-root-1' }, 'TEST-chat');
  assert.equal(helperTransport('TEST-helper-1', 'TEST-agent-conv', 'TEST-chat'), SSE_TRANSPORT);
  // Its answer came over Reverb: so do its helpers, and their own helpers.
  noteTransport({ execution_id: 'TEST-root-2', transport: 'reverb', channel: 'answers.TEST-root-2' }, 'TEST-chat');
  assert.deepEqual(helperTransport('TEST-helper-2', 'TEST-agent-conv', 'TEST-chat'), { mode: 'reverb', channel: 'answers.TEST-helper-2' });
  assert.deepEqual(helperTransport('TEST-helper-3', 'TEST-sub-agent-conv', 'TEST-agent-conv'), { mode: 'reverb', channel: 'answers.TEST-helper-3' });
  // A conversation nothing was noted for: SSE.
  assert.equal(helperTransport('TEST-helper-4', 'TEST-x', 'TEST-unknown'), SSE_TRANSPORT);
});

test('an expired stream’s terminal comes from the database with no id or seq, and still ends the answer', async () => {
  const caught = readCatchUp({ execution_id: 'TEST', state: 'ended', events: [{ id: null, seq: null, type: 'completed', data: { content: 'TEST saved answer' } }], cursor: { id: null, seq: null } });
  assert.equal(caught.events.length, 1);
  assert.equal(caught.events[0].type, 'completed');
  const s = setup([{ events: [ev(1)], running: true }, caught]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.reconnect!();
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0'], 'the id held stays the last real one');
  assert.ok(s.seen.includes('completed::TEST saved answer'));
});

/* The turn ends (the recorded e2e run, 3 Dec 2026): over Reverb no "end"
 * comes on the channel, unlike SSE, so the turn stayed on "Working" after its
 * answer. The source now sends "end" once the catch-up says the stream ended. */

test('(a) the catch-up says ended: what is left is passed on, then one "end", and the channel is left', async () => {
  const s = setup([{ events: [ev(1), ev(2, 'completed', { data: { content: 'TEST answer' } })], running: false }]);
  s.channel.joined!.onJoined();
  await settle();
  assert.deepEqual(s.seen, ['text_delta:1-0:t1', 'completed:2-0:TEST answer']);
  assert.equal(s.ends(), 1);
  assert.equal(s.channel.left, 1, 'nothing more to hear');
});

test('(b) a turn\'s last event over the socket: one catch-up confirms, then one "end"', async () => {
  const s = setup([
    { events: [], running: true },
    { events: [], running: false },
  ]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(1), ev(2, 'completed', { data: { content: 'TEST answer' } }));
  await settle();
  assert.deepEqual(s.asked, ['0', '2-0'], 'asked once after the last event');
  assert.equal(s.ends(), 1);
});

test('(b2) the server has not marked the stream ended yet: asked again after 1.5 s, then "end"', async () => {
  const s = setup([
    { events: [], running: true },
    { events: [], running: true },
    { events: [], running: false },
  ]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(1, 'completed', { data: { content: 'TEST answer' } }));
  await settle();
  assert.equal(s.ends(), 0, 'still running on the server');
  assert.ok(s.pending(1_500));
  s.fire(1_500);
  await settle();
  assert.equal(s.ends(), 1);
});

test('(c) the socket\'s last event and a catch-up that says ended, racing, still give one "end"', async () => {
  const s = setup([
    { events: [ev(1), ev(2, 'completed', { data: { content: 'TEST answer' } })], running: false },
    { events: [], running: false },
  ]);
  s.channel.joined!.onJoined();
  // The same last event arrives live while the join's catch-up is out.
  s.channel.frame(ev(1), ev(2, 'completed', { data: { content: 'TEST answer' } }));
  await settle();
  s.channel.reconnect?.();
  await settle();
  assert.equal(s.seen.filter((line) => line.startsWith('completed')).length, 1, 'the last event once');
  assert.equal(s.ends(), 1, 'one "end"');
});

test('(d) error, cancelled and timeout end the turn as completed does', async () => {
  for (const type of ['error', 'cancelled', 'timeout']) {
    const s = setup([
      { events: [], running: true },
      { events: [], running: false },
    ]);
    s.channel.joined!.onJoined();
    await settle();
    s.channel.frame(ev(1, type, { data: { message: `TEST ${type}` } }));
    await settle();
    assert.equal(s.seen.filter((line) => line.startsWith(`${type}:`)).length, 1, type);
    assert.equal(s.ends(), 1, `${type} ends the turn`);
  }
});

/* A dropped connection mid-answer (Techlead, 3 Dec 2026): a Reverb restart
 * left pusher-js "unavailable" for a minute and the answer crawled in 12 s
 * catch-ups. Now a live answer gives the connection 3 s, then moves to SSE and
 * resumes after the last event it had. */

test('(e) the connection drops mid-answer and stays down: SSE takes over after 3 s, after the last event', async () => {
  const s = setup([{ events: [ev(1), ev(2)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.frame(ev(3));
  s.channel.dropped!();
  assert.equal(s.sse(), null, 'not at once: pusher-js may come straight back');
  s.fire(3_000);
  assert.ok(s.sse(), 'SSE carries the rest');
  assert.equal(s.sseAfter(), '3-0', 'resumes after the last event passed on, so nothing repeats');
  assert.equal(s.blocked(), 0, 'a drop does not keep the tab on SSE');
  assert.equal(s.sse()!.listeners.get('text_delta')?.length, 1, 'listeners moved across');
});

test('(f) the connection comes back within 3 s: no SSE, and the catch-up fills the gap', async () => {
  const s = setup([{ events: [ev(1)], running: true }, { events: [ev(2), ev(3)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.dropped!();
  s.channel.reconnect!();
  await settle();
  assert.equal(s.pending(3_000), false, 'the wait for SSE is over');
  assert.equal(s.sse(), null);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0', '3-0']);
});

test('(g) a drop before the join, or after the answer ended, does not start SSE', async () => {
  const before = setup();
  before.channel.dropped!();
  assert.equal(before.pending(3_000), false, 'the join timer covers a drop before the join');
  const after = setup([{ events: [ev(1, 'completed', { data: { content: 'TEST answer' } })], running: false }]);
  after.channel.joined!.onJoined();
  await settle();
  assert.equal(after.ends(), 1);
  after.channel.dropped?.();
  assert.equal(after.pending(3_000), false, 'nothing left to carry');
});

/* The independent review, 4 December 2026, and Techlead's "no 2 s wait when the
 * connection is already down". TEST DATA. */

test('(h) frames move on while a catch-up is out: its merged text is dropped, so nothing shows twice', async () => {
  // The catch-up after 0 comes back as one merged event for 1 to 5, but frames 1 to 3 were passed on meanwhile.
  const s = setup([{ events: [{ id: '5-0', seq: 5, type: 'text_delta', data: { delta: 'one to five' } }], running: true }]);
  s.channel.joined!.onJoined();
  s.channel.frame(ev(1), ev(2), ev(3));
  await settle();
  s.channel.frame(ev(4), ev(5));
  assert.deepEqual(s.seen, ['text_delta:1-0:t1', 'text_delta:2-0:t2', 'text_delta:3-0:t3', 'text_delta:4-0:t4', 'text_delta:5-0:t5']);
  assert.deepEqual(s.asked, ['0'], 'no gap is open, so it is not asked again');
});

test('(h2) a dropped catch-up is asked again when a gap is still open', async () => {
  const s = setup([
    { events: [{ id: '3-0', seq: 3, type: 'text_delta', data: { delta: 'one to three' } }], running: true },
    { events: [ev(2)], running: true },
  ]);
  s.channel.joined!.onJoined();
  s.channel.frame(ev(1));
  s.channel.frame(ev(3)); // 2 went missing
  await settle();
  assert.deepEqual(s.asked, ['0', '1-0'], 'asked again after the last event passed on');
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0', '3-0']);
  assert.ok(!s.seen.some((line) => line.includes('one to three')));
});

test('(h3) a dropped catch-up after the turn’s last event still confirms the end', async () => {
  const s = setup([
    { events: [{ id: '2-0', seq: 2, type: 'completed', data: { content: 'merged' } }], running: true },
    { events: [], running: false },
  ]);
  s.channel.joined!.onJoined();
  s.channel.frame(ev(1), ev(2, 'completed', { data: { content: 'TEST done' } }));
  await settle();
  assert.deepEqual(s.asked, ['0', '2-0']);
  assert.equal(s.ends(), 1);
  assert.deepEqual(seqs(s.seen), ['1-0', '2-0']);
});

test('(i) a refusal after the join (a re-auth on reconnect) resumes SSE after the last event and does not block the tab', async () => {
  const s = setup([{ events: [ev(1), ev(2)], running: true }]);
  s.channel.joined!.onJoined();
  await settle();
  s.channel.joined!.onRefused();
  assert.ok(s.sse(), 'SSE carries the rest');
  assert.equal(s.sseAfter(), '2-0', 'after the last event passed on, so nothing repeats');
  assert.equal(s.blocked(), 0, 'one failed re-auth is not a blocked network');
});

test('(j) a slow join after an early catch-up resumes SSE after what that catch-up passed on', async () => {
  const s = setup([{ events: [ev(1)], running: true }]);
  s.channel.reconnect!(); // the connection came up before the join: a catch-up runs
  await settle();
  s.fire(2_000);
  assert.equal(s.sseAfter(), '1-0');
  assert.deepEqual(seqs(s.seen), ['1-0']);
});

test('(k) the connection already down when the answer opens: SSE at once, no join, no 2 s wait', () => {
  const s = setup([], { down: true });
  assert.ok(s.sse(), 'SSE opened in the constructor');
  assert.equal(s.channel.joined, null, 'the channel is not joined');
  assert.equal(s.pending(2_000), false, 'no join timer');
  assert.equal(s.sseAfter(), null, 'from the top');
  assert.equal(s.blocked(), 0, 'down for now is not blocked for the session');
  assert.equal(s.sse()!.listeners.get('text_delta')?.length, 1, 'listeners added afterwards reach SSE');
});

test('(k2) still connecting when the answer opens: the 2 s join timer decides, as before', () => {
  const s = setup();
  assert.equal(s.sse(), null);
  assert.ok(s.pending(2_000));
  s.fire(2_000);
  assert.ok(s.sse());
});
