import type { SpaceRecordingNote } from '@/types/collab';
import { clock } from '@/v2/features/recording/recording-model';

/**
 * What one row of a Space's Notes pill says (item 6, thread 04425e8e): the
 * note it opens, the line under it, and where it was recorded. Pure, so the
 * wording is tested without a screen.
 */
export interface SpaceNoteRow {
  key: string;
  title: string;
  excerpt: string;
  /** The note's own page. */
  noteHref: string;
  /** "Ada Obi · 12:04 · 3 speakers": who recorded it, how long, how many spoke. */
  meta: string;
  /** "In General" or "In General › Weekly sync": the channel or thread it was recorded in. */
  where: string;
  /** The recording's message in that channel, or the channel itself when the message is gone. */
  whereHref: string;
  playable: boolean;
}

export function spaceNoteRow(entry: SpaceRecordingNote): SpaceNoteRow {
  const { note, recording, channel, recorded_by: by } = entry;
  const speakers =
    recording.speaker_count && recording.speaker_count > 0
      ? `${recording.speaker_count} ${recording.speaker_count === 1 ? 'speaker' : 'speakers'}`
      : null;
  const meta = [by?.name ?? null, recording.duration_seconds !== null ? clock(recording.duration_seconds) : null, speakers]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  const place = channel.is_thread && channel.parent ? `${channel.parent.name} › ${channel.name}` : channel.name;
  const channelPath = `/channels/${encodeURIComponent(channel.uuid)}`;
  return {
    key: `${note.id}:${recording.uuid}`,
    title: note.title.trim() || recording.title,
    excerpt: note.excerpt.trim(),
    noteHref: `/notes/${note.slug}`,
    meta,
    where: `In ${place}`,
    whereHref: recording.message_uuid ? `${channelPath}?m=${encodeURIComponent(recording.message_uuid)}` : channelPath,
    playable: recording.has_audio,
  };
}
