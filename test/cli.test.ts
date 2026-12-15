import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const BIN = path.resolve(process.cwd(), 'bin/mihrab.js');

function runCli(args: string[], envExtra: NodeJS.ProcessEnv = {}): string {
  return execFileSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', ...envExtra },
  });
}

describe('CLI end-to-end', () => {
  it('prints version and help', () => {
    const ver = runCli(['--version']).trim();
    assert.match(ver, /^\d+\.\d+\.\d+$/);
    const help = runCli(['--help']);
    assert.ok(help.includes('mihrab — offline-first Islamic prayer times CLI'));
  });

  it('supports init, today, next --waybar, month --ics, qibla, and authorities offline', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-cli-e2e-'));
    const cfgPath = path.join(tmpDir, 'config.json');
    try {
      const initOut = runCli(['init', '--city', 'Stockholm', '--authority', 'sweden', '--config', cfgPath]);
      assert.ok(initOut.includes('Stockholm'));

      const todayJson = JSON.parse(runCli(['2026-12-15', '--json', '--night', '--config', cfgPath]));
      assert.equal(todayJson.place.name, 'Stockholm');
      assert.equal(todayJson.source.authority, 'sweden');
      assert.equal(todayJson.source.status, 'certified');
      assert.ok(todayJson.night.midnight.printed);
      assert.ok(todayJson.night.lastThird.printed);

      const wb = JSON.parse(runCli(['next', '--waybar', '--config', cfgPath]));
      assert.ok(typeof wb.text === 'string' && wb.text.length > 0);
      assert.ok(['normal', 'soon', 'now'].includes(wb.class));

      const ics = runCli(['month', '2026-12', '--ics', '--alarm', '5', '--duration', '20', '--busy', '--config', cfgPath]);
      assert.ok(ics.includes('BEGIN:VCALENDAR'));
      assert.ok(ics.includes('TRIGGER:-PT5M'));
      assert.ok(ics.includes('TRANSP:OPAQUE'));

      const ramadan = JSON.parse(runCli(['ramadan', '1448', '--json', '--config', cfgPath]));
      assert.equal(ramadan.hijriYear, 1448);
      assert.ok(ramadan.daysCount === 29 || ramadan.daysCount === 30);
      assert.equal(ramadan.days.length, ramadan.daysCount);
      assert.ok(ramadan.days[0].fastDuration);

      const qibla = JSON.parse(runCli(['qibla', '--json', '--config', cfgPath]));
      assert.equal(qibla.compass, 'SSE');

      const auths = JSON.parse(runCli(['authorities', '--json']));
      assert.ok(Array.isArray(auths) && auths.length >= 28);

      const bashComp = runCli(['completions', 'bash']);
      assert.ok(bashComp.includes('_mihrab_completions'));

      const cfgJson = JSON.parse(runCli(['config', '--json', '--config', cfgPath]));
      assert.equal(cfgJson.configExists, true);
      assert.equal(cfgJson.effective.authority, 'sweden');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
