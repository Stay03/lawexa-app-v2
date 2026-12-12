import type { RecordingLiveNotes, RecordingMessageMeta, RecordingNotes } from '@/types/recording';

/** What a recording's message shows (RecordingNotesCard), worked out from its stage and notes. */
export type RecordingNotesView =
  | { kind: 'card' }
  | { kind: 'live'; title: string; subtitle: string | null }
  | { kind: 'writing'; title: string; subtitle: string | null }
  | { kind: 'failed'; title: string; subtitle: string | null; error: string | null }
  | { kind: 'final'; title: string; subtitle: string | null; notes: RecordingNotes };

const minutes = (seconds: number | null) => (seconds ? `${Math.max(1, Math.round(seconds / 60))} min` : null);

/**
 * The finished notes win whenever they are there. Before them the stage says
 * which: listening ("Noted so far"), writing after Stop, or failed. A message
 * from before live notes (no stage, no notes) keeps the recording's card.
 *
 * `moved`: an update for this recording has arrived (`live-notes-store.ts`).
 * A chat's message posted at Start has no stage and no notes, and the update
 * carries none either, so until the message is read again the card says it is
 * listening.
 */
export function recordingNotesView(
  recording: Pick<RecordingMessageMeta, 'stage' | 'duration_seconds' | 'speaker_count'> & { error?: string | null },
  live: RecordingLiveNotes | null,
  notes: RecordingNotes | null,
  moved = false,
): RecordingNotesView {
  if (notes) {
    const speakers = recording.speaker_count ? `${recording.speaker_count} ${recording.speaker_count === 1 ? 'speaker' : 'speakers'}` : null;
    const subtitle = [minutes(recording.duration_seconds), speakers].filter(Boolean).join(' · ') || null;
    return { kind: 'final', title: `Notes: ${notes.topic}`, subtitle, notes };
  }
  const { stage } = recording;
  if (!stage) return live || moved ? { kind: 'live', title: 'Noted so far', subtitle: 'Lawexa is taking notes' } : { kind: 'card' };
  if (stage === 'recording') return { kind: 'live', title: 'Noted so far', subtitle: 'Lawexa is taking notes' };
  if (stage === 'failed') {
    return { kind: 'failed', title: 'Lawexa couldn’t finish these notes', subtitle: null, error: recording.error ?? null };
  }
  return { kind: 'writing', title: 'Lawexa is writing your notes', subtitle: 'Noted so far' };
}

/**
 * A message posted by Take Notes since live notes (it has a stage or notes):
 * drawn as the notes alone, in place of its placeholder text ("Noting this
 * meeting", then "Notes: {topic}"). Older recording messages keep their card.
 */
export function isNotesMessage(recording: RecordingMessageMeta | null | undefined): recording is RecordingMessageMeta {
  return !!recording && (recording.stage !== undefined || !!recording.notes || !!recording.live_notes);
}
