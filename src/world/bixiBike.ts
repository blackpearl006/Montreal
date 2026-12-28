import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyBrushedMetalWearPBR } from './pbrWeathering';

/**
 * Montréal BIXI / E-BIXI bicycle rig, realistic MakeHuman-baked adult cyclist,
 * sculpted glossy black acoustic-electric guitar, and first-person sculpted hands.
 *
 * Portions of the 30-bone cycling pose solver, GPU skinning/weave/subsurface-wrap shaders,
 * pore micro-tile, and first-person gripping hand shader are adapted from:
 *   boris-bikes (terminum-labs, MIT License) —
 *   `src/people/pose.js`, `src/people/crowd.js`, `src/rider.js`,
 *   `src/hero/skin.js`, `src/hero/wet.js`, `src/film/cyclist.js`.
 */

// ============================================================================
// Shared MakeHuman 30-Bone Cycling Pose & GPU Skinning Bridge
// (Exported for reuse by `npcBixiCyclists.ts` — zero duplicated shaders/math)
// ============================================================================

export const MH_NB = 30; // 0..21 skeleton, 22..23 hand anchors, 24..27 fingers, 28..29 eyes
export const MH_TEX_WIDTH = MH_NB * 3 + 13; // 90 bone rows + 2 reserved + 11 palette rows = 103
export const MH_PAL_START = MH_NB * 3 + 2; // 92..102: 11 linear RGBA slots (+2 roughness => woven)

export const MH_SLOT_ROUGHNESS = [0.6, 0.58, 0.66, 0.92, 0.88, 0.92, 0.42, 0.88, 0.6, 0.8, 0.5] as const;

export interface MakeHumanBodyJson {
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

export interface MakeHumanBodyAsset {
  id: string;
  H: number;
  J: number[][];
  fing: [[number[], number[], number[]], [number[], number[], number[]]] | null;
  eyes: [number[], number[]] | null;
  legLen: number;
  bixiScale: number;
  geometry: THREE.BufferGeometry;
  albedoTex: THREE.DataTexture;
  auxTex: THREE.DataTexture;
}

import type { VehicleMode } from './types';

export type { VehicleMode };

export interface BixiCyclePoseInput {
  /** Crank assembly X rotation (radians, decreases while pedaling forward). */
  crankRot: number;
  /** Rider uniform scale inside bike space. */
  scale: number;
  /** Handlebar steer angle (radians, positive = left turn). */
  steerAngle: number;
  /** Pedaling effort 0..1 (modulates hip rock and ankling). */
  effort: number;
  /** Elapsed time in seconds (for breathing & subtle head motion). */
  timeSec: number;
  /** Deterministic seed for subtle individuality. */
  seed: number;
  /** Optional extra head yaw offset (radians, positive = left). */
  lookYaw?: number;
  /** Optional head pitch nod (radians, positive = down). */
  nod?: number;
  /** Optional standstill left-foot touch-down blend 0..1. */
  footDown?: number;
  /** Optional right-hand wave blend 0..1 (used by friendly NPC cyclists). */
  waveBlend?: number;
  /** Optional left-hand bell reach blend 0..1. */
  bellBlend?: number;
  /** Body sway multiplier (default 1.0). */
  swing?: number;
  /** True when seated on the Montréal Motorcycle (feet planted on fixed footpegs, no pedaling). */
  motorcycle?: boolean;
}

/** Exact Montréal BIXI geometry in `bodyLeanGroup` space (+X right, +Y up, -Z forward). */
export const BIXI_CYCLE_GEOM = {
  bb: [0, 0.335, 0.14] as const,
  crankRadius: 0.145,
  pedalX: 0.145,
  pedalTopOffset: 0.012,
  steerPivotZ: -0.44,
  /** Grip center inside `frontAssembly` (before steering rotation). */
  gripLocalX: 0.295,
  gripLocalY: 1.104,
  gripLocalZ: 0.175,
  /** Seated hip-joint midpoint target in bike space (buttocks rest flush on y=1.03 saddle). */
  hipSeatY: 1.118,
  hipSeatZ: 0.375,
  /** Seated hip-joint midpoint target in motorcycle space (buttocks rest flush on y=0.90 moto seat). */
  motoHipSeatY: 0.988,
  motoHipSeatZ: 0.305,
  /** Fixed machined aluminum footpeg target in motorcycle space (+X right, +Y up, -Z forward). */
  motoPegX: 0.215,
  motoPegY: 0.37,
  motoPegZ: 0.16,
  /** Pavement level in bike local space (tire bottom = 0.335 - 0.371 = -0.036). */
  groundLocalY: -0.032,
} as const;

// ----------------------------------------------------------------------------
// Zero-allocation 3x3 & 3-vector scratch buffers for pose solver
// ----------------------------------------------------------------------------

const PI = Math.PI;
const ZERO3: readonly [number, number, number] = [0, 0, 0];
const X_AXIS: readonly [number, number, number] = [1, 0, 0];

const makeMat3 = () => new Float64Array(9);
const R_MATS = Array.from({ length: MH_NB }, makeMat3);
const P_VECS = Array.from({ length: MH_NB }, () => new Float64Array(3));
const mT1 = makeMat3();
const mT2 = makeMat3();
const mT3 = makeMat3();
const mF1 = makeMat3();
const mF2 = makeMat3();
const mK1 = makeMat3();
const mK2 = makeMat3();
const mK3 = makeMat3();
const vA3 = new Float64Array(3);
const vB3 = new Float64Array(3);
const vC3 = new Float64Array(3);
const vD3 = new Float64Array(3);
const vTmp1 = new Float64Array(3);
const vTmp2 = new Float64Array(3);
const vT3 = new Float64Array(3);
const vPalm = new Float64Array(3);
const vHip = new Float64Array(3);
const vGrip = new Float64Array(3);
const vWrist = new Float64Array(3);
const vToe = new Float64Array(3);
const vWave = new Float64Array(3);

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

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

function copyMat3(dst: Float64Array, src: Float64Array): void {
  for (let i = 0; i < 9; i++) dst[i] = src[i];
}

/** Pitch X (+ leans back, - leans forward toward -Z), yaw Y (+ turns left), roll Z. */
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
  buildFrame(a, n, mF1);
  buildFrame(b, m, mF2);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      o[i * 3 + j] = mF2[i] * mF1[j] + mF2[3 + i] * mF1[3 + j] + mF2[6 + i] * mF1[6 + j];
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
  const maxD = (L1 + L2) * 0.9992;
  const minD = Math.abs(L1 - L2) + 0.01;
  if (d > maxD) {
    const s = maxD / d;
    x *= s;
    y *= s;
    z *= s;
    d = maxD;
  } else if (d < minD) {
    const s = minD / d;
    x *= s;
    y *= s;
    z *= s;
    d = minD;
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
  vC3[0] = ux * a + vx * h;
  vC3[1] = uy * a + vy * h;
  vC3[2] = uz * a + vz * h;
  vD3[0] = x - vC3[0];
  vD3[1] = y - vC3[1];
  vD3[2] = z - vC3[2];
}

function limbLeg(J: number[][], a: number, b: number, d: Float64Array, o: Float64Array): void {
  dirJ(J, a, b, vTmp1);
  turnTo(vTmp1, X_AXIS, d, X_AXIS, o);
}

function limbArm(
  J: number[][],
  a: number,
  b: number,
  d: Float64Array,
  C: Float64Array,
  o: Float64Array,
): void {
  dirJ(J, a, b, vTmp1);
  const x = C[0] * vTmp1[0] + C[1] * vTmp1[1] + C[2] * vTmp1[2];
  const y = C[3] * vTmp1[0] + C[4] * vTmp1[1] + C[5] * vTmp1[2];
  const z = C[6] * vTmp1[0] + C[7] * vTmp1[1] + C[8] * vTmp1[2];
  const k = 1 / (Math.hypot(d[0], d[1], d[2]) || 1);
  const u = d[0] * k;
  const v = d[1] * k;
  const w = d[2] * k;
  const cx = y * w - z * v;
  const cy = z * u - x * w;
  const cz = x * v - y * u;
  const c = x * u + y * v + z * w;
  const q = 1 / (1 + Math.max(-0.98, c));
  mT3[0] = c + cx * cx * q;
  mT3[1] = cx * cy * q - cz;
  mT3[2] = cx * cz * q + cy;
  mT3[3] = cy * cx * q + cz;
  mT3[4] = c + cy * cy * q;
  mT3[5] = cy * cz * q - cx;
  mT3[6] = cz * cx * q - cy;
  mT3[7] = cz * cy * q + cx;
  mT3[8] = c + cz * cz * q;
  mul3(mT3, C, o);
}

function blendMat3(a: Float64Array, b: Float64Array, t: number, o: Float64Array): Float64Array {
  for (let i = 0; i < 3; i++) {
    vTmp1[i] = mix(a[i * 3], b[i * 3], t);
    vTmp2[i] = mix(a[i * 3 + 1], b[i * 3 + 1], t);
  }
  norm3(vTmp1);
  const q = vTmp1[0] * vTmp2[0] + vTmp1[1] * vTmp2[1] + vTmp1[2] * vTmp2[2];
  for (let i = 0; i < 3; i++) vTmp2[i] -= vTmp1[i] * q;
  norm3(vTmp2);
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const k = (i + 2) % 3;
    o[i * 3] = vTmp1[i];
    o[i * 3 + 1] = vTmp2[i];
    o[i * 3 + 2] = vTmp1[j] * vTmp2[k] - vTmp1[k] * vTmp2[j];
  }
  return o;
}

/**
 * Solves all 30 MakeHuman bones for an adult cyclist seated on a Montréal BIXI bike.
 * Adapted from `boris-bikes/src/people/pose.js` `cycle()` (MIT) with exact BIXI
 * saddle, bottom-bracket crank, swept cruiser grip coordinates, and zero allocations.
 *
 * Output `out` receives 30 * 12 floats (3x4 row-major skinning matrices in unscaled
 * body space; the enclosing mesh applies uniform `scale` via model/instance matrix).
 * Optionally writes bone 3 (`chest`) 4x4 matrix (scaled into bike space) into `outChestMat`.
 */
export function solveBixiCyclePose(
  body: Pick<MakeHumanBodyAsset, 'H' | 'J' | 'fing' | 'eyes'>,
  s: BixiCyclePoseInput,
  out: Float32Array,
  outChestMat?: THREE.Matrix4,
): void {
  const J = body.J;
  const k0 = 1 / s.scale;
  const Hk = body.H / 1.75;
  const t = s.timeSec;
  const sd = s.seed;
  const foot = clamp(s.footDown ?? 0, 0, 1);
  const isMoto = Boolean(s.motorcycle);
  const ef = isMoto ? 0 : clamp(s.effort, 0, 1) * (1 - foot);
  const sw = isMoto ? 0 : (s.swing ?? 1) * (1 - foot * 0.85);
  const cRot = s.crankRot;
  const st = s.steerAngle;
  const cosS = Math.cos(st);
  const sinS = Math.sin(st);

  const Lt = distJ(J, 14, 15);
  const Ls = distJ(J, 15, 16);
  const La = distJ(J, 7, 8);
  const Lf = distJ(J, 8, 9);

  // Subtle pelvis rock synced to crank stroke on bicycles (planted & steady on motorcycle)
  const rock = isMoto ? 0 : Math.sin(cRot) * 0.032 * (0.35 + ef * 0.65) * sw;
  const late = isMoto ? 0 : Math.sin(cRot - 0.55) * 0.026 * sw;
  const breathe = Math.sin(t * 1.7 + sd * 9) * 0.008;

  // Hip-joint midpoint in unscaled body space: sits squarely on BIXI or sculpted motorcycle saddle,
  // perching gently forward when touching left toe down at a standstill.
  const baseSeatY = isMoto ? BIXI_CYCLE_GEOM.motoHipSeatY : BIXI_CYCLE_GEOM.hipSeatY;
  const baseSeatZ = isMoto ? BIXI_CYCLE_GEOM.motoHipSeatZ : BIXI_CYCLE_GEOM.hipSeatZ;
  vHip[0] = ((isMoto ? 0 : Math.sin(cRot) * 0.006 * sw) - foot * 0.018) * k0;
  vHip[1] =
    (mix(baseSeatY, baseSeatY - 0.022, foot) +
      (isMoto ? 0 : Math.cos(cRot * 2 - 0.6) * 0.003 * sw)) *
    k0;
  vHip[2] = mix(baseSeatZ, baseSeatZ - 0.02, foot) * k0;

  const ly = clamp((s.lookYaw ?? st * 0.62) + Math.sin(t * 0.45 + sd * 3) * 0.035, -1.2, 1.2);
  const np = (s.nod ?? 0) + Math.sin(t * 0.7 + sd * 5) * 0.014;

  // Helper: compute swept BIXI grip target (and matching wrist target) in unscaled body space
  const computeGripAndWrist = (m: -1 | 1): void => {
    const gx = m * BIXI_CYCLE_GEOM.gripLocalX;
    const gz = BIXI_CYCLE_GEOM.gripLocalZ;
    // Matches Three.js frontAssembly.rotation.y = steerAngle (origin at z = -0.44)
    const rotX = gx * cosS + gz * sinS;
    const rotZ = -gx * sinS + gz * cosS;
    vGrip[0] = rotX * k0;
    vGrip[1] = BIXI_CYCLE_GEOM.gripLocalY * k0;
    vGrip[2] = (BIXI_CYCLE_GEOM.steerPivotZ + rotZ) * k0;

    // Wrist sits slightly inward, above, and behind the 45°-swept rubber grip center
    // so the palm cups the middle of the rubber grip and curled fingers wrap underneath cleanly.
    vWrist[0] = vGrip[0] - m * 0.012 * Hk;
    vWrist[1] = vGrip[1] + 0.028 * Hk;
    vWrist[2] = vGrip[2] + 0.055 * Hk;
  };

  // Spine builder parameterized by forward torso lean angle (radians)
  const hipOffY = (J[14][1] + J[18][1]) * 0.5 - J[0][1];
  const hipOffZ = (J[14][2] + J[18][2]) * 0.5 - J[0][2];

  const solveSpine = (lean: number): void => {
    euler3(-lean * 0.5 + foot * 0.08, rock * 0.55 + st * 0.08, rock * 0.65 - foot * 0.05, R_MATS[0]);
    const m = R_MATS[0];
    P_VECS[0][0] = vHip[0] - (m[1] * hipOffY + m[2] * hipOffZ);
    P_VECS[0][1] = vHip[1] - (m[4] * hipOffY + m[5] * hipOffZ);
    P_VECS[0][2] = vHip[2] - (m[7] * hipOffY + m[8] * hipOffZ);

    euler3(-lean * 0.78 + breathe, rock * 0.2 + st * 0.06, rock * 0.18, R_MATS[1]);
    childPos(0, 1, J);

    euler3(-lean * 0.96, -rock * 0.2 + st * 0.1, -rock * 0.28, R_MATS[2]);
    childPos(1, 2, J);

    euler3(
      -lean * 1.05 - breathe,
      -rock * 0.45 + st * 0.16 - late * 0.5 + ly * 0.1,
      -rock * 0.45 - late * 0.6 + foot * 0.04,
      R_MATS[3],
    );
    childPos(2, 3, J);

    for (let k = 0; k < 2; k++) {
      const a = k === 0 ? 6 : 10;
      const sg = k === 0 ? 1 : -1;
      euler3(0, sg * -0.05, sg * -0.03, mT1);
      mul3(R_MATS[3], mT1, R_MATS[a]);
      childPos(3, a, J);
      childPos(a, a + 1, J);
    }
  };

  // Binary search torso lean so both hands reach the BIXI grips with natural ~20° elbow bend
  const wantReach = (La + Lf) * 0.935;
  let lo = 0.14;
  let hi = 0.92;
  for (let iter = 0; iter < 16; iter++) {
    const mid = (lo + hi) * 0.5;
    solveSpine(mid);
    let avgDist = 0;
    for (let k = 0; k < 2; k++) {
      const m: -1 | 1 = k === 0 ? -1 : 1;
      const armIdx = k === 0 ? 7 : 11;
      computeGripAndWrist(m);
      const pa = P_VECS[armIdx];
      avgDist += Math.hypot(pa[0] - vWrist[0], pa[1] - vWrist[1], pa[2] - vWrist[2]) * 0.5;
    }
    if (avgDist > wantReach) lo = mid;
    else hi = mid;
  }
  const lean = Math.max(0.18, (lo + hi) * 0.5);
  solveSpine(lean);

  // Neck & head: stays level looking ahead and turns naturally into corners
  euler3(-lean * 0.52 - np * 0.4, ly * 0.42, 0, R_MATS[4]);
  childPos(3, 4, J);
  euler3(
    -np - 0.03,
    ly,
    Math.sin(t * 0.43 + sd) * 0.018 - rock * 0.25 + late * 0.4 - ly * 0.1,
    R_MATS[5],
  );
  childPos(4, 5, J);

  // Legs: exact 2-bone IK locking ball of each sneaker flush onto spinning BIXI pedals
  // (or firmly onto fixed aluminum footpegs in motorcycle mode, with left foot touch-down at standstill)
  for (let k = 0; k < 2; k++) {
    const m: -1 | 1 = k === 0 ? -1 : 1;
    const i = k === 0 ? 14 : 18;
    childPos(0, i, J);

    let heelUp: number;
    let footYaw: number;

    if (isMoto) {
      // Planted motorcycle stance: boots resting solidly on fixed aluminum pegs, knees hugging the fuel tank
      heelUp = 0.06;
      footYaw = -m * 0.04;
      vToe[0] = m * BIXI_CYCLE_GEOM.motoPegX * k0;
      vToe[1] = BIXI_CYCLE_GEOM.motoPegY * k0 + J[i + 3][1];
      vToe[2] = (BIXI_CYCLE_GEOM.motoPegZ - 0.015) * k0;
    } else {
      // Exact pedal surface in bike space matching `crankAssembly.rotation.x = cRot`:
      // crank arm local (m * 0.145, m * 0.145, 0) rotated around +X by cRot
      const y0 = m * BIXI_CYCLE_GEOM.crankRadius;
      const pedalY = BIXI_CYCLE_GEOM.bb[1] + y0 * Math.cos(cRot) + BIXI_CYCLE_GEOM.pedalTopOffset;
      const pedalZ = BIXI_CYCLE_GEOM.bb[2] + y0 * Math.sin(cRot);

      // Realistic ankling: heel dips slightly in forward power stroke, lifts through bottom/back
      const phaseAngle = cRot + (m > 0 ? 0 : PI);
      heelUp = 0.14 + 0.18 * Math.cos(phaseAngle + 0.4) * (0.4 + 0.6 * ef);
      footYaw = -m * 0.05;

      vToe[0] = m * BIXI_CYCLE_GEOM.pedalX * k0;
      vToe[1] = pedalY * k0 + J[i + 3][1];
      vToe[2] = (pedalZ - 0.01) * k0;
    }

    // Optional left-foot pavement touch-down at standstill (perched on saddle nose, left toe/ball planted)
    if (k === 0 && foot > 0.001) {
      const liftArc = Math.sin(foot * PI) * 0.045;
      const groundToeX = (isMoto ? -0.245 : -0.215) * k0;
      const groundToeY = (BIXI_CYCLE_GEOM.groundLocalY + liftArc) * k0 + J[i + 3][1];
      const groundToeZ = (isMoto ? 0.18 : 0.17) * k0;
      vToe[0] = mix(vToe[0], groundToeX, foot);
      vToe[1] = mix(vToe[1], groundToeY, foot);
      vToe[2] = mix(vToe[2], groundToeZ, foot);
      heelUp = mix(heelUp, 0.22, foot);
      footYaw = mix(footYaw, 0.12, foot);
    }

    euler3(-heelUp, footYaw, 0, R_MATS[i + 2]);
    const q = R_MATS[i + 2];
    const ax = J[i + 2][0] - J[i + 3][0];
    const ay = J[i + 2][1] - J[i + 3][1];
    const az = J[i + 2][2] - J[i + 3][2];
    vA3[0] = vToe[0] + q[0] * ax + q[1] * ay + q[2] * az;
    vA3[1] = vToe[1] + q[3] * ax + q[4] * ay + q[5] * az;
    vA3[2] = vToe[2] + q[6] * ax + q[7] * ay + q[8] * az;

    // Knee pole slightly outward (wider around fuel tank in motorcycle mode) and straight ahead (-Z)
    vB3[0] = m * ((isMoto ? 0.24 : 0.14) + (k === 0 ? foot * 0.12 : 0));
    vB3[1] = isMoto ? 0.14 : 0.1;
    vB3[2] = -1;
    reachIK(i, vA3, Lt, Ls, vB3);
    limbLeg(J, i, i + 1, vC3, R_MATS[i]);
    childPos(i, i + 1, J);
    limbLeg(J, i + 1, i + 2, vD3, R_MATS[i + 1]);
    childPos(i + 1, i + 2, J);
    childPos(i + 2, i + 3, J);
    euler3(-heelUp * 0.5, footYaw, 0, R_MATS[i + 3]);
  }

  // Arms: 2-bone IK gripping steered rubber handles, plus optional wave (right) or bell flick (left)
  const wave = clamp(s.waveBlend ?? 0, 0, 1);
  const bell = clamp(s.bellBlend ?? 0, 0, 1);

  for (let k = 0; k < 2; k++) {
    const m: -1 | 1 = k === 0 ? -1 : 1;
    const a = k === 0 ? 7 : 11;
    const f = a + 1;
    const h = a + 2;
    computeGripAndWrist(m);

    // Left hand shifts subtly inward toward the left rotary bell when ringing
    if (k === 0 && bell > 0.01) {
      vWrist[0] += bell * 0.048 * k0;
      vWrist[1] += bell * 0.012 * k0;
      vWrist[2] -= bell * 0.018 * k0;
    }

    // Standard handlebar grip IK
    vA3[0] = vWrist[0];
    vA3[1] = vWrist[1];
    vA3[2] = vWrist[2];
    vB3[0] = m * 0.72;
    vB3[1] = -1;
    vB3[2] = 0.42;
    reachIK(a, vA3, La, Lf, vB3);
    limbArm(J, a, f, vC3, R_MATS[3], R_MATS[a]);
    childPos(a, f, J);

    dirJ(J, f, h, vT3);
    vPalm[0] = -m;
    vPalm[1] = 0;
    vPalm[2] = 0;
    // Palm faces downward and slightly inward onto the swept grip
    vB3[0] = -m * 0.24;
    vB3[1] = -1;
    vB3[2] = -0.22;
    const dx = vD3[0];
    const dy = vD3[1];
    const dz = vD3[2];
    turnTo(vT3, vPalm, vD3, vB3, mT1);
    limbArm(J, f, h, vD3, R_MATS[a], mT2);
    blendMat3(mT2, mT1, 0.62, R_MATS[f]);
    childPos(f, h, J);

    const flen = Math.hypot(dx, dy, dz) || 1;
    // Fingers align over the 45°-swept bar toward grip front-outer
    vD3[0] = (vGrip[0] - vWrist[0]) * 3.8 + (dx / flen) * 0.25;
    vD3[1] = -0.35 + (dy / flen) * 0.25;
    vD3[2] = -0.9 + (dz / flen) * 0.25;
    turnTo(vT3, vPalm, vD3, vB3, R_MATS[h]);

    // Optional right-hand friendly wave blend (for NPC cyclists hearing the bell)
    if (k === 1 && wave > 0.01) {
      copyMat3(mK1, R_MATS[a]);
      copyMat3(mK2, R_MATS[f]);
      copyMat3(mK3, R_MATS[h]);
      const wag = Math.sin(t * 9.5 + sd * 3) * 0.09;
      vWave[0] = P_VECS[a][0] + (0.24 + wag) * Hk;
      vWave[1] = P_VECS[a][1] + 0.34 * Hk;
      vWave[2] = P_VECS[a][2] - 0.16 * Hk;
      vB3[0] = 0.9;
      vB3[1] = -0.4;
      vB3[2] = 0.2;
      reachIK(a, vWave, La, Lf, vB3);
      limbArm(J, a, f, vC3, R_MATS[3], R_MATS[a]);
      childPos(a, f, J);
      vB3[0] = 0.1;
      vB3[1] = 0.0;
      vB3[2] = -1.0;
      turnTo(vT3, vPalm, vD3, vB3, R_MATS[f]);
      childPos(f, h, J);
      vD3[0] = wag * 2.5;
      vD3[1] = 1.0;
      vD3[2] = -0.1;
      turnTo(vT3, vPalm, vD3, vB3, R_MATS[h]);

      if (wave < 0.99) {
        blendMat3(mK1, R_MATS[a], wave, R_MATS[a]);
        blendMat3(mK2, R_MATS[f], wave, R_MATS[f]);
        blendMat3(mK3, R_MATS[h], wave, R_MATS[h]);
        childPos(a, f, J);
        childPos(f, h, J);
      }
    }
  }

  // Hand anchors (22..23) & fingers curled cleanly around the rubber grips (24..27)
  for (let k = 0; k < 2; k++) {
    const h = k === 0 ? 9 : 13;
    const a = 24 + k * 2;
    const F = body.fing?.[k];
    copyMat3(R_MATS[22 + k], R_MATS[k === 0 ? 13 : 9]);
    P_VECS[22 + k].set(P_VECS[k === 0 ? 13 : 9]);
    if (!F) {
      copyMat3(R_MATS[a], R_MATS[h]);
      copyMat3(R_MATS[a + 1], R_MATS[h]);
      P_VECS[a].set(P_VECS[h]);
      P_VECS[a + 1].set(P_VECS[h]);
      continue;
    }
    const openHand = k === 1 ? wave : 0;
    const curl1 = mix(0.92, -0.1, openHand);
    const curl2 = mix(1.22, -0.05, openHand);
    spinAxis(F[2], curl1, mT1);
    mul3(R_MATS[h], mT1, R_MATS[a]);
    jointPos(h, a, F[0], J[h]);
    spinAxis(F[2], curl2, mT1);
    mul3(R_MATS[a], mT1, R_MATS[a + 1]);
    jointPos(a, a + 1, F[1], F[0]);
  }

  // Eyes (28..29) glancing slightly into corners
  const eyeYaw = clamp(st * 0.25, -0.35, 0.35);
  for (let k = 0; k < 2; k++) {
    const e = 28 + k;
    const c = body.eyes?.[k];
    if (!c) {
      copyMat3(R_MATS[e], R_MATS[5]);
      P_VECS[e].set(P_VECS[5]);
      continue;
    }
    euler3(0, eyeYaw, 0, mT1);
    mul3(R_MATS[5], mT1, R_MATS[e]);
    jointPos(5, e, c, J[5]);
  }

  // Pack 30 skinning bone matrices (3x4 row-major) into `out`
  for (let i = 0; i < MH_NB; i++) {
    const m = R_MATS[i];
    const p = P_VECS[i];
    const j =
      i < 22
        ? J[i]
        : i > 27
          ? body.eyes?.[i - 28] ?? J[5]
          : i > 23 && body.fing
            ? body.fing[i > 25 ? 1 : 0][i & 1]
            : i > 23
              ? J[i > 25 ? 13 : 9]
              : ZERO3;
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

  // Optional: export bone 3 (chest) scaled transform into bike space for rigid back props (guitar!)
  if (outChestMat) {
    const o = 3 * 12;
    const sc = s.scale;
    outChestMat.set(
      out[o] * sc,
      out[o + 1] * sc,
      out[o + 2] * sc,
      out[o + 3] * sc,
      out[o + 4] * sc,
      out[o + 5] * sc,
      out[o + 6] * sc,
      out[o + 7] * sc,
      out[o + 8] * sc,
      out[o + 9] * sc,
      out[o + 10] * sc,
      out[o + 11] * sc,
      0,
      0,
      0,
      1,
    );
  }
}

// ----------------------------------------------------------------------------
// MakeHuman Asset Decoder & Shared GPU-Skinned PBR Material
// ----------------------------------------------------------------------------

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decodeWebpPixels(
  b64: string,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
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
    if (!ctx) throw new Error('2D canvas context unavailable');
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

/** Procedural 128x128 woven-cloth yarn & skin-grain tile (ported from boris-bikes/src/people/crowd.js, MIT). */
export function createMakeHumanWeaveTexture(): THREE.DataTexture {
  const n = 128;
  const d = new Uint8Array(n * n * 4);
  const rnd = (x: number, y: number, s: number) =>
    hash2((((x % n) + n) % n) * 131 + s, ((y % n) + n) % n);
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
    return (
      (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) +
      (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g
    );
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

/** Loads & decodes a boris-baked MakeHuman JSON (`T = 512 | 1024`) into a GPU-skinnable BufferGeometry + atlases. */
export async function loadMakeHumanBodyAsset(
  url: string,
  opts?: { lodLevel?: 0 | 1 },
): Promise<MakeHumanBodyAsset | null> {
  if (typeof window === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  await MeshoptDecoder.ready;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const j = (await resp.json()) as MakeHumanBodyJson;

  const totalIdx = j.idx[0] + j.idx[1] + j.idx[2];
  const vertBytes = new Uint8Array(j.n * 24);
  const idxBytes = new Uint8Array(totalIdx * 4);
  MeshoptDecoder.decodeGltfBuffer(vertBytes, j.n, 24, fromBase64(j.v), 'ATTRIBUTES');
  MeshoptDecoder.decodeGltfBuffer(idxBytes, totalIdx, 4, fromBase64(j.i), 'TRIANGLES');

  const atlasSize =
    typeof j.T === 'number' && Number.isFinite(j.T) && j.T > 0 ? Math.round(j.T) : 512;
  const [albedoRaw, auxStacked] = await Promise.all([
    decodeWebpPixels(j.a, atlasSize, atlasSize),
    decodeWebpPixels(j.x, atlasSize, atlasSize * 4),
  ]);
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
  const useLod1 = opts?.lodLevel === 1 && j.idx[1] > 0;
  const chosenIdx = useLod1
    ? fullIdx.slice(j.idx[0], j.idx[0] + j.idx[1])
    : fullIdx.slice(0, j.idx[0]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3, true));
  geo.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1));
  geo.setAttribute('aUv', new THREE.BufferAttribute(uv, 2, true));
  geo.setAttribute('aW', new THREE.BufferAttribute(weights, 4, true));
  geo.setAttribute('aB', new THREE.BufferAttribute(bones, 4, false));
  geo.setIndex(new THREE.BufferAttribute(chosenIdx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0.15), 2.5);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.2, -1.2), new THREE.Vector3(1.2, 2.2, 1.2));

  const albedoTex = new THREE.DataTexture(albedoRaw, atlasSize, atlasSize, THREE.RGBAFormat);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
  albedoTex.magFilter = THREE.LinearFilter;
  albedoTex.generateMipmaps = true;
  albedoTex.anisotropy = 8;
  albedoTex.flipY = false;
  albedoTex.needsUpdate = true;

  const auxTex = new THREE.DataTexture(auxRaw, atlasSize, atlasSize, THREE.RGBAFormat);
  auxTex.minFilter = THREE.LinearMipmapLinearFilter;
  auxTex.magFilter = THREE.LinearFilter;
  auxTex.generateMipmaps = true;
  auxTex.anisotropy = 8;
  auxTex.flipY = false;
  auxTex.needsUpdate = true;

  const legLen = distJ(j.J, 14, 15) + distJ(j.J, 15, 16);
  // Fit leg length cleanly to BIXI saddle-to-pedal geometry (natural ~22° knee bend at BDC)
  const bixiScale = clamp(0.865 / Math.max(0.55, legLen), 0.94, 1.08);

  return {
    id: j.id,
    H: j.H,
    J: j.J,
    fing: j.fing ?? null,
    eyes: j.eyes ?? null,
    legLen,
    bixiScale,
    geometry: geo,
    albedoTex,
    auxTex,
  };
}

const CAN_SOFT_LIGHT_PATCH =
  THREE.ShaderChunk.lights_physical_pars_fragment.includes(
    'RE_Direct_Physical( const in IncidentLight directLight',
  ) &&
  THREE.ShaderChunk.lights_physical_pars_fragment.includes(
    'vec3 irradiance = dotNL * directLight.color;',
  );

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

/**
 * Creates a GPU-skinned MeshStandardMaterial + matching MeshDepthMaterial for a MakeHuman cyclist.
 * Applies 30-bone skinning directly inside `beginnormal_vertex` & `begin_vertex`, so Three.js's
 * own `modelMatrix` (single rider) and `instanceMatrix` (instanced NPC cyclists) seamlessly
 * handle full 3D hill pitch, heading yaw, corner lean, shadows, and environment reflections.
 */
export function createMakeHumanCyclistMaterials(params: {
  name: string;
  bonesTex: THREE.DataTexture;
  albedoTex: THREE.DataTexture;
  auxTex: THREE.DataTexture;
  weaveTex: THREE.DataTexture;
  instanced: boolean;
}): { material: THREE.MeshStandardMaterial; depthMaterial: THREE.MeshDepthMaterial } {
  const { name, bonesTex, albedoTex, auxTex, weaveTex, instanced } = params;
  const rowDecl = instanced ? 'attribute float aRow;' : '';
  const rowExpr = instanced ? 'int(aRow + 0.5)' : '0';

  const skinHead = /* glsl */ `
uniform sampler2D pBones;
attribute vec4 aB;
attribute vec4 aW;
attribute vec2 aUv;
attribute float aSlot;
${rowDecl}
varying vec2 vP;
flat varying vec4 vTint;
varying float vFace;
vec4 pBt(int x, int y) { return texelFetch(pBones, ivec2(x, y), 0); }
`;

  const skinCompute = /* glsl */ `
int pRowIdx = ${rowExpr};
vec4 pR0 = vec4(0.0);
vec4 pR1 = vec4(0.0);
vec4 pR2 = vec4(0.0);
for (int pBi = 0; pBi < 4; pBi++) {
  float pBw = aW[pBi];
  if (pBw > 0.0) {
    int pBk = int(aB[pBi] + 0.5) * 3;
    pR0 += pBt(pBk, pRowIdx) * pBw;
    pR1 += pBt(pBk + 1, pRowIdx) * pBw;
    pR2 += pBt(pBk + 2, pRowIdx) * pBw;
  }
}
mat4 pBoneMat = transpose(mat4(pR0, pR1, pR2, vec4(0.0, 0.0, 0.0, 1.0)));
`;

  const material = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
  });
  material.name = name;
  material.customProgramCacheKey = () =>
    instanced ? 'mtl-cyclist-mh-inst-v1' : 'mtl-cyclist-mh-single-v1';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.pBones = { value: bonesTex };
    shader.uniforms.pCol = { value: albedoTex };
    shader.uniforms.pAux = { value: auxTex };
    shader.uniforms.pWeave = { value: weaveTex };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${skinHead}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
${skinCompute}
objectNormal = mat3(pBoneMat) * objectNormal;
float pNl = length(objectNormal);
if (pNl > 1e-6) objectNormal /= pNl;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed = (pBoneMat * vec4(transformed, 1.0)).xyz;
vP = aUv;
int pSl = int(clamp(floor(aSlot + 0.5), 0.0, 10.0));
vTint = pBt(${MH_PAL_START} + pSl, pRowIdx);
vFace = aSlot;`,
      );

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

    if (CAN_SOFT_LIGHT_PATCH) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        SOFT_LIGHT_PATCH,
      );
    }
  };

  const depthHead = /* glsl */ `
uniform sampler2D pBones;
attribute vec4 aB;
attribute vec4 aW;
attribute vec2 aUv;
${rowDecl}
varying vec2 vP;
vec4 pBt(int x, int y) { return texelFetch(pBones, ivec2(x, y), 0); }
`;

  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  depthMaterial.customProgramCacheKey = () =>
    instanced ? 'mtl-cyclist-mh-depth-inst-v1' : 'mtl-cyclist-mh-depth-single-v1';
  depthMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.pBones = { value: bonesTex };
    shader.uniforms.pAux = { value: auxTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${depthHead}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${skinCompute}
transformed = (pBoneMat * vec4(transformed, 1.0)).xyz;
vP = aUv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D pAux;\nvarying vec2 vP;')
      .replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\nif (texture2D(pAux, vP).b < 0.5) discard;',
      );
  };

  return { material, depthMaterial };
}

// ============================================================================
// First-Person Sculpted Gripping Hands (ported from boris-bikes/src/rider.js
// & src/hero/skin.js & src/hero/wet.js, MIT License)
// ============================================================================

interface HeroGripJson {
  v: number;
  t: number;
  pos: string;
  nrm: string;
  uv: string;
  thin: string;
  ix: string;
}

function createSkinPoreTile(): THREE.DataTexture {
  const S = 256;
  const h = new Float32Array(S * S);
  const w = new Float32Array(S * S);
  const out = new Uint8Array(S * S * 4);
  const P: Array<[number, number, number]> = [];
  const n = 30;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      P.push([
        ((i + 0.5 + (hash2(i + j * n, 201) - 0.5) * 0.85) / n) * S,
        ((j + 0.5 + (hash2(i + j * n, 202) - 0.5) * 0.85) / n) * S,
        hash2(i + j * n, 203),
      ]);
    }
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const ci = Math.floor((x / S) * n);
      const cj = Math.floor((y / S) * n);
      let a = 1e9;
      let b = 1e9;
      let q = 0;
      for (let j = -1; j < 2; j++) {
        for (let i = -1; i < 2; i++) {
          const c = P[((cj + j + n) % n) * n + ((ci + i + n) % n)];
          let dx = Math.abs(c[0] - x);
          let dy = Math.abs(c[1] - y);
          dx = Math.min(dx, S - dx);
          dy = Math.min(dy, S - dy);
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < a) {
            b = a;
            a = d;
            q = c[2];
          } else if (d < b) {
            b = d;
          }
        }
      }
      h[y * S + x] =
        Math.min(1, (b - a) * 0.32) * (0.6 + 0.4 * q) -
        1.1 * (q > 0.55 ? Math.exp(-a * a * 0.55) : 0);
      const T = 32;
      const u = (x / S) * T;
      const v = (y / S) * T;
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const over = (iu + iv) % 3 !== 0;
      const fu = u - iu - 0.5;
      const fv = v - iv - 0.5;
      const th = 0.75 + 0.5 * hash2(over ? iu : iv, over ? 210 : 211);
      w[y * S + x] =
        (over
          ? Math.sqrt(Math.max(0, 1 - fu * fu * 3.4)) * (1 - 0.8 * fv * fv)
          : Math.sqrt(Math.max(0, 1 - fv * fv * 3.4)) * 0.8 * (1 - 0.8 * fu * fu)) * th;
    }
  }
  const at = (arr: Float32Array, x: number, y: number) => arr[((y + S) % S) * S + ((x + S) % S)];
  const put = (v: number, k: number) => Math.max(0, Math.min(255, 127.5 + v * k));
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4;
      out[o] = put(at(h, x - 1, y) - at(h, x + 1, y), 95);
      out[o + 1] = put(at(h, x, y - 1) - at(h, x, y + 1), 95);
      out[o + 2] = put(at(w, x - 1, y) - at(w, x + 1, y), 105);
      out[o + 3] = put(at(w, x, y - 1) - at(w, x, y + 1), 105);
    }
  }
  const tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

async function decodeUrlBitmap(url: string): Promise<ImageBitmap> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch ${url}`);
  const blob = await resp.blob();
  return createImageBitmap(blob);
}

async function decodeReliefTexture(url: string): Promise<THREE.DataTexture> {
  const im = await decodeUrlBitmap(url);
  try {
    const S = im.width / 2;
    let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(S * 2, S * 2);
      ctx = c.getContext('2d', { willReadFrequently: true });
    } else {
      const c = document.createElement('canvas');
      c.width = S * 2;
      c.height = S * 2;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) throw new Error('2D context unavailable');
    ctx.drawImage(im, 0, 0);
    const out = new Uint8Array(S * S * 4);
    for (let e = 0; e < 4; e++) {
      const d = ctx.getImageData((e & 1) * S, (e >> 1) * S, S, S).data;
      for (let i = 0; i < S * S; i++) out[i * 4 + e] = d[i * 4];
    }
    const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  } finally {
    im.close();
  }
}

function buildGripHandGeometry(f: HeroGripJson, mirrorLeft: boolean): THREE.BufferGeometry {
  const n = f.v;
  const pBuf = fromBase64(f.pos);
  const nBuf = fromBase64(f.nrm);
  const uBuf = fromBase64(f.uv);
  const tBuf = fromBase64(f.thin);
  const iBuf = fromBase64(f.ix);
  const p = new Int16Array(pBuf.buffer, pBuf.byteOffset, pBuf.byteLength / 2);
  const m = new Int8Array(nBuf.buffer, nBuf.byteOffset, nBuf.byteLength);
  const u = new Uint16Array(uBuf.buffer, uBuf.byteOffset, uBuf.byteLength / 2);
  const ix = new Uint16Array(iBuf.buffer, iBuf.byteOffset, iBuf.byteLength / 2);

  const s = mirrorLeft ? -1 : 1;
  const P = new Float32Array(n * 3);
  const N = new Int8Array(n * 3);
  const W = new Uint16Array(n * 2);
  const T = new Uint8Array(n);
  const I = new Uint16Array(ix.length);

  for (let i = 0; i < n; i++) {
    P[i * 3] = (p[i * 3] / 1e5) * s;
    P[i * 3 + 1] = p[i * 3 + 1] / 1e5;
    P[i * 3 + 2] = p[i * 3 + 2] / 1e5;
    N[i * 3] = m[i * 3] * s;
    N[i * 3 + 1] = m[i * 3 + 1];
    N[i * 3 + 2] = m[i * 3 + 2];
    W[i * 2] = u[i * 2];
    W[i * 2 + 1] = u[i * 2 + 1];
    T[i] = tBuf[i];
  }
  for (let i = 0; i < ix.length; i += 3) {
    I[i] = ix[i];
    I[i + 1] = ix[i + (mirrorLeft ? 2 : 1)];
    I[i + 2] = ix[i + (mirrorLeft ? 1 : 2)];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(W, 2, true));
  g.setAttribute('thin', new THREE.BufferAttribute(T, 1, true));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  return g;
}

const HAND_EYE_USED =
  'directLight.color = mix(directLight.color, vec3(dot(directLight.color, vec3(.33, .52, .15))) * vec3(1.07, .99, .92), .58); ';
const HAND_FLESH =
  '{ float wl = dot(geometryNormal, directLight.direction); reflectedLight.directDiffuse += directLight.color * max(vec3(0.), (wl + vec3(.34, .17, .12)) / (1. + vec3(.34, .17, .12)) - dotNL) * vec3(.86, .66, .58) * BRDF_Lambert(material.diffuseColor); float thru = vThin * (pow(clamp(dot(geometryViewDir, -normalize(directLight.direction + geometryNormal * .35)), 0., 1.), 3.) * .8 + .3 * clamp(-wl, 0., 1.)); reflectedLight.directDiffuse += directLight.color * thru * vec3(.62, .13, .055) * RECIPROCAL_PI; }';
const HAND_OCCLUDE =
  '{ float occ = hN.b; vec3 a = 2.0404 * material.diffuseColor - .3324, b = -4.7951 * material.diffuseColor + .6417, c = 2.7552 * material.diffuseColor + .6903; reflectedLight.indirectDiffuse *= max(vec3(occ), ((occ * a + b) * occ + c) * occ); reflectedLight.directDiffuse *= mix(1., occ, .45); float so = clamp(pow(max(dot(normal, normalize(vViewPosition)), 0.) + occ, exp2(-16. * material.roughness - 1.)) - 1. + occ, 0., 1.); reflectedLight.indirectSpecular *= so * occ; reflectedLight.directSpecular *= mix(1., occ, .7); }';

function createBorisHandSkinMaterial(
  map: THREE.Texture,
  normalMap: THREE.DataTexture,
  fineTex: THREE.DataTexture,
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap });
  m.name = 'bixi-fp-hands';
  m.customProgramCacheKey = () => 'bixi-fp-hands-v1';
  m.onBeforeCompile = (s) => {
    s.uniforms.tFine = { value: fineTex };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float thin; varying float vThin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvThin = thin;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vThin; uniform sampler2D tFine; vec4 hN;',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'hN = texture2D(normalMap, vNormalMapUv); vec4 fi = texture2D(tFine, vMapUv * 26.) - .5; hN.xy = (hN.xy - .5) * 1.45 + .5 + fi.rg * .2; hN.b = pow(hN.b, 1.35); diffuseColor.rgb = max(vec3(0.), mix(vec3(.655, .392, .27), diffuseColor.rgb, 1.35)) * mix(vec3(.74, .5, .44), vec3(1.), smoothstep(.25, .95, hN.b)); float roughnessFactor = clamp(hN.a * .86 + (fi.r + fi.g) * .15, .05, 1.);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        'vec3 mapN = vec3(hN.xy * 2. - 1., 0.); mapN.z = sqrt(max(.02, 1. - dot(mapN.xy, mapN.xy))); normal = normalize(tbn * mapN);',
      )
      .replace('#include <aomap_fragment>', HAND_OCCLUDE);

    if (CAN_SOFT_LIGHT_PATCH) {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        THREE.ShaderChunk.lights_physical_pars_fragment
          .replace(
            'RE_Direct_Physical( const in IncidentLight directLight',
            'RE_Direct_Physical( in IncidentLight directLight',
          )
          .replace(
            'vec3 irradiance = dotNL * directLight.color;',
            `${HAND_EYE_USED}vec3 irradiance = dotNL * directLight.color; ${HAND_FLESH}`,
          ),
      );
    }
  };
  return m;
}

// ============================================================================
// Procedural BIXI Textures & Glossy Black Sculpted Guitar
// ============================================================================

function createBixiBadgeTexture(isEbike: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = isEbike ? '#0077ed' : '#d92d38';
  ctx.fillRect(0, 0, 256, 96);

  const grad = ctx.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, 'rgba(255,255,255,0.18)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 96);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 50px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEbike ? 'BIXI ⚡' : 'BIXI', 128, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createShifterWindowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 56);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 22px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1   2   3', 64, 34);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(61, 8, 6, 14);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEbikeConsoleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 160, 96);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 152, 88);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#34d399';
    ctx.fillRect(22 + i * 30, 32, 22, 32);
  }
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('E-BIXI', 80, 20);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMotoDashTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0d1016';
  ctx.fillRect(0, 0, 256, 128);

  const drawDial = (cx: number, cy: number, r: number, label: string, accent: string, needleAngle: number) => {
    ctx.fillStyle = '#141923';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Crisp radial ticks
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.78 + (i / 8) * Math.PI * 1.44;
      ctx.strokeStyle = i >= 7 ? '#ef4444' : '#cbd5e1';
      ctx.lineWidth = i % 2 === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
      ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      ctx.stroke();
    }

    // Center accent glow arc
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 18, Math.PI * 0.78, Math.PI * 1.85);
    ctx.stroke();

    // Crisp crimson dial needle
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needleAngle) * (r - 13), cy + Math.sin(needleAngle) * (r - 13));
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + r * 0.56);
  };

  drawDial(66, 66, 52, 'KM/H', '#38bdf8', Math.PI * 1.32);
  drawDial(190, 66, 52, 'RPM', '#f59e0b', Math.PI * 1.16);

  // Center neutral / MTL pill badge
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(114, 46, 28, 36);
  ctx.fillStyle = '#22c55e';
  ctx.font = '800 13px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MTL', 128, 69);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMotoPlateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 96);
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 152, 88);

  ctx.fillStyle = '#1d4ed8';
  ctx.font = '800 16px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('QUÉBEC', 80, 24);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 32px -apple-system, sans-serif';
  ctx.fillText('MTL 80', 80, 62);

  ctx.fillStyle = '#1d4ed8';
  ctx.font = '700 11px -apple-system, sans-serif';
  ctx.fillText('Je me souviens', 80, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDiscRotorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size * 0.5;

  const rad = ctx.createRadialGradient(c, c, 12, c, c, 62);
  rad.addColorStop(0.0, '#475569');
  rad.addColorStop(0.42, '#64748b');
  rad.addColorStop(0.48, '#cbd5e1');
  rad.addColorStop(0.75, '#e2e8f0');
  rad.addColorStop(1.0, '#94a3b8');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(30, 41, 59, 0.16)';
  ctx.lineWidth = 1.5;
  for (const r of [36, 44, 52, 58]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#1e242d';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * 49, c + Math.sin(a) * 49, 3.2, 0, Math.PI * 2);
    ctx.fill();

    const a2 = a + Math.PI / 12;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a2) * 41, c + Math.sin(a2) * 41, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#181c24';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * 23, c + Math.sin(a) * 23, 5.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRibbedCuffTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const rc = document.createElement('canvas');
  rc.width = 128;
  rc.height = 64;
  const rctx = rc.getContext('2d');
  if (!rctx) return null;
  rctx.fillStyle = '#14171c';
  rctx.fillRect(0, 0, 128, 64);
  for (let x = 0; x < 128; x += 6) {
    rctx.fillStyle = '#20242d';
    rctx.fillRect(x, 0, 3, 64);
  }
  const tex = new THREE.CanvasTexture(rc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createGuitarArchNormalTexture(): THREE.DataTexture {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1; // -1 (lower bout) .. +1 (upper bout)
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1; // -1 (left) .. +1 (right)
      // Subtle archtop soundboard crown (±24° across bout) + ultra-fine vertical spruce grain
      const grain = (hash2(x * 3, y >> 2) - 0.5) * 0.025;
      const gx = clamp(nx * 0.44 + grain, -0.65, 0.65);
      const gy = clamp(ny * 0.38, -0.65, 0.65);
      const gz = Math.sqrt(Math.max(0.15, 1 - gx * gx - gy * gy));
      const o = (y * S + x) * 4;
      data[o] = Math.round((gx * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((gy * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((gz * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the rider's signature glossy black acoustic-electric guitar + realistic diagonal strap
 * in MakeHuman `chest` bone rest coordinates so attaching it to bone 3 keeps it flush against
 * his black turtleneck back with zero clipping while breathing, pedaling, and leaning.
 */
function buildRealisticBlackGuitar(ownedTextures: THREE.Texture[]): THREE.Group {
  const chestRig = new THREE.Group();
  chestRig.name = 'rider-guitar-chest-anchor';

  // Gently crowned archtop normal map breaks up flat-plane directional sun blowout into a tight,
  // realistic curved glossy clearcoat highlight while keeping the guitar body rich piano-black
  const archNormalTex = createGuitarArchNormalTexture();
  ownedTextures.push(archNormalTex);

  const lacquerMat = new THREE.MeshPhysicalMaterial({
    color: 0x050608,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
    specularIntensity: 0.35,
    envMapIntensity: 0.55,
    normalMap: archNormalTex,
    normalScale: new THREE.Vector2(1.0, 1.0),
    clearcoatNormalMap: archNormalTex,
    clearcoatNormalScale: new THREE.Vector2(1.0, 1.0),
  });
  const bindingMat = new THREE.MeshStandardMaterial({
    color: 0xe9e1d2,
    roughness: 0.36,
    metalness: 0.05,
  });
  const pickguardMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1513,
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 0.8,
  });
  const fretboardMat = new THREE.MeshStandardMaterial({
    color: 0x261d17,
    roughness: 0.58,
    metalness: 0.04,
  });
  const mahoganyMat = new THREE.MeshPhysicalMaterial({
    color: 0x161210,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.65,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecf2,
    roughness: 0.16,
    metalness: 0.94,
  });
  const bronzeStringMat = new THREE.MeshStandardMaterial({
    color: 0xdcc7a1,
    roughness: 0.24,
    metalness: 0.92,
  });
  const pearlMat = new THREE.MeshStandardMaterial({
    color: 0xf4f0e8,
    roughness: 0.2,
    metalness: 0.28,
  });
  const cavityMat = new THREE.MeshStandardMaterial({
    color: 0x040406,
    roughness: 0.95,
  });
  const strapWebMat = new THREE.MeshStandardMaterial({
    color: 0x23252c,
    roughness: 0.86,
    metalness: 0.06,
  });
  const leatherTabMat = new THREE.MeshStandardMaterial({
    color: 0x141315,
    roughness: 0.52,
    metalness: 0.1,
  });

  // Guitar local group positioned flush behind mtl_rider's back (back surface z ≈ +0.091)
  // Slung diagonally across his back: lower bout lower-left, headstock rising over right shoulder
  const guitar = new THREE.Group();
  guitar.name = 'rider-black-guitar';
  guitar.position.set(0.005, 1.29, 0.122);
  guitar.rotation.set(-0.02, 0.02, -0.52);

  // 1. True sculpted figure-8 acoustic dreadnought silhouette via mirrored Bezier contour
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(0, -0.245);
  // Right half: lower bout -> narrow waist -> upper bout -> neck heel
  bodyShape.bezierCurveTo(0.115, -0.245, 0.188, -0.195, 0.188, -0.105);
  bodyShape.bezierCurveTo(0.188, -0.025, 0.125, 0.008, 0.116, 0.048);
  bodyShape.bezierCurveTo(0.108, 0.088, 0.145, 0.125, 0.142, 0.172);
  bodyShape.bezierCurveTo(0.138, 0.222, 0.072, 0.244, 0, 0.244);
  // Left half (symmetric mirror)
  bodyShape.bezierCurveTo(-0.072, 0.244, -0.138, 0.222, -0.142, 0.172);
  bodyShape.bezierCurveTo(-0.145, 0.125, -0.108, 0.088, -0.116, 0.048);
  bodyShape.bezierCurveTo(-0.125, 0.008, -0.188, -0.025, -0.188, -0.105);
  bodyShape.bezierCurveTo(-0.188, -0.195, -0.115, -0.245, 0, -0.245);

  const bodyDepth = 0.074;
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: bodyDepth,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 3,
    curveSegments: 22,
  });
  bodyGeo.translate(0, 0, -bodyDepth * 0.5);
  // Normalize soundboard UVs cleanly to [0, 1] x [0, 1] so the archtop normal map crowns the body evenly
  const bPos = bodyGeo.attributes.position;
  const bUv = bodyGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    const px = bPos.getX(i);
    const py = bPos.getY(i);
    bUv.setXY(i, clamp((px + 0.195) / 0.39, 0, 1), clamp((py + 0.252) / 0.504, 0, 1));
  }
  bUv.needsUpdate = true;
  const bodyMesh = new THREE.Mesh(bodyGeo, lacquerMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  guitar.add(bodyMesh);

  // Subtle ivory body binding edge hugging front (+Z) and back (-Z) soundboard rims
  const rimPts = bodyShape.getSpacedPoints(72);
  const frontBindingPts = rimPts.map((pt) => new THREE.Vector3(pt.x, pt.y, bodyDepth * 0.5 + 0.005));
  const bindingCurve = new THREE.CatmullRomCurve3(frontBindingPts, true);
  const frontBinding = new THREE.Mesh(
    new THREE.TubeGeometry(bindingCurve, 72, 0.0032, 5, true),
    bindingMat,
  );
  guitar.add(frontBinding);

  const topZ = bodyDepth * 0.5 + 0.0075;

  // 2. Teardrop pickguard right beside the soundhole
  const pgShape = new THREE.Shape();
  pgShape.moveTo(0.042, 0.068);
  pgShape.bezierCurveTo(0.088, 0.052, 0.128, -0.015, 0.115, -0.072);
  pgShape.bezierCurveTo(0.102, -0.112, 0.056, -0.098, 0.048, -0.055);
  pgShape.bezierCurveTo(0.042, -0.022, 0.055, 0.022, 0.042, 0.068);
  const pickguard = new THREE.Mesh(new THREE.ShapeGeometry(pgShape, 14), pickguardMat);
  pickguard.position.set(0, 0, topZ + 0.0012);
  guitar.add(pickguard);

  // 3. Recessed soundhole + multi-ring pearl/chrome rosette (facing backward +Z for chase/orbit view!)
  const soundhole = new THREE.Mesh(new THREE.CircleGeometry(0.048, 24), cavityMat);
  soundhole.position.set(0, 0.068, topZ + 0.0014);
  const rosetteInner = new THREE.Mesh(new THREE.TorusGeometry(0.051, 0.0022, 6, 28), chromeMat);
  rosetteInner.position.set(0, 0.068, topZ + 0.0016);
  const rosetteOuter = new THREE.Mesh(new THREE.TorusGeometry(0.057, 0.0028, 6, 28), pearlMat);
  rosetteOuter.position.set(0, 0.068, topZ + 0.0016);
  guitar.add(soundhole, rosetteInner, rosetteOuter);

  // 4. Sculpted ebony/rosewood bridge, compensated ivory saddle, and 6 pearl bridge pins
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.032, 0.012), fretboardMat);
  bridge.position.set(0, -0.095, topZ + 0.004);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.0045, 0.014), pearlMat);
  saddle.position.set(0, -0.088, topZ + 0.006);
  saddle.rotation.z = -0.035;
  guitar.add(bridge, saddle);

  const pinGeo = new THREE.SphereGeometry(0.0028, 6, 6);
  for (let i = 0; i < 6; i++) {
    const sx = -0.025 + i * 0.01;
    const pin = new THREE.Mesh(pinGeo, pearlMat);
    pin.position.set(sx, -0.102, topZ + 0.0105);
    guitar.add(pin);
  }

  // 5. Mahogany neck + tapered rosewood fretboard + 14 silver fret wires + pearl dot inlays
  const neckHeel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.058, 10), mahoganyMat);
  neckHeel.rotation.x = Math.PI / 2;
  neckHeel.position.set(0, 0.246, 0.006);
  guitar.add(neckHeel);

  const neckBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.43, 6, 10), mahoganyMat);
  neckBack.scale.set(1.18, 1, 0.72);
  neckBack.position.set(0, 0.455, topZ - 0.014);
  neckBack.castShadow = true;
  guitar.add(neckBack);

  // Tapered fretboard extending cleanly over upper bout to soundhole edge
  const fbShape = new THREE.Shape();
  fbShape.moveTo(-0.027, 0.125);
  fbShape.lineTo(0.027, 0.125);
  fbShape.lineTo(0.021, 0.675);
  fbShape.lineTo(-0.021, 0.675);
  fbShape.closePath();
  const fbGeo = new THREE.ExtrudeGeometry(fbShape, { depth: 0.0065, bevelEnabled: false });
  const fretboard = new THREE.Mesh(fbGeo, fretboardMat);
  fretboard.position.set(0, 0, topZ - 0.001);
  fretboard.castShadow = true;
  guitar.add(fretboard);

  // Ivory nut at top of fretboard
  const nut = new THREE.Mesh(new THREE.BoxGeometry(0.043, 0.006, 0.009), pearlMat);
  nut.position.set(0, 0.676, topZ + 0.004);
  guitar.add(nut);

  // 14 crisp metallic fret wires + mother-of-pearl dot position markers (3, 5, 7, 9, 12)
  const fretDotIndices = new Set([2, 4, 6, 8, 11]);
  const inlayGeo = new THREE.CircleGeometry(0.0032, 8);
  for (let f = 1; f <= 14; f++) {
    // Authentic logarithmic fret spacing along scale length
    const frac = 1 - Math.pow(2, -f / 12);
    const fy = 0.675 - frac * 0.765;
    if (fy < 0.135) break;
    const tW = clamp((fy - 0.125) / (0.675 - 0.125), 0, 1);
    const fretW = mix(0.052, 0.041, tW);
    const fretWire = new THREE.Mesh(new THREE.BoxGeometry(fretW, 0.0022, 0.0026), chromeMat);
    fretWire.position.set(0, fy, topZ + 0.0062);
    guitar.add(fretWire);

    if (fretDotIndices.has(f - 1)) {
      const prevFrac = 1 - Math.pow(2, -(f - 1) / 12);
      const midY = 0.675 - ((frac + prevFrac) * 0.5) * 0.765;
      if (f - 1 === 11) {
        for (const dx of [-0.011, 0.011]) {
          const dot = new THREE.Mesh(inlayGeo, pearlMat);
          dot.position.set(dx, midY, topZ + 0.0065);
          guitar.add(dot);
        }
      } else {
        const dot = new THREE.Mesh(inlayGeo, pearlMat);
        dot.position.set(0, midY, topZ + 0.0065);
        guitar.add(dot);
      }
    }
  }

  // 6. Angled glossy black headstock + 6 chrome tuning posts & butterfly keys (3 per side)
  const headstockGroup = new THREE.Group();
  headstockGroup.position.set(0, 0.676, topZ - 0.003);
  headstockGroup.rotation.x = -0.18; // classic 10° tilt back

  const hsShape = new THREE.Shape();
  hsShape.moveTo(-0.022, 0);
  hsShape.lineTo(0.022, 0);
  hsShape.lineTo(0.036, 0.026);
  hsShape.lineTo(0.038, 0.136);
  hsShape.lineTo(0.026, 0.146);
  hsShape.lineTo(-0.026, 0.146);
  hsShape.lineTo(-0.038, 0.136);
  hsShape.lineTo(-0.036, 0.026);
  hsShape.closePath();
  const hsGeo = new THREE.ExtrudeGeometry(hsShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  hsGeo.translate(0, 0, -0.012);
  const hsMesh = new THREE.Mesh(hsGeo, lacquerMat);
  hsMesh.castShadow = true;
  headstockGroup.add(hsMesh);

  // Subtle gold/pearl headstock brand emblem line
  const logoBar = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.006, 0.002), pearlMat);
  logoBar.position.set(0, 0.125, 0.0045);
  headstockGroup.add(logoBar);

  const postGeo = new THREE.CylinderGeometry(0.0034, 0.0034, 0.018, 8);
  postGeo.rotateX(Math.PI / 2);
  const shaftGeo = new THREE.CylinderGeometry(0.0024, 0.0024, 0.022, 6);
  shaftGeo.rotateZ(Math.PI / 2);
  const keyGeo = new THREE.BoxGeometry(0.014, 0.014, 0.005);

  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const py = 0.038 + k * 0.036;
      const post = new THREE.Mesh(postGeo, chromeMat);
      post.position.set(side * 0.02, py, 0.008);
      const shaft = new THREE.Mesh(shaftGeo, chromeMat);
      shaft.position.set(side * 0.044, py, -0.004);
      const key = new THREE.Mesh(keyGeo, chromeMat);
      key.position.set(side * 0.056, py, -0.004);
      key.rotation.x = 0.25 * (k - 1);
      headstockGroup.add(post, shaft, key);
    }
  }
  guitar.add(headstockGroup);

  // 7. Six distinct taut steel/bronze guitar strings from bridge saddle -> nut -> tuning posts!
  const stringLen = 0.676 - -0.088;
  const stringMidY = (0.676 + -0.088) * 0.5;
  for (let i = 0; i < 6; i++) {
    const xBridge = -0.025 + i * 0.01;
    const xNut = -0.0175 + i * 0.007;
    const dx = xNut - xBridge;
    const tiltZ = -Math.atan2(dx, stringLen);
    // Bass strings slightly thicker bronze, treble strings bright steel
    const rad = i < 3 ? 0.00125 - i * 0.00012 : 0.00085;
    const sGeo = new THREE.CylinderGeometry(rad, rad, stringLen, 4);
    const sMesh = new THREE.Mesh(sGeo, i < 3 ? bronzeStringMat : chromeMat);
    sMesh.position.set((xBridge + xNut) * 0.5, stringMidY, topZ + 0.0095);
    sMesh.rotation.z = tiltZ;
    guitar.add(sMesh);
  }

  // Chrome strap buttons at bottom tailblock & upper neck heel
  const btnGeo = new THREE.CylinderGeometry(0.006, 0.005, 0.012, 8);
  const bottomBtn = new THREE.Mesh(btnGeo, chromeMat);
  bottomBtn.position.set(0, -0.252, 0);
  const heelBtn = new THREE.Mesh(btnGeo, chromeMat);
  heelBtn.rotation.z = Math.PI / 2;
  heelBtn.position.set(0.032, 0.242, -0.008);
  guitar.add(bottomBtn, heelBtn);

  chestRig.add(guitar);

  // 8. Realistic diagonal guitar strap in `chest` rest-pose coordinates wrapping tightly
  //    from lower bout strap button, across the black turtleneck chest, over right shoulder,
  //    and down to the neck heel strap pin!
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.115, 1.085, 0.116), // lower bout strap pin (back-left)
    new THREE.Vector3(-0.148, 1.155, 0.032), // snug against left rib
    new THREE.Vector3(-0.136, 1.235, -0.098), // lower-left front chest
    new THREE.Vector3(-0.055, 1.345, -0.148), // diagonal across front black turtleneck
    new THREE.Vector3(0.048, 1.442, -0.118), // upper-right collarbone
    new THREE.Vector3(0.108, 1.502, -0.018), // cresting smoothly over right shoulder
    new THREE.Vector3(0.118, 1.472, 0.072), // upper-right back
    new THREE.Vector3(0.118, 1.425, 0.118), // upper neck heel strap pin
  ]);
  const strapGeo = new THREE.TubeGeometry(strapCurve, 36, 0.0135, 6, false);
  const strapMesh = new THREE.Mesh(strapGeo, strapWebMat);
  strapMesh.castShadow = true;
  chestRig.add(strapMesh);

  // Leather end-tabs & subtle chrome adjuster buckle on the front chest strap
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.022, 0.011), chromeMat);
  buckle.position.set(-0.042, 1.358, -0.151);
  buckle.rotation.set(0.15, 0.2, -0.78);
  const endTab = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.044, 0.01), leatherTabMat);
  endTab.position.set(-0.112, 1.09, 0.12);
  endTab.rotation.set(0.1, 0.3, -0.5);
  chestRig.add(buckle, endTab);

  chestRig.matrixAutoUpdate = false;
  return chestRig;
}

// ============================================================================
// BixiBikeRig: Authentic Montréal BIXI / E-BIXI + MakeHuman Rider + Guitar
// ============================================================================

interface StaticBikePartSpec {
  geo: THREE.BufferGeometry;
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

function mergeStaticBikeParts(parts: StaticBikePartSpec[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: THREE.BufferGeometry[] = [];
  const toDispose = new Set<THREE.BufferGeometry>();
  const mat4 = new THREE.Matrix4();
  const posV = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scaleV = new THREE.Vector3();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    toDispose.add(p.geo);
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.pos || p.rot || p.scale) {
      posV.set(p.pos?.[0] ?? 0, p.pos?.[1] ?? 0, p.pos?.[2] ?? 0);
      euler.set(p.rot?.[0] ?? 0, p.rot?.[1] ?? 0, p.rot?.[2] ?? 0);
      quat.setFromEuler(euler);
      scaleV.set(p.scale?.[0] ?? 1, p.scale?.[1] ?? 1, p.scale?.[2] ?? 1);
      mat4.compose(posV, quat, scaleV);
      g.applyMatrix4(mat4);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    prepared.push(g);
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const g = prepared[i];
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const normAttr = g.attributes.normal as THREE.BufferAttribute;
    const uvAttr = g.attributes.uv as THREE.BufferAttribute | undefined;
    posArr.set(posAttr.array as Float32Array, offset * 3);
    normArr.set(normAttr.array as Float32Array, offset * 3);
    if (uvAttr) {
      uvArr.set(uvAttr.array as Float32Array, offset * 2);
    }
    offset += posAttr.count;
    g.dispose();
  }
  for (const src of toDispose) src.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  merged.computeBoundingSphere();
  return merged;
}

const RIDER_MODEL_URL = './data/vendor/people/mtl_rider.json';
const HERO_GRIP_BASE_URL = './data/boris/rider';
const WHEEL_RADIUS_M = 0.335;
const MOTO_WHEEL_ROLL_RADIUS = 0.371;
/** Gear ratio ~2.06 wheel revs per crank rev (authentic 3-speed BIXI 2nd gear: ~75 RPM at 20 km/h). */
const CRANK_METERS_PER_RAD = 0.69;

const tmpRiderCol = new THREE.Color();

function writeSingleSlotLinear(
  out: Float32Array,
  slotIndex: number,
  hex: number,
  rough: number,
  scale = 1,
): void {
  tmpRiderCol.setHex(hex);
  const base = (MH_PAL_START + slotIndex) * 4;
  out[base] = Math.min(0.95, tmpRiderCol.r * scale);
  out[base + 1] = Math.min(0.95, tmpRiderCol.g * scale);
  out[base + 2] = Math.min(0.95, tmpRiderCol.b * scale);
  out[base + 3] = rough;
}

/**
 * Authentic sculpted 3D Montréal BIXI bicycle + MakeHuman-baked musician cyclist:
 *  - Classic BIXI: Anodized Midnight Grey hydroformed boomerang aluminum frame + clearcoat + crimson red accents & red bell
 *  - Electric BIXI (E): Vibrant Electric Blue clearcoated frame + illuminated 4-LED battery cockpit display
 *  - Authentic frame-mounted open tubular front cargo rack with crossed bungee cords & convex-lens LED headlamps
 *  - Swept cruiser handlebars with ribbed grips, squeeze brake levers, curved cables, rotary bell & 3-speed grip shifter
 *  - 12 radial wire spokes & metallic disc brake rotors on both wheels, rear skirt guard, chainguard, level spinning pedals
 *  - Realistic adult MakeHuman rider (`mtl_rider.json`, 1024px atlas, 12k tris) in black turtleneck sweater & dark trousers
 *    with boris-bikes seated cycling IK, cadence-locked pedals, steered hand grip, and glossy black guitar slung across back
 *  - First-person sculpted gripping hands (boris-bikes `hero-grip` MIT) in Handlebars mode with zero camera clipping
 */
export class BixiBikeRig {
  readonly root = new THREE.Group();
  readonly bodyLeanGroup = new THREE.Group();
  readonly frontAssembly = new THREE.Group();
  readonly frontWheel = new THREE.Group();
  readonly rearWheel = new THREE.Group();
  readonly crankAssembly = new THREE.Group();
  readonly leftBrakeLever = new THREE.Group();
  readonly rightBrakeLever = new THREE.Group();
  readonly bellRingMesh: THREE.Mesh;
  readonly ebikeConsole: THREE.Mesh;
  readonly riderGroup = new THREE.Group();

  readonly frameMat: THREE.MeshPhysicalMaterial;
  readonly accentMat: THREE.MeshStandardMaterial;
  readonly bungeeMat: THREE.MeshStandardMaterial;
  readonly badgeMat: THREE.MeshStandardMaterial;

  private readonly bixiBodyGroup = new THREE.Group();
  private readonly bixiFrontGroup = new THREE.Group();
  private readonly motoBodyGroup = new THREE.Group();
  private readonly motoFrontGroup = new THREE.Group();
  private readonly motoFrontWheel = new THREE.Group();
  private readonly motoRearWheel = new THREE.Group();
  private readonly motoLeftLever = new THREE.Group();
  private readonly motoRightLever = new THREE.Group();
  private readonly motoTaillightMat: THREE.MeshStandardMaterial;
  private shadowPlane: THREE.Mesh | null = null;
  private vehicleMode: VehicleMode = 'classic';
  private motoWheelAngle = 0;

  private readonly leftPedalPivot = new THREE.Group();
  private readonly rightPedalPivot = new THREE.Group();
  private readonly firstPersonHandsGroup = new THREE.Group();
  private readonly firstPersonSleevesGroup = new THREE.Group();
  private readonly guitarChestAnchor: THREE.Group;

  private readonly classicBadgeTex: THREE.CanvasTexture | null;
  private readonly ebikeBadgeTex: THREE.CanvasTexture | null;
  private readonly ownedTextures: THREE.Texture[] = [];

  // MakeHuman GPU-skinned player rider state (single row in 103x1 RGBA32F texture)
  private readonly riderBoneData = new Float32Array(MH_TEX_WIDTH * 4);
  private readonly riderBonesTex: THREE.DataTexture;
  private readonly riderWeaveTex: THREE.DataTexture | null = null;
  private riderAsset: MakeHumanBodyAsset | null = null;
  private riderMesh: THREE.Mesh | null = null;
  private riderDepthMat: THREE.MeshDepthMaterial | null = null;
  private riderReady = false;
  private riderVisibleRequested = false;

  // First-person sculpted hands & dynamically shoulder-anchored ribbed sleeves
  private fpHandsLoaded = false;
  private camNearCockpit = false;
  private fpLeftSleeve: THREE.Mesh | null = null;
  private fpRightSleeve: THREE.Mesh | null = null;
  private readonly fpLeftWristLocal = new THREE.Vector3();
  private readonly fpRightWristLocal = new THREE.Vector3();

  // Reusable zero-allocation scratch state
  private readonly _chestMatrix = new THREE.Matrix4();
  private readonly _camWorldPos = new THREE.Vector3();
  private readonly _barWorldPos = new THREE.Vector3();
  private readonly _fpWristBike = new THREE.Vector3();
  private readonly _fpShoulderBike = new THREE.Vector3();
  private readonly _fpArmDir = new THREE.Vector3();
  private readonly _upAxis = new THREE.Vector3(0, 1, 0);
  private lastSteerAngle = 0;
  private wheelAngle = 0;
  private elapsedSec = 0;
  private bellJiggle = 0;
  private brakePull = 0;
  private footDownBlend = 0;
  private effortSmoothed = 0;
  private disposed = false;

  constructor() {
    this.root.add(this.bodyLeanGroup);

    this.riderBonesTex = new THREE.DataTexture(
      this.riderBoneData,
      MH_TEX_WIDTH,
      1,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.riderBonesTex.minFilter = THREE.NearestFilter;
    this.riderBonesTex.magFilter = THREE.NearestFilter;
    this.riderBonesTex.generateMipmaps = false;
    this.riderBonesTex.flipY = false;
    this.riderBonesTex.needsUpdate = true;

    // 1. Soft elliptical ground contact shadow right under the tires
    if (typeof document !== 'undefined') {
      const shadowCanvas = document.createElement('canvas');
      shadowCanvas.width = 128;
      shadowCanvas.height = 128;
      const sctx = shadowCanvas.getContext('2d');
      if (sctx) {
        const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 58);
        grad.addColorStop(0, 'rgba(10, 15, 24, 0.52)');
        grad.addColorStop(0.55, 'rgba(10, 15, 24, 0.24)');
        grad.addColorStop(1, 'rgba(10, 15, 24, 0)');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 128, 128);
        const shadowTex = new THREE.CanvasTexture(shadowCanvas);
        this.ownedTextures.push(shadowTex);
        const shadowPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(1.05, 2.2),
          new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
        );
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.set(0, 0.045, 0.04);
        this.shadowPlane = shadowPlane;
        this.root.add(shadowPlane);
      }
    }

    this.bixiBodyGroup.name = 'bixi-body-group';
    this.motoBodyGroup.name = 'moto-body-group';
    this.motoBodyGroup.visible = false;
    this.bodyLeanGroup.add(this.bixiBodyGroup, this.motoBodyGroup);

    // 2. Authentic Montréal BIXI PBR Materials (brushed-metal micro-scratches & clearcoat wear, zero transmission!)
    this.frameMat = applyBrushedMetalWearPBR(
      new THREE.MeshPhysicalMaterial({
        color: 0x4b5563,
        metalness: 0.34,
        roughness: 0.3,
        clearcoat: 0.72,
        clearcoatRoughness: 0.18,
      }),
      { brushAmount: 0.22, scratchAmount: 0.18, clearcoatWear: 0.18, bumpStrength: 0.0 },
    );
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0xd92d38, // BIXI signature crimson red (switches to electric cyan-blue on E-Bike)
      roughness: 0.3,
      metalness: 0.28,
    });
    this.bungeeMat = new THREE.MeshStandardMaterial({
      color: 0xd92d38,
      roughness: 0.72,
      metalness: 0.05,
    });

    const satinAlloyMat = applyBrushedMetalWearPBR(
      new THREE.MeshStandardMaterial({
        color: 0xcbd2da,
        roughness: 0.24,
        metalness: 0.85,
      }),
      { brushAmount: 0.28, scratchAmount: 0.16, clearcoatWear: 0.12, bumpStrength: 0.0 },
    );
    const stainlessSpokeMat = new THREE.MeshStandardMaterial({
      color: 0xdde3ea,
      roughness: 0.18,
      metalness: 0.92,
    });
    const rotorTex = createDiscRotorTexture();
    if (rotorTex) this.ownedTextures.push(rotorTex);
    const discRotorMat = new THREE.MeshStandardMaterial({
      map: rotorTex ?? undefined,
      color: 0xdde4ec,
      roughness: 0.22,
      metalness: 0.92,
    });
    const darkAnodizedMat = applyBrushedMetalWearPBR(
      new THREE.MeshStandardMaterial({
        color: 0x22262e,
        roughness: 0.4,
        metalness: 0.58,
      }),
      { brushAmount: 0.18, scratchAmount: 0.12, clearcoatWear: 0.12, bumpStrength: 0.0 },
    );
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x15181e,
      roughness: 0.46,
      metalness: 0.16,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x191c21,
      roughness: 0.88,
      metalness: 0.04,
    });
    const reflectiveMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      emissive: 0x475569,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.4,
    });
    const headlampReflectorMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.92,
    });
    const headlampLedRingMat = new THREE.MeshStandardMaterial({
      color: 0xfff9e6,
      emissive: 0xffe4a0,
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.05,
    });
    const headlampGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0.04,
      transparent: true,
      opacity: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });

    this.classicBadgeTex = createBixiBadgeTexture(false);
    this.ebikeBadgeTex = createBixiBadgeTexture(true);
    if (this.classicBadgeTex) this.ownedTextures.push(this.classicBadgeTex);
    if (this.ebikeBadgeTex) this.ownedTextures.push(this.ebikeBadgeTex);
    this.badgeMat = new THREE.MeshStandardMaterial({
      map: this.classicBadgeTex ?? undefined,
      color: this.classicBadgeTex ? 0xffffff : 0xd92d38,
      roughness: 0.35,
      metalness: 0.2,
    });

    // 3. Detailed BIXI Wheels (deep urban tires + reflective sidewall rings + brushed rim
    //    + 12 instanced radial wire spokes + metallic disc brake rotor)
    const spokeRadius = 0.0022;
    const spokeInnerR = 0.032;
    const spokeOuterR = 0.295;
    const spokeLen = spokeOuterR - spokeInnerR;
    const spokeGeo = new THREE.CylinderGeometry(spokeRadius, spokeRadius, spokeLen, 5);
    const rotorGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.0038, 24);
    rotorGeo.rotateZ(Math.PI / 2);

    const makeWheel = () => {
      const grp = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS_M, 0.036, 12, 32), rubberMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      grp.add(tire);

      const reflectiveRings = new THREE.Mesh(
        mergeStaticBikeParts([
          {
            geo: new THREE.TorusGeometry(0.315, 0.005, 6, 28),
            pos: [-0.029, 0, 0],
            rot: [0, Math.PI / 2, 0],
          },
          {
            geo: new THREE.TorusGeometry(0.315, 0.005, 6, 28),
            pos: [0.029, 0, 0],
            rot: [0, Math.PI / 2, 0],
          },
        ]),
        reflectiveMat,
      );
      grp.add(reflectiveRings);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.296, 0.014, 8, 28), satinAlloyMat);
      rim.rotation.y = Math.PI / 2;
      grp.add(rim);

      const hubAndLock = new THREE.Mesh(
        mergeStaticBikeParts([
          {
            geo: new THREE.CylinderGeometry(0.034, 0.034, 0.1, 12),
            rot: [0, 0, Math.PI / 2],
          },
          {
            geo: new THREE.CylinderGeometry(0.036, 0.036, 0.008, 6),
            pos: [-0.045, 0, 0],
            rot: [0, 0, Math.PI / 2],
          },
        ]),
        darkAnodizedMat,
      );
      grp.add(hubAndLock);

      const spokeCount = 12;
      const spokesInst = new THREE.InstancedMesh(spokeGeo, stainlessSpokeMat, spokeCount);
      const start = new THREE.Vector3();
      const end = new THREE.Vector3();
      const mid = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3(1, 1, 1);
      const mat4 = new THREE.Matrix4();

      for (let i = 0; i < spokeCount; i++) {
        const angle = (i / spokeCount) * Math.PI * 2;
        const flangeX = i % 2 === 0 ? -0.022 : 0.022;
        const sy = Math.cos(angle);
        const sz = Math.sin(angle);
        start.set(flangeX, sy * spokeInnerR, sz * spokeInnerR);
        end.set(0, sy * spokeOuterR, sz * spokeOuterR);
        mid.addVectors(start, end).multiplyScalar(0.5);
        dir.subVectors(end, start);
        const len = dir.length();
        dir.normalize();
        quat.setFromUnitVectors(up, dir);
        scale.set(1, len / spokeLen, 1);
        mat4.compose(mid, quat, scale);
        spokesInst.setMatrixAt(i, mat4);
      }
      spokesInst.instanceMatrix.needsUpdate = true;
      grp.add(spokesInst);

      const rotor = new THREE.Mesh(rotorGeo, discRotorMat);
      rotor.position.set(-0.044, 0, 0);
      grp.add(rotor);

      return grp;
    };

    // Rear wheel
    this.rearWheel = makeWheel();
    this.rearWheel.position.set(0, WHEEL_RADIUS_M, 0.57);
    this.bixiBodyGroup.add(this.rearWheel);

    const taillight = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.072, 0.026), taillightMat);
    taillight.position.set(0, 0.5, 0.945);
    taillight.rotation.x = -0.25;
    this.bixiBodyGroup.add(taillight);

    // 4. Iconic Hydroformed Boomerang Step-Through BIXI Main Frame + Static Rear/Rack Assemblies
    //    Merged by shared material inside `bixiBodyGroup` to minimize draw calls while keeping
    //    cranks, pedals, wheels, steering, bell, brake levers, rider & guitar untouched.
    const mainBoomerang = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.79, -0.42),
      new THREE.Vector3(0, 0.56, -0.18),
      new THREE.Vector3(0, 0.33, 0.14),
      new THREE.Vector3(0, 0.68, 0.31),
    ]);
    const bodyFrameParts: StaticBikePartSpec[] = [
      { geo: new THREE.TubeGeometry(mainBoomerang, 28, 0.044, 12, false) },
      {
        geo: new THREE.CylinderGeometry(0.036, 0.04, 0.25, 12),
        pos: [0, 0.77, -0.43],
        rot: [0.22, 0, 0],
      },
    ];
    for (const side of [-0.068, 0.068]) {
      bodyFrameParts.push(
        {
          geo: new THREE.CylinderGeometry(0.012, 0.014, 0.44, 8),
          pos: [side, 0.5, 0.45],
          rot: [-0.68, 0, 0],
        },
        {
          geo: new THREE.CylinderGeometry(0.013, 0.014, 0.44, 8),
          pos: [side, 0.335, 0.36],
          rot: [Math.PI / 2, 0, 0],
        },
      );
    }
    const mergedBodyFrame = new THREE.Mesh(mergeStaticBikeParts(bodyFrameParts), this.frameMat);
    mergedBodyFrame.castShadow = true;
    this.bixiBodyGroup.add(mergedBodyFrame);

    // Spinning bottom-bracket crankset + counter-rotating level pedals!
    this.crankAssembly.position.set(0, 0.335, 0.14);
    this.bixiBodyGroup.add(this.crankAssembly);
    const crankArmGeo = new THREE.BoxGeometry(0.018, 0.16, 0.026);
    const pedalPlatformGeo = new THREE.BoxGeometry(0.092, 0.022, 0.078);
    const pedalReflectorMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.3,
      metalness: 0.2,
    });
    const pedalReflectorGeo = new THREE.BoxGeometry(0.056, 0.009, 0.004);

    for (const side of [-1, 1] as const) {
      const arm = new THREE.Mesh(crankArmGeo, satinAlloyMat);
      arm.position.set(side * 0.095, side * 0.07, 0);
      const pivot = side === -1 ? this.leftPedalPivot : this.rightPedalPivot;
      pivot.position.set(side * BIXI_CYCLE_GEOM.pedalX, side * BIXI_CYCLE_GEOM.crankRadius, 0);
      const pedal = new THREE.Mesh(pedalPlatformGeo, rubberMat);
      const refFront = new THREE.Mesh(pedalReflectorGeo, pedalReflectorMat);
      refFront.position.set(0, 0, -0.04);
      const refRear = new THREE.Mesh(pedalReflectorGeo, pedalReflectorMat);
      refRear.position.set(0, 0, 0.04);
      pivot.add(pedal, refFront, refRear);
      this.crankAssembly.add(arm, pivot);
    }

    // 5. Saddle, Skirt Guard, Open Tubular Front Cargo Rack, Crossed Bungee Straps & Twin LED Headlamps
    const rackY = 0.88;
    const rackZ = -0.58;
    const saddleY = 0.99;
    const saddleZ = 0.395;

    const rackRimCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-0.165, 0.095, 0.115),
        new THREE.Vector3(-0.175, 0.095, -0.02),
        new THREE.Vector3(-0.155, 0.095, -0.125),
        new THREE.Vector3(0.0, 0.095, -0.14),
        new THREE.Vector3(0.155, 0.095, -0.125),
        new THREE.Vector3(0.175, 0.095, -0.02),
        new THREE.Vector3(0.165, 0.095, 0.115),
        new THREE.Vector3(0.0, 0.088, 0.128),
      ],
      true,
    );

    const bodyDarkParts: StaticBikePartSpec[] = [
      {
        geo: new THREE.BoxGeometry(0.028, 0.046, 0.036),
        pos: [-0.052, 0.39, 0.51],
        rot: [0.55, 0, 0],
      },
      {
        geo: new THREE.TorusGeometry(0.382, 0.026, 8, 22, Math.PI * 1.08),
        pos: [0, WHEEL_RADIUS_M, 0.57],
        rot: [0, Math.PI / 2, -0.05],
      },
      {
        geo: new THREE.CapsuleGeometry(0.055, 0.42, 6, 10),
        pos: [0.088, 0.335, 0.35],
        rot: [Math.PI / 2, 0, 0],
      },
      {
        geo: new THREE.BoxGeometry(0.11, 0.055, 0.18),
        pos: [0, rackY - 0.03, rackZ + 0.12],
      },
      {
        geo: new THREE.TubeGeometry(rackRimCurve, 36, 0.011, 8, true),
        pos: [0, rackY, rackZ],
      },
    ];
    for (const [sx, sz] of [
      [-0.158, -0.108],
      [0.158, -0.108],
      [-0.16, 0.105],
      [0.16, 0.105],
    ]) {
      bodyDarkParts.push({
        geo: new THREE.CylinderGeometry(0.008, 0.008, 0.098, 8),
        pos: [sx, rackY + 0.048, rackZ + sz],
      });
    }

    const bodyAlloyParts: StaticBikePartSpec[] = [
      {
        geo: new THREE.CylinderGeometry(0.02, 0.022, 0.36, 10),
        pos: [0, 0.82, 0.355],
        rot: [-0.24, 0, 0],
      },
      {
        geo: new THREE.TubeGeometry(rackRimCurve, 32, 0.009, 8, true),
        pos: [0, rackY - 0.095, rackZ],
        scale: [0.96, 1, 0.94],
      },
    ];
    for (let i = -2; i <= 2; i++) {
      bodyAlloyParts.push({
        geo: new THREE.BoxGeometry(0.026, 0.008, 0.23),
        pos: [i * 0.062, rackY - 0.002, rackZ - 0.005],
      });
    }

    const reflectorParts: StaticBikePartSpec[] = [];
    const ledParts: StaticBikePartSpec[] = [];
    const glassParts: StaticBikePartSpec[] = [];
    for (const lx of [-0.128, 0.128]) {
      const lampHousingGeo = new THREE.CylinderGeometry(0.021, 0.023, 0.038, 14);
      lampHousingGeo.rotateX(Math.PI / 2);
      bodyDarkParts.push({ geo: lampHousingGeo, pos: [lx, rackY + 0.045, rackZ - 0.136] });

      reflectorParts.push({
        geo: new THREE.CircleGeometry(0.0175, 16),
        pos: [lx, rackY + 0.045, rackZ - 0.151],
        rot: [0, Math.PI, 0],
      });
      ledParts.push(
        {
          geo: new THREE.TorusGeometry(0.0132, 0.0024, 8, 20),
          pos: [lx, rackY + 0.045, rackZ - 0.154],
        },
        {
          geo: new THREE.CircleGeometry(0.0055, 12),
          pos: [lx, rackY + 0.045, rackZ - 0.153],
          rot: [0, Math.PI, 0],
        },
      );
      const lampDomeGeo = new THREE.SphereGeometry(0.019, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
      lampDomeGeo.rotateX(-Math.PI / 2);
      lampDomeGeo.scale(1, 1, 0.55);
      glassParts.push({ geo: lampDomeGeo, pos: [lx, rackY + 0.045, rackZ - 0.154] });
    }

    const mergedBodyDark = new THREE.Mesh(mergeStaticBikeParts(bodyDarkParts), darkAnodizedMat);
    mergedBodyDark.castShadow = true;
    const mergedBodyAlloy = new THREE.Mesh(mergeStaticBikeParts(bodyAlloyParts), satinAlloyMat);
    const mergedSaddle = new THREE.Mesh(
      mergeStaticBikeParts([
        {
          geo: new THREE.SphereGeometry(0.115, 12, 10),
          pos: [0, saddleY, saddleZ + 0.04],
          scale: [1.05, 0.38, 0.85],
        },
        {
          geo: new THREE.CapsuleGeometry(0.036, 0.14, 6, 10),
          pos: [0, saddleY - 0.005, saddleZ - 0.055],
          rot: [Math.PI / 2, 0, 0],
          scale: [1.0, 0.72, 1.0],
        },
      ]),
      rubberMat,
    );

    const bungee1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.155, 0.07, 0.115),
      new THREE.Vector3(0, 0.025, -0.01),
      new THREE.Vector3(0.155, 0.07, -0.12),
    ]);
    const bungee2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.155, 0.07, 0.115),
      new THREE.Vector3(0, 0.028, -0.01),
      new THREE.Vector3(-0.155, 0.07, -0.12),
    ]);
    const mergedBungees = new THREE.Mesh(
      mergeStaticBikeParts([
        { geo: new THREE.TubeGeometry(bungee1, 16, 0.0075, 8, false), pos: [0, rackY, rackZ] },
        { geo: new THREE.TubeGeometry(bungee2, 16, 0.0075, 8, false), pos: [0, rackY, rackZ] },
      ]),
      this.bungeeMat,
    );

    const mergedBadges = new THREE.Mesh(
      mergeStaticBikeParts([
        {
          geo: new THREE.PlaneGeometry(0.42, 0.18),
          pos: [-0.072, 0.52, 0.65],
          rot: [0, -Math.PI / 2, 0],
        },
        {
          geo: new THREE.PlaneGeometry(0.42, 0.18),
          pos: [0.072, 0.52, 0.65],
          rot: [0, Math.PI / 2, 0],
        },
        {
          geo: new THREE.BoxGeometry(0.21, 0.078, 0.016),
          pos: [0, rackY + 0.048, rackZ - 0.142],
        },
      ]),
      this.badgeMat,
    );

    this.bixiBodyGroup.add(
      mergedBodyDark,
      mergedBodyAlloy,
      mergedSaddle,
      mergedBungees,
      mergedBadges,
      new THREE.Mesh(mergeStaticBikeParts(reflectorParts), headlampReflectorMat),
      new THREE.Mesh(mergeStaticBikeParts(ledParts), headlampLedRingMat),
      new THREE.Mesh(mergeStaticBikeParts(glassParts), headlampGlassMat),
    );

    // 6. Front Steering Assembly & Authentic BIXI Cockpit
    this.frontAssembly.position.set(0, 0, BIXI_CYCLE_GEOM.steerPivotZ);
    this.bodyLeanGroup.add(this.frontAssembly);

    this.bixiFrontGroup.name = 'bixi-front-group';
    this.motoFrontGroup.name = 'moto-front-group';
    this.motoFrontGroup.visible = false;
    this.frontAssembly.add(this.bixiFrontGroup, this.motoFrontGroup);

    this.frontWheel = makeWheel();
    this.frontWheel.position.set(0, WHEEL_RADIUS_M, -0.14);
    this.bixiFrontGroup.add(this.frontWheel);

    const mergedFork = new THREE.Mesh(
      mergeStaticBikeParts([
        {
          geo: new THREE.CylinderGeometry(0.016, 0.013, 0.56, 8),
          pos: [-0.062, 0.57, -0.07],
          rot: [0.23, 0, 0],
        },
        {
          geo: new THREE.CylinderGeometry(0.016, 0.013, 0.56, 8),
          pos: [0.062, 0.57, -0.07],
          rot: [0.23, 0, 0],
        },
      ]),
      this.frameMat,
    );
    this.bixiFrontGroup.add(mergedFork);

    const frontDarkParts: StaticBikePartSpec[] = [
      {
        geo: new THREE.BoxGeometry(0.028, 0.046, 0.036),
        pos: [-0.052, 0.375, -0.072],
        rot: [-0.35, 0, 0],
      },
      {
        geo: new THREE.TorusGeometry(0.378, 0.024, 8, 18, Math.PI * 0.72),
        pos: [0, WHEEL_RADIUS_M, -0.14],
        rot: [0, Math.PI / 2, 0.25],
      },
      {
        geo: new THREE.CylinderGeometry(0.022, 0.027, 0.34, 12),
        pos: [0, 0.96, 0.032],
        rot: [0.22, 0, 0],
      },
      // Authentic left-side BIXI bell base
      {
        geo: new THREE.CylinderGeometry(0.025, 0.025, 0.032, 16),
        pos: [-0.212, 1.119, 0.102],
        rot: [0.18, 0.65, Math.PI / 2],
      },
    ];
    for (const [rx, ry, rz, rotY] of [
      [-0.245, 1.114, 0.128, -0.78],
      [-0.344, 1.092, 0.224, -0.78],
      [0.245, 1.114, 0.128, 0.78],
      [0.344, 1.092, 0.224, 0.78],
    ]) {
      frontDarkParts.push({
        geo: new THREE.TorusGeometry(0.0205, 0.0035, 8, 16),
        pos: [rx, ry, rz],
        rot: [0, rotY, 0],
      });
    }
    this.bixiFrontGroup.add(new THREE.Mesh(mergeStaticBikeParts(frontDarkParts), darkAnodizedMat));

    const stemClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.064, 14), darkAnodizedMat);
    stemClamp.rotation.z = Math.PI / 2;
    stemClamp.position.set(0, 1.118, 0.072);
    // Track whether the live camera is actually inside the first-person cockpit (<1.85m from stem clamp)
    // so hands+sleeves render cleanly on BOTH desktop (~1.25m) & mobile (~1.50m) Handlebars views while
    // staying hidden mid-swoop during Behind (~3.8m) -> Handlebars or intro camera transitions.
    stemClamp.onBeforeRender = (_renderer, _scene, camera) => {
      camera.getWorldPosition(this._camWorldPos);
      stemClamp.getWorldPosition(this._barWorldPos);
      const near = this._camWorldPos.distanceToSquared(this._barWorldPos) < 1.85 * 1.85;
      if (near !== this.camNearCockpit) {
        this.camNearCockpit = near;
        this.syncVisibility();
      }
    };
    this.frontAssembly.add(stemClamp);

    const stemCap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 16), this.accentMat);
    stemCap.position.set(0, 1.148, 0.072);
    this.bixiFrontGroup.add(stemCap);

    const consoleTex = createEbikeConsoleTexture();
    if (consoleTex) this.ownedTextures.push(consoleTex);
    const consoleMat = new THREE.MeshStandardMaterial({
      map: consoleTex ?? undefined,
      emissive: 0x10b981,
      emissiveMap: consoleTex ?? undefined,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    });
    this.ebikeConsole = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.055), consoleMat);
    this.ebikeConsole.position.set(0, 1.158, 0.072);
    this.ebikeConsole.rotation.x = 0.32;
    this.ebikeConsole.visible = false;
    this.bixiFrontGroup.add(this.ebikeConsole);

    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.345, 1.092, 0.225),
      new THREE.Vector3(-0.22, 1.12, 0.105),
      new THREE.Vector3(-0.08, 1.122, 0.072),
      new THREE.Vector3(0.0, 1.118, 0.072),
      new THREE.Vector3(0.08, 1.122, 0.072),
      new THREE.Vector3(0.22, 1.12, 0.105),
      new THREE.Vector3(0.345, 1.092, 0.225),
    ]);
    const barMesh = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 40, 0.013, 12, false), satinAlloyMat);
    this.bixiFrontGroup.add(barMesh);

    const leftGripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.348, 1.091, 0.228),
      new THREE.Vector3(-0.295, 1.104, 0.175),
      new THREE.Vector3(-0.242, 1.115, 0.125),
    ]);
    const rightGripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.242, 1.115, 0.125),
      new THREE.Vector3(0.295, 1.104, 0.175),
      new THREE.Vector3(0.348, 1.091, 0.228),
    ]);
    this.bixiFrontGroup.add(
      new THREE.Mesh(
        mergeStaticBikeParts([
          { geo: new THREE.TubeGeometry(leftGripCurve, 14, 0.0195, 12, false) },
          { geo: new THREE.TubeGeometry(rightGripCurve, 14, 0.0195, 12, false) },
          {
            geo: new THREE.CylinderGeometry(0.024, 0.024, 0.038, 14),
            pos: [0.215, 1.118, 0.104],
            rot: [0.18, -0.65, Math.PI / 2],
          },
        ]),
        rubberMat,
      ),
    );

    // Authentic left-side BIXI red-accented rotary twist bell ring
    this.bellRingMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0275, 0.0275, 0.02, 18),
      this.accentMat,
    );
    this.bellRingMesh.position.set(-0.194, 1.12, 0.094);
    this.bellRingMesh.rotation.set(0.18, 0.55, Math.PI / 2);
    this.bixiFrontGroup.add(this.bellRingMesh);

    // Authentic right-side Shimano 3-speed twist shifter gear window (`1 2 3`)
    const shifterTex = createShifterWindowTexture();
    if (shifterTex) this.ownedTextures.push(shifterTex);
    const shifterWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.016, 0.028),
      new THREE.MeshStandardMaterial({ map: shifterTex ?? undefined, roughness: 0.3 }),
    );
    shifterWindow.position.set(0.192, 1.136, 0.092);
    shifterWindow.rotation.set(0.32, -0.35, 0);
    this.bixiFrontGroup.add(shifterWindow);

    const makeBrakeLever = (side: -1 | 1, pivot: THREE.Group, targetParent: THREE.Group, bladeMat: THREE.Material) => {
      pivot.position.set(side * 0.21, 1.106, 0.096);
      pivot.rotation.y = side * -0.58;
      const perch = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.036), darkAnodizedMat);
      pivot.add(perch);
      const bladeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.004, -0.024),
        new THREE.Vector3(side * 0.055, -0.008, -0.038),
        new THREE.Vector3(side * 0.115, -0.012, -0.024),
      ]);
      const blade = new THREE.Mesh(new THREE.TubeGeometry(bladeCurve, 12, 0.0055, 8, false), bladeMat);
      pivot.add(blade);
      targetParent.add(pivot);
    };
    makeBrakeLever(-1, this.leftBrakeLever, this.bixiFrontGroup, satinAlloyMat);
    makeBrakeLever(1, this.rightBrakeLever, this.bixiFrontGroup, satinAlloyMat);

    const leftBrakeCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.186, 1.102, 0.082),
      new THREE.Vector3(-0.132, 1.036, 0.036),
      new THREE.Vector3(-0.072, 0.92, 0.02),
      new THREE.Vector3(-0.034, 0.805, 0.012),
    ]);
    const rightBrakeCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.186, 1.102, 0.082),
      new THREE.Vector3(0.132, 1.036, 0.036),
      new THREE.Vector3(0.072, 0.92, 0.02),
      new THREE.Vector3(0.034, 0.805, 0.012),
    ]);
    const shifterCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.194, 1.124, 0.088),
      new THREE.Vector3(0.146, 1.062, 0.048),
      new THREE.Vector3(0.084, 0.952, 0.028),
      new THREE.Vector3(0.032, 0.842, 0.018),
    ]);
    this.bixiFrontGroup.add(
      new THREE.Mesh(
        mergeStaticBikeParts([
          { geo: new THREE.TubeGeometry(leftBrakeCableCurve, 18, 0.0036, 6, false) },
          { geo: new THREE.TubeGeometry(rightBrakeCableCurve, 18, 0.0036, 6, false) },
          { geo: new THREE.TubeGeometry(shifterCableCurve, 18, 0.0032, 6, false) },
        ]),
        cableMat,
      ),
    );

    // 6b. Sleek Montréal Café-Naked Motorcycle Chassis (low-draw-call merged PBR assemblies)
    const motoTankMat = applyBrushedMetalWearPBR(
      new THREE.MeshPhysicalMaterial({
        color: 0x1e2530, // glossy deep midnight slate metallic
        metalness: 0.42,
        roughness: 0.22,
        clearcoat: 0.92,
        clearcoatRoughness: 0.1,
      }),
      { brushAmount: 0.12, scratchAmount: 0.12, clearcoatWear: 0.16, bumpStrength: 0.0 },
    );
    const motoCrimsonMat = new THREE.MeshPhysicalMaterial({
      color: 0xb91c2b, // Montréal café-sport deep crimson metallic
      metalness: 0.36,
      roughness: 0.24,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
    });
    const motoChassisDarkMat = applyBrushedMetalWearPBR(
      new THREE.MeshStandardMaterial({
        color: 0x1a1e26,
        roughness: 0.46,
        metalness: 0.62,
      }),
      { brushAmount: 0.20, scratchAmount: 0.14, clearcoatWear: 0.12, bumpStrength: 0.0 },
    );
    const motoChromeMat = new THREE.MeshStandardMaterial({
      color: 0xd8dfe8,
      roughness: 0.16,
      metalness: 0.94,
    });
    const motoAlloyWheelMat = new THREE.MeshStandardMaterial({
      color: 0x3b4252,
      roughness: 0.3,
      metalness: 0.84,
    });
    const motoTireMat = new THREE.MeshStandardMaterial({
      color: 0x15171c,
      roughness: 0.84,
      metalness: 0.05,
    });
    const motoSeatMat = new THREE.MeshStandardMaterial({
      color: 0x191a1f,
      roughness: 0.72,
      metalness: 0.06,
    });
    const motoHeadlampLedMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e7,
      emissive: 0xffe9b3,
      emissiveIntensity: 2.3,
      roughness: 0.15,
      metalness: 0.05,
    });
    const motoFlyscreenMat = new THREE.MeshPhysicalMaterial({
      color: 0x111827,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    this.motoTaillightMat = new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: 0xff1e2d,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.1,
    });

    const buildMotoWheel = (isRear: boolean): THREE.Group => {
      const grp = new THREE.Group();
      const tireScaleX = isRear ? 1.04 : 0.78;
      const rimScaleX = isRear ? 1.48 : 1.14;
      const stripeX = isRear ? 0.045 : 0.032;
      const hubLen = isRear ? 0.19 : 0.155;

      // Meatier street rubber tire (outer radius = 0.285 + 0.086 = 0.371m -> bottom = -0.036m)
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.086, 14, 34), motoTireMat);
      tire.rotation.y = Math.PI / 2;
      tire.scale.set(1, 1, tireScaleX);
      tire.castShadow = true;
      grp.add(tire);

      // Merged 6-Y-spoke gunmetal alloy wheel + machined hub
      const alloyParts: StaticBikePartSpec[] = [
        {
          geo: new THREE.TorusGeometry(0.228, 0.023, 10, 30),
          rot: [0, Math.PI / 2, 0],
          scale: [1, 1, rimScaleX],
        },
        {
          geo: new THREE.CylinderGeometry(0.056, 0.056, hubLen, 16),
          rot: [0, 0, Math.PI / 2],
        },
      ];
      for (let i = 0; i < 6; i++) {
        const baseA = (i / 6) * Math.PI * 2;
        for (const sgn of [-1, 1]) {
          const a = baseA + sgn * 0.14;
          const rMid = 0.138;
          alloyParts.push({
            geo: new THREE.BoxGeometry(0.016, 0.175, 0.014),
            pos: [sgn * 0.012, Math.cos(a) * rMid, Math.sin(a) * rMid],
            rot: [a - sgn * 0.1, 0, 0],
          });
        }
      }
      const alloyMesh = new THREE.Mesh(mergeStaticBikeParts(alloyParts), motoAlloyWheelMat);
      alloyMesh.castShadow = true;
      grp.add(alloyMesh);

      // Crimson rim accent stripe rings
      const stripeMesh = new THREE.Mesh(
        mergeStaticBikeParts([
          {
            geo: new THREE.TorusGeometry(0.244, 0.0055, 6, 30),
            pos: [-stripeX, 0, 0],
            rot: [0, Math.PI / 2, 0],
          },
          {
            geo: new THREE.TorusGeometry(0.244, 0.0055, 6, 30),
            pos: [stripeX, 0, 0],
            rot: [0, Math.PI / 2, 0],
          },
        ]),
        motoCrimsonMat,
      );
      grp.add(stripeMesh);

      // Large drilled stainless brake disc rotor(s) (twin front discs, single rear disc + sprocket)
      const discParts: StaticBikePartSpec[] = [];
      if (isRear) {
        const rearRotor = new THREE.CylinderGeometry(0.118, 0.118, 0.005, 24);
        rearRotor.rotateZ(Math.PI / 2);
        discParts.push({ geo: rearRotor, pos: [0.082, 0, 0] });
        const sprocket = new THREE.CylinderGeometry(0.095, 0.095, 0.007, 18);
        sprocket.rotateZ(Math.PI / 2);
        discParts.push({ geo: sprocket, pos: [-0.082, 0, 0] });
      } else {
        for (const side of [-1, 1]) {
          const frontRotor = new THREE.CylinderGeometry(0.142, 0.142, 0.005, 24);
          frontRotor.rotateZ(Math.PI / 2);
          discParts.push({ geo: frontRotor, pos: [side * 0.064, 0, 0] });
        }
      }
      grp.add(new THREE.Mesh(mergeStaticBikeParts(discParts), discRotorMat));

      return grp;
    };

    // Motorcycle rear wheel
    this.motoRearWheel.add(buildMotoWheel(true));
    this.motoRearWheel.position.set(0, WHEEL_RADIUS_M, 0.68);
    this.motoBodyGroup.add(this.motoRearWheel);

    // Motorcycle main dark chassis: engine crankcase, finned cylinders, radiator, swingarm, belly pan, hugger & tail tidy
    const motoDarkBodyParts: StaticBikePartSpec[] = [
      // Headstock steering neck
      {
        geo: new THREE.CylinderGeometry(0.036, 0.04, 0.24, 12),
        pos: [0, 0.87, -0.41],
        rot: [0.358, 0, 0],
      },
      // Main twin-cylinder engine crankcase & gearbox block
      {
        geo: new THREE.BoxGeometry(0.24, 0.25, 0.34),
        pos: [0, 0.42, -0.02],
      },
      // Twin forward-tilted cylinder barrels
      {
        geo: new THREE.BoxGeometry(0.21, 0.23, 0.18),
        pos: [0, 0.62, -0.14],
        rot: [-0.28, 0, 0],
      },
      // Front liquid-cooled radiator core
      {
        geo: new THREE.BoxGeometry(0.26, 0.22, 0.055),
        pos: [0, 0.56, -0.35],
        rot: [0.22, 0, 0],
      },
      // Aerodynamic lower chin/belly fairing pan
      {
        geo: new THREE.BoxGeometry(0.22, 0.1, 0.34),
        pos: [0, 0.245, -0.15],
        rot: [0.14, 0, 0],
      },
      // Rear swingarm pivot block & central monoshock damper body
      {
        geo: new THREE.BoxGeometry(0.22, 0.1, 0.12),
        pos: [0, 0.4, 0.2],
      },
      {
        geo: new THREE.CylinderGeometry(0.022, 0.022, 0.28, 10),
        pos: [0, 0.58, 0.33],
        rot: [-0.52, 0, 0],
      },
      // Rear wheel hugger fender
      {
        geo: new THREE.TorusGeometry(0.386, 0.055, 8, 18, Math.PI * 0.52),
        pos: [0, WHEEL_RADIUS_M, 0.68],
        rot: [0, Math.PI / 2, 0.22],
        scale: [1, 1, 1.55],
      },
      // Sleek rear tail-tidy license plate stalk
      {
        geo: new THREE.BoxGeometry(0.048, 0.19, 0.022),
        pos: [0, 0.81, 0.89],
        rot: [-0.46, 0, 0],
      },
      // Underseat battery/airbox housing
      {
        geo: new THREE.BoxGeometry(0.2, 0.16, 0.34),
        pos: [0, 0.72, 0.24],
      },
      // Rear brake caliper
      {
        geo: new THREE.BoxGeometry(0.036, 0.055, 0.068),
        pos: [0.095, 0.43, 0.63],
      },
      // Dark hollow exhaust bore end-caps on twin upswept mufflers
      {
        geo: new THREE.CylinderGeometry(0.041, 0.041, 0.012, 14),
        pos: [-0.185, 0.533, 0.86],
        rot: [1.14, -0.05, 0],
      },
      {
        geo: new THREE.CylinderGeometry(0.041, 0.041, 0.012, 14),
        pos: [0.185, 0.533, 0.86],
        rot: [1.14, 0.05, 0],
      },
    ];
    // Horizontal cylinder cooling fins & twin swingarm beams + subframe rails
    for (let f = 0; f < 4; f++) {
      motoDarkBodyParts.push({
        geo: new THREE.BoxGeometry(0.235, 0.012, 0.205),
        pos: [0, 0.55 + f * 0.042, -0.13 - f * 0.012],
        rot: [-0.28, 0, 0],
      });
    }
    for (const side of [-1, 1]) {
      // Twin boxed rear swingarm arms
      motoDarkBodyParts.push({
        geo: new THREE.BoxGeometry(0.032, 0.062, 0.5),
        pos: [side * 0.115, 0.365, 0.44],
        rot: [0.13, 0, 0],
      });
      // Footpeg bracket hangers
      motoDarkBodyParts.push({
        geo: new THREE.BoxGeometry(0.022, 0.12, 0.09),
        pos: [side * 0.135, 0.39, 0.16],
        rot: [0.22, 0, 0],
      });
      // Rear subframe structural spars
      motoDarkBodyParts.push({
        geo: new THREE.CylinderGeometry(0.014, 0.016, 0.58, 8),
        pos: [side * 0.095, 0.82, 0.5],
        rot: [1.32, 0, 0],
      });
    }
    const mergedMotoChassisDark = new THREE.Mesh(
      mergeStaticBikeParts(motoDarkBodyParts),
      motoChassisDarkMat,
    );
    mergedMotoChassisDark.castShadow = true;
    mergedMotoChassisDark.receiveShadow = true;
    this.motoBodyGroup.add(mergedMotoChassisDark);

    // Sculpted glossy dark-slate fuel tank + side shrouds + aerodynamic tail cowl
    const motoTankParts: StaticBikePartSpec[] = [
      // Broad forward fuel tank shoulders (teardrop crest ahead of rider's knees)
      {
        geo: new THREE.SphereGeometry(0.185, 18, 14),
        pos: [0, 0.855, -0.17],
        scale: [0.88, 0.72, 1.38],
      },
      // Narrowed rear tank taper nestled neatly between rider's knees
      {
        geo: new THREE.SphereGeometry(0.145, 16, 12),
        pos: [0, 0.84, 0.02],
        scale: [0.76, 0.64, 1.15],
      },
      // Lower tank skirt bridging smoothly to frame
      {
        geo: new THREE.BoxGeometry(0.24, 0.11, 0.36),
        pos: [0, 0.76, -0.12],
        rot: [0.14, 0, 0],
      },
      // Sculpted aerodynamic rear tail cowl flanking passenger seat
      {
        geo: new THREE.SphereGeometry(0.145, 14, 10),
        pos: [0, 0.905, 0.68],
        scale: [0.86, 0.42, 1.48],
      },
    ];
    for (const side of [-1, 1]) {
      // Sculpted angled radiator side shrouds
      motoTankParts.push({
        geo: new THREE.BoxGeometry(0.032, 0.21, 0.19),
        pos: [side * 0.148, 0.69, -0.25],
        rot: [0.34, side * 0.16, side * -0.12],
      });
    }
    const mergedMotoTank = new THREE.Mesh(mergeStaticBikeParts(motoTankParts), motoTankMat);
    mergedMotoTank.castShadow = true;
    mergedMotoTank.receiveShadow = true;
    this.motoBodyGroup.add(mergedMotoTank);

    // Montréal crimson metallic accents: tank racing crest, tubular steel trellis frame, tail trim & shock spring
    const motoCrimsonParts: StaticBikePartSpec[] = [
      // Sleek tank center racing spine stripe
      {
        geo: new THREE.SphereGeometry(0.188, 14, 10),
        pos: [0, 0.864, -0.16],
        scale: [0.24, 0.72, 1.34],
      },
      // Rear monoshock crimson coil spring
      {
        geo: new THREE.CylinderGeometry(0.036, 0.036, 0.16, 12),
        pos: [0, 0.58, 0.33],
        rot: [-0.52, 0, 0],
      },
      // Crimson tail-cowl accent ridge
      {
        geo: new THREE.BoxGeometry(0.075, 0.025, 0.24),
        pos: [0, 0.958, 0.72],
        rot: [-0.08, 0, 0],
      },
    ];
    for (const side of [-1, 1]) {
      // Iconic exposed tubular steel trellis frame rails
      const trellisTop = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.075, 0.89, -0.37),
        new THREE.Vector3(side * 0.125, 0.72, -0.06),
        new THREE.Vector3(side * 0.105, 0.52, 0.2),
      ]);
      const trellisMid = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.08, 0.78, -0.36),
        new THREE.Vector3(side * 0.122, 0.63, -0.04),
        new THREE.Vector3(side * 0.105, 0.44, 0.19),
      ]);
      motoCrimsonParts.push(
        { geo: new THREE.TubeGeometry(trellisTop, 16, 0.015, 8, false) },
        { geo: new THREE.TubeGeometry(trellisMid, 16, 0.013, 8, false) },
        // Tank side crimson emblem flare
        {
          geo: new THREE.BoxGeometry(0.018, 0.048, 0.22),
          pos: [side * 0.155, 0.835, -0.17],
          rot: [0.06, side * 0.12, side * 0.18],
        },
      );
    }
    const mergedMotoCrimson = new THREE.Mesh(
      mergeStaticBikeParts(motoCrimsonParts),
      motoCrimsonMat,
    );
    mergedMotoCrimson.castShadow = true;
    this.motoBodyGroup.add(mergedMotoCrimson);

    // Dual swept chrome/brushed-stainless exhaust headers + twin upswept mufflers + aluminum footpegs + filler cap
    const motoChromeParts: StaticBikePartSpec[] = [
      // Brushed alloy flush fuel cap on tank crest
      {
        geo: new THREE.CylinderGeometry(0.036, 0.038, 0.012, 16),
        pos: [0, 0.992, -0.15],
        rot: [0.1, 0, 0],
      },
      // Engine clutch side-cover brushed ring (right) & stator cover (left)
      {
        geo: new THREE.CylinderGeometry(0.078, 0.078, 0.028, 16),
        pos: [0.125, 0.39, 0.01],
        rot: [0, 0, Math.PI / 2],
      },
      {
        geo: new THREE.CylinderGeometry(0.068, 0.068, 0.026, 16),
        pos: [-0.125, 0.39, -0.03],
        rot: [0, 0, Math.PI / 2],
      },
      // Swingarm axle bolts
      {
        geo: new THREE.CylinderGeometry(0.022, 0.022, 0.265, 12),
        pos: [0, 0.335, 0.68],
        rot: [0, 0, Math.PI / 2],
      },
    ];
    for (const side of [-1, 1]) {
      // Swept exhaust header curving from cylinder head under belly up into dual rear mufflers
      const headerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.088, 0.58, -0.24),
        new THREE.Vector3(side * 0.105, 0.34, -0.25),
        new THREE.Vector3(side * 0.125, 0.25, -0.06),
        new THREE.Vector3(side * 0.152, 0.27, 0.24),
        new THREE.Vector3(side * 0.172, 0.35, 0.48),
      ]);
      motoChromeParts.push(
        { geo: new THREE.TubeGeometry(headerCurve, 22, 0.021, 10, false) },
        // Twin upswept tapered sport muffler canisters flanking the rear wheel
        {
          geo: new THREE.CylinderGeometry(0.052, 0.036, 0.42, 14),
          pos: [side * 0.184, 0.445, 0.67],
          rot: [1.14, side * 0.05, 0],
        },
        // Machined aluminum rider footpegs (aligned cleanly with MakeHuman rider boots!)
        {
          geo: new THREE.CylinderGeometry(0.014, 0.014, 0.095, 10),
          pos: [side * (BIXI_CYCLE_GEOM.motoPegX - 0.022), BIXI_CYCLE_GEOM.motoPegY - 0.015, BIXI_CYCLE_GEOM.motoPegZ],
          rot: [0, 0, Math.PI / 2],
        },
        // Toe shifter (left) & rear brake pedal (right)
        {
          geo: new THREE.BoxGeometry(0.016, 0.014, 0.09),
          pos: [side * 0.185, 0.355, 0.09],
        },
      );
    }
    const mergedMotoChrome = new THREE.Mesh(mergeStaticBikeParts(motoChromeParts), motoChromeMat);
    mergedMotoChrome.castShadow = true;
    this.motoBodyGroup.add(mergedMotoChrome);

    // Sculpted stepped café-sport leather seat (rider seat dish top at y=0.90, z=0.14..0.46)
    const mergedMotoSeat = new THREE.Mesh(
      mergeStaticBikeParts([
        {
          geo: new THREE.BoxGeometry(0.25, 0.082, 0.36),
          pos: [0, 0.858, 0.29],
          rot: [-0.04, 0, 0],
        },
        {
          geo: new THREE.CapsuleGeometry(0.042, 0.26, 6, 12),
          pos: [0, 0.865, 0.29],
          rot: [Math.PI / 2, 0, 0],
          scale: [2.85, 1.0, 0.95],
        },
        // Raised sculpted passenger pillion pad
        {
          geo: new THREE.CapsuleGeometry(0.044, 0.18, 6, 10),
          pos: [0, 0.945, 0.62],
          rot: [Math.PI / 2 - 0.08, 0, 0],
          scale: [2.15, 1.0, 0.85],
        },
      ]),
      motoSeatMat,
    );
    mergedMotoSeat.castShadow = true;
    this.motoBodyGroup.add(mergedMotoSeat);

    // Sleek glowing red LED tail + brake light bar (flares brightly under braking!)
    const motoTaillightMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.032, 0.026),
      this.motoTaillightMat,
    );
    motoTaillightMesh.position.set(0, 0.915, 0.862);
    motoTaillightMesh.rotation.x = -0.22;
    this.motoBodyGroup.add(motoTaillightMesh);

    // Crisp Québec mini motorcycle license plate
    const motoPlateTex = createMotoPlateTexture();
    if (motoPlateTex) this.ownedTextures.push(motoPlateTex);
    const motoPlateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.084, 0.008),
      new THREE.MeshStandardMaterial({
        ...(motoPlateTex ? { map: motoPlateTex } : {}),
        color: motoPlateTex ? 0xffffff : 0xf8fafc,
        roughness: 0.38,
        metalness: 0.18,
      }),
    );
    motoPlateMesh.position.set(0, 0.745, 0.935);
    motoPlateMesh.rotation.x = -0.44;
    this.motoBodyGroup.add(motoPlateMesh);

    // Motorcycle front steering assembly (inside `motoFrontGroup`, child of `frontAssembly` at z = -0.44)
    this.motoFrontWheel.add(buildMotoWheel(false));
    this.motoFrontWheel.position.set(0, WHEEL_RADIUS_M, -0.22);
    this.motoFrontGroup.add(this.motoFrontWheel);

    const motoFrontDarkParts: StaticBikePartSpec[] = [
      // Upper & lower triple-tree bridges
      { geo: new THREE.BoxGeometry(0.24, 0.026, 0.074), pos: [0, 1.03, 0.036] },
      { geo: new THREE.BoxGeometry(0.24, 0.028, 0.072), pos: [0, 0.83, -0.035] },
      // Steering stem tube & handlebar risers
      { geo: new THREE.CylinderGeometry(0.026, 0.028, 0.24, 12), pos: [0, 0.93, 0.0], rot: [0.358, 0, 0] },
      { geo: new THREE.CylinderGeometry(0.018, 0.02, 0.095, 10), pos: [-0.044, 1.072, 0.056], rot: [0.32, 0, 0] },
      { geo: new THREE.CylinderGeometry(0.018, 0.02, 0.095, 10), pos: [0.044, 1.072, 0.056], rot: [0.32, 0, 0] },
      // Sculpted sport front fender hugging front tire
      {
        geo: new THREE.TorusGeometry(0.382, 0.044, 8, 18, Math.PI * 0.56),
        pos: [0, WHEEL_RADIUS_M, -0.22],
        rot: [0, Math.PI / 2, 0.28],
        scale: [1, 1, 1.48],
      },
      // Round headlamp deep bullet housing bucket (wide 0.104m rim facing forward -Z)
      {
        geo: new THREE.CylinderGeometry(0.068, 0.104, 0.145, 22),
        pos: [0, 0.905, -0.155],
        rot: [Math.PI / 2, 0, 0],
      },
      // Instrument cluster housing pod
      {
        geo: new THREE.BoxGeometry(0.185, 0.088, 0.045),
        pos: [0, 1.132, -0.018],
        rot: [-0.62, 0, 0],
      },
      // Chunky knurled rubber motorcycle grips aligned to exact MakeHuman & FP hand coordinates!
      { geo: new THREE.TubeGeometry(leftGripCurve, 14, 0.0215, 12, false) },
      { geo: new THREE.TubeGeometry(rightGripCurve, 14, 0.0215, 12, false) },
      // Left & right handlebar switch pods (lights/signals/engine kill)
      { geo: new THREE.BoxGeometry(0.042, 0.046, 0.044), pos: [-0.222, 1.116, 0.104], rot: [0, 0.65, 0] },
      { geo: new THREE.BoxGeometry(0.042, 0.046, 0.044), pos: [0.222, 1.116, 0.104], rot: [0, -0.65, 0] },
      // Braided front brake & clutch lines
      { geo: new THREE.TubeGeometry(leftBrakeCableCurve, 18, 0.0044, 6, false) },
      { geo: new THREE.TubeGeometry(rightBrakeCableCurve, 18, 0.0044, 6, false) },
    ];
    for (const side of [-1, 1]) {
      // Lower fork axle pinch blocks & radial twin front brake calipers
      motoFrontDarkParts.push(
        { geo: new THREE.BoxGeometry(0.044, 0.064, 0.056), pos: [side * 0.096, 0.34, -0.22] },
        { geo: new THREE.BoxGeometry(0.036, 0.068, 0.054), pos: [side * 0.078, 0.365, -0.115], rot: [-0.35, 0, 0] },
        // Sleek compact mirror stalks & oval housings (clean in cockpit view)
        { geo: new THREE.CylinderGeometry(0.0055, 0.0055, 0.145, 8), pos: [side * 0.255, 1.175, 0.092], rot: [0.08, 0, side * -0.58] },
        { geo: new THREE.SphereGeometry(0.042, 12, 8), pos: [side * 0.325, 1.225, 0.086], scale: [1.35, 0.72, 0.35] },
      );
    }
    const mergedMotoFrontDark = new THREE.Mesh(
      mergeStaticBikeParts(motoFrontDarkParts),
      motoChassisDarkMat,
    );
    mergedMotoFrontDark.castShadow = true;
    this.motoFrontGroup.add(mergedMotoFrontDark);

    // Twin gleaming telescopic front fork tubes, fat tapered handlebars, headlamp bezel & bar-end weights
    const motoFrontAlloyParts: StaticBikePartSpec[] = [
      // Tapered brushed-alloy motorcycle handlebars matching exact grip curve
      { geo: new THREE.TubeGeometry(barCurve, 40, 0.0155, 12, false) },
      // Chrome round headlamp bezel ring
      { geo: new THREE.TorusGeometry(0.104, 0.011, 10, 26), pos: [0, 0.905, -0.226] },
      // Front wheel axle pin
      { geo: new THREE.CylinderGeometry(0.018, 0.018, 0.225, 12), pos: [0, 0.335, -0.22], rot: [0, 0, Math.PI / 2] },
    ];
    for (const side of [-1, 1]) {
      // Twin inverted telescopic front fork upper outer tubes & lower chrome stanchions
      motoFrontAlloyParts.push(
        {
          geo: new THREE.CylinderGeometry(0.025, 0.024, 0.42, 12),
          pos: [side * 0.096, 0.84, -0.032],
          rot: [0.358, 0, 0],
        },
        {
          geo: new THREE.CylinderGeometry(0.0185, 0.0185, 0.38, 12),
          pos: [side * 0.096, 0.515, -0.154],
          rot: [0.358, 0, 0],
        },
        // Brushed bar-end weights
        {
          geo: new THREE.CylinderGeometry(0.019, 0.017, 0.024, 12),
          pos: [side * 0.356, 1.089, 0.236],
          rot: [0.16, side * -0.78, Math.PI / 2],
        },
        // Mirror reflective silver lenses
        {
          geo: new THREE.CircleGeometry(0.036, 14),
          pos: [side * 0.325, 1.225, 0.102],
          scale: [1.3, 0.68, 1],
        },
      );
    }
    const mergedMotoFrontAlloy = new THREE.Mesh(
      mergeStaticBikeParts(motoFrontAlloyParts),
      motoChromeMat,
    );
    mergedMotoFrontAlloy.castShadow = true;
    this.motoFrontGroup.add(mergedMotoFrontAlloy);

    // Sculpted crimson headlamp brow cowl & front fender center flare
    const mergedMotoFrontCrimson = new THREE.Mesh(
      mergeStaticBikeParts([
        {
          geo: new THREE.TorusGeometry(0.114, 0.022, 10, 24, Math.PI * 1.15),
          pos: [0, 0.915, -0.205],
          rot: [0.15, 0, -0.24],
        },
        {
          geo: new THREE.BoxGeometry(0.18, 0.068, 0.12),
          pos: [0, 1.022, -0.145],
          rot: [-0.42, 0, 0],
        },
        {
          geo: new THREE.TorusGeometry(0.394, 0.016, 6, 16, Math.PI * 0.44),
          pos: [0, WHEEL_RADIUS_M, -0.22],
          rot: [0, Math.PI / 2, 0.35],
        },
      ]),
      motoCrimsonMat,
    );
    mergedMotoFrontCrimson.castShadow = true;
    this.motoFrontGroup.add(mergedMotoFrontCrimson);

    // Glowing round LED headlamp DRL ring + twin projector lenses (proud of bucket front at -0.2275)
    const motoHeadlampLed = new THREE.Mesh(
      mergeStaticBikeParts([
        { geo: new THREE.TorusGeometry(0.084, 0.0085, 8, 28), pos: [0, 0.905, -0.231] },
        { geo: new THREE.CircleGeometry(0.032, 16), pos: [0, 0.922, -0.23], rot: [0, Math.PI, 0] },
        { geo: new THREE.CircleGeometry(0.024, 16), pos: [0, 0.875, -0.23], rot: [0, Math.PI, 0] },
      ]),
      motoHeadlampLedMat,
    );
    this.motoFrontGroup.add(motoHeadlampLed);

    // Convex headlamp clear glass dome + low smoked aero flyscreen (zero `transmission` pass!)
    const motoHeadlampGlassGeo = new THREE.SphereGeometry(0.098, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    motoHeadlampGlassGeo.rotateX(-Math.PI / 2);
    motoHeadlampGlassGeo.scale(1, 1, 0.42);
    const motoHeadlampGlass = new THREE.Mesh(motoHeadlampGlassGeo, headlampGlassMat);
    motoHeadlampGlass.position.set(0, 0.905, -0.228);
    const motoFlyscreen = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.135, 0.012), motoFlyscreenMat);
    motoFlyscreen.position.set(0, 1.088, -0.105);
    motoFlyscreen.rotation.x = -0.62;
    this.motoFrontGroup.add(motoHeadlampGlass, motoFlyscreen);

    // Crisp backlit twin-dial motorcycle speedometer/tachometer cluster (proud of pod face along tilted normal)
    const motoDashTex = createMotoDashTexture();
    if (motoDashTex) this.ownedTextures.push(motoDashTex);
    const motoDashMat = new THREE.MeshStandardMaterial({
      ...(motoDashTex ? { map: motoDashTex, emissiveMap: motoDashTex } : {}),
      emissive: 0x38bdf8,
      emissiveIntensity: 0.72,
      roughness: 0.22,
    });
    const motoDashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.172, 0.078), motoDashMat);
    motoDashMesh.position.set(0, 1.1465, 0.002);
    motoDashMesh.rotation.x = -0.62;
    this.motoFrontGroup.add(motoDashMesh);

    // Anodized clutch & front brake levers on motorcycle handlebars
    makeBrakeLever(-1, this.motoLeftLever, this.motoFrontGroup, motoChassisDarkMat);
    makeBrakeLever(1, this.motoRightLever, this.motoFrontGroup, motoChassisDarkMat);

    // First-person sculpted hands (steer with bars) + shoulder-anchored ribbed sleeves (in bike space)
    this.firstPersonHandsGroup.name = 'bixi-fp-hands-group';
    this.firstPersonHandsGroup.visible = false;
    this.frontAssembly.add(this.firstPersonHandsGroup);

    this.firstPersonSleevesGroup.name = 'bixi-fp-sleeves-group';
    this.firstPersonSleevesGroup.visible = false;
    this.bodyLeanGroup.add(this.firstPersonSleevesGroup);

    // 7. Realistic MakeHuman Adult Musician Cyclist + Glossy Black Guitar on Back
    this.riderGroup.name = 'bixi-cyclist';
    this.riderGroup.visible = false; // starts hidden in first-person handlebars view

    // Glossy black guitar + diagonal strap rigid-linked to rider's chest bone (bone 3)
    this.guitarChestAnchor = buildRealisticBlackGuitar(this.ownedTextures);
    this.guitarChestAnchor.visible = false; // revealed as soon as mtl_rider mesh loads
    this.riderGroup.add(this.guitarChestAnchor);

    this.bodyLeanGroup.add(this.riderGroup);

    // Initialize the rider's stylish black turtleneck, dark trousers, dark hair & white sneaker palette
    this.initRiderPalette();

    if (typeof window !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      this.riderWeaveTex = createMakeHumanWeaveTexture();
      this.ownedTextures.push(this.riderWeaveTex);
      void this.loadRealisticRider();
      void this.loadFirstPersonHands();
    }
  }

  private initRiderPalette(): void {
    const out = this.riderBoneData;
    // Slot 0: fix (sunglasses, white sneaker soles) -> untinted
    writeSingleSlotLinear(out, 0, 0xffffff, MH_SLOT_ROUGHNESS[0], 1.0);
    // Slot 1: skin -> keep exact baked natural skin tone
    writeSingleSlotLinear(out, 1, 0xffffff, MH_SLOT_ROUGHNESS[1], 1.0);
    // Slot 2: hair -> deep espresso brown-black
    writeSingleSlotLinear(out, 2, 0x241a15, MH_SLOT_ROUGHNESS[2], 0.95);
    // Slot 3: top (black ribbed turtleneck sweater) -> rich charcoal-black + woven flag (+2)
    writeSingleSlotLinear(out, 3, 0x16181e, 2 + 0.92, 1.0);
    // Slot 4: jacket (unused)
    writeSingleSlotLinear(out, 4, 0x191b22, 2 + 0.88, 1.0);
    // Slot 5: bottom (dark tailored chinos/trousers) -> deep slate-black + woven flag (+2)
    writeSingleSlotLinear(out, 5, 0x20242c, 2 + 0.9, 1.0);
    // Slot 6: shoes (crisp off-white streetwear trainers with dark flash)
    writeSingleSlotLinear(out, 6, 0xeaeef3, 0.44, 0.92);
    // Slots 7..10: accessories/held fallback
    writeSingleSlotLinear(out, 7, 0x22252d, 2 + 0.86, 1.0);
    writeSingleSlotLinear(out, 8, 0x1d2026, 0.6, 1.0);
    writeSingleSlotLinear(out, 9, 0x2b2d34, 0.8, 1.0);
    writeSingleSlotLinear(out, 10, 0x2b2d34, 0.5, 1.0);
  }

  private async loadRealisticRider(): Promise<void> {
    try {
      const asset = await loadMakeHumanBodyAsset(RIDER_MODEL_URL, { lodLevel: 0 });
      if (!asset || this.disposed) {
        if (asset) {
          asset.geometry.dispose();
          asset.albedoTex.dispose();
          asset.auxTex.dispose();
        }
        return;
      }
      this.riderAsset = asset;
      this.ownedTextures.push(asset.albedoTex, asset.auxTex);

      const { material, depthMaterial } = createMakeHumanCyclistMaterials({
        name: 'montreal-hero-rider',
        bonesTex: this.riderBonesTex,
        albedoTex: asset.albedoTex,
        auxTex: asset.auxTex,
        weaveTex: this.riderWeaveTex!,
        instanced: false,
      });
      this.riderDepthMat = depthMaterial;

      const mesh = new THREE.Mesh(asset.geometry, material);
      mesh.name = 'bixi-makehuman-rider';
      mesh.customDepthMaterial = depthMaterial;
      mesh.scale.setScalar(asset.bixiScale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      this.riderMesh = mesh;
      this.riderGroup.add(mesh);
      this.guitarChestAnchor.visible = true;
      this.riderReady = true;

      // Apply initial pose immediately so first visible frame is never T-pose
      this.poseRider(0, 0);
      this.syncVisibility();
    } catch {
      // Keep running cleanly without crashing if fetch is unavailable
    }
  }

  private async loadFirstPersonHands(): Promise<void> {
    try {
      const [gripResp, colorBmp, reliefTex] = await Promise.all([
        fetch(`${HERO_GRIP_BASE_URL}/hero-grip.json`),
        decodeUrlBitmap(`${HERO_GRIP_BASE_URL}/hero-grip.webp`),
        decodeReliefTexture(`${HERO_GRIP_BASE_URL}/hero-grip-n.webp`),
      ]);
      if (!gripResp.ok || this.disposed) {
        colorBmp.close();
        reliefTex.dispose();
        return;
      }
      const gripJson = (await gripResp.json()) as HeroGripJson;
      if (this.disposed) {
        colorBmp.close();
        reliefTex.dispose();
        return;
      }

      const colorTex = new THREE.Texture(colorBmp);
      colorTex.flipY = false;
      colorTex.anisotropy = 8;
      colorTex.colorSpace = THREE.SRGBColorSpace;
      colorTex.needsUpdate = true;

      const fineTex = createSkinPoreTile();
      this.ownedTextures.push(colorTex, reliefTex, fineTex);

      const handMat = createBorisHandSkinMaterial(colorTex, reliefTex, fineTex);
      const cuffTex = createRibbedCuffTexture();
      if (cuffTex) {
        cuffTex.repeat.set(3, 8);
        this.ownedTextures.push(cuffTex);
      }
      const cuffMat = new THREE.MeshStandardMaterial({
        map: cuffTex ?? undefined,
        color: cuffTex ? 0xffffff : 0x16181e,
        roughness: 0.92,
        metalness: 0.0,
      });

      // Align each sculpted hand cleanly onto our 45°-swept BIXI rubber grips:
      // Right grip runs from outer (+0.348, 1.091, +0.228) toward inner (+0.242, 1.115, +0.125).
      // Shifting palm center slightly inward (±0.289, 1.105, +0.169) locks the hand axis within
      // ~1.3 mm of the rubber grip tube while keeping the wrist flush at the outer grip collar.
      const alongZ = 0.135;
      const pitch = 0.16;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      // Shared tapered unit-length ribbed turtleneck sleeve (y = 0 at wrist cuff -> y = 1 at shoulder)
      const sleeveGeo = new THREE.CylinderGeometry(0.046, 0.0285, 1.0, 16, 8, false);
      sleeveGeo.translate(0, 0.5, 0);

      for (const side of [-1, 1] as const) {
        const isLeft = side === -1;
        const handPivot = new THREE.Group();
        const yaw = side * 0.78;
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        const offX = -alongZ * cosP * sinY;
        const offY = alongZ * sinP;
        const offZ = -alongZ * cosP * cosY;

        handPivot.position.set(
          side * 0.289 - offX,
          1.105 - offY,
          0.169 - offZ,
        );
        handPivot.rotation.set(pitch, yaw, side * -0.1, 'YXZ');

        const handMesh = new THREE.Mesh(buildGripHandGeometry(gripJson, isLeft), handMat);
        handMesh.castShadow = true;
        handMesh.receiveShadow = true;
        handPivot.add(handMesh);
        this.firstPersonHandsGroup.add(handPivot);

        // Record wrist cuff origin in frontAssembly space (tucked neatly onto wrist skin)
        handPivot.updateMatrix();
        const wristTarget = isLeft ? this.fpLeftWristLocal : this.fpRightWristLocal;
        wristTarget.set(side * -0.005, 0.0475, -0.062).applyMatrix4(handPivot.matrix);

        const sleeveMesh = new THREE.Mesh(sleeveGeo, cuffMat);
        sleeveMesh.castShadow = true;
        sleeveMesh.receiveShadow = true;
        this.firstPersonSleevesGroup.add(sleeveMesh);
        if (isLeft) this.fpLeftSleeve = sleeveMesh;
        else this.fpRightSleeve = sleeveMesh;
      }

      this.fpHandsLoaded = true;
      this.updateFirstPersonSleeves(this.lastSteerAngle);
      this.syncVisibility();
    } catch {
      // Optional visual enhancement; bare handlebars remain clean if assets unavailable
    }
  }

  private syncVisibility(): void {
    this.riderGroup.visible = this.riderVisibleRequested;
    // Show sculpted first-person hands & sleeves ONLY in Handlebars cockpit (never mid-swoop from Behind!)
    const showFp = !this.riderVisibleRequested && this.fpHandsLoaded && this.camNearCockpit;
    this.firstPersonHandsGroup.visible = showFp;
    this.firstPersonSleevesGroup.visible = showFp;
  }

  /** Pivots both first-person black turtleneck sleeves cleanly from steered wrists to shoulders (zero allocations). */
  private updateFirstPersonSleeves(steerAngle: number): void {
    if (!this.fpLeftSleeve || !this.fpRightSleeve) return;
    const cosS = Math.cos(steerAngle);
    const sinS = Math.sin(steerAngle);

    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -1 : 1;
      const wLocal = k === 0 ? this.fpLeftWristLocal : this.fpRightWristLocal;
      const sleeve = k === 0 ? this.fpLeftSleeve : this.fpRightSleeve;
      const wx = wLocal.x * cosS + wLocal.z * sinS;
      const wz = BIXI_CYCLE_GEOM.steerPivotZ - wLocal.x * sinS + wLocal.z * cosS;
      this._fpWristBike.set(wx, wLocal.y, wz);
      // Shoulder anchor sits naturally below both desktop (eyeY 1.54, z 0.64) and mobile (eyeY 1.68, z 0.90) frustums
      this._fpShoulderBike.set(side * 0.215, 1.18, 0.52);
      this._fpArmDir.subVectors(this._fpShoulderBike, this._fpWristBike);
      const len = this._fpArmDir.length();
      if (len > 1e-4) {
        this._fpArmDir.divideScalar(len);
        sleeve.position.copy(this._fpWristBike);
        sleeve.quaternion.setFromUnitVectors(this._upAxis, this._fpArmDir);
        sleeve.scale.set(1, len, 1);
      }
    }
  }

  private poseRider(steerAngle: number, speedMs: number): void {
    if (!this.riderAsset || !this.riderMesh) return;
    const isMoto = this.vehicleMode === 'motorcycle';
    solveBixiCyclePose(
      this.riderAsset,
      {
        crankRot: this.crankAssembly.rotation.x,
        scale: this.riderAsset.bixiScale,
        steerAngle,
        effort: isMoto ? 0 : this.effortSmoothed,
        timeSec: this.elapsedSec,
        seed: 24,
        lookYaw: steerAngle * 0.65,
        nod: isMoto ? (speedMs > 12 ? 0.09 : 0.03) : speedMs > 7 ? 0.06 : 0.02,
        footDown: this.footDownBlend,
        bellBlend: isMoto ? 0 : this.bellJiggle,
        swing: isMoto ? 0 : 1.0,
        motorcycle: isMoto,
      },
      this.riderBoneData,
      this._chestMatrix,
    );
    this.riderBonesTex.needsUpdate = true;

    // Lock the glossy black guitar + diagonal strap directly to the posed chest bone!
    this.guitarChestAnchor.matrix.copy(this._chestMatrix);
    this.guitarChestAnchor.matrixWorldNeedsUpdate = true;
  }

  setRiderVisible(visible: boolean): void {
    this.riderVisibleRequested = visible;
    this.syncVisibility();
  }

  getVehicleMode(): VehicleMode {
    return this.vehicleMode;
  }

  setVehicleMode(mode: VehicleMode): void {
    this.vehicleMode = mode;
    const isMoto = mode === 'motorcycle';
    const isEbike = mode === 'ebike';

    this.bixiBodyGroup.visible = !isMoto;
    this.bixiFrontGroup.visible = !isMoto;
    this.motoBodyGroup.visible = isMoto;
    this.motoFrontGroup.visible = isMoto;

    if (!isMoto) {
      this.frameMat.color.setHex(isEbike ? 0x0077ed : 0x4b5563);
      this.accentMat.color.setHex(isEbike ? 0x0ea5e9 : 0xd92d38);
      this.bungeeMat.color.setHex(isEbike ? 0x0077ed : 0xd92d38);
      this.badgeMat.map = isEbike ? this.ebikeBadgeTex : this.classicBadgeTex;
      this.badgeMat.color.setHex(this.badgeMat.map ? 0xffffff : isEbike ? 0x0077ed : 0xd92d38);
      this.badgeMat.needsUpdate = true;
      this.ebikeConsole.visible = isEbike;
    } else {
      this.ebikeConsole.visible = false;
    }

    if (this.shadowPlane) {
      this.shadowPlane.scale.set(isMoto ? 1.24 : 1.0, isMoto ? 1.14 : 1.0, 1.0);
    }

    if (this.riderReady) {
      this.poseRider(this.lastSteerAngle, 0);
    }
  }

  setEbike(isEbike: boolean): void {
    this.setVehicleMode(isEbike ? 'ebike' : 'classic');
  }

  triggerBellAnimation(): void {
    this.bellJiggle = 1.0;
  }

  update(params: {
    dt: number;
    speedMs: number;
    steerAngle: number;
    hopY: number;
    pedaling: boolean;
    braking?: boolean;
  }): void {
    const { dt, speedMs, steerAngle, hopY, pedaling, braking = false } = params;
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    const isMoto = this.vehicleMode === 'motorcycle';
    this.elapsedSec += clampedDt;

    // Wheel spin locked exactly to travel distance
    if (isMoto) {
      this.motoWheelAngle -= (speedMs * clampedDt) / MOTO_WHEEL_ROLL_RADIUS;
      this.motoFrontWheel.rotation.x = this.motoWheelAngle;
      this.motoRearWheel.rotation.x = this.motoWheelAngle;
    } else {
      this.wheelAngle -= (speedMs * clampedDt) / WHEEL_RADIUS_M;
      this.frontWheel.rotation.x = this.wheelAngle;
      this.rearWheel.rotation.x = this.wheelAngle;
    }

    // Crank cadence strictly locked to wheel speed when pedaling on BIXI (hidden & idle on motorcycle)
    const isActivelyPedaling = !isMoto && pedaling && speedMs > 0.15;
    if (isActivelyPedaling) {
      this.crankAssembly.rotation.x -= (speedMs * clampedDt) / CRANK_METERS_PER_RAD;
    }
    // Keep both pedal platforms horizontal throughout the 360° crank stroke
    const counterRot = -this.crankAssembly.rotation.x;
    this.leftPedalPivot.rotation.x = counterRot;
    this.rightPedalPivot.rotation.x = counterRot;

    this.lastSteerAngle = steerAngle;
    this.frontAssembly.rotation.y = steerAngle;
    if (this.firstPersonSleevesGroup.visible) {
      this.updateFirstPersonSleeves(steerAngle);
    }

    // Smooth squeeze animation on brake levers + bright motorcycle LED brake-light flare
    const targetBrake = braking ? 1 : 0;
    this.brakePull += (targetBrake - this.brakePull) * Math.min(1, clampedDt * 14);
    this.leftBrakeLever.rotation.y = 0.58 - this.brakePull * 0.24;
    this.rightBrakeLever.rotation.y = -0.58 + this.brakePull * 0.24;
    if (isMoto) {
      this.motoRightLever.rotation.y = -0.58 + this.brakePull * 0.22;
      this.motoLeftLever.rotation.y = 0.58 - (speedMs < 0.6 ? 0.14 : 0);
      this.motoTaillightMat.emissiveIntensity = 1.6 + this.brakePull * 2.2;
    }

    // Smooth effort & standstill left-foot touch-down blend (like boris-bikes `feel.foot`)
    const targetEffort = isActivelyPedaling ? clamp(speedMs / 6.5, 0.3, 1.0) : 0;
    this.effortSmoothed += (targetEffort - this.effortSmoothed) * Math.min(1, clampedDt * 6);
    const targetFootDown = speedMs < 0.2 && hopY <= 0.01 ? 1 : 0;
    this.footDownBlend += (targetFootDown - this.footDownBlend) * Math.min(1, clampedDt * 5.5);
    if (this.footDownBlend < 0.002) this.footDownBlend = 0;

    // Realistic corner turn lean (deeper sporty motorcycle bank, gentle bicycle cadence sway)
    const speedLeanFactor = speedMs < 0.25 ? 0 : Math.min(1, (speedMs - 0.25) / (isMoto ? 9.5 : 6.8));
    const leanTarget = isMoto
      ? clamp(steerAngle * speedLeanFactor * 0.95, -0.34, 0.34) + this.footDownBlend * 0.055
      : steerAngle * speedLeanFactor * 0.44 + this.footDownBlend * 0.055;
    const cadenceSway =
      isActivelyPedaling && speedMs > 0.6
        ? Math.sin(this.crankAssembly.rotation.x) * 0.018 * this.effortSmoothed
        : 0;
    this.bodyLeanGroup.rotation.z +=
      (leanTarget + cadenceSway - this.bodyLeanGroup.rotation.z) * Math.min(1, clampedDt * (isMoto ? 8.5 : 10));
    if (leanTarget === 0 && cadenceSway === 0 && Math.abs(this.bodyLeanGroup.rotation.z) < 1e-4) {
      this.bodyLeanGroup.rotation.z = 0;
    }
    this.bodyLeanGroup.position.y = hopY;

    // Crisp twist-bell vibration when ringing (BIXI modes)
    if (this.bellJiggle > 0.01) {
      this.bellJiggle = Math.max(0, this.bellJiggle - clampedDt * 3.8);
      this.bellRingMesh.rotation.y = 0.55 + Math.sin(this.bellJiggle * 38) * 0.35 * this.bellJiggle;
    } else {
      this.bellJiggle = 0;
      this.bellRingMesh.rotation.y = 0.55;
    }

    // Update GPU-skinned MakeHuman rider & chest-locked guitar only when third-person visible
    if (this.riderGroup.visible && this.riderReady) {
      this.poseRider(steerAngle, speedMs);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>(this.ownedTextures);
    texs.add(this.riderBonesTex);
    if (this.riderDepthMat) mats.add(this.riderDepthMat);

    this.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of list) {
          if (!m) continue;
          mats.add(m);
          const std = m as THREE.MeshStandardMaterial;
          if (std.map) texs.add(std.map);
          if (std.emissiveMap) texs.add(std.emissiveMap);
          if (std.roughnessMap) texs.add(std.roughnessMap);
          if (std.normalMap) texs.add(std.normalMap);
        }
      }
    });

    for (const t of texs) t.dispose();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }
}
