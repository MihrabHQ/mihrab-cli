import type { MihrabConfig } from '../config.js';
import { hijriDateFor } from './hijri.js';
import { computeQibla } from './qibla.js';
import type { ResolvedLocation } from './resolver.js';
import {
  PRAYER_LABELS,
  addDays,
  computeDay,
  computeNextPrayer,
  computeNightThirds,
  todayForLocation,
} from './schedule.js';

export interface HaState {
  date: string;
  hijri: string | null;
  hijri_day: number | null;
  hijri_month: string | null;
  hijri_month_number: number | null;
  hijri_year: number | null;
  is_ramadan: boolean;
  ramadan_day: number | null;
  is_friday: boolean;
  in_last_third: boolean;
  place: string;
  place_id: string | null;
  authority: string | null;
  status: string;
  certified: boolean;
  fajr: string | null;
  sunrise: string | null;
  dhuhr: string | null;
  asr: string | null;
  maghrib: string | null;
  isha: string | null;
  midnight: string | null;
  last_third: string | null;
  next_prayer: string | null;
  next_prayer_label: string | null;
  next_prayer_time: string | null;
  current_prayer: string | null;
  current_prayer_label: string | null;
  minutes_until_next: number | null;
  qibla_bearing: number;
  qibla_compass: string;
}

function isFridayIso(isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 5;
}

export function buildHaState(
  loc: ResolvedLocation,
  cfg: MihrabConfig,
  now: Date = new Date(),
): HaState {
  const todayIso = todayForLocation(loc, now);
  const day = computeDay(loc, todayIso, cfg.asr);
  const info = day.times ? computeNextPrayer(loc, cfg.asr, now) : null;
  const night = computeNightThirds(loc, day, cfg.asr);
  const hijri = hijriDateFor(day.date, cfg.hijriOffset ?? 0);
  const qibla = computeQibla(day.lat, day.lon);

  const nowMs = now.getTime();
  let inLastThird = false;
  if (day.times) {
    if (nowMs < day.times.fajr.instant.getTime()) {
      // Before today's Fajr: check yesterday's night last third.
      const yesterday = computeDay(loc, addDays(todayIso, -1), cfg.asr);
      const yNight = computeNightThirds(loc, yesterday, cfg.asr);
      if (yNight && nowMs >= yNight.lastThird.instant.getTime()) {
        inLastThird = true;
      }
    } else if (night && nowMs >= night.lastThird.instant.getTime()) {
      inLastThird = true;
    }
  }

  const isRamadan = hijri?.monthNumber === 9;

  return {
    date: day.date,
    hijri: hijri?.formatted ?? null,
    hijri_day: hijri?.day ?? null,
    hijri_month: hijri?.month ?? null,
    hijri_month_number: hijri?.monthNumber ?? null,
    hijri_year: hijri?.year ?? null,
    is_ramadan: isRamadan,
    ramadan_day: isRamadan ? (hijri?.day ?? null) : null,
    is_friday: isFridayIso(day.date),
    in_last_third: inLastThird,
    place: day.placeName,
    place_id: day.placeId,
    authority: day.authority ?? day.fallbackMethod,
    status: day.status,
    certified: day.status === 'certified',
    fajr: day.times?.fajr.instant.toISOString() ?? null,
    sunrise: day.times?.sunrise.instant.toISOString() ?? null,
    dhuhr: day.times?.dhuhr.instant.toISOString() ?? null,
    asr: day.times?.asr.instant.toISOString() ?? null,
    maghrib: day.times?.maghrib.instant.toISOString() ?? null,
    isha: day.times?.isha.instant.toISOString() ?? null,
    midnight: night?.midnight.instant.toISOString() ?? null,
    last_third: night?.lastThird.instant.toISOString() ?? null,
    next_prayer: info?.next ?? null,
    next_prayer_label: info ? PRAYER_LABELS[info.next] : null,
    next_prayer_time: info?.nextTime.instant.toISOString() ?? null,
    current_prayer: info?.current ?? null,
    current_prayer_label: info?.current ? PRAYER_LABELS[info.current] : null,
    minutes_until_next: info?.minutesUntil ?? null,
    qibla_bearing: qibla.bearing,
    qibla_compass: qibla.compass,
  };
}
