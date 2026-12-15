'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2, Mic, NotebookText, Pause, Play } from 'lucide-react';

import { recordingsApi } from '@/lib/api/recordings';
import { cn } from '@/lib/utils';
import { CollabEmpty } from '@/v2/features/collab/kit/CollabEmpty';
import { collabAccessState } from '@/v2/features/collab/model';
import { formatEntryDate } from '@/v2/features/folders/file-list/entry-look';
import { RecordingControls, useRecordingAudio } from '@/v2/features/recording/recording-player';
import { useV2Session } from '@/v2/runtime/session-context';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { PagedContent } from '../content/paged-content';
import { uniqueRowsById } from '../../model';
import { spacesQueries } from '../../queries';
import { spaceNoteRow } from './space-notes-rows';

/**
 * SpaceNotesPanel — the Notes pill (Arthur's option 1, 15 December 2026,
 * thread 04425e8e): every Note Taker note from the Space's channels and
 * threads, newest recording first. The server lists only the notes this
 * reader may read, so a private channel they are not in shows nothing.
 *
 * A row is the note: its title and the start of its text open the note. The
 * tile on its left plays the recording it was written from, in place, with
 * the Files › Recordings player (one player for the list; another row's Play
 * moves it there). The line under the row says where it was recorded and
 * opens that channel at the recording's message.
 */
export function SpaceNotesPanel({ spaceUuid }: { spaceUuid: string }) {
  const session = useV2Session();
  const query = useInfiniteQuery({
    ...spacesQueries.recordingNotes(spaceUuid, { viewerId: session.userId }),
    enabled: collabAccessState(session) === 'eligible',
  });
  const pages = query.data?.pages;
  const entries = useMemo(
    () => (pages ? uniqueRowsById(pages, (entry) => `${entry.note.id}:${entry.recording.uuid}`) : []),
    [pages],
  );
  const player = useRecordingAudio();
  // Captured once, so no clock read runs in render (React Compiler purity).
  const [now] = useState(() => Date.now());

  return (
    <PagedContent
      tab="notes"
      query={query}
      count={entries.length}
      empty={
        <CollabEmpty
          icon={NotebookText}
          title="No notes yet"
          description="When someone records a meeting in this space's channels, the Note Taker's notes show here."
        />
      }
    >
      {player.element}
      <ul className="flex flex-col divide-y divide-border/50">
        {entries.map((entry) => {
          const row = spaceNoteRow(entry);
          const uuid = entry.recording.uuid;
          const open = player.current === uuid;
          const nowPlaying = open && player.playing;
          const play = () => void player.toggle(uuid, async () => (await recordingsApi.get(uuid)).data?.audio_url);
          return (
            <li key={row.key} className="flex flex-col gap-2 py-3">
              <div className="flex items-start gap-3.5">
                <button
                  type="button"
                  onClick={play}
                  disabled={!row.playable}
                  aria-label={row.playable ? `${nowPlaying ? 'Pause' : 'Play'} the recording of ${row.title}` : `No recording to play for ${row.title}`}
                  aria-expanded={row.playable ? open : undefined}
                  className={cn(
                    'v2-interactive flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors hover:bg-primary/15',
                    'disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground',
                    FOCUS_RING,
                  )}
                >
                  {open && player.loading ? (
                    <Loader2 aria-hidden className="size-[18px] animate-spin motion-reduce:animate-none" />
                  ) : nowPlaying ? (
                    <Pause aria-hidden className="size-[18px] fill-current" />
                  ) : row.playable ? (
                    <Play aria-hidden className="size-[18px] translate-x-px fill-current" />
                  ) : (
                    <Mic aria-hidden className="size-[18px]" />
                  )}
                </button>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={row.noteHref} className={cn('group flex min-w-0 flex-col gap-0.5 rounded-md', FOCUS_RING)}>
                    <span className="flex min-w-0 items-baseline gap-3">
                      <span className="min-w-0 flex-1 truncate text-[15px] leading-snug font-medium text-foreground group-hover:underline group-hover:underline-offset-4">
                        {row.title}
                      </span>
                      <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                        {formatEntryDate(entry.recording.created_at, now)}
                      </span>
                    </span>
                    {row.excerpt ? (
                      <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">{row.excerpt}</span>
                    ) : null}
                  </Link>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground tabular-nums">
                    <Link
                      href={row.whereHref}
                      className={cn('max-w-full truncate rounded-sm font-medium text-foreground/80 underline-offset-4 hover:text-foreground hover:underline', FOCUS_RING)}
                    >
                      {row.where}
                    </Link>
                    {/* A phone gives it a line of its own, so no line starts with a dot. */}
                    {row.meta ? (
                      <span className="min-w-0 basis-full truncate sm:basis-auto">
                        <span aria-hidden className="hidden sm:inline">
                          ·{' '}
                        </span>
                        {row.meta}
                      </span>
                    ) : null}
                  </span>
                </div>
              </div>
              {open ? (
                <RecordingControls
                  player={player}
                  recordingKey={uuid}
                  title={entry.recording.title}
                  durationSeconds={entry.recording.duration_seconds ?? 0}
                  onToggle={play}
                  className="ml-[3.375rem]"
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </PagedContent>
  );
}
