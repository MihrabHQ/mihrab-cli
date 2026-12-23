import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { alreadyReached, findReachedPrayer, notificationCommand } from '../src/commands/watch.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay, computeNextPrayer, eventsAround, timeline } from '../src/engine/schedule.js';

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
    assert.equal(info1.prev, 'isha');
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
    const events = eventsAround(loc, undefined, day.times.dhuhr.instant);
    const fired = new Set<string>();

    // Sunrise should never trigger a prayer hook
    const atSunrise = day.times.sunrise.instant.getTime() + 2000;
    assert.equal(findReachedPrayer(events, atSunrise, fired), null);

    // Maghrib triggers once, not twice
    const atMaghrib = day.times.maghrib.instant.getTime() + 5000;
    const first = findReachedPrayer(events, atMaghrib, fired);
    assert.equal(first?.key, 'maghrib');
    const second = findReachedPrayer(events, atMaghrib + 1000, fired);
    assert.equal(second, null);

    // --before 10 with --prayers maghrib triggers 10 min before Maghrib and ignores Dhuhr
    const firedLead = new Set<string>();
    const tenMinBeforeMaghrib = day.times.maghrib.instant.getTime() - 10 * 60_000 + 2000;
    const lead = findReachedPrayer(events, tenMinBeforeMaghrib, firedLead, {
      beforeMinutes: 10,
      prayers: ['maghrib'],
    });
    assert.equal(lead?.key, 'maghrib');

    const tenMinBeforeDhuhr = day.times.dhuhr.instant.getTime() - 10 * 60_000 + 2000;
    const skipped = findReachedPrayer(events, tenMinBeforeDhuhr, firedLead, {
      beforeMinutes: 10,
      prayers: ['maghrib'],
    });
    assert.equal(skipped, null);
  });

  it('keeps an ʿIshāʾ that comes after midnight as the next prayer, and announces it', async () => {
    // Kristiansund: the Norwegian calendar's ʿIshāʾ in June: after midnight, on the row of the day before.
    const loc = await resolveLocation({ placeId: 'norway:NO1505' });
    const day = computeDay(loc, '2026-06-20');
    const isha = day.times!.isha.instant;
    const midnight = new Date('2026-06-21T00:00:00+02:00');
    assert.ok(isha > midnight, `ʿIshāʾ of 20 June at ${isha.toISOString()}`);

    const before = new Date(isha.getTime() - 5 * 60_000);
    const info = computeNextPrayer(loc, undefined, before);
    assert.equal(info.next, 'isha');
    assert.equal(info.nextDate, '2026-06-20');
    assert.equal(info.minutesUntil, 5);
    assert.equal(info.current, 'maghrib');

    const reached = findReachedPrayer(
      eventsAround(loc, undefined, isha),
      isha.getTime() + 1000,
      alreadyReached(eventsAround(loc, undefined, before), before.getTime()),
    );
    assert.deepEqual(reached, { key: 'isha', printed: day.times!.isha.printed, date: '2026-06-20' });
  });

  it('gives the reminder for an early prayer on the evening before', async () => {
    const loc = await resolveLocation({ placeId: 'norway:NO1505' });
    for (const date of ['2026-06-20', '2026-12-31']) {
      const fajr = computeDay(loc, date).times!.fajr.instant;
      const due = new Date(fajr.getTime() - 360 * 60_000);
      const reached = findReachedPrayer(eventsAround(loc, undefined, due), due.getTime() + 1000, new Set(), {
        beforeMinutes: 360,
        prayers: ['fajr'],
      });
      assert.equal(reached?.date, date);
    }
  });

  it('announces nothing that had come before it was started', async () => {
    const loc = await resolveLocation({ placeId: 'sweden:stockholm' });
    const at = new Date(computeDay(loc, '2026-12-15').times!.maghrib.instant.getTime() + 5000);
    const events = eventsAround(loc, undefined, at);
    assert.equal(findReachedPrayer(events, at.getTime(), alreadyReached(events, at.getTime())), null);
  });

  it('says every prayer of a year once and in order, over clock changes and the turn of the year', async () => {
    for (const cfg of [{ placeId: 'sweden:stockholm' }, { placeId: 'norway:NO1505' }]) {
      const loc = await resolveLocation(cfg);
      let now = new Date('2026-01-01T12:00:00Z');
      const end = Date.parse('2027-01-02T12:00:00Z');
      const seen = new Map<string, number>();
      while (now.getTime() < end) {
        const info = computeNextPrayer(loc, undefined, now);
        assert.ok(info.msUntil > 0);
        assert.ok(info.msUntil < 24 * 3600_000, `${info.next} ${info.nextDate}: ${info.minutesUntil} min`);
        const id = `${info.nextDate} ${info.next}`;
        assert.ok(!seen.has(id), `${id} came twice`);
        seen.set(id, info.nextTime.instant.getTime());
        now = info.nextTime.instant;
      }
      for (let d = new Date('2026-01-02T00:00:00Z'); d < new Date('2027-01-02T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
        for (const key of ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']) {
          const id = `${d.toISOString().slice(0, 10)} ${key}`;
          assert.ok(seen.has(id), `${id} was passed over`);
        }
      }
    }
  });

  it('hands a notification to the system without a name in it being read as a command', () => {
    const nasty = `L'Aquila "$(id)" <b>&`;
    assert.deepEqual(notificationCommand('Mihrab', nasty, 'linux')?.args, ['--', 'Mihrab', nasty]);
    const win = notificationCommand('Mihrab', nasty, 'win32')!;
    assert.ok(win.args.every(a => !a.includes('Aquila')));
    assert.ok(win.env!.MIHRAB_TOAST!.includes('&lt;b&gt;&amp;'));
    assert.equal(notificationCommand('a', 'b', 'aix'), null);
  });

  it('tells what comes before the next prayer from the prayer itself', async () => {
    const loc = await resolveLocation({ placeId: 'sweden:stockholm' });
    const at = (iso: string) => {
      const { previous, upcoming } = timeline(loc, undefined, new Date(iso));
      const prayer = upcoming.findIndex(m => m.kind === 'prayer');
      return [previous?.key, upcoming.slice(0, prayer).map(m => `${m.key} ${m.date}`), upcoming[prayer]!.key];
    };
    assert.deepEqual(at('2026-12-15T06:00:00Z'), ['fajr', ['sunrise 2026-12-15'], 'dhuhr']);
    assert.deepEqual(at('2026-12-15T09:00:00Z'), ['fajr', [], 'dhuhr']);
    assert.deepEqual(at('2026-12-15T13:00:00Z'), ['asr', [], 'maghrib']);
    assert.deepEqual(at('2026-12-15T18:00:00Z'), ['isha', ['midnight 2026-12-15', 'lastThird 2026-12-15'], 'fajr']);
    // 00:30: the last third still to come is last night's.
    assert.deepEqual(at('2026-12-15T23:30:00Z'), ['isha', ['lastThird 2026-12-15'], 'fajr']);
    const { upcoming } = timeline(loc, undefined, new Date('2026-12-15T23:30:00Z'));
    assert.deepEqual(upcoming.map(m => m.key), ['lastThird', 'fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha', 'midnight']);
  });
});
