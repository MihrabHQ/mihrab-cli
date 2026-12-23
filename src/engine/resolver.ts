import {
  AUTHORITIES,
  nearestPlace,
  placeById,
  placesOf,
  type Authority,
  type Place,
} from 'mihrab-methods/core';
import type { FallbackMethodId, MihrabConfig } from '../config.js';
import { isValidFallbackMethod } from './fallback.js';
import { isValidAuthority, loadAllAuthorities, loadAuthority } from './loader.js';

export type ResolvedLocation =
  | {
      kind: 'authority';
      authority: Authority;
      place: Place;
      /** From the point asked for to the listed place whose times these are. */
      distanceKm?: number;
    }
  | {
      kind: 'fallback';
      method: FallbackMethodId;
      lat: number;
      lon: number;
      tz: string;
      country: string | null;
      placeName: string;
    };

/** Listed places of one name this close are one city, whichever authorities list it. */
const SAME_CITY_KM = 60;
/** How far a point may be from an authority's nearest listed place when the point is not in its country. */
const REACH_KM = 100;
/** How near an authority must list a place for it to stand for a city found by another's name for it. */
const NATIONAL_KM = 30;

function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .trim();
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface PlaceMatch {
  place: Place;
  score: number;
}

/** The score of a name that is the one asked for, and not only like it. */
const EXACT = 100;

export function searchPlacesInList(places: readonly Place[], query: string): PlaceMatch[] {
  const q = normalizeText(query);
  if (!q) return places.map(place => ({ place, score: 1 }));
  const matches: PlaceMatch[] = [];
  for (const place of places) {
    const name = normalizeText(place.name);
    const id = normalizeText(place.id);
    const key = normalizeText(place.key);
    let score = 0;
    if (name === q || id === q || key === q) score = EXACT;
    else if (name.startsWith(q)) score = 75;
    else if (name.includes(q)) score = 50;
    else if (id.includes(q)) score = 30;
    if (score > 0) {
      // A national authority's own entry before Diyanet's, which lists the world.
      if (place.authority !== 'diyanet') score += 5;
      matches.push({ place, score });
    }
  }
  matches.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return matches;
}

export async function searchAllPlaces(
  query: string,
  authority?: Authority,
  env: NodeJS.ProcessEnv = process.env,
): Promise<PlaceMatch[]> {
  if (authority) {
    await loadAuthority(authority, env);
    return searchPlacesInList(placesOf(authority), query);
  }
  await loadAllAuthorities(env);
  const all: Place[] = [];
  for (const a of AUTHORITIES) {
    all.push(...placesOf(a));
  }
  return searchPlacesInList(all, query);
}

const COUNTRY_ALIASES: Record<string, string> = { UK: 'GB', USA: 'US', UAE: 'AE', KSA: 'SA' };

/** A country as people write it: a two-letter code, a few common others, or its English name. */
export function countryCode(raw: string): string | null {
  const s = raw.trim();
  const upper = s.toUpperCase();
  if (COUNTRY_ALIASES[upper]) return COUNTRY_ALIASES[upper]!;
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  const wanted = normalizeText(s);
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const name = names.of(code);
      if (name && name !== code && normalizeText(name) === wanted) return code;
    }
  }
  return null;
}

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A city's listed places: the same name, near each other, whichever authorities list it. */
interface City {
  places: Place[];
}

function groupCities(matches: readonly PlaceMatch[]): City[] {
  const cities: City[] = [];
  for (const { place } of matches) {
    const home = cities.find(c =>
      c.places.some(p => distanceKm(p.lat, p.lon, place.lat, place.lon) <= SAME_CITY_KM),
    );
    if (home) home.places.push(place);
    else cities.push({ places: [place] });
  }
  return cities;
}

/**
 * The place whose times a city's people pray by, of those listed for it: the
 * country's own authority's where there is one, even under a name of its own
 * (Egypt lists القاهرة, and "Cairo" is Diyanet's name for it).
 */
async function placeOfCity(city: City, authority: Authority | undefined): Promise<Place> {
  const first = city.places[0]!;
  if (authority) return first;
  const { defaultAuthorityFor } = await import('mihrab-methods/locate');
  const national = defaultAuthorityFor(first.lat, first.lon);
  if (!national) return first;
  const listed = city.places.find(p => p.authority === national);
  if (listed) return listed;
  const near = nearestPlace(national, first.lat, first.lon);
  return near && near.distanceKm <= NATIONAL_KM ? near.place : first;
}

/** The cities a name may mean, one listed place for each, for someone to choose from. */
export async function citiesNamed(name: string, env: NodeJS.ProcessEnv = process.env): Promise<Place[]> {
  const comma = name.lastIndexOf(',');
  const country = comma > 0 ? countryCode(name.slice(comma + 1)) : null;
  const matches = (await searchAllPlaces(country ? name.slice(0, comma) : name, undefined, env)).filter(
    m => !country || m.place.country === country,
  );
  return Promise.all(groupCities(matches.slice(0, 200)).slice(0, 24).map(c => placeOfCity(c, undefined)));
}

export function describePlace(place: Place): string {
  return `${place.name}, ${countryName(place.country)}`;
}

function ambiguous(name: string, cities: readonly City[]): Error {
  const shown = cities.slice(0, 12).map(c => {
    const p = c.places[0]!;
    return `  ${p.id.padEnd(22)} ${describePlace(p)} (${p.lat.toFixed(2)}, ${p.lon.toFixed(2)})`;
  });
  const p = cities[0]!.places[0]!;
  return new Error(
    `"${name}" is more than one place:\n${shown.join('\n')}` +
      (cities.length > shown.length ? `\n  … and ${cities.length - shown.length} more ("mihrab places ${name}")` : '') +
      `\nSay which: --city "${name}, ${p.country}" or --place-id ${p.id}`,
  );
}

async function resolveCity(cfg: MihrabConfig, env: NodeJS.ProcessEnv): Promise<Place> {
  let name = cfg.city!.trim();
  let country = cfg.country ? countryCode(cfg.country) : null;
  if (cfg.country && !country) throw new Error(`Unknown country "${cfg.country}". Use a two-letter code such as GB.`);

  let matches = await searchAllPlaces(name, cfg.authority, env);
  // "London, GB": the part after the last comma is the country, unless a place is named so.
  const comma = name.lastIndexOf(',');
  if (comma > 0 && !country && !matches.some(m => m.score >= EXACT)) {
    const said = countryCode(name.slice(comma + 1));
    if (said) {
      country = said;
      name = name.slice(0, comma).trim();
      matches = await searchAllPlaces(name, cfg.authority, env);
    }
  }
  if (country) matches = matches.filter(m => m.place.country === country);
  const exact = matches.filter(m => m.score >= EXACT);
  const cities = groupCities(exact.length > 0 ? exact : matches);
  if (cities.length === 0) {
    const scope =
      (country ? ` in ${countryName(country)}` : '') + (cfg.authority ? ` in authority "${cfg.authority}"` : '');
    throw new Error(
      `No place matching "${name}"${scope}. Try "mihrab places ${name}" or pass --lat and --lon.`,
    );
  }
  if (cities.length > 1) throw ambiguous(name, cities);
  return placeOfCity(cities[0]!, cfg.authority);
}

/** The listed place an authority gives a point, or an error when the point is not that authority's to answer. */
async function nearestOf(
  authority: Authority,
  lat: number,
  lon: number,
  env: NodeJS.ProcessEnv,
): Promise<{ place: Place; distanceKm: number }> {
  await loadAllAuthorities(env);
  const near = nearestPlace(authority, lat, lon);
  if (!near) throw new Error(`Authority "${authority}" lists no places.`);
  if (near.distanceKm > REACH_KM) {
    const { defaultAuthorityFor } = await import('mihrab-methods/locate');
    if (defaultAuthorityFor(lat, lon) !== authority) {
      throw new Error(
        `Authority "${authority}" publishes nothing near ${lat.toFixed(4)}, ${lon.toFixed(4)}: its nearest place, ` +
          `${describePlace(near.place)}, is ${Math.round(near.distanceKm).toLocaleString('en-US')} km away. ` +
          'Leave --authority out, or use --method.',
      );
    }
  }
  return near;
}

/** The time zone on the ground at a point. Never the computer's: it may be anywhere. */
export async function timeZoneAt(lat: number, lon: number): Promise<string> {
  const mod = (await import('@photostructure/tz-lookup')) as unknown as {
    default: (lat: number, lon: number) => string;
  };
  return mod.default(lat, lon);
}

function checkZone(tz: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    throw new Error(`Unknown time zone "${tz}". Expected an IANA name such as Europe/Stockholm.`);
  }
}

async function fallbackAt(
  cfg: MihrabConfig,
  method: FallbackMethodId,
  at: { lat: number; lon: number; tz?: string; name?: string; country?: string },
): Promise<ResolvedLocation> {
  const { countryAt } = await import('mihrab-methods/locate');
  return {
    kind: 'fallback',
    method,
    lat: at.lat,
    lon: at.lon,
    tz: cfg.tz ? checkZone(cfg.tz) : (at.tz ?? (await timeZoneAt(at.lat, at.lon))),
    country: at.country ?? countryAt(at.lat, at.lon),
    placeName: at.name || `${at.lat.toFixed(4)}, ${at.lon.toFixed(4)}`,
  };
}

async function placeByIdOrThrow(id: string, env: NodeJS.ProcessEnv): Promise<Place> {
  const authority = id.slice(0, Math.max(0, id.indexOf(':')));
  if (isValidAuthority(authority)) await loadAuthority(authority, env);
  const place = isValidAuthority(authority) ? placeById(id) : undefined;
  if (!place) throw new Error(`Place "${id}" was not found. Run "mihrab places" to search.`);
  return place;
}

export async function resolveLocation(
  cfg: MihrabConfig,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedLocation> {
  if (cfg.authority && !isValidAuthority(cfg.authority)) {
    throw new Error(
      `Unknown authority "${cfg.authority}". Run "mihrab authorities" to see all available authorities.`,
    );
  }
  if ((cfg.lat === undefined) !== (cfg.lon === undefined)) {
    throw new Error('Coordinates need both --lat and --lon.');
  }
  const point = cfg.lat !== undefined && cfg.lon !== undefined ? { lat: cfg.lat, lon: cfg.lon } : null;

  // 1. A calculation asked for by name (--method), at the place or point configured.
  if (cfg.method) {
    if (!isValidFallbackMethod(cfg.method)) {
      throw new Error(`Unknown fallback method "${cfg.method}".`);
    }
    if (point) return fallbackAt(cfg, cfg.method, { ...point, name: cfg.city, country: cfg.country });
    if (!cfg.placeId && !cfg.city) {
      throw new Error(`Method "${cfg.method}" needs a place: --city, or --lat and --lon.`);
    }
    const place = cfg.placeId ? await placeByIdOrThrow(cfg.placeId, env) : await resolveCity(cfg, env);
    return fallbackAt(cfg, cfg.method, {
      lat: place.lat,
      lon: place.lon,
      tz: place.tz,
      name: place.name,
      country: place.country,
    });
  }

  // 2. A listed place (the fast path: only its own authority is loaded).
  if (cfg.placeId) {
    const place = await placeByIdOrThrow(cfg.placeId, env);
    if (cfg.authority && cfg.authority !== place.authority) {
      const near = await nearestOf(cfg.authority, place.lat, place.lon, env);
      return { kind: 'authority', authority: cfg.authority, ...near };
    }
    return { kind: 'authority', authority: place.authority, place };
  }

  // 3. Coordinates.
  if (point) {
    if (cfg.authority) {
      return { kind: 'authority', authority: cfg.authority, ...(await nearestOf(cfg.authority, point.lat, point.lon, env)) };
    }
    // Every authority is loaded first: some are drawn by the places they list, and are not found otherwise.
    await loadAllAuthorities(env);
    const { defaultAuthorityFor } = await import('mihrab-methods/locate');
    const authority = defaultAuthorityFor(point.lat, point.lon);
    const near = authority ? nearestPlace(authority, point.lat, point.lon) : null;
    if (authority && near) return { kind: 'authority', authority, ...near };
    // No authority publishes for the point: a calculation, always labelled as one.
    return fallbackAt(cfg, 'mwl', { ...point, name: cfg.city, country: cfg.country });
  }

  // 4. A city by name.
  if (cfg.city) {
    const place = await resolveCity(cfg, env);
    return { kind: 'authority', authority: place.authority, place };
  }

  throw new Error(
    'No location configured. Run "mihrab init" to set up your city, or pass --city <name> or --lat <deg> --lon <deg>.',
  );
}

/** The country a location is in, where it is known. */
export function countryOf(loc: ResolvedLocation): string | null {
  return loc.kind === 'authority' ? loc.place.country : loc.country;
}
