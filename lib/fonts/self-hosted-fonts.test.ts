import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Card 8255ed8f (2 Dec 2026): the GitHub build failed once fetching a font from
 * Google. Every typeface is served from app/fonts now, so the build fetches
 * nothing. Pinned in the sources: next/font runs only inside a Next build. */

const root = process.cwd();
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');

test('no app code loads a font from Google at build time', () => {
  // Built in two parts so this file does not match itself.
  const pattern = ['from ["\']next/font', 'google["\']'].join('/');
  const run = () => execFileSync('git', ['grep', '--untracked', '-l', '-E', pattern, '--', '*.ts', '*.tsx', ':!node_modules'], { cwd: root, encoding: 'utf8' });
  // git grep exits 1 when nothing matches.
  assert.throws(run, (error: { status?: number }) => error.status === 1);
});

test('each family is two faces with one name: latin preloaded, the other characters fetched when needed', () => {
  const files = [
    ['app/fonts/site.ts', ['Comfortaa', 'Fraunces']],
    ['app/wrapped/fonts.ts', ['Unbounded', 'Inter']],
  ] as const;
  for (const [path, families] of files) {
    const source = read(path);
    for (const family of families) {
      const stem = family.toLowerCase();
      const faces = source.split('localFont(').slice(1).filter((call) => call.includes(`${stem}-`));
      assert.equal(faces.length, 2, `${family}: two faces`);
      // The other characters come first: where ranges overlap, the face defined last (latin) wins.
      const [rest, latin] = faces;
      for (const half of ['latin', 'rest']) {
        const name = `${stem}-${half}.woff2`;
        assert.ok(existsSync(join(root, 'app', 'fonts', name)), name);
        assert.ok((half === 'latin' ? latin : rest).includes(`/${name}`), `${name} in its face`);
      }
      assert.match(rest, /preload: false,/);
      assert.match(rest, /adjustFontFallback: false,/);
      assert.doesNotMatch(latin, /preload: false/);
      for (const face of faces) assert.match(face, new RegExp(`prop: ["']font-family["'], value: ["']${family}["']`));
      assert.match(latin, /unicode-range["'], value: ["']U\+0000-00FF,/);
      assert.ok(existsSync(join(root, 'app', 'fonts', `OFL-${family}.txt`)), `${family} licence`);
    }
  }
});

test('the weights and axes next/font/google asked for are kept', () => {
  const site = read('app', 'fonts', 'site.ts');
  assert.equal(site.match(/weight: "300 700",/g)?.length, 2, 'Comfortaa 300-700');
  assert.equal(site.match(/weight: "100 900",/g)?.length, 2, 'Fraunces 100-900 (with opsz, SOFT and WONK in the file)');
  const wrapped = read('app', 'wrapped', 'fonts.ts');
  for (const [stem, weight] of [['unbounded', '700'], ['unbounded', '900'], ['inter', '500'], ['inter', '700']]) {
    for (const half of ['latin', 'rest']) {
      assert.match(wrapped, new RegExp(`\\{ path: '\\.\\./fonts/${stem}-${half}\\.woff2', weight: '${weight}' \\},`));
    }
  }
  // The variables the CSS reads are unchanged, and every face's class reaches the page.
  for (const name of ['--font-comfortaa', '--font-fraunces']) assert.match(site, new RegExp(`variable: "${name}",`));
  for (const name of ['--font-wrapped-display', '--font-wrapped-body']) assert.match(wrapped, new RegExp(`variable: '${name}',`));
  assert.match(read('app', 'layout.tsx'), /className=\{siteFontVariables\}/);
  assert.match(read('app', 'wrapped', 'layout.tsx'), /`wrapped-root \$\{wrappedFontVariables\}`/);
});
