import * as THREE from 'three';
import type { LiveBixiDock, MetroEntrance } from './types';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import type { VehicleCollider } from './collision';
import {
  RoadGraph,
  computeLaneOffset,
  computeTurnSetback,
  type NextEdgeChoice,
  type RoadEdge,
  type RoadSegmentLike,
  type TurnArc,
} from './traffic/RoadGraph';
import {
  VehicleModelLibrary,
  type VehicleInstance,
  type VehicleKind,
} from './traffic/VehicleModels';
import type { SignalQuery } from './traffic/TrafficSignals';
import type { BusStopEntry, BusStopIndex } from './streetFurniture';
import { Y_OFF_ROAD } from './workers/chunkBuffers';

export type { SignalQuery, BusStopEntry, BusStopIndex };

const LINE_HEX: Record<string, number> = {
  green: 0x009e49,
  orange: 0xf08122,
  yellow: 0xf5cc00,
  blue: 0x0088d6,
};

export interface TrafficEnvState {
  snowFactor: number;
  isSnowing?: boolean;
  isNight?: boolean;
}

interface TrafficAgent extends VehicleCollider {
  id: number;
  vehicle: VehicleInstance;
  edge: RoadEdge;
  /** Parametric edge position t in [0, 1] */
  t: number;
  dir: 1 | -1;
  laneOffset: number;
  prevLaneOffset: number;
  laneBlendDist: number;
  plannedNext: NextEdgeChoice | null;
  turn: TurnArc | null;
  arcS: number;
  vCruise: number;
  curSpeedMs: number;
  accelMs2: number;
  isBraking: boolean;
  brakeHoldSec: number;
  stopPauseSec: number;
  stopCooldownSec: number;
  atStopSign: boolean;
  busDwellSec: number;
  busDwellTargetSec: number;
  activeStopKey: string | null;
  stopCooldowns: Map<string, number>;
  beaconPhaseOffset: number;
  vx: number;
  vz: number;
}

export interface UpcomingBusStopMatch {
  stop: BusStopEntry;
  along: number;
  lat: number;
}

const TARGET_TRAFFIC_COUNT = 22;
const TARGET_BUS_COUNT = 6;
const MAX_POLICE_COUNT = 1;
const EVICT_RADIUS_M = 260;
const PLOW_SPAWN_THRESHOLD = 0.4;
const PLOW_DESPAWN_THRESHOLD = 0.3;
const PLOW_HYSTERESIS_DESPAWN_DIST_M = 140;
const STRAIGHT_DOT_THRESHOLD = 0.9995;
const LANE_BLEND_SPAN_M = 8.0;
const BUS_STOP_DETECT_DIST_M = 30;
const BUS_STOP_DWELL_MIN_SEC = 8;
const BUS_STOP_DWELL_MAX_SEC = 20;
const BUS_STOP_COOLDOWN_SEC = 40;
const BUS_STOP_HAZARD_HZ = 1.6;
const BUS_STOP_DECEL_MS2 = 1.4;

/**
 * Pure helper to locate the nearest active right-hand STM bus stop 0–30 m ahead of a bus's nose
 * matching its travel direction and not on cooldown.
 */
export function findUpcomingBusStop(
  x: number,
  z: number,
  fwdX: number,
  fwdZ: number,
  halfL: number,
  busStops: BusStopIndex,
  cooldowns: ReadonlyMap<string, number>,
  nowSec: number,
): UpcomingBusStopMatch | null {
  if (busStops.length === 0) return null;
  const noseX = x + fwdX * halfL;
  const noseZ = z + fwdZ * halfL;
  const rightX = -fwdZ;
  const rightZ = fwdX;
  let best: UpcomingBusStopMatch | null = null;

  for (let i = 0; i < busStops.length; i++) {
    const stop = busStops[i];
    const expiry = cooldowns.get(stop.segId);
    if (expiry !== undefined && expiry > nowSec) continue;

    // Must match bus travel direction
    if (fwdX * stop.dirX + fwdZ * stop.dirZ <= 0.75) continue;

    const sdx = stop.x - noseX;
    const sdz = stop.z - noseZ;
    const along = sdx * fwdX + sdz * fwdZ;
    if (along < -1.5 || along > BUS_STOP_DETECT_DIST_M) continue;

    const lat = sdx * rightX + sdz * rightZ;
    // Right-hand side of travel direction only (curb shelter sits ~4–9m right of lane centerline)
    if (lat <= 0 || lat > 12) continue;

    if (!best || along < best.along) {
      best = { stop, along, lat };
    }
  }
  return best;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeEnv(
  snowOrEnv: number | TrafficEnvState | undefined,
  fallbackSnow: number,
  fallbackIsSnowing: boolean,
  fallbackIsNight: boolean,
): TrafficEnvState {
  if (snowOrEnv === undefined) {
    return {
      snowFactor: fallbackSnow,
      isSnowing: fallbackIsSnowing,
      isNight: fallbackIsNight,
    };
  }
  if (typeof snowOrEnv === 'number') {
    const sf = clamp(Number.isFinite(snowOrEnv) ? snowOrEnv : 0, 0, 1);
    return {
      snowFactor: sf,
      isSnowing: sf > 0.25,
      isNight: fallbackIsNight,
    };
  }
  const sf = clamp(Number.isFinite(snowOrEnv.snowFactor) ? snowOrEnv.snowFactor : 0, 0, 1);
  return {
    snowFactor: sf,
    isSnowing: snowOrEnv.isSnowing ?? sf > 0.25,
    isNight: snowOrEnv.isNight ?? fallbackIsNight,
  };
}

function computeRoadsFingerprint(roads: readonly RoadSegmentLike[]): string {
  const n = roads.length;
  if (n === 0) return '0';
  const a = roads[0];
  const m = roads[n >> 1];
  const z = roads[n - 1];
  return `${n}|${a.x1.toFixed(1)},${a.z1.toFixed(1)}|${m.x1.toFixed(1)},${m.z1.toFixed(1)}|${z.x2.toFixed(1)},${z.z2.toFixed(1)}`;
}

/**
 * Physical 3D street-level Montreal landmarks & lively connected-road traffic around the rider:
 *  - Live BIXI docks with red classic & sky-blue e-bikes parked in slots
 *  - Iconic Montreal STM Metro modernist glass édicules with blue globe totems
 *  - Connected RoadGraph street traffic with sculpted 4-wheel Montreal vehicles (STM Nova Bus LFS,
 *    BONJOUR taxis, delivery vans, sedans/SUVs, and winter snowplows), IDM-lite car following,
 *    smooth Bézier intersection turns, axle-sampled terrain pitch, and crimson brake lights.
 */
export class CityPropsManager {
  readonly bixiGroup = new THREE.Group();
  readonly metroGroup = new THREE.Group();
  readonly trafficGroup = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly roadGraph = new RoadGraph();
  private readonly vehicleLibrary = new VehicleModelLibrary();

  private metroDisposables: { dispose: () => void }[] = [];
  private trafficAgents: TrafficAgent[] = [];
  private parkedCars: THREE.Group[] = [];
  private lastParkedSyncPos = { x: 1e9, z: 1e9 };
  private nextAgentId = 1;
  private variantCounter = 0;

  private roadsFingerprint = '';
  private currentSnowFactor = 0;
  private currentIsSnowing = false;
  private currentIsNight = false;
  private currentSignalQuery: SignalQuery | undefined;
  private busStops: BusStopIndex = [];
  private beaconClock = 0;

  private lastRiderX: number | undefined;
  private lastRiderZ: number | undefined;
  private riderVx = 0;
  private riderVz = 0;

  constructor(terrain: TerrainSampler, busStops?: BusStopIndex) {
    this.terrain = terrain;
    if (busStops) this.busStops = busStops;
  }

  /**
   * Update the active STM bus stop index used by circulating buses.
   */
  setBusStops(busStops: BusStopIndex): void {
    this.busStops = busStops;
  }

  /**
   * Expose live traffic and road-graph telemetry for QA/diagnostics.
   */
  getTrafficStats(): { buses: number; dwelling: number; nodes: number; deadEnds: number } {
    let buses = 0;
    let dwelling = 0;
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const a = this.trafficAgents[i];
      if (a.kind === 'bus') {
        buses++;
        if (a.busDwellTargetSec > 0) dwelling++;
      }
    }
    return {
      buses,
      dwelling,
      nodes: this.roadGraph.nodes.length,
      deadEnds: this.roadGraph.getDeadEndCount(),
    };
  }

  private disposeMetroResources(): void {
    for (let i = 0; i < this.metroDisposables.length; i++) {
      this.metroDisposables[i].dispose();
    }
    this.metroDisposables = [];
    this.metroGroup.clear();
  }

  private disposeBixiResources(): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    for (const child of this.bixiGroup.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.dispose();
      }
      if (child instanceof THREE.Mesh) {
        if (child.geometry && !disposedGeos.has(child.geometry)) {
          disposedGeos.add(child.geometry);
          child.geometry.dispose();
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      }
    }
    this.bixiGroup.clear();
  }

  buildMetroEntrances(entrances: MetroEntrance[]): void {
    this.disposeMetroResources();
    if (entrances.length === 0) return;

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.15,
      metalness: 0.25,
      transparent: true,
      opacity: 0.68,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x2c333d,
      roughness: 0.65,
      metalness: 0.2,
    });
    const stmBlueMat = new THREE.MeshStandardMaterial({
      color: 0x009ee0,
      roughness: 0.28,
      metalness: 0.1,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.4,
      metalness: 0.6,
    });

    const roofGeo = new THREE.BoxGeometry(8.5, 0.45, 5.2);
    const glassGeo = new THREE.BoxGeometry(7.2, 3.4, 4.0);
    const postGeo = new THREE.CylinderGeometry(0.14, 0.14, 5.6, 8);
    const globeGeo = new THREE.SphereGeometry(0.52, 12, 10);
    const dotGeo = new THREE.SphereGeometry(0.24, 8, 8);

    const lineDotMats = new Map<string, THREE.MeshBasicMaterial>();
    const getLineDotMat = (line: string): THREE.MeshBasicMaterial => {
      let mat = lineDotMats.get(line);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({ color: LINE_HEX[line] ?? 0x009ee0 });
        lineDotMats.set(line, mat);
        this.metroDisposables.push(mat);
      }
      return mat;
    };

    this.metroDisposables.push(
      glassMat,
      roofMat,
      stmBlueMat,
      postMat,
      roofGeo,
      glassGeo,
      postGeo,
      globeGeo,
      dotGeo,
    );

    for (const ent of entrances) {
      const y = this.terrain.getHeight(ent.x, ent.z);
      const grp = new THREE.Group();
      grp.position.set(ent.x, y, ent.z);

      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.y = 1.7;
      glass.castShadow = true;
      grp.add(glass);

      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = 3.55;
      roof.castShadow = true;
      grp.add(roof);

      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(4.8, 2.8, 2.2);
      grp.add(post);

      const globe = new THREE.Mesh(globeGeo, stmBlueMat);
      globe.position.set(4.8, 5.85, 2.2);
      grp.add(globe);

      ent.lines.forEach((l, idx) => {
        const dot = new THREE.Mesh(dotGeo, getLineDotMat(l));
        dot.position.set(4.8 + (idx - (ent.lines.length - 1) * 0.5) * 0.6, 4.9, 2.2);
        grp.add(dot);
      });

      this.metroGroup.add(grp);
    }
  }

  updateLiveBixiDocks(docks: LiveBixiDock[]): void {
    this.disposeBixiResources();
    if (docks.length === 0) return;

    const kioskGeo = new THREE.BoxGeometry(0.65, 2.25, 0.45);
    const capGeo = new THREE.BoxGeometry(0.7, 0.34, 0.5);
    const railGeo = new THREE.BoxGeometry(10.5, 0.16, 0.55);
    const bikeGeo = new THREE.BoxGeometry(0.22, 0.92, 1.45);

    const kioskMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd92d38, roughness: 0.35 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.5 });
    const classicMat = new THREE.MeshStandardMaterial({ color: 0xd92d38, roughness: 0.35 });
    const ebikeMat = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: 0.3 });

    const kiosks = new THREE.InstancedMesh(kioskGeo, kioskMat, docks.length);
    const caps = new THREE.InstancedMesh(capGeo, capMat, docks.length);
    const rails = new THREE.InstancedMesh(railGeo, railMat, docks.length);
    kiosks.castShadow = true;

    let classicTotal = 0;
    let ebikeTotal = 0;
    for (const d of docks) {
      classicTotal += Math.min(8, d.classicBikesAvailable);
      ebikeTotal += Math.min(6, d.ebikesAvailable);
    }

    const classicBikes = new THREE.InstancedMesh(bikeGeo, classicMat, Math.max(1, classicTotal));
    const ebikes = new THREE.InstancedMesh(bikeGeo, ebikeMat, Math.max(1, ebikeTotal));
    classicBikes.count = classicTotal;
    ebikes.count = ebikeTotal;

    const dummy = new THREE.Object3D();
    let ci = 0;
    let ei = 0;

    docks.forEach((d, i) => {
      const y = this.terrain.getHeight(d.x, d.z);

      dummy.position.set(d.x - 5.6, y + 1.12, d.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      kiosks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(d.x - 5.6, y + 2.38, d.z);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);

      dummy.position.set(d.x, y + 0.14, d.z);
      dummy.updateMatrix();
      rails.setMatrixAt(i, dummy.matrix);

      const cCount = Math.min(8, d.classicBikesAvailable);
      const eCount = Math.min(6, d.ebikesAvailable);
      let slot = 0;
      for (let k = 0; k < cCount; k++) {
        dummy.position.set(d.x - 4.4 + slot * 0.88, y + 0.54, d.z + 0.35);
        dummy.updateMatrix();
        classicBikes.setMatrixAt(ci++, dummy.matrix);
        slot++;
      }
      for (let k = 0; k < eCount; k++) {
        dummy.position.set(d.x - 4.4 + slot * 0.88, y + 0.54, d.z + 0.35);
        dummy.updateMatrix();
        ebikes.setMatrixAt(ei++, dummy.matrix);
        slot++;
      }
    });

    kiosks.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    rails.instanceMatrix.needsUpdate = true;
    classicBikes.instanceMatrix.needsUpdate = true;
    ebikes.instanceMatrix.needsUpdate = true;

    this.bixiGroup.add(kiosks, caps, rails);
    if (classicTotal > 0) {
      this.bixiGroup.add(classicBikes);
    } else {
      classicBikes.dispose();
      classicMat.dispose();
    }
    if (ebikeTotal > 0) {
      this.bixiGroup.add(ebikes);
    } else {
      ebikes.dispose();
      ebikeMat.dispose();
    }
    if (classicTotal === 0 && ebikeTotal === 0) {
      bikeGeo.dispose();
    }
  }

  private removeAgentAt(index: number): void {
    const a = this.trafficAgents[index];
    this.trafficGroup.remove(a.vehicle.group);
    this.trafficAgents.splice(index, 1);
  }

  private computeTargetSnowplows(snowFactor: number): number | null {
    if (snowFactor > PLOW_SPAWN_THRESHOLD) {
      return clamp(Math.round((snowFactor - PLOW_SPAWN_THRESHOLD) * 5), 1, 3);
    }
    if (snowFactor < PLOW_DESPAWN_THRESHOLD) {
      return 0;
    }
    // Inside [0.3, 0.4] hysteresis band: maintain existing snowplow count
    return null;
  }

  private countKind(kind: VehicleKind): number {
    let n = 0;
    for (let i = 0; i < this.trafficAgents.length; i++) {
      if (this.trafficAgents[i].kind === kind) n++;
    }
    return n;
  }

  private pickCruiseSpeed(kind: VehicleKind): number {
    switch (kind) {
      case 'bus':
        return 7.2;
      case 'snowplow':
        return 6.2;
      case 'police':
        return 8.4 + Math.random() * 1.8;
      case 'van':
        return 9.2;
      case 'taxi':
        return 9.6 + Math.random() * 2.2;
      case 'car':
      default:
        return 8.8 + Math.random() * 3.4;
    }
  }

  private isSpawnClear(
    x: number,
    z: number,
    halfL: number,
    halfW: number,
    riderX: number,
    riderZ: number,
  ): boolean {
    if (Math.hypot(x - riderX, z - riderZ) < 16) return false;
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const other = this.trafficAgents[i];
      const minClear = halfL + other.halfL + 4.0;
      const dist = Math.hypot(x - other.x, z - other.z);
      if (dist < minClear && dist < halfL + other.halfL + halfW + other.halfW + 3.0) {
        return false;
      }
    }
    return true;
  }

  private applyVehicleTransform(a: TrafficAgent): void {
    const sampleOff = a.halfL * 0.65;
    const yFront = this.terrain.getHeight(a.x + a.fwdX * sampleOff, a.z + a.fwdZ * sampleOff);
    const yRear = this.terrain.getHeight(a.x - a.fwdX * sampleOff, a.z - a.fwdZ * sampleOff);
    const py = 0.5 * (yFront + yRear) + Y_OFF_ROAD;
    const pitch = clamp(Math.atan2(yFront - yRear, 2 * sampleOff), -0.35, 0.35);
    const yaw = Math.atan2(-a.fwdX, -a.fwdZ);
    a.vehicle.group.position.set(a.x, py, a.z);
    a.vehicle.group.rotation.set(pitch, yaw, 0);
  }

  private spawnVehicle(kind: VehicleKind, riderX: number, riderZ: number): boolean {
    const isHeavy = kind === 'bus' || kind === 'snowplow';
    const isBus = kind === 'bus';
    const spawn = this.roadGraph.pickRandomSpawn(riderX, riderZ, 16, 210, {
      preferArterial: isHeavy,
      maxKind: isBus ? 1 : undefined,
      strictMaxKind: isBus,
      excludeOldMontreal: isBus,
      minWidthM: kind === 'snowplow' ? 7.5 : isBus ? 8.5 : 0,
    });
    if (!spawn) return false;

    const variant = this.variantCounter++;
    const approxHalfW = kind === 'bus' ? 1.32 : kind === 'snowplow' ? 1.38 : kind === 'van' ? 1.08 : 1.0;
    const approxHalfL = kind === 'bus' ? 5.65 : kind === 'snowplow' ? 3.85 : kind === 'van' ? 2.66 : 2.38;
    const laneOffset = computeLaneOffset(spawn.edge.widthM, approxHalfW);
    const pose = this.roadGraph.samplePosition(spawn.edge, spawn.t, spawn.dir, laneOffset);

    if (!this.isSpawnClear(pose.x, pose.z, approxHalfL, approxHalfW, riderX, riderZ)) {
      return false;
    }

    const vehicle = this.vehicleLibrary.createVehicle(kind, variant);
    const exactLaneOffset = computeLaneOffset(spawn.edge.widthM, vehicle.halfW);
    const exactPose = this.roadGraph.samplePosition(spawn.edge, spawn.t, spawn.dir, exactLaneOffset);
    const vCruise = this.pickCruiseSpeed(kind);
    const snowScale = kind === 'snowplow' ? 1 : 1 - 0.28 * this.currentSnowFactor;
    const initialSpeed = vCruise * snowScale * 0.75;

    const agent: TrafficAgent = {
      id: this.nextAgentId++,
      vehicle,
      edge: spawn.edge,
      t: spawn.t,
      dir: spawn.dir,
      laneOffset: exactLaneOffset,
      prevLaneOffset: exactLaneOffset,
      laneBlendDist: LANE_BLEND_SPAN_M,
      plannedNext: null,
      turn: null,
      arcS: 0,
      vCruise,
      curSpeedMs: initialSpeed,
      accelMs2: 0,
      isBraking: false,
      brakeHoldSec: 0,
      stopPauseSec: 0,
      stopCooldownSec: 0,
      atStopSign: false,
      busDwellSec: 0,
      busDwellTargetSec: 0,
      activeStopKey: null,
      stopCooldowns: new Map<string, number>(),
      beaconPhaseOffset: Math.random(),
      kind,
      halfW: vehicle.halfW,
      halfL: vehicle.halfL,
      x: exactPose.x,
      z: exactPose.z,
      fwdX: exactPose.fwdX,
      fwdZ: exactPose.fwdZ,
      vx: exactPose.fwdX * initialSpeed,
      vz: exactPose.fwdZ * initialSpeed,
    };

    this.applyVehicleTransform(agent);
    this.trafficGroup.add(vehicle.group);
    this.trafficAgents.push(agent);
    return true;
  }

  private pickNextStandardKind(): VehicleKind {
    const slot = this.trafficAgents.length + this.variantCounter;
    const busCount = this.countKind('bus');
    const policeCount = this.countKind('police');
    if (busCount < TARGET_BUS_COUNT) return 'bus';
    if (policeCount < MAX_POLICE_COUNT) return 'police';
    if (slot % 4 === 1) return 'taxi';
    if (slot % 4 === 2) return 'van';
    return 'car';
  }

  private clearParkedCars(): void {
    for (let i = 0; i < this.parkedCars.length; i++) {
      this.trafficGroup.remove(this.parkedCars[i]);
    }
    this.parkedCars = [];
  }

  /**
   * Populate neatly road-tangent-aligned curb-parked cars along wide streets near the rider.
   * Skips intersections, narrow bike paths, and rider spawn clearance to prevent crooked clips.
   */
  private syncParkedCars(allRoads: RoadSegmentIndex[], riderX: number, riderZ: number): void {
    if (Math.hypot(riderX - this.lastParkedSyncPos.x, riderZ - this.lastParkedSyncPos.z) < 75) {
      return;
    }
    this.lastParkedSyncPos = { x: riderX, z: riderZ };
    this.clearParkedCars();

    const maxParked = 36;
    const placed: Array<[number, number]> = [];
    let seed = 0;
    let carModelSeq = 0;

    for (let r = 0; r < allRoads.length && this.parkedCars.length < maxParked; r++) {
      const road = allRoads[r];
      // Only park along regular city streets >= 8.2m wide (never on alleys or bike paths)
      if (road.kind >= 3 || road.widthM < 8.2) continue;
      const ax = road.x1;
      const az = road.z1;
      const bx = road.x2;
      const bz = road.z2;
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 28) continue;

      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const dist = Math.hypot(mx - riderX, mz - riderZ);
      if (dist > 280 || dist < 14) continue;

      const tx = (bx - ax) / segLen;
      const tz = (bz - az) / segLen;
      const nx = -tz;
      const nz = tx;
      const laneOff = road.widthM * 0.5 - 1.15;
      const side = seed % 2 === 0 ? 1 : -1;

      const slots = segLen > 56 ? [0.32, 0.68] : [0.5];
      for (const u of slots) {
        if (this.parkedCars.length >= maxParked) break;
        const px = ax + (bx - ax) * u + nx * laneOff * side;
        const pz = az + (bz - az) * u + nz * laneOff * side;
        // Ensure cars don't overlap each other or active traffic
        let blocked = false;
        for (let j = 0; j < placed.length; j++) {
          if (Math.hypot(px - placed[j][0], pz - placed[j][1]) < 9.5) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        placed.push([px, pz]);

        const isTaxi = seed > 0 && seed % 9 === 0;
        const v = this.vehicleLibrary.createVehicle(isTaxi ? 'taxi' : 'car', isTaxi ? seed : carModelSeq++);
        v.setBraking(false);
        const fwdX = tx * side;
        const fwdZ = tz * side;
        const py = this.terrain.getHeight(px, pz) + Y_OFF_ROAD;
        const yF = this.terrain.getHeight(px + fwdX * 1.4, pz + fwdZ * 1.4);
        const yR = this.terrain.getHeight(px - fwdX * 1.4, pz - fwdZ * 1.4);
        const pitch = clamp(Math.atan2(yF - yR, 2.8), -0.25, 0.25);
        const yaw = Math.atan2(-fwdX, -fwdZ);
        v.group.position.set(px, py, pz);
        v.group.rotation.set(pitch, yaw, 0);
        this.trafficGroup.add(v.group);
        this.parkedCars.push(v.group);
        seed++;
      }
    }
  }

  private rebalanceSnowplows(riderX: number, riderZ: number): void {
    const targetPlows = this.computeTargetSnowplows(this.currentSnowFactor);
    if (targetPlows === null) return;

    if (targetPlows === 0) {
      // Hysteresis despawn: only remove snowplows once out of immediate foreground view
      for (let i = this.trafficAgents.length - 1; i >= 0; i--) {
        const a = this.trafficAgents[i];
        if (a.kind !== 'snowplow') continue;
        if (Math.hypot(a.x - riderX, a.z - riderZ) > PLOW_HYSTERESIS_DESPAWN_DIST_M) {
          this.removeAgentAt(i);
        }
      }
      return;
    }

    let activePlows = this.countKind('snowplow');
    let attempts = 0;
    while (activePlows < targetPlows && attempts++ < 12) {
      // If fleet is full, evict the farthest regular car so snowplows backfill promptly
      if (this.trafficAgents.length >= TARGET_TRAFFIC_COUNT) {
        let farthestCarIdx = -1;
        let farthestDist = -1;
        for (let i = 0; i < this.trafficAgents.length; i++) {
          const a = this.trafficAgents[i];
          if (a.kind !== 'car') continue;
          const d = Math.hypot(a.x - riderX, a.z - riderZ);
          if (d > farthestDist) {
            farthestDist = d;
            farthestCarIdx = i;
          }
        }
        if (farthestCarIdx >= 0) {
          this.removeAgentAt(farthestCarIdx);
        }
      }
      if (this.spawnVehicle('snowplow', riderX, riderZ)) {
        activePlows++;
      }
    }
  }

  /**
   * Keep ~22 sculpted Montreal vehicles (STM buses, Montreal BONJOUR taxis, vans, sedans/SUVs,
   * and winter snowplows when `snowFactor > 0.4`) circulating on the connected RoadGraph around the rider.
   */
  syncTraffic(
    allRoads: RoadSegmentIndex[],
    riderX: number,
    riderZ: number,
    snowFactor?: number | TrafficEnvState,
    signalQuery?: SignalQuery,
  ): void {
    if (signalQuery !== undefined) {
      this.currentSignalQuery = signalQuery;
    }
    const env = normalizeEnv(
      snowFactor,
      this.currentSnowFactor,
      this.currentIsSnowing,
      this.currentIsNight,
    );
    this.currentSnowFactor = env.snowFactor;
    this.currentIsSnowing = env.isSnowing ?? false;
    this.currentIsNight = env.isNight ?? false;
    this.vehicleLibrary.setEnvLighting(this.currentIsNight, this.currentIsSnowing);

    if (allRoads.length === 0) return;

    this.syncParkedCars(allRoads, riderX, riderZ);

    // Rebuild RoadGraph only when loaded chunks/roads actually change
    const fp = computeRoadsFingerprint(allRoads);
    if (fp !== this.roadsFingerprint) {
      this.roadsFingerprint = fp;
      this.roadGraph.build(allRoads);

      // Remap surviving agents smoothly onto the rebuilt graph by geometric projection
      // (never reuse stale edge/t after T-junction splits or chunk-boundary snaps!)
      for (let i = this.trafficAgents.length - 1; i >= 0; i--) {
        const a = this.trafficAgents[i];
        a.plannedNext = null;
        if (Math.hypot(a.x - riderX, a.z - riderZ) > EVICT_RADIUS_M) {
          this.removeAgentAt(i);
          continue;
        }

        // Preserve active Bézier turns when their exit point still lands on a matching rebuilt edge
        if (a.turn) {
          const nearestNext = this.roadGraph.findNearestEdge(
            a.turn.p2x,
            a.turn.p2z,
            a.turn.outDirX,
            a.turn.outDirZ,
            12,
          );
          if (nearestNext) {
            const nextLane = computeLaneOffset(nearestNext.edge.widthM, a.halfW);
            const exitPose = this.roadGraph.samplePosition(
              nearestNext.edge,
              nearestNext.t,
              nearestNext.dir,
              nextLane,
            );
            const nextDot =
              a.turn.outDirX * (nearestNext.edge.dx * nearestNext.dir) +
              a.turn.outDirZ * (nearestNext.edge.dz * nearestNext.dir);
            if (nextDot >= 0 && Math.hypot(exitPose.x - a.turn.p2x, exitPose.z - a.turn.p2z) <= 3.0) {
              const nearestCur = this.roadGraph.findNearestEdge(a.x, a.z, a.fwdX, a.fwdZ, 12);
              a.edge = nearestCur ? nearestCur.edge : nearestNext.edge;
              a.turn.nextEdge = nearestNext.edge;
              a.turn.nextDir = nearestNext.dir;
              a.turn.nextStartS =
                nearestNext.dir === 1
                  ? nearestNext.t * nearestNext.edge.length
                  : (1 - nearestNext.t) * nearestNext.edge.length;
              a.turn.nextLaneOffset = nextLane;
              continue;
            }
          }
          a.turn = null;
          a.arcS = 0;
        }

        const prevFwdX = a.fwdX;
        const prevFwdZ = a.fwdZ;
        const nearest = this.roadGraph.findNearestEdge(a.x, a.z, prevFwdX, prevFwdZ, 12);
        if (nearest) {
          const newEdge = nearest.edge;
          // Preserve travel direction strictly so vehicles never flip on two-way streets after rebuild
          const alignedDot =
            prevFwdX * (newEdge.dx * nearest.dir) + prevFwdZ * (newEdge.dz * nearest.dir);
          const newDir: 1 | -1 = alignedDot >= 0 ? nearest.dir : nearest.dir === 1 ? -1 : 1;
          const newT = nearest.t;
          const targetLane = computeLaneOffset(newEdge.widthM, a.halfW);

          // Blend smoothly from the vehicle's actual lateral offset on the rebuilt centerline
          // so minor chunk-boundary snaps never cause a single-frame sideways jump
          const cx = newEdge.x1 + (newEdge.x2 - newEdge.x1) * newT;
          const cz = newEdge.z1 + (newEdge.z2 - newEdge.z1) * newT;
          const fwdX = newEdge.dx * newDir;
          const fwdZ = newEdge.dz * newDir;
          const rightX = -fwdZ;
          const rightZ = fwdX;
          const curLateral = (a.x - cx) * rightX + (a.z - cz) * rightZ;

          a.edge = newEdge;
          a.t = newT;
          a.dir = newDir;
          a.fwdX = fwdX;
          a.fwdZ = fwdZ;
          a.laneOffset = targetLane;
          if (Math.abs(curLateral - targetLane) > 0.05) {
            a.prevLaneOffset = curLateral;
            a.laneBlendDist = 0;
          } else {
            a.prevLaneOffset = targetLane;
            a.laneBlendDist = LANE_BLEND_SPAN_M;
          }

          // If a newly inserted T-junction split lands inside the turn setback ahead of the agent,
          // lock onto the straight-through continuation so it glides across without snapping into a turn
          const remaining = newDir === 1 ? (1 - newT) * newEdge.length : newT * newEdge.length;
          if (remaining <= computeTurnSetback(newEdge, targetLane)) {
            const nodeId = newDir === 1 ? newEdge.endNode : newEdge.startNode;
            const node = this.roadGraph.nodes[nodeId];
            if (node && node.edges.length > 1) {
              let bestStraight: NextEdgeChoice | null = null;
              for (let ei = 0; ei < node.edges.length; ei++) {
                const eid = node.edges[ei];
                if (eid === newEdge.id) continue;
                const cand = this.roadGraph.edges[eid];
                if (!cand) continue;
                const candDir: 1 | -1 = cand.startNode === nodeId ? 1 : -1;
                const dot = fwdX * (cand.dx * candDir) + fwdZ * (cand.dz * candDir);
                if (dot > STRAIGHT_DOT_THRESHOLD && (!bestStraight || dot > bestStraight.dot)) {
                  bestStraight = {
                    edge: cand,
                    dir: candDir,
                    startT: candDir === 1 ? 0 : 1,
                    dot,
                    nodeId,
                  };
                }
              }
              a.plannedNext = bestStraight;
            }
          }
        } else {
          this.removeAgentAt(i);
        }
      }
    }

    if (this.roadGraph.edges.length === 0) return;

    // Evict vehicles that have wandered beyond active horizon
    for (let i = this.trafficAgents.length - 1; i >= 0; i--) {
      const a = this.trafficAgents[i];
      if (Math.hypot(a.x - riderX, a.z - riderZ) > EVICT_RADIUS_M) {
        this.removeAgentAt(i);
      }
    }

    // Enforce seasonal snowplow quota with hysteresis
    this.rebalanceSnowplows(riderX, riderZ);

    // Top up remaining Montreal fleet slots
    let guard = 0;
    while (this.trafficAgents.length < TARGET_TRAFFIC_COUNT && guard++ < 56) {
      const kind = this.pickNextStandardKind();
      this.spawnVehicle(kind, riderX, riderZ);
    }
  }

  getVehicleColliders(): VehicleCollider[] {
    return this.trafficAgents;
  }

  stepTraffic(
    dt: number,
    riderX?: number,
    riderZ?: number,
    snowFactor?: number | TrafficEnvState,
    signalQuery?: SignalQuery,
  ): void {
    const safeDt = clamp(dt, 0, 0.05);
    if (safeDt <= 0) return;

    const activeSignalQuery = signalQuery ?? this.currentSignalQuery;
    const crossingPeds = activeSignalQuery?.getCrossingPedestrians?.();

    // Track seasonal updates passed during simulation ticks
    if (snowFactor !== undefined) {
      const prevSnow = this.currentSnowFactor;
      const env = normalizeEnv(
        snowFactor,
        this.currentSnowFactor,
        this.currentIsSnowing,
        this.currentIsNight,
      );
      this.currentSnowFactor = env.snowFactor;
      this.currentIsSnowing = env.isSnowing ?? false;
      this.currentIsNight = env.isNight ?? false;
      this.vehicleLibrary.setEnvLighting(this.currentIsNight, this.currentIsSnowing);

      const crossedUp = prevSnow <= PLOW_SPAWN_THRESHOLD && this.currentSnowFactor > PLOW_SPAWN_THRESHOLD;
      const crossedDown =
        prevSnow >= PLOW_DESPAWN_THRESHOLD && this.currentSnowFactor < PLOW_DESPAWN_THRESHOLD;
      if (
        (crossedUp || crossedDown) &&
        this.roadGraph.edges.length > 0 &&
        riderX !== undefined &&
        riderZ !== undefined
      ) {
        this.rebalanceSnowplows(riderX, riderZ);
      }
    }

    // Estimate cyclist velocity cleanly from consecutive frame positions
    if (riderX !== undefined && riderZ !== undefined) {
      if (this.lastRiderX !== undefined && this.lastRiderZ !== undefined) {
        const dxR = riderX - this.lastRiderX;
        const dzR = riderZ - this.lastRiderZ;
        const stepDist = Math.hypot(dxR, dzR);
        if (stepDist < 25) {
          this.riderVx = dxR / safeDt;
          this.riderVz = dzR / safeDt;
        } else {
          this.riderVx = 0;
          this.riderVz = 0;
        }
      }
      this.lastRiderX = riderX;
      this.lastRiderZ = riderZ;
    }

    this.beaconClock += safeDt;
    const agents = this.trafficAgents;
    const count = agents.length;
    const snowSpeedScale = 1 - 0.28 * this.currentSnowFactor;
    const winterHeadwayScale = this.currentSnowFactor > PLOW_SPAWN_THRESHOLD ? 1.25 : 1.0;

    // 1. Pre-plan upcoming turns & compute IDM-lite acceleration per agent
    const toRemove: number[] = [];

    for (let i = 0; i < count; i++) {
      const a = agents[i];
      const isHeavy = a.kind === 'bus' || a.kind === 'snowplow';
      const aMax = isHeavy ? 1.4 : 2.2;
      const bComf = isHeavy ? 2.8 : 3.4;
      const bEmerg = 7.5;
      const headwayT = (isHeavy ? 1.6 : 1.3) * winterHeadwayScale;

      // Determine distance remaining to approaching intersection node
      const sAlongEdge = a.dir === 1 ? a.t * a.edge.length : (1 - a.t) * a.edge.length;
      const distToEnd = Math.max(0, a.edge.length - sAlongEdge);
      const setbackIn = computeTurnSetback(a.edge, a.laneOffset);
      const approachingNodeId = a.dir === 1 ? a.edge.endNode : a.edge.startNode;

      // Look ahead ~16m before intersection so vehicles ease smoothly into corners
      if (!a.turn && !a.plannedNext && distToEnd <= setbackIn + 16) {
        a.plannedNext = this.roadGraph.chooseNextEdge(a.edge, a.dir, a.dir === 1, {
          vehicleKind: a.kind === 'police' ? 'car' : a.kind,
        });
      }

      // Compute effective target speed (cruise + snow scale + cornering limit)
      let vTarget = a.vCruise * (a.kind === 'snowplow' ? 1 : snowSpeedScale);
      if (a.turn) {
        const turnCap = a.turn.isUTurn
          ? 3.0
          : a.vCruise *
            clamp(0.45 + 0.55 * Math.max(0, a.turn.dot), 0.42, 0.92) *
            (isHeavy ? 0.85 : 1.0);
        vTarget = Math.min(vTarget, turnCap);
      } else if (a.plannedNext && a.plannedNext.dot < 0.95 && distToEnd <= setbackIn + 14) {
        const turnCap =
          a.vCruise *
          clamp(0.45 + 0.55 * Math.max(0, a.plannedNext.dot), 0.42, 0.92) *
          (isHeavy ? 0.85 : 1.0);
        vTarget = Math.min(vTarget, turnCap);
      } else if (!a.plannedNext && distToEnd <= setbackIn + 12) {
        // Approaching a dead end: slow smoothly for U-turn
        vTarget = Math.min(vTarget, 3.2);
      }

      // Free-road IDM acceleration (may be overridden to 0 by red light / ARRÊT stop sign)
      let holdForSignal = false;
      a.stopCooldownSec = Math.max(0, a.stopCooldownSec - safeDt);
      if (activeSignalQuery && !a.turn) {
        const noseX = a.x + a.fwdX * a.halfL;
        const noseZ = a.z + a.fwdZ * a.halfL;
        const sig = activeSignalQuery.isRedOrStop(noseX, noseZ, a.fwdX, a.fwdZ);
        if (sig === 'red') {
          a.atStopSign = false;
          a.stopPauseSec = 0;
          vTarget = 0;
          holdForSignal = true;
        } else if (sig === 'stop' && a.stopCooldownSec <= 0) {
          vTarget = 0;
          holdForSignal = true;
          if (a.curSpeedMs <= 0.25) {
            a.atStopSign = true;
            a.stopPauseSec += safeDt;
            if (a.stopPauseSec >= 1.6) {
              a.atStopSign = false;
              a.stopPauseSec = 0;
              a.stopCooldownSec = 4.5;
              holdForSignal = false;
              vTarget = a.vCruise * (a.kind === 'snowplow' ? 1 : snowSpeedScale);
            }
          }
        } else if (a.atStopSign) {
          a.atStopSign = false;
          a.stopPauseSec = 0;
        }
      }

      // STM bus stop approach, nose alignment, 8–20 s dwell with blinking hazards, 40 s cooldown
      let holdForBusStop = false;
      let busStopBrakeAccel: number | null = null;
      if (a.kind === 'bus') {
        if (a.busDwellTargetSec > 0 && a.activeStopKey !== null) {
          a.busDwellSec += safeDt;
          if (a.busDwellSec >= a.busDwellTargetSec) {
            a.stopCooldowns.set(a.activeStopKey, this.beaconClock + BUS_STOP_COOLDOWN_SEC);
            a.activeStopKey = null;
            a.busDwellSec = 0;
            a.busDwellTargetSec = 0;
            a.vehicle.setHazardLit?.(false);
          } else {
            vTarget = 0;
            holdForBusStop = true;
            const hazardOn = Math.floor(this.beaconClock * BUS_STOP_HAZARD_HZ * 2) % 2 === 0;
            a.vehicle.setHazardLit?.(hazardOn);
          }
        } else if (!a.turn && this.busStops.length > 0) {
          const stopMatch = findUpcomingBusStop(
            a.x,
            a.z,
            a.fwdX,
            a.fwdZ,
            a.halfL,
            this.busStops,
            a.stopCooldowns,
            this.beaconClock,
          );
          if (stopMatch) {
            if (stopMatch.along <= 0.8 || (stopMatch.along <= 2.0 && a.curSpeedMs <= 0.35)) {
              a.activeStopKey = stopMatch.stop.segId;
              a.busDwellSec = 0;
              a.busDwellTargetSec =
                BUS_STOP_DWELL_MIN_SEC +
                Math.random() * (BUS_STOP_DWELL_MAX_SEC - BUS_STOP_DWELL_MIN_SEC);
              vTarget = 0;
              holdForBusStop = true;
              a.vehicle.setHazardLit?.(true);
            } else {
              const remDist = Math.max(0.05, stopMatch.along - 0.2);
              const vStop = Math.sqrt(2 * BUS_STOP_DECEL_MS2 * remDist);
              vTarget = Math.min(vTarget, vStop);
              busStopBrakeAccel = Math.max(-bComf, -(a.curSpeedMs * a.curSpeedMs) / (2 * remDist));
              a.vehicle.setHazardLit?.(false);
            }
          } else {
            a.vehicle.setHazardLit?.(false);
          }
        } else {
          a.vehicle.setHazardLit?.(false);
        }
      }

      const holdActive = holdForSignal || holdForBusStop;
      const speedRatio = holdActive ? 0 : a.curSpeedMs / Math.max(0.5, vTarget);
      let aFree = holdActive
        ? -Math.min(bComf * 1.15, Math.max(1.8, a.curSpeedMs * 0.95))
        : Math.max(-bComf, aMax * (1 - speedRatio * speedRatio * speedRatio * speedRatio));
      if (!holdActive && busStopBrakeAccel !== null && busStopBrakeAccel < aFree) {
        aFree = busStopBrakeAccel;
      }

      let strongestAInt = 0;
      let minObsGap = Infinity;
      let minObsVLead = Infinity;
      let blockedByObstacle = holdActive;

      const evalObstacle = (gap: number, vLead: number, s0: number): void => {
        if (gap >= 28) return;
        const safeGap = Math.max(0.25, gap);
        const dv = a.curSpeedMs - vLead;
        const sStar =
          s0 +
          Math.max(
            0,
            a.curSpeedMs * headwayT + (a.curSpeedMs * dv) / (2 * Math.sqrt(aMax * bComf)),
          );
        const ratio = sStar / safeGap;
        const aInt = -aMax * ratio * ratio;
        if (aInt < strongestAInt) {
          strongestAInt = aInt;
        }
        if (gap < minObsGap) {
          minObsGap = gap;
          minObsVLead = vLead;
        }
        if (gap < s0 + 2.5) {
          blockedByObstacle = true;
        }
      };

      const rightX = -a.fwdZ;
      const rightZ = a.fwdX;

      // 1A. Front-only cyclist yielding wedge (never freezes when rider is beside or behind!)
      if (riderX !== undefined && riderZ !== undefined) {
        const rdx = riderX - a.x;
        const rdz = riderZ - a.z;
        const localF = rdx * a.fwdX + rdz * a.fwdZ;
        const localR = rdx * rightX + rdz * rightZ;
        const dynamicStopDist = Math.max(7.5, (a.curSpeedMs * a.curSpeedMs) / (2 * bComf) + 5.3);
        if (
          localF > a.halfL - 0.35 &&
          localF < a.halfL + dynamicStopDist &&
          Math.abs(localR) < a.halfW + 1.15
        ) {
          const gap = Math.max(0.05, localF - a.halfL - 0.72);
          const vLead = Math.max(0, this.riderVx * a.fwdX + this.riderVz * a.fwdZ);
          evalObstacle(gap, vLead, 2.8);
          if (localF < a.halfL + 7.5) {
            blockedByObstacle = true;
          }
        }
      }

      // 1A-bis. Crossing pedestrian yielding wedge (forward in [0.5, 11.5] m, |lateral| < halfW + 1.45 m)
      if (crossingPeds && crossingPeds.length > 0) {
        for (let p = 0; p < crossingPeds.length; p++) {
          const ped = crossingPeds[p];
          const pdx = ped.x - a.x;
          const pdz = ped.z - a.z;
          if (Math.abs(pdx) > 18 || Math.abs(pdz) > 18) continue;
          const localF = pdx * a.fwdX + pdz * a.fwdZ;
          const fwdFromBumper = localF - a.halfL;
          if (fwdFromBumper < 0.5 || fwdFromBumper > 11.5) continue;
          const localR = pdx * rightX + pdz * rightZ;
          if (Math.abs(localR) < a.halfW + 1.45) {
            evalObstacle(Math.max(0.05, fwdFromBumper - 0.6), 0, 2.0);
            if (fwdFromBumper < 4.5) {
              blockedByObstacle = true;
            }
          }
        }
      }

      // 1B. IDM-lite car-following + converging-intersection tie-breaker
      for (let j = 0; j < count; j++) {
        if (i === j) continue;
        const b = agents[j];
        const bdx = b.x - a.x;
        const bdz = b.z - a.z;
        if (Math.abs(bdx) > 36 || Math.abs(bdz) > 36) continue;

        const localF = bdx * a.fwdX + bdz * a.fwdZ;
        const localR = bdx * rightX + bdz * rightZ;
        const fwdDot = a.fwdX * b.fwdX + a.fwdZ * b.fwdZ;

        if (localF > 0 && Math.abs(localR) < a.halfW + b.halfW + 0.55 && fwdDot > -0.25) {
          const gap = localF - (a.halfL + b.halfL);
          if (gap > -1.0 && gap < 28) {
            const vLead = Math.max(0, b.curSpeedMs * Math.max(0, fwdDot));
            evalObstacle(Math.max(0.05, gap), vLead, 2.2);
          }
        } else if (!a.turn && distToEnd < 11 && fwdDot < 0.7) {
          // Converging at the same intersection node: farther agent (tie: higher id) yields cleanly
          const bNodeId = b.turn
            ? -1
            : b.dir === 1
              ? b.edge.endNode
              : b.edge.startNode;
          if (bNodeId === approachingNodeId) {
            const bS = b.dir === 1 ? b.t * b.edge.length : (1 - b.t) * b.edge.length;
            const bDist = Math.max(0, b.edge.length - bS);
            const bothStopped = a.curSpeedMs < 0.3 && b.curSpeedMs < 0.3;
            const aMustYield =
              bDist < 11 &&
              (bothStopped
                ? a.id > b.id
                : distToEnd > bDist + 0.5 || (Math.abs(distToEnd - bDist) <= 0.5 && a.id > b.id));
            if (aMustYield) {
              const virtualGap = Math.max(0.15, distToEnd - setbackIn - a.halfL);
              evalObstacle(virtualGap, 0, 1.8);
            }
          }
        }
      }

      // Integrate finite acceleration and speed cleanly
      a.accelMs2 = clamp(aFree + strongestAInt, -bEmerg, aMax);
      a.curSpeedMs = Math.max(0, a.curSpeedMs + a.accelMs2 * safeDt);
      if (holdForBusStop) {
        a.curSpeedMs = 0;
      } else if (holdForSignal && a.curSpeedMs < 0.15) {
        a.curSpeedMs = 0;
      }

      // Hard anti-clip speed clamp
      if (minObsGap <= 0.35 && a.curSpeedMs > minObsVLead) {
        a.curSpeedMs = Math.max(0, minObsVLead);
      }

      // 0.25s-latched crimson brake lights (zero single-frame flicker)
      a.brakeHoldSec = Math.max(0, a.brakeHoldSec - safeDt);
      const wantBrake = a.accelMs2 < -1.0 || (a.curSpeedMs < 0.6 && blockedByObstacle);
      if (wantBrake) {
        a.isBraking = true;
        a.brakeHoldSec = 0.25;
      } else if (a.brakeHoldSec <= 0 && a.accelMs2 > -0.35 && a.curSpeedMs >= 0.8) {
        a.isBraking = false;
      }
      a.vehicle.setBraking(a.isBraking);

      // Winter snowplow 2.4 Hz double-flash amber roof beacon
      if (a.kind === 'snowplow') {
        const phase = ((this.beaconClock + a.beaconPhaseOffset) * 2.4) % 1;
        const lit = phase < 0.16 || (phase >= 0.28 && phase < 0.44);
        a.vehicle.setBeaconLit(lit);
      }

      // SPVM Montreal police cruiser alternating red/blue roof lightbar strobe
      if (a.kind === 'police' && a.vehicle.setPolicePhase) {
        const phase = ((this.beaconClock + a.beaconPhaseOffset) * 1.8) % 1;
        a.vehicle.setPolicePhase(phase);
      }

      // 2. Advance along current edge or quadratic Bézier TurnArc
      const stepM = a.curSpeedMs * safeDt;
      a.vehicle.spinWheels(stepM);

      if (a.turn) {
        a.arcS += stepM;
        if (a.arcS >= a.turn.arcLength) {
          const overshoot = a.arcS - a.turn.arcLength;
          const completedTurn = a.turn;
          a.turn = null;
          a.arcS = 0;
          a.edge = completedTurn.nextEdge;
          a.dir = completedTurn.nextDir;
          a.laneOffset = completedTurn.nextLaneOffset;
          a.prevLaneOffset = completedTurn.nextLaneOffset;
          a.laneBlendDist = LANE_BLEND_SPAN_M;
          a.plannedNext = null;

          const nextS = Math.min(a.edge.length, completedTurn.nextStartS + overshoot);
          a.t = a.dir === 1 ? nextS / a.edge.length : (a.edge.length - nextS) / a.edge.length;
        } else {
          const u = a.arcS / a.turn.arcLength;
          const pose = this.roadGraph.sampleTurn(a.turn, u);
          a.x = pose.x;
          a.z = pose.z;
          a.fwdX = pose.fwdX;
          a.fwdZ = pose.fwdZ;
          a.vx = pose.fwdX * a.curSpeedMs;
          a.vz = pose.fwdZ * a.curSpeedMs;
          this.applyVehicleTransform(a);
          continue;
        }
      } else {
        const nextS = sAlongEdge + stepM;
        a.laneBlendDist = Math.min(LANE_BLEND_SPAN_M, a.laneBlendDist + stepM);
        const remaining = a.edge.length - nextS;

        if (remaining <= setbackIn) {
          const choice =
            a.plannedNext ??
            this.roadGraph.chooseNextEdge(a.edge, a.dir, a.dir === 1, {
              vehicleKind: a.kind === 'police' ? 'car' : a.kind,
            });
          a.plannedNext = null;

          if (choice) {
            const nextLaneOffset = computeLaneOffset(choice.edge.widthM, a.halfW);

            if (choice.dot > STRAIGHT_DOT_THRESHOLD) {
              // Straight-through intersection: wait until reaching the actual node, then carry overshoot
              if (nextS >= a.edge.length) {
                const overshoot = nextS - a.edge.length;
                const oldLaneOffset = a.laneOffset;
                a.edge = choice.edge;
                a.dir = choice.dir;
                a.prevLaneOffset = oldLaneOffset;
                a.laneOffset = nextLaneOffset;
                a.laneBlendDist = 0;
                const clampedS = Math.min(a.edge.length, overshoot);
                a.t =
                  a.dir === 1
                    ? clampedS / a.edge.length
                    : (a.edge.length - clampedS) / a.edge.length;
              } else {
                a.t =
                  a.dir === 1
                    ? nextS / a.edge.length
                    : (a.edge.length - nextS) / a.edge.length;
                a.plannedNext = choice;
              }
            } else {
              // Smooth quadratic Bézier corner turn arc
              const turn = this.roadGraph.buildTurnArc(
                a.edge,
                a.dir,
                choice.edge,
                choice.dir,
                a.laneOffset,
                nextLaneOffset,
                choice.nodeId,
              );
              const entryOvershoot = Math.max(0, setbackIn - remaining);
              a.turn = turn;
              a.arcS = Math.min(turn.arcLength * 0.99, entryOvershoot);
              const pose = this.roadGraph.sampleTurn(turn, a.arcS / turn.arcLength);
              a.x = pose.x;
              a.z = pose.z;
              a.fwdX = pose.fwdX;
              a.fwdZ = pose.fwdZ;
              a.vx = pose.fwdX * a.curSpeedMs;
              a.vz = pose.fwdZ * a.curSpeedMs;
              this.applyVehicleTransform(a);
              continue;
            }
          } else {
            // True dead end: despawn cleanly if far from rider; else smooth slow U-turn Bézier arc
            const distToRider =
              riderX !== undefined && riderZ !== undefined
                ? Math.hypot(a.x - riderX, a.z - riderZ)
                : 0;
            if (distToRider > 120) {
              toRemove.push(i);
              continue;
            }
            const uTurn = this.roadGraph.buildUTurnArc(a.edge, a.dir, a.laneOffset);
            a.turn = uTurn;
            a.arcS = Math.min(uTurn.arcLength * 0.99, Math.max(0, setbackIn - remaining));
            const pose = this.roadGraph.sampleTurn(uTurn, a.arcS / uTurn.arcLength);
            a.x = pose.x;
            a.z = pose.z;
            a.fwdX = pose.fwdX;
            a.fwdZ = pose.fwdZ;
            a.vx = pose.fwdX * a.curSpeedMs;
            a.vz = pose.fwdZ * a.curSpeedMs;
            this.applyVehicleTransform(a);
            continue;
          }
        } else {
          a.t = a.dir === 1 ? nextS / a.edge.length : (a.edge.length - nextS) / a.edge.length;
        }
      }

      // Sample edge pose with smooth lateral lane-offset blending after straight transitions
      const blendT = clamp(a.laneBlendDist / LANE_BLEND_SPAN_M, 0, 1);
      const effectiveLane = a.prevLaneOffset + (a.laneOffset - a.prevLaneOffset) * blendT;
      const pose = this.roadGraph.samplePosition(a.edge, a.t, a.dir, effectiveLane);
      a.x = pose.x;
      a.z = pose.z;
      a.fwdX = pose.fwdX;
      a.fwdZ = pose.fwdZ;
      a.vx = pose.fwdX * a.curSpeedMs;
      a.vz = pose.fwdZ * a.curSpeedMs;
      this.applyVehicleTransform(a);
    }

    // Remove any out-of-view dead-end evictions in reverse index order
    for (let k = toRemove.length - 1; k >= 0; k--) {
      this.removeAgentAt(toRemove[k]);
    }
  }

  /**
   * Release all GPU geometries, materials, and textures owned by CityPropsManager.
   */
  dispose(): void {
    this.disposeMetroResources();
    this.disposeBixiResources();
    this.clearParkedCars();
    for (let i = this.trafficAgents.length - 1; i >= 0; i--) {
      this.trafficGroup.remove(this.trafficAgents[i].vehicle.group);
    }
    this.trafficAgents = [];
    this.trafficGroup.clear();
    this.vehicleLibrary.dispose();
  }
}
