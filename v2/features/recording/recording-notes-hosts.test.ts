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
  assert.match(hook, /channel\?\.is_thread \? \(channel\.parent_channel_uuid \?\? null\) : channelUuid/);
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
