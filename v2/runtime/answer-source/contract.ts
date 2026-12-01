/**
 * THE SERVER CONTRACT FOR ANSWERS OVER REVERB, in one place (thread 0f1d0f02,
 * card 1092261d). Confirmed by Backend on 1 December 2026 against the 24 Nov
 * design Stay approved; a later change to the server's shapes changes this
 * file and nothing else.
 *
 * Until the server says otherwise, every answer is delivered over SSE: a start
 * or status response with no `transport` reads as SSE, so this can be live
 * before the server part is switched on (AI_ANSWER_TRANSPORT = off | accounts | all).
 */

/** The API origin, as the chat engine and the agent panels read it. */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/** How one answer is delivered. */
export type AnswerTransport = { mode: 'sse' } | { mode: 'reverb'; channel: string };

export const SSE_TRANSPORT: AnswerTransport = { mode: 'sse' };

/**
 * 1. The send, resume and status responses name the transport, with
 * `channel: "answers.{executionId}"` when it is Reverb. Anything else is SSE.
 */
export function readTransport(raw: unknown): AnswerTransport {
  if (typeof raw !== 'object' || raw === null) return SSE_TRANSPORT;
  const fields = raw as { transport?: unknown; channel?: unknown };
  if (fields.transport === 'reverb' && typeof fields.channel === 'string' && fields.channel.length > 0) {
    return { mode: 'reverb', channel: fields.channel };
  }
  return SSE_TRANSPORT;
}

/**
 * 2. The channel is private, one per answer: `echo.private('answers.' + id)`,
 * `private-answers.{id}` on the wire, authorised with the SSE watch rule.
 */

/**
 * 3. Two events come on the channel.
 * - A FRAME batches the answer's events (text for at most 40 ms; anything
 *   else at once). Each inner event is exactly an SSE event: `type` is its
 *   `event:`, `data` its `data:`, `id` its stream entry id, and `seq` runs from
 *   1 with no gaps, text included.
 * - A BEAT, every 5 s while the turn runs and nothing else is sent, carries
 *   the last seq published: alive, no progress (and a gap if it is ahead).
 */
export const FRAME_EVENT = 'answer.frame';
export const BEAT_EVENT = 'answer.beat';

/** Passed on to the callers as the SSE stream's own `heartbeat`. */
export const KEEPALIVE_EVENT = 'heartbeat';

/** One answer event. `ref` (5): too big for a frame, or different per reader; load it by catch-up. */
export interface AnswerEvent {
  id: string;
  seq: number;
  type: string;
  data?: unknown;
  ref?: 'size' | 'reader';
}

function readEvent(raw: unknown): AnswerEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, seq, type, data, ref } = raw as Record<string, unknown>;
  if (typeof type !== 'string' || typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) return null;
  if (typeof id !== 'string' && typeof id !== 'number') return null;
  return {
    id: String(id),
    seq,
    type,
    ...(data !== undefined ? { data } : {}),
    ...(ref === 'size' || ref === 'reader' ? { ref } : {}),
  };
}

export function readFrame(raw: unknown): AnswerEvent[] {
  const events = (raw as { events?: unknown } | null)?.events;
  return Array.isArray(events) ? events.map(readEvent).filter((event): event is AnswerEvent => event !== null) : [];
}

export function readBeat(raw: unknown): { seq: number; id: string } | null {
  const { seq, id } = (raw ?? {}) as { seq?: unknown; id?: unknown };
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return null;
  return { seq, id: typeof id === 'string' || typeof id === 'number' ? String(id) : '' };
}

/**
 * 4. Catch-up: everything after a stream entry id, as one JSON object. Full
 * events (refs resolved, masked for this reader); consecutive text of one
 * iteration merged into one event that carries the last merged id and seq, so
 * seq may skip here. `after=0` on joining or a reload.
 */
export interface CatchUp {
  running: boolean;
  events: AnswerEvent[];
}

export function catchUpUrl(executionId: string, afterId: string): string {
  return `${API_BASE_URL}/api/chat/stream/${encodeURIComponent(executionId)}/events?after=${encodeURIComponent(afterId)}`;
}

/**
 * An expired stream's (or a confidential chat's) terminal comes from the
 * database, with no stream id and no seq (Backend, 1 December). It is still
 * the answer's end, so it is kept, numbered after everything held.
 */
function readUnnumberedTerminal(raw: unknown): AnswerEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, seq, type, data } = raw as Record<string, unknown>;
  if (typeof type !== 'string' || (seq !== null && seq !== undefined) || (id !== null && id !== undefined)) return null;
  return { id: '', seq: Number.MAX_SAFE_INTEGER, type, ...(data !== undefined ? { data } : {}) };
}

export function readCatchUp(raw: unknown): CatchUp {
  const body = (typeof raw === 'object' && raw !== null && 'data' in raw && !('events' in raw) ? (raw as { data: unknown }).data : raw) as {
    state?: unknown;
    events?: unknown;
  } | null;
  return {
    running: body?.state !== 'ended',
    events: Array.isArray(body?.events)
      ? body.events
          .map((item) => readEvent(item) ?? readUnnumberedTerminal(item))
          .filter((event): event is AnswerEvent => event !== null && !event.ref)
      : [],
  };
}

/** Today's stream, the fallback (and v1's only way). */
export function sseUrl(executionId: string): string {
  return `${API_BASE_URL}/api/chat/stream/${executionId}`;
}

/** The plan: a network that blocks WebSocket falls back to SSE within 2 seconds. */
export const JOIN_TIMEOUT_MS = 2_000;

/** 6. No frame and no beat for this long: catch up first (SSE only if the socket stays down). */
export const SILENCE_MS = 12_000;
