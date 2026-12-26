import type { BuildingCollider } from './collision';
import type { TerrainHeightSampler } from './terrainHeight';

/**
 * Pure, DOM-free and Three.js-free single source of truth for the Lachine Canal:
 *  - Verified 16-point zero-building centerline (`z <= 2680`, zero bike-path overlap)
 *  - Dense station generator with 5-point cross-section water height (`max + 0.22 m`)
 *  - Bridge & Écluse Saint-Gabriel coordinates
 *  - Nearest-canal & stone-coping height samplers (for landmarks & perched squirrels)
 *  - Solid retaining-wall canal colliders + Peel Basin water polygon (split cleanly at bridges)
 *  - Arched footbridge deck & approach-ramp elevation sampler
 */

/**
 * Verified 16-point zero-building Lachine Canal centerline: `[x, z, halfWidthM]`.
 * Runs strictly inside `z <= 2680` from `(-308, 2672)` through the narrow Saint-Gabriel
 * lockhouses `(185.5, 2144.8)` and Écluse Saint-Gabriel `(266.0, 2085.0)` into Peel Basin
 * `(975.0, 1542.0)` with zero submerged buildings and zero bike-path overlap.
 */
export const LACHINE_CANAL_CTRL: ReadonlyArray<readonly [number, number, number]> = [
  [-308.0, 2672.0, 18.0], // West terminus cleanly inside z <= 2680 (north of Rue Charlevoix)
  [-225.0, 2576.0, 18.5], // Midpoint between Piste Atwater - Des Seigneurs (NW) & Piste multifonctionnelle (SE)
  [-124.0, 2462.0, 18.5],
  [-24.0, 2350.0, 18.5],
  [74.0, 2248.0, 18.0],
  [142.0, 2180.0, 14.0], // Rue des Seigneurs approach
  [185.5, 2144.8, 5.3], // Narrow lock approach clearing lockhouses 0_3 b[84] (+1.43m) & b[79] (+1.15m)
  [224.0, 2112.0, 13.0], // Opening into Écluse Saint-Gabriel chamber
  [266.0, 2085.0, 17.5], // Écluse Saint-Gabriel lock chamber center
  [342.0, 2036.0, 19.5], // Passerelle des Seigneurs / Hall crossing
  [445.0, 1940.0, 21.5], // Griffintown main channel
  [586.0, 1824.0, 21.5], // Mid Griffintown promenade
  [722.0, 1718.0, 21.5], // Lachine Canal spawn waterfront straightaway
  [832.0, 1638.0, 20.5], // Pont / Passerelle Wellington crossing
  [915.0, 1580.0, 21.5], // Approaching Peel Basin
  [975.0, 1542.0, 25.0], // Seamless flare into Peel Basin (1_2 a[11])
];

/**
 * Outer offset past water edge `hw` matching dressed Montreal greystone wall center (±(hw+0.6))
 * + coping half-width (0.7m -> outer coping edge ±(hw+1.3m)).
 */
export const LACHINE_CANAL_WALL_OUTER_PAD_M = 1.25;

/** Height of dressed stone coping top above canal water surface `waterY` (meters). */
export const LACHINE_CANAL_COPING_HEIGHT_M = 1.22;

/** Default dense station subdivision spacing along canal control segments (meters). */
export const LACHINE_CANAL_STATION_SPACING_M = 18;

/**
 * Exact 27-vertex Peel Basin water perimeter extracted from `public/chunks/1_2.json` (`areaKind = 2`).
 * Overlaps the canal mouth `(975, 1542)` seamlessly while remaining `>= 4.24 m` clear of surrounding
 * Peel Basin promenades.
 */
export const PEEL_BASIN_WATER_FLAT: readonly number[] = [
  948.5, 1509.2, 977.2, 1577.8, 1002.7, 1573.2, 1036.6, 1581.3, 1039.0, 1572.7,
  1133.6, 1571.8, 1151.0, 1561.3, 1163.2, 1560.1, 1223.8, 1566.3, 1231.0, 1490.6,
  1186.7, 1429.0, 1177.8, 1409.2, 1177.8, 1396.8, 1229.1, 1120.8, 1237.8, 1106.3,
  1270.5, 1093.0, 1284.3, 998.9, 1269.7, 997.0, 1255.1, 1074.6, 1245.7, 1070.0,
  1249.5, 1007.9, 1242.3, 1012.5, 1235.0, 1007.2, 1232.7, 1038.0, 1216.4, 1036.4,
  1164.2, 1326.9, 989.8, 1474.8,
];

export interface EcluseSaintGabrielSpec {
  readonly id: 'ecluse-saint-gabriel';
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** Retaining-wall exclusion half-length along the canal centerline (meters). */
  readonly wallGapRadiusM: number;
}

export const ECLUSE_SAINT_GABRIEL: EcluseSaintGabrielSpec = {
  id: 'ecluse-saint-gabriel',
  name: 'Écluse Saint-Gabriel',
  x: 266.0,
  z: 2085.0,
  wallGapRadiusM: 17.5,
};

export type CanalBridgeId =
  | 'passerelle-seigneurs'
  | 'rue-wellington'
  | 'passerelle-wellington';

export interface CanalBridgeSpec {
  readonly id: CanalBridgeId;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** Half-width of open collider crossing corridor along canal tangent (meters). */
  readonly halfWidthM: number;
  /** Deck width (meters) for visual bridge rendering & deck elevation queries. */
  readonly deckWidthM: number;
  /** Parabolic bowstring arch height above water (meters), 0 for street-level crossing. */
  readonly archHeightM: number;
  /** Main-span deck clearance above water surface (meters), 0 for street-level crossing. */
  readonly deckClearanceM: number;
  /** True when the visual stone retaining wall pauses across this crossing. */
  readonly pauseVisualWall: boolean;
  /** True for elevated arched pedestrian/cyclist footbridges with bank approach ramps. */
  readonly isArchedFootbridge: boolean;
}

export const LACHINE_CANAL_BRIDGES: readonly CanalBridgeSpec[] = [
  {
    id: 'passerelle-seigneurs',
    name: 'Passerelle des Seigneurs / Hall',
    x: 342.0,
    z: 2036.0,
    halfWidthM: 3.2,
    deckWidthM: 4.4,
    archHeightM: 11.4,
    deckClearanceM: 4.75,
    pauseVisualWall: false,
    isArchedFootbridge: true,
  },
  {
    id: 'rue-wellington',
    name: 'Rue Wellington',
    x: 830.6,
    z: 1639.0,
    halfWidthM: 7.0,
    deckWidthM: 11.5,
    archHeightM: 0,
    deckClearanceM: 0,
    pauseVisualWall: true,
    isArchedFootbridge: false,
  },
  {
    id: 'passerelle-wellington',
    name: 'Pont / Passerelle Wellington',
    x: 832.0,
    z: 1638.0,
    halfWidthM: 3.2,
    deckWidthM: 6.4,
    archHeightM: 12.6,
    deckClearanceM: 4.75,
    pauseVisualWall: true,
    isArchedFootbridge: true,
  },
];

export interface LachineCanalStation {
  readonly x: number;
  readonly z: number;
  /** Water surface half-width (meters). */
  readonly hw: number;
  /** Water surface elevation Y (5-point cross-section max + 0.22 m when terrain provided, else 0). */
  readonly y: number;
  /** Dressed stone coping top elevation Y (`y + 1.22 m`). */
  readonly copingY: number;
  /** Unit tangent along canal downstream toward Peel Basin. */
  readonly tx: number;
  readonly tz: number;
  /** Unit cross-bank normal (`-N` = Griffintown north bank, `+N` = south bank). */
  readonly nx: number;
  readonly nz: number;
  /** Cumulative arc length from west terminus `(-308, 2672)` in meters. */
  readonly dist: number;
}

export interface LachineCanalSample {
  /** Distance from `(x, z)` to nearest point on canal centerline (meters, `>= 0`). */
  readonly distCenter: number;
  /** Signed distance past water edge (`distCenter - hw`; negative in water, positive on walls/banks). */
  readonly edgeDist: number;
  /** Signed lateral coordinate along canal normal (`+N` = south bank, `-N` = north bank). */
  readonly signedOffset: number;
  /** Nearest canal centerline point X (meters). */
  readonly centerX: number;
  /** Nearest canal centerline point Z (meters). */
  readonly centerZ: number;
  /** Interpolated canal water surface elevation Y (meters). */
  readonly waterY: number;
  /** Interpolated stone coping top elevation Y (`waterY + 1.22 m`). */
  readonly copingY: number;
  /** Interpolated canal water half-width at nearest point (meters). */
  readonly hw: number;
  /** Unit tangent along canal downstream toward Peel Basin. */
  readonly tx: number;
  readonly tz: number;
  /** Unit cross-bank normal (`-N` = Griffintown north bank, `+N` = south bank). */
  readonly nx: number;
  readonly nz: number;
  /** Continuous arc-length along canal centerline from west terminus (meters). */
  readonly arcS: number;
}

function sampleStationWaterY(
  x: number,
  z: number,
  hw: number,
  nx: number,
  nz: number,
  terrain: TerrainHeightSampler,
): number {
  return (
    Math.max(
      terrain.getHeight(x - nx * hw, z - nz * hw),
      terrain.getHeight(x - nx * hw * 0.5, z - nz * hw * 0.5),
      terrain.getHeight(x, z),
      terrain.getHeight(x + nx * hw * 0.5, z + nz * hw * 0.5),
      terrain.getHeight(x + nx * hw, z + nz * hw),
    ) + 0.22
  );
}

/**
 * Subdivide `LACHINE_CANAL_CTRL` into dense stations (`~18 m` default spacing) with unit tangents,
 * cross-bank normals, cumulative arc length, and 5-point cross-section water elevations
 * (`max + 0.22 m` when `terrain` is provided) so terrain never pokes through water.
 */
export function buildLachineCanalStations(
  terrain?: TerrainHeightSampler,
  targetSpacingM = LACHINE_CANAL_STATION_SPACING_M,
): LachineCanalStation[] {
  const safeSpacing = Math.max(4, targetSpacingM);
  const raw: Array<{ x: number; z: number; hw: number; dist: number }> = [];
  let cumDist = 0;

  for (let i = 0; i < LACHINE_CANAL_CTRL.length - 1; i++) {
    const [x0, z0, hw0] = LACHINE_CANAL_CTRL[i];
    const [x1, z1, hw1] = LACHINE_CANAL_CTRL[i + 1];
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    const subSteps = Math.max(2, Math.round(segLen / safeSpacing));
    for (let s = 0; s < subSteps; s++) {
      const t = s / subSteps;
      raw.push({
        x: x0 + (x1 - x0) * t,
        z: z0 + (z1 - z0) * t,
        hw: hw0 + (hw1 - hw0) * t,
        dist: cumDist + segLen * t,
      });
    }
    cumDist += segLen;
  }

  const lastCtrl = LACHINE_CANAL_CTRL[LACHINE_CANAL_CTRL.length - 1];
  raw.push({ x: lastCtrl[0], z: lastCtrl[1], hw: lastCtrl[2], dist: cumDist });

  return raw.map((st, idx) => {
    const prev = raw[Math.max(0, idx - 1)];
    const next = raw[Math.min(raw.length - 1, idx + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    const y = terrain ? sampleStationWaterY(st.x, st.z, st.hw, nx, nz, terrain) : 0;
    return {
      x: st.x,
      z: st.z,
      hw: st.hw,
      y,
      copingY: y + LACHINE_CANAL_COPING_HEIGHT_M,
      tx,
      tz,
      nx,
      nz,
      dist: st.dist,
    };
  });
}

let cachedBaseStations: readonly LachineCanalStation[] | null = null;

function getBaseCanalStations(): readonly LachineCanalStation[] {
  if (!cachedBaseStations) {
    cachedBaseStations = buildLachineCanalStations();
  }
  return cachedBaseStations;
}

interface ProjectedSegmentHit {
  segIndex: number;
  t: number;
  centerX: number;
  centerZ: number;
  distCenter: number;
}

function findNearestStationSegment(
  x: number,
  z: number,
  stations: readonly LachineCanalStation[],
): ProjectedSegmentHit {
  let bestDistSq = Infinity;
  let bestIndex = 0;
  let bestT = 0;
  let bestCx = stations[0].x;
  let bestCz = stations[0].z;

  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t =
      lenSq > 1e-9
        ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq))
        : 0;
    const cx = a.x + dx * t;
    const cz = a.z + dz * t;
    const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIndex = i;
      bestT = t;
      bestCx = cx;
      bestCz = cz;
    }
  }

  return {
    segIndex: bestIndex,
    t: bestT,
    centerX: bestCx,
    centerZ: bestCz,
    distCenter: Math.sqrt(bestDistSq),
  };
}

/**
 * Sample the nearest point along the Lachine Canal centerline and interpolate local water height,
 * coping height, half-width, unit frame `(tx, tz, nx, nz)`, and cumulative arc-length `arcS`.
 */
export function sampleLachineCanalNearest(
  x: number,
  z: number,
  stations?: readonly LachineCanalStation[],
): LachineCanalSample {
  const list = stations && stations.length >= 2 ? stations : getBaseCanalStations();
  const hit = findNearestStationSegment(x, z, list);
  const a = list[hit.segIndex];
  const b = list[hit.segIndex + 1];
  const t = hit.t;

  const hw = a.hw + (b.hw - a.hw) * t;
  const waterY = a.y + (b.y - a.y) * t;
  const arcS = a.dist + (b.dist - a.dist) * t;

  let tx = a.tx + (b.tx - a.tx) * t;
  let tz = a.tz + (b.tz - a.tz) * t;
  const tLen = Math.hypot(tx, tz) || 1;
  tx /= tLen;
  tz /= tLen;
  const nx = -tz;
  const nz = tx;

  const signedOffset = (x - hit.centerX) * nx + (z - hit.centerZ) * nz;

  return {
    distCenter: hit.distCenter,
    edgeDist: hit.distCenter - hw,
    signedOffset,
    centerX: hit.centerX,
    centerZ: hit.centerZ,
    waterY,
    copingY: waterY + LACHINE_CANAL_COPING_HEIGHT_M,
    hw,
    tx,
    tz,
    nx,
    nz,
    arcS,
  };
}

/**
 * Sample the exact top elevation (`waterY + 1.22 m`) of the dressed Montreal greystone canal coping
 * nearest to `(x, z)`. Used to perch Lachine Canal squirrels cleanly on the north retaining wall.
 */
export function sampleLachineCanalCopingY(
  x: number,
  z: number,
  terrain: TerrainHeightSampler,
  stations?: readonly LachineCanalStation[],
): number {
  if (stations && stations.length >= 2) {
    return sampleLachineCanalNearest(x, z, stations).copingY;
  }
  const base = getBaseCanalStations();
  const hit = findNearestStationSegment(x, z, base);
  const a = base[hit.segIndex];
  const b = base[hit.segIndex + 1];
  const ya = sampleStationWaterY(a.x, a.z, a.hw, a.nx, a.nz, terrain);
  const yb = sampleStationWaterY(b.x, b.z, b.hw, b.nx, b.nz, terrain);
  return ya + (yb - ya) * hit.t + LACHINE_CANAL_COPING_HEIGHT_M;
}

/**
 * Project any world `(x, z)` onto the Lachine Canal centerline and return its continuous arc-length (m).
 */
export function projectPointOntoCanalArcLength(
  stations: readonly LachineCanalStation[],
  x: number,
  z: number,
): number {
  const list = stations.length >= 2 ? stations : getBaseCanalStations();
  const hit = findNearestStationSegment(x, z, list);
  const a = list[hit.segIndex];
  const b = list[hit.segIndex + 1];
  return a.dist + (b.dist - a.dist) * hit.t;
}

function interpolateStationAtArc(
  stations: readonly LachineCanalStation[],
  arcS: number,
): LachineCanalStation {
  if (arcS <= stations[0].dist) return stations[0];
  const last = stations[stations.length - 1];
  if (arcS >= last.dist) return last;

  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    if (arcS >= a.dist && arcS <= b.dist) {
      const span = b.dist - a.dist;
      const t = span > 1e-9 ? (arcS - a.dist) / span : 0;
      let tx = a.tx + (b.tx - a.tx) * t;
      let tz = a.tz + (b.tz - a.tz) * t;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const y = a.y + (b.y - a.y) * t;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        hw: a.hw + (b.hw - a.hw) * t,
        y,
        copingY: y + LACHINE_CANAL_COPING_HEIGHT_M,
        tx,
        tz,
        nx: -tz,
        nz: tx,
        dist: arcS,
      };
    }
  }
  return last;
}

function makeColliderFromFlat(flat: readonly number[]): BuildingCollider {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i];
    const z = flat[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    flat: Array.from(flat),
  };
}

function buildCanalSectionCollider(
  stations: readonly LachineCanalStation[],
  sStart: number,
  sEnd: number,
  outerPadM: number,
): BuildingCollider {
  const sectionStations: LachineCanalStation[] = [interpolateStationAtArc(stations, sStart)];
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (st.dist > sStart + 0.25 && st.dist < sEnd - 0.25) {
      sectionStations.push(st);
    }
  }
  sectionStations.push(interpolateStationAtArc(stations, sEnd));

  const flat: number[] = [];
  // North bank (-N) forward from west to east
  for (let i = 0; i < sectionStations.length; i++) {
    const st = sectionStations[i];
    const off = st.hw + outerPadM;
    flat.push(st.x - st.nx * off, st.z - st.nz * off);
  }
  // South bank (+N) backward from east to west
  for (let i = sectionStations.length - 1; i >= 0; i--) {
    const st = sectionStations[i];
    const off = st.hw + outerPadM;
    flat.push(st.x + st.nx * off, st.z + st.nz * off);
  }

  return makeColliderFromFlat(flat);
}

/**
 * Build solid `BuildingCollider[]` polygons covering the Lachine Canal water channel
 * (outer edges aligned to the greystone retaining wall coping at `±(hw + 1.25 m)`) split
 * cleanly at all bridge / street crossings in `LACHINE_CANAL_BRIDGES` (`±3.2 m` at arched
 * footbridges, `±7.0 m` at Rue Wellington, merging overlapping intervals cleanly), plus the
 * exact 27-vertex Peel Basin water polygon.
 */
export function buildLachineCanalColliders(
  stations?: readonly LachineCanalStation[],
): BuildingCollider[] {
  const list = stations && stations.length >= 2 ? stations : getBaseCanalStations();
  const totalArc = list[list.length - 1].dist;

  // Compute and merge bridge crossing gap intervals along canal arc-length
  const rawGaps = LACHINE_CANAL_BRIDGES.map((b) => {
    const centerS = projectPointOntoCanalArcLength(list, b.x, b.z);
    return {
      start: Math.max(0, centerS - b.halfWidthM),
      end: Math.min(totalArc, centerS + b.halfWidthM),
    };
  }).sort((a, b) => a.start - b.start);

  const mergedGaps: Array<{ start: number; end: number }> = [];
  for (const g of rawGaps) {
    const prev = mergedGaps[mergedGaps.length - 1];
    if (prev && g.start <= prev.end + 0.5) {
      prev.end = Math.max(prev.end, g.end);
    } else {
      mergedGaps.push({ start: g.start, end: g.end });
    }
  }

  const colliders: BuildingCollider[] = [];
  let cursor = 0;
  for (const gap of mergedGaps) {
    if (gap.start - cursor > 1.0) {
      colliders.push(
        buildCanalSectionCollider(list, cursor, gap.start, LACHINE_CANAL_WALL_OUTER_PAD_M),
      );
    }
    cursor = Math.max(cursor, gap.end);
  }
  if (totalArc - cursor > 1.0) {
    colliders.push(
      buildCanalSectionCollider(list, cursor, totalArc, LACHINE_CANAL_WALL_OUTER_PAD_M),
    );
  }

  // Append exact 27-vertex Peel Basin water polygon
  colliders.push(makeColliderFromFlat(PEEL_BASIN_WATER_FLAT));

  return colliders;
}

/**
 * Coarse world-space bounding box enclosing all Lachine Canal & Peel Basin colliders
 * for O(1) fast-path rejection outside Griffintown / Little Burgundy / Old Port.
 */
export const LACHINE_CANAL_COLLIDERS_BOUNDS = {
  minX: -360,
  maxX: 1300,
  minZ: 980,
  maxZ: 2720,
} as const;

interface CachedFootbridgeFrame {
  readonly spec: CanalBridgeSpec;
  readonly centerX: number;
  readonly centerZ: number;
  readonly hw: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
  readonly halfSpan: number;
  readonly halfCorridorW: number;
}

const ARCH_RAMP_LEN_M = 11.0;
const ARCH_TOE_BLEND_M = 2.5;
let cachedFootbridgeFrames: readonly CachedFootbridgeFrame[] | null = null;

function getFootbridgeFrames(): readonly CachedFootbridgeFrame[] {
  if (!cachedFootbridgeFrames) {
    const base = getBaseCanalStations();
    cachedFootbridgeFrames = LACHINE_CANAL_BRIDGES.filter((b) => b.isArchedFootbridge).map(
      (spec) => {
        const sample = sampleLachineCanalNearest(spec.x, spec.z, base);
        return {
          spec,
          centerX: sample.centerX,
          centerZ: sample.centerZ,
          hw: sample.hw,
          tx: sample.tx,
          tz: sample.tz,
          nx: sample.nx,
          nz: sample.nz,
          halfSpan: sample.hw + 4.25,
          halfCorridorW: spec.deckWidthM * 0.5 + 0.4,
        };
      },
    );
  }
  return cachedFootbridgeFrames;
}

/**
 * Compute arched footbridge deck elevation (relative to canal water `stY`) at local cross-canal
 * coordinate `u`, matching `MontrealLandmarks.buildCanalFootbridge()`.
 */
export function evaluateArchedBridgeLocalDeckY(
  absU: number,
  halfSpan: number,
  deckClearanceM = 4.75,
): number {
  const crownEnd = halfSpan * 0.72;
  if (absU <= crownEnd) {
    const t = absU / crownEnd;
    return deckClearanceM + 0.55 * (1 - t * t);
  }
  const t = Math.min(1, (absU - crownEnd) / (halfSpan * 0.28 + 10));
  return deckClearanceM * (1 - t * 0.76);
}

/**
 * Sample the elevated arched bridge deck & smooth approach ramp elevation when `(x, z)` is on
 * Passerelle des Seigneurs / Hall or Pont / Passerelle Wellington.
 *
 * Returns `null` when `(x, z)` is outside both arched bridge decks and ramps (with O(1) AABB reject).
 */
export function sampleLachineBridgeDeckY(
  x: number,
  z: number,
  terrain: TerrainHeightSampler,
  stations?: readonly LachineCanalStation[],
): number | null {
  const frames = getFootbridgeFrames();
  let bestDeckY: number | null = null;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const maxReach = f.halfSpan + ARCH_RAMP_LEN_M + ARCH_TOE_BLEND_M;
    const dx = x - f.centerX;
    const dz = z - f.centerZ;
    if (Math.abs(dx) > maxReach + 4 || Math.abs(dz) > maxReach + 4) {
      continue;
    }

    // Local bridge coordinates: u across canal (+N south, -N north), v along canal tangent
    const u = dx * f.nx + dz * f.nz;
    const v = dx * f.tx + dz * f.tz;
    const absU = Math.abs(u);
    if (Math.abs(v) > f.halfCorridorW || absU > maxReach) {
      continue;
    }

    const waterY =
      stations && stations.length >= 2
        ? sampleLachineCanalNearest(f.centerX, f.centerZ, stations).waterY
        : sampleStationWaterY(f.centerX, f.centerZ, f.hw, f.nx, f.nz, terrain);
    const baseTerrainY = terrain.getHeight(x, z);

    let worldDeckY: number;
    if (absU <= f.halfSpan) {
      worldDeckY =
        waterY + evaluateArchedBridgeLocalDeckY(absU, f.halfSpan, f.spec.deckClearanceM);
    } else {
      const endSign = u >= 0 ? 1 : -1;
      const rampStartY =
        waterY + evaluateArchedBridgeLocalDeckY(f.halfSpan, f.halfSpan, f.spec.deckClearanceM);
      const tipDist = f.halfSpan + ARCH_RAMP_LEN_M;
      const tipX = f.centerX + f.nx * endSign * tipDist;
      const tipZ = f.centerZ + f.nz * endSign * tipDist;
      const rampTipY = Math.max(waterY + 0.08, terrain.getHeight(tipX, tipZ) + 0.08);

      if (absU <= tipDist) {
        const rampT = (absU - f.halfSpan) / ARCH_RAMP_LEN_M;
        worldDeckY = rampStartY + (rampTipY - rampStartY) * rampT;
      } else {
        // Smooth C1 cosine toe transition onto bank terrain
        const toeT = Math.min(1, (absU - tipDist) / ARCH_TOE_BLEND_M);
        const blend = 0.5 * (1 + Math.cos(Math.PI * toeT));
        worldDeckY = baseTerrainY + (rampTipY - baseTerrainY) * blend;
      }
    }

    const resolvedY = Math.max(baseTerrainY, worldDeckY);
    if (bestDeckY === null || resolvedY > bestDeckY) {
      bestDeckY = resolvedY;
    }
  }

  return bestDeckY;
}
