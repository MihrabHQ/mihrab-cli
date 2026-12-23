import type { Authority, PrayerKey } from 'mihrab-methods/core';

export interface WebhookPayload {
  event: 'prayer';
  title: string;
  prayer: PrayerKey;
  label: string;
  time: string;
  date: string;
  place: string;
  authority: Authority | null;
  beforeMinutes: number;
  message: string;
}

/**
 * 'json': the whole payload as JSON (Home Assistant, Gotify, a script).
 * 'ntfy': the message as text and the title in a header — ntfy shows a topic's
 * body as it is, and a JSON payload came out on the phone as JSON.
 */
export type WebhookFormat = 'json' | 'ntfy';
export const WEBHOOK_FORMATS: readonly WebhookFormat[] = ['json', 'ntfy'];

export function webhookFormatFor(url: string, asked?: string): WebhookFormat {
  if (asked) {
    if (!(WEBHOOK_FORMATS as readonly string[]).includes(asked)) {
      throw new Error(`Invalid --webhook-format "${asked}". Expected ${WEBHOOK_FORMATS.join(' or ')}.`);
    }
    return asked as WebhookFormat;
  }
  return /(^|[.-])ntfy([.-]|$)/i.test(new URL(url).hostname) ? 'ntfy' : 'json';
}

/**
 * Text for an HTTP header, which takes only Latin-1: anything else is written
 * the way mail headers write it (RFC 2047), which ntfy reads. The "—" of the
 * title was refused by `fetch` itself, and not one alert was ever sent.
 */
export function headerText(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

/** What came of a delivery: null when it was taken, else why not. */
export type DeliveryFailure = string | null;

/** Why a request failed, in words: "ECONNREFUSED 127.0.0.1:80" sits under fetch's own "fetch failed". */
export function failureReason(err: unknown): string {
  const e = err as { message?: string; cause?: { message?: string; code?: string } };
  return e?.cause?.message || e?.cause?.code || e?.message || String(err);
}

export async function sendPrayerWebhook(
  url: string,
  payload: WebhookPayload,
  opts: { format?: WebhookFormat; fetchFn?: typeof fetch } = {},
): Promise<DeliveryFailure> {
  const format = opts.format ?? webhookFormatFor(url);
  const title = `${payload.title} — ${payload.label}`;
  try {
    const res = await (opts.fetchFn ?? fetch)(url, {
      method: 'POST',
      headers:
        format === 'ntfy'
          ? { 'Content-Type': 'text/plain; charset=utf-8', Title: headerText(title), Tags: 'mosque' }
          : { 'Content-Type': 'application/json', 'X-Title': headerText(title) },
      body: format === 'ntfy' ? payload.message : JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch (err) {
    return failureReason(err);
  }
}
