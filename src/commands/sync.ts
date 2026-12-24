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
import { hijriCachePath, hijriTables, setHijriTables } from '../engine/hijri.js';
import { compileHijriFeed } from '../engine/hijriFeed.js';
import { resolveLocation } from '../engine/resolver.js';
import { HIJRI_RULES } from '../data/hijri.js';
import { failureReason } from './webhook.js';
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
  /** An authority, or 'hijri' for the authorities' Hijri calendars. */
  authority: Authority | 'hijri';
  status: FetchResult['status'] | 'error';
  detail: string;
}

function writeCacheAtomic(target: string, list: unknown): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(list)}\n`, 'utf8');
  fs.renameSync(tmp, target);
}

const HIJRI_FEED_URL = 'https://raw.githubusercontent.com/MihrabHQ/mihrab-methods/main/hijri.json';

/** The authorities' Hijri month starts: kept when newer than what is in force. */
async function syncHijri(fetchFn: typeof fetch, env: NodeJS.ProcessEnv): Promise<SyncEntry> {
  try {
    const res = await fetchFn(HIJRI_FEED_URL, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { authority: 'hijri', status: 'error', detail: `HTTP ${res.status}` };
    const next = await compileHijriFeed(await res.json(), HIJRI_RULES);
    if (!next) return { authority: 'hijri', status: 'rejected', detail: 'not a feed this version understands' };
    const have = hijriTables(env);
    if (Date.parse(next.updated) <= Date.parse(have.updated)) {
      return { authority: 'hijri', status: 'current', detail: `up to date (${have.updated.slice(0, 10)})` };
    }
    writeCacheAtomic(hijriCachePath(env), next);
    setHijriTables(next);
    return { authority: 'hijri', status: 'updated', detail: `cached the calendars of ${next.updated.slice(0, 10)}` };
  } catch (err) {
    return { authority: 'hijri', status: 'error', detail: failureReason(err) };
  }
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
    // A calculation has no correction list; its Hijri calendar may still have news.
    targets = loc.kind === 'authority' ? [loc.authority] : [];
  }

  const fetchFn = opts.fetchFn ?? fetch;
  const inTime: typeof fetch = (url, init) => fetchFn(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const results: SyncEntry[] = [];
  for (const authority of targets) {
    await loadAuthority(authority, env);
    try {
      const res = await fetchLatestCorrections({
        authority,
        baseUrl: opts.baseUrl,
        fetch: inTime,
        apply: true,
      });
      if (res.status === 'updated') {
        writeCacheAtomic(path.join(cacheDir, `${authority}.json`), res.list);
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
        detail: failureReason(err),
      });
    }
  }

  results.push(await syncHijri(fetchFn, env));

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
