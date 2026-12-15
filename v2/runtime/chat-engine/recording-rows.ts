import type { RecordingMessageMeta, RecordingStage } from '@/types/recording';

/** How far a recording has gone; `failed` ends it as `done` does. */
const STAGE_RANK: Record<RecordingStage, number> = {
  recording: 0,
  uploading: 1,
  transcribing: 2,
  summarising: 3,
  done: 4,
  failed: 4,
};

const rank = (meta: RecordingMessageMeta) => (meta.stage ? STAGE_RANK[meta.stage] : -1);

/**
 * The server's copy of a Take Notes message's recording, when it is newer
 * than the one on screen (Studio run, 11 December 2026).
 *
 * A chat's Take Notes message is on screen from Start, and the merge after a
 * read only adds rows, so the message kept the meta it was first read with:
 * stage `recording`, no notes, no files. Every move of its notes is a
 * `.recording.notes.updated` that carries no notes (Backend cb99dea6): the
 * live notes about once a minute, then each change after Stop. The chat reads
 * itself again each time, and this takes the newer meta from that read.
 *
 * Returns null when there is nothing to take: no server copy, the same meta,
 * or a copy older than the screen's (a read that left before the screen moved
 * on): an earlier stage, lower finished notes' version, or with no finished
 * notes yet lower live notes' version.
 */
export function laterRecording(
  local: RecordingMessageMeta | undefined,
  server: RecordingMessageMeta | undefined,
): RecordingMessageMeta | null {
  if (!server) return null;
  if (!local) return server;
  if (rank(server) < rank(local)) return null;
  if (local.notes && !server.notes) return null;
  if (local.notes && server.notes && (server.notes.version ?? -1) < (local.notes.version ?? -1)) return null;
  if (!local.notes && !server.notes && (server.live_notes?.version ?? -1) < (local.live_notes?.version ?? -1)) return null;
  return JSON.stringify(server) === JSON.stringify(local) ? null : server;
}
