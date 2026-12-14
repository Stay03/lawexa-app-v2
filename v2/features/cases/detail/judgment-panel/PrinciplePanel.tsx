'use client';

import { useQuery } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChatSidePanel } from '@/v2/features/conversations/conversation/side-panel/ChatSidePanel';
import { casesQueries } from '../../queries';
import { useJudgmentHighlight } from '../../report/use-judgment-highlight';
import { CaseText } from '../case-text';
import { CaseEndContent, type CaseLockReader } from '../states';
import { JUDGMENT_FILLER_AFTER, JUDGMENT_FILLER_BEFORE, type PrincipleOpening } from './principle-panel';

/**
 * PrinciplePanel — a case principle's place in its judgment (Stay, 11
 * December 2026, thread 0030534a), in the chat's side panel frame: beside the
 * reading on a computer, the sheet from the bottom on a phone. Back closes it.
 *
 *   judgment  the whole judgment, scrolled to the passage and painted, by the
 *             full-judgment page's own finder (use-judgment-highlight.ts)
 *   locked    the passage alone in the middle, made-up text blurred above and
 *             below it, and the offer (principle-panel.ts explains why the
 *             blurred text is made up)
 */
export function PrinciplePanel({
  slug,
  caseName,
  opening,
  reader,
  more,
}: {
  slug: string;
  caseName: string;
  opening: PrincipleOpening;
  /** Who a locked panel's offer is for; ignored for the whole judgment. */
  reader: CaseLockReader;
  /** How many principles the page does not show, for the offer's words. */
  more: number;
}) {
  return (
    // A locked reader sees one passage, not the judgment: the title says so.
    <ChatSidePanel label="Judgment" title={opening.kind === 'judgment' ? 'Full judgment' : 'From the judgment'} subtitle={caseName}>
      {opening.kind === 'judgment' ? (
        <JudgmentText slug={slug} quote={opening.quote} />
      ) : (
        <LockedPassage passage={opening.passage} reader={reader} more={more} />
      )}
    </ChatSidePanel>
  );
}

function JudgmentText({ slug, quote }: { slug: string; quote: string }) {
  const query = useQuery(casesQueries.report(slug));
  const text = query.data?.data?.full_report?.full_text?.trim() ?? '';
  const { attach, located } = useJudgmentHighlight(text ? quote : null);

  if (query.isPending) {
    return (
      <div aria-busy className="flex flex-col gap-3 px-5 py-5" aria-label="Loading the judgment">
        {[100, 96, 92, 98, 60, 0, 100, 94, 97, 88, 70].map((width, index) =>
          width ? <Skeleton key={index} className="h-3.5" style={{ width: `${width}%` }} /> : <div key={index} className="h-2" />,
        )}
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-col items-start gap-3 px-5 py-6">
        <p className="text-sm text-muted-foreground">The judgment could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!text) {
    return <p className="px-5 py-6 text-sm text-muted-foreground">This case has no full judgment in the library yet.</p>;
  }
  return (
    <div className="v2-case-doc px-5 py-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      {located === 'miss' ? (
        <p className="mb-3 text-sm text-muted-foreground">That passage could not be found in this text.</p>
      ) : null}
      <div ref={attach} className="doc-prose">
        <CaseText value={text} />
      </div>
    </div>
  );
}

function LockedPassage({ passage, reader, more }: { passage: string; reader: CaseLockReader; more: number }) {
  return (
    <div className="v2-case-doc flex min-h-full flex-col px-5 pt-5 xl:pb-6">
      <Filler paragraphs={JUDGMENT_FILLER_BEFORE} />
      {/* In the judgment's own text, with the whole judgment's wash on its
          words (Stay, 13 December 2026: option a), in the middle of the panel
          when it opens; the scroll margin keeps it clear of the offer below. */}
      <div ref={centre} className="doc-prose my-3 scroll-mb-72">
        <CaseText value={passage} marked />
      </div>
      <Filler paragraphs={JUDGMENT_FILLER_AFTER} />
      {/* Pinned to the panel's foot over the blur (Stay: "so there is an
          upgrade message"), so it shows without a scroll, in the page end's look
          (look D). On a phone only, where the sheet covers the page: on a
          computer the case's end (CaseEnd) shows beside the panel, the page's
          one offer. */}
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-popover from-75% to-transparent px-5 pt-10 pb-[max(1.25rem,env(safe-area-inset-bottom))] xl:hidden">
        <div className="flex flex-col items-center text-center">
          <CaseEndContent reader={reader} more={more} compact />
        </div>
      </div>
    </div>
  );
}

/** A stable ref, so it runs once, when the passage is first drawn. */
function centre(node: HTMLElement | null) {
  node?.scrollIntoView({ block: 'center' });
}

/** Made-up judgment-shaped text under a blur: a hint of the page, none of the case. */
function Filler({ paragraphs }: { paragraphs: readonly string[] }) {
  return (
    <div aria-hidden className="doc-prose pointer-events-none flex flex-col gap-3 blur-[5px] select-none">
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </div>
  );
}
