import type { BixiActivityEvent, BixiStation, LngLat } from '../types/montreal';
import type { LiveBixiDock, WorldManifest } from '../world/types';
import { pointInZoneA } from '../utils/geo';

const BIXI_INFO_URL = 'https://gbfs.velobixi.com/gbfs/2-2/en/station_information.json';
const BIXI_STATUS_URL = 'https://gbfs.velobixi.com/gbfs/2-2/en/station_status.json';
const FETCH_TIMEOUT_MS = 8_000;
/** Fallback JSON path relative to `public/`. */
export const BIXI_FALLBACK_URL = './data/bixi_stations_fallback.json';

export interface BixiFallbackStation {
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  capacity: number;
  num_bikes_available: number;
  num_ebikes_available: number;
  num_docks_available: number;
}

export interface BixiFallbackSnapshot {
  source?: string;
  fetched_at?: string;
  stations: BixiFallbackStation[];
}

export interface RawStationInfo {
  station_id: string | number;
  name: string;
  lat: number;
  lon: number;
  capacity?: number;
}

export interface RawStationStatus {
  station_id: string | number;
  num_bikes_available: number;
  num_ebikes_available?: number;
  num_docks_available: number;
  is_installed: number | boolean;
  is_renting: number | boolean;
  is_returning: number | boolean;
  last_reported: number;
}

export interface BixiSnapshot {
  stations: BixiStation[];
  events: BixiActivityEvent[];
  lastUpdated: number;
  isWinterNetwork: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidStationId(value: unknown): value is string | number {
  return (
    (typeof value === 'string' && value.trim().length > 0) ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function safeNonNegInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

export function isRawStationInfo(value: unknown): value is RawStationInfo {
  if (!isRecord(value)) return false;
  if (!isValidStationId(value.station_id)) return false;
  if (typeof value.name !== 'string') return false;
  if (!isFiniteNumber(value.lat) || value.lat < -90 || value.lat > 90) return false;
  if (!isFiniteNumber(value.lon) || value.lon < -180 || value.lon > 180) return false;
  if (value.capacity !== undefined && typeof value.capacity !== 'number') return false;
  return true;
}

export function isRawStationStatus(value: unknown): value is RawStationStatus {
  if (!isRecord(value)) return false;
  if (!isValidStationId(value.station_id)) return false;
  if (typeof value.num_bikes_available !== 'number') return false;
  if (value.num_ebikes_available !== undefined && typeof value.num_ebikes_available !== 'number') {
    return false;
  }
  if (typeof value.num_docks_available !== 'number') return false;
  if (typeof value.is_installed !== 'number' && typeof value.is_installed !== 'boolean') {
    return false;
  }
  if (typeof value.is_renting !== 'number' && typeof value.is_renting !== 'boolean') {
    return false;
  }
  if (typeof value.is_returning !== 'number' && typeof value.is_returning !== 'boolean') {
    return false;
  }
  if (value.last_reported !== undefined && typeof value.last_reported !== 'number') {
    return false;
  }
  return true;
}

export function extractGbfsStations<T>(
  json: unknown,
  guard: (item: unknown) => item is T,
): T[] {
  if (!isRecord(json)) return [];
  const data = json.data;
  if (!isRecord(data)) return [];
  const rawStations = data.stations;
  if (!Array.isArray(rawStations)) return [];
  const out: T[] = [];
  for (const item of rawStations) {
    if (guard(item)) {
      out.push(item);
    }
  }
  return out;
}

export function mergeBixiFeed(
  infoList: readonly RawStationInfo[],
  statusList: readonly RawStationStatus[],
  islandRings: readonly (readonly LngLat[])[],
  previousById: Map<string, BixiStation>,
  nowMs: number,
): BixiSnapshot {
  const statusMap = new Map<string, RawStationStatus>();
  for (const st of statusList) {
    statusMap.set(String(st.station_id), st);
  }

  const stations: BixiStation[] = [];
  const events: BixiActivityEvent[] = [];

  for (const info of infoList) {
    if (!Number.isFinite(info.lon) || !Number.isFinite(info.lat)) continue;
    const inZoneA = pointInZoneA(info.lon, info.lat, islandRings);
    if (!inZoneA) continue;

    const id = String(info.station_id);
    const st = statusMap.get(id);
    if (!st || st.is_installed === 0 || st.is_installed === false) continue;

    const bikesAvailable = safeNonNegInt(st.num_bikes_available);
    const ebikesAvailable = Math.min(bikesAvailable, safeNonNegInt(st.num_ebikes_available));
    const classicBikesAvailable = bikesAvailable - ebikesAvailable;
    const docksAvailable = safeNonNegInt(st.num_docks_available);
    const rawCapacity = safeNonNegInt(info.capacity);
    const capacity = rawCapacity > 0 ? rawCapacity : bikesAvailable + docksAvailable;
    const rawReported = safeNonNegInt(st.last_reported);
    const lastReported = rawReported > 0 ? rawReported : Math.floor(nowMs / 1000);

    const prev = previousById.get(id);
    let lastDelta = 0;
    let lastPulseAt = prev?.lastPulseAt ?? 0;

    if (prev) {
      const delta = bikesAvailable - prev.bikesAvailable;
      if (delta !== 0) {
        lastDelta = delta;
        lastPulseAt = nowMs;
        events.push({
          id: `${id}-${nowMs}-${delta}`,
          stationId: id,
          stationName: info.name,
          delta,
          timestamp: nowMs,
          lon: info.lon,
          lat: info.lat,
        });
      }
    }

    stations.push({
      stationId: id,
      name: info.name,
      lat: info.lat,
      lon: info.lon,
      capacity,
      bikesAvailable,
      ebikesAvailable,
      classicBikesAvailable,
      docksAvailable,
      isRenting: Boolean(st.is_renting),
      isReturning: Boolean(st.is_returning),
      lastReported,
      lastDelta,
      lastPulseAt,
      inZoneA: true,
    });
  }

  // Sort activity events largest movement first
  events.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  // BIXI's year-round winter network is ~200-350 stations; summer expands to 850+
  const isWinterNetwork = stations.length > 0 && stations.length < 450;

  return {
    stations,
    events,
    lastUpdated: nowMs,
    isWinterNetwork,
  };
}

let cachedInfo: RawStationInfo[] | null = null;

export function resetBixiInfoCache(): void {
  cachedInfo = null;
}

async function fetchJsonWithTimeout(url: string, label: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`${label} failed: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBixiLive(
  islandRings: readonly (readonly LngLat[])[],
  previousById: Map<string, BixiStation>,
): Promise<BixiSnapshot> {
  let infoList = cachedInfo;
  if (!infoList || infoList.length === 0) {
    const infoJson = await fetchJsonWithTimeout(BIXI_INFO_URL, 'BIXI station_information');
    const parsed = extractGbfsStations(infoJson, isRawStationInfo);
    if (parsed.length > 0) {
      cachedInfo = parsed;
    }
    infoList = parsed;
  }

  const statusJson = await fetchJsonWithTimeout(BIXI_STATUS_URL, 'BIXI station_status');
  const statusList = extractGbfsStations(statusJson, isRawStationStatus);

  return mergeBixiFeed(infoList, statusList, islandRings, previousById, Date.now());
}

/**
 * Parse and validate `public/data/bixi_stations_fallback.json` into Zone A `LiveBixiDock[]`.
 * Pure JSON projection — zero Three.js dependencies.
 */
export function parseBixiFallbackSnapshot(
  json: unknown,
  manifest: Pick<
    WorldManifest,
    'originLat' | 'originLon' | 'metersPerDegLat' | 'metersPerDegLon' | 'bounds'
  >,
): LiveBixiDock[] {
  if (!json || typeof json !== 'object') return [];
  const rawStations = (json as { stations?: unknown }).stations;
  if (!Array.isArray(rawStations)) return [];

  const out: LiveBixiDock[] = [];
  for (let i = 0; i < rawStations.length; i++) {
    const s = rawStations[i] as Record<string, unknown> | null;
    if (!s || typeof s !== 'object') continue;
    const id =
      typeof s.station_id === 'string' || typeof s.station_id === 'number'
        ? String(s.station_id)
        : '';
    const name = typeof s.name === 'string' ? s.name : '';
    const lat = Number(s.lat);
    const lon = Number(s.lon);
    if (!id || !name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const x = (lon - manifest.originLon) * manifest.metersPerDegLon;
    const z = -(lat - manifest.originLat) * manifest.metersPerDegLat;
    if (
      x < manifest.bounds.minX + 60 ||
      x > manifest.bounds.maxX - 60 ||
      z < manifest.bounds.minZ + 60 ||
      z > manifest.bounds.maxZ - 60
    ) {
      continue;
    }

    const bikesAvailable = Math.max(0, Math.floor(Number(s.num_bikes_available) || 0));
    const ebikesAvailable = Math.min(
      bikesAvailable,
      Math.max(0, Math.floor(Number(s.num_ebikes_available) || 0)),
    );
    const classicBikesAvailable = bikesAvailable - ebikesAvailable;
    const docksAvailable = Math.max(0, Math.floor(Number(s.num_docks_available) || 0));
    const rawCap = Math.max(0, Math.floor(Number(s.capacity) || 0));
    const capacity = rawCap > 0 ? rawCap : bikesAvailable + docksAvailable;

    out.push({
      stationId: id,
      name,
      x,
      z,
      lon,
      lat,
      capacity,
      bikesAvailable,
      ebikesAvailable,
      classicBikesAvailable,
      docksAvailable,
    });
  }
  return out;
}

/**
 * Load bundled Zone A BIXI fallback snapshot when live GBFS is unreachable or times out.
 * Pure JSON fetch — zero Three.js dependencies.
 */
export async function fetchBixiFallbackDocks(
  manifest: Pick<
    WorldManifest,
    'originLat' | 'originLon' | 'metersPerDegLat' | 'metersPerDegLon' | 'bounds'
  >,
): Promise<LiveBixiDock[]> {
  const res = await fetch(BIXI_FALLBACK_URL);
  if (!res.ok) throw new Error(`BIXI fallback HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  return parseBixiFallbackSnapshot(json, manifest);
}
