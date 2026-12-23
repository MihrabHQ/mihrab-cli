import crypto from 'node:crypto';
import type { PrayerKey } from 'mihrab-methods/core';
import type { MihrabConfig } from '../config.js';
import { resolveLocation } from '../engine/resolver.js';
import { addDays, computeRange, todayForLocation } from '../engine/schedule.js';
import type { Style } from '../format/ansi.js';
import { DEFAULT_ICS_PRAYERS, formatIcs } from '../format/ics.js';
import { failureReason, type DeliveryFailure } from './webhook.js';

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
  /** Why the first event that failed did. */
  error: string | null;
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

  const total = days.filter(d => d.times).length * prayers.length;
  let uploaded = 0;
  let failed = 0;
  let error: string | null = null;

  upload: for (const day of days) {
    if (!day.times) continue;
    for (const key of prayers) {
      const ics = formatIcs({
        days: [day],
        prayers: [key],
        alarmMinutes: opts.alarmMinutes,
        durationMinutes: opts.durationMinutes,
        busy: opts.busy,
        now,
        stored: true,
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
          signal: AbortSignal.timeout(20_000),
        });
        if (res.ok) {
          uploaded++;
          continue;
        }
        error ??= `HTTP ${res.status}${await serverMessage(res)}`;
      } catch (err) {
        error ??= failureReason(err);
      }
      failed++;
      // Nothing got through and three were refused: the address or the password is wrong, not the event.
      if (uploaded === 0 && failed >= 3) break upload;
    }
  }

  const result: CaldavSyncResult = { from: todayIso, to: toIso, total, uploaded, failed, error };
  const output = opts.json
    ? JSON.stringify(result, null, 2)
    : `${failed > 0 ? opts.style.yellow('CalDAV sync') : opts.style.green('CalDAV sync')}: uploaded ${uploaded}/${total} events (${todayIso}..${toIso})${failed > 0 ? opts.style.yellow(` — ${uploaded === 0 && failed < total ? 'stopped' : `${failed} failed`}: ${error}`) : ''}`;

  return { result, output };
}

/** What a CalDAV server says was wrong (`<s:message>`), for the person who has to put it right. */
async function serverMessage(res: Response): Promise<string> {
  const body = await res.text().catch(() => '');
  const said = /<(?:\w+:)?message>([^<]{1,300})</.exec(body)?.[1]?.trim();
  return said ? ` (${said})` : '';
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
 *
 * What a bot SENDS is signed in `X-Nextcloud-Talk-Bot-Random` and `-Signature`;
 * the same names without `Bot` are on what the server sends to a bot.
 */
export async function sendNextcloudTalkMessage(opts: NextcloudTalkOptions): Promise<DeliveryFailure> {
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
        'X-Nextcloud-Talk-Bot-Random': random,
        'X-Nextcloud-Talk-Bot-Signature': signature,
      },
      body: JSON.stringify({ message: opts.message }),
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch (err) {
    return failureReason(err);
  }
}
