/**
 * Photorealistic Montreal Sugar Maples (Acer saccharum) and Mount Royal
 * Eastern White Pines (Pinus strobus) built on instanced organic branching
 * geometry and custom foliage shaders.
 *
 * Strictly <= 4 InstancedMesh draw calls per chunk:
 * `mapleTrunk`, `mapleCanopy`, `pineTrunk`, `pineCanopy`.
 *
 * Credits & Licenses:
 * - Organic tree branching, 9-ray volumetric crown sky-AO, bent leaf-spray cards,
 *   coverage-preserving manual mipmaps (`leafSheet`), wrapped diffuse + subsurface
 *   backlit translucency lighting (`greenLight`), tilt-normal perturbation, edge-on
 *   card grazing fade, gust-wave wind sway, and GPU rank-based distance card thinning
 *   ported/adapted from `boris-bikes` (`src/green/grow.js`, `src/green/mat.js`,
 *   `src/green/forest.js` — MIT License, terminum-labs).
 * - 2K scanned PBR bark maps (`bark_brown_02`, `pine_bark`) from Poly Haven
 *   (CC0 1.0 Public Domain).
 */
import * as THREE from 'three';
import type { WorldSeason } from './types';

export interface RealisticTreeAssets {
  mapleTrunkGeo: THREE.BufferGeometry;
  mapleCanopyGeo: THREE.BufferGeometry;
  pineTrunkGeo: THREE.BufferGeometry;
  pineCanopyGeo: THREE.BufferGeometry;
  mapleTrunkMat: THREE.MeshStandardMaterial;
  mapleCanopyMat: THREE.MeshStandardMaterial;
  mapleDepthMat: THREE.MeshDepthMaterial;
  pineTrunkMat: THREE.MeshStandardMaterial;
  pineCanopyMat: THREE.MeshStandardMaterial;
  pineDepthMat: THREE.MeshDepthMaterial;
  updateMood: (
    snowFactor: number,
    isNight: boolean,
    isGolden?: boolean,
    isRain?: boolean,
    season?: WorldSeason,
  ) => void;
  dispose: () => void;
}

const TAU = Math.PI * 2;
const LEAF_ALPHA_TEST = 0.42;

// ============================================================================
// DETERMINISTIC HASH, VECTOR & 3D NOISE MATH (adapted from boris-bikes grow.js)
// ============================================================================

type Vec3 = [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2(a: number, b: number): number {
  let x = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function vAdd(a: Vec3, b: Vec3, k = 1): Vec3 {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vLen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vUnit(a: Vec3): Vec3 {
  const l = vLen(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

function cell3(x: number, y: number, z: number): number {
  return hash2(x * 157 + z * 9973, y * 113 + 7);
}

function noise3(x: number, y: number, z: number): number {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const Z = Math.floor(z);
  const a = ease(x - X);
  const b = ease(y - Y);
  const c = ease(z - Z);
  const q = (i: number, j: number) =>
    lerp(cell3(X, Y + i, Z + j), cell3(X + 1, Y + i, Z + j), a);
  return lerp(lerp(q(0, 0), q(1, 0), b), lerp(q(0, 1), q(1, 1), b), c);
}

function makeRng(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ============================================================================
// 1. VOLUMETRIC 9-RAY SKY AO & ORGANIC BRANCH/CANOPY BUILDERS (boris grow.js)
// ============================================================================

interface WoodGeoAcc {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  meta: number[]; // [rank, sky, sway, 0]
  idx: number[];
}

interface CanopyGeoAcc {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  center: number[]; // card pivot center for distance LOD collapse/scale & flutter
  meta: number[]; // [rank, sky, sway, flutter]
  idx: number[];
}

interface PendingCard {
  at: Vec3;
  dir: Vec3;
  face: Vec3;
  size: number;
  wide: number;
  mid: Vec3;
  clusterCenter: Vec3;
  tile: number;
  rank: number;
  seedKey: number;
}

/**
 * 9-ray volumetric sky occlusion grid over the crown (ported from boris-bikes grow.js `shade`).
 * Counts leaf area blocking upward & lateral sky rays so deep inner foliage and interior
 * branches fall naturally into dappled shade while the outer crown catches full skylight.
 */
function buildVolumetricSkyAO(
  cards: readonly PendingCard[],
  thick: number,
  cellSize = 0.65,
): (p: Vec3) => number {
  const grid = new Map<number, number>();
  const key = (x: number, y: number, z: number) =>
    (Math.floor(x / cellSize) + 64) * 16384 +
    (Math.floor(y / cellSize) + 16) * 128 +
    (Math.floor(z / cellSize) + 64);

  for (const c of cards) {
    const k = key(c.mid[0], c.mid[1], c.mid[2]);
    grid.set(k, (grid.get(k) || 0) + c.size * c.size * c.wide);
  }

  const rays: readonly [number, number, number, number][] = [
    [0, 1, 0, 1.25],
    [0.7, 0.7, 0, 0.9],
    [-0.7, 0.7, 0, 0.9],
    [0, 0.7, 0.7, 0.9],
    [0, 0.7, -0.7, 0.9],
    [1, 0.14, 0, 0.55],
    [-1, 0.14, 0, 0.55],
    [0, 0.14, 1, 0.55],
    [0, 0.14, -1, 0.55],
  ];

  return (p: Vec3) => {
    let s = 0;
    let w = 0;
    for (let r = 0; r < rays.length; r++) {
      const [rx, ry, rz, rw] = rays[r];
      let occ = 0;
      for (let i = 1; i <= 6; i++) {
        occ += grid.get(key(p[0] + rx * i * cellSize, p[1] + ry * i * cellSize, p[2] + rz * i * cellSize)) || 0;
      }
      s += rw * Math.exp(-occ * thick);
      w += rw;
    }
    return s / w;
  };
}

/**
 * Append a smooth tapered bark tube with optional sculptural root-buttress / knob shaping
 * and volumetric sky AO + damp base coloring (adapted from boris-bikes grow.js `tube`).
 */
function appendOrganicBarkTube(
  acc: WoodGeoAcc,
  pts: readonly Vec3[],
  rad: readonly number[],
  opts: {
    seg: number;
    tile: number;
    round?: boolean;
    off?: number;
    rank?: number;
    shape?: (angle: number, p: Vec3, r: number, dir: Vec3) => number;
    tint: (p: Vec3, r: number) => [number, number, number, number];
    sway: (p: Vec3) => number;
  },
): void {
  const n = pts.length;
  if (n < 2) return;
  const seg = opts.seg;
  const tile = opts.tile;
  const rank = opts.rank ?? 0;

  let fx: Vec3 = [1, 0, 0];
  let arc = 0;
  let last = -1;

  for (let i = 0; i < n; i++) {
    const d = vUnit(vSub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    // Keep parallel-transport frame non-degenerate when tangent aligns with +X
    if (Math.abs(vDot(fx, d)) > 0.94) {
      fx = [0, 0, 1];
    }
    fx = vUnit(vAdd(fx, d, -vDot(fx, d)));
    const fy = vCross(d, fx);
    if (i > 0) arc += vLen(vSub(pts[i], pts[i - 1]));

    const span = opts.round
      ? Math.max(1, Math.round((rad[0] * TAU) / tile))
      : (rad[i] * TAU) / tile;
    const baseVert = acc.pos.length / 3;
    const ring: Vec3[] = [];
    const radii: number[] = [];

    for (let s = 0; s <= seg; s++) {
      const a = ((s % seg) / seg) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dir: Vec3 = [fx[0] * ca + fy[0] * sa, fx[1] * ca + fy[1] * sa, fx[2] * ca + fy[2] * sa];
      ring.push(dir);
      radii.push(opts.shape ? opts.shape(a, pts[i], rad[i], dir) : rad[i]);
    }

    const segDist = i > 0 ? vLen(vSub(pts[i], pts[i - 1])) || 1 : 1;
    const slope = i > 0 ? (rad[i - 1] - rad[i]) / segDist : 0;

    for (let s = 0; s <= seg; s++) {
      const p = vAdd(pts[i], ring[s], radii[s]);
      const rNext = radii[(s + 1) % seg];
      const rPrev = radii[(s + seg - 1) % seg];
      const dr = (rNext - rPrev) / (((2 * TAU) / seg) * (radii[s] || 1));
      const tang = vCross(d, ring[s]);
      const N = vUnit(vAdd(vAdd(ring[s], tang, -dr), d, clamp(slope, -0.8, 0.8)));
      const u = opts.round
        ? (s / seg) * span
        : (1 - Math.abs((s / seg) * 2 - 1)) * span;
      const vCoord = arc / tile + (opts.off ?? 0);
      const [tr, tg, tb, sky] = opts.tint(p, rad[i]);
      const sw = opts.sway(p);

      acc.pos.push(p[0], p[1], p[2]);
      acc.norm.push(N[0], N[1], N[2]);
      acc.uv.push(u, vCoord);
      acc.col.push(tr, tg, tb);
      acc.meta.push(rank, sky, sw, 0);
    }

    if (last >= 0) {
      for (let s = 0; s < seg; s++) {
        acc.idx.push(
          last + s,
          last + s + 1,
          baseVert + s,
          last + s + 1,
          baseVert + s + 1,
          baseVert + s,
        );
      }
    }
    last = baseVert;
  }
}

/**
 * Append a bent 4-vertex (2-triangle) leaf-spray card into a 2x2 botanical atlas
 * (UV convention: flipY = false, so top of image v=0 is outer spray tip and bottom v=1 is twig base).
 */
function appendSprayCard(
  acc: CanopyGeoAcc,
  at: Vec3,
  dir: Vec3,
  face: Vec3,
  size: number,
  opts: {
    tile: number; // 0..3 in 2x2 atlas
    wide: number;
    n: Vec3;
    tint: Vec3;
    sky: number;
    sway: number;
    rank: number;
    bendA: number;
    bendB: number;
    mirror: boolean;
    flutter?: number;
  },
): void {
  const d = vUnit(dir);
  let side = vCross(d, face);
  if (vLen(side) < 1e-4) {
    side = vCross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  }
  side = vUnit(side);
  const w = (size * opts.wide) * 0.5;
  const mid = vAdd(at, d, size * 0.5);
  const end = vAdd(at, d, size);

  const tx = opts.tile % 2;
  const ty = Math.floor(opts.tile / 2);
  const pad = 0.004;
  let u0 = tx * 0.5 + pad;
  let u1 = (tx + 1) * 0.5 - pad;
  const vTop = ty * 0.5 + pad; // spray tip (top of texture with flipY=false)
  const vLow = (ty + 1) * 0.5 - pad; // twig base (bottom of texture with flipY=false)
  if (opts.mirror) {
    const tmp = u0;
    u0 = u1;
    u1 = tmp;
  }

  const base = acc.pos.length / 3;
  const n = opts.n;
  const t = opts.tint;
  const fl = opts.flutter ?? 1.0;

  const pushVert = (p: Vec3, u: number, v: number, flutter: number) => {
    acc.pos.push(p[0], p[1], p[2]);
    acc.norm.push(n[0], n[1], n[2]);
    acc.uv.push(u, v);
    acc.col.push(t[0], t[1], t[2]);
    acc.center.push(mid[0], mid[1], mid[2]);
    acc.meta.push(opts.rank, opts.sky, opts.sway, flutter);
  };

  // Base vertices stay anchored to the twig (flutter = 0); tip vertices droop/twist & flutter
  pushVert(vAdd(at, side, -w), u0, vLow, 0);
  pushVert(vAdd(at, side, w), u1, vLow, 0);
  pushVert(vAdd(vAdd(end, side, w), face, opts.bendA), u1, vTop, fl);
  pushVert(vAdd(vAdd(end, side, -w), face, opts.bendB), u0, vTop, fl);

  acc.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function resampleCatmullRom(P: readonly Vec3[], R0: readonly number[], segments: number): [Vec3[], number[]] {
  const curve = new THREE.CatmullRomCurve3(
    P.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    false,
    'centripetal',
  );
  const outP: Vec3[] = [];
  const outR: number[] = [];
  const m = P.length - 1;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const q = curve.getPoint(t);
    const j = Math.min(m - 1, Math.floor(t * m));
    const f = t * m - j;
    outP.push([q.x, q.y, q.z]);
    outR.push(lerp(R0[j], R0[j + 1], f));
  }
  return [outP, outR];
}

function finalizeWoodGeometry(acc: WoodGeoAcc): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  geo.setAttribute('aTreeMeta', new THREE.Float32BufferAttribute(acc.meta, 4));
  geo.setIndex(acc.idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function finalizeCanopyGeometry(acc: CanopyGeoAcc): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  geo.setAttribute('aCardCenter', new THREE.Float32BufferAttribute(acc.center, 3));
  geo.setAttribute('aTreeMeta', new THREE.Float32BufferAttribute(acc.meta, 4));
  geo.setIndex(acc.idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 2. SUGAR MAPLE (ACER SACCHARUM) ORGANIC TREE GENERATOR (boris grow.js port)
// ============================================================================

function buildSugarMapleGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
} {
  const seed = 29;
  const S = seed * 101;
  const H = (i: number, j: number) => hash2(i + S, j);

  // Sugar Maple recipe calibrated to Montreal chunkBuffers scale (height ~8.6m at scale=1.0, ~470 tris total!)
  const height = 8.6;
  const girth = 0.25;
  const stemMin = 2.25;
  const stemMax = 3.35;
  const clearY = 2.55; // clean head & bike clearance below lower maple boughs
  const lean = 0.055;
  const knob = 0.56;
  const droop = 0.30;
  const gap = 0.20;
  const numLimbs = 5;
  const numBoughs = 13;
  const clumpsPerBough = 3;
  const spread = 1.12;
  const cardSize = 1.48;
  const crown = { y: 5.55, r: 2.75, up: 3.05, down: 2.75 };

  // Branch skeleton graph
  const X: Vec3[] = [];
  const parent: number[] = [];
  const kids: number[][] = [];
  const load: number[] = [];
  const distFromRoot: number[] = [];

  const addNode = (p: Vec3, u: number): number => {
    X.push(p);
    parent.push(u);
    kids.push([]);
    load.push(0);
    distFromRoot.push(u < 0 ? 0 : distFromRoot[u] + vLen(vSub(p, X[u])));
    if (u >= 0) kids[u].push(X.length - 1);
    return X.length - 1;
  };

  const dirAt = (i: number): Vec3 => (parent[i] < 0 ? [0, 1, 0] : vUnit(vSub(X[i], X[parent[i]])));

  const growLimb = (
    from: number,
    to: Vec3,
    step: number,
    lift: number,
    bend: number,
    wob: number,
    sKey: number,
  ): number => {
    const a = X[from];
    const d = vLen(vSub(to, a));
    const dir = vUnit(vSub(to, a));
    const d0 = dirAt(from);
    const c1 = vAdd(
      a,
      vUnit(vAdd([d0[0] * (1 - bend), d0[1] * (1 - bend), d0[2] * (1 - bend)], dir, bend)),
      d * 0.38,
    );
    const c2 = vAdd(vAdd(to, dir, -d * 0.3), [0, d * lift, 0]);
    const steps = Math.max(2, Math.round(d / step));
    let at = from;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const q: Vec3 = [0, 1, 2].map(
        (k) =>
          u * u * u * a[k] +
          3 * u * u * t * c1[k] +
          3 * u * t * t * c2[k] +
          t * t * t * to[k] +
          (i < steps ? (H(sKey, i * 3 + k) - 0.5) * wob * Math.min(0.32, d * 0.1) : 0),
      ) as Vec3;
      at = addNode(q, at);
    }
    return at;
  };

  // 1. Tapered slightly leaning trunk buried to y = -0.40m (never floats on Mount Royal slopes!)
  const lx = (H(1, 1) - 0.5) * lean * 2;
  const lz = (H(2, 1) - 0.5) * lean * 2;
  let at = addNode([0, -0.40, 0], -1);
  let firstFork = -1;
  let wx = 0;
  let wz = 0;
  const trunkStep = 0.42;
  for (let y = 0.25; y < stemMax; y += trunkStep) {
    wx += (H(at, 2) - 0.5) * lean * 0.42;
    wz += (H(at, 3) - 0.5) * lean * 0.42;
    at = addNode([lx * y + wx, y, lz * y + wz], at);
    if (firstFork < 0 && y >= stemMin) firstFork = at;
  }
  if (firstFork < 0) firstFork = at;
  const forkNode = at;

  const mid: Vec3 = [lx * crown.y, crown.y, lz * crown.y];
  const shell = (d: Vec3, k: number): Vec3 => {
    const l = 0.82 + 0.38 * noise3(d[0] * 1.6 + (S % 53), d[1] * 1.6 + 5, d[2] * 1.6 + 3);
    return [
      mid[0] + d[0] * crown.r * k * l,
      mid[1] + d[1] * (d[1] > 0 ? crown.up : crown.down) * k * (0.52 + l * 0.48),
      mid[2] + d[2] * crown.r * k * l,
    ];
  };

  // 2. Five ascending primary limbs leaving the trunk steeply in a classic Sugar Maple vase fork
  let reachStart = X.length;
  for (let i = 0; i < numLimbs; i++) {
    const a = (i / numLimbs) * TAU + (H(i, 60) - 0.5) * 0.55;
    const y0 = lerp(stemMin, stemMax, i / Math.max(1, numLimbs - 1));
    let from = forkNode;
    while (parent[from] > 0 && X[parent[from]][1] >= y0) from = parent[from];
    const k = lerp(0.42, 0.64, H(i, 61));
    const target: Vec3 = [
      mid[0] + Math.cos(a) * crown.r * k,
      crown.y + crown.up * lerp(0.14, 0.60, H(i, 62)),
      mid[2] + Math.sin(a) * crown.r * k,
    ];
    const p0 = X[from];
    const d = vLen(vSub(target, p0));
    const out: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    const c1 = vAdd(vAdd(p0, [0, 1, 0], d * 0.30), out, d * 0.18);
    const c2 = vAdd(vAdd(target, [0, -1, 0], d * 0.28), out, -d * 0.04);
    const nSeg = Math.max(3, Math.round(d / 0.85));
    let q = from;
    for (let m = 1; m <= nSeg; m++) {
      const t = m / nSeg;
      const u = 1 - t;
      const pt: Vec3 = [0, 1, 2].map(
        (e) =>
          u * u * u * p0[e] +
          3 * u * u * t * c1[e] +
          3 * u * t * t * c2[e] +
          t * t * t * target[e] +
          (H(i * 50 + m, 63 + e) - 0.5) * 0.28 * Math.min(1, m / 2),
      ) as Vec3;
      q = addNode(pt, q);
      if (m === 1) reachStart = Math.min(reachStart, q);
    }
  }

  // 3. Secondary boughs reaching out toward 16 golden-angle crown lobes
  interface Bough {
    p: Vec3;
    i: number;
    s: number;
    node: number;
  }
  const boughs: Bough[] = [];
  for (let i = 0; i < numBoughs; i++) {
    const y = 1 - ((i + 0.5) / numBoughs) * 1.56;
    const q = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.39996 + H(i, 5) * 0.7;
    const k = lerp(0.56, 0.88, Math.sqrt(H(i, 6)));
    const p = shell([Math.cos(a) * q, y, Math.sin(a) * q], k);
    p[1] = Math.max(p[1], clearY + spread * 0.72 + H(i, 7) * 0.4);
    boughs.push({ p, i, s: spread * (0.78 + H(i, 8) * 0.42), node: 0 });
  }
  boughs.sort((a, b) => vLen(vSub(a.p, X[forkNode])) - vLen(vSub(b.p, X[forkNode])));

  const reachNearest = (
    target: Vec3,
    lo: number,
    turnCost: number,
    downCost: number,
    lift: number,
    bend: number,
    wob: number,
    step: number,
    sKey: number,
  ): number => {
    let best = lo;
    let bestCost = 1e9;
    for (let i = lo; i < X.length; i++) {
      const v = vSub(target, X[i]);
      const d = vLen(v);
      if (d < 0.35) continue;
      const e = dirAt(i);
      const turn = 1 - vDot(e, v) / d;
      const cost =
        d * (1 + turn * turnCost) +
        distFromRoot[i] * 0.18 +
        kids[i].length * 0.28 +
        (v[1] < 0 ? -v[1] * downCost : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    return growLimb(best, target, step, lift, bend, wob, sKey);
  };

  for (const b of boughs) {
    b.node = reachNearest(b.p, reachStart, 0.7, 0.25, 0.14, 0.42, 0.9, 0.85, 300 + b.i * 7);
  }

  // 4. Tertiary branch tips (leaf-clump centers) with organic sky gaps
  interface ClumpTip {
    p: Vec3;
    bough: Bough;
    id: number;
    node: number;
  }
  const tips: ClumpTip[] = [];
  for (const b of boughs) {
    for (let j = 0; j < clumpsPerBough; j++) {
      const id = b.i * 31 + j;
      const a = j * 2.39996 + H(id, 9) * 1.3;
      const y = lerp(-0.5, 0.95, H(id, 10));
      const w = Math.sqrt(Math.max(0.05, 1 - y * y * 0.75));
      const k = b.s * lerp(0.55, 1.04, H(id, 12));
      const p: Vec3 = [
        b.p[0] + Math.cos(a) * w * k,
        b.p[1] + y * k * 0.72 - w * k * droop * 0.45,
        b.p[2] + Math.sin(a) * w * k,
      ];
      if (p[1] < clearY + 0.35) continue;
      if (noise3(p[0] * 0.65 + S, p[1] * 0.65, p[2] * 0.65 + 7) < gap) continue;
      tips.push({ p, bough: b, id, node: 0 });
    }
  }

  for (const t of tips) {
    t.node = reachNearest(t.p, firstFork, 0.6, 0.55, 0.05, 0.42, 1.1, 0.78, 9000 + t.id * 5);
  }
  for (const t of tips) {
    for (let i = t.node; i >= 0; i = parent[i]) load[i]++;
  }

  // 5. Pipe-model radius tapering (so every limb tapers organically to slender tips, zero stumps!)
  const endLen = new Float32Array(X.length);
  for (let i = X.length - 1; i > 0; i--) {
    if (load[i]) {
      endLen[parent[i]] = Math.max(endLen[parent[i]], endLen[i] + vLen(vSub(X[i], X[parent[i]])));
    }
  }
  const mainChild = (i: number): number => {
    let best = -1;
    let bestE = -1;
    for (const q of kids[i]) {
      if (load[q]) {
        const l = endLen[q] + vLen(vSub(X[q], X[i]));
        if (l > bestE) {
          bestE = l;
          best = q;
        }
      }
    }
    return best;
  };

  const totalLoad = load[0] || 1;
  const rad = load.map((l) => Math.max(0.013, girth * Math.pow(Math.max(l, 0.25) / totalLoad, 0.46)));
  for (let i = 0; i < X.length; i++) {
    const m = mainChild(i);
    if (m < 0) {
      if (load[i] < 2) rad[i] = 0.012;
      continue;
    }
    if (i > forkNode) rad[i] = Math.min(rad[i], 0.012 + endLen[i] * 0.044);
    rad[m] = clamp(rad[m], rad[i] * (i < forkNode ? 0.96 : 0.84), rad[i] * 0.98);
  }

  // Smooth branch kinks via 2 Laplacian passes above the main fork
  for (let pass = 0; pass < 2; pass++) {
    const Y = X.map((p, i) => {
      if (i <= forkNode) return p;
      const m = mainChild(i);
      if (m < 0) return p;
      return [0, 1, 2].map((k) => (p[k] * 2 + X[parent[i]][k] + X[m][k]) * 0.25) as Vec3;
    });
    for (let i = 0; i < X.length; i++) X[i] = Y[i];
  }

  // 6. Generate layered Sugar Maple leaf-spray cards anchored around branch tips
  const pendingCards: PendingCard[] = [];
  const cardsByBough = new Map<number, PendingCard[]>();

  for (const t of tips) {
    const P = X[t.node];
    const out = vUnit(vAdd(vSub(P, t.bough.p), vUnit(vSub(P, mid)), 1.15));
    const nShoots = 4;
    for (let j = 0; j < nShoots; j++) {
      // Lean ~110 overlapping larger spray cards (~220 canopy tris) keeping lush maple crown volume!
      if (j === 3 && H(t.id, 19) < 0.35) continue;
      const a = H(t.id * 7 + j, 20) * TAU;
      const d = vUnit(
        vAdd(
          vAdd(out, [Math.cos(a), H(t.id * 7 + j, 21) * 0.9 - 0.3, Math.sin(a)], 1.05),
          [0, 1, 0],
          0.12 - droop * 0.45,
        ),
      );
      const L = cardSize * lerp(0.45, 0.82, H(t.id * 7 + j, 22));

      const k = t.id * 97 + j * 13;
      const origin = vAdd(P, d, L * 0.18);
      const sVec = vUnit(vCross(d, [0, 1, 0]));
      const spreadAng = (j & 1 ? 1 : -1) * lerp(0.25, 0.85, H(k, 23));
      const dir = vUnit(
        vAdd(
          vAdd(
            [d[0] * Math.cos(spreadAng), d[1] * Math.cos(spreadAng), d[2] * Math.cos(spreadAng)],
            sVec,
            Math.sin(spreadAng),
          ),
          [H(k, 24) - 0.5, H(k, 25) - 0.45 - droop * 0.72, H(k, 26) - 0.5],
          0.68,
        ),
      );
      const face = vUnit(
        vAdd([H(k, 27) * 2 - 1, 0.34 + H(k, 36) * 0.5, H(k, 28) * 2 - 1], out, 0.85),
      );
      const z = cardSize * lerp(0.84, 1.24, H(k, 29));
      const cardMid = vAdd(origin, dir, z * 0.5);
      const card: PendingCard = {
        at: origin,
        dir,
        face,
        size: z,
        wide: lerp(0.92, 1.12, H(k, 37)),
        mid: cardMid,
        clusterCenter: t.bough.p,
        tile: Math.floor(H(k, 33) * 4) & 3,
        rank: 0,
        seedKey: k,
      };
      pendingCards.push(card);
      let list = cardsByBough.get(t.bough.i);
      if (!list) {
        list = [];
        cardsByBough.set(t.bough.i, list);
      }
      list.push(card);
    }
  }

  // Stratify LOD rank per bough so distant thinned trees preserve every crown lobe evenly!
  for (const list of cardsByBough.values()) {
    list.sort((a, b) => vLen(vSub(b.mid, mid)) - vLen(vSub(a.mid, mid)));
    const len = list.length;
    for (let i = 0; i < len; i++) {
      const baseRank = (i + H(list[i].seedKey, 41) * 0.65) / Math.max(1, len);
      list[i].rank = clamp(baseRank, 0.01, 0.99);
    }
  }

  // 7. Compute 9-ray volumetric sky AO across the entire Sugar Maple crown
  const skyAt = buildVolumetricSkyAO(pendingCards, 0.24, 0.62);
  const swayAt = (p: Vec3) =>
    clamp((p[1] / height) * 0.55 + (Math.hypot(p[0], p[2]) / Math.max(crown.r, 1)) * 0.45, 0, 1) *
    clamp((p[1] - 1.2) / 3.5, 0, 1);

  // 8. Pack canopy geometry (bent 2-tri spray cards with blended volumetric normals)
  const canopyAcc: CanopyGeoAcc = {
    pos: [],
    norm: [],
    uv: [],
    col: [],
    center: [],
    meta: [],
    idx: [],
  };

  for (const c of pendingCards) {
    const m = c.mid;
    const sky = lerp(0.16, 1.0, clamp(skyAt(m) * 1.28, 0, 1));
    const hueNoise = noise3(m[0] * 0.6 + S, m[1] * 0.6 + 40, m[2] * 0.6);
    const k = 0.92 + 0.16 * H(c.seedKey, 30);
    const w = (hueNoise - 0.5) * 0.24 + (H(c.seedKey, 31) - 0.5) * 0.12;
    const tint: Vec3 = [
      k * (1 + w * 0.55),
      k * (1 + w * 0.32),
      k * (1 - w * 0.45),
    ];

    const clumpN = vUnit(vSub(m, c.clusterCenter));
    const crownN = vUnit([
      (m[0] - mid[0]) / crown.r,
      (m[1] - mid[1]) / crown.up + 0.18,
      (m[2] - mid[2]) / crown.r,
    ]);
    const volN = vUnit(
      vAdd(vAdd([clumpN[0] * 0.65, clumpN[1] * 0.65, clumpN[2] * 0.65], crownN, 0.85), c.face, 0.30),
    );
    const bendMag = c.size * 0.18;
    const bendA = (H(c.seedKey, 44) * 2 - 1) * bendMag - bendMag * 0.35;
    const bendB = (H(c.seedKey, 45) * 2 - 1) * bendMag - bendMag * 0.35;

    appendSprayCard(canopyAcc, c.at, c.dir, c.face, c.size, {
      tile: c.tile,
      wide: c.wide,
      n: volN,
      tint,
      sky,
      sway: swayAt(m),
      rank: c.rank,
      bendA,
      bendB,
      mirror: H(c.seedKey, 46) < 0.5,
      flutter: 1.0,
    });
  }

  // 9. Pack wood geometry: trunk with 5-lobed root buttress flare + limbs + secondary/tertiary branches + twigs
  const woodAcc: WoodGeoAcc = { pos: [], norm: [], uv: [], col: [], meta: [], idx: [] };

  const barkTintAt = (p: Vec3, r: number): [number, number, number, number] => {
    const s =
      p[1] > stemMin * 0.7
        ? lerp(0.26, 1.0, clamp(skyAt(p) * 1.25, 0, 1))
        : lerp(0.55, 1.0, clamp(p[1] / 0.6, 0, 1));
    const n = noise3(p[0] * 1.8 + 5, p[1] * 0.8 + 5, p[2] * 1.8 + 5);
    const crownDark =
      p[1] > stemMin ? lerp(1.0, lerp(0.42, 0.90, s), clamp((p[1] - stemMin) / 2.2, 0, 1)) : 1.0;
    const twigDark = lerp(1.0, 0.72, clamp((0.08 - r) / 0.07, 0, 1));
    const footDark = lerp(0.75, 1.05, clamp(p[1] / 1.15 + 0.25, 0, 1));
    const d = crownDark * twigDark * footDark * (0.90 + n * 0.22);
    const moss = 0.22 * clamp(1.3 - p[1] * 0.55, 0, 1) * n;
    return [d * (1 - moss * 0.28), d, d * (1 - moss * 0.38), s];
  };

  // Sculptural 5-lobed root flare + organic bark knobs (boris grow.js `bulge`)
  const mapleBulge = (a: number, p: Vec3, r: number, dir: Vec3): number => {
    const y = p[1];
    const foot = Math.exp(-Math.max(0, y) / (0.38 + girth * 0.70));
    let q =
      r *
      (1 +
        foot * (0.42 + 0.42 * Math.max(0, Math.sin(a * 5 + S)) + 0.16 * Math.sin(a * 3 + 1.1)) +
        0.045 * Math.sin(a * 4 + y * 0.8 + S));
    q *=
      1 +
      (noise3(p[0] * 2.2 + dir[0] * 1.6 + 20, y * 1.8 + S, p[2] * 2.2 + dir[2] * 1.6 + 20) - 0.5) *
        0.26 *
        knob;
    return q;
  };

  const chains: number[][] = [];
  const walkChains = (startIdx: number, from?: number) => {
    const c = from === undefined ? [] : [from];
    let i = startIdx;
    for (;;) {
      c.push(i);
      const activeKids = kids[i].filter((q) => load[q] > 0);
      const m = mainChild(i);
      if (m < 0) break;
      for (const q of activeKids) {
        if (q !== m) walkChains(q, i);
      }
      i = m;
    }
    chains.push(c);
  };
  walkChains(0);

  for (const c of chains) {
    if (c.length < 2) continue;
    const isTrunk = c[0] === 0;
    const r1 = rad[c[1]];
    // Keep sculptural flared trunk + 5 ascending primary limbs + major visible secondary forks (~250 wood tris!)
    // Fine twigs are painted crisply inside the 2K leaf sprays, avoiding +1M hidden chunk triangles!
    if (!isTrunk && r1 < 0.068) continue;
    const P = c.map((i) => X[i]);
    const R0 = c.map((i, j) => (j === 0 && !isTrunk ? Math.min(rad[c[0]] * 0.94, r1 * 1.28) : rad[i]));
    const seg = isTrunk ? 7 : r1 > 0.105 ? 4 : 3;
    const nSegs = isTrunk ? 4 : r1 > 0.105 ? 3 : 2;
    const [pts, radii] = resampleCatmullRom(P, R0, nSegs);
    if (isTrunk) {
      // Extra ring right at ground line so 5-lobed root flare silhouette is crisp above and below y=0
      pts.splice(1, 0, [lx * 0.02, 0.04, lz * 0.02]);
      radii.splice(1, 0, radii[0] * 0.94);
    }
    const branchRank = isTrunk || r1 > 0.10 ? 0.0 : 0.65;
    appendOrganicBarkTube(woodAcc, pts, radii, {
      seg,
      tile: 1.25,
      round: isTrunk,
      off: H(c[0], 50),
      rank: branchRank,
      shape: isTrunk ? mapleBulge : undefined,
      tint: barkTintAt,
      sway: swayAt,
    });
  }

  return {
    trunkGeo: finalizeWoodGeometry(woodAcc),
    canopyGeo: finalizeCanopyGeometry(canopyAcc),
  };
}

// ============================================================================
// 3. EASTERN WHITE PINE (PINUS STROBUS) ORGANIC TREE GENERATOR
// ============================================================================

/**
 * Build an authentic Mount Royal Eastern White Pine (Pinus strobus, ~10.6m at scale=1.0):
 * - Tall subtly curving furrowed pine trunk with 5-lobed root flare buried to y=-0.45m.
 * - 7 irregular horizontal/gently-upswept woody limb whorls + forked lateral sub-boughs.
 * - ~220 feathery needle-plume spray cards forming layered cloud-like evergreen tiers
 *   with organic sky gaps and a soft windswept spire crown (never a rigid cartoon cone!).
 */
function buildMountRoyalPineGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
} {
  const seed = 73;
  const S = seed * 131;
  const H = (i: number, j: number) => hash2(i + S, j);

  const height = 10.6;
  const girth = 0.24;
  const woodAcc: WoodGeoAcc = { pos: [], norm: [], uv: [], col: [], meta: [], idx: [] };
  const canopyAcc: CanopyGeoAcc = {
    pos: [],
    norm: [],
    uv: [],
    col: [],
    center: [],
    meta: [],
    idx: [],
  };

  // 1. Tall gently organic pine trunk polyline (buried to y=-0.45m for steep Mount Royal hills)
  const trunkPts: Vec3[] = [];
  const trunkRad: number[] = [];
  const trunkSteps = 5;
  const leanX = (H(1, 3) - 0.5) * 0.22;
  const leanZ = (H(2, 3) - 0.5) * 0.22;
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const y = lerp(-0.45, 9.85, t);
    const wobX = Math.sin(t * Math.PI * 2.1 + 0.4) * 0.05 * t;
    const wobZ = Math.cos(t * Math.PI * 1.7 + 1.1) * 0.045 * t;
    trunkPts.push([leanX * t + wobX, y, leanZ * t + wobZ]);
    trunkRad.push(girth * Math.pow(1 - t * 0.88, 0.78));
  }

  const sampleTrunk = (y: number): Vec3 => {
    const t = clamp((y + 0.45) / (9.85 + 0.45), 0, 1);
    const f = t * trunkSteps;
    const i = Math.min(trunkSteps - 1, Math.floor(f));
    const u = f - i;
    return [
      lerp(trunkPts[i][0], trunkPts[i + 1][0], u),
      y,
      lerp(trunkPts[i][2], trunkPts[i + 1][2], u),
    ];
  };

  // 2. Seven irregular lush tiered whorls of horizontal / gently-upswept Eastern White Pine limbs
  // Lean ~128 fuller overlapping pine plume cards (~256 canopy tris) + ~200 wood tris = ~460 tris/pine!
  interface PineLimb {
    pts: Vec3[];
    rad: number[];
    az: number;
    whorlIdx: number;
    tierT: number;
    len: number;
    rank: number;
  }

  const whorls = [
    { y: 2.55, count: 5, len: 2.78, droop: 0.13, lift: 0.30, r0: 0.088, t: 0.05, sprays: 5, cardSz: 1.98 },
    { y: 3.55, count: 5, len: 2.62, droop: 0.10, lift: 0.32, r0: 0.078, t: 0.20, sprays: 5, cardSz: 1.90 },
    { y: 4.58, count: 4, len: 2.38, droop: 0.06, lift: 0.32, r0: 0.068, t: 0.36, sprays: 5, cardSz: 1.80 },
    { y: 5.64, count: 4, len: 2.06, droop: 0.02, lift: 0.32, r0: 0.058, t: 0.52, sprays: 4, cardSz: 1.68 },
    { y: 6.72, count: 4, len: 1.68, droop: -0.04, lift: 0.30, r0: 0.048, t: 0.68, sprays: 4, cardSz: 1.54 },
    { y: 7.78, count: 3, len: 1.28, droop: -0.10, lift: 0.26, r0: 0.038, t: 0.84, sprays: 3, cardSz: 1.38 },
    { y: 8.76, count: 3, len: 0.88, droop: -0.18, lift: 0.22, r0: 0.028, t: 0.95, sprays: 3, cardSz: 1.22 },
  ];

  const pineLimbs: PineLimb[] = [];
  const pendingCards: PendingCard[] = [];
  const cardsByWhorl = new Map<number, PendingCard[]>();
  const crownMid: Vec3 = [leanX * 0.55, 5.6, leanZ * 0.55];

  for (let wi = 0; wi < whorls.length; wi++) {
    const wh = whorls[wi];
    const azBase = wi * 1.17 + H(wi, 11) * 0.5;
    const whorlCards: PendingCard[] = [];
    cardsByWhorl.set(wi, whorlCards);

    for (let bi = 0; bi < wh.count; bi++) {
      const kLimb = wi * 41 + bi * 7;
      // Organic irregular limb spacing & asymmetrical windswept lengths (signature Eastern White Pine!)
      const az = azBase + (bi / wh.count) * TAU + (H(kLimb, 1) - 0.5) * 0.42;
      const yOff = (H(kLimb, 2) - 0.5) * 0.34;
      const basePos = sampleTrunk(wh.y + yOff);
      const len = wh.len * lerp(0.80, 1.22, H(kLimb, 3));
      const dx = Math.cos(az);
      const dz = Math.sin(az);
      const sx = -dz;
      const sz = dx;

      // Graceful White Pine sweep: leaves trunk horizontally/slightly drooping, sweeps up at outer plume tip
      const p0: Vec3 = [basePos[0] + dx * 0.05, basePos[1], basePos[2] + dz * 0.05];
      const p1: Vec3 = [
        basePos[0] + dx * len * 0.36 + sx * (H(kLimb, 4) - 0.5) * 0.22,
        basePos[1] - len * wh.droop * 0.55,
        basePos[2] + dz * len * 0.36 + sz * (H(kLimb, 5) - 0.5) * 0.22,
      ];
      const p2: Vec3 = [
        basePos[0] + dx * len * 0.72 + sx * (H(kLimb, 6) - 0.5) * 0.28,
        basePos[1] - len * wh.droop * 0.40 + len * wh.lift * 0.25,
        basePos[2] + dz * len * 0.72 + sz * (H(kLimb, 7) - 0.5) * 0.28,
      ];
      const p3: Vec3 = [
        basePos[0] + dx * len,
        basePos[1] - len * wh.droop * 0.15 + len * wh.lift * 0.62,
        basePos[2] + dz * len,
      ];

      pineLimbs.push({
        pts: [p0, p1, p2, p3],
        rad: [wh.r0, wh.r0 * 0.66, wh.r0 * 0.38, 0.014],
        az,
        whorlIdx: wi,
        tierT: wh.t,
        len,
        rank: wi >= 4 ? 0.52 : 0.20,
      });

      // Layered feathery needle-plume spray cards along this limb (starts close to trunk u=0.10 so core stays lush!)
      const boughPts = [p0, p1, p2, p3];
      for (let si = 0; si < wh.sprays; si++) {
        const kCard = kLimb * 37 + si * 11;
        const u = lerp(0.10, 0.95, (si + H(kCard, 1) * 0.42) / wh.sprays);
        const segF = u * 3;
        const segI = Math.min(2, Math.floor(segF));
        const segT = segF - segI;
        const anchor: Vec3 = [
          lerp(boughPts[segI][0], boughPts[segI + 1][0], segT),
          lerp(boughPts[segI][1], boughPts[segI + 1][1], segT),
          lerp(boughPts[segI][2], boughPts[segI + 1][2], segT),
        ];

        // Alternate left-fan, right-fan, and tilted upper-plume cards so every bough has lush 3D cloud volume!
        const mode = si % 3;
        const fanAngle =
          mode === 0 ? -lerp(0.32, 0.75, H(kCard, 2))
          : mode === 1 ? lerp(0.32, 0.75, H(kCard, 2))
          : (H(kCard, 2) - 0.5) * 0.36;
        const sprayAz = az + fanAngle;
        const sdx = Math.cos(sprayAz);
        const sdz = Math.sin(sprayAz);

        // Eastern White Pine plumes angle gently upward at tips with slight cross-tilt so edge-on never disappears
        const dirY = mode === 2 ? lerp(0.24, 0.56, H(kCard, 3)) : lerp(-0.08, 0.26, H(kCard, 3));
        const dir = vUnit([sdx, dirY, sdz]);

        // Face normal: tilted up-outward for horizontal plume cards, angled sideways for volumetric fullness
        const rollSide = mode === 0 ? -0.46 : mode === 1 ? 0.46 : (H(kCard, 4) - 0.5) * 0.85;
        const face = vUnit([
          sdx * 0.22 - sdz * rollSide,
          mode === 2 ? 0.62 : 0.88,
          sdz * 0.22 + sdx * rollSide,
        ]);

        const sz = wh.cardSz * lerp(0.76, 1.16, H(kCard, 5)) * (0.85 + 0.24 * (1 - u * 0.4));
        const startPos = vAdd(anchor, dir, -sz * 0.14);
        startPos[1] += (mode === 2 ? 0.14 : -0.04) + (H(kCard, 6) - 0.5) * 0.14;
        const cardMid = vAdd(startPos, dir, sz * 0.5);

        // Tile selection: Tiles 0, 1, 2 for horizontal/mid pine plumes (Tile 1 carries pine cones!)
        const tile = wi >= 5 && H(kCard, 7) < 0.45 ? 3 : Math.floor(H(kCard, 8) * 3) % 3;

        const card: PendingCard = {
          at: startPos,
          dir,
          face,
          size: sz,
          wide: lerp(0.95, 1.18, H(kCard, 9)),
          mid: cardMid,
          clusterCenter: p2,
          tile,
          rank: 0,
          seedKey: kCard,
        };
        pendingCards.push(card);
        whorlCards.push(card);
      }
    }
  }

  // 3. Feathery irregular Eastern White Pine summit spire crown (y = 8.9 .. 10.6m)
  const apexCards: PendingCard[] = [];
  cardsByWhorl.set(99, apexCards);
  for (let i = 0; i < 10; i++) {
    const kCard = 8800 + i * 19;
    const t = i / 10;
    const ay = lerp(8.75, 9.85, t);
    const base = sampleTrunk(ay);
    const az = i * 2.39996 + H(kCard, 1) * 0.5;
    const spreadOut = lerp(0.55, 0.18, t);
    const dir = vUnit([Math.cos(az) * spreadOut, lerp(0.76, 0.98, t), Math.sin(az) * spreadOut]);
    const face = vUnit([Math.cos(az + 0.55), 0.45, Math.sin(az + 0.55)]);
    const sz = lerp(1.30, 0.88, t) * lerp(0.88, 1.12, H(kCard, 2));
    const cardMid = vAdd(base, dir, sz * 0.5);
    const card: PendingCard = {
      at: base,
      dir,
      face,
      size: sz,
      wide: lerp(0.86, 1.06, H(kCard, 3)),
      mid: cardMid,
      clusterCenter: [base[0], 9.4, base[2]],
      tile: i % 3 === 0 ? 0 : 3,
      rank: 0,
      seedKey: kCard,
    };
    pendingCards.push(card);
    apexCards.push(card);
  }

  // Stratify LOD rank per whorl so distant Mount Royal pines keep every tier crisp!
  for (const list of cardsByWhorl.values()) {
    list.sort((a, b) => Math.hypot(b.mid[0], b.mid[2]) - Math.hypot(a.mid[0], a.mid[2]));
    const len = list.length;
    for (let i = 0; i < len; i++) {
      list[i].rank = clamp((i + H(list[i].seedKey, 41) * 0.6) / Math.max(1, len), 0.01, 0.99);
    }
  }

  // 4. 9-ray volumetric sky AO across the entire Eastern White Pine
  const skyAt = buildVolumetricSkyAO(pendingCards, 0.25, 0.65);
  const swayAt = (p: Vec3) =>
    clamp((p[1] / height) * 0.65 + (Math.hypot(p[0], p[2]) / 3.0) * 0.35, 0, 1) *
    clamp((p[1] - 1.5) / 4.0, 0, 1);

  // 5. Pack pine canopy cards with volumetric conical-tiered shading normals
  for (const c of pendingCards) {
    const m = c.mid;
    const sky = lerp(0.15, 1.0, clamp(skyAt(m) * 1.24, 0, 1));
    const nVar = noise3(m[0] * 0.55 + S, m[1] * 0.55 + 17, m[2] * 0.55);
    const k = 0.90 + 0.18 * H(c.seedKey, 30);
    const w = (nVar - 0.5) * 0.20 + (H(c.seedKey, 31) - 0.5) * 0.10;
    // Slight cool blue-spruce / rich boreal evergreen micro-variation
    const tint: Vec3 = [k * (1 - w * 0.30), k * (1 + w * 0.24), k * (1 + w * 0.42)];

    const outN = vUnit([
      (m[0] - crownMid[0]) * 0.55,
      Math.max(0.35, (m[1] - 2.2) / 6.5 + 0.45),
      (m[2] - crownMid[2]) * 0.55,
    ]);
    const volN = vUnit(vAdd(outN, c.face, 0.38));
    const bendMag = c.size * 0.16;
    const bendA = (H(c.seedKey, 44) * 2 - 1) * bendMag - bendMag * 0.30;
    const bendB = (H(c.seedKey, 45) * 2 - 1) * bendMag - bendMag * 0.30;

    appendSprayCard(canopyAcc, c.at, c.dir, c.face, c.size, {
      tile: c.tile,
      wide: c.wide,
      n: volN,
      tint,
      sky,
      sway: swayAt(m),
      rank: c.rank,
      bendA,
      bendB,
      mirror: H(c.seedKey, 46) < 0.5,
      flutter: 0.65, // pine needles are stiffer than maple leaves
    });
  }

  // 6. Pack pine wood: trunk with root flare + all horizontal woody whorl limbs
  const pineBarkTint = (p: Vec3, r: number): [number, number, number, number] => {
    const s =
      p[1] > 2.0
        ? lerp(0.24, 0.95, clamp(skyAt(p) * 1.18, 0, 1))
        : lerp(0.55, 1.0, clamp(p[1] / 0.7, 0, 1));
    const n = noise3(p[0] * 1.9 + 11, p[1] * 0.9 + 11, p[2] * 1.9 + 11);
    const shadeMul = p[1] > 2.0 ? lerp(0.45, 0.92, s) : lerp(0.66, 1.02, clamp(p[1] / 1.3 + 0.25, 0, 1));
    const twigDark = lerp(1.0, 0.70, clamp((0.07 - r) / 0.06, 0, 1));
    const d = shadeMul * twigDark * (0.88 + n * 0.24);
    return [d, d * 0.97, d * 0.94, s];
  };

  const pineBulge = (a: number, p: Vec3, r: number, dir: Vec3): number => {
    const y = p[1];
    const foot = Math.exp(-Math.max(0, y) / 0.48);
    let q =
      r *
      (1 +
        foot * (0.38 + 0.34 * Math.max(0, Math.sin(a * 5 + S)) + 0.14 * Math.sin(a * 3 + 0.7)) +
        0.04 * Math.sin(a * 4 + y * 0.9));
    q *= 1 + (noise3(p[0] * 2.5 + dir[0] * 1.5 + 9, y * 2.0 + S, p[2] * 2.5 + dir[2] * 1.5 + 9) - 0.5) * 0.20;
    return q;
  };

  appendOrganicBarkTube(woodAcc, trunkPts, trunkRad, {
    seg: 6,
    tile: 1.35,
    round: true,
    off: 0.12,
    rank: 0.0,
    shape: pineBulge,
    tint: pineBarkTint,
    sway: swayAt,
  });

  // Emit visible lower/mid woody pine whorl limbs (~190 tris total for pineTrunk!)
  for (let i = 0; i < pineLimbs.length; i++) {
    const limb = pineLimbs[i];
    if (limb.whorlIdx >= 5) continue;
    const [pts, radii] = resampleCatmullRom(limb.pts, limb.rad, limb.whorlIdx < 2 ? 2 : 1);
    appendOrganicBarkTube(woodAcc, pts, radii, {
      seg: 3,
      tile: 1.0,
      off: H(i, 52),
      rank: limb.rank,
      tint: pineBarkTint,
      sway: swayAt,
    });
  }

  return {
    trunkGeo: finalizeWoodGeometry(woodAcc),
    canopyGeo: finalizeCanopyGeometry(canopyAcc),
  };
}

// ============================================================================
// 4. COVERAGE-PRESERVING LEAF MIPMAP BUILDER (ported from boris-bikes mat.js)
// ============================================================================

/**
 * Dilate nearest-opaque leaf/needle RGB outward into transparent & low-alpha fringe texels
 * within each atlas tile so bilinear filtering and mipmaps never blend against canvas-zeroed
 * or premultiplied edge colors.
 */
function dilateTileEdgeRgb(
  data: Uint8Array,
  size: number,
  tilesPerSide: number,
  alphaThresh = 124,
  passes = 4,
): void {
  const tile = Math.max(1, Math.floor(size / tilesPerSide));
  const n = size * size;
  let valid = new Uint8Array(n);
  let nextValid = new Uint8Array(n);
  const scratchRgb = new Uint8Array(n * 3);

  for (let i = 0; i < n; i++) {
    const k = i * 4;
    if (data[k + 3] >= alphaThresh) {
      valid[i] = 1;
      scratchRgb[i * 3] = data[k];
      scratchRgb[i * 3 + 1] = data[k + 1];
      scratchRgb[i * 3 + 2] = data[k + 2];
    }
  }

  for (let pass = 0; pass < passes; pass++) {
    let filledAny = false;
    nextValid.set(valid);
    for (let y = 0; y < size; y++) {
      const ty = Math.floor(y / tile);
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        if (valid[i]) continue;
        const tx = Math.floor(x / tile);
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        if (x > 0 && Math.floor((x - 1) / tile) === tx && valid[i - 1]) {
          const s = (i - 1) * 3;
          sr += scratchRgb[s];
          sg += scratchRgb[s + 1];
          sb += scratchRgb[s + 2];
          cnt++;
        }
        if (x + 1 < size && Math.floor((x + 1) / tile) === tx && valid[i + 1]) {
          const s = (i + 1) * 3;
          sr += scratchRgb[s];
          sg += scratchRgb[s + 1];
          sb += scratchRgb[s + 2];
          cnt++;
        }
        if (y > 0 && Math.floor((y - 1) / tile) === ty && valid[i - size]) {
          const s = (i - size) * 3;
          sr += scratchRgb[s];
          sg += scratchRgb[s + 1];
          sb += scratchRgb[s + 2];
          cnt++;
        }
        if (y + 1 < size && Math.floor((y + 1) / tile) === ty && valid[i + size]) {
          const s = (i + size) * 3;
          sr += scratchRgb[s];
          sg += scratchRgb[s + 1];
          sb += scratchRgb[s + 2];
          cnt++;
        }
        if (cnt > 0) {
          const dst3 = i * 3;
          const rVal = Math.round(sr / cnt);
          const gVal = Math.round(sg / cnt);
          const bVal = Math.round(sb / cnt);
          scratchRgb[dst3] = rVal;
          scratchRgb[dst3 + 1] = gVal;
          scratchRgb[dst3 + 2] = bVal;
          const dst4 = i * 4;
          data[dst4] = rVal;
          data[dst4 + 1] = gVal;
          data[dst4 + 2] = bVal;
          nextValid[i] = 1;
          filledAny = true;
        }
      }
    }
    const tmp = valid;
    valid = nextValid;
    nextValid = tmp;
    if (!filledAny) break;
  }
}

/**
 * Build a DataTexture with hand-crafted mipmaps that preserve exact per-tile alpha coverage
 * and internal leaf light/dark contrast across every mip level (ported from boris `leafSheet`).
 * Without this, standard GPU box-filtered mipmaps average leaves into flat mushy cut paper by 30m!
 */
function buildCoveragePreservingLeafSheet(
  img: HTMLImageElement | ImageBitmap,
  tilesPerSide = 2,
): THREE.DataTexture | null {
  const srcW = img.width;
  if (!srcW || img.height !== srcW || typeof document === 'undefined') return null;

  // Keep full 2048px botanical detail on desktop; cap to 1024px on narrow mobile screens for fast decode & low VRAM
  const isCompactMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const W = isCompactMobile && srcW > 1024 ? 1024 : srcW;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = W;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, W, W);
  const baseData = new Uint8Array(ctx.getImageData(0, 0, W, W).data.buffer);
  // Canvas2D premultiplies transparent texels to (0,0,0,0) on drawImage; restore crisp local foliage RGB outward
  dilateTileEdgeRgb(baseData, W, tilesPerSide, 124, 4);

  const levels: Array<{ data: Uint8Array; width: number; height: number }> = [
    { data: baseData, width: W, height: W },
  ];

  // Alpha-weighted downsample through all mip levels down to 1x1
  for (let w = W; w > 1; w >>= 1) {
    const src = levels[levels.length - 1].data;
    const h = w >> 1;
    const dst = new Uint8Array(h * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < h; x++) {
        const p = (y * 2 * w + x * 2) * 4;
        const q = p + 4;
        const r = p + w * 4;
        const u = r + 4;
        const A = src[p + 3];
        const B = src[q + 3];
        const C = src[r + 3];
        const D = src[u + 3];
        const sumA = A + B + C + D;
        const o = (y * h + x) * 4;
        if (sumA > 0) {
          dst[o] = (src[p] * A + src[q] * B + src[r] * C + src[u] * D) / sumA;
          dst[o + 1] = (src[p + 1] * A + src[q + 1] * B + src[r + 1] * C + src[u + 1] * D) / sumA;
          dst[o + 2] = (src[p + 2] * A + src[q + 2] * B + src[r + 2] * C + src[u + 2] * D) / sumA;
          dst[o + 3] = (sumA + 2) >> 2;
        }
      }
    }
    levels.push({ data: dst, width: h, height: h });
  }

  // Pull neighbor leaf RGB from coarse mips down into distant transparent texels,
  // then re-dilate local edge RGB on fine/mid mips so every alpha cutout edge stays fringe-free!
  for (let i = levels.length - 2; i >= 0; i--) {
    const a = levels[i].data;
    const w = levels[i].width;
    const b = levels[i + 1].data;
    const h = w >> 1;
    for (let y = 0; y < w; y++) {
      for (let x = 0, k = y * w * 4; x < w; x++, k += 4) {
        if (a[k + 3] < 16 && a[k] === 0 && a[k + 1] === 0 && a[k + 2] === 0) {
          const o = ((y >> 1) * h + (x >> 1)) * 4;
          a[k] = b[o];
          a[k + 1] = b[o + 1];
          a[k + 2] = b[o + 2];
        }
      }
    }
    if (i > 0 && w >= tilesPerSide * 4) {
      dilateTileEdgeRgb(a, w, tilesPerSide, 116, 2);
    }
  }

  // Per-tile alpha histogram matching + contrast boost so distant trees keep lacy sky gaps!
  const tileCount = tilesPerSide * tilesPerSide;
  const baseCover = new Float32Array(tileCount);
  const hist = new Uint32Array(256);

  for (let i = 0; i < levels.length; i++) {
    const a = levels[i].data;
    const w = levels[i].width;
    const T = w / tilesPerSide;
    if (T < 4) continue;

    for (let n = 0; n < tileCount; n++) {
      const x0 = (n % tilesPerSide) * T;
      const y0 = Math.floor(n / tilesPerSide) * T;
      hist.fill(0);
      let mr = 0;
      let mg = 0;
      let mb = 0;
      let cnt = 0;

      for (let y = y0; y < y0 + T; y++) {
        for (let x = x0; x < x0 + T; x++) {
          const k = (y * w + x) * 4;
          const A = a[k + 3];
          hist[A]++;
          if (A > 60) {
            mr += a[k];
            mg += a[k + 1];
            mb += a[k + 2];
            cnt++;
          }
        }
      }

      if (i === 0) {
        let q = 0;
        for (let v = 107; v < 256; v++) q += hist[v];
        baseCover[n] = q / (T * T);
        continue;
      }

      let v = 255;
      let q = 0;
      const want = baseCover[n] * T * T * (1 + 0.035 * i);
      while (v > 1 && q < want) q += hist[v--];
      const alphaScale = clamp(107 / (v + 1), 0.65, 1.65);
      const contrast = 1 + 0.13 * i;
      if (!cnt) continue;
      mr /= cnt;
      mg /= cnt;
      mb /= cnt;

      for (let y = y0; y < y0 + T; y++) {
        for (let x = x0; x < x0 + T; x++) {
          const k = (y * w + x) * 4;
          a[k] = clamp(mr + (a[k] - mr) * contrast, 6, 238);
          a[k + 1] = clamp(mg + (a[k + 1] - mg) * contrast, 6, 238);
          a[k + 2] = clamp(mb + (a[k + 2] - mb) * contrast, 6, 238);
          a[k + 3] = Math.min(255, Math.round(a[k + 3] * alphaScale));
        }
      }
    }
  }

  const tex = new THREE.DataTexture(baseData, W, W, THREE.RGBAFormat);
  tex.mipmaps = levels as unknown as THREE.Texture['mipmaps'];
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 5. FAST FRAME-1 PROCEDURAL FALLBACK TEXTURES (upgraded progressively to 2K WebP)
// ============================================================================

function bleedFallbackAlpha(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
): void {
  if (typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = new Uint8Array(img.data.buffer);
  if (w === h) {
    dilateTileEdgeRgb(d, w, 2, 116, 4);
  }
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8 && d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Lightweight 256x256 2x2 Sugar Maple leaf spray fallback for frame-1 rendering
 * (and headless tests) before the baked 2K `maple-leaf.webp` arrives.
 */
export function createMapleLeafClusterTexture(): THREE.CanvasTexture | null {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(42071);
  const tileSz = size / 2;

  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const ox = tx * tileSz;
      const oy = ty * tileSz;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox + 2, oy + 2, tileSz - 4, tileSz - 4);
      ctx.clip();
      ctx.translate(ox, oy);

      ctx.strokeStyle = '#53412d';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tileSz * 0.5, tileSz - 3);
      ctx.lineTo(tileSz * 0.5, tileSz * 0.22);
      ctx.stroke();

      for (let i = 0; i < 42; i++) {
        const u = (rand() - 0.5) * 0.78;
        const v = 0.14 + rand() * 0.72;
        const px = tileSz * (0.5 + u * (1 - v * 0.25));
        const py = tileSz * v;
        const r = 7 + rand() * 7;
        const shade = Math.floor(60 + rand() * 44);
        ctx.fillStyle = `rgb(${Math.floor(shade * 0.72)}, ${Math.floor(shade * 1.18)}, ${Math.floor(shade * 0.42)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  bleedFallbackAlpha(ctx, size, size, 66, 102, 42);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight 256x256 2x2 Eastern White Pine plume fallback for frame-1 rendering
 * before the baked 2K `pine-leaf.webp` arrives.
 */
export function createPineBoughTexture(): THREE.CanvasTexture | null {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(91813);
  const tileSz = size / 2;

  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const ox = tx * tileSz;
      const oy = ty * tileSz;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox + 2, oy + 2, tileSz - 4, tileSz - 4);
      ctx.clip();
      ctx.translate(ox, oy);

      ctx.strokeStyle = '#4e3828';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tileSz * 0.5, tileSz - 3);
      ctx.lineTo(tileSz * 0.5, tileSz * 0.14);
      ctx.stroke();

      ctx.lineCap = 'round';
      for (let i = 0; i < 95; i++) {
        const px = tileSz * (0.5 + (rand() - 0.5) * 0.68);
        const py = tileSz * (0.14 + rand() * 0.74);
        const ang = (rand() - 0.5) * 2.4;
        const len = 10 + rand() * 14;
        const g = Math.floor(66 + rand() * 48);
        ctx.strokeStyle = `rgb(${Math.floor(g * 0.44)}, ${g}, ${Math.floor(g * 0.74)})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.sin(ang) * len, py - Math.cos(ang) * len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  bleedFallbackAlpha(ctx, size, size, 38, 76, 58);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralBarkFallback(species: 'maple' | 'pine'): THREE.CanvasTexture | null {
  const w = 128;
  const h = 128;
  const canvas = makeCanvas(w, h);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = makeRng(species === 'maple' ? 5117 : 8329);
  ctx.fillStyle = species === 'maple' ? '#68594b' : '#5e4535';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const bw = 2 + Math.floor(rand() * (species === 'maple' ? 5 : 8));
    const bh = 14 + Math.floor(rand() * 34);
    const bright = rand() > 0.45;
    ctx.fillStyle =
      species === 'maple'
        ? bright
          ? 'rgba(148, 134, 118, 0.24)'
          : 'rgba(38, 30, 24, 0.32)'
        : bright
          ? 'rgba(140, 96, 68, 0.26)'
          : 'rgba(36, 24, 16, 0.34)';
    ctx.fillRect(x, y, bw, bh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNeutralTiltFallback(): THREE.DataTexture {
  // Neutral straight-up tilt (128, 128) + mid thinness (135/255 ~ 0.53)
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 135, 255]), 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function resolveGreenAssetUrl(filename: string): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(`./data/boris/green/${filename}`, document.baseURI).href;
    } catch {
      // fall through
    }
  }
  return `./data/boris/green/${filename}`;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

// ============================================================================
// 6. SHARED LIVE UNIFORMS & REF-COUNTED 2K TEXTURE CACHE
// ============================================================================

interface SharedTreeUniforms {
  uTreeTime: { value: number };
  uTreeWind: { value: number };
  uTreeNight: { value: number };
  uTreeWet: { value: number };
  uMapleSnowMix: { value: number };
  uMapleSnowColor: { value: THREE.Color };
  uPineSnowMix: { value: number };
  uPineSnowColor: { value: THREE.Color };
  uSeasonAutumn: { value: number };
  uSeasonSpring: { value: number };
  uSeasonWinterBare: { value: number };
  uMapleTilt: { value: THREE.Texture };
  uPineTilt: { value: THREE.Texture };
}

const neutralTiltSingleton = createNeutralTiltFallback();

/**
 * Module-level reactive tree uniforms so BOTH `chunkBuilder.ts` trees AND `heroDistricts.ts`
 * (McGill Roddick Gates hero Sugar Maples) stay 100% synchronized in season, mood, snow, and wind!
 */
const SHARED_TREE_UNIFORMS: SharedTreeUniforms = {
  uTreeTime: { value: 0 },
  uTreeWind: { value: 0.72 },
  uTreeNight: { value: 0 },
  uTreeWet: { value: 0 },
  uMapleSnowMix: { value: 0 },
  uMapleSnowColor: { value: new THREE.Color(0xf2f7fc) },
  uPineSnowMix: { value: 0 },
  uPineSnowColor: { value: new THREE.Color(0xeaf2fa) },
  uSeasonAutumn: { value: 1.0 }, // matches AtmosphereSystem default season ('autumn')
  uSeasonSpring: { value: 0 },
  uSeasonWinterBare: { value: 0 },
  uMapleTilt: { value: neutralTiltSingleton },
  uPineTilt: { value: neutralTiltSingleton },
};

const START_MS = typeof performance !== 'undefined' ? performance.now() : Date.now();
function syncSharedWindClock(): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  SHARED_TREE_UNIFORMS.uTreeTime.value = ((now - START_MS) * 0.001) % 3600;
}

interface TreeInstanceRecord {
  mapleTrunkMat: THREE.MeshStandardMaterial;
  mapleCanopyMat: THREE.MeshStandardMaterial;
  mapleDepthMat: THREE.MeshDepthMaterial;
  pineTrunkMat: THREE.MeshStandardMaterial;
  pineCanopyMat: THREE.MeshStandardMaterial;
  pineDepthMat: THREE.MeshDepthMaterial;
}

const activeTreeInstances = new Set<TreeInstanceRecord>();

interface SharedTextureBank {
  mapleLeaf: THREE.Texture | null;
  mapleTilt: THREE.Texture | null;
  pineLeaf: THREE.Texture | null;
  pineTilt: THREE.Texture | null;
  mapleBarkDiff: THREE.Texture | null;
  mapleBarkNor: THREE.Texture | null;
  mapleBarkRough: THREE.Texture | null;
  pineBarkDiff: THREE.Texture | null;
  pineBarkNor: THREE.Texture | null;
  pineBarkRough: THREE.Texture | null;
  loadingStarted: boolean;
}

const sharedBank: SharedTextureBank = {
  mapleLeaf: null,
  mapleTilt: null,
  pineLeaf: null,
  pineTilt: null,
  mapleBarkDiff: null,
  mapleBarkNor: null,
  mapleBarkRough: null,
  pineBarkDiff: null,
  pineBarkNor: null,
  pineBarkRough: null,
  loadingStarted: false,
};

function applyLoadedTexturesToRecord(rec: TreeInstanceRecord): void {
  if (sharedBank.mapleLeaf) {
    rec.mapleCanopyMat.map = sharedBank.mapleLeaf;
    rec.mapleCanopyMat.needsUpdate = true;
    rec.mapleDepthMat.map = sharedBank.mapleLeaf;
    rec.mapleDepthMat.needsUpdate = true;
  }
  if (sharedBank.pineLeaf) {
    rec.pineCanopyMat.map = sharedBank.pineLeaf;
    rec.pineCanopyMat.needsUpdate = true;
    rec.pineDepthMat.map = sharedBank.pineLeaf;
    rec.pineDepthMat.needsUpdate = true;
  }
  if (sharedBank.mapleBarkDiff) {
    rec.mapleTrunkMat.map = sharedBank.mapleBarkDiff;
    rec.mapleTrunkMat.needsUpdate = true;
  }
  if (sharedBank.mapleBarkNor) {
    rec.mapleTrunkMat.normalMap = sharedBank.mapleBarkNor;
    rec.mapleTrunkMat.normalScale.set(1.05, 1.05);
    rec.mapleTrunkMat.needsUpdate = true;
  }
  if (sharedBank.mapleBarkRough) {
    rec.mapleTrunkMat.roughnessMap = sharedBank.mapleBarkRough;
    rec.mapleTrunkMat.needsUpdate = true;
  }
  if (sharedBank.pineBarkDiff) {
    rec.pineTrunkMat.map = sharedBank.pineBarkDiff;
    rec.pineTrunkMat.needsUpdate = true;
  }
  if (sharedBank.pineBarkNor) {
    rec.pineTrunkMat.normalMap = sharedBank.pineBarkNor;
    rec.pineTrunkMat.normalScale.set(1.12, 1.12);
    rec.pineTrunkMat.needsUpdate = true;
  }
  if (sharedBank.pineBarkRough) {
    rec.pineTrunkMat.roughnessMap = sharedBank.pineBarkRough;
    rec.pineTrunkMat.needsUpdate = true;
  }
}

function broadcastLoadedTextures(): void {
  for (const rec of activeTreeInstances) {
    applyLoadedTexturesToRecord(rec);
  }
}

function ensureShared2KTexturesLoading(): void {
  if (sharedBank.loadingStarted) return;
  // Skip DOM/network loading in Node / Vitest headless test runs
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  sharedBank.loadingStarted = true;

  // 1. Load 2K botanical Sugar Maple leaf sheet + custom coverage-preserving mipmaps
  loadImageElement(resolveGreenAssetUrl('maple-leaf.webp'))
    .then((img) => {
      const sheet = buildCoveragePreservingLeafSheet(img, 2);
      if (!sheet) return;
      if (activeTreeInstances.size === 0) {
        sheet.dispose();
        sharedBank.loadingStarted = false;
        return;
      }
      sharedBank.mapleLeaf = sheet;
      broadcastLoadedTextures();
    })
    .catch(() => {
      // Keep procedural fallback silently
    });

  // 2. Load Sugar Maple 3D tilt-normal + translucency map
  loadImageElement(resolveGreenAssetUrl('maple-tilt.webp'))
    .then((img) => {
      const tex = new THREE.Texture(img);
      tex.flipY = false;
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      if (activeTreeInstances.size === 0) {
        tex.dispose();
        return;
      }
      sharedBank.mapleTilt = tex;
      SHARED_TREE_UNIFORMS.uMapleTilt.value = tex;
    })
    .catch(() => {});

  // 3. Load 2K botanical Eastern White Pine plume sheet + coverage-preserving mipmaps
  loadImageElement(resolveGreenAssetUrl('pine-leaf.webp'))
    .then((img) => {
      const sheet = buildCoveragePreservingLeafSheet(img, 2);
      if (!sheet) return;
      if (activeTreeInstances.size === 0) {
        sheet.dispose();
        return;
      }
      sharedBank.pineLeaf = sheet;
      broadcastLoadedTextures();
    })
    .catch(() => {});

  // 4. Load Eastern White Pine 3D tilt-normal + translucency map
  loadImageElement(resolveGreenAssetUrl('pine-tilt.webp'))
    .then((img) => {
      const tex = new THREE.Texture(img);
      tex.flipY = false;
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      if (activeTreeInstances.size === 0) {
        tex.dispose();
        return;
      }
      sharedBank.pineTilt = tex;
      SHARED_TREE_UNIFORMS.uPineTilt.value = tex;
    })
    .catch(() => {});

  // 5. Load 2K Poly Haven CC0 bark maps (diffuse + normal + roughness)
  const loader = new THREE.TextureLoader();
  const loadBark = (
    file: string,
    isColor: boolean,
    assign: (t: THREE.Texture) => void,
  ) => {
    loader.load(
      resolveGreenAssetUrl(file),
      (tex) => {
        if (activeTreeInstances.size === 0) {
          tex.dispose();
          return;
        }
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        assign(tex);
        broadcastLoadedTextures();
      },
      undefined,
      () => {},
    );
  };

  loadBark('bark_maple_diff_2k.webp', true, (t) => (sharedBank.mapleBarkDiff = t));
  loadBark('bark_maple_nor_2k.webp', false, (t) => (sharedBank.mapleBarkNor = t));
  loadBark('bark_maple_rough_1k.webp', false, (t) => (sharedBank.mapleBarkRough = t));
  loadBark('bark_pine_diff_2k.webp', true, (t) => (sharedBank.pineBarkDiff = t));
  loadBark('bark_pine_nor_2k.webp', false, (t) => (sharedBank.pineBarkNor = t));
  loadBark('bark_pine_rough_1k.webp', false, (t) => (sharedBank.pineBarkRough = t));
}

function disposeSharedBankIfUnused(): void {
  if (activeTreeInstances.size > 0) return;
  const keys: Array<keyof Omit<SharedTextureBank, 'loadingStarted'>> = [
    'mapleLeaf',
    'mapleTilt',
    'pineLeaf',
    'pineTilt',
    'mapleBarkDiff',
    'mapleBarkNor',
    'mapleBarkRough',
    'pineBarkDiff',
    'pineBarkNor',
    'pineBarkRough',
  ];
  for (const k of keys) {
    sharedBank[k]?.dispose();
    sharedBank[k] = null;
  }
  SHARED_TREE_UNIFORMS.uMapleTilt.value = neutralTiltSingleton;
  SHARED_TREE_UNIFORMS.uPineTilt.value = neutralTiltSingleton;
  sharedBank.loadingStarted = false;
}

// ============================================================================
// 7. BORIS-GRADE FOLIAGE, DEPTH & BARK SHADERS (Three.js r176 onBeforeCompile)
// ============================================================================

/**
 * Shared vertex helper for synchronized organic per-instance lean/asymmetry and
 * spatial gust-wave wind sway (identical across trunk, canopy, and shadow depth pass!).
 */
const TREE_SHARED_VERTEX_HELPER = /* glsl */ `
float mtlTreeHash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
vec2 mtlTreeOriginXZ(out float instSeed) {
  #ifdef USE_INSTANCING
    vec2 o = instanceMatrix[3].xz;
    instSeed = mtlTreeHash(o);
    return o;
  #else
    instSeed = 0.5;
    return vec2(0.0);
  #endif
}
void mtlApplyTreeVariationAndWind(
  inout vec3 p,
  vec2 originXZ,
  float instSeed,
  float swayW,
  float uTime,
  float uWind,
  out float gustOut,
  out float phaseOut
) {
  // Subtle unique per-instance trunk lean & organic crown asymmetry (breaks clone repetition!)
  float leanAng = instSeed * 6.2831853;
  float leanMag = (fract(instSeed * 19.37) - 0.5) * 0.085;
  float hFactor = max(p.y, 0.0) * 0.14;
  p.x += cos(leanAng) * leanMag * hFactor * hFactor;
  p.z += sin(leanAng) * leanMag * hFactor * hFactor;

  // Travelling spatial wind gusts (ported from boris-bikes mat.js)
  phaseOut = fract(instSeed * 37.13) * 6.2831853;
  vec2 atXZ = originXZ + p.xz;
  gustOut = 0.30 + 0.92 * smoothstep(
    -0.7,
    1.5,
    sin(dot(atXZ, vec2(0.043, 0.027)) - uTime * 0.62) +
    0.60 * sin(dot(atXZ, vec2(-0.037, 0.081)) - uTime * 0.97 + 1.7)
  );
  p.xz += vec2(sin(uTime * 0.72 + phaseOut), cos(uTime * 0.55 + phaseOut * 1.7)) *
          swayW * swayW * 0.09 * uWind * gustOut;
}
`;

/**
 * Boris-inspired foliage lighting function for Three.js r176:
 * wrapped crown diffuse, backlit subsurface translucency, 9-ray volumetric sky AO,
 * subtle sunlit ground bounce, and waxy cuticle sky sheen.
 */
const TREE_GREEN_LIGHT_GLSL = /* glsl */ `
vec3 mtlGreenLight(
  vec3 alb,
  vec3 N,
  vec3 V,
  float thin,
  float sky,
  float gloss,
  vec3 P,
  vec3 F,
  vec3 sssTint
) {
  vec3 o = vec3(0.0);
  IncidentLight dl;
  float sh = 1.0;
  bool lit = false;
  #if NUM_DIR_LIGHTS > 0
    getDirectionalLightInfo(directionalLights[0], dl);
    lit = true;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow ds = directionalLightShadows[0];
      if (receiveShadow) {
        sh = getShadow(
          directionalShadowMap[0],
          ds.shadowMapSize,
          ds.shadowIntensity,
          ds.shadowBias,
          ds.shadowRadius,
          vDirectionalShadowCoord[0]
        );
      }
    #endif
  #endif
  if (lit) {
    float nl = dot(N, dl.direction);
    float fl = dot(F, dl.direction);
    float front = max(nl * 0.68 + 0.32, 0.0) * mix(1.0, clamp(fl * 1.45 + 0.78, 0.0, 1.32), 0.70);
    float back = max(-fl, 0.0) * (0.72 + 0.68 * pow(max(dot(-V, dl.direction), 0.0), 4.0));
    sh = mix(sh, 1.0, 0.03 + 0.07 * sky);
    vec3 H = normalize(dl.direction + V);
    float spec = gloss * (pow(max(dot(N, H), 0.0), 22.0) + 0.45 * pow(max(abs(dot(F, H)), 0.0), 38.0)) * step(-0.2, nl);
    o += dl.color * sh * (alb * front + alb * sssTint * back * thin * 1.28 + vec3(spec));
  }
  vec3 ir = getAmbientLightIrradiance(ambientLightColor);
  #if NUM_HEMI_LIGHTS > 0
    ir += getHemisphereLightIrradiance(hemisphereLights[0], N);
  #endif
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    ir += getIBLIrradiance(N);
  #endif
  float worldNY = clamp((N * mat3(viewMatrix)).y, -1.0, 1.0);
  vec3 groundBounce = mix(vec3(0.16, 0.16, 0.10), vec3(0.26, 0.15, 0.06), uSeasonAutumn);
  ir += groundBounce * (0.55 - 0.45 * worldNY) * (1.0 - uTreeNight * 0.85);
  o += ir * alb * (0.30 + 0.70 * sky) * (1.0 + thin * 0.48) + ir * gloss * 0.36 * sky;
  return o * RECIPROCAL_PI;
}
`;

function attachFoliageShader(
  mat: THREE.MeshStandardMaterial,
  species: 'maple' | 'pine',
  cacheKey: string,
): void {
  const isMaple = species === 'maple';
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeRender = () => {
    syncSharedWindClock();
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeTime = SHARED_TREE_UNIFORMS.uTreeTime;
    shader.uniforms.uTreeWind = SHARED_TREE_UNIFORMS.uTreeWind;
    shader.uniforms.uTreeNight = SHARED_TREE_UNIFORMS.uTreeNight;
    shader.uniforms.uTreeWet = SHARED_TREE_UNIFORMS.uTreeWet;
    shader.uniforms.uTreeSnowMix = isMaple
      ? SHARED_TREE_UNIFORMS.uMapleSnowMix
      : SHARED_TREE_UNIFORMS.uPineSnowMix;
    shader.uniforms.uTreeSnowColor = isMaple
      ? SHARED_TREE_UNIFORMS.uMapleSnowColor
      : SHARED_TREE_UNIFORMS.uPineSnowColor;
    shader.uniforms.uSeasonAutumn = SHARED_TREE_UNIFORMS.uSeasonAutumn;
    shader.uniforms.uSeasonSpring = SHARED_TREE_UNIFORMS.uSeasonSpring;
    shader.uniforms.uSeasonWinterBare = SHARED_TREE_UNIFORMS.uSeasonWinterBare;
    shader.uniforms.tTilt = isMaple
      ? SHARED_TREE_UNIFORMS.uMapleTilt
      : SHARED_TREE_UNIFORMS.uPineTilt;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aCardCenter;
attribute vec4 aTreeMeta;
uniform float uTreeTime;
uniform float uTreeWind;
uniform float uSeasonWinterBare;
varying float vTreeUp;
varying float vTreeSky;
varying float vTreeInstSeed;
varying float vTreeShimmer;
varying float vCrownHeight;
${TREE_SHARED_VERTEX_HELPER}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
vTreeUp = objectNormal.y;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float instSeed;
vec2 originXZ = mtlTreeOriginXZ(instSeed);
vTreeInstSeed = instSeed;
vTreeSky = aTreeMeta.y;
vCrownHeight = clamp((position.y - 2.2) / 6.5, 0.0, 1.0);

// Keep 100% constant foliage card count and scale across all distances so leaves never pop in
// or inflate/deflate as you ride up to any tree (collapse only bare winter maples).
float keepScale = 1.0;
${isMaple ? 'if (uSeasonWinterBare > 0.5) keepScale = 0.0;' : ''}
transformed = mix(aCardCenter, transformed, keepScale);

float gust, windPhase;
mtlApplyTreeVariationAndWind(transformed, originXZ, instSeed, aTreeMeta.z, uTreeTime, uTreeWind, gust, windPhase);

// Per-card high-frequency leaf tip flutter (boris mat.js)
float qFlut = dot(aCardCenter, vec3(1.7, 0.9, 2.3)) + windPhase;
vec3 flutter = vec3(
  sin(uTreeTime * 1.35 + qFlut),
  sin(uTreeTime * 1.95 + qFlut * 1.7) * 0.5,
  cos(uTreeTime * 1.15 + qFlut * 1.3)
) * 0.032 + vec3(
  sin(uTreeTime * 4.6 + qFlut * 8.5),
  sin(uTreeTime * 5.8 + qFlut * 7.0),
  cos(uTreeTime * 5.2 + qFlut * 8.0)
) * 0.020 * aTreeMeta.w * gust;
transformed += flutter * uTreeWind * gust * min(1.0, aTreeMeta.z * 3.0) * step(0.01, keepScale);
vTreeShimmer = aTreeMeta.w * gust * uTreeWind * sin(uTreeTime * 5.8 + dot(aCardCenter, vec3(31.0, 17.0, 23.0)));`,
      );

    const seasonalBlock = isMaple
      ? /* glsl */ `
// Calibrated LINEAR-RGB seasonal Montreal Sugar Maple palette (crimson, scarlet, burnt orange, gold, + green holdouts)
vec3 sssTint = vec3(1.22, 1.36, 0.42);
if (uSeasonAutumn > 0.01) {
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  // Preserve organic dark-behind / bright-front leaf contrast without crushing shadowed crimson leaves
  float shade = clamp(luma * 3.35 + 0.14, 0.28, 1.42);
  float sunEdge = smoothstep(0.28, 0.90, vTreeSky * 0.72 + vCrownHeight * 0.35);

  // Rich deeply-saturated linear RGB values tuned for ACESFilmic (velvety crimson, fiery orange, warm gold!)
  vec3 crimson = mix(vec3(0.24, 0.020, 0.012), vec3(0.48, 0.042, 0.015), sunEdge) * shade;
  vec3 scarlet = mix(vec3(0.32, 0.042, 0.012), vec3(0.60, 0.110, 0.015), sunEdge) * shade;
  vec3 burntOrange = mix(vec3(0.36, 0.082, 0.012), vec3(0.62, 0.200, 0.018), sunEdge) * shade;
  vec3 goldenMaple = mix(vec3(0.40, 0.205, 0.016), vec3(0.66, 0.385, 0.026), sunEdge) * shade;
  vec3 russetMix = mix(diffuseColor.rgb * vec3(1.16, 0.90, 0.44), burntOrange, sunEdge * 0.85);

  float h1 = fract(vTreeInstSeed * 3.713);
  vec3 fallCol =
    h1 < 0.25 ? crimson :
    h1 < 0.50 ? scarlet :
    h1 < 0.74 ? burntOrange :
    h1 < 0.90 ? goldenMaple :
                russetMix;

  // Keep ~10% deep green/olive holdouts for authentic October Montreal contrast
  float holdout = vTreeInstSeed > 0.90 ? 0.22 : 0.96;
  // Don't recolor woody brown twigs inside the maple spray (gThin < 0.08 identifies wood!)
  float isLeaf = smoothstep(0.05, 0.22, gThin);
  diffuseColor.rgb = mix(diffuseColor.rgb, fallCol, uSeasonAutumn * holdout * isLeaf);
  vec3 fallSSS = h1 < 0.50 ? vec3(1.65, 0.62, 0.20) : vec3(1.55, 1.10, 0.24);
  sssTint = mix(sssTint, fallSSS, uSeasonAutumn * holdout);
} else if (uSeasonSpring > 0.01) {
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float isLeaf = smoothstep(0.05, 0.22, gThin);
  vec3 freshGreen = diffuseColor.rgb * vec3(1.06, 1.20, 0.84);
  vec3 blossom = vec3(0.68, 0.46, 0.50) * clamp(luma * 3.2 + 0.35, 0.4, 1.25);
  vec3 springCol = vTreeInstSeed > 0.84 ? blossom : freshGreen;
  diffuseColor.rgb = mix(diffuseColor.rgb, springCol, uSeasonSpring * 0.76 * isLeaf);
}
float mapleSnowMask = smoothstep(0.72, 0.96, vTreeUp) * smoothstep(0.66, 0.97, vTreeSky) * 0.50;
diffuseColor.rgb = mix(diffuseColor.rgb, uTreeSnowColor * 0.64, uTreeSnowMix * mapleSnowMask);`
      : /* glsl */ `
// Mount Royal Eastern White Pine (Pinus strobus): deep authentic boreal blue-green retained year-round
// with only a subtle frost/snow dusting perched on the very top sky-exposed bough edges
float isNeedle = smoothstep(0.05, 0.20, gThin);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.68, 0.78), isNeedle);
vec3 sssTint = vec3(0.75, 1.18, 0.82);
float pineSnowMask = smoothstep(0.80, 0.98, vTreeUp) * smoothstep(0.76, 0.99, vTreeSky) * 0.48;
diffuseColor.rgb = mix(diffuseColor.rgb, uTreeSnowColor * 0.64, uTreeSnowMix * pineSnowMask);`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D tTilt;
uniform float uTreeNight;
uniform float uTreeWet;
uniform float uTreeSnowMix;
uniform vec3 uTreeSnowColor;
uniform float uSeasonAutumn;
uniform float uSeasonSpring;
uniform float uSeasonWinterBare;
varying float vTreeUp;
varying float vTreeSky;
varying float vTreeInstSeed;
varying float vTreeShimmer;
varying float vCrownHeight;`,
      )
      .replace(
        '#include <shadowmap_pars_fragment>',
        `#include <shadowmap_pars_fragment>\n${TREE_GREEN_LIGHT_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `float gThin = 0.56;
float gGloss = 0.055;
vec3 gTilt = vec3(0.0);
vec3 rawFaceCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));
vec3 gFace = dot(rawFaceCross, rawFaceCross) > 1e-10 ? normalize(rawFaceCross) : normalize(vNormal);
#ifdef USE_MAP
  ${isMaple ? 'if (uSeasonWinterBare > 0.5) discard;' : ''}
  vec4 sampledDiffuseColor = texture2D(map, vMapUv, -0.22);
  // Clean opaque alpha-cutout discard (diffuseColor.a = 1.0):
  // avoids fractional alpha leaking the pale page background through non-MSAA N8AO/OutputPass.
  if (sampledDiffuseColor.a < ${LEAF_ALPHA_TEST.toFixed(2)}) discard;
  vec3 kTilt = texture2D(tTilt, vMapUv, -0.22).rgb;
  gTilt = vec3(kTilt.xy * 2.0 - 1.0 + vec2(vTreeShimmer * 0.25, vTreeShimmer * 0.18), 0.0) * 1.15;
  gThin = kTilt.z;
  gGloss = mix(0.055, 0.14, uTreeWet) * smoothstep(0.06, 0.25, gThin);
  diffuseColor.rgb *= sampledDiffuseColor.rgb * mix(1.0, 0.80, uTreeWet);
  diffuseColor.a = 1.0;
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${seasonalBlock}`,
      )
      .replace('#include <alphatest_fragment>', '')
      .replace(
        '#include <normal_fragment_begin>',
        `// Volumetric crown normal without backface flip (boris mat.js) + per-leaf 3D tilt normal perturbation
vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;
float faceDirection = 1.0;
normal = normalize(normal + (viewMatrix * vec4(gTilt.x, gTilt.y * 0.35, gTilt.y, 0.0)).xyz * 0.72);`,
      )
      .replace('#include <lights_physical_fragment>', '')
      .replace(
        '#include <lights_fragment_begin>',
        `reflectedLight.directDiffuse = mtlGreenLight(
  diffuseColor.rgb,
  normal,
  normalize(vViewPosition),
  gThin,
  vTreeSky,
  gGloss * vTreeSky,
  -vViewPosition,
  normalize(gFace + gTilt * 0.45),
  sssTint
);`,
      )
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <aomap_fragment>', '');
  };
}

/**
 * Shadow-map depth material with synchronized wind sway, winter bare-maple discard,
 * and 32% rank thinning (scales surviving cards 1.55x -> slashes shadow alpha-test cost ~68%!).
 */
function attachFoliageDepthShader(
  depthMat: THREE.MeshDepthMaterial,
  isMaple: boolean,
  cacheKey: string,
): void {
  depthMat.customProgramCacheKey = () => cacheKey;
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeTime = SHARED_TREE_UNIFORMS.uTreeTime;
    shader.uniforms.uTreeWind = SHARED_TREE_UNIFORMS.uTreeWind;
    shader.uniforms.uSeasonWinterBare = SHARED_TREE_UNIFORMS.uSeasonWinterBare;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aCardCenter;
attribute vec4 aTreeMeta;
uniform float uTreeTime;
uniform float uTreeWind;
uniform float uSeasonWinterBare;
${TREE_SHARED_VERTEX_HELPER}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float instSeed;
vec2 originXZ = mtlTreeOriginXZ(instSeed);
float keep = 0.28;
float cardRank = aTreeMeta.x;
float keepScale = clamp((keep - cardRank * 0.94) / 0.06, 0.0, 1.0) * 1.66;
${isMaple ? 'if (uSeasonWinterBare > 0.5) keepScale = 0.0;' : ''}
transformed = mix(aCardCenter, transformed, keepScale);
float gust, windPhase;
mtlApplyTreeVariationAndWind(transformed, originXZ, instSeed, aTreeMeta.z, uTreeTime, uTreeWind, gust, windPhase);`,
      );

    if (isMaple) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSeasonWinterBare;')
        .replace(
          '#include <alphatest_fragment>',
          `if (uSeasonWinterBare > 0.5) discard;
#include <alphatest_fragment>`,
        );
    }
  };
}

/**
 * Synchronized organic bark shader: matches canopy lean/wind sway identically,
 * collapses tiny tertiary twigs beyond 55m, and accumulates soft snow on upward-facing winter limbs.
 */
function attachBarkShader(
  mat: THREE.MeshStandardMaterial,
  species: 'maple' | 'pine',
  cacheKey: string,
): void {
  const isMaple = species === 'maple';
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeTime = SHARED_TREE_UNIFORMS.uTreeTime;
    shader.uniforms.uTreeWind = SHARED_TREE_UNIFORMS.uTreeWind;
    shader.uniforms.uTreeSnowMix = isMaple
      ? SHARED_TREE_UNIFORMS.uMapleSnowMix
      : SHARED_TREE_UNIFORMS.uPineSnowMix;
    shader.uniforms.uTreeSnowColor = isMaple
      ? SHARED_TREE_UNIFORMS.uMapleSnowColor
      : SHARED_TREE_UNIFORMS.uPineSnowColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aTreeMeta;
uniform float uTreeTime;
uniform float uTreeWind;
varying float vBarkUp;
${TREE_SHARED_VERTEX_HELPER}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
vBarkUp = objectNormal.y;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float instSeed;
vec2 originXZ = mtlTreeOriginXZ(instSeed);
float gust, windPhase;
mtlApplyTreeVariationAndWind(transformed, originXZ, instSeed, aTreeMeta.z, uTreeTime, uTreeWind, gust, windPhase);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTreeSnowMix;
uniform vec3 uTreeSnowColor;
varying float vBarkUp;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// Subtle frost dusting perched only on upward-facing trunk forks & top limb edges (keeps bark dark wood)
diffuseColor.rgb = mix(diffuseColor.rgb, uTreeSnowColor * 0.68, uTreeSnowMix * smoothstep(0.65, 0.94, vBarkUp) * 0.24);`,
      );
  };
}

// ============================================================================
// 8. CALIBRATED PER-INSTANCE COLOR TINTING (keeps linear headroom, zero blowout!)
// ============================================================================

const MAPLE_TINT_SUMMER: readonly [number, number, number][] = [
  [0.86, 0.98, 0.84], // lush Montreal park emerald
  [0.95, 1.04, 0.86], // sunlit Sugar Maple green
  [1.04, 1.08, 0.80], // warm lime-emerald crown
  [0.78, 0.92, 0.80], // deep shaded forest maple
  [0.90, 1.00, 0.92], // cool soft sage-emerald
];

const MAPLE_TINT_EARLY_WARM: readonly [number, number, number][] = [
  [1.14, 0.98, 0.72], // subtle early sun-kissed warm maple
  [1.08, 0.96, 0.76], // golden-tinted summer crown
];

export function applyMapleInstanceTints(
  mesh: THREE.InstancedMesh,
  rawLinearColors: Float32Array,
): void {
  const count = Math.floor(rawLinearColors.length / 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = rawLinearColors[i * 3];
    const g = rawLinearColors[i * 3 + 1];
    const b = rawLinearColors[i * 3 + 2];
    const h = Math.abs(Math.floor(r * 731 + g * 1397 + b * 2113 + i * 31));
    if (r > g) {
      const [ar, ag, ab] = MAPLE_TINT_EARLY_WARM[h % MAPLE_TINT_EARLY_WARM.length];
      tmp.setRGB(ar, ag, ab);
    } else {
      const [tr, tg, tb] = MAPLE_TINT_SUMMER[h % MAPLE_TINT_SUMMER.length];
      tmp.setRGB(tr, tg, tb);
    }
    mesh.setColorAt(i, tmp);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

const CONIFER_TINT_VARIATIONS: readonly [number, number, number][] = [
  [0.88, 0.96, 0.94], // deep boreal pine
  [0.96, 1.04, 0.98], // sunlit Eastern White Pine
  [0.86, 1.00, 1.10], // Mount Royal silver-blue pine
  [0.82, 0.92, 0.88], // shaded woodland conifer
];

export function applyConiferInstanceTints(
  mesh: THREE.InstancedMesh,
  rawLinearColors: Float32Array,
): void {
  const count = Math.floor(rawLinearColors.length / 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = rawLinearColors[i * 3];
    const g = rawLinearColors[i * 3 + 1];
    const b = rawLinearColors[i * 3 + 2];
    const h = Math.abs(Math.floor(r * 911 + g * 1741 + b * 2503 + i * 37));
    const [tr, tg, tb] = CONIFER_TINT_VARIATIONS[h % CONIFER_TINT_VARIATIONS.length];
    tmp.setRGB(tr, tg, tb);
    mesh.setColorAt(i, tmp);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// ============================================================================
// 9. MAIN FACTORY: createRealisticTreeAssets()
// ============================================================================

export function createRealisticTreeAssets(): RealisticTreeAssets {
  let disposed = false;
  const localFallbackTextures: THREE.Texture[] = [];

  const mapleGeos = buildSugarMapleGeometries();
  const pineGeos = buildMountRoyalPineGeometries();

  // Instant frame-1 fallbacks (null in Node/Vitest -> solid vertex-colored fallback!)
  const mapleLeafFallback = sharedBank.mapleLeaf ? null : createMapleLeafClusterTexture();
  const pineLeafFallback = sharedBank.pineLeaf ? null : createPineBoughTexture();
  const mapleBarkFallback = sharedBank.mapleBarkDiff ? null : createProceduralBarkFallback('maple');
  const pineBarkFallback = sharedBank.pineBarkDiff ? null : createProceduralBarkFallback('pine');
  for (const t of [mapleLeafFallback, pineLeafFallback, mapleBarkFallback, pineBarkFallback]) {
    if (t) localFallbackTextures.push(t);
  }

  const mapleTrunkMat = new THREE.MeshStandardMaterial({
    color: sharedBank.mapleBarkDiff || mapleBarkFallback ? 0xffffff : 0x6b5645,
    map: sharedBank.mapleBarkDiff ?? mapleBarkFallback,
    normalMap: sharedBank.mapleBarkNor,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: sharedBank.mapleBarkRough,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.36,
  });
  attachBarkShader(mapleTrunkMat, 'maple', 'mtl-maple-bark-v4');

  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: sharedBank.pineBarkDiff || pineBarkFallback ? 0xffffff : 0x5c4332,
    map: sharedBank.pineBarkDiff ?? pineBarkFallback,
    normalMap: sharedBank.pineBarkNor,
    normalScale: new THREE.Vector2(1.12, 1.12),
    roughnessMap: sharedBank.pineBarkRough,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.34,
  });
  attachBarkShader(pineTrunkMat, 'pine', 'mtl-pine-bark-v4');

  const mapleCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sharedBank.mapleLeaf ?? mapleLeafFallback,
    alphaTest: LEAF_ALPHA_TEST,
    alphaToCoverage: false,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.52,
  });
  attachFoliageShader(mapleCanopyMat, 'maple', 'mtl-maple-boris-v4');

  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sharedBank.pineLeaf ?? pineLeafFallback,
    alphaTest: LEAF_ALPHA_TEST,
    alphaToCoverage: false,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.46,
  });
  attachFoliageShader(pineCanopyMat, 'pine', 'mtl-pine-boris-v4');

  const mapleDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: sharedBank.mapleLeaf ?? mapleLeafFallback,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
  });
  attachFoliageDepthShader(mapleDepthMat, true, 'mtl-maple-depth-v3');

  const pineDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: sharedBank.pineLeaf ?? pineLeafFallback,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
  });
  attachFoliageDepthShader(pineDepthMat, false, 'mtl-pine-depth-v3');

  const record: TreeInstanceRecord = {
    mapleTrunkMat,
    mapleCanopyMat,
    mapleDepthMat,
    pineTrunkMat,
    pineCanopyMat,
    pineDepthMat,
  };
  activeTreeInstances.add(record);
  applyLoadedTexturesToRecord(record);
  ensureShared2KTexturesLoading();

  const tmpColor = new THREE.Color();
  const tmpFrost = new THREE.Color();
  let lastSeason: WorldSeason = 'autumn';

  const updateMood = (
    snowFactor: number,
    isNight: boolean,
    isGolden = false,
    isRain = false,
    season?: WorldSeason,
  ): void => {
    syncSharedWindClock();
    if (season) lastSeason = season;

    const snowClamped = clamp(snowFactor, 0, 1);
    const isWinter = lastSeason === 'winter';
    const isAutumn = lastSeason === 'autumn';
    const isSpring = lastSeason === 'spring';

    SHARED_TREE_UNIFORMS.uTreeNight.value = isNight ? 1.0 : 0.0;
    SHARED_TREE_UNIFORMS.uTreeWet.value = isRain ? 1.0 : 0.0;
    SHARED_TREE_UNIFORMS.uTreeWind.value = isRain ? 1.32 : isWinter ? 0.92 : isNight ? 0.48 : 0.78;
    SHARED_TREE_UNIFORMS.uSeasonAutumn.value = isAutumn ? 1.0 : 0.0;
    SHARED_TREE_UNIFORMS.uSeasonSpring.value = isSpring ? 1.0 : 0.0;
    SHARED_TREE_UNIFORMS.uSeasonWinterBare.value = isWinter ? 1.0 : 0.0;
    SHARED_TREE_UNIFORMS.uMapleSnowColor.value.setHex(isNight ? 0x6b8096 : 0xe4edf6);
    SHARED_TREE_UNIFORMS.uMapleSnowMix.value = (isWinter ? Math.max(snowClamped, 0.60) : snowClamped) * 0.20;
    SHARED_TREE_UNIFORMS.uPineSnowColor.value.setHex(isNight ? 0x64798f : 0xe0eaf4);
    SHARED_TREE_UNIFORMS.uPineSnowMix.value = (isWinter ? Math.max(snowClamped, 0.60) : snowClamped) * 0.20;

    // Update ALL live tree instances (keeps heroDistricts Roddick Gates maples synced with chunks!)
    for (const rec of activeTreeInstances) {
      rec.mapleDepthMat.opacity = isWinter ? 0 : 1;

      tmpColor.setHex(isNight ? 0x4f6659 : isRain ? 0xcadbd2 : isGolden ? 0xffe4c2 : 0xffffff);
      tmpFrost.setHex(isNight ? 0x8ea2b8 : 0xe4edf6);
      tmpColor.lerp(tmpFrost, snowClamped * 0.05);
      rec.mapleCanopyMat.color.copy(tmpColor);
      rec.mapleCanopyMat.roughness = isRain ? 0.62 : 0.84;

      tmpColor.setHex(isNight ? 0x42574d : isRain ? 0xc2d6ca : isGolden ? 0xf5dfbe : 0xffffff);
      tmpFrost.setHex(isNight ? 0x7c92a8 : 0xdce6f0);
      tmpColor.lerp(tmpFrost, snowClamped * 0.04);
      rec.pineCanopyMat.color.copy(tmpColor);
      rec.pineCanopyMat.roughness = isRain ? 0.66 : 0.86;

      const mapleBarkBase = rec.mapleTrunkMat.map ? 0xffffff : 0x6b5645;
      tmpColor.setHex(mapleBarkBase);
      if (isNight) tmpColor.multiplyScalar(0.52);
      else if (isRain) tmpColor.multiplyScalar(0.74);
      else if (isGolden) tmpColor.multiply(tmpFrost.setHex(0xffe9cf));
      rec.mapleTrunkMat.color.copy(tmpColor);
      rec.mapleTrunkMat.roughness = isRain ? 0.76 : 0.94;

      const pineBarkBase = rec.pineTrunkMat.map ? 0xffffff : 0x5c4332;
      tmpColor.setHex(pineBarkBase);
      if (isNight) tmpColor.multiplyScalar(0.50);
      else if (isRain) tmpColor.multiplyScalar(0.72);
      else if (isGolden) tmpColor.multiply(tmpFrost.setHex(0xffe9cf));
      rec.pineTrunkMat.color.copy(tmpColor);
      rec.pineTrunkMat.roughness = isRain ? 0.78 : 0.95;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    activeTreeInstances.delete(record);

    mapleGeos.trunkGeo.dispose();
    mapleGeos.canopyGeo.dispose();
    pineGeos.trunkGeo.dispose();
    pineGeos.canopyGeo.dispose();

    mapleTrunkMat.dispose();
    mapleCanopyMat.dispose();
    mapleDepthMat.dispose();
    pineTrunkMat.dispose();
    pineCanopyMat.dispose();
    pineDepthMat.dispose();

    for (const tex of localFallbackTextures) {
      tex.dispose();
    }
    localFallbackTextures.length = 0;

    disposeSharedBankIfUnused();
  };

  return {
    mapleTrunkGeo: mapleGeos.trunkGeo,
    mapleCanopyGeo: mapleGeos.canopyGeo,
    pineTrunkGeo: pineGeos.trunkGeo,
    pineCanopyGeo: pineGeos.canopyGeo,
    mapleTrunkMat,
    mapleCanopyMat,
    mapleDepthMat,
    pineTrunkMat,
    pineCanopyMat,
    pineDepthMat,
    updateMood,
    dispose,
  };
}
