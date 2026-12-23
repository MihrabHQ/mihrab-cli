import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { getCacheDir } from '../config.js';
import { coverPng } from '../quran/cover.js';
import { RECITERS, SURAH_NAMES, reciterById, surahUrl, type ReciterEntry } from '../quran/catalog.js';

export interface SubsonicOptions {
  enabled: boolean;
  username?: string;
  password?: string;
  quranDir?: string;
  version?: string;
  fetchFn?: typeof fetch;
}

const SUBSONIC_VERSION = '1.16.1';

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toXmlNode(tag: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value.map(item => toXmlNode(tag, item)).join('');
  }
  if (typeof value !== 'object') {
    return `<${tag}>${xmlEsc(String(value))}</${tag}>`;
  }
  const attrs: string[] = [];
  const children: string[] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'object') {
      children.push(toXmlNode(k, v));
    } else {
      attrs.push(`${k}="${xmlEsc(String(v))}"`);
    }
  }
  const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  if (children.length === 0) return `<${tag}${attrStr}/>`;
  return `<${tag}${attrStr}>${children.join('')}</${tag}>`;
}

function sendSubsonic(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  params: URLSearchParams,
  payload: Record<string, unknown>,
  status: 'ok' | 'failed' = 'ok',
  corsHeaders: Record<string, string> = {},
  serverVersion = '0.1.0',
): void {
  const format = (params.get('f') || 'xml').toLowerCase();
  const envelope: Record<string, unknown> = {
    status,
    version: SUBSONIC_VERSION,
    type: 'mihrab-cli',
    serverVersion,
    openSubsonic: true,
    ...payload,
  };

  if (format === 'json') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ 'subsonic-response': envelope }));
    return;
  }

  const inner = Object.entries(payload)
    .map(([k, v]) => toXmlNode(k, v))
    .join('');
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<subsonic-response xmlns="http://subsonic.org/restapi" status="${status}" version="${SUBSONIC_VERSION}" type="mihrab-cli" serverVersion="${xmlEsc(serverVersion)}" openSubsonic="true">${inner}</subsonic-response>`;
  res.writeHead(200, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeaders,
  });
  res.end(req.method === 'HEAD' ? undefined : xml);
}

/** Equal, in a time that does not say how much of it was right. */
function same(a: string, b: string): boolean {
  const digest = (v: string) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

export function checkSubsonicAuth(params: URLSearchParams, opts: SubsonicOptions): boolean {
  if (!opts.username && !opts.password) return true;
  if (opts.username && !same(params.get('u') ?? '', opts.username)) return false;
  if (!opts.password) return true;

  const p = params.get('p');
  if (p !== null) {
    return same(p.startsWith('enc:') ? Buffer.from(p.slice(4), 'hex').toString('utf8') : p, opts.password);
  }

  const t = params.get('t');
  const s = params.get('s');
  if (t && s) {
    return same(t.toLowerCase(), crypto.createHash('md5').update(opts.password + s).digest('hex'));
  }
  return false;
}

/** The day the recitations were listed here: the protocol asks for one, and nothing is made of it. */
const CREATED = '2026-01-01T00:00:00.000Z';

/** One page of a list, as `<name>Count` and `<name>Offset` ask for it (search2, search3). */
function page<T>(list: readonly T[], params: URLSearchParams, name: string): T[] {
  const whole = (key: string, otherwise: number) => {
    const raw = params.get(key);
    const n = raw === null || raw === '' ? NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : otherwise;
  };
  const offset = whole(`${name}Offset`, 0);
  return list.slice(offset, offset + Math.min(500, whole(`${name}Count`, 20)));
}

/** A reciter, with every recitation of theirs here: al-Husary's Warsh and Qalun are two albums of one man. */
interface Artist {
  id: string;
  name: string;
  recitations: ReciterEntry[];
}

const ARTISTS: readonly Artist[] = [...new Set(RECITERS.map(r => r.reciterId))].map(id => {
  const recitations = RECITERS.filter(r => r.reciterId === id);
  return { id, name: recitations[0]!.name, recitations };
});

const artistById = (id: string): Artist | undefined => ARTISTS.find(a => `artist-${a.id}` === id || a.id === id);

function artistObj(a: Artist) {
  return {
    id: `artist-${a.id}`,
    name: a.name,
    albumCount: a.recitations.length,
    coverArt: `cover-${a.recitations[0]!.id}`,
  };
}

const albumName = (r: ReciterEntry): string => `Quran (${r.riwayahFull}${r.style ? `, ${r.style}` : ''})`;

function albumObj(r: ReciterEntry) {
  return {
    id: `album-${r.id}`,
    name: albumName(r),
    artist: r.name,
    artistId: `artist-${r.reciterId}`,
    coverArt: `cover-${r.id}`,
    songCount: 114,
    duration: Math.round(r.seconds.reduce((a, b) => a + b, 0)),
    created: CREATED,
    genre: 'Quran',
  };
}

function songObj(r: ReciterEntry, surah: number) {
  const seconds = r.seconds[surah - 1]!;
  const size = r.bytes[surah - 1]!;
  return {
    id: `song-${r.id}-${String(surah).padStart(3, '0')}`,
    parent: `album-${r.id}`,
    isDir: false,
    title: SURAH_NAMES[surah - 1]!,
    album: albumName(r),
    artist: r.name,
    track: surah,
    genre: 'Quran',
    coverArt: `cover-${r.id}`,
    size,
    contentType: 'audio/mpeg',
    suffix: 'mp3',
    duration: Math.round(seconds),
    bitRate: Math.round(((size - r.starts[surah - 1]!) * 8) / seconds / 1000),
    albumId: `album-${r.id}`,
    artistId: `artist-${r.reciterId}`,
    type: 'music',
  };
}

function parseSongId(id: string): { reciter: ReciterEntry; surah: number } | null {
  const m = /^song-([a-z0-9-]+)-(\d{3})$/.exec(id);
  if (!m) return null;
  const reciter = reciterById(m[1]!);
  const surah = Number(m[2]);
  if (!reciter || !Number.isInteger(surah) || surah < 1 || surah > 114) return null;
  return { reciter, surah };
}

function streamFileWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string,
  corsHeaders: Record<string, string>,
): void {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m && (m[1] || m[2])) {
      // "-500" is the last 500 bytes, not the first.
      const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (start <= end && start < total) {
        res.writeHead(206, {
          'Content-Type': 'audio/mpeg',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(end - start + 1),
          ...corsHeaders,
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.writeHead(416, { 'Content-Range': `bytes */${total}`, ...corsHeaders });
      res.end();
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(total),
    ...corsHeaders,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

export async function handleSubsonicRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  params: URLSearchParams,
  opts: SubsonicOptions,
  corsHeaders: Record<string, string>,
): Promise<boolean> {
  if (!pathname.startsWith('/rest/')) return false;
  const reply = (payload: Record<string, unknown>, status: 'ok' | 'failed' = 'ok') =>
    sendSubsonic(req, res, params, payload, status, corsHeaders, opts.version ?? '0.1.0');

  if (!opts.enabled) {
    reply({ error: { code: 50, message: 'Subsonic API is not enabled. Start serve with --subsonic.' } }, 'failed');
    return true;
  }

  if (!checkSubsonicAuth(params, opts)) {
    reply({ error: { code: 40, message: 'Wrong username or password.' } }, 'failed');
    return true;
  }

  const endpoint = pathname.slice('/rest/'.length).replace(/\.view$/i, '');

  if (endpoint === 'ping') {
    reply({});
    return true;
  }

  if (endpoint === 'getLicense') {
    reply({ license: { valid: true } });
    return true;
  }

  if (endpoint === 'getUser') {
    const username = params.get('username') || opts.username || 'mihrab';
    reply({
        user: {
          username,
          scrobblingEnabled: false,
          adminRole: false,
          settingsRole: false,
          downloadRole: true,
          uploadRole: false,
          playlistRole: false,
          coverArtRole: false,
          commentRole: false,
          podcastRole: false,
          streamRole: true,
          jukeboxRole: false,
          shareRole: false,
          videoConversionRole: false,
        },
      });
    return true;
  }

  if (endpoint === 'getGenres') {
    reply({
        genres: {
          genre: [{ songCount: RECITERS.length * 114, albumCount: RECITERS.length, value: 'Quran' }],
        },
      });
    return true;
  }

  if (endpoint === 'getPlaylists') {
    reply({ playlists: { playlist: [] } });
    return true;
  }

  if (endpoint === 'getStarred' || endpoint === 'getStarred2') {
    const key = endpoint === 'getStarred2' ? 'starred2' : 'starred';
    reply({ [key]: {} });
    return true;
  }

  if (endpoint === 'getRandomSongs') {
    const size = Math.min(50, Math.max(1, Number(params.get('size') ?? 10) || 10));
    const songs = Array.from({ length: size }, () => {
      const r = RECITERS[Math.floor(Math.random() * RECITERS.length)]!;
      const s = 1 + Math.floor(Math.random() * 114);
      return songObj(r, s);
    });
    reply({ randomSongs: { song: songs } });
    return true;
  }

  if (endpoint === 'scrobble') {
    // Privacy-first no-op: no play history is stored.
    reply({});
    return true;
  }

  if (endpoint === 'getOpenSubsonicExtensions') {
    reply({ openSubsonicExtensions: [{ name: 'formPost', versions: [1] }] });
    return true;
  }

  if (endpoint === 'getMusicFolders') {
    reply({ musicFolders: { musicFolder: [{ id: 1, name: 'Quran' }] } });
    return true;
  }

  if (endpoint === 'getArtists' || endpoint === 'getIndexes') {
    const grouped = new Map<string, ReturnType<typeof artistObj>[]>();
    for (const a of ARTISTS) {
      const letter = a.name.charAt(0).toUpperCase();
      const arr = grouped.get(letter) ?? [];
      arr.push(artistObj(a));
      grouped.set(letter, arr);
    }
    const index = Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, artist]) => ({ name, artist }));
    const key = endpoint === 'getArtists' ? 'artists' : 'indexes';
    // Both have the articles to leave out when sorting, and getIndexes the time of the last change: clients refuse
    // an answer without them (Music Assistant's library did).
    const lastModified = Date.parse(CREATED);
    reply({ [key]: { ignoredArticles: '', ...(endpoint === 'getIndexes' ? { lastModified } : {}), index } });
    return true;
  }

  // Players that browse by folder (DSub, Substreamer): the reciters, then a reciter's muṣḥaf.
  if (endpoint === 'getMusicDirectory') {
    const id = params.get('id') ?? '';
    if (id === '1') {
      reply({
        directory: {
          id: '1',
          name: 'Quran',
          child: RECITERS.map(r => ({
            id: `album-${r.id}`,
            parent: '1',
            isDir: true,
            title: `${r.name}: ${albumName(r)}`,
            artist: r.name,
            album: albumName(r),
            coverArt: `cover-${r.id}`,
          })),
        },
      });
      return true;
    }
    const person = artistById(id);
    if (person) {
      reply({
        directory: {
          id,
          parent: '1',
          name: person.name,
          child: person.recitations.map(x => ({ ...albumObj(x), parent: id, isDir: true, title: albumName(x) })),
        },
      });
      return true;
    }
    const r = reciterById(id.replace(/^album-/, ''));
    if (!r) {
      reply({ error: { code: 70, message: 'Directory not found.' } }, 'failed');
      return true;
    }
    reply({
      directory: { id, parent: '1', name: r.name, child: Array.from({ length: 114 }, (_, i) => ({ ...songObj(r, i + 1), parent: id })) },
    });
    return true;
  }

  if (endpoint === 'getArtist') {
    const person = artistById(params.get('id') ?? '');
    if (!person) {
      reply({ error: { code: 70, message: 'Artist not found.' } }, 'failed');
      return true;
    }
    reply({ artist: { ...artistObj(person), album: person.recitations.map(albumObj) } });
    return true;
  }

  if (endpoint === 'getAlbumList' || endpoint === 'getAlbumList2') {
    const size = Math.min(100, Math.max(1, Number(params.get('size') ?? 50) || 50));
    const offset = Math.max(0, Number(params.get('offset') ?? 0) || 0);
    const albums = RECITERS.slice(offset, offset + size).map(a =>
      // By folder (getAlbumList), an album is a directory with a title.
      endpoint === 'getAlbumList2' ? albumObj(a) : { ...albumObj(a), parent: `artist-${a.id}`, isDir: true, title: albumObj(a).name },
    );
    const key = endpoint === 'getAlbumList2' ? 'albumList2' : 'albumList';
    reply({ [key]: { album: albums } });
    return true;
  }

  if (endpoint === 'getAlbum') {
    const id = (params.get('id') ?? '').replace(/^album-/, '');
    const r = reciterById(id);
    if (!r) {
      reply({ error: { code: 70, message: 'Album not found.' } }, 'failed');
      return true;
    }
    const song = Array.from({ length: 114 }, (_, i) => songObj(r, i + 1));
    reply({ album: { ...albumObj(r), song } });
    return true;
  }

  if (endpoint === 'getSong') {
    const parsed = parseSongId(params.get('id') ?? '');
    if (!parsed) {
      reply({ error: { code: 70, message: 'Song not found.' } }, 'failed');
      return true;
    }
    reply({ song: songObj(parsed.reciter, parsed.surah) });
    return true;
  }

  if (endpoint === 'search2' || endpoint === 'search3') {
    const q = (params.get('query') ?? '').trim().toLowerCase().replace(/^"|"$/g, '');
    const matchingReciters = q
      ? RECITERS.filter(r => r.name.toLowerCase().includes(q) || r.riwayah.toLowerCase().includes(q))
      : [...RECITERS];
    // An empty query is how a player reads the whole library, a page at a time (Symfonium does).
    const surahs = SURAH_NAMES.map((name, i) => ({ name: name.toLowerCase(), num: i + 1 })).filter(
      x => !q || x.name.includes(q) || String(x.num) === q || String(x.num).padStart(3, '0') === q,
    );
    const songs = RECITERS.flatMap(r => surahs.map(x => ({ r, num: x.num })));
    const key = endpoint === 'search3' ? 'searchResult3' : 'searchResult2';
    reply({
        [key]: {
          artist: page(ARTISTS.filter(a => a.recitations.some(x => matchingReciters.includes(x))), params, 'artist').map(artistObj),
          album: page(matchingReciters, params, 'album').map(albumObj),
          song: page(songs, params, 'song').map(x => songObj(x.r, x.num)),
        },
      });
    return true;
  }

  // What a player asks on its way to playing, where there is nothing to tell: an empty answer, and not an error it shows.
  const nothing: Record<string, unknown> = {
    getNowPlaying: { nowPlaying: { entry: [] } },
    getBookmarks: { bookmarks: { bookmark: [] } },
    getPodcasts: { podcasts: { channel: [] } },
    getNewestPodcasts: { newestPodcasts: { episode: [] } },
    getInternetRadioStations: { internetRadioStations: { internetRadioStation: [] } },
    getSimilarSongs: { similarSongs: { song: [] } },
    getSimilarSongs2: { similarSongs2: { song: [] } },
    getArtistInfo: { artistInfo: {} },
    getArtistInfo2: { artistInfo2: {} },
    getAlbumInfo: { albumInfo: {} },
    getAlbumInfo2: { albumInfo: {} },
    getLyrics: { lyrics: {} },
    getLyricsBySongId: { lyricsList: { structuredLyrics: [] } },
    getShares: { shares: { share: [] } },
    getPlayQueue: { playQueue: { username: opts.username ?? '', changed: CREATED, changedBy: '', entry: [] } },
  };
  if (Object.hasOwn(nothing, endpoint)) {
    reply(nothing[endpoint] as Record<string, unknown>);
    return true;
  }

  if (endpoint === 'getScanStatus') {
    reply({ scanStatus: { scanning: false, count: RECITERS.length * 114 } });
    return true;
  }

  if (endpoint === 'getTopSongs' || endpoint === 'getSongsByGenre') {
    const from = RECITERS.filter(r =>
      endpoint === 'getTopSongs' ? r.name === params.get('artist') : (params.get('genre') ?? '').toLowerCase() === 'quran',
    );
    const count = Math.min(500, Math.max(1, Number(params.get('count')) || (endpoint === 'getTopSongs' ? 50 : 10)));
    const offset = Math.max(0, Number(params.get('offset')) || 0);
    const song = from
      .flatMap(r => SURAH_NAMES.map((_, i) => ({ r, num: i + 1 })))
      .slice(offset, offset + count)
      .map(x => songObj(x.r, x.num));
    reply(endpoint === 'getTopSongs' ? { topSongs: { song } } : { songsByGenre: { song } });
    return true;
  }

  if (endpoint === 'getCoverArt') {
    const png = coverPng();
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': String(png.length),
      'Cache-Control': 'public, max-age=86400',
      ...corsHeaders,
    });
    res.end(req.method === 'HEAD' ? undefined : png);
    return true;
  }

  if (endpoint === 'stream' || endpoint === 'download') {
    const parsed = parseSongId(params.get('id') ?? '');
    if (!parsed) {
      reply({ error: { code: 70, message: 'Song not found.' } }, 'failed');
      return true;
    }
    const quranDir = opts.quranDir || path.join(getCacheDir(), 'quran');
    const fileName = `${String(parsed.surah).padStart(3, '0')}.mp3`;
    const localDir = path.join(quranDir, parsed.reciter.id);
    const localPath = path.join(localDir, fileName);

    if (fs.existsSync(localPath)) {
      streamFileWithRange(req, res, localPath, corsHeaders);
      return true;
    }

    const fetchFn = opts.fetchFn ?? fetch;
    const upstreamUrl = surahUrl(parsed.reciter, parsed.surah);
    try {
      const waiting = new AbortController();
      const timer = setTimeout(() => waiting.abort(new Error('no answer in 30 seconds')), 30_000);
      // A seek into a surah not kept yet is passed on: the whole of it from the start is not what was asked for.
      const seek = req.headers.range && !/^bytes=0-$/.test(req.headers.range.trim()) ? req.headers.range : undefined;
      const upstream = await fetchFn(upstreamUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        signal: waiting.signal,
        ...(seek ? { headers: { Range: seek } } : {}),
      }).finally(() => clearTimeout(timer));
      const partial = upstream.status === 206;
      if (!upstream.ok) {
        reply({ error: { code: 0, message: `Upstream audio returned ${upstream.status}.` } }, 'failed');
        return true;
      }
      const upstreamLen = upstream.headers.get('content-length');
      const headers: Record<string, string> = {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        ...(upstreamLen ? { 'Content-Length': upstreamLen } : {}),
        ...(partial ? { 'Content-Range': upstream.headers.get('content-range') ?? '' } : {}),
        ...corsHeaders,
      };
      if (req.method === 'HEAD') {
        res.writeHead(partial ? 206 : 200, headers);
        res.end();
        return true;
      }

      // Stream chunks immediately to the client while teeing to a temp cache file.
      let tmpPath: string | null = null;
      let cacheStream: fs.WriteStream | null = null;
      try {
        if (partial) throw new Error('a part is not kept');
        fs.mkdirSync(localDir, { recursive: true });
        tmpPath = `${localPath}.tmp.${process.pid}.${Date.now()}`;
        cacheStream = fs.createWriteStream(tmpPath);
        cacheStream.on('error', () => {
          cacheStream = null;
        });
      } catch {
        tmpPath = null;
        cacheStream = null;
      }

      res.writeHead(partial ? 206 : 200, headers);
      if (upstream.body) {
        const reader = upstream.body.getReader();
        let aborted = false;
        let received = 0;
        res.once('close', () => {
          if (!res.writableEnded) {
            aborted = true;
            void reader.cancel().catch(() => {});
          }
        });
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              const chunk = Buffer.from(value);
              received += chunk.length;
              if (cacheStream) cacheStream.write(chunk);
              // At the player's pace: al-Baqarah is over a hundred megabytes, and a small server holds it all otherwise.
              if (!res.destroyed && !res.write(chunk)) {
                await new Promise<void>(resolve => {
                  const go = () => {
                    res.off('drain', go);
                    res.off('close', go);
                    resolve();
                  };
                  res.on('drain', go);
                  res.on('close', go);
                });
              }
            }
          }
          if (cacheStream && tmpPath && !aborted && (!upstreamLen || received === Number(upstreamLen))) {
            await new Promise<void>(resolve => cacheStream!.end(() => resolve()));
            try {
              fs.renameSync(tmpPath, localPath);
            } catch {
              fs.rmSync(tmpPath, { force: true });
            }
          } else if (tmpPath) {
            cacheStream?.destroy();
            fs.rmSync(tmpPath, { force: true });
          }
          if (!res.writableEnded) res.end();
        } catch {
          cacheStream?.destroy();
          if (tmpPath) fs.rmSync(tmpPath, { force: true });
          if (!res.writableEnded) res.end();
        }
      } else {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.end(buf);
        if (tmpPath) {
          try {
            fs.writeFileSync(tmpPath, buf);
            fs.renameSync(tmpPath, localPath);
          } catch {
            fs.rmSync(tmpPath, { force: true });
          }
        }
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reply({ error: { code: 0, message: `Could not fetch audio: ${msg}` } }, 'failed');
      return true;
    }
  }

  reply({ error: { code: 0, message: `Unsupported Subsonic endpoint "${endpoint}".` } }, 'failed');
  return true;
}
