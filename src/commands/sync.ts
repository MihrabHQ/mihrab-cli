import fs from 'node:fs';
import path from 'node:path';
import {
  AUTHORITIES,
  fetchLatestCorrections,
  type Authority,
  type FetchResult,
} from 'mihrab-methods/core';
import { getCorrectionsCacheDir, type MihrabConfig } from '../config.js';
import { isValidAuthority, loadAuthority } from '../engine/loader.js';
import { resolveLocation } from '../engine/resolver.js';
import type { Style } from '../format/ansi.js';

export interface SyncOptions {
  all: boolean;
  authority?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  json: boolean;
  style: Style;
  env?: NodeJS.ProcessEnv;
}

export interface SyncEntry {
  authority: Authority;
  status: FetchResult['status'] | 'error';
  detail: string;
}

function writeCacheAtomic(dir: string, authority: Authority, list: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `${authority}.json`);
  const tmp = `${target}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(list)}\n`, 'utf8');
  fs.renameSync(tmp, target);
}

export async function runSync(cfg: MihrabConfig, opts: SyncOptions): Promise<string> {
  const env = opts.env ?? process.env;
  const cacheDir = getCorrectionsCacheDir(env);

  let targets: Authority[];
  if (opts.all) {
    targets = [...AUTHORITIES];
  } else if (opts.authority) {
    if (!isValidAuthority(opts.authority)) {
      throw new Error(`Unknown authority "${opts.authority}".`);
    }
    targets = [opts.authority];
  } else {
    const loc = await resolveLocation(cfg, env);
    if (loc.kind !== 'authority') {
      throw new Error(
        'Configured location uses a fallback method, which has no correction list. Pass --authority <id> or --all.',
      );
    }
    targets = [loc.authority];
  }

  const results: SyncEntry[] = [];
  for (const authority of targets) {
    await loadAuthority(authority, env);
    try {
      const res = await fetchLatestCorrections({
        authority,
        baseUrl: opts.baseUrl,
        fetch: opts.fetchFn,
        apply: true,
      });
      if (res.status === 'updated') {
        writeCacheAtomic(cacheDir, authority, res.list);
        results.push({
          authority,
          status: 'updated',
          detail: `cached ${res.summary.from}..${res.summary.to} (${res.summary.entries} entries, ${res.integrity})`,
        });
      } else if (res.status === 'current') {
        results.push({
          authority,
          status: 'current',
          detail: `up to date (${res.have.from}..${res.have.to})`,
        });
      } else if (res.status === 'method-moved') {
        results.push({
          authority,
          status: 'method-moved',
          detail: `remote revision ${res.remoteRevision} — upgrade mihrab-cli`,
        });
      } else if (res.status === 'uncertified') {
        results.push({
          authority,
          status: 'uncertified',
          detail: `remote tables not yet certified; kept ${res.have.from}..${res.have.to}`,
        });
      } else {
        results.push({
          authority,
          status: 'rejected',
          detail: res.reason,
        });
      }
    } catch (err) {
      results.push({
        authority,
        status: 'error',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (opts.json) {
    return JSON.stringify(results, null, 2);
  }

  return results
    .map(r => {
      const tag =
        r.status === 'updated'
          ? opts.style.green(r.status.padEnd(12))
          : r.status === 'current'
            ? opts.style.dim(r.status.padEnd(12))
            : opts.style.yellow(r.status.padEnd(12));
      return `${opts.style.bold(r.authority.padEnd(16))} ${tag} ${r.detail}`;
    })
    .join('\n');
}
