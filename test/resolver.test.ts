import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay, placeTitle } from '../src/engine/schedule.js';

describe('which place is meant', () => {
  it('asks which city when there are several, and says the country of each', async () => {
    await assert.rejects(resolveLocation({ city: 'London' }), (err: Error) => {
      assert.match(err.message, /United Kingdom/);
      assert.match(err.message, /United States/);
      assert.match(err.message, /Canada/);
      return true;
    });
  });

  it('takes the country with the name or beside it', async () => {
    for (const cfg of [
      { city: 'London, GB' },
      { city: 'London, UK' },
      { city: 'london, united kingdom' },
      { city: 'London', country: 'GB' },
    ]) {
      const loc = await resolveLocation(cfg);
      assert.ok(loc.kind === 'authority');
      assert.equal(loc.place.country, 'GB');
      assert.match(placeTitle(computeDay(loc, '2026-12-23')), /United Kingdom$/);
    }
    await assert.rejects(resolveLocation({ city: 'Oslo', country: 'Atlantis' }), /Unknown country/);
    await assert.rejects(resolveLocation({ city: 'Oslo', country: 'JP' }), /in Japan/);
  });

  it('gives a point its own time zone, wherever the computer is', async () => {
    const day = computeDay(await resolveLocation({ lat: 40.7128, lon: -74.006 }), '2026-06-15');
    assert.equal(day.status, 'fallback');
    assert.equal(day.clock.zone, 'America/New_York');
    assert.match(day.times!.dhuhr.printed, /^1[23]:/);
  });

  it('refuses an authority for a place it publishes nothing near', async () => {
    await assert.rejects(resolveLocation({ lat: 40.7128, lon: -74.006, authority: 'sweden' }), /nothing near/);
    await assert.rejects(resolveLocation({ placeId: 'sweden:stockholm', authority: 'morocco' }), /nothing near/);
    const uppsala = await resolveLocation({ lat: 59.86, lon: 17.64, authority: 'sweden' });
    assert.equal(uppsala.kind, 'authority');
  });

  it('computes by a method at the place that is configured', async () => {
    const loc = await resolveLocation({ placeId: 'sweden:stockholm', method: 'mwl' });
    assert.ok(loc.kind === 'fallback');
    assert.equal(loc.tz, 'Europe/Stockholm');
    assert.equal(loc.placeName, 'Stockholm');
  });

  it('says so where the sun does not set, and gives no times', async () => {
    const loc = await resolveLocation({ lat: 69.65, lon: 18.96, method: 'mwl' });
    const day = computeDay(loc, '2026-06-21');
    assert.equal(day.times, null);
    assert.match(day.note ?? '', /sun/);
  });

  it('refuses half a coordinate and a time zone that is not one', async () => {
    await assert.rejects(resolveLocation({ lat: 59 }), /both --lat and --lon/);
    await assert.rejects(resolveLocation({ lat: 40, lon: -74, tz: 'Mars/Olympus' }), /time zone/);
  });
});
