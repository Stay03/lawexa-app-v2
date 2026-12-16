/**
 * v2 chat-engine — public types.
 *
 * This is the typed contract shared by the framework-light core ({@link engine.ts})
 * and its React adapter ({@link use-conversation-stream.ts}). It is the surface
 * waves 2 (composer wiring) and 3 (conversation screen + virtualized list) build
 * against — so every consumer-facing shape lives here, documented.
 *
 * The engine is a faithful port of v1's `lib/hooks/useChatStream.ts` (the audit's
 * SSE-resilience "crown jewel") lifted out of the 1470-line god component into a
 * clean layered core. Wire protocol is preserved EXACTLY: same endpoints, same SSE
 * event names, same seq/dedup semantics (the backend does not change). The event
 * and message shapes are re-used from `@/types/chat` unchanged; this module only
 * adds the v2-layer types (config, snapshots, the streaming-render subscription
 * contract, and the NEW per-message reasoning trace).
 */

import type {
  ApiMessage,
  ConversationMessage,
  MessageAttachment,
  MessageReplyTo,
  SendMessageOptions,
  IterationEvent,
  ToolCallingEvent,
  ToolCompleteEvent,
  CompletedEvent,
  ConversationData,
  ConversationStatusResponse,
  ConversationTurnUser,
  RedactionSummary,
} from '@/types/chat';
import type { StreamSmoothingConfig } from './stream-smoother';
import type { SkillDraftStatus } from '@/types/skill-draft';
import type { TemplateDraftStatus } from '@/types/template-draft';

export type { StreamSmoothingConfig, StreamStyle } from './stream-smoother';

// ─── Reasoning trace (§C thinking upgrade) ─────────────────────────────────
// v1 RECEIVES `thinking` SSE events and DISCARDS their payload (useChatStream
// ~918-921 only resets the stale-detection counters). The v2 engine accumulates
// the model's reasoning tokens per assistant message so the conversation screen
// can render a collapsible "reasoning" trace that auto-collapses to "Thought for
// Ns" on finish (foundation-standards §5). These optional fields ride on every
// message (only assistant text messages ever carry them).
export interface ReasoningTrace {
  /** Accumulated reasoning/thinking text, finalized when the message completes. */
  reasoning?: string;
  /** Wall-clock ms the model spent reasoning — powers the "Thought for Ns" label. */
  reasoningMs?: number;
}

/**
 * The engine's render model for a single row. It is v1's {@link ConversationMessage}
 * union widened with the optional {@link ReasoningTrace} and {@link SavedIdentity}.
 * Because those fields are optional, plain `ConversationMessage[]` values (e.g. from
 * `transformApiMessages`) remain assignable to `EngineMessage[]`.
 */
export type EngineMessage = ConversationMessage & ReasoningTrace & SavedIdentity;

/** Every engine row but a line beside the turns (role `event`, the draft "edited" line). */
export type EngineTurnRow = Exclude<EngineMessage, { role: 'event' }>;

/**
 * The server's `Message.id` for a row this engine drew itself, set once the
 * turn's `completed` event names it (answer-id.ts). A row built from history
 * carries its id in its row id (`msg_{id}`) instead. Today only the answer row
 * gets it; the document block's Word export needs it.
 */
export interface SavedIdentity {
  savedId?: number;
}

// ─── Structural snapshot (the useSyncExternalStore surface) ─────────────────
/**
 * Immutable snapshot of the engine's STRUCTURAL state — the message list plus the
 * status flags the UI banners consume. A new object is produced ONLY on a
 * structural change (a message is added / removed / finalized, a status flag
 * flips, history loads, an error surfaces). It is deliberately NOT produced on
 * per-token text deltas: those flow through the per-message streaming-text store
 * ({@link StreamingSource}) so a single streaming row re-renders without the list
 * (foundation-standards §5). `getSnapshot()` returns the same reference until the
 * next structural change, satisfying `useSyncExternalStore`'s identity contract.
 */
export interface ChatEngineSnapshot {
  messages: readonly EngineMessage[];
  isStreaming: boolean;
  /**
   * Optimistic flag between clicking Stop (cancel POST fired) and the
   * authoritative terminal SSE event (`cancelled`/`completed`/`error`/`timeout`).
   */
  isCancelling: boolean;
  /**
   * True only while the engine is loading the DEVICE-OWNED confidential transcript
   * out of IndexedDB. SERVER history is fetched by the host through the query layer
   * (see {@link ChatEngine.adoptConversationHistory}), so its pending state lives
   * there — the screen ORs the two. It is never true once the engine holds
   * messages, which is what keeps a skeleton off cached content.
   */
  isLoadingHistory: boolean;
  conversationId: string | null;
  conversationTitle: string | null;
  error: string | null;
  /**
   * Who started the turn now streaming, as far as this engine knows (Spaces
   * F4). `own`: this engine started it (`send`, a retry, or the create
   * handoff's `connectToStream` with its message). `followed`: it attached to
   * a turn already running (`recoverPendingState`, or a host's
   * `connectToStream` with no message): whose it is is the status's to say.
   * `null` while nothing streams.
   */
  turnOrigin: TurnOrigin;
  /**
   * A turn this engine SENT whose stream has not opened yet: `POST /chat` is
   * on the wire. In a redacted chat that is the redaction itself (the server
   * redacts the message before it answers the POST), so the activity row can
   * say so (Stay, 22 October 2026). False once the stream opens, and never
   * true while nothing streams (the engine enforces it in `setState`).
   */
  sending: boolean;
}

/** See {@link ChatEngineSnapshot.turnOrigin}. */
export type TurnOrigin = 'own' | 'followed' | null;

// ─── Per-message live text/reasoning subscription (streaming-render policy) ──
/**
 * A per-message live-value subscription surface, isolated by message id. This is
 * the mechanism that keeps token arrival from storming the transcript: a row
 * subscribes to its OWN id and re-renders on the ~60ms flush cadence, while every
 * other row and the list container stay untouched.
 *
 * Two instances are exposed by the engine — one for streaming answer text
 * ({@link ChatEngine.streamingText}) and one for the live reasoning trace
 * ({@link ChatEngine.reasoning}). Both are consumed via `useSyncExternalStore`
 * (see `useStreamingText` / `useStreamingReasoning` in the adapter).
 *
 * NOTE (React RFC 0214 / react.dev): external-store updates are always applied
 * synchronously and CANNOT be deferred by `startTransition`. The non-blocking
 * guarantee therefore comes from the coalescing flush cadence + per-row isolation,
 * not from a transition wrapper. See the flush policy in {@link engine.ts}.
 */
export interface StreamingSource {
  /** Subscribe to changes of a single message's live value. Returns unsubscribe. */
  subscribe(messageId: string, listener: () => void): () => void;
  /** Current live value for a message id ('' when none). Stable between flushes. */
  get(messageId: string): string;
}

// ─── Recovery result (page reload / direct navigation) ─────────────────────
/**
 * Outcome of {@link ChatEngine.recoverPendingState}. `reconnected` means the
 * engine re-attached to a live execution (SSE or poll); every other value tells
 * the caller to load history normally (mirrors v1's return union exactly).
 */
export type RecoverResult =
  | 'reconnected'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'idle'
  | 'load_history';

// ─── Send refusal (Spaces F4, backend B4) ──────────────────────────────────
/**
 * Why {@link ChatEngine.send} did not send. `held`: another turn is running
 * in the chat (409 PENDING_RESPONSE); `by` is its sender, `executionId` its
 * execution and `since` when it started, when the server names them. The engine does NOT follow that turn
 * itself: the host reads the conversation first, so the running turn's
 * question is on screen before its answer streams in, and then attaches
 * (`connectToStream`, or `recoverPendingState` when there is no execution
 * yet). `forbidden`: this reader may not send here (403, a space's Viewer).
 * Either way the message did not go, so the host gives it back to the composer.
 */
export type SendRefusal =
  | { kind: 'held'; by: ConversationTurnUser | null; executionId: string | null; since: string | null }
  | { kind: 'forbidden' }
  /** A reply whose original is gone (deleted, or not this chat's): the server's
   *  one 422 on `reply_to_message_id`. The words go back; the quote does not. */
  | { kind: 'reply-gone' }
  /** The send never reached the server (no answer at all: the signal dropped,
   *  the network is down). The words and the quote go back to the box. */
  | { kind: 'unsent' }
  /** The server would not take this many files on one message for this plan
   *  (422 `UPLOAD_LIMIT_REACHED`, `files_per_message`; Backend eeceb2b2). The
   *  words and the files go back to the box with the server's own sentence;
   *  `upgrade` says a bigger plan allows more. */
  | { kind: 'upload-limit'; message: string; upgrade: boolean }
  /** Answers to a question card the server refused (422, Backend 54b85a68):
   *  the card is no longer open (answered or skipped elsewhere, replaced by a
   *  newer card), or the answers do not fit it. `message` is the server's
   *  sentence. Nothing was saved; the chat is read again. */
  | { kind: 'card-refused'; message: string }
  /** The server would not take a message from this account now: no messages
   *  left, or a flagged account. The row under the chat already says why and
   *  offers the plans, so the composer adds no line of its own; the words go
   *  back to the box, so buying messages does not mean typing the question
   *  again (Tester, 20 October 2026, finding 20). */
  | { kind: 'blocked' };

// ─── Engine handlers (hot-swappable callbacks + mode resolvers) ─────────────
/**
 * The parts of the config that change with every host render — lifecycle
 * callbacks and the confidential/redacted resolvers. Kept separate from the
 * construction-only config so the React adapter can push the latest set into a
 * long-lived engine via {@link ChatEngine.updateHandlers} (rather than rebuilding
 * the engine or smuggling a ref through render).
 */
export interface ChatEngineHandlers {
  /**
   * Resolves whether a conversation is confidential. Confidential conversations
   * 404 from the server by design and are transcript-backed in IndexedDB. The
   * engine reads this at event time (text_done / completed) and on the IDB history
   * path. Wave-2 wires this to the ported confidential-mode store; defaults to
   * `false` (non-confidential) so the engine is usable before that store exists.
   */
  isConfidential?: (conversationId: string | null | undefined) => boolean;

  /**
   * Resolves whether a conversation is redacted. When true, the engine swaps the
   * optimistic user turn for the server's canonical redacted form on send, and
   * fails closed on a 503 from the redaction service. Wave-2 wires this to the
   * ported redacted-mode store; defaults to `false`.
   */
  isRedacted?: (conversationId: string | null | undefined) => boolean;

  // ── Lifecycle callbacks (v1 UseChatStreamOptions parity) ──
  onConnected?: () => void;
  /** The server took this engine's send (`send()` started a turn, 2xx): the
   *  question is saved, so the chat has a new message. Not called for a refused
   *  or failed send, nor for a turn this engine only attaches to. */
  onAccepted?: () => void;
  onIteration?: (event: IterationEvent) => void;
  onToolCalling?: (event: ToolCallingEvent) => void;
  onToolComplete?: (event: ToolCompleteEvent) => void;
  onCompleted?: (event: CompletedEvent) => void;
  /** The stream's turn was stopped (its terminal `cancelled` event): by this
   *  reader, or, for a turn followed in a space chat, by its sender. */
  onCancelled?: () => void;
  onError?: (error: string) => void;
  onHistoryLoaded?: (data: ConversationData) => void;
  /**
   * The status `recoverPendingState` read, handed over BEFORE the engine acts
   * on it (attaches, polls, or neither). A host that shows whose turn is
   * running (Spaces F4) keeps it, so the screen knows the turn's sender and
   * whether this reader may stop it from the moment it attaches, with no
   * second read that could land seconds later on a slow server.
   */
  onStatusRead?: (conversationId: string, response: ConversationStatusResponse) => void;
  /**
   * Fired with inter-phase narration text (and an optional sub-agent slug). The v1
   * "Option A" narration-vs-final heuristic decides what is transient narration
   * vs. the orchestrator's real answer; only narration reaches this callback.
   */
  onNarration?: (text: string, agentSlug?: string) => void;
}

// ─── Engine configuration ───────────────────────────────────────────────────
/**
 * Construction config for {@link createChatEngine}. Everything the framework-light
 * core needs from its host is injected here, so the core imports no React and no
 * global stores — it can be driven and unit-tested in isolation. Extends
 * {@link ChatEngineHandlers} with the construction-only pieces.
 */
export interface ChatEngineConfig extends ChatEngineHandlers {
  /**
   * Reads the current bearer token at action time (connect / cancel). A getter,
   * not a value, so the engine always uses the freshest token without the adapter
   * having to re-subscribe. The adapter wires this to the authStore token bridge.
   */
  getToken: () => string | null;

  /**
   * Conversation history the HOST already had at construction time — the warm
   * query-cache entry for a conversation the user viewed earlier this session.
   * When present the engine opens already populated, so the transcript is in the
   * FIRST snapshot React reads and the screen paints it with no skeleton and no
   * empty frame.
   *
   * READ EXACTLY ONCE, at construction (the React adapter builds the engine in a
   * `useState` initializer, so this is the one render where it can matter).
   * Everything that arrives later — a cold fetch resolving, a background
   * revalidation — goes through {@link ChatEngine.adoptConversationHistory}, which
   * is guarded. Pass `null` when nothing is cached.
   */
  initialHistory?: ConversationData | null;

  /**
   * A first message handed over from the homepage (conv_init), read once when
   * the engine is built: its snapshot is born holding that question, so the
   * chat's first frame shows it. `connectToStream` with the same message then
   * attaches to the answer without drawing it a second time. Ignored when
   * `initialHistory` is given.
   */
  initialHandoff?: {
    conversationId: string;
    message: string;
    attachments?: MessageAttachment[];
    redaction?: RedactionSummary;
    userMessageId?: number | null;
    voiceKey?: string;
  } | null;

  /**
   * Token-flush cadence in ms (foundation-standards §5 prescribes 50–80ms).
   * Defaults to 60. With smoothing ON this governs the DISABLED-mode publish cadence
   * (arrival mirroring); with smoothing OFF it is the publish cadence outright.
   */
  flushIntervalMs?: number;

  /**
   * Streamed-answer smoothing (on by default). A presentation-only layer between
   * token arrival and display: the row reveals already-arrived characters at an even,
   * backlog-proportional cadence instead of mirroring the provider's bursty stream —
   * so a lump paints smoothly and a stall no longer freezes mid-word, while the
   * engine's accumulated state stays byte- and timing-authoritative (watchdog /
   * heartbeat / IDB / history all still feed from ARRIVED text).
   *
   * This is the CONSTRUCTION seed only. The release STYLE is a user preference
   * (`v2/stream-style.ts`), so it must be changeable on a live engine — see
   * {@link ChatEngine.setSmoothing}, which the React adapter drives from its
   * every-render handler effect. See {@link StreamSmoothingConfig}.
   */
  smoothing?: StreamSmoothingConfig;

  /**
   * Wraps every flush/structural commit. The adapter passes React's
   * `startTransition`; the default is a synchronous passthrough (keeping the core
   * framework-free). Present to honor foundation-standards §5's "wrapped in
   * startTransition" directive and to stay forward-compatible — though per the
   * note on {@link StreamingSource}, transitions are currently inert for the
   * external-store notifications the flush performs.
   */
  commit?: (fn: () => void) => void;
}

// ─── The engine handle ──────────────────────────────────────────────────────
/**
 * The framework-light core returned by {@link createChatEngine}. The React adapter
 * ({@link useConversationStream}) reflects it into a component; wave-3 rows read
 * live text/reasoning through {@link streamingText}/{@link reasoning}. Every action
 * mirrors a v1 `useChatStream` method 1:1 for a drop-in parity surface, with ONE
 * deliberate divergence: v1's `loadConversationHistory` (which fetched the
 * transcript itself, on every mount) is replaced by
 * {@link ChatEngine.adoptConversationHistory}, because the fetch now belongs to the
 * host's query layer so a re-opened conversation is served from cache. The BEHAVIOUR
 * of a history load is unchanged; only who performs the request moved.
 */
export interface ChatEngine {
  // ── Structural store (useSyncExternalStore) ──
  /** Subscribe to structural changes; returns unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Current structural snapshot (stable ref until the next structural change). */
  getSnapshot(): ChatEngineSnapshot;
  /** SSR/initial snapshot — a frozen, stable empty state. */
  getServerSnapshot(): ChatEngineSnapshot;

  // ── Per-message live streaming surfaces (streaming-render policy) ──
  /** Live answer text for streaming assistant / sub-agent rows, by message id. */
  readonly streamingText: StreamingSource;
  /** Live reasoning trace for streaming rows, by message id (§C thinking upgrade). */
  readonly reasoning: StreamingSource;

  // ── Actions (v1 useChatStream parity) ──
  /** Send a turn. Resolves to the refusal when the server would not take the
   *  message ({@link SendRefusal}), else `null`. */
  send(message: string, options?: SendMessageOptions): Promise<SendRefusal | null>;
  connectToStream(
    executionId: string,
    initialMessage?: string,
    initialAttachments?: MessageAttachment[] | MessageAttachment,
    /** What redaction hid in the handoff's message (a new redacted chat). */
    initialRedaction?: RedactionSummary,
    /** The handoff message's saved id, from the start response: the row is drawn as saved. */
    initialMessageId?: number | null,
    /** The key of the handoff message's voice, still going up (voice-after-send): the row shows its voice line. */
    initialVoiceKey?: string,
  ): void;
  /**
   * Adopt SERVER history the host fetched — from its cache or over the network.
   * The engine deliberately does NOT fetch this itself: the host routes it through
   * the query layer so a re-opened conversation is served from cache instead of
   * re-downloaded, and so the transcript's cache policy (freshness, retention,
   * viewer partitioning) lives in ONE place rather than inside the state machine.
   *
   * Guarded, and returns whether the transcript was actually replaced: a response
   * for another conversation is ignored, a LIVE stream is never disturbed (not even
   * its dedup set), and once the engine holds messages a revalidation refreshes
   * only the dedup set. See the implementation's docblock for what each guard
   * protects.
   */
  adoptConversationHistory(data: ConversationData): boolean;
  loadConversationHistoryFromIDB(conversationId: string): Promise<boolean>;
  fetchConversationTitle(convId: string): Promise<void>;
  setConversationId(id: string): void;
  addUserMessage(
    content: string,
    attachments?: MessageAttachment[] | MessageAttachment,
    replyTo?: MessageReplyTo,
  ): EngineMessage;
  disconnect(): void;
  cancelStream(): void;
  clearChat(): void;
  setError(error: string | null): void;
  retryLastMessage(): Promise<void>;
  recoverPendingState(conversationId: string): Promise<RecoverResult>;
  /**
   * The transcript ends on a question with no answer and nothing is streaming
   * (a status read failed, or said the turn was over while this copy of the
   * conversation predates its answer): poll the status until the turn is done,
   * then load the server's copy, so the answer shows without a reload. Returns
   * whether it started following. Idle otherwise.
   */
  followUntilAnswered(conversationId: string): boolean;
  /**
   * Draw or refresh a line beside the turns from a server row (the draft
   * "edited" line a draft save answers with; Stay, 30 October 2026, 02:16Z,
   * thread 1e44eb39): placed in its time, replacing the line with the same id.
   * Applies while a stream is live, never touching it. A row of another kind,
   * or of another chat, is ignored. Returns whether the rows changed.
   */
  upsertEvent(row: ApiMessage): boolean;
  /** Take away the line of this server id (its draft went back to Lawexa's version). */
  removeEvent(serverId: number): boolean;
  /**
   * A skill draft the reader saved or set aside on this screen (the skills
   * tool): its card takes the server's status at once, on every row showing
   * that draft. Applies while a stream is live. Returns whether rows changed.
   */
  setSkillDraftStatus(draft: string, status: SkillDraftStatus): boolean;
  /**
   * A template draft the reader kept, sent or set aside on this screen (the
   * draft_template tool): its card takes the server's status, and the template
   * it became, at once on every row showing that draft. Returns whether rows changed.
   */
  setTemplateDraftStatus(draft: string, status: TemplateDraftStatus, template?: string | null): boolean;
  /**
   * The reader saved an uploaded sample as a template on this screen (thread
   * b2cb6b2a): every row offering that file shows it saved, as the template
   * it became. Returns whether rows changed.
   */
  setTemplateSaved(fileId: number, template: string): boolean;

  /**
   * The turn answering these held messages (saved ids) started (chain view):
   * their rows lose the "Waiting for …" mark at once. Returns whether rows changed.
   */
  releaseHeld(savedIds: readonly number[]): boolean;

  /**
   * Replace the live callbacks + mode resolvers on a long-lived engine. The React
   * adapter calls this from an effect each render so a single engine instance
   * always invokes the freshest handlers without being rebuilt.
   */
  updateHandlers(handlers: ChatEngineHandlers): void;

  /**
   * Re-resolve the smoothing tunables on a LIVE engine. `smoothing` used to be
   * construction-only (`createStreamSmoother` resolved it once, and the adapter
   * builds the engine inside a `useState` initializer that runs exactly once), so a
   * changed streaming style silently did nothing until a full remount. The adapter
   * now pushes the latest config through here from the same every-render effect that
   * refreshes the handlers.
   *
   * Cursor state is preserved — the reveal continues from where it is, so the
   * published value stays a prefix across the switch. The REASONING smoother is
   * deliberately pinned to `flow` whatever this says (line-stepping the small
   * collapsible reasoning box reads as a freeze, not as a rhythm).
   */
  setSmoothing(smoothing: StreamSmoothingConfig | undefined): void;

  /** Full teardown for React unmount — disconnects and stops every timer. */
  dispose(): void;
}
