import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readInviteForMetadata, readQuizChallenge } from './server';

/* The public reads the share cards and tags use (thread 44c7dd83). */

test('an invite read names the Space, the inviter and the member count', () => {
  assert.deepEqual(
    readInviteForMetadata({ data: { space_name: 'Chambers Research Team', channel_name: null, inviter_name: 'Tunde Bakare', space_description: ' Shared research. ', space_type: 'work', member_count: 12 } }),
    // liveGame added 2 Dec 2026 (live quiz invite card, thread 44c7dd83): a plain invite has none.
    { spaceName: 'Chambers Research Team', channelName: null, inviterName: 'Tunde Bakare', description: 'Shared research.', spaceType: 'work', memberCount: 12, liveGame: null },
  );
  // A channel link describes the channel, not the Space.
  assert.equal(readInviteForMetadata({ data: { space_name: 'S', channel_name: 'general', channel_description: 'Talk', space_description: 'Space words' } })?.description, 'Talk');
  assert.equal(readInviteForMetadata({ data: {} }), null);
  assert.equal(readInviteForMetadata(null), null);
});

test('an invite into a game on now carries the quiz; an ended game does not (thread 44c7dd83)', () => {
  const read = (game: unknown) => readInviteForMetadata({ data: { space_name: 'Chambers', game } })?.liveGame;
  for (const status of ['lobby', 'countdown', 'question_open', 'reveal']) {
    assert.deepEqual(read({ uuid: 'g1', status, quiz_title: ' TEST Law of Evidence ' }), { quizTitle: 'TEST Law of Evidence' }, status);
  }
  assert.deepEqual(read({ uuid: 'g1', status: 'lobby', quiz_title: null }), { quizTitle: null });
  assert.equal(read({ uuid: 'g1', status: 'finished', quiz_title: 'TEST' }), null, 'over: a plain invite');
  assert.equal(read({ uuid: 'g1', status: 'cancelled', quiz_title: 'TEST' }), null);
  assert.equal(read(null), null);
  assert.equal(read(undefined), null);
});

test('a challenge read gives the challenger and the score, or null', () => {
  assert.deepEqual(readQuizChallenge({ success: true, data: { challenger: { name: 'Ada' }, points: 17, max_points: 20 } }), { name: 'Ada', points: 17, maxPoints: 20 });
  assert.equal(readQuizChallenge({ success: true, data: { challenger: { name: 'Ada' }, points: 17, max_points: 0 } }), null);
  assert.equal(readQuizChallenge({ success: false }), null);
});
