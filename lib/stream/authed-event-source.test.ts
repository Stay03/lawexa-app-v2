import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AuthedEventSource } from './authed-event-source';

/* An answer moving over from Reverb mid-way resumes after the last event it
 * had (thread 0f1d0f02, 3 Dec 2026): the first request sends `Last-Event-ID`,
 * as a reconnect does, so the API replays only what came after. TEST DATA. */

async function firstRequestHeaders(options: { lastEventId?: string }) {
  const seen: Record<string, string>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => {
    seen.push({ ...(init?.headers ?? {}) });
    // A stream that never sends: the source stays open until closed.
    return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }) as typeof fetch;
  try {
    const source = new AuthedEventSource('http://127.0.0.1:8710/api/chat/stream/TEST-exec', { getToken: () => 'TEST-token', ...options });
    await new Promise((resolve) => setTimeout(resolve, 10));
    source.close();
  } finally {
    globalThis.fetch = realFetch;
  }
  return seen[0];
}

test('a starting lastEventId goes out as Last-Event-ID on the first request', async () => {
  const headers = await firstRequestHeaders({ lastEventId: '1796340013589-0' });
  assert.equal(headers['Last-Event-ID'], '1796340013589-0');
  assert.equal(headers.Authorization, 'Bearer TEST-token');
});

test('without one, the first request asks for the stream from the top', async () => {
  const headers = await firstRequestHeaders({});
  assert.equal(headers['Last-Event-ID'], undefined);
});
