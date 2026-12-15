import type { MihrabConfig } from '../config.js';
import { computeQibla } from '../engine/qibla.js';
import { resolveLocation } from '../engine/resolver.js';
import type { Style } from '../format/ansi.js';

export interface QiblaOptions {
  json: boolean;
  plain: boolean;
  style: Style;
}

export async function runQibla(cfg: MihrabConfig, opts: QiblaOptions): Promise<string> {
  const loc = await resolveLocation(cfg);
  const lat = loc.kind === 'authority' ? loc.place.lat : loc.lat;
  const lon = loc.kind === 'authority' ? loc.place.lon : loc.lon;
  const placeName = loc.kind === 'authority' ? loc.place.name : loc.placeName;
  const q = computeQibla(lat, lon);

  if (opts.json) {
    return JSON.stringify(
      {
        place: placeName,
        lat,
        lon,
        bearing: q.bearing,
        compass: q.compass,
        arrow: q.arrow,
        distanceKm: q.distanceKm,
      },
      null,
      2,
    );
  }

  if (opts.plain) {
    return `${q.bearing}\t${q.compass}\t${q.distanceKm}`;
  }

  const { style } = opts;
  return [
    `${style.bold('Qibla')} from ${style.bold(placeName)}`,
    `  Direction: ${style.green(style.bold(`${q.bearing.toFixed(1)}° ${q.compass} ${q.arrow}`))} (from true north)`,
    `  Distance:  ${q.distanceKm.toLocaleString('en-US')} km to the Kaaba`,
  ].join('\n');
}
