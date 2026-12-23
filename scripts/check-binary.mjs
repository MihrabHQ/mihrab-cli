/** Runs a standalone binary as a user would: `node scripts/check-binary.mjs <binary>`. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bin = path.resolve(process.argv[2]);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-bin-'));
const env = { ...process.env, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, NO_COLOR: '1' };
// Away from the repository: a binary must not find its packages there.
const run = (...args) => execFileSync(bin, args, { env, cwd: home, encoding: 'utf8' }).trim();

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(run('--version'), version);
const authorities = JSON.parse(run('authorities', '--json'));
assert.ok(authorities.length >= 28);
for (const { id } of authorities) {
  const [place] = JSON.parse(run('places', '--authority', id, '--limit', '1', '--json')).places;
  const day = JSON.parse(run('2026-12-23', '--place-id', place.id, '--json'));
  assert.equal(day.source.authority, id);
  assert.match(day.times.fajr.printed, /^\d\d:\d\d$/);
}
run('init', '--city', 'Stockholm');
assert.match(run('next', '--tmux'), /^\w+ \d\d:\d\d \(/);
assert.equal(JSON.parse(run('--lat', '40.7128', '--lon', '-74.006', '--json')).clock.zone, 'America/New_York');
fs.rmSync(home, { recursive: true, force: true });
console.log(`${path.basename(bin)} ${version}: every authority answers`);
