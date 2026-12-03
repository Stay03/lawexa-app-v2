import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  laterTemplateDraftCard,
  readTemplateDraftCard,
  templateDraftErrorSentence,
  templateDraftKindLine,
  templateDraftStatusLine,
} from '@/lib/utils/template-draft';
import type { TemplateDraftCard } from '@/types/template-draft';

/* A template Lawexa drafts in a chat (Arthur, 24 November 2026, thread
 * 9ae498ae; card 4a4cb681). Shapes as agreed with Backend that day. TEST DATA. */

const WIRE = {
  type: 'template_draft',
  status: 'proposed',
  draft: 'TEST-draft-1',
  name: 'TEST DATA Tenancy agreement',
  description: 'TEST DATA A yearly residential tenancy.',
  document_type: 'Agreement',
  practice_area: 'Property',
  blanks_count: 4,
  template: null,
  can_send_to_admin: true,
};

const card = (over: Partial<TemplateDraftCard> = {}): TemplateDraftCard => ({ ...readTemplateDraftCard(WIRE)!, ...over });

test('the card exactly as the server sends it (Backend bb25d1f8): read, with its type field ignored', () => {
  const server = { ...WIRE, type: 'template_draft', status: 'saved_private', template: 'TEST-mine-1', can_send_to_admin: false };
  const read = readTemplateDraftCard(server)!;
  assert.equal(read.status, 'saved_private');
  assert.equal(read.template, 'TEST-mine-1');
  assert.equal(read.canSendToAdmin, false);
});

test('the card is read from the answer, and anything this app cannot read stays a plain answer', () => {
  assert.deepEqual(readTemplateDraftCard(WIRE), {
    status: 'proposed',
    draft: 'TEST-draft-1',
    name: 'TEST DATA Tenancy agreement',
    description: 'TEST DATA A yearly residential tenancy.',
    documentType: 'Agreement',
    practiceArea: 'Property',
    blanksCount: 4,
    template: null,
    canSendToAdmin: true,
  });
  assert.equal(readTemplateDraftCard({ ...WIRE, type: 'skill_draft' }), null);
  assert.equal(readTemplateDraftCard({ ...WIRE, status: 'archived' }), null);
  assert.equal(readTemplateDraftCard({ ...WIRE, draft: '  ' }), null);
  assert.equal(readTemplateDraftCard(null), null);
  const sparse = readTemplateDraftCard({ type: 'template_draft', status: 'pending', draft: 'TEST-2' })!;
  assert.equal(sparse.name, 'Template');
  assert.equal(sparse.blanksCount, 0);
  assert.equal(sparse.canSendToAdmin, false, 'only when the server says so');
});

test('stages only move forward: a read that began before the Save cannot undo it', () => {
  const saved = card({ status: 'saved_private', template: 'TEST-template-9' });
  assert.equal(laterTemplateDraftCard(saved, card({ status: 'proposed' })), saved);
  const approved = card({ status: 'published' });
  assert.equal(laterTemplateDraftCard(card({ status: 'pending' }), approved), approved, 'an admin’s approval moves it on');
  const other = card({ draft: 'TEST-other' });
  assert.equal(laterTemplateDraftCard(saved, other), other, 'a different draft is taken as the server has it');
});

test('what the card says', () => {
  assert.equal(templateDraftKindLine(card()), 'New template · 4 blanks · Agreement · Property');
  assert.equal(templateDraftKindLine(card({ blanksCount: 1, documentType: null, practiceArea: null })), 'New template · 1 blank');
  assert.equal(templateDraftStatusLine('proposed'), null, 'the buttons say it');
  // Renamed 2 Dec 2026 (Arthur, thread 9ae498ae): was "Sent to an admin for approval".
  assert.equal(templateDraftStatusLine('pending'), 'Suggested for Lawexa’s library');
  assert.equal(templateDraftStatusLine('saved_private'), 'Saved to My templates');
  assert.equal(templateDraftStatusLine('published'), 'Approved and published');
  assert.equal(templateDraftStatusLine('rejected'), 'Not approved');
  assert.equal(templateDraftStatusLine('dismissed'), 'Not saved');
});

test('a failed request says what happened, in the server’s words when it has some', () => {
  assert.equal(templateDraftErrorSentence({ status: 404, message: 'x', errors: null }), "This draft isn't available to you.");
  assert.equal(templateDraftErrorSentence({ status: 422, message: 'x', errors: { draft: ['TEST This draft is no longer waiting.'] } }), 'TEST This draft is no longer waiting.');
  assert.equal(templateDraftErrorSentence({ status: 422, message: 'TEST plain', errors: null }), 'TEST plain');
  assert.equal(templateDraftErrorSentence({ status: 0, message: '', errors: null }), "Couldn't reach Lawexa. Try again.");
  // A guest's Save (Backend: 403, code account_required).
  assert.equal(templateDraftErrorSentence({ status: 403, message: 'Create a free account to save templates.', errors: null }), 'Create a free account to save templates.');
  assert.equal(templateDraftErrorSentence({ status: 403, message: '', errors: null }), 'Create a free account to save templates.');
  assert.equal(
    templateDraftErrorSentence({ status: 422, message: 'x', errors: { draft: ['Only researchers and above can send a template for publishing. You can keep it as your own template.'] } }),
    'Only researchers and above can send a template for publishing. You can keep it as your own template.',
  );
  assert.equal(templateDraftErrorSentence({ status: 500, message: '', errors: null }), 'Something went wrong. Try again.');
});

test('the card under the answer: Save for everyone, Suggest for Lawexa’s library only when allowed, and every row moves at once', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
  const view = read('v2', 'features', 'conversations', 'conversation', 'template-draft', 'TemplateDraftCard.tsx');
  assert.match(view, /Save to my templates/);
  assert.match(view, /\{card\.canSendToAdmin \? \(\s*<Button[^>]*onClick=\{\(\) => settle\.mutate\('save'\)\}/);
  assert.match(view, /onSuccess: \(\{ status, template \}\) => \{\s*chat\?\.settleTemplateDraft\(card\.draft, status, template\);/);
  assert.match(view, /enabled: open,/, 'the whole draft is read only when opened');
  const row = read('v2', 'features', 'conversations', 'conversation', 'rows', 'AssistantMessageRow.tsx');
  assert.match(row, /const templateDraft = isStreaming \|\| draining \? undefined : \(message as ChatMessage\)\.templateDraft;/);
  assert.match(row, /\{templateDraft && <TemplateDraftCardView card=\{templateDraft\} \/>\}/);
});
