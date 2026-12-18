'use client';

import { useCallback, useState, type CSSProperties, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { chatApi } from '@/lib/api/chat';
import { useAuthStore } from '@/lib/stores/authStore';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { conversationsQueries } from '../../queries';
import { useSidePanel } from '../side-panel/SidePanelContext';
import { FoldChain } from '../tools/FoldChain';
import { formatToolMessage } from '../tools/ToolStepItem';
import type { ChainNode } from './agent-chain';
import { cardStatus, settled, type CardStatus, type CardTone, type StepWords } from './agent-deck';
import { foldLabel, foldsAway, frontAgent, treeOrder, type TreeRow } from './agent-fold';
import { FACE_FILL, levelTone } from './agent-faces';
import { agentInitials } from './agent-roster';
import { useAgentRowsOf, type ChainParent } from './context';
import { agentChainQueries, agentConversationQueries } from './queries';
import { useAgentStream } from './use-agent-stream';
import { useElapsed } from './use-elapsed';

/**
 * AgentRoster: the agents a turn asked, folded like the tool calls (Stay, 17
 * December 2026, thread b69ffd33, on his LawexaD design: "use the brought in
 * but just how the tool calls folds, these agent components should also fold
 * and show the most recent one in front"; "I've asked issue spotter should
 * fold too"; "Remove the helper to issue spotter").
 *
 *  - The turn where Lawexa asked them (`handoff`) is the first item of the
 *    chain, then each agent, each helper a step in under the agent it helps.
 *  - One agent shows in full beside that turn. A second folds them both behind
 *    one line in the tool chain's style ("Asked Issue Spotter · 1 more agent ·
 *    show all"), with the most recent agent in front (agent-fold.ts).
 *  - A row is ONE line (Stay picked option A of the v5 pictures, 17 December
 *    2026, 23:17 UTC): the agent's face, its name, then what it does now, who
 *    it waits on, or how it ended ("Issue Spotter · Waiting on Law Checker"),
 *    in the grey the tool chain's steps use. No box, no tag, no placeholder
 *    lines. Its clock shows while it works; Stop and its own chat are in its
 *    menu. Lawexa's row (HandoffNote) has the same face size, and one hairline
 *    runs through the faces as the tool chain's rail runs through its steps.
 *  - The count and Stop for all of them are on the line over the message box
 *    (AgentsPill), never here.
 *
 * The rows come from the chat's agent chain, which every reader of the chat
 * reads and the server pushes changes of (agents/context.tsx). In an agent's
 * own panel (`parent`), the chain lists the agents that agent asked, with no
 * handoff.
 */
export function AgentRoster({
  messageId,
  parent,
  handoff,
  handoffNote = null,
}: {
  messageId: number | null;
  parent?: ChainParent;
  /** The turn that asked the agents; it folds with them. */
  handoff?: ReactNode;
  /** The same turn as Lawexa's row in the chain (HandoffNote), drawn once agents sit under it. */
  handoffNote?: ReactNode;
}) {
  const held = useAgentRowsOf(messageId, parent);
  const chatId = held?.conversationId ?? null;
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);

  // A streamed turn ended (replied, stopped, or failed): the chain moves the row on, and the jobs move on too.
  const onTurnEnd = useCallback(() => {
    if (!chatId) return;
    void queryClient.invalidateQueries({ queryKey: [...agentChainQueries.all(), chatId] });
    void queryClient.invalidateQueries({ queryKey: [...agentConversationQueries.all(), chatId] });
    void queryClient.invalidateQueries({ queryKey: conversationsQueries.backgroundJobsOf(chatId) });
  }, [queryClient, chatId]);

  const rows = chatId ? (held?.rows ?? NO_ROWS) : NO_ROWS;
  if (rows.length === 0 && !handoff) return null;

  const withHandoff = Boolean(handoff);
  // In the chat the asking turn counts, folded in or kept above with its prose; an agent's panel has none.
  const collapsible = foldsAway(rows, parent === undefined);
  // Short, or opened by the reader: every item in its own order. Folded: the most recent agent in front.
  const front = collapsible && !showAll ? frontAgent(rows) : null;
  const tree = treeOrder(rows);
  const folded = tree.filter((row) => row.node.conversationId !== front?.node.conversationId);
  const askedBy = parent?.name ?? 'Lawexa';
  // Every row in view, top to bottom: one hairline through their faces. Folded, the summary keeps its own; a
  // handoff drawn as plain chat (no note row) gets none.
  const railed = !front && rows.length > 0 && (!handoff || handoffNote !== null);

  return (
    <section aria-label={rows.length ? `Agents ${askedBy} asked` : undefined} className="relative">
      {railed ? <span aria-hidden className="bg-border absolute top-3 bottom-3 left-[11.5px] w-px" /> : null}
      <FoldChain
        collapsible={collapsible}
        showAll={showAll}
        onToggle={() => setShowAll((open) => !open)}
        marker={<FoldFaces withHandoff={withHandoff} rows={front ? folded : tree} />}
        label={showAll ? 'Collapse agents' : foldLabel(rows)}
        railClassName="left-[11.5px] top-6"
        buttonClassName="gap-3"
        clipOnlyToFold
        oneLine
        earlier={
          <div className={cn('flex flex-col gap-3.5', front && 'pb-3.5')}>
            {handoff ? <div key="handoff">{rows.length > 0 && handoffNote ? handoffNote : handoff}</div> : null}
            {folded.map((row) => (
              <AgentRow key={row.node.conversationId} row={row} onTurnEnd={onTurnEnd} />
            ))}
          </div>
        }
        frontKey={front?.node.conversationId ?? 'none'}
        front={front ? <AgentRow row={front} onTurnEnd={onTurnEnd} /> : null}
      />
    </section>
  );
}

const NO_ROWS: readonly ChainNode[] = [];

/** Lookups in the row's words, from the transcript's own wording. */
const wordsOf: StepWords = (step) => formatToolMessage(step.name, step.parameters, step.done);

/** The summary's mark: small faces of what folds behind it, Lawexa's own first. */
function FoldFaces({ withHandoff, rows }: { withHandoff: boolean; rows: readonly TreeRow[] }) {
  const faces = rows.slice(0, withHandoff ? 2 : 3);
  return (
    <span aria-hidden className="flex w-6 shrink-0 justify-center">
      {withHandoff ? (
        <span className="bg-background ring-background relative z-30 size-3.5 rounded-full ring-2 inset-ring-[1.5px] inset-ring-primary" />
      ) : null}
      {faces.map((row, index) => (
        <span
          key={row.node.conversationId}
          style={{ zIndex: 20 - index }}
          className={cn(
            'ring-background relative size-3.5 rounded-full ring-2',
            (withHandoff || index > 0) && '-ml-1',
            FACE_FILL[levelTone(row.level)],
          )}
        />
      ))}
    </span>
  );
}

/**
 * One agent on one line: face, name, its status, its clock while it works, its menu. A helper sits a step in under
 * the agent it helps. On a phone the status ends in an ellipsis rather than wrap.
 */
function AgentRow({ row, onTurnEnd }: { row: TreeRow; onTurnEnd: () => void }) {
  const { node, level } = row;
  const top = level === 0;
  return (
    <div
      className="group/agent grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-3 ml-[calc(var(--agent-step)*1.625rem)] sm:ml-[calc(var(--agent-step)*2.25rem)]"
      style={{ '--agent-step': Math.min(level, 2) } as CSSProperties}
    >
      <span
        aria-hidden
        className={cn('relative z-10 flex size-6 items-center justify-center rounded-full text-[9.5px] leading-none font-bold', FACE_FILL[levelTone(level)])}
      >
        {agentInitials(node.name)}
      </span>
      <div className="flex h-6 min-w-0 items-center gap-2">
        <span className="max-w-[60%] shrink-0 truncate text-[15px] font-semibold">{node.name}</span>
        <span aria-hidden className="text-border shrink-0">
          ·
        </span>
        <StatusOf node={node} onTurnEnd={onTurnEnd} top={top}>
          {(status) => <RowLine status={status} />}
        </StatusOf>
        {top && !settled(node) ? <RowClock calledAt={node.calledAt} /> : null}
        <AgentMenu node={node} />
      </div>
    </div>
  );
}

function RowClock({ calledAt }: { calledAt: string | null }) {
  const at = calledAt ? Date.parse(calledAt) : Number.NaN;
  const elapsed = useElapsed(Number.isFinite(at) ? at : null);
  return elapsed ? <span className="text-muted-foreground/70 shrink-0 text-xs tabular-nums">{elapsed}</span> : null;
}

/**
 * A row's status: from the agent's own stream while it runs, else from its state. One component whatever the
 * state, so the row under it stays the same element as its agent starts, waits and replies.
 */
function StatusOf({
  node,
  onTurnEnd,
  top,
  children,
}: {
  node: ChainNode;
  onTurnEnd: () => void;
  top: boolean;
  children: (status: CardStatus) => ReactNode;
}) {
  const running = node.executionId && node.state === 'running' ? node.executionId : null;
  const live = useAgentStream(running, onTurnEnd, { conversationId: node.conversationId, parentConversationId: node.parentConversationId ?? null });
  const status = cardStatus(node, running ? { steps: live.steps, writing: live.text.length > 0 } : null, wordsOf, top);
  return <>{children(status)}</>;
}

/** The status's ink by tone: the tool chain's grey, red only when the agent failed. */
const LINE_INK: Record<CardTone, string> = {
  working: 'text-muted-foreground',
  waiting: 'text-muted-foreground',
  done: 'text-muted-foreground',
  quiet: 'text-muted-foreground',
  failed: 'text-destructive',
};

/**
 * The status, on the name's line. While it works, the lookup's action reads as a tool step's action does
 * (medium, foreground) and the rest stays grey. A new status fades in over the old, so a change reads as a change.
 */
function RowLine({ status }: { status: CardStatus }) {
  const lead = status.lead;
  return (
    <span
      key={status.words}
      className={cn(
        'min-w-0 flex-1 truncate text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200',
        LINE_INK[status.tone],
      )}
    >
      {lead ? <span className="text-foreground font-medium">{lead}</span> : null}
      {lead ? status.words.slice(lead.length) : status.words}
    </span>
  );
}

/**
 * The row's menu: the agent's own chat, and Stop while it works (for a reader the server lets stop it,
 * `POST /api/chat/stream/{execution_id}/cancel`: the call settles as stopped and its asker is woken). On a
 * computer the button shows when the pointer is on the row; a phone has no hover, so it always shows there.
 */
function AgentMenu({ node }: { node: ChainNode }) {
  const panel = useSidePanel();
  const [stopping, setStopping] = useState<string | null>(null);
  const canOpen = panel?.shows('agent') === true;
  const executionId = node.canStop ? node.executionId : null;
  if (!canOpen && !executionId) return null;
  const stop = (id: string) => {
    const token = useAuthStore.getState().token;
    if (!token || stopping === id) return;
    setStopping(id);
    void chatApi.cancelStream(id, token);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${node.name}: more`}
          className={cn(
            'v2-interactive text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground -my-0.5 ml-auto flex size-7 shrink-0 items-center justify-center rounded-md',
            '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/agent:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:data-[state=open]:opacity-100',
            FOCUS_RING,
          )}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {canOpen && panel ? (
          <DropdownMenuItem onSelect={() => panel.open({ kind: 'agent', id: node.conversationId })}>Open its chat</DropdownMenuItem>
        ) : null}
        {executionId ? (
          <DropdownMenuItem variant="destructive" disabled={stopping === executionId} onSelect={() => stop(executionId)}>
            {stopping === executionId ? 'Stopping…' : 'Stop this agent'}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
