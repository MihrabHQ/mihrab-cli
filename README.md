# mihrab-cli

Offline-first Islamic prayer times CLI and status-bar companion, powered by [`mihrab-methods`](https://github.com/MihrabHQ/mihrab-methods).

Matches the published timetables of 28 national and regional authorities to the minute — including Diyanet, Islamiska Förbundet in Sweden, Saudi Arabia's Umm al-Qura, Morocco's Habous, Algeria's Ministry of Religious Affairs, Indonesia's Kemenag, Egypt, Norway (Islamsk Råd), Oman, the UAE, Qatar, Kuwait, the Maldives, Austria (IGGÖ), South Africa (MJC), UK Wifaqul Ulama, and more — completely offline, with zero telemetry.

For coordinates outside those authorities, `mihrab` offers an explicit `adhan` calculation fallback (`--method mwl|isna|...`), clearly labelled `fallback`.

## Install

Each [release](https://github.com/MihrabHQ/mihrab-cli/releases/latest) has a standalone program for Linux (glibc and musl), macOS and Windows that needs nothing else. On Linux, for example:

```sh
curl -fLo ~/.local/bin/mihrab --create-dirs https://github.com/MihrabHQ/mihrab-cli/releases/latest/download/mihrab-linux-x64
chmod +x ~/.local/bin/mihrab
```

`SHA256SUMS.txt` beside them has their checksums.

> **It is not on npm yet.** A package of this name there is not from us until this line is gone. With Node.js 18 or later it can be built from here:
>
> ```sh
> git clone https://github.com/MihrabHQ/mihrab-cli && cd mihrab-cli
> npm ci && npm run build && npm link
> ```

### Docker (multi-arch `linux/amd64`, `linux/arm64`)

Useful for homelab / self-hosted setups, cron containers, or machines without Node installed (for status bars like Waybar or tmux, prefer the standalone program to avoid container startup latency):

```sh
docker run --rm ghcr.io/mihrabhq/mihrab-cli --city Stockholm --night
docker run --rm ghcr.io/mihrabhq/mihrab-cli ramadan 2027 --ics --city Stockholm > ramadan.ics
```

Pass `MIHRAB_CITY` (with `MIHRAB_COUNTRY`), `MIHRAB_LAT` and `MIHRAB_LON`, or `MIHRAB_PLACE_ID` as environment variables, or mount a persistent config directory at `/home/node/.config/mihrab`.

## Quick start

```sh
# One-time interactive setup (stored in $XDG_CONFIG_HOME/mihrab/config.json)
mihrab init

# Non-interactive setup (great for dotfiles) & inspect active config
mihrab init --city Stockholm --authority sweden
mihrab config

# Any other place, once: the country where several cities share a name, or coordinates
mihrab --city "London, GB"
mihrab --lat 40.7128 --lon -74.0060

# Today's times, countdown, Hijri date, and certification status
mihrab

# Include Islamic midnight and last third of the night
mihrab --night

# Tomorrow or any specific date
mihrab tomorrow
mihrab 2027-03-01

# Next prayer one-liner
mihrab next

# Week, month, or full Ramadan timetable (Suhoor, Iftar, fasting duration)
mihrab week
mihrab month 2027-03
mihrab ramadan 2027

# Qibla bearing and distance to the Kaaba
mihrab qibla

# Live ticking countdown with desktop notifications or a custom shell hook
mihrab watch --notify
mihrab watch --notify --before 10 --prayers dhuhr,asr,maghrib
mihrab watch --on-prayer 'notify-send "Prayer time" "$MIHRAB_PRAYER_LABEL ($MIHRAB_TIME)"'
```

## Status bars, prompts & calendar export

### Waybar
```jsonc
"custom/mihrab": {
  "exec": "mihrab next --waybar",
  "return-type": "json",
  "interval": 30
}
```
Outputs `{"text", "tooltip", "class", "alt"}` where `class` switches from `normal` to `soon` (≤ 15 min) and `now` (≤ 1 min).

### tmux
```tmux
set -g status-right '#(mihrab next --tmux) | %H:%M'
```

### Custom format (Starship / Polybar / scripts)
```sh
mihrab next --format "{next} {time} ({in})"
```
Supported tokens: `{next}`, `{next_key}`, `{current}`, `{current_key}`, `{time}`, `{in}`, `{in_hms}`, `{minutes}`, `{prev}`, `{prev_time}`, `{place}`, `{country}`, `{authority}`, `{date}`, `{hijri}`.

### Export to Calendar (`.ics`) or CSV
```sh
# Block work calendar slots (20 min opaque events with a 10 min reminder)
mihrab month 2027-03 --ics --alarm 10 --duration 20 --busy > march.ics
mihrab ramadan 2027 --ics --prayers fajr,maghrib --alarm 15 > ramadan.ics
mihrab month 2027-03 --csv > march.csv
```

### Shell completions
```sh
# bash
eval "$(mihrab completions bash)"
# zsh
eval "$(mihrab completions zsh)"
# fish
mihrab completions fish | source
```

## Which place, which times

- **A city by name** is looked up among the listed places of every authority. Where several cities have the name, `mihrab` lists them with their countries and asks which; it never picks one for you.
- **Coordinates** get the authority of the country they are in, at its nearest listed place, and the time zone on the ground there, whatever the computer's is. Where no authority publishes, the times are an `adhan` calculation, marked `fallback`.
- **`--authority`** is refused where that authority publishes nothing near.
- **Status** says what the times are: `certified` (the method and its correction list match the published timetable over these dates), `method-only` (the same calculation past the last date checked, a minute off now and then) or `fallback`.
- **Far north**, where the sun does not rise or set that day, an `adhan` calculation has no time to give, and `mihrab` says so.

### Hijri dates

Dates follow the prayer source's own calendar where `mihrab-methods` has it (Morocco, Indonesia, Albania and others), and Umm al-Qura everywhere else. The output names the calendar, and says when a month's start is predicted and not yet announced. `--hijri ummalqura` (or another calendar's name) chooses one; `"hijriOffset": 1` in the config file moves the date by a day. Where Ramadan begins by a sighting, the announcement decides, not this.

## Homelab & self-hosting (`mihrab serve`)

Run `mihrab serve` on a home server, Raspberry Pi, or in Docker (`docker-compose.yml` included) to expose a personal, zero-JS HTML dashboard, JSON API, live subscribable `.ics` calendar, RSS feed, and Prometheus metrics on your LAN:

```sh
mihrab serve --city Stockholm --authority sweden --title "Mihrab Home" --port 3847
```

Or with Docker Compose:

```sh
docker compose up -d
```

On **HexOS** it has an install script, [hexos/mihrab.json](hexos/mihrab.json), which is [waiting to be taken into the HexOS catalogue](https://github.com/eshtek/hexos-app-catalog/pull/318). Until it is there, add it as a custom app in TrueNAS, with this as its Compose YAML; the same goes for TrueNAS itself:

```yaml
services:
  mihrab:
    image: ghcr.io/mihrabhq/mihrab-cli:latest
    restart: unless-stopped
    command: ["serve", "--host", "0.0.0.0"]
    environment:
      MIHRAB_CITY: Stockholm
    ports:
      - "3847:3847"
```

Without a city, or with one that is not found, the server starts all the same and lets you choose one on its page.

| Endpoint | Format | Use case |
|---|---|---|
| `GET /` | HTML (zero JS, auto-refresh, `?compact=1`) | Wall tablet, kiosk, Nextcloud External Sites |
| `GET /health` | JSON | Docker healthcheck, Uptime Kuma |
| `GET /api/today`, `/api/day/YYYY-MM-DD` | JSON | Full day times, Hijri, night thirds, next prayer |
| `GET /api/next` | JSON | Homepage, Glance, TRMNL, scripts |
| `GET /api/ha` | JSON (flat ISO timestamps) | Home Assistant `device_class: timestamp` sensors + `is_ramadan` / `is_friday` / `in_last_third` |
| `GET /api/week`, `/api/month`, `/api/ramadan` | JSON / CSV | Dashboards, spreadsheets (`?format=csv`) |
| `GET /api/places?q=` | JSON | The listed places by name (`&country=GB`, `&limit=30`) |
| `GET /api/quran` | JSON | Every recitation the Mihrab app offers (59): reciter, reading, style, and where its files are |
| `GET /api/qibla` | JSON | Bearing, compass, distance |
| `GET /calendar.ics` | iCalendar | Live calendar subscription (`?days=30&alarm=10&duration=20&busy=1`) |
| `GET /feed.xml` | RSS 2.0 | FreshRSS, Nextcloud News, Glance RSS widget (`?days=7`) |
| `GET /metrics` | Prometheus | Grafana / Prometheus monitoring |
| `GET /rest/*` *(opt-in `--subsonic`)* | OpenSubsonic / Subsonic | Quran tilawah (56 recitations of 114 surahs) for Symfonium, Tempo, Amperfy, Feishin, HA Music Assistant |

Every endpoint defaults to your configured location and accepts query overrides (`?city=`, `?country=`, `?lat=&lon=`, `?authority=`, `?method=`, `?asr=`, `?clock=12h|24h`). Pass `--cors` (or `MIHRAB_CORS=1`) if browser dashboards on another origin fetch the API directly.

### Homelab integrations
- **Home Assistant:** Zero-YAML MQTT Auto-Discovery (`--mqtt`), Home Assistant OS Add-on (`repository.yaml` + `homeassistant-addon/` with sidebar Ingress & Supervisor Mosquitto auto-discovery), `/api/ha` timestamp sensors, and a ready-to-import Adhan blueprint ([docs/ha-adhan-blueprint.yaml](docs/ha-adhan-blueprint.yaml)).
- **Nextcloud:** [Mihrab for Nextcloud](https://github.com/MihrabHQ/mihrab-nextcloud), an app with the times on the dashboard and the Quran in music players, takes its times from this server or program. Without the app: direct CalDAV calendar sync (`mihrab caldav-sync`), native HMAC-SHA256 Nextcloud Talk Bot alerts (`--talk-url` / `--talk-secret`), compact dashboard embed (`/?compact=1`), and RSS feed.
- **Quran Tilawah (Subsonic):** Opt-in `--subsonic` server with on-demand local caching, byte-range seeking, and CLI cache management (`mihrab quran reciters|status|download|remove`).
- **Push alerts & auto-sync:** Optional `--webhook <url>` (ntfy, Home Assistant, a script) with `--before <min>` and `--prayers <list>`, as JSON or, for ntfy, as a message; plus strictly opt-in `--auto-sync` (`MIHRAB_AUTO_SYNC=1`) for weekly background updates of the correction list and the Hijri months.

See [docs/homelab.md](docs/homelab.md) for copy-paste configs for Docker Compose, Home Assistant, Nextcloud, Homepage, Glance, ntfy, Subsonic players, Caddy, and Prometheus.

## Privacy & offline updates

- **100% offline by default.** `mihrab` never guesses your location by IP, never phones home, and collects no analytics. The network is used only by what you turn on: `sync`, `quran download`, and `serve`'s alerts, calendar sync, MQTT and recitations.
- **Opt-in correction sync:** Run `mihrab sync` when you want to check `mihrab-methods`'s public correction feed on GitHub for newer certified dates and Hijri months. Cached lists are stored in `$XDG_CACHE_HOME/mihrab/corrections/` and applied automatically offline.

## Related projects

- [**Mihrab**](https://github.com/MihrabHQ/Mihrab) — the open-source prayer times, Quran, and hadith app for Android, iOS, macOS, Linux, Windows, and Web.
- [**Mihrab for Nextcloud**](https://github.com/MihrabHQ/mihrab-nextcloud) — prayer times on the dashboard and recitations of the Quran for Subsonic music players, on your own Nextcloud, with the times from `mihrab-cli`.
- [**mihrab-methods**](https://github.com/MihrabHQ/mihrab-methods) — the underlying calculation library, ports (Python, Swift, Kotlin, Dart), and free HTTP API.

Mihrab is independent and not affiliated with any religious authority.

## Licence

[MPL-2.0](LICENSE)
