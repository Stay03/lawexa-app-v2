import type { ApiError } from '@/lib/utils/api-error';
import type { RecordingActionItem, RecordingNotes, RecordingSuggestion } from '@/types/recording';

/**
 * What the finished notes let a reader do (Arthur's yes, thread e425b882,
 * 12 December 2026): tap the notes to edit them, run a suggested action, and
 * in a Space add an action item to the board. Pure helpers, so the card and
 * its tests read the same rules.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "by 15 Dec" for an item due this year, "by 15 Dec 2027" for another year;
 * `null` for no date or one the server sent in another shape. `today` is the
 * reader's `YYYY-MM-DD`, passed in so the render never reads the clock.
 */
export function dueLabel(dueDate: string | null | undefined, today: string): string | null {
  if (!dueDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (!match) return null;
  const [, year, month, day] = match;
  const monthName = MONTHS[Number(month) - 1];
  if (!monthName || Number(day) < 1 || Number(day) > 31) return null;
  const sameYear = today.slice(0, 4) === year;
  return `by ${Number(day)} ${monthName}${sameYear ? '' : ` ${year}`}`;
}

/** A tap runs a suggestion again only after this long, so a double tap sends (and charges) once. */
export const SUGGESTION_GUARD_MS = 5_000;

export type SuggestionState =
  /** Never run: tap to send. */
  | { kind: 'ready' }
  /** Just tapped: the button waits out the guard. */
  | { kind: 'sending' }
  /** Lawexa answered it: shows as done, links to the answer, and can run again. */
  | { kind: 'done'; answerRef: string | number };

/**
 * A suggestion's button: "sending" for `SUGGESTION_GUARD_MS` after this
 * reader's tap, then done once the server names Lawexa's answer, else ready.
 */
export function suggestionState(
  suggestion: RecordingSuggestion,
  tappedAt: number | null,
  now: number,
  /** The tap's send has not settled yet: the guard holds past its time until it does. */
  pending = false,
): SuggestionState {
  if (pending || (tappedAt !== null && now - tappedAt < SUGGESTION_GUARD_MS)) return { kind: 'sending' };
  if (suggestion.answer_message_ref != null) return { kind: 'done', answerRef: suggestion.answer_message_ref };
  return { kind: 'ready' };
}

/** The suggestions to show: none for notes from before suggestions, at most four. */
export function visibleSuggestions(notes: RecordingNotes): RecordingSuggestion[] {
  return (notes.suggestions ?? []).filter((s) => s.prompt.trim() !== '').slice(0, 4);
}

export type BoardItemState =
  /** Not in a Space, or a server from before Add to board (no item id): nothing shows. */
  | { kind: 'none' }
  | { kind: 'add' }
  | { kind: 'on-board'; taskUuid: string };

/** Whether an action item offers "Add to board": only on notes posted in a Space, and only once. */
export function boardItemState(item: RecordingActionItem, inSpace: boolean): BoardItemState {
  if (!inSpace || !item.id) return { kind: 'none' };
  if (item.task) return { kind: 'on-board', taskUuid: item.task.uuid };
  return { kind: 'add' };
}

/** The task title an action item becomes: its text, cut to the board's 200 characters. */
export function taskTitleFor(item: RecordingActionItem): string {
  const text = item.text.trim().replace(/\s+/g, ' ');
  return text.length <= 200 ? text : `${text.slice(0, 199).trimEnd()}…`;
}

/** The reader's date as `YYYY-MM-DD` in their own time zone. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A Space member the confirm step can name as an item's owner. */
export interface OwnerChoice {
  uuid: string;
  name: string;
}

const words = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter(Boolean);

/** Whether two words are at most `limit` edits apart (the speech-to-text slip "Chidera" for "Chidere" is one). */
function closeEnough(a: string, b: string, limit: number): boolean {
  if (Math.abs(a.length - b.length) > limit) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length] <= limit;
}

/**
 * The member a spoken owner most likely is, for the confirm step to start
 * from; the reader can always change it. A guess is made only when exactly one
 * member fits, first by every spoken word matching a word of their name, then
 * allowing one slip per word of five letters or more. "Kemi" finds "Kemi
 * Adeyemi"; two Kemis, or no fit, starts with nobody picked.
 */
export function matchSpokenOwner(spoken: string | null, choices: readonly OwnerChoice[]): OwnerChoice | null {
  if (!spoken) return null;
  const said = words(spoken);
  if (said.length === 0) return null;
  const fits = (slips: boolean) =>
    choices.filter((choice) => {
      const name = words(choice.name);
      return said.every((word) => name.some((part) => part === word || (slips && word.length >= 5 && closeEnough(word, part, 1))));
    });
  const exact = fits(false);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const near = fits(true);
  return near.length === 1 ? near[0] : null;
}

/**
 * What the Add to board dialog says when the task was not made, from the
 * server's answer (`extractApiError`). A refusal the server words (422: "This
 * action item is already on the board", or a field it rejected) is shown as
 * it is; no access to the recording's channel (403 or 404) says so; no answer
 * at all asks to check the connection.
 */
export function addToBoardFailure(error: ApiError): string {
  if (error.status === 0) return 'The task wasn’t added. Check your connection and try again.';
  if (error.status === 403 || error.status === 404) return 'This recording isn’t open to you, so its action items can’t go on the board.';
  if (error.status === 422) {
    const field = error.errors ? Object.values(error.errors).flat().find((line) => line.trim() !== '') : undefined;
    return field ?? error.message;
  }
  return 'The task wasn’t added. Try again.';
}
