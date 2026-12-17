'use client';

import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { filesQueries } from '@/v2/features/files/queries';
import { readingPollDelay } from '../rows/reading-line';
import { fileReadiness, hasEnded, type WatchedFile } from './files-ready';

/** A file in the message box: its upload, then its id once the upload answers. */
export interface BoxFile {
  uploading: boolean;
  fileId?: number;
}

/**
 * The chat's files as the box counts them: the box's own (an upload with no
 * answer yet has no id to ask about) and the documents of the latest sent
 * message while any of them is still being read; once all have ended they
 * are no longer counted. Each id is asked about with `GET /files/{id}`
 * until its reading ends, at the sent line's pace: 2 s, then half as long
 * again each time, up to 15 s (`readingPollDelay`).
 */
export function useFilesReady(box: readonly BoxFile[], sentIds: readonly number[]): WatchedFile[] {
  const ids = useMemo(() => {
    const all = new Set<number>(sentIds);
    for (const file of box) if (file.fileId !== undefined) all.add(file.fileId);
    return [...all];
  }, [box, sentIds]);

  const facts = useQueries({
    queries: ids.map((id) => ({
      ...filesQueries.detail(id),
      refetchInterval: (query: { state: { data?: { data?: WatchedFile['facts'] }; dataUpdateCount: number } }) =>
        hasEnded(fileReadiness({ facts: query.state.data?.data ?? null }))
          ? (false as const)
          : readingPollDelay(query.state.dataUpdateCount),
    })),
  });

  return useMemo(() => {
    const byId = new Map<number, WatchedFile['facts']>();
    ids.forEach((id, index) => {
      const query = facts[index];
      // A file the reader cannot ask about (403, 404) has nothing to wait for.
      byId.set(id, query?.isError ? { extraction_status: 'done' } : (query?.data?.data ?? null));
    });
    const watched: WatchedFile[] = [];
    for (const file of box) {
      if (file.uploading || file.fileId === undefined) watched.push({ uploading: true });
      else watched.push({ facts: byId.get(file.fileId) ?? null });
    }
    const inBox = new Set(box.map((file) => file.fileId));
    const sent = sentIds.filter((id) => !inBox.has(id)).map((id) => ({ facts: byId.get(id) ?? null }));
    if (sent.some((file) => !hasEnded(fileReadiness(file)))) watched.push(...sent);
    return watched;
  }, [ids, facts, box, sentIds]);
}
