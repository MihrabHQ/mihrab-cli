import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMqttDiscoveryMessages } from '../src/commands/mqtt.js';
import { buildHaState } from '../src/engine/haState.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay } from '../src/engine/schedule.js';

describe('Home Assistant state & MQTT auto-discovery', () => {
  it('computes Ramadan, Friday, Hijri, and in_last_third flags accurately', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });

    // Friday during Ramadan 1448 AH (2027-02-12 is a Friday in Ramadan)
    const fridayRamadan = buildHaState(loc, { authority: 'sweden' }, new Date('2027-02-12T10:00:00Z'));
    assert.equal(fridayRamadan.is_ramadan, true);
    assert.ok(fridayRamadan.ramadan_day !== null && fridayRamadan.ramadan_day >= 1 && fridayRamadan.ramadan_day <= 30);
    assert.equal(fridayRamadan.is_friday, true);
    assert.equal(fridayRamadan.hijri_month_number, 9);
    assert.equal(fridayRamadan.hijri_year, 1448);
    assert.equal(fridayRamadan.in_last_third, false);

    // 02:30 UTC (03:30 Stockholm) on 2026-12-15 is inside the last third of the night (00:57..05:58)
    const tahajjud = buildHaState(loc, { authority: 'sweden' }, new Date('2026-12-15T02:30:00Z'));
    assert.equal(tahajjud.is_ramadan, false);
    assert.equal(tahajjud.ramadan_day, null);
    assert.equal(tahajjud.is_friday, false); // Tuesday
    assert.equal(tahajjud.in_last_third, true);
  });

  it('keeps last night’s ʿIshāʾ, midnight and last third until they have come', async () => {
    const loc = await resolveLocation({ placeId: 'norway:NO1505' });
    const isha = computeDay(loc, '2026-06-20').times!.isha.instant;
    const cfg = { placeId: 'norway:NO1505' };
    const before = buildHaState(loc, cfg, new Date(isha.getTime() - 60_000));
    assert.equal(before.date, '2026-06-21');
    assert.equal(before.isha, isha.toISOString());
    assert.equal(before.next_prayer, 'isha');
    assert.equal(before.next_prayer_time, isha.toISOString());
    const later = buildHaState(loc, cfg, new Date(isha.getTime() + 120_000));
    assert.notEqual(later.isha, isha.toISOString());
  });

  it('builds valid HA MQTT discovery payloads for all sensors and binary sensors', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const state = buildHaState(loc, { authority: 'sweden' }, new Date('2026-12-15T10:00:00Z'));
    const msgs = buildMqttDiscoveryMessages(state, {
      discoveryPrefix: 'homeassistant',
      baseTopic: 'mihrab',
      version: '0.1.0',
    });

    const topics = msgs.map(m => m.topic);
    assert.ok(topics.includes('homeassistant/sensor/mihrab_fajr/config'));
    assert.ok(topics.includes('homeassistant/sensor/mihrab_maghrib/config'));
    assert.ok(topics.includes('homeassistant/sensor/mihrab_last_third/config'));
    assert.ok(topics.includes('homeassistant/sensor/mihrab_next_prayer/config'));
    assert.ok(topics.includes('homeassistant/binary_sensor/mihrab_is_ramadan/config'));
    assert.ok(topics.includes('homeassistant/binary_sensor/mihrab_is_friday/config'));
    assert.ok(topics.includes('homeassistant/binary_sensor/mihrab_certified/config'));

    const fajrMsg = msgs.find(m => m.topic === 'homeassistant/sensor/mihrab_fajr/config')!;
    assert.equal(fajrMsg.retain, true);
    const fajrCfg = JSON.parse(fajrMsg.payload);
    assert.equal(fajrCfg.device_class, 'timestamp');
    assert.equal(fajrCfg.state_topic, 'mihrab/state');
    assert.equal(fajrCfg.availability_topic, 'mihrab/status');
    assert.equal(fajrCfg.device.manufacturer, 'Mihrab');
    // Home Assistant dropped object_id in 2026.4: this is what names the entity now.
    assert.equal(fajrCfg.default_entity_id, 'sensor.mihrab_fajr');

    const ramadanMsg = msgs.find(m => m.topic === 'homeassistant/binary_sensor/mihrab_is_ramadan/config')!;
    const ramadanCfg = JSON.parse(ramadanMsg.payload);
    assert.equal(ramadanCfg.payload_on, 'ON');
    assert.equal(ramadanCfg.payload_off, 'OFF');
  });

  it('keeps the same sensors when the place is changed', async () => {
    const ids = async (placeId: string) =>
      buildMqttDiscoveryMessages(buildHaState(await resolveLocation({ placeId }), {}), { version: '0' }).map(m => {
        const c = JSON.parse(m.payload);
        return [m.topic, c.unique_id, c.device.identifiers, c.device.name].join(' ');
      });
    assert.deepEqual(await ids('sweden:stockholm'), await ids('norway:NO1505'));
  });
});
