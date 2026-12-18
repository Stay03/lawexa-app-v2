import type { ChainNode } from './agent-chain';
import type { AgentLiveStep } from './agent-live-steps';

/**
 * The agent deck's words (Stay, 25 November 2026, 22:48Z, thread 694678cf:
 * round 9, version 1). Under the turn that asked them: Lawexa's own line on
 * top, then one card per agent it asked, each helper's card slid out under its
 * asker's. A card shows ONE short status line, never the agent's own text; it
 * turns green with a few words of its reply when done. Once every agent of the
 * turn has finished, the deck folds to one line ("5 agents replied · Show").
 * Pure, so the words are tested.
 */

/** What a card's line looks like: gold while it works, quiet while it waits or stopped, green when done. */
export type CardTone = 'working' | 'waiting' | 'done' | 'quiet' | 'failed';

export interface CardStatus {
  words: string;
  tone: CardTone;
  /** While it works, the lookup's action at the head of `words` ("Searching cases"), drawn as the tool chain draws a step's action. */
  lead?: string;
}

/** What the agent's live stream has shown so far: its lookups, and whether its reply has started. */
export interface CardLive {
  steps: readonly AgentLiveStep[];
  writing: boolean;
}

/** A lookup in the card's words: what it does, and the one thing it does it for. */
export type StepWords = (step: AgentLiveStep) => { action: string; detail?: string };

/** The longest status line; a longer one is cut at a word. */
const MAX_WORDS_CHARS = 48;

/** "for \"data breach damages\"" → "data breach damages": the card keeps the thing, not the grammar. */
export function stepSubject(detail: string | undefined): string | null {
  if (!detail) return null;
  const plain = detail.replace(/^(for|from|in|of|on)\s+/i, '').replace(/^["“'](.*)["”']$/, '$1').trim();
  return plain || null;
}

function cut(words: string): string {
  if (words.length <= MAX_WORDS_CHARS) return words;
  const head = words.slice(0, MAX_WORDS_CHARS);
  const space = head.lastIndexOf(' ');
  return `${(space > 20 ? head.slice(0, space) : head).trimEnd()}…`;
}

/**
 * A working agent's line, from its stream: the lookup it runs ("Searching
 * cases · data breach"), else the last one it finished with how many things
 * came back ("Searched cases: 3 results"), else "Writing its reply" once its
 * words stream (the words themselves are never shown), else "Reading the
 * question" before it has done anything.
 */
export function workingWords(live: CardLive | null, wordsOf: StepWords): string {
  const steps = live?.steps ?? [];
  const open = [...steps].reverse().find((step) => !step.done);
  if (open) {
    const { action, detail } = wordsOf(open);
    const subject = stepSubject(detail);
    return cut(subject ? `${action} · ${subject}` : action);
  }
  if (live?.writing) return 'Writing its reply';
  const last = steps[steps.length - 1];
  if (last) {
    const { action } = wordsOf(last);
    const count = last.resultCount;
    return cut(count === null ? action : `${action}: ${count} ${count === 1 ? 'result' : 'results'}`);
  }
  return 'Reading the question';
}

/**
 * A running agent with no turn to follow (no execution_id): its helper has
 * replied and it has not been woken to read the reply yet, or it has not
 * started. The card says what is true, without a spinner, rather than a frozen
 * "Reading the question" (Backend's three-deep run, 26 November 2026: on live a
 * sweep wakes it within about 15 minutes).
 */
function notRunningWords(children: readonly Pick<ChainNode, 'state' | 'name'>[]): string {
  const replied = children.filter((child) => child.state === 'replied');
  const last = replied[replied.length - 1];
  if (last && children.every(settled)) return `${last.name} replied`;
  return 'Starting';
}

type CardNode = Pick<ChainNode, 'state' | 'waitingFor'> &
  Partial<Pick<ChainNode, 'executionId' | 'askedBy' | 'calledAt' | 'repliedAt'>> & {
    children?: readonly Pick<ChainNode, 'state' | 'name'>[];
  };

/**
 * A row's one line (Stay, 17 December 2026, thread b69ffd33, on his LawexaD
 * design): what it does while it works, who it waits on, and once done, one
 * line that says so. `top` is a row Lawexa (or the panel's agent) asked
 * itself; a helper's reply goes to the agent that asked it.
 */
export function cardStatus(node: CardNode, live: CardLive | null, wordsOf: StepWords, top = true): CardStatus {
  switch (node.state) {
    case 'running':
      // Known to have no turn running: no stream to follow.
      if (node.executionId === null && live === null) return { words: notRunningWords(node.children ?? []), tone: 'waiting' };
      return withLead({ words: workingWords(live, wordsOf), tone: 'working' }, live, wordsOf);
    case 'waiting':
      return { words: node.waitingFor ? `Waiting on ${node.waitingFor}` : 'Waiting on its helper', tone: 'waiting' };
    case 'replied':
      return { words: repliedWords(node, top), tone: 'done' };
    case 'stopped':
      return { words: 'Stopped', tone: 'quiet' };
    case 'failed':
      return { words: `Couldn’t reply. ${node.askedBy ?? 'Lawexa'} carried on without it.`, tone: 'failed' };
  }
}

/** The open lookup's action, where the working line starts with it. */
function withLead(status: CardStatus, live: CardLive | null, wordsOf: StepWords): CardStatus {
  const open = [...(live?.steps ?? [])].reverse().find((step) => !step.done);
  const action = open ? wordsOf(open).action : null;
  return action && status.words.startsWith(action) ? { ...status, lead: action } : status;
}

/** "Replied with Law Checker · 2m 45s", "Replied in 40s"; a helper's "Replied to Issue Spotter". */
function repliedWords(node: CardNode, top: boolean): string {
  if (!top && node.askedBy) return `Replied to ${node.askedBy}`;
  const took = node.calledAt && node.repliedAt ? Date.parse(node.repliedAt) - Date.parse(node.calledAt) : Number.NaN;
  const span = Number.isFinite(took) ? spanWords(took) : null;
  const helpers = node.children ?? [];
  if (!helpers.length) return span ? `Replied in ${span}` : 'Replied';
  const withWho = `Replied with ${namesWords(helpers.map((child) => child.name))}`;
  return span ? `${withWho} · ${span}` : withWho;
}

/** "Law Checker", "Law Checker and Case Finder", "3 helpers". */
function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} helpers`;
}

/** How long a call took: "40s", "2m 45s", "1h 5m". */
export function spanWords(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** A call that has ended, whichever way. */
export function settled(node: Pick<ChainNode, 'state'>): boolean {
  return node.state === 'replied' || node.state === 'stopped' || node.state === 'failed';
}

const agents = (n: number) => `${n} ${n === 1 ? 'agent' : 'agents'}`;

/**
 * The line over the message box while the agents work (Stay's design):
 * "2 agents working", counting every agent still at it, helpers included;
 * "Lawexa is writing your answer" once they have all ended and Lawexa writes.
 * Held messages are counted on the same line.
 */
export function pillLine(rows: readonly Pick<ChainNode, 'state'>[], held = 0): string {
  const working = rows.filter((row) => !settled(row)).length;
  const base = working > 0 ? `${agents(working)} working` : 'Lawexa is writing your answer';
  return held === 0 ? base : `${base} · ${held} ${held === 1 ? 'message' : 'messages'} queued`;
}

/** The earliest call in the deck: the clock on the line over the box counts from it. Null when none says. */
export function deckStartedAt(rows: readonly Pick<ChainNode, 'calledAt'>[]): number | null {
  const times = rows.map((row) => (row.calledAt ? Date.parse(row.calledAt) : Number.NaN)).filter((time) => Number.isFinite(time));
  return times.length ? Math.min(...times) : null;
}

/** "0:07", "1:42", "12:05"; past an hour "1:02:05". */
export function elapsedWords(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

