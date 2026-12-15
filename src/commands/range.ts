import { PRAYER_KEYS, type PrayerKey } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { resolveLocation } from '../engine/resolver.js';
import { addDays, computeRange, todayForLocation } from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { formatCsv } from '../format/csv.js';
import { DEFAULT_ICS_PRAYERS, formatIcs } from '../format/ics.js';
import { formatRangeTable } from '../format/table.js';

export interface RangeOptions {
  kind: 'week' | 'month';
  monthArg?: string; // 'YYYY-MM'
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

export function parsePrayersArg(raw?: string): readonly PrayerKey[] {
  if (!raw) return DEFAULT_ICS_PRAYERS;
  const parts = raw
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  const out: PrayerKey[] = [];
  for (const p of parts) {
    if (!(PRAYER_KEYS as readonly string[]).includes(p)) {
      throw new Error(`Unknown prayer "${p}". Valid values: ${PRAYER_KEYS.join(', ')}.`);
    }
    out.push(p as PrayerKey);
  }
  return out.length > 0 ? out : DEFAULT_ICS_PRAYERS;
}

function monthBounds(ym: string): [string, string] {
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    throw new Error(`Invalid month "${ym}". Expected YYYY-MM (for example, 2027-03).`);
  }
  const [y, m] = ym.split('-').map(Number) as [number, number];
  if (m < 1 || m > 12) {
    throw new Error(`Invalid month "${ym}". Month must be between 01 and 12.`);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return [`${y}-${mm}-01`, `${y}-${mm}-${String(lastDay).padStart(2, '0')}`];
}

export async function runRange(cfg: MihrabConfig, opts: RangeOptions): Promise<string> {
  const loc = await resolveLocation(cfg);
  const now = opts.now ?? new Date();
  const todayIso = todayForLocation(loc, now);

  let fromIso: string;
  let toIso: string;
  if (opts.kind === 'week') {
    fromIso = todayIso;
    toIso = addDays(todayIso, 6);
  } else {
    const ym = opts.monthArg ?? todayIso.slice(0, 7);
    [fromIso, toIso] = monthBounds(ym);
  }

  const days = computeRange(loc, fromIso, toIso, cfg.asr);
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
        place: days[0]
          ? { name: days[0].placeName, id: days[0].placeId, lat: days[0].lat, lon: days[0].lon }
          : null,
        from: fromIso,
        to: toIso,
        days: days.map(d => ({
          date: d.date,
          status: d.status,
          times: d.times
            ? Object.fromEntries(
                PRAYER_KEYS.map(k => [k, d.times![k].printed]),
              )
            : null,
        })),
      },
      null,
      2,
    );
  }

  return formatRangeTable({ days, clock, style: opts.style, todayIso });
}
