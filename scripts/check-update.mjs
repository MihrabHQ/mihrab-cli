/**
 * A standalone program of an old version brings itself to the newest release,
 * as it is on GitHub: `node scripts/check-update.mjs`. Needs Bun.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const file = 'src/version.ts';
const kept = fs.readFileSync(file, 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-old-'));
const bin = path.join(dir, process.platform === 'win32' ? 'mihrab.exe' : 'mihrab');
try {
  fs.writeFileSync(file, kept.replace(/'[\d.]+'/, "'0.0.1'"));
  execFileSync('bun', ['build', './src/entry.ts', '--compile', `--outfile=${bin}`], { stdio: 'inherit' });
} finally {
  fs.writeFileSync(file, kept);
}
const run = (...args) => {
  for (let tries = 1; ; tries++) {
    try {
      return execFileSync(bin, args, { encoding: 'utf8', cwd: dir }).trim();
    } catch (err) {
      // GitHub that did not answer is not a fault here: asked again, twice. Anything else fails at once.
      if (tries === 3 || !/could not be asked for|could not be downloaded: (?!HTTP 4)/.test(String(err.stderr))) throw err;
      console.log(String(err.stderr).trim(), '— again');
      execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 15000)']);
    }
  }
};
assert.equal(run('--version'), '0.0.1');
const { latest, newer, installedBy } = JSON.parse(run('update', '--check', '--json'));
assert.ok(newer);
assert.equal(installedBy, 'program');
assert.equal(run('--version'), '0.0.1', 'a check changes nothing');
assert.equal(JSON.parse(run('update', '--json')).updated, true);
assert.equal(run('--version'), latest);
// Which leaves nothing beside it, but on Windows the one that was running.
assert.deepEqual(fs.readdirSync(dir).filter(name => !name.endsWith('.old')), [path.basename(bin)]);
console.log(`0.0.1 updated itself to ${latest}`);
