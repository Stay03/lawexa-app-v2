import { useSyncExternalStore } from 'react';

import type { RecordingMessageMeta, RecordingNotesChange, RecordingNotesUpdatedEvent } from '@/types/recording';
import { isNotesMessage } from './recording-notes-model';

/**
 * Which recordings' notes have moved, from `.recording.notes.updated`
 * (Arthur's spec f1204b64; Backend's contract cb99dea6, 12 December 2026).
 * Backend broadcasts it on the presence channel `channels.{uuid}` in a Space
 * and on the owner's `users.{uuid}` for a chat: about one a minute while
 * people talk, then once for every change after Stop.
 *
 * The event says that the notes moved, never what they are: Reverb caps a
 * message at 10,000 bytes and full notes run far past it. Whoever hears it
 * reads the message again (a Space's `GET /channels/{c}/messages/{m}`, a
 * chat's conversation), and the card draws the notes from the message.
 *
 * What is kept here is only that a recording has moved, which turns a chat's
 * message posted at Start (no stage, no notes yet) into the notes card before
 * the read comes back.
 */
const CHANGES: readonly RecordingNotesChange[] = ['live_notes', 'notes', 'items', 'task_link', 'suggestions'];

const moved = new Set<string>();
const listeners = new Set<() => void>();

/** The event as the server sends it; null when it is not one. A change this app does not know is still a move. */
export function readNotesMoved(payload: unknown): RecordingNotesUpdatedEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const event = payload as Record<string, unknown>;
  const target = event.target && typeof event.target === 'object' ? (event.target as Record<string, unknown>) : null;
  if (typeof event.recording_uuid !== 'string' || !target) return null;
  if (target.type !== 'conversation' && target.type !== 'space') return null;
  if (typeof target.uuid !== 'string') return null;
  // Null while the recording has no message yet: still a move (a chat reads
  // its conversation again), only a Space has no message to read.
  const ref = typeof event.message_ref === 'string' || typeof event.message_ref === 'number' ? event.message_ref : null;
  const change = CHANGES.find((entry) => entry === event.changed);
  return {
    recording_uuid: event.recording_uuid,
    target: {
      type: target.type,
      uuid: target.uuid,
      ...(typeof target.channel_uuid === 'string' && { channel_uuid: target.channel_uuid }),
    },
    message_ref: ref,
    version: typeof event.version === 'number' ? event.version : null,
    note_id: typeof event.note_id === 'number' ? event.note_id : null,
    edited_at: typeof event.edited_at === 'string' ? event.edited_at : null,
    changed: change ?? null,
  };
}

/** Remember that a recording's notes moved. */
export function markNotesMoved(recordingUuid: string): void {
  if (moved.has(recordingUuid)) return;
  moved.add(recordingUuid);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Whether a recording's message is drawn as notes: its own metadata says so,
 * or its notes have moved. A chat's message posted at Start can carry no
 * stage and no notes yet (Backend, 10 December 2026), so the first update is
 * what turns its card into the notes.
 */
export function drawsAsNotes(recording: RecordingMessageMeta | null | undefined): boolean {
  if (!recording) return false;
  return moved.has(recording.recording_uuid) || isNotesMessage(recording);
}

/** `drawsAsNotes` for a row: it moves when the recording's first update arrives. */
export function useDrawsAsNotes(recording: RecordingMessageMeta | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => drawsAsNotes(recording),
    () => isNotesMessage(recording),
  );
}

/** Tests only: start from nothing. */
export function clearNotesMoved() {
  moved.clear();
}
