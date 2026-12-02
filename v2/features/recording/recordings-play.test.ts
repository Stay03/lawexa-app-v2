import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Arthur, 1 December 2026 (thread 04425e8e, option 2, part a): a recording
 * tapped in Files > Recordings went to the Space instead of playing, and its
 * Transcript button was hidden on a phone. TEST DATA throughout. */

const read = (...parts: string[]) => readFileSync(join(process.cwd(), 'v2', 'features', 'recording', ...parts), 'utf8').replace(/\r\n/g, '\n');

test('a row tap plays the recording in the list, through the one player, with the owner’s own read of its audio', () => {
  const list = read('RecordingsList.tsx');
  assert.match(list, /const player = useRecordingAudio\(\);/);
  assert.match(list, /const play = \(\) => void player\.toggle\(recording\.uuid, async \(\) => \(await recordingsApi\.get\(recording\.uuid\)\)\.data\?\.audio_url\);/);
  assert.match(list, /<button\s+type="button"\s+onClick=\{play\}\s+disabled=\{!canPlay\}/);
  assert.match(list, /\{open \? \(\s*<RecordingControls/);
  assert.match(list, /\{player\.element\}/);
});

test('where it was made is its own link, not the row', () => {
  const list = read('RecordingsList.tsx');
  assert.match(list, /\{where && recording\.target \? \(\s*<Link\s+href=\{recording\.target\.url\}/);
  assert.doesNotMatch(list, /<Link href=\{recording\.target\.url\} className=\{cn\('flex min-w-0 flex-1/, 'the whole row is no longer a link');
});

test('the Transcript button shows on a phone too', () => {
  const list = read('RecordingsList.tsx');
  const button = list.slice(list.indexOf('function TranscriptButton'), list.indexOf('function RetryButton'));
  assert.doesNotMatch(button, /hidden shrink-0 items-center/);
  assert.match(button, /'v2-interactive inline-flex shrink-0 items-center/);
});

test('the card where it was posted plays through the same player, by its own route', () => {
  const card = read('RecordingCard.tsx');
  assert.match(card, /const player = useRecordingAudio\(\);/);
  assert.match(card, /player\.toggle\(recording\.recording_uuid, async \(\) => \(await held\.recording\(recording\.recording_uuid\)\)\.data\?\.audio_url\)/);
  const player = read('recording-player.tsx');
  // An expired address is forgotten, so the next press reads a fresh one.
  assert.match(player, /onError=\{\(event\) => \{[\s\S]*?removeAttribute\('src'\)/);
});
