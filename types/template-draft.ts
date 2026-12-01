import type { TemplateBlank, TemplateSegment } from '@/types/private-items';

/**
 * Template drafts (Arthur, 24 November 2026, thread 9ae498ae: "build").
 *
 * Lawexa drafts a template in a person's chat; the person saves it as one of
 * their own templates, sends it to an admin (researchers and above), or sets it
 * aside. A template sent to an admin lands on the admin templates page as a
 * Draft, where an admin approves (published) or deletes it (rejected). Shapes
 * as agreed with Backend on 24 November 2026 (the `draft_template` tool).
 */

/** The same stages as a skill draft. `saved_private`: kept as one of the person's own templates. */
export type TemplateDraftStatus = 'proposed' | 'pending' | 'dismissed' | 'published' | 'rejected' | 'saved_private';

/**
 * The card a chat's answer carries (`metadata.type` "template_draft", and the
 * v2 `completed` event's `template_draft`): enough to draw it closed. The
 * server rewrites it on every change, an admin's included.
 */
export interface TemplateDraftCard {
  status: TemplateDraftStatus;
  /** The draft's uuid. */
  draft: string;
  name: string;
  description: string;
  documentType: string | null;
  practiceArea: string | null;
  blanksCount: number;
  /** The person's own template it became (saved_private); null otherwise, a Draft sent to admins included (it is not theirs). */
  template: string | null;
  /** Researchers and above may send it to an admin; everyone may keep it as their own. */
  canSendToAdmin: boolean;
}

/** A person, by uuid and name only. */
export interface TemplateDraftPerson {
  uuid: string;
  name: string;
}

/** A whole draft: GET /api/template-drafts/{uuid}. Its text, segments and blanks are as on a template's own page. */
export interface TemplateDraft {
  uuid: string;
  status: TemplateDraftStatus;
  name: string;
  description: string | null;
  document_type: string | null;
  practice_area: string | null;
  /** The text with blanks as [NAME], for copying. */
  text: string;
  segments: TemplateSegment[];
  blanks: TemplateBlank[];
  blanks_count: number;
  conversation: string | null;
  created_by: TemplateDraftPerson | null;
  template: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface TemplateDraftResponse {
  success: boolean;
  message: string;
  data: TemplateDraft;
}
