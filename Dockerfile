# syntax=docker/dockerfile:1.7
#
# The app image, built on GitHub's machines (Stay, 30 Nov 2026: "Let's see the
# GitHub machine option") so a push no longer compiles the app on the server
# that runs Lawexa (16:12 to 16:17 on 30 Nov, and 27 Nov). It mirrors the
# server's nixpacks build exactly: Node 22, `npm ci`, `npm run build`,
# `npm start` on port 3000, dev dependencies kept, so the app behaves the same.
# Shrinking it (Next's standalone output, pruning) is a later, separate step.

FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Next bakes these into the build. Coolify passes them to the build today; the
# workflow passes the same names. LAWEXA_SSR_KEY comes in as a build secret,
# so it never lands in an image layer.
ARG SOURCE_COMMIT
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_REVERB_APP_KEY
ARG NEXT_PUBLIC_REVERB_HOST
ARG NEXT_PUBLIC_REVERB_PORT
ARG NEXT_PUBLIC_REVERB_SCHEME
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID
ARG NEXT_PUBLIC_FIREBASE_VAPID_KEY
ARG V2_ENABLED
ARG V2_DEFAULT
ARG LAWEXA_ASSET_TOKEN
ARG LAWEXA_ASSET_CHECK_ORIGIN

ENV SOURCE_COMMIT=$SOURCE_COMMIT \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_REVERB_APP_KEY=$NEXT_PUBLIC_REVERB_APP_KEY \
    NEXT_PUBLIC_REVERB_HOST=$NEXT_PUBLIC_REVERB_HOST \
    NEXT_PUBLIC_REVERB_PORT=$NEXT_PUBLIC_REVERB_PORT \
    NEXT_PUBLIC_REVERB_SCHEME=$NEXT_PUBLIC_REVERB_SCHEME \
    NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID \
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET \
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID \
    NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID \
    NEXT_PUBLIC_FIREBASE_VAPID_KEY=$NEXT_PUBLIC_FIREBASE_VAPID_KEY \
    V2_ENABLED=$V2_ENABLED \
    V2_DEFAULT=$V2_DEFAULT \
    LAWEXA_ASSET_TOKEN=$LAWEXA_ASSET_TOKEN \
    LAWEXA_ASSET_CHECK_ORIGIN=$LAWEXA_ASSET_CHECK_ORIGIN \
    NEXT_TELEMETRY_DISABLED=1

RUN --mount=type=secret,id=lawexa_ssr_key \
    LAWEXA_SSR_KEY="$(cat /run/secrets/lawexa_ssr_key 2>/dev/null || true)" npm run build \
    && rm -rf .next/cache

FROM node:22-bookworm-slim AS run
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1

ARG SOURCE_COMMIT
ENV SOURCE_COMMIT=$SOURCE_COMMIT

COPY --from=build /app ./

EXPOSE 3000

# Coolify's own health check needs curl or wget, which this slim image does
# not have, so the image checks itself with Node's built-in fetch. It asks for
# a static file from public/ (the proxy's matcher skips any path with a dot),
# so the check proves Next is serving without rendering a page or calling the
# API. Docker marks the container healthy or unhealthy from it; after a deploy,
# `docker inspect` shows the state before Coolify's check is turned back on.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3   CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/next.svg',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

# Runtime settings (LAWEXA_SSR_KEY, V2_ENABLED, V2_DEFAULT and the rest) stay
# in Coolify's environment for the container, as today.
CMD ["npm", "start"]
