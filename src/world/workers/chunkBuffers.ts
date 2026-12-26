import earcut from 'earcut';
import type { CafeEntry, ChunkData, TerrainGrid } from '../types';
import type { TerrainHeightSampler } from '../terrainHeight';
import { pointInPolygonXZ, type BuildingCollider } from '../collision';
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
  /** Road asphalt ribbons (yOff = 0.08m) */
  road: PackedGeometry | null;
  /** Montreal REV bike-track ribbons (yOff = 0.16m) */
  rev: PackedGeometry | null;
  /** Raised flanking sidewalk aprons with granite curb lips & skirts (yOff = 0.20m, vertexColors) */
  sidewalk: PackedGeometry | null;
  /** Zebra crosswalk stripes at street junctions (yOff = 0.11m) */
  crosswalk: PackedGeometry | null;
  /** [park (0.06m), forest (0.075m), water (0.18m)] — always upward-facing triangles */
  areas: (PackedGeometry | null)[];
  /** World-space café signboards mapped to the compact 48-slot atlas */
  cafeSigns: PackedGeometry | null;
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

/** Elevation above terrain for the street Z-hierarchy (meters). */
export const Y_OFF_PARK = 0.06;
export const Y_OFF_FOREST = 0.075;
export const Y_OFF_ROAD = 0.08;
export const Y_OFF_CROSSWALK = 0.11;
export const Y_OFF_REV = 0.16;
export const Y_OFF_WATER = 0.18;
export const Y_OFF_SIDEWALK = 0.20;
export const CONIFER_ELEVATION_M = 48;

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

function addRoadRibbon(
  acc: GeomAcc,
  flatXZ: number[],
  halfWidth: number,
  yOffset: number,
  terrain: TerrainHeightSampler,
): void {
  const n = flatXZ.length / 2;
  if (n < 2) return;

  for (let i = 0; i < n - 1; i++) {
    const x0 = flatXZ[i * 2];
    const z0 = flatXZ[i * 2 + 1];
    const x1 = flatXZ[(i + 1) * 2];
    const z1 = flatXZ[(i + 1) * 2 + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.4) continue;

    // Right vector (-dz/len, dx/len)
    const rx = (-dz / len) * halfWidth;
    const rz = (dx / len) * halfWidth;

    const steps = Math.max(1, Math.min(16, Math.ceil(len / 12)));
    let vCursor = 0;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const ax = x0 + dx * t0;
      const az = z0 + dz * t0;
      const bx = x0 + dx * t1;
      const bz = z0 + dz * t1;

      const alx = ax - rx;
      const alz = az - rz;
      const arx = ax + rx;
      const arz = az + rz;
      const blx = bx - rx;
      const blz = bz - rz;
      const brx = bx + rx;
      const brz = bz + rz;

      const aly = terrain.getHeight(alx, alz) + yOffset;
      const ary = terrain.getHeight(arx, arz) + yOffset;
      const bly = terrain.getHeight(blx, blz) + yOffset;
      const bry = terrain.getHeight(brx, brz) + yOffset;

      const v0 = vCursor / 18;
      vCursor += len / steps;
      const v1 = vCursor / 18;

      const base = acc.pos.len / 3;
      acc.pos.push12(alx, aly, alz, arx, ary, arz, brx, bry, brz, blx, bly, blz);
      acc.norm.push12(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      acc.uv.push2(0, v0);
      acc.uv.push2(1, v0);
      acc.uv.push2(1, v1);
      acc.uv.push2(0, v1);
      acc.idx.pushQuad(base);
    }
  }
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
  startSetback: number;
  endSetback: number;
}

interface JunctionArm {
  segIdx: number;
  isStart: boolean;
  ux: number;
  uz: number;
  halfW: number;
  widthM: number;
  kind: number;
  segLen: number;
  jx: number;
  jz: number;
}

/**
 * Emit a single raised flanking sidewalk strip with granite inner curb lip,
 * outer hillside skirt, and closed end-caps so sidewalks never cross streets or float on slopes.
 */
function addFlankingSidewalkWithCurb(
  acc: GeomAcc,
  seg: RoadSubSeg,
  side: -1 | 1, // -1 = left side [-halfW - swW, -halfW], +1 = right side [+halfW, +halfW + swW]
  startDist: number,
  endDist: number,
  terrain: TerrainHeightSampler,
): void {
  const span = endDist - startDist;
  if (span < 1.0) return;

  const swWidth = 3.0;
  // Unit right vector (-uz, ux)
  const rx = -seg.uz;
  const rz = seg.ux;

  // Inner edge (curb) and outer edge offsets along right vector
  const leftOff = side === 1 ? seg.halfW : -(seg.halfW + swWidth);
  const rightOff = side === 1 ? seg.halfW + swWidth : -seg.halfW;

  const steps = Math.max(1, Math.min(16, Math.ceil(span / 12)));
  const stepLen = span / steps;

  const ax0 = seg.x0 + seg.ux * startDist;
  const az0 = seg.z0 + seg.uz * startDist;

  // Sample grid along steps
  for (let s = 0; s < steps; s++) {
    const d0 = s * stepLen;
    const d1 = (s + 1) * stepLen;
    const cx0 = ax0 + seg.ux * d0;
    const cz0 = az0 + seg.uz * d0;
    const cx1 = ax0 + seg.ux * d1;
    const cz1 = az0 + seg.uz * d1;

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

    // 1. Top sidewalk deck (1.0x vertex color, upward +Y)
    pushColoredQuad(
      acc,
      alx, yAL, alz,
      arx, yAR, arz,
      brx, yBR, brz,
      blx, yBL, blz,
      0, 1, 0,
      0, v0, 1, v1,
      1.0, 1.0, 1.0,
    );

    // 2. Vertical granite curb lip facing into the road (0.78x) + outer skirt (0.76x)
    if (side === 1) {
      // Right sidewalk: inner curb is on LEFT edge (al->bl), facing -Right (-rx, 0, -rz)
      pushColoredQuad(
        acc,
        blx, hBL + 0.06, blz,
        alx, hAL + 0.06, alz,
        alx, yAL, alz,
        blx, yBL, blz,
        -rx, 0, -rz,
        0, v0, 1, v1,
        0.78, 0.78, 0.78,
      );
      // Outer skirt is on RIGHT edge (ar->br), facing +Right (rx, 0, rz)
      pushColoredQuad(
        acc,
        arx, hAR - 0.30, arz,
        brx, hBR - 0.30, brz,
        brx, yBR, brz,
        arx, yAR, arz,
        rx, 0, rz,
        0, v0, 1, v1,
        0.76, 0.76, 0.76,
      );
    } else {
      // Left sidewalk: inner curb is on RIGHT edge (ar->br), facing +Right (rx, 0, rz)
      pushColoredQuad(
        acc,
        arx, hAR + 0.06, arz,
        brx, hBR + 0.06, brz,
        brx, yBR, brz,
        arx, yAR, arz,
        rx, 0, rz,
        0, v0, 1, v1,
        0.78, 0.78, 0.78,
      );
      // Outer skirt is on LEFT edge (al->bl), facing -Right (-rx, 0, -rz)
      pushColoredQuad(
        acc,
        blx, hBL - 0.30, blz,
        alx, hAL - 0.30, alz,
        alx, yAL, alz,
        blx, yBL, blz,
        -rx, 0, -rz,
        0, v0, 1, v1,
        0.76, 0.76, 0.76,
      );
    }

    // 3. Closed end-caps at start and end of trimmed strip
    if (s === 0) {
      pushColoredQuad(
        acc,
        alx, hAL + 0.06, alz,
        arx, hAR + 0.06, arz,
        arx, yAR, arz,
        alx, yAL, alz,
        -seg.ux, 0, -seg.uz,
        0, 0, 1, 0.2,
        0.80, 0.80, 0.80,
      );
    }
    if (s === steps - 1) {
      pushColoredQuad(
        acc,
        brx, hBR + 0.06, brz,
        blx, hBL + 0.06, blz,
        blx, yBL, blz,
        brx, yBR, brz,
        seg.ux, 0, seg.uz,
        0, 0, 1, 0.2,
        0.80, 0.80, 0.80,
      );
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
): ChunkBuildPayload {
  const key = `${data.gx}_${data.gz}`;

  const wallAccs = Array.from({ length: 6 }, () => makeAcc(true));
  const roofAcc = makeAcc(true);
  const storefrontAcc = makeAcc(false);

  const muralWalls: MuralWallCandidate[] = [];
  const colliderBounds = new FloatBuffer(256);
  const colliderVerts = new FloatBuffer(1024);
  const colliderOffsets = new Uint32Buffer(256);
  colliderOffsets.push(0);

  // Pre-collect road segments for both RoadSegmentIndex and street-facing stair clearance checks
  const roadsCoords = new FloatBuffer(512);
  const roadsWidth = new FloatBuffer(128);
  const roadsMeta = new Int32Buffer(256);
  const streetSubSegs: RoadSubSeg[] = [];
  const allRoadCheckSegs: { x0: number; z0: number; x1: number; z1: number; halfW: number }[] = [];

  const roadAcc = makeAcc(false);
  const revAcc = makeAcc(false);
  const sidewalkAcc = makeAcc(true);
  const crosswalkAcc = makeAcc(false);

  for (const [kind, widthM, nameIdx, flat] of data.r) {
    const isBike = kind === 4 || kind === 5;
    const halfW = widthM * 0.5;
    addRoadRibbon(isBike ? revAcc : roadAcc, flat, halfW, isBike ? Y_OFF_REV : Y_OFF_ROAD, terrain);

    const n = flat.length / 2;
    for (let i = 0; i < n - 1; i++) {
      const x0 = flat[i * 2];
      const z0 = flat[i * 2 + 1];
      const x1 = flat[(i + 1) * 2];
      const z1 = flat[(i + 1) * 2 + 1];

      roadsCoords.push4(x0, z0, x1, z1);
      roadsWidth.push1(widthM);
      roadsMeta.push2(kind, nameIdx);

      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len >= 0.4) {
        allRoadCheckSegs.push({ x0, z0, x1, z1, halfW });
        if (!isBike && kind <= 2) {
          streetSubSegs.push({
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
            startSetback: 0,
            endSetback: 0,
          });
        }
      }
    }
  }

  // Build junction graph for flanking sidewalk setbacks + zebra crosswalk placement
  const junctionBuckets = new Map<string, JunctionArm[]>();
  const bucketKey = (x: number, z: number) => `${Math.round(x / 1.5)}_${Math.round(z / 1.5)}`;
  for (let i = 0; i < streetSubSegs.length; i++) {
    const seg = streetSubSegs[i];
    const sk = bucketKey(seg.x0, seg.z0);
    let sList = junctionBuckets.get(sk);
    if (!sList) {
      sList = [];
      junctionBuckets.set(sk, sList);
    }
    sList.push({
      segIdx: i,
      isStart: true,
      ux: seg.ux,
      uz: seg.uz,
      halfW: seg.halfW,
      widthM: seg.widthM,
      kind: seg.kind,
      segLen: seg.len,
      jx: seg.x0,
      jz: seg.z0,
    });

    const ek = bucketKey(seg.x1, seg.z1);
    let eList = junctionBuckets.get(ek);
    if (!eList) {
      eList = [];
      junctionBuckets.set(ek, eList);
    }
    eList.push({
      segIdx: i,
      isStart: false,
      ux: -seg.ux,
      uz: -seg.uz,
      halfW: seg.halfW,
      widthM: seg.widthM,
      kind: seg.kind,
      segLen: seg.len,
      jx: seg.x1,
      jz: seg.z1,
    });
  }

  const placedCrosswalks: [number, number][] = [];
  for (const arms of junctionBuckets.values()) {
    const isJunction =
      arms.length >= 3 ||
      (arms.length === 2 && arms[0].ux * arms[1].ux + arms[0].uz * arms[1].uz > -0.75);
    if (!isJunction) continue;

    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai];
      let maxCrossHalfW = 0;
      for (let bi = 0; bi < arms.length; bi++) {
        if (ai === bi) continue;
        const other = arms[bi];
        const dot = Math.abs(arm.ux * other.ux + arm.uz * other.uz);
        if (dot < 0.85 && other.halfW > maxCrossHalfW) {
          maxCrossHalfW = other.halfW;
        }
      }
      const setback = maxCrossHalfW > 0 ? maxCrossHalfW + 0.6 : 0;
      const seg = streetSubSegs[arm.segIdx];
      if (arm.isStart) {
        if (setback > seg.startSetback) seg.startSetback = setback;
      } else {
        if (setback > seg.endSetback) seg.endSetback = setback;
      }

      // Zebra crosswalk stripes on kind 1 (arterial/collector) and kind 2 (residential) junction arms
      if ((arm.kind === 1 || arm.kind === 2) && arm.segLen >= setback + 4.5) {
        const dCenter = setback + 1.4;
        const cwX = arm.jx + arm.ux * dCenter;
        const cwZ = arm.jz + arm.uz * dCenter;
        let tooClose = false;
        for (let k = 0; k < placedCrosswalks.length; k++) {
          const dx = placedCrosswalks[k][0] - cwX;
          const dz = placedCrosswalks[k][1] - cwZ;
          if (dx * dx + dz * dz < 9.0) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) {
          placedCrosswalks.push([cwX, cwZ]);
          const bandHalfL = 1.3; // 2.6m deep band
          const spanW = Math.max(2.4, arm.widthM - 1.2);
          const nStripes = Math.max(2, Math.floor(spanW / 1.0));
          const latStart = -((nStripes - 1) * 1.0) * 0.5;
          const rx = -arm.uz;
          const rz = arm.ux;

          for (let si = 0; si < nStripes; si++) {
            const lat = latStart + si * 1.0;
            const sL = lat - 0.25;
            const sR = lat + 0.25;

            const p0x = cwX - arm.ux * bandHalfL + rx * sL;
            const p0z = cwZ - arm.uz * bandHalfL + rz * sL;
            const p1x = cwX - arm.ux * bandHalfL + rx * sR;
            const p1z = cwZ - arm.uz * bandHalfL + rz * sR;
            const p2x = cwX + arm.ux * bandHalfL + rx * sR;
            const p2z = cwZ + arm.uz * bandHalfL + rz * sR;
            const p3x = cwX + arm.ux * bandHalfL + rx * sL;
            const p3z = cwZ + arm.uz * bandHalfL + rz * sL;

            const y0 = terrain.getHeight(p0x, p0z) + Y_OFF_CROSSWALK;
            const y1 = terrain.getHeight(p1x, p1z) + Y_OFF_CROSSWALK;
            const y2 = terrain.getHeight(p2x, p2z) + Y_OFF_CROSSWALK;
            const y3 = terrain.getHeight(p3x, p3z) + Y_OFF_CROSSWALK;

            const base = crosswalkAcc.pos.len / 3;
            crosswalkAcc.pos.push12(p0x, y0, p0z, p1x, y1, p1z, p2x, y2, p2z, p3x, y3, p3z);
            crosswalkAcc.norm.push12(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
            crosswalkAcc.uv.push2(0, 0);
            crosswalkAcc.uv.push2(1, 0);
            crosswalkAcc.uv.push2(1, 1);
            crosswalkAcc.uv.push2(0, 1);
            crosswalkAcc.idx.pushQuad(base);
          }
        }
      }
    }
  }

  // Emit raised flanking sidewalks with granite curb lips & hillside skirts
  for (let i = 0; i < streetSubSegs.length; i++) {
    const seg = streetSubSegs[i];
    const startD = seg.startSetback;
    const endD = seg.len - seg.endSetback;
    if (endD - startD < 1.0) continue;
    addFlankingSidewalkWithCurb(sidewalkAcc, seg, -1, startD, endD, terrain);
    addFlankingSidewalkWithCurb(sidewalkAcc, seg, 1, startD, endD, terrain);
  }

  // 1. Batched Multi-Tier Overture Buildings + Merged Vertex-Colored Roofs + Plateau Exterior Stairs
  const stairTransforms = new FloatBuffer(128);
  const MAX_STAIRS_PER_CHUNK = 72;

  for (const [minH, maxH, matCode, roofCode, colorHex, rawFlat] of data.b) {
    const nPts = rawFlat.length / 2;
    if (nPts < 3 || maxH <= minH + 0.5) continue;

    let flat = rawFlat;
    const area = signedAreaXZ(flat);
    if (Math.abs(area) < 4) continue;
    if (area > 0) {
      const rev: number[] = new Array(rawFlat.length);
      for (let i = 0; i < nPts; i++) {
        rev[i * 2] = rawFlat[(nPts - 1 - i) * 2];
        rev[i * 2 + 1] = rawFlat[(nPts - 1 - i) * 2 + 1];
      }
      flat = rev;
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

    // Ground-level buildings form solid physical walls (overhead skybridges/setbacks with minH > 2.5m stay passable)
    if (minH <= 2.5) {
      colliderBounds.push4(minX, maxX, minZ, maxZ);
      colliderVerts.pushSlice(flat);
      colliderOffsets.push(colliderVerts.len);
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
      stairTransforms.len / 4 < MAX_STAIRS_PER_CHUNK &&
      minH <= 0.2 &&
      !hasStorefront &&
      cz < -650 &&
      maxH >= 6 &&
      maxH <= 14 &&
      (mIdx === 0 || mIdx === 4 || mIdx === 1) &&
      hHash > 0.32;
    let placedStairForBuilding = false;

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

      if (
        muralWalls.length < 6 &&
        minH <= 0.2 &&
        edgeLen >= 10 &&
        edgeLen <= 30 &&
        maxH >= 10 &&
        maxH <= 30 &&
        mIdx !== 2 &&
        mIdx !== 5
      ) {
        muralWalls.push({
          x: midX,
          y: maxY,
          z: midZ,
          nx,
          nz,
          width: edgeLen,
          height: maxH,
        });
      }

      // Plateau / Mile End wrought-iron exterior staircase placement on street-facing residential fronts
      if (stairEligible && !placedStairForBuilding && edgeLen >= 6.5 && edgeLen <= 22) {
        let bestRoadDistSq = 19 * 19;
        let facesRoad = false;
        let hasClearance = true;
        for (let rIdx = 0; rIdx < allRoadCheckSegs.length; rIdx++) {
          const rs = allRoadCheckSegs[rIdx];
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
        if (facesRoad && hasClearance) {
          const sx = midX + nx * 0.04;
          const sz = midZ + nz * 0.04;
          const sy = terrain.getHeight(sx, sz) + 0.16;
          const rotY = Math.atan2(nx, nz);
          stairTransforms.push4(sx, sy, sz, rotY);
          placedStairForBuilding = true;
        }
      }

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

  // 3. Parks, Mount Royal Woods & Canal Water Overlays (always upward-facing (i, i+2, i+1))
  const areaAccs = [makeAcc(false), makeAcc(false), makeAcc(false)];
  for (const [kind, flat] of data.a) {
    const nPts = flat.length / 2;
    if (nPts < 3 || kind < 0 || kind > 2) continue;
    const tris = earcut(flat, undefined, 2);
    if (tris.length < 3) continue;
    const acc = areaAccs[kind];
    const base = acc.pos.len / 3;
    const yOff = kind === 2 ? Y_OFF_WATER : kind === 1 ? Y_OFF_FOREST : Y_OFF_PARK;

    for (let i = 0; i < nPts; i++) {
      const ax = flat[i * 2];
      const az = flat[i * 2 + 1];
      acc.pos.push3(ax, terrain.getHeight(ax, az) + yOff, az);
      acc.norm.push3(0, 1, 0);
      acc.uv.push2(ax * 0.02, az * 0.02);
    }
    for (let i = 0; i < tris.length; i += 3) {
      acc.idx.push3(base + tris[i], base + tris[i + 2], base + tris[i + 1]);
    }
  }

  // 4. Multi-Species Montreal Trees: Avenue Maples (ty <= 48m) vs Mount Royal Conifers (ty > 48m)
  const treeCount = Math.floor(data.t.length / 2);
  const mapleMatrices = new FloatBuffer(Math.max(16, treeCount * 16));
  const mapleColors = new FloatBuffer(Math.max(12, treeCount * 3));
  const coniferMatrices = new FloatBuffer(Math.max(16, treeCount * 8));
  const coniferColors = new FloatBuffer(Math.max(12, treeCount * 2));

  for (let i = 0; i < treeCount; i++) {
    const tx = data.t[i * 2];
    const tz = data.t[i * 2 + 1];
    const ty = terrain.getHeight(tx, tz);
    const hash = Math.abs(Math.sin(tx * 0.137 + tz * 0.293));
    const hash2 = Math.abs(Math.sin(tx * 0.419 - tz * 0.173));
    const scale = 0.72 + hash * 0.58;
    const sy = scale * (0.9 + ((hash * 7) % 1) * 0.24);
    const rotY = hash * Math.PI * 2;
    const groundY = ty - 0.12;

    if (ty > CONIFER_ELEVATION_M) {
      coniferMatrices.pushMatrixTRS(tx, groundY, tz, rotY, scale, sy, scale);
      const palIdx = Math.floor(hash2 * CONIFER_PALETTE_LINEAR.length) % CONIFER_PALETTE_LINEAR.length;
      const [cr, cg, cb] = CONIFER_PALETTE_LINEAR[palIdx];
      coniferColors.push3(cr, cg, cb);
    } else {
      mapleMatrices.pushMatrixTRS(tx, groundY, tz, rotY, scale, sy, scale);
      // ~14% subtle warm sugar-maple amber accent, rest lush Montreal emerald/chartreuse
      const palIdx =
        hash2 > 0.86
          ? MAPLE_PALETTE_LINEAR.length - 1
          : Math.floor(hash2 * (MAPLE_PALETTE_LINEAR.length - 1)) % (MAPLE_PALETTE_LINEAR.length - 1);
      const [mr, mg, mb] = MAPLE_PALETTE_LINEAR[palIdx];
      mapleColors.push3(mr, mg, mb);
    }
  }

  // 5. Sidewalk Streetlamps
  const lamps = data.l ?? [];
  const lampCount = Math.floor(lamps.length / 2);
  const lampMatrices = new FloatBuffer(Math.max(16, lampCount * 16));
  for (let i = 0; i < lampCount; i++) {
    const lx = lamps[i * 2];
    const lz = lamps[i * 2 + 1];
    const ly = terrain.getHeight(lx, lz) + 0.18;
    lampMatrices.pushMatrixTRS(lx, ly, lz, 0, 1, 1, 1);
  }

  // 6. Batched Real Named Montreal Café Pavilions (up to 48 cafés in 1 compact 2x24 atlas!)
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
    const tOffsets = [-1.3, 1.3];
    for (let ti = 0; ti < 2; ti++) {
      const lx = tOffsets[ti];
      const tp = placeLocal(lx, 1.55);
      const ty = terrain.getHeight(tp.wx, tp.wz) + Y_OFF_SIDEWALK;
      cafeTableMatrices.pushMatrixTRS(tp.wx, ty, tp.wz, rotY, 1, 1, 1);

      for (let ci = 0; ci < 2; ci++) {
        const cp = placeLocal(lx + (ci === 0 ? -0.58 : 0.58), 1.55);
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
    rev: packAcc(revAcc),
    sidewalk: packAcc(sidewalkAcc),
    crosswalk: packAcc(crosswalkAcc),
    areas: areaAccs.map(packAcc),
    cafeSigns: packAcc(signAcc),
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
  addPacked(payload.rev);
  addPacked(payload.sidewalk);
  addPacked(payload.crosswalk);
  for (const a of payload.areas) addPacked(a);
  addPacked(payload.cafeSigns);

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
