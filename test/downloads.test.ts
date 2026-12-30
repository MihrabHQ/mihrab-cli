import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { runQuranDownload } from '../src/commands/quran.js';
import { createMihrabServer } from '../src/commands/serve.js';
import { runSync } from '../src/commands/sync.js';
import { createStyle } from '../src/format/ansi.js';
import { answerTo, chunksOf } from '../src/net.js';
import { reciterById } from '../src/quran/catalog.js';

const style = createStyle(false);
const size = reciterById('balilah')!.bytes[107]!; // al-Kawthar
const sound = Buffer.alloc(size, 'recitation ');

/** What can go wrong with a source of files, by a server that does it. */
type Way = 'whole' | 'no length' | 'cut' | 'ends early' | 'goes silent' | 'never answers' | 'another file' | 'refuses';

describe('a recitation that does not come whole', () => {
  let way: Way = 'whole';
  let asked = 0;
  let dir = '';
  let fetchFn: typeof fetch;
  let base = '';
  const source = http.createServer((_req, res) => {
    asked++;
    const half = sound.subarray(0, size >> 1);
    if (way === 'never answers') return;
    if (way === 'refuses') return void res.writeHead(503).end('busy');
    if (way === 'another file') return void res.writeHead(200, { 'Content-Length': 5000 }).end(sound.subarray(0, 5000));
    if (way === 'no length') return void res.writeHead(200).end(sound);
    if (way === 'ends early') return void res.writeHead(200).end(half);
    res.writeHead(200, { 'Content-Length': size });
    if (way === 'whole') return void res.end(sound);
    res.write(half, () => way === 'cut' && setTimeout(() => res.destroy(), 20));
  });
  const patienceMs = 250;
  const player = createMihrabServer(
    { placeId: 'sweden:stockholm' },
    {
      host: '127.0.0.1',
      port: 0,
      cors: false,
      version: '0.0.0',
      subsonic: { enabled: true, patienceMs, get quranDir() { return dir; }, fetchFn: ((...a: Parameters<typeof fetch>) => fetchFn(...a)) as typeof fetch },
    },
  );
  const listen = (s: http.Server) =>
    new Promise<string>(resolve => s.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
  /** What there is once the server is done with it, which is a moment after the player is. */
  const kept = async () => {
    const list = () => fs.readdirSync(path.join(dir, 'balilah'));
    for (let i = 0; i < 50 && list().some(f => f.includes('.tmp.')); i++) await new Promise(r => setTimeout(r, 20));
    return list();
  };
  const at = () => path.join(dir, 'balilah', '108.mp3');
  const download = async () =>
    JSON.parse(await runQuranDownload({ reciterId: 'balilah', surahsArg: '108', quranDir: dir, json: true, style, fetchFn, patienceMs }));
  const play = async () => Buffer.from(await (await fetch(`${base}/rest/stream?id=song-balilah-108`)).arrayBuffer());

  before(async () => {
    const there = await listen(source);
    fetchFn = ((_url: string, init?: RequestInit) => fetch(there, init)) as typeof fetch;
    base = await listen(player);
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-downloads-'));
    asked = 0;
  });
  after(() => {
    for (const s of [source, player]) {
      s.closeAllConnections?.();
      s.close();
    }
  });

  it('is not kept by a download, which says why', async () => {
    for (const [w, why] of [
      ['cut', /./],
      ['ends early', new RegExp(`${size >> 1} of ${size} bytes`)],
      ['goes silent', /nothing more came/],
      ['never answers', /no answer/],
      ['refuses', /HTTP 503/],
    ] as const) {
      way = w;
      const out = await download();
      assert.deepEqual([out.downloaded, out.failed], [0, 1], w);
      assert.match(out.error, why, w);
      assert.deepEqual(await kept(), [], w);
    }
    for (const w of ['whole', 'no length'] as const) {
      way = w;
      fs.rmSync(at(), { force: true });
      assert.equal((await download()).downloaded, 1, w);
      assert.deepEqual(fs.readFileSync(at()), sound, w);
    }
  });

  it('a file cut short by an earlier version is fetched again, and a whole one is not', async () => {
    way = 'whole';
    fs.mkdirSync(path.dirname(at()));
    fs.writeFileSync(at(), sound.subarray(0, 100));
    assert.equal((await download()).downloaded, 1);
    assert.equal((await download()).skipped, 1);
    assert.equal(asked, 1);
  });

  it('a file the source has replaced since its size was read here is whole all the same', async () => {
    way = 'another file';
    assert.equal((await download()).downloaded, 1);
    assert.equal((await download()).skipped, 1);
    assert.equal((await play()).length, 5000);
    way = 'refuses'; // and is played without the source
    assert.equal((await play()).length, 5000);
  });

  it('is not kept from a player, who hears that it was cut, and the server goes on', async () => {
    for (const w of ['cut', 'goes silent'] as const) {
      way = w;
      await assert.rejects(play(), w);
      assert.deepEqual(await kept(), [], w);
    }
    way = 'ends early'; // nothing says that it is not whole but the size known here
    await play();
    assert.deepEqual(await kept(), []);
    for (const w of ['never answers', 'refuses'] as const) {
      way = w;
      assert.match((await play()).toString(), /status="failed"/, w);
    }
    way = 'whole';
    assert.deepEqual(await play(), sound);
    // The player has it all a moment before the file has its name.
    for (let i = 0; i < 100 && !fs.existsSync(at()); i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(await kept(), ['108.mp3']);
    assert.deepEqual(await play(), sound);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
});

describe('waiting', () => {
  it('is for the next piece, not for the whole', async () => {
    let n = 0;
    const slow = new ReadableStream<Uint8Array>({
      pull: async c => {
        await new Promise(r => setTimeout(r, 40));
        if (++n > 6) c.close();
        else c.enqueue(new Uint8Array([n]));
      },
    });
    const got: number[] = [];
    for await (const b of chunksOf(slow, 150)) got.push(...b);
    assert.deepEqual(got, [1, 2, 3, 4, 5, 6]);
  });

  it('ends without an answer', async () => {
    const never = ((_: string, init: RequestInit) =>
      new Promise((_r, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)))) as unknown as typeof fetch;
    await assert.rejects(answerTo('http://nowhere', {}, never, 50), /no answer in 0\.05 seconds/);
  });

  it('every request of a sync has an end', async () => {
    const signals: unknown[] = [];
    const fetchFn = (async (_: string, init?: RequestInit) => {
      signals.push(init?.signal);
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const env = { ...process.env, XDG_CACHE_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-sync-')) };
    const out = JSON.parse(await runSync({}, { all: false, authority: 'sweden', json: true, style, fetchFn, env }));
    assert.deepEqual(out.map((r: { detail: string }) => r.detail), ['offline', 'offline']);
    assert.ok(signals.length >= 2 && signals.every(s => s instanceof AbortSignal));
  });
});

describe('the server’s own place', () => {
  it('is looked up once, and only a request that names another place looks again', async () => {
    const { resolveLocation } = await import('../src/engine/resolver.js');
    // A name nobody lists: looking it up again would be an error.
    const server = createMihrabServer(
      { city: 'Nowhere at all' },
      { host: '127.0.0.1', port: 0, cors: false, version: '0.0.0', location: await resolveLocation({ placeId: 'sweden:stockholm' }) },
    );
    const base = await new Promise<string>(resolve =>
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
    );
    try {
      const place = async (q: string) => ((await (await fetch(`${base}/api/next${q}`)).json()) as { place: string }).place;
      assert.equal(await place(''), 'Stockholm');
      assert.equal(await place('?clock=12h'), 'Stockholm');
      assert.notEqual(await place('?placeId=diyanet:9206'), 'Stockholm');
      assert.equal((await fetch(`${base}/api/next?tz=Europe/Oslo`)).status, 400);
    } finally {
      server.close();
    }
  });
});
