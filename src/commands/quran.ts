import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { getCacheDir } from '../config.js';
import type { Style } from '../format/ansi.js';
import { answerTo, chunksOf, sizeOf } from '../net.js';
import { RECITERS, reciterById, surahUrl } from '../quran/catalog.js';
import { failureReason } from './webhook.js';

export function resolveQuranDir(override?: string, env: NodeJS.ProcessEnv = process.env): string {
  if (override) return path.resolve(override);
  if (env.MIHRAB_QURAN_DIR) return path.resolve(env.MIHRAB_QURAN_DIR);
  return path.join(getCacheDir(env), 'quran');
}

export function parseSurahSelection(raw?: string): number[] {
  if (!raw || raw.trim() === '') {
    return Array.from({ length: 114 }, (_, i) => i + 1);
  }
  const set = new Set<number>();
  for (const part of raw.split(',').map(s => s.trim()).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 114 || a > b) {
        throw new Error(`Invalid surah range "${part}". Expected 1..114.`);
      }
      for (let i = a; i <= b; i++) set.add(i);
    } else {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 1 || n > 114) {
        throw new Error(`Invalid surah number "${part}". Expected 1..114.`);
      }
      set.add(n);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export interface ReciterCacheStats {
  id: string;
  name: string;
  riwayah: string;
  cachedSurahs: number;
  bytes: number;
}

export function scanReciterCache(quranDir: string): ReciterCacheStats[] {
  return RECITERS.map(r => {
    const dir = path.join(quranDir, r.id);
    let cachedSurahs = 0;
    let bytes = 0;
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (!/^\d{3}\.mp3$/.test(entry)) continue;
        const st = fs.statSync(path.join(dir, entry));
        if (st.isFile() && st.size > 0) {
          cachedSurahs++;
          bytes += st.size;
        }
      }
    } catch {
      // Directory does not exist yet.
    }
    return { id: r.id, name: r.style ? `${r.name} (${r.style})` : r.name, riwayah: r.riwayah, cachedSurahs, bytes };
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function runQuranReciters(opts: {
  quranDir?: string;
  json: boolean;
  style: Style;
  env?: NodeJS.ProcessEnv;
}): string {
  const dir = resolveQuranDir(opts.quranDir, opts.env);
  const stats = scanReciterCache(dir);
  if (opts.json) {
    return JSON.stringify(stats, null, 2);
  }
  const header = `${'ID'.padEnd(19)} ${'Riwayah'.padEnd(9)} ${'Cached'.padStart(7)}  Name`;
  const lines = [
    opts.style.bold(header),
    opts.style.dim('─'.repeat(header.length + 28)),
  ];
  for (const s of stats) {
    const cached = `${s.cachedSurahs}/114`.padStart(7);
    lines.push(
      `${opts.style.bold(s.id.padEnd(19))} ${s.riwayah.padEnd(9)} ${s.cachedSurahs > 0 ? opts.style.green(cached) : opts.style.dim(cached)}  ${s.name}`,
    );
  }
  return lines.join('\n');
}

export function runQuranStatus(opts: {
  quranDir?: string;
  json: boolean;
  style: Style;
  env?: NodeJS.ProcessEnv;
}): string {
  const dir = resolveQuranDir(opts.quranDir, opts.env);
  const stats = scanReciterCache(dir).filter(s => s.cachedSurahs > 0);
  const totalFiles = stats.reduce((n, s) => n + s.cachedSurahs, 0);
  const totalBytes = stats.reduce((n, s) => n + s.bytes, 0);

  if (opts.json) {
    return JSON.stringify({ quranDir: dir, totalFiles, totalBytes, reciters: stats }, null, 2);
  }

  if (stats.length === 0) {
    return `No Quran audio cached in ${dir}.\nRun "mihrab quran download <reciter-id>" to pre-download a reciter.`;
  }

  const lines = [
    `${opts.style.bold('Cached Quran audio')}  ${opts.style.dim(dir)}`,
    '',
    ...stats.map(
      s =>
        `  ${opts.style.bold(s.id.padEnd(19))} ${`${s.cachedSurahs}/114`.padStart(7)}  ${formatBytes(s.bytes).padStart(9)}  ${opts.style.dim(s.name)}`,
    ),
    '',
    `Total: ${opts.style.bold(`${totalFiles} files`)} (${opts.style.bold(formatBytes(totalBytes))})`,
  ];
  return lines.join('\n');
}

export async function runQuranDownload(opts: {
  reciterId?: string;
  surahsArg?: string;
  quranDir?: string;
  json: boolean;
  style: Style;
  fetchFn?: typeof fetch;
  patienceMs?: number;
  onProgress?: (msg: string) => void;
  env?: NodeJS.ProcessEnv;
}): Promise<string> {
  if (!opts.reciterId) {
    throw new Error('Specify a reciter ID: mihrab quran download <reciter-id>. Run "mihrab quran reciters" to list them.');
  }
  const reciter = reciterById(opts.reciterId.toLowerCase());
  if (!reciter) {
    throw new Error(`Unknown reciter "${opts.reciterId}". Run "mihrab quran reciters" to list available reciters.`);
  }

  const surahs = parseSurahSelection(opts.surahsArg);
  const quranDir = resolveQuranDir(opts.quranDir, opts.env);
  const reciterDir = path.join(quranDir, reciter.id);
  fs.mkdirSync(reciterDir, { recursive: true });
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let bytesAdded = 0;
  let why = '';

  for (let i = 0; i < surahs.length; i++) {
    const num = surahs[i]!;
    const fileName = `${String(num).padStart(3, '0')}.mp3`;
    const filePath = path.join(reciterDir, fileName);

    const have = fs.statSync(filePath, { throwIfNoEntry: false })?.size ?? 0;
    if (have === reciter.bytes[num - 1]) {
      skipped++;
      continue;
    }

    if (opts.onProgress) {
      opts.onProgress(`[${i + 1}/${surahs.length}] ${reciter.id}/${fileName}`);
    }

    const tmp = `${filePath}.tmp.${process.pid}`;
    try {
      const res = await answerTo(surahUrl(reciter, num), {}, opts.fetchFn, opts.patienceMs);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      // The source's own word first: it may have put another file there since the sizes here were read.
      const whole = sizeOf(res) ?? reciter.bytes[num - 1]!;
      if (have === whole) {
        void res.body.cancel().catch(() => {});
        skipped++;
        continue;
      }
      await pipeline(chunksOf(res.body, opts.patienceMs), fs.createWriteStream(tmp));
      const got = fs.statSync(tmp).size;
      if (got !== whole) throw new Error(`${got} of ${whole} bytes came`);
      fs.renameSync(tmp, filePath);
      downloaded++;
      bytesAdded += got;
    } catch (err) {
      failed++;
      why = `${fileName}: ${failureReason(err)}`;
      fs.rmSync(tmp, { force: true });
    }
  }

  const summary = {
    reciter: reciter.id,
    name: reciter.name,
    quranDir: reciterDir,
    requested: surahs.length,
    downloaded,
    skipped,
    failed,
    bytesAdded,
    ...(why ? { error: why } : {}),
  };

  if (opts.json) {
    return JSON.stringify(summary, null, 2);
  }

  return `${opts.style.green('Done')}: ${reciter.name} — downloaded ${downloaded} (${formatBytes(bytesAdded)}), skipped ${skipped} already cached${failed > 0 ? opts.style.yellow(`, ${failed} failed (${why})`) : ''}`;
}

export function runQuranRemove(opts: {
  reciterId?: string;
  all: boolean;
  quranDir?: string;
  json: boolean;
  style: Style;
  env?: NodeJS.ProcessEnv;
}): string {
  const quranDir = resolveQuranDir(opts.quranDir, opts.env);
  if (!opts.all && !opts.reciterId) {
    throw new Error('Specify a reciter ID or --all: mihrab quran remove <reciter-id | --all>.');
  }

  const targets = opts.all
    ? RECITERS.map(r => r.id)
    : [opts.reciterId!.toLowerCase()];

  let removedFiles = 0;
  let freedBytes = 0;
  const removedReciters: string[] = [];

  for (const id of targets) {
    if (!reciterById(id)) {
      throw new Error(`Unknown reciter "${id}".`);
    }
    const dir = path.join(quranDir, id);
    if (!fs.existsSync(dir)) continue;
    let count = 0;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) {
          freedBytes += st.size;
          count++;
        }
        fs.rmSync(full, { force: true });
      } catch {
        // Ignore individual removal errors.
      }
    }
    try {
      fs.rmdirSync(dir);
    } catch {
      // Leave directory if non-empty.
    }
    if (count > 0) {
      removedFiles += count;
      removedReciters.push(id);
    }
  }

  if (opts.json) {
    return JSON.stringify({ quranDir, removedReciters, removedFiles, freedBytes }, null, 2);
  }

  if (removedFiles === 0) {
    return 'Nothing to remove (no cached files found).';
  }
  return `${opts.style.green('Removed')} ${removedFiles} files (${formatBytes(freedBytes)}) from ${removedReciters.join(', ')}.`;
}
