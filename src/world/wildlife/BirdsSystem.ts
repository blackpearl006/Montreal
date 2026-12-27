import * as THREE from 'three';
import { isInOldPortWater, isOnOldPortQuayDeck, OLD_PORT_QUAY_Y } from '../oldPort';

/**
 * Ultra-realistic GPU-instanced Montréal birdlife:
 * - Ring-billed Gulls (Larus delawarensis): soaring thermal/flap-glide flocks over Old Port,
 *   La Grande Roue, Science Centre, Lachine Canal & Mount Royal, plus perched quay gulls.
 * - Rock Pigeons (Columba livia): painted feather-atlas blue-bar, chequer, dark, ash-red & pied
 *   morphs with iridescent emerald/violet neck sheen, ground pecking & head-bob walking in parks
 *   and plazas, plus startled explosive flapping flight and ambient wheeling flocks.
 *
 * Sculpted organic lofted bird geometry, painted feather texture atlas, iridescent neck shader,
 * and articulated soaring/flapping wing cycles adapted from boris-bikes (MIT)
 * (`src/models/pigeon.js`, `src/models/gull.js`) and customized for Montréal species.
 */

interface GullAgent {
  cx: number;
  cz: number;
  baseY: number;
  radius: number;
  speed: number;
  phase: number;
  scale: number;
  bobAmp: number;
  cycleOffset: number;
  flapRate: number;
}

interface PerchedGullAgent {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  phase: number;
}

interface PigeonAgent {
  homeX: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetYaw: number;
  walkDirX: number;
  walkDirZ: number;
  walkDist: number;
  walkSpeed: number;
  walkBlend: number;
  peckPhase: number;
  coatMorph: number; // -2..+2
  scale: number;
  flutterTimer: number;
  flutterDur: number;
  flutterStartX: number;
  flutterStartZ: number;
  flutterPeakX: number;
  flutterPeakZ: number;
  flutterPeakY: number;
  baseGroundY: number;
  ambientFlyer: boolean;
  orbitRadius: number;
  orbitSpeed: number;
  orbitAlt: number;
}

// ============================================================================
// Montréal Flocks & Grounded Colonies
// ============================================================================

const GULL_FLOCKS: ReadonlyArray<{ cx: number; cz: number; alt: number; count: number; radius: number }> = [
  // La Grande Roue & Old Port / Bassin Bonsecours
  { cx: 1482.3, cz: -355.6, alt: 30, count: 14, radius: 62 },
  // Old Port Science Centre & Clock Tower harbor sky (lower & mid-altitude right over Old Port view!)
  { cx: 1245.0, cz: -32.0, alt: 16, count: 14, radius: 48 },
  // Old Montreal shoreline / Place Jacques-Cartier
  { cx: 1285.0, cz: -395.0, alt: 32, count: 8, radius: 68 },
  // Lachine Canal waterfront (gliding cleanly over the canal water & bridges!)
  { cx: 726.0, cz: 1682.0, alt: 15, count: 12, radius: 52 },
  // Mount Royal Chemin Olmsted overlook thermals (visible from Mount Royal spot!)
  { cx: -1060.0, cz: -825.0, alt: 28, count: 10, radius: 62 },
  // Mount Royal Kondiaronk lookout thermals
  { cx: -1450.0, cz: 110.0, alt: 52, count: 7, radius: 80 },
];

const PERCHED_GULL_SPOTS: ReadonlyArray<{ x: number; z: number; count: number; spread: number }> = [
  // Old Port Science Centre & IMAX dry quay promenade (off-center along quay edge)
  { x: 1234.0, z: -10.0, count: 5, spread: 7 },
  // Old Port west promenade by La Grande Roue footbridge
  { x: 1412.0, z: -360.0, count: 4, spread: 7 },
  // Lachine Canal emerald grass bank to the RIGHT of the bike path (never blocking cyclists!)
  { x: 713.5, z: 1697.5, count: 4, spread: 4.5 },
];

const PIGEON_PLAZAS: ReadonlyArray<{ x: number; z: number; count: number; spread: number }> = [
  // Place Jacques-Cartier / Rue Saint-Paul Est
  { x: 1154.7, z: -311.2, count: 16, spread: 16 },
  // Old Port Science Centre & IMAX dry plaza (right ahead of Old Port spot!)
  { x: 1226.0, z: -4.0, count: 12, spread: 9 },
  { x: 1266.0, z: 24.0, count: 8, spread: 10 },
  // Old Port paved west promenade by La Grande Roue footbridge
  { x: 1410.0, z: -362.0, count: 8, spread: 9 },
  // McGill University Lower Field lawns inside Roddick Gates (cleanly off the central drive!)
  { x: -552.0, z: 126.0, count: 10, spread: 7 },
  { x: -548.0, z: 109.0, count: 10, spread: 7 },
  { x: -600.0, z: 75.0, count: 10, spread: 15 },
  // Mount Royal Chemin Olmsted grassy verge (visible from Mount Royal spot!)
  { x: -1094.0, z: -866.0, count: 8, spread: 6 },
  // Lachine Canal emerald grass park bank to the right of bike path
  { x: 707.5, z: 1696.5, count: 8, spread: 4.5 },
  // Complexe Desjardins / Place des Arts plaza
  { x: 180.0, z: -290.0, count: 12, spread: 16 },
  // Concordia University Guy-Concordia plaza
  { x: -835.0, z: 940.0, count: 10, spread: 16 },
  // Downtown Square Dorchester / McGill College
  { x: -195.0, z: 340.0, count: 8, spread: 12 },
];

const AMBIENT_FLYING_PIGEONS: ReadonlyArray<{ cx: number; cz: number; alt: number; count: number; radius: number }> = [
  // Wheeling flock over Old Port plaza
  { cx: 1240.0, cz: -18.0, alt: 10, count: 5, radius: 22 },
  // Wheeling flock over McGill Lower Field
  { cx: -555.0, cz: 112.0, alt: 11, count: 5, radius: 24 },
  // Wheeling flock over Place Jacques-Cartier
  { cx: 1154.0, cz: -310.0, alt: 12, count: 4, radius: 20 },
];

// ============================================================================
// Deterministic Math & Procedural Geometry Helpers
// ============================================================================

function hash2(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function hexCss(h: number): string {
  return '#' + h.toString(16).padStart(6, '0');
}

function applyTransform(
  g: THREE.BufferGeometry,
  opts: { at?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] | number },
): THREE.BufferGeometry {
  const at = opts.at ?? [0, 0, 0];
  const rot = opts.rot ?? [0, 0, 0];
  const sc = opts.scale ?? 1;
  const sVec = Array.isArray(sc) ? new THREE.Vector3(sc[0], sc[1], sc[2]) : new THREE.Vector3(sc, sc, sc);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(at[0], at[1], at[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    sVec,
  );
  const neg = m.determinant() < 0;
  g.applyMatrix4(m);
  if (neg) {
    // Flip triangle winding after negative mirror scale
    for (const attr of Object.values(g.attributes)) {
      const itemSize = attr.itemSize;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < itemSize; k++) {
          const p = (i + 1) * itemSize + k;
          const q = (i + 2) * itemSize + k;
          const tmp = arr[p];
          arr[p] = arr[q];
          arr[q] = tmp;
        }
      }
      attr.needsUpdate = true;
    }
  }
  return g;
}

function mergeAttributeGeos(geos: THREE.BufferGeometry[], attrNames: string[]): THREE.BufferGeometry {
  let totalVerts = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  for (const name of attrNames) {
    const first = geos[0].attributes[name];
    if (!first) continue;
    const itemSize = first.itemSize;
    const buf = new Float32Array(totalVerts * itemSize);
    let offset = 0;
    for (const g of geos) {
      const attr = g.attributes[name];
      if (attr) {
        buf.set(attr.array as Float32Array, offset * itemSize);
      }
      offset += g.attributes.position.count;
    }
    out.setAttribute(name, new THREE.BufferAttribute(buf, itemSize));
  }
  for (const g of geos) g.dispose();
  out.computeBoundingSphere();
  return out;
}

// ============================================================================
// PART 1: Ring-Billed Gull (Larus delawarensis) — Soaring & Perched Geometries
// ============================================================================

const GULL_WHITE = 0xf4f4f0;
const GULL_GREY = 0x9aa6b2;
const GULL_BLACK = 0x181a1f;
const GULL_YELLOW_BILL = 0xecc132;
const GULL_RING_BLACK = 0x16171a;
const GULL_LEG_YELLOW = 0xc5bf54;

const GULL_SHOULDER_X = 0.04;
const GULL_SHOULDER_Y = 0.034;
const GULL_SHOULDER_Z = -0.05;
const GULL_WRIST_X = 0.215; // relative to shoulder => total X = 0.255

type GullColorFn = (i: number, j: number, mid: THREE.Vector3) => number | [number, number];

function gullSurf(
  rows: [number, number, number][][],
  colFn: GullColorFn,
  outDir: [number, number, number] | ((mid: THREE.Vector3) => [number, number, number]),
  closed = false,
): THREE.BufferGeometry {
  const m = rows[0].length;
  const tris: Array<{ t: [number, number, number][]; n: THREE.Vector3; i: number; j: number; mid: THREE.Vector3 }> = [];
  const key = (p: [number, number, number]) =>
    `${Math.round(p[0] * 2e5)},${Math.round(p[1] * 2e5)},${Math.round(p[2] * 2e5)}`;
  const normMap = new Map<string, THREE.Vector3>();
  let side = 0;

  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < (closed ? m : m - 1); j++) {
      const a = rows[i][j];
      const b = rows[i][(j + 1) % m];
      const c = rows[i + 1][j];
      const d = rows[i + 1][(j + 1) % m];
      for (const tri of [
        [a, b, c],
        [b, d, c],
      ]) {
        const p = new THREE.Vector3(...tri[0]);
        const q = new THREE.Vector3(...tri[1]);
        const r = new THREE.Vector3(...tri[2]);
        const n = q.clone().sub(p).cross(r.clone().sub(p));
        if (n.length() < 1e-9) continue;
        const mid = p.add(q).add(r).divideScalar(3);
        const oArr = typeof outDir === 'function' ? outDir(mid) : outDir;
        side += n.dot(new THREE.Vector3(...oArr));
        tris.push({ t: tri as [number, number, number][], n, i, j, mid });
      }
    }
  }
  if (side < 0) {
    for (const f of tris) {
      f.t.reverse();
      f.n.negate();
    }
  }
  for (const f of tris) {
    for (const pt of f.t) {
      const k = key(pt);
      const cur = normMap.get(k);
      if (cur) cur.add(f.n);
      else normMap.set(k, f.n.clone());
    }
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const tmpCol = new THREE.Color();
  for (const f of tris) {
    const cv = colFn(f.i, f.j, f.mid);
    const [hex, mult = 1] = Array.isArray(cv) ? cv : [cv];
    tmpCol.set(hex).multiplyScalar(mult);
    for (const pt of f.t) {
      pos.push(pt[0], pt[1], pt[2]);
      const nv = normMap.get(key(pt))!.clone().normalize();
      nor.push(nv.x, nv.y, nv.z);
      col.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function gullLoft(
  rings: [number, number, number, number][],
  seg: number,
  colFn: GullColorFn,
): THREE.BufferGeometry {
  const cap = (q: [number, number, number, number]): [number, number, number][] =>
    Array.from({ length: seg }, () => [0, q[0], q[1]]);
  const centerYAtZ = (z: number): number => {
    let i = 0;
    while (i < rings.length - 2 && (rings[i + 1][1] - z) * Math.sign(rings[1][1] - rings[0][1]) < 0) i++;
    const a = rings[i];
    const b = rings[i + 1];
    return lerp(a[0], b[0], clamp((z - a[1]) / (b[1] - a[1] || 1e-6), 0, 1));
  };
  const rows: [number, number, number][][] = [
    cap(rings[0]),
    ...rings.map(([y, z, rx, ry]) =>
      Array.from({ length: seg }, (_, j): [number, number, number] => {
        const a = ((j + 0.5) / seg) * Math.PI * 2;
        return [Math.cos(a) * rx, y + Math.sin(a) * ry, z];
      }),
    ),
    cap(rings[rings.length - 1]),
  ];
  return gullSurf(rows, colFn, (p) => [p.x, p.y - centerYAtZ(p.z), 0], true);
}

function makeRodGeo(
  a: [number, number, number],
  b: [number, number, number],
  r1: number,
  r2: number,
  hex: number,
  seg = 5,
): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const g0 = new THREE.CylinderGeometry(r2, r1, d.length(), seg);
  g0.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  const mid = A.add(B).multiplyScalar(0.5);
  g0.translate(mid.x, mid.y, mid.z);
  const g = g0.index ? g0.toNonIndexed() : g0;
  if (g !== g0) g0.dispose();
  if (!g.attributes.normal) g.computeVertexNormals();
  const c = new THREE.Color(hex);
  const count = g.attributes.position.count;
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function attachGullRigAttr(
  g: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number) => [number, number, number, number],
): THREE.BufferGeometry {
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const v = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    arr[i * 4] = v[0];
    arr[i * 4 + 1] = v[1];
    arr[i * 4 + 2] = v[2];
    arr[i * 4 + 3] = v[3];
  }
  g.setAttribute('aWing', new THREE.BufferAttribute(arr, 4));
  return g;
}

function buildGullHeadParts(): THREE.BufferGeometry[] {
  // Lofted white head + Ring-billed Gull yellow hooked bill with iconic crisp BLACK RING!
  const H: [number, number, number, number][] = [
    [-0.006, 0.031, 0.01, 0.011],
    [-0.003, 0.024, 0.0195, 0.0215],
    [0.0005, 0.006, 0.0268, 0.0285],
    [0.001, -0.014, 0.0255, 0.0275],
    [-0.003, -0.034, 0.0175, 0.02],
    [-0.0055, -0.047, 0.0105, 0.0135],
  ];
  const skull = gullLoft(H, 10, (_i, _j, p) => [GULL_WHITE, 0.92 + 0.08 * clamp((p.y + 0.03) / 0.03, 0, 1)]);

  // Upper bill: bright yellow with crisp black subterminal ring (z in [-0.091, -0.077]) & pale yellow tip
  const upperBill = gullLoft(
    [
      [-0.0055, -0.041, 0.0082, 0.0102],
      [-0.0055, -0.06, 0.0065, 0.0086],
      [-0.0052, -0.075, 0.0056, 0.0076],
      [-0.0064, -0.085, 0.005, 0.007],
      [-0.009, -0.093, 0.0042, 0.0062],
      [-0.0155, -0.1, 0.0016, 0.0032],
    ],
    7,
    (i, _j, p) => {
      if (i === 3 || i === 4) return GULL_RING_BLACK;
      if (i >= 5) return 0xf2df9e;
      return [GULL_YELLOW_BILL, p.y < -0.01 ? 0.78 : 1.0];
    },
  );

  // Lower mandible with matching black ring band
  const lowerBill = gullLoft(
    [
      [-0.0135, -0.038, 0.0074, 0.0044],
      [-0.0145, -0.07, 0.0056, 0.0046],
      [-0.016, -0.081, 0.005, 0.0055],
      [-0.014, -0.092, 0.002, 0.0022],
    ],
    6,
    (i) => (i === 2 ? GULL_RING_BLACK : GULL_YELLOW_BILL),
  );

  // Pale golden-yellow iris eyes with dark pupil & fierce brow
  const at = new THREE.Vector3(0.0235, 0.0075, -0.0165);
  const nx = new THREE.Vector3(0.93, 0.22, -0.3).normalize();
  const ax = new THREE.Vector3(0, 0, -1).addScaledVector(nx, nx.z).normalize();
  const ay = nx.clone().cross(ax).normalize();
  if (ay.y < 0) ay.negate();
  const eyeRing = (r: number, l: number): [number, number, number][] =>
    Array.from({ length: 8 }, (_, j) => {
      const a = (j / 8) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.min(Math.sin(a) * r, 0.0031 - x * 0.3);
      const pt = at.clone().addScaledVector(ax, x).addScaledVector(ay, y).addScaledVector(nx, l);
      return [pt.x, pt.y, pt.z];
    });
  const eyeR = gullSurf(
    [eyeRing(0, 0.0014), eyeRing(0.0028, 0.0012), eyeRing(0.005, 0.0004), eyeRing(0.0064, -0.002)],
    (i) => [0x090909, 0xf6e388, 0xc86d1c][i] ?? 0x090909,
    [nx.x, nx.y, nx.z],
    true,
  );
  const eyeL = applyTransform(eyeR.clone(), { scale: [-1, 1, 1] });

  return [skull, upperBill, lowerBill, eyeR, eyeL];
}

function buildSoaringGullGeometry(): THREE.BufferGeometry {
  const ao = (n: number) => 0.86 + 0.14 * clamp(n, 0, 1);
  const parts: THREE.BufferGeometry[] = [];

  // 1. Streamlined lofted white body with pearl-grey upper mantle
  const B: [number, number, number, number][] = [
    [0.004, -0.172, 0.014, 0.015],
    [0.003, -0.158, 0.038, 0.04],
    [-0.001, -0.128, 0.058, 0.06],
    [-0.008, -0.068, 0.07, 0.071],
    [-0.008, 0.0, 0.069, 0.07],
    [0.0, 0.07, 0.055, 0.053],
    [0.012, 0.126, 0.036, 0.032],
    [0.02, 0.172, 0.019, 0.015],
  ];
  parts.push(
    attachGullRigAttr(
      gullLoft(B, 10, (i, j, p) =>
        i > 2 && i < 6 && j > 0 && j < 4 ? GULL_GREY : [GULL_WHITE, ao((p.y + 0.08) / 0.08)],
      ),
      () => [0, 0, 0, 1],
    ),
  );

  // 2. Scalloped fanned white tail
  const tailN = 6;
  const tailTop = [0.115, 0.21, 0.272, 0.29].map((z, r) =>
    Array.from({ length: tailN + 1 }, (_, j): [number, number, number] => {
      const u = (j / tailN) * 2 - 1;
      const w = [0.024, 0.048, 0.066, 0.058][r];
      return [
        u * w,
        0.028 - Math.abs(u) * 0.006 - r * 0.001 - (j % 2 ? 0 : 0.0015),
        z - Math.abs(u) * [0, 0.006, 0.014, 0.02][r],
      ];
    }),
  );
  const tailBot = tailTop.map((r, i) =>
    r.map(([x, y, z]): [number, number, number] => [x, y - (i === 3 ? 0.0005 : 0.005), z]),
  );
  parts.push(
    attachGullRigAttr(
      gullSurf(tailTop, (_i, j) => [GULL_WHITE, 0.95 + (j % 2) * 0.05], [0, 1, 0]),
      () => [0, 0, 0, 1],
    ),
    attachGullRigAttr(
      gullSurf(tailBot, () => [GULL_WHITE, 0.85], [0, -1, 0]),
      () => [0, 0, 0, 1],
    ),
  );

  // 3. Extended flight neck & Ring-billed head
  const neck = gullLoft(
    [
      [-0.004, -0.09, 0.044, 0.042],
      [0.004, -0.145, 0.036, 0.038],
      [0.014, -0.195, 0.028, 0.03],
    ],
    9,
    (_i, _j, p) => [GULL_WHITE, ao((p.y + 0.05) / 0.06)],
  );
  parts.push(attachGullRigAttr(neck, () => [0, 0, 0, 1]));

  for (const hp of buildGullHeadParts()) {
    applyTransform(hp, { at: [0, 0.024, -0.205], rot: [-0.04, 0, 0] });
    parts.push(attachGullRigAttr(hp, () => [0, 0, 0, 1]));
  }

  // 4. Tucked greenish-yellow feet streamlined under tail
  for (const s of [-1, 1]) {
    parts.push(
      attachGullRigAttr(
        makeRodGeo([s * 0.024, -0.035, 0.03], [s * 0.02, -0.02, 0.145], 0.0045, 0.0038, GULL_LEG_YELLOW, 4),
        () => [0, 0, 0, 1],
      ),
    );
  }

  // 5. Cambered Airfoil Wings (Right side, then mirrored to Left!)
  const foil = (
    S: [number, number, number, number][],
    top: [number, number][],
    bot: [number, number][],
    colT: GullColorFn,
    colB: GullColorFn,
  ): THREE.BufferGeometry[] => {
    const pt = (s: [number, number, number, number], c: number, y: number): [number, number, number] => [
      s[0],
      y * s[3],
      lerp(s[1], s[2], c),
    ];
    return [
      gullSurf(
        S.map((s) => top.map(([c, y]) => pt(s, c, y))),
        colT,
        [0, 1, 0],
      ),
      gullSurf(
        S.map((s) => bot.map(([c, y]) => pt(s, c, y))),
        colB,
        [0, -1, 0],
      ),
    ];
  };

  const blade = (
    a: [number, number],
    b: [number, number],
    w: number,
    y0: number,
    y1: number,
    bands: [number, number][],
    tip = 0.32,
    seg?: number[],
  ): THREE.BufferGeometry[] => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / L;
    const dz = (b[1] - a[1]) / L;
    const S = seg ?? [...bands.map((q) => q[0]), 1];
    const wd = (s: number) => w * (s > 0.985 ? tip : s > 0.9 ? lerp(tip, 1, 0.62) : 1 - 0.1 * s);
    const makeRows = (offY: number) =>
      S.map((s) =>
        [-1, 1].map((o): [number, number, number] => [
          lerp(a[0], b[0], s) - dz * wd(s) * o,
          lerp(y0, y1, s * s) + o * (s > 0.98 ? 0.0002 : 0.0015) - offY,
          lerp(a[1], b[1], s) + dx * wd(s) * o,
        ]),
      );
    const colorRow =
      (v: number): GullColorFn =>
      (i) => {
        let q = bands[0][1];
        for (const [s, hex] of bands) {
          if (s <= S[i] + 1e-6) q = hex;
        }
        return [v < 1 && q === GULL_GREY ? GULL_WHITE : q, v];
      };
    return [
      gullSurf(makeRows(0), colorRow(1), [0, 1, 0]),
      gullSurf(makeRows(0.0012), colorRow(0.9), [0, -1, 0]),
    ];
  };

  const TOP: [number, number][] = [
    [0, 0],
    [0.08, 0.011],
    [0.3, 0.019],
    [0.58, 0.014],
    [0.86, 0.003],
  ];
  const BOT: [number, number][] = [
    [0, 0],
    [0.14, -0.005],
    [0.5, 0.002],
    [0.86, 0.003],
  ];
  const underCol: GullColorFn = () => [GULL_WHITE, 0.9];
  const coverCol: GullColorFn = (i, j) => [GULL_GREY, [1.05, 1.0, 0.96, 1.02][j % 4] * (i % 2 ? 1 : 0.985)];

  // Inner arm (shoulder -> wrist)
  const SA: [number, number, number, number][] = [
    [-0.032, -0.05, 0.108, 1],
    [0.04, -0.056, 0.11, 1],
    [0.12, -0.078, 0.1, 0.95],
    [GULL_WRIST_X, -0.092, 0.088, 0.8],
    [GULL_WRIST_X + 0.02, -0.082, 0.082, 0.04],
  ];
  const armParts: THREE.BufferGeometry[] = [...foil(SA, TOP, BOT, coverCol, underCol)];
  const saSpan = (x: number): [number, number] => {
    let i = 0;
    while (i < 2 && x > SA[i + 1][0]) i++;
    const f = (x - SA[i][0]) / (SA[i + 1][0] - SA[i][0]);
    return [lerp(SA[i][1], SA[i + 1][1], f), lerp(SA[i][2], SA[i + 1][2], f)];
  };
  for (let i = 0; i < 8; i++) {
    const x = lerp(-0.018, GULL_WRIST_X - 0.004, (i + 0.5) / 8);
    const [a, b] = saSpan(x);
    const w = ((GULL_WRIST_X + 0.03) / 8) * 0.64;
    armParts.push(
      ...blade(
        [x, lerp(a, b, 0.7)],
        [x + 0.004, b + 0.004 + hash2(i, 3) * 0.004],
        w,
        0.006 - (i % 2) * 0.001,
        0.0015,
        [
          [0, GULL_GREY],
          [0.52, GULL_WHITE],
        ],
        0.5,
        [0, 0.52, 0.92, 1],
      ),
    );
  }

  // Outer swept hand (wrist -> slotted black-and-white primary wingtips)
  const SH: [number, number, number, number][] = [
    [-0.03, -0.066, 0.1, 0.04],
    [-0.012, -0.072, 0.108, 0.8],
    [0.075, -0.056, 0.092, 0.62],
    [0.15, -0.03, 0.062, 0.4],
    [0.215, 0.0, 0.034, 0.16],
  ];
  const handParts: THREE.BufferGeometry[] = [...foil(SH, TOP, BOT, coverCol, underCol)];
  const TIPS: [number, number][] = [
    [0.432, 0.096],
    [0.41, 0.118],
    [0.368, 0.133],
    [0.312, 0.14],
    [0.246, 0.138],
    [0.175, 0.131],
    [0.095, 0.121],
  ];
  TIPS.forEach((tip, i) => {
    const u = i / (TIPS.length - 1);
    const base: [number, number] = [lerp(0.17, 0.0, u), lerp(-0.018, 0.02, u)];
    const b = lerp(0.3, 0.86, Math.min(1, u * 1.25));
    const bands: [number, number][] =
      u < 0.25
        ? [
            [0, GULL_GREY],
            [b, GULL_BLACK],
            [0.79, GULL_WHITE],
            [0.89, GULL_BLACK],
            [0.965, GULL_WHITE],
          ]
        : u < 0.8
          ? [
              [0, GULL_GREY],
              [b, GULL_BLACK],
              [0.94, GULL_WHITE],
            ]
          : [
              [0, GULL_GREY],
              [0.84, GULL_WHITE],
              [0.94, GULL_WHITE],
            ];
    handParts.push(...blade(base, tip, lerp(0.014, 0.027, u), 0.004 - i * 0.0004, 0.012 - i * 0.0012, bands, lerp(0.26, 0.5, u)));
  });

  // Position right arm & hand, assign exact wing hinge weights, and mirror to left
  for (const s of [1, -1]) {
    for (const raw of armParts) {
      const g = raw.clone();
      applyTransform(g, { at: [GULL_SHOULDER_X, GULL_SHOULDER_Y, GULL_SHOULDER_Z] });
      if (s < 0) applyTransform(g, { scale: [-1, 1, 1] });
      attachGullRigAttr(g, (x) => {
        const ax = Math.abs(x);
        const armW = smoothstep(GULL_SHOULDER_X - 0.01, GULL_SHOULDER_X + 0.04, ax);
        return [armW, 0, s, 0];
      });
      parts.push(g);
    }
    for (const raw of handParts) {
      const g = raw.clone();
      applyTransform(g, { at: [GULL_SHOULDER_X + GULL_WRIST_X, GULL_SHOULDER_Y, GULL_SHOULDER_Z - 0.02] });
      if (s < 0) applyTransform(g, { scale: [-1, 1, 1] });
      attachGullRigAttr(g, () => [1, 1, s, 0]);
      parts.push(g);
    }
  }
  for (const g of armParts) g.dispose();
  for (const g of handParts) g.dispose();

  return mergeAttributeGeos(parts, ['position', 'normal', 'color', 'aWing']);
}

function buildPerchedGullGeometry(): THREE.BufferGeometry {
  const ao = (n: number) => 0.86 + 0.14 * clamp(n, 0, 1);
  const parts: THREE.BufferGeometry[] = [];
  const bodyPitch = 0.22;
  const bodyLiftY = 0.18;

  // 1. Body & tail (tilted slightly upward in alert standing posture)
  const B: [number, number, number, number][] = [
    [0.004, -0.168, 0.014, 0.015],
    [0.003, -0.155, 0.038, 0.04],
    [-0.001, -0.125, 0.058, 0.06],
    [-0.008, -0.068, 0.07, 0.071],
    [-0.008, 0.0, 0.069, 0.07],
    [0.0, 0.07, 0.055, 0.053],
    [0.012, 0.125, 0.036, 0.032],
    [0.02, 0.17, 0.019, 0.015],
  ];
  const torso = gullLoft(B, 10, (i, j, p) =>
    i > 2 && i < 6 && j > 0 && j < 4 ? GULL_GREY : [GULL_WHITE, ao((p.y + 0.08) / 0.08)],
  );
  applyTransform(torso, { at: [0, bodyLiftY, 0], rot: [bodyPitch, 0, 0] });
  parts.push(attachGullRigAttr(torso, () => [0, 0, 0, 0]));

  // Folded silver-grey mantle wings with white tertial crescent & crossed black primary tips
  const ring = (z: number, yc: number, rx: number, ry: number, a0: number, a1: number, l: number) =>
    Array.from({ length: 6 }, (_, j): [number, number, number] => {
      const a = lerp(a0, a1, j / 5);
      const q = j === 5 ? -0.004 : l * Math.min(1, 0.35 + (j / 5) * 1.6);
      return [Math.cos(a) * (rx + q), yc + Math.sin(a) * (ry + q), z];
    });
  const foldRows: [number, number, number, number, number, number, number][] = [
    [-0.128, -0.002, 0.055, 0.057, 0.8, 0.1, -0.003],
    [-0.105, -0.004, 0.062, 0.064, 1.25, -0.25, 0.006],
    [-0.058, -0.008, 0.071, 0.073, 1.62, -0.45, 0.009],
    [0.012, -0.006, 0.069, 0.07, 1.62, -0.42, 0.012],
    [0.075, 0.002, 0.054, 0.054, 1.62, -0.3, 0.013],
    [0.128, 0.012, 0.037, 0.035, 1.62, -0.2, 0.013],
    [0.165, 0.02, 0.022, 0.019, 1.5, 0.1, 0.002],
  ];
  const foldShellR = gullSurf(
    foldRows.map((r) => ring(...r)),
    (i, j) => (i >= 5 ? GULL_WHITE : [GULL_GREY, j === 4 ? 0.92 : [1.03, 0.985][(i + j) % 2]]),
    (p) => [p.x, p.y, 0],
  );
  // Crossed black wingtips with crisp white mirror tips
  const tipGeosR: THREE.BufferGeometry[] = [foldShellR];
  const tipDefs: [number, number][] = [
    [0.24, 0.036],
    [0.278, 0.044],
    [0.312, 0.052],
  ];
  tipDefs.forEach(([zt, yt], idx) => {
    const o = (tipDefs.length - 1 - idx) * 0.0024;
    const S = [0, 0.55, 0.88, 0.95, 1];
    const hw = [0.017, 0.014, 0.0095, 0.0065, 0.0012];
    const pt = (s: number, r: number, d: number): [number, number, number] => [
      lerp(0.03, -0.012, s) + o - Math.abs(d) * 0.003 + (d < 0 ? 0.008 : 0) * (1 - s),
      lerp(0.024, yt, s) + d * hw[r],
      lerp(0.1, zt, s),
    ];
    tipGeosR.push(
      gullSurf(
        S.map((s, r) => [-1, 1].map((d) => pt(s, r, d))),
        (r) => (r === 3 ? GULL_WHITE : GULL_BLACK),
        [1, 0.3, 0],
      ),
    );
  });
  for (const s of [1, -1]) {
    for (const raw of tipGeosR) {
      const g = raw.clone();
      if (s < 0) applyTransform(g, { scale: [-1, 1, 1] });
      applyTransform(g, { at: [0, bodyLiftY, 0], rot: [bodyPitch, 0, 0] });
      parts.push(attachGullRigAttr(g, () => [0, 0, 0, 0]));
    }
  }
  for (const g of tipGeosR) g.dispose();

  // 2. Upright standing neck + glancing Ring-billed head (rig weight = 1 for subtle vertex head turns!)
  const neck = gullLoft(
    [
      [0.0, 0.03, 0.046, 0.04],
      [0.0, 0.0, 0.042, 0.042],
      [0.0, -0.045, 0.032, 0.035],
      [0.0, -0.088, 0.026, 0.029],
    ],
    9,
    () => [GULL_WHITE, 0.95],
  );
  applyTransform(neck, { at: [0, bodyLiftY + 0.028, -0.105], rot: [1.05, 0, 0] });
  parts.push(attachGullRigAttr(neck, (_x, y) => [smoothstep(bodyLiftY + 0.04, bodyLiftY + 0.11, y), 0, 0, 0]));

  for (const hp of buildGullHeadParts()) {
    applyTransform(hp, { at: [0, bodyLiftY + 0.125, -0.155], rot: [-0.04, 0, 0] });
    parts.push(attachGullRigAttr(hp, () => [1, 0, 0, 0]));
  }

  // 3. Greenish-yellow legs & webbed feet planted solidly at y = 0.000
  for (const s of [-1, 1]) {
    const x = s * 0.032;
    parts.push(
      attachGullRigAttr(makeRodGeo([x, bodyLiftY - 0.02, 0.012], [x, 0.072, 0.024], 0.0052, 0.0044, GULL_LEG_YELLOW, 5), () => [0, 0, 0, 0]),
      attachGullRigAttr(makeRodGeo([x, 0.072, 0.024], [x, 0.008, 0.008], 0.0044, 0.004, GULL_LEG_YELLOW, 5), () => [0, 0, 0, 0]),
    );
    const heel: [number, number, number] = [x, 0.01, 0.012];
    const toes: [number, number, number][] = [
      [-0.024, -0.048],
      [-0.01, -0.048],
      [0.003, -0.06],
      [0.015, -0.047],
      [0.028, -0.042],
    ].map(([dx, dz], idx): [number, number, number] => [x + dx * s, 0.002 + (idx % 2 ? 0 : 0.002), dz]);
    parts.push(
      attachGullRigAttr(
        gullSurf([toes.map(() => heel), toes], (_i, j) => [GULL_LEG_YELLOW, j % 2 ? 0.92 : 1], [0, 1, 0]),
        () => [0, 0, 0, 0],
      ),
    );
  }

  return mergeAttributeGeos(parts, ['position', 'normal', 'color', 'aWing']);
}

// ============================================================================
// PART 2: Montréal Rock Pigeon (Columba livia) — Feather Atlas, Iridescent Neck
//         & Sculpted Grounded / Flying Geometries
// ============================================================================

const PIG_TEX_W = 1024;
const PIG_TEX_H = 1024;
const PIG_RECT = {
  wing: [0, 0, 560, 256] as const,
  fold: [572, 4, 444, 196] as const,
  body: [572, 212, 250, 292] as const,
  tail: [836, 212, 180, 140] as const,
  white: [840, 370, 40, 40] as const,
  eye: [904, 366, 64, 64] as const,
};

interface PigeonCoatPalette {
  back: number;
  pale: number;
  bar: number;
  prim: number;
  tip: number;
  chest: number;
  belly: number;
  rump: number;
  check: number;
}

const PIGEON_COATS: readonly PigeonCoatPalette[] = [
  {
    // Classic Blue-Bar Montréal Rock Pigeon
    back: 0x818a96,
    pale: 0x8e98a4,
    bar: 0x1b1d23,
    prim: 0x545961,
    tip: 0x282a30,
    chest: 0x525767,
    belly: 0x79828f,
    rump: 0xc6cbd0,
    check: 0,
  },
  {
    // Chequered Rock Pigeon
    back: 0x6a727d,
    pale: 0x737b87,
    bar: 0x1a1c21,
    prim: 0x494d55,
    tip: 0x24262b,
    chest: 0x4e5263,
    belly: 0x666d79,
    rump: 0x7e858f,
    check: 1,
  },
];

function drawFeather(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  w: number,
  a: number,
  fill: string,
  opts?: { tip?: string; edge?: number; shaft?: number },
): void {
  const edge = opts?.edge ?? 0.28;
  const shaft = opts?.shaft ?? 0.25;
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.beginPath();
  c.moveTo(0, -w * 0.3);
  c.quadraticCurveTo(len * 0.5, -w * 0.62, len * 0.86, -w * 0.42);
  c.quadraticCurveTo(len * 1.02, -w * 0.2, len, w * 0.06);
  c.quadraticCurveTo(len * 0.95, w * 0.46, len * 0.78, w * 0.5);
  c.quadraticCurveTo(len * 0.4, w * 0.6, 0, w * 0.3);
  c.closePath();
  if (opts?.tip) {
    const g = c.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, fill);
    g.addColorStop(0.45, fill);
    g.addColorStop(0.9, opts.tip);
    c.fillStyle = g;
  } else {
    c.fillStyle = fill;
  }
  c.fill();
  c.strokeStyle = `rgba(16,18,24,${edge})`;
  c.lineWidth = 1.6;
  c.stroke();
  if (shaft > 0) {
    c.strokeStyle = `rgba(20,22,28,${shaft})`;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(len * 0.95, 0);
    c.stroke();
  }
  c.restore();
}

function drawScales(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  a: number,
  ink: string,
): void {
  c.save();
  c.beginPath();
  c.rect(x0, y0, x1 - x0, y1 - y0);
  c.clip();
  c.lineWidth = 1.5;
  let r = 0;
  for (let y = y0 - size; y < y1 + size; y += size * 0.62, r++) {
    for (let x = x0 - size; x < x1 + size; x += size) {
      const h = hash2(Math.round(x), r);
      c.save();
      c.translate(x + (r & 1) * (size / 2), y);
      c.rotate(a);
      c.globalAlpha = 0.5 + h * 0.5;
      c.strokeStyle = ink;
      c.beginPath();
      c.arc(0, 0, size * 0.55, -1.1, 1.1);
      c.stroke();
      c.restore();
    }
  }
  c.restore();
}

function drawChecks(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  a: number,
  ink: string,
): void {
  c.fillStyle = ink;
  let r = 0;
  for (let y = y0; y < y1; y += 17, r++) {
    for (let x = x0; x < x1; x += 25) {
      const h = hash2(Math.round(x) + 3, r + 7);
      const s = 8 + h * 5;
      c.save();
      c.translate(x + (r & 1) * 12.5, y);
      c.rotate(a);
      c.beginPath();
      c.moveTo(-s, 0);
      c.lineTo(s * 0.4, -s * 0.85);
      c.lineTo(s * 0.9, 0);
      c.lineTo(s * 0.4, s * 0.85);
      c.closePath();
      c.fill();
      c.restore();
    }
  }
}

function drawPigeonWing(c: CanvasRenderingContext2D, P: PigeonCoatPalette, under: boolean): void {
  const prim = hexCss(under ? 0xa9aeb4 : P.prim);
  const tip = hexCss(under ? 0x63676c : P.tip);
  const pale = hexCss(under ? 0xd4d8db : P.pale);
  const n = 10;
  for (let i = n - 1; i >= 0; i--) {
    const u = i / (n - 1);
    const a = 1.42 - 1.29 * Math.pow(u, 0.8);
    const len = 172 + 138 * Math.pow(u, 0.85) - (u > 0.95 ? 10 : 0);
    drawFeather(c, 236 + u * 14, 72 - u * 28, len, 33 - u * 7, a, prim, { tip, edge: 0.4 });
  }
  for (let i = 0; i < 11; i++) {
    const x = 252 - i * 25;
    const len = 172 - i * 3.4;
    drawFeather(c, x, 52, len, 35, 1.5 + i * 0.012, hexCss(under ? 0xb4b9be : P.back), { edge: 0.3 });
    if (!under) {
      c.save();
      c.translate(x, 52);
      c.rotate(1.5 + i * 0.012);
      c.fillStyle = hexCss(P.bar);
      c.globalAlpha = 0.93;
      c.beginPath();
      c.roundRect(len * 0.72, -17, len * 0.19, 35, 5);
      c.fill();
      c.restore();
    }
  }
  const armPath = (d: number) => {
    c.beginPath();
    c.moveTo(0, 46);
    c.quadraticCurveTo(130, 14, 236, 14);
    c.quadraticCurveTo(330, 18, 420, 52);
    c.quadraticCurveTo(340, 78 + d * 0.3, 262, 92 + d);
    c.quadraticCurveTo(120, 112 + d, 0, 108 + d);
    c.closePath();
  };
  armPath(24);
  c.fillStyle = under ? hexCss(0xc0c5ca) : pale;
  c.fill();
  c.save();
  armPath(24);
  c.clip();
  drawScales(c, 0, 14, 420, 146, 21, 1.45, 'rgba(40,46,58,.34)');
  if (!under) {
    c.strokeStyle = hexCss(P.bar);
    c.lineWidth = 19;
    c.globalAlpha = 0.92;
    c.beginPath();
    c.moveTo(0, 122);
    c.quadraticCurveTo(110, 126, 214, 108);
    c.stroke();
    c.globalAlpha = 1;
    if (P.check) drawChecks(c, 0, 30, 250, 105, 1.45, hexCss(P.bar));
  } else {
    c.fillStyle = 'rgba(255,255,255,.35)';
    c.fillRect(0, 60, 240, 60);
  }
  const g = c.createLinearGradient(0, 14, 0, 60);
  g.addColorStop(0, 'rgba(50,56,68,.34)');
  g.addColorStop(1, 'rgba(50,56,68,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 420, 90);
  c.restore();
}

function drawPigeonFold(c: CanvasRenderingContext2D, P: PigeonCoatPalette): void {
  const w = PIG_RECT.fold[2];
  const h = PIG_RECT.fold[3];
  c.save();
  c.beginPath();
  c.rect(-4, -4, w + 8, h + 8);
  c.clip();
  c.fillStyle = hexCss(P.back);
  c.fillRect(-4, -4, w + 8, h + 8);
  c.fillStyle = hexCss(P.prim);
  c.beginPath();
  c.moveTo(210, h + 8);
  c.lineTo(300, 60);
  c.lineTo(w + 8, -4);
  c.lineTo(w + 8, h + 8);
  c.fill();
  for (let i = 0; i < 8; i++) {
    drawFeather(c, 190 + i * 5, h - 4 - i * 15, 214 + i * 6, 25, -0.05 - i * 0.012, hexCss(P.prim), {
      tip: hexCss(P.tip),
      edge: 0.6,
    });
  }
  for (let i = 0; i < 7; i++) {
    drawFeather(c, 140 + i * 9, h - 8 - i * 27, 116 + i * 12, 40, -0.12 + i * 0.03, hexCss(P.back), { edge: 0.4 });
  }
  const bar = (x0: number, x1: number, x2: number, x3: number, wd: number) => {
    c.strokeStyle = hexCss(P.bar);
    c.lineWidth = wd;
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(x0, h + 6);
    c.bezierCurveTo(x1, h * 0.7, x2, h * 0.4, x3, -6);
    c.stroke();
  };
  c.fillStyle = hexCss(P.pale);
  c.beginPath();
  c.moveTo(-4, -4);
  c.lineTo(262, -4);
  c.bezierCurveTo(240, h * 0.4, 206, h * 0.7, 158, h + 6);
  c.lineTo(-4, h + 8);
  c.fill();
  c.save();
  c.clip();
  drawScales(c, 0, 0, 270, h, 24, 0, 'rgba(38,44,56,.42)');
  if (P.check) drawChecks(c, 34, 14, 236, h, 0, hexCss(P.bar));
  c.restore();
  bar(146, 192, 226, 248, 25);
  bar(208, 252, 288, 316, 27);
  c.strokeStyle = 'rgba(210,218,226,.4)';
  c.lineWidth = 2;
  for (const d of [15, 78]) {
    c.beginPath();
    c.moveTo(146 + d, h + 6);
    c.bezierCurveTo(192 + d, h * 0.7, 226 + d, h * 0.4, 248 + d, -6);
    c.stroke();
  }
  let g = c.createLinearGradient(0, 0, 70, 0);
  g.addColorStop(0, hexCss(P.chest));
  g.addColorStop(1, hexCss(P.chest) + '00');
  c.fillStyle = g;
  c.fillRect(-4, -4, 80, h + 8);
  g = c.createLinearGradient(0, h - 26, 0, h);
  g.addColorStop(0, 'rgba(20,22,30,0)');
  g.addColorStop(1, 'rgba(20,22,30,.5)');
  c.fillStyle = g;
  c.fillRect(-4, h - 26, w + 8, 34);
  c.restore();
}

function drawPigeonTorso(c: CanvasRenderingContext2D, P: PigeonCoatPalette): void {
  const w = PIG_RECT.body[2];
  const h = PIG_RECT.body[3];
  c.save();
  c.beginPath();
  c.rect(-4, -4, w + 8, h + 8);
  c.clip();
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, hexCss(P.chest));
  g.addColorStop(0.2, hexCss(P.chest));
  g.addColorStop(0.42, hexCss(P.belly));
  g.addColorStop(1, hexCss(P.belly));
  c.fillStyle = g;
  c.fillRect(-4, -4, w + 8, h + 8);
  const b = c.createLinearGradient(0, 0, w * 0.5, 0);
  b.addColorStop(0, hexCss(P.back));
  b.addColorStop(0.7, hexCss(P.back));
  b.addColorStop(1, hexCss(P.back) + '00');
  c.fillStyle = b;
  c.fillRect(-4, h * 0.26, w * 0.5 + 4, h);
  const r = c.createRadialGradient(0, h * 0.72, 10, 0, h * 0.72, 92);
  r.addColorStop(0, hexCss(P.rump));
  r.addColorStop(0.6, hexCss(P.rump));
  r.addColorStop(1, hexCss(P.rump) + '00');
  c.fillStyle = r;
  c.fillRect(-4, h * 0.3, 110, h * 0.7);
  drawScales(c, 0, 0, w, h, 19, 1.57, 'rgba(34,38,50,.3)');
  const u = c.createLinearGradient(w * 0.6, 0, w, 0);
  u.addColorStop(0, 'rgba(30,32,42,0)');
  u.addColorStop(1, 'rgba(30,32,42,.35)');
  c.fillStyle = u;
  c.fillRect(w * 0.6, 0, w * 0.4 + 4, h + 4);
  c.restore();
}

function drawPigeonTail(c: CanvasRenderingContext2D, P: PigeonCoatPalette): void {
  const w = PIG_RECT.tail[2];
  const h = PIG_RECT.tail[3];
  const order = [0, 10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
  for (let i = 0; i < 11; i++) {
    const o = order[i];
    const u = (o / 10) * 2 - 1;
    const a = Math.PI / 2 - u * 0.36;
    const len = h * (1.0 - 0.07 * u * u);
    c.save();
    c.translate(w / 2 + u * 30, -4);
    drawFeather(c, 0, 0, len, 32, a, hexCss(P.back), { edge: 0.4 });
    c.rotate(a);
    c.fillStyle = hexCss(P.bar);
    c.globalAlpha = 0.88;
    c.fillRect(len * 0.7, -14, len * 0.2, 28);
    c.restore();
  }
}

function createPigeonFeatherTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([165, 172, 184, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }
  const cv = document.createElement('canvas');
  cv.width = PIG_TEX_W;
  cv.height = PIG_TEX_H;
  const c = cv.getContext('2d')!;
  PIGEON_COATS.forEach((P, idx) => {
    const on = (rect: readonly [number, number, ...number[]], fn: () => void) => {
      c.save();
      c.translate(rect[0], rect[1] + idx * 512);
      fn();
      c.restore();
    };
    on([0, 0], () => {
      c.beginPath();
      c.rect(0, 0, 560, 254);
      c.clip();
      drawPigeonWing(c, P, false);
    });
    on([0, 256], () => {
      c.beginPath();
      c.rect(0, 0, 560, 254);
      c.clip();
      drawPigeonWing(c, P, true);
    });
    on(PIG_RECT.fold, () => drawPigeonFold(c, P));
    on(PIG_RECT.body, () => drawPigeonTorso(c, P));
    on(PIG_RECT.tail, () => drawPigeonTail(c, P));
    on(PIG_RECT.white, () => {
      c.fillStyle = '#fff';
      c.fillRect(-8, -8, 56, 56);
    });
    on(PIG_RECT.eye, () => {
      c.fillStyle = '#8d9096';
      c.fillRect(-4, -4, 72, 72);
      for (const [r, f] of [
        [31, '#83878d'],
        [27, '#c2410f'],
        [22, '#ee7a1c'],
        [13, '#0a0a0c'],
      ] as const) {
        c.fillStyle = f;
        c.beginPath();
        c.arc(32, 32, r, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(25, 23, 5, 0, Math.PI * 2);
      c.fill();
    });
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const PIG_SHO_X = 0.03;
const PIG_SHO_Y = 0.163;
const PIG_SHO_Z = -0.03;
const PIG_WING_IN = 0.125;
const PIG_WING_SPAN = 0.305;
const PIG_PINK = 0xc07270;

const PIG_TORSO: [number, number, number, number, number, number][] = [
  [0.118, 0.106, 0, 0.008, 0.005, 0.006],
  [0.119, 0.086, 0, 0.024, 0.014, 0.018],
  [0.121, 0.06, 0, 0.036, 0.026, 0.031],
  [0.124, 0.03, 0, 0.045, 0.034, 0.041],
  [0.127, 0.0, 0, 0.05, 0.0375, 0.046],
  [0.132, -0.03, 0, 0.049, 0.0385, 0.047],
  [0.138, -0.052, 0, 0.043, 0.039, 0.043],
  [0.143, -0.069, 0, 0.031, 0.029, 0.032],
  [0.147, -0.079, 0, 0.016, 0.016, 0.017],
  [0.148, -0.0825, 0, 0.001, 0.001, 0.001],
];

const PIG_THROAT: [number, number, number, number, number, number][] = [
  [0.138, -0.032, 0.75, 0.041, 0.034, 0.037],
  [0.163, -0.053, 0.98, 0.034, 0.029, 0.034],
  [0.186, -0.065, 1.18, 0.0262, 0.0235, 0.0268],
  [0.207, -0.073, 1.3, 0.0202, 0.0185, 0.0205],
  [0.23, -0.0785, 1.4, 0.0152, 0.0165, 0.0145],
];

const PIG_SKULL: [number, number, number, number, number, number][] = [
  [0.2345, -0.0605, 0, 0.001, 0.001, 0.001],
  [0.2345, -0.063, 0, 0.0082, 0.0085, 0.011],
  [0.235, -0.07, 0, 0.0143, 0.0138, 0.015],
  [0.2355, -0.08, 0, 0.0165, 0.0162, 0.0155],
  [0.235, -0.0915, 0, 0.0146, 0.0142, 0.0135],
  [0.233, -0.1005, 0, 0.0103, 0.0098, 0.0098],
  [0.231, -0.1065, 0, 0.0062, 0.0056, 0.0062],
  [0.231, -0.1072, 0, 0.001, 0.001, 0.001],
];

const PIG_CLOSED: [number, number, number, number, number, number][] = [
  [0.14, -0.06, 0.036, 0.032, 0.8, 1.6],
  [0.1335, -0.036, 0.0518, 0.0445, 0.2, 1.95],
  [0.128, -0.004, 0.0548, 0.0466, 0, 2.08],
  [0.1245, 0.028, 0.051, 0.0415, 0, 1.98],
  [0.122, 0.058, 0.0438, 0.0335, 0, 1.8],
  [0.1195, 0.09, 0.034, 0.0235, 0, 1.68],
  [0.1165, 0.122, 0.0235, 0.0135, 0.22, 1.6],
  [0.112, 0.158, 0.0135, 0.006, 0.9, 1.35],
];

function inRect(r: readonly [number, number, number, number], u: number, v: number): [number, number] {
  return [r[0] + u * r[2], r[1] + v * r[3]];
}

const WHITE_UV = (): [number, number] => inRect(PIG_RECT.white, 0.5, 0.5);

function pigSheet(
  rows: [number, number, number][][],
  uvFn: (i: number, j: number) => [number, number],
  lookFn: (x: number, y: number, z: number) => [number, number, number],
  rigFn: (x: number, y: number, z: number) => [number, number, number, number],
  closed = false,
): THREE.BufferGeometry {
  const n = rows.length;
  const m = rows[0].length;
  const g0 = new THREE.BufferGeometry();
  const flatPos: number[] = [];
  for (const row of rows) {
    for (const pt of row) flatPos.push(pt[0], pt[1], pt[2]);
  }
  const ix: number[] = [];
  const at: [number, number][] = [];
  const cols = closed ? m : m - 1;
  g0.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < cols; j++) {
      const J = (j + 1) % m;
      const a = i * m + j;
      const b = i * m + J;
      const c = a + m;
      const d = b + m;
      ix.push(a, b, c, b, d, c);
      at.push([i, j], [i, j + 1], [i + 1, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]);
    }
  }
  g0.setIndex(ix);
  g0.computeVertexNormals();
  const g = g0.toNonIndexed();
  g0.dispose();
  const p = g.attributes.position;
  const uv: number[] = [];
  const col: number[] = [];
  const sheen: number[] = [];
  const rig: number[] = [];
  const tmpCol = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const [u, v] = uvFn(at[i][0], at[i][1]);
    uv.push(u / PIG_TEX_W, 1 - v / PIG_TEX_H);
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const [hex, s, coatMask] = lookFn(x, y, z);
    tmpCol.set(hex);
    col.push(tmpCol.r, tmpCol.g, tmpCol.b);
    sheen.push(s, coatMask, y, 0);
    const rv = rigFn(x, y, z);
    rig.push(rv[0], rv[1], rv[2], rv[3]);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSheen', new THREE.Float32BufferAttribute(sheen, 4));
  g.setAttribute('aPigRig', new THREE.Float32BufferAttribute(rig, 4));
  return g;
}

function pigLoft(
  rings: [number, number, number, number, number, number][],
  seg: number,
  uvFn: (i: number, j: number) => [number, number],
  lookFn: (x: number, y: number, z: number) => [number, number, number],
  rigFn: (x: number, y: number, z: number) => [number, number, number, number],
): THREE.BufferGeometry {
  const rows = rings.map(([y, z, a, w, u, d]) =>
    Array.from({ length: seg }, (_, j): [number, number, number] => {
      const f = (j / seg) * Math.PI * 2;
      const v = Math.cos(f) * (Math.cos(f) > 0 ? u : d);
      return [Math.sin(f) * w, y + v * Math.cos(a), z + v * Math.sin(a)];
    }),
  );
  return pigSheet(rows, uvFn, lookFn, rigFn, true);
}

function buildPigeonCommonParts(flying: boolean): THREE.BufferGeometry[] {
  const headCol = 0x58606e;
  const neckCol = 0x4c5363;
  const bodyRig = (): [number, number, number, number] => [1, 0, 0, 0];
  const headRig = (): [number, number, number, number] => [1, 1, 0, 0];

  // Torso (painted breast-to-tail with iridescent chest sheen)
  const seg = 12;
  const torsoG = pigLoft(
    PIG_TORSO,
    seg,
    (i, j) => inRect(PIG_RECT.body, 1 - Math.abs(1 - (j / seg) * 2), clamp((PIG_TORSO[i][1] + 0.0825) / 0.19, 0, 1)),
    (_x, y, z) => [0xffffff, 0.85 * (1 - smoothstep(-0.072, -0.04, z)) * smoothstep(0.118, 0.152, y), 1],
    bodyRig,
  );

  // Iridescent throat/neck + rounded skull
  const throat = pigLoft(
    PIG_THROAT,
    10,
    WHITE_UV,
    (_x, y) => [y > 0.222 ? headCol : neckCol, 0.18 + 0.82 * (1 - smoothstep(0.2, 0.225, y)) * smoothstep(0.135, 0.155, y), 1],
    (_x, y) => [1, smoothstep(0.145, 0.19, y), 0, 0],
  );
  const skull = pigLoft(PIG_SKULL, 10, WHITE_UV, () => [headCol, 0.14, 1], headRig);

  // Dark bill, pale white cere, domed orange eyes
  const bill = pigLoft(
    [
      [0.2305, -0.103, -0.12, 0.005, 0.004, 0.0048],
      [0.2295, -0.112, -0.16, 0.0033, 0.003, 0.0031],
      [0.228, -0.121, -0.3, 0.0026, 0.0026, 0.002],
      [0.2245, -0.1275, -0.7, 0.0006, 0.0006, 0.0006],
    ],
    6,
    WHITE_UV,
    () => [0x2b2a2f, 0, 0],
    headRig,
  );
  const cereR = applyTransform(
    pigLoft(
      [
        [0, 0.0045, 0, 0.0004, 0.0004, 0.0004],
        [0.0003, 0.001, 0, 0.0029, 0.0028, 0.0024],
        [0, -0.0055, 0, 0.0007, 0.0007, 0.0007],
      ],
      5,
      WHITE_UV,
      () => [0xdcd8d0, 0, 0],
      headRig,
    ),
    { at: [0.0022, 0.2338, -0.1085], rot: [-0.25, 0.12, 0] },
  );
  const cereL = applyTransform(cereR.clone(), { scale: [-1, 1, 1] });

  const eyeN = 8;
  const eyeR0 = 0.0048;
  const eyeRim = (j: number): [number, number, number] => {
    const a = (j / eyeN) * Math.PI * 2;
    return [0, Math.sin(a) * eyeR0, Math.cos(a) * eyeR0];
  };
  const eyeR = applyTransform(
    pigSheet(
      [Array.from({ length: eyeN }, (_, j) => eyeRim(j)), Array.from({ length: eyeN }, () => [0.0021, 0, 0])],
      (i, j) =>
        i
          ? inRect(PIG_RECT.eye, 0.5, 0.5)
          : [
              PIG_RECT.eye[0] + 32 + Math.cos((j / eyeN) * Math.PI * 2) * 31,
              PIG_RECT.eye[1] + 32 - Math.sin((j / eyeN) * Math.PI * 2) * 31,
            ],
      () => [0xffffff, 0, 0],
      headRig,
      true,
    ),
    { at: [0.0147, 0.2378, -0.0875], rot: [0, 0.3, 0.1] },
  );
  const eyeL = applyTransform(eyeR.clone(), { scale: [-1, 1, 1] });

  // Barred tail fan (spread wider in flight!)
  const tailSpread = flying ? 1.55 : 1.0;
  const tailNx = 4;
  const tailG = pigSheet(
    [
      [0.187, 0.037 * tailSpread],
      [0.135, 0.028 * tailSpread],
      [0.085, 0.016 * tailSpread],
    ].map(([z, w]) =>
      Array.from({ length: tailNx + 1 }, (_, j): [number, number, number] => {
        const u = (j / tailNx) * 2 - 1;
        return [u * w, lerp(0.119, 0.102, (z - 0.085) / 0.102) - Math.abs(u) * Math.abs(u) * 0.006, z];
      }),
    ),
    (i, j) => inRect(PIG_RECT.tail, j / tailNx, 1 - i / 2),
    () => [0xffffff, 0, 1],
    bodyRig,
  );

  const parts: THREE.BufferGeometry[] = [torsoG, throat, skull, bill, cereR, cereL, eyeR, eyeL, tailG];

  if (flying) {
    // Pitch neck/head forward slightly for aerodynamic flight silhouette
    for (const g of [throat, skull, bill, cereR, cereL, eyeR, eyeL]) {
      applyTransform(g, { at: [0, -0.15, 0.045] });
      applyTransform(g, { rot: [-0.36, 0, 0] });
      applyTransform(g, { at: [0, 0.145, -0.058] });
    }
    // Tucked pink feet under belly
    for (const s of [-1, 1]) {
      const foot = pigLoft(
        [
          [0.095, 0.035, 0, 0.004, 0.004, 0.004],
          [0.098, 0.075, 0, 0.0035, 0.0035, 0.0035],
        ],
        5,
        WHITE_UV,
        () => [PIG_PINK, 0, 0],
        bodyRig,
      );
      applyTransform(foot, { at: [s * 0.016, 0, 0] });
      parts.push(foot);
    }
  } else {
    // Grounded pink shanks, feathered thighs & toes planted cleanly at y = 0.000
    const buildLeg = (side: number): THREE.BufferGeometry[] => {
      const legRig = (): [number, number, number, number] => [0, 0, 1, side];
      const thigh = pigLoft(
        [
          [0.036, -0.001, Math.PI / 2, 0.0042, 0.0042, 0.0042],
          [0.058, 0.001, Math.PI / 2, 0.0085, 0.0105, 0.0105],
          [0.098, 0.006, Math.PI / 2, 0.013, 0.016, 0.015],
        ],
        6,
        WHITE_UV,
        () => [0x676e7a, 0, 1],
        legRig,
      );
      const shank = pigLoft(
        [
          [0.004, -0.004, Math.PI / 2, 0.0034, 0.0034, 0.0034],
          [0.04, -0.001, Math.PI / 2, 0.0032, 0.0034, 0.0034],
        ],
        5,
        WHITE_UV,
        () => [PIG_PINK, 0, 0],
        legRig,
      );
      const toe = (ang: number, len: number) =>
        applyTransform(
          pigLoft(
            [
              [0.0036, 0.003, 0, 0.0032, 0.0028, 0.0032],
              [0.0034, -len * 0.55, 0, 0.0026, 0.0028, 0.003],
              [0.0012, -len, 0, 0.0007, 0.0008, 0.001],
            ],
            3,
            WHITE_UV,
            (_x, _y, z) => [z < -len * 0.9 ? 0x2a2426 : PIG_PINK, 0, 0],
            legRig,
          ),
          { rot: [0, ang, 0], at: [0, 0, -0.004] },
        );
      const legParts = [thigh, shank, toe(0, 0.03), toe(0.6, 0.024), toe(-0.6, 0.024), toe(Math.PI - 0.15, 0.015)];
      for (const lp of legParts) {
        applyTransform(lp, { at: [side * 0.021, 0.0, 0.006], scale: [1, 0.85, 1] });
      }
      return legParts;
    };
    parts.push(...buildLeg(1), ...buildLeg(-1));
  }

  return parts;
}

function buildGroundedPigeonGeometry(): THREE.BufferGeometry {
  const parts = buildPigeonCommonParts(false);
  const bodyRig = (): [number, number, number, number] => [1, 0, 0, 0];

  // Folded double-barred flank wings hugging the plump body
  const js = [0, 0.25, 0.5, 0.75, 1, 1.1];
  const n = PIG_CLOSED.length - 1;
  const rows = [...PIG_CLOSED].reverse().map(([y, z, w, u, a, b], idx) => {
    const origIdx = n - idx;
    return js.map((q): [number, number, number] => {
      const lip = q > 1;
      const f = lerp(a, b, Math.min(q, 1));
      const r = (lip ? 0.84 : 1) * (origIdx === 0 ? 0.86 : 1);
      return [Math.sin(f) * w * r, y + Math.cos(f) * u * r, z];
    });
  });
  const flankR = pigSheet(
    rows,
    (i, j) => inRect(PIG_RECT.fold, (n - i) / n, Math.min(1, js[j])),
    () => [0xffffff, 0, 1],
    bodyRig,
  );
  const flankL = applyTransform(flankR.clone(), { scale: [-1, 1, 1] });
  parts.push(flankR, flankL);

  return mergeAttributeGeos(parts, ['position', 'normal', 'uv', 'color', 'aSheen', 'aPigRig']);
}

function buildFlyingPigeonGeometry(): THREE.BufferGeometry {
  const parts = buildPigeonCommonParts(true);

  // Open cambered feathered wings (inner arm + outer hand with real painted feathers!)
  const buildVane = (
    x0: number,
    x1: number,
    nx: number,
    nz: number,
    side: number,
    isOuter: boolean,
  ): THREE.BufferGeometry => {
    const rows = Array.from({ length: nx + 1 }, (_, i) =>
      Array.from({ length: nz + 1 }, (_, j): [number, number, number] => {
        const x = lerp(x0, x1, i / nx);
        const c = j / nz;
        return [
          PIG_SHO_X + x,
          PIG_SHO_Y + 0.013 * 4 * c * (1 - c) * (1 - (x / PIG_WING_SPAN) * 0.6) - 0.004 * c,
          PIG_SHO_Z + lerp(-0.045, 0.095, c),
        ];
      }),
    );
    const g = pigSheet(
      rows,
      (i, j) => [(lerp(x0, x1, i / nx) / PIG_WING_SPAN) * 558 + 1, lerp(1, 253, j / nz)],
      () => [0xffffff, 0, 1],
      (x) => [isOuter ? 1 : smoothstep(PIG_SHO_X - 0.01, PIG_SHO_X + 0.03, Math.abs(x)), isOuter ? 1 : 0, side, 1],
    );
    if (side < 0) applyTransform(g, { scale: [-1, 1, 1] });
    return g;
  };

  for (const s of [1, -1]) {
    parts.push(buildVane(-0.012, PIG_WING_IN, 4, 3, s, false));
    parts.push(buildVane(PIG_WING_IN - 0.016, PIG_WING_SPAN, 4, 3, s, true));
  }

  return mergeAttributeGeos(parts, ['position', 'normal', 'uv', 'color', 'aSheen', 'aPigRig']);
}

// ============================================================================
// Main GPU-Instanced BirdsSystem
// ============================================================================

export class BirdsSystem {
  readonly group = new THREE.Group();
  private readonly gullMesh: THREE.InstancedMesh;
  private readonly perchedGullMesh: THREE.InstancedMesh;
  private readonly pigeonGroundMesh: THREE.InstancedMesh;
  private readonly pigeonFlyMesh: THREE.InstancedMesh;

  private readonly gullMat: THREE.MeshStandardMaterial;
  private readonly perchedGullMat: THREE.MeshStandardMaterial;
  private readonly pigeonTex: THREE.Texture;
  private readonly pigeonGroundMat: THREE.MeshStandardMaterial;
  private readonly pigeonFlyMat: THREE.MeshStandardMaterial;

  private readonly gulls: GullAgent[] = [];
  private readonly perchedGulls: PerchedGullAgent[] = [];
  private readonly pigeons: PigeonAgent[] = [];

  private readonly pigeonGroundAnimAttr: THREE.InstancedBufferAttribute;
  private readonly pigeonFlyAnimAttr: THREE.InstancedBufferAttribute;

  private readonly gullUniforms = { uBirdTime: { value: 0 } };
  private readonly perchedGullUniforms = { uBirdTime: { value: 0 } };
  private readonly pigeonUniforms = { uBirdTime: { value: 0 } };

  private readonly dummy = new THREE.Object3D();
  private readonly sampleGroundY: (x: number, z: number) => number;
  private elapsed = 0;

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-birds';
    this.sampleGroundY = sampleGroundY;

    // ------------------------------------------------------------------------
    // 1. Soaring Ring-billed Gulls (two-segment articulated flap/glide cycle)
    // ------------------------------------------------------------------------
    const gullGeo = buildSoaringGullGeometry();
    this.gullMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.gullMat.customProgramCacheKey = () => 'mtl-ringbill-gull-soar-v2';
    this.gullMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBirdTime = this.gullUniforms.uBirdTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uBirdTime;
attribute vec4 aWing;
attribute vec4 aGullSeed;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  // Realistic 7.2s gull flight cycle: ~3.2s measured wingbeats -> ~4.0s banked thermal glide
  float cyc = mod(uBirdTime + aGullSeed.y, 7.2);
  float beat = smoothstep(0.0, 0.75, cyc) * (1.0 - smoothstep(3.1, 4.15, cyc));
  float w = uBirdTime * aGullSeed.z + aGullSeed.x;
  float armW = aWing.x;
  float handW = aWing.y;
  float side = aWing.z;

  // Body subtle aerodynamic vertical heave during active wingbeats
  transformed.y -= sin(w - 0.35) * 0.024 * beat * aWing.w;

  if (armW > 0.001) {
    float shoX = side * 0.04;
    float shoY = 0.034;
    float wriX = side * 0.255;
    float wriY = 0.034;

    // Outer hand bends around wrist with natural phase lag (w - 1.15)
    if (handW > 0.001) {
      float handAng = (mix(-0.24, -0.06, beat) + sin(w - 1.15) * 0.42 * beat) * side;
      float ch = cos(handAng);
      float sh = sin(handAng);
      float rx = transformed.x - wriX;
      float ry = transformed.y - wriY;
      transformed.x = wriX + rx * ch - ry * sh;
      transformed.y = wriY + rx * sh + ry * ch;
    }

    // Inner arm & hand flap around shoulder pivot
    float armAng = (mix(0.16, 0.08, beat) + sin(w) * 0.46 * beat) * side * armW;
    float ca = cos(armAng);
    float sa = sin(armAng);
    float bx = transformed.x - shoX;
    float by = transformed.y - shoY;
    transformed.x = shoX + bx * ca - by * sa;
    transformed.y = shoY + bx * sa + by * ca;
    // Slight wing sweep back/forward during stroke
    transformed.z += cos(w) * 0.055 * beat * armW;
  }
}`,
        );
    };

    for (const flock of GULL_FLOCKS) {
      const groundH = sampleGroundY(flock.cx, flock.cz);
      for (let i = 0; i < flock.count; i++) {
        const seed = (i * 1.6180339 + Math.abs(flock.cx) * 0.013) % 1;
        this.gulls.push({
          cx: flock.cx + Math.sin(i * 4.1) * 12,
          cz: flock.cz + Math.cos(i * 3.7) * 12,
          baseY: Math.max(groundH + 11, flock.alt) + (i % 5) * 3.4,
          radius: flock.radius * (0.42 + seed * 0.72),
          speed: (0.14 + (i % 4) * 0.032) * (i % 2 === 0 ? 1 : -1),
          phase: (i / flock.count) * Math.PI * 2,
          scale: 1.14 + (i % 3) * 0.14,
          bobAmp: 1.15 + (i % 3) * 0.6,
          cycleOffset: hash2(i, flock.cx) * 7.2,
          flapRate: 5.8 + (i % 4) * 0.42,
        });
      }
    }

    const gullSeeds = new Float32Array(this.gulls.length * 4);
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      gullSeeds[i * 4] = g.phase * 2.1;
      gullSeeds[i * 4 + 1] = g.cycleOffset;
      gullSeeds[i * 4 + 2] = g.flapRate;
      gullSeeds[i * 4 + 3] = g.scale;
    }
    gullGeo.setAttribute('aGullSeed', new THREE.InstancedBufferAttribute(gullSeeds, 4));

    this.gullMesh = new THREE.InstancedMesh(gullGeo, this.gullMat, this.gulls.length);
    this.gullMesh.frustumCulled = false;
    this.group.add(this.gullMesh);

    // ------------------------------------------------------------------------
    // 2. Perched Ring-billed Gulls on Old Port quays & Lachine Canal shoreline
    // ------------------------------------------------------------------------
    const perchedGeo = buildPerchedGullGeometry();
    this.perchedGullMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.02,
    });
    this.perchedGullMat.customProgramCacheKey = () => 'mtl-ringbill-gull-perched-v1';
    this.perchedGullMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBirdTime = this.perchedGullUniforms.uBirdTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uBirdTime;
attribute vec4 aWing;
attribute float aPerchPhase;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float headW = aWing.x;
  if (headW > 0.001) {
    // Quick attentive gull head glances around harbor
    float stepT = uBirdTime * 0.55 + aPerchPhase;
    float idx = floor(stepT);
    float f = smoothstep(0.0, 0.16, fract(stepT));
    float y0 = (fract(sin(idx * 43.17) * 43758.545) - 0.5) * 1.45;
    float y1 = (fract(sin((idx + 1.0) * 43.17) * 43758.545) - 0.5) * 1.45;
    float yaw = mix(y0, y1, f) * headW;
    float cy = cos(yaw);
    float sy = sin(yaw);
    vec2 piv = vec2(0.0, -0.145);
    vec2 d = transformed.xz - piv;
    transformed.x = piv.x + d.x * cy - d.y * sy;
    transformed.z = piv.y + d.x * sy + d.y * cy;
  }
}`,
        );
    };

    for (const spot of PERCHED_GULL_SPOTS) {
      for (let i = 0; i < spot.count; i++) {
        let px = spot.x;
        let pz = spot.z;
        let rawY = sampleGroundY(px, pz);
        let placed = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          const ang = ((i + attempt * 0.618) / spot.count) * Math.PI * 2 + 0.35;
          const rad = (1.6 + ((i * 3.9) % spot.spread)) * (attempt === 0 ? 1 : 0.65);
          const cx = spot.x + Math.cos(ang) * rad;
          const cz = spot.z + Math.sin(ang) * rad;
          const cy = sampleGroundY(cx, cz);
          if (!isInOldPortWater(cx, cz, cy)) {
            px = cx;
            pz = cz;
            rawY = cy;
            placed = true;
            break;
          }
        }
        if (!placed) {
          // Spread neatly around dry anchor so two perched gulls never overlap at the exact same point
          const ang = (i / spot.count) * Math.PI * 2;
          px = spot.x + Math.cos(ang) * 0.9;
          pz = spot.z + Math.sin(ang) * 0.9;
          rawY = sampleGroundY(px, pz);
        }
        const gy = isOnOldPortQuayDeck(px, pz) ? Math.max(rawY, OLD_PORT_QUAY_Y) : rawY;
        this.perchedGulls.push({
          x: px,
          y: gy,
          z: pz,
          yaw: (i * 1.9 + spot.x * 0.05) % (Math.PI * 2),
          scale: 1.02 + (i % 3) * 0.07,
          phase: i * 1.73 + spot.z * 0.03,
        });
      }
    }

    const perchPhases = new Float32Array(this.perchedGulls.length);
    for (let i = 0; i < this.perchedGulls.length; i++) {
      perchPhases[i] = this.perchedGulls[i].phase;
    }
    perchedGeo.setAttribute('aPerchPhase', new THREE.InstancedBufferAttribute(perchPhases, 1));

    this.perchedGullMesh = new THREE.InstancedMesh(perchedGeo, this.perchedGullMat, this.perchedGulls.length);
    this.perchedGullMesh.frustumCulled = false;
    for (let i = 0; i < this.perchedGulls.length; i++) {
      const pg = this.perchedGulls[i];
      this.dummy.position.set(pg.x, pg.y, pg.z);
      this.dummy.rotation.set(0, pg.yaw, 0);
      this.dummy.scale.setScalar(pg.scale);
      this.dummy.updateMatrix();
      this.perchedGullMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.perchedGullMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.perchedGullMesh);

    // ------------------------------------------------------------------------
    // 3. Montréal Rock Pigeons (Painted Feathers + Iridescent Neck + Ground/Fly)
    // ------------------------------------------------------------------------
    this.pigeonTex = createPigeonFeatherTexture();
    const pigeonGroundGeo = buildGroundedPigeonGeometry();
    const pigeonFlyGeo = buildFlyingPigeonGeometry();

    const makePigeonMat = (flying: boolean): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial({
        map: this.pigeonTex,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.0,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
      });
      m.customProgramCacheKey = () => (flying ? 'mtl-rock-pigeon-fly-v2' : 'mtl-rock-pigeon-ground-v2');
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uBirdTime = this.pigeonUniforms.uBirdTime;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uBirdTime;
attribute vec4 aSheen;
attribute vec4 aPigRig;
attribute vec4 aPigAnim;
varying vec4 vSheen;
varying float vCoat;
varying vec3 vLocalP;`,
          )
          .replace(
            '#include <begin_vertex>',
            flying
              ? `#include <begin_vertex>
vSheen = aSheen;
vCoat = aPigAnim.w;
vLocalP = position;
if (abs(vCoat) > 0.5 && abs(vCoat) < 1.5) {
  vMapUv.y -= 0.5;
}
{
  // Rapid pigeon wingbeats with occasional brief glide beats
  float ph = uBirdTime * 21.0 + aPigAnim.x;
  float glide = smoothstep(0.8, 0.96, sin(uBirdTime * 1.9 + aPigAnim.y)) * 0.78;
  float amp = 1.0 - glide;
  float up = sin(ph);
  float lag = sin(ph - 1.0);
  float isWing = aPigRig.w;
  if (isWing > 0.5) {
    float armW = aPigRig.x;
    float isOuter = aPigRig.y;
    float side = aPigRig.z;
    float shoX = side * 0.03;
    float shoY = 0.163;
    float wriX = side * 0.155;
    float wriY = 0.163;
    if (isOuter > 0.5) {
      float outAng = (0.08 * glide + 0.52 * lag * amp - 0.08) * side;
      float co = cos(outAng);
      float so = sin(outAng);
      float ox = transformed.x - wriX;
      float oy = transformed.y - wriY;
      transformed.x = wriX + ox * co - oy * so;
      transformed.y = wriY + ox * so + oy * co;
    }
    float inAng = (0.18 + 0.16 * glide + 0.82 * up * amp) * side * armW;
    float ci = cos(inAng);
    float si = sin(inAng);
    float ix = transformed.x - shoX;
    float iy = transformed.y - shoY;
    transformed.x = shoX + ix * ci - iy * si;
    transformed.y = shoY + ix * si + iy * ci;
    transformed.z += cos(ph) * 0.025 * amp * armW;
  } else {
    transformed.y -= up * amp * 0.014;
  }
}`
              : `#include <begin_vertex>
vSheen = aSheen;
vCoat = aPigAnim.w;
vLocalP = position;
if (abs(vCoat) > 0.5 && abs(vCoat) < 1.5) {
  vMapUv.y -= 0.5;
}
{
  float peck = aPigAnim.x;
  float headYaw = aPigAnim.y;
  float walkPhase = aPigAnim.z;
  float bodyM = aPigRig.x;
  float headM = aPigRig.y;
  float legM = aPigRig.z;
  float side = aPigRig.w;

  // Head glance + authentic pigeon walking head-bob + sharp pecking dip
  if (headM > 0.001) {
    vec3 nk = vec3(0.0, 0.155, -0.048);
    vec3 d = transformed - nk;
    // Head yaw glance
    float cy = cos(headYaw * headM);
    float sy = sin(headYaw * headM);
    float rx = d.x * cy - d.z * sy;
    float rz = d.x * sy + d.z * cy;
    d.x = rx;
    d.z = rz;
    // Downward peck pitch around neck
    float pAng = -peck * 1.15 * headM;
    float cp = cos(pAng);
    float sp = sin(pAng);
    float py = d.y * cp - d.z * sp;
    float pz = d.y * sp + d.z * cp;
    d.y = py;
    d.z = pz;
    // Pigeon walking head-bob along -Z
    d.z += sin(walkPhase) * 0.018 * headM;
    transformed = nk + d;
  }
  // Whole upper body tilts forward slightly during pecking
  if (bodyM > 0.5) {
    vec3 hip = vec3(0.0, 0.095, 0.01);
    vec3 bd = transformed - hip;
    float bp = -peck * 0.42;
    float cb = cos(bp);
    float sb = sin(bp);
    transformed.y = hip.y + bd.y * cb - bd.z * sb;
    transformed.z = hip.z + bd.y * sb + bd.z * cb;
  }
  // Tiny alternating leg swing while walking
  if (legM > 0.5) {
    float sw = sin(walkPhase + (side > 0.0 ? 0.0 : 3.14159)) * 0.015;
    transformed.z += sw * smoothstep(0.07, 0.0, transformed.y);
  }
}`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec4 vSheen;
varying float vCoat;
varying vec3 vLocalP;`,
          )
          .replace(
            '#include <map_fragment>',
            `vec2 pu = vMapUv;
if (!gl_FrontFacing && pu.x < 0.55) pu.y -= 0.25;
vec4 px = texture2D(map, pu);
diffuseColor.a = px.a;
diffuseColor.rgb *= px.rgb / max(px.a, 0.3);`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
// Natural feral Montréal rock pigeon plumage morphs (blue-bar, chequer, dark, ash-red, pied)
if (vSheen.y > 0.5) {
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  if (vCoat > 0.5 && vCoat < 1.5) {
    diffuseColor.rgb *= 0.58;
  } else if (vCoat < -1.5) {
    diffuseColor.rgb = lum * vec3(0.88, 0.62, 0.52) + vec3(0.012, 0.004, 0.002);
  } else if (vCoat > 1.5) {
    float q = sin(vLocalP.z * 41.0 + sin(vLocalP.y * 60.0 + 1.0) * 1.2 + vLocalP.x * 23.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.76, 0.74) * (0.55 + min(lum * 1.6, 0.45)), smoothstep(-0.1, 0.12, q));
  }
}
// Signature iridescent emerald-green / violet-plum rock dove neck sheen
if (vSheen.x > 0.01) {
  vec3 vd = normalize(vViewPosition);
  float f = abs(dot(normal, vd));
  float w = smoothstep(0.42, 0.94, f * 0.55 + (vSheen.z - 0.163) * 12.0);
  vec3 irid = mix(vec3(0.22, 0.08, 0.25), vec3(0.05, 0.25, 0.18), w);
  diffuseColor.rgb = mix(diffuseColor.rgb, irid * (0.82 + f * 0.72), vSheen.x * 0.72);
  roughnessFactor = mix(roughnessFactor, 0.32, vSheen.x);
  metalnessFactor = vSheen.x * 0.44;
}`,
          );
      };
      return m;
    };

    this.pigeonGroundMat = makePigeonMat(false);
    this.pigeonFlyMat = makePigeonMat(true);

    // Populate grounded park & plaza pigeons
    const morphCycle = [0, 0, -1, 0, 1, -1, 2, -2, 0, -1];
    let pSeq = 0;
    for (const plaza of PIGEON_PLAZAS) {
      for (let i = 0; i < plaza.count; i++) {
        let px = plaza.x;
        let pz = plaza.z;
        let rawY = sampleGroundY(px, pz);
        let placed = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          const ang = ((i + attempt * 0.618) / plaza.count) * Math.PI * 2 + (i % 3) * 0.42;
          const rad = (1.6 + ((i * 6.7) % plaza.spread)) * (attempt === 0 ? 1 : 0.6);
          const cx = plaza.x + Math.cos(ang) * rad;
          const cz = plaza.z + Math.sin(ang) * rad;
          const cy = sampleGroundY(cx, cz);
          if (!isInOldPortWater(cx, cz, cy)) {
            px = cx;
            pz = cz;
            rawY = cy;
            placed = true;
            break;
          }
        }
        if (!placed) {
          const ang = (i / plaza.count) * Math.PI * 2;
          px = plaza.x + Math.cos(ang) * (1.0 + (i % 4) * 0.65);
          pz = plaza.z + Math.sin(ang) * (1.0 + (i % 4) * 0.65);
          rawY = sampleGroundY(px, pz);
        }
        const gy = isOnOldPortQuayDeck(px, pz) ? Math.max(rawY, OLD_PORT_QUAY_Y) : rawY;
        const yaw = (pSeq * 2.13) % (Math.PI * 2);
        this.pigeons.push({
          homeX: px,
          homeZ: pz,
          x: px,
          y: gy,
          z: pz,
          yaw,
          targetYaw: yaw,
          walkDirX: Math.sin(yaw),
          walkDirZ: -Math.cos(yaw),
          walkDist: hash2(pSeq, 11) * 4,
          walkSpeed: 0.22 + hash2(pSeq, 13) * 0.14,
          walkBlend: 0,
          peckPhase: hash2(pSeq, 17) * 10,
          coatMorph: morphCycle[pSeq % morphCycle.length],
          scale: 1.08 + (pSeq % 5) * 0.04,
          flutterTimer: 0,
          flutterDur: 3.0,
          flutterStartX: px,
          flutterStartZ: pz,
          flutterPeakX: px,
          flutterPeakZ: pz,
          flutterPeakY: gy + 5,
          baseGroundY: gy,
          ambientFlyer: false,
          orbitRadius: 0,
          orbitSpeed: 0,
          orbitAlt: 0,
        });
        pSeq++;
      }
    }

    // Populate ambient wheeling plaza/park pigeons
    for (const af of AMBIENT_FLYING_PIGEONS) {
      const gh = sampleGroundY(af.cx, af.cz);
      for (let i = 0; i < af.count; i++) {
        const phase = (i / af.count) * Math.PI * 2;
        this.pigeons.push({
          homeX: af.cx,
          homeZ: af.cz,
          x: af.cx + Math.cos(phase) * af.radius,
          y: gh + af.alt,
          z: af.cz + Math.sin(phase) * af.radius,
          yaw: phase,
          targetYaw: phase,
          walkDirX: 0,
          walkDirZ: 0,
          walkDist: 0,
          walkSpeed: 0,
          walkBlend: 0,
          peckPhase: phase,
          coatMorph: morphCycle[pSeq % morphCycle.length],
          scale: 1.12 + (i % 3) * 0.05,
          flutterTimer: 1,
          flutterDur: 1,
          flutterStartX: af.cx,
          flutterStartZ: af.cz,
          flutterPeakX: af.cx,
          flutterPeakZ: af.cz,
          flutterPeakY: gh + af.alt,
          baseGroundY: gh,
          ambientFlyer: true,
          orbitRadius: af.radius * (0.65 + (i % 3) * 0.22),
          orbitSpeed: (0.42 + (i % 3) * 0.09) * (i % 2 === 0 ? 1 : -1),
          orbitAlt: gh + af.alt + (i % 4) * 1.9,
        });
        pSeq++;
      }
    }

    const totalPigeons = this.pigeons.length;
    this.pigeonGroundAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(totalPigeons * 4), 4);
    this.pigeonFlyAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(totalPigeons * 4), 4);
    this.pigeonGroundAnimAttr.setUsage(THREE.DynamicDrawUsage);
    this.pigeonFlyAnimAttr.setUsage(THREE.DynamicDrawUsage);
    pigeonGroundGeo.setAttribute('aPigAnim', this.pigeonGroundAnimAttr);
    pigeonFlyGeo.setAttribute('aPigAnim', this.pigeonFlyAnimAttr);

    this.pigeonGroundMesh = new THREE.InstancedMesh(pigeonGroundGeo, this.pigeonGroundMat, totalPigeons);
    this.pigeonFlyMesh = new THREE.InstancedMesh(pigeonFlyGeo, this.pigeonFlyMat, totalPigeons);
    this.pigeonGroundMesh.frustumCulled = false;
    this.pigeonFlyMesh.frustumCulled = false;
    this.group.add(this.pigeonGroundMesh, this.pigeonFlyMesh);

    this.update(0.016, 0, 0, false);
  }

  get gullCount(): number {
    return this.gulls.length + this.perchedGulls.length;
  }

  get pigeonCount(): number {
    return this.pigeons.length;
  }

  update(dt: number, riderX: number, riderZ: number, reducedMotion = false): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    if (!reducedMotion) {
      this.elapsed += safeDt;
      this.gullUniforms.uBirdTime.value = this.elapsed;
      this.perchedGullUniforms.uBirdTime.value = this.elapsed;
      this.pigeonUniforms.uBirdTime.value = this.elapsed;
    }

    const t = this.elapsed;
    const dummy = this.dummy;

    // 1. Update soaring Ring-billed Gulls (graceful banked orbits & gentle thermal lift)
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      const ang = g.phase + t * g.speed;
      const x = g.cx + Math.cos(ang) * g.radius;
      const z = g.cz + Math.sin(ang) * g.radius;
      const y = g.baseY + Math.sin(t * 0.72 + g.phase) * g.bobAmp;
      const tangentX = -Math.sin(ang) * Math.sign(g.speed);
      const tangentZ = Math.cos(ang) * Math.sign(g.speed);
      const yaw = Math.atan2(-tangentX, -tangentZ);
      const bank = (g.speed > 0 ? -0.24 : 0.24) + Math.sin(t * 0.9 + g.phase) * 0.06;
      const pitch = Math.cos(t * 0.72 + g.phase) * 0.045;

      dummy.position.set(x, y, z);
      dummy.rotation.set(pitch, yaw, bank, 'YXZ');
      dummy.scale.setScalar(g.scale);
      dummy.updateMatrix();
      this.gullMesh.setMatrixAt(i, dummy.matrix);
    }
    this.gullMesh.instanceMatrix.needsUpdate = true;

    // 2. Update grounded pecking/walking & startled/wheeling Rock Pigeons
    const gAnim = this.pigeonGroundAnimAttr.array as Float32Array;
    const fAnim = this.pigeonFlyAnimAttr.array as Float32Array;

    for (let i = 0; i < this.pigeons.length; i++) {
      const p = this.pigeons[i];
      const baseIdx = i * 4;

      if (p.ambientFlyer) {
        // Ambient urban pigeon wheeling over Old Port / McGill / Place Jacques-Cartier
        const ang = p.peckPhase + t * p.orbitSpeed;
        const x = p.homeX + Math.cos(ang) * p.orbitRadius;
        const z = p.homeZ + Math.sin(ang) * p.orbitRadius;
        const y = p.orbitAlt + Math.sin(t * 1.4 + p.peckPhase) * 1.1;
        const tx = -Math.sin(ang) * Math.sign(p.orbitSpeed);
        const tz = Math.cos(ang) * Math.sign(p.orbitSpeed);
        const yaw = Math.atan2(-tx, -tz);
        const bank = p.orbitSpeed > 0 ? -0.28 : 0.28;

        // Hide ground slot, draw flying slot
        dummy.position.set(x, y, z);
        dummy.rotation.set(0.06, yaw, bank, 'YXZ');
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        this.pigeonFlyMesh.setMatrixAt(i, dummy.matrix);

        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        this.pigeonGroundMesh.setMatrixAt(i, dummy.matrix);

        fAnim[baseIdx] = p.peckPhase * 3.1;
        fAnim[baseIdx + 1] = i * 0.73;
        fAnim[baseIdx + 2] = 0;
        fAnim[baseIdx + 3] = p.coatMorph;
        continue;
      }

      const dx = p.x - riderX;
      const dz = p.z - riderZ;
      const distSq = dx * dx + dz * dz;

      // Startle burst when cyclist approaches within 8.5m!
      if (!reducedMotion && p.flutterTimer <= 0 && distSq < 72.25) {
        const dist = Math.max(0.5, Math.sqrt(distSq));
        p.flutterDur = 2.9 + (i % 4) * 0.45;
        p.flutterTimer = p.flutterDur;
        p.flutterStartX = p.x;
        p.flutterStartZ = p.z;
        const awayX = dx / dist;
        const awayZ = dz / dist;
        const lateral = (i % 2 === 0 ? 1 : -1) * (2.5 + (i % 3));
        p.flutterPeakX = p.x + awayX * 9.5 - awayZ * lateral;
        p.flutterPeakZ = p.z + awayZ * 9.5 + awayX * lateral;
        p.flutterPeakY = p.baseGroundY + 4.4 + (i % 3) * 1.3;
      }

      if (p.flutterTimer > 0 && !reducedMotion) {
        p.flutterTimer = Math.max(0, p.flutterTimer - safeDt);
        const u = 1 - p.flutterTimer / p.flutterDur; // 0 -> 1
        // Smooth arcing flight out from startle point and circling back to land safely at home
        const prevX = p.x;
        const prevZ = p.z;
        const omt = 1 - u;
        p.x = omt * omt * p.flutterStartX + 2 * omt * u * p.flutterPeakX + u * u * p.homeX;
        p.z = omt * omt * p.flutterStartZ + 2 * omt * u * p.flutterPeakZ + u * u * p.homeZ;
        const arc = Math.sin(u * Math.PI);
        p.y = p.baseGroundY + arc * (p.flutterPeakY - p.baseGroundY);

        const vx = p.x - prevX;
        const vz = p.z - prevZ;
        if (vx * vx + vz * vz > 1e-6) {
          p.yaw = Math.atan2(-vx, -vz);
        }
        const pitch = Math.cos(u * Math.PI) * 0.28;
        const bank = Math.sin(u * Math.PI * 2) * 0.24;

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(pitch, p.yaw, bank, 'YXZ');
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        this.pigeonFlyMesh.setMatrixAt(i, dummy.matrix);

        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        this.pigeonGroundMesh.setMatrixAt(i, dummy.matrix);

        fAnim[baseIdx] = p.peckPhase * 4.7;
        fAnim[baseIdx + 1] = i * 1.1;
        fAnim[baseIdx + 2] = 0;
        fAnim[baseIdx + 3] = p.coatMorph;
        continue;
      }

      // Grounded foraging: cycles between gentle head-bobbing strolls & rapid double/triple pecking!
      const cycTime = t + p.peckPhase;
      const cycIdx = Math.floor(cycTime / 4.4);
      const u = (cycTime / 4.4) - cycIdx;
      const modeSeed = hash2(cycIdx + i * 19, 3);
      const isWalking = !reducedMotion && modeSeed > 0.62 && u > 0.15 && u < 0.82;

      if (isWalking) {
        // Choose gentle wander heading that stays inside a cozy 2.4m radius around home spot
        const hdx = p.homeX - p.x;
        const hdz = p.homeZ - p.z;
        const homeDist = Math.hypot(hdx, hdz);
        if (homeDist > 2.2) {
          p.targetYaw = Math.atan2(-hdx, -hdz);
        } else {
          p.targetYaw = hash2(cycIdx, i + 7) * Math.PI * 2;
        }
        const yawDiff = Math.atan2(Math.sin(p.targetYaw - p.yaw), Math.cos(p.targetYaw - p.yaw));
        p.yaw += yawDiff * Math.min(1, safeDt * 3.5);

        const stepX = -Math.sin(p.yaw) * p.walkSpeed * safeDt;
        const stepZ = -Math.cos(p.yaw) * p.walkSpeed * safeDt;
        const nx = p.x + stepX;
        const nz = p.z + stepZ;
        const ny = this.sampleGroundY(nx, nz);
        if (!isInOldPortWater(nx, nz, ny)) {
          p.x = nx;
          p.z = nz;
          p.y = isOnOldPortQuayDeck(nx, nz) ? Math.max(ny, OLD_PORT_QUAY_Y) : ny;
          p.walkDist += p.walkSpeed * safeDt;
        }
        p.walkBlend += (1 - p.walkBlend) * Math.min(1, safeDt * 7);
      } else {
        p.walkBlend += (0 - p.walkBlend) * Math.min(1, safeDt * 7);
      }

      // Rapid realistic double/triple ground peck flicks when stationary
      let peck = 0;
      if (!isWalking && modeSeed <= 0.62) {
        const peaks = modeSeed < 0.3 ? [0.22, 0.36, 0.5] : [0.26, 0.42];
        for (const c of peaks) {
          peck = Math.max(peck, smoothstep(c - 0.055, c - 0.012, u) * (1 - smoothstep(c + 0.012, c + 0.055, u)));
        }
      }
      peck *= 1 - p.walkBlend;

      // Jerky pigeon head glances when standing upright
      const glIdx = Math.floor((t + p.peckPhase) / 0.85);
      const glFrac = (t + p.peckPhase) / 0.85 - glIdx;
      const g0 = (hash2(glIdx - 1, i + 31) - 0.5) * 1.45;
      const g1 = (hash2(glIdx, i + 31) - 0.5) * 1.45;
      const headYaw = lerp(g0, g1, smoothstep(0, 0.18, glFrac)) * (1 - peck) * (1 - p.walkBlend * 0.7);
      const walkBobPhase = (p.walkDist / 0.085) * Math.PI * 2;

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, Math.sin(walkBobPhase) * 0.035 * p.walkBlend, 'YXZ');
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      this.pigeonGroundMesh.setMatrixAt(i, dummy.matrix);

      dummy.scale.setScalar(0.0001);
      dummy.updateMatrix();
      this.pigeonFlyMesh.setMatrixAt(i, dummy.matrix);

      gAnim[baseIdx] = peck;
      gAnim[baseIdx + 1] = headYaw;
      gAnim[baseIdx + 2] = p.walkBlend > 0.05 ? walkBobPhase : 0;
      gAnim[baseIdx + 3] = p.coatMorph;
    }

    this.pigeonGroundMesh.instanceMatrix.needsUpdate = true;
    this.pigeonFlyMesh.instanceMatrix.needsUpdate = true;
    this.pigeonGroundAnimAttr.needsUpdate = true;
    this.pigeonFlyAnimAttr.needsUpdate = true;
  }

  dispose(): void {
    this.gullMesh.geometry.dispose();
    this.gullMat.dispose();
    this.perchedGullMesh.geometry.dispose();
    this.perchedGullMat.dispose();
    this.pigeonGroundMesh.geometry.dispose();
    this.pigeonFlyMesh.geometry.dispose();
    this.pigeonGroundMat.dispose();
    this.pigeonFlyMat.dispose();
    this.pigeonTex.dispose();
  }
}
