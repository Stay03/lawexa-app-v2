import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { AgentLiveStep } from './agent-live-steps';
import { cardStatus, deckStartedAt, elapsedWords, pillLine, settled, spanWords, stepSubject, workingWords, type StepWords } from './agent-deck';

/* The agent deck's words (round 9, version 1). TEST DATA. */

const wordsOf: StepWords = (step) =>
  step.name === 'search_cases'
    ? { action: step.done ? 'Searched cases' : 'Searching cases', detail: `for "${String(step.parameters.query)}"` }
    : { action: step.done ? 'Read a statute' : 'Reading a statute' };
const step = (over: Partial<AgentLiveStep>): AgentLiveStep => ({ key: 'k', name: 'search_cases', parameters: { query: 'TEST DATA data breach' }, done: false, resultCount: null, ...over });

test('a working card names the lookup it runs and what for, not the agent’s text', () => {
  assert.equal(workingWords({ steps: [step({})], writing: false }, wordsOf), 'Searching cases · TEST DATA data breach');
  assert.equal(workingWords({ steps: [step({ name: 'get_statute' })], writing: false }, wordsOf), 'Reading a statute');
});

test('after a lookup, the card says how many things came back; while the reply streams, only that it writes', () => {
  assert.equal(workingWords({ steps: [step({ done: true, resultCount: 3 })], writing: false }, wordsOf), 'Searched cases: 3 results');
  assert.equal(workingWords({ steps: [step({ done: true, resultCount: 1 })], writing: false }, wordsOf), 'Searched cases: 1 result');
  assert.equal(workingWords({ steps: [step({ done: true })], writing: false }, wordsOf), 'Searched cases');
  assert.equal(workingWords({ steps: [step({ done: true, resultCount: 3 })], writing: true }, wordsOf), 'Writing its reply');
  assert.equal(workingWords({ steps: [], writing: false }, wordsOf), 'Reading the question');
  assert.equal(workingWords(null, wordsOf), 'Reading the question');
});

test('an open lookup wins over the reply and the finished ones', () => {
  const live = { steps: [step({ key: 'a', done: true, resultCount: 2 }), step({ key: 'b', name: 'get_statute' })], writing: true };
  assert.equal(workingWords(live, wordsOf), 'Reading a statute');
});

test('a working row marks the open lookup’s action as its lead, and only that', () => {
  const node = { state: 'running' as const, waitingFor: null, executionId: 'exec' };
  assert.deepEqual(cardStatus(node, { steps: [step({})], writing: false }, wordsOf), {
    words: 'Searching cases · TEST DATA data breach',
    tone: 'working',
    lead: 'Searching cases',
  });
  assert.equal(cardStatus(node, { steps: [step({ done: true, resultCount: 3 })], writing: false }, wordsOf).lead, undefined);
  assert.equal(cardStatus(node, { steps: [], writing: true }, wordsOf).lead, undefined);
});

test('a long line is cut at a word', () => {
  const words = workingWords({ steps: [step({ parameters: { query: 'TEST DATA damages for a health data breach under the Nigeria Data Protection Act' } })], writing: false }, wordsOf);
  assert.ok(words.length <= 49, words);
  assert.ok(words.endsWith('…'), words);
  assert.ok(!/\s…$/.test(words), words);
});

test('the lookup’s subject loses its grammar and quotes', () => {
  assert.equal(stepSubject('for "TEST DATA breach"'), 'TEST DATA breach');
  assert.equal(stepSubject('from Section 25'), 'Section 25');
  assert.equal(stepSubject(undefined), null);
  assert.equal(stepSubject('for ""'), null);
});

test('each state has its one line and its tone (Stay’s LawexaD design)', () => {
  const base = { waitingFor: null };
  assert.deepEqual(cardStatus({ ...base, state: 'waiting', waitingFor: 'Law Checker' }, null, wordsOf), { words: 'Waiting on Law Checker', tone: 'waiting' });
  assert.deepEqual(cardStatus({ ...base, state: 'waiting' }, null, wordsOf), { words: 'Waiting on its helper', tone: 'waiting' });
  // Done: how long it took and who helped; a helper says whom it replied to.
  const called = '2026-12-17T15:00:00Z';
  const replied = '2026-12-17T15:02:45Z';
  assert.deepEqual(
    cardStatus({ ...base, state: 'replied', calledAt: called, repliedAt: replied, children: [{ name: 'Law Checker', state: 'replied' }] }, null, wordsOf),
    { words: 'Replied with Law Checker · 2m 45s', tone: 'done' },
  );
  assert.equal(cardStatus({ ...base, state: 'replied', calledAt: called, repliedAt: replied }, null, wordsOf).words, 'Replied in 2m 45s');
  assert.equal(cardStatus({ ...base, state: 'replied' }, null, wordsOf).words, 'Replied');
  assert.equal(
    cardStatus({ ...base, state: 'replied', askedBy: 'Issue Spotter', calledAt: called, repliedAt: replied }, null, wordsOf, false).words,
    'Replied to Issue Spotter',
  );
  assert.equal(
    cardStatus({ ...base, state: 'replied', children: [{ name: 'A', state: 'replied' }, { name: 'B', state: 'replied' }] }, null, wordsOf).words,
    'Replied with A and B',
  );
  assert.deepEqual(cardStatus({ ...base, state: 'stopped' }, null, wordsOf), { words: 'Stopped', tone: 'quiet' });
  // A failure says it in the row's one line, naming who carried on.
  assert.deepEqual(cardStatus({ ...base, state: 'failed', askedBy: 'Lawexa' }, null, wordsOf), { words: 'Couldn’t reply. Lawexa carried on without it.', tone: 'failed' });
  assert.equal(cardStatus({ ...base, state: 'failed', askedBy: 'Issue Spotter' }, null, wordsOf, false).words, 'Couldn’t reply. Issue Spotter carried on without it.');
  assert.equal(cardStatus({ ...base, state: 'running' }, { steps: [], writing: true }, wordsOf).tone, 'working');
});

test('a call’s length reads in seconds, minutes and seconds, then hours and minutes', () => {
  assert.equal(spanWords(40_000), '40s');
  assert.equal(spanWords(165_000), '2m 45s');
  assert.equal(spanWords(3_900_000), '1h 5m');
  assert.equal(spanWords(-1), '0s');
});

test('a running agent with no turn to follow says what is true, without a spinner', () => {
  const base = { waitingFor: null, executionId: null };
  // Its helper replied and it has not been woken to read the reply yet (Backend's three-deep run).
  assert.deepEqual(cardStatus({ ...base, state: 'running', children: [{ name: 'Case Finder', state: 'replied' }] }, null, wordsOf), { words: 'Case Finder replied', tone: 'waiting' });
  // Not started, or a helper still out: no claim of work.
  assert.deepEqual(cardStatus({ ...base, state: 'running', children: [] }, null, wordsOf), { words: 'Starting', tone: 'waiting' });
  assert.deepEqual(cardStatus({ ...base, state: 'running', children: [{ name: 'Case Finder', state: 'replied' }, { name: 'Law Checker', state: 'running' }] }, null, wordsOf), { words: 'Starting', tone: 'waiting' });
  // With a turn to follow, the stream's words as before.
  assert.equal(cardStatus({ ...base, executionId: 'exec-1', state: 'running' }, { steps: [], writing: true }, wordsOf).words, 'Writing its reply');
});

test('the line over the box counts every agent still at it, then says Lawexa writes', () => {
  const row = (state: 'running' | 'waiting' | 'replied' | 'stopped' | 'failed') => ({ state });
  assert.equal(pillLine([row('running')]), '1 agent working');
  // A waiting agent is still at it: Issue Spotter waits on Law Checker, who works.
  assert.equal(pillLine([row('waiting'), row('running')]), '2 agents working');
  assert.equal(pillLine([row('replied'), row('running'), row('failed')]), '1 agent working');
  assert.equal(pillLine([row('replied'), row('replied')]), 'Lawexa is writing your answer');
  assert.equal(pillLine([row('running')], 1), '1 agent working · 1 message queued');
  assert.equal(pillLine([row('running'), row('running')], 2), '2 agents working · 2 messages queued');
  assert.deepEqual(['running', 'waiting', 'replied', 'stopped', 'failed'].map((state) => settled({ state: state as 'running' })), [false, false, true, true, true]);
});

test('the clock starts at the earliest call and reads in minutes and seconds', () => {
  assert.equal(deckStartedAt([{ calledAt: '2026-11-25T22:00:10Z' }, { calledAt: '2026-11-25T22:00:04Z' }, { calledAt: null }]), Date.parse('2026-11-25T22:00:04Z'));
  assert.equal(deckStartedAt([{ calledAt: null }]), null);
  assert.equal(elapsedWords(7_400), '0:07');
  assert.equal(elapsedWords(102_000), '1:42');
  assert.equal(elapsedWords(-5), '0:00');
  assert.equal(elapsedWords(3_725_000), '1:02:05');
  assert.equal(elapsedWords(163_621_000), '45:27:01');
});
