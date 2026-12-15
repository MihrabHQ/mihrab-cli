import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { writeConfig, type ClockFormat, type MihrabConfig } from '../config.js';
import { resolveLocation, searchAllPlaces } from '../engine/resolver.js';
import type { Style } from '../format/ansi.js';

export interface InitOptions {
  configPath: string;
  flags: Partial<MihrabConfig>;
  style: Style;
}

export async function runInit(opts: InitOptions): Promise<string> {
  const { flags, configPath, style } = opts;

  // Non-interactive path when location flags are already supplied.
  if (flags.placeId || flags.city || (flags.lat !== undefined && flags.lon !== undefined)) {
    const loc = await resolveLocation(flags);
    const nextCfg: MihrabConfig =
      loc.kind === 'authority'
        ? {
            authority: loc.authority,
            placeId: loc.place.id,
            city: loc.place.name,
            asr: flags.asr,
            clock: flags.clock ?? '24h',
          }
        : {
            method: loc.method,
            lat: loc.lat,
            lon: loc.lon,
            tz: loc.tz,
            city: loc.placeName,
            asr: flags.asr,
            clock: flags.clock ?? '24h',
          };
    writeConfig(configPath, nextCfg);
    const label = loc.kind === 'authority' ? `${loc.place.name} (${loc.authority})` : `${loc.placeName} (${loc.method} fallback)`;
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
      const loc = await resolveLocation({ lat, lon, authority: flags.authority, method: flags.method });
      nextCfg =
        loc.kind === 'authority'
          ? { authority: loc.authority, placeId: loc.place.id, city: loc.place.name }
          : { method: loc.method, lat: loc.lat, lon: loc.lon, city: loc.placeName };
      stdout.write(
        loc.kind === 'authority'
          ? `Matched ${style.bold(loc.place.name)} via ${style.bold(loc.authority)}.\n`
          : `No national authority outline at (${lat}, ${lon}); using ${style.bold(loc.method)} fallback.\n`,
      );
    } else {
      const matches = await searchAllPlaces(query, flags.authority);
      if (matches.length === 0) {
        throw new Error(`No bundled place matching "${query}". Re-run with coordinates "lat, lon".`);
      }
      const top = matches.slice(0, 8);
      if (top.length === 1) {
        const p = top[0]!.place;
        nextCfg = { authority: p.authority, placeId: p.id, city: p.name };
        stdout.write(`Selected ${style.bold(p.name)} (${p.authority}, ${p.country}).\n`);
      } else {
        stdout.write('\nMatching places:\n');
        top.forEach((m, i) => {
          stdout.write(`  ${i + 1}) ${m.place.name} — ${m.place.authority} (${m.place.country}, ${m.place.id})\n`);
        });
        const pickRaw = (await rl.question(`Choose [1-${top.length}] (default 1): `)).trim();
        const idx = pickRaw === '' ? 0 : Number(pickRaw) - 1;
        if (!Number.isInteger(idx) || idx < 0 || idx >= top.length) {
          throw new Error('Invalid selection.');
        }
        const p = top[idx]!.place;
        nextCfg = { authority: p.authority, placeId: p.id, city: p.name };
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
