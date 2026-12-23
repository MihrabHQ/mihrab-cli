import { PRAYER_KEYS } from 'mihrab-methods/core';
import type { ClockFormat } from '../config.js';
import type { HijriDate } from '../engine/hijri.js';
import {
  PRAYER_LABELS,
  formatDuration,
  formatTimeDisplay,
  placeTitle,
  type NextPrayerInfo,
} from '../engine/schedule.js';

export interface WaybarPayload {
  text: string;
  tooltip: string;
  class: 'normal' | 'soon' | 'now';
  alt: string;
}

export function formatWaybar(
  info: NextPrayerInfo,
  clock: ClockFormat,
  hijri: HijriDate | null,
): WaybarPayload {
  const nextLabel = PRAYER_LABELS[info.next];
  const nextTime = formatTimeDisplay(info.nextTime.printed, clock);
  const dur = formatDuration(info.msUntil, false);

  const cls: WaybarPayload['class'] =
    info.minutesUntil <= 1 ? 'now' : info.minutesUntil <= 15 ? 'soon' : 'normal';

  const tooltipLines: string[] = [
    `${placeTitle(info.today)} — ${info.today.date}${hijri ? ` (${hijri.formatted})` : ''}`,
  ];
  if (info.today.times) {
    for (const k of PRAYER_KEYS) {
      const marker = k === info.next && info.nextDate === info.today.date ? '▶ ' : '  ';
      tooltipLines.push(
        `${marker}${PRAYER_LABELS[k].padEnd(8)} ${formatTimeDisplay(info.today.times[k].printed, clock)}`,
      );
    }
  }
  tooltipLines.push(info.today.authorityLabel);

  return {
    text: `${nextLabel} ${nextTime} (${dur})`,
    tooltip: tooltipLines.join('\n'),
    class: cls,
    alt: info.next,
  };
}
