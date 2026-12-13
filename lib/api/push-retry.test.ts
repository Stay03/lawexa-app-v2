import { test } from 'node:test';
import assert from 'node:assert/strict';

import { shouldRetryForPush, waitForRetry, type RetryableError } from './push-retry';

/* The API's restart gap on a push: which failed requests are sent once more. */

function failed(method: string, status?: number, contentType?: string): RetryableError {
  return {
    config: { method },
    response:
      status === undefined
        ? undefined
        : { status, headers: contentType ? { 'content-type': contentType } : {} },
  };
}

test('a 502 or 503 is retried for any method', () => {
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    assert.equal(shouldRetryForPush(failed(method, 502, 'text/html')), true, `${method} 502`);
    assert.equal(shouldRetryForPush(failed(method, 503, 'text/plain')), true, `${method} 503`);
  }
});

test("the proxy's plain-text 404 is retried for any method", () => {
  assert.equal(shouldRetryForPush(failed('get', 404, 'text/plain; charset=utf-8')), true);
  assert.equal(shouldRetryForPush(failed('post', 404, 'text/plain; charset=utf-8')), true);
  assert.equal(shouldRetryForPush(failed('delete', 404)), true, 'a 404 with no content type is not JSON');
});

test("the API's own JSON 404 is never retried", () => {
  assert.equal(shouldRetryForPush(failed('get', 404, 'application/json')), false);
  assert.equal(shouldRetryForPush(failed('post', 404, 'application/json; charset=UTF-8')), false);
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
    assert.equal(shouldRetryForPush(failed('get', status, 'application/json')), false, `${status}`);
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
