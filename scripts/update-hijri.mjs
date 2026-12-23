/**
 * Writes src/data/hijri.ts: the authorities' printed Hijri month starts
 * (mihrab-methods' hijri.json) and the two rule tables the Mihrab app
 * predicts the months not printed yet by (its src/hijri/data/monthStarts.json).
 *
 *   npm run build && node scripts/update-hijri.mjs [hijri.json] [monthStarts.json]
 *
 * Paths are optional; without them both are read from GitHub's `main`.
 */
import fs from 'node:fs';

const FEED = 'https://raw.githubusercontent.com/MihrabHQ/mihrab-methods/main/hijri.json';
const RULES = 'https://raw.githubusercontent.com/MihrabHQ/Mihrab/main/src/hijri/data/monthStarts.json';

async function read(file, url) {
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const feed = await read(process.argv[2], FEED);
const rules = await read(process.argv[3], RULES);
const { compileHijriFeed } = await import('../dist/src/engine/hijriFeed.js');
const table = ({ year, month, start, lengths }) => ({ year, month, start, lengths });

const ruleTables = { mabims: table(rules.mabims), khgt: table(rules.khgt) };
const tables = await compileHijriFeed(feed, ruleTables);
if (!tables) throw new Error('hijri.json is not a feed this version understands.');

fs.writeFileSync(
  new URL('../src/data/hijri.ts', import.meta.url),
  `// Written by scripts/update-hijri.mjs. Do not edit by hand.
import type { HijriTables, RuleTable } from '../engine/hijri.js';

/** The rules an authority's unprinted months are predicted by, as the Mihrab app has them. */
export const HIJRI_RULES: Record<'mabims' | 'khgt', RuleTable> = ${JSON.stringify(ruleTables, null, 2)};

/** The authorities' calendars, from mihrab-methods' feed. */
export const HIJRI_TABLES: HijriTables = ${JSON.stringify(tables, null, 2)};
`,
);
console.log(`src/data/hijri.ts: feed of ${tables.updated}, ${Object.keys(tables.calendars).length} calendars`);
