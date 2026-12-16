import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Arthur, 16 December 2026 (thread 04425e8e): in the final note in the chat,
 * "open the full transcript" opens it in Lawexa's Note view, where it can be
 * read, exported or downloaded. The server sends it as `transcript_note` on
 * the recording message; a recording without one keeps the Word file. */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the recording message may carry the transcript as a note', () => {
  const types = read('../../../types/recording.ts');
  assert.match(types, /export interface RecordingMessageMeta \{[^}]*transcript_note\?: \{ id\?: number; uuid\?: string; slug: string \} \| null;/s);
});

test('Open the transcript goes to the Note view in the same tab when the transcript is a note, else opens the Word file', () => {
  const card = read('./RecordingNotesCard.tsx');
  assert.match(card, /const transcriptNote = recording\.transcript_note \?\? null;/);
  // The row shows for either one.
  assert.match(card, /\{transcript \|\| transcriptNote \? \(/);
  // A note: a plain link to its page, no new tab.
  assert.match(card, /\{transcriptNote \? \(\s*<Link href=\{`\/notes\/\$\{encodeURIComponent\(transcriptNote\.slug\)\}`\}[^>]*>\s*Open the transcript\s*<\/Link>/);
  assert.doesNotMatch(card, /<Link[^>]*target="_blank"/);
  // No note: today's Word file, opened in a new tab.
  assert.match(card, /\) : transcript \? \(\s*<button[\s\S]*?openInTab\.open\(transcript\.id, \{ name: transcript\.name \}\)/);
  // "Word document" is said only of the Word file.
  assert.match(card, /: transcriptNote\s*\? null\s*: 'Word document'/);
});
