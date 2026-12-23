#!/bin/sh
# Runs the image as the guide says to: scripts/check-image.sh <image>
set -eu
image=$1
name=mihrab-check-$$
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT

docker run --rm "$image" --city Stockholm --night
docker run -d --name "$name" --read-only -e MIHRAB_CITY=Stockholm -v "$name:/home/node/.cache/mihrab" \
  "$image" serve --host 0.0.0.0 >/dev/null
i=0
until docker exec "$name" wget -qO- http://127.0.0.1:3847/health; do
  i=$((i + 1)); [ "$i" -lt 20 ] || { docker logs "$name"; exit 1; }
  sleep 1
done
echo
docker exec "$name" mihrab quran status
docker exec "$name" sh -c 'touch /home/node/.cache/mihrab/x && rm /home/node/.cache/mihrab/x'
# It stops when asked, and not when Docker loses patience.
start=$(date +%s); docker stop -t 10 "$name" >/dev/null; [ $(($(date +%s) - start)) -lt 8 ]
docker rm -fv "$name" >/dev/null; docker volume rm "$name" >/dev/null 2>&1 || true
echo "$image: ok"
