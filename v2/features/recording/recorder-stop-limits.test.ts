import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '@/lib/api/client';
import type { PieceQueue } from './piece-queue';
import { RecorderController } from './recorder-controller';

/* Stop never spins for ever (Techlead's review of option B, 2 Dec 2026):
 * while stopping, a piece the server refuses for good (409 recording_stopped,
 * or another 4xx) ends the wait, and the wait has a time limit. Then Stop is
 * sent for the pieces the server holds. Signing out past its time lets the
 * recording go at once, with no "Leave site?" prompt left behind. */

type Call = { method: string; url: string; body: unknown };
type Answer = { status: number; data: unknown };

/** A fake server: `answer` decides each reply by its address and piece number. */
async function withServer(answer: (url: string, seq: number | null) => Answer, run: (calls: Call[], window: string[]) => Promise<void>) {
  const calls: Call[] = [];
  const adapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = config.url ?? '';
    const seqMatch = /\/chunks\/(\d+)/.exec(url) ?? /seq=(\d+)/.exec(url);
    const seq = seqMatch ? Number(seqMatch[1]) : config.data instanceof FormData ? Number(config.data.get('seq')) : null;
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
    calls.push({ method: config.method ?? '', url, body });
    const { status, data } = answer(url, seq);
    const response: AxiosResponse = { data, status, statusText: String(status), headers: {}, config };
    if (status >= 400) throw new AxiosError(`status ${status}`, String(status), config, null, response);
    return response;
  };
  const listeners: string[] = [];
  const hadWindow = 'window' in globalThis;
  if (!hadWindow) {
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: (type: string) => listeners.push(`+${type}`),
        removeEventListener: (type: string) => listeners.push(`-${type}`),
      },
      configurable: true,
    });
  }
  const store = new Map<string, string>();
  const hadStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    configurable: true,
  });
  try {
    await run(calls, listeners);
  } finally {
    apiClient.defaults.adapter = adapter;
    if (!hadWindow) Reflect.deleteProperty(globalThis, 'window');
    if (hadStorage) Object.defineProperty(globalThis, 'localStorage', hadStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

/** A controller mid-recording through its own upload queue: pieces 0 and 1 go up, the last is on the device. */
async function liveController(stopLimitMs = 60_000) {
  const controller = new RecorderController({ conversation_uuid: 'chat-1' });
  controller.stopLimitMs = stopLimitMs;
  const inside = controller as unknown as Record<string, unknown> & { makeQueue: (uuid: string) => PieceQueue };
  inside.state = { ...controller.getSnapshot(), phase: 'live', recordingUuid: 'rec-1' };
  const queue = inside.makeQueue('rec-1');
  inside.queue = queue;
  const lastPiece = new Blob(['third']);
  const recorder = {
    state: 'recording',
    onstop: null as (() => void) | null,
    stop() {
      recorder.state = 'inactive';
      queue.push(lastPiece);
      recorder.onstop?.();
    },
  };
  inside.recorder = recorder;
  inside.startedAt = performance.now() - 90_000;
  queue.push(new Blob(['first']));
  queue.push(new Blob(['second']));
  await queue.drain();
  return { controller, queue };
}

const pieceUrl = (url: string) => url.includes('/chunks') || url.includes('/chunk');
const ok = { status: 200, data: { success: true, data: { uuid: 'rec-1', stage: 'transcribing' } } };

test('the server closed the recording while it was stopping (409 recording_stopped): Stop follows its finish, no spinning', async () => {
  let closed = false;
  await withServer(
    (url, seq) => {
      if (pieceUrl(url) && seq === 2) {
        closed = true;
        return { status: 409, data: { success: false, message: 'Stopped', errors: { reason: 'recording_stopped' } } };
      }
      return ok;
    },
    async (calls, window) => {
      const { controller } = await liveController();
      await controller.stop();
      assert.ok(closed, 'the last piece met the closed recording');
      const state = controller.getSnapshot();
      assert.equal(state.phase, 'finalising');
      assert.equal(state.closedByServer, true);
      assert.equal(calls.filter((c) => c.url.endsWith('/stop')).length, 0, 'nothing to Stop: the server finished it');
      assert.ok(window.includes('-beforeunload'), 'the leave-page prompt is gone');
      controller.dispose();
    },
  );
});

test('a piece refused for good while stopping (401) ends the wait: Stop is sent for the pieces the server holds', async () => {
  await withServer(
    (url, seq) => (pieceUrl(url) && seq === 2 ? { status: 401, data: { success: false, message: 'Unauthenticated.' } } : ok),
    async (calls) => {
      const { controller } = await liveController();
      await controller.stop();
      const stop = calls.find((c) => c.url.endsWith('/stop'));
      assert.ok(stop, 'Stop was sent');
      assert.equal((stop.body as { last_seq: number }).last_seq, 1, 'the two pieces the server holds');
      assert.equal(controller.getSnapshot().phase, 'finalising');
      controller.dispose();
    },
  );
});

test('a piece that keeps failing (500) is waited for only until the limit', async () => {
  await withServer(
    (url, seq) => (pieceUrl(url) && seq === 2 ? { status: 500, data: { success: false } } : ok),
    async (calls) => {
      const { controller } = await liveController(60);
      const started = performance.now();
      await controller.stop();
      assert.ok(performance.now() - started < 3_000, 'Stop did not wait for ever');
      const stop = calls.find((c) => c.url.endsWith('/stop'));
      assert.equal((stop?.body as { last_seq: number } | undefined)?.last_seq, 1);
      assert.equal(controller.getSnapshot().phase, 'finalising');
      controller.dispose();
    },
  );
});

test('letting go at once (sign-out past its time) stops uploads and removes the leave-page prompt', async () => {
  await withServer(
    () => ok,
    async (_calls, window) => {
      const { controller, queue } = await liveController();
      controller.abandonNow();
      assert.equal(controller.getSnapshot().phase, 'idle');
      assert.ok(window.includes('-beforeunload'));
      queue.push(new Blob(['late']));
      assert.equal(queue.count, 2, 'an abandoned queue takes no more pieces');
    },
  );
});
