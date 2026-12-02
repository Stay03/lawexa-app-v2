import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* A read that can turn from public to private is never kept, and neither is
 * its card (Lucy's live check, 2 Dec 2026, thread 44c7dd83). Pinned in the
 * sources: the fetch cache is Next's and the routes are TSX. */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

/** The source of one exported function in lib/api/server.ts, to its closing line. */
function fn(server: string, name: string): string {
  const start = server.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, name);
  return server.slice(start, server.indexOf('\n}\n', start));
}

test('the chat, radar, quiz, invite and challenge reads are never cached', () => {
  const server = read('lib', 'api', 'server.ts');
  for (const name of ['fetchConversationForMetadata', 'fetchScanForMetadata', 'fetchQuizPreviewForMetadata', 'fetchInviteForMetadata', 'fetchQuizChallengeForMetadata']) {
    const body = fn(server, name);
    assert.match(body, /cache: 'no-store'/, name);
    assert.doesNotMatch(body, /revalidate/, name);
  }
});

test('their share images are not kept either', () => {
  const card = read('app', 'api', 'og', '_card', 'link-card.tsx');
  assert.match(card, /'Cache-Control': fallback \|\| canTurnPrivate \? FALLBACK_CACHE : CARD_CACHE/);
  for (const route of [['c', '[conversationId]'], ['radars', '[radarUuid]', '[scanUuid]'], ['join', '[code]'], ['quiz', '[quizUuid]']]) {
    assert.match(read('app', 'api', 'og', ...route, 'route.tsx'), /canTurnPrivate: true/, route.join('/'));
  }
});
