import type { RecorderController, RecorderPhase } from './recorder-controller';

/**
 * The recording that carries on across pages (Arthur's option B, 2 December
 * 2026, thread 1819cd6d). The recorder used to live and die with the chat or
 * Space box that started it; a page change finished it (option A). Now the
 * one recording in progress is held here, above every page: leaving its chat
 * keeps it going, the bar at the top of every other page shows its time and
 * a Stop, and coming back to the chat finds the same recorder.
 *
 * One recording at a time: a microphone can only be opened once, and a second
 * would race the first's pieces. A box that holds no recording while another
 * is held asks the person to stop the held one first.
 *
 * A held recording is let go when it stops being one (Stop, the server's own
 * close, a failed start). If no box is showing it then, it is disposed, which
 * ends its polling; the card arrives in its chat by itself.
 *
 * External store, no React: the bar and the boxes read it with
 * useSyncExternalStore, so no effect sets state.
 */

export interface HeldRecording {
  /** The box's target, as `useRecorder` keys it. */
  key: string;
  /** The chat or Space page it was started on, where the bar's tap goes back to. */
  href: string;
  recorder: RecorderController;
}

/** The phases in which a recording is under way and must survive a page change. */
export const HELD_PHASES: ReadonlySet<RecorderPhase> = new Set<RecorderPhase>(['starting', 'live', 'stopping']);

let held: HeldRecording | null = null;
let unfollow: (() => void) | null = null;
const listeners = new Set<() => void>();
/** How many boxes show each recorder now (a box that unmounts lets go of it). */
const shown = new Map<RecorderController, number>();

function emit() {
  for (const listener of listeners) listener();
}

function letGo(recorder: RecorderController) {
  if (held?.recorder !== recorder) return;
  unfollow?.();
  unfollow = null;
  held = null;
  emit();
  // Nobody shows it: end its polling and timers. A box that shows it disposes it itself.
  if (!shown.get(recorder)) recorder.dispose();
}

export const heldRecording = {
  get: (): HeldRecording | null => held,

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** The recorder a box for `key` should show: the held one when it is this box's, else none. */
  claim(key: string): RecorderController | null {
    return held?.key === key ? held.recorder : null;
  },

  /** A recording under way: hold it until it ends. Holding another is refused (one at a time). */
  hold(entry: HeldRecording): void {
    if (held?.recorder === entry.recorder) {
      // The same recording, seen from its chat again: keep where the bar goes back to current.
      if (held.href !== entry.href) {
        held = { ...held, href: entry.href };
        emit();
      }
      return;
    }
    if (held) return;
    held = entry;
    unfollow = entry.recorder.subscribe(() => {
      if (!HELD_PHASES.has(entry.recorder.getSnapshot().phase)) letGo(entry.recorder);
    });
    emit();
  },

  /** Another recording is held, so this recorder may not start one. */
  busyFor(recorder: RecorderController): boolean {
    return held !== null && held.recorder !== recorder;
  },

  /** A box shows this recorder. */
  attach(recorder: RecorderController): void {
    shown.set(recorder, (shown.get(recorder) ?? 0) + 1);
  },

  /**
   * A box stops showing this recorder. `true` when the recorder is held and
   * must carry on (the box must not dispose it); `false` when the box should
   * dispose it as before.
   */
  detach(recorder: RecorderController): boolean {
    const count = (shown.get(recorder) ?? 1) - 1;
    if (count > 0) shown.set(recorder, count);
    else shown.delete(recorder);
    return held?.recorder === recorder;
  },

  /**
   * Finish the held recording as Stop does (signing out: the session is about
   * to end, and the pieces need it). Waits for its pieces and Stop, at most
   * `withinMs`, then lets the caller go on.
   */
  async finish(withinMs = 8_000): Promise<void> {
    const recorder = held?.recorder;
    if (!recorder) return;
    await Promise.race([recorder.stop(), new Promise<void>((resolve) => setTimeout(resolve, withinMs))]);
  },
};

/** Whether the bar shows: a recording is held and this is not its own page (its box shows it there). */
export function barShows(entry: Pick<HeldRecording, 'href'> | null, pathname: string | null): boolean {
  return entry !== null && pathname !== entry.href;
}

/** The bar's words: what the held recording is doing and for how long. */
export function barLine(phase: RecorderPhase, paused: boolean, elapsed: number, clock: (seconds: number) => string): string {
  if (phase === 'starting') return 'Starting the recording';
  if (phase === 'stopping') return 'Saving the recording';
  return `${paused ? 'Paused' : 'Recording'} ${clock(elapsed)}`;
}
