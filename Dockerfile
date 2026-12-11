# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS builder

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

RUN npm ci --no-audit --no-fund

COPY tsconfig.json prisma7.config.ts ./
COPY prisma/ ./prisma/
COPY src/ ./src/

RUN --network=none DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build_placeholder \
    ./node_modules/.bin/prisma generate --config prisma7.config.ts

RUN npm run typecheck \
    && npm run build

RUN test -f dist/server.js \
    && test -f dist/generated/prisma/client.js

RUN npm prune --omit=dev --no-audit --no-fund

# TypeScript is an optional peer retained by npm.
# The compiled API must not require the compiler at runtime.
RUN rm -rf \
        /app/node_modules/typescript \
        /app/node_modules/@typescript/typescript-linux-x64 \
    && rm -f \
        /app/node_modules/.bin/tsc \
        /app/node_modules/.bin/tsserver \
    && test ! -e /app/node_modules/@typescript/typescript-linux-x64/lib/tsc

# Preserve Node.js license notices where supplied.
RUN mkdir -p /node-notices \
    && for f in /usr/local/LICENSE /usr/local/share/doc/node/LICENSE; do \
         if [ -f "$f" ]; then cp "$f" /node-notices/LICENSE; fi; \
       done

FROM debian:bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        openssl \
        libstdc++6 \
        libatomic1 \
        dumb-init \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 node \
    && useradd --uid 1000 --gid node --create-home --shell /usr/sbin/nologin node

COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /node-notices/ /usr/local/share/doc/node/

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY docs/openapi.json ./docs/openapi.json

ENV NODE_ENV=production
ENV PORT=5000

USER node

EXPOSE 5000
STOPSIGNAL SIGTERM

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
