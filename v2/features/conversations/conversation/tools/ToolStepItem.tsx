'use client';

import { useId } from 'react';
import { Brain, Check, ChevronDown, Loader2, Minus, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { ToolCallDetails } from './ToolCallDetails';
import { useToolResult } from './use-tool-result';
import { StepCollapse } from './step-collapse';
import {
  EntityResultCard,
  SearchResultsList,
  WebResultsList,
  extractSearchResults,
} from '../cards/SearchResultsCards';
import { StatuteResultsDisplay, extractStatuteData } from '../cards/StatuteResultsDisplay';
import { NoteLinkCard } from '../cards/NoteLinkCard';
import {
  detectEmptyResult,
  extractCreatedNote,
  extractSingleEntity,
  readStepTitle,
  extractWebResults,
  formatDuration,
  isMemoryTool,
  isSearchLikeTool,
} from './tool-content';
import type { BatchCall, ToolMessage } from '@/types/chat';
import { RUN_TOGETHER, batchGoal, batchRowEnded, batchSettled } from '@/lib/utils/tool-batch';
import { EDIT_QUIZ_TOOL, editSavedNothing, isQuizStep, quizStepLabel, quizStepState } from './created-quiz';
import { searchStatuteTextLabel } from './statute-text-label';
import { failedStepLine, stepFailed } from './step-failure';
import { isBoxTool } from '@/v2/features/userbox/machine-model';
import { RECORD_START_TOOL, RECORD_STOP_TOOL, recordingStepAction } from '../files/chat-recording';
import { HAND_OVER_TOOL, OpenMachineButton } from '@/v2/features/userbox/OpenMachineButton';
import { MESSAGE_AGENT_TOOL, messageAgentStep } from '../agents/agent-model';
import { COMPACTED_DETAIL, COMPACTED_LABEL, CONTEXT_COMPACTED_STEP } from '@/lib/utils/context-compacted';

const SEARCH_STATUTE_TEXT = 'search_statute_text';

/**
 * ToolStepItem + the tool-call taxonomy (`formatToolMessage`) — the module design
 * language, now with a DEEP-redesigned expanded body. Same BRAIN (the tool-name →
 * human-copy mapping, the statute/memory special-casing, the expand-only-when-
 * complete rule); the SKIN is a native quiet marker over a hairline connector, a
 * quiet duration on the header (so the body drops "N results" / "found in Xs"),
 * and a per-tool {@link ToolStepBody} router that gives every payload a designed,
 * BOUNDED presentation instead of a raw parameter dump.
 */

/**
 * A step's status marker — a `bg-secondary` disc with a muted glyph: a check, a
 * spinner, or a cross for a step that didn't work, in the same grey (Stay, 27
 * October 2026: a failed step is never red, step-failure.ts). An optional
 * `icon` overrides the glyph (Brain for memory, Bot for a sub-agent); `spin`
 * keeps a live spinner while the step runs. NEVER the old green palette.
 */
export function ToolStepMarker({
  status,
  icon: Icon,
  spin = true,
}: {
  /** `waiting` is a still dot; `halted` a dash, for a lookup that never finished or was stopped. */
  status: 'loading' | 'success' | 'error' | 'waiting' | 'halted';
  icon?: LucideIcon;
  spin?: boolean;
}) {
  return (
    <span
      aria-hidden
      className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground"
    >
      {status === 'error' ? (
        <X className="size-3" strokeWidth={2.5} />
      ) : status === 'waiting' ? (
        <span className="size-1.5 rounded-full bg-current opacity-60" />
      ) : status === 'halted' ? (
        <Minus className="size-3" strokeWidth={2.5} />
      ) : status === 'loading' ? (
        spin || !Icon ? (
          <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
        ) : (
          <Icon className="size-3" />
        )
      ) : Icon ? (
        <Icon className="size-3" />
      ) : (
        <Check className="size-3" strokeWidth={2.5} />
      )}
    </span>
  );
}

function getStatuteTitle(toolResult?: { data?: unknown }): string | null {
  if (!toolResult?.data || typeof toolResult.data !== 'object') return null;
  const data = toolResult.data as Record<string, unknown>;
  const inner = (data.data as Record<string, unknown>) ?? data;
  const statute = inner.statute as { title?: string } | undefined;
  return statute?.title ?? null;
}

export function formatToolMessage(
  toolName: string,
  parameters: Record<string, unknown>,
  isComplete: boolean,
  toolResult?: { success: boolean; data: unknown; error: string | null },
  /** The statute's name from the result's metadata, when the result is not loaded. */
  statuteTitle?: string,
  /** The note or case title from the result's metadata, likewise. */
  entityTitle?: string,
  /** Whether a lazy result is still to fetch (`resultRef`). */
  hasResultRef = false,
): { action: string; detail?: string; generic?: boolean } {
  // A read step names what it read: the title from the loaded result, else the
  // one the transcript carries, else (older chats) the id it was asked for.
  const readTitle = readStepTitle(toolResult) || entityTitle || null;
  const query = parameters.query as string | undefined;

  switch (toolName) {
    // A batch's line is the goal Lawexa wrote; its lookups are sub-rows under it (BatchRows).
    case RUN_TOGETHER:
      return { action: batchGoal(parameters) ?? (isComplete ? 'Looked up several things together' : 'Looking up several things together') };
    case 'search_cases':
      return {
        action: isComplete ? 'Searched cases' : 'Searching cases',
        detail: query ? `for "${query}"` : undefined,
      };
    case 'search_notes':
      return {
        action: isComplete ? 'Searched notes' : 'Searching notes',
        detail: query ? `for "${query}"` : undefined,
      };
    case 'get_case':
    case 'get_case_details':
      return {
        action: isComplete ? 'Retrieved case details' : 'Retrieving case details',
        detail: readTitle ? `for ${readTitle}` : parameters.case_id ? `for case #${parameters.case_id}` : undefined,
      };
    case 'get_note':
    case 'get_note_details':
      return {
        action: isComplete ? 'Retrieved note' : 'Retrieving note',
        detail: readTitle ?? (parameters.note_id ? `#${parameters.note_id}` : undefined),
      };
    case 'search_statutes':
      return {
        action: isComplete ? 'Searched statutes' : 'Searching statutes',
        detail: query ? `for "${query}"` : undefined,
      };
    case SEARCH_STATUTE_TEXT:
      return searchStatuteTextLabel(parameters, isComplete, getStatuteTitle(toolResult) || statuteTitle || null);
    case 'read_statute': {
      const mode = parameters.mode as string | undefined;
      const section = parameters.section as string | undefined;
      const start = parameters.start as number | undefined;
      const statuteName = getStatuteTitle(toolResult) || statuteTitle || null;

      if (mode === 'outline') {
        return {
          action: isComplete ? 'Read outline' : 'Reading outline',
          detail: statuteName ? `of ${statuteName}` : undefined,
        };
      }
      if (section) {
        return {
          action: isComplete ? `Read section ${section}` : `Reading section ${section}`,
          detail: statuteName ? `of ${statuteName}` : undefined,
        };
      }
      if (start !== undefined) {
        const end = parameters.end as number | undefined;
        const range = end ? `${start}–${end}` : `${start}`;
        return {
          action: isComplete ? `Read lines ${range}` : `Reading lines ${range}`,
          detail: statuteName ? `of ${statuteName}` : undefined,
        };
      }
      return {
        action: isComplete ? 'Read Statute' : 'Reading Statute',
        detail: statuteName || undefined,
      };
    }
    // The read the AI uses for a case it already found; backend sends its title
    // as `case_title` (3212379).
    case 'view_case': {
      const caseId = parameters.case_id ?? parameters.id;
      return {
        action: isComplete ? 'Read case' : 'Reading case',
        detail: readTitle ?? (caseId ? `#${caseId}` : undefined),
      };
    }
    case 'view_note':
      return {
        action: isComplete ? 'Read note' : 'Reading note',
        detail: readTitle ?? (parameters.id ? `#${parameters.id}` : undefined),
      };
    case 'web_search':
      return {
        action: isComplete ? 'Searched the web' : 'Searching the web',
        detail: query ? `for "${query}"` : undefined,
      };
    case 'get_page_content': {
      const urls = parameters.urls as string[] | undefined;
      const urlCount = urls?.length;
      return {
        action: isComplete ? 'Read page content' : 'Reading page content',
        detail: urlCount ? `from ${urlCount} page${urlCount > 1 ? 's' : ''}` : undefined,
      };
    }
    case 'search_my_conversations':
      return {
        action: isComplete ? 'Checked memory' : 'Checking memory',
        detail: query ? `for "${query}"` : undefined,
      };
    case 'view_conversation':
      return {
        action: isComplete ? 'Memory recalled' : 'Recalling memory',
      };
    // The file list in chat (piece a; Stay, 23 October 2026): the files a
    // step found show as a card after the chain (`ChatFileListCard`).
    case 'list_files':
      return {
        action: isComplete ? 'Listed files' : 'Listing files',
        detail: typeof parameters.name === 'string' && parameters.name.trim() ? `named "${parameters.name.trim()}"` : undefined,
      };
    case 'search_files':
      return {
        action: isComplete ? 'Searched files' : 'Searching files',
        detail: query ? `for "${query}"` : undefined,
      };
    case 'list_space_contents':
      return {
        action: isComplete ? "Listed the Space's contents" : "Listing the Space's contents",
      };
    // A question card (Stay, 14 November 2026: the step read "Ask User").
    case 'ask_user':
      return {
        action: isComplete ? 'Asked you a question' : 'Asking you a question',
      };
    // Quiz from a source (Stay, 23 October 2026), and Lawexa building and
    // editing a quiz itself (24 October 2026): the quiz shows as a card after
    // the chain (`CreatedQuizCard`); the step names it.
    case 'create_quiz':
    case 'add_to_quiz':
    case 'edit_quiz':
    case 'read_quiz': {
      const { action, title } = quizStepLabel(toolName, isComplete, toolResult, hasResultRef);
      const asked = typeof parameters.title === 'string' && parameters.title.trim() ? parameters.title.trim() : undefined;
      return { action, detail: title ?? asked };
    }
    // Lawexa messaging another agent (sub-agents): "Writing to Issue Spotter",
    // named from the call, then by the agent's own name once the tool answers.
    case MESSAGE_AGENT_TOOL:
      return messageAgentStep(parameters, isComplete, toolResult);
    // A call Lawexa records on its machine (call recordings, 13 November 2026):
    // the saved recording plays in its card after the chain (RecordingCard).
    case RECORD_START_TOOL:
    case RECORD_STOP_TOOL:
      return { action: recordingStepAction(toolName, isComplete) ?? toolName };
    // Lawexa starting Take Notes when asked in chat (Arthur's spec, 8 December 2026).
    case 'take_notes':
      return {
        action: isComplete ? 'Started taking notes' : 'Starting to take notes',
        detail: parameters.source === 'meeting_tab' ? 'from the meeting tab' : 'through your microphone',
      };
    // A long reply's earlier reading was summarised (context-compacted.ts).
    case CONTEXT_COMPACTED_STEP:
      return { action: COMPACTED_LABEL };
    default: {
      const readable = toolName
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      return {
        action: isComplete ? readable : `${readable}...`,
        // No label of its own: a failure says "A step didn't work" (step-failure.ts).
        generic: true,
      };
    }
  }
}

/**
 * The expanded body of a completed step — routed by tool family so each result
 * gets a designed, BOUNDED presentation:
 *  • a created note → the {@link NoteLinkCard} affordance (title + link/DOCX),
 *    NEVER its raw HTML body (owner's exhibit 2);
 *  • a statute → the outline/section/search display;
 *  • (top-level only) a search → elevated result rows; a single case/note →
 *    one elevated row; web hits → source rows;
 *  • everything else → the generic classified-parameter renderer.
 *
 * `showSearchResults=false` (nested sub-agent chains) keeps the compact heritage:
 * the small note affordance and statute display still show, the heavier result
 * lists fall back to the generic details.
 */
/**
 * The opened step: its result fetched first when the chat download left it
 * out (use-tool-result.ts), with a short skeleton meanwhile and a retry if
 * the fetch fails, then the body the result calls for.
 */
function LoadedToolStepBody({
  result,
  showSearchResults,
}: {
  result: ReturnType<typeof useToolResult>;
  showSearchResults: boolean;
}) {
  if (result.status === 'loading') {
    return (
      <div role="status" aria-label="Loading the step's result" className="space-y-2 pt-2">
        <Skeleton className="h-3.5 w-3/4 rounded" />
        <Skeleton className="h-3.5 w-1/2 rounded" />
      </div>
    );
  }
  if (result.status === 'error') {
    return (
      <p className="text-muted-foreground pt-2 text-sm">
        The result did not load.{' '}
        <button type="button" onClick={() => void result.retry()} className="v2-interactive text-foreground font-medium underline underline-offset-2">
          Try again
        </button>
      </p>
    );
  }
  return <ToolStepBody message={result.message} showSearchResults={showSearchResults} />;
}

function ToolStepBody({
  message,
  showSearchResults,
}: {
  message: ToolMessage;
  showSearchResults: boolean;
}) {
  const createdNote = extractCreatedNote(message);
  if (createdNote) return <NoteLinkCard note={createdNote} />;

  // Opened, the summarised-reading line says what happened, in a sentence.
  if (message.toolName === CONTEXT_COMPACTED_STEP) {
    return <p className="text-muted-foreground text-sm leading-relaxed">{COMPACTED_DETAIL}</p>;
  }


  if (extractStatuteData(message)) {
    return <StatuteResultsDisplay message={message} />;
  }

  if (showSearchResults) {
    if (extractSearchResults(message)) {
      return <SearchResultsList message={message} />;
    }
    const web = extractWebResults(message);
    if (web) return <WebResultsList results={web} />;
    const entity = extractSingleEntity(message);
    if (entity) return <EntityResultCard entity={entity} />;
  }

  return <ToolCallDetails message={message} />;
}

interface ToolStepItemProps {
  message: ToolMessage;
  isLast: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  showSearchResults?: boolean;
  /** In the chat's last answer: a machine hand-over shows "Open the machine and press Done". */
  inLastAnswer?: boolean;
  className?: string;
}

export function ToolStepItem({
  message,
  isLast,
  isExpanded,
  onToggle,
  showSearchResults = true,
  inLastAnswer = false,
  className,
}: ToolStepItemProps) {
  const isComplete = message.toolStatus === 'complete';

  const memory = isMemoryTool(message.toolName);
  // The step's result, fetched the first time it opens (v2 loads chats with
  // lazy results). Loaded HERE rather than in the body so the label can name
  // what the step read once the result arrives (Stay's #13), and keeps the
  // name after the step closes: the fetched result is kept for the visit.
  const loaded = useToolResult(message, isExpanded);
  // Failed, or the server's softened "found nothing" sent as a success
  // (step-failure.ts): either way the step did not do what its label says.
  const isError = stepFailed(loaded.message);
  const isSuccess = isComplete && !isError;
  // A refused quiz is a finished step the stored result may still call a
  // success, so its mark follows the card's reading (created-quiz.ts), from the
  // LOADED result: a lazy chat's step carries none until it is fetched (the
  // card fetches it), and the mark read the empty one (shots5, 24 October
  // 2026). The card under the chain already says why, so no "Error:" line.
  // An edit that saved nothing is marked the same (Tester, chat 0a54fba4).
  const quizRefused =
    isQuizStep(message) &&
    (quizStepState(loaded.message)?.kind === 'failed' ||
      (message.toolName === EDIT_QUIZ_TOOL && editSavedNothing(loaded.message.toolResult ?? undefined)));
  // A batch the turn ended under (Stop, an error) never gets its tool_complete,
  // but every lookup has ended: its line stops spinning too (tool-batch.ts).
  const batchHalted = !isComplete && !!message.batch?.length && batchSettled(message.batch);
  const status = batchHalted ? 'halted' : !isComplete ? 'loading' : isSuccess && !quizRefused ? 'success' : 'error';
  const label = formatToolMessage(
    message.toolName,
    message.toolParameters,
    isComplete,
    loaded.message.toolResult ?? undefined,
    message.statuteTitle,
    message.entityTitle,
    Boolean(message.resultRef),
  );
  // A step that didn't work says so in plain words, never Lawexa's own error
  // text (step-failure.ts). A refused quiz keeps its label: its card says why.
  const failure = isError && !quizRefused ? failedStepLine(loaded.message, label) : null;
  const { action, detail } = failure ?? label;
  // Glance-level zero signal: a search that affirmatively returned nothing hints
  // it on the COLLAPSED line, so a user need not expand to learn it found nothing.
  const zeroHint = isSuccess && isSearchLikeTool(message.toolName) && detectEmptyResult(message);
  const bodyId = useId();
  const boxStep = isBoxTool(message.toolName);
  // Only in the chat's last answer: an older hand-over keeps the small button on its line.
  const handOver = message.toolName === HAND_OVER_TOOL && isComplete && inLastAnswer;
  // A batch opens nothing: its lookups are the sub-rows under its line.
  const batch = message.batch?.length ? message.batch : null;
  const expandable = isComplete && !batch;

  return (
    <div className={cn('relative pb-1', className)}>
      {/* Hairline chain connector to the next step, hidden on the last step. */}
      {!isLast && (
        <span className="bg-border absolute bottom-0 left-[9px] top-6 w-px" aria-hidden />
      )}

      {/* No Radix Collapsible here: its closed content stays mounted and measures
          itself on mount (see step-collapse.tsx). The button and region below keep
          what it gave: aria-expanded, aria-controls, keyboard by native button. */}
      <div className="flex items-start gap-2">
        <ToolStepMarker
          status={status}
          icon={memory ? Brain : undefined}
          spin={!memory}
        />
        <button
          type="button"
          disabled={!expandable}
          aria-expanded={expandable ? isExpanded : undefined}
          aria-controls={expandable ? bodyId : undefined}
          onClick={() => expandable && onToggle()}
          className={cn(
            'flex min-h-6 flex-1 items-center gap-1.5 rounded-md py-0.5 pr-1 text-left transition-colors',
            expandable
              ? 'v2-interactive hover:bg-secondary/50 -mx-1.5 cursor-pointer px-1.5'
              : 'cursor-default',
          )}
        >
          <span className="min-w-0 flex-1 text-sm leading-snug">
            <span className="text-foreground font-medium">{action}</span>
            {detail && <span className="text-muted-foreground font-normal"> {detail}</span>}
            {zeroHint && (
              <span className="text-muted-foreground/70 font-normal"> · no matches</span>
            )}
            {failure?.outcome && (
              <span className="text-muted-foreground font-normal"> · {failure.outcome}</span>
            )}
          </span>
          {isComplete && message.latencyMs != null && (
            <span className="text-muted-foreground/60 shrink-0 text-xs tabular-nums">
              {formatDuration(message.latencyMs)}
            </span>
          )}
          {expandable && (
            <ChevronDown
              aria-hidden
              className={cn(
                'text-muted-foreground size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none',
                isExpanded && 'rotate-180',
              )}
            />
          )}
        </button>
        {/* A step on Lawexa's machine (Userbox v1): the way to watch it, on the line itself. */}
        {boxStep && !handOver ? <OpenMachineButton /> : null}
      </div>
      {/* Lawexa handed the machine over: its answer asks for Done, which is on the machine. */}
      {handOver ? <OpenMachineButton handOver /> : null}

      {batch ? <BatchRows calls={batch} /> : null}

      <StepCollapse id={bodyId} open={expandable && isExpanded}>
        <div className="border-border ml-[9px] mt-1.5 border-l pl-4">
          <LoadedToolStepBody result={loaded} showSearchResults={showSearchResults} />
        </div>
      </StepCollapse>

    </div>
  );
}

/** Each lookup state's mark: a still dot waiting, a spinner working, a tick only when it worked. */
const BATCH_ROW_MARK: Readonly<Record<BatchCall['state'], 'loading' | 'success' | 'error' | 'waiting' | 'halted'>> = {
  waiting: 'waiting',
  working: 'loading',
  done: 'success',
  failed: 'error',
  unfinished: 'halted',
  stopped: 'halted',
};

/** What follows a lookup that ended without working; a done one says nothing more. */
const BATCH_ROW_OUTCOME: Partial<Record<BatchCall['state'], string>> = {
  failed: 'did not work',
  unfinished: 'did not finish',
  stopped: 'stopped',
};

/**
 * A batch's lookups under its goal line (lib/utils/tool-batch.ts): each named
 * as a single step is named today ("Searched cases for …", "Read note …").
 * A lookup that did not work keeps its grey mark, as a failed step does
 * (step-failure.ts), with "did not work" after its name; one that never
 * finished or was stopped gets a dash and says so.
 */
function BatchRows({ calls }: { calls: readonly BatchCall[] }) {
  return (
    <ul aria-label="Lookups" className="ml-[9px] mt-1 flex flex-col gap-1 border-l border-border pb-1 pl-4">
      {calls.map((call, index) => {
        const ended = batchRowEnded(call);
        const { action, detail } = formatToolMessage(call.tool, call.arguments, ended, call.result, undefined, call.entityTitle);
        const outcome = BATCH_ROW_OUTCOME[call.state];
        return (
          <li key={call.callId ?? index} className="flex min-w-0 items-center gap-2 text-[13px] leading-snug">
            <ToolStepMarker status={BATCH_ROW_MARK[call.state]} />
            <span className="min-w-0 truncate">
              <span className="font-medium text-foreground">{action}</span>
              {detail ? <span className="text-muted-foreground"> {detail}</span> : null}
            </span>
            {/* Outside the cut, so a long query never hides how the lookup ended (a phone cut it to "· di…"). */}
            {outcome ? <span className="shrink-0 text-muted-foreground">· {outcome}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
