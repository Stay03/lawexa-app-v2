'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { Loader2, Square } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { barLine, barShows, heldRecording, type HeldRecording, type HeldView } from './held-recording';
import { clock } from './recording-model';

/**
 * The bar a recording carries on with when its chat is left (Arthur's option
 * B, 2 December 2026, thread 1819cd6d): "Recording 3:12 · Stop", whenever no
 * chat or Space box shows the recording. Tapping the bar goes back to that
 * chat; Stop finishes it as the box's Stop does, and the recording's card
 * arrives in its chat.
 *
 * On a phone the recorder fills the screen, so it has a Minimise (Arthur,
 * 3 December 2026, thread 19f0b34d): the bar then shows on the recording's own
 * page too, and tapping it opens the screen again.
 *
 * ── IT TAKES ITS OWN ROW ───────────────────────────────────────────────────
 * The bar is a band in the shell's header, under the top bar, so it never
 * covers a page's first lines or the top bar's buttons (Techlead's review of
 * the floating pill, 3 December 2026). On a page whose top bar is solid the
 * header row grows by the band. On a phone page whose top bar is see-through,
 * the content starts `--v2-bar-h` down, and `shell.css` adds the band's height
 * to that while `[data-v2-recording-band]` is in the header.
 */
export function RecordingBar() {
  const current = useSyncExternalStore(heldRecording.subscribe, heldRecording.view, () => NO_VIEW);
  if (!current.held || !barShows(current)) return null;
  return <HeldRecordingBar held={current.held} />;
}

const NO_VIEW: HeldView = { held: null, boxed: false, minimised: false };

/** The bar for one held recording (the page decides whether it shows). */
export function HeldRecordingBar({ held }: { held: HeldRecording }) {
  const { recorder, href } = held;
  const state = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot);
  const live = state.phase === 'live';
  const line = barLine(state.phase, state.paused, state.elapsed, clock);
  return (
    <div
      role="status"
      aria-live="polite"
      data-v2-recording-band=""
      // h-11 is the band's height in shell.css's `--v2-bar-h` rule; change both together.
      className="flex h-11 items-center justify-center border-b border-border bg-background px-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
    >
      <div className="flex items-center gap-1 rounded-full border border-border bg-background py-0.5 pr-0.5 pl-0.5">
        <Link
          href={href}
          // Back to the recording's page, and its phone screen opens again if it was minimised.
          onClick={heldRecording.restore}
          aria-label={`${line}. Go back to the recording`}
          className={cn('flex items-center gap-2.5 rounded-full py-1.5 pr-2 pl-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted/70', FOCUS_RING)}
        >
          <span aria-hidden className="relative flex size-2.5">
            {live && !state.paused ? <span className="absolute inline-flex size-full rounded-full bg-red-500/60 motion-safe:animate-ping" /> : null}
            <span className={cn('relative inline-flex size-2.5 rounded-full', live && !state.paused ? 'bg-red-500' : 'bg-muted-foreground')} />
          </span>
          <span className="tabular-nums">{line}</span>
        </Link>
        {live ? (
          <button
            type="button"
            onClick={() => void recorder.stop()}
            aria-label="Stop and save the recording"
            className={cn('flex h-8 items-center gap-1.5 rounded-full bg-red-600 px-3 text-[13px] font-medium text-white transition-colors hover:bg-red-600/90', FOCUS_RING)}
          >
            <Square aria-hidden className="size-3 fill-current" />
            Stop
          </button>
        ) : (
          <Loader2 aria-hidden className="mx-2 size-4 animate-spin text-muted-foreground motion-reduce:animate-none" />
        )}
      </div>
    </div>
  );
}
