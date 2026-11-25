'use client';

import { cn } from '@/lib/utils';
import type { AdminTemplateReadingReport } from '@/types/admin-templates';
import { foundByLabel, leakMarks, leakStatusOf, leakSummary, leftoverSegments, paragraphsOf, unplacedLeftovers, verbatimLine } from './leak-model';
import { TemplateLeakBadge } from './TemplatesTable';

/**
 * The leak check on a text (Backend's template-structural API, 25 November
 * 2026): the result in a line, then the text numbered by paragraph as Backend
 * numbers it, with the facts left in marked where they sit and the paragraphs
 * that tell the original case's story tinted. What Lawexa's reading changed
 * follows: the drafting notes it wrote in, and its corrections.
 */
export function TemplateLeakView({
  text,
  status,
  report,
}: {
  text: string;
  status: unknown;
  report: AdminTemplateReadingReport | null | undefined;
}) {
  const leak = leakStatusOf(status);
  const paragraphs = paragraphsOf(text);
  const marks = leakMarks(report);
  const unplaced = unplacedLeftovers(report);
  const checked = Boolean(report?.leak.checked);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <TemplateLeakBadge status={leak} />
        <span>{leakSummary(leak, report)}</span>
        {report && checked && verbatimLine(report) ? <span className="text-muted-foreground">{verbatimLine(report)}</span> : null}
        {report?.reread ? <span className="text-muted-foreground">· Read twice</span> : null}
      </div>

      {/* Facts the review found with no usable paragraph number: they cannot be marked in place. */}
      {unplaced.length > 0 ? (
        <div className="space-y-1.5 rounded-md border border-red-200 px-3 py-2 dark:border-red-900/60">
          <p className="text-xs font-medium text-red-700 dark:text-red-400">Found somewhere in the text</p>
          <ul className="flex flex-wrap gap-1.5 text-xs">
            {unplaced.map((leftover, at) => (
              <li key={at} className="rounded-md border border-red-200 bg-background px-1.5 py-0.5 text-red-700 dark:border-red-900/60 dark:text-red-400">
                {foundByLabel(leftover.foundBy)}: {leftover.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {paragraphs.length === 0 ? (
        <p className="rounded-md border px-3 py-6 text-center text-sm text-muted-foreground">This template has no text yet.</p>
      ) : (
        <ol className="max-h-[560px] space-y-1 overflow-y-auto rounded-md border p-2 text-sm leading-relaxed">
          {paragraphs.map((paragraph, index) => {
            const number = index + 1;
            const mark = marks.get(number);
            const flagged = Boolean(mark && mark.leftovers.length > 0);
            return (
              <li
                key={number}
                className={cn(
                  'grid grid-cols-[2.5rem_minmax(0,1fr)] gap-2 rounded-md px-2 py-1.5',
                  flagged && 'bg-red-50 dark:bg-red-950/40',
                  !flagged && mark?.story && 'bg-amber-50 dark:bg-amber-950/30',
                )}
              >
                <span className="pt-px text-right text-xs tabular-nums text-muted-foreground">{number}</span>
                <div className="min-w-0 space-y-1">
                  <p className="whitespace-pre-wrap">
                    {mark && mark.leftovers.length > 0
                      ? leftoverSegments(paragraph, mark.leftovers.map((leftover) => leftover.text)).map((segment, at) =>
                          segment.leftover ? (
                            <mark key={at} className="rounded bg-red-200/80 px-0.5 text-foreground dark:bg-red-900/70">
                              {segment.text}
                            </mark>
                          ) : (
                            <span key={at}>{segment.text}</span>
                          ),
                        )
                      : paragraph}
                  </p>
                  {mark ? (
                    <ul className="flex flex-wrap gap-1.5 text-xs">
                      {mark.leftovers.map((leftover, at) => (
                        <li key={at} className="rounded-md border border-red-200 bg-background px-1.5 py-0.5 text-red-700 dark:border-red-900/60 dark:text-red-400">
                          {foundByLabel(leftover.foundBy)}: {leftover.text}
                        </li>
                      ))}
                      {mark.story ? (
                        <li className="rounded-md border border-amber-200 bg-background px-1.5 py-0.5 text-amber-800 dark:border-amber-900/60 dark:text-amber-400">
                          Tells the original case
                        </li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* A scan-only check has no structure (Backend): the notes show only for a template read under the new rules. */}
      {report?.structure ? <ReadingNotes structure={report.structure} /> : null}
    </div>
  );
}

/** What Lawexa's reading changed: drafting notes it wrote in, and wording it corrected, with where. */
function ReadingNotes({ structure }: { structure: NonNullable<AdminTemplateReadingReport['structure']> }) {
  if (structure.instructions.length === 0 && structure.corrections.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {structure.instructions.length > 0 ? (
        <section className="space-y-2 rounded-lg border p-4">
          <h3 className="text-sm font-medium">Drafting notes Lawexa wrote in</h3>
          <ul className="space-y-2 text-sm">
            {structure.instructions.map((note, at) => (
              <li key={at} className="space-y-0.5">
                <p className="text-xs text-muted-foreground">
                  {note.paragraphs[0] === note.paragraphs[1] ? `Paragraph ${note.paragraphs[0]}` : `Paragraphs ${note.paragraphs[0]} to ${note.paragraphs[1]}`}
                </p>
                <p>{note.text}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {structure.corrections.length > 0 ? (
        <section className="space-y-2 rounded-lg border p-4">
          <h3 className="text-sm font-medium">Wording Lawexa corrected</h3>
          <ul className="space-y-2 text-sm">
            {structure.corrections.map((correction, at) => (
              <li key={at} className="space-y-0.5">
                <p className="text-xs text-muted-foreground">Paragraph {correction.paragraph}</p>
                <p>
                  <del className="text-muted-foreground">{correction.original}</del> <span className="text-muted-foreground">became</span>{' '}
                  <ins className="no-underline">{correction.corrected}</ins>
                </p>
                <p className="text-xs text-muted-foreground">{correction.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
