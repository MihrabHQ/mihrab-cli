import { PRAYER_KEYS } from 'mihrab-methods/core';
import type { ClockFormat } from '../config.js';
import { hijriDateFor, type HijriChoice } from '../engine/hijri.js';
import { PRAYER_LABELS, formatTimeDisplay, placeTitle, type ResolvedDay } from '../engine/schedule.js';

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatRssFeed(opts: {
  days: ResolvedDay[];
  title: string;
  clock: ClockFormat;
  baseUrl: string;
  hijri: HijriChoice;
  now?: Date;
}): string {
  const { days, title, clock, baseUrl } = opts;
  const now = opts.now ?? new Date();
  const first = days[0];
  const placeName = first ? placeTitle(first) : 'Mihrab';
  const feedTitle = `${title} — Prayer Times (${placeName})`;
  const link = baseUrl.replace(/\/+$/, '');

  const items = days.map(day => {
    const hijri = hijriDateFor(day.date, opts.hijri);
    const itemTitle = `${day.date}${hijri ? ` (${hijri.formatted})` : ''} — ${placeName}`;
    const summaryParts = day.times
      ? PRAYER_KEYS.map(k => `${PRAYER_LABELS[k]} ${formatTimeDisplay(day.times![k].printed, clock)}`)
      : ['No times available'];
    const desc = `${summaryParts.join(' · ')} (${day.authorityLabel}, ${day.status})`;
    const pubDate = day.times?.fajr.instant.toUTCString() ?? now.toUTCString();
    const guid = `mihrab-${day.placeId ?? 'coords'}-${day.date}`;

    return [
      '    <item>',
      `      <title>${escapeXml(itemTitle)}</title>`,
      `      <link>${escapeXml(`${link}/api/day/${day.date}`)}</link>`,
      `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
      `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
      `      <description>${escapeXml(desc)}</description>`,
      '    </item>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(feedTitle)}</title>`,
    `    <link>${escapeXml(link || 'http://localhost')}</link>`,
    `    <description>${escapeXml(`Offline-first daily prayer times for ${placeName} via mihrab-cli.`)}</description>`,
    `    <lastBuildDate>${escapeXml(now.toUTCString())}</lastBuildDate>`,
    ...items,
    '  </channel>',
    '</rss>',
  ].join('\n');
}
