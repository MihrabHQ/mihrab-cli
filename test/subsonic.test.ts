import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createMihrabServer } from '../src/commands/serve.js';
import { reciterById } from '../src/quran/catalog.js';

describe('OpenSubsonic / Subsonic Quran tilawah API', () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-subsonic-'));
  /** Of the size the catalogue has for it: what is kept is held to that. */
  const fakeMp3 = Buffer.alloc(reciterById('balilah')!.bytes[0]!, 'ID3FAKE-MP3-PAYLOAD-0123456789');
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
        fetchFn: async (_url, init) => {
          upstreamCalls++;
          const range = /bytes=(\d+)-(\d+)/.exec(String((init?.headers as Record<string, string> | undefined)?.Range));
          if (range) {
            return new Response(fakeMp3.subarray(Number(range[1]), Number(range[2]) + 1), {
              status: 206,
              headers: { 'content-range': `bytes ${range[1]}-${range[2]}/${fakeMp3.length}` },
            });
          }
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
    // The server is done with a file a moment after the player is, and Windows removes no folder with an open one in it.
    // Not `rmSync`: between its tries it holds up this process, and the server in it, which then never closes the file.
    await fs.promises.rm(tmpCache, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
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
    assert.equal(album['subsonic-response'].album.song[0].title, 'Al-Fatihah');
    assert.equal(album['subsonic-response'].album.song[113].title, 'An-Nas');

    const search = (await (await fetch(`${baseUrl}/rest/search3?${authQ}&query=Kahf&f=json`)).json()) as Record<string, any>;
    assert.ok(search['subsonic-response'].searchResult3.song.some((s: any) => s.title === 'Al-Kahf' && s.track === 18));

    const coverRes = await fetch(`${baseUrl}/rest/getCoverArt?${authQ}&id=cover-balilah`);
    assert.equal(coverRes.status, 200);
    assert.match(coverRes.headers.get('content-type') ?? '', /image\/png/);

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

  const ask = async (q: string) =>
    ((await (await fetch(`${baseUrl}/rest/${q}${q.includes('?') ? '&' : '?'}${authQ}&f=json`)).json()) as Record<string, any>)[
      'subsonic-response'
    ];

  it('sends the fields the protocol requires, without which a client refuses the answer', async () => {
    assert.equal((await ask('getArtists')).artists.ignoredArticles, '');
    const { indexes } = await ask('getIndexes');
    assert.equal(indexes.ignoredArticles, '');
    assert.ok(Number.isInteger(indexes.lastModified));
    assert.match((await ask('getAlbum?id=album-balilah')).album.created, /^\d{4}-/);
    assert.equal((await ask('getUser?username=hassan')).user.videoConversionRole, false);
    assert.equal((await ask('getAlbumList?type=newest')).albumList.album[0].isDir, true);
    assert.equal((await ask('getPlayQueue')).playQueue.username, 'hassan');
    assert.equal((await ask('getSomethingElse')).status, 'failed');
  });

  it('has one artist with an album for each reading and style, and exact lengths', async () => {
    const artists = (await ask('getArtists')).artists.index.flatMap((i: any) => i.artist);
    const husary = artists.filter((a: any) => /Husary/.test(a.name));
    assert.equal(husary.length, 1);
    assert.equal(husary[0].albumCount, 5);
    const { artist } = await ask(`getArtist?id=${husary[0].id}`);
    assert.deepEqual(artist.album.map((a: any) => a.name), ['Quran (Hafs an Asim)', 'Quran (Hafs an Asim, Muallim)', 'Quran (Hafs an Asim, Mujawwad)', 'Quran (Qalun an Nafi)', 'Quran (Warsh an Nafi)']);
    const { song } = await ask('getSong?id=song-balilah-001');
    assert.deepEqual([song.track, song.duration, song.size, song.bitRate], [1, 40, 1315689, 256]);
    const folders = (await ask('getMusicDirectory?id=1')).directory.child;
    assert.equal(folders.length, 56);
    assert.equal((await ask(`getMusicDirectory?id=${folders[0].id}`)).directory.child.length, 114);
  });

  it('gives the whole library a page at a time to an empty search', async () => {
    const seen = new Set<string>();
    for (let offset = 0; ; offset += 500) {
      const r = (await ask(`search3?query=&songCount=500&songOffset=${offset}&artistCount=0&albumCount=0`)).searchResult3;
      assert.equal(r.artist.length, 0);
      for (const s of r.song) seen.add(s.id);
      if (r.song.length < 500) break;
    }
    assert.equal(seen.size, 56 * 114);
  });

  it('passes on a seek into a surah it has not kept, and does not keep the part', async () => {
    const url = `${baseUrl}/rest/stream?${authQ}&id=song-balilah-002`;
    const part = await fetch(url, { headers: { Range: 'bytes=5-9' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 5-9/${fakeMp3.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), fakeMp3.subarray(5, 10));
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), fakeMp3);
  });
});
