import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findReachedPrayer } from '../src/commands/watch.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay, computeNextPrayer } from '../src/engine/schedule.js';

describe('next prayer and rollover boundaries', () => {
  it('returns Fajr before dawn, Dhuhr after sunrise, and rolls over after Isha', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const day = computeDay(loc, '2026-12-15');
    assert.ok(day.times);

    // 10 minutes before Fajr -> active window is still Isha
    const beforeFajr = new Date(day.times.fajr.instant.getTime() - 10 * 60_000);
    const info1 = computeNextPrayer(loc, undefined, beforeFajr);
    assert.equal(info1.next, 'fajr');
    assert.equal(info1.minutesUntil, 10);
    assert.equal(info1.prev, null);
    assert.equal(info1.current, 'isha');

    // 5 minutes after Sunrise -> next is Dhuhr, no active fard prayer
    const afterSunrise = new Date(day.times.sunrise.instant.getTime() + 5 * 60_000);
    const info2 = computeNextPrayer(loc, undefined, afterSunrise);
    assert.equal(info2.next, 'dhuhr');
    assert.equal(info2.prev, 'sunrise');
    assert.equal(info2.current, null);

    // 15 minutes after Isha -> rolls over to tomorrow's Fajr, active window is Isha
    const afterIsha = new Date(day.times.isha.instant.getTime() + 15 * 60_000);
    const info3 = computeNextPrayer(loc, undefined, afterIsha);
    assert.equal(info3.next, 'fajr');
    assert.equal(info3.nextDate, '2026-12-16');
    assert.equal(info3.prev, 'isha');
    assert.equal(info3.current, 'isha');
    assert.ok(info3.msUntil > 0);
  });

  it('fires watch hook once per prayer within the 30s window and skips sunrise', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const day = computeDay(loc, '2026-12-15');
    assert.ok(day.times);
    const fired = new Set<string>();

    // Sunrise should never trigger a prayer hook
    const atSunrise = day.times.sunrise.instant.getTime() + 2000;
    assert.equal(findReachedPrayer(day, atSunrise, fired), null);

    // Maghrib triggers once, not twice
    const atMaghrib = day.times.maghrib.instant.getTime() + 5000;
    const first = findReachedPrayer(day, atMaghrib, fired);
    assert.equal(first?.key, 'maghrib');
    const second = findReachedPrayer(day, atMaghrib + 1000, fired);
    assert.equal(second, null);

    // --before 10 with --prayers maghrib triggers 10 min before Maghrib and ignores Dhuhr
    const firedLead = new Set<string>();
    const tenMinBeforeMaghrib = day.times.maghrib.instant.getTime() - 10 * 60_000 + 2000;
    const lead = findReachedPrayer(day, tenMinBeforeMaghrib, firedLead, {
      beforeMinutes: 10,
      prayers: ['maghrib'],
    });
    assert.equal(lead?.key, 'maghrib');

    const tenMinBeforeDhuhr = day.times.dhuhr.instant.getTime() - 10 * 60_000 + 2000;
    const skipped = findReachedPrayer(day, tenMinBeforeDhuhr, firedLead, {
      beforeMinutes: 10,
      prayers: ['maghrib'],
    });
    assert.equal(skipped, null);
  });
});
