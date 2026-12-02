import type { JSONContent } from '@tiptap/core';

import { markdownToDoc } from '@/v2/features/conversations/conversation/draft/markdown-to-doc';
import type { TemplateSegment } from '@/types/private-items';

/**
 * A template's text as a document, read the way a draft in chat is read
 * (markdown-to-doc.ts): bold, centred lines, signature tables and clause
 * indents, the library template format (Techlead, 2 December 2026, thread
 * 9ae498ae: a template drafted in chat showed `<p style="text-align: center">`
 * and `**BETWEEN:**` as typed text, and so did any uploaded template whose
 * layout was kept).
 *
 * The blanks come from Backend's segments, never from guessing at square
 * brackets, so "[2024] LPELR" stays text. Each blank goes into the Markdown as
 * a token of private-use characters, so no Markdown rule can read a blank's
 * name as a link or emphasis, and comes back out as text carrying a `blank`
 * mark that names it. The mark is the first one on its text, so the run's
 * other marks (bold, a font) wrap the blank's chip.
 */

// Not U+E000: markdown-to-doc keeps that one for line breaks inside an aligned line.
const OPEN = '\uF8E0';
const CLOSE = '\uF8E1';
const TOKEN = /\uF8E0(\d+)\uF8E1/g;

/** The template's Markdown with each blank as a token, and the blanks' names by token number. */
export function templateMarkdown(segments: readonly TemplateSegment[]): { markdown: string; names: string[] } {
  const names: string[] = [];
  const markdown = segments
    .map((segment) => {
      if (segment.type === 'text') return segment.text;
      names.push(segment.name);
      return `${OPEN}${names.length - 1}${CLOSE}`;
    })
    .join('');
  return { markdown, names };
}

/** The document with each token's text split out as the blank's name, marked `blank`. */
export function withBlanks(node: JSONContent, names: readonly string[]): JSONContent {
  if (!node.content) return node;
  const content: JSONContent[] = [];
  for (const child of node.content) {
    if (child.type !== 'text' || !child.text?.includes(OPEN)) {
      content.push(withBlanks(child, names));
      continue;
    }
    let at = 0;
    for (const match of child.text.matchAll(TOKEN)) {
      const start = match.index ?? 0;
      if (start > at) content.push({ ...child, text: child.text.slice(at, start) });
      const name = names[Number(match[1])];
      if (name !== undefined) {
        content.push({ ...child, text: name, marks: [{ type: 'blank', attrs: { name } }, ...(child.marks ?? [])] });
      }
      at = start + match[0].length;
    }
    if (at < child.text.length) content.push({ ...child, text: child.text.slice(at) });
  }
  return { ...node, content };
}

/** A template's segments as the document the template pages draw. */
export function templateDoc(segments: readonly TemplateSegment[]): JSONContent {
  const { markdown, names } = templateMarkdown(segments);
  return withBlanks(markdownToDoc(markdown), names);
}
