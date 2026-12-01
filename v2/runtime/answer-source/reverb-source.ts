import {
  ANSWER_EVENTS,
  JOIN_TIMEOUT_MS,
  KEEPALIVE_EVENT,
  SERVER_KEEPALIVE_EVENT,
  seqOf,
  type CatchUp,
} from './contract';

/**
 * One answer delivered over Reverb, shaped like the SSE stream the chat engine
 * and the agent panels already read (answer-source.ts), so their event
 * handlers do not change.
 *
 * ORDER AND COMPLETENESS (Backend's 26 Nov plan). Every event carries a
 * gap-free `seq` per answer. Events are passed on strictly in that order:
 * - one already passed on is dropped (a takeover after a push may send one
 *   twice; catch-up and live events overlap);
 * - one that skips ahead is held, and "everything after N" is asked for once;
 * - on joining, after a reconnect, and on any gap, the catch-up request fills
 *   in what this reader missed.
 *
 * A KEEP-ALIVE (no seq) is passed on as `heartbeat`: alive, no progress. While
 * a new reader takes over (about a minute) only keep-alives arrive, and the
 * callers keep waiting instead of reporting a stall or switching transport.
 *
 * FALLBACK. If the channel is not joined within 2 seconds, or the join is
 * refused, this answer moves to SSE (the plan's blocked-network case) and the
 * listeners already registered move with it.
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
  fetchAfter: (executionId: string, afterSeq: number) => Promise<CatchUp>;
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

export class ReverbAnswerSource implements SseLike {
  onerror: ((event: Event) => void) | null = null;
  onopen: ((event: Event) => void) | null = null;

  private state = CONNECTING;
  private readonly listeners = new Map<string, Set<Listener>>();
  private subscription: ChannelSubscription | null = null;
  private stopReconnect: (() => void) | null = null;
  private joinTimer: unknown = null;
  private lastSeq = 0;
  private readonly held = new Map<number, { name: string; payload: unknown }>();
  private catchingUp = false;
  private catchUpAgain = false;
  /** A reconnect came while a catch-up ran: what was sent during the drop may be newer than it. */
  private reconnectedMeanwhile = false;
  private sse: SseLike | null = null;
  private readonly setTimer: (callback: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly executionId: string;
  private readonly ports: ReverbSourcePorts;

  constructor(executionId: string, channel: string, ports: ReverbSourcePorts) {
    this.executionId = executionId;
    this.ports = ports;
    this.setTimer = ports.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = ports.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.joinTimer = this.setTimer(() => this.fallBack(), JOIN_TIMEOUT_MS);
    this.subscription = ports.channel.join(channel, {
      onJoined: () => this.joined(),
      onRefused: () => this.fallBack(),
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
    this.catchUp();
  }

  private received(name: string, payload: unknown) {
    if (this.state === CLOSED || this.sse) return;
    if (name === SERVER_KEEPALIVE_EVENT || name === KEEPALIVE_EVENT) {
      this.dispatch(KEEPALIVE_EVENT, payload ?? {}, null);
      return;
    }
    if (!(ANSWER_EVENTS as readonly string[]).includes(name)) return;
    const seq = seqOf(payload);
    if (seq === null) {
      // Not numbered: nothing to order it by, so it goes straight through.
      this.dispatch(name, payload, null);
      return;
    }
    if (seq <= this.lastSeq) return;
    this.held.set(seq, { name, payload });
    this.drain();
    if (this.held.size > 0) this.catchUp();
  }

  /** Pass on held events while the next number is there. */
  private drain() {
    for (let next = this.held.get(this.lastSeq + 1); next; next = this.held.get(this.lastSeq + 1)) {
      this.held.delete(this.lastSeq + 1);
      this.lastSeq += 1;
      this.dispatch(next.name, next.payload, this.lastSeq);
      if (this.state === CLOSED) return;
    }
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
    const after = this.lastSeq;
    this.ports
      .fetchAfter(this.executionId, after)
      .then((caught) => {
        if (this.state === CLOSED || this.sse) return;
        for (const item of caught.events) {
          if (item.seq > this.lastSeq && !this.held.has(item.seq)) this.held.set(item.seq, { name: item.event, payload: item.data });
        }
        this.drain();
      })
      .catch(() => {
        // The next gap, reconnect or keep-alive asks again; the callers' own
        // status check covers an answer that goes quiet.
      })
      .finally(() => {
        this.catchingUp = false;
        // Asked again while this one ran: worth another request if a gap is
        // still open, or the connection dropped and came back meanwhile.
        const again = this.reconnectedMeanwhile || (this.catchUpAgain && this.held.size > 0);
        if (again && this.state !== CLOSED && !this.sse) this.catchUp();
      });
  }

  private dispatch(type: string, payload: unknown, seq: number | null) {
    const event = new MessageEvent<string>(type, {
      data: JSON.stringify(payload),
      lastEventId: seq === null ? '' : String(seq),
    });
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
      if (this.state === CLOSED) return;
    }
  }

  /** Reverb could not carry this answer: today's stream takes over, listeners and all. */
  private fallBack() {
    if (this.state === CLOSED || this.sse) return;
    this.clearTimer(this.joinTimer);
    this.joinTimer = null;
    this.leaveChannel();
    this.held.clear();
    this.ports.onBlocked?.();
    const sse = this.ports.openSse();
    this.sse = sse;
    for (const [type, set] of this.listeners) for (const listener of set) sse.addEventListener(type, listener);
    sse.onerror = (event) => this.onerror?.(event);
  }

  private leaveChannel() {
    if (this.joinTimer !== null) this.clearTimer(this.joinTimer);
    this.joinTimer = null;
    this.stopReconnect?.();
    this.stopReconnect = null;
    this.subscription?.leave();
    this.subscription = null;
  }
}
