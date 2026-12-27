# The one dependency is plain JavaScript, so install it once on the build machine for every platform.
FROM --platform=$BUILDPLATFORM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-alpine
LABEL org.opencontainers.image.title="Cosmic Crew" \
      org.opencontainers.image.description="A peaceful multiplayer space exploration game for the browser" \
      org.opencontainers.image.source="https://github.com/Averexs/cosmic-crew" \
      org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data RUN_AS=1000:1000
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY public ./public
RUN mkdir -p /data && chown node:node /data
# Starts as root just long enough to own /data, then switches to the node user (see dropRoot in server/index.js)
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -qO- "http://127.0.0.1:$PORT/health" || exit 1
CMD ["node", "server/index.js"]
