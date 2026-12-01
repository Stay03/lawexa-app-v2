import type { InfiniteData } from '@tanstack/react-query';
import type { Recording, RecordingListPage, RecordingUpdatedEvent } from '@/types/recording';

/**
 * The Files page's recordings list, kept current in place (no refetch):
 * a retried recording takes the server's answer, and a `.recording.updated`
 * broadcast moves its row's stage. Pure, so it is tested.
 */
type Pages = InfiniteData<RecordingListPage | undefined, number> | undefined;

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

/** What a row says when its recording failed: the server's sentence, else a plain line. */
export function failedLine(recording: Pick<Recording, 'error'>): string {
  return recording.error?.trim() ? recording.error.trim() : 'Finishing failed';
}
