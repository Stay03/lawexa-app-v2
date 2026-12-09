import { useSyncExternalStore } from 'react';

import { readFinishedNotes, readLiveNotes } from '@/lib/utils/recording-meta';
import type { RecordingLiveNotes, RecordingNotes } from '@/types/recording';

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
  if (current && current.live.version >= live.version) return false;
  held.set(event.recording_uuid, { live, notes: readFinishedNotes(event.notes) ?? current?.notes ?? null });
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
    notes: fromMessage.notes ?? broadcast?.notes ?? null,
  };
}

/** Tests only: start from nothing. */
export function clearLiveNotes() {
  held.clear();
}

/** Tests only: what is held for a recording. */
export function heldNotesFor(recordingUuid: string): HeldNotes | null {
  return held.get(recordingUuid) ?? null;
}
