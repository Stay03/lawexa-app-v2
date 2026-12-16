'use client';

import { useMemo, useState } from 'react';

import { Skeleton } from '@/components/ui/skeleton';

import { isEventMessage } from '@/types/chat';
import type { EngineMessage, StreamingSource } from '@/v2/runtime/chat-engine/types';
import { lastTurnRow } from '@/v2/runtime/turn-rows';
import { useStreamingText } from '@/v2/runtime/chat-engine/use-conversation-stream';
import { useV2ChatContext } from '../chat-context';
import { ChatSidePanel } from '../side-panel/ChatSidePanel';
import { useSidePanel } from '../side-panel/SidePanelContext';
import { draftStatus, draftsIn, type DraftBlock } from './draft-blocks';
import { locateDraft } from './draft-ordinals';
import { DRAFT_DOCUMENT, DraftBar, DraftEditor } from './DraftEditor';
import { DraftChangesView } from './DraftChangesView';
import { DraftDocument } from './DraftCard';
import { draftGroupKey, draftKeysByMessage, draftVersionTitle } from './draft-versions';
import { newestFinished } from './draft-note-state';
import { DraftVersionSwitch } from './DraftVersionSwitch';
import { useDraftNotesSource } from './draft-notes-source';
import { DraftHeaderSlot } from './draft-header-slot';
import { DraftSubtitle } from './DraftSubtitle';

/**
 * "Show changes" as the reader last set it, kept while they step between a
 * draft's versions: the panel is drawn again for each version (keyed by
 * ordinal), so state inside it would reset every step. Off on each page load.
 */
let rememberedShowChanges = false;

/** A saved draft by its place in the chat; `null` for one not (yet) saved. */
/** Draft `ordinal`'s group in the chat's order (chatDraftKeys); `null` when not in a saved answer. */
function draftKeyAt(messages: readonly EngineMessage[], ordinal: number): string | null {
  const place = locateDraft(messages, ordinal);
  if (!('messageId' in place)) return null;
  return draftKeysByMessage(messages).get(place.messageId)?.[place.index] ?? null;
}

function draftAt(messages: readonly EngineMessage[], ordinal: number): DraftBlock | null {
  const place = locateDraft(messages, ordinal);
  if (!('messageId' in place)) return null;
  const message = messages.find((candidate) => candidate.id === place.messageId);
  return message ? (draftsIn(message.content)[place.index] ?? null) : null;
}

/**
 * DraftPanel — draft N of this chat in the side panel (`?side=draft:N`).
 *
 * It finds the draft by its place (draft-ordinals.ts): in a saved answer's
 * text, or, past them, in the answer still streaming, read live so the panel
 * shows the draft as it is written. A draft that is no longer in the chat (an
 * old link, a regenerated answer) says so rather than showing another. One not
 * found while the answer is still due (Lawexa is writing, or the transcript
 * ends on the question) is waited for instead: the case page's chat moving to
 * its docked frame mid-turn showed "no longer in the chat" until the answer
 * arrived (Lucy's recording, 25 October 2026).
 *
 * While Lawexa is still writing it, the draft reads as it arrives. Once it
 * is finished it opens in the editor (DraftEditor.tsx): the reader edits it
 * with the note editor's controls, font type and size included, and saves it
 * as a note.
 *
 * On a computer the panel is `bare` (take B2, Stay 24 October 2026): no title
 * and no word count, which the chat's draft card already shows; the panel
 * starts with its one bar (DraftEditor.tsx), and while the draft is written
 * that bar holds only the close. The phone sheet keeps its header.
 *
 * A draft Lawexa has written more than once (draft-versions.ts) gets a strip
 * under the bar to step between its versions, and saves and downloads under
 * "Title (Version 2)", so each version is its own note and its own file.
 */
export function DraftPanel({
  ordinal,
  messages,
  streamingText,
}: {
  ordinal: number;
  messages: readonly EngineMessage[];
  streamingText: StreamingSource;
}) {
  const place = locateDraft(messages, ordinal);
  const streamingMessage = 'streamingIndex' in place ? messages.findLast((message) => !isEventMessage(message) && message.isStreaming) : undefined;
  const live = useStreamingText(streamingText, streamingMessage?.id ?? '');
  const chat = useV2ChatContext();
  // The admin view names its chat through the draft notes' source (it has no chat context).
  const source = useDraftNotesSource();
  const conversationId = chat?.conversationId ?? source.conversationId ?? undefined;
  const panel = useSidePanel();
  const space = panel?.space ?? null;
  // The reader's choice on this version, once they make one; until then the last one they made.
  const [showChangesChoice, setShowChanges] = useState<boolean | null>(null);
  // The header's boxes the editor draws into: download and ···, and the line while typing (draft-header-slot.ts).
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [editingSlot, setEditingSlot] = useState<HTMLElement | null>(null);
  const headerSlots = useMemo(() => ({ actions: actionsSlot, editing: editingSlot }), [actionsSlot, editingSlot]);

  const savedMessage = 'messageId' in place ? messages.find((candidate) => candidate.id === place.messageId) : undefined;
  // The answer holding the draft has ended, and so is saved: the server saves it before it
  // sends the turn's `completed`, and the chat stops streaming only after that (its row
  // stops streaming earlier, at `text_done`).
  const answerDone =
    savedMessage !== undefined && (isEventMessage(savedMessage) || !savedMessage.isStreaming) && !chat?.isStreaming;
  let draft: DraftBlock | null = null;
  if ('messageId' in place) {
    draft = savedMessage ? (draftsIn(savedMessage.content)[place.index] ?? null) : null;
  } else if (streamingMessage) {
    draft = draftsIn(live, true)[place.streamingIndex] ?? null;
  }

  // A line under the question (the draft "edited" line) does not answer it.
  const answerDue = Boolean(chat?.isStreaming) || lastTurnRow(messages)?.role === 'user';
  if (!draft && answerDue) {
    return (
      <ChatSidePanel label="Draft" title="Draft" closeAt="start" bare>
        <DraftBar />
        <div role="status" className="space-y-3 px-5 py-8 xl:px-12">
          <span className="sr-only">Lawexa is still writing this draft.</span>
          <Skeleton className="h-5 w-2/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </ChatSidePanel>
    );
  }

  if (!draft) {
    return (
      <ChatSidePanel label="Draft" title="Draft" closeAt="start" bare>
        <DraftBar />
        <p className="px-5 py-8 text-sm text-muted-foreground xl:px-12">
          This draft is no longer in the chat. Ask Lawexa to write it again.
        </p>
      </ChatSidePanel>
    );
  }

  const groupKey = draftKeyAt(messages, ordinal) ?? draftGroupKey(draft);
  const version = panel?.draftVersion(ordinal, groupKey) ?? null;
  // SHOW CHANGES (Stay, 27 October 2026): version 2 and later, against the
  // version before, both as Lawexa wrote them and both finished.
  const previous =
    version && version.version >= 2 ? draftAt(messages, version.ordinals[version.version - 2]) : null;
  // A version made by an edit to part of the draft (thread 803b7234) opens
  // showing its changes, which are what the reader asked for. It is compared
  // against the exact text the edit was applied to: the person's own edited
  // text, which the server sends only when they changed the version before
  // (Techlead 3f293dc2, a9c46e69), so their edits are never shown as Lawexa's;
  // else that version as Lawexa wrote it.
  const editBase =
    draft.fromEdit && draft.id && draft.version && savedMessage && !isEventMessage(savedMessage)
      ? (savedMessage.draftEditBases?.[`${draft.id}:${draft.version}`] ?? null)
      : null;
  const before = editBase ?? (previous?.complete ? previous.body : null);
  const comparable = draft.complete && before !== null;
  const showChanges = showChangesChoice ?? (draft.fromEdit === true || rememberedShowChanges);
  const changes = comparable
    ? {
        on: showChanges,
        onChange: (on: boolean) => {
          rememberedShowChanges = on;
          setShowChanges(on);
        },
      }
    : null;
  const versionSwitch = <DraftVersionSwitch version={version} changes={changes} />;

  return (
    <ChatSidePanel
      label="Draft"
      title={draft.title}
      subtitle={<DraftSubtitle reading={draftStatus(draft, Boolean(streamingMessage))} editingRef={setEditingSlot} />}
      closeAt="start"
      actions={<div ref={setActionsSlot} className="contents" />}
      bare
    >
      <DraftHeaderSlot.Provider value={headerSlots}>
        {draft.complete && conversationId ? (
          <DraftEditor
            conversationId={conversationId}
            ordinal={ordinal}
            title={draftVersionTitle(draft.title, version)}
            markdown={draft.body}
            font={{ font: draft.font, size: draft.size }}
            space={space}
            versionSwitch={versionSwitch}
            // Show changes in place of the document, with the note menu still there (Techlead d5d5ddaf).
            changesView={
              comparable && showChanges && before !== null && version ? (
                <DraftChangesView
                  before={before}
                  after={draft.body}
                  font={{ font: draft.font, size: draft.size }}
                  previousNumber={version.version - 1}
                />
              ) : null
            }
            groupKey={groupKey}
            latestOrdinal={newestFinished(version?.ordinals ?? [ordinal], (at) => draftAt(messages, at)?.complete === true, ordinal)}
            answerDone={answerDone}
          />
        ) : (
          <div className="@container/draft">
            <DraftBar />
            {versionSwitch}
            <article className={DRAFT_DOCUMENT}>
              {/*
                ONE READER, WHILE IT IS WRITTEN AND AFTER. An unfinished draft is
                drawn as the document a finished one is, read only: a template's
                centred and right-aligned lines, the signature table, headings
                and numbering as written. It used to stream as the chat's
                Markdown text, which shows a template's <p style="text-align: …">
                lines as tags (Arthur's garnishee draft, 18 November 2026, thread
                83151a13). The reader leaves a half-typed last tag unshown, and
                DraftDocument defers each re-read, so typing stays smooth.
                Editing, download and compare wait for a finished version.
              */}
              <DraftDocument draft={draft} />
            </article>
          </div>
        )}
      </DraftHeaderSlot.Provider>
    </ChatSidePanel>
  );
}
