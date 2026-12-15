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
pushStr('--mqtt', raw.mqtt_url);
pushStr('--mqtt-user', raw.mqtt_user);
pushStr('--mqtt-pass', raw.mqtt_pass);
pushStr('--mqtt-prefix', raw.mqtt_prefix);
if (raw.auto_sync) args.push('--auto-sync');

const child = spawn(process.execPath, ['/app/bin/mihrab.js', ...args], {
  stdio: 'inherit',
  env: process.env,
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', code => process.exit(code ?? 0));
