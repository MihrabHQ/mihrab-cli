import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

/** The Home Assistant add-on's start, with a stand-in that says what it was started with. */
function start(options: Record<string, unknown>): { args: string[]; env: Record<string, string> } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-addon-'));
  try {
    fs.chmodSync(dir, 0o755);
    fs.writeFileSync(path.join(dir, 'options.json'), JSON.stringify(options));
    const bin = path.join(dir, 'bin.mjs');
    fs.writeFileSync(bin, 'console.log(JSON.stringify({ args: process.argv.slice(2), env: process.env }))');
    const r = spawnSync(process.execPath, ['homeassistant-addon/run.mjs'], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MIHRAB_DATA_DIR: dir, MIHRAB_BIN: bin },
    });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('Home Assistant add-on', () => {
  it('hands its options over as settings, and no password among the arguments', () => {
    const { args, env } = start({
      city: 'London', country: 'GB', asr: 'hanafi', webhook_url: 'https://x.lan/', webhook_format: 'ntfy',
      before_minutes: 10, subsonic: true, subsonic_pass: 'hemligt', mqtt_url: 'mqtt://b', mqtt_pass: 'hemligt2',
    });
    assert.deepEqual(args, ['serve', '--host', '0.0.0.0', '--port', '3847']);
    assert.equal(env.MIHRAB_CITY, 'London');
    assert.equal(env.MIHRAB_COUNTRY, 'GB');
    assert.equal(env.MIHRAB_ASR, 'hanafi');
    assert.equal(env.MIHRAB_WEBHOOK_FORMAT, 'ntfy');
    assert.equal(env.MIHRAB_BEFORE, '10');
    assert.equal(env.MIHRAB_SUBSONIC_PASS, 'hemligt');
    assert.equal(env.MIHRAB_MQTT_PASS, 'hemligt2');
  });

  it('takes coordinates before a city, and leaves out what is blank', () => {
    const { env } = start({ city: 'Oslo', lat: '40.7', lon: '-74', authority: '', webhook_format: 'auto' });
    assert.equal(env.MIHRAB_LON, '-74');
    assert.equal(env.MIHRAB_CITY, undefined);
    assert.equal(env.MIHRAB_AUTHORITY, undefined);
    assert.equal(env.MIHRAB_WEBHOOK_FORMAT, undefined);
  });
});
