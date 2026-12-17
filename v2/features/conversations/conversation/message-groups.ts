import {
  isEventMessage,
  isToolMessage,
  isHandoverMessage,
  type ToolMessage,
  type HandoverMessage,
} from '@/types/chat';
import type { EngineMessage } from '@/v2/runtime/chat-engine';
import { MESSAGE_AGENT_TOOL } from './agents/agent-model';

/**
 * Message grouping (ported verbatim from v1's `groupMessages`). Consecutive tool
 * calls collapse into one animated chain; a handover plus the tool calls it spawns
 * become a handover group; everything else is a single row.
 *
 * Pure and cheap. It is NOT itself the mechanism that keeps tokens off the list —
 * that comes from the engine (token deltas bypass React entirely, flowing through
 * the per-row `useStreamingText` stores, never `setMessages`), which keeps the
 * messages array reference stable during a stream. MessageList calls this inside a
 * `useMemo` keyed on that reference, so it recomputes ONLY on a structural change;
 * on a token flush (or an unrelated re-render) the memo returns the same group
 * objects and the memoized rows hold.
 */
export type MessageGroup =
  | { type: 'single'; message: EngineMessage }
  | { type: 'tool-chain'; messages: ToolMessage[] }
  | { type: 'handover-group'; handover: HandoverMessage; toolMessages: ToolMessage[] };

export function groupMessages(messages: readonly EngineMessage[]): MessageGroup[] {
  const groups: MessageGroup[] = [];
  let i = 0;

  while (i < messages.length) {
    const msg = messages[i];

    if (isHandoverMessage(msg)) {
      const toolMessages: ToolMessage[] = [];
      i += 1;
      while (i < messages.length && isToolMessage(messages[i])) {
        toolMessages.push(messages[i] as ToolMessage);
        i += 1;
      }
      groups.push({ type: 'handover-group', handover: msg, toolMessages });
    } else if (isToolMessage(msg)) {
      const toolMessages: ToolMessage[] = [msg];
      i += 1;
      while (i < messages.length && isToolMessage(messages[i])) {
        toolMessages.push(messages[i] as ToolMessage);
        i += 1;
      }
      groups.push({ type: 'tool-chain', messages: toolMessages });
    } else {
      groups.push({ type: 'single', message: msg });
      i += 1;
    }
  }

  return groups;
}

/**
 * A group that is a quiet line beside the turns (the draft "edited" line;
 * Stay, 30 October 2026, 02:16Z, thread 1e44eb39), never a question or an answer.
 */
export function isLineGroup(group: MessageGroup): boolean {
  return group.type === 'single' && isEventMessage(group.message);
}

/**
 * The last group that is a turn, `-1` when there is none: the answer being
 * written, "Ask again" and the working row all read this one, so a line under
 * the last answer changes none of them.
 */
/**
 * The last question's group, or -1 before any: the groups after it are the
 * chat's last answer (Lawexa's machine hand-over shows its full button only
 * there, Userbox v1).
 */
export function lastQuestionGroupIndex(groups: readonly MessageGroup[]): number {
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const group = groups[i];
    if (group.type === 'single' && group.message.role === 'user') return i;
  }
  return -1;
}

export function lastTurnGroupIndex(groups: readonly MessageGroup[]): number {
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (!isLineGroup(groups[i])) return i;
  }
  return -1;
}

/**
 * Where each question's turn ends: the group index after which the agents
 * Lawexa messaged in that turn are drawn (C1, 12 November 2026), mapped to
 * the id of the message that began the turn. A turn runs from its start to
 * the group before the next start or line, or to the end. A question starts
 * one, and so does Lawexa's return (`background_job_result`): the turn it
 * wakes can message an agent too, and the server names the return's id as
 * that call's (the C1 stack run, 12 November 2026: Lawexa called Expert again
 * from its return, and the row had nowhere to go). A question not saved yet
 * has called no agent and has no place.
 */
export function turnEndPlaces(
  groups: readonly MessageGroup[],
  savedIdOf: (message: EngineMessage) => number | null,
): ReadonlyMap<number, number> {
  const places = new Map<number, number>();
  let open: number | null = null;
  let last = -1;
  const close = () => {
    if (open !== null && last !== -1) places.set(last, open);
    open = null;
  };
  groups.forEach((group, index) => {
    const message = group.type === 'single' ? group.message : null;
    const isQuestion = message !== null && message.role === 'user';
    const isReturn = message !== null && isEventMessage(message) && message.eventType === 'background_job_result';
    if (isQuestion || isLineGroup(group)) close();
    if (isQuestion) open = savedIdOf(message);
    else if (isReturn) open = message.serverId;
    last = index;
  });
  close();
  return places;
}

/**
 * The steps that only sent a turn's handoff note to its agents ("Wrote to
 * Issue Spotter"), by the note's group: the tool chain right before a note
 * that folds with its agents, when every step in it is `message_agent`. They
 * are drawn with the note, as "Sent to Issue Spotter" under it once agents sit
 * under it (v4 pictures, Techlead 17 December 2026). A chain that also looked
 * things up stays where it is.
 */
export function sendStepsOfNotes(
  groups: readonly MessageGroup[],
  turnEnds: ReadonlyMap<number, number>,
): ReadonlyMap<number, number> {
  const steps = new Map<number, number>();
  for (const index of turnEnds.keys()) {
    const before = groups[index - 1];
    if (!foldsWithAgents(groups[index]) || before?.type !== 'tool-chain') continue;
    if (before.messages.length > 0 && before.messages.every((step) => step.toolName === MESSAGE_AGENT_TOOL)) {
      steps.set(index, index - 1);
    }
  }
  return steps;
}

/** The longest answer that still reads as a handoff note ("I've asked Issue Spotter to check the dates."). */
export const HANDOFF_NOTE_MAX = 280;

/**
 * Whether a turn's last group folds with the agents that turn asked, as the
 * chain's first item: Lawexa's one-line handoff note, where it says it asked
 * them. An answer with more prose than that (a second paragraph, or past
 * HANDOFF_NOTE_MAX) stays visible above the fold, and the fold holds the
 * agents alone (Techlead, 17 December 2026, on the v4 pictures). A turn that
 * has not been answered yet ends at its question, which stays where it is.
 */
export function foldsWithAgents(group: MessageGroup): boolean {
  if (group.type !== 'single' || group.message.role !== 'assistant') return false;
  const note = group.message.content.trim();
  return note.length <= HANDOFF_NOTE_MAX && !/\n\s*\n/.test(note);
}

/**
 * Whether a group is Lawexa's return from agents alone ("Issue Spotter
 * replied. Lawexa is continuing."), which the chat no longer draws: the fold
 * and the line over the box ("Lawexa is writing your answer") already say it
 * (v4 pictures, Techlead 17 December 2026). The group stays, as the turn it
 * starts holds any agents Lawexa asks from there (turnEndPlaces). A return
 * from other work, Lawexa unable to come back, and a Stop with messages held
 * keep their line.
 */
export function isAgentReturnLine(group: MessageGroup): boolean {
  if (group.type !== 'single') return false;
  const line = group.message;
  return (
    isEventMessage(line) &&
    line.eventType === 'background_job_result' &&
    !line.stoppedForHeld &&
    line.jobs.length > 0 &&
    line.jobs.every((job) => job.kind === 'agent_reply')
  );
}
