# AGENTS.md

Short guide for anyone working in `MihrabHQ/mihrab-cli`.

## What comes first

1. **Prayer times stay exact.** Every certified authority's minute comes straight
   from `mihrab-methods` (`timesFor` / `timesForRange`). Never alter a minute.
   Fallback calculations (`adhan`) are always labelled `fallback`.
2. **Offline by default, zero telemetry.** No IP geolocation on startup, no
   analytics, no background requests. The network is touched only by what the
   reader turns on: `sync` (`mihrab-methods`'s public feeds), `update` (this
   repository's releases), `--auto-sync` (both, weekly; it only tells of a new
   version),
   `quran download` and `--subsonic` (the recitations), and the addresses given
   to `--webhook`, `--mqtt`, `--talk-url` and `--caldav-url`.
3. **Truthful wording.** Say "matches the published timetable of …", never
   "official", "the only", or "the first". Mihrab is independent of every
   authority.

## Hard rules

- Commits are authored by the maintainer alone: no `Co-Authored-By`, session
  links, or "Generated with …" trailers.
- `unset NODE_ENV` before `npm ci` / `npm run`.
- Keep runtime startup fast: `src/cli.ts` imports a command's module where the
  command is run, never at its top (`test/startup.test.ts`), and load only the needed `mihrab-methods/<authority>`
  subpath for configured daily commands (`mihrab`, `mihrab next`, `mihrab watch`).
- **Never choose between places for the reader.** An ambiguous name is an error
  that lists the places with their countries; every output says the country.
- **A time zone comes from the place**, never from the computer.
- Every option is in `src/options.ts`: the parser and the shell completions
  both read it. The help text and the README say what it does.
- The version is in `package.json`, `src/version.ts`,
  `homeassistant-addon/config.yaml` and its `Dockerfile`, and `hexos/mihrab.json`; `test/release.test.ts` holds them equal.
- The names of the released programs, and `SHA256SUMS.txt` beside them, are what
  `mihrab update`, `install.sh`, `install.ps1` and the Nextcloud app ask for.
  Installed ones cannot be told of a change: never rename one.
- A release, only when asked: `node scripts/release.mjs <version>`
  (`--dry-run` first). It writes the version everywhere, and the workflow
  publishes. One that stopped halfway is run again from Actions, Release, with
  its tag. Afterwards, on a Mac with Apple silicon, `mihrab update` and
  `mihrab --version`: no job runs that program.
- `hexos/mihrab.json` is the install script of the HexOS catalogue
  (eshtek/hexos-app-catalog, which has its rules and `bun _lib/validate.ts`).
- `src/data/hijri.ts` is generated: `npm run build`, then
  `node scripts/update-hijri.mjs <hijri.json> <monthStarts.json>`.
- `src/data/recitations.ts` is generated too:
  `node scripts/update-recitations.mjs <the Mihrab repository>`. It reads the
  source's files, and says when one has been replaced since the app measured it.
- An authority new to `mihrab-methods` is added to `LOADERS` in
  `src/engine/loader.ts` by name (the standalone programs carry only what is
  imported by name) and to the count in the README.
- A request has an end: `answerTo` and `chunksOf` (`src/net.ts`) for a file,
  `AbortSignal.timeout` for a short answer. A file is kept only when it is whole.
- Test a delivery (webhook, MQTT, CalDAV, Talk) against something that listens,
  not only a stand-in for `fetch`: the stand-in took a header no server was
  ever sent.
- Run `npm run preflight` before considering work done. `MIHRAB_PARITY=full`
  holds every listed place on every test date (about two minutes; CI runs it).
- Publishing (a tag, npm, GHCR) only when the maintainer asks. A trial run that
  publishes nothing: Actions → Release → Run workflow.
