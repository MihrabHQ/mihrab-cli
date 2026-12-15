import { PRAYER_KEYS } from 'mihrab-methods/core';
import type { ClockFormat } from '../config.js';
import { formatTimeDisplay, type ResolvedDay } from '../engine/schedule.js';

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

export function formatCsv(days: ResolvedDay[], clock: ClockFormat): string {
  const header = ['date', ...PRAYER_KEYS, 'status'].join(',');
  const rows = days.map(d => {
    const times = d.times
      ? PRAYER_KEYS.map(k => formatTimeDisplay(d.times![k].printed, clock))
      : PRAYER_KEYS.map(() => '');
    return [d.date, ...times, d.status].map(csvEscape).join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}
