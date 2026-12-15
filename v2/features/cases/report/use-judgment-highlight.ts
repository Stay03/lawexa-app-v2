'use client';

import { useCallback, useState } from 'react';

import { indexRendered, locateAllQuotes } from '@/lib/utils/quote-locator';

/** The highlight a principle's passage is painted with (case-document.css). */
export const JUDGMENT_HIGHLIGHT = 'judgment-passage';

export type QuoteLocated = 'idle' | 'hit' | 'miss';

/**
 * Find a principle's passage in a rendered judgment, paint it and bring it to
 * the middle of the view. The full-judgment page (`?p=`) and the case page's
 * judgment panel use this one hook, so both find the same span the same way.
 *
 * `quote` is the principle's `verbatim_quote_key`, or its raw `verbatim_quote`
 * when the key is missing (CaseReportScreen explains why the key comes first).
 *
 * A callback ref, because the work needs the rendered DOM and setting state
 * from an effect is banned here. React 19 runs the returned function on
 * detach, so the highlight goes when the text does.
 *
 * `CSS.highlights` paints without touching the DOM: no elements, no
 * attributes, nothing for React to reconcile.
 *
 * Centred, not `start`: a Range carries no scroll-margin, so the passage would
 * otherwise sit under a sticky bar. `scrollIntoView` scrolls every scrolling
 * box round the passage, so inside the panel it moves the panel's own body.
 */
export function useJudgmentHighlight(quote: string | null) {
  const [located, setLocated] = useState<QuoteLocated>('idle');
  const attach = useCallback(
    (container: HTMLElement | null) => {
      if (!container || !quote) return;
      const registry = typeof CSS !== 'undefined' ? CSS.highlights : undefined;
      const ranges = locateAllQuotes(indexRendered(container), quote);
      if (ranges.length === 0) {
        setLocated('miss');
        return;
      }
      setLocated('hit');
      registry?.set(JUDGMENT_HIGHLIGHT, new Highlight(...ranges));
      ranges[0].startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return () => {
        registry?.delete(JUDGMENT_HIGHLIGHT);
      };
    },
    [quote],
  );
  return { attach, located };
}
