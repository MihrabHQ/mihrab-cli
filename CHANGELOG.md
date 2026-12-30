# Changelog

All notable changes to `mihrab-cli` are recorded here.

## Unreleased

### Fixed
- Windows: updating, by the install line or `mihrab update`, no longer stops when a virus scanner still holds the new program: it tries again for ten seconds. The install line puts the version you had back if that is not enough; before, it could leave you without `mihrab`.

## 0.2.1 (2026-12-24)

### Fixed
- `mihrab serve --subsonic` no longer stops altogether when a recitation fails after its first part was sent (`ERR_HTTP_HEADERS_SENT`). The player is told by a cut connection, and the server goes on.
- A recitation is kept only when it is whole. One that was cut short, by an earlier version too, is fetched again; one whose source goes silent for 30 seconds is given up, instead of being waited for without end. `mihrab quran download` says why one failed.
- `mihrab quran download` writes each surah to the disk as it comes, instead of holding all of it (over 100 MB for al-Baqarah) in memory.
- `mihrab update` and `mihrab sync` give up on a server that does not answer.

### Changed
- Faster in a status bar: `mihrab next` no longer reads the server and the recitations at every start (about 20 ms less each time).
- `mihrab serve` looks up its own place once, and not at every request.

## 0.2.0 (2026-12-24)

### Added
- `mihrab update` puts the newest version in the place of the old one, after its checksum and a trial run; `--check` only looks. Installed by npm, Homebrew, Scoop or as a container, it says how those are updated.
- One line installs it on Linux and macOS, and one on Windows, and the same line updates (`install.sh`, `install.ps1`).
- A server started with `--auto-sync` also looks for a newer version, and says so at the foot of its page and in `/health` (`latest`).
- An install guide for every platform (`docs/install.md`), and how each is updated.

### Fixed
- The Home Assistant add-on is built from the image of its own version, so that an update of it is one.
- `mihrab` runs for a user without a home folder, such as a systemd service with `DynamicUser`; before, it stopped with `uv_os_homedir`.

## 0.1.0 (2026-12-23)

### Added
- Initial release of `mihrab-cli` (`mihrab` binary):
  - Offline-first prayer times across all certified authorities in `mihrab-methods`, with lazy per-authority loading for fast startup.
  - Explicit `adhan` calculation fallback (`--method mwl|isna|egyptian|karachi|ummalqura|dubai|kuwait|qatar|singapore|tehran|turkey|moonsighting`) clearly labelled `fallback` for locations outside certified authorities.
  - Commands: `mihrab` (today / `tomorrow` / `YYYY-MM-DD`), `next`, `week`, `month`, `ramadan`, `qibla`, `init`, `places`, `authorities`, `watch`, `sync`, and `completions` (`bash`, `zsh`, `fish`).
  - Status-bar and scripting formats: `--waybar`, `--tmux`, `--polybar`, `--format` (including `{current}` active prayer window), `--json`, `--plain`, `--csv`, `--ics` (with `--alarm`, `--duration`, `--busy`), and `NO_COLOR` support.
  - Live countdown `watch` mode with `--on-prayer "<cmd>"` hooks, `--notify` desktop notifications, `--before <min>` lead-time triggers, and `--prayers <list>` filtering.
  - Opt-in `mihrab sync` to cache newer correction lists from `mihrab-methods` `main` into `$XDG_CACHE_HOME/mihrab/corrections/`.
  - Multi-arch Docker image (`Dockerfile` + GHCR publish workflow for `linux/amd64` and `linux/arm64`).
  - Personal homelab HTTP server (`mihrab serve` + `docker-compose.yml` + `docs/homelab.md`) serving a zero-JS HTML dashboard (`/`), JSON API (`/api/today`, `/api/day/:date`, `/api/next`, `/api/ha` with `is_ramadan`/`is_friday`/`in_last_third`/Hijri fields, `/api/week`, `/api/month`, `/api/ramadan`, `/api/qibla`), live subscribable `/calendar.ics`, `/feed.xml` RSS 2.0 feed, `/metrics` Prometheus endpoint, `/health`, reverse-proxy support (`X-Forwarded-Proto`/`--base-url`), optional prayer-time `--webhook` push (`--webhook-format json|ntfy`), optional Home Assistant MQTT Auto-Discovery (`--mqtt`), and opt-in `--auto-sync`.
  - Home Assistant OS Add-on (`repository.yaml` + `homeassistant-addon/`) with sidebar Ingress, Supervisor Mosquitto auto-discovery, MQTT birth-message recovery, and Adhan automation blueprint (`docs/ha-adhan-blueprint.yaml`).
  - Nextcloud integrations: direct CalDAV calendar sync (`mihrab caldav-sync` + optional weekly sync in `serve`), native HMAC-SHA256 Nextcloud Talk Bot alerts (`--talk-url`/`--talk-secret`), and compact iframe embed mode (`GET /?compact=1`).
  - Opt-in OpenSubsonic / Subsonic REST API (`--subsonic`) on `mihrab serve` exposing verified whole-surah Quran reciters (114 surahs each) with on-demand local caching, HTTP byte-range seeking, and CLI download management (`mihrab quran reciters|status|download|remove`).
  - Places are never guessed: a name that several cities share is answered with the list of them (`--city "London, GB"`, `--country GB`), the country is always shown, and an authority is refused where it publishes nothing near.
  - Coordinates use the time zone on the ground there. Where the sun does not rise or set, the calculation says so.
  - ʿIshāʾ after midnight stays the next prayer until it comes, in every output and alert.
  - Hijri dates in the prayer source's own calendar where it has one (`--hijri`, `hijriOffset`), naming the calendar and any month that is only predicted.
  - Standalone programs for Linux (glibc, and musl for Alpine), macOS and Windows.
  - `today --json` and `/api/today` give the last prayer (`previous`) and the coming day in order (`upcoming`), with sunrise, Islamic midnight and the last third of the night told from the prayers.
  - `mihrab serve` starts without a city too, and lets one be chosen on its page; before, a container with a mistyped city was restarted over and over. What sends something out by itself (webhook, Talk, MQTT, CalDAV) still needs one.
  - An install script for HexOS (`hexos/mihrab.json`).
  - `mihrab quran catalog` and `GET /api/quran`: every recitation the Mihrab app offers, all 59, with its reciter, reading and style, where its files are, and their lengths and sizes. Two of them are only to be had ayah by ayah, and one lacks a surah; both are said.
  - Subsonic: lengths, sizes and bit rates; a reciter with two readings is one artist with two albums; surahs by name, numbered as tracks. 56 recitations, those with a file for each of the 114 surahs.
  - `GET /api/places` on `mihrab serve`: the listed places by name.
  - Home Assistant keeps the same sensors when the place is changed.
