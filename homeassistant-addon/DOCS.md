# Mihrab Prayer Times — Home Assistant Add-on

Offline-first Islamic prayer times server matching the published timetables of 28 national and regional authorities to the minute via `mihrab-methods`.

## Installation

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store → ⋮ → Repositories**.
2. Add `https://github.com/MihrabHQ/mihrab-cli`.
3. Install **Mihrab Prayer Times**, set your `city` & `authority` (or `lat` & `lon`) in the **Configuration** tab, and start the add-on.

## Zero-YAML MQTT Auto-Discovery

Set `mqtt_url` (for example `mqtt://core-mosquitto:1883`) plus `mqtt_user` and `mqtt_pass`. A **Mihrab** device with all prayer timestamp sensors, `Next Prayer`, `Hijri Date`, `Qibla Bearing`, `Ramadan`, `Friday`, and `Timetable Certified` binary sensors will appear automatically under **Settings → Devices & services → MQTT**.

## HTTP Endpoints (Port 3847)

- `/` — Zero-JS dark/light prayer dashboard
- `/api/ha` — Flat ISO-8601 timestamps for `device_class: timestamp` sensors
- `/api/next` & `/api/today` — JSON API
- `/calendar.ics` — Subscribable calendar
- `/feed.xml` — RSS 2.0 feed
- `/metrics` — Prometheus metrics
