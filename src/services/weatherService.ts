import type { MontrealWeather, WeatherConditionKind } from '../types/montreal';

export const MONTREAL_LAT = 45.5017;
export const MONTREAL_LON = -73.5673;

const FETCH_TIMEOUT_MS = 8_000;

const OPEN_METEO_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${MONTREAL_LAT}&longitude=${MONTREAL_LON}` +
  '&current=temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,cloud_cover,wind_speed_10m,is_day' +
  '&daily=sunrise,sunset&timezone=America/Toronto&forecast_days=1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function safeNonNegNumber(value: unknown, fallback = 0): number {
  const n = safeFiniteNumber(value, fallback);
  return n < 0 ? fallback : n;
}

function clampPct(value: unknown, fallback = 0): number {
  const n = safeFiniteNumber(value, fallback);
  return Math.max(0, Math.min(100, n));
}

export function mapWmoCode(code: number): WeatherConditionKind {
  if (!Number.isFinite(code)) return 'cloudy';
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ([56, 57, 66, 67].includes(code)) return 'freezing-rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(code)) return 'rain';
  return 'cloudy';
}

export function getFallbackWeather(): MontrealWeather {
  const now = new Date();
  const month = now.getMonth();
  const isWinter = month === 11 || month <= 2;
  return {
    temperatureC: isWinter ? -2.0 : 21.0,
    apparentC: isWinter ? -7.0 : 21.0,
    weatherCode: isWinter ? 71 : 1,
    condition: isWinter ? 'snow' : 'clear',
    precipitationMm: isWinter ? 0.3 : 0,
    rainMm: 0,
    snowfallCm: isWinter ? 0.2 : 0,
    cloudCoverPct: isWinter ? 65 : 18,
    windSpeedKmh: 14,
    isDay: now.getHours() >= 7 && now.getHours() < 18,
    sunriseIso: '',
    sunsetIso: '',
    fetchedAt: Date.now(),
    isFallback: true,
  };
}

export async function fetchMontrealWeather(): Promise<MontrealWeather> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let raw: unknown;
  try {
    const res = await fetch(OPEN_METEO_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    raw = await res.json();
  } finally {
    clearTimeout(timer);
  }

  if (!isRecord(raw) || !isRecord(raw.current)) {
    throw new Error('Open-Meteo response missing current weather payload');
  }

  const c = raw.current;
  const daily = isRecord(raw.daily) ? raw.daily : null;
  const sunriseList = daily && Array.isArray(daily.sunrise) ? daily.sunrise : null;
  const sunsetList = daily && Array.isArray(daily.sunset) ? daily.sunset : null;

  const temperatureC = safeFiniteNumber(c.temperature_2m, 0);
  const apparentC = safeFiniteNumber(c.apparent_temperature, temperatureC);
  const weatherCode = Math.trunc(safeFiniteNumber(c.weather_code, 0));

  return {
    temperatureC,
    apparentC,
    weatherCode,
    condition: mapWmoCode(weatherCode),
    precipitationMm: safeNonNegNumber(c.precipitation, 0),
    rainMm: safeNonNegNumber(c.rain, 0),
    snowfallCm: safeNonNegNumber(c.snowfall, 0),
    cloudCoverPct: clampPct(c.cloud_cover, 0),
    windSpeedKmh: safeNonNegNumber(c.wind_speed_10m, 10),
    isDay: c.is_day === 1 || c.is_day === true,
    sunriseIso: sunriseList && typeof sunriseList[0] === 'string' ? sunriseList[0] : '',
    sunsetIso: sunsetList && typeof sunsetList[0] === 'string' ? sunsetList[0] : '',
    fetchedAt: Date.now(),
  };
}
