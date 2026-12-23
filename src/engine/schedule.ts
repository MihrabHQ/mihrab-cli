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
import { countryName, type ResolvedLocation } from './resolver.js';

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
  /** Fajr, when the night is over. */
  end: Date;
}

export interface ResolvedDay {
  date: string; // 'YYYY-MM-DD'
  placeName: string;
  placeId: string | null;
  country: string | null;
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
  /** Why there are no times, when there are none. */
  note?: string;
}

export interface NextPrayerInfo {
  next: PrayerKey;
  nextTime: ResolvedTime;
  /** The timetable's day it belongs to: yesterday's, for an ʿIshāʾ still to come after midnight. */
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
  return todayInZone(loc.tz, undefined, now);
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
    country: loc.place.country,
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
      country: loc.country,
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
    end: new Date(nextFajrMs),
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

/** One prayer of one day of the timetable. */
export interface PrayerEvent {
  key: PrayerKey;
  /** The timetable's day, which for a late ʿIshāʾ is the day before the clock's. */
  date: string;
  time: ResolvedTime;
}

/**
 * The prayers around now, in the order they come in: yesterday's, today's and
 * tomorrow's. A timetable's day is not the clock's. In a northern summer
 * ʿIshāʾ comes in after midnight and is still the last row of the day before,
 * so what is next cannot be read from today's rows alone.
 */
export function eventsAround(loc: ResolvedLocation, asr?: AsrChoice, now: Date = new Date()): PrayerEvent[] {
  const todayIso = todayForLocation(loc, now);
  const events: PrayerEvent[] = [];
  for (const date of [addDays(todayIso, -1), todayIso, addDays(todayIso, 1)]) {
    const { times } = computeDay(loc, date, asr);
    if (times) for (const key of PRAYER_KEYS) events.push({ key, date, time: times[key] });
  }
  return events.sort((a, b) => a.time.instant.getTime() - b.time.instant.getTime());
}

export function computeNextPrayer(
  loc: ResolvedLocation,
  asr?: AsrChoice,
  now: Date = new Date(),
): NextPrayerInfo {
  const todayIso = todayForLocation(loc, now);
  const today = computeDay(loc, todayIso, asr);
  const events = eventsAround(loc, asr, now);
  const nowMs = now.getTime();
  const at = events.findIndex(e => e.time.instant.getTime() > nowMs);
  if (!today.times || at < 0) {
    throw new Error(`No prayer times available for ${today.placeName} on ${todayIso}.${today.note ? ` ${today.note}` : ''}`);
  }
  const next = events[at]!;
  const prev = at > 0 ? events[at - 1]! : null;
  const msUntil = next.time.instant.getTime() - nowMs;
  return {
    next: next.key,
    nextTime: next.time,
    nextDate: next.date,
    msUntil,
    minutesUntil: Math.ceil(msUntil / 60000),
    prev: prev?.key ?? null,
    prevTime: prev?.time ?? null,
    current: prev && prev.key !== 'sunrise' ? prev.key : null,
    today,
  };
}

/**
 * The night now, or the one coming: from Maghrib to Fajr. Until Fajr it is
 * the one that began the evening before.
 */
export function currentNight(loc: ResolvedLocation, asr?: AsrChoice, now: Date = new Date()): NightThirds | null {
  const todayIso = todayForLocation(loc, now);
  const today = computeDay(loc, todayIso, asr);
  const beforeFajr = today.times !== null && now.getTime() < today.times.fajr.instant.getTime();
  return computeNightThirds(loc, beforeFajr ? computeDay(loc, addDays(todayIso, -1), asr) : today, asr);
}

/** What comes in the day around now: a prayer, or a time that is not one (sunrise, the night's middle, its last third). */
export interface DayMark {
  key: PrayerKey | 'midnight' | 'lastThird';
  kind: 'prayer' | 'mark';
  date: string;
  time: ResolvedTime;
}

/**
 * The prayer that came in last, and everything of the coming 24 hours in
 * order. For a countdown: to the next prayer, and to what comes before it.
 *
 * The night's middle and last third are asked of last night too. After
 * midnight they are still to come, and belong to the day before.
 */
export function timeline(
  loc: ResolvedLocation,
  asr?: AsrChoice,
  now: Date = new Date(),
): { previous: DayMark | null; upcoming: DayMark[] } {
  const todayIso = todayForLocation(loc, now);
  const marks: DayMark[] = eventsAround(loc, asr, now).map(e => ({ ...e, kind: e.key === 'sunrise' ? 'mark' : 'prayer' }));
  for (const date of [addDays(todayIso, -1), todayIso]) {
    const night = computeNightThirds(loc, computeDay(loc, date, asr), asr);
    if (!night) continue;
    marks.push({ key: 'midnight', kind: 'mark', date, time: night.midnight });
    marks.push({ key: 'lastThird', kind: 'mark', date, time: night.lastThird });
  }
  marks.sort((a, b) => a.time.instant.getTime() - b.time.instant.getTime());
  const nowMs = now.getTime();
  const passed = marks.filter(m => m.kind === 'prayer' && m.time.instant.getTime() <= nowMs);
  return {
    previous: passed[passed.length - 1] ?? null,
    upcoming: marks.filter(m => m.time.instant.getTime() > nowMs && m.time.instant.getTime() <= nowMs + 24 * 3600_000),
  };
}

/** `timeline` as the JSON outputs give it. */
export function timelineJson(loc: ResolvedLocation, asr: AsrChoice | undefined, now: Date, clock: ClockFormat) {
  const { previous, upcoming } = timeline(loc, asr, now);
  const mark = (m: DayMark) => ({
    key: m.key,
    kind: m.kind,
    date: m.date,
    printed: formatTimeDisplay(m.time.printed, clock),
    iso: m.time.instant.toISOString(),
  });
  return { previous: previous ? mark(previous) : null, upcoming: upcoming.map(mark) };
}

/** The place as a person tells it from others of its name: "London, United Kingdom". */
export function placeTitle(day: Pick<ResolvedDay, 'placeName' | 'country'>): string {
  return day.country ? `${day.placeName}, ${countryName(day.country)}` : day.placeName;
}

/** Said when the times are a listed place's and the point asked for is some way from it; else null. */
export function distanceNote(day: ResolvedDay): string | null {
  return day.distanceKm !== undefined && day.distanceKm >= 10
    ? `nearest listed place, ${Math.round(day.distanceKm).toLocaleString('en-US')} km from the point given`
    : null;
}
