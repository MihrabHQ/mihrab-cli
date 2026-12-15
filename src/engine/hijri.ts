export interface HijriDate {
  day: number;
  month: string;
  year: number;
  formatted: string;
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
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const parts = fmt.formatToParts(noonUtc);
    const day = Number(parts.find(p => p.type === 'day')?.value ?? 0);
    const month = parts.find(p => p.type === 'month')?.value ?? '';
    const year = Number(parts.find(p => p.type === 'year')?.value ?? 0);
    if (!day || !month || !year) return null;
    return {
      day,
      month,
      year,
      formatted: `${day} ${month} ${year} AH`,
    };
  } catch {
    return null;
  }
}
