/**
 * Writes src/data/recitations.ts: the surahs, and every recitation the Mihrab
 * app offers, with where its files are and how long and large they are.
 *
 *   node scripts/update-recitations.mjs <path to the Mihrab app's repository>
 *
 * WHICH THERE ARE is the app's list (src/quran/audio/reciters.ts), all of it
 * and in its order. A reciter added there has to be placed here (WHOLE, or
 * JOINED), and the script stops until that is done.
 *
 * THE FILES: a player plays surahs. Fifteen of the app's recitations are a
 * file per surah already. The others the app plays ayah by ayah, from
 * EveryAyah; of those, all but two are at mp3quran.net too as whole surahs, by
 * the same reciter in the same reading and style, and are taken from there.
 * The two have no such recording, and are joined by whoever downloads them.
 *
 * Before a recording was put in WHOLE its files were listened to by a speech
 * model, and each ends with the last words of its own surah.
 */
import fs from 'node:fs';
import path from 'node:path';

const app = process.argv[2];
if (!app) throw new Error('Usage: node scripts/update-recitations.mjs <path to the Mihrab repository>');
const read = file => fs.readFileSync(path.join(app, file), 'utf8');

/** The app's voices of a file per ayah, as whole surahs at mp3quran.net. */
const WHOLE = {
  'warsh-dosari': 'ibrahim-dosari/r1/',
  'warsh-jazaery': 'yassen-jazairi/r1/',
  husary: 'mahmoud-husary/r1/',
  alafasy: 'mishary-alafasy/r1/',
  abdulbasit: 'abdulbasit-abdulsamad/r3/',
  minshawi: 'muhammad-minshawi/r1/',
  shuraym: 'saud-shuraim/r1/',
  sudais: 'abdulrahman-sudais/r1/',
  shatri: 'abubakr-shatri/r1/',
  rifai: 'hani-rifai/r1/',
  tablawi: 'muhammad-tablawi/r1/',
  maher: 'maher-muaiqly/r1/',
  ghamdi: 'saad-ghamdi/r1/',
  ajmi: 'ahmad-ajmi/r1/',
  ayyub: 'muhammad-ayyub/r1/',
  jibreel: 'muhammad-jibreel/r1/',
  dosari: 'yasser-dosari/r1/',
  hudhaify: 'ali-hudhaifi/r1/',
  qatami: 'nasser-qatami/r1/',
  basfar: 'abdullah-basfar/r1/',
  abbad: 'fares-abbad/r1/',
  budair: 'salah-budair/r1/',
  juhany: 'abdullah-juhani/r1/',
  'abdulbasit-mujawwad': 'abdulbasit-abdulsamad/r1/',
  'minshawi-mujawwad': 'muhammad-minshawi/r2/',
  'husary-mujawwad': 'mahmoud-husary/r2/',
  'husary-muallim': 'mahmoud-husary/r6/',
  jaber: 'ali-jaber/r1/',
  sowaid: 'ayman-rushdi-swaid/r1/',
  akhdar: 'ibrahim-akhdar/r1/',
  qahtani: 'khalid-qahtani/r1/',
  qasim: 'abdulmohsen-qasim/r1/',
  bukhatir: 'salah-bukhatir/r1/',
  salamah: 'yasser-salama/r1/',
  banna: 'mahmoud-banna/r1/',
  matrood: 'abdullah-matrood/r1/',
  yassin: 'sahl-yassin/r1/',
  neana: 'ahmad-naina/r1/',
  abdulkareem: 'muhammad-abdulkareem/r1/',
  'nabil-rifai': 'nabil-rifai/r1/',
  alaqimy: 'akram-alaqmi/r1/',
  suesy: 'ali-souissi/r1/',
};
/** At EveryAyah only: a ZIP per surah, with a file per ayah and one for its opening. Each is of one sample rate throughout. */
const JOINED = ['alili', 'mansoori'];
const STYLES = { مجود: 'Mujawwad', المعلم: 'Muallim' };

const surahs = [...read('src/quran/quran.ts').matchAll(/\{ number: (\d+), romanized: (['"])(.+?)\2, arabic: '(.+?)', english: .+?, ayahCount: (\d+)/g)].map(
  m => [m[3], m[4], Number(m[5])],
);
if (surahs.length !== 114) throw new Error(`${surahs.length} surahs`);

const RIWAYAT = { undefined: 'hafs', warsh: 'warsh', qalun: 'qalun', shubah: 'shubah' };
const source = read('src/quran/audio/reciters.ts');
const people = new Map();
const recitations = [...source.matchAll(/\{\s+id: '([\w-]+)',\s+name: (['"])(.+?)\2,\s+arabicName: '(.+?)',\s+folder: '([^']+)',([\s\S]*?)\n {2}\},/g)]
  .map(m => {
    const [, id, , shown, shownArabic, folder, rest] = m;
    const [arabicName, styleArabic] = shownArabic.split(' — ');
    // "Mahmoud Khalil Al-Husary (Warsh)": the reading and the style are the album's, and the reciter is one person.
    const name = shown.replace(/ \([^)]+\)$/, '');
    if (styleArabic && !STYLES[styleArabic]) throw new Error(`${id}: the style "${styleArabic}" is not known here`);
    const own = /surahFiles: \{ server: `\$\{MQ\}([\w/-]+)`/.exec(rest)?.[1];
    const table = own ? JSON.parse(read(`src/quran/data/surahRecitations/${id}.json`)) : undefined;
    if (!own && !WHOLE[id] && !JOINED.includes(id)) throw new Error(`${id} is new in the app: say in this script where its surahs are`);
    return { id, name, shown, arabicName, style: styleArabic ? STYLES[styleArabic] : '', riwayah: RIWAYAT[/riwayah: '(\w+)'/.exec(rest)?.[1]], folder: own ?? WHOLE[id] ?? folder, joined: JOINED.includes(id), table };
  });
const inApp = (source.match(/^ {4}arabicName: '/gm) ?? []).length;
if (recitations.length !== inApp) throw new Error(`${recitations.length} read of the app's ${inApp}`);
for (const r of recitations) if (!people.has(r.name)) people.set(r.name, r.arabicName);
for (const r of recitations) r.arabicName = people.get(r.name); // one person, one spelling
const key = r => r.shown.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
recitations.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)); // as the app's picker has them

const KBPS = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };

/** What the four bytes of a frame say, or null where none begins. */
function frame(b, i) {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe6) !== 0xe2) return null;
  const version = (b[i + 1] >> 3) & 3;
  const [bits, rate] = [b[i + 2] >> 4, (b[i + 2] >> 2) & 3];
  if (version === 1 || rate === 3 || bits === 0 || bits === 15) return null;
  const first = version === 3;
  const hertz = [44100, 48000, 32000][rate] / (first ? 1 : version === 2 ? 2 : 4);
  const kbps = KBPS[first ? 1 : 2][bits];
  return { hertz, kbps, samples: first ? 1152 : 576, size: Math.floor(((first ? 144000 : 72000) * kbps) / hertz) + ((b[i + 2] >> 1) & 1) };
}

/** The next frame from here that others follow: anything else looks like one now and then. */
function sync(b, from) {
  for (let i = from; i < b.length - 4; i++) {
    let at = i;
    let run = 0;
    const { hertz } = frame(b, i) ?? {};
    for (let f; run < 5 && (f = frame(b, at)) && f.hertz === hertz; run++) at += f.size;
    if (run === 5) return i;
  }
  return -1;
}

/** Every frame counted: where the file does not say, and its bit rate is not the same all through. */
function counted(b, from) {
  let samples = 0;
  let hertz = 0;
  for (let i = sync(b, from); i >= 0 && i < b.length; ) {
    const f = frame(b, i);
    if (!f) {
      i = sync(b, i + 1);
      continue;
    }
    if (hertz && hertz !== f.hertz) throw new Error(`${hertz} and ${f.hertz} Hz in one file`);
    hertz = f.hertz;
    samples += f.samples;
    i += f.size;
  }
  return samples / hertz;
}

async function part(url, from, length) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: AbortSignal.timeout(length > 1e6 ? 300_000 : 30_000) });
      const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
      const b = Buffer.from(await res.arrayBuffer());
      if (res.status !== 206 || !total) throw new Error(`HTTP ${res.status}`);
      return { b, total };
    } catch (err) {
      if (tries >= 4) throw new Error(`${url}: ${err.message}`);
      await new Promise(resolve => setTimeout(resolve, 1000 * (tries + 1)));
    }
  }
}

/** How long the sound is, and whether it is of one kind all through. */
async function secondsOf(url, sound, start, total) {
  const f = frame(sound, 0);
  // The first frame may be a note, with the count of the others.
  const at = sound.subarray(0, 200).toString('latin1').search(/Xing|Info/);
  const said = at > 0 && sound[at + 7] & 1 ? (sound.readUInt32BE(at + 8) * f.samples) / f.hertz : 0;
  let same = true;
  for (const share of [0.2, 0.4, 0.6, 0.8, 0.97]) {
    const { b } = await part(url, Math.floor(start + (total - start) * share), 12000);
    const i = sync(b, 0);
    if (i < 0) continue; // silence of another kind, or a tag at the end
    const here = frame(b, i);
    if (here.hertz !== f.hertz) throw new Error(`${url}: ${f.hertz} Hz, and ${here.hertz} further on`);
    same &&= here.kbps === f.kbps;
  }
  if (said) return said;
  if (same) return ((total - start) * 8) / (f.kbps * 1000);
  console.warn(`${url}: its bit rate changes; counted`);
  return counted((await part(url, 0, total)).b, start);
}

async function head(url) {
  const { b, total } = await part(url, 0, 131072);
  const safe = i => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
  let start = 0;
  let copyright = '';
  if (b.toString('latin1', 0, 3) === 'ID3') {
    start = 10 + safe(6);
    for (let p = 10; p < Math.min(start - 10, b.length - 10) && /^[A-Z0-9]{4}$/.test(b.toString('latin1', p, p + 4)); ) {
      const size = b[3] === 3 ? b.readUInt32BE(p + 4) : safe(p + 4);
      if (b.toString('latin1', p, p + 4) === 'TCOP') {
        const enc = ['latin1', 'utf-16', 'utf-16be', 'utf-8'][b[p + 10]];
        copyright = new TextDecoder(enc).decode(b.subarray(p + 11, p + 10 + size)).replace(/\0/g, '').trim();
      }
      p += 10 + size;
    }
  }
  // A tag with a large picture in it is longer than what was read.
  let sound = start + 4096 < b.length ? b.subarray(start) : (await part(url, start, 65536)).b;
  const skip = sync(sound, 0);
  if (skip < 0) throw new Error(`${url}: no sound after the tag`);
  sound = sound.subarray(skip);
  start += skip;
  return { total, start, copyright, seconds: await secondsOf(url, sound, start, total) };
}

const uint = (list, bytes) => {
  const out = Buffer.alloc(list.length * bytes);
  list.forEach((n, i) => out.writeUIntBE(n, i * bytes, bytes));
  return out.toString('base64');
};
const copyrights = [''];
const lines = [];
const surahNumbers = Array.from({ length: 114 }, (_, i) => i + 1);
async function all(work) {
  const out = [];
  for (let from = 0; from < 114; from += 12) out.push(...(await Promise.all(surahNumbers.slice(from, from + 12).map(work))));
  return out;
}
for (const r of recitations) {
  const missing = r.table?.x ?? [];
  let sizes, lengths, starts, notices;
  if (r.joined) {
    sizes = await all(async n => (await part(`https://everyayah.com/data/${r.folder}/zips/${String(n).padStart(3, '0')}.zip`, 0, 1)).total);
    lengths = starts = sizes.map(() => 0);
    notices = sizes.map(() => 0);
  } else {
    const heads = await all(n => head(`https://cdn.mp3quran.net/audio/${r.folder}${String(n).padStart(3, '0')}.mp3`));
    sizes = heads.map(h => h.total);
    lengths = heads.map(h => Math.round(h.seconds * 100));
    starts = heads.map(h => h.start);
    notices = heads.map(({ copyright: c }) => {
      if (!copyrights.includes(c)) copyrights.push(c);
      return copyrights.indexOf(c);
    });
    if (r.table) {
      const was = { sizes: Buffer.from(r.table.z, 'base64'), lengths: Buffer.from(r.table.d, 'base64') };
      for (const [i, bytes] of sizes.entries()) {
        if (missing.includes(i + 1)) continue;
        const length = was.lengths.readUIntBE(i * 3, 3);
        if (bytes === was.sizes.readUInt32BE(i * 4)) lengths[i] = length; // measured by the app, frame by frame
        // The source has replaced the file since the app measured it: its length is the new file's own.
        else console.warn(`${r.id} ${i + 1}: ${bytes} bytes at the source, ${was.sizes.readUInt32BE(i * 4)} in the app; ${lengths[i] / 100} s, was ${length / 100} s`);
        if (Math.abs(heads[i].seconds - lengths[i] / 100) > Math.max(1, length / 5000) || Math.abs(lengths[i] - length) > length * 0.05) throw new Error(`${r.id} ${i + 1}: ${heads[i].seconds} s is another recording than ${length / 100} s`);
      }
    }
  }
  if (notices.some(n => n > 9)) throw new Error('more notices than one digit holds');
  lines.push(
    `  {\n    id: '${r.id}',\n    name: ${JSON.stringify(r.name)},\n    arabicName: '${r.arabicName}',\n    riwayah: '${r.riwayah}',\n    style: '${r.style}',\n    files: '${r.joined ? 'ayah' : 'surah'}',\n    folder: '${r.folder}',\n    missing: ${JSON.stringify(missing)},\n` +
      `    lengths:\n      '${r.joined ? '' : uint(lengths, 3)}',\n    sizes:\n      '${uint(sizes, 4)}',\n    starts:\n      '${r.joined ? '' : uint(starts, 3)}',\n    notices: '${notices.join('')}',\n  },`,
  );
  console.log(r.id);
}
fs.writeFileSync(
  new URL('../src/data/recitations.ts', import.meta.url),
  `// Generated by scripts/update-recitations.mjs. Not edited by hand.

/** Each surah's name, its name in Arabic, and its ayahs. */
export const SURAH_TABLE: readonly (readonly [string, string, number])[] = [
${surahs.map(s => `  [${JSON.stringify(s[0])}, '${s[1]}', ${s[2]}],`).join('\n')}
];

export interface RecitationRow {
  id: string;
  name: string;
  arabicName: string;
  riwayah: 'hafs' | 'shubah' | 'warsh' | 'qalun';
  style: '' | 'Mujawwad' | 'Muallim';
  files: 'surah' | 'ayah';
  folder: string;
  missing: readonly number[];
  lengths: string;
  sizes: string;
  starts: string;
  notices: string;
}

/** The copyright notices the source's files carry. */
export const NOTICES: readonly string[] = ${JSON.stringify(copyrights, null, 2)};

/**
 * \`files: 'surah'\` is a file per surah at mp3quran.net, \`'ayah'\` a ZIP per surah at EveryAyah with a file per ayah.
 * base64, big-endian: \`lengths\` uint24 in 10 ms, \`sizes\` uint32 in bytes, \`starts\` uint24, the byte the sound begins at.
 */
export const RECITATION_TABLE: readonly RecitationRow[] = [
${lines.join('\n')}
];
`,
);
console.log(`${recitations.length} recitations, ${copyrights.length - 1} notices`);
