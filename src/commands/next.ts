import type { MihrabConfig } from '../config.js';
import { hijriChoiceFor, hijriDateFor } from '../engine/hijri.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  PRAYER_LABELS,
  computeNextPrayer,
  formatDuration,
  formatTimeDisplay,
} from '../engine/schedule.js';
import { formatNextTemplate } from '../format/template.js';
import { formatWaybar } from '../format/waybar.js';

export interface NextOptions {
  format?: string;
  waybar: boolean;
  tmux: boolean;
  polybar: boolean;
  json: boolean;
  plain: boolean;
  now?: Date;
}

export async function runNext(cfg: MihrabConfig, opts: NextOptions): Promise<string> {
  const loc = await resolveLocation(cfg);
  const now = opts.now ?? new Date();
  const info = computeNextPrayer(loc, cfg.asr, now);
  const clock = cfg.clock ?? '24h';
  const hijri = hijriDateFor(info.today.date, hijriChoiceFor(loc, cfg));

  if (opts.waybar) {
    return JSON.stringify(formatWaybar(info, clock, hijri));
  }

  if (opts.json) {
    return JSON.stringify(
      {
        next: info.next,
        label: PRAYER_LABELS[info.next],
        time: formatTimeDisplay(info.nextTime.printed, clock),
        printed24h: info.nextTime.printed,
        iso: info.nextTime.instant.toISOString(),
        date: info.nextDate,
        minutesUntil: info.minutesUntil,
        prev: info.prev,
        prevTime: info.prevTime ? formatTimeDisplay(info.prevTime.printed, clock) : null,
        current: info.current,
        currentLabel: info.current ? PRAYER_LABELS[info.current] : null,
        place: info.today.placeName,
        country: info.today.country,
        authority: info.today.authority,
        fallbackMethod: info.today.fallbackMethod,
        status: info.today.status,
      },
      null,
      2,
    );
  }

  if (opts.format) {
    return formatNextTemplate(opts.format, info, clock, hijri);
  }

  const label = PRAYER_LABELS[info.next];
  const timeStr = formatTimeDisplay(info.nextTime.printed, clock);
  const dur = formatDuration(info.msUntil, false);

  if (opts.tmux || opts.polybar) {
    return `${label} ${timeStr} (${dur})`;
  }

  if (opts.plain) {
    return `${label}\t${timeStr}\t${info.minutesUntil}`;
  }

  return `${label} in ${dur} (${timeStr})`;
}
