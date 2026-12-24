# mihrab-cli

[![Latest release](https://img.shields.io/github/v/release/MihrabHQ/mihrab-cli?label=release&color=0E4D41&style=flat)](https://github.com/MihrabHQ/mihrab-cli/releases/latest)
[![License: MPL-2.0](https://img.shields.io/badge/license-MPL--2.0-0E4D41?style=flat)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/MihrabHQ/mihrab-cli/ci.yml?branch=main&label=tests&style=flat)](https://github.com/MihrabHQ/mihrab-cli/actions/workflows/ci.yml)
[![Docker GHCR](https://img.shields.io/badge/ghcr.io-linux%2Famd64%20%7C%20arm64-0E4D41?style=flat)](https://github.com/MihrabHQ/mihrab-cli/pkgs/container/mihrab-cli)

**Open-source, offline-first Islamic prayer times (`Salah` / `Salat` / `Namaz`), Qibla, Hijri & Ramadan CLI, status-bar widget (`Waybar`, `Polybar`, `tmux`, `Starship`), and self-hosted Docker / homelab server — with Home Assistant MQTT, Nextcloud CalDAV & Talk, iCalendar (`.ics`), RSS, Prometheus, and Quran OpenSubsonic / Subsonic streaming.**

Powered by [`mihrab-methods`](https://github.com/MihrabHQ/mihrab-methods), `mihrab` matches the published timetables of 28 national and regional authorities to the minute — including Diyanet (Türkiye & worldwide), Islamiska Förbundet in Sweden, Saudi Arabia's Umm al-Qura, Morocco's Habous, Algeria's Ministry of Religious Affairs, Indonesia's Kemenag, Egypt (EGAS), Malaysia / Singapore / Brunei, Norway (Islamsk Råd), Oman, the UAE, Qatar, Kuwait, Jordan, Tunisia, the Maldives, Austria (IGGÖ), South Africa (MJC), UK Wifaqul Ulama, Pakistan (Banuri Town), Russia (Tatarstan / CDUM), Iran (Tehran), and more — completely offline, with zero telemetry, no ads, and no API keys.

For coordinates outside those authorities, `mihrab` offers an explicit `adhan` astronomical calculation fallback (`--method mwl|isna|egyptian|karachi|ummalqura|...`), clearly labelled `fallback`.

### What it does at a glance

- **Terminal & scripts:** Daily prayer times (`Fajr`, `Sunrise`, `Dhuhr`, `Asr`, `Maghrib`, `Isha`), Islamic midnight & last third of the night (`--night`), Qibla bearing & distance (`mihrab qibla`), Hijri calendar dates, weekly/monthly tables, and full Ramadan Suhoor & Iftar timetables (`mihrab ramadan`) in table, `--json`, `--csv`, `--plain`, or RFC 5545 `--ics` calendar format.
- **Linux / macOS / Windows desktop & status bars:** Native JSON output for **Waybar** (`--waybar`), compact status lines for **tmux** (`--tmux`), **Polybar** (`--polybar`), and **Starship** (`--format`), shell completions (`bash`, `zsh`, `fish`), and live `mihrab watch` countdowns with desktop notifications (`--notify`) and custom `--on-prayer` Adhan / shell hooks.
- **Self-hosted homelab server (`mihrab serve` & Docker):** Zero-JavaScript dark/light HTML prayer dashboard (`/`), REST JSON API, live subscribable `/calendar.ics` and `/feed.xml` RSS feeds, `/metrics` for Prometheus & Grafana, and `ntfy` / webhook prayer alerts — ready for **Docker Compose, Home Assistant OS, Nextcloud, TrueNAS, HexOS, Unraid, Synology, CasaOS, Portainer, and Kubernetes**.
- **Home Assistant, Nextcloud & Quran audio server:** Zero-YAML **Home Assistant MQTT Auto-Discovery** (`--mqtt`) + HAOS Add-on + Adhan speaker blueprint; **Nextcloud** direct CalDAV sync (`mihrab caldav-sync`), signed Nextcloud Talk Bot alerts, and companion Nextcloud app; and an opt-in **OpenSubsonic / Subsonic Quran tilawah server** (`--subsonic`) streaming 56 complete 114-surah recitations (Ḥafṣ, Warsh, Qālūn, Shu'bah) to Symfonium, Tempo, Amperfy, Feishin, Ultrasonic, and Home Assistant Music Assistant with local offline caching.

## Install

**[The install guide](docs/install.md)** has the steps for HexOS, TrueNAS, Docker, Unraid, Synology, CasaOS, Portainer, Home Assistant, Kubernetes, Nextcloud, Linux, macOS and Windows. In short:

On Linux and macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.ps1 | iex
```

It is a program that needs nothing else, held to its checksum. **To update it: `mihrab update`** (from 0.2.0 on; before that, the same line again). How servers and containers are updated is [in the guide](docs/install.md#update). By hand, everything is in each [release](https://github.com/MihrabHQ/mihrab-cli/releases/latest), with `SHA256SUMS.txt`.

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

Pass `MIHRAB_CITY` (with `MIHRAB_COUNTRY`), `MIHRAB_PLACE_ID`, or `MIHRAB_LAT` and `MIHRAB_LON` as environment variables. Mount `/home/node/.cache/mihrab` to persist synced correction lists and cached Quran recitations (and `/home/node/.config/mihrab` if you also keep a `config.json` file).

## Quick start

```sh
# One-time interactive setup (stored in $XDG_CONFIG_HOME/mihrab/config.json)
mihrab init

# Non-interactive setup (great for dotfiles) & inspect active config
mihrab init --city Stockholm --authority sweden
mihrab config

# List certified authorities or search listed places
mihrab authorities
mihrab places London --country GB

# Any other place, once: city + country, exact place ID, or coordinates
mihrab --city "London, GB"
mihrab --place-id sweden:stockholm
mihrab --lat 40.7128 --lon -74.0060

# Today's times, countdown, Hijri date, and certification status
mihrab

# 12-hour clock, juristic Asr choice, night thirds, or authority extra columns
mihrab --12h
mihrab --asr hanafi
mihrab --night
mihrab --city Tehran --extra

# Yesterday, tomorrow, or any specific date
mihrab yesterday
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

### tmux & Polybar
```tmux
set -g status-right '#(mihrab next --tmux) | %H:%M'
```
```sh
mihrab next --polybar
```

### Custom format (Starship / Polybar / scripts)
```sh
mihrab next --format "{next} {time} ({in})"
```
Supported tokens: `{next}`, `{next_key}`, `{current}`, `{current_key}`, `{time}`, `{in}`, `{in_hms}`, `{minutes}`, `{prev}`, `{prev_time}`, `{place}`, `{country}`, `{authority}`, `{date}`, `{hijri}`.

Starship (`~/.config/starship.toml`):
```toml
[custom.mihrab]
command = 'mihrab next --format "{next} {time} ({in})"'
when = "command -v mihrab"
```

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

- **A city by name** is looked up among the listed places of every authority (`mihrab places <query>`). Where several cities have the name, `mihrab` lists them with their countries and asks which (`--city "London, GB"` or `--country GB`); it never picks one for you. `--place-id <id>` (e.g. `sweden:stockholm`) selects an exact listed entry directly.
- **Coordinates** get the authority of the country they are in, at its nearest listed place, and the time zone on the ground there (`--tz <zone>` overrides the time zone for `--method`), whatever the computer's is. Where no authority publishes, the times are an `adhan` calculation, marked `fallback`.
- **`--authority`** is refused where that authority publishes nothing near.
- **`--asr`** chooses `printed` (default: the authority's published Asr), `shafii`, or `hanafi`. **`--extra`** includes columns an authority publishes beyond the six (such as Tehran's sunset and midnight, or Wifaqul Ulama's Shafi'i Asr).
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

On HexOS, TrueNAS, Unraid, Synology and other home servers: [the install guide](docs/install.md#the-server).

Without a city, or with one that is not found, the server starts all the same and lets you pick one on its page (opening a bookmarkable `/?placeId=…` view; set `MIHRAB_CITY` or `MIHRAB_PLACE_ID` to configure the server's default location across all devices and API endpoints).

| Endpoint | Format | Use case |
|---|---|---|
| `GET /` | HTML (zero JS, auto-refresh, `?compact=1`, `?choose=1`) | Wall tablet, kiosk, Nextcloud External Sites |
| `GET /health` | JSON | Docker healthcheck, Uptime Kuma (includes `latest` when `--auto-sync` is on) |
| `GET /api/today`, `/api/day/YYYY-MM-DD` | JSON | Full day times, Hijri, night thirds, `previous` & `upcoming` countdown timeline |
| `GET /api/next` | JSON | Homepage, Glance, TRMNL, scripts |
| `GET /api/ha` | JSON (flat ISO timestamps) | Home Assistant `device_class: timestamp` sensors + `is_ramadan` / `is_friday` / `in_last_third` |
| `GET /api/week`, `/api/month` | JSON / CSV | Dashboards, spreadsheets (`?month=YYYY-MM`, `?format=csv`) |
| `GET /api/ramadan` | JSON | Full Ramadan Suhoor, Iftar, and fast duration (`?year=2027` or Hijri `?year=1448`) |
| `GET /api/places?q=` | JSON | The listed places by name (`&country=GB`, `&authority=`, `&limit=30`) |
| `GET /api/quran` | JSON | Every recitation the Mihrab app offers (59): reciter, reading, style, lengths, sizes, and URLs |
| `GET /api/qibla` | JSON | Bearing, compass, distance |
| `GET /calendar.ics` | iCalendar | Live calendar subscription (`?days=30&alarm=10&duration=20&busy=1&prayers=fajr,dhuhr,asr,maghrib,isha`) |
| `GET /feed.xml` | RSS 2.0 | FreshRSS, Nextcloud News, Glance RSS widget (`?days=7`) |
| `GET /metrics` | Prometheus | Grafana / Prometheus monitoring |
| `GET` / `POST /rest/*` *(opt-in `--subsonic`)* | OpenSubsonic / Subsonic | Quran tilawah (56 whole-surah recitations of 114 surahs) for Symfonium, Tempo, Amperfy, Feishin, HA Music Assistant |

Location and calculation endpoints default to your configured place and accept query overrides (`?placeId=` / `?place=`, `?city=`, `?country=`, `?lat=&lon=`, `?tz=`, `?authority=`, `?method=`, `?asr=`, `?hijri=`; plus `?clock=12h|24h` on `/`, `/api/today`, `/api/day/:date`, `/api/next`, `/feed.xml`, and CSV output). Pass `--cors` (or `MIHRAB_CORS=1`) if browser dashboards on another origin fetch the API directly.

### Homelab integrations
- **Home Assistant:** Zero-YAML MQTT Auto-Discovery (`--mqtt`), Home Assistant OS Add-on (`repository.yaml` + `homeassistant-addon/` with sidebar Ingress & Supervisor Mosquitto auto-discovery), `/api/ha` timestamp sensors, and a ready-to-import Adhan blueprint ([docs/ha-adhan-blueprint.yaml](docs/ha-adhan-blueprint.yaml)).
- **Nextcloud:** [Mihrab for Nextcloud](https://github.com/MihrabHQ/mihrab-nextcloud), an app with the times on the dashboard and the Quran in music players, takes its times from this server or program. Without the app: direct CalDAV calendar sync (`mihrab caldav-sync` or `--caldav-url` / `--caldav-user` / `--caldav-pass` on `serve`), native HMAC-SHA256 Nextcloud Talk Bot alerts (`--talk-url` / `--talk-secret`), compact dashboard embed (`/?compact=1`), and RSS feed.
- **Quran Tilawah (Subsonic):** Opt-in `--subsonic` server (requires `--subsonic-pass` / `MIHRAB_SUBSONIC_PASS` when bound outside loopback) with on-demand local caching, byte-range seeking, and CLI catalogue & cache management (`mihrab quran reciters|catalog|status|download|remove`, with `--surahs 1,18,36` or `1-10` and `--quran-dir`).
- **Push alerts & auto-sync:** Optional `--webhook <url>` (ntfy, Home Assistant, a script) with `--webhook-format json|ntfy`, `--before <min>`, and `--prayers <list>`; plus strictly opt-in `--auto-sync` (`MIHRAB_AUTO_SYNC=1`) for weekly background updates of the correction list and the Hijri months, and to check for a newer release.

See [docs/homelab.md](docs/homelab.md) for copy-paste configs for Docker Compose, Home Assistant, Nextcloud, Homepage, Glance, ntfy, Subsonic players, Caddy, and Prometheus.

## Privacy & offline updates

- **100% offline by default.** `mihrab` never guesses your location by IP, never phones home, and collects no analytics. The network is used only by what you turn on: `sync`, `update`, `quran download`, `caldav-sync`, and `serve`'s `--auto-sync`, alerts (`--webhook`, `--talk-url`), `--caldav-url`, `--mqtt`, and `--subsonic` recitations.
- **Opt-in correction sync:** Run `mihrab sync` when you want to check `mihrab-methods`'s public correction feed on GitHub for newer certified dates and Hijri months. Cached lists are stored in `$XDG_CACHE_HOME/mihrab/corrections/` and applied automatically offline.

## Related projects

- [**Mihrab**](https://github.com/MihrabHQ/Mihrab) — the open-source prayer times, Quran, and hadith app for Android, iOS, macOS, Linux, Windows, and Web.
- [**Mihrab for Nextcloud**](https://github.com/MihrabHQ/mihrab-nextcloud) — prayer times on the dashboard and recitations of the Quran for Subsonic music players, on your own Nextcloud, with the times from `mihrab-cli`.
- [**mihrab-methods**](https://github.com/MihrabHQ/mihrab-methods) — the underlying calculation library, ports (Python, Swift, Kotlin, Dart), and free HTTP API.

Mihrab is independent and not affiliated with any religious authority.

## Licence

[MPL-2.0](LICENSE)
