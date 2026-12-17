'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { FACE_FILL, levelTone } from './agent-faces';
import type { AgentsPillModel } from './agents-pill';
import { useElapsed } from './use-elapsed';

/**
 * The line over the message box while the chat's agents work: their faces,
 * "2 agents working" or "Lawexa is writing your answer", and a clock from the
 * first call (Stay's LawexaD design, 17 December 2026). The box's Send turns
 * into Stop meanwhile (ConversationComposer's `onStopAgents`). It opens and
 * closes in a grid collapse, keeping its last words while it closes.
 */
export function AgentsPill({ model, problem }: { model: AgentsPillModel | null; problem: string | null }) {
  // The words stay while the row closes, so it never empties before it folds.
  const [last, setLast] = useState(model);
  if (model !== null && model !== last) setLast(model);
  const shown = model ?? last;
  const open = model !== null;
  const elapsed = useElapsed(open ? (shown?.startedAt ?? null) : null);

  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className="overflow-hidden" inert={!open}>
        <div
          className={cn(
            'flex justify-center pt-0.5 pb-3 transition-opacity duration-200 ease-out motion-reduce:transition-none',
            open ? 'opacity-100' : 'opacity-0',
          )}
        >
          {shown ? (
            <div
              className="bg-background flex max-w-full items-center gap-2.5 rounded-full border py-1.5 pr-3.5 pl-2 text-[13px] font-semibold shadow-xs"
            >
              <span aria-hidden className="flex shrink-0">
                {shown.levels.slice(0, 3).map((level, index) => (
                  <span
                    // The faces are a picture of the agents, in their order.
                    key={index}
                    className={cn('ring-background size-[22px] rounded-full ring-2', index > 0 && '-ml-2', FACE_FILL[levelTone(level)])}
                  />
                ))}
              </span>
              <span role="status" className="min-w-0 truncate">
                {problem ?? shown.line}
              </span>
              {/* The clock is not read out: it would speak every second. */}
              {elapsed ? <span aria-hidden className="text-muted-foreground shrink-0 font-mono text-xs font-normal tabular-nums">{elapsed}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
