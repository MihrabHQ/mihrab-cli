import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createMihrabServer, sendPrayerWebhook } from '../src/commands/serve.js';

describe('homelab HTTP server (mihrab serve)', () => {
  const fixedNow = new Date('2026-12-15T10:00:00Z');
  const server = createMihrabServer(
    { authority: 'sweden', placeId: 'sweden:stockholm', clock: '24h' },
    {
      host: '127.0.0.1',
      port: 0,
      title: 'El Ghamri Home',
      cors: true,
      version: '0.1.0',
      now: () => fixedNow,
    },
  );

  let baseUrl = '';
  const getJson = async (p: string): Promise<Record<string, any>> =>
    (await (await fetch(`${baseUrl}${p}`)).json()) as Record<string, any>;

  before(async () => {
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('serves personalized HTML dashboard at / with zero external requests', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const html = await res.text();
    assert.ok(html.includes('El Ghamri Home'));
    assert.ok(html.includes('Stockholm'));
    assert.ok(html.includes('href="calendar.ics"'));
    assert.ok(html.includes('href="feed.xml"'));
    assert.ok(!html.includes('<script'));

    const compactHtml = await (await fetch(`${baseUrl}/?compact=1`)).text();
    assert.ok(compactHtml.includes('Stockholm'));
    assert.ok(!compactHtml.includes('<nav>'));
  });

  it('serves /health, /api/today, /api/day/:date, /api/next, /api/qibla', async () => {
    const health = await getJson('/health');
    assert.equal(health.ok, true);
    assert.equal(health.place, 'Stockholm');
    assert.equal(health.status, 'certified');

    const today = await getJson('/api/today');
    assert.equal(today.date, '2026-12-15');
    assert.equal(today.title, 'El Ghamri Home');
    assert.ok(today.times.fajr.printed24h);
    assert.ok(today.night.lastThird.printed);

    const day = await getJson('/api/day/2026-06-21');
    assert.equal(day.date, '2026-06-21');
    assert.equal(day.source.authority, 'sweden');

    const next = await getJson('/api/next');
    assert.equal(next.next, 'dhuhr');
    assert.equal(next.current, null); // 11:00 Stockholm time is between Sunrise and Dhuhr

    const qibla = await getJson('/api/qibla');
    assert.equal(qibla.compass, 'SSE');

    const ha = await getJson('/api/ha');
    assert.equal(ha.certified, true);
    assert.equal(ha.next_prayer, 'dhuhr');
    assert.equal(ha.is_ramadan, false);
    assert.equal(ha.is_friday, false);
    assert.equal(ha.in_last_third, false);
    assert.ok(typeof ha.hijri_year === 'number');
    assert.match(ha.fajr, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.match(ha.maghrib, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.match(ha.last_third, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(ha.qibla_compass, 'SSE');
  });

  it('supports per-request query overrides (?city, ?lat&lon, ?month, ?year)', async () => {
    const oslo = await getJson('/api/today?city=Oslo&authority=norway');
    assert.equal(oslo.place.name, 'Oslo');
    assert.equal(oslo.source.authority, 'norway');

    const monthCsv = await (await fetch(`${baseUrl}/api/month?month=2026-12&format=csv`)).text();
    assert.ok(monthCsv.startsWith('date,fajr,sunrise,dhuhr,asr,maghrib,isha,status'));

    const ramadan = await getJson('/api/ramadan?year=1448');
    assert.equal(ramadan.hijriYear, 1448);
    assert.ok(ramadan.days.length === 29 || ramadan.days.length === 30);
  });

  it('serves subscribable /calendar.ics, /feed.xml RSS, and /metrics Prometheus', async () => {
    const icsRes = await fetch(`${baseUrl}/calendar.ics?days=3&alarm=10&duration=20&busy=1`);
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get('content-type') ?? '', /text\/calendar/);
    const ics = await icsRes.text();
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('TRANSP:OPAQUE'));
    assert.ok(ics.includes('TRIGGER:-PT10M'));

    const rssRes = await fetch(`${baseUrl}/feed.xml?days=3`);
    assert.equal(rssRes.status, 200);
    assert.match(rssRes.headers.get('content-type') ?? '', /application\/rss\+xml/);
    const rss = await rssRes.text();
    assert.ok(rss.includes('<rss version="2.0">'));
    assert.ok(rss.includes('El Ghamri Home'));
    assert.ok(rss.includes('2026-12-15'));

    const metricsRes = await fetch(`${baseUrl}/metrics`);
    assert.equal(metricsRes.status, 200);
    const metrics = await metricsRes.text();
    assert.ok(metrics.includes('mihrab_next_prayer_seconds{'));
    assert.ok(metrics.includes('mihrab_certified{'));
    assert.ok(metrics.includes('mihrab_prayer_timestamp_seconds{'));
  });

  it('returns 404 for unknown paths, 400 for invalid dates, and honours reverse-proxy headers & HEAD', async () => {
    const notFound = await fetch(`${baseUrl}/nope`);
    assert.equal(notFound.status, 404);

    const badDate = await fetch(`${baseUrl}/api/day/not-a-date`);
    assert.equal(badDate.status, 400);

    const headRes = await fetch(`${baseUrl}/health`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), '');

    const proxiedRss = await (
      await fetch(`${baseUrl}/feed.xml?days=1`, {
        headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'prayers.home.lan' },
      })
    ).text();
    assert.ok(proxiedRss.includes('https://prayers.home.lan/api/day/2026-12-15'));
  });

  it('sends ntfy-compatible JSON webhook payload', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const ok = await sendPrayerWebhook(
      'https://ntfy.home.lan/prayers',
      {
        event: 'prayer',
        title: 'El Ghamri Home',
        prayer: 'maghrib',
        label: 'Maghrib',
        time: '14:54',
        date: '2026-12-15',
        place: 'Stockholm',
        authority: 'sweden',
        beforeMinutes: 10,
        message: 'Maghrib in 10 min (14:54) in Stockholm',
      },
      async (url, init) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response('ok', { status: 200 });
      },
    );
    assert.equal(ok, true);
    assert.equal(capturedUrl, 'https://ntfy.home.lan/prayers');
    assert.equal((capturedInit?.headers as Record<string, string>)['X-Title'], 'El Ghamri Home — Maghrib');
    const body = JSON.parse(String(capturedInit?.body));
    assert.equal(body.prayer, 'maghrib');
    assert.equal(body.beforeMinutes, 10);
  });
});
