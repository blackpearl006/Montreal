export type Locale = 'en' | 'fr';
export type MetroLineKey = 'green' | 'orange' | 'yellow' | 'blue';
export type WeatherConditionKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'freezing-rain';
export type LngLat = readonly [number, number];

export interface BixiStation {
  stationId: string;
  name: string;
  lat: number;
  lon: number;
  capacity: number;
  bikesAvailable: number;
  ebikesAvailable: number;
  classicBikesAvailable: number;
  docksAvailable: number;
  isRenting: boolean;
  isReturning: boolean;
  lastReported: number;
  lastDelta: number;
  lastPulseAt: number;
  inZoneA: boolean;
}

export interface BixiActivityEvent {
  id: string;
  stationId: string;
  stationName: string;
  delta: number; // +N docked, -N rented
  timestamp: number;
  lon: number;
  lat: number;
}

export interface MontrealWeather {
  temperatureC: number;
  apparentC: number;
  weatherCode: number;
  condition: WeatherConditionKind;
  precipitationMm: number;
  rainMm: number;
  snowfallCm: number;
  cloudCoverPct: number;
  windSpeedKmh: number;
  isDay: boolean;
  sunriseIso: string;
  sunsetIso: string;
  fetchedAt: number;
  isFallback?: boolean;
}

export interface SimplePolygonFeature {
  type: 'Feature';
  geometry:
    | { type: 'Polygon'; coordinates: LngLat[][] }
    | { type: 'MultiPolygon'; coordinates: LngLat[][][] };
}

export interface SimpleFeatureCollection {
  type: 'FeatureCollection';
  features: SimplePolygonFeature[];
}

export interface ZoneADataset {
  mask: SimpleFeatureCollection;
  island: SimpleFeatureCollection;
  boroughs: SimpleFeatureCollection;
}
