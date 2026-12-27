import * as THREE from 'three';

/**
 * Ultra-realistic procedural articulated dog library for Montréal.
 *
 * Quadruped Catmull-Rom lofting, volumetric fur-tuft sculpting, procedural directional
 * hair diffuse/bump textures, seamless 4-bone SkinnedMesh flexible spine, 2-segment
 * analytical inverse kinematics (shoulders/elbows/wrists and hips/stifles/hocks), and
 * 2-segment wave tail physics adapted from boris-bikes `src/models/red_fox.js` (MIT License).
 */

export type DogBreed =
  | 'golden-retriever'
  | 'french-bulldog'
  | 'siberian-husky'
  | 'corgi'
  | 'poodle'
  | 'dachshund'
  | 'shiba-inu'
  | 'border-collie';

export const DOG_BREEDS: readonly DogBreed[] = [
  'golden-retriever',
  'french-bulldog',
  'siberian-husky',
  'corgi',
  'poodle',
  'dachshund',
  'shiba-inu',
  'border-collie',
];

export interface DogBreedSpec {
  breed: DogBreed;
  label: string;
  bodyColor: number;
  saddleColor: number;
  chestColor: number;
  earColor: number;
  innerEarColor: number;
  eyeIrisColor: number;
  noseColor: number;
  roughness: number;
  bodyLength: number;
  bodyHeight: number;
  bodyWidth: number;
  legHeight: number;
  legRadius: number;
  headRadius: number;
  snoutLength: number;
  earStyle: 'floppy' | 'bat' | 'pointed' | 'long-flop' | 'semi-flop';
  tailStyle: 'feathered' | 'nub' | 'curled' | 'pom' | 'slim';
  collarY: number;
  collarZ: number;
  feathering: number;
  hasPuffChest?: boolean;
  hasMask?: boolean;
  hasHuskyMask?: boolean;
  hasWhiteBlaze?: boolean;
  hasWhitePaws?: boolean;
  hasTanPoints?: boolean;
  hasUrajiro?: boolean;
  hasTonguePeek?: boolean;
  scale: number;
}

const BREED_SPECS: Record<DogBreed, DogBreedSpec> = {
  'golden-retriever': {
    breed: 'golden-retriever',
    label: 'Golden Retriever',
    bodyColor: 0xdfa958,
    saddleColor: 0xc58639,
    chestColor: 0xf7e7c2,
    earColor: 0xc98a40, // Warm golden-honey ears matching coat (not harsh dark brown)
    innerEarColor: 0xe3b888,
    eyeIrisColor: 0x4d280f,
    noseColor: 0x161211,
    roughness: 0.84,
    bodyLength: 0.68,
    bodyHeight: 0.27,
    bodyWidth: 0.255,
    legHeight: 0.36,
    legRadius: 0.036,
    headRadius: 0.114,
    snoutLength: 0.112,
    earStyle: 'floppy',
    tailStyle: 'feathered',
    collarY: 0.51,
    collarZ: 0.31,
    feathering: 1.0,
    hasTonguePeek: true,
    scale: 1.02,
  },
  'french-bulldog': {
    breed: 'french-bulldog',
    label: 'French Bulldog',
    bodyColor: 0xd9bc96,
    saddleColor: 0xc29e74,
    chestColor: 0xf5efe6,
    earColor: 0x2d2520,
    innerEarColor: 0xc99c92,
    eyeIrisColor: 0x28170b,
    noseColor: 0x151212,
    roughness: 0.72,
    bodyLength: 0.40,
    bodyHeight: 0.21,
    bodyWidth: 0.235,
    legHeight: 0.19,
    legRadius: 0.033,
    headRadius: 0.108,
    snoutLength: 0.036,
    earStyle: 'bat',
    tailStyle: 'nub',
    collarY: 0.31,
    collarZ: 0.18,
    feathering: 0.0,
    hasMask: true,
    scale: 0.98,
  },
  'siberian-husky': {
    breed: 'siberian-husky',
    label: 'Siberian Husky',
    bodyColor: 0x485160,
    saddleColor: 0x232833,
    chestColor: 0xf6f8fb,
    earColor: 0x2b313c,
    innerEarColor: 0xe6dfd8,
    eyeIrisColor: 0x6ecbff, // Iconic striking ice-blue Husky eyes!
    noseColor: 0x151417,
    roughness: 0.85,
    bodyLength: 0.66,
    bodyHeight: 0.25,
    bodyWidth: 0.24,
    legHeight: 0.37,
    legRadius: 0.034,
    headRadius: 0.108,
    snoutLength: 0.114,
    earStyle: 'pointed',
    tailStyle: 'curled',
    collarY: 0.52,
    collarZ: 0.30,
    feathering: 0.82,
    hasHuskyMask: true,
    hasWhitePaws: true,
    hasTonguePeek: true,
    scale: 1.02,
  },
  'border-collie': {
    breed: 'border-collie',
    label: 'Border Collie',
    bodyColor: 0x1f2229,
    saddleColor: 0x13161b,
    chestColor: 0xf7f8fa,
    earColor: 0x1b1e24,
    innerEarColor: 0x8f7a74,
    eyeIrisColor: 0x683c18,
    noseColor: 0x141315,
    roughness: 0.83,
    bodyLength: 0.63,
    bodyHeight: 0.23,
    bodyWidth: 0.22,
    legHeight: 0.34,
    legRadius: 0.031,
    headRadius: 0.102,
    snoutLength: 0.110,
    earStyle: 'semi-flop',
    tailStyle: 'feathered',
    collarY: 0.47,
    collarZ: 0.28,
    feathering: 0.78,
    hasWhiteBlaze: true,
    hasWhitePaws: true,
    scale: 1.0,
  },
  corgi: {
    breed: 'corgi',
    label: 'Corgi',
    bodyColor: 0xd97d36,
    saddleColor: 0xb85e22,
    chestColor: 0xfaf6ef,
    earColor: 0xc96e2c,
    innerEarColor: 0xdca99a,
    eyeIrisColor: 0x3b200e,
    noseColor: 0x151212,
    roughness: 0.83,
    bodyLength: 0.55,
    bodyHeight: 0.19,
    bodyWidth: 0.215,
    legHeight: 0.155,
    legRadius: 0.03,
    headRadius: 0.098,
    snoutLength: 0.092,
    earStyle: 'bat',
    tailStyle: 'nub',
    collarY: 0.28,
    collarZ: 0.24,
    feathering: 0.52,
    hasWhiteBlaze: true,
    hasWhitePaws: true,
    hasTonguePeek: true,
    scale: 0.98,
  },
  poodle: {
    breed: 'poodle',
    label: 'Poodle',
    bodyColor: 0xedd6b5,
    saddleColor: 0xdec097,
    chestColor: 0xf8f1e6,
    earColor: 0xe2c49c,
    innerEarColor: 0xd9b399,
    eyeIrisColor: 0x26160c,
    noseColor: 0x161313,
    roughness: 0.93,
    bodyLength: 0.50,
    bodyHeight: 0.21,
    bodyWidth: 0.19,
    legHeight: 0.34,
    legRadius: 0.025,
    headRadius: 0.094,
    snoutLength: 0.102,
    earStyle: 'floppy',
    tailStyle: 'pom',
    collarY: 0.48,
    collarZ: 0.23,
    feathering: 0.68,
    hasPuffChest: true,
    scale: 0.98,
  },
  dachshund: {
    breed: 'dachshund',
    label: 'Dachshund',
    bodyColor: 0x5c311c,
    saddleColor: 0x3d1e10,
    chestColor: 0xbd743d,
    earColor: 0x472313,
    innerEarColor: 0x7c4832,
    eyeIrisColor: 0x341c0d,
    noseColor: 0x161110,
    roughness: 0.66,
    bodyLength: 0.58,
    bodyHeight: 0.15,
    bodyWidth: 0.155,
    legHeight: 0.118,
    legRadius: 0.024,
    headRadius: 0.082,
    snoutLength: 0.105,
    earStyle: 'long-flop',
    tailStyle: 'slim',
    collarY: 0.22,
    collarZ: 0.25,
    feathering: 0.04,
    hasTanPoints: true,
    scale: 0.96,
  },
  'shiba-inu': {
    breed: 'shiba-inu',
    label: 'Shiba Inu',
    bodyColor: 0xd88238,
    saddleColor: 0xba6522,
    chestColor: 0xf8f0e0,
    earColor: 0xc46e28,
    innerEarColor: 0xefd7c0,
    eyeIrisColor: 0x321c0d,
    noseColor: 0x151212,
    roughness: 0.84,
    bodyLength: 0.51,
    bodyHeight: 0.21,
    bodyWidth: 0.205,
    legHeight: 0.27,
    legRadius: 0.028,
    headRadius: 0.098,
    snoutLength: 0.086,
    earStyle: 'pointed',
    tailStyle: 'curled',
    collarY: 0.40,
    collarZ: 0.23,
    feathering: 0.55,
    hasUrajiro: true,
    hasWhitePaws: true,
    scale: 0.98,
  },
};

const COLLAR_COLORS = [0xb92c34, 0x1f5f9e, 0x206f44, 0x6c3d22, 0x6f328c] as const;

interface LegKinematics {
  P: [number, number];
  K: [number, number];
  F: [number, number];
  x: number;
  a: number;
  b: number;
  t1: number;
  t2: number;
  t0: number;
  isFront: boolean;
}

interface BreedKinematics {
  front: LegKinematics;
  hind: LegKinematics;
  /** Spine bone rest positions in dog-root space [y, z] */
  chestBoneYZ: [number, number];
  lumbarBoneYZ: [number, number];
  pelvisBoneYZ: [number, number];
  neckBoneYZ: [number, number];
  headYZ: [number, number];
  tailYZ: [number, number];
  tail2Offset: [number, number, number];
  baseBodyY: number;
  seatDrop: number;
  seatBodyPitch: number;
  seatLumbarPitch: number;
  seatPelvisPitch: number;
  strideReach: number;
  pawLiftFront: number;
  pawLiftHind: number;
}

interface CachedBreedAssets {
  kin: BreedKinematics;
  trunkGeo: THREE.BufferGeometry;
  headFurGeo: THREE.BufferGeometry;
  headShinyGeo: THREE.BufferGeometry | null;
  headCatchlightGeo: THREE.BufferGeometry | null;
  headTongueGeo: THREE.BufferGeometry | null;
  earLeftGeo: THREE.BufferGeometry;
  earRightGeo: THREE.BufferGeometry;
  earLeftPivot: [number, number, number];
  earRightPivot: [number, number, number];
  frontUpperGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  frontLowerGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  hindUpperGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  hindLowerGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  tail1Geo: THREE.BufferGeometry;
  tail2Geo: THREE.BufferGeometry | null;
  collarGeo: THREE.BufferGeometry;
  tagGeo: THREE.BufferGeometry;
  collarLocalOnNeck: [number, number, number];
  collarRotX: number;
  tagLocalOnNeck: [number, number, number];
  furMat: THREE.MeshStandardMaterial;
}

export interface ArticulatedDogRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  tailPivot: THREE.Group;
  /** [frontLeft, frontRight, backLeft, backRight] upper leg pivots */
  legs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  /** [frontLeftLower, frontRightLower, backLeftLower, backRightLower] lower leg pivots */
  lowerLegs?: [THREE.Group | null, THREE.Group | null, THREE.Group | null, THREE.Group | null];
  /** Flexible spine bones: [chestBone, lumbarBone, pelvisBone, neckBone] */
  spineBones?: [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  /** Secondary tail tip pivot for fluid wave propagation */
  tail2Pivot?: THREE.Group | null;
  /** Expressive ear pivots for subtle trot bounce */
  earPivots?: [THREE.Group, THREE.Group];
  breed: DogBreed;
  baseBodyY: number;
  collarLocalPos: THREE.Vector3;
  leashMesh: THREE.Mesh | null;
  seed?: number;
}

export interface DogModelLibraryOptions {
  isLowQuality?: boolean;
}

// ============================================================================
// Pure deterministic math & organic lofting helpers (boris-bikes red_fox style)
// ============================================================================

const TAU = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function frac(v: number): number {
  return v - Math.floor(v);
}

function hash2(a: number, b: number): number {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

function rnd1(i: number): number {
  const h = Math.sin(i * 127.1 + 3.7) * 43758.5453;
  return h - Math.floor(h);
}

function cr(a: number, b: number, d: number, e: number, t: number): number {
  return (
    0.5 *
    (2 * b +
      (d - a) * t +
      (2 * a - 5 * b + 4 * d - e) * t * t +
      (3 * b - a - 3 * d + e) * t * t * t)
  );
}

/** Angle in YZ plane from straight down (-Y); positive tilts toward -Z (backward), negative toward +Z (forward). */
function legAng(dy: number, dz: number): number {
  return Math.atan2(-dz, -dy);
}

function jitterPos(x: number, y: number, z: number): number {
  return hash2(Math.round(x * 900), Math.round(y * 900) * 7 + Math.round(z * 900) * 131) - 0.5;
}

interface LoftSample {
  x: number;
  y: number;
  z: number;
  cs: number;
  sn: number;
  t: number;
  ty: number;
  tz: number;
  ny: number;
  nz: number;
  cx: number;
  cy: number;
  cz: number;
}

type LoftKey = [number, number, number, number, number, number?]; // [y, z, halfWidth, upR, downR, xOffset?]
type SkinWeightFn = (t: number) => [number, number, number, number, number, number, number, number];

interface LoftBuilder {
  readonly geo: THREE.BufferGeometry;
  evalSurface: (t: number, a: number) => LoftSample;
  tufts: (
    count: number,
    t0: number,
    t1: number,
    a0: number,
    a1: number,
    len: number,
    halfWidth: number,
    lift: number,
    seed?: number,
    tipBoost?: number,
  ) => void;
}

/**
 * Catmull-Rom organic cross-section lofter with outward-oriented smooth normals,
 * hair-flow UVs, vertex coloring, optional 4-bone skinning weights, and sculpted 3D fur tufts.
 */
function createLoft(
  keys: LoftKey[],
  nIn: number,
  segIn: number,
  colorFn: (out: THREE.Color, p: LoftSample) => void,
  opts: {
    ref?: 'y' | 'z';
    sq?: number;
    flow?: number;
    around?: number;
    tile?: number;
    far?: boolean;
    skinFn?: SkinWeightFn;
  } = {},
): LoftBuilder {
  const far = Boolean(opts.far);
  const n = far ? Math.max(4, Math.round(nIn * 0.52)) : nIn;
  const seg = far ? Math.max(7, Math.round(segIn * 0.55)) : segIn;
  const ref = opts.ref ?? 'y';
  const sq = opts.sq ?? 1;
  const flow = opts.flow ?? 1;
  const around = opts.around ?? 4;
  const tile = opts.tile ?? 0.14;
  const skinFn = opts.skinFn;

  const K = (i: number) => keys[clamp(i, 0, keys.length - 1)];
  const at = (t: number): [number, number, number, number, number, number] => {
    const s = clamp(t, 0, 1) * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(s));
    const f = s - i;
    const out: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    const k0 = K(i - 1);
    const k1 = K(i);
    const k2 = K(i + 1);
    const k3 = K(i + 2);
    for (let q = 0; q < 6; q++) {
      const o = cr(k0[q] ?? 0, k1[q] ?? 0, k2[q] ?? 0, k3[q] ?? 0, f);
      out[q] = q > 1 && q < 5 ? Math.max(0.0006, o) : o;
    }
    return out;
  };

  const powSigned = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), sq);

  const ev = (t: number, a: number): LoftSample => {
    const p = at(t);
    const u = at(t - 0.02);
    const v = at(t + 0.02);
    let ty = v[0] - u[0];
    let tz = v[1] - u[1];
    const len = Math.hypot(ty, tz) || 1;
    ty /= len;
    tz /= len;
    let ny = tz;
    let nz = -ty;
    if ((ref === 'y' ? ny : nz) < 0) {
      ny = -ny;
      nz = -nz;
    }
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const r = (sn > 0 ? p[3] : p[4]) * powSigned(sn);
    return {
      x: p[5] + p[2] * powSigned(cs),
      y: p[0] + ny * r,
      z: p[1] + nz * r,
      cs,
      sn,
      t,
      ty,
      tz,
      ny,
      nz,
      cx: p[5],
      cy: p[0],
      cz: p[1],
    };
  };

  const rings: LoftSample[][] = [];
  for (let i = 0; i <= n; i++) {
    const row: LoftSample[] = [];
    for (let j = 0; j < seg; j++) {
      row.push(ev(i / n, ((j + (i % 2) * 0.5) / seg) * TAU));
    }
    rings.push(row);
  }

  const startCenter = ev(0, 0);
  const endCenter = ev(1, 0);
  const capA = rings[0].map((s) => ({ ...s, x: startCenter.cx, y: startCenter.cy, z: startCenter.cz }));
  const capB = rings[n].map((s) => ({ ...s, x: endCenter.cx, y: endCenter.cy, z: endCenter.cz }));

  const rows = [capA, ...rings, capB];
  const normals = rows.map((r) => r.map(() => new THREE.Vector3()));
  const faces: Array<[[number, number], [number, number], [number, number]]> = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vD = new THREE.Vector3();
  let vol = 0;

  const addTri = (q0: [number, number], q1: [number, number], q2: [number, number]) => {
    const a = rows[q0[0]][q0[1] % seg];
    const b = rows[q1[0]][q1[1] % seg];
    const d = rows[q2[0]][q2[1] % seg];
    vA.set(b.x - a.x, b.y - a.y, b.z - a.z);
    vB.set(d.x - a.x, d.y - a.y, d.z - a.z);
    vD.crossVectors(vA, vB);
    if (vD.lengthSq() < 1e-16) return;
    vol += vD.x * (a.x - a.cx) + vD.y * (a.y - a.cy) + vD.z * (a.z - a.cz);
    normals[q0[0]][q0[1] % seg].add(vD);
    normals[q1[0]][q1[1] % seg].add(vD);
    normals[q2[0]][q2[1] % seg].add(vD);
    faces.push([q0, q1, q2]);
  };

  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const odd = i > 0 && i % 2 === 0;
      if (odd) {
        addTri([i, j], [i, j + 1], [i + 1, j + 1]);
        addTri([i, j], [i + 1, j + 1], [i + 1, j]);
      } else {
        addTri([i, j], [i, j + 1], [i + 1, j]);
        addTri([i, j + 1], [i + 1, j + 1], [i + 1, j]);
      }
    }
  }

  const sg = vol < 0 ? -1 : 1;
  for (const r of normals) {
    for (const m of r) {
      m.multiplyScalar(sg);
      if (m.lengthSq() > 1e-12) m.normalize();
      else m.set(0, 1, 0);
    }
  }

  let totalLen = 0;
  for (let i = 1; i <= n; i++) {
    totalLen += Math.hypot(rings[i][0].cy - rings[i - 1][0].cy, rings[i][0].cz - rings[i - 1][0].cz);
  }
  const vs = Math.max(1, totalLen / tile) * flow;

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const skinIdx: number[] = [];
  const skinWt: number[] = [];
  const tmpCol = new THREE.Color();

  const pushSkin = (t: number) => {
    if (!skinFn) return;
    const sw = skinFn(t);
    skinIdx.push(sw[0], sw[1], sw[2], sw[3]);
    skinWt.push(sw[4], sw[5], sw[6], sw[7]);
  };

  for (const f of faces) {
    const ordered: [[number, number], [number, number], [number, number]] =
      sg < 0 ? [f[0], f[2], f[1]] : f;
    for (const [i, j] of ordered) {
      const p = rows[i][j % seg];
      const m = normals[i][j % seg];
      pos.push(p.x, p.y, p.z);
      nor.push(m.x, m.y, m.z);
      uv.push(((j + ((i - 1) % 2 ? 0.5 : 0)) / seg) * around, -p.t * vs);
      colorFn(tmpCol, p);
      col.push(tmpCol.r, tmpCol.g, tmpCol.b);
      pushSkin(p.t);
    }
  }

  const tufts = (
    count: number,
    t0: number,
    t1: number,
    a0: number,
    a1: number,
    ln: number,
    wd: number,
    lift: number,
    seed = 0,
    tipBoost = 1.07,
  ) => {
    if (far || count <= 0) return;
    const P = new THREE.Vector3();
    const sVec = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const n0 = new THREE.Vector3();
    const rad = new THREE.Vector3();
    const base = new THREE.Vector3();
    const tip = new THREE.Vector3();
    const lPt = new THREE.Vector3();
    const rPt = new THREE.Vector3();
    const mPt = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const nn = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const t = lerp(t0, t1, (i + hash2(i, seed + 11)) / count);
      const a = lerp(a0, a1, hash2(i, seed + 12));
      const p = ev(t, a);
      const q = ev(t, a + 0.01);
      P.set(p.x, p.y, p.z);
      sVec.set(q.x - p.x, q.y - p.y, q.z - p.z);
      if (sVec.lengthSq() < 1e-12) continue;
      sVec.normalize();

      const w = ev(clamp(t + 0.01 * flow, 0, 1), a);
      dir.set(w.x - p.x, w.y - p.y, w.z - p.z);
      if (dir.lengthSq() < 1e-12) dir.set(0, p.ty * flow, p.tz * flow);
      dir.normalize();

      n0.crossVectors(sVec, dir);
      if (n0.lengthSq() < 1e-12) continue;
      n0.normalize();
      rad.set(p.x - p.cx, p.y - p.cy, p.z - p.cz);
      if (n0.dot(rad) < 0) n0.negate();

      const L = ln * (0.7 + 0.55 * hash2(i, seed + 13));
      const W = wd * (0.75 + 0.5 * hash2(i, seed + 14));
      base.copy(P).addScaledVector(n0, -0.005).addScaledVector(dir, -L * 0.18);
      tip
        .copy(P)
        .addScaledVector(dir, L)
        .addScaledVector(n0, L * lift * (0.45 + 0.65 * hash2(i, seed + 15)))
        .addScaledVector(sVec, (hash2(i, seed + 16) - 0.5) * L * 0.35);
      lPt.copy(base).addScaledVector(sVec, -W);
      rPt.copy(base).addScaledVector(sVec, W);
      mPt.copy(base).addScaledVector(n0, W * 0.45 + 0.002).addScaledVector(dir, L * 0.3);

      const uBase = hash2(i, seed + 3);
      const putTri = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) => {
        e1.subVectors(y, x);
        e2.subVectors(z, x);
        nn.crossVectors(e1, e2);
        const verts = nn.dot(n0) < 0 ? [x, z, y] : [x, y, z];
        for (const h of verts) {
          pos.push(h.x, h.y, h.z);
          nor.push(n0.x, n0.y, n0.z);
          uv.push(uBase + (h === lPt ? 0 : h === rPt ? 0.2 : 0.1), h === tip ? 0 : L / tile);
          colorFn(tmpCol, p);
          tmpCol.multiplyScalar(h === tip ? tipBoost : 0.97);
          col.push(tmpCol.r, tmpCol.g, tmpCol.b);
          pushSkin(t);
        }
      };
      putTri(lPt, mPt, tip);
      putTri(mPt, rPt, tip);
    }
  };

  return {
    get geo() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (skinFn) {
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWt, 4));
      }
      g.computeBoundingSphere();
      return g;
    },
    evalSurface: ev,
    tufts,
  };
}

function mergeDogGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIdx = list.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    const count = ni.attributes.position.count;
    if (!ni.attributes.normal) ni.computeVertexNormals();
    if (!ni.attributes.uv) {
      ni.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!ni.attributes.color) {
      const c = new Float32Array(count * 3);
      c.fill(1);
      ni.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    }
    return ni;
  });

  let totalVerts = 0;
  for (const g of nonIdx) totalVerts += g.attributes.position.count;

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);

  let vOff = 0;
  for (const g of nonIdx) {
    const cnt = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, vOff * 3);
    nor.set(g.attributes.normal.array as Float32Array, vOff * 3);
    uv.set(g.attributes.uv.array as Float32Array, vOff * 2);
    col.set(g.attributes.color.array as Float32Array, vOff * 3);
    vOff += cnt;
    if (!list.includes(g)) g.dispose();
  }
  for (const g of list) g.dispose();

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

function paintGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const count = g.attributes.position.count;
  const col = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

function placeGeo(
  g: THREE.BufferGeometry,
  at: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(at[0], at[1], at[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    new THREE.Vector3(scale[0], scale[1], scale[2]),
  );
  g.applyMatrix4(m);
  return g;
}

/**
 * Build a sculpted, thick, anatomical two-sided ear that embeds cleanly into the skull
 * at its base and drapes or lifts authentically per breed.
 */
function buildBreedEarGeometry(
  spec: DogBreedSpec,
  side: -1 | 1,
  far: boolean,
  outerCol: THREE.Color,
  innerCol: THREE.Color,
  tipCol: THREE.Color,
): THREE.BufferGeometry {
  const hr = spec.headRadius;
  const rows = far ? 4 : 8;
  const cols = far ? 3 : 6;
  const parts: THREE.BufferGeometry[] = [];

  const isFlop =
    spec.earStyle === 'floppy' || spec.earStyle === 'long-flop' || spec.earStyle === 'semi-flop';

  for (const isInner of [false, true]) {
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const indices: number[] = [];
    const c = new THREE.Color();

    const gridCols = cols + 1;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows; // 0 = embedded skull root, 1 = ear tip
      let width = hr * 0.48 * Math.pow(1 - Math.pow(v, 1.4), 0.72) + 0.002;
      let px = 0;
      let py = 0;
      let pz = 0;

      if (spec.earStyle === 'floppy') {
        // Golden Retriever / Poodle: plush velvety triangular ear rooted cleanly in skull,
        // curving softly over ear-fold and hugging the cheek with gentle fullness!
        const len = hr * (spec.breed === 'poodle' ? 1.50 : 1.32);
        width = hr * (0.60 * Math.sin(Math.pow(v, 0.70) * Math.PI * 0.88) + 0.22 * (1 - v));
        const archOut = Math.sin(Math.min(1, v * 1.55) * Math.PI * 0.68) * hr * 0.22;
        px = side * (-hr * 0.16 * (1 - v) + archOut + hr * 0.02 * v);
        py = hr * 0.09 * Math.sin(Math.min(1, v * 2.1) * Math.PI * 0.5) - Math.pow(v, 1.10) * len;
        pz = hr * 0.28 * v - hr * 0.08 * v * v;
      } else if (spec.earStyle === 'long-flop') {
        // Dachshund: plush pendulous velvet hound ear
        const len = hr * 1.66;
        width = hr * (0.56 * Math.sin(Math.pow(v, 0.70) * Math.PI * 0.88) + 0.22 * (1 - v));
        const archOut = Math.sin(Math.min(1, v * 1.5) * Math.PI * 0.62) * hr * 0.19;
        px = side * (-hr * 0.12 * (1 - v) + archOut + hr * 0.03 * v);
        py = hr * 0.06 * Math.sin(Math.min(1, v * 2.2) * Math.PI * 0.5) - Math.pow(v, 1.06) * len;
        pz = hr * 0.34 * v;
      } else if (spec.earStyle === 'semi-flop') {
        // Border Collie: upright furry base, upper 42% folded forward & outward
        const len = hr * 1.08;
        width = hr * 0.46 * Math.pow(1 - Math.pow(v, 1.45), 0.72) + 0.003;
        const fold = smoothstep(0.48, 1.0, v);
        px = side * (-hr * 0.08 * (1 - v) + v * hr * 0.24 + fold * hr * 0.24);
        py = -hr * 0.08 * (1 - v) + v * len * (1 - fold * 0.50);
        pz = fold * hr * 0.42;
      } else if (spec.earStyle === 'bat') {
        // French Bulldog / Corgi: authentic broad-based bat ears (wide base, rounded top, slight flare!)
        const len = hr * (spec.breed === 'french-bulldog' ? 1.02 : 1.18);
        const roundTop = Math.sqrt(Math.max(0.01, 1 - Math.pow(Math.max(0, (v - 0.48) / 0.52), 2)));
        width =
          hr *
          (spec.breed === 'french-bulldog' ? 0.56 : 0.50) *
          (0.76 + 0.32 * Math.sin(v * Math.PI * 0.72)) *
          roundTop;
        px = side * (v * hr * (spec.breed === 'corgi' ? 0.54 : 0.40));
        py = -hr * 0.14 * (1 - v) + v * len;
        pz = hr * 0.06 * v;
      } else {
        // Husky / Shiba: compact thick upright triangular spitz ears
        const len = hr * (spec.breed === 'siberian-husky' ? 0.98 : 0.86);
        width = hr * 0.44 * Math.pow(1 - Math.pow(v, 1.42), 0.78) + 0.002;
        px = side * (v * hr * 0.22);
        py = -hr * 0.12 * (1 - v) + v * len;
        pz = hr * 0.12 * v;
      }

      for (let j = 0; j <= cols; j++) {
        const u = (j / cols) * 2 - 1;
        const cup = (1 - u * u) * (1 - v * 0.58);
        const thickness = hr * (isFlop ? 0.145 : 0.105) * (1 - v * 0.52) + 0.004;

        let vx: number;
        let vy: number;
        let vz: number;

        if (isFlop) {
          const offX = (isInner ? -side : side) * thickness * (0.45 + 0.55 * cup);
          vx = px + offX + side * (1 - u * u) * hr * 0.07;
          vy = py;
          vz = pz + u * width;
        } else {
          const cupZ = (isInner ? -0.002 : -0.016) * cup + (isInner ? 0.002 : -thickness);
          vx = px + u * width;
          vy = py;
          vz = pz + cupZ;
        }

        pos.push(vx, vy, vz);
        uv.push((u + 1) * 0.5 * 1.4, v * 1.6);

        const edgeDist = Math.abs(u);
        const jit = jitterPos(vx, vy, vz) * 0.07;
        if (isInner) {
          // Broad furry outer rim around inner ear cavity so Frenchie/Corgi ears look canine, not pink rabbit ears!
          const furRim = smoothstep(0.45, 0.92, edgeDist) * 0.85 + smoothstep(0.68, 1.0, v) * 0.65;
          c.copy(innerCol).lerp(outerCol, clamp(furRim, 0, 1)).multiplyScalar(0.96 + jit);
        } else {
          c.copy(outerCol)
            .lerp(tipCol, smoothstep(0.45, 0.95, v) * 0.42)
            .multiplyScalar(1.0 + jit);
        }
        col.push(c.r, c.g, c.b);
      }
    }

    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = i * gridCols + j;
        const b = a + 1;
        const d = a + gridCols;
        const e = d + 1;
        const flipWinding = isFlop ? (side > 0 ? isInner : !isInner) : !isInner;
        if (flipWinding) {
          indices.push(a, d, b, b, d, e);
        } else {
          indices.push(a, b, d, b, e, d);
        }
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    parts.push(g);
  }

  return mergeDogGeos(parts);
}

/**
 * Seamless 256x256 procedural directional fur strand texture (diffuse map + bumpMap).
 * Safe null in Node/Vitest.
 */
function createFurTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#dedbd5';
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';

  for (let i = 0; i < 700; i++) {
    const x = hash2(i, 101) * w;
    const y = hash2(i, 102) * h;
    const len = 26 + hash2(i, 103) * 44;
    const bend = (hash2(i, 104) - 0.5) * 10;
    const v = Math.round(192 + hash2(i, 105) * 40);
    ctx.strokeStyle = `rgba(${v},${v},${v},0.32)`;
    ctx.lineWidth = 2.0 + hash2(i, 106) * 2.2;
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(x + ox + bend * 0.4, y + oy + len * 0.55, x + ox + bend, y + oy + len);
        ctx.stroke();
      }
    }
  }

  for (let i = 0; i < 2400; i++) {
    const x = hash2(i, 1) * w;
    const y = hash2(i, 2) * h;
    const len = 14 + hash2(i, 3) * 32;
    const bend = (hash2(i, 4) - 0.5) * 8;
    const v = hash2(i, 5);
    const q = Math.round(v < 0.36 ? 156 + v * 120 : 212 + v * 43);
    ctx.strokeStyle = `rgba(${q},${q},${q},0.48)`;
    ctx.lineWidth = 0.7 + hash2(i, 6) * 1.25;
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(x + ox, y + oy + len * 0.6, x + ox + bend, y + oy + len);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(14, 16, 20, 0.54)');
  grad.addColorStop(0.55, 'rgba(14, 16, 20, 0.24)');
  grad.addColorStop(1, 'rgba(14, 16, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function finalizeLegKinematics(
  P: [number, number],
  K: [number, number],
  F: [number, number],
  x: number,
  isFront: boolean,
): LegKinematics {
  const a = Math.hypot(K[0] - P[0], K[1] - P[1]);
  const b = Math.hypot(F[0] - K[0], F[1] - K[1]);
  const t1 = legAng(K[0] - P[0], K[1] - P[1]);
  const t2 = legAng(F[0] - K[0], F[1] - K[1]);
  const t0 = legAng(F[0] - P[0], F[1] - P[1]);
  return { P, K, F, x, a, b, t1, t2, t0, isFront };
}

function buildBreedKinematics(spec: DogBreedSpec): BreedKinematics {
  const L = spec.bodyLength;
  const H = spec.bodyHeight;
  const W = spec.bodyWidth;
  const legH = spec.legHeight;
  const hr = spec.headRadius;

  const baseBodyY = legH + H * 0.28;
  const pawY = 0.014;

  // Front leg: shoulder P -> carpus/wrist K -> paw F (tucked slightly inward so shoulders blend seamlessly into chest!)
  const frontZ = L * 0.26;
  const frontPY = legH + H * 0.14;
  const frontKY = pawY + (frontPY - pawY) * 0.36;
  const frontKZ = frontZ + L * 0.018;
  const frontFZ = frontZ + L * 0.014;
  const legX = W * 0.30;

  // Hind leg: hip P -> stifle/knee K (forward +Z) -> hock (sculpted on lower) -> paw F
  const hindZ = -L * 0.29;
  const hindPY = legH + H * 0.17;
  const hindKY = pawY + (hindPY - pawY) * 0.56;
  const hindKZ = hindZ + L * 0.105;
  const hindFZ = hindZ - L * 0.04;

  const front = finalizeLegKinematics([frontPY, frontZ], [frontKY, frontKZ], [pawY, frontFZ], legX, true);
  const hind = finalizeLegKinematics([hindPY, hindZ], [hindKY, hindKZ], [pawY, hindFZ], legX * 0.96, false);

  // 4-bone flexible spine hierarchy (parented at chestBone -> lumbarBone -> pelvisBone, and chestBone -> neckBone)
  const chestBoneYZ: [number, number] = [baseBodyY, L * 0.16];
  const lumbarBoneYZ: [number, number] = [baseBodyY + H * 0.05, -L * 0.05];
  const pelvisBoneYZ: [number, number] = [baseBodyY + H * 0.07, -L * 0.28];
  const neckBoneYZ: [number, number] = [baseBodyY + H * 0.22, L * 0.34];

  const headOffsetY = hr * (spec.breed === 'french-bulldog' ? 0.88 : 1.24);
  const headOffsetZ = hr * (spec.breed === 'french-bulldog' ? 0.48 : 0.78);
  const headYZ: [number, number] = [neckBoneYZ[0] + headOffsetY, neckBoneYZ[1] + headOffsetZ];

  const tailYZ: [number, number] = [baseBodyY + H * 0.22, -L * 0.46];

  const tailSegLen =
    spec.tailStyle === 'feathered'
      ? L * 0.27
      : spec.tailStyle === 'curled'
        ? L * 0.20
        : spec.tailStyle === 'slim'
          ? L * 0.22
          : 0.12;
  const tail2Offset: [number, number, number] =
    spec.tailStyle === 'curled'
      ? [0, tailSegLen * 0.68, -tailSegLen * 0.58]
      : [0, -tailSegLen * 0.14, -tailSegLen];

  return {
    front,
    hind,
    chestBoneYZ,
    lumbarBoneYZ,
    pelvisBoneYZ,
    neckBoneYZ,
    headYZ,
    tailYZ,
    tail2Offset,
    baseBodyY,
    // Seated pose: keep front chest tall so front legs stay straight & proud, while spine curves smoothly down to rest haunches on y=0!
    seatDrop: Math.min(0.025, legH * 0.07),
    seatBodyPitch: -0.34,
    seatLumbarPitch: -0.29,
    seatPelvisPitch: -0.33,
    strideReach: Math.min(legH * 0.44, L * 0.24),
    pawLiftFront: Math.min(0.085, legH * 0.22),
    pawLiftHind: Math.min(0.072, legH * 0.19),
  };
}

/** Build the complete shared geometry + material bundle for one dog breed. */
function buildBreedAssets(
  spec: DogBreedSpec,
  furTex: THREE.CanvasTexture | null,
  far: boolean,
): CachedBreedAssets {
  const kin = buildBreedKinematics(spec);
  const L = spec.bodyLength;
  const H = spec.bodyHeight;
  const W = spec.bodyWidth;
  const legH = spec.legHeight;
  const hr = spec.headRadius;
  const rLeg = spec.legRadius;

  const BODY = new THREE.Color(spec.bodyColor);
  const SADDLE = new THREE.Color(spec.saddleColor);
  const CHEST = new THREE.Color(spec.chestColor);
  const EAR = new THREE.Color(spec.earColor);
  const INNER_EAR = new THREE.Color(spec.innerEarColor);
  const DARK = new THREE.Color(0x1b1715);
  const CREAM_WARM = new THREE.Color(spec.chestColor).lerp(BODY, 0.28);

  const halfW = W * 0.5;
  const halfH = H * 0.5;

  // Anatomical coat coloring function (y, z in dog-root space; down = -sn > 0 on belly)
  const coatColor = (out: THREE.Color, x: number, y: number, z: number, down: number) => {
    const j = jitterPos(x, y, z);
    const yNorm = (y - (kin.baseBodyY - halfH)) / Math.max(0.05, H);
    const zNorm = (z + L * 0.5) / Math.max(0.1, L);

    out.copy(BODY);
    out.lerp(SADDLE, smoothstep(0.56, 0.96, yNorm + j * 0.12) * 0.64);
    const bellyAmt = smoothstep(0.22, 0.85, down + j * 0.16) * (0.52 + smoothstep(0.55, 0.95, zNorm) * 0.4);
    out.lerp(CHEST, bellyAmt);

    if (spec.breed === 'golden-retriever') {
      const ruff = smoothstep(0.68, 0.98, zNorm) * smoothstep(-0.08, 0.55, down + 0.35);
      out.lerp(CHEST, ruff * 0.65);
      out.lerp(CREAM_WARM, smoothstep(0.15, 0.58, down) * 0.34);
    } else if (spec.breed === 'siberian-husky') {
      const whiteMask =
        smoothstep(0.08, 0.55, down + j * 0.12) +
        smoothstep(0.76, 0.98, zNorm) * smoothstep(-0.35, 0.25, down);
      out.lerp(CHEST, clamp(whiteMask, 0, 1) * 0.96);
    } else if (spec.breed === 'border-collie') {
      const irishCollar = smoothstep(0.76, 0.95, zNorm) * (0.68 + 0.32 * smoothstep(-0.2, 0.5, down));
      const bellyStripe = smoothstep(0.45, 0.88, down);
      out.lerp(CHEST, clamp(irishCollar + bellyStripe * 0.85, 0, 1));
    } else if (spec.breed === 'corgi') {
      const bib = smoothstep(0.66, 0.95, zNorm) * smoothstep(-0.25, 0.45, down);
      out.lerp(CHEST, clamp(bib + smoothstep(0.32, 0.8, down) * 0.9, 0, 1));
    } else if (spec.hasUrajiro) {
      out.lerp(CHEST, smoothstep(0.14, 0.68, down + j * 0.1) * 0.92);
    } else if (spec.hasTanPoints) {
      const tanChest = smoothstep(0.65, 0.95, zNorm) * smoothstep(0.05, 0.58, down);
      out.lerp(CHEST, clamp(tanChest + smoothstep(0.48, 0.9, down) * 0.72, 0, 1));
    } else if (spec.breed === 'french-bulldog') {
      const bib = smoothstep(0.66, 0.95, zNorm) * smoothstep(0.0, 0.6, down);
      out.lerp(CHEST, bib * 0.85);
    }

    out.multiplyScalar(1 + j * 0.10);
  };

  // --------------------------------------------------------------------------
  // 1. SINGLE CONTINUOUS SEAMLESS SKINNED TRUNK + NECK (ZERO MID-BACK SEAM!)
  //    Bones: 0 = chestBone, 1 = lumbarBone, 2 = pelvisBone, 3 = neckBone
  //    Vertices live in bodyGroup space (y relative to baseBodyY, z relative to 0)
  // --------------------------------------------------------------------------
  const chestDrop = spec.breed === 'golden-retriever' ? 0.20 : spec.breed === 'dachshund' ? 0.16 : 0.12;
  const puffMult = spec.hasPuffChest ? 1.24 : 1.0;
  const waistTuck = spec.breed === 'french-bulldog' || spec.breed === 'corgi' ? 0.84 : 0.68;
  const roach = spec.breed === 'french-bulldog' ? 0.018 : 0.008;

  const neckRelY = kin.neckBoneYZ[0] - kin.baseBodyY;
  const neckRelZ = kin.neckBoneYZ[1];
  const headRelY = kin.headYZ[0] - kin.baseBodyY;
  const headRelZ = kin.headYZ[1];

  const trunkKeys: LoftKey[] = [
    // 0: Rump cap (-Z)
    [H * 0.10, -L * 0.50, halfW * 0.22, halfH * 0.24, halfH * 0.26],
    // 1: Rounded croup / rear haunches
    [H * 0.09, -L * 0.44, halfW * 0.74, halfH * 0.78, halfH * 0.84],
    // 2: Muscular haunches / pelvis
    [H * 0.08, -L * 0.32, halfW * 0.96, halfH * 0.95, halfH * 0.94],
    // 3: Athletic tucked loin / waist
    [H * 0.09 + roach, -L * 0.16, halfW * 0.80, halfH * 0.86, halfH * waistTuck],
    // 4: Mid-back expanding smoothly into ribcage
    [H * 0.05, 0.0, halfW * 0.92, halfH * 0.96, halfH * (waistTuck + 0.18)],
    // 5: Deep barrel ribcage
    [H * 0.02, L * 0.14, halfW * 1.04 * puffMult, halfH * 1.04 * puffMult, halfH * (1.12 + chestDrop) * puffMult],
    // 6: Broad muscular shoulders & deep chest keel
    [H * 0.07, L * 0.26, halfW * 1.04 * puffMult, halfH * 1.06 * puffMult, halfH * (1.14 + chestDrop) * puffMult],
    // 7: Prosternum & chest ruff curving up into neck
    [H * 0.17, L * 0.35, halfW * 0.84 * puffMult, halfH * 0.86, halfH * (0.94 + chestDrop * 0.55)],
    // 8: Lower muscular neck (collar zone)
    [lerp(neckRelY, headRelY, 0.32), lerp(neckRelZ, headRelZ, 0.28), hr * 0.76, hr * 0.76, hr * 0.80],
    // 9: Mid neck tapering cleanly toward skull base
    [lerp(neckRelY, headRelY, 0.68), lerp(neckRelZ, headRelZ, 0.64), hr * 0.67, hr * 0.68, hr * 0.70],
    // 10: Upper neck embedded inside occiput/skull base
    [lerp(neckRelY, headRelY, 1.02), lerp(neckRelZ, headRelZ, 0.94), hr * 0.54, hr * 0.52, hr * 0.54],
  ];

  // Smooth 4-bone spine skinning weights along trunk parameter t ∈ [0..1]
  // Bones: 0 = chest, 1 = lumbar, 2 = pelvis, 3 = neck
  const trunkSkinFn: SkinWeightFn = (t: number) => {
    const wPelvis = 1 - smoothstep(0.18, 0.42, t);
    const wNeck = smoothstep(0.68, 0.84, t);
    const wChest = smoothstep(0.36, 0.60, t) * (1 - wNeck);
    const wLumbar = Math.max(0, 1 - wPelvis - wChest - wNeck);
    const sum = wPelvis + wLumbar + wChest + wNeck || 1;
    return [0, 1, 2, 3, wChest / sum, wLumbar / sum, wPelvis / sum, wNeck / sum];
  };

  const trunkLoft = createLoft(
    trunkKeys,
    24,
    16,
    (o, p) => coatColor(o, p.x, p.y + kin.baseBodyY, p.z, -p.sn),
    { flow: -1, around: 4, tile: 0.13, sq: 0.95, far, skinFn: trunkSkinFn },
  );

  // Soft, silky layered feathering tufts (lower lift & softer tips so zero pine-needle look!)
  const f = spec.feathering;
  if (f > 0.15) {
    // Lush silky chest ruff cascading gently down prosternum
    trunkLoft.tufts(Math.round(46 * f), 0.56, 0.82, Math.PI * 1.12, Math.PI * 1.88, 0.036 * f, 0.011, 0.20, 1, 1.08);
    // Soft lower belly / flank feather fringe
    trunkLoft.tufts(Math.round(30 * f), 0.22, 0.56, Math.PI * 1.24, Math.PI * 1.76, 0.030 * f, 0.009, 0.18, 2, 1.07);
    // Soft haunch / rump britches feathering
    trunkLoft.tufts(Math.round(28 * f), 0.04, 0.24, Math.PI * 0.90, Math.PI * 2.10, 0.032 * f, 0.009, 0.20, 3, 1.08);
    // Subtle shoulder / ribcage coat texture locks lying flat along flow
    trunkLoft.tufts(Math.round(20 * f), 0.20, 0.72, -0.45, 0.55, 0.024 * f, 0.008, 0.10, 4, 1.05);
    trunkLoft.tufts(Math.round(20 * f), 0.20, 0.72, Math.PI - 0.55, Math.PI + 0.45, 0.024 * f, 0.008, 0.10, 5, 1.05);
    // Neck ruff crest & throat feathers
    trunkLoft.tufts(Math.round(20 * f), 0.72, 0.90, Math.PI * 1.08, Math.PI * 1.92, 0.026 * f, 0.009, 0.18, 6, 1.07);
  }

  // Snug flat-strap leather collar + gleaming brass ID tag hugging the neck cleanly!
  const collarT = 0.79;
  const collarTopSample = trunkLoft.evalSurface(collarT, Math.PI * 0.5);
  const collarBotSample = trunkLoft.evalSurface(collarT, Math.PI * 1.5);
  const collarSideSample = trunkLoft.evalSurface(collarT, 0);
  const collarRadX = Math.abs(collarSideSample.x) * 1.04;
  const collarRadY = (Math.hypot(collarTopSample.y - collarBotSample.y, collarTopSample.z - collarBotSample.z) * 0.5) * 1.04;
  const collarR = (collarRadX + collarRadY) * 0.5;
  const collarGeo = new THREE.TorusGeometry(collarR, hr * 0.072, far ? 6 : 8, far ? 14 : 22);
  // Flatten cross-section slightly along strap axis so it reads as a tailored leather collar, not a round ring!
  collarGeo.scale(1.0, 1.0, 1.65);

  const collarCenterY = (collarTopSample.y + collarBotSample.y) * 0.5;
  const collarCenterZ = (collarTopSample.z + collarBotSample.z) * 0.5;
  const collarLocalOnNeck: [number, number, number] = [0, collarCenterY - neckRelY, collarCenterZ - neckRelZ];
  const collarPitch = Math.atan2(headRelZ - neckRelZ, headRelY - neckRelY) + Math.PI * 0.5 - 0.14;

  const tagGeo = new THREE.CylinderGeometry(hr * 0.135, hr * 0.135, hr * 0.03, 12);
  tagGeo.rotateX(Math.PI / 2);
  const tagLocalOnNeck: [number, number, number] = [
    0,
    collarLocalOnNeck[1] - collarR * 0.92,
    collarLocalOnNeck[2] + collarR * 0.55,
  ];

  // --------------------------------------------------------------------------
  // 2. EXPRESSIVE SCULPTED HEAD WITH CLEAR BROW STOP, SOFT BOXED MUZZLE,
  //    SOULFUL VISIBLE GLOSSY EYES + CATCHLIGHTS, MOIST NOSE & VELVETY EARS!
  // --------------------------------------------------------------------------
  const sLen = spec.snoutLength;
  const broadMuzzle =
    spec.breed === 'french-bulldog' ? 1.32 : spec.breed === 'golden-retriever' ? 1.12 : 0.94;
  const stopDepth =
    spec.breed === 'french-bulldog' ? 0.36 : spec.breed === 'golden-retriever' ? 0.32 : 0.25;

  const headKeys: LoftKey[] = [
    // 0: Occiput / back of skull
    [-hr * 0.06, -hr * 0.92, hr * 0.46, hr * 0.42, hr * 0.46],
    // 1: Broad cranium rear (flat-ish Golden skull top, full warm cheeks)
    [hr * 0.04, -hr * 0.50, hr * 0.92, hr * 0.72, hr * 0.78],
    // 2: Forehead & cheekbone planes
    [hr * 0.07, -hr * 0.06, hr * 1.00, hr * 0.76, hr * 0.82],
    // 3: Expressive brow ridge above eyes
    [hr * 0.04, hr * 0.26, hr * 0.88, hr * 0.68, hr * 0.76],
    // 4: Smooth anatomical brow STOP transition (no harsh crease!)
    [-hr * stopDepth * 0.32, hr * 0.46, hr * 0.72 * Math.min(1.15, broadMuzzle), hr * 0.52, hr * 0.64],
    // 5: Upper muzzle bridge & soft cheeks
    [-hr * stopDepth * 0.74, hr * 0.62 + sLen * 0.18, hr * 0.56 * broadMuzzle, hr * 0.40, hr * 0.52],
    // 6: Full warm mid-muzzle & soft pendulous upper lips/jowls
    [-hr * stopDepth * 0.86, hr * 0.68 + sLen * 0.54, hr * 0.48 * broadMuzzle, hr * 0.35, hr * 0.46],
    // 7: Squared-off front muzzle / whisker pads
    [-hr * stopDepth * 0.88, hr * 0.70 + sLen * 0.88, hr * 0.40 * broadMuzzle, hr * 0.30, hr * 0.38],
    // 8: Blunt soft nose bridge end
    [-hr * stopDepth * 0.84, hr * 0.72 + sLen * 1.02, hr * 0.24 * broadMuzzle, hr * 0.20, hr * 0.22],
  ];

  const headColor = (out: THREE.Color, p: LoftSample) => {
    const j = jitterPos(p.x, p.y, p.z);
    const ax = Math.abs(p.x) / Math.max(0.02, hr);
    const zN = p.z / Math.max(0.02, hr);
    out.copy(BODY);

    out.lerp(SADDLE, smoothstep(0.35, 0.9, p.sn) * smoothstep(0.42, -0.35, zN) * 0.36);

    if (spec.breed === 'golden-retriever') {
      // Soft cream-gold muzzle, cheeks, under-chin & gentle warm forehead shading
      out.lerp(CHEST, smoothstep(0.45, 1.2, zN) * 0.32);
      out.lerp(CHEST, smoothstep(-0.15, -0.82, p.sn) * 0.48);
      // Subtle warm golden brow contour right above eyes
      const eyeD = Math.hypot(ax - 0.58, p.y / hr - 0.16, zN - 0.44);
      out.lerp(SADDLE, smoothstep(0.32, 0.10, eyeD) * 0.30);
    } else if (spec.hasMask) {
      out.lerp(DARK, smoothstep(0.30, 0.74, zN) * 0.86);
      out.lerp(CHEST, smoothstep(-0.35, -0.9, p.sn) * smoothstep(0.45, -0.2, zN) * 0.55);
    } else if (spec.hasHuskyMask) {
      const whiteLower = smoothstep(0.18, -0.22, p.sn + j * 0.14);
      const whiteMuzzle = smoothstep(0.42, 0.70, zN);
      const blaze = smoothstep(0.24, 0.05, ax) * smoothstep(-0.15, 0.55, zN) * smoothstep(0.1, 0.8, p.sn);
      const eyeRing = smoothstep(0.34, 0.12, Math.hypot(ax - 0.52, p.y / hr - 0.16, zN - 0.42));
      const darkCap = smoothstep(0.22, 0.72, p.sn) * smoothstep(0.55, -0.2, zN);
      out.lerp(SADDLE, darkCap * 0.85);
      out.lerp(CHEST, clamp(whiteLower + whiteMuzzle + blaze * 0.88 + eyeRing * 0.70, 0, 1) * 0.96);
    } else if (spec.hasWhiteBlaze) {
      const blaze = smoothstep(0.24, 0.04, ax) * smoothstep(-0.1, 0.55, zN);
      const muzzle = smoothstep(0.46, 0.90, zN) * smoothstep(0.55, -0.1, p.sn);
      const chin = smoothstep(-0.2, -0.82, p.sn);
      out.lerp(CHEST, clamp(blaze * 0.92 + muzzle + chin * 0.88, 0, 1));
    } else if (spec.hasUrajiro) {
      const cheeks = smoothstep(0.18, -0.35, p.sn) * smoothstep(-0.3, 0.65, zN);
      const browDot = smoothstep(0.18, 0.05, Math.hypot(ax - 0.34, p.y / hr - 0.34, zN - 0.32));
      out.lerp(CHEST, clamp(cheeks + browDot * 0.82, 0, 1) * 0.94);
    } else if (spec.hasTanPoints) {
      const muzzleTan = smoothstep(0.50, 0.98, zN) * smoothstep(0.32, -0.35, p.sn);
      const browPip = smoothstep(0.17, 0.05, Math.hypot(ax - 0.32, p.y / hr - 0.32, zN - 0.36));
      out.lerp(CHEST, clamp(muzzleTan * 0.85 + browPip * 0.9, 0, 1));
    }

    out.multiplyScalar(1 + j * 0.08);
  };

  const headLoft = createLoft(headKeys, 16, 16, headColor, {
    flow: -1,
    around: 4,
    tile: 0.10,
    sq: 0.92,
    far,
  });

  if (f > 0.25) {
    // Soft cheek/jawline fur ruffs (low lift for plush soft Golden/Husky cheeks!)
    headLoft.tufts(Math.round(16 * f), 0.14, 0.42, -0.78, 0.05, 0.022 * f, 0.007, 0.20, 41, 1.07);
    headLoft.tufts(Math.round(16 * f), 0.14, 0.42, Math.PI - 0.05, Math.PI + 0.78, 0.022 * f, 0.007, 0.20, 42, 1.07);
  }

  const headFurParts: THREE.BufferGeometry[] = [headLoft.geo];

  // Fluffy Poodle topknot crown puff
  if (spec.hasPuffChest) {
    const crown = placeGeo(
      paintGeo(new THREE.SphereGeometry(hr * 0.86, far ? 8 : 12, far ? 6 : 8), spec.bodyColor),
      [0, hr * 0.48, -hr * 0.06],
      [0, 0, 0],
      [1.04, 0.66, 1.04],
    );
    headFurParts.push(crown);
  }

  // NATURAL RECESSED ALMOND DOG EYES (boris-bikes red_fox technique):
  // Set beneath the broad brow ridge (eyeT=0.43, angle=0.92 -> x ≈ ±0.42*hr) so the
  // skull & cheekbones frame the outside of the eye from EVERY 3/4 angle (ZERO protrusion!).
  const shinyParts: THREE.BufferGeometry[] = [];
  const catchlightParts: THREE.BufferGeometry[] = [];
  const eyeT = spec.breed === 'french-bulldog' ? 0.50 : 0.43;
  const eyeElevationAngle = spec.breed === 'french-bulldog' ? 0.72 : 0.92;
  const eyeR = hr * (spec.breed === 'french-bulldog' ? 0.135 : 0.112);

  for (const sx of [-1, 1] as const) {
    const surfAngle = sx > 0 ? eyeElevationAngle : Math.PI - eyeElevationAngle;
    const surf = headLoft.evalSurface(eyeT, surfAngle);
    const outX = sx * 0.28;
    const outZ = 0.94;
    // Recessed cleanly inside the brow socket so outer head silhouette stays 100% sleek fur!
    const ex = surf.x - sx * eyeR * 0.22;
    const ey = surf.y - eyeR * 0.14;
    const ez = surf.z + eyeR * 0.08;
    const eyeYaw = sx * 0.24;

    // Dark almond eyelid rim hugging the socket cleanly
    const lid = placeGeo(
      paintGeo(new THREE.SphereGeometry(eyeR * 1.24, 10, 7), 0x16110e),
      [ex - outX * eyeR * 0.12, ey, ez - outZ * eyeR * 0.12],
      [0.08, eyeYaw, sx * -0.14],
      [1.22, 0.86, 0.45],
    );
    headFurParts.push(lid);

    // Glossy rich iris nested cleanly inside eyelid rim
    const iris = placeGeo(
      paintGeo(new THREE.SphereGeometry(eyeR * 0.98, far ? 7 : 10, far ? 5 : 8), spec.eyeIrisColor),
      [ex + outX * eyeR * 0.04, ey, ez + outZ * eyeR * 0.06],
      [0.08, eyeYaw, sx * -0.14],
      [1.04, 0.90, 0.42],
    );
    shinyParts.push(iris);

    // Deep glossy pupil (slightly larger on Husky so blue eyes look noble & soulful)
    if (!far) {
      const pupilScale = spec.breed === 'siberian-husky' ? 0.66 : 0.58;
      const pupil = placeGeo(
        paintGeo(new THREE.SphereGeometry(eyeR * pupilScale, 8, 6), 0x050404),
        [ex + outX * eyeR * 0.14, ey, ez + outZ * eyeR * 0.26],
        [0.08, eyeYaw, sx * -0.14],
        [0.95, 0.92, 0.36],
      );
      shinyParts.push(pupil);

      // Crisp tiny specular catchlight dot in upper corner of eye
      const glint = placeGeo(
        paintGeo(new THREE.SphereGeometry(eyeR * 0.17, 6, 5), 0xffffff),
        [ex + outX * eyeR * 0.22 + sx * eyeR * 0.14, ey + eyeR * 0.22, ez + outZ * eyeR * 0.42],
        [0, 0, 0],
        [1, 1, 1],
      );
      catchlightParts.push(glint);
    }

    // Soft smiling mouth/lip curve along muzzle flews
    if (!far) {
      const lipCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * hr * 0.04, -hr * stopDepth * 1.02, hr * 0.70 + sLen * 0.92),
        new THREE.Vector3(sx * hr * 0.32 * broadMuzzle, -hr * stopDepth * 1.12, hr * 0.68 + sLen * 0.56),
        new THREE.Vector3(sx * hr * 0.42 * broadMuzzle, -hr * stopDepth * 0.90, hr * 0.58 + sLen * 0.18),
      ]);
      const lipTube = paintGeo(new THREE.TubeGeometry(lipCurve, 6, hr * 0.024, 4, false), 0x1e1613);
      headFurParts.push(lipTube);
    }
  }

  // Refined anatomical dog nose pad (slightly more proportioned, flush with muzzle tip, with nostrils!)
  const nosePos: [number, number, number] = [0, -hr * stopDepth * 0.76, hr * 0.72 + sLen * 1.01];
  const noseGeo = placeGeo(
    paintGeo(new THREE.SphereGeometry(hr * 0.175, far ? 6 : 10, far ? 5 : 8), spec.noseColor),
    nosePos,
    [0, 0, 0],
    [1.22, 0.86, 0.70],
  );
  shinyParts.push(noseGeo);

  // Subtle cheerful pink tongue peek for friendly breeds
  let headTongueGeo: THREE.BufferGeometry | null = null;
  if (spec.hasTonguePeek && !far) {
    headTongueGeo = placeGeo(
      paintGeo(new THREE.SphereGeometry(hr * 0.15, 8, 6), 0xe87b88),
      [0, -hr * stopDepth * 1.32, hr * 0.68 + sLen * 0.66],
      [0.40, 0, 0],
      [0.84, 0.36, 1.38],
    );
  }

  // Sculpted ears embedded cleanly on skull sides!
  const earTipCol = new THREE.Color(spec.earColor).multiplyScalar(0.86);
  const earLeftGeo = buildBreedEarGeometry(spec, -1, far, EAR, INNER_EAR, earTipCol);
  const earRightGeo = buildBreedEarGeometry(spec, 1, far, EAR, INNER_EAR, earTipCol);

  const earBaseY =
    spec.earStyle === 'floppy' || spec.earStyle === 'long-flop'
      ? hr * 0.34
      : spec.earStyle === 'semi-flop'
        ? hr * 0.48
        : hr * 0.52;
  const earBaseX =
    spec.earStyle === 'floppy' || spec.earStyle === 'long-flop'
      ? hr * 0.72
      : spec.earStyle === 'bat'
        ? hr * 0.46
        : hr * 0.42;
  const earBaseZ =
    spec.earStyle === 'floppy' || spec.earStyle === 'long-flop' ? -hr * 0.10 : -hr * 0.18;
  const earLeftPivot: [number, number, number] = [-earBaseX, earBaseY, earBaseZ];
  const earRightPivot: [number, number, number] = [earBaseX, earBaseY, earBaseZ];

  // --------------------------------------------------------------------------
  // 3. SEAMLESS TWO-SEGMENT ARTICULATED LEGS WITH ELBOWS, STIFLES, HOCKS & TOES
  // --------------------------------------------------------------------------
  const buildLegPair = (
    Lkin: LegKinematics,
  ): { upper: [THREE.BufferGeometry, THREE.BufferGeometry]; lower: [THREE.BufferGeometry, THREE.BufferGeometry] } => {
    const uppers: THREE.BufferGeometry[] = [];
    const lowers: THREE.BufferGeometry[] = [];
    const [py, pz] = Lkin.P;
    const [ky, kz] = Lkin.K;
    const [fy, fz] = Lkin.F;

    for (const side of [-1, 1] as const) {
      // Smooth continuous coat coloring across the knee/carpus joint (ZERO sudden color jump!)
      const legCol = (origY: number, origZ: number) => (o: THREE.Color, p: LoftSample) => {
        const y = p.y + origY;
        const z = p.z + origZ;
        const j = jitterPos(p.x + side * Lkin.x, y, z);
        // Smooth blend from flank coat to lower leg fur
        coatColor(o, p.x + side * Lkin.x, y, z, smoothstep(legH * 0.75, legH * 0.15, y) * 0.42);
        if (spec.hasWhitePaws) {
          o.lerp(CHEST, smoothstep(legH * 0.46, legH * 0.26, y + j * 0.04));
        } else if (spec.breed === 'golden-retriever') {
          // Gradual pale golden-cream fade toward lower wrists/paws & feathered backs
          o.lerp(CHEST, smoothstep(-0.15, -0.78, p.sn) * 0.42 + smoothstep(legH * 0.55, 0.02, y) * 0.34);
        } else if (spec.hasTanPoints) {
          o.lerp(CHEST, smoothstep(legH * 0.75, legH * 0.35, y) * 0.85);
        }
        o.multiplyScalar(1 + j * 0.08);
      };

      const rel = (pts: LoftKey[], oY: number, oZ: number): LoftKey[] =>
        pts.map((r) => [r[0] - oY, r[1] - oZ, r[2], r[3], r[4], (r[5] ?? 0) * side]);

      let upLoft: LoftBuilder;
      let lowLoft: LoftBuilder;

      if (Lkin.isFront) {
        const elbowY = lerp(py, ky, 0.46);
        const elbowZ = pz - L * 0.030;
        // Upper shoulder tucks deeply inside the ribcage with tangent exit so ZERO shoulder shelf!
        upLoft = createLoft(
          rel(
            [
              [py + rLeg * 1.35, pz + rLeg * 0.15, rLeg * 0.30, rLeg * 0.65, rLeg * 0.65, -rLeg * 1.65],
              [py + rLeg * 0.55, pz + rLeg * 0.12, rLeg * 0.85, rLeg * 1.30, rLeg * 1.35, -rLeg * 0.95],
              [py - rLeg * 0.15, pz + rLeg * 0.05, rLeg * 1.06, rLeg * 1.42, rLeg * 1.50, -rLeg * 0.32],
              [lerp(py, elbowY, 0.62), lerp(pz, elbowZ, 0.68), rLeg * 1.05, rLeg * 1.32, rLeg * 1.40, -rLeg * 0.08],
              [elbowY, elbowZ, rLeg * 0.94, rLeg * 1.08, rLeg * 1.18, 0.0],
              [lerp(elbowY, ky, 0.55), lerp(elbowZ, kz, 0.55), rLeg * 0.82, rLeg * 0.86, rLeg * 0.88, 0.0],
              [ky, kz, rLeg * 0.75, rLeg * 0.78, rLeg * 0.78, 0.0],
              [ky - rLeg * 0.65, kz, rLeg * 0.62, rLeg * 0.66, rLeg * 0.66, 0.0],
            ],
            py,
            pz,
          ),
          10,
          10,
          legCol(py, pz),
          { ref: 'z', flow: 1, around: 2, tile: 0.11, far },
        );

        if (f > 0.25) {
          upLoft.tufts(Math.round(24 * f), 0.30, 0.88, Math.PI * 1.18, Math.PI * 1.82, 0.030 * f, 0.008, 0.18, 21 + side, 1.08);
        }

        // Front lower leg: rounded cap overlapping smoothly inside carpus K -> pastern -> paw F
        lowLoft = createLoft(
          rel(
            [
              [ky + rLeg * 0.75, kz, rLeg * 0.64, rLeg * 0.68, rLeg * 0.68],
              [ky, kz, rLeg * 0.75, rLeg * 0.80, rLeg * 0.79],
              [lerp(ky, fy, 0.45), lerp(kz, fz, 0.45), rLeg * 0.70, rLeg * 0.73, rLeg * 0.74],
              [lerp(ky, fy, 0.80), lerp(kz, fz, 0.82) + rLeg * 0.14, rLeg * 0.76, rLeg * 0.82, rLeg * 0.78],
              [fy, fz, rLeg * 0.82, rLeg * 0.86, rLeg * 0.80],
            ],
            ky,
            kz,
          ),
          7,
          9,
          legCol(ky, kz),
          { ref: 'z', flow: 1, around: 2, tile: 0.10, far },
        );
      } else {
        // Hind upper thigh: tucks deeply inside haunch with smooth tangent exit -> muscular thigh -> rounded stifle K!
        upLoft = createLoft(
          rel(
            [
              [py + rLeg * 1.35, pz, rLeg * 0.32, rLeg * 0.95, rLeg * 0.95, -rLeg * 1.75],
              [py + rLeg * 0.55, pz, rLeg * 0.92, rLeg * 1.75, rLeg * 1.70, -rLeg * 0.95],
              [py - rLeg * 0.15, pz + rLeg * 0.25, rLeg * 1.18, rLeg * 1.98, rLeg * 1.90, -rLeg * 0.35],
              [lerp(py, ky, 0.50), lerp(pz, kz, 0.52), rLeg * 1.18, rLeg * 1.72, rLeg * 1.66, -rLeg * 0.08],
              [lerp(py, ky, 0.78), lerp(pz, kz, 0.80), rLeg * 1.00, rLeg * 1.32, rLeg * 1.36, 0.0],
              [ky, kz, rLeg * 0.86, rLeg * 1.02, rLeg * 1.06, 0.0],
              [ky - rLeg * 0.55, kz - rLeg * 0.2, rLeg * 0.66, rLeg * 0.76, rLeg * 0.80, 0.0],
            ],
            py,
            pz,
          ),
          9,
          10,
          legCol(py, pz),
          { ref: 'z', flow: 1, around: 2, tile: 0.11, far },
        );

        if (f > 0.25) {
          upLoft.tufts(Math.round(28 * f), 0.22, 0.90, Math.PI * 1.14, Math.PI * 1.86, 0.034 * f, 0.009, 0.19, 25 + side, 1.08);
        }

        // Hind lower leg: rounded stifle overlap -> gaskin -> prominent canine HOCK -> metatarsal -> paw F
        const hockY = fy + (ky - fy) * 0.46;
        const hockZ = fz - L * 0.068;
        lowLoft = createLoft(
          rel(
            [
              [ky + rLeg * 0.70, kz + rLeg * 0.15, rLeg * 0.72, rLeg * 0.88, rLeg * 0.94],
              [ky, kz, rLeg * 0.88, rLeg * 1.08, rLeg * 1.12],
              [lerp(ky, hockY, 0.48), lerp(kz, hockZ, 0.52), rLeg * 0.78, rLeg * 0.94, rLeg * 0.98],
              [hockY, hockZ, rLeg * 0.74, rLeg * 0.86, rLeg * 1.02],
              [lerp(hockY, fy, 0.35), lerp(hockZ, fz, 0.35), rLeg * 0.68, rLeg * 0.74, rLeg * 0.76],
              [lerp(hockY, fy, 0.75), lerp(hockZ, fz, 0.78), rLeg * 0.72, rLeg * 0.78, rLeg * 0.76],
              [fy, fz, rLeg * 0.80, rLeg * 0.86, rLeg * 0.80],
            ],
            ky,
            kz,
          ),
          9,
          9,
          legCol(ky, kz),
          { ref: 'z', flow: 1, around: 2, tile: 0.10, far },
        );

        if (f > 0.35) {
          lowLoft.tufts(Math.round(14 * f), 0.18, 0.60, Math.PI * 1.2, Math.PI * 1.8, 0.024 * f, 0.007, 0.16, 29 + side, 1.07);
        }
      }

      // Sculpted paw + 4 rounded toe mounds resting cleanly at y = 0.000
      const pawLoft = createLoft(
        rel(
          [
            [fy, fz - rLeg * 0.75, rLeg * 0.58, rLeg * 0.42, rLeg * 0.45],
            [fy + rLeg * 0.08, fz - rLeg * 0.10, rLeg * 0.96, rLeg * 0.64, rLeg * 0.52],
            [fy + rLeg * 0.06, fz + rLeg * 0.62, rLeg * 1.05, rLeg * 0.60, rLeg * 0.50],
            [fy + rLeg * 0.02, fz + rLeg * 1.25, rLeg * 0.82, rLeg * 0.42, rLeg * 0.46],
            [fy - rLeg * 0.02, fz + rLeg * 1.55, rLeg * 0.42, rLeg * 0.24, rLeg * 0.28],
          ],
          ky,
          kz,
        ),
        5,
        8,
        legCol(ky, kz),
        { flow: 1, around: 2, tile: 0.09, far },
      );

      const lowerParts: THREE.BufferGeometry[] = [lowLoft.geo, pawLoft.geo];

      if (!far) {
        const toeColHex = spec.hasWhitePaws
          ? spec.chestColor
          : spec.breed === 'golden-retriever'
            ? 0xf0dbb0
            : spec.bodyColor;
        const toePositions: Array<[number, number, number]> = [
          [-rLeg * 0.62, fz + rLeg * 1.12, rLeg * 0.36],
          [-rLeg * 0.22, fz + rLeg * 1.38, rLeg * 0.38],
          [rLeg * 0.22, fz + rLeg * 1.38, rLeg * 0.38],
          [rLeg * 0.62, fz + rLeg * 1.12, rLeg * 0.36],
        ];
        for (const [tx, tz, tr] of toePositions) {
          lowerParts.push(
            placeGeo(
              paintGeo(new THREE.SphereGeometry(tr, 5, 4), toeColHex),
              [tx, fy - ky + rLeg * 0.02, tz - kz],
              [0, 0, 0],
              [0.92, 0.82, 1.35],
            ),
          );
        }
      }

      if (spec.hasPuffChest) {
        lowerParts.push(
          placeGeo(
            paintGeo(new THREE.SphereGeometry(rLeg * 1.55, 7, 5), spec.bodyColor),
            [0, fy - ky + rLeg * 1.6, fz - kz],
            [0, 0, 0],
            [1.05, 0.88, 1.05],
          ),
        );
      }

      if (far) {
        const mergedLow = mergeDogGeos(lowerParts);
        placeGeo(mergedLow, [0, ky - py, kz - pz]);
        uppers.push(mergeDogGeos([upLoft.geo, mergedLow]));
        lowers.push(new THREE.BufferGeometry());
      } else {
        uppers.push(upLoft.geo);
        lowers.push(mergeDogGeos(lowerParts));
      }
    }

    return {
      upper: [uppers[0], uppers[1]],
      lower: [lowers[0], lowers[1]],
    };
  };

  const frontLegs = buildLegPair(kin.front);
  const hindLegs = buildLegPair(kin.hind);

  // --------------------------------------------------------------------------
  // 4. TWO-SEGMENT ARTICULATED TAIL WITH PLUMED FEATHERING / SICKLE CURL
  // --------------------------------------------------------------------------
  const tailCol = (isTip: boolean) => (o: THREE.Color, p: LoftSample) => {
    const j = jitterPos(p.x, p.y, p.z);
    o.copy(BODY).lerp(SADDLE, smoothstep(0.2, 0.9, p.sn) * 0.50);
    o.lerp(CHEST, smoothstep(-0.05, -0.78, p.sn + j * 0.14) * (spec.feathering > 0.3 ? 0.78 : 0.35));
    if (isTip && (spec.breed === 'border-collie' || spec.breed === 'siberian-husky')) {
      o.lerp(CHEST, smoothstep(0.55, 0.88, p.t + j * 0.12) * 0.95);
    }
    o.multiplyScalar(1 + j * 0.12);
  };

  let tail1Geo: THREE.BufferGeometry;
  let tail2Geo: THREE.BufferGeometry | null = null;

  if (spec.tailStyle === 'nub') {
    const nub = createLoft(
      [
        [0, 0.015, hr * 0.24, hr * 0.24, hr * 0.24],
        [0.012, -0.025, hr * 0.28, hr * 0.28, hr * 0.26],
        [0.018, -0.058, hr * 0.16, hr * 0.16, hr * 0.16],
        [0.016, -0.072, 0.004, 0.004, 0.004],
      ],
      5,
      8,
      tailCol(false),
      { flow: 1, around: 2, tile: 0.10, far },
    );
    tail1Geo = nub.geo;
  } else if (spec.tailStyle === 'feathered') {
    const segLen = L * 0.27;
    const t1 = createLoft(
      [
        [0.005, 0.032, 0.020, 0.020, 0.022],
        [0.002, 0.0, 0.027, 0.025, 0.034],
        [-0.006, -segLen * 0.38, 0.033, 0.028, 0.048],
        [-0.018, -segLen * 0.78, 0.036, 0.030, 0.055],
        [-0.028, -segLen * 1.12, 0.030, 0.026, 0.044],
      ],
      7,
      10,
      tailCol(false),
      { flow: 1, around: 3, tile: 0.12, far },
    );
    t1.tufts(Math.round(42 * f), 0.18, 0.92, Math.PI * 0.96, Math.PI * 2.04, 0.042 * f, 0.010, 0.24, 31, 1.10);

    const t2 = createLoft(
      [
        [0.006, 0.028, 0.029, 0.025, 0.042],
        [0.0, 0.0, 0.036, 0.029, 0.054],
        [-0.006, -segLen * 0.36, 0.036, 0.028, 0.056],
        [-0.008, -segLen * 0.72, 0.028, 0.022, 0.042],
        [-0.002, -segLen * 1.04, 0.016, 0.014, 0.022],
        [0.004, -segLen * 1.24, 0.003, 0.003, 0.003],
      ],
      9,
      10,
      tailCol(true),
      { flow: 1, around: 3, tile: 0.12, far },
    );
    t2.tufts(Math.round(78 * f), 0.06, 0.92, Math.PI * 0.78, Math.PI * 2.22, 0.046 * f, 0.010, 0.24, 32, 1.12);

    if (far) {
      const g2 = t2.geo;
      placeGeo(g2, kin.tail2Offset);
      tail1Geo = mergeDogGeos([t1.geo, g2]);
    } else {
      tail1Geo = t1.geo;
      tail2Geo = t2.geo;
    }
  } else if (spec.tailStyle === 'curled') {
    const segLen = L * 0.20;
    const t1 = createLoft(
      [
        [-0.005, 0.026, 0.022, 0.022, 0.022],
        [0.008, -segLen * 0.15, 0.033, 0.031, 0.035],
        [segLen * 0.34, -segLen * 0.44, 0.043, 0.041, 0.047],
        [segLen * 0.68, -segLen * 0.58, 0.045, 0.043, 0.047],
        [segLen * 0.86, -segLen * 0.52, 0.037, 0.035, 0.039],
      ],
      7,
      10,
      tailCol(false),
      { flow: 1, around: 3, tile: 0.12, far },
    );
    t1.tufts(Math.round(38 * f), 0.2, 0.9, 0, TAU, 0.032 * f, 0.009, 0.20, 33, 1.09);

    const curlForward = spec.breed === 'shiba-inu' ? 1.18 : 0.74;
    const t2 = createLoft(
      [
        [-0.01, -0.01, 0.037, 0.035, 0.037],
        [segLen * 0.28, segLen * 0.08 * curlForward, 0.047, 0.045, 0.047],
        [segLen * 0.42, segLen * 0.46 * curlForward, 0.045, 0.043, 0.045],
        [segLen * 0.32, segLen * 0.86 * curlForward, 0.033, 0.031, 0.033],
        [segLen * 0.14, segLen * 1.08 * curlForward, 0.014, 0.014, 0.014],
        [segLen * 0.08, segLen * 1.15 * curlForward, 0.003, 0.003, 0.003],
      ],
      8,
      10,
      tailCol(true),
      { flow: 1, around: 3, tile: 0.12, far },
    );
    t2.tufts(Math.round(60 * f), 0.1, 0.9, 0, TAU, 0.035 * f, 0.009, 0.20, 34, 1.10);

    if (far) {
      const g2 = t2.geo;
      placeGeo(g2, kin.tail2Offset);
      tail1Geo = mergeDogGeos([t1.geo, g2]);
    } else {
      tail1Geo = t1.geo;
      tail2Geo = t2.geo;
    }
  } else if (spec.tailStyle === 'pom') {
    const stem = createLoft(
      [
        [0, 0.015, 0.014, 0.014, 0.014],
        [0.055, -0.035, 0.016, 0.016, 0.016],
        [0.115, -0.075, 0.014, 0.014, 0.014],
      ],
      5,
      8,
      tailCol(false),
      { flow: 1, around: 2, tile: 0.10, far },
    );
    const pom = placeGeo(
      paintGeo(new THREE.SphereGeometry(0.052, far ? 6 : 10, far ? 5 : 8), spec.chestColor),
      [0, 0.135, -0.092],
    );
    tail1Geo = mergeDogGeos([stem.geo, pom]);
  } else {
    const segLen = L * 0.22;
    const t1 = createLoft(
      [
        [0, 0.02, 0.017, 0.017, 0.017],
        [0.012, -segLen * 0.5, 0.015, 0.015, 0.015],
        [0.032, -segLen, 0.012, 0.012, 0.012],
      ],
      5,
      8,
      tailCol(false),
      { flow: 1, around: 2, tile: 0.10, far },
    );
    const t2 = createLoft(
      [
        [0, 0.015, 0.012, 0.012, 0.012],
        [0.025, -segLen * 0.52, 0.009, 0.009, 0.009],
        [0.050, -segLen * 0.96, 0.003, 0.003, 0.003],
      ],
      5,
      7,
      tailCol(true),
      { flow: 1, around: 2, tile: 0.10, far },
    );
    if (far) {
      const g2 = t2.geo;
      placeGeo(g2, kin.tail2Offset);
      tail1Geo = mergeDogGeos([t1.geo, g2]);
    } else {
      tail1Geo = t1.geo;
      tail2Geo = t2.geo;
    }
  }

  // Construct material without undefined texture parameters (keeps Vitest stderr 100% clean!)
  const furMatParams: THREE.MeshStandardMaterialParameters = {
    color: 0xffffff,
    vertexColors: true,
    roughness: spec.roughness,
    metalness: 0.0,
    envMapIntensity: 0.62,
  };
  if (furTex) {
    furMatParams.map = furTex;
    furMatParams.bumpMap = furTex;
    furMatParams.bumpScale = spec.feathering > 0.3 ? 0.009 : 0.005;
  }
  const furMat = new THREE.MeshStandardMaterial(furMatParams);

  return {
    kin,
    trunkGeo: trunkLoft.geo,
    headFurGeo: mergeDogGeos(headFurParts),
    headShinyGeo: shinyParts.length > 0 ? mergeDogGeos(shinyParts) : null,
    headCatchlightGeo: catchlightParts.length > 0 ? mergeDogGeos(catchlightParts) : null,
    headTongueGeo,
    earLeftGeo,
    earRightGeo,
    earLeftPivot,
    earRightPivot,
    frontUpperGeos: frontLegs.upper,
    frontLowerGeos: frontLegs.lower,
    hindUpperGeos: hindLegs.upper,
    hindLowerGeos: hindLegs.lower,
    tail1Geo,
    tail2Geo,
    collarGeo,
    tagGeo,
    collarLocalOnNeck,
    collarRotX: collarPitch,
    tagLocalOnNeck,
    furMat,
  };
}

// ============================================================================
// DogModelLibrary
// ============================================================================

export class DogModelLibrary {
  private readonly isLowQuality: boolean;
  private readonly furTex: THREE.CanvasTexture | null;
  private readonly shadowTex: THREE.CanvasTexture | null;
  private readonly shadowGeo: THREE.PlaneGeometry;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shinyMat: THREE.MeshStandardMaterial;
  private readonly catchlightMat: THREE.MeshBasicMaterial;
  private readonly tongueMat: THREE.MeshStandardMaterial;
  private readonly brassTagMat: THREE.MeshStandardMaterial;
  private readonly leashMat: THREE.MeshStandardMaterial;
  private readonly collarMats: THREE.MeshStandardMaterial[];
  private readonly breedCache = new Map<DogBreed, CachedBreedAssets>();
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(opts?: DogModelLibraryOptions) {
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.furTex = createFurTexture();
    this.shadowTex = createContactShadowTexture();
    this.shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowGeo.rotateX(-Math.PI / 2);

    const shadowMatParams: THREE.MeshBasicMaterialParameters = {
      color: 0x101318,
      transparent: true,
      opacity: this.shadowTex ? 0.58 : 0.20,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    };
    if (this.shadowTex) shadowMatParams.map = this.shadowTex;
    this.shadowMat = new THREE.MeshBasicMaterial(shadowMatParams);

    this.shinyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.11,
      metalness: 0.05,
      envMapIntensity: 1.35,
    });
    this.catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.tongueMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.0,
    });
    this.brassTagMat = new THREE.MeshStandardMaterial({
      color: 0xe3bd52,
      roughness: 0.24,
      metalness: 0.86,
    });
    this.leashMat = new THREE.MeshStandardMaterial({ color: 0x3a2518, roughness: 0.72 });
    this.collarMats = COLLAR_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.56, metalness: 0.05 }),
    );
  }

  private getBreedAssets(breed: DogBreed): CachedBreedAssets {
    let entry = this.breedCache.get(breed);
    if (!entry) {
      entry = buildBreedAssets(BREED_SPECS[breed], this.furTex, this.isLowQuality);
      this.breedCache.set(breed, entry);
    }
    return entry;
  }

  createDog(breed: DogBreed, seed = 0): ArticulatedDogRig {
    const spec = BREED_SPECS[breed];
    const assets = this.getBreedAssets(breed);
    const kin = assets.kin;
    const castShadow = !this.isLowQuality;

    const grp = new THREE.Group();
    const seedScale = spec.scale * (0.97 + (Math.abs(seed) % 7) * 0.01);
    grp.scale.setScalar(seedScale);

    // Soft ground contact shadow disc right under the dog
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.name = 'dog-contact-shadow';
    shadow.position.set(0, 0.005, 0);
    shadow.scale.set(spec.bodyWidth * 1.92, 1, spec.bodyLength * 1.45);
    shadow.renderOrder = 1;
    grp.add(shadow);

    // 1. Seamless SkinnedMesh Trunk + 4-bone flexible spine inside bodyGroup!
    const bodyGroup = new THREE.Group();
    bodyGroup.position.set(0, kin.baseBodyY, 0);

    const chestBone = new THREE.Bone();
    chestBone.position.set(0, kin.chestBoneYZ[0] - kin.baseBodyY, kin.chestBoneYZ[1]);

    const lumbarBone = new THREE.Bone();
    lumbarBone.position.set(
      0,
      kin.lumbarBoneYZ[0] - kin.chestBoneYZ[0],
      kin.lumbarBoneYZ[1] - kin.chestBoneYZ[1],
    );

    const pelvisBone = new THREE.Bone();
    pelvisBone.position.set(
      0,
      kin.pelvisBoneYZ[0] - kin.lumbarBoneYZ[0],
      kin.pelvisBoneYZ[1] - kin.lumbarBoneYZ[1],
    );

    const neckBone = new THREE.Bone();
    neckBone.position.set(
      0,
      kin.neckBoneYZ[0] - kin.chestBoneYZ[0],
      kin.neckBoneYZ[1] - kin.chestBoneYZ[1],
    );

    chestBone.add(lumbarBone);
    lumbarBone.add(pelvisBone);
    chestBone.add(neckBone);

    const trunkMesh = new THREE.SkinnedMesh(assets.trunkGeo, assets.furMat);
    trunkMesh.castShadow = castShadow;
    trunkMesh.receiveShadow = true;
    trunkMesh.frustumCulled = false;
    trunkMesh.add(chestBone);

    const skeleton = new THREE.Skeleton([chestBone, lumbarBone, pelvisBone, neckBone]);
    bodyGroup.add(trunkMesh);
    bodyGroup.updateMatrixWorld(true);
    trunkMesh.bind(skeleton);

    // 2. Two-segment articulated tail attached to pelvisBone
    const tailPivot = new THREE.Group();
    tailPivot.position.set(
      0,
      kin.tailYZ[0] - kin.pelvisBoneYZ[0],
      kin.tailYZ[1] - kin.pelvisBoneYZ[1],
    );
    const tail1Mesh = new THREE.Mesh(assets.tail1Geo, assets.furMat);
    tail1Mesh.castShadow = castShadow;
    tail1Mesh.receiveShadow = true;
    tailPivot.add(tail1Mesh);

    let tail2Pivot: THREE.Group | null = null;
    if (assets.tail2Geo) {
      tail2Pivot = new THREE.Group();
      tail2Pivot.position.set(kin.tail2Offset[0], kin.tail2Offset[1], kin.tail2Offset[2]);
      const tail2Mesh = new THREE.Mesh(assets.tail2Geo, assets.furMat);
      tail2Mesh.castShadow = castShadow;
      tail2Mesh.receiveShadow = true;
      tail2Pivot.add(tail2Mesh);
      tailPivot.add(tail2Pivot);
    }
    pelvisBone.add(tailPivot);

    // 3. Tailored collar + brass ID tag + expressive sculpted head attached to neckBone
    const collarMat = this.collarMats[Math.abs(seed) % this.collarMats.length];
    const collarMesh = new THREE.Mesh(assets.collarGeo, collarMat);
    collarMesh.position.set(...assets.collarLocalOnNeck);
    collarMesh.rotation.x = assets.collarRotX;
    neckBone.add(collarMesh);

    const tagMesh = new THREE.Mesh(assets.tagGeo, this.brassTagMat);
    tagMesh.position.set(...assets.tagLocalOnNeck);
    neckBone.add(tagMesh);

    const headGroup = new THREE.Group();
    headGroup.position.set(
      0,
      kin.headYZ[0] - kin.neckBoneYZ[0],
      kin.headYZ[1] - kin.neckBoneYZ[1],
    );
    const headFurMesh = new THREE.Mesh(assets.headFurGeo, assets.furMat);
    headFurMesh.castShadow = castShadow;
    headFurMesh.receiveShadow = true;
    headGroup.add(headFurMesh);

    if (assets.headShinyGeo) {
      headGroup.add(new THREE.Mesh(assets.headShinyGeo, this.shinyMat));
    }
    if (assets.headCatchlightGeo) {
      headGroup.add(new THREE.Mesh(assets.headCatchlightGeo, this.catchlightMat));
    }
    if (assets.headTongueGeo) {
      headGroup.add(new THREE.Mesh(assets.headTongueGeo, this.tongueMat));
    }

    const earLeft = new THREE.Group();
    earLeft.position.set(...assets.earLeftPivot);
    const earLeftMesh = new THREE.Mesh(assets.earLeftGeo, assets.furMat);
    earLeftMesh.castShadow = castShadow;
    earLeft.add(earLeftMesh);

    const earRight = new THREE.Group();
    earRight.position.set(...assets.earRightPivot);
    const earRightMesh = new THREE.Mesh(assets.earRightGeo, assets.furMat);
    earRightMesh.castShadow = castShadow;
    earRight.add(earRightMesh);

    headGroup.add(earLeft, earRight);
    neckBone.add(headGroup);

    // 4. Two-segment articulated legs (front on chestBone, hind on pelvisBone!)
    const makeLegRig = (
      Lkin: LegKinematics,
      side: -1 | 1,
      upperGeo: THREE.BufferGeometry,
      lowerGeo: THREE.BufferGeometry,
      parentYZ: [number, number],
    ): { upper: THREE.Group; lower: THREE.Group | null } => {
      const upper = new THREE.Group();
      upper.position.set(side * Lkin.x, Lkin.P[0] - parentYZ[0], Lkin.P[1] - parentYZ[1]);
      const uMesh = new THREE.Mesh(upperGeo, assets.furMat);
      uMesh.castShadow = castShadow;
      uMesh.receiveShadow = true;
      upper.add(uMesh);

      let lower: THREE.Group | null = null;
      if (!this.isLowQuality) {
        lower = new THREE.Group();
        lower.position.set(0, Lkin.K[0] - Lkin.P[0], Lkin.K[1] - Lkin.P[1]);
        const lMesh = new THREE.Mesh(lowerGeo, assets.furMat);
        lMesh.castShadow = castShadow;
        lMesh.receiveShadow = true;
        lower.add(lMesh);
        upper.add(lower);
      }
      return { upper, lower };
    };

    const flRig = makeLegRig(kin.front, -1, assets.frontUpperGeos[0], assets.frontLowerGeos[0], kin.chestBoneYZ);
    const frRig = makeLegRig(kin.front, 1, assets.frontUpperGeos[1], assets.frontLowerGeos[1], kin.chestBoneYZ);
    const blRig = makeLegRig(kin.hind, -1, assets.hindUpperGeos[0], assets.hindLowerGeos[0], kin.pelvisBoneYZ);
    const brRig = makeLegRig(kin.hind, 1, assets.hindUpperGeos[1], assets.hindLowerGeos[1], kin.pelvisBoneYZ);

    chestBone.add(flRig.upper, frRig.upper);
    pelvisBone.add(blRig.upper, brRig.upper);
    grp.add(bodyGroup);

    const collarWorldY = (kin.neckBoneYZ[0] + assets.collarLocalOnNeck[1]) * seedScale;
    const collarWorldZ = (kin.neckBoneYZ[1] + assets.collarLocalOnNeck[2]) * seedScale;

    return {
      group: grp,
      bodyGroup,
      headGroup,
      tailPivot,
      legs: [flRig.upper, frRig.upper, blRig.upper, brRig.upper],
      lowerLegs: [flRig.lower, frRig.lower, blRig.lower, brRig.lower],
      spineBones: [chestBone, lumbarBone, pelvisBone, neckBone],
      tail2Pivot,
      earPivots: [earLeft, earRight],
      breed,
      baseBodyY: kin.baseBodyY,
      collarLocalPos: new THREE.Vector3(0, collarWorldY, collarWorldZ),
      leashMesh: null,
      seed,
    };
  }

  attachLeash(
    parentGroup: THREE.Group,
    dog: ArticulatedDogRig,
    handLocalPos: THREE.Vector3,
  ): THREE.Mesh {
    const start = handLocalPos.clone();
    const end = dog.collarLocalPos.clone().add(dog.group.position);
    const mid = new THREE.Vector3().lerpVectors(start, end, 0.5);
    mid.y = Math.min(start.y, end.y) - 0.14;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geo = new THREE.TubeGeometry(curve, 10, 0.0085, 5, false);
    this.ownedGeos.push(geo);
    const mesh = new THREE.Mesh(geo, this.leashMat);
    dog.leashMesh = mesh;
    parentGroup.add(mesh);
    return mesh;
  }

  createDynamicLeash(parentGroup: THREE.Group, dog: ArticulatedDogRig): THREE.Mesh {
    const segs = 10;
    const sides = 4;
    const vertCount = (segs + 1) * sides;
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = i * sides;
      const b = (i + 1) * sides;
      for (let s = 0; s < sides; s++) {
        const sNext = (s + 1) % sides;
        indices.push(a + s, b + s, a + sNext);
        indices.push(a + sNext, b + s, b + sNext);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.ownedGeos.push(geo);
    const mesh = new THREE.Mesh(geo, this.leashMat);
    mesh.frustumCulled = false;
    mesh.userData.leashSegs = segs;
    mesh.userData.leashSides = sides;
    dog.leashMesh = mesh;
    parentGroup.add(mesh);
    return mesh;
  }

  updateLeash(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
    const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr) return;
    const arr = posAttr.array as Float32Array;
    const segs = (mesh.userData.leashSegs as number) || 10;
    const sides = (mesh.userData.leashSides as number) || 4;
    const r = 0.0085;
    const sag = Math.min(0.24, Math.max(0.06, start.distanceTo(end) * 0.14));
    const midX = (start.x + end.x) * 0.5;
    const midY = Math.min(start.y, end.y) - sag;
    const midZ = (start.z + end.z) * 0.5;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const inv = 1 - t;
      const px = inv * inv * start.x + 2 * inv * t * midX + t * t * end.x;
      const py = inv * inv * start.y + 2 * inv * t * midY + t * t * end.y;
      const pz = inv * inv * start.z + 2 * inv * t * midZ + t * t * end.z;

      const base = i * sides * 3;
      arr[base] = px + r;
      arr[base + 1] = py;
      arr[base + 2] = pz;
      arr[base + 3] = px;
      arr[base + 4] = py + r;
      arr[base + 5] = pz;
      arr[base + 6] = px - r;
      arr[base + 7] = py;
      arr[base + 8] = pz;
      arr[base + 9] = px;
      arr[base + 10] = py - r;
      arr[base + 11] = pz;
    }
    posAttr.needsUpdate = true;
  }

  /** Transform a 2D (y, z) offset rotated by X-pitch `angle` (standard Three.js rotation.x). */
  private rotateYZ(dy: number, dz: number, angle: number): [number, number] {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [dy * c - dz * s, dy * s + dz * c];
  }

  private solveLegIK(
    Lkin: LegKinematics,
    upper: THREE.Group,
    lower: THREE.Group | null,
    side: -1 | 1,
    pivotY: number,
    pivotZ: number,
    targetFy: number,
    targetFz: number,
    parentPitch: number,
    trackYaw: number,
    baseLocalY: number,
    baseLocalZ: number,
  ): void {
    let py = pivotY;
    let pz = pivotZ;
    let dy = targetFy - py;
    let dz = targetFz - pz;
    let d = Math.hypot(dy, dz);

    const maxReach = (Lkin.a + Lkin.b) * 0.996;
    const minReach = Math.abs(Lkin.a - Lkin.b) + 0.015;
    let giveY = 0;
    let giveZ = 0;

    if (d > maxReach && d > 1e-5) {
      const u = (d - maxReach) / d;
      giveY = dy * u;
      giveZ = dz * u;
      py += giveY;
      pz += giveZ;
      dy = targetFy - py;
      dz = targetFz - pz;
      d = maxReach;
    } else if (d < minReach && d > 1e-5) {
      const s = minReach / d;
      dy *= s;
      dz *= s;
      d = minReach;
    }

    const cP = Math.cos(parentPitch);
    const sP = Math.sin(parentPitch);
    upper.position.set(
      side * Lkin.x,
      baseLocalY + giveY * cP + giveZ * sP,
      baseLocalZ - giveY * sP + giveZ * cP,
    );

    const th = legAng(dy, dz);
    if (lower) {
      const cosA = clamp(
        (Lkin.a * Lkin.a + d * d - Lkin.b * Lkin.b) / Math.max(1e-6, 2 * Lkin.a * d),
        -1,
        1,
      );
      const alpha = Math.acos(cosA);
      const A = th - alpha;
      const ky = -Math.cos(A) * Lkin.a;
      const kz = -Math.sin(A) * Lkin.a;
      const B = legAng(dy - ky, dz - kz);
      const upperWorldPitch = A - Lkin.t1;
      upper.rotation.set(upperWorldPitch - parentPitch, 0, trackYaw);
      lower.rotation.set(B - Lkin.t2 - upperWorldPitch, 0, 0);
    } else {
      upper.rotation.set(th - Lkin.t0 - parentPitch, 0, trackYaw);
    }
  }

  /**
   * Animate speed-locked 2-beat diagonal trot / walk / calm breathing idle / natural seated pose
   * with seamless 4-bone SkinnedMesh spine flex, 2-bone leg IK, 2-segment wave tail, and ear bounce.
   */
  animateDog(rig: ArticulatedDogRig, phase: number, speedFactor: number, seated = false): void {
    const assets = this.getBreedAssets(rig.breed);
    const spec = BREED_SPECS[rig.breed];
    const kin = assets.kin;
    const [fl, fr, bl, br] = rig.legs;
    const [fl2, fr2, bl2, br2] = rig.lowerLegs ?? [null, null, null, null];
    const bones = rig.spineBones;
    const tail2 = rig.tail2Pivot ?? null;
    const ears = rig.earPivots;
    const seedOff = ((rig.seed ?? 0) % 13) * 0.71;

    const relFrontY = kin.front.P[0] - kin.chestBoneYZ[0];
    const relFrontZ = kin.front.P[1] - kin.chestBoneYZ[1];
    const relHindY = kin.hind.P[0] - kin.pelvisBoneYZ[0];
    const relHindZ = kin.hind.P[1] - kin.pelvisBoneYZ[1];

    // Helper to forward-kinematics shoulder & hip positions through bodyGroup -> chest -> lumbar -> pelvis
    const computeJointAnchors = (
      bodyY: number,
      bodyPitch: number,
      lumbarPitch: number,
      pelvisPitch: number,
    ) => {
      const [cDy, cDz] = this.rotateYZ(kin.chestBoneYZ[0] - kin.baseBodyY, kin.chestBoneYZ[1], bodyPitch);
      const chestWY = bodyY + cDy;
      const chestWZ = cDz;

      const [fDy, fDz] = this.rotateYZ(relFrontY, relFrontZ, bodyPitch);
      const fPy = chestWY + fDy;
      const fPz = chestWZ + fDz;

      const [lDy, lDz] = this.rotateYZ(
        kin.lumbarBoneYZ[0] - kin.chestBoneYZ[0],
        kin.lumbarBoneYZ[1] - kin.chestBoneYZ[1],
        bodyPitch,
      );
      const lumWY = chestWY + lDy;
      const lumWZ = chestWZ + lDz;

      const accLumbar = bodyPitch + lumbarPitch;
      const [pDy, pDz] = this.rotateYZ(
        kin.pelvisBoneYZ[0] - kin.lumbarBoneYZ[0],
        kin.pelvisBoneYZ[1] - kin.lumbarBoneYZ[1],
        accLumbar,
      );
      const pelWY = lumWY + pDy;
      const pelWZ = lumWZ + pDz;

      const accPelvis = accLumbar + pelvisPitch;
      const [hDy, hDz] = this.rotateYZ(relHindY, relHindZ, accPelvis);
      return { fPy, fPz, hPy: pelWY + hDy, hPz: pelWZ + hDz, accPelvis };
    };

    // ------------------------------------------------------------------------
    // SEATED POSE: smooth curved spine, upright chest, haunches resting on ground!
    // ------------------------------------------------------------------------
    if (seated) {
      const breath = Math.sin(phase * 0.7 + seedOff) * 0.004;
      const bodyPitch = kin.seatBodyPitch + breath * 1.3;
      const lumbarPitch = kin.seatLumbarPitch;
      const pelvisPitch = kin.seatPelvisPitch;
      const bodyY = kin.baseBodyY - kin.seatDrop + breath;

      rig.bodyGroup.position.set(0, bodyY, 0);
      rig.bodyGroup.rotation.set(bodyPitch, 0, 0);

      if (bones) {
        bones[0].rotation.set(0, 0, 0);
        bones[1].rotation.set(lumbarPitch, 0, 0);
        bones[2].rotation.set(pelvisPitch, 0, 0);
        bones[3].rotation.set(-bodyPitch * 0.55, Math.sin(phase * 0.45 + seedOff) * 0.10, 0);
      }

      const { fPy, fPz, hPy, hPz, accPelvis } = computeJointAnchors(
        bodyY,
        bodyPitch,
        lumbarPitch,
        pelvisPitch,
      );

      // Front paws planted cleanly straight down beneath proud chest
      const frontTargetZ = kin.front.F[1] + 0.015;
      this.solveLegIK(kin.front, fl, fl2, -1, fPy, fPz, kin.front.F[0], frontTargetZ, bodyPitch, -0.04, relFrontY, relFrontZ);
      this.solveLegIK(kin.front, fr, fr2, 1, fPy, fPz, kin.front.F[0], frontTargetZ, bodyPitch, 0.04, relFrontY, relFrontZ);

      // Hind paws folded forward beside haunches cleanly on y = 0
      const seatedHindZ = hPz + spec.bodyLength * 0.29;
      this.solveLegIK(kin.hind, bl, bl2, -1, hPy, hPz, kin.hind.F[0], seatedHindZ, accPelvis, -0.14, relHindY, relHindZ);
      this.solveLegIK(kin.hind, br, br2, 1, hPy, hPz, kin.hind.F[0], seatedHindZ, accPelvis, 0.14, relHindY, relHindZ);

      const lookStep = (phase * 0.35 + seedOff) / 2.2;
      const li = Math.floor(lookStep);
      const le = smoothstep(0, 1, clamp((lookStep - li) * 3.0, 0, 1));
      const yaw = lerp((rnd1(li) - 0.5) * 0.78, (rnd1(li + 1) - 0.5) * 0.78, le);
      const tilt = lerp((rnd1(li + 31) - 0.5) * 0.20, (rnd1(li + 32) - 0.5) * 0.20, le);
      rig.headGroup.rotation.set(-bodyPitch * 0.45 - 0.03 + Math.sin(phase * 0.7) * 0.025, yaw, tilt);

      const wag = Math.sin(phase * 1.85 + seedOff);
      rig.tailPivot.rotation.set(-(lumbarPitch + pelvisPitch) * 0.62 - 0.14, wag * 0.38, 0);
      if (tail2) {
        tail2.rotation.set(0.16, Math.sin(phase * 1.85 + seedOff - 0.65) * 0.34, 0);
      }
      if (ears) {
        const earRest = spec.earStyle === 'floppy' || spec.earStyle === 'long-flop' ? 0.03 : 0;
        ears[0].rotation.set(0, 0, -earRest + Math.sin(phase * 1.1) * 0.02);
        ears[1].rotation.set(0, 0, earRest - Math.sin(phase * 1.1) * 0.02);
      }
      return;
    }

    // ------------------------------------------------------------------------
    // STANDING IDLE / WALK / SPEED-LOCKED 2-BEAT DIAGONAL TROT
    // ------------------------------------------------------------------------
    const sp = Math.max(0, speedFactor);
    const m = smoothstep(0.03, 0.28, sp);
    const ph = frac(phase / TAU);
    const duty = 0.46;
    const reach = kin.strideReach * clamp(sp, 0.25, 1.18) * m;

    const trotBob = m * (0.010 * Math.cos(ph * 2 * TAU - 2.4 * duty * Math.PI) - 0.008);
    const idleBreath = (1 - m) * 0.003 * Math.sin(phase * 0.9 + seedOff);
    const bob = trotBob + idleBreath;

    const bodyPitch = m * 0.032 * Math.sin(ph * 2 * TAU + 0.4);
    const bodyRoll = m * 0.026 * Math.sin(ph * TAU);
    const bodyY = kin.baseBodyY + bob;

    const lumbarPitch = m * (-0.024 * Math.sin(ph * 2 * TAU - 0.2));
    const lumbarYaw = m * (-0.048 * Math.sin(ph * TAU - 0.25));
    const pelvisPitch = m * (-0.024 * Math.sin(ph * 2 * TAU - 0.5));
    const pelvisYaw = m * (-0.034 * Math.sin(ph * TAU - 0.55));

    rig.bodyGroup.position.set(0, bodyY, 0);
    rig.bodyGroup.rotation.set(bodyPitch, m * 0.032 * Math.sin(ph * TAU), bodyRoll);

    const lookStep = (phase * 0.35 + seedOff) / 2.4;
    const li = Math.floor(lookStep);
    const le = smoothstep(0, 1, clamp((lookStep - li) * 3.0, 0, 1));
    const idleYaw = lerp((rnd1(li) - 0.5) * 1.05, (rnd1(li + 1) - 0.5) * 1.05, le) * (1 - m);
    const idlePitch = lerp((rnd1(li + 41) - 0.55) * 0.28, (rnd1(li + 42) - 0.55) * 0.28, le) * (1 - m);
    const idleTilt = lerp((rnd1(li + 81) - 0.5) * 0.20, (rnd1(li + 82) - 0.5) * 0.20, le) * (1 - m);

    if (bones) {
      bones[0].rotation.set(0, 0, 0);
      bones[1].rotation.set(lumbarPitch, lumbarYaw, -bodyRoll * 0.4);
      bones[2].rotation.set(pelvisPitch, pelvisYaw, -bodyRoll * 0.35);
      bones[3].rotation.set(
        -bodyPitch * 0.55 + m * 0.04 * Math.sin(ph * 2 * TAU + 0.9),
        idleYaw * 0.35 - lumbarYaw * 0.45,
        0,
      );
    }

    const { fPy, fPz, hPy, hPz, accPelvis } = computeJointAnchors(
      bodyY,
      bodyPitch,
      lumbarPitch,
      pelvisPitch,
    );

    const legSpecs: Array<[THREE.Group, THREE.Group | null, LegKinematics, -1 | 1, number, number, number, number, number, number, number]> = [
      [fl, fl2, kin.front, -1, 0.0, 0.012, fPy, fPz, bodyPitch, relFrontY, relFrontZ],
      [fr, fr2, kin.front, 1, 0.5, -0.014, fPy, fPz, bodyPitch, relFrontY, relFrontZ],
      [bl, bl2, kin.hind, -1, 0.5, -0.018, hPy, hPz, accPelvis, relHindY, relHindZ],
      [br, br2, kin.hind, 1, 0.0, 0.014, hPy, hPz, accPelvis, relHindY, relHindZ],
    ];

    for (const [upper, lower, Lkin, side, phaseOff, idleOffZ, pY, pZ, pPitch, bLocY, bLocZ] of legSpecs) {
      const p = frac(ph + phaseOff);
      let fzOff: number;
      let fy = Lkin.F[0];

      if (p < duty) {
        fzOff = lerp(reach, -reach, p / duty);
      } else {
        const q = (p - duty) / (1 - duty);
        const eq = q * q * (3 - 2 * q);
        fzOff = lerp(-reach, reach, eq);
        const lift = Lkin.isFront ? kin.pawLiftFront : kin.pawLiftHind;
        fy += m * lift * Math.sin(Math.PI * Math.pow(q, 0.82));
      }

      const targetFz = Lkin.F[1] + fzOff + (1 - m) * idleOffZ;
      const trackYaw = -side * 0.055 * m;
      this.solveLegIK(Lkin, upper, lower, side, pY, pZ, fy, targetFz, pPitch, trackYaw, bLocY, bLocZ);
    }

    rig.headGroup.rotation.set(
      idlePitch - bodyPitch * 0.45 + m * (0.028 * Math.sin(ph * 2 * TAU + 0.5)),
      idleYaw * 0.65 + m * 0.07 * Math.sin(phase * 0.35 + seedOff),
      idleTilt + m * 0.025 * Math.sin(ph * TAU),
    );

    if (ears) {
      const flopAmp =
        spec.earStyle === 'floppy' || spec.earStyle === 'long-flop'
          ? 0.13
          : spec.earStyle === 'semi-flop'
            ? 0.075
            : 0.02;
      const bounce = m * flopAmp * Math.sin(ph * 2 * TAU - 0.85);
      ears[0].rotation.set(0, 0, -Math.abs(bounce) * 0.65 - bounce * 0.35);
      ears[1].rotation.set(0, 0, Math.abs(bounce) * 0.65 + bounce * 0.35);
    }

    const wagAngle = m > 0.2 ? ph * TAU : phase * 1.4 + seedOff;
    const baseWagAmp = spec.tailStyle === 'nub' ? 0.36 : spec.tailStyle === 'curled' ? 0.15 : 0.42;
    const tailPitch =
      spec.tailStyle === 'feathered'
        ? lerp(-0.14, 0.12, m) + m * 0.05 * Math.sin(ph * 2 * TAU + 1.2)
        : m * 0.045 * Math.sin(ph * 2 * TAU + 1.2);

    rig.tailPivot.rotation.set(tailPitch, Math.sin(wagAngle) * baseWagAmp, 0);
    if (tail2) {
      const tipAmp = spec.tailStyle === 'curled' ? 0.14 : 0.46;
      tail2.rotation.set(
        m * 0.07 * Math.sin(ph * 2 * TAU + 0.3),
        Math.sin(wagAngle - 0.72) * tipAmp,
        0,
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.furTex?.dispose();
    this.shadowTex?.dispose();
    this.shadowGeo.dispose();
    this.shadowMat.dispose();
    this.shinyMat.dispose();
    this.catchlightMat.dispose();
    this.tongueMat.dispose();
    this.brassTagMat.dispose();
    this.leashMat.dispose();
    for (const m of this.collarMats) m.dispose();
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos.length = 0;

    for (const a of this.breedCache.values()) {
      a.trunkGeo.dispose();
      a.headFurGeo.dispose();
      a.headShinyGeo?.dispose();
      a.headCatchlightGeo?.dispose();
      a.headTongueGeo?.dispose();
      a.earLeftGeo.dispose();
      a.earRightGeo.dispose();
      for (const g of a.frontUpperGeos) g.dispose();
      for (const g of a.frontLowerGeos) g.dispose();
      for (const g of a.hindUpperGeos) g.dispose();
      for (const g of a.hindLowerGeos) g.dispose();
      a.tail1Geo.dispose();
      a.tail2Geo?.dispose();
      a.collarGeo.dispose();
      a.tagGeo.dispose();
      a.furMat.dispose();
    }
    this.breedCache.clear();
  }
}
