import { test } from 'node:test';
import assert from 'node:assert/strict';

import { shouldRetryForPush, waitForRetry, type RetryableError } from './push-retry';

/* The API's restart gap on a push: which failed requests are sent once more. */

/** A failed request. `proxy` is the proxy's plain-text reply; otherwise the API's JSON one. */
function failed(method: string, status?: number, from: 'proxy' | 'api' = 'proxy'): RetryableError {
  if (status === undefined) return { config: { method } };
  return {
    config: { method },
    response:
      from === 'proxy'
        ? { status, headers: { 'content-type': 'text/plain; charset=utf-8' }, data: `${status} page not found` }
        : { status, headers: { 'content-type': 'application/json' }, data: { success: false, message: 'TEST DATA' } },
  };
}

test("the proxy's 502, 503 and plain-text 404 are retried for any method", () => {
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    for (const status of [502, 503, 404]) {
      assert.equal(shouldRetryForPush(failed(method, status)), true, `${method} ${status}`);
    }
  }
  assert.equal(shouldRetryForPush({ config: { method: 'post' }, response: { status: 502, data: '' } }), true, 'an empty body');
});

test("the API's own JSON 404 and 503 are never retried", () => {
  for (const method of ['get', 'post']) {
    assert.equal(shouldRetryForPush(failed(method, 404, 'api')), false, `${method} 404`);
    assert.equal(shouldRetryForPush(failed(method, 503, 'api')), false, `${method} 503`);
  }
  // A JSON body counts even when the content type is missing.
  assert.equal(shouldRetryForPush({ config: { method: 'post' }, response: { status: 503, headers: {}, data: { message: 'TEST DATA' } } }), false);
});

test('a 504 or no response is retried for reads only', () => {
  assert.equal(shouldRetryForPush(failed('get', 504)), true);
  assert.equal(shouldRetryForPush(failed('HEAD')), true);
  assert.equal(shouldRetryForPush(failed('get')), true);
  assert.equal(shouldRetryForPush(failed('post', 504)), false);
  assert.equal(shouldRetryForPush(failed('post')), false);
  assert.equal(shouldRetryForPush(failed('patch')), false);
});

test('other failures, a cancelled request and a second failure are not retried', () => {
  for (const status of [400, 401, 403, 422, 429, 500]) {
    assert.equal(shouldRetryForPush(failed('get', status, 'api')), false, `${status}`);
  }
  assert.equal(shouldRetryForPush({ ...failed('get'), code: 'ERR_CANCELED' }), false);
  assert.equal(shouldRetryForPush({ config: { method: 'get', pushRetried: true }, response: { status: 502 } }), false);
  assert.equal(shouldRetryForPush({ response: { status: 502 } }), false, 'no config to resend');
});

test('the wait ends after its time, or at once when the request is cancelled', async () => {
  const started = Date.now();
  await waitForRetry(20);
  assert.ok(Date.now() - started >= 15);

  const controller = new AbortController();
  const waiting = waitForRetry(10_000, controller.signal);
  controller.abort(new Error('cancelled'));
  await assert.rejects(waiting, /cancelled/);

  const already = new AbortController();
  already.abort(new Error('gone'));
  await assert.rejects(waitForRetry(10_000, already.signal), /gone/);
});
