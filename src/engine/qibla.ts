const KAABA_LAT = 21.422487;
const KAABA_LON = 39.826206;
const EARTH_RADIUS_KM = 6371.0088;

const COMPASS_POINTS = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
] as const;

const COMPASS_ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

export interface QiblaResult {
  bearing: number;
  compass: string;
  arrow: string;
  distanceKm: number;
  from: { lat: number; lon: number };
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function computeQibla(lat: number, lon: number): QiblaResult {
  const phi1 = toRad(lat);
  const phi2 = toRad(KAABA_LAT);
  const dLambda = toRad(KAABA_LON - lon);

  const y = Math.sin(dLambda);
  const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dLambda);
  const rawBearing = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const bearing = Math.round(rawBearing * 10) / 10;

  const dPhi = phi2 - phi1;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  const distanceKm = Math.round(EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));

  const idx16 = Math.round(rawBearing / 22.5) % 16;
  const idx8 = Math.round(rawBearing / 45) % 8;

  return {
    bearing,
    compass: COMPASS_POINTS[idx16]!,
    arrow: COMPASS_ARROWS[idx8]!,
    distanceKm,
    from: { lat, lon },
  };
}
