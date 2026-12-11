import type { CaseDetail, ReportPrinciple } from '@/types/case';

/**
 * What a case principle opens (Stay, 11 December 2026, thread 0030534a): the
 * row shows the principle alone, and a click opens the judgment in a side
 * panel at the passage the principle was drawn from.
 *
 *   judgment   a reader with the full case: the whole judgment, scrolled to
 *              the passage and painted (the full-judgment page's own finder)
 *   locked     a guest, or a member without a paid plan: the passage alone,
 *              between blurred filler, with the offer under it
 *
 * A principle with nothing to open is not a button: a full reader's principle
 * without the stored span to find it by, or in a case without its judgment;
 * a locked reader's principle without its passage.
 */
export type PrincipleOpening = { kind: 'judgment'; quote: string } | { kind: 'locked'; passage: string };

/** Which panel a principle's click asks for (`?side=principle:{ref}`). */
export type PrincipleRef = number | 'first';

/**
 * The span a full reader's panel looks for: the key first, the raw quote when
 * the key is missing (CaseReportScreen explains the order). Null when the case
 * has no judgment or the principle no span: then the row opens nothing.
 */
export function judgmentQuote(
  principle: Pick<ReportPrinciple, 'verbatim_quote_key' | 'verbatim_quote'>,
  hasJudgment: boolean,
): string | null {
  if (!hasJudgment) return null;
  return principle.verbatim_quote_key?.trim() || principle.verbatim_quote?.trim() || null;
}

/** A locked reader's passage, or null when the principle came without one. */
export function lockedPassage(window: string | null | undefined): string | null {
  return window?.trim() || null;
}

/**
 * Whether this reader gets the whole judgment in the panel: the case came
 * whole (not locked, no limit) and has its judgment. The same rule the
 * principle's old "read it in the judgment" link used.
 */
export function readsFullJudgment(
  detail: Pick<CaseDetail, 'has_full_report' | 'limit_exceeded' | 'locked_preview'>,
  locked: boolean,
): boolean {
  return detail.has_full_report === true && detail.limit_exceeded !== true && !detail.locked_preview && !locked;
}

/**
 * What the panel for `ref` shows, from the case this page already holds.
 * Null when the ref names nothing this reader may open (a link pasted from
 * another reader's view, or a principle the case no longer has): the panel
 * then draws nothing and the page stays as it is.
 */
export function principleOpening(
  detail: Pick<CaseDetail, 'has_full_report' | 'limit_exceeded' | 'locked_preview' | 'report_principles'>,
  ref: PrincipleRef,
  locked: boolean,
): PrincipleOpening | null {
  if (ref === 'first') {
    const passage = lockedPassage(detail.locked_preview?.first?.verbatim_window);
    return detail.locked_preview?.source === 'report' && passage ? { kind: 'locked', passage } : null;
  }
  const principle = (detail.report_principles ?? []).find((entry) => entry.id === ref);
  if (!principle) return null;
  if (readsFullJudgment(detail, locked)) {
    const quote = judgmentQuote(principle, true);
    return quote ? { kind: 'judgment', quote } : null;
  }
  const passage = lockedPassage(principle.verbatim_window);
  return passage ? { kind: 'locked', passage } : null;
}

/**
 * The blurred text round a locked reader's passage. MADE UP, on purpose, and
 * never any of the judgment: a blur is only paint, and the words under it are
 * in the page for anyone who reads the source. These read as a judgment's
 * shape (a court weighing submissions) and say nothing about any case.
 */
export const JUDGMENT_FILLER_BEFORE: readonly string[] = [
  'The appeal turns on a narrow question, and the parties have helpfully confined their submissions to it. Learned counsel for the appellant filed a brief of argument and adopted it at the hearing, and the respondent did the same.',
  'It is necessary to set out briefly how the matter came before the lower court, the reliefs sought there, and the findings on which the judgment now under appeal rests, before turning to the issues for determination.',
  'Having considered the record and the arguments of both sides with care, I shall take the issues together, as they raise the same point in different words.',
];

export const JUDGMENT_FILLER_AFTER: readonly string[] = [
  'It follows that the lower court was right to approach the matter as it did, and its conclusion on this point cannot be faulted. The submission to the contrary is without merit and it is rejected.',
  'The remaining issues fall away with that conclusion, and it would serve no useful purpose to examine them at length. Each was argued on the footing that the first issue would be resolved the other way.',
  'In the result, the appeal is determined as set out below, with the order as to costs that follows the event.',
];
