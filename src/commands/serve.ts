import http from 'node:http';
import { PRAYER_KEYS, type AsrChoice, type Authority, type PrayerKey } from 'mihrab-methods/core';
import type { ClockFormat, FallbackMethodId, MihrabConfig } from '../config.js';
import { findRamadanSpan, hijriDateFor } from '../engine/hijri.js';
import { buildHaState } from '../engine/haState.js';
import { computeQibla } from '../engine/qibla.js';
import { resolveLocation } from '../engine/resolver.js';
import {
  PRAYER_LABELS,
  addDays,
  computeDay,
  computeNextPrayer,
  computeNightThirds,
  computeRange,
  formatDuration,
  formatTimeDisplay,
  isValidIsoDate,
  todayForLocation,
} from '../engine/schedule.js';
import { createStyle } from '../format/ansi.js';
import { formatCsv } from '../format/csv.js';
import { formatHtmlDashboard } from '../format/html.js';
import { formatIcs } from '../format/ics.js';
import { formatRssFeed } from '../format/rss.js';
import { startMqttBridge } from './mqtt.js';
import { runCaldavSync, sendNextcloudTalkMessage } from './nextcloud.js';
import { parsePrayersArg } from './range.js';
import { handleSubsonicRequest, type SubsonicOptions } from './subsonic.js';
import { runSync } from './sync.js';
import { findReachedPrayer } from './watch.js';

export interface ServeOptions {
  host: string;
  port: number;
  title?: string;
  baseUrl?: string;
  cors: boolean;
  webhookUrl?: string;
  beforeMinutes?: number;
  prayers?: readonly PrayerKey[];
  autoSync?: boolean;
  mqttUrl?: string;
  mqttUser?: string;
  mqttPass?: string;
  mqttPrefix?: string;
  talkUrl?: string;
  talkSecret?: string;
  caldavUrl?: string;
  caldavUser?: string;
  caldavPass?: string;
  subsonic?: SubsonicOptions;
  version: string;
  now?: () => Date;
}

export interface WebhookPayload {
  event: 'prayer';
  title: string;
  prayer: PrayerKey;
  label: string;
  time: string;
  date: string;
  place: string;
  authority: Authority | null;
  beforeMinutes: number;
  message: string;
}

export async function sendPrayerWebhook(
  url: string,
  payload: WebhookPayload,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Title': `${payload.title} — ${payload.label}`,
      },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function resolvePublicBaseUrl(
  req: http.IncomingMessage,
  fallbackHost: string,
  fallbackPort: number,
  explicitBaseUrl?: string,
): string {
  if (explicitBaseUrl) {
    return explicitBaseUrl.replace(/\/+$/, '');
  }
  const fwdProto = req.headers['x-forwarded-proto'];
  const protoRaw = Array.isArray(fwdProto) ? fwdProto[0] : fwdProto;
  const proto = protoRaw ? protoRaw.split(',')[0]!.trim().toLowerCase() : 'http';
  const safeProto = proto === 'https' ? 'https' : 'http';

  const fwdHost = req.headers['x-forwarded-host'];
  const hostRaw = (Array.isArray(fwdHost) ? fwdHost[0] : fwdHost) || req.headers.host || `${fallbackHost}:${fallbackPort}`;
  const host = hostRaw.split(',')[0]!.trim();
  return `${safeProto}://${host}`;
}

function applyQueryOverrides(base: MihrabConfig, params: URLSearchParams): MihrabConfig {
  const cfg: MihrabConfig = { ...base };
  const city = params.get('city');
  const placeId = params.get('placeId') ?? params.get('place');
  const lat = params.get('lat');
  const lon = params.get('lon');
  const authority = params.get('authority');
  const method = params.get('method');
  const asr = params.get('asr');
  const clock = params.get('clock');
  const tz = params.get('tz');

  if (placeId) {
    cfg.placeId = placeId;
  } else if (lat !== null && lon !== null) {
    const latNum = Number(lat);
    const lonNum = Number(lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
      throw new Error('Invalid lat/lon query parameters.');
    }
    cfg.lat = latNum;
    cfg.lon = lonNum;
    delete cfg.placeId;
    if (!authority) delete cfg.authority;
    if (city) cfg.city = city;
    else delete cfg.city;
  } else if (city) {
    cfg.city = city;
    delete cfg.placeId;
    delete cfg.lat;
    delete cfg.lon;
  }

  if (authority) cfg.authority = authority.toLowerCase() as Authority;
  if (method) {
    cfg.method = method.toLowerCase() as FallbackMethodId;
    if (!authority) delete cfg.authority;
  }
  if (asr === 'shafi' || asr === 'shafii') cfg.asr = 'shafii' as AsrChoice;
  else if (asr === 'hanafi') cfg.asr = 'hanafi' as AsrChoice;
  else if (asr === 'printed') cfg.asr = 'printed' as AsrChoice;
  if (clock === '12h' || clock === '24h') cfg.clock = clock as ClockFormat;
  if (tz) cfg.tz = tz;

  return cfg;
}

function send(
  res: http.ServerResponse,
  status: number,
  contentType: string,
  body: string,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(res.req?.method === 'HEAD' ? undefined : body);
}

export function createMihrabServer(baseCfg: MihrabConfig, opts: ServeOptions): http.Server {
  const title = opts.title || 'Mihrab';
  const getNow = opts.now ?? (() => new Date());

  return http.createServer(async (req, res) => {
    const corsHeaders: Record<string, string> = opts.cors
      ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' }
      : {};

    if (req.method === 'OPTIONS') {
      send(res, 204, 'text/plain; charset=utf-8', '', corsHeaders);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'application/json; charset=utf-8', JSON.stringify({ error: 'Method not allowed' }), corsHeaders);
      return;
    }

    try {
      const publicBaseUrl = resolvePublicBaseUrl(req, opts.host, opts.port, opts.baseUrl);
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const params = url.searchParams;

      if (pathname.startsWith('/rest/')) {
        await handleSubsonicRequest(
          req,
          res,
          pathname,
          params,
          { ...(opts.subsonic ?? { enabled: false }), version: opts.version },
          corsHeaders,
        );
        return;
      }
      const cfg = applyQueryOverrides(baseCfg, params);
      const clock = cfg.clock ?? '24h';
      const now = getNow();

      const loc = await resolveLocation(cfg);
      const todayIso = todayForLocation(loc, now);

      if (pathname === '/health') {
        const day = computeDay(loc, todayIso, cfg.asr);
        send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({
            ok: true,
            version: opts.version,
            place: day.placeName,
            authority: day.authority,
            fallbackMethod: day.fallbackMethod,
            status: day.status,
          }),
          corsHeaders,
        );
        return;
      }

      if (pathname === '/') {
        const day = computeDay(loc, todayIso, cfg.asr);
        const hijri = hijriDateFor(day.date, cfg.hijriOffset ?? 0);
        const nextInfo = day.times ? computeNextPrayer(loc, cfg.asr, now) : null;
        const night = computeNightThirds(loc, day, cfg.asr);
        const qibla = computeQibla(day.lat, day.lon);
        const html = formatHtmlDashboard({
          title,
          day,
          nextInfo,
          hijri,
          night,
          qibla,
          clock,
          compact: params.get('compact') === '1' || params.get('compact') === 'true',
        });
        send(res, 200, 'text/html; charset=utf-8', html, corsHeaders);
        return;
      }

      if (pathname === '/api/today' || pathname.startsWith('/api/day/')) {
        const dateParam = pathname === '/api/today' ? todayIso : pathname.slice('/api/day/'.length);
        if (!isValidIsoDate(dateParam)) {
          send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: `Invalid date "${dateParam}"` }), corsHeaders);
          return;
        }
        const day = computeDay(loc, dateParam, cfg.asr);
        const hijri = hijriDateFor(day.date, cfg.hijriOffset ?? 0);
        const night = computeNightThirds(loc, day, cfg.asr);
        const nextInfo = dateParam === todayIso && day.times ? computeNextPrayer(loc, cfg.asr, now) : null;
        send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({
            title,
            date: day.date,
            hijri: hijri?.formatted ?? null,
            place: { name: day.placeName, id: day.placeId, lat: day.lat, lon: day.lon },
            source: {
              kind: day.sourceKind,
              authority: day.authority,
              fallbackMethod: day.fallbackMethod,
              label: day.authorityLabel,
              status: day.status,
              certifiedFrom: day.certifiedFrom,
              certifiedUntil: day.certifiedUntil,
            },
            clock: day.clock,
            times: day.times
              ? Object.fromEntries(
                  PRAYER_KEYS.map(k => [
                    k,
                    {
                      printed: formatTimeDisplay(day.times![k].printed, clock),
                      printed24h: day.times![k].printed,
                      iso: day.times![k].instant.toISOString(),
                      basis: day.times![k].basis,
                    },
                  ]),
                )
              : null,
            night: night
              ? {
                  midnight: { printed: formatTimeDisplay(night.midnight.printed, clock), iso: night.midnight.instant.toISOString() },
                  lastThird: { printed: formatTimeDisplay(night.lastThird.printed, clock), iso: night.lastThird.instant.toISOString() },
                }
              : null,
            next: nextInfo
              ? {
                  prayer: nextInfo.next,
                  label: PRAYER_LABELS[nextInfo.next],
                  current: nextInfo.current,
                  currentLabel: nextInfo.current ? PRAYER_LABELS[nextInfo.current] : null,
                  printed: formatTimeDisplay(nextInfo.nextTime.printed, clock),
                  iso: nextInfo.nextTime.instant.toISOString(),
                  minutesUntil: nextInfo.minutesUntil,
                }
              : null,
          }),
          corsHeaders,
        );
        return;
      }

      if (pathname === '/api/next') {
        const info = computeNextPrayer(loc, cfg.asr, now);
        send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({
            title,
            next: info.next,
            label: PRAYER_LABELS[info.next],
            current: info.current,
            currentLabel: info.current ? PRAYER_LABELS[info.current] : null,
            time: formatTimeDisplay(info.nextTime.printed, clock),
            printed24h: info.nextTime.printed,
            iso: info.nextTime.instant.toISOString(),
            date: info.nextDate,
            minutesUntil: info.minutesUntil,
            in: formatDuration(info.msUntil),
            prev: info.prev,
            place: info.today.placeName,
            authority: info.today.authority,
            fallbackMethod: info.today.fallbackMethod,
            status: info.today.status,
          }),
          corsHeaders,
        );
        return;
      }

      if (pathname === '/api/ha') {
        const state = buildHaState(loc, cfg, now);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(state), corsHeaders);
        return;
      }

      if (pathname === '/api/week' || pathname === '/api/month') {
        let fromIso: string;
        let toIso: string;
        if (pathname === '/api/week') {
          fromIso = todayIso;
          toIso = addDays(todayIso, 6);
        } else {
          const ym = params.get('month') ?? todayIso.slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(ym)) {
            send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: `Invalid month "${ym}"` }), corsHeaders);
            return;
          }
          const [y, m] = ym.split('-').map(Number) as [number, number];
          const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
          fromIso = `${y}-${String(m).padStart(2, '0')}-01`;
          toIso = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        }
        const days = computeRange(loc, fromIso, toIso, cfg.asr);
        if (params.get('format') === 'csv') {
          send(res, 200, 'text/csv; charset=utf-8', formatCsv(days, clock), corsHeaders);
          return;
        }
        send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({
            title,
            place: days[0]?.placeName ?? null,
            from: fromIso,
            to: toIso,
            days: days.map(d => ({
              date: d.date,
              status: d.status,
              times: d.times ? Object.fromEntries(PRAYER_KEYS.map(k => [k, d.times![k].printed])) : null,
            })),
          }),
          corsHeaders,
        );
        return;
      }

      if (pathname === '/api/ramadan') {
        const yearParam = params.get('year');
        const yearNum = yearParam !== null ? Number(yearParam) : undefined;
        if (yearNum !== undefined && !Number.isInteger(yearNum)) {
          send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: `Invalid year "${yearParam}"` }), corsHeaders);
          return;
        }
        const span = findRamadanSpan(yearNum, todayIso, cfg.hijriOffset ?? 0);
        const days = computeRange(loc, span.from, span.to, cfg.asr);
        send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({
            title,
            hijriYear: span.hijriYear,
            from: span.from,
            to: span.to,
            daysCount: span.days,
            place: days[0]?.placeName ?? null,
            days: days.map((d, i) => ({
              ramadanDay: i + 1,
              date: d.date,
              status: d.status,
              suhoor: d.times?.fajr.printed ?? null,
              iftar: d.times?.maghrib.printed ?? null,
              fastDuration: d.times
                ? formatDuration(d.times.maghrib.instant.getTime() - d.times.fajr.instant.getTime())
                : null,
            })),
          }),
          corsHeaders,
        );
        return;
      }

      if (pathname === '/api/qibla') {
        const lat = loc.kind === 'authority' ? loc.place.lat : loc.lat;
        const lon = loc.kind === 'authority' ? loc.place.lon : loc.lon;
        const place = loc.kind === 'authority' ? loc.place.name : loc.placeName;
        const q = computeQibla(lat, lon);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ place, ...q }), corsHeaders);
        return;
      }

      if (pathname === '/calendar.ics') {
        const daysCount = Math.min(365, Math.max(1, Number(params.get('days') ?? 30) || 30));
        const alarm = params.get('alarm') !== null ? Number(params.get('alarm')) : undefined;
        const duration = params.get('duration') !== null ? Number(params.get('duration')) : 15;
        const busy = params.get('busy') === '1' || params.get('busy') === 'true';
        const prayers = parsePrayersArg(params.get('prayers') ?? undefined);
        const days = computeRange(loc, todayIso, addDays(todayIso, daysCount - 1), cfg.asr);
        const ics = formatIcs({
          days,
          prayers,
          alarmMinutes: alarm !== undefined && Number.isFinite(alarm) ? alarm : undefined,
          durationMinutes: Number.isFinite(duration) && duration > 0 ? duration : 15,
          busy,
          now,
        });
        send(
          res,
          200,
          'text/calendar; charset=utf-8',
          ics,
          { 'Content-Disposition': 'inline; filename="mihrab.ics"', ...corsHeaders },
        );
        return;
      }

      if (pathname === '/feed.xml') {
        const daysCount = Math.min(30, Math.max(1, Number(params.get('days') ?? 7) || 7));
        const days = computeRange(loc, todayIso, addDays(todayIso, daysCount - 1), cfg.asr);
        const xml = formatRssFeed({
          days,
          title,
          clock,
          baseUrl: publicBaseUrl,
          hijriOffset: cfg.hijriOffset ?? 0,
          now,
        });
        send(res, 200, 'application/rss+xml; charset=utf-8', xml, corsHeaders);
        return;
      }

      if (pathname === '/metrics') {
        const info = computeNextPrayer(loc, cfg.asr, now);
        const day = info.today;
        const placeLabel = day.placeName.replace(/"/g, '\\"');
        const authLabel = (day.authority ?? day.fallbackMethod ?? 'unknown').replace(/"/g, '\\"');
        const lines: string[] = [
          '# HELP mihrab_next_prayer_seconds Seconds until the next prayer.',
          '# TYPE mihrab_next_prayer_seconds gauge',
          `mihrab_next_prayer_seconds{place="${placeLabel}",authority="${authLabel}",prayer="${info.next}"} ${Math.max(0, Math.floor(info.msUntil / 1000))}`,
          '# HELP mihrab_certified Whether today is within the certified timetable span (1 or 0).',
          '# TYPE mihrab_certified gauge',
          `mihrab_certified{place="${placeLabel}",authority="${authLabel}"} ${day.status === 'certified' ? 1 : 0}`,
          '# HELP mihrab_prayer_timestamp_seconds Unix timestamp of each prayer today.',
          '# TYPE mihrab_prayer_timestamp_seconds gauge',
        ];
        if (day.times) {
          for (const k of PRAYER_KEYS) {
            lines.push(
              `mihrab_prayer_timestamp_seconds{place="${placeLabel}",authority="${authLabel}",prayer="${k}"} ${Math.floor(day.times[k].instant.getTime() / 1000)}`,
            );
          }
        }
        send(res, 200, 'text/plain; version=0.0.4; charset=utf-8', lines.join('\n') + '\n', corsHeaders);
        return;
      }

      send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }), corsHeaders);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: message }), corsHeaders);
    }
  });
}

export async function runServe(baseCfg: MihrabConfig, opts: ServeOptions): Promise<void> {
  // Validate default location up front so misconfiguration fails immediately at startup.
  const loc = await resolveLocation(baseCfg);
  const placeName = loc.kind === 'authority' ? loc.place.name : loc.placeName;
  const title = opts.title || 'Mihrab';
  const server = createMihrabServer(baseCfg, opts);
  const timers: NodeJS.Timeout[] = [];

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host, () => {
      const shownBase = opts.baseUrl ? opts.baseUrl.replace(/\/+$/, '') : `http://${opts.host}:${opts.port}`;
      process.stdout.write(
        `Mihrab homelab server listening on ${shownBase} (${placeName})\n` +
          `  Dashboard:  ${shownBase}/\n` +
          `  JSON API:   ${shownBase}/api/today  |  /api/next\n` +
          `  Calendar:   ${shownBase}/calendar.ics\n` +
          `  RSS feed:   ${shownBase}/feed.xml\n` +
          `  Prometheus: ${shownBase}/metrics\n` +
          (opts.webhookUrl ? `  Webhook:    enabled (${opts.beforeMinutes ? `${opts.beforeMinutes}m before` : 'at prayer time'})\n` : '') +
          (opts.talkUrl && opts.talkSecret ? `  NC Talk:    enabled (${opts.beforeMinutes ? `${opts.beforeMinutes}m before` : 'at prayer time'})\n` : '') +
          (opts.caldavUrl && opts.caldavUser && opts.caldavPass ? `  CalDAV:     enabled (weekly sync to Nextcloud Calendar)\n` : '') +
          (opts.mqttUrl ? `  MQTT:       enabled (Home Assistant auto-discovery)\n` : '') +
          (opts.subsonic?.enabled ? `  Subsonic:   ${shownBase}/rest/ping (Quran tilawah)\n` : '') +
          (opts.autoSync ? `  Auto-sync:  enabled (weekly check against mihrab-methods)\n` : ''),
      );
      resolve();
    });
  });

  // Optional Home Assistant MQTT Auto-Discovery bridge.
  let mqttStop: (() => Promise<void>) | null = null;
  if (opts.mqttUrl) {
    const bridge = await startMqttBridge(loc, baseCfg, {
      url: opts.mqttUrl,
      username: opts.mqttUser,
      password: opts.mqttPass,
      discoveryPrefix: opts.mqttPrefix,
      version: opts.version,
    });
    mqttStop = bridge.stop;
  }

  // Optional webhook + Nextcloud Talk push loop (10s resolution, never fires retroactively on startup).
  const hasTalk = Boolean(opts.talkUrl && opts.talkSecret);
  if (opts.webhookUrl || hasTalk) {
    const webhookUrl = opts.webhookUrl;
    const beforeMinutes = Math.max(0, opts.beforeMinutes ?? 0);
    const beforeMs = beforeMinutes * 60_000;
    const fired = new Set<string>();
    const startNow = new Date();
    const initial = computeNextPrayer(loc, baseCfg.asr, startNow);
    if (initial.today.times) {
      for (const k of PRAYER_KEYS) {
        if (initial.today.times[k].instant.getTime() - beforeMs <= startNow.getTime()) {
          fired.add(`${initial.today.date}:${k}:${beforeMinutes}`);
        }
      }
    }
    const hookTimer = setInterval(() => {
      const now = new Date();
      const todayIso = todayForLocation(loc, now);
      const day = computeDay(loc, todayIso, baseCfg.asr);
      const reached = findReachedPrayer(day, now.getTime(), fired, {
        beforeMinutes,
        prayers: opts.prayers,
      });
      if (reached) {
        const label = PRAYER_LABELS[reached.key];
        const message =
          beforeMinutes > 0
            ? `${label} in ${beforeMinutes} min (${reached.printed}) in ${day.placeName}`
            : `${label} time (${reached.printed}) in ${day.placeName}`;
        if (webhookUrl) {
          void sendPrayerWebhook(webhookUrl, {
            event: 'prayer',
            title,
            prayer: reached.key,
            label,
            time: reached.printed,
            date: day.date,
            place: day.placeName,
            authority: day.authority,
            beforeMinutes,
            message,
          });
        }
        if (opts.talkUrl && opts.talkSecret) {
          void sendNextcloudTalkMessage({
            url: opts.talkUrl,
            secret: opts.talkSecret,
            message: `${title}: ${message}`,
          });
        }
      }
    }, 10_000);
    timers.push(hookTimer);
  }

  // Optional weekly CalDAV calendar sync (Nextcloud Calendar).
  if (opts.caldavUrl && opts.caldavUser && opts.caldavPass) {
    const runBgCaldav = () => {
      void runCaldavSync(baseCfg, {
        url: opts.caldavUrl!,
        username: opts.caldavUser!,
        password: opts.caldavPass!,
        days: 30,
        prayers: opts.prayers,
        json: false,
        style: createStyle(false),
      }).catch(() => {
        /* non-fatal if CalDAV server is temporarily unreachable */
      });
    };
    runBgCaldav();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    timers.push(setInterval(runBgCaldav, weekMs));
  }

  // Optional opt-in periodic correction list sync (strictly off by default).
  if (opts.autoSync && loc.kind === 'authority') {
    const runBgSync = () => {
      void runSync(baseCfg, {
        all: false,
        authority: loc.authority,
        json: false,
        style: createStyle(false),
      }).catch(() => {
        /* stay offline cleanly if unreachable */
      });
    };
    runBgSync();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    timers.push(setInterval(runBgSync, weekMs));
  }

  await new Promise<void>(resolve => {
    const shutdown = () => {
      for (const t of timers) clearInterval(t);
      const finish = () => server.close(() => resolve());
      if (mqttStop) {
        void mqttStop().finally(finish);
      } else {
        finish();
      }
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}
