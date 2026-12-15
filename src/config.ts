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
  lat?: number;
  lon?: number;
  tz?: string;
  method?: FallbackMethodId;
  asr?: AsrChoice;
  clock?: ClockFormat;
  hijriOffset?: number;
}

export function getConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.XDG_CONFIG_HOME) {
    return path.join(env.XDG_CONFIG_HOME, 'mihrab');
  }
  if (process.platform === 'win32' && env.APPDATA) {
    return path.join(env.APPDATA, 'mihrab');
  }
  return path.join(os.homedir(), '.config', 'mihrab');
}

export function getCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.XDG_CACHE_HOME) {
    return path.join(env.XDG_CACHE_HOME, 'mihrab');
  }
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    return path.join(env.LOCALAPPDATA, 'mihrab', 'cache');
  }
  return path.join(os.homedir(), '.cache', 'mihrab');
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

export function parseEnvConfig(env: NodeJS.ProcessEnv = process.env): Partial<MihrabConfig> {
  const out: Partial<MihrabConfig> = {};
  if (env.MIHRAB_AUTHORITY) out.authority = env.MIHRAB_AUTHORITY as Authority;
  if (env.MIHRAB_PLACE_ID) out.placeId = env.MIHRAB_PLACE_ID;
  if (env.MIHRAB_CITY) out.city = env.MIHRAB_CITY;
  if (env.MIHRAB_LAT !== undefined && env.MIHRAB_LAT !== '') {
    const n = Number(env.MIHRAB_LAT);
    if (Number.isFinite(n)) out.lat = n;
  }
  if (env.MIHRAB_LON !== undefined && env.MIHRAB_LON !== '') {
    const n = Number(env.MIHRAB_LON);
    if (Number.isFinite(n)) out.lon = n;
  }
  if (env.MIHRAB_TZ) out.tz = env.MIHRAB_TZ;
  if (env.MIHRAB_METHOD) out.method = env.MIHRAB_METHOD.toLowerCase() as FallbackMethodId;
  if (env.MIHRAB_ASR) {
    const a = env.MIHRAB_ASR.toLowerCase();
    if (a === 'shafi' || a === 'shafii') out.asr = 'shafii';
    else if (a === 'hanafi') out.asr = 'hanafi';
    else if (a === 'printed') out.asr = 'printed';
  }
  if (env.MIHRAB_CLOCK === '12h' || env.MIHRAB_CLOCK === '24h') {
    out.clock = env.MIHRAB_CLOCK;
  }
  return out;
}

export function mergeConfig(
  fileCfg: MihrabConfig,
  envCfg: Partial<MihrabConfig>,
  flagCfg: Partial<MihrabConfig>,
): MihrabConfig {
  const merged: MihrabConfig = { ...fileCfg };
  for (const layer of [envCfg, flagCfg]) {
    for (const [k, v] of Object.entries(layer)) {
      if (v !== undefined) {
        (merged as Record<string, unknown>)[k] = v;
      }
    }
  }
  // If explicit coordinates or city were provided via CLI flags, don't let a stale
  // config placeId silently override them unless placeId was also passed.
  if (flagCfg.lat !== undefined && flagCfg.lon !== undefined && flagCfg.placeId === undefined) {
    delete merged.placeId;
    if (flagCfg.city === undefined) delete merged.city;
    if (flagCfg.authority === undefined && envCfg.authority === undefined) delete merged.authority;
  } else if (flagCfg.city !== undefined && flagCfg.placeId === undefined) {
    delete merged.placeId;
    if (flagCfg.lat === undefined) delete merged.lat;
    if (flagCfg.lon === undefined) delete merged.lon;
  } else if (flagCfg.method !== undefined && flagCfg.authority === undefined) {
    delete merged.authority;
    delete merged.placeId;
  }
  return merged;
}
