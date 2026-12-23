import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import http from 'node:http';
import { createMihrabServer, isLoopback, runServe } from '../src/commands/serve.js';
import { sendPrayerWebhook, webhookFormatFor, type WebhookPayload } from '../src/commands/webhook.js';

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
    assert.equal(today.previous.key, 'fajr');
    assert.deepEqual([today.upcoming[0].key, today.upcoming[0].kind], ['dhuhr', 'prayer']);
    assert.equal((await getJson('/api/day/2026-06-21')).upcoming, undefined);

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

  it('answers a query for another city though the server has its own', async () => {
    const oslo = await getJson('/api/today?city=Oslo');
    assert.equal(oslo.source.authority, 'norway');
    const ny = await getJson('/api/today?lat=40.7128&lon=-74.006');
    assert.equal(ny.clock.zone, 'America/New_York');
    assert.equal(ny.source.status, 'fallback');
    const london = await fetch(`${baseUrl}/api/today?city=London`);
    assert.equal(london.status, 400);
    assert.match(await london.text(), /more than one place/);
    const far = await fetch(`${baseUrl}/api/today?lat=40.7128&lon=-74.006&authority=sweden`);
    assert.equal(far.status, 400);
  });

  it('finds listed places by name and country', async () => {
    const all = await getJson('/api/places?q=London');
    assert.ok(new Set(all.places.map((p: any) => p.country)).size >= 3);
    const gb = await getJson('/api/places?q=London&country=GB&limit=2');
    assert.equal(gb.places.length, 2);
    assert.ok(gb.total > 2 && gb.places.every((p: any) => p.country === 'GB'));
    assert.deepEqual((await getJson('/api/places?q=Atlantis')).places, []);
    assert.equal((await fetch(`${baseUrl}/api/places?q=x&authority=nobody`)).status, 400);
  });

  it('gives the catalogue of recitations', async () => {
    const { surahs, recitations } = await getJson('/api/quran');
    assert.equal(surahs[17].name, 'Al-Kahf');
    assert.match(recitations[0].url, /^https:.*\{surah\}\.mp3$/);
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

  it('is not opened to a network as a music server without a password', async () => {
    assert.ok(isLoopback('127.0.0.1') && isLoopback('localhost') && isLoopback('::1'));
    assert.ok(!isLoopback('0.0.0.0') && !isLoopback('192.168.1.4'));
    await assert.rejects(
      runServe({ placeId: 'sweden:stockholm' }, { host: '0.0.0.0', port: 0, cors: false, version: '0', subsonic: { enabled: true } }),
      /--subsonic-pass/,
    );
    await assert.rejects(
      runServe({ placeId: 'sweden:stockholm' }, { host: '127.0.0.1', port: 0, cors: false, version: '0', talkUrl: 'https://cloud/' }),
      /--talk-secret/,
    );
  });
});

describe('a server without a place of its own', () => {
  const started: http.Server[] = [];
  after(() => started.forEach(s => (s.close(), s.closeAllConnections())));
  const start = async (cfg: Parameters<typeof createMihrabServer>[0]) => {
    const server = createMihrabServer(cfg, { host: '127.0.0.1', port: 0, cors: false, version: '0.1.0' });
    started.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, get: async (path: string) => { const r = await fetch(base + path); return { status: r.status, text: await r.text() }; } };
  };

  it('is well, and answers whoever says where', async () => {
    const s = await start({});
    const health = await s.get('/health');
    assert.equal(health.status, 200);
    assert.deepEqual([JSON.parse(health.text).ok, JSON.parse(health.text).place], [true, null]);
    assert.equal(JSON.parse((await s.get('/api/today?city=Oslo')).text).source.authority, 'norway');
    assert.equal((await s.get('/api/today')).status, 400);
    assert.equal((await s.get('/health?city=Atlantis')).status, 400);
  });

  it('lets one choose a city on its page', async () => {
    const s = await start({});
    const first = await s.get('/');
    assert.equal(first.status, 200);
    assert.ok(first.text.includes('name="city"') && !first.text.includes('<script'));
    assert.match((await s.get('/?city=Stockholm')).text, /Stockholm, Sweden/);
    const london = await s.get('/?city=London');
    assert.match(london.text, /There is more than one London/);
    const id = /placeId=([^"]+)">London[^<]*, United Kingdom/.exec(london.text)![1]!;
    assert.match((await s.get(`/?placeId=${id}`)).text, /Fajr/);
    assert.match((await s.get('/?city=%3Cb%3EX')).text, /No city called &quot;&lt;b&gt;X&quot; is listed/);
  });

  it('says so when the city it was started for is none, or more than one', async () => {
    const none = await start({ city: 'Nonsenseville' });
    assert.match((await none.get('/')).text, /No city called &quot;Nonsenseville&quot;/);
    const many = await start({ city: 'London' });
    assert.match((await many.get('/')).text, /London[^<]*, United Kingdom/);
  });

  it('is not started when it is to send something out', async () => {
    await assert.rejects(runServe({ city: 'Nonsenseville' }, { host: '127.0.0.1', port: 0, cors: false, version: '0', webhookUrl: 'http://127.0.0.1:9/' }), /No place matching/);
  });
});

describe('webhook alerts, over a real connection', () => {
  const got: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  let answer = 200;
  const receiver = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => (body += c));
    req.on('end', () => {
      got.push({ headers: req.headers, body });
      res.writeHead(answer).end();
    });
  });
  let url = '';
  const payload: WebhookPayload = {
    event: 'prayer',
    title: 'El Ghamri Home',
    prayer: 'maghrib',
    label: 'Maghrib',
    time: '14:54',
    date: '2026-12-15',
    place: 'القاهرة',
    authority: 'egypt',
    beforeMinutes: 10,
    message: 'Maghrib in 10 min (14:54) in القاهرة',
  };

  before(async () => {
    await new Promise<void>(resolve => receiver.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/prayers`;
  });
  after(async () => {
    receiver.closeAllConnections();
    await new Promise<void>(resolve => receiver.close(() => resolve()));
  });
  // The title has a dash that no HTTP header takes as it is: with a stand-in for fetch, this test passed while no alert was ever sent.
  const decoded = (h: unknown) => {
    const m = /^=\?UTF-8\?B\?(.+)\?=$/.exec(String(h));
    return m ? Buffer.from(m[1]!, 'base64').toString('utf8') : String(h);
  };

  it('posts the payload as JSON', async () => {
    assert.equal(await sendPrayerWebhook(url, payload), null);
    const { headers, body } = got.pop()!;
    assert.equal(headers['content-type'], 'application/json');
    assert.equal(decoded(headers['x-title']), 'El Ghamri Home — Maghrib');
    assert.deepEqual(JSON.parse(body), payload);
  });

  it('posts to ntfy as a message with a title', async () => {
    assert.equal(await sendPrayerWebhook(url, payload, { format: 'ntfy' }), null);
    const { headers, body } = got.pop()!;
    assert.equal(decoded(headers.title), 'El Ghamri Home — Maghrib');
    assert.equal(body, payload.message);
  });

  it('says why an alert was not delivered', async () => {
    answer = 403;
    assert.equal(await sendPrayerWebhook(url, payload), 'HTTP 403');
    assert.match(String(await sendPrayerWebhook('http://127.0.0.1:1/', payload)), /ECONNREFUSED|bad port/);
  });

  it('knows an ntfy address, and takes the format asked for', () => {
    assert.equal(webhookFormatFor('https://ntfy.sh/x'), 'ntfy');
    assert.equal(webhookFormatFor('http://ntfy:8080/x'), 'ntfy');
    assert.equal(webhookFormatFor('http://homeassistant.local:8123/api/webhook/x'), 'json');
    assert.equal(webhookFormatFor('https://alerts.lan/x', 'ntfy'), 'ntfy');
    assert.throws(() => webhookFormatFor('https://alerts.lan/x', 'xml'), /webhook-format/);
  });
});
