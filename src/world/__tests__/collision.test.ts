import { describe, expect, it } from 'vitest';
import {
  pointInPolygonXZ,
  resolveCircleOBBCollision,
  resolveCirclePolygonCollision,
  resolveRiderCollisions,
  type BuildingCollider,
  type VehicleCollider,
} from '../collision';
import {
  buildLachineCanalColliders,
  sampleLachineBridgeDeckY,
} from '../lachineCanal';
import { TerrainHeightSampler } from '../terrainHeight';
import { MONTREAL_SPOTS, type WorldManifest } from '../types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// CW (negative signed area in XZ) 10m x 10m square building: x in [0,10], z in [0,10]
const SQUARE_BLDG: BuildingCollider = {
  minX: 0,
  maxX: 10,
  minZ: 0,
  maxZ: 10,
  flat: [0, 10, 10, 10, 10, 0, 0, 0],
};

describe('Building & Vehicle Collision Physics', () => {
  it('blocks head-on entry into a building wall and preserves bike radius clearance', () => {
    const res = resolveRiderCollisions(5, 10.3, 0, -6, 0.72, [SQUARE_BLDG], []);
    expect(res.hitWall).toBe(true);
    expect(res.z).toBeGreaterThanOrEqual(10.72);
    expect(pointInPolygonXZ(res.x, res.z, SQUARE_BLDG.flat)).toBe(false);
    // Head-on inward velocity stripped cleanly
    expect(Math.hypot(res.vx, res.vz)).toBeLessThan(0.01);
    expect(res.impactSpeed).toBeCloseTo(6, 3);
  });

  it('slides smoothly along a building facade when grazing at an angle', () => {
    const res = resolveRiderCollisions(5, 10.4, 5, -3, 0.72, [SQUARE_BLDG], []);
    expect(res.hitWall).toBe(true);
    expect(res.z).toBeGreaterThanOrEqual(10.72);
    // Tangential +X speed preserved while inward -Z component removed
    expect(res.vx).toBeCloseTo(5, 2);
    expect(Math.abs(res.vz)).toBeLessThan(0.05);
  });

  it('ejects a rider placed inside a building cleanly outside the nearest wall', () => {
    const push = resolveCirclePolygonCollision(5, 8.5, 0.72, SQUARE_BLDG);
    expect(push.hit).toBe(true);
    const outX = 5 + push.pushX;
    const outZ = 8.5 + push.pushZ;
    expect(pointInPolygonXZ(outX, outZ, SQUARE_BLDG.flat)).toBe(false);
    expect(outZ).toBeGreaterThanOrEqual(10.72);
  });

  it('blocks passing through a rotated STM bus or car OBB', () => {
    const angle = Math.PI / 4; // 45 deg rotated STM bus
    const bus: VehicleCollider = {
      x: 20,
      z: 20,
      fwdX: Math.sin(angle),
      fwdZ: -Math.cos(angle),
      halfW: 1.32,
      halfL: 5.65,
      kind: 'bus',
    };

    // Rider riding directly into side of bus
    const sideX = 20 + Math.cos(angle) * 1.5;
    const sideZ = 20 + Math.sin(angle) * 1.5;
    const res = resolveRiderCollisions(sideX, sideZ, -4, -4, 0.72, [], [bus]);
    expect(res.hitVehicle).toBe('bus');
    // Re-testing after push-out confirms zero remaining overlap
    const verify = resolveCircleOBBCollision(res.x, res.z, 0.72, bus);
    expect(verify.hit).toBe(false);
  });

  it('resolves multi-pass collision cleanly between a building wall and a nearby car', () => {
    const car: VehicleCollider = {
      x: 5,
      z: 13.0,
      fwdX: 1,
      fwdZ: 0,
      halfW: 1.0,
      halfL: 2.22,
      kind: 'car',
    };
    // Gap between building (z=10) and car side (z=12.0) is 2.0m; bike diameter is 1.44m -> fits cleanly at z~11.0!
    const res = resolveRiderCollisions(5, 11.7, 0, 4, 0.72, [SQUARE_BLDG], [car]);
    expect(res.hitVehicle).toBe('car');
    expect(res.z).toBeGreaterThanOrEqual(10.5);
    expect(res.z).toBeLessThanOrEqual(11.35);
    expect(pointInPolygonXZ(res.x, res.z, SQUARE_BLDG.flat)).toBe(false);
  });

  it('computes moving-bumper relVn velocity-frame impulse and matches bumper normal speed', () => {
    // Bus at (20, 20) moving north (-Z) at -8 m/s; front bumper sits at z = 15.0
    const movingBus: VehicleCollider = {
      x: 20,
      z: 20,
      fwdX: 0,
      fwdZ: -1,
      halfW: 1.32,
      halfL: 5.0,
      vx: 0,
      vz: -8,
      kind: 'bus',
    };

    // Rider at (20, 14.5) riding south (+Z) at +3 m/s -> relative closing speed = 11 m/s
    const res = resolveRiderCollisions(20, 14.5, 0, 3, 0.72, [], [movingBus]);
    expect(res.hitVehicle).toBe('bus');
    expect(res.impactSpeed).toBeCloseTo(11, 3);
    // Outward normal is (0, -1), so normal velocity is adjusted to match moving bumper (-8 m/s)
    expect(res.vz).toBeCloseTo(-8, 3);
    expect(res.z).toBeLessThanOrEqual(15.0 - 0.72);
    expect(resolveCircleOBBCollision(res.x, res.z, 0.72, movingBus).hit).toBe(false);
  });

  it('handles snowplow VehicleCollider kind with clean OBB separation and bumper impulse', () => {
    const plow: VehicleCollider = {
      x: 10,
      z: 10,
      fwdX: 1,
      fwdZ: 0,
      halfW: 1.6,
      halfL: 4.5,
      vx: 5.5,
      vz: 0,
      kind: 'snowplow',
    };

    // Rider directly ahead of plow blade (blade front at x = 14.5)
    const res = resolveRiderCollisions(14.9, 10, 0, 0, 0.72, [], [plow]);
    expect(res.hitVehicle).toBe('snowplow');
    expect(res.impactSpeed).toBeCloseTo(5.5, 3);
    expect(res.vx).toBeCloseTo(5.5, 3);
    expect(res.x).toBeGreaterThanOrEqual(14.5 + 0.72);
    expect(resolveCircleOBBCollision(res.x, res.z, 0.72, plow).hit).toBe(false);
  });

  it('reports zero impactSpeed when contacting a receding vehicle (relVn >= 0)', () => {
    // Bus front at z = 15.0, but bus is reversing away in +Z at +6 m/s
    const recedingBus: VehicleCollider = {
      x: 20,
      z: 20,
      fwdX: 0,
      fwdZ: -1,
      halfW: 1.32,
      halfL: 5.0,
      vx: 0,
      vz: 6,
      kind: 'bus',
    };

    // Rider at z = 14.5 moving +2 m/s (slower than receding bus) -> relVn = (2 - 6) * (-1) = +4 >= 0
    const res = resolveRiderCollisions(20, 14.5, 0, 2, 0.72, [], [recedingBus]);
    expect(res.hitVehicle).toBe('bus');
    expect(res.impactSpeed).toBe(0);
    // Rider velocity is preserved rather than artificially slammed backward
    expect(res.vz).toBeCloseTo(2, 4);
    expect(resolveCircleOBBCollision(res.x, res.z, 0.72, recedingBus).hit).toBe(false);
  });

  it('enforces static-building anti-pinch containment so a vehicle can never crush the rider inside a wall', () => {
    // Bus side sits at z = 10.2, leaving only a 0.2m pinch gap against SQUARE_BLDG wall at z = 10.0
    const pinchingBus: VehicleCollider = {
      x: 5,
      z: 11.4,
      fwdX: 1,
      fwdZ: 0,
      halfW: 1.2,
      halfL: 5.0,
      vx: 0,
      vz: -5,
      kind: 'bus',
    };

    const res = resolveRiderCollisions(5, 10.1, 0, -2, 0.72, [SQUARE_BLDG], [pinchingBus]);
    expect(res.hitVehicle).toBe('bus');
    expect(res.hitWall).toBe(true);
    // Final static-building anti-pinch pass guarantees the rider is NEVER inside the building polygon
    expect(pointInPolygonXZ(res.x, res.z, SQUARE_BLDG.flat)).toBe(false);
    expect(res.z).toBeGreaterThanOrEqual(10.72);
  });

  it('handles CCW building footprints (positive signed area) identically for block, slide, and interior ejection', () => {
    const ccwBldg: BuildingCollider = {
      minX: 0,
      maxX: 10,
      minZ: 0,
      maxZ: 10,
      flat: [0, 0, 10, 0, 10, 10, 0, 10], // positive signed area in XZ
    };

    // Head-on block on south face (z = 10)
    const blocked = resolveRiderCollisions(5, 10.3, 0, -5, 0.72, [ccwBldg], []);
    expect(blocked.hitWall).toBe(true);
    expect(blocked.z).toBeGreaterThanOrEqual(10.72);
    expect(Math.hypot(blocked.vx, blocked.vz)).toBeLessThan(0.01);

    // Interior ejection out through nearest wall
    const eject = resolveCirclePolygonCollision(5, 8.8, 0.72, ccwBldg);
    expect(eject.hit).toBe(true);
    expect(8.8 + eject.pushZ).toBeGreaterThanOrEqual(10.72);
    expect(pointInPolygonXZ(5 + eject.pushX, 8.8 + eject.pushZ, ccwBldg.flat)).toBe(false);
  });

  it('handles L-shaped concave building footprints without blocking open courtyard notch', () => {
    // L-shape covering [0,10]x[0,10] minus upper-right notch (5,10]x(5,10]
    const lBldg: BuildingCollider = {
      minX: 0,
      maxX: 10,
      minZ: 0,
      maxZ: 10,
      flat: [0, 0, 10, 0, 10, 5, 5, 5, 5, 10, 0, 10],
    };

    // Point well inside the open notch (x=8, z=8) is outside polygon and > 0.72m from edges
    expect(pointInPolygonXZ(8, 8, lBldg.flat)).toBe(false);
    const clear = resolveCirclePolygonCollision(8, 8, 0.72, lBldg);
    expect(clear.hit).toBe(false);

    // Rider brushing against the inner notch wall at x=5.3, z=7.5 is pushed out into +X courtyard
    const push = resolveCirclePolygonCollision(5.3, 7.5, 0.72, lBldg);
    expect(push.hit).toBe(true);
    expect(5.3 + push.pushX).toBeGreaterThanOrEqual(5.72);
    expect(pointInPolygonXZ(5.3 + push.pushX, 7.5 + push.pushZ, lBldg.flat)).toBe(false);
  });

  it('grazes diagonally around an exterior building corner without penetrating', () => {
    // Approaching corner (10, 10) from outside at (10.35, 10.35) moving (-3, -3)
    const res = resolveRiderCollisions(10.35, 10.35, -3, -3, 0.72, [SQUARE_BLDG], []);
    expect(res.hitWall).toBe(true);
    expect(pointInPolygonXZ(res.x, res.z, SQUARE_BLDG.flat)).toBe(false);
    // Distance from corner vertex (10, 10) >= rider radius 0.72
    expect(Math.hypot(res.x - 10, res.z - 10)).toBeGreaterThanOrEqual(0.72);
  });

  it('ejects a rider centered strictly inside an OBB via the side-nearest or front-nearest face', () => {
    const bus: VehicleCollider = {
      x: 0,
      z: 0,
      fwdX: 0,
      fwdZ: -1, // forward is -Z, right is +X
      halfW: 1.32,
      halfL: 5.0,
      kind: 'bus',
    };

    // Closer to right side (overlapR = 1.32 - 0.5 = 0.82 < overlapF = 5.0 - 1.0 = 4.0)
    const sideEject = resolveCircleOBBCollision(0.5, -1.0, 0.72, bus);
    expect(sideEject.hit).toBe(true);
    expect(sideEject.nx).toBeCloseTo(1, 5);
    expect(sideEject.nz).toBeCloseTo(0, 5);
    expect(0.5 + sideEject.pushX).toBeGreaterThanOrEqual(bus.halfW + 0.72);
    expect(resolveCircleOBBCollision(0.5 + sideEject.pushX, -1.0 + sideEject.pushZ, 0.72, bus).hit).toBe(false);

    // Closer to front bumper (overlapF = 5.0 - 4.8 = 0.2 < overlapR = 1.32 - 0.1 = 1.22)
    const frontEject = resolveCircleOBBCollision(0.1, -4.8, 0.72, bus);
    expect(frontEject.hit).toBe(true);
    expect(frontEject.nx).toBeCloseTo(0, 5);
    expect(frontEject.nz).toBeCloseTo(-1, 5);
    expect(-4.8 + frontEject.pushZ).toBeLessThanOrEqual(-bus.halfL - 0.72);
    expect(resolveCircleOBBCollision(0.1 + frontEject.pushX, -4.8 + frontEject.pushZ, 0.72, bus).hit).toBe(false);
  });

  describe('Lachine Canal colliders & arched bridge deck sampler', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/chunks/manifest.json'), 'utf-8'),
    ) as WorldManifest;

    it('keeps lachine-canal spawn (690.4, 1695.7) clear and blocks/ejects canal water center', () => {
      const canalColliders = buildLachineCanalColliders();
      expect(canalColliders.length).toBeGreaterThanOrEqual(3);

      const spot = MONTREAL_SPOTS.find((s) => s.id === 'lachine-canal')!;
      expect(spot.x).toBeCloseTo(690.4, 1);
      expect(spot.z).toBeCloseTo(1695.7, 1);

      const spawnRes = resolveRiderCollisions(spot.x, spot.z, 3, 2, 0.72, canalColliders, []);
      expect(spawnRes.hitWall).toBe(false);
      expect(spawnRes.x).toBe(spot.x);
      expect(spawnRes.z).toBe(spot.z);

      // Canal water center in Griffintown straightaway (722, 1718) & Peel Basin (1100, 1450)
      for (const [wx, wz] of [
        [722, 1718],
        [445, 1940],
        [1100, 1450],
      ]) {
        const waterRes = resolveRiderCollisions(wx, wz, 0, 0, 0.72, canalColliders, []);
        expect(waterRes.hitWall, `Water (${wx}, ${wz}) should block/eject`).toBe(true);
        const stillInside = canalColliders.some((c) => pointInPolygonXZ(waterRes.x, waterRes.z, c.flat));
        expect(stillInside).toBe(false);
      }

      // Bridge crossing gaps (Passerelle des Seigneurs & Rue Wellington) remain open for crossing
      const wellingtonRes = resolveRiderCollisions(830.6, 1639.0, 0, 0, 0.72, canalColliders, []);
      expect(wellingtonRes.hitWall).toBe(false);
    });

    it('elevates smoothly via sampleLachineBridgeDeckY over Passerelle des Seigneurs (342, 2036)', () => {
      const terrain = new TerrainHeightSampler(manifest.terrain);
      const cx = 342.0;
      const cz = 2036.0;

      // Far away -> returns null
      expect(sampleLachineBridgeDeckY(0, 0, terrain)).toBeNull();

      // At bridge crown (342, 2036): significantly elevated above base terrain (waterY + ~5.3m)
      const baseY = terrain.getHeight(cx, cz);
      const crownY = sampleLachineBridgeDeckY(cx, cz, terrain);
      expect(crownY).not.toBeNull();
      expect(crownY!).toBeGreaterThan(baseY + 4.5);

      // Walk along cross-canal normal from crown outward across span + approach ramp (0m..36m)
      // Canal direction at (342, 2036) is approx toward (445, 1940) -> tangent ~(0.73, -0.68), normal ~(0.68, 0.73)
      const dx = 445 - 342;
      const dz = 1940 - 2036;
      const tLen = Math.hypot(dx, dz);
      const nx = -(dz / tLen);
      const nz = dx / tLen;

      const samples: number[] = [];
      for (let u = 0; u <= 34; u += 2) {
        const y = sampleLachineBridgeDeckY(cx + nx * u, cz + nz * u, terrain);
        if (y !== null) samples.push(y);
      }
      expect(samples.length).toBeGreaterThanOrEqual(12);

      // Monotonically non-increasing from crown down to bank ramp & no sudden jumps > 1.2m per 2m step
      for (let i = 1; i < samples.length; i++) {
        expect(samples[i]).toBeLessThanOrEqual(samples[i - 1] + 0.02);
        expect(samples[i - 1] - samples[i]).toBeLessThan(1.2);
      }
    });
  });
});
