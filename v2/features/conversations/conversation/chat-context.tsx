'use client';

import { createContext, useContext, useMemo } from 'react';

import type { QuestionCardAnswer } from '@/types/chat';
import type { RecordingSuggestionLink } from '@/types/recording';
import type { SkillDraftStatus } from '@/types/skill-draft';
import type { TemplateDraftStatus } from '@/types/template-draft';
import type { DraftEditLineFields } from '@/v2/features/notes/types';
import type { OpenCard } from './question-card/open-card';

/**
 * V2 conversation chat context — the v2-native replacement for v1's
 * `lib/contexts/chat-context` (boundary-blocked). Inline result cards (quiz,
 * multi-question, deep-research, next-question) fire follow-up turns through
 * `sendMessage`; the same cards read `isStreaming` to disable their actions
 * while a turn is in flight, and `canSend` to disable them for a reader who
 * may not send (Spaces F4: a space's Viewer, a shared link). The value shape
 * is v1's plus `canSend`, so the ported cards stay a near-verbatim port.
 *
 * `useV2ChatContext()` returns `null` when no provider is mounted (mirrors v1),
 * so a card rendered outside a conversation degrades gracefully rather than
 * throwing.
 */
interface V2ChatContextValue {
  sendMessage: (message: string) => void;
  /**
   * Run a suggested action under a recording's notes: `sendMessage` with the
   * suggestion named, so the server links the answer to it. `null` outside a
   * chat screen, where the notes card offers no suggestions.
   */
  sendSuggestion: ((message: string, link: RecordingSuggestionLink) => Promise<void>) | null;
  isStreaming: boolean;
  /** Whether the reader may send in this chat (the controller's `canSend`). */
  canSend: boolean;
  /** The open chat's id: a step's result is fetched under it (tools/use-tool-result.ts). */
  conversationId: string;
  /**
   * A draft save or restore answered: draw, move or take away the chat's
   * "edited" line at once (draft/draft-edit-line.ts; Stay, 30 October 2026,
   * 02:16Z, thread 1e44eb39). Stable: it only reaches the chat's engine.
   */
  applyDraftEditLine: (answer: DraftEditLineFields) => void;
  /**
   * The chat's open question card, when this reader may answer it (question
   * cards, design B): the row that asks draws its questions. Null otherwise.
   */
  cardQuestions: CardQuestions | null;
  /**
   * A skill draft's card was saved or set aside on this screen (the skills
   * tool): the rows show the server's new status at once. Stable: it only
   * reaches the chat's engine. A no-op outside a chat screen.
   */
  settleSkillDraft: (draft: string, status: SkillDraftStatus) => void;
  /** The same for a template draft's card, with the template it became. A no-op outside a chat screen. */
  settleTemplateDraft: (draft: string, status: TemplateDraftStatus, template?: string | null) => void;
  /**
   * The server started a turn from this screen without a send (an owner's
   * yes to using their own template in a Space, thread 9ae498ae): the chat
   * follows its stream. A no-op outside a chat screen.
   */
  followResumedTurn: (executionId: string) => void;
  /** A Space chat: Lawexa may ask the reader before using their own template or skill. */
  inSpace: boolean;
  /**
   * The reader saved an uploaded sample as a template (thread b2cb6b2a): every
   * row offering that file shows it saved. A no-op outside a chat screen.
   */
  settleTemplateSave: (fileId: number, template: string) => void;
  /**
   * The reader owns this chat, it is known, and it is not confidential: the
   * only reader a "Save as my template" card is for, since the server saves
   * only the reader's own upload. False outside a chat screen.
   */
  ownsChat: boolean;
}

export interface CardQuestions {
  open: OpenCard;
  /** Send the answers: resolves with the refusal's sentence, or null when they went. */
  answer: (answers: QuestionCardAnswer[]) => Promise<string | null>;
  /** Nothing can be sent yet (the chat loads, a turn runs, another member's turn holds it). */
  held: boolean;
}

const settleNothing = () => {};

const V2ChatContext = createContext<V2ChatContextValue | null>(null);

export function V2ChatProvider({
  children,
  sendMessage,
  sendSuggestion = null,
  isStreaming,
  canSend,
  conversationId,
  applyDraftEditLine,
  cardQuestions = null,
  settleSkillDraft = settleNothing,
  settleTemplateDraft = settleNothing,
  followResumedTurn = settleNothing,
  inSpace = false,
  settleTemplateSave = settleNothing,
  ownsChat = false,
}: {
  children: React.ReactNode;
  sendMessage: (message: string) => void;
  sendSuggestion?: ((message: string, link: RecordingSuggestionLink) => Promise<void>) | null;
  isStreaming: boolean;
  canSend: boolean;
  conversationId: string;
  applyDraftEditLine: (answer: DraftEditLineFields) => void;
  cardQuestions?: CardQuestions | null;
  settleSkillDraft?: (draft: string, status: SkillDraftStatus) => void;
  settleTemplateDraft?: (draft: string, status: TemplateDraftStatus, template?: string | null) => void;
  followResumedTurn?: (executionId: string) => void;
  inSpace?: boolean;
  settleTemplateSave?: (fileId: number, template: string) => void;
  ownsChat?: boolean;
}) {
  // Stable value — only changes when the streaming flag (or `canSend`) flips, never per token
  // (tokens flow through the per-message streaming store, not this context), so
  // the card subtree never re-renders on stream growth.
  const value = useMemo<V2ChatContextValue>(
    () => ({
      sendMessage,
      sendSuggestion,
      isStreaming,
      canSend,
      conversationId,
      applyDraftEditLine,
      cardQuestions,
      settleSkillDraft,
      settleTemplateDraft,
      followResumedTurn,
      inSpace,
      settleTemplateSave,
      ownsChat,
    }),
    [
      sendMessage,
      sendSuggestion,
      isStreaming,
      canSend,
      conversationId,
      applyDraftEditLine,
      cardQuestions,
      settleSkillDraft,
      settleTemplateDraft,
      followResumedTurn,
      inSpace,
      settleTemplateSave,
      ownsChat,
    ],
  );
  return <V2ChatContext.Provider value={value}>{children}</V2ChatContext.Provider>;
}

export function useV2ChatContext(): V2ChatContextValue | null {
  return useContext(V2ChatContext);
}
