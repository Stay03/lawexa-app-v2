/**
 * FOLLOW A TURN THAT IS ALREADY RUNNING (a colleague's in a space chat, the
 * reader's own from another tab, or the turn Lawexa starts when a helper
 * replies). The chat screen's controller calls these; they hold no React
 * state, so the order of reads, attaches and cancellations is tested directly
 * (follow-turn.test.ts).
 */

/** What a follow does, in order: read the transcript, take it, then attach. */
export interface FollowTurnPorts {
  /** Read the chat's transcript again (the detail query). */
  readTranscript: () => Promise<unknown>;
  /** Draw what that read returned. */
  adoptTranscript: () => void;
  /** Attach to the running turn's stream. */
  attach: (executionId: string) => void;
  /** Read the chat's status once, so the screen knows whose turn it is. */
  readStatus: () => void;
  /** No execution id yet: recover the way a reload mid-turn does. */
  recover: () => Promise<unknown>;
}

/**
 * One follow at a time (`gate`): the status poll and a send refused with 409
 * can both open one. The transcript is read FIRST, so the turn's question is on
 * screen before its answer streams under it; then, if the follow is still
 * wanted, the turn is attached.
 */
export async function followTurnOnce(
  gate: { current: boolean },
  ports: FollowTurnPorts,
  executionId: string | null,
  stillWanted: () => boolean,
  readStatus: boolean,
): Promise<void> {
  if (gate.current) return;
  gate.current = true;
  try {
    await ports.readTranscript();
    if (!stillWanted()) return;
    ports.adoptTranscript();
    if (executionId) {
      ports.attach(executionId);
      if (readStatus) ports.readStatus();
    } else {
      await ports.recover();
    }
  } finally {
    gate.current = false;
  }
}

/** The screen a status read's follow belongs to. */
export interface FollowingScreen {
  /** The chat the screen shows now (null once it has left). */
  liveRef: { readonly current: string | null };
  /** Whether the screen streams a turn now (its own, or one it already follows). */
  streamingNowRef: { readonly current: boolean };
  conversationId: string;
}

/**
 * A status read said a turn is running and the screen is idle: follow it. The
 * caller's effect returns what this returns, and it returns no cleanup on
 * purpose. The poll reads every 4 s; when the transcript read took longer, a
 * cleanup that cancelled the follow on the next read killed every follow (the
 * next one found the gate shut and gave up), so the turn Lawexa started after
 * a helper replied was never streamed (recorded e2e run, 4 December 2026). A
 * follow is dropped only when the screen leaves the chat or starts a turn.
 */
export function followPendingStatus(
  executionId: string | null,
  follow: (executionId: string | null, stillWanted: () => boolean, readStatus: boolean) => Promise<void>,
  screen: FollowingScreen,
): (() => void) | undefined {
  const { liveRef, streamingNowRef, conversationId } = screen;
  void follow(executionId, () => liveRef.current === conversationId && !streamingNowRef.current, false);
  return undefined;
}

/**
 * A sign that a turn this screen did not start may be running: the chat
 * stopped waiting on its background jobs, or the server pushed
 * `agent_chain.changed`. The server marks a job's wake "woken" in the same
 * step that starts the woken turn, and the status poll runs only while a wake
 * is pending, so without this read the page never saw that turn pending and
 * never attached (recorded e2e run, 4 December 2026). Read the status once;
 * a pending answer is followed as every status read is (followPendingStatus).
 * Not while the screen streams, nor after it left the chat.
 */
export function readStatusOnTurnSign(screen: FollowingScreen, readStatus: () => void): void {
  if (screen.liveRef.current !== screen.conversationId || screen.streamingNowRef.current) return;
  readStatus();
}
