import { NOTICES, RECITATION_TABLE, SURAH_TABLE } from '../data/recitations.js';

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
export const RECITATION_SOURCE = { name: 'mp3quran.net', url: 'https://mp3quran.net' };

function uints(b64: string, bytes: number): number[] {
  const b = Buffer.from(b64, 'base64');
  return Array.from({ length: b.length / bytes }, (_, i) => b.readUIntBE(i * bytes, bytes));
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z]+/g, '-');

/**
 * Whole-surah MP3 reciters verified in Mihrab's reciter catalogue (114 complete
 * surahs each, served as 001.mp3..114.mp3).
 */
export const RECITERS: readonly ReciterEntry[] = RECITATION_TABLE.map(r => ({
  id: r.id,
  reciterId: slug(r.name),
  name: r.name,
  arabicName: r.arabicName,
  riwayah: RIWAYAT[r.riwayah].name,
  riwayahFull: RIWAYAT[r.riwayah].full,
  riwayahArabic: RIWAYAT[r.riwayah].arabic,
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

/** The whole catalogue as JSON, for a program that plays or serves the recitations itself. */
export function quranCatalog() {
  return {
    source: RECITATION_SOURCE,
    surahs: SURAH_TABLE.map(([name, arabicName, ayahs], i) => ({ number: i + 1, name, arabicName, ayahs })),
    recitations: RECITERS.map(r => ({
      id: r.id,
      reciter: { id: r.reciterId, name: r.name, arabicName: r.arabicName },
      riwayah: { name: r.riwayah, fullName: r.riwayahFull, arabicName: r.riwayahArabic },
      /** `{surah}` is the number in three digits. */
      url: `${r.server}{surah}.mp3`,
      seconds: r.seconds,
      bytes: r.bytes,
      starts: r.starts,
      notices: r.notices,
    })),
  };
}
