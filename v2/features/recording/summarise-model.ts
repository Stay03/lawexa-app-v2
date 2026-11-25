import type { RecordingKind, RecordingMessageMeta } from '@/types/recording';

/**
 * "Summarise" on a recording's card (Arthur, 25 November 2026: on any finished
 * recording; Backend 8fbaa1c5). Kept pure, so the rules are tested without a
 * page.
 */

/** Why the server refused, from its errors.reason. */
export type SummariseRefusal = 'not_done' | 'busy' | 'not_allowed' | 'target_gone';

/** The card offers Summarise to the person who recorded it, once its transcript is saved (a finished recording). */
export function canSummarise(recording: Pick<RecordingMessageMeta, 'transcript_file'>, mine: boolean): boolean {
  return mine && recording.transcript_file !== null;
}

/** The server's reason, or `null` for one the card does not know (it then says the server's own sentence). */
export function refusalOf(errors: Record<string, unknown> | null | undefined): SummariseRefusal | null {
  const reason = errors?.reason;
  const value = Array.isArray(reason) ? reason[0] : reason;
  return value === 'not_done' || value === 'busy' || value === 'not_allowed' || value === 'target_gone' ? value : null;
}

/** What the card says under its button when Summarise was refused. */
export function refusalLine(refusal: SummariseRefusal | null, serverMessage: string | null = null): string {
  switch (refusal) {
    case 'not_done':
      return 'Lawexa is still reading this recording. Try again in a moment.';
    case 'busy':
      return 'Lawexa is busy in this chat. Try again once it has answered.';
    case 'not_allowed':
      return 'You can no longer post here.';
    case 'target_gone':
      return 'The chat this recording was in is gone.';
    default:
      return serverMessage || 'The summary did not start. Try again.';
  }
}

/** The card's small line under the title: what the recording turned out to be. */
export function kindLabel(kind: RecordingKind | null): string | null {
  if (kind === 'talk') return 'Voice message';
  if (kind === 'meeting') return 'Meeting';
  return null;
}
