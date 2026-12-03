import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/* Techlead's review of the share cards (2 Dec 2026, thread 44c7dd83): a real
 * card is kept briefly, a fallback never; every card read times out; no card
 * draws words from its link. Pinned in the sources (the routes are TSX). */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routes(path);
    return name === 'route.tsx' ? [path] : [];
  });
}

test('a real card is kept ten minutes and a fallback is never kept', () => {
  const card = read('app', 'api', 'og', '_card', 'link-card.tsx');
  assert.match(card, /export const CARD_CACHE = 'public, max-age=600, s-maxage=600';/);
  assert.match(card, /export const FALLBACK_CACHE = 'no-store';/);
  // A card that can turn private is not kept either (2 Dec 2026, thread 44c7dd83).
  assert.match(card, /headers: \{ 'Cache-Control': fallback \|\| canTurnPrivate \? FALLBACK_CACHE : CARD_CACHE \}/);
});

test('every route that reads data marks the card it draws on a failed read as a fallback', () => {
  const all = routes(join(process.cwd(), 'app', 'api', 'og'));
  assert.ok(all.length >= 11, String(all.length));
  for (const path of all) {
    const source = readFileSync(path, 'utf8');
    if (!/await fetch\w+\(/.test(source)) continue;
    assert.match(source, /\{ fallback: (true|Boolean\(from\) && !challenge) \}/, path);
  }
});

test('no card route reads free text from its query string', () => {
  for (const path of routes(join(process.cwd(), 'app', 'api', 'og'))) {
    const params = [...readFileSync(path, 'utf8').matchAll(/searchParams\.get\('([a-z]+)'\)/g)].map((m) => m[1]);
    for (const name of params) assert.ok(['view', 'from'].includes(name), `${path}: ${name}`);
  }
  const quiz = read('app', 'api', 'og', 'quiz', '[quizUuid]', 'route.tsx');
  assert.match(quiz, /const ATTEMPT = \/\^\[A-Za-z0-9-\]\{8,64\}\$\/;/);
  assert.match(quiz, /const from = raw && ATTEMPT\.test\(raw\) \? raw : null;/);
});

test('every card read gives up after a few seconds', () => {
  const server = read('lib', 'api', 'server.ts');
  assert.match(server, /export const CARD_READ_TIMEOUT_MS = 4000;/);
  assert.equal(server.match(/signal: AbortSignal\.timeout\(CARD_READ_TIMEOUT_MS\)/g)?.length, 8);
});
