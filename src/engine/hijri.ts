import { addDays } from './schedule.js';

export interface HijriDate {
  day: number;
  monthNumber: number;
  month: string;
  year: number;
  formatted: string;
}

export interface RamadanSpan {
  hijriYear: number;
  from: string; // 'YYYY-MM-DD'
  to: string; // 'YYYY-MM-DD'
  days: number;
}

/**
 * Formats a civil date ('YYYY-MM-DD') in the Hijri (Umm al-Qura) calendar using
 * Node's built-in ICU data — 100% offline.
 */
export function hijriDateFor(isoDate: string, offsetDays = 0): HijriDate | null {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  const noonUtc = new Date(Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0));
  try {
    const longFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const numFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: 'UTC',
      month: 'numeric',
    });
    const parts = longFmt.formatToParts(noonUtc);
    const numParts = numFmt.formatToParts(noonUtc);
    const day = Number(parts.find(p => p.type === 'day')?.value ?? 0);
    const month = parts.find(p => p.type === 'month')?.value ?? '';
    const monthNumber = Number(numParts.find(p => p.type === 'month')?.value ?? 0);
    const year = Number(parts.find(p => p.type === 'year')?.value ?? 0);
    if (!day || !month || !monthNumber || !year) return null;
    return {
      day,
      monthNumber,
      month,
      year,
      formatted: `${day} ${month} ${year} AH`,
    };
  } catch {
    return null;
  }
}

/**
 * Finds the Gregorian start and end dates for Ramadan using the offline Umm al-Qura
 * calendar. Accepts either a Gregorian year (>= 1900), a Hijri year (1400..1899),
 * or undefined (current Ramadan if inside Ramadan, else upcoming Ramadan from todayIso).
 */
export function findRamadanSpan(
  yearArg: number | undefined,
  todayIso: string,
  offsetDays = 0,
): RamadanSpan {
  let targetHijriYear: number;
  if (yearArg !== undefined) {
    if (yearArg >= 1900 && yearArg <= 2200) {
      // Find the first Ramadan occurring in this Gregorian year.
      let found: number | null = null;
      let cur = `${yearArg}-01-01`;
      const end = `${yearArg}-12-31`;
      while (cur <= end) {
        const h = hijriDateFor(cur, offsetDays);
        if (h && h.monthNumber === 9) {
          found = h.year;
          break;
        }
        cur = addDays(cur, 1);
      }
      if (!found) {
        throw new Error(`Could not resolve Ramadan for Gregorian year ${yearArg}.`);
      }
      targetHijriYear = found;
    } else if (yearArg >= 1350 && yearArg < 1900) {
      targetHijriYear = yearArg;
    } else {
      throw new Error(`Invalid year "${yearArg}". Pass a Gregorian year (e.g. 2027) or Hijri year (e.g. 1448).`);
    }
  } else {
    const todayH = hijriDateFor(todayIso, offsetDays);
    if (!todayH) {
      throw new Error('Could not compute Hijri calendar on this runtime.');
    }
    targetHijriYear = todayH.monthNumber > 9 ? todayH.year + 1 : todayH.year;
  }

  // Locate any day inside targetHijriYear month 9 by scanning around the estimated Gregorian date.
  const approxGregYear = Math.floor(targetHijriYear * 0.970224 + 621.57);
  let probe = `${approxGregYear}-01-01`;
  let hit: string | null = null;
  for (let i = 0; i < 420; i++) {
    const h = hijriDateFor(probe, offsetDays);
    if (h && h.year === targetHijriYear && h.monthNumber === 9) {
      hit = probe;
      break;
    }
    probe = addDays(probe, 1);
  }
  if (!hit) {
    throw new Error(`Could not locate Ramadan ${targetHijriYear} AH.`);
  }

  // Walk backwards to Ramadan 1 and forwards to the last day of Ramadan.
  let from = hit;
  while (true) {
    const prev = addDays(from, -1);
    const h = hijriDateFor(prev, offsetDays);
    if (!h || h.year !== targetHijriYear || h.monthNumber !== 9) break;
    from = prev;
  }

  let to = hit;
  let days = 1;
  let cursor = from;
  while (true) {
    const next = addDays(cursor, 1);
    const h = hijriDateFor(next, offsetDays);
    if (!h || h.year !== targetHijriYear || h.monthNumber !== 9) {
      to = cursor;
      break;
    }
    cursor = next;
    days++;
  }

  return { hijriYear: targetHijriYear, from, to, days };
}
