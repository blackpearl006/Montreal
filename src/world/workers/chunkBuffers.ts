import earcut from 'earcut';
import type { CafeEntry, ChunkData, TerrainGrid } from '../types';
import type { TerrainHeightSampler } from '../terrainHeight';
import { pointInPolygonXZ, type BuildingCollider } from '../collision';
import { isInGrandeRoueWaterMoat, isOnOldPortQuayDeck } from '../oldPort';
import { LACHINE_CANAL_COLLIDERS_BOUNDS, sampleLachineCanalNearest } from '../lachineCanal';
import type { MuralWallCandidate } from '../montrealSoul';

/**
 * Spatial index entry for a road or REV bike-lane segment inside a chunk.
 * Pure data structure (zero Three.js / DOM dependencies).
 */
export interface RoadSegmentIndex {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  name: string;
  kind: number;
  widthM: number;
}

/**
 * Exact-length, transferable typed-array geometry ready for zero-copy
 * Web Worker -> main thread transfer and O(1) BufferGeometry hydration.
 */
export interface PackedGeometry {
  pos: Float32Array;
  norm: Float32Array;
  uv: Float32Array;
  col?: Float32Array;
  idx: Uint32Array;
  sphere: [cx: number, cy: number, cz: number, r: number];
}

/**
 * Complete worker-built chunk payload. Every typed array has an exact-length
 * dedicated ArrayBuffer (`arr.byteLength === arr.buffer.byteLength`).
 */
export interface ChunkBuildPayload {
  key: string;
  gx: number;
  gz: number;
  /** 6 architectural wall material buckets (wallMaterials[0..5]) */
  walls: (PackedGeometry | null)[];
  /** Single merged vertex-colored roof mesh (decks + pitched roofs + parapets + penthouses) */
  roof: PackedGeometry | null;
  /** Ground-floor Montreal retail storefront band */
  storefront: PackedGeometry | null;
  /** Road asphalt ribbons & unmarked intersection caps (kind 0/1/2, yOff = 0.08m) */
  road: PackedGeometry | null;
  /** Warm crushed-limestone park trails & plazas (kind 3, yOff = 0.085m, zero road markings) */
  parkPath: PackedGeometry | null;
  /** Montreal REV & protected bike-track ribbons (kind 4/5, yOff = 0.13m) */
  rev: PackedGeometry | null;
  /** Lachine Canal & Peel Basin weathered dark asphalt multi-use path (yOff = 0.13m) */
  canalPath: PackedGeometry | null;
  /** Raised flanking sidewalk aprons with granite curb lips & skirts (yOff = 0.20m, vertexColors) */
  sidewalk: PackedGeometry | null;
  /** Zebra crosswalk stripes at true street junctions (yOff = 0.155m) */
  crosswalk: PackedGeometry | null;
  /** [park (0.06m), forest (0.072m), water (0.175m)] — terrain-conformed upward-facing triangles */
  areas: (PackedGeometry | null)[];
  /** World-space café signboards mapped to the compact 48-slot atlas */
  cafeSigns: PackedGeometry | null;
  /** Circular cast-iron street manhole covers (count * 16 column-major slope-aligned matrices) */
  manholeMatrices: Float32Array;
  /** Curb-gutter cast-iron storm drain grates (count * 16 column-major slope-aligned matrices) */
  stormGrateMatrices: Float32Array;
  /** Urban sidewalk cast-iron tree-pit grates around street maples (count * 16 matrices) */
  treeGrateMatrices: Float32Array;
  /** Subtle Montréal REV flexible bollard delineator posts (count * 16 matrices) */
  revFlexPostMatrices: Float32Array;
  /** Avenue Sugar Maple transforms (count * 16 column-major TRS, ty <= 48m) */
  mapleMatrices: Float32Array;
  /** Avenue Sugar Maple linear RGB instance colors (count * 3) */
  mapleColors: Float32Array;
  /** Mount Royal Conifer transforms (count * 16 column-major TRS, ty > 48m) */
  coniferMatrices: Float32Array;
  /** Mount Royal Conifer linear RGB instance colors (count * 3) */
  coniferColors: Float32Array;
  /** Sidewalk streetlamp transforms (count * 16 column-major TRS) */
  lampMatrices: Float32Array;
  /** Plateau/Mile End wrought-iron exterior stair transforms: [x, y, z, rotY] * S */
  stairTransforms: Float32Array;
  /** Café pavilion transforms (C * 16 column-major TRS, C <= MAX_CAFES_PER_CHUNK) */
  cafeMatrices: Float32Array;
  /** Café striped awning linear RGB instance colors (C * 3) */
  cafeAwningColors: Float32Array;
  /** Café pavilion brick/greystone linear RGB instance tint (C * 3) */
  cafeWallColors: Float32Array;
  /** Bistro pedestal table transforms (2C * 16 column-major TRS) */
  cafeTableMatrices: Float32Array;
  /** Inward-facing bistro chair transforms (4C * 16 column-major TRS) */
  cafeChairMatrices: Float32Array;
  /** Packed RoadSegmentIndex coordinates: [x1, z1, x2, z2] * R */
  roadsCoords: Float32Array;
  /** Packed RoadSegmentIndex widths in meters: [widthM] * R */
  roadsWidth: Float32Array;
  /** Packed RoadSegmentIndex metadata: [kind, nameIdx] * R */
  roadsMeta: Int32Array;
  /** Street name lookup table copied from ChunkData.n */
  roadNames: (string | null)[];
  /** Packed BuildingCollider AABBs: [minX, maxX, minZ, maxZ] * B */
  colliderBounds: Float32Array;
  /** Concatenated CW footprint vertices for ground-level (minH <= 2.5) buildings */
  colliderVerts: Float32Array;
  /** Prefix sums (in float offsets) into colliderVerts (length B + 1) */
  colliderOffsets: Uint32Array;
  /** All cafés in this chunk (up to MAX_CAFES_PER_CHUNK rendered as pavilions) */
  cafes: CafeEntry[];
  /** Mural wall candidates with true outward normals (nx = -dz/len, nz = dx/len) */
  muralWalls: MuralWallCandidate[];
}

export type ChunkWorkerRequest =
  | { type: 'init'; terrain: TerrainGrid; chunksBaseUrl: string }
  | { type: 'load'; reqId: number; key: string; epoch: number }
  | { type: 'cancel'; reqId?: number; key?: string; minEpoch?: number };

export type ChunkWorkerResponse =
  | { type: 'ready' }
  | { type: 'chunk'; reqId: number; key: string; epoch: number; payload: ChunkBuildPayload }
  | {
      type: 'error';
      reqId: number;
      key: string;
      epoch: number;
      message: string;
      retryable: boolean;
    };

export const ROOF_PALETTE = [
  0x9e8c82,
  0xb8b3aa,
  0x8ea0b2,
  0xc7c1b8,
  0x86746b,
  0x67727e,
] as const;

export const MAX_CAFES_PER_CHUNK = 48;
export const CAFE_ATLAS_COLS = 2;
export const CAFE_ATLAS_ROWS = 24;
export const CAFE_ATLAS_W = 512;
export const CAFE_ATLAS_H = 768;

export const AWNING_PALETTE = ['#8c2430', '#1f5e4b', '#1e3a5f', '#b85c2b', '#2d2b30'] as const;
export const AWNING_TINT_HEX = [0xc24854, 0x398c72, 0x3b6396, 0xd47a44, 0x4c4a52] as const;

/** World chunk grid edge length in meters. */
export const CHUNK_SIZE_M = 600;

/** Elevation above terrain for the street Z-hierarchy (meters). */
export const Y_OFF_PARK = 0.06;
export const Y_OFF_FOREST = 0.072;
export const Y_OFF_ROAD = 0.08;
export const Y_OFF_HIGHWAY = Y_OFF_ROAD + 0.006;
export const JUNCTION_CAP_Y_BIAS = 0.004;
export const Y_OFF_PARK_PATH = 0.085;
export const Y_OFF_REV = 0.13;
export const Y_OFF_CROSSWALK = 0.155;
export const Y_OFF_WATER = 0.175;
export const Y_OFF_SIDEWALK = 0.20;
export const CONIFER_ELEVATION_M = 48;

/** Real Roddick Gates entrance footprint (Overture emits it as a 14 m solid wall across McGill drive). */
export const RODDICK_GATES_EXCLUSION = {
  x: -537.3,
  z: 123.5,
  radiusM: 22,
} as const;

const BRIDGE_NAME_RE = /^Pont /i;
const VILLE_MARIE_RE = /Ville-Marie/i;
const WATER_BRIDGE_MIN_H_M = 1.0;

/**
 * Returns true if a road segment should be skipped from BOTH visual mesh emission
 * and RoadSegmentIndex / traffic routing:
 * - Named `Pont ...` segments where terrain underneath dips below 1.0 m (water plane is 0.85 m)
 * - Underground Autoroute Ville-Marie tunnel segments (kind === 0 inside the downtown-to-Viger tunnel corridor)
 */
export function shouldSkipRoadSegment(
  name: string,
  kind: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  terrain: TerrainHeightSampler,
): boolean {
  if (name && BRIDGE_NAME_RE.test(name)) {
    for (let s = 0; s <= 4; s++) {
      const t = s * 0.25;
      if (terrain.getHeight(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) < WATER_BRIDGE_MIN_H_M) {
        return true;
      }
    }
  }
  if (kind === 0 && name && VILLE_MARIE_RE.test(name)) {
    const inTunnelCorridor = (px: number, pz: number): boolean =>
      px >= -400 && px <= 1520 && pz >= -1500 && pz <= 1420;
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    if (inTunnelCorridor(mx, mz) || (inTunnelCorridor(x0, z0) && inTunnelCorridor(x1, z1))) {
      return true;
    }
  }
  return false;
}

export const ROAD_MITER_LIMIT = 2.2;
export const ROAD_MAX_STEP_FLAT_M = 12.0;
export const ROAD_MAX_STEP_SLOPE_M = 8.0;
export const ROAD_CORRIDOR_CLEARANCE_M = 1.5;
export const CONIFER_CORRIDOR_CLEARANCE_M = 2.4;
export const URBAN_MAPLE_BUFFER_M = 4.5;

export interface ChunkBuildOptions {
  /** Emit road/sidewalk/crosswalk/cap triangles only in their canonical 600 m chunk (default: true). */
  clipToChunkOwnership?: boolean;
  /** World chunk edge length in meters (default: CHUNK_SIZE_M = 600). */
  chunkSizeM?: number;
  /**
   * Optional City of Montréal LOD2 footprint AABBs `[minX, minZ, maxX, maxZ]`.
   * Overture buildings whose centroid falls inside any box expanded by 1.5 m skip
   * visual wall/storefront/roof emission while preserving colliders and murals.
   */
  lod2Footprints?: ReadonlyArray<readonly [number, number, number, number]>;
}

const ROAD_RIBBON_UMIN = 0.0;
const ROAD_RIBBON_UMAX = 0.46875;
const ROAD_CAP_UMIN = 0.53125;
const ROAD_CAP_UMAX = 0.96875;
const MAX_RIB_STEPS = 256;
const CORRIDOR_GRID_CELL_M = 32;
const SIDEWALK_WIDTH_M = 3.0;
const JUNCTION_SNAP_RADIUS_M = 2.2;

// ============================================================================
// Pure Math & Typed-Array Builders (Zero Three.js / Zero DOM)
// ============================================================================

function srgbChannelToLinear(c: number): number {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

function hexToLinearRgb(hex: number): [number, number, number] {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return [srgbChannelToLinear(r), srgbChannelToLinear(g), srgbChannelToLinear(b)];
}

const ROOF_PALETTE_LINEAR: readonly [number, number, number][] = ROOF_PALETTE.map(hexToLinearRgb);
const AWNING_TINT_LINEAR: readonly [number, number, number][] = AWNING_TINT_HEX.map(hexToLinearRgb);
const CAFE_WALL_BRICK_LINEAR = hexToLinearRgb(0xffffff);
const CAFE_WALL_STONE_LINEAR = hexToLinearRgb(0xded9d0);
const PLINTH_STONE_LINEAR = hexToLinearRgb(0x8e8980);

const MAPLE_PALETTE_LINEAR: readonly [number, number, number][] = [
  0x4e8a47,
  0x5a954c,
  0x6da152,
  0x437c42,
  0x78a856,
  0xa97c46, // warm amber-copper Montreal sugar maple accent
].map(hexToLinearRgb);

const CONIFER_PALETTE_LINEAR: readonly [number, number, number][] = [
  0x294d3b,
  0x2f5540,
  0x365c45,
  0x244434,
].map(hexToLinearRgb);

class FloatBuffer {
  private buf: Float32Array;
  len = 0;

  constructor(initialCap = 256) {
    this.buf = new Float32Array(initialCap);
  }

  private grow(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < needed) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  push1(a: number): void {
    this.grow(1);
    this.buf[this.len++] = a;
  }

  push2(a: number, b: number): void {
    this.grow(2);
    const i = this.len;
    this.buf[i] = a;
    this.buf[i + 1] = b;
    this.len = i + 2;
  }

  push3(a: number, b: number, c: number): void {
    this.grow(3);
    const i = this.len;
    this.buf[i] = a;
    this.buf[i + 1] = b;
    this.buf[i + 2] = c;
    this.len = i + 3;
  }

  push4(a: number, b: number, c: number, d: number): void {
    this.grow(4);
    const i = this.len;
    this.buf[i] = a;
    this.buf[i + 1] = b;
    this.buf[i + 2] = c;
    this.buf[i + 3] = d;
    this.len = i + 4;
  }

  push12(
    a0: number,
    a1: number,
    a2: number,
    a3: number,
    a4: number,
    a5: number,
    a6: number,
    a7: number,
    a8: number,
    a9: number,
    a10: number,
    a11: number,
  ): void {
    this.grow(12);
    const i = this.len;
    const b = this.buf;
    b[i] = a0;
    b[i + 1] = a1;
    b[i + 2] = a2;
    b[i + 3] = a3;
    b[i + 4] = a4;
    b[i + 5] = a5;
    b[i + 6] = a6;
    b[i + 7] = a7;
    b[i + 8] = a8;
    b[i + 9] = a9;
    b[i + 10] = a10;
    b[i + 11] = a11;
    this.len = i + 12;
  }

  pushMatrixTRS(
    tx: number,
    ty: number,
    tz: number,
    rotY: number,
    sx: number,
    sy: number,
    sz: number,
  ): void {
    this.grow(16);
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const i = this.len;
    const m = this.buf;
    m[i] = c * sx;
    m[i + 1] = 0;
    m[i + 2] = -s * sx;
    m[i + 3] = 0;
    m[i + 4] = 0;
    m[i + 5] = sy;
    m[i + 6] = 0;
    m[i + 7] = 0;
    m[i + 8] = s * sz;
    m[i + 9] = 0;
    m[i + 10] = c * sz;
    m[i + 11] = 0;
    m[i + 12] = tx;
    m[i + 13] = ty;
    m[i + 14] = tz;
    m[i + 15] = 1;
    this.len = i + 16;
  }

  /** Push a right-handed slope-aligned 4x4 matrix with +Y along surface normal and +Z along (fwdX, fwdZ). */
  pushSurfaceAlignedMatrix(
    tx: number,
    ty: number,
    tz: number,
    fwdX: number,
    fwdZ: number,
    nx: number,
    ny: number,
    nz: number,
    scale = 1,
  ): void {
    this.grow(16);
    // Project horizontal forward onto tangent plane perpendicular to unit normal (nx, ny, nz)
    const dot = fwdX * nx + fwdZ * nz;
    let zx = fwdX - dot * nx;
    let zy = -dot * ny;
    let zz = fwdZ - dot * nz;
    const zLen = Math.hypot(zx, zy, zz) || 1;
    zx /= zLen;
    zy /= zLen;
    zz /= zLen;

    // Right axis X = Y x Z
    let xx = ny * zz - nz * zy;
    let xy = nz * zx - nx * zz;
    let xz = nx * zy - ny * zx;
    const xLen = Math.hypot(xx, xy, xz) || 1;
    xx /= xLen;
    xy /= xLen;
    xz /= xLen;

    const i = this.len;
    const m = this.buf;
    m[i] = xx * scale;
    m[i + 1] = xy * scale;
    m[i + 2] = xz * scale;
    m[i + 3] = 0;
    m[i + 4] = nx * scale;
    m[i + 5] = ny * scale;
    m[i + 6] = nz * scale;
    m[i + 7] = 0;
    m[i + 8] = zx * scale;
    m[i + 9] = zy * scale;
    m[i + 10] = zz * scale;
    m[i + 11] = 0;
    m[i + 12] = tx;
    m[i + 13] = ty;
    m[i + 14] = tz;
    m[i + 15] = 1;
    this.len = i + 16;
  }

  pushSlice(src: ArrayLike<number>): void {
    const n = src.length;
    if (n === 0) return;
    this.grow(n);
    const base = this.len;
    for (let k = 0; k < n; k++) {
      this.buf[base + k] = src[k];
    }
    this.len = base + n;
  }

  toTypedArray(): Float32Array {
    return this.buf.slice(0, this.len);
  }
}

class Uint32Buffer {
  private buf: Uint32Array;
  len = 0;

  constructor(initialCap = 256) {
    this.buf = new Uint32Array(initialCap);
  }

  private grow(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < needed) cap *= 2;
    const next = new Uint32Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  push(a: number): void {
    this.grow(1);
    this.buf[this.len++] = a;
  }

  push3(a: number, b: number, c: number): void {
    this.grow(3);
    const i = this.len;
    this.buf[i] = a;
    this.buf[i + 1] = b;
    this.buf[i + 2] = c;
    this.len = i + 3;
  }

  pushQuad(base: number): void {
    this.grow(6);
    const i = this.len;
    const b = this.buf;
    b[i] = base;
    b[i + 1] = base + 1;
    b[i + 2] = base + 2;
    b[i + 3] = base;
    b[i + 4] = base + 2;
    b[i + 5] = base + 3;
    this.len = i + 6;
  }

  toTypedArray(): Uint32Array {
    return this.buf.slice(0, this.len);
  }
}

class Int32Buffer {
  private buf: Int32Array;
  len = 0;

  constructor(initialCap = 128) {
    this.buf = new Int32Array(initialCap);
  }

  private grow(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < needed) cap *= 2;
    const next = new Int32Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  push1(a: number): void {
    this.grow(1);
    this.buf[this.len++] = a;
  }

  push2(a: number, b: number): void {
    this.grow(2);
    const i = this.len;
    this.buf[i] = a;
    this.buf[i + 1] = b;
    this.len = i + 2;
  }

  toTypedArray(): Int32Array {
    return this.buf.slice(0, this.len);
  }
}

interface GeomAcc {
  pos: FloatBuffer;
  norm: FloatBuffer;
  uv: FloatBuffer;
  col?: FloatBuffer;
  idx: Uint32Buffer;
}

function makeAcc(withColor = false): GeomAcc {
  return withColor
    ? {
        pos: new FloatBuffer(512),
        norm: new FloatBuffer(512),
        uv: new FloatBuffer(384),
        col: new FloatBuffer(512),
        idx: new Uint32Buffer(512),
      }
    : {
        pos: new FloatBuffer(512),
        norm: new FloatBuffer(512),
        uv: new FloatBuffer(384),
        idx: new Uint32Buffer(512),
      };
}

function packAcc(acc: GeomAcc): PackedGeometry | null {
  if (acc.pos.len === 0 || acc.idx.len === 0) return null;
  const pos = acc.pos.toTypedArray();
  const norm = acc.norm.toTypedArray();
  const uv = acc.uv.toTypedArray();
  const idx = acc.idx.toTypedArray();
  const col = acc.col && acc.col.len === acc.pos.len ? acc.col.toTypedArray() : undefined;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR2 = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const dx = pos[i] - cx;
    const dy = pos[i + 1] - cy;
    const dz = pos[i + 2] - cz;
    const r2 = dx * dx + dy * dy + dz * dz;
    if (r2 > maxR2) maxR2 = r2;
  }

  return {
    pos,
    norm,
    uv,
    col,
    idx,
    sphere: [cx, cy, cz, Math.sqrt(maxR2)],
  };
}

function signedAreaXZ(flat: number[]): number {
  let area = 0;
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += flat[i * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[i * 2 + 1];
  }
  return area * 0.5;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function pushColoredQuad(
  acc: GeomAcc,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  x3: number,
  y3: number,
  z3: number,
  nx: number,
  ny: number,
  nz: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  r: number,
  g: number,
  b: number,
): void {
  const base = acc.pos.len / 3;
  acc.pos.push12(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
  acc.norm.push12(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uv.push2(u0, v0);
  acc.uv.push2(u1, v0);
  acc.uv.push2(u1, v1);
  acc.uv.push2(u0, v1);
  if (acc.col) {
    acc.col.push12(r, g, b, r, g, b, r, g, b, r, g, b);
  }
  acc.idx.pushQuad(base);
}

/**
 * Emit an axis-aligned rooftop mechanical penthouse box into the merged vertex-colored roof accumulator.
 */
function emitRoofBox(
  roofAcc: GeomAcc,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  yBot: number,
  yTop: number,
  baseR: number,
  baseG: number,
  baseB: number,
  wallScale: number,
  capScale: number,
): void {
  const x0 = cx - hx;
  const x1 = cx + hx;
  const z0 = cz - hz;
  const z1 = cz + hz;
  const wr = baseR * wallScale;
  const wg = baseG * wallScale;
  const wb = baseB * wallScale;
  const cr = baseR * capScale;
  const cg = baseG * capScale;
  const cb = baseB * capScale;

  // +Z face
  pushColoredQuad(roofAcc, x0, yBot, z1, x1, yBot, z1, x1, yTop, z1, x0, yTop, z1, 0, 0, 1, 0, 0, 1, 1, wr, wg, wb);
  // -Z face
  pushColoredQuad(roofAcc, x1, yBot, z0, x0, yBot, z0, x0, yTop, z0, x1, yTop, z0, 0, 0, -1, 0, 0, 1, 1, wr, wg, wb);
  // +X face
  pushColoredQuad(roofAcc, x1, yBot, z1, x1, yBot, z0, x1, yTop, z0, x1, yTop, z1, 1, 0, 0, 0, 0, 1, 1, wr, wg, wb);
  // -X face
  pushColoredQuad(roofAcc, x0, yBot, z0, x0, yBot, z1, x0, yTop, z1, x0, yTop, z0, -1, 0, 0, 0, 0, 1, 1, wr, wg, wb);
  // +Y cap (upward CCW)
  pushColoredQuad(roofAcc, x0, yTop, z1, x1, yTop, z1, x1, yTop, z0, x0, yTop, z0, 0, 1, 0, 0, 0, 1, 1, cr, cg, cb);
}

/**
 * Emit a flat-roof parapet rim (outer wall, top coping, inner rim) into the merged vertex-colored roof accumulator.
 */
function emitParapetRim(
  roofAcc: GeomAcc,
  flat: number[],
  eaveY: number,
  parapetH: number,
  parapetW: number,
  baseR: number,
  baseG: number,
  baseB: number,
): void {
  const nRaw = flat.length / 2;
  // Deduplicate consecutive near-identical vertices so inward miters stay stable
  const ringX: number[] = [];
  const ringZ: number[] = [];
  for (let i = 0; i < nRaw; i++) {
    const px = flat[i * 2];
    const pz = flat[i * 2 + 1];
    if (ringX.length > 0) {
      const dx = px - ringX[ringX.length - 1];
      const dz = pz - ringZ[ringZ.length - 1];
      if (dx * dx + dz * dz < 0.04) continue;
    }
    ringX.push(px);
    ringZ.push(pz);
  }
  while (ringX.length > 2) {
    const dx = ringX[0] - ringX[ringX.length - 1];
    const dz = ringZ[0] - ringZ[ringZ.length - 1];
    if (dx * dx + dz * dz < 0.04) {
      ringX.pop();
      ringZ.pop();
    } else {
      break;
    }
  }
  const n = ringX.length;
  if (n < 3) return;

  // Per-edge outward normals (for CW polygon, outward = (-dz/len, dx/len))
  const edgeNx = new Float64Array(n);
  const edgeNz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ringX[j] - ringX[i];
    const dz = ringZ[j] - ringZ[i];
    const len = Math.hypot(dx, dz) || 1;
    edgeNx[i] = -dz / len;
    edgeNz[i] = dx / len;
  }

  // Per-vertex mitered inward offset polygon
  const inX = new Float64Array(n);
  const inZ = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const prev = (i + n - 1) % n;
    const inPrevX = -edgeNx[prev];
    const inPrevZ = -edgeNz[prev];
    const inNextX = -edgeNx[i];
    const inNextZ = -edgeNz[i];
    const sx = inPrevX + inNextX;
    const sz = inPrevZ + inNextZ;
    const sLen = Math.hypot(sx, sz);
    const vx = sLen > 1e-4 ? sx / sLen : inPrevX;
    const vz = sLen > 1e-4 ? sz / sLen : inPrevZ;
    const dot = vx * inPrevX + vz * inPrevZ;
    const dist = Math.min(parapetW / Math.max(0.35, dot), parapetW * 2.2);
    inX[i] = ringX[i] + vx * dist;
    inZ[i] = ringZ[i] + vz * dist;
  }

  const topY = eaveY + parapetH;
  const outR = baseR * 0.88;
  const outG = baseG * 0.88;
  const outB = baseB * 0.88;
  const capR = Math.min(1.15, baseR * 1.08);
  const capG = Math.min(1.15, baseG * 1.08);
  const capB = Math.min(1.15, baseB * 1.08);
  const inR = baseR * 0.74;
  const inG = baseG * 0.74;
  const inB = baseB * 0.74;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = ringX[i];
    const z0 = ringZ[i];
    const x1 = ringX[j];
    const z1 = ringZ[j];
    const ix0 = inX[i];
    const iz0 = inZ[i];
    const ix1 = inX[j];
    const iz1 = inZ[j];
    const nx = edgeNx[i];
    const nz = edgeNz[i];

    // Outer parapet face (CCW outward)
    pushColoredQuad(
      roofAcc,
      x0, eaveY, z0,
      x1, eaveY, z1,
      x1, topY, z1,
      x0, topY, z0,
      nx, 0, nz,
      0, 0, 1, 0.25,
      outR, outG, outB,
    );
    // Coping cap (CCW upward +Y)
    pushColoredQuad(
      roofAcc,
      x0, topY, z0,
      x1, topY, z1,
      ix1, topY, iz1,
      ix0, topY, iz0,
      0, 1, 0,
      0, 0, 1, 0.25,
      capR, capG, capB,
    );
    // Inner parapet face (CCW inward)
    pushColoredQuad(
      roofAcc,
      ix1, eaveY, iz1,
      ix0, eaveY, iz0,
      ix0, topY, iz0,
      ix1, topY, iz1,
      -nx, 0, -nz,
      0, 0, 1, 0.25,
      inR, inG, inB,
    );
  }
}

function isSingleChunkBikeway(kind: number, widthM: number, nameIdx: number): boolean {
  return kind === 5 || (kind === 4 && widthM <= 3.3 && nameIdx < 0);
}

function ownsPointInChunk(
  x: number,
  z: number,
  gx: number,
  gz: number,
  chunkSizeM: number,
): boolean {
  const ox = clamp(Math.floor(x / chunkSizeM), -6, 5);
  const oz = clamp(Math.floor(z / chunkSizeM), -6, 4);
  // Chunks 4_4 and 5_4 are absent empty river cells in manifest.chunks; assign edge spill to gz=3
  const resolvedOz = (ox === 4 || ox === 5) && oz === 4 ? 3 : oz;
  return ox === gx && resolvedOz === gz;
}

function wrapPos2Pi(angle: number): number {
  let r = angle % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r;
}

/**
 * Push all exact terrain cell X-line, Z-line, and PlaneGeometry anti-diagonal (tx + tz = 1)
 * crossing parameters t in (0.002, 0.998) along rail (ax, az) -> (bx, bz) into `outRaw`.
 */
function collectTerrainGridCrossings(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  terrain: TerrainHeightSampler,
  outRaw: number[],
): void {
  const g = terrain.grid;
  const sx = terrain.stepX;
  const sz = terrain.stepZ;
  if (g.cols < 2 || g.rows < 2 || sx <= 1e-6 || sz <= 1e-6) return;

  const u0 = (ax - g.minX) / sx;
  const u1 = (bx - g.minX) / sx;
  const v0 = (az - g.minZ) / sz;
  const v1 = (bz - g.minZ) / sz;

  const du = u1 - u0;
  if (Math.abs(du) > 1e-6) {
    const lo = Math.max(0, Math.floor(Math.min(u0, u1)) + 1);
    const hi = Math.min(g.cols - 1, Math.ceil(Math.max(u0, u1)) - 1);
    for (let k = lo; k <= hi; k++) {
      const t = (k - u0) / du;
      if (t > 0.002 && t < 0.998) outRaw.push(t);
    }
  }

  const dv = v1 - v0;
  if (Math.abs(dv) > 1e-6) {
    const lo = Math.max(0, Math.floor(Math.min(v0, v1)) + 1);
    const hi = Math.min(g.rows - 1, Math.ceil(Math.max(v0, v1)) - 1);
    for (let k = lo; k <= hi; k++) {
      const t = (k - v0) / dv;
      if (t > 0.002 && t < 0.998) outRaw.push(t);
    }
  }

  const d0 = u0 + v0;
  const d1 = u1 + v1;
  const dd = d1 - d0;
  if (Math.abs(dd) > 1e-6) {
    const lo = Math.max(1, Math.floor(Math.min(d0, d1)) + 1);
    const hi = Math.min(g.cols + g.rows - 3, Math.ceil(Math.max(d0, d1)) - 1);
    for (let m = lo; m <= hi; m++) {
      const t = (m - d0) / dd;
      if (t > 0.002 && t < 0.998) outRaw.push(t);
    }
  }
}

/**
 * Return sorted, deduplicated parameter splits in [0, 1] for a ribbon/sidewalk span
 * covering exact terrain grid lines, PlaneGeometry anti-diagonals (across all provided rails),
 * and adaptive slope (<= 8 m when |dh| > 0.25 m) / flat (<= 12 m) spacing.
 */
function computeTerrainSplitParams(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  segLen: number,
  terrain: TerrainHeightSampler,
  extraRails?: ReadonlyArray<readonly [number, number, number, number]>,
): number[] {
  if (segLen < 1e-4) return [0, 1];

  const raw: number[] = [0, 1];
  collectTerrainGridCrossings(ax, az, bx, bz, terrain, raw);
  if (extraRails) {
    for (let r = 0; r < extraRails.length; r++) {
      const rail = extraRails[r];
      collectTerrainGridCrossings(rail[0], rail[1], rail[2], rail[3], terrain, raw);
    }
  }

  raw.sort((a, b) => a - b);

  const minDeltaT = 0.35 / Math.max(segLen, 1);
  const merged: number[] = [0];
  for (let i = 1; i < raw.length - 1; i++) {
    const t = raw[i];
    if (t - merged[merged.length - 1] >= minDeltaT && 1 - t >= minDeltaT) {
      merged.push(t);
    }
  }
  merged.push(1);

  const refined: number[] = [0];
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < merged.length - 1; i++) {
    const tA = merged[i];
    const tB = merged[i + 1];
    const span = (tB - tA) * segLen;
    const hA = terrain.getHeight(ax + dx * tA, az + dz * tA);
    const hB = terrain.getHeight(ax + dx * tB, az + dz * tB);
    const maxStep = Math.abs(hB - hA) > 0.25 ? ROAD_MAX_STEP_SLOPE_M : ROAD_MAX_STEP_FLAT_M;
    if (span > maxStep) {
      const sub = Math.min(64, Math.ceil(span / maxStep));
      for (let s = 1; s < sub; s++) {
        refined.push(tA + ((tB - tA) * s) / sub);
      }
    }
    refined.push(tB);
  }

  if (refined.length - 1 <= MAX_RIB_STEPS) {
    return refined;
  }

  const capped: number[] = new Array(MAX_RIB_STEPS + 1);
  const lastIdx = refined.length - 1;
  for (let k = 0; k <= MAX_RIB_STEPS; k++) {
    capped[k] = refined[Math.round((k / MAX_RIB_STEPS) * lastIdx)];
  }
  capped[0] = 0;
  capped[MAX_RIB_STEPS] = 1;
  return capped;
}

function pushRawTerrainTri(
  acc: GeomAcc,
  ax: number,
  az: number,
  au: number,
  av: number,
  bx: number,
  bz: number,
  bu: number,
  bv: number,
  cx: number,
  cz: number,
  cu: number,
  cv: number,
  yOffset: number,
  terrain: TerrainHeightSampler,
): void {
  const fax = Math.fround(ax), faz = Math.fround(az);
  const fbx = Math.fround(bx), fbz = Math.fround(bz);
  const fcx = Math.fround(cx), fcz = Math.fround(cz);
  const cross2 = (fbx - fax) * (fcz - faz) - (fbz - faz) * (fcx - fax);
  if (Math.abs(cross2) < 1e-5) return;
  if (cross2 > 0) {
    // Swap B and C to guarantee strictly upward +Y CCW winding
    const tx = bx, tz = bz, tu = bu, tv = bv;
    bx = cx; bz = cz; bu = cu; bv = cv;
    cx = tx; cz = tz; cu = tu; cv = tv;
  }

  const ay = terrain.getHeight(ax, az) + yOffset;
  const by = terrain.getHeight(bx, bz) + yOffset;
  const cy = terrain.getHeight(cx, cz) + yOffset;
  const na = terrain.getSurfaceNormal(ax, az);
  const nb = terrain.getSurfaceNormal(bx, bz);
  const nc = terrain.getSurfaceNormal(cx, cz);

  const base = acc.pos.len / 3;
  acc.pos.push3(ax, ay, az);
  acc.pos.push3(bx, by, bz);
  acc.pos.push3(cx, cy, cz);
  acc.norm.push3(na.nx, na.ny, na.nz);
  acc.norm.push3(nb.nx, nb.ny, nb.nz);
  acc.norm.push3(nc.nx, nc.ny, nc.nz);
  acc.uv.push2(au, av);
  acc.uv.push2(bu, bv);
  acc.uv.push2(cu, cv);
  acc.idx.push3(base, base + 1, base + 2);
}

/**
 * 2D Sutherland-Hodgman half-plane clip on [x, z, u, v] vertices: retains eval(x, z) <= 0.
 */
function clipPolygon2DUv(
  poly: number[],
  evalFn: (x: number, z: number) => number,
): number[] {
  const n = poly.length / 4;
  if (n < 3) return [];
  const out: number[] = [];
  let prevX = poly[(n - 1) * 4];
  let prevZ = poly[(n - 1) * 4 + 1];
  let prevU = poly[(n - 1) * 4 + 2];
  let prevV = poly[(n - 1) * 4 + 3];
  let prevD = evalFn(prevX, prevZ);

  for (let i = 0; i < n; i++) {
    const curX = poly[i * 4];
    const curZ = poly[i * 4 + 1];
    const curU = poly[i * 4 + 2];
    const curV = poly[i * 4 + 3];
    const curD = evalFn(curX, curZ);
    const curIn = curD <= 1e-7;
    const prevIn = prevD <= 1e-7;

    if (curIn !== prevIn) {
      const denom = prevD - curD;
      const t = Math.abs(denom) > 1e-12 ? clamp(prevD / denom, 0, 1) : 0.5;
      out.push(
        prevX + (curX - prevX) * t,
        prevZ + (curZ - prevZ) * t,
        prevU + (curU - prevU) * t,
        prevV + (curV - prevV) * t,
      );
    }
    if (curIn) {
      out.push(curX, curZ, curU, curV);
    }
    prevX = curX;
    prevZ = curZ;
    prevU = curU;
    prevV = curV;
    prevD = curD;
  }

  return out;
}

/**
 * Emit a UV-mapped terrain triangle conformed exactly to THREE.PlaneGeometry cells and
 * anti-diagonals (tx + tz = 1). Zero-allocation fast path when inside a single terrain triangle;
 * exact UV-interpolated Sutherland-Hodgman split when straddling a ridge or grid crease.
 */
function pushTerrainTri(
  acc: GeomAcc,
  ax: number,
  az: number,
  au: number,
  av: number,
  bx: number,
  bz: number,
  bu: number,
  bv: number,
  cx: number,
  cz: number,
  cu: number,
  cv: number,
  yOffset: number,
  terrain: TerrainHeightSampler,
): void {
  const g = terrain.grid;
  const sx = terrain.stepX;
  const sz = terrain.stepZ;
  if (g.cols < 2 || g.rows < 2 || sx <= 1e-6 || sz <= 1e-6) {
    pushRawTerrainTri(acc, ax, az, au, av, bx, bz, bu, bv, cx, cz, cu, cv, yOffset, terrain);
    return;
  }

  const u0 = (ax - g.minX) / sx;
  const u1 = (bx - g.minX) / sx;
  const u2 = (cx - g.minX) / sx;
  const v0 = (az - g.minZ) / sz;
  const v1 = (bz - g.minZ) / sz;
  const v2 = (cz - g.minZ) / sz;

  const cxMin = clamp(Math.floor(Math.min(u0, u1, u2)), 0, g.cols - 2);
  const cxMax = clamp(Math.floor(Math.max(u0, u1, u2)), 0, g.cols - 2);
  const czMin = clamp(Math.floor(Math.min(v0, v1, v2)), 0, g.rows - 2);
  const czMax = clamp(Math.floor(Math.max(v0, v1, v2)), 0, g.rows - 2);

  if (cxMin === cxMax && czMin === czMax) {
    const diag = cxMin + czMin + 1;
    const d0 = u0 + v0;
    const d1 = u1 + v1;
    const d2 = u2 + v2;
    if (Math.max(d0, d1, d2) <= diag + 1e-6 || Math.min(d0, d1, d2) >= diag - 1e-6) {
      pushRawTerrainTri(acc, ax, az, au, av, bx, bz, bu, bv, cx, cz, cu, cv, yOffset, terrain);
      return;
    }
  }

  const baseTri = [ax, az, au, av, bx, bz, bu, bv, cx, cz, cu, cv];
  const emitFan = (poly: number[]) => {
    const n = poly.length / 4;
    if (n < 3) return;
    const p0x = poly[0], p0z = poly[1], p0u = poly[2], p0v = poly[3];
    for (let i = 1; i < n - 1; i++) {
      const i1 = i * 4;
      const i2 = (i + 1) * 4;
      pushRawTerrainTri(
        acc,
        p0x, p0z, p0u, p0v,
        poly[i1], poly[i1 + 1], poly[i1 + 2], poly[i1 + 3],
        poly[i2], poly[i2 + 1], poly[i2 + 2], poly[i2 + 3],
        yOffset,
        terrain,
      );
    }
  };

  for (let gx = cxMin; gx <= cxMax; gx++) {
    const gx0 = gx === 0 ? -Infinity : g.minX + gx * sx;
    const gx1 = gx === g.cols - 2 ? Infinity : g.minX + (gx + 1) * sx;

    let strip = baseTri;
    if (Number.isFinite(gx0)) strip = clipPolygon2DUv(strip, (x) => gx0 - x);
    if (strip.length < 12) continue;
    if (Number.isFinite(gx1)) strip = clipPolygon2DUv(strip, (x) => x - gx1);
    if (strip.length < 12) continue;

    for (let gz = czMin; gz <= czMax; gz++) {
      const gz0 = gz === 0 ? -Infinity : g.minZ + gz * sz;
      const gz1 = gz === g.rows - 2 ? Infinity : g.minZ + (gz + 1) * sz;

      let cellPoly = strip;
      if (Number.isFinite(gz0)) cellPoly = clipPolygon2DUv(cellPoly, (_x, z) => gz0 - z);
      if (cellPoly.length < 12) continue;
      if (Number.isFinite(gz1)) cellPoly = clipPolygon2DUv(cellPoly, (_x, z) => z - gz1);
      if (cellPoly.length < 12) continue;

      const diag = gx + gz + 1;
      const diagEval = (x: number, z: number) => (x - g.minX) / sx + (z - g.minZ) / sz - diag;

      const lower = clipPolygon2DUv(cellPoly, diagEval);
      if (lower.length >= 12) emitFan(lower);
      const upper = clipPolygon2DUv(cellPoly, (x, z) => -diagEval(x, z));
      if (upper.length >= 12) emitFan(upper);
    }
  }
}

function pushTerrainQuad(
  acc: GeomAcc,
  x0: number,
  z0: number,
  u0: number,
  v0: number,
  x1: number,
  z1: number,
  u1: number,
  v1: number,
  x2: number,
  z2: number,
  u2: number,
  v2: number,
  x3: number,
  z3: number,
  u3: number,
  v3: number,
  yOffset: number,
  terrain: TerrainHeightSampler,
): void {
  // Fast zero-allocation path when all 4 corners lie inside a single PlaneGeometry triangle
  const g = terrain.grid;
  const sx = terrain.stepX;
  const sz = terrain.stepZ;
  if (g.cols >= 2 && g.rows >= 2 && sx > 1e-6 && sz > 1e-6) {
    const fu0 = (x0 - g.minX) / sx, fu1 = (x1 - g.minX) / sx, fu2 = (x2 - g.minX) / sx, fu3 = (x3 - g.minX) / sx;
    const fv0 = (z0 - g.minZ) / sz, fv1 = (z1 - g.minZ) / sz, fv2 = (z2 - g.minZ) / sz, fv3 = (z3 - g.minZ) / sz;
    const cxMin = clamp(Math.floor(Math.min(fu0, fu1, fu2, fu3)), 0, g.cols - 2);
    const cxMax = clamp(Math.floor(Math.max(fu0, fu1, fu2, fu3)), 0, g.cols - 2);
    const czMin = clamp(Math.floor(Math.min(fv0, fv1, fv2, fv3)), 0, g.rows - 2);
    const czMax = clamp(Math.floor(Math.max(fv0, fv1, fv2, fv3)), 0, g.rows - 2);
    const diag = cxMin + czMin + 1;
    const d0 = fu0 + fv0, d1 = fu1 + fv1, d2 = fu2 + fv2, d3 = fu3 + fv3;
    const sameTri =
      cxMin === cxMax &&
      czMin === czMax &&
      (Math.max(d0, d1, d2, d3) <= diag + 1e-6 || Math.min(d0, d1, d2, d3) >= diag - 1e-6);

    if (!sameTri) {
      pushTerrainTri(acc, x0, z0, u0, v0, x1, z1, u1, v1, x2, z2, u2, v2, yOffset, terrain);
      pushTerrainTri(acc, x0, z0, u0, v0, x2, z2, u2, v2, x3, z3, u3, v3, yOffset, terrain);
      return;
    }
  }

  const y0 = terrain.getHeight(x0, z0) + yOffset;
  const y1 = terrain.getHeight(x1, z1) + yOffset;
  const y2 = terrain.getHeight(x2, z2) + yOffset;
  const y3 = terrain.getHeight(x3, z3) + yOffset;
  const n0 = terrain.getSurfaceNormal(x0, z0);
  const n1 = terrain.getSurfaceNormal(x1, z1);
  const n2 = terrain.getSurfaceNormal(x2, z2);
  const n3 = terrain.getSurfaceNormal(x3, z3);

  const base = acc.pos.len / 3;
  acc.pos.push12(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
  acc.norm.push12(n0.nx, n0.ny, n0.nz, n1.nx, n1.ny, n1.nz, n2.nx, n2.ny, n2.nz, n3.nx, n3.ny, n3.nz);
  acc.uv.push2(u0, v0);
  acc.uv.push2(u1, v1);
  acc.uv.push2(u2, v2);
  acc.uv.push2(u3, v3);
  acc.idx.pushQuad(base);
}

/**
 * Emit a circular terrain-conforming unmarked junction disc cap (strictly upward +Y CCW winding).
 */
function emitTerrainDiscCap(
  acc: GeomAcc,
  jx: number,
  jz: number,
  radius: number,
  yOffset: number,
  uMin: number,
  uMax: number,
  segments: number,
  terrain: TerrainHeightSampler,
  ownsPoint?: (x: number, z: number) => boolean,
): void {
  if (radius < 0.2) return;
  if (ownsPoint && !ownsPoint(jx, jz)) return;

  const uMid = (uMin + uMax) * 0.5;
  const uRad = (uMax - uMin) * 0.45;
  for (let k = 0; k < segments; k++) {
    const a0 = (k / segments) * Math.PI * 2;
    const a1 = (((k + 1) % segments) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    // Verified strictly upward +Y: (V_{k+1} - J) x (V_k - J) has Y = +R^2 * sin(dA) > 0
    pushTerrainTri(
      acc,
      jx, jz, uMid, 0.5,
      jx + c1 * radius, jz + s1 * radius, uMid + c1 * uRad, 0.5 + s1 * 0.4,
      jx + c0 * radius, jz + s0 * radius, uMid + c0 * uRad, 0.5 + s0 * 0.4,
      yOffset,
      terrain,
    );
  }
}

/**
 * Emit a semicircular dead-end cap extending outward from a road/trail endpoint.
 */
function emitEndpointSemicircleCap(
  acc: GeomAcc,
  px: number,
  pz: number,
  outDirX: number,
  outDirZ: number,
  startRadX: number,
  startRadZ: number,
  halfW: number,
  yOffset: number,
  uCapMin: number,
  uCapMax: number,
  vVal: number,
  terrain: TerrainHeightSampler,
  ownsPoint?: (x: number, z: number) => boolean,
): void {
  if (halfW < 0.2) return;
  const capMidX = px + outDirX * (halfW * 0.4);
  const capMidZ = pz + outDirZ * (halfW * 0.4);
  if (ownsPoint && !ownsPoint(capMidX, capMidZ)) return;

  const segs = 8;
  const uMid = (uCapMin + uCapMax) * 0.5;
  const uRad = (uCapMax - uCapMin) * 0.45;
  for (let k = 0; k < segs; k++) {
    const a0 = (k / segs) * Math.PI;
    const a1 = ((k + 1) / segs) * Math.PI;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    pushTerrainTri(
      acc,
      px, pz, uMid, vVal,
      px + (c1 * startRadX + s1 * outDirX) * halfW, pz + (c1 * startRadZ + s1 * outDirZ) * halfW, uMid + c1 * uRad, vVal,
      px + (c0 * startRadX + s0 * outDirX) * halfW, pz + (c0 * startRadZ + s0 * outDirZ) * halfW, uMid + c0 * uRad, vVal,
      yOffset,
      terrain,
    );
  }
}

interface RibbonEmitOptions {
  uMin: number;
  uMax: number;
  uCapMin: number;
  uCapMax: number;
  vRepeatM: number;
  trimStartM?: number;
  trimEndM?: number;
  trimStartCenterM?: number;
  trimEndCenterM?: number;
  emitStartCap?: boolean;
  emitEndCap?: boolean;
  ownsPoint?: (x: number, z: number) => boolean;
}

/**
 * 3-column ([L, C, R]) continuous mitered + C^1 concentric-arc bend + clamped hairpin fallback
 * polyline ribbon builder with hoisted monotonic `vCursor` UVs and exact terrain grid/diagonal splits.
 */
function addRoadRibbon(
  acc: GeomAcc,
  flatXZ: number[],
  halfWidth: number,
  yOffset: number,
  terrain: TerrainHeightSampler,
  opts: RibbonEmitOptions,
): void {
  const rawN = Math.floor(flatXZ.length / 2);
  if (rawN < 2 || halfWidth <= 0.05) return;

  // 1. Clean & deduplicate consecutive vertices within < 0.25m
  const px: number[] = [];
  const pz: number[] = [];
  for (let i = 0; i < rawN; i++) {
    const x = flatXZ[i * 2];
    const z = flatXZ[i * 2 + 1];
    if (px.length > 0) {
      const dx = x - px[px.length - 1];
      const dz = z - pz[pz.length - 1];
      if (dx * dx + dz * dz < 0.0625) continue;
    }
    px.push(x);
    pz.push(z);
  }
  const m = px.length;
  if (m < 2) return;

  const segCount = m - 1;
  const segLen = new Float64Array(segCount);
  const tx = new Float64Array(segCount);
  const tz = new Float64Array(segCount);
  const nx = new Float64Array(segCount);
  const nz = new Float64Array(segCount);

  for (let i = 0; i < segCount; i++) {
    const dx = px[i + 1] - px[i];
    const dz = pz[i + 1] - pz[i];
    const l = Math.hypot(dx, dz);
    segLen[i] = l;
    tx[i] = dx / l;
    tz[i] = dz / l;
    // Right normal (-tz, tx): left is -n, right is +n, quad (L0, R0, R1, L1) is upward +Y CCW
    nx[i] = -tz[i];
    nz[i] = tx[i];
  }

  // 2. Precompute joint modes at every interior vertex i in [1, m - 2]
  // mode: 1 = pure shared miter, 2 = concentric smooth arc join, 3 = clamped pivot bevel / hairpin cap
  const jointMode = new Uint8Array(m);
  const jointTheta = new Float64Array(m);
  const jointSign = new Int8Array(m);
  const jointMiterLx = new Float64Array(m);
  const jointMiterLz = new Float64Array(m);
  const jointMiterRx = new Float64Array(m);
  const jointMiterRz = new Float64Array(m);
  const jointPivotX = new Float64Array(m);
  const jointPivotZ = new Float64Array(m);
  const segStartCut = new Float64Array(segCount);
  const segEndCut = new Float64Array(segCount);

  for (let i = 1; i < m - 1; i++) {
    const t0x = tx[i - 1];
    const t0z = tz[i - 1];
    const t1x = tx[i];
    const t1z = tz[i];
    const n0x = nx[i - 1];
    const n0z = nz[i - 1];
    const n1x = nx[i];
    const n1z = nz[i];
    const l0 = segLen[i - 1];
    const l1 = segLen[i];

    const dot = clamp(t0x * t1x + t0z * t1z, -1, 1);
    const cross = t0x * t1z - t0z * t1x;
    const theta = Math.acos(dot);
    const sSign: 1 | -1 = cross >= 0 ? 1 : -1;

    const bx = n0x + n1x;
    const bz = n0z + n1z;
    const bLen = Math.hypot(bx, bz);

    jointTheta[i] = theta;
    jointSign[i] = sSign;

    if (bLen > 1e-4) {
      const mx = bx / bLen;
      const mz = bz / bLen;
      const cosHalf = Math.max(1e-4, mx * n0x + mz * n0z);
      const miterLen = halfWidth / cosHalf;
      const sMiter = halfWidth * Math.tan(theta * 0.5);
      const minAdjLen = Math.min(l0, l1);

      if (theta <= 0.21 && miterLen <= ROAD_MITER_LIMIT * halfWidth && sMiter <= 0.45 * minAdjLen) {
        // Mode 1: Pure shared miter
        jointMode[i] = 1;
        jointMiterLx[i] = px[i] - mx * miterLen;
        jointMiterLz[i] = pz[i] - mz * miterLen;
        jointMiterRx[i] = px[i] + mx * miterLen;
        jointMiterRz[i] = pz[i] + mz * miterLen;
      } else if (
        theta > 0.21 &&
        miterLen <= ROAD_MITER_LIMIT * halfWidth &&
        sMiter <= 0.45 * minAdjLen
      ) {
        // Mode 2: Concentric smooth curved arc join
        jointMode[i] = 2;
        segEndCut[i - 1] = sMiter;
        segStartCut[i] = sMiter;
        jointPivotX[i] = px[i] - t0x * sMiter + sSign * n0x * halfWidth;
        jointPivotZ[i] = pz[i] - t0z * sMiter + sSign * n0z * halfWidth;
      } else {
        // Mode 3: Clamped pivot-bevel / hairpin cap fallback
        jointMode[i] = 3;
      }
    } else {
      // 180-degree reversal hairpin
      jointMode[i] = 3;
      jointTheta[i] = Math.PI;
      jointSign[i] = 1;
    }
  }

  const trimStartM = opts.trimStartM ?? 0;
  const trimEndM = opts.trimEndM ?? 0;
  const trimStartCenterM = opts.trimStartCenterM ?? trimStartM;
  const trimEndCenterM = opts.trimEndCenterM ?? trimEndM;

  // Guard first/last segment against junction trim overlapping an adjacent Mode 2 bend cut
  if (segCount >= 2 && jointMode[1] === 2 && trimStartM + segEndCut[0] > 0.90 * segLen[0]) {
    jointMode[1] = 3;
    segEndCut[0] = 0;
    segStartCut[1] = 0;
  }
  if (
    segCount >= 2 &&
    jointMode[m - 2] === 2 &&
    segStartCut[segCount - 1] + trimEndM > 0.90 * segLen[segCount - 1]
  ) {
    jointMode[m - 2] = 3;
    segEndCut[segCount - 2] = 0;
    segStartCut[segCount - 1] = 0;
  }

  // Safety clamp on consecutive cuts per segment
  for (let i = 0; i < segCount; i++) {
    const sumCut = segStartCut[i] + segEndCut[i];
    if (sumCut > 0.90 * segLen[i]) {
      if (i > 0 && jointMode[i] === 2) {
        jointMode[i] = 3;
        segEndCut[i - 1] = 0;
        segStartCut[i] = 0;
      }
      if (i + 1 < m - 1 && jointMode[i + 1] === 2) {
        jointMode[i + 1] = 3;
        segEndCut[i] = 0;
        segStartCut[i + 1] = 0;
      }
    }
  }

  const uMin = opts.uMin;
  const uMax = opts.uMax;
  const uMid = (uMin + uMax) * 0.5;
  const uCapMin = opts.uCapMin;
  const uCapMax = opts.uCapMax;
  const uCapMid = (uCapMin + uCapMax) * 0.5;
  const vRepeatM = opts.vRepeatM;
  const ownsPoint = opts.ownsPoint;

  // Hoisted cumulative V cursor across ALL segments & bends (zero per-segment dash resets!)
  let vCursor = 0;

  // Optional start semicircular dead-end cap
  if (opts.emitStartCap && trimStartM <= 0.05) {
    emitEndpointSemicircleCap(
      acc,
      px[0],
      pz[0],
      -tx[0],
      -tz[0],
      nx[0],
      nz[0],
      halfWidth,
      yOffset,
      uCapMin,
      uCapMax,
      0,
      terrain,
      ownsPoint,
    );
  }

  // 3. Emit each 3-column ([L, C, R]) straight span and its following interior joint
  for (let i = 0; i < segCount; i++) {
    const L = segLen[i];
    const tStartDist = segStartCut[i] + (i === 0 ? trimStartM : 0);
    const tEndDist = segEndCut[i] + (i === segCount - 1 ? trimEndM : 0);
    const spanLen = L - tStartDist - tEndDist;

    if (spanLen > 0.08) {
      let l0x: number, l0z: number, c0x: number, c0z: number, r0x: number, r0z: number;
      let l1x: number, l1z: number, c1x: number, c1z: number, r1x: number, r1z: number;

      if (i > 0 && jointMode[i] === 1) {
        l0x = jointMiterLx[i];
        l0z = jointMiterLz[i];
        c0x = px[i];
        c0z = pz[i];
        r0x = jointMiterRx[i];
        r0z = jointMiterRz[i];
      } else {
        const startC =
          i === 0 &&
          trimStartCenterM > trimStartM + 0.05 &&
          trimStartCenterM + (i === segCount - 1 ? trimEndCenterM : segEndCut[i]) < L - 0.4
            ? trimStartCenterM
            : tStartDist;
        const bx = px[i] + tx[i] * tStartDist;
        const bz = pz[i] + tz[i] * tStartDist;
        l0x = bx - nx[i] * halfWidth;
        l0z = bz - nz[i] * halfWidth;
        c0x = px[i] + tx[i] * startC;
        c0z = pz[i] + tz[i] * startC;
        r0x = bx + nx[i] * halfWidth;
        r0z = bz + nz[i] * halfWidth;
      }

      if (i + 1 < m - 1 && jointMode[i + 1] === 1) {
        l1x = jointMiterLx[i + 1];
        l1z = jointMiterLz[i + 1];
        c1x = px[i + 1];
        c1z = pz[i + 1];
        r1x = jointMiterRx[i + 1];
        r1z = jointMiterRz[i + 1];
      } else {
        const endC =
          i === segCount - 1 &&
          trimEndCenterM > trimEndM + 0.05 &&
          (i === 0 ? trimStartCenterM : segStartCut[i]) + trimEndCenterM < L - 0.4
            ? trimEndCenterM
            : tEndDist;
        const ex = px[i + 1] - tx[i] * tEndDist;
        const ez = pz[i + 1] - tz[i] * tEndDist;
        l1x = ex - nx[i] * halfWidth;
        l1z = ez - nz[i] * halfWidth;
        c1x = px[i + 1] - tx[i] * endC;
        c1z = pz[i + 1] - tz[i] * endC;
        r1x = ex + nx[i] * halfWidth;
        r1z = ez + nz[i] * halfWidth;
      }

      const ts = computeTerrainSplitParams(c0x, c0z, c1x, c1z, spanLen, terrain, [
        [l0x, l0z, l1x, l1z],
        [r0x, r0z, r1x, r1z],
      ]);

      for (let s = 0; s < ts.length - 1; s++) {
        const ta = ts[s];
        const tb = ts[s + 1];

        const lax = l0x + (l1x - l0x) * ta;
        const laz = l0z + (l1z - l0z) * ta;
        const cax = c0x + (c1x - c0x) * ta;
        const caz = c0z + (c1z - c0z) * ta;
        const rax = r0x + (r1x - r0x) * ta;
        const raz = r0z + (r1z - r0z) * ta;

        const lbx = l0x + (l1x - l0x) * tb;
        const lbz = l0z + (l1z - l0z) * tb;
        const cbx = c0x + (c1x - c0x) * tb;
        const cbz = c0z + (c1z - c0z) * tb;
        const rbx = r0x + (r1x - r0x) * tb;
        const rbz = r0z + (r1z - r0z) * tb;

        const v0 = vCursor / vRepeatM;
        vCursor += (tb - ta) * spanLen;
        const v1 = vCursor / vRepeatM;

        const midX = (cax + cbx) * 0.5;
        const midZ = (caz + cbz) * 0.5;
        if (ownsPoint && !ownsPoint(midX, midZ)) continue;

        // Shared 3-column [L, C, R] sub-rib: exact terrain-crease conformance via pushTerrainQuad
        pushTerrainQuad(
          acc,
          lax, laz, uMin, v0,
          cax, caz, uMid, v0,
          cbx, cbz, uMid, v1,
          lbx, lbz, uMin, v1,
          yOffset,
          terrain,
        );
        pushTerrainQuad(
          acc,
          cax, caz, uMid, v0,
          rax, raz, uMax, v0,
          rbx, rbz, uMax, v1,
          cbx, cbz, uMid, v1,
          yOffset,
          terrain,
        );
      }
    } else if (spanLen > 0) {
      vCursor += spanLen;
    }

    // Emit following interior joint i + 1 if Mode 2 or Mode 3
    const jIdx = i + 1;
    if (jIdx < m - 1) {
      const mode = jointMode[jIdx];
      const theta = jointTheta[jIdx];
      const sSign = jointSign[jIdx];
      const n0x = nx[i];
      const n0z = nz[i];

      if (mode === 2) {
        const Ix = jointPivotX[jIdx];
        const Iz = jointPivotZ[jIdx];
        const slices = Math.max(2, Math.ceil(theta / (Math.PI / 12)));
        const arcStep = halfWidth * (theta / slices);
        const uInner = sSign > 0 ? uMax : uMin;
        const uOuter = sSign > 0 ? uMin : uMax;

        let prevRnX = n0x;
        let prevRnZ = n0z;
        for (let k = 0; k < slices; k++) {
          const phiNext = sSign * ((k + 1) / slices) * theta;
          const cp = Math.cos(phiNext);
          const sp = Math.sin(phiNext);
          const nextRnX = n0x * cp - n0z * sp;
          const nextRnZ = n0x * sp + n0z * cp;

          const ckx = Ix - sSign * prevRnX * halfWidth;
          const ckz = Iz - sSign * prevRnZ * halfWidth;
          const okx = Ix - sSign * prevRnX * (2 * halfWidth);
          const okz = Iz - sSign * prevRnZ * (2 * halfWidth);

          const cnx = Ix - sSign * nextRnX * halfWidth;
          const cnz = Iz - sSign * nextRnZ * halfWidth;
          const onx = Ix - sSign * nextRnX * (2 * halfWidth);
          const onz = Iz - sSign * nextRnZ * (2 * halfWidth);

          const v0 = vCursor / vRepeatM;
          vCursor += arcStep;
          const v1 = vCursor / vRepeatM;

          prevRnX = nextRnX;
          prevRnZ = nextRnZ;

          const midX = (ckx + cnx) * 0.5;
          const midZ = (ckz + cnz) * 0.5;
          if (ownsPoint && !ownsPoint(midX, midZ)) continue;

          if (sSign === 1) {
            // Right turn: Inner tri (C_k, I, C_{k+1}), Outer quad (O_k, C_k, C_{k+1}, O_{k+1})
            pushTerrainTri(
              acc,
              ckx, ckz, uMid, v0,
              Ix, Iz, uInner, (v0 + v1) * 0.5,
              cnx, cnz, uMid, v1,
              yOffset,
              terrain,
            );
            pushTerrainQuad(
              acc,
              okx, okz, uOuter, v0,
              ckx, ckz, uMid, v0,
              cnx, cnz, uMid, v1,
              onx, onz, uOuter, v1,
              yOffset,
              terrain,
            );
          } else {
            // Left turn: Inner tri (I, C_k, C_{k+1}), Outer quad (C_k, O_k, O_{k+1}, C_{k+1})
            pushTerrainTri(
              acc,
              Ix, Iz, uInner, (v0 + v1) * 0.5,
              ckx, ckz, uMid, v0,
              cnx, cnz, uMid, v1,
              yOffset,
              terrain,
            );
            pushTerrainQuad(
              acc,
              ckx, ckz, uMid, v0,
              okx, okz, uOuter, v0,
              onx, onz, uOuter, v1,
              cnx, cnz, uMid, v1,
              yOffset,
              terrain,
            );
          }
        }
      } else if (mode === 3 && theta > 1e-3) {
        // Clamped pivot-bevel / hairpin cap using unmarked cap UV band
        const pivX = px[jIdx];
        const pivZ = pz[jIdx];
        const slices = Math.max(2, Math.ceil(theta / (Math.PI / 12)));
        const arcStep = (halfWidth * theta * 0.5) / slices;
        const uOuterCap = sSign > 0 ? uCapMin : uCapMax;

        let prevRnX = n0x;
        let prevRnZ = n0z;
        for (let k = 0; k < slices; k++) {
          const phiNext = sSign * ((k + 1) / slices) * theta;
          const cp = Math.cos(phiNext);
          const sp = Math.sin(phiNext);
          const nextRnX = n0x * cp - n0z * sp;
          const nextRnZ = n0x * sp + n0z * cp;

          const okx = pivX - sSign * prevRnX * halfWidth;
          const okz = pivZ - sSign * prevRnZ * halfWidth;
          const onx = pivX - sSign * nextRnX * halfWidth;
          const onz = pivZ - sSign * nextRnZ * halfWidth;

          const v0 = vCursor / vRepeatM;
          vCursor += arcStep;
          const v1 = vCursor / vRepeatM;

          prevRnX = nextRnX;
          prevRnZ = nextRnZ;

          if (ownsPoint && !ownsPoint(pivX, pivZ)) continue;

          if (sSign === 1) {
            pushTerrainTri(
              acc,
              okx, okz, uOuterCap, v0,
              pivX, pivZ, uCapMid, (v0 + v1) * 0.5,
              onx, onz, uOuterCap, v1,
              yOffset,
              terrain,
            );
          } else {
            pushTerrainTri(
              acc,
              pivX, pivZ, uCapMid, (v0 + v1) * 0.5,
              okx, okz, uOuterCap, v0,
              onx, onz, uOuterCap, v1,
              yOffset,
              terrain,
            );
          }
        }
      }
    }
  }

  // Optional end semicircular dead-end cap
  if (opts.emitEndCap && trimEndM <= 0.05) {
    const last = segCount - 1;
    emitEndpointSemicircleCap(
      acc,
      px[m - 1],
      pz[m - 1],
      tx[last],
      tz[last],
      -nx[last],
      -nz[last],
      halfWidth,
      yOffset,
      uCapMin,
      uCapMax,
      vCursor / vRepeatM,
      terrain,
      ownsPoint,
    );
  }
}

interface CorridorSeg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  ux: number;
  uz: number;
  len: number;
  halfW: number;
  kind: number;
  polyId: number;
}

interface RoadSubSeg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  ux: number;
  uz: number;
  len: number;
  halfW: number;
  widthM: number;
  kind: number;
  nameIdx: number;
  polyId: number;
  isPolyStart: boolean;
  isPolyEnd: boolean;
  startSetbackL: number;
  startSetbackR: number;
  endSetbackL: number;
  endSetbackR: number;
  startNodeId: number;
  endNodeId: number;
  startIsJunction: boolean;
  endIsJunction: boolean;
}

interface JunctionArm {
  segIdx: number;
  isStart: boolean;
  ux: number;
  uz: number;
  phi: number;
  halfW: number;
  widthM: number;
  kind: number;
  nameIdx: number;
  polyId: number;
  segLen: number;
}

interface JunctionNode {
  jx: number;
  jz: number;
  arms: JunctionArm[];
  isTrueJunction: boolean;
  capRadius: number;
}

function insertIntoCorridorGrid(grid: Map<string, CorridorSeg[]>, seg: CorridorSeg): void {
  const pad = seg.halfW + 4.8;
  const cx0 = Math.floor((Math.min(seg.x0, seg.x1) - pad) / CORRIDOR_GRID_CELL_M);
  const cx1 = Math.floor((Math.max(seg.x0, seg.x1) + pad) / CORRIDOR_GRID_CELL_M);
  const cz0 = Math.floor((Math.min(seg.z0, seg.z1) - pad) / CORRIDOR_GRID_CELL_M);
  const cz1 = Math.floor((Math.max(seg.z0, seg.z1) + pad) / CORRIDOR_GRID_CELL_M);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const k = `${cx},${cz}`;
      let list = grid.get(k);
      if (!list) {
        list = [];
        grid.set(k, list);
      }
      list.push(seg);
    }
  }
}

function insertIntoBuildingGrid(
  grid: Map<string, BuildingCollider[]>,
  b: BuildingCollider,
): void {
  const cx0 = Math.floor(b.minX / CORRIDOR_GRID_CELL_M);
  const cx1 = Math.floor(b.maxX / CORRIDOR_GRID_CELL_M);
  const cz0 = Math.floor(b.minZ / CORRIDOR_GRID_CELL_M);
  const cz1 = Math.floor(b.maxZ / CORRIDOR_GRID_CELL_M);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const k = `${cx},${cz}`;
      let list = grid.get(k);
      if (!list) {
        list = [];
        grid.set(k, list);
      }
      list.push(b);
    }
  }
}

function isInsideBuildingGrid(
  x: number,
  z: number,
  buildingGrid: Map<string, BuildingCollider[]>,
): boolean {
  const cx = Math.floor(x / CORRIDOR_GRID_CELL_M);
  const cz = Math.floor(z / CORRIDOR_GRID_CELL_M);
  const list = buildingGrid.get(`${cx},${cz}`);
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    if (pointInPolygonXZ(x, z, b.flat)) return true;
  }
  return false;
}

/**
 * Push a candidate streetlamp or tree cleanly outside ALL road corridors (kind 0..5)
 * and ground-level building colliders, or return null if trapped in a narrow island.
 */
function resolveOutsideRoadCorridor(
  origX: number,
  origZ: number,
  minClearanceM: number,
  maxShiftM: number,
  paritySign: 1 | -1,
  roadGrid: Map<string, CorridorSeg[]>,
  buildingGrid: Map<string, BuildingCollider[]>,
): [number, number] | null {
  let px = origX;
  let pz = origZ;

  for (let iter = 0; iter < 3; iter++) {
    const gx = Math.floor(px / CORRIDOR_GRID_CELL_M);
    const gz = Math.floor(pz / CORRIDOR_GRID_CELL_M);
    let worst: CorridorSeg | null = null;
    let worstClr = Infinity;
    let worstCx = px;
    let worstCz = pz;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = roadGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          const res = distSqPointToSegment(px, pz, s.x0, s.z0, s.x1, s.z1);
          const clr = Math.sqrt(res.distSq) - s.halfW;
          if (clr < worstClr) {
            worstClr = clr;
            worst = s;
            worstCx = res.closestX;
            worstCz = res.closestZ;
          }
        }
      }
    }

    if (!worst || worstClr >= minClearanceM) break;

    const dx = px - worstCx;
    const dz = pz - worstCz;
    const dist = Math.hypot(dx, dz);
    let nx: number;
    let nz: number;
    if (dist < 0.05) {
      nx = -worst.uz * paritySign;
      nz = worst.ux * paritySign;
    } else {
      nx = dx / dist;
      nz = dz / dist;
    }

    const targetDist = worst.halfW + minClearanceM + 0.08;
    let candX = worstCx + nx * targetDist;
    let candZ = worstCz + nz * targetDist;
    if (isInsideBuildingGrid(candX, candZ, buildingGrid)) {
      candX = worstCx - nx * targetDist;
      candZ = worstCz - nz * targetDist;
    }
    px = candX;
    pz = candZ;
  }

  if (Math.hypot(px - origX, pz - origZ) > maxShiftM) return null;
  if (isInsideBuildingGrid(px, pz, buildingGrid)) return null;

  // Strict post-push verification against ALL road corridors in 3x3 cells
  const gx = Math.floor(px / CORRIDOR_GRID_CELL_M);
  const gz = Math.floor(pz / CORRIDOR_GRID_CELL_M);
  const minAllowed = minClearanceM - 0.02;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = roadGrid.get(`${gx + ox},${gz + oz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const res = distSqPointToSegment(px, pz, s.x0, s.z0, s.x1, s.z1);
        if (Math.sqrt(res.distSq) - s.halfW < minAllowed) {
          return null;
        }
      }
    }
  }

  return [px, pz];
}

function isNearUrbanVehicularRoad(
  x: number,
  z: number,
  bufferM: number,
  roadGrid: Map<string, CorridorSeg[]>,
): boolean {
  const gx = Math.floor(x / CORRIDOR_GRID_CELL_M);
  const gz = Math.floor(z / CORRIDOR_GRID_CELL_M);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = roadGrid.get(`${gx + ox},${gz + oz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (s.kind > 2) continue;
        const limit = s.halfW + bufferM;
        const res = distSqPointToSegment(x, z, s.x0, s.z0, s.x1, s.z1);
        if (res.distSq < limit * limit) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Hard belt-and-suspenders check: returns true if a sidewalk point falls inside any
 * non-collinear crossing road, park trail, or REV bikeway corridor (other.halfW + 0.35m).
 */
function hitsCrossingRoadCorridor(
  px: number,
  pz: number,
  parentSeg: RoadSubSeg,
  roadGrid: Map<string, CorridorSeg[]>,
): boolean {
  const gx = Math.floor(px / CORRIDOR_GRID_CELL_M);
  const gz = Math.floor(pz / CORRIDOR_GRID_CELL_M);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = roadGrid.get(`${gx + ox},${gz + oz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const other = list[i];
        // Ignore grade-separated motorways and own polyline
        if (other.kind === 0 || other.polyId === parentSeg.polyId) continue;

        // Ignore collinear continuation of the same vehicular street
        if (other.kind <= 2) {
          const absDot = Math.abs(other.ux * parentSeg.ux + other.uz * parentSeg.uz);
          if (absDot > 0.94) {
            const omx = (other.x0 + other.x1) * 0.5;
            const omz = (other.z0 + other.z1) * 0.5;
            const perpDist = Math.abs(
              (omx - parentSeg.x0) * -parentSeg.uz + (omz - parentSeg.z0) * parentSeg.ux,
            );
            if (perpDist < 1.5) continue;
          }
        }

        const limit = other.halfW + 0.35;
        const res = distSqPointToSegment(px, pz, other.x0, other.z0, other.x1, other.z1);
        if (res.distSq < limit * limit) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Stage 1: Split urban street sub-segments (kind 1/2) at all interior X-crossings and
 * T-junction stem-to-interior contacts before junction clustering.
 */
function splitStreetIntersections(rawSegs: RoadSubSeg[]): RoadSubSeg[] {
  const n = rawSegs.length;
  if (n < 2) return rawSegs;

  const cellSize = CORRIDOR_GRID_CELL_M;
  const segGrid = new Map<string, number[]>();
  const addToGrid = (idx: number, seg: RoadSubSeg) => {
    const pad = seg.halfW + 4.0;
    const cx0 = Math.floor((Math.min(seg.x0, seg.x1) - pad) / cellSize);
    const cx1 = Math.floor((Math.max(seg.x0, seg.x1) + pad) / cellSize);
    const cz0 = Math.floor((Math.min(seg.z0, seg.z1) - pad) / cellSize);
    const cz1 = Math.floor((Math.max(seg.z0, seg.z1) + pad) / cellSize);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = `${cx},${cz}`;
        let list = segGrid.get(k);
        if (!list) {
          list = [];
          segGrid.set(k, list);
        }
        list.push(idx);
      }
    }
  };

  for (let i = 0; i < n; i++) {
    addToGrid(i, rawSegs[i]);
  }

  const splits: number[][] = Array.from({ length: n }, () => []);
  const seenPairs = new Set<number>();

  // 1a. Interior X-crossings
  for (let i = 0; i < n; i++) {
    const a = rawSegs[i];
    const minAx = Math.min(a.x0, a.x1) - 0.5;
    const maxAx = Math.max(a.x0, a.x1) + 0.5;
    const minAz = Math.min(a.z0, a.z1) - 0.5;
    const maxAz = Math.max(a.z0, a.z1) + 0.5;

    const cx0 = Math.floor(minAx / cellSize);
    const cx1 = Math.floor(maxAx / cellSize);
    const cz0 = Math.floor(minAz / cellSize);
    const cz1 = Math.floor(maxAz / cellSize);

    const rx = a.x1 - a.x0;
    const rz = a.z1 - a.z0;

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = segGrid.get(`${cx},${cz}`);
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const j = bucket[bi];
          if (j <= i) continue;
          const b = rawSegs[j];
          if (a.polyId === b.polyId) continue;

          const pairKey = i * n + j;
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          if (
            Math.max(b.x0, b.x1) < minAx ||
            Math.min(b.x0, b.x1) > maxAx ||
            Math.max(b.z0, b.z1) < minAz ||
            Math.min(b.z0, b.z1) > maxAz
          ) {
            continue;
          }

          if (Math.abs(a.ux * b.ux + a.uz * b.uz) >= 0.978) continue;

          const sx = b.x1 - b.x0;
          const sz = b.z1 - b.z0;
          const denom = rx * sz - rz * sx;
          if (Math.abs(denom) < 1e-6) continue;

          const t = ((b.x0 - a.x0) * sz - (b.z0 - a.z0) * sx) / denom;
          const u = ((b.x0 - a.x0) * rz - (b.z0 - a.z0) * rx) / denom;
          if (t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99) {
            splits[i].push(t);
            splits[j].push(u);
          }
        }
      }
    }
  }

  // 1b. T-junction stem-to-interior splits (and kissing interior-vertex splits)
  const checkEndpoint = (segIdx: number, isStart: boolean) => {
    const a = rawSegs[segIdx];
    const ex = isStart ? a.x0 : a.x1;
    const ez = isStart ? a.z0 : a.z1;
    const isTerminus = isStart ? a.isPolyStart : a.isPolyEnd;

    const gx = Math.floor(ex / cellSize);
    const gz = Math.floor(ez / cellSize);

    // Collect candidate segments from 3x3 cells
    const candidates: number[] = [];
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = segGrid.get(`${gx + ox},${gz + oz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (rawSegs[j].polyId === a.polyId) continue;
          candidates.push(j);
        }
      }
    }

    // Check if endpoint is already within 1.5m of any other polyline's endpoint
    for (let k = 0; k < candidates.length; k++) {
      const b = rawSegs[candidates[k]];
      if (
        (ex - b.x0) * (ex - b.x0) + (ez - b.z0) * (ez - b.z0) <= 2.25 ||
        (ex - b.x1) * (ex - b.x1) + (ez - b.z1) * (ez - b.z1) <= 2.25
      ) {
        return;
      }
    }

    let bestBIdx = -1;
    let bestDistSq = Infinity;
    let bestT = 0;
    let bestJx = ex;
    let bestJz = ez;

    for (let k = 0; k < candidates.length; k++) {
      const j = candidates[k];
      const b = rawSegs[j];
      if (Math.abs(a.ux * b.ux + a.uz * b.uz) >= 0.92) continue;

      const bdx = b.x1 - b.x0;
      const bdz = b.z1 - b.z0;
      const bLenSq = bdx * bdx + bdz * bdz;
      if (bLenSq < 16) continue;

      const t = ((ex - b.x0) * bdx + (ez - b.z0) * bdz) / bLenSq;
      if (t <= 0.02 || t >= 0.98) continue;
      if (t * b.len < 2.0 || (1 - t) * b.len < 2.0) continue;

      const jx = b.x0 + bdx * t;
      const jz = b.z0 + bdz * t;
      const dSq = (ex - jx) * (ex - jx) + (ez - jz) * (ez - jz);
      const maxDist = isTerminus ? b.halfW + 3.5 : 1.5;
      if (dSq <= maxDist * maxDist && dSq < bestDistSq) {
        bestDistSq = dSq;
        bestBIdx = j;
        bestT = t;
        bestJx = jx;
        bestJz = jz;
      }
    }

    if (bestBIdx >= 0) {
      splits[bestBIdx].push(bestT);
      if (isTerminus) {
        const b = rawSegs[bestBIdx];
        const bdx = b.x1 - b.x0;
        const bdz = b.z1 - b.z0;
        // Prefer straight ray extension along `a`'s own tangent so long streets never swing sideways
        const outX = isStart ? -a.ux : a.ux;
        const outZ = isStart ? -a.uz : a.uz;
        const det = outX * bdz - outZ * bdx;
        let snapX = bestJx;
        let snapZ = bestJz;
        let canSnap = a.len <= 25;
        if (Math.abs(det) > 1e-4) {
          const sRay = ((b.x0 - ex) * bdz - (b.z0 - ez) * bdx) / det;
          const uRay = ((b.x0 - ex) * outZ - (b.z0 - ez) * outX) / det;
          if (
            sRay >= -1.0 &&
            sRay <= b.halfW + 3.5 &&
            uRay > 0.02 &&
            uRay < 0.98 &&
            uRay * b.len >= 2.0 &&
            (1 - uRay) * b.len >= 2.0
          ) {
            snapX = ex + outX * sRay;
            snapZ = ez + outZ * sRay;
            splits[bestBIdx].push(uRay);
            canSnap = true;
          }
        }
        if (canSnap) {
          const otherX = isStart ? a.x1 : a.x0;
          const otherZ = isStart ? a.z1 : a.z0;
          const newLen = Math.hypot(otherX - snapX, otherZ - snapZ);
          if (newLen >= 0.5) {
            if (isStart) {
              a.x0 = snapX;
              a.z0 = snapZ;
            } else {
              a.x1 = snapX;
              a.z1 = snapZ;
            }
            a.len = newLen;
            a.ux = (a.x1 - a.x0) / newLen;
            a.uz = (a.z1 - a.z0) / newLen;
          }
        }
      }
    }
  };

  for (let i = 0; i < n; i++) {
    checkEndpoint(i, true);
    checkEndpoint(i, false);
  }

  // 1c. Materialize split sub-segments preserving polyline order
  const out: RoadSubSeg[] = [];
  for (let i = 0; i < n; i++) {
    const seg = rawSegs[i];
    const sp = splits[i];
    if (sp.length === 0) {
      out.push(seg);
      continue;
    }

    sp.sort((u, v) => u - v);
    const minDt = 1.0 / Math.max(seg.len, 1);
    const pts: number[] = [0];
    for (let k = 0; k < sp.length; k++) {
      const t = sp[k];
      if (t - pts[pts.length - 1] >= minDt && 1 - t >= minDt) {
        pts.push(t);
      }
    }
    pts.push(1);

    if (pts.length === 2) {
      out.push(seg);
      continue;
    }

    const dx = seg.x1 - seg.x0;
    const dz = seg.z1 - seg.z0;
    for (let k = 0; k < pts.length - 1; k++) {
      const t0 = pts[k];
      const t1 = pts[k + 1];
      const sx0 = seg.x0 + dx * t0;
      const sz0 = seg.z0 + dz * t0;
      const sx1 = seg.x0 + dx * t1;
      const sz1 = seg.z0 + dz * t1;
      const subLen = Math.hypot(sx1 - sx0, sz1 - sz0);
      if (subLen < 0.4) continue;
      out.push({
        x0: sx0,
        z0: sz0,
        x1: sx1,
        z1: sz1,
        ux: (sx1 - sx0) / subLen,
        uz: (sz1 - sz0) / subLen,
        len: subLen,
        halfW: seg.halfW,
        widthM: seg.widthM,
        kind: seg.kind,
        nameIdx: seg.nameIdx,
        polyId: seg.polyId,
        isPolyStart: seg.isPolyStart && k === 0,
        isPolyEnd: seg.isPolyEnd && k === pts.length - 2,
        startSetbackL: 0,
        startSetbackR: 0,
        endSetbackL: 0,
        endSetbackR: 0,
        startNodeId: -1,
        endNodeId: -1,
        startIsJunction: false,
        endIsJunction: false,
      });
    }
  }

  return out;
}

/**
 * Emit a single raised flanking sidewalk strip with synchronized terrain tessellation,
 * anchored granite inner curb lip (h + Y_OFF_ROAD - 0.04), deepened hillside outer skirt (-0.60m),
 * junction-only end-caps, and hard belt-and-suspenders road-corridor overlap culling.
 */
function addFlankingSidewalkWithCurb(
  acc: GeomAcc,
  seg: RoadSubSeg,
  side: -1 | 1, // -1 = left side [-halfW - swW, -halfW], +1 = right side [+halfW, +halfW + swW]
  startDist: number,
  endDist: number,
  capStart: boolean,
  capEnd: boolean,
  terrain: TerrainHeightSampler,
  roadGrid: Map<string, CorridorSeg[]>,
  ownsPoint?: (x: number, z: number) => boolean,
): void {
  const span = endDist - startDist;
  if (span < 1.0) return;

  const swWidth = SIDEWALK_WIDTH_M;
  const rx = -seg.uz;
  const rz = seg.ux;

  const leftOff = side === 1 ? seg.halfW : -(seg.halfW + swWidth);
  const rightOff = side === 1 ? seg.halfW + swWidth : -seg.halfW;

  const sx0 = seg.x0 + seg.ux * startDist;
  const sz0 = seg.z0 + seg.uz * startDist;
  const sx1 = seg.x0 + seg.ux * endDist;
  const sz1 = seg.z0 + seg.uz * endDist;

  const midOff = (leftOff + rightOff) * 0.5;
  const ts = computeTerrainSplitParams(
    sx0 + rx * midOff,
    sz0 + rz * midOff,
    sx1 + rx * midOff,
    sz1 + rz * midOff,
    span,
    terrain,
    [
      [sx0 + rx * leftOff, sz0 + rz * leftOff, sx1 + rx * leftOff, sz1 + rz * leftOff],
      [sx0 + rx * rightOff, sz0 + rz * rightOff, sx1 + rx * rightOff, sz1 + rz * rightOff],
    ],
  );

  const curbBottomOff = Y_OFF_ROAD - 0.04; // Anchored 4cm below asphalt surface
  const outerSkirtDrop = 0.60;

  let prevEmitted = false;
  let lastEmittedSub = -1;
  const subCount = ts.length - 1;
  const emittedMask = new Uint8Array(subCount);

  // Pre-evaluate ownership & belt-and-suspenders road-corridor clearance per sub-quad
  for (let s = 0; s < subCount; s++) {
    const d0 = ts[s] * span;
    const d1 = ts[s + 1] * span;
    const cx0 = sx0 + seg.ux * d0;
    const cz0 = sz0 + seg.uz * d0;
    const cx1 = sx0 + seg.ux * d1;
    const cz1 = sz0 + seg.uz * d1;

    const alx = cx0 + rx * leftOff;
    const alz = cz0 + rz * leftOff;
    const arx = cx0 + rx * rightOff;
    const arz = cz0 + rz * rightOff;
    const blx = cx1 + rx * leftOff;
    const blz = cz1 + rz * leftOff;
    const brx = cx1 + rx * rightOff;
    const brz = cz1 + rz * rightOff;

    const qmx = (alx + arx + blx + brx) * 0.25;
    const qmz = (alz + arz + blz + brz) * 0.25;
    if (ownsPoint && !ownsPoint(qmx, qmz)) continue;

    const curbMx = side === 1 ? (alx + blx) * 0.5 : (arx + brx) * 0.5;
    const curbMz = side === 1 ? (alz + blz) * 0.5 : (arz + brz) * 0.5;

    if (
      hitsCrossingRoadCorridor(qmx, qmz, seg, roadGrid) ||
      hitsCrossingRoadCorridor(curbMx, curbMz, seg, roadGrid)
    ) {
      continue;
    }

    emittedMask[s] = 1;
    lastEmittedSub = s;
  }

  for (let s = 0; s < subCount; s++) {
    if (!emittedMask[s]) {
      prevEmitted = false;
      continue;
    }

    const d0 = ts[s] * span;
    const d1 = ts[s + 1] * span;
    const cx0 = sx0 + seg.ux * d0;
    const cz0 = sz0 + seg.uz * d0;
    const cx1 = sx0 + seg.ux * d1;
    const cz1 = sz0 + seg.uz * d1;

    const alx = cx0 + rx * leftOff;
    const alz = cz0 + rz * leftOff;
    const arx = cx0 + rx * rightOff;
    const arz = cz0 + rz * rightOff;
    const blx = cx1 + rx * leftOff;
    const blz = cz1 + rz * leftOff;
    const brx = cx1 + rx * rightOff;
    const brz = cz1 + rz * rightOff;

    const hAL = terrain.getHeight(alx, alz);
    const hAR = terrain.getHeight(arx, arz);
    const hBL = terrain.getHeight(blx, blz);
    const hBR = terrain.getHeight(brx, brz);

    const yAL = hAL + Y_OFF_SIDEWALK;
    const yAR = hAR + Y_OFF_SIDEWALK;
    const yBL = hBL + Y_OFF_SIDEWALK;
    const yBR = hBR + Y_OFF_SIDEWALK;

    const v0 = d0 / 12;
    const v1 = d1 / 12;

    const qmx = (alx + arx + blx + brx) * 0.25;
    const qmz = (alz + arz + blz + brz) * 0.25;
    const sn = terrain.getSurfaceNormal(qmx, qmz);

    // 1. Top sidewalk deck (1.0x vertex color, sloped terrain normal, upward +Y)
    // Normalize U so u=0 is ALWAYS the road-facing granite curb edge and u=1 is the building edge!
    const uLeft = side === 1 ? 0 : 1;
    const uRight = side === 1 ? 1 : 0;
    pushColoredQuad(
      acc,
      alx, yAL, alz,
      arx, yAR, arz,
      brx, yBR, brz,
      blx, yBL, blz,
      sn.nx, sn.ny, sn.nz,
      uLeft, v0, uRight, v1,
      1.0, 1.0, 1.0,
    );

    // 2. Anchored granite curb lip facing into the road (0.78x) + deepened outer hillside skirt (0.76x)
    // Curb face UVs: u = street distance / 12 (matches top curbstone joints!), v = 0 bottom -> 1 top arris
    if (side === 1) {
      pushColoredQuad(
        acc,
        blx, hBL + curbBottomOff, blz,
        alx, hAL + curbBottomOff, alz,
        alx, yAL, alz,
        blx, yBL, blz,
        -rx, 0, -rz,
        v1, 0, v0, 1,
        0.78, 0.78, 0.78,
      );
      pushColoredQuad(
        acc,
        arx, hAR - outerSkirtDrop, arz,
        brx, hBR - outerSkirtDrop, brz,
        brx, yBR, brz,
        arx, yAR, arz,
        rx, 0, rz,
        v0, 0, v1, 1,
        0.76, 0.76, 0.76,
      );
    } else {
      pushColoredQuad(
        acc,
        arx, hAR + curbBottomOff, arz,
        brx, hBR + curbBottomOff, brz,
        brx, yBR, brz,
        arx, yAR, arz,
        rx, 0, rz,
        v0, 0, v1, 1,
        0.78, 0.78, 0.78,
      );
      pushColoredQuad(
        acc,
        blx, hBL - outerSkirtDrop, blz,
        alx, hAL - outerSkirtDrop, alz,
        alx, yAL, alz,
        blx, yBL, blz,
        -rx, 0, -rz,
        v1, 0, v0, 1,
        0.76, 0.76, 0.76,
      );
    }

    // 3. Closed end-caps ONLY at true junction-trimmed ends (never at mid-street bend joints)
    const needStartCap = (s === 0 && capStart) || (!prevEmitted && s > 0);
    const nextEmitted = s + 1 < subCount && emittedMask[s + 1] === 1;
    const needEndCap = (s === lastEmittedSub && capEnd) || (!nextEmitted && s < subCount - 1);

    if (needStartCap) {
      pushColoredQuad(
        acc,
        alx, hAL + curbBottomOff, alz,
        arx, hAR + curbBottomOff, arz,
        arx, yAR, arz,
        alx, yAL, alz,
        -seg.ux, 0, -seg.uz,
        0, 0, 1, 0.2,
        0.80, 0.80, 0.80,
      );
    }
    if (needEndCap) {
      pushColoredQuad(
        acc,
        brx, hBR + curbBottomOff, brz,
        blx, hBL + curbBottomOff, blz,
        blx, yBL, blz,
        brx, yBR, brz,
        seg.ux, 0, seg.uz,
        0, 0, 1, 0.2,
        0.80, 0.80, 0.80,
      );
    }
    prevEmitted = true;
  }
}

/**
 * Emit a seamless outer sidewalk corner arc bridging two same-street segments around a curve.
 */
function emitOuterSidewalkBendArc(
  acc: GeomAcc,
  px: number,
  pz: number,
  a0: JunctionArm,
  a1: JunctionArm,
  outerNormal0x: number,
  outerNormal0z: number,
  outerNormal1x: number,
  outerNormal1z: number,
  halfW: number,
  parentSeg: RoadSubSeg,
  terrain: TerrainHeightSampler,
  roadGrid: Map<string, CorridorSeg[]>,
  ownsPoint?: (x: number, z: number) => boolean,
): void {
  const dot = clamp(outerNormal0x * outerNormal1x + outerNormal0z * outerNormal1z, -1, 1);
  const arcAngle = Math.acos(dot);
  if (arcAngle < 0.08 || arcAngle > Math.PI * 0.92) return;

  const cross = outerNormal0x * outerNormal1z - outerNormal0z * outerNormal1x;
  const sSign = cross >= 0 ? 1 : -1;
  const slices = Math.max(2, Math.ceil(arcAngle / (Math.PI / 10)));
  const rInner = halfW;
  const rOuter = halfW + SIDEWALK_WIDTH_M;
  const curbBotOff = Y_OFF_ROAD - 0.04;
  const skirtDrop = 0.60;

  let prevNx = outerNormal0x;
  let prevNz = outerNormal0z;
  for (let k = 0; k < slices; k++) {
    const phi = sSign * ((k + 1) / slices) * arcAngle;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const nextNx = outerNormal0x * cp - outerNormal0z * sp;
    const nextNz = outerNormal0x * sp + outerNormal0z * cp;

    const i0x = px + prevNx * rInner;
    const i0z = pz + prevNz * rInner;
    const o0x = px + prevNx * rOuter;
    const o0z = pz + prevNz * rOuter;
    const i1x = px + nextNx * rInner;
    const i1z = pz + nextNz * rInner;
    const o1x = px + nextNx * rOuter;
    const o1z = pz + nextNz * rOuter;

    prevNx = nextNx;
    prevNz = nextNz;

    const qmx = (i0x + o0x + i1x + o1x) * 0.25;
    const qmz = (i0z + o0z + i1z + o1z) * 0.25;
    if (ownsPoint && !ownsPoint(qmx, qmz)) continue;
    if (
      hitsCrossingRoadCorridor(qmx, qmz, parentSeg, roadGrid) ||
      hitsCrossingRoadCorridor((i0x + i1x) * 0.5, (i0z + i1z) * 0.5, parentSeg, roadGrid)
    ) {
      continue;
    }
    // Keep unused arm parameters checked only via a0/a1 safety
    if (a0.segLen < 0.5 || a1.segLen < 0.5) continue;

    const hI0 = terrain.getHeight(i0x, i0z);
    const hO0 = terrain.getHeight(o0x, o0z);
    const hI1 = terrain.getHeight(i1x, i1z);
    const hO1 = terrain.getHeight(o1x, o1z);
    const yI0 = hI0 + Y_OFF_SIDEWALK;
    const yO0 = hO0 + Y_OFF_SIDEWALK;
    const yI1 = hI1 + Y_OFF_SIDEWALK;
    const yO1 = hO1 + Y_OFF_SIDEWALK;
    const sn = terrain.getSurfaceNormal(qmx, qmz);

    const arcStepV = ((rInner + SIDEWALK_WIDTH_M * 0.5) * (arcAngle / slices)) / 12;
    const vArc0 = k * arcStepV;
    const vArc1 = (k + 1) * arcStepV;

    // Ensure upward +Y deck winding based on sweep sign (u=0 at inner curb edge, u=1 at outer edge)
    if (sSign === 1) {
      pushColoredQuad(
        acc,
        o0x, yO0, o0z,
        i0x, yI0, i0z,
        i1x, yI1, i1z,
        o1x, yO1, o1z,
        sn.nx, sn.ny, sn.nz,
        1, vArc0, 0, vArc1,
        1.0, 1.0, 1.0,
      );
      pushColoredQuad(
        acc,
        i1x, hI1 + curbBotOff, i1z,
        i0x, hI0 + curbBotOff, i0z,
        i0x, yI0, i0z,
        i1x, yI1, i1z,
        -prevNx, 0, -prevNz,
        0, vArc0, 1, vArc1,
        0.78, 0.78, 0.78,
      );
      pushColoredQuad(
        acc,
        o0x, hO0 - skirtDrop, o0z,
        o1x, hO1 - skirtDrop, o1z,
        o1x, yO1, o1z,
        o0x, yO0, o0z,
        prevNx, 0, prevNz,
        0, vArc0, 1, vArc1,
        0.76, 0.76, 0.76,
      );
    } else {
      pushColoredQuad(
        acc,
        i0x, yI0, i0z,
        o0x, yO0, o0z,
        o1x, yO1, o1z,
        i1x, yI1, i1z,
        sn.nx, sn.ny, sn.nz,
        0, vArc0, 1, vArc1,
        1.0, 1.0, 1.0,
      );
      pushColoredQuad(
        acc,
        i0x, hI0 + curbBotOff, i0z,
        i1x, hI1 + curbBotOff, i1z,
        i1x, yI1, i1z,
        i0x, yI0, i0z,
        -prevNx, 0, -prevNz,
        0, vArc0, 1, vArc1,
        0.78, 0.78, 0.78,
      );
      pushColoredQuad(
        acc,
        o1x, hO1 - skirtDrop, o1z,
        o0x, hO0 - skirtDrop, o0z,
        o0x, yO0, o0z,
        o1x, yO1, o1z,
        prevNx, 0, prevNz,
        0, vArc0, 1, vArc1,
        0.76, 0.76, 0.76,
      );
    }
  }
}

/**
 * 2D Sutherland-Hodgman half-plane clip: retains vertices where eval(x, z) <= 0.
 */
function clipPolygon2D(
  poly: number[],
  evalFn: (x: number, z: number) => number,
): number[] {
  const n = poly.length / 2;
  if (n < 3) return [];
  const out: number[] = [];
  let prevX = poly[(n - 1) * 2];
  let prevZ = poly[(n - 1) * 2 + 1];
  let prevD = evalFn(prevX, prevZ);

  for (let i = 0; i < n; i++) {
    const curX = poly[i * 2];
    const curZ = poly[i * 2 + 1];
    const curD = evalFn(curX, curZ);
    const curIn = curD <= 1e-7;
    const prevIn = prevD <= 1e-7;

    if (curIn !== prevIn) {
      const denom = prevD - curD;
      const t = Math.abs(denom) > 1e-12 ? clamp(prevD / denom, 0, 1) : 0.5;
      out.push(prevX + (curX - prevX) * t, prevZ + (curZ - prevZ) * t);
    }
    if (curIn) {
      out.push(curX, curZ);
    }
    prevX = curX;
    prevZ = curZ;
    prevD = curD;
  }

  return out;
}

function emitConformedSingleTri(
  acc: GeomAcc,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  yOff: number,
  terrain: TerrainHeightSampler,
): void {
  // 2D cross in XZ: (x1 - x0)*(z2 - z0) - (z1 - z0)*(x2 - x0) < 0 corresponds to upward +Y normal
  const cross2 = (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0);
  if (Math.abs(cross2) < 1e-6) return;
  let bx = x1, bz = z1, cx = x2, cz = z2;
  if (cross2 > 0) {
    bx = x2;
    bz = z2;
    cx = x1;
    cz = z1;
  }
  pushTerrainTri(
    acc,
    x0, z0, x0 * 0.02, z0 * 0.02,
    bx, bz, bx * 0.02, bz * 0.02,
    cx, cz, cx * 0.02, cz * 0.02,
    yOff,
    terrain,
  );
}

function emitConformedConvexPoly(
  acc: GeomAcc,
  poly: number[],
  yOff: number,
  terrain: TerrainHeightSampler,
): void {
  const n = poly.length / 2;
  if (n < 3) return;
  const x0 = poly[0];
  const z0 = poly[1];
  for (let i = 1; i < n - 1; i++) {
    emitConformedSingleTri(
      acc,
      x0, z0,
      poly[i * 2], poly[i * 2 + 1],
      poly[(i + 1) * 2], poly[(i + 1) * 2 + 1],
      yOff,
      terrain,
    );
  }
}

/**
 * Conform a park, Mount Royal forest, or canal water triangle exactly to Three.js PlaneGeometry
 * terrain cells & anti-diagonals (tx + tz = 1) via Sutherland-Hodgman clipping, guaranteeing
 * 0.000m vertical float/burial error and strictly upward +Y triangle winding for both CW and CCW inputs.
 */
function emitGridConformedTriangle(
  acc: GeomAcc,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  yOff: number,
  terrain: TerrainHeightSampler,
): void {
  const g = terrain.grid;
  const sx = terrain.stepX;
  const sz = terrain.stepZ;
  if (g.cols < 2 || g.rows < 2 || sx <= 1e-6 || sz <= 1e-6) {
    emitConformedSingleTri(acc, x0, z0, x1, z1, x2, z2, yOff, terrain);
    return;
  }

  const u0 = (x0 - g.minX) / sx;
  const u1 = (x1 - g.minX) / sx;
  const u2 = (x2 - g.minX) / sx;
  const v0 = (z0 - g.minZ) / sz;
  const v1 = (z1 - g.minZ) / sz;
  const v2 = (z2 - g.minZ) / sz;

  const cxMin = clamp(Math.floor(Math.min(u0, u1, u2)), 0, g.cols - 2);
  const cxMax = clamp(Math.floor(Math.max(u0, u1, u2)), 0, g.cols - 2);
  const czMin = clamp(Math.floor(Math.min(v0, v1, v2)), 0, g.rows - 2);
  const czMax = clamp(Math.floor(Math.max(v0, v1, v2)), 0, g.rows - 2);

  // Fast zero-allocation path when the entire triangle lies inside a single PlaneGeometry triangle
  if (cxMin === cxMax && czMin === czMax) {
    const diag = cxMin + czMin + 1;
    const d0 = u0 + v0;
    const d1 = u1 + v1;
    const d2 = u2 + v2;
    const dMin = Math.min(d0, d1, d2);
    const dMax = Math.max(d0, d1, d2);
    if (dMax <= diag + 1e-6 || dMin >= diag - 1e-6) {
      emitConformedSingleTri(acc, x0, z0, x1, z1, x2, z2, yOff, terrain);
      return;
    }
  }

  const baseTri = [x0, z0, x1, z1, x2, z2];
  for (let cx = cxMin; cx <= cxMax; cx++) {
    const gx0 = cx === 0 ? -Infinity : g.minX + cx * sx;
    const gx1 = cx === g.cols - 2 ? Infinity : g.minX + (cx + 1) * sx;

    let strip = baseTri;
    if (Number.isFinite(gx0)) strip = clipPolygon2D(strip, (x) => gx0 - x);
    if (strip.length < 6) continue;
    if (Number.isFinite(gx1)) strip = clipPolygon2D(strip, (x) => x - gx1);
    if (strip.length < 6) continue;

    for (let cz = czMin; cz <= czMax; cz++) {
      const gz0 = cz === 0 ? -Infinity : g.minZ + cz * sz;
      const gz1 = cz === g.rows - 2 ? Infinity : g.minZ + (cz + 1) * sz;

      let cellPoly = strip;
      if (Number.isFinite(gz0)) cellPoly = clipPolygon2D(cellPoly, (_x, z) => gz0 - z);
      if (cellPoly.length < 6) continue;
      if (Number.isFinite(gz1)) cellPoly = clipPolygon2D(cellPoly, (_x, z) => z - gz1);
      if (cellPoly.length < 6) continue;

      const diag = cx + cz + 1;
      const diagEval = (x: number, z: number) => (x - g.minX) / sx + (z - g.minZ) / sz - diag;

      const lowerHalf = clipPolygon2D(cellPoly, diagEval);
      if (lowerHalf.length >= 6) {
        emitConformedConvexPoly(acc, lowerHalf, yOff, terrain);
      }
      const upperHalf = clipPolygon2D(cellPoly, (x, z) => -diagEval(x, z));
      if (upperHalf.length >= 6) {
        emitConformedConvexPoly(acc, upperHalf, yOff, terrain);
      }
    }
  }
}

/**
 * Compute squared distance from point (px, pz) to segment (x1, z1)-(x2, z2),
 * plus unit direction vector of the segment.
 */
function distSqPointToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { distSq: number; closestX: number; closestZ: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { distSq: (px - x1) * (px - x1) + (pz - z1) * (pz - z1), closestX: x1, closestZ: z1 };
  }
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  return { distSq: (px - cx) * (px - cx) + (pz - cz) * (pz - cz), closestX: cx, closestZ: cz };
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

/**
 * Exact minimum Euclidean distance in XZ from road segment (x0,z0)-(x1,z1) to a closed polygon.
 * Returns 0 whenever the road centerline enters or crosses the building footprint.
 */
function segmentDistToPolygonXZ(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  flat: number[],
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): number {
  const n = flat.length / 2;
  if (
    Math.max(x0, x1) >= minX &&
    Math.min(x0, x1) <= maxX &&
    Math.max(z0, z1) >= minZ &&
    Math.min(z0, z1) <= maxZ
  ) {
    if (
      pointInPolygonXZ(x0, z0, flat) ||
      pointInPolygonXZ(x1, z1, flat) ||
      pointInPolygonXZ((x0 + x1) * 0.5, (z0 + z1) * 0.5, flat)
    ) {
      return 0;
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (
        segmentsIntersect2D(
          x0,
          z0,
          x1,
          z1,
          flat[i * 2],
          flat[i * 2 + 1],
          flat[j * 2],
          flat[j * 2 + 1],
        )
      ) {
        return 0;
      }
    }
  }

  let bestSq = Infinity;
  for (let i = 0; i < n; i++) {
    const vx = flat[i * 2];
    const vz = flat[i * 2 + 1];
    const j = (i + 1) % n;
    const wx = flat[j * 2];
    const wz = flat[j * 2 + 1];

    const dV = distSqPointToSegment(vx, vz, x0, z0, x1, z1).distSq;
    if (dV < bestSq) bestSq = dV;
    const d0 = distSqPointToSegment(x0, z0, vx, vz, wx, wz).distSq;
    if (d0 < bestSq) bestSq = d0;
    const d1 = distSqPointToSegment(x1, z1, vx, vz, wx, wz).distSq;
    if (d1 < bestSq) bestSq = d1;
  }
  return Math.sqrt(bestSq);
}

/** Clean consecutive duplicate vertices after polygon clipping and enforce CW (negative area) winding. */
function cleanClippedBuildingRing(poly: number[]): number[] | null {
  const rawN = Math.floor(poly.length / 2);
  if (rawN < 3) return null;
  const out: number[] = [];
  for (let i = 0; i < rawN; i++) {
    const x = poly[i * 2];
    const z = poly[i * 2 + 1];
    if (out.length >= 2) {
      const dx = x - out[out.length - 2];
      const dz = z - out[out.length - 1];
      if (dx * dx + dz * dz < 0.0064) continue;
    }
    out.push(x, z);
  }
  while (out.length >= 6) {
    const dx = out[0] - out[out.length - 2];
    const dz = out[1] - out[out.length - 1];
    if (dx * dx + dz * dz < 0.0064) {
      out.pop();
      out.pop();
    } else {
      break;
    }
  }
  if (out.length < 6) return null;
  const area = signedAreaXZ(out);
  if (Math.abs(area) < 4) return null;
  if (area > 0) {
    const n = out.length / 2;
    const rev: number[] = new Array(out.length);
    for (let i = 0; i < n; i++) {
      rev[i * 2] = out[(n - 1 - i) * 2];
      rev[i * 2 + 1] = out[(n - 1 - i) * 2 + 1];
    }
    return rev;
  }
  return out;
}

interface OrientedSeg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  ux: number;
  uz: number;
  len: number;
  halfW: number;
  kind: number;
  polyId: number;
}

/**
 * Deterministic global street/bikeway orientation vector whose sign boundary sits away from
 * pure N/S, E/W, and Montreal's ~33° / ~123° urban grid axes so single-side REV selection stays
 * 100% continuous across chunk boundaries.
 */
function canonicalUrbanDir(ux: number, uz: number): [number, number] {
  return ux - uz * 0.4 < 0 ? [-ux, -uz] : [ux, uz];
}

/**
 * Measure genuine side-by-side longitudinal overlap between two parallel segments `a` and `b`
 * (strictly rejecting end-to-end collinear continuations!).
 */
function parallelSegOverlapInfo(
  a: { x0: number; z0: number; x1: number; z1: number; ux: number; uz: number; len: number },
  b: { x0: number; z0: number; x1: number; z1: number; ux: number; uz: number; len: number },
  maxPerpDist: number,
  minAbsDot: number,
): { perpDist: number; signedLat: number; overlapLen: number; midX: number; midZ: number } | null {
  if (Math.abs(a.ux * b.ux + a.uz * b.uz) < minAbsDot) return null;
  const p0 = (a.x0 - b.x0) * b.ux + (a.z0 - b.z0) * b.uz;
  const p1 = (a.x1 - b.x0) * b.ux + (a.z1 - b.z0) * b.uz;
  const loA = Math.min(p0, p1);
  const hiA = Math.max(p0, p1);
  const ovStart = Math.max(0, loA);
  const ovEnd = Math.min(b.len, hiA);
  const overlapLen = ovEnd - ovStart;
  if (overlapLen < Math.min(2.0, Math.min(a.len, b.len) * 0.45)) return null;

  const midS = (ovStart + ovEnd) * 0.5;
  const bx = b.x0 + b.ux * midS;
  const bz = b.z0 + b.uz * midS;
  const res = distSqPointToSegment(bx, bz, a.x0, a.z0, a.x1, a.z1);
  if (res.distSq > maxPerpDist * maxPerpDist) return null;

  const [cux, cuz] = canonicalUrbanDir(b.ux, b.uz);
  const crx = -cuz;
  const crz = cux;
  const signedLat = (res.closestX - bx) * crx + (res.closestZ - bz) * crz;
  return {
    perpDist: Math.sqrt(res.distSq),
    signedLat,
    overlapLen,
    midX: (res.closestX + bx) * 0.5,
    midZ: (res.closestZ + bz) * 0.5,
  };
}

/**
 * Two-stage building road-corridor clearance filter:
 * 1) Excludes any ground-level building whose footprint intersects a road centerline (`d === 0`),
 *    whose centroid sits inside asphalt (`centD < halfW + 0.15`), or that deeply blocks a
 *    vehicular lane (`d < halfW * 0.55`).
 * 2) Cleanly half-plane clips curb-grazing facades back `0.15 m` behind the road edge so valid
 *    downtown towers and historic blocks remain intact with ZERO asphalt overlap.
 */
function resolveBuildingAgainstRoads(
  origFlat: number[],
  origMinX: number,
  origMaxX: number,
  origMinZ: number,
  origMaxZ: number,
  origCx: number,
  origCz: number,
  roadGrid: Map<string, CorridorSeg[]>,
  activeBikeSegs: readonly OrientedSeg[],
): number[] | null {
  const pad = 6.5;
  const cx0 = Math.floor((origMinX - pad) / CORRIDOR_GRID_CELL_M);
  const cx1 = Math.floor((origMaxX + pad) / CORRIDOR_GRID_CELL_M);
  const cz0 = Math.floor((origMinZ - pad) / CORRIDOR_GRID_CELL_M);
  const cz1 = Math.floor((origMaxZ + pad) / CORRIDOR_GRID_CELL_M);

  const nearby: CorridorSeg[] = [];
  const seen = new Set<CorridorSeg>();
  for (let gx = cx0; gx <= cx1; gx++) {
    for (let gz = cz0; gz <= cz1; gz++) {
      const list = roadGrid.get(`${gx},${gz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (s.kind > 2 || seen.has(s)) continue;
        seen.add(s);
        const sPad = s.halfW + 0.5;
        if (
          Math.max(s.x0, s.x1) + sPad < origMinX ||
          Math.min(s.x0, s.x1) - sPad > origMaxX ||
          Math.max(s.z0, s.z1) + sPad < origMinZ ||
          Math.min(s.z0, s.z1) - sPad > origMaxZ
        ) {
          continue;
        }
        nearby.push(s);
      }
    }
  }
  for (let i = 0; i < activeBikeSegs.length; i++) {
    const s = activeBikeSegs[i];
    const sPad = s.halfW + 0.5;
    if (
      Math.max(s.x0, s.x1) + sPad < origMinX ||
      Math.min(s.x0, s.x1) - sPad > origMaxX ||
      Math.max(s.z0, s.z1) + sPad < origMinZ ||
      Math.min(s.z0, s.z1) - sPad > origMaxZ
    ) {
      continue;
    }
    nearby.push(s);
  }

  if (nearby.length === 0) return origFlat;

  let flat = origFlat;
  let minX = origMinX;
  let maxX = origMaxX;
  let minZ = origMinZ;
  let maxZ = origMaxZ;
  let cx = origCx;
  let cz = origCz;

  const refreshBounds = (f: number[]) => {
    const n = f.length / 2;
    minX = Infinity;
    maxX = -Infinity;
    minZ = Infinity;
    maxZ = -Infinity;
    cx = 0;
    cz = 0;
    for (let i = 0; i < n; i++) {
      const x = f[i * 2];
      const z = f[i * 2 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      cx += x;
      cz += z;
    }
    cx /= n;
    cz /= n;
  };

  for (let i = 0; i < nearby.length; i++) {
    const s = nearby[i];
    const d = segmentDistToPolygonXZ(s.x0, s.z0, s.x1, s.z1, flat, minX, maxX, minZ, maxZ);
    if (d >= s.halfW + 0.05) continue;

    const centD = Math.sqrt(distSqPointToSegment(cx, cz, s.x0, s.z0, s.x1, s.z1).distSq);
    if (d === 0 || centD < s.halfW + 0.15 || (s.kind <= 2 && d < s.halfW * 0.55)) {
      return null;
    }

    // Curb-edge graze: clip building facade back 0.15m outside the road edge on centroid's side
    const rx = -s.uz;
    const rz = s.ux;
    const latC = (cx - s.x0) * rx + (cz - s.z0) * rz;
    const side = latC >= 0 ? 1 : -1;
    const targetLat = s.halfW + 0.15;
    const clipped = clipPolygon2D(
      flat,
      (x, z) => targetLat - side * ((x - s.x0) * rx + (z - s.z0) * rz),
    );
    const cleaned = cleanClippedBuildingRing(clipped);
    if (!cleaned) return null;
    flat = cleaned;
    refreshBounds(flat);
  }

  // Final strict verification: guarantee zero residual asphalt/bikeway overlap
  for (let i = 0; i < nearby.length; i++) {
    const s = nearby[i];
    if (segmentDistToPolygonXZ(s.x0, s.z0, s.x1, s.z1, flat, minX, maxX, minZ, maxZ) < s.halfW) {
      return null;
    }
  }

  return flat;
}

/**
 * Pure worker-safe chunk geometry builder.
 * Produces exact-length transferable typed arrays for walls, merged vertex-colored roofs
 * (with parapets & penthouses), storefronts, roads, raised sidewalks with curbs, zebra crosswalks,
 * REV bike tracks, parks/forests/water, Avenue Maples vs Mount Royal Conifers, streetlamps,
 * Plateau wrought-iron exterior stairs, café pavilions (up to 48), roads index (with widthM),
 * building colliders, and mural wall candidates.
 */
export function buildChunkBuffers(
  data: ChunkData,
  terrain: TerrainHeightSampler,
  options?: ChunkBuildOptions,
): ChunkBuildPayload {
  const key = `${data.gx}_${data.gz}`;
  const clipToChunkOwnership = options?.clipToChunkOwnership ?? true;
  const chunkSizeM = options?.chunkSizeM ?? CHUNK_SIZE_M;
  const lod2Footprints = options?.lod2Footprints;
  const ownsPoint = clipToChunkOwnership
    ? (x: number, z: number) => ownsPointInChunk(x, z, data.gx, data.gz, chunkSizeM)
    : undefined;

  const wallAccs = Array.from({ length: 6 }, () => makeAcc(true));
  const roofAcc = makeAcc(true);
  const storefrontAcc = makeAcc(false);

  const muralWalls: MuralWallCandidate[] = [];
  const colliderBounds = new FloatBuffer(256);
  const colliderVerts = new FloatBuffer(1024);
  const colliderOffsets = new Uint32Buffer(256);
  colliderOffsets.push(0);
  const buildingGrid = new Map<string, BuildingCollider[]>();

  // Pre-collect road segments for RoadSegmentIndex, corridor clearance, and intersection graphs
  const roadsCoords = new FloatBuffer(512);
  const roadsWidth = new FloatBuffer(128);
  const roadsMeta = new Int32Buffer(256);
  const roadCorridorGrid = new Map<string, CorridorSeg[]>();

  const roadAcc = makeAcc(false);
  const parkPathAcc = makeAcc(false);
  const revAcc = makeAcc(false);
  const canalPathAcc = makeAcc(false);
  const sidewalkAcc = makeAcc(true);
  const crosswalkAcc = makeAcc(false);

  const manholeMatrices = new FloatBuffer(16 * 32);
  const stormGrateMatrices = new FloatBuffer(16 * 48);
  const treeGrateMatrices = new FloatBuffer(16 * 48);
  const revFlexPostMatrices = new FloatBuffer(16 * 48);

  interface PolyRecord {
    polyId: number;
    kind: number;
    widthM: number;
    halfW: number;
    nameIdx: number;
    flat: number[];
    singleChunk: boolean;
  }

  const highwayPolys: PolyRecord[] = [];
  const parkPathPolys: PolyRecord[] = [];
  const bikePolys: PolyRecord[] = [];
  const rawStreetSegs: RoadSubSeg[] = [];

  // Habitat 67 waterfront seawall footprint (no roads or café pavilions inside!)
  const HAB67_MIN_X = 1840;
  const HAB67_MAX_X = 1985;
  const HAB67_MIN_Z = 460;
  const HAB67_MAX_Z = 660;
  const pointInHabitat67 = (px: number, pz: number): boolean =>
    px >= HAB67_MIN_X && px <= HAB67_MAX_X && pz >= HAB67_MIN_Z && pz <= HAB67_MAX_Z;
  const segmentEntersHabitat67 = (x0: number, z0: number, x1: number, z1: number): boolean => {
    if (pointInHabitat67(x0, z0) || pointInHabitat67(x1, z1)) return true;
    if (pointInHabitat67((x0 + x1) * 0.5, (z0 + z1) * 0.5)) return true;
    // Exact Liang-Barsky segment-vs-AABB test so long segments cannot slice through Habitat 67
    const dx = x1 - x0;
    const dz = z1 - z0;
    let t0 = 0;
    let t1 = 1;
    const checks: ReadonlyArray<[number, number]> = [
      [-dx, x0 - HAB67_MIN_X],
      [dx, HAB67_MAX_X - x0],
      [-dz, z0 - HAB67_MIN_Z],
      [dz, HAB67_MAX_Z - z0],
    ];
    for (let k = 0; k < 4; k++) {
      const [p, q] = checks[k];
      if (Math.abs(p) < 1e-8) {
        if (q < 0) return false;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
    }
    return t0 <= t1;
  };

  for (let polyId = 0; polyId < data.r.length; polyId++) {
    const [kind, widthM, nameIdx, rawFlat] = data.r[polyId];
    const roadName = nameIdx >= 0 && nameIdx < data.n.length ? (data.n[nameIdx] ?? '') : '';
    const halfW = widthM * 0.5;
    const rawN = Math.floor(rawFlat.length / 2);

    // Preserve exact RoadSegmentIndex records from source data.r and seed raw corridor clearance
    // (skipping any segment that enters Habitat 67's seawall footprint, over-water ^Pont bridges,
    // or underground Autoroute Ville-Marie tunnel segments)
    for (let i = 0; i < rawN - 1; i++) {
      const x0 = rawFlat[i * 2];
      const z0 = rawFlat[i * 2 + 1];
      const x1 = rawFlat[(i + 1) * 2];
      const z1 = rawFlat[(i + 1) * 2 + 1];
      if (segmentEntersHabitat67(x0, z0, x1, z1)) continue;
      if (shouldSkipRoadSegment(roadName, kind, x0, z0, x1, z1, terrain)) continue;
      roadsCoords.push4(x0, z0, x1, z1);
      roadsWidth.push1(widthM);
      roadsMeta.push2(kind, nameIdx);

      const rdx = x1 - x0;
      const rdz = z1 - z0;
      const rLen = Math.hypot(rdx, rdz);
      if (rLen >= 0.1) {
        insertIntoCorridorGrid(roadCorridorGrid, {
          x0,
          z0,
          x1,
          z1,
          ux: rdx / rLen,
          uz: rdz / rLen,
          len: rLen,
          halfW,
          kind,
          polyId,
        });
      }
    }

    // Clean consecutive duplicate vertices (< 0.25m) for ribbon/intersection geometry
    const cleanFlat: number[] = [];
    for (let i = 0; i < rawN; i++) {
      const x = rawFlat[i * 2];
      const z = rawFlat[i * 2 + 1];
      if (cleanFlat.length >= 2) {
        const dx = x - cleanFlat[cleanFlat.length - 2];
        const dz = z - cleanFlat[cleanFlat.length - 1];
        if (dx * dx + dz * dz < 0.0625) continue;
      }
      cleanFlat.push(x, z);
    }
    const cn = cleanFlat.length / 2;
    if (cn < 2) continue;

    if (kind === 1 || kind === 2) {
      const segCount = cn - 1;
      for (let i = 0; i < segCount; i++) {
        const x0 = cleanFlat[i * 2];
        const z0 = cleanFlat[i * 2 + 1];
        const x1 = cleanFlat[(i + 1) * 2];
        const z1 = cleanFlat[(i + 1) * 2 + 1];
        if (segmentEntersHabitat67(x0, z0, x1, z1)) continue;
        if (shouldSkipRoadSegment(roadName, kind, x0, z0, x1, z1, terrain)) continue;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.25) continue;
        rawStreetSegs.push({
          x0,
          z0,
          x1,
          z1,
          ux: dx / len,
          uz: dz / len,
          len,
          halfW,
          widthM,
          kind,
          nameIdx,
          polyId,
          isPolyStart: i === 0,
          isPolyEnd: i === segCount - 1,
          startSetbackL: 0,
          startSetbackR: 0,
          endSetbackL: 0,
          endSetbackR: 0,
          startNodeId: -1,
          endNodeId: -1,
          startIsJunction: false,
          endIsJunction: false,
        });
      }
    } else {
      // Split non-street polylines around any segment entering Habitat 67, over-water bridges, or Ville-Marie tunnel
      const target =
        kind === 0 ? highwayPolys : kind === 3 ? parkPathPolys : bikePolys;
      const singleChunk = isSingleChunkBikeway(kind, widthM, nameIdx);
      let run: number[] = [];
      for (let i = 0; i < cn - 1; i++) {
        const x0 = cleanFlat[i * 2];
        const z0 = cleanFlat[i * 2 + 1];
        const x1 = cleanFlat[(i + 1) * 2];
        const z1 = cleanFlat[(i + 1) * 2 + 1];
        if (
          segmentEntersHabitat67(x0, z0, x1, z1) ||
          shouldSkipRoadSegment(roadName, kind, x0, z0, x1, z1, terrain)
        ) {
          if (run.length >= 4) {
            target.push({ polyId, kind, widthM, halfW, nameIdx, flat: run, singleChunk });
          }
          run = [];
          continue;
        }
        if (run.length === 0) run.push(x0, z0);
        run.push(x1, z1);
      }
      if (run.length >= 4) {
        target.push({ polyId, kind, widthM, halfW, nameIdx, flat: run, singleChunk });
      }
    }
  }

  // Stage 1: Split urban street segments (kind 1/2) at interior X-crossings & T-junctions
  const streetSubSegs = splitStreetIntersections(rawStreetSegs);

  // Index any T-junction extended stem endpoints into the corridor clearance grid
  for (let i = 0; i < streetSubSegs.length; i++) {
    const seg = streetSubSegs[i];
    if (!seg.isPolyStart && !seg.isPolyEnd) continue;
    insertIntoCorridorGrid(roadCorridorGrid, {
      x0: seg.x0,
      z0: seg.z0,
      x1: seg.x1,
      z1: seg.z1,
      ux: seg.ux,
      uz: seg.uz,
      len: seg.len,
      halfW: seg.halfW,
      kind: seg.kind,
      polyId: seg.polyId,
    });
  }

  // Helper to cluster endpoints of non-street polylines (highways, park trails, REV bikeways)
  const emitNonStreetGroup = (
    polys: PolyRecord[],
    targetAcc: GeomAcc,
    yOffset: number,
    uMin: number,
    uMax: number,
    uCapMin: number,
    uCapMax: number,
    vRepeatM: number,
    capPadM: number,
    capSegs: number,
  ) => {
    if (polys.length === 0) return;

    interface SimpleNode {
      jx: number;
      jz: number;
      armCount: number;
      maxHalfW: number;
      polyIds: Set<number>;
      anySingleChunk: boolean;
    }

    const sNodes: SimpleNode[] = [];
    const sGrid = new Map<string, number[]>();
    const snapR2 = 2.0 * 2.0;

    const attachEnd = (
      x: number,
      z: number,
      polyId: number,
      halfW: number,
      singleChunk: boolean,
    ): number => {
      const gx = Math.floor(x / 3);
      const gz = Math.floor(z / 3);
      let bestId = -1;
      let bestD2 = snapR2;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = sGrid.get(`${gx + ox},${gz + oz}`);
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const nid = list[k];
            const nd = sNodes[nid];
            const d2 = (nd.jx - x) * (nd.jx - x) + (nd.jz - z) * (nd.jz - z);
            if (d2 <= bestD2) {
              bestD2 = d2;
              bestId = nid;
            }
          }
        }
      }

      if (bestId >= 0) {
        const nd = sNodes[bestId];
        nd.jx = (nd.jx * nd.armCount + x) / (nd.armCount + 1);
        nd.jz = (nd.jz * nd.armCount + z) / (nd.armCount + 1);
        nd.armCount++;
        if (halfW > nd.maxHalfW) nd.maxHalfW = halfW;
        nd.polyIds.add(polyId);
        if (singleChunk) nd.anySingleChunk = true;
        return bestId;
      }

      const nid = sNodes.length;
      sNodes.push({
        jx: x,
        jz: z,
        armCount: 1,
        maxHalfW: halfW,
        polyIds: new Set([polyId]),
        anySingleChunk: singleChunk,
      });
      const ck = `${gx},${gz}`;
      let list = sGrid.get(ck);
      if (!list) {
        list = [];
        sGrid.set(ck, list);
      }
      list.push(nid);
      return nid;
    };

    const startNodeIds = new Int32Array(polys.length);
    const endNodeIds = new Int32Array(polys.length);
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      const f = p.flat;
      startNodeIds[i] = attachEnd(f[0], f[1], p.polyId, p.halfW, p.singleChunk);
      endNodeIds[i] = attachEnd(f[f.length - 2], f[f.length - 1], p.polyId, p.halfW, p.singleChunk);
    }

    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      const sNode = sNodes[startNodeIds[i]];
      const eNode = sNodes[endNodeIds[i]];
      const polyOwns = p.singleChunk ? undefined : ownsPoint;
      addRoadRibbon(targetAcc, p.flat, p.halfW, yOffset, terrain, {
        uMin,
        uMax,
        uCapMin,
        uCapMax,
        vRepeatM,
        emitStartCap: sNode.armCount === 1,
        emitEndCap: eNode.armCount === 1,
        ownsPoint: polyOwns,
      });
    }

    for (let i = 0; i < sNodes.length; i++) {
      const nd = sNodes[i];
      if (nd.polyIds.size >= 2 || nd.armCount >= 3) {
        emitTerrainDiscCap(
          targetAcc,
          nd.jx,
          nd.jz,
          nd.maxHalfW + capPadM,
          yOffset + JUNCTION_CAP_Y_BIAS,
          uCapMin,
          uCapMax,
          capSegs,
          terrain,
          nd.anySingleChunk ? undefined : ownsPoint,
        );
      }
    }
  };

  const CANAL_PATH_NAME_RE = /canal|lachine|multifonctionnelle|atwater|parcs canada|passerelle/i;
  const URBAN_STREET_NAME_RE = /^(Rue |Boulevard |Avenue |Chemin |Place )/i;
  const isLachineCanalBikePoly = (poly: PolyRecord): boolean => {
    const nm = poly.nameIdx >= 0 && poly.nameIdx < data.n.length ? (data.n[poly.nameIdx] ?? '') : '';
    if (nm && CANAL_PATH_NAME_RE.test(nm)) return true;
    if (nm && URBAN_STREET_NAME_RE.test(nm)) return false;
    const f = poly.flat;
    const nPts = f.length >> 1;
    const midIdx = (nPts >> 1) * 2;
    const probes: [number, number][] = [
      [f[0], f[1]],
      [f[midIdx], f[midIdx + 1]],
      [f[f.length - 2], f[f.length - 1]],
    ];
    for (let p = 0; p < probes.length; p++) {
      const [px, pz] = probes[p];
      if (
        px >= LACHINE_CANAL_COLLIDERS_BOUNDS.minX - 60 &&
        px <= LACHINE_CANAL_COLLIDERS_BOUNDS.maxX + 60 &&
        pz >= LACHINE_CANAL_COLLIDERS_BOUNDS.minZ - 60 &&
        pz <= LACHINE_CANAL_COLLIDERS_BOUNDS.maxZ + 60
      ) {
        if (sampleLachineCanalNearest(px, pz).edgeDist < 62) return true;
        // Peel Basin perimeter bike paths
        if (px >= 900 && px <= 1295 && pz >= 980 && pz <= 1620) return true;
      }
    }
    return false;
  };

  const revPolys: PolyRecord[] = [];
  const canalPathPolys: PolyRecord[] = [];

  // Index primary (non-singleChunk) urban & canal bike segments + urban vehicular street segments
  // so we eliminate BOTH:
  //   1) Ville de Montréal `reseau_cyclable` centerline overlays duplicating side-separated OSM tracks
  //      (e.g. Boulevard De Maisonneuve at Concordia, Rue Saint-Denis) or running on top of car lanes;
  //   2) Opposite-side duplicate primary `rev` ribbons flanking the same street, keeping ONE clean
  //      dedicated-side protected green bike track deterministically continuous across chunk borders.
  const primaryUrbanBikeSegs: OrientedSeg[] = [];
  const primaryCanalBikeSegs: OrientedSeg[] = [];
  const urbanVehicularSegs: OrientedSeg[] = [];

  for (let i = 0; i < rawStreetSegs.length; i++) {
    const s = rawStreetSegs[i];
    urbanVehicularSegs.push({
      x0: s.x0,
      z0: s.z0,
      x1: s.x1,
      z1: s.z1,
      ux: s.ux,
      uz: s.uz,
      len: s.len,
      halfW: s.halfW,
      kind: s.kind,
      polyId: s.polyId,
    });
  }

  const bikeIsCanal = new Uint8Array(bikePolys.length);
  for (let i = 0; i < bikePolys.length; i++) {
    const bp = bikePolys[i];
    const isCanal = isLachineCanalBikePoly(bp);
    bikeIsCanal[i] = isCanal ? 1 : 0;
    if (bp.singleChunk) continue;
    const f = bp.flat;
    const targetSegs = isCanal ? primaryCanalBikeSegs : primaryUrbanBikeSegs;
    for (let k = 0; k < f.length - 2; k += 2) {
      const x0 = f[k];
      const z0 = f[k + 1];
      const x1 = f[k + 2];
      const z1 = f[k + 3];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      targetSegs.push({
        x0,
        z0,
        x1,
        z1,
        ux: dx / len,
        uz: dz / len,
        len,
        halfW: bp.halfW,
        kind: bp.kind,
        polyId: bp.polyId,
      });
    }
  }

  const nearestParallelVehicularDist = (
    mx: number,
    mz: number,
    ux: number,
    uz: number,
    maxDist: number,
  ): { dist: number; halfW: number } | null => {
    let bestDistSq = maxDist * maxDist;
    let bestHalfW = 0;
    let found = false;
    for (let i = 0; i < urbanVehicularSegs.length; i++) {
      const ss = urbanVehicularSegs[i];
      if (Math.abs(ux * ss.ux + uz * ss.uz) < 0.78) continue;
      const res = distSqPointToSegment(mx, mz, ss.x0, ss.z0, ss.x1, ss.z1);
      if (res.distSq < bestDistSq) {
        bestDistSq = res.distSq;
        bestHalfW = ss.halfW;
        found = true;
      }
    }
    return found ? { dist: Math.sqrt(bestDistSq), halfW: bestHalfW } : null;
  };

  for (let i = 0; i < bikePolys.length; i++) {
    const bp = bikePolys[i];
    const isCanal = bikeIsCanal[i] === 1;
    const f = bp.flat;

    if (isCanal) {
      if (!bp.singleChunk) {
        canalPathPolys.push(bp);
        continue;
      }
      // Suppress co-located singleChunk canal overlays (<= 6 m) while keeping opposite-bank trails
      let run: number[] = [];
      for (let k = 0; k < f.length - 2; k += 2) {
        const x0 = f[k];
        const z0 = f[k + 1];
        const x1 = f[k + 2];
        const z1 = f[k + 3];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.25) continue;
        const seg = { x0, z0, x1, z1, ux: dx / len, uz: dz / len, len };
        let dupLen = 0;
        for (let s = 0; s < primaryCanalBikeSegs.length; s++) {
          const info = parallelSegOverlapInfo(seg, primaryCanalBikeSegs[s], 6.0, 0.75);
          if (info) dupLen += info.overlapLen;
        }
        if (dupLen >= Math.min(2.0, len * 0.35)) {
          if (run.length >= 4) canalPathPolys.push({ ...bp, flat: run });
          run = [];
          continue;
        }
        if (run.length === 0) run.push(x0, z0);
        run.push(x1, z1);
      }
      if (run.length >= 4) canalPathPolys.push({ ...bp, flat: run });
      continue;
    }

    // Urban REV protected bikeways: split into clean kept single-side runs
    let run: number[] = [];
    for (let k = 0; k < f.length - 2; k += 2) {
      const x0 = f[k];
      const z0 = f[k + 1];
      const x1 = f[k + 2];
      const z1 = f[k + 3];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      const seg = { x0, z0, x1, z1, ux: dx / len, uz: dz / len, len };
      let skipSeg = false;

      if (bp.singleChunk) {
        // Layer 1a: suppress centerline `reseau_cyclable` overlays when a side-separated OSM track exists (<= 24 m)
        let dupPrimLen = 0;
        for (let s = 0; s < primaryUrbanBikeSegs.length; s++) {
          const info = parallelSegOverlapInfo(seg, primaryUrbanBikeSegs[s], 24.0, 0.75);
          if (info) dupPrimLen += info.overlapLen;
        }
        if (dupPrimLen >= Math.min(2.0, len * 0.35)) {
          skipSeg = true;
        } else {
          // Layer 1b: suppress centerline `reseau_cyclable` ribbons painted directly on top of car lanes
          let onRoadLen = 0;
          for (let s = 0; s < urbanVehicularSegs.length; s++) {
            const ss = urbanVehicularSegs[s];
            const info = parallelSegOverlapInfo(seg, ss, ss.halfW + 0.5, 0.78);
            if (info) onRoadLen += info.overlapLen;
          }
          if (onRoadLen >= Math.min(2.0, len * 0.35)) {
            skipSeg = true;
          }
        }
      } else {
        // Layer 2: suppress opposite-side parallel primary ribbon so urban streets render ONE single dedicated side
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        const selfRoad = nearestParallelVehicularDist(mx, mz, seg.ux, seg.uz, 12.0);
        const selfInRoad = selfRoad !== null && selfRoad.dist < selfRoad.halfW - 0.5;
        let dropTwinLen = 0;

        for (let s = 0; s < primaryUrbanBikeSegs.length; s++) {
          const ps = primaryUrbanBikeSegs[s];
          if (ps.polyId === bp.polyId) continue;
          const info = parallelSegOverlapInfo(seg, ps, 28.0, 0.80);
          if (!info) continue;
          const isCloseDup = info.perpDist < 5.5;
          const isStreetPair =
            isCloseDup ||
            nearestParallelVehicularDist(info.midX, info.midZ, seg.ux, seg.uz, 12.0) !== null;
          if (!isStreetPair) continue;

          // If one twin sits inside a car lane and the other is cleanly separate, always keep the separate one
          const psMx = (ps.x0 + ps.x1) * 0.5;
          const psMz = (ps.z0 + ps.z1) * 0.5;
          const twinRoad = nearestParallelVehicularDist(psMx, psMz, ps.ux, ps.uz, 12.0);
          const twinInRoad = twinRoad !== null && twinRoad.dist < twinRoad.halfW - 0.5;

          const shouldDropSelf =
            (selfInRoad && !twinInRoad) ||
            (!twinInRoad &&
              !selfInRoad &&
              (info.signedLat < -0.5 ||
                (Math.abs(info.signedLat) <= 0.5 && bp.polyId > ps.polyId))) ||
            (selfInRoad &&
              twinInRoad &&
              (info.signedLat < -0.5 ||
                (Math.abs(info.signedLat) <= 0.5 && bp.polyId > ps.polyId)));
          if (shouldDropSelf) {
            dropTwinLen += info.overlapLen;
          }
        }

        if (dropTwinLen >= Math.min(2.0, len * 0.35)) {
          skipSeg = true;
        }
      }

      if (skipSeg) {
        if (run.length >= 4) revPolys.push({ ...bp, flat: run });
        run = [];
        continue;
      }
      if (run.length === 0) run.push(x0, z0);
      run.push(x1, z1);
    }
    if (run.length >= 4) revPolys.push({ ...bp, flat: run });
  }

  // Collect final active rendered bikeway segments for building road-corridor clearance checks
  const activeBikeCorridorSegs: OrientedSeg[] = [];
  for (const list of [revPolys, canalPathPolys]) {
    for (let i = 0; i < list.length; i++) {
      const bp = list[i];
      const f = bp.flat;
      for (let k = 0; k < f.length - 2; k += 2) {
        const x0 = f[k];
        const z0 = f[k + 1];
        const x1 = f[k + 2];
        const z1 = f[k + 3];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.25) continue;
        activeBikeCorridorSegs.push({
          x0,
          z0,
          x1,
          z1,
          ux: dx / len,
          uz: dz / len,
          len,
          halfW: bp.halfW,
          kind: bp.kind,
          polyId: bp.polyId,
        });
      }
    }
  }

  // Emit kind=0 highways (+6mm above regular streets to avoid co-planar z-fighting where they cross),
  // kind=3 crushed-limestone park trails, urban REV bikeways, and Lachine Canal dark-asphalt paths
  emitNonStreetGroup(
    highwayPolys,
    roadAcc,
    Y_OFF_HIGHWAY,
    ROAD_RIBBON_UMIN,
    ROAD_RIBBON_UMAX,
    ROAD_CAP_UMIN,
    ROAD_CAP_UMAX,
    18.0,
    0.15,
    12,
  );
  emitNonStreetGroup(
    parkPathPolys,
    parkPathAcc,
    Y_OFF_PARK_PATH,
    0.0,
    1.0,
    0.0,
    1.0,
    10.0,
    0.10,
    12,
  );
  emitNonStreetGroup(
    revPolys,
    revAcc,
    Y_OFF_REV,
    ROAD_RIBBON_UMIN,
    ROAD_RIBBON_UMAX,
    ROAD_CAP_UMIN,
    ROAD_CAP_UMAX,
    18.0,
    0.15,
    12,
  );
  emitNonStreetGroup(
    canalPathPolys,
    canalPathAcc,
    Y_OFF_REV,
    ROAD_RIBBON_UMIN,
    ROAD_RIBBON_UMAX,
    ROAD_CAP_UMIN,
    ROAD_CAP_UMAX,
    18.0,
    0.15,
    12,
  );

  // Emit subtle Montréal REV flexible bollard delineators strictly along the road-facing buffer edge
  // of primary urban REV bikeways (clear of intersections, crossings & duplicate spacing).
  const MAX_FLEX_POSTS_PER_CHUNK = 140;
  const placedFlexPosts: [number, number][] = [];
  let flexPostCount = 0;
  for (let pi = 0; pi < revPolys.length && flexPostCount < MAX_FLEX_POSTS_PER_CHUNK; pi++) {
    const poly = revPolys[pi];
    if (poly.singleChunk) continue;
    const f = poly.flat;
    const nPts = f.length >> 1;
    if (nPts < 2) continue;
    const polyOwns = ownsPoint;
    let totalLen = 0;
    for (let k = 0; k < nPts - 1; k++) {
      totalLen += Math.hypot(f[(k + 1) * 2] - f[k * 2], f[(k + 1) * 2 + 1] - f[k * 2 + 1]);
    }
    if (totalLen < 16.0) continue;

    // Helper: find signed lateral side (+1 right, -1 left, 0 none) toward the nearest parallel kind 1/2 road
    const findRoadFacingSide = (mx: number, mz: number, ux: number, uz: number): -1 | 0 | 1 => {
      const rx = -uz;
      const rz = ux;
      const cgx = Math.floor(mx / CORRIDOR_GRID_CELL_M);
      const cgz = Math.floor(mz / CORRIDOR_GRID_CELL_M);
      let bestDistSq = 14.0 * 14.0;
      let bestLat = 0;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const clist = roadCorridorGrid.get(`${cgx + ox},${cgz + oz}`);
          if (!clist) continue;
          for (let ci = 0; ci < clist.length; ci++) {
            const cseg = clist[ci];
            if (cseg.kind !== 1 && cseg.kind !== 2) continue;
            if (Math.abs(ux * cseg.ux + uz * cseg.uz) < 0.78) continue;
            const res = distSqPointToSegment(mx, mz, cseg.x0, cseg.z0, cseg.x1, cseg.z1);
            if (res.distSq < bestDistSq) {
              bestDistSq = res.distSq;
              bestLat = (res.closestX - mx) * rx + (res.closestZ - mz) * rz;
            }
          }
        }
      }
      if (Math.abs(bestLat) < 1.2) return 0;
      return bestLat > 0 ? 1 : -1;
    };

    let accum = 0;
    let nextS = 7.0;
    const spacingM = 18.0;
    for (let k = 0; k < nPts - 1 && flexPostCount < MAX_FLEX_POSTS_PER_CHUNK; k++) {
      const x0 = f[k * 2];
      const z0 = f[k * 2 + 1];
      const x1 = f[(k + 1) * 2];
      const z1 = f[(k + 1) * 2 + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segL = Math.hypot(dx, dz);
      if (segL < 0.25) continue;
      const ux = dx / segL;
      const uz = dz / segL;
      const rx = -uz;
      const rz = ux;

      while (nextS <= accum + segL && nextS <= totalLen - 7.0 && flexPostCount < MAX_FLEX_POSTS_PER_CHUNK) {
        const localD = nextS - accum;
        const cx = x0 + ux * localD;
        const cz = z0 + uz * localD;
        nextS += spacingM;

        const sideSign = findRoadFacingSide(cx, cz, ux, uz);
        if (sideSign === 0) continue;
        const latOff = sideSign * Math.max(0.45, poly.halfW - 0.06);
        const px = cx + rx * latOff;
        const pz = cz + rz * latOff;

        if (polyOwns && !polyOwns(px, pz)) continue;
        if (terrain.isWater(px, pz) || isInGrandeRoueWaterMoat(px, pz)) continue;

        let tooClose = false;
        for (let fi = 0; fi < placedFlexPosts.length; fi++) {
          const fdx = placedFlexPosts[fi][0] - px;
          const fdz = placedFlexPosts[fi][1] - pz;
          if (fdx * fdx + fdz * fdz < 11.0 * 11.0) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Skip posts that fall inside an intersecting vehicular street lane
        const cgx = Math.floor(px / CORRIDOR_GRID_CELL_M);
        const cgz = Math.floor(pz / CORRIDOR_GRID_CELL_M);
        let inCrossTraffic = false;
        for (let ox = -1; ox <= 1 && !inCrossTraffic; ox++) {
          for (let oz = -1; oz <= 1 && !inCrossTraffic; oz++) {
            const clist = roadCorridorGrid.get(`${cgx + ox},${cgz + oz}`);
            if (!clist) continue;
            for (let ci = 0; ci < clist.length; ci++) {
              const cseg = clist[ci];
              if (cseg.kind !== 1 && cseg.kind !== 2) continue;
              const align = Math.abs(ux * cseg.ux + uz * cseg.uz);
              if (align > 0.72) continue;
              const res = distSqPointToSegment(px, pz, cseg.x0, cseg.z0, cseg.x1, cseg.z1);
              if (res.distSq < (cseg.halfW + 2.4) * (cseg.halfW + 2.4)) {
                inCrossTraffic = true;
                break;
              }
            }
          }
        }
        if (inCrossTraffic) continue;

        const py = terrain.getHeight(px, pz) + Y_OFF_REV;
        revFlexPostMatrices.pushMatrixTRS(px, py, pz, 0, 1, 1, 1);
        placedFlexPosts.push([px, pz]);
        flexPostCount++;
      }
      accum += segL;
    }
  }

  // Stage 2: Radius-based 3x3 junction clustering (SNAP_RADIUS_M = 2.2m) for urban streets (kind 1/2)
  const junctionNodes: JunctionNode[] = [];
  const nodeGrid = new Map<string, number[]>();
  const snapRadSq = JUNCTION_SNAP_RADIUS_M * JUNCTION_SNAP_RADIUS_M;

  const attachStreetArm = (
    ex: number,
    ez: number,
    arm: JunctionArm,
  ): number => {
    const gx = Math.floor(ex / 3);
    const gz = Math.floor(ez / 3);
    let bestId = -1;
    let bestD2 = snapRadSq;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = nodeGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const nid = list[k];
          const nd = junctionNodes[nid];
          const d2 = (nd.jx - ex) * (nd.jx - ex) + (nd.jz - ez) * (nd.jz - ez);
          if (d2 <= bestD2) {
            bestD2 = d2;
            bestId = nid;
          }
        }
      }
    }

    if (bestId >= 0) {
      const nd = junctionNodes[bestId];
      const count = nd.arms.length;
      nd.jx = (nd.jx * count + ex) / (count + 1);
      nd.jz = (nd.jz * count + ez) / (count + 1);
      nd.arms.push(arm);
      return bestId;
    }

    const nid = junctionNodes.length;
    junctionNodes.push({
      jx: ex,
      jz: ez,
      arms: [arm],
      isTrueJunction: false,
      capRadius: 0,
    });
    const ck = `${gx},${gz}`;
    let list = nodeGrid.get(ck);
    if (!list) {
      list = [];
      nodeGrid.set(ck, list);
    }
    list.push(nid);
    return nid;
  };

  for (let i = 0; i < streetSubSegs.length; i++) {
    const seg = streetSubSegs[i];
    seg.startNodeId = attachStreetArm(seg.x0, seg.z0, {
      segIdx: i,
      isStart: true,
      ux: seg.ux,
      uz: seg.uz,
      phi: Math.atan2(seg.uz, seg.ux),
      halfW: seg.halfW,
      widthM: seg.widthM,
      kind: seg.kind,
      nameIdx: seg.nameIdx,
      polyId: seg.polyId,
      segLen: seg.len,
    });
    seg.endNodeId = attachStreetArm(seg.x1, seg.z1, {
      segIdx: i,
      isStart: false,
      ux: -seg.ux,
      uz: -seg.uz,
      phi: Math.atan2(-seg.uz, -seg.ux),
      halfW: seg.halfW,
      widthM: seg.widthM,
      kind: seg.kind,
      nameIdx: seg.nameIdx,
      polyId: seg.polyId,
      segLen: seg.len,
    });
  }

  // Classify true intersections vs same-street 2-arm curves
  for (let i = 0; i < junctionNodes.length; i++) {
    const nd = junctionNodes[i];
    const arms = nd.arms;
    nd.isTrueJunction =
      arms.length >= 3 ||
      (arms.length === 2 &&
        ((arms[0].nameIdx >= 0 && arms[1].nameIdx >= 0 && arms[0].nameIdx !== arms[1].nameIdx) ||
          arms[0].kind !== arms[1].kind ||
          Math.abs(arms[0].widthM - arms[1].widthM) > 0.4));

    if (nd.isTrueJunction) {
      let maxHalfW = 0;
      for (let a = 0; a < arms.length; a++) {
        if (arms[a].halfW > maxHalfW) maxHalfW = arms[a].halfW;
        const seg = streetSubSegs[arms[a].segIdx];
        if (arms[a].isStart) seg.startIsJunction = true;
        else seg.endIsJunction = true;
      }
      nd.capRadius = Math.max(maxHalfW * 1.18, maxHalfW + 0.75);
    }
  }

  // Re-chain continuous non-junction kind 1/2 sub-segments per polyId and emit road ribbons
  let segCursor = 0;
  while (segCursor < streetSubSegs.length) {
    const chainStart = segCursor;
    let chainEnd = segCursor;
    while (chainEnd + 1 < streetSubSegs.length) {
      const curr = streetSubSegs[chainEnd];
      const next = streetSubSegs[chainEnd + 1];
      if (
        curr.polyId === next.polyId &&
        curr.endNodeId === next.startNodeId &&
        !junctionNodes[curr.endNodeId].isTrueJunction &&
        Math.hypot(curr.x1 - next.x0, curr.z1 - next.z0) < 0.05
      ) {
        chainEnd++;
      } else {
        break;
      }
    }

    const firstSeg = streetSubSegs[chainStart];
    const lastSeg = streetSubSegs[chainEnd];
    const chainFlat: number[] = [firstSeg.x0, firstSeg.z0];
    for (let k = chainStart; k <= chainEnd; k++) {
      chainFlat.push(streetSubSegs[k].x1, streetSubSegs[k].z1);
    }

    const sNode = junctionNodes[firstSeg.startNodeId];
    const eNode = junctionNodes[lastSeg.endNodeId];

    // Trim each arm by its distance from the *cluster node centre* so arms offset up to 2.2m don't leave slivers
    let trimStartM = 0;
    let trimStartCenterM = 0;
    if (sNode.isTrueJunction) {
      const targetStart = Math.max(
        0,
        Math.sqrt(Math.max(0, sNode.capRadius * sNode.capRadius - firstSeg.halfW * firstSeg.halfW)) -
          0.12,
      );
      const projStart =
        (firstSeg.x0 - sNode.jx) * firstSeg.ux + (firstSeg.z0 - sNode.jz) * firstSeg.uz;
      trimStartM = Math.max(0, targetStart - projStart);
      trimStartCenterM = Math.max(0, sNode.capRadius - projStart);
    }

    let trimEndM = 0;
    let trimEndCenterM = 0;
    if (eNode.isTrueJunction) {
      const targetEnd = Math.max(
        0,
        Math.sqrt(Math.max(0, eNode.capRadius * eNode.capRadius - lastSeg.halfW * lastSeg.halfW)) -
          0.12,
      );
      const projEnd =
        (lastSeg.x1 - eNode.jx) * -lastSeg.ux + (lastSeg.z1 - eNode.jz) * -lastSeg.uz;
      trimEndM = Math.max(0, targetEnd - projEnd);
      trimEndCenterM = Math.max(0, eNode.capRadius - projEnd);
    }

    addRoadRibbon(roadAcc, chainFlat, firstSeg.halfW, Y_OFF_ROAD, terrain, {
      uMin: ROAD_RIBBON_UMIN,
      uMax: ROAD_RIBBON_UMAX,
      uCapMin: ROAD_CAP_UMIN,
      uCapMax: ROAD_CAP_UMAX,
      vRepeatM: 18.0,
      trimStartM,
      trimEndM,
      trimStartCenterM,
      trimEndCenterM,
      emitStartCap: !sNode.isTrueJunction && sNode.arms.length === 1,
      emitEndCap: !eNode.isTrueJunction && eNode.arms.length === 1,
      ownsPoint,
    });

    segCursor = chainEnd + 1;
  }

  // Emit circular unmarked asphalt junction caps + Stage 3 per-side angular setbacks & crosswalks
  const placedCrosswalks: [number, number][] = [];

  for (let ni = 0; ni < junctionNodes.length; ni++) {
    const nd = junctionNodes[ni];
    const arms = nd.arms;

    if (!nd.isTrueJunction) {
      // Same-street 2-arm curve: inner sidewalk trim + outer sidewalk bend arc + seam seal if split polyIds
      if (arms.length === 2) {
        const a0 = arms[0];
        const a1 = arms[1];
        const dot = clamp(a0.ux * a1.ux + a0.uz * a1.uz, -1, 1);
        const theta = Math.PI - Math.acos(dot);

        if (a0.polyId !== a1.polyId && dot > -0.985) {
          emitTerrainDiscCap(
            roadAcc,
            nd.jx,
            nd.jz,
            Math.max(a0.halfW, a1.halfW) * 1.02,
            Y_OFF_ROAD + JUNCTION_CAP_Y_BIAS,
            ROAD_CAP_UMIN,
            ROAD_CAP_UMAX,
            12,
            terrain,
            ownsPoint,
          );
        }

        if (theta > 0.12) {
          const cross = a0.ux * a1.uz - a0.uz * a1.ux;
          const maxHalfW = Math.max(a0.halfW, a1.halfW);
          const sInner = Math.min(
            Math.min(a0.segLen, a1.segLen) * 0.45,
            (maxHalfW + SIDEWALK_WIDTH_M) * Math.tan(theta * 0.5),
          );
          const seg0 = streetSubSegs[a0.segIdx];
          const seg1 = streetSubSegs[a1.segIdx];

          if (cross < 0) {
            // Acute interior on a0-LEFT and a1-RIGHT
            if (a0.isStart) seg0.startSetbackL = Math.max(seg0.startSetbackL, sInner);
            else seg0.endSetbackR = Math.max(seg0.endSetbackR, sInner);

            if (a1.isStart) seg1.startSetbackR = Math.max(seg1.startSetbackR, sInner);
            else seg1.endSetbackL = Math.max(seg1.endSetbackL, sInner);

            // Outer sidewalk arc bridges a0-RIGHT (-a0.uz, a0.ux) to a1-LEFT (a1.uz, -a1.ux)
            emitOuterSidewalkBendArc(
              sidewalkAcc,
              nd.jx,
              nd.jz,
              a0,
              a1,
              -a0.uz,
              a0.ux,
              a1.uz,
              -a1.ux,
              maxHalfW,
              seg0,
              terrain,
              roadCorridorGrid,
              ownsPoint,
            );
          } else {
            // Acute interior on a0-RIGHT and a1-LEFT
            if (a0.isStart) seg0.startSetbackR = Math.max(seg0.startSetbackR, sInner);
            else seg0.endSetbackL = Math.max(seg0.endSetbackL, sInner);

            if (a1.isStart) seg1.startSetbackL = Math.max(seg1.startSetbackL, sInner);
            else seg1.endSetbackR = Math.max(seg1.endSetbackR, sInner);

            // Outer sidewalk arc bridges a0-LEFT (a0.uz, -a0.ux) to a1-RIGHT (-a1.uz, a1.ux)
            emitOuterSidewalkBendArc(
              sidewalkAcc,
              nd.jx,
              nd.jz,
              a0,
              a1,
              a0.uz,
              -a0.ux,
              -a1.uz,
              a1.ux,
              maxHalfW,
              seg0,
              terrain,
              roadCorridorGrid,
              ownsPoint,
            );
          }
        }
      }
      continue;
    }

    // Emit circular unmarked asphalt cap for this true street intersection
    emitTerrainDiscCap(
      roadAcc,
      nd.jx,
      nd.jz,
      nd.capRadius * 1.02,
      Y_OFF_ROAD + JUNCTION_CAP_Y_BIAS,
      ROAD_CAP_UMIN,
      ROAD_CAP_UMAX,
      16,
      terrain,
      ownsPoint,
    );

    // Sort arms counter-clockwise by polar angle phi = atan2(uz, ux)
    const sorted = arms.slice().sort((p, q) => p.phi - q.phi);
    const k = sorted.length;

    const computeSideSetback = (a: JunctionArm, other: JunctionArm, dPhi: number): number => {
      if (dPhi >= Math.PI - 0.15) return 0; // Straight continuation / unbroken far side of T-junction
      const sinPhi = Math.max(0.26, Math.sin(dPhi));
      const cosPhi = Math.cos(dPhi);
      const curbClear =
        (other.halfW + 0.8) / sinPhi +
        Math.max(0, (a.halfW + SIDEWALK_WIDTH_M * 0.5) * (cosPhi / sinPhi)) +
        0.6;
      const swClear =
        dPhi > 0.65 && dPhi < 2.5 ? (other.halfW + SIDEWALK_WIDTH_M * 0.65) / sinPhi : 0;
      return Math.min(a.segLen * 0.48, Math.max(curbClear, swClear));
    };

    for (let idx = 0; idx < k; idx++) {
      const a = sorted[idx];
      const bRight = sorted[(idx + 1) % k];
      const bLeft = sorted[(idx + k - 1) % k];
      const dPhiRight = wrapPos2Pi(bRight.phi - a.phi);
      const dPhiLeft = wrapPos2Pi(a.phi - bLeft.phi);

      const sRight = computeSideSetback(a, bRight, dPhiRight);
      const sLeft = computeSideSetback(a, bLeft, dPhiLeft);

      const seg = streetSubSegs[a.segIdx];
      if (a.isStart) {
        if (sLeft > seg.startSetbackL) seg.startSetbackL = sLeft;
        if (sRight > seg.startSetbackR) seg.startSetbackR = sRight;
      } else {
        // Looking back along -seg.u: arm-Left is seg-Right, arm-Right is seg-Left
        if (sLeft > seg.endSetbackR) seg.endSetbackR = sLeft;
        if (sRight > seg.endSetbackL) seg.endSetbackL = sRight;
      }

      // Zebra crosswalk stripes ONLY on true kind 1/2 junction arms with valid setback >= 1.0m
      const cwSetback = Math.max(sLeft, sRight);
      if ((a.kind === 1 || a.kind === 2) && cwSetback >= 1.0 && a.segLen >= cwSetback + 4.5) {
        const dCenter = cwSetback + 1.4;
        const cwX = nd.jx + a.ux * dCenter;
        const cwZ = nd.jz + a.uz * dCenter;
        if (ownsPoint && !ownsPoint(cwX, cwZ)) continue;

        let tooClose = false;
        for (let ci = 0; ci < placedCrosswalks.length; ci++) {
          const dx = placedCrosswalks[ci][0] - cwX;
          const dz = placedCrosswalks[ci][1] - cwZ;
          if (dx * dx + dz * dz < 9.0) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) {
          placedCrosswalks.push([cwX, cwZ]);
          const bandHalfL = 1.3;
          const spanW = Math.max(2.4, a.widthM - 1.2);
          const nStripes = Math.max(2, Math.floor(spanW / 1.0));
          const latStart = -((nStripes - 1) * 1.0) * 0.5;
          const rx = -a.uz;
          const rz = a.ux;

          for (let si = 0; si < nStripes; si++) {
            const lat = latStart + si * 1.0;
            const sL = lat - 0.25;
            const sR = lat + 0.25;

            const p0x = cwX - a.ux * bandHalfL + rx * sL;
            const p0z = cwZ - a.uz * bandHalfL + rz * sL;
            const p1x = cwX - a.ux * bandHalfL + rx * sR;
            const p1z = cwZ - a.uz * bandHalfL + rz * sR;
            const p2x = cwX + a.ux * bandHalfL + rx * sR;
            const p2z = cwZ + a.uz * bandHalfL + rz * sR;
            const p3x = cwX + a.ux * bandHalfL + rx * sL;
            const p3z = cwZ + a.uz * bandHalfL + rz * sL;

            pushTerrainQuad(
              crosswalkAcc,
              p0x, p0z, 0, 0,
              p1x, p1z, 1, 0,
              p2x, p2z, 1, 1,
              p3x, p3z, 0, 1,
              Y_OFF_CROSSWALK,
              terrain,
            );
          }
        }
      }
    }
  }

  // Stage 4: Emit raised flanking sidewalks with per-side angular setbacks & corridor overlap guard
  // + Instanced cast-iron street manholes & curb-gutter storm drain grates (clear of intersections)
  const MAX_MANHOLES_PER_CHUNK = 140;
  const MAX_STORM_GRATES_PER_CHUNK = 200;
  let manholeCount = 0;
  let stormGrateCount = 0;
  const SAINT_PAUL_RE = /Saint-Paul/i;

  for (let i = 0; i < streetSubSegs.length; i++) {
    const seg = streetSubSegs[i];
    const startL = seg.startSetbackL;
    const endL = seg.len - seg.endSetbackL;
    if (endL - startL >= 1.0) {
      addFlankingSidewalkWithCurb(
        sidewalkAcc,
        seg,
        -1,
        startL,
        endL,
        seg.startIsJunction,
        seg.endIsJunction,
        terrain,
        roadCorridorGrid,
        ownsPoint,
      );
    }

    const startR = seg.startSetbackR;
    const endR = seg.len - seg.endSetbackR;
    if (endR - startR >= 1.0) {
      addFlankingSidewalkWithCurb(
        sidewalkAcc,
        seg,
        1,
        startR,
        endR,
        seg.startIsJunction,
        seg.endIsJunction,
        terrain,
        roadCorridorGrid,
        ownsPoint,
      );
    }

    // Skip Old Montreal cobblestone Rue Saint-Paul overlay for road ironwork
    const segName = seg.nameIdx >= 0 && seg.nameIdx < data.n.length ? (data.n[seg.nameIdx] ?? '') : '';
    if (segName && SAINT_PAUL_RE.test(segName)) continue;

    const rx = -seg.uz;
    const rz = seg.ux;

    // 1) Cast-iron manholes in street lanes (every ~26m, clear of junctions & crossings)
    const mhStart = Math.max(startL, startR) + 4.5;
    const mhEnd = Math.min(endL, endR) - 4.5;
    if (mhEnd - mhStart >= 3.0 && manholeCount < MAX_MANHOLES_PER_CHUNK) {
      const segSeed = Math.abs(Math.sin(seg.x0 * 0.173 + seg.z0 * 0.317 + i * 1.13));
      const firstOff = 2.5 + segSeed * 11.0;
      for (let d = mhStart + firstOff; d <= mhEnd && manholeCount < MAX_MANHOLES_PER_CHUNK; d += 26.0) {
        const laneSide = ((Math.floor(d) + i) & 1) === 0 ? 1 : -1;
        const lat = laneSide * seg.halfW * 0.40;
        const mx = seg.x0 + seg.ux * d + rx * lat;
        const mz = seg.z0 + seg.uz * d + rz * lat;
        if (ownsPoint && !ownsPoint(mx, mz)) continue;
        if (hitsCrossingRoadCorridor(mx, mz, seg, roadCorridorGrid)) continue;
        const my = terrain.getHeight(mx, mz) + Y_OFF_ROAD + 0.011;
        const sn = terrain.getSurfaceNormal(mx, mz);
        manholeMatrices.pushSurfaceAlignedMatrix(mx, my, mz, seg.ux, seg.uz, sn.nx, sn.ny, sn.nz, 1.0);
        manholeCount++;
      }
    }

    // 2) Cast-iron curb-gutter storm drain grates flush against the granite curb (every ~22m)
    const gutterLat = Math.max(0.8, seg.halfW - 0.28);
    const emitCurbGrates = (side: -1 | 1, s0: number, s1: number) => {
      const gStart = s0 + 3.5;
      const gEnd = s1 - 3.5;
      if (gEnd - gStart < 2.5) return;
      const seed = Math.abs(Math.sin(seg.x0 * 0.231 - seg.z0 * 0.149 + side * 3.7));
      for (let d = gStart + seed * 9.0; d <= gEnd && stormGrateCount < MAX_STORM_GRATES_PER_CHUNK; d += 22.0) {
        const gx = seg.x0 + seg.ux * d + rx * (side * gutterLat);
        const gz = seg.z0 + seg.uz * d + rz * (side * gutterLat);
        if (ownsPoint && !ownsPoint(gx, gz)) continue;
        if (hitsCrossingRoadCorridor(gx, gz, seg, roadCorridorGrid)) continue;
        const gy = terrain.getHeight(gx, gz) + Y_OFF_ROAD + 0.011;
        const sn = terrain.getSurfaceNormal(gx, gz);
        stormGrateMatrices.pushSurfaceAlignedMatrix(gx, gy, gz, seg.ux, seg.uz, sn.nx, sn.ny, sn.nz, 1.0);
        stormGrateCount++;
      }
    };
    if (stormGrateCount < MAX_STORM_GRATES_PER_CHUNK) emitCurbGrates(-1, startL, endL);
    if (stormGrateCount < MAX_STORM_GRATES_PER_CHUNK) emitCurbGrates(1, startR, endR);
  }

  // 1. Batched Multi-Tier Overture Buildings + Merged Vertex-Colored Roofs + Plateau Exterior Stairs
  const stairTransforms = new FloatBuffer(128);
  const MAX_STAIRS_PER_CHUNK = 72;

  for (const [minH, maxH, matCode, roofCode, colorHex, rawFlat] of data.b) {
    let nPts = rawFlat.length / 2;
    if (nPts < 3 || maxH <= minH + 0.5) continue;

    let flat = rawFlat;
    let area = signedAreaXZ(flat);
    if (Math.abs(area) < 4) continue;
    if (area > 0) {
      const rev: number[] = new Array(rawFlat.length);
      for (let i = 0; i < nPts; i++) {
        rev[i * 2] = rawFlat[(nPts - 1 - i) * 2];
        rev[i * 2 + 1] = rawFlat[(nPts - 1 - i) * 2 + 1];
      }
      flat = rev;
      area = -area;
    }

    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < nPts; i++) {
      const px = flat[i * 2];
      const pz = flat[i * 2 + 1];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
      cx += px;
      cz += pz;
      const y = terrain.getHeight(px, pz);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    cx /= nPts;
    cz /= nPts;

    // Suppress the McGill Roddick Gates Overture footprint BEFORE pushing colliders
    // (it is drawn as a 14 m solid wall across the campus drive; the real gates are open arches)
    const rdx = cx - RODDICK_GATES_EXCLUSION.x;
    const rdz = cz - RODDICK_GATES_EXCLUSION.z;
    if (rdx * rdx + rdz * rdz <= RODDICK_GATES_EXCLUSION.radiusM * RODDICK_GATES_EXCLUSION.radiusM) {
      continue;
    }

    // Road-corridor clearance filter for ground-level buildings (before colliders & visual geometry):
    // excludes buildings sitting on/blocking vehicular roads or active bikeways, and cleanly clips
    // curb-grazing facades behind the curb edge so ZERO buildings spawn on top of roads.
    if (minH <= 2.5) {
      const cleared = resolveBuildingAgainstRoads(
        flat,
        minX,
        maxX,
        minZ,
        maxZ,
        cx,
        cz,
        roadCorridorGrid,
        activeBikeCorridorSegs,
      );
      if (!cleared) continue;
      if (cleared !== flat) {
        flat = cleared;
        nPts = flat.length / 2;
        area = signedAreaXZ(flat);
        minY = Infinity;
        maxY = -Infinity;
        minX = Infinity;
        maxX = -Infinity;
        minZ = Infinity;
        maxZ = -Infinity;
        cx = 0;
        cz = 0;
        for (let i = 0; i < nPts; i++) {
          const px = flat[i * 2];
          const pz = flat[i * 2 + 1];
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (pz < minZ) minZ = pz;
          if (pz > maxZ) maxZ = pz;
          cx += px;
          cz += pz;
          const y = terrain.getHeight(px, pz);
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        cx /= nPts;
        cz /= nPts;
      }
    }

    // Ground-level buildings form solid physical walls (overhead skybridges/setbacks with minH > 2.5m stay passable)
    if (minH <= 2.5) {
      colliderBounds.push4(minX, maxX, minZ, maxZ);
      colliderVerts.pushSlice(flat);
      colliderOffsets.push(colliderVerts.len);
      insertIntoBuildingGrid(buildingGrid, { minX, maxX, minZ, maxZ, flat });
    }

    let suppressedByLod2 = false;
    // Suppress overlapping generic Overture boxes where our sculpted hero landmarks stand
    // (solid BuildingColliders above are preserved so physics stays exact!)
    const HERO_EXCLUSION_AABBS: ReadonlyArray<[number, number, number, number]> = [
      [161, -391, 397, -154],    // Complexe Desjardins full block
      [-892, 816, -810, 892],    // Concordia Hall Building (reveals real colonnaded glass lobby!)
      [1430, -520, 1620, -290],  // La Grande Roue + Bassin Bonsecours + Voiles en Voiles / Zipline
      [1245, -60, 1340, 110],    // Montreal Science Centre & IMAX®TELUS pier
      [1630, -835, 1770, -640],  // Tour de l'Horloge & Plage de l'Horloge
      [1835, 455, 1995, 695],    // Habitat 67 (reveals all 3 cascading glowing pyramids!)
      [1038, -450, 1124, -402],  // Montréal City Hall (lm-city-hall)
      [1128, -437, 1186, -399],  // Château Ramezay (lm-chateau-ramezay, +3m eave margin)
      [-218, 495, -124, 571],    // Sun Life Building (lm-sun-life)
      [-103, 804, 0, 872],       // Windsor Station (lm-windsor-station)
      [-160, 944, -28, 1048],    // Bell Centre (lm-bell-centre)
      [-989, 658, -909, 717],    // Montreal Museum of Fine Arts (lm-mbam, +3m eave margin)
      [2800, -1065, 2905, -955], // La Biosphère (lm-biosphere)
    ];
    for (let h = 0; h < HERO_EXCLUSION_AABBS.length; h++) {
      const [hMinX, hMinZ, hMaxX, hMaxZ] = HERO_EXCLUSION_AABBS[h];
      // Full building-AABB overlap check (not centroid-only) so neighbors never slice hero facades
      if (maxX >= hMinX && minX <= hMaxX && maxZ >= hMinZ && minZ <= hMaxZ) {
        suppressedByLod2 = true;
        break;
      }
    }
    const HERO_EXCLUSIONS: ReadonlyArray<[number, number, number]> = [
      [1491.9, -362.0, 42],   // La Grande Roue pier pavilion & basin
      [276.1, -345.3, 38],    // Complexe Desjardins North tower
      [335.7, -286.3, 38],    // Complexe Desjardins East tower
      [227.5, -250.3, 42],    // Complexe Desjardins South/Atrium podium
      [-717.8, 22.2, 42],     // McGill Arts Building
      [-851.4, 854.1, 44],    // Concordia Hall Building
      [-802.1, 1046.8, 38],   // Concordia EV Building
      [-868.2, 1079.7, 35],   // Concordia JMSB (MB)
    ];
    if (!suppressedByLod2) {
      for (let h = 0; h < HERO_EXCLUSIONS.length; h++) {
        const [hx, hz, hr] = HERO_EXCLUSIONS[h];
        if ((cx - hx) * (cx - hx) + (cz - hz) * (cz - hz) <= hr * hr) {
          suppressedByLod2 = true;
          break;
        }
      }
    }
    if (!suppressedByLod2 && lod2Footprints && lod2Footprints.length > 0) {
      for (let f = 0; f < lod2Footprints.length; f++) {
        const fp = lod2Footprints[f];
        if (
          cx >= fp[0] - 1.5 &&
          cx <= fp[2] + 1.5 &&
          cz >= fp[1] - 1.5 &&
          cz <= fp[3] + 1.5
        ) {
          suppressedByLod2 = true;
          break;
        }
      }
    }

    const baseY = minH > 0.2 ? maxY + minH : minY - 3.5;
    const eaveY = maxY + maxH;
    let mIdx = Math.max(0, Math.min(5, matCode));
    // Parc Jean-Drapeau / Circuit Gilles-Villeneuve: style F1 paddock buildings as modern glass & charcoal
    if (cx > 2500 && (mIdx === 0 || mIdx === 4)) {
      mIdx = mIdx === 0 ? 2 : 5;
    }
    const hHash = Math.abs(Math.sin(cx * 0.193 + cz * 0.317));

    let colR: number;
    let colG: number;
    let colB: number;
    if (colorHex && colorHex.startsWith('#') && colorHex.length === 7) {
      const parsed = parseInt(colorHex.slice(1), 16);
      if (Number.isFinite(parsed)) {
        const [lr, lg, lb] = hexToLinearRgb(parsed);
        colR = lr + (1 - lr) * 0.35;
        colG = lg + (1 - lg) * 0.35;
        colB = lb + (1 - lb) * 0.35;
      } else {
        colR = 0.95;
        colG = 0.95;
        colB = 0.95;
      }
    } else {
      const shade = 0.86 + hHash * 0.24;
      colR = Math.min(1.06, shade * (0.96 + ((hHash * 3) % 0.1)));
      colG = Math.min(1.06, shade * 0.99);
      colB = Math.min(1.06, shade * (0.94 + (1 - hHash) * 0.1));
    }

    const hasStorefront =
      minH <= 0.2 && maxH >= 10.0 && mIdx !== 2 && Math.abs(cx) < 1800 && Math.abs(cz) < 2200;
    const upperStartY = hasStorefront ? Math.min(eaveY - 1.5, maxY + 4.1) : baseY;
    const storefrontBotY = hasStorefront ? Math.min(maxY, upperStartY - 0.5) : baseY;
    const wAcc = wallAccs[mIdx];

    // Check Plateau/Mile End wrought-iron exterior stair eligibility for this building
    const stairEligible =
      !suppressedByLod2 &&
      stairTransforms.len / 4 < MAX_STAIRS_PER_CHUNK &&
      minH <= 0.2 &&
      !hasStorefront &&
      cz < -650 &&
      maxH >= 6 &&
      maxH <= 14 &&
      (mIdx === 0 || mIdx === 4 || mIdx === 1) &&
      hHash > 0.32;
    let placedStairForBuilding = false;
    let placedMuralForBuilding = false;

    let uCursor = 0;
    for (let i = 0; i < nPts; i++) {
      const j = (i + 1) % nPts;
      const x0 = flat[i * 2];
      const z0 = flat[i * 2 + 1];
      const x1 = flat[j * 2];
      const z1 = flat[j * 2 + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 0.25) continue;

      // True outward normal for negative-signed-area (CW in XZ) footprint polygon
      const nx = -dz / edgeLen;
      const nz = dx / edgeLen;
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;

      // Arch-5 street-facing, 1/building, >= 75m-spaced chunk mural wall filtering
      if (
        !placedMuralForBuilding &&
        muralWalls.length < 6 &&
        minH <= 0.2 &&
        edgeLen >= 10 &&
        edgeLen <= 30 &&
        maxH >= 10 &&
        maxH <= 30 &&
        mIdx !== 2 &&
        mIdx !== 5
      ) {
        let farEnough = true;
        for (let mCheck = 0; mCheck < muralWalls.length; mCheck++) {
          const mw = muralWalls[mCheck];
          const mdx = mw.x - midX;
          const mdz = mw.z - midZ;
          if (mdx * mdx + mdz * mdz < 75 * 75) {
            farEnough = false;
            break;
          }
        }
        if (farEnough) {
          let facesStreet = false;
          const maxMuralRoadDistSq = 22 * 22;
          const mgx = Math.floor(midX / CORRIDOR_GRID_CELL_M);
          const mgz = Math.floor(midZ / CORRIDOR_GRID_CELL_M);
          for (let ox = -1; ox <= 1 && !facesStreet; ox++) {
            for (let oz = -1; oz <= 1 && !facesStreet; oz++) {
              const bucket = roadCorridorGrid.get(`${mgx + ox},${mgz + oz}`);
              if (!bucket) continue;
              for (let rIdx = 0; rIdx < bucket.length; rIdx++) {
                const rs = bucket[rIdx];
                const res = distSqPointToSegment(midX, midZ, rs.x0, rs.z0, rs.x1, rs.z1);
                if (res.distSq <= maxMuralRoadDistSq) {
                  const toRx = res.closestX - midX;
                  const toRz = res.closestZ - midZ;
                  const toLen = Math.hypot(toRx, toRz);
                  if (toLen > 0.5 && (toRx * nx + toRz * nz) / toLen > 0.55) {
                    facesStreet = true;
                    break;
                  }
                }
              }
            }
          }
          if (facesStreet) {
            muralWalls.push({
              x: midX,
              y: maxY,
              z: midZ,
              nx,
              nz,
              width: edgeLen,
              height: maxH,
            });
            placedMuralForBuilding = true;
          }
        }
      }

      // Plateau / Mile End wrought-iron exterior staircase placement on street-facing residential fronts
      if (stairEligible && !placedStairForBuilding && edgeLen >= 6.5 && edgeLen <= 22) {
        let bestRoadDistSq = 19 * 19;
        let facesRoad = false;
        let hasClearance = true;
        const sgx = Math.floor(midX / CORRIDOR_GRID_CELL_M);
        const sgz = Math.floor(midZ / CORRIDOR_GRID_CELL_M);
        for (let ox = -1; ox <= 1 && hasClearance; ox++) {
          for (let oz = -1; oz <= 1 && hasClearance; oz++) {
            const bucket = roadCorridorGrid.get(`${sgx + ox},${sgz + oz}`);
            if (!bucket) continue;
            for (let rIdx = 0; rIdx < bucket.length; rIdx++) {
              const rs = bucket[rIdx];
              const res = distSqPointToSegment(midX, midZ, rs.x0, rs.z0, rs.x1, rs.z1);
              const dist = Math.sqrt(res.distSq);
              if (dist - rs.halfW < 1.8) {
                hasClearance = false;
                break;
              }
              if (res.distSq < bestRoadDistSq) {
                const toRx = res.closestX - midX;
                const toRz = res.closestZ - midZ;
                const toLen = Math.hypot(toRx, toRz);
                if (toLen > 0.5 && (toRx * nx + toRz * nz) / toLen > 0.58) {
                  bestRoadDistSq = res.distSq;
                  facesRoad = true;
                }
              }
            }
          }
        }
        if (facesRoad && hasClearance) {
          const sx = midX + nx * 0.04;
          const sz = midZ + nz * 0.04;
          const sy = terrain.getHeight(sx, sz) + 0.16;
          const rotY = Math.atan2(nx, nz);
          stairTransforms.push4(sx, sy, sz, rotY);
          placedStairForBuilding = true;
        }
      }

      if (suppressedByLod2) continue;

      const u0 = uCursor / 12.0;
      uCursor += edgeLen;
      const u1 = uCursor / 12.0;

      if (hasStorefront) {
        // Retail storefront band anchored to street grade (maxY..upperStartY)
        const sb = storefrontAcc.pos.len / 3;
        storefrontAcc.pos.push12(
          x0, storefrontBotY, z0,
          x1, storefrontBotY, z1,
          x1, upperStartY, z1,
          x0, upperStartY, z0,
        );
        storefrontAcc.norm.push12(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
        storefrontAcc.uv.push2(u0, 0);
        storefrontAcc.uv.push2(u1, 0);
        storefrontAcc.uv.push2(u1, 1);
        storefrontAcc.uv.push2(u0, 1);
        storefrontAcc.idx.pushQuad(sb);

        // Non-windowed greystone foundation plinth below street grade on sloped hills
        if (baseY < storefrontBotY - 0.05) {
          pushColoredQuad(
            roofAcc,
            x0, baseY, z0,
            x1, baseY, z1,
            x1, storefrontBotY, z1,
            x0, storefrontBotY, z0,
            nx, 0, nz,
            u0, 0, u1, 0.5,
            PLINTH_STONE_LINEAR[0],
            PLINTH_STONE_LINEAR[1],
            PLINTH_STONE_LINEAR[2],
          );
        }
      }

      // Upper facade anchored to street grade maxY so window courses align across slopes
      const vBot = (upperStartY - maxY) / 11.2;
      const vTop = (eaveY - maxY) / 11.2;
      pushColoredQuad(
        wAcc,
        x0, upperStartY, z0,
        x1, upperStartY, z1,
        x1, eaveY, z1,
        x0, eaveY, z0,
        nx, 0, nz,
        u0, vBot, u1, vTop,
        colR, colG, colB,
      );
    }

    if (suppressedByLod2) continue;

    // Merged vertex-colored roofs (with pitched star-convex guard, parapet rims & mechanical penthouses)
    const [roofR, roofG, roofB] = ROOF_PALETTE_LINEAR[mIdx];
    let emittedPitched = false;

    if ((roofCode === 2 || roofCode === 1) && nPts <= 16 && pointInPolygonXZ(cx, cz, flat)) {
      let starConvex = true;
      for (let i = 0; i < nPts; i++) {
        const j = (i + 1) % nPts;
        const x0 = flat[i * 2];
        const z0 = flat[i * 2 + 1];
        const x1 = flat[j * 2];
        const z1 = flat[j * 2 + 1];
        if ((x1 - x0) * (cz - z0) - (z1 - z0) * (cx - x0) >= -1e-4) {
          starConvex = false;
          break;
        }
      }

      if (starConvex) {
        const peakH =
          roofCode === 2
            ? Math.min(26, Math.max(4.5, maxH * 0.16))
            : Math.min(6.5, Math.max(2.6, Math.sqrt(Math.abs(area)) * 0.24));
        const apexY = eaveY + peakH;

        for (let i = 0; i < nPts; i++) {
          const j = (i + 1) % nPts;
          const x0 = flat[i * 2];
          const z0 = flat[i * 2 + 1];
          const x1 = flat[j * 2];
          const z1 = flat[j * 2 + 1];
          const ux = x1 - x0;
          const uz = z1 - z0;
          const vx = cx - x0;
          const vy = apexY - eaveY;
          const vz = cz - z0;
          let rnx = -uz * vy;
          let rny = uz * vx - ux * vz;
          let rnz = ux * vy;
          const nLen = Math.hypot(rnx, rny, rnz) || 1;
          rnx /= nLen;
          rny /= nLen;
          rnz /= nLen;
          if (rny < 0) {
            rnx = -rnx;
            rny = -rny;
            rnz = -rnz;
          }
          const rb = roofAcc.pos.len / 3;
          roofAcc.pos.push3(x0, eaveY, z0);
          roofAcc.pos.push3(x1, eaveY, z1);
          roofAcc.pos.push3(cx, apexY, cz);
          roofAcc.norm.push3(rnx, rny, rnz);
          roofAcc.norm.push3(rnx, rny, rnz);
          roofAcc.norm.push3(rnx, rny, rnz);
          roofAcc.uv.push2(0, 0);
          roofAcc.uv.push2(1, 0);
          roofAcc.uv.push2(0.5, 1);
          roofAcc.col!.push3(roofR, roofG, roofB);
          roofAcc.col!.push3(roofR, roofG, roofB);
          roofAcc.col!.push3(roofR, roofG, roofB);
          roofAcc.idx.push3(rb, rb + 1, rb + 2);
        }
        emittedPitched = true;
      }
    }

    if (!emittedPitched) {
      const roofTris = earcut(flat, undefined, 2);
      if (roofTris.length >= 3) {
        const rBase = roofAcc.pos.len / 3;
        for (let i = 0; i < nPts; i++) {
          const rx = flat[i * 2];
          const rz = flat[i * 2 + 1];
          roofAcc.pos.push3(rx, eaveY, rz);
          roofAcc.norm.push3(0, 1, 0);
          roofAcc.uv.push2(rx * 0.05, rz * 0.05);
          roofAcc.col!.push3(roofR, roofG, roofB);
        }
        for (let i = 0; i < roofTris.length; i += 3) {
          roofAcc.idx.push3(rBase + roofTris[i], rBase + roofTris[i + 2], rBase + roofTris[i + 1]);
        }
      }

      // Flat-roof parapet rim
      const absArea = Math.abs(area);
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;
      if (absArea >= 16 && Math.min(spanX, spanZ) >= 3.0) {
        const parapetH = maxH <= 14 ? 0.50 : 0.95;
        emitParapetRim(roofAcc, flat, eaveY, parapetH, 0.35, roofR, roofG, roofB);
      }

      // Rooftop mechanical penthouses for tall flat-roof towers (maxH >= 24m)
      if (minH <= 0.2 && maxH >= 24 && absArea >= 120) {
        let hx = clamp(spanX * 0.18, 2.2, 8.5);
        let hz = clamp(spanZ * 0.18, 2.2, 8.5);
        const fitsFootprint = (tx: number, tz: number) => {
          const px = tx + 1.5;
          const pz = tz + 1.5;
          return (
            pointInPolygonXZ(cx, cz, flat) &&
            pointInPolygonXZ(cx - px, cz - pz, flat) &&
            pointInPolygonXZ(cx + px, cz - pz, flat) &&
            pointInPolygonXZ(cx + px, cz + pz, flat) &&
            pointInPolygonXZ(cx - px, cz + pz, flat)
          );
        };

        let valid = fitsFootprint(hx, hz);
        if (!valid) {
          hx *= 0.6;
          hz *= 0.6;
          valid = hx >= 1.6 && hz >= 1.6 && fitsFootprint(hx, hz);
        }

        if (valid) {
          const phH = clamp(3.2 + (maxH - 24) * 0.045, 3.2, 7.2) * (0.85 + hHash * 0.30);
          emitRoofBox(roofAcc, cx, cz, hx, hz, eaveY, eaveY + phH, roofR, roofG, roofB, 0.76, 0.92);
          if (maxH >= 55 && hx >= 4.0 && hz >= 4.0) {
            emitRoofBox(
              roofAcc,
              cx,
              cz,
              hx * 0.55,
              hz * 0.55,
              eaveY + phH,
              eaveY + phH + 2.2,
              roofR,
              roofG,
              roofB,
              0.70,
              0.90,
            );
          }
        }
      }
    }
  }

  // 3. Parks, Mount Royal Woods & Canal Water Overlays (grid/diagonal conformed, strictly upward +Y)
  const areaAccs = [makeAcc(false), makeAcc(false), makeAcc(false)];
  for (const [kind, flat] of data.a) {
    const nPts = flat.length / 2;
    if (nPts < 3 || kind < 0 || kind > 2) continue;
    const tris = earcut(flat, undefined, 2);
    if (tris.length < 3) continue;
    const acc = areaAccs[kind];
    const yOff = kind === 2 ? Y_OFF_WATER : kind === 1 ? Y_OFF_FOREST : Y_OFF_PARK;

    for (let i = 0; i < tris.length; i += 3) {
      const i0 = tris[i] * 2;
      const i1 = tris[i + 1] * 2;
      const i2 = tris[i + 2] * 2;
      emitGridConformedTriangle(
        acc,
        flat[i0],
        flat[i0 + 1],
        flat[i1],
        flat[i1 + 1],
        flat[i2],
        flat[i2 + 1],
        yOff,
        terrain,
      );
    }
  }

  // 4. Multi-Species Montreal Trees with Road-Corridor Clearance & Urban Arterial Maple Rule
  const treeCount = Math.floor(data.t.length / 2);
  const mapleMatrices = new FloatBuffer(Math.max(16, treeCount * 16));
  const mapleColors = new FloatBuffer(Math.max(12, treeCount * 3));
  const coniferMatrices = new FloatBuffer(Math.max(16, treeCount * 8));
  const coniferColors = new FloatBuffer(Math.max(12, treeCount * 2));

  for (let i = 0; i < treeCount; i++) {
    const origX = data.t[i * 2];
    const origZ = data.t[i * 2 + 1];
    const origY = terrain.getHeight(origX, origZ);
    const nearUrbanOrig = isNearUrbanVehicularRoad(
      origX,
      origZ,
      URBAN_MAPLE_BUFFER_M,
      roadCorridorGrid,
    );
    let isConifer = origY > CONIFER_ELEVATION_M && !nearUrbanOrig;
    const clearanceM = isConifer ? CONIFER_CORRIDOR_CLEARANCE_M : ROAD_CORRIDOR_CLEARANCE_M;

    const resolved = resolveOutsideRoadCorridor(
      origX,
      origZ,
      clearanceM,
      10.0,
      i & 1 ? 1 : -1,
      roadCorridorGrid,
      buildingGrid,
    );
    if (!resolved) continue;
    const [tx, tz] = resolved;
    if (terrain.isWater(tx, tz) || isInGrandeRoueWaterMoat(tx, tz) || isOnOldPortQuayDeck(tx, tz)) {
      continue;
    }

    // Re-check urban arterial maple rule after outward push so Avenue du Parc shoulder trees never become pines
    if (
      isConifer &&
      isNearUrbanVehicularRoad(tx, tz, URBAN_MAPLE_BUFFER_M, roadCorridorGrid)
    ) {
      isConifer = false;
    }

    const ty = terrain.getHeight(tx, tz);
    const hash = Math.abs(Math.sin(tx * 0.137 + tz * 0.293));
    const hash2 = Math.abs(Math.sin(tx * 0.419 - tz * 0.173));
    const scale = 0.72 + hash * 0.58;
    const sy = scale * (0.9 + ((hash * 7) % 1) * 0.24);
    const rotY = hash * Math.PI * 2;
    const groundY = ty - 0.12;

    if (isConifer) {
      coniferMatrices.pushMatrixTRS(tx, groundY, tz, rotY, scale, sy, scale);
      const palIdx =
        Math.floor(hash2 * CONIFER_PALETTE_LINEAR.length) % CONIFER_PALETTE_LINEAR.length;
      const [cr, cg, cb] = CONIFER_PALETTE_LINEAR[palIdx];
      coniferColors.push3(cr, cg, cb);
    } else {
      mapleMatrices.pushMatrixTRS(tx, groundY, tz, rotY, scale, sy, scale);
      // ~14% subtle warm sugar-maple amber accent, rest lush Montreal emerald/chartreuse
      const palIdx =
        hash2 > 0.86
          ? MAPLE_PALETTE_LINEAR.length - 1
          : Math.floor(hash2 * (MAPLE_PALETTE_LINEAR.length - 1)) %
            (MAPLE_PALETTE_LINEAR.length - 1);
      const [mr, mg, mb] = MAPLE_PALETTE_LINEAR[palIdx];
      mapleColors.push3(mr, mg, mb);

      // Emit a flush cast-iron sidewalk tree-pit grate when this street maple stands on a concrete sidewalk
      if (treeGrateMatrices.len < 160 * 16 && (!ownsPoint || ownsPoint(tx, tz))) {
        const tgx = Math.floor(tx / CORRIDOR_GRID_CELL_M);
        const tgz = Math.floor(tz / CORRIDOR_GRID_CELL_M);
        let bestStreet: CorridorSeg | null = null;
        let bestClr = Infinity;
        for (let ox = -1; ox <= 1; ox++) {
          for (let oz = -1; oz <= 1; oz++) {
            const list = roadCorridorGrid.get(`${tgx + ox},${tgz + oz}`);
            if (!list) continue;
            for (let sIdx = 0; sIdx < list.length; sIdx++) {
              const s = list[sIdx];
              if (s.kind !== 1 && s.kind !== 2) continue;
              const res = distSqPointToSegment(tx, tz, s.x0, s.z0, s.x1, s.z1);
              const clr = Math.sqrt(res.distSq) - s.halfW;
              if (clr < bestClr) {
                bestClr = clr;
                bestStreet = s;
              }
            }
          }
        }
        if (bestStreet && bestClr >= 0.7 && bestClr <= SIDEWALK_WIDTH_M + 0.35) {
          const sn = terrain.getSurfaceNormal(tx, tz);
          treeGrateMatrices.pushSurfaceAlignedMatrix(
            tx,
            ty + Y_OFF_SIDEWALK + 0.008,
            tz,
            bestStreet.ux,
            bestStreet.uz,
            sn.nx,
            sn.ny,
            sn.nz,
            1.0,
          );
        }
      }
    }
  }

  // 5. Sidewalk Streetlamps (cleared >= hw + 1.5m outside all roads, grounded at +Y_OFF_SIDEWALK)
  const lamps = data.l ?? [];
  const lampCount = Math.floor(lamps.length / 2);
  const lampMatrices = new FloatBuffer(Math.max(16, lampCount * 16));
  for (let i = 0; i < lampCount; i++) {
    const lx = lamps[i * 2];
    const lz = lamps[i * 2 + 1];
    const resolved = resolveOutsideRoadCorridor(
      lx,
      lz,
      ROAD_CORRIDOR_CLEARANCE_M,
      8.0,
      i & 1 ? 1 : -1,
      roadCorridorGrid,
      buildingGrid,
    );
    if (!resolved) continue;
    const [px, pz] = resolved;
    const ly = terrain.getHeight(px, pz) + Y_OFF_SIDEWALK;
    lampMatrices.pushMatrixTRS(px, ly, pz, 0, 1, 1, 1);
  }

  // 6. Batched Real Named Montreal Café Pavilions (up to 48 cafés in 1 compact 2x24 atlas!)
  // Road-clearance helper checking all chunk road segments with kind <= 4 (roadHalfW = widthM * 0.5)
  const isNearChunkRoad = (px: number, pz: number, extraMarginM: number): boolean => {
    const gx = Math.floor(px / CORRIDOR_GRID_CELL_M);
    const gz = Math.floor(pz / CORRIDOR_GRID_CELL_M);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = roadCorridorGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (let sIdx = 0; sIdx < list.length; sIdx++) {
          const s = list[sIdx];
          if (s.kind > 4) continue;
          const limit = s.halfW + extraMarginM;
          const res = distSqPointToSegment(px, pz, s.x0, s.z0, s.x1, s.z1);
          if (res.distSq < limit * limit) return true;
        }
      }
    }
    return false;
  };

  const cafes = data.c ?? [];
  const renderedCafes = cafes.slice(0, MAX_CAFES_PER_CHUNK);
  const cafeCount = renderedCafes.length;
  const cafeMatrices = new FloatBuffer(Math.max(16, cafeCount * 16));
  const cafeAwningColors = new FloatBuffer(Math.max(12, cafeCount * 3));
  const cafeWallColors = new FloatBuffer(Math.max(12, cafeCount * 3));
  const cafeTableMatrices = new FloatBuffer(Math.max(16, cafeCount * 32));
  const cafeChairMatrices = new FloatBuffer(Math.max(16, cafeCount * 64));
  const signAcc = makeAcc(false);

  const cellH = CAFE_ATLAS_H / CAFE_ATLAS_ROWS; // 32px
  for (let i = 0; i < cafeCount; i++) {
    const [x, z, rotY, , , awningIdx] = renderedCafes[i];
    // Never place a café pavilion inside Habitat 67's waterfront seawall or within roadHalfW + 2.4m of any road (kind <= 4)
    if (pointInHabitat67(x, z) || isNearChunkRoad(x, z, 2.4)) continue;

    const y = terrain.getHeight(x, z) + Y_OFF_SIDEWALK;

    cafeMatrices.pushMatrixTRS(x, y, z, rotY, 1, 1, 1);
    const [ar, ag, ab] = AWNING_TINT_LINEAR[awningIdx % AWNING_TINT_LINEAR.length];
    cafeAwningColors.push3(ar, ag, ab);

    const wallTint = (i + awningIdx) % 2 === 0 ? CAFE_WALL_BRICK_LINEAR : CAFE_WALL_STONE_LINEAR;
    cafeWallColors.push3(wallTint[0], wallTint[1], wallTint[2]);

    const sinR = Math.sin(rotY);
    const cosR = Math.cos(rotY);
    const placeLocal = (lx: number, lz: number) => ({
      wx: x + lx * cosR + lz * sinR,
      wz: z - lx * sinR + lz * cosR,
    });

    // Two round marble bistro tables + 4 inward-facing chairs grounded per piece
    // Only emit a table/chair if strictly outside every road corridor (dist >= roadHalfW + 1.15m)
    const tOffsets = [-1.3, 1.3];
    for (let ti = 0; ti < 2; ti++) {
      const lx = tOffsets[ti];
      const tp = placeLocal(lx, 1.55);
      if (!isNearChunkRoad(tp.wx, tp.wz, 1.15)) {
        const ty = terrain.getHeight(tp.wx, tp.wz) + Y_OFF_SIDEWALK;
        cafeTableMatrices.pushMatrixTRS(tp.wx, ty, tp.wz, rotY, 1, 1, 1);
      }

      for (let ci = 0; ci < 2; ci++) {
        const cp = placeLocal(lx + (ci === 0 ? -0.58 : 0.58), 1.55);
        if (isNearChunkRoad(cp.wx, cp.wz, 1.15)) continue;
        const cy = terrain.getHeight(cp.wx, cp.wz) + Y_OFF_SIDEWALK;
        const chairRotY = rotY + (ci === 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        cafeChairMatrices.pushMatrixTRS(cp.wx, cy, cp.wz, chairRotY, 1, 1, 1);
      }
    }

    // Flush signboard quad mounted on upper pavilion fascia right below limestone cornice
    const col = i % CAFE_ATLAS_COLS;
    const row = Math.floor(i / CAFE_ATLAS_COLS);
    const u0 = col / CAFE_ATLAS_COLS;
    const u1 = (col + 1) / CAFE_ATLAS_COLS;
    const vTop = 1 - (row * cellH) / CAFE_ATLAS_H;
    const vBot = 1 - ((row + 1) * cellH) / CAFE_ATLAS_H;

    const halfW = 2.6;
    const yBot = y + 3.04;
    const yTop = y + 3.62;
    const lp = placeLocal(-halfW, 0.08);
    const rp = placeLocal(halfW, 0.08);

    const base = signAcc.pos.len / 3;
    signAcc.pos.push12(lp.wx, yBot, lp.wz, rp.wx, yBot, rp.wz, rp.wx, yTop, rp.wz, lp.wx, yTop, lp.wz);
    signAcc.norm.push12(sinR, 0, cosR, sinR, 0, cosR, sinR, 0, cosR, sinR, 0, cosR);
    signAcc.uv.push2(u0, vBot);
    signAcc.uv.push2(u1, vBot);
    signAcc.uv.push2(u1, vTop);
    signAcc.uv.push2(u0, vTop);
    signAcc.idx.pushQuad(base);
  }

  return {
    key,
    gx: data.gx,
    gz: data.gz,
    walls: wallAccs.map(packAcc),
    roof: packAcc(roofAcc),
    storefront: packAcc(storefrontAcc),
    road: packAcc(roadAcc),
    parkPath: packAcc(parkPathAcc),
    rev: packAcc(revAcc),
    canalPath: packAcc(canalPathAcc),
    sidewalk: packAcc(sidewalkAcc),
    crosswalk: packAcc(crosswalkAcc),
    areas: areaAccs.map(packAcc),
    cafeSigns: packAcc(signAcc),
    manholeMatrices: manholeMatrices.toTypedArray(),
    stormGrateMatrices: stormGrateMatrices.toTypedArray(),
    treeGrateMatrices: treeGrateMatrices.toTypedArray(),
    revFlexPostMatrices: revFlexPostMatrices.toTypedArray(),
    mapleMatrices: mapleMatrices.toTypedArray(),
    mapleColors: mapleColors.toTypedArray(),
    coniferMatrices: coniferMatrices.toTypedArray(),
    coniferColors: coniferColors.toTypedArray(),
    lampMatrices: lampMatrices.toTypedArray(),
    stairTransforms: stairTransforms.toTypedArray(),
    cafeMatrices: cafeMatrices.toTypedArray(),
    cafeAwningColors: cafeAwningColors.toTypedArray(),
    cafeWallColors: cafeWallColors.toTypedArray(),
    cafeTableMatrices: cafeTableMatrices.toTypedArray(),
    cafeChairMatrices: cafeChairMatrices.toTypedArray(),
    roadsCoords: roadsCoords.toTypedArray(),
    roadsWidth: roadsWidth.toTypedArray(),
    roadsMeta: roadsMeta.toTypedArray(),
    roadNames: data.n.slice(),
    colliderBounds: colliderBounds.toTypedArray(),
    colliderVerts: colliderVerts.toTypedArray(),
    colliderOffsets: colliderOffsets.toTypedArray(),
    cafes: cafes.slice(),
    muralWalls,
  };
}

/**
 * Unpack transferable road typed arrays into RoadSegmentIndex[] (including widthM).
 */
export function unpackRoads(payload: ChunkBuildPayload): RoadSegmentIndex[] {
  const count = payload.roadsWidth.length;
  const out: RoadSegmentIndex[] = new Array(count);
  const coords = payload.roadsCoords;
  const widths = payload.roadsWidth;
  const meta = payload.roadsMeta;
  const names = payload.roadNames;

  for (let i = 0; i < count; i++) {
    const c4 = i * 4;
    const m2 = i * 2;
    const nameIdx = meta[m2 + 1];
    out[i] = {
      x1: coords[c4],
      z1: coords[c4 + 1],
      x2: coords[c4 + 2],
      z2: coords[c4 + 3],
      name: nameIdx >= 0 ? (names[nameIdx] ?? '') : '',
      kind: meta[m2],
      widthM: widths[i],
    };
  }
  return out;
}

/**
 * Unpack transferable building collider buffers into BuildingCollider[].
 */
export function unpackColliders(payload: ChunkBuildPayload): BuildingCollider[] {
  const count = Math.max(0, payload.colliderOffsets.length - 1);
  const out: BuildingCollider[] = new Array(count);
  const bounds = payload.colliderBounds;
  const verts = payload.colliderVerts;
  const offsets = payload.colliderOffsets;

  for (let i = 0; i < count; i++) {
    const b4 = i * 4;
    const start = offsets[i];
    const end = offsets[i + 1];
    const flat = new Array<number>(end - start);
    for (let k = start; k < end; k++) {
      flat[k - start] = verts[k];
    }
    out[i] = {
      minX: bounds[b4],
      maxX: bounds[b4 + 1],
      minZ: bounds[b4 + 2],
      maxZ: bounds[b4 + 3],
      flat,
    };
  }
  return out;
}

/**
 * Collect every unique ArrayBuffer inside a ChunkBuildPayload for zero-copy postMessage transfer.
 */
export function collectTransferables(payload: ChunkBuildPayload): Transferable[] {
  const seen = new Set<ArrayBuffer>();
  const addBuf = (arr?: Float32Array | Uint32Array | Int32Array | null) => {
    if (!arr || arr.byteLength === 0) return;
    if (arr.buffer instanceof ArrayBuffer) {
      seen.add(arr.buffer);
    }
  };
  const addPacked = (geo: PackedGeometry | null) => {
    if (!geo) return;
    addBuf(geo.pos);
    addBuf(geo.norm);
    addBuf(geo.uv);
    addBuf(geo.col);
    addBuf(geo.idx);
  };

  for (const w of payload.walls) addPacked(w);
  addPacked(payload.roof);
  addPacked(payload.storefront);
  addPacked(payload.road);
  addPacked(payload.parkPath);
  addPacked(payload.rev);
  addPacked(payload.canalPath);
  addPacked(payload.sidewalk);
  addPacked(payload.crosswalk);
  for (const a of payload.areas) addPacked(a);
  addPacked(payload.cafeSigns);

  addBuf(payload.manholeMatrices);
  addBuf(payload.stormGrateMatrices);
  addBuf(payload.treeGrateMatrices);
  addBuf(payload.revFlexPostMatrices);

  addBuf(payload.mapleMatrices);
  addBuf(payload.mapleColors);
  addBuf(payload.coniferMatrices);
  addBuf(payload.coniferColors);
  addBuf(payload.lampMatrices);
  addBuf(payload.stairTransforms);
  addBuf(payload.cafeMatrices);
  addBuf(payload.cafeAwningColors);
  addBuf(payload.cafeWallColors);
  addBuf(payload.cafeTableMatrices);
  addBuf(payload.cafeChairMatrices);
  addBuf(payload.roadsCoords);
  addBuf(payload.roadsWidth);
  addBuf(payload.roadsMeta);
  addBuf(payload.colliderBounds);
  addBuf(payload.colliderVerts);
  addBuf(payload.colliderOffsets);

  return Array.from(seen);
}
