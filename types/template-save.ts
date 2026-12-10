/**
 * One uploaded sample an answer used, offered as "Save as my template"
 * (Arthur's option B, thread b2cb6b2a; Backend's contract, 10 December 2026).
 * `template` is the template it became, once the reader saved it: the server
 * writes it back onto every row for that file in the chat.
 */
export interface TemplateSaveEntry {
  fileId: number;
  fileName: string;
  template: string | null;
}
