/**
 * Every listed place of every authority: what the command line gives is what
 * `mihrab-methods` gives, minute, instant and status. The dates are the ones
 * that go wrong: the solstices, both clock changes, a leap day, the turn of
 * the year, Ramadan and the days around it.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AUTHORITIES, PRAYER_KEYS, placesOf, timesFor } from 'mihrab-methods/core';
import { loadAuthority } from '../src/engine/loader.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay } from '../src/engine/schedule.js';

const FULL = [
  '2026-01-01', '2026-02-18', '2026-03-29', '2026-06-21', '2026-10-25',
  '2026-12-21', '2026-12-31', '2027-01-01', '2027-02-08', '2028-02-29',
];
// Everywhere on every date takes minutes: CI does it once, and every other run takes three of them.
const DATES = process.env.MIHRAB_PARITY === 'full' ? FULL : ['2026-06-21', '2026-12-31', '2027-01-01'];

describe('every place of every authority, held to mihrab-methods', () => {
  for (const authority of AUTHORITIES) {
    it(authority, async () => {
      await loadAuthority(authority);
      const places = placesOf(authority);
      assert.ok(places.length > 0);
      for (const place of places) {
        const loc = await resolveLocation({ placeId: place.id });
        for (const date of DATES) {
          const mine = computeDay(loc, date);
          const theirs = timesFor(place, date);
          assert.equal(mine.status, theirs.status, `${place.id} ${date}`);
          for (const k of PRAYER_KEYS) {
            const [a, b] = [mine.times?.[k], theirs.times?.[k]];
            if (a?.printed !== b?.printed || a?.instant.getTime() !== b?.instant.getTime()) {
              assert.fail(`${place.id} ${date} ${k}: ${a?.printed} is not ${b?.printed}`);
            }
          }
        }
      }
    });
  }
});
