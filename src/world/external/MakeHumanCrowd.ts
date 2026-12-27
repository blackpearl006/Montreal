/**
 * MakeHuman GPU-skinned crowd bridge & 100STYLE gait pose engine for Montréal.
 *
 * Credits & Licenses:
 * - 30-bone procedural pose solver, arm HOLD/GRIP library, mixPose, cloth weave,
 *   subsurface wrap lighting, and contact shadow ovals ported and adapted to
 *   TypeScript from `boris-bikes` (`src/people/pose.js`, `src/people/crowd.js`),
 *   Copyright (c) terminum-labs, MIT License.
 * - Locomotion & idle motion-capture gait curves (`./data/gaits/100style.json`)
 *   extracted from the 100STYLE Motion Capture Dataset:
 *   Ian Mason, Sebastian Starke, Taku Komura (2022), "Real-Time Style Modelling
 *   of Human Locomotion via Feature-Wise Transformations and Local Motion Phases",
 *   Proc. ACM Comput. Graph. Interact. Tech. (I3D 2022), CC-BY 4.0.
 *
 * Uses one standard Three.js `InstancedMesh` per staged body archetype sharing a
 * single `RGBA32F` bone/transform/palette `DataTexture` indexed by a per-instance
 * `aRow` attribute via `texelFetch`. This avoids `WEBGL_multi_draw` / `gl_DrawID`
 * so rendering works uniformly across every WebGL2 GPU and SwiftShader.
 */

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  BODY_IDS,
  CAST_BY_ID,
  DARK_HAIR_TONES,
  DIVERSE_SKINS,
  LIGHT_HAIR_TONES,
  PLATEAU_OUTFITS,
  QUEBECOIS_SKINS,
  type BodyId,
  type CastMemberDef,
} from '../people/castRegistry';

const DEFAULT_ATLAS_SIZE = 512;
const NB = 30; // 0..21 skeleton, 22..23 held props, 24..27 fingers, 28..29 eyes
const TEX_WIDTH = NB * 3 + 13; // 90 bone rows + 2 transform rows + 11 palette rows = 103
const PLACE_ROW_A = NB * 3; // 90: (x, y, z, scale)
const PLACE_ROW_B = NB * 3 + 1; // 91: (cos(yaw+PI), sin(yaw+PI), widthScale, 0)
const PAL_START = NB * 3 + 2; // 92..102: 11 linear RGBA slots (alpha holds roughness, +2 => woven cloth)
const PEOPLE_BASE_URL = './data/vendor/people';
const GAITS_URL = './data/gaits/100style.json';
const DEFAULT_MAX_PEOPLE = 256;
const MAX_UNDER_OVALS = DEFAULT_MAX_PEOPLE * 3;

interface BodyJson {
  id: string;
  as: string;
  T?: number;
  H: number;
  lo: [number, number, number];
  span: number;
  n: number;
  idx: [number, number, number];
  J: number[][];
  fing?: [[number[], number[], number[]], [number[], number[], number[]]] | null;
  eyes?: [number[], number[]] | null;
  v: string;
  i: string;
  a: string;
  x: string;
}

interface BodyData {
  id: BodyId;
  H: number;
  J: number[][];
  fing: [[number[], number[], number[]], [number[], number[], number[]]] | null;
  eyes: [number[], number[]] | null;
  baseSkinHex: number;
  darkBakedSkin: boolean;
  smoothSlot: number;
  gait: number;
  stoop: number;
}

interface BodyEntry {
  data: BodyData;
  mesh: THREE.InstancedMesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  depthMaterial: THREE.MeshDepthMaterial;
  albedoTex: THREE.DataTexture;
  auxTex: THREE.DataTexture;
  rowAttr: THREE.InstancedBufferAttribute;
  rowArray: Float32Array;
  count: number;
}

export interface CrowdPersonSpec {
  x: number;
  y: number;
  z: number;
  /** Heading in radians using Three.js/world convention (0 = +Z, +PI/2 = +X). */
  yaw: number;
  scale?: number;
  bodyId?: string;
  seed: number;
  /** Normalized gait phase in [0, 1) representing one full two-step stride cycle. */
  walkPhase: number;
  speedMs: number;
  sitting?: boolean;
  waving?: boolean;
  hasPhone?: boolean;
  hasCup?: boolean;
  hasLeash?: boolean;
  hasBag?: boolean;
  hasStick?: boolean;
  plateauStyle?: boolean;
  lookYaw?: number;
  nod?: number;
  sip?: number;
  /** Optional 100STYLE locomotion override ('neutral', 'rushed', 'old', etc.). */
  gaitStyle?: string;
  /** Optional step-direction skew relative to body facing (radians, boris-bikes pose.js). */
  skew?: number;
}

const SLOT_NAMES = [
  'fix',
  'skin',
  'hair',
  'top',
  'jacket',
  'bottom',
  'shoes',
  'acc',
  'acc2',
  'held',
  'held2',
] as const;

const SLOT_ROUGHNESS = [0.6, 0.58, 0.66, 0.92, 0.88, 0.92, 0.42, 0.88, 0.6, 0.8, 0.5];

// ---------------------------------------------------------------------------
// Deterministic hashing & math helpers
// ---------------------------------------------------------------------------

function hash2(a: number, b: number): number {
  let x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  x = x - Math.floor(x);
  return x;
}

function hash1(x: number): number {
  const q = Math.sin(x * 127.1) * 43758.5453;
  return q - Math.floor(q);
}

function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function softMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// ---------------------------------------------------------------------------
// 100STYLE 64-sample gait & idle library (Mason, Starke, Komura 2022, CC-BY 4.0)
// ---------------------------------------------------------------------------

export type GaitStyleKey =
  | 'neutral'
  | 'neutral_fr'
  | 'rushed'
  | 'handsInPockets'
  | 'old'
  | 'proud'
  | 'strutting'
  | 'elated'
  | 'depressed'
  | 'walkingStick'
  | 'onPhoneRight';

export type IdleStyleKey = 'neutral' | 'handsInPockets' | 'old' | 'onPhoneRight';

const KNOWN_GAIT_STYLES: ReadonlySet<string> = new Set<GaitStyleKey>([
  'neutral',
  'neutral_fr',
  'rushed',
  'handsInPockets',
  'old',
  'proud',
  'strutting',
  'elated',
  'depressed',
  'walkingStick',
  'onPhoneRight',
]);

interface GaitCurves {
  pelvisBob: number[];
  pelvisSway: number[];
  pelvisPitch: number[];
  pelvisYaw: number[];
  pelvisRoll: number[];
  spinePitch: number[];
  spineYaw: number[];
  spineRoll: number[];
  headPitch: number[];
  headYaw: number[];
  headRoll: number[];
  hipFlexL: number[];
  hipFlexR: number[];
  kneeFlexL: number[];
  kneeFlexR: number[];
  ankleFlexL: number[];
  ankleFlexR: number[];
  footLiftL: number[];
  footLiftR: number[];
  footXL: number[];
  footXR: number[];
  contactL?: number[];
  contactR?: number[];
  shoulderPitchL: number[];
  shoulderAbdL: number[];
  elbowFlexL: number[];
  elbowInwardL: number[];
  shoulderPitchR: number[];
  shoulderAbdR: number[];
  elbowFlexR: number[];
  elbowInwardR: number[];
}

export interface GaitCycleEntry {
  source: string;
  isRun: boolean;
  refSpeed: number;
  stride: number;
  stridePerUnitSpeed: number;
  cycleDuration: number;
  stanceRatioL: number;
  stanceRatioR: number;
  rightPhaseOffset: number;
  pelvisHeightOffset: number;
  samples: number;
  gripL?: string;
  gripR?: string;
  curves: GaitCurves;
  /** Precomputed DC means (filled once on load) for speed-proportional AC modulation. */
  _meanShL?: number;
  _meanShR?: number;
  _meanPYaw?: number;
  _meanSYaw?: number;
}

export interface IdleClipEntry {
  source: string;
  duration: number;
  pelvisHeightOffset: number;
  samples: number;
  gripL?: string;
  gripR?: string;
  curves: GaitCurves;
}

export interface GaitLibraryJson {
  version: number;
  credit: string;
  samples: number;
  refHeightM: number;
  gaits: Record<string, GaitCycleEntry>;
  idles: Record<string, IdleClipEntry>;
}

/** Sample a periodic 64-sample curve at phase `ph` in [0, 1) with linear wrap interpolation. */
function sampleCurve(arr: number[] | undefined, ph: number): number {
  if (!arr || arr.length === 0) return 0;
  const n = arr.length;
  const u = ph >= 0 && ph < 1 ? ph : ((ph % 1) + 1) % 1;
  const f = u * n;
  const i0 = Math.floor(f);
  const frac = f - i0;
  if (n === 64) {
    const a = i0 & 63;
    const b = (a + 1) & 63;
    return arr[a] + (arr[b] - arr[a]) * frac;
  }
  const a = i0 % n;
  const b = (a + 1) % n;
  return arr[a] + (arr[b] - arr[a]) * frac;
}

function meanOf(arr: number[] | undefined): number {
  if (!arr || arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

/**
 * Resolve the 100STYLE locomotion style key for a person given their cast registry
 * metadata, body archetype, and live `CrowdPersonSpec`.
 */
export function resolveGaitStyle(
  bodyId: string,
  cast: CastMemberDef | undefined,
  spec: Pick<
    CrowdPersonSpec,
    'seed' | 'speedMs' | 'hasPhone' | 'hasCup' | 'hasLeash' | 'hasStick' | 'waving' | 'gaitStyle'
  >,
): GaitStyleKey {
  if (spec.gaitStyle && KNOWN_GAIT_STYLES.has(spec.gaitStyle)) {
    return spec.gaitStyle as GaitStyleKey;
  }

  const speed = Math.max(0, spec.speedMs);
  if (speed > 2.15) return 'neutral_fr';
  if (spec.hasStick) return 'walkingStick';
  if (spec.hasPhone && !spec.waving) return 'onPhoneRight';

  const handsBusy = Boolean(spec.hasCup || spec.hasLeash || spec.waving);
  const castHint = cast?.gaitStyle as string | undefined;
  const idLower = bodyId.toLowerCase();

  // Direct 100STYLE hint from castRegistry (set by castWomen.ts / castMen.ts)
  if (castHint && KNOWN_GAIT_STYLES.has(castHint)) {
    if (castHint === 'old' && !handsBusy && hash2(spec.seed, 101) < 0.32) {
      return 'walkingStick';
    }
    if ((castHint === 'handsInPockets' || castHint === 'walkingStick') && handsBusy) {
      return 'neutral';
    }
    return castHint as GaitStyleKey;
  }

  // Body-ID semantics for seniors and runners
  if (idLower.includes('runner') || idLower.includes('jog') || castHint === 'jog') {
    return 'neutral_fr';
  }
  if (
    idLower.includes('old') ||
    idLower.includes('senior') ||
    castHint === 'measured' ||
    (cast?.stoop ?? 0) >= 0.15
  ) {
    return !handsBusy && hash2(spec.seed, 103) < 0.35 ? 'walkingStick' : 'old';
  }

  // Role-driven deterministic assignment across Montreal pedestrians
  const roll = hash2(spec.seed, 107);
  if (castHint === 'brisk' || cast?.as === 'ped_city') {
    if (roll < 0.52) return 'rushed';
    if (roll < 0.72) return 'proud';
    if (roll < 0.86 && !handsBusy) return 'onPhoneRight';
    return 'neutral';
  }

  if (castHint === 'casual') {
    if (roll < 0.36 && !handsBusy) return 'handsInPockets';
    if (roll < 0.66) return 'neutral';
    if (roll < 0.78) return 'elated';
    if (roll < 0.9) return 'strutting';
    return 'depressed';
  }

  // General walkers ('walk' / default)
  if (roll < 0.36) return 'neutral';
  if (roll < 0.54 && !handsBusy) return 'handsInPockets';
  if (roll < 0.68) return 'proud';
  if (roll < 0.8) return 'strutting';
  if (roll < 0.9 && !handsBusy) return 'onPhoneRight';
  if (roll < 0.96) return 'elated';
  return 'depressed';
}

/** Map a locomotion style key to its matching 100STYLE standing idle clip. */
export function resolveIdleStyle(
  style: GaitStyleKey,
  seed: number,
  handsBusy: boolean,
  hasPhone: boolean,
): IdleStyleKey {
  if (hasPhone) return 'onPhoneRight';
  if (style === 'old' || style === 'walkingStick') return 'old';
  if (style === 'handsInPockets' && !handsBusy) return 'handsInPockets';
  if (style === 'onPhoneRight' && !handsBusy) return 'onPhoneRight';
  if (!handsBusy) {
    const r = hash2(seed, 113);
    if (r < 0.22) return 'handsInPockets';
    if (r < 0.34) return 'onPhoneRight';
  }
  return 'neutral';
}

// ---------------------------------------------------------------------------
// 30-bone pose engine (ported & adapted from boris-bikes/src/people/pose.js,
// Copyright terminum-labs, MIT License) + 100STYLE curve driver
// ---------------------------------------------------------------------------

interface HoldPose {
  p: [number, number, number];
  n: [number, number, number];
  e: [number, number, number];
  f: [number, number, number];
}

const HOLD: Record<string, HoldPose> = {
  phone: { p: [-0.09, -0.19, 0.3], n: [-0.25, 0.55, -0.8], e: [0.55, -1, -0.25], f: [-0.45, 0.55, 0.7] },
  call: { p: [-0.045, 0.15, 0.06], n: [-1, 0.1, -0.1], e: [0.7, -1, 0.25], f: [-0.1, 0.8, -0.35] },
  coffee: { p: [-0.05, -0.24, 0.27], n: [-1, 0, 0.1], e: [0.35, -1, -0.35], f: [-0.35, 0.15, 0.9] },
  sip: { p: [-0.13, 0.06, 0.2], n: [-0.6, 0.1, -0.75], e: [0.8, -1, 0.2], f: [-0.6, 0.65, 0.2] },
  umbrella: { p: [-0.07, -0.16, 0.21], n: [-1, 0, 0.1], e: [0.3, -1, -0.2], f: [-0.3, 0.35, 0.85] },
  pocket: { p: [0.03, -0.47, 0.05], n: [-1, 0, -0.1], e: [0.8, 0, -0.9], f: [-0.45, -0.85, 0.25] },
  strap: { p: [-0.07, -0.13, 0.13], n: [-0.3, 0.1, -0.9], e: [0.35, -1, -0.1], f: [-0.5, 0.8, 0.1] },
  stick: { p: [0.08, -0.47, 0.17], n: [-0.3, -0.95, 0], e: [0.5, 0, -0.9], f: [0, -0.5, 0.85] },
  folded: { p: [-0.27, -0.25, 0.17], n: [0, 0.1, -1], e: [1, -0.55, -0.1], f: [-1, 0.12, 0.12] },
  camera: { p: [-0.1, 0.06, 0.2], n: [-0.9, 0.2, -0.2], e: [0.6, -1, 0.1], f: [-0.35, 0.75, 0.5] },
  lap: { p: [-0.06, -0.42, 0.27], n: [0, -1, 0], e: [0.8, -0.2, -0.6], f: [-0.3, -0.3, 0.9] },
  hip: { p: [0.07, -0.4, -0.02], n: [-1, 0.2, 0.1], e: [1, 0.1, -0.8], f: [-0.7, -0.6, 0.3] },
  talk: { p: [-0.02, -0.2, 0.27], n: [-0.6, 0.75, 0.1], e: [0.4, -1, -0.3], f: [-0.2, 0.35, 0.9] },
  fold: { p: [-0.12, -0.33, 0.2], n: [-0.4, 0.2, -0.9], e: [0.8, -0.8, -0.4], f: [-0.95, -0.1, 0.3] },
  wave: { p: [0.22, 0.28, 0.24], n: [0.1, 0.0, -1.0], e: [0.95, -0.35, 0.15], f: [0.15, 1.0, 0.2] },
  leash: { p: [0.09, -0.34, 0.18], n: [-1, 0, 0.1], e: [0.7, -0.4, -0.5], f: [-0.2, -0.6, 0.7] },
};

const GRIP: Record<string, [number, number]> = {
  phone: [-0.3, -0.35],
  call: [-0.2, -0.15],
  coffee: [0.3, 0.75],
  umbrella: [0.75, 1.15],
  pocket: [0.1, 0.15],
  strap: [0.7, 1.2],
  stick: [0.65, 1.1],
  folded: [0.1, 0.1],
  camera: [0.35, 0.7],
  lap: [0.05, 0.1],
  hip: [0.2, 0.3],
  talk: [-0.12, 0.02],
  fold: [0.3, 0.4],
  bag: [0.8, 1.25],
  wave: [-0.18, -0.12],
  leash: [0.25, 0.65],
};

const PAR = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];

interface PoseParams {
  ph: number;
  v: number;
  scale: number;
  gait: number;
  go: number;
  run: boolean;
  t: number;
  seed: number;
  L: string | null;
  R: string | null;
  sip: number;
  look: number;
  nod: number;
  eye: number;
  eyeUp: number;
  gest: number;
  up: number;
  sit: number;
  stoop: number;
  skew?: number;
  lean?: number;
  twist?: number;
  tilt?: number;
  sway?: number;
  wide?: number;
  stance?: number;
  locoClip?: GaitCycleEntry | null;
  idleClip?: IdleClipEntry | null;
  idlePh?: number;
}

interface FootState {
  x: number;
  y: number;
  z: number;
  p: number;
  yaw: number;
  on: number;
  toe: number;
}

const PI = Math.PI;
const TAU = PI * 2;
const HEEL = 0.055;
const ZERO: [number, number, number] = [0, 0, 0];
const X_AXIS: [number, number, number] = [1, 0, 0];

// Reusable scratch buffers so posing produces zero per-frame garbage.
const makeMat = () => new Float64Array(9);
const R_MATS = Array.from({ length: NB }, makeMat);
const P_VECS = Array.from({ length: NB }, () => new Float64Array(3));
const t1 = makeMat();
const t2 = makeMat();
const t3 = makeMat();
const K1 = makeMat();
const K2 = makeMat();
const K3 = makeMat();
const F1 = makeMat();
const F2 = makeMat();
const a3 = new Float64Array(3);
const b3 = new Float64Array(3);
const c3 = new Float64Array(3);
const d3 = new Float64Array(3);
const v1 = new Float64Array(3);
const v2 = new Float64Array(3);
const t3v = new Float64Array(3);
const palm = new Float64Array(3);
const footStates: [FootState, FootState] = [
  { x: 0, y: 0, z: 0, p: 0, yaw: 0, on: 1, toe: 0 },
  { x: 0, y: 0, z: 0, p: 0, yaw: 0, on: 1, toe: 0 },
];

function mul3(a: Float64Array, b: Float64Array, o: Float64Array): Float64Array {
  for (let i = 0; i < 9; i += 3) {
    const x = a[i];
    const y = a[i + 1];
    const z = a[i + 2];
    o[i] = x * b[0] + y * b[3] + z * b[6];
    o[i + 1] = x * b[1] + y * b[4] + z * b[7];
    o[i + 2] = x * b[2] + y * b[5] + z * b[8];
  }
  return o;
}

function setMat(a: Float64Array, b: Float64Array): void {
  for (let i = 0; i < 9; i++) a[i] = b[i];
}

function euler3(x: number, y: number, z: number, o: Float64Array): Float64Array {
  const cx = Math.cos(x);
  const sx = Math.sin(x);
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cz = Math.cos(z);
  const sz = Math.sin(z);
  o[0] = cy * cz + sy * sx * sz;
  o[1] = -cy * sz + sy * sx * cz;
  o[2] = sy * cx;
  o[3] = cx * sz;
  o[4] = cx * cz;
  o[5] = -sx;
  o[6] = -sy * cz + cy * sx * sz;
  o[7] = sy * sz + cy * sx * cz;
  o[8] = cy * cx;
  return o;
}

function norm3(v: Float64Array): Float64Array {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
  return v;
}

function buildFrame(d: ArrayLike<number>, n: ArrayLike<number>, o: Float64Array): Float64Array {
  let x = d[0];
  let y = d[1];
  let z = d[2];
  let k = 1 / (Math.hypot(x, y, z) || 1);
  x *= k;
  y *= k;
  z *= k;
  const q = n[0] * x + n[1] * y + n[2] * z;
  let u = n[0] - x * q;
  let v = n[1] - y * q;
  let w = n[2] - z * q;
  k = 1 / (Math.hypot(u, v, w) || 1);
  u *= k;
  v *= k;
  w *= k;
  o[0] = x;
  o[1] = y;
  o[2] = z;
  o[3] = u;
  o[4] = v;
  o[5] = w;
  o[6] = y * w - z * v;
  o[7] = z * u - x * w;
  o[8] = x * v - y * u;
  return o;
}

function turnTo(
  a: ArrayLike<number>,
  n: ArrayLike<number>,
  b: ArrayLike<number>,
  m: ArrayLike<number>,
  o: Float64Array,
): Float64Array {
  buildFrame(a, n, F1);
  buildFrame(b, m, F2);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      o[i * 3 + j] =
        F2[i] * F1[j] + F2[3 + i] * F1[3 + j] + F2[6 + i] * F1[6 + j];
    }
  }
  return o;
}

function childPos(r: number, c: number, J: number[][]): void {
  const p = P_VECS[r];
  const m = R_MATS[r];
  const q = P_VECS[c];
  const a = J[c];
  const b = J[r];
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  const z = a[2] - b[2];
  q[0] = p[0] + m[0] * x + m[1] * y + m[2] * z;
  q[1] = p[1] + m[3] * x + m[4] * y + m[5] * z;
  q[2] = p[2] + m[6] * x + m[7] * y + m[8] * z;
}

function jointPos(r: number, c: number, a: number[], b: number[]): void {
  const p = P_VECS[r];
  const m = R_MATS[r];
  const q = P_VECS[c];
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  const z = a[2] - b[2];
  q[0] = p[0] + m[0] * x + m[1] * y + m[2] * z;
  q[1] = p[1] + m[3] * x + m[4] * y + m[5] * z;
  q[2] = p[2] + m[6] * x + m[7] * y + m[8] * z;
}

function distJ(J: number[][], a: number, b: number): number {
  return Math.hypot(J[a][0] - J[b][0], J[a][1] - J[b][1], J[a][2] - J[b][2]);
}

function dirJ(J: number[][], a: number, b: number, o: Float64Array): Float64Array {
  o[0] = J[b][0] - J[a][0];
  o[1] = J[b][1] - J[a][1];
  o[2] = J[b][2] - J[a][2];
  return norm3(o);
}

function spinAxis(u: number[], a: number, o: Float64Array): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  const x = u[0];
  const y = u[1];
  const z = u[2];
  o[0] = t * x * x + c;
  o[1] = t * x * y - s * z;
  o[2] = t * x * z + s * y;
  o[3] = t * x * y + s * z;
  o[4] = t * y * y + c;
  o[5] = t * y * z - s * x;
  o[6] = t * x * z - s * y;
  o[7] = t * y * z + s * x;
  o[8] = t * z * z + c;
}

function reachIK(i: number, T: Float64Array, L1: number, L2: number, pole: Float64Array): void {
  const p = P_VECS[i];
  let x = T[0] - p[0];
  let y = T[1] - p[1];
  let z = T[2] - p[2];
  let d = Math.hypot(x, y, z) || 1e-6;
  const maxD = (L1 + L2) * 0.9995;
  if (d > maxD) {
    const s = maxD / d;
    x *= s;
    y *= s;
    z *= s;
    d = maxD;
  }
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const ux = x / d;
  const uy = y / d;
  const uz = z / d;
  const q = pole[0] * ux + pole[1] * uy + pole[2] * uz;
  let vx = pole[0] - ux * q;
  let vy = pole[1] - uy * q;
  let vz = pole[2] - uz * q;
  const k = 1 / (Math.hypot(vx, vy, vz) || 1);
  vx *= k;
  vy *= k;
  vz *= k;
  c3[0] = ux * a + vx * h;
  c3[1] = uy * a + vy * h;
  c3[2] = uz * a + vz * h;
  d3[0] = x - c3[0];
  d3[1] = y - c3[1];
  d3[2] = z - c3[2];
}

function limbLeg(J: number[][], a: number, b: number, d: Float64Array, o: Float64Array): void {
  dirJ(J, a, b, v1);
  turnTo(v1, X_AXIS, d, X_AXIS, o);
}

function limbArm(
  J: number[][],
  a: number,
  b: number,
  d: Float64Array,
  C: Float64Array,
  o: Float64Array,
): void {
  dirJ(J, a, b, v1);
  const x = C[0] * v1[0] + C[1] * v1[1] + C[2] * v1[2];
  const y = C[3] * v1[0] + C[4] * v1[1] + C[5] * v1[2];
  const z = C[6] * v1[0] + C[7] * v1[1] + C[8] * v1[2];
  const k = 1 / (Math.hypot(d[0], d[1], d[2]) || 1);
  const u = d[0] * k;
  const v = d[1] * k;
  const w = d[2] * k;
  const cx = y * w - z * v;
  const cy = z * u - x * w;
  const cz = x * v - y * u;
  const c = x * u + y * v + z * w;
  const q = 1 / (1 + Math.max(-0.98, c));
  t3[0] = c + cx * cx * q;
  t3[1] = cx * cy * q - cz;
  t3[2] = cx * cz * q + cy;
  t3[3] = cy * cx * q + cz;
  t3[4] = c + cy * cy * q;
  t3[5] = cy * cz * q - cx;
  t3[6] = cz * cx * q - cy;
  t3[7] = cz * cy * q + cx;
  t3[8] = c + cz * cz * q;
  mul3(t3, C, o);
}

function blendMat(a: Float64Array, b: Float64Array, t: number, o: Float64Array): Float64Array {
  for (let i = 0; i < 3; i++) {
    v1[i] = mix(a[i * 3], b[i * 3], t);
    v2[i] = mix(a[i * 3 + 1], b[i * 3 + 1], t);
  }
  norm3(v1);
  const q = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  for (let i = 0; i < 3; i++) v2[i] -= v1[i] * q;
  norm3(v2);
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const k = (i + 2) % 3;
    o[i * 3] = v1[i];
    o[i * 3 + 1] = v2[i];
    o[i * 3 + 2] = v1[j] * v2[k] - v1[k] * v2[j];
  }
  return o;
}

function looseArm(
  J: number[][],
  k: number,
  a: number,
  f: number,
  h: number,
  sw: number,
  run: boolean,
  bag: boolean,
  go: number,
  idle: number,
  sd: number,
): void {
  const sg = k ? 1 : -1;
  const am = bag ? 0.3 : 1;
  const fw = Math.max(0, -sw);
  const out = hash1(sd + 31 + k);
  euler3(
    -sw * (run ? 0.75 : 0.4) * am - 0.02 * go + (run ? -0.05 : 0),
    0,
    sg * (run ? 0.02 : (bag ? -0.04 : -0.075) + 0.03 * idle * out),
    t1,
  );
  mul3(R_MATS[3], t1, R_MATS[a]);
  childPos(a, f, J);
  euler3(
    run ? 1.35 - sw * 0.35 : (0.13 + 0.1 * out + fw * 0.32) * am,
    sg * (run ? 0.5 : 0.22 + 0.15 * out),
    0,
    t1,
  );
  mul3(R_MATS[a], t1, R_MATS[f]);
  childPos(f, h, J);
  euler3(run ? 0.1 : bag ? 0 : 0.06 - sw * 0.1, sg * (run ? 0 : 0.7), 0, t1);
  mul3(R_MATS[f], t1, R_MATS[h]);
}

/**
 * Drive upper arm, forearm, and hand bones from 100STYLE chest-local anatomical angles
 * (shoulderPitch, shoulderAbd, elbowFlex, elbowInward) via exact shortest-arc limbArm.
 */
function curveArm(
  J: number[][],
  k: number,
  a: number,
  f: number,
  h: number,
  shPitch: number,
  shAbd: number,
  elFlex: number,
  elInward: number,
  run: boolean,
  bag: boolean,
): void {
  const sg = k ? 1 : -1;
  const abd = clamp(shAbd, -0.35, 1.35);
  const pitch = clamp(shPitch, -1.25, 1.85);
  const flex = clamp(elFlex, 0.02, 2.65);
  const ca = Math.cos(abd);
  const uax = sg * Math.sin(abd);
  const uay = -ca * Math.cos(pitch);
  const uaz = -ca * Math.sin(pitch);

  // Orthonormal forward & medial tangent axes perpendicular to u_arm
  const fx = 0;
  const fy = Math.sin(pitch);
  const fz = -Math.cos(pitch);
  let mx = (fy * uaz - fz * uay) * sg;
  let my = (fz * uax - fx * uaz) * sg;
  let mz = (fx * uay - fy * uax) * sg;
  const ml = Math.hypot(mx, my, mz) || 1;
  mx /= ml;
  my /= ml;
  mz /= ml;

  const cf = Math.cos(flex);
  const sf = Math.sin(flex);
  const ci = Math.cos(elInward);
  const si = Math.sin(elInward);
  const ufx = cf * uax + sf * (ci * fx + si * mx);
  const ufy = cf * uay + sf * (ci * fy + si * my);
  const ufz = cf * uaz + sf * (ci * fz + si * mz);

  // Transform chest-local unit arm/forearm vectors into character space via chest matrix R_MATS[3]
  const C = R_MATS[3];
  c3[0] = C[0] * uax + C[1] * uay + C[2] * uaz;
  c3[1] = C[3] * uax + C[4] * uay + C[5] * uaz;
  c3[2] = C[6] * uax + C[7] * uay + C[8] * uaz;
  d3[0] = C[0] * ufx + C[1] * ufy + C[2] * ufz;
  d3[1] = C[3] * ufx + C[4] * ufy + C[5] * ufz;
  d3[2] = C[6] * ufx + C[7] * ufy + C[8] * ufz;

  limbArm(J, a, f, c3, C, R_MATS[a]);
  childPos(a, f, J);

  // Align forearm pronation/supination anatomically so the palm faces medially
  // (toward torso while running/walking/pockets, toward face/ear when raised on phone).
  // Adapted from boris-bikes/src/people/pose.js (MIT).
  const raised = smoothstep(1.3, 2.1, flex);
  b3[0] = -sg * (0.95 - raised * 0.15);
  b3[1] = 0.12 + raised * 0.18;
  b3[2] = -0.1 - raised * 0.25;
  const pbx = C[0] * b3[0] + C[1] * b3[1] + C[2] * b3[2];
  const pby = C[3] * b3[0] + C[4] * b3[1] + C[5] * b3[2];
  const pbz = C[6] * b3[0] + C[7] * b3[1] + C[8] * b3[2];
  b3[0] = pbx;
  b3[1] = pby;
  b3[2] = pbz;
  dirJ(J, f, h, t3v);
  palm[0] = -sg;
  palm[1] = 0;
  palm[2] = 0;
  turnTo(t3v, palm, d3, b3, t1);
  limbArm(J, f, h, d3, R_MATS[a], t2);
  blendMat(t2, t1, 0.45 + raised * 0.25, R_MATS[f]);
  childPos(f, h, J);

  euler3(run ? 0.06 : bag ? 0 : 0.04, sg * (run ? 0.08 : 0.18), 0, t1);
  mul3(R_MATS[f], t1, R_MATS[h]);
}

/**
 * Limb-length-preserving bone pose blend (ported from boris-bikes/src/people/pose.js, MIT).
 * Blends 30 bone matrices from `from` to `out` by `k` in [0, 1], writing the result into `out`.
 */
export function mixPose(
  b: Pick<BodyData, 'J' | 'fing' | 'eyes'>,
  from: Float32Array,
  out: Float32Array,
  k: number,
): void {
  const J = b.J;
  const rest = (i: number): number[] =>
    i < 22
      ? J[i]
      : i > 27
        ? b.eyes?.[i - 28] ?? J[5]
        : i > 23 && b.fing
          ? b.fing[i > 25 ? 1 : 0][i & 1]
          : i > 23
            ? J[i > 25 ? 13 : 9]
            : ZERO;
  const turn = (m: Float32Array, i: number, o: Float64Array) => {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) o[r * 3 + c] = m[i * 12 + r * 4 + c];
    }
  };
  const at = (m: Float32Array, i: number, r: number) => {
    const o = i * 12 + r * 4;
    const j = rest(i);
    return m[o] * j[0] + m[o + 1] * j[1] + m[o + 2] * j[2] + m[o + 3];
  };
  for (let i = 0; i < NB; i++) {
    turn(from, i, K1);
    turn(out, i, K2);
    blendMat(K1, K2, k, R_MATS[i]);
    if (i === 0) {
      for (let r = 0; r < 3; r++) P_VECS[0][r] = mix(at(from, 0, r), at(out, 0, r), k);
    } else if (i < 22) {
      childPos(PAR[i], i, J);
    }
  }
  for (let i = 22; i < NB; i++) {
    const h = i > 27 ? 5 : i === 22 || i === 26 || i === 27 ? 13 : 9;
    const m = R_MATS[h];
    d3.fill(0);
    for (const [q, w] of [
      [from, 1 - k],
      [out, k],
    ] as const) {
      for (let r = 0; r < 3; r++) {
        const x = (at(q, i, r) - at(q, h, r)) * w;
        for (let c = 0; c < 3; c++) d3[c] += q[h * 12 + r * 4 + c] * x;
      }
    }
    for (let r = 0; r < 3; r++) {
      P_VECS[i][r] = P_VECS[h][r] + m[r * 3] * d3[0] + m[r * 3 + 1] * d3[1] + m[r * 3 + 2] * d3[2];
    }
  }
  for (let i = 0; i < NB; i++) {
    const m = R_MATS[i];
    const j = rest(i);
    const o = i * 12;
    for (let r = 0; r < 3; r++) {
      const x = m[r * 3];
      const y = m[r * 3 + 1];
      const z = m[r * 3 + 2];
      out[o + r * 4] = x;
      out[o + r * 4 + 1] = y;
      out[o + r * 4 + 2] = z;
      out[o + r * 4 + 3] = P_VECS[i][r] - (x * j[0] + y * j[1] + z * j[2]);
    }
  }
}

/** Full two-step stride length (m) at speed `v` (m/s). Phase advance = `speed * dt / stride`. */
export function stride(v: number, H = 1.75, gait = 1): number {
  return (
    (v > 2.1 ? 0.62 + v * 0.62 : 1.36 * Math.sqrt(Math.max(0.05, v) / 1.32)) *
    (H / 1.75) *
    gait
  );
}

/**
 * Style-adjusted stride length (m) combining speed-locked biomechanics with a
 * 100STYLE clip's measured `stridePerUnitSpeed` (when loaded).
 */
export function styleStride(
  v: number,
  clip: Pick<GaitCycleEntry, 'stride' | 'refSpeed' | 'stridePerUnitSpeed'> | null | undefined,
  H = 1.75,
  gait = 1,
): number {
  const base = stride(v, H, gait);
  if (!clip || clip.refSpeed <= 0.05 || clip.stride <= 0.1) return base;
  const styleAtV = Math.max(0.35, clip.stridePerUnitSpeed * Math.max(0.15, v)) * (H / 1.75) * gait;
  return clamp(mix(base, styleAtV, 0.35), base * 0.68, base * 1.32);
}

/** Solves all 30 skinning bone matrices (3x4 row-major) into `out` (length >= 360). */
function solvePose(b: BodyData, s: PoseParams, out: Float32Array): void {
  const J = b.J;
  const H = b.H;
  const K = H / 1.75;
  const go = s.go;
  const v = s.v / s.scale;
  const run = s.run;
  const S = stride(v, H, s.gait);
  const ph = s.ph;
  const t = s.t;
  const sd = s.seed;
  const Lt = distJ(J, 14, 15);
  const Ls = distJ(J, 15, 16);
  const leg = Lt + Ls;
  const sway = s.sway ?? 1;
  const odd = (i: number) => hash1(sd * 1.7 + i) * 2 - 1;
  const load = (s.R === 'bag' ? 1 : 0) - (s.L === 'bag' ? 1 : 0);
  const idle = 1 - go;
  const shiftPhase = Math.sin(t * 0.13 + sd * 7);
  const shift = shiftPhase > 0 ? 1 : -1;
  const w0 = shift * smoothstep(-0.35, 0.35, shiftPhase * shift) * idle * sway;

  const loco = s.sit > 0 ? null : (s.locoClip ?? null);
  const idleClip = s.sit > 0 ? null : (s.idleClip ?? null);
  const hasGait = Boolean(loco || idleClip);
  const lc = loco?.curves ?? null;
  const ic = idleClip?.curves ?? null;
  const iPh = s.idlePh ?? 0;
  const rightOff = loco ? clamp(loco.rightPhaseOffset || 0.5, 0.45, 0.55) : 0.5;
  const speedScale = loco ? clamp(v / Math.max(loco.refSpeed, 0.35), 0.55, 1.35) : 1;
  // Speed-proportional AC oscillation scale: scales arm swing and pelvic/spinal counter-twist
  // smoothly with walking/running speed while preserving static DC postures (phone, pockets, cane).
  const ampScale = loco ? clamp(Math.sqrt(Math.max(0.15, v) / Math.max(loco.refSpeed, 0.45)), 0.72, 1.42) : 1;

  let hipY = 9;
  let maxReachHipY = 9;
  let low = 9;

  for (let k = 0; k < 2; k++) {
    const sg = k ? 1 : -1;
    const i = k ? 18 : 14;
    const A = J[i + 2];
    const st = loco
      ? clamp(k ? loco.stanceRatioR : loco.stanceRatioL, run ? 0.34 : 0.44, 0.74)
      : run
        ? (s.stance ?? 0.36)
        : 0.615;
    const u = k ? (((ph - rightOff) % 1) + 1) % 1 : ph;
    const T = footStates[k];
    const reachZ = S * (st / 2 - (run ? 0 : 0.045));
    const baseXWalk = A[0] * (run ? 0.55 : mix(1, 0.72, go));
    let xWalk = baseXWalk;
    if (lc) {
      const fxCurve = sampleCurve(k ? lc.footXR : lc.footXL, ph) * K;
      // Keep foot on its own side so legs never cross/clip
      const safeFx = sg < 0 ? clamp(fxCurve, -0.2 * K, -0.045 * K) : clamp(fxCurve, 0.045 * K, 0.2 * K);
      xWalk = mix(baseXWalk, safeFx, 0.55);
    }

    let z = 0;
    let y = 0;
    let pitch = 0;

    const placeAt = (f: number, pt: number) => {
      const g = -reachZ + S * f;
      if (pt >= 0) {
        const c = Math.cos(pt);
        const q = Math.sin(pt);
        y = HEEL * q + A[1] * c;
        z = g + HEEL - HEEL * c + A[1] * q;
      } else {
        const p = -pt;
        const cc = Math.cos(p);
        const ss = Math.sin(p);
        const Q = J[i + 3];
        const dz = A[2] - Q[2];
        const dy = A[1] - Q[1];
        z = g - dz + dz * cc - dy * ss;
        y = Q[1] + dz * ss + dy * cc;
      }
    };

    const land = run ? 0.12 : 0.34 * clamp(v / 1.3, 0.3, 1.15);
    const off = -(run ? 0.85 : 1.1 * clamp(v / 1.25, 0.35, 1.1));
    if (!k && !run && go > 0) {
      placeAt(0, land);
      low = y + Math.sqrt(Math.max(0.1, (leg * 0.9975) ** 2 - z * z));
    }

    const curveAnkle = lc ? clamp(sampleCurve(k ? lc.ankleFlexR : lc.ankleFlexL, ph), -1.12, 0.42) : 0;
    const curveLift = lc
      ? clamp(sampleCurve(k ? lc.footLiftR : lc.footLiftL, ph) * K * mix(1, speedScale, 0.35), 0, run ? 0.3 * K : 0.19 * K)
      : 0;
    const curveKnee = lc ? clamp(sampleCurve(k ? lc.kneeFlexR : lc.kneeFlexL, ph), 0.04, 1.85) : 0;

    if (u < st) {
      const procPitch =
        u < 0.1
          ? land * (1 - smoothstep(0, 0.1, u))
          : off * Math.pow(smoothstep(st * 0.6, st + 0.02, u), 1.25);
      pitch = lc ? mix(procPitch, clamp(curveAnkle, -1.05, 0.38), 0.52) : procPitch;
      placeAt(u, pitch);
      T.on = 1;
      T.toe = Math.max(0, pitch);
    } else {
      const q = (u - st) / (1 - st);
      placeAt(st, off * 0.96);
      const z0 = z;
      const y0 = y;
      placeAt(0, land);
      const z1 = z;
      const y1 = y;
      const e = q * q * (3 - 2 * q);
      const vz = S * (1 - st) * 0.75;
      const h00 = 1 - e;
      const m0 = q * (1 - q) * (1 - q);
      const m1 = q * q * (q - 1);
      z = z0 * h00 + z1 * e + vz * (m0 + m1);
      const baseY = y0 * (1 - smoothstep(0, 0.8, q)) + y1 * smoothstep(0.2, 1, q);
      const procLift =
        (run ? 0.3 : 0.075 * clamp(v, 0.4, 1.4)) *
          Math.sin(PI * q) *
          (run ? 1 : 1 - q * 0.45) +
        (run ? 0.12 : 0.05 * clamp(v, 0.4, 1.4)) * Math.sin(PI * Math.min(1, q * 1.7));
      if (lc) {
        const env = smoothstep(0, 0.18, q) * (1 - smoothstep(0.82, 1, q));
        const targetY = Math.max(A[1], A[1] + curveLift);
        y = mix(baseY, Math.max(baseY + procLift * 0.25, targetY), env);
      } else {
        y = baseY + procLift;
      }
      const procPitch = mix(off, land + 0.12 * Math.sin(PI * q), smoothstep(0, 0.72, q));
      pitch = lc ? mix(procPitch, curveAnkle, 0.72) : procPitch;
      T.on = 0;
      T.toe = pitch > 0 ? pitch : pitch * smoothstep(0, 0.3, q);
    }

    const ix = A[0] * mix(1.02, 1.3, hash1(sd + 3)) + sg * (s.wide ?? 0);
    const iz = sg * (hash1(sd + 5) - 0.5) * 0.13;
    const fr = sg === Math.sign(w0) ? 0 : Math.abs(w0);
    T.x = mix(ix, xWalk, go);
    T.y = mix(A[1], y, go);
    T.z = mix(iz + 0.01, z + 0.012, go);
    T.p = pitch * go;
    T.yaw = mix(-sg * (0.12 + fr * 0.12), -sg * (0.075 + 0.055 * odd(11)), go);

    // boris-bikes pose.js skew: align step direction when turning/sidestepping
    if (s.skew && go > 0) {
      const qSkew = z * go;
      T.x -= qSkew * Math.sin(s.skew);
      T.z += qSkew * (Math.cos(s.skew) - 1);
    }

    if (s.sit > 0) {
      T.x = A[0] * (1.05 + 0.5 * hash1(sd + 2));
      T.y = A[1];
      T.z = -0.36 * K - 0.1 * hash1(sd + k * 3);
      T.p = 0;
      T.toe = 0;
      T.yaw = -sg * 0.1;
    }

    const hx = J[i][0] - T.x;
    const reachMax = T.y + Math.sqrt(Math.max(0.1, (leg * 0.9975) ** 2 - hx * hx - T.z * T.z));
    if (T.on || idle > 0.5) {
      maxReachHipY = Math.min(maxReachHipY, reachMax);
    }

    // Stance knee flexion from 100STYLE naturally sets effective stance leg length
    const kneeScale = lc && T.on ? clamp(Math.cos(curveKnee * 0.45), 0.935, 0.9975) : 0.9975;
    const L =
      leg *
      (run
        ? T.on
          ? Math.min(0.955, kneeScale)
          : 1.1
        : mix(
            sg === Math.sign(w0) || !w0 ? 0.9985 : 0.996 - 0.012 * fr,
            T.on ? kneeScale : 1.2,
            go,
          ));
    hipY = softMin(
      hipY,
      T.y + Math.sqrt(Math.max(0.1, L * L - hx * hx - T.z * T.z)),
      run ? 0.03 : 0.016 * go + 0.002,
    );
  }

  const u2 = ph * TAU;
  const D = clamp(v / 1.35, 0, 1.4) * go;
  const drop = J[0][1] - J[14][1];
  const breathe = Math.sin(t * 1.5 + sd * 9) * 0.006;
  const heavy = load * 0.045;
  const ly = clamp(s.look, -1.25, 1.25);

  let spPitchDelta = 0;

  if (hasGait && s.sit <= 0) {
    // --- 100STYLE 64-sample curve-driven pelvis, spine, and head ---
    const bobLoco = lc ? sampleCurve(lc.pelvisBob, ph) * K * mix(1, speedScale, 0.35) : 0;
    const bobIdle = ic ? sampleCurve(ic.pelvisBob, iPh) * K : 0;
    const offLoco = loco ? clamp(loco.pelvisHeightOffset, -0.075, 0.015) * K : 0;
    const offIdle = idleClip ? clamp(idleClip.pelvisHeightOffset, -0.05, 0.015) * K : 0;
    const targetHipY = J[14][1] + mix(offIdle + bobIdle, offLoco + bobLoco, go);
    // Keep pelvis strictly within planted leg reachability so feet stay glued to the ground
    const reachCap = maxReachHipY < 8 ? maxReachHipY : hipY;
    hipY = clamp(
      softMin(hipY, Math.min(reachCap, targetHipY), run ? 0.025 : 0.014),
      J[14][1] * 0.8,
      reachCap,
    );

    const swayLoco = lc ? clamp(sampleCurve(lc.pelvisSway, ph), -0.055, 0.055) * K : 0;
    const swayIdle = ic ? clamp(sampleCurve(ic.pelvisSway, iPh), -0.045, 0.045) * K : 0;

    P_VECS[0][0] = J[0][0] + mix(swayIdle + w0 * 0.022, swayLoco, go);
    P_VECS[0][1] = hipY + drop;
    P_VECS[0][2] = J[0][2] - 0.01 * go + s.stoop * 0.025;

    const pPitch = clamp(
      mix(ic ? sampleCurve(ic.pelvisPitch, iPh) : 0, lc ? sampleCurve(lc.pelvisPitch, ph) : 0, go),
      -0.32,
      0.26,
    );
    const rawPYawLoco = lc ? sampleCurve(lc.pelvisYaw, ph) : 0;
    const mPYaw = loco?._meanPYaw ?? 0;
    const pYawLoco = mPYaw + (rawPYawLoco - mPYaw) * ampScale;
    const pYaw =
      clamp(mix(ic ? sampleCurve(ic.pelvisYaw, iPh) : 0, pYawLoco, go), -0.34, 0.34) *
      (1 + 0.22 * odd(13));
    const pRoll =
      clamp(
        mix(ic ? sampleCurve(ic.pelvisRoll, iPh) : 0, lc ? sampleCurve(lc.pelvisRoll, ph) : 0, go),
        -0.2,
        0.2,
      ) *
        (1 + 0.25 * odd(14)) +
      w0 * 0.04;

    const rawSpPitch = mix(
      ic ? sampleCurve(ic.spinePitch, iPh) : 0,
      lc ? sampleCurve(lc.spinePitch, ph) : 0,
      go,
    );
    const spPitch = clamp(rawSpPitch, -0.46, 0.22) - (s.lean ?? 0) - s.stoop * 0.32;
    spPitchDelta = spPitch - rawSpPitch;
    const rawSYawLoco = lc ? sampleCurve(lc.spineYaw, ph) : 0;
    const mSYaw = loco?._meanSYaw ?? 0;
    const sYawLoco = mSYaw + (rawSYawLoco - mSYaw) * ampScale;
    const spYaw =
      clamp(mix(ic ? sampleCurve(ic.spineYaw, iPh) : 0, sYawLoco, go), -0.36, 0.36) *
        (1 + 0.18 * odd(18)) +
      (s.twist ?? 0);
    const spRoll =
      clamp(
        mix(ic ? sampleCurve(ic.spineRoll, iPh) : 0, lc ? sampleCurve(lc.spineRoll, ph) : 0, go),
        -0.2,
        0.2,
      ) + heavy;

    const hdPitch = clamp(
      mix(ic ? sampleCurve(ic.headPitch, iPh) : 0, lc ? sampleCurve(lc.headPitch, ph) : 0, go),
      -0.42,
      0.28,
    );
    const hdYaw = clamp(
      mix(ic ? sampleCurve(ic.headYaw, iPh) : 0, lc ? sampleCurve(lc.headYaw, ph) : 0, go),
      -0.38,
      0.38,
    );
    const hdRoll = clamp(
      mix(ic ? sampleCurve(ic.headRoll, iPh) : 0, lc ? sampleCurve(lc.headRoll, ph) : 0, go),
      -0.26,
      0.26,
    );

    euler3(pPitch, pYaw, pRoll, R_MATS[0]);
    euler3(mix(pPitch, spPitch, 0.35) + breathe, mix(pYaw, spYaw, 0.35), mix(pRoll, spRoll, 0.35), R_MATS[1]);
    childPos(0, 1, J);
    euler3(mix(pPitch, spPitch, 0.7), mix(pYaw, spYaw, 0.7), mix(pRoll, spRoll, 0.7), R_MATS[2]);
    childPos(1, 2, J);
    euler3(spPitch - breathe, spYaw, spRoll, R_MATS[3]);
    childPos(2, 3, J);

    const np = s.nod + Math.sin(t * 0.7 + sd * 5) * 0.01 * idle;
    euler3(
      mix(spPitch, hdPitch, 0.48) - np * 0.45,
      mix(spYaw, hdYaw, 0.48) + ly * 0.42,
      mix(spRoll, hdRoll, 0.45),
      R_MATS[4],
    );
    childPos(3, 4, J);
    euler3(
      hdPitch - np,
      hdYaw + ly + Math.sin(t * 0.31 + sd * 3) * 0.04 * idle,
      hdRoll + (s.tilt ?? 0) + Math.sin(t * 0.23 + sd) * 0.015 + odd(15) * 0.02,
      R_MATS[5],
    );
    childPos(4, 5, J);
  } else {
    // --- Procedural boris-bikes pose.js fallback (sitting or when 100style.json unavailable) ---
    if (low < 9) {
      hipY = mix(
        hipY,
        softMin(
          hipY,
          low +
            0.045 *
              K *
              clamp(v / 1.3, 0.3, 1.2) *
              (1 + 0.2 * odd(12)) *
              (0.5 - 0.5 * Math.cos(u2 * 2 - 0.55)) -
            0.003,
          0.012,
        ),
        go,
      );
    }
    if (run) {
      hipY = softMin(hipY, J[14][1] * 0.985, 0.03);
      hipY += 0.035 * Math.cos((ph - 0.43) * 2 * TAU) * go;
    }

    P_VECS[0][0] = J[0][0] + -Math.sin(u2 + 0.3) * 0.019 * go + w0 * 0.032;
    P_VECS[0][1] = (s.sit > 0 ? s.sit + 0.085 * K : hipY) + drop;
    P_VECS[0][2] = J[0][2] + (s.sit > 0 ? 0.1 * K : -0.012 * go) + s.stoop * 0.03;

    const lean = (s.lean ?? 0) + (run ? 0.13 : 0.025) * go + s.stoop * 0.5;
    const yawP = -Math.cos(u2 - 0.1) * 0.1 * D * (1 + 0.35 * odd(13));
    const list = -Math.sin(u2 + 0.1) * 0.058 * D * (1 + 0.5 * odd(14)) + w0 * 0.075;

    euler3(-(lean * 0.25) + (s.sit > 0 ? 0.12 : 0.03), yawP, list, R_MATS[0]);
    euler3(-lean * 0.5 + breathe, -yawP * 0.4, -list * 0.2, t1);
    setMat(R_MATS[1], t1);
    childPos(0, 1, J);
    euler3(-lean * 0.85, -yawP * 0.7 + (s.twist ?? 0) * 0.4, list * -0.35 + w0 * 0.02 + heavy * 0.6, R_MATS[2]);
    childPos(1, 2, J);
    euler3(-lean - s.stoop * 0.45 - breathe, -yawP * 1.25 + (s.twist ?? 0), -list * 0.55 + heavy, R_MATS[3]);
    childPos(2, 3, J);

    const np = s.nod + s.stoop * 0.2 + Math.sin(t * 0.7 + sd * 5) * 0.012 * idle;
    euler3(-lean * 0.3 - np * 0.45 - s.stoop * 0.55, ly * 0.42 + (s.twist ?? 0) * 0.5, 0, R_MATS[4]);
    childPos(3, 4, J);
    euler3(
      -np + Math.cos(u2 * 2 - 0.3) * 0.012 * D,
      ly + Math.sin(t * 0.31 + sd * 3) * 0.06 * idle - yawP * 0.12,
      (s.tilt ?? 0) + Math.sin(t * 0.23 + sd) * 0.02 + odd(15) * 0.025 - list * 0.15,
      R_MATS[5],
    );
    childPos(4, 5, J);
  }

  // Legs (2-bone analytic IK keeping exact foot planting on ground)
  for (let k = 0; k < 2; k++) {
    const sg = k ? 1 : -1;
    const i = k ? 18 : 14;
    const T = footStates[k];
    childPos(0, i, J);
    a3[0] = T.x;
    a3[1] = T.y;
    a3[2] = T.z;
    b3[0] = sg * (s.sit > 0 ? 0.12 : 0.1);
    b3[1] = s.sit > 0 ? 0.5 : 0;
    b3[2] = -1;
    reachIK(i, a3, Lt, Ls, b3);
    limbLeg(J, i, i + 1, c3, R_MATS[i]);
    childPos(i, i + 1, J);
    limbLeg(J, i + 1, i + 2, d3, R_MATS[i + 1]);
    childPos(i + 1, i + 2, J);
    euler3(T.p, T.yaw, 0, R_MATS[i + 2]);
    childPos(i + 2, i + 3, J);
    euler3(T.toe * go, T.yaw, 0, R_MATS[i + 3]);
  }

  // Arms: 100STYLE anatomical curve driver for free arms + boris-bikes HOLD IK for carried props
  for (let k = 0; k < 2; k++) {
    const sg = k ? 1 : -1;
    const c = k ? 10 : 6;
    const a = c + 1;
    const f = c + 2;
    const h = c + 3;
    const name = k ? s.R : s.L;
    let hold: HoldPose | undefined = name ? HOLD[name] : undefined;
    const sw = (k ? -1 : 1) * Math.cos(u2 - 0.22) * D * (1 + 0.3 * odd(16) + 0.16 * odd(17 + k));
    const own =
      name === 'talk'
        ? s.gest
        : name === 'phone'
          ? s.up
          : name
            ? 1
            : s.gest * (hash1(sd + 41 + k) < 0.3 ? 0.15 : 1);
    if (!hold && own > 0.01 && name !== 'bag') hold = HOLD.talk;

    const useCurveArm = hasGait && s.sit <= 0 && (lc || ic);
    let shPitch = 0;
    let shAbd = 0;
    let elFlex = 0.15;
    let elInward = 0;

    if (useCurveArm) {
      const rawShPL = lc ? sampleCurve(k ? lc.shoulderPitchR : lc.shoulderPitchL, ph) : 0;
      const meanSh = k ? (loco?._meanShR ?? 0) : (loco?._meanShL ?? 0);
      // Scale AC swing with speed while preserving DC posture (phone-to-ear, pockets, cane)
      const acSh = clamp((rawShPL - meanSh) * ampScale, -0.78, 0.92);
      const shPL = meanSh + acSh;
      const shPI = ic ? sampleCurve(k ? ic.shoulderPitchR : ic.shoulderPitchL, iPh) : shPL;
      const shAL = lc ? sampleCurve(k ? lc.shoulderAbdR : lc.shoulderAbdL, ph) : 0.08;
      const shAI = ic ? sampleCurve(k ? ic.shoulderAbdR : ic.shoulderAbdL, iPh) : shAL;
      const elFL = lc ? sampleCurve(k ? lc.elbowFlexR : lc.elbowFlexL, ph) : 0.15;
      const elFI = ic ? sampleCurve(k ? ic.elbowFlexR : ic.elbowFlexL, iPh) : elFL;
      const elIL = lc ? sampleCurve(k ? lc.elbowInwardR : lc.elbowInwardL, ph) : 0;
      const elII = ic ? sampleCurve(k ? ic.elbowInwardR : ic.elbowInwardL, iPh) : elIL;

      const armVar = 1 + 0.12 * odd(16 + k);
      shPitch = mix(shPI, shPL, go) * (elFL > 1.7 ? 1 : armVar);
      shAbd = mix(shAI, shAL, go) + 0.03 * odd(20 + k);
      elFlex = mix(elFI, elFL, go);
      elInward = mix(elII, elIL, go);

      // Keep world-hanging arms invariant when damping extreme spine stoop (e.g. Old)
      shPitch -= spPitchDelta * (elFlex > 1.8 ? 0.15 : 0.85);
      if (name === 'bag') {
        shPitch *= 0.3;
        elFlex *= 0.25;
      }
      euler3(shPitch * 0.06, -sg * shPitch * 0.05, name === 'bag' ? -sg * 0.05 : 0, t1);
    } else {
      euler3(0, -sg * sw * 0.05, name === 'bag' ? -sg * 0.05 : 0, t1);
    }

    mul3(R_MATS[3], t1, R_MATS[c]);
    childPos(3, c, J);
    childPos(c, a, J);

    const part = !!hold && own < 0.99;
    if (!hold || part) {
      if (useCurveArm) {
        curveArm(J, k, a, f, h, shPitch, shAbd, elFlex, elInward, run, name === 'bag');
      } else {
        looseArm(J, k, a, f, h, sw, run, name === 'bag', go, idle, sd);
      }
    }
    if (part) {
      setMat(K1, R_MATS[a]);
      setMat(K2, R_MATS[f]);
      setMat(K3, R_MATS[h]);
    }

    if (hold && own > 0.01) {
      const q = hold.p;
      const live = Math.sin(t * 1.1 + sd * 11 + k * 2) * 0.008;
      const bob = go * Math.cos(u2 * 2) * 0.006;
      const C = R_MATS[3];
      const sip = name === 'coffee' ? s.sip : 0;
      const sp = HOLD.sip;
      const isTalk = hold === HOLD.talk;
      const isWave = name === 'wave';

      a3[0] = sg * q[0] * K;
      a3[1] = q[1] * K + live + bob;
      a3[2] = -q[2] * K;
      if (sip > 0) {
        a3[0] = mix(a3[0], sg * sp.p[0] * K, sip);
        a3[1] = mix(a3[1], sp.p[1] * K, sip);
        a3[2] = mix(a3[2], -sp.p[2] * K, sip);
      }
      if (isWave) {
        const w = Math.sin(t * 5.2 + sd * 13);
        a3[0] += sg * (0.09 * w);
        a3[1] += 0.025 * Math.cos(t * 5.2 + sd * 13);
      } else if (isTalk) {
        const beat = smoothstep(-0.4, 0.5, Math.sin(t * 0.8 + sd * 2 + k * 0.7));
        a3[0] += sg * (0.05 + 0.1 * Math.sin(t * 2.1 + sd * 5) * beat);
        a3[1] += 0.1 * Math.sin(t * 2.6 + sd + k * 0.9) * beat - 0.05 * (1 - beat);
        a3[2] += 0.06 * Math.sin(t * 1.3 + k);
      }

      const lx = a3[0];
      const lyArm = a3[1];
      const lz = a3[2];
      const pa = P_VECS[a];
      a3[0] = pa[0] + C[0] * lx + C[1] * lyArm + C[2] * lz;
      a3[1] = pa[1] + C[3] * lx + C[4] * lyArm + C[5] * lz;
      a3[2] = pa[2] + C[6] * lx + C[7] * lyArm + C[8] * lz;

      b3[0] = sg * hold.e[0];
      b3[1] = hold.e[1];
      b3[2] = -hold.e[2];
      const L1 = distJ(J, a, f);
      const L2 = distJ(J, f, h);
      reachIK(a, a3, L1, L2, b3);
      limbArm(J, a, f, c3, C, R_MATS[a]);
      childPos(a, f, J);

      const n = hold.n;
      const m = sip > 0 ? sp.n : n;
      b3[0] = sg * mix(n[0], m[0], sip);
      b3[1] = mix(n[1], m[1], sip);
      b3[2] = -mix(n[2], m[2], sip);
      const bx = C[0] * b3[0] + C[2] * b3[2];
      const bz = C[6] * b3[0] + C[8] * b3[2];
      b3[0] = bx;
      b3[2] = bz;
      dirJ(J, f, h, t3v);
      palm[0] = -sg;
      palm[1] = 0;
      palm[2] = 0;
      const dx = d3[0];
      const dy = d3[1];
      const dz = d3[2];
      turnTo(t3v, palm, d3, b3, t1);
      limbArm(J, f, h, d3, R_MATS[a], t2);
      blendMat(t2, t1, 0.62, R_MATS[f]);
      childPos(f, h, J);

      const q2 = hold.f;
      d3[0] = mix(dx, sg * q2[0] * 0.3, 0.45);
      d3[1] = mix(dy, q2[1] * 0.3, 0.45);
      d3[2] = mix(dz, -q2[2] * 0.3, 0.45);
      turnTo(t3v, palm, d3, b3, R_MATS[h]);
    }

    if (part) {
      blendMat(K1, R_MATS[a], own, R_MATS[a]);
      blendMat(K2, R_MATS[f], own, R_MATS[f]);
      blendMat(K3, R_MATS[h], own, R_MATS[h]);
      childPos(a, f, J);
      childPos(f, h, J);
    }
  }

  // Held prop anchor bones (22 right hand, 23 left hand) — ported from boris-bikes pose.js
  for (let k = 0; k < 2; k++) {
    const h = k ? 9 : 13;
    const name = k ? s.L : s.R;
    const m = R_MATS[h];
    const p = P_VECS[h];
    const q = P_VECS[22 + k];
    const sg = k ? -1 : 1;
    dirJ(J, h - 1, h, t3v);
    const d = 0.082 * K;
    const ax = t3v[0] * d - sg * 0.03;
    const ay = t3v[1] * d;
    const az = t3v[2] * d;
    q[0] = p[0] + m[0] * ax + m[1] * ay + m[2] * az;
    q[1] = p[1] + m[3] * ax + m[4] * ay + m[5] * az;
    q[2] = p[2] + m[6] * ax + m[7] * ay + m[8] * az;
    if (name === 'phone' || name === 'call') {
      setMat(R_MATS[22 + k], m);
    } else if (name === 'umbrella') {
      euler3(0.1 + (s.lean ?? 0), 0, sg * -0.12 + 0.02 * Math.sin(t), R_MATS[22 + k]);
    } else if (name === 'coffee') {
      euler3(s.sip * 0.75, 0, 0, R_MATS[22 + k]);
    } else if (name === 'stick' || (!k && loco?.gripR === 'stick')) {
      const fz = 0.11 + 0.2 * go * Math.cos(u2 - 0.2);
      euler3(fz * -0.55, 0, 0, R_MATS[22 + k]);
    } else if (name === 'bag') {
      const swBag = (k ? 1 : -1) * Math.cos(u2 - 0.5) * D;
      euler3(-swBag * 0.1, 0, 0.02 * Math.sin(u2), R_MATS[22 + k]);
    } else {
      euler3(0, 0, 0, R_MATS[22 + k]);
    }
  }

  // Fingers (24..25 left, 26..27 right)
  for (let k = 0; k < 2; k++) {
    const h = k ? 13 : 9;
    const a = 24 + k * 2;
    const F = b.fing?.[k];
    const clipGrip = k ? (loco?.gripR ?? idleClip?.gripR) : (loco?.gripL ?? idleClip?.gripL);
    const name = (k ? s.R : s.L) ?? clipGrip ?? null;
    if (!F) {
      setMat(R_MATS[a], R_MATS[h]);
      setMat(R_MATS[a + 1], R_MATS[h]);
      P_VECS[a].set(P_VECS[h]);
      P_VECS[a + 1].set(P_VECS[h]);
      continue;
    }
    const g = name ? GRIP[name] : undefined;
    const drift = name === 'coffee' ? 0 : Math.sin(t * 0.5 + sd * 5 + k * 2) * 0.04;
    const c1 = (g ? g[0] : run ? 0.7 : 0.08 + 0.16 * hash1(sd + 21 + k)) + (g ? 0 : drift);
    const c2 = g ? g[1] : run ? 1 : 0.18 + 0.22 * hash1(sd + 23 + k);
    spinAxis(F[2], c1, t1);
    mul3(R_MATS[h], t1, R_MATS[a]);
    jointPos(h, a, F[0], J[h]);
    spinAxis(F[2], c2, t1);
    mul3(R_MATS[a], t1, R_MATS[a + 1]);
    jointPos(a, a + 1, F[1], F[0]);
  }

  // Eyes (28..29)
  for (let k = 0; k < 2; k++) {
    const e = 28 + k;
    const c = b.eyes?.[k];
    if (!c) {
      setMat(R_MATS[e], R_MATS[5]);
      P_VECS[e].set(P_VECS[5]);
      continue;
    }
    euler3(s.eyeUp, s.eye, 0, t1);
    mul3(R_MATS[5], t1, R_MATS[e]);
    jointPos(5, e, c, J[5]);
  }

  // Pack 30 bones as 3 rows x 4 floats each
  for (let i = 0; i < NB; i++) {
    const m = R_MATS[i];
    const p = P_VECS[i];
    const j =
      i < 22
        ? J[i]
        : i > 27
          ? b.eyes?.[i - 28] ?? J[5]
          : i > 23 && b.fing
            ? b.fing[i > 25 ? 1 : 0][i & 1]
            : i > 23
              ? J[i > 25 ? 13 : 9]
              : ZERO;
    const o = i * 12;
    for (let r = 0; r < 3; r++) {
      const rx = m[r * 3];
      const ry = m[r * 3 + 1];
      const rz = m[r * 3 + 2];
      out[o + r * 4] = rx;
      out[o + r * 4 + 1] = ry;
      out[o + r * 4 + 2] = rz;
      out[o + r * 4 + 3] = p[r] - (rx * j[0] + ry * j[1] + rz * j[2]);
    }
  }
}

// ---------------------------------------------------------------------------
// Palette & decoding helpers
// ---------------------------------------------------------------------------

const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

function writeLinearTinted(
  out: Float32Array,
  offset: number,
  hex: number,
  rough: number,
  bright: number,
  sat: number,
): void {
  tmpColorA.setHex(hex);
  const g = (tmpColorA.r * 0.3 + tmpColorA.g * 0.59 + tmpColorA.b * 0.11) * (1 - sat);
  out[offset] = Math.min(0.8, (tmpColorA.r * sat + g) * bright);
  out[offset + 1] = Math.min(0.8, (tmpColorA.g * sat + g) * bright);
  out[offset + 2] = Math.min(0.8, (tmpColorA.b * sat + g) * bright);
  out[offset + 3] = rough;
}

const BLK = 0x222328;
const INK = 0x18191d;
const OBSIDIAN = 0x1d1e22;
const GRAPHITE = 0x2c2e34;
const DEN3 = 0x2d333d;
const BURG = 0x6f2632;
const CHAR = 0x3b3f46;
const GREY = 0x898d93;

function writePersonPalette(
  out: Float32Array,
  offset: number,
  body: BodyData,
  seed: number,
  plateauStyle: boolean,
): void {
  const cast = CAST_BY_ID.get(body.id);
  const outfits = plateauStyle ? PLATEAU_OUTFITS : (cast?.colourways ?? PLATEAU_OUTFITS);
  const outfitIdx = Math.floor(hash2(seed, 3) * outfits.length) % outfits.length;
  const outfit = outfits[outfitIdx];
  const keepBright = !plateauStyle && hash2(seed, 71) < 0.12;

  // Skin tone weighting: ~65% fair-to-olive Québécois/European, ~35% diverse Montréalais
  const demoRoll = hash2(seed, 19);
  const isDiverse = demoRoll >= 0.65;
  const targetSkinHex = isDiverse
    ? DIVERSE_SKINS[Math.floor(hash2(seed, 23) * DIVERSE_SKINS.length) % DIVERSE_SKINS.length]
    : QUEBECOIS_SKINS[Math.floor(hash2(seed, 29) * QUEBECOIS_SKINS.length) % QUEBECOIS_SKINS.length];

  // Hair matches demographics gently while keeping natural variety
  const hairPool = isDiverse ? DARK_HAIR_TONES : hash2(seed, 31) < 0.58 ? DARK_HAIR_TONES : LIGHT_HAIR_TONES;
  const fallbackHair = hairPool[Math.floor(hash2(seed, 37) * hairPool.length) % hairPool.length];

  for (let i = 0; i < SLOT_NAMES.length; i++) {
    const slotName = SLOT_NAMES[i];
    const baseOffset = offset + i * 4;
    const isCloth = i > 2 && i < 9 && i !== 6;
    const rough =
      isCloth && body.smoothSlot !== i
        ? 2 + SLOT_ROUGHNESS[i]
        : body.smoothSlot === i
          ? 0.58
          : SLOT_ROUGHNESS[i];

    if (slotName === 'fix') {
      out[baseOffset] = 1;
      out[baseOffset + 1] = 1;
      out[baseOffset + 2] = 1;
      out[baseOffset + 3] = rough;
      continue;
    }

    if (slotName === 'skin') {
      if (body.darkBakedSkin) {
        // Keep richly baked atlases near their natural tone to prevent upward clipping.
        const k = 0.86 + hash2(seed, 41) * 0.26;
        out[baseOffset] = clamp(k * 1.0, 0.78, 1.16);
        out[baseOffset + 1] = clamp(k * (0.97 + hash2(seed, 43) * 0.06), 0.76, 1.14);
        out[baseOffset + 2] = clamp(k * (0.95 + hash2(seed, 47) * 0.08), 0.74, 1.12);
      } else {
        tmpColorA.setHex(targetSkinHex);
        tmpColorB.setHex(body.baseSkinHex);
        const micro = 0.93 + hash2(seed, 41) * 0.14;
        out[baseOffset] = clamp((tmpColorA.r / Math.max(0.02, tmpColorB.r)) * micro, 0.28, 1.16);
        out[baseOffset + 1] = clamp((tmpColorA.g / Math.max(0.02, tmpColorB.g)) * micro, 0.24, 1.16);
        out[baseOffset + 2] = clamp((tmpColorA.b / Math.max(0.02, tmpColorB.b)) * micro, 0.2, 1.16);
      }
      out[baseOffset + 3] = rough;
      continue;
    }

    let hex = 0x808080;
    if (slotName === 'hair') hex = outfit.hair ?? fallbackHair;
    else if (slotName === 'top') hex = outfit.top ?? (plateauStyle ? INK : GREY);
    else if (slotName === 'jacket') hex = outfit.jacket ?? (plateauStyle ? OBSIDIAN : CHAR);
    else if (slotName === 'bottom') hex = outfit.bottom ?? (plateauStyle ? INK : DEN3);
    else if (slotName === 'shoes') hex = outfit.shoes ?? BLK;
    else if (slotName === 'acc') hex = outfit.acc ?? (plateauStyle ? GRAPHITE : BURG);
    else if (slotName === 'acc2') hex = outfit.acc2 ?? BLK;
    else if (slotName === 'held') hex = 0x35363b;
    else if (slotName === 'held2') hex = 0x5d3d28;

    const u = hash2(seed, i + 50);
    const bright = plateauStyle && isCloth ? 0.78 + u * 0.24 : 0.76 + u * 0.28;
    const sat =
      slotName === 'hair'
        ? 0.85
        : isCloth
          ? plateauStyle
            ? 0.35 + u * 0.25
            : keepBright
              ? 1.0
              : 0.56 + 0.28 * hash2(seed, i + 80)
          : 1.0;

    writeLinearTinted(out, baseOffset, hex, rough, bright, sat);
  }
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decodeAtlasPixels(b64: string, width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const blob = new Blob([fromBase64(b64)], { type: 'image/webp' });
  const bm = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  try {
    let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(width, height);
      ctx = c.getContext('2d', { willReadFrequently: true });
    } else {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) throw new Error('2D canvas context unavailable for atlas decode');
    ctx.drawImage(bm, 0, 0, width, height);
    const img = ctx.getImageData(0, 0, width, height);
    return new Uint8Array(img.data.slice().buffer);
  } finally {
    bm.close();
  }
}

function packAuxAtlas(stacked: Uint8Array, atlasSize: number): Uint8Array<ArrayBuffer> {
  const n = atlasSize * atlasSize * 4;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = stacked[(i & 3) * n + (i & ~3)];
  }
  return out;
}

function createWeaveTexture(): THREE.DataTexture {
  const n = 128;
  const d = new Uint8Array(n * n * 4);
  const rnd = (x: number, y: number, s: number) => hash2((((x % n) + n) % n) * 131 + s, ((y % n) + n) % n);
  const soft = (x: number, y: number, c: number, s: number) => {
    const m = n / c;
    const u = x / c;
    const v = y / c;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const f = a * a * (3 - 2 * a);
    const g = b * b * (3 - 2 * b);
    const h = (p: number, q: number) => hash2((p % m) * 57 + s, q % m);
    return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 4;
      const twill = ((x + y) & 3) < 2 ? 1 : 0;
      const yarn = soft(x, y, 4, 3) * 0.5 + rnd(x >> 1, y, 5) * 0.5;
      d[o] = 255 * (0.3 * twill + 0.5 * yarn + 0.2 * rnd(x, y, 9));
      d[o + 1] = 255 * (0.55 * soft(x, y, 2, 11) + 0.45 * rnd(x, y, 13));
      d[o + 2] = 255 * (0.6 * soft(x, y, 32, 17) + 0.4 * soft(x, y, 8, 19));
      d[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const SOFT_LIGHT_PATCH = THREE.ShaderChunk.lights_physical_pars_fragment
  .replace(
    'RE_Direct_Physical( const in IncidentLight directLight',
    'RE_Direct_Physical( in IncidentLight directLight',
  )
  .replace(
    'vec3 irradiance = dotNL * directLight.color;',
    `if (gSoft > 0.0) directLight.color = mix(directLight.color, vec3(dot(directLight.color, vec3(0.33, 0.52, 0.15))) * vec3(1.07, 0.99, 0.92), 0.45);
vec3 irradiance = dotNL * directLight.color;
if (gSoft > 0.0) {
  float wl = dot(geometryNormal, directLight.direction);
  vec3 wr = gSoft > 1.5 ? vec3(0.4) : vec3(0.32, 0.19, 0.15);
  reflectedLight.directDiffuse += directLight.color * max(vec3(0.0), (wl + wr) / (1.0 + wr) - dotNL) * vec3(0.72, 0.68, 0.64) * BRDF_Lambert(material.diffuseColor);
}`,
  );

const SKIN_VERTEX_HEAD = /* glsl */ `
uniform sampler2D pBones;
attribute vec4 aB;
attribute vec4 aW;
attribute vec2 aUv;
attribute float aSlot;
attribute float aRow;
varying vec2 vP;
flat varying vec4 vTint;
varying float vFace;
vec4 pBt(int x, int y) { return texelFetch(pBones, ivec2(x, y), 0); }
`;

const SKIN_DEPTH_HEAD = /* glsl */ `
uniform sampler2D pBones;
attribute vec4 aB;
attribute vec4 aW;
attribute vec2 aUv;
attribute float aRow;
varying vec2 vP;
vec4 pBt(int x, int y) { return texelFetch(pBones, ivec2(x, y), 0); }
`;

const SKIN_MATRIX_BODY = /* glsl */ `
int pI = int(aRow + 0.5);
vec4 pA = pBt(${PLACE_ROW_A}, pI);
vec4 pB = pBt(${PLACE_ROW_B}, pI);
vec4 pR0 = vec4(0.0);
vec4 pR1 = vec4(0.0);
vec4 pR2 = vec4(0.0);
for (int i = 0; i < 4; i++) {
  float w = aW[i];
  if (w > 0.0) {
    int k = int(aB[i] + 0.5) * 3;
    pR0 += pBt(k, pI) * w;
    pR1 += pBt(k + 1, pI) * w;
    pR2 += pBt(k + 2, pI) * w;
  }
}
float pC = pB.x;
float pS = pB.y;
mat4 pM = mat4(
  pC, 0.0, -pS, 0.0,
  0.0, 1.0, 0.0, 0.0,
  pS, 0.0, pC, 0.0,
  pA.x, pA.y, pA.z, 1.0
) * mat4(
  pA.w * pB.z, 0.0, 0.0, 0.0,
  0.0, pA.w, 0.0, 0.0,
  0.0, 0.0, pA.w * pB.z, 0.0,
  0.0, 0.0, 0.0, 1.0
);
mat4 pSkinMat = pM * transpose(mat4(pR0, pR1, pR2, vec4(0.0, 0.0, 0.0, 1.0)));
vP = aUv;
`;

const SKIN_STANDARD_EXTRA = /* glsl */ `
int pSl = int(clamp(floor(aSlot + 0.5), 0.0, 10.0));
vTint = pBt(${PAL_START} + pSl, pI);
vFace = aSlot;
`;

const SKIN_NORMAL_REPLACE = /* glsl */ `
vec3 transformedNormal = objectNormal;
{
  mat3 pBm = mat3(pSkinMat);
  transformedNormal /= max(vec3(1e-6), vec3(dot(pBm[0], pBm[0]), dot(pBm[1], pBm[1]), dot(pBm[2], pBm[2])));
  transformedNormal = pBm * transformedNormal;
}
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
  transformedNormal = -transformedNormal;
#endif
`;

const SKIN_PROJECT_REPLACE = /* glsl */ `
vec4 mvPosition = modelViewMatrix * (pSkinMat * vec4(transformed, 1.0));
gl_Position = projectionMatrix * mvPosition;
`;

const SKIN_WORLDPOS_REPLACE = /* glsl */ `
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
  vec4 worldPosition = modelMatrix * (pSkinMat * vec4(transformed, 1.0));
#endif
`;

const CAN_SOFT_PATCH =
  THREE.ShaderChunk.lights_physical_pars_fragment.includes('RE_Direct_Physical( const in IncidentLight directLight') &&
  THREE.ShaderChunk.lights_physical_pars_fragment.includes('vec3 irradiance = dotNL * directLight.color;');

const MOBILE_BODY_CAP = 16;
const MOBILE_MAX_ATLAS = 512;
const DESKTOP_MAX_ATLAS = 1024;
const STREAM_BATCH_SIZE = 6;

function isMobileOrLowMem(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  const isTouchMobile =
    /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 820px)').matches);
  const devMem = (nav as { deviceMemory?: number } | undefined)?.deviceMemory;
  return isTouchMobile || (typeof devMem === 'number' && devMem <= 4);
}

/**
 * Pick a balanced, deterministic subset of body IDs for mobile/low-memory devices
 * (even mix of women/men, seniors, runners, and diverse winter/classic casts)
 * to keep resident VRAM well under ~50 MB on iOS Safari.
 */
function selectResidentBodyIds(allIds: readonly BodyId[], mobile: boolean): BodyId[] {
  if (!mobile || allIds.length <= MOBILE_BODY_CAP) return [...allIds];
  const women: BodyId[] = [];
  const men: BodyId[] = [];
  for (const id of allIds) {
    const cast = CAST_BY_ID.get(id);
    if (cast?.gender === 'man') men.push(id);
    else women.push(id);
  }
  const pickSpread = (list: BodyId[], count: number): BodyId[] => {
    if (list.length <= count) return list;
    const out: BodyId[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.floor((i * list.length) / count);
      out.push(list[idx]);
    }
    return out;
  };
  const half = Math.floor(MOBILE_BODY_CAP / 2);
  const pickedW = pickSpread(women, half);
  const pickedM = pickSpread(men, MOBILE_BODY_CAP - pickedW.length);
  const merged: BodyId[] = [];
  const maxLen = Math.max(pickedW.length, pickedM.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < pickedW.length) merged.push(pickedW[i]);
    if (i < pickedM.length) merged.push(pickedM[i]);
  }
  return merged;
}

function nowSec(): number {
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;
}

// ---------------------------------------------------------------------------
// Public Bridge Class
// ---------------------------------------------------------------------------

export class MakeHumanCrowd {
  readonly root = new THREE.Group();

  private readonly maxPeople: number;
  private readonly boneData: Float32Array;
  private readonly bonesTex: THREE.DataTexture;
  private readonly entries = new Map<BodyId, BodyEntry>();
  private readonly entryList: BodyEntry[] = [];
  private readonly identityMat = new THREE.Matrix4();
  private weaveTex: THREE.DataTexture | null = null;
  private gaitLib: GaitLibraryJson | null = null;
  private underMesh: THREE.InstancedMesh | null = null;
  private underGeo: THREE.BufferGeometry | null = null;
  private underMat: THREE.MeshBasicMaterial | null = null;
  private underCount = 0;
  private activeRow = 0;
  private frameTime = 0;
  private loadPromise: Promise<void> | null = null;
  private _ready = false;
  private disposed = false;
  private lastHandValid = false;
  private readonly lastRightHandWorld = new THREE.Vector3();
  private readonly lastLeftHandWorld = new THREE.Vector3();

  get isReady(): boolean {
    return this._ready;
  }

  /** True once `public/data/gaits/100style.json` has loaded cleanly. */
  get hasGaitLibrary(): boolean {
    return this.gaitLib !== null;
  }

  /**
   * Read the world-space position of the most recently submitted person's hand bone
   * (bone 22 = right hand, bone 23 = left hand) for anchoring leashes/props.
   */
  getLastHandWorldPos(side: 'left' | 'right', out: THREE.Vector3): boolean {
    if (!this.lastHandValid) return false;
    out.copy(side === 'right' ? this.lastRightHandWorld : this.lastLeftHandWorld);
    return true;
  }

  constructor(opts?: { maxPeople?: number }) {
    this.maxPeople = Math.max(1, Math.floor(opts?.maxPeople ?? DEFAULT_MAX_PEOPLE));
    this.root.name = 'montreal-makehuman-crowd';
    this.root.frustumCulled = false;

    this.boneData = new Float32Array(TEX_WIDTH * this.maxPeople * 4);
    this.bonesTex = new THREE.DataTexture(
      this.boneData,
      TEX_WIDTH,
      this.maxPeople,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.bonesTex.minFilter = THREE.NearestFilter;
    this.bonesTex.magFilter = THREE.NearestFilter;
    this.bonesTex.generateMipmaps = false;
    this.bonesTex.flipY = false;
    this.bonesTex.needsUpdate = true;

    if (typeof window !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      void this.preload();
    }
  }

  preload(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    if (this.disposed || typeof window === 'undefined' || typeof createImageBitmap === 'undefined') {
      return Promise.resolve();
    }

    this.loadPromise = this.loadAllBodies();
    return this.loadPromise;
  }

  private async loadGaitLibrary(): Promise<GaitLibraryJson | null> {
    if (typeof fetch !== 'function') return null;
    try {
      const resp = await fetch(GAITS_URL);
      if (!resp.ok) return null;
      const json = (await resp.json()) as GaitLibraryJson;
      if (!json || typeof json !== 'object' || !json.gaits || !json.idles) return null;
      for (const clip of Object.values(json.gaits)) {
        if (clip && clip.curves) {
          clip._meanShL = meanOf(clip.curves.shoulderPitchL);
          clip._meanShR = meanOf(clip.curves.shoulderPitchR);
          clip._meanPYaw = meanOf(clip.curves.pelvisYaw);
          clip._meanSYaw = meanOf(clip.curves.spineYaw);
        }
      }
      return json;
    } catch {
      return null;
    }
  }

  private async loadAllBodies(): Promise<void> {
    try {
      await MeshoptDecoder.ready;
    } catch {
      return;
    }
    if (this.disposed) return;

    this.weaveTex = createWeaveTexture();
    this.initContactShadows();

    const mobile = isMobileOrLowMem();
    const maxAtlas = mobile ? MOBILE_MAX_ATLAS : DESKTOP_MAX_ATLAS;
    const targetIds = selectResidentBodyIds(BODY_IDS, mobile);

    const gaitPromise = this.loadGaitLibrary().then((lib) => {
      if (!this.disposed) this.gaitLib = lib;
    });

    // Stream bodies progressively in bounded batches to avoid decode RAM spikes
    // and bring pedestrians online as soon as the first batch lands.
    for (let offset = 0; offset < targetIds.length; offset += STREAM_BATCH_SIZE) {
      if (this.disposed) return;
      const batch = targetIds.slice(offset, offset + STREAM_BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map((id) => this.loadSingleBody(id, maxAtlas, mobile)),
      );
      if (this.disposed) {
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value) {
            this.disposeEntry(r.value);
          }
        }
        return;
      }

      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          const entry = r.value;
          this.entries.set(entry.data.id, entry);
          this.entryList.push(entry);
          this.root.add(entry.mesh);
        }
      }

      if (offset === 0) {
        await gaitPromise;
      }
      if (!this._ready && this.entryList.length > 0) {
        this._ready = true;
      }
    }

    await gaitPromise;
  }

  private initContactShadows(): void {
    const maxOvals = Math.min(MAX_UNDER_OVALS, this.maxPeople * 3);
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    mat.name = 'montreal-people-contact-shadow';
    mat.customProgramCacheKey = () => 'montreal-people-under-v1';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vQ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vQ;')
        .replace(
          '#include <opaque_fragment>',
          'float uD = max(0.0, 1.0 - length(vQ)); diffuseColor.a = vColor.r * uD * uD * (3.0 - 2.0 * uD); outgoingLight = vec3(0.0);\n#include <opaque_fragment>',
        );
    };

    const mesh = new THREE.InstancedMesh(geo, mat, maxOvals);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxOvals * 3), 3);
    mesh.name = 'montreal-people-under';
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = -1;
    mesh.raycast = () => {};

    this.underGeo = geo;
    this.underMat = mat;
    this.underMesh = mesh;
    this.root.add(mesh);
  }

  private async loadSingleBody(
    id: BodyId,
    maxAtlasSize = DESKTOP_MAX_ATLAS,
    useMobileLod = false,
  ): Promise<BodyEntry | null> {
    const resp = await fetch(`${PEOPLE_BASE_URL}/${id}.json`);
    if (!resp.ok) return null;
    const j = (await resp.json()) as BodyJson;
    if (this.disposed) return null;

    const totalIdx = j.idx[0] + j.idx[1] + j.idx[2];
    const vertBytes = new Uint8Array(j.n * 24);
    const idxBytes = new Uint8Array(totalIdx * 4);
    MeshoptDecoder.decodeGltfBuffer(vertBytes, j.n, 24, fromBase64(j.v), 'ATTRIBUTES');
    MeshoptDecoder.decodeGltfBuffer(idxBytes, totalIdx, 4, fromBase64(j.i), 'TRIANGLES');

    const rawAtlasSize =
      typeof j.T === 'number' && Number.isFinite(j.T) && j.T > 0
        ? Math.round(j.T)
        : DEFAULT_ATLAS_SIZE;
    const atlasSize = Math.min(maxAtlasSize, rawAtlasSize);
    const [albedoRaw, auxStacked] = await Promise.all([
      decodeAtlasPixels(j.a, atlasSize, atlasSize),
      decodeAtlasPixels(j.x, atlasSize, atlasSize * 4),
    ]);
    if (this.disposed) return null;

    const auxRaw = packAuxAtlas(auxStacked, atlasSize);

    const pos = new Float32Array(j.n * 3);
    const norm = new Int8Array(j.n * 3);
    const slot = new Float32Array(j.n);
    const uv = new Uint16Array(j.n * 2);
    const weights = new Uint8Array(j.n * 4);
    const bones = new Uint8Array(j.n * 4);
    const dv = new DataView(vertBytes.buffer, vertBytes.byteOffset, vertBytes.byteLength);
    const posScale = j.span / 65535;

    for (let i = 0; i < j.n; i++) {
      const o = i * 24;
      pos[i * 3] = j.lo[0] + dv.getUint16(o, true) * posScale;
      pos[i * 3 + 1] = j.lo[1] + dv.getUint16(o + 2, true) * posScale;
      pos[i * 3 + 2] = j.lo[2] + dv.getUint16(o + 4, true) * posScale;

      slot[i] = vertBytes[o + 6];
      uv[i * 2] = dv.getUint16(o + 8, true);
      uv[i * 2 + 1] = dv.getUint16(o + 10, true);

      norm[i * 3] = dv.getInt8(o + 12);
      norm[i * 3 + 1] = dv.getInt8(o + 13);
      norm[i * 3 + 2] = dv.getInt8(o + 14);

      for (let k = 0; k < 4; k++) {
        weights[i * 4 + k] = vertBytes[o + 16 + k];
        bones[i * 4 + k] = vertBytes[o + 20 + k];
      }
    }

    const fullIdx = new Uint32Array(idxBytes.buffer, idxBytes.byteOffset, totalIdx);
    const chosenIdx =
      useMobileLod && j.idx[1] > 0
        ? fullIdx.slice(j.idx[0], j.idx[0] + j.idx[1])
        : fullIdx.slice(0, j.idx[0]);

    const rowArray = new Float32Array(this.maxPeople);
    const rowAttr = new THREE.InstancedBufferAttribute(rowArray, 1);
    rowAttr.setUsage(THREE.DynamicDrawUsage);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3, true));
    geo.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1));
    geo.setAttribute('aUv', new THREE.BufferAttribute(uv, 2, true));
    geo.setAttribute('aW', new THREE.BufferAttribute(weights, 4, true));
    geo.setAttribute('aB', new THREE.BufferAttribute(bones, 4, false));
    geo.setAttribute('aRow', rowAttr);
    geo.setIndex(new THREE.BufferAttribute(chosenIdx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1e6, -50, -1e6), new THREE.Vector3(1e6, 200, 1e6));

    const albedoTex = new THREE.DataTexture(albedoRaw, atlasSize, atlasSize, THREE.RGBAFormat);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
    albedoTex.magFilter = THREE.LinearFilter;
    albedoTex.generateMipmaps = true;
    albedoTex.anisotropy = 4;
    albedoTex.flipY = false;
    albedoTex.needsUpdate = true;

    const auxTex = new THREE.DataTexture(auxRaw, atlasSize, atlasSize, THREE.RGBAFormat);
    auxTex.minFilter = THREE.LinearMipmapLinearFilter;
    auxTex.magFilter = THREE.LinearFilter;
    auxTex.generateMipmaps = true;
    auxTex.anisotropy = 4;
    auxTex.flipY = false;
    auxTex.needsUpdate = true;

    const weave = this.weaveTex;
    const bonesTex = this.bonesTex;

    const mat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 0.85,
      metalness: 0.0,
    });
    mat.name = `montreal-person-${id}`;
    mat.customProgramCacheKey = () => 'montreal-crowd-instanced-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.pBones = { value: bonesTex };
      shader.uniforms.pCol = { value: albedoTex };
      shader.uniforms.pAux = { value: auxTex };
      shader.uniforms.pWeave = { value: weave };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${SKIN_VERTEX_HEAD}`)
        .replace('#include <batching_vertex>', `${SKIN_MATRIX_BODY}${SKIN_STANDARD_EXTRA}`)
        .replace('#include <defaultnormal_vertex>', SKIN_NORMAL_REPLACE)
        .replace('#include <project_vertex>', SKIN_PROJECT_REPLACE)
        .replace('#include <worldpos_vertex>', SKIN_WORLDPOS_REPLACE);

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D pCol;
uniform sampler2D pAux;
uniform sampler2D pWeave;
float gSoft = 0.0;
float gCloth = 0.0;
varying vec2 vP;
flat varying vec4 vTint;
varying float vFace;
vec4 pX;`,
        )
        .replace(
          '#include <map_fragment>',
          `pX = texture2D(pAux, vP);
if (pX.b < 0.5) discard;
vec3 pT = texture2D(pCol, vP).rgb;
diffuseColor.rgb = pT * mix(vec3(1.0), vTint.rgb, pX.a);
{
  float skin = step(0.5, vFace) * step(vFace, 1.5);
  float hair = step(1.5, vFace) * step(vFace, 2.5);
  gCloth = step(1.5, vTint.a) * pX.a;
  gSoft = skin + 2.0 * hair;
  vec3 w = texture2D(pWeave, vP * (skin > 0.5 ? 11.0 : 23.0)).rgb - 0.5;
  diffuseColor.rgb *= 1.0 + gCloth * (w.r * 0.24 + w.g * 0.1 + w.b * 0.15) + skin * (w.g * 0.09 + w.b * 0.1);
  diffuseColor.gb *= 1.0 - skin * w.b * vec2(0.1, 0.13);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.35, 0.5, 0.15))), skin * 0.14);
}`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix(0.62, vTint.a - 2.0 * step(1.5, vTint.a), pX.a) + gSoft * 0.04;',
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
  vec3 q0 = dFdx(-vViewPosition);
  vec3 q1 = dFdy(-vViewPosition);
  vec2 s0 = dFdx(vP);
  vec2 s1 = dFdy(vP);
  vec3 q1p = cross(q1, normal);
  vec3 q0p = cross(normal, q0);
  vec3 Tn = q1p * s0.x + q0p * s1.x;
  vec3 Bn = q1p * s0.y + q0p * s1.y;
  float d2 = max(dot(Tn, Tn), dot(Bn, Bn));
  float sc = d2 > 1e-10 ? inversesqrt(d2) : 0.0;
  vec2 nxy = pX.rg * 2.0 - 1.004;
  float nz = sqrt(max(0.05, 1.0 - dot(nxy, nxy)));
  vec3 perturbed = Tn * (sc * nxy.x) + Bn * (sc * nxy.y) + normal * nz;
  if (dot(perturbed, perturbed) > 1e-8) normal = normalize(perturbed);
}`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
{
  float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  rim *= rim * rim;
  reflectedLight.indirectDiffuse *= 1.0 + rim * gCloth * 0.5;
  reflectedLight.directDiffuse *= 1.0 + rim * gCloth * 0.3;
  reflectedLight.directSpecular *= 1.0 - 0.5 * gCloth;
  reflectedLight.indirectSpecular *= 1.0 - 0.6 * gCloth;
  if (gSoft > 1.5) {
    reflectedLight.directSpecular *= 0.45;
    reflectedLight.indirectSpecular *= 0.35;
  }
}`,
        );

      if (CAN_SOFT_PATCH) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_pars_fragment>',
          SOFT_LIGHT_PATCH,
        );
      }
    };

    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: THREE.DoubleSide,
    });
    depthMat.customProgramCacheKey = () => 'montreal-crowd-depth-v1';
    depthMat.onBeforeCompile = (shader) => {
      shader.uniforms.pBones = { value: bonesTex };
      shader.uniforms.pAux = { value: auxTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${SKIN_DEPTH_HEAD}`)
        .replace('#include <batching_vertex>', SKIN_MATRIX_BODY)
        .replace('#include <project_vertex>', SKIN_PROJECT_REPLACE);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D pAux;\nvarying vec2 vP;')
        .replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nif (texture2D(pAux, vP).b < 0.5) discard;',
        );
    };

    const mesh = new THREE.InstancedMesh(geo, mat, this.maxPeople);
    mesh.name = `montreal-crowd-${id}`;
    mesh.customDepthMaterial = depthMat;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.raycast = () => {};

    for (let i = 0; i < this.maxPeople; i++) {
      mesh.setMatrixAt(i, this.identityMat);
    }
    mesh.instanceMatrix.needsUpdate = true;

    const cast = CAST_BY_ID.get(id);
    const body: BodyData = {
      id,
      H: j.H,
      J: j.J,
      fing: j.fing ?? null,
      eyes: j.eyes ?? null,
      baseSkinHex: cast?.baseSkinHex ?? 0xdba98c,
      darkBakedSkin: Boolean(cast?.darkBakedSkin),
      smoothSlot: cast?.smoothSlot ?? -1,
      gait: cast?.gait ?? 1,
      stoop: cast?.stoop ?? 0,
    };

    return {
      data: body,
      mesh,
      geometry: geo,
      material: mat,
      depthMaterial: depthMat,
      albedoTex,
      auxTex,
      rowAttr,
      rowArray,
      count: 0,
    };
  }

  private pickEntry(bodyId: string | undefined, seed: number): BodyEntry | undefined {
    if (bodyId && this.entries.has(bodyId as BodyId)) {
      return this.entries.get(bodyId as BodyId);
    }
    const len = this.entryList.length;
    if (len === 0) return undefined;
    const idx = Math.floor(hash2(seed, 11) * len) % len;
    return this.entryList[idx];
  }

  private putUnderOval(
    x: number,
    y: number,
    z: number,
    yaw: number,
    halfW: number,
    halfL: number,
    alpha: number,
  ): void {
    const u = this.underMesh;
    if (!u || !u.instanceColor || alpha < 0.02) return;
    const maxOvals = u.instanceColor.count;
    const n = this.underCount;
    if (n >= maxOvals) return;

    const M = u.instanceMatrix.array as Float32Array;
    const o = n * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    M[o] = c * halfW;
    M[o + 1] = 0;
    M[o + 2] = -s * halfW;
    M[o + 3] = 0;
    M[o + 4] = 0;
    M[o + 5] = 1;
    M[o + 6] = 0;
    M[o + 7] = 0;
    M[o + 8] = s * halfL;
    M[o + 9] = 0;
    M[o + 10] = c * halfL;
    M[o + 11] = 0;
    M[o + 12] = x;
    M[o + 13] = y;
    M[o + 14] = z;
    M[o + 15] = 1;

    const C = u.instanceColor.array as Float32Array;
    C[n * 3] = alpha;
    C[n * 3 + 1] = alpha;
    C[n * 3 + 2] = alpha;
    this.underCount = n + 1;
  }

  beginFrame(): void {
    this.activeRow = 0;
    this.underCount = 0;
    this.lastHandValid = false;
    this.frameTime = nowSec();
    for (let i = 0; i < this.entryList.length; i++) {
      this.entryList[i].count = 0;
    }
  }

  submitPerson(spec: CrowdPersonSpec): boolean {
    if (!this._ready || this.disposed) return false;
    const row = this.activeRow;
    if (row >= this.maxPeople) return false;

    const entry = this.pickEntry(spec.bodyId, spec.seed);
    if (!entry) return false;

    const body = entry.data;
    const cast = CAST_BY_ID.get(body.id);
    const scale = spec.scale ?? 1;
    const wide = 0.94 + hash2(spec.seed, 17) * 0.12;
    const speed = Math.max(0, spec.speedMs);
    const sitting = !!spec.sitting;
    const run = !sitting && speed > 2.15;
    const go = sitting ? 0 : clamp((speed - 0.08) / 0.35, 0, 1);
    const ph = ((spec.walkPhase % 1) + 1) % 1;

    const waving = !!spec.waving;
    const hasPhone = !!spec.hasPhone;
    const hasCup = !!spec.hasCup;
    const hasLeash = !!spec.hasLeash;
    const hasBag = !!spec.hasBag;
    const hasStick = !!spec.hasStick;
    const sip = hasCup ? clamp(spec.sip ?? 0, 0, 1) : 0;

    // Resolve 100STYLE locomotion + matching idle clip when library is loaded
    const styleKey = resolveGaitStyle(body.id, cast, spec);
    const handsBusy = hasCup || hasLeash || waving || hasBag;
    const idleKey = resolveIdleStyle(styleKey, spec.seed, handsBusy, hasPhone);
    const locoClip = !sitting && this.gaitLib ? (this.gaitLib.gaits[styleKey] ?? this.gaitLib.gaits.neutral ?? null) : null;
    const idleClip = !sitting && this.gaitLib ? (this.gaitLib.idles[idleKey] ?? this.gaitLib.idles.neutral ?? null) : null;
    const idleDur = idleClip && idleClip.duration > 0.5 ? idleClip.duration : 8.0;
    const idlePh = ((this.frameTime / idleDur + hash1(spec.seed * 3.17)) % 1 + 1) % 1;

    let leftArm: string | null = null;
    let rightArm: string | null = null;
    if (hasCup) leftArm = 'coffee';
    else if (sitting) leftArm = 'lap';
    else if (hasBag) leftArm = 'bag';
    else if (!idleClip && go < 0.25 && hash2(spec.seed, 61) < 0.22) leftArm = 'pocket';

    if (waving) rightArm = 'wave';
    else if (hasStick) rightArm = 'stick';
    else if (hasPhone) rightArm = locoClip || idleClip ? null : 'phone';
    else if (hasLeash) rightArm = 'leash';
    else if (sitting) rightArm = 'lap';
    else if (!idleClip && go < 0.25 && hash2(spec.seed, 67) < 0.22) rightArm = 'pocket';

    const usingPhoneCurve = hasPhone && !sitting && Boolean(locoClip || idleClip);
    const nod =
      spec.nod !== undefined ? spec.nod : hasPhone && !waving && !usingPhoneCurve ? 0.28 : 0;
    const look = clamp(spec.lookYaw ?? 0, -1.25, 1.25);
    const eye = clamp((spec.lookYaw ?? 0) - look, -0.45, 0.45);
    const eyeUp = hasPhone && !usingPhoneCurve ? -0.22 : 0;
    const gest =
      !waving &&
      !hasPhone &&
      !hasCup &&
      !hasStick &&
      styleKey !== 'handsInPockets' &&
      styleKey !== 'onPhoneRight' &&
      go < 0.3 &&
      hash2(spec.seed, 73) < 0.28
        ? 0.5 + 0.5 * Math.sin(this.frameTime * 0.7 + spec.seed)
        : 0;

    const rowBase = row * TEX_WIDTH * 4;
    const boneSlice = this.boneData.subarray(rowBase, rowBase + NB * 12);

    solvePose(
      body,
      {
        ph,
        v: speed,
        scale,
        gait: body.gait,
        go,
        run,
        t: this.frameTime,
        seed: spec.seed,
        L: leftArm,
        R: rightArm,
        sip,
        look,
        nod,
        eye,
        eyeUp,
        gest,
        up: hasPhone ? 1 : 0,
        sit: sitting ? 0.45 : 0,
        stoop: body.stoop,
        skew: spec.skew,
        locoClip,
        idleClip,
        idlePh,
      },
      boneSlice,
    );

    // Rotate MakeHuman (-Z front) by (yaw + PI) so yaw=0 faces +Z, matching humanModels.ts
    const theta = spec.yaw + PI;
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    const placeA = rowBase + PLACE_ROW_A * 4;
    this.boneData[placeA] = spec.x;
    this.boneData[placeA + 1] = spec.y;
    this.boneData[placeA + 2] = spec.z;
    this.boneData[placeA + 3] = scale;

    const placeB = rowBase + PLACE_ROW_B * 4;
    this.boneData[placeB] = c;
    this.boneData[placeB + 1] = s;
    this.boneData[placeB + 2] = wide;
    this.boneData[placeB + 3] = 0;

    // Cache exact world-space hand anchor bones (22 = right hand, 23 = left hand).
    const rlx = P_VECS[22][0] * scale * wide;
    const rly = P_VECS[22][1] * scale;
    const rlz = P_VECS[22][2] * scale * wide;
    this.lastRightHandWorld.set(spec.x + c * rlx + s * rlz, spec.y + rly, spec.z - s * rlx + c * rlz);
    const llx = P_VECS[23][0] * scale * wide;
    const lly = P_VECS[23][1] * scale;
    const llz = P_VECS[23][2] * scale * wide;
    this.lastLeftHandWorld.set(spec.x + c * llx + s * llz, spec.y + lly, spec.z - s * llx + c * llz);
    this.lastHandValid = true;

    writePersonPalette(this.boneData, rowBase + PAL_START * 4, body, spec.seed, !!spec.plateauStyle);

    // Grounded contact shadow ovals under both feet and torso
    const shadowY = spec.y + 0.025;
    const footW = scale * wide;
    const J = body.J;
    const atBone = (bi: number, r: number) => {
      const e = rowBase + bi * 12 + r * 4;
      const j = J[bi];
      return (
        this.boneData[e] * j[0] +
        this.boneData[e + 1] * j[1] +
        this.boneData[e + 2] * j[2] +
        this.boneData[e + 3]
      );
    };
    let mx = 0;
    let mz = 0;
    for (const bi of [16, 20]) {
      const ax = atBone(bi, 0);
      const az = atBone(bi, 2);
      const tx = atBone(bi + 1, 0);
      const tz = atBone(bi + 1, 2);
      const up = Math.max(0, Math.min(atBone(bi, 1) - J[bi][1], atBone(bi + 1, 1) - J[bi + 1][1]));
      const lift = 1 / (1 + up * 14);
      const lx = (ax * 0.35 + tx * 0.65) * footW;
      const lz = (az * 0.35 + tz * 0.65) * footW;
      mx += lx * 0.5;
      mz += lz * 0.5;
      this.putUnderOval(
        spec.x + c * lx + s * lz,
        shadowY,
        spec.z - s * lx + c * lz,
        spec.yaw,
        0.085 + up * 0.25,
        0.18 + up * 0.25,
        0.55 * lift * lift,
      );
    }
    this.putUnderOval(
      spec.x + c * mx + s * mz,
      shadowY - 0.002,
      spec.z - s * mx + c * mz,
      spec.yaw,
      0.32,
      sitting ? 0.28 : 0.38,
      0.24,
    );

    entry.rowArray[entry.count] = row;
    entry.count += 1;
    this.activeRow = row + 1;
    return true;
  }

  endFrame(): void {
    if (this.disposed) return;

    for (let i = 0; i < this.entryList.length; i++) {
      const entry = this.entryList[i];
      entry.mesh.count = entry.count;
      entry.mesh.visible = entry.count > 0;
      if (entry.count > 0) {
        entry.rowAttr.clearUpdateRanges();
        entry.rowAttr.addUpdateRange(0, entry.count);
        entry.rowAttr.needsUpdate = true;
      }
    }

    if (this.activeRow > 0) {
      this.bonesTex.needsUpdate = true;
    }

    if (this.underMesh) {
      this.underMesh.count = this.underCount;
      this.underMesh.visible = this.underCount > 0;
      if (this.underCount > 0) {
        this.underMesh.instanceMatrix.clearUpdateRanges();
        this.underMesh.instanceMatrix.addUpdateRange(0, this.underCount * 16);
        this.underMesh.instanceMatrix.needsUpdate = true;
        if (this.underMesh.instanceColor) {
          this.underMesh.instanceColor.clearUpdateRanges();
          this.underMesh.instanceColor.addUpdateRange(0, this.underCount * 3);
          this.underMesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }

  private disposeEntry(entry: BodyEntry): void {
    this.root.remove(entry.mesh);
    entry.mesh.dispose();
    entry.geometry.dispose();
    entry.material.dispose();
    entry.depthMaterial.dispose();
    entry.albedoTex.dispose();
    entry.auxTex.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this._ready = false;

    for (const entry of this.entryList) {
      this.disposeEntry(entry);
    }
    this.entryList.length = 0;
    this.entries.clear();

    if (this.underMesh) {
      this.root.remove(this.underMesh);
      this.underMesh.dispose();
      this.underMesh = null;
    }
    this.underGeo?.dispose();
    this.underGeo = null;
    this.underMat?.dispose();
    this.underMat = null;

    this.weaveTex?.dispose();
    this.weaveTex = null;
    this.gaitLib = null;
    this.bonesTex.dispose();
  }
}
