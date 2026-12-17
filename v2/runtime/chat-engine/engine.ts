'use client';

/**
 * v2 chat-engine — framework-light core.
 *
 * A faithful port of v1's `lib/hooks/useChatStream.ts` (the audit's SSE-resilience
 * "crown jewel"), lifted out of the god component into a plain state machine with
 * NO React imports. It owns the EventSource connection, the full resilience surface
 * (watchdog, heartbeat stale-detection, reconnect→poll, seq dedup, accumulated_text
 * replay, recovery, graceful cancel), the confidential IndexedDB integration, and
 * the v2 streaming-render policy v1 lacked (foundation-standards §5): tokens buffer
 * outside React and flush on a 50–80ms cadence into per-message subscription stores,
 * so token arrival never re-renders the transcript.
 *
 * The wire protocol is byte-for-byte v1: same endpoints, same SSE event names, same
 * seq/dedup semantics. Every ported behavior is annotated with the reason it exists,
 * so the next wave never has to re-derive (e.g.) why the watchdog is 60s.
 *
 * The React adapter that reflects this into a component is
 * `use-conversation-stream.ts`; the typed contract is `types.ts`.
 */

import { AxiosError } from 'axios';
import { chatApi } from '@/lib/api/chat';
import { eventFromApi, transformApiMessages } from '@/lib/utils/transform-api-messages';
import { applyJurisdiction } from '@/lib/utils/jurisdiction-payload';
import { extractBlockedReason, extractUploadLimit } from '@/lib/utils/api-error';
import { CLOSED, CONNECTING } from '@/lib/stream/authed-event-source';
import { noteTransport } from '@/v2/runtime/answer-source/transports';
import { openAnswerSource, type AnswerSource } from '@/v2/runtime/answer-source/answer-source';
import {
  RUN_TOGETHER,
  batchFromParameters,
  batchOnCalling,
  batchOnComplete,
  batchOnEnd,
  batchOnFollow,
  batchOnHalt,
  batchSettled,
} from '@/lib/utils/tool-batch';
import type { JurisdictionChoice } from '@/types/jurisdiction';
import {
  isErrorMessage,
  isEventMessage,
  type ChatMessage,
  type ToolMessage,
  type HandoverMessage,
  type ErrorMessage,
  type ConversationMessage,
  type ConversationData,
  type MessageAttachment,
  type MessageReplyTo,
  type ApiMessage,
  type SendMessageOptions,
  type CompletedEvent,
  type CancelledEvent,
  type ToolCallingEvent,
  type ToolCompleteEvent,
  type ToolBatchCallingEvent,
  type ToolBatchCompleteEvent,
  type BatchCall,
  type IterationEvent,
  type HandoverStartedEvent,
  type HandoverCompleteEvent,
  type ContextCompactedEvent,
  type TextDeltaEvent,
  type TextDoneEvent,
  type TextResetEvent,
  type ConnectedEvent,
  type PendingResponseData,
  type RedactionSummary,
} from '@/types/chat';
import { compactedStep } from '@/lib/utils/context-compacted';
import {
  appendAssistantTurn,
  appendUserTurn,
  getTranscript,
  historyEntriesFor,
  isConfidentialAttachmentExpired,
  replaceLastUserTurnContent,
  replaceLastUserTurnFileNames,
} from './confidential-transcript';
import { createStreamSmoother } from './stream-smoother';
import type {
  ChatEngine,
  ChatEngineConfig,
  ChatEngineHandlers,
  ChatEngineSnapshot,
  EngineMessage,
  ReasoningTrace,
  RecoverResult,
  SendRefusal,
  StreamingSource,
  StreamSmoothingConfig,
} from './types';
import { expectsAiReply } from './ai-reply';
import { answerMessageId, stampAnswerId } from './answer-id';
import { answerAlreadyShown, lostAnswerLine, textlessTerminalDraw, turnEndsWithError, withoutReplayedRows } from './replayed-answer';
import { adoptDraftEditResults, adoptServerFields } from './server-fields';
import { answersPayload, cardRefusalSentence, withCardFromCompleted, withOpenCardClosed } from './question-card-rows';
import { withSkillDraftFromCompleted, withSkillDraftStatus } from './skill-draft-rows';
import { withTemplateDraftFromCompleted, withTemplateDraftStatus } from './template-draft-rows';
import { withTemplateSaved, withTemplateSavesFromCompleted } from './template-save-rows';
import type { SkillDraftStatus } from '@/types/skill-draft';
import type { TemplateDraftStatus } from '@/types/template-draft';
import { applySnapshotEvents, placeEvent, removeEvent as withoutEvent } from './event-rows';
import { isBackgroundReturn, isTurnRow, lastTurnRow, lastTurnStartIndex } from '../turn-rows';
import { isRedactionSummary } from '@/lib/utils/redaction-summary';
import { labelDocuments, withServerLabels } from './document-labels';
import { largestSavedId, savedTurnId } from './saved-turn';
import { STALL_CHECK_MS, hiddenDuring, quietCheckDue, stallVerdict, type StallVerdict } from './stall';
import { createLiveSeqFilter } from './live-seq';
import { heldMarkFromSend, withHeldReleased } from './held-messages';
import { reportChatError } from '../chat-errors/report';
import type { IBlockedReason } from '@/types/message-pack';
import { createCallMatcher } from '@/lib/utils/tool-call-match';
import { dropVoice, heldVoiceClip, sendHeldVoice } from '../voice-after-send';

/**
 * The id prefix `transformApiMessages` gives every row built from SERVER history
 * (`msg_{Message.id}`). Rows drawn locally use {@link LOCAL_ROW_PREFIX} instead, so
 * {@link isServerRowId} is an exact classification rather than a guess at a string's
 * shape. Coupled to `lib/utils/transform-api-messages.ts` — change it there and here
 * together.
 */
const SERVER_ROW_PREFIX = 'msg_';
/**
 * The id prefix for rows this engine draws ITSELF — the optimistic user turn, the
 * streaming placeholder, tool and handover rows, error rows.
 *
 * It used to be `msg_` too, which made a locally-drawn row indistinguishable from a
 * server one by id alone. That ambiguity was harmless while the merge refused to run
 * on any screen that had drawn a row; it is not harmless now that the merge DOES run
 * there, because the extend-only check has to tell "a server row that has vanished
 * from history" (bail) apart from "a local row that was never in history" (expected).
 * Two disjoint namespaces make that a fact rather than a regex over `Date.now()`
 * digits. Nothing anywhere parses either prefix — verified across the repo — so the
 * rename is contained. v1's own generators are untouched.
 */
const LOCAL_ROW_PREFIX = 'local_';

/** Unique per-message id for engine-drawn rows. Uses Date.now + random — called
 *  only from actions/handlers, never during React render. */
const generateId = () =>
  `${LOCAL_ROW_PREFIX}${Date.now()}_${Math.random().toString(36).substring(7)}`;

/** Did this row come from a server history snapshot? See the two prefixes above. */
const isServerRowId = (id: string): boolean => id.startsWith(SERVER_ROW_PREFIX);

// ─── Resilience constants (ported verbatim from v1, with their rationale) ───

// SSE watchdog: when the stream stops carrying the answer (`./stall.ts`: no event
// at all for 15 s, or a reconnected stream with no progress for 5 s), stop waiting
// on it and ask the server for the turn's status instead. It was 60 s, checked
// every 10 s, which left a phone on one narration line for a minute while the
// server finished the answer (Lucy, 20 October 2026).

// Polling fallback: after reconnects are exhausted, poll status every 5s, giving
// up after 25 minutes (a hard cap so a stuck execution can't poll forever). The
// job may run 20 minutes (AI_SERVICE_TIMEOUT 1200 s), and the server's sweep ends
// any turn older than that, so the cap covers a turn that started polling at
// once, with a margin. At 10 minutes a long answer showed "Response timed out"
// while the server went on to save and charge it (the Fable review of the
// 5-minute stream fix, 29 October 2026).
const POLL_INTERVAL_MS = 5_000;
const POLL_MAX_DURATION_MS = 25 * 60_000; // 25 minutes

// SSE reconnection: retry the live stream up to 3× (1s apart) before falling back
// to polling. The backend resumes from Redis if still running, or returns the DB
// result if already finished.
const SSE_MAX_RECONNECTS = 3;
const SSE_RECONNECT_DELAY_MS = 1_000;

// Heartbeat-only stale detection: heartbeats prove the socket is alive but carry
// no data. After this long with heartbeats arriving and zero data events we check
// conversation status via API — covers the case where another tab already consumed
// the terminal completed/end events, and the case where the AI service died and
// the connection was never told.
//
// A DURATION, NOT A COUNT OF HEARTBEATS, and that is the whole point (21 Aug 2026).
// This was `HEARTBEAT_ONLY_THRESHOLD = 12`, on the assumption — written in a comment
// and never checked — that heartbeats arrive every 5s, making 12 of them a minute.
// The backend author confirmed the interval IS 5s but that the number is a FLOOR,
// not a promise: it is how long the server waits for the next piece before sending a
// heartbeat instead, so it stretches whenever the server is busy. Which is exactly
// when answers are slowest and this check matters most. A count of 12 therefore
// silently became five minutes under load — landing at the same moment the stream
// was going to give up anyway, so it would look like it worked and do nothing.
//
// Measuring elapsed time since the last DATA event removes the dependency on a
// cadence we do not own.
const DATA_SILENCE_MS = 60_000;

// Default token-flush cadence (foundation-standards §5: 50–80ms).
const DEFAULT_FLUSH_INTERVAL_MS = 60;

/** Frozen SSR/initial snapshot — a stable reference for `getServerSnapshot`. */
const INITIAL_SNAPSHOT: ChatEngineSnapshot = Object.freeze({
  messages: Object.freeze([]) as readonly EngineMessage[],
  isStreaming: false,
  isCancelling: false,
  isLoadingHistory: false,
  conversationId: null,
  conversationTitle: null,
  error: null,
  turnOrigin: null,
  sending: false,
});

/** Boundary parse — returns null on malformed data instead of throwing (a v1
 *  edge-case tightening: a bad frame skips its handler rather than bubbling). */
function parseEvent<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Build a chat engine. All state lives in this closure (mirroring v1's refs 1:1
 * for an easy parity audit); nothing leaks to module scope, so multiple engines
 * (e.g. StrictMode double-mount) never share state.
 */
export function createChatEngine(config: ChatEngineConfig): ChatEngine {
  const getToken = config.getToken;
  const flushIntervalMs = config.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  const commitFn = config.commit ?? ((fn: () => void) => fn());

  // Hot-swappable callbacks + mode resolvers. The React adapter pushes the latest
  // set via `updateHandlers` each render, so a single long-lived engine always
  // fires the freshest handler. Read at event time — never captured per-listener.
  let handlers: ChatEngineHandlers = config;
  const isConfidential = (id: string | null | undefined) => handlers.isConfidential?.(id) ?? false;
  const isRedacted = (id: string | null | undefined) => handlers.isRedacted?.(id) ?? false;

  // ── Structural store (the useSyncExternalStore surface) ──
  let state: ChatEngineSnapshot = INITIAL_SNAPSHOT;
  const structuralListeners = new Set<() => void>();
  function notifyStructural() {
    structuralListeners.forEach((l) => l());
  }
  function setState(updater: (prev: ChatEngineSnapshot) => ChatEngineSnapshot) {
    let next = updater(state);
    if (next === state) return;
    // A send ends when its stream opens or its turn does: every path that stops
    // the stream (a refusal, a 503, a network error, a cancel) clears `sending`
    // here, so no path can leave it standing.
    if (next.sending && !next.isStreaming) next = { ...next, sending: false };
    state = next;
    // Commit through the injected wrapper (adapter passes startTransition). Per
    // React RFC 0214 this is inert for external-store updates, but honors §5 and
    // stays forward-compatible; the flush cadence is the real non-blocking lever.
    commitFn(notifyStructural);
  }
  function setMessages(fn: (msgs: readonly EngineMessage[]) => EngineMessage[]) {
    setState((prev) => ({ ...prev, messages: fn(prev.messages) }));
  }

  /**
   * Record server message ids as belonging to rows this engine already shows. Fed by
   * `persisted_message_ids` on every terminal event and by `user_message_id` on the
   * send response; both are converted to the ROW id shape `transformApiMessages`
   * produces, so the merge needs exactly one membership test rather than two
   * vocabularies. Ignores a missing/empty list (confidential turns persist nothing).
   */
  function rememberAuthoredIds(ids: readonly number[] | undefined): void {
    if (!ids) return;
    for (const id of ids) authoredMessageIds.add(`${SERVER_ROW_PREFIX}${id}`);
  }

  /**
   * A turn's persisted ids have arrived (or the turn is over and none are coming
   * from a path that carries them). Floors at zero so a duplicate terminal — the
   * live relay AND a catchup replay of the same event — cannot drive the count
   * negative and silently license a merge for a turn that is still unaccounted for.
   */
  function settleTurn(ids: readonly number[] | undefined): void {
    if (ids === undefined) return;
    rememberAuthoredIds(ids);
    turnsAwaitingIds = Math.max(0, turnsAwaitingIds - 1);
  }

  // ── Per-message live streaming-text store ──
  // liveText = authoritative accumulator (updated synchronously per delta, read by
  // every terminal path). The SMOOTHER owns what subscribers actually see: it reveals
  // liveText's already-arrived characters at an even, backlog-proportional cadence
  // (see stream-smoother.ts) instead of mirroring the provider's bursts. liveText is
  // never touched by it — smoothing is presentation only.
  const liveText = new Map<string, string>();
  const textListeners = new Map<string, Set<() => void>>();
  function notifyText(id: string) {
    textListeners.get(id)?.forEach((l) => l());
  }
  const textSmoother = createStreamSmoother({
    onPublish: notifyText,
    commit: (fn) => commitFn(fn),
    config: config.smoothing,
    disabledIntervalMs: flushIntervalMs,
  });
  /**
   * The reasoning trace shares every smoothing tunable with the answer EXCEPT the
   * release style, which is pinned to `flow`. The reasoning box is a small
   * collapsible that is usually one or two lines tall: holding a whole line back in
   * it (with no room for the answer's stand-in skeleton) reads as a freeze rather
   * than as a rhythm. The answer is the surface the line style exists for.
   */
  const reasoningSmoothingConfig = (
    smoothing: StreamSmoothingConfig | undefined,
  ): StreamSmoothingConfig => ({ ...smoothing, style: 'flow' });
  function seedText(id: string, text: string) {
    // Seed / reset / accumulated-text replay must appear instantly (no typewriter).
    liveText.set(id, text);
    textSmoother.snap(id, text);
  }
  function appendText(id: string, delta: string) {
    liveText.set(id, (liveText.get(id) ?? '') + delta);
    textSmoother.setTarget(id, liveText.get(id)!);
  }
  function clearText(id: string) {
    liveText.delete(id);
    textSmoother.drop(id);
  }
  const streamingText: StreamingSource = {
    subscribe(id, listener) {
      let set = textListeners.get(id);
      if (!set) {
        set = new Set();
        textListeners.set(id, set);
      }
      set.add(listener);
      return () => {
        set!.delete(listener);
        if (set!.size === 0) textListeners.delete(id);
      };
    },
    get: (id) => textSmoother.get(id),
  };

  // ── Per-message live reasoning store (§C thinking upgrade) ──
  // Reasoning tokens arrive keyed by iteration and often BEFORE the answer
  // placeholder exists, so they are buffered by iteration and associated with the
  // placeholder id once it is created.
  const reasoningByIteration = new Map<number, { text: string; startedAt: number }>();
  const reasoningListeners = new Map<string, Set<() => void>>();
  const messageIdToIteration = new Map<string, number>();
  function notifyReasoning(id: string) {
    reasoningListeners.get(id)?.forEach((l) => l());
  }
  // Reasoning shares every smoothing tunable with the answer text (consistency: a
  // jerky reasoning box next to a smooth answer would read as two different systems)
  // EXCEPT the release style, which is pinned to `flow` — see
  // `reasoningSmoothingConfig` above. Its authoritative text still lives in
  // reasoningByIteration; the smoother only paces the reveal, keyed by message id.
  const reasoningSmoother = createStreamSmoother({
    onPublish: notifyReasoning,
    commit: (fn) => commitFn(fn),
    config: reasoningSmoothingConfig(config.smoothing),
    disabledIntervalMs: flushIntervalMs,
  });
  const reasoning: StreamingSource = {
    subscribe(id, listener) {
      let set = reasoningListeners.get(id);
      if (!set) {
        set = new Set();
        reasoningListeners.set(id, set);
      }
      set.add(listener);
      return () => {
        set!.delete(listener);
        if (set!.size === 0) reasoningListeners.delete(id);
      };
    },
    get: (id) => reasoningSmoother.get(id),
  };
  // Feed the latest reasoning target for a message id into the smoother (called when
  // a `thinking` delta lands or a placeholder adopts already-buffered reasoning).
  function pushReasoning(id: string, iteration: number) {
    reasoningSmoother.setTarget(id, reasoningByIteration.get(iteration)?.text ?? '');
  }
  // Finalize a message's reasoning: snapshot it onto the structural message and
  // clear the live buffer. Returns the trace to merge into the finalized message.
  function takeReasoning(id: string): ReasoningTrace {
    const iteration = messageIdToIteration.get(id);
    const entry = iteration !== undefined ? reasoningByIteration.get(iteration) : undefined;
    reasoningSmoother.drop(id);
    if (iteration !== undefined) reasoningByIteration.delete(iteration);
    if (entry && entry.text.trim()) {
      return { reasoning: entry.text.trim(), reasoningMs: Date.now() - entry.startedAt };
    }
    return {};
  }

  // The per-message publish cadence (the render-storm fix) now lives in the two
  // smoothers above: each drains already-arrived characters into its published value
  // on an rAF cadence and notifies ONLY the affected per-message subscribers, so
  // token arrival still never re-renders the transcript. Both self-terminate when
  // no cursor has backlog and re-arm on the next setTarget (appendText / thinking).

  // ── Connection / resilience state (v1 refs, as closure vars) ──
  let eventSource: AnswerSource | null = null;
  let watchdog: ReturnType<typeof setInterval> | null = null;
  let pollInterval: ReturnType<typeof setInterval> | null = null;
  let lastEventTime = 0;
  let conversationId: string | null = null;
  /**
   * Which conversation the rows currently in `state.messages` belong to (`null`
   * when the transcript has never been populated). This is NOT the same question as
   * `conversationId`, which is "what is the engine pointed at" and can be re-aimed
   * (`setConversationId`) while the previous conversation's rows are still on
   * screen. Only {@link adoptConversationHistory} reads it, to tell "I already hold
   * THIS conversation — a revalidation must not replace it" apart from "I hold some
   * OTHER conversation — replace it". Written wherever a transcript BEGINS: server
   * adoption, the device-owned IDB load, and the first user turn of a live send.
   */
  let messagesConversationId: string | null = null;
  /** The homepage question the engine was born holding (`initialHandoff`), until the handoff attaches to it. */
  let handedAtBirth: { id: string; content: string } | null = null;
  /**
   * The EXACT server record the current rows were built from (`null` when they came
   * from anywhere else — the device-owned IDB transcript, or a live turn). Identity,
   * not equality: the host's query layer keeps a revalidation referentially
   * identical when nothing actually changed (structural sharing), so `data ===
   * appliedHistory` is a precise "this is the same snapshot I rendered".
   *
   * It exists to keep `dedupKeys` and the rendered rows describing the SAME history.
   * Rebuilding the dedup set from a NEWER snapshot than the rows on screen would
   * make the engine skip replayed SSE events for messages it never rendered —
   * silently missing rows after a reconnect.
   */
  let appliedHistory: ConversationData | null = null;
  /**
   * Row ids (`msg_{serverMessageId}`) for messages THIS engine drew locally and the
   * server has since confirmed it saved.
   *
   * It closes the identity gap that used to bound {@link mergeServerHistory}. A row
   * built from history is named `msg_{serverId}` by `transformApiMessages`, so "do I
   * already show this server message?" is an exact test — but a row this client drew
   * ITSELF carries a local name, and the user's own message is never delivered as a
   * stream event at all, so nothing could name it. The server now reports
   * `persisted_message_ids` on every terminal event, and `POST /api/chat` returns
   * `user_message_id` at send time. Both land here, in the row-id shape, so
   * {@link isAlreadyOnScreen} can answer for locally-drawn rows with the same single
   * membership test it uses for server-drawn ones.
   *
   * Never cleared per turn — a conversation accumulates the rows this tab authored,
   * and every one of them must stay recognisable for as long as the screen lives.
   * {@link clearChat} drops it with the rest of the conversation state.
   */
  const authoredMessageIds = new Set<string>();
  /**
   * Lines ({@link upsertEvent}) this screen drew from the reader's own save that
   * no server snapshot has shown yet. A merge keeps them though its snapshot
   * lacks them (the snapshot may predate the save); once a snapshot holds one, it
   * leaves this set and the server's word is final for it.
   */
  const unconfirmedEventIds = new Set<string>();
  /**
   * Turns this engine started whose persisted ids never arrived.
   *
   * The backend delivers `persisted_message_ids` on the live relay, on catchup
   * replay AND on the terminal it rebuilds from the database, so this is normally
   * back at zero moments after a turn ends. The one documented gap is the
   * CLIENT-SIDE timeout event, which carries nothing because nothing is finalized at
   * that moment (backend doc §7). While a turn is unaccounted for, this engine holds
   * rows whose server identity it does not know, so the merge must not run — the
   * server's copies of those rows would be appended as new and the user would see
   * their own message twice.
   *
   * A COUNT, not a flag on the message writes. Tying it to `setMessages` would make
   * it order-dependent inside the terminal handler (which finalizes the placeholder
   * and reports the ids in the same tick); counting turns is independent of when
   * rows are written.
   */
  let turnsAwaitingIds = 0;
  /**
   * A turn this engine started whose stream a full disconnect cut before its
   * terminal: still counted in {@link turnsAwaitingIds}. Recovery attaches to
   * it again (`recoverPendingState`), and that attach does not count it twice.
   */
  let interruptedExecution: string | null = null;
  let executionId: string | null = null;
  /** The execution whose `completed` came: only then does its `end` close a finished turn. */
  let completedExecution: string | null = null;
  /**
   * Every execution this screen has seen to its terminal event (`completed`, an
   * error, a timeout). A connection to one of them can only bring that terminal
   * again, rebuilt from the database. In a confidential chat that rebuild
   * carries no text (`replayable: false`), and with no answer streaming it drew
   * the last saved answer as a second row (Lucy's check 6, 14 November 2026:
   * a follow-up shown twice, word for word, though the server ran it once).
   * So no connection opens to a settled execution: a status read that still
   * says "pending" for a turn that has just ended no longer attaches to it.
   */
  const settledExecutions = new Set<string>();
  let reconnectCount = 0;
  /** When the last DATA (non-heartbeat) event arrived. 0 = no stream open. */
  let lastDataEventTime = 0;
  let staleCheckInFlight = false;
  /** The last progress event (text, a tool step, the end), for `stallVerdict`. */
  let lastProgressAt = 0;
  /** Set when the transport reconnects after a drop, then to the moment it is back. */
  let reconnectingSince = 0;
  /** When the quiet stream last had its status check (`quietCheckDue`); 0 = not yet. */
  let quietCheckedAt = 0;
  /** When the page last went hidden while a stream was open, and when it came back (`hiddenDuring`). */
  let hiddenFrom = 0;
  let hiddenUntil = 0;
  /**
   * The server said `stream_paused`: it closes this connection at its 5-minute
   * limit while the answer goes on (the 5-minute stream fix, 29 October 2026).
   * The drop that follows is planned, not a fault. The transport reconnects
   * with Last-Event-ID as it does for any drop, but no stall clock starts.
   * Whether the reconnect re-seeds the text is the server's call alone
   * (Backend's 6de74c55): `connected` carries `accumulated_text` only when it
   * will not replay, so the app seeds whenever the seed is there.
   */
  let pausedRoll = false;
  let pollTickInFlight = false;
  let dedupKeys = new Set<number>();
  // v2_stream token-streaming placeholder tracking (per v1):
  let streamingMessageId: string | null = null;
  let currentIteration: number | null = null;
  // Sub-agent streaming: agent_slug → the active HandoverMessage id whose live
  // text store the specialist's tokens flow into (replaces v1's structural
  // per-token streamingContent writes — same data, no list storm).
  const agentSlugToMessageId = new Map<string, string>();
  // Stream mode + jurisdiction persisted so retry replays the same selection.
  let streamMode: 'v2_stream' | undefined;
  let jurisdiction: JurisdictionChoice = { mode: 'auto' };
  // Open tool and handover rows waiting for their result: matched by the
  // result's tool_call_id when the stream sends one, else by tool name (or
  // agent) in the order the calls came.
  const toolCalls = createCallMatcher();
  const handovers = createCallMatcher();
  /** A run_together step's message by its tool_call_id, so its lookups' events find it (lib/utils/tool-batch.ts). */
  const batches = new Map<string, string>();
  // Ref-based cancel guard — immune to React batching / stale closures.
  let isCancelling = false;
  let disposed = false;

  // ─── Message builders (ported from v1) ─────────────────────────────────────

  function addUserMessage(
    content: string,
    attachments?: MessageAttachment[] | MessageAttachment,
    replyTo?: MessageReplyTo,
    redaction?: RedactionSummary,
  ): EngineMessage {
    const message = userRow(content, attachments, replyTo, redaction);
    // A live turn is a transcript beginning too (the home handoff opens a brand-new
    // conversation this way, with no history load at all), so the rows from here on
    // belong to the conversation the engine is pointed at.
    messagesConversationId = conversationId;
    setMessages((msgs) => [...msgs, message]);
    setState((prev) => ({ ...prev, error: null }));
    return message;
  }

  /** A question drawn on this device, before the server names it. */
  function userRow(
    content: string,
    attachments?: MessageAttachment[] | MessageAttachment,
    replyTo?: MessageReplyTo,
    redaction?: RedactionSummary,
  ): ChatMessage {
    const list: MessageAttachment[] | undefined = Array.isArray(attachments)
      ? attachments
      : attachments
        ? [attachments]
        : undefined;
    return {
      id: generateId(),
      role: 'user',
      content,
      timestamp: new Date(),
      drawnHere: true,
      ...(replyTo && { replyTo }),
      ...(redaction && { redaction }),
      ...(list && list.length > 0 && { attachments: list, attachment: list[0] }),
    };
  }

  function removeMessage(messageId: string) {
    setMessages((msgs) => msgs.filter((m) => m.id !== messageId));
  }

  // Append a finished assistant message (legacy / non-v2_stream completion path).
  function addAssistantMessage(content: string): string {
    const id = generateId();
    setMessages((msgs) => [
      ...msgs,
      { id, role: 'assistant', content, timestamp: new Date(), isStreaming: false },
    ]);
    return id;
  }

  // v2_stream: ensure a streaming assistant placeholder exists for `iteration`. A
  // NEW iteration always creates a fresh placeholder so iteration transitions stay
  // visible in history (iteration-1 text is kept above iteration-2 tool calls).
  function ensureStreamingPlaceholder(iteration: number): string {
    if (currentIteration !== iteration) {
      // Close the previous iteration's row from the authoritative accumulator before
      // walking away from it (see retireStreamingPlaceholder — a no-op when
      // `text_reset` already closed it, which is the normal path).
      retireStreamingPlaceholder();
      currentIteration = iteration;
      const id = generateId();
      streamingMessageId = id;
      messageIdToIteration.set(id, iteration);
      seedText(id, '');
      // If reasoning tokens for this iteration already arrived, light up the
      // placeholder's live reasoning immediately.
      if (reasoningByIteration.has(iteration)) {
        pushReasoning(id, iteration);
      }
      setMessages((msgs) => [
        ...msgs,
        { id, role: 'assistant', content: '', timestamp: new Date(), isStreaming: true },
      ]);
      return id;
    }
    return streamingMessageId!;
  }

  function addErrorMessage(
    errorMsg: string,
    errorCode: string,
    retryable: boolean,
    retryAfterMs: number | null,
    blocked: IBlockedReason | null = null,
    failedAnswer = false,
  ) {
    const message: ErrorMessage = {
      id: generateId(),
      role: 'assistant',
      content: errorMsg,
      timestamp: new Date(),
      messageType: 'error',
      errorCode,
      retryable,
      retryAfterMs,
      // The out-of-messages notice reads the reason and the reset time from it.
      blocked,
      ...(failedAnswer ? { failedAnswer: true } : {}),
    };
    setState((prev) => ({
      ...prev,
      // The same error delivered again (the stream reconnecting on its own
      // between the terminal and `end`) is drawn once.
      messages: turnEndsWithError(prev.messages, errorMsg, errorCode) ? prev.messages : [...prev.messages, message],
      error: null,
      isStreaming: false,
      isCancelling: false,
    }));
  }

  function addToolMessage(toolCall: ToolCallingEvent): string {
    const id = generateId();
    const toolMessage: ToolMessage = {
      id,
      role: 'tool',
      content: `Calling ${toolCall.tool_call.name}...`,
      timestamp: new Date(),
      toolName: toolCall.tool_call.name,
      toolParameters: toolCall.tool_call.parameters,
      toolStatus: 'calling',
      agentSlug: toolCall.agent_slug,
      // A batch's lookups, waiting, as sub-rows under its goal line.
      ...(toolCall.tool_call.name === RUN_TOGETHER ? { batch: batchFromParameters(toolCall.tool_call.parameters) } : {}),
    };
    setMessages((msgs) => [...msgs, toolMessage]);
    return id;
  }

  /**
   * One lookup of a batch moved: the batch's step is found by its id, the row
   * by the lookup's. A batch whose every lookup has ended (its tool_complete
   * settled it) takes no more: a lookup's event that arrives after it changes
   * nothing.
   */
  function updateBatch(parentCallId: string, change: (batch: readonly BatchCall[]) => BatchCall[]) {
    const msgId = batches.get(parentCallId);
    if (!msgId) return;
    setMessages((msgs) =>
      msgs.map((msg) => {
        const batch = msg.id === msgId ? (msg as ToolMessage).batch : undefined;
        return batch && !batchSettled(batch) ? ({ ...msg, batch: change(batch) } as ToolMessage) : msg;
      }),
    );
  }

  /**
   * The turn ended before a batch did (Stop, an error, a timeout, a stream
   * that ended without its tool_complete): each lookup still waiting or
   * working reads `stopped` after a Stop, else `unfinished`. Never left
   * spinning, never a tick.
   */
  function closeBatches(end: 'stopped' | 'unfinished'): void {
    batches.clear();
    const open = (msg: EngineMessage) => {
      const batch = (msg as ToolMessage).batch;
      return msg.role === 'tool' && !!batch && !batchSettled(batch);
    };
    if (!state.messages.some(open)) return;
    setMessages((msgs) =>
      msgs.map((msg) => (open(msg) ? ({ ...msg, batch: batchOnHalt((msg as ToolMessage).batch!, end) } as ToolMessage) : msg)),
    );
  }

  /**
   * A reloaded chat whose turn is still running: a batch step in that turn
   * with no saved result is still running, so its lookups wait again and the
   * followed stream's events find it by its call id. An older turn's batch
   * keeps its end.
   */
  function followBatches(): void {
    const following = (msg: EngineMessage, index: number, start: number) => {
      const tool = msg as ToolMessage;
      return index > start && msg.role === 'tool' && !!tool.batch && !tool.toolResult && !!tool.batchCallId;
    };
    const start = lastTurnStartIndex(state.messages);
    if (!state.messages.some((msg, index) => following(msg, index, start))) return;
    setMessages((msgs) => {
      const from = lastTurnStartIndex(msgs);
      return msgs.map((msg, index) => {
        if (!following(msg, index, from)) return msg;
        const tool = msg as ToolMessage;
        batches.set(tool.batchCallId!, msg.id);
        return { ...tool, batch: batchOnFollow(tool.batch!) } as ToolMessage;
      });
    });
  }

  function addHandoverMessage(event: HandoverStartedEvent): string {
    const id = generateId();
    handovers.open(event.agent_slug, id, event.tool_call_id);
    const handoverMsg: HandoverMessage = {
      id,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
      messageType: 'handover',
      agentSlug: event.agent_slug,
      task: event.query,
      handoverStatus: 'active',
      handoverType: event.handover_type || 'consult',
    };
    // Route this specialist's future text_delta tokens into this row's live store.
    agentSlugToMessageId.set(event.agent_slug, id);
    seedText(id, '');
    setMessages((msgs) => [...msgs, handoverMsg]);
    return id;
  }

  function updateHandoverMessage(event: HandoverCompleteEvent) {
    // The row this result closes. Unknown (its start was missed) → every open
    // row for the agent, as before.
    const rowId = handovers.close(event.agent_slug, event.tool_call_id);
    const streamingId = agentSlugToMessageId.get(event.agent_slug);
    if (rowId === undefined || streamingId === rowId) agentSlugToMessageId.delete(event.agent_slug);
    const stopped = rowId ?? streamingId;
    if (stopped) clearText(stopped); // stop the specialist's live streaming box
    setMessages((msgs) =>
      msgs.map((msg) => {
        const ho = msg as HandoverMessage;
        if (
          ho.messageType === 'handover' &&
          ho.agentSlug === event.agent_slug &&
          ho.handoverStatus === 'active' &&
          (rowId === undefined || ho.id === rowId)
        ) {
          return {
            ...msg,
            handoverStatus: 'complete',
            latencyMs: event.latency_ms,
            success: event.success,
            handoverResultContent: event.content || event.response_preview || undefined,
            streamingContent: undefined,
          } as HandoverMessage;
        }
        return msg;
      }),
    );
  }

  function updateToolMessage(msgId: string, event: ToolCompleteEvent) {
    setMessages((msgs) =>
      msgs.map((msg) =>
        msg.id === msgId
          ? ({
              ...msg,
              content: `${event.tool_call.name} completed`,
              toolResult: event.tool_result,
              toolStatus: 'complete',
              latencyMs: event.latency_ms,
              // A batch settles every lookup from its results, in input order.
              ...((msg as ToolMessage).batch ? { batch: batchOnEnd((msg as ToolMessage).batch!, event.tool_result?.data) } : {}),
            } as ToolMessage)
          : msg,
      ),
    );
  }

  // Merge missed messages from the status endpoint: replace any SSE-originated
  // messages after the turn's start with the authoritative API messages. The
  // turn starts at its question OR at Lawexa's return from background work,
  // a line here but the turn's user row on the server, whose status rows begin
  // after it (`lastTurnStartIndex`; review of 8d263fb2: cutting at the older
  // question dropped Lawexa's answer until a reload).
  function mergeMissedMessages(apiMessages: ApiMessage[]) {
    if (apiMessages.length === 0) return;
    const transformed = transformApiMessages(apiMessages, { events: true });
    // MIXED IDENTITY COMES OUT OF HERE: the rows kept up to and including the last
    // user message are the LOCAL ones this client drew, spliced in front of server
    // rows. That is fine for the merge — local ids are their own namespace
    // (`LOCAL_ROW_PREFIX`) and the server's copies of those rows are recognised
    // through `authoredMessageIds`, which the same turn's terminal event fills.
    setState((prev) => {
      const start = lastTurnStartIndex(prev.messages);
      if (start === -1) {
        return {
          ...prev,
          messages: [...prev.messages, ...transformed],
          isStreaming: false,
          isCancelling: false,
          error: null,
        };
      }
      const cutIndex = start + 1;
      // The kept rows include the question this client drew; the server's rows
      // may carry its copy, with who it tags (server-fields.ts). A line held
      // after the question is not the turn's: it goes back in its place unless
      // the server's rows bring it themselves.
      let merged: readonly EngineMessage[] = [
        ...adoptServerFields(prev.messages.slice(0, cutIndex), transformed),
        ...transformed,
      ];
      for (const row of prev.messages.slice(cutIndex)) {
        if (isEventMessage(row) && !merged.some((held) => held.id === row.id)) merged = placeEvent(merged, row);
      }
      return {
        ...prev,
        messages: [...merged],
        isStreaming: false,
        isCancelling: false,
        error: null,
      };
    });
  }

  // ─── Polling ────────────────────────────────────────────────────────────────

  function stopPolling() {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }

  // Poll status until no longer pending, then reload the full conversation so all
  // messages (tool calls, handovers, response) are present after recovery.
  function pollForCompletion(convId: string) {
    stopPolling();
    const startTime = Date.now();
    const tick = async () => {
      if (pollTickInFlight) return;
      pollTickInFlight = true;
      try {
        await pollOnce();
      } finally {
        pollTickInFlight = false;
      }
    };
    const pollOnce = async () => {
      if (Date.now() - startTime > POLL_MAX_DURATION_MS) {
        stopPolling();
        setState((prev) => ({
          ...prev,
          isStreaming: false,
          isCancelling: false,
          error: 'Response timed out. Please try again.',
        }));
        return;
      }
      try {
        // Only the status is read here, and the reload below leaves out the
        // steps' results (a step fetches its own): both answers stay small.
        const response = await chatApi.getStatus(convId, { withoutMessages: true });
        noteTransport(response.data, convId);
        if (response.data.status !== 'pending') {
          stopPolling();
          endTurnForServerCopy();
          try {
            const conv = await chatApi.getConversation(convId, { lazyResults: true });
            if (conv.success && conv.data.messages) {
              const transformed = transformApiMessages(conv.data.messages, { events: true });
              setState((prev) => ({
                ...prev,
                messages: transformed,
                conversationTitle: conv.data.title || prev.conversationTitle,
                isStreaming: false,
                isCancelling: false,
                error: null,
              }));
              handlers.onHistoryLoaded?.(conv.data);
            } else {
              setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: null }));
            }
          } catch {
            setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: null }));
          }
        }
      } catch {
        // Transient failure — keep polling.
      }
    };
    // The first check goes out at once: a stall has already cost the reader the
    // seconds that found it.
    void tick();
    pollInterval = setInterval(() => void tick(), POLL_INTERVAL_MS);
  }

  /**
   * The turn is over and the server's copy of the conversation replaces the
   * screen (a recovery by status). Nothing of the live turn is left to finish, so
   * its streaming refs go: left set, the next turn's first text found the old
   * placeholder's id, wrote into a row the reload had removed, and its answer
   * never showed. The turn's saved ids are in the server copy, so it is settled.
   */
  function endTurnForServerCopy(): void {
    streamingMessageId = null;
    currentIteration = null;
    executionId = null;
    isCancelling = false;
    toolCalls.clear();
    batches.clear();
    handovers.clear();
    resetStreamingBuffers();
    turnsAwaitingIds = 0;
    interruptedExecution = null;
  }

  // ─── Watchdog ─────────────────────────────────────────────────────────────

  function stopWatchdog() {
    if (watchdog) {
      clearInterval(watchdog);
      watchdog = null;
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  }

  /**
   * The watchdog's look at the stream: a stall is recovered (`recoverFromStall`),
   * and a stream quiet past one missed heartbeat has its status checked once
   * while it stays open (`checkStaleStream`), so a saved answer whose final
   * event never came is loaded then.
   */
  function watch() {
    const now = Date.now();
    const verdict = stallVerdict({ now, lastEventAt: lastEventTime, lastProgressAt, reconnectingSince });
    if (verdict !== 'live') {
      recoverFromStall(verdict);
      return;
    }
    if (quietCheckDue({ now, lastEventAt: lastEventTime, checkedAt: quietCheckedAt })) {
      quietCheckedAt = now;
      void checkStaleStream({ quietSince: lastEventTime });
    }
  }

  /**
   * The page went to the background or came back. The time away is noted, so a
   * gap a phone made by freezing the page is reported apart from a stall, and on
   * return the stream is looked at at once, not on the next second.
   */
  function onVisibility() {
    if (document.visibilityState === 'hidden') {
      hiddenFrom = Date.now();
      hiddenUntil = 0;
      return;
    }
    hiddenUntil = Date.now();
    if (watchdog) watch();
  }

  function startWatchdog() {
    stopWatchdog();
    lastEventTime = Date.now();
    reconnectingSince = 0;
    pausedRoll = false;
    quietCheckedAt = 0;
    hiddenUntil = 0;
    hiddenFrom = typeof document !== 'undefined' && document.visibilityState === 'hidden' ? Date.now() : 0;
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    watchdog = setInterval(watch, STALL_CHECK_MS);
  }

  /**
   * The stream stopped carrying the answer (`./stall.ts`). Close it and follow
   * the turn by its status, as a reopen does: checked at once, then every few
   * seconds, and the finished conversation loaded when it is done. Not a
   * reconnect: only the server's v2_stream path replays what a dead connection
   * missed (Last-Event-ID); the older path cannot, and a reconnect there waits on
   * an answer that never comes. The status works on both. The turn stays
   * "working" on screen meanwhile. The server cannot see a stall, so the app
   * reports it (`../chat-errors/report.ts`).
   */
  function recoverFromStall(verdict: Exclude<StallVerdict, 'live'>) {
    stopWatchdog();
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    const now = Date.now();
    const quietMs = now - (verdict === 'silent' ? lastEventTime : reconnectingSince);
    const hiddenMs = hiddenDuring({ now, lastEventAt: lastEventTime, hiddenFrom, hiddenUntil });
    reportChatError(
      hiddenMs > 0
        ? {
            code: 'stream_background',
            message: `The page was in the background for ${Math.round(hiddenMs / 1000)} s of ${Math.round(quietMs / 1000)} s with no stream event; followed the turn by its status.`,
            conversationId,
            executionId,
          }
        : {
            code: 'stream_stall',
            message:
              verdict === 'silent'
                ? `No stream event for ${Math.round(quietMs / 1000)} s; followed the turn by its status.`
                : `Reconnected, then no progress for ${Math.round(quietMs / 1000)} s; followed the turn by its status.`,
            conversationId,
            executionId,
          },
    );
    reconnectingSince = 0;
    pausedRoll = false;
    reconnectCount = 0;
    const convId = conversationId;
    if (convId) {
      pollForCompletion(convId);
    } else {
      setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: 'Connection lost' }));
    }
  }

  // ─── Stale-stream check ──────────────────────────────────────────────────────
  // SSE alive (heartbeats flowing) but no data — e.g. another tab already consumed
  // the terminal events. Confirm via status and finalize from the DB if finished.
  // Also asked by the watchdog for a stream with no event at all for a while
  // (`quiet`, `STALL_QUIET_CHECK_MS`): a saved answer whose final event never
  // came is loaded then, and reported, since the server cannot see it.
  async function checkStaleStream(quiet?: { quietSince: number }) {
    const convId = conversationId;
    if (!convId || staleCheckInFlight) return;
    staleCheckInFlight = true;
    const checked = eventSource;
    try {
      const response = await chatApi.getStatus(convId, { withoutMessages: true });
      noteTransport(response.data, convId);
      // The stream finished the turn itself while the status was on its way:
      // its terminal already drew the answer, so nothing is reloaded over it.
      if (eventSource !== checked) return;
      // The quiet stream spoke again while the status was on its way: it is
      // alive, and finishes the turn itself.
      if (quiet && lastEventTime !== quiet.quietSince) return;
      if (response.data.status !== 'pending') {
        if (quiet) {
          const now = Date.now();
          const quietMs = now - quiet.quietSince;
          const hiddenMs = hiddenDuring({ now, lastEventAt: quiet.quietSince, hiddenFrom, hiddenUntil });
          reportChatError(
            hiddenMs > 0
              ? {
                  code: 'stream_background',
                  message: `The page was in the background for ${Math.round(hiddenMs / 1000)} s of ${Math.round(quietMs / 1000)} s with no stream event; loaded the saved answer.`,
                  conversationId: convId,
                  executionId,
                }
              : {
                  code: 'stream_end_missing',
                  message: `The answer was saved, but the stream's final event never came (${Math.round(quietMs / 1000)} s quiet); loaded the saved answer.`,
                  conversationId: convId,
                  executionId,
                },
          );
        }
        stopWatchdog();
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        endTurnForServerCopy();
        try {
          const conv = await chatApi.getConversation(convId, { lazyResults: true });
          if (conv.success && conv.data.messages) {
            const transformed = transformApiMessages(conv.data.messages, { events: true });
            setState((prev) => ({
              ...prev,
              messages: transformed,
              conversationTitle: conv.data.title || prev.conversationTitle,
              isStreaming: false,
              isCancelling: false,
              error: null,
            }));
            handlers.onHistoryLoaded?.(conv.data);
          } else {
            setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: null }));
          }
        } catch {
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: null }));
        }
      }
      lastDataEventTime = Date.now();
    } catch {
      lastDataEventTime = Date.now();
    } finally {
      staleCheckInFlight = false;
    }
  }

  // ─── History adoption ───────────────────────────────────────────────────────
  //
  // THE HOST OWNS THE FETCH; THE ENGINE OWNS THE STATE. Server history used to be
  // downloaded by the engine itself on every mount, which made re-opening the same
  // conversation ten times download it ten times. The React host now reads it
  // through the query layer (`conversationsQueries.detail`), so a revisit is served
  // from cache and revalidated behind the paint, and hands the result here.
  //
  // Nothing about this weakens the resilience surface: the engine still owns its
  // OWN recovery fetches (`pollForCompletion` / `checkStaleStream`), which are
  // stream-lifecycle concerns rather than "open this conversation".

  /**
   * True while ANY live activity owns the transcript: an open SSE connection, the
   * polling fallback, an unfinished streaming placeholder, or a pending cancel.
   * Server history may NEVER be applied inside this window — the live stream is the
   * sole authority over the rows it is writing, and a late/background revalidation
   * landing here would overwrite text the user is watching arrive.
   */
  function isStreamActive(): boolean {
    return (
      eventSource !== null ||
      pollInterval !== null ||
      streamingMessageId !== null ||
      isCancelling ||
      state.isStreaming ||
      state.isCancelling
    );
  }

  /**
   * Build the seq dedup set from persisted history — collision-free dedup for SSE
   * reconnect (skip events already rendered from persisted messages).
   */
  function dedupFromHistory(apiMessages: ApiMessage[]): Set<number> {
    const dedup = new Set<number>();
    for (const msg of apiMessages) {
      const seq = msg.metadata?.seq;
      if (seq !== undefined) dedup.add(seq);
    }
    return dedup;
  }

  /** Write server history into the store. Unconditional — callers do the guarding. */
  function applyHistory(data: ConversationData) {
    conversationId = data.id;
    messagesConversationId = data.id;
    appliedHistory = data;
    dedupKeys = dedupFromHistory(data.messages);
    const transformedMessages = transformApiMessages(data.messages, { events: true });
    setState((prev) => ({
      ...prev,
      conversationId: data.id,
      messages: transformedMessages,
      conversationTitle: data.title || null,
      isLoadingHistory: false,
      error: null,
    }));
  }

  /**
   * Is this transformed server row ALREADY on screen?
   *
   * Exact, not a heuristic, in BOTH directions:
   *  • `held` — `transformApiMessages` names every history row `msg_{serverMessageId}`,
   *    and that id is stable and identical in every tab, so a plain membership test
   *    answers for every row that came from the server.
   *  • {@link authoredMessageIds} — the server's own list of what each of THIS
   *    engine's turns persisted, so a row we drew locally (whose on-screen id is a
   *    local one) is recognised by the id the server gave it.
   *
   * Together they cover every row that can be on screen, which is why the merge no
   * longer has to refuse on a screen that has sent a turn.
   */
  function isAlreadyOnScreen(row: EngineMessage, held: ReadonlySet<string>): boolean {
    return held.has(row.id) || authoredMessageIds.has(row.id);
  }

  /**
   * ADD what the server has and we do not — and touch nothing else.
   *
   * This is what makes a conversation open in two tabs converge (owner, July 25):
   * tab B sends a turn, tab A revalidates on its next visit/focus, and the new
   * messages appear at the bottom of tab A.
   *
   * WHY ADD RATHER THAN REPLACE. The rows on screen carry state the history payload
   * does not return — the §C reasoning traces (`reasoning` / `reasoningMs`) and the
   * live `partial` markers. Re-applying a snapshot wholesale erases them, remounts
   * every row (so `content-visibility` measurements and the per-row streaming stores
   * are thrown away), and would fire after EVERY turn, because `onCompleted`
   * revalidates. Appending cannot do any of that: existing rows are untouched
   * objects, so React reconciles them by identity and only the new rows mount.
   *
   * ORDER IS THE SERVER'S. `next` is the whole transcript in server order and our
   * rows are a prefix of it, so appending the remainder preserves the thread. A row
   * we hold that the server no longer has simply stays — there is no message-delete
   * endpoint, and dropping rows is not this function's job.
   *
   * `dedupKeys` and `appliedHistory` are updated TOGETHER with the rows, which is
   * exactly the invariant the old bail-out existed to protect: the dedup set now
   * describes precisely the history the rendered rows came from, so an SSE reconnect
   * still skips the right events (see {@link appliedHistory}).
   */
  function mergeServerHistory(data: ConversationData): boolean {
    const next = transformApiMessages(data.messages, { events: true });
    const nextIds = new Set(next.map((m) => m.id));

    // EXTEND ONLY. Every row we show must still exist in the new snapshot, or this
    // snapshot does not describe the transcript on screen and appending to it would
    // leave a row behind that the server no longer renders. Rows this engine drew
    // itself are exempt: they carry LOCAL ids that can never appear in a server
    // snapshot, and the server's copies of them are recognised by
    // `authoredMessageIds` instead.
    //
    // It is not hypothetical. `transformApiMessages` decides whether an untagged
    // assistant message is the final answer or inter-tool narration by looking
    // AHEAD for tool work in the same turn — so a snapshot fetched while another tab
    // is mid-turn can render a line as the answer, and the next snapshot, now
    // carrying that turn's tool rows, reclassify the SAME message as narration and
    // drop it. Bailing here leaves the screen exactly as it was and waits for a
    // snapshot that agrees; `appliedHistory` and `dedupKeys` are deliberately left
    // pointing at the history the rows really came from.
    //
    // Lines are exempt too: the server may take one away (its draft went back to
    // Lawexa's version), and the lines are applied by their own rule below.
    for (const row of state.messages) {
      if (!isServerRowId(row.id) || isEventMessage(row)) continue;
      if (!nextIds.has(row.id)) return false;
    }

    const held = new Set(state.messages.map((m) => m.id));
    const added = next.filter((row) => isTurnRow(row) && !isAlreadyOnScreen(row, held));
    for (const id of nextIds) unconfirmedEventIds.delete(id);

    // Re-point the dedup/history bookkeeping at the snapshot the rows now describe,
    // whether or not anything was appended — a revalidation that changed nothing
    // still moves us onto the newer snapshot object.
    appliedHistory = data;
    dedupKeys = dedupFromHistory(data.messages);
    // The questions this engine drew take the fields only the server's copies
    // have: who they tag, who asked (server-fields.ts). Their ids stay local.
    // An answer on screen takes the server's word on its draft edits (server-fields.ts).
    const enriched = adoptDraftEditResults(adoptServerFields(state.messages, next), next);
    // The snapshot's lines (the draft "edited" line), each in its place in time:
    // new ones placed, held ones refreshed by id, ones the server took away gone.
    const lined = applySnapshotEvents(state.messages, next, unconfirmedEventIds);
    if (added.length === 0 && enriched === state.messages && lined === state.messages) return false;

    // Appended rows are the SERVER's and keep their `msg_` ids, so a later merge
    // recognises them through `held` exactly as it does the seeded ones. The
    // return value still says whether TURNS were added; a line alone is not one.
    setState((prev) => ({
      ...prev,
      messages: [...applySnapshotEvents([...adoptDraftEditResults(adoptServerFields(prev.messages, next), next), ...added], next, unconfirmedEventIds)],
      conversationTitle: data.title || prev.conversationTitle,
    }));
    return added.length > 0;
  }

  /**
   * Adopt server history the host fetched (from cache or network). Returns whether
   * the transcript was actually replaced.
   *
   * THREE GUARDS, in order — each one protects an answer the user could otherwise
   * lose:
   *
   *  1. WRONG CONVERSATION. A response for a different id is ignored outright, so a
   *     late resolve from a conversation the user has navigated away from can never
   *     paint under the current one.
   *  2. THE LIVE STREAM ALWAYS WINS ({@link isStreamActive}). Nothing is touched —
   *     not even `dedupKeys`, because rebuilding it mid-stream from history that now
   *     contains the CURRENT turn's persisted `seq` values would make the engine drop
   *     the rest of that turn's events as duplicates, silently truncating the answer.
   *  3. NEVER REPLACE THE VIEW — ADD TO IT. Once the engine holds THIS
   *     conversation's messages, a NEWER snapshot is never applied wholesale. It is
   *     {@link mergeServerHistory merged}: rows the server has and we do not are
   *     appended, and nothing on screen is touched. The same snapshot the rows came
   *     from still just refreshes `dedupKeys` (that re-arm is what keeps a
   *     StrictMode remount's reconnect from re-rendering already-persisted events,
   *     since the unmount cleared the set). Rows belonging to a DIFFERENT
   *     conversation are always replaced — see {@link messagesConversationId}.
   *
   *     Why never replace: the engine's rows carry state the server response does
   *     not — the §C reasoning traces (`reasoning` / `reasoningMs`) and the live
   *     `partial` markers — so wholesale replacement would silently erase them, and
   *     a response that lags the just-finished turn by even one message would blank
   *     an answer the user is reading. Appending has neither failure mode.
   *
   *     Why merging is nonetheless SAFE where it used to bail: the old bail-out
   *     protected the pairing of `dedupKeys` with the rendered rows. The merge
   *     updates both from the same snapshot in the same step, so that pairing is
   *     preserved by construction rather than by refusing to act. Rows this client
   *     drew ITSELF are recognised through {@link authoredMessageIds}, which the
   *     server fills via `persisted_message_ids`; the only remaining bail-out is a
   *     turn whose ids never arrived (see {@link turnsAwaitingIds}).
   */
  function adoptConversationHistory(data: ConversationData): boolean {
    if (conversationId !== null && data.id !== conversationId) return false;
    if (isStreamActive()) return false;
    const holdsThisConversation =
      messagesConversationId === data.id && state.messages.length > 0;
    if (holdsThisConversation && data !== appliedHistory) {
      // The ONE remaining bound, and it is the backend's own (doc §7): a turn whose
      // persisted ids never arrived — only reachable via the client-side `timeout`
      // event, which finalizes nothing. Until those ids land, this engine holds rows
      // whose server identity it does not know, so the server's copies of them would
      // be appended as new. The authoritative terminal received on reconnect settles
      // it; a stream that never delivers one waits for the screen to be re-opened.
      if (turnsAwaitingIds > 0) return false;
      return mergeServerHistory(data);
    }
    dedupKeys = dedupFromHistory(data.messages);
    if (holdsThisConversation) return false;
    applyHistory(data);
    return true;
  }

  // Confidential sibling of the adoption path above — confidential conversations
  // 404 from the server by design, so history comes from IndexedDB. This one DOES
  // own its read, because the device-owned transcript must never travel through the
  // shared query cache. Returns true if a transcript was found, false on a cold-load
  // (wiped / new device).
  async function loadConversationHistoryFromIDB(convId: string): Promise<boolean> {
    setState((prev) => ({ ...prev, isLoadingHistory: true, error: null, conversationId: convId }));
    conversationId = convId;
    try {
      const transcript = await getTranscript(convId);
      if (!transcript) {
        setState((prev) => ({
          ...prev,
          messages: [],
          isLoadingHistory: false,
          error: 'confidential_transcript_lost',
        }));
        return false;
      }
      // Prune-on-open (§A7-39, 1c): a confidential upload is deleted server-side
      // after 24h, so attachment references past their `expires_at` are dropped
      // here rather than rendered as if the file still exists. Captured once as an
      // action value (never in a render path). Non-destructive to IDB — the filter
      // is at map time; the stored transcript TEXT is never touched (the owner copy
      // promises it lives "until you delete it").
      const now = Date.now();
      const messages: EngineMessage[] = transcript.messages.map((m, idx) => {
        const live = (m.attachments ?? []).filter(
          (a) => !isConfidentialAttachmentExpired(a.expires_at, now),
        );
        const list: MessageAttachment[] | undefined =
          live.length > 0
            ? live.map((a) => ({
                file_id: a.file_id,
                file_name: a.file_name,
                file_size: a.file_size,
              }))
            : undefined;
        return {
          id: `${m.local_id}_${idx}`,
          role: m.role === 'tool' ? 'assistant' : m.role,
          content: m.content,
          timestamp: new Date(m.created_at),
          ...(list && { attachments: list, attachment: list[0] }),
        } as ChatMessage;
      });
      messagesConversationId = convId;
      // Device-owned rows, named from the IDB `local_id` — outside BOTH id
      // namespaces, and a confidential conversation never reaches the server detail
      // query at all, so no merge can ever see them.
      setState((prev) => ({
        ...prev,
        messages,
        conversationTitle: transcript.title ?? prev.conversationTitle,
        isLoadingHistory: false,
      }));
      return true;
    } catch {
      setState((prev) => ({ ...prev, isLoadingHistory: false, error: 'confidential_transcript_lost' }));
      return false;
    }
  }

  async function fetchConversationTitle(convId: string) {
    try {
      const response = await chatApi.getConversation(convId, { lazyResults: true });
      if (response.success && response.data.title) {
        setState((prev) => ({ ...prev, conversationTitle: response.data.title }));
      }
    } catch {
      // Silently fail — title is not critical.
    }
  }

  // ─── SSE stream connection ──────────────────────────────────────────────────

  function connectToStream(
    execId: string,
    initialMessage?: string,
    initialAttachments?: MessageAttachment[] | MessageAttachment,
    initialRedaction?: RedactionSummary,
    initialMessageId?: number | null,
    initialVoiceKey?: string,
  ) {
    const token = getToken();
    if (!token) {
      const error = 'Authentication required';
      setState((prev) => ({ ...prev, error }));
      handlers.onError?.(error);
      return;
    }
    // A turn this screen has already seen end: nothing to attach to.
    if (settledExecutions.has(execId)) return;
    // Prevent multiple simultaneous connections. Asking again for the execution
    // already followed is a no-op (a host following a turn it is already on).
    if (eventSource) {
      if (execId !== executionId) {
        console.warn('Already connected to a stream, ignoring duplicate connection');
      }
      return;
    }

    if (initialMessage) {
      // Born holding this question (`initialHandoff`): attach to that row, never draw a second.
      const seeded = handedAtBirth !== null && initialMessage === handedAtBirth.content
        ? state.messages.find((m) => m.id === handedAtBirth?.id)
        : // Or already on screen from the server's own record (a cached copy beat the handoff): that row.
          typeof initialMessageId === 'number'
          ? state.messages.find((m) => m.id === `${SERVER_ROW_PREFIX}${initialMessageId}`)
          : undefined;
      handedAtBirth = null;
      const handed = seeded ?? addUserMessage(initialMessage, initialAttachments, undefined, initialRedaction);
      // The home composer's message is saved already (its start response gave
      // the id): drawn with it, as send() draws its own, so the jobs and agents
      // this turn starts find their question at once (Lucy's check 2, 13
      // November 2026), and the merge knows the row.
      if (typeof initialMessageId === 'number') {
        rememberAuthoredIds([initialMessageId]);
        setMessages((msgs) => msgs.map((m) => (m.id === handed.id ? { ...m, savedId: initialMessageId } : m)));
      }
      // A dictated homepage question: its voice line, saving then playable, as
      // a question sent from this box draws it (voice-after-send).
      const voiceClip = initialVoiceKey && !('voiceClip' in handed && handed.voiceClip) ? heldVoiceClip(initialVoiceKey) : null;
      if (voiceClip) setMessages((msgs) => msgs.map((m) => (m.id === handed.id ? { ...m, voiceClip } : m)));
    }

    // A TURN BEGINS. Counted here rather than in `send()` because this is the one
    // door BOTH routes into a turn pass through — a `send()` from the composer and
    // the home handoff, which draws its user row above and never calls `send()`.
    // Settled by whichever terminal event reports what the execution persisted.
    // A turn a disconnect cut, attached again, is the same turn: counted once.
    const resuming = interruptedExecution !== null && execId === interruptedExecution;
    if (resuming) interruptedExecution = null;
    else turnsAwaitingIds += 1;

    // Streaming — no assistant placeholder yet (created on the first text_delta).
    // Its origin: the handoff's message makes it this engine's own turn; a
    // reconnect, or `send`'s own connect, keeps the origin already set; any
    // other connect attaches to a turn already running (Spaces F4).
    setState((prev) => ({
      ...prev,
      isStreaming: true,
      isCancelling: false,
      error: null,
      // The stream is open: the send is over (redaction included).
      sending: false,
      turnOrigin: initialMessage || resuming
        ? 'own'
        : prev.isStreaming && prev.turnOrigin !== null
          ? prev.turnOrigin
          : 'followed',
    }));
    executionId = execId;

    // Over Reverb when this answer's start or status response named it, else
    // today's stream (answer-source.ts). Either way the login token travels in
    // a header, never in an address (addresses end up in logs and history).
    const es = openAnswerSource({ executionId: execId, getToken });
    eventSource = es;
    startWatchdog();

    // Snapshot the dedup set built from history — skip SSE events already rendered.
    const dedup = dedupKeys;
    // A live event relayed twice on this connection is dropped before any
    // handler sees it, text included (live-seq.ts). Every listener below is
    // registered through `on`.
    const repeatedOnThisConnection = createLiveSeqFilter();
    const on = (type: string, handler: (e: Event) => void) =>
      es.addEventListener(type, (e) => {
        if (repeatedOnThisConnection((e as MessageEvent).data)) return;
        handler(e);
      });
    // The rows on screen before this connection drew anything: a run whose
    // answer is among them had already ended (`completed` below).
    const heldAtConnect: ReadonlySet<string> = new Set(state.messages.map((m) => m.id));
    /* Seeded AT CONNECT, not left at 0 until the first data event. A stream that
       opens, heartbeats, and never carries a single data event is precisely the
       "the service died and nobody told the connection" case; leaving this unset
       until the first delta would mean that case never triggered the check at all.
       The old counter started from zero on connect and had this for free. */
    lastDataEventTime = Date.now();
    const markDataEvent = () => {
      lastDataEventTime = Date.now();
      lastProgressAt = lastDataEventTime;
    };

    /* The row `connected`'s text was drawn into on this connection's first
       connect. A first connect is answered with the turn replayed from its start
       (0-0), deltas included, so that row only stands in until the replay's own
       text arrives: kept, it was retired as a finished answer and the text showed
       twice (24 October 2026, the reload mid-answer). A transport reconnect
       (Last-Event-ID) replays only what it missed and keeps its row. */
    let connects = 0;
    let standInId: string | null = null;

    // connected — on reconnect the backend may replay `accumulated_text` so the
    // user sees no gap after a refresh mid-stream.
    on('connected', (e) => {
      connects += 1;
      lastEventTime = Date.now();
      reconnectCount = 0; // reset on successful connection
      markDataEvent();
      // Back after a drop: the handshake is not progress, so the reconnect's
      // own clock starts now (`stallVerdict`, 'reconnected-empty').
      if (reconnectingSince > 0) reconnectingSince = Date.now();
      // Back after the planned drop: the drop is over, and the next one is
      // a fault again unless the server pauses once more.
      pausedRoll = false;
      const data = parseEvent<ConnectedEvent>((e as MessageEvent).data);
      if (data?.accumulated_text) {
        const iteration = currentIteration ?? 0;
        const msgId = ensureStreamingPlaceholder(iteration);
        seedText(msgId, data.accumulated_text);
        setMessages((msgs) =>
          msgs.map((m) => (m.id === msgId ? { ...m, content: data.accumulated_text! } : m)),
        );
        if (connects === 1) standInId = msgId;
      }
      handlers.onConnected?.();
    });

    on('iteration', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<IterationEvent>((e as MessageEvent).data);
      if (event) handlers.onIteration?.(event);
    });

    on('handover_started', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<HandoverStartedEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      addHandoverMessage(event);
    });

    on('handover_complete', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<HandoverCompleteEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      updateHandoverMessage(event);
    });

    // context_compacted — a long reply's earlier reading was summarised: one
    // quiet step where it happened (context-compacted.ts).
    on('context_compacted', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<ContextCompactedEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      const step = compactedStep(generateId(), new Date(), event.agent_slug);
      setMessages((msgs) => [...msgs, step]);
    });

    // tool_calling — add a tool row and open it in `toolCalls`, so tool_complete
    // closes the right row when several calls are out at once. Internal
    // `_handover` tool calls are skipped (not user-visible).
    on('tool_calling', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<ToolCallingEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      if (event.tool_call.name === '_handover') return;
      const msgId = addToolMessage(event);
      toolCalls.open(event.tool_call.name, msgId, event.tool_call_id);
      if (event.tool_call.name === RUN_TOGETHER && event.tool_call_id) batches.set(event.tool_call_id, msgId);
      handlers.onToolCalling?.(event);
    });

    // tool_batch_calling / tool_batch_complete — one lookup of a run_together
    // batch started or ended. They run 4 at a time and end in any order, so each
    // is matched by its own tool_call_id under its batch's (lib/utils/tool-batch.ts).
    on('tool_batch_calling', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<ToolBatchCallingEvent>((e as MessageEvent).data);
      if (!event?.parent_tool_call_id || !event.tool_call_id) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      updateBatch(event.parent_tool_call_id, (batch) =>
        batchOnCalling(batch, { callId: event.tool_call_id, tool: event.tool_call.name }),
      );
    });

    on('tool_batch_complete', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<ToolBatchCompleteEvent>((e as MessageEvent).data);
      if (!event?.parent_tool_call_id || !event.tool_call_id) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      updateBatch(event.parent_tool_call_id, (batch) =>
        batchOnComplete(batch, {
          callId: event.tool_call_id,
          tool: event.tool_call.name,
          result: event.tool_result,
          latencyMs: event.latency_ms,
        }),
      );
    });

    // tool_complete — close the row with this tool_call_id, else the oldest open
    // row for this tool name.
    on('tool_complete', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<ToolCompleteEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      if (event.tool_call.name === '_handover') return;
      const msgId = toolCalls.close(event.tool_call.name, event.tool_call_id);
      if (msgId) updateToolMessage(msgId, event);
      handlers.onToolComplete?.(event);
    });

    // text_delta — token-level text. NEVER dedup on seq (deltas are ephemeral and
    // seq is a shared monotonic counter). agent_slug present ⇒ sub-agent text
    // (into the handover row's live store); else orchestrator text (into the
    // placeholder's live store). Both buffer + flush; no per-token setState.
    on('text_delta', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<TextDeltaEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.agent_slug) {
        const id = agentSlugToMessageId.get(event.agent_slug);
        if (id) appendText(id, event.delta);
      } else {
        if (standInId) {
          dropStandIn(standInId);
          standInId = null;
        }
        const msgId = ensureStreamingPlaceholder(event.iteration);
        appendText(msgId, event.delta);
      }
    });

    // text_done — text stream finished for this iteration. Stop the cursor but
    // keep content visible; `completed` will replace it with authoritative text.
    on('text_done', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<TextDoneEvent>((e as MessageEvent).data);
      if (!event) return;
      if (event.agent_slug) return; // only stop the orchestrator cursor here

      const msgId = streamingMessageId;
      if (msgId) {
        const finalText = liveText.get(msgId) ?? '';
        setMessages((msgs) =>
          msgs.map((m) => (m.id === msgId ? { ...m, content: finalText, isStreaming: false } : m)),
        );
        // text_done = "the answer text is complete": reveal it in full now (the row
        // already reads message.content once isStreaming flips false) — but hand the
        // final text over as a bounded DRAIN rather than a snap, so the last ~350ms of
        // already-arrived text keeps revealing at the normal rhythm instead of landing
        // in one frame (the end-of-answer "pop"). Presentation only: the row above
        // ALREADY carries the full authoritative text, so nothing after this point
        // depends on the smoother, and the drain's worst failure mode is the old pop —
        // never stranded text. Capped at `maxDrainMs` and abandoned by every other
        // terminal; see the TERMINAL DRAIN note in stream-smoother.ts.
        textSmoother.finish(msgId, finalText);
      }

      // Confidential: persist the orchestrator's accumulated text the moment
      // text_done fires — the device's one shot before the server discards it.
      // The later `completed` write idempotently updates the same row.
      const convId = conversationId;
      if (convId && isConfidential(convId) && msgId) {
        const accumulated = liveText.get(msgId) ?? '';
        if (accumulated.trim()) void appendAssistantTurn(convId, accumulated).catch(() => {});
      }
    });

    // text_reset — the model retried this iteration's text. Clears the accumulator.
    // Carries the narration-vs-final heuristic (see below).
    on('text_reset', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const event = parseEvent<TextResetEvent>((e as MessageEvent).data);
      if (!event) return;

      if (event.agent_slug) {
        // Capture sub-agent narration before clearing its buffer.
        const id = agentSlugToMessageId.get(event.agent_slug);
        const currentText = id ? liveText.get(id) ?? '' : '';
        if (currentText.trim()) handlers.onNarration?.(currentText.trim(), event.agent_slug);
        if (id) seedText(id, '');
        return;
      }

      const msgId = streamingMessageId;
      const currentText = msgId ? liveText.get(msgId) ?? '' : '';
      // Option A heuristic: the backend emits text_type:"response" for inter-tool
      // narration too, so text_type alone misclassifies narration as a final
      // answer. The real discriminator is reason:"tool_call" — a genuine final
      // response is terminated by text_done, never by text_reset with
      // reason:"tool_call". (Track for backend: persist metadata.type "narration".)
      const isFinalResponse = event.text_type === 'response' && event.reason !== 'tool_call';

      if (isFinalResponse && currentText.trim() && msgId && currentIteration === event.iteration) {
        // The orchestrator's real answer — finalize the placeholder in place and
        // detach refs so the next iteration creates a fresh one.
        const trace = takeReasoning(msgId);
        setMessages((msgs) =>
          msgs.map((m) =>
            m.id === msgId ? { ...m, content: currentText, isStreaming: false, ...trace } : m,
          ),
        );
        clearText(msgId);
        messageIdToIteration.delete(msgId);
        streamingMessageId = null;
        currentIteration = null;
        return;
      }

      // Narration text: show transiently via onNarration.
      if (currentText.trim() && !isFinalResponse) handlers.onNarration?.(currentText.trim());

      // Narration reset (or empty response): clear accumulator and remove the
      // placeholder so an empty bubble never flashes before the next iteration.
      if (msgId && currentIteration === event.iteration) {
        clearText(msgId);
        takeReasoning(msgId);
        messageIdToIteration.delete(msgId);
        setMessages((msgs) => msgs.filter((m) => m.id !== msgId));
        streamingMessageId = null;
        currentIteration = null;
      }
    });

    // heartbeat — socket alive but no data. Track consecutive heartbeats; over the
    // threshold, verify the AI actually finished (another tab may have consumed
    // the terminal events).
    // stream_paused — the server's 5-minute limit for one connection, while the
    // answer goes on (the 5-minute stream fix, 29 October 2026). The server
    // then ends the body without `end`, and the transport reconnects with
    // Last-Event-ID as for any drop. Here the drop is only marked as planned.
    on('stream_paused', () => {
      lastEventTime = Date.now();
      pausedRoll = true;
    });

    on('heartbeat', () => {
      lastEventTime = Date.now();
      /* Heartbeats keep `lastEventTime` fresh, so the 60s silence watchdog above
         can never fire while they flow — this is the only thing that catches a
         connection that is alive and carrying nothing. Measured against the last
         DATA event, so a server that slows its heartbeats down cannot slow this
         down with it. See DATA_SILENCE_MS. */
      if (lastDataEventTime && Date.now() - lastDataEventTime > DATA_SILENCE_MS) {
        void checkStaleStream();
      }
    });

    // thinking — the model is actively reasoning. Reset the stale-detection
    // counters so the watchdog/heartbeat checks don't falsely trigger, AND (NEW,
    // §C upgrade) accumulate any reasoning tokens the event carries. v1 discarded
    // these; here they feed the per-message reasoning trace. The token field is
    // read defensively because the backend's thinking payload shape is still
    // firming up — whichever text field is present is captured; none ⇒ no-op.
    on('thinking', (e) => {
      lastEventTime = Date.now();
      markDataEvent();
      const data = parseEvent<{
        iteration?: number;
        delta?: string;
        text?: string;
        thinking?: string;
        content?: string;
      }>((e as MessageEvent).data);
      if (!data) return;
      const text = data.delta ?? data.text ?? data.thinking ?? data.content ?? '';
      if (!text) return;
      const iteration = data.iteration ?? currentIteration ?? 0;
      const entry = reasoningByIteration.get(iteration) ?? { text: '', startedAt: Date.now() };
      entry.text += text;
      reasoningByIteration.set(iteration, entry);
      // If the answer placeholder for this iteration already exists, stream the
      // reasoning live into it (paced by the reasoning smoother).
      if (streamingMessageId && currentIteration === iteration) {
        pushReasoning(streamingMessageId, iteration);
      }
    });

    // completed — for v2_stream, replace the streaming placeholder with the
    // authoritative content; for legacy, append a new assistant message.
    on('completed', (e) => {
      lastEventTime = Date.now();
      const event = parseEvent<CompletedEvent>((e as MessageEvent).data);
      if (!event) return;
      completedExecution = execId;
      settledExecutions.add(execId);
      if (event.seq !== undefined && dedup.has(event.seq)) return;
      settleTurn(event.persisted_message_ids);

      // The run's saved answer was on screen before this connection: the
      // server reported an ended run as still going, and this is its replay.
      // What the replay drew goes, and the saved answer stands alone.
      const savedAnswerId = answerMessageId(event.persisted_message_ids);
      if (answerAlreadyShown(state.messages, savedAnswerId, heldAtConnect)) {
        if (streamingMessageId) takeReasoning(streamingMessageId);
        streamingMessageId = null;
        currentIteration = null;
        resetStreamingBuffers();
        setMessages((msgs) => withoutReplayedRows(msgs, heldAtConnect));
        handlers.onCompleted?.(event);
        return;
      }

      const convId = conversationId;
      const confidential = !!convId && isConfidential(convId);
      const finalText = event.content ?? event.message ?? '';

      // replayable === false: the server discarded content (confidential mode /
      // late connect / DB replay). Fall back to the local transcript — never a
      // blank bubble.
      if (event.replayable === false && confidential && convId) {
        void (async () => {
          let savedAnswer: string | null = null;
          try {
            const transcript = await getTranscript(convId);
            savedAnswer =
              transcript?.messages.filter((m) => m.role === 'assistant').slice(-1)[0]?.content || null;
          } catch {
            savedAnswer = null;
          }
          const lostLine = () => addErrorMessage(lostAnswerLine(state.turnOrigin), 'TRANSCRIPT_LOST', false, null);
          const placeholderId = streamingMessageId;
          if (placeholderId) {
            if (!savedAnswer) {
              lostLine();
              return;
            }
            const answer = savedAnswer;
            const trace = takeReasoning(placeholderId);
            setMessages((msgs) =>
              msgs.map((m) => (m.id === placeholderId ? { ...m, content: answer, isStreaming: false, ...trace } : m)),
            );
            clearText(placeholderId);
            messageIdToIteration.delete(placeholderId);
            streamingMessageId = null;
            currentIteration = null;
            return;
          }
          // No answer streaming: draw it only if the turn does not show it
          // already (a terminal delivered twice drew it twice).
          const draw = textlessTerminalDraw(state.messages, savedAnswer);
          if (draw === 'answer' && savedAnswer) addAssistantMessage(savedAnswer);
          else if (draw === 'lost') lostLine();
        })();
        handlers.onCompleted?.(event);
        return;
      }

      // Confidential live path: persist the final content (idempotent with the
      // text_done write — appendAssistantTurn updates the last assistant row).
      if (confidential && convId && finalText.trim()) {
        void appendAssistantTurn(convId, finalText).catch(() => {});
      }

      const placeholderId = streamingMessageId;
      if (placeholderId) {
        const trace = takeReasoning(placeholderId);
        // Never blank an answer we already have. `completed` used to write
        // `event.content ?? event.message ?? ''` unconditionally, so an empty
        // `completed` (seen after `text_done` has already finalized the row) wiped
        // text the user was reading. Fall back to the authoritative accumulator, then
        // to whatever is already on the row — the same shape `end`/`timeout` use.
        const accumulated = liveText.get(placeholderId) ?? '';
        setMessages((msgs) =>
          msgs.map((m) => {
            if (m.id === placeholderId) {
              return {
                ...m,
                content: finalText || accumulated || m.content,
                isStreaming: false,
                ...trace,
              };
            }
            // Clear handoverResultContent when the final response duplicates it —
            // common with Writer agents whose output becomes the final text.
            const ho = m as HandoverMessage;
            if (ho.messageType === 'handover' && ho.handoverResultContent && ho.handoverResultContent.length > 50) {
              const hoContent = ho.handoverResultContent;
              if (finalText.includes(hoContent) || hoContent.includes(finalText)) {
                return { ...m, handoverResultContent: undefined } as HandoverMessage;
              }
            }
            return m;
          }),
        );
        clearText(placeholderId);
        messageIdToIteration.delete(placeholderId);
        streamingMessageId = null;
        currentIteration = null;
        resetStreamingBuffers();
      } else {
        addAssistantMessage(finalText);
      }
      // The answer just drawn from the stream has a local row id; the event's ids
      // name its saved copy (answer-id.ts), which the Word export asks for.
      if (savedAnswerId !== null) {
        setMessages((msgs) => stampAnswerId(msgs, savedAnswerId, (id) => id.startsWith(LOCAL_ROW_PREFIX)));
      }
      // The answer is a question card (`ends_with: "ask_user"`): drawn as one now,
      // from the event's `question_card`, when the server sends it; else the read
      // of the chat that follows every turn brings it (server-fields.ts). A
      // confidential chat saves nothing, so its card goes on the answer just drawn.
      if (event.ends_with === 'ask_user') {
        setMessages((msgs) => withCardFromCompleted(msgs, savedAnswerId, event.question_card, confidential));
      }
      // The turn drafted a skill (the skills tool): its card goes under the
      // answer now; else the read of the chat that follows every turn brings it.
      if (event.skill_draft) {
        setMessages((msgs) => withSkillDraftFromCompleted(msgs, savedAnswerId, event.skill_draft));
      }
      // The turn drafted a template (the draft_template tool): the same.
      if (event.template_draft) {
        setMessages((msgs) => withTemplateDraftFromCompleted(msgs, savedAnswerId, event.template_draft));
      }
      // The turn used samples the reader uploaded, beside any other card: the
      // "Save as my template" card goes under the answer now.
      if (event.template_saves) {
        setMessages((msgs) => withTemplateSavesFromCompleted(msgs, savedAnswerId, event.template_saves));
      }
      handlers.onCompleted?.(event);
    });

    // error (WITH data) — real backend error OR a CANCELLED confirmation. Browser
    // connection errors fire this listener with NO data and are left to onerror.
    on('error', (e) => {
      const data = (e as MessageEvent).data;
      if (!data) return; // connection error — handled by onerror

      lastEventTime = Date.now();
      stopWatchdog();

      const parsed = parseEvent<{
        error_code?: string;
        error_message?: string;
        message?: string;
        retryable?: boolean;
        retry_after_ms?: number | null;
        persisted_message_ids?: number[];
        /** A failed, free turn: withdraw what streamed (failed-turns-free). */
        discard_partial?: boolean;
        charged?: boolean;
      }>(data);
      settledExecutions.add(execId);
      settleTurn(parsed?.persisted_message_ids);

      // Close BEFORE branching so onerror's identity guard trips regardless of
      // branch. Clear executionId as defense against an orphan reconnect.
      es.close();
      eventSource = null;
      executionId = null;
      isCancelling = false;
      toolCalls.clear();
      closeBatches(parsed?.error_code === 'CANCELLED' ? 'stopped' : 'unfinished');
      handovers.clear();

      // CANCELLED: user-initiated stop — NOT an error. The placeholder's
      // partial text stays, marked "Stopped" (matches ChatGPT/Claude cancel behavior).
      if (parsed?.error_code === 'CANCELLED') {
        stopOpenPlaceholder();
        resetStreamingBuffers();
        return;
      }

      // Real error. FINALIZE THE OPEN PLACEHOLDER FIRST — this branch used to fall
      // straight through to `addErrorMessage`, leaving the streaming row at
      // `content:''` / `isStreaming:true` with its text living only in the live
      // store, and nothing after this point can ever finalize it (the watchdog is
      // stopped, the EventSource is closed and nulled, so no other terminal listener
      // will fire). The row therefore kept reading the live store forever: whatever
      // the smoother had not yet released was permanently invisible, and because
      // `showActions` is gated on `!isStreaming` the user could not even copy the
      // part they could see. Mirrors the `end`/`timeout` shape exactly, including the
      // `partial` marker, so an interrupted answer reads as interrupted.
      //
      // A FAILED TURN IS WITHDRAWN (Stay, 27 October 2026): the server says
      // `discard_partial: true` (and `charged: false`) on every turn that
      // failed after it started (Backend, failed-turns-free). The text that
      // streamed is not shown, so its row goes and the failed row stands in
      // its place. The tool steps already drawn stay; they are not the
      // answer. A server before that change keeps the old way: the text
      // stays, marked as interrupted.
      const failedTurn = parsed?.discard_partial === true;
      if (failedTurn) withdrawOpenPlaceholder();
      else finalizeOpenPlaceholder('error');

      if (parsed) {
        const errorMsg = parsed.error_message || parsed.message || 'Something went wrong';
        const errorCode = parsed.error_code || 'UNKNOWN';
        const retryable = parsed.retryable ?? false;
        const retryAfterMs = parsed.retry_after_ms ?? null;
        addErrorMessage(errorMsg, errorCode, retryable || failedTurn, retryAfterMs, null, failedTurn);
        handlers.onError?.(errorMsg);
      } else {
        const errorMsg = 'Stream error';
        setState((prev) => ({ ...prev, error: errorMsg, isStreaming: false, isCancelling: false }));
        handlers.onError?.(errorMsg);
      }
      resetStreamingBuffers();
    });

    // cancelled — backend-confirmed user stop. Keep partial text, marked "Stopped".
    on('cancelled', (e) => {
      settleTurn(parseEvent<CancelledEvent>((e as MessageEvent).data)?.persisted_message_ids);
      stopWatchdog();
      es.close();
      eventSource = null;
      executionId = null;
      isCancelling = false;
      toolCalls.clear();
      closeBatches('stopped');
      handovers.clear();
      stopOpenPlaceholder();
      resetStreamingBuffers();
      handlers.onCancelled?.();
    });

    // end — terminal. Finalize any placeholder left open.
    on('end', () => {
      stopWatchdog();
      es.close();
      eventSource = null;
      // The stream ended before the turn's `completed`: the stream is over, the
      // turn may not be (Lucy, 24 October 2026: a reload mid-answer drew the
      // first line as the whole answer, and nothing more came for 12 minutes).
      // The turn is followed by its status, as a stall is, and the finished
      // conversation loaded when it is done.
      const convId = conversationId;
      if (completedExecution !== execId && convId) {
        reportChatError({
          code: 'stream_stall',
          message: 'The stream ended before the answer was complete; followed the turn by its status.',
          conversationId: convId,
          executionId: execId,
        });
        reconnectCount = 0;
        reconnectingSince = 0;
        pausedRoll = false;
        pollForCompletion(convId);
        return;
      }
      closeFinishedTurn();
    });

    // timeout — terminal. The server's time limit ends the turn as free and
    // says so (`discard_partial: true`, Backend failed-turns-free): the text
    // is withdrawn, as on an error, and the failed row says it was not
    // finished and not charged. A server before that change keeps the old
    // way: the text stays, marked as timed out.
    on('timeout', (e) => {
      stopWatchdog();
      settledExecutions.add(execId);
      isCancelling = false;
      toolCalls.clear();
      closeBatches('unfinished');
      handovers.clear();
      const errorMsg = 'Stream timed out';
      const failedTurn = parseEvent<{ discard_partial?: boolean }>((e as MessageEvent).data)?.discard_partial === true;
      const placeholderId = streamingMessageId;
      if (failedTurn) {
        withdrawOpenPlaceholder();
        addErrorMessage(errorMsg, 'TIMEOUT', true, null, null, true);
        setState((prev) => ({ ...prev, error: errorMsg }));
      } else if (placeholderId) {
        const finalText = liveText.get(placeholderId) ?? '';
        const trace = takeReasoning(placeholderId);
        setState((prev) => ({
          ...prev,
          messages: prev.messages.map((m) => {
            if (m.id !== placeholderId) return m;
            const content = finalText || m.content;
            return {
              ...m,
              content,
              isStreaming: false,
              ...trace,
              ...(content ? { partial: { reason: 'timeout' as const } } : {}),
            };
          }),
          error: errorMsg,
          isStreaming: false,
          isCancelling: false,
        }));
        clearText(placeholderId);
        messageIdToIteration.delete(placeholderId);
        streamingMessageId = null;
        currentIteration = null;
      } else {
        setState((prev) => ({ ...prev, error: errorMsg, isStreaming: false, isCancelling: false }));
      }
      resetStreamingBuffers();
      handlers.onError?.(errorMsg);
      es.close();
      eventSource = null;
    });

    // Connection errors. Let the browser auto-reconnect while it can (it sends
    // Last-Event-ID so the backend replays missed events). Only intervene when the
    // EventSource is permanently CLOSED (readyState 2).
    es.onerror = () => {
      if (eventSource !== es) return;
      if (es.readyState === CONNECTING) {
        // The planned drop after `stream_paused`: reconnecting with
        // Last-Event-ID, with no stall clock, so a silent tool call right after
        // it is not taken for a dead stream.
        if (pausedRoll) return;
        // Reconnecting on its own, with Last-Event-ID. The watchdog gives the
        // reconnected stream a few seconds to carry progress (`./stall.ts`).
        reconnectingSince = Date.now();
        return;
      }
      const loginRejected = es.readyState === CLOSED && es.status === 401;
      stopWatchdog();
      es.close();
      eventSource = null;
      if (loginRejected) {
        // The login is gone or expired: reconnecting cannot help. Keep what was
        // streamed so far and stop, on the same path as a missing token.
        finalizeOpenPlaceholder('error');
        executionId = null;
        isCancelling = false;
        toolCalls.clear();
        closeBatches('unfinished');
        handovers.clear();
        resetStreamingBuffers();
        const error = 'Authentication required';
        setState((prev) => ({ ...prev, error, isStreaming: false, isCancelling: false }));
        handlers.onError?.(error);
        return;
      }
      reconnectStream();
    };
  }

  /**
   * A user's Stop. The text so far stays, marked "Stopped" at once, the same
   * mark a reload draws from the server's `partial` row (Tester, 27 October
   * 2026: a stopped answer had no mark until then). A stop before the first
   * word puts the grey "Stopped" line in the answer's place, the row a reload
   * draws from the server's no-text "Stopped." message (Backend's Stop fix,
   * 29 October 2026), never a blank row under the steps. Ends the turn's
   * streaming either way.
   */
  function stopOpenPlaceholder(): void {
    const placeholderId = streamingMessageId;
    if (placeholderId) {
      const finalText = liveText.get(placeholderId) ?? '';
      const trace = takeReasoning(placeholderId);
      setMessages((msgs) =>
        msgs.map((m) => {
          if (m.id !== placeholderId) return m;
          const content = finalText || m.content;
          return content
            ? { ...m, content, isStreaming: false, ...trace, partial: { reason: 'cancelled' as const } }
            : { ...stoppedRow(m.id), timestamp: m.timestamp };
        }),
      );
      clearText(placeholderId);
      messageIdToIteration.delete(placeholderId);
      streamingMessageId = null;
      currentIteration = null;
    } else {
      // Stopped before the answer's row was even opened.
      setMessages((msgs) => [...msgs, stoppedRow(generateId())]);
    }
    setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
  }

  /** The no-text stop's row, as the server saves it: `type: error`, flagged `stopped`. */
  function stoppedRow(id: string): ErrorMessage {
    return {
      id,
      role: 'assistant',
      content: 'Stopped.',
      timestamp: new Date(),
      messageType: 'error',
      errorCode: 'CANCELLED',
      retryable: false,
      retryAfterMs: null,
      stopped: true,
    };
  }

  /**
   * Finalize whatever streaming placeholder is still open, from the AUTHORITATIVE
   * accumulator, and detach the streaming refs. Used by the real-error terminal,
   * which previously abandoned the row mid-stream.
   *
   * CANNOT DOUBLE-FINALIZE: it no-ops when `streamingMessageId` is already null, and
   * nulls it before returning. Every other terminal either nulls the same ref before
   * this can run or cannot run at all afterwards (the EventSource is closed and
   * `eventSource`/`executionId` nulled before this is reached, so no sibling listener
   * and no `onerror` reconnect follows).
   */
  function finalizeOpenPlaceholder(reason: 'error'): void {
    const placeholderId = streamingMessageId;
    if (!placeholderId) return;
    const finalText = liveText.get(placeholderId) ?? '';
    const trace = takeReasoning(placeholderId);
    setMessages((msgs) =>
      msgs.map((m) => {
        if (m.id !== placeholderId) return m;
        const content = finalText || m.content;
        return {
          ...m,
          content,
          isStreaming: false,
          ...trace,
          ...(content ? { partial: { reason } } : {}),
        };
      }),
    );
    clearText(placeholderId);
    messageIdToIteration.delete(placeholderId);
    streamingMessageId = null;
    currentIteration = null;
  }

  /**
   * Take the open streaming placeholder off the list, text and all, and
   * detach the streaming refs: the withdrawal of an answer that failed after
   * it started. `true` when there was one.
   */
  function withdrawOpenPlaceholder(): boolean {
    const placeholderId = streamingMessageId;
    if (!placeholderId) return false;
    clearText(placeholderId);
    takeReasoning(placeholderId);
    messageIdToIteration.delete(placeholderId);
    setMessages((msgs) => msgs.filter((m) => m.id !== placeholderId));
    streamingMessageId = null;
    currentIteration = null;
    return true;
  }

  /** The replay rewrites what `connected`'s text stood in for: its row goes. */
  function dropStandIn(id: string): void {
    if (streamingMessageId !== id) return; // already finished or replaced
    clearText(id);
    takeReasoning(id);
    messageIdToIteration.delete(id);
    setMessages((msgs) => msgs.filter((m) => m.id !== id));
    streamingMessageId = null;
    currentIteration = null;
  }

  /**
   * Retire the OUTGOING placeholder when a NEW iteration starts without a
   * `text_reset` to close the old one.
   *
   * Pre-existing answer-text loss this closes: `ensureStreamingPlaceholder` created a
   * fresh row for the new iteration and simply abandoned the previous one at
   * `content:''` / `isStreaming:true`, with its text living only in the live store —
   * which `resetStreamingBuffers()` then wiped at the end of the turn, so that row
   * painted EMPTY from then on. The text is authoritative in `liveText`, so it is
   * written onto the row here (same shape `text_reset`'s final-response path uses);
   * a placeholder that accumulated nothing is removed instead, so an empty bubble
   * never flashes between iterations.
   */
  function retireStreamingPlaceholder(): void {
    const prevId = streamingMessageId;
    if (!prevId) return;
    const text = liveText.get(prevId) ?? '';
    const trace = takeReasoning(prevId);
    if (text.trim()) {
      setMessages((msgs) =>
        msgs.map((m) =>
          m.id === prevId ? { ...m, content: text, isStreaming: false, ...trace } : m,
        ),
      );
    } else {
      setMessages((msgs) => msgs.filter((m) => m.id !== prevId));
    }
    clearText(prevId);
    messageIdToIteration.delete(prevId);
    streamingMessageId = null;
  }

  // Clear the streaming accumulators at the end of a turn (v1 cleared
  // textByIteration + agentText). Structural rows are already finalized, so no
  // notify is needed here.
  function resetStreamingBuffers() {
    textSmoother.clear();
    reasoningSmoother.clear();
    liveText.clear();
    reasoningByIteration.clear();
    agentSlugToMessageId.clear();
    messageIdToIteration.clear();
  }

  /**
   * A finished turn's stream is over: any placeholder left open keeps its text
   * and stops streaming. Its `end` does this, and so does a reconnect after the
   * turn's terminal came, which has nothing left to fetch.
   */
  function closeFinishedTurn(): void {
    isCancelling = false;
    toolCalls.clear();
    closeBatches('unfinished');
    handovers.clear();
    const placeholderId = streamingMessageId;
    if (placeholderId) {
      const finalText = liveText.get(placeholderId) ?? '';
      const trace = takeReasoning(placeholderId);
      setState((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === placeholderId ? { ...m, content: finalText || m.content, isStreaming: false, ...trace } : m,
        ),
        isStreaming: false,
        isCancelling: false,
      }));
      clearText(placeholderId);
      messageIdToIteration.delete(placeholderId);
      streamingMessageId = null;
      currentIteration = null;
    } else {
      setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
    }
    resetStreamingBuffers();
  }

  // ─── SSE reconnection ───────────────────────────────────────────────────────
  // Reconnect the live stream before falling back to polling.
  function reconnectStream() {
    const execId = executionId;
    const convId = conversationId;
    if (!execId || reconnectCount >= SSE_MAX_RECONNECTS) {
      reconnectCount = 0;
      if (convId) {
        pollForCompletion(convId);
      } else {
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: 'Connection lost' }));
      }
      return;
    }
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    // The drop came after the turn's terminal: the turn is over, and a new
    // connection could only bring that terminal again. It ends here instead.
    if (settledExecutions.has(execId)) {
      stopWatchdog();
      reconnectCount = 0;
      closeFinishedTurn();
      return;
    }
    reconnectCount += 1;
    // Brief delay before reconnecting to avoid hammering the server.
    setTimeout(() => {
      if (!executionId) return; // intentionally closed during the delay
      connectToStream(executionId);
    }, SSE_RECONNECT_DELAY_MS);
  }

  // ─── Simple actions ─────────────────────────────────────────────────────────

  function setConversationId(id: string) {
    conversationId = id;
    setState((prev) => ({ ...prev, conversationId: id }));
  }

  function disconnect() {
    stopWatchdog();
    stopPolling();
    // A terminal drain must never outlive the surface it was drawing into: land it
    // before clearing, so no cursor keeps ticking for a row that is going away.
    textSmoother.abandonDrains();
    textSmoother.clear();
    reasoningSmoother.clear();
    // A turn still unaccounted for is cut here, not ended: remembered, so
    // recovery can attach to it again and settle it.
    if (executionId !== null && turnsAwaitingIds > 0 && eventSource) interruptedExecution = executionId;
    executionId = null;
    reconnectCount = 0;
    lastDataEventTime = 0;
    lastProgressAt = 0;
    reconnectingSince = 0;
    pausedRoll = false;
    dedupKeys = new Set();
    // Clear text accumulators on FULL disconnect (but never on SSE reconnect — the
    // placeholder must persist so `completed` can replace it).
    liveText.clear();
    reasoningByIteration.clear();
    agentSlugToMessageId.clear();
    messageIdToIteration.clear();
    streamingMessageId = null;
    currentIteration = null;
    toolCalls.clear();
    batches.clear();
    handovers.clear();
    isCancelling = false;
    if (eventSource) {
      eventSource.close();
      eventSource = null;
      setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
    }
  }

  // Graceful cancel — POSTs to the cancel endpoint and waits for a terminal SSE
  // event to finalize. Does NOT close the EventSource locally (a 200 means "cancel
  // accepted", not "stream stopped"; the terminal event is authoritative).
  function cancelStream() {
    const execId = executionId;
    const token = getToken();
    if (!execId || !token) return;
    if (isCancelling) return; // ref-based guard, immune to React batching
    isCancelling = true;
    // Stop must feel INSTANT. If a terminal drain is in flight (Stop pressed inside
    // the ~400ms after text_done), land it now — a cancel never waits on animation.
    textSmoother.abandonDrains();
    setState((prev) => ({ ...prev, isCancelling: true }));
    void chatApi.cancelStream(execId, token);
  }

  function clearChat() {
    disconnect();
    conversationId = null;
    messagesConversationId = null;
    appliedHistory = null;
    // Both belong to the conversation being cleared: the ids identify ITS rows, and
    // an unsettled turn of ITS cannot bind a different conversation's merge.
    authoredMessageIds.clear();
    unconfirmedEventIds.clear();
    turnsAwaitingIds = 0;
    interruptedExecution = null;
    jurisdiction = { mode: 'auto' };
    state = INITIAL_SNAPSHOT;
    commitFn(notifyStructural);
  }

  function setError(error: string | null) {
    setState((prev) => ({ ...prev, error }));
  }

  // ─── Send (centralized, with 409/redaction/block/error handling) ────────────

  async function send(
    message: string,
    options: SendMessageOptions = {},
  ): Promise<SendRefusal | null> {
    // A turn is already streaming here: this message cannot go. It used to
    // resolve as if sent, after the composer had cleared it, so a send in the
    // one render between attaching to a colleague's turn and the commit that
    // holds Send lost its words (Spaces F4 review N2). As a held refusal the
    // host gives them back; following the turn again is a no-op.
    if (eventSource) return { kind: 'held', by: null, executionId, since: null };
    dedupKeys = new Set(); // fresh send — no history to dedup against

    const convId = options.conversationId || conversationId;

    const attachmentsList: MessageAttachment[] =
      options.attachments ?? (options.attachment ? [options.attachment] : []);
    const fileIdsList: number[] =
      options.fileIds ?? (options.fileId !== undefined ? [options.fileId] : []);

    // Confidential source of truth is the injected resolver (v1 read the Zustand
    // store). Turn N>1 re-sends the full prior transcript from IndexedDB.
    const isConfidentialTurnN = !!convId && isConfidential(convId);
    // Redacted flag is sticky after turn 1, so it is never re-sent — but we still
    // need to know locally to swap the optimistic user message for the redacted form.
    const isRedactedTurnN = !!convId && isRedacted(convId);
    // A redacted chat stores and shows its files as "Document 1, 2…", never by
    // their own names (document-labels.ts): the question is drawn with the
    // labels the server will give, and takes the server's once the send answers.
    const shownAttachments = isRedactedTurnN ? labelDocuments(state.messages, attachmentsList) : attachmentsList;

    // Read prior history from IDB BEFORE appending the new user turn.
    let priorHistory: { role: 'user' | 'assistant' | 'tool'; content: string }[] = [];
    if (isConfidentialTurnN && convId) {
      try {
        const transcript = await getTranscript(convId);
        priorHistory = historyEntriesFor(transcript);
      } catch {
        priorHistory = [];
      }
      // Persist the new user turn to IDB BEFORE the POST so a crash can't lose it.
      try {
        await appendUserTurn(convId, {
          content: message,
          ...(shownAttachments.length > 0 && {
            attachments: shownAttachments.map((a) => ({
              file_id: a.file_id,
              file_name: a.file_name,
              file_size: a.file_size,
            })),
          }),
        });
      } catch {
        // Non-fatal — proceed with the POST.
      }
    }

    // What was saved before this send: a question saved by it has a larger id
    // (saved-turn.ts, for a send that fails after the server may have kept it).
    const savedBefore = largestSavedId(state.messages);
    const optimisticMsg = addUserMessage(message, shownAttachments, options.replyTo);
    // Answers to a question card: the row is drawn as a bubble of the questions and answers.
    const questionAnswers = options.questionAnswers;
    // A dictated question carries its voice, drawn under it at once.
    const voiceClip = options.voiceClip;
    if (voiceClip) {
      setMessages((msgs) => msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, voiceClip } : m)));
    }
    if (questionAnswers) {
      setMessages((msgs) => msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, cardAnswers: questionAnswers } : m)));
    }
    setState((prev) => ({ ...prev, isStreaming: true, isCancelling: false, error: null, turnOrigin: 'own', sending: true }));

    try {
      streamMode = options.streamMode;
      const choice: JurisdictionChoice = options.jurisdiction ?? { mode: 'auto' };
      jurisdiction = choice;

      const baseBody = {
        message,
        stream: true as const,
        ...(convId && { conversation_id: convId }),
        ...(fileIdsList.length > 0 && { file_ids: fileIdsList }),
        ...(options.studyMode && { study_mode: true }),
        ...(options.workflowId && { workflow_id: options.workflowId }),
        ...(options.streamMode && { stream_mode: options.streamMode }),
        // Confidential turn N: re-send the prior transcript. is_confidential is set
        // once at creation (turn 1) and is immutable — never re-sent here.
        ...(isConfidentialTurnN && { messages: priorHistory }),
        // A reply names its target by its saved id (space chat replies).
        ...(convId && options.replyTo && { reply_to_message_id: options.replyTo.id }),
        // A voice held on the device goes up after the send, linked to the saved message.
        ...(voiceClip && !voiceClip.pending && { voice_clip_id: voiceClip.id }),
        // A recording's suggested action: the server links this turn's answer to it.
        ...(convId && options.recordingSuggestion && { recording_suggestion: options.recordingSuggestion }),
        // "Go ahead with what is ready": the answer does not wait for files still being read.
        ...(options.proceedWithReadyFiles && { proceed_with_ready_files: true }),
        // Answers to the open question card, one per question in order. A
        // confidential chat's card has no saved id: its answers are the message.
        ...(convId &&
          questionAnswers &&
          questionAnswers.cardMessageId !== null && {
            question_answers: {
              card_message_id: questionAnswers.cardMessageId,
              answers: answersPayload(questionAnswers.answers),
            },
          }),
      };
      const response = await chatApi.start(applyJurisdiction(baseBody, choice));
      // How this answer will be delivered (answer-source/transports.ts).
      noteTransport(response.data, convId);

      if (response.success) {
        // The server closed the open card with this send: answered by these
        // answers, else skipped by a typed message. The screen says so now.
        setMessages((msgs) => withOpenCardClosed(msgs, questionAnswers?.answers ?? null));
        // BELT-AND-BRACES RECONCILIATION (backend doc §5). The optimistic user row
        // above carries a local id; this is the server id it was saved under, known
        // BEFORE the stream even opens. Recording it here means the user's own
        // message stays recognisable to the merge even if the stream dies without
        // ever delivering a terminal event — the one path the terminal's
        // `persisted_message_ids` cannot cover. Absent for confidential turns, which
        // persist nothing; `rememberAuthoredIds` ignores that.
        const userMessageId = response.data.user_message_id;
        // The words are in; their voice now goes up, linked to the message they were saved as.
        if (voiceClip?.pending) {
          if (userMessageId !== undefined) void sendHeldVoice(voiceClip.pending, userMessageId);
          else dropVoice(voiceClip.pending);
        }
        if (userMessageId !== undefined) {
          rememberAuthoredIds([userMessageId]);
          // …and the row itself carries it, as a streamed answer carries its own
          // (answer-id.ts): the merge keeps this local row, so without it the
          // reader's own question could not be replied to, or jumped to from a
          // colleague's quote, until the chat was opened again (space chat replies).
          setMessages((msgs) =>
            msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, savedId: userMessageId } : m)),
          );
        }
        // Handles in it that tagged nobody (space chats): the writer's line under
        // their own question shows at once, not only after the chat is reopened.
        const unmatched = response.data.unmatched_handles;
        if (unmatched && unmatched.length > 0) {
          setMessages((msgs) =>
            msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, unmatchedHandles: unmatched } : m)),
          );
        }
        handlers.onAccepted?.();

        // Redacted response carries the canonical (redacted) form of the user turn
        // so the local store stays in sync without a refetch.
        const redactedText = response.data.user_message_content;
        // …and what redaction hid, for the "Sent as redacted" line under it
        // (backend, 22 October 2026). Stored on the row whether or not the text
        // changed: "nothing personal found" is an answer too.
        const redaction = response.data.redaction;
        if (isRedactedTurnN && isRedactionSummary(redaction)) {
          setMessages((msgs) => msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, redaction } : m)));
        }
        // The labels the server gave this question's files replace the app's,
        // so the row never shows a different number from the saved one.
        const labelled = response.data.user_message_attachments;
        if (isRedactedTurnN && labelled && labelled.length > 0 && shownAttachments.length > 0) {
          const confirmed = withServerLabels(shownAttachments, labelled);
          setMessages((msgs) =>
            msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, attachments: confirmed, attachment: confirmed[0] } : m)),
          );
          // A confidential chat keeps its turns on the device: they keep the server's labels too.
          if (isConfidentialTurnN && convId) {
            try {
              await replaceLastUserTurnFileNames(convId, labelled);
            } catch {
              // Non-fatal: the next load of the chat reads the row the server stored.
            }
          }
        }
        if (isRedactedTurnN && redactedText && redactedText !== message) {
          setMessages((msgs) =>
            msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, content: redactedText } : m)),
          );
          if (isConfidentialTurnN && convId) {
            try {
              await replaceLastUserTurnContent(convId, redactedText);
            } catch {
              // Non-fatal — worst case, next turn sends the raw text.
            }
          }
        }
        // Sent while the chat's agents work (chain view, option C): saved, and
        // answered later with their report. The row says what it waits for, and
        // no turn starts here (the server sends `ai_reply: false` with it).
        const held = heldMarkFromSend(response.data);
        if (held) {
          setMessages((msgs) => msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, held } : m)));
        }
        // No AI reply is coming (a Space where Lawexa answers only when tagged,
        // and this message does not tag it; or a held message): the message is
        // saved and the turn ends here, with no thinking and nothing to wait
        // for. A server before the switch sends no `ai_reply`, which reads as a
        // reply coming.
        if (!expectsAiReply(response.data)) {
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
          return null;
        }
        const executionId = response.data.execution_id;
        if (executionId === null) {
          // A reply promised with nothing to stream: the server's fault, said as a failed send.
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: 'Lawexa could not start its answer. Try again.' }));
          return null;
        }
        connectToStream(executionId);
      } else {
        removeMessage(optimisticMsg.id);
        if (voiceClip?.pending) dropVoice(voiceClip.pending);
        setState((prev) => ({
          ...prev,
          isStreaming: false,
          isCancelling: false,
          error: response.message || 'Failed to send message',
        }));
      }
      return null;
    } catch (err) {
      // Not sent: a voice held for it has nothing to join (the composer gives the words back).
      if (voiceClip?.pending) dropVoice(voiceClip.pending);
      // 409 PENDING_RESPONSE — a response is already generating. In a space chat
      // it may be another member's (backend B4 names them). The refusal goes back
      // to the host, which gives the message back to the composer and follows the
      // running turn. Not attached here: a stream is the one thing the host's
      // re-read of the conversation may not touch (`adoptConversationHistory`),
      // so attaching first would leave the running turn's question off screen
      // until the chat is opened again (Spaces F4 review S1).
      if (err instanceof AxiosError && err.response?.status === 409) {
        const responseData = err.response.data as { code?: string; data?: PendingResponseData } | undefined;
        if (responseData?.code === 'PENDING_RESPONSE') {
          removeMessage(optimisticMsg.id);
          const pendingData = responseData.data;
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
          return {
            kind: 'held',
            by: pendingData?.execution_user ?? null,
            executionId: pendingData?.execution_id ?? null,
            since: pendingData?.pending_since ?? null,
          };
        }
      }

      // 503 redaction service unavailable — fail closed, never send raw text.
      if (isRedactedTurnN && err instanceof AxiosError && err.response?.status === 503) {
        removeMessage(optimisticMsg.id);
        const retryAfter = err.response.headers?.['retry-after'];
        const retryMsg = retryAfter
          ? `Redaction service is temporarily unavailable. Try again in ${retryAfter}s.`
          : 'Redaction service is temporarily unavailable. Please try again shortly.';
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: retryMsg }));
        return null;
      }

      // 429 content duplicate.
      if (err instanceof AxiosError && err.response?.status === 429) {
        removeMessage(optimisticMsg.id);
        setState((prev) => ({
          ...prev,
          isStreaming: false,
          isCancelling: false,
          error: 'This message was already sent. Please wait a moment.',
        }));
        return null;
      }

      // Server-side block (messages exhausted, account flagged) — inline soft
      // banner, and the words go back to the box (`blocked`).
      const blocked = extractBlockedReason(err);
      if (blocked) {
        removeMessage(optimisticMsg.id);
        addErrorMessage(blocked.message, 'MESSAGES_EXHAUSTED', false, null, blocked);
        return { kind: 'blocked' };
      }

      // 403 — this reader may not send here (backend B4: a space's Viewer,
      // `CANNOT_SEND`, after a demotion this screen has not read yet). Not a
      // connection error: the host says why in the composer.
      if (err instanceof AxiosError && err.response?.status === 403) {
        removeMessage(optimisticMsg.id);
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return { kind: 'forbidden' };
      }

      // 422 UPLOAD_LIMIT_REACHED — more files than this plan takes on one
      // message (Backend eeceb2b2). A refusal, not an error: nothing was saved,
      // and the host gives the words and the files back with the server's words.
      const uploadLimit = extractUploadLimit(err);
      if (uploadLimit) {
        removeMessage(optimisticMsg.id);
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return { kind: 'upload-limit', message: uploadLimit.message, upgrade: uploadLimit.upgrade };
      }

      // 422 on `reply_to_message_id` — the message this turn replies to is no
      // longer there (deleted since it was staged; the techlead's contract).
      // A refusal, not an error: the host gives the words back without the quote.
      if (
        options.replyTo &&
        err instanceof AxiosError &&
        err.response?.status === 422 &&
        (err.response.data as { errors?: Record<string, unknown> } | undefined)?.errors?.reply_to_message_id !== undefined
      ) {
        removeMessage(optimisticMsg.id);
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return { kind: 'reply-gone' };
      }

      // 422 on a card's answers (Backend 54b85a68): the card is no longer open
      // (answered or skipped elsewhere, replaced by a newer one) or not this
      // chat's, or the answers do not fit it. A plain `{ message }`, not field
      // errors. Nothing was saved; the card says why, and the host reads the
      // chat again.
      if (questionAnswers?.cardMessageId != null && err instanceof AxiosError && err.response?.status === 422) {
        removeMessage(optimisticMsg.id);
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return { kind: 'card-refused', message: cardRefusalSentence(err.response.data) };
      }

      // No answer at all (a phone that lost its signal mid-send, the network
      // down), or the server failed (5xx). Either can come AFTER the server saved
      // the question (techlead, 15 October 2026), so the chat is read first:
      //  - saved (saved-turn.ts): it stays, as the saved question it is, and the
      //    error below says its answer failed; giving the words back would have
      //    the reader send it twice;
      //  - not saved, or the read fails too: a refusal, not an error — the host
      //    gives the words, cards, files and the quote back, so nothing typed is
      //    lost. It used to fall through: the question vanished with the text.
      // A new chat has nothing to read, and a confidential or redacted one's
      // words cannot be matched: those go straight back.
      if (err instanceof AxiosError && (!err.response || err.response.status >= 500)) {
        // No answer at all is the one failure the server never saw (it records
        // its own 5xx), so the app reports it.
        if (!err.response) {
          reportChatError({
            code: 'send_network',
            message: `The send got no answer from the server (${err.code ?? 'no code'}).`,
            conversationId: convId,
          });
        }
        let savedId: number | null = null;
        if (convId && !isConfidentialTurnN && !isRedactedTurnN) {
          try {
            const read = await chatApi.getConversation(convId, { lazyResults: true });
            savedId = savedTurnId(read.data?.messages ?? [], message, savedBefore);
          } catch {
            savedId = null;
          }
        }
        if (savedId === null) {
          removeMessage(optimisticMsg.id);
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
          return { kind: 'unsent' };
        }
        const keptId = savedId;
        rememberAuthoredIds([keptId]);
        setMessages((msgs) => msgs.map((m) => (m.id === optimisticMsg.id ? { ...m, savedId: keptId } : m)));
        setState((prev) => ({
          ...prev,
          isStreaming: false,
          isCancelling: false,
          error: 'Your question was sent, but its answer failed. Try again.',
        }));
        return null;
      }

      // Generic error.
      removeMessage(optimisticMsg.id);
      const errorMsg =
        err instanceof AxiosError
          ? (err.response?.data as { message?: string })?.message || 'Failed to send message'
          : 'Network error. Please try again.';
      setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false, error: errorMsg }));
      return null;
    }
  }

  // ─── Retry (fetch-before-retry with status check) ───────────────────────────

  async function retryLastMessage() {
    if (state.isStreaming || eventSource) return;
    const start = lastTurnStartIndex(state.messages);
    const turnStart = start === -1 ? undefined : state.messages[start];
    const convId = state.conversationId;
    if (!turnStart || !convId) return;

    setState((prev) => ({
      ...prev,
      // A retry clears the error rows it replaces; a stop is not an error, and stays.
      messages: prev.messages.filter((m) => {
        const message = m as ConversationMessage;
        return !isErrorMessage(message) || message.stopped === true;
      }),
      error: null,
      isStreaming: true,
      isCancelling: false,
      turnOrigin: 'own',
    }));

    try {
      const statusResponse = await chatApi.getStatus(convId);
      noteTransport(statusResponse.data, convId);
      const status = statusResponse.data;

      if (status.status === 'completed') {
        if (status.messages.length > 0) mergeMissedMessages(status.messages);
        else setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return;
      }
      if (status.status === 'pending' && status.execution_id) {
        connectToStream(status.execution_id);
        return;
      }
      if (status.status === 'pending' && !status.execution_id) {
        pollForCompletion(convId);
        return;
      }

      // expired / idle after Lawexa's return from background work: there is
      // no question of this turn to send again, and the one before it would
      // start the work again (and charge it). Follow the status only; what is
      // saved shows on the next read (review of 8d263fb2).
      if (isBackgroundReturn(turnStart)) {
        setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
        return;
      }

      // expired / idle — truly retry, preserving all file attachments.
      const originalMsg = turnStart as ChatMessage;
      const retryAttachments =
        originalMsg.attachments ?? (originalMsg.attachment ? [originalMsg.attachment] : []);
      const retryFileIds = retryAttachments.map((a) => a.file_id);

      const retryBody = {
        message: originalMsg.content,
        stream: true as const,
        conversation_id: convId,
        ...(retryFileIds.length > 0 && { file_ids: retryFileIds }),
        ...(streamMode && { stream_mode: streamMode }),
        // A retried reply still replies to the same message.
        ...(originalMsg.replyTo && { reply_to_message_id: originalMsg.replyTo.id }),
      };
      const response = await chatApi.start(applyJurisdiction(retryBody, jurisdiction));
      noteTransport(response.data, convId);
      if (response.success) {
        // As a send: no answer coming (a tag-only Space, untagged) ends the retry here.
        const retryExecution = response.data.execution_id;
        if (!expectsAiReply(response.data) || retryExecution === null) {
          setState((prev) => ({ ...prev, isStreaming: false, isCancelling: false }));
          return;
        }
        connectToStream(retryExecution);
      } else {
        setState((prev) => ({
          ...prev,
          error: response.message || 'Failed to retry',
          isStreaming: false,
          isCancelling: false,
        }));
      }
    } catch (err) {
      if (err instanceof AxiosError && err.response?.status === 409) {
        const responseData = err.response.data as { code?: string; data?: PendingResponseData } | undefined;
        if (responseData?.code === 'PENDING_RESPONSE' && responseData.data?.execution_id) {
          connectToStream(responseData.data.execution_id);
          return;
        }
      }
      const blocked = extractBlockedReason(err);
      if (blocked) {
        addErrorMessage(blocked.message, 'MESSAGES_EXHAUSTED', false, null, blocked);
        return;
      }
      setState((prev) => ({
        ...prev,
        error: 'Failed to retry. Please try again.',
        isStreaming: false,
        isCancelling: false,
      }));
    }
  }

  // ─── Recovery (page reload / direct navigation) ─────────────────────────────

  async function recoverPendingState(convId: string): Promise<RecoverResult> {
    // Already following a live turn: it is attached, and re-reading the status
    // would only mark the reader's own turn as one this screen merely followed.
    if (eventSource && executionId) return 'reconnected';
    // A turn this engine started, whose stream a disconnect cut before its end
    // (E2E, chat 33f09770: a remount in development, after the home handoff):
    // attach to it again, whatever the status says. Running, it streams on;
    // over, the server answers it from the database with its terminal and its
    // saved ids, which settles it. Without this a finished turn's ids never
    // came, and every later merge of the history was refused.
    if (interruptedExecution !== null) {
      connectToStream(interruptedExecution);
      return 'reconnected';
    }
    try {
      // The open-time check reads only the status and the execution id. For a
      // finished chat the full answer also carried every message (351 KB for
      // a 38-message chat, measured 3 October 2026), so it is asked without.
      const response = await chatApi.getStatus(convId, { withoutMessages: true });
      // The host learns whose turn this is before the engine attaches to it.
      handlers.onStatusRead?.(convId, response);
      noteTransport(response.data, convId);
      const status = response.data;
      // "Pending" for a turn this screen has already seen end is a read that
      // lags the end: the turn is over, and there is nothing to attach to.
      if (status.status === 'pending' && status.execution_id && settledExecutions.has(status.execution_id)) {
        return 'completed';
      }
      if (status.status === 'pending') {
        setState((prev) => ({ ...prev, isStreaming: true, isCancelling: false, error: null, turnOrigin: 'followed' }));
        followBatches();
        if (status.execution_id) connectToStream(status.execution_id);
        else pollForCompletion(convId);
        return 'reconnected';
      }
      return status.status === 'idle'
        ? 'idle'
        : (status.status as 'completed' | 'failed' | 'expired');
    } catch {
      return 'load_history';
    }
  }

  // ─── Lines beside the turns (the draft "edited" line) ───────────────────────
  //
  // Stay, 30 October 2026, 02:16Z, thread 1e44eb39; design 9b43f942. A draft
  // save answers with its line (or the id of a line it took away), and the
  // line shows at once for the reader who saved. Neither touches a stream, so
  // both apply while one is live, unlike a history merge.

  function upsertEvent(row: ApiMessage): boolean {
    if (disposed || messagesConversationId === null) return false;
    if (row.conversation_id && row.conversation_id !== messagesConversationId) return false;
    const line = eventFromApi(row);
    if (!line) return false;
    const next = placeEvent(state.messages, line);
    if (next === state.messages) return false;
    unconfirmedEventIds.add(line.id);
    setState((prev) => ({ ...prev, messages: [...placeEvent(prev.messages, line)] }));
    return true;
  }

  function removeEvent(serverId: number): boolean {
    if (disposed) return false;
    unconfirmedEventIds.delete(`${SERVER_ROW_PREFIX}${serverId}`);
    if (withoutEvent(state.messages, serverId) === state.messages) return false;
    setState((prev) => ({ ...prev, messages: [...withoutEvent(prev.messages, serverId)] }));
    return true;
  }

  function setSkillDraftStatus(draft: string, status: SkillDraftStatus): boolean {
    if (disposed) return false;
    if (withSkillDraftStatus(state.messages, draft, status) === state.messages) return false;
    setState((prev) => ({ ...prev, messages: [...withSkillDraftStatus(prev.messages, draft, status)] }));
    return true;
  }

  function setTemplateDraftStatus(draft: string, status: TemplateDraftStatus, template: string | null = null): boolean {
    if (disposed) return false;
    if (withTemplateDraftStatus(state.messages, draft, status, template) === state.messages) return false;
    setState((prev) => ({ ...prev, messages: [...withTemplateDraftStatus(prev.messages, draft, status, template)] }));
    return true;
  }

  function setTemplateSaved(fileId: number, template: string): boolean {
    if (disposed) return false;
    if (withTemplateSaved(state.messages, fileId, template) === state.messages) return false;
    setState((prev) => ({ ...prev, messages: [...withTemplateSaved(prev.messages, fileId, template)] }));
    return true;
  }

  /**
   * The turn answering these held messages started (chain view,
   * `held_messages.answered`): their rows lose the "Waiting for …" mark at
   * once, before the transcript is read again.
   */
  function releaseHeld(savedIds: readonly number[]): boolean {
    if (disposed || withHeldReleased(state.messages, savedIds) === state.messages) return false;
    setState((prev) => ({ ...prev, messages: [...withHeldReleased(prev.messages, savedIds)] }));
    return true;
  }

  function followUntilAnswered(convId: string): boolean {
    if (disposed || eventSource || pollInterval || state.isStreaming) return false;
    const last = lastTurnRow(state.messages);
    if (!last || last.role !== 'user') return false;
    pollForCompletion(convId);
    return true;
  }

  // ─── Construction seed (the cache-warm first paint) ─────────────────────────
  //
  // When the host already holds this conversation's history — the query cache is
  // warm from an earlier visit this session — it passes it in here and the engine
  // opens ALREADY POPULATED. This is the difference between "paints instantly" and
  // "paints empty, then fills in an effect one frame later": the very first
  // `getSnapshot()` React ever reads carries the transcript.
  //
  // Assigned DIRECTLY rather than through `setState`, deliberately: construction
  // runs inside the host's `useState` initializer (render phase), and `setState`
  // routes through the injected `commit` — React's `startTransition` — which must
  // not be called during render. There is nothing to notify anyway; the first
  // listener subscribes after this returns.
  //
  // SSR/HYDRATION. `getServerSnapshot()` stays the frozen empty snapshot. That is
  // consistent because a server render has no browser query cache to seed from, so
  // `initialHistory` is only ever populated on the client — and on the one render
  // that both happens (a hard load), the client's cache is cold too.
  if (!config.initialHistory && config.initialHandoff) {
    const handoff = config.initialHandoff;
    const row: ChatMessage = {
      ...userRow(handoff.message, handoff.attachments, undefined, handoff.redaction),
      ...(typeof handoff.userMessageId === 'number' && { savedId: handoff.userMessageId }),
    };
    const voiceClip = handoff.voiceKey ? heldVoiceClip(handoff.voiceKey) : null;
    const seeded: ChatMessage = voiceClip ? { ...row, voiceClip } : row;
    conversationId = handoff.conversationId;
    messagesConversationId = handoff.conversationId;
    handedAtBirth = { id: seeded.id, content: seeded.content };
    // Assigned directly, as the warm-cache seed is (render phase; see below).
    state = { ...INITIAL_SNAPSHOT, conversationId: handoff.conversationId, messages: [seeded] };
  }

  if (config.initialHistory) {
    const seed = config.initialHistory;
    conversationId = seed.id;
    messagesConversationId = seed.id;
    appliedHistory = seed;
    dedupKeys = dedupFromHistory(seed.messages);
    // The seed IS a server snapshot, so a revisit that paints straight from cache
    // can merge whatever arrived while the user was away — the common two-tab path.
    state = {
      ...INITIAL_SNAPSHOT,
      conversationId: seed.id,
      messages: transformApiMessages(seed.messages, { events: true }),
      conversationTitle: seed.title || null,
    };
  }

  // ─── Public engine handle ───────────────────────────────────────────────────

  function dispose() {
    if (disposed) return;
    disposed = true;
    disconnect();
    textSmoother.dispose();
    reasoningSmoother.dispose();
    structuralListeners.clear();
    textListeners.clear();
    reasoningListeners.clear();
  }

  return {
    subscribe(listener) {
      structuralListeners.add(listener);
      return () => structuralListeners.delete(listener);
    },
    getSnapshot: () => state,
    getServerSnapshot: () => INITIAL_SNAPSHOT,
    streamingText,
    reasoning,
    send,
    connectToStream,
    adoptConversationHistory,
    loadConversationHistoryFromIDB,
    fetchConversationTitle,
    setConversationId,
    addUserMessage,
    disconnect,
    cancelStream,
    clearChat,
    setError,
    retryLastMessage,
    recoverPendingState,
    followUntilAnswered,
    upsertEvent,
    removeEvent,
    setSkillDraftStatus,
    setTemplateDraftStatus,
    setTemplateSaved,
    releaseHeld,
    updateHandlers(next) {
      handlers = next;
    },
    setSmoothing(next) {
      // Both smoothers no-op when nothing actually resolved differently, so the
      // adapter may call this on every render without churning the live cursors.
      textSmoother.setConfig(next);
      reasoningSmoother.setConfig(reasoningSmoothingConfig(next));
    },
    dispose,
  };
}
