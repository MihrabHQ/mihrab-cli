import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runSync } from '../src/commands/sync.js';
import {
  getCacheDir,
  getConfigPath,
  mergeConfig,
  parseEnvConfig,
  readConfig,
  writeConfig,
} from '../src/config.js';
import { createStyle } from '../src/format/ansi.js';

describe('config & sync', () => {
  it('replaces a place whole, and keeps it when only the source is asked for', () => {
    const file = { authority: 'sweden' as const, placeId: 'sweden:stockholm', city: 'Stockholm', clock: '12h' as const };
    assert.deepEqual(mergeConfig(file, {}, { city: 'Oslo' }), { city: 'Oslo', clock: '12h' });
    assert.deepEqual(mergeConfig(file, {}, { lat: 1, lon: 2 }), { lat: 1, lon: 2, clock: '12h' });
    assert.deepEqual(mergeConfig(file, {}, { authority: 'diyanet' }), { ...file, authority: 'diyanet' });
    assert.deepEqual(mergeConfig(file, {}, { method: 'mwl' }), {
      placeId: 'sweden:stockholm', city: 'Stockholm', clock: '12h', method: 'mwl',
    });
    assert.deepEqual(mergeConfig(file, { city: 'Cairo' }, { clock: '24h' }), { city: 'Cairo', clock: '24h' });
  });

  it('refuses coordinates and an Asr that are not ones', () => {
    assert.throws(() => parseEnvConfig({ MIHRAB_LAT: '91' }), /MIHRAB_LAT/);
    assert.throws(() => parseEnvConfig({ MIHRAB_LON: 'east' }), /MIHRAB_LON/);
    assert.throws(() => parseEnvConfig({ MIHRAB_ASR: 'hanfi' }), /Asr/);
  });

  it('does without a home folder, as a service has to', t => {
    t.mock.method(os, 'homedir', () => {
      throw new Error('ENOENT: no such file or directory, uv_os_homedir');
    });
    assert.deepEqual(readConfig(getConfigPath(undefined, {})), {});
    assert.equal(getCacheDir({ XDG_CACHE_HOME: '/var/cache' }), path.join('/var/cache', 'mihrab'));
  });

  it('reads, writes, and merges config with flag > env > file precedence', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-cli-cfg-'));
    try {
      const cfgPath = getConfigPath(undefined, { XDG_CONFIG_HOME: tmpDir });
      assert.equal(cfgPath, path.join(tmpDir, 'mihrab', 'config.json'));

      writeConfig(cfgPath, { authority: 'sweden', placeId: 'sweden:stockholm', clock: '24h' });
      const loaded = readConfig(cfgPath);
      assert.equal(loaded.placeId, 'sweden:stockholm');

      const envCfg = parseEnvConfig({ MIHRAB_CLOCK: '12h', MIHRAB_ASR: 'hanafi' });
      const merged = mergeConfig(loaded, envCfg, { city: 'Gothenburg' });
      assert.equal(merged.clock, '12h');
      assert.equal(merged.asr, 'hanafi');
      assert.equal(merged.city, 'Gothenburg');
      // Flag --city clears stale placeId from file config
      assert.equal(merged.placeId, undefined);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles sync cleanly against a mocked feed without network access', async () => {
    const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-cli-cache-'));
    try {
      const mockFetch: typeof fetch = async () =>
        new Response('not found', { status: 404, statusText: 'Not Found' });

      const out = await runSync(
        { authority: 'sweden', placeId: 'sweden:stockholm' },
        {
          all: false,
          authority: 'sweden',
          fetchFn: mockFetch,
          json: true,
          style: createStyle(false),
          env: { XDG_CACHE_HOME: tmpCache },
        },
      );
      const parsed = JSON.parse(out) as Array<{ authority: string; status: string }>;
      assert.deepEqual(parsed.map(p => p.authority), ['sweden', 'hijri']);
      assert.ok(parsed.every(p => p.status === 'rejected' || p.status === 'error'));
      assert.equal(parsed[0]!.authority, 'sweden');
      assert.equal(parsed[0]!.status, 'rejected');
    } finally {
      fs.rmSync(tmpCache, { recursive: true, force: true });
    }
  });
});
