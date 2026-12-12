import { useSyncExternalStore } from 'react';

import { readFinishedNotes, readLiveNotes } from '@/lib/utils/recording-meta';
import type { RecordingLiveNotes, RecordingMessageMeta, RecordingNotes } from '@/types/recording';
import { isNotesMessage } from './recording-notes-model';

/**
 * The newest notes per recording (Arthur's spec f1204b64; Backend's contract,
 * 9 December 2026). Backend broadcasts `.recording.notes.updated` with the
 * whole set and a version: on the presence channel `channels.{uuid}` in a
 * Space, so every member of the channel sees them, and on the owner's
 * `users.{uuid}` for a chat. About one a minute while people talk. After Stop
 * a chat's last one also carries the finished `notes`; a Space's message is
 * re-sent as `.message.updated` instead.
 *
 * Updates can arrive out of order, so only a higher version replaces what is
 * held. The message's own metadata is the other source; `useRecordingNotes`
 * takes whichever is newer, so a page opened mid-meeting starts from the
 * message and moves on.
 */
export interface HeldNotes {
  live: RecordingLiveNotes;
  notes: RecordingNotes | null;
}

const held = new Map<string, HeldNotes>();
const listeners = new Set<() => void>();

/** Keep a broadcast's notes if they are newer than what is held. Returns whether they were kept. */
export function putLiveNotes(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const event = payload as { recording_uuid?: unknown; live_notes?: unknown; notes?: unknown };
  if (typeof event.recording_uuid !== 'string') return false;
  const live = readLiveNotes(event.live_notes);
  if (!live) return false;
  const current = held.get(event.recording_uuid);
  const notes = readFinishedNotes(event.notes);
  // After Stop the live notes stop moving, while an edit of the notes or a
  // task added from them is sent again at the same version: finished notes
  // at the same version are kept, the newest arrival winning.
  if (current && (current.live.version > live.version || (current.live.version === live.version && !notes))) return false;
  held.set(event.recording_uuid, { live, notes: notes ?? current?.notes ?? null });
  for (const listener of listeners) listener();
  return true;
}

/** The newer of two sets of live notes; either may be missing. */
export function pickNewer(a: RecordingLiveNotes | null | undefined, b: RecordingLiveNotes | null | undefined): RecordingLiveNotes | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return b.version > a.version ? b : a;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * What a recording's message shows: the newer live notes of the message and
 * the broadcast, and the finished notes from whichever has them.
 */
export function useRecordingNotes(
  recordingUuid: string,
  fromMessage: { live_notes?: RecordingLiveNotes | null; notes?: RecordingNotes | null },
): { live: RecordingLiveNotes | null; notes: RecordingNotes | null } {
  const broadcast = useSyncExternalStore(
    subscribe,
    () => held.get(recordingUuid) ?? null,
    () => null,
  );
  return {
    live: pickNewer(fromMessage.live_notes, broadcast?.live),
    notes: newerFinishedNotes(
      { notes: fromMessage.notes ?? null, version: fromMessage.live_notes?.version ?? null },
      { notes: broadcast?.notes ?? null, version: broadcast?.live.version ?? null },
    ),
  };
}

interface VersionedNotes {
  notes: RecordingNotes | null;
  /** The live notes' version that came with them; every notes update after Stop raises it too. */
  version: number | null;
}

/**
 * The finished notes to show, from the message and the broadcast.
 *
 * The higher version wins: an edit of the notes, a task added from them, or
 * an answered suggestion each raise it (Backend, 12 December 2026). At the
 * same version the broadcast wins (it arrived after the message was read),
 * unless the message carries a later edit (`edited_at`). The broadcast is one
 * payload for every member, so its `can_edit` is always false: the reader's
 * own comes from the message.
 */
export function newerFinishedNotes(message: VersionedNotes, broadcast: VersionedNotes): RecordingNotes | null {
  const fromMessage = message.notes;
  if (!broadcast.notes) return fromMessage;
  if (!fromMessage) return broadcast.notes;
  if ((message.version ?? -1) > (broadcast.version ?? -1)) return fromMessage;
  const messageEdit = fromMessage.note?.edited_at ?? null;
  const broadcastEdit = broadcast.notes.note?.edited_at ?? null;
  if (message.version === broadcast.version && messageEdit && (!broadcastEdit || messageEdit > broadcastEdit)) return fromMessage;
  return withReadersRight(broadcast.notes, fromMessage);
}

/** The broadcast's notes with the reader's own `can_edit` from the message. */
function withReadersRight(broadcast: RecordingNotes, fromMessage: RecordingNotes): RecordingNotes {
  const note = broadcast.note && fromMessage.note ? { ...broadcast.note, can_edit: fromMessage.note.can_edit } : broadcast.note;
  return note === broadcast.note ? broadcast : { ...broadcast, note };
}

/**
 * Whether a recording's message is drawn as notes: its own metadata says so,
 * or live notes for its recording have arrived. A chat's message posted at
 * Start can carry no stage and no notes yet (Backend, 10 December 2026), so
 * the first live update is what turns its card into the notes.
 */
export function drawsAsNotes(recording: RecordingMessageMeta | null | undefined): boolean {
  if (!recording) return false;
  return held.has(recording.recording_uuid) || isNotesMessage(recording);
}

/** `drawsAsNotes` for a row: it moves when live notes for the recording arrive. */
export function useDrawsAsNotes(recording: RecordingMessageMeta | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => drawsAsNotes(recording),
    () => isNotesMessage(recording),
  );
}

/** Tests only: start from nothing. */
export function clearLiveNotes() {
  held.clear();
}

/** Tests only: what is held for a recording. */
export function heldNotesFor(recordingUuid: string): HeldNotes | null {
  return held.get(recordingUuid) ?? null;
}
