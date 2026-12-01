/** The API origin, as the chat engine and the agent panels read it. */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/**
 * THE SERVER CONTRACT FOR ANSWERS OVER REVERB, in one place (thread 0f1d0f02,
 * card 1092261d). Every point here is the app's reading of Backend's 26 Nov
 * build plan and Stay's settled decisions (1c item-ready notes, 2a one channel
 * per answer, v1 stays on SSE). Backend confirms or corrects each one when the
 * server side starts; a correction changes this file and nothing else.
 *
 * Until the server says otherwise, every answer is delivered over SSE: a start
 * or status response with no `transport` reads as SSE, so this can be live
 * before the server part exists.
 */

/** How one answer is delivered. */
export type AnswerTransport = { mode: 'sse' } | { mode: 'reverb'; channel: string };

export const SSE_TRANSPORT: AnswerTransport = { mode: 'sse' };

/**
 * Point 1: the start (send, resume) and status responses name the transport,
 * with the channel when it is Reverb. Anything else, or nothing, is SSE.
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
 * Point 3: the events, with the same names and payloads as the SSE stream, each
 * sent as its own Reverb event of that name. The app listens for these.
 */
export const ANSWER_EVENTS = [
  'connected',
  'iteration',
  'thinking',
  'text_delta',
  'text_done',
  'text_reset',
  'tool_calling',
  'tool_complete',
  'tool_batch_calling',
  'tool_batch_complete',
  'handover_started',
  'handover_complete',
  'context_compacted',
  'stream_paused',
  'completed',
  'cancelled',
  'error',
  'timeout',
  'end',
] as const;

/**
 * Point 6: while a new reader takes over after a push, the server sends a small
 * keep-alive. It is passed on as the SSE stream's own `heartbeat`, which the
 * callers already treat as "alive, no progress".
 */
export const KEEPALIVE_EVENT = 'heartbeat';
export const SERVER_KEEPALIVE_EVENT = 'still_here';

/** Point 3: every event carries `seq`, a gap-free number per answer. */
export function seqOf(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const seq = (payload as { seq?: unknown }).seq;
  return typeof seq === 'number' && Number.isInteger(seq) && seq > 0 ? seq : null;
}

/** One event as the catch-up request returns it. */
export interface CaughtUpEvent {
  event: string;
  data: unknown;
  seq: number;
}

/** Point 4: "everything after N", in order, and whether the answer still runs. */
export interface CatchUp {
  events: CaughtUpEvent[];
  running: boolean;
}

export function catchUpUrl(executionId: string, afterSeq: number): string {
  return `${API_BASE_URL}/api/chat/stream/${encodeURIComponent(executionId)}/after?seq=${afterSeq}`;
}

export function readCatchUp(raw: unknown): CatchUp {
  const body = (typeof raw === 'object' && raw !== null && 'data' in raw ? (raw as { data: unknown }).data : raw) as {
    events?: unknown;
    running?: unknown;
  } | null;
  const events: CaughtUpEvent[] = [];
  for (const item of Array.isArray(body?.events) ? body.events : []) {
    if (typeof item !== 'object' || item === null) continue;
    const { event, data, seq } = item as { event?: unknown; data?: unknown; seq?: unknown };
    const number = typeof seq === 'number' ? seq : seqOf(data);
    if (typeof event === 'string' && typeof number === 'number' && number > 0) events.push({ event, data, seq: number });
  }
  return { events, running: body?.running !== false };
}

/** Today's stream, the fallback (and v1's only way). */
export function sseUrl(executionId: string): string {
  return `${API_BASE_URL}/api/chat/stream/${executionId}`;
}

/** Plan: a network that blocks WebSocket falls back to SSE within 2 seconds. */
export const JOIN_TIMEOUT_MS = 2_000;
