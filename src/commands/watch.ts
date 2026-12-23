import { spawn } from 'node:child_process';
import { PRAYER_KEYS, type PrayerKey } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { hijriChoiceFor, hijriDateFor } from '../engine/hijri.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  PRAYER_LABELS,
  computeNextPrayer,
  currentNight,
  eventsAround,
  formatTimeDisplay,
  type PrayerEvent,
} from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { formatDayView } from '../format/table.js';

export interface WatchOptions {
  onPrayer?: string;
  notify: boolean;
  beforeMinutes?: number;
  prayers?: readonly PrayerKey[];
  night: boolean;
  extra: boolean;
  style: Style;
}

const WINDOWS_TOAST = [
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
  '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null',
  '$xml = New-Object Windows.Data.Xml.Dom.XmlDocument',
  '$xml.LoadXml($env:MIHRAB_TOAST)',
  // PowerShell's own app id: a toast needs one that is registered, and this one always is.
  "$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'",
  '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification $xml))',
].join('; ');

const xmlText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The program that shows a notification here, or null where there is none. */
export function notificationCommand(
  title: string,
  body: string,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[]; env?: Record<string, string> } | null {
  if (platform === 'darwin') {
    return {
      command: 'osascript',
      args: ['-e', `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`],
    };
  }
  if (platform === 'linux') return { command: 'notify-send', args: ['--', title, body] };
  if (platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_TOAST],
      // Handed over as a variable, so that nothing in a place's name is ever read as a command.
      env: {
        MIHRAB_TOAST: `<toast><visual><binding template="ToastGeneric"><text>${xmlText(title)}</text><text>${xmlText(body)}</text></binding></visual></toast>`,
      },
    };
  }
  return null;
}

let saidNoNotifier = false;

export function triggerDesktopNotification(title: string, body: string): void {
  const n = notificationCommand(title, body);
  if (!n) return;
  const child = spawn(n.command, n.args, {
    stdio: 'ignore',
    detached: process.platform !== 'win32', // there, detached is a console window of its own
    windowsHide: true,
    env: { ...process.env, ...n.env },
  });
  // A computer without the program: said once, and the countdown goes on. Unheard, it ended the watch.
  child.on('error', err => {
    if (!saidNoNotifier) process.stderr.write(`mihrab: could not show a notification (${n.command}: ${err.message})\n`);
    saidNoNotifier = true;
  });
  child.unref();
}

export function triggerPrayerHook(
  command: string,
  meta: { prayer: PrayerKey; label: string; time: string; place: string; date: string; beforeMinutes?: number },
): void {
  const child = spawn(command, {
    shell: true,
    stdio: 'ignore',
    detached: process.platform !== 'win32',
    windowsHide: true,
    env: {
      ...process.env,
      MIHRAB_PRAYER: meta.prayer,
      MIHRAB_PRAYER_LABEL: meta.label,
      MIHRAB_TIME: meta.time,
      MIHRAB_PLACE: meta.place,
      MIHRAB_DATE: meta.date,
      MIHRAB_BEFORE_MINUTES: String(meta.beforeMinutes ?? 0),
    },
  });
  child.on('error', err => process.stderr.write(`mihrab: --on-prayer could not run: ${err.message}\n`));
  child.unref();
}

const DEFAULT_WATCH_PRAYERS: readonly PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export interface ReachedOptions {
  beforeMinutes?: number;
  prayers?: readonly PrayerKey[];
}

const fireId = (e: PrayerEvent, beforeMinutes: number) => `${e.date}:${e.key}:${beforeMinutes}`;

/**
 * The prayer whose moment (or, with `beforeMinutes`, whose reminder) has just
 * come, once each. Asked of the days around now (`eventsAround`): an ʿIshāʾ
 * after midnight is yesterday's, and a reminder for an early Fajr may be due
 * the evening before.
 */
export function findReachedPrayer(
  events: readonly PrayerEvent[],
  nowMs: number,
  fired: Set<string>,
  opts: ReachedOptions = {},
): { key: PrayerKey; printed: string; date: string } | null {
  const beforeMinutes = Math.max(0, opts.beforeMinutes ?? 0);
  const allowed = opts.prayers ?? DEFAULT_WATCH_PRAYERS;
  for (const e of events) {
    if (!allowed.includes(e.key)) continue;
    const since = nowMs - (e.time.instant.getTime() - beforeMinutes * 60_000);
    // Within 30 seconds of the moment: a computer that slept through it is not told late.
    if (since < 0 || since >= 30_000 || fired.has(fireId(e, beforeMinutes))) continue;
    fired.add(fireId(e, beforeMinutes));
    return { key: e.key, printed: e.time.printed, date: e.date };
  }
  return null;
}

/** What had already come when watching began, so that nothing is announced late. */
export function alreadyReached(events: readonly PrayerEvent[], nowMs: number, beforeMinutes = 0): Set<string> {
  return new Set(
    events
      .filter(e => e.time.instant.getTime() - beforeMinutes * 60_000 <= nowMs)
      .map(e => fireId(e, beforeMinutes)),
  );
}

/** What an alert says: "Maghrib time (14:56) in Stockholm", or "Maghrib in 10 min …". */
export function reachedMessage(label: string, printed: string, place: string, beforeMinutes: number): string {
  return beforeMinutes > 0
    ? `${label} in ${beforeMinutes} min (${printed}) in ${place}`
    : `${label} time (${printed}) in ${place}`;
}

export async function runWatch(cfg: MihrabConfig, opts: WatchOptions): Promise<void> {
  const loc = await resolveLocation(cfg);
  const clock = cfg.clock ?? '24h';
  const isTTY = Boolean(process.stdout.isTTY);
  const beforeMinutes = Math.max(0, opts.beforeMinutes ?? 0);
  const start = new Date();
  const fired = alreadyReached(eventsAround(loc, cfg.asr, start), start.getTime(), beforeMinutes);
  let shown = '';

  const render = () => {
    const now = new Date();
    const nextInfo = computeNextPrayer(loc, cfg.asr, now);
    const hijri = hijriDateFor(nextInfo.today.date, hijriChoiceFor(loc, cfg));
    const night = opts.night ? currentNight(loc, cfg.asr, now) : null;

    const reached = findReachedPrayer(eventsAround(loc, cfg.asr, now), now.getTime(), fired, {
      beforeMinutes,
      prayers: opts.prayers,
    });
    if (reached) {
      const label = PRAYER_LABELS[reached.key];
      const printed = formatTimeDisplay(reached.printed, clock);
      if (opts.notify) {
        triggerDesktopNotification(
          `Mihrab — ${label}`,
          reachedMessage(label, printed, nextInfo.today.placeName, beforeMinutes),
        );
      }
      if (opts.onPrayer) {
        triggerPrayerHook(opts.onPrayer, {
          prayer: reached.key,
          label,
          time: reached.printed,
          place: nextInfo.today.placeName,
          date: reached.date,
          beforeMinutes,
        });
      }
    }

    // Into a log or a pipe, once for each prayer that comes next, and not a screenful a second.
    const showing = `${nextInfo.nextDate}:${nextInfo.next}`;
    if (!isTTY && showing === shown) return;
    shown = showing;

    const view = formatDayView({
      day: nextInfo.today,
      clock,
      style: opts.style,
      hijri,
      nextInfo,
      night,
      showExtra: opts.extra || Boolean(nextInfo.today.extra),
      includeSeconds: isTTY,
    });

    if (isTTY) {
      process.stdout.write('\x1b[2J\x1b[H');
    }
    process.stdout.write(isTTY ? `${view}\n\n${opts.style.dim('Press Ctrl+C to exit.')}\n` : `${view}\n\n`);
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
