import fs from 'node:fs';
import { spawn } from 'node:child_process';

const raw = fs.existsSync('/data/options.json')
  ? JSON.parse(fs.readFileSync('/data/options.json', 'utf8'))
  : {};

const args = ['serve', '--host', '0.0.0.0', '--port', '3847'];

const pushStr = (flag, val) => {
  if (val !== undefined && val !== null && String(val).trim() !== '') {
    args.push(flag, String(val).trim());
  }
};

pushStr('--city', raw.city);
pushStr('--authority', raw.authority);
pushStr('--lat', raw.lat);
pushStr('--lon', raw.lon);
pushStr('--method', raw.method);
pushStr('--asr', raw.asr);
if (raw.clock === '12h') args.push('--12h');
else args.push('--24h');
pushStr('--title', raw.title);
pushStr('--base-url', raw.base_url);
if (raw.cors) args.push('--cors');
pushStr('--webhook', raw.webhook_url);
if (raw.before_minutes) args.push('--before', String(raw.before_minutes));
pushStr('--prayers', raw.prayers);
let mqttUrl = raw.mqtt_url ? String(raw.mqtt_url).trim() : '';
let mqttUser = raw.mqtt_user ? String(raw.mqtt_user).trim() : '';
let mqttPass = raw.mqtt_pass ? String(raw.mqtt_pass).trim() : '';

// Auto-discover Mosquitto broker credentials from the HA Supervisor when mqtt_url is left blank.
if (!mqttUrl && process.env.SUPERVISOR_TOKEN) {
  try {
    const res = await fetch('http://supervisor/services/mqtt', {
      headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` },
    });
    if (res.ok) {
      const json = await res.json();
      const d = json?.data;
      if (d?.host) {
        const proto = d.ssl ? 'mqtts' : 'mqtt';
        mqttUrl = `${proto}://${d.host}:${d.port ?? (d.ssl ? 8883 : 1883)}`;
        if (!mqttUser && d.username) mqttUser = String(d.username);
        if (!mqttPass && d.password) mqttPass = String(d.password);
      }
    }
  } catch {
    // Supervisor MQTT service not installed; run HTTP-only cleanly.
  }
}

pushStr('--mqtt', mqttUrl);
pushStr('--mqtt-user', mqttUser);
pushStr('--mqtt-pass', mqttPass);
pushStr('--mqtt-prefix', raw.mqtt_prefix);
if (raw.subsonic) args.push('--subsonic');
pushStr('--subsonic-user', raw.subsonic_user);
pushStr('--subsonic-pass', raw.subsonic_pass);
if (raw.auto_sync) args.push('--auto-sync');

const child = spawn(process.execPath, ['/app/bin/mihrab.js', ...args], {
  stdio: 'inherit',
  env: process.env,
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', code => process.exit(code ?? 0));
