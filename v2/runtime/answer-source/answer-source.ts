import { AuthedEventSource } from '@/lib/stream/authed-event-source';
import { catchUpUrl, readCatchUp, sseUrl, type AnswerTransport, type CatchUp } from './contract';
import { ReverbAnswerSource, type ChannelPort, type SseLike } from './reverb-source';
import { echoChannelPort } from './echo-port';
import { transportFor } from './transports';

/**
 * ONE ANSWER SOURCE for the main chat and the helper agent panels (thread
 * 0f1d0f02, card 1092261d). Both read one answer's events through the same
 * stream shape (listeners per event name, `close`, `onerror`, `readyState`,
 * `status`); this returns that shape over whichever transport the answer uses:
 * - SSE: today's stream, unchanged (AuthedEventSource);
 * - Reverb: the answer's own channel on the connection the app already has,
 *   with "everything after N" filling any gap (reverb-source.ts).
 *
 * SSE unless the server named Reverb for this answer (contract.ts), Reverb's
 * connection is up, and this session has not already found Reverb blocked.
 */
export type AnswerSource = SseLike;

export interface OpenAnswerSource {
  executionId: string;
  getToken: () => string | null | undefined;
  /** How this answer is delivered; by default what its start or status response named (transports.ts). */
  transport?: AnswerTransport;
  /** The Reverb connection; by default the one the app keeps open (echo-port.ts). Null keeps SSE. */
  channel?: ChannelPort | null;
}

/** Once Reverb fails to carry an answer, the rest of the session uses SSE (the plan). */
const BLOCKED_KEY = 'lawexa-answers-reverb-blocked';
let blockedThisSession = false;

function reverbBlocked(): boolean {
  if (blockedThisSession) return true;
  try {
    return window.sessionStorage.getItem(BLOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

function markReverbBlocked(): void {
  blockedThisSession = true;
  try {
    window.sessionStorage.setItem(BLOCKED_KEY, '1');
  } catch {
    // Memory alone keeps it for this page.
  }
}

async function fetchAfter(executionId: string, afterId: string, getToken: () => string | null | undefined): Promise<CatchUp> {
  const token = getToken();
  const response = await fetch(catchUpUrl(executionId, afterId), {
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!response.ok) throw new Error(`catch-up ${response.status}`);
  return readCatchUp(await response.json());
}

export function openAnswerSource({ executionId, getToken, ...options }: OpenAnswerSource): AnswerSource {
  // `afterId`: an answer moving over from Reverb mid-way resumes after the last event it had.
  const openSse = (afterId?: string) => new AuthedEventSource(sseUrl(executionId), { getToken, lastEventId: afterId });
  const transport = options.transport ?? transportFor(executionId);
  if (transport.mode !== 'reverb' || reverbBlocked()) return openSse();
  const channel = options.channel === undefined ? echoChannelPort() : options.channel;
  if (!channel) return openSse();
  return new ReverbAnswerSource(executionId, transport.channel, {
    channel,
    fetchAfter: (id, after) => fetchAfter(id, after, getToken),
    openSse,
    onBlocked: markReverbBlocked,
  });
}

/** For tests: forget a blocked Reverb. */
export function resetAnswerSourceSession(): void {
  blockedThisSession = false;
  try {
    window.sessionStorage.removeItem(BLOCKED_KEY);
  } catch {
    // Nothing stored.
  }
}
