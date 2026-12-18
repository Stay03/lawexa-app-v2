import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AgentConversation, AgentLatestCall } from '@/types/agent-conversations';
import type { ApiMessage } from '@/types/chat';
import { transformApiMessages } from '@/lib/utils/transform-api-messages';
import type { EngineMessage } from '@/v2/runtime/chat-engine/types';
import { groupMessages, turnEndPlaces } from '../message-groups';
import { savedIdOf } from '../reply-target';
import {
  AGENT_ROW_WORDS,
  agentInitials,
  agentRow,
  agentRowState,
  agentRowsByMessage,
  agentsWorking,
  liveWindowText,
} from './agent-roster';

/* C1 (Stay, 12 November 2026, 17:47Z): each agent Lawexa messaged is a row
 * after the turn that called it, for every reader of the chat, with its
 * state, its own Stop while it works, and its words streaming in. The rows
 * come from the chat's list of agent conversations and each entry's
 * `latest_call` (Backend, 12 November 2026). TEST DATA only. */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
const here = (...parts: string[]) => read('v2', 'features', 'conversations', 'conversation', ...parts);

const SPOTTER = { id: 231, name: 'Issue Spotter', slug: 'issue-spotter' };
const EXPERT = { id: 229, name: 'Expert', slug: 'expert' };
const SPOTTER_CHAT = '7e1a0000-0000-4000-8000-000000000001';
const EXPERT_CHAT = '8f2b0000-0000-4000-8000-000000000002';

const PREVIEW = '**ISSUES ARISING — TENANT**\n*Assumed framework: Lagos…';
const REPLY = { message_id: 9123, preview: PREVIEW, created_at: '2026-11-12T09:14:00+00:00' };

const call = (patch: Partial<AgentLatestCall> = {}): AgentLatestCall => ({
  state: 'working',
  failure: null,
  called_by_message_id: 81240,
  called_at: '2026-11-12T09:12:03+00:00',
  reply: null,
  ...patch,
});

type Called = AgentConversation & { latest_call: AgentLatestCall };

const entry = (patch: Partial<AgentConversation> = {}, latest: Partial<AgentLatestCall> = {}): Called => ({
  id: SPOTTER_CHAT,
  parent_conversation_id: 'c0000000-0000-4000-8000-000000000001',
  agent: SPOTTER,
  title: 'TEST DATA tenancy issues',
  depth: 1,
  status: 'running',
  execution_id: 'exec-1',
  stream_url: '/api/chat/stream/exec-1',
  started_by_message_id: 81234,
  last_reply: null,
  messages_count: 1,
  can_send: true,
  created_at: '2026-11-12T09:12:03+00:00',
  last_message_at: null,
  latest_call: call(latest),
  ...patch,
} as Called);

/** Its turn ended: the entry is idle. */
const IDLE = { status: 'idle', execution_id: null, stream_url: null } as const;

test('an agent row reads Writing, Replied, Stopped or Couldn’t reply from its newest call', () => {
  assert.equal(agentRowState(call()), 'writing');
  assert.equal(agentRowState(call({ state: 'replied' })), 'replied');
  assert.equal(agentRowState(call({ state: 'failed', failure: 'stopped' })), 'stopped');
  for (const failure of ['no_reply', 'error', 'gone', 'wake_abandoned', 'stalled'] as const) {
    assert.equal(agentRowState(call({ state: 'failed', failure })), 'failed', failure);
  }
  // No reason sent: never guessed as Stopped (techlead, 12 November 2026).
  assert.equal(agentRowState(call({ state: 'failed', failure: null })), 'failed');
  // An older "Stop waiting": the chat stopped following.
  assert.equal(agentRowState(call({ state: 'cancelled' })), 'unfollowed');

  assert.equal(AGENT_ROW_WORDS.writing, 'Writing');
  assert.equal(AGENT_ROW_WORDS.replied, 'Replied');
  assert.equal(AGENT_ROW_WORDS.stopped, 'Stopped');
  assert.equal(AGENT_ROW_WORDS.failed, 'Couldn’t reply. Lawexa carried on without it');
  // The words are words: no typing dots anywhere.
  for (const words of Object.values(AGENT_ROW_WORDS)) assert.doesNotMatch(words, /…|\.\.\./);
});

test('a row shows the agent’s initials', () => {
  assert.equal(agentInitials('Issue Spotter'), 'IS');
  assert.equal(agentInitials('Expert'), 'EX');
  assert.equal(agentInitials('Lite'), 'LI');
  assert.equal(agentInitials('a fresh Lawexa'), 'LA');
  assert.equal(agentInitials('Contract Drafting Assistant'), 'CD');
  assert.equal(agentInitials('  '), '?');
});

test('a writing agent streams its turn, and Stop shows only to a reader the server lets stop it', () => {
  assert.deepEqual(agentRow(entry()), {
    conversationId: SPOTTER_CHAT,
    name: 'Issue Spotter',
    state: 'writing',
    executionId: 'exec-1',
    canStop: true,
    replyStart: null,
    replyMessageId: null,
  });
  // `can_send` false (a Space Viewer, a member the server does not let stop it): the words still stream, Stop does not show.
  const watcher = agentRow(entry({ can_send: false }));
  assert.equal(watcher.executionId, 'exec-1');
  assert.equal(watcher.canStop, false);
  // Working, but its turn not running (between two reads): the state alone, no stream, no Stop.
  const between = agentRow(entry(IDLE));
  assert.equal(between.state, 'writing');
  assert.equal(between.executionId, null);
  assert.equal(between.canStop, false);
});

test('the stream ends with the call: an ended call never streams or offers Stop, whatever the turn still says', () => {
  for (const ended of [
    { state: 'replied', reply: REPLY },
    { state: 'failed', failure: 'stopped' },
    { state: 'failed', failure: 'error' },
    { state: 'cancelled' },
  ] as const) {
    const row = agentRow(entry({}, ended));
    assert.equal(row.executionId, null, ended.state);
    assert.equal(row.canStop, false, ended.state);
  }
});

test('a replied row keeps the start of this call’s reply as plain words; a stopped one shows none', () => {
  const row = agentRow(entry(IDLE, { state: 'replied', reply: REPLY }));
  assert.equal(row.state, 'replied');
  assert.equal(row.replyStart, 'ISSUES ARISING — TENANT Assumed framework: Lagos…');
  // Never an earlier call's reply (`last_reply`): a stopped call shows none.
  const stopped = agentRow(entry({ ...IDLE, last_reply: REPLY }, { state: 'failed', failure: 'stopped' }));
  assert.equal(stopped.replyStart, null);
  assert.equal(agentRow(entry({ ...IDLE, last_reply: REPLY }, { state: 'replied', reply: null })).replyStart, null);
});

test('two agents at once are two rows after the turn that called them, in the list’s order', () => {
  const byMessage = agentRowsByMessage([
    entry(),
    entry({ id: EXPERT_CHAT, agent: EXPERT, execution_id: 'exec-3', can_send: false }),
    // Called again in a later turn: the row moves to that turn, not the first call's.
    entry({ id: 'again', ...IDLE }, { state: 'replied', reply: REPLY, called_by_message_id: 81300 }),
    // Its calling message deleted, or never called: no turn to sit after.
    entry({ id: 'orphan' }, { called_by_message_id: null }),
    { ...entry({ id: 'uncalled', ...IDLE }), latest_call: null },
  ]);
  assert.deepEqual([...byMessage.keys()], [81240, 81300]);
  assert.deepEqual(
    byMessage.get(81240)?.map((row) => [row.name, row.state, row.executionId, row.canStop]),
    [
      ['Issue Spotter', 'writing', 'exec-1', true],
      ['Expert', 'writing', 'exec-3', false],
    ],
  );
});

test('the live window shows the words, never a tool call the model writes as text', () => {
  // The C1 stack pictures (12 November 2026): Expert's window showed "<tool" as its next step began.
  assert.equal(liveWindowText('I will look around this Space first. <tool'), 'I will look around this Space first.');
  assert.equal(liveWindowText('Looking now. <tool_call>{"name": "list_space"}</tool_call> and more'), 'Looking now.');
  assert.equal(liveWindowText('**Issue 1.** The notice <'), 'Issue 1. The notice');
  // A comparison sign in the words stays.
  assert.equal(liveWindowText('Rent < 2 years is periodic'), 'Rent < 2 years is periodic');
  // Round 9, version 1 (Stay, 25 November 2026): the deck shows a status line, never the agent's words; it only
  // asks whether they have started.
  const deck = here('agents', 'AgentRoster.tsx');
  assert.match(deck, /writing: live\.text\.length > 0/);
  assert.doesNotMatch(deck, /\{live\.text\}|liveWindowText/);
});

test('the list is read again on a beat only while an agent works, for a reader who did not ask', () => {
  assert.equal(agentsWorking([entry()]), true);
  assert.equal(agentsWorking([entry(IDLE, { state: 'replied', reply: REPLY }), { latest_call: null }]), false);
  assert.equal(agentsWorking([]), false);
  const queries = here('agents', 'queries.ts');
  assert.match(queries, /!stopsPolling\(query\.state\.error\) && agentsWorking\(query\.state\.data \?\? \[\]\) \? BACKGROUND_JOBS_POLL_MS : false,/);
  // A notification about the chat re-reads its agents too.
  const spine = read('v2', 'runtime', 'realtime', 'spine.tsx');
  assert.match(spine, /queryKey: \[\.\.\.agentConversationQueries\.all\(\), conversationId\]/);
});

const iso = (minutes: number) => new Date(Date.parse('2026-11-12T09:00:00Z') + minutes * 60_000).toISOString();
const message = (id: number, role: ApiMessage['role'], content: string, metadata: ApiMessage['metadata'] = {}): ApiMessage => ({
  id,
  conversation_id: 'conv-1',
  agent_id: null,
  role,
  content,
  metadata,
  created_at: iso(id),
});

test('the agents’ rows go after the answer of the turn that called them, before Lawexa’s return', () => {
  const rows = transformApiMessages(
    [
      message(1, 'user', 'TEST DATA. Ask Issue Spotter about the lease.'),
      message(2, 'assistant', 'TEST DATA. I’ve asked Issue Spotter.'),
      message(3, 'user', 'Background work you started earlier in this chat has ended: …', {
        type: 'background_job_result',
        background_jobs: [{ job_id: 'job-1', kind: 'agent_reply', outcome: 'succeeded' }],
      }),
      message(4, 'assistant', 'TEST DATA. Issue Spotter found three issues.'),
      message(5, 'user', 'TEST DATA. Thanks.'),
    ],
    { events: true },
  ) as EngineMessage[];
  const groups = groupMessages(rows);
  const places = turnEndPlaces(groups, savedIdOf);
  // Question 1's turn ends at its answer (group 1). The return (3) starts the
  // turn it wakes, ending at that turn's answer (group 3). Question 5's ends at
  // itself (nothing after it yet).
  assert.deepEqual([...places.entries()], [
    [1, 1],
    [3, 3],
    [4, 5],
  ]);

  // While the woken turn has written nothing yet, its calls sit right after the return line.
  const waking = groupMessages(rows.slice(0, 3));
  assert.deepEqual([...turnEndPlaces(waking, savedIdOf).entries()], [
    [1, 1],
    [2, 3],
  ]);

  // A question not saved yet has no place: no agent was called from it.
  const unsaved = groupMessages([{ ...rows[0], id: 'local-1', savedId: undefined } as EngineMessage]);
  assert.equal(turnEndPlaces(unsaved, () => null).size, 0);

  const list = here('MessageList.tsx');
  assert.match(list, /const turnEnds = useMemo\(\(\) => turnEndPlaces\(groups, savedIdOf\), \[groups\]\);/);
  // The turn's answer folds with the agents it asked, as their chain's first item (Stay, 17 December 2026); a turn
  // not answered yet keeps its question where it is, with the agents after it.
  assert.match(list, /\{heldForNote \? null : turnEnds\.has\(gi\) && foldsWithAgents\(group\) \? \(\s*<AgentRoster messageId=\{turnEnds\.get\(gi\) \?\? null\} handoff=\{handoff\} handoffNote=\{note\} \/>/);
  assert.match(list, /\{isAgentReturnLine\(group\) \? null : row\}\s*\{turnEnds\.has\(gi\) \? <AgentRoster messageId=\{turnEnds\.get\(gi\) \?\? null\} \/> : null\}/);
});

test('an agent Lawexa calls again from its return has a row after the woken turn, never none', () => {
  // The C1 stack run (12 November 2026): after Expert was stopped, Lawexa's
  // woken turn called Expert again, so latest_call named the return's id.
  const rows = transformApiMessages(
    [
      message(1, 'user', 'TEST DATA. Ask Expert about the quit notice.'),
      message(2, 'assistant', 'TEST DATA. I’ve asked Expert.'),
      message(3, 'user', 'Background work you started earlier in this chat has ended: …', {
        type: 'background_job_result',
        background_jobs: [{ job_id: 'job-1', kind: 'agent_reply', outcome: 'failed' }],
      }),
      message(4, 'assistant', 'TEST DATA. Expert was stopped, so I have asked it again.'),
    ],
    { events: true },
  ) as EngineMessage[];
  const places = turnEndPlaces(groupMessages(rows), savedIdOf);
  const again = agentRowsByMessage([entry({ id: EXPERT_CHAT, agent: EXPERT }, { called_by_message_id: 3 })]);
  const placed = [...places.values()].filter((id) => again.has(id));
  assert.deepEqual(placed, [3]);
  assert.equal([...places.entries()].find(([, id]) => id === 3)?.[0], 3);
});

test('every reader of the chat sees the rows: they come from the chat’s agent chain, never the reader’s own jobs', () => {
  // Chain view (25 November 2026): the rows read the chat's agent chain, which every reader reads.
  const roster = here('agents', 'AgentRoster.tsx');
  assert.match(roster, /const held = useAgentRowsOf\(messageId, parent\);/);
  assert.doesNotMatch(roster, /useBackgroundJobsOf|background_jobs/);
  const controller = here('useConversationController.ts');
  assert.match(controller, /const readsAgentChain = detailData !== null && !isConfidential && !isGoneOnServer;/);
  assert.match(
    controller,
    /if \(ended && readsAgentChain && !agentChainRefused\) \{\s*void queryClient\.invalidateQueries\(\{ queryKey: \[\.\.\.agentChainQueries\.all\(\), conversationId\] \}\);/,
  );
  assert.match(here('ConversationScreen.tsx'), /<AgentChainProvider conversationId=\{conversationId\} chain=\{controller\.agentChain\}>/);
});

test('Stop ends the agent’s turn, never just the chat’s waiting; the row streams from the turn’s own stream', () => {
  const roster = here('agents', 'AgentRoster.tsx');
  assert.match(roster, /const executionId = node\.canStop \? node\.executionId : null;/);
  assert.match(roster, /void chatApi\.cancelStream\(id, token\);/);
  assert.doesNotMatch(roster, /cancelBackgroundJob|backgroundJobsApi|\.cancel\(job/);
  // One stream per running turn, from the reader the side panel uses; its end re-reads the list and the jobs. One
  // status component whatever the agent's state, so its card stays one element from slide out to tuck (frame
  // samples, 26 November 2026: a card that swapped components mounted again and slid out a second time).
  assert.match(roster, /const running = node\.executionId && node\.state === 'running' \? node\.executionId : null;\s*const live = useAgentStream\(running, onTurnEnd, \{ conversationId: node\.conversationId, parentConversationId: node\.parentConversationId \?\? null \}\);/);
  assert.doesNotMatch(roster, /function LiveStatus|<LiveStatus/);
  const stream = here('agents', 'use-agent-stream.ts');
  assert.match(stream, /export function useAgentStream\(executionId: string \| null, onEnd: \(\) => void, lineage: AgentLineage \| null = null\): AgentLiveTurn \{/);
  assert.match(stream, /useEffect\(\(\) => \{\s*if \(!executionId\) return;/);
  assert.match(roster, /queryKey: \[\.\.\.agentChainQueries\.all\(\), chatId\]/);
  assert.match(roster, /queryKey: \[\.\.\.agentConversationQueries\.all\(\), chatId\]/);
  assert.match(roster, /queryKey: conversationsQueries\.backgroundJobsOf\(chatId\)/);
  // No dots and no "is typing": a card's line is a status, and it changes in place.
  assert.doesNotMatch(roster, /is writing|typing|…<|\.\.\.</);
  // Its menu opens its own chat, and stops it while it works.
  assert.match(roster, />Open its chat</);
  assert.match(roster, /'Stop this agent'/);

  // The return line no longer carries preview cards: the rows show the replies.
  assert.doesNotMatch(here('rows', 'EventLineRow.tsx'), /AgentReplyRows|agentReplies/);
});

test('the side panel streams the agent’s reply, with Stop in its write box', () => {
  const panel = here('agents', 'AgentConversationPanel.tsx');
  assert.match(panel, /\{running \? <LiveTurn key=\{running\} executionId=\{running\} agentName=\{agentName\} onEnd=\{refresh\} lineage=\{\{ conversationId, parentConversationId: parentId \}\} \/> : null\}/);
  assert.match(panel, /aria-label=\{`Stop \$\{conversation\.agent\.name\}`\}/);
  assert.match(panel, /void chatApi\.cancelStream\(running, token\);/);
});

test('one stream per running turn, shared by its row and its panel', () => {
  // Review of 60ef98b8: each card, popover and panel opened its own stream (15 for five agents with helpers).
  const stream = here('agents', 'use-agent-stream.ts');
  assert.match(stream, /const turns = new Map<string, SharedTurn>\(\);/);
  assert.match(stream, /useSyncExternalStore\(/);
  assert.match(stream, /turn\.onEnds\.set\(onEnd, \(turn\.onEnds\.get\(onEnd\) \?\? 0\) \+ 1\);/);
});

test('no "Ask again" while the chain is open: a new turn then would run beside the agents (Techlead, CH3 run 3, 26 November 2026)', () => {
  const controller = here('useConversationController.ts');
  assert.match(controller, /const chainOpen = agentChain\?\.chain_open === true;/);
  assert.match(controller, /const canRegenerate =\s*isOwner &&\s*!isStreaming &&\s*!chainOpen &&/);
  // The chain is read before it is used, and "Ask again" is drawn only from canRegenerate.
  assert.ok(controller.indexOf('const agentChain = ') < controller.indexOf('const chainOpen = '));
  assert.match(here('rows', 'AssistantMessageRow.tsx'), /showRegenerate=\{isLast && canRegenerate\}/);
});

test('the agents fold like the tool calls, with the most recent in front (Stay, 17 December 2026, thread b69ffd33)', () => {
  const deck = here('agents', 'AgentRoster.tsx');
  // The tool chain's own fold, lifted as it was: one structure, earlier items kept mounted, the front keyed.
  assert.match(deck, /<FoldChain[\s\S]*?collapsible=\{collapsible\}[\s\S]*?label=\{showAll \? 'Collapse agents' : foldLabel\(rows\)\}/);
  assert.match(deck, /const collapsible = foldsAway\(rows, parent === undefined\);/);
  assert.match(deck, /const front = collapsible && !showAll \? frontAgent\(rows\) : null;/);
  // The turn that asked them is the chain's first item.
  assert.match(deck, /\{handoff \? <div key="handoff">\{rows\.length > 0 && handoffNote \? handoffNote : handoff\}<\/div> : null\}/);
  // A row is one line (option A, Stay 17 December 2026 23:17 UTC): face, name, status, its clock while it works,
  // its menu. No "Agent" tag ("Remove that agent tag"), no box, no placeholder lines, no green.
  assert.match(deck, /<div className="flex h-6 min-w-0 items-center gap-2">[\s\S]*?\{node\.name\}[\s\S]*?<RowLine status=\{status\} \/>/);
  assert.doesNotMatch(deck, />Agent<|Helper to|DRAFT_LINES|animate-pulse|emerald|rounded-xl border/);
  assert.match(deck, /'min-w-0 flex-1 truncate text-sm/);
  // Lawexa's row and the agents' share one face size.
  assert.match(deck, /flex size-6 items-center justify-center rounded-full text-\[9\.5px\] leading-none font-bold/);
  assert.match(here('agents', 'HandoffNote.tsx'), /flex size-6 items-center justify-center rounded-full text-\[9\.5px\] leading-none font-bold/);
  assert.match(deck, /\{top && !settled\(node\) \? <RowClock calledAt=\{node\.calledAt\} \/> : null\}/);
  // The menu button shows on hover where there is hover, and always on a phone.
  assert.match(deck, /\[@media\(hover:hover\)\]:opacity-0 \[@media\(hover:hover\)\]:group-hover\/agent:opacity-100/);
  // No popover, no fold line of its own, no Lawexa line with a Stop: all gone with the old deck.
  assert.doesNotMatch(deck, /Popover|FoldedDeck|deck\.css|v2-deck/);
});
