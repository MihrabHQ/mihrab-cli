ARG BUILD_FROM=ghcr.io/mihrabhq/mihrab-cli:latest
FROM ${BUILD_FROM}

USER root
COPY run.mjs /app/ha-run.mjs
RUN mkdir -p /data/cache && chown -R node:node /data/cache
USER node

ENV XDG_CACHE_HOME=/data/cache
ENTRYPOINT ["node", "/app/ha-run.mjs"]
