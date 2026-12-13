/**
 * One retry for the short gap while the API restarts on a push (Stay, 13
 * December 2026, thread 74315958: "yes add"). For about five seconds the proxy
 * has no API behind it, so a request in that window fails although nothing is
 * wrong. The client waits 3 s and sends it once more.
 *
 * Which failures:
 *   502, 503   any method: the proxy answered for an API that was not there,
 *              so the request never reached it and a write is not done twice.
 *   404 text   any method: while no API container is listed the proxy has no
 *              route and answers a plain-text "404 page not found". The API's
 *              own 404s are JSON, so a 404 that is not JSON never reached it.
 *   504, none  GET and HEAD only: a write may have reached the old API before
 *              it stopped, so only reads are sent again.
 * A cancelled request is never retried, and no request is retried twice.
 */

export const PUSH_RETRY_MS = 3000;

/** The fields of an axios error this reads; a plain object in the tests. */
export interface RetryableError {
  code?: string;
  config?: { method?: string; pushRetried?: boolean } | null;
  response?: { status?: number; headers?: Record<string, unknown> | null } | null;
}

const READS = new Set(['get', 'head']);

/** A 404 from the proxy, not the API: its body is not JSON. */
function isProxyNotFound(response: RetryableError['response']): boolean {
  if (response?.status !== 404) return false;
  const type = response.headers?.['content-type'];
  return !(typeof type === 'string' && type.toLowerCase().includes('application/json'));
}

export function shouldRetryForPush(error: RetryableError): boolean {
  const config = error.config;
  if (!config || config.pushRetried) return false;
  if (error.code === 'ERR_CANCELED') return false;
  const status = error.response?.status;
  if (status === 502 || status === 503 || isProxyNotFound(error.response)) return true;
  const read = READS.has((config.method ?? 'get').toLowerCase());
  return read && (status === undefined || status === 504);
}

/** Resolves after `ms`, or rejects at once if the request is cancelled while it waits. */
export function waitForRetry(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
