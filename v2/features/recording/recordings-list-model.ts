import type { InfiniteData } from '@tanstack/react-query';
import type { Recording, RecordingListPage, RecordingUpdatedEvent } from '@/types/recording';

/**
 * The Files page's recordings list, kept current in place (no refetch):
 * a retried recording takes the server's answer, and a `.recording.updated`
 * broadcast moves its row's stage. Pure, so it is tested.
 */
export type RecordingPages = InfiniteData<RecordingListPage | undefined, number> | undefined;
type Pages = RecordingPages;

function mapRows(pages: Pages, change: (row: Recording) => Recording): Pages {
  if (!pages) return pages;
  let changed = false;
  const next = pages.pages.map((page) => {
    if (!page) return page;
    const rows = page.data.map((row) => {
      const updated = change(row);
      if (updated !== row) changed = true;
      return updated;
    });
    return changed ? { ...page, data: rows } : page;
  });
  return changed ? { ...pages, pages: next } : pages;
}

/** The server's answer to a retry replaces that recording's row. */
export function withRecording(pages: Pages, recording: Recording): Pages {
  return mapRows(pages, (row) => (row.uuid === recording.uuid ? { ...row, ...recording } : row));
}

/** A broadcast stage moves that recording's row; any other row stays as it is. */
export function withStage(pages: Pages, event: RecordingUpdatedEvent): Pages {
  return mapRows(pages, (row) =>
    row.uuid === event.uuid && (row.stage !== event.stage || row.error !== event.error) ? { ...row, stage: event.stage, error: event.error } : row,
  );
}

/**
 * A broadcast that takes a listed recording to done for the first time. Its
 * transcript file is new, and the broadcast carries only the stage, so the
 * list is read again once (Lucy's live check, 1 December 2026: after Try
 * again the row said done, but the Transcript button came only on a reload).
 */
export function finishedNow(pages: Pages, event: RecordingUpdatedEvent): boolean {
  if (event.stage !== 'done' || !pages) return false;
  return pages.pages.some((page) => page?.data.some((row) => row.uuid === event.uuid && row.stage !== 'done') ?? false);
}

/**
 * A recording no sound ever reached (Arthur's choice 2, 2 December 2026,
 * thread 1819cd6d; Lucy's recording a61e43e5 was one): it failed joining its
 * pieces and has no audio file. Try again cannot help it, so its row offers
 * Remove. A join that failed with audio on the server is not this one: Try
 * again can still save that.
 */
export function notRecorded(recording: Pick<Recording, 'stage' | 'failed_step' | 'audio_file'>): boolean {
  return recording.stage === 'failed' && recording.failed_step === 'join' && recording.audio_file === null;
}

export const NOT_RECORDED_LINE = 'Not recorded: no sound reached Lawexa';

/** A removed recording leaves the list, and the list's total drops by one. */
export function withoutRecording(pages: Pages, uuid: string): Pages {
  if (!pages) return pages;
  let changed = false;
  const next = pages.pages.map((page) => {
    if (!page || !page.data.some((row) => row.uuid === uuid)) return page;
    changed = true;
    return {
      ...page,
      data: page.data.filter((row) => row.uuid !== uuid),
      pagination: { ...page.pagination, total: Math.max(0, page.pagination.total - 1) },
    };
  });
  return changed ? { ...pages, pages: next } : pages;
}

/** What a row says when its recording failed: the server's sentence, else a plain line. */
export function failedLine(recording: Pick<Recording, 'error'>): string {
  return recording.error?.trim() ? recording.error.trim() : 'Finishing failed';
}
