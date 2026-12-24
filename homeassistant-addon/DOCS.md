# Mihrab Prayer Times — Home Assistant Add-on

Offline-first Islamic prayer times (Salah / Namaz), Qibla, Hijri, Ramadan, and Quran OpenSubsonic server matching the published timetables of 28 national and regional authorities to the minute via `mihrab-methods`.

## Installation

1. In Home Assistant, go to **Settings → Apps → Install app**, then the menu and **Repositories**. In older versions: **Settings → Add-ons → Add-on Store → ⋮ → Repositories**.
2. Add `https://github.com/MihrabHQ/mihrab-cli`.
3. Install **Mihrab Prayer Times** and start it. It uses the location set in Home Assistant.

To choose another place, set `city` (and `country`, where several cities share the name) or `lat` and `lon` in the **Configuration** tab. `authority` picks another timetable for the same place.

## Zero-YAML MQTT Auto-Discovery

If the **Mosquitto broker** add-on is installed, Mihrab discovers its host and credentials automatically — leave `mqtt_url` blank and start the add-on. To use an external broker, set `mqtt_url`, `mqtt_user`, and `mqtt_pass`.

A **Mihrab** device with all prayer timestamp sensors, `Next Prayer`, `Hijri Date`, `Qibla Bearing`, `Ramadan`, `Friday`, and `Timetable Certified` binary sensors will appear automatically under **Settings → Devices & services → MQTT**, and stays online across Home Assistant restarts.

## Sidebar Dashboard (Ingress)

Enable **Show in sidebar** on the add-on info page to access the zero-JS Mihrab dashboard directly inside Home Assistant (including remotely via Nabu Casa / HA Companion App).

## Quran recitations (Subsonic)

Turn on `subsonic` and set `subsonic_pass`: the add-on does not start with one and without the other, because the port is open to your network.

## HTTP Endpoints (Port 3847)

- `/` — Zero-JS dark/light prayer dashboard
- `/api/ha` — Flat ISO-8601 timestamps for `device_class: timestamp` sensors
- `/api/next` & `/api/today` — JSON API
- `/calendar.ics` — Subscribable calendar
- `/feed.xml` — RSS 2.0 feed
- `/metrics` — Prometheus metrics
