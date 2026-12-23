import fs from 'node:fs';
import path from 'node:path';
import { getCacheDir, type MihrabConfig } from '../config.js';
import { HIJRI_RULES, HIJRI_TABLES } from '../data/hijri.js';
import { countryOf, type ResolvedLocation } from './resolver.js';
import { addDays } from './schedule.js';

/** A month table: its first day, and one character a month after it (9: 29 days, 0: 30). */
export interface RuleTable {
  year: number;
  month: number;
  start: string;
  lengths: string;
}

export interface HijriCalendarTable extends RuleTable {
  name: string;
  /** The Mihrab prayer sources, and the countries, whose people follow it. */
  sources: string[];
  countries: string[];
  /** The months ('1448-07') the authority printed or announced itself; the others are predicted. */
  printed: string[];
}

export interface HijriTables {
  updated: string;
  calendars: Record<string, HijriCalendarTable>;
}

/** Which calendar Hijri dates are read in, and by how many days they are moved. */
export interface HijriChoice {
  id: string;
  offsetDays: number;
}

export interface HijriDate {
  day: number;
  monthNumber: number;
  month: string;
  year: number;
  formatted: string;
  /** The calendar's id and name. */
  calendar: string;
  calendarName: string;
  /** Whether the month's start is one the authority printed itself, and not a prediction. */
  printed: boolean;
}

export interface RamadanSpan {
  hijriYear: number;
  from: string; // 'YYYY-MM-DD'
  to: string; // 'YYYY-MM-DD'
  days: number;
  calendarName: string;
  printed: boolean;
}

export const UMM_AL_QURA = 'ummalqura';
/** Indonesia's government calendar: the MABIMS rule, which no feed calendar carries under its own name. */
const MABIMS = 'mabims';
/** The app's name for a prayer source, where it is not the authority's id. */
const SOURCE_NAMES: Record<string, string> = { morocco: 'habous', albania: 'kmsh' };

const MONTHS = [
  'Muharram', 'Safar', 'Rabiʻ I', 'Rabiʻ II', 'Jumada I', 'Jumada II',
  'Rajab', 'Shaʻban', 'Ramadan', 'Shawwal', 'Dhuʻl-Qiʻdah', 'Dhuʻl-Hijjah',
];

let tables: HijriTables | null = null;

export function hijriCachePath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getCacheDir(env), 'hijri.json');
}

function isTables(value: unknown): value is HijriTables {
  const v = value as HijriTables | null;
  return (
    !!v &&
    typeof v.updated === 'string' &&
    !!v.calendars &&
    typeof v.calendars === 'object' &&
    Object.values(v.calendars).every(
      c =>
        typeof c?.name === 'string' &&
        Number.isInteger(c.year) &&
        c.month >= 1 &&
        c.month <= 12 &&
        /^\d{4}-\d{2}-\d{2}$/.test(c.start) &&
        /^[90]+$/.test(c.lengths) &&
        Array.isArray(c.sources) &&
        Array.isArray(c.countries) &&
        Array.isArray(c.printed),
    )
  );
}

/** The tables in force: those built in, or the ones `mihrab sync` fetched when they are newer. */
export function hijriTables(env: NodeJS.ProcessEnv = process.env): HijriTables {
  if (tables) return tables;
  tables = HIJRI_TABLES;
  try {
    const cached: unknown = JSON.parse(fs.readFileSync(hijriCachePath(env), 'utf8'));
    if (isTables(cached) && Date.parse(cached.updated) > Date.parse(tables.updated)) tables = cached;
  } catch {
    // Nothing fetched, or not readable: the tables built in answer.
  }
  return tables;
}

/** Makes these the tables in force (`mihrab sync`, and the tests). */
export function setHijriTables(next: HijriTables | null): void {
  tables = next;
}

/** Every calendar that can be asked for by name. */
export function hijriCalendars(): { id: string; name: string }[] {
  return [
    { id: UMM_AL_QURA, name: 'Umm al-Qura' },
    { id: MABIMS, name: 'Indonesia — Kemenag (MABIMS)' },
    ...Object.entries(hijriTables().calendars)
      .filter(([id]) => id !== UMM_AL_QURA)
      .map(([id, c]) => ({ id, name: c.name })),
  ];
}

/**
 * The calendar for a location: the one asked for, or on 'auto' the prayer
 * source's own — as the Mihrab app follows it. An authority with no calendar
 * of its own here gets Umm al-Qura's, and every output says whose it is.
 */
export function hijriChoiceFor(loc: ResolvedLocation, cfg: MihrabConfig): HijriChoice {
  const offsetDays = cfg.hijriOffset ?? 0;
  if (!Number.isInteger(offsetDays) || Math.abs(offsetDays) > 2) {
    throw new Error(`Invalid hijriOffset "${cfg.hijriOffset}". Expected whole days between -2 and 2.`);
  }
  const asked = (cfg.hijri ?? 'auto').toLowerCase();
  if (asked !== 'auto') {
    if (!hijriCalendars().some(c => c.id === asked)) {
      throw new Error(
        `Unknown Hijri calendar "${cfg.hijri}". Expected auto, ${hijriCalendars().map(c => c.id).join(', ')}.`,
      );
    }
    return { id: asked, offsetDays };
  }
  const calendars = Object.entries(hijriTables().calendars);
  if (loc.kind === 'authority') {
    if (loc.authority === 'indonesia') return { id: MABIMS, offsetDays };
    const source = SOURCE_NAMES[loc.authority] ?? loc.authority;
    const own = calendars.find(([, c]) => c.sources.includes(source));
    if (own) return { id: own[0], offsetDays };
  }
  const country = countryOf(loc);
  if (country) {
    const local = calendars.find(([, c]) => c.countries.includes(country));
    if (local) return { id: local[0], offsetDays };
  }
  return { id: UMM_AL_QURA, offsetDays };
}

const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const startsOf = new WeakMap<RuleTable, number[]>();

function fromTable(table: RuleTable, day: number): { year: number; month: number; day: number } | null {
  let starts = startsOf.get(table);
  if (!starts) {
    starts = [dayNumber(table.start)];
    for (const ch of table.lengths) starts.push(starts[starts.length - 1]! + (ch === '9' ? 29 : 30));
    startsOf.set(table, starts);
  }
  if (day < starts[0]! || day >= starts[starts.length - 1]!) return null;
  let lo = 0;
  let hi = starts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= day) lo = mid;
    else hi = mid - 1;
  }
  const index = table.month - 1 + lo;
  return { year: table.year + Math.floor(index / 12), month: (index % 12) + 1, day: day - starts[lo]! + 1 };
}

let ummAlQura: Intl.DateTimeFormat | null = null;

function fromUmmAlQura(iso: string): { year: number; month: number; day: number } | null {
  ummAlQura ??= new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  });
  const parts = ummAlQura.formatToParts(new Date(`${iso}T12:00:00Z`));
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  const out = { year: get('year'), month: get('month'), day: get('day') };
  return out.year && out.month && out.day ? out : null;
}

/** A civil date ('YYYY-MM-DD') in a Hijri calendar. Offline: the tables and Node's own calendar data. */
export function hijriDateFor(isoDate: string, choice: HijriChoice): HijriDate | null {
  const iso = addDays(isoDate, choice.offsetDays);
  const calendar = choice.id === UMM_AL_QURA ? null : hijriTables().calendars[choice.id];
  const table = choice.id === MABIMS ? HIJRI_RULES.mabims : calendar;
  const laid = table ? fromTable(table, dayNumber(iso)) : null;
  const date = laid ?? fromUmmAlQura(iso);
  if (!date) return null;
  const month = MONTHS[date.month - 1]!;
  const id = laid ? choice.id : UMM_AL_QURA;
  return {
    day: date.day,
    monthNumber: date.month,
    month,
    year: date.year,
    formatted: `${date.day} ${month} ${date.year} AH`,
    calendar: id,
    calendarName: hijriCalendars().find(c => c.id === id)?.name ?? id,
    printed: calendar
      ? laid !== null &&
        choice.offsetDays === 0 &&
        calendar.printed.includes(`${date.year}-${String(date.month).padStart(2, '0')}`)
      : id === UMM_AL_QURA && choice.id === UMM_AL_QURA && choice.offsetDays === 0,
  };
}

/** How sure a Hijri date is, in a few words: whose calendar, and whether the month is only predicted. */
export function hijriBasis(h: { calendarName: string; printed: boolean }): string {
  return h.printed ? `${h.calendarName} calendar` : `${h.calendarName} calendar, month predicted`;
}

/**
 * Finds the Gregorian start and end dates for Ramadan in a Hijri calendar. Accepts either a Gregorian year (>= 1900), a Hijri year (1400..1899),
 * or undefined (current Ramadan if inside Ramadan, else upcoming Ramadan from todayIso).
 */
export function findRamadanSpan(
  yearArg: number | undefined,
  todayIso: string,
  choice: HijriChoice,
): RamadanSpan {
  let targetHijriYear: number;
  if (yearArg !== undefined) {
    if (yearArg >= 1900 && yearArg <= 2200) {
      // Find the first Ramadan occurring in this Gregorian year.
      let found: number | null = null;
      let cur = `${yearArg}-01-01`;
      const end = `${yearArg}-12-31`;
      while (cur <= end) {
        const h = hijriDateFor(cur, choice);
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
    const todayH = hijriDateFor(todayIso, choice);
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
    const h = hijriDateFor(probe, choice);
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
    const h = hijriDateFor(prev, choice);
    if (!h || h.year !== targetHijriYear || h.monthNumber !== 9) break;
    from = prev;
  }

  let to = hit;
  let days = 1;
  let cursor = from;
  while (true) {
    const next = addDays(cursor, 1);
    const h = hijriDateFor(next, choice);
    if (!h || h.year !== targetHijriYear || h.monthNumber !== 9) {
      to = cursor;
      break;
    }
    cursor = next;
    days++;
  }

  const first = hijriDateFor(from, choice)!;
  return {
    hijriYear: targetHijriYear,
    from,
    to,
    days,
    calendarName: first.calendarName,
    printed: first.printed,
  };
}
