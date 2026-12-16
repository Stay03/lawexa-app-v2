import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import type { SpaceRecordingNote } from '@/types/collab';
import { parseSpaceTab, SPACE_TAB_LABELS } from '../../model';
import { spaceNoteRow } from './space-notes-rows';

/* A Space's Notes pill (Arthur's option 1, 15 December 2026, thread 04425e8e):
 * every Note Taker note from the space's channels, newest recording first,
 * with Play for its recording. TEST DATA throughout. */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const ENTRY: SpaceRecordingNote = {
  note: {
    id: 41,
    slug: 'test-data-weekly-sync',
    title: 'TEST DATA Weekly sync',
    excerpt: '  TEST DATA. The team agreed the filing date and who drafts the reply.  ',
    created_at: '2026-12-15T09:40:00Z',
    updated_at: '2026-12-15T09:41:00Z',
  },
  recording: {
    uuid: '66666666-6666-4666-8666-666666666666',
    title: 'TEST DATA recording',
    duration_seconds: 724,
    speaker_count: 3,
    created_at: '2026-12-15T09:00:00Z',
    source: 'room',
    source_label: 'Room',
    has_audio: true,
    message_uuid: '77777777-7777-4777-8777-777777777777',
    message_ref: '77777777-7777-4777-8777-777777777777',
  },
  channel: { uuid: '88888888-8888-4888-8888-888888888888', name: 'General', visibility: 'space_public', is_thread: false, parent: null },
  recorded_by: { uuid: '99999999-9999-4999-8999-999999999999', name: 'TEST DATA Ada Obi', username: 'testada', avatar_url: null },
};

test('a row opens its note and says who recorded it, how long and how many spoke', () => {
  const row = spaceNoteRow(ENTRY);
  assert.equal(row.title, 'TEST DATA Weekly sync');
  assert.equal(row.excerpt, 'TEST DATA. The team agreed the filing date and who drafts the reply.');
  assert.equal(row.noteHref, '/notes/test-data-weekly-sync');
  assert.equal(row.meta, 'TEST DATA Ada Obi · 12:04 · 3 speakers');
  assert.equal(row.playable, true);
});

test('where it was recorded opens the channel at the recording, or the channel when the message is gone', () => {
  const row = spaceNoteRow(ENTRY);
  assert.equal(row.where, 'In General');
  assert.equal(row.whereHref, '/channels/88888888-8888-4888-8888-888888888888?m=77777777-7777-4777-8777-777777777777');
  const thread = spaceNoteRow({
    ...ENTRY,
    channel: { ...ENTRY.channel, name: 'Filing plan', is_thread: true, parent: { uuid: 'p', name: 'General' } },
    recording: { ...ENTRY.recording, message_uuid: null, message_ref: null },
  });
  assert.equal(thread.where, 'In General › Filing plan');
  assert.equal(thread.whereHref, '/channels/88888888-8888-4888-8888-888888888888');
});

test('a row leaves out what it does not know, and has no Play when the audio is gone', () => {
  const row = spaceNoteRow({
    ...ENTRY,
    note: { ...ENTRY.note, title: '  ' },
    recording: { ...ENTRY.recording, duration_seconds: null, speaker_count: 1, has_audio: false },
    recorded_by: null,
  });
  // A note with no title takes the recording's.
  assert.equal(row.title, 'TEST DATA recording');
  assert.equal(row.meta, '1 speaker');
  assert.equal(row.playable, false);
});

test('Notes is a pill of its own list, after Folders', () => {
  assert.equal(SPACE_TAB_LABELS.notes, 'Notes');
  assert.equal(parseSpaceTab('notes'), 'notes');
  const panel = read('../content/SpaceContentPanel.tsx');
  assert.match(panel, /\) : tab === 'notes' \? \(\s*<SpaceNotesPanel spaceUuid=\{space\.uuid\} \/>/);
  assert.match(panel, /const OWN_LIST_TABS: ReadonlySet<SpaceTab> = new Set<SpaceTab>\(\['people', 'radars', 'tasks', 'notes'\]\);/);
  // No message box on Notes: it lists what the Note Taker wrote.
  assert.match(panel, /const DOCK_TABS: ReadonlySet<SpaceTab> = new Set<SpaceTab>\(\['all', 'conversations', 'folders', 'radars'\]\);/);
});

test('the pill reads the agreed route, pages it, and plays with the Files › Recordings player', () => {
  const api = read('../../../../../lib/api/collab.ts');
  assert.match(api, /apiClient\.get<SpaceRecordingNoteListResponse>\(`\/spaces\/\$\{uuid\}\/recording-notes`, \{\s*params: \{ per_page: params\.per_page \?\? 20, page: params\.page \?\? 1 \},/);
  const queries = read('../../queries.ts');
  assert.match(queries, /queryKey: \[\.\.\.spacesQueries\.all, 'recording-notes', spaceUuid, \{ viewerId \}\] as const,/);
  const panel = read('./SpaceNotesPanel.tsx');
  assert.match(panel, /<PagedContent\s+tab="notes"/);
  assert.match(panel, /player\.toggle\(uuid, async \(\) => \(await recordingsApi\.get\(uuid\)\)\.data\?\.audio_url\)/);
  assert.match(panel, /disabled=\{!row\.playable\}/);
  assert.match(panel, /<Link href=\{row\.noteHref\}/);
  assert.match(panel, /<Link\s+href=\{row\.whereHref\}/);
  assert.match(panel, /title="No notes yet"/);
});
