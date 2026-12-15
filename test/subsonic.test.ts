import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createMihrabServer } from '../src/commands/serve.js';

describe('OpenSubsonic / Subsonic Quran tilawah API', () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-subsonic-'));
  const fakeMp3 = Buffer.from('ID3FAKE-MP3-PAYLOAD-0123456789');
  let upstreamCalls = 0;

  const server = createMihrabServer(
    { authority: 'sweden', placeId: 'sweden:stockholm' },
    {
      host: '127.0.0.1',
      port: 0,
      cors: true,
      version: '0.1.0',
      subsonic: {
        enabled: true,
        username: 'hassan',
        password: 'secret',
        quranDir: tmpCache,
        fetchFn: async () => {
          upstreamCalls++;
          return new Response(fakeMp3, { status: 200 });
        },
      },
    },
  );

  let baseUrl = '';
  const salt = 'salty123';
  const token = crypto.createHash('md5').update(`secret${salt}`).digest('hex');
  const authQ = `u=hassan&t=${token}&s=${salt}&v=1.16.1&c=test`;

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
    fs.rmSync(tmpCache, { recursive: true, force: true });
  });

  it('rejects bad credentials and accepts MD5 token auth in JSON and XML', async () => {
    const bad = (await (await fetch(`${baseUrl}/rest/ping.view?u=hassan&p=wrong&f=json`)).json()) as Record<string, any>;
    assert.equal(bad['subsonic-response'].status, 'failed');
    assert.equal(bad['subsonic-response'].error.code, 40);

    const okJson = (await (await fetch(`${baseUrl}/rest/ping.view?${authQ}&f=json`)).json()) as Record<string, any>;
    assert.equal(okJson['subsonic-response'].status, 'ok');
    assert.equal(okJson['subsonic-response'].openSubsonic, true);

    const okXml = await (await fetch(`${baseUrl}/rest/ping?${authQ}`)).text();
    assert.ok(okXml.includes('status="ok"'));
    assert.ok(okXml.includes('openSubsonic="true"'));
  });

  it('lists reciters as artists, 114 surahs per album, and supports search3 & cover art', async () => {
    const artists = (await (await fetch(`${baseUrl}/rest/getArtists?${authQ}&f=json`)).json()) as Record<string, any>;
    assert.equal(artists['subsonic-response'].status, 'ok');
    assert.ok(artists['subsonic-response'].artists.index.length > 0);

    const album = (await (await fetch(`${baseUrl}/rest/getAlbum?${authQ}&id=album-balilah&f=json`)).json()) as Record<string, any>;
    assert.equal(album['subsonic-response'].album.song.length, 114);
    assert.equal(album['subsonic-response'].album.song[0].title, '001 Al-Fatihah');
    assert.equal(album['subsonic-response'].album.song[113].title, '114 An-Nas');

    const search = (await (await fetch(`${baseUrl}/rest/search3?${authQ}&query=Kahf&f=json`)).json()) as Record<string, any>;
    assert.ok(search['subsonic-response'].searchResult3.song.some((s: any) => s.title === '018 Al-Kahf'));

    const coverRes = await fetch(`${baseUrl}/rest/getCoverArt?${authQ}&id=cover-balilah`);
    assert.equal(coverRes.status, 200);
    assert.match(coverRes.headers.get('content-type') ?? '', /image\/svg\+xml/);

    // Client-compatibility endpoints (Symfonium, Feishin, Tempo, HA Music Assistant)
    const user = (await (await fetch(`${baseUrl}/rest/getUser?${authQ}&username=hassan&f=json`)).json()) as Record<string, any>;
    assert.equal(user['subsonic-response'].user.streamRole, true);

    const genres = (await (await fetch(`${baseUrl}/rest/getGenres?${authQ}&f=json`)).json()) as Record<string, any>;
    assert.equal(genres['subsonic-response'].genres.genre[0].value, 'Quran');

    const playlists = (await (await fetch(`${baseUrl}/rest/getPlaylists?${authQ}&f=json`)).json()) as Record<string, any>;
    assert.deepEqual(playlists['subsonic-response'].playlists.playlist, []);

    const starred2 = (await (await fetch(`${baseUrl}/rest/getStarred2?${authQ}&f=json`)).json()) as Record<string, any>;
    assert.equal(starred2['subsonic-response'].status, 'ok');

    const random = (await (await fetch(`${baseUrl}/rest/getRandomSongs?${authQ}&size=3&f=json`)).json()) as Record<string, any>;
    assert.equal(random['subsonic-response'].randomSongs.song.length, 3);

    const scrobble = (await (await fetch(`${baseUrl}/rest/scrobble?${authQ}&id=song-balilah-001&f=json`)).json()) as Record<string, any>;
    assert.equal(scrobble['subsonic-response'].status, 'ok');
  });

  it('streams surah MP3, caches locally, and serves Range requests from disk without re-fetching', async () => {
    const res1 = await fetch(`${baseUrl}/rest/stream?${authQ}&id=song-balilah-001`);
    assert.equal(res1.status, 200);
    const buf1 = Buffer.from(await res1.arrayBuffer());
    assert.deepEqual(buf1, fakeMp3);
    assert.equal(upstreamCalls, 1);

    // Second request with Range header should hit local cache (upstreamCalls stays 1)
    const res2 = await fetch(`${baseUrl}/rest/stream?${authQ}&id=song-balilah-001`, {
      headers: { Range: 'bytes=0-9' },
    });
    assert.equal(res2.status, 206);
    assert.equal(res2.headers.get('content-range'), `bytes 0-9/${fakeMp3.length}`);
    const buf2 = Buffer.from(await res2.arrayBuffer());
    assert.deepEqual(buf2, fakeMp3.subarray(0, 10));
    assert.equal(upstreamCalls, 1);
  });
});
