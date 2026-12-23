/**
 * The add-on's start: its options (and Home Assistant's own location and MQTT
 * broker, where the options leave them out) as `mihrab serve`'s settings.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const DATA = process.env.MIHRAB_DATA_DIR || '/data';
const optionsFile = `${DATA}/options.json`;
const raw = fs.existsSync(optionsFile) ? JSON.parse(fs.readFileSync(optionsFile, 'utf8')) : {};
const text = key => (raw[key] === undefined || raw[key] === null ? '' : String(raw[key]).trim());

async function supervisor(path) {
  if (!process.env.SUPERVISOR_TOKEN) return null;
  try {
    const res = await fetch(`http://supervisor/${path}`, {
      headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` },
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// As environment, and not as arguments: a password among the arguments is in every process list.
const env = { ...process.env, XDG_CACHE_HOME: `${DATA}/cache`, HOME: '/home/node' };
const set = (name, value) => {
  if (value !== '' && value !== undefined && value !== null) env[name] = String(value);
};

set('MIHRAB_AUTHORITY', text('authority'));
set('MIHRAB_METHOD', text('method'));
if (text('lat') && text('lon')) {
  set('MIHRAB_LAT', text('lat'));
  set('MIHRAB_LON', text('lon'));
} else if (text('city')) {
  set('MIHRAB_CITY', text('city'));
  set('MIHRAB_COUNTRY', text('country'));
} else {
  // Nothing said: the home's own location, as Home Assistant has it.
  const home = await supervisor('core/api/config');
  if (typeof home?.latitude === 'number' && typeof home?.longitude === 'number') {
    set('MIHRAB_LAT', home.latitude);
    set('MIHRAB_LON', home.longitude);
    console.log('Using the location set in Home Assistant.');
  }
}
set('MIHRAB_ASR', text('asr'));
set('MIHRAB_CLOCK', text('clock'));
set('MIHRAB_HIJRI', text('hijri'));
set('MIHRAB_TITLE', text('title'));
set('MIHRAB_BASE_URL', text('base_url'));
if (raw.cors) set('MIHRAB_CORS', '1');
set('MIHRAB_WEBHOOK_URL', text('webhook_url'));
if (text('webhook_format') !== 'auto') set('MIHRAB_WEBHOOK_FORMAT', text('webhook_format'));
if (raw.before_minutes) set('MIHRAB_BEFORE', raw.before_minutes);
set('MIHRAB_PRAYERS', text('prayers'));

let mqtt = { url: text('mqtt_url'), user: text('mqtt_user'), pass: text('mqtt_pass') };
if (!mqtt.url) {
  // Home Assistant's own broker (the Mosquitto add-on), with the login it hands to add-ons.
  const broker = (await supervisor('services/mqtt'))?.data;
  if (broker?.host) {
    mqtt = {
      url: `${broker.ssl ? 'mqtts' : 'mqtt'}://${broker.host}:${broker.port ?? (broker.ssl ? 8883 : 1883)}`,
      user: mqtt.user || broker.username,
      pass: mqtt.pass || broker.password,
    };
  }
}
set('MIHRAB_MQTT_URL', mqtt.url);
set('MIHRAB_MQTT_USER', mqtt.user);
set('MIHRAB_MQTT_PASS', mqtt.pass);
set('MIHRAB_MQTT_PREFIX', text('mqtt_prefix'));

if (raw.subsonic) set('MIHRAB_SUBSONIC', '1');
set('MIHRAB_SUBSONIC_USER', text('subsonic_user'));
set('MIHRAB_SUBSONIC_PASS', text('subsonic_pass'));
if (raw.auto_sync) set('MIHRAB_AUTO_SYNC', '1');

const asRoot = process.getuid?.() === 0;
if (asRoot) {
  fs.mkdirSync(`${DATA}/cache`, { recursive: true });
  // The `node` user of the image.
  for (const entry of ['', ...fs.readdirSync(`${DATA}/cache`, { recursive: true })]) {
    fs.chownSync(`${DATA}/cache/${entry}`, 1000, 1000);
  }
}

const child = spawn(
  process.execPath,
  [process.env.MIHRAB_BIN || '/app/bin/mihrab.js', 'serve', '--host', '0.0.0.0', '--port', '3847'],
  { stdio: 'inherit', env, ...(asRoot ? { uid: 1000, gid: 1000 } : {}) },
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 0));
