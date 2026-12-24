import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createMihrabServer } from '../src/commands/serve.js';
import { assetFor, installedBy, isNewer, latestVersion, runUpdate, type InstalledBy } from '../src/commands/update.js';
import { createStyle } from '../src/format/ansi.js';

const style = createStyle(false);
const program = Buffer.from('the new program');

/** GitHub, as far as an update asks it. */
function github(opts: { latest?: string; body?: Buffer; sums?: string } = {}) {
  const asked: string[] = [];
  const latest = opts.latest ?? '0.3.0';
  const sum = createHash('sha256').update(program).digest('hex');
  const fetchFn = (async (url: string | URL | Request) => {
    const at = String(url).replace('https://github.com/MihrabHQ/mihrab-cli/releases', '');
    asked.push(at);
    if (at === '/latest') return new Response(null, { status: 302, headers: { location: `https://github.com/MihrabHQ/mihrab-cli/releases/tag/v${latest}` } });
    if (at === `/download/v${latest}/SHA256SUMS.txt`) return new Response(opts.sums ?? `${'0'.repeat(64)}  mihrab-linux-x64-musl\n${sum}  mihrab-linux-x64\n`);
    if (at === `/download/v${latest}/mihrab-linux-x64`) return new Response(new Uint8Array(opts.body ?? program));
    return new Response('', { status: 404 });
  }) as typeof fetch;
  return { asked, fetchFn };
}

function installed(by: InstalledBy = 'program', version = '0.1.0') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-update-'));
  const file = path.join(dir, 'mihrab');
  fs.writeFileSync(file, 'the old program', { mode: 0o755 });
  return { dir, from: { version, by, file, asset: 'mihrab-linux-x64' } };
}

describe('mihrab update', () => {
  it('puts the newest program in the place of the old one', async () => {
    const { dir, from } = installed();
    const percent: number[] = [];
    const out = await runUpdate({ check: false, json: false, style, from, versionOf: () => '0.3.0', onProgress: p => percent.push(p), ...github() });
    assert.equal(out, 'Updated: mihrab 0.1.0 → 0.3.0');
    assert.equal(fs.readFileSync(from.file, 'utf8'), 'the new program');
    if (process.platform !== 'win32') assert.equal(fs.statSync(from.file).mode & 0o111, 0o111);
    assert.deepEqual(fs.readdirSync(dir).filter(f => !f.endsWith('.old')), ['mihrab']);
  });

  it('leaves the old one as it was when the new one is not whole, not there, or does not run', async () => {
    for (const [gh, versionOf, why] of [
      [github({ body: Buffer.from('cut') }), () => '0.3.0', /checksum/],
      [github({ sums: 'nothing here\n' }), () => '0.3.0', /has no mihrab-linux-x64/],
      [github(), () => '0.2.0', /says it is "0\.2\.0"/],
      [github(), () => assert.fail('cannot run'), /cannot run/],
    ] as const) {
      const { dir, from } = installed();
      await assert.rejects(runUpdate({ check: false, json: false, style, from, versionOf, ...gh }), why);
      assert.equal(fs.readFileSync(from.file, 'utf8'), 'the old program');
      assert.deepEqual(fs.readdirSync(dir), ['mihrab']);
    }
  });

  it('downloads nothing when it is the newest, newer than that, or only asked', async () => {
    for (const [version, check, says] of [['0.3.0', false, /^Up to date/], ['0.10.0', false, /^Up to date/], ['0.1.0', true, /0\.3\.0 is out.*mihrab update$/]] as const) {
      const { from } = installed('program', version);
      const gh = github();
      assert.match(await runUpdate({ check, json: false, style, from, ...gh }), says);
      assert.deepEqual(gh.asked, ['/latest']);
    }
  });

  it('says how it is done where something else installed it', async () => {
    for (const [by, how] of [['npm', 'npm install -g'], ['homebrew', 'brew upgrade'], ['scoop', 'scoop update'], ['container', 'pull the image'], ['source', 'git pull']] as const) {
      const { from } = installed(by);
      const gh = github();
      assert.ok((await runUpdate({ check: false, json: false, style, from, ...gh })).includes(how), by);
      assert.deepEqual(gh.asked, ['/latest']);
    }
  });

  it('answers in JSON', async () => {
    const { from } = installed();
    assert.deepEqual(JSON.parse(await runUpdate({ check: true, json: true, style, from, ...github() })), {
      version: '0.1.0', latest: '0.3.0', newer: true, updated: false, installedBy: 'program',
    });
  });

  it('knows how it was installed by where it is', () => {
    const bun = 'file:///$bunfs/root/mihrab-darwin-arm64';
    assert.equal(installedBy(bun, '/home/a/.local/bin/mihrab', {}), 'program');
    assert.equal(installedBy('file:///B:/~BUN/root/mihrab.exe', 'C:\\Users\\a\\AppData\\Local\\Programs\\mihrab\\mihrab.exe', {}), 'program');
    assert.equal(installedBy(bun, '/opt/homebrew/Cellar/mihrab-cli/0.1.0/bin/mihrab', {}), 'homebrew');
    assert.equal(installedBy('file:///B:/~BUN/root/mihrab.exe', 'C:\\Users\\a\\scoop\\apps\\mihrab-cli\\current\\mihrab.exe', {}), 'scoop');
    assert.equal(installedBy('file:///usr/lib/node_modules/mihrab-cli/dist/src/commands/update.js', '/usr/bin/node', {}), 'npm');
    assert.equal(installedBy('file:///app/dist/src/commands/update.js', '/usr/local/bin/node', { MIHRAB_CONTAINER: '1' }), 'container');
    assert.equal(installedBy(undefined, undefined, {}), 'source');
  });

  it('names the released program for each machine', () => {
    assert.equal(assetFor('linux', 'arm64', true), 'mihrab-linux-arm64-musl');
    assert.equal(assetFor('darwin', 'x64', false), 'mihrab-darwin-x64');
    assert.equal(assetFor('win32', 'arm64', false), 'mihrab-windows-x64.exe');
    assert.throws(() => assetFor('linux', 'arm', false), /no Mihrab program/);
    // Every one of them is made by the release.
    const made = fs.readFileSync('.github/workflows/release.yml', 'utf8');
    for (const [os_, arch, musl] of [['linux', 'x64', false], ['linux', 'x64', true], ['linux', 'arm64', false], ['linux', 'arm64', true], ['darwin', 'x64', false], ['darwin', 'arm64', false], ['win32', 'x64', false]] as const) {
      assert.ok(made.includes(`artifact: ${assetFor(os_, arch, musl)},`), assetFor(os_, arch, musl));
    }
  });

  it('compares versions by their numbers', () => {
    assert.ok(isNewer('0.10.0', '0.9.9') && isNewer('1.0.0', '0.99.0') && !isNewer('0.1.0', '0.1.0') && !isNewer('0.1.9', '0.2.0'));
  });

  it('does not take any answer for a version', async () => {
    await assert.rejects(latestVersion((async () => new Response('', { status: 200 })) as typeof fetch), /did not say/);
    await assert.rejects(latestVersion((async () => { throw new Error('offline'); }) as typeof fetch), /offline/);
  });

  it('a server that has looked tells it on its page and to the Nextcloud app', async () => {
    for (const [latest, shown] of [['0.3.0', true], ['0.1.0', false], [null, false]] as const) {
      const server = createMihrabServer({ placeId: 'sweden:stockholm' }, { host: '127.0.0.1', port: 0, cors: false, version: '0.1.0', latest: () => latest });
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      assert.equal(((await (await fetch(`${base}/health`)).json()) as { latest: string | null }).latest, latest);
      assert.equal((await (await fetch(base)).text()).includes('is out: how to update'), shown);
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
});
