import type { Wrapped26Record } from './types';

/**
 * The heading over a card whose number would otherwise stand alone (Stay,
 * 30 November 2026: "1,301 pages", "Constitution / 37 times" and "You guessed
 * 2,050 / 1,449 authorities" said no more than the number). Chosen only from
 * fields the record already carries. Every word is here, so a change to the
 * wording is one edit (Arthur approves it).
 */
export const WRAPPED26_HEADINGS = {
  night: 'Your latest night on Lawexa',
  busiest: 'Your biggest day on Lawexa',
  authorities: 'Cases and statutes you opened',
  cases: 'Cases you opened',
  questions: 'Questions you asked Lawexa',
  judgments: 'Pages of judgments you opened',
  answers: 'Pages of Lawexa answers you read',
  obsession: 'Your most-opened subject',
  busiestDay: 'Your busiest day of the year',
  glowUp: 'How your weekly activity grew',
  peers: (group: string) => `Your activity among ${group}`,
} as const;

/** The cards that carry a heading. */
export type Wrapped26HeadedCard = '01' | '02b' | '03' | '05' | '06' | '07' | '08';

/** The heading for a card, or null where the record has nothing for that card. */
export function wrapped26Heading(card: Wrapped26HeadedCard, record: Wrapped26Record): string | null {
  const words = WRAPPED26_HEADINGS;
  switch (card) {
    case '01':
      // The night layout needs a time; without one the card shows the busiest-day layout.
      if (!record.coldOpen) return null;
      return record.coldOpen.kind === 'night' && record.coldOpen.time ? words.night : words.busiest;
    case '02b':
      return record.guess ? words[record.guess.kind] : null;
    case '03':
      return record.physical ? words[record.physical.kind] : null;
    case '05':
      return record.obsession ? words.obsession : null;
    case '06':
      return record.busiestDay ? words.busiestDay : null;
    case '07':
      return record.glowUp ? words.glowUp : null;
    case '08':
      return record.peers ? words.peers(record.peers.group) : null;
  }
}
