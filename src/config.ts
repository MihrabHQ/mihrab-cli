import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AsrChoice, Authority } from 'mihrab-methods/core';

export type FallbackMethodId =
  | 'mwl'
  | 'isna'
  | 'egyptian'
  | 'karachi'
  | 'ummalqura'
  | 'dubai'
  | 'kuwait'
  | 'qatar'
  | 'singapore'
  | 'tehran'
  | 'turkey'
  | 'moonsighting';

export const FALLBACK_METHODS: readonly FallbackMethodId[] = [
  'mwl',
  'isna',
  'egyptian',
  'karachi',
  'ummalqura',
  'dubai',
  'kuwait',
  'qatar',
  'singapore',
  'tehran',
  'turkey',
  'moonsighting',
];

export type ClockFormat = '24h' | '12h';

export interface MihrabConfig {
  authority?: Authority;
  placeId?: string;
  city?: string;
  /** ISO 3166-1 alpha-2: which country's city of that name. */
  country?: string;
  lat?: number;
  lon?: number;
  tz?: string;
  method?: FallbackMethodId;
  asr?: AsrChoice;
  clock?: ClockFormat;
  /** 'auto' (the prayer source's own calendar), 'ummalqura', or a calendar's id. */
  hijri?: string;
  /** Days to move the Hijri date by, for a local announcement (-2..2). */
  hijriOffset?: number;
}

/** The home folder; for a user without one, as a service can be, a folder that is not there, so nothing is read from it. */
function home(): string {
  try {
    return os.homedir();
  } catch {
    return '/nonexistent';
  }
}

export function getConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.XDG_CONFIG_HOME) {
    return path.join(env.XDG_CONFIG_HOME, 'mihrab');
  }
  if (process.platform === 'win32' && env.APPDATA) {
    return path.join(env.APPDATA, 'mihrab');
  }
  return path.join(home(), '.config', 'mihrab');
}

export function getCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.XDG_CACHE_HOME) {
    return path.join(env.XDG_CACHE_HOME, 'mihrab');
  }
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    return path.join(env.LOCALAPPDATA, 'mihrab', 'cache');
  }
  return path.join(home(), '.cache', 'mihrab');
}

export function getConfigPath(override?: string, env: NodeJS.ProcessEnv = process.env): string {
  if (override) return path.resolve(override);
  if (env.MIHRAB_CONFIG) return path.resolve(env.MIHRAB_CONFIG);
  return path.join(getConfigDir(env), 'config.json');
}

export function getCorrectionsCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getCacheDir(env), 'corrections');
}

export function readConfig(configPath: string): MihrabConfig {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as MihrabConfig;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return {};
    }
    throw new Error(`Could not read config at ${configPath}: ${(err as Error).message}`);
  }
}

export function writeConfig(configPath: string, config: MihrabConfig): void {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${configPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, configPath);
}

/** A latitude (limit 90) or longitude (limit 180) as written; `name` is what to call it when it is not one. */
export function coordinate(raw: string, limit: number, name: string): number {
  const n = raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(n) || Math.abs(n) > limit) {
    throw new Error(`Invalid ${name} "${raw}". Expected decimal degrees between -${limit} and ${limit}.`);
  }
  return n;
}

export function parseEnvConfig(env: NodeJS.ProcessEnv = process.env): Partial<MihrabConfig> {
  const out: Partial<MihrabConfig> = {};
  if (env.MIHRAB_AUTHORITY) out.authority = env.MIHRAB_AUTHORITY.toLowerCase() as Authority;
  if (env.MIHRAB_PLACE_ID) out.placeId = env.MIHRAB_PLACE_ID;
  if (env.MIHRAB_CITY) out.city = env.MIHRAB_CITY;
  if (env.MIHRAB_COUNTRY) out.country = env.MIHRAB_COUNTRY;
  if (env.MIHRAB_LAT !== undefined && env.MIHRAB_LAT !== '') {
    out.lat = coordinate(env.MIHRAB_LAT, 90, 'MIHRAB_LAT');
  }
  if (env.MIHRAB_LON !== undefined && env.MIHRAB_LON !== '') {
    out.lon = coordinate(env.MIHRAB_LON, 180, 'MIHRAB_LON');
  }
  if (env.MIHRAB_TZ) out.tz = env.MIHRAB_TZ;
  if (env.MIHRAB_METHOD) out.method = env.MIHRAB_METHOD.toLowerCase() as FallbackMethodId;
  if (env.MIHRAB_ASR) out.asr = parseAsr(env.MIHRAB_ASR);
  if (env.MIHRAB_HIJRI) out.hijri = env.MIHRAB_HIJRI.toLowerCase();
  if (env.MIHRAB_CLOCK === '12h' || env.MIHRAB_CLOCK === '24h') {
    out.clock = env.MIHRAB_CLOCK;
  }
  return out;
}

/** An Asr choice as written, or an error: a typo must not quietly give the other Asr. */
export function parseAsr(raw: string): AsrChoice {
  const v = raw.toLowerCase();
  if (v === 'shafi' || v === 'shafii') return 'shafii';
  if (v === 'hanafi') return 'hanafi';
  if (v === 'printed') return 'printed';
  throw new Error(`Invalid Asr choice "${raw}". Expected printed, shafii, or hanafi.`);
}

const PLACE_KEYS = ['placeId', 'city', 'country', 'lat', 'lon', 'tz'] as const;

/**
 * One layer of settings over another (file, then environment, then flags).
 *
 * A PLACE IS REPLACED WHOLE. `--city Oslo` over a file that says Stockholm,
 * from Sweden's authority, is a question about Oslo: what the file said of
 * the old place — its authority, its method, its coordinates and time zone —
 * goes with it, or the city is looked for in Sweden and not found. A layer
 * that names only an authority or only a method keeps the place, and the
 * other of the two goes: they are two answers to one question.
 */
export function overlayConfig(under: MihrabConfig, over: Partial<MihrabConfig>): MihrabConfig {
  const merged: MihrabConfig = { ...under };
  const movesPlace =
    over.placeId !== undefined || over.city !== undefined || over.lat !== undefined || over.lon !== undefined;
  if (movesPlace) {
    for (const k of PLACE_KEYS) delete merged[k];
    delete merged.authority;
    delete merged.method;
  } else {
    if (over.authority !== undefined) delete merged.method;
    if (over.method !== undefined) delete merged.authority;
  }
  for (const [k, v] of Object.entries(over)) {
    if (v !== undefined) (merged as Record<string, unknown>)[k] = v;
  }
  return merged;
}

export function mergeConfig(
  fileCfg: MihrabConfig,
  envCfg: Partial<MihrabConfig>,
  flagCfg: Partial<MihrabConfig>,
): MihrabConfig {
  return overlayConfig(overlayConfig(fileCfg, envCfg), flagCfg);
}
