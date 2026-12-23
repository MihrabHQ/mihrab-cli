import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hijriDateFor } from '../src/engine/hijri.js';
import { resolveLocation } from '../src/engine/resolver.js';
import { computeDay, computeNextPrayer, formatTimeDisplay } from '../src/engine/schedule.js';
import { shouldUseColor } from '../src/format/ansi.js';
import { formatCsv } from '../src/format/csv.js';
import { formatIcs } from '../src/format/ics.js';
import { formatNextTemplate } from '../src/format/template.js';
import { formatWaybar } from '../src/format/waybar.js';

describe('formatters', () => {
  it('formats 12h and 24h times properly', () => {
    assert.equal(formatTimeDisplay('00:05', '12h'), '12:05 AM');
    assert.equal(formatTimeDisplay('12:30', '12h'), '12:30 PM');
    assert.equal(formatTimeDisplay('15:18', '12h'), '3:18 PM');
    assert.equal(formatTimeDisplay('15:18', '24h'), '15:18');
  });

  it('honours NO_COLOR and --no-color', () => {
    assert.equal(shouldUseColor(true, {}, true), false);
    assert.equal(shouldUseColor(false, { NO_COLOR: '1' }, true), false);
    assert.equal(shouldUseColor(false, {}, true), true);
    assert.equal(shouldUseColor(false, {}, false), false);
  });

  it('produces valid Waybar JSON with soon/now classes and template tokens', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const day = computeDay(loc, '2026-12-15');
    assert.ok(day.times);
    const hijri = hijriDateFor('2026-12-15', { id: 'ummalqura', offsetDays: 0 });

    const soonNow = new Date(day.times.asr.instant.getTime() - 10 * 60_000);
    const info = computeNextPrayer(loc, undefined, soonNow);
    const wb = formatWaybar(info, '24h', hijri);
    assert.equal(wb.class, 'soon');
    assert.equal(wb.alt, 'asr');
    assert.ok(wb.text.includes('Asr'));
    assert.ok(wb.tooltip.includes('Stockholm'));

    const rendered = formatNextTemplate('{current} -> {next} at {time} ({in}) — {place}', info, '24h', hijri);
    assert.equal(rendered, `Dhuhr -> Asr at ${day.times.asr.printed} (10m) — Stockholm`);
  });

  it('produces RFC 4180 CSV and RFC 5545 ICS with VALARM', async () => {
    const loc = await resolveLocation({ authority: 'sweden', city: 'Stockholm' });
    const day = computeDay(loc, '2026-12-15');

    const csv = formatCsv([day], '24h');
    assert.ok(csv.startsWith('date,fajr,sunrise,dhuhr,asr,maghrib,isha,status\r\n'));
    assert.ok(csv.includes('2026-12-15,'));

    const ics = formatIcs({ days: [day], alarmMinutes: 10, durationMinutes: 20, busy: true });
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('BEGIN:VEVENT'));
    assert.ok(ics.includes('TRANSP:OPAQUE'));
    assert.ok(ics.includes('BEGIN:VALARM'));
    assert.ok(ics.includes('TRIGGER:-PT10M'));
    assert.ok(ics.includes('END:VCALENDAR'));
    // Default ICS excludes sunrise -> 5 events
    const eventCount = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
    assert.equal(eventCount, 5);
    // RFC 5545: no line over 75 octets, and the unfolded text is whole.
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  });

  it('folds long lines between characters and never inside one', async () => {
    const loc = await resolveLocation({ placeId: 'sweden:stockholm' });
    const day = { ...computeDay(loc, '2026-12-15'), placeName: 'القاهرة '.repeat(20).trim() };
    const ics = formatIcs({ days: [day] });
    assert.ok(!ics.includes('\ufffd'));
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
    assert.ok(ics.replace(/\r\n /g, '').includes(day.placeName));
  });

  it('leaves METHOD out of an event that is stored on a server (CalDAV refuses it)', async () => {
    const loc = await resolveLocation({ placeId: 'sweden:stockholm' });
    const day = computeDay(loc, '2026-12-15');
    assert.match(formatIcs({ days: [day] }), /METHOD:PUBLISH/);
    assert.doesNotMatch(formatIcs({ days: [day], stored: true }), /METHOD:/);
  });
});
