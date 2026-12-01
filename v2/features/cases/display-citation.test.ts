import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { shownCitation } from '@/lib/utils/display-citation';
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
