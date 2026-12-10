import { readTemplateSaves, withFileSaved } from '@/lib/utils/template-save';
import type { ChatMessage } from '@/types/chat';
import type { EngineMessage } from './types';

/**
 * The samples a turn offered to keep, from its `completed` event's
 * `template_saves` (Arthur's option B, thread b2cb6b2a), onto the answer
 * drawn from the stream, named by its saved id, beside any other card. No
 * list on the event, or one this app cannot read: nothing changes, and the
 * next read of the chat brings the card (`adoptServerFields`).
 * Returns the same array when nothing changed.
 */
export function withTemplateSavesFromCompleted(
  rows: readonly EngineMessage[],
  answerSavedId: number | null,
  templateSaves: unknown,
): EngineMessage[] {
  const entries = readTemplateSaves(templateSaves);
  if (!entries || answerSavedId === null) return rows as EngineMessage[];
  const index = rows.findIndex((row) => row.role === 'assistant' && row.savedId === answerSavedId);
  if (index === -1) return rows as EngineMessage[];
  return rows.map((row, at) => (at === index ? ({ ...row, templateSaves: entries } as ChatMessage as EngineMessage) : row));
}

/**
 * The reader saved a file as a template on this screen: every row offering
 * that file shows it saved, as the server writes it.
 * Returns the same array when nothing changed.
 */
export function withTemplateSaved(rows: readonly EngineMessage[], fileId: number, template: string): EngineMessage[] {
  let changed = false;
  const next = rows.map((row) => {
    const entries = (row as ChatMessage).templateSaves;
    if (!entries) return row;
    const saved = withFileSaved(entries, fileId, template);
    if (saved === entries) return row;
    changed = true;
    return { ...row, templateSaves: saved } as ChatMessage as EngineMessage;
  });
  return changed ? next : (rows as EngineMessage[]);
}
