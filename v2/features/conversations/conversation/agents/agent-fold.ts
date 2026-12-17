import type { ChainNode } from './agent-chain';
import { settled } from './agent-deck';

/*
 * How the agents fold (Stay, 17 December 2026, thread b69ffd33): like the
 * tool calls, with the most recent agent in front. The line where Lawexa says
 * it asked them is the first folded item, so folded the chat shows one summary
 * line and one agent: "Asked Issue Spotter · 1 more agent · show all".
 * Kept in a .ts file so the tests can load it (Node's type stripping does not
 * read .tsx).
 */

/** An agent in the deck's own order: each agent, then the helpers it asked, a level in. */
export interface TreeRow {
  node: ChainNode;
  /** 0 for an agent Lawexa (or the panel's agent) asked; 1 for its helper; and so on. */
  level: number;
}

/** Every agent in the deck, asker before helper, oldest call first. */
export function treeOrder(rows: readonly ChainNode[], level = 0): TreeRow[] {
  return rows.flatMap((node) => [{ node, level }, ...treeOrder(node.children, level + 1)]);
}

/**
 * The agent in front. While any works or waits: the one called last among
 * them, at any depth, so a helper that has just been brought in comes to the
 * front. Once all have ended: the last agent Lawexa asked, whose line says how
 * it went.
 */
export function frontAgent(rows: readonly ChainNode[]): TreeRow | null {
  const tree = treeOrder(rows);
  const open = tree.filter((row) => !settled(row.node));
  if (open.length === 0) {
    const tops = tree.filter((row) => row.level === 0);
    return tops[tops.length - 1] ?? null;
  }
  // The newest call wins; a call with no time keeps its place in the tree.
  return open.reduce((newest, row) => (calledAt(row) >= calledAt(newest) ? row : newest));
}

function calledAt(row: TreeRow): number {
  const at = row.node.calledAt ? Date.parse(row.node.calledAt) : Number.NaN;
  return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
}

/**
 * The tool chain's rule: two items show in full, more fold. In the chat the
 * items are the turn where Lawexa asked and each agent, so one agent shows
 * beside that turn and a second agent folds. The turn counts whether it folds
 * in (a one-line handoff note) or stays above with its prose (Techlead, 17
 * December 2026): either way the chat folds from two agents (Stay). In an
 * agent's own panel there is no asking turn, and its agents alone count.
 */
export function foldsAway(rows: readonly ChainNode[], withAsker: boolean): boolean {
  return (withAsker ? 1 : 0) + treeOrder(rows).length > 2;
}

/**
 * The summary in the tool chain's style: who Lawexa asked, then how many
 * agents fold behind it beside the one in front ("Asked Issue Spotter · 1
 * more agent").
 */
export function foldLabel(rows: readonly ChainNode[]): string {
  const tops = rows.map((row) => row.name);
  const asked =
    tops.length === 1 ? tops[0] : tops.length === 2 ? `${tops[0]} and ${tops[1]}` : `${tops.length} agents`;
  const more = treeOrder(rows).length - 1;
  return more > 0 ? `Asked ${asked} · ${more} more ${more === 1 ? 'agent' : 'agents'}` : `Asked ${asked}`;
}
