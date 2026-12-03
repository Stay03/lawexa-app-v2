import type { TemplateDraftCard, TemplateDraftStatus } from '@/types/template-draft';

/**
 * template-draft — reading the draft_template tool's chat card, and the words
 * it shows (Arthur, thread 9ae498ae). It follows the skill draft's card
 * (skill-draft.ts): the same stages, read the same way. Pure: no React, so the
 * card's reading and its wording are tested on their own.
 */

const STATUSES: readonly TemplateDraftStatus[] = ['proposed', 'pending', 'dismissed', 'published', 'rejected', 'saved_private'];

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The card from a message's metadata, or from the `completed` event's
 * `template_draft`; `null` for anything else, or a card this app cannot read.
 */
export function readTemplateDraftCard(value: unknown): TemplateDraftCard | null {
  const card = record(value);
  if (!card || card.type !== 'template_draft') return null;
  const status = card.status;
  const draft = text(card.draft);
  if (!draft || typeof status !== 'string' || !(STATUSES as readonly string[]).includes(status)) return null;
  const blanks = card.blanks_count;
  return {
    status: status as TemplateDraftStatus,
    draft,
    name: text(card.name) ?? 'Template',
    description: text(card.description) ?? '',
    documentType: text(card.document_type),
    practiceArea: text(card.practice_area),
    blanksCount: typeof blanks === 'number' && Number.isInteger(blanks) && blanks >= 0 ? blanks : 0,
    template: text(card.template),
    canSendToAdmin: card.can_send_to_admin === true,
  };
}

/**
 * Which of two cards for the same draft is further on. Stages only move
 * forward (proposed → pending, dismissed or saved → published or rejected), so
 * a read of the chat that started before the person's own Save cannot put the
 * card back to "proposed".
 */
const STAGE: Readonly<Record<TemplateDraftStatus, number>> = {
  proposed: 0,
  pending: 1,
  dismissed: 1,
  published: 2,
  rejected: 2,
  saved_private: 2,
};

export function laterTemplateDraftCard(local: TemplateDraftCard, server: TemplateDraftCard): TemplateDraftCard {
  if (local.draft !== server.draft) return server;
  return STAGE[server.status] >= STAGE[local.status] ? server : local;
}

/** "New template · 4 blanks · Agreement · Property": what the draft is, from its own tags. */
export function templateDraftKindLine(card: Pick<TemplateDraftCard, 'blanksCount' | 'documentType' | 'practiceArea'>): string {
  const parts = ['New template', card.blanksCount === 1 ? '1 blank' : `${card.blanksCount} blanks`];
  if (card.documentType) parts.push(card.documentType);
  if (card.practiceArea) parts.push(card.practiceArea);
  return parts.join(' · ');
}

/** The card's status line; `null` while it waits for the person (its buttons say it). */
export function templateDraftStatusLine(status: TemplateDraftStatus): string | null {
  switch (status) {
    case 'proposed':
      return null;
    case 'pending':
      return 'Suggested for Lawexa’s library';
    case 'dismissed':
      return 'Not saved';
    case 'published':
      return 'Approved and published';
    case 'rejected':
      return 'Not approved';
    case 'saved_private':
      return 'Saved to My templates';
  }
}

/**
 * What a failed request on the card says. A 404 is a draft this reader cannot
 * have: gone, or someone else's. A 422 carries the server's own sentence
 * (`errors.draft[0]`: no longer waiting, or not allowed to send it). A 403 is
 * a guest saving one ("Create a free account to save templates.", Backend,
 * 1 December), said in the server's words.
 */
export function templateDraftErrorSentence(error: { status: number; message: string; errors: Record<string, string[]> | null }): string {
  if (error.status === 404) return "This draft isn't available to you.";
  if (error.status === 403) return error.message || 'Create a free account to save templates.';
  if (error.status === 422) return error.errors?.draft?.[0] ?? error.message;
  if (error.status === 0) return "Couldn't reach Lawexa. Try again.";
  return 'Something went wrong. Try again.';
}
