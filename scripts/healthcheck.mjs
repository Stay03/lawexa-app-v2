#!/usr/bin/env node
/* The app container's health check (30 Nov 2026). The image is node:22-bookworm-slim, which has no
 * curl or wget, so Docker's HEALTHCHECK and Coolify's "cmd" health check both run this file:
 *   node scripts/healthcheck.mjs
 * It asks the running Next server for /next.svg, a static file from public/ that the proxy's matcher
 * skips (any path with a dot), so it proves Next is serving without rendering a page or calling the
 * API. Exit 0 when the answer is 2xx, 1 on any other answer, an error, or no answer within 4 seconds.
 */
const port = process.env.PORT || 3000;

try {
    const response = await fetch(`http://127.0.0.1:${port}/next.svg`, { signal: AbortSignal.timeout(4000) });
    process.exit(response.ok ? 0 : 1);
} catch {
    process.exit(1);
}
