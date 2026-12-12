'use client';

import { useMemo } from 'react';

import { useV2ChatContext } from '@/v2/features/conversations/conversation/chat-context';
import { useSidePanel } from '@/v2/features/conversations/conversation/side-panel/SidePanelContext';
import type { RecordingNotesHost } from './notes-host';

/**
 * A chat's actions for its notes cards (notes-host.tsx): the notes open in
 * the chat's side panel (`?side=note:{slug}`), a suggestion is sent as the
 * reader's next message, and a done suggestion jumps to Lawexa's answer in
 * the transcript (`jumpToMessage`, the reply quote's jump). `null` where the
 * reader cannot send (the admin view, a Viewer) or the page has no panel that shows notes: the
 * card is then read only.
 */
export function useChatNotesHost(jumpToMessage: (messageId: number) => boolean): RecordingNotesHost | null {
  const chat = useV2ChatContext();
  const panel = useSidePanel();
  const openPanel = panel?.open;
  const showsNotes = panel?.shows('note') ?? false;
  const sendMessage = chat?.canSend ? chat.sendMessage : null;

  return useMemo(() => {
    if (!sendMessage || !openPanel || !showsNotes) return null;
    return {
      openNote: (note) => openPanel({ kind: 'note', slug: note.slug }),
      // The chat's own send: a refusal (out of messages) shows where every send's does.
      sendSuggestion: async (suggestion) => {
        sendMessage(suggestion.prompt);
        return null;
      },
      showAnswer: (answerRef) => {
        const id = typeof answerRef === 'number' ? answerRef : Number(answerRef);
        if (Number.isFinite(id)) jumpToMessage(id);
      },
      space: null,
    };
  }, [sendMessage, openPanel, showsNotes, jumpToMessage]);
}
