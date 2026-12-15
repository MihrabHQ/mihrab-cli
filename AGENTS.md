# AGENTS.md

Short guide for anyone working in `MihrabHQ/mihrab-cli`.

## What comes first

1. **Prayer times stay exact.** Every certified authority's minute comes straight
   from `mihrab-methods` (`timesFor` / `timesForRange`). Never alter a minute.
   Fallback calculations (`adhan`) are always labelled `fallback`.
2. **Offline by default, zero telemetry.** No IP geolocation on startup, no
   analytics, no background requests. Only `mihrab sync` touches the network,
   reading `mihrab-methods`'s public correction feed.
3. **Truthful wording.** Say "matches the published timetable of …", never
   "official", "the only", or "the first". Mihrab is independent of every
   authority.

## Hard rules

- Commits are authored by the maintainer alone: no `Co-Authored-By`, session
  links, or "Generated with …" trailers.
- `unset NODE_ENV` before `npm ci` / `npm run`.
- Keep runtime startup fast: load only the needed `mihrab-methods/<authority>`
  subpath for configured daily commands (`mihrab`, `mihrab next`, `mihrab watch`).
- Run `npm run preflight` before considering work done.
