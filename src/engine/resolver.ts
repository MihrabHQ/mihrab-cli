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
      distanceKm?: number;
    }
  | {
      kind: 'fallback';
      method: FallbackMethodId;
      lat: number;
      lon: number;
      tz?: string;
      placeName: string;
    };

function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface PlaceMatch {
  place: Place;
  score: number;
}

export function searchPlacesInList(places: readonly Place[], query: string): PlaceMatch[] {
  const q = normalizeText(query);
  if (!q) return places.map(place => ({ place, score: 1 }));
  const matches: PlaceMatch[] = [];
  for (const place of places) {
    const name = normalizeText(place.name);
    const id = normalizeText(place.id);
    const key = normalizeText(place.key);
    let score = 0;
    if (name === q || id === q || key === q) score = 100;
    else if (name.startsWith(q)) score = 75;
    else if (name.includes(q)) score = 50;
    else if (id.includes(q)) score = 30;
    if (score > 0) {
      // Slightly prefer dedicated national authorities over global Diyanet on exact ties.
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

export async function resolveLocation(
  cfg: MihrabConfig,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedLocation> {
  // 1. Explicit fallback method (--method)
  if (cfg.method) {
    if (!isValidFallbackMethod(cfg.method)) {
      throw new Error(`Unknown fallback method "${cfg.method}".`);
    }
    if (cfg.lat === undefined || cfg.lon === undefined) {
      throw new Error(
        `Fallback method "${cfg.method}" requires coordinates (--lat and --lon, or set them in config).`,
      );
    }
    return {
      kind: 'fallback',
      method: cfg.method,
      lat: cfg.lat,
      lon: cfg.lon,
      tz: cfg.tz,
      placeName: cfg.city || `${cfg.lat.toFixed(4)}, ${cfg.lon.toFixed(4)}`,
    };
  }

  if (cfg.authority && !isValidAuthority(cfg.authority)) {
    throw new Error(
      `Unknown authority "${cfg.authority}". Run "mihrab authorities" to see all available authorities.`,
    );
  }

  // 2. Direct placeId (fastest path: lazy-loads only the single authority)
  if (cfg.placeId) {
    const colon = cfg.placeId.indexOf(':');
    const authPart = colon > 0 ? cfg.placeId.slice(0, colon) : cfg.authority;
    if (authPart && isValidAuthority(authPart)) {
      await loadAuthority(authPart, env);
      const place = placeById(cfg.placeId);
      if (place) {
        return { kind: 'authority', authority: place.authority, place };
      }
    }
    await loadAllAuthorities(env);
    const place = placeById(cfg.placeId);
    if (!place) {
      throw new Error(`Place "${cfg.placeId}" was not found. Run "mihrab places" to search.`);
    }
    return { kind: 'authority', authority: place.authority, place };
  }

  // 3. Coordinates (--lat and --lon)
  if (cfg.lat !== undefined && cfg.lon !== undefined) {
    let authority: Authority | null = cfg.authority ?? null;
    if (!authority) {
      const locate = await import('mihrab-methods/locate');
      authority = locate.defaultAuthorityFor(cfg.lat, cfg.lon);
    }
    if (authority) {
      await loadAuthority(authority, env);
      const nearest = nearestPlace(authority, cfg.lat, cfg.lon);
      if (nearest) {
        return {
          kind: 'authority',
          authority,
          place: nearest.place,
          distanceKm: nearest.distanceKm,
        };
      }
    }
    // Outside all national authority outlines: explicit fallback (mwl) clearly labelled 'fallback'.
    return {
      kind: 'fallback',
      method: 'mwl',
      lat: cfg.lat,
      lon: cfg.lon,
      tz: cfg.tz,
      placeName: cfg.city || `${cfg.lat.toFixed(4)}, ${cfg.lon.toFixed(4)}`,
    };
  }

  // 4. City name (--city)
  if (cfg.city) {
    const matches = await searchAllPlaces(cfg.city, cfg.authority, env);
    if (matches.length === 0) {
      const scope = cfg.authority ? ` in authority "${cfg.authority}"` : '';
      throw new Error(
        `No place matching "${cfg.city}"${scope}. Try "mihrab places ${cfg.city}" or pass --lat and --lon.`,
      );
    }
    const best = matches[0]!.place;
    return { kind: 'authority', authority: best.authority, place: best };
  }

  throw new Error(
    'No location configured. Run "mihrab init" to set up your city, or pass --city <name> or --lat <deg> --lon <deg>.',
  );
}
