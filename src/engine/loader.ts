import fs from 'node:fs';
import path from 'node:path';
import {
  AUTHORITIES,
  applyCorrections,
  isCorrectionsFile,
  methodInfo,
  type Authority,
} from 'mihrab-methods/core';
import { getCorrectionsCacheDir } from '../config.js';

/**
 * One import per authority, written out: a bundler (the standalone binaries)
 * only packs an import whose path it can read, and `import(`mihrab-methods/${id}`)`
 * worked from npm and failed in every binary. A new authority missing here is
 * a type error.
 */
const LOADERS: Record<Authority, () => Promise<unknown>> = {
  sweden: () => import('mihrab-methods/sweden'),
  diyanet: () => import('mihrab-methods/diyanet'),
  morocco: () => import('mihrab-methods/morocco'),
  algeria: () => import('mihrab-methods/algeria'),
  indonesia: () => import('mihrab-methods/indonesia'),
  turkiyetakvimi: () => import('mihrab-methods/turkiyetakvimi'),
  kazakhstan: () => import('mihrab-methods/kazakhstan'),
  egypt: () => import('mihrab-methods/egypt'),
  brunei: () => import('mihrab-methods/brunei'),
  qatar: () => import('mihrab-methods/qatar'),
  kuwait: () => import('mihrab-methods/kuwait'),
  jordan: () => import('mihrab-methods/jordan'),
  tatarstan: () => import('mihrab-methods/tatarstan'),
  cdum: () => import('mihrab-methods/cdum'),
  albania: () => import('mihrab-methods/albania'),
  bulgaria: () => import('mihrab-methods/bulgaria'),
  banuri: () => import('mihrab-methods/banuri'),
  uae: () => import('mihrab-methods/uae'),
  tehran: () => import('mihrab-methods/tehran'),
  wifaq: () => import('mihrab-methods/wifaq'),
  tunisia: () => import('mihrab-methods/tunisia'),
  saudi: () => import('mihrab-methods/saudi'),
  norway: () => import('mihrab-methods/norway'),
  maldives: () => import('mihrab-methods/maldives'),
  oman: () => import('mihrab-methods/oman'),
  srilanka: () => import('mihrab-methods/srilanka'),
  iggo: () => import('mihrab-methods/iggo'),
  mjc: () => import('mihrab-methods/mjc'),
};

const loadedAuthorities = new Set<Authority>();
let allLoaded = false;

export function isValidAuthority(value: string): value is Authority {
  return (AUTHORITIES as readonly string[]).includes(value);
}

function applyCachedCorrectionsIfNewer(authority: Authority, env: NodeJS.ProcessEnv = process.env): void {
  const cachePath = path.join(getCorrectionsCacheDir(env), `${authority}.json`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return;
  }
  if (!isCorrectionsFile(parsed)) return;
  try {
    const info = methodInfo(authority);
    // Only apply a cached list that extends or matches the bundled span.
    if (parsed.to >= info.corrections.to) {
      applyCorrections(authority, parsed, info.revision);
    }
  } catch {
    // Ignore a malformed cache; the bundled list remains active.
  }
}

/**
 * Loads a single authority from `mihrab-methods/<authority>`, so status-bar
 * commands do not read every authority's place table.
 */
export async function loadAuthority(
  authority: Authority,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (loadedAuthorities.has(authority)) return;
  await LOADERS[authority]();
  loadedAuthorities.add(authority);
  applyCachedCorrectionsIfNewer(authority, env);
}

/** Loads every authority (for `places`, `authorities`, `init`, or a city with no authority). */
export async function loadAllAuthorities(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (allLoaded) return;
  await Promise.all(AUTHORITIES.map(a => loadAuthority(a, env)));
  allLoaded = true;
}
