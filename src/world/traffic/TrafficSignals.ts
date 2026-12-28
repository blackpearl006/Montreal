import * as THREE from 'three';
import type { TerrainSampler } from '../terrain';
import { Y_OFF_ROAD, Y_OFF_SIDEWALK, type RoadSegmentIndex } from '../chunkConstants';
import { isInOldPortWater } from '../oldPort';

export interface CrosswalkSpot {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  dirX: number;
  dirZ: number;
  roadWidthM: number;
}

export interface SignalQuery {
  isRedOrStop(x: number, z: number, fwdX: number, fwdZ: number): 'green' | 'red' | 'stop';
  getCrossingPedestrians?: () => ReadonlyArray<{ x: number; z: number }>;
}

type LampState = 'green' | 'amber' | 'red';

interface ArmInfo {
  /** Unit vector pointing OUT from the intersection center along this road arm */
  ux: number;
  uz: number;
  kind: number;
  widthM: number;
}

interface IntersectionCandidate {
  x: number;
  z: number;
  axisAX: number;
  axisAZ: number;
  axisBX: number;
  axisBZ: number;
  widthA: number;
  widthB: number;
  isSignalized: boolean;
  arms: ArmInfo[];
}

interface SignalMats {
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  walk: THREE.MeshStandardMaterial;
  hand: THREE.MeshStandardMaterial;
  countdown: THREE.MeshStandardMaterial;
  lastCountdownSec: number;
}

interface ActiveIntersection {
  id: string;
  x: number;
  z: number;
  axisAX: number;
  axisAZ: number;
  axisBX: number;
  axisBZ: number;
  halfWA: number;
  halfWB: number;
  /** Distance from intersection center to white stop bar for traffic traveling along Axis A */
  stopDistA: number;
  /** Distance from intersection center to white stop bar for traffic traveling along Axis B */
  stopDistB: number;
  isSignalized: boolean;
  phaseSec: number;
  stateA: LampState;
  stateB: LampState;
  matsA: SignalMats | null;
  matsB: SignalMats | null;
}

interface StaticSignalBatches {
  mastMatrices: THREE.Matrix4[];
  armMatrices: THREE.Matrix4[];
  horizHeadMatrices: THREE.Matrix4[];
  pedBoxMatrices: THREE.Matrix4[];
  stopPostMatrices: THREE.Matrix4[];
  arretFaceMatrices: THREE.Matrix4[];
}

const SNAP_RADIUS_M = 4.5;
const MIN_INTERSECTION_SPACING_M = 34.0;
const MAX_ACTIVE_INTERSECTIONS = 18;
const MAX_F1_X = 2400;
export const PAINT_Y_OFF = Y_OFF_ROAD + 0.01;

const GREEN_SEC = 12.0;
const AMBER_SEC = 3.0;
const ALL_RED_SEC = 1.5;
const HALF_CYCLE_SEC = GREEN_SEC + AMBER_SEC + ALL_RED_SEC; // 16.5 s
const FULL_CYCLE_SEC = HALF_CYCLE_SEC * 2; // 33.0 s

const RED_ON_COL = 0xff2222;
const RED_OFF_COL = 0x3b1111;
const AMBER_ON_COL = 0xffb300;
const AMBER_OFF_COL = 0x3d2a08;
const GREEN_ON_COL = 0x00e676;
const GREEN_OFF_COL = 0x0b3822;
const WALK_ON_COL = 0xf8fafc;
const WALK_OFF_COL = 0x1e242c;
const HAND_ON_COL = 0xff6200;
const HAND_OFF_COL = 0x361909;
const COUNTDOWN_ON_COL = 0xff7b1a;
const COUNTDOWN_OFF_COL = 0x1a1d22;

function hashOffset(x: number, z: number): number {
  const h = Math.sin(x * 0.0173 + z * 0.0291) * 43758.5453;
  return (h - Math.floor(h)) * FULL_CYCLE_SEC;
}

function defaultRoadWidth(kind: number): number {
  if (kind === 1) return 11.5;
  if (kind === 2) return 8.2;
  return 5.0;
}

function computeAxisStates(phaseSec: number): [LampState, LampState] {
  const t = ((phaseSec % FULL_CYCLE_SEC) + FULL_CYCLE_SEC) % FULL_CYCLE_SEC;
  if (t < GREEN_SEC) return ['green', 'red'];
  if (t < GREEN_SEC + AMBER_SEC) return ['amber', 'red'];
  if (t < HALF_CYCLE_SEC) return ['red', 'red'];
  const t2 = t - HALF_CYCLE_SEC;
  if (t2 < GREEN_SEC) return ['red', 'green'];
  if (t2 < GREEN_SEC + AMBER_SEC) return ['red', 'amber'];
  return ['red', 'red'];
}

function setLampMaterial(
  mat: THREE.MeshStandardMaterial,
  on: boolean,
  onHex: number,
  offHex: number,
  onIntensity: number,
): void {
  mat.color.setHex(on ? onHex : offHex);
  mat.emissive.setHex(on ? onHex : 0x000000);
  mat.emissiveIntensity = on ? onIntensity : 0.0;
}

function applySignalMats(mats: SignalMats, state: LampState, crossWalkGreen: boolean): void {
  setLampMaterial(mats.red, state === 'red', RED_ON_COL, RED_OFF_COL, 3.4);
  setLampMaterial(mats.amber, state === 'amber', AMBER_ON_COL, AMBER_OFF_COL, 3.1);
  setLampMaterial(mats.green, state === 'green', GREEN_ON_COL, GREEN_OFF_COL, 3.1);
  setLampMaterial(mats.walk, crossWalkGreen, WALK_ON_COL, WALK_OFF_COL, 2.5);
  setLampMaterial(mats.hand, !crossWalkGreen, HAND_ON_COL, HAND_OFF_COL, 2.5);
}

function mergeColoredParts(
  parts: { geo: THREE.BufferGeometry; color: number }[],
): THREE.BufferGeometry {
  let totalVerts = 0;
  const expanded: { g: THREE.BufferGeometry; color: THREE.Color }[] = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    expanded.push({ g, color: new THREE.Color(part.color) });
    if (g !== part.geo) part.geo.dispose();
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const { g, color } of expanded) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    for (let i = 0; i < p.count; i++) {
      const ci = (offset + i) * 3;
      col[ci] = color.r;
      col[ci + 1] = color.g;
      col[ci + 2] = color.b;
    }
    offset += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Append a transformed BufferGeometry (with position/normal/uv) into a merged lens geometry list.
 */
function mergeUvGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const expanded = geos.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (!n.attributes.normal) n.computeVertexNormals();
    totalVerts += n.attributes.position.count;
    if (n !== g) g.dispose();
    return n;
  });
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let offset = 0;
  for (const g of expanded) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const u = g.attributes.uv as THREE.BufferAttribute | undefined;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    if (u) uv.set(u.array as Float32Array, offset * 2);
    offset += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  return merged;
}

export const ARRET_SIGN_RADIUS = 0.39;
export const ARRET_SIGN_THICKNESS = 0.02;
export const ARRET_SIGN_CENTER_Y = 2.42;
export const ARRET_SIGN_BACK_Z = 0.032;
export const ARRET_SIGN_FACE_Z = ARRET_SIGN_BACK_Z + ARRET_SIGN_THICKNESS + 0.0015;

/**
 * Draw razor-sharp 512×512 Québec MTQ P-10 `ARRÊT` octagonal sign face texture.
 * Uses geometric Highway Gothic Series C vector letterforms with an exact bold circumflex `Ê`,
 * crisp white retro-reflective inner octagon border, and full-bleed red backing (zero edge fringe).
 */
export function createArretSignTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const MTQ_RED = '#c81422';
  const MTQ_WHITE = '#ffffff';

  // Full-bleed MTQ signal red so mipmaps & bilinear edge taps never bleed black or grey
  ctx.fillStyle = MTQ_RED;
  ctx.fillRect(0, 0, 512, 512);

  const traceOct = (cx: number, cy: number, r: number): void => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Crisp white retro-reflective inner octagon border with sharp 135° mitered corners
  // Mesh flat-to-flat edge sits at R = 256 (apothem 236.5 px); r = 237 with lw = 15 leaves a crisp ~10 px outer red lip
  ctx.strokeStyle = MTQ_WHITE;
  ctx.lineWidth = 15;
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  traceOct(256, 256, 237);
  ctx.stroke();

  // Exact Québec MTQ P-10 Highway Gothic Series C vector typography: "ARRÊT"
  // Total word width = 350 px (centered at x = 256 -> [81..431]), cap height = 124 px ([204..328]), uniform stroke = 17.5 px
  const yTop = 204;
  const yBot = 328;
  const H = yBot - yTop;
  const sw = 17.5;

  const drawA = (x0: number, w: number): void => {
    const xm = x0 + w * 0.5;
    ctx.fillStyle = MTQ_WHITE;
    ctx.beginPath();
    ctx.moveTo(x0, yBot);
    ctx.lineTo(xm - 10.5, yTop);
    ctx.lineTo(xm + 10.5, yTop);
    ctx.lineTo(x0 + w, yBot);
    ctx.lineTo(x0 + w - 18.5, yBot);
    ctx.lineTo(xm + 12.5, yBot - 26);
    ctx.lineTo(xm - 12.5, yBot - 26);
    ctx.lineTo(x0 + 18.5, yBot);
    ctx.closePath();
    ctx.fill();

    // Inner triangular counter above crossbar
    ctx.fillStyle = MTQ_RED;
    ctx.beginPath();
    ctx.moveTo(xm, yTop + 28);
    ctx.lineTo(xm + 10.5, yBot - 44);
    ctx.lineTo(xm - 10.5, yBot - 44);
    ctx.closePath();
    ctx.fill();
  };

  const drawR = (x0: number, w: number): void => {
    const bowlH = 68;
    const rOut = bowlH * 0.5; // 34
    const rIn = rOut - sw; // 16.5
    const cy = yTop + rOut;
    const cx = x0 + w - rOut;

    ctx.fillStyle = MTQ_WHITE;
    // Left vertical stem
    ctx.fillRect(x0, yTop, sw, H);

    // Outer semicircular bowl
    ctx.beginPath();
    ctx.moveTo(x0 + sw * 0.5, yTop);
    ctx.lineTo(cx, yTop);
    ctx.arc(cx, cy, rOut, -Math.PI * 0.5, Math.PI * 0.5, false);
    ctx.lineTo(x0 + sw * 0.5, yTop + bowlH);
    ctx.closePath();
    ctx.fill();

    // Diagonal leg descending cleanly to baseline
    ctx.beginPath();
    ctx.moveTo(x0 + 23.5, yTop + bowlH - 2);
    ctx.lineTo(x0 + 42, yTop + bowlH - 4);
    ctx.lineTo(x0 + w, yBot);
    ctx.lineTo(x0 + w - 18.5, yBot);
    ctx.closePath();
    ctx.fill();

    // Inner bowl counter cutout
    ctx.fillStyle = MTQ_RED;
    ctx.beginPath();
    ctx.moveTo(x0 + sw, yTop + sw);
    ctx.lineTo(cx, yTop + sw);
    ctx.arc(cx, cy, rIn, -Math.PI * 0.5, Math.PI * 0.5, false);
    ctx.lineTo(x0 + sw, yTop + bowlH - sw);
    ctx.closePath();
    ctx.fill();
  };

  const drawEWithCircumflex = (x0: number, w: number): void => {
    ctx.fillStyle = MTQ_WHITE;
    // Vertical stem + three crisp horizontal bars
    ctx.fillRect(x0, yTop, sw, H);
    ctx.fillRect(x0, yTop, w, sw);
    ctx.fillRect(x0, yTop + (H - sw) * 0.48, w - 9, sw);
    ctx.fillRect(x0, yBot - sw, w, sw);

    // Exact bold Québec MTQ circumflex chevron centered squarely over E (flat horizontal feet)
    const cx = x0 + w * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, yTop - 44);
    ctx.lineTo(cx + 28, yTop - 16);
    ctx.lineTo(cx + 12, yTop - 16);
    ctx.lineTo(cx, yTop - 28);
    ctx.lineTo(cx - 12, yTop - 16);
    ctx.lineTo(cx - 28, yTop - 16);
    ctx.closePath();
    ctx.fill();
  };

  const drawT = (x0: number, w: number): void => {
    ctx.fillStyle = MTQ_WHITE;
    ctx.fillRect(x0, yTop, w, sw);
    ctx.fillRect(x0 + (w - sw) * 0.5, yTop, sw, H);
  };

  let cursorX = 81;
  drawA(cursorX, 72);
  cursorX += 72 + 10;
  drawR(cursorX, 60);
  cursorX += 60 + 13;
  drawR(cursorX, 60);
  cursorX += 60 + 13;
  drawEWithCircumflex(cursorX, 54);
  cursorX += 54 + 10;
  drawT(cursorX, 58);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createSignalLensTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.72, '#e2e8f0');
  grad.addColorStop(1, '#94a3b8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  for (let y = 10; y < 120; y += 12) {
    for (let x = 10; x < 120; x += 12) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.strokeStyle = 'rgba(15, 20, 28, 0.55)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWalkIconTexture(isWalk: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, 128, 128);

  if (isWalk) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(68, 26, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(66, 40);
    ctx.lineTo(58, 72);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(58, 72);
    ctx.lineTo(40, 110);
    ctx.moveTo(58, 72);
    ctx.lineTo(84, 110);
    ctx.stroke();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 48);
    ctx.lineTo(38, 68);
    ctx.moveTo(64, 48);
    ctx.lineTo(90, 62);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(36, 56, 56, 46, 14);
    ctx.fill();
    const fingerX = [42, 54, 66, 78];
    for (let i = 0; i < fingerX.length; i++) {
      const topY = i === 1 || i === 2 ? 18 : 24;
      ctx.beginPath();
      ctx.roundRect(fingerX[i], topY, 9.5, 44, 4.5);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.roundRect(22, 56, 18, 10, 5);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCountdownTexture(sec: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, 96, 128);

  if (sec > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 68px "Helvetica Neue", Arial, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(sec).padStart(2, '0'), 48, 68);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Curved open-bottom tunnel sun-visor/cowl over a signal lens (solid double-layered shell
 * so it renders cleanly with FrontSide on our shared vertex-colored material).
 */
function createSolidTunnelCowl(radius: number, length: number): THREE.BufferGeometry {
  const arc = Math.PI * 1.24;
  const segs = 8;
  const th = 0.012;
  const pos: number[] = [];
  const norm: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    nx: number, ny: number, nz: number,
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = -arc * 0.5 + (i / segs) * arc;
    const a1 = -arc * 0.5 + ((i + 1) / segs) * arc;
    const s0 = Math.sin(a0), c0 = Math.cos(a0);
    const s1 = Math.sin(a1), c1 = Math.cos(a1);
    const nmS = Math.sin((a0 + a1) * 0.5);
    const nmC = Math.cos((a0 + a1) * 0.5);

    const rOut = radius;
    const rIn = radius - th;
    // Outer curved face
    pushTri(s0 * rOut, c0 * rOut, 0, s1 * rOut, c1 * rOut, 0, s1 * rOut, c1 * rOut, length, nmS, nmC, 0);
    pushTri(s0 * rOut, c0 * rOut, 0, s1 * rOut, c1 * rOut, length, s0 * rOut, c0 * rOut, length, nmS, nmC, 0);
    // Inner curved face (facing inward)
    pushTri(s1 * rIn, c1 * rIn, 0, s0 * rIn, c0 * rIn, 0, s0 * rIn, c0 * rIn, length, -nmS, -nmC, 0);
    pushTri(s1 * rIn, c1 * rIn, 0, s0 * rIn, c0 * rIn, length, s1 * rIn, c1 * rIn, length, -nmS, -nmC, 0);
    // Front rim lip (+Z)
    pushTri(s0 * rOut, c0 * rOut, length, s1 * rOut, c1 * rOut, length, s1 * rIn, c1 * rIn, length, 0, 0, 1);
    pushTri(s0 * rOut, c0 * rOut, length, s1 * rIn, c1 * rIn, length, s0 * rIn, c0 * rIn, length, 0, 0, 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.translate(0, 0.01, 0);
  return geo;
}

/**
 * Exact regular 8-sided octagonal ARRÊT front face using `CircleGeometry(r, 8)` rotated
 * `Math.PI / 8` (22.5°) so top, bottom, left, and right edges are strictly horizontal/vertical.
 * UVs are re-projected from the rotated planar positions so the `ARRÊT` artwork stays strictly level (0° tilt).
 */
export function createArretFaceGeometry(
  radius = ARRET_SIGN_RADIUS,
  offsetY = ARRET_SIGN_CENTER_Y,
  offsetZ = ARRET_SIGN_FACE_Z,
): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(radius, 8);
  geo.rotateZ(Math.PI / 8);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const invDiameter = 1 / (2 * radius);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * invDiameter + 0.5, pos.getY(i) * invDiameter + 0.5);
  }
  uv.needsUpdate = true;

  if (offsetY !== 0 || offsetZ !== 0) {
    geo.translate(0, offsetY, offsetZ);
  }
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Flat-faceted 8-sided extruded anodized aluminum rim wall (`0.02 m` deep) matching
 * `CircleGeometry(rRim, 8)` rotated `Math.PI / 8`.
 */
function createOctagonalRimWallGeometry(
  rRim: number,
  zBack: number,
  zFront: number,
  centerY: number,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const vx: number[] = [];
  const vy: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    vx.push(Math.cos(a) * rRim);
    vy.push(Math.sin(a) * rRim + centerY);
  }

  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const midA = ((i + 1) * Math.PI) / 4;
    const nx = Math.cos(midA);
    const ny = Math.sin(midA);

    const x0 = vx[i], y0 = vy[i];
    const x1 = vx[j], y1 = vy[j];

    // Outward CCW winding: (p0=front_i, p1=back_i, p2=back_j) and (p0=front_i, p2=back_j, p3=front_j)
    pos.push(
      x0, y0, zFront, x0, y0, zBack, x1, y1, zBack,
      x0, y0, zFront, x1, y1, zBack, x1, y1, zFront,
    );
    for (let k = 0; k < 6; k++) {
      norm.push(nx, ny, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Complete physical Québec ARRÊT stop-sign hardware merged into a single vertex-colored
 * geometry for zero-overhead instancing:
 * - Sidewalk bolted steel anchor shoe (baseplate + 4 corner anchor bolts + Telespar breakaway sleeve)
 * - Strictly plumb galvanized perforated square steel Telespar post with punched holes & top cap
 * - Rear mounting brackets, saddle shims & hex bolts
 * - Exact `0.02 m` anodized aluminum 8-sided rim + outer bezel lip + matte grey octagonal backplate
 */
export function createArretHardwareGeometry(radius = ARRET_SIGN_RADIUS): THREE.BufferGeometry {
  const ANCHOR_BASE = 0x525b66;
  const ANCHOR_SLEEVE = 0x7b8694;
  const GALV_POST = 0xb4bec8;
  const PERF_HOLE = 0x262c34;
  const CLAMP_STEEL = 0x697482;
  const BACKPLATE_GREY = 0x7d8793;
  const ANODIZED_RIM = 0xd3dbe4;

  const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

  // 1. Clean concrete-bolted base anchor shoe on the sidewalk corner
  const basePlate = new THREE.BoxGeometry(0.18, 0.020, 0.18);
  basePlate.translate(0, 0.010, 0);
  parts.push({ geo: basePlate, color: ANCHOR_BASE });

  for (const bx of [-0.062, 0.062]) {
    for (const bz of [-0.062, 0.062]) {
      const bolt = new THREE.CylinderGeometry(0.010, 0.011, 0.026, 6);
      bolt.translate(bx, 0.021, bz);
      parts.push({ geo: bolt, color: CLAMP_STEEL });
    }
  }

  const sleeve = new THREE.BoxGeometry(0.072, 0.16, 0.072);
  sleeve.translate(0, 0.095, 0);
  parts.push({ geo: sleeve, color: ANCHOR_SLEEVE });

  const sleevePin = new THREE.CylinderGeometry(0.008, 0.008, 0.088, 6);
  sleevePin.rotateZ(Math.PI / 2);
  sleevePin.translate(0, 0.145, 0);
  parts.push({ geo: sleevePin, color: ANCHOR_BASE });

  // 2. Strictly plumb galvanized perforated square Telespar post (y = 0..2.74 m, hidden cleanly behind top of sign)
  const postH = 2.74;
  const post = new THREE.BoxGeometry(0.052, postH, 0.052);
  post.translate(0, postH * 0.5, 0);
  parts.push({ geo: post, color: GALV_POST });

  const postCap = new THREE.BoxGeometry(0.058, 0.014, 0.058);
  postCap.translate(0, postH + 0.007, 0);
  parts.push({ geo: postCap, color: ANCHOR_SLEEVE });

  // Punched Telespar perforation holes on all 4 post faces from y = 0.28 m to 1.97 m
  for (let hy = 0.28; hy <= 1.98; hy += 0.13) {
    const holeFB = new THREE.BoxGeometry(0.014, 0.014, 0.0545);
    holeFB.translate(0, hy, 0);
    parts.push({ geo: holeFB, color: PERF_HOLE });

    const holeLR = new THREE.BoxGeometry(0.0545, 0.014, 0.014);
    holeLR.translate(0, hy, 0);
    parts.push({ geo: holeLR, color: PERF_HOLE });
  }

  // 3. Rear mounting brackets, saddle clamps, stiffening bars & hex bolts
  for (const dy of [-0.18, 0.18]) {
    const by = ARRET_SIGN_CENTER_Y + dy;

    const clamp = new THREE.BoxGeometry(0.068, 0.036, 0.064);
    clamp.translate(0, by, 0);
    parts.push({ geo: clamp, color: CLAMP_STEEL });

    const shim = new THREE.BoxGeometry(0.078, 0.044, 0.012);
    shim.translate(0, by, 0.027);
    parts.push({ geo: shim, color: CLAMP_STEEL });

    const rearRib = new THREE.BoxGeometry(0.30, 0.022, 0.006);
    rearRib.translate(0, by, ARRET_SIGN_BACK_Z - 0.003);
    parts.push({ geo: rearRib, color: CLAMP_STEEL });

    const nut = new THREE.CylinderGeometry(0.010, 0.010, 0.016, 6);
    nut.rotateX(Math.PI / 2);
    nut.translate(0, by, -0.035);
    parts.push({ geo: nut, color: ANCHOR_BASE });
  }

  // 4. Exact 0.02 m anodized aluminum octagonal rim + outer bezel + matte grey rear backplate
  const rRim = radius + 0.004;
  const zBack = ARRET_SIGN_BACK_Z;
  const zFront = ARRET_SIGN_BACK_Z + ARRET_SIGN_THICKNESS;

  const rimWalls = createOctagonalRimWallGeometry(rRim, zBack, zFront, ARRET_SIGN_CENTER_Y);
  parts.push({ geo: rimWalls, color: ANODIZED_RIM });

  const frontBezel = new THREE.CircleGeometry(rRim, 8);
  frontBezel.rotateZ(Math.PI / 8);
  frontBezel.translate(0, ARRET_SIGN_CENTER_Y, zFront);
  parts.push({ geo: frontBezel, color: ANODIZED_RIM });

  const rearBackplate = new THREE.CircleGeometry(rRim, 8);
  rearBackplate.rotateZ(Math.PI / 8);
  rearBackplate.rotateY(Math.PI);
  rearBackplate.translate(0, ARRET_SIGN_CENTER_Y, zBack);
  parts.push({ geo: rearBackplate, color: BACKPLATE_GREY });

  return mergeColoredParts(parts);
}

function computeRoadsKey(roads: readonly RoadSegmentIndex[]): string {
  const n = roads.length;
  if (n === 0) return '0';
  const a = roads[0];
  const m = roads[n >> 1];
  const z = roads[n - 1];
  return `${n}|${a.x1.toFixed(1)},${a.z1.toFixed(1)}|${m.x1.toFixed(1)},${m.z1.toFixed(1)}|${z.x2.toFixed(1)},${z.z2.toFixed(1)}`;
}

/**
 * Authentic Montreal traffic signal & Québec `ARRÊT` stop-sign manager (ultra-low draw-call instanced architecture):
 * - All static signal poles, tapered cantilever arms, horizontal & vertical signal housings with front-only
 *   yellow reflective borders & curved tunnel visors, pedestrian housings, push-buttons, and ARRÊT posts
 *   render via 6 shared `InstancedMesh` batches across all active intersections!
 * - Dynamic glowing LED lenses (red square, amber diamond, green circle) & live pedestrian countdown
 *   displays batch per intersection axis with zero per-frame allocations.
 */
export class TrafficSignalManager implements SignalQuery {
  readonly root = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private intersections: ActiveIntersection[] = [];
  private crosswalks: CrosswalkSpot[] = [];
  private disposables: Array<{ dispose: () => void }> = [];

  private lastRoadsKey = '';
  private lastFocusX = 1e9;
  private lastFocusZ = 1e9;

  // Shared immutable geometries & materials lazily created once and disposed in dispose()
  private sharedInitialized = false;
  private staticMetalMat!: THREE.MeshStandardMaterial;
  private arretFrontMat!: THREE.MeshStandardMaterial;
  private paintMat!: THREE.MeshStandardMaterial;
  private arretTex: THREE.CanvasTexture | null = null;
  private lensTex: THREE.CanvasTexture | null = null;
  private walkTex: THREE.CanvasTexture | null = null;
  private handTex: THREE.CanvasTexture | null = null;
  private countdownTexes: Array<THREE.CanvasTexture | null> = [];

  // Instanced merged static assemblies
  private mastAndVerticalGeo!: THREE.BufferGeometry;
  private armUnitGeo!: THREE.BufferGeometry;
  private horizHeadStaticGeo!: THREE.BufferGeometry;
  private pedAssemblyStaticGeo!: THREE.BufferGeometry;
  private stopPostStaticGeo!: THREE.BufferGeometry;
  private arretFaceGeo!: THREE.BufferGeometry;

  // Base lens templates (cloned & transformed per axis into merged BufferGeometries)
  private redLensTpl!: THREE.PlaneGeometry;
  private amberLensTpl!: THREE.PlaneGeometry;
  private greenLensTpl!: THREE.CircleGeometry;
  private vRedLensTpl!: THREE.PlaneGeometry;
  private vAmberLensTpl!: THREE.PlaneGeometry;
  private vGreenLensTpl!: THREE.CircleGeometry;
  private pedLensTpl!: THREE.PlaneGeometry;

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;
    this.root.name = 'MontrealTrafficSignals';
  }

  private ensureSharedAssets(): void {
    if (this.sharedInitialized) return;
    this.sharedInitialized = true;

    this.staticMetalMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.54,
    });

    this.arretTex = createArretSignTexture();
    this.arretFrontMat = new THREE.MeshStandardMaterial({
      color: this.arretTex ? 0xffffff : 0xc81422,
      map: this.arretTex,
      roughness: 0.28,
      metalness: 0.08,
    });

    this.lensTex = createSignalLensTexture();
    this.walkTex = createWalkIconTexture(true);
    this.handTex = createWalkIconTexture(false);
    this.countdownTexes = [];
    for (let s = 0; s <= 15; s++) {
      this.countdownTexes.push(createCountdownTexture(s));
    }

    this.paintMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.72,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const POLE = 0x1a1f26;
    const HOUSING = 0x14181e;
    const COWL = 0x0f1217;
    const YELLOW = 0xf4c400;
    const BTN_YELLOW = 0xeab308;
    const STEEL = 0xcbd5e1;

    // 1. Merged Mast Pole + Base + Collar + Cap + Secondary Vertical Signal Head (facing +Z)
    {
      const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
      const base = new THREE.CylinderGeometry(0.24, 0.30, 0.34, 8);
      base.translate(0, 0.17, 0);
      parts.push({ geo: base, color: POLE });

      const pole = new THREE.CylinderGeometry(0.088, 0.145, 5.65, 10);
      pole.translate(0, 2.825, 0);
      parts.push({ geo: pole, color: POLE });

      const collar = new THREE.CylinderGeometry(0.14, 0.15, 0.24, 8);
      collar.translate(0, 5.46, 0);
      parts.push({ geo: collar, color: POLE });

      const cap = new THREE.CylinderGeometry(0.055, 0.098, 0.14, 10);
      cap.translate(0, 5.72, 0);
      parts.push({ geo: cap, color: POLE });

      // Secondary vertical near-side Montreal signal head at y = 3.45m, z = 0.24m
      const vy0 = 3.45;
      const vz0 = 0.24;
      const vBack = new THREE.BoxGeometry(0.54, 1.22, 0.028);
      vBack.translate(0, vy0, vz0 - 0.105);
      parts.push({ geo: vBack, color: HOUSING });

      // Front-only yellow retro-reflective border strips
      for (const dy of [0.589, -0.589]) {
        const bh = new THREE.BoxGeometry(0.54, 0.042, 0.012);
        bh.translate(0, vy0 + dy, vz0 - 0.088);
        parts.push({ geo: bh, color: YELLOW });
      }
      for (const dx of [-0.249, 0.249]) {
        const bv = new THREE.BoxGeometry(0.042, 1.22, 0.012);
        bv.translate(dx, vy0, vz0 - 0.088);
        parts.push({ geo: bv, color: YELLOW });
      }

      const vBody = new THREE.BoxGeometry(0.38, 1.06, 0.22);
      vBody.translate(0, vy0, vz0);
      parts.push({ geo: vBody, color: HOUSING });

      for (const dy of [0.34, 0, -0.34]) {
        const cowl = createSolidTunnelCowl(0.132, 0.19);
        cowl.translate(0, vy0 + dy, vz0 + 0.11);
        parts.push({ geo: cowl, color: COWL });
      }

      this.mastAndVerticalGeo = mergeColoredParts(parts);
    }

    // 2. Tapered Horizontal Cantilever Arm (unit length along -X from 0 to -1, centered at -0.5)
    {
      const arm = new THREE.CylinderGeometry(0.052, 0.088, 1, 8);
      arm.rotateZ(Math.PI / 2);
      this.armUnitGeo = mergeColoredParts([{ geo: arm, color: POLE }]);
    }

    // 3. Merged Overhead Horizontal Montreal Signal Head (dark backplate + front-only yellow border + cowls + drop rods)
    {
      const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
      for (const dx of [-0.36, 0.36]) {
        const drop = new THREE.CylinderGeometry(0.028, 0.028, 0.36, 6);
        drop.translate(dx, 0.32, 0);
        parts.push({ geo: drop, color: POLE });
      }

      const backplate = new THREE.BoxGeometry(1.58, 0.66, 0.032);
      backplate.translate(0, 0, -0.13);
      parts.push({ geo: backplate, color: HOUSING });

      // Front-only narrow yellow reflective border (rear stays sleek matte charcoal!)
      for (const dy of [0.304, -0.304]) {
        const bh = new THREE.BoxGeometry(1.58, 0.052, 0.012);
        bh.translate(0, dy, -0.111);
        parts.push({ geo: bh, color: YELLOW });
      }
      for (const dx of [-0.764, 0.764]) {
        const bv = new THREE.BoxGeometry(0.052, 0.66, 0.012);
        bv.translate(dx, 0, -0.111);
        parts.push({ geo: bv, color: YELLOW });
      }

      const housing = new THREE.BoxGeometry(1.38, 0.48, 0.26);
      parts.push({ geo: housing, color: HOUSING });

      for (const dx of [-0.44, 0, 0.44]) {
        const cowl = createSolidTunnelCowl(0.162, 0.23);
        cowl.translate(dx, 0, 0.13);
        parts.push({ geo: cowl, color: COWL });
      }

      this.horizHeadStaticGeo = mergeColoredParts(parts);
    }

    // 4. Merged Pedestrian Signal Housing + Sun-Hood + Tactile Push-Button Box (origin at ground y=0, facing +Z)
    {
      const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
      const pedBox = new THREE.BoxGeometry(0.68, 0.36, 0.22);
      pedBox.translate(0, 2.52, 0.22);
      parts.push({ geo: pedBox, color: HOUSING });

      const pedHood = new THREE.BoxGeometry(0.68, 0.032, 0.15);
      pedHood.translate(0, 2.685, 0.36);
      parts.push({ geo: pedHood, color: COWL });

      const btn = new THREE.BoxGeometry(0.14, 0.24, 0.095);
      btn.translate(0, 1.12, 0.155);
      parts.push({ geo: btn, color: BTN_YELLOW });

      const btnDisk = new THREE.CylinderGeometry(0.032, 0.036, 0.022, 10);
      btnDisk.rotateX(Math.PI / 2);
      btnDisk.translate(0, 1.10, 0.208);
      parts.push({ geo: btnDisk, color: STEEL });

      this.pedAssemblyStaticGeo = mergeColoredParts(parts);
    }

    // 5. Merged Minor-Intersection ARRÊT Galvanized Perforated Post + Anchor Shoe + 0.02 m Anodized Rim & Grey Backplate
    this.stopPostStaticGeo = createArretHardwareGeometry(ARRET_SIGN_RADIUS);
    this.arretFaceGeo = createArretFaceGeometry(ARRET_SIGN_RADIUS, ARRET_SIGN_CENTER_Y, ARRET_SIGN_FACE_Z);

    this.redLensTpl = new THREE.PlaneGeometry(0.25, 0.25);
    this.amberLensTpl = new THREE.PlaneGeometry(0.21, 0.21);
    this.amberLensTpl.rotateZ(Math.PI / 4);
    this.greenLensTpl = new THREE.CircleGeometry(0.14, 16);

    this.vRedLensTpl = new THREE.PlaneGeometry(0.20, 0.20);
    this.vAmberLensTpl = new THREE.PlaneGeometry(0.17, 0.17);
    this.vAmberLensTpl.rotateZ(Math.PI / 4);
    this.vGreenLensTpl = new THREE.CircleGeometry(0.115, 14);

    this.pedLensTpl = new THREE.PlaneGeometry(0.18, 0.24);
  }

  private clearActiveMeshes(): void {
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables = [];
    this.intersections = [];
    this.crosswalks = [];
    this.root.clear();
  }

  private createSignalMats(): SignalMats {
    const red = new THREE.MeshStandardMaterial({
      color: RED_OFF_COL,
      map: this.lensTex,
      emissive: 0x000000,
      emissiveMap: this.lensTex,
      emissiveIntensity: 0,
      roughness: 0.18,
      metalness: 0.05,
    });
    const amber = new THREE.MeshStandardMaterial({
      color: AMBER_OFF_COL,
      map: this.lensTex,
      emissive: 0x000000,
      emissiveMap: this.lensTex,
      emissiveIntensity: 0,
      roughness: 0.18,
      metalness: 0.05,
    });
    const green = new THREE.MeshStandardMaterial({
      color: GREEN_OFF_COL,
      map: this.lensTex,
      emissive: 0x000000,
      emissiveMap: this.lensTex,
      emissiveIntensity: 0,
      roughness: 0.18,
      metalness: 0.05,
    });
    const walk = new THREE.MeshStandardMaterial({
      color: WALK_OFF_COL,
      map: this.walkTex,
      emissive: 0x000000,
      emissiveMap: this.walkTex,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    const hand = new THREE.MeshStandardMaterial({
      color: HAND_ON_COL,
      map: this.handTex,
      emissive: HAND_ON_COL,
      emissiveMap: this.handTex,
      emissiveIntensity: 2.5,
      roughness: 0.25,
    });
    const countdown = new THREE.MeshStandardMaterial({
      color: COUNTDOWN_OFF_COL,
      map: this.countdownTexes[0] ?? null,
      emissive: 0x000000,
      emissiveMap: this.countdownTexes[0] ?? null,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    this.disposables.push(red, amber, green, walk, hand, countdown);
    return { red, amber, green, walk, hand, countdown, lastCountdownSec: -1 };
  }

  private applyCountdownDisplay(mats: SignalMats, remainingSec: number): void {
    const sec = remainingSec > 0 ? Math.min(15, Math.ceil(remainingSec)) : 0;
    if (sec === mats.lastCountdownSec) return;
    mats.lastCountdownSec = sec;
    const tex = this.countdownTexes[sec] ?? null;
    mats.countdown.map = tex;
    mats.countdown.emissiveMap = tex;
    if (sec > 0) {
      mats.countdown.color.setHex(COUNTDOWN_ON_COL);
      mats.countdown.emissive.setHex(COUNTDOWN_ON_COL);
      mats.countdown.emissiveIntensity = 2.6;
    } else {
      mats.countdown.color.setHex(COUNTDOWN_OFF_COL);
      mats.countdown.emissive.setHex(0x000000);
      mats.countdown.emissiveIntensity = 0;
    }
  }

  private detectCandidates(
    roads: readonly RoadSegmentIndex[],
    focusX: number,
    focusZ: number,
  ): IntersectionCandidate[] {
    interface ClusterNode {
      x: number;
      z: number;
      count: number;
      rawSegCount: number;
      arms: ArmInfo[];
    }

    const cellSize = SNAP_RADIUS_M;
    const grid = new Map<string, number[]>();
    const nodes: ClusterNode[] = [];

    const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

    const findOrCreateNode = (x: number, z: number): number => {
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = grid.get(cellKey(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const idx = bucket[i];
            const n = nodes[idx];
            if (Math.hypot(x - n.x, z - n.z) <= SNAP_RADIUS_M) {
              const nc = n.count + 1;
              n.x = (n.x * n.count + x) / nc;
              n.z = (n.z * n.count + z) / nc;
              n.count = nc;
              return idx;
            }
          }
        }
      }
      const idx = nodes.length;
      nodes.push({ x, z, count: 1, rawSegCount: 0, arms: [] });
      const key = cellKey(cx, cz);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(idx);
      return idx;
    };

    const addArm = (node: ClusterNode, ux: number, uz: number, kind: number, widthM: number): void => {
      node.rawSegCount++;
      for (let i = 0; i < node.arms.length; i++) {
        const a = node.arms[i];
        const dot = a.ux * ux + a.uz * uz;
        if (dot > 0.96) {
          if (kind < a.kind) a.kind = kind;
          if (widthM > a.widthM) a.widthM = widthM;
          return;
        }
      }
      node.arms.push({ ux, uz, kind, widthM });
    };

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind < 1 || r.kind > 3) continue;
      if (!Number.isFinite(r.x1) || !Number.isFinite(r.z1) || !Number.isFinite(r.x2) || !Number.isFinite(r.z2)) {
        continue;
      }
      if (r.x1 > MAX_F1_X && r.x2 > MAX_F1_X) continue;
      const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
      if (len < 4.5) continue;

      const ux = (r.x2 - r.x1) / len;
      const uz = (r.z2 - r.z1) / len;
      const w = Number.isFinite(r.widthM) && r.widthM > 2 ? r.widthM : defaultRoadWidth(r.kind);

      const n1 = findOrCreateNode(r.x1, r.z1);
      const n2 = findOrCreateNode(r.x2, r.z2);
      if (n1 === n2) continue;

      addArm(nodes[n1], ux, uz, r.kind, w);
      addArm(nodes[n2], -ux, -uz, r.kind, w);
    }

    const candidates: Array<{ cand: IntersectionCandidate; dist: number }> = [];

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.rawSegCount < 3 || n.arms.length < 3) continue;
      if (n.x > MAX_F1_X) continue;

      const groundY = this.terrain.getHeight(n.x, n.z);
      if (isInOldPortWater(n.x, n.z, groundY)) continue;

      let hasCrossing = false;
      for (let a = 0; a < n.arms.length && !hasCrossing; a++) {
        for (let b = a + 1; b < n.arms.length; b++) {
          const dot = Math.abs(n.arms[a].ux * n.arms[b].ux + n.arms[a].uz * n.arms[b].uz);
          if (dot < 0.85) {
            hasCrossing = true;
            break;
          }
        }
      }
      if (!hasCrossing) continue;

      let hasKind1 = false;
      let primaryArm = n.arms[0];
      for (let a = 0; a < n.arms.length; a++) {
        const arm = n.arms[a];
        if (arm.kind === 1) hasKind1 = true;
        if (
          arm.kind < primaryArm.kind ||
          (arm.kind === primaryArm.kind && arm.widthM > primaryArm.widthM)
        ) {
          primaryArm = arm;
        }
      }

      const axisAX = primaryArm.ux;
      const axisAZ = primaryArm.uz;
      const axisBX = -axisAZ;
      const axisBZ = axisAX;

      let widthA = primaryArm.widthM;
      let widthB = hasKind1 ? 9.2 : 7.8;
      let maxBWeight = -1;
      for (let a = 0; a < n.arms.length; a++) {
        const arm = n.arms[a];
        const dotA = Math.abs(arm.ux * axisAX + arm.uz * axisAZ);
        if (dotA > 0.72) {
          if (arm.widthM > widthA) widthA = arm.widthM;
        } else {
          const dotB = Math.abs(arm.ux * axisBX + arm.uz * axisBZ);
          if (dotB > maxBWeight) {
            maxBWeight = dotB;
            widthB = arm.widthM;
          } else if (Math.abs(dotB - maxBWeight) < 0.25 && arm.widthM > widthB) {
            widthB = arm.widthM;
          }
        }
      }

      widthA = Math.max(5.2, Math.min(18.0, widthA));
      widthB = Math.max(5.2, Math.min(18.0, widthB));

      candidates.push({
        cand: {
          x: n.x,
          z: n.z,
          axisAX,
          axisAZ,
          axisBX,
          axisBZ,
          widthA,
          widthB,
          isSignalized: hasKind1,
          arms: n.arms,
        },
        dist: Math.hypot(n.x - focusX, n.z - focusZ),
      });
    }

    candidates.sort((a, b) => a.dist - b.dist);

    const selected: IntersectionCandidate[] = [];
    for (let i = 0; i < candidates.length && selected.length < MAX_ACTIVE_INTERSECTIONS; i++) {
      const c = candidates[i].cand;
      let tooClose = false;
      for (let j = 0; j < selected.length; j++) {
        if (Math.hypot(c.x - selected[j].x, c.z - selected[j].z) < MIN_INTERSECTION_SPACING_M) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        selected.push(c);
      }
    }

    return selected;
  }

  private pushGroundQuad(
    pos: number[],
    norm: number[],
    uv: number[],
    idx: number[],
    cx: number,
    cz: number,
    ux: number,
    uz: number,
    vx: number,
    vz: number,
    halfU: number,
    halfV: number,
  ): void {
    const base = pos.length / 3;
    const corners: [number, number][] = [
      [-halfU, -halfV],
      [halfU, -halfV],
      [halfU, halfV],
      [-halfU, halfV],
    ];
    for (let i = 0; i < 4; i++) {
      const px = cx + ux * corners[i][0] + vx * corners[i][1];
      const pz = cz + uz * corners[i][0] + vz * corners[i][1];
      const py = this.terrain.getHeight(px, pz) + PAINT_Y_OFF;
      pos.push(px, py, pz);
      norm.push(0, 1, 0);
      uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  private addCrosswalkAndStopBar(
    pos: number[],
    norm: number[],
    uv: number[],
    idx: number[],
    interId: string,
    armLabel: string,
    cx: number,
    cz: number,
    outX: number,
    outZ: number,
    roadWidth: number,
    crosswalkSetback: number,
    isOncomingRightSide: boolean,
  ): void {
    const rightX = -outZ;
    const rightZ = outX;

    // Crosswalk center along this arm (zebra stripes are emitted by chunkBuffers.ts; only stop bar + ped metadata here)
    const cwCenterX = cx + outX * crosswalkSetback;
    const cwCenterZ = cz + outZ * crosswalkSetback;
    const halfW = roadWidth * 0.5;

    if (isOncomingRightSide) {
      const stopDist = crosswalkSetback + 1.85;
      const laneHalf = Math.max(1.2, halfW * 0.48);
      const laneCenterLat = -halfW * 0.5;
      const bx = cx + outX * stopDist + rightX * laneCenterLat;
      const bz = cz + outZ * stopDist + rightZ * laneCenterLat;
      this.pushGroundQuad(
        pos,
        norm,
        uv,
        idx,
        bx,
        bz,
        outX,
        outZ,
        rightX,
        rightZ,
        0.23,
        laneHalf,
      );
    }

    this.crosswalks.push({
      id: `${interId}_${armLabel}`,
      x1: cwCenterX - rightX * halfW,
      z1: cwCenterZ - rightZ * halfW,
      x2: cwCenterX + rightX * halfW,
      z2: cwCenterZ + rightZ * halfW,
      dirX: rightX,
      dirZ: rightZ,
      roadWidthM: roadWidth,
    });
  }

  private buildSignalizedIntersection(
    cand: IntersectionCandidate,
    interId: string,
    batches: StaticSignalBatches,
    paintPos: number[],
    paintNorm: number[],
    paintUv: number[],
    paintIdx: number[],
  ): ActiveIntersection {
    const halfWA = cand.widthA * 0.5;
    const halfWB = cand.widthB * 0.5;
    const cwSetbackA = halfWB + 1.45;
    const cwSetbackB = halfWA + 1.45;
    const stopDistA = cwSetbackA + 1.85;
    const stopDistB = cwSetbackB + 1.85;

    const phaseSec = hashOffset(cand.x, cand.z);
    const [stateA, stateB] = computeAxisStates(phaseSec);
    const matsA = this.createSignalMats();
    const matsB = this.createSignalMats();
    applySignalMats(matsA, stateA, stateB === 'red' && stateA === 'green');
    applySignalMats(matsB, stateB, stateA === 'red' && stateB === 'green');
    this.syncCountdownsForPhase(phaseSec, matsA, matsB);

    const lensBuckets = {
      A: {
        red: [] as THREE.BufferGeometry[],
        amber: [] as THREE.BufferGeometry[],
        green: [] as THREE.BufferGeometry[],
        walk: [] as THREE.BufferGeometry[],
        hand: [] as THREE.BufferGeometry[],
        countdown: [] as THREE.BufferGeometry[],
      },
      B: {
        red: [] as THREE.BufferGeometry[],
        amber: [] as THREE.BufferGeometry[],
        green: [] as THREE.BufferGeometry[],
        walk: [] as THREE.BufferGeometry[],
        hand: [] as THREE.BufferGeometry[],
        countdown: [] as THREE.BufferGeometry[],
      },
    };

    const cornerSpecs: Array<{
      sA: 1 | -1;
      sB: 1 | -1;
      faceX: number;
      faceZ: number;
      armLen: number;
      axis: 'A' | 'B';
      pedAxis: 'A' | 'B';
      pedFaceX: number;
      pedFaceZ: number;
    }> = [
      {
        sA: 1,
        sB: 1,
        faceX: -cand.axisAX,
        faceZ: -cand.axisAZ,
        armLen: Math.min(5.4, halfWA + 1.4),
        axis: 'A',
        pedAxis: 'B',
        pedFaceX: -cand.axisBX,
        pedFaceZ: -cand.axisBZ,
      },
      {
        sA: -1,
        sB: -1,
        faceX: cand.axisAX,
        faceZ: cand.axisAZ,
        armLen: Math.min(5.4, halfWA + 1.4),
        axis: 'A',
        pedAxis: 'B',
        pedFaceX: cand.axisBX,
        pedFaceZ: cand.axisBZ,
      },
      {
        sA: -1,
        sB: 1,
        faceX: -cand.axisBX,
        faceZ: -cand.axisBZ,
        armLen: Math.min(5.4, halfWB + 1.4),
        axis: 'B',
        pedAxis: 'A',
        pedFaceX: cand.axisAX,
        pedFaceZ: cand.axisAZ,
      },
      {
        sA: 1,
        sB: -1,
        faceX: cand.axisBX,
        faceZ: cand.axisBZ,
        armLen: Math.min(5.4, halfWB + 1.4),
        axis: 'B',
        pedAxis: 'A',
        pedFaceX: -cand.axisAX,
        pedFaceZ: -cand.axisAZ,
      },
    ];

    const mPole = new THREE.Matrix4();
    const mPed = new THREE.Matrix4();
    const mLocal = new THREE.Matrix4();
    const mWorld = new THREE.Matrix4();
    const qRot = new THREE.Quaternion();
    const vPos = new THREE.Vector3();
    const vScale = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    const pushLens = (
      list: THREE.BufferGeometry[],
      tpl: THREE.BufferGeometry,
      parentMat: THREE.Matrix4,
      lx: number,
      ly: number,
      lz: number,
    ) => {
      const g = tpl.clone();
      mLocal.makeTranslation(lx, ly, lz);
      mWorld.multiplyMatrices(parentMat, mLocal);
      g.applyMatrix4(mWorld);
      list.push(g);
    };

    for (let i = 0; i < cornerSpecs.length; i++) {
      const c = cornerSpecs[i];
      const px = cand.x + cand.axisAX * (c.sA * (halfWB + 1.15)) + cand.axisBX * (c.sB * (halfWA + 1.15));
      const pz = cand.z + cand.axisAZ * (c.sA * (halfWB + 1.15)) + cand.axisBZ * (c.sB * (halfWA + 1.15));
      const py = this.terrain.getHeight(px, pz) + 0.16;
      const yaw = Math.atan2(c.faceX, c.faceZ);
      const pedYaw = Math.atan2(c.pedFaceX, c.pedFaceZ);

      // 1. Mast pole + secondary vertical signal head transform
      qRot.setFromAxisAngle(yAxis, yaw);
      mPole.compose(vPos.set(px, py, pz), qRot, vScale.set(1, 1, 1));
      batches.mastMatrices.push(mPole.clone());

      // 2. Horizontal tapered cantilever arm (extends along local -X at y = 5.46m, flush with drop rods)
      mLocal.compose(vPos.set(-c.armLen * 0.5, 5.46, 0), new THREE.Quaternion(), vScale.set(c.armLen, 1, 1));
      mWorld.multiplyMatrices(mPole, mLocal);
      batches.armMatrices.push(mWorld.clone());

      // 3. Overhead horizontal signal head hanging along the arm at headX
      const headX = -Math.max(1.9, c.armLen * 0.62);
      const mountY = 5.10;
      mLocal.makeTranslation(headX, mountY, 0);
      mWorld.multiplyMatrices(mPole, mLocal);
      batches.horizHeadMatrices.push(mWorld.clone());

      // 4. Overhead + vertical glowing lenses batched into this intersection's axis bucket
      const bucket = lensBuckets[c.axis];
      pushLens(bucket.red, this.redLensTpl, mWorld, -0.44, 0, 0.138);
      pushLens(bucket.amber, this.amberLensTpl, mWorld, 0, 0, 0.138);
      pushLens(bucket.green, this.greenLensTpl, mWorld, 0.44, 0, 0.138);

      pushLens(bucket.red, this.vRedLensTpl, mPole, 0, 3.45 + 0.34, 0.24 + 0.116);
      pushLens(bucket.amber, this.vAmberLensTpl, mPole, 0, 3.45, 0.24 + 0.116);
      pushLens(bucket.green, this.vGreenLensTpl, mPole, 0, 3.45 - 0.34, 0.24 + 0.116);

      // 5. Eye-level pedestrian signal box (WALK | HAND | LIVE COUNTDOWN) + yellow push button
      qRot.setFromAxisAngle(yAxis, pedYaw);
      mPed.compose(vPos.set(px, py, pz), qRot, vScale.set(1, 1, 1));
      batches.pedBoxMatrices.push(mPed.clone());

      const pedBucket = lensBuckets[c.pedAxis];
      pushLens(pedBucket.walk, this.pedLensTpl, mPed, -0.21, 2.52, 0.335);
      pushLens(pedBucket.hand, this.pedLensTpl, mPed, 0.0, 2.52, 0.335);
      pushLens(pedBucket.countdown, this.pedLensTpl, mPed, 0.21, 2.52, 0.335);
    }

    // Emit just 1 merged mesh per active lens material per axis (12 draw calls per intersection total!)
    const emitAxisLenses = (
      bucket: typeof lensBuckets.A,
      mats: SignalMats,
    ) => {
      const pairs: ReadonlyArray<[THREE.BufferGeometry[], THREE.MeshStandardMaterial]> = [
        [bucket.red, mats.red],
        [bucket.amber, mats.amber],
        [bucket.green, mats.green],
        [bucket.walk, mats.walk],
        [bucket.hand, mats.hand],
        [bucket.countdown, mats.countdown],
      ];
      for (const [geos, mat] of pairs) {
        if (geos.length === 0) continue;
        const merged = mergeUvGeometries(geos);
        const mesh = new THREE.Mesh(merged, mat);
        this.root.add(mesh);
        this.disposables.push(merged);
      }
    };
    emitAxisLenses(lensBuckets.A, matsA);
    emitAxisLenses(lensBuckets.B, matsB);

    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Apos', cand.x, cand.z, cand.axisAX, cand.axisAZ, cand.widthA, cwSetbackA, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Aneg', cand.x, cand.z, -cand.axisAX, -cand.axisAZ, cand.widthA, cwSetbackA, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Bpos', cand.x, cand.z, cand.axisBX, cand.axisBZ, cand.widthB, cwSetbackB, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Bneg', cand.x, cand.z, -cand.axisBX, -cand.axisBZ, cand.widthB, cwSetbackB, true,
    );

    return {
      id: interId,
      x: cand.x,
      z: cand.z,
      axisAX: cand.axisAX,
      axisAZ: cand.axisAZ,
      axisBX: cand.axisBX,
      axisBZ: cand.axisBZ,
      halfWA,
      halfWB,
      stopDistA,
      stopDistB,
      isSignalized: true,
      phaseSec,
      stateA,
      stateB,
      matsA,
      matsB,
    };
  }

  private buildStopSignIntersection(
    cand: IntersectionCandidate,
    interId: string,
    batches: StaticSignalBatches,
    paintPos: number[],
    paintNorm: number[],
    paintUv: number[],
    paintIdx: number[],
  ): ActiveIntersection {
    const halfWA = cand.widthA * 0.5;
    const halfWB = cand.widthB * 0.5;
    const cwSetbackA = halfWB + 1.15;
    const cwSetbackB = halfWA + 1.15;
    const stopDistA = cwSetbackA + 1.85;
    const stopDistB = cwSetbackB + 1.85;

    const mPost = new THREE.Matrix4();
    const qRot = new THREE.Quaternion();
    const vPos = new THREE.Vector3();
    const vScale = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);

    const isClearOfOtherArms = (px: number, pz: number, armIdx: number): boolean => {
      const dx = px - cand.x;
      const dz = pz - cand.z;
      for (let j = 0; j < cand.arms.length; j++) {
        if (j === armIdx) continue;
        const other = cand.arms[j];
        const proj = dx * other.ux + dz * other.uz;
        if (proj < -1.0) continue;
        const perp = Math.abs(-dx * other.uz + dz * other.ux);
        if (perp < other.widthM * 0.5 + 0.95) return false;
      }
      return true;
    };

    for (let i = 0; i < cand.arms.length; i++) {
      const arm = cand.arms[i];
      const dotA = Math.abs(arm.ux * cand.axisAX + arm.uz * cand.axisAZ);
      const isAlongA = dotA >= 0.72;
      const roadW = isAlongA ? cand.widthA : cand.widthB;
      const cwSetback = isAlongA ? cwSetbackA : cwSetbackB;

      const rightX = -arm.uz;
      const rightZ = arm.ux;
      const latOffset = roadW * 0.5 + 1.15;
      let alongOffset = cwSetback + 1.45;
      let postX = cand.x + arm.ux * alongOffset - rightX * latOffset;
      let postZ = cand.z + arm.uz * alongOffset - rightZ * latOffset;

      // Ensure sidewalk corner anchor sits cleanly clear of angled cross-street asphalt
      for (let step = 0; step < 3 && !isClearOfOtherArms(postX, postZ, i); step++) {
        alongOffset += 0.85;
        postX = cand.x + arm.ux * alongOffset - rightX * latOffset;
        postZ = cand.z + arm.uz * alongOffset - rightZ * latOffset;
      }

      const groundY = this.terrain.getHeight(postX, postZ);
      if (!isInOldPortWater(postX, postZ, groundY)) {
        const postY = groundY + Y_OFF_SIDEWALK;
        // Strictly plumb post (rotation.x = 0, rotation.z = 0; pure yaw facing oncoming traffic)
        qRot.setFromAxisAngle(yAxis, Math.atan2(arm.ux, arm.uz));
        mPost.compose(vPos.set(postX, postY, postZ), qRot, vScale);
        const instMat = mPost.clone();
        batches.stopPostMatrices.push(instMat);
        batches.arretFaceMatrices.push(instMat);
      }

      this.addCrosswalkAndStopBar(
        paintPos, paintNorm, paintUv, paintIdx,
        interId, `arm${i}`, cand.x, cand.z, arm.ux, arm.uz, roadW, cwSetback, true,
      );
    }

    return {
      id: interId,
      x: cand.x,
      z: cand.z,
      axisAX: cand.axisAX,
      axisAZ: cand.axisAZ,
      axisBX: cand.axisBX,
      axisBZ: cand.axisBZ,
      halfWA,
      halfWB,
      stopDistA,
      stopDistB,
      isSignalized: false,
      phaseSec: 0,
      stateA: 'red',
      stateB: 'red',
      matsA: null,
      matsB: null,
    };
  }

  private syncCountdownsForPhase(p: number, matsA: SignalMats, matsB: SignalMats): void {
    const remA = p < GREEN_SEC + AMBER_SEC ? GREEN_SEC + AMBER_SEC - p : 0;
    const p2 = p - HALF_CYCLE_SEC;
    const remB = p2 >= 0 && p2 < GREEN_SEC + AMBER_SEC ? GREEN_SEC + AMBER_SEC - p2 : 0;
    this.applyCountdownDisplay(matsA, remA);
    this.applyCountdownDisplay(matsB, remB);
  }

  /**
   * Detect real street intersections around `(focusX, focusZ)` and build Montreal horizontal
   * traffic lights (arterial) or Québec `ARRÊT` stop signs (minor/neighborhood), plus stop bars.
   */
  sync(roads: RoadSegmentIndex[], focusX: number, focusZ: number): void {
    const key = computeRoadsKey(roads);
    const moved = Math.hypot(focusX - this.lastFocusX, focusZ - this.lastFocusZ);
    if (key === this.lastRoadsKey && moved < 22 && this.intersections.length > 0) {
      return;
    }

    this.lastRoadsKey = key;
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;

    this.ensureSharedAssets();
    this.clearActiveMeshes();

    if (roads.length === 0) return;

    const candidates = this.detectCandidates(roads, focusX, focusZ);
    if (candidates.length === 0) return;

    const batches: StaticSignalBatches = {
      mastMatrices: [],
      armMatrices: [],
      horizHeadMatrices: [],
      pedBoxMatrices: [],
      stopPostMatrices: [],
      arretFaceMatrices: [],
    };
    const paintPos: number[] = [];
    const paintNorm: number[] = [];
    const paintUv: number[] = [];
    const paintIdx: number[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      const interId = `${Math.round(cand.x)}_${Math.round(cand.z)}`;
      if (cand.isSignalized) {
        this.intersections.push(
          this.buildSignalizedIntersection(cand, interId, batches, paintPos, paintNorm, paintUv, paintIdx),
        );
      } else {
        this.intersections.push(
          this.buildStopSignIntersection(cand, interId, batches, paintPos, paintNorm, paintUv, paintIdx),
        );
      }
    }

    // Emit ALL static signal & ARRÊT hardware in at most 6 InstancedMesh draw calls total!
    const addBatch = (geo: THREE.BufferGeometry, mat: THREE.Material, matrices: THREE.Matrix4[]) => {
      if (matrices.length === 0) return;
      const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
      for (let i = 0; i < matrices.length; i++) {
        inst.setMatrixAt(i, matrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.root.add(inst);
      this.disposables.push(inst);
    };

    addBatch(this.mastAndVerticalGeo, this.staticMetalMat, batches.mastMatrices);
    addBatch(this.armUnitGeo, this.staticMetalMat, batches.armMatrices);
    addBatch(this.horizHeadStaticGeo, this.staticMetalMat, batches.horizHeadMatrices);
    addBatch(this.pedAssemblyStaticGeo, this.staticMetalMat, batches.pedBoxMatrices);
    addBatch(this.stopPostStaticGeo, this.staticMetalMat, batches.stopPostMatrices);
    addBatch(this.arretFaceGeo, this.arretFrontMat, batches.arretFaceMatrices);

    if (paintIdx.length > 0) {
      const paintGeo = new THREE.BufferGeometry();
      paintGeo.setAttribute('position', new THREE.Float32BufferAttribute(paintPos, 3));
      paintGeo.setAttribute('normal', new THREE.Float32BufferAttribute(paintNorm, 3));
      paintGeo.setAttribute('uv', new THREE.Float32BufferAttribute(paintUv, 2));
      paintGeo.setIndex(paintIdx);
      const paintMesh = new THREE.Mesh(paintGeo, this.paintMat);
      paintMesh.receiveShadow = true;
      this.root.add(paintMesh);
      this.disposables.push(paintGeo);
    }
  }

  /**
   * Advance all signal clocks and update active lens emissive & pedestrian countdown states.
   * Zero allocations per frame.
   */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = dt > 0.25 ? 0.25 : dt;

    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      if (!inter.isSignalized || !inter.matsA || !inter.matsB) continue;

      let p = inter.phaseSec + step;
      if (p >= FULL_CYCLE_SEC) p -= FULL_CYCLE_SEC;
      inter.phaseSec = p;

      let nextA: LampState;
      let nextB: LampState;
      if (p < GREEN_SEC) {
        nextA = 'green';
        nextB = 'red';
      } else if (p < GREEN_SEC + AMBER_SEC) {
        nextA = 'amber';
        nextB = 'red';
      } else if (p < HALF_CYCLE_SEC) {
        nextA = 'red';
        nextB = 'red';
      } else {
        const p2 = p - HALF_CYCLE_SEC;
        if (p2 < GREEN_SEC) {
          nextA = 'red';
          nextB = 'green';
        } else if (p2 < GREEN_SEC + AMBER_SEC) {
          nextA = 'red';
          nextB = 'amber';
        } else {
          nextA = 'red';
          nextB = 'red';
        }
      }

      if (nextA !== inter.stateA || nextB !== inter.stateB) {
        inter.stateA = nextA;
        inter.stateB = nextB;
        applySignalMats(inter.matsA, nextA, nextB === 'red' && nextA === 'green');
        applySignalMats(inter.matsB, nextB, nextA === 'red' && nextB === 'green');
      }
      this.syncCountdownsForPhase(p, inter.matsA, inter.matsB);
    }
  }

  /**
   * Fast distance/dot check for vehicles approaching a stop line along `(fwdX, fwdZ)`.
   */
  isRedOrStop(x: number, z: number, fwdX: number, fwdZ: number): 'green' | 'red' | 'stop' {
    const fLen = Math.hypot(fwdX, fwdZ);
    if (fLen < 1e-4) return 'green';
    const fx = fwdX / fLen;
    const fz = fwdZ / fLen;

    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      const dx = inter.x - x;
      const dz = inter.z - z;
      if (dx > 34 || dx < -34 || dz > 34 || dz < -34) continue;

      const dotA = fx * inter.axisAX + fz * inter.axisAZ;
      const dotB = fx * inter.axisBX + fz * inter.axisBZ;
      const absA = dotA < 0 ? -dotA : dotA;
      const absB = dotB < 0 ? -dotB : dotB;
      if (absA < 0.7 && absB < 0.7) continue;

      const useA = absA >= absB;
      const sign = useA ? (dotA >= 0 ? 1 : -1) : (dotB >= 0 ? 1 : -1);
      const ax = (useA ? inter.axisAX : inter.axisBX) * sign;
      const az = (useA ? inter.axisAZ : inter.axisBZ) * sign;
      const rx = -az;
      const rz = ax;

      const ahead = dx * ax + dz * az;
      const latRaw = dx * rx + dz * rz;
      const lat = latRaw < 0 ? -latRaw : latRaw;
      const halfRoad = useA ? inter.halfWA : inter.halfWB;
      if (lat > halfRoad + 2.2) continue;

      const stopDist = useA ? inter.stopDistA : inter.stopDistB;
      const distToStop = ahead - stopDist;
      if (distToStop < 0.0 || distToStop > 12.5) continue;

      if (!inter.isSignalized) {
        return 'stop';
      }

      const st = useA ? inter.stateA : inter.stateB;
      if (st === 'red') return 'red';
      if (st === 'amber' && distToStop >= 2.0) return 'red';
    }

    return 'green';
  }

  /**
   * Returns true when pedestrians crossing along `(crossDirX, crossDirZ)` have a safe walk phase.
   */
  isWalkGreen(x: number, z: number, crossDirX: number, crossDirZ: number): boolean {
    const cLen = Math.hypot(crossDirX, crossDirZ);
    if (cLen < 1e-4) return true;
    const cx = crossDirX / cLen;
    const cz = crossDirZ / cLen;

    let best: ActiveIntersection | null = null;
    let bestDist = 30.0;
    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      const d = Math.hypot(inter.x - x, inter.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = inter;
      }
    }

    if (!best) return true;
    if (!best.isSignalized) return true;

    const absA = Math.abs(cx * best.axisAX + cz * best.axisAZ);
    const absB = Math.abs(cx * best.axisBX + cz * best.axisBZ);

    if (absA >= absB) {
      return best.stateB === 'red' && best.stateA === 'green';
    }
    return best.stateA === 'red' && best.stateB === 'green';
  }

  /**
   * Returns active zebra crosswalk endpoints for road-crossing pedestrians.
   */
  getCrosswalks(): readonly CrosswalkSpot[] {
    return this.crosswalks;
  }

  /**
   * Cleanly dispose all geometries, materials, and textures owned by this manager.
   */
  dispose(): void {
    this.clearActiveMeshes();
    if (!this.sharedInitialized) return;
    this.sharedInitialized = false;

    this.staticMetalMat.dispose();
    this.arretFrontMat.dispose();
    this.paintMat.dispose();
    this.arretTex?.dispose();
    this.lensTex?.dispose();
    this.walkTex?.dispose();
    this.handTex?.dispose();
    for (let i = 0; i < this.countdownTexes.length; i++) {
      this.countdownTexes[i]?.dispose();
    }
    this.countdownTexes = [];
    this.arretTex = null;
    this.lensTex = null;
    this.walkTex = null;
    this.handTex = null;

    this.mastAndVerticalGeo.dispose();
    this.armUnitGeo.dispose();
    this.horizHeadStaticGeo.dispose();
    this.pedAssemblyStaticGeo.dispose();
    this.stopPostStaticGeo.dispose();
    this.arretFaceGeo.dispose();
    this.redLensTpl.dispose();
    this.amberLensTpl.dispose();
    this.greenLensTpl.dispose();
    this.vRedLensTpl.dispose();
    this.vAmberLensTpl.dispose();
    this.vGreenLensTpl.dispose();
    this.pedLensTpl.dispose();
  }
}
