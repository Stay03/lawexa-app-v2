import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  canShareTabs,
  clockOf,
  levelOf,
  pickRecordingType,
  recordingFileName,
  sizeOf,
  START_PROBLEMS,
  startProblemOf,
  STEPS,
} from './tab-audio-model';

/* The tab-audio test page (thread 19f0b34d, 3 Dec 2026). */

test('the recording format is the first one the browser records, else the browser picks', () => {
  assert.equal(pickRecordingType((type) => type === 'audio/webm;codecs=opus'), 'audio/webm;codecs=opus');
  assert.equal(pickRecordingType((type) => type === 'audio/webm'), 'audio/webm');
  assert.equal(pickRecordingType(() => false), '');
});

test('the downloaded file is named with the local time and its format', () => {
  const at = new Date(2026, 11, 3, 15, 7);
  assert.equal(recordingFileName(at, 'audio/webm;codecs=opus'), 'lawexa-tab-audio-test-2026-12-03-1507.webm');
  assert.equal(recordingFileName(at, 'audio/ogg;codecs=opus'), 'lawexa-tab-audio-test-2026-12-03-1507.ogg');
});

test('only a browser with getDisplayMedia can share a tab', () => {
  assert.equal(canShareTabs({ getDisplayMedia: () => undefined }), true);
  assert.equal(canShareTabs({}), false);
  assert.equal(canShareTabs(undefined), false);
});

test('silence reads 0, a full swing reads 1', () => {
  assert.equal(levelOf(new Uint8Array(64).fill(128)), 0);
  assert.equal(levelOf(Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 255 : 0))), 1);
  assert.equal(levelOf([]), 0);
  const quiet = levelOf(Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 136 : 120)));
  assert.ok(quiet > 0 && quiet < 1);
});

test('time and size read as people say them', () => {
  assert.equal(clockOf(187), '3:07');
  assert.equal(clockOf(-2), '0:00');
  assert.equal(sizeOf(1_468_006), '1.4 MB');
  assert.equal(sizeOf(839_680), '820 KB');
});

test('a refused or cancelled share asks to pick the tab again; the steps name tab audio', () => {
  assert.equal(startProblemOf({ name: 'NotAllowedError' }), 'share-refused');
  assert.equal(startProblemOf({ name: 'NotSupportedError' }), 'not-supported');
  assert.equal(startProblemOf(new Error('x')), 'failed');
  assert.match(START_PROBLEMS['no-tab-audio'], /Also share tab audio/);
  assert.ok(STEPS.some((step) => /Also share tab audio/.test(step)));
});

test('the page is hidden: claimed exactly, linked from nowhere, not indexed, nothing uploaded', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');
  const manifest = read('v2', 'routes.manifest.ts');
  assert.match(manifest, /'\/labs\/tab-audio-test',/);
  const page = read('app', 'v2', 'labs', 'tab-audio-test', 'page.tsx');
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  const recorder = read('v2', 'features', 'tab-audio-test', 'tab-audio-recorder.ts');
  assert.doesNotMatch(recorder, /fetch\(|apiClient|axios|upload/i);
  assert.match(recorder, /getDisplayMedia\(\{ video: true, audio: true \}\)/);
  assert.match(recorder, /getUserMedia\(\{ audio:/);
});
