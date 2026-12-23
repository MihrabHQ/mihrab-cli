ARG BUILD_FROM=ghcr.io/mihrabhq/mihrab-cli:latest
FROM ${BUILD_FROM}

# run.mjs starts as root and runs the server as `node`: the Supervisor writes
# /data/options.json for root alone, and /data is mounted over at start.
USER root
COPY run.mjs /app/ha-run.mjs

ENTRYPOINT ["node", "/app/ha-run.mjs"]
