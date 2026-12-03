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
/** The phone's full-screen recorder is put away (Arthur, 3 December 2026, thread 19f0b34d). */
let minimised = false;
const listeners = new Set<() => void>();
/** How many boxes show each recorder now (a box that unmounts lets go of it). */
const shown = new Map<RecorderController, number>();

/**
 * Recordings finishing after Stop, by their box's key (thread 19f0b34d,
 * recording #26): leaving the chat used to dispose the recorder, so coming
 * back showed nothing while the server was still transcribing. Kept apart from
 * `held`, so a finishing recording never stops a new one from starting.
 */
const finishing = new Map<string, { recorder: RecorderController; unfollow: () => void }>();

function dropFinishing(key: string, recorder: RecorderController) {
  const entry = finishing.get(key);
  if (entry?.recorder !== recorder) return;
  entry.unfollow();
  finishing.delete(key);
  // Nobody shows it: end its polling. A box that shows it disposes it itself.
  if (!shown.get(recorder)) recorder.dispose();
}

/** What the bar reads: the held recording, and whether a box shows it now. */
export interface HeldView {
  held: HeldRecording | null;
  /** A chat or Space box shows the held recorder: its panel is the control, so the bar hides. */
  boxed: boolean;
  /**
   * The person minimised the phone's full-screen recorder to go on using
   * Lawexa: the screen hides and the bar shows, on the recording's own page
   * too. Tapping the bar brings the screen back.
   */
  minimised: boolean;
}

let view: HeldView = { held: null, boxed: false, minimised: false };

function emit() {
  const boxed = held ? (shown.get(held.recorder) ?? 0) > 0 : false;
  if (view.held !== held || view.boxed !== boxed || view.minimised !== minimised) view = { held, boxed, minimised };
  for (const listener of listeners) listener();
}

function letGo(recorder: RecorderController) {
  if (held?.recorder !== recorder) return;
  unfollow?.();
  unfollow = null;
  held = null;
  // Its Stop's "Finalising" screen shows again wherever its box is.
  minimised = false;
  emit();
  // Nobody shows it: end its polling and timers. A box that shows it disposes it itself.
  if (!shown.get(recorder)) recorder.dispose();
}

export const heldRecording = {
  get: (): HeldRecording | null => held,

  /** The bar's snapshot (a stable object until something it shows changes). */
  view: (): HeldView => view,

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** The recorder a box for `key` should show: the held one when it is this box's, else none. */
  claim(key: string): RecorderController | null {
    if (held?.key === key) return held.recorder;
    return finishing.get(key)?.recorder ?? null;
  },

  /**
   * A box lets go of a recorder that is finishing after Stop: keep it for its
   * chat, still following its stage, so the box shows "Finalising" (or the
   * failed step and Retry) again on return. `true` when kept, so the box must
   * not dispose it. Kept until it is done or closed; a failed one stays, so
   * its Retry is there on return.
   */
  keepFinishing(key: string, recorder: RecorderController): boolean {
    const now = recorder.getSnapshot();
    // Not finishing, or already done (its card is in the chat): the box disposes it as before.
    if (now.phase !== 'finalising' || now.stage === 'done') return false;
    if (finishing.get(key)?.recorder === recorder) return true;
    const older = finishing.get(key);
    if (older) dropFinishing(key, older.recorder);
    const unfollow = recorder.subscribe(() => {
      const state = recorder.getSnapshot();
      if (state.phase !== 'finalising' || state.stage === 'done') dropFinishing(key, recorder);
    });
    finishing.set(key, { recorder, unfollow });
    return true;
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

  /** Put the phone's recording screen away; the recording carries on and the bar shows. Only the held recording. */
  minimise(recorder: RecorderController): void {
    if (held?.recorder !== recorder || minimised) return;
    minimised = true;
    emit();
  },

  /** Bring the recording screen back (the bar's tap). */
  restore(): void {
    if (!minimised) return;
    minimised = false;
    emit();
  },

  /** Another recording is held, so this recorder may not start one. */
  busyFor(recorder: RecorderController): boolean {
    return held !== null && held.recorder !== recorder;
  },

  /** A box shows this recorder. */
  attach(recorder: RecorderController): void {
    shown.set(recorder, (shown.get(recorder) ?? 0) + 1);
    emit();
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
    emit();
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
    const finished = await Promise.race([
      recorder.stop().then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), withinMs)),
    ]);
    // Out of time: let it go at once, so no "Leave site?" prompt stands in the
    // way of signing out and no upload keeps trying with the old session.
    if (!finished && held?.recorder === recorder) recorder.abandonNow();
  },
};

/**
 * Whether the bar shows: a recording is held and no box shows it, or the
 * person minimised its screen. By the box, not the address (Techlead's
 * review): a recording started in a Space task's box keeps its bar once that
 * box closes, though the page is the same.
 */
export function barShows(current: HeldView): boolean {
  return current.held !== null && (!current.boxed || current.minimised);
}

/** Whether a box's phone screen for `recorder` is put away (the bar stands in for it). */
export function screenMinimised(current: HeldView, recorder: RecorderController): boolean {
  return current.minimised && current.held?.recorder === recorder;
}

/** The bar's words: what the held recording is doing and for how long. */
export function barLine(phase: RecorderPhase, paused: boolean, elapsed: number, clock: (seconds: number) => string): string {
  if (phase === 'starting') return 'Starting the recording';
  if (phase === 'stopping') return 'Saving the recording';
  return `${paused ? 'Paused' : 'Recording'} ${clock(elapsed)}`;
}
