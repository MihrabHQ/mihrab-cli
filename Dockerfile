FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY bin ./bin
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
LABEL org.opencontainers.image.title="mihrab-cli" \
      org.opencontainers.image.description="Offline-first Islamic prayer times (Salah/Namaz), Qibla, Hijri & Ramadan CLI and self-hosted homelab server — matching 28 published timetables, with Home Assistant MQTT, Nextcloud CalDAV, iCalendar & Quran OpenSubsonic streaming." \
      org.opencontainers.image.url="https://mihrab.elghamri.se/" \
      org.opencontainers.image.source="https://github.com/MihrabHQ/mihrab-cli" \
      org.opencontainers.image.documentation="https://github.com/MihrabHQ/mihrab-cli/blob/main/docs/homelab.md" \
      org.opencontainers.image.licenses="MPL-2.0"

WORKDIR /app
ENV NODE_ENV=production \
    MIHRAB_CONTAINER=1 \
    XDG_CONFIG_HOME=/home/node/.config \
    XDG_CACHE_HOME=/home/node/.cache

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/bin ./bin
COPY --from=build /app/dist ./dist

# `docker exec mihrab mihrab quran status`: the command by its own name.
RUN chmod +x /app/bin/mihrab.js && ln -s /app/bin/mihrab.js /usr/local/bin/mihrab \
 && mkdir -p /home/node/.config/mihrab /home/node/.cache/mihrab \
 && chown -R node:node /home/node/.config /home/node/.cache

USER node
EXPOSE 3847
ENTRYPOINT ["node", "/app/bin/mihrab.js"]
