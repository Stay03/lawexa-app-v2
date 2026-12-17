'use client';

import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * FoldChain: the fold the tool chain has had since its stacking round (owner,
 * July 25), lifted out of CompactToolChain as it was so the agents fold the
 * same way (Stay, 17 December 2026, thread b69ffd33: "these agent components
 * should also fold and show the most recent one in front").
 *
 * ONE STRUCTURE FOR EVERY LENGTH. The summary, the earlier items and the front
 * item are always the same three regions and only their values change, so a
 * chain growing past the fold plays as the earlier items folding into the
 * summary rather than as a redraw (there used to be two returns, and crossing
 * between them swapped one subtree for another, which cannot animate).
 *
 * The earlier items stay MOUNTED inside a `grid-template-rows: 0fr↔1fr`
 * region (the browser resolves the height, so a list of any height animates
 * without measuring), with the opacity tweening in lockstep; closing animates
 * as opening does. Reduced motion settles at once.
 *
 * THE FRONT ITEM IS KEYED. Without a key its wrapper is the same DOM node
 * forever and its entrance, which only plays on mount, fired once per chain
 * instead of once per item.
 *
 * "· show all" is an affordance, not a status: it shows whenever the chain is
 * folded, whatever the front item is doing (it once blinked out each time a
 * new tool started).
 */

/** The fresh-item entrance: a soft fade and rise, reduced-motion-guarded. */
export const FOLD_ITEM_REVEAL =
  'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-300 motion-safe:fill-mode-both';

export function FoldChain({
  collapsible,
  showAll,
  onToggle,
  marker,
  label,
  earlier,
  front,
  frontKey,
  railClassName = 'left-[9px] top-6',
  buttonClassName = 'gap-2',
  clipOnlyToFold = false,
  oneLine = false,
}: {
  /** Long enough to fold: the summary shows and the earlier items fold behind it. */
  collapsible: boolean;
  /** The reader opened the folded items. */
  showAll: boolean;
  onToggle: () => void;
  /** The summary's own mark, on the rail's line. */
  marker: ReactNode;
  label: ReactNode;
  earlier: ReactNode;
  /** The newest item, always in view; none while the reader has every item open in its own order. */
  front: ReactNode;
  frontKey: string | number;
  /** Where the hairline from the summary's mark down to the front item runs. */
  railClassName?: string;
  buttonClassName?: string;
  /**
   * Leave the earlier items unclipped while the chain is too short to fold. The agents' chain holds Lawexa's
   * answer, whose own hover bar, focus rings and wide tables must not be cut at its edges for a fold that is
   * not there. The tool chain clips always, as it always has.
   */
  clipOnlyToFold?: boolean;
  /**
   * Keep the summary on one line: the label ends in an ellipsis and "· show all" and the chevron never wrap. The
   * agents' summary names agents and can run long on a phone (Techlead, 17 December 2026); the tool chain's is
   * unchanged.
   */
  oneLine?: boolean;
}) {
  const open = !collapsible || showAll;
  return (
    <div className="flex flex-col">
      {/* Summary / Collapse toggle: a pseudo-item (its mark and a hairline down to the item below), so it lines up
          with the items' rail. */}
      {collapsible && (
        <div className={cn('relative pb-1', FOLD_ITEM_REVEAL)}>
          <span className={cn('bg-border absolute bottom-0 w-px', railClassName)} aria-hidden />
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={showAll}
            className={cn(
              'v2-interactive text-muted-foreground hover:text-foreground -mx-1.5 flex min-h-8 items-center rounded-md px-1.5 py-0.5 text-left transition-colors',
              oneLine && 'max-w-full min-w-0',
              buttonClassName,
            )}
          >
            {marker}
            <span className={cn('text-sm', oneLine && 'min-w-0 truncate')}>{label}</span>
            {!showAll && (
              <span className={cn('text-muted-foreground/60 text-[11px]', oneLine && 'shrink-0 whitespace-nowrap')}>
                · show all
              </span>
            )}
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none',
                showAll && 'rotate-180',
              )}
            />
          </button>
        </div>
      )}

      {/* Earlier items: height 0fr↔1fr both ways, staying mounted so the collapse animates too. Open and not
          toggleable while the chain is short; that is what makes the step past the fold an animated fold. */}
      <div
        className={cn(
          'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className={cn(!(clipOnlyToFold && !collapsible) && 'overflow-hidden')}>
          <div
            inert={!open || undefined}
            className={cn(
              'flex flex-col transition-opacity duration-200 ease-out motion-reduce:transition-none',
              open ? 'opacity-100' : 'opacity-0',
            )}
          >
            {earlier}
          </div>
        </div>
      </div>

      {/* The front item: always visible, entering softly, keyed so each new one is a new element. */}
      {front ? (
        <div key={frontKey} className={FOLD_ITEM_REVEAL}>
          {front}
        </div>
      ) : null}
    </div>
  );
}
