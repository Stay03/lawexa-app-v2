/**
 * Sends the live transcript's settled lines to the server, which builds the
 * live notes from them (Backend's contract, 9 December 2026; Arthur's spec
 * f1204b64). Only committed lines, never the moving one, and no speaker
 * labels. Lines are numbered from 0 and sent in batches of at most 50 every
 * 15 seconds; a failed batch stays queued and goes again with the next one
 * (the server ignores a number it already has). A 409 means the recording has
 * stopped, so the sender goes quiet.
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

export class LiveSegmentSender {
  private queue: LiveSegment[] = [];
  private next = 0;
  private lastEndMs = 0;
  private sending = false;
  private closed = false;

  private readonly send: SendSegments;
  private readonly isStopped: (error: unknown) => boolean;

  constructor(send: SendSegments, isStopped: (error: unknown) => boolean) {
    this.send = send;
    this.isStopped = isStopped;
  }

  /** A settled line, `atSeconds` into the recording. Empty lines are skipped. */
  push(text: string, atSeconds: number) {
    const line = text.trim().slice(0, SEGMENT_TEXT_MAX);
    if (this.closed || line === '') return;
    const endMs = Math.max(this.lastEndMs, Math.round(atSeconds * 1000));
    this.queue.push({ seq: this.next++, text: line, start_ms: this.lastEndMs, end_ms: endMs });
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
