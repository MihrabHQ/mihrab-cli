import { PRAYER_KEYS, type PrayerKey } from 'mihrab-methods/core';
import type { ClockFormat } from '../config.js';
import { hijriBasis, type HijriDate } from '../engine/hijri.js';
import {
  PRAYER_LABELS,
  distanceNote,
  formatDuration,
  formatTimeDisplay,
  placeTitle,
  type NextPrayerInfo,
  type NightThirds,
  type ResolvedDay,
} from '../engine/schedule.js';
import type { Style } from './ansi.js';

export function statusDescription(day: ResolvedDay): string {
  if (day.status === 'certified') {
    const span = day.certifiedUntil
      ? `${day.certifiedFrom}..${day.certifiedUntil}`
      : `${day.certifiedFrom}.. (annual)`;
    return `certified (${span})`;
  }
  if (day.status === 'method-only') {
    return 'method-only (outside certified span — run "mihrab sync" to check for newer lists)';
  }
  if (day.status === 'fallback') {
    return `fallback (${day.fallbackMethod} via adhan)`;
  }
  return day.status;
}

export function formatDayView(opts: {
  day: ResolvedDay;
  clock: ClockFormat;
  style: Style;
  hijri?: HijriDate | null;
  nextInfo?: NextPrayerInfo | null;
  night?: NightThirds | null;
  showExtra?: boolean;
  includeSeconds?: boolean;
}): string {
  const { day, clock, style, hijri, nextInfo, night, showExtra, includeSeconds } = opts;
  const lines: string[] = [];

  const titlePlace = style.bold(placeTitle(day));
  const metaParts = [day.date];
  if (hijri) metaParts.push(hijri.formatted);
  lines.push(`${titlePlace}  ${style.dim(metaParts.join(' · '))}`);
  lines.push(style.dim(`${day.authorityLabel} · ${day.clock.label}`));
  const far = distanceNote(day);
  if (far) lines.push(style.yellow(`${day.placeName} is the ${far}`));
  lines.push('');

  if (!day.times) {
    lines.push(style.yellow('No prayer times available for this date.'));
    if (day.note) lines.push(day.note);
    return lines.join('\n');
  }

  const nextKey: PrayerKey | null =
    nextInfo && nextInfo.nextDate === day.date ? nextInfo.next : null;

  for (const key of PRAYER_KEYS) {
    const t = day.times[key];
    const label = PRAYER_LABELS[key].padEnd(10);
    const timeStr = formatTimeDisplay(t.printed, clock).padEnd(clock === '12h' ? 9 : 6);
    const isNext = key === nextKey;
    const marker = isNext ? style.green('▶') : ' ';
    const suffix = isNext && nextInfo
      ? `  ${style.green(`in ${formatDuration(nextInfo.msUntil, includeSeconds)}`)}`
      : '';
    const row = `${marker} ${isNext ? style.bold(label) : label} ${isNext ? style.bold(timeStr) : timeStr}${suffix}`;
    lines.push(row);
  }

  if (showExtra && day.extra) {
    lines.push('');
    for (const [k, v] of Object.entries(day.extra)) {
      if (!v) continue;
      const label = (k.charAt(0).toUpperCase() + k.slice(1)).padEnd(10);
      const timeStr = formatTimeDisplay(v.printed, clock);
      lines.push(`  ${style.dim(label)} ${timeStr}  ${style.dim('(extra)')}`);
    }
  }

  if (night) {
    lines.push('');
    lines.push(
      `  ${style.dim('Midnight  ')} ${formatTimeDisplay(night.midnight.printed, clock)}`,
    );
    lines.push(
      `  ${style.dim('Last 1/3  ')} ${formatTimeDisplay(night.lastThird.printed, clock)}`,
    );
  }

  if (nextInfo && nextInfo.nextDate !== day.date) {
    lines.push('');
    lines.push(
      `${style.green('▶')} Next: ${style.bold(PRAYER_LABELS[nextInfo.next])} ${nextInfo.nextDate < day.date ? 'tonight' : 'tomorrow'} at ${style.bold(formatTimeDisplay(nextInfo.nextTime.printed, clock))} (${formatDuration(nextInfo.msUntil, includeSeconds)})`,
    );
  }

  lines.push('');
  const statusLine = `Status: ${statusDescription(day)}`;
  if (hijri) lines.push(style.dim(`Hijri: ${hijriBasis(hijri)}`));
  lines.push(
    day.status === 'certified'
      ? style.dim(statusLine)
      : style.yellow(statusLine),
  );

  return lines.join('\n');
}

export function formatDayPlain(day: ResolvedDay, clock: ClockFormat): string {
  if (!day.times) return '';
  return PRAYER_KEYS.map(k => `${PRAYER_LABELS[k]}\t${formatTimeDisplay(day.times![k].printed, clock)}`).join('\n');
}

export function formatRangeTable(opts: {
  days: ResolvedDay[];
  clock: ClockFormat;
  style: Style;
  todayIso?: string;
}): string {
  const { days, clock, style, todayIso } = opts;
  if (days.length === 0) return '';
  const first = days[0]!;
  const colW = clock === '12h' ? 9 : 6;
  const header = [
    'Date'.padEnd(12),
    ...PRAYER_KEYS.map(k => PRAYER_LABELS[k].padEnd(colW)),
  ].join(' ');
  const lines: string[] = [
    `${style.bold(placeTitle(first))}  ${style.dim(`${first.authorityLabel} · ${first.clock.label}`)}`,
    '',
    style.bold(header),
    style.dim('─'.repeat(header.length)),
  ];

  for (const d of days) {
    const isToday = todayIso && d.date === todayIso;
    const prefix = isToday ? '▶ ' : '  ';
    const cells = d.times
      ? PRAYER_KEYS.map(k => formatTimeDisplay(d.times![k].printed, clock).padEnd(colW))
      : PRAYER_KEYS.map(() => '—'.padEnd(colW));
    const row = `${prefix}${d.date} ${cells.join(' ')}`;
    lines.push(isToday ? style.green(style.bold(row)) : row);
  }

  return lines.join('\n');
}
