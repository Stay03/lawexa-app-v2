import type { MessageAttachment } from '@/types/chat';
import type { UserFile } from '@/types/file';
import { isPictureAttachment } from '../../attachment-rules';

/**
 * files ready — how far the server has got with the files in a chat, as one
 * line by the message box, and the question asked when the person sends
 * before every file is read (Stay's yes, thread bd9191af, 17 December 2026;
 * techlead's spec c240f9cb).
 *
 * A file's facts come from `GET /files/{id}`. A file has ended when the
 * server will not read any more of it: read, nothing to read, or refused.
 * Every other state is "still being read", the upload included.
 *
 *   uploading  the box's upload has not answered, or `upload_status` pending
 *   reading    `extraction_status` pending, or a scan's `ocr_status` pending
 *   ready      read (`done`), or no text to read (`empty`, `skipped`)
 *   failed     `upload_status` or `extraction_status` failed
 *
 * A server without `extraction_status` is taken as ready: it has no reading
 * to wait for, and a line that never ends would be worse.
 *
 * No React, so node:test reads it.
 */

/** A send's answer to "Go ahead with what is ready, or wait?" (thread bd9191af). */
export interface FilesSendChoice {
  /** "Go ahead": the answer uses the files read so far and does not wait for the rest. */
  proceedWithReadyFiles?: boolean;
}

export type FileReadiness = 'uploading' | 'reading' | 'ready' | 'failed';

export type FileFacts = Pick<
  UserFile,
  | 'upload_status'
  | 'extraction_status'
  | 'ocr_status'
  | 'pages_read'
  | 'page_count'
  | 'scanned_pages'
  | 'ocr_pages_read'
>;

/** One file in the chat: the facts as last read, or none yet. */
export interface WatchedFile {
  /** The box's own upload has not answered yet: there is no file id to ask about. */
  uploading?: boolean;
  facts?: Partial<FileFacts> | null;
}

export function fileReadiness(file: WatchedFile): FileReadiness {
  if (file.uploading) return 'uploading';
  const facts = file.facts;
  // Not read yet: still being read until the first answer says otherwise.
  if (!facts) return 'reading';
  if (facts.upload_status === 'failed') return 'failed';
  if (facts.upload_status === 'pending') return 'uploading';
  switch (facts.extraction_status) {
    case 'pending':
      return 'reading';
    case 'failed':
      return 'failed';
    case 'done':
    case 'empty':
    case 'skipped':
      // A scan's pages, or a mixed PDF's scanned ones, are read as pictures after.
      return facts.ocr_status === 'pending' ? 'reading' : 'ready';
    default:
      return 'ready';
  }
}

export function hasEnded(state: FileReadiness): boolean {
  return state === 'ready' || state === 'failed';
}

function wholeNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

/**
 * The page being read in one file, as "page 2 of 6": the typed pages while
 * the text is read, then the scanned pages while they are. Null when the
 * server gives no counts.
 */
export function pageBeingRead(facts: Partial<FileFacts> | null | undefined): { page: number; of: number } | null {
  if (!facts) return null;
  const scanning = facts.extraction_status !== 'pending' && facts.ocr_status === 'pending';
  const read = wholeNumber(scanning ? facts.ocr_pages_read : facts.pages_read);
  const total = wholeNumber(scanning ? facts.scanned_pages : facts.page_count);
  if (read === null || total === null || total === 0) return null;
  return { page: Math.min(read + 1, total), of: total };
}

export interface FilesProgress {
  total: number;
  ready: number;
  failed: number;
  /** Uploading or being read. */
  pending: number;
  uploading: number;
}

export function filesProgress(files: readonly WatchedFile[]): FilesProgress {
  const progress: FilesProgress = { total: files.length, ready: 0, failed: 0, pending: 0, uploading: 0 };
  for (const file of files) {
    const state = fileReadiness(file);
    if (state === 'ready') progress.ready += 1;
    else if (state === 'failed') progress.failed += 1;
    else {
      progress.pending += 1;
      if (state === 'uploading') progress.uploading += 1;
    }
  }
  return progress;
}

const count = (n: number) => n.toLocaleString('en-GB');
const files = (n: number) => (n === 1 ? 'file' : 'files');

/**
 * The line by the message box, e.g. "4 of 6 files ready · reading page 2 of
 * 6". Null when no file is uploading or being read: the line goes.
 */
export function filesProgressLine(watched: readonly WatchedFile[]): string | null {
  const progress = filesProgress(watched);
  if (progress.pending === 0) return null;
  const head = `${count(progress.ready)} of ${count(progress.total)} ${files(progress.total)} ready`;
  const reading = watched.find((file) => fileReadiness(file) === 'reading' && pageBeingRead(file.facts));
  const page = reading ? pageBeingRead(reading.facts) : null;
  if (page) return `${head} · reading page ${count(page.page)} of ${count(page.of)}`;
  if (progress.uploading > 0 && progress.uploading === progress.pending) return `${head} · uploading`;
  return `${head} · reading`;
}

/** The question asked when the person sends before every file is read. */
export function stillReadingQuestion(progress: FilesProgress): string {
  const verb = progress.pending === 1 ? 'is' : 'are';
  return `${count(progress.pending)} of ${count(progress.total)} ${files(progress.total)} ${verb} still being read. Go ahead with what is ready, or wait?`;
}

/**
 * The documents sent with the chat's latest user message that carries any
 * (pictures have nothing to read). A sent file's reading goes on after the
 * message, so the box counts that message's files while any is still read:
 * "4 of 6 files ready" is the six sent together. Older messages' files are
 * not counted.
 */
export function latestSentDocumentIds(
  messages: readonly { role: string; attachments?: readonly MessageAttachment[] }[],
): number[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== 'user' || !message.attachments?.length) continue;
    const documents = message.attachments.filter((attachment) => !isPictureAttachment(attachment));
    if (documents.length === 0) continue;
    return [...new Set(documents.map((attachment) => attachment.file_id))];
  }
  return [];
}
