import { spawn } from 'node:child_process';
import { PRAYER_KEYS, type PrayerKey } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { hijriDateFor } from '../engine/hijri.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  PRAYER_LABELS,
  computeNextPrayer,
  computeNightThirds,
  type ResolvedDay,
} from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { formatDayView } from '../format/table.js';

export interface WatchOptions {
  onPrayer?: string;
  notify: boolean;
  night: boolean;
  extra: boolean;
  style: Style;
}

export function triggerDesktopNotification(title: string, body: string): void {
  if (process.platform === 'darwin') {
    const script = `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`;
    spawn('osascript', ['-e', script], { stdio: 'ignore', detached: true }).unref();
  } else if (process.platform === 'linux') {
    spawn('notify-send', [title, body], { stdio: 'ignore', detached: true }).unref();
  } else if (process.platform === 'win32') {
    const ps = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null`;
    spawn('powershell', ['-NoProfile', '-Command', `${ps}; Write-Host ${JSON.stringify(`${title}: ${body}`)}`], {
      stdio: 'ignore',
      detached: true,
    }).unref();
  }
}

export function triggerPrayerHook(
  command: string,
  meta: { prayer: PrayerKey; label: string; time: string; place: string; date: string },
): void {
  spawn(command, {
    shell: true,
    stdio: 'ignore',
    detached: true,
    env: {
      ...process.env,
      MIHRAB_PRAYER: meta.prayer,
      MIHRAB_PRAYER_LABEL: meta.label,
      MIHRAB_TIME: meta.time,
      MIHRAB_PLACE: meta.place,
      MIHRAB_DATE: meta.date,
    },
  }).unref();
}

export function findReachedPrayer(
  day: ResolvedDay,
  nowMs: number,
  fired: Set<string>,
): { key: PrayerKey; printed: string } | null {
  if (!day.times) return null;
  for (const key of PRAYER_KEYS) {
    if (key === 'sunrise') continue;
    const t = day.times[key];
    const diff = nowMs - t.instant.getTime();
    const fireId = `${day.date}:${key}`;
    // Fire within a 30-second window after the prayer minute begins, at most once.
    if (diff >= 0 && diff < 30_000 && !fired.has(fireId)) {
      fired.add(fireId);
      return { key, printed: t.printed };
    }
  }
  return null;
}

export async function runWatch(cfg: MihrabConfig, opts: WatchOptions): Promise<void> {
  const loc = await resolveLocation(cfg);
  const clock = cfg.clock ?? '24h';
  const fired = new Set<string>();
  const isTTY = Boolean(process.stdout.isTTY);

  // Mark any prayers that already passed before watch started so we don't fire retroactively.
  const startNow = new Date();
  const initialInfo = computeNextPrayer(loc, cfg.asr, startNow);
  if (initialInfo.today.times) {
    for (const k of PRAYER_KEYS) {
      if (initialInfo.today.times[k].instant.getTime() <= startNow.getTime()) {
        fired.add(`${initialInfo.today.date}:${k}`);
      }
    }
  }

  const render = () => {
    const now = new Date();
    const nextInfo = computeNextPrayer(loc, cfg.asr, now);
    const hijri = hijriDateFor(nextInfo.today.date, cfg.hijriOffset ?? 0);
    const night = opts.night ? computeNightThirds(loc, nextInfo.today, cfg.asr) : null;

    const reached = findReachedPrayer(nextInfo.today, now.getTime(), fired);
    if (reached) {
      const label = PRAYER_LABELS[reached.key];
      if (opts.notify) {
        triggerDesktopNotification(`Mihrab — ${label}`, `${label} time (${reached.printed}) in ${nextInfo.today.placeName}`);
      }
      if (opts.onPrayer) {
        triggerPrayerHook(opts.onPrayer, {
          prayer: reached.key,
          label,
          time: reached.printed,
          place: nextInfo.today.placeName,
          date: nextInfo.today.date,
        });
      }
    }

    const view = formatDayView({
      day: nextInfo.today,
      clock,
      style: opts.style,
      hijri,
      nextInfo,
      night,
      showExtra: opts.extra || Boolean(nextInfo.today.extra),
      includeSeconds: true,
    });

    if (isTTY) {
      process.stdout.write('\x1b[2J\x1b[H');
    }
    process.stdout.write(`${view}\n\n${opts.style.dim('Press Ctrl+C to exit.')}\n`);
  };

  if (isTTY) {
    process.stdout.write('\x1b[?25l'); // Hide cursor
  }

  render();
  const timer = setInterval(render, 1000);

  await new Promise<void>(resolve => {
    const cleanup = () => {
      clearInterval(timer);
      if (isTTY) {
        process.stdout.write('\x1b[?25h\n');
      }
      resolve();
    };
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  });
}
