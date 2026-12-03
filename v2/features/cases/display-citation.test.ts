import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { citationLine, isLawexaCitation, reportCitation, shownCitation } from '@/lib/utils/display-citation';
import { cardDescription, caseCard } from '@/lib/og/link-cards';
import { caseMetadataFrom } from '@/lib/api/server';
import { getCaseDisplayTitle } from '@/lib/utils/case-title';
import { citedEdgeToDisplay, relatedToDisplay } from '@/lib/utils/related-cases';
import type { Case, CitedCaseEdge, RelatedCase } from '@/types/case';
import { browseRow } from './case-row-model';

/* Users see only Lawexa's LELR citation (Stay, 30 November 2026, thread
 * 95471daa). The server sends `display_citation`; `citation` stays the full
 * stored line for admins. TEST DATA throughout. */

const FULL = '(2026) 11 NWLR (Pt. 2051) 321; (2026) LELR-24706 (NG-SC)';
const LELR = '(2026) LELR-24706 (NG-SC)';

test('the display citation wins; without it, the full line (either deploy order is safe)', () => {
  assert.equal(shownCitation({ citation: FULL, display_citation: LELR }), LELR);
  assert.equal(shownCitation({ citation: FULL }), FULL, 'server not yet live');
  assert.equal(shownCitation({ citation: FULL, display_citation: null }), FULL);
  assert.equal(shownCitation({ citation: FULL, display_citation: '  ' }), FULL);
  assert.equal(shownCitation({ citation: null, display_citation: null }), null);
  assert.equal(shownCitation(null), null);
});

test('the page meta and the share card read the display citation', () => {
  const meta = caseMetadataFrom({ success: true, data: { title: 'TEST DATA Ade v Bola', citation: FULL, display_citation: LELR } });
  assert.equal(meta?.citation, LELR);
});

test('a case heading appends the display citation once', () => {
  assert.equal(getCaseDisplayTitle({ display_title: 'TEST DATA Ade v Bola', citation: FULL, display_citation: LELR }), `TEST DATA Ade v Bola, ${LELR}`);
});

test('case rows, related cases and cited cases show the display citation', () => {
  const row = browseRow({ id: 1, slug: 'test-ade-v-bola', title: 'TEST DATA Ade v Bola', citation: FULL, display_citation: LELR } as unknown as Case);
  assert.equal(row.citation, LELR);
  assert.equal(row.fullCitation, LELR, 'what Copy takes is what the reader sees');
  const related = relatedToDisplay({ id: 2, slug: 'test-c-v-d', title: 'TEST DATA C v D', citation: FULL, display_citation: LELR } as unknown as RelatedCase);
  assert.equal(related.citation, LELR);
  const edge = citedEdgeToDisplay({ id: 3, cited_case_id: 2, slug: 'test-c-v-d', title: 'TEST DATA C v D', raw: null, citation: FULL, display_citation: LELR } as unknown as CitedCaseEdge);
  assert.equal(edge.citation, LELR);
});

test('every user-facing spot reads the citation through shownCitation; admin screens keep the full line', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
  for (const path of [
    'lib/api/server.ts',
    'lib/utils/case-title.ts',
    'lib/utils/related-cases.ts',
    'v2/features/bookmarks/bookmark-row-model.ts',
    'v2/features/folders/item-row-model.ts',
    'v2/features/cases/case-row-model.ts',
    'v2/features/cases/cited-by/model.ts',
    'v2/features/cases/detail/CaseDocument.tsx',
    'v2/features/cases/detail/authorities.ts',
    'v2/features/cases/report/CaseReportScreen.tsx',
    'v2/features/conversations/conversation/cards/SearchResultsCards.tsx',
    'v2/features/conversations/conversation/markdown/CasePreview.tsx',
    'v2/features/notes/editor/mention-store.ts',
  ]) {
    const source = read(path);
    assert.match(source, /shownCitation\(/, path);
    // No raw read of a server case's citation is left (a built model's `.citation` is already the shown one).
    assert.doesNotMatch(source, /\b(detail|item|content|source|data|caseItem|c)\.citation\b/, path);
  }
});

test('admin screens keep the full stored line (the edit form reads and saves it)', () => {
  // git grep exits 1 when nothing matches, which is the pass.
  const found = spawnSync('git', ['grep', '-l', 'shownCitation', '--', 'app/(admin)', 'components/admin'], { encoding: 'utf8' });
  assert.equal(found.stdout.trim(), '');
  assert.equal(found.status, 1);
});

/* The law report citation too (Arthur, Stay OK 11:47Z 3 Dec 2026, thread 95471daa). TEST DATA. */

test('the report citation is the first non-Lawexa citation in the full line', () => {
  assert.equal(reportCitation({ citation: FULL, display_citation: LELR }), '(2026) 11 NWLR (Pt. 2051) 321');
  // Several report citations: the first one, in the stored order.
  assert.equal(
    reportCitation({ citation: `${LELR}; (2026) LPELR-60123 (SC); (2026) 11 NWLR (Pt. 2051) 321`, display_citation: LELR }),
    '(2026) LPELR-60123 (SC)',
  );
  // The older Lawexa form is Lawexa's too.
  assert.equal(isLawexaCitation('(2026) LAWEXA ELR 11797 NG CAPH'), true);
  assert.equal(
    reportCitation({ citation: '(2026) JELR 115357 (CA); (2026) LAWEXA ELR 11797 NG CAPH', display_citation: '(2026) LAWEXA ELR 11797 NG CAPH' }),
    '(2026) JELR 115357 (CA)',
  );
});

test('no report citation when there is nothing more to show', () => {
  // No LELR: the shown citation is already the report citation.
  assert.equal(reportCitation({ citation: '(2020) 4 NWLR (Pt. 1700) 1', display_citation: '(2020) 4 NWLR (Pt. 1700) 1' }), null);
  // No display_citation: the whole line is shown already.
  assert.equal(reportCitation({ citation: FULL }), null);
  // Lawexa's citation only.
  assert.equal(reportCitation({ citation: LELR, display_citation: LELR }), null);
  assert.equal(reportCitation(null), null);
});

test("the share card puts Lawexa's citation first, then the report citation (a line each on the card)", () => {
  assert.equal(citationLine(LELR, '(2026) 11 NWLR (Pt. 2051) 321'), '(2026) LELR-24706 (NG-SC); (2026) 11 NWLR (Pt. 2051) 321');
  assert.equal(citationLine(LELR, null), LELR);
  const card = caseCard({ displayTitle: 'TEST Ade v Bola', displayCitation: LELR, reportCitation: '(2026) 11 NWLR (Pt. 2051) 321', court: 'Supreme Court', judgmentDate: '2026-05-01' });
  assert.deepEqual(card.detail, { gold: LELR, goldNext: '(2026) 11 NWLR (Pt. 2051) 321' });
  assert.equal(cardDescription(card), 'Case · Supreme Court, 2026. (2026) LELR-24706 (NG-SC); (2026) 11 NWLR (Pt. 2051) 321');
  assert.deepEqual(caseCard({ displayTitle: 'TEST Ade v Bola', displayCitation: LELR, court: null, judgmentDate: null }).detail, { gold: LELR });
  const metadata = caseMetadataFrom({ success: true, data: { title: 'TEST Ade v Bola', citation: FULL, display_citation: LELR } });
  assert.equal(metadata?.reportCitation, '(2026) 11 NWLR (Pt. 2051) 321');
});

test('the case page shows the report citation on its own line, each line with its own copy', () => {
  const header = readFileSync(join(process.cwd(), 'v2', 'features', 'cases', 'detail', 'CaseHeader.tsx'), 'utf8');
  // Arthur, 13:31Z 3 Dec 2026: one copy per citation, each copying only its own.
  assert.match(header, /<CopyCitation name=\{facts\.name\} citation=\{facts\.citation\} \/>/);
  assert.match(header, /\{facts\.citation && facts\.reportCitation \? \(\s*<p>\s*<CopyCitation name=\{facts\.name\} citation=\{facts\.reportCitation\} \/>/);
  assert.match(header, /writeText\(`\$\{name\} \$\{citation\}`\)/);
  assert.doesNotMatch(header, /citationLine/);
  const doc = readFileSync(join(process.cwd(), 'v2', 'features', 'cases', 'detail', 'CaseDocument.tsx'), 'utf8');
  assert.match(doc, /reportCitation: reportCitation\(detail\),/);
});
