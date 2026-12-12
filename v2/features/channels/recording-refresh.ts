import type { QueryClient } from '@tanstack/react-query';

import { messagesApi } from '@/lib/api/collab';
import { applyMessageUpdated } from './cache';

/**
 * Read a recording's message again after its notes moved (Backend cb99dea6:
 * the broadcasts say that they moved, the message says what they are now).
 *
 * One read per message at a time. A move that arrives while a read is out asks
 * for one more read after it, so the last move is always read and a burst of
 * moves costs two reads. A failed read is dropped: a deleted message gets its
 * own `.message.deleted`, and the next move reads again.
 */
const reads = new Map<string, { again: boolean }>();

export function refreshRecordingMessage(queryClient: QueryClient, channelUuid: string, messageUuid: string): void {
  const key = `${channelUuid}:${messageUuid}`;
  const running = reads.get(key);
  if (running) {
    running.again = true;
    return;
  }
  const state = { again: false };
  reads.set(key, state);
  void messagesApi
    .show(channelUuid, messageUuid)
    .then((response) => applyMessageUpdated(queryClient, response.data))
    .catch(() => undefined)
    .finally(() => {
      reads.delete(key);
      if (state.again) refreshRecordingMessage(queryClient, channelUuid, messageUuid);
    });
}
