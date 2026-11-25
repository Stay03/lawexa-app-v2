import type { PaginationMeta } from './case';

/**
 * Lawexa's templates (admin only; Stay's go 4 November 2026, thread 2b658111):
 * documents Lawexa uses as models when it drafts. An admin uploads Word, RTF
 * and PDF files; each becomes a draft while Lawexa blanks out names, dates and
 * amounts and suggests its labels; the admin corrects it and makes it live.
 * The contract is Backend's (`/api/admin/templates`, 4 November 2026).
 */

/** processing while Lawexa reads and blanks it; failed when that did not work. */
export type AdminTemplateStatus = 'processing' | 'draft' | 'live' | 'failed';

export interface AdminTemplatePerson {
  id: number;
  name: string;
}

export interface AdminTemplateRow {
  uuid: string;
  name: string;
  practice_area: string | null;
  document_type: string | null;
  country: { id: number; name: string } | null;
  status: AdminTemplateStatus;
  /** A plain sentence when the reading or the AI pass failed. */
  error: string | null;
  source: { original_name: string; mime_type: string; size: number };
  blanks_count: number;
  uploaded_by: AdminTemplatePerson | null;
  reviewed_by: AdminTemplatePerson | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  /** The leak check (Backend, template-structural, 25 November 2026); `null` before one ran. Absent on an older server. */
  leak_status?: AdminTemplateLeakStatus | null;
  /** Lawexa has proposed a rewrite of the text that waits for an admin. */
  has_proposal?: boolean;
  proposed_at?: string | null;
}

/**
 * Whether the template still carries facts from the document it was made
 * from (names, amounts, the story of the case): `passed` clean, `flagged`
 * with leftovers, `unchecked` when the check could not run.
 */
export type AdminTemplateLeakStatus = 'passed' | 'flagged' | 'unchecked';

/** A paragraph range of `text`; paragraphs are its blocks split at blank lines. */
export type ParagraphRange = [from: number, to: number];

/**
 * What Lawexa's reading found, and its leak check. `null` on a template read
 * before the change until a scan writes it; a scan-only check holds `leak`
 * alone; a template read under the new rules has both (Backend, 25 November 2026).
 */
export interface AdminTemplateReadingReport {
  /** The text was read twice. */
  reread?: boolean;
  structure?: {
    sections: string[];
    /** Drafting notes Lawexa wrote into the template, and where. */
    instructions: { paragraphs: ParagraphRange; text: string }[];
    formal_paragraphs: number[];
    /** Wording Lawexa changed while reading, with why. */
    corrections: { paragraph: number; original: string; corrected: string; reason: string }[];
    /** `null` when it could not be measured (Backend 15e77bf2). */
    verbatim_percent: number | null;
  };
  leak: {
    checked: boolean;
    passed: boolean;
    /**
     * Facts left in the text: the paragraph (`null` when the review gave no usable
     * number), the words, and which check found them: `listed_detail` a detail the
     * reading listed that the blanking missed, `review` the model's own check.
     */
    leftovers: { paragraph: number | null; text: string; found_by: string }[];
    /** Paragraphs that tell the original case's story. */
    story_paragraphs: number[];
    /** `null` when it could not be measured (Backend 15e77bf2). */
    verbatim_percent: number | null;
    verbatim_limit_percent: number;
  };
}

/** A rewrite Lawexa proposes for a template already in use; it replaces the text only once an admin approves it. */
export interface AdminTemplateProposal {
  text: string;
  layout_kept: boolean;
  leak_status: AdminTemplateLeakStatus | null;
  report: AdminTemplateReadingReport | null;
  proposed_at: string;
}

export interface AdminTemplateDetail extends AdminTemplateRow {
  /** What was read from the file; read-only. */
  original_text: string;
  /** The blanked template: plain text, paragraphs split by a blank line. */
  text: string;
  /** The distinct blanks in `text`, e.g. ["[PARTY A]", "[DATE]"]. */
  blanks: string[];
  reading_report?: AdminTemplateReadingReport | null;
  proposed?: AdminTemplateProposal | null;
}

/** The list's leak filter: one of the statuses, or `none` for templates never checked. */
export type AdminTemplateLeakFilter = AdminTemplateLeakStatus | 'none';

export interface AdminTemplateListParams {
  search?: string;
  status?: AdminTemplateStatus;
  practice_area?: string;
  document_type?: string;
  country_id?: number;
  leak_status?: AdminTemplateLeakFilter;
  /** `true` only those with a rewrite waiting, `false` only those without. */
  has_proposal?: boolean;
  page?: number;
  per_page?: number;
}

export interface AdminTemplateListResponse {
  success: boolean;
  message: string;
  data: AdminTemplateRow[];
  pagination: PaginationMeta;
}

/** The labels in use, for the filters and the fields' suggestions. */
export interface AdminTemplateFacets {
  practice_areas: string[];
  document_types: string[];
  countries: { id: number; name: string }[];
}

export type AdminTemplateRefusalReason = 'type' | 'size' | 'duplicate';

export interface AdminTemplateUploadResult {
  created: AdminTemplateRow[];
  refused: { original_name: string; reason: AdminTemplateRefusalReason }[];
}

export interface AdminTemplateUpdatePayload {
  name?: string;
  practice_area?: string | null;
  document_type?: string | null;
  country_id?: number | null;
  text?: string;
}

/**
 * Bulk approve (Arthur, thread 2b658111, 4 November 2026: 300 drafts, not one
 * at a time): either the ticked drafts, or every draft matching the list's
 * current filters. `POST /api/admin/templates/approve`.
 */
export type AdminTemplateBulkApprovePayload =
  | { uuids: string[] }
  | ({ all_drafts: true } & Pick<AdminTemplateListParams, 'search' | 'practice_area' | 'document_type' | 'country_id'>);

export interface AdminTemplateBulkApproveResult {
  /** How many went live in this call (a count, or their uuids). */
  approved: number | string[];
  /** `reason` is Backend's sentence; `code` names it for grouping (not_draft, missing_name_or_text, not_found, leak_flagged). */
  skipped: { uuid: string; reason: string; code?: string }[];
  /** Drafts still matching after this call (all_drafts approves 500 a call, oldest first). */
  remaining?: number;
  /** all_drafts: flagged and not-checked drafts it held back for a leak review (Backend, 25 November 2026). */
  held_for_leak_review?: number;
}
