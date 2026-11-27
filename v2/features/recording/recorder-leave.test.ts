import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '@/lib/api/client';
import { PieceQueue } from './piece-queue';
import { RecorderController } from './recorder-controller';

/* Leaving the page while recording finishes the recording, as Stop does
 * (Arthur, 27 November 2026: a 7-minute meeting kept only the pieces uploaded
 * before he changed page, and the server never heard Stop). */

type Call = { method: string; url: string; body: unknown };

/** A fake server for the recordings calls, and every call it was sent. */
async function withServer(run: (calls: Call[]) => Promise<void>) {
  const calls: Call[] = [];
  const reply = (config: InternalAxiosRequestConfig, data: unknown): AxiosResponse => ({
    data, status: 200, statusText: 'OK', headers: {}, config,
  });
  const adapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async (config) => {
    const url = config.url ?? '';
    calls.push({ method: config.method ?? '', url, body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data });
    if (url.endsWith('/stop')) return reply(config, { success: true, data: { uuid: 'rec-1', stage: 'transcribing' } });
    return reply(config, { success: true, data: {} });
  };
  // The controller adds and removes its "leave page?" guard on window.
  const hadWindow = 'window' in globalThis;
  const listeners: string[] = [];
  if (!hadWindow) {
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: (type: string) => listeners.push(`+${type}`),
        removeEventListener: (type: string) => listeners.push(`-${type}`),
      },
      configurable: true,
    });
  }
  // With a window, the API client reads the device id from localStorage.
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  const hadStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  try {
    await run(calls);
  } finally {
    apiClient.defaults.adapter = adapter;
    if (!hadWindow) Reflect.deleteProperty(globalThis, 'window');
    if (hadStorage) Object.defineProperty(globalThis, 'localStorage', hadStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

/** A MediaRecorder stand-in: stop() hands over the last piece, then says it stopped. */
function fakeRecorder(lastPiece: Blob) {
  const recorder = {
    state: 'recording' as RecordingState,
    ondataavailable: null as ((event: { data: Blob }) => void) | null,
    onstop: null as (() => void) | null,
    stop() {
      recorder.state = 'inactive';
      recorder.ondataavailable?.({ data: lastPiece });
      recorder.onstop?.();
    },
  };
  return recorder;
}

/** A controller mid-recording: two pieces already up, the third still on the device. */
function liveController() {
  const controller = new RecorderController({ conversation_uuid: 'chat-1' });
  const uploaded: number[] = [];
  const queue = new PieceQueue(
    async (seq) => {
      uploaded.push(seq);
    },
    () => {},
  );
  const recorder = fakeRecorder(new Blob(['third']));
  recorder.ondataavailable = (event) => queue.push(event.data);
  queue.push(new Blob(['first']));
  queue.push(new Blob(['second']));
  const inside = controller as unknown as Record<string, unknown>;
  inside.queue = queue;
  inside.recorder = recorder;
  inside.startedAt = performance.now() - 90_000;
  inside.state = { ...controller.getSnapshot(), phase: 'live', recordingUuid: 'rec-1' };
  return { controller, uploaded };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('leaving the page while recording uploads the last piece and tells the server Stop', async () => {
  await withServer(async (calls) => {
    const { controller, uploaded } = liveController();
    controller.dispose();
    await settle();
    assert.deepEqual(uploaded, [0, 1, 2], 'the piece still on the device went up');
    const stop = calls.find((c) => c.url === '/recordings/rec-1/stop');
    assert.ok(stop, 'the server heard Stop');
    assert.equal((stop.body as { last_seq: number }).last_seq, 2);
    assert.ok((stop.body as { duration_seconds: number }).duration_seconds >= 89);
    // Nobody is left to show the stage: it is not followed.
    assert.equal(calls.filter((c) => c.method === 'get').length, 0);
  });
});

test('leaving with nothing recording stops nothing on the server', async () => {
  await withServer(async (calls) => {
    const controller = new RecorderController({ conversation_uuid: 'chat-1' });
    controller.dispose();
    await settle();
    assert.equal(calls.length, 0);
  });
});
