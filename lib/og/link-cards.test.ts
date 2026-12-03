import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  answerCard,
  cardDescription,
  caseCard,
  certificateCard,
  clip,
  inviteCard,
  liveQuizInviteCard,
  plainWords,
  privateCard,
  quizCard,
  quizResultsCard,
  radarCard,
  siteCard,
  statuteCard,
} from './link-cards';

/* The share cards' words (B2, Stay's pick, 2 Dec 2026, thread 44c7dd83). */

test('a private card says what it is and nothing about it', () => {
  for (const kind of ['Note', 'Chat', 'Space', 'Folder'] as const) {
    const card = privateCard(kind);
    assert.equal(card.kind, kind);
    assert.equal(card.where, 'Private');
    assert.match(card.title, /^A private /);
    assert.deepEqual(card.detail, { line: 'Only the people it is shared with can open it.' });
  }
  assert.equal(privateCard('Space').title, 'A private Space');
  assert.equal(privateCard('Chat').title, 'A private chat');
  assert.equal(cardDescription(privateCard('Note')), 'Note · Private. Only the people it is shared with can open it.');
});

test('a case card shows the LELR citation alone, and none when the case has no display citation', () => {
  const meta = { displayTitle: 'Governor of Kogi State v Simon', displayCitation: '(2026) LELR-24706 (NG-SC)', court: 'Supreme Court of Nigeria', judgmentDate: '2026-03-14' };
  assert.deepEqual(caseCard(meta), {
    kind: 'Case',
    where: 'Supreme Court of Nigeria, 2026',
    title: 'Governor of Kogi State v Simon',
    detail: { gold: '(2026) LELR-24706 (NG-SC)' },
  });
  assert.equal(caseCard(meta, 'judgment').kind, 'Full judgment');
  assert.equal(caseCard({ ...meta, displayCitation: null }).detail, undefined);
});

test('a statute card names its kind, country and year; a section leads with the section', () => {
  const evidence = { title: 'Evidence Act, 2011', shortTitle: null, country: 'Nigeria', year: 2011, kind: null };
  assert.deepEqual(statuteCard(evidence), { kind: 'Statute', where: 'Nigeria, 2011', title: 'Evidence Act, 2011' });
  assert.equal(statuteCard({ ...evidence, kind: 'Rules' }).kind, 'Rules');
  assert.equal(statuteCard(evidence, 'Section 84').kind, 'Section 84');
});

test('an answer, an invitation, a quiz challenge and final scores read as the sheet did', () => {
  assert.equal(answerCard({ title: 'What is the limitation period?', description: 'Six years.', author: null }).where, 'Asked on Lawexa');
  assert.deepEqual(inviteCard({ inviter: 'Tunde Bakare', place: 'Chambers Research Team', memberCount: 12, initials: ['TB', 'AO'] }).detail, {
    people: ['TB', 'AO'],
    peopleLine: '12 members already here',
  });
  assert.deepEqual(inviteCard({ inviter: null, place: 'Chambers', memberCount: 1, initials: [] }).detail, { line: '1 member already here' });
  const challenge = quizCard({ title: 'Law of Contract', author: 'Ada', questionCount: 20 }, { name: 'Ada', points: 17, maxPoints: 20 });
  assert.equal(challenge.where, 'Ada challenged you');
  assert.deepEqual(challenge.detail, { score: '17/20', scoreWord: 'to beat' });
  assert.deepEqual(quizCard({ title: 'Law of Contract', author: null, questionCount: 1 }, null).detail, { gold: '1 question' });
  assert.equal(quizResultsCard({ quizTitle: 'Friday warm-up', winner: 'Ada Okafor', topScore: 14, questionCount: 15, playerCount: 23 }).title, 'Ada Okafor wins with 14 of 15');
});

test('a certificate card names no one and shows no number (decision (b); no words from the link)', () => {
  const card = certificateCard();
  assert.equal(card.title, 'Check a Lawexa certificate');
  assert.doesNotMatch(JSON.stringify(card), /completed|LX-/);
});

test('the site pages and a referral', () => {
  assert.equal(siteCard('home').kind, 'Lawexa');
  assert.equal(siteCard('home').where, null);
  assert.equal(cardDescription(siteCard('home')).startsWith('Lawexa. '), true);
  assert.equal(siteCard('referral', 'Ada').title, 'Ada invited you to Lawexa');
  assert.equal(siteCard('referral').title, 'You are invited to Lawexa');
});

test('a long title is cut at a word, with an ellipsis', () => {
  assert.equal(clip('short', 10), 'short');
  const cut = clip('Admissibility of statements in documents produced by computers under the Act', 40);
  assert.ok(cut.length <= 40, cut);
  assert.ok(cut.endsWith('…'), cut);
  assert.ok(!cut.includes('  '));
});

test('a radar report card reads plain words, not markdown', () => {
  const card = radarCard({ title: 'Weekly', radar: 'Supreme Court', report: '## Summary\n\n**Three** judgments [overrule](https://x.test) earlier `law`.' });
  assert.deepEqual(card.detail, { line: 'Summary Three judgments overrule earlier law.' });
  assert.equal(plainWords('> quoted *text*'), 'quoted text');
});


test('a link into a live quiz game: who invited, the quiz, and the Space (Stay, 2 Dec 2026, thread 44c7dd83)', () => {
  const card = liveQuizInviteCard({ host: 'Tunde Bakare', quizTitle: 'TEST Law of Evidence', space: 'Chambers Research Team' });
  assert.deepEqual(card, {
    kind: 'Live quiz',
    where: 'Tunde Bakare invited you to play',
    title: 'TEST Law of Evidence',
    detail: { line: 'Join the game in Chambers Research Team' },
  });
  const unnamed = liveQuizInviteCard({ host: null, quizTitle: null, space: 'Chambers' });
  assert.equal(unnamed.where, 'You are invited to play');
  assert.equal(unnamed.title, 'A live quiz');
});

test('the join card and the join page draw the live quiz card only for a game on now, and never keep it', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
  const route = read('app', 'api', 'og', 'join', '[code]', 'route.tsx');
  assert.match(route, /if \(invite\.liveGame\) \{\s*return linkCardImage\(liveQuizInviteCard\(\{ host: invite\.inviterName, quizTitle: invite\.liveGame\.quizTitle, space: invite\.spaceName \}\), \{\s*canTurnPrivate: true,/);
  const page = read('app', 'join', '[code]', 'page.tsx');
  assert.match(page, /if \(invite\.liveGame\) \{\s*const card = liveQuizInviteCard\(/);
  assert.match(page, /const title = `\$\{card\.where\}: \$\{card\.title\}`;/);
});
