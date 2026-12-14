import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Tap to edit and Add to board (thread e425b882, Arthur's yes 12 December
 * 2026) only work where a page provides the notes host: the chat's message
 * list and a Space channel's feed. These read the wiring in the source, so a
 * refactor that drops a provider or the note panel fails here. */

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test("a chat's side panel draws a recording's note for ?side=note:{slug}", () => {
  const slot = read('v2/features/conversations/conversation/side-panel/SidePanelSlot.tsx');
  assert.match(slot, /case 'note':\s*\n\s*return <RecordingNotePanel key=\{target\.slug\} slug=\{target\.slug\} \/>/);
});

test("a chat's transcript gives its notes cards the chat's host", () => {
  const list = read('v2/features/conversations/conversation/MessageList.tsx');
  assert.match(list, /const notesHost = useChatNotesHost\(jumpToMessage\);/);
  assert.match(list, /<RecordingNotesHostProvider value=\{notesHost\}>/);
});

test('the chat host opens the note in the side panel and is read only where the panel shows no notes', () => {
  const hook = read('v2/features/recording/use-chat-notes-host.ts');
  assert.match(hook, /openPanel\(\{ kind: 'note', slug: note\.slug \}\)/);
  assert.match(hook, /panel\?\.shows\('note'\)/);
  assert.match(hook, /chat\?\.canSend \? chat\.sendSuggestion : null/);
  assert.match(hook, /\{ recording_uuid: recordingUuid, suggestion_id: suggestion\.id \}/);
  assert.match(hook, /space: null/);
});

test("a Space channel opens notes on its sheet (?panel=notes:{slug}) and gives the feed the channel's host", () => {
  const screen = read('v2/features/channels/screen/ChannelScreen.tsx');
  assert.match(screen, /notes: canRead,/);
  assert.match(screen, /const NOTES_PANEL_PREFIX = 'notes:';/);
  assert.match(screen, /<RecordingNoteSheet\s+slug=\{notesSlug\}/);
  assert.match(screen, /<RecordingNotesHostProvider value=\{notesHost\}>\s*\n\s*<ChannelFeed/);
});

test('a suggestion in a Space tags Lawexa, and a thread’s task goes to its parent channel with the thread linked', () => {
  const hook = read('v2/features/recording/use-channel-notes-host.ts');
  assert.match(hook, /content: `@lawexa \$\{suggestion\.prompt\}`/);
  // A send the server did not read as a summons (no `ai`) says so instead of passing as sent.
  assert.match(hook, /if \(!ai\) return 'Lawexa didn’t pick this up in this channel\.';\s*if \(ai\.status === 'dispatched'\) return null;/);
  assert.match(hook, /channel\?\.is_thread \? \(channel\.parent_channel_uuid \?\? null\) : channelUuid/);
  // Add to board only for who may make tasks there: the server's addContent (owner, editor).
  assert.match(hook, /const makesTasks = spaceDetail\.data\?\.data \? canAddContent\(spaceDetail\.data\.data\) : false;/);
  assert.match(hook, /space: boardChannel && makesTasks \? \{ uuid: spaceUuid, channelUuid: boardChannel, threadUuid \} : null,/);
  const dialog = read('v2/features/recording/AddToBoardDialog.tsx');
  assert.match(dialog, /thread: space\.threadUuid,/);
  assert.match(dialog, /recording: \{ recording_uuid: recordingUuid, action_item_id: item\.id \}/);
});

test('nothing goes on the board without the confirm step, and a click inside it never opens the note', () => {
  const card = read('v2/features/recording/RecordingNotesCard.tsx');
  assert.match(card, /onClick=\{\(\) => setConfirming\(true\)\}/);
  assert.doesNotMatch(card, /useCreateTask/);
  assert.match(card, /<span onClick=\{\(event\) => event\.stopPropagation\(\)\}>\s*\n\s*<AddToBoardDialog/);
});

test('live notes stay read only: only the finished notes open the note', () => {
  const card = read('v2/features/recording/RecordingNotesCard.tsx');
  assert.match(card, /const note = view\.kind === 'final' && host \? \(view\.notes\.note \?\? null\) : null;/);
});

/* The broadcasts carry no notes (Backend cb99dea6): each page reads the
 * message again, and the card draws from the message. */

test('a Space channel reads a recording message again when its notes move or its notes_version passes the cached one', () => {
  const room = read('v2/features/channels/room.ts');
  // A move with no message yet (message_ref null) still marks the notes moved.
  assert.match(room, /const event = readNotesMoved\(payload\);\s*if \(!event \|\| event\.target\.type !== 'space'\) return;\s*markNotesMoved\(event\.recording_uuid\);\s*if \(typeof event\.message_ref !== 'string'\) return;\s*refreshRecordingMessage\(queryClient, event\.target\.channel_uuid \?\? channelUuid, event\.message_ref\);/);
  assert.match(room, /const held = findCachedMessage\(queryClient, payload\.channel_uuid, payload\.uuid\);\s*applyMessageUpdated\(queryClient, payload\);\s*if \(notesMovedPast\(held, payload\)\) refreshRecordingMessage\(/);
  const refresh = read('v2/features/channels/recording-refresh.ts');
  assert.match(refresh, /messagesApi\s*\.show\(channelUuid, messageUuid\)\s*\.then\(\(response\) => applyMessageUpdated\(queryClient, response\.data\)\)/);
  assert.match(read('lib/api/collab.ts'), /apiClient\.get<MessageResponse>\(\s*`\/channels\/\$\{channelUuid\}\/messages\/\$\{messageUuid\}`\s*\)/);
  assert.match(read('v2/features/channels/cache.ts'), /return keepRecordingNotes\(row, mergeViewerFields\(row, message\)\);/);
});

test("a chat reads its conversation again when its recording's notes move, and the card draws from the message", () => {
  const spine = read('v2/runtime/realtime/spine.tsx');
  assert.match(spine, /const event = readNotesMoved\(payload\);\s*if \(!event \|\| event\.target\.type !== 'conversation'\) return;\s*markNotesMoved\(event\.recording_uuid\);\s*void queryClient\.invalidateQueries\(\{ queryKey: \[\.\.\.conversationsQueries\.details\(\), event\.target\.uuid\] \}\);/);
  const card = read('v2/features/recording/RecordingNotesCard.tsx');
  assert.match(card, /const moved = useDrawsAsNotes\(recording\);\s*const view = recordingNotesView\(recording, recording\.live_notes \?\? null, recording\.notes \?\? null, moved\);/);
});

test('a save too big to update the action items says so under the note', () => {
  const panel = read('v2/features/recording/RecordingNotePanel.tsx');
  assert.match(panel, /setItemsNotUpdated\(saved\.items_not_updated === true\);/);
  assert.match(panel, /Your edit is saved\. The action items did not update\./);
});
