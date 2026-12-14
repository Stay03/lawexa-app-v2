import { createContext } from 'react';

import type { MessageGroup } from '../message-groups';
import { statuteLinkTarget } from '../markdown/document-links';

/**
 * The statute sections an answer cites (Stay locked part 5, 12 December 2026,
 * thread 949ba0bb: "When Lawexa AI's answer cites sections only, no card
 * appears, but the answer still carries the section links. The extra shows a
 * card for each cited section"). The search step's card lists only the
 * provisions its answer links to; a search whose answer cites none shows no
 * card. Nothing is fetched: the answer's own text and the step's result are
 * all it reads.
 */

/** Every link-like run in an answer: markdown targets and bare URLs, absolute or `/statutes/…`. */
const LINK = /\]\(\s*<?([^)\s>]+)>?[^)]*\)|(https?:\/\/[^\s<>()[\]"']+|\/statutes\/[^\s<>()[\]"']+)/g;

/**
 * The key a cited section and a provision share. A section is addressed one of
 * two ways (Backend, eefb6919): `/statutes/{slug}/section-{n}` for the first
 * section with that number in reading order, else the Act page with
 * `#akn-{eId}` (a schedule section whose number the body also uses, a
 * preamble, a Part's own words). Keys: `{slug}/{segment}` and `{slug}#{anchor}`.
 * An Act page with no fragment is not a section.
 */
export function sectionKey(href: string): string | null {
  const target = statuteLinkTarget(href.replace(/[.,;:!?]+$/, ''), null);
  if (!target) return null;
  if (target.provision) return `${target.slug}/${target.provision}`;
  return target.anchor?.startsWith('akn-') ? `${target.slug}#${target.anchor}` : null;
}

/** The sections an answer's text links to, as keys; an Act's own page is not a section. */
export function citedSectionKeys(text: string): string[] {
  const keys = new Set<string>();
  for (const match of text.matchAll(LINK)) {
    const key = sectionKey(match[1] ?? match[2] ?? '');
    if (key) keys.add(key);
  }
  return [...keys];
}

/**
 * For each group, the sections cited by the answer its tool steps lead to: the
 * assistant text after a chain, up to the next question. Other groups get none.
 * Pure; MessageList keeps it in a memo keyed on the groups.
 */
export function citedSectionsByGroup(groups: readonly MessageGroup[]): ReadonlyArray<readonly string[]> {
  const none: readonly string[] = [];
  return groups.map((group, index) => {
    if (group.type !== 'tool-chain') return none;
    const answer: string[] = [];
    for (const later of groups.slice(index + 1)) {
      if (later.type !== 'single') continue;
      if (later.message.role === 'user') break;
      if (later.message.role === 'assistant' && typeof later.message.content === 'string') {
        answer.push(later.message.content);
      }
    }
    const keys = citedSectionKeys(answer.join('\n'));
    return keys.length > 0 ? keys : none;
  });
}

/** The cited sections around a tool chain; none outside an answer's chain. */
export const CitedSectionsContext = createContext<readonly string[]>([]);
