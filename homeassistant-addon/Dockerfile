# By version: an update of the add-on is then that version, and never an image Home Assistant already had.
FROM ghcr.io/mihrabhq/mihrab-cli:0.1.0

# run.mjs starts as root and runs the server as `node`: the Supervisor writes
# /data/options.json for root alone, and /data is mounted over at start.
USER root
COPY run.mjs /app/ha-run.mjs

ENTRYPOINT ["node", "/app/ha-run.mjs"]
