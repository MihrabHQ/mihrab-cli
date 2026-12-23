import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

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

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-cli-home-'));
  after(() => fs.rmSync(home, { recursive: true, force: true }));
  // Its own settings and cache, on a computer that is somewhere else entirely.
  const env = { ...process.env, NO_COLOR: '1', XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, TZ: 'Pacific/Auckland' };
  const run = (...args: string[]) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env });
  const ok = (...args: string[]) => {
    const r = run(...args);
    assert.equal(r.status, 0, `mihrab ${args.join(' ')}\n${r.stderr}`);
    return r.stdout;
  };
  const refused = (...args: string[]) => {
    const r = run(...args);
    assert.notEqual(r.status, 0, `mihrab ${args.join(' ')} was taken`);
    assert.match(r.stderr, /^mihrab: /);
    assert.doesNotMatch(r.stderr, /\n\s+at /, 'a stack trace is not an answer');
    return r.stderr;
  };

  it('runs every example in the README', () => {
    ok('init', '--city', 'Stockholm');
    const readme = fs.readFileSync('README.md', 'utf8').replace(/\r/g, '');
    const examples = [...readme.matchAll(/^(mihrab(?: [^\n#>|]*)?)/gm)]
      .map(m => m[1]!.trim())
      .filter(line => /^mihrab( |$)/.test(line) && !/^mihrab (init$|watch|serve|sync|caldav)/.test(line));
    assert.ok(examples.length >= 18, `${examples.length} examples`);
    for (const line of examples) {
      const args = [...line.slice(6).matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]!);
      assert.ok(ok(...args).length > 0, line);
    }
  });

  it('answers for another place once one is configured', () => {
    ok('init', '--city', 'Stockholm');
    assert.match(ok('--city', 'Oslo'), /^Oslo, Norway/);
    assert.match(ok('--authority', 'diyanet'), /Diyanet/);
    assert.match(ok('--method', 'mwl'), /^Stockholm, Sweden[^]*fallback/);
  });

  it('takes a longitude west of Greenwich, written either way', () => {
    for (const args of [['--lat', '40.7128', '--lon', '-74.006'], ['--lat=40.7128', '--lon=-74.006']]) {
      const day = JSON.parse(ok(...args, '--json'));
      assert.equal(day.clock.zone, 'America/New_York');
    }
    assert.equal(JSON.parse(ok('--lat', '-33.92', '--lon', '18.42', '--json')).source.authority, 'mjc');
  });

  it('says what is wrong, in a line, and fails', () => {
    assert.match(refused('--city', 'London'), /United Kingdom/);
    assert.match(refused('--lat', '95', '--lon', '1'), /--lat/);
    assert.match(refused('--asr', 'x'), /Asr/);
    assert.match(refused('next', '--alarm', 'soon'), /--alarm/);
    assert.match(refused('2026-02-30'), /2026-02-30/);
    assert.match(refused('today', 'tomorrow'), /tomorrow/);
    assert.match(refused('--nonsense'), /nonsense/);
    assert.match(refused('--authority', 'atlantis'), /atlantis/);
    assert.match(refused('--hijri', 'julian'), /Hijri/);
  });

  it('offers every option in the completions', () => {
    for (const shell of ['bash', 'zsh', 'fish']) {
      const out = ok('completions', shell);
      for (const o of ['country', 'hijri', 'webhook-format', 'mqtt-prefix']) assert.ok(out.includes(o), `${shell}: ${o}`);
    }
  });

  it('keeps counting where there is nothing to show a notification with', { skip: process.platform === 'win32' }, async () => {
    const child = spawn(process.execPath, [BIN, 'watch', '--notify', '--city', 'Stockholm'], { env: { ...env, PATH: '/nowhere' } });
    let out = '';
    child.stdout.on('data', c => (out += c));
    await new Promise(r => setTimeout(r, 2500));
    assert.equal(child.exitCode, null);
    child.kill('SIGTERM');
    const code = await new Promise(r => child.on('exit', r));
    assert.equal(code, 0);
    assert.equal(out.match(/Stockholm, Sweden/g)?.length, 1, 'into a pipe, once and not every second');
  });
});
