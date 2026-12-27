import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * MakeHuman GPU-skinned crowd bridge for Montréal.
 *
 * Uses one standard Three.js `InstancedMesh` per staged body archetype (max 16 draw calls)
 * sharing a single `RGBA32F` bone/transform/palette `DataTexture` indexed by a per-instance
 * `aRow` attribute via `texelFetch`. This avoids `WEBGL_multi_draw` / `gl_DrawID` completely
 * so rendering works uniformly across every WebGL2 GPU and SwiftShader.
 */

const ATLAS_SIZE = 512;
const NB = 30; // 0..21 skeleton, 22..23 held props, 24..27 fingers, 28..29 eyes
const TEX_WIDTH = NB * 3 + 13; // 90 bone rows + 2 transform rows + 11 palette rows = 103
const PLACE_ROW_A = NB * 3; // 90: (x, y, z, scale)
const PLACE_ROW_B = NB * 3 + 1; // 91: (cos(yaw+PI), sin(yaw+PI), widthScale, 0)
const PAL_START = NB * 3 + 2; // 92..102: 11 linear RGBA slots (alpha holds roughness, +2 => woven cloth)
const PEOPLE_BASE_URL = './data/vendor/people';
const DEFAULT_MAX_PEOPLE = 256;
const MAX_UNDER_OVALS = DEFAULT_MAX_PEOPLE * 3;

const BODY_IDS = [
  'trench_woman',
  'biker_woman',
  'boss_woman',
  'puffer_woman',
  'runner_woman',
  'runner_man',
  'shopper_woman',
  'student_f',
  'student_m',
  'office_woman',
  'office_man',
  'hoodie_man',
  'bomber_man',
  'hijab_woman',
  'tourist_woman',
  'tourist_man',
] as const;

type BodyId = (typeof BODY_IDS)[number];

interface BodyJson {
  id: string;
  as: string;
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
  plateauStyle?: boolean;
  lookYaw?: number;
  nod?: number;
  sip?: number;
}

/** Baked skin tones from the 16 staged MakeHuman atlases so tinting stays natural. */
const BASE_SKIN_HEX: Record<BodyId, number> = {
  trench_woman: 0xe8bea4,
  biker_woman: 0xe6bca2,
  boss_woman: 0xdba98c,
  puffer_woman: 0xa87553,
  runner_woman: 0xdba588,
  runner_man: 0xcf9a7c,
  shopper_woman: 0x5e3d2c,
  student_f: 0xdcab8c,
  student_m: 0xd6a583,
  office_woman: 0xe0b095,
  office_man: 0xcb987c,
  hoodie_man: 0x7d543c,
  bomber_man: 0xa8754f,
  hijab_woman: 0xcf9a78,
  tourist_woman: 0xe2b394,
  tourist_man: 0xd4a083,
};

/** Non-woven outer garment slots (shell, leather, technical sports fabric). */
const SMOOTH_SLOT: Partial<Record<BodyId, number>> = {
  puffer_woman: 4,
  student_f: 4,
  biker_woman: 4,
  bomber_man: 4,
  tourist_man: 4,
  runner_man: 3,
  runner_woman: 4,
};

interface OutfitPalette {
  hair?: number;
  top?: number;
  jacket?: number;
  bottom?: number;
  shoes?: number;
  acc?: number;
  acc2?: number;
}

const NAVY = 0x26314a;
const CHAR = 0x3b3f46;
const BLK = 0x222328;
const INK = 0x18191d;
const OBSIDIAN = 0x1d1e22;
const GRAPHITE = 0x2c2e34;
const CAMEL = 0xbc9160;
const OLIVE = 0x5a5d42;
const DEN = 0x475970;
const DEN2 = 0x73869c;
const DEN3 = 0x2d333d;
const STONE = 0xc3b69b;
const BURG = 0x6f2632;
const FOREST = 0x2f483a;
const WHITE = 0xf0efe9;
const CREAM = 0xe5dbc4;
const GREY = 0x898d93;
const MUST = 0xc38b29;
const RUST = 0x9f4b2c;
const SKY = 0xb0c6db;
const PINK = 0xd6a2a5;
const TAN = 0x915c35;
const BRN = 0x4c3221;

const BODY_OUTFITS: Record<BodyId, OutfitPalette[]> = {
  office_man: [
    { hair: 0x523c2c, top: WHITE, jacket: 0x535760, bottom: 0x444851, shoes: BRN, acc: 0x7a2636 },
    { hair: 0x35261d, top: SKY, jacket: NAVY, bottom: 0x353d4e, shoes: 0x241e1b, acc: 0x31506e },
    { hair: 0x827870, top: WHITE, jacket: CAMEL, bottom: CHAR, shoes: BRN, acc: FOREST },
    { hair: 0x463223, top: CREAM, jacket: 0x645544, bottom: 0x504943, shoes: TAN, acc: MUST },
  ],
  office_woman: [
    { hair: 0x734b31, top: CREAM, jacket: CAMEL, bottom: BLK, shoes: 0x261f1c, acc: 0x9a3736, acc2: TAN },
    { hair: 0x34241a, top: GREY, jacket: 0x545d6e, bottom: DEN3, shoes: BRN, acc: CREAM, acc2: BLK },
    { hair: 0xb28855, top: WHITE, jacket: BURG, bottom: BLK, shoes: BLK, acc: GREY, acc2: BRN },
    { hair: 0x844426, top: CREAM, jacket: FOREST, bottom: STONE, shoes: TAN, acc: RUST, acc2: TAN },
  ],
  trench_woman: [
    { hair: 0xb46338, top: BLK, jacket: 0xcab28e, shoes: BLK, acc2: BLK },
    { hair: 0x664129, top: WHITE, jacket: 0x444a5a, shoes: BRN, acc2: 0x353032 },
    { hair: 0xa47f50, top: NAVY, jacket: 0x978666, shoes: TAN, acc2: BLK },
    { hair: 0x452f22, top: CREAM, jacket: 0x7c3e35, shoes: BLK, acc2: 0x312d36 },
  ],
  student_f: [
    { hair: 0x442e20, top: GREY, jacket: MUST, bottom: DEN, shoes: WHITE, acc: NAVY },
    { hair: 0x2b1e19, top: PINK, jacket: BLK, bottom: DEN2, shoes: WHITE, acc: 0x729383 },
    { hair: 0x825530, top: WHITE, jacket: 0x798fa6, bottom: BLK, shoes: 0xd6d0c2, acc: BURG },
    { hair: 0x662832, top: BLK, jacket: OLIVE, bottom: DEN, shoes: WHITE, acc: MUST },
  ],
  student_m: [
    { hair: 0x28211e, top: WHITE, jacket: OLIVE, bottom: DEN3, shoes: WHITE, acc: BLK, acc2: BLK },
    { hair: 0x28211e, top: RUST, jacket: NAVY, bottom: DEN2, shoes: 0xc6c0b2, acc: GREY, acc2: WHITE },
    { hair: 0x442f22, top: GREY, jacket: BLK, bottom: DEN, shoes: BLK, acc: FOREST, acc2: 0x7a2630 },
    { hair: 0x2a201b, top: SKY, jacket: 0xb39f79, bottom: BLK, shoes: WHITE, acc: NAVY, acc2: BLK },
  ],
  hoodie_man: [
    { hair: 0x221b18, top: GREY, bottom: BLK, shoes: WHITE, acc: BLK },
    { hair: 0x221b18, top: FOREST, bottom: BLK, shoes: WHITE, acc: CREAM },
    { hair: 0x261f1b, top: BURG, bottom: CHAR, shoes: 0xb8b4aa, acc: BLK },
    { hair: 0x221b18, top: CREAM, bottom: OLIVE, shoes: WHITE, acc: NAVY },
  ],
  puffer_woman: [
    { hair: 0x35251d, top: BLK, jacket: 0x2e3035, bottom: BLK, shoes: WHITE },
    { hair: 0x442c20, top: GREY, jacket: 0x877968, bottom: BLK, shoes: 0xd6d0c2 },
    { hair: 0x2a1e18, top: WHITE, jacket: NAVY, bottom: CHAR, shoes: WHITE },
    { hair: 0x63402a, top: BLK, jacket: 0x6d424c, bottom: BLK, shoes: BLK },
    { hair: 0x35251d, top: BLK, jacket: 0x4a5e4f, bottom: BLK, shoes: WHITE },
  ],
  hijab_woman: [
    { top: BLK, jacket: 0x464a56, bottom: BLK, shoes: BLK, acc: 0xc9a79d, acc2: BLK },
    { top: CREAM, jacket: 0x987d5e, bottom: BRN, shoes: BRN, acc: CREAM, acc2: TAN },
    { top: BLK, jacket: BLK, bottom: BLK, shoes: BLK, acc: 0x4a666f, acc2: BURG },
    { top: NAVY, jacket: NAVY, bottom: DEN3, shoes: BLK, acc: 0x8c97a6, acc2: BRN },
  ],
  runner_man: [
    { hair: 0x725234, top: 0x3780ac, bottom: BLK, shoes: 0xe66f38, acc2: BLK },
    { hair: 0x35261d, top: 0xd6cf38, bottom: NAVY, shoes: 0x4595ca, acc2: 0x30333a },
    { hair: 0x96754c, top: 0xc44434, bottom: CHAR, shoes: WHITE, acc2: BLK },
  ],
  runner_woman: [
    { hair: 0xbf955a, jacket: 0xd66674, bottom: BLK, shoes: WHITE, acc: BLK },
    { hair: 0x553825, jacket: 0x52a294, bottom: 0x30333a, shoes: 0xdf4c86, acc: WHITE },
    { hair: 0x844626, jacket: BLK, bottom: 0x4c3c5a, shoes: 0xd6cf38, acc: BLK },
  ],
  tourist_man: [
    { hair: 0x94867a, top: 0x96b0cc, jacket: 0xac362c, bottom: STONE, shoes: GREY, acc: CHAR, acc2: NAVY },
    { hair: 0xb2aaa2, top: CREAM, jacket: 0x2f5c86, bottom: 0x666052, shoes: BRN, acc: 0x475645, acc2: CREAM },
    { hair: 0x826a4b, top: 0xb4c4a4, jacket: 0x506438, bottom: DEN, shoes: GREY, acc: BLK, acc2: OLIVE },
  ],
  tourist_woman: [
    { hair: 0x2b231f, top: WHITE, jacket: DEN2, bottom: STONE, shoes: WHITE, acc: TAN },
    { hair: 0x462d21, top: 0xedd5c5, jacket: DEN, bottom: WHITE, shoes: 0xd6d0c2, acc: BLK },
    { hair: 0x643c25, top: WHITE, jacket: 0x96a5b2, bottom: BLK, shoes: BLK, acc: MUST },
  ],
  shopper_woman: [
    { hair: 0x261c18, top: BLK, jacket: 0xbf9f78, bottom: 0x7a303d, shoes: BLK, acc: BLK, acc2: BLK },
    { hair: 0x261c18, top: CREAM, jacket: 0x7c8796, bottom: 0x405d79, shoes: BRN, acc: TAN, acc2: 0x352c2e },
    { hair: 0x33221a, top: MUST, jacket: 0x58766c, bottom: 0xad8d54, shoes: TAN, acc: CREAM, acc2: BRN },
  ],
  bomber_man: [
    { top: WHITE, jacket: OLIVE, bottom: DEN, shoes: WHITE, hair: 0x27201c },
    { top: GREY, jacket: BLK, bottom: DEN3, shoes: BLK, hair: 0x27201c },
    { top: WHITE, jacket: BURG, bottom: BLK, shoes: WHITE, hair: 0x463024 },
    { top: BLK, jacket: NAVY, bottom: DEN2, shoes: 0xb6b2a8, hair: 0x27201c },
  ],
  biker_woman: [
    { hair: 0xe6d0a6, top: WHITE, jacket: 0x2b2c30, bottom: BLK, shoes: BLK, acc: BLK },
    { hair: 0xc4728a, top: BLK, jacket: 0x2b2c30, bottom: DEN3, shoes: BLK, acc: BURG },
    { hair: 0x563c2c, top: GREY, jacket: 0x663826, bottom: DEN, shoes: BRN, acc: BRN },
  ],
  boss_woman: [
    { hair: 0xd6b47e, top: WHITE, jacket: 0x303238, bottom: 0x36383e, shoes: BLK, acc: TAN },
    { hair: 0xac8656, top: BLK, jacket: 0xd0c4b0, bottom: BLK, shoes: BLK, acc: BLK },
    { hair: 0x845636, top: CREAM, jacket: 0x4a5974, bottom: NAVY, shoes: BRN, acc: BURG },
  ],
};

/** Plateau Mont-Royal black-on-black minimalist outfits. */
const PLATEAU_OUTFITS: OutfitPalette[] = [
  { top: INK, jacket: OBSIDIAN, bottom: INK, shoes: 0x1a1b1f, acc: 0x32343b, acc2: 0x1f2024 },
  { top: BLK, jacket: GRAPHITE, bottom: INK, shoes: 0x202126, acc: 0x56232c, acc2: INK },
  { top: 0x292b31, jacket: INK, bottom: OBSIDIAN, shoes: 0x1c1d21, acc: 0x3a3c42, acc2: 0x242529 },
  { top: OBSIDIAN, jacket: 0x24262c, bottom: BLK, shoes: 0xd8d6d0, acc: 0x2c2e34, acc2: INK },
  { top: 0x34363c, jacket: INK, bottom: INK, shoes: 0x191a1e, acc: 0x444240, acc2: 0x232428 },
];

/** Authentic Montréal skin tones: ~65% fair-to-olive Québécois/European, ~35% diverse Montréalais. */
const QUEBECOIS_SKINS = [0xf0cbb4, 0xe8bfa3, 0xe2b495, 0xdba98c, 0xd4a083, 0xcf9b7d, 0xc89373];
const DIVERSE_SKINS = [
  0xc68f68, 0xbd855d, // Maghrebi / Mediterranean olive-bronze
  0xebd0b0, 0xe1bf9a, // East Asian warm ivory-to-gold
  0xaf7b52, 0x8c5b3b, // South Asian warm tan-to-rich brown
  0xc48c60, 0xa8714a, // Latino golden-olive-to-bronze
  0x6f4832, 0x5a3927, 0x462c1e, // Black / Haitian-Montréalais deep brown
];

const DARK_HAIR_TONES = [0x1c1816, 0x26201c, 0x332720, 0x463224, 0x161414];
const LIGHT_HAIR_TONES = [0x6e4a30, 0x8f623c, 0xb88f58, 0x9c4d2e, 0x4f3a2a, 0xc8ab7a];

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
// 30-bone procedural pose engine (ported from boris-bikes/src/people/pose.js)
// ---------------------------------------------------------------------------

interface HoldPose {
  p: [number, number, number];
  n: [number, number, number];
  e: [number, number, number];
  f: [number, number, number];
}

const HOLD: Record<string, HoldPose> = {
  phone: { p: [-0.09, -0.19, 0.3], n: [-0.25, 0.55, -0.8], e: [0.55, -1, -0.25], f: [-0.45, 0.55, 0.7] },
  coffee: { p: [-0.05, -0.24, 0.27], n: [-1, 0, 0.1], e: [0.35, -1, -0.35], f: [-0.35, 0.15, 0.9] },
  sip: { p: [-0.13, 0.06, 0.2], n: [-0.6, 0.1, -0.75], e: [0.8, -1, 0.2], f: [-0.6, 0.65, 0.2] },
  pocket: { p: [0.03, -0.47, 0.05], n: [-1, 0, -0.1], e: [0.8, 0, -0.9], f: [-0.45, -0.85, 0.25] },
  talk: { p: [-0.02, -0.2, 0.27], n: [-0.6, 0.75, 0.1], e: [0.4, -1, -0.3], f: [-0.2, 0.35, 0.9] },
  wave: { p: [0.22, 0.28, 0.24], n: [0.1, 0.0, -1.0], e: [0.95, -0.35, 0.15], f: [0.15, 1.0, 0.2] },
  lap: { p: [-0.06, -0.42, 0.27], n: [0, -1, 0], e: [0.8, -0.2, -0.6], f: [-0.3, -0.3, 0.9] },
};

const GRIP: Record<string, [number, number]> = {
  phone: [-0.3, -0.35],
  coffee: [0.3, 0.75],
  pocket: [0.1, 0.15],
  talk: [-0.12, 0.02],
  wave: [-0.18, -0.12],
  lap: [0.05, 0.1],
};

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
  go: number,
  idle: number,
  sd: number,
): void {
  const sg = k ? 1 : -1;
  const fw = Math.max(0, -sw);
  const out = hash1(sd + 31 + k);
  euler3(
    -sw * (run ? 0.75 : 0.4) - 0.02 * go + (run ? -0.05 : 0),
    0,
    sg * (run ? 0.02 : -0.075 + 0.03 * idle * out),
    t1,
  );
  mul3(R_MATS[3], t1, R_MATS[a]);
  childPos(a, f, J);
  euler3(
    run ? 1.35 - sw * 0.35 : 0.13 + 0.1 * out + fw * 0.32,
    sg * (run ? 0.5 : 0.22 + 0.15 * out),
    0,
    t1,
  );
  mul3(R_MATS[a], t1, R_MATS[f]);
  childPos(f, h, J);
  euler3(run ? 0.1 : 0.06 - sw * 0.1, sg * (run ? 0 : 0.7), 0, t1);
  mul3(R_MATS[f], t1, R_MATS[h]);
}

/** Full two-step stride length (m) at speed `v` (m/s). */
export function stride(v: number, H = 1.75, gait = 1): number {
  return (
    (v > 2.1 ? 0.62 + v * 0.62 : 1.36 * Math.sqrt(Math.max(0.05, v) / 1.32)) *
    (H / 1.75) *
    gait
  );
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
  const st = run ? 0.36 : 0.615;
  const odd = (i: number) => hash1(sd * 1.7 + i) * 2 - 1;
  const idle = 1 - go;
  const shiftPhase = Math.sin(t * 0.13 + sd * 7);
  const shift = shiftPhase > 0 ? 1 : -1;
  const w0 = shift * smoothstep(-0.35, 0.35, shiftPhase * shift) * idle;

  let hipY = 9;
  let low = 9;

  for (let k = 0; k < 2; k++) {
    const sg = k ? 1 : -1;
    const i = k ? 18 : 14;
    const A = J[i + 2];
    const u = (ph + (k ? 0.5 : 0)) % 1;
    const T = footStates[k];
    const reachZ = S * (st / 2 - (run ? 0 : 0.045));
    const xWalk = A[0] * (run ? 0.55 : mix(1, 0.72, go));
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

    if (u < st) {
      pitch =
        u < 0.1
          ? land * (1 - smoothstep(0, 0.1, u))
          : off * Math.pow(smoothstep(st * 0.6, st + 0.02, u), 1.25);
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
      y =
        y0 * (1 - smoothstep(0, 0.8, q)) +
        y1 * smoothstep(0.2, 1, q) +
        (run ? 0.3 : 0.075 * clamp(v, 0.4, 1.4)) *
          Math.sin(PI * q) *
          (run ? 1 : 1 - q * 0.45) +
        (run ? 0.12 : 0.05 * clamp(v, 0.4, 1.4)) * Math.sin(PI * Math.min(1, q * 1.7));
      pitch = mix(off, land + 0.12 * Math.sin(PI * q), smoothstep(0, 0.72, q));
      T.on = 0;
      T.toe = pitch > 0 ? pitch : pitch * smoothstep(0, 0.3, q);
    }

    const ix = A[0] * mix(1.02, 1.3, hash1(sd + 3));
    const iz = sg * (hash1(sd + 5) - 0.5) * 0.13;
    const fr = sg === Math.sign(w0) ? 0 : Math.abs(w0);
    T.x = mix(ix, xWalk, go);
    T.y = mix(A[1], y, go);
    T.z = mix(iz + 0.01, z + 0.012, go);
    T.p = pitch * go;
    T.yaw = mix(-sg * (0.12 + fr * 0.12), -sg * (0.075 + 0.055 * odd(11)), go);

    if (s.sit > 0) {
      T.x = A[0] * (1.05 + 0.5 * hash1(sd + 2));
      T.y = A[1];
      T.z = -0.36 * K - 0.1 * hash1(sd + k * 3);
      T.p = 0;
      T.toe = 0;
      T.yaw = -sg * 0.1;
    }

    const hx = J[i][0] - T.x;
    const L =
      leg *
      (run
        ? T.on
          ? 0.955
          : 1.1
        : mix(sg === Math.sign(w0) || !w0 ? 0.9985 : 0.996 - 0.012 * fr, T.on ? 0.9975 : 1.2, go));
    hipY = softMin(
      hipY,
      T.y + Math.sqrt(Math.max(0.1, L * L - hx * hx - T.z * T.z)),
      run ? 0.03 : 0.016 * go + 0.002,
    );
  }

  const u2 = ph * TAU;
  const D = clamp(v / 1.35, 0, 1.4) * go;
  if (low < 9) {
    hipY = mix(
      hipY,
      softMin(
        hipY,
        low +
          0.045 * K * clamp(v / 1.3, 0.3, 1.2) * (1 + 0.2 * odd(12)) * (0.5 - 0.5 * Math.cos(u2 * 2 - 0.55)) -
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

  const drop = J[0][1] - J[14][1];
  P_VECS[0][0] = J[0][0] + -Math.sin(u2 + 0.3) * 0.019 * go + w0 * 0.032;
  P_VECS[0][1] = (s.sit > 0 ? s.sit + 0.085 * K : hipY) + drop;
  P_VECS[0][2] = J[0][2] + (s.sit > 0 ? 0.1 * K : -0.012 * go) + s.stoop * 0.03;

  const lean = (run ? 0.13 : 0.025) * go + s.stoop * 0.5;
  const breathe = Math.sin(t * 1.5 + sd * 9) * 0.006;
  const yawP = -Math.cos(u2 - 0.1) * 0.1 * D * (1 + 0.35 * odd(13));
  const list = -Math.sin(u2 + 0.1) * 0.058 * D * (1 + 0.5 * odd(14)) + w0 * 0.075;

  euler3(-(lean * 0.25) + (s.sit > 0 ? 0.12 : 0.03), yawP, list, R_MATS[0]);
  euler3(-lean * 0.5 + breathe, -yawP * 0.4, -list * 0.2, t1);
  setMat(R_MATS[1], t1);
  childPos(0, 1, J);
  euler3(-lean * 0.85, -yawP * 0.7, list * -0.35 + w0 * 0.02, R_MATS[2]);
  childPos(1, 2, J);
  euler3(-lean - s.stoop * 0.45 - breathe, -yawP * 1.25, -list * 0.55, R_MATS[3]);
  childPos(2, 3, J);

  const ly = clamp(s.look, -1.25, 1.25);
  const np = s.nod + s.stoop * 0.2 + Math.sin(t * 0.7 + sd * 5) * 0.012 * idle;
  euler3(-lean * 0.3 - np * 0.45 - s.stoop * 0.55, ly * 0.42, 0, R_MATS[4]);
  childPos(3, 4, J);
  euler3(
    -np + Math.cos(u2 * 2 - 0.3) * 0.012 * D,
    ly + Math.sin(t * 0.31 + sd * 3) * 0.06 * idle - yawP * 0.12,
    Math.sin(t * 0.23 + sd) * 0.02 + odd(15) * 0.025 - list * 0.15,
    R_MATS[5],
  );
  childPos(4, 5, J);

  // Legs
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

  // Arms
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
    if (!hold && own > 0.01) hold = HOLD.talk;

    euler3(0, -sg * sw * 0.05, 0, t1);
    mul3(R_MATS[3], t1, R_MATS[c]);
    childPos(3, c, J);
    childPos(c, a, J);

    const part = !!hold && own < 0.99;
    if (!hold || part) looseArm(J, k, a, f, h, sw, run, go, idle, sd);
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

  // Held prop anchor bones (22 right hand, 23 left hand)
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
    if (name === 'phone') setMat(R_MATS[22 + k], m);
    else if (name === 'coffee') euler3(s.sip * 0.75, 0, 0, R_MATS[22 + k]);
    else euler3(0, 0, 0, R_MATS[22 + k]);
  }

  // Fingers (24..25 left, 26..27 right)
  for (let k = 0; k < 2; k++) {
    const h = k ? 13 : 9;
    const a = 24 + k * 2;
    const F = b.fing?.[k];
    const name = k ? s.R : s.L;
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

function writePersonPalette(
  out: Float32Array,
  offset: number,
  body: BodyData,
  seed: number,
  plateauStyle: boolean,
): void {
  const outfits = plateauStyle ? PLATEAU_OUTFITS : BODY_OUTFITS[body.id];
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

async function decodeAtlasPixels(b64: string, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const blob = new Blob([fromBase64(b64)], { type: 'image/webp' });
  const bm = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  try {
    let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(ATLAS_SIZE, height);
      ctx = c.getContext('2d', { willReadFrequently: true });
    } else {
      const c = document.createElement('canvas');
      c.width = ATLAS_SIZE;
      c.height = height;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) throw new Error('2D canvas context unavailable for atlas decode');
    ctx.drawImage(bm, 0, 0);
    const img = ctx.getImageData(0, 0, ATLAS_SIZE, height);
    return new Uint8Array(img.data.slice().buffer);
  } finally {
    bm.close();
  }
}

function packAuxAtlas(stacked: Uint8Array): Uint8Array<ArrayBuffer> {
  const n = ATLAS_SIZE * ATLAS_SIZE * 4;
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

function nowSec(): number {
  return typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;
}

// ---------------------------------------------------------------------------
// Public Bridge Class
// ---------------------------------------------------------------------------

export class MumbaiCrowdBridge {
  readonly root = new THREE.Group();

  private readonly maxPeople: number;
  private readonly boneData: Float32Array;
  private readonly bonesTex: THREE.DataTexture;
  private readonly entries = new Map<BodyId, BodyEntry>();
  private readonly entryList: BodyEntry[] = [];
  private readonly identityMat = new THREE.Matrix4();
  private weaveTex: THREE.DataTexture | null = null;
  private underMesh: THREE.InstancedMesh | null = null;
  private underGeo: THREE.BufferGeometry | null = null;
  private underMat: THREE.MeshBasicMaterial | null = null;
  private underCount = 0;
  private activeRow = 0;
  private frameTime = 0;
  private loadPromise: Promise<void> | null = null;
  private _ready = false;
  private disposed = false;

  get isReady(): boolean {
    return this._ready;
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

  private async loadAllBodies(): Promise<void> {
    try {
      await MeshoptDecoder.ready;
    } catch {
      return;
    }
    if (this.disposed) return;

    this.weaveTex = createWeaveTexture();
    this.initContactShadows();

    const results = await Promise.allSettled(BODY_IDS.map((id) => this.loadSingleBody(id)));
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

    this._ready = this.entryList.length > 0;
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

  private async loadSingleBody(id: BodyId): Promise<BodyEntry | null> {
    const resp = await fetch(`${PEOPLE_BASE_URL}/${id}.json`);
    if (!resp.ok) return null;
    const j = (await resp.json()) as BodyJson;
    if (this.disposed) return null;

    const totalIdx = j.idx[0] + j.idx[1] + j.idx[2];
    const vertBytes = new Uint8Array(j.n * 24);
    const idxBytes = new Uint8Array(totalIdx * 4);
    MeshoptDecoder.decodeGltfBuffer(vertBytes, j.n, 24, fromBase64(j.v), 'ATTRIBUTES');
    MeshoptDecoder.decodeGltfBuffer(idxBytes, totalIdx, 4, fromBase64(j.i), 'TRIANGLES');

    const [albedoRaw, auxStacked] = await Promise.all([
      decodeAtlasPixels(j.a, ATLAS_SIZE),
      decodeAtlasPixels(j.x, ATLAS_SIZE * 4),
    ]);
    if (this.disposed) return null;

    const auxRaw = packAuxAtlas(auxStacked);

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
    const lod0Idx = fullIdx.slice(0, j.idx[0]);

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
    geo.setIndex(new THREE.BufferAttribute(lod0Idx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1e6, -50, -1e6), new THREE.Vector3(1e6, 200, 1e6));

    const albedoTex = new THREE.DataTexture(albedoRaw, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
    albedoTex.magFilter = THREE.LinearFilter;
    albedoTex.generateMipmaps = true;
    albedoTex.anisotropy = 4;
    albedoTex.flipY = false;
    albedoTex.needsUpdate = true;

    const auxTex = new THREE.DataTexture(auxRaw, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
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

    const baseSkinHex = BASE_SKIN_HEX[id];
    const body: BodyData = {
      id,
      H: j.H,
      J: j.J,
      fing: j.fing ?? null,
      eyes: j.eyes ?? null,
      baseSkinHex,
      darkBakedSkin: id === 'shopper_woman' || id === 'hoodie_man',
      smoothSlot: SMOOTH_SLOT[id] ?? -1,
      gait: 1,
      stoop: 0,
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
    const sip = hasCup ? clamp(spec.sip ?? 0, 0, 1) : 0;

    let leftArm: string | null = null;
    let rightArm: string | null = null;
    if (hasCup) leftArm = 'coffee';
    else if (sitting) leftArm = 'lap';
    else if (go < 0.25 && hash2(spec.seed, 61) < 0.22) leftArm = 'pocket';

    if (waving) rightArm = 'wave';
    else if (hasPhone) rightArm = 'phone';
    else if (sitting) rightArm = 'lap';
    else if (go < 0.25 && hash2(spec.seed, 67) < 0.22) rightArm = 'pocket';

    const nod = spec.nod !== undefined ? spec.nod : hasPhone && !waving ? 0.28 : 0;
    const look = clamp(spec.lookYaw ?? 0, -1.25, 1.25);
    const eye = clamp((spec.lookYaw ?? 0) - look, -0.45, 0.45);
    const gest =
      !waving && !hasPhone && !hasCup && go < 0.3 && hash2(spec.seed, 73) < 0.3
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
        eyeUp: hasPhone ? -0.22 : 0,
        gest,
        up: hasPhone ? 1 : 0,
        sit: sitting ? 0.45 : 0,
        stoop: body.stoop,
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
    this.bonesTex.dispose();
  }
}
