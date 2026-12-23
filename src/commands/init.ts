import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { writeConfig, type ClockFormat, type MihrabConfig } from '../config.js';
import { hijriChoiceFor } from '../engine/hijri.js';
import { describePlace, resolveLocation, searchAllPlaces } from '../engine/resolver.js';
import type { Style } from '../format/ansi.js';

export interface InitOptions {
  configPath: string;
  flags: Partial<MihrabConfig>;
  style: Style;
}

/** What to keep of a place asked for: the listed place itself, or the point, its zone and the calculation. */
async function configFor(flags: Partial<MihrabConfig>): Promise<MihrabConfig> {
  const loc = await resolveLocation(flags);
  const shared = { asr: flags.asr, hijri: flags.hijri, clock: flags.clock ?? '24h' };
  return loc.kind === 'authority'
    ? { authority: loc.authority, placeId: loc.place.id, city: loc.place.name, ...shared }
    : {
        method: loc.method,
        lat: loc.lat,
        lon: loc.lon,
        tz: loc.tz,
        country: loc.country ?? undefined,
        city: loc.placeName,
        ...shared,
      };
}

export async function runInit(opts: InitOptions): Promise<string> {
  const { flags, configPath, style } = opts;

  // Non-interactive path when location flags are already supplied.
  if (flags.placeId || flags.city || (flags.lat !== undefined && flags.lon !== undefined)) {
    const nextCfg = await configFor(flags);
    const loc = await resolveLocation(nextCfg);
    hijriChoiceFor(loc, nextCfg);
    writeConfig(configPath, nextCfg);
    const label = loc.kind === 'authority' ? `${describePlace(loc.place)} (${loc.authority})` : `${loc.placeName} (${loc.method} fallback)`;
    return `${style.green('Saved')} ${label} to ${configPath}`;
  }

  if (!stdin.isTTY) {
    throw new Error(
      'Interactive init requires a terminal. Pass --city <name> or --lat <deg> --lon <deg> for non-interactive setup.',
    );
  }

  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    stdout.write(`${style.bold('Mihrab CLI Setup')} (100% offline)\n\n`);
    const query = (await rl.question('City name or coordinates (e.g. "Stockholm" or "59.33, 18.07"): ')).trim();
    if (!query) {
      throw new Error('Setup cancelled: no location entered.');
    }

    let nextCfg: MihrabConfig;
    const coordMatch = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(query);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lon = Number(coordMatch[2]);
      nextCfg = await configFor({ ...flags, lat, lon });
      const loc = await resolveLocation(nextCfg);
      stdout.write(
        loc.kind === 'authority'
          ? `Matched ${style.bold(describePlace(loc.place))} via ${style.bold(loc.authority)}.\n`
          : `No national authority outline at (${lat}, ${lon}); using the ${style.bold(loc.method)} calculation, on ${style.bold(loc.tz)} time.\n`,
      );
    } else {
      // One place, as `--city` would find it ("London, GB" too); several are listed to choose from.
      const found = await resolveLocation({ ...flags, city: query }).then(
        loc => (loc.kind === 'authority' ? [{ place: loc.place }] : []),
        () => [],
      );
      const matches = found.length > 0 ? found : await searchAllPlaces(query, flags.authority);
      if (matches.length === 0) {
        throw new Error(`No listed place matching "${query}". Run it again with coordinates: "lat, lon".`);
      }
      const top = matches.slice(0, 12);
      if (top.length === 1) {
        const p = top[0]!.place;
        nextCfg = await configFor({ ...flags, city: undefined, placeId: p.id, authority: undefined });
        stdout.write(`Selected ${style.bold(describePlace(p))} (${p.authority}).\n`);
      } else {
        stdout.write('\nMatching places:\n');
        top.forEach((m, i) => {
          stdout.write(`  ${i + 1}) ${describePlace(m.place)} — ${m.place.authority} (${m.place.id})\n`);
        });
        // No default: the first of these is not the likely one, and Enter must not choose London, Ohio.
        let idx = NaN;
        while (!top[idx]) idx = Number((await rl.question(`Choose [1-${top.length}]: `)).trim() || NaN) - 1;
        const p = top[idx]!.place;
        nextCfg = await configFor({ ...flags, city: undefined, placeId: p.id, authority: undefined });
      }
    }

    const clockRaw = (await rl.question('Time format [24h/12h] (default 24h): ')).trim().toLowerCase();
    const clock: ClockFormat = clockRaw === '12h' || clockRaw === '12' ? '12h' : '24h';
    nextCfg.clock = clock;

    if (flags.asr) nextCfg.asr = flags.asr;

    writeConfig(configPath, nextCfg);
    return `\n${style.green('Saved')} configuration to ${configPath}`;
  } finally {
    rl.close();
  }
}
