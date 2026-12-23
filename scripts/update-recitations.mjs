/**
 * Writes src/data/recitations.ts: the surahs and the whole-surah recitations,
 * with each file's exact length, size and where its sound begins.
 *
 *   node scripts/update-recitations.mjs <path to the Mihrab app's repository>
 *
 * Names, lengths and sizes are the app's own (src/quran). Where the sound
 * begins (past the file's own tag) and its copyright notice are read from the
 * first bytes of each file at the source, 114 a recitation.
 */
import fs from 'node:fs';
import path from 'node:path';

const app = process.argv[2];
if (!app) throw new Error('Usage: node scripts/update-recitations.mjs <path to the Mihrab repository>');
const read = file => fs.readFileSync(path.join(app, file), 'utf8');

const surahs = [...read('src/quran/quran.ts').matchAll(/\{ number: (\d+), romanized: (['"])(.+?)\2, arabic: '(.+?)', english: .+?, ayahCount: (\d+)/g)].map(
  m => [m[3], m[4], Number(m[5])],
);
if (surahs.length !== 114) throw new Error(`${surahs.length} surahs`);

const RIWAYAT = { undefined: 'hafs', warsh: 'warsh', qalun: 'qalun', shubah: 'shubah' };
const source = read('src/quran/audio/reciters.ts');
const recitations = [...source.matchAll(/\{\s+id: '([\w-]+)',\s+name: (['"])(.+?)\2,\s+arabicName: '(.+?)',([^}]*?)surahFiles: \{ server: `\$\{MQ\}([\w/-]+)`/g)]
  .map(m => ({
    id: m[1],
    // "Mahmoud Khalil Al-Husary (Warsh)": the reading is the album's, and the reciter is one person.
    name: m[3].replace(/ \([^)]+\)$/, ''),
    arabicName: m[4],
    riwayah: RIWAYAT[/riwayah: '(\w+)'/.exec(m[5])?.[1]],
    folder: m[6],
    table: JSON.parse(read(`src/quran/data/surahRecitations/${m[1]}.json`)),
  }))
  // A recitation with a surah missing is not one to hand out as whole.
  .filter(r => !r.table.x?.length)
  .sort((a, b) => a.name.localeCompare(b.name) || a.riwayah.localeCompare(b.riwayah));

/** How long the sound is, by its first frame: the count of frames where it has one (Xing), else its constant bit rate. */
function secondsOf(b, bytes) {
  const v1 = ((b[1] >> 3) & 3) === 3;
  const rate = [44100, 48000, 32000][(b[2] >> 2) & 3] / (v1 ? 1 : ((b[1] >> 3) & 3) === 2 ? 2 : 4);
  const kbps = (v1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[b[2] >> 4];
  const at = b.subarray(0, 200).toString('latin1').search(/Xing|Info/);
  if (at > 0 && b[at + 7] & 1) return (b.readUInt32BE(at + 8) * (v1 ? 1152 : 576)) / rate;
  return (bytes * 8) / (kbps * 1000);
}

async function head(url) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: { Range: 'bytes=0-131071' }, signal: AbortSignal.timeout(30_000) });
      const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
      const b = Buffer.from(await res.arrayBuffer());
      if (res.status !== 206 || !total) throw new Error(`HTTP ${res.status}`);
      const safe = i => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
      let start = 0;
      let copyright = '';
      if (b.toString('latin1', 0, 3) === 'ID3') {
        start = 10 + safe(6);
        for (let p = 10; p < start - 10 && /^[A-Z0-9]{4}$/.test(b.toString('latin1', p, p + 4)); ) {
          const size = b[3] === 3 ? b.readUInt32BE(p + 4) : safe(p + 4);
          if (b.toString('latin1', p, p + 4) === 'TCOP') {
            const enc = ['latin1', 'utf-16', 'utf-16be', 'utf-8'][b[p + 10]];
            copyright = new TextDecoder(enc).decode(b.subarray(p + 11, p + 10 + size)).replace(/\0/g, '').trim();
          }
          p += 10 + size;
        }
      }
      if (b[start] !== 0xff || (b[start + 1] & 0xe0) !== 0xe0) throw new Error('the sound does not begin after the tag');
      return { total, start, copyright, seconds: secondsOf(b.subarray(start), total - start) };
    } catch (err) {
      if (tries >= 3) throw new Error(`${url}: ${err.message}`);
    }
  }
}

const uint = (list, bytes) => {
  const out = Buffer.alloc(list.length * bytes);
  list.forEach((n, i) => out.writeUIntBE(n, i * bytes, bytes));
  return out.toString('base64');
};
const copyrights = [''];
const lines = [];
for (const r of recitations) {
  const heads = [];
  for (let from = 1; from <= 114; from += 12) {
    const batch = Array.from({ length: Math.min(12, 115 - from) }, (_, i) => from + i);
    heads.push(
      ...(await Promise.all(
        batch.map(n => head(`https://cdn.mp3quran.net/audio/${r.folder}${String(n).padStart(3, '0')}.mp3`)),
      )),
    );
  }
  const sizes = Buffer.from(r.table.z, 'base64');
  const lengths = Buffer.from(r.table.d, 'base64');
  heads.forEach(({ total, seconds }, i) => {
    const was = sizes.readUInt32BE(i * 4);
    const length = lengths.readUIntBE(i * 3, 3) / 100;
    if (total !== was) {
      // The source has replaced the file since the app measured it: its length is the new file's own.
      console.warn(`${r.id} ${i + 1}: ${total} bytes at the source, ${was} in the app; ${seconds.toFixed(2)} s, was ${length} s`);
      lengths.writeUIntBE(Math.round(seconds * 100), i * 3, 3);
      sizes.writeUInt32BE(total, i * 4);
    }
    if (Math.abs(seconds - length) > Math.max(1, length * 0.02)) throw new Error(`${r.id} ${i + 1}: ${seconds} s is another recording than ${length} s`);
  });
  const notices = heads.map(({ copyright: c }) => {
    if (!copyrights.includes(c)) copyrights.push(c);
    return copyrights.indexOf(c);
  });
  lines.push(
    `  {\n    id: '${r.id}',\n    name: ${JSON.stringify(r.name)},\n    arabicName: '${r.arabicName}',\n    riwayah: '${r.riwayah}',\n    folder: '${r.folder}',\n` +
      `    lengths:\n      '${lengths.toString('base64')}',\n    sizes:\n      '${sizes.toString('base64')}',\n    starts:\n      '${uint(heads.map(h => h.start), 3)}',\n    notices: '${notices.join('')}',\n  },`,
  );
}
fs.writeFileSync(
  new URL('../src/data/recitations.ts', import.meta.url),
  `// Generated by scripts/update-recitations.mjs. Not edited by hand.

/** Each surah's name, its name in Arabic, and its ayahs. */
export const SURAH_TABLE: readonly (readonly [string, string, number])[] = [
${surahs.map(s => `  [${JSON.stringify(s[0])}, '${s[1]}', ${s[2]}],`).join('\n')}
];

/** The copyright notices the source's files carry. */
export const NOTICES: readonly string[] = ${JSON.stringify(copyrights, null, 2)};

/** base64, big-endian: \`lengths\` uint24 in 10 ms, \`sizes\` uint32 in bytes, \`starts\` uint24, the byte the sound begins at. */
export const RECITATION_TABLE = [
${lines.join('\n')}
] as const;
`,
);
console.log(`${recitations.length} recitations, ${copyrights.length - 1} notices`);
