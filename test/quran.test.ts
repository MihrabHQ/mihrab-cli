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
import { quranCatalog } from '../src/quran/catalog.js';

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
    const fakeMp3 = Buffer.from('ID3-FAKE-AUDIO');
    let fetches = 0;

    try {
      // Download surahs 1..3
      const dl1 = JSON.parse(
        await runQuranDownload({
          reciterId: 'balilah',
          surahsArg: '1-3',
          quranDir: tmpDir,
          json: true,
          style,
          fetchFn: async () => {
            fetches++;
            return new Response(fakeMp3, { status: 200 });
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
          surahsArg: '1-3',
          quranDir: tmpDir,
          json: true,
          style,
          fetchFn: async () => {
            fetches++;
            return new Response(fakeMp3, { status: 200 });
          },
        }),
      );
      assert.equal(dl2.downloaded, 0);
      assert.equal(dl2.skipped, 3);
      assert.equal(fetches, 3);

      // Status and reciters reflect 3 cached surahs
      const status = JSON.parse(runQuranStatus({ quranDir: tmpDir, json: true, style }));
      assert.equal(status.totalFiles, 3);
      assert.equal(status.totalBytes, fakeMp3.length * 3);

      const reciters = JSON.parse(runQuranReciters({ quranDir: tmpDir, json: true, style })) as Array<{ id: string; cachedSurahs: number }>;
      const balilah = reciters.find(r => r.id === 'balilah')!;
      assert.equal(balilah.cachedSurahs, 3);

      // Remove clears files and frees space
      const rm = JSON.parse(runQuranRemove({ reciterId: 'balilah', all: false, quranDir: tmpDir, json: true, style }));
      assert.equal(rm.removedFiles, 3);
      assert.equal(rm.freedBytes, fakeMp3.length * 3);

      const statusAfter = JSON.parse(runQuranStatus({ quranDir: tmpDir, json: true, style }));
      assert.equal(statusAfter.totalFiles, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('the catalogue of recitations', () => {
  it('has 114 whole surahs of each, with lengths and sizes that agree', () => {
    const { surahs, recitations } = quranCatalog();
    assert.equal(surahs.length, 114);
    assert.equal(surahs.reduce((n, s) => n + s.ayahs, 0), 6236);
    assert.ok(recitations.length >= 14);
    for (const r of recitations) {
      for (const list of [r.seconds, r.bytes, r.starts, r.notices]) assert.equal(list.length, 114, r.id);
      r.seconds.forEach((seconds, i) => {
        const kbps = ((r.bytes[i]! - r.starts[i]!) * 8) / seconds / 1000;
        const nearest = [64, 96, 128, 160, 192, 256, 320].find(k => Math.abs(kbps - k) / k < 0.02);
        assert.ok(nearest, `${r.id} ${i + 1}: ${kbps.toFixed(1)} kbit/s`);
      });
    }
  });
});
