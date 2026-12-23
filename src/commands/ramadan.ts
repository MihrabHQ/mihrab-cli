import { PRAYER_KEYS } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { findRamadanSpan, hijriBasis, hijriChoiceFor } from '../engine/hijri.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  computeRange,
  formatDuration,
  formatTimeDisplay,
  placeTitle,
  todayForLocation,
} from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { formatCsv } from '../format/csv.js';
import { formatIcs } from '../format/ics.js';
import { parsePrayersArg } from './range.js';

export interface RamadanOptions {
  yearArg?: string;
  json: boolean;
  csv: boolean;
  ics: boolean;
  alarmMinutes?: number;
  durationMinutes?: number;
  busy?: boolean;
  prayersArg?: string;
  style: Style;
  now?: Date;
}

export async function runRamadan(cfg: MihrabConfig, opts: RamadanOptions): Promise<string> {
  const loc = await resolveLocation(cfg);
  const now = opts.now ?? new Date();
  const todayIso = todayForLocation(loc, now);

  let parsedYear: number | undefined;
  if (opts.yearArg !== undefined) {
    const n = Number(opts.yearArg);
    if (!Number.isInteger(n)) {
      throw new Error(`Invalid year "${opts.yearArg}". Pass a Gregorian year (e.g. 2027) or Hijri year (e.g. 1448).`);
    }
    parsedYear = n;
  }

  const span = findRamadanSpan(parsedYear, todayIso, hijriChoiceFor(loc, cfg));
  const days = computeRange(loc, span.from, span.to, cfg.asr);
  const clock = cfg.clock ?? '24h';

  if (opts.ics) {
    return formatIcs({
      days,
      prayers: parsePrayersArg(opts.prayersArg),
      alarmMinutes: opts.alarmMinutes,
      durationMinutes: opts.durationMinutes,
      busy: opts.busy,
      now,
    }).trimEnd();
  }

  if (opts.csv) {
    return formatCsv(days, clock).trimEnd();
  }

  if (opts.json) {
    return JSON.stringify(
      {
        hijriYear: span.hijriYear,
        from: span.from,
        to: span.to,
        daysCount: span.days,
        hijriCalendar: { name: span.calendarName, predicted: !span.printed },
        place: days[0]
          ? { name: days[0].placeName, id: days[0].placeId, lat: days[0].lat, lon: days[0].lon }
          : null,
        days: days.map((d, i) => {
          const fastMs = d.times
            ? d.times.maghrib.instant.getTime() - d.times.fajr.instant.getTime()
            : null;
          return {
            ramadanDay: i + 1,
            date: d.date,
            status: d.status,
            fastDuration: fastMs !== null && fastMs > 0 ? formatDuration(fastMs) : null,
            times: d.times
              ? Object.fromEntries(PRAYER_KEYS.map(k => [k, d.times![k].printed]))
              : null,
          };
        }),
      },
      null,
      2,
    );
  }

  const first = days[0];
  if (!first) return '';
  const colW = clock === '12h' ? 9 : 6;
  const header = `${'Day'.padStart(3)}  ${'Date'.padEnd(10)}  ${'Suhoor'.padEnd(colW)}  ${'Iftar'.padEnd(colW)}  Fast`;
  const lines: string[] = [
    `${opts.style.bold(`Ramadan ${span.hijriYear} AH`)} — ${opts.style.bold(placeTitle(first))}  ${opts.style.dim(`${span.from}..${span.to}`)}`,
    opts.style.dim(`${first.authorityLabel} · ${first.clock.label}`),
    opts.style.dim(`Dates: ${hijriBasis(span)}`),
    '',
    opts.style.bold(header),
    opts.style.dim('─'.repeat(header.length + 6)),
  ];

  days.forEach((d, idx) => {
    const dayNum = String(idx + 1).padStart(3);
    const isToday = d.date === todayIso;
    const suhoor = d.times ? formatTimeDisplay(d.times.fajr.printed, clock).padEnd(colW) : '—'.padEnd(colW);
    const iftar = d.times ? formatTimeDisplay(d.times.maghrib.printed, clock).padEnd(colW) : '—'.padEnd(colW);
    const fastMs = d.times ? d.times.maghrib.instant.getTime() - d.times.fajr.instant.getTime() : 0;
    const fast = fastMs > 0 ? formatDuration(fastMs) : '—';
    const row = `${dayNum}  ${d.date}  ${suhoor}  ${iftar}  ${fast}`;
    lines.push(isToday ? opts.style.green(opts.style.bold(row)) : row);
  });

  return lines.join('\n');
}
