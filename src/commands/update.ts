/**
 * `mihrab update`: the newest release in the place of the program that is
 * running, or, where something else put it there (npm, Homebrew, a container),
 * how that is updated.
 *
 * GitHub is asked only when the reader runs it, and once a week by a server
 * that was started with `--auto-sync`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { Style } from '../format/ansi.js';
import { answerTo, chunksOf } from '../net.js';
import { VERSION } from '../version.js';
import { failureReason } from './webhook.js';

const RELEASES = 'https://github.com/MihrabHQ/mihrab-cli/releases';
const HOW = 'https://github.com/MihrabHQ/mihrab-cli/blob/main/docs/install.md#update';

export type InstalledBy = 'program' | 'npm' | 'homebrew' | 'scoop' | 'container' | 'source';

/** How it came here, by where it is. */
export function installedBy(
  module = import.meta.url,
  execPath = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
): InstalledBy {
  if (env.MIHRAB_CONTAINER) return 'container';
  // Where Bun keeps the code inside a standalone program.
  if (/\/(\$bunfs|~BUN)\//.test(decodeURI(module))) {
    const at = execPath.replaceAll('\\', '/');
    if (/\/(Cellar|Caskroom)\//.test(at)) return 'homebrew';
    if (/\/scoop\/apps\//i.test(at)) return 'scoop';
    return 'program';
  }
  return /\/node_modules\/mihrab-cli\//.test(module) ? 'npm' : 'source';
}

const OTHERWISE: Record<Exclude<InstalledBy, 'program'>, string> = {
  npm: 'npm install -g mihrab-cli@latest',
  homebrew: 'brew upgrade mihrab-cli',
  scoop: 'scoop update mihrab-cli',
  container: `pull the image again and restart the container: ${HOW}`,
  source: 'git pull && npm ci && npm run build',
};

/** The released program for this machine. */
export function assetFor(platform: string, arch: string, musl: boolean): string {
  const os = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[platform];
  // Windows on ARM runs what is made for Intel.
  const cpu = platform === 'win32' ? 'x64' : { x64: 'x64', arm64: 'arm64' }[arch];
  if (!os || !cpu) throw new Error(`There is no Mihrab program for ${platform} ${arch}.`);
  return `mihrab-${os}-${cpu}${os === 'linux' && musl ? '-musl' : ''}${os === 'windows' ? '.exe' : ''}`;
}

/** Alpine and the like have another C library. */
function isMusl(): boolean {
  const has = (pattern: RegExp) =>
    ['/lib', '/lib64'].some(dir => {
      try {
        return fs.readdirSync(dir).some(name => pattern.test(name));
      } catch {
        return false;
      }
    });
  return process.platform === 'linux' && has(/^ld-musl-/) && !has(/^ld-linux/);
}

/** Whether version `a` comes after `b`. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map(v => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i]! > y[i]!;
}

/** The newest release's version, from where GitHub sends one who asks for the latest. */
export async function latestVersion(fetchFn: typeof fetch = fetch): Promise<string> {
  let to = '';
  try {
    const res = await fetchFn(`${RELEASES}/latest`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    to = res.headers.get('location') ?? '';
  } catch (err) {
    throw new Error(`GitHub could not be asked for the newest version: ${failureReason(err)}`);
  }
  const version = /\/releases\/tag\/v(\d+\.\d+\.\d+)$/.exec(to)?.[1];
  if (!version) throw new Error('GitHub did not say which version is the newest. Try again later.');
  return version;
}

export interface UpdateOptions {
  check: boolean;
  json: boolean;
  style: Style;
  onProgress?: (percent: number) => void;
  fetchFn?: typeof fetch;
  /** What is running, for the tests. */
  from?: { version: string; by: InstalledBy; file: string; asset: string };
  versionOf?: (file: string) => string;
  patienceMs?: number;
}

async function get(url: string, fetchFn: typeof fetch): Promise<Response> {
  let res: Response;
  try {
    res = await answerTo(url, {}, fetchFn);
  } catch (err) {
    throw new Error(`${url} could not be downloaded: ${failureReason(err)}`);
  }
  if (!res.ok || !res.body) throw new Error(`${url} could not be downloaded: HTTP ${res.status}`);
  return res;
}

/** Writes the program beside the old one, and gives its SHA-256. */
async function save(res: Response, file: string, onProgress?: (percent: number) => void, patienceMs?: number): Promise<string> {
  const all = Number(res.headers.get('content-length')) || 0;
  const hash = createHash('sha256');
  const out = fs.createWriteStream(file, { flags: 'wx', mode: 0o755 });
  const failed = once(out, 'error').then(([err]) => {
    throw err;
  });
  failed.catch(() => {});
  let have = 0;
  for await (const chunk of chunksOf(res.body!, patienceMs)) {
    hash.update(chunk);
    if (!out.write(chunk)) await Promise.race([once(out, 'drain'), failed]);
    have += chunk.length;
    if (all) onProgress?.(Math.floor((have / all) * 100));
  }
  out.end();
  await Promise.race([once(out, 'close'), failed]);
  return hash.digest('hex');
}

/**
 * A rename on Windows, asked again for ten seconds: a program that was just
 * written and run is held for a moment by whatever looks through new files.
 */
async function renameHeld(from: string, to: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (tries === 20 || !['EBUSY', 'EPERM', 'EACCES'].includes(code)) throw err;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}

/** Windows does not let go of a program that is running, but lets it be renamed. */
async function replace(file: string, by: string): Promise<void> {
  if (process.platform !== 'win32') {
    fs.renameSync(by, file);
    return;
  }
  const old = `${file}.old`;
  fs.rmSync(old, { force: true });
  await renameHeld(file, old);
  try {
    await renameHeld(by, file);
  } catch (err) {
    await renameHeld(old, file);
    throw err;
  }
}

export async function runUpdate(opts: UpdateOptions): Promise<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  const from = opts.from ?? {
    version: VERSION,
    by: installedBy(),
    file: '',
    asset: '',
  };
  const latest = await latestVersion(fetchFn);
  const newer = isNewer(latest, from.version);
  const say = (updated: boolean, text: string) =>
    opts.json ? JSON.stringify({ version: from.version, latest, newer, updated, installedBy: from.by }) : text;

  if (!newer) return say(false, `${opts.style.green('Up to date:')} mihrab ${from.version}`);
  if (from.by !== 'program') return say(false, `mihrab ${latest} is out, and this is ${from.version}. To update: ${OTHERWISE[from.by]}`);
  if (opts.check) return say(false, `mihrab ${latest} is out, and this is ${from.version}. To update: mihrab update`);

  // The file itself, where the command is a link to it.
  const file = from.file || fs.realpathSync(process.execPath);
  const asset = from.asset || assetFor(process.platform, process.arch, isMusl());
  const base = `${RELEASES}/download/v${latest}`;
  const fresh = path.join(path.dirname(file), `.mihrab-${latest}-${process.pid}${path.extname(file)}`);
  try {
    fs.closeSync(fs.openSync(fresh, 'wx', 0o755)); // before 100 MB are fetched for nothing
    fs.rmSync(fresh);
    const sums = await (await get(`${base}/SHA256SUMS.txt`, fetchFn)).text();
    const sum = sums.split('\n').map(line => /^([0-9a-f]{64}) [ *](.+?)\s*$/.exec(line)).find(m => m?.[2] === asset)?.[1];
    if (!sum) throw new Error(`Release ${latest} has no ${asset}.`);
    if ((await save(await get(`${base}/${asset}`, fetchFn), fresh, opts.onProgress, opts.patienceMs)) !== sum) {
      throw new Error('The download is not whole: its checksum is not the one in the release. Nothing was changed.');
    }
    const runs = (opts.versionOf ?? (f => execFileSync(f, ['--version'], { encoding: 'utf8', timeout: 30_000 }).trim()))(fresh);
    if (runs !== latest) throw new Error(`What was downloaded says it is "${runs}". Nothing was changed.`);
    await replace(file, fresh);
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
      const how = process.platform === 'win32' ? 'Run it as an administrator' : 'Run it with sudo: sudo mihrab update';
      throw new Error(`${path.dirname(file)} cannot be written to. ${how}`);
    }
    throw err;
  } finally {
    fs.rmSync(fresh, { force: true });
  }
  return say(true, `${opts.style.green('Updated:')} mihrab ${from.version} → ${latest}`);
}
