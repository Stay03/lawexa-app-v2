import { isRedactionSummary } from '@/lib/utils/redaction-summary';
import type { MessageAttachment, RedactionSummary } from '@/types/chat';

/**
 * The home handoff: `conv_init_{id}` in sessionStorage, written by
 * start-conversation.ts when a first message starts a chat, read by the chat
 * page. Byte-compatible with what wave 2 wrote.
 *
 * Two readers. The chat page CONSUMES it once, as it attaches to the answer's
 * stream ({@link readConvInit}), so a reload never replays a finished handoff.
 * The chat's loading screen and the engine's first snapshot only PEEK at it
 * ({@link peekConvInit}), so the question shows from the move's first frame
 * (Lucy's check, 28 November 2026: grey bars, then the question).
 */

const CONV_INIT_PREFIX = 'conv_init_';

interface InitAttachment {
  file_id: number;
  file_name: string;
  file_size: number;
  mime_type?: string;
}

interface StoredInit {
  msg?: string;
  exec?: string;
  /** What redaction hid in the first message, in a redacted chat. */
  redaction?: unknown;
  attachments?: InitAttachment[];
  /** The first message's saved id (start-conversation.ts). */
  uid?: number;
  /** The key of the first message's voice, going up after it (voice-after-send). */
  voice?: string;
  file_id?: number;
  file_name?: string;
  file_size?: number;
}

export interface ConvInit {
  message: string | null;
  executionId: string | null;
  attachments: MessageAttachment[] | undefined;
  redaction?: RedactionSummary;
  /** The first message's saved id, when the home composer handed it over. */
  userMessageId: number | null;
  /** The held voice's key, when the home composer sent one with it. */
  voiceKey?: string;
}

const NONE: ConvInit = { message: null, executionId: null, attachments: undefined, userMessageId: null };

/** The handoff in one stored value, or none. */
export function parseConvInit(raw: string | null): ConvInit {
  if (!raw) return NONE;
  try {
    const parsed = JSON.parse(raw) as StoredInit;
    let attachments: MessageAttachment[] | undefined;
    if (Array.isArray(parsed.attachments) && parsed.attachments.length > 0) {
      attachments = parsed.attachments;
    } else if (parsed.file_id && parsed.file_name && parsed.file_size) {
      // Legacy single-file shape — wrap into the canonical array (v1 parity).
      attachments = [{ file_id: parsed.file_id, file_name: parsed.file_name, file_size: parsed.file_size }];
    }
    return {
      message: parsed.msg ?? null,
      executionId: parsed.exec ?? null,
      attachments,
      userMessageId: typeof parsed.uid === 'number' ? parsed.uid : null,
      ...(isRedactionSummary(parsed.redaction) && { redaction: parsed.redaction }),
      ...(typeof parsed.voice === 'string' && parsed.voice && { voiceKey: parsed.voice }),
    };
  } catch {
    return NONE;
  }
}

function stored(conversationId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(`${CONV_INIT_PREFIX}${conversationId}`);
  } catch {
    return null;
  }
}

/** The handoff, left in place for the chat page to consume. */
export function peekConvInit(conversationId: string): ConvInit {
  return parseConvInit(stored(conversationId));
}

/** The handoff, consumed: a reload must not replay a finished handoff. */
export function readConvInit(conversationId: string): ConvInit {
  const value = parseConvInit(stored(conversationId));
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(`${CONV_INIT_PREFIX}${conversationId}`);
    } catch {
      // sessionStorage unavailable: nothing was there to replay.
    }
  }
  return value;
}

/** Only the handed question's words, for the chat's loading screen; null when there is no handoff. */
export function handedQuestion(conversationId: string): string | null {
  const init = peekConvInit(conversationId);
  return init.message && init.executionId ? init.message : null;
}
