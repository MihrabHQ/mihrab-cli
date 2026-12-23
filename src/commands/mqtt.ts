import type { MihrabConfig } from '../config.js';
import { buildHaState, type HaState } from '../engine/haState.js';
import type { ResolvedLocation } from '../engine/resolver.js';

export interface MqttOptions {
  url: string;
  username?: string;
  password?: string;
  discoveryPrefix?: string;
  baseTopic?: string;
  version: string;
}

export interface MqttMessage {
  topic: string;
  payload: string;
  retain: boolean;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'default';
}

/**
 * The entity id asked for ("sensor.mihrab_fajr", which the blueprint and the
 * guide name). Home Assistant takes `default_entity_id` since 2025.10 and no
 * longer reads `object_id` since 2026.4; an older one reads only the latter.
 */
function entityId(domain: 'sensor' | 'binary_sensor', objectId: string) {
  return { default_entity_id: `${domain}.${objectId}`, object_id: objectId };
}

export function buildMqttDiscoveryMessages(
  state: HaState,
  opts: { discoveryPrefix?: string; baseTopic?: string; version: string },
): MqttMessage[] {
  const discoveryPrefix = (opts.discoveryPrefix || 'homeassistant').replace(/\/+$/, '');
  const baseTopic = (opts.baseTopic || 'mihrab').replace(/\/+$/, '');
  const stateTopic = `${baseTopic}/state`;
  const availTopic = `${baseTopic}/status`;
  // Not of the place: the sensors are the same ones when another city is set, and an automation keeps its own.
  const deviceId = slug(baseTopic);

  const device = {
    identifiers: [deviceId],
    name: 'Mihrab',
    manufacturer: 'Mihrab',
    model: 'mihrab-cli',
    sw_version: opts.version,
  };

  const sensors: Array<{
    key: string;
    name: string;
    valueTemplate: string;
    deviceClass?: string;
    unit?: string;
    icon?: string;
  }> = [
    { key: 'fajr', name: 'Fajr', valueTemplate: '{{ value_json.fajr }}', deviceClass: 'timestamp', icon: 'mdi:weather-sunset-up' },
    { key: 'sunrise', name: 'Sunrise', valueTemplate: '{{ value_json.sunrise }}', deviceClass: 'timestamp', icon: 'mdi:weather-sunny' },
    { key: 'dhuhr', name: 'Dhuhr', valueTemplate: '{{ value_json.dhuhr }}', deviceClass: 'timestamp', icon: 'mdi:white-balance-sunny' },
    { key: 'asr', name: 'Asr', valueTemplate: '{{ value_json.asr }}', deviceClass: 'timestamp', icon: 'mdi:weather-partly-cloudy' },
    { key: 'maghrib', name: 'Maghrib', valueTemplate: '{{ value_json.maghrib }}', deviceClass: 'timestamp', icon: 'mdi:weather-sunset-down' },
    { key: 'isha', name: 'Isha', valueTemplate: '{{ value_json.isha }}', deviceClass: 'timestamp', icon: 'mdi:weather-night' },
    { key: 'midnight', name: 'Islamic Midnight', valueTemplate: '{{ value_json.midnight }}', deviceClass: 'timestamp', icon: 'mdi:moon-waning-crescent' },
    { key: 'last_third', name: 'Last Third of Night', valueTemplate: '{{ value_json.last_third }}', deviceClass: 'timestamp', icon: 'mdi:weather-night-partly-cloudy' },
    { key: 'next_prayer', name: 'Next Prayer', valueTemplate: '{{ value_json.next_prayer_label }}', icon: 'mdi:mosque' },
    { key: 'next_prayer_time', name: 'Next Prayer Time', valueTemplate: '{{ value_json.next_prayer_time }}', deviceClass: 'timestamp', icon: 'mdi:clock-outline' },
    { key: 'current_prayer', name: 'Current Prayer', valueTemplate: '{{ value_json.current_prayer_label or "None" }}', icon: 'mdi:hands-pray' },
    { key: 'hijri', name: 'Hijri Date', valueTemplate: '{{ value_json.hijri }}', icon: 'mdi:calendar-month' },
    { key: 'place', name: 'Place', valueTemplate: '{{ value_json.place }}', icon: 'mdi:map-marker' },
    { key: 'qibla', name: 'Qibla Bearing', valueTemplate: '{{ value_json.qibla_bearing }}', unit: '°', icon: 'mdi:compass' },
  ];

  const binarySensors: Array<{
    key: string;
    name: string;
    valueTemplate: string;
    icon?: string;
  }> = [
    { key: 'is_ramadan', name: 'Ramadan', valueTemplate: '{{ "ON" if value_json.is_ramadan else "OFF" }}', icon: 'mdi:moon-waxing-crescent' },
    { key: 'is_friday', name: 'Friday', valueTemplate: '{{ "ON" if value_json.is_friday else "OFF" }}', icon: 'mdi:mosque' },
    { key: 'in_last_third', name: 'Last Third of Night Active', valueTemplate: '{{ "ON" if value_json.in_last_third else "OFF" }}', icon: 'mdi:star-crescent' },
    { key: 'certified', name: 'Timetable Certified', valueTemplate: '{{ "ON" if value_json.certified else "OFF" }}', icon: 'mdi:check-decagram' },
  ];

  const messages: MqttMessage[] = [];

  for (const s of sensors) {
    const objectId = `mihrab_${s.key}`;
    messages.push({
      topic: `${discoveryPrefix}/sensor/${objectId}/config`,
      retain: true,
      payload: JSON.stringify({
        name: s.name,
        unique_id: `${deviceId}_${s.key}`,
        ...entityId('sensor', objectId),
        state_topic: stateTopic,
        availability_topic: availTopic,
        value_template: s.valueTemplate,
        ...(s.deviceClass ? { device_class: s.deviceClass } : {}),
        ...(s.unit ? { unit_of_measurement: s.unit } : {}),
        ...(s.icon ? { icon: s.icon } : {}),
        device,
      }),
    });
  }

  for (const b of binarySensors) {
    const objectId = `mihrab_${b.key}`;
    messages.push({
      topic: `${discoveryPrefix}/binary_sensor/${objectId}/config`,
      retain: true,
      payload: JSON.stringify({
        name: b.name,
        unique_id: `${deviceId}_${b.key}`,
        ...entityId('binary_sensor', objectId),
        state_topic: stateTopic,
        availability_topic: availTopic,
        value_template: b.valueTemplate,
        payload_on: 'ON',
        payload_off: 'OFF',
        ...(b.icon ? { icon: b.icon } : {}),
        device,
      }),
    });
  }

  return messages;
}

export async function startMqttBridge(
  loc: ResolvedLocation,
  cfg: MihrabConfig,
  opts: MqttOptions,
): Promise<{ stop: () => Promise<void> }> {
  // Lazy-import mqtt so normal CLI commands never pay its startup cost.
  const mqttMod = await import('mqtt');
  const connect = mqttMod.connect ?? mqttMod.default?.connect;
  const baseTopic = (opts.baseTopic || 'mihrab').replace(/\/+$/, '');
  const stateTopic = `${baseTopic}/state`;
  const availTopic = `${baseTopic}/status`;

  const client = connect(opts.url, {
    username: opts.username,
    password: opts.password,
    will: {
      topic: availTopic,
      payload: Buffer.from('offline'),
      qos: 1,
      retain: true,
    },
  });

  const publishAll = () => {
    const state = buildHaState(loc, cfg, new Date());
    const discovery = buildMqttDiscoveryMessages(state, {
      discoveryPrefix: opts.discoveryPrefix,
      baseTopic,
      version: opts.version,
    });
    for (const m of discovery) {
      client.publish(m.topic, m.payload, { retain: m.retain, qos: 1 });
    }
    client.publish(availTopic, 'online', { retain: true, qos: 1 });
    client.publish(stateTopic, JSON.stringify(state), { retain: true, qos: 1 });
  };

  const discoveryPrefix = (opts.discoveryPrefix || 'homeassistant').replace(/\/+$/, '');
  const birthTopic = `${discoveryPrefix}/status`;

  client.on('connect', () => {
    publishAll();
    client.subscribe(birthTopic, { qos: 1 });
  });

  client.on('message', (topic, payload) => {
    if (topic === birthTopic && payload.toString('utf8').trim() === 'online') {
      publishAll();
    }
  });

  client.on('error', err => {
    process.stderr.write(`mihrab mqtt: ${err.message}\n`);
  });

  const timer = setInterval(() => {
    if (client.connected) {
      const state = buildHaState(loc, cfg, new Date());
      client.publish(stateTopic, JSON.stringify(state), { retain: true, qos: 1 });
    }
  }, 60_000);

  return {
    stop: async () => {
      clearInterval(timer);
      if (client.connected) {
        client.publish(availTopic, 'offline', { retain: true, qos: 1 });
      }
      await new Promise<void>(resolve => {
        client.end(false, {}, () => resolve());
      });
    },
  };
}
