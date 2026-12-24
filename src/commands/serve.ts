import http from 'node:http';
import { PRAYER_KEYS, type Authority, type PrayerKey } from 'mihrab-methods/core';
import {
  coordinate,
  overlayConfig,
  parseAsr,
  type FallbackMethodId,
  type MihrabConfig,
} from '../config.js';
import { findRamadanSpan, hijriChoiceFor, hijriDateFor } from '../engine/hijri.js';
import { buildHaState } from '../engine/haState.js';
import { computeQibla } from '../engine/qibla.js';
import { citiesNamed, describePlace, resolveLocation, type ResolvedLocation } from '../engine/resolver.js';
import {
  PRAYER_LABELS,
  addDays,
  computeDay,
  computeNextPrayer,
  computeNightThirds,
  computeRange,
  currentNight,
  eventsAround,
  formatDuration,
  formatTimeDisplay,
  isValidIsoDate,
  timelineJson,
  todayForLocation,
} from '../engine/schedule.js';
import { createStyle } from '../format/ansi.js';
import { formatCsv } from '../format/csv.js';
import { formatHtmlChooser, formatHtmlDashboard } from '../format/html.js';
import { formatIcs } from '../format/ics.js';
import { formatRssFeed } from '../format/rss.js';
import { startMqttBridge } from './mqtt.js';
import { runCaldavSync, sendNextcloudTalkMessage } from './nextcloud.js';
import { parsePrayersArg } from './range.js';
import { handleSubsonicRequest, type SubsonicOptions } from './subsonic.js';
import { quranCatalog } from '../quran/catalog.js';
import { runPlaces } from './places.js';
import { runSync } from './sync.js';
import { isNewer, latestVersion } from './update.js';
import { alreadyReached, findReachedPrayer, reachedMessage } from './watch.js';
import { failureReason, sendPrayerWebhook, webhookFormatFor, type DeliveryFailure } from './webhook.js';

export interface ServeOptions {
  host: string;
  port: number;
  title?: string;
  baseUrl?: string;
  cors: boolean;
  webhookUrl?: string;
  webhookFormat?: string;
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
  /** For the events CalDAV sync writes. */
  alarmMinutes?: number;
  durationMinutes?: number;
  busy?: boolean;
  subsonic?: SubsonicOptions;
  version: string;
  /** The newest version there is, once it has been looked for (`autoSync`). */
  latest?: () => string | null;
  /** Where `baseCfg` is, when it has been looked up already. */
  location?: ResolvedLocation;
  now?: () => Date;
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
  const over: Partial<MihrabConfig> = {};
  const get = (...names: string[]) => names.map(n => params.get(n)).find(v => v !== null && v !== '') ?? undefined;
  const lat = get('lat');
  const lon = get('lon');
  over.placeId = get('placeId', 'place');
  over.city = get('city');
  over.country = get('country');
  if (lat !== undefined) over.lat = coordinate(lat, 90, 'lat');
  if (lon !== undefined) over.lon = coordinate(lon, 180, 'lon');
  over.tz = get('tz');
  over.authority = get('authority')?.toLowerCase() as Authority | undefined;
  over.method = get('method')?.toLowerCase() as FallbackMethodId | undefined;
  over.hijri = get('hijri');
  const asr = get('asr')?.toLowerCase();
  if (asr !== undefined) over.asr = parseAsr(asr);
  const clock = get('clock');
  if (clock !== undefined) {
    if (clock !== '12h' && clock !== '24h') throw new Error(`Invalid clock "${clock}". Expected 12h or 24h.`);
    over.clock = clock;
  }
  return overlayConfig(base, over);
}

/** A form's fields. A player's are a few hundred bytes; anything past 16 KB is not one. */
async function readForm(req: http.IncomingMessage): Promise<URLSearchParams> {
  let body = '';
  for await (const chunk of req) {
    body += String(chunk);
    if (body.length > 16_384) throw new Error('Request too large.');
  }
  return new URLSearchParams(body);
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
  const newer = () => {
    const latest = opts.latest?.();
    return latest && isNewer(latest, opts.version) ? latest : null;
  };

  // The server's own place stays where it is: looked for once, and not among every authority's places at each request.
  let own = opts.location;
  const ownLocation = async () => (own ??= await resolveLocation(baseCfg));

  return http.createServer(async (req, res) => {
    const corsHeaders: Record<string, string> = opts.cors
      ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' }
      : {};

    if (req.method === 'OPTIONS') {
      send(res, 204, 'text/plain; charset=utf-8', '', corsHeaders);
      return;
    }
    // Subsonic players may send their parameters as a form (OpenSubsonic's `formPost`).
    const formPost = req.method === 'POST' && (req.url ?? '').startsWith('/rest/') && opts.subsonic?.enabled === true;
    if (req.method !== 'GET' && req.method !== 'HEAD' && !formPost) {
      send(res, 405, 'application/json; charset=utf-8', JSON.stringify({ error: 'Method not allowed' }), corsHeaders);
      return;
    }

    try {
      const publicBaseUrl = resolvePublicBaseUrl(req, opts.host, opts.port, opts.baseUrl);
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const params = url.searchParams;
      if (formPost) for (const [k, v] of await readForm(req)) params.append(k, v);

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
      // The listed places, for a program that lets its reader choose one.
      if (pathname === '/api/places') {
        const limit = Number(params.get('limit') ?? 30);
        const body = await runPlaces({
          query: params.get('q') ?? undefined,
          country: params.get('country') || undefined,
          authority: params.get('authority')?.toLowerCase() || undefined,
          limit: Number.isInteger(limit) && limit >= 1 ? Math.min(limit, 200) : 30,
          json: true,
          style: createStyle(false),
        });
        send(res, 200, 'application/json; charset=utf-8', body, corsHeaders);
        return;
      }

      // The recitations and their exact lengths, for a program that serves them itself (the Nextcloud app).
      if (pathname === '/api/quran') {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(quranCatalog()), corsHeaders);
        return;
      }

      const cfg = applyQueryOverrides(baseCfg, params);
      const clock = cfg.clock ?? '24h';
      const now = getNow();

      const choose = async (status: number, query = '', message?: string) => {
        const cities = query ? await citiesNamed(query) : [];
        const html = formatHtmlChooser({ title, message, query, cities: cities.map(p => ({ id: p.id, label: describePlace(p) })) });
        send(res, status, 'text/html; charset=utf-8', html, corsHeaders);
      };
      if (pathname === '/' && params.get('choose') === '1') {
        await choose(200, params.get('city') ?? '');
        return;
      }

      const asked = ['placeId', 'place', 'city', 'country', 'lat', 'lon', 'authority'].some(k => params.get(k));
      let loc: ResolvedLocation;
      try {
        loc = asked || params.get('tz') || params.get('method') ? await resolveLocation(cfg) : await ownLocation();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // A server without a place of its own is well, and says so; what it is asked for with a place, it answers.
        if (pathname === '/health' && !asked) {
          const none = { place: null, authority: null, fallbackMethod: null, status: null };
          send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, version: opts.version, latest: opts.latest?.() ?? null, ...none, note: message }), corsHeaders);
          return;
        }
        if (pathname === '/') {
          // The city asked for, or the one the server was started for: a name can be of more than one, or of none.
          const city = (asked ? params.get('city') : baseCfg.city) ?? '';
          const why = /is more than one place/.test(message)
            ? `There is more than one ${city}.`
            : /^No place matching/.test(message)
              ? `No city called "${city}" is listed.`
              : asked || city
                ? message
                : undefined;
          await choose(asked ? 400 : 200, city, why);
          return;
        }
        throw err;
      }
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
            latest: opts.latest?.() ?? null,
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
        const hijri = hijriDateFor(day.date, hijriChoiceFor(loc, cfg));
        const nextInfo = day.times ? computeNextPrayer(loc, cfg.asr, now) : null;
        const night = currentNight(loc, cfg.asr, now);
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
          update: newer(),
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
        const hijri = hijriDateFor(day.date, hijriChoiceFor(loc, cfg));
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
            hijriCalendar: hijri ? { name: hijri.calendarName, predicted: !hijri.printed } : null,
            place: {
              name: day.placeName,
              id: day.placeId,
              country: day.country,
              lat: day.lat,
              lon: day.lon,
              ...(day.distanceKm !== undefined ? { distanceKm: Math.round(day.distanceKm * 10) / 10 } : {}),
            },
            ...(day.note ? { note: day.note } : {}),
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
                  date: nextInfo.nextDate,
                  minutesUntil: nextInfo.minutesUntil,
                }
              : null,
            ...(nextInfo ? timelineJson(loc, cfg.asr, now, clock) : {}),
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
            country: info.today.country,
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
        const span = findRamadanSpan(yearNum, todayIso, hijriChoiceFor(loc, cfg));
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
            hijriCalendar: { name: span.calendarName, predicted: !span.printed },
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
          hijri: hijriChoiceFor(loc, cfg),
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
      // An answer that was begun cannot be begun again: that error had nobody to catch it, and stopped the server.
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: message }), corsHeaders);
    }
  });
}

export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\./.test(host);
}

/** One line on stderr for a delivery that failed, and one when they get through again. Silence hid every failure. */
function deliveryLog(name: string): (result: DeliveryFailure) => void {
  let failing = false;
  return why => {
    if (why !== null) process.stderr.write(`mihrab ${name}: not delivered: ${why}\n`);
    else if (failing) process.stderr.write(`mihrab ${name}: delivered again\n`);
    failing = why !== null;
  };
}

export async function runServe(baseCfg: MihrabConfig, opts: ServeOptions): Promise<void> {
  // What is sent out by itself is for a place, and without one nothing is started. A server that only answers can do
  // without: whoever asks says where, and its page lets one choose. In a container the other way is a restart, over
  // and over, that nobody reads the reason of.
  const loc = await resolveLocation(baseCfg).catch((err: unknown) => {
    if (opts.webhookUrl || opts.talkUrl || opts.mqttUrl || opts.caldavUrl) throw err;
    process.stderr.write(`mihrab serve: ${failureReason(err)}\nIt is started without a place of its own: choose one on its page, or in what asks it.\n`);
    return null;
  });
  const placeName = loc === null ? 'no place of its own' : loc.kind === 'authority' ? loc.place.name : loc.placeName;
  const title = opts.title || 'Mihrab';
  if (loc) hijriChoiceFor(loc, baseCfg);
  const webhookFormat = opts.webhookUrl ? webhookFormatFor(opts.webhookUrl, opts.webhookFormat) : 'json';
  if (Boolean(opts.talkUrl) !== Boolean(opts.talkSecret)) {
    throw new Error('Nextcloud Talk alerts need both --talk-url and --talk-secret.');
  }
  if (opts.subsonic?.enabled && !opts.subsonic.password && !isLoopback(opts.host)) {
    throw new Error(
      `--subsonic on ${opts.host} is open to everyone who can reach it. Set --subsonic-pass (or MIHRAB_SUBSONIC_PASS), or serve on 127.0.0.1.`,
    );
  }
  let newest: string | null = null;
  const server = createMihrabServer(baseCfg, { latest: () => newest, location: loc ?? undefined, ...opts });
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
          (opts.webhookUrl ? `  Webhook:    enabled as ${webhookFormat} (${opts.beforeMinutes ? `${opts.beforeMinutes}m before` : 'at prayer time'})\n` : '') +
          (opts.talkUrl && opts.talkSecret ? `  NC Talk:    enabled (${opts.beforeMinutes ? `${opts.beforeMinutes}m before` : 'at prayer time'})\n` : '') +
          (opts.caldavUrl && opts.caldavUser && opts.caldavPass ? `  CalDAV:     enabled (weekly sync to Nextcloud Calendar)\n` : '') +
          (opts.mqttUrl ? `  MQTT:       enabled (Home Assistant auto-discovery)\n` : '') +
          (opts.subsonic?.enabled ? `  Subsonic:   ${shownBase}/rest/ping (Quran tilawah)\n` : '') +
          (opts.autoSync ? `  Auto-sync:  enabled (weekly look at GitHub for corrections and new versions)\n` : ''),
      );
      resolve();
    });
  });

  // Optional Home Assistant MQTT Auto-Discovery bridge.
  let mqttStop: (() => Promise<void>) | null = null;
  if (opts.mqttUrl && loc) {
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
  if (loc && (opts.webhookUrl || hasTalk)) {
    const webhookUrl = opts.webhookUrl;
    const beforeMinutes = Math.max(0, opts.beforeMinutes ?? 0);
    const logWebhook = deliveryLog('webhook');
    const logTalk = deliveryLog('talk');
    const start = new Date();
    const fired = alreadyReached(eventsAround(loc, baseCfg.asr, start), start.getTime(), beforeMinutes);
    const hookTimer = setInterval(() => {
      const now = new Date();
      const reached = findReachedPrayer(eventsAround(loc, baseCfg.asr, now), now.getTime(), fired, {
        beforeMinutes,
        prayers: opts.prayers,
      });
      if (!reached) return;
      const label = PRAYER_LABELS[reached.key];
      const printed = formatTimeDisplay(reached.printed, baseCfg.clock ?? '24h');
      const message = reachedMessage(label, printed, placeName, beforeMinutes);
      if (webhookUrl) {
        void sendPrayerWebhook(
          webhookUrl,
          {
            event: 'prayer',
            title,
            prayer: reached.key,
            label,
            time: reached.printed,
            date: reached.date,
            place: placeName,
            authority: loc.kind === 'authority' ? loc.authority : null,
            beforeMinutes,
            message,
          },
          { format: webhookFormat },
        ).then(logWebhook);
      }
      if (opts.talkUrl && opts.talkSecret) {
        void sendNextcloudTalkMessage({
          url: opts.talkUrl,
          secret: opts.talkSecret,
          message: `${title}: ${message}`,
        }).then(logTalk);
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
        alarmMinutes: opts.alarmMinutes,
        durationMinutes: opts.durationMinutes,
        busy: opts.busy,
        json: false,
        style: createStyle(false),
      }).then(
        ({ result }) => {
          if (result.failed > 0) {
            process.stderr.write(`mihrab caldav: ${result.failed} of ${result.total} events not uploaded: ${result.error}\n`);
          }
        },
        (err: unknown) => process.stderr.write(`mihrab caldav: ${failureReason(err)}\n`),
      );
    };
    runBgCaldav();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    timers.push(setInterval(runBgCaldav, weekMs));
  }

  // Optional opt-in periodic correction list sync (strictly off by default).
  if (opts.autoSync) {
    const runBgSync = () => {
      void latestVersion().then(
        version => {
          newest = version;
        },
        () => {
          /* asked again in a week */
        },
      );
      void runSync(baseCfg, {
        // Without a place of its own it is asked for any: every list, then.
        all: loc === null,
        authority: loc?.kind === 'authority' ? loc.authority : undefined,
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
      // A dashboard or a player keeps its connection open, and the server would wait for it.
      server.closeAllConnections();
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
