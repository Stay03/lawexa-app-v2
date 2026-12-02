import { test } from 'node:test';
import assert from 'node:assert/strict';

import { caseCard, privateCard } from './link-cards';
import { shareMetadata } from './share-metadata';

/* Share tags (thread 44c7dd83): a private card's tags carry only its own words. */

test('a private card ignores any title or description the page passes', () => {
  for (const kind of ['Note', 'Chat', 'Space', 'Folder'] as const) {
    const tags = shareMetadata({ card: privateCard(kind), image: `private/${kind.toLowerCase()}`, title: 'Secret merger memo by Ada', description: 'Ada Okafor, Chambers' });
    const text = JSON.stringify(tags);
    assert.doesNotMatch(text, /Secret|Ada|Chambers/, kind);
    const og = tags.openGraph as { title: string; images: { url: string }[] };
    assert.equal(og.title, privateCard(kind).title);
    assert.match(og.images[0].url, new RegExp(`/api/og/private/${kind.toLowerCase()}$`));
    assert.equal((tags.twitter as { title: string }).title, privateCard(kind).title);
  }
});

test('a public card uses the page\'s title and its own image, large on X', () => {
  const card = caseCard({ displayTitle: 'Governor of Kogi State v Simon', displayCitation: '(2026) LELR-24706 (NG-SC)', court: 'Supreme Court of Nigeria', judgmentDate: '2026-03-14' });
  const tags = shareMetadata({ card, image: 'cases/kogi?view=judgment', path: '/cases/kogi', title: 'Governor of Kogi State v Simon' });
  const og = tags.openGraph as { title: string; url: string; images: { url: string; width: number }[] };
  assert.equal(og.title, 'Governor of Kogi State v Simon');
  assert.match(og.url, /\/cases\/kogi$/);
  assert.match(og.images[0].url, /\/api\/og\/cases\/kogi\?view=judgment$/);
  assert.equal(og.images[0].width, 1200);
  assert.equal((tags.twitter as { card: string }).card, 'summary_large_image');
  assert.equal(JSON.stringify(tags).includes('(2026) LELR-24706 (NG-SC)'), true);
});
