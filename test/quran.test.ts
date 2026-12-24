import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  parseSurahSelection,
  runQuranDownload,
  runQuranReciters,
  runQuranRemove,
  runQuranStatus,
} from '../src/commands/quran.js';
import { createStyle } from '../src/format/ansi.js';
import { quranCatalog, reciterById, RECITERS } from '../src/quran/catalog.js';

describe('mihrab quran download manager', () => {
  it('parses surah lists and ranges accurately', () => {
    assert.deepEqual(parseSurahSelection('1,18,36'), [1, 18, 36]);
    assert.deepEqual(parseSurahSelection('1-3,114'), [1, 2, 3, 114]);
    assert.equal(parseSurahSelection().length, 114);
    assert.throws(() => parseSurahSelection('0'));
    assert.throws(() => parseSurahSelection('115'));
  });

  it('downloads, skips already-cached surahs, reports status, and removes cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihrab-quran-mgr-'));
    const style = createStyle(false);
    const sizes = reciterById('balilah')!.bytes.slice(111);
    const total = sizes.reduce((a, b) => a + b, 0);
    const file = (url: unknown) => new Response(Buffer.alloc(sizes[Number(/(\d+)\.mp3$/.exec(String(url))![1]) - 112]!));
    let fetches = 0;

    try {
      // Download the last three surahs
      const dl1 = JSON.parse(
        await runQuranDownload({
          reciterId: 'balilah',
          surahsArg: '112-114',
          quranDir: tmpDir,
          json: true,
          style,
          fetchFn: async url => {
            fetches++;
            return file(url);
          },
        }),
      );
      assert.equal(dl1.downloaded, 3);
      assert.equal(dl1.skipped, 0);
      assert.equal(fetches, 3);

      // Re-running resumes and skips all 3 already-cached surahs
      const dl2 = JSON.parse(
        await runQuranDownload({
          reciterId: 'balilah',
          surahsArg: '112-114',
          quranDir: tmpDir,
          json: true,
          style,
          fetchFn: async url => {
            fetches++;
            return file(url);
          },
        }),
      );
      assert.equal(dl2.downloaded, 0);
      assert.equal(dl2.skipped, 3);
      assert.equal(fetches, 3);

      // Status and reciters reflect 3 cached surahs
      const status = JSON.parse(runQuranStatus({ quranDir: tmpDir, json: true, style }));
      assert.equal(status.totalFiles, 3);
      assert.equal(status.totalBytes, total);

      const reciters = JSON.parse(runQuranReciters({ quranDir: tmpDir, json: true, style })) as Array<{ id: string; cachedSurahs: number }>;
      const balilah = reciters.find(r => r.id === 'balilah')!;
      assert.equal(balilah.cachedSurahs, 3);

      // Remove clears files and frees space
      const rm = JSON.parse(runQuranRemove({ reciterId: 'balilah', all: false, quranDir: tmpDir, json: true, style }));
      assert.equal(rm.removedFiles, 3);
      assert.equal(rm.freedBytes, total);

      const statusAfter = JSON.parse(runQuranStatus({ quranDir: tmpDir, json: true, style }));
      assert.equal(statusAfter.totalFiles, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('the catalogue of recitations', () => {
  it('has every recitation the app offers, and says where one is not a whole file per surah', () => {
    const { surahs, recitations } = quranCatalog();
    assert.equal(surahs.length, 114);
    assert.equal(surahs.reduce((n, s) => n + s.ayahs, 0), 6236);
    assert.equal(recitations.length, 59);
    assert.equal(new Set(recitations.map(r => r.id)).size, 59);
    // One to an album: no two of a reciter are told apart by nothing.
    assert.equal(new Set(recitations.map(r => `${r.reciter.id} ${r.riwayah.name} ${r.style?.name}`)).size, 59);
    assert.deepEqual(recitations.filter(r => r.files === 'ayah').map(r => r.id), ['alili', 'mansoori']);
    assert.deepEqual(recitations.filter(r => r.missing.length > 0).map(r => [r.id, r.missing]), [['buaijan', [20]]]);
    for (const r of recitations) {
      assert.match(r.url, r.files === 'surah' ? /^https:\/\/cdn\.mp3quran\.net\/audio\/[\w/-]+\/\{surah\}\.mp3$/ : /^https:\/\/everyayah\.com\/data\/\w+\/zips\/\{surah\}\.zip$/);
      assert.equal(r.bytes.length, 114, r.id);
      assert.equal(r.notices.length, 114, r.id);
      assert.ok(r.files === 'ayah' ? r.seconds === null : r.seconds!.length === 114, r.id);
      r.seconds?.forEach((seconds, i) => {
        const kbps = (r.bytes[i]! * 8) / seconds / 1000;
        assert.ok(kbps > 15 && kbps < 420, `${r.id} ${i + 1}: ${kbps.toFixed(1)} kbit/s`);
      });
    }
  });

  it('plays those with all 114 surahs', () => {
    assert.equal(RECITERS.length, 56);
    for (const r of RECITERS) assert.ok(r.seconds.every(s => s > 3) && r.bytes.every(b => b > 10_000), r.id);
  });
});
