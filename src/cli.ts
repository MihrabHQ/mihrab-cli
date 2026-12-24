import fs from 'node:fs';
import { parseArgs } from 'node:util';
import type { Authority } from 'mihrab-methods/core';
import {
  coordinate,
  getCacheDir,
  getConfigPath,
  mergeConfig,
  parseAsr,
  parseEnvConfig,
  readConfig,
  type ClockFormat,
  type FallbackMethodId,
  type MihrabConfig,
} from './config.js';
import { createStyle, shouldUseColor } from './format/ansi.js';
import { OPTIONS, joinNegativeValues } from './options.js';
import { VERSION } from './version.js';

// A command's module is imported where the command is run, and never here: a status bar runs `mihrab next` every few
// seconds, and was made to read the server, the MQTT client and the recitations each time (test/startup.test.ts).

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
  mihrab quran <reciters | catalog | status | download <id> [--surahs 1-10] | remove <id | --all>>
  mihrab init [--city <name> | --lat <deg> --lon <deg>]
  mihrab config [--json]
  mihrab places [query] [--authority <id>]
  mihrab authorities [--json]
  mihrab sync [--authority <id> | --all]          (newer corrections and Hijri months)
  mihrab update [--check]                         (the newest version of mihrab itself)
  mihrab completions <bash | zsh | fish>

Location & calculation options:
  --city <name>        A listed place by name ("London, GB" where there are several)
  --country <code>     Which country's city of that name (GB, US, …)
  --place-id <id>      Exact place id (e.g. sweden:stockholm)
  --lat <deg>          Latitude in decimal degrees
  --lon <deg>          Longitude in decimal degrees
  --authority <id>     Certified authority (sweden, diyanet, saudi, norway, …)
  --method <id>        Explicit adhan fallback (mwl, isna, egyptian, karachi, …)
  --tz <zone>          Time zone for --method (default: the zone at the place)
  --asr <choice>       Asr juristic choice: printed, shafii, hanafi
  --hijri <calendar>   Hijri calendar: auto (the prayer source's own), ummalqura, mabims, …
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
  --before <minutes>   Alert N minutes before each prayer (watch, serve)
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
  --webhook <url>      POST an alert at prayer time on serve (or MIHRAB_WEBHOOK_URL)
  --webhook-format <f> json or ntfy (default: ntfy for an ntfy address, else json)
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
  --auto-sync          Weekly look for newer corrections, and versions, on serve (or MIHRAB_AUTO_SYNC=1)
  --config <path>      Custom config file path
  -h, --help           Show this help
  -v, --version        Show version`;
}

/** A whole number of minutes or days given to an option, or undefined when it was not given. */
function wholeNumber(raw: string | undefined, name: string, min: number, max: number): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Invalid ${name} "${raw}". Expected a whole number from ${min} to ${max}.`);
  }
  return n;
}

const flag = (value: string | undefined): boolean => value === '1' || value === 'true';

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs({
    args: joinNegativeValues(argv),
    allowPositionals: true,
    strict: true,
    options: OPTIONS,
  });

  const v = parsed.values;
  if (v.help) {
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }
  if (v.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const style = createStyle(shouldUseColor(Boolean(v['no-color'])));
  const configPath = getConfigPath(v.config);

  const flagCfg: Partial<MihrabConfig> = {};
  if (v.city !== undefined) flagCfg.city = v.city;
  if (v['place-id'] !== undefined) flagCfg.placeId = v['place-id'];
  if (v.country !== undefined) flagCfg.country = v.country;
  if (v.lat !== undefined) flagCfg.lat = coordinate(v.lat, 90, '--lat');
  if (v.lon !== undefined) flagCfg.lon = coordinate(v.lon, 180, '--lon');
  if (v.tz !== undefined) flagCfg.tz = v.tz;
  if (v.authority !== undefined) flagCfg.authority = v.authority.toLowerCase() as Authority;
  if (v.method !== undefined) flagCfg.method = v.method.toLowerCase() as FallbackMethodId;
  if (v.asr !== undefined) flagCfg.asr = parseAsr(v.asr);
  if (v.hijri !== undefined) flagCfg.hijri = v.hijri.toLowerCase();
  if (v['12h']) flagCfg.clock = '12h' as ClockFormat;
  else if (v['24h']) flagCfg.clock = '24h' as ClockFormat;

  const [cmd, arg1, arg2] = parsed.positionals;
  const day = 24 * 60;
  const alarmMinutes = wholeNumber(v.alarm ?? process.env.MIHRAB_ALARM, '--alarm', 0, day);
  const durationMinutes = wholeNumber(v.duration ?? process.env.MIHRAB_DURATION, '--duration', 1, day);
  const beforeMinutes = wholeNumber(v.before ?? process.env.MIHRAB_BEFORE, '--before', 0, 6 * 60);
  const days = wholeNumber(v.days, '--days', 1, 365);

  if (cmd === 'completions') {
    const { runCompletions } = await import('./commands/completions.js');
    process.stdout.write(`${runCompletions(arg1)}\n`);
    return 0;
  }
  if (cmd === 'quran') {
    const { runQuranDownload, runQuranReciters, runQuranRemove, runQuranStatus } = await import('./commands/quran.js');
    const sub = (arg1 ?? 'status').toLowerCase();
    if (sub === 'reciters') {
      process.stdout.write(`${runQuranReciters({ quranDir: v['quran-dir'], json: Boolean(v.json), style })}\n`);
      return 0;
    }
    if (sub === 'catalog') {
      const { quranCatalog } = await import('./quran/catalog.js');
      process.stdout.write(`${JSON.stringify(quranCatalog())}\n`);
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
    throw new Error(`Unknown quran subcommand "${sub}". Expected: reciters, catalog, status, download, remove.`);
  }
  if (cmd === 'update') {
    const { runUpdate } = await import('./commands/update.js');
    const live = !v.json && process.stderr.isTTY;
    const out = await runUpdate({
      check: v.check,
      json: Boolean(v.json),
      style,
      onProgress: live ? percent => process.stderr.write(`\rDownloading … ${percent} %`) : undefined,
    }).finally(() => live && process.stderr.write('\r\x1b[K'));
    process.stdout.write(`${out}\n`);
    return 0;
  }
  if (cmd === 'authorities') {
    const { runAuthorities } = await import('./commands/places.js');
    const out = await runAuthorities({ json: Boolean(v.json), style });
    process.stdout.write(`${out}\n`);
    return 0;
  }
  if (cmd === 'places') {
    const { runPlaces } = await import('./commands/places.js');
    const limit = wholeNumber(v.limit, '--limit', 1, 100_000);
    const out = await runPlaces({
      query: arg1,
      authority: v.authority?.toLowerCase(),
      limit,
      country: v.country,
      json: Boolean(v.json),
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }
  if (cmd === 'init') {
    const { runInit } = await import('./commands/init.js');
    const out = await runInit({ configPath, flags: flagCfg, style });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  const [today, extraArg] = [cmd ?? 'today', cmd === 'month' || cmd === 'ramadan' ? arg2 : arg1];
  if (extraArg !== undefined) throw new Error(`Unexpected argument "${extraArg}" after "${today}".`);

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
    const { runNext } = await import('./commands/next.js');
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
    const { runRange } = await import('./commands/range.js');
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
    const { runRamadan } = await import('./commands/ramadan.js');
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
    const { runQibla } = await import('./commands/qibla.js');
    const out = await runQibla(cfg, {
      json: Boolean(v.json),
      plain: Boolean(v.plain),
      style,
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === 'watch') {
    const { runWatch } = await import('./commands/watch.js');
    const { parsePrayersArg } = await import('./commands/range.js');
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
    const prayersRaw = v.prayers ?? process.env.MIHRAB_PRAYERS;
    const { runServe } = await import('./commands/serve.js');
    const { parsePrayersArg } = await import('./commands/range.js');
    await runServe(cfg, {
      host,
      port,
      title: v.title ?? process.env.MIHRAB_TITLE,
      baseUrl: v['base-url'] ?? process.env.MIHRAB_BASE_URL,
      cors: Boolean(v.cors) || flag(process.env.MIHRAB_CORS),
      webhookUrl: v.webhook ?? process.env.MIHRAB_WEBHOOK_URL,
      webhookFormat: v['webhook-format'] ?? process.env.MIHRAB_WEBHOOK_FORMAT,
      alarmMinutes,
      durationMinutes,
      busy: Boolean(v.busy) || flag(process.env.MIHRAB_BUSY),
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
        enabled: Boolean(v.subsonic) || flag(process.env.MIHRAB_SUBSONIC),
        username: v['subsonic-user'] ?? process.env.MIHRAB_SUBSONIC_USER,
        password: v['subsonic-pass'] ?? process.env.MIHRAB_SUBSONIC_PASS,
        quranDir: v['quran-dir'] ?? process.env.MIHRAB_QURAN_DIR,
      },
      beforeMinutes,
      prayers: prayersRaw ? parsePrayersArg(prayersRaw) : undefined,
      autoSync: Boolean(v['auto-sync']) || flag(process.env.MIHRAB_AUTO_SYNC),
      version: VERSION,
    });
    return 0;
  }

  if (cmd === 'caldav-sync') {
    const { runCaldavSync } = await import('./commands/nextcloud.js');
    const { parsePrayersArg } = await import('./commands/range.js');
    const { output, result } = await runCaldavSync(cfg, {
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
    return result.failed > 0 ? 1 : 0;
  }

  if (cmd === 'sync') {
    const { runSync } = await import('./commands/sync.js');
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
  const { runToday } = await import('./commands/today.js');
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
