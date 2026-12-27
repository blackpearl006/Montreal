import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import {
  BIKE_HALF_WIDTH_M,
  BixiStationManager,
  DOCK_SPACING_M,
  MAX_RENDERED_DOCKS,
  PARKING_CURB_INSET_M,
  SIDEWALK_CURB_OFFSET_M,
  allocateDockedBikes,
  buildStationCollider,
  computeDockCount,
  computeDockLocalX,
  computeRailLength,
  parseBixiFallbackSnapshot,
  snapStationToRoad,
} from '../bixiStations';
import { CityPropsManager } from '../cityProps';
import type { BuildingCollider } from '../collision';
import type { TerrainSampler } from '../terrain';
import type { LiveBixiDock, WorldManifest } from '../types';
import { Y_OFF_ROAD, Y_OFF_SIDEWALK, type RoadSegmentIndex } from '../workers/chunkBuffers';

function makeDock(overrides: Partial<LiveBixiDock> = {}): LiveBixiDock {
  return {
    stationId: 'test-1',
    name: 'Test Station',
    x: 0,
    z: 0,
    lon: -73.568,
    lat: 45.505,
    capacity: 16,
    bikesAvailable: 10,
    ebikesAvailable: 4,
    classicBikesAvailable: 6,
    docksAvailable: 6,
    ...overrides,
  };
}

function makeFlatTerrain(elev = 12): TerrainSampler {
  return {
    getHeight: () => elev,
    getNormal: () => [0, 1, 0] as [number, number, number],
    isReady: () => true,
  } as unknown as TerrainSampler;
}

function makeBoxCollider(cx: number, cz: number, hw: number, hd: number): BuildingCollider {
  return {
    minX: cx - hw,
    maxX: cx + hw,
    minZ: cz - hd,
    maxZ: cz + hd,
    flat: [
      cx - hw, cz - hd,
      cx + hw, cz - hd,
      cx + hw, cz + hd,
      cx - hw, cz + hd,
    ],
  };
}

/** Acute angle in degrees between local +X axis under `rotY` and road tangent `(tx, tz)`. */
function tangentErrorDeg(rotY: number, tx: number, tz: number): number {
  const ax = Math.cos(rotY);
  const az = -Math.sin(rotY);
  const len = Math.hypot(tx, tz) || 1;
  const dot = Math.abs((ax * tx + az * tz) / len);
  const clamped = Math.max(-1, Math.min(1, dot));
  return (Math.acos(clamped) * 180) / Math.PI;
}

describe('bixiStations', () => {
  it('snaps wide-road stations within <= 0.5 m of the parking lane curb line (halfW - 1.2) with Y_OFF_ROAD', () => {
    const road: RoadSegmentIndex = {
      x1: -100,
      z1: 0,
      x2: 100,
      z2: 0,
      name: 'Rue Sherbrooke',
      kind: 1,
      widthM: 12,
    };
    const dock = makeDock({ x: 10, z: 9.5, capacity: 14 });
    const placed = snapStationToRoad(dock, [road], undefined, 25);

    expect(placed).not.toBeNull();
    expect(placed!.surface).toBe('parking');
    expect(placed!.yOffset).toBe(Y_OFF_ROAD);
    expect(placed!.y).toBeCloseTo(25 + Y_OFF_ROAD, 4);

    const expectedOffset = road.widthM * 0.5 - PARKING_CURB_INSET_M; // 4.8 m
    const actualDist = Math.abs(placed!.z);
    expect(Math.abs(actualDist - expectedOffset)).toBeLessThanOrEqual(0.5);
    expect(tangentErrorDeg(placed!.rotY, 1, 0)).toBeLessThanOrEqual(5);
  });

  it('snaps narrow-road stations within <= 0.5 m of the sidewalk curb line (halfW + 1.5) with Y_OFF_SIDEWALK', () => {
    const road: RoadSegmentIndex = {
      x1: 0,
      z1: -80,
      x2: 0,
      z2: 80,
      name: 'Rue Saint-Christophe',
      kind: 2,
      widthM: 7.5,
    };
    const dock = makeDock({ x: -8.0, z: 12, capacity: 10 });
    const placed = snapStationToRoad(dock, [road], undefined, 18);

    expect(placed).not.toBeNull();
    expect(placed!.surface).toBe('sidewalk');
    expect(placed!.yOffset).toBe(Y_OFF_SIDEWALK);
    expect(placed!.y).toBeCloseTo(18 + Y_OFF_SIDEWALK, 4);

    const expectedOffset = road.widthM * 0.5 + SIDEWALK_CURB_OFFSET_M; // 5.25 m
    const actualDist = Math.abs(placed!.x);
    expect(Math.abs(actualDist - expectedOffset)).toBeLessThanOrEqual(0.5);
    expect(tangentErrorDeg(placed!.rotY, 0, 1)).toBeLessThanOrEqual(5);
  });

  it('aligns station yaw within <= 5 deg of diagonal road segments and ignores non-street kinds', () => {
    const nonStreet: RoadSegmentIndex[] = [
      { x1: -50, z1: 0, x2: 50, z2: 0, name: 'Autoroute', kind: 0, widthM: 18 },
      { x1: -50, z1: 1, x2: 50, z2: 1, name: 'Park Path', kind: 3, widthM: 4 },
      { x1: -50, z1: 2, x2: 50, z2: 2, name: 'REV', kind: 4, widthM: 3.5 },
    ];
    expect(snapStationToRoad(makeDock({ x: 0, z: 0 }), nonStreet, undefined, 0)).toBeNull();

    const angleRad = (37 * Math.PI) / 180;
    const tx = Math.cos(angleRad);
    const tz = Math.sin(angleRad);
    const diagRoad: RoadSegmentIndex = {
      x1: -tx * 100,
      z1: -tz * 100,
      x2: tx * 100,
      z2: tz * 100,
      name: 'Boulevard Saint-Laurent',
      kind: 1,
      widthM: 11,
    };

    const placedPos = snapStationToRoad(makeDock({ x: 10, z: 20 }), [...nonStreet, diagRoad], undefined, 5);
    expect(placedPos).not.toBeNull();
    expect(tangentErrorDeg(placedPos!.rotY, tx, tz)).toBeLessThanOrEqual(5);

    const placedNeg = snapStationToRoad(makeDock({ x: 20, z: -15 }), [diagRoad], undefined, 5);
    expect(placedNeg).not.toBeNull();
    expect(tangentErrorDeg(placedNeg!.rotY, tx, tz)).toBeLessThanOrEqual(5);
  });

  it('avoids building colliders by flipping sides or rejecting fully blocked stations', () => {
    const road: RoadSegmentIndex = {
      x1: -60,
      z1: 0,
      x2: 60,
      z2: 0,
      name: 'Rue Sainte-Catherine',
      kind: 1,
      widthM: 12,
    };
    const curbDist = 12 * 0.5 - PARKING_CURB_INSET_M; // 4.8 m
    const blockPositive = makeBoxCollider(0, curbDist, 30, 2);
    const dock = makeDock({ x: 0, z: 6, capacity: 8 });

    const flipped = snapStationToRoad(dock, [road], [blockPositive], 0);
    expect(flipped).not.toBeNull();
    expect(flipped!.z).toBeCloseTo(-curbDist, 2);

    const blockBoth = [blockPositive, makeBoxCollider(0, -curbDist, 65, 2)];
    const blocked = snapStationToRoad(dock, [road], blockBoth, 0);
    expect(blocked).toBeNull();
  });

  it('caps docks at 24, spaces posts at 0.85 m, and keeps every docked bike strictly inside rail length', () => {
    expect(computeDockCount(61)).toBe(MAX_RENDERED_DOCKS);
    expect(computeDockCount(12)).toBe(12);
    expect(computeDockCount(1)).toBe(4);

    for (const cap of [4, 10, 19, 24, 61]) {
      const dockCount = computeDockCount(cap);
      const railLen = computeRailLength(dockCount);
      const halfRail = railLen * 0.5;

      // Verify exact 0.85 m dock spacing
      for (let k = 1; k < dockCount; k++) {
        const pitch = computeDockLocalX(k, dockCount) - computeDockLocalX(k - 1, dockCount);
        expect(pitch).toBeCloseTo(DOCK_SPACING_M, 6);
      }

      const { classicCount, ebikeCount } = allocateDockedBikes(
        { classicBikesAvailable: cap, ebikesAvailable: Math.floor(cap / 2) },
        dockCount,
      );
      expect(classicCount + ebikeCount).toBeLessThanOrEqual(dockCount);

      const dock = makeDock({
        capacity: cap,
        classicBikesAvailable: classicCount,
        ebikesAvailable: ebikeCount,
        bikesAvailable: classicCount + ebikeCount,
      });
      const road: RoadSegmentIndex = {
        x1: -100,
        z1: 0,
        x2: 100,
        z2: 0,
        name: 'Av. McGill College',
        kind: 1,
        widthM: 14,
      };
      const placed = snapStationToRoad(dock, [road], undefined, 0)!;
      expect(placed.bikeLocalXs.length).toBe(classicCount + ebikeCount);
      for (const lx of placed.bikeLocalXs) {
        expect(lx - BIKE_HALF_WIDTH_M).toBeGreaterThan(-halfRail);
        expect(lx + BIKE_HALF_WIDTH_M).toBeLessThan(halfRail);
      }
    }
  });

  it('loads and parses public/data/bixi_stations_fallback.json with valid Zone A stations', () => {
    const manifestPath = resolve(__dirname, '../../../public/chunks/manifest.json');
    const fallbackPath = resolve(__dirname, '../../../public/data/bixi_stations_fallback.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WorldManifest;
    const rawFallback = JSON.parse(readFileSync(fallbackPath, 'utf8')) as unknown;

    const docks = parseBixiFallbackSnapshot(rawFallback, manifest);
    expect(docks.length).toBeGreaterThan(20);

    for (const d of docks) {
      expect(d.stationId.length).toBeGreaterThan(0);
      expect(d.name.length).toBeGreaterThan(0);
      expect(Number.isFinite(d.x)).toBe(true);
      expect(Number.isFinite(d.z)).toBe(true);
      expect(d.x).toBeGreaterThanOrEqual(manifest.bounds.minX + 60);
      expect(d.x).toBeLessThanOrEqual(manifest.bounds.maxX - 60);
      expect(d.z).toBeGreaterThanOrEqual(manifest.bounds.minZ + 60);
      expect(d.z).toBeLessThanOrEqual(manifest.bounds.maxZ - 60);
      expect(d.capacity).toBeGreaterThan(0);
      expect(d.bikesAvailable).toBeGreaterThanOrEqual(0);
      expect(d.ebikesAvailable).toBeGreaterThanOrEqual(0);
      expect(d.classicBikesAvailable).toBe(d.bikesAvailable - d.ebikesAvailable);
    }
  });

  it('builds InstancedMesh stations with charcoal/red classic & blue/grey e-bikes and colliders via CityPropsManager', () => {
    const terrain = makeFlatTerrain(10);
    const mgr = new BixiStationManager(terrain);
    const roads: RoadSegmentIndex[] = [
      { x1: -100, z1: 0, x2: 100, z2: 0, name: 'de Maisonneuve', kind: 1, widthM: 12 },
    ];
    const docks: LiveBixiDock[] = [
      makeDock({ stationId: 's1', x: -10, z: 7, capacity: 12, classicBikesAvailable: 5, ebikesAvailable: 3, bikesAvailable: 8 }),
      makeDock({ stationId: 's2', x: 35, z: -8, capacity: 18, classicBikesAvailable: 4, ebikesAvailable: 0, bikesAvailable: 4 }),
    ];

    mgr.setLiveBixiDocks(docks, roads);
    const placed = mgr.getPlacedStations();
    expect(placed.length).toBe(2);

    const instancedMeshes = mgr.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );
    expect(instancedMeshes.length).toBeGreaterThanOrEqual(14);

    // Classic frame color should be dark charcoal (low luminance), NOT bright red
    const hasCharcoalMat = instancedMeshes.some((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      return mat.color && mat.color.getHex() === 0x2f353d;
    });
    const hasElectricBlueMat = instancedMeshes.some((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      return mat.color && mat.color.getHex() === 0x0080ff;
    });
    const hasRedAccentMat = instancedMeshes.some((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      return mat.color && mat.color.getHex() === 0xd92d38;
    });
    expect(hasCharcoalMat).toBe(true);
    expect(hasElectricBlueMat).toBe(true);
    expect(hasRedAccentMat).toBe(true);

    // Colliders match placed stations
    const colliders = mgr.getColliders();
    expect(colliders.length).toBe(2);
    const col0 = buildStationCollider(placed[0]);
    expect(colliders[0].minX).toBeCloseTo(col0.minX, 3);
    expect(colliders[0].maxZ).toBeCloseTo(col0.maxZ, 3);

    // Delegation through CityPropsManager
    const props = new CityPropsManager(terrain);
    props.updateLiveBixiDocks(docks);
    props.syncTraffic(roads, 0, 100);
    expect(props.getPlacedBixiStations().length).toBe(2);
    expect(props.getBixiColliders().length).toBe(2);
    expect(props.bixiGroup.children.length).toBeGreaterThan(0);

    mgr.dispose();
    props.dispose();
    expect(mgr.group.children.length).toBe(0);
    expect(props.bixiGroup.children.length).toBe(0);
  });
});
