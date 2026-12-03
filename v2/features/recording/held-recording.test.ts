import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { barLine, barShows, heldRecording, screenMinimised } from './held-recording';
import { clock } from './recording-model';
import type { RecorderController, RecorderPhase } from './recorder-controller';

/* Arthur's option B (2 Dec 2026, thread 1819cd6d): a recording carries on
 * across pages, with a bar on every other page; one recording at a time. */

/** A recorder with just what the store uses: its phase, subscribe, stop and dispose. */
function fakeRecorder(phase: RecorderPhase = 'live') {
  const listeners = new Set<() => void>();
  const calls = { stop: 0, dispose: 0, abandon: 0 };
  const fake = {
    snapshot: { phase },
    calls,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => fake.snapshot,
    stop: async () => {
      calls.stop += 1;
    },
    dispose: () => {
      calls.dispose += 1;
    },
    abandonNow: () => {
      calls.abandon += 1;
      fake.move('idle');
    },
    move(next: RecorderPhase) {
      fake.snapshot = { phase: next };
      for (const listener of listeners) listener();
    },
  };
  return fake as unknown as RecorderController & Pick<typeof fake, 'calls' | 'move'>;
}

test('a recording under way is held; leaving its chat keeps it, and its chat claims it back', () => {
  const recorder = fakeRecorder();
  heldRecording.attach(recorder);
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder });
  // The chat's box unmounts (another page): held, so the box must not dispose it.
  assert.equal(heldRecording.detach(recorder), true);
  assert.equal(recorder.calls.dispose, 0);
  assert.equal(heldRecording.get()?.href, '/c/one');
  // Back on the chat: the same recorder; another chat gets none.
  assert.equal(heldRecording.claim('c:one'), recorder);
  assert.equal(heldRecording.claim('c:two'), null);
  // Stopped from the bar with no box showing it: let go and disposed (its polling ends).
  recorder.move('finalising');
  assert.equal(heldRecording.get(), null);
  assert.equal(recorder.calls.dispose, 1);
});

test('a held recording its box still shows is let go, not disposed, when it ends', () => {
  const recorder = fakeRecorder();
  heldRecording.attach(recorder);
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder });
  recorder.move('finalising');
  assert.equal(heldRecording.get(), null);
  assert.equal(recorder.calls.dispose, 0);
  // The box goes now: not held, so the box disposes it as before.
  assert.equal(heldRecording.detach(recorder), false);
});

test('one recording at a time: a second is refused while the first is held', () => {
  const first = fakeRecorder();
  const second = fakeRecorder();
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder: first });
  heldRecording.hold({ key: 'c:two', href: '/c/two', recorder: second });
  assert.equal(heldRecording.get()?.recorder, first);
  assert.equal(heldRecording.busyFor(second), true);
  assert.equal(heldRecording.busyFor(first), false);
  first.move('idle');
  assert.equal(heldRecording.busyFor(second), false);
});

test('signing out finishes the held recording as Stop does', async () => {
  const recorder = fakeRecorder();
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder });
  await heldRecording.finish(50);
  assert.equal(recorder.calls.stop, 1);
  recorder.move('finalising');
  await heldRecording.finish(50);
  assert.equal(recorder.calls.stop, 1, 'nothing held, nothing finished');
});

test('the bar shows whenever no box shows the recording, and says what it is doing', () => {
  const recorder = fakeRecorder();
  heldRecording.hold({ key: 's:space:task', href: '/spaces/space', recorder });
  heldRecording.attach(recorder);
  assert.equal(barShows(heldRecording.view()), false, 'its box shows it');
  // A Space task's box closes on the same page: the bar takes over (Techlead's review).
  heldRecording.detach(recorder);
  assert.equal(barShows(heldRecording.view()), true);
  recorder.move('finalising');
  assert.equal(barShows(heldRecording.view()), false, 'nothing held');
  assert.equal(barLine('live', false, 192, clock), 'Recording 3:12');
  assert.equal(barLine('live', true, 192, clock), 'Paused 3:12');
  assert.equal(barLine('stopping', false, 192, clock), 'Saving the recording');
  assert.equal(barLine('starting', false, 0, clock), 'Starting the recording');
});

test('the microphone in another chat says a recording is already running', async () => {
  const { RecorderController } = await import('./recorder-controller');
  const { startProblemLine } = await import('./recording-model');
  const elsewhere = fakeRecorder();
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder: elsewhere });
  const here = new RecorderController({ conversation_uuid: 'two' });
  here.ask();
  assert.equal(here.getSnapshot().phase, 'problem');
  assert.equal(here.getSnapshot().problem?.kind, 'recording_elsewhere');
  assert.equal(startProblemLine('recording_elsewhere'), 'A recording is already running. Stop it from the bar at the top first.');
  elsewhere.move('finalising');
  here.ask();
  assert.equal(here.getSnapshot().phase, 'consent');
});

test('signing out past its time lets the recording go at once (no leave-page prompt, no more uploads)', async () => {
  const recorder = fakeRecorder();
  (recorder as unknown as { stop: () => Promise<void> }).stop = () => new Promise<void>(() => {});
  heldRecording.hold({ key: 'c:one', href: '/c/one', recorder });
  await heldRecording.finish(20);
  assert.equal(recorder.calls.abandon, 1);
  assert.equal(heldRecording.get(), null);
});

/* A phone's recording screen can be minimised (Arthur, 3 Dec 2026, thread 19f0b34d). */

test('minimising the phone screen keeps the recording, shows the bar on its own page, and the bar brings it back', () => {
  const recorder = fakeRecorder();
  heldRecording.attach(recorder);
  heldRecording.hold({ key: 'c:min', href: '/c/min', recorder });
  assert.equal(barShows(heldRecording.view()), false, 'its box shows it');
  heldRecording.minimise(recorder);
  const minimisedView = heldRecording.view();
  assert.equal(screenMinimised(minimisedView, recorder), true);
  assert.equal(barShows(minimisedView), true, 'the bar stands in for the screen on the same page');
  assert.equal(recorder.calls.stop, 0, 'minimising never stops it');
  // The bar's tap: the screen comes back and the bar hides.
  heldRecording.restore();
  assert.equal(screenMinimised(heldRecording.view(), recorder), false);
  assert.equal(barShows(heldRecording.view()), false);
  // Stopped while minimised: the screen shows again for its "Finalising" steps.
  heldRecording.minimise(recorder);
  recorder.move('finalising');
  assert.equal(heldRecording.view().minimised, false);
  assert.equal(heldRecording.detach(recorder), false);
});

test('only the held recording can be minimised', () => {
  const other = fakeRecorder();
  heldRecording.minimise(other);
  assert.equal(heldRecording.view().minimised, false);
  assert.equal(screenMinimised(heldRecording.view(), other), false);
});

/* The bar takes its own row (Techlead's review, 3 Dec 2026): it covered a page's first lines while it floated. */

test('the recording bar is a band in the shell header, and the page starts below it', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n');
  const bar = read('v2', 'features', 'recording', 'RecordingBar.tsx');
  assert.match(bar, /data-v2-recording-band=""/);
  assert.doesNotMatch(bar, /\bfixed\b/, 'never floats over the page');
  assert.match(bar, /className="flex h-11 /, 'h-11 is the 2.75rem in shell.css');
  const layout = read('app', 'v2', 'layout.tsx');
  assert.match(layout, /header=\{\s*<>\s*<V2Header user=\{user\} \/>[\s\S]*?<RecordingBar \/>\s*<\/>\s*\}/);
  const css = read('v2', 'shell', 'shell.css');
  assert.match(css, /\.v2-shell:has\(> \.v2-shell__header \[data-v2-recording-band\]\) \{\s*--v2-bar-h: calc\(env\(safe-area-inset-top, 0px\) \+ 3\.5rem \+ 2\.75rem\);/);
  assert.match(css, /\[data-v2-bar-stood-down\] \+ \[data-v2-recording-band\]/);
  assert.match(read('v2', 'shell', 'V2Header.tsx'), /data-v2-bar-stood-down=\{screenOwnsPhoneBar \? '' : undefined\}/);
});

/* A recording finishing after Stop shows again in its chat (thread 19f0b34d, recording #26). */

/** A recorder after Stop: its phase and stage move together, as the controller's do. */
function finishingRecorder(stage: string) {
  const listeners = new Set<() => void>();
  const calls = { stop: 0, dispose: 0, abandon: 0 };
  const fake = {
    snapshot: { phase: 'finalising' as RecorderPhase, stage: stage as string | null },
    calls,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => fake.snapshot,
    stop: async () => {},
    dispose: () => {
      calls.dispose += 1;
    },
    moveTo(phase: RecorderPhase, next: string | null) {
      fake.snapshot = { phase, stage: next };
      for (const listener of listeners) listener();
    },
  };
  return fake as unknown as RecorderController & Pick<typeof fake, 'calls' | 'moveTo'>;
}

test('leaving a chat while its recording is transcribing keeps it, and the chat claims it back', () => {
  const recorder = finishingRecorder('transcribing');
  heldRecording.attach(recorder);
  assert.equal(heldRecording.detach(recorder), false, 'not held: Stop has happened');
  assert.equal(heldRecording.keepFinishing('c:fin', recorder), true);
  assert.equal(recorder.calls.dispose, 0, 'still following its stage');
  assert.equal(heldRecording.claim('c:fin'), recorder);
  assert.equal(heldRecording.claim('c:other'), null);
  // It never stops a new recording starting.
  assert.equal(heldRecording.busyFor(fakeRecorder('idle')), false);
});

test('a kept recording is let go once it is done, or closed; a failed one stays for its Retry', () => {
  const done = finishingRecorder('summarising');
  heldRecording.attach(done);
  heldRecording.detach(done);
  heldRecording.keepFinishing('c:done', done);
  done.moveTo('finalising', 'done');
  assert.equal(heldRecording.claim('c:done'), null);
  assert.equal(done.calls.dispose, 1, 'its card is in the chat; polling ends');

  const failed = finishingRecorder('failed');
  heldRecording.attach(failed);
  heldRecording.detach(failed);
  assert.equal(heldRecording.keepFinishing('c:failed', failed), true);
  assert.equal(heldRecording.claim('c:failed'), failed, 'back in the chat: the failed step and Retry');
  // Closed (X) after coming back: let go; the box that shows it disposes it itself.
  heldRecording.attach(failed);
  failed.moveTo('idle', null);
  assert.equal(heldRecording.claim('c:failed'), null);
  assert.equal(failed.calls.dispose, 0);
});

test('a recording already done when its chat is left is not kept', () => {
  const recorder = finishingRecorder('done');
  assert.equal(heldRecording.keepFinishing('c:was-done', recorder), false);
  assert.equal(heldRecording.keepFinishing('c:idle', fakeRecorder('idle')), false);
  assert.equal(heldRecording.claim('c:was-done'), null);
});
