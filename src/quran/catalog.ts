import { NOTICES, RECITATION_TABLE, SURAH_TABLE } from '../data/recitations.js';

/** How it is recited, where that is not the ordinary murattal. */
const STYLES = { Mujawwad: 'مجود', Muallim: 'المعلم' } as const;

/** The reading a recitation is of, as an album says it. */
const RIWAYAT = {
  hafs: { name: 'Hafs', full: 'Hafs an Asim', arabic: 'حفص عن عاصم' },
  shubah: { name: "Shu'bah", full: "Shu'bah an Asim", arabic: 'شعبة عن عاصم' },
  warsh: { name: 'Warsh', full: 'Warsh an Nafi', arabic: 'ورش عن نافع' },
  qalun: { name: 'Qalun', full: 'Qalun an Nafi', arabic: 'قالون عن نافع' },
} as const;

/** One whole recitation: 114 surahs by one reciter in one reading, a file each. */
export interface ReciterEntry {
  id: string;
  /** The reciter, who may have more than one recitation here. */
  reciterId: string;
  name: string;
  arabicName: string;
  riwayah: string;
  riwayahFull: string;
  riwayahArabic: string;
  /** 'Mujawwad', 'Muallim' or ''. */
  style: string;
  server: string;
  /** Of each surah's file, by surah number less one. */
  seconds: readonly number[];
  bytes: readonly number[];
  /** The byte the sound begins at, after the tag the source wrote. */
  starts: readonly number[];
  /** The copyright notice in the file, or ''. */
  notices: readonly string[];
}

const MQ = 'https://cdn.mp3quran.net/audio/';
const EVERYAYAH = 'https://everyayah.com/data/';
const SOURCES = {
  surah: { name: 'mp3quran.net', url: 'https://mp3quran.net' },
  ayah: { name: 'EveryAyah.com', url: 'https://everyayah.com' },
} as const;

function uints(b64: string, bytes: number): number[] {
  const b = Buffer.from(b64, 'base64');
  return Array.from({ length: b.length / bytes }, (_, i) => b.readUIntBE(i * bytes, bytes));
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z]+/g, '-');

/**
 * The recitations played and downloaded here: those of Mihrab's reciters with
 * a file for each of the 114 surahs.
 */
export const RECITERS: readonly ReciterEntry[] = RECITATION_TABLE.filter(r => r.files === 'surah' && r.missing.length === 0).map(r => ({
  id: r.id,
  reciterId: slug(r.name),
  name: r.name,
  arabicName: r.arabicName,
  riwayah: RIWAYAT[r.riwayah].name,
  riwayahFull: RIWAYAT[r.riwayah].full,
  riwayahArabic: RIWAYAT[r.riwayah].arabic,
  style: r.style,
  server: `${MQ}${r.folder}`,
  seconds: uints(r.lengths, 3).map(n => n / 100),
  bytes: uints(r.sizes, 4),
  starts: uints(r.starts, 3),
  notices: [...r.notices].map(n => NOTICES[Number(n)] ?? ''),
}));

export const SURAH_NAMES: readonly string[] = SURAH_TABLE.map(s => s[0]);

export function reciterById(id: string): ReciterEntry | undefined {
  return RECITERS.find(r => r.id === id);
}

export function surahUrl(reciter: ReciterEntry, surahNumber: number): string {
  return `${reciter.server}${String(surahNumber).padStart(3, '0')}.mp3`;
}

/**
 * Every recitation the Mihrab app offers, as JSON, for a program that
 * downloads them and plays or serves them itself.
 *
 * `url` has `{surah}`, the number in three digits. With `files: 'surah'` it is
 * the surah's MP3. With `files: 'ayah'` it is a ZIP: `SSS000.mp3` where there
 * is one is the opening, and then a file per ayah, to be joined in that order;
 * how long they are is then not known beforehand, and `seconds` is null.
 * `missing` are surahs the recording does not have whole.
 */
export function quranCatalog() {
  return {
    surahs: SURAH_TABLE.map(([name, arabicName, ayahs], i) => ({ number: i + 1, name, arabicName, ayahs })),
    recitations: RECITATION_TABLE.map(r => ({
      id: r.id,
      reciter: { id: slug(r.name), name: r.name, arabicName: r.arabicName },
      riwayah: { name: RIWAYAT[r.riwayah].name, fullName: RIWAYAT[r.riwayah].full, arabicName: RIWAYAT[r.riwayah].arabic },
      style: r.style === '' ? null : { name: r.style, arabicName: STYLES[r.style] },
      source: SOURCES[r.files],
      files: r.files,
      url: r.files === 'surah' ? `${MQ}${r.folder}{surah}.mp3` : `${EVERYAYAH}${r.folder}/zips/{surah}.zip`,
      missing: r.missing,
      seconds: r.files === 'surah' ? uints(r.lengths, 3).map(n => n / 100) : null,
      bytes: uints(r.sizes, 4),
      notices: [...r.notices].map(n => NOTICES[Number(n)] ?? ''),
    })),
  };
}
