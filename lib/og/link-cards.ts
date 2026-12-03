/**
 * What each Lawexa link's share card says (B2, Stay's pick, 2 December 2026,
 * thread 44c7dd83): the type in plain words at the start of the small line,
 * the title, and one detail. Pure, so the card image (app/api/og) and the
 * page's tags (generateMetadata) read the same words and a test pins them.
 *
 * Private things say what they are and nothing about them: no title, no
 * owner, no Space name (`privateCard`). A link whose public read finds
 * nothing gets that card, so a private chat and a deleted one look the same.
 */

import { citationLine } from '@/lib/utils/display-citation';

/** The detail under the title (app/api/og/_card/link-card.tsx draws each). */
export type LinkCardDetail =
  | {
      gold: string;
      /** A second gold line under the first (a case's law report citation). */
      goldNext?: string;
    }
  | { excerpt: string }
  | { line: string }
  | { score: string; scoreWord: string }
  | { people: string[]; peopleLine: string };

export interface LinkCard {
  kind: string;
  where: string | null;
  title: string;
  detail?: LinkCardDetail;
}

/** One line of text, cut at a word near `max` with an ellipsis. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.—-]+$/, '')}…`;
}

const yearOf = (date: string | null | undefined): string | null => {
  if (!date) return null;
  const year = new Date(date).getUTCFullYear();
  return Number.isFinite(year) ? String(year) : null;
};

const joinWhere = (...parts: (string | null | undefined)[]): string | null => parts.filter(Boolean).join(', ') || null;

/** The private card: the kind and nothing else (note, chat, Space, folder). */
export function privateCard(kind: 'Note' | 'Chat' | 'Space' | 'Folder'): LinkCard {
  return {
    kind,
    where: 'Private',
    title: `A private ${kind === 'Space' ? 'Space' : kind.toLowerCase()}`,
    detail: { line: 'Only the people it is shared with can open it.' },
  };
}

export function caseCard(
  meta: {
    displayTitle: string;
    displayCitation: string | null;
    /** The law report citation, after Lawexa's (thread 95471daa). */
    reportCitation?: string | null;
    court: string | null;
    judgmentDate: string | null;
  },
  view: 'case' | 'judgment' = 'case',
): LinkCard {
  // Lawexa's citation first, the law report one on the line under it: a line each, so neither breaks.
  const report = meta.displayCitation && meta.reportCitation ? clip(meta.reportCitation, 60) : null;
  return {
    kind: view === 'judgment' ? 'Full judgment' : 'Case',
    where: joinWhere(meta.court, yearOf(meta.judgmentDate)),
    title: clip(meta.displayTitle, 110),
    ...(meta.displayCitation ? { detail: { gold: meta.displayCitation, ...(report ? { goldNext: report } : {}) } } : {}),
  };
}

export function statuteCard(
  meta: { title: string; shortTitle: string | null; country: string | null; year: number; kind: string | null },
  section: string | null = null,
): LinkCard {
  if (section) {
    return { kind: section, where: clip(meta.title, 60), title: clip(meta.title, 110), ...(meta.country ? { detail: { gold: joinWhere(meta.country, String(meta.year)) ?? '' } } : {}) };
  }
  return {
    kind: meta.kind || 'Statute',
    where: joinWhere(meta.country, meta.year ? String(meta.year) : null),
    title: clip(meta.title, 110),
    ...(meta.shortTitle ? { detail: { gold: meta.shortTitle } } : {}),
  };
}

export function answerCard(meta: { title: string; description: string; author: string | null }): LinkCard {
  return {
    kind: 'Answer',
    where: meta.author ? `Asked by ${meta.author}` : 'Asked on Lawexa',
    title: clip(meta.title, 100),
    ...(meta.description ? { detail: { line: clip(meta.description, 110) } } : {}),
  };
}

export function inviteCard(invite: { inviter: string | null; place: string; memberCount: number | null; initials: string[] }): LinkCard {
  const members = invite.memberCount ? `${invite.memberCount} ${invite.memberCount === 1 ? 'member' : 'members'} already here` : null;
  return {
    kind: 'Invitation',
    where: invite.inviter ? `${invite.inviter} invited you to` : 'You are invited to',
    title: clip(invite.place, 70),
    ...(members
      ? { detail: invite.initials.length > 0 ? { people: invite.initials.slice(0, 4), peopleLine: members } : { line: members } }
      : {}),
  };
}

export function quizCard(
  quiz: { title: string; author: string | null; questionCount: number },
  challenge: { name: string; points: number; maxPoints: number } | null,
): LinkCard {
  if (challenge) {
    return {
      kind: 'Quiz',
      where: `${challenge.name} challenged you`,
      title: clip(quiz.title, 90),
      detail: { score: `${challenge.points}/${challenge.maxPoints}`, scoreWord: 'to beat' },
    };
  }
  return {
    kind: 'Quiz',
    where: quiz.author ? `By ${quiz.author}` : null,
    title: clip(quiz.title, 90),
    detail: { gold: quiz.questionCount === 1 ? '1 question' : `${quiz.questionCount} questions` },
  };
}

export function quizResultsCard(results: { quizTitle: string; winner: string | null; topScore: number; questionCount: number; playerCount: number }): LinkCard {
  return {
    kind: 'Final scores',
    where: clip(results.quizTitle, 60),
    title: results.winner ? `${results.winner} wins with ${results.topScore} of ${results.questionCount}` : clip(results.quizTitle, 90),
    detail: { gold: results.playerCount === 1 ? '1 player took part' : `${results.playerCount} players took part` },
  };
}

/** Markdown as plain words: links keep their text; marks, headings and quotes go. */
export function plainWords(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_>`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function radarCard(scan: { title: string | null; radar: string | null; report: string | null }): LinkCard {
  const report = scan.report ? plainWords(scan.report) : '';
  return {
    kind: 'Radar report',
    where: scan.radar ? clip(scan.radar, 60) : null,
    title: clip(scan.title || 'Radar report', 100),
    ...(report ? { detail: { line: clip(report, 110) } } : {}),
  };
}

/**
 * A certificate's card names no one (Techlead, 2 December 2026, decision (b),
 * kept easy to change while Stay decides) and shows no number: the check runs
 * in the browser, so the server has nothing verified to say, and a number
 * taken from the link would be words the link's maker chose.
 */
export function certificateCard(): LinkCard {
  return {
    kind: 'Certificate',
    where: 'Verified by Lawexa',
    title: 'Check a Lawexa certificate',
    detail: { line: 'Open the link to see whose it is and that it is genuine.' },
  };
}

/**
 * An invite link that leads into a live quiz game (Stay's yes, 2 December
 * 2026, thread 44c7dd83): who invited, the quiz, and the Space it is played
 * in. Only while the game is on; after it, the link is a plain invitation.
 */
export function liveQuizInviteCard(invite: { host: string | null; quizTitle: string | null; space: string }): LinkCard {
  return {
    kind: 'Live quiz',
    where: invite.host ? `${invite.host} invited you to play` : 'You are invited to play',
    title: clip(invite.quizTitle ?? 'A live quiz', 90),
    detail: { line: `Join the game in ${clip(invite.space, 60)}` },
  };
}

export function liveQuizCard(): LinkCard {
  return { kind: 'Live quiz', where: 'Lawexa', title: 'Join the game', detail: { line: 'Questions played together in real time. Sign in to take your seat.' } };
}

/** The site's own pages: home, a referral link, pricing. */
export function siteCard(page: 'home' | 'pricing' | 'referral', referrer: string | null = null): LinkCard {
  if (page === 'pricing') {
    return { kind: 'Plans', where: 'Lawexa', title: 'Plans for students, lawyers and firms', detail: { line: 'Start free. Upgrade when you need more research, drafting and team space.' } };
  }
  if (page === 'referral') {
    return {
      kind: 'Invitation',
      where: referrer ? `From ${referrer}` : 'Lawexa',
      title: referrer ? `${referrer} invited you to Lawexa` : 'You are invited to Lawexa',
      detail: { line: 'Research cases and statutes, draft documents and work with your team.' },
    };
  }
  return { kind: 'Lawexa', where: null, title: 'Where modern legal work happens', detail: { line: 'Every Nigerian case and statute, with research, drafting and team work in one place.' } };
}

/** The card's words as the page's og:description: the small line, then the detail's words. */
export function cardDescription(card: LinkCard): string {
  const detail = card.detail;
  const words = !detail
    ? null
    : 'gold' in detail
      ? citationLine(detail.gold, detail.goldNext ?? null)
      : 'excerpt' in detail
        ? detail.excerpt
        : 'line' in detail
          ? detail.line
          : 'score' in detail
            ? `${detail.score} ${detail.scoreWord}`
            : detail.peopleLine;
  return [card.where ? `${card.kind} · ${card.where}` : card.kind, words].filter(Boolean).join('. ');
}
