import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PRINCIPLE_BADGE_LABELS, isStaffRole, principleBadge } from './principle-badge';

/* Stay, 6 December 2026 (thread e6ad5357, principle auto-show): a principle
 * matching the judgment at 80% or more shows to every reader; readers see no
 * badge on it or on an approved one; staff see "Matches judgment" on it and
 * keep "Unreviewed" on the rest. */

const READERS = ['user', 'guest', null, undefined];
const STAFF = ['researcher', 'admin', 'superadmin'];

const approved = { reviewed: true };
const approvedAndMatched = { reviewed: true, verified_by_match: true };
const matched = { reviewed: false, verified_by_match: true };
const unmatched = { reviewed: false, verified_by_match: false };
const oldServer = { reviewed: false };

test('a reader sees no badge on an approved or a matched principle', () => {
  for (const role of READERS) {
    for (const principle of [approved, approvedAndMatched, matched]) {
      assert.equal(principleBadge(principle, role), null, `${String(role)} ${JSON.stringify(principle)}`);
    }
  }
});

test('staff see "Matches judgment" on a matched principle nobody has reviewed', () => {
  for (const role of STAFF) assert.equal(principleBadge(matched, role), 'matches_judgment', role);
  assert.equal(PRINCIPLE_BADGE_LABELS.matches_judgment, 'Matches judgment');
});

test('staff keep "Unreviewed" on a principle that is neither approved nor matched', () => {
  for (const role of STAFF) {
    assert.equal(principleBadge(unmatched, role), 'unreviewed', role);
    // A server from before principle-auto-show sends no verified_by_match.
    assert.equal(principleBadge(oldServer, role), 'unreviewed', role);
  }
  assert.equal(PRINCIPLE_BADGE_LABELS.unreviewed, 'Unreviewed');
});

test('an approved principle carries no badge for anyone, matched or not', () => {
  for (const role of [...READERS, ...STAFF]) {
    assert.equal(principleBadge(approved, role), null);
    assert.equal(principleBadge(approvedAndMatched, role), null);
  }
});

test('staff are researcher and up', () => {
  for (const role of STAFF) assert.equal(isStaffRole(role), true, role);
  for (const role of [...READERS, 'bot', '']) assert.equal(isStaffRole(role), false, String(role));
});

test('the case page draws its principle badge from principleBadge, never from reviewed alone', () => {
  const source = readFileSync(join(process.cwd(), 'v2', 'features', 'cases', 'detail', 'CaseDocument.tsx'), 'utf8');
  assert.match(source, /principleBadge\(principle, role\)/);
  assert.match(source, /PRINCIPLE_BADGE_LABELS\[badge\]/);
  assert.doesNotMatch(source, /!principle\.reviewed/);
  assert.doesNotMatch(source, />\s*Unreviewed\s*</);
});
