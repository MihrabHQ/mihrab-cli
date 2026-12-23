import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { runCaldavSync, sendNextcloudTalkMessage } from '../src/commands/nextcloud.js';
import { createStyle } from '../src/format/ansi.js';

describe('Nextcloud integrations (CalDAV sync & Talk Bot)', () => {
  it('uploads per-prayer ICS events via CalDAV PUT with Basic auth', async () => {
    const requests: Array<{ url: string; method?: string; auth?: string; body: string }> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      requests.push({
        url: String(url),
        method: init?.method,
        auth: headers.Authorization,
        body: String(init?.body ?? ''),
      });
      return new Response('', { status: 201 });
    };

    const { result } = await runCaldavSync(
      { authority: 'sweden', placeId: 'sweden:stockholm' },
      {
        url: 'https://cloud.home.lan/remote.php/dav/calendars/hassan/prayers/',
        username: 'hassan',
        password: 'app-password-123',
        days: 2,
        alarmMinutes: 10,
        durationMinutes: 20,
        busy: true,
        prayers: ['fajr', 'maghrib'],
        json: true,
        style: createStyle(false),
        fetchFn: mockFetch,
        now: new Date('2026-12-15T10:00:00Z'),
      },
    );

    assert.equal(result.total, 4);
    assert.equal(result.uploaded, 4);
    assert.equal(result.failed, 0);
    assert.equal(requests.length, 4);
    assert.equal(
      requests[0]!.url,
      'https://cloud.home.lan/remote.php/dav/calendars/hassan/prayers/mihrab-2026-12-15-fajr.ics',
    );
    assert.equal(requests[0]!.method, 'PUT');
    const expectedAuth = `Basic ${Buffer.from('hassan:app-password-123').toString('base64')}`;
    assert.equal(requests[0]!.auth, expectedAuth);
    assert.ok(requests[0]!.body.includes('BEGIN:VCALENDAR'));
    assert.ok(requests[0]!.body.includes('TRANSP:OPAQUE'));
    assert.ok(requests[0]!.body.includes('TRIGGER:-PT10M'));
    // Nextcloud answers 415 to a stored event that has a METHOD.
    for (const r of requests) assert.ok(!r.body.includes('METHOD:'));
  });

  it('says why a server refused, and stops asking one that refuses everything', async () => {
    let calls = 0;
    const { result, output } = await runCaldavSync(
      { placeId: 'sweden:stockholm' },
      {
        url: 'https://cloud.home.lan/dav/',
        username: 'hassan',
        password: 'wrong',
        days: 30,
        json: false,
        style: createStyle(false),
        fetchFn: async () => {
          calls++;
          return new Response('<d:error><s:message>Wrong password</s:message></d:error>', { status: 401 });
        },
      },
    );
    assert.equal(calls, 3);
    assert.equal(result.uploaded, 0);
    assert.equal(result.failed, 3);
    assert.equal(result.total, 150);
    assert.match(output, /stopped: HTTP 401 \(Wrong password\)/);
  });

  it('signs Nextcloud Talk Bot messages with HMAC-SHA256', async () => {
    const randomHex = 'a'.repeat(64);
    const secret = 'my-talk-bot-secret';
    const message = 'Mihrab Home: Maghrib time (14:54) in Stockholm';
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(randomHex + message)
      .digest('hex');

    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';
    const ok = await sendNextcloudTalkMessage({
      url: 'https://cloud.home.lan/ocs/v2.php/apps/spreed/api/v1/bot/tok123/message',
      secret,
      message,
      randomHex,
      fetchFn: async (_url, init) => {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        capturedBody = String(init?.body ?? '');
        return new Response('{}', { status: 201 });
      },
    });

    assert.equal(ok, null);
    assert.equal(capturedHeaders['OCS-APIRequest'], 'true');
    assert.equal(capturedHeaders['X-Nextcloud-Talk-Bot-Random'], randomHex);
    assert.equal(capturedHeaders['X-Nextcloud-Talk-Bot-Signature'], expectedSig);
    assert.deepEqual(JSON.parse(capturedBody), { message });
  });
});
