import { readTemplateDraftCard } from '@/lib/utils/template-draft';
import type { ChatMessage } from '@/types/chat';
import type { EngineMessage } from './types';

/**
 * The template draft a turn ended with, from its `completed` event's
 * `template_draft` (the draft_template tool; Arthur, thread 9ae498ae), onto the
 * answer drawn from the stream, named by its saved id. A newer draft sets the
 * chat's older unsaved ones aside, as the server does ("dismissed"). No card
 * on the event, or one this app cannot read: nothing changes, and the next
 * read of the chat brings it (`adoptServerFields`). Returns the same array
 * when nothing changed. The same as skill drafts (skill-draft-rows.ts).
 */
export function withTemplateDraftFromCompleted(
  rows: readonly EngineMessage[],
  answerSavedId: number | null,
  templateDraft: unknown,
): EngineMessage[] {
  const card = readTemplateDraftCard(templateDraft);
  if (!card || answerSavedId === null) return rows as EngineMessage[];
  const index = rows.findIndex((row) => row.role === 'assistant' && row.savedId === answerSavedId);
  if (index === -1) return rows as EngineMessage[];
  return rows.map((row, at) => {
    if (at === index) return { ...row, templateDraft: card } as EngineMessage;
    const older = (row as ChatMessage).templateDraft;
    if (older && older.status === 'proposed' && older.draft !== card.draft) {
      return { ...row, templateDraft: { ...older, status: 'dismissed' } } as EngineMessage;
    }
    return row;
  });
}

/**
 * A card the reader settled on this screen (keep, send or Not now): the
 * server's answer, onto every row that shows that draft, with the template it
 * became when the server named one. Returns the same array when nothing changed.
 */
export function withTemplateDraftStatus(
  rows: readonly EngineMessage[],
  draft: string,
  status: NonNullable<ChatMessage['templateDraft']>['status'],
  template: string | null = null,
): EngineMessage[] {
  let changed = false;
  const next = rows.map((row) => {
    const card = (row as ChatMessage).templateDraft;
    if (!card || card.draft !== draft || (card.status === status && (template === null || card.template === template))) return row;
    changed = true;
    return { ...row, templateDraft: { ...card, status, ...(template !== null ? { template } : {}) } } as EngineMessage;
  });
  return changed ? next : (rows as EngineMessage[]);
}
