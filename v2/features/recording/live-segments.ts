/**
 * Sends the live transcript's settled lines to the server, which builds the
 * live notes from them (Backend's contract, 9 December 2026; Arthur's spec
 * f1204b64). Only committed lines, never the moving one, and no speaker
 * labels. Lines are numbered from 0 and sent in batches of at most 50 every
 * 15 seconds; a failed batch stays queued and goes again with the next one
 * (the server ignores a number it already has). A 409 means the recording has
 * stopped, so the sender goes quiet. A 429 (too much text) keeps the lines
 * for the next send.
 */
export const SEGMENT_FLUSH_MS = 15_000;
export const SEGMENT_BATCH_MAX = 50;
const SEGMENT_TEXT_MAX = 2000;

export interface LiveSegment {
  seq: number;
  text: string;
  start_ms?: number;
  end_ms?: number;
}

export type SendSegments = (segments: LiveSegment[]) => Promise<unknown>;

/**
 * Where the next number is kept, so a reload mid-recording carries on counting
 * (Backend: a number that restarts at 0 is ignored, and the notes stop moving).
 */
export interface SeqStore {
  read(): number;
  write(next: number): void;
}

/** The next number in sessionStorage, per recording; nothing kept where storage is refused. */
export function sessionSeqStore(recordingUuid: string): SeqStore {
  const key = `lawexa-live-seq:${recordingUuid}`;
  return {
    read() {
      try {
        const value = Number(window.sessionStorage.getItem(key));
        return Number.isInteger(value) && value > 0 ? value : 0;
      } catch {
        return 0;
      }
    },
    write(next) {
      try {
        window.sessionStorage.setItem(key, String(next));
      } catch {
        // Private mode or storage off: the count still runs for this page.
      }
    },
  };
}

export class LiveSegmentSender {
  private queue: LiveSegment[] = [];
  private next = 0;
  private lastEndMs = 0;
  private sending = false;
  private closed = false;

  private readonly send: SendSegments;
  private readonly isStopped: (error: unknown) => boolean;
  private readonly seqStore: SeqStore | null;

  constructor(send: SendSegments, isStopped: (error: unknown) => boolean, seqStore: SeqStore | null = null) {
    this.send = send;
    this.isStopped = isStopped;
    this.seqStore = seqStore;
    this.next = seqStore?.read() ?? 0;
  }

  /** A settled line, `atSeconds` into the recording. Empty lines are skipped. */
  push(text: string, atSeconds: number) {
    const line = text.trim().slice(0, SEGMENT_TEXT_MAX);
    if (this.closed || line === '') return;
    const endMs = Math.max(this.lastEndMs, Math.round(atSeconds * 1000));
    this.queue.push({ seq: this.next++, text: line, start_ms: this.lastEndMs, end_ms: endMs });
    this.seqStore?.write(this.next);
    this.lastEndMs = endMs;
  }

  /** Send what is queued, one batch at a time; resolves when the batches are sent or one failed. */
  async flush(): Promise<void> {
    if (this.sending || this.closed) return;
    this.sending = true;
    try {
      while (this.queue.length > 0 && !this.closed) {
        const batch = this.queue.slice(0, SEGMENT_BATCH_MAX);
        try {
          await this.send(batch);
        } catch (error) {
          if (this.isStopped(error)) this.close();
          return;
        }
        this.queue = this.queue.slice(batch.length);
      }
    } finally {
      this.sending = false;
    }
  }

  close() {
    this.closed = true;
    this.queue = [];
  }

  /** Tests only: what is waiting to go. */
  pending(): readonly LiveSegment[] {
    return this.queue;
  }
}
