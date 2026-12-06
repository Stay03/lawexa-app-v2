'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react';

import { cn } from '@/lib/utils';
import { relatedToDisplay } from '@/lib/utils/related-cases';
import type {
  CaseDetail,
  CoramRole,
  CourtHistoryStep,
  RelatedCase,
  ReportPrinciple,
} from '@/types/case';
import { useV2Session } from '@/v2/runtime/session-context';
import { FlagIcon } from '@/v2/shell/FlagIcon';
import { TabRow } from '@/v2/shell/TabRow';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { formatCaseName } from '../case-name';
import { caseReference, citedByTotal } from '../cited-by/model';
import { formatCaseDate, toAlpha2 } from '../case-row-model';
import {
  benchLabel,
  citedCaseRows,
  groupStatutes,
  lawTypeLabel,
  meaningfulTreatment,
  normalizeBench,
  sentenceCase,
  splitPrincipleStatements,
} from './authorities';
import { AuthorityList, type AuthorityItem } from './AuthorityList';
import { CaseActions } from './CaseActions';
import { CaseHeader, outcomeLabel } from './CaseHeader';
import { CitedBySection } from './CitedBySection';
import { CaseText, caseTextParagraphs } from './case-text';
import type { OutlineSection } from './CaseOutline';
import { SectionHeading } from './SectionHeading';
import {
  caseEndsAtTheOffer,
  caseLockReader,
  fullReportAction,
  guestPrinciplesSource,
  hasPrinciples,
  lockedReportPrinciple,
  principlesFadeIntoOffer,
} from './guest-fade';
import { PRINCIPLE_BADGE_LABELS, principleBadge } from './principle-badge';
import { GuestOffer, ViewLimitNotice } from './states';
import './case-masthead.css';
import './case-document.css';
import { reportCitation, shownCitation } from '@/lib/utils/display-citation';

/**
 * CaseDocument — THE case reading surface.
 *
 * ── THE JULY-30 REDESIGN (owner: "a complete redesign… the components and
 *    the design") ─────────────────────────────────────────────────────────────
 * The two-voice system stays — caps-tracked sans for structure, the serif for
 * the law — but the DATA now renders through designed components instead of
 * bare rows:
 *
 *   PRINCIPLES   numbered entries with a hanging gold numeral and ONE caption
 *                line (Ratio · tag · Per Judge). The law report's holdings
 *                list, not an undifferentiated serif column.
 *   STATUTES     grouped one-row-per-Act with provisions collected —
 *                27 sentence-level edges become ~9 rows (`authorities.ts`).
 *   CASES CITED  raw fused citations split into name + report reference,
 *                parallel citations merged, sixty-row lists folded.
 *   EVERY LIST   one row grammar (`AuthorityList`), and every row goes
 *                somewhere: chevron = we hold it, search = pre-filled library
 *                search (owner: "clicking is like an auto search").
 *
 * THE HEADER carries identity ONLY, and each fact lives in exactly one place:
 * provenance kicker (flag · court · date), the name, citation + suit, the
 * TOPIC as the subtitle (it says what the case is about — that is identity,
 * not reference), the outcome pill, actions. `origin_state` no longer floats
 * beside the outcome; it lives in About's jurisdiction row. "About this case"
 * keeps the bench (lead first), jurisdiction, tags.
 *
 * Sections carry stable ids so the wide-screen outline rail (`CaseOutline`)
 * can map and track them; `buildCaseOutline` below derives the rail's entries
 * from the SAME data checks that gate each section, so the map can never name
 * a part the page does not have.
 */

const ROLE_LABELS: Record<CoramRole, string> = {
  lead: 'lead',
  concurring: 'concurring',
  dissenting: 'dissenting',
};

/* ── Section identity — one table drives the page AND the outline rail. ──── */

const SECTION = {
  principles: 'case-principles',
  summary: 'case-summary',
  history: 'case-history',
  statutes: 'case-statutes',
  cited: 'case-cited',
  citedBy: 'case-cited-by',
  similar: 'case-similar',
  about: 'case-about',
} as const;

/** The outline rail's entries, derived from the same checks that gate each
 *  section below — `CaseScreen` renders the rail from this. */
export function buildCaseOutline(
  detail: CaseDetail,
  role: string | null | undefined,
): OutlineSection[] {
  // A locked page is one block and the offer: there is nothing to map.
  if (caseEndsAtTheOffer(detail, role)) return [];
  const sections: OutlineSection[] = [];
  if (hasPrinciples(detail)) sections.push({ id: SECTION.principles, label: 'Principles' });
  sections.push({ id: SECTION.summary, label: 'Summary' });
  if ((detail.court_history?.length ?? 0) > 0)
    sections.push({ id: SECTION.history, label: 'Case history' });
  if (groupStatutes(detail.statutes_cited ?? []).length > 0)
    sections.push({ id: SECTION.statutes, label: 'Statutes cited' });
  if (citedCaseRows(detail.cited_cases ?? []).length > 0)
    sections.push({ id: SECTION.cited, label: 'Cases cited' });
  if (citedByTotal(detail) > 0) sections.push({ id: SECTION.citedBy, label: 'Cited by' });
  if ((detail.similar_cases?.length ?? 0) > 0)
    sections.push({ id: SECTION.similar, label: 'Similar cases' });
  if (hasAbout(detail)) sections.push({ id: SECTION.about, label: 'About' });
  return sections;
}

function hasAbout(detail: CaseDetail): boolean {
  return (
    normalizeBench(detail.judges).length > 0 ||
    !!detail.country ||
    (detail.tags?.length ?? 0) > 0
  );
}

/* ── The document ────────────────────────────────────────────────────────── */

export function CaseDocument({ detail }: { detail: CaseDetail }) {
  const raw = detail.display_title || detail.title;
  const name = formatCaseName(raw);
  const isLimited = detail.limit_exceeded === true;
  // A locked case comes without its summary: the offer takes its place.
  const role = useV2Session().role;
  const lockReader = caseLockReader(detail, role);
  const guestFade = principlesFadeIntoOffer(detail, role);
  const guestSource = guestFade ? guestPrinciplesSource(detail) : null;
  const guestEndsAtOffer = caseEndsAtTheOffer(detail, role);
  const countryCode = toAlpha2(detail.country?.code, detail.country?.abbreviation);

  const principles = [...(detail.report_principles ?? [])].sort(
    (a, b) => a.order - b.order,
  );
  const history = [...(detail.court_history ?? [])].sort((a, b) => a.order - b.order);

  const statuteItems: AuthorityItem[] = groupStatutes(detail.statutes_cited ?? []).map(
    (row) => ({
      key: row.key,
      name: row.name,
      reference: row.provisions,
      href: row.href,
      searchHref: row.searchHref,
    }),
  );

  const citedItems: AuthorityItem[] = citedCaseRows(detail.cited_cases ?? [])
    .map((row) => ({
      key: row.key,
      name: row.name,
      nameTitle: row.sourceTitle,
      reference: row.refs.join(' · ') || null,
      href: row.href,
      searchHref: row.searchHref,
      badge: meaningfulTreatment(row.treatment),
    }))
    // Rows whose treatment SAYS something (Distinguished, Overruled…) float
    // above the fold — a verdict buried at row 40 of a folded sixty-row list
    // is a verdict hidden. The sort is stable, so citation order holds within
    // each band.
    .sort((a, b) => Number(!!b.badge) - Number(!!a.badge));

  const citedByItems = (detail.cited_by ?? []).map(toLibraryItem);
  const similarItems = (detail.similar_cases ?? []).map(toLibraryItem);

  // A locked reader's entries: the server's two when it cut the case, else
  // the block the switch picks, of which GuestPrinciples draws two.
  const guestEntries: GuestEntry[] = !guestFade
    ? []
    : detail.locked_preview
      ? lockedEntries(detail.locked_preview)
      : guestSource === 'report'
        ? principles.map((principle) => ({
            key: String(principle.id),
            text: principle.principle,
            after: <PrincipleProof principle={principle} />,
          }))
        : flatPrincipleEntries(detail.principles ?? '').map((text, index) => ({
            key: String(index),
            text,
          }));

  // The body is the summary; the excerpt is the honest fallback when a case has
  // not been written up yet. Neither is invented when both are absent.
  const summary = detail.body?.trim() || detail.excerpt?.trim() || '';

  return (
    <article className="flex flex-col gap-9">
      {/* ── Heading block: identity only, each fact exactly once. ────────── */}
      <CaseHeader
        facts={{
          countryCode,
          countryName: detail.country?.name ?? null,
          court: detail.court?.name ?? null,
          judgmentDate: detail.judgment_date,
          isVerified: detail.is_verified === true,
          name,
          rawTitle: raw,
          citation: shownCitation(detail),
          reportCitation: reportCitation(detail),
          suitNo: detail.suit_no ?? null,
          topic: detail.topic ?? null,
          outcome: detail.outcome ?? null,
        }}
        actions={
          <CaseActions
            caseId={detail.id}
            slug={detail.slug}
            title={name}
            isBookmarked={detail.is_bookmarked}
            bookmarksCount={detail.bookmarks_count}
            fullReport={fullReportAction(detail, role)}
          />
        }
      />

      {/* ── The law. ────────────────────────────────────────────────────── */}
      {guestFade && lockReader ? (
        <GuestPrinciples
          reader={lockReader}
          sub={guestSource === 'report' ? 'Verbatim from the judgment.' : undefined}
          total={detail.locked_preview?.total}
          entries={guestEntries}
        />
      ) : principles.length > 0 ? (
        <StructuredPrinciples
          principles={principles}
          overview={detail.principles?.trim() || null}
          reportHref={
            detail.has_full_report === true && !isLimited
              ? `/cases/${detail.slug}/report`
              : null
          }
        />
      ) : detail.principles?.trim() ? (
        <FlatPrinciples text={detail.principles} />
      ) : null}

      {/* ── What happened. ──────────────────────────────────────────────── */}
      {guestFade ? null : (
        <section
          id={SECTION.summary}
          aria-label="Case summary"
          className="flex scroll-mt-6 flex-col gap-3"
        >
          <SectionHeading label="Case summary" />
          {isLimited || lockReader ? (
            <ViewLimitNotice message={detail.limit_message} reader={lockReader} />
          ) : summary ? (
            <div className="doc-prose">
              <CaseText value={summary} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              This case has no written summary yet.
            </p>
          )}
        </section>
      )}

      {/* A guest's page ends at the offer (Stay, 14:57 UTC: "There should be
          nothing under the create account area at the bottom"). */}
      {guestEndsAtOffer ? null : (
        <>
          {/* ── Depth: the chain, the authorities. ──────────────────────────── */}
          {history.length > 0 ? <CaseHistory steps={history} /> : null}

          <AuthorityList
            id={SECTION.statutes}
            label="Statutes cited"
            sub="Legislation this judgment applied."
            items={statuteItems}
          />
          <AuthorityList
            id={SECTION.cited}
            label="Cases cited"
            sub="Authorities this judgment relied on."
            items={citedItems}
          />
          <CitedBySection
            id={SECTION.citedBy}
            slug={detail.slug}
            total={citedByTotal(detail)}
            caseName={name}
            payloadItems={citedByItems}
          />
          <AuthorityList
            id={SECTION.similar}
            label="Similar cases"
            sub="Cases on comparable facts or points of law."
            items={similarItems}
          />

          {/* ── Reference data, where reference data belongs. ───────────────── */}
          <AboutThisCase detail={detail} countryCode={countryCode} />
        </>
      )}
    </article>
  );
}

/**
 * Map a library case (cited_by / similar — always linked) to the row model.
 * The name is the case's own title: the shared display title (v1-shared) has
 * the citation appended, and the reference line below already carries it, so
 * a row read "Zenon Pet.Gas v Idrisiyya Ltd, (2006) 8 NWLR (Pt. 982) 221; …"
 * over "(2006) 8 NWLR (Pt. 982) 221 · 2005".
 */
function toLibraryItem(c: RelatedCase): AuthorityItem {
  const display = relatedToDisplay(c);
  return {
    key: display.key,
    name: formatCaseName(c.display_title || c.title || display.title),
    nameTitle: display.title,
    reference: caseReference(display.citation, display.court?.name, display.judgmentDate),
    href: display.href,
    searchHref: null,
    badge: meaningfulTreatment(display.treatment),
  };
}

/**
 * The end-of-document reference block — the bench (lead first, with coram
 * roles), jurisdiction, tags — as a quiet definition list. A reader consults
 * this; nobody should have to climb over it. The topic is NOT here: it is the
 * header's subtitle, and a fact lives in one place.
 */
function AboutThisCase({
  detail,
  countryCode,
}: {
  detail: CaseDetail;
  countryCode: string | null;
}) {
  const bench = normalizeBench(detail.judges);
  const hasTags = !!detail.tags && detail.tags.length > 0;
  if (bench.length === 0 && !detail.country && !hasTags) return null;

  return (
    <section
      id={SECTION.about}
      aria-label="About this case"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <SectionHeading label="About this case" />
      <dl className="flex flex-col gap-3">
        {bench.length > 0 ? (
          <AboutRow term={bench.length === 1 ? 'Judge' : 'Coram'}>
            {bench.map((judge, index) => {
              const label = benchLabel(judge);
              return (
                <span key={judge.key}>
                  {index > 0 ? ', ' : ''}
                  {formatCaseName(judge.name)}
                  {label ? <span className="text-muted-foreground"> ({label})</span> : null}
                </span>
              );
            })}
          </AboutRow>
        ) : null}

        {detail.country ? (
          <AboutRow term="Jurisdiction">
            <span className="inline-flex items-center gap-1.5">
              {countryCode ? <FlagIcon code={countryCode} /> : null}
              {detail.country.name}
              {detail.origin_state ? ` — ${detail.origin_state}` : ''}
            </span>
          </AboutRow>
        ) : null}

        {hasTags ? (
          <AboutRow term="Tags">
            <span className="flex flex-wrap gap-1.5">
              {detail.tags!.map((tag) => (
                <Link
                  key={tag}
                  href={`/cases?tags=${encodeURIComponent(tag)}`}
                  className={cn(
                    'v2-interactive inline-flex min-h-7 items-center rounded-full bg-secondary px-2.5 text-xs text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground',
                    FOCUS_RING,
                  )}
                >
                  {tag}
                </Link>
              ))}
            </span>
          </AboutRow>
        ) : null}
      </dl>
    </section>
  );
}

function AboutRow({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
      <dt className="w-24 shrink-0 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
        {term}
      </dt>
      <dd className="min-w-0 flex-1 text-sm leading-relaxed text-foreground">
        {children}
      </dd>
    </div>
  );
}

/**
 * The enrichment-era holding, as a NUMBERED LIST — because that is what this
 * data IS: the holdings list a law report prints before the judgment. Each
 * entry is the verbatim principle with a hanging gold numeral in the margin
 * and one caption line in one voice: Ratio/Obiter · the subject tag · the
 * judge who said it. The numeral replaced the section-long gold bar — the
 * bar made eight principles read as one continuous column with no boundaries
 * (owner: "disorganised… not nicely rendered").
 *
 * `reviewed: false` rows only reach Researcher+ accounts (the server filters
 * them for everyone else), and they are BADGED rather than hidden — a reviewer
 * seeing unreviewed text unmarked would republish it by trusting it.
 */
function StructuredPrinciples({
  principles,
  overview,
  reportHref,
}: {
  principles: ReportPrinciple[];
  overview: string | null;
  /** `/cases/{slug}/report`, or null when this case has no full judgment. */
  reportHref: string | null;
}) {
  // The law-type filter exists only when the case actually spans more than
  // one classification — a tab row with one real option is furniture. With
  // the tabs on duty, the classification leaves every caption (owner, July
  // 30: "kept neatly and not too dense"); without them, the single word in
  // the caption is the only mention and stays.
  const lawTypes = [...new Set(principles.flatMap((p) => p.law_type ?? []))];
  const showTabs = lawTypes.length >= 2;
  const [filter, setFilter] = useState('all');
  const active = showTabs ? filter : 'all';

  const entries = principles
    .map((principle, index) => ({ principle, index }))
    .filter(
      ({ principle }) =>
        active === 'all' || (principle.law_type ?? []).includes(active),
    );

  return (
    <section
      id={SECTION.principles}
      aria-label="Legal principles"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <SectionHeading
        label="Legal principles"
        count={principles.length}
        sub={overview ? undefined : 'Verbatim from the judgment.'}
      />

      {/* The editorial headnote — the flat `principles` field, which an
          enriched case still carries. It reads as the section's lead (a lead
          needs no label of its own); the inner label below marks where the
          verbatim extracts begin. */}
      {overview ? (
        <>
          <div className="doc-prose">
            <CaseText value={overview} />
          </div>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
            From the judgment
          </p>
        </>
      ) : null}

      {showTabs ? (
        <LawTypeTabs
          lawTypes={lawTypes}
          principles={principles}
          value={active}
          onChange={setFilter}
        />
      ) : null}

      {/* Keyed by the filter so a switch re-enters with a quiet fade (and a
          fresh fold — each view starts collapsed). Numerals are the ORIGINAL
          positions — a principle keeps its number under any filter, because
          the number is its identity, not its row. */}
      <FoldedPrincipleList
        key={active}
        items={entries}
        renderItem={({ principle, index }, _listIndex, revealClass) => (
          <NumberedPrinciple key={principle.id} index={index} className={revealClass}>
            <div className="doc-prose">
              <CaseText value={principle.principle} />
            </div>
            {/* Directly beneath the FULL principle, never anywhere else — see
                the rule in JudgmentPassage. Absent on most rows: a principle
                shorter than the matcher's six-word run has no passage, and the
                server sends none beyond a reader's allowance. */}
            {principle.verbatim_window ? (
              <JudgmentPassage
                text={principle.verbatim_window}
                /* Only when the judgment exists AND we hold the exact span to
                   find it by. Without the span the report page has nothing to
                   scroll to, and a link that lands at the top of a judgment is
                   worse than no link. */
                href={
                  reportHref &&
                  (principle.verbatim_quote_key || principle.verbatim_quote)
                    ? `${reportHref}?p=${principle.id}`
                    : null
                }
              />
            ) : null}
            <PrincipleCaption principle={principle} showLawType={!showTabs} />
          </NumberedPrinciple>
        )}
      />
    </section>
  );
}

/**
 * The judgment's own words, under the principle drawn from them.
 *
 * ── WHY THIS EARNS ITS SPACE ──────────────────────────────────────────────
 * Everything else in this section is OUR sentence about what the court held.
 * This is the COURT'S sentence. For a reader without a subscription it is the
 * only judgment text on the page, and it is the difference between being told
 * what a case says and reading it.
 *
 * ── WHY IT IS QUIETER THAN THE PRINCIPLE ABOVE IT ─────────────────────────
 * The principle is what the reader came for and what the eye should land on.
 * This is where it came from. So it sits indented behind a rule, in the
 * serif the document uses for quoted matter, at the weight of a source note —
 * present for anyone who wants to check, never competing for the read.
 *
 * ── THE RULE THIS COMPONENT ENFORCES ──────────────────────────────────────
 * It renders ONLY inside a principle entry, directly beneath the full
 * principle text. That is not a layout preference. The passage is safe to
 * show because its words are a run of the principle above it, so the two must
 * travel together — a passage shown beside a truncated principle, or in a
 * list of its own, stops being bounded by anything.
 *
 * The server decides how much arrives and for whom: it truncates the passage
 * for readers without a subscription and caps how many principles carry one.
 * Nothing here needs to gate anything, and nothing here should try.
 */
function JudgmentPassage({
  text,
  href,
}: {
  text: string;
  /** The judgment, opened at this passage. Absent when there is no full text. */
  href: string | null;
}) {
  const value = text.trim();
  if (!value) return null;
  return (
    /* col-start-2 IS LOAD-BEARING. NumberedPrinciple is a two-column grid —
       a 2.5rem gutter for the hanging numeral, then the text column — and its
       children are grid ITEMS, not wrapped in one. Without this the figure
       auto-places into the numeral gutter: measured on production at 40px wide
       and 3,418px tall, one passage running the height of a page. The caption
       below carries the same class for the same reason. */
    <figure className="col-start-2 mt-2.5 border-l-2 border-primary/25 pl-3.5">
      <figcaption className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/60">
        From the judgment
      </figcaption>
      <blockquote className="doc-prose text-[0.9375rem] leading-relaxed text-muted-foreground">
        <CaseText value={value} />
      </blockquote>
      {/* The passage is an extract. This is the way to the rest of it, landing
          on this same sentence rather than at the top of tens of thousands of
          words — which is the whole difference between a link and an answer. */}
      {href ? (
        <Link
          href={href}
          className={cn(
            'mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary/90',
            'transition-colors hover:text-primary motion-reduce:transition-none',
            FOCUS_RING,
          )}
        >
          Read it in the judgment
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
      ) : null}
    </figure>
  );
}

/** The law-type filter — the cases list's tab pattern at caption scale, on
 *  the shared `TabRow` primitive (full APG tablist contract; see its
 *  docblock). */
function LawTypeTabs({
  lawTypes,
  principles,
  value,
  onChange,
}: {
  lawTypes: string[];
  principles: ReportPrinciple[];
  value: string;
  onChange: (next: string) => void;
}) {
  const tabs = [
    { id: 'all', label: 'All', count: principles.length },
    ...lawTypes.map((type) => ({
      id: type,
      label: sentenceCase(type),
      count: principles.filter((p) => (p.law_type ?? []).includes(type)).length,
    })),
  ];

  return (
    <TabRow
      tabs={tabs}
      value={value}
      onChange={onChange}
      ariaLabel="Filter principles by law type"
      // The tabs are data-driven (one per law type this case carries), so the
      // strip has no fixed width: without a scroller a case with many law types
      // overflowed the column with nothing to say so. `overscroll-x-contain`
      // for the same reason every other strip has it — at the end of a sideways
      // scroller the flick is handed on, and in a WebView that is the system
      // back-swipe (mobile overhaul, phase 6).
      className="inline-flex max-w-full items-center gap-0.5 self-start overflow-x-auto overscroll-x-contain rounded-full bg-secondary/60 p-0.5"
      tabClassName={(selected) =>
        cn(
          'v2-interactive inline-flex min-h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none',
          selected
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground',
        )
      }
    >
      {(tab, selected) => (
        <>
          {tab.label}
          <span
            className={cn(
              'tabular-nums',
              selected ? 'text-muted-foreground' : 'text-muted-foreground/60',
            )}
          >
            {tab.count}
          </span>
        </>
      )}
    </TabRow>
  );
}

/**
 * The pre-enrichment fallback: a case whose principles are ONE flat editorial
 * string. Whatever its shape — blank-line paragraphs (one principle each) or
 * a single fused passage broken by the conservative statement split — it
 * renders as the SAME numbered entries as an enriched case, minus the
 * captions no metadata exists for. One design for the law, everywhere; the
 * gold left rule is gone (owner, July 30). The numerals are page furniture
 * (an entry's identity for reading and the outline), never the report's own
 * paragraph numbers, so a conservative mis-split costs a boundary, not a
 * citation. A passage too fused to split at all stays plain prose — a lone
 * "01" would be decoration.
 */
function flatPrincipleEntries(text: string): string[] {
  const paragraphs = caseTextParagraphs(text);
  if (paragraphs.length === 0) return [];
  return paragraphs.length > 1 ? paragraphs : splitPrincipleStatements(paragraphs[0]);
}

function FlatPrinciples({ text }: { text: string }) {
  const entries = flatPrincipleEntries(text);
  if (entries.length === 0) return null;

  return (
    <section
      id={SECTION.principles}
      aria-label="Legal principles"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      {entries.length > 1 ? (
        <>
          <SectionHeading label="Legal principles" count={entries.length} />
          <FoldedPrincipleList
            items={entries}
            renderItem={(entry, listIndex, revealClass) => (
              <NumberedPrinciple key={listIndex} index={listIndex} className={revealClass}>
                <div className="doc-prose">
                  <CaseText value={entry} />
                </div>
              </NumberedPrinciple>
            )}
          />
        </>
      ) : (
        <>
          <SectionHeading label="Legal principles" />
          <div className="doc-prose">
            <CaseText value={entries[0]} />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * A guest's principles (A2, {@link guestFadesPrinciples}): ONE block, the
 * kind {@link guestPrinciplesSource} picks (Stay, 14:57 UTC: "only one piece
 * of text that should show and fade"). Its first entry in full (a report
 * principle with its passage and caption), the second fading out, then the
 * account offer inline under a thin rule. The rest are not drawn; the
 * heading's count says how many there are. A block with one entry shows it
 * fading. No tabs and no fold: there is nothing left to filter or unfold.
 */
function GuestPrinciples({
  reader,
  sub,
  total,
  entries,
}: {
  reader: 'guest' | 'member';
  sub?: string;
  /** How many the full case has; the server's count when it cut the case. */
  total?: number;
  entries: GuestEntry[];
}) {
  if (entries.length === 0) return null;
  const full = entries.length > 1 ? entries[0] : null;
  const faded = entries.length > 1 ? entries[1] : entries[0];
  return (
    <section
      id={SECTION.principles}
      aria-label="Legal principles"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <SectionHeading label="Legal principles" count={total ?? entries.length} sub={sub} />
      <ol className="flex flex-col gap-7">
        {full ? (
          <NumberedPrinciple key={full.key} index={0}>
            <div className="doc-prose">
              <CaseText value={full.text} />
            </div>
            {full.after}
          </NumberedPrinciple>
        ) : null}
        {/* The principle alone, without its passage: the passage travels only
            with the full principle (JudgmentPassage's rule). */}
        <NumberedPrinciple key={faded.key} index={full ? 1 : 0} className="doc-guest-fade">
          <div className="doc-prose">
            <CaseText value={faded.text} />
          </div>
        </NumberedPrinciple>
      </ol>
      <GuestOffer reader={reader} />
    </section>
  );
}

/**
 * The server's two entries as the list {@link GuestPrinciples} draws: the
 * first whole (a report principle with its passage and caption), the second
 * already cut at a word. With one entry the server sends only the second.
 */
function lockedEntries(preview: NonNullable<CaseDetail['locked_preview']>): GuestEntry[] {
  const entries: GuestEntry[] = [];
  if (preview.first) {
    entries.push({
      key: 'first',
      text: preview.first.text,
      after:
        preview.source === 'report' ? (
          <PrincipleProof principle={lockedReportPrinciple(preview.first)} />
        ) : undefined,
    });
  }
  if (preview.second) entries.push({ key: 'second', text: preview.second.text });
  return entries;
}

type GuestEntry = { key: string; text: string; after?: React.ReactNode };

/** A report principle's passage and caption, under the whole principle only. */
function PrincipleProof({ principle }: { principle: ReportPrinciple }) {
  return (
    <>
      {principle.verbatim_window ? (
        <JudgmentPassage text={principle.verbatim_window} href={null} />
      ) : null}
      <PrincipleCaption principle={principle} showLawType />
    </>
  );
}

/**
 * THE LIST FOLDS, not the principle (owner, July 31 — two misses before this
 * landed: a per-principle text clamp was never the ask; "the report
 * principles can get long — up to 30 different report principles — put the
 * see more where they are LISTED"). A real judgment can carry dozens of
 * numbered holdings; the first {@link PRINCIPLES_COLLAPSED_COUNT} show and
 * the rest sit behind the fold — the exact `AuthorityList` grammar ("Show
 * all N" / "Show fewer", fold only when it hides at least three, revealed
 * rows ease in), so the page has ONE disclosure language. Principles are
 * paragraphs rather than rows, so the shown count is smaller than the
 * authority lists' eight.
 */
const PRINCIPLES_COLLAPSED_COUNT = 5;
/** Fold only when it would hide at least this many entries (AuthorityList's
 *  rule): a button hiding one entry is worse than the entry. */
const PRINCIPLES_FOLD_MIN_HIDDEN = 3;

/**
 * The numbered list behind one fold. Owns its `showAll`, so a host that
 * remounts it (the law-type filter keys it) starts each view folded.
 */
function FoldedPrincipleList<T>({
  items,
  renderItem,
}: {
  items: T[];
  /** `revealClass` is set on entries "Show all" just revealed — put it on the
   *  entry's own `li` (an `ol` accepts no wrapper elements). */
  renderItem: (
    item: T,
    listIndex: number,
    revealClass: string | undefined,
  ) => React.ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);

  const foldable =
    items.length >= PRINCIPLES_COLLAPSED_COUNT + PRINCIPLES_FOLD_MIN_HIDDEN;
  const visible =
    foldable && !showAll ? items.slice(0, PRINCIPLES_COLLAPSED_COUNT) : items;

  return (
    <>
      <ol className="flex flex-col gap-7 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
        {visible.map((item, listIndex) =>
          renderItem(
            item,
            listIndex,
            // Entries revealed by "Show all" ease in; the first page renders
            // plain — AuthorityList's exact reveal.
            showAll && listIndex >= PRINCIPLES_COLLAPSED_COUNT
              ? 'motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200'
              : undefined,
          ),
        )}
      </ol>
      {foldable ? (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          aria-expanded={showAll}
          className={cn(
            'v2-interactive inline-flex min-h-9 items-center gap-1.5 self-start rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
            FOCUS_RING,
          )}
        >
          {showAll ? (
            <>
              <ChevronUp aria-hidden className="size-3.5" />
              Show fewer
            </>
          ) : (
            <>
              <ChevronDown aria-hidden className="size-3.5" />
              Show all {items.length}
            </>
          )}
        </button>
      ) : null}
    </>
  );
}

/** One numbered holding — the hanging gold numeral beside the law. One
 *  component, so the structured list and the flat fallback cannot drift.
 *  `className` is the fold's reveal animation (the li must carry it — an
 *  `ol` accepts only `li` children, so no wrapper may exist). */
function NumberedPrinciple({
  index,
  children,
  className,
}: {
  index: number;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <li className={cn('grid grid-cols-[2.5rem_minmax(0,1fr)]', className)}>
      <span aria-hidden className="doc-principle-num">
        {String(index + 1).padStart(2, '0')}
      </span>
      {children}
    </li>
  );
}

/** The one caption line under a principle — its whole apparatus in one voice.
 *  `showLawType` is off when the section's filter tabs already carry the
 *  classification, so the caption never repeats what the control above says. */
function PrincipleCaption({
  principle,
  showLawType,
}: {
  principle: ReportPrinciple;
  showLawType: boolean;
}) {
  const role = useV2Session().role;
  const parts: React.ReactNode[] = [];

  if (principle.type) {
    parts.push(
      principle.type === 'ratio' ? (
        <span key="type" className="font-medium text-primary">
          Ratio
        </span>
      ) : (
        <span key="type" className="font-medium">
          Obiter
        </span>
      ),
    );
  }
  const lawType = showLawType ? lawTypeLabel(principle.law_type) : null;
  if (lawType) {
    parts.push(<span key="law">{lawType}</span>);
  }
  if (principle.tag) {
    parts.push(<span key="tag">{sentenceCase(principle.tag)}</span>);
  }
  if (principle.judge?.name) {
    parts.push(
      <span key="judge">
        Per {formatCaseName(principle.judge.name)}
        {principle.judge.role ? ` (${ROLE_LABELS[principle.judge.role]})` : ''}
      </span>,
    );
  }

  const badge = principleBadge(principle, role);
  if (parts.length === 0 && badge === null) return null;

  return (
    <p className="col-start-2 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {parts.flatMap((part, index) =>
        index === 0
          ? [part]
          : [
              <span key={`dot-${index}`} aria-hidden className="text-muted-foreground/40">
                ·
              </span>,
              part,
            ],
      )}
      {badge ? (
        <span
          className={cn(
            'inline-flex min-h-5 items-center rounded-full px-2 text-[11px] font-medium',
            badge === 'unreviewed'
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
          )}
        >
          {PRINCIPLE_BADGE_LABELS[badge]}
        </span>
      ) : null}
    </p>
  );
}

/**
 * The case's journey through the courts, in order. Linked steps navigate to the
 * earlier decision; unlinked steps render their text plainly — same rule as an
 * unresolved citation.
 *
 * ── A STEP MAY NAME A COURT AND NOTHING ELSE, AND IT MUST STILL READ ──────
 * This drew the court only on LINKED steps, so a row carrying a court and no
 * written sentence rendered a bare date, or an empty numbered bullet when it
 * had no date either. Measured on case 11979, 7 September 2026: of eight rows,
 * two drew a date with no text and one drew nothing at all, while the payload
 * held "Supreme Court of Nigeria", "Court of Appeal" and "High Court of the
 * Federal Capital Territory, Abuja" all along.
 *
 * `label` is null on those rows on purpose: it is the sentence a PERSON wrote,
 * and null is the only value that says nobody wrote one. So the text falls
 * back through the server's composed `display_label` to the court itself, and
 * the meta line drops whatever the text already said rather than printing the
 * court twice.
 */
function CaseHistory({ steps }: { steps: CourtHistoryStep[] }) {
  return (
    <section
      id={SECTION.history}
      aria-label="Case history"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <SectionHeading
        label="Case history"
        sub="How this case travelled through the courts."
      />
      <ol className="flex flex-col">
        {steps.map((step, index) => {
          const linked = step.related_case_id !== null && step.slug;
          const court = step.court_name || step.court || null;
          const written = linked ? step.title || step.label : step.label;
          // A written sentence first, then the server's composed line, then the
          // court on its own. `display_label` is absent on a payload that
          // predates it, which this handles by falling through to the court
          // exactly as it does afterwards.
          const composed = !written && !!step.display_label;
          const text = written || step.display_label || court || '';
          const label = linked ? formatCaseName(text) : text;
          // Never repeat in the meta line what the text has already said. The
          // server's composed line already carries the court, the numbers AND
          // the date — "Supreme Court of Nigeria (SC.86/2017, 27 January
          // 2023)" — so a meta line built beside it printed the date twice, in
          // two different formats. Beside a composed line only the outcome is
          // new.
          const courtInText = !!court && label.includes(court);
          const stepMeta = [
            composed || courtInText ? null : court,
            !composed && step.decided_date ? formatCaseDate(step.decided_date) : null,
            step.outcome ? outcomeLabel(step.outcome) : null,
          ].filter((part): part is string => Boolean(part));
          // A row with nothing to say is not a row; an empty numbered bullet
          // tells a reader the page is broken rather than that the data is thin.
          if (!label && stepMeta.length === 0) return null;

          const body = (
            <>
              {/* The chain mark: a numbered dot and, between steps, a hairline
                  spine — a timeline drawn with two elements, no library. */}
              <span className="flex flex-col items-center self-stretch">
                <span
                  aria-hidden
                  className="mt-3 flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-medium tabular-nums text-muted-foreground"
                >
                  {index + 1}
                </span>
                {index < steps.length - 1 ? (
                  <span aria-hidden className="w-px flex-1 bg-border/60" />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 py-2">
                <span className="block text-sm text-foreground">{label}</span>
                {stepMeta.length > 0 ? (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {stepMeta.join(' · ')}
                  </span>
                ) : null}
              </span>
            </>
          );

          return (
            <li key={step.id} className="flex gap-3">
              {linked ? (
                <Link
                  href={`/cases/${step.slug}`}
                  className={cn(
                    'v2-interactive flex min-w-0 flex-1 gap-3 rounded-lg px-1 transition-colors hover:bg-secondary/50',
                    FOCUS_RING,
                  )}
                >
                  {body}
                </Link>
              ) : (
                <span className="flex min-w-0 flex-1 gap-3 px-1">{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
