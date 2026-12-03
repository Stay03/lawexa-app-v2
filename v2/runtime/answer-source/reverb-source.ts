import {
  BEAT_EVENT,
  FRAME_EVENT,
  JOIN_TIMEOUT_MS,
  KEEPALIVE_EVENT,
  SILENCE_MS,
  readBeat,
  readFrame,
  type AnswerEvent,
  type CatchUp,
} from './contract';

/**
 * One answer delivered over Reverb, shaped like the SSE stream the chat engine
 * and the agent panels already read (answer-source.ts), so their event
 * handlers do not change.
 *
 * ORDER AND COMPLETENESS (contract.ts, confirmed by Backend 1 December).
 * Frames carry the answer's events, each with a gap-free `seq`. They are
 * passed on strictly in that order:
 * - one already passed on is dropped (a crash between relay and save sends
 *   one twice; catch-up and live frames overlap);
 * - one that skips ahead is held, and catch-up is asked for once;
 * - a REF (too big for a frame, or different per reader) stops the line: the
 *   catch-up after the previous id returns it in full, masked for this reader;
 * - on joining (after 0), after a reconnect, on a gap, on a beat ahead of what
 *   is held, and after 12 s with no frame or beat, catch-up fills in what this
 *   reader missed. Catch-up merges consecutive text, so its numbers may skip:
 *   what it returns is taken as it comes, and the held line resumes after it.
 *
 * A BEAT is passed on as `heartbeat`: alive, no progress. While a new reader
 * takes over after a push (up to about a minute) only beats arrive, and the
 * callers keep waiting instead of reporting a stall or switching transport.
 *
 * FALLBACK. If the channel is not joined within 2 seconds, or the join is
 * refused, this answer moves to SSE and the
 * listeners already registered move with it. Only a refusal keeps the tab on
 * SSE; a slow join moves this answer alone (Techlead, 3 December 2026).
 */

type Listener = (event: MessageEvent<string>) => void;

/** The subscription the Reverb connection gives one answer's channel. */
export interface ChannelSubscription {
  leave(): void;
}

/** What this source needs from the Reverb connection (echo-port.ts in the app, a fake in tests). */
export interface ChannelPort {
  join(
    channel: string,
    handlers: {
      onJoined: () => void;
      onRefused: () => void;
      onEvent: (name: string, payload: unknown) => void;
    },
  ): ChannelSubscription;
  /** Calls back each time the connection comes back after a drop; returns the unsubscribe. */
  onReconnect(callback: () => void): () => void;
}

export interface ReverbSourcePorts {
  channel: ChannelPort;
  fetchAfter: (executionId: string, afterId: string) => Promise<CatchUp>;
  /** Today's stream for this answer, when Reverb cannot carry it. */
  openSse: () => SseLike;
  /** Told when Reverb could not be joined, so the session stays on SSE. */
  onBlocked?: () => void;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** The part of the SSE stream the callers use. */
export interface SseLike {
  readonly readyState: number;
  readonly status?: number | null;
  onerror: ((event: Event) => void) | null;
  addEventListener(type: string, listener: Listener): void;
  removeEventListener?(type: string, listener: Listener): void;
  close(): void;
}

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

/** The events that end a turn (the chat engine's terminal handlers). */
const TERMINAL_EVENTS: ReadonlySet<string> = new Set(['completed', 'error', 'cancelled', 'timeout', 'failed']);
/** What the SSE stream sends when the answer's stream has ended; the engine closes the turn on it. */
const END_EVENT = 'end';
/** After a turn's last event, how soon the catch-up is asked again while the server still says running. */
const END_CONFIRM_MS = 1_500;

export class ReverbAnswerSource implements SseLike {
  onerror: ((event: Event) => void) | null = null;
  onopen: ((event: Event) => void) | null = null;

  private state = CONNECTING;
  private readonly listeners = new Map<string, Set<Listener>>();
  private subscription: ChannelSubscription | null = null;
  private stopReconnect: (() => void) | null = null;
  private joinTimer: unknown = null;
  private lastSeq = 0;
  /** The stream entry id of the last event passed on: catch-up asks for what comes after it. */
  private lastId = '0';
  private readonly held = new Map<number, AnswerEvent>();
  private silenceTimer: unknown = null;
  private catchingUp = false;
  private catchUpAgain = false;
  /** A reconnect came while a catch-up ran: what was sent during the drop may be newer than it. */
  private reconnectedMeanwhile = false;
  private sse: SseLike | null = null;
  /** "end" was passed on: the answer's stream is over, once. */
  private ended = false;
  /** A turn's last event was passed on: the catch-up is asked until it says the stream has ended. */
  private terminalSeen = false;
  private readonly setTimer: (callback: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly executionId: string;
  private readonly ports: ReverbSourcePorts;

  constructor(executionId: string, channel: string, ports: ReverbSourcePorts) {
    this.executionId = executionId;
    this.ports = ports;
    this.setTimer = ports.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = ports.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.joinTimer = this.setTimer(() => this.fallBack('timeout'), JOIN_TIMEOUT_MS);
    this.subscription = ports.channel.join(channel, {
      onJoined: () => this.joined(),
      onRefused: () => this.fallBack('refused'),
      onEvent: (name, payload) => this.received(name, payload),
    });
    this.stopReconnect = ports.channel.onReconnect(() => this.catchUp(true));
  }

  get readyState(): number {
    return this.sse ? this.sse.readyState : this.state;
  }

  get status(): number | null {
    return this.sse?.status ?? null;
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
    this.sse?.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
    this.sse?.removeEventListener?.(type, listener);
  }

  close(): void {
    this.state = CLOSED;
    this.leaveChannel();
    this.sse?.close();
    this.held.clear();
  }

  // ── Inside ────────────────────────────────────────────────────────────────
  private joined() {
    if (this.state === CLOSED || this.sse) return;
    this.clearTimer(this.joinTimer);
    this.joinTimer = null;
    this.state = OPEN;
    this.onopen?.(new Event('open'));
    this.heardFromServer();
    this.catchUp();
  }

  private received(name: string, payload: unknown) {
    if (this.state === CLOSED || this.sse) return;
    this.heardFromServer();
    if (name === BEAT_EVENT) {
      const beat = readBeat(payload);
      this.dispatch(KEEPALIVE_EVENT, {}, '');
      // A beat ahead of what is held: something was missed.
      if (beat && beat.seq > this.lastSeq) this.catchUp();
      return;
    }
    if (name !== FRAME_EVENT) return;
    for (const event of readFrame(payload)) {
      if (event.seq > this.lastSeq) this.held.set(event.seq, event);
    }
    this.drain();
    if (this.held.size > 0) this.catchUp();
  }

  /** Pass on held events while the next number is there and carries its data. */
  private drain() {
    for (let next = this.held.get(this.lastSeq + 1); next && !next.ref; next = this.held.get(this.lastSeq + 1)) {
      this.held.delete(next.seq);
      this.passOn(next);
      if (this.state === CLOSED) return;
    }
  }

  private passOn(event: AnswerEvent) {
    this.lastSeq = event.seq;
    if (event.id) this.lastId = event.id;
    // The server's own "end", if it ever sends one, ends the stream the same way.
    if (event.type === END_EVENT) {
      this.end();
      return;
    }
    this.dispatch(event.type, event.data, event.id);
    // A turn's last event: the catch-up confirms the stream has ended, and "end" follows.
    if (TERMINAL_EVENTS.has(event.type) && this.state !== CLOSED) {
      this.terminalSeen = true;
      this.catchUp();
    }
  }

  /**
   * The answer's stream is over: "end", once, as the SSE stream sends it, so
   * the callers close the turn (the chat engine's `end` handler). Over Reverb
   * no "end" comes on the channel; the catch-up's `state: "ended"` says it
   * (the recorded e2e run, 3 December 2026: without this the turn stayed on
   * "Working" with its Stop button after the answer was drawn).
   */
  private end() {
    if (this.ended || this.state === CLOSED || this.sse) return;
    this.ended = true;
    this.dispatch(END_EVENT, {}, this.lastId);
    // The callers usually close on "end"; the channel is left either way.
    if (this.state !== CLOSED) this.leaveChannel();
  }

  /** No frame and no beat for 12 s: ask what happened (contract 6). */
  private heardFromServer() {
    if (this.silenceTimer !== null) this.clearTimer(this.silenceTimer);
    this.silenceTimer = this.setTimer(() => {
      this.silenceTimer = null;
      if (this.state === OPEN && !this.sse) {
        this.catchUp();
        this.heardFromServer();
      }
    }, SILENCE_MS);
  }

  private catchUp(reconnected = false) {
    if (this.state === CLOSED || this.sse) return;
    if (this.catchingUp) {
      this.catchUpAgain = true;
      if (reconnected) this.reconnectedMeanwhile = true;
      return;
    }
    this.catchingUp = true;
    this.catchUpAgain = false;
    this.reconnectedMeanwhile = false;
    this.ports
      .fetchAfter(this.executionId, this.lastId)
      .then((caught) => {
        if (this.state === CLOSED || this.sse) return;
        // Taken as it comes: merged text skips numbers, and every event is full.
        for (const event of caught.events) {
          if (event.seq <= this.lastSeq) continue;
          this.passOn(event);
          if (this.state === CLOSED) return;
        }
        for (const seq of [...this.held.keys()]) if (seq <= this.lastSeq) this.held.delete(seq);
        this.drain();
        // Everything passed on and the server says the stream has ended: "end".
        if (!caught.running && this.held.size === 0 && this.state !== CLOSED) this.end();
        // The turn's last event came, but the server has not yet marked the stream ended: ask again shortly.
        else if (caught.running && this.terminalSeen && this.state !== CLOSED) this.setTimer(() => this.catchUp(), END_CONFIRM_MS);
      })
      .catch(() => {
        // The next gap, beat, reconnect or silence asks again; the callers'
        // own status check covers an answer that goes quiet.
      })
      .finally(() => {
        this.catchingUp = false;
        // Asked again while this one ran: worth another request if a gap is
        // still open, or the connection dropped and came back meanwhile.
        const again = this.reconnectedMeanwhile || (this.catchUpAgain && this.held.size > 0);
        if (again && this.state !== CLOSED && !this.sse) this.catchUp();
      });
  }

  /** As the SSE stream delivers it: `data` is the event's JSON, `lastEventId` its stream entry id. */
  private dispatch(type: string, data: unknown, id: string) {
    const event = new MessageEvent<string>(type, {
      data: typeof data === 'string' ? data : JSON.stringify(data ?? {}),
      lastEventId: id,
    });
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
      if (this.state === CLOSED) return;
    }
  }

  /**
   * Reverb could not carry this answer: today's stream takes over, listeners and all.
   * Only a refused join keeps the tab on SSE (`onBlocked`): a join that is merely
   * slow (a slow first auth, a busy server) moves this answer alone, so one slow
   * moment never puts the whole session on SSE (Techlead's review, 3 Dec 2026).
   */
  private fallBack(reason: 'timeout' | 'refused') {
    if (this.state === CLOSED || this.sse) return;
    this.clearTimer(this.joinTimer);
    this.joinTimer = null;
    this.leaveChannel();
    this.held.clear();
    if (reason === 'refused') this.ports.onBlocked?.();
    const sse = this.ports.openSse();
    this.sse = sse;
    for (const [type, set] of this.listeners) for (const listener of set) sse.addEventListener(type, listener);
    sse.onerror = (event) => this.onerror?.(event);
  }

  private leaveChannel() {
    if (this.joinTimer !== null) this.clearTimer(this.joinTimer);
    this.joinTimer = null;
    if (this.silenceTimer !== null) this.clearTimer(this.silenceTimer);
    this.silenceTimer = null;
    this.stopReconnect?.();
    this.stopReconnect = null;
    this.subscription?.leave();
    this.subscription = null;
  }
}
