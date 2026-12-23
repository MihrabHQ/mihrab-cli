/**
 * mihrab-methods' Hijri feed (`hijri.json`: the month starts the authorities
 * print) made into the tables the everyday commands read.
 *
 * Reading the feed is the library's own work (`parseHijriFeed`,
 * `settleHijriStarts`), and the library's reader is only in its full entry,
 * which loads every authority. So it is done where it is worth that — by
 * `mihrab sync`, and by scripts/update-hijri.mjs for the copy built in — and
 * what is kept is the result: a start and the length of each month after it.
 */
import type { HijriTables, RuleTable } from './hijri.js';

const DAY_MS = 86_400_000;
const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

function starts(rule: RuleTable): number[] {
  const out = [dayNumber(rule.start)];
  for (const ch of rule.lengths) out.push(out[out.length - 1]! + (ch === '9' ? 29 : 30));
  return out;
}

/** The feed as tables, or null when it is not a feed this version understands. */
export async function compileHijriFeed(
  raw: unknown,
  rules: Record<'mabims' | 'khgt', RuleTable>,
): Promise<HijriTables | null> {
  const { parseHijriFeed, settleHijriStarts } = await import('mihrab-methods');
  const feed = parseHijriFeed(raw);
  if (!feed) return null;
  const calendars: HijriTables['calendars'] = {};
  for (const [id, calendar] of Object.entries(feed.calendars)) {
    const rule = rules[calendar.before];
    const index = (list: readonly { year: number; month: number; start: string }[]) =>
      new Map(list.map(m => [(m.year - rule.year) * 12 + (m.month - rule.month), dayNumber(m.start)]));
    const laid = settleHijriStarts(starts(rule), index(calendar.months), index(calendar.predicted));
    calendars[id] = {
      name: calendar.names.en!,
      sources: [...calendar.sources],
      countries: [...calendar.countries],
      year: rule.year,
      month: rule.month,
      start: new Date(laid[0]! * DAY_MS).toISOString().slice(0, 10),
      lengths: laid.slice(1).map((d, i) => (d - laid[i]! === 29 ? '9' : '0')).join(''),
      printed: calendar.months.map(m => `${m.year}-${String(m.month).padStart(2, '0')}`),
    };
  }
  return { updated: feed.updated, calendars };
}
