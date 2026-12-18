import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AgentChainEntry } from '@/types/agent-chain';
import { chainRowsByMessage } from './agent-chain';
import { foldLabel, foldsAway, frontAgent, treeOrder } from './agent-fold';
import { agentsPill } from './agents-pill';
import { HANDOFF_NOTE_MAX, foldsWithAgents, isAgentReturnLine, sendStepsOfNotes, type MessageGroup } from '../message-groups';
import { sentToWords } from './agent-model';

/* The agents folded like the tool calls (Stay, 17 December 2026, thread b69ffd33). TEST DATA. */

const CHAT = 'chat-1';

interface Shape {
  id: string;
  parent: string;
  depth: number;
  name: string;
  state?: AgentChainEntry['state'];
  calledAt?: string;
  repliedAt?: string;
  calledBy?: number;
}
function entry(s: Shape): AgentChainEntry {
  const state = s.state ?? 'running';
  return {
    id: s.id,
    parent_conversation_id: s.parent,
    agent: { id: 1, name: s.name, slug: s.name.toLowerCase().replace(/\s+/g, '-') },
    title: `TEST DATA ${s.id}`,
    depth: s.depth,
    status: 'idle',
    execution_id: null,
    stream_url: null,
    started_by_message_id: s.calledBy ?? 10,
    last_reply: null,
    latest_call: {
      state: state === 'running' || state === 'waiting' ? 'working' : state === 'stopped' ? 'cancelled' : state,
      failure: state === 'failed' ? 'no_reply' : null,
      called_by_message_id: s.calledBy ?? 10,
      called_at: s.calledAt ?? '2026-12-17T15:00:00Z',
      reply: state === 'replied' ? { message_id: 99, preview: 'TEST DATA reply', created_at: s.repliedAt ?? '2026-12-17T15:02:45Z' } : null,
    },
    messages_count: 2,
    can_send: true,
    created_at: '2026-12-17T15:00:00Z',
    last_message_at: null,
    state,
    waiting_on: null,
  };
}

const spotter = (state: AgentChainEntry['state']) =>
  entry({ id: 'spotter', parent: CHAT, depth: 1, name: 'Issue Spotter', state, calledAt: '2026-12-17T15:00:00Z' });
const checker = (state: AgentChainEntry['state']) =>
  entry({ id: 'checker', parent: 'spotter', depth: 2, name: 'Law Checker', state, calledAt: '2026-12-17T15:00:14Z' });
const rowsOf = (...agents: AgentChainEntry[]) => chainRowsByMessage({ agents }, CHAT).get(10) ?? [];

test('one agent shows in full beside the turn that asked it; a second folds them both', () => {
  // The tool chain's rule: two items in full, more fold. The asking turn is the first item.
  assert.equal(foldsAway(rowsOf(spotter('running')), true), false);
  assert.equal(foldsAway(rowsOf(spotter('waiting'), checker('running')), true), true);
  // In an agent's own panel there is no asking turn: its agents alone count.
  assert.equal(foldsAway(rowsOf(spotter('waiting'), checker('running')), false), false);
  assert.equal(foldsAway([], true), false);
  // In the chat the asking turn counts even when its prose keeps it above the fold: two agents fold there too.
  assert.match(here('agents', 'AgentRoster.tsx'), /const collapsible = foldsAway\(rows, parent === undefined\);/);
});

test('the most recent agent is in front: the helper just brought in, then the agent that replied last', () => {
  const working = rowsOf(spotter('waiting'), checker('running'));
  assert.equal(frontAgent(working)?.node.name, 'Law Checker');
  assert.equal(frontAgent(working)?.level, 1);
  // The helper replied; Issue Spotter works on: it comes back to the front.
  assert.equal(frontAgent(rowsOf(spotter('running'), checker('replied')))?.node.name, 'Issue Spotter');
  // All done: the agent Lawexa asked, whose line says how it went.
  const done = frontAgent(rowsOf(spotter('replied'), checker('replied')));
  assert.equal(done?.node.name, 'Issue Spotter');
  assert.equal(done?.level, 0);
  assert.equal(frontAgent([]), null);
});

test('opened, the agents read in their own order: each agent, then its helpers a step in', () => {
  const tree = treeOrder(rowsOf(spotter('replied'), checker('replied')));
  assert.deepEqual(
    tree.map((row) => [row.node.name, row.level]),
    [
      ['Issue Spotter', 0],
      ['Law Checker', 1],
    ],
  );
});

test('the summary names who Lawexa asked and how many more agents fold behind it', () => {
  assert.equal(foldLabel(rowsOf(spotter('waiting'), checker('running'))), 'Asked Issue Spotter · 1 more agent');
  assert.equal(foldLabel(rowsOf(spotter('running'))), 'Asked Issue Spotter');
  const two = rowsOf(spotter('running'), entry({ id: 'finder', parent: CHAT, depth: 1, name: 'Case Finder' }));
  assert.equal(foldLabel(two), 'Asked Issue Spotter and Case Finder · 1 more agent');
});

test('a row’s line: the helper replied to its asker, the agent says who helped and how long it took', () => {
  const [top] = rowsOf(spotter('replied'), checker('replied'));
  assert.equal(top.askedBy, 'Lawexa');
  assert.equal(top.repliedAt, '2026-12-17T15:02:45Z');
  assert.equal(top.children[0].askedBy, 'Issue Spotter');
});

const pill = (agents: AgentChainEntry[], open: boolean, extra: Partial<Parameters<typeof agentsPill>[2]> = {}) =>
  agentsPill({ agents, held_messages: [], chain_open: open }, CHAT, { isStreaming: false, messages: [], ...extra });

test('the line over the box counts the agents at work, then says Lawexa writes from their replies', () => {
  const working = pill([spotter('waiting'), checker('running')], true);
  assert.equal(working?.line, '2 agents working');
  assert.equal(working?.working, true);
  assert.deepEqual(working?.levels, [0, 1]);
  assert.equal(working?.startedAt, Date.parse('2026-12-17T15:00:00Z'));
  // All replied and Lawexa's next turn streams, with nothing asked since: Lawexa writes.
  const answered = [spotter('replied'), checker('replied')];
  const messages = [
    { role: 'user', savedId: 9 },
    { role: 'assistant', savedId: 10 },
    { role: 'event', savedId: 11 },
    { role: 'assistant', savedId: null },
  ];
  const writing = pill(answered, false, { isStreaming: true, messages });
  assert.equal(writing?.line, 'Lawexa is writing your answer');
  assert.equal(writing?.working, false);
  // Nothing streams, or the reader asked something new since: no line.
  assert.equal(pill(answered, false, { isStreaming: false, messages }), null);
  assert.equal(pill(answered, false, { isStreaming: true, messages: [...messages, { role: 'user', savedId: null }] }), null);
  assert.equal(pill([], false), null);
});

test('the line’s clock counts from the newest question’s own call, not from an older helper under it', () => {
  // A second question asks Issue Spotter again; this morning's Law Checker, long replied, still nests under it.
  const askedAgain = entry({ id: 'spotter', parent: CHAT, depth: 1, name: 'Issue Spotter', state: 'running', calledAt: '2026-12-18T13:40:00Z', calledBy: 20 });
  const oldHelper = entry({ id: 'checker', parent: 'spotter', depth: 2, name: 'Law Checker', state: 'replied', calledAt: '2026-12-18T10:57:00Z', calledBy: 10 });
  const line = pill([askedAgain, oldHelper], true);
  assert.equal(line?.line, '1 agent working');
  assert.equal(line?.startedAt, Date.parse('2026-12-18T13:40:00Z'));
});

const here = (...parts: string[]) => readFileSync(join(process.cwd(), 'v2', 'features', 'conversations', 'conversation', ...parts), 'utf8');

test('the tool calls and the agents share one fold, lifted from the tool chain as it was', () => {
  const fold = here('tools', 'FoldChain.tsx');
  const chain = here('tools', 'CompactToolChain.tsx');
  assert.match(chain, /<FoldChain/);
  // The tool chain's own rule and words, unchanged: three or more steps fold behind "N tool calls completed".
  assert.match(chain, /const collapsible = messages\.length > 2;/);
  assert.match(chain, /frontKey=\{currentMessage\.id\}/);
  // The earlier items stay mounted in a 0fr↔1fr region (never unmounted after closing), the front is keyed.
  assert.match(fold, /open \? 'grid-rows-\[1fr\]' : 'grid-rows-\[0fr\]'/);
  assert.match(fold, /inert=\{!open \|\| undefined\}/);
  assert.match(fold, /<div key=\{frontKey\} className=\{FOLD_ITEM_REVEAL\}>/);
  assert.doesNotMatch(fold, /StepCollapse|bodyMounted/);
  // Only the agents leave a short chain unclipped (it holds Lawexa's answer); the tool chain clips as before.
  assert.match(fold, /clipOnlyToFold = false,/);
  assert.doesNotMatch(chain, /clipOnlyToFold/);
});

test('Stop in both states: the reader’s own turn keeps its Stop; with only agents at work, Send turns into theirs', () => {
  const composer = here('ConversationComposer.tsx');
  // The reader's turn streams: its own Stop, first.
  assert.match(composer, /\{isStreaming && canStop \? \(\s*<PromptInputAction tooltip=\{isCancelling \? 'Cancelling' : 'Stop generating'\}>/);
  // Only the chain: the agents' Stop takes Send's place while the box is empty; a draft brings Send back.
  assert.match(composer, /const stopsAgents = onStopAgents !== null && !\(isStreaming && canStop\) && !hasDraft;/);
  assert.match(composer, /\) : stopsAgents \? \(\s*<PromptInputAction tooltip=\{stoppingAgents \? 'Stopping the agents' : 'Stop the agents'\}>/);
  assert.match(composer, /onClick=\{\(\) => onStopAgents\?\.\(\)\}/);
  // The dock offers it only while agents work, and hands the turn's Stop on as before.
  const dock = here('ChatDock.tsx');
  assert.match(dock, /onStop=\{surface\.stop\}\s*onStopAgents=\{surface\.agents\?\.working \? \(\) => void surface\.stopAgents\(\) : null\}/);
});

test('the rows over the box keep their order and their own collapses; the agents’ line folds in the same way', () => {
  const dock = here('ChatDock.tsx');
  assert.match(
    dock,
    /<ChatRatingSlot[^\n]*\n[\s\S]*?<PlanEndedSlot className="mb-2" \/>\s*\{\/\*[^\n]*\*\/\}\s*<AgentsPill model=\{surface\.agents\} problem=\{surface\.agentsProblem\} \/>\s*\{\/\* The card and the box as one stack/,
  );
  const line = here('agents', 'AgentsPill.tsx');
  assert.match(line, /open \? 'grid-rows-\[1fr\]' : 'grid-rows-\[0fr\]'/);
  assert.match(line, /<div className="overflow-hidden" inert=\{!open\}>/);
  // While it says Lawexa writes, the list draws no working row of its own.
  assert.match(here('MessageList.tsx'), /const showActivity = isStreaming && !agentsLineWrites;/);
  assert.match(here('ConversationScreen.tsx'), /agentsLineWrites=\{agents !== null && !agents\.working\}/);
});

test('only the one-line handoff note folds; an answer with more prose stays above the agents', () => {
  const answer = (content: string) =>
    ({ type: 'single', message: { id: 'msg_9', role: 'assistant', content, timestamp: new Date(0) } }) as unknown as MessageGroup;
  assert.equal(foldsWithAgents(answer('TEST DATA I’ve asked Issue Spotter to check the dates.')), true);
  // A second paragraph, or one long paragraph, is prose the reader must see.
  assert.equal(foldsWithAgents(answer('TEST DATA The lease ends in March.\n\nI’ve asked Issue Spotter to check the dates.')), false);
  assert.equal(foldsWithAgents(answer(`TEST DATA ${'a'.repeat(HANDOFF_NOTE_MAX)}`)), false);
  // A question never folds.
  const question = { type: 'single', message: { id: 'u1', role: 'user', content: 'TEST DATA hi', timestamp: new Date(0) } } as unknown as MessageGroup;
  assert.equal(foldsWithAgents(question), false);
  // Prose kept out of the fold sits above the agents, which fold alone.
  assert.match(here('MessageList.tsx'), /<>\s*\{isAgentReturnLine\(group\) \? null : row\}\s*\{turnEnds\.has\(gi\) \? <AgentRoster messageId=\{turnEnds\.get\(gi\) \?\? null\} \/> : null\}/);
});

test('Lawexa’s return from agents draws no line; other returns, a give-up and a held Stop keep theirs', () => {
  const line = (over: Record<string, unknown>) =>
    ({
      type: 'single',
      message: { id: 'msg_7', role: 'event', serverId: 7, content: 'TEST DATA', timestamp: new Date(0), eventType: 'background_job_result', jobs: [], ...over },
    }) as unknown as MessageGroup;
  const agent = { kind: 'agent_reply', outcome: 'succeeded' };
  const file = { kind: 'file_transcription', outcome: 'succeeded' };
  assert.equal(isAgentReturnLine(line({ jobs: [agent] })), true);
  assert.equal(isAgentReturnLine(line({ jobs: [agent, { ...agent, outcome: 'failed' }] })), true);
  assert.equal(isAgentReturnLine(line({ jobs: [agent, file] })), false);
  assert.equal(isAgentReturnLine(line({ jobs: [file] })), false);
  assert.equal(isAgentReturnLine(line({ jobs: [] })), false);
  assert.equal(isAgentReturnLine(line({ jobs: [agent], stoppedForHeld: true })), false);
  assert.equal(isAgentReturnLine(line({ jobs: [agent], eventType: 'background_job_unanswered' })), false);
});

test('inside the chain the handoff note is Lawexa’s row: its face, the note, who it was sent to, no actions', () => {
  // The steps that only sent the note go with it; a chain that also looked something up stays where it is.
  const step = (name: string, agent: string, result?: string) =>
    ({ id: `t-${agent}`, role: 'tool', toolName: name, toolParameters: { agent }, toolStatus: 'complete', toolResult: result ? { data: { agent_conversation: { agent: { name: result } } } } : undefined }) as never;
  const note = { type: 'single', message: { id: 'msg_2', role: 'assistant', content: 'TEST DATA I’ve asked Issue Spotter.', timestamp: new Date(0) } } as unknown as MessageGroup;
  const question = { type: 'single', message: { id: 'u1', role: 'user', content: 'TEST DATA', timestamp: new Date(0) } } as unknown as MessageGroup;
  const sends = { type: 'tool-chain', messages: [step('message_agent', 'issue-spotter', 'Issue Spotter')] } as unknown as MessageGroup;
  const mixed = { type: 'tool-chain', messages: [step('search_cases', 'x'), step('message_agent', 'issue-spotter')] } as unknown as MessageGroup;
  assert.deepEqual([...sendStepsOfNotes([question, sends, note], new Map([[2, 1]])).entries()], [[2, 1]]);
  assert.equal(sendStepsOfNotes([question, mixed, note], new Map([[2, 1]])).size, 0);
  assert.equal(sendStepsOfNotes([question, note], new Map([[1, 1]])).size, 0);
  // Who it was sent to: the tool's own name for the agent, else the slug's; each once.
  assert.equal(sentToWords([step('message_agent', 'issue-spotter', 'Issue Spotter')] as never), 'Issue Spotter');
  assert.equal(sentToWords([step('message_agent', 'issue-spotter'), step('message_agent', 'case-finder'), step('message_agent', 'issue-spotter')] as never), 'Issue Spotter and Case Finder');
  assert.equal(sentToWords([]), null);
  const row = here('agents', 'HandoffNote.tsx');
  assert.match(row, />\s*L\s*<\/span>/);
  assert.match(row, /Sent to \{sentTo\}/);
  assert.doesNotMatch(row, /Copy|TurnFooter|MessageActions/);
  // The row only once agents sit under it; a note still being written keeps its own row.
  assert.match(here('MessageList.tsx'), /group\.message\.role === 'assistant' && !group\.message\.isStreaming \? \(\s*<HandoffNote/);
});

test('the agents’ summary stays on one line on a phone; the tool chain’s is unchanged', () => {
  const fold = here('tools', 'FoldChain.tsx');
  assert.match(fold, /<span className=\{cn\('text-sm', oneLine && 'min-w-0 truncate'\)\}>\{label\}<\/span>/);
  assert.match(fold, /oneLine && 'shrink-0 whitespace-nowrap'/);
  assert.match(here('agents', 'AgentRoster.tsx'), /clipOnlyToFold\s+oneLine\s/);
  assert.doesNotMatch(here('tools', 'CompactToolChain.tsx'), /oneLine/);
});
