import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import type { SpaceRecordingNote } from '@/types/collab';
import { parseSpaceTab, SPACE_TAB_LABELS, SPACE_TABS } from '../../model';
import { spaceTranscriptRow, withoutNotesPrefix } from './space-transcripts-rows';

/* A Space's Transcripts pill (Arthur's option 1, 15 December 2026, thread
 * 04425e8e; his changes of 16 December): every Note Taker session from the
 * space's channels, newest recording first. A row shows the meeting's own
 * title and is one link to the final note in the chat. TEST DATA throughout. */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const ENTRY: SpaceRecordingNote = {
  title: 'TEST DATA Weekly sync',
  note: {
    id: 41,
    slug: 'notes-test-data-weekly-sync',
    title: 'Notes: TEST DATA Weekly sync',
    excerpt: '  TEST DATA. The team agreed the filing date and who drafts the reply.  ',
    created_at: '2026-12-15T09:40:00Z',
    updated_at: '2026-12-15T09:41:00Z',
  },
  recording: {
    uuid: '66666666-6666-4666-8666-666666666666',
    title: 'Recording 15 Dec 2026, 09:00 UTC',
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

test("a row shows the meeting's own title, and says who recorded it, how long and how many spoke", () => {
  const row = spaceTranscriptRow(ENTRY);
  assert.equal(row.title, 'TEST DATA Weekly sync');
  assert.equal(row.excerpt, 'TEST DATA. The team agreed the filing date and who drafts the reply.');
  assert.equal(row.meta, 'TEST DATA Ada Obi · 12:04 · 3 speakers');
  assert.equal(row.where, 'In General');
});

test('with no title from the server, the note title loses its "Notes:"; with neither, the recording title is used', () => {
  assert.equal(withoutNotesPrefix('Notes: TEST DATA Weekly sync'), 'TEST DATA Weekly sync');
  assert.equal(withoutNotesPrefix('  notes:TEST DATA Lecture 4'), 'TEST DATA Lecture 4');
  // Only a leading "Notes:" goes.
  assert.equal(withoutNotesPrefix('TEST DATA Notes: on the brief'), 'TEST DATA Notes: on the brief');
  const older: SpaceRecordingNote = { ...ENTRY, title: undefined };
  assert.equal(spaceTranscriptRow(older).title, 'TEST DATA Weekly sync');
  assert.equal(spaceTranscriptRow({ ...ENTRY, title: '  ' }).title, 'TEST DATA Weekly sync');
  assert.equal(spaceTranscriptRow({ ...older, note: { ...ENTRY.note, title: 'Notes: ' } }).title, 'Recording 15 Dec 2026, 09:00 UTC');
});

test("the row goes to the final note in the chat: the recording's message in its channel or thread, else the note's page", () => {
  assert.equal(spaceTranscriptRow(ENTRY).href, '/channels/88888888-8888-4888-8888-888888888888?m=77777777-7777-4777-8777-777777777777');
  // A thread row: channel.uuid is the thread's own; the place names its channel first.
  const thread = spaceTranscriptRow({
    ...ENTRY,
    channel: { ...ENTRY.channel, uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Filing plan', is_thread: true, parent: { uuid: ENTRY.channel.uuid, name: 'General' } },
  });
  assert.equal(thread.where, 'In General › Filing plan');
  assert.equal(thread.href, '/channels/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?m=77777777-7777-4777-8777-777777777777');
  // No message holds it: the note's own page, which has the same summary.
  const bare = spaceTranscriptRow({ ...ENTRY, recording: { ...ENTRY.recording, message_uuid: null, message_ref: null } });
  assert.equal(bare.href, '/notes/notes-test-data-weekly-sync');
});

test('a row leaves out what it does not know', () => {
  const row = spaceTranscriptRow({
    ...ENTRY,
    recording: { ...ENTRY.recording, duration_seconds: null, speaker_count: 1, has_audio: false },
    recorded_by: null,
  });
  assert.equal(row.meta, '1 speaker');
});

test('Transcripts is a pill of its own list, after Folders; the old notes id opens it', () => {
  assert.equal(SPACE_TAB_LABELS.transcripts, 'Transcripts');
  assert.deepEqual(SPACE_TABS, ['all', 'conversations', 'tasks', 'folders', 'transcripts', 'radars', 'people']);
  assert.equal(parseSpaceTab('transcripts'), 'transcripts');
  assert.equal(parseSpaceTab('notes'), 'transcripts');
  const panel = read('../content/SpaceContentPanel.tsx');
  assert.match(panel, /\) : tab === 'transcripts' \? \(\s*<SpaceTranscriptsPanel spaceUuid=\{space\.uuid\} \/>/);
  assert.match(panel, /const OWN_LIST_TABS: ReadonlySet<SpaceTab> = new Set<SpaceTab>\(\['people', 'radars', 'tasks', 'transcripts'\]\);/);
  // No message box on Transcripts: it lists what the Note Taker wrote.
  assert.match(panel, /const DOCK_TABS: ReadonlySet<SpaceTab> = new Set<SpaceTab>\(\['all', 'conversations', 'folders', 'radars'\]\);/);
});

test('the pill reads the agreed route and pages it; each row is one link with a transcript icon and no player', () => {
  const api = read('../../../../../lib/api/collab.ts');
  assert.match(api, /apiClient\.get<SpaceRecordingNoteListResponse>\(`\/spaces\/\$\{uuid\}\/recording-notes`, \{\s*params: \{ per_page: params\.per_page \?\? 20, page: params\.page \?\? 1 \},/);
  const queries = read('../../queries.ts');
  assert.match(queries, /queryKey: \[\.\.\.spacesQueries\.all, 'recording-notes', spaceUuid, \{ viewerId \}\] as const,/);
  const panel = read('./SpaceTranscriptsPanel.tsx');
  assert.match(panel, /<PagedContent\s+tab="transcripts"/);
  assert.equal(panel.match(/<Link\b/g)?.length, 1);
  assert.match(panel, /<Link\s+href=\{row\.href\}/);
  assert.match(panel, /<FileText className="size-\[18px\]" \/>/);
  assert.doesNotMatch(panel, /recordingsApi|useRecordingAudio|RecordingControls|<button\b|\bPlay\b/);
  assert.match(panel, /title="No transcripts yet"/);
});
