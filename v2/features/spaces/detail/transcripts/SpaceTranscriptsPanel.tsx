'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';

import { cn } from '@/lib/utils';
import { CollabEmpty } from '@/v2/features/collab/kit/CollabEmpty';
import { collabAccessState } from '@/v2/features/collab/model';
import { formatEntryDate } from '@/v2/features/folders/file-list/entry-look';
import { useV2Session } from '@/v2/runtime/session-context';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { PagedContent } from '../content/paged-content';
import { uniqueRowsById } from '../../model';
import { spacesQueries } from '../../queries';
import { spaceTranscriptRow } from './space-transcripts-rows';

/**
 * SpaceTranscriptsPanel — the Transcripts pill (Arthur's option 1, 15
 * December 2026, thread 04425e8e): every Note Taker session from the Space's
 * channels and threads, newest recording first. The server lists only what
 * this reader may read, so a private channel they are not in shows nothing.
 *
 * The list is for finding a session again (Arthur, 16 December 2026): the
 * whole row is one link to the final note in the chat, where the summary, key
 * points, decisions and action items are, and the full transcript opens from
 * there. No playback here; the chat's note keeps its Recording row.
 */
export function SpaceTranscriptsPanel({ spaceUuid }: { spaceUuid: string }) {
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
  // Captured once, so no clock read runs in render (React Compiler purity).
  const [now] = useState(() => Date.now());

  return (
    <PagedContent
      tab="transcripts"
      query={query}
      count={entries.length}
      empty={
        <CollabEmpty
          icon={FileText}
          title="No transcripts yet"
          description="When someone records a meeting or lecture in this space's channels, it shows here."
        />
      }
    >
      <ul className="flex flex-col divide-y divide-border/50">
        {entries.map((entry) => {
          const row = spaceTranscriptRow(entry);
          return (
            <li key={row.key}>
              <Link
                href={row.href}
                className={cn('group -mx-2 flex items-start gap-3.5 rounded-lg px-2 py-3 transition-colors hover:bg-muted/50', FOCUS_RING)}
              >
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <FileText className="size-[18px]" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex min-w-0 items-baseline gap-3">
                    <span className="min-w-0 flex-1 truncate text-[15px] leading-snug font-medium text-foreground group-hover:underline group-hover:underline-offset-4">
                      {row.title}
                    </span>
                    <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                      {formatEntryDate(entry.recording.created_at, now)}
                    </span>
                  </span>
                  {row.excerpt ? <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">{row.excerpt}</span> : null}
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground tabular-nums">
                    <span className="max-w-full truncate font-medium text-foreground/80">{row.where}</span>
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
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </PagedContent>
  );
}
