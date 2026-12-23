import {
  CalculationMethod,
  Coordinates,
  Madhab,
  PrayerTimes,
  type CalculationParameters,
} from 'adhan';
import type { AsrChoice, PrayerKey } from 'mihrab-methods/core';
import { FALLBACK_METHODS, type FallbackMethodId } from '../config.js';
import type { ResolvedDay, ResolvedTime } from './schedule.js';

const METHOD_NAMES: Record<FallbackMethodId, string> = {
  mwl: 'Muslim World League (adhan fallback)',
  isna: 'ISNA (adhan fallback)',
  egyptian: 'Egyptian General Authority (adhan fallback)',
  karachi: 'University of Islamic Sciences, Karachi (adhan fallback)',
  ummalqura: 'Umm al-Qura (adhan fallback)',
  dubai: 'Dubai (adhan fallback)',
  kuwait: 'Kuwait (adhan fallback)',
  qatar: 'Qatar (adhan fallback)',
  singapore: 'Singapore (adhan fallback)',
  tehran: 'Tehran (adhan fallback)',
  turkey: 'Turkey (adhan fallback)',
  moonsighting: 'Moonsighting Committee (adhan fallback)',
};

export function isValidFallbackMethod(value: string): value is FallbackMethodId {
  return (FALLBACK_METHODS as readonly string[]).includes(value);
}

export function fallbackMethodLabel(method: FallbackMethodId): string {
  return METHOD_NAMES[method];
}

function getParams(method: FallbackMethodId, asr?: AsrChoice): CalculationParameters {
  let params: CalculationParameters;
  switch (method) {
    case 'mwl':
      params = CalculationMethod.MuslimWorldLeague();
      break;
    case 'isna':
      params = CalculationMethod.NorthAmerica();
      break;
    case 'egyptian':
      params = CalculationMethod.Egyptian();
      break;
    case 'karachi':
      params = CalculationMethod.Karachi();
      break;
    case 'ummalqura':
      params = CalculationMethod.UmmAlQura();
      break;
    case 'dubai':
      params = CalculationMethod.Dubai();
      break;
    case 'kuwait':
      params = CalculationMethod.Kuwait();
      break;
    case 'qatar':
      params = CalculationMethod.Qatar();
      break;
    case 'singapore':
      params = CalculationMethod.Singapore();
      break;
    case 'tehran':
      params = CalculationMethod.Tehran();
      break;
    case 'turkey':
      params = CalculationMethod.Turkey();
      break;
    case 'moonsighting':
      params = CalculationMethod.MoonsightingCommittee();
      break;
  }
  if (asr === 'hanafi') {
    params.madhab = Madhab.Hanafi;
  } else {
    params.madhab = Madhab.Shafi;
  }
  return params;
}

function formatHHMMInZone(date: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const h = parts.find(p => p.type === 'hour')?.value ?? '00';
  const m = parts.find(p => p.type === 'minute')?.value ?? '00';
  return `${h}:${m}`;
}

function zoneOffsetMinutes(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - date.getTime()) / 60000);
}

export function computeFallbackDay(opts: {
  lat: number;
  lon: number;
  date: string;
  method: FallbackMethodId;
  asr?: AsrChoice;
  /** The zone on the ground there (`timeZoneAt`), never the computer's. */
  tz: string;
  placeName?: string;
  country?: string | null;
}): ResolvedDay {
  const { tz } = opts;
  const [y, m, d] = opts.date.split('-').map(Number) as [number, number, number];
  const localDate = new Date(y, m - 1, d);
  const coords = new Coordinates(opts.lat, opts.lon);
  const params = getParams(opts.method, opts.asr);
  const pt = new PrayerTimes(coords, localDate, params);

  const makeTime = (instant: Date): ResolvedTime => ({
    instant,
    printed: formatHHMMInZone(instant, tz),
    basis: 'fallback',
  });

  // Where the sun does not rise, or does not set, the calculation has no answer for some of the six.
  const instants = { fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr, asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha };
  const known = Object.values(instants).every(d => Number.isFinite(d.getTime()));
  const times = known
    ? (Object.fromEntries(Object.entries(instants).map(([k, d]) => [k, makeTime(d)])) as Record<PrayerKey, ResolvedTime>)
    : null;

  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return {
    date: opts.date,
    placeName: opts.placeName || `${opts.lat.toFixed(4)}, ${opts.lon.toFixed(4)}`,
    placeId: null,
    country: opts.country ?? null,
    lat: opts.lat,
    lon: opts.lon,
    sourceKind: 'fallback',
    authority: null,
    authorityLabel: fallbackMethodLabel(opts.method),
    fallbackMethod: opts.method,
    status: 'fallback',
    certifiedFrom: null,
    certifiedUntil: null,
    clock: {
      zone: tz,
      offsetMinutes: zoneOffsetMinutes(noonUtc, tz),
      label: tz,
    },
    asrShadow: opts.asr === 'hanafi' ? 2 : 1,
    times,
    ...(times ? {} : { note: 'The sun does not rise or does not set there that day, and this calculation has no rule for it. Ask your local mosque which times it follows.' }),
  };
}
