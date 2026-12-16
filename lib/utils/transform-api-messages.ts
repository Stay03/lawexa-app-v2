import { RUN_TOGETHER, batchFromReload } from './tool-batch';
import { readRecordingMeta } from './recording-meta';
import type {
  ApiMessage,
  ConversationMessage,
  ChatMessage,
  ToolMessage,
  HandoverMessage,
  ErrorMessage,
  EventMessage,
  TurnMessage,
} from '@/types/chat';
import { draftEditBases, resolveDraftEdits } from './draft-edits';
import { readCardAnswers, readQuestionCard } from './question-card';
import { readSkillDraftCard } from './skill-draft';
import { readTemplateDraftCard } from './template-draft';
import { readTemplateSaveCard } from './template-save';
import type { UsedPrivateItem } from '@/types/private-items';
import { isRedactionSummary } from './redaction-summary';
import { heldMarkOf } from './held-mark';
import { createResultPool } from './tool-call-match';
import { compactedStep } from './context-compacted';

/**
 * Transform the server's persisted message shape (`ApiMessage[]`) into the
 * local render model (`ConversationMessage[]`): matches tool calls with their
 * results, collapses handover request/result pairs, recovers inter-tool
 * narration via lookahead, and normalizes attachments.
 *
 * Pure function — single source of truth shared by `useChatStream` (full
 * conversation page) and the floating chat panel. Keep it dependency-free so
 * both callers behave identically when rendering a saved thread.
 */
/**
 * A step's result message read into the shape a tool row carries: the JSON
 * payload's `data` when the content is JSON, the raw text otherwise. Shared
 * with v2's lazy result fetch, which receives the same message by itself.
 */
export function parseToolResult(result: Pick<ApiMessage, 'content' | 'metadata'>): {
  success: boolean;
  data: unknown;
  error: string | null;
} {
  try {
    const resultData = JSON.parse(result.content);
    return {
      success: result.metadata?.success ?? resultData.success ?? true,
      data: resultData.data ?? resultData,
      error: null,
    };
  } catch {
    return {
      success: result.metadata?.success ?? true,
      data: result.content,
      error: null,
    };
  }
}

/**
 * A row as the line v2 draws: a `draft_edit` ("Stay edited 'Lease agreement'
 * · 17:49"; Stay, 30 October 2026, 02:16Z, thread 1e44eb39, design 9b43f942),
 * background work's return or give-up line (Backend's shapes 063d9cc3), or a
 * live quiz's `quiz_game_live` / `quiz_game_finished` (Backend's shapes
 * 7a007a8c). `null` for any other row, any other event type, and a row missing
 * what its line needs: a line that cannot be drawn right is not drawn.
 */
export function eventFromApi(apiMsg: ApiMessage): EventMessage | null {
  const meta = apiMsg.metadata;
  const at = new Date(apiMsg.created_at);
  if (Number.isNaN(at.getTime())) return null;
  if (isBackgroundJobLine(apiMsg)) {
    const lineMeta = apiMsg.metadata;
    // Stop with messages held (chain view): the turn that answers them starts
    // here, as a return does, with its own words.
    const stoppedForHeld = lineMeta.type === HELD_MESSAGES_ANSWER;
    return {
      id: `msg_${apiMsg.id}`,
      role: 'event',
      eventType: lineMeta.type === HELD_MESSAGES_ANSWER ? 'background_job_result' : lineMeta.type,
      serverId: apiMsg.id,
      content: apiMsg.content,
      timestamp: at,
      jobs: Array.isArray(lineMeta.background_jobs) ? lineMeta.background_jobs : [],
      ...(stoppedForHeld && { stoppedForHeld: true as const }),
    };
  }
  if (apiMsg.role !== 'event') return null;
  if (meta?.type === 'quiz_game_live' || meta?.type === 'quiz_game_finished') {
    if (typeof meta.game_uuid !== 'string' || meta.game_uuid === '') return null;
    return {
      id: `msg_${apiMsg.id}`,
      role: 'event',
      eventType: meta.type,
      serverId: apiMsg.id,
      content: apiMsg.content,
      timestamp: at,
      gameUuid: meta.game_uuid,
    };
  }
  if (meta?.type !== 'draft_edit' || typeof meta.note_id !== 'number') return null;
  const last = meta.last_edited_at ? new Date(meta.last_edited_at) : at;
  return {
    id: `msg_${apiMsg.id}`,
    role: 'event',
    eventType: 'draft_edit',
    serverId: apiMsg.id,
    content: apiMsg.content,
    timestamp: at,
    editedAt: Number.isNaN(last.getTime()) ? at : last,
    editorName: meta.editor?.name?.trim() || 'Someone',
    editorUuid: meta.editor?.uuid ?? null,
    draftTitle: meta.draft_title?.trim() || 'Untitled draft',
    noteId: meta.note_id,
  };
}

/**
 * The USER-role row the server writes when the person stops a chat's agents
 * with messages held (chain view, Backend a779b3cc): its content is written
 * for Lawexa, and the turn that answers the held messages follows it.
 */
const HELD_MESSAGES_ANSWER = 'held_messages_answer';

/**
 * Whether a turn row is background work's line (Backend's shapes 063d9cc3):
 * Lawexa's return, which the server stores as a USER-role row, or its give-up
 * notice, an ASSISTANT-role row. v2 draws both as lines beside the turns; v1,
 * which does not ask for lines, keeps drawing them as it always has. Stop's
 * row for held messages is a return too.
 */
export function isBackgroundJobLine(
  apiMsg: Pick<ApiMessage, 'role' | 'metadata'>,
): apiMsg is Pick<ApiMessage, 'role'> & {
  metadata: NonNullable<ApiMessage['metadata']> & {
    type: 'background_job_result' | 'background_job_unanswered' | typeof HELD_MESSAGES_ANSWER;
  };
} {
  const type = apiMsg.metadata?.type;
  return (
    (apiMsg.role === 'user' && (type === 'background_job_result' || type === HELD_MESSAGES_ANSWER)) ||
    (apiMsg.role === 'assistant' && type === 'background_job_unanswered')
  );
}

/**
 * What the transform returns. Event rows (role `event`) are kept only when
 * the caller asks with `{ events: true }`, which only v2 does: v1's chat and
 * the floating panel never receive a line they do not draw.
 */
/** The base text of each of an answer's resolved edits, when the server sent it (lib/utils/draft-edits.ts). */
function withDraftEditBases(apiMsg: ApiMessage): { draftEditBases?: Record<string, string> } {
  const bases = draftEditBases(apiMsg.metadata?.draft_edits);
  return bases ? { draftEditBases: bases } : {};
}

export function transformApiMessages(apiMessages: ApiMessage[]): TurnMessage[];
export function transformApiMessages(apiMessages: ApiMessage[], options: { events: true }): ConversationMessage[];
export function transformApiMessages(
  apiMessages: ApiMessage[],
  options?: { events?: boolean },
): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  const keepEvents = options?.events === true;

  // Option A heuristic: classify untagged assistant text messages as narration
  // if they are followed by tool/handover work in the same turn (before the
  // next user message). The backend currently saves inter-tool narration with
  // metadata:null, indistinguishable from a final answer; this lookahead
  // recovers the distinction. (Track for backend: tag these with
  // metadata.type:"narration" and this pre-pass becomes unnecessary.)
  const narrationApiIds = new Set<number>();
  for (let i = 0; i < apiMessages.length; i++) {
    const m = apiMessages[i];
    if (m.role !== 'assistant' || m.metadata?.type || m.metadata?.partial) continue;
    for (let j = i + 1; j < apiMessages.length; j++) {
      const next = apiMessages[j];
      if (next.role === 'user') break;
      const t = next.metadata?.type;
      if (next.role === 'tool' || t === 'tool_call' || t === 'handover') {
        narrationApiIds.add(m.id);
        break;
      }
    }
  }

  // Each call's result: by tool_call_id when both rows carry it, else the next
  // result saved at the call's iteration (lists handle iteration resets across
  // executions).
  const readMatch = (row: ApiMessage) => ({
    iteration: row.metadata?.iteration,
    callId: row.metadata?.tool_call_id,
  });
  const callIdsOf = (type: 'tool_call' | 'handover') =>
    new Set(
      apiMessages.flatMap((row) =>
        row.role === 'assistant' && row.metadata?.type === type && row.metadata.tool_call_id
          ? [row.metadata.tool_call_id]
          : [],
      ),
    );
  const toolResults = createResultPool(
    apiMessages.filter((row) => row.role === 'tool' && row.metadata?.type === 'tool_result'),
    readMatch,
    callIdsOf('tool_call'),
  );
  const handoverResults = createResultPool(
    apiMessages.filter((row) => row.role === 'assistant' && row.metadata?.type === 'handover_result'),
    readMatch,
    callIdsOf('handover'),
  );

  // A FAILED TURN (Backend, failed-turns-free): its text rows come back with
  // `status: 'failed'` and no content, and the turn was not charged. One
  // turn can have several such rows (its narration, its partial answer), so
  // the turn becomes ONE failed row, where its first text row was (Stay, 27
  // October 2026). Tool and handover rows are unchanged.
  const failedTurnsShown = new Set<string>();

  for (const apiMsg of apiMessages) {
    // A line beside the turns: drawn by v2 when it is a kind it knows, else
    // dropped. Background work's two rows are turns on the server and lines here.
    // v1 draws no lines, and Lawexa's return is written FOR LAWEXA: shown as the
    // person's bubble it would read as a message they never typed (review of
    // 8d263fb2), so v1 leaves it out, as it already leaves out the give-up row.
    if (apiMsg.role === 'event' || isBackgroundJobLine(apiMsg)) {
      const line = keepEvents ? eventFromApi(apiMsg) : null;
      if (line) messages.push(line);
      continue;
    }
    if (apiMsg.role === 'assistant' && apiMsg.status === 'failed') {
      const turn = apiMsg.metadata?.execution_id ?? `row-${apiMsg.id}`;
      if (failedTurnsShown.has(turn)) continue;
      failedTurnsShown.add(turn);
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.failure_message ?? '',
        timestamp: new Date(apiMsg.created_at),
        messageType: 'error',
        errorCode: 'FAILED_TURN',
        retryable: false,
        retryAfterMs: null,
        failedAnswer: true,
      } as ErrorMessage);
      continue;
    }
    // User message
    if (apiMsg.role === 'user') {
      // Normalize the two server shapes: prefer `attachments` (array,
      // new), fall back to `attachment` (singular, legacy). Always set
      // both on the local message so old and new renderers both work.
      const listed = apiMsg.attachments && apiMsg.attachments.length > 0
        ? apiMsg.attachments
        : apiMsg.attachment
          ? [apiMsg.attachment]
          : undefined;
      // `attachments` carries id, name and size only; the type is on
      // `metadata.files`, joined here by file id.
      const files = apiMsg.metadata?.files ?? [];
      const list = listed?.map((attachment) => {
        const mimeType = files.find((entry) => entry.file_id === attachment.file_id)?.file_mime_type;
        return mimeType ? { ...attachment, mime_type: mimeType } : attachment;
      });
      // The card's questions ride along, for the line's tap-to-expand list.
      const answered = readCardAnswers(apiMsg.metadata);
      const cardQuestions = answered
        ? readQuestionCard(apiMessages.find((row) => row.id === answered.cardMessageId)?.metadata)?.questions
        : undefined;
      const cardAnswers = answered && cardQuestions ? { ...answered, questions: cardQuestions } : answered;
      // A recorded meeting: the person's own message, drawn as the recording's card (thread ac47b1df).
      const recording = readRecordingMeta(apiMsg.metadata);
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'user',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        ...(recording && { recording }),
        ...(list && {
          attachments: list,
          attachment: list[0],
        }),
        // Who asked (backend B4). Copied only when the server sent the key, so
        // a transcript from before B4 keeps the exact shape it always had.
        ...(apiMsg.author !== undefined && { author: apiMsg.author }),
        // The message it replies to (space chat replies); absent when none.
        ...(apiMsg.reply_to && { replyTo: apiMsg.reply_to }),
        // The kept voice of a dictated question.
        ...(apiMsg.voice_clip && { voiceClip: apiMsg.voice_clip }),
        // Who it tags, and what the writer typed that tagged nobody (space chats).
        ...(apiMsg.mentions && apiMsg.mentions.length > 0 && { mentions: apiMsg.mentions }),
        ...(apiMsg.unmatched_handles &&
          apiMsg.unmatched_handles.length > 0 && { unmatchedHandles: apiMsg.unmatched_handles }),
        // What redaction hid, in a redacted chat (backend, 22 October 2026).
        ...(isRedactionSummary(apiMsg.metadata?.redaction) && { redaction: apiMsg.metadata.redaction }),
        // Sent while agents worked and not yet answered (chain view): its row says what it waits for.
        ...(heldMarkOf(apiMsg) && { held: heldMarkOf(apiMsg) }),
        // The turn that answered a question card: drawn as a bubble of its questions and answers.
        ...(cardAnswers && { cardAnswers }),
        // The owner's yes to an ask-first card (thread 9ae498ae): a quiet line, not a bubble.
        ...(apiMsg.metadata?.type === 'private_item_answer' && {
          privateItemAnswer: {
            choice: apiMsg.metadata.choice === 'always' ? ('always' as const) : ('once' as const),
            kind: apiMsg.metadata.item_kind === 'skill' ? ('skill' as const) : ('template' as const),
          },
        }),
      } as ChatMessage);
    }
    // Handover message - orchestrator delegating to sub-agent
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'handover') {
      const handoverResult = handoverResults.take(apiMsg.metadata.iteration, apiMsg.metadata.tool_call_id);

      // Extract handover result content if available
      let handoverResultContent: string | undefined;
      if (handoverResult) {
        const content = handoverResult.content;
        if (content) {
          // If content looks like JSON, try to extract the agent's text response
          if (content.startsWith('{')) {
            try {
              const parsed = JSON.parse(content);
              handoverResultContent = parsed.response || parsed.content || parsed.message || content;
            } catch {
              handoverResultContent = content;
            }
          } else {
            handoverResultContent = content;
          }
        }
      }

      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: '',
        timestamp: new Date(apiMsg.created_at),
        messageType: 'handover',
        agentSlug: apiMsg.metadata.target_agent || 'agent',
        task: apiMsg.metadata.task || '',
        handoverStatus: 'complete',
        handoverType: handoverResult?.metadata?.handover_type || apiMsg.metadata.handover_type || 'consult',
        latencyMs: handoverResult?.metadata?.latency_ms,
        success: handoverResult?.metadata?.success ?? true,
        handoverResultContent,
      } as HandoverMessage);
    }
    // Skip handover result messages (already captured above)
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'handover_result') {
      continue;
    }
    // Skip narration messages — shown transiently during streaming via onNarration callback
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'narration') {
      continue;
    }
    // A long reply's earlier reading was summarised: the same quiet step as live.
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'context_compacted') {
      messages.push(compactedStep(`msg_${apiMsg.id}`, new Date(apiMsg.created_at), apiMsg.metadata.agent_slug));
    }
    // Assistant tool call - transform to ToolMessage with result
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'tool_call') {
      const toolResult = toolResults.take(apiMsg.metadata.iteration, apiMsg.metadata.tool_call_id);

      // Parse tool result if available. A result left out of a lazy download
      // (v2's `?results=lazy`) keeps its state and label from its metadata,
      // and a reference to fetch it by when the step is opened.
      let parsedToolResult = undefined;
      const lazyResult = !!toolResult?.has_result && !toolResult.content;
      if (toolResult && lazyResult) {
        parsedToolResult = {
          success: toolResult.metadata?.success ?? true,
          data: null,
          error: toolResult.metadata?.error ?? null,
        };
      } else if (toolResult) {
        parsedToolResult = parseToolResult(toolResult);
      }

      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'tool',
        content: `${apiMsg.metadata.tool_name} completed`,
        timestamp: new Date(apiMsg.created_at),
        toolName: apiMsg.metadata.tool_name || 'unknown',
        toolParameters: apiMsg.metadata.tool_parameters || {},
        toolResult: parsedToolResult,
        toolStatus: 'complete',
        latencyMs: toolResult?.metadata?.latency_ms,
        ...(toolResult && lazyResult
          ? { resultRef: { messageId: toolResult.id, size: toolResult.result_bytes ?? null } }
          : {}),
        ...(toolResult?.metadata?.statute_title ? { statuteTitle: toolResult.metadata.statute_title } : {}),
        ...(toolResult?.metadata?.note_title || toolResult?.metadata?.case_title
          ? { entityTitle: toolResult.metadata.note_title || toolResult.metadata.case_title }
          : {}),
        // A run_together step: its lookups from the saved call, each ended as batch_calls
        // or the saved result says, else unfinished (the inner events are never saved;
        // lib/utils/tool-batch.ts). Its call id lets a followed running turn find it.
        ...(apiMsg.metadata.tool_name === RUN_TOGETHER
          ? {
              batch: batchFromReload(
                apiMsg.metadata.tool_parameters || {},
                toolResult?.metadata?.batch_calls ?? apiMsg.metadata.batch_calls,
                parsedToolResult,
              ),
              ...(apiMsg.metadata.tool_call_id ? { batchCallId: apiMsg.metadata.tool_call_id } : {}),
            }
          : {}),
      } as ToolMessage);
    }
    // Skip tool role messages (already captured via tool_call)
    else if (apiMsg.role === 'tool') {
      continue;
    }
    // Partial assistant message — the stream was cancelled or errored
    // mid-response and the backend rescued whatever text had been generated.
    // Render as a normal ChatMessage (with markdown etc.) but tagged so the
    // UI can show a "Stopped" / "Interrupted" badge beneath the content.
    // IMPORTANT: this branch MUST come before the `type === 'error'` branch
    // below, so partial precedence wins if both flags ever co-occur.
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.partial === true) {
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: resolveDraftEdits(apiMsg.content, apiMsg.metadata?.draft_edits),
        ...withDraftEditBases(apiMsg),
        timestamp: new Date(apiMsg.created_at),
        partial: {
          // A stop is a stop whatever reason was saved with it.
          reason: apiMsg.metadata.stopped === true ? 'cancelled' : (apiMsg.metadata.reason ?? 'cancelled'),
        },
      } as ChatMessage);
    }
    // Error message saved by backend
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'error') {
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        messageType: 'error',
        errorCode: apiMsg.metadata.error_code || 'UNKNOWN',
        retryable: apiMsg.metadata.retryable ?? false,
        retryAfterMs: apiMsg.metadata.retry_after_ms ?? null,
        // Stopped before its first word: kept `type: error` on the server so
        // it stays out of what Lawexa reads, drawn as a stop here.
        ...(apiMsg.metadata.stopped === true ? { stopped: true } : {}),
      } as ErrorMessage);
    }
    // A Radar report (metadata.type "radar_report", written by the Radar scan):
    // an answer like any other, marked so the row can label it. Without this
    // branch it matched nothing and the chat drew an empty body (25 October 2026).
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'radar_report') {
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: resolveDraftEdits(apiMsg.content, apiMsg.metadata?.draft_edits),
        ...withDraftEditBases(apiMsg),
        timestamp: new Date(apiMsg.created_at),
        kind: 'radar_report',
      } as ChatMessage);
    }
    // A question card (metadata.type "question_card"): an answer whose text is
    // its questions in words, which v1 shows. v2 draws the card from
    // `questionCard`; a card it cannot read stays that plain answer.
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'question_card') {
      const questionCard = readQuestionCard(apiMsg.metadata);
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        ...(questionCard && { questionCard }),
      } as ChatMessage);
    }
    // A skill Lawexa drafted (metadata.type "skill_draft", the skills tool): an
    // answer with its text, and the card under it. A card this app cannot read
    // stays a plain answer.
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'skill_draft') {
      const skillDraft = readSkillDraftCard(apiMsg.metadata);
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        ...(skillDraft && { skillDraft }),
      } as ChatMessage);
    }
    // A template Lawexa drafted (metadata.type "template_draft", the
    // draft_template tool): an answer with its text, and the card under it. A
    // card this app cannot read stays a plain answer.
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'template_draft') {
      const templateDraft = readTemplateDraftCard(apiMsg.metadata);
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        ...(templateDraft && { templateDraft }),
      } as ChatMessage);
    }
    // Inter-tool narration identified by lookahead — drop, matches behavior
    // for backend-tagged narration above.
    else if (apiMsg.role === 'assistant' && !apiMsg.metadata?.type && narrationApiIds.has(apiMsg.id)) {
      continue;
    }
    // Regular assistant message (final response). "template_save" is one too:
    // an answer whose only card offers to keep the samples it used (thread
    // b2cb6b2a); the card comes from `metadata.template_saves` on this and any
    // other kind of answer (withTemplateSaves).
    else if (apiMsg.role === 'assistant' && (!apiMsg.metadata?.type || apiMsg.metadata.type === 'template_save')) {
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: resolveDraftEdits(apiMsg.content, apiMsg.metadata?.draft_edits),
        ...withDraftEditBases(apiMsg),
        timestamp: new Date(apiMsg.created_at),
        // The answer met Lawexa's machine held by another chat (thread 38ad195b, Arthur's 5).
        ...(apiMsg.metadata?.machine_in_use?.held_by && { machineInUse: apiMsg.metadata.machine_in_use.held_by }),
      } as ChatMessage);
    }
    // Lawexa stopped waiting for the person on its machine (Arthur's 3: 30 minutes after a hand-over).
    else if (apiMsg.role === 'assistant' && apiMsg.metadata?.type === 'machine_wait_ended') {
      messages.push({
        id: `msg_${apiMsg.id}`,
        role: 'assistant',
        content: apiMsg.content,
        timestamp: new Date(apiMsg.created_at),
        machineWaitEnded: true,
      } as ChatMessage);
    }
  }

  return withTemplateSaves(withPrivateItems(messages, apiMessages), apiMessages);
}

/**
 * The samples an answer offers to keep as templates (thread b2cb6b2a option
 * B), on whichever kind of answer carries them: `metadata.template_saves`
 * rides beside other cards, or alone (`type` "template_save"). Answers without
 * a readable list come back as they were.
 */
function withTemplateSaves<Row extends { id: string }>(messages: Row[], apiMessages: ApiMessage[]): Row[] {
  const byId = new Map<string, NonNullable<ChatMessage['templateSaves']>>();
  for (const apiMsg of apiMessages) {
    if (apiMsg.role !== 'assistant') continue;
    const templateSaves = readTemplateSaveCard(apiMsg.metadata);
    if (templateSaves) byId.set(`msg_${apiMsg.id}`, templateSaves);
  }
  if (byId.size === 0) return messages;
  return messages.map((message) => {
    const templateSaves = byId.get(message.id);
    return templateSaves ? { ...message, templateSaves } : message;
  });
}

/**
 * Own templates and skills in Space chats (thread 9ae498ae), on whichever kind
 * of answer carries them: the turn the last answer of each turn ended (the
 * owner's ask-first card sits under it), and whose own item an answer used.
 * Answers without either come back as they were.
 */
function withPrivateItems<Row extends { id: string }>(messages: Row[], apiMessages: ApiMessage[]): Row[] {
  const byId = new Map<string, { turnId?: string; used?: UsedPrivateItem[] }>();
  const lastOfTurn = new Map<string, number>();
  // A turn's final reply may carry no execution_id of its own while its steps
  // do (Backend's e2e, 19 November 2026): it takes the turn of the steps before
  // it, back to the question that started them.
  let currentTurn: string | null = null;
  for (const apiMsg of apiMessages) {
    if (apiMsg.role === 'user') {
      currentTurn = null;
      continue;
    }
    const own = apiMsg.metadata?.execution_id ?? null;
    if (own) currentTurn = own;
    if (apiMsg.role !== 'assistant') continue;
    const type = apiMsg.metadata?.type;
    const isReply = !type || type === 'skill_draft' || type === 'template_draft' || type === 'question_card' || type === 'draft_edit' || type === 'template_save';
    const turn = own ?? currentTurn;
    if (turn && isReply) lastOfTurn.set(turn, apiMsg.id);
    const used = apiMsg.used_private_items?.filter((item) => item && typeof item.owner?.name === 'string');
    if (used?.length) byId.set(`msg_${apiMsg.id}`, { used });
  }
  for (const [turnId, apiId] of lastOfTurn) {
    const key = `msg_${apiId}`;
    byId.set(key, { ...byId.get(key), turnId });
  }
  if (byId.size === 0) return messages;
  return messages.map((message) => {
    const found = byId.get(message.id);
    if (!found) return message;
    return {
      ...message,
      ...(found.turnId ? { turnId: found.turnId } : {}),
      ...(found.used?.length ? { usedPrivateItems: found.used } : {}),
    };
  });
}
