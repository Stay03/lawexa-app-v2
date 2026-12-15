'use client';

import { createContext, useContext } from 'react';

import type { RecordingNotesNote, RecordingSuggestion } from '@/types/recording';

/**
 * What the page around a notes card lets it do (thread e425b882, Arthur's yes
 * 12 December 2026). A chat and a Space channel each send and open things
 * their own way, so each provides this once, around its messages:
 *
 * - `openNote`: tap the finished notes to edit them in the note editor beside
 *   the messages (the draft card's pattern: saves as you type, no Save button).
 * - `sendSuggestion`: a suggested action sends its prompt at once, as the
 *   reader's own message, in the same chat or as a tag to Lawexa in the channel.
 * - `showAnswer`: a done suggestion links to Lawexa's answer.
 * - `space`: notes posted in a Space offer "Add to board" on each action item.
 *
 * With no host (a page that shows notes but can do nothing with them), the
 * card is read only: no tap to edit, no suggestion buttons, no board.
 */
export interface RecordingNotesHost {
  openNote: (note: RecordingNotesNote) => void;
  /** Resolves with the sentence to show when it was not sent or Lawexa refused it, else `null`. */
  sendSuggestion: (suggestion: RecordingSuggestion, recordingUuid: string) => Promise<string | null>;
  /** Lawexa's answer: its id in a chat, its uuid in a Space channel. */
  showAnswer: (answerRef: string | number) => void;
  /** The Space, its top-level channel, and the thread when the notes sit in one: a task's card goes there. */
  space: NotesSpace | null;
}

/** Where a task made from these notes belongs on the Space's board. */
export interface NotesSpace {
  uuid: string;
  channelUuid: string;
  threadUuid: string | null;
}

const RecordingNotesHostContext = createContext<RecordingNotesHost | null>(null);

export const RecordingNotesHostProvider = RecordingNotesHostContext.Provider;

/** The page's actions for notes cards, or `null` where the notes are read only. */
export function useRecordingNotesHost(): RecordingNotesHost | null {
  return useContext(RecordingNotesHostContext);
}
