import type { RecordingUpdatedEvent } from '@/types/recording';

/**
 * The `.recording.updated` broadcast (Backend, 21 November 2026: on the
 * person's private channel, at each stage after Stop), passed from the
 * realtime spine to an open recorder. The recorder also reads the stage every
 * few seconds, so a missed broadcast only slows the card down.
 */
const listeners = new Set<(event: RecordingUpdatedEvent) => void>();

export function onRecordingUpdated(listener: (event: RecordingUpdatedEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitRecordingUpdated(event: RecordingUpdatedEvent): void {
  for (const listener of listeners) listener(event);
}

/**
 * The recording's message was posted at Start (Arthur's spec f1204b64): a chat
 * must read its messages again to show it. A Space channel needs nothing, its
 * `.message.created` broadcast brings the message.
 */
const posted = new Set<(conversationUuid: string) => void>();

export function onRecordingMessagePosted(listener: (conversationUuid: string) => void): () => void {
  posted.add(listener);
  return () => posted.delete(listener);
}

export function emitRecordingMessagePosted(conversationUuid: string): void {
  for (const listener of posted) listener(conversationUuid);
}
