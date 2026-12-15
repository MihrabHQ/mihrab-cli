import fs from 'node:fs';
import { parseArgs } from 'node:util';
import type { AsrChoice, Authority } from 'mihrab-methods/core';
import { runCompletions } from './commands/completions.js';
import { runInit } from './commands/init.js';
import { runNext } from './commands/next.js';
import { runCaldavSync } from './commands/nextcloud.js';
import { runAuthorities, runPlaces } from './commands/places.js';
import { runQibla } from './commands/qibla.js';
import {
  runQuranDownload,
  runQuranReciters,
  runQuranRemove,
  runQuranStatus,
} from './commands/quran.js';
import { runRamadan } from './commands/ramadan.js';
import { parsePrayersArg, runRange } from './commands/range.js';
import { runServe } from './commands/serve.js';
import { runSync } from './commands/sync.js';
import { runToday } from './commands/today.js';
import { runWatch } from './commands/watch.js';
import {
  getCacheDir,
  getConfigPath,
  mergeConfig,
  parseEnvConfig,
  readConfig,
  type ClockFormat,
  type FallbackMethodId,
  type MihrabConfig,
} from './config.js';
import { createStyle, shouldUseColor } from './format/ansi.js';

function readPackageVersion(): string {
  try {
    const pkgUrl = new URL('../../package.json', import.meta.url);
    const pkg = JSON.parse(fs.readFileSync(pkgUrl, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function helpText(): string {
  return `mihrab — offline-first Islamic prayer times CLI (powered by mihrab-methods)

Usage:
  mihrab [today | tomorrow | YYYY-MM-DD] [options]
  mihrab next [--format <tpl> | --waybar | --tmux | --polybar | --json | --plain]
  mihrab week [--json | --csv | --ics]
  mihrab month [YYYY-MM] [--json | --csv | --ics [--alarm <min>] [--duration <min>] [--busy]]
  mihrab ramadan [year] [--json | --csv | --ics [--alarm <min>] [--duration <min>] [--busy]]
  mihrab qibla [--json | --plain]
  mihrab watch [--notify] [--on-prayer "<cmd>"] [--before <min>] [--prayers <list>]
  mihrab serve [--host <addr>] [--port <port>] [--title <name>] [--base-url <url>] [--cors] [--webhook <url>] [--mqtt <url>] [--talk-url <url> --talk-secret <secret>] [--auto-sync]
  mihrab caldav-sync --caldav-url <url> --caldav-user <user> --caldav-pass <pass> [--days <n>] [--alarm <min>] [--duration <min>] [--busy]
  mihrab quran <reciters | status | download <id> [--surahs 1-10] | remove <id | --all>>
  mihrab init [--city <name> | --lat <deg> --lon <deg>]
  mihrab config [--json]
  mihrab places [query] [--authority <id>]
  mihrab authorities [--json]
  mihrab sync [--authority <id> | --all]
  mihrab completions <bash | zsh | fish>

Location & calculation options:
  --city <name>        Match a bundled place by name
  --place-id <id>      Exact place id (e.g. sweden:stockholm)
  --lat <deg>          Latitude in decimal degrees
  --lon <deg>          Longitude in decimal degrees
  --authority <id>     Certified authority (sweden, diyanet, saudi, norway, …)
  --method <id>        Explicit adhan fallback (mwl, isna, egyptian, karachi, …)
  --asr <choice>       Asr juristic choice: printed, shafii, hanafi
  --12h / --24h        Clock format (default: 24h)
  --night              Include Islamic midnight and last third of the night
  --extra              Include authority extra columns (e.g. Tehran sunset/midnight)

Output & scripting options:
  --json               JSON output
  --plain              Tab-separated plain output
  --csv                CSV output (week / month)
  --ics                iCalendar (.ics) output (week / month)
  --alarm <minutes>    Reminder minutes before prayer in .ics
  --duration <minutes> Event duration in .ics (default: 15)
  --busy               Mark .ics events as opaque/busy (blocks work calendars)
  --before <minutes>   Trigger watch hook/notification N minutes before prayer
  --prayers <list>     Comma-separated prayers for .ics / watch (default: fajr,dhuhr,asr,maghrib,isha)
  --waybar             Waybar JSON payload (next)
  --tmux / --polybar   Compact single-line status format (next)
  --format <tpl>       Custom template for next ({next}, {current}, {time}, {in}, {in_hms}, {prev}, {hijri})
  --no-color           Disable ANSI colors (also honours NO_COLOR)
  --host <addr>        Bind address for serve (default: 127.0.0.1 or MIHRAB_HOST)
  --port <port>        Listen port for serve (default: 3847 or MIHRAB_PORT)
  --title <name>       Personal title for serve dashboard/RSS (or MIHRAB_TITLE)
  --base-url <url>     Public URL behind a reverse proxy (or MIHRAB_BASE_URL)
  --cors               Enable Access-Control-Allow-Origin: * on serve
  --webhook <url>      POST JSON alert at prayer time on serve (or MIHRAB_WEBHOOK_URL)
  --mqtt <url>         Publish Home Assistant MQTT auto-discovery sensors (or MIHRAB_MQTT_URL)
  --mqtt-user <user>   MQTT username (or MIHRAB_MQTT_USER)
  --mqtt-pass <pass>   MQTT password (or MIHRAB_MQTT_PASS)
  --mqtt-prefix <str>  HA discovery prefix (default: homeassistant or MIHRAB_MQTT_PREFIX)
  --talk-url <url>     Nextcloud Talk Bot message endpoint (or MIHRAB_NEXTCLOUD_TALK_URL)
  --talk-secret <str>  Nextcloud Talk Bot HMAC secret (or MIHRAB_NEXTCLOUD_TALK_SECRET)
  --caldav-url <url>   Nextcloud/CalDAV calendar URL (or MIHRAB_CALDAV_URL)
  --caldav-user <user> CalDAV username (or MIHRAB_CALDAV_USER)
  --caldav-pass <pass> CalDAV App Password (or MIHRAB_CALDAV_PASS)
  --days <n>           Number of days for caldav-sync (default: 30)
  --subsonic           Enable OpenSubsonic / Subsonic API for Quran tilawah (or MIHRAB_SUBSONIC=1)
  --subsonic-user <u>  Subsonic username (or MIHRAB_SUBSONIC_USER)
  --subsonic-pass <p>  Subsonic password (or MIHRAB_SUBSONIC_PASS)
  --quran-dir <path>   Local cache directory for Quran MP3s (or MIHRAB_QURAN_DIR)
  --surahs <list>      Surah numbers/ranges for quran download (e.g. 1,18,36 or 1-10)
  --auto-sync          Opt-in weekly correction sync on serve (or MIHRAB_AUTO_SYNC=1)
  --config <path>      Custom config file path
  -h, --help           Show this help
  -v, --version        Show version`;
}

function parseAsr(raw?: string): AsrChoice | undefined {
  if (!raw) return undefined;
  const v = raw.toLowerCase();
  if (v === 'shafi' || v === 'shafii') return 'shafii';
  if (v === 'hanafi') return 'hanafi';
  if (v === 'printed') return 'printed';
  throw new Error(`Invalid --asr value "${raw}". Expected printed, shafii, or hanafi.`);
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      city: { type: 'string' },
      'place-id': { type: 'string' },
      lat: { type: 'string' },
      lon: { type: 'string' },
      tz: { type: 'string' },
      authority: { type: 'string' },
      method: { type: 'string' },
      asr: { type: 'string' },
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
      limit: { type: 'string' },
      'no-color': { type: 'boolean', default: false },
      config: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });

  const v = parsed.values;
  if (v.help) {
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }
  if (v.version) {
    process.stdout.write(`${readPackageVersion()}\n`);
    return 0;
  }

  const style = createStyle(shouldUseColor(Boolean(v['no-color'])));
  const configPath = getConfigPath(v.config);

  const flagCfg: Partial<MihrabConfig> = {};
  if (v.city !== undefined) flagCfg.city = v.city;
  if (v['place-id'] !== undefined) flagCfg.placeId = v['place-id'];
  if (v.lat !== undefined) {
    const n = Number(v.lat);
    if (!Number.isFinite(n) || n < -90 || n > 90) throw new Error(`Invalid --lat "${v.lat}".`);
    flagCfg.lat = n;
  }
  if (v.lon !== undefined) {
    const n = Number(v.lon);
    if (!Number.isFinite(n) || n < -180 || n > 180) throw new Error(`Invalid --lon "${v.lon}".`);
    flagCfg.lon = n;
  }
  if (v.tz !== undefined) flagCfg.tz = v.tz;
  if (v.authority !== undefined) flagCfg.authority = v.authority.toLowerCase() as Authority;
  if (v.method !== undefined) flagCfg.method = v.method.toLowerCase() as FallbackMethodId;
  const asr = parseAsr(v.asr);
  if (asr) flagCfg.asr = asr;
  if (v['12h']) flagCfg.clock = '12h' as ClockFormat;
  else if (v['24h']) flagCfg.clock = '24h' as ClockFormat;

  const [cmd, arg1, arg2] = parsed.positionals;

  if (cmd === 'completions') {
    process.stdout.write(`${runCompletions(arg1)}\n`);
    return 0;
  }
  if (cmd === 'quran') {
    const sub = (arg1 ?? 'status').toLowerCase();
    if (sub === 'reciters') {
      process.stdout.write(`${runQuranReciters({ quranDir: v['quran-dir'], json: Boolean(v.json), style })}\n`);
      return 0;
    }
    if (sub === 'status') {
      process.stdout.write(`${runQuranStatus({ quranDir: v['quran-dir'], json: Boolean(v.json), style })}\n`);
      return 0;
    }
    if (sub === 'download') {
      const out = await runQuranDownload({
        reciterId: arg2,
        surahsArg: v.surahs,
        quranDir: v['quran-dir'],
        json: Boolean(v.json),
        style,
        onProgress: !v.json && process.stderr.isTTY ? msg => process.stderr.write(`\r${msg.padEnd(40)}`) : undefined,
      });
      if (!v.json && process.stderr.isTTY) process.stderr.write('\n');
      process.stdout.write(`${out}\n`);
      return 0;
    }
    if (sub === 'remove' || sub === 'rm') {
      const out = runQuranRemove({
        reciterId: arg2,
        all: Boolean(v.all),
        quranDir: v['quran-dir'],
        json: Boolean(v.json),
        style,
      });
      process.stdout.write(`${out}\n`);
      return 0;
    }
    throw new Error(`Unknown quran subcommand "${sub}". Expected: reciters, status, download, remove.`);
  }
  if (cmd === 'authorities') {
    const out = await runAuthorities({ json: Boolean(v.json), style });
    process.stdout.write(`${out}\n`);
    return 0;
  }
  if (cmd === 'places') {
    const limit = v.limit ? Number(v.limit) : undefined;
    const out = await runPlaces({
      query: arg1,
      authority: v.authority?.toLowerCase(),
      limit: limit && Number.isFinite(limit) ? limit : undefined,
      json: Boolean(v.json),
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }
  if (cmd === 'init') {
    const out = await runInit({ configPath, flags: flagCfg, style });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  const fileCfg = readConfig(configPath);
  const envCfg = parseEnvConfig();
  const cfg = mergeConfig(fileCfg, envCfg, flagCfg);

  if (cmd === 'config') {
    const info = {
      configPath,
      configExists: fs.existsSync(configPath),
      cacheDir: getCacheDir(),
      effective: cfg,
    };
    if (v.json) {
      process.stdout.write(`${JSON.stringify(info, null, 2)}\n`);
    } else {
      const lines = [
        `${style.bold('Config file:')} ${configPath} ${info.configExists ? style.green('(present)') : style.dim('(not created yet)')}`,
        `${style.bold('Cache dir:')}   ${info.cacheDir}`,
        `${style.bold('Effective:')}`,
        ...Object.entries(cfg).map(([k, val]) => `  ${k.padEnd(12)} ${String(val)}`),
      ];
      if (Object.keys(cfg).length === 0) {
        lines.push(`  ${style.dim('(empty — run "mihrab init" to configure)')}`);
      }
      process.stdout.write(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  if (cmd === 'next') {
    const out = await runNext(cfg, {
      format: v.format,
      waybar: Boolean(v.waybar),
      tmux: Boolean(v.tmux),
      polybar: Boolean(v.polybar),
      json: Boolean(v.json),
      plain: Boolean(v.plain),
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === 'week' || cmd === 'month') {
    const alarmMinutes = v.alarm !== undefined ? Number(v.alarm) : undefined;
    if (alarmMinutes !== undefined && (!Number.isFinite(alarmMinutes) || alarmMinutes < 0)) {
      throw new Error(`Invalid --alarm "${v.alarm}".`);
    }
    const durationMinutes = v.duration !== undefined ? Number(v.duration) : undefined;
    if (durationMinutes !== undefined && (!Number.isFinite(durationMinutes) || durationMinutes <= 0)) {
      throw new Error(`Invalid --duration "${v.duration}".`);
    }
    const out = await runRange(cfg, {
      kind: cmd,
      monthArg: cmd === 'month' ? arg1 : undefined,
      json: Boolean(v.json),
      csv: Boolean(v.csv),
      ics: Boolean(v.ics),
      alarmMinutes,
      durationMinutes,
      busy: Boolean(v.busy),
      prayersArg: v.prayers,
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === 'ramadan') {
    const alarmMinutes = v.alarm !== undefined ? Number(v.alarm) : undefined;
    if (alarmMinutes !== undefined && (!Number.isFinite(alarmMinutes) || alarmMinutes < 0)) {
      throw new Error(`Invalid --alarm "${v.alarm}".`);
    }
    const durationMinutes = v.duration !== undefined ? Number(v.duration) : undefined;
    if (durationMinutes !== undefined && (!Number.isFinite(durationMinutes) || durationMinutes <= 0)) {
      throw new Error(`Invalid --duration "${v.duration}".`);
    }
    const out = await runRamadan(cfg, {
      yearArg: arg1,
      json: Boolean(v.json),
      csv: Boolean(v.csv),
      ics: Boolean(v.ics),
      alarmMinutes,
      durationMinutes,
      busy: Boolean(v.busy),
      prayersArg: v.prayers,
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === 'qibla') {
    const out = await runQibla(cfg, {
      json: Boolean(v.json),
      plain: Boolean(v.plain),
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === 'watch') {
    const beforeMinutes = v.before !== undefined ? Number(v.before) : undefined;
    if (beforeMinutes !== undefined && (!Number.isFinite(beforeMinutes) || beforeMinutes < 0)) {
      throw new Error(`Invalid --before "${v.before}".`);
    }
    await runWatch(cfg, {
      onPrayer: v['on-prayer'],
      notify: Boolean(v.notify),
      beforeMinutes,
      prayers: v.prayers ? parsePrayersArg(v.prayers) : undefined,
      night: Boolean(v.night),
      extra: Boolean(v.extra),
      style,
    });
    return 0;
  }

  if (cmd === 'serve') {
    const host = v.host ?? process.env.MIHRAB_HOST ?? '127.0.0.1';
    const portRaw = v.port ?? process.env.MIHRAB_PORT ?? '3847';
    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid --port "${portRaw}". Expected 1..65535.`);
    }
    const beforeRaw = v.before ?? process.env.MIHRAB_BEFORE;
    const beforeMinutes = beforeRaw !== undefined ? Number(beforeRaw) : undefined;
    if (beforeMinutes !== undefined && (!Number.isFinite(beforeMinutes) || beforeMinutes < 0)) {
      throw new Error(`Invalid --before "${beforeRaw}".`);
    }
    const prayersRaw = v.prayers ?? process.env.MIHRAB_PRAYERS;
    await runServe(cfg, {
      host,
      port,
      title: v.title ?? process.env.MIHRAB_TITLE,
      baseUrl: v['base-url'] ?? process.env.MIHRAB_BASE_URL,
      cors: Boolean(v.cors) || process.env.MIHRAB_CORS === '1' || process.env.MIHRAB_CORS === 'true',
      webhookUrl: v.webhook ?? process.env.MIHRAB_WEBHOOK_URL,
      mqttUrl: v.mqtt ?? process.env.MIHRAB_MQTT_URL,
      mqttUser: v['mqtt-user'] ?? process.env.MIHRAB_MQTT_USER,
      mqttPass: v['mqtt-pass'] ?? process.env.MIHRAB_MQTT_PASS,
      mqttPrefix: v['mqtt-prefix'] ?? process.env.MIHRAB_MQTT_PREFIX,
      talkUrl: v['talk-url'] ?? process.env.MIHRAB_NEXTCLOUD_TALK_URL,
      talkSecret: v['talk-secret'] ?? process.env.MIHRAB_NEXTCLOUD_TALK_SECRET,
      caldavUrl: v['caldav-url'] ?? process.env.MIHRAB_CALDAV_URL,
      caldavUser: v['caldav-user'] ?? process.env.MIHRAB_CALDAV_USER,
      caldavPass: v['caldav-pass'] ?? process.env.MIHRAB_CALDAV_PASS,
      subsonic: {
        enabled: Boolean(v.subsonic) || process.env.MIHRAB_SUBSONIC === '1' || process.env.MIHRAB_SUBSONIC === 'true',
        username: v['subsonic-user'] ?? process.env.MIHRAB_SUBSONIC_USER,
        password: v['subsonic-pass'] ?? process.env.MIHRAB_SUBSONIC_PASS,
        quranDir: v['quran-dir'] ?? process.env.MIHRAB_QURAN_DIR,
      },
      beforeMinutes,
      prayers: prayersRaw ? parsePrayersArg(prayersRaw) : undefined,
      autoSync: Boolean(v['auto-sync']) || process.env.MIHRAB_AUTO_SYNC === '1' || process.env.MIHRAB_AUTO_SYNC === 'true',
      version: readPackageVersion(),
    });
    return 0;
  }

  if (cmd === 'caldav-sync') {
    const days = v.days !== undefined ? Number(v.days) : undefined;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 365)) {
      throw new Error(`Invalid --days "${v.days}". Expected 1..365.`);
    }
    const alarmMinutes = v.alarm !== undefined ? Number(v.alarm) : undefined;
    const durationMinutes = v.duration !== undefined ? Number(v.duration) : undefined;
    const { output } = await runCaldavSync(cfg, {
      url: v['caldav-url'] ?? process.env.MIHRAB_CALDAV_URL ?? '',
      username: v['caldav-user'] ?? process.env.MIHRAB_CALDAV_USER ?? '',
      password: v['caldav-pass'] ?? process.env.MIHRAB_CALDAV_PASS ?? '',
      days,
      alarmMinutes,
      durationMinutes,
      busy: Boolean(v.busy),
      prayers: v.prayers ? parsePrayersArg(v.prayers) : undefined,
      json: Boolean(v.json),
      style,
    });
    process.stdout.write(`${output}\n`);
    return 0;
  }

  if (cmd === 'sync') {
    const out = await runSync(cfg, {
      all: Boolean(v.all),
      authority: v.authority?.toLowerCase(),
      json: Boolean(v.json),
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  // Default: today / tomorrow / yesterday / YYYY-MM-DD
  const out = await runToday(cfg, {
    dateArg: cmd,
    json: Boolean(v.json),
    plain: Boolean(v.plain),
    night: Boolean(v.night),
    extra: Boolean(v.extra),
    style,
  });
  process.stdout.write(`${out}\n`);
  return 0;
}
