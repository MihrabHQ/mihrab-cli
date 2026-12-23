import type { PrayerKey } from 'mihrab-methods/core';
import { PRAYER_LABELS, placeTitle, type ResolvedDay } from '../engine/schedule.js';

function formatIcsUtc(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function escapeIcs(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/** A line of iCalendar is at most 75 octets; a longer one goes on under a space (RFC 5545, 3.1). */
function foldIcs(line: string): string {
  const out: string[] = [];
  let part = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(part);
      part = '';
      bytes = 0;
    }
    part += ch;
    bytes += size;
  }
  out.push(part);
  return out.join('\r\n ');
}

export const DEFAULT_ICS_PRAYERS: readonly PrayerKey[] = [
  'fajr',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
];

export function formatIcs(opts: {
  days: ResolvedDay[];
  prayers?: readonly PrayerKey[];
  alarmMinutes?: number;
  durationMinutes?: number;
  busy?: boolean;
  now?: Date;
  /** One event for a CalDAV server to keep, not a calendar to subscribe to. */
  stored?: boolean;
}): string {
  const prayers = opts.prayers ?? DEFAULT_ICS_PRAYERS;
  const durationMinutes = opts.durationMinutes ?? 15;
  const transp = opts.busy ? 'OPAQUE' : 'TRANSPARENT';
  const stamp = formatIcsUtc(opts.now ?? new Date());
  const first = opts.days[0];
  const calName = first ? `Prayer Times — ${placeTitle(first)}` : 'Prayer Times';

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MihrabHQ//mihrab-cli//EN',
    'CALSCALE:GREGORIAN',
    // Not on a stored event: RFC 4791 forbids METHOD there, and Nextcloud refuses the event for it.
    ...(opts.stored ? [] : ['METHOD:PUBLISH', `X-WR-CALNAME:${escapeIcs(calName)}`]),
  ];

  for (const day of opts.days) {
    if (!day.times) continue;
    for (const key of prayers) {
      const t = day.times[key];
      const start = t.instant;
      const end = new Date(start.getTime() + durationMinutes * 60000);
      // A stored event keeps its name when the place changes: it is moved, and not joined by another.
      const where = day.placeId ?? `${day.lat.toFixed(4)},${day.lon.toFixed(4)}`;
      const uid = opts.stored
        ? `mihrab-${day.date}-${key}@mihrab.local`
        : `mihrab-${where}-${day.date}-${key}@mihrab.local`;
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${escapeIcs(uid)}`);
      lines.push(`DTSTAMP:${stamp}`);
      lines.push(`DTSTART:${formatIcsUtc(start)}`);
      lines.push(`DTEND:${formatIcsUtc(end)}`);
      lines.push(`TRANSP:${transp}`);
      lines.push(`SUMMARY:${escapeIcs(PRAYER_LABELS[key])}`);
      lines.push(
        `DESCRIPTION:${escapeIcs(`${PRAYER_LABELS[key]} (${t.printed}) — ${day.placeName} · ${day.authorityLabel}`)}`,
      );
      if (opts.alarmMinutes !== undefined && opts.alarmMinutes > 0) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${escapeIcs(`${PRAYER_LABELS[key]} in ${opts.alarmMinutes} minutes`)}`);
        lines.push(`TRIGGER:-PT${Math.floor(opts.alarmMinutes)}M`);
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcs).join('\r\n') + '\r\n';
}
