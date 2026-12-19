import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import type { MentionChip } from '@/lib/utils/collab';
import { rehypeTableColumns } from '@/v2/features/conversations/conversation/markdown/rehype-table-columns';
import { ScrollTable } from '@/v2/features/conversations/conversation/markdown/scroll-table';
import { rehypeChannelMentions } from './rehype-mentions';

/* Stay, 19 December 2026, on a thread post seen on a phone: "this is a mess
 * something clean professional and standard". The columns squeezed to fit, so
 * "85.3 / 88.9" went over 3 lines and the long label one word per line. He
 * picked look A: the table scrolls in its own box, its first column stays in
 * place, numbers never break. Threads, channels and radar reports now draw the
 * chat answer's table (ScrollTable, rehype-table-columns, chat-table.css). */

const read = (...parts: string[]) =>
  readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');

const SCORES = [
  '@staynjokede All scores, with a total for each group.',
  '',
  '| Test | Haiku | 23a | 24a | 24b | 24c |',
  '| --- | --- | --- | --- | --- | --- |',
  '| December chats (110) | 92.8 / 92.3 | 85.3 / 88.9 | 85.6 / 89.3 | 86.3 / 90.4 | 85.6 / 86.3 |',
  '| Old model misses (43) | 92.6 / 97.2 | 74.9 / 95.6 | 91.7 / 95.2 | 85.2 / 98.6 | 82.5 / 94.7 |',
  '| **Group total** | **92.9** / 92.6 | **84.9** / 89.4 | **86.0** / 89.9 | **86.4** / 91.1 | **85.6** / 86.9 |',
].join('\n');

const CHIPS = new Map<string, MentionChip>([
  ['staynjokede', { label: 'Stay Njokede', uuid: '4505e79e-97fc-4da3-9de2-9b2eb3e59608', username: 'staynjokede' }],
]);

/** The thread renderer's own pipeline: mentions, then the table's column marks. */
const renderThread = (text: string) =>
  renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm, remarkBreaks],
        rehypePlugins: [rehypeChannelMentions(CHIPS, null), rehypeTableColumns],
        components: { table: ScrollTable },
      },
      text,
    ),
  );

test("a thread post's table sits in its own sideways scroller, marked wide, with its scores as numbers", () => {
  const html = renderThread(SCORES);
  assert.match(html, /<div class="v2-chat-table"><div class="v2-chat-table-frame"><div class="v2-chat-table-scroll">/);
  // Six columns: on a phone the first column stays in place (chat-table.css).
  assert.match(html, /<table class="my-0 v2-table-wide">/);
  // Every score column is a number column, so "85.3 / 88.9" never breaks.
  assert.equal((html.match(/<th class="v2-cell-num">/g) ?? []).length, 5);
  assert.match(html, /<td class="v2-cell-num">85.3 \/ 88.9<\/td>/);
  assert.match(html, /<td class="v2-cell-num"><strong>92.9<\/strong> \/ 92.6<\/td>/);
  // The test names are text: the kept first column.
  assert.match(html, /<th>Test<\/th>/);
  // The mention above the table is still a chip.
  assert.match(html, /lawexa-mention/);
});

test('threads, channels and radar reports draw the chat answer table; their own table styles are gone', () => {
  const thread = read('v2', 'features', 'channels', 'feed', 'LawexaMessageContent.tsx');
  assert.match(thread, /const COMPONENTS: Components = \{ table: ScrollTable \};/);
  assert.match(thread, /rehypeChannelMentions\(buildMentionChips\(metadata\), viewerUuid\), rehypeTableColumns\]/);
  assert.match(thread, /const REHYPE_PLAIN: PluginList = \[rehypeTableColumns\];/);
  assert.match(thread, /import '@\/v2\/features\/conversations\/conversation\/markdown\/chat-table\.css';/);
  // The squeeze came from the prose table turned into a block; it is gone.
  assert.doesNotMatch(thread, /prose-table:/);

  const report = read('v2', 'features', 'radars', 'report', 'ReportMarkdown.tsx');
  assert.match(report, /table: ScrollTable,/);
  assert.match(report, /const REHYPE_PLUGINS = \[rehypeTableColumns\];/);
  assert.match(report, /import '@\/v2\/features\/conversations\/conversation\/markdown\/chat-table\.css';/);
  const reportCss = read('v2', 'features', 'radars', 'report', 'report.css');
  // A report table rule at `.report-prose th` would outrank `.v2-chat-table th`.
  assert.doesNotMatch(reportCss, /report-table|\.report-prose (table|th|td)\b/);
  // Lining figures in a report table: the body's old-style 'onum' made a score column uneven.
  assert.match(reportCss, /\.report-prose \.v2-chat-table \{\s*font-family: var\(--font-sans\);\s*font-feature-settings: 'kern', 'liga', 'calt';\s*\}/);
});
