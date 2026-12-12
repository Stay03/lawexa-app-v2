'use client';

import { useMemo } from 'react';

import type { Channel } from '@/types/collab';
import { useSendChannelMessage } from '@/v2/features/channels/message-mutations';
import type { RecordingNotesHost } from './notes-host';

/**
 * A Space channel's actions for its notes cards (notes-host.tsx): the notes
 * open on the channel's sheet (`?panel=notes:{slug}`), a suggestion is sent
 * as the reader's own message tagging Lawexa (`@lawexa …`, which the server
 * answers in the channel), a done suggestion jumps to Lawexa's answer in the
 * feed, and each action item offers "Add to board" in the channel's Space.
 * `null` for a reader who may not post here (a previewer): read only.
 */
export function useChannelNotesHost({
  channel,
  canParticipate,
  openNote,
  jumpToMessage,
}: {
  channel: Channel | undefined;
  canParticipate: boolean;
  openNote: (slug: string) => void;
  jumpToMessage: (messageUuid: string) => void;
}): RecordingNotesHost | null {
  const channelUuid = channel?.uuid ?? '';
  const spaceUuid = channel?.space.uuid ?? '';
  // A thread's task card belongs to its parent channel, with the thread linked.
  const boardChannel = channel?.is_thread ? (channel.parent_channel_uuid ?? null) : channelUuid;
  const threadUuid = channel?.is_thread ? channelUuid : null;
  const { mutateAsync } = useSendChannelMessage(channelUuid);

  return useMemo(() => {
    if (!channelUuid || !canParticipate) return null;
    return {
      openNote: (note) => openNote(note.slug),
      sendSuggestion: async (suggestion, recordingUuid) => {
        try {
          const response = await mutateAsync({
            content: `@lawexa ${suggestion.prompt}`,
            recordingSuggestion: { recording_uuid: recordingUuid, suggestion_id: suggestion.id },
          });
          const ai = response.data.ai;
          if (ai && ai.status !== 'dispatched') {
            return ai.status === 'blocked' ? (ai.reason?.message ?? 'You have reached your AI usage limit.') : 'Lawexa didn’t start on this. Tap it again to retry.';
          }
          return null;
        } catch {
          return 'This wasn’t sent. Check your connection and tap it again.';
        }
      },
      showAnswer: (answerRef) => jumpToMessage(String(answerRef)),
      space: boardChannel ? { uuid: spaceUuid, channelUuid: boardChannel, threadUuid } : null,
    };
  }, [canParticipate, openNote, mutateAsync, jumpToMessage, spaceUuid, channelUuid, boardChannel, threadUuid]);
}
