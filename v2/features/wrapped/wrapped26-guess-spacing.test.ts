import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Card 02b: "You guessed ..." sat 24 px above the big number, whose line
 * height is 0.9, so the digits crowded the line (card 0820646a). The gap is
 * now 56 px, the same as the gap between the number and the line below it. */

const source = readFileSync(join(process.cwd(), 'components', 'wrapped26', 'slides.tsx'), 'utf8');
const start = source.indexOf('export function RevealSlide(');
const slides = source.slice(start, source.indexOf('// ── 03 make it physical', start));

test('02b: the guessed line sits as far above the big number as the reveal line sits below it', () => {
  const above = slides.match(/data-a="guessed" className="w26-label" style=\{\{ marginBottom: (\d+) \}\}/);
  const below = slides.match(/data-a="line" className="w26-body" style=\{\{ marginTop: (\d+),/);
  assert.ok(start >= 0 && above && below, 'both 02b spacings are found');
  assert.equal(above[1], '56');
  assert.equal(above[1], below[1]);
});
