import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pointInPolygonXZ, type BuildingCollider } from '../collision';
import { RidePhysics } from '../engine/RidePhysics';
import {
  buildLachineCanalColliders,
  buildLachineCanalStations,
  LACHINE_CANAL_BRIDGES,
  LACHINE_CANAL_COLLIDERS_BOUNDS,
  sampleLachineBridgeDeckY,
  sampleLachineCanalNearest,
} from '../lachineCanal';
import { TerrainHeightSampler, WATER_THRESHOLD_M } from '../terrainHeight';
import { MONTREAL_SPOTS, type ChunkData, type WorldManifest } from '../types';
import {
  buildChunkBuffers,
  unpackColliders,
  unpackRoads,
  type RoadSegmentIndex,
} from '../workers/chunkBuffers';

const FRAMES_PER_ROUTE = 1200; // 20 seconds @ 60 FPS
const DT_SEC = 1 / 60;

interface CachedChunkPhysics {
  roads: RoadSegmentIndex[];
  colliders: BuildingCollider[];
}

interface RouteTelemetry {
  spotId: string;
  distanceM: number;
  netDisplacementM: number;
  wallHits: number;
  wallHitsRecovered: number;
  maxLockedFrames: number;
  maxStationaryFrames: number;
  vibrationEvents: number;
  canalWaterFalls: number;
  buildingPenetrations: number;
  undergroundFrames: number;
  nonFiniteFrames: number;
  minElevM: number;
  maxElevM: number;
  maxFrameElevStepM: number;
  finalSpeedKmh: number;
}

const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/chunks/manifest.json'), 'utf-8'),
) as WorldManifest;

const availableChunks = new Set(manifest.chunks);
const terrain = new TerrainHeightSampler(manifest.terrain);
const canalStations = buildLachineCanalStations(terrain);
const canalColliders = buildLachineCanalColliders(canalStations);
const chunkCache = new Map<string, CachedChunkPhysics>();

function getChunkPhysics(gx: number, gz: number): CachedChunkPhysics | null {
  const key = `${gx}_${gz}`;
  if (!availableChunks.has(key)) return null;
  let cached = chunkCache.get(key);
  if (!cached) {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), `public/chunks/${key}.json`), 'utf-8'),
    ) as ChunkData;
    const payload = buildChunkBuffers(raw, terrain);
    cached = {
      roads: unpackRoads(payload),
      colliders: unpackColliders(payload),
    };
    chunkCache.set(key, cached);
  }
  return cached;
}

function getChunksWithinMargin(x: number, z: number, margin: number): CachedChunkPhysics[] {
  const cs = manifest.chunkSize;
  const gx = Math.floor(x / cs);
  const gz = Math.floor(z / cs);
  const lx = x - gx * cs;
  const lz = z - gz * cs;

  const dxs = [0];
  if (lx < margin) dxs.push(-1);
  else if (lx > cs - margin) dxs.push(1);

  const dzs = [0];
  if (lz < margin) dzs.push(-1);
  else if (lz > cs - margin) dzs.push(1);

  const out: CachedChunkPhysics[] = [];
  for (let ix = 0; ix < dxs.length; ix++) {
    for (let iz = 0; iz < dzs.length; iz++) {
      const c = getChunkPhysics(gx + dxs[ix], gz + dzs[iz]);
      if (c) out.push(c);
    }
  }
  return out;
}

function getNearbyRoads(x: number, z: number): RoadSegmentIndex[] {
  const chunks = getChunksWithinMargin(x, z, 60);
  const out: RoadSegmentIndex[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const roads = chunks[i].roads;
    for (let j = 0; j < roads.length; j++) out.push(roads[j]);
  }
  return out;
}

function getNearbySolidColliders(x: number, z: number): BuildingCollider[] {
  const chunks = getChunksWithinMargin(x, z, 24);
  const out: BuildingCollider[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const cols = chunks[i].colliders;
    for (let j = 0; j < cols.length; j++) out.push(cols[j]);
  }

  const b = LACHINE_CANAL_COLLIDERS_BOUNDS;
  const canalMargin = 40;
  if (
    x >= b.minX - canalMargin &&
    x <= b.maxX + canalMargin &&
    z >= b.minZ - canalMargin &&
    z <= b.maxZ + canalMargin
  ) {
    for (let i = 0; i < canalColliders.length; i++) {
      const c = canalColliders[i];
      if (
        x + canalMargin >= c.minX &&
        x - canalMargin <= c.maxX &&
        z + canalMargin >= c.minZ &&
        z - canalMargin <= c.maxZ
      ) {
        out.push(c);
      }
    }
  }
  return out;
}

function sampleRiderGroundY(x: number, z: number): number {
  const bridgeY = sampleLachineBridgeDeckY(x, z, terrain, canalStations);
  return bridgeY ?? terrain.getHeight(x, z);
}

function sampleSurfaceGrade(x: number, z: number, headingRad: number): number {
  const bridgeY = sampleLachineBridgeDeckY(x, z, terrain, canalStations);
  if (bridgeY !== null) {
    const fwdX = Math.sin(headingRad);
    const fwdZ = -Math.cos(headingRad);
    const yAhead = sampleRiderGroundY(x + fwdX * 2.5, z + fwdZ * 2.5);
    const yBehind = sampleRiderGroundY(x - fwdX * 2.5, z - fwdZ * 2.5);
    return Math.max(-0.22, Math.min(0.22, (yAhead - yBehind) / 5.0));
  }
  return terrain.getForwardGrade(x, z, headingRad);
}

/**
 * Simulate an automated robot cyclist starting from a Montreal spot for `frames` frames,
 * engaging Cruise + gentle road-aligned steering and automatic wall-hit steer-away recovery.
 */
function runRobotCyclistRoute(
  spotId: string,
  startX: number,
  startZ: number,
  startHeadingDeg: number,
  frames = FRAMES_PER_ROUTE,
  gentleSteerSignBias: 1 | -1 = 1,
): RouteTelemetry {
  const ride = new RidePhysics({
    x: startX,
    z: startZ,
    headingDeg: startHeadingDeg,
    isCruising: true,
  });

  let prevX = startX;
  let prevZ = startZ;
  let prevGroundY = sampleRiderGroundY(startX, startZ);
  let prevDx = 0;
  let prevDz = 0;
  let prevMoveValid = false;

  let distanceM = 0;
  let wallHits = 0;
  let wallHitsRecovered = 0;
  let activeWallHitNeedsRecovery = false;
  let lockedStreak = 0;
  let maxLockedFrames = 0;
  let stationaryStreak = 0;
  let maxStationaryFrames = 0;
  let vibrationEvents = 0;
  let lastImpactFrame = -100;
  let canalWaterFalls = 0;
  let buildingPenetrations = 0;
  let undergroundFrames = 0;
  let nonFiniteFrames = 0;
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  let maxFrameElevStepM = 0;
  let finalSpeedKmh = 0;

  for (let frame = 0; frame < frames; frame++) {
    const st = ride.getState();
    const roads = getNearbyRoads(st.x, st.z);
    const colliders = getNearbySolidColliders(st.x, st.z);
    const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);

    // Gentle robot steering:
    // - If wall-locked, steer smoothly toward the outward wall normal until lock releases.
    // - Otherwise, let Cruise follow the road network with brief gentle lane-check pulses
    //   every ~4 seconds (alternating left/right for 8 frames) so both Cruise autopilot
    //   and manual-steer-in-Cruise grace windows are exercised.
    let manualSteer = 0;

    if (activeWallHitNeedsRecovery) {
      // Check if we've recovered speed after clearing a wall hit
      if (st.speedMs > 1.5) {
        wallHitsRecovered++;
        activeWallHitNeedsRecovery = false;
      }
    }

    // Gentle periodic steering nudge (frames 180..187, 420..427, 660..667, 900..907)
    const phase = frame % 240;
    if (frame >= 120 && phase >= 60 && phase < 68) {
      const cycle = Math.floor(frame / 240);
      const sign = cycle % 2 === 0 ? gentleSteerSignBias : -gentleSteerSignBias;
      manualSteer = sign * 0.22;
    }

    const res = ride.step({
      dt: DT_SEC,
      grade,
      roadsInChunk: roads,
      buildings: colliders,
      manualSteer,
    });

    // If wallLocked or headOnStop occurred, steer away on subsequent frames & re-engage Cruise
    if (res.headOnStop) {
      wallHits++;
      activeWallHitNeedsRecovery = true;
    }
    if (res.wallLocked) {
      lockedStreak++;
      if (lockedStreak > maxLockedFrames) maxLockedFrames = lockedStreak;

      // Turn away from (blockNx, blockNz) using sign of cross(fwd, N) = fwdX*nz - fwdZ*nx
      const fwdX = Math.sin(res.headingRad);
      const fwdZ = -Math.cos(res.headingRad);
      const cross = fwdX * res.blockNz - fwdZ * res.blockNx;
      const turnDir = cross >= 0 ? 1 : -1;
      // Nudge heading via Cruise re-engagement after a brief 4-frame settle or steer input
      if (lockedStreak >= 4) {
        ride.setCruising(true);
      } else {
        ride.step({
          dt: 0,
          grade,
          left: turnDir < 0,
          right: turnDir >= 0,
          buildings: colliders,
        });
      }
    } else {
      lockedStreak = 0;
      if (!ride.getState().isCruising) {
        ride.setCruising(true);
      }
    }

    const terrainY = terrain.getHeight(res.x, res.z);
    const bridgeY = sampleLachineBridgeDeckY(res.x, res.z, terrain, canalStations);
    const groundY = bridgeY ?? terrainY;
    const bikeY = groundY + res.hopY;

    if (
      !Number.isFinite(res.x) ||
      !Number.isFinite(res.z) ||
      !Number.isFinite(res.headingRad) ||
      !Number.isFinite(res.speedMs) ||
      !Number.isFinite(res.steerAngle) ||
      !Number.isFinite(groundY) ||
      !Number.isFinite(grade)
    ) {
      nonFiniteFrames++;
    }

    if (groundY < terrainY - 1e-6 || bikeY < terrainY - 1e-6) {
      undergroundFrames++;
    }
    if (bridgeY === null && terrainY < WATER_THRESHOLD_M) {
      // Fell into St. Lawrence River water
      canalWaterFalls++;
    }

    minElevM = Math.min(minElevM, groundY);
    maxElevM = Math.max(maxElevM, groundY);
    maxFrameElevStepM = Math.max(maxFrameElevStepM, Math.abs(groundY - prevGroundY));

    const dx = res.x - prevX;
    const dz = res.z - prevZ;
    const stepDist = Math.hypot(dx, dz);
    distanceM += stepDist;

    if (res.speedMs < 0.25 && !res.wallLocked) {
      stationaryStreak++;
      if (stationaryStreak > maxStationaryFrames) maxStationaryFrames = stationaryStreak;
    } else {
      stationaryStreak = 0;
    }

    // Vibration detection:
    // 1) Repeated wallImpact spikes within 10 frames
    if (res.wallImpact > 0) {
      if (frame - lastImpactFrame < 10) {
        vibrationEvents++;
      }
      lastImpactFrame = frame;
    }
    // 2) Rapid 150°+ back-and-forth displacement flip while moving > 2mm
    if (stepDist > 0.002 && prevMoveValid) {
      const prevLen = Math.hypot(prevDx, prevDz);
      const dot = (dx * prevDx + dz * prevDz) / (stepDist * prevLen);
      if (dot < -0.866) {
        vibrationEvents++;
      }
    }
    if (stepDist > 0.002) {
      prevDx = dx;
      prevDz = dz;
      prevMoveValid = true;
    } else {
      prevMoveValid = false;
    }

    // Canal water polygon check
    for (let i = 0; i < canalColliders.length; i++) {
      if (pointInPolygonXZ(res.x, res.z, canalColliders[i].flat)) {
        canalWaterFalls++;
        break;
      }
    }

    // Building footprint penetration check (exclude canal colliders checked above)
    const chunksCols = getChunksWithinMargin(res.x, res.z, 24);
    let insideBuilding = false;
    for (let c = 0; c < chunksCols.length && !insideBuilding; c++) {
      const cols = chunksCols[c].colliders;
      for (let k = 0; k < cols.length; k++) {
        if (pointInPolygonXZ(res.x, res.z, cols[k].flat)) {
          insideBuilding = true;
          break;
        }
      }
    }
    if (insideBuilding) {
      buildingPenetrations++;
    }

    prevX = res.x;
    prevZ = res.z;
    prevGroundY = groundY;
    finalSpeedKmh = res.speedKmh;
  }

  // If the robot hit a wall very near frame 1199, give it up to 90 recovery frames to confirm clean recovery
  if (activeWallHitNeedsRecovery) {
    for (let extra = 0; extra < 90; extra++) {
      const st = ride.getState();
      const roads = getNearbyRoads(st.x, st.z);
      const colliders = getNearbySolidColliders(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);
      if (!st.isCruising) ride.setCruising(true);
      const res = ride.step({ dt: DT_SEC, grade, roadsInChunk: roads, buildings: colliders });
      if (res.speedMs > 1.5 && !res.wallLocked) {
        wallHitsRecovered++;
        activeWallHitNeedsRecovery = false;
        break;
      }
    }
  }

  const end = ride.getState();
  return {
    spotId,
    distanceM,
    netDisplacementM: Math.hypot(end.x - startX, end.z - startZ),
    wallHits,
    wallHitsRecovered,
    maxLockedFrames,
    maxStationaryFrames,
    vibrationEvents,
    canalWaterFalls,
    buildingPenetrations,
    undergroundFrames,
    nonFiniteFrames,
    minElevM,
    maxElevM,
    maxFrameElevStepM,
    finalSpeedKmh,
  };
}

describe('Automated Robot-Cyclist QA across all 6 Montreal spots', () => {
  for (const spot of MONTREAL_SPOTS) {
    it(`rides 1200 frames (20s) cleanly from ${spot.id} (${spot.nameEn}) with 0 NaN, 0 stuck/vibration, 0 water falls, and valid elevation`, () => {
      const telemetry = runRobotCyclistRoute(spot.id, spot.x, spot.z, spot.headingDeg);

      // Print concise telemetry for QA reporting
      console.info(
        `[RobotCyclist:${telemetry.spotId}] dist=${telemetry.distanceM.toFixed(1)}m ` +
          `net=${telemetry.netDisplacementM.toFixed(1)}m wallHits=${telemetry.wallHits}/${telemetry.wallHitsRecovered} ` +
          `maxLock=${telemetry.maxLockedFrames}f vibes=${telemetry.vibrationEvents} ` +
          `water=${telemetry.canalWaterFalls} bldg=${telemetry.buildingPenetrations} ` +
          `elev=[${telemetry.minElevM.toFixed(1)},${telemetry.maxElevM.toFixed(1)}]m`,
      );

      expect(telemetry.nonFiniteFrames).toBe(0);
      expect(telemetry.vibrationEvents).toBe(0);
      expect(telemetry.canalWaterFalls).toBe(0);
      expect(telemetry.buildingPenetrations).toBe(0);
      expect(telemetry.undergroundFrames).toBe(0);
      expect(telemetry.maxFrameElevStepM).toBeLessThan(0.5);
      expect(telemetry.wallHitsRecovered).toBe(telemetry.wallHits);
      expect(telemetry.maxLockedFrames).toBeLessThanOrEqual(90);
      expect(telemetry.maxStationaryFrames).toBeLessThan(30);
      expect(telemetry.distanceM).toBeGreaterThan(75);
      expect(telemetry.netDisplacementM).toBeGreaterThan(35);
    });
  }

  it('keeps robot cyclist out of canal water, recovers cleanly from real building & canal wall hits, and elevates smoothly across arched footbridges', () => {
    // 1. Deliberately steer toward the Lachine Canal retaining wall from the north path and verify bounce + 0 jitter
    const canalSpot = MONTREAL_SPOTS.find((s) => s.id === 'lachine-canal')!;
    const ride = new RidePhysics({
      x: canalSpot.x,
      z: canalSpot.z,
      headingDeg: 145, // Aim southeast directly toward the Lachine Canal retaining wall
      isCruising: true,
    });

    let sawCanalBounce = false;
    let canalWaterHits = 0;
    let maxJitterAfterSettle = 0;
    let lastX = canalSpot.x;
    let lastZ = canalSpot.z;
    let lockedFrames = 0;

    for (let f = 0; f < 300; f++) {
      const st = ride.getState();
      const colliders = getNearbySolidColliders(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);
      const res = ride.step({
        dt: DT_SEC,
        grade,
        buildings: colliders,
        accel: f < 240,
      });

      if (res.headOnStop) sawCanalBounce = true;
      if (res.wallLocked) {
        lockedFrames++;
        if (lockedFrames > 30) {
          maxJitterAfterSettle = Math.max(
            maxJitterAfterSettle,
            Math.hypot(res.x - lastX, res.z - lastZ),
          );
        }
      }
      for (let i = 0; i < canalColliders.length; i++) {
        if (pointInPolygonXZ(res.x, res.z, canalColliders[i].flat)) {
          canalWaterHits++;
        }
      }
      lastX = res.x;
      lastZ = res.z;
    }

    expect(sawCanalBounce).toBe(true);
    expect(canalWaterHits).toBe(0);
    expect(maxJitterAfterSettle).toBeLessThan(0.002);

    // 2. Hit the canal retaining wall, then steer away and re-engage Cruise to verify clean recovery
    const steerAway = new RidePhysics({
      x: canalSpot.x,
      z: canalSpot.z,
      headingDeg: 145,
      isCruising: true,
    });
    let canalWallLocked = false;
    for (let f = 0; f < 300; f++) {
      const st = steerAway.getState();
      const colliders = getNearbySolidColliders(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);
      const res = steerAway.step({ dt: DT_SEC, grade, buildings: colliders });
      if (res.wallLocked) {
        canalWallLocked = true;
        break;
      }
    }
    expect(canalWallLocked).toBe(true);
    expect(steerAway.getState().speedMs).toBe(0);

    // Steer left (away from canal wall) until lock clears, then Cruise along the waterfront path
    let canalRecovered = false;
    for (let f = 0; f < 180; f++) {
      const st = steerAway.getState();
      const colliders = getNearbySolidColliders(st.x, st.z);
      const roads = getNearbyRoads(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);
      const res = steerAway.step({
        dt: DT_SEC,
        grade,
        left: !st.isCruising,
        roadsInChunk: roads,
        buildings: colliders,
      });
      if (!res.wallLocked && !st.isCruising) {
        steerAway.setCruising(true);
      }
      if (!res.wallLocked && res.speedMs > 3.0) {
        canalRecovered = true;
      }
      for (let i = 0; i < canalColliders.length; i++) {
        expect(pointInPolygonXZ(res.x, res.z, canalColliders[i].flat)).toBe(false);
      }
    }
    expect(canalRecovered).toBe(true);
    expect(steerAway.getState().speedMs).toBeGreaterThan(3.0);

    // 3. Hit a real Downtown Overture building wall and verify bounce + steer-away recovery
    const dtSpot = MONTREAL_SPOTS.find((s) => s.id === 'downtown')!;
    const bldgRide = new RidePhysics({
      x: dtSpot.x,
      z: dtSpot.z,
      headingDeg: 45, // Aim directly off McGill College Ave into a real downtown building
      isCruising: true,
    });
    let hitRealBuilding = false;
    let bldgWallLockFrames = 0;
    let bldgRecovered = false;
    let bldgNx = 0;
    let bldgNz = 0;

    for (let f = 0; f < 420; f++) {
      const st = bldgRide.getState();
      const colliders = getNearbySolidColliders(st.x, st.z);
      const roads = getNearbyRoads(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);

      let steerLeft = false;
      let steerRight = false;
      if (bldgWallLockFrames > 0) {
        const fwdX = Math.sin(st.headingRad);
        const fwdZ = -Math.cos(st.headingRad);
        const cross = fwdX * bldgNz - fwdZ * bldgNx;
        steerLeft = cross < 0;
        steerRight = cross >= 0;
      }

      const res = bldgRide.step({
        dt: DT_SEC,
        grade,
        left: steerLeft,
        right: steerRight,
        roadsInChunk: roads,
        buildings: colliders,
      });

      if (res.headOnStop) hitRealBuilding = true;
      if (res.wallLocked) {
        bldgWallLockFrames++;
        bldgNx = res.blockNx;
        bldgNz = res.blockNz;
      } else {
        if (bldgWallLockFrames > 0 && !st.isCruising) {
          bldgRide.setCruising(true);
        }
        if (hitRealBuilding && res.speedMs > 2.5) {
          bldgRecovered = true;
        }
      }
    }
    expect(hitRealBuilding).toBe(true);
    expect(bldgRecovered).toBe(true);

    // 4. Cross Passerelle des Seigneurs arched footbridge on bike and verify smooth deck elevation conformance
    const bridge = LACHINE_CANAL_BRIDGES.find((b) => b.id === 'passerelle-seigneurs')!;
    const bridgeFrame = sampleLachineCanalNearest(bridge.x, bridge.z, canalStations);
    const bridgeHeadingDeg = (Math.atan2(bridgeFrame.nx, -bridgeFrame.nz) * 180) / Math.PI;
    const bridgeRide = new RidePhysics({
      x: bridgeFrame.centerX - bridgeFrame.nx * 36,
      z: bridgeFrame.centerZ - bridgeFrame.nz * 36,
      headingDeg: bridgeHeadingDeg,
      isCruising: false,
    });
    let maxDeckElev = -Infinity;
    let minTerrainY = Infinity;
    let bridgeWaterHits = 0;
    for (let f = 0; f < 420; f++) {
      const st = bridgeRide.getState();
      const colliders = getNearbySolidColliders(st.x, st.z);
      const grade = sampleSurfaceGrade(st.x, st.z, st.headingRad);
      const res = bridgeRide.step({ dt: DT_SEC, grade, accel: true, buildings: colliders });
      const ty = terrain.getHeight(res.x, res.z);
      const gy = sampleRiderGroundY(res.x, res.z);
      expect(gy).toBeGreaterThanOrEqual(ty - 1e-6);
      maxDeckElev = Math.max(maxDeckElev, gy);
      minTerrainY = Math.min(minTerrainY, ty);
      for (let i = 0; i < canalColliders.length; i++) {
        if (pointInPolygonXZ(res.x, res.z, canalColliders[i].flat)) {
          bridgeWaterHits++;
        }
      }
    }
    console.info(
      `[RobotCyclist:recovery+bridge] canalBounce=${sawCanalBounce} canalRecovered=${canalRecovered} ` +
        `bldgHit=${hitRealBuilding} bldgRecovered=${bldgRecovered} ` +
        `bridgeElev=${maxDeckElev.toFixed(1)}m (bank=${minTerrainY.toFixed(1)}m) water=${bridgeWaterHits}`,
    );
    expect(bridgeWaterHits).toBe(0);
    expect(maxDeckElev).toBeGreaterThan(minTerrainY + 4.0);
  });
});
