import type { MihrabConfig } from '../config.js';
import { hijriChoiceFor, hijriDateFor } from './hijri.js';
import { computeQibla } from './qibla.js';
import type { ResolvedLocation } from './resolver.js';
import {
  PRAYER_LABELS,
  addDays,
  computeDay,
  computeNextPrayer,
  currentNight,
  todayForLocation,
} from './schedule.js';

export interface HaState {
  date: string;
  hijri: string | null;
  hijri_day: number | null;
  hijri_month: string | null;
  hijri_month_number: number | null;
  hijri_year: number | null;
  hijri_calendar: string | null;
  hijri_predicted: boolean;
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
  // THE NIGHT IS NOT OVER AT MIDNIGHT. An automation waits on these sensors, and one that moved to the coming
  // evening as the date changed took last night's ʿIshāʾ (in a northern summer), its middle and its last third
  // away before they had come: until Fajr the night's three are the night's that began the evening before, and
  // ʿIshāʾ is yesterday's until a minute after it comes in, so that a computer whose clock is a little behind
  // still has it to act on.
  const night = currentNight(loc, cfg.asr, now);
  const lastIsha = computeDay(loc, addDays(todayIso, -1), cfg.asr).times?.isha.instant;
  const isha = lastIsha && lastIsha.getTime() + 60_000 > now.getTime() ? lastIsha : day.times?.isha.instant;
  const hijri = hijriDateFor(day.date, hijriChoiceFor(loc, cfg));
  const qibla = computeQibla(day.lat, day.lon);

  const nowMs = now.getTime();
  const inLastThird =
    night !== null && nowMs >= night.lastThird.instant.getTime() && nowMs < night.end.getTime();

  const isRamadan = hijri?.monthNumber === 9;

  return {
    date: day.date,
    hijri: hijri?.formatted ?? null,
    hijri_day: hijri?.day ?? null,
    hijri_month: hijri?.month ?? null,
    hijri_month_number: hijri?.monthNumber ?? null,
    hijri_year: hijri?.year ?? null,
    hijri_calendar: hijri?.calendarName ?? null,
    hijri_predicted: hijri ? !hijri.printed : false,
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
    isha: isha?.toISOString() ?? null,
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
