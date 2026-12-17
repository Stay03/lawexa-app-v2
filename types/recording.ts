/**
 * Recording a meeting (thread ac47b1df; Stay's option C, 20 November 2026;
 * Backend's server half, recorder-voice-server-half.md section 3). Staff only
 * at first (`user.can_record`).
 */

/** Where a recording belongs, and where its card and summary are posted. */
export type RecordingTargetInput =
  | { conversation_uuid: string }
  | { space_uuid: string; channel_uuid: string; thread_uuid?: string };

/** The live transcriber's settings, with a single-use token for it (15 minutes, one use). */
export interface RecordingLiveConfig {
  token: string;
  expires_at: string;
  model_id: string;
  /** Up to 50 names and terms the live transcriber should expect (made by the server at Record). */
  keyterms: string[];
  language_code: string | null;
  /**
   * Whether the live text names speakers (admin setting recording_live_diarize,
   * on by default: Stay chose labels, 21 November 2026). True: the socket asks
   * for labels and each settled line shows its speaker; the moving line never
   * does (labels arrive only after a segment settles). Absent: off.
   */
  diarize?: boolean;
}

/** `POST /recordings`: the new recording, and how to start its live text. */
export interface RecordingStart {
  uuid: string;
  live: RecordingLiveConfig;
  /** The recording's message, posted at Start (f1204b64): a Space channel's message uuid. */
  message_uuid?: string;
  /** The same for a chat: the chat message's id. */
  message_id?: number;
}

/** After Stop: what the server is doing with the recording. */
export type RecordingStage = 'recording' | 'uploading' | 'transcribing' | 'summarising' | 'done' | 'failed';

/**
 * Where a recording's sound comes from (thread 19f0b34d, 3 December 2026):
 * "room", the microphone; "call", a call in another browser tab mixed with
 * the microphone. Sent on POST /recordings; the server reads a missing one as "room".
 */
export type RecordingSource = 'room' | 'call';

export interface RecordingFileRef {
  id: number;
  name: string;
  mime_type?: string;
  size: number;
}

export interface RecordingTarget {
  type: 'conversation' | 'space';
  uuid: string;
  name: string;
  /** The app address of the chat or the Space thread. */
  url: string;
}

/** A recording, as `GET /recordings/{uuid}`, the list rows and Stop's answer give it. */
export interface Recording {
  uuid: string;
  title: string;
  stage: RecordingStage;
  /** A plain sentence when a step failed. */
  error: string | null;
  /**
   * The step that failed ("join", "transcribe", ...), null unless stage is
   * "failed". A failed "join" with no audio file means no sound ever reached
   * the server (Arthur's choice 2, 2 December 2026, thread 1819cd6d).
   */
  failed_step?: string | null;
  duration_seconds: number | null;
  speaker_count: number | null;
  created_at: string;
  target: RecordingTarget | null;
  audio_file: RecordingFileRef | null;
  transcript_file: RecordingFileRef | null;
  /** A short-lived address the audio player can load (an <audio> cannot send the sign-in token). */
  audio_url?: string | null;
}

/** `GET /recordings`: one page of the person's recordings, newest first. */
export interface RecordingListPage {
  success: boolean;
  message: string;
  data: Recording[];
  pagination: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
}

/** `users.{uuid}` → `.recording.updated`: a recording moved a stage after Stop. */
export interface RecordingUpdatedEvent {
  uuid: string;
  stage: RecordingStage;
  error: string | null;
}

/**
 * What Lawexa has noted while it listens (Arthur's spec f1204b64, 9 December
 * 2026): a running summary and lists, with no speaker names while live.
 * Each update is the whole set, numbered by `version`.
 */
export interface RecordingLiveNotes {
  version: number;
  summary: string | null;
  key_points: string[];
  decisions: string[];
  action_items: string[];
  updated_at: string | null;
}

/** One action item in the finished notes; `owner` is who it falls to, when the notes name one. */
export interface RecordingActionItem {
  /** Stable across edits of the notes; absent from servers before Add to board. */
  id?: string;
  owner: string | null;
  text: string;
  /** The date it is due by ("by Friday" said aloud becomes that date), `YYYY-MM-DD`. */
  due_date?: string | null;
  /** The Space board task made from this item, once someone added it. */
  task?: { uuid: string; stage: string } | null;
}

/** What Lawexa can do next from the notes (Arthur, thread e425b882, 11 December 2026). */
export type RecordingSuggestionKind =
  | 'lecture_notes'
  | 'minutes'
  | 'research_note'
  | 'legal_opinion'
  | 'research_issue'
  | 'draft_document';

/**
 * One suggested action under the notes. Tapping it sends `prompt` as the
 * user's own message; once Lawexa answered, `answer_message_ref` names that
 * answer (its id in a chat, its uuid in a Space channel, as `message_ref`), and the suggestion shows as done but can run again.
 */
export interface RecordingSuggestion {
  id: string;
  kind: RecordingSuggestionKind;
  label: string;
  prompt: string;
  answer_message_ref: string | number | null;
}

/**
 * Sent with a suggestion's message (`recording_suggestion` on `POST /chat` and
 * `POST /channels/{channel}/messages`, Backend 12 December 2026), so the server
 * can name Lawexa's answer on the suggestion (`answer_message_ref`).
 */
export interface RecordingSuggestionLink {
  recording_uuid: string;
  suggestion_id: string;
}

/** The note the finished notes are saved as: tapping the notes opens it in the note editor. */
export interface RecordingNotesNote {
  /** The note's id: what the note editor saves to (`PUT /notes/{id}`). */
  id: number;
  /** The id as a string (notes have no uuid of their own; Backend, 12 December 2026). */
  uuid: string;
  slug: string;
  /**
   * The recorder (while they can see the recording), and in a Space its Owner
   * and Contributors. Per reader: true only on the message and the note
   * record; the shared broadcast always says false.
   */
  can_edit: boolean;
  /** When someone last changed Lawexa's notes; `null` while they are Lawexa's own. */
  edited_at: string | null;
}

/** The finished notes after Stop: shown as "Notes: {topic}". */
export interface RecordingNotes {
  topic: string;
  summary: string;
  key_points: string[];
  decisions: string[];
  action_items: RecordingActionItem[];
  /** 0 to 4 (the server keeps only valid ones, never invents any); absent from servers before suggestions. */
  suggestions?: RecordingSuggestion[];
  /** Absent from servers before notes were saved as notes. */
  note?: RecordingNotesNote | null;
  /**
   * Raised by 1 on every change after Stop (an edit read back, a task set or
   * its stage synced, an answer linked), in the message and the broadcast
   * alike, so the higher one is the newer (Backend 6259e844). Absent from
   * servers before.
   */
  version?: number;
}

/** What moved, in `.recording.notes.updated`'s `changed` (Backend cb99dea6). */
export type RecordingNotesChange = 'live_notes' | 'notes' | 'items' | 'task_link' | 'suggestions';

/**
 * `.recording.notes.updated` (RecordingNotesUpdated), on the chat owner's or
 * the Space channel's realtime channel: a recording's notes moved. It carries
 * no notes (Reverb's 10,000-byte cap, Backend cb99dea6); the app reads the
 * message again.
 */
export interface RecordingNotesUpdatedEvent {
  recording_uuid: string;
  target: { type: 'conversation' | 'space'; uuid: string; channel_uuid?: string };
  /** The message's uuid in a Space channel, its id in a chat; null while the recording has no message yet (RecordingNotesUpdated::for). */
  message_ref: string | number | null;
  version: number | null;
  /** The notes note; null before Stop. */
  note_id: number | null;
  edited_at: string | null;
  /** Null for a change this app does not know yet; it is still read as a move. */
  changed: RecordingNotesChange | null;
}

/**
 * On the message the server posts for a recording (`metadata.type`
 * "recording"). Since f1204b64 it is posted at Start and fills in: live notes
 * while listening, the finished notes and files after Stop.
 */
export interface RecordingMessageMeta {
  recording_uuid: string;
  duration_seconds: number | null;
  speaker_count: number | null;
  audio_file: RecordingFileRef | null;
  transcript_file: RecordingFileRef | null;
  /**
   * The full transcript as a Lawexa note, which opens in the Note view with
   * its export and download (Arthur, 16 December 2026, thread 04425e8e).
   * `null` or absent for a recording without one: the Word file stays.
   */
  transcript_note?: { id?: number; uuid?: string; slug: string } | null;
  /** Absent on messages from before f1204b64, which were posted only when done. */
  stage?: RecordingStage;
  live_notes?: RecordingLiveNotes | null;
  notes?: RecordingNotes | null;
}
