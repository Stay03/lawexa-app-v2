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
/** Each conversation's latest answer's mode, for the helpers it starts (helperTransport). */
const byConversation = new Map<string, AnswerTransport['mode']>();

function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  // Oldest first in a Map: the tab only needs its recent answers.
  while (map.size > KEEP) map.delete(map.keys().next().value as string);
}

/**
 * Note the transport a start (send, resume) or status response names for its
 * answer, and for the conversation it belongs to (`conversationId`, else the
 * response's own `conversation_id`).
 */
export function noteTransport(data: unknown, conversationId?: string | null): void {
  if (typeof data !== 'object' || data === null) return;
  const fields = data as { execution_id?: unknown; conversation_id?: unknown };
  if (typeof fields.execution_id !== 'string' || fields.execution_id.length === 0) return;
  const transport = readTransport(data);
  remember(known, fields.execution_id, transport);
  const conversation = conversationId ?? (typeof fields.conversation_id === 'string' ? fields.conversation_id : null);
  if (conversation) remember(byConversation, conversation, transport.mode);
}

/**
 * A helper agent's answer (Backend, 1 December): it comes as its parent's does,
 * on `answers.{helperExecutionId}`; the server decides per root turn, so a
 * helper always matches its parent. Its execution id reaches the app through
 * the chain, with its parent conversation, not through a start or status
 * response. SSE unless the parent conversation's latest answer was Reverb.
 * The helper's own conversation is noted too, so its helpers match it.
 */
export function helperTransport(helperExecutionId: string, helperConversationId: string, parentConversationId: string): AnswerTransport {
  const named = known.get(helperExecutionId);
  if (named) return named;
  if (byConversation.get(parentConversationId) !== 'reverb') return SSE_TRANSPORT;
  const transport: AnswerTransport = { mode: 'reverb', channel: `answers.${helperExecutionId}` };
  remember(known, helperExecutionId, transport);
  remember(byConversation, helperConversationId, 'reverb');
  return transport;
}

export function transportFor(executionId: string): AnswerTransport {
  return known.get(executionId) ?? SSE_TRANSPORT;
}

/** For tests. */
export function forgetTransports(): void {
  known.clear();
  byConversation.clear();
}
