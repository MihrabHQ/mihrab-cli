import type { MihrabConfig } from '../config.js';
import { hijriChoiceFor, hijriDateFor } from '../engine/hijri.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  addDays,
  computeDay,
  computeNextPrayer,
  computeNightThirds,
  isValidIsoDate,
  timelineJson,
  todayForLocation,
} from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { formatDayPlain, formatDayView } from '../format/table.js';

export interface TodayOptions {
  dateArg?: string;
  json: boolean;
  plain: boolean;
  night: boolean;
  extra: boolean;
  style: Style;
  now?: Date;
}

export async function runToday(cfg: MihrabConfig, opts: TodayOptions): Promise<string> {
  const loc = await resolveLocation(cfg);
  const now = opts.now ?? new Date();
  const todayIso = todayForLocation(loc, now);

  let targetDate = todayIso;
  if (opts.dateArg && opts.dateArg !== 'today') {
    if (opts.dateArg === 'tomorrow') {
      targetDate = addDays(todayIso, 1);
    } else if (opts.dateArg === 'yesterday') {
      targetDate = addDays(todayIso, -1);
    } else if (isValidIsoDate(opts.dateArg)) {
      targetDate = opts.dateArg;
    } else {
      throw new Error(`Invalid date "${opts.dateArg}". Expected YYYY-MM-DD, "today", or "tomorrow".`);
    }
  }

  const day = computeDay(loc, targetDate, cfg.asr);
  const hijri = hijriDateFor(day.date, hijriChoiceFor(loc, cfg));
  const night = opts.night ? computeNightThirds(loc, day, cfg.asr) : null;
  const nextInfo = targetDate === todayIso && day.times ? computeNextPrayer(loc, cfg.asr, now) : null;

  if (opts.json) {
    return JSON.stringify(
      {
        date: day.date,
        hijri: hijri?.formatted ?? null,
        hijriCalendar: hijri ? { name: hijri.calendarName, predicted: !hijri.printed } : null,
        place: {
          name: day.placeName,
          id: day.placeId,
          country: day.country,
          ...(day.distanceKm !== undefined ? { distanceKm: Math.round(day.distanceKm * 10) / 10 } : {}),
          lat: day.lat,
          lon: day.lon,
        },
        source: {
          kind: day.sourceKind,
          authority: day.authority,
          fallbackMethod: day.fallbackMethod,
          label: day.authorityLabel,
          status: day.status,
          certifiedFrom: day.certifiedFrom,
          certifiedUntil: day.certifiedUntil,
        },
        clock: day.clock,
        asrShadow: day.asrShadow,
        ...(day.note ? { note: day.note } : {}),
        times: day.times
          ? Object.fromEntries(
              Object.entries(day.times).map(([k, v]) => [
                k,
                { printed: v.printed, iso: v.instant.toISOString(), basis: v.basis },
              ]),
            )
          : null,
        ...(day.extra && opts.extra
          ? {
              extra: Object.fromEntries(
                Object.entries(day.extra).map(([k, v]) => [
                  k,
                  v ? { printed: v.printed, iso: v.instant.toISOString(), basis: v.basis } : null,
                ]),
              ),
            }
          : {}),
        ...(night
          ? {
              night: {
                midnight: { printed: night.midnight.printed, iso: night.midnight.instant.toISOString() },
                lastThird: { printed: night.lastThird.printed, iso: night.lastThird.instant.toISOString() },
              },
            }
          : {}),
        ...(nextInfo
          ? {
              next: {
                prayer: nextInfo.next,
                printed: nextInfo.nextTime.printed,
                iso: nextInfo.nextTime.instant.toISOString(),
                date: nextInfo.nextDate,
                minutesUntil: nextInfo.minutesUntil,
              },
              ...timelineJson(loc, cfg.asr, now, '24h'),
            }
          : {}),
      },
      null,
      2,
    );
  }

  const clock = cfg.clock ?? '24h';
  if (opts.plain) {
    return formatDayPlain(day, clock);
  }

  return formatDayView({
    day,
    clock,
    style: opts.style,
    hijri,
    nextInfo,
    night,
    showExtra: opts.extra || Boolean(day.extra),
  });
}
