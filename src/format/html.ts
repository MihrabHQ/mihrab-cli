import { PRAYER_KEYS } from 'mihrab-methods/core';
import type { ClockFormat } from '../config.js';
import { hijriBasis, type HijriDate } from '../engine/hijri.js';
import type { QiblaResult } from '../engine/qibla.js';
import {
  PRAYER_LABELS,
  formatDuration,
  distanceNote,
  formatTimeDisplay,
  placeTitle,
  type NextPrayerInfo,
  type NightThirds,
  type ResolvedDay,
} from '../engine/schedule.js';
import { statusDescription } from './table.js';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pageStyle(compact: boolean): string {
  return `  <style>
    :root { color-scheme: light dark; --bg: #fafaf8; --card: #ffffff; --fg: #1a1a1a; --muted: #666; --accent: #1b6b4b; --border: #e5e5e0; --hi: #eef7f3; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #111312; --card: #191d1b; --fg: #f1f3f2; --muted: #9aa39e; --accent: #4ec493; --border: #2a302d; --hi: #1d2d26; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: ${compact ? 'transparent' : 'var(--bg)'}; color: var(--fg); padding: ${compact ? '0.5rem' : '1.5rem 1rem'}; }
    main { max-width: 34rem; margin: 0 auto; background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: ${compact ? '1rem' : '1.5rem'}; }
    h1 { margin: 0 0 0.25rem; font-size: 1.4rem; }
    .sub { color: var(--muted); font-size: 0.9rem; margin: 0 0 1rem; }
    .banner { background: var(--hi); border: 1px solid var(--border); border-radius: 10px; padding: 0.75rem 1rem; margin-bottom: 1rem; font-size: 0.95rem; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); }
    tr.next td { background: var(--hi); font-weight: 600; color: var(--accent); }
    tr.meta td { color: var(--muted); font-size: 0.9rem; }
    td.time { text-align: right; font-variant-numeric: tabular-nums; }
    .badge { display: inline-block; margin-left: 0.5rem; font-size: 0.8rem; font-weight: 500; }
    footer { margin-top: 1.25rem; font-size: 0.82rem; color: var(--muted); line-height: 1.6; }
    nav { margin-top: 0.75rem; display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; }
    a { color: var(--accent); text-decoration: none; }
    form { display: flex; gap: 0.5rem; margin: 1rem 0; }
    input { flex: 1; min-width: 0; font: inherit; padding: 0.6rem 0.75rem; border: 1px solid var(--muted); border-radius: 10px; background: var(--bg); color: var(--fg); }
    button { font: inherit; padding: 0.6rem 1rem; border: 0; border-radius: 10px; background: var(--accent); color: var(--card); font-weight: 600; }
    ul { list-style: none; margin: 0; padding: 0; }
    li a { display: block; padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); }
    a:hover { text-decoration: underline; }
  </style>`;
}

/**
 * For choosing a city: the first page of a server that was not told where it
 * is, and the answer to a city that is not known or is more than one.
 */
export function formatHtmlChooser(opts: {
  title: string;
  /** What was asked for and could not be found, or what else is to be said. */
  message?: string;
  query?: string;
  cities: readonly { id: string; label: string }[];
}): string {
  const { title, message, query, cities } = opts;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
${pageStyle(false)}
</head>
<body>
  <main>
    <h1>${esc(title)}</h1>
    <p class="sub">Choose a city to see its prayer times.</p>
    ${message ? `<div class="banner">${esc(message)}</div>` : ''}
    <form action="./" method="get">
      <input type="search" name="city" value="${esc(query ?? '')}" placeholder="City" aria-label="City" required autofocus>
      <button>Show</button>
    </form>
    ${cities.length > 0 ? `<ul>${cities.map(c => `<li><a href="./?placeId=${encodeURIComponent(c.id)}">${esc(c.label)}</a></li>`).join('')}</ul>` : ''}
    <footer>
      <div>The address of a city's page can be bookmarked. For this server to open on one by itself, set MIHRAB_CITY where it is started. The Nextcloud app does not need it: there everyone chooses their own.</div>
    </footer>
  </main>
</body>
</html>`;
}

export function formatHtmlDashboard(opts: {
  title: string;
  day: ResolvedDay;
  nextInfo: NextPrayerInfo | null;
  hijri: HijriDate | null;
  night: NightThirds | null;
  qibla: QiblaResult;
  clock: ClockFormat;
  refreshSeconds?: number;
  compact?: boolean;
  /** A version that is newer than this one. */
  update?: string | null;
}): string {
  const { title, day, nextInfo, hijri, night, qibla, clock, compact } = opts;
  const refresh = opts.refreshSeconds ?? 60;

  const rows = day.times
    ? PRAYER_KEYS.map(k => {
        const isNext = nextInfo && nextInfo.nextDate === day.date && nextInfo.next === k;
        const t = formatTimeDisplay(day.times![k].printed, clock);
        const badge = isNext ? `<span class="badge">in ${esc(formatDuration(nextInfo.msUntil))}</span>` : '';
        return `<tr class="${isNext ? 'next' : ''}"><td>${esc(PRAYER_LABELS[k])}</td><td class="time">${esc(t)} ${badge}</td></tr>`;
      }).join('\n')
    : `<tr><td colspan="2">No prayer times available for this date.${day.note ? ` ${esc(day.note)}` : ''}</td></tr>`;
  const far = distanceNote(day);

  const nightRows = night
    ? `
      <tr class="meta"><td>Midnight</td><td class="time">${esc(formatTimeDisplay(night.midnight.printed, clock))}</td></tr>
      <tr class="meta"><td>Last third</td><td class="time">${esc(formatTimeDisplay(night.lastThird.printed, clock))}</td></tr>`
    : '';

  const nextBanner = nextInfo
    ? `<div class="banner">Next: <strong>${esc(PRAYER_LABELS[nextInfo.next])}</strong> at <strong>${esc(formatTimeDisplay(nextInfo.nextTime.printed, clock))}</strong> (${esc(formatDuration(nextInfo.msUntil))})${nextInfo.current ? ` · Active: <strong>${esc(PRAYER_LABELS[nextInfo.current])}</strong>` : ''}</div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="${refresh}">
  <title>${esc(title)} — ${esc(day.placeName)}</title>
${pageStyle(Boolean(compact))}
</head>
<body>
  <main>
    <h1>${esc(title)} · ${esc(placeTitle(day))}</h1>
    <p class="sub">${esc(day.date)}${hijri ? ` · ${esc(hijri.formatted)}` : ''}<br>${esc(day.authorityLabel)} · ${esc(day.clock.label)}${far ? `<br>${esc(`${day.placeName} is the ${far}`)}` : ''}</p>
    ${nextBanner}
    <table>
      ${rows}
      ${nightRows}
    </table>
    <footer>
      <div>Qibla: ${qibla.bearing.toFixed(1)}° ${esc(qibla.compass)} ${esc(qibla.arrow)} (${qibla.distanceKm.toLocaleString('en-US')} km)</div>
      ${hijri ? `<div>Hijri: ${esc(hijriBasis(hijri))}</div>` : ''}
      <div>Status: ${esc(statusDescription(day))}</div>${
        compact
          ? ''
          : `
      <nav>
        <a href="./?choose=1">Another city</a>
        <a href="api/today">JSON today</a>
        <a href="api/next">JSON next</a>
        <a href="api/week">JSON week</a>
        <a href="api/ramadan">Ramadan</a>
        <a href="calendar.ics">Subscribe .ics</a>
        <a href="feed.xml">RSS feed</a>
        <a href="metrics">Prometheus</a>
      </nav>${opts.update ? `
      <div><a href="https://github.com/MihrabHQ/mihrab-cli/blob/main/docs/install.md#update">Mihrab ${esc(opts.update)} is out: how to update</a></div>` : ''}`
      }
    </footer>
  </main>
</body>
</html>`;
}
