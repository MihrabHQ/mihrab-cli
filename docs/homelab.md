# Homelab & Self-Hosting Guide

Run `mihrab serve` on a Raspberry Pi, NAS, Proxmox LXC, or Docker host to expose your local prayer timetable across your home network — completely offline by default, with zero telemetry.

## 1. Docker Compose

```yaml
services:
  mihrab:
    image: ghcr.io/mihrabhq/mihrab-cli:latest
    container_name: mihrab
    restart: unless-stopped
    read_only: true
    command: ["serve", "--host", "0.0.0.0", "--port", "3847"]
    ports:
      - "3847:3847"
    environment:
      MIHRAB_CITY: Stockholm
      MIHRAB_AUTHORITY: sweden
      MIHRAB_TITLE: Mihrab Home
      # Optional: public URL when behind Caddy / Traefik
      # MIHRAB_BASE_URL: https://prayers.home.lan
      # Optional: push prayer-time alerts to ntfy / Gotify / Home Assistant
      # MIHRAB_WEBHOOK_URL: https://ntfy.home.lan/prayers
      # MIHRAB_BEFORE: "10"
      # MIHRAB_PRAYERS: fajr,dhuhr,asr,maghrib,isha
      # Optional: opt-in weekly check for newer correction lists from mihrab-methods
      # MIHRAB_AUTO_SYNC: "1"
      # MIHRAB_CORS: "1"
    volumes:
      - mihrab_cache:/home/node/.cache/mihrab
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3847/health"]
      interval: 60s
      timeout: 5s
      retries: 3

volumes:
  mihrab_cache:
```

## 2. Home Assistant

### REST Sensor (`configuration.yaml`)
```yaml
rest:
  - resource: http://mihrab:3847/api/next
    scan_interval: 60
    sensor:
      - name: "Next Prayer"
        value_template: "{{ value_json.label }} {{ value_json.time }}"
        json_attributes:
          - next
          - current
          - time
          - minutesUntil
          - in
          - status
```

### Live Calendar Subscription
In Home Assistant: **Settings → Devices & services → Add integration → Remote Calendar**, and paste:
```text
http://mihrab:3847/calendar.ics?days=30&alarm=10
```

## 3. Homepage (`services.yaml`)

```yaml
- Mihrab:
    href: http://mihrab:3847
    description: Prayer times
    widget:
      type: customapi
      url: http://mihrab:3847/api/next
      mappings:
        - field: label
          label: Next
        - field: time
          label: At
        - field: in
          label: In
        - field: currentLabel
          label: Active
```

## 4. Glance (`glance.yml`)

```yaml
- type: rss
  title: Prayer Times
  feeds:
    - url: http://mihrab:3847/feed.xml?days=3
      title: Mihrab
```

## 5. Push Notifications (`ntfy.sh` / Home Assistant Webhook)

Set `MIHRAB_WEBHOOK_URL` (or pass `--webhook <url>`). At each prayer (or `--before N` minutes earlier), `mihrab serve` sends a `POST` request with `Content-Type: application/json` and `X-Title: <title> — <prayer>`:

```json
{
  "event": "prayer",
  "title": "Mihrab Home",
  "prayer": "maghrib",
  "label": "Maghrib",
  "time": "14:54",
  "date": "2026-12-15",
  "place": "Stockholm",
  "authority": "sweden",
  "beforeMinutes": 10,
  "message": "Maghrib in 10 min (14:54) in Stockholm"
}
```

## 6. Reverse Proxy (Caddy / Traefik)

### Caddy
```caddy
prayers.home.lan {
    reverse_proxy mihrab:3847
}
```
`mihrab serve` automatically honours `X-Forwarded-Proto` and `X-Forwarded-Host` for feed links, and uses relative links on the HTML dashboard so subpath proxies (`/mihrab`) work with `MIHRAB_BASE_URL=https://home.lan/mihrab`.

## 7. Prometheus & Grafana

Add `mihrab:3847` to your Prometheus `scrape_configs` (`metrics_path: /metrics`):
- `mihrab_next_prayer_seconds{place, authority, prayer}`
- `mihrab_prayer_timestamp_seconds{place, authority, prayer}`
- `mihrab_certified{place, authority}`
