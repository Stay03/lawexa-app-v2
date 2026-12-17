import type {
  RecordingActionItem,
  RecordingFileRef,
  RecordingLiveNotes,
  RecordingMessageMeta,
  RecordingNotes,
  RecordingNotesNote,
  RecordingStage,
  RecordingSuggestion,
  RecordingSuggestionKind,
} from '@/types/recording';

const STAGES: readonly RecordingStage[] = ['recording', 'uploading', 'transcribing', 'summarising', 'done', 'failed'];

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);
const lines = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : [];

/** The live notes as the server or the broadcast sends them; null when absent or unreadable. */
export function readLiveNotes(value: unknown): RecordingLiveNotes | null {
  const notes = record(value);
  if (!notes || typeof notes.version !== 'number' || !Number.isFinite(notes.version)) return null;
  return {
    version: notes.version,
    summary: text(notes.summary),
    key_points: lines(notes.key_points),
    decisions: lines(notes.decisions),
    action_items: lines(notes.action_items),
    updated_at: text(notes.updated_at),
  };
}

/** The finished notes after Stop; null until the server has written them (a topic at least). */
export function readFinishedNotes(value: unknown): RecordingNotes | null {
  const notes = record(value);
  if (!notes) return null;
  const topic = text(notes.topic);
  // "No speech recorded" comes with a topic and no summary (Backend, 9 December 2026).
  const summary = text(notes.summary) ?? '';
  if (!topic) return null;
  const actions: RecordingActionItem[] = Array.isArray(notes.action_items)
    ? notes.action_items.flatMap((entry) => {
        // A plain line is an item with no owner.
        if (typeof entry === 'string') return entry.trim() ? [{ owner: null, text: entry }] : [];
        const item = record(entry);
        const line = item ? text(item.text) : null;
        if (!item || !line) return [];
        // Since Add to board (Backend, 12 December 2026): an id, a due date and the board task, when sent.
        const id = text(item.id) ?? (typeof item.id === 'number' ? String(item.id) : null);
        const due = typeof item.due_date === 'string' && DAY.test(item.due_date) ? item.due_date : null;
        const task = record(item.task);
        return [
          {
            owner: text(item.owner),
            text: line,
            ...(id ? { id } : {}),
            ...('due_date' in item ? { due_date: due } : {}),
            ...('task' in item ? { task: task && text(task.uuid) ? { uuid: String(task.uuid), stage: text(task.stage) ?? 'queued' } : null } : {}),
          },
        ];
      })
    : [];
  const suggestions = Array.isArray(notes.suggestions) ? notes.suggestions.flatMap(readSuggestion) : undefined;
  const note = 'note' in notes ? readNotesNote(notes.note) : undefined;
  return {
    topic,
    summary,
    key_points: lines(notes.key_points),
    decisions: lines(notes.decisions),
    action_items: actions,
    ...(suggestions ? { suggestions } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(typeof notes.version === 'number' && Number.isFinite(notes.version) ? { version: notes.version } : {}),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const SUGGESTION_KINDS: readonly RecordingSuggestionKind[] = [
  'lecture_notes',
  'minutes',
  'research_note',
  'legal_opinion',
  'research_issue',
  'draft_document',
];

/** One suggested action; a kind this app does not know, or one with nothing to send, is left out. */
function readSuggestion(value: unknown): RecordingSuggestion[] {
  const entry = record(value);
  if (!entry) return [];
  const id = text(entry.id);
  const label = text(entry.label);
  const prompt = text(entry.prompt);
  const kind = SUGGESTION_KINDS.find((known) => known === entry.kind);
  if (!id || !label || !prompt || !kind) return [];
  const ref = entry.answer_message_ref;
  return [{ id, kind, label, prompt, answer_message_ref: typeof ref === 'number' || (typeof ref === 'string' && ref !== '') ? ref : null }];
}

/** The note the notes are saved as; `null` when there is none (no speech). */
function readNotesNote(value: unknown): RecordingNotesNote | null {
  const note = record(value);
  if (!note || typeof note.id !== 'number' || !text(note.slug)) return null;
  return {
    id: note.id,
    uuid: text(note.uuid) ?? String(note.id),
    slug: String(note.slug),
    can_edit: note.can_edit === true,
    edited_at: text(note.edited_at),
  };
}

/**
 * A recording's message, from the message the server posts for it
 * (`metadata.type` "recording", role user, the person who recorded as author;
 * Backend, 21 November 2026). Null for any other message, or one without its
 * recording's id.
 */
export function readRecordingMeta(metadata: unknown): RecordingMessageMeta | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const meta = metadata as Record<string, unknown>;
  if (meta.type !== 'recording' || typeof meta.recording_uuid !== 'string') return null;
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const file = (value: unknown): RecordingFileRef | null => {
    if (!value || typeof value !== 'object') return null;
    const entry = value as Record<string, unknown>;
    if (typeof entry.id !== 'number' || typeof entry.name !== 'string') return null;
    return {
      id: entry.id,
      name: entry.name,
      size: number(entry.size) ?? 0,
      ...(typeof entry.mime_type === 'string' && { mime_type: entry.mime_type }),
    };
  };
  const stage = STAGES.find((entry) => entry === meta.stage);
  const live = readLiveNotes(meta.live_notes);
  const notes = readFinishedNotes(meta.notes);
  const transcriptNote = readTranscriptNote(meta.transcript_note);
  return {
    recording_uuid: meta.recording_uuid,
    duration_seconds: number(meta.duration_seconds),
    speaker_count: number(meta.speaker_count),
    audio_file: file(meta.audio_file),
    transcript_file: file(meta.transcript_file),
    // Copied only when sent, so a message from before live notes keeps its exact shape.
    ...(stage && { stage }),
    ...(live && { live_notes: live }),
    ...(notes && { notes }),
    ...(transcriptNote && { transcript_note: transcriptNote }),
  };
}

/**
 * The transcript's own note (Backend bb0fa194, Arthur 16 December 2026):
 * `{id, uuid, slug}`, or null for a reader who may not open it. Anything
 * without a slug is no link.
 */
export function readTranscriptNote(value: unknown): RecordingMessageMeta['transcript_note'] {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.slug !== 'string' || entry.slug.trim() === '') return null;
  return {
    slug: entry.slug,
    ...(typeof entry.id === 'number' && { id: entry.id }),
    ...(typeof entry.uuid === 'string' && { uuid: entry.uuid }),
  };
}
