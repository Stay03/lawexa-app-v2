'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@/lib/stores/authStore';
import { useV2Session } from '@/v2/runtime/session-context';
import type { RecordingSuggestionLink } from '@/types/recording';
import type { MessageReplyTo, QuestionCardAnswer } from '@/types/chat';
import { answersLine, answersMessage, labeledAnswers } from '@/lib/utils/question-card';
import { openCardOf } from './question-card/open-card';
import { REPLY_DRAFT, quoteTone, replyDraftKey, savedIdOf } from './reply-target';
import { writeDraft } from './draft-store';
import { memberColourIndex } from './member-colour';
import { colourRosterFor } from './record-roster';
import {
  useConversationController,
  type ConversationEmbed,
} from './useConversationController';
import { ConversationMasthead } from './ConversationMasthead';
import { MessageList } from './MessageList';
import { ConfidentialBanner } from './ConfidentialBanner';
import { BackgroundJobsProvider } from './background-jobs/context';
import { agentsPill } from './agents/agents-pill';
import { AgentChainProvider } from './agents/context';
import { useStopChain } from './agents/use-stop-chain';
import { ConversationActions } from './ConversationActions';
import { V2ChatProvider, type CardQuestions } from './chat-context';
import { GameOverlay } from '@/v2/features/channels/quiz/GameOverlay';
import { LiveQuizBar, useRoomLiveGame } from '@/v2/features/channels/quiz/LiveQuizBar';
import {
  LiveQuizRoomProvider,
  type LiveQuizRoomValue,
} from '@/v2/features/channels/quiz/live-quiz-room-context';
import { QuizLibrarySheet } from '@/v2/features/channels/quiz/QuizLibrarySheet';
import { useSpaceLiveQuiz } from '@/v2/features/channels/quiz/use-space-live-quiz';
import { DocumentExportScope } from './markdown/document-export';
import {
  clearEmbeddedComposer,
  publishEmbeddedComposer,
  reportFollowUpRefusal,
} from './embedded-composer';
import { clearRouteComposer, publishRouteComposer, stageRouteReply } from './route-composer';
import { draftOffsets } from './draft/draft-ordinals';
import { applyDraftEditLine } from './draft/draft-edit-line';
import type { DraftEditLineFields } from '@/v2/features/notes/types';
import { draftGroupTitle, draftKeysByMessage, draftKeysFor, draftVersion, draftVersionIndex, type KeyedDraft } from './draft/draft-versions';
import { SidePanelProvider, SidePanelValueProvider } from './side-panel/SidePanelContext';
import { useSidePanelHost } from './side-panel/side-panel-host';
import { SidePanelSlot } from './side-panel/SidePanelSlot';
import type { UserBoxDoneResult } from '@/types/user-box';
import { useScreenHold } from '@/v2/runtime/screen-hold';

/** The composer's height, read by the transcript's bottom padding and the
 *  jump-to-latest pill (MessageList). On a chat's own route the shell's docked
 *  box writes it on the root element (`ChatDock`); under an external composer
 *  the box is below the screen in flow, so the screen pins it to 0px. */
const DOCK_HEIGHT_VAR = '--v2-conv-dock-h';
const NO_DOCK_CLEARANCE = { [DOCK_HEIGHT_VAR]: '0px' } as CSSProperties;

/**
 * ConversationScreen — the v2 `/c/[id]` client root. Mounts the controller (engine
 * + privacy resolvers + handoff/recovery), renders the transcript in the shell's
 * content region, and publishes the docked box's state (ChatDock). Carries the
 * server-renderable `data-v2-marker="V2-CONVERSATION"`.
 *
 * THE BOX IS THE SHELL'S, AND STILL FLOATS (message box B, Stay, 17 October 2026).
 * On its own route the chat's message box is `ChatDock`, in the AppShell's dock slot,
 * so it is one element from the tap's first frame to the chat (see ChatDock.tsx). This
 * screen PUBLISHES what the box needs (route-composer.ts) and draws the transcript.
 * The box still floats OVER the transcript's bottom, as the owner asked when the dock
 * was an opaque band below it (the floating-pill round): a shell.css rule lifts the
 * dock row onto the content row while it holds the box, with nothing painted behind
 * it, so the transcript scrolls under the pill. It is a grid item, never
 * `position: fixed`, so the keyboard inset that shrinks the shell lifts it
 * (use-keyboard-inset.ts). The transcript reserves its bottom padding from
 * `--v2-conv-dock-h`, which the box measures onto the root element.
 *
 * Embedded (the case page's side chat), the host owns the box below this screen in
 * flow and reads the embedded surface; the screen pins the clearance to 0px.
 *
 * OWNERSHIP ID FROM CONTEXT (privacy-relevant — read this before changing it).
 * `serverUserId` is the SERVER-VERIFIED user id the controller compares against the
 * conversation's owner to decide composer vs. view-only. It used to arrive as a prop
 * from `app/v2/c/[id]/page.tsx`, which had to `await verifySession()` to produce it —
 * an uncached `/auth/me` round trip on every navigation, so the route skeleton covered a
 * wait on Laravel every time. (That skeleton is now absent on a return trip as well: the
 * page exports `unstable_dynamicStaleTime`, so the router serves the segment from its
 * cache instead of re-fetching it.) It now comes from `<V2SessionProvider>`, which
 * the v2 layout populates
 * from ITS `verifySession()` call. The value is byte-for-byte the same
 * (`session?.user.id ?? null`), produced by the same server-only DAL call against the
 * same backend; only the delivery path changed. It is NEVER derived from cookie
 * presence or from any client-held identity, and `null` (signed out / unverifiable)
 * still means "not the owner" — the strictly safe direction. The backend remains the
 * real authority: the transcript fetch is authorized independently and 401s on its own.
 */
export function ConversationScreen({
  conversationId,
  embed,
  jumpTo = null,
  initialGameUuid = null,
  initialSide = null,
}: {
  conversationId: string;
  /** Present when this screen lives inside another route (the case page's
   *  side chat) — see `ConversationEmbed` on the controller. */
  embed?: ConversationEmbed;
  /** A message to go to once the chat has opened (`/c/{id}?m={id}`, a notification). */
  jumpTo?: number | null;
  /** A Space chat's live quiz to open over it once the chat has opened (`?game=`). */
  initialGameUuid?: string | null;
  /** The page's `?side=` (a panel beside the chat), so the server draws it as the browser will. */
  initialSide?: string | null;
}) {
  const { userId: serverUserId } = useV2Session();
  const controller = useConversationController(conversationId, serverUserId, embed);
  const { stream } = controller;
  const {
    messages,
    streamingText,
    reasoning,
    isStreaming,
    isCancelling,
    error,
    retryLastMessage,
    upsertEvent,
    removeEvent,
    setSkillDraftStatus,
    setTemplateDraftStatus,
    setTemplateSaved,
  } = stream;
  // A draft save's "edited" line, drawn at once for the reader who saved
  // (draft/draft-edit-line.ts). The engine's own functions, so this never changes.
  const onDraftEditLine = useCallback(
    (answer: DraftEditLineFields) => applyDraftEditLine({ upsertEvent, removeEvent }, answer),
    [upsertEvent, removeEvent],
  );
  // Done on Lawexa's machine continued a chat (Userbox v1): follow its new
  // turn here, or open the chat it continued.
  const router = useRouter();
  const { followResumedTurn } = controller;
  const onMachineResumed = useCallback(
    (result: UserBoxDoneResult) => {
      if (!result.execution_id) return;
      if (result.conversation_uuid && result.conversation_uuid !== conversationId) {
        router.push(`/c/${result.conversation_uuid}`);
        return;
      }
      followResumedTurn(result.execution_id);
    },
    [conversationId, followResumedTurn, router],
  );
  // An answer being written: nothing pops up over it (screen-hold.ts).
  useScreenHold(isStreaming);
  // Each person's colour in a space chat (member-colour.ts): the roster's order,
  // then anyone else who asked, by first appearance. A row this client drew for
  // the reader carries no author yet, so it takes the reader's own uuid.
  const viewerUuid = useAuthStore((state) => state.user?.uuid ?? null);

  /* ── The chat's Space's live quiz (live quiz in Spaces, 7a007a8c) ──────────
     In a Space chat on its own route, its members see the Space's live bar
     and open its games over the chat; its Owner and Contributors host from
     the chat's menu, and a game hosted here writes its live and finished
     lines into this chat. Embedded (the case side chat) and confidential
     chats have no Space, so no quiz. */
  const { spacePlace } = controller;
  const liveQuiz = useSpaceLiveQuiz({
    seat:
      embed || controller.isConfidential || spacePlace === null
        ? null
        : spacePlace === undefined
          ? undefined
          : {
              uuid: spacePlace.space.uuid,
              name: spacePlace.space.name,
              isMember: spacePlace.role !== null,
              contentRole: spacePlace.role,
            },
    conversationUuid: conversationId,
    initialGameUuid: embed ? null : initialGameUuid,
  });
  const { room: quizRoom, isMember: inQuizRoom, openGame, setHostOpen } = liveQuiz;
  const quizRoomValue = useMemo<LiveQuizRoomValue | null>(
    () => (quizRoom && inQuizRoom ? { room: quizRoom, viewerId: serverUserId, openGame } : null),
    [quizRoom, inQuizRoom, serverUserId, openGame],
  );
  const openHostQuiz = useCallback(() => setHostOpen(true), [setHostOpen]);
  // While the live bar shows, the transcript starts below it, as below the
  // confidential banner: on a phone the transcript otherwise pulls up under
  // the see-through header and its lines showed between the header and the
  // bar (fixture pictures, 11 November 2026).
  const quizBarShown = useRoomLiveGame(quizRoomValue?.room ?? null, serverUserId) !== null;
  // The record's own roster when it lists every asker, else the members read
  // (record-roster.ts).
  const { spaceRoster, recordRoster } = controller;
  const memberColours = useMemo(() => {
    const asked: string[] = [];
    for (const message of messages) {
      if (message.role === 'user' && message.author?.uuid) asked.push(message.author.uuid);
    }
    const roster = colourRosterFor(recordRoster, spaceRoster, asked);
    return roster ? memberColourIndex(roster, asked) : null;
  }, [recordRoster, spaceRoster, messages]);
  // Each answer's draft offset, so a draft card and the side panel name the
  // same draft (draft-ordinals.ts). Counted from saved text; a streaming flush
  // does not change `messages`, so this does not run per word.
  const offsets = useMemo(() => draftOffsets(messages), [messages]);
  // The same drafts by group, so a card reads "Version 2" (draft-versions.ts).
  const { draftVersions, draftTitles, draftKeys } = useMemo(() => {
    const index = draftVersionIndex(messages);
    const savedKeys = draftKeysByMessage(messages);
    return {
      // One answer's draft groups in the chat's order: a saved answer's from the
      // transcript, one still arriving continuing after them (draft-versions.ts).
      draftKeys: (messageId: string | null, drafts: readonly KeyedDraft[]) => {
        const saved = messageId ? savedKeys.get(messageId) : undefined;
        return saved && saved.length === drafts.length ? saved : draftKeysFor(messages, messageId, drafts);
      },
      draftVersions: (ordinal: number, key: string) => draftVersion(index, ordinal, key),
      // A draft's newest title, so an edit's card names the draft it changes.
      draftTitles: (key: string) => draftGroupTitle(index, key),
    };
  }, [messages]);
  // Embedded, the page around the chat may show its side panel (the case
  // page's draft editor, side-panel-host.tsx).
  const panelHost = useSidePanelHost();
  // External-composer embedding (the case chat's ONE screen): the HOST owns the
  // composer element, this screen owns the conversation — so it renders the
  // transcript only and PUBLISHES its composer-facing surface through the
  // embedded-composer store (the header-context idiom; effect-time writes).
  const externalComposer = embed?.composer === 'external';
  const {
    jurisdiction,
    setJurisdiction,
    isConfidential,
    isRedacted,
    redactionCategories,
    isOwner,
    canSend,
    viewOnlyReason,
    sendHeldBy,
    canStop,
    isOwnerResolved,
    submit: controllerSubmit,
    stop: controllerStop,
  } = controller;
  // The question card the chat ends with, if it is still open (question cards,
  // design B, Arthur's pick, 13 November 2026): its questions are part of
  // Lawexa's answer, where it asked, and that row draws them. The answers go
  // as one send. A confidential chat saves nothing: its card has no id, and
  // its answers go as the plain message the server would have written for
  // them. Answers cannot be changed afterwards (Stay, 12 November): to change
  // something, the reader tells Lawexa.
  const questionCard = useMemo(() => openCardOf(messages, isConfidential), [messages, isConfidential]);
  const answerCard = useCallback(
    async (answers: QuestionCardAnswer[]): Promise<string | null> => {
      if (!questionCard || !canSend) return null;
      const { questions } = questionCard.card;
      const message =
        questionCard.cardMessageId === null ? answersMessage(questions, answers) : answersLine(questions, answers);
      // The labels and questions are for this row's bubble; the engine sends the answers without them.
      const shown = { cardMessageId: questionCard.cardMessageId, answers: labeledAnswers(questions, answers), questions };
      const outcome = await controllerSubmit(message, [], null, shown);
      return outcome ? outcome.refused || null : null;
    },
    [questionCard, canSend, controllerSubmit],
  );
  useEffect(() => {
    if (!externalComposer) return;
    publishEmbeddedComposer({
      conversationId,
      jurisdiction,
      setJurisdiction,
      isConfidential,
      isRedacted,
      redactionCategories,
      isStreaming,
      isCancelling,
      isOwner,
      canSend,
      viewOnlyReason,
      sendHeldBy,
      canStop,
      isOwnerResolved,
      submit: controllerSubmit,
      stop: controllerStop,
      questionCard,
      answerCard,
    });
  }, [
    externalComposer,
    conversationId,
    jurisdiction,
    setJurisdiction,
    isConfidential,
    isRedacted,
    redactionCategories,
    isStreaming,
    isCancelling,
    isOwner,
    canSend,
    viewOnlyReason,
    sendHeldBy,
    canStop,
    isOwnerResolved,
    controllerSubmit,
    controllerStop,
    questionCard,
    answerCard,
  ]);
  useEffect(() => {
    if (!externalComposer) return;
    return () => clearEmbeddedComposer(conversationId);
  }, [externalComposer, conversationId]);
  // NOT `stream.isLoadingHistory` — that flag only covers the device-owned
  // IndexedDB load. The controller's flag is the union of both history paths AND-ed
  // with "there is nothing to show yet", so a conversation served from the
  // transcript cache never renders a skeleton over content it already has.
  const { isLoadingHistory, showHistorySkeleton } = controller;
  // The first SKELETON_HOLD_MS of a wait draw nothing, transcript and composer
  // alike, so a copy read from the device in that time is not preceded by a
  // skeleton flash (skeleton-hold.ts).
  const holdingSkeleton = isLoadingHistory && !showHistorySkeleton;
  // For the rows: the open card's questions, when this reader may answer them.
  // Held while the chat loads, a turn runs or another member's turn holds the
  // chat; they stay on screen then, so a refused answer keeps its choices.
  const cardQuestions = useMemo<CardQuestions | null>(
    () =>
      questionCard && canSend && isOwnerResolved
        ? { open: questionCard, answer: answerCard, held: isLoadingHistory || isStreaming || sendHeldBy !== null }
        : null,
    [questionCard, canSend, isOwnerResolved, answerCard, isLoadingHistory, isStreaming, sendHeldBy],
  );

  // Whether the reader has scrolled up from the bottom; set by MessageList's
  // scroll handler, read by the composer's chip row (#16).
  const [scrolledUp, setScrolledUp] = useState(false);

  // Inline result cards fire follow-up turns through this (no attachments).
  // Depends on the STABLE `controller.submit` (a useCallback), not the whole
  // controller object, so the card subtree's context value doesn't churn.
  //
  // A reader who may not send gets disabled card actions (the context's
  // `canSend`), and this refuses too, as the server would. A follow-up the
  // server refuses (Spaces F4: another member's turn, or the reader was made a
  // Viewer) is given back to the composer as its draft, with the sentence the
  // composer shows for its own refused sends: this screen's pill through its
  // handle, or, with an external composer, the host's through the surface.
  const submit = controller.submit;
  const sendFollowUp = useCallback(
    (message: string) => {
      if (!canSend) return;
      void (async () => {
        const outcome = await submit(message, []);
        if (!outcome) return;
        // To whichever box this chat has: the case host's, or the shell's dock.
        reportFollowUpRefusal({ conversationId, text: message, sentence: outcome.refused });
      })();
    },
    [canSend, submit, conversationId],
  );
  // A suggested action under a recording's notes: the same send, carrying the
  // suggestion so the server links this turn's answer to it (notes-host.tsx).
  const sendSuggestion = useCallback(
    // Settles when the send does, so the card's double-tap guard holds until then.
    async (message: string, link: RecordingSuggestionLink) => {
      if (!canSend) return;
      const outcome = await submit(message, [], null, null, null, link);
      if (!outcome) return;
      reportFollowUpRefusal({ conversationId, text: message, sentence: outcome.refused });
    },
    [canSend, submit, conversationId],
  );

  // Replies (Stay, 14 October 2026): in a space chat where the reader may
  // send, a message's Reply stages its quote in this screen's composer. Not in a
  // personal chat (the server takes replies there, the app offers none this
  // round), and not with an external composer, which this screen cannot reach.
  const canReply = controller.showAuthors && canSend && !externalComposer && !isConfidential;
  // Staged through the draft store, not only the composer's handle: the
  // transcript can be on screen (drawn from the device's copy) while the
  // composer is still its skeleton, and a Reply pressed then reached no
  // composer and was lost (WebKit rendered check, 15 October 2026). The draft
  // holds it, the composer shows it when it mounts, and the docked box, when it
  // is up, also puts the caret in it (`stageRouteReply`).
  const stageReply = useCallback(
    (target: MessageReplyTo) => {
      writeDraft(replyDraftKey(conversationId), REPLY_DRAFT, target);
      stageRouteReply(conversationId, target);
    },
    [conversationId],
  );
  // The quote bar in the quoted person's colour, as the reply's quote will be.
  const quoteToneOf = useCallback((replyTo: MessageReplyTo) => quoteTone(replyTo, memberColours), [memberColours]);

  // "Ask again" refused (a colleague's turn, or a demotion): the sentence in
  // the composer's banner, as for a refused send. Its question is already on
  // screen, so there is no text to give back.
  const regenerate = controller.regenerate;
  const askAgain = useCallback(() => {
    void (async () => {
      const outcome = await regenerate();
      if (!outcome) return;
      reportFollowUpRefusal({ conversationId, text: null, sentence: outcome.refused });
    })();
  }, [regenerate, conversationId]);

  // ── The docked box (route-composer.ts) ────────────────────────────────────
  // On its own route the chat's box is the shell's (`ChatDock`), so the screen
  // publishes what the box needs and the box draws it. Under an external
  // composer the host's box reads the embedded surface above instead.
  const terminal =
    error === 'confidential_transcript_lost' || error === 'not_found' || controller.isGoneOnServer;
  const { agentChain } = controller;
  // The line over the box while the agents work, and the one Stop for all of them (Stay's LawexaD design,
  // 17 December 2026). Keyed by the rows' roles and saved ids, not the rows, which change at every streamed word.
  const pillRows = messages.map((message) => `${message.role}:${savedIdOf(message) ?? ''}`).join(',');
  const agents = useMemo(
    () =>
      agentsPill(agentChain, conversationId, {
        isStreaming,
        messages: pillRows
          ? pillRows.split(',').map((row) => {
              const [role, id] = row.split(':');
              return { role, savedId: id ? Number(id) : null };
            })
          : [],
      }),
    [agentChain, conversationId, isStreaming, pillRows],
  );
  const heldIds = useMemo(() => agentChain?.held_messages.map((held) => held.id) ?? [], [agentChain]);
  const { stop: stopAgents, stopping: stoppingAgents, problem: agentsProblem } = useStopChain(conversationId, heldIds);
  const { mentionOptions, lawexaTagOnly, spaceUuid } = controller;
  useEffect(() => {
    if (externalComposer) return;
    publishRouteComposer({
      conversationId,
      terminal,
      holdingSkeleton,
      isOwnerResolved,
      canSend,
      viewOnlyReason,
      holdSend: isLoadingHistory,
      showMeta: !scrolledUp,
      jurisdiction,
      setJurisdiction,
      isConfidential,
      isRedacted,
      redactionCategories,
      isStreaming,
      isCancelling,
      sendHeldBy,
      canStop,
      submit: controllerSubmit,
      stop: controllerStop,
      questionCard,
      answerCard,
      agents,
      stopAgents,
      stoppingAgents,
      agentsProblem,
      mentionOptions,
      lawexaTagOnly,
      quoteToneOf,
      spaceUuid,
    });
  }, [
    externalComposer,
    conversationId,
    terminal,
    holdingSkeleton,
    isOwnerResolved,
    canSend,
    viewOnlyReason,
    isLoadingHistory,
    scrolledUp,
    jurisdiction,
    setJurisdiction,
    isConfidential,
    isRedacted,
    redactionCategories,
    isStreaming,
    isCancelling,
    sendHeldBy,
    canStop,
    controllerSubmit,
    controllerStop,
    questionCard,
    answerCard,
    mentionOptions,
    lawexaTagOnly,
    quoteToneOf,
    spaceUuid,
    agents,
    stopAgents,
    stoppingAgents,
    agentsProblem,
  ]);
  useEffect(() => {
    if (externalComposer) return;
    return () => clearRouteComposer(conversationId);
  }, [externalComposer, conversationId]);

  // Terminal page states (engine surfaces these as sentinel error strings).
  if (error === 'confidential_transcript_lost') {
    return <ConfidentialLostState />;
  }
  // `isGoneOnServer`: deleted, made private or unshared on another device while
  // its transcript was still in memory (gone.ts).
  if (error === 'not_found' || controller.isGoneOnServer) {
    return <NotAvailableState />;
  }

  // Anything else in `error` is a recoverable connection error → inline banner.
  const connectionError =
    error && error !== 'confidential_transcript_lost' && error !== 'not_found' ? error : null;

  const transcript = (
      <div
        data-v2-marker="V2-CONVERSATION"
        data-conversation-id={conversationId}
        data-v2-chat-frame=""
        className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
        style={externalComposer ? NO_DOCK_CLEARANCE : undefined}
      >
        {controller.isConfidential && (
          <ConfidentialBanner onDelete={controller.deleteConfidential} />
        )}
        {/* The door into the Space's running game. Nothing at all while none
            is live; members only, because the probe is refused to anyone else. */}
        {quizRoomValue && (
          <LiveQuizBar room={quizRoomValue.room} viewerId={serverUserId} onOpenGame={openGame} />
        )}
        {/* The header menu's rows (the chat's `can`: Rename, Move to Space or
            Move, Remove, Share, Delete) and the space line under the title.
            Not inside another route (the case side chat has its own header),
            and never on a confidential chat, which the server does not hold
            and whose banner owns the device-only delete. */}
        {!embed ? (
          <ConversationActions
            conversationId={conversationId}
            viewerId={serverUserId}
            canShowPlace={controller.isOwnerResolved && !controller.isConfidential}
            currentTitle={controller.stream.conversationTitle}
            onRenamed={() => void controller.stream.fetchConversationTitle(conversationId)}
            onHostQuiz={liveQuiz.mayHost ? openHostQuiz : null}
          />
        ) : null}
        {quizRoomValue && liveQuiz.hostPlace && (
          <QuizLibrarySheet
            place={liveQuiz.hostPlace}
            viewerId={serverUserId}
            open={liveQuiz.hostOpen}
            onOpenChange={setHostOpen}
            onOpenGame={openGame}
          />
        )}
        {/* Game mode over the whole window: on its own route the chat's box
            is the shell's dock, outside this frame, and the mode covers it
            too. The chat stays mounted under it. */}
        {quizRoomValue && liveQuiz.gameUuid && (
          <GameOverlay
            key={liveQuiz.gameUuid}
            room={quizRoomValue.room}
            cover="viewport"
            gameUuid={liveQuiz.gameUuid}
            viewerId={serverUserId}
            viewerUuid={viewerUuid}
            mayInvite={liveQuiz.mayHost}
            place="chat"
            spaceName={spacePlace?.space.name ?? null}
            onClose={liveQuiz.closeGame}
          />
        )}

        {/* Download as Word on a document block: the owner, never a confidential
            chat (the export route answers 404 for both; document-export.tsx). */}
        <DocumentExportScope
          conversationId={conversationId}
          enabled={controller.isOwnerResolved && controller.isOwner && !controller.isConfidential}
        >
          <MessageList
            messages={messages}
            streamingText={streamingText}
            reasoning={reasoning}
            isStreaming={isStreaming}
            agentsLineWrites={agents !== null && !agents.working}
            isLoadingHistory={showHistorySkeleton}
            error={connectionError}
            narration={controller.narration}
            references={controller.references}
            canRegenerate={controller.canRegenerate}
            onRegenerate={askAgain}
            onRetry={retryLastMessage}
            onScrolledUpChange={setScrolledUp}
            showAuthors={controller.showAuthors}
            viewerId={serverUserId}
            restingLabel={controller.turnLabel}
            heldSince={controller.heldSince}
            sentAt={controller.sentAt}
            redacted={controller.isRedacted}
            // On its own route the chat carries its heading in the page, under the
            // open bar; embedded (the case chat) the host owns the heading.
            memberColours={memberColours}
            viewerUuid={viewerUuid}
            masthead={embed ? null : <ConversationMasthead />}
            underBar={!embed && !controller.isConfidential && !quizBarShown}
            onReply={canReply ? stageReply : null}
            jumpTo={jumpTo}
          />
        </DocumentExportScope>

      </div>
  );

  return (
    <BackgroundJobsProvider conversationId={conversationId} jobs={controller.backgroundJobs}>
      <AgentChainProvider conversationId={conversationId} chain={controller.agentChain}>
        <LiveQuizRoomProvider value={quizRoomValue}>
          <V2ChatProvider
            sendMessage={sendFollowUp}
            sendSuggestion={sendSuggestion}
            isStreaming={isStreaming}
            canSend={canSend}
            conversationId={conversationId}
            applyDraftEditLine={onDraftEditLine}
            cardQuestions={cardQuestions}
            settleSkillDraft={setSkillDraftStatus}
            settleTemplateDraft={setTemplateDraftStatus}
            followResumedTurn={followResumedTurn}
            inSpace={controller.space !== null}
            settleTemplateSave={setTemplateSaved}
            ownsChat={controller.isOwnerResolved && controller.isOwner && !controller.isConfidential}
          >
            {/* THE SIDE PANEL (the draft editor; the file list in chat): on a chat's
                own route, a draft or a file opens beside the transcript on a
                computer and as a sheet on a phone (ChatSidePanel.tsx). Embedded, the
                host page draws it where it keeps room for it (the case page: a card
                over the reading, left of the docked chat), through a portal that
                keeps this chat's context; it waits for the transcript, so a draft
                is never reported missing from a chat still loading. With no host
                (the statute page) a draft shows in its card instead. */}
            {embed ? (
              panelHost ? (
                <SidePanelValueProvider
                  url={panelHost.url}
                  offsets={offsets}
                  versions={draftVersions}
                  titles={draftTitles}
                  keys={draftKeys}
                  space={controller.space}
                  frame="card"
                >
                  {transcript}
                  {panelHost.element && !isLoadingHistory
                    ? createPortal(<SidePanelSlot messages={messages} streamingText={streamingText} onMachineResumed={onMachineResumed} />, panelHost.element)
                    : null}
                </SidePanelValueProvider>
              ) : (
                transcript
              )
            ) : (
              <SidePanelProvider offsets={offsets} versions={draftVersions} titles={draftTitles} keys={draftKeys} space={controller.space} initialSide={initialSide}>
                <div className="flex h-full min-h-0">
                  {transcript}
                  <SidePanelSlot messages={messages} streamingText={streamingText} onMachineResumed={onMachineResumed} />
                </div>
              </SidePanelProvider>
            )}
          </V2ChatProvider>
        </LiveQuizRoomProvider>
      </AgentChainProvider>
    </BackgroundJobsProvider>
  );
}

/** Confidential transcript wiped / opened on another device (privacy-copy). */
function ConfidentialLostState() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="bg-emerald-500/10 mb-4 flex h-12 w-12 items-center justify-center rounded-full">
        <ShieldCheck className="h-6 w-6 text-emerald-600 dark:text-emerald-500" aria-hidden />
      </div>
      <h1 className="text-lg font-semibold">This confidential conversation isn&rsquo;t available here</h1>
      <p className="text-muted-foreground mt-2 max-w-md text-sm">
        Confidential conversations are stored only on the device that created them and are never
        saved to our servers. This looks like a different device, or the local copy was cleared.
      </p>
    </div>
  );
}

/** Private / archived / non-existent conversation (parity with v1's not-available). */
function NotAvailableState() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <h1 className="text-lg font-semibold">Conversation not available</h1>
      <p className="text-muted-foreground mt-2 max-w-md text-sm">
        This conversation is private, was archived, or doesn&rsquo;t exist.
      </p>
    </div>
  );
}
