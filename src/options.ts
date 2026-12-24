/**
 * Every option the command line takes, in one place: `cli.ts` reads them and
 * `completions` offers them.
 */
export const OPTIONS = {
  city: { type: 'string' },
  country: { type: 'string' },
  'place-id': { type: 'string' },
  lat: { type: 'string' },
  lon: { type: 'string' },
  tz: { type: 'string' },
  authority: { type: 'string' },
  method: { type: 'string' },
  asr: { type: 'string' },
  hijri: { type: 'string' },
  '12h': { type: 'boolean', default: false },
  '24h': { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  plain: { type: 'boolean', default: false },
  csv: { type: 'boolean', default: false },
  ics: { type: 'boolean', default: false },
  alarm: { type: 'string' },
  duration: { type: 'string' },
  busy: { type: 'boolean', default: false },
  before: { type: 'string' },
  prayers: { type: 'string' },
  night: { type: 'boolean', default: false },
  extra: { type: 'boolean', default: false },
  waybar: { type: 'boolean', default: false },
  tmux: { type: 'boolean', default: false },
  polybar: { type: 'boolean', default: false },
  format: { type: 'string' },
  'on-prayer': { type: 'string' },
  notify: { type: 'boolean', default: false },
  host: { type: 'string' },
  port: { type: 'string' },
  title: { type: 'string' },
  'base-url': { type: 'string' },
  cors: { type: 'boolean', default: false },
  webhook: { type: 'string' },
  'webhook-format': { type: 'string' },
  mqtt: { type: 'string' },
  'mqtt-user': { type: 'string' },
  'mqtt-pass': { type: 'string' },
  'mqtt-prefix': { type: 'string' },
  'talk-url': { type: 'string' },
  'talk-secret': { type: 'string' },
  'caldav-url': { type: 'string' },
  'caldav-user': { type: 'string' },
  'caldav-pass': { type: 'string' },
  days: { type: 'string' },
  subsonic: { type: 'boolean', default: false },
  'subsonic-user': { type: 'string' },
  'subsonic-pass': { type: 'string' },
  'quran-dir': { type: 'string' },
  surahs: { type: 'string' },
  'auto-sync': { type: 'boolean', default: false },
  all: { type: 'boolean', default: false },
  check: { type: 'boolean', default: false },
  limit: { type: 'string' },
  'no-color': { type: 'boolean', default: false },
  config: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
} as const;

/**
 * `--lon -74.006` as `--lon=-74.006`. Node's parser takes a value that begins
 * with "-" for another option and refuses it, and that is every longitude in
 * the Americas and every latitude south of the equator.
 */
export function joinNegativeValues(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = argv[i + 1];
    if ((arg === '--lat' || arg === '--lon') && next !== undefined && /^-[\d.]/.test(next)) {
      out.push(`${arg}=${next}`);
      i++;
    } else {
      out.push(arg);
    }
  }
  return out;
}
