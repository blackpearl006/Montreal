import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BixiStation, ZoneADataset } from '../../types/montreal';
import { extractIslandRings } from '../../utils/geo';
import {
  extractGbfsStations,
  fetchBixiLive,
  isRawStationInfo,
  isRawStationStatus,
  mergeBixiFeed,
  resetBixiInfoCache,
  type RawStationInfo,
  type RawStationStatus,
} from '../bixiService';

const zoneAData = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/zone_a.json'), 'utf-8'),
) as ZoneADataset;
const islandRings = extractIslandRings(zoneAData.island);

describe('extractGbfsStations — malformed GBFS entry rejection', () => {
  it('rejects malformed GBFS envelopes and non-conforming station_information entries', () => {
    expect(extractGbfsStations(null, isRawStationInfo)).toEqual([]);
    expect(extractGbfsStations({ data: { stations: 'not-an-array' } }, isRawStationInfo)).toEqual([]);

    const valid = {
      station_id: '10',
      name: 'Clark / Ontario',
      lat: 45.5105,
      lon: -73.5668,
      capacity: 19,
    };

    const payload = {
      data: {
        stations: [
          null,
          'bad-string',
          { ...valid, station_id: '' }, // empty id
          { ...valid, station_id: Number.NaN }, // NaN id
          { ...valid, name: 123 }, // non-string name
          { ...valid, lat: 95 }, // out-of-range lat
          { ...valid, lon: -181 }, // out-of-range lon
          { ...valid, lat: Number.NaN }, // NaN lat
          { ...valid, capacity: '19' }, // non-number capacity
          valid,
        ],
      },
    };

    expect(extractGbfsStations(payload, isRawStationInfo)).toEqual([valid]);
  });

  it('rejects malformed station_status entries', () => {
    const valid = {
      station_id: 42,
      num_bikes_available: 5,
      num_ebikes_available: 2,
      num_docks_available: 10,
      is_installed: 1,
      is_renting: true,
      is_returning: 1,
      last_reported: 1700000000,
    };

    const payload = {
      data: {
        stations: [
          null,
          { ...valid, num_bikes_available: '5' },
          { ...valid, num_ebikes_available: '2' },
          { ...valid, num_docks_available: null },
          { ...valid, is_installed: 'yes' },
          { ...valid, is_renting: null },
          { ...valid, is_returning: {} },
          { ...valid, last_reported: 'never' },
          valid,
        ],
      },
    };

    expect(extractGbfsStations(payload, isRawStationStatus)).toEqual([valid]);
  });
});

describe('mergeBixiFeed', () => {
  it('clips stations to Zone A and emits delta pulse events across polls', () => {
    const info = [
      { station_id: '10', name: 'Clark / Ontario', lat: 45.5105, lon: -73.5668, capacity: 19 },
      // Laval off-island station (Zone B)
      { station_id: '99', name: 'Laval Montmorency', lat: 45.5589, lon: -73.7217, capacity: 20 },
    ];
    const status1 = [
      {
        station_id: '10',
        num_bikes_available: 6,
        num_ebikes_available: 2,
        num_docks_available: 13,
        is_installed: 1,
        is_renting: 1,
        is_returning: 1,
        last_reported: 1000,
      },
      {
        station_id: '99',
        num_bikes_available: 10,
        num_ebikes_available: 1,
        num_docks_available: 10,
        is_installed: 1,
        is_renting: 1,
        is_returning: 1,
        last_reported: 1000,
      },
    ];

    const snap1 = mergeBixiFeed(info, status1, islandRings, new Map(), 1000);
    expect(snap1.stations.length).toBe(1);
    expect(snap1.stations[0].stationId).toBe('10');
    expect(snap1.stations[0].classicBikesAvailable).toBe(4);
    expect(snap1.stations[0].ebikesAvailable).toBe(2);
    expect(snap1.events.length).toBe(0);

    const prevMap = new Map<string, BixiStation>(snap1.stations.map((s) => [s.stationId, s]));
    const status2 = [
      { ...status1[0], num_bikes_available: 4, num_docks_available: 15, last_reported: 1060 },
      status1[1],
    ];
    const snap2 = mergeBixiFeed(info, status2, islandRings, prevMap, 61000);
    expect(snap2.events.length).toBe(1);
    expect(snap2.events[0].delta).toBe(-2);
    expect(snap2.stations[0].lastDelta).toBe(-2);
    expect(snap2.stations[0].lastPulseAt).toBe(61000);
  });

  it('clamps NaN and negative counts to zero and enforces ebikesAvailable <= bikesAvailable', () => {
    const info: RawStationInfo[] = [
      { station_id: '10', name: 'Clark / Ontario', lat: 45.5105, lon: -73.5668, capacity: -5 },
      { station_id: '11', name: 'Berri / UQAM', lat: 45.5152, lon: -73.5612, capacity: Number.NaN },
    ];
    const status: RawStationStatus[] = [
      {
        station_id: '10',
        num_bikes_available: -3,
        num_ebikes_available: Number.NaN,
        num_docks_available: Number.NaN,
        is_installed: 1,
        is_renting: 1,
        is_returning: 1,
        last_reported: -10,
      },
      {
        station_id: '11',
        num_bikes_available: 4,
        num_ebikes_available: 9, // exceeds total bikesAvailable
        num_docks_available: 11,
        is_installed: true,
        is_renting: true,
        is_returning: true,
        last_reported: 2000,
      },
    ];

    const snap = mergeBixiFeed(info, status, islandRings, new Map(), 500_000);
    expect(snap.stations).toHaveLength(2);

    const s10 = snap.stations.find((s) => s.stationId === '10')!;
    expect(s10.bikesAvailable).toBe(0);
    expect(s10.ebikesAvailable).toBe(0);
    expect(s10.classicBikesAvailable).toBe(0);
    expect(s10.docksAvailable).toBe(0);
    expect(s10.capacity).toBe(0);
    expect(s10.lastReported).toBe(500);

    const s11 = snap.stations.find((s) => s.stationId === '11')!;
    expect(s11.bikesAvailable).toBe(4);
    expect(s11.ebikesAvailable).toBe(4);
    expect(s11.classicBikesAvailable).toBe(0);
    expect(s11.capacity).toBe(15);
  });

  it('filters out off-island (Laval, Longueuil, non-finite coords) and uninstalled stations', () => {
    const info: RawStationInfo[] = [
      { station_id: '10', name: 'Plateau Core', lat: 45.522, lon: -73.575, capacity: 21 },
      { station_id: 'off-laval', name: 'Laval Cartier', lat: 45.559, lon: -73.681, capacity: 15 },
      { station_id: 'off-longueuil', name: 'Longueuil Metro', lat: 45.525, lon: -73.521, capacity: 18 },
      { station_id: 'bad-coord', name: 'Broken Coords', lat: Number.NaN, lon: -73.57, capacity: 12 },
      { station_id: 'uninstalled', name: 'Winter Closed', lat: 45.505, lon: -73.56, capacity: 14 },
    ];
    const status: RawStationStatus[] = info.map((i) => ({
      station_id: i.station_id,
      num_bikes_available: 5,
      num_ebikes_available: 2,
      num_docks_available: 10,
      is_installed: i.station_id === 'uninstalled' ? 0 : 1,
      is_renting: 1,
      is_returning: 1,
      last_reported: 1000,
    }));

    const snap = mergeBixiFeed(info, status, islandRings, new Map(), 10_000);
    expect(snap.stations.map((s) => s.stationId)).toEqual(['10']);
    expect(snap.stations[0].inZoneA).toBe(true);
  });
});

describe('fetchBixiLive & resetBixiInfoCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetBixiInfoCache();
  });

  function mockJsonResponse(body: unknown, ok = true, status = 200): Response {
    return {
      ok,
      status,
      json: async () => body,
    } as Response;
  }

  const infoPayload = {
    data: {
      stations: [
        { station_id: '10', name: 'Clark / Ontario', lat: 45.5105, lon: -73.5668, capacity: 19 },
      ],
    },
  };

  const statusPayload = (bikes: number) => ({
    data: {
      stations: [
        {
          station_id: '10',
          num_bikes_available: bikes,
          num_ebikes_available: 1,
          num_docks_available: 19 - bikes,
          is_installed: 1,
          is_renting: 1,
          is_returning: 1,
          last_reported: 1700000000,
        },
      ],
    },
  });

  it('caches station_information across calls until resetBixiInfoCache is invoked', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('station_information')) return mockJsonResponse(infoPayload);
      return mockJsonResponse(statusPayload(6));
    });
    vi.stubGlobal('fetch', fetchMock);

    const snap1 = await fetchBixiLive(islandRings, new Map());
    expect(snap1.stations).toHaveLength(1);
    expect(snap1.stations[0].bikesAvailable).toBe(6);
    expect(fetchMock).toHaveBeenCalledTimes(2); // info + status

    // Second poll reuses cached info -> only station_status fetched
    const snap2 = await fetchBixiLive(islandRings, new Map());
    expect(snap2.stations).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // After reset, station_information is fetched again
    resetBixiInfoCache();
    const snap3 = await fetchBixiLive(islandRings, new Map());
    expect(snap3.stations).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('does not cache an empty station_information payload so subsequent calls retry', async () => {
    let infoCalls = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('station_information')) {
        infoCalls++;
        return mockJsonResponse(
          infoCalls === 1 ? { data: { stations: [] } } : infoPayload,
        );
      }
      return mockJsonResponse(statusPayload(5));
    });
    vi.stubGlobal('fetch', fetchMock);

    const snap1 = await fetchBixiLive(islandRings, new Map());
    expect(snap1.stations).toEqual([]);
    expect(infoCalls).toBe(1);

    // Because empty payload was NOT cached, info is re-fetched and succeeds
    const snap2 = await fetchBixiLive(islandRings, new Map());
    expect(snap2.stations).toHaveLength(1);
    expect(infoCalls).toBe(2);
  });

  it('throws an error when GBFS returns a non-OK HTTP status', async () => {
    const fetchMock = vi.fn(async () => mockJsonResponse({}, false, 503));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchBixiLive(islandRings, new Map())).rejects.toThrow(
      /BIXI station_information failed: 503/,
    );
  });
});
