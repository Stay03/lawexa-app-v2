import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '@/lib/api/client';
import { RecorderController } from './recorder-controller';
import { canRecordCalls, shareProblem, SOURCE_CHOICES, startProblemLine } from './recording-model';

/* Record a call in another tab (Arthur, 18:53Z 3 Dec 2026, thread 19f0b34d). */

const chromeDesktop = { mobile: false, brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] };
const withDisplay = { getDisplayMedia: () => undefined };

test('the call choice shows only on Chrome or Edge on a computer', () => {
  assert.equal(canRecordCalls(withDisplay, chromeDesktop), true);
  assert.equal(canRecordCalls(withDisplay, { mobile: false, brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge' }] }), true);
  assert.equal(canRecordCalls(withDisplay, { mobile: true, brands: [{ brand: 'Chromium' }] }), false, 'Chrome on a phone');
  assert.equal(canRecordCalls(withDisplay, undefined), false, 'Safari and Firefox have no userAgentData');
  assert.equal(canRecordCalls({}, chromeDesktop), false, 'no getDisplayMedia');
  assert.equal(canRecordCalls(undefined, chromeDesktop), false);
});

test('the choice reads "This room" then "A call in another tab"; the problems say how to fix them', () => {
  assert.deepEqual(SOURCE_CHOICES.map((choice) => [choice.source, choice.label]), [['room', 'This room'], ['call', 'A call in another tab']]);
  assert.equal(shareProblem({ name: 'NotAllowedError' }), 'share_cancelled');
  assert.equal(shareProblem({ name: 'TypeError' }), 'unsupported');
  assert.match(startProblemLine('no_tab_audio'), /turn on “Also share tab audio”/);
  assert.match(startProblemLine('share_cancelled'), /pick your meeting tab/);
});

// ── The controller, with the browser faked ──────────────────────────────────

class FakeTrack {
  kind: string;
  enabled = true;
  stopped = false;
  private ended: (() => void)[] = [];
  constructor(kind: string) {
    this.kind = kind;
  }
  stop() {
    this.stopped = true;
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'ended') this.ended.push(listener);
  }
}

class FakeStream {
  tracks: FakeTrack[];
  constructor(tracks: FakeTrack[] = []) {
    this.tracks = tracks;
  }
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === 'audio');
  }
  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === 'video');
  }
}

interface Browser {
  shared: FakeStream | Error;
  mic: FakeStream | Error;
  micAsked: number;
  played: number;
  created: unknown[];
}

async function withBrowser(browser: Browser, run: () => Promise<void>) {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const define = (name: string, value: unknown) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  define('window', { isSecureContext: true, addEventListener: () => {}, removeEventListener: () => {} });
  // The API client reads the session from storage on every request.
  const store = new Map<string, string>();
  define('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  define('navigator', {
    mediaDevices: {
      getDisplayMedia: async () => {
        if (browser.shared instanceof Error) throw browser.shared;
        return browser.shared;
      },
      getUserMedia: async () => {
        browser.micAsked += 1;
        if (browser.mic instanceof Error) throw browser.mic;
        return browser.mic;
      },
    },
  });
  define('MediaStream', FakeStream);
  define(
    'MediaRecorder',
    class {
      static isTypeSupported = (type: string) => type.startsWith('audio/webm');
      state = 'inactive';
      ondataavailable: unknown = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    },
  );
  define(
    'AudioContext',
    class {
      destination = { speakers: true };
      audioWorklet = { addModule: async () => Promise.reject(new Error('no worklet in tests')) };
      createMediaStreamDestination() {
        return { stream: new FakeStream([new FakeTrack('audio')]) };
      }
      createMediaStreamSource() {
        return {
          connect: (node: { speakers?: boolean }) => {
            if (node?.speakers) browser.played += 1;
          },
        };
      }
      async resume() {}
      async close() {}
    },
  );
  const adapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    if ((config.url ?? '').endsWith('/recordings') && config.method === 'post') {
      browser.created.push(typeof config.data === 'string' ? JSON.parse(config.data) : config.data);
      const data = { success: true, data: { uuid: 'TEST-rec', live: { token: 't', diarize: false } } };
      return { data, status: 201, statusText: '201', headers: {}, config } as AxiosResponse;
    }
    return { data: { success: true, data: null }, status: 200, statusText: '200', headers: {}, config } as AxiosResponse;
  };
  try {
    await run();
  } finally {
    apiClient.defaults.adapter = adapter;
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

function callRecorder() {
  const recorder = new RecorderController({ conversation_uuid: 'TEST-chat' });
  recorder.ask();
  recorder.chooseSource('call');
  return recorder;
}

test('a tab shared without its sound stops before the microphone or the server, and lets the tab go', async () => {
  const video = new FakeTrack('video');
  const browser: Browser = { shared: new FakeStream([video]), mic: new FakeStream([new FakeTrack('audio')]), micAsked: 0, played: 0, created: [] };
  await withBrowser(browser, async () => {
    const recorder = callRecorder();
    await recorder.start();
    assert.equal(recorder.getSnapshot().phase, 'problem');
    assert.equal(recorder.getSnapshot().problem?.kind, 'no_tab_audio');
    assert.equal(browser.micAsked, 0);
    assert.equal(browser.created.length, 0);
    assert.equal(video.stopped, true, 'the browser stops sharing');
    // "Try again" keeps the call chosen.
    recorder.ask();
    assert.equal(recorder.getSnapshot().source, 'call');
  });
});

test('a cancelled tab picker says so and starts nothing', async () => {
  const cancelled = Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
  const browser: Browser = { shared: cancelled, mic: new FakeStream(), micAsked: 0, played: 0, created: [] };
  await withBrowser(browser, async () => {
    const recorder = callRecorder();
    await recorder.start();
    assert.equal(recorder.getSnapshot().problem?.kind, 'share_cancelled');
    assert.equal(browser.created.length, 0);
  });
});

test('Take Notes starts in one click: begin opens the tab window with no consent step, and a cancel lands on Try again', async () => {
  const cancelled = Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
  const browser: Browser = { shared: cancelled, mic: new FakeStream(), micAsked: 0, played: 0, created: [] };
  await withBrowser(browser, async () => {
    const recorder = new RecorderController({ conversation_uuid: 'TEST-chat' });
    recorder.begin('call');
    // The tab window was asked for inside the click: no consent phase to wait in.
    assert.notEqual(recorder.getSnapshot().phase, 'consent');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(recorder.getSnapshot().phase, 'problem');
    assert.equal(recorder.getSnapshot().problem?.kind, 'share_cancelled');
    assert.equal(recorder.getSnapshot().source, 'call');
    assert.equal(browser.created.length, 0);
  });
});

test('a call records with the microphone refused: the call alone, said so, sent as source "call", never played back', async () => {
  const tabSound = new FakeTrack('audio');
  const browser: Browser = {
    shared: new FakeStream([new FakeTrack('video'), tabSound]),
    mic: Object.assign(new Error('denied'), { name: 'NotAllowedError' }),
    micAsked: 0,
    played: 0,
    created: [],
  };
  await withBrowser(browser, async () => {
    const recorder = callRecorder();
    await recorder.start();
    const state = recorder.getSnapshot();
    assert.equal(state.phase, 'live');
    assert.equal(state.micMissing, true);
    assert.equal(browser.micAsked, 1);
    assert.deepEqual(browser.created, [{ conversation_uuid: 'TEST-chat', audio_mime: 'audio/webm;codecs=opus', source: 'call' }]);
    assert.equal(browser.played, 0, 'the mix never reaches the speakers');
    // Stop waits at most this long for pieces; none were recorded here.
    recorder.stopLimitMs = 10;
    await recorder.stop();
    recorder.dispose();
  });
});

test('the room recorder is unchanged: the microphone alone, sent as source "room"', async () => {
  const browser: Browser = { shared: new Error('never asked'), mic: new FakeStream([new FakeTrack('audio')]), micAsked: 0, played: 0, created: [] };
  await withBrowser(browser, async () => {
    const recorder = new RecorderController({ conversation_uuid: 'TEST-chat' });
    recorder.ask();
    await recorder.start();
    assert.equal(recorder.getSnapshot().phase, 'live');
    assert.equal((browser.created[0] as { source: string }).source, 'room');
    // Stop waits at most this long for pieces; none were recorded here.
    recorder.stopLimitMs = 10;
    await recorder.stop();
    recorder.dispose();
  });
});

test('the consent screen offers the choice only where calls can be recorded; the panel says when the mic is missing', () => {
  const panel = readFileSync(join(process.cwd(), 'v2', 'features', 'recording', 'RecorderPanel.tsx'), 'utf8');
  assert.match(panel, /const callsSupported = useSyncExternalStore\(noSubscribe, readCallsSupported, \(\) => false\);/);
  assert.match(panel, /\{callsSupported \? <SourceChoice value=\{state\.source\}/);
  assert.match(panel, /Microphone not allowed: only the call is recorded\./);
});
