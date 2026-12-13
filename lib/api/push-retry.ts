/**
 * One retry for the short gap while the API restarts on a push (Stay, 13
 * December 2026, thread 74315958: "yes add"). For about five seconds the proxy
 * has no API behind it, so a request in that window fails although nothing is
 * wrong. The client waits 3 s and sends it once more.
 *
 * Which failures:
 *   502, 503, 404 from the proxy   any method. While no API container is
 *              listed the proxy answers a plain-text "404 page not found";
 *              while the new one starts it answers 502 or 503. The request
 *              never reached the API, so a write is not done twice. The API's
 *              own answers are JSON (a 503 refusal, a 404 for a missing
 *              record), so a reply with a JSON body is the API's and is not
 *              retried.
 *   504, none  GET and HEAD only: a write may have reached the old API before
 *              it stopped, so only reads are sent again.
 * A cancelled request is never retried, and no request is retried twice.
 */

export const PUSH_RETRY_MS = 3000;

/** The fields of an axios error this reads; a plain object in the tests. */
export interface RetryableError {
  code?: string;
  config?: { method?: string; pushRetried?: boolean } | null;
  response?: { status?: number; headers?: Record<string, unknown> | null; data?: unknown } | null;
}

const READS = new Set(['get', 'head']);
const PROXY_STATUSES = new Set([404, 502, 503]);

/** The API answered: a JSON content type, or a body axios read as JSON. */
function isApiAnswer(response: NonNullable<RetryableError['response']>): boolean {
  const type = response.headers?.['content-type'];
  if (typeof type === 'string' && type.toLowerCase().includes('application/json')) return true;
  return typeof response.data === 'object' && response.data !== null;
}

export function shouldRetryForPush(error: RetryableError): boolean {
  const config = error.config;
  if (!config || config.pushRetried) return false;
  if (error.code === 'ERR_CANCELED') return false;
  const response = error.response;
  const status = response?.status;
  if (response && status !== undefined && PROXY_STATUSES.has(status)) return !isApiAnswer(response);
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
