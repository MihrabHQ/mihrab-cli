import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HIJRI_TABLES } from '../src/data/hijri.js';
import { findRamadanSpan, hijriChoiceFor, hijriDateFor } from '../src/engine/hijri.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { addDays } from '../src/engine/schedule.js';

const choice = async (cfg: Parameters<typeof resolveLocation>[0] & { hijri?: string; hijriOffset?: number }) =>
  hijriChoiceFor(await resolveLocation(cfg), cfg);

describe('Hijri dates', () => {
  it('carries tables with months in them, whole and in order', () => {
    assert.ok(Object.keys(HIJRI_TABLES.calendars).length >= 8);
    for (const [id, c] of Object.entries(HIJRI_TABLES.calendars)) {
      assert.match(c.lengths, /^[90]{24,}$/, id);
      assert.doesNotMatch(c.lengths, /9{5}|0{5}/, `${id}: five months of one length`);
    }
  });

  it('follows the prayer source, or the country, or else Umm al-Qura', async () => {
    const calendars = HIJRI_TABLES.calendars;
    const morocco = await choice({ lat: 34.02, lon: -6.84 });
    assert.ok(calendars[morocco.id]?.sources.includes('habous'));
    assert.equal((await choice({ placeId: 'sweden:stockholm' })).id, 'ummalqura');
    assert.equal((await choice({ city: 'Jakarta' })).id, 'mabims');
    assert.equal((await choice({ placeId: 'sweden:stockholm', hijri: morocco.id })).id, morocco.id);
    await assert.rejects(choice({ placeId: 'sweden:stockholm', hijri: 'julian' }), /Unknown Hijri calendar/);
    await assert.rejects(choice({ placeId: 'sweden:stockholm', hijriOffset: 9 }), /hijriOffset/);
  });

  it('counts every day of every calendar once', () => {
    for (const id of [...Object.keys(HIJRI_TABLES.calendars), 'mabims', 'ummalqura']) {
      let last = hijriDateFor('2025-12-31', { id, offsetDays: 0 })!;
      for (let iso = '2026-01-01'; iso < '2028-01-01'; iso = addDays(iso, 1)) {
        const h = hijriDateFor(iso, { id, offsetDays: 0 })!;
        if (h.day === 1) {
          assert.ok(last.day === 29 || last.day === 30, `${id} ${iso}: after day ${last.day}`);
          assert.equal(h.monthNumber, (last.monthNumber % 12) + 1);
        } else {
          assert.equal(h.day, last.day + 1, `${id} ${iso}`);
          assert.equal(h.monthNumber, last.monthNumber);
        }
        last = h;
      }
    }
  });

  it('finds Ramadan by either year, from its first day to its last', () => {
    for (const id of ['ummalqura', 'mabims', ...Object.keys(HIJRI_TABLES.calendars)]) {
      const c = { id, offsetDays: 0 };
      const span = findRamadanSpan(1448, '2026-12-23', c);
      assert.deepEqual(findRamadanSpan(2027, '2026-12-23', c), span);
      assert.ok(span.days === 29 || span.days === 30);
      assert.equal(hijriDateFor(span.from, c)!.monthNumber, 9);
      assert.equal(hijriDateFor(span.to, c)!.monthNumber, 9);
      assert.equal(hijriDateFor(addDays(span.from, -1), c)!.monthNumber, 8);
      assert.equal(hijriDateFor(addDays(span.to, 1), c)!.monthNumber, 10);
    }
  });

  it('moves by the offset asked for', () => {
    const plain = hijriDateFor('2026-12-23', { id: 'ummalqura', offsetDays: 0 })!;
    const moved = hijriDateFor('2026-12-22', { id: 'ummalqura', offsetDays: 1 })!;
    assert.equal(moved.formatted, plain.formatted);
    assert.equal(moved.printed, false);
  });
});
