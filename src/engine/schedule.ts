import {
  PRAYER_KEYS,
  methodInfo,
  timesFor,
  timesForRange,
  type AsrChoice,
  type Authority,
  type Basis,
  type DayStatus,
  type ExtraKey,
  type PrayerKey,
  type TableClock,
} from 'mihrab-methods/core';
import type { ClockFormat, FallbackMethodId } from '../config.js';
import { computeFallbackDay } from './fallback.js';
import type { ResolvedLocation } from './resolver.js';

export type ResolvedBasis = Basis | 'fallback';
export type ResolvedStatus = DayStatus | 'fallback';

export interface ResolvedTime {
  instant: Date;
  printed: string; // 'HH:MM' in 24h on the day's clock
  basis: ResolvedBasis;
}

export interface NightThirds {
  midnight: ResolvedTime;
  lastThird: ResolvedTime;
}

export interface ResolvedDay {
  date: string; // 'YYYY-MM-DD'
  placeName: string;
  placeId: string | null;
  lat: number;
  lon: number;
  sourceKind: 'authority' | 'fallback';
  authority: Authority | null;
  authorityLabel: string;
  fallbackMethod: FallbackMethodId | null;
  status: ResolvedStatus;
  certifiedFrom: string | null;
  certifiedUntil: string | null;
  clock: TableClock;
  asrShadow: 1 | 2;
  times: Record<PrayerKey, ResolvedTime> | null;
  extra?: Partial<Record<ExtraKey, ResolvedTime>>;
  distanceKm?: number;
}

export interface NextPrayerInfo {
  next: PrayerKey;
  nextTime: ResolvedTime;
  nextDate: string;
  msUntil: number;
  minutesUntil: number;
  prev: PrayerKey | null;
  prevTime: ResolvedTime | null;
  /** Currently active fard prayer window, or null between Sunrise and Dhuhr. */
  current: PrayerKey | null;
  today: ResolvedDay;
}

export const PRAYER_LABELS: Record<PrayerKey, string> = {
  fajr: 'Fajr',
  sunrise: 'Sunrise',
  dhuhr: 'Dhuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
};

export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function todayInZone(tz: string | null, offsetMinutes?: number, now: Date = new Date()): string {
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now);
      const y = parts.find(p => p.type === 'year')?.value;
      const m = parts.find(p => p.type === 'month')?.value;
      const d = parts.find(p => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fall through to fixed-offset calculation.
    }
  }
  const off = offsetMinutes ?? -now.getTimezoneOffset();
  const shifted = new Date(now.getTime() + off * 60000);
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayForLocation(loc: ResolvedLocation, now: Date = new Date()): string {
  if (loc.kind === 'authority') {
    return todayInZone(loc.place.tz, undefined, now);
  }
  return todayInZone(loc.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', undefined, now);
}

export function formatTimeDisplay(hhmm: string, clock: ClockFormat = '24h'): string {
  if (clock === '24h') return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  if (!Number.isFinite(h) || mStr === undefined) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

export function formatDuration(ms: number, includeSeconds = false): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (includeSeconds) {
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
    return `${s}s`;
  }
  const roundedMin = Math.max(0, Math.ceil(ms / 60000));
  const rh = Math.floor(roundedMin / 60);
  const rm = roundedMin % 60;
  if (rh > 0 && rm > 0) return `${rh}h ${rm}m`;
  if (rh > 0) return `${rh}h`;
  return `${rm}m`;
}

function formatInstantOnClock(instant: Date, clock: TableClock): string {
  const shifted = new Date(instant.getTime() + clock.offsetMinutes * 60000);
  const h = String(shifted.getUTCHours()).padStart(2, '0');
  const m = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function mapAuthorityDay(
  loc: Extract<ResolvedLocation, { kind: 'authority' }>,
  day: ReturnType<typeof timesFor>,
): ResolvedDay {
  const info = methodInfo(loc.authority);
  let mappedTimes: Record<PrayerKey, ResolvedTime> | null = null;
  if (day.times) {
    mappedTimes = {} as Record<PrayerKey, ResolvedTime>;
    for (const k of PRAYER_KEYS) {
      const t = day.times[k];
      mappedTimes[k] = {
        instant: t.instant,
        printed: t.printed,
        basis: t.basis ?? 'table',
      };
    }
  }
  let mappedExtra: Partial<Record<ExtraKey, ResolvedTime>> | undefined;
  if (day.extra) {
    mappedExtra = {};
    for (const [k, v] of Object.entries(day.extra)) {
      if (v) {
        mappedExtra[k as ExtraKey] = {
          instant: v.instant,
          printed: v.printed,
          basis: v.basis ?? 'table',
        };
      }
    }
  }
  return {
    date: day.date,
    placeName: loc.place.name,
    placeId: loc.place.id,
    lat: loc.place.lat,
    lon: loc.place.lon,
    sourceKind: 'authority',
    authority: loc.authority,
    authorityLabel: info.name,
    fallbackMethod: null,
    status: day.status,
    certifiedFrom: day.certifiedFrom,
    certifiedUntil: day.certifiedUntil,
    clock: day.clock,
    asrShadow: day.asrShadow ?? 1,
    times: mappedTimes,
    extra: mappedExtra,
    distanceKm: loc.distanceKm,
  };
}

export function computeDay(
  loc: ResolvedLocation,
  isoDate: string,
  asr?: AsrChoice,
): ResolvedDay {
  if (loc.kind === 'fallback') {
    return computeFallbackDay({
      lat: loc.lat,
      lon: loc.lon,
      date: isoDate,
      method: loc.method,
      asr,
      tz: loc.tz,
      placeName: loc.placeName,
    });
  }
  const day = timesFor(loc.place, isoDate, asr ? { asr } : undefined);
  return mapAuthorityDay(loc, day);
}

export function computeRange(
  loc: ResolvedLocation,
  fromIso: string,
  toIso: string,
  asr?: AsrChoice,
): ResolvedDay[] {
  if (loc.kind === 'fallback') {
    const out: ResolvedDay[] = [];
    let cur = fromIso;
    while (cur <= toIso) {
      out.push(computeDay(loc, cur, asr));
      cur = addDays(cur, 1);
    }
    return out;
  }
  const days = timesForRange(loc.place, fromIso, toIso, asr ? { asr } : undefined);
  return days.map(d => mapAuthorityDay(loc, d));
}

export function computeNightThirds(
  loc: ResolvedLocation,
  today: ResolvedDay,
  asr?: AsrChoice,
): NightThirds | null {
  if (!today.times) return null;
  const tomorrow = computeDay(loc, addDays(today.date, 1), asr);
  if (!tomorrow.times) return null;
  const maghribMs = today.times.maghrib.instant.getTime();
  const nextFajrMs = tomorrow.times.fajr.instant.getTime();
  const nightMs = nextFajrMs - maghribMs;
  if (nightMs <= 0) return null;

  const midnightInstant = new Date(maghribMs + Math.round(nightMs / 2));
  const lastThirdInstant = new Date(maghribMs + Math.round((nightMs * 2) / 3));

  return {
    midnight: {
      instant: midnightInstant,
      printed: formatInstantOnClock(midnightInstant, today.clock),
      basis: today.sourceKind === 'fallback' ? 'fallback' : 'method',
    },
    lastThird: {
      instant: lastThirdInstant,
      printed: formatInstantOnClock(lastThirdInstant, today.clock),
      basis: today.sourceKind === 'fallback' ? 'fallback' : 'method',
    },
  };
}

function activePrayerFromPrev(prev: PrayerKey | null): PrayerKey | null {
  if (prev === 'sunrise') return null;
  if (prev === null) return 'isha';
  return prev;
}

export function computeNextPrayer(
  loc: ResolvedLocation,
  asr?: AsrChoice,
  now: Date = new Date(),
): NextPrayerInfo {
  const todayIso = todayForLocation(loc, now);
  const today = computeDay(loc, todayIso, asr);
  if (!today.times) {
    throw new Error(`No prayer times available for ${today.placeName} on ${todayIso}.`);
  }

  const nowMs = now.getTime();
  let prev: PrayerKey | null = null;
  let prevTime: ResolvedTime | null = null;

  for (const key of PRAYER_KEYS) {
    const t = today.times[key];
    if (t.instant.getTime() > nowMs) {
      const msUntil = t.instant.getTime() - nowMs;
      return {
        next: key,
        nextTime: t,
        nextDate: today.date,
        msUntil,
        minutesUntil: Math.ceil(msUntil / 60000),
        prev,
        prevTime,
        current: activePrayerFromPrev(prev),
        today,
      };
    }
    prev = key;
    prevTime = t;
  }

  // Past Isha: roll over to tomorrow's Fajr.
  const tomorrowIso = addDays(todayIso, 1);
  const tomorrow = computeDay(loc, tomorrowIso, asr);
  if (!tomorrow.times) {
    throw new Error(`No prayer times available for ${today.placeName} on ${tomorrowIso}.`);
  }
  const nextFajr = tomorrow.times.fajr;
  const msUntil = Math.max(0, nextFajr.instant.getTime() - nowMs);
  return {
    next: 'fajr',
    nextTime: nextFajr,
    nextDate: tomorrow.date,
    msUntil,
    minutesUntil: Math.ceil(msUntil / 60000),
    prev: 'isha',
    prevTime: today.times.isha,
    current: 'isha',
    today,
  };
}
