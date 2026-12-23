import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRAYER_KEYS, placeById, timesFor } from 'mihrab-methods/core';
import { loadAuthority } from '../src/engine/loader.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay, computeNightThirds } from '../src/engine/schedule.js';

describe('engine accuracy parity with mihrab-methods', () => {
  const cases: Array<{
    cfg: { authority?: 'sweden' | 'saudi' | 'norway' | 'morocco' | 'indonesia' | 'maldives'; city?: string; lat?: number; lon?: number };
    expectedAuthority: 'sweden' | 'saudi' | 'norway' | 'morocco' | 'indonesia' | 'maldives';
    date: string;
    label: string;
  }> = [
    { cfg: { authority: 'sweden', city: 'Stockholm' }, expectedAuthority: 'sweden', date: '2026-06-21', label: 'Sweden summer solstice' },
    { cfg: { authority: 'sweden', city: 'Stockholm' }, expectedAuthority: 'sweden', date: '2026-10-25', label: 'Sweden DST end' },
    { cfg: { lat: 21.4225, lon: 39.8262 }, expectedAuthority: 'saudi', date: '2026-03-15', label: 'Saudi Arabia Ramadan (coord auto-locate)' },
    { cfg: { authority: 'norway', city: 'Oslo' }, expectedAuthority: 'norway', date: '2026-06-15', label: 'Norway high-latitude' },
    { cfg: { lat: 34.0209, lon: -6.8416 }, expectedAuthority: 'morocco', date: '2026-05-01', label: 'Morocco Habous (coord auto-locate)' },
    { cfg: { authority: 'indonesia', city: 'Jakarta' }, expectedAuthority: 'indonesia', date: '2026-08-17', label: 'Indonesia Kemenag' },
    { cfg: { authority: 'maldives', city: 'Malé' }, expectedAuthority: 'maldives', date: '2028-02-29', label: 'Maldives repeating leap day' },
  ];

  for (const c of cases) {
    it(`matches mihrab-methods to the minute for ${c.label}`, async () => {
      const loc = await resolveLocation(c.cfg);
      assert.equal(loc.kind, 'authority');
      assert.equal(loc.authority, c.expectedAuthority);
      const day = computeDay(loc, c.date);

      await loadAuthority(c.expectedAuthority);
      const place = placeById(loc.place.id);
      assert.ok(place);
      const expected = timesFor(place, c.date);

      assert.ok(day.times);
      assert.ok(expected.times);
      assert.equal(day.status, expected.status);
      for (const k of PRAYER_KEYS) {
        assert.equal(
          day.times[k].printed,
          expected.times[k].printed,
          `${c.label} ${k} printed mismatch`,
        );
        assert.equal(
          day.times[k].instant.getTime(),
          expected.times[k].instant.getTime(),
          `${c.label} ${k} instant mismatch`,
        );
      }
    });
  }

  it('includes extra columns for Tehran', async () => {
    const loc = await resolveLocation({ authority: 'tehran', city: 'Tehran' });
    const day = computeDay(loc, '2026-06-15');
    assert.ok(day.extra?.sunset);
    assert.ok(day.extra?.midnight);
  });

  it('computes midnight and last third of the night', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const day = computeDay(loc, '2026-12-15');
    const night = computeNightThirds(loc, day);
    assert.ok(night);
    assert.ok(night.midnight.instant.getTime() > day.times!.maghrib.instant.getTime());
    assert.ok(night.lastThird.instant.getTime() > night.midnight.instant.getTime());
  });

  it('uses adhan fallback explicitly and labels it fallback', async () => {
    const loc = await resolveLocation({
      method: 'isna',
      lat: 40.7128,
      lon: -74.006,
      tz: 'America/New_York',
      city: 'New York',
    });
    assert.equal(loc.kind, 'fallback');
    const day = computeDay(loc, '2026-06-15');
    assert.equal(day.status, 'fallback');
    assert.equal(day.sourceKind, 'fallback');
    assert.equal(day.fallbackMethod, 'isna');
    assert.ok(day.times);
    assert.equal(day.times.fajr.basis, 'fallback');
    assert.match(day.times.fajr.printed, /^\d{2}:\d{2}$/);
  });
});
