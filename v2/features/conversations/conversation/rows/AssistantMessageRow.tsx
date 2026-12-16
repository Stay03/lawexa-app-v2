'use client';

import { memo, useState } from 'react';
import { AlertCircle, Check, Copy, CornerUpLeft, RotateCcw, Square } from 'lucide-react';
import { Radar } from '@/v2/shell/icons/radar-icon';
import { cn } from '@/lib/utils';
import {
  useStreamingText,
  useStreamingReasoning,
  type EngineTurnRow,
  type StreamingSource,
} from '@/v2/runtime/chat-engine';
import type { ChatMessage, MessageReplyTo } from '@/types/chat';
import { AnswerScope, useNoteAnswerMoment } from '@/v2/features/chat-rating/answer-scope';
import { ChatContent } from '../markdown/ChatContent';
import { MessageDocumentScope } from '../markdown/document-export';
import { savedMessageId } from '../markdown/export-target';
import { trimUnclosedLinkTail } from '../markdown/partial-tail';
import { AskedQuestions } from '../question-card/CardMarks';
import { ReasoningTrace } from '../reasoning/ReasoningTrace';
import { SkillDraftCardView } from '../skill-draft/SkillDraftCard';
import { TemplateDraftCardView } from '../template-draft/TemplateDraftCard';
import { TemplateSaveCardView } from '../template-save/TemplateSaveCard';
import { PrivateItemAsk, UsedItemsLine } from '@/v2/features/private-items/PrivateItemAsk';
import { MachineInUseCard, MachineWaitEndedNote } from '@/v2/features/userbox/MachineChatNotes';
import { replyTargetOf, type ReplyableRow } from '../reply-target';
import { SwipeToReply } from './SwipeToReply';
import { TurnFooter } from './turn-footer';

/**
 * AssistantMessageRow — the streaming answer row, and the proof of the "list never
 * re-renders on tokens" property.
 *
 * The structural message object is referentially STABLE while tokens arrive (the
 * engine appends deltas to a separate per-message store, never to the messages
 * array), and this component is `React.memo`'d, so token growth NEVER re-renders
 * the list or any sibling row. The live text/reasoning reach ONLY this row through
 * `useStreamingText` / `useStreamingReasoning` (isolated `useSyncExternalStore`
 * subscriptions keyed by message id) — so exactly one row repaints per ~60ms flush.
 *
 * When finalized, the row reads `message.content` / `message.reasoning` (the engine
 * writes them onto the structural message and clears the live stores), so there is
 * no dependence on stale streaming state.
 *
 * In a space chat where the reader may send, a saved answer can be replied to:
 * Reply in its action bar (shown on every device, as Copy is), or a swipe to the
 * right on a touch screen. No long press here: an answer's text stays selectable.
 */
export const AssistantMessageRow = memo(function AssistantMessageRow({
  message,
  streamingText,
  reasoning,
  isInteracted,
  isLast,
  canRegenerate,
  onRegenerate,
  onReply = null,
}: {
  message: EngineTurnRow;
  streamingText: StreamingSource;
  reasoning: StreamingSource;
  isInteracted: boolean;
  isLast: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  /** Make this answer the reply target; null where the reader cannot reply. */
  onReply?: ((target: MessageReplyTo) => void) | null;
}) {
  const isStreaming = message.isStreaming ?? false;

  // Live subscriptions — only this row re-renders on flush (see docblock).
  const live = useStreamingText(streamingText, message.id);
  const liveReasoning = useStreamingReasoning(reasoning, message.id);

  // TERMINAL DRAIN. The smoother may still be revealing the tail of a FINISHED
  // answer (see `finish` in stream-smoother.ts): the engine writes the full text
  // and flips `isStreaming` in one commit, so without this the undrained ~350ms
  // of already-arrived text would land in a single frame — the end-of-answer pop.
  // While draining, `live` is a strict PREFIX of the authoritative
  // `message.content`, and reading it is what turns that snap into a smooth
  // landing. The predicate IS the safety net: the moment this layer stops offering
  // a prefix — cursor dropped or cleared, smoothing disabled, or a different
  // server-canonical text — the FULL `message.content` renders immediately. The
  // worst failure mode is the old pop; text can never be stranded.
  const draining =
    !isStreaming &&
    live.length > 0 &&
    live.length < message.content.length &&
    message.content.startsWith(live);
  const text = isStreaming || draining ? live : message.content;
  const reasoningText = isStreaming ? liveReasoning : message.reasoning ?? '';
  const partial = (message as ChatMessage).partial;
  const radarReport = (message as ChatMessage).kind === 'radar_report';
  // A question card, once its turn is over: its text is the questions in plain
  // words (for v1 and a copy), and the row asks them itself, where Lawexa
  // asked (question cards, design B, 13 November 2026). What Lawexa wrote with
  // the card (`intro`, thread 1f3c0a05) comes first as a normal answer, so the
  // text streamed before the card stays when the row turns into the card.
  const questionCard = isStreaming ? undefined : (message as ChatMessage).questionCard;
  const skillDraft = isStreaming || draining ? undefined : (message as ChatMessage).skillDraft;
  const templateDraft = isStreaming || draining ? undefined : (message as ChatMessage).templateDraft;
  // Samples the reader uploaded that the answer used (thread b2cb6b2a option B),
  // once the turn is over; never beside a template draft, which already offers to keep one.
  const templateSaves = isStreaming || draining || templateDraft ? undefined : (message as ChatMessage).templateSaves;
  // Own templates and skills in a Space (thread 9ae498ae), once the turn is over.
  const turnId = isStreaming || draining ? undefined : (message as ChatMessage).turnId;
  const usedItems = isStreaming || draining ? undefined : (message as ChatMessage).usedPrivateItems;
  const machineInUse = isStreaming || draining ? undefined : (message as ChatMessage).machineInUse;
  const machineWaitEnded = !isStreaming && !draining && (message as ChatMessage).machineWaitEnded === true;
  if (questionCard) {
    return (
      <div className="w-full">
        <ReasoningTrace text={reasoningText} isStreaming={false} reasoningMs={message.reasoningMs} />
        {questionCard.intro && (
          <div className="mb-3">
            <ChatContent
              content={questionCard.intro}
              messageId={message.id}
              isStreaming={false}
              isDraining={false}
              isInteracted={isInteracted}
            />
          </div>
        )}
        <AskedQuestions rowId={message.id} card={questionCard} />
      </div>
    );
  }
  // A stopped answer can end inside a link; draw it without that unclosed tail
  // (the saved text, and what Copy copies, stay as they are).
  const shownText = partial && !isStreaming && !draining ? trimUnclosedLinkTail(text) : text;
  // Actions wait for the landing: mid-drain `text` is a prefix, so Copy would copy a
  // truncated answer and the buttons would be pushed down as the tail arrives.
  const showActions = !isStreaming && !draining && message.content.trim().length > 0;
  // Only a saved, finished answer can be replied to (replyTargetOf).
  const target = onReply && showActions ? replyTargetOf(message as ReplyableRow) : null;
  const reply = target && onReply ? () => onReply(target) : null;
  // The answer's saved id, for the chat rating's moments (a copy, a cited
  // case opened from it, Ask again) and the document export alike.
  const savedId = message.savedId ?? savedMessageId(message.id);

  return (
    <SwipeToReply onReply={reply}>
      <AnswerScope messageId={savedId}>
        <div className="w-full">
          <ReasoningTrace text={reasoningText} isStreaming={isStreaming} reasoningMs={message.reasoningMs} />

          {/* A report the Radar scan wrote, not a reply to a question: a quiet grey
              label says so (no colour; gold is for actions). */}
          {radarReport && (
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Radar aria-hidden className="h-3.5 w-3.5" />
              <span>Radar report</span>
            </div>
          )}

          {/* Rendered while STREAMING even with no text yet: in the `line` release style
              the first unit is deliberately held until it is complete, and ChatContent's
              skeleton bar is what stands in for it. Gating on `text` alone left that
              opening beat blank (the transcript's activity status has already stepped
              aside once the assistant placeholder exists). With empty text and the
              `flow` style this renders a zero-height prose container, so nothing about
              the current look changes. */}
          {(text || isStreaming) && (
            // The two gates are passed SEPARATELY because they want different answers
            // during a drain: the per-word fade and the "generating" pill stay on (text
            // is still appearing; a half-revealed card tag must not flash raw XML), but
            // the `line` stand-in bar must not — the answer is complete, so a pulsing
            // placeholder under it would promise a line that is never coming.
            <MessageDocumentScope
              messageId={savedId}
              content={message.content}
              landed={!isStreaming && !draining}
            >
              <ChatContent
                content={shownText}
                messageId={message.id}
                isStreaming={isStreaming}
                isDraining={draining}
                isInteracted={isInteracted}
              />
            </MessageDocumentScope>
          )}

          {partial && (
            <div
              className={cn(
                'mt-1 flex items-center gap-1.5 text-xs',
                partial.reason === 'cancelled' ? 'text-muted-foreground' : 'text-destructive',
              )}
            >
              {partial.reason === 'cancelled' ? (
                <>
                  <Square className="h-3 w-3" />
                  <span>Stopped</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-3 w-3" />
                  <span>Interrupted</span>
                </>
              )}
            </div>
          )}

          {/* A skill Lawexa drafted in this turn (the skills tool): its card under
              the answer, once the turn is over. */}
          {skillDraft && <SkillDraftCardView card={skillDraft} />}
          {/* A template Lawexa drafted in this turn (the draft_template tool), the same way. */}
          {templateDraft && <TemplateDraftCardView card={templateDraft} />}
          {/* "Save as my template" for the uploaded samples the answer used; not on a stopped or failed turn. */}
          {templateSaves && !partial && <TemplateSaveCardView saves={templateSaves} />}
          {/* Lawexa's machine (thread 38ad195b): held by another chat, or the wait ended. */}
          {machineInUse && <MachineInUseCard holder={machineInUse} />}
          {machineWaitEnded && <MachineWaitEndedNote />}

          {usedItems && <UsedItemsLine items={usedItems} />}
          {turnId && <PrivateItemAsk turnId={turnId} />}

          {showActions && (
            <MessageActions
              text={text}
              showRegenerate={isLast && canRegenerate}
              onRegenerate={onRegenerate}
              onReply={reply}
            />
          )}
          {/* The admin view's staff line (turn-footer.tsx); nothing on the chat page. */}
          {!isStreaming && !draining && <TurnFooter rowId={message.id} />}
        </div>
      </AnswerScope>
    </SwipeToReply>
  );
});

/**
 * Real, working message actions (§C DROP: v1's dead hover-only copy/thumbs). Copy
 * writes to the clipboard. The row is always rendered at a quiet resting opacity
 * (so it is reachable on touch — the hover-only pattern was invisible on touch),
 * brightening on hover for pointer devices.
 *
 * "ASK AGAIN" (honesty over illusion): the action re-sends the last user turn, which
 * genuinely appends a NEW turn to the server thread ([Q, A1, Q, A2]) — there is no
 * backend regenerate endpoint. Presenting it as an in-place "regenerate" that
 * replaces A1 would be a lie the moment the page reloads and re-hydrates the real
 * server history (A1 would still be there). So it is labeled "Ask again" — what it
 * actually does. A true in-place regenerate is a future backend ask (logged).
 */
function MessageActions({
  text,
  showRegenerate,
  onRegenerate,
  onReply,
}: {
  text: string;
  showRegenerate: boolean;
  onRegenerate: () => void;
  /** Reply to this answer (a space chat); null hides the button. */
  onReply: (() => void) | null;
}) {
  const [copied, setCopied] = useState(false);
  const noteMoment = useNoteAnswerMoment();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      noteMoment('copy');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (insecure context / permissions) — no-op; the button
      // simply doesn't confirm. Nothing to surface.
    }
  };

  return (
    <div className="mt-1.5 flex items-center gap-1 opacity-70 transition-opacity hover:opacity-100">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? 'Copied' : 'Copy message'}
        className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-muted rounded-md p-1.5 transition-colors"
      >
        {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
      </button>
      {onReply && (
        <button
          type="button"
          onClick={onReply}
          aria-label="Reply"
          className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-muted flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors"
        >
          <CornerUpLeft className="h-3.5 w-3.5" />
          Reply
        </button>
      )}
      {showRegenerate && (
        <button
          type="button"
          onClick={() => {
            noteMoment('regenerate');
            onRegenerate();
          }}
          aria-label="Ask again"
          title="Ask this question again (adds a new turn)"
          className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-muted flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Ask again
        </button>
      )}
    </div>
  );
}
