import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readInviteForMetadata, readQuizChallenge } from './server';

/* The public reads the share cards and tags use (thread 44c7dd83). */

test('an invite read names the Space, the inviter and the member count', () => {
  assert.deepEqual(
    readInviteForMetadata({ data: { space_name: 'Chambers Research Team', channel_name: null, inviter_name: 'Tunde Bakare', space_description: ' Shared research. ', space_type: 'work', member_count: 12 } }),
    { spaceName: 'Chambers Research Team', channelName: null, inviterName: 'Tunde Bakare', description: 'Shared research.', spaceType: 'work', memberCount: 12 },
  );
  // A channel link describes the channel, not the Space.
  assert.equal(readInviteForMetadata({ data: { space_name: 'S', channel_name: 'general', channel_description: 'Talk', space_description: 'Space words' } })?.description, 'Talk');
  assert.equal(readInviteForMetadata({ data: {} }), null);
  assert.equal(readInviteForMetadata(null), null);
});

test('a challenge read gives the challenger and the score, or null', () => {
  assert.deepEqual(readQuizChallenge({ success: true, data: { challenger: { name: 'Ada' }, points: 17, max_points: 20 } }), { name: 'Ada', points: 17, maxPoints: 20 });
  assert.equal(readQuizChallenge({ success: true, data: { challenger: { name: 'Ada' }, points: 17, max_points: 0 } }), null);
  assert.equal(readQuizChallenge({ success: false }), null);
});
