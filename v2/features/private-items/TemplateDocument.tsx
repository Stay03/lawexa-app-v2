'use client';

import { useCallback, useMemo, type MouseEvent } from 'react';

import { cn } from '@/lib/utils';
import type { TemplateSegment } from '@/types/private-items';
import { BlankMarkContext, DiffDocument } from '@/v2/features/conversations/conversation/draft/DraftChangesView';
import { templateDoc } from './template-doc';

/**
 * A template's text, as a page, with every blank drawn as a marked chip
 * (Arthur's pages, 19 November 2026). The text is read as a draft in chat is
 * read (template-doc.ts, markdown-to-doc.ts), so a template's bold, centred
 * lines, signature table and clause indents show as a real template does, not
 * as typed tags (Techlead, 2 December 2026). Blanks come from `segments`,
 * never from guessing at square brackets, so "[2024] LPELR" stays text.
 *
 * `selected` marks one blank's chips more strongly; `onBlank` makes the chips
 * buttons (Check the blanks). `onSelectText` reports text the person selects,
 * so it can become a blank. `compact` is the small preview beside a form.
 */
export function TemplateDocument({
  segments,
  selected = null,
  onBlank,
  onSelectText,
  compact = false,
  className,
}: {
  segments: readonly TemplateSegment[];
  selected?: string | null;
  onBlank?: (name: string) => void;
  onSelectText?: (text: string) => void;
  compact?: boolean;
  className?: string;
}) {
  const doc = useMemo(() => templateDoc(segments), [segments]);
  const drawBlank = useCallback(
    (name: string) => <BlankChip name={name} selected={selected === name} onClick={onBlank} />,
    [selected, onBlank],
  );
  const reportSelection = (event: MouseEvent<HTMLDivElement>) => {
    if (!onSelectText) return;
    const text = window.getSelection()?.toString().trim() ?? '';
    if (text && event.currentTarget.contains(window.getSelection()?.anchorNode ?? null)) onSelectText(text);
  };
  return (
    <div
      onMouseUp={reportSelection}
      onTouchEnd={() => {
        const text = window.getSelection()?.toString().trim() ?? '';
        if (text && onSelectText) onSelectText(text);
      }}
      className={cn(
        'rounded-xl border border-border bg-background text-foreground',
        compact ? 'px-4 py-3' : 'px-5 py-6 shadow-xs sm:px-8 sm:py-8',
        className,
      )}
    >
      <BlankMarkContext value={drawBlank}>
        <DiffDocument
          diff={doc}
          className={cn(
            'font-serif [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
            compact ? 'text-xs leading-relaxed prose-p:my-2 prose-headings:my-2' : 'text-[15px] leading-[1.75]',
          )}
        />
      </BlankMarkContext>
    </div>
  );
}

function BlankChip({ name, selected, onClick }: { name: string; selected: boolean; onClick?: (name: string) => void }) {
  const look = cn(
    'mx-0.5 inline rounded-md px-1.5 py-0.5 font-sans text-[12px] font-semibold tracking-wide whitespace-nowrap ring-1 ring-inset transition-colors',
    selected
      ? 'bg-primary text-primary-foreground ring-primary'
      : 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-400/15 dark:text-amber-200 dark:ring-amber-400/40',
  );
  if (!onClick) return <span className={look}>{name}</span>;
  return (
    <button type="button" onClick={() => onClick(name)} aria-pressed={selected} className={cn(look, 'cursor-pointer hover:ring-primary')}>
      {name}
    </button>
  );
}
