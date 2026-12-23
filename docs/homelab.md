# Homelab & Self-Hosting Guide

Run `mihrab serve` on a Raspberry Pi, NAS, Proxmox LXC, or Docker host to expose your local prayer timetable across your home network — completely offline by default, with zero telemetry.

## 1. Docker Compose

For HexOS, TrueNAS, Unraid, Synology and others, step by step: [the install guide](install.md). This is the same container, with more of what it can do.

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
      # Where several cities share the name: MIHRAB_COUNTRY: GB
      # Or any point: MIHRAB_LAT and MIHRAB_LON
      MIHRAB_TITLE: Mihrab Home
      # Optional: public URL when behind Caddy / Traefik
      # MIHRAB_BASE_URL: https://prayers.home.lan
      # Optional: push prayer-time alerts to ntfy, Home Assistant or a script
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

### Option A: Zero-YAML MQTT Auto-Discovery (Recommended)
Pass `--mqtt mqtt://your-broker:1883` (or set `MIHRAB_MQTT_URL`, `MIHRAB_MQTT_USER`, `MIHRAB_MQTT_PASS` in Docker Compose or the HAOS Add-on). A single **Mihrab** device appears automatically in **Settings → Devices & services → MQTT** with:
- Timestamp sensors: `Fajr`, `Sunrise`, `Dhuhr`, `Asr`, `Maghrib`, `Isha`, `Islamic Midnight`, `Last Third of Night`, `Next Prayer Time` (`sensor.mihrab_fajr`, `sensor.mihrab_next_prayer_time`, …: the same ones when you change the place)
- Status sensors: `Next Prayer`, `Current Prayer`, `Hijri Date`, `Place`, `Qibla Bearing`
- Binary sensors: `Ramadan`, `Friday`, `Last Third of Night Active`, `Timetable Certified`

### Option B: Home Assistant OS (HAOS) Add-on
Add `https://github.com/MihrabHQ/mihrab-cli` under **Settings → Add-ons → Add-on Store → ⋮ → Repositories**, install **Mihrab Prayer Times**, and start it. It uses the location set in Home Assistant and its Mosquitto broker; both can be changed in the **Configuration** tab.

### Option C: REST `timestamp` Sensors (`configuration.yaml`)
`GET /api/ha` returns a flat JSON object of ISO-8601 timestamps plus `is_ramadan`, `ramadan_day`, `is_friday`, `in_last_third`, and Hijri fields so a single REST poll creates all prayer sensors with `device_class: timestamp`:

```yaml
rest:
  - resource: http://mihrab:3847/api/ha
    scan_interval: 900
    sensor:
      - name: "Mihrab Fajr"
        unique_id: mihrab_fajr
        device_class: timestamp
        value_template: "{{ value_json.fajr }}"
      - name: "Mihrab Sunrise"
        unique_id: mihrab_sunrise
        device_class: timestamp
        value_template: "{{ value_json.sunrise }}"
      - name: "Mihrab Dhuhr"
        unique_id: mihrab_dhuhr
        device_class: timestamp
        value_template: "{{ value_json.dhuhr }}"
      - name: "Mihrab Asr"
        unique_id: mihrab_asr
        device_class: timestamp
        value_template: "{{ value_json.asr }}"
      - name: "Mihrab Maghrib"
        unique_id: mihrab_maghrib
        device_class: timestamp
        value_template: "{{ value_json.maghrib }}"
      - name: "Mihrab Isha"
        unique_id: mihrab_isha
        device_class: timestamp
        value_template: "{{ value_json.isha }}"
      - name: "Mihrab Last Third"
        unique_id: mihrab_last_third
        device_class: timestamp
        value_template: "{{ value_json.last_third }}"
      - name: "Mihrab Next Prayer"
        unique_id: mihrab_next_prayer
        value_template: "{{ value_json.next_prayer_label }}"
        json_attributes:
          - next_prayer
          - next_prayer_time
          - current_prayer
          - current_prayer_label
          - hijri
          - certified
          - place
          - authority
```

### Adhan Automation Blueprint
Import [docs/ha-adhan-blueprint.yaml](ha-adhan-blueprint.yaml) in Home Assistant (**Settings → Automations & scenes → Blueprints → Import Blueprint**) to play Adhan on any speaker/media player with per-prayer toggles, optional separate Fajr Adhan, and volume control.

### Example Automation (Trigger at Maghrib)
```yaml
automation:
  - alias: "Living room lights & Adhan at Maghrib"
    trigger:
      - platform: time
        at: sensor.mihrab_maghrib
    action:
      - service: light.turn_on
        target:
          area_id: living_room
      - service: notify.mobile_app_phone
        data:
          title: "Maghrib"
          message: "Maghrib time has entered."
```

### Live Calendar Subscription
In Home Assistant: **Settings → Devices & services → Add integration → Remote Calendar**, and paste:
```text
http://mihrab:3847/calendar.ics?days=30&alarm=10
```

## 3. Nextcloud

- **[Mihrab for Nextcloud](https://github.com/MihrabHQ/mihrab-nextcloud):** an app with the times on the dashboard for the city each person chooses, and recitations of the Quran for Subsonic music players. Install it, and press **Look for it** in its settings to find this server. [How to connect the two](https://github.com/MihrabHQ/mihrab-nextcloud/blob/main/docs/connect.md). What follows works without the app.
- **Direct CalDAV Calendar Sync (writable calendar, instant phone sync via DAVx5 / iOS):**
  Create a Nextcloud App Password under **Personal settings → Security → Devices & sessions**, then push upcoming prayer times straight into a Nextcloud calendar:
  ```sh
  mihrab caldav-sync \
    --caldav-url https://cloud.home.lan/remote.php/dav/calendars/USER/prayers/ \
    --caldav-user USER \
    --caldav-pass APP_PASSWORD \
    --days 30 --alarm 10 --duration 20 --busy
  ```
  Or set `MIHRAB_CALDAV_URL`, `MIHRAB_CALDAV_USER`, and `MIHRAB_CALDAV_PASS` on `mihrab serve` to keep the calendar synced automatically every week.
- **Read-only `.ics` Calendar Subscription:**
  In **Calendar** → **+ New calendar** → **New subscription from link**, paste `http://mihrab:3847/calendar.ics?days=60&alarm=10`.
  Nextcloud refuses addresses on your own network until you allow them: `occ config:app:set dav webcalAllowLocalAccess --value yes`.
- **Native Nextcloud Talk Bot Alerts:**
  Register a Nextcloud Talk bot (`occ talk:bot:install "Mihrab" "<secret>" "https://mihrab.invalid" --feature response`; the secret has at least 40 characters, and the address is required but not used by a bot that only sends), add it to your family room (**Conversation settings → Bots**, or `occ talk:bot:setup <bot id> <token>`; the token is the end of the room's address), and set `MIHRAB_NEXTCLOUD_TALK_URL` (`https://cloud.home.lan/ocs/v2.php/apps/spreed/api/v1/bot/<token>/message`) + `MIHRAB_NEXTCLOUD_TALK_SECRET` on `mihrab serve`. Mihrab signs every alert with HMAC-SHA256 automatically (supports `--before` and `--prayers`).
- **Nextcloud External Sites / Dashboard Embed:**
  In **Administration settings → External sites**, add `http://mihrab:3847/?compact=1` (or your HTTPS reverse-proxy URL) to embed a clean, zero-JS dark/light prayer dashboard directly inside Nextcloud.
- **Nextcloud News (RSS):**
  Subscribe to `http://mihrab:3847/feed.xml?days=7` for daily prayer times and the Hijri date in your feed reader.

## 4. Homepage (`services.yaml`)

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

## 5. Glance (`glance.yml`)

```yaml
- type: rss
  title: Prayer Times
  feeds:
    - url: http://mihrab:3847/feed.xml?days=3
      title: Mihrab
```

## 6. Push Notifications (ntfy / Home Assistant Webhook)

Set `MIHRAB_WEBHOOK_URL` (or pass `--webhook <url>`). At each prayer (or `--before N` minutes earlier), `mihrab serve` sends a `POST` request.

To an address with `ntfy` in its host name, it is a message with a title, as ntfy shows it. For an ntfy server under another name, set `MIHRAB_WEBHOOK_FORMAT=ntfy` (`--webhook-format ntfy`).

To any other address, it is JSON, with the title also in `X-Title`:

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

An alert that is not delivered is written to the log with the reason (`docker logs mihrab`).

## 7. Reverse Proxy (Caddy / Traefik)

### Caddy
```caddy
prayers.home.lan {
    reverse_proxy mihrab:3847
}
```
`mihrab serve` automatically honours `X-Forwarded-Proto` and `X-Forwarded-Host` for feed links, and uses relative links on the HTML dashboard so subpath proxies (`/mihrab`) work with `MIHRAB_BASE_URL=https://home.lan/mihrab`.

## 8. Quran Tilawah via Subsonic / OpenSubsonic API (`--subsonic`)

Enable `--subsonic` with `--subsonic-user` and `--subsonic-pass` (or `MIHRAB_SUBSONIC=1`, `MIHRAB_SUBSONIC_USER`, `MIHRAB_SUBSONIC_PASS`) on `mihrab serve`. Open to a network, it does not start without a password. It lets you stream complete 114-surah recitations in any Subsonic/OpenSubsonic music player (**Symfonium**, **Tempo**, **Amperfy**, **Substreamer**, **Ultrasonic**, **Feishin**, **Home Assistant Music Assistant**, **DSub**):

- **Server URL:** `http://mihrab:3847` (or your HTTPS reverse-proxy URL)
- **Artists:** Verified whole-surah reciters (Ḥafṣ, Warsh, Qālūn, Shu'bah)
- **Albums:** Complete Mushaf per reciter
- **Tracks:** `001 Al-Fatihah` … `114 An-Nas`
- **Caching:** Surahs are fetched on demand and cached locally under `--quran-dir` (default `/home/node/.cache/mihrab/quran`), serving subsequent plays and byte-range seeks completely offline.
- **Managing server-side downloads:**
  ```sh
  # List reciters and how many surahs are cached locally
  docker exec mihrab mihrab quran reciters
  # Pre-download a full reciter (or specific surahs like --surahs 1,18,36,67)
  docker exec mihrab mihrab quran download balilah
  # Check disk usage or free space
  docker exec mihrab mihrab quran status
  docker exec mihrab mihrab quran remove balilah
  ```

## 9. Prometheus & Grafana

Add `mihrab:3847` to your Prometheus `scrape_configs` (`metrics_path: /metrics`):
- `mihrab_next_prayer_seconds{place, authority, prayer}`
- `mihrab_prayer_timestamp_seconds{place, authority, prayer}`
- `mihrab_certified{place, authority}`
