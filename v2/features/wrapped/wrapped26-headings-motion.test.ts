import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { WRAPPED26_HEADINGS, wrapped26Heading, wrapped26Role } from '@/lib/wrapped26/headings';
import { FADE, SlideMotion } from '@/lib/wrapped26/motion';
import type { Wrapped26Record } from '@/lib/wrapped26/types';

/* Stay, 30 November 2026, on Wrapped before it opened: every card's content
 * showed, vanished, then animated in; and most cards showed a number with
 * nothing saying what it was. TEST DATA throughout. */

const record = (over: Partial<Wrapped26Record> = {}): Wrapped26Record =>
  ({
    track: 'lawyers',
    coldOpen: { kind: 'night', date: 'TEST 12 March', time: '1:47', ampm: 'AM', line: 'TEST' },
    guess: { kind: 'authorities', question: 'TEST', options: ['1', '2', '3'], actual: 1449, revealLine: 'TEST' },
    physical: { kind: 'judgments', pages: 1301, stackCount: 2, line: 'TEST' },
    obsession: { topic: 'Constitution', count: 37, line: 'TEST' },
    busiestDay: { month: 'March', day: 12, daysInMonth: 31, count: 40, line: 'TEST' },
    glowUp: { january: 3, december: 12, fromLabel: 'Jan', toLabel: 'Nov', points: '0,0 1,1', line: 'TEST', endLine: null },
    peers: { percentile: 10, group: 'TEST lawyers in Lagos', line: 'TEST' },
    ...over,
  }) as unknown as Wrapped26Record;

test('each numbered card says what its number is, from the record it already has', () => {
  const r = record();
  assert.equal(wrapped26Heading('01', r), 'Your latest night on Lawexa');
  assert.equal(wrapped26Heading('01', record({ coldOpen: { kind: 'busiest', date: 'TEST', time: null, ampm: null, line: 'TEST' } })), 'Your biggest day on Lawexa');
  // A night with no time shows the busiest-day layout, so its heading follows the layout.
  assert.equal(wrapped26Heading('01', record({ coldOpen: { kind: 'night', date: 'TEST', time: null, ampm: null, line: 'TEST' } })), 'Your biggest day on Lawexa');
  assert.equal(wrapped26Heading('02b', r), 'Cases and statutes you opened');
  assert.equal(wrapped26Heading('02b', record({ guess: { ...r.guess!, kind: 'cases' } })), 'Cases you opened');
  assert.equal(wrapped26Heading('02b', record({ guess: { ...r.guess!, kind: 'questions' } })), 'Questions you asked Lawexa');
  assert.equal(wrapped26Heading('03', r), 'Pages of judgments you opened');
  assert.equal(wrapped26Heading('03', record({ physical: { ...r.physical!, kind: 'answers' } })), 'Pages of Lawexa answers you read');
  assert.equal(wrapped26Heading('05', r), 'Your most-opened subject');
  assert.equal(wrapped26Heading('06', r), 'Your busiest day of the year');
  assert.equal(wrapped26Heading('07', r), 'How your weekly activity grew');
  assert.equal(wrapped26Heading('08', r), 'Your activity among TEST lawyers in Lagos');
  // A card the record has nothing for has no heading.
  assert.equal(wrapped26Heading('05', record({ obsession: null })), null);
});

test('the wording lives in one place, and every headed card draws it', () => {
  assert.equal(typeof WRAPPED26_HEADINGS.peers, 'function');
  const slides = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'slides.tsx'), 'utf8');
  for (const card of ['01', '02b', '03', '05', '06', '07']) {
    assert.match(slides, new RegExp(`<CardHeading text=\\{wrapped26Heading\\('${card}', props\\.record\\)\\} />`), card);
  }
  assert.match(slides, /\{wrapped26Heading\('08', props\.record\)\}/);
  assert.doesNotMatch(slides, /Among \{peers\.group\}/);
});

/** A stand-in for an element's Web Animation: records play, pause and currentTime. */
function fakeElement() {
  const calls: string[] = [];
  const animation = {
    currentTime: null as number | null,
    pause() { calls.push('pause'); },
    play() { calls.push('play'); },
  };
  const el = { animate: () => { calls.push('animate'); return animation; } } as unknown as Element;
  return { el, calls, animation };
}

test('a held entrance waits on its first frame, and runs its timers and counts only on start', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { el, calls, animation } = fakeElement();
    const motion = new SlideMotion(false, true);
    motion.animate(el, FADE, { duration: 400 });
    assert.deepEqual(calls, ['animate', 'pause'], 'built paused');
    assert.equal(animation.currentTime, 0, 'on its first frame');
    let ran = false;
    motion.after(100, () => { ran = true; });
    mock.timers.tick(500);
    assert.equal(ran, false, 'a timer waits for the slide to arrive');
    motion.start();
    assert.deepEqual(calls, ['animate', 'pause', 'play']);
    assert.equal(ran, false, 'its delay counts from the start');
    mock.timers.tick(100);
    assert.equal(ran, true);
    assert.equal(motion.isHeld, false);
  } finally {
    mock.timers.reset();
  }
});

test('a stopped held entrance never starts', () => {
  const { el, calls } = fakeElement();
  const motion = new SlideMotion(false, true);
  motion.animate(el, FADE);
  motion.stop();
  motion.start();
  assert.deepEqual(calls, ['animate', 'pause']);
});

test('the story builds each entrance before paint and keys each slide by its id', () => {
  const slides = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'slides.tsx'), 'utf8');
  assert.match(slides, /useLayoutEffect\(\(\) => \{\s*const root = ref\.current;\s*if \(!root\) return;\s*const held = new SlideMotion\(reduced, true\);/);
  assert.match(slides, /if \(active\) motion\.current\?\.start\(\);/);
  const story = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'Wrapped26Story.tsx'), 'utf8');
  // The leaving slide is the same element that arrived, so it keeps its finished pose.
  assert.match(story, /key=\{outgoing\}/);
  assert.match(story, /key=\{current\}/);
  assert.doesNotMatch(story, /key=\{`(out|in)-/);
  const share = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'ShareSlide.tsx'), 'utf8');
  assert.match(share, /useEnter<HTMLDivElement>\(enterShare, \{ active, reduced, record \}\)/);
  const wheel = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'WheelSlide.tsx'), 'utf8');
  assert.match(wheel, /new SlideMotion\(reduced, true\)/);
});

test('the chip and "You\u2019re here as" call a person a lawyer only when their profile says so', () => {
  const user = { firstName: 'TEST', avatarUrl: null };
  const on = (track: 'lawyers' | 'undergraduates', roleLabel?: 'lawyer' | null) =>
    wrapped26Role(record({ track, user: roleLabel === undefined ? user : { ...user, roleLabel } } as Partial<Wrapped26Record>));
  assert.equal(on('lawyers', 'lawyer'), 'lawyer');
  assert.equal(on('lawyers', null), null, 'not a lawyer: no chip, no line');
  assert.equal(on('lawyers'), 'lawyer', 'a record built before roleLabel keeps today\u2019s label');
  assert.equal(on('undergraduates', null), 'student', 'a student stays a student');
  assert.equal(on('undergraduates'), 'student');
  const story = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'Wrapped26Story.tsx'), 'utf8');
  assert.match(story, /\{role \? \(\s*<span className="w26-tag"/);
  const slides = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'slides.tsx'), 'utf8');
  assert.match(slides, /\{role \? \(\s*<div data-a="track"/);
});
