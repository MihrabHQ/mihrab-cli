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

function artistObj(r: ReciterEntry) {
  return {
    id: `artist-${r.id}`,
    name: r.name,
    albumCount: 1,
    coverArt: `cover-${r.id}`,
  };
}

function albumObj(r: ReciterEntry) {
  return {
    id: `album-${r.id}`,
    name: `Al-Quran Al-Kareem (${r.riwayah})`,
    artist: r.name,
    artistId: `artist-${r.id}`,
    coverArt: `cover-${r.id}`,
    songCount: 114,
    duration: 0,
    genre: 'Quran',
  };
}

function songObj(r: ReciterEntry, surah: number) {
  const num = String(surah).padStart(3, '0');
  const surahName = SURAH_NAMES[surah - 1] ?? `Surah ${surah}`;
  return {
    id: `song-${r.id}-${num}`,
    parent: `album-${r.id}`,
    isDir: false,
    title: `${num} ${surahName}`,
    album: `Al-Quran Al-Kareem (${r.riwayah})`,
    artist: r.name,
    track: surah,
    genre: 'Quran',
    coverArt: `cover-${r.id}`,
    contentType: 'audio/mpeg',
    suffix: 'mp3',
    albumId: `album-${r.id}`,
    artistId: `artist-${r.id}`,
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
    for (const r of RECITERS) {
      const letter = r.name.charAt(0).toUpperCase();
      const arr = grouped.get(letter) ?? [];
      arr.push(artistObj(r));
      grouped.set(letter, arr);
    }
    const index = Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, artist]) => ({ name, artist }));
    const key = endpoint === 'getArtists' ? 'artists' : 'indexes';
    reply({ [key]: { index } });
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
          child: RECITERS.map(r => ({ id: `artist-${r.id}`, parent: '1', isDir: true, title: r.name, artist: r.name, coverArt: `cover-${r.id}` })),
        },
      });
      return true;
    }
    const r = reciterById(id.replace(/^(artist|album)-/, ''));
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
    const id = (params.get('id') ?? '').replace(/^artist-/, '');
    const r = reciterById(id);
    if (!r) {
      reply({ error: { code: 70, message: 'Artist not found.' } }, 'failed');
      return true;
    }
    reply({ artist: { ...artistObj(r), album: [albumObj(r)] } });
    return true;
  }

  if (endpoint === 'getAlbumList' || endpoint === 'getAlbumList2') {
    const size = Math.min(100, Math.max(1, Number(params.get('size') ?? 50) || 50));
    const offset = Math.max(0, Number(params.get('offset') ?? 0) || 0);
    const albums = RECITERS.slice(offset, offset + size).map(albumObj);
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
    const matchingSurahNums: number[] = [];
    if (q) {
      SURAH_NAMES.forEach((name, idx) => {
        const num = idx + 1;
        if (name.toLowerCase().includes(q) || String(num) === q) {
          matchingSurahNums.push(num);
        }
      });
    }
    const songs = matchingSurahNums.slice(0, 10).flatMap(num =>
      RECITERS.slice(0, 5).map(r => songObj(r, num)),
    );
    const key = endpoint === 'search3' ? 'searchResult3' : 'searchResult2';
    reply({
        [key]: {
          artist: matchingReciters.map(artistObj),
          album: matchingReciters.map(albumObj),
          song: songs,
        },
      });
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
      const upstream = await fetchFn(upstreamUrl, { method: req.method === 'HEAD' ? 'HEAD' : 'GET' });
      if (!upstream.ok) {
        reply({ error: { code: 0, message: `Upstream audio returned ${upstream.status}.` } }, 'failed');
        return true;
      }
      const upstreamLen = upstream.headers.get('content-length');
      const headers: Record<string, string> = {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        ...(upstreamLen ? { 'Content-Length': upstreamLen } : {}),
        ...corsHeaders,
      };
      if (req.method === 'HEAD') {
        res.writeHead(200, headers);
        res.end();
        return true;
      }

      // Stream chunks immediately to the client while teeing to a temp cache file.
      let tmpPath: string | null = null;
      let cacheStream: fs.WriteStream | null = null;
      try {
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

      res.writeHead(200, headers);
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
