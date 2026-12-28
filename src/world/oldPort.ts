import * as THREE from 'three';
import type { BuildingCollider } from './collision';
import { WATER_THRESHOLD_M } from './terrainHeight';
import { loadPbrMaps } from './textures';

export const OLD_PORT_QUAY_Y = 2.55;
export const GRANDE_ROUE_ROOT_Y = 2.0;
export const GRANDE_ROUE_ISLAND_DECK_Y = GRANDE_ROUE_ROOT_Y + 1.36;
export const GRANDE_ROUE_BRIDGE_DECK_Y = GRANDE_ROUE_ROOT_Y + 1.675;
const MICRO_PROP_CULL_DIST_SQ = 600 * 600;

export interface OldPortLandmarkMeta {
  id: string;
  name: string;
  nameFr: string;
  category: 'landmark' | 'university' | 'plaza';
  x: number;
  z: number;
  heightM: number;
  floors?: number;
  halfW: number;
  halfD: number;
  neighborhoodEn: string;
  neighborhoodFr: string;
  descriptionEn: string;
  descriptionFr: string;
}

export const OLD_PORT_LANDMARK_META: readonly OldPortLandmarkMeta[] = [
  {
    id: 'lm-science-imax',
    name: 'Montreal Science Centre & IMAX®TELUS',
    nameFr: 'Centre des sciences & Cinéma IMAX®TELUS',
    category: 'landmark',
    x: 1287.3,
    z: 22.2,
    heightM: 20,
    halfW: 32,
    halfD: 74,
    neighborhoodEn: 'Old Port · Quai King-Edward',
    neighborhoodFr: 'Vieux-Port · Quai King-Edward',
    descriptionEn:
      'Interactive science museum & giant-screen IMAX®TELUS theatre spanning Quai King-Edward beside the paved Old Port promenade, facing Habitat 67 and the St. Lawrence skyline.',
    descriptionFr:
      'Musée scientifique interactif et cinéma IMAX®TELUS sur le quai King-Edward, bordé par la promenade du Vieux-Port face à Habitat 67.',
  },
  {
    id: 'lm-voiles-en-voiles',
    name: 'Voiles en Voiles · Old Port Adventure Park',
    nameFr: 'Voiles en Voiles · Parc d’aventures',
    category: 'landmark',
    x: 1576.0,
    z: -466.8,
    heightM: 22,
    halfW: 28,
    halfD: 36,
    neighborhoodEn: 'Old Port · Bassin Bonsecours',
    neighborhoodFr: 'Vieux-Port · Bassin Bonsecours',
    descriptionEn:
      'Family amusement & aerial adventure park built into twin 18th-century wooden pirate ships with tall rigged masts, sails, rope courses, and festive midway kiosks.',
    descriptionFr:
      'Parc familial et parcours aériens construits sur deux grands voiliers de pirates du XVIIIe siècle au cœur du Vieux-Port.',
  },
  {
    id: 'lm-zipline-bungee',
    name: 'MTL Zipline',
    nameFr: 'Tyrolienne MTL',
    category: 'landmark',
    x: 1545.0,
    z: -415.0,
    heightM: 34,
    halfW: 12,
    halfD: 12,
    neighborhoodEn: 'Old Port · Bassin Bonsecours',
    neighborhoodFr: 'Vieux-Port · Bassin Bonsecours',
    descriptionEn:
      'Canada’s first urban zipline launching riders high across Bassin Bonsecours toward Quai Jacques-Cartier.',
    descriptionFr:
      'Première tyrolienne urbaine au Canada surplombant le bassin Bonsecours vers le quai Jacques-Cartier.',
  },
  {
    id: 'lm-clock-tower',
    name: 'Clock Tower & Clock Tower Beach',
    nameFr: 'Tour de l’Horloge & Plage de l’Horloge',
    category: 'landmark',
    x: 1732.0,
    z: -800.2,
    heightM: 45,
    halfW: 16,
    halfD: 16,
    neighborhoodEn: 'Old Port · Quai de l’Horloge',
    neighborhoodFr: 'Vieux-Port · Quai de l’Horloge',
    descriptionEn:
      'Iconic 1922 white maritime memorial clock tower rising 45 m above the St. Lawrence River beside the golden sands and bright-blue parasols of Plage de l’Horloge.',
    descriptionFr:
      'Emblématique tour commémorative blanche de 1922 haute de 45 m, voisine du sable doré et des parasols bleus de la plage de l’Horloge.',
  },
];

// La Grande Roue root transform (`heroDistricts.ts`): position (1482.3, -355.6), rotation.y = +0.42 rad
const GR_CX = 1482.3;
const GR_CZ = -355.6;
const GR_COS = Math.cos(0.42);
const GR_SIN = Math.sin(0.42);

/**
 * Pure inverse check into La Grande Roue's local frame (matching Three.js rotation.y = +0.42).
 * Returns true strictly inside the Bassin Bonsecours water moat and FALSE on the dry island strip
 * and the walk-only wooden pedestrian footbridge.
 */
export function isInGrandeRoueWaterMoat(x: number, z: number): boolean {
  const dx = x - GR_CX;
  const dz = z - GR_CZ;
  // Inverse of rotation.y(θ): (x' = dx*cos - dz*sin, z' = dx*sin + dz*cos)
  const lx = dx * GR_COS - dz * GR_SIN;
  const lz = dx * GR_SIN + dz * GR_COS;

  // Outside overall water basin bounds (slightly padded for safety against standing on rim edge)
  if (lx < -30.5 || lx > 42.5 || lz < -53.5 || lz > 53.5) {
    return false;
  }
  // Safe on the central dry stone/wood island strip
  if (Math.abs(lx) <= 13.0 && Math.abs(lz) <= 29.0) {
    return false;
  }
  // Safe on the walk-only arched wooden footbridge connecting west shore -> island
  if (lx >= -55.0 && lx <= -12.5 && lz >= 7.2 && lz <= 12.8) {
    return false;
  }
  return true;
}

const PROMENADE_PATH: ReadonlyArray<readonly [number, number]> = [
  [1215, 75],
  [1345, -185],
  [1415, -385],
  [1490, -560],
  [1645, -735],
];

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq)) : 0;
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

/**
 * Returns true if (x, z) sits on any paved dry Old Port concrete quay, boardwalk, pier,
 * Grande Roue dry island, footbridge, Voiles en Voiles deck, or Clock Tower Beach.
 */
export function isOnOldPortQuayDeck(x: number, z: number): boolean {
  // 1. La Grande Roue dry island strip & walk-only wooden footbridge
  const dx = x - GR_CX;
  const dz = z - GR_CZ;
  const lx = dx * GR_COS - dz * GR_SIN;
  const lz = dx * GR_SIN + dz * GR_COS;
  if (Math.abs(lx) <= 13.0 && Math.abs(lz) <= 29.0) return true;
  if (lx >= -55.0 && lx <= -12.5 && lz >= 7.2 && lz <= 12.8) return true;

  // 2. Continuous paved Promenade du Vieux-Port waterfront walkway band
  for (let i = 0; i < PROMENADE_PATH.length - 1; i++) {
    const [x1, z1] = PROMENADE_PATH[i];
    const [x2, z2] = PROMENADE_PATH[i + 1];
    if (distToSegment(x, z, x1, z1, x2, z2) <= 16.5 && !isInGrandeRoueWaterMoat(x, z)) {
      return true;
    }
  }

  // 3. West harbor plaza beside La Grande Roue (outside moat)
  if (x >= 1394 && x <= 1452 && z >= -435 && z <= -280 && !isInGrandeRoueWaterMoat(x, z)) {
    return true;
  }

  // 4. Quai King-Edward (Montreal Science Centre & IMAX®TELUS pier)
  if (x >= 1252 && x <= 1326 && z >= -56 && z <= 102) return true;

  // 5. Voiles en Voiles pirate-ship park & MTL Zipline / Bungee concrete pier
  if (x >= 1530 && x <= 1612 && z >= -512 && z <= -398) return true;

  // 6. Tour de l'Horloge pier & Plage de l'Horloge beach/boardwalk
  if (x >= 1698 && x <= 1766 && z >= -832 && z <= -764) return true;
  if (x >= 1632 && x <= 1706 && z >= -732 && z <= -642) return true;

  return false;
}

/**
 * Returns the exact walkable/rideable surface elevation in the Old Port, including the
 * raised Bonsecours Island wooden deck (3.36 m) and arched pedestrian footbridge (3.675 m).
 */
export function sampleOldPortSurfaceY(x: number, z: number, rawY: number): number {
  const dx = x - GR_CX;
  const dz = z - GR_CZ;
  const lx = dx * GR_COS - dz * GR_SIN;
  const lz = dx * GR_SIN + dz * GR_COS;

  if (Math.abs(lx) <= 13.5 && Math.abs(lz) <= 30.0) {
    return Math.max(rawY, GRANDE_ROUE_ISLAND_DECK_Y);
  }
  if (lx >= -55.0 && lx <= -12.5 && lz >= 6.9 && lz <= 13.1) {
    let deckY = GRANDE_ROUE_BRIDGE_DECK_Y;
    if (lx < -51.5) {
      const t = smoothstep(lx, -55.0, -51.5);
      deckY = OLD_PORT_QUAY_Y + (GRANDE_ROUE_BRIDGE_DECK_Y - OLD_PORT_QUAY_Y) * t;
    } else if (lx > -15.0) {
      const t = smoothstep(lx, -15.0, -12.5);
      deckY =
        GRANDE_ROUE_BRIDGE_DECK_Y +
        (GRANDE_ROUE_ISLAND_DECK_Y - GRANDE_ROUE_BRIDGE_DECK_Y) * t;
    }
    return Math.max(rawY, deckY);
  }
  if (isOnOldPortQuayDeck(x, z)) {
    return Math.max(rawY, OLD_PORT_QUAY_Y);
  }
  return rawY;
}

/**
 * Unified water-exclusion guard used by pedestrians, crowd clusters, squirrels & pigeons.
 * Guarantees ZERO people or birds ever stand on top of Bassin Bonsecours or St. Lawrence water.
 */
export function isInOldPortWater(x: number, z: number, terrainHeightM: number): boolean {
  if (isInGrandeRoueWaterMoat(x, z)) return true;
  if (terrainHeightM < WATER_THRESHOLD_M + 0.35 && !isOnOldPortQuayDeck(x, z)) return true;
  return false;
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Merge multiple BufferGeometries into a single non-indexed geometry (pos + normal + optional uv/color).
 * Disposes every input geometry after copying.
 */
function mergeGeometries(
  parts: THREE.BufferGeometry[],
  includeUv = true,
  includeColor = false,
): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    nonIndexed.push(g);
    if (g !== raw) raw.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = includeUv ? new Float32Array(totalVerts * 2) : null;
  const col = includeColor ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    if (uv) {
      const u = g.attributes.uv as THREE.BufferAttribute | undefined;
      if (u) uv.set(u.array as Float32Array, offset * 2);
    }
    if (col) {
      const c = g.attributes.color as THREE.BufferAttribute | undefined;
      if (c) {
        col.set(c.array as Float32Array, offset * 3);
      } else {
        col.fill(1, offset * 3, (offset + p.count) * 3);
      }
    }
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

function assignBoxUVs(geo: THREE.BufferGeometry, tileSizeM: number): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / Math.max(0.1, tileSizeM);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = z * inv;
    } else if (ax >= az) {
      uv[i * 2] = z * inv;
      uv[i * 2 + 1] = y * inv;
    } else {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = y * inv;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function paintVertexColor(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _upVec = new THREE.Vector3(0, 1, 0);

function composeTransform(
  x = 0,
  y = 0,
  z = 0,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  _tmpPos.set(x, y, z);
  _tmpEuler.set(rotX, rotY, rotZ);
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  return _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale).clone();
}

function makeStrutGeo(a: THREE.Vector3, b: THREE.Vector3, radius: number, segs = 6): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, segs);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(_upVec, dir.normalize());
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  return geo;
}

/**
 * Geometry pool grouping static geometries by material (1 merged draw call per material).
 */
class GeoPool {
  private readonly buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  addGeo(mat: THREE.Material, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    const clone = geo.clone();
    if (matrix) clone.applyMatrix4(matrix);
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(clone);
  }

  addBox(
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    parentMatrix?: THREE.Matrix4,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    const local = composeTransform(x, y, z, rotX, rotY, rotZ);
    if (parentMatrix) local.premultiply(parentMatrix);
    geo.applyMatrix4(local);
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(geo);
  }

  flush(
    parent: THREE.Object3D,
    track: <T extends { dispose: () => void }>(o: T) => T,
    opts?: { castShadow?: boolean; receiveShadow?: boolean; boxUvTile?: number },
  ): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, parts] of this.buckets) {
      if (parts.length === 0) continue;
      const merged = mergeGeometries(parts, true, false);
      if (opts?.boxUvTile) assignBoxUVs(merged, opts.boxUvTile);
      track(merged);
      const mesh = new THREE.Mesh(merged, mat);
      if (opts?.castShadow) mesh.castShadow = true;
      if (opts?.receiveShadow) mesh.receiveShadow = true;
      parent.add(mesh);
      out.push(mesh);
    }
    this.buckets.clear();
    return out;
  }
}

/**
 * Vertex-colored geometry pool collapsing many solid-colored meshes into 1 single draw call.
 */
class VColorPool {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, hex: number, matrix?: THREE.Matrix4): void {
    const clone = geo.clone();
    if (matrix) clone.applyMatrix4(matrix);
    paintVertexColor(clone, hex);
    this.parts.push(clone);
  }

  addOwned(geo: THREE.BufferGeometry, hex: number, matrix?: THREE.Matrix4): void {
    if (matrix) geo.applyMatrix4(matrix);
    paintVertexColor(geo, hex);
    this.parts.push(geo);
  }

  addBox(
    hex: number,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    parentMatrix?: THREE.Matrix4,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    const local = composeTransform(x, y, z, rotX, rotY, rotZ);
    if (parentMatrix) local.premultiply(parentMatrix);
    geo.applyMatrix4(local);
    paintVertexColor(geo, hex);
    this.parts.push(geo);
  }

  flush(
    parent: THREE.Object3D,
    mat: THREE.Material,
    track: <T extends { dispose: () => void }>(o: T) => T,
    opts?: { castShadow?: boolean; receiveShadow?: boolean },
  ): THREE.Mesh | null {
    if (this.parts.length === 0) return null;
    const merged = track(mergeGeometries(this.parts, false, true));
    this.parts.length = 0;
    const mesh = new THREE.Mesh(merged, mat);
    if (opts?.castShadow) mesh.castShadow = true;
    if (opts?.receiveShadow) mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}

/**
 * Creates a double-sided printed sign face pair offset cleanly on front/back of a 3D sign housing box
 * (housing box itself goes into the steel pool -> only 1 draw call per unique sign texture!).
 */
function makeSignFacePairGeo(w: number, h: number, d: number, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const f = new THREE.PlaneGeometry(w - 0.08, h - 0.08);
  f.translate(0, 0, d * 0.5 + 0.012);
  const b = new THREE.PlaneGeometry(w - 0.08, h - 0.08);
  b.rotateY(Math.PI);
  b.translate(0, 0, -d * 0.5 - 0.012);
  const merged = mergeGeometries([f, b], true, false);
  if (matrix) merged.applyMatrix4(matrix);
  return merged;
}

function createOldPortSignTex(
  text: string,
  subtext: string,
  bg: string,
  fg: string,
  accent: string,
  w = 512,
  h = 128,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, h - 12, w, 12);
  ctx.fillRect(0, 0, w, 6);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(text, w * 0.5, subtext ? h * 0.40 : h * 0.5, w - 30);
  if (subtext) {
    ctx.fillStyle = accent;
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtext, w * 0.5, h * 0.72, w - 30);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createFoodTruckAtlasTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const drawHalf = (yOff: number, label: string, sub: string) => {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, yOff, 256, 80);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, yOff, 256, 4);
    ctx.fillRect(0, yOff + 72, 256, 8);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, 128, yOff + 32, 232);
    ctx.fillStyle = '#facc15';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, 128, yOff + 56, 232);
  };
  // Top half (v: 0.5..1.0): CRÈME GLACÉE, Bottom half (v: 0.0..0.5): POUTINE
  drawHalf(0, 'CRÈME GLACÉE', 'VIEUX-PORT');
  drawHalf(80, 'POUTINE', 'VIEUX-PORT');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Weathered verdigris green-turquoise maritime clock dial matched to Tour de l'Horloge
 * reference photo (`clock-tower/images/1000613511794615.jpg`): patina teal-green face,
 * crisp dark bronze numerals/markers & hands, pale turquoise inner ring.
 */
function createVerdigrisClockFaceTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Weathered verdigris green-turquoise radial dial gradient
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 122);
  grad.addColorStop(0, '#69b0a1');
  grad.addColorStop(0.72, '#478b7e');
  grad.addColorStop(1, '#316a61');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  // Outer patinated copper-bronze bezel & inner chapter ring
  ctx.strokeStyle = '#1f423d';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(210, 245, 235, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 102, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 128, 76, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp dark bronze radial hour ticks
  ctx.strokeStyle = '#132624';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.lineWidth = i % 3 === 0 ? 7 : 4.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 79, 128 + Math.sin(a) * 79);
    ctx.lineTo(128 + Math.cos(a) * 100, 128 + Math.sin(a) * 100);
    ctx.stroke();
  }

  // Maritime spire-style clock hands (10:10 iconic readable silhouette)
  ctx.strokeStyle = '#0e1d1b';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 - 44, 128 - 32);
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + 64, 128 - 44);
  ctx.stroke();

  // Central boss pin
  ctx.fillStyle = '#1b3532';
  ctx.beginPath();
  ctx.arc(128, 128, 11, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Alpha-tested dark steel square wire-mesh panel texture matching the real Old Port
 * waterfront railings (`clock-tower/images/198059862161230.jpg`).
 */
function createWireMeshRailingTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#252c35';
  const step = 16;
  const bar = 3;
  for (let i = 0; i < 128; i += step) {
    ctx.fillRect(i, 0, bar, 128);
    ctx.fillRect(0, i, 128, bar);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createSlatePaverTex(repeatX = 1, repeatY = 1): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Rich weathered Montreal charcoal-slate waterfront paver base
  ctx.fillStyle = '#5c636c';
  ctx.fillRect(0, 0, 256, 256);
  const rows = 8;
  const cols = 4;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = ((r * 13 + col * 7) % 5) * 4 - 8;
      const baseR = 96 + shade;
      const baseG = 102 + shade;
      const baseB = 110 + shade;
      ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
      ctx.fillStyle = 'rgba(220,230,240,0.06)';
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, 2);
    }
  }
  ctx.strokeStyle = 'rgba(34,38,44,0.52)';
  ctx.lineWidth = 2;
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * rh);
    ctx.lineTo(256, r * rh);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function createRedBrickTex(repeatX = 6, repeatY = 2): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#5a5049';
  ctx.fillRect(0, 0, 256, 128);
  const rows = 8;
  const cols = 6;
  const rh = 128 / rows;
  const cw = 256 / cols;
  const palette = ['#8f3e2e', '#9c4835', '#7e3528', '#a3513d'];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = palette[Math.abs(r * 5 + col * 3) % palette.length];
      ctx.fillRect(col * cw + off + 1.5, r * rh + 1.5, cw - 3, rh - 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function createCorrugatedCladdingTex(
  baseHex: string,
  ribLightHex: string,
  ribDarkHex: string,
  repeatX = 4,
  repeatY = 1,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = ribLightHex;
    ctx.fillRect(x, 0, 3, 256);
    ctx.fillStyle = ribDarkHex;
    ctx.fillRect(x + 4, 0, 2, 256);
  }
  ctx.fillStyle = 'rgba(15,20,28,0.28)';
  ctx.fillRect(0, 84, 256, 2);
  ctx.fillRect(0, 170, 256, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Opaque architectural curtain-wall glazing texture for the Montreal Science Centre & IMAX®TELUS:
 * tinted steel-blue double-glazed panes, subtle warm exhibition-hall interior depth,
 * and dark anodized aluminum transoms/spandrels (100% opaque — zero see-through hollowness!).
 */
function createCurtainWallGlassTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Deep reflective blue-slate glass gradient with warm lower exhibition lobby glow
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#274f6e');
  grad.addColorStop(0.32, '#1f415c');
  grad.addColorStop(0.68, '#2b5370');
  grad.addColorStop(1, '#394f5c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle diagonal sky reflection sheen across panes
  const sheen = ctx.createLinearGradient(0, 0, 256, 180);
  sheen.addColorStop(0, 'rgba(190, 228, 252, 0.24)');
  sheen.addColorStop(0.45, 'rgba(130, 195, 235, 0.08)');
  sheen.addColorStop(1, 'rgba(20, 40, 58, 0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle warm interior exhibition light bands behind lower/mid panes
  const warm = ctx.createLinearGradient(0, 120, 0, 240);
  warm.addColorStop(0, 'rgba(255, 206, 138, 0.0)');
  warm.addColorStop(0.65, 'rgba(255, 206, 138, 0.14)');
  warm.addColorStop(1, 'rgba(255, 196, 118, 0.22)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 120, 256, 124);

  // Crisp dark anodized aluminum curtain-wall mullion & transom grid + dark spandrel band
  ctx.fillStyle = '#1b222b';
  ctx.fillRect(0, 0, 256, 10);
  ctx.fillRect(0, 82, 256, 8);
  ctx.fillRect(0, 168, 256, 10);
  ctx.fillRect(0, 246, 256, 10);
  for (let x = 0; x < 256; x += 64) {
    ctx.fillRect(x, 0, 7, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

interface CullZone {
  obj: THREE.Object3D;
  x: number;
  z: number;
}

/**
 * Complete Vieux-Port de Montréal (Old Port) waterfront suite (merged to ~32 dc, distance-culled >600 m):
 * - Continuous paved Promenade du Vieux-Port boardwalk, concrete seawall coping & tubular/mesh railing
 * - Montreal Science Centre & Cinéma IMAX®TELUS (Quai King-Edward)
 * - Voiles en Voiles twin wooden pirate-ship adventure & amusement park
 * - MTL Zipline & cantilevered Bungee Jump tower (with animated riders!)
 * - Tour de l'Horloge (1922 white maritime Clock Tower w/ verdigris dials, 4 finials, stepped annex) & Plage de l'Horloge
 */
export class MontrealOldPort {
  readonly group = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly microCullZones: CullZone[] = [];
  private readonly colliders: BuildingCollider[] = [];
  private disposed = false;

  // Animated handles
  private zipliner: THREE.Object3D | null = null;
  private bungeeJumper: THREE.Object3D | null = null;
  private bungeeCord: THREE.Mesh | null = null;
  private ziplineFineGroup: THREE.Group | null = null;
  private imaxGlassMat: THREE.MeshStandardMaterial | null = null;
  private interiorGlowMat: THREE.MeshStandardMaterial | null = null;
  private towerLedMat: THREE.MeshBasicMaterial | null = null;
  private molsonSignMat: THREE.MeshBasicMaterial | null = null;
  private lampGlowMat: THREE.MeshBasicMaterial | null = null;
  private clockFaceMat: THREE.MeshStandardMaterial | null = null;
  private slatePaveMat: THREE.MeshStandardMaterial | null = null;
  private elapsed = 0;

  // Shared merged quay pools (flushed once after all piers register their pads)
  private readonly flatQuayWallParts: THREE.BufferGeometry[] = [];
  private readonly flatQuayCapParts: THREE.BufferGeometry[] = [];

  private readonly zipStart = new THREE.Vector3(1545.0, OLD_PORT_QUAY_Y + 30.5, -415.0);
  private readonly zipEnd = new THREE.Vector3(1432.0, OLD_PORT_QUAY_Y + 9.5, -296.0);

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-old-port';
    const slateTex = createSlatePaverTex(1, 1);
    if (slateTex) this.track(slateTex);
    this.slatePaveMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(slateTex ? { map: slateTex } : {}),
        color: slateTex ? 0xffffff : 0x5c636c,
        roughness: 0.86,
        metalness: 0.06,
      }),
    );

    // Attach real Poly Haven stone PBR normal + roughness maps to slatePaveMat (non-blocking, SSR-safe)
    this.track(
      loadPbrMaps('stone', {
        loadDiff: false,
        repeatX: 1,
        repeatY: 1,
        onNorLoad: (tex) => {
          if (this.disposed || !this.slatePaveMat) return;
          this.slatePaveMat.normalMap = tex;
          this.slatePaveMat.normalScale.set(0.55, 0.55);
          this.slatePaveMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (this.disposed || !this.slatePaveMat) return;
          this.slatePaveMat.roughnessMap = tex;
          this.slatePaveMat.roughness = 0.94;
          this.slatePaveMat.envMapIntensity = 0.42;
          this.slatePaveMat.needsUpdate = true;
        },
      }),
    );

    this.buildPromenadeAndQuays(sampleGroundY);
    this.buildScienceCentreAndImax();
    this.buildVoilesEnVoiles();
    this.buildZiplineAndBungeeTower();
    this.buildClockTowerAndBeach();
    this.flushFlatQuaySlabs();
  }

  /**
   * Solid obstacle colliders owned by Old Port hero attractions (Science Centre & IMAX,
   * Voiles en Voiles pirate ships, Zipline/Bungee tower base, Clock Tower base).
   */
  getColliders(): readonly BuildingCollider[] {
    return this.colliders;
  }

  private addOrientedCollider(cx: number, cz: number, halfW: number, halfD: number, rotY: number): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const corners: ReadonlyArray<[number, number]> = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const flat: number[] = [];
    for (const [lx, lz] of corners) {
      const wx = cx + lx * c + lz * s;
      const wz = cz - lx * s + lz * c;
      flat.push(wx, wz);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    this.colliders.push({ minX, maxX, minZ, maxZ, flat });
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }

  private queueQuaySlab(
    cx: number,
    cz: number,
    w: number,
    d: number,
    rotY = 0,
    topY = OLD_PORT_QUAY_Y,
  ): void {
    const h = topY + 1.6;
    const wall = new THREE.BoxGeometry(w, h, d);
    wall.applyMatrix4(composeTransform(cx, topY - h * 0.5 - 0.14, cz, 0, rotY, 0));
    this.flatQuayWallParts.push(wall);

    const cap = new THREE.BoxGeometry(w + 0.5, 0.28, d + 0.5);
    cap.applyMatrix4(composeTransform(cx, topY - 0.14, cz, 0, rotY, 0));
    this.flatQuayCapParts.push(cap);
  }

  private flushFlatQuaySlabs(): void {
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));
    if (this.flatQuayWallParts.length > 0) {
      const wallGeo = this.track(mergeGeometries(this.flatQuayWallParts, false, false));
      this.flatQuayWallParts.length = 0;
      const wallMesh = new THREE.Mesh(wallGeo, seawallMat);
      wallMesh.receiveShadow = true;
      this.group.add(wallMesh);
    }
    if (this.flatQuayCapParts.length > 0) {
      const capGeo = assignBoxUVs(mergeGeometries(this.flatQuayCapParts, true, false), 4.8);
      this.track(capGeo);
      this.flatQuayCapParts.length = 0;
      const capMesh = new THREE.Mesh(capGeo, this.slatePaveMat!);
      capMesh.receiveShadow = true;
      this.group.add(capMesh);
    }
  }

  // =========================================================================
  // A. Continuous Paved Promenade du Vieux-Port, Seawall Coping & Waterfront Railing
  //    NOTE: oldPort.group.children[0..3] MUST stay the 4 promenade slab groups
  //    (children[0]=wallMesh, children[1]=capMesh) for roadsTerrain.test.ts!
  // =========================================================================
  private buildPromenadeAndQuays(sampleGroundY: (x: number, z: number) => number): void {
    const paveMat = this.slatePaveMat!;
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));
    const steelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x242b33, roughness: 0.44, metalness: 0.72 }),
    );
    const vColorMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.06 }),
    );
    this.lampGlowMat = this.track(new THREE.MeshBasicMaterial({ color: 0xeef3f8 }));

    const wireTex = createWireMeshRailingTex();
    if (wireTex) this.track(wireTex);
    const wireMeshMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(wireTex ? { map: wireTex, alphaTest: 0.4 } : {}),
        color: wireTex ? 0xffffff : 0x262d36,
        roughness: 0.48,
        metalness: 0.62,
        side: THREE.DoubleSide,
      }),
    );

    const bannerTex = createOldPortSignTex('VIEUX-PORT', 'MONTRÉAL', '#0284c7', '#e0f2fe', '#38bdf8', 128, 256);
    if (bannerTex) this.track(bannerTex);
    const bannerFaceMat = this.track(
      new THREE.MeshStandardMaterial(
        bannerTex
          ? { map: bannerTex, roughness: 0.45, emissive: 0x0ea5e9, emissiveIntensity: 0.14 }
          : { color: 0x0284c7, roughness: 0.5 },
      ),
    );

    const promPropsGroup = new THREE.Group();
    promPropsGroup.name = 'old-port-promenade-props';

    const steelPool = new GeoPool();
    const lampPool = new GeoPool();
    const bannerPool = new GeoPool();
    const meshPanelParts: THREE.BufferGeometry[] = [];
    const mattePool = new VColorPool();

    const poleGeo = new THREE.CylinderGeometry(0.10, 0.13, 4.2, 8);
    const globeGeo = new THREE.SphereGeometry(0.28, 8, 8);
    const postGeo = new THREE.BoxGeometry(0.08, 1.12, 0.08);
    const benchSeatGeo = new THREE.BoxGeometry(2.2, 0.12, 0.58);
    const benchBackGeo = new THREE.BoxGeometry(2.2, 0.42, 0.10);
    const benchLegGeo = new THREE.BoxGeometry(0.10, 0.45, 0.52);

    const COPING_HEX = 0xcad0d6;
    const WOOD_HEX = 0x7c5638;

    // Helper: append sloped continuous coping curb + tubular/mesh railing along a local X edge of a slab
    const addWaterfrontEdgeRun = (
      slabMatrix: THREE.Matrix4,
      localX: number,
      zStart: number,
      zEnd: number,
      deckYAt: (oz: number) => number,
    ) => {
      const spanLen = zEnd - zStart;
      if (spanLen < 1.5) return;
      const yA = deckYAt(zStart);
      const yB = deckYAt(zEnd);
      const midZ = (zStart + zEnd) * 0.5;
      const midY = (yA + yB) * 0.5;
      const slopeAngle = -Math.atan2(yB - yA, spanLen);
      const hypLen = Math.hypot(spanLen, yB - yA);

      // 1. Continuous light-concrete seawall coping curb (0.62 m wide × 0.24 m high)
      const curbM = composeTransform(localX, midY + 0.11, midZ, slopeAngle, 0, 0);
      curbM.premultiply(slabMatrix);
      mattePool.addOwned(new THREE.BoxGeometry(0.62, 0.24, hypLen + 0.08), COPING_HEX, curbM);

      // 2. Dark-steel tubular top rail, mid rail & bottom rail along curb centerline
      const railX = localX;
      for (const hOff of [1.14, 0.24]) {
        const rm = composeTransform(railX, midY + hOff, midZ, slopeAngle, 0, 0);
        rm.premultiply(slabMatrix);
        steelPool.addBox(steelMat, 0.075, 0.075, hypLen + 0.04, 0, 0, 0, 0, 0, 0, rm);
      }

      // 3. Vertical dark-steel posts every ~3.8 m
      const postCount = Math.max(2, Math.round(spanLen / 3.8));
      for (let p = 0; p <= postCount; p++) {
        const pz = zStart + (p / postCount) * spanLen;
        const py = deckYAt(pz);
        const pm = composeTransform(railX, py + 0.64, pz);
        pm.premultiply(slabMatrix);
        steelPool.addGeo(steelMat, postGeo, pm);
      }

      // 4. Wire-mesh infill panel (single quad strip with world-scaled UVs)
      const meshH = 0.86;
      const pGeo = new THREE.PlaneGeometry(hypLen, meshH);
      // Scale UVs so square wire mesh tiles cleanly every ~1.2 m
      const uvAttr = pGeo.attributes.uv as THREE.BufferAttribute;
      const uRep = Math.max(1, hypLen / 1.2);
      const vRep = meshH / 1.2;
      for (let u = 0; u < uvAttr.count; u++) {
        uvAttr.setXY(u, uvAttr.getX(u) * uRep, uvAttr.getY(u) * vRep);
      }
      // Rotate plane so its width aligns with local +Z, facing +/-X
      pGeo.rotateY(Math.PI / 2);
      const mm = composeTransform(railX, midY + 0.69, midZ, slopeAngle, 0, 0);
      mm.premultiply(slabMatrix);
      pGeo.applyMatrix4(mm);
      meshPanelParts.push(pGeo);
    };

    // Continuous charcoal-slate waterfront promenade (4 sloped slabs = children[0..3]!)
    for (let i = 0; i < PROMENADE_PATH.length - 1; i++) {
      const [x1, z1] = PROMENADE_PATH[i];
      const [x2, z2] = PROMENADE_PATH[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const segLen = Math.hypot(dx, dz);
      const nx = segLen > 1e-4 ? -dz / segLen : 1;
      const nz = segLen > 1e-4 ? dx / segLen : 0;
      const shiftSign = nx >= 0 ? 1 : -1;
      const outX = nx * shiftSign; // unit vector pointing EAST (waterward)
      const outZ = nz * shiftSign;
      const mx = (x1 + x2) * 0.5 + outX * 4.5;
      const mz = (z1 + z2) * 0.5 + outZ * 4.5;
      const len = segLen + 10;
      const rotY = Math.atan2(dx, dz);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const y1 = sampleGroundY(x1, z1) + 0.12;
      const y2 = sampleGroundY(x2, z2) + 0.12;
      const deckYAt = (oz: number): number => {
        const t = segLen > 1e-4 ? Math.max(0, Math.min(1, oz / segLen + 0.5)) : 0.5;
        return y1 + (y2 - y1) * t + i * 0.002;
      };

      const slab = new THREE.Group();
      slab.position.set(mx, 0, mz);
      slab.rotation.y = rotY;
      const bottomY = -1.6;
      const wallGeo = this.track(new THREE.BoxGeometry(21, 1, len));
      const wallPos = wallGeo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < wallPos.count; v++) {
        const vy = wallPos.getY(v);
        const vz = wallPos.getZ(v);
        wallPos.setY(v, vy > 0 ? deckYAt(vz) - 0.14 : bottomY);
      }
      wallGeo.computeVertexNormals();
      const wallMesh = new THREE.Mesh(wallGeo, seawallMat);
      wallMesh.receiveShadow = true;

      const capGeo = this.track(new THREE.BoxGeometry(21.5, 0.28, len + 0.5));
      const capPos = capGeo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < capPos.count; v++) {
        const vy = capPos.getY(v);
        const vz = capPos.getZ(v);
        const top = deckYAt(vz);
        capPos.setY(v, vy > 0 ? top : top - 0.28);
      }
      capGeo.computeVertexNormals();
      assignBoxUVs(capGeo, 4.8);
      const capMesh = new THREE.Mesh(capGeo, paveMat);
      capMesh.receiveShadow = true;

      // Preserve exact roadsTerrain.test.ts contract: slab.children[0]=wall, slab.children[1]=cap
      slab.add(wallMesh, capMesh);
      this.group.add(slab);

      const slabMatrix = composeTransform(mx, 0, mz, 0, rotY, 0);

      // Determine which local-X side points waterward (east, +outX)
      const waterLocalX = cosR < 0 ? -10.2 : 10.2;
      const inlandLocalX = -waterLocalX;
      const localToWorldXZ = (lx: number, lz: number): [number, number] => [
        mx + lx * cosR + lz * sinR,
        mz - lx * sinR + lz * cosR,
      ];

      // Build continuous seawall coping curb + dark-steel tubular/mesh railing ONLY where
      // the waterward edge faces actual water (never blocking Science Centre pier, West Harbor Plaza, or Beach!)
      const edgeStepM = 4.0;
      const zMin = -segLen * 0.5;
      const zMax = segLen * 0.5;
      let runStart: number | null = null;
      for (let oz = zMin; oz <= zMax + 0.01; oz += edgeStepM) {
        const cz = Math.min(oz, zMax);
        const [wx, wz] = localToWorldXZ(waterLocalX, cz);
        const checkX = wx + outX * 4.0;
        const checkZ = wz + outZ * 4.0;
        const facesWater = !isOnOldPortQuayDeck(checkX, checkZ) || isInGrandeRoueWaterMoat(checkX, checkZ);
        if (facesWater && runStart === null) {
          runStart = cz;
        } else if (!facesWater && runStart !== null) {
          addWaterfrontEdgeRun(slabMatrix, waterLocalX, runStart, cz - edgeStepM * 0.5, deckYAt);
          runStart = null;
        }
      }
      if (runStart !== null) {
        addWaterfrontEdgeRun(slabMatrix, waterLocalX, runStart, zMax, deckYAt);
      }

      // Guard against placing promenade lamps/benches inside the Science Centre & IMAX®TELUS footprint
      const sciCos = Math.cos(0.38);
      const sciSin = Math.sin(0.38);
      const isInsideScienceBuilding = (wx: number, wz: number): boolean => {
        const dxS = wx - 1287.3;
        const dzS = wz - 22.2;
        const lxS = dxS * sciCos - dzS * sciSin;
        const lzS = dxS * sciSin + dzS * sciCos;
        return lxS >= -21.0 && lxS <= 22.0 && lzS >= -69.0 && lzS <= 62.0;
      };

      // Merged warm globe lampposts w/ solid 3D VIEUX-PORT banners & wooden benches (inland side so clear of waterfront view)
      const steps = Math.max(3, Math.floor(len / 34));
      for (let s = 0; s <= steps; s++) {
        const oz = -len * 0.42 + (s / steps) * len * 0.84;
        const propY = deckYAt(oz);
        const lampX = inlandLocalX * 0.76;
        const benchX = inlandLocalX * 0.58;
        const [pwx, pwz] = localToWorldXZ(s % 2 === 0 ? lampX : benchX, oz);
        if (isInsideScienceBuilding(pwx, pwz)) continue;

        if (s % 2 === 0) {
          const pm = composeTransform(lampX, propY + 2.1, oz);
          pm.premultiply(slabMatrix);
          steelPool.addGeo(steelMat, poleGeo, pm);

          const gm = composeTransform(lampX, propY + 4.3, oz);
          gm.premultiply(slabMatrix);
          lampPool.addGeo(this.lampGlowMat, globeGeo, gm);

          const bx = lampX + (inlandLocalX > 0 ? 0.4 : -0.4);
          const bm = composeTransform(bx, propY + 3.05, oz);
          bm.premultiply(slabMatrix);
          steelPool.addBox(steelMat, 0.62, 1.55, 0.14, 0, 0, 0, 0, 0, 0, bm);
          const faceGeo = makeSignFacePairGeo(0.62, 1.55, 0.14, bm);
          bannerPool.addGeo(bannerFaceMat, faceGeo);
          faceGeo.dispose();
        } else {
          const seatM = composeTransform(benchX, propY + 0.42, oz, 0, Math.PI / 2, 0);
          seatM.premultiply(slabMatrix);
          mattePool.add(benchSeatGeo, WOOD_HEX, seatM);
          const backM = composeTransform(benchX + (inlandLocalX > 0 ? 0.25 : -0.25), propY + 0.68, oz, 0, Math.PI / 2, 0);
          backM.premultiply(slabMatrix);
          mattePool.add(benchBackGeo, WOOD_HEX, backM);
          for (const legOff of [-0.85, 0.85]) {
            const lm = composeTransform(benchX, propY + 0.22, oz + legOff, 0, Math.PI / 2, 0);
            lm.premultiply(slabMatrix);
            steelPool.addGeo(steelMat, benchLegGeo, lm);
          }
        }
      }
    }

    // Also add light-concrete seawall coping + dark-steel waterfront railing along Science Centre
    // Quai King-Edward riverfront edges (east & south outer perimeter)
    const addFlatPierEdgeRail = (
      cx: number,
      cz: number,
      rotY: number,
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      topY = OLD_PORT_QUAY_Y,
    ) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 1.0) return;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const edgeYaw = Math.atan2(x2 - x1, z2 - z1);
      const baseM = composeTransform(cx, 0, cz, 0, rotY, 0);
      const localM = composeTransform(mx, 0, mz, 0, edgeYaw, 0);
      localM.premultiply(baseM);
      addWaterfrontEdgeRun(localM, 0, -len * 0.5, len * 0.5, () => topY);
    };

    // Science Centre pier east (+X=32.5) and south (+Z=75.5) water edges
    addFlatPierEdgeRail(1287.3, 22.2, 0.38, 32.4, -74, 32.4, 75);
    addFlatPierEdgeRail(1287.3, 22.2, 0.38, -31, 75.4, 32.4, 75.4);

    // Flush promenade micro-props into <= 5 draw calls total!
    mattePool.flush(promPropsGroup, vColorMat, (o) => this.track(o), { castShadow: false, receiveShadow: true });
    steelPool.flush(promPropsGroup, (o) => this.track(o), { castShadow: false, receiveShadow: false });
    lampPool.flush(promPropsGroup, (o) => this.track(o));
    bannerPool.flush(promPropsGroup, (o) => this.track(o));
    if (meshPanelParts.length > 0) {
      const meshGeo = this.track(mergeGeometries(meshPanelParts, true, false));
      const railMesh = new THREE.Mesh(meshGeo, wireMeshMat);
      promPropsGroup.add(railMesh);
    }

    // Dispose temporary template geometries
    poleGeo.dispose();
    globeGeo.dispose();
    postGeo.dispose();
    benchSeatGeo.dispose();
    benchBackGeo.dispose();
    benchLegGeo.dispose();

    this.group.add(promPropsGroup);
    this.microCullZones.push({ obj: promPropsGroup, x: 1420, z: -350 });

    // Grounded charcoal-slate entrance apron at old-port-science (1218, 22) leading into Quai King-Edward
    const sciApronTopY = Math.max(OLD_PORT_QUAY_Y, sampleGroundY(1218, 22) + 0.16);
    this.queueQuaySlab(1232, 22, 46, 82, 0.38, sciApronTopY);

    // West harbor plaza apron smoothly tying La Grande Roue footbridge into the slate promenade
    this.queueQuaySlab(1434, -356, 22, 146, 0.42, OLD_PORT_QUAY_Y);

    // 2 Iconic Old Port Food Trucks (merged into 2 draw calls total: 1 vcolor + 1 packed sign atlas!)
    const truckGroup = new THREE.Group();
    truckGroup.name = 'old-port-food-trucks';
    const truckVPool = new VColorPool();
    const truckSignParts: THREE.BufferGeometry[] = [];
    const truckAtlas = createFoodTruckAtlasTex();
    if (truckAtlas) this.track(truckAtlas);
    const truckSignMat = this.track(
      new THREE.MeshStandardMaterial(
        truckAtlas
          ? { map: truckAtlas, roughness: 0.4, emissive: 0xffffff, emissiveMap: truckAtlas, emissiveIntensity: 0.25 }
          : { color: 0x111827, roughness: 0.5 },
      ),
    );
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 10);
    wheelGeo.rotateZ(Math.PI / 2);

    const truckDefs: ReadonlyArray<{ x: number; z: number; rot: number; color: number; atlasRow: number }> = [
      { x: 1418, z: -332, rot: 0.42, color: 0xe11d48, atlasRow: 0 }, // CRÈME GLACÉE
      { x: 1418, z: -410, rot: 0.42, color: 0xfef3c7, atlasRow: 1 }, // POUTINE
    ];

    for (const td of truckDefs) {
      const tm = composeTransform(td.x, OLD_PORT_QUAY_Y, td.z, 0, td.rot, 0);
      truckVPool.addBox(td.color, 2.6, 2.8, 6.2, 0, 1.8, 0, 0, 0, 0, tm);
      truckVPool.addBox(0x0f172a, 2.3, 0.9, 0.12, 0, 2.35, -3.12, 0, 0, 0, tm);
      for (const [wx, wz] of [[-1.28, -2.0], [1.28, -2.0], [-1.28, 2.0], [1.28, 2.0]]) {
        const wm = composeTransform(wx, 0.42, wz);
        wm.premultiply(tm);
        truckVPool.add(wheelGeo, 0x1e293b, wm);
      }
      // Solid 3D sign boxes on both sides of truck
      for (const side of [-1, 1]) {
        const sm = composeTransform(side * 1.38, 2.35, 0, 0, side * (Math.PI / 2), 0);
        sm.premultiply(tm);
        truckVPool.addBox(0x1a2028, 4.2, 1.15, 0.16, 0, 0, 0, 0, 0, 0, sm);
        const face = makeSignFacePairGeo(4.2, 1.15, 0.16);
        const uv = face.attributes.uv as THREE.BufferAttribute;
        const vMin = td.atlasRow === 0 ? 0.5 : 0.0;
        const vMax = td.atlasRow === 0 ? 1.0 : 0.5;
        for (let u = 0; u < uv.count; u++) {
          uv.setY(u, vMin + uv.getY(u) * (vMax - vMin));
        }
        face.applyMatrix4(sm);
        truckSignParts.push(face);
      }
    }
    wheelGeo.dispose();

    const truckMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.16 }),
    );
    truckVPool.flush(truckGroup, truckMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    if (truckSignParts.length > 0) {
      const sGeo = this.track(mergeGeometries(truckSignParts, true, false));
      truckGroup.add(new THREE.Mesh(sGeo, truckSignMat));
    }
    this.group.add(truckGroup);
    this.microCullZones.push({ obj: truckGroup, x: 1423, z: -359 });
  }

  // =========================================================================
  // B. Montreal Science Centre & Cinéma IMAX®TELUS (Quai King-Edward)
  //    100% solid 4-wall + closed-roof architectural massing:
  //    - Zero overlapping/z-fighting faces between IMAX cube, connecting link & brick shed
  //    - Zero transparent hollow see-through glass shells (opaque architectural glazing + solid backing)
  //    - Closed pitched clerestory roof gables & grounded -0.4 m plinth skirts throughout
  // =========================================================================
  private buildScienceCentreAndImax(): void {
    const cx = 1287.3;
    const cz = 22.2;

    const brickTex = createRedBrickTex(2, 3);
    if (brickTex) this.track(brickTex);
    const brickMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(brickTex ? { map: brickTex } : {}),
        color: brickTex ? 0xffffff : 0x9b4634,
        roughness: 0.84,
      }),
    );

    const silverCladTex = createCorrugatedCladdingTex('#b8c2cc', 'rgba(240,246,252,0.45)', 'rgba(55,65,78,0.45)', 1, 1);
    if (silverCladTex) this.track(silverCladTex);
    const silverMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(silverCladTex ? { map: silverCladTex } : {}),
        color: silverCladTex ? 0xffffff : 0xcbd5e1,
        roughness: 0.34,
        metalness: 0.65,
      }),
    );

    const charcoalFlutedTex = createCorrugatedCladdingTex('#252c35', 'rgba(95,108,125,0.4)', 'rgba(10,14,18,0.6)', 1, 1);
    if (charcoalFlutedTex) this.track(charcoalFlutedTex);
    const charcoalCladMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(charcoalFlutedTex ? { map: charcoalFlutedTex } : {}),
        color: charcoalFlutedTex ? 0xffffff : 0x2a313a,
        roughness: 0.42,
        metalness: 0.58,
      }),
    );

    const vSteelMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.58 }),
    );
    this.interiorGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc5ccd4,
        emissive: 0xffd28a,
        emissiveIntensity: 0.08,
        roughness: 0.72,
      }),
    );

    const curtainGlassTex = createCurtainWallGlassTex();
    if (curtainGlassTex) this.track(curtainGlassTex);
    // 100% opaque architectural curtain-wall glass (eliminates transparent self-sorting & hollow see-through walls!)
    this.imaxGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(curtainGlassTex ? { map: curtainGlassTex, emissiveMap: curtainGlassTex } : {}),
        color: curtainGlassTex ? 0xddebf5 : 0x2d5a78,
        emissive: 0x38a5d8,
        emissiveIntensity: 0.06,
        roughness: 0.14,
        metalness: 0.48,
      }),
    );

    // Slate-paved King-Edward pier extending into the St. Lawrence River
    this.queueQuaySlab(cx, cz, 66, 152, 0.38, OLD_PORT_QUAY_Y);

    const root = new THREE.Group();
    root.name = 'science-centre-imax';
    root.position.set(cx, OLD_PORT_QUAY_Y, cz);
    root.rotation.y = 0.38;

    const mainPool = new GeoPool();
    const trussPool = new VColorPool();

    // -----------------------------------------------------------------------
    // 1. Long Maritime Red-Brick & Corrugated-Silver Exhibition Shed (Z = -29.5 .. +58.5)
    //    Non-overlapping stacked volumes grounded -0.4 m into the King-Edward pier!
    // -----------------------------------------------------------------------
    const shedCenterZ = 14.5;
    const shedLen = 88.0; // Strictly Z = -29.5 .. +58.5 (zero overlap with IMAX cube!)
    // Solid 4-wall brick base (y = -0.4 .. +8.0 m)
    mainPool.addBox(brickMat, 31.0, 8.4, shedLen, 0, 3.8, shedCenterZ);
    // Solid collider for Science Centre & IMAX main exhibition building
    {
      const scCos = Math.cos(0.38);
      const scSin = Math.sin(0.38);
      this.addOrientedCollider(cx + 0 * scCos + 14.5 * scSin, cz - 0 * scSin + 14.5 * scCos, 16.0, 44.5, 0.38);
      // IMAX cube directly north of exhibition shed
      this.addOrientedCollider(cx + 0 * scCos + -46.0 * scSin, cz - 0 * scSin + -46.0 * scCos, 16.0, 16.5, 0.38);
    }

    // Stacked corrugated silver upper band (y = +8.0 .. +11.2 m)
    mainPool.addBox(silverMat, 31.6, 3.2, shedLen + 0.6, 0, 9.6, shedCenterZ);
    // Sealed charcoal roof deck & parapet fascia (y = +11.2 .. +12.1 m)
    mainPool.addBox(charcoalCladMat, 32.4, 0.9, shedLen + 1.4, 0, 11.65, shedCenterZ);

    // Sealed Clerestory Skylight Monitor (Z = -23.5 .. +52.5, closed opaque structural core + solid extruded gable roof!)
    mainPool.addBox(charcoalCladMat, 10.6, 2.1, 76.0, 0, 13.15, shedCenterZ);
    mainPool.addBox(this.imaxGlassMat, 0.22, 1.75, 74.6, -5.42, 13.15, shedCenterZ);
    mainPool.addBox(this.imaxGlassMat, 0.22, 1.75, 74.6, 5.42, 13.15, shedCenterZ);
    const monRoofShape = new THREE.Shape();
    monRoofShape.moveTo(-6.0, 0);
    monRoofShape.lineTo(6.0, 0);
    monRoofShape.lineTo(0, 1.65);
    monRoofShape.closePath();
    const monRoofGeo = new THREE.ExtrudeGeometry(monRoofShape, { depth: 77.0, bevelEnabled: false });
    monRoofGeo.translate(0, 14.2, -24.0);
    mainPool.addGeo(charcoalCladMat, monRoofGeo);
    monRoofGeo.dispose();

    // Exposed industrial steel portal trusses strictly spanning the brick exhibition shed (Z = -25 .. +57)
    for (let z = -25; z <= 57; z += 14.0) {
      trussPool.addBox(0x1f2730, 0.9, 12.8, 0.9, -16.45, 6.0, z);
      trussPool.addBox(0x1f2730, 0.9, 12.8, 0.9, 16.45, 6.0, z);
      trussPool.addBox(Math.round(z + 25) % 28 === 0 ? 0x0c66a8 : 0xd92d38, 33.8, 0.72, 1.0, 0, 12.45, z);
    }

    // Solid East Waterfront Panoramic Lobby (+X, Z = -18 .. +42, all 4 walls + roof sealed!)
    mainPool.addBox(charcoalCladMat, 2.4, 6.6, 60.0, 16.7, 2.9, 12.0);
    mainPool.addBox(this.interiorGlowMat, 2.6, 0.75, 60.4, 16.75, -0.02, 12.0);
    mainPool.addBox(this.imaxGlassMat, 0.24, 5.4, 57.6, 18.02, 3.15, 12.0);
    mainPool.addBox(charcoalCladMat, 4.8, 0.65, 62.0, 17.9, 6.52, 12.0);

    // Solid West Promenade Entrance Pavilion (-X, Z = +4 .. +32, matching Science Centre promenade entry!)
    mainPool.addBox(charcoalCladMat, 2.0, 6.6, 28.0, -16.5, 2.9, 18.0);
    mainPool.addBox(this.interiorGlowMat, 2.2, 0.75, 28.4, -16.55, -0.02, 18.0);
    mainPool.addBox(this.imaxGlassMat, 0.24, 5.4, 26.0, -17.62, 3.15, 18.0);
    mainPool.addBox(charcoalCladMat, 3.8, 0.65, 30.0, -17.4, 6.52, 18.0);

    // Solid South River-End Glazed Gallery Bay (+Z = +58.5 facing Habitat 67)
    mainPool.addBox(this.imaxGlassMat, 20.4, 5.2, 0.24, 0, 3.4, 58.62);
    mainPool.addBox(charcoalCladMat, 22.0, 0.55, 1.8, 0, 6.3, 59.3);

    // -----------------------------------------------------------------------
    // 2. Solid Connecting Atrium Link (Z = -34.5 .. -29.5)
    //    Cleanly joins the IMAX®TELUS Cube to the Brick Exhibition Shed with ZERO overlap!
    // -----------------------------------------------------------------------
    mainPool.addBox(charcoalCladMat, 27.6, 12.2, 5.0, 0, 5.7, -32.0);
    mainPool.addBox(charcoalCladMat, 28.4, 0.55, 5.2, 0, 11.98, -32.0);
    mainPool.addBox(this.imaxGlassMat, 0.24, 6.6, 4.2, -13.92, 3.7, -32.0);
    mainPool.addBox(this.imaxGlassMat, 0.24, 6.6, 4.2, 13.92, 3.7, -32.0);

    // -----------------------------------------------------------------------
    // 3. Dramatic Architectural IMAX®TELUS Cube (Z = -62.5 .. -34.5, X = -14.5 .. +14.5)
    //    Solid 4-wall + sealed-roof monolith with zero clipping or transparent gaps!
    // -----------------------------------------------------------------------
    mainPool.addBox(charcoalCladMat, 29.0, 20.0, 28.0, 0, 9.6, -48.5);
    mainPool.addBox(silverMat, 29.4, 10.2, 24.4, 0, 13.7, -48.5);
    mainPool.addBox(charcoalCladMat, 29.6, 0.9, 28.6, 0, 19.65, -48.5);

    // Real 3D fluted vertical architectural fins cleanly proud of all 4 faces (zero buried fins!)
    for (let o = -12; o <= 12; o += 4) {
      // North face above cantilevered canopy (y = 7.8 .. 19.2)
      mainPool.addBox(silverMat, 0.44, 11.4, 0.52, o, 13.5, -62.76);
      // South face strictly above connecting atrium link roof (y = 12.2 .. 19.2)
      mainPool.addBox(silverMat, 0.44, 7.0, 0.52, o, 15.7, -34.24);
    }
    for (let zFin = -59.5; zFin <= -37.5; zFin += 4.4) {
      // East & West upper flutes cleanly proud of silver cladding (±14.7 -> ±14.84)
      mainPool.addBox(charcoalCladMat, 0.34, 10.2, 0.46, -14.84, 13.7, zFin);
      mainPool.addBox(charcoalCladMat, 0.34, 10.2, 0.46, 14.84, 13.7, zFin);
    }

    // Solid Grounded North IMAX®TELUS Foyer (-Z = -64.4 .. -62.5) + Cantilevered Canopy
    mainPool.addBox(charcoalCladMat, 24.6, 7.4, 1.9, 0, 3.3, -63.45);
    mainPool.addBox(this.interiorGlowMat, 25.0, 0.75, 2.2, 0, -0.02, -63.55);
    mainPool.addBox(this.imaxGlassMat, 23.4, 6.2, 0.24, 0, 3.5, -64.52);
    mainPool.addBox(charcoalCladMat, 26.2, 0.8, 4.8, 0, 7.4, -64.9);

    // Solid Grounded West & East IMAX®TELUS Glazed Foyer Bays (X = ±14.5 .. ±15.1, Z = -57.5 .. -39.5)
    for (const sx of [-1, 1]) {
      mainPool.addBox(charcoalCladMat, 0.65, 7.4, 18.0, sx * 14.82, 3.3, -48.5);
      mainPool.addBox(this.interiorGlowMat, 0.85, 0.75, 18.4, sx * 14.88, -0.02, -48.5);
      mainPool.addBox(this.imaxGlassMat, 0.24, 6.2, 16.8, sx * 15.22, 3.5, -48.5);
      mainPool.addBox(charcoalCladMat, 1.5, 0.55, 18.8, sx * 15.25, 7.28, -48.5);
    }

    // Flush main silhouette meshes (5 dc: brick, silver, charcoal, interiorGlow, imaxGlass) + portal trusses (1 dc)
    mainPool.flush(root, (o) => this.track(o), { castShadow: true, receiveShadow: true, boxUvTile: 4.5 });
    trussPool.flush(root, vSteelMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    // Fine mullions + canopy tie-struts + 3D IMAX® TELUS marquee sign (culled > 600 m!)
    const fineGroup = new THREE.Group();
    fineGroup.name = 'science-centre-fine-props';
    const mullionPool = new VColorPool();

    // North foyer vertical & transom steel mullions + cantilevered canopy diagonal tension struts
    for (let mx = -11.7; mx <= 11.75; mx += 3.9) {
      mullionPool.addBox(0x1b222b, 0.26, 6.6, 0.34, mx, 3.5, -64.68);
    }
    mullionPool.addBox(0x1b222b, 23.8, 0.26, 0.36, 0, 4.7, -64.68);
    for (const tx of [-10.0, 0.0, 10.0]) {
      mullionPool.addOwned(
        makeStrutGeo(new THREE.Vector3(tx, 7.8, -66.8), new THREE.Vector3(tx, 10.4, -62.5), 0.11, 6),
        0x1f2730,
      );
    }

    // West & East IMAX glazed foyer mullions (strictly centered Z = -56.9 .. -40.1)
    for (let mz = -56.9; mz <= -40.0; mz += 2.8) {
      mullionPool.addBox(0x1b222b, 0.32, 6.6, 0.26, -15.38, 3.5, mz);
      mullionPool.addBox(0x1b222b, 0.32, 6.6, 0.26, 15.38, 3.5, mz);
    }
    for (const sx of [-1, 1]) {
      mullionPool.addBox(0x1b222b, 0.34, 0.26, 17.2, sx * 15.38, 4.7, -48.5);
    }

    // East waterfront & West promenade lobby mullions
    for (let mz = -16.8; mz <= 40.8; mz += 4.8) {
      mullionPool.addBox(0x1b222b, 0.28, 5.8, 0.24, 18.18, 3.15, mz);
    }
    for (let mz = 5.0; mz <= 31.0; mz += 4.3) {
      mullionPool.addBox(0x1b222b, 0.28, 5.8, 0.24, -17.78, 3.15, mz);
    }

    // 3D IMAX® TELUS sign box housing cleanly proud of west fluted fins (x = -15.22)
    const signM = composeTransform(-15.22, 14.6, -48.5, 0, -Math.PI / 2, 0);
    mullionPool.addBox(0x1a2028, 20.5, 4.8, 0.52, 0, 0, 0, 0, 0, 0, signM);
    mullionPool.flush(fineGroup, vSteelMat, (o) => this.track(o));

    const imaxSign = createOldPortSignTex(
      'IMAX® TELUS',
      'CENTRE DES SCIENCES DE MONTRÉAL',
      '#0b2a4a',
      '#ffffff',
      '#38bdf8',
      512,
      140,
    );
    if (imaxSign) {
      this.track(imaxSign);
      const faceMat = this.track(
        new THREE.MeshStandardMaterial({
          map: imaxSign,
          roughness: 0.42,
          emissive: 0xffffff,
          emissiveMap: imaxSign,
          emissiveIntensity: 0.22,
        }),
      );
      const faceGeo = this.track(makeSignFacePairGeo(20.5, 4.8, 0.52, signM));
      fineGroup.add(new THREE.Mesh(faceGeo, faceMat));
    }

    root.add(fineGroup);
    this.microCullZones.push({ obj: fineGroup, x: cx, z: cz });
    this.group.add(root);
  }

  // =========================================================================
  // C. Voiles en Voiles — Twin Wooden Pirate-Ship Adventure Park (merged to 2 dc!)
  // =========================================================================
  private buildVoilesEnVoiles(): void {
    const cx = 1576.0;
    const cz = -466.8;

    // Concrete harbor quay pad serving both Voiles en Voiles AND MTL Zipline / Bungee
    this.queueQuaySlab(1570, -455, 84, 114, 0.36, OLD_PORT_QUAY_Y);

    const root = new THREE.Group();
    root.name = 'voiles-en-voiles';
    root.position.set(cx, OLD_PORT_QUAY_Y, cz);
    root.rotation.y = 0.36;

    const HULL_HEX = 0x5c361c;
    const TRIM_HEX = 0x8e5d34;
    const SAIL_HEX = 0xf7f2e8;
    const ROPE_HEX = 0x1e1f22;
    const pennantColors = [0xe63946, 0xffc83d, 0x0ea5e9, 0x22c55e];

    const vPool = new VColorPool();
    const vMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.04 }),
    );

    const addPirateShip = (offsetX: number, offsetZ: number, yaw: number, scale = 1.0) => {
      const sm = composeTransform(offsetX, 0, offsetZ, 0, yaw, 0, scale, scale, scale);
      vPool.addBox(HULL_HEX, 6.8, 3.8, 22, 0, 1.9, 0, 0, 0, 0, sm);

      const bow = new THREE.ConeGeometry(3.8, 7.6, 4);
      bow.rotateX(Math.PI / 2);
      bow.rotateY(Math.PI / 4);
      bow.scale(1.22, 1.0, 0.68);
      bow.translate(0, 2.2, 14.4);
      vPool.addOwned(bow, HULL_HEX, sm);

      const bowsprit = new THREE.CylinderGeometry(0.16, 0.28, 7.5, 6);
      bowsprit.rotateX(Math.PI * 0.34);
      bowsprit.translate(0, 5.2, 16.5);
      vPool.addOwned(bowsprit, TRIM_HEX, sm);

      vPool.addBox(TRIM_HEX, 7.2, 2.4, 7.2, 0, 4.9, -7.8, 0, 0, 0, sm);
      vPool.addBox(TRIM_HEX, 6.6, 1.6, 5.6, 0, 4.5, 8.2, 0, 0, 0, sm);

      const mastSpecs: ReadonlyArray<{ z: number; h: number; w: number }> = [
        { z: -6.5, h: 15.5, w: 7.4 },
        { z: 0.4, h: 19.5, w: 9.2 },
        { z: 7.6, h: 14.5, w: 6.8 },
      ];
      const mastTops: THREE.Vector3[] = [];
      for (let m = 0; m < mastSpecs.length; m++) {
        const ms = mastSpecs[m];
        const mast = new THREE.CylinderGeometry(0.22, 0.38, ms.h, 8);
        mast.translate(0, 3.8 + ms.h * 0.5, ms.z);
        vPool.addOwned(mast, TRIM_HEX, sm);

        for (let tier = 0; tier < 2; tier++) {
          const sy = 9.0 + tier * 5.2;
          const sw = ms.w * (tier === 0 ? 1.0 : 0.72);
          const sh = tier === 0 ? 4.4 : 3.2;
          const yard = new THREE.CylinderGeometry(0.10, 0.10, sw + 1.0, 6);
          yard.rotateZ(Math.PI / 2);
          yard.translate(0, sy + sh * 0.48, ms.z + 0.35);
          vPool.addOwned(yard, TRIM_HEX, sm);

          vPool.addBox(SAIL_HEX, sw, sh, 0.14, 0, sy, ms.z + 0.75, -0.14, 0, 0, sm);
        }

        const nest = new THREE.CylinderGeometry(0.95, 0.78, 0.65, 8);
        nest.translate(0, 3.8 + ms.h * 0.68, ms.z);
        vPool.addOwned(nest, HULL_HEX, sm);

        const top = new THREE.Vector3(0, 3.8 + ms.h, ms.z);
        mastTops.push(top);

        vPool.addBox(pennantColors[m % pennantColors.length], 2.6, 1.3, 0.08, 1.3, top.y - 0.5, ms.z, 0, 0, 0, sm);
      }

      for (let m = 0; m < mastTops.length - 1; m++) {
        vPool.addOwned(makeStrutGeo(mastTops[m], mastTops[m + 1], 0.06, 5), ROPE_HEX, sm);
      }
    };

    addPirateShip(-15.5, -10, 0.28, 1.05);
    addPirateShip(14.5, 10, -0.26, 0.98);
    // Solid colliders for both Voiles en Voiles pirate ship hulls
    {
      const vCos = Math.cos(0.36);
      const vSin = Math.sin(0.36);
      this.addOrientedCollider(cx + -15.5 * vCos + -10 * vSin, cz - -15.5 * vSin + -10 * vCos, 3.8, 12.2, 0.36 + 0.28);
      this.addOrientedCollider(cx + 14.5 * vCos + 10 * vSin, cz - 14.5 * vSin + 10 * vCos, 3.6, 11.4, 0.36 - 0.26);
    }

    // Aerial wooden rope bridge
    vPool.addBox(TRIM_HEX, 24, 0.42, 2.5, -0.5, 9.6, 0, 0, 0.56, 0);

    // 3 carnival kiosk tents
    const tentColors = [0xe63946, 0x0ea5e9, 0xf59e0b];
    for (let i = 0; i < 3; i++) {
      vPool.addBox(0xf8fafc, 4.2, 2.6, 4.2, -14 + i * 11, 1.3, -24);
      const canopy = new THREE.ConeGeometry(3.4, 2.2, 4);
      canopy.rotateY(Math.PI / 4);
      canopy.translate(-14 + i * 11, 3.6, -24);
      vPool.addOwned(canopy, tentColors[i]);
    }

    // Entry sign arch posts + 3D housing
    const signM = composeTransform(0, 8.2, -26);
    vPool.addBox(0x1a2028, 14, 3.4, 0.42, 0, 0, 0, 0, 0, 0, signM);
    for (const sx of [-7.2, 7.2]) {
      const p = new THREE.CylinderGeometry(0.24, 0.28, 8.5, 8);
      p.translate(sx, 4.25, -26);
      vPool.addOwned(p, HULL_HEX);
    }

    vPool.flush(root, vMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    const vSign = createOldPortSignTex(
      'VOILES EN VOILES',
      'PARC D’AVENTURES · VIEUX-PORT',
      '#7c2d12',
      '#fff7ed',
      '#facc15',
      512,
      128,
    );
    if (vSign) {
      this.track(vSign);
      const faceMat = this.track(new THREE.MeshBasicMaterial({ map: vSign }));
      const faceGeo = this.track(makeSignFacePairGeo(14, 3.4, 0.42, signM));
      root.add(new THREE.Mesh(faceGeo, faceMat));
    }

    this.group.add(root);
  }

  // =========================================================================
  // D. MTL Zipline & Old Port Bungee Jump Tower (merged static + culled riders!)
  // =========================================================================
  private buildZiplineAndBungeeTower(): void {
    const tx = 1545.0;
    const tz = -415.0;
    const towerH = 34.0;
    const vSteelMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.56 }),
    );
    this.towerLedMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9, toneMapped: false }),
    );

    const tower = new THREE.Group();
    tower.name = 'zipline-bungee-tower';
    tower.position.set(tx, OLD_PORT_QUAY_Y, tz);
    this.addOrientedCollider(tx, tz, 3.8, 3.8, 0);

    const staticPool = new VColorPool();
    const ledParts: THREE.BufferGeometry[] = [];
    const hw = 3.2;
    const corners: ReadonlyArray<[number, number]> = [
      [-hw, -hw],
      [hw, -hw],
      [hw, hw],
      [-hw, hw],
    ];

    for (const [cx, cz] of corners) {
      staticPool.addBox(0xdc2626, 0.65, towerH, 0.65, cx, towerH * 0.5, cz);
      const led = new THREE.BoxGeometry(0.22, towerH - 2, 0.22);
      led.translate(cx * 1.1, towerH * 0.5, cz * 1.1);
      ledParts.push(led);
    }

    for (let y = 8.5; y <= towerH; y += 8.5) {
      staticPool.addBox(0x475569, hw * 2.2, 0.45, hw * 2.2, 0, y, 0);
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        staticPool.addOwned(
          makeStrutGeo(new THREE.Vector3(ax, y - 8.5, az), new THREE.Vector3(bx, y, bz), 0.14, 5),
          0x26313d,
        );
      }
    }

    // Cantilevered bungee jump crane arm
    const armLen = 10.5;
    staticPool.addBox(0xdc2626, armLen, 0.9, 1.4, -armLen * 0.5 - 1.0, towerH + 0.5, 0);

    // Landing tower & twin inclined zip cables merged into tower's static vcolor pool (in tower local coords)
    const relLandX = this.zipEnd.x - tx;
    const relLandZ = this.zipEnd.z - tz;
    staticPool.addBox(0x26313d, 4.2, 10.0, 4.2, relLandX, 5.0, relLandZ);
    for (const off of [-0.9, 0.9]) {
      const a = new THREE.Vector3(off, this.zipStart.y - OLD_PORT_QUAY_Y, off);
      const b = new THREE.Vector3(relLandX + off, this.zipEnd.y - OLD_PORT_QUAY_Y, relLandZ + off);
      staticPool.addOwned(makeStrutGeo(a, b, 0.10, 5), 0x1e293b);
    }

    // 3D sign housings on front & back of tower
    const signFrontM = composeTransform(0, towerH - 2.0, hw + 0.65);
    const signBackM = composeTransform(0, towerH - 2.0, -hw - 0.65, 0, Math.PI, 0);
    staticPool.addBox(0x1a2028, 10.5, 2.4, 0.36, 0, 0, 0, 0, 0, 0, signFrontM);
    staticPool.addBox(0x1a2028, 10.5, 2.4, 0.36, 0, 0, 0, 0, 0, 0, signBackM);

    staticPool.flush(tower, vSteelMat, (o) => this.track(o), { castShadow: true, receiveShadow: false });
    const ledGeo = this.track(mergeGeometries(ledParts, false, false));
    tower.add(new THREE.Mesh(ledGeo, this.towerLedMat));

    // Distance-culled fine props & animated riders
    const fineGroup = new THREE.Group();
    fineGroup.name = 'zipline-bungee-fine';
    this.ziplineFineGroup = fineGroup;

    const zSign = createOldPortSignTex('TYROLIENNE MTL', 'VIEUX-PORT · MONTRÉAL', '#111827', '#ffffff', '#22d3ee', 512, 112);
    if (zSign) {
      this.track(zSign);
      const faceMat = this.track(new THREE.MeshBasicMaterial({ map: zSign }));
      const f1 = makeSignFacePairGeo(10.5, 2.4, 0.36, signFrontM);
      const f2 = makeSignFacePairGeo(10.5, 2.4, 0.36, signBackM);
      const mergedSign = this.track(mergeGeometries([f1, f2], true, false));
      fineGroup.add(new THREE.Mesh(mergedSign, faceMat));
    }

    const riderMat = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));

    this.bungeeCord = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xfacc15 })),
    );
    this.bungeeCord.position.set(-armLen + 0.2, towerH - 6, 0);
    fineGroup.add(this.bungeeCord);

    // Merged single-mesh bungee jumper (1 dc)
    const jPool = new VColorPool();
    jPool.addOwned(new THREE.CapsuleGeometry(0.42, 0.9, 6, 8), 0xf97316);
    const jHead = new THREE.SphereGeometry(0.28, 8, 8);
    jHead.translate(0, -0.85, 0);
    jPool.addOwned(jHead, 0xf1c29b);
    this.bungeeJumper = jPool.flush(fineGroup, riderMat, (o) => this.track(o));
    if (this.bungeeJumper) {
      this.bungeeJumper.position.set(-armLen + 0.2, towerH - 14, 0);
    }

    // Merged single-mesh zipliner (1 dc, positioned in tower local frame)
    const zPool = new VColorPool();
    const zBody = new THREE.CapsuleGeometry(0.42, 0.85, 6, 8);
    zBody.translate(0, -1.3, 0);
    zPool.addOwned(zBody, 0xf97316);
    const zHead = new THREE.SphereGeometry(0.28, 8, 8);
    zHead.translate(0, -0.5, 0);
    zPool.addOwned(zHead, 0xf1c29b);
    zPool.addBox(0x22d3ee, 0.55, 0.35, 0.35, 0, 0, 0);
    this.zipliner = zPool.flush(fineGroup, riderMat, (o) => this.track(o));
    if (this.zipliner) {
      this.zipliner.position.set(0, this.zipStart.y - OLD_PORT_QUAY_Y, 0);
    }

    tower.add(fineGroup);
    this.microCullZones.push({ obj: fineGroup, x: tx, z: tz });
    this.group.add(tower);
  }

  // =========================================================================
  // E. Tour de l'Horloge (1922 Clock Tower) & Plage de l'Horloge Beach & Molson
  //    Matched to clock-tower/images/1000613511794615.jpg:
  //    - Verdigris green-turquoise dials (warm glow ONLY at twilight)
  //    - 4 crown corner turret finials
  //    - Lower stepped base wing / balustrade annex + twin-finial end pylon
  // =========================================================================
  private buildClockTowerAndBeach(): void {
    const cx = 1732.0;
    const cz = -800.2;

    const WHITE_CONCRETE = 0xedeae2;
    const TRIM_STONE = 0xd9d4c9;
    const COPPER_VERDIGRIS = 0x4b8773;
    const FLAGPOLE_STEEL = 0x6b7280;
    const MOLSON_BRICK = 0x9b3e2f;

    const clockTex = createVerdigrisClockFaceTex();
    if (clockTex) this.track(clockTex);
    this.clockFaceMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(clockTex ? { map: clockTex } : {}),
        color: clockTex ? 0xffffff : 0x4b8f82,
        roughness: 0.44,
        metalness: 0.18,
        emissive: 0xffdf9e,
        ...(clockTex ? { emissiveMap: clockTex } : {}),
        emissiveIntensity: 0.0,
      }),
    );

    // Clock Tower pier
    this.queueQuaySlab(cx, cz, 66, 68, 0.36, OLD_PORT_QUAY_Y);

    const skylineMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.80, metalness: 0.06 }),
    );
    const towerPool = new VColorPool();
    const towerM = composeTransform(cx, OLD_PORT_QUAY_Y, cz, 0, 0.36, 0);
    this.addOrientedCollider(cx, cz, 7.2, 7.2, 0.36);

    // 1. Stepped maritime memorial plinth -> fluted Art Deco white shaft
    towerPool.addBox(TRIM_STONE, 14.0, 1.6, 14.0, 0, 0.8, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 12.2, 4.6, 12.2, 0, 3.9, 0, 0, 0, 0, towerM);
    towerPool.addBox(TRIM_STONE, 13.0, 0.75, 13.0, 0, 6.45, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 8.8, 30.2, 8.8, 0, 21.8, 0, 0, 0, 0, towerM);

    // Fluted vertical Art Deco pilasters & chamfered corner piers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        towerPool.addBox(TRIM_STONE, 1.18, 30.4, 1.18, sx * 4.18, 21.9, sz * 4.18, 0, 0, 0, towerM);
      }
    }
    for (const off of [-2.4, -0.8, 0.8, 2.4]) {
      towerPool.addBox(TRIM_STONE, 0.68, 29.6, 0.46, off, 21.8, 4.46, 0, 0, 0, towerM);
      towerPool.addBox(TRIM_STONE, 0.68, 29.6, 0.46, off, 21.8, -4.46, 0, 0, 0, towerM);
      towerPool.addBox(TRIM_STONE, 0.46, 29.6, 0.68, 4.46, 21.8, off, 0, 0, 0, towerM);
      towerPool.addBox(TRIM_STONE, 0.46, 29.6, 0.68, -4.46, 21.8, off, 0, 0, 0, towerM);
    }

    // Arched recessed observation lancet slots below the clock tier (matches ref!)
    for (const off of [-1.8, 0, 1.8]) {
      towerPool.addBox(0x3a4248, 0.65, 2.4, 0.22, off, 32.2, 4.48, 0, 0, 0, towerM);
      towerPool.addBox(0x3a4248, 0.65, 2.4, 0.22, off, 32.2, -4.48, 0, 0, 0, towerM);
      towerPool.addBox(0x3a4248, 0.22, 2.4, 0.65, 4.48, 32.2, off, 0, 0, 0, towerM);
      towerPool.addBox(0x3a4248, 0.22, 2.4, 0.65, -4.48, 32.2, off, 0, 0, 0, towerM);
    }

    // Stepped Art Deco crown + 4 sculpted corner turret finials (matched to 1000613511794615.jpg!)
    towerPool.addBox(TRIM_STONE, 9.8, 0.9, 9.8, 0, 36.2, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 8.6, 5.4, 8.6, 0, 39.2, 0, 0, 0, 0, towerM);
    towerPool.addBox(TRIM_STONE, 9.4, 0.85, 9.4, 0, 42.1, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 6.8, 2.0, 6.8, 0, 43.5, 0, 0, 0, 0, towerM);
    towerPool.addBox(TRIM_STONE, 4.8, 1.4, 4.8, 0, 45.1, 0, 0, 0, 0, towerM);

    // 4 Corner Turret Finials flanking the stepped crown!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const fx = sx * 3.95;
        const fz = sz * 3.95;
        // Turret pedestal
        towerPool.addBox(WHITE_CONCRETE, 1.45, 2.1, 1.45, fx, 43.55, fz, 0, 0, 0, towerM);
        // Collared trim cornice
        towerPool.addBox(TRIM_STONE, 1.65, 0.36, 1.65, fx, 44.75, fz, 0, 0, 0, towerM);
        // Sculpted pyramidal/octagonal finial spire cap
        const cap = new THREE.ConeGeometry(0.78, 1.45, 4);
        cap.rotateY(Math.PI / 4);
        const cm = composeTransform(fx, 45.65, fz);
        cm.premultiply(towerM);
        towerPool.addOwned(cap, TRIM_STONE, cm);
      }
    }

    // Slender flagpole rising from stepped flat crown
    const pole = new THREE.CylinderGeometry(0.08, 0.13, 6.2, 6);
    const poleM = composeTransform(0, 48.8, 0);
    poleM.premultiply(towerM);
    towerPool.addOwned(pole, FLAGPOLE_STEEL, poleM);

    // 2. Lower Stepped Base Wing / Balustrade Annex + Secondary Art Deco End Pylon (matched to 1000613511794615.jpg!)
    // Extends along local -X across the concrete pier (well inside the 66×68 m pier!)
    towerPool.addBox(TRIM_STONE, 18.0, 1.5, 11.4, -14.2, 0.75, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 17.2, 5.4, 10.2, -14.2, 4.2, 0, 0, 0, 0, towerM);
    // Recessed concrete facade wall panels & top balustrade parapet coping
    towerPool.addBox(TRIM_STONE, 17.8, 0.65, 10.8, -14.2, 7.1, 0, 0, 0, 0, towerM);
    for (const sz of [-4.85, 4.85]) {
      towerPool.addBox(WHITE_CONCRETE, 16.4, 1.15, 0.52, -14.2, 7.95, sz, 0, 0, 0, towerM);
      towerPool.addBox(TRIM_STONE, 16.6, 0.24, 0.68, -14.2, 8.62, sz, 0, 0, 0, towerM);
    }
    for (let px = -20.5; px <= -8.0; px += 3.1) {
      towerPool.addBox(TRIM_STONE, 0.55, 5.4, 0.34, px, 4.2, 5.18, 0, 0, 0, towerM);
      towerPool.addBox(TRIM_STONE, 0.55, 5.4, 0.34, px, 4.2, -5.18, 0, 0, 0, towerM);
    }
    // Stepped plaza entrance stairs on +Z face of the lower annex wing
    for (let step = 0; step < 3; step++) {
      towerPool.addBox(
        TRIM_STONE,
        8.6,
        0.45,
        1.1 + step * 0.8,
        -13.5,
        1.15 - step * 0.42,
        5.8 + step * 0.45,
        0,
        0,
        0,
        towerM,
      );
    }
    // Matching shorter twin-finial Art Deco maritime end pylon flanking the annex wing
    const endX = -24.2;
    towerPool.addBox(TRIM_STONE, 6.4, 1.6, 11.4, endX, 0.8, 0, 0, 0, 0, towerM);
    towerPool.addBox(WHITE_CONCRETE, 5.4, 13.8, 9.8, endX, 8.5, 0, 0, 0, 0, towerM);
    towerPool.addBox(TRIM_STONE, 6.0, 0.75, 10.4, endX, 15.6, 0, 0, 0, 0, towerM);
    for (const sz of [-3.9, 3.9]) {
      towerPool.addBox(WHITE_CONCRETE, 1.4, 2.2, 1.4, endX, 17.0, sz, 0, 0, 0, towerM);
      const endCap = new THREE.ConeGeometry(0.74, 1.35, 4);
      endCap.rotateY(Math.PI / 4);
      const ecm = composeTransform(endX, 18.7, sz);
      ecm.premultiply(towerM);
      towerPool.addOwned(endCap, TRIM_STONE, ecm);
    }

    // 4 verdigris green-turquoise circular clock faces + patinated copper bezel rings
    const clockFaceParts: THREE.BufferGeometry[] = [];
    const faces: ReadonlyArray<[number, number, number]> = [
      [0, 4.40, 0],
      [0, -4.40, Math.PI],
      [4.40, 0, Math.PI / 2],
      [-4.40, 0, -Math.PI / 2],
    ];
    for (const [fx, fz, fyaw] of faces) {
      const fm = composeTransform(fx, 39.0, fz, 0, fyaw, 0);
      fm.premultiply(towerM);
      const face = new THREE.CircleGeometry(2.15, 22);
      face.applyMatrix4(fm);
      clockFaceParts.push(face);

      const rim = new THREE.TorusGeometry(2.22, 0.19, 8, 24);
      towerPool.addOwned(rim, COPPER_VERDIGRIS, fm);
    }

    // Iconic red-brick MOLSON Brewery across the harbor beside Pont Jacques-Cartier (merged into same skyline mesh!)
    const molsonM = composeTransform(2020, 4.0, -1520, 0, 0.25, 0);
    towerPool.addBox(MOLSON_BRICK, 118, 42, 62, 0, 21, 0, 0, 0, 0, molsonM);
    towerPool.addBox(MOLSON_BRICK, 44, 28, 38, -14, 54, 0, 0, 0, 0, molsonM);
    towerPool.addBox(0x4a1212, 42, 12, 1.4, -14, 56, 20.5, 0, 0, 0, molsonM);
    towerPool.addBox(0x4a1212, 42, 12, 1.4, -14, 56, -20.5, 0, Math.PI, 0, molsonM);

    // Flush Clock Tower + Annex + Finials + Copper Bezels + Molson Brewery -> 1 dc!
    towerPool.flush(this.group, skylineMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    // Flush 4 verdigris green-turquoise clock dials -> 1 dc!
    const mergedDials = this.track(mergeGeometries(clockFaceParts, true, false));
    const dialsMesh = new THREE.Mesh(mergedDials, this.clockFaceMat);
    dialsMesh.name = 'clock-tower-verdigris-dials';
    this.group.add(dialsMesh);

    // Molson illuminated rooftop sign faces (fog: false -> 1 dc!)
    const molsonTex = createOldPortSignTex('MOLSON', 'MONTRÉAL · 1786', '#7f1d1d', '#fef3c7', '#eab308', 512, 140);
    if (molsonTex) {
      this.track(molsonTex);
      const mFaceMat = this.track(
        new THREE.MeshBasicMaterial({ map: molsonTex, fog: false, toneMapped: false }),
      );
      this.molsonSignMat = mFaceMat;
      const mF = makeSignFacePairGeo(42, 12, 1.4, composeTransform(-14, 56, 20.5).premultiply(molsonM));
      const mB = makeSignFacePairGeo(42, 12, 1.4, composeTransform(-14, 56, -20.5, 0, Math.PI, 0).premultiply(molsonM));
      const mergedMolson = this.track(mergeGeometries([mF, mB], true, false));
      this.group.add(new THREE.Mesh(mergedMolson, mFaceMat));
    }

    // 3. Plage de l'Horloge (golden sandy urban beach + cerulean parasols + lounge chairs + steel railing)
    const bx = 1669.6;
    const bz = -689.0;
    const beachY = OLD_PORT_QUAY_Y - 0.12;
    const beachM = composeTransform(bx, beachY, bz, 0, 0.36, 0);

    // Beach concrete wall & golden sand pad stay always visible (1 dc)
    const beachBasePool = new VColorPool();
    const sandH = beachY + 1.6;
    beachBasePool.addBox(0x4c525a, 70, sandH, 86, 0, -sandH * 0.5 - 0.14, 0, 0, 0, 0, beachM);
    beachBasePool.addBox(0xe6cfa0, 70.5, 0.28, 86.5, 0, -0.14, 0, 0, 0, 0, beachM);
    beachBasePool.flush(this.group, skylineMat, (o) => this.track(o), { castShadow: false, receiveShadow: true });

    // Beach props (12 cerulean parasols, 24 lounge chairs, waterfront safety railing) -> 1 dc, culled > 600 m!
    const beachPropsGroup = new THREE.Group();
    beachPropsGroup.name = 'clock-tower-beach-props';
    const bpPool = new VColorPool();
    const pPoleGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6);
    const pTopGeo = new THREE.ConeGeometry(2.15, 0.72, 8);
    const chairGeo = new THREE.BoxGeometry(0.85, 0.55, 1.45);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const px = -16 + c * 11 + (r % 2) * 2.5;
        const pz = -26 + r * 20;
        bpPool.add(pPoleGeo, 0x334155, composeTransform(px, 1.35, pz).premultiply(beachM));
        bpPool.add(pTopGeo, 0x53b8f2, composeTransform(px, 2.75, pz).premultiply(beachM));
        bpPool.add(chairGeo, 0xf8fafc, composeTransform(px - 1.15, 0.3, pz + 0.4).premultiply(beachM));
        bpPool.add(chairGeo, 0xf8fafc, composeTransform(px + 1.15, 0.3, pz - 0.4).premultiply(beachM));
      }
    }
    pPoleGeo.dispose();
    pTopGeo.dispose();
    chairGeo.dispose();

    // Concrete coping curb + dark charcoal steel beach-edge safety railing bordering the St. Lawrence River
    bpPool.addBox(0xcad0d6, 0.58, 0.22, 85, 34.4, 0.11, 0, 0, 0, 0, beachM);
    bpPool.addBox(0x262c34, 0.14, 0.12, 84, 34.4, 1.15, 0, 0, 0, 0, beachM);
    bpPool.addBox(0x262c34, 0.10, 0.10, 84, 34.4, 0.65, 0, 0, 0, 0, beachM);
    for (let z = -40; z <= 40; z += 4) {
      bpPool.addBox(0x262c34, 0.10, 1.18, 0.10, 34.4, 0.60, z, 0, 0, 0, beachM);
    }
    const beachPropMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, metalness: 0.12 }),
    );
    bpPool.flush(beachPropsGroup, beachPropMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    this.group.add(beachPropsGroup);
    this.microCullZones.push({ obj: beachPropsGroup, x: bx, z: bz });
  }

  /**
   * Distance-culls fine street/waterfront micro-props beyond 600 m while keeping
   * tall skyline hero silhouettes (Science Centre, Voiles masts, Zipline tower, Clock Tower, Molson) visible.
   */
  updateVisibility(camX: number, camZ: number): void {
    for (let i = 0; i < this.microCullZones.length; i++) {
      const z = this.microCullZones[i];
      const dx = camX - z.x;
      const dz = camZ - z.z;
      z.obj.visible = dx * dx + dz * dz <= MICRO_PROP_CULL_DIST_SQ;
    }
  }

  update(dt: number, twilightFactor: number): void {
    this.elapsed += dt;

    // Skip rider animation math when fine zipline/bungee props are distance-culled (>600 m)
    if (!this.ziplineFineGroup || this.ziplineFineGroup.visible) {
      if (this.zipliner) {
        const cycle = (this.elapsed * 0.16) % 1.0;
        const ease = cycle < 0.72 ? cycle / 0.72 : 1.0 - (cycle - 0.72) / 0.28;
        const relEndX = this.zipEnd.x - 1545.0;
        const relEndY = this.zipEnd.y - OLD_PORT_QUAY_Y;
        const relEndZ = this.zipEnd.z - -415.0;
        const relStartY = this.zipStart.y - OLD_PORT_QUAY_Y;
        this.zipliner.position.set(
          relEndX * ease,
          relStartY + (relEndY - relStartY) * ease,
          relEndZ * ease,
        );
      }

      if (this.bungeeJumper && this.bungeeCord) {
        const bounce = Math.sin(this.elapsed * 2.15) * 0.5 + 0.5;
        const drop = 5.0 + bounce * 18.5;
        const anchorY = 34.0;
        this.bungeeJumper.position.y = anchorY - drop;
        this.bungeeCord.scale.set(1, drop, 1);
        this.bungeeCord.position.y = anchorY - drop * 0.5;
      }
    }

    const duskGlow = smoothstep(twilightFactor, 0.22, 0.85);
    if (this.imaxGlassMat) {
      this.imaxGlassMat.emissiveIntensity = 0.06 + duskGlow * 1.58;
    }
    if (this.interiorGlowMat) {
      this.interiorGlowMat.emissiveIntensity = 0.1 + duskGlow * 1.45;
    }
    if (this.clockFaceMat) {
      // Crisp verdigris green-turquoise in daylight (emissive 0), warm backlit HDR glow at twilight/night
      this.clockFaceMat.emissiveIntensity = duskGlow * 1.95;
    }
    if (this.molsonSignMat) {
      const mGain = 0.94 + duskGlow * 1.42;
      this.molsonSignMat.color.setRGB(mGain, mGain * 0.96, mGain * 0.92);
    }
    if (this.towerLedMat) {
      if (duskGlow > 0.01) {
        const gain = 1.0 + duskGlow * 1.35;
        this.towerLedMat.color.setHex(0x22f0ff).multiplyScalar(gain);
      } else {
        this.towerLedMat.color.setHex(0x0ea5e9);
      }
    }
    if (this.lampGlowMat) {
      if (duskGlow > 0.01) {
        const gain = 1.0 + duskGlow * 1.2;
        this.lampGlowMat.color.setHex(0xffe29c).multiplyScalar(gain);
      } else {
        this.lampGlowMat.color.setHex(0xeef3f8);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
