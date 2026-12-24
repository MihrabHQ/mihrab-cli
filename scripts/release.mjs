/**
 * Cuts a release: `node scripts/release.mjs <version> [--dry-run]`.
 *
 * Writes the version everywhere it stands (package.json and its lock,
 * src/version.ts, the Home Assistant add-on, the HexOS script), dates what is
 * under "Unreleased" in the changelog, runs the preflight, commits, tags and
 * pushes. .github/workflows/release.yml does the rest: the image, the programs
 * and the GitHub release, and npm once there is a way in.
 *
 * HexOS needs nothing after its catalogue has the script: it looks at the
 * image's tags every morning and offers the new one itself.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const [version, flag] = process.argv.slice(2);
const dry = flag === '--dry-run';
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const stop = why => {
  console.error(`release: ${why}`);
  process.exit(1);
};

if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || (flag && !dry)) stop('usage: node scripts/release.mjs <x.y.z> [--dry-run]');
if (run('git', 'status', '--porcelain')) stop('there are changes that are not committed');
if (run('git', 'branch', '--show-current') !== 'main') stop('not on main');
run('git', 'fetch', '--quiet', '--tags', 'origin');
if (run('git', 'rev-parse', 'HEAD') !== run('git', 'rev-parse', 'origin/main')) stop('main is not what origin has');
if (run('git', 'tag', '--list', `v${version}`)) stop(`v${version} is there already`);

const before = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const order = v => v.split('.').reduce((n, part) => n * 1e4 + Number(part), 0);
if (order(version) <= order(before)) stop(`${version} is not after ${before}`);

const edit = (file, change) => {
  const text = fs.readFileSync(file, 'utf8');
  const next = change(text);
  if (next === text) stop(`${file} says nothing of ${before}`);
  fs.writeFileSync(file, next);
};
const patch = v => v.replace(/\d+$/, n => String(Number(n) + 1));

edit('CHANGELOG.md', t => {
  const notes = /^## Unreleased\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(t)?.[1].trim();
  if (!notes) stop('there is nothing under "Unreleased" in CHANGELOG.md');
  return t.replace('## Unreleased\n', `## Unreleased\n\n## ${version} (${new Date().toISOString().slice(0, 10)})\n`);
});
for (const file of ['package.json', 'package-lock.json']) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.version = version;
  if (json.packages) json.packages[''].version = version;
  fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
}
edit('src/version.ts', t => t.replace(before, version));
edit('homeassistant-addon/config.yaml', t => t.replace(/^version: .*$/m, `version: "${version}"`));
edit('homeassistant-addon/Dockerfile', t => t.replace(/^(FROM .*):[\d.]+$/m, `$1:${version}`));
edit('hexos/mihrab.json', t => {
  const json = JSON.parse(t);
  json.metadata.version = version;
  json.app_values.image.tag = version;
  json.script.version = patch(json.script.version);
  json.script.changeLog = `Runs ghcr.io/mihrabhq/mihrab-cli ${version}.`;
  return `${JSON.stringify(json, null, 2)}\n`;
});

const { NODE_ENV: _, ...env } = process.env;
execFileSync('npm', ['run', 'preflight'], { stdio: 'inherit', env });
if (dry) {
  console.log(run('git', 'diff', '--stat'));
  run('git', 'restore', '.');
  console.log(`${version} could be released. Nothing was kept, committed or pushed.`);
} else {
  run('git', 'commit', '--quiet', '--all', '-m', `Release ${version}`);
  run('git', 'tag', '-a', `v${version}`, '-m', version);
  run('git', 'push', '--quiet', '--atomic', 'origin', 'main', `v${version}`);
  console.log(`v${version} is on its way: gh run watch -R MihrabHQ/mihrab-cli`);
}
