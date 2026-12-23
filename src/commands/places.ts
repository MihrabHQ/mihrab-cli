import { AUTHORITIES, certifiedSpan, methodInfo, type Authority } from 'mihrab-methods/core';
import { isValidAuthority, loadAllAuthorities } from '../engine/loader.js';
import { countryCode, countryName, searchAllPlaces } from '../engine/resolver.js';
import type { Style } from '../format/ansi.js';

export async function runPlaces(opts: {
  query?: string;
  authority?: string;
  limit?: number;
  country?: string;
  json: boolean;
  style: Style;
}): Promise<string> {
  let auth: Authority | undefined;
  if (opts.authority) {
    if (!isValidAuthority(opts.authority)) {
      throw new Error(`Unknown authority "${opts.authority}".`);
    }
    auth = opts.authority;
  }

  const country = opts.country ? countryCode(opts.country) : null;
  if (opts.country && !country) throw new Error(`Unknown country "${opts.country}". Use a two-letter code such as GB.`);
  const matches = (await searchAllPlaces(opts.query ?? '', auth)).filter(m => !country || m.place.country === country);
  const limit = opts.limit ?? 30;
  const shown = matches.slice(0, limit);

  if (opts.json) {
    return JSON.stringify(
      {
        total: matches.length,
        places: shown.map(m => ({
          id: m.place.id,
          name: m.place.name,
          authority: m.place.authority,
          country: m.place.country,
          lat: m.place.lat,
          lon: m.place.lon,
          tz: m.place.tz,
        })),
      },
      null,
      2,
    );
  }

  if (shown.length === 0) {
    return `No places found${opts.query ? ` matching "${opts.query}"` : ''}.`;
  }

  const lines = shown.map(m => {
    const p = m.place;
    return `${opts.style.bold(p.id.padEnd(28))} ${p.name.padEnd(24)} ${opts.style.dim(`${countryName(p.country)} · ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`)}`;
  });
  if (matches.length > limit) {
    lines.push(opts.style.dim(`… and ${matches.length - limit} more. Narrow your query or filter with --authority.`));
  }
  return lines.join('\n');
}

export async function runAuthorities(opts: {
  json: boolean;
  style: Style;
}): Promise<string> {
  await loadAllAuthorities();
  const rows = AUTHORITIES.map(id => {
    const info = methodInfo(id);
    const span = certifiedSpan(id);
    return {
      id,
      name: info.name,
      places: info.places,
      revision: info.revision,
      certified: info.certified,
      certifiedFrom: span?.from ?? null,
      certifiedUntil: span?.to ?? null,
    };
  });

  if (opts.json) {
    return JSON.stringify(rows, null, 2);
  }

  const header = `${'Authority'.padEnd(16)} ${'Places'.padStart(6)}  ${'Certified Span'.padEnd(24)} Name`;
  const lines = [
    opts.style.bold(header),
    opts.style.dim('─'.repeat(header.length + 28)),
  ];
  for (const r of rows) {
    const spanStr = r.certifiedFrom
      ? r.certifiedUntil
        ? `${r.certifiedFrom}..${r.certifiedUntil}`
        : `${r.certifiedFrom}.. (annual)`
      : 'uncertified';
    lines.push(
      `${opts.style.bold(r.id.padEnd(16))} ${String(r.places).padStart(6)}  ${spanStr.padEnd(24)} ${r.name}`,
    );
  }
  return lines.join('\n');
}
