import type { SpaceRecordingNote } from '@/types/collab';
import { clock } from '@/v2/features/recording/recording-model';

/**
 * What one row of a Space's Transcripts pill says and where it goes (item 6,
 * thread 04425e8e; Arthur's changes, 16 December 2026). Pure, so the wording
 * and the target are tested without a screen.
 */
export interface SpaceTranscriptRow {
  key: string;
  /** The meeting or lecture's own title, never "Notes: …". */
  title: string;
  excerpt: string;
  /**
   * The whole row's one link: the final note in the chat (the recording's
   * message in its channel or thread), or the note's own page when no
   * message holds it.
   */
  href: string;
  /** "Ada Obi · 12:04 · 3 speakers": who recorded it, how long, how many spoke. */
  meta: string;
  /** "In General" or "In General › Weekly sync": plain text, the row is the link. */
  where: string;
}

/** The note's title without the "Notes: " the Note Taker puts before the topic. */
export function withoutNotesPrefix(title: string): string {
  return title.replace(/^\s*notes:\s*/i, '').trim();
}

export function spaceTranscriptRow(entry: SpaceRecordingNote): SpaceTranscriptRow {
  const { note, recording, channel, recorded_by: by } = entry;
  const speakers =
    recording.speaker_count && recording.speaker_count > 0
      ? `${recording.speaker_count} ${recording.speaker_count === 1 ? 'speaker' : 'speakers'}`
      : null;
  const meta = [by?.name ?? null, recording.duration_seconds !== null ? clock(recording.duration_seconds) : null, speakers]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  const place = channel.is_thread && channel.parent ? `${channel.parent.name} › ${channel.name}` : channel.name;
  return {
    key: `${note.id}:${recording.uuid}`,
    title: entry.title?.trim() || withoutNotesPrefix(note.title) || recording.title,
    excerpt: note.excerpt.trim(),
    href: recording.message_uuid
      ? `/channels/${encodeURIComponent(channel.uuid)}?m=${encodeURIComponent(recording.message_uuid)}`
      : `/notes/${encodeURIComponent(note.slug)}`,
    meta,
    where: `In ${place}`,
  };
}
