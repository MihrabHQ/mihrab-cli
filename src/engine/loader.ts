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

const loadedAuthorities = new Set<Authority>();
let allLoaded = false;

export function isValidAuthority(value: string): value is Authority {
  return (AUTHORITIES as readonly string[]).includes(value);
}

function applyCachedCorrectionsIfNewer(authority: Authority, env: NodeJS.ProcessEnv = process.env): void {
  const cachePath = path.join(getCorrectionsCacheDir(env), `${authority}.json`);
  let raw: string;
  try {
    raw = fs.readFileSync(cachePath, 'utf8');
  } catch {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isCorrectionsFile(parsed)) return;
  try {
    const info = methodInfo(authority);
    // Only apply cached list if it extends or matches the bundled span.
    if (parsed.to >= info.corrections.to) {
      applyCorrections(authority, parsed, info.revision);
    }
  } catch {
    // Ignore malformed cache; bundled list remains active.
  }
}

/**
 * Dynamically loads a single authority subpath from `mihrab-methods/<authority>`
 * so fast status-bar commands avoid importing all 28 authorities' place tables.
 */
export async function loadAuthority(
  authority: Authority,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (loadedAuthorities.has(authority)) return;
  await import(`mihrab-methods/${authority}`);
  loadedAuthorities.add(authority);
  applyCachedCorrectionsIfNewer(authority, env);
}

/** Loads all 28 authorities (used for `places`, `authorities`, `init`, or unscoped `--city`). */
export async function loadAllAuthorities(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (allLoaded) return;
  await import('mihrab-methods');
  for (const a of AUTHORITIES) {
    loadedAuthorities.add(a);
    applyCachedCorrectionsIfNewer(a, env);
  }
  allLoaded = true;
}
