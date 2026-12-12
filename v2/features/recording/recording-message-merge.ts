import { readFinishedNotes, readLiveNotes, readRecordingMeta } from '@/lib/utils/recording-meta';
import type { Message, MessageMetadata } from '@/types/collab';

/**
 * A recording's message in a Space channel, between the cache and the server
 * (Backend cb99dea6). Reverb caps a message at 10,000 bytes and full notes run
 * far past that, so `.message.created` and `.message.updated` leave a
 * recording's `notes` and `live_notes` out and carry `notes_version` instead.
 * The app reads the message again through `GET /channels/{c}/messages/{m}`.
 *
 * Two rules keep the card from going back:
 * - a row without notes keeps the notes the cache holds, so a reaction or an
 *   edit to the message does not blank the card;
 * - a row whose notes are older than the cached ones keeps the cached ones,
 *   because two reads can come back in either order.
 */

/** The newest of what a row's metadata says about its notes, or -1 when it says nothing. */
function notesVersionOf(metadata: MessageMetadata): number {
  const finished = readFinishedNotes(metadata.notes)?.version ?? -1;
  const named = typeof metadata.notes_version === 'number' ? metadata.notes_version : -1;
  return Math.max(finished, named);
}

/** The live notes' own version (one a minute while listening), or -1. */
function liveVersionOf(metadata: MessageMetadata): number {
  return readLiveNotes(metadata.live_notes)?.version ?? -1;
}

const carriesNotes = (metadata: MessageMetadata) => metadata.notes !== undefined || metadata.live_notes !== undefined;

/**
 * Whether the incoming row's notes are older than the held row's: a lower
 * finished version, or, with neither finished yet, a lower live version.
 */
function isOlder(held: MessageMetadata, incoming: MessageMetadata): boolean {
  const heldFinished = readFinishedNotes(held.notes);
  const incomingFinished = readFinishedNotes(incoming.notes);
  if (heldFinished && !incomingFinished) return true;
  if (heldFinished && incomingFinished) return (incomingFinished.version ?? -1) < (heldFinished.version ?? -1);
  if (incomingFinished) return false;
  return liveVersionOf(incoming) < liveVersionOf(held);
}

/**
 * The row to cache when `incoming` replaces `held`: the incoming row, with the
 * held notes kept when it has none or older ones. Any other message passes
 * through untouched.
 */
export function keepRecordingNotes(held: Message, incoming: Message): Message {
  if (!readRecordingMeta(incoming.metadata) || !readRecordingMeta(held.metadata)) return incoming;
  if (!carriesNotes(held.metadata)) return incoming;
  if (carriesNotes(incoming.metadata) && !isOlder(held.metadata, incoming.metadata)) return incoming;
  return {
    ...incoming,
    metadata: {
      ...incoming.metadata,
      live_notes: held.metadata.live_notes,
      notes: held.metadata.notes,
      notes_version: Math.max(notesVersionOf(held.metadata), notesVersionOf(incoming.metadata)),
    },
  };
}

/**
 * Whether a broadcast row says its recording's notes moved past what the
 * cache holds, so the message has to be read again. `held` is the cached row,
 * if any: a row the cache never had is read again whenever it names a version.
 */
export function notesMovedPast(held: Message | null, incoming: Message): boolean {
  if (!readRecordingMeta(incoming.metadata) || carriesNotes(incoming.metadata)) return false;
  const named = incoming.metadata.notes_version;
  if (typeof named !== 'number') return false;
  if (!held) return true;
  return named > (readFinishedNotes(held.metadata.notes)?.version ?? -1);
}
