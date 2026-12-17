'use client';

import { useState } from 'react';
import type { ToolMessage } from '@/types/chat';
import { ToolStepItem, ToolStepMarker } from './ToolStepItem';
import { chainSummaryLabel } from './chain-summary';
import { FoldChain } from './FoldChain';

/**
 * CompactToolChain — REDESIGNED (fix round §A7-41) for the shared module design
 * language, preserving the FULL taxonomy: ≤2 steps show all; >2 collapse to a
 * quiet "N tool calls completed" summary + the current step, expandable to the
 * whole list; per-step expand stays owned by {@link ToolStepItem}.
 *
 * THE FIX the owner called out: the show-all / collapse used to be a HARD
 * conditional swap (zero transition). It is now a REAL both-directions animation —
 * the hidden earlier steps stay MOUNTED inside a `grid-template-rows: 0fr↔1fr`
 * region (the compositor-friendly height-auto technique; content height is resolved
 * by the browser, so a variable-height list animates without measuring), with the
 * opacity tweening in lockstep. Reduced motion settles instantly, and the old inline
 * green-check badge is gone in favour of the module's quiet monochrome marker.
 *
 * ── THE STACKING ROUND (owner, July 25) ─────────────────────────────────────
 * Two separate faults, both about steps ARRIVING rather than about the toggle:
 *
 *  1. ONE STRUCTURE FOR EVERY LENGTH. There were two returns — a plain list at ≤2
 *     steps, the summary + collapsed region beyond — so the third call in every
 *     chain replaced one subtree with a different one. Nothing can animate across
 *     that. The three regions below are now always rendered and only their values
 *     change, so 2→3 plays as a fold rather than a redraw.
 *  2. THE CURRENT STEP IS KEYED. Its wrapper had no key, so React reused the same
 *     DOM node forever and the entrance animation — which only runs on mount — fired
 *     once per chain instead of once per step.
 *
 * And one that was not about arrival at all: "· show all" was gated on every step
 * having completed, so it blinked out whenever a new tool started. It is an
 * affordance, not a status.
 */
interface CompactToolChainProps {
  messages: ToolMessage[];
  showSearchResults?: boolean;
  /** The chain is in the chat's last answer: a hand-over of Lawexa's machine shows its full button. */
  inLastAnswer?: boolean;
}

export function CompactToolChain({
  messages,
  showSearchResults = true,
  inLastAnswer = false,
}: CompactToolChainProps) {
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);

  const toggleStep = (messageId: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  };

  // ONE STRUCTURE FOR EVERY LENGTH (owner: "sometimes they don't stack with that
  // clean sleek smooth animation"). There used to be two returns — a plain list for
  // ≤2 steps and the summary + collapsed region for >2 — and crossing that boundary
  // swapped one subtree for a completely different one. React cannot reconcile
  // that, so the third tool call in every chain arrived as a hard structural jump
  // with no animation at all. The regions below are now always the same three, and
  // only their VALUES change with length, so 2→3 plays as the earlier steps folding
  // into the summary rather than as a redraw.
  const earlierMessages = messages.slice(0, -1);
  const currentMessage = messages[messages.length - 1];
  // ≤2 steps stay fully open with no toggle (the approved taxonomy, unchanged);
  // beyond that the earlier steps collapse behind the summary.
  const collapsible = messages.length > 2;

  return (
    <FoldChain
      collapsible={collapsible}
      showAll={showAll}
      onToggle={() => setShowAll((v) => !v)}
      marker={<ToolStepMarker status="success" />}
      label={showAll ? 'Collapse steps' : chainSummaryLabel(messages)}
      earlier={earlierMessages.map((message) => (
        <ToolStepItem
          key={message.id}
          message={message}
          isLast={false}
          isExpanded={expandedSteps.has(message.id)}
          onToggle={() => toggleStep(message.id)}
          showSearchResults={showSearchResults}
          inLastAnswer={inLastAnswer}
        />
      ))}
      frontKey={currentMessage.id}
      front={
        <ToolStepItem
          message={currentMessage}
          isLast
          isExpanded={expandedSteps.has(currentMessage.id)}
          onToggle={() => toggleStep(currentMessage.id)}
          showSearchResults={showSearchResults}
          inLastAnswer={inLastAnswer}
        />
      }
    />
  );
}
