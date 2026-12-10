import type { TemplateSaveEntry } from '@/types/template-save';

/**
 * template-save — reading the "Save as my template" card (Arthur's option B,
 * thread b2cb6b2a; Backend's contract, 10 December 2026). Pure: no React and
 * no network, so each is tested on its own.
 *
 * An answer that used a sample the reader uploaded carries
 * `metadata.template_saves`, at most three files, beside any other card
 * (`metadata.type` is "template_save" only when it is the answer's only card).
 * The turn's `completed` event carries the same list as `template_saves`. A
 * tap saves the file with the call "Save as my template" on a sent document
 * already uses (POST /my/templates/from-file); the server then writes the new
 * template's uuid onto every row for that file in the chat.
 */

/** The most files one card shows (the server sends no more). */
export const TEMPLATE_SAVES_MAX = 3;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** One file of the card; `null` for an entry this app cannot read. */
export function readTemplateSaveEntry(value: unknown): TemplateSaveEntry | null {
  const entry = record(value);
  if (!entry) return null;
  const fileId = entry.file_id;
  if (typeof fileId !== 'number' || !Number.isInteger(fileId) || fileId <= 0) return null;
  return {
    fileId,
    fileName: text(entry.file_name) ?? 'Uploaded document',
    template: text(entry.template),
  };
}

/** The files from a list, each once and at most three; `null` when none can be read. */
export function readTemplateSaves(value: unknown): TemplateSaveEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries = value.map(readTemplateSaveEntry).filter((entry): entry is TemplateSaveEntry => entry !== null);
  const unique = entries.filter((entry, at) => entries.findIndex((other) => other.fileId === entry.fileId) === at);
  return unique.length > 0 ? unique.slice(0, TEMPLATE_SAVES_MAX) : null;
}

/** The files a saved answer offers, from `metadata.template_saves` whatever the metadata's type; `null` for none. */
export function readTemplateSaveCard(metadata: unknown): TemplateSaveEntry[] | null {
  return readTemplateSaves(record(metadata)?.template_saves);
}

/**
 * The saved answer's files against those on screen. A file saved on this
 * screen keeps its template while the server's copy still reads none (a read
 * that started before the save). Returns `local` itself when nothing differs,
 * so a read that changes nothing renders nothing.
 */
export function laterTemplateSaves(
  local: readonly TemplateSaveEntry[] | undefined,
  server: readonly TemplateSaveEntry[],
): readonly TemplateSaveEntry[] {
  if (!local) return server;
  const merged = server.map((entry) => {
    if (entry.template) return entry;
    const mine = local.find((other) => other.fileId === entry.fileId);
    return mine?.template ? { ...entry, template: mine.template } : entry;
  });
  const same =
    local.length === merged.length &&
    local.every(
      (entry, at) =>
        entry.fileId === merged[at].fileId && entry.fileName === merged[at].fileName && entry.template === merged[at].template,
    );
  return same ? local : merged;
}

/** The entries with `fileId` saved as `template`; the same array when none changes. */
export function withFileSaved(
  entries: readonly TemplateSaveEntry[],
  fileId: number,
  template: string,
): readonly TemplateSaveEntry[] {
  if (!entries.some((entry) => entry.fileId === fileId && entry.template !== template)) return entries;
  return entries.map((entry) => (entry.fileId === fileId ? { ...entry, template } : entry));
}
