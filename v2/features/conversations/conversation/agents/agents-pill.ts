import type { AgentChain } from '@/types/agent-chain';
import { chainRowsByMessage } from './agent-chain';
import { deckStartedAt, pillLine, settled } from './agent-deck';
import { treeOrder } from './agent-fold';

/*
 * The line over the message box while a chat's agents work (Stay, 17 December
 * 2026, thread b69ffd33, on his LawexaD design): "2 agents working · 0:32",
 * then "Lawexa is writing your answer" while Lawexa writes from their replies,
 * with the box's Send turned into Stop. It is the one place that counts the
 * agents and the one Stop for all of them. Kept in a .ts file so the tests can
 * load it (Node's type stripping does not read .tsx).
 */

export interface AgentsPillModel {
  line: string;
  /** How deep each agent of the newest asking turn sits, for its small faces (0 = asked by Lawexa). */
  levels: readonly number[];
  /**
   * The first call the newest asking turn made: the line's clock counts from it. Only that turn's own agents
   * count; a helper nests under its agent whatever turn last called it, and one from an earlier question set the
   * clock hours back (Lucy, 18 December 2026: "2:43:29" beside a row at "0:06").
   */
  startedAt: number | null;
  /** Agents still at work: Stop ends them. Otherwise Lawexa writes, and the box's own Stop ends that turn. */
  working: boolean;
}

/**
 * A message as the screen holds it. A question is a `user` row; the line an
 * agent's return leaves ("Issue Spotter replied. Lawexa is continuing.") is an
 * `event` row, and answers are the rest.
 */
export interface PillMessage {
  role: string;
  savedId: number | null;
}

/**
 * The model for the line, or null when there is nothing to say.
 *
 *  - The chain open with an agent at work or waiting: how many are working,
 *    helpers included, and how many messages wait for them.
 *  - All of them ended and Lawexa writing its answer from their replies (a
 *    turn streams and the reader has asked nothing since the asking turn):
 *    "Lawexa is writing your answer", on the same clock.
 */
export function agentsPill(
  chain: Pick<AgentChain, 'agents' | 'held_messages' | 'chain_open'> | null,
  conversationId: string,
  { isStreaming, messages }: { isStreaming: boolean; messages: readonly PillMessage[] },
): AgentsPillModel | null {
  if (!chain) return null;
  const byMessage = chainRowsByMessage(chain, conversationId);
  if (byMessage.size === 0) return null;
  const newest = Math.max(...byMessage.keys());
  const asked = byMessage.get(newest) ?? [];
  const tree = treeOrder(asked);
  const nodes = tree.map((row) => row.node);
  const working = chain.chain_open && nodes.some((node) => !settled(node));
  const writing = !working && isStreaming && answersAfter(messages, newest);
  if (!working && !writing) return null;
  return {
    line: pillLine(working ? nodes : [], chain.held_messages.length),
    levels: tree.map((row) => row.level),
    startedAt: deckStartedAt(asked),
    working,
  };
}

/** Nothing the reader asked since the turn that asked the agents: what streams now answers from their replies. */
function answersAfter(messages: readonly PillMessage[], askedBy: number): boolean {
  return messages.every((message) => {
    const later = message.savedId === null || message.savedId > askedBy;
    return !later || message.role !== 'user';
  });
}
