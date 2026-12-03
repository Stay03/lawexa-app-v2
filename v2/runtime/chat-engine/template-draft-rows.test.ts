import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { transformApiMessages } from '@/lib/utils/transform-api-messages';
import {
  laterTemplateDraftCard,
  readTemplateDraftCard,
  templateDraftErrorSentence,
  templateDraftKindLine,
  templateDraftStatusLine,
} from '@/lib/utils/template-draft';
import type { ApiMessage, ChatMessage, ConversationMessage } from '@/types/chat';
import type { TemplateDraftCard } from '@/types/template-draft';
import { adoptServerFields } from './server-fields';
import { withTemplateDraftFromCompleted, withTemplateDraftStatus } from './template-draft-rows';
import type { EngineMessage } from './types';

/* Draft a template in chat (Arthur, 24 November 2026, thread 9ae498ae), in the
 * shapes agreed with Backend that day: the card is read from the answer's
 * metadata or the completed event, lands on the streamed answer, moves at once
 * when the reader keeps, sends or sets it aside, follows an admin's approve or
 * delete through a read, and never moves backwards. TEST DATA throughout. */

const here = dirname(fileURLToPath(import.meta.url));
const at = new Date('2026-11-25T00:30:00Z');
const WIRE = {
  type: 'template_draft',
  status: 'proposed',
  draft: 'tdraft-2',
  name: 'Notice to quit (TEST DATA)',
  description: 'A landlord ends a yearly tenancy in Lagos State.',
  document_type: 'Notice',
  practice_area: 'Property',
  blanks_count: 4,
  template: null,
  can_send_to_admin: false,
};
const card = (draft: string, status: TemplateDraftCard['status'], extra: Partial<TemplateDraftCard> = {}): TemplateDraftCard => ({
  status,
  draft,
  name: 'Notice to quit (TEST DATA)',
  description: 'A landlord ends a yearly tenancy in Lagos State.',
  documentType: 'Notice',
  practiceArea: 'Property',
  blanksCount: 4,
  template: null,
  canSendToAdmin: false,
  ...extra,
});
const answer = (id: string, extra: Partial<ChatMessage & { savedId: number }> = {}): EngineMessage =>
  ({ id, role: 'assistant', content: 'TEST DATA. Here is the template.', timestamp: at, ...extra }) as EngineMessage;
const draftOf = (row: EngineMessage) => (row as ChatMessage).templateDraft;

test('the card is read from its metadata, and anything else is not a card', () => {
  assert.deepEqual(readTemplateDraftCard(WIRE), card('tdraft-2', 'proposed'));
  // A researcher's card: Send to admin is offered, and the template it became is kept.
  const sent = readTemplateDraftCard({ ...WIRE, status: 'pending', template: 'tpl-9', can_send_to_admin: true });
  assert.equal(sent?.canSendToAdmin, true);
  assert.equal(sent?.template, 'tpl-9');
  assert.equal(readTemplateDraftCard({ ...WIRE, type: 'skill_draft' }), null);
  assert.equal(readTemplateDraftCard({ ...WIRE, status: 'archived' }), null);
  assert.equal(readTemplateDraftCard({ ...WIRE, draft: '' }), null);
  assert.equal(readTemplateDraftCard(null), null);
  // A card with no name or count still draws.
  const bare = readTemplateDraftCard({ type: 'template_draft', status: 'proposed', draft: 'tdraft-3' });
  assert.equal(bare?.name, 'Template');
  assert.equal(bare?.blanksCount, 0);
  assert.equal(bare?.canSendToAdmin, false);
});

test("the card's words: what it is, where it stands, and why a request failed", () => {
  assert.equal(templateDraftKindLine(card('d', 'proposed')), 'New template · 4 blanks · Notice · Property');
  assert.equal(templateDraftKindLine({ blanksCount: 1, documentType: null, practiceArea: null }), 'New template · 1 blank');
  assert.equal(templateDraftStatusLine('proposed'), null);
  assert.equal(templateDraftStatusLine('saved_private'), 'Saved to My templates');
  // Renamed 2 Dec 2026 (Arthur, thread 9ae498ae): was "Sent to an admin for approval".
  assert.equal(templateDraftStatusLine('pending'), 'Suggested for Lawexa’s library');
  assert.equal(templateDraftStatusLine('rejected'), 'Not approved');
  assert.equal(templateDraftErrorSentence({ status: 404, message: 'x', errors: null }), "This draft isn't available to you.");
  assert.equal(
    templateDraftErrorSentence({ status: 422, message: 'x', errors: { draft: ['TEST DATA: only researchers can send a draft to an admin.'] } }),
    'TEST DATA: only researchers can send a draft to an admin.',
  );
});

test('stages only move forward: a read from before the Save keeps the saved card', () => {
  const saved = card('d', 'saved_private', { template: 'tpl-1' });
  assert.equal(laterTemplateDraftCard(saved, card('d', 'proposed')), saved);
  const published = card('d', 'published');
  assert.equal(laterTemplateDraftCard(card('d', 'pending'), published), published);
  // Another draft altogether: the server's wins.
  const other = card('e', 'proposed');
  assert.equal(laterTemplateDraftCard(saved, other), other);
});

test("after a reload the card sits under its answer, and the answer still ends the turn's reply", () => {
  const rows: ApiMessage[] = [
    { id: 900001, conversation_id: 'TEST-chat', agent_id: 1, role: 'user', content: 'TEST DATA. Make a notice to quit template.', created_at: at.toISOString(), metadata: {} } as ApiMessage,
    {
      id: 900002, conversation_id: 'TEST-chat', agent_id: 1, role: 'assistant', content: 'TEST DATA. Here is the template.', created_at: at.toISOString(),
      metadata: { ...WIRE, execution_id: 'exec-t' },
    } as ApiMessage,
  ];
  const messages = transformApiMessages(rows);
  const reply = messages.find((message) => message.role === 'assistant') as ChatMessage;
  assert.equal(reply.content, 'TEST DATA. Here is the template.');
  assert.deepEqual(reply.templateDraft, card('tdraft-2', 'proposed'));
  // A card this app cannot read stays a plain answer.
  const unreadable = transformApiMessages([{ ...rows[1], metadata: { ...WIRE, status: 'archived' } } as unknown as ApiMessage]);
  assert.equal((unreadable[0] as ChatMessage).templateDraft, undefined);
  assert.equal((unreadable[0] as ChatMessage).content, 'TEST DATA. Here is the template.');
});

test("the completed event's draft lands on the streamed answer and sets the older unsaved one aside", () => {
  const rows = [answer('msg_2', { templateDraft: card('tdraft-1', 'proposed') }), answer('local-4', { savedId: 4 })];
  const next = withTemplateDraftFromCompleted(rows, 4, WIRE);
  assert.equal(draftOf(next[1])?.draft, 'tdraft-2');
  assert.equal(draftOf(next[0])?.status, 'dismissed');
  assert.equal(withTemplateDraftFromCompleted(rows, 4, undefined), rows);
  assert.equal(withTemplateDraftFromCompleted(rows, null, WIRE), rows);
  assert.equal(withTemplateDraftFromCompleted(rows, 9, WIRE), rows);
});

test('keep, send or Not now moves every row showing that draft, with the template it became', () => {
  const rows = [answer('msg_2', { templateDraft: card('tdraft-1', 'dismissed') }), answer('msg_4', { templateDraft: card('tdraft-2', 'proposed') })];
  const kept = withTemplateDraftStatus(rows, 'tdraft-2', 'saved_private', 'tpl-7');
  assert.equal(draftOf(kept[1])?.status, 'saved_private');
  assert.equal(draftOf(kept[1])?.template, 'tpl-7');
  assert.equal(kept[0], rows[0]);
  assert.equal(withTemplateDraftStatus(kept, 'tdraft-2', 'saved_private', 'tpl-7'), kept, 'the same array when nothing changed');
  // Not now names no template: the card keeps its own.
  const aside = withTemplateDraftStatus(rows, 'tdraft-2', 'dismissed');
  assert.equal(draftOf(aside[1])?.template, null);
});

test("a read of the chat brings a streamed answer's card, and an admin's approve, but never goes back", () => {
  const streamed = [answer('local-4', { savedId: 4 })];
  const server: ConversationMessage[] = [answer('msg_4', { templateDraft: card('tdraft-2', 'proposed') })];
  assert.equal(draftOf(adoptServerFields(streamed, server)[0])?.status, 'proposed');
  const sent = [answer('msg_4', { templateDraft: card('tdraft-2', 'pending', { canSendToAdmin: true }) })];
  assert.equal(adoptServerFields(sent, server), sent);
  const approved: ConversationMessage[] = [answer('msg_4', { templateDraft: card('tdraft-2', 'published', { canSendToAdmin: true, template: 'tpl-8' }) })];
  const after = draftOf(adoptServerFields(sent, approved)[0]);
  assert.equal(after?.status, 'published');
  assert.equal(after?.template, 'tpl-8');
});

test('the card sits under the answer once its turn is over; Suggest for Lawexa’s library only for those allowed', () => {
  const root = join(here, '..', '..', 'features', 'conversations', 'conversation');
  const row = readFileSync(join(root, 'rows', 'AssistantMessageRow.tsx'), 'utf8');
  assert.match(row, /const templateDraft = isStreaming \|\| draining \? undefined : \(message as ChatMessage\)\.templateDraft;/);
  assert.match(row, /\{templateDraft && <TemplateDraftCardView card=\{templateDraft\} \/>\}/);
  const view = readFileSync(join(root, 'template-draft', 'TemplateDraftCard.tsx'), 'utf8');
  // Renamed 2 Dec 2026 (Arthur, thread 9ae498ae): the button was "Send to admin".
  assert.match(view, /\{card\.canSendToAdmin \? \(\s*<Button[\s\S]*?Suggest for Lawexa&rsquo;s library\r?\n/);
  assert.doesNotMatch(view, /Send to admin/);
  assert.match(view, /Save to my templates/);
  assert.match(view, /<TemplateDocument segments=\{draft\.data\.data\.segments\} \/>/);
  const engine = readFileSync(join(here, 'engine.ts'), 'utf8');
  assert.match(engine, /if \(event\.template_draft\) \{\s*setMessages\(\(msgs\) => withTemplateDraftFromCompleted\(msgs, savedAnswerId, event\.template_draft\)\);/);
  assert.match(engine, /function setTemplateDraftStatus\(/);
  const screen = readFileSync(join(root, 'ConversationScreen.tsx'), 'utf8');
  assert.match(screen, /settleTemplateDraft=\{setTemplateDraftStatus\}/);
});
