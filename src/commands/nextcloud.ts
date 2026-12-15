import crypto from 'node:crypto';
import type { PrayerKey } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { resolveLocation } from '../engine/resolver.js';
import { addDays, computeRange, todayForLocation } from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { DEFAULT_ICS_PRAYERS, formatIcs } from '../format/ics.js';

export interface CaldavSyncOptions {
  url: string;
  username: string;
  password: string;
  days?: number;
  alarmMinutes?: number;
  durationMinutes?: number;
  busy?: boolean;
  prayers?: readonly PrayerKey[];
  json: boolean;
  style: Style;
  fetchFn?: typeof fetch;
  now?: Date;
}

export interface CaldavSyncResult {
  from: string;
  to: string;
  total: number;
  uploaded: number;
  failed: number;
}

export async function runCaldavSync(
  cfg: MihrabConfig,
  opts: CaldavSyncOptions,
): Promise<{ result: CaldavSyncResult; output: string }> {
  if (!opts.url || !opts.username || !opts.password) {
    throw new Error(
      'CalDAV sync requires --caldav-url, --caldav-user, and --caldav-pass (or MIHRAB_CALDAV_URL / _USER / _PASS).',
    );
  }
  const loc = await resolveLocation(cfg);
  const now = opts.now ?? new Date();
  const todayIso = todayForLocation(loc, now);
  const daysCount = Math.min(365, Math.max(1, opts.days ?? 30));
  const toIso = addDays(todayIso, daysCount - 1);
  const days = computeRange(loc, todayIso, toIso, cfg.asr);
  const prayers = opts.prayers ?? DEFAULT_ICS_PRAYERS;
  const baseUrl = opts.url.replace(/\/+$/, '');
  const auth = `Basic ${Buffer.from(`${opts.username}:${opts.password}`, 'utf8').toString('base64')}`;
  const fetchFn = opts.fetchFn ?? fetch;

  let total = 0;
  let uploaded = 0;
  let failed = 0;

  for (const day of days) {
    if (!day.times) continue;
    for (const key of prayers) {
      total++;
      const ics = formatIcs({
        days: [day],
        prayers: [key],
        alarmMinutes: opts.alarmMinutes,
        durationMinutes: opts.durationMinutes,
        busy: opts.busy,
        now,
      });
      const eventUrl = `${baseUrl}/mihrab-${day.date}-${key}.ics`;
      try {
        const res = await fetchFn(eventUrl, {
          method: 'PUT',
          headers: {
            Authorization: auth,
            'Content-Type': 'text/calendar; charset=utf-8',
          },
          body: ics,
        });
        if (res.ok || res.status === 201 || res.status === 204) {
          uploaded++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }
  }

  const result: CaldavSyncResult = { from: todayIso, to: toIso, total, uploaded, failed };
  const output = opts.json
    ? JSON.stringify(result, null, 2)
    : `${opts.style.green('CalDAV sync')}: uploaded ${uploaded}/${total} events (${todayIso}..${toIso})${failed > 0 ? opts.style.yellow(` — ${failed} failed`) : ''}`;

  return { result, output };
}

export interface NextcloudTalkOptions {
  url: string;
  secret: string;
  message: string;
  randomHex?: string;
  fetchFn?: typeof fetch;
}

/**
 * Sends a signed message to a Nextcloud Talk Bot endpoint
 * (`POST .../ocs/v2.php/apps/spreed/api/v1/bot/<token>/message`).
 */
export async function sendNextcloudTalkMessage(opts: NextcloudTalkOptions): Promise<boolean> {
  const random = opts.randomHex ?? crypto.randomBytes(32).toString('hex');
  const signature = crypto
    .createHmac('sha256', opts.secret)
    .update(random + opts.message)
    .digest('hex');
  const fetchFn = opts.fetchFn ?? fetch;

  try {
    const res = await fetchFn(opts.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'OCS-APIRequest': 'true',
        'X-Nextcloud-Talk-Random': random,
        'X-Nextcloud-Talk-Signature': signature,
      },
      body: JSON.stringify({ message: opts.message }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
