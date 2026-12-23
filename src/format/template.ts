import type { ClockFormat } from '../config.js';
import type { HijriDate } from '../engine/hijri.js';
import {
  PRAYER_LABELS,
  formatDuration,
  formatTimeDisplay,
  type NextPrayerInfo,
} from '../engine/schedule.js';

export function formatNextTemplate(
  template: string,
  info: NextPrayerInfo,
  clock: ClockFormat,
  hijri: HijriDate | null,
): string {
  const replacements: Record<string, string> = {
    '{next}': PRAYER_LABELS[info.next],
    '{next_key}': info.next,
    '{time}': formatTimeDisplay(info.nextTime.printed, clock),
    '{in}': formatDuration(info.msUntil, false),
    '{in_hms}': formatDuration(info.msUntil, true),
    '{minutes}': String(info.minutesUntil),
    '{prev}': info.prev ? PRAYER_LABELS[info.prev] : '',
    '{prev_time}': info.prevTime ? formatTimeDisplay(info.prevTime.printed, clock) : '',
    '{current}': info.current ? PRAYER_LABELS[info.current] : '',
    '{current_key}': info.current ?? '',
    '{place}': info.today.placeName,
    '{country}': info.today.country ?? '',
    '{authority}': info.today.authority ?? info.today.fallbackMethod ?? '',
    '{date}': info.today.date,
    '{hijri}': hijri?.formatted ?? '',
  };

  return template.replace(/\{[a-z_]+\}/g, token => replacements[token] ?? token);
}
