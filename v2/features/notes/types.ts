import type { ApiMessage } from '@/types/chat';
import type { NoteStatus, NoteUser } from '@/types/note';
import type { NoteVisibleTo } from './note-privacy';
import type { PaginationLinks, PaginationMeta } from '@/types/case';

/**
 * The v2 notes contract — typed against the backend as of the 2026-08-04 notes
 * rebuild reply (their commit `54d44e0`), NOT against v1's `types/note.ts`.
 * The differences are deliberate:
 *
 *  - `title` is honestly `string | null`. The backend now accepts untitled
 *    saves and normalizes `""` to `null`, so `null` is a value every consumer
 *    WILL see. Render it as "Untitled" at the display site, never store the
 *    fallback. v1's `Note` still claims `string`; that lie stays quarantined
 *    in v1.
 *  - The pricing fields (`price_ngn` / `price_usd`) are NOT typed. Note
 *    selling is out of scope for v2 ("no current demand") and no v2 surface
 *    may read a price. `is_free` / `is_paid` stay, because hiding paid notes
 *    requires knowing which ones those are.
 *
 * Wire facts v2 relies on (same reply):
 *  - The slug is set ONCE at creation and never changes unless a save
 *    explicitly sends a different `slug`. Auto-save must therefore never send
 *    `slug` — see `NoteUpdateInput`.
 *  - `GET /api/notes/by-id/{id}` exists and is the editor's canonical read.
 *  - Content caps at 1,048,576 characters (1MB). The old 65,535 figure is
 *    stale v1 trivia — do not resurrect it.
 *  - Saves (create + update combined) are limited to 60/min per user, a
 *    notes-only bucket; a 429 WITH `Retry-After` is the rate limit, a 429
 *    WITHOUT it (create only) is the plan's note-creation quota.
 *
 * ── LIST ROWS AND DETAILS ARE DIFFERENT PAYLOADS (probed on prod, Aug 4
 * 2026 — this type lying about it emptied the whole library once). A LIST row
 * carries ONLY: id, slug, title, content_preview(_html), is_free, price
 * fields (untyped here), tags, thumbnail_url, user, created_at,
 * is_bookmarked, bookmarks_count, views_count (untyped — never displayed,
 * owner's call). `status`, `is_paid`, `is_private`, `updated_at`, `content`
 * and `has_access` exist ONLY on detail payloads, so every one of them is
 * optional, and NO consumer may treat their absence as a value: a gate that
 * needs one must gate on PROOF (`=== true`, `!== undefined`), never on
 * `undefined` falling through a comparison.
 */
export interface NoteRecord {
  id: number;
  title: string | null;
  slug: string;
  /**
   * Full HTML body — DETAIL only. A readable note carries a string (possibly
   * empty). A locked paid note OMITS the key entirely (not `null` — probed).
   * List rows never carry it.
   */
  content?: string | null;
  content_preview: string;
  content_preview_html?: string;
  /**
   * Detail only (server guest-locks, 27 November 2026). `true` when `content`
   * is a cut: a guest reading someone else's note gets whole blocks up to
   * about 600 characters of text. A guest's own notes and every signed-in
   * reader get the whole note and `false`. Absent on a server from before.
   */
  content_locked?: boolean;
  /** Words in the whole note; sent only when `content_locked` is true. */
  total_words?: number;
  /** Detail only. */
  is_private?: boolean;
  /**
   * Who the note's own settings let open it (`note-privacy.ts`). Absent on a
   * server from before the field.
   */
  visible_to?: NoteVisibleTo;
  tags: string[] | null;
  is_free: boolean;
  /** Detail only — list rows signal paid via `is_free: false`. */
  is_paid?: boolean;
  /** Detail only (and, per v1's mine screens, my-notes rows). */
  status?: NoteStatus;
  /** Detail only — the authoritative "may this viewer read the body" signal. */
  has_access?: boolean;
  thumbnail_url: string | null;
  user: NoteUser;
  created_at: string;
  /** Detail only — list rows carry only `created_at`. */
  updated_at?: string;
  is_bookmarked: boolean;
  bookmarks_count: number;
  /**
   * The note's price, when it has one. The API serialises decimals as
   * strings ("1500.00"), so both forms are accepted and `null`/absent means
   * free. Read only by the publish sheet, to open on the saved price.
   */
  price_ngn?: string | number | null;
  price_usd?: string | number | null;
  /**
   * A Space's copy of a note (Stay, 18 October 2026: adding my note to a
   * Space folder makes a copy, and my note stays mine). Absent on servers
   * from before the copies, so read through `note-copy.ts`, never directly.
   */
  is_space_copy?: boolean;
  /** The Space a copy belongs to; `null` for any other note. */
  space?: { uuid: string; name: string } | null;
  /** Whether this viewer may edit: for a copy, the Space's Owner and Contributors. */
  can_edit?: boolean;
  /**
   * Save response only, on a recording's notes note: `true` when the HTML saved
   * but the recording is gone or has no final notes, so its action items stay as
   * they were. Otherwise the items update a few seconds later through a queued
   * job and arrive as `.recording.notes.updated`. Absent on every other note.
   */
  items_not_updated?: boolean;
  /** The original a copy was made from, sent to the original's owner only. */
  copied_from?: { slug: string; title: string | null } | null;
  /**
   * The chat and draft a note was saved from (the draft panel's Save as note),
   * sent to the note's owner only; `null` for any other note.
   */
  source_conversation_uuid?: string | null;
  source_draft?: number | null;
  /**
   * Made from a chat's draft (drafts saved as notes, woz, 29 October 2026):
   * the notes list's "From chats" filter and label. Owner only, like the
   * fields above; absent on servers from before it.
   */
  from_chat?: boolean;
  /**
   * On a create from a draft only: `true` when the reader already had a note
   * for that draft, which the server returned (200) instead of making another.
   */
  existing?: boolean;
}

export interface NoteListEnvelope {
  success: boolean;
  message: string;
  data: NoteRecord[];
  pagination: PaginationMeta;
  links: PaginationLinks;
}

/**
 * What a draft note's save (`PUT /notes/{note}`) and restore answer beside
 * `data`, for the chat's "edited" line (Stay, 30 October 2026, 02:16Z, thread
 * 1e44eb39; design 9b43f942): the line this save made or moved, and the ids
 * of the lines it took away because the note is back to Lawexa's version
 * (every open line about that draft, whoever opened it; Backend 938f80ce).
 * The line is `null` and the list empty when there is none, and both are
 * absent while the server's DRAFT_EDIT_LINES flag is off and on a note not
 * made from a chat.
 */
export interface DraftEditLineFields {
  draft_edit_line?: ApiMessage | null;
  draft_edit_line_removed_ids?: number[] | null;
}

export interface NoteEnvelope extends DraftEditLineFields {
  success: boolean;
  message: string;
  data: NoteRecord;
}

/**
 * What a v2 create sends. Nothing else: no pricing, no status, no thumbnail,
 * no tags — a v2 note is born a plain draft, and the marketplace fields stay
 * untouched until that product exists. `slug` is accepted by the API but v2
 * never sends one at create (the backend mints `untitled-x3f9`-style
 * addresses and they are stable).
 */
export interface NoteCreateInput {
  /** Omit or `null` for an untitled draft. Caps at 500 characters. */
  title?: string | null;
  content: string;
  /**
   * A note saved from a chat's draft names it, both or neither (422 otherwise):
   * the chat's uuid and the draft's place, 0-based, as in `?side=draft:N`. One
   * reader has one note per draft; a second create returns that note.
   */
  source_conversation_uuid?: string;
  source_draft?: number;
}

/**
 * What a v2 save sends. `slug` is deliberately NOT here: sending a changed
 * slug is the ONE thing that breaks a note's links (old address 404s
 * immediately), so the type makes it unsendable rather than trusting every
 * call site to remember.
 */
export interface NoteUpdateInput {
  /** `null` clears the title (allowed); omit to leave it alone. */
  title?: string | null;
  content?: string;
  /**
   * The `updated_at` of the copy this save was made on. The server answers 409
   * (with its current note) when its copy is newer, so a stale editor cannot
   * overwrite text saved elsewhere (19 October 2026).
   */
  base_updated_at?: string;
}

/**
 * What publishing sends, through the same `PUT /notes/{id}` as a save (the API
 * has no separate publish route). The owner said yes to publishing in v2 on
 * 25 September 2026 ("add the button"), after it had been carved out with the
 * marketplace; these are v1's publish fields, no more.
 *
 * The price fields are sent ONLY for an account that may set a price, and are
 * left out entirely otherwise, so the API's creator check never sees a price
 * from anyone else. `null` clears a price (the API accepts it).
 */
export interface NotePublishInput {
  status: NoteStatus;
  is_private: boolean;
  /** At most 10; the API caps each at 100 characters. */
  tags: string[];
  price_ngn?: number | null;
  price_usd?: number | null;
}

/**
 * `GET /api/notes/{slug}/suggested-tags` (backend 0084b71c). Only the note's
 * writer may call it (anyone else gets 404). 0 to 6 tags, each at most 50
 * characters, existing tags spelled as the library spells them. An empty list
 * is a normal answer: the note has no text yet, or nothing matched.
 */
export interface SuggestedTagsEnvelope {
  success: boolean;
  message: string;
  data: { tags: string[] };
}

/** Response envelope for a content-image upload (`POST /api/files`). */
export interface NoteImageUpload {
  success: boolean;
  message: string;
  data: {
    /** Keep this alongside the embedded URL — it is what `DELETE /api/files/{id}` takes. */
    id: number;
    url: string;
    original_name: string;
    mime_type: string;
    size: number;
    created_at: string;
  };
}

/**
 * A chat's drafts as notes (`GET /conversations/{uuid}/draft-notes`, woz,
 * 29 October 2026, thread 1e44eb39). One DOCUMENT is one draft and all its
 * versions: the same `draftGroupKey` as the panel (`id:k3f9q2`, or
 * `title:tenancy agreement` for a draft with no id), counted as the panel
 * counts (draft-versions.ts). Every version Lawexa writes goes into the one
 * note, and the reader's edits autosave into it, so Lawexa works from them.
 */
export interface DraftNoteDocument {
  key: string;
  title: string;
  /** Every version's place in the chat (`?side=draft:N`), oldest first. */
  ordinals: number[];
  /** The newest version's place: the one the note is. */
  latest_ordinal: number;
  /** How many versions Lawexa has written (1, 2, 3), as `draftVersion` counts. */
  lawexa_version: number;
  /** The server id of the answer that holds the newest version. */
  message_id: number;
  /**
   * The Lawexa version the note holds; behind `lawexa_version` for a moment
   * while the server catches up. `null` when there is no note.
   */
  note_version: number | null;
  /** The note's text differs from Lawexa's `note_version`: the reader edited it. */
  edited: boolean;
  /** By the note's own rules for this reader (a Space's Viewer reads only). */
  can_edit: boolean;
  /** `null` when there is no note: see `note_missing`. */
  note: { id: number; slug: string; title: string | null; updated_at: string } | null;
  /** Why there is no note, or `null` when there is one. */
  note_missing: DraftNoteMissing | null;
}

/**
 * Why a draft has no note (woz, 29 October 2026):
 *
 *   deleted  the reader deleted it; nothing brings it back.
 *   limit    the reader is at their plan's note limit; draft notes count
 *            like any other (Stay); a read after the limit is raised makes it.
 *   moved    the chat moved in or out of a Space since the note was made;
 *            the note stays where it was and takes no new versions.
 *   hidden   the note is one this reader may not see.
 *   not_made_yet  the owner's next open of the list makes it. Only the admin
 *            read says so (Backend 7b74631e): the owner's own read makes the
 *            note on the spot, so the owner never sees it.
 */
export type DraftNoteMissing = 'deleted' | 'limit' | 'moved' | 'hidden' | 'not_made_yet';

export interface DraftNotesEnvelope {
  success: boolean;
  message?: string;
  data: {
    /** `false` in a confidential chat: no note is ever made, `documents` is empty. */
    notes: boolean;
    documents: DraftNoteDocument[];
  };
}

/** Who wrote a revision: Lawexa (no user), or a person, who in a Space may not be the reader. */
export interface NoteRevisionAuthor {
  kind: 'lawexa' | 'person';
  user: { uuid: string; name: string } | null;
}

/**
 * One saved version of a draft's note (`GET /notes/{id}/revisions`, newest
 * first): every Lawexa version, and the reader's text kept just before a
 * Lawexa version replaced it. Plain autosaves make none.
 */
export interface NoteRevision {
  revision: number;
  author: NoteRevisionAuthor;
  /** Lawexa's version, on its own revisions; `null` on a person's. */
  lawexa_version: number | null;
  title: string | null;
  created_at: string;
}

export interface NoteRevisionsEnvelope {
  success: boolean;
  message?: string;
  data: NoteRevision[];
  pagination: PaginationMeta;
  links: PaginationLinks;
}

export interface NoteRevisionEnvelope {
  success: boolean;
  message?: string;
  data: NoteRevision & { content: string };
}

/** A restore saves the revision as the reader's new text: the note (its `updated_at` is the next save's base) and the revision it made. */
export interface NoteRestoreEnvelope extends DraftEditLineFields {
  success: boolean;
  message: string;
  data: { note: NoteRecord; revision: number };
}
