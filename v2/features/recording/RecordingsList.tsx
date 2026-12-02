'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, Mic, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { recordingsApi } from '@/lib/api/recordings';
import { cn } from '@/lib/utils';
import type { Recording, RecordingListPage } from '@/types/recording';
import { useOpenFileInNewTab } from '@/v2/features/channels/feed/use-file-url';
import { formatEntryDate } from '@/v2/features/folders/file-list/entry-look';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { extractApiError } from '@/lib/utils/api-error';
import { clock } from './recording-model';
import { onRecordingUpdated } from './recording-events';
import {
  failedLine,
  finishedNow,
  NOT_RECORDED_LINE,
  notRecorded,
  withoutRecording,
  withRecording,
  withStage,
  type RecordingPages,
} from './recordings-list-model';
import { RecordingControls, useRecordingAudio } from './recording-player';

const PAGE_SIZE = 20;

/** The person's recordings, newest first (GET /recordings). */
export const recordingsListQuery = {
  queryKey: ['recordings', 'list'] as const,
  queryFn: ({ pageParam }: { pageParam: number }): Promise<RecordingListPage> =>
    recordingsApi.list({ page: pageParam, per_page: PAGE_SIZE }),
  initialPageParam: 1,
  getNextPageParam: (last: RecordingListPage | undefined) =>
    last && last.pagination.current_page < last.pagination.last_page ? last.pagination.current_page + 1 : undefined,
};

/** Where a recording was made, as its row's link says it. */
function whereLine(recording: Recording): string | null {
  if (!recording.target) return null;
  return `${recording.target.type === 'space' ? 'Space' : 'Chat'}: ${recording.target.name}`;
}

/** A recording that can be played: finished, with its audio kept. */
function playable(recording: Recording): boolean {
  return recording.stage === 'done' && recording.audio_file !== null;
}

/** Still being finished, or failed: said on the row instead of the transcript. */
function stageWord(recording: Recording): string | null {
  if (recording.stage === 'done') return null;
  if (notRecorded(recording)) return NOT_RECORDED_LINE;
  if (recording.stage === 'failed') return failedLine(recording);
  return 'Finishing';
}

function TranscriptButton({ recording }: { recording: Recording }) {
  const openInTab = useOpenFileInNewTab();
  const file = recording.transcript_file;
  if (!file) return null;
  const speakers = recording.speaker_count;
  return (
    <button
      type="button"
      onClick={() => (openInTab.ready ? openInTab.save() : openInTab.open(file.id, { name: file.name }))}
      disabled={openInTab.opening}
      className={cn(
        'v2-interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary',
        FOCUS_RING,
      )}
    >
      <FileText aria-hidden className="size-3.5 text-blue-600 dark:text-blue-400" />
      {openInTab.opening ? 'Opening…' : openInTab.ready ? 'Save transcript' : 'Transcript'}
      {/* On a phone the button stays (Arthur, thread 04425e8e); the speaker count makes room. */}
      {speakers ? <span className="hidden text-muted-foreground sm:inline">· {speakers === 1 ? '1 speaker' : `${speakers} speakers`}</span> : null}
    </button>
  );
}

/**
 * Try again on a failed recording (Arthur, 30 November 2026: his 21-minute
 * meeting failed to transcribe after he had closed the recorder, and nothing
 * left on screen could try again). The same retry the recorder's own card
 * offers (POST /recordings/{uuid}/retry). The list holds only the person's
 * own recordings, and the server lets only the owner retry. The audio is never
 * lost, so trying again is always safe.
 */
function RetryButton({ recording }: { recording: Recording }) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => recordingsApi.retry(recording.uuid),
    onSuccess: (answer) => {
      const updated = answer.data;
      if (updated) queryClient.setQueryData(recordingsListQuery.queryKey, (pages: Parameters<typeof withRecording>[0]) => withRecording(pages, updated));
    },
  });
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => retry.mutate()}
        disabled={retry.isPending}
        className={cn(
          'v2-interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-60',
          FOCUS_RING,
        )}
      >
        {retry.isPending ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <RotateCcw aria-hidden className="size-3.5" />
        )}
        {retry.isPending ? 'Trying again…' : 'Try again'}
      </button>
      {retry.isError ? (
        <span role="alert" className="max-w-56 text-right text-xs text-destructive">
          {extractApiError(retry.error).message || 'It failed again. Try again later.'}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Remove a recording no sound reached (Arthur's choice 2, 2 December 2026,
 * thread 1819cd6d). There is nothing in it to keep, so there is no confirm
 * step. DELETE /recordings/{uuid}; a 404 means it is already gone, so the row
 * goes then too.
 */
function RemoveButton({ recording }: { recording: Recording }) {
  const queryClient = useQueryClient();
  const drop = () => queryClient.setQueryData(recordingsListQuery.queryKey, (pages: RecordingPages) => withoutRecording(pages, recording.uuid));
  const remove = useMutation({
    mutationFn: () => recordingsApi.remove(recording.uuid),
    onSuccess: drop,
    onError: (error) => {
      if (extractApiError(error).status === 404) drop();
    },
  });
  const problem = remove.isError ? extractApiError(remove.error) : null;
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => remove.mutate()}
        disabled={remove.isPending}
        className={cn(
          'v2-interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-60',
          FOCUS_RING,
        )}
      >
        {remove.isPending ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <Trash2 aria-hidden className="size-3.5" />
        )}
        {remove.isPending ? 'Removing…' : 'Remove'}
      </button>
      {problem && problem.status !== 404 ? (
        <span role="alert" className="max-w-56 text-right text-xs text-destructive">
          {problem.message || 'It could not be removed. Try again later.'}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The Files page's Recordings tab (thread ac47b1df; the design Stay OK'd on
 * 20 November 2026). One row per recording, not one per file: its title,
 * length, where it was recorded (a link there), its transcript and its date.
 */
export function RecordingsList({ now }: { now: number }) {
  const list = useInfiniteQuery(recordingsListQuery);
  // One player for the list: a row's tap loads and plays it, another row's moves it there.
  const player = useRecordingAudio();
  const rows = list.data?.pages.flatMap((page) => page?.data ?? []) ?? [];
  // A recording moving on (after Stop, or after Try again) moves its row, with no
  // reload. One that has just finished has a new transcript, which the broadcast
  // does not carry, so the list is read again once to show its Transcript button.
  const queryClient = useQueryClient();
  useEffect(
    () =>
      onRecordingUpdated((event) => {
        const before = queryClient.getQueryData<RecordingPages>(recordingsListQuery.queryKey);
        queryClient.setQueryData(recordingsListQuery.queryKey, (pages: RecordingPages) => withStage(pages, event));
        if (finishedNow(before, event)) void queryClient.invalidateQueries({ queryKey: recordingsListQuery.queryKey });
      }),
    [queryClient],
  );

  if (list.isPending) {
    return (
      <ul aria-busy className="mt-1 flex flex-col gap-3 py-3">
        {[0, 1, 2].map((key) => (
          <li key={key} className="flex items-center gap-3.5">
            <Skeleton className="size-10 rounded-xl" />
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (list.isError) {
    return (
      <div className="flex flex-col items-start gap-2 py-6 text-sm text-muted-foreground">
        Your recordings didn&rsquo;t load.
        <Button type="button" size="sm" variant="outline" onClick={() => void list.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Mic className="size-5" />
        </span>
        <p className="text-sm font-medium text-foreground">No recordings yet</p>
        <p className="max-w-xs text-[13px] text-muted-foreground">Record a meeting with the microphone beside Send in a chat. It appears here with its transcript.</p>
      </div>
    );
  }

  return (
    <>
      {player.element}
      <ul className="mt-1 flex flex-col divide-y divide-border/50">
        {rows.map((recording) => {
          const where = whereLine(recording);
          const stage = stageWord(recording);
          const details = [recording.duration_seconds !== null ? clock(recording.duration_seconds) : null, stage].filter(Boolean).join(' · ');
          const empty = notRecorded(recording);
          const canPlay = playable(recording);
          const open = player.current === recording.uuid;
          const nowPlaying = open && player.playing;
          const play = () => void player.toggle(recording.uuid, async () => (await recordingsApi.get(recording.uuid)).data?.audio_url);
          return (
            <li key={recording.uuid} className="flex flex-col gap-2.5 py-3">
              <div className="flex items-center gap-3.5">
                {/* A tap plays it (Arthur, 1 December 2026: it used to go to the Space). */}
                <button
                  type="button"
                  onClick={play}
                  disabled={!canPlay}
                  aria-label={`${nowPlaying ? 'Pause' : 'Play'} ${recording.title}`}
                  aria-expanded={open}
                  className={cn('v2-interactive flex min-w-0 flex-1 items-center gap-3.5 rounded-md text-left disabled:cursor-default', FOCUS_RING)}
                >
                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    {open && player.loading ? (
                      <Loader2 className="size-[18px] animate-spin motion-reduce:animate-none" />
                    ) : nowPlaying ? (
                      <Pause className="size-[18px] fill-current" />
                    ) : canPlay ? (
                      <Play className="size-[18px] translate-x-px fill-current" />
                    ) : (
                      <Mic className="size-[18px]" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] leading-snug font-medium text-foreground">{recording.title}</span>
                    {/* "Not recorded" is the whole message, so on a phone it wraps instead of being cut. */}
                    <span
                      className={cn(
                        'text-[13px] leading-snug',
                        empty ? 'line-clamp-2' : 'truncate',
                        recording.stage === 'failed' && !empty ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {details}
                    </span>
                  </span>
                </button>
                <TranscriptButton recording={recording} />
                {empty ? (
                  <RemoveButton recording={recording} />
                ) : recording.stage === 'failed' ? (
                  <RetryButton recording={recording} />
                ) : null}
                <span className="hidden w-20 shrink-0 text-right text-[13px] text-muted-foreground md:block">{formatEntryDate(recording.created_at, now)}</span>
              </div>
              {where && recording.target ? (
                <Link
                  href={recording.target.url}
                  className={cn('ml-[3.375rem] self-start truncate text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline', FOCUS_RING)}
                >
                  {where}
                </Link>
              ) : null}
              {open ? (
                <RecordingControls
                  player={player}
                  recordingKey={recording.uuid}
                  title={recording.title}
                  durationSeconds={recording.duration_seconds ?? 0}
                  onToggle={play}
                  className="ml-[3.375rem]"
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {list.hasNextPage ? (
        <div className="flex justify-center py-4">
          <Button type="button" size="sm" variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : null}
            Load more
          </Button>
        </div>
      ) : null}
    </>
  );
}
