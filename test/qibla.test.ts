import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeQibla } from '../src/engine/qibla.js';

describe('qibla calculation', () => {
  it('computes accurate bearings and distances for known cities', () => {
    const stockholm = computeQibla(59.3293, 18.0686);
    assert.ok(stockholm.bearing >= 147 && stockholm.bearing <= 149, `got ${stockholm.bearing}`);
    assert.equal(stockholm.compass, 'SSE');
    assert.ok(stockholm.distanceKm > 4400 && stockholm.distanceKm < 4700);

    const newYork = computeQibla(40.7128, -74.006);
    assert.ok(newYork.bearing >= 58 && newYork.bearing <= 59, `got ${newYork.bearing}`);
    assert.equal(newYork.compass, 'ENE');

    const jakarta = computeQibla(-6.2088, 106.8456);
    assert.ok(jakarta.bearing >= 294 && jakarta.bearing <= 296, `got ${jakarta.bearing}`);
    assert.equal(jakarta.compass, 'WNW');
  });
});
