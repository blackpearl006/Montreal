import * as THREE from 'three';
import type { LiveBixiDock, MetroEntrance } from './types';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import type { BuildingCollider, VehicleCollider } from './collision';
import { BixiStationManager, type PlacedBixiStation } from './bixiStations';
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
import {
  canLoadBakedCars,
  getCachedBakedCar,
  type BakedCarId,
} from './traffic/BakedCarLoader';
import type { SignalQuery } from './traffic/TrafficSignals';
import type { BusStopEntry, BusStopIndex } from './streetFurniture';
import { Y_OFF_ROAD } from './chunkConstants';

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
const PARKED_CAR_CULL_DIST_M = 180;
const METRO_ROAD_CENTER_CLEARANCE_M = 3.5;
const METRO_TARGET_CENTER_CLEARANCE_M = 5.8;
const METRO_FOOTPRINT_CLEARANCE_M = 0.8;
const METRO_BIKE_CLEARANCE_M = 0.4;
const METRO_FOOTPRINT_PROBES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [-4.7, -2.9],
  [0, -2.9],
  [4.7, -2.9],
  [-4.7, 0.0],
  [4.7, 0.0],
  [-4.7, 2.9],
  [0, 2.9],
  [4.7, 2.9],
  [5.4, 2.4], // totem rim at (5.15, 2.35)
];

function pointToSegDist2D(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return Math.hypot(px - x1, pz - z1);
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / l2, 0, 1);
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

function evalMetroRoadClearance(
  x: number,
  z: number,
  nearbyRoads: readonly RoadSegmentIndex[],
): { minRoadCenterClr: number; minRoadFpClr: number; minBikeFpClr: number } {
  let minRoadCenterClr = Infinity;
  let minRoadFpClr = Infinity;
  let minBikeFpClr = Infinity;

  for (let i = 0; i < nearbyRoads.length; i++) {
    const r = nearbyRoads[i];
    const halfW = r.widthM * 0.5;
    if (r.kind <= 3) {
      const centerClr = pointToSegDist2D(x, z, r.x1, r.z1, r.x2, r.z2) - halfW;
      if (centerClr < minRoadCenterClr) minRoadCenterClr = centerClr;
      for (let p = 0; p < METRO_FOOTPRINT_PROBES.length; p++) {
        const [ox, oz] = METRO_FOOTPRINT_PROBES[p];
        const fpClr = pointToSegDist2D(x + ox, z + oz, r.x1, r.z1, r.x2, r.z2) - halfW;
        if (fpClr < minRoadFpClr) minRoadFpClr = fpClr;
      }
    } else {
      for (let p = 0; p < METRO_FOOTPRINT_PROBES.length; p++) {
        const [ox, oz] = METRO_FOOTPRINT_PROBES[p];
        const fpClr = pointToSegDist2D(x + ox, z + oz, r.x1, r.z1, r.x2, r.z2) - halfW;
        if (fpClr < minBikeFpClr) minBikeFpClr = fpClr;
      }
    }
  }
  return { minRoadCenterClr, minRoadFpClr, minBikeFpClr };
}

/**
 * Runtime road-clearance guard for STM Metro édicules: checks every entrance against
 * road corridors (kind 0..3, center clearance >= halfW + 3.5 m & full 9.4 m × 5.8 m pavilion +
 * totem footprint off asphalt) and deterministically nudges any offending entrance onto the
 * nearest clear adjacent sidewalk.
 */
export function resolveMetroEntrancesOffRoads(
  entrances: readonly MetroEntrance[],
  roads: readonly RoadSegmentIndex[],
): { entrances: MetroEntrance[]; anyMoved: boolean } {
  if (entrances.length === 0 || roads.length === 0) {
    return { entrances: entrances.map((e) => ({ ...e })), anyMoved: false };
  }

  let anyMoved = false;
  const out: MetroEntrance[] = new Array(entrances.length);

  for (let i = 0; i < entrances.length; i++) {
    const ent = entrances[i];
    const nearby: RoadSegmentIndex[] = [];
    for (let r = 0; r < roads.length; r++) {
      const seg = roads[r];
      const pad = seg.widthM * 0.5 + 62;
      if (
        Math.max(seg.x1, seg.x2) + pad < ent.x ||
        Math.min(seg.x1, seg.x2) - pad > ent.x ||
        Math.max(seg.z1, seg.z2) + pad < ent.z ||
        Math.min(seg.z1, seg.z2) - pad > ent.z
      ) {
        continue;
      }
      nearby.push(seg);
    }

    if (nearby.length === 0) {
      out[i] = { ...ent };
      continue;
    }

    const cur = evalMetroRoadClearance(ent.x, ent.z, nearby);
    if (
      cur.minRoadCenterClr >= METRO_ROAD_CENTER_CLEARANCE_M &&
      cur.minRoadFpClr >= METRO_FOOTPRINT_CLEARANCE_M
    ) {
      out[i] = { ...ent };
      continue;
    }

    let bestStrict: { x: number; z: number; dist: number } | null = null;
    let bestFallback: { x: number; z: number; score: number } | null = null;

    for (let rad = 2; rad <= 46; rad += 2) {
      const steps = Math.max(16, Math.round((2 * Math.PI * rad) / 2.2));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const cx = ent.x + Math.cos(a) * rad;
        const cz = ent.z + Math.sin(a) * rad;
        const ev = evalMetroRoadClearance(cx, cz, nearby);

        if (
          ev.minRoadCenterClr >= METRO_TARGET_CENTER_CLEARANCE_M &&
          ev.minRoadFpClr >= METRO_FOOTPRINT_CLEARANCE_M &&
          ev.minBikeFpClr >= METRO_BIKE_CLEARANCE_M
        ) {
          bestStrict = { x: cx, z: cz, dist: rad };
          break;
        }
        if (ev.minRoadCenterClr >= METRO_ROAD_CENTER_CLEARANCE_M) {
          const bikePenalty = ev.minBikeFpClr < 0 ? 40 : 0;
          const fpPenalty = ev.minRoadFpClr < METRO_FOOTPRINT_CLEARANCE_M ? (METRO_FOOTPRINT_CLEARANCE_M - ev.minRoadFpClr) * 18 : 0;
          const score = rad + fpPenalty + bikePenalty;
          if (!bestFallback || score < bestFallback.score) {
            bestFallback = { x: cx, z: cz, score };
          }
        }
      }
      if (bestStrict) break;
    }

    const chosen = bestStrict ?? bestFallback;
    if (chosen) {
      anyMoved = true;
      out[i] = {
        ...ent,
        x: Math.round(chosen.x * 10) / 10,
        z: Math.round(chosen.z * 10) / 10,
      };
    } else {
      out[i] = { ...ent };
    }
  }

  return { entrances: out, anyMoved };
}

/**
 * Draw the official 1962 STM Montréal Métro symbol (Jacques Roy / Jacques S. Guillon et Associés):
 * bold pure-white downward-pointing arrow enclosed inside a crisp white ring on STM blue (#009ee0).
 */
function drawStmMetroSymbol(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  // 1. Solid STM blue (#009ee0) circular background
  ctx.fillStyle = '#009ee0';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 2. Crisp white ring (representing the enclosed underground tunnel)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r * 0.14;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Bold white geometric downward-pointing arrow centered inside the white ring
  const sw = r * 0.115;
  const yTop = cy - r * 0.48;
  const yTip = cy + r * 0.50;
  const wx = r * 0.45;
  const wyBot = cy + r * 0.05;
  const cut = r * 0.13;
  const wxTop = wx - cut;
  const wyTop = wyBot - cut;
  const yJoin = wyTop + (wxTop - sw);

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cx - sw, yTop);
  ctx.lineTo(cx + sw, yTop);
  ctx.lineTo(cx + sw, yJoin);
  ctx.lineTo(cx + wxTop, wyTop);
  ctx.lineTo(cx + wx, wyBot);
  ctx.lineTo(cx, yTip);
  ctx.lineTo(cx - wx, wyBot);
  ctx.lineTo(cx - wxTop, wyTop);
  ctx.lineTo(cx - sw, yJoin);
  ctx.closePath();
  ctx.fill();
}
const PARKED_BAKED_IDS: readonly BakedCarId[] = [
  'car_grand',
  'car_saloon',
  'car_small',
  'car_suv',
  'car_electric',
  'car_hatch',
];

interface ParkedMergeItem {
  geo: THREE.BufferGeometry;
  worldMat: THREE.Matrix4;
}

interface ParkedMergeBucket {
  material: THREE.Material;
  hasColor: boolean;
  hasUv: boolean;
  hasGap: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  items: ParkedMergeItem[];
}

const _parkedPos = new THREE.Vector3();
const _parkedNorm = new THREE.Vector3();
const _parkedNormMat = new THREE.Matrix3();

function isAncestorChainVisible(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === stopAt) return true;
    cur = cur.parent;
  }
  return true;
}

/**
 * Merge static parked-car submeshes by shared material & vertex-attribute layout into a compact
 * set of indexed meshes (~450 -> ~16-20 draw calls total) while preserving `aGap` panel seams,
 * vertex colors, UVs, and shadow/renderOrder flags. Never disposes shared library resources.
 */
function mergeParkedCarGroups(groups: readonly THREE.Group[]): {
  group: THREE.Group;
  disposables: THREE.BufferGeometry[];
} {
  const mergedRoot = new THREE.Group();
  mergedRoot.name = 'parked-cars-merged';
  const disposables: THREE.BufferGeometry[] = [];
  if (groups.length === 0) return { group: mergedRoot, disposables };

  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;
  const buckets = new Map<string, ParkedMergeBucket>();

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const carGroup = groups[gIdx];
    carGroup.updateMatrixWorld(true);
    carGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (!isAncestorChainVisible(obj, carGroup)) return;
      if (Array.isArray(obj.material)) return;
      const geo = obj.geometry;
      if (!geo || !geo.attributes.position) return;

      let mid = matIds.get(obj.material);
      if (mid === undefined) {
        mid = nextMatId++;
        matIds.set(obj.material, mid);
      }
      const hasColor = Boolean(geo.attributes.color);
      const hasUv = Boolean(geo.attributes.uv);
      const hasGap = Boolean(geo.attributes.aGap);
      const key = `${mid}|${hasColor ? 1 : 0}${hasUv ? 1 : 0}${hasGap ? 1 : 0}|${obj.castShadow ? 1 : 0}${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}`;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: obj.material,
          hasColor,
          hasUv,
          hasGap,
          castShadow: obj.castShadow,
          receiveShadow: obj.receiveShadow,
          renderOrder: obj.renderOrder,
          items: [],
        };
        buckets.set(key, bucket);
      }
      bucket.items.push({ geo, worldMat: obj.matrixWorld.clone() });
    });
  }

  for (const bucket of buckets.values()) {
    let totalVerts = 0;
    let totalIndices = 0;
    for (let i = 0; i < bucket.items.length; i++) {
      const g = bucket.items[i].geo;
      const vCount = g.attributes.position.count;
      totalVerts += vCount;
      totalIndices += g.index ? g.index.count : vCount;
    }
    if (totalVerts === 0 || totalIndices === 0) continue;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = bucket.hasColor ? new Float32Array(totalVerts * 3) : null;
    const uvs = bucket.hasUv ? new Float32Array(totalVerts * 2) : null;
    const gaps = bucket.hasGap ? new Int8Array(totalVerts * 2) : null;
    const indices =
      totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    let vOffset = 0;
    let iOffset = 0;

    for (let k = 0; k < bucket.items.length; k++) {
      const { geo, worldMat } = bucket.items[k];
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
      const colAttr = colors ? (geo.attributes.color as THREE.BufferAttribute) : null;
      const uvAttr = uvs ? (geo.attributes.uv as THREE.BufferAttribute) : null;
      const gapAttr = gaps ? (geo.attributes.aGap as THREE.BufferAttribute) : null;
      const vCount = posAttr.count;
      _parkedNormMat.getNormalMatrix(worldMat);

      for (let i = 0; i < vCount; i++) {
        const dst3 = (vOffset + i) * 3;
        _parkedPos.fromBufferAttribute(posAttr, i).applyMatrix4(worldMat);
        positions[dst3] = _parkedPos.x;
        positions[dst3 + 1] = _parkedPos.y;
        positions[dst3 + 2] = _parkedPos.z;

        if (normAttr) {
          _parkedNorm.fromBufferAttribute(normAttr, i).applyMatrix3(_parkedNormMat).normalize();
        } else {
          _parkedNorm.set(0, 1, 0);
        }
        normals[dst3] = _parkedNorm.x;
        normals[dst3 + 1] = _parkedNorm.y;
        normals[dst3 + 2] = _parkedNorm.z;

        if (colors && colAttr) {
          colors[dst3] = colAttr.getX(i);
          colors[dst3 + 1] = colAttr.getY(i);
          colors[dst3 + 2] = colAttr.getZ(i);
        }
        if (uvs && uvAttr) {
          const dst2 = (vOffset + i) * 2;
          uvs[dst2] = uvAttr.getX(i);
          uvs[dst2 + 1] = uvAttr.getY(i);
        }
        if (gaps && gapAttr) {
          const dst2 = (vOffset + i) * 2;
          const srcArr = gapAttr.array;
          gaps[dst2] = srcArr[i * 2];
          gaps[dst2 + 1] = srcArr[i * 2 + 1];
        }
      }

      if (geo.index) {
        const idxAttr = geo.index;
        for (let i = 0; i < idxAttr.count; i++) {
          indices[iOffset++] = idxAttr.getX(i) + vOffset;
        }
      } else {
        for (let i = 0; i < vCount; i++) {
          indices[iOffset++] = vOffset + i;
        }
      }
      vOffset += vCount;
    }

    const mergedGeo = new THREE.BufferGeometry();
    mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (colors) mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (uvs) mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (gaps) mergedGeo.setAttribute('aGap', new THREE.BufferAttribute(gaps, 2, true));
    mergedGeo.setIndex(new THREE.BufferAttribute(indices, 1));
    mergedGeo.computeBoundingSphere();
    disposables.push(mergedGeo);

    const mesh = new THREE.Mesh(mergedGeo, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.renderOrder = bucket.renderOrder;
    mergedRoot.add(mesh);
  }

  return { group: mergedRoot, disposables };
}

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
  readonly bixiGroup: THREE.Group;
  readonly metroGroup = new THREE.Group();
  readonly trafficGroup = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly bixiStations: BixiStationManager;
  private readonly roadGraph = new RoadGraph();
  private readonly vehicleLibrary = new VehicleModelLibrary();

  private metroDisposables: { dispose: () => void }[] = [];
  private rawMetroEntrances: MetroEntrance[] = [];
  private resolvedMetroEntrances: MetroEntrance[] = [];
  private trafficAgents: TrafficAgent[] = [];
  private parkedCars: THREE.Group[] = [];
  private parkedDisposables: THREE.BufferGeometry[] = [];
  private parkedAnchor = { x: 1e9, z: 1e9, radius: 0 };
  private parkedBuiltWithBaked = false;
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
    this.bixiStations = new BixiStationManager(terrain);
    this.bixiGroup = this.bixiStations.group;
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
    this.bixiStations.dispose();
  }

  getResolvedMetroEntrances(): readonly MetroEntrance[] {
    return this.resolvedMetroEntrances;
  }

  private syncMetroRoadClearance(allRoads: readonly RoadSegmentIndex[]): void {
    if (this.rawMetroEntrances.length === 0 || allRoads.length === 0) return;
    const checked = resolveMetroEntrancesOffRoads(this.resolvedMetroEntrances, allRoads);
    if (checked.anyMoved) {
      this.resolvedMetroEntrances = checked.entrances;
      this.rebuildMetroMeshes(this.resolvedMetroEntrances);
    }
  }

  buildMetroEntrances(
    entrances: MetroEntrance[],
    roads?: readonly RoadSegmentIndex[],
  ): void {
    this.rawMetroEntrances = entrances.map((e) => ({ ...e }));
    const resolved =
      roads && roads.length > 0
        ? resolveMetroEntrancesOffRoads(this.rawMetroEntrances, roads).entrances
        : this.rawMetroEntrances.map((e) => ({ ...e }));
    this.resolvedMetroEntrances = resolved;
    this.rebuildMetroMeshes(resolved);
  }

  private rebuildMetroMeshes(entrances: readonly MetroEntrance[]): void {
    this.disposeMetroResources();
    if (entrances.length === 0) return;

    const LINE_CSS: Record<string, string> = {
      green: '#009e49',
      orange: '#f08122',
      yellow: '#f5cc00',
      blue: '#0088d6',
    };

    const mergeColored = (parts: { geo: THREE.BufferGeometry; color: number }[]): THREE.BufferGeometry => {
      let total = 0;
      const expanded = parts.map((p) => {
        const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
        if (!g.attributes.normal) g.computeVertexNormals();
        total += g.attributes.position.count;
        if (g !== p.geo) p.geo.dispose();
        return { g, c: new THREE.Color(p.color) };
      });
      const pos = new Float32Array(total * 3);
      const norm = new Float32Array(total * 3);
      const col = new Float32Array(total * 3);
      let off = 0;
      for (const { g, c } of expanded) {
        const pa = g.attributes.position as THREE.BufferAttribute;
        const na = g.attributes.normal as THREE.BufferAttribute;
        pos.set(pa.array as Float32Array, off * 3);
        norm.set(na.array as Float32Array, off * 3);
        for (let i = 0; i < pa.count; i++) {
          const ci = (off + i) * 3;
          col[ci] = c.r;
          col[ci + 1] = c.g;
          col[ci + 2] = c.b;
        }
        off += pa.count;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
      merged.computeBoundingSphere();
      return merged;
    };

    const mergePlain = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      let total = 0;
      const expanded = parts.map((p) => {
        const g = p.index ? p.toNonIndexed() : p;
        if (!g.attributes.normal) g.computeVertexNormals();
        total += g.attributes.position.count;
        if (g !== p) p.dispose();
        return g;
      });
      const pos = new Float32Array(total * 3);
      const norm = new Float32Array(total * 3);
      let off = 0;
      for (const g of expanded) {
        pos.set((g.attributes.position as THREE.BufferAttribute).array as Float32Array, off * 3);
        norm.set((g.attributes.normal as THREE.BufferAttribute).array as Float32Array, off * 3);
        off += g.attributes.position.count;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      merged.computeBoundingSphere();
      return merged;
    };

    const mergeUv = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      let total = 0;
      const expanded = parts.map((p) => {
        const g = p.index ? p.toNonIndexed() : p;
        if (!g.attributes.normal) g.computeVertexNormals();
        total += g.attributes.position.count;
        if (g !== p) p.dispose();
        return g;
      });
      const pos = new Float32Array(total * 3);
      const norm = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let off = 0;
      for (const g of expanded) {
        pos.set((g.attributes.position as THREE.BufferAttribute).array as Float32Array, off * 3);
        norm.set((g.attributes.normal as THREE.BufferAttribute).array as Float32Array, off * 3);
        const u = g.attributes.uv as THREE.BufferAttribute | undefined;
        if (u) uv.set(u.array as Float32Array, off * 2);
        off += g.attributes.position.count;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      merged.computeBoundingSphere();
      return merged;
    };

    // Official 1962 STM Montréal Métro logo: bold white downward arrow inside crisp white ring on STM blue (#009ee0)
    const createStmMetroEmblemTexture = (): THREE.CanvasTexture | null => {
      if (typeof document === 'undefined') return null;
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#009ee0';
      ctx.fillRect(0, 0, 512, 512);
      drawStmMetroSymbol(ctx, 256, 256, 256);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    };

    // Shared 1024×1024 station fascia & totem signboard atlas (2 cols × 16 rows = 32 stations)
    const createMetroBannerAtlas = (): THREE.CanvasTexture | null => {
      if (typeof document === 'undefined') return null;
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, 1024, 1024);

      const slotW = 512;
      const slotH = 64;
      const count = Math.min(32, entrances.length);

      for (let i = 0; i < count; i++) {
        const ent = entrances[i];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const sx = col * slotW;
        const sy = row * slotH;

        ctx.fillStyle = '#141c27';
        ctx.fillRect(sx, sy, slotW, slotH);
        ctx.fillStyle = '#009ee0';
        ctx.fillRect(sx, sy, slotW, 6);

        drawStmMetroSymbol(ctx, sx + 34, sy + 35, 22);

        const label = `MÉTRO ${ent.name.toUpperCase()}`;
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        let fs = 24;
        ctx.font = `800 ${fs}px "Helvetica Neue", Arial, sans-serif`;
        const dotsSpace = Math.max(1, ent.lines.length) * 30 + 20;
        const maxW = slotW - 72 - dotsSpace;
        while (fs > 14 && ctx.measureText(label).width > maxW) {
          fs -= 1;
          ctx.font = `800 ${fs}px "Helvetica Neue", Arial, sans-serif`;
        }
        ctx.fillText(label, sx + 64, sy + 36, maxW);

        ent.lines.forEach((line, lIdx) => {
          const dx = sx + slotW - 26 - (ent.lines.length - 1 - lIdx) * 30;
          ctx.fillStyle = LINE_CSS[line] ?? '#009ee0';
          ctx.beginPath();
          ctx.arc(dx, sy + 35, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();
        });
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    };

    const emblemTex = createStmMetroEmblemTexture();
    const bannerTex = createMetroBannerAtlas();

    const structureMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.52,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbe6f6,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const soffitLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff4e0,
      emissive: 0xffe4b8,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const emblemMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: emblemTex,
      emissive: 0xffffff,
      emissiveMap: emblemTex,
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.08,
    });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bannerTex,
      emissive: 0xfff4e2,
      emissiveMap: bannerTex,
      emissiveIntensity: 0.55,
      roughness: 0.26,
      metalness: 0.1,
    });
    const lineDotMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x333333,
      emissiveIntensity: 0.45,
      roughness: 0.24,
      metalness: 0.1,
    });

    let lastMetroNightSync = -1;
    const syncMetroNightGlow = (scene: THREE.Scene): void => {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (now - lastMetroNightSync < 140) return;
      lastMetroNightSync = now;
      const fog = scene.fog as THREE.Fog | THREE.FogExp2 | null;
      const col = fog?.color ?? (scene.background instanceof THREE.Color ? scene.background : null);
      if (!col) return;
      const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
      const n = THREE.MathUtils.clamp((0.52 - lum) / 0.36, 0, 1);
      emblemMat.emissiveIntensity = 0.55 + n * 1.45;
      bannerMat.emissiveIntensity = 0.48 + n * 1.35;
      soffitLightMat.emissiveIntensity = 0.72 + n * 2.1;
    };

    // 1. Build ONE merged architectural pavilion + totem pylon geometry (shared across ALL 24 stations!)
    const CONCRETE = 0x8c9299;
    const VOID = 0x161b22;
    const WALL = 0xd6cfc2;
    const FRAME = 0x222933;
    const BRUSHED = 0x9aa4b0;
    const STM_BLUE = 0x009ee0;
    const structParts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const plinth = new THREE.BoxGeometry(9.0, 1.05, 5.4);
    plinth.translate(0, -0.32, 0);
    structParts.push({ geo: plinth, color: CONCRETE });

    const recess = new THREE.BoxGeometry(4.4, 0.12, 2.8);
    recess.translate(0, 0.21, -0.45);
    structParts.push({ geo: recess, color: VOID });

    const backWall = new THREE.BoxGeometry(4.8, 2.6, 0.22);
    backWall.translate(0, 1.50, -1.85);
    structParts.push({ geo: backWall, color: WALL });

    for (const hx of [-1.45, 0, 1.45]) {
      const rail = new THREE.CylinderGeometry(0.024, 0.024, 2.4, 6);
      rail.rotateX(Math.PI / 2);
      rail.translate(hx, 1.08, -0.45);
      structParts.push({ geo: rail, color: BRUSHED });
    }

    for (const mx of [-4.1, -1.38, 1.38, 4.1]) {
      for (const mz of [2.2, -2.2]) {
        const col = new THREE.BoxGeometry(0.14, 3.45, 0.14);
        col.translate(mx, 1.92, mz);
        structParts.push({ geo: col, color: FRAME });
      }
    }
    for (const sx of [-4.1, 4.1]) {
      const cMid = new THREE.BoxGeometry(0.14, 3.45, 0.14);
      cMid.translate(sx, 1.92, 0);
      structParts.push({ geo: cMid, color: FRAME });

      const sBar = new THREE.BoxGeometry(0.12, 0.10, 4.4);
      sBar.translate(sx, 2.52, 0);
      structParts.push({ geo: sBar, color: FRAME });
    }
    for (const tz of [-2.2, 2.2]) {
      const tBar = new THREE.BoxGeometry(8.2, 0.10, 0.12);
      tBar.translate(0, 2.52, tz);
      structParts.push({ geo: tBar, color: FRAME });
    }
    for (const dx of [-0.66, 0.66]) {
      const bar = new THREE.BoxGeometry(0.95, 0.045, 0.08);
      bar.translate(dx, 1.24, 2.24);
      structParts.push({ geo: bar, color: BRUSHED });
    }

    const roof = new THREE.BoxGeometry(9.4, 0.44, 5.8);
    roof.translate(0, 3.82, 0);
    structParts.push({ geo: roof, color: FRAME });

    const roofTrim = new THREE.BoxGeometry(9.48, 0.06, 5.88);
    roofTrim.translate(0, 4.04, 0);
    structParts.push({ geo: roofTrim, color: STM_BLUE });

    const tx = 5.15;
    const tz = 2.35;
    const tBase = new THREE.CylinderGeometry(0.28, 0.34, 0.26, 8);
    tBase.translate(tx, 0.13, tz);
    structParts.push({ geo: tBase, color: CONCRETE });

    const pylon = new THREE.CylinderGeometry(0.11, 0.15, 5.35, 10);
    pylon.translate(tx, 2.80, tz);
    structParts.push({ geo: pylon, color: FRAME });

    const rim = new THREE.CylinderGeometry(0.64, 0.64, 0.18, 22);
    rim.rotateX(Math.PI / 2);
    rim.translate(tx, 6.08, tz);
    structParts.push({ geo: rim, color: BRUSHED });

    const structureGeo = mergeColored(structParts);

    // 2. Merged clear architectural glass bays & swing doors
    const glassParts: THREE.BufferGeometry[] = [];
    for (const sx of [-4.1, 4.1]) {
      const sg = new THREE.BoxGeometry(0.04, 3.30, 4.30);
      sg.translate(sx, 1.85, 0);
      glassParts.push(sg);
    }
    const rg = new THREE.BoxGeometry(8.10, 3.30, 0.04);
    rg.translate(0, 1.85, -2.2);
    glassParts.push(rg);
    for (const fx of [-2.74, 2.74]) {
      const fg = new THREE.BoxGeometry(2.65, 3.30, 0.04);
      fg.translate(fx, 1.85, 2.2);
      glassParts.push(fg);
    }
    const doorTop = new THREE.BoxGeometry(2.64, 0.88, 0.04);
    doorTop.translate(0, 3.04, 2.2);
    glassParts.push(doorTop);
    for (const dx of [-0.66, 0.66]) {
      const dg = new THREE.BoxGeometry(1.18, 2.32, 0.04);
      dg.translate(dx, 1.36, 2.2);
      glassParts.push(dg);
    }
    const pavilionGlassGeo = mergePlain(glassParts);

    // 3. Merged warm interior soffit light strips
    const lightParts: THREE.BufferGeometry[] = [];
    for (const lz of [-0.85, 0.85]) {
      const bar = new THREE.BoxGeometry(6.8, 0.04, 0.24);
      bar.translate(0, 3.58, lz);
      lightParts.push(bar);
    }
    const soffitLightsGeo = mergePlain(lightParts);

    // 4. Merged front & rear backlit STM ringed "M" circular medallion discs
    const faceF = new THREE.CircleGeometry(0.61, 22);
    faceF.translate(tx, 6.08, tz + 0.095);
    const faceB = new THREE.CircleGeometry(0.61, 22);
    faceB.rotateY(Math.PI);
    faceB.translate(tx, 6.08, tz - 0.095);
    const medallionFacesGeo = mergeUv([faceF, faceB]);

    // 5. InstancedMesh emission for all 24 entrances (ONLY 6 draw calls TOTAL for the whole city!)
    const n = entrances.length;
    const structInst = new THREE.InstancedMesh(structureGeo, structureMat, n);
    const glassInst = new THREE.InstancedMesh(pavilionGlassGeo, glassMat, n);
    const lightInst = new THREE.InstancedMesh(soffitLightsGeo, soffitLightMat, n);
    const medallionInst = new THREE.InstancedMesh(medallionFacesGeo, emblemMat, n);
    structInst.castShadow = true;
    structInst.receiveShadow = true;
    lightInst.onBeforeRender = (_r, scene) => syncMetroNightGlow(scene);

    const dummy = new THREE.Object3D();
    const bannerParts: THREE.BufferGeometry[] = [];
    const dotMatrices: { mat: THREE.Matrix4; hex: number }[] = [];

    const pushBannerQuad = (
      slotIdx: number,
      width: number,
      height: number,
      wx: number,
      wy: number,
      wz: number,
      rotY: number,
    ) => {
      const geo = new THREE.PlaneGeometry(width, height);
      const col = slotIdx % 2;
      const row = Math.floor(slotIdx / 2);
      const u0 = col * 0.5;
      const u1 = u0 + 0.5;
      const v1 = 1 - row / 16;
      const v0 = 1 - (row + 1) / 16;
      const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
      uvAttr.setXY(0, u0, v1);
      uvAttr.setXY(1, u1, v1);
      uvAttr.setXY(2, u0, v0);
      uvAttr.setXY(3, u1, v0);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(wx, wy, wz);
      bannerParts.push(geo);
    };

    for (let idx = 0; idx < n; idx++) {
      const ent = entrances[idx];
      const y = this.terrain.getHeight(ent.x, ent.z);
      dummy.position.set(ent.x, y, ent.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      structInst.setMatrixAt(idx, dummy.matrix);
      glassInst.setMatrixAt(idx, dummy.matrix);
      lightInst.setMatrixAt(idx, dummy.matrix);
      medallionInst.setMatrixAt(idx, dummy.matrix);

      const slot = idx % 32;
      pushBannerQuad(slot, 4.6, 0.56, ent.x, y + 3.82, ent.z + 2.92, 0);
      pushBannerQuad(slot, 4.6, 0.56, ent.x, y + 3.82, ent.z - 2.92, Math.PI);
      pushBannerQuad(slot, 2.1, 0.34, ent.x + tx, y + 5.05, ent.z + tz + 0.14, 0);
      pushBannerQuad(slot, 2.1, 0.34, ent.x + tx, y + 5.05, ent.z + tz - 0.14, Math.PI);

      ent.lines.forEach((l, lIdx) => {
        const dx = ent.x + tx + (lIdx - (ent.lines.length - 1) * 0.5) * 0.44;
        const hex = LINE_HEX[l] ?? 0x009ee0;
        dotMatrices.push({
          mat: new THREE.Matrix4().makeTranslation(dx, y + 4.55, ent.z + tz + 0.145),
          hex,
        });
        dotMatrices.push({
          mat: new THREE.Matrix4().makeTranslation(dx, y + 4.55, ent.z + tz - 0.145),
          hex,
        });
      });
    }

    structInst.instanceMatrix.needsUpdate = true;
    glassInst.instanceMatrix.needsUpdate = true;
    lightInst.instanceMatrix.needsUpdate = true;
    medallionInst.instanceMatrix.needsUpdate = true;

    const allBannersGeo = mergeUv(bannerParts);
    const allBannersMesh = new THREE.Mesh(allBannersGeo, bannerMat);

    const dotGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12);
    dotGeo.rotateX(Math.PI / 2);
    const dotInst = new THREE.InstancedMesh(dotGeo, lineDotMat, Math.max(1, dotMatrices.length));
    const tmpCol = new THREE.Color();
    for (let i = 0; i < dotMatrices.length; i++) {
      dotInst.setMatrixAt(i, dotMatrices[i].mat);
      dotInst.setColorAt(i, tmpCol.setHex(dotMatrices[i].hex));
    }
    dotInst.count = dotMatrices.length;
    dotInst.instanceMatrix.needsUpdate = true;
    if (dotInst.instanceColor) dotInst.instanceColor.needsUpdate = true;

    this.metroGroup.add(structInst, glassInst, lightInst, medallionInst, allBannersMesh, dotInst);

    if (emblemTex) this.metroDisposables.push(emblemTex);
    if (bannerTex) this.metroDisposables.push(bannerTex);
    this.metroDisposables.push(
      structureMat,
      glassMat,
      soffitLightMat,
      emblemMat,
      bannerMat,
      lineDotMat,
      structureGeo,
      pavilionGlassGeo,
      soffitLightsGeo,
      medallionFacesGeo,
      allBannersGeo,
      dotGeo,
      structInst,
      glassInst,
      lightInst,
      medallionInst,
      dotInst,
    );
  }

  updateLiveBixiDocks(
    docks: LiveBixiDock[],
    roads?: readonly RoadSegmentIndex[],
    buildings?: readonly BuildingCollider[],
  ): void {
    this.bixiStations.setLiveBixiDocks(docks, roads, buildings);
  }

  getBixiColliders(): BuildingCollider[] {
    return this.bixiStations.getColliders();
  }

  getPlacedBixiStations(): readonly PlacedBixiStation[] {
    return this.bixiStations.getPlacedStations();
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
    for (let i = 0; i < this.parkedDisposables.length; i++) {
      this.parkedDisposables[i].dispose();
    }
    this.parkedDisposables = [];
    this.parkedAnchor = { x: 1e9, z: 1e9, radius: 0 };
  }

  /**
   * Distance-cull parked car batches beyond 180 m from camera focus (zero allocations).
   */
  updateVisibility(camX: number, camZ: number): void {
    if (this.parkedCars.length === 0) return;
    const dist = Math.hypot(camX - this.parkedAnchor.x, camZ - this.parkedAnchor.z);
    const visible = dist <= PARKED_CAR_CULL_DIST_M + this.parkedAnchor.radius;
    for (let i = 0; i < this.parkedCars.length; i++) {
      this.parkedCars[i].visible = visible;
    }
  }

  /**
   * Populate neatly road-tangent-aligned curb-parked cars along wide streets within 180 m of the rider,
   * then merge all static submeshes by shared material (~450 -> ~16-20 draw calls total).
   * Skips intersections, narrow bike paths, and rider spawn clearance to prevent crooked clips.
   */
  private syncParkedCars(allRoads: RoadSegmentIndex[], riderX: number, riderZ: number): void {
    const bakedReady =
      canLoadBakedCars() && PARKED_BAKED_IDS.every((id) => Boolean(getCachedBakedCar(id)));
    const needsBakedUpgrade = canLoadBakedCars() && !this.parkedBuiltWithBaked && bakedReady;
    if (
      !needsBakedUpgrade &&
      Math.hypot(riderX - this.lastParkedSyncPos.x, riderZ - this.lastParkedSyncPos.z) < 75
    ) {
      return;
    }
    this.lastParkedSyncPos = { x: riderX, z: riderZ };
    this.parkedBuiltWithBaked = bakedReady;
    this.clearParkedCars();

    const maxParked = 36;
    const placed: Array<[number, number]> = [];
    const tempCarGroups: THREE.Group[] = [];
    let maxPlacedDist = 0;
    let seed = 0;
    let carModelSeq = 0;

    for (let r = 0; r < allRoads.length && tempCarGroups.length < maxParked; r++) {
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
      if (dist > PARKED_CAR_CULL_DIST_M || dist < 14) continue;

      const tx = (bx - ax) / segLen;
      const tz = (bz - az) / segLen;
      const nx = -tz;
      const nz = tx;
      const laneOff = road.widthM * 0.5 - 1.15;
      const side = seed % 2 === 0 ? 1 : -1;

      const slots = segLen > 56 ? [0.32, 0.68] : [0.5];
      for (const u of slots) {
        if (tempCarGroups.length >= maxParked) break;
        const px = ax + (bx - ax) * u + nx * laneOff * side;
        const pz = az + (bz - az) * u + nz * laneOff * side;
        const carDist = Math.hypot(px - riderX, pz - riderZ);
        if (carDist > PARKED_CAR_CULL_DIST_M) continue;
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
        if (carDist > maxPlacedDist) maxPlacedDist = carDist;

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
        tempCarGroups.push(v.group);
        seed++;
      }
    }

    if (tempCarGroups.length > 0) {
      const merged = mergeParkedCarGroups(tempCarGroups);
      this.parkedDisposables = merged.disposables;
      this.parkedAnchor = { x: riderX, z: riderZ, radius: maxPlacedDist + 4 };
      this.trafficGroup.add(merged.group);
      this.parkedCars.push(merged.group);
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

    this.bixiStations.syncStationPlacement(allRoads);
    this.syncParkedCars(allRoads, riderX, riderZ);

    // Rebuild RoadGraph only when loaded chunks/roads actually change
    const fp = computeRoadsFingerprint(allRoads);
    if (fp !== this.roadsFingerprint) {
      this.roadsFingerprint = fp;
      this.syncMetroRoadClearance(allRoads);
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
