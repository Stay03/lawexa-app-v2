import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { transformApiMessages } from '@/lib/utils/transform-api-messages';
import { laterTemplateSaves, readTemplateSaveCard, readTemplateSaves, withFileSaved } from '@/lib/utils/template-save';
import type { ApiMessage, ChatMessage, ConversationMessage } from '@/types/chat';
import type { TemplateSaveEntry } from '@/types/template-save';
import { adoptServerFields } from './server-fields';
import { withTemplateSaved, withTemplateSavesFromCompleted } from './template-save-rows';
import type { EngineMessage } from './types';

/* "Save as my template" under an answer that used an uploaded sample (Arthur's
 * option B, thread b2cb6b2a), in Backend's contract of 10 December 2026: the
 * completed event and the saved answer carry the same `template_saves` list,
 * at most three, beside any other card; a save is written back as the
 * template's uuid on every row for that file. TEST DATA throughout. */

const here = dirname(fileURLToPath(import.meta.url));
const at = new Date('2026-12-10T19:30:00Z');
const UUID = '0d6c2f3e-TEST-4a1b-9c7d-000000000001';

const LEASE_WIRE = { file_id: 7101, file_name: 'test-data-lease.docx', template: null };
const DEED_WIRE = { file_id: 7102, file_name: 'test-data-deed.pdf', template: UUID };
const LEASE: TemplateSaveEntry = { fileId: 7101, fileName: 'test-data-lease.docx', template: null };
const DEED: TemplateSaveEntry = { fileId: 7102, fileName: 'test-data-deed.pdf', template: UUID };

const answer = (id: string, extra: Partial<ChatMessage & { savedId: number }> = {}): EngineMessage =>
  ({ id, role: 'assistant', content: 'TEST DATA. I followed your sample.', timestamp: at, ...extra }) as EngineMessage;
const savesOf = (row: EngineMessage | ConversationMessage) => (row as ChatMessage).templateSaves;

test('each file is read with its id, name and template; at most three, each once', () => {
  assert.deepEqual(readTemplateSaves([LEASE_WIRE, DEED_WIRE]), [LEASE, DEED]);
  // Unreadable entries are left out; a list with none is no card.
  assert.equal(readTemplateSaves([{ ...LEASE_WIRE, file_id: '7101' }]), null);
  assert.equal(readTemplateSaves([{ ...LEASE_WIRE, file_id: 0 }]), null);
  assert.equal(readTemplateSaves([]), null);
  assert.equal(readTemplateSaves('nope'), null);
  // The same file twice is drawn once; a fourth file is not drawn.
  assert.equal(readTemplateSaves([LEASE_WIRE, LEASE_WIRE])?.length, 1);
  const four = [7201, 7202, 7203, 7204].map((file_id) => ({ file_id, file_name: `test-data-${file_id}.docx`, template: null }));
  assert.deepEqual(readTemplateSaves(four)?.map((entry) => entry.fileId), [7201, 7202, 7203]);
  // No name: the card still draws. An empty template is none.
  assert.deepEqual(readTemplateSaves([{ file_id: 7301, template: '' }]), [{ fileId: 7301, fileName: 'Uploaded document', template: null }]);
});

test('a saved answer offers its files from metadata.template_saves, whatever the metadata type', () => {
  assert.deepEqual(readTemplateSaveCard({ type: 'template_save', template_saves: [LEASE_WIRE] }), [LEASE]);
  assert.deepEqual(readTemplateSaveCard({ type: 'skill_draft', template_saves: [DEED_WIRE] }), [DEED]);
  assert.deepEqual(readTemplateSaveCard({ template_saves: [LEASE_WIRE] }), [LEASE]);
  assert.equal(readTemplateSaveCard({ type: 'template_save' }), null);
  assert.equal(readTemplateSaveCard(null), null);
});

test('after a reload the card sits under its answer, alone or beside another card', () => {
  const user = { id: 920001, conversation_id: 'TEST-chat', agent_id: 1, role: 'user', content: 'TEST DATA. Draft a lease like my sample.', created_at: at.toISOString(), metadata: {} } as ApiMessage;
  const alone = {
    id: 920002, conversation_id: 'TEST-chat', agent_id: 1, role: 'assistant', content: 'TEST DATA. I followed your sample.', created_at: at.toISOString(),
    metadata: { type: 'template_save', template_saves: [LEASE_WIRE], execution_id: 'exec-t' },
  } as unknown as ApiMessage;
  const reply = transformApiMessages([user, alone]).find((message) => message.role === 'assistant') as ChatMessage;
  assert.equal(reply.content, 'TEST DATA. I followed your sample.');
  assert.deepEqual(reply.templateSaves, [LEASE]);
  // Beside a skill draft's card: both cards on the one answer.
  const beside = {
    ...alone,
    metadata: { type: 'skill_draft', status: 'proposed', draft: 'sdraft-2', kind: 'new', display_name: 'TEST DATA skill', template_saves: [DEED_WIRE] },
  } as unknown as ApiMessage;
  const both = transformApiMessages([user, beside]).find((message) => message.role === 'assistant') as ChatMessage;
  assert.equal(both.skillDraft?.draft, 'sdraft-2');
  assert.deepEqual(both.templateSaves, [DEED]);
  // A list this app cannot read leaves a plain answer.
  const unreadable = transformApiMessages([{ ...alone, metadata: { type: 'template_save', template_saves: [] } } as unknown as ApiMessage]);
  assert.equal((unreadable[0] as ChatMessage).templateSaves, undefined);
  assert.equal((unreadable[0] as ChatMessage).content, 'TEST DATA. I followed your sample.');
});

test("the completed event's files land on the streamed answer", () => {
  const rows = [answer('msg_2'), answer('local-4', { savedId: 4 })];
  const next = withTemplateSavesFromCompleted(rows, 4, [LEASE_WIRE, DEED_WIRE]);
  assert.deepEqual(savesOf(next[1]), [LEASE, DEED]);
  assert.equal(savesOf(next[0]), undefined);
  // Nothing readable, no saved id, or no such answer: the same rows back.
  assert.equal(withTemplateSavesFromCompleted(rows, 4, [{ nope: true }]), rows);
  assert.equal(withTemplateSavesFromCompleted(rows, null, [LEASE_WIRE]), rows);
  assert.equal(withTemplateSavesFromCompleted(rows, 99, [LEASE_WIRE]), rows);
});

test('a save shows on every row offering that file, at once', () => {
  const rows = [answer('msg_2', { templateSaves: [LEASE] }), answer('msg_5', { templateSaves: [LEASE, DEED] }), answer('msg_6')];
  const next = withTemplateSaved(rows, 7101, UUID);
  assert.equal(savesOf(next[0])?.[0].template, UUID);
  assert.equal(savesOf(next[1])?.[0].template, UUID);
  assert.equal(savesOf(next[1])?.[1], DEED);
  assert.equal(next[2], rows[2]);
  // Again, or a file no row offers: the same rows back.
  assert.equal(withTemplateSaved(next, 7101, UUID), next);
  assert.equal(withTemplateSaved(rows, 9999, UUID), rows);
  const entries = [LEASE];
  assert.equal(withFileSaved(entries, 9999, UUID), entries);
});

test('the read after the turn brings the card, keeps a save made here, and a read that changes nothing renders nothing', () => {
  const server: ConversationMessage[] = [answer('msg_4', { templateSaves: [LEASE] })];
  const streamed = [answer('local-4', { savedId: 4 })];
  assert.deepEqual(savesOf(adoptServerFields(streamed, server)[0]), [LEASE]);
  const live = [answer('local-4', { savedId: 4, templateSaves: [{ ...LEASE }] })];
  assert.equal(adoptServerFields(live, server), live);
  // Saved here while a read that started before the save was on its way: the save stays.
  const savedHere = [{ ...LEASE, template: UUID }];
  assert.equal(laterTemplateSaves(savedHere, [LEASE]), savedHere);
  // Saved elsewhere: the server's template shows here.
  assert.deepEqual(laterTemplateSaves([LEASE], [{ ...LEASE, template: UUID }]), [{ ...LEASE, template: UUID }]);
  assert.deepEqual(laterTemplateSaves(undefined, [DEED]), [DEED]);
});

test('the card sits under an ordinary answer, for the owner only, and saves with the sent-document call', () => {
  const root = join(here, '..', '..', 'features', 'conversations', 'conversation');
  const row = readFileSync(join(root, 'rows', 'AssistantMessageRow.tsx'), 'utf8');
  // Never beside a template draft, never while streaming, never on a stopped or failed turn.
  assert.match(row, /const templateSaves = isStreaming \|\| draining \|\| templateDraft \? undefined : \(message as ChatMessage\)\.templateSaves;/);
  assert.match(row, /\{templateSaves && !partial && <TemplateSaveCardView saves=\{templateSaves\} \/>\}/);
  const engine = readFileSync(join(here, 'engine.ts'), 'utf8');
  assert.match(engine, /if \(event\.template_saves\) \{\s*setMessages\(\(msgs\) => withTemplateSavesFromCompleted\(msgs, savedAnswerId, event\.template_saves\)\);/);
  const view = readFileSync(join(root, 'template-save', 'TemplateSaveCard.tsx'), 'utf8');
  assert.match(view, /if \(!canActForSelf \|\| !chat\?\.ownsChat \|\| !chat\.conversationId\) return null;/);
  assert.match(view, /await myTemplatesApi\.fromFile\(entry\.fileId, conversationId\);\s*settleTemplateSave\(entry\.fileId, template\.uuid\);/);
  // Arthur's copy (15 December 2026, thread ad187c98): one button label at every width.
  assert.match(view, /<BookmarkPlus aria-hidden className="hidden size-4 sm:block" \/>\s*\)\}\s*\{\/\*[^*]*\*\/\}\s*Save template\s*<\/button>/);
  assert.doesNotMatch(view, /Keep it for later drafts|sm:hidden/);
  // Arthur's compact card (15 December 2026, thread b2cb6b2a): no line under an unsaved name, the button on the
  // right at every width, and on a phone a smaller tile and button so the name keeps up to two lines.
  assert.doesNotMatch(view, /Reuse this sample in future drafts|flex-wrap|w-full/);
  assert.match(view, /\{gone \|\| saved \? \(\s*<span className="mt-0\.5 flex/);
  assert.match(view, /\{gone \? 'Deleted from My templates' : 'Saved to My templates'\}/);
  assert.match(view, /<div className="flex items-center gap-2\.5 sm:gap-3">/);
  assert.match(view, /className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary\/15 text-primary sm:size-10 sm:rounded-xl"/);
  assert.match(view, /className="line-clamp-2 text-sm leading-snug font-semibold break-words text-foreground sm:line-clamp-1">\s*\{entry\.fileName\}/);
  assert.match(view, /const ROW_BUTTON =\s*'v2-interactive flex h-9 shrink-0 [^']* px-3 [^']* sm:h-10 sm:px-3\.5';/);
  assert.equal(view.match(/className=\{cn\(ROW_BUTTON, FOCUS_RING\)\}/g)?.length, 2);
  // A saved row opens the template; a 404 marks it deleted.
  assert.match(view, /if \(problem\.status === 404\) setDeleted/);
  const screen = readFileSync(join(root, 'ConversationScreen.tsx'), 'utf8');
  assert.match(screen, /settleTemplateSave=\{setTemplateSaved\}/);
  assert.match(screen, /ownsChat=\{controller\.isOwnerResolved && controller\.isOwner && !controller\.isConfidential\}/);
  // Outside a chat screen nobody owns the chat: no card.
  assert.match(readFileSync(join(root, 'chat-context.tsx'), 'utf8'), /ownsChat = false,/);
});
