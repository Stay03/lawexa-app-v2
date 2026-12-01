import { readTransport, SSE_TRANSPORT, type AnswerTransport } from './contract';

/**
 * How each answer this tab has heard of is delivered, by execution id.
 *
 * The chat engine opens an answer's stream from several places (a new send,
 * the home page's handoff, a resume after a status check), and each of them
 * already reads a start or status response that names the transport
 * (contract.ts, point 1). Each such read notes it here, and the stream opens
 * with what was noted: nothing to thread through every caller, and an answer
 * no response has named is SSE.
 */
const KEEP = 50;
const known = new Map<string, AnswerTransport>();

/** Note the transport a start (send, resume) or status response names for its answer. */
export function noteTransport(data: unknown): void {
  if (typeof data !== 'object' || data === null) return;
  const executionId = (data as { execution_id?: unknown }).execution_id;
  if (typeof executionId !== 'string' || executionId.length === 0) return;
  known.delete(executionId);
  known.set(executionId, readTransport(data));
  // Oldest first in a Map: the tab only needs its recent answers.
  while (known.size > KEEP) known.delete(known.keys().next().value as string);
}

export function transportFor(executionId: string): AnswerTransport {
  return known.get(executionId) ?? SSE_TRANSPORT;
}

/** For tests. */
export function forgetTransports(): void {
  known.clear();
}
