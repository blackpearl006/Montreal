import * as THREE from 'three';
import type { LiveBixiDock, WorldManifest } from './types';
import type { TerrainHeightSampler } from './terrainHeight';
import type { RoadSegmentIndex } from './workers/chunkBuffers';
import { Y_OFF_ROAD, Y_OFF_SIDEWALK } from './workers/chunkBuffers';
import { pointInPolygonXZ, type BuildingCollider } from './collision';

/** Pitch between adjacent BIXI docking posts along the rail (meters). */
export const DOCK_SPACING_M = 0.85;
/** Cap on rendered dock slots per station so mega-stations stay readable & crisp. */
export const MAX_RENDERED_DOCKS = 24;
/** Minimum rendered dock slots per station. */
export const MIN_RENDERED_DOCKS = 4;
/** Anodized base plate overhang past the outermost dock post centers on each end (meters). */
export const RAIL_END_MARGIN_M = 0.55;
/** Depth of the anodized aluminium base plate perpendicular to the road (meters). */
export const RAIL_DEPTH_M = 0.62;
/** Road-width threshold separating parking-lane placement from sidewalk placement (meters). */
export const WIDE_ROAD_THRESHOLD_M = 9.0;
/** Offset inward from the curb into the parking lane on wide roads (`halfW - 1.2`). */
export const PARKING_CURB_INSET_M = 1.2;
/** Offset outward from the curb onto the sidewalk on narrower roads (`halfW + 1.5`). */
export const SIDEWALK_CURB_OFFSET_M = 1.5;
/** Maximum distance a raw station coordinate may snap to a `kind 1 | 2` road segment (meters). */
export const MAX_SNAP_DISTANCE_M = 55;
/** Fallback JSON path relative to `public/`. */
export const BIXI_FALLBACK_URL = './data/bixi_stations_fallback.json';

/** Local X offset of the kiosk relative to the rail end (`-railLen/2 - KIOSK_GAP_M`). */
const KIOSK_GAP_M = 0.52;
/** Local Z center of dock posts relative to the base plate center (bikes extend toward +Z). */
const DOCK_POST_LOCAL_Z = -0.18;
/** Base plate Y thickness (meters). */
const RAIL_HEIGHT_M = 0.09;
/** Bike local width (half-width of handlebars along local X). */
export const BIKE_HALF_WIDTH_M = 0.28;

export type BixiPlacementSurface = 'parking' | 'sidewalk';

export interface PlacedBixiStation {
  dock: LiveBixiDock;
  /** Snapped world X coordinate (at the curb line). */
  x: number;
  /** Snapped world Z coordinate (at the curb line). */
  z: number;
  /** Ground elevation including matching surface offset (`Y_OFF_ROAD` or `Y_OFF_SIDEWALK`). */
  y: number;
  /** Three.js Y rotation aligning local +X parallel to the road segment tangent. */
  rotY: number;
  /** Road segment tangent (unit vector) used for alignment verification. */
  tangentX: number;
  tangentZ: number;
  /** Whether the station sits in the parking lane or on the sidewalk. */
  surface: BixiPlacementSurface;
  /** Surface Y offset applied above terrain (`Y_OFF_ROAD` or `Y_OFF_SIDEWALK`). */
  yOffset: number;
  /** Width of the snapped road segment (meters). */
  roadWidthM: number;
  /** Perpendicular distance from road centerline to snapped station center (meters). */
  centerDistM: number;
  /** Number of rendered dock posts on the station rail. */
  dockCount: number;
  /** Total length of the anodized aluminium base plate along local X (meters). */
  railLengthM: number;
  /** Number of classic BIXI bikes rendered on this rail. */
  classicCount: number;
  /** Number of E-BIXI bikes rendered on this rail. */
  ebikeCount: number;
  /** Local X coordinates of every docked bike relative to the base plate center. */
  bikeLocalXs: number[];
  /** True if snapped to a real road segment; false if placed raw (e.g. before roads load). */
  snapped: boolean;
}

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

export function computeDockCount(capacity: number): number {
  const safeCap = Number.isFinite(capacity) && capacity > 0 ? Math.round(capacity) : 12;
  return Math.max(MIN_RENDERED_DOCKS, Math.min(MAX_RENDERED_DOCKS, safeCap));
}

export function computeRailLength(dockCount: number): number {
  const n = Math.max(MIN_RENDERED_DOCKS, Math.min(MAX_RENDERED_DOCKS, Math.round(dockCount)));
  return (n - 1) * DOCK_SPACING_M + RAIL_END_MARGIN_M * 2;
}

export function computeDockLocalX(slotIndex: number, dockCount: number): number {
  return -((dockCount - 1) * DOCK_SPACING_M) * 0.5 + slotIndex * DOCK_SPACING_M;
}

function isInsideBuilding(
  x: number,
  z: number,
  buildings: readonly BuildingCollider[] | undefined,
  margin: number,
): boolean {
  if (!buildings || buildings.length === 0) return false;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (x < b.minX - margin || x > b.maxX + margin || z < b.minZ - margin || z > b.maxZ + margin) {
      continue;
    }
    if (pointInPolygonXZ(x, z, b.flat)) return true;
  }
  return false;
}

function localToWorld(
  cx: number,
  cz: number,
  rotY: number,
  lx: number,
  lz: number,
): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function stationHitsBuilding(
  cx: number,
  cz: number,
  rotY: number,
  railLen: number,
  buildings: readonly BuildingCollider[] | undefined,
): boolean {
  if (!buildings || buildings.length === 0) return false;
  // Check kiosk, rail ends, midpoint, and bike-zone front corners against building footprints
  const halfRail = railLen * 0.5;
  const kioskX = -halfRail - KIOSK_GAP_M;
  const probes: readonly [number, number, number][] = [
    [kioskX, 0, 0.45],
    [-halfRail, 0, 0.45],
    [0, 0, 0.45],
    [halfRail, 0, 0.45],
    [-halfRail * 0.5, 0.85, 0.45],
    [halfRail * 0.5, 0.85, 0.45],
  ];
  for (let i = 0; i < probes.length; i++) {
    const [wx, wz] = localToWorld(cx, cz, rotY, probes[i][0], probes[i][1]);
    if (isInsideBuilding(wx, wz, buildings, probes[i][2])) {
      return true;
    }
  }
  return false;
}

/**
 * Allocate how many classic & electric bikes are rendered within the station's dock count.
 * Guarantees `classicCount + ebikeCount <= dockCount`.
 */
export function allocateDockedBikes(
  dock: Pick<LiveBixiDock, 'classicBikesAvailable' | 'ebikesAvailable'>,
  dockCount: number,
): { classicCount: number; ebikeCount: number } {
  const rawC = Math.max(0, Math.floor(dock.classicBikesAvailable || 0));
  const rawE = Math.max(0, Math.floor(dock.ebikesAvailable || 0));
  const total = rawC + rawE;
  if (total <= dockCount) {
    return { classicCount: rawC, ebikeCount: rawE };
  }
  // Proportional cap preserving at least 1 of each type if present
  let ebikeCount = Math.min(dockCount, Math.round((rawE / total) * dockCount));
  if (rawE > 0 && ebikeCount === 0 && dockCount > 0) ebikeCount = 1;
  if (rawC > 0 && ebikeCount >= dockCount && dockCount > 1) ebikeCount = dockCount - 1;
  const classicCount = Math.min(rawC, Math.max(0, dockCount - ebikeCount));
  return { classicCount, ebikeCount };
}

/**
 * Pure helper: snap a single BIXI dock to the nearest `kind === 1 || kind === 2` road segment,
 * placing it at `halfW - 1.2` (parking lane, `width >= 9 m`) or `halfW + 1.5` (sidewalk, `width < 9 m`),
 * aligned strictly parallel to the road tangent with matching surface Y offset,
 * and rejecting candidate footprints inside building colliders.
 */
export function snapStationToRoad(
  dock: LiveBixiDock,
  roads: readonly RoadSegmentIndex[],
  buildings: readonly BuildingCollider[] | undefined,
  terrainHeight: number,
  maxDistM = MAX_SNAP_DISTANCE_M,
): PlacedBixiStation | null {
  if (roads.length === 0) return null;

  const dockCount = computeDockCount(dock.capacity);
  const railLen = computeRailLength(dockCount);

  let bestSeg: RoadSegmentIndex | null = null;
  let bestDistSq = maxDistM * maxDistM;
  let bestProjT = 0.5;
  let bestSegLen = 0;

  // Two-pass preference: prefer full segments (>= 8 m), fall back to shorter (>= 4 m) if needed
  const minLens = [8.0, 4.0];
  for (let pass = 0; pass < minLens.length && !bestSeg; pass++) {
    const minLen = minLens[pass];
    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind !== 1 && r.kind !== 2) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < minLen * minLen) continue;

      const t = Math.max(0, Math.min(1, ((dock.x - r.x1) * dx + (dock.z - r.z1) * dz) / lenSq));
      const px = r.x1 + dx * t;
      const pz = r.z1 + dz * t;
      const dSq = (dock.x - px) * (dock.x - px) + (dock.z - pz) * (dock.z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSeg = r;
        bestProjT = t;
        bestSegLen = Math.sqrt(lenSq);
      }
    }
  }

  if (!bestSeg) return null;

  const tx = (bestSeg.x2 - bestSeg.x1) / bestSegLen;
  const tz = (bestSeg.z2 - bestSeg.z1) / bestSegLen;
  // Unit normal pointing to the +side of tangent
  const nx = -tz;
  const nz = tx;

  const rawPx = bestSeg.x1 + (bestSeg.x2 - bestSeg.x1) * bestProjT;
  const rawPz = bestSeg.z1 + (bestSeg.z2 - bestSeg.z1) * bestProjT;
  const sideDot = (dock.x - rawPx) * nx + (dock.z - rawPz) * nz;
  const preferredSide: 1 | -1 = sideDot < 0 ? -1 : 1;

  const roadWidthM = Number.isFinite(bestSeg.widthM) && bestSeg.widthM > 0 ? bestSeg.widthM : 10;
  const halfW = roadWidthM * 0.5;
  const isParking = roadWidthM >= WIDE_ROAD_THRESHOLD_M;
  const surface: BixiPlacementSurface = isParking ? 'parking' : 'sidewalk';
  const centerDistM = isParking
    ? halfW - PARKING_CURB_INSET_M
    : halfW + SIDEWALK_CURB_OFFSET_M;
  const yOffset = isParking ? Y_OFF_ROAD : Y_OFF_SIDEWALK;

  // Keep station clear of intersections when the road segment is long enough
  const endPadM = bestSegLen > railLen + 10 ? railLen * 0.5 + 3.0 : 0;
  const minT = endPadM > 0 ? endPadM / bestSegLen : 0;
  const maxT = endPadM > 0 ? 1 - minT : 1;
  const baseT = Math.max(minT, Math.min(maxT, bestProjT));

  // Build candidate (side, t) pairs: preferred side, opposite side, slight shifts along the curb
  const sideOrder: (1 | -1)[] = [preferredSide, preferredSide === 1 ? -1 : 1];
  const tShiftsM = bestSegLen > railLen + 16 ? [0, railLen * 0.55, -railLen * 0.55] : [0];

  for (const shiftM of tShiftsM) {
    const t = Math.max(minT, Math.min(maxT, baseT + shiftM / bestSegLen));
    const px = bestSeg.x1 + (bestSeg.x2 - bestSeg.x1) * t;
    const pz = bestSeg.z1 + (bestSeg.z2 - bestSeg.z1) * t;

    for (const side of sideOrder) {
      const cx = px + nx * side * centerDistM;
      const cz = pz + nz * side * centerDistM;

      // Orient local +Z:
      // - In parking lane: toward the sidewalk/curb (nx*side, nz*side) so bikes stay out of moving traffic.
      // - On sidewalk: toward the road/curb (-nx*side, -nz*side) so bikes stay clear of buildings.
      // Since local +Z maps to (sin rotY, cos rotY), rotY = atan2(wantZ_x, wantZ_z) aligns local +X
      // strictly parallel to (tx, tz) with 0.0 deg error!
      const wzX = isParking ? nx * side : -nx * side;
      const wzZ = isParking ? nz * side : -nz * side;
      const rotY = Math.atan2(wzX, wzZ);

      if (stationHitsBuilding(cx, cz, rotY, railLen, buildings)) {
        continue;
      }

      const { classicCount, ebikeCount } = allocateDockedBikes(dock, dockCount);
      const bikeLocalXs: number[] = [];
      const totalDocked = classicCount + ebikeCount;
      for (let k = 0; k < totalDocked; k++) {
        bikeLocalXs.push(computeDockLocalX(k, dockCount));
      }

      return {
        dock,
        x: cx,
        z: cz,
        y: terrainHeight + yOffset,
        rotY,
        tangentX: tx,
        tangentZ: tz,
        surface,
        yOffset,
        roadWidthM,
        centerDistM,
        dockCount,
        railLengthM: railLen,
        classicCount,
        ebikeCount,
        bikeLocalXs,
        snapped: true,
      };
    }
  }

  // Every candidate side/shift overlapped a building collider: skip this station cleanly
  return null;
}

/**
 * Parse and validate `public/data/bixi_stations_fallback.json` into Zone A `LiveBixiDock[]`.
 */
export function parseBixiFallbackSnapshot(
  json: unknown,
  manifest: Pick<WorldManifest, 'originLat' | 'originLon' | 'metersPerDegLat' | 'metersPerDegLon' | 'bounds'>,
): LiveBixiDock[] {
  if (!json || typeof json !== 'object') return [];
  const rawStations = (json as { stations?: unknown }).stations;
  if (!Array.isArray(rawStations)) return [];

  const out: LiveBixiDock[] = [];
  for (let i = 0; i < rawStations.length; i++) {
    const s = rawStations[i] as Record<string, unknown> | null;
    if (!s || typeof s !== 'object') continue;
    const id = typeof s.station_id === 'string' || typeof s.station_id === 'number'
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
 */
export async function fetchBixiFallbackDocks(
  manifest: Pick<WorldManifest, 'originLat' | 'originLon' | 'metersPerDegLat' | 'metersPerDegLon' | 'bounds'>,
): Promise<LiveBixiDock[]> {
  const res = await fetch(BIXI_FALLBACK_URL);
  if (!res.ok) throw new Error(`BIXI fallback HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  return parseBixiFallbackSnapshot(json, manifest);
}

/**
 * Build an oriented rectangular BuildingCollider covering a placed station's rail + kiosk footprint.
 */
export function buildStationCollider(st: PlacedBixiStation): BuildingCollider {
  const minLX = -st.railLengthM * 0.5 - KIOSK_GAP_M - 0.38;
  const maxLX = st.railLengthM * 0.5 + 0.12;
  const minLZ = -RAIL_DEPTH_M * 0.5 - 0.08;
  const maxLZ = RAIL_DEPTH_M * 0.5 + 0.12;

  // Clockwise polygon winding in XZ
  const corners: [number, number][] = [
    localToWorld(st.x, st.z, st.rotY, minLX, minLZ),
    localToWorld(st.x, st.z, st.rotY, maxLX, minLZ),
    localToWorld(st.x, st.z, st.rotY, maxLX, maxLZ),
    localToWorld(st.x, st.z, st.rotY, minLX, maxLZ),
  ];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const flat: number[] = [];
  for (const [cx, cz] of corners) {
    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cz < minZ) minZ = cz;
    if (cz > maxZ) maxZ = cz;
    flat.push(cx, cz);
  }
  return { minX, maxX, minZ, maxZ, flat };
}

// ============================================================================
// PROCEDURAL GEOMETRY MERGING HELPERS (Non-indexed single-draw InstancedMeshes)
// ============================================================================

function mergeGeos(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    if (!ni.attributes.normal) ni.computeVertexNormals();
    totalVerts += ni.attributes.position.count;
    return ni;
  });

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset);
    norm.set(n.array as Float32Array, offset);
    offset += p.count * 3;
    if (g !== parts[i]) g.dispose();
    parts[i].dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.computeBoundingSphere();
  return out;
}

function makeTubeBetween(
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  segments = 6,
): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = Math.max(0.001, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, segments);
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  return geo;
}

function makeBoxAt(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
  return geo;
}

function makeWheelTorus(
  radius: number,
  tube: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(radius, tube, 6, 14);
  // Orient wheel rolling along the local Z axis (axle along local X)
  geo.rotateY(Math.PI * 0.5);
  geo.translate(0, y, z);
  return geo;
}

/**
 * Simplified LOD docked BIXI bike geometry split into 3 instanced layers:
 *  - `frame`: step-through curved frame, fork, stem, handlebars/fenders (charcoal on Classic, electric blue on E-BIXI)
 *  - `accent`: contrasting brand trim (BIXI red on Classic, dark grey battery/rack on E-BIXI)
 *  - `common`: tires, hubs, saddle, grips, front basket tray, pedals (shared dark rubber/metal)
 *
 * Dock origin `(0, 0, 0)` is ground contact right in front of the dock post (`z = 0.0` is front tire nose).
 */
function buildDockedBikeGeometries(): {
  classicFrame: THREE.BufferGeometry;
  classicAccent: THREE.BufferGeometry;
  ebikeFrame: THREE.BufferGeometry;
  ebikeAccent: THREE.BufferGeometry;
  common: THREE.BufferGeometry;
} {
  const wheelR = 0.265;
  const frontZ = 0.31;
  const rearZ = 1.07;
  const bbZ = 0.70;
  const bbY = 0.25;
  const headBottom: [number, number, number] = [0, 0.54, 0.39];
  const headTop: [number, number, number] = [0, 0.73, 0.43];
  const stepLow: [number, number, number] = [0, 0.32, 0.50];
  const seatCluster: [number, number, number] = [0, 0.65, 0.79];

  // Shared step-through curved frame skeleton helper
  const makeStepThroughFrame = (downTubeRadius: number): THREE.BufferGeometry[] => [
    // Head tube
    makeTubeBetween(headBottom, headTop, 0.03, 6),
    // Swept step-through downtube (2 segments mimicking real curved BIXI frame)
    makeTubeBetween([0, 0.57, 0.40], stepLow, downTubeRadius, 6),
    makeTubeBetween(stepLow, [0, bbY, bbZ], downTubeRadius, 6),
    // Seat tube
    makeTubeBetween([0, bbY, bbZ], seatCluster, 0.024, 6),
    // Left & right chainstays
    makeTubeBetween([-0.03, bbY, bbZ], [-0.045, wheelR, rearZ], 0.015, 5),
    makeTubeBetween([0.03, bbY, bbZ], [0.045, wheelR, rearZ], 0.015, 5),
    // Left & right seatstays
    makeTubeBetween([-0.03, seatCluster[1] - 0.04, seatCluster[2]], [-0.045, wheelR, rearZ], 0.013, 5),
    makeTubeBetween([0.03, seatCluster[1] - 0.04, seatCluster[2]], [0.045, wheelR, rearZ], 0.013, 5),
    // Front fork blades
    makeTubeBetween([-0.04, headBottom[1], headBottom[2]], [-0.045, wheelR, frontZ], 0.016, 5),
    makeTubeBetween([0.04, headBottom[1], headBottom[2]], [0.045, wheelR, frontZ], 0.016, 5),
    // Handlebar stem & swept riser bar
    makeTubeBetween(headTop, [0, 0.96, 0.48], 0.02, 6),
    makeTubeBetween([-0.24, 0.96, 0.50], [0.24, 0.96, 0.50], 0.015, 6),
    // Swept front & rear fenders
    makeBoxAt(0.075, 0.022, 0.30, 0, wheelR + 0.28, frontZ + 0.03, -0.35),
    makeBoxAt(0.075, 0.022, 0.34, 0, wheelR + 0.28, rearZ + 0.02, 0.25),
    // Chain guard
    makeBoxAt(0.04, 0.09, 0.38, 0.06, 0.27, 0.89),
  ];

  // Classic BIXI: dark grey/charcoal main frame + crisp red accents
  const classicFrame = mergeGeos(makeStepThroughFrame(0.026));
  const classicAccent = mergeGeos([
    // Signature BIXI red front basket rim & front badge plate
    makeBoxAt(0.32, 0.036, 0.024, 0, 0.86, 0.16),
    makeBoxAt(0.32, 0.036, 0.024, 0, 0.86, 0.38),
    makeBoxAt(0.024, 0.036, 0.22, -0.15, 0.86, 0.27),
    makeBoxAt(0.024, 0.036, 0.22, 0.15, 0.86, 0.27),
    // Red downtube accent stripe
    makeTubeBetween([0, 0.53, 0.43], [0, 0.34, 0.52], 0.030, 6),
    // Red rear fender tip & glowing red taillight block
    makeBoxAt(0.08, 0.045, 0.12, 0, wheelR + 0.25, rearZ + 0.18, 0.58),
    makeBoxAt(0.06, 0.04, 0.04, 0, wheelR + 0.22, rearZ + 0.25),
  ]);

  // E-BIXI: electric blue main frame + thicker integrated battery downtube + dark grey accents
  const ebikeFrame = mergeGeos([
    ...makeStepThroughFrame(0.034),
    // Electric blue front cargo rack side rails
    makeBoxAt(0.34, 0.03, 0.022, 0, 0.85, 0.15),
    makeBoxAt(0.34, 0.03, 0.022, 0, 0.85, 0.38),
    makeBoxAt(0.022, 0.03, 0.23, -0.16, 0.85, 0.265),
    makeBoxAt(0.022, 0.03, 0.23, 0.16, 0.85, 0.265),
  ]);
  const ebikeAccent = mergeGeos([
    // Dark grey integrated battery pack housing on downtube
    makeBoxAt(0.072, 0.095, 0.28, 0, 0.44, 0.48, 0.72),
    // Dark grey rear hub motor shell
    makeTubeBetween([-0.055, wheelR, rearZ], [0.055, wheelR, rearZ], 0.08, 8),
    // Dark grey seatpost collar & front fender tip
    makeTubeBetween(seatCluster, [0, 0.83, 0.82], 0.018, 6),
    makeBoxAt(0.082, 0.03, 0.11, 0, wheelR + 0.25, rearZ + 0.18, 0.55),
    // Dark grey front console screen
    makeBoxAt(0.09, 0.028, 0.06, 0, 0.98, 0.48, 0.35),
  ]);

  // Shared dark rubber tires, hubs, saddle, handlebar grips & front cargo basket tray
  const common = mergeGeos([
    makeWheelTorus(wheelR, 0.034, wheelR, frontZ),
    makeWheelTorus(wheelR, 0.034, wheelR, rearZ),
    // Inner hubs & cross-spokes silhouette discs (subtle slim axle plates)
    makeTubeBetween([-0.05, wheelR, frontZ], [0.05, wheelR, frontZ], 0.038, 6),
    makeTubeBetween([-0.05, wheelR, rearZ], [0.05, wheelR, rearZ], 0.04, 6),
    // Front basket floor & angled front strut
    makeBoxAt(0.30, 0.026, 0.21, 0, 0.72, 0.27),
    makeTubeBetween([0, 0.54, 0.38], [0, 0.72, 0.27], 0.016, 5),
    // Seatpost & ergonomic saddle
    makeTubeBetween(seatCluster, [0, 0.85, 0.82], 0.016, 6),
    makeBoxAt(0.15, 0.048, 0.23, 0, 0.87, 0.83, -0.06),
    // Handlebar rubber grips
    makeTubeBetween([-0.28, 0.96, 0.50], [-0.17, 0.96, 0.50], 0.022, 6),
    makeTubeBetween([0.17, 0.96, 0.50], [0.28, 0.96, 0.50], 0.022, 6),
    // Bottom bracket pedal disc
    makeTubeBetween([-0.08, bbY, bbZ], [0.08, bbY, bbZ], 0.06, 6),
  ]);

  return { classicFrame, classicAccent, ebikeFrame, ebikeAccent, common };
}

function createKioskScreenTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Dark slate UI background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 384);

  // Red BIXI header banner
  ctx.fillStyle = '#d92d38';
  ctx.fillRect(0, 0, 256, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BIXI', 128, 40);

  // Stylized Montreal grid map card
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(16, 72, 224, 178);
  // St. Lawrence river strip
  ctx.fillStyle = '#60a5fa';
  ctx.fillRect(16, 212, 224, 38);
  // Mount Royal green patch
  ctx.fillStyle = '#4ade80';
  ctx.beginPath();
  ctx.ellipse(90, 128, 36, 26, -0.3, 0, Math.PI * 2);
  ctx.fill();
  // Street grid lines
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  for (let gx = 40; gx < 240; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 72);
    ctx.lineTo(gx, 212);
    ctx.stroke();
  }
  for (let gy = 96; gy < 212; gy += 28) {
    ctx.beginPath();
    ctx.moveTo(16, gy);
    ctx.lineTo(240, gy);
    ctx.stroke();
  }
  // Red "You are here" station pin
  ctx.fillStyle = '#d92d38';
  ctx.beginPath();
  ctx.arc(138, 162, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Payment / Touchscreen buttons
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(16, 266, 224, 42);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(22, 272, 98, 30);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(136, 272, 98, 30);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('LOUER', 71, 292);
  ctx.fillText('TARIFS', 185, 292);

  // Tap-to-pay / OPUS card prompt strip
  ctx.fillStyle = '#334155';
  ctx.fillRect(16, 322, 224, 44);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('TAP / CARTE / OPUS', 128, 350);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolarPanelTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0f2247';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 8; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// BIXI STATION MANAGER
// ============================================================================

/**
 * Manages realistic, curb-snapped Montreal BIXI docking stations:
 *  - Grey anodized aluminium base plates sized to station capacity (max 24 docks)
 *  - Individual dock posts spaced at 0.85 m with status LEDs
 *  - Grey terminal kiosks with illuminated map/touchscreen, red BIXI accent stripe & solar panel
 *  - Simplified LOD InstancedMesh docked bikes (charcoal+red Classic, electric-blue+grey E-BIXI)
 *  - Exposed BuildingColliders for station rails and kiosks
 */
export class BixiStationManager {
  readonly group = new THREE.Group();

  private readonly terrain: TerrainHeightSampler;
  private rawDocks: LiveBixiDock[] = [];
  private lastRoads: RoadSegmentIndex[] = [];
  private lastBuildings: BuildingCollider[] | undefined;
  private placedStations: PlacedBixiStation[] = [];
  private colliders: BuildingCollider[] = [];
  private placementFingerprint = '';
  private bikeGeos: ReturnType<typeof buildDockedBikeGeometries> | null = null;

  constructor(terrain: TerrainHeightSampler) {
    this.terrain = terrain;
    this.group.name = 'bixiStations';
  }

  setLiveBixiDocks(
    docks: LiveBixiDock[],
    roads?: readonly RoadSegmentIndex[],
    buildings?: readonly BuildingCollider[],
  ): void {
    this.rawDocks = docks;
    if (roads && roads.length > 0) {
      this.lastRoads = roads as RoadSegmentIndex[];
    }
    if (buildings !== undefined) {
      this.lastBuildings = buildings as BuildingCollider[];
    }
    this.rebuild(true);
  }

  syncStationPlacement(
    roads: readonly RoadSegmentIndex[],
    buildings?: readonly BuildingCollider[],
  ): void {
    if (roads.length === 0) return;
    const mid = roads[roads.length >> 1];
    const fp = `${roads.length}|${buildings?.length ?? 0}|${roads[0].x1.toFixed(1)},${roads[0].z1.toFixed(1)}|${mid.x1.toFixed(1)},${mid.z1.toFixed(1)}|${roads[roads.length - 1].x2.toFixed(1)},${roads[roads.length - 1].z2.toFixed(1)}`;
    if (fp === this.placementFingerprint && this.placedStations.length > 0) return;
    this.placementFingerprint = fp;
    this.lastRoads = roads as RoadSegmentIndex[];
    if (buildings !== undefined) {
      this.lastBuildings = buildings as BuildingCollider[];
    }
    if (this.rawDocks.length > 0) {
      this.rebuild(false);
    }
  }

  getPlacedStations(): readonly PlacedBixiStation[] {
    return this.placedStations;
  }

  getColliders(): BuildingCollider[] {
    return this.colliders;
  }

  private disposeGroup(): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    for (const child of this.group.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.dispose();
      }
      if (child instanceof THREE.Mesh) {
        if (child.geometry && !geos.has(child.geometry)) {
          geos.add(child.geometry);
          child.geometry.dispose();
        }
        const arr = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of arr) {
          if (!m || mats.has(m)) continue;
          mats.add(m);
          if ('map' in m && m.map instanceof THREE.Texture) texs.add(m.map);
          if ('emissiveMap' in m && m.emissiveMap instanceof THREE.Texture) texs.add(m.emissiveMap);
          m.dispose();
        }
      }
    }
    for (const t of texs) t.dispose();
    this.group.clear();
    // Bike geometries are recreated per rebuild inside disposeGroup so dispose() leaves nothing dangling
    this.bikeGeos = null;
  }

  private rebuild(_forceRawFallback: boolean): void {
    this.disposeGroup();
    this.placedStations = [];
    this.colliders = [];

    if (this.rawDocks.length === 0) return;

    const placed: PlacedBixiStation[] = [];
    const hasRoads = this.lastRoads.length > 0;

    for (let i = 0; i < this.rawDocks.length; i++) {
      const dock = this.rawDocks[i];
      if (hasRoads) {
        const snap = snapStationToRoad(
          dock,
          this.lastRoads,
          this.lastBuildings,
          this.terrain.getHeight(dock.x, dock.z),
        );
        if (snap) {
          // Re-sample terrain elevation at the exact snapped curb coordinates!
          snap.y = this.terrain.getHeight(snap.x, snap.z) + snap.yOffset;
          placed.push(snap);
        }
      } else {
        // Fallback before first road chunk arrives: still render stations aligned to default grid
        const dockCount = computeDockCount(dock.capacity);
        const railLen = computeRailLength(dockCount);
        const { classicCount, ebikeCount } = allocateDockedBikes(dock, dockCount);
        const bikeLocalXs: number[] = [];
        for (let k = 0; k < classicCount + ebikeCount; k++) {
          bikeLocalXs.push(computeDockLocalX(k, dockCount));
        }
        const y = this.terrain.getHeight(dock.x, dock.z) + Y_OFF_SIDEWALK;
        placed.push({
          dock,
          x: dock.x,
          z: dock.z,
          y,
          rotY: 0,
          tangentX: 1,
          tangentZ: 0,
          surface: 'sidewalk',
          yOffset: Y_OFF_SIDEWALK,
          roadWidthM: 0,
          centerDistM: 0,
          dockCount,
          railLengthM: railLen,
          classicCount,
          ebikeCount,
          bikeLocalXs,
          snapped: false,
        });
      }
    }

    this.placedStations = placed;
    if (placed.length === 0) return;

    // Build colliders for all placed stations
    this.colliders = placed.map(buildStationCollider);

    // Count totals for InstancedMesh allocation
    let totalDocks = 0;
    let totalClassic = 0;
    let totalEbike = 0;
    for (let i = 0; i < placed.length; i++) {
      totalDocks += placed[i].dockCount;
      totalClassic += placed[i].classicCount;
      totalEbike += placed[i].ebikeCount;
    }
    const totalBikes = totalClassic + totalEbike;

    // Shared materials (grey anodized aluminium, red BIXI branding, charcoal/red classic, blue/grey e-bike)
    const aluMat = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.42,
      metalness: 0.56,
    });
    const kioskBodyMat = new THREE.MeshStandardMaterial({
      color: 0x7c8692,
      roughness: 0.38,
      metalness: 0.58,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.48,
      metalness: 0.45,
    });
    const redBrandMat = new THREE.MeshStandardMaterial({
      color: 0xd92d38,
      roughness: 0.32,
      metalness: 0.12,
    });
    const screenTex = createKioskScreenTexture();
    const screenMat = new THREE.MeshStandardMaterial({
      color: screenTex ? 0xffffff : 0x38bdf8,
      emissive: screenTex ? 0xffffff : 0x0ea5e9,
      emissiveIntensity: 0.52,
      roughness: 0.22,
      metalness: 0.1,
      ...(screenTex ? { map: screenTex, emissiveMap: screenTex } : {}),
    });
    const solarTex = createSolarPanelTexture();
    const solarMat = new THREE.MeshStandardMaterial({
      color: solarTex ? 0xffffff : 0x172554,
      roughness: 0.22,
      metalness: 0.65,
      ...(solarTex ? { map: solarTex } : {}),
    });
    const ledGreenMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 0.8,
      roughness: 0.3,
    });
    const ledRedMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.65,
      roughness: 0.3,
    });

    // Classic BIXI: charcoal/dark grey frame + red brand accents
    const classicFrameMat = new THREE.MeshStandardMaterial({
      color: 0x2f353d,
      roughness: 0.42,
      metalness: 0.52,
    });
    // E-BIXI: electric blue frame + dark grey accents
    const ebikeFrameMat = new THREE.MeshStandardMaterial({
      color: 0x0080ff,
      roughness: 0.30,
      metalness: 0.46,
    });
    const bikeCommonMat = new THREE.MeshStandardMaterial({
      color: 0x171a1f,
      roughness: 0.72,
      metalness: 0.15,
    });

    // Base geometry primitives
    const basePlateGeo = new THREE.BoxGeometry(1, RAIL_HEIGHT_M, RAIL_DEPTH_M);
    const railEdgeGeo = new THREE.BoxGeometry(1, 0.045, 0.055);
    const dockPostGeo = new THREE.BoxGeometry(0.12, 0.62, 0.17);
    const dockSlotGeo = new THREE.BoxGeometry(0.08, 0.20, 0.07);
    const ledGeo = new THREE.BoxGeometry(0.07, 0.03, 0.035);

    const kioskPlinthGeo = new THREE.BoxGeometry(0.76, 0.10, 0.58);
    const kioskBodyGeo = new THREE.BoxGeometry(0.56, 2.12, 0.36);
    const kioskStripeGeo = new THREE.BoxGeometry(0.58, 0.16, 0.38);
    const kioskScreenGeo = new THREE.PlaneGeometry(0.42, 0.64);
    const kioskMastGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.38, 8);
    const solarFrameGeo = new THREE.BoxGeometry(0.74, 0.04, 0.62);
    const solarCellGeo = new THREE.PlaneGeometry(0.66, 0.54);

    const n = placed.length;
    const basePlates = new THREE.InstancedMesh(basePlateGeo, aluMat, n);
    const railEdges = new THREE.InstancedMesh(railEdgeGeo, darkMetalMat, n);
    const kioskPlinths = new THREE.InstancedMesh(kioskPlinthGeo, aluMat, n);
    const kioskBodies = new THREE.InstancedMesh(kioskBodyGeo, kioskBodyMat, n);
    const kioskStripes = new THREE.InstancedMesh(kioskStripeGeo, redBrandMat, n);
    const kioskScreens = new THREE.InstancedMesh(kioskScreenGeo, screenMat, n * 2);
    const kioskMasts = new THREE.InstancedMesh(kioskMastGeo, darkMetalMat, n);
    const solarFrames = new THREE.InstancedMesh(solarFrameGeo, aluMat, n);
    const solarCells = new THREE.InstancedMesh(solarCellGeo, solarMat, n);

    const dockPosts = new THREE.InstancedMesh(dockPostGeo, aluMat, Math.max(1, totalDocks));
    const dockSlots = new THREE.InstancedMesh(dockSlotGeo, darkMetalMat, Math.max(1, totalDocks));
    const greenLeds = new THREE.InstancedMesh(ledGeo, ledGreenMat, Math.max(1, totalBikes));
    const redLeds = new THREE.InstancedMesh(ledGeo, ledRedMat, Math.max(1, totalDocks - totalBikes));
    dockPosts.count = totalDocks;
    dockSlots.count = totalDocks;
    greenLeds.count = totalBikes;
    redLeds.count = Math.max(0, totalDocks - totalBikes);

    basePlates.receiveShadow = true;
    kioskBodies.castShadow = true;
    dockPosts.castShadow = true;

    const bikeGeos = buildDockedBikeGeometries();
    this.bikeGeos = bikeGeos;

    const classicFrames = new THREE.InstancedMesh(bikeGeos.classicFrame, classicFrameMat, Math.max(1, totalClassic));
    const classicAccents = new THREE.InstancedMesh(bikeGeos.classicAccent, redBrandMat, Math.max(1, totalClassic));
    const ebikeFrames = new THREE.InstancedMesh(bikeGeos.ebikeFrame, ebikeFrameMat, Math.max(1, totalEbike));
    const ebikeAccents = new THREE.InstancedMesh(bikeGeos.ebikeAccent, darkMetalMat, Math.max(1, totalEbike));
    const bikeCommons = new THREE.InstancedMesh(bikeGeos.common, bikeCommonMat, Math.max(1, totalBikes));

    classicFrames.count = totalClassic;
    classicAccents.count = totalClassic;
    ebikeFrames.count = totalEbike;
    ebikeAccents.count = totalEbike;
    bikeCommons.count = totalBikes;

    const dummy = new THREE.Object3D();
    const flipYQ = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI);
    const tiltQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.38, 0, 0));
    const cellFlatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI * 0.5, 0, 0));
    const stationQ = new THREE.Quaternion();
    const tmpQ = new THREE.Quaternion();
    const worldPos = new THREE.Vector3();

    const setLocal = (
      mesh: THREE.InstancedMesh,
      idx: number,
      st: PlacedBixiStation,
      lx: number,
      ly: number,
      lz: number,
      sx = 1,
      sy = 1,
      sz = 1,
      localQ?: THREE.Quaternion,
    ) => {
      const [wx, wz] = localToWorld(st.x, st.z, st.rotY, lx, lz);
      worldPos.set(wx, st.y + ly, wz);
      stationQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, st.rotY);
      if (localQ) {
        tmpQ.multiplyQuaternions(stationQ, localQ);
      } else {
        tmpQ.copy(stationQ);
      }
      dummy.position.copy(worldPos);
      dummy.quaternion.copy(tmpQ);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    };

    let dockIdx = 0;
    let gLedIdx = 0;
    let rLedIdx = 0;
    let cIdx = 0;
    let eIdx = 0;
    let bCommonIdx = 0;

    for (let i = 0; i < n; i++) {
      const st = placed[i];
      const railLen = st.railLengthM;
      const kioskLX = -railLen * 0.5 - KIOSK_GAP_M;

      // Anodized aluminium base plate + rear bumper strip
      setLocal(basePlates, i, st, 0, RAIL_HEIGHT_M * 0.5, 0, railLen, 1, 1);
      setLocal(railEdges, i, st, 0, RAIL_HEIGHT_M + 0.02, -RAIL_DEPTH_M * 0.5 + 0.04, railLen, 1, 1);

      // Terminal kiosk at rail end
      setLocal(kioskPlinths, i, st, kioskLX, 0.05, 0);
      setLocal(kioskBodies, i, st, kioskLX, 1.12, 0);
      setLocal(kioskStripes, i, st, kioskLX, 1.94, 0);
      // Illuminated touchscreen/map panels facing both sidewalk (+Z) and street (-Z)
      setLocal(kioskScreens, i * 2, st, kioskLX, 1.38, 0.184);
      setLocal(kioskScreens, i * 2 + 1, st, kioskLX, 1.38, -0.184, 1, 1, 1, flipYQ);
      // Photovoltaic solar panel tilted on mast above kiosk (cells seated cleanly on top normal of tilted frame)
      setLocal(kioskMasts, i, st, kioskLX, 2.34, 0);
      setLocal(solarFrames, i, st, kioskLX, 2.54, 0.02, 1, 1, 1, tiltQ);
      const cellQ = new THREE.Quaternion().multiplyQuaternions(tiltQ, cellFlatQ);
      const cellNormalOff = 0.022;
      setLocal(
        solarCells,
        i,
        st,
        kioskLX,
        2.54 + cellNormalOff * Math.cos(0.38),
        0.02 - cellNormalOff * Math.sin(0.38),
        1,
        1,
        1,
        cellQ,
      );

      // Dock posts spaced at exact 0.85 m along rail
      const totalDocked = st.classicCount + st.ebikeCount;
      for (let k = 0; k < st.dockCount; k++) {
        const lx = computeDockLocalX(k, st.dockCount);
        setLocal(dockPosts, dockIdx, st, lx, RAIL_HEIGHT_M + 0.31, DOCK_POST_LOCAL_Z);
        setLocal(dockSlots, dockIdx, st, lx, RAIL_HEIGHT_M + 0.35, DOCK_POST_LOCAL_Z + 0.08);
        dockIdx++;

        if (k < totalDocked) {
          setLocal(greenLeds, gLedIdx++, st, lx, RAIL_HEIGHT_M + 0.59, DOCK_POST_LOCAL_Z + 0.088);
          const isClassic = k < st.classicCount;
          // Bike front wheel nests flush into dock post slot at DOCK_POST_LOCAL_Z + 0.08
          const bikeOriginZ = DOCK_POST_LOCAL_Z + 0.04;
          if (isClassic) {
            setLocal(classicFrames, cIdx, st, lx, 0, bikeOriginZ);
            setLocal(classicAccents, cIdx, st, lx, 0, bikeOriginZ);
            cIdx++;
          } else {
            setLocal(ebikeFrames, eIdx, st, lx, 0, bikeOriginZ);
            setLocal(ebikeAccents, eIdx, st, lx, 0, bikeOriginZ);
            eIdx++;
          }
          setLocal(bikeCommons, bCommonIdx++, st, lx, 0, bikeOriginZ);
        } else {
          setLocal(redLeds, rLedIdx++, st, lx, RAIL_HEIGHT_M + 0.59, DOCK_POST_LOCAL_Z + 0.088);
        }
      }
    }

    const meshesToAdd: THREE.InstancedMesh[] = [
      basePlates,
      railEdges,
      kioskPlinths,
      kioskBodies,
      kioskStripes,
      kioskScreens,
      kioskMasts,
      solarFrames,
      solarCells,
      dockPosts,
      dockSlots,
    ];
    if (totalBikes > 0) {
      meshesToAdd.push(greenLeds, bikeCommons);
    } else {
      greenLeds.dispose();
      bikeCommons.dispose();
      ledGreenMat.dispose();
      bikeCommonMat.dispose();
      bikeGeos.common.dispose();
    }
    if (totalDocks - totalBikes > 0) {
      meshesToAdd.push(redLeds);
    } else {
      redLeds.dispose();
      ledRedMat.dispose();
    }
    if (totalClassic > 0) {
      meshesToAdd.push(classicFrames, classicAccents);
    } else {
      classicFrames.dispose();
      classicAccents.dispose();
      classicFrameMat.dispose();
      bikeGeos.classicFrame.dispose();
      bikeGeos.classicAccent.dispose();
    }
    if (totalEbike > 0) {
      meshesToAdd.push(ebikeFrames, ebikeAccents);
    } else {
      ebikeFrames.dispose();
      ebikeAccents.dispose();
      ebikeFrameMat.dispose();
      bikeGeos.ebikeFrame.dispose();
      bikeGeos.ebikeAccent.dispose();
    }

    for (const m of meshesToAdd) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      this.group.add(m);
    }
  }

  dispose(): void {
    this.disposeGroup();
    if (this.bikeGeos) {
      this.bikeGeos.classicFrame.dispose();
      this.bikeGeos.classicAccent.dispose();
      this.bikeGeos.ebikeFrame.dispose();
      this.bikeGeos.ebikeAccent.dispose();
      this.bikeGeos.common.dispose();
      this.bikeGeos = null;
    }
    this.rawDocks = [];
    this.lastRoads = [];
    this.placedStations = [];
    this.colliders = [];
  }
}
