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
}

/** After Stop: what the server is doing with the recording. */
export type RecordingStage = 'recording' | 'uploading' | 'transcribing' | 'summarising' | 'done' | 'failed';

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

/**
 * What a finished recording turned out to be (Backend 8fbaa1c5, 25 November
 * 2026): `talk` the person spoke to Lawexa and Lawexa acted on it, `meeting`
 * summarised. `null` before Lawexa has read it.
 */
export type RecordingKind = 'talk' | 'meeting';

/**
 * `POST /recordings/{uuid}/summarise` answers 202 (Backend 187b5b8d): the
 * recording, the turn it started and the "Summarise the recording." message.
 * In a Space, Lawexa replies to the card: `execution_id` is its reply's turn
 * or null, and `message_id` is null. With no turn named, the chat finds it by
 * reading its status.
 */
export interface RecordingSummariseStart {
  recording: Recording;
  execution_id: string | null;
  message_id: number | null;
}

/** A speaker who gave their name in the recording; the transcript uses it in place of "Speaker 1". */
export interface RecordingSpeakerName {
  speaker: number;
  name: string;
}

/** A recording, as `GET /recordings/{uuid}`, the list rows and Stop's answer give it. */
export interface Recording {
  uuid: string;
  title: string;
  stage: RecordingStage;
  /** A plain sentence when a step failed. */
  error: string | null;
  duration_seconds: number | null;
  speaker_count: number | null;
  created_at: string;
  target: RecordingTarget | null;
  audio_file: RecordingFileRef | null;
  transcript_file: RecordingFileRef | null;
  /** A short-lived address the audio player can load (an <audio> cannot send the sign-in token). */
  audio_url?: string | null;
  kind?: RecordingKind | null;
  /** Speakers who gave a name; `[]` when none did. */
  speaker_names?: RecordingSpeakerName[];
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

/** On the message the server posts for a finished recording (`metadata.type` "recording"). */
export interface RecordingMessageMeta {
  recording_uuid: string;
  duration_seconds: number | null;
  speaker_count: number | null;
  audio_file: RecordingFileRef | null;
  transcript_file: RecordingFileRef | null;
  /** Voice message or meeting; `null` before it is read, and on a card from an older server. */
  kind: RecordingKind | null;
}
