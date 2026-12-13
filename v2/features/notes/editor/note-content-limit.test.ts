import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { NOTE_CONTENT_LIMIT, isOverContentLimit } from './autosave-machine';

/* A note holds up to 1MB of characters (Stay, 13 December 2026, thread e425b882). TEST DATA. */

const body = (length: number) => ({ title: 'TEST DATA note', content: 'x'.repeat(length) });

test('the limit is 1,048,576 characters', () => {
  assert.equal(NOTE_CONTENT_LIMIT, 1_048_576);
});

test('saving pauses only above 1,048,576 characters', () => {
  assert.equal(isOverContentLimit(body(1_048_575)), false);
  assert.equal(isOverContentLimit(body(1_048_576)), false, 'exactly the limit still saves');
  assert.equal(isOverContentLimit(body(1_048_577)), true);
  assert.equal(isOverContentLimit(body(2_000_000)), true);
});

test('the autosave pause and the editor notice both read the one limit', () => {
  const pause = readFileSync(join(process.cwd(), 'v2', 'features', 'notes', 'editor', 'use-autosave-pause.ts'), 'utf8');
  assert.match(pause, /const next = isOverContentLimit\(draft\);/);
  const screen = readFileSync(join(process.cwd(), 'v2', 'features', 'notes', 'editor', 'NoteEditorScreen.tsx'), 'utf8');
  assert.match(screen, /A note holds up to \{NOTE_CONTENT_LIMIT\.toLocaleString\(\)\} characters\./);
  assert.match(screen, /Saving is paused until this note is shorter\. Anything already saved is\s+not affected\./);
});
