import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

/** Every module read before the first line of `entry` runs, its own files by path and packages by name. */
function readAtStart(entry: string, seen = new Set<string>()): Set<string> {
  seen.add(entry);
  const code = fs.readFileSync(path.join(src, entry), 'utf8');
  for (const [, from] of code.matchAll(/^(?:import|export)\b[^;]*?['"]([^'"]+)['"];/gm)) {
    if (!from!.startsWith('.')) seen.add(from!);
    else {
      const next = path.relative(src, path.resolve(src, path.dirname(entry), from!)).replaceAll('\\', '/');
      if (!seen.has(next)) readAtStart(next, seen);
    }
  }
  return seen;
}

describe('what a status bar waits for', () => {
  it('starting reads no command, no recitation and no server', () => {
    const own = [...readAtStart('cli.js')].filter(m => m.endsWith('.js')).sort();
    assert.deepEqual(own, ['cli.js', 'config.js', 'format/ansi.js', 'options.js', 'version.js']);
  });

  it('nor do the commands of every day', () => {
    for (const command of ['next', 'today', 'watch', 'range', 'qibla', 'ramadan']) {
      const all = [...readAtStart(`commands/${command}.js`)];
      assert.ok(all.includes('engine/resolver.js'), command);
      assert.deepEqual(all.filter(m => /recitations|quran|serve|subsonic|mqtt|http/.test(m)), [], command);
    }
  });
});
