import * as THREE from 'three';
import type { BuildingCollider } from './collision';
import {
  applyMapleInstanceTints,
  createRealisticTreeAssets,
  type RealisticTreeAssets,
} from './realisticTrees';
import type { WorldSeason } from './types';
import { GRANDE_ROUE_ROOT_Y } from './oldPort';

const MICRO_PROP_CULL_DIST_SQ = 600 * 600;

export interface HeroLandmarkMeta {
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

/**
 * Exact metadata for the 6 requested Montreal landmark districts (used by BuildingPicker & Floating Labels).
 */
export const HERO_DISTRICT_META: readonly HeroLandmarkMeta[] = [
  {
    id: 'lm-grande-roue',
    name: 'La Grande Roue de Montréal',
    nameFr: 'La Grande Roue de Montréal',
    category: 'landmark',
    x: 1482.3,
    z: -355.6,
    heightM: 60,
    halfW: 22,
    halfD: 36,
    neighborhoodEn: 'Old Port · Bassin Bonsecours',
    neighborhoodFr: 'Vieux-Port · Bassin Bonsecours',
    descriptionEn:
      'Canada’s tallest observation wheel (60 m) set on a narrow water-surrounded island strip in Bassin Bonsecours, reached via a walk-only footbridge with a two-level dark-slate bistro pavilion & seasonal island trees.',
    descriptionFr:
      'La plus grande roue d’observation au Canada (60 m) sur un îlot entouré d’eau au bassin Bonsecours, accessible par une passerelle piétonne avec pavillon bistro-billetterie et arbres saisonniers.',
  },
  {
    id: 'lm-complexe-desjardins',
    name: 'Complexe Desjardins',
    nameFr: 'Complexe Desjardins',
    category: 'landmark',
    x: 265.3,
    z: -311.2,
    heightM: 152,
    floors: 40,
    halfW: 68,
    halfD: 64,
    neighborhoodEn: 'Quartier des Spectacles · Ste-Catherine',
    neighborhoodFr: 'Quartier des Spectacles · Ste-Catherine',
    descriptionEn:
      'Iconic shopping mall podium on Rue Sainte-Catherine crowned by 3 beveled taupe concrete towers topped with glowing emerald-green Desjardins beacons and hexagonal logos.',
    descriptionFr:
      'Grand centre commercial sur la rue Sainte-Catherine surmonté de 3 tours en béton taupe couronnées de bandeaux et d’emblèmes hexagonaux vert émeraude illuminés.',
  },
  {
    id: 'lm-mcgill',
    name: 'McGill University · Arts Building',
    nameFr: 'Université McGill · Pavillon des Arts',
    category: 'university',
    x: -757.0,
    z: -21.0,
    heightM: 36,
    floors: 5,
    halfW: 36,
    halfD: 22,
    neighborhoodEn: 'McGill · Sherbrooke O.',
    neighborhoodFr: 'McGill · Sherbrooke O.',
    descriptionEn:
      'Founded in 1821: pale greystone neoclassical Arts Building with triangular pediment, 4-column portico, copper-domed octagonal cupola, circular flowerbed, and bustling Lower Field.',
    descriptionFr:
      'Fondée en 1821 : pavillon des Arts néoclassique en pierre grise avec fronton triangulaire, portique à 4 colonnes, coupole en cuivre et parterre fleuri.',
  },
  {
    id: 'lm-roddick-gates',
    name: 'McGill Roddick Gates',
    nameFr: 'Portail Roddick · McGill',
    category: 'university',
    x: -537.3,
    z: 123.5,
    heightM: 13,
    halfW: 18,
    halfD: 8,
    neighborhoodEn: 'McGill · Sherbrooke O.',
    neighborhoodFr: 'McGill · Sherbrooke O.',
    descriptionEn:
      'Sweeping curved 1925 Montreal limestone Doric colonnades flanking the central campus approach road, complete with clock piers, playing students, and a classic Montreal hot dog cart.',
    descriptionFr:
      'Deux colonnades doriques courbes en calcaire (1925) encadrant l’allée centrale du campus, avec piliers à horloge, étudiants qui jouent et kiosque à hot-dogs.',
  },
  {
    id: 'lm-concordia-hall',
    name: 'Concordia University · Hall Building',
    nameFr: 'Université Concordia · Pavillon H',
    category: 'university',
    x: -851.4,
    z: 854.1,
    heightM: 52,
    floors: 12,
    halfW: 34,
    halfD: 30,
    neighborhoodEn: 'Guy-Concordia · De Maisonneuve',
    neighborhoodFr: 'Guy-Concordia · De Maisonneuve',
    descriptionEn:
      'Iconic white precast concrete waffle-grid tower rising above a recessed dark charcoal stone arcade on Boulevard De Maisonneuve Ouest.',
    descriptionFr:
      'Célèbre pavillon en grille de béton blanc préfabriqué s’élevant au-dessus d’une arcade en pierre anthracite sur le boulevard De Maisonneuve Ouest.',
  },
  {
    id: 'lm-concordia-ev',
    name: 'Concordia · EV & JMSB (MB)',
    nameFr: 'Concordia · Pavillons EV & MB',
    category: 'university',
    x: -822.0,
    z: 1058.0,
    heightM: 67,
    floors: 17,
    halfW: 48,
    halfD: 40,
    neighborhoodEn: 'Guy-Concordia · Ste-Catherine',
    neighborhoodFr: 'Guy-Concordia · Ste-Catherine',
    descriptionEn:
      'Engineering, Visual Arts (EV) and John Molson School of Business (MB) modern towers anchoring Concordia’s Sainte-Catherine student hub.',
    descriptionFr:
      'Les tours modernes EV et John Molson (MB) qui marquent le carrefour étudiant de la rue Sainte-Catherine.',
  },
  {
    id: 'lm-place-jc',
    name: 'Place Jacques-Cartier & St-Paul',
    nameFr: 'Place Jacques-Cartier & St-Paul',
    category: 'plaza',
    x: 1154.7,
    z: -311.2,
    heightM: 22,
    halfW: 24,
    halfD: 28,
    neighborhoodEn: 'Old Montreal · Old Europe',
    neighborhoodFr: 'Vieux-Montréal · Charme européen',
    descriptionEn:
      'Cobblestoned Old Montreal illuminated with overhead warm golden Christmas garlands, waving Québec flags, luxury boutiques, gift shops, and European cafés.',
    descriptionFr:
      'Cœur pavé du Vieux-Montréal illuminé de guirlandes de Noël dorées, drapeaux du Québec, boutiques de luxe, magasins de souvenirs et cafés européens.',
  },
];

// =========================================================================
// Shared Geometry Merge & Transform Utilities (keeps heroDistricts <= ~60 dc)
// =========================================================================

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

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

  addOwned(mat: THREE.Material, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    if (matrix) geo.applyMatrix4(matrix);
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(geo);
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
    opts?: { castShadow?: boolean; receiveShadow?: boolean; includeUv?: boolean },
  ): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, parts] of this.buckets) {
      if (parts.length === 0) continue;
      const merged = track(mergeGeometries(parts, opts?.includeUv ?? true, false));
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
 * Creates double-sided printed sign face pair sitting flush on front & back of a 3D sign box housing
 * (housing itself merges into the dark-steel pool -> 1 draw call per unique sign texture, zero floating planes!).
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

// =========================================================================
// Procedural Canvas Textures
// =========================================================================

function createSignTex(
  text: string,
  bg: string,
  fg: string,
  accent: string,
  w = 512,
  h = 96,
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
  ctx.fillRect(0, h - 10, w, 10);
  ctx.fillStyle = fg;
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w * 0.5, h * 0.48, w - 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Multi-row packed sign atlas allowing multiple distinct hero signs to share 1 single draw call!
 */
function createPackedSignAtlasTex(
  entries: ReadonlyArray<{ text: string; bg: string; fg: string; accent: string }>,
  rowW = 512,
  rowH = 96,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = rowW;
  c.height = rowH * entries.length;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const yOff = i * rowH;
    ctx.fillStyle = e.bg;
    ctx.fillRect(0, yOff, rowW, rowH);
    ctx.fillStyle = e.accent;
    ctx.fillRect(0, yOff + rowH - 10, rowW, 10);
    ctx.fillStyle = e.fg;
    ctx.font = '700 30px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.text, rowW * 0.5, yOff + rowH * 0.48, rowW - 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function remapUvRow(geo: THREE.BufferGeometry, rowIdx: number, totalRows: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  // Canvas row 0 is at TOP -> UV v in [(totalRows - 1)/totalRows .. 1.0]
  const vMax = 1.0 - rowIdx / totalRows;
  const vMin = 1.0 - (rowIdx + 1) / totalRows;
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, vMin + uv.getY(i) * (vMax - vMin));
  }
}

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

function createDesjardinsLogoTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#00994c';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 22;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const x = 128 + Math.cos(a) * 76;
    const y = 128 + Math.sin(a) * 76;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createQuebecFlagTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 170;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#003da5';
  ctx.fillRect(0, 0, 256, 170);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(108, 0, 40, 170);
  ctx.fillRect(0, 65, 256, 40);
  ctx.font = 'bold 46px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⚜', 54, 34);
  ctx.fillText('⚜', 202, 34);
  ctx.fillText('⚜', 54, 138);
  ctx.fillText('⚜', 202, 138);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClockFaceTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#1b1e24';
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d4b46a';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = '#f5e7be';
  ctx.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44);
    ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(64, 64);
  ctx.lineTo(64, 30);
  ctx.moveTo(64, 64);
  ctx.lineTo(88, 72);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGreystoneWindowTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#aba69c';
  ctx.fillRect(0, 0, 512, 384);
  for (let y = 0; y < 384; y += 16) {
    const off = ((y / 16) % 2) * 24;
    for (let x = -24; x < 512; x += 48) {
      const shade = ((y * 3 + x * 5) % 5) * 3 - 6;
      const r = 171 + shade;
      const g = 166 + shade;
      const b = 156 + shade;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + off + 1, y + 1, 46, 14);
    }
  }
  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 124, 512, 8);
  ctx.fillRect(0, 252, 512, 8);
  const cols = 6;
  const rows = 3;
  const cw = 512 / cols;
  const rh = 384 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 18;
      const wy = r * rh + 24;
      const ww = cw - 36;
      const wh = rh - 44;
      ctx.fillStyle = '#d4cfc4';
      ctx.fillRect(wx - 4, wy - 7, ww + 8, 7);
      ctx.fillRect(wx - 5, wy + wh, ww + 10, 6);
      ctx.fillStyle = '#1b2631';
      ctx.fillRect(wx, wy, ww, wh);
      if ((r * 7 + col * 5) % 4 === 0) {
        ctx.fillStyle = 'rgba(255, 224, 168, 0.25)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      } else {
        ctx.fillStyle = 'rgba(135, 170, 200, 0.14)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh * 0.45);
      }
      ctx.strokeStyle = '#ebe6dc';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx + 1, wy + 1, ww - 2, wh - 2);
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.5, wy);
      ctx.lineTo(wx + ww * 0.5, wy + wh);
      ctx.moveTo(wx, wy + wh * 0.33);
      ctx.lineTo(wx + ww, wy + wh * 0.33);
      ctx.moveTo(wx, wy + wh * 0.66);
      ctx.lineTo(wx + ww, wy + wh * 0.66);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createStripedAwningTex(colorA = '#c81e2d', colorB = '#faf6f0'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * sw, 0, sw, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createLimestoneFriezeTex(text: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 80;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#c8c2b5';
  ctx.fillRect(0, 0, 512, 80);
  ctx.strokeStyle = '#9a9386';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 72);
  ctx.fillStyle = '#38342e';
  ctx.font = '700 32px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 42, 470);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createWindowRibbonTex(
  wallHex: string,
  glassHex: string,
  mullionHex: string,
  rows: number,
  cols: number,
  winW = 0.72,
  winH = 0.58,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 512, 512);
  const rh = 512 / rows;
  const cw = 512 / cols;
  const padX = cw * (1 - winW) * 0.5;
  const padY = rh * (1 - winH) * 0.5;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = glassHex;
      ctx.fillRect(col * cw + padX, r * rh + padY, cw - padX * 2, rh - padY * 2);
      const shade = ((r * 7 + col * 13) % 5) * 0.045;
      ctx.fillStyle = `rgba(255, 240, 212, ${shade.toFixed(2)})`;
      ctx.fillRect(col * cw + padX + 2, r * rh + padY + 2, cw - padX * 2 - 4, rh - padY * 2 - 4);
      ctx.fillStyle = mullionHex;
      ctx.fillRect(col * cw + cw * 0.5 - 1, r * rh + padY, 2, rh - padY * 2);
    }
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

interface SkaterSpec {
  phase: number;
  speed: number;
  ampX: number;
  ampZ: number;
}

/**
 * Photo-matched hero architectural districts for Montréal in 3D (merged to ~58 dc total, distance-culled >600 m):
 * - La Grande Roue de Montréal (crisp white steel daylight wheel, twilight-gated LEDs, 2-level dark-slate/glass pavilion,
 *   open steel island railings, 3D sign boxes, winter-gated Christmas tree vs deciduous island trees!)
 * - Complexe Desjardins (shopping mall podium + 3 taupe towers + subtle emerald Desjardins logo)
 * - Rue Sainte-Catherine Showcase (Esplanade Tranquille ice rink + 8 instanced skaters + Place des Arts + Eaton Centre)
 * - McGill University (curved limestone Roddick Gates colonnades, hot dog cart, Arts Building w/ copper cupola)
 * - Concordia University (white precast concrete waffle-grid Hall Building + EV + JMSB + Pavillon GM)
 * - Old Montreal Rue Saint-Paul & Place Jacques-Cartier (merged overhead garlands, lights, Québec flags, cobbles)
 */
export class MontrealHeroDistricts {
  readonly group = new THREE.Group();
  readonly roddickGatesColliders: BuildingCollider[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly microCullZones: CullZone[] = [];
  private realisticTrees: RealisticTreeAssets | null = null;
  private currentSeason: WorldSeason = 'autumn';

  // La Grande Roue animated & seasonal handles
  private wheelHub: THREE.Group | null = null;
  private gondolaSteelInst: THREE.InstancedMesh | null = null;
  private gondolaGlassInst: THREE.InstancedMesh | null = null;
  private readonly wheelRadius = 27.5;
  private readonly wheelHubY = 34.0;
  private readonly spokeCount = 42;
  private wheelLedMatA: THREE.MeshBasicMaterial | null = null;
  private wheelLedMatB: THREE.MeshBasicMaterial | null = null;
  private wheelLedMatRim: THREE.MeshBasicMaterial | null = null;
  private wheelLedGroup: THREE.Group | null = null;
  private grandeRoueWinterGroup: THREE.Group | null = null;
  private grandeRoueDeciduousGroup: THREE.Group | null = null;
  private pavGlassMat: THREE.MeshStandardMaterial | null = null;

  // Shared emissive & seasonal animation handles
  private xmasGoldMat: THREE.MeshBasicMaterial | null = null;
  private xmasRedMat: THREE.MeshBasicMaterial | null = null;
  private atriumGlowMat: THREE.MeshStandardMaterial | null = null;
  private lampGlowMat: THREE.MeshBasicMaterial | null = null;
  private frisbeeMesh: THREE.Mesh | null = null;
  private mcgillMicroGroup: THREE.Group | null = null;
  private frisbeeBaseY = 42.0;

  // Instanced Esplanade Tranquille skaters (40 dc -> 2 dc!)
  private skaterBodyInst: THREE.InstancedMesh | null = null;
  private skaterLegInst: THREE.InstancedMesh | null = null;
  private esplanadeMicroGroup: THREE.Group | null = null;
  private readonly skaterSpecs: SkaterSpec[] = [];
  private readonly skaterDummy = new THREE.Object3D();

  private rinkStringMat: THREE.MeshBasicMaterial | null = null;
  private marketGlowMat: THREE.MeshStandardMaterial | null = null;
  private elapsed = 0;
  private readonly tmpColor = new THREE.Color();

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-hero-districts';
    this.realisticTrees = createRealisticTreeAssets();
    this.buildLaGrandeRoue(sampleGroundY);
    this.buildComplexeDesjardins(sampleGroundY);
    this.buildSainteCatherineShowcase(sampleGroundY);
    this.buildMcGillCampus(sampleGroundY);
    this.buildConcordiaCampus(sampleGroundY);
    this.buildOldMontrealFestive(sampleGroundY);
    this.buildSainteCatherineBanners(sampleGroundY);
    this.applySeasonVisibility();
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }

  /**
   * Solid obstacle colliders owned by hero districts (currently Roddick Gates piers & curved wings).
   */
  getColliders(): readonly BuildingCollider[] {
    return this.roddickGatesColliders;
  }

  /**
   * Switch seasonal Bonsecours Island display:
   * - `winter`: 12 m illuminated Christmas tree visible, deciduous island trees hidden.
   * - `spring | summer | autumn`: realistic deciduous island trees visible, Christmas tree hidden.
   */
  setSeason(season: WorldSeason): void {
    if (this.currentSeason === season) return;
    this.currentSeason = season;
    this.applySeasonVisibility();
  }

  private applySeasonVisibility(): void {
    const isWinter = this.currentSeason === 'winter';
    if (this.grandeRoueWinterGroup) {
      this.grandeRoueWinterGroup.visible = isWinter;
    }
    if (this.grandeRoueDeciduousGroup) {
      this.grandeRoueDeciduousGroup.visible = !isWinter;
    }
  }

  /**
   * Distance-culls fine street-level micro-props beyond 600 m while keeping ALL tall
   * skyline hero silhouettes (60 m Grande Roue, Complexe Desjardins towers, McGill Arts Building,
   * Concordia towers, Place des Arts, Eaton Centre, Nelson's Column) visible from Mount Royal & Lachine Canal!
   */
  updateVisibility(camX: number, camZ: number): void {
    for (let i = 0; i < this.microCullZones.length; i++) {
      const z = this.microCullZones[i];
      const dx = camX - z.x;
      const dz = camZ - z.z;
      z.obj.visible = dx * dx + dz * dz <= MICRO_PROP_CULL_DIST_SQ;
    }
  }

  private makeOrientedBoxCollider(
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    rotY: number,
  ): BuildingCollider {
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
    return { minX, maxX, minZ, maxZ, flat };
  }

  private buildTerrainRibbonGeometry(
    points: ReadonlyArray<readonly [number, number]>,
    width: number,
    sampleGroundY: (x: number, z: number) => number,
    yOffset: number,
    maxStep = 4.0,
    uScale = 1.0,
    vTileLen = 5.5,
    lateralOffset = 0,
  ): THREE.BufferGeometry {
    const samples: Array<{ x: number; z: number; dist: number }> = [];
    let totalDist = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1e-4) continue;
      const steps = Math.max(1, Math.ceil(segLen / maxStep));
      const startK = i === 0 ? 0 : 1;
      for (let k = startK; k <= steps; k++) {
        const t = k / steps;
        samples.push({
          x: ax + (bx - ax) * t,
          z: az + (bz - az) * t,
          dist: totalDist + segLen * t,
        });
      }
      totalDist += segLen;
    }

    const halfW = width * 0.5;
    const count = samples.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < count; i++) {
      const prev = samples[Math.max(0, i - 1)];
      const cur = samples[i];
      const next = samples[Math.min(count - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz);
      if (tLen > 1e-6) {
        tx /= tLen;
        tz /= tLen;
      } else {
        tx = 1;
        tz = 0;
      }
      const nx = -tz;
      const nz = tx;

      const lx = cur.x + nx * (lateralOffset - halfW);
      const lz = cur.z + nz * (lateralOffset - halfW);
      const rx = cur.x + nx * (lateralOffset + halfW);
      const rz = cur.z + nz * (lateralOffset + halfW);
      const ly = sampleGroundY(lx, lz) + yOffset;
      const ry = sampleGroundY(rx, rz) + yOffset;

      const vi = i * 2;
      positions[vi * 3] = lx;
      positions[vi * 3 + 1] = ly;
      positions[vi * 3 + 2] = lz;
      positions[(vi + 1) * 3] = rx;
      positions[(vi + 1) * 3 + 1] = ry;
      positions[(vi + 1) * 3 + 2] = rz;

      const vCoord = cur.dist / vTileLen;
      uvs[vi * 2] = 0;
      uvs[vi * 2 + 1] = vCoord;
      uvs[(vi + 1) * 2] = uScale;
      uvs[(vi + 1) * 2 + 1] = vCoord;

      if (i < count - 1) {
        const a = vi;
        const b = vi + 1;
        const c = vi + 2;
        const d = vi + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================================
  // 1. LA GRANDE ROUE DE MONTRÉAL & BONSECOURS ISLAND (338 dc -> <=16 dc!)
  //    - Crisp white painted steel spokes & concentric rim trusses in daylight
  //    - Subtle warm-white/pastel LED strips gated strictly via smoothstep(twilight, 0.28, 0.85)
  //    - Continuous light-concrete seawall coping + dark-steel tubular/mesh quay railing
  //    - Open post-and-rail dark-steel Bonsecours Island & bridge railings
  //    - Solid 3D sign boxes (zero floating PlaneGeometry signs!)
  //    - Winter-gated 12 m Christmas tree vs realistic deciduous island trees
  //    - Dark-slate & glass 2-level base bistro/ticketing pavilion w/ rooftop terrace & stair
  // =========================================================================
  private buildLaGrandeRoue(sampleGroundY: (x: number, z: number) => number): void {
    const cx = 1482.3;
    const cz = -355.6;
    const gy = Math.max(GRANDE_ROUE_ROOT_Y, sampleGroundY(cx, cz));
    const rotY = 0.42;
    const root = new THREE.Group();
    root.name = 'la-grande-roue';
    root.position.set(cx, gy, cz);
    root.rotation.y = rotY;

    const vMatteMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.06 }),
    );
    const railMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x242b33, roughness: 0.44, metalness: 0.72 }),
    );
    const waterMoatMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0x1c4a6e,
        roughness: 0.08,
        metalness: 0.16,
        clearcoat: 0.9,
        envMapIntensity: 1.65,
      }),
    );
    const whiteSteelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.28, metalness: 0.56 }),
    );
    const gondolaGlassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xe6f2ff,
        roughness: 0.1,
        metalness: 0.15,
        clearcoat: 0.9,
        envMapIntensity: 1.5,
      }),
    );
    this.pavGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x456b84,
        emissive: 0xffd088,
        emissiveIntensity: 0.08,
        roughness: 0.14,
        metalness: 0.42,
      }),
    );

    // Twilight-gated wheel LED materials (invisible in daylight via smoothstep(twilight, 0.28, 0.85);
    // toneMapped: false lets UnrealBloomPass give authentic warm-white / pastel glow at dusk & night!)
    this.wheelLedMatRim = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffebd0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.wheelLedMatA = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xff9ad0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.wheelLedMatB = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x82ebff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      }),
    );

    this.lampGlowMat = this.track(new THREE.MeshBasicMaterial({ color: 0xeef3f8 }));
    this.xmasGoldMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffd56a }));
    this.xmasRedMat = this.track(new THREE.MeshBasicMaterial({ color: 0xff2b47 }));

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

    const DARK_STONE = 0x5c6168;
    const COPING_CONCRETE = 0xcad0d6;
    const ISLAND_STONE = 0xb4b8be;
    const WOOD_DECK = 0x825a3a;
    const LEG_ACCENT = 0x991f35;
    const DARK_SLATE = 0x2b313a;
    const PAV_TRIM = 0x3b434f;
    const GRASS_BED = 0x4b7038;

    // --- 1. Always-visible silhouette base (moat, island deck, twin A-frame legs, 2-level pavilion body) ---
    const heroBasePool = new VColorPool();
    const heroWhitePool = new GeoPool();

    // Concrete harbor quay rim flush with OLD_PORT_QUAY_Y (2.55 m) so coping curb sits seamlessly on West Harbor Plaza!
    const quayTopLocalY = 2.55 - gy;
    heroBasePool.addBox(DARK_STONE, 4.0, 2.8, 108, -30, quayTopLocalY - 1.4, 0);
    heroBasePool.addBox(DARK_STONE, 74, 2.8, 3.2, 6, quayTopLocalY - 1.4, -52.5);
    heroBasePool.addBox(DARK_STONE, 74, 2.8, 3.2, 6, quayTopLocalY - 1.4, 52.5);

    // Continuous light-concrete seawall coping curb along Bassin Bonsecours west/north/south quay edges
    // (leaves a clean 6.8 m walkway gap on west edge at z in [6.6, 13.4] for the pedestrian footbridge!)
    heroBasePool.addBox(COPING_CONCRETE, 0.72, 0.24, 60.6, -28.4, quayTopLocalY + 0.11, -23.7); // west quay north of bridge (-54..6.6)
    heroBasePool.addBox(COPING_CONCRETE, 0.72, 0.24, 40.6, -28.4, quayTopLocalY + 0.11, 33.7);  // west quay south of bridge (13.4..54)
    heroBasePool.addBox(COPING_CONCRETE, 72.5, 0.24, 0.72, 7.6, quayTopLocalY + 0.11, -51.3);   // north quay edge
    heroBasePool.addBox(COPING_CONCRETE, 72.5, 0.24, 0.72, 7.6, quayTopLocalY + 0.11, 51.3);    // south quay edge

    const waterPlane = new THREE.Mesh(this.track(new THREE.PlaneGeometry(72, 104)), waterMoatMat);
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.set(6, 0.18, 0);
    root.add(waterPlane);

    // Narrow stone-walled Bonsecours Island strip sitting right in the middle of Bassin Bonsecours
    heroBasePool.addBox(ISLAND_STONE, 30, 1.9, 64, 0, 0.25, 0);
    heroBasePool.addBox(WOOD_DECK, 27, 0.22, 60, 0, 1.25, 0);
    // Light-concrete perimeter island coping curb
    heroBasePool.addBox(COPING_CONCRETE, 0.45, 0.18, 60.2, 13.45, 1.32, 0);
    heroBasePool.addBox(COPING_CONCRETE, 0.45, 0.18, 36.6, -13.45, 1.32, -11.7);
    heroBasePool.addBox(COPING_CONCRETE, 0.45, 0.18, 16.8, -13.45, 1.32, 21.6);
    heroBasePool.addBox(COPING_CONCRETE, 27.3, 0.18, 0.45, 0, 1.32, -29.95);
    heroBasePool.addBox(COPING_CONCRETE, 27.3, 0.18, 0.45, 0, 1.32, 29.95);

    // Walk-only arched pedestrian wooden footbridge deck connecting west shore (-X) to island
    heroBasePool.addBox(WOOD_DECK, 42, 0.45, 6.2, -34, 1.45, 10);

    // Modern 2-Level Dark-Slate & Glass Base Bistro / Ticketing Pavilion (matched to ref 1016871736248057.jpg!)
    const pavM = composeTransform(4.2, 1.36, 19.2);
    // Ground floor dark-slate structural mass & roof slab
    heroBasePool.addBox(DARK_SLATE, 15.6, 3.8, 9.2, 0, 1.9, 0, 0, 0, 0, pavM);
    heroBasePool.addBox(PAV_TRIM, 16.8, 0.42, 10.6, 0, 3.92, 0, 0, 0, 0, pavM);
    // Upper level cantilevered rooftop viewing terrace deck (wood planks on -X terrace side)
    heroBasePool.addBox(WOOD_DECK, 16.2, 0.14, 10.0, 0, 4.18, 0, 0, 0, 0, pavM);
    // Level 2 recessed dark-slate bistro box (+X half of roof deck)
    heroBasePool.addBox(DARK_SLATE, 9.6, 3.1, 7.6, 2.4, 5.72, -0.4, 0, 0, 0, pavM);
    heroBasePool.addBox(PAV_TRIM, 10.4, 0.36, 8.4, 2.4, 7.36, -0.4, 0, 0, 0, pavM);
    // Subtle landscaped island grass beds bordering the pavilion & tree planters
    heroBasePool.addBox(GRASS_BED, 6.4, 0.16, 10.5, -7.2, 1.38, 17.8);
    heroBasePool.addBox(GRASS_BED, 6.2, 0.16, 8.2, -7.8, 1.38, -22.5);

    // Twin white steel A-frame support legs + crimson concrete footings
    const legGeo = new THREE.CylinderGeometry(0.55, 0.95, 36.5, 10);
    for (const sx of [-4.6, 4.6]) {
      for (const side of [-1, 1]) {
        const lm = composeTransform(sx, this.wheelHubY * 0.5, side * 9.5 - 6, side * -0.44, 0, 0);
        heroWhitePool.addGeo(whiteSteelMat, legGeo, lm);
        heroBasePool.addBox(LEG_ACCENT, 2.6, 1.8, 3.2, sx, 1.8, side * 16.8 - 6);
      }
    }
    legGeo.dispose();

    // Glazed curtain-wall windows on BOTH stories of the dark-slate pavilion (1 dc!)
    const pavGlassPool = new GeoPool();
    pavGlassPool.addBox(this.pavGlassMat, 14.8, 2.85, 9.36, 0, 1.82, 0, 0, 0, 0, pavM);
    pavGlassPool.addBox(this.pavGlassMat, 15.76, 2.85, 7.8, 0, 1.82, 0, 0, 0, 0, pavM);
    pavGlassPool.addBox(this.pavGlassMat, 8.8, 2.35, 7.76, 2.4, 5.65, -0.4, 0, 0, 0, pavM);
    pavGlassPool.addBox(this.pavGlassMat, 9.76, 2.35, 6.6, 2.4, 5.65, -0.4, 0, 0, 0, pavM);

    // Flush always-visible base (3 dc: vMatte, whiteSteel A-frames, pavGlass)
    heroBasePool.flush(root, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    heroWhitePool.flush(root, (o) => this.track(o), { castShadow: true, receiveShadow: false });
    pavGlassPool.flush(root, (o) => this.track(o), { castShadow: false, receiveShadow: false });

    // --- 2. Distance-culled Bonsecours Island & Bassin Bonsecours micro-props (>600 m culled!) ---
    const microGroup = new THREE.Group();
    microGroup.name = 'la-grande-roue-micro';

    const steelPool = new GeoPool();
    const whiteTrimPool = new GeoPool();
    const lampPool = new GeoPool();
    const meshPanelParts: THREE.BufferGeometry[] = [];

    const addOpenRailRun = (
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      baseY: number,
      withWireMesh = false,
      targetPool: GeoPool = steelPool,
      targetMat: THREE.Material = railMat,
    ) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.8) return;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const yaw = Math.atan2(dx, dz);
      const runM = composeTransform(mx, baseY, mz, 0, yaw, 0);

      // Open tubular top, mid & bottom rails
      targetPool.addBox(targetMat, 0.075, 0.075, len, 0, 1.06, 0, 0, 0, 0, runM);
      targetPool.addBox(targetMat, 0.05, 0.05, len, 0, 0.60, 0, 0, 0, 0, runM);
      targetPool.addBox(targetMat, 0.055, 0.055, len, 0, 0.16, 0, 0, 0, 0, runM);

      // Vertical steel posts every ~3.2 m
      const posts = Math.max(2, Math.round(len / 3.2));
      for (let i = 0; i <= posts; i++) {
        const pz = -len * 0.5 + (i / posts) * len;
        targetPool.addBox(targetMat, 0.075, 1.10, 0.075, 0, 0.55, pz, 0, 0, 0, runM);
      }

      // Optional dark wire-mesh infill panel (for quay seawall edges matching Old Port ref!)
      if (withWireMesh) {
        const meshH = 0.88;
        const pGeo = new THREE.PlaneGeometry(len, meshH);
        const uv = pGeo.attributes.uv as THREE.BufferAttribute;
        const uRep = Math.max(1, len / 1.2);
        const vRep = meshH / 1.2;
        for (let u = 0; u < uv.count; u++) {
          uv.setXY(u, uv.getX(u) * uRep, uv.getY(u) * vRep);
        }
        pGeo.rotateY(Math.PI / 2);
        pGeo.applyMatrix4(composeTransform(mx, baseY + 0.61, mz, 0, yaw, 0));
        meshPanelParts.push(pGeo);
      }
    };

    // A. Continuous dark-steel tubular/mesh waterfront railing along Bassin Bonsecours seawall edges (flush on coping!)
    const quayRailBaseY = quayTopLocalY + 0.20;
    addOpenRailRun(-28.4, -53.2, -28.4, 6.6, quayRailBaseY, true);  // west quay north of footbridge
    addOpenRailRun(-28.4, 13.4, -28.4, 53.2, quayRailBaseY, true);  // west quay south of footbridge
    addOpenRailRun(-28.4, -51.3, 42.0, -51.3, quayRailBaseY, true); // north seawall
    addOpenRailRun(-28.4, 51.3, 42.0, 51.3, quayRailBaseY, true);   // south seawall

    // B. Bonsecours Island OPEN post-and-rail steel railings (replaces old solid black walls!)
    addOpenRailRun(13.4, -29.9, 13.4, 29.9, 1.36, false);   // east island edge
    addOpenRailRun(-13.4, -29.9, -13.4, 6.8, 1.36, false);  // west island edge north of bridge
    addOpenRailRun(-13.4, 13.2, -13.4, 29.9, 1.36, false);  // west island edge south of bridge
    addOpenRailRun(-13.4, -29.9, 13.4, -29.9, 1.36, false); // north island edge
    addOpenRailRun(-13.4, 29.9, 13.4, 29.9, 1.36, false);   // south island edge

    // C. Arched footbridge open post-and-rail fencing + bridge lamp posts & globes
    addOpenRailRun(-54.8, 7.05, -13.2, 7.05, 1.65, false);
    addOpenRailRun(-54.8, 12.95, -13.2, 12.95, 1.65, false);

    const bridgePostGeo = new THREE.CylinderGeometry(0.08, 0.10, 3.2, 6);
    const bridgeBulbGeo = new THREE.SphereGeometry(0.24, 8, 8);
    for (const rz of [7.05, 12.95]) {
      for (let p = -18; p <= 18; p += 6) {
        steelPool.addGeo(railMat, bridgePostGeo, composeTransform(-34 + p, 2.9, rz));
        lampPool.addGeo(this.lampGlowMat, bridgeBulbGeo, composeTransform(-34 + p, 4.6, rz));
      }
    }
    bridgePostGeo.dispose();
    bridgeBulbGeo.dispose();

    // Warm waterfront globe lamp posts ringing Bonsecours Island
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 4.0, 8);
    const globeGeo = new THREE.SphereGeometry(0.30, 8, 8);
    for (let i = -2; i <= 2; i++) {
      for (const sx of [-12.2, 12.2]) {
        steelPool.addGeo(railMat, poleGeo, composeTransform(sx, 3.2, i * 11.5));
        lampPool.addGeo(this.lampGlowMat, globeGeo, composeTransform(sx, 5.3, i * 11.5));
      }
    }
    poleGeo.dispose();
    globeGeo.dispose();

    // D. Pavilion architectural details: crisp dark-steel mullions, 2nd-floor open white terrace railing,
    //    and exterior steel access staircase climbing to the upper terrace (matched to ref!)
    for (let mx = -6.0; mx <= 6.0; mx += 3.0) {
      steelPool.addBox(railMat, 0.16, 3.0, 0.22, mx, 1.85, 4.68, 0, 0, 0, pavM);
      steelPool.addBox(railMat, 0.16, 3.0, 0.22, mx, 1.85, -4.68, 0, 0, 0, pavM);
    }
    // Crisp white steel upper terrace railings around the 2nd-level roof deck
    addOpenRailRun(4.2 - 7.9, 19.2 - 4.8, 4.2 - 7.9, 19.2 + 4.8, 1.36 + 4.24, false, whiteTrimPool, whiteSteelMat);
    addOpenRailRun(4.2 - 7.9, 19.2 + 4.8, 4.2 + 7.9, 19.2 + 4.8, 1.36 + 4.24, false, whiteTrimPool, whiteSteelMat);
    addOpenRailRun(4.2 - 7.9, 19.2 - 4.8, 4.2 - 2.4, 19.2 - 4.8, 1.36 + 4.24, false, whiteTrimPool, whiteSteelMat);
    // Exterior inclined terrace staircase on the -X west facade facing the island plaza
    const stairM = composeTransform(-8.4, 2.0, 2.2, 0.56, 0, 0).premultiply(pavM);
    steelPool.addBox(railMat, 1.8, 0.26, 6.2, 0, 0, 0, 0, 0, 0, stairM);
    whiteTrimPool.addBox(whiteSteelMat, 0.08, 0.95, 6.2, -0.85, 0.55, 0, 0, 0, 0, stairM);
    whiteTrimPool.addBox(whiteSteelMat, 0.08, 0.95, 6.2, 0.85, 0.55, 0, 0, 0, 0, stairM);

    // E. Solid 3D Sign Boxes (ZERO floating PlaneGeometry signs!) packed into 1 atlas draw call!
    const signAtlas = createPackedSignAtlasTex([
      { text: 'PASSERELLE PIÉTONNE · WALK ONLY', bg: '#0f2d4a', fg: '#ffffff', accent: '#ffd56a' },
      { text: 'LA GRANDE ROUE · BILLETS · BISTRO', bg: '#182230', fg: '#ffffff', accent: '#38bdf8' },
    ]);
    if (signAtlas) this.track(signAtlas);
    const signAtlasMat = this.track(
      new THREE.MeshStandardMaterial(
        signAtlas
          ? { map: signAtlas, roughness: 0.42, emissive: 0xffffff, emissiveMap: signAtlas, emissiveIntensity: 0.18 }
          : { color: 0x0f2d4a, roughness: 0.5 },
      ),
    );
    const signFaces: THREE.BufferGeometry[] = [];

    // 1. Footbridge portal solid 3D sign box w/ vertical portal support posts anchored to deck
    const pedSignM = composeTransform(-54.2, 4.25, 10, 0, -Math.PI / 2, 0);
    steelPool.addBox(railMat, 5.8, 1.12, 0.24, 0, 0, 0, 0, 0, 0, pedSignM);
    steelPool.addBox(railMat, 0.14, 3.0, 0.14, -2.85, -1.35, 0, 0, 0, 0, pedSignM);
    steelPool.addBox(railMat, 0.14, 3.0, 0.14, 2.85, -1.35, 0, 0, 0, 0, pedSignM);
    const pedFace = makeSignFacePairGeo(5.8, 1.12, 0.24);
    remapUvRow(pedFace, 0, 2);
    pedFace.applyMatrix4(pedSignM);
    signFaces.push(pedFace);

    // 2. Pavilion upper fascia solid 3D sign boxes (mounted cleanly on front & back parapet!)
    for (const [sz, yaw] of [[4.9, 0], [-4.9, Math.PI]] as const) {
      const psM = composeTransform(0, 4.82, sz, 0, yaw, 0).premultiply(pavM);
      steelPool.addBox(railMat, 11.4, 1.48, 0.34, 0, 0, 0, 0, 0, 0, psM);
      const pf = makeSignFacePairGeo(11.4, 1.48, 0.34);
      remapUvRow(pf, 1, 2);
      pf.applyMatrix4(psM);
      signFaces.push(pf);
    }

    // Flush microGroup static geometry (5 dc: steel, whiteTrim, lampGlobes, wireMesh, signAtlas)
    steelPool.flush(microGroup, (o) => this.track(o));
    whiteTrimPool.flush(microGroup, (o) => this.track(o));
    lampPool.flush(microGroup, (o) => this.track(o));
    if (meshPanelParts.length > 0) {
      const mGeo = this.track(mergeGeometries(meshPanelParts, true, false));
      microGroup.add(new THREE.Mesh(mGeo, wireMeshMat));
    }
    if (signFaces.length > 0) {
      const sfGeo = this.track(mergeGeometries(signFaces, true, false));
      microGroup.add(new THREE.Mesh(sfGeo, signAtlasMat));
    }

    // --- 3. Season-gated Bonsecours Island Trees ---
    // A. Winter-only 12 m illuminated Christmas tree (merged into 3 dc, hidden unless season === 'winter'!)
    const winterGroup = new THREE.Group();
    winterGroup.name = 'grande-roue-winter-tree';
    this.grandeRoueWinterGroup = winterGroup;
    const tx = -6.8;
    const ty = 1.35;
    const tz = 16.5;

    const treePool = new VColorPool();
    const goldBulbParts: THREE.BufferGeometry[] = [];
    const redBulbParts: THREE.BufferGeometry[] = [];

    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.65, 2.2, 8);
    trunkGeo.translate(tx, ty + 1.1, tz);
    treePool.addOwned(trunkGeo, 0x4a311e);

    const tiers = [
      { r: 4.3, h: 3.4, y: 3.4 },
      { r: 3.5, h: 3.0, y: 5.4 },
      { r: 2.7, h: 2.7, y: 7.2 },
      { r: 1.9, h: 2.3, y: 8.8 },
      { r: 1.15, h: 1.9, y: 10.2 },
    ];
    const bulbGeo = new THREE.SphereGeometry(0.18, 6, 6);
    for (let ti = 0; ti < tiers.length; ti++) {
      const t = tiers[ti];
      const cone = new THREE.ConeGeometry(t.r, t.h, 12);
      cone.translate(tx, ty + t.y, tz);
      treePool.addOwned(cone, 0x1a4d2b);

      const nBulbs = 12 - ti * 2;
      for (let bi = 0; bi < nBulbs; bi++) {
        const a = (bi / nBulbs) * Math.PI * 2 + ti * 0.5;
        const bx = tx + Math.cos(a) * (t.r * 0.86);
        const bz = tz + Math.sin(a) * (t.r * 0.86);
        const bClone = bulbGeo.clone();
        bClone.translate(bx, ty + t.y - t.h * 0.25, bz);
        if ((bi + ti) % 2 === 0) goldBulbParts.push(bClone);
        else redBulbParts.push(bClone);
      }
    }
    bulbGeo.dispose();

    const starGeo = new THREE.OctahedronGeometry(0.75, 0);
    starGeo.translate(tx, ty + 11.75, tz);
    goldBulbParts.push(starGeo);

    treePool.flush(winterGroup, vMatteMat, (o) => this.track(o), { castShadow: true });
    winterGroup.add(new THREE.Mesh(this.track(mergeGeometries(goldBulbParts, false, false)), this.xmasGoldMat));
    winterGroup.add(new THREE.Mesh(this.track(mergeGeometries(redBulbParts, false, false)), this.xmasRedMat));
    winterGroup.visible = false; // gated strictly to season === 'winter'
    microGroup.add(winterGroup);

    // B. Non-winter realistic deciduous island trees (2 InstancedMesh dc, matched to 1016871736248057.jpg!)
    const deciduousGroup = new THREE.Group();
    deciduousGroup.name = 'grande-roue-deciduous-trees';
    this.grandeRoueDeciduousGroup = deciduousGroup;
    if (this.realisticTrees) {
      const islandTrees: ReadonlyArray<{ lx: number; lz: number; scale: number; yaw: number }> = [
        { lx: -9.4, lz: 25.8, scale: 0.90, yaw: 0.5 },
        { lx: 9.6, lz: 25.2, scale: 0.84, yaw: 2.1 },
        { lx: -8.8, lz: -22.5, scale: 0.96, yaw: 1.4 },
        { lx: 8.6, lz: -23.5, scale: 0.88, yaw: 3.7 },
        { lx: 9.4, lz: 3.5, scale: 0.78, yaw: 4.8 },
        { lx: -9.6, lz: -14.0, scale: 0.78, yaw: 2.9 },
      ];
      const n = islandTrees.length;
      const trunkMesh = new THREE.InstancedMesh(this.realisticTrees.mapleTrunkGeo, this.realisticTrees.mapleTrunkMat, n);
      const canopyMesh = new THREE.InstancedMesh(
        this.realisticTrees.mapleCanopyGeo,
        this.realisticTrees.mapleCanopyMat,
        n,
      );
      trunkMesh.castShadow = true;
      canopyMesh.castShadow = true;
      const dummy = new THREE.Object3D();
      const rawColors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const tp = islandTrees[i];
        dummy.position.set(tp.lx, 1.36, tp.lz);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);
        canopyMesh.setMatrixAt(i, dummy.matrix);
        // Lush leafy summer/early-autumn park greens matching Bonsecours Island ref
        rawColors[i * 3] = 0.24 + (i % 3) * 0.04;
        rawColors[i * 3 + 1] = 0.49 + (i % 2) * 0.06;
        rawColors[i * 3 + 2] = 0.17 + (i % 2) * 0.02;
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      canopyMesh.instanceMatrix.needsUpdate = true;
      applyMapleInstanceTints(canopyMesh, rawColors);
      deciduousGroup.add(trunkMesh, canopyMesh);
    }
    microGroup.add(deciduousGroup);

    root.add(microGroup);
    this.microCullZones.push({ obj: microGroup, x: cx, z: cz });

    // --- 4. Rotating 60 m Wheel Hub (1 crisp white steel dc + 3 twilight-gated LED dc) ---
    const wheelRadius = this.wheelRadius;
    const hub = new THREE.Group();
    hub.position.set(0, this.wheelHubY, -6);
    this.wheelHub = hub;
    root.add(hub);

    const wheelSteelParts: THREE.BufferGeometry[] = [];
    const ledRimParts: THREE.BufferGeometry[] = [];
    const ledSpokeAParts: THREE.BufferGeometry[] = [];
    const ledSpokeBParts: THREE.BufferGeometry[] = [];

    // Central axle
    const axle = new THREE.CylinderGeometry(2.2, 2.2, 10.6, 16);
    axle.rotateZ(Math.PI / 2);
    wheelSteelParts.push(axle);

    // Twin concentric outer & inner rims + twilight rim LED accent tubes
    const outerRimTpl = new THREE.TorusGeometry(wheelRadius, 0.52, 10, 56);
    outerRimTpl.rotateY(Math.PI / 2);
    const innerRimTpl = new THREE.TorusGeometry(wheelRadius * 0.86, 0.28, 8, 56);
    innerRimTpl.rotateY(Math.PI / 2);
    const midRimTpl = new THREE.TorusGeometry(wheelRadius * 0.52, 0.16, 6, 48);
    midRimTpl.rotateY(Math.PI / 2);
    const ledRimTpl = new THREE.TorusGeometry(wheelRadius + 0.42, 0.22, 6, 56);
    ledRimTpl.rotateY(Math.PI / 2);
    const ledInnerRimTpl = new THREE.TorusGeometry(wheelRadius * 0.86, 0.16, 6, 56);
    ledInnerRimTpl.rotateY(Math.PI / 2);

    for (const sx of [-2.4, 2.4]) {
      const sign = sx < 0 ? -1 : 1;
      const oRim = outerRimTpl.clone();
      oRim.translate(sx, 0, 0);
      wheelSteelParts.push(oRim);

      const iRim = innerRimTpl.clone();
      iRim.translate(sx, 0, 0);
      wheelSteelParts.push(iRim);

      const mRim = midRimTpl.clone();
      mRim.translate(sx, 0, 0);
      wheelSteelParts.push(mRim);

      // Proud outer-face LED tubes cleanly clearing the white steel rim torus
      const lRim = ledRimTpl.clone();
      lRim.translate(sx + sign * 0.34, 0, 0);
      ledRimParts.push(lRim);

      const lInner = ledInnerRimTpl.clone();
      lInner.translate(sx + sign * 0.32, 0, 0);
      ledRimParts.push(lInner);
    }
    outerRimTpl.dispose();
    innerRimTpl.dispose();
    midRimTpl.dispose();
    ledRimTpl.dispose();
    ledInnerRimTpl.dispose();

    // ALL 84 radial spokes + 42 outer cross-trusses in CRISP WHITE STEEL (`whiteSteelMat`)!
    // Plus slim twilight-gated pastel LED accent strips mounted proud on outer spoke faces.
    const spokeTpl = new THREE.CylinderGeometry(0.11, 0.11, wheelRadius, 6);
    const crossBraceTpl = new THREE.CylinderGeometry(0.11, 0.11, 4.8, 5);
    crossBraceTpl.rotateZ(Math.PI / 2);
    const ledStripTpl = new THREE.CylinderGeometry(0.085, 0.085, wheelRadius * 0.86, 5);

    for (let i = 0; i < this.spokeCount; i++) {
      const ang = (i / this.spokeCount) * Math.PI * 2;
      const cy = Math.cos(ang) * wheelRadius;
      const czPos = Math.sin(ang) * wheelRadius;

      // Cross-truss connecting left & right rims at each gondola station
      const brace = crossBraceTpl.clone();
      brace.translate(0, cy * 0.86, czPos * 0.86);
      wheelSteelParts.push(brace);

      for (const sx of [-2.4, 2.4]) {
        const sign = sx < 0 ? -1 : 1;
        const spoke = spokeTpl.clone();
        spoke.rotateX(ang);
        spoke.translate(sx, cy * 0.5, czPos * 0.5);
        wheelSteelParts.push(spoke);

        // Subtle LED strip proud on outer face of spoke (hidden in daylight, glows only at golden/blue-hour/night)
        const ledSpoke = ledStripTpl.clone();
        ledSpoke.rotateX(ang);
        ledSpoke.translate(sx + sign * 0.22, cy * 0.52, czPos * 0.52);
        if (i % 2 === 0) ledSpokeAParts.push(ledSpoke);
        else ledSpokeBParts.push(ledSpoke);
      }
    }
    spokeTpl.dispose();
    crossBraceTpl.dispose();
    ledStripTpl.dispose();

    // 1 single draw call for the ENTIRE crisp white steel wheel skeleton!
    const wheelSteelMesh = new THREE.Mesh(
      this.track(mergeGeometries(wheelSteelParts, false, false)),
      whiteSteelMat,
    );
    wheelSteelMesh.name = 'grande-roue-white-steel-wheel';
    wheelSteelMesh.castShadow = true;
    hub.add(wheelSteelMesh);

    // Twilight-gated LED overlay group (visible = false in daylight -> 0 dc & 0 glow in day!)
    const ledGroup = new THREE.Group();
    ledGroup.name = 'grande-roue-twilight-leds';
    ledGroup.visible = false;
    ledGroup.add(new THREE.Mesh(this.track(mergeGeometries(ledRimParts, false, false)), this.wheelLedMatRim));
    ledGroup.add(new THREE.Mesh(this.track(mergeGeometries(ledSpokeAParts, false, false)), this.wheelLedMatA));
    ledGroup.add(new THREE.Mesh(this.track(mergeGeometries(ledSpokeBParts, false, false)), this.wheelLedMatB));
    this.wheelLedGroup = ledGroup;
    hub.add(ledGroup);

    // --- 5. 42 Upright Glass Gondolas (126 dc -> 2 InstancedMesh dc!) ---
    const hangerPart = new THREE.CylinderGeometry(0.08, 0.08, 1.2, 6);
    hangerPart.translate(0, -0.5, 0);
    const capPart = new THREE.BoxGeometry(2.4, 0.28, 1.9);
    capPart.translate(0, -0.7, 0);
    const floorPart = new THREE.BoxGeometry(2.3, 0.18, 1.8);
    floorPart.translate(0, -2.56, 0);
    const gondolaSteelGeo = this.track(mergeGeometries([hangerPart, capPart, floorPart], false, false));
    const gondolaGlassGeo = this.track(new THREE.BoxGeometry(2.2, 1.85, 1.7));
    gondolaGlassGeo.translate(0, -1.65, 0);

    const gSteelInst = new THREE.InstancedMesh(gondolaSteelGeo, whiteSteelMat, this.spokeCount);
    const gGlassInst = new THREE.InstancedMesh(gondolaGlassGeo, gondolaGlassMat, this.spokeCount);
    gSteelInst.name = 'grande-roue-gondola-frames';
    gGlassInst.name = 'grande-roue-gondola-cabins';
    this.gondolaSteelInst = gSteelInst;
    this.gondolaGlassInst = gGlassInst;
    this.updateGondolaTransforms(0);
    root.add(gSteelInst, gGlassInst);

    this.group.add(root);
  }

  private updateGondolaTransforms(wheelAngle: number): void {
    if (!this.gondolaSteelInst || !this.gondolaGlassInst) return;
    const sArr = this.gondolaSteelInst.instanceMatrix.array as Float32Array;
    const gArr = this.gondolaGlassInst.instanceMatrix.array as Float32Array;
    const R = this.wheelRadius;
    const hubY = this.wheelHubY;
    for (let i = 0; i < this.spokeCount; i++) {
      const theta = (i / this.spokeCount) * Math.PI * 2 + wheelAngle;
      const py = hubY + Math.cos(theta) * R;
      const pz = -6 + Math.sin(theta) * R;
      const off = i * 16;
      // Identity rotation (always upright!) + direct translation write
      sArr[off] = 1; sArr[off + 1] = 0; sArr[off + 2] = 0; sArr[off + 3] = 0;
      sArr[off + 4] = 0; sArr[off + 5] = 1; sArr[off + 6] = 0; sArr[off + 7] = 0;
      sArr[off + 8] = 0; sArr[off + 9] = 0; sArr[off + 10] = 1; sArr[off + 11] = 0;
      sArr[off + 12] = 0; sArr[off + 13] = py; sArr[off + 14] = pz; sArr[off + 15] = 1;

      gArr[off] = 1; gArr[off + 1] = 0; gArr[off + 2] = 0; gArr[off + 3] = 0;
      gArr[off + 4] = 0; gArr[off + 5] = 1; gArr[off + 6] = 0; gArr[off + 7] = 0;
      gArr[off + 8] = 0; gArr[off + 9] = 0; gArr[off + 10] = 1; gArr[off + 11] = 0;
      gArr[off + 12] = 0; gArr[off + 13] = py; gArr[off + 14] = pz; gArr[off + 15] = 1;
    }
    this.gondolaSteelInst.instanceMatrix.needsUpdate = true;
    this.gondolaGlassInst.instanceMatrix.needsUpdate = true;
  }

  // =========================================================================
  // 2. COMPLEXE DESJARDINS (merged into ~7 dc!)
  // =========================================================================
  private buildComplexeDesjardins(sampleGroundY: (x: number, z: number) => number): void {
    const cx = 265.3;
    const cz = -311.2;
    const gy = sampleGroundY(cx, cz);

    const vMatteMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
    );
    const mallGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc2e2f7,
        emissive: 0xffd18c,
        emissiveIntensity: 0.28,
        roughness: 0.14,
        metalness: 0.35,
      }),
    );
    const towerTex = createWindowRibbonTex('#948779', '#1e2c39', '#7b6f62', 16, 9, 0.52, 0.54);
    if (towerTex) this.track(towerTex);
    const towerMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(towerTex ? { map: towerTex } : {}),
        color: towerTex ? 0xffffff : 0x948779,
        roughness: 0.45,
        metalness: 0.22,
        envMapIntensity: 1.15,
      }),
    );
    this.atriumGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd9eefb,
        emissive: 0xffd088,
        emissiveIntensity: 0.28,
        roughness: 0.14,
        metalness: 0.32,
        transparent: true,
        opacity: 0.88,
      }),
    );

    const root = new THREE.Group();
    root.name = 'complexe-desjardins';

    const towerPool = new GeoPool();
    const glassPool = new GeoPool();
    const vPool = new VColorPool();

    const specs: ReadonlyArray<{ x: number; z: number; w: number; d: number; h: number }> = [
      { x: 276.1, z: -345.3, w: 31, d: 32, h: 108 }, // Tour Nord
      { x: 335.7, z: -286.3, w: 31, d: 32, h: 130 }, // Tour Est
      { x: 307.0, z: -207.0, w: 31, d: 32, h: 152 }, // Tour Sud
    ];

    let logoM: THREE.Matrix4 | null = null;
    for (const s of specs) {
      const baseY = sampleGroundY(s.x, s.z);
      const tm = composeTransform(s.x, baseY, s.z, 0, 1.0, 0);
      towerPool.addBox(towerMat, s.w, s.h, s.d, 0, s.h * 0.5, 0, 0, 0, 0, tm);

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          vPool.addBox(
            0xbcb0a0,
            2.6,
            s.h + 1.0,
            2.6,
            sx * (s.w * 0.5 - 0.55),
            s.h * 0.5,
            sz * (s.d * 0.5 - 0.55),
            0,
            Math.PI / 4,
            0,
            tm,
          );
        }
      }
      vPool.addBox(0x383d44, s.w + 0.9, 2.4, s.d + 0.9, 0, s.h + 1.2, 0, 0, 0, 0, tm);

      if (s.h >= 150) {
        logoM = composeTransform(0, s.h - 4.8, s.d * 0.5 + 0.25).premultiply(tm);
        vPool.addBox(0x0b5230, 5.6, 5.6, 0.35, 0, 0, 0, 0, 0, 0, logoM);
      }
    }

    // Shopping mall atrium podium
    const podM = composeTransform(cx + 8, gy, cz + 12, 0, 1.0, 0);
    vPool.addBox(0xa49483, 82, 16, 70, 0, 8, 0, 0, 0, 0, podM);
    glassPool.addBox(mallGlassMat, 83.2, 8.2, 71.2, 0, 6.2, 0, 0, 0, 0, podM);
    vPool.addBox(0x262d36, 84.4, 1.4, 72.4, 0, 10.6, 0, 0, 0, 0, podM);
    vPool.addBox(0xbcb0a0, 84.2, 2.2, 72.2, 0, 15.6, 0, 0, 0, 0, podM);

    for (let fx = -36; fx <= 36; fx += 9) {
      vPool.addBox(0xbcb0a0, 1.1, 14.5, 1.2, fx, 7.6, 35.8, 0, 0, 0, podM);
      vPool.addBox(0xbcb0a0, 1.1, 14.5, 1.2, fx, 7.6, -35.8, 0, 0, 0, podM);
    }
    for (let fz = -30; fz <= 30; fz += 10) {
      vPool.addBox(0xbcb0a0, 1.1, 14.5, 1.2, -41.8, 7.6, fz, 0, 0, 0, podM);
      vPool.addBox(0xbcb0a0, 1.1, 14.5, 1.2, 41.8, 7.6, fz, 0, 0, 0, podM);
    }

    glassPool.addBox(this.atriumGlowMat, 50, 9.5, 44, -6, 19.2, -4, 0.12, 0, 0, podM);
    vPool.addBox(0x262d36, 51.4, 1.0, 45.4, -6, 23.6, -4, 0.12, 0, 0, podM);

    // Flush skyline towers & podium (4 dc: towerMat, vMatte, mallGlass, atriumGlow)
    towerPool.flush(root, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    vPool.flush(root, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    glassPool.flush(root, (o) => this.track(o));

    // Tour Sud Desjardins logo face (1 dc)
    const logoTex = createDesjardinsLogoTex();
    if (logoTex && logoM) {
      this.track(logoTex);
      const logoFaceMat = this.track(new THREE.MeshBasicMaterial({ map: logoTex }));
      const lf = new THREE.PlaneGeometry(5.5, 5.5);
      lf.translate(0, 0, 0.20);
      lf.applyMatrix4(logoM);
      root.add(new THREE.Mesh(this.track(lf), logoFaceMat));
    }

    // Street-level signage & totems (culled > 600 m!)
    const desjMicro = new THREE.Group();
    desjMicro.name = 'complexe-desjardins-micro';
    const dMicroPool = new VColorPool();
    const signM = composeTransform(0, 15.8, 36.4).premultiply(podM);
    dMicroPool.addBox(0x1b2129, 26, 4.0, 0.42, 0, 0, 0, 0, 0, 0, signM);
    for (const tx of [-12, 0, 12]) {
      dMicroPool.addBox(0xf8fafc, 0.9, 5.2, 0.35, tx, 2.6, 39.2, 0, 0, 0, podM);
      dMicroPool.addBox(0xdc2626, 0.94, 0.8, 0.38, tx, 4.4, 39.2, 0, 0, 0, podM);
    }
    dMicroPool.flush(desjMicro, vMatteMat, (o) => this.track(o));

    const desjSignTex = createSignTex('COMPLEXE DESJARDINS · GALERIES', '#007a3d', '#ffffff', '#00e070', 512, 88);
    if (desjSignTex) {
      this.track(desjSignTex);
      const fMat = this.track(new THREE.MeshBasicMaterial({ map: desjSignTex }));
      desjMicro.add(new THREE.Mesh(this.track(makeSignFacePairGeo(26, 4.0, 0.42, signM)), fMat));
    }
    root.add(desjMicro);
    this.microCullZones.push({ obj: desjMicro, x: cx, z: cz });

    this.group.add(root);
  }

  // =========================================================================
  // 2b. RUE SAINTE-CATHERINE SHOWCASE (181 dc -> <= 13 dc!)
  //     - Esplanade Tranquille ice rink + 8 instanced skaters (2 dc!) + Pavillon + Marché
  //     - Place des Arts & Montreal Eaton Centre
  // =========================================================================
  private buildSainteCatherineShowcase(sampleGroundY: (x: number, z: number) => number): void {
    const showcase = new THREE.Group();
    showcase.name = 'sainte-catherine-showcase';

    const vMatteMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
    );
    const awningTex = createStripedAwningTex('#c81e2d', '#f9f5ee');
    if (awningTex) this.track(awningTex);
    const awningMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(awningTex ? { map: awningTex } : {}),
        color: awningTex ? 0xffffff : 0xc81e2d,
        roughness: 0.76,
      }),
    );
    this.marketGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff0cc,
        emissive: 0xffb858,
        emissiveIntensity: 0.75,
        roughness: 0.28,
      }),
    );
    this.rinkStringMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffe4a8 }));
    const iceMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xcbe8fa,
        emissive: 0x6cb8e8,
        emissiveIntensity: 0.14,
        roughness: 0.08,
        metalness: 0.18,
        envMapIntensity: 1.5,
      }),
    );

    // Packed 3-sign atlas for Esplanade Tranquille + Place des Arts + Eaton Centre -> 1 dc!
    const signAtlas = createPackedSignAtlasTex([
      { text: 'ESPLANADE TRANQUILLE', bg: '#2e1d12', fg: '#fff8eb', accent: '#38bdf8' },
      { text: 'PLACE DES ARTS', bg: '#111827', fg: '#ffffff', accent: '#ff3ea5' },
      { text: 'CENTRE EATON DE MONTRÉAL', bg: '#0f172a', fg: '#ffffff', accent: '#f59e0b' },
    ]);
    if (signAtlas) this.track(signAtlas);
    const signAtlasMat = this.track(
      new THREE.MeshBasicMaterial(signAtlas ? { map: signAtlas } : { color: 0x111827 }),
    );

    const ex = 115.0;
    const ez = -295.0;
    const egy = sampleGroundY(ex, ez);
    const espM = composeTransform(ex, egy, ez, 0, 0.98, 0);

    const pdx = 160.0;
    const pdz = -370.0;
    const pdgy = sampleGroundY(pdx, pdz);
    const pdaM = composeTransform(pdx, pdgy, pdz, 0, 0.98, 0);

    const ecx = -235.0;
    const ecz = 315.0;
    const ecgy = sampleGroundY(ecx, ecz);
    const eatonM = composeTransform(ecx, ecgy, ecz, 0, 0.98, 0);

    // --- A. Always-visible architectural volumes (Place des Arts, Eaton Centre, aprons) ---
    const bldgVPool = new VColorPool();
    // Esplanade & QDS plaza aprons
    bldgVPool.addBox(0x626973, 58, 4.0, 48, 0, -1.91, 0, 0, 0, 0, espM);
    const qdsX = 162.0;
    const qdsZ = -278.0;
    const qdsM = composeTransform(qdsX, sampleGroundY(qdsX, qdsZ), qdsZ, 0, 0.98, 0);
    bldgVPool.addBox(0x585f69, 72, 4.0, 68, 0, -1.94, 0, 0, 0, 0, qdsM);

    // Place des Arts limestone plinth, canopy, soffit, roof box, columns
    bldgVPool.addBox(0xcfc9bc, 58, 10, 32, 0, -3.6, 0, 0, 0, 0, pdaM);
    bldgVPool.addBox(0xcfc9bc, 58, 1.8, 34, 0, 15.2, 0, 0, 0, 0, pdaM);
    bldgVPool.addBox(0x8b5a34, 56, 0.5, 32, 0, 14.2, 0, 0, 0, 0, pdaM);
    bldgVPool.addBox(0xcfc9bc, 38, 6.2, 18, 0, 19.2, -2, 0, 0, 0, pdaM);
    for (let cxCol = -24; cxCol <= 24; cxCol += 8) {
      bldgVPool.addBox(0xcfc9bc, 0.95, 13.6, 0.95, cxCol, 7.6, 15.4, 0, 0, 0, pdaM);
    }

    // Eaton Centre base, dark corner atrium, steel cornice & canopy
    bldgVPool.addBox(0xcfc9bc, 44, 10, 28, 0, -3.8, 0, 0, 0, 0, eatonM);
    bldgVPool.addBox(0x1d3247, 14.5, 22.0, 14.5, -13.2, 11.4, 5.0, 0, 0, 0, eatonM);
    bldgVPool.addBox(0x222831, 43.2, 1.4, 27.2, 0, 24.8, 0, 0, 0, 0, eatonM);
    bldgVPool.addBox(0x222831, 22, 1.1, 6.5, -6, 6.2, 15.6, 0, 0, 0, eatonM);

    // Flush main building silhouette (3 dc: bldgVPool, PDA glass, Eaton textured wall)
    bldgVPool.flush(showcase, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    const pdaGlassGeo = new THREE.BoxGeometry(52, 13.5, 26);
    pdaGlassGeo.applyMatrix4(composeTransform(0, 7.8, 0).premultiply(pdaM));
    showcase.add(new THREE.Mesh(this.track(pdaGlassGeo), this.atriumGlowMat!));

    const eatonTex = createWindowRibbonTex('#b8b0a4', '#1d3247', '#e6ebf0', 8, 12, 0.72, 0.64);
    if (eatonTex) this.track(eatonTex);
    const eatonWallMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(eatonTex ? { map: eatonTex } : {}),
        color: eatonTex ? 0xffffff : 0xb8b0a4,
        roughness: 0.34,
        metalness: 0.32,
      }),
    );
    const eatonBodyGeo = new THREE.BoxGeometry(42, 24, 26);
    eatonBodyGeo.applyMatrix4(composeTransform(0, 12.2, 0).premultiply(eatonM));
    const eatonMesh = new THREE.Mesh(this.track(eatonBodyGeo), eatonWallMat);
    eatonMesh.castShadow = true;
    eatonMesh.receiveShadow = true;
    showcase.add(eatonMesh);

    // --- B. Distance-culled Esplanade Rink, Skaters, Chalets & Signs (9 dc, culled > 600 m!) ---
    const espMicro = new THREE.Group();
    espMicro.name = 'esplanade-tranquille-micro';
    espMicro.position.set(ex, egy, ez);
    espMicro.rotation.y = 0.98;
    this.esplanadeMicroGroup = espMicro;

    const invEspM = espM.clone().invert();
    const microVPool = new VColorPool();
    const glowPool = new GeoPool();
    const awningPool = new GeoPool();
    const bulbParts: THREE.BufferGeometry[] = [];
    const goldParts: THREE.BufferGeometry[] = [];
    const redParts: THREE.BufferGeometry[] = [];
    const signParts: THREE.BufferGeometry[] = [];

    // Ice rink surface (1 dc)
    const ice = new THREE.Mesh(this.track(new THREE.BoxGeometry(28, 0.24, 18)), iceMat);
    ice.position.set(-6, 0.42, -2);
    ice.receiveShadow = true;
    espMicro.add(ice);

    // White dasher boards, red rail, blue kickplate
    const rinkSides: ReadonlyArray<{ w: number; d: number; x: number; z: number }> = [
      { w: 28.6, d: 0.35, x: -6, z: -11.1 },
      { w: 28.6, d: 0.35, x: -6, z: 7.1 },
      { w: 0.35, d: 18.2, x: -20.1, z: -2 },
      { w: 0.35, d: 18.2, x: 8.1, z: -2 },
    ];
    for (const s of rinkSides) {
      microVPool.addBox(0xf4f6f8, s.w, 1.05, s.d, s.x, 0.90, s.z);
      microVPool.addBox(0xd92d38, s.w + 0.08, 0.14, s.d + 0.08, s.x, 1.46, s.z);
      microVPool.addBox(0x1d4ed8, s.w + 0.06, 0.20, s.d + 0.06, s.x, 0.46, s.z);
    }

    // Corner light masts & overhead catenary string lights
    const mastGeo = new THREE.CylinderGeometry(0.11, 0.15, 7.6, 8);
    const bulbGeo = new THREE.SphereGeometry(0.15, 6, 6);
    for (const [mx, mz] of [[-19.6, -10.6], [7.6, -10.6], [7.6, 6.6], [-19.6, 6.6]] as const) {
      microVPool.add(mastGeo, 0x222831, composeTransform(mx, 3.8, mz));
    }
    mastGeo.dispose();

    const wireSpans: ReadonlyArray<[number, number, number, number]> = [
      [-19.6, -10.6, 7.6, 6.6],
      [-19.6, 6.6, 7.6, -10.6],
      [-19.6, -2.0, 7.6, -2.0],
    ];
    for (const [ax, az, bx, bz] of wireSpans) {
      const len = Math.hypot(bx - ax, bz - az);
      microVPool.addBox(0x222831, len, 0.05, 0.05, (ax + bx) * 0.5, 6.9, (az + bz) * 0.5, 0, -Math.atan2(bz - az, bx - ax), 0);
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        const sag = Math.sin(t * Math.PI) * 0.72;
        const b = bulbGeo.clone();
        b.translate(ax + (bx - ax) * t, 6.82 - sag, az + (bz - az) * t);
        bulbParts.push(b);
      }
    }
    bulbGeo.dispose();

    // Pavillon Esplanade Tranquille timber & glass chalet
    const pavM = composeTransform(17.5, 0.2, -3.5);
    glowPool.addBox(this.marketGlowMat, 10.5, 6.2, 16.5, 0, 3.1, 0, 0, 0, 0, pavM);
    microVPool.addBox(0x8b5a34, 11.4, 0.9, 17.6, 0, 6.5, 0, 0, 0, 0, pavM);
    microVPool.addBox(0x5c3a21, 13.2, 0.85, 19.6, 0, 7.2, 0, 0, 0, 0, pavM);
    for (let fz = -7.5; fz <= 7.5; fz += 2.5) {
      microVPool.addBox(0x8b5a34, 0.35, 6.4, 0.45, -5.45, 3.2, fz, 0, 0, 0, pavM);
    }

    // 8 Grand Marché de Noël timber chalets
    const roofTpl = new THREE.ConeGeometry(2.85, 2.15, 4);
    roofTpl.rotateY(Math.PI / 4);
    for (let i = 0; i < 8; i++) {
      const row = i < 4 ? 0 : 1;
      const col = i % 4;
      const cm = composeTransform(-18 + col * 7.2, 0.2, 12.2 + row * 6.4);
      microVPool.addBox(0x8b5a34, 3.4, 2.3, 2.8, 0, 1.15, 0, 0, 0, 0, cm);
      glowPool.addBox(this.marketGlowMat, 2.3, 1.25, 0.2, 0, 1.32, -1.42, 0, 0, 0, cm);
      microVPool.add(roofTpl, 0x5c3a21, composeTransform(0, 3.25, 0).premultiply(cm));
      awningPool.addBox(awningMat, 3.1, 0.14, 1.25, 0, 2.15, -1.85, 0.42, 0, 0, cm);
      microVPool.addBox(0x1e5631, 3.55, 0.24, 0.26, 0, 2.35, -1.48, 0, 0, 0, cm);
    }
    roofTpl.dispose();

    // Esplanade Christmas tree (merged into microVPool + gold/red bulbs!)
    const treeX = 12.0;
    const treeZ = 14.5;
    const tTrunk = new THREE.CylinderGeometry(0.32, 0.44, 2.0, 8);
    tTrunk.translate(treeX, 1.2, treeZ);
    microVPool.addOwned(tTrunk, 0x5c3a21);
    for (const [rad, th, ty] of [[3.2, 3.8, 3.2], [2.5, 3.4, 5.4], [1.8, 3.0, 7.4], [1.05, 2.4, 9.2]] as const) {
      const cone = new THREE.ConeGeometry(rad, th, 10);
      cone.translate(treeX, ty, treeZ);
      microVPool.addOwned(cone, 0x1e5631);
    }
    const orbTpl = new THREE.SphereGeometry(0.18, 6, 6);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const h = 2.6 + (k % 4) * 1.9;
      const r = 2.8 - (k % 4) * 0.62;
      const o = orbTpl.clone();
      o.translate(treeX + Math.cos(a) * r, h, treeZ + Math.sin(a) * r);
      if (k % 2 === 0) goldParts.push(o);
      else redParts.push(o);
    }
    orbTpl.dispose();
    const star = new THREE.OctahedronGeometry(0.68, 0);
    star.translate(treeX, 10.85, treeZ);
    goldParts.push(star);

    // 3 solid 3D signs (Esplanade, PDA, Eaton) baked into espMicro frame (1 atlas dc!)
    const addPackedSign = (w: number, h: number, rowIdx: number, localInEspM: THREE.Matrix4) => {
      microVPool.addBox(0x192028, w, h, 0.44, 0, 0, 0, 0, 0, 0, localInEspM);
      const face = makeSignFacePairGeo(w, h, 0.44);
      remapUvRow(face, rowIdx, 3);
      face.applyMatrix4(localInEspM);
      signParts.push(face);
    };
    addPackedSign(11.2, 1.45, 0, composeTransform(-5.8, 6.9, 0, 0, -Math.PI / 2, 0).premultiply(pavM));
    addPackedSign(24, 3.2, 1, composeTransform(0, 15.6, 17.3).premultiply(pdaM).premultiply(invEspM));
    addPackedSign(16.5, 2.5, 2, composeTransform(-10.5, 7.6, 18.9).premultiply(eatonM).premultiply(invEspM));

    // Flush merged static rink/chalet/sign geometry (7 dc: microVPool, marketGlow, awning, rinkString, gold, red, signAtlas)
    microVPool.flush(espMicro, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    glowPool.flush(espMicro, (o) => this.track(o));
    awningPool.flush(espMicro, (o) => this.track(o));
    espMicro.add(new THREE.Mesh(this.track(mergeGeometries(bulbParts, false, false)), this.rinkStringMat));
    espMicro.add(new THREE.Mesh(this.track(mergeGeometries(goldParts, false, false)), this.xmasGoldMat!));
    espMicro.add(new THREE.Mesh(this.track(mergeGeometries(redParts, false, false)), this.xmasRedMat!));
    espMicro.add(new THREE.Mesh(this.track(mergeGeometries(signParts, true, false)), signAtlasMat));

    // 8 animated skaters -> 2 InstancedMeshes (body+head+toque & 16 animated legs)! (40 dc -> 2 dc!)
    const coatColors = [0xdc2626, 0x0284c7, 0x16a34a, 0x7c3aed, 0xf59e0b, 0xec4899, 0x0f766e, 0xea580c];
    const bodyParts: THREE.BufferGeometry[] = [];
    const torsoP = new THREE.CapsuleGeometry(0.24, 0.52, 4, 8);
    torsoP.translate(0, 1.02, 0);
    paintVertexColor(torsoP, 0xffffff); // tinted per instance by coat color!
    bodyParts.push(torsoP);
    const headP = new THREE.SphereGeometry(0.18, 8, 8);
    headP.translate(0, 1.56, 0);
    paintVertexColor(headP, 0xf0c29e);
    bodyParts.push(headP);
    const toqueP = new THREE.ConeGeometry(0.19, 0.22, 8);
    toqueP.translate(0, 1.72, 0);
    paintVertexColor(toqueP, 0xe2e8f0);
    bodyParts.push(toqueP);

    const skaterBodyGeo = this.track(mergeGeometries(bodyParts, false, true));
    const skaterBodyMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
    );
    const skaterLegGeo = this.track(new THREE.BoxGeometry(0.14, 0.62, 0.16));
    const skaterLegMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }));

    this.skaterBodyInst = new THREE.InstancedMesh(skaterBodyGeo, skaterBodyMat, 8);
    this.skaterBodyInst.castShadow = true;
    this.skaterLegInst = new THREE.InstancedMesh(skaterLegGeo, skaterLegMat, 16);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < 8; i++) {
      this.skaterBodyInst.setColorAt(i, tmpCol.setHex(coatColors[i]));
      this.skaterSpecs.push({
        phase: (i / 8) * Math.PI * 2,
        speed: 0.34 + (i % 3) * 0.06,
        ampX: 8.6 + (i % 2) * 2.2,
        ampZ: 4.8 + ((i + 1) % 2) * 1.4,
      });
    }
    if (this.skaterBodyInst.instanceColor) this.skaterBodyInst.instanceColor.needsUpdate = true;
    espMicro.add(this.skaterBodyInst, this.skaterLegInst);
    this.updateSkaters(0);

    showcase.add(espMicro);
    this.microCullZones.push({ obj: espMicro, x: ex, z: ez });
    this.group.add(showcase);
  }

  private updateSkaters(timeSec: number): void {
    if (!this.skaterBodyInst || !this.skaterLegInst) return;
    const d = this.skaterDummy;
    for (let i = 0; i < this.skaterSpecs.length; i++) {
      const sk = this.skaterSpecs[i];
      const t = timeSec * sk.speed + sk.phase;
      const x = -6 + Math.sin(t) * sk.ampX;
      const z = -2 + Math.sin(t * 2) * sk.ampZ * 0.6;
      const dx = Math.cos(t) * sk.ampX * sk.speed;
      const dz = Math.cos(t * 2) * 2 * sk.ampZ * 0.6 * sk.speed;
      const yaw = Math.atan2(dx, dz);

      d.position.set(x, 0.52, z);
      d.rotation.set(0, yaw, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.skaterBodyInst.setMatrixAt(i, d.matrix);

      const stride = Math.sin(t * 5.2 + i) * 0.42;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      // Left leg
      d.position.set(x - 0.11 * cosY, 0.94, z + 0.11 * sinY);
      d.rotation.set(stride, yaw, 0, 'YXZ');
      d.updateMatrix();
      this.skaterLegInst.setMatrixAt(i * 2, d.matrix);
      // Right leg
      d.position.set(x + 0.11 * cosY, 0.94, z - 0.11 * sinY);
      d.rotation.set(-stride, yaw, 0, 'YXZ');
      d.updateMatrix();
      this.skaterLegInst.setMatrixAt(i * 2 + 1, d.matrix);
    }
    this.skaterBodyInst.instanceMatrix.needsUpdate = true;
    this.skaterLegInst.instanceMatrix.needsUpdate = true;
  }

  // =========================================================================
  // 3. McGILL UNIVERSITY (Roddick Gates + Campus Drive + Arts Building -> ~10 dc!)
  // =========================================================================
  private buildMcGillCampus(sampleGroundY: (x: number, z: number) => number): void {
    const vStoneMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.80, metalness: 0.08 }),
    );
    const vMetalMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.40, metalness: 0.72 }),
    );
    const winTex = createGreystoneWindowTex();
    if (winTex) this.track(winTex);
    const artsWallMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(winTex ? { map: winTex } : {}),
        color: winTex ? 0xffffff : 0xb8b4ab,
        roughness: 0.82,
      }),
    );

    const root = new THREE.Group();
    root.name = 'mcgill-university';

    const LIMESTONE = 0xc5bfb3;
    const STONE_TRIM = 0xd6d0c4;
    const IRON = 0x1b1f24;
    const BRONZE = 0x8f6b36;

    // --- A. Always-visible Neoclassical McGill Arts Building (2 dc: vStone + artsWall) ---
    const ax = -757.0;
    const az = -21.0;
    const agy = sampleGroundY(ax, az);
    const artsM = composeTransform(ax, agy, az, 0, 0.96, 0);

    const artsWallPool = new GeoPool();
    const artsVPool = new VColorPool();

    // Left & right 2-story greystone wings + roofs + balustrades
    for (const sx of [-22, 22]) {
      artsWallPool.addBox(artsWallMat, 24, 12.5, 19, sx, 6.25, -1.5, 0, 0, 0, artsM);
      artsVPool.addBox(0x3b434c, 24.8, 1.2, 19.8, sx, 13.0, -1.5, 0, 0, 0, artsM);
      artsVPool.addBox(STONE_TRIM, 24.2, 1.15, 0.55, sx, 13.8, 8.0, 0, 0, 0, artsM);
    }
    // Central pavilion & foundation skirt
    artsVPool.addBox(LIMESTONE, 72, 4.0, 26, 0, -1.6, -0.5, 0, 0, 0, artsM);
    artsWallPool.addBox(artsWallMat, 22, 17.2, 23, 0, 8.6, 0, 0, 0, 0, artsM);
    artsVPool.addBox(0x3b434c, 23.2, 1.4, 24.2, 0, 17.6, 0, 0, 0, 0, artsM);

    // Triangular classical pediment
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-11.4, 0);
    pedShape.lineTo(11.4, 0);
    pedShape.lineTo(0, 4.8);
    pedShape.closePath();
    const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 3.8, bevelEnabled: false });
    pedGeo.translate(0, 17.2, 9.6);
    artsVPool.addOwned(pedGeo, STONE_TRIM, artsM);

    // 4-column classical portico & entrance steps
    const pColTpl = new THREE.CylinderGeometry(0.46, 0.56, 8.2, 12);
    for (const cxCol of [-6.0, -2.0, 2.0, 6.0]) {
      artsVPool.add(pColTpl, LIMESTONE, composeTransform(cxCol, 5.1, 13.8).premultiply(artsM));
      artsVPool.addBox(STONE_TRIM, 1.28, 0.34, 1.28, cxCol, 9.3, 13.8, 0, 0, 0, artsM);
    }
    pColTpl.dispose();
    artsVPool.addBox(STONE_TRIM, 15.6, 1.4, 5.2, 0, 10.1, 12.6, 0, 0, 0, artsM);
    artsVPool.addBox(LIMESTONE, 14.8, 0.6, 6.0, 0, 0.3, 15.0, 0, 0, 0, artsM);
    artsVPool.addBox(STONE_TRIM, 14.2, 0.6, 4.6, 0, 0.9, 14.3, 0, 0, 0, artsM);

    // Twin spruces & circular floral garden bed
    const spruceTpl = new THREE.ConeGeometry(3.2, 11.5, 10);
    for (const sx of [-13.5, 13.5]) {
      artsVPool.add(spruceTpl, 0x1d4d2c, composeTransform(sx, 6.2, 13.2).premultiply(artsM));
    }
    spruceTpl.dispose();
    const flowerRing = new THREE.CylinderGeometry(4.2, 4.4, 0.55, 16);
    artsVPool.addOwned(flowerRing, 0xd93850, composeTransform(0, 0.28, 22.5).premultiply(artsM));

    // Octagonal cupola + weathered verdigris copper dome + McGill red flag
    artsVPool.addBox(LIMESTONE, 7.2, 4.2, 7.2, 0, 20.8, 0, 0, 0, 0, artsM);
    artsVPool.addOwned(new THREE.CylinderGeometry(3.4, 3.6, 5.2, 8), 0x4b4640, composeTransform(0, 25.0, 0).premultiply(artsM));
    artsVPool.addOwned(
      new THREE.SphereGeometry(3.5, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      0x4b7f6e,
      composeTransform(0, 27.6, 0).premultiply(artsM),
    );
    artsVPool.addOwned(new THREE.CylinderGeometry(0.11, 0.11, 6.8, 6), LIMESTONE, composeTransform(0, 33.4, 0).premultiply(artsM));
    artsVPool.addBox(0xed1b2f, 3.2, 1.8, 0.08, 1.6, 35.8, 0, 0, 0, 0, artsM);

    artsWallPool.flush(root, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    artsVPool.flush(root, vStoneMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    // --- B. Distance-culled Roddick Gates, Campus Drive, Sugar Maples, Hot Dog Cart & Frisbee ---
    const microGroup = new THREE.Group();
    microGroup.name = 'mcgill-micro';
    this.mcgillMicroGroup = microGroup;

    const gx = -537.3;
    const gz = 123.5;
    const ggy = sampleGroundY(gx, gz);
    const gateRotY = 0.96;
    const gatesM = composeTransform(gx, ggy, gz, 0, gateRotY, 0);

    const toWorldXZ = (lx: number, lz: number): [number, number] => {
      const c = Math.cos(gateRotY);
      const s = Math.sin(gateRotY);
      return [gx + lx * c + lz * s, gz - lx * s + lz * c];
    };

    const gateStonePool = new VColorPool();
    const gateMetalPool = new VColorPool();
    const clockFaceParts: THREE.BufferGeometry[] = [];
    const friezeFaceParts: THREE.BufferGeometry[] = [];

    const colShaftTpl = new THREE.CylinderGeometry(0.38, 0.45, 5.4, 12);
    const colCapTpl = new THREE.CylinderGeometry(0.56, 0.40, 0.28, 12);
    const finialTpl = new THREE.SphereGeometry(0.45, 10, 10);
    const picketTpl = new THREE.CylinderGeometry(0.04, 0.04, 4.1, 6);

    const curveRadius = 15.5;
    const wingCurveAmp = 8.5;
    const treePlacements: Array<{ wx: number; wz: number; scale: number; yaw: number }> = [];

    for (const side of [-1, 1]) {
      const plinthCurve: Array<[number, number]> = [];
      const arcSegs = 8;
      for (let i = 0; i <= arcSegs; i++) {
        const a = 0.28 + (i / arcSegs) * 0.92;
        const wx = side * (6.2 + (1 - Math.cos(a - 0.28)) * curveRadius * 1.65);
        const wz = Math.sin(a - 0.28) * wingCurveAmp;
        plinthCurve.push([wx, wz]);
      }
      for (let i = 0; i < arcSegs; i++) {
        const [x0, z0] = plinthCurve[i];
        const [x1, z1] = plinthCurve[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0) + 0.18;
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        const yaw = -Math.atan2(z1 - z0, x1 - x0);
        gateStonePool.addBox(LIMESTONE, len, 0.95, 1.35, mx, 0.47, mz, 0, yaw, 0, gatesM);
        gateStonePool.addBox(STONE_TRIM, len, 1.05, 1.55, mx, 6.75, mz, 0, yaw, 0, gatesM);
        gateStonePool.addBox(LIMESTONE, len + 0.1, 0.34, 1.92, mx, 7.42, mz, 0, yaw, 0, gatesM);

        // Preserve exact world-space wing segment collider!
        const [cwx, cwz] = toWorldXZ(mx, mz);
        this.roddickGatesColliders.push(
          this.makeOrientedBoxCollider(cwx, cwz, len * 0.5, 0.85, gateRotY + yaw),
        );
      }

      // 5 fluted Doric columns per wing
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const a = 0.28 + t * 0.92;
        const wx = side * (6.2 + (1 - Math.cos(a - 0.28)) * curveRadius * 1.65);
        const wz = Math.sin(a - 0.28) * wingCurveAmp;
        gateStonePool.addBox(STONE_TRIM, 1.12, 0.34, 1.12, wx, 1.12, wz, 0, 0, 0, gatesM);
        gateStonePool.add(colShaftTpl, LIMESTONE, composeTransform(wx, 3.85, wz).premultiply(gatesM));
        gateStonePool.add(colCapTpl, STONE_TRIM, composeTransform(wx, 6.08, wz).premultiply(gatesM));
        gateStonePool.addBox(STONE_TRIM, 1.18, 0.24, 1.18, wx, 6.26, wz, 0, 0, 0, gatesM);
      }

      // Gate piers + bronze finials + 3D front/back clocks
      const [px, pz] = [side * 5.2, 0];
      gateStonePool.addBox(LIMESTONE, 2.6, 9.6, 2.6, px, 4.8, pz, 0, 0, 0, gatesM);
      gateStonePool.addBox(STONE_TRIM, 3.2, 1.2, 3.2, px, 0.6, pz, 0, 0, 0, gatesM);
      gateStonePool.addBox(STONE_TRIM, 3.3, 0.8, 3.3, px, 9.8, pz, 0, 0, 0, gatesM);
      gateMetalPool.add(finialTpl, BRONZE, composeTransform(px, 10.65, pz).premultiply(gatesM));

      for (const czOff of [1.36, -1.36]) {
        const rim = new THREE.CylinderGeometry(0.92, 0.92, 0.14, 16);
        rim.rotateX(Math.PI / 2);
        gateMetalPool.addOwned(rim, BRONZE, composeTransform(px, 7.6, pz + czOff).premultiply(gatesM));
        const dial = new THREE.CircleGeometry(0.84, 16);
        if (czOff < 0) dial.rotateY(Math.PI);
        dial.applyMatrix4(composeTransform(px, 7.6, pz + czOff + (czOff > 0 ? 0.08 : -0.08)).premultiply(gatesM));
        clockFaceParts.push(dial);
      }

      const [pwx, pwz] = toWorldXZ(px, pz);
      this.roddickGatesColliders.push(this.makeOrientedBoxCollider(pwx, pwz, 1.65, 1.65, gateRotY));

      // Solid carved McGILL UNIVERSITY frieze plaque
      const midIdx = Math.floor(arcSegs * 0.5);
      const [fx, fz] = plinthCurve[midIdx];
      const [fx0, fz0] = plinthCurve[midIdx - 1];
      const [fx1, fz1] = plinthCurve[midIdx + 1];
      const fYaw = -Math.atan2(fz1 - fz0, fx1 - fx0);
      const fM = composeTransform(fx, 6.8, fz + 0.92, 0, fYaw, 0).premultiply(gatesM);
      gateStonePool.addBox(STONE_TRIM, 5.6, 0.78, 0.24, 0, 0, 0, 0, 0, 0, fM);
      friezeFaceParts.push(makeSignFacePairGeo(5.6, 0.78, 0.24, fM));

      // Open wrought-iron picket gates swung back against piers
      const leafM = composeTransform(side * 3.6, 0, 0, 0, side * 1.3, 0).premultiply(gatesM);
      for (let b = 0; b <= 6; b++) {
        gateMetalPool.add(picketTpl, IRON, composeTransform(side * (0.18 + b * 0.42), 2.25, 0).premultiply(leafM));
      }
      gateMetalPool.addBox(BRONZE, 2.75, 0.12, 0.1, side * 1.44, 4.1, 0, 0, 0, 0, leafM);
      gateMetalPool.addBox(IRON, 2.75, 0.12, 0.1, side * 1.44, 2.2, 0, 0, 0, 0, leafM);
      gateMetalPool.addBox(IRON, 2.75, 0.12, 0.1, side * 1.44, 0.55, 0, 0, 0, 0, leafM);

      for (let ti = 0; ti < 2; ti++) {
        const lx = side * (22.0 + ti * 6.5);
        const lz = -3.0 - ti * 7.5;
        const [twx, twz] = toWorldXZ(lx, lz);
        treePlacements.push({
          wx: twx,
          wz: twz,
          scale: 1.05 + ti * 0.18,
          yaw: (side > 0 ? 1.1 : -0.7) + ti * 1.9,
        });
      }
    }
    colShaftTpl.dispose();
    colCapTpl.dispose();
    finialTpl.dispose();
    picketTpl.dispose();

    // Hot Dog Cart parked beside McGill approach road (merged into gateStonePool/gateMetalPool + 1 sign dc!)
    const cartM = composeTransform(-566.0, sampleGroundY(-566.0, 94.0), 94.0, 0, 0.96, 0);
    gateMetalPool.addBox(0xcbd5e1, 2.1, 1.05, 1.0, 0, 0.72, 0, 0, 0, 0, cartM);
    const cWheel = new THREE.CylinderGeometry(0.26, 0.26, 0.1, 10);
    cWheel.rotateZ(Math.PI / 2);
    for (const wz of [-0.35, 0.35]) {
      gateStonePool.add(cWheel, 0x1c2026, composeTransform(-1.12, 0.28, wz).premultiply(cartM));
    }
    cWheel.dispose();
    gateMetalPool.addOwned(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), 0xcbd5e1, composeTransform(0, 1.9, 0).premultiply(cartM));
    gateStonePool.addOwned(new THREE.ConeGeometry(1.75, 0.72, 8), 0xe63946, composeTransform(0, 3.05, 0).premultiply(cartM));

    gateStonePool.flush(microGroup, vStoneMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    gateMetalPool.flush(microGroup, vMetalMat, (o) => this.track(o), { castShadow: true });

    const clockTex = createClockFaceTex();
    if (clockTex && clockFaceParts.length > 0) {
      this.track(clockTex);
      microGroup.add(
        new THREE.Mesh(
          this.track(mergeGeometries(clockFaceParts, true, false)),
          this.track(new THREE.MeshBasicMaterial({ map: clockTex })),
        ),
      );
    }
    const friezeTex = createLimestoneFriezeTex('McGILL UNIVERSITY');
    if (friezeTex && friezeFaceParts.length > 0) {
      this.track(friezeTex);
      microGroup.add(
        new THREE.Mesh(
          this.track(mergeGeometries(friezeFaceParts, true, false)),
          this.track(new THREE.MeshStandardMaterial({ map: friezeTex, roughness: 0.8 })),
        ),
      );
    }
    const hdSign = createSignTex('HOT-DOGS · STEAMÉ', '#ffd166', '#9b1c1c', '#e63946', 256, 72);
    if (hdSign) {
      this.track(hdSign);
      const hdGeo = new THREE.PlaneGeometry(1.9, 0.55);
      hdGeo.applyMatrix4(composeTransform(0, 0.85, 0.52).premultiply(cartM));
      microGroup.add(new THREE.Mesh(this.track(hdGeo), this.track(new THREE.MeshBasicMaterial({ map: hdSign }))));
    }

    // Realistic Sugar Maple trees flanking Roddick Gates (reusing shared RealisticTreeAssets -> 2 dc)
    if (treePlacements.length > 0 && this.realisticTrees) {
      const trees = this.realisticTrees;
      const n = treePlacements.length;
      const trunkMesh = new THREE.InstancedMesh(trees.mapleTrunkGeo, trees.mapleTrunkMat, n);
      const canopyMesh = new THREE.InstancedMesh(trees.mapleCanopyGeo, trees.mapleCanopyMat, n);
      trunkMesh.name = 'mcgill-gate-tree-trunks';
      canopyMesh.name = 'mcgill-gate-tree-canopies';
      trunkMesh.castShadow = true;
      canopyMesh.castShadow = true;
      const dummy = new THREE.Object3D();
      const rawColors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const tp = treePlacements[i];
        dummy.position.set(tp.wx, sampleGroundY(tp.wx, tp.wz), tp.wz);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);
        canopyMesh.setMatrixAt(i, dummy.matrix);
        if (i === 1) {
          rawColors[i * 3] = 0.66;
          rawColors[i * 3 + 1] = 0.48;
          rawColors[i * 3 + 2] = 0.27;
        } else {
          rawColors[i * 3] = 0.25 + (i % 3) * 0.04;
          rawColors[i * 3 + 1] = 0.48 + (i % 2) * 0.06;
          rawColors[i * 3 + 2] = 0.18;
        }
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      canopyMesh.instanceMatrix.needsUpdate = true;
      applyMapleInstanceTints(canopyMesh, rawColors);
      microGroup.add(trunkMesh, canopyMesh);
    }

    // Terrain-following 9 m McGill Campus Drive + merged drainage curbs (2 dc)
    const drivePolyline: ReadonlyArray<readonly [number, number]> = [
      [-519.6, 136.3],
      [-649.3, 45.1],
      [-659.2, 38.1],
      [-718.5, -4.2],
    ];
    let graniteTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const gc = document.createElement('canvas');
      gc.width = 256;
      gc.height = 256;
      const gctx = gc.getContext('2d');
      if (gctx) {
        gctx.fillStyle = '#5a5e63';
        gctx.fillRect(0, 0, 256, 256);
        for (let row = 0; row < 16; row++) {
          const offset = (row % 2) * 16;
          for (let col = -1; col < 9; col++) {
            const v = 138 + ((row * 13 + col * 29) & 23);
            gctx.fillStyle = `rgb(${v}, ${v - 2}, ${v - 5})`;
            gctx.fillRect(col * 32 + offset + 2, row * 16 + 2, 28, 12);
          }
        }
        graniteTex = new THREE.CanvasTexture(gc);
        graniteTex.colorSpace = THREE.SRGBColorSpace;
        graniteTex.wrapS = THREE.RepeatWrapping;
        graniteTex.wrapT = THREE.RepeatWrapping;
        this.track(graniteTex);
      }
    }
    const driveMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(graniteTex ? { map: graniteTex } : {}),
        color: graniteTex ? 0xffffff : 0x9b9ca0,
        roughness: 0.86,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const curbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x45494f,
        roughness: 0.9,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    );
    const driveMesh = new THREE.Mesh(
      this.track(this.buildTerrainRibbonGeometry(drivePolyline, 9.0, sampleGroundY, 0.10, 4.0, 2.6, 6.0)),
      driveMat,
    );
    driveMesh.name = 'mcgill-campus-drive';
    driveMesh.receiveShadow = true;
    const curbL = this.buildTerrainRibbonGeometry(drivePolyline, 0.38, sampleGroundY, 0.13, 4.0, 1.0, 6.0, -4.5);
    const curbR = this.buildTerrainRibbonGeometry(drivePolyline, 0.38, sampleGroundY, 0.13, 4.0, 1.0, 6.0, 4.5);
    const curbMesh = new THREE.Mesh(this.track(mergeGeometries([curbL, curbR], false, false)), curbMat);
    curbMesh.receiveShadow = true;
    microGroup.add(driveMesh, curbMesh);

    // Animated bright flying frisbee on Lower Field
    this.frisbeeBaseY = sampleGroundY(-602, 63);
    this.frisbeeMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.28, 0.30, 0.06, 12)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xff5a1f })),
    );
    this.frisbeeMesh.position.set(-602, this.frisbeeBaseY + 2.2, 63);
    microGroup.add(this.frisbeeMesh);

    root.add(microGroup);
    this.microCullZones.push({ obj: microGroup, x: -580, z: 90 });
    this.group.add(root);
  }

  // =========================================================================
  // 4. CONCORDIA UNIVERSITY (merged into 7 dc!)
  // =========================================================================
  private buildConcordiaCampus(sampleGroundY: (x: number, z: number) => number): void {
    const vTrimMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.22 }),
    );
    const hallTex = createWindowRibbonTex('#e8e5de', '#1e242c', '#d4d0c7', 9, 16, 0.54, 0.68);
    if (hallTex) this.track(hallTex);
    const hallMat = this.track(new THREE.MeshStandardMaterial({ map: hallTex, color: 0xffffff, roughness: 0.75 }));

    const evBlueTex = createWindowRibbonTex('#446585', '#1d3652', '#c85f3e', 14, 8);
    if (evBlueTex) this.track(evBlueTex);
    const evMat = this.track(
      new THREE.MeshStandardMaterial({
        map: evBlueTex,
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.42,
        envMapIntensity: 1.4,
      }),
    );
    const mbGlassTex = createWindowRibbonTex('#2a3e54', '#507da8', '#1a2736', 12, 9);
    if (mbGlassTex) this.track(mbGlassTex);
    const mbMat = this.track(
      new THREE.MeshStandardMaterial({
        map: mbGlassTex,
        color: 0xffffff,
        roughness: 0.16,
        metalness: 0.48,
        envMapIntensity: 1.5,
      }),
    );

    const root = new THREE.Group();
    root.name = 'concordia-university';

    const hx = -851.4;
    const hz = 854.1;
    const hgy = sampleGroundY(hx, hz);
    const hM = composeTransform(hx, hgy, hz, 0, 0.97, 0);

    const lobbyTex = createWindowRibbonTex('#101924', '#1d3247', '#090e15', 2, 12, 0.84, 0.82);
    if (lobbyTex) this.track(lobbyTex);
    const lobbyGlassMat = this.track(
      new THREE.MeshStandardMaterial(
        lobbyTex
          ? {
              map: lobbyTex,
              color: 0xdbeafe,
              emissive: 0x0f1f30,
              emissiveIntensity: 0.45,
              roughness: 0.14,
              metalness: 0.55,
            }
          : { color: 0x132232, roughness: 0.14, metalness: 0.55 },
      ),
    );

    // Skyline Hall, EV, JMSB towers + merged 24 concrete arcade columns (5 dc total!)
    const lobbyGeo = new THREE.BoxGeometry(49, 10, 41);
    lobbyGeo.applyMatrix4(composeTransform(0, 5, 0).premultiply(hM));
    root.add(new THREE.Mesh(this.track(lobbyGeo), lobbyGlassMat));

    const hallGeo = new THREE.BoxGeometry(58, 40, 50);
    hallGeo.applyMatrix4(composeTransform(0, 32.5, 0).premultiply(hM));
    const hallMesh = new THREE.Mesh(this.track(hallGeo), hallMat);
    hallMesh.castShadow = true;
    hallMesh.receiveShadow = true;
    root.add(hallMesh);

    const trimPool = new VColorPool();
    const colPositionsX = [-27.5, -18.3, -9.2, 0, 9.2, 18.3, 27.5];
    const colPositionsZ = [-23.5, -11.75, 0, 11.75, 23.5];
    for (const cxCol of colPositionsX) {
      for (const czCol of [-23.5, 23.5]) {
        trimPool.addBox(0xe6e3dc, 1.15, 10.2, 1.15, cxCol, 5.1, czCol, 0, 0, 0, hM);
      }
    }
    for (const czCol of colPositionsZ.slice(1, -1)) {
      for (const cxCol of [-27.5, 27.5]) {
        trimPool.addBox(0xe6e3dc, 1.15, 10.2, 1.15, cxCol, 5.1, czCol, 0, 0, 0, hM);
      }
    }
    trimPool.addBox(0xe6e3dc, 59.5, 2.6, 51.5, 0, 11.2, 0, 0, 0, 0, hM);
    trimPool.addBox(0x912338, 59, 1.8, 51, 0, 53.2, 0, 0, 0, 0, hM);
    trimPool.flush(root, vTrimMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    const ex = -802.1;
    const ez = 1046.8;
    const ev = new THREE.Mesh(this.track(new THREE.BoxGeometry(52, 67, 40)), evMat);
    ev.position.set(ex, sampleGroundY(ex, ez) + 33.5, ez);
    ev.rotation.y = -0.60;
    ev.castShadow = true;
    root.add(ev);

    const mx = -868.2;
    const mz = 1079.7;
    const mb = new THREE.Mesh(this.track(new THREE.BoxGeometry(48, 53, 38)), mbMat);
    mb.position.set(mx, sampleGroundY(mx, mz) + 26.5, mz);
    mb.rotation.y = -0.69;
    mb.castShadow = true;
    root.add(mb);

    // Distance-culled Pavillon GM canopy + packed Concordia signs (2 dc, culled > 600 m!)
    const concMicro = new THREE.Group();
    concMicro.name = 'concordia-micro';
    const gmX = -834.0;
    const gmZ = 886.0;
    const gmM = composeTransform(gmX, sampleGroundY(gmX, gmZ), gmZ, 0, 0.97, 0);

    const gmPool = new VColorPool();
    gmPool.addOwned(
      new THREE.CylinderGeometry(7.2, 7.2, 0.48, 20, 1, false, -Math.PI / 2, Math.PI),
      0xcbd5e1,
      composeTransform(0, 4.6, 0).premultiply(gmM),
    );
    for (const pxCol of [-5.2, 5.2]) {
      gmPool.addOwned(
        new THREE.CylinderGeometry(0.18, 0.20, 4.6, 8),
        0x334155,
        composeTransform(pxCol, 2.3, 1.8).premultiply(gmM),
      );
    }
    gmPool.addBox(0xd97706, 14.6, 0.46, 0.8, 0, 5.05, 0.4, 0, 0, 0, gmM);
    gmPool.flush(concMicro, vTrimMat, (o) => this.track(o));

    const cAtlas = createPackedSignAtlasTex([
      { text: 'CONCORDIA · PAVILLON H', bg: '#912338', fg: '#ffffff', accent: '#e6b83a' },
      { text: 'MÉTRO GUY-CONCORDIA · PAVILLON GM', bg: '#0055a4', fg: '#ffffff', accent: '#ef4444' },
    ]);
    if (cAtlas) {
      this.track(cAtlas);
      const cSignMat = this.track(new THREE.MeshBasicMaterial({ map: cAtlas }));
      const fHall = new THREE.PlaneGeometry(22, 3.6);
      remapUvRow(fHall, 0, 2);
      fHall.applyMatrix4(composeTransform(0, 11.2, 26.2).premultiply(hM));
      const fGm = makeSignFacePairGeo(10.5, 1.65, 0.12);
      remapUvRow(fGm, 1, 2);
      fGm.applyMatrix4(composeTransform(0, 4.9, 7.5).premultiply(gmM));
      concMicro.add(new THREE.Mesh(this.track(mergeGeometries([fHall, fGm], true, false)), cSignMat));
    }

    root.add(concMicro);
    this.microCullZones.push({ obj: concMicro, x: -840, z: 880 });
    this.group.add(root);
  }

  // =========================================================================
  // 5. OLD MONTREAL — PLACE JACQUES-CARTIER & RUE SAINT-PAUL (464 dc -> 6 dc!)
  // =========================================================================
  private buildOldMontrealFestive(sampleGroundY: (x: number, z: number) => number): void {
    const px = 1154.7;
    const pz = -311.2;
    const gy = sampleGroundY(px, pz);

    const root = new THREE.Group();
    root.name = 'place-jacques-cartier-festive';

    const vMatteMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.08 }),
    );
    const poleMat = this.track(new THREE.MeshStandardMaterial({ color: 0x20252d, roughness: 0.48, metalness: 0.65 }));
    const lightGoldMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffdc7a }));

    // A. Nelson's Column stays always visible (1 dc!)
    const nelsonPool = new VColorPool();
    const sqM = composeTransform(px, gy, pz);
    nelsonPool.addBox(0xa29d94, 5.2, 4.4, 5.2, 0, 2.2, 0, 0, 0, 0, sqM);
    nelsonPool.addOwned(new THREE.CylinderGeometry(1.15, 1.45, 15.5, 16), 0xa29d94, composeTransform(0, 12.1, 0).premultiply(sqM));
    nelsonPool.addOwned(new THREE.CapsuleGeometry(0.65, 2.2, 6, 8), 0xa29d94, composeTransform(0, 21.4, 0).premultiply(sqM));
    nelsonPool.flush(root, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });

    // B. Distance-culled festive garlands, bulbs, Québec flags, umbrellas, floral columns & cobbles (5 dc!)
    const microGroup = new THREE.Group();
    microGroup.name = 'place-jacques-cartier-micro';

    const polePool = new GeoPool();
    const colorPool = new VColorPool();
    const bulbParts: THREE.BufferGeometry[] = [];
    const flagParts: THREE.BufferGeometry[] = [];

    // 8 festive Old Montreal café terrasse umbrellas
    const umbColors = [0x8f1d24, 0x1b523b, 0xc78122, 0x1d3b66];
    const umbTopTpl = new THREE.ConeGeometry(2.3, 0.85, 8);
    const umbPoleTpl = new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6);
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const idx = Math.floor(i / 2);
      const ux = side * 12.5;
      const uz = -14 + idx * 9.5;
      polePool.addGeo(poleMat, umbPoleTpl, composeTransform(ux, 1.4, uz).premultiply(sqM));
      colorPool.add(umbTopTpl, umbColors[i % umbColors.length], composeTransform(ux, 2.85, uz).premultiply(sqM));
    }
    umbTopTpl.dispose();
    umbPoleTpl.dispose();

    // Overhead warm golden Christmas string lights, garlands & Québec flags along Rue Saint-Paul Est & Ouest
    const flagTex = createQuebecFlagTex();
    const flagMat = flagTex
      ? this.track(new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide }))
      : this.track(new THREE.MeshStandardMaterial({ color: 0xc91d32, roughness: 0.6 }));
    if (flagTex) this.track(flagTex);

    const postTpl = new THREE.CylinderGeometry(0.10, 0.13, 6.6, 6);
    const garlandTpl = new THREE.CylinderGeometry(0.26, 0.26, 11.4, 8);
    garlandTpl.rotateZ(Math.PI / 2);
    const flagArmTpl = new THREE.CylinderGeometry(0.04, 0.04, 1.85, 6);
    flagArmTpl.rotateZ(Math.PI / 2);
    const bulbTpl = new THREE.SphereGeometry(0.22, 6, 6);
    const bowTpl = new THREE.SphereGeometry(0.32, 6, 6);
    const flagTpl = new THREE.PlaneGeometry(1.75, 1.18);

    const addFestiveSpan = (x: number, z: number, roadDirX: number, roadDirZ: number) => {
      const sy = sampleGroundY(x, z);
      const rotY = Math.atan2(roadDirX, roadDirZ);
      const spanM = composeTransform(x, sy, z, 0, rotY, 0);

      polePool.addGeo(poleMat, postTpl, composeTransform(-5.6, 3.3, 0).premultiply(spanM));
      polePool.addGeo(poleMat, postTpl, composeTransform(5.6, 3.3, 0).premultiply(spanM));
      colorPool.add(garlandTpl, 0x1b522c, composeTransform(0, 6.3, 0).premultiply(spanM));
      colorPool.add(bowTpl, 0xc91d32, composeTransform(0, 5.82, 0).premultiply(spanM));

      for (let b = -5; b <= 5; b++) {
        const dip = Math.cos((b / 5) * Math.PI * 0.5) * 0.55;
        const bGeo = bulbTpl.clone();
        bGeo.applyMatrix4(composeTransform(b * 1.02, 5.95 - dip, 0).premultiply(spanM));
        bulbParts.push(bGeo);
      }

      for (const side of [-1, 1]) {
        polePool.addGeo(poleMat, flagArmTpl, composeTransform(side * 4.55, 5.66, 0).premultiply(spanM));
        const fGeo = flagTpl.clone();
        fGeo.applyMatrix4(composeTransform(side * 4.35, 5.05, 0).premultiply(spanM));
        flagParts.push(fGeo);
      }
    };

    const stPaulPolylines: ReadonlyArray<ReadonlyArray<[number, number]>> = [
      [
        [1291.4, -528.0],
        [1217.4, -304.9],
        [1209.9, -282.7],
        [1174.4, -185.8],
        [1126.5, -102.7],
        [1107.6, -62.4],
      ],
      [
        [1107.6, -62.4],
        [1069.4, 24.9],
        [1048.7, 86.9],
        [991.6, 250.5],
        [916.4, 420.2],
      ],
    ];

    // Floral columns, Café Olimpico awning & souvenir stand
    const flowerTpl = new THREE.DodecahedronGeometry(0.46, 0);
    const folColTpl = new THREE.CylinderGeometry(0.24, 0.28, 3.8, 6);
    const standPalette = [0xfacc15, 0xef4444, 0x3b82f6];
    const cornerSpots: ReadonlyArray<[number, number, number]> = [
      [1184.0, -212.0, 0.36],
      [1156.0, -148.0, 0.50],
      [1128.0, -100.0, 0.44],
    ];
    for (let ci = 0; ci < cornerSpots.length; ci++) {
      const [bx, bz, brot] = cornerSpots[ci];
      const grpM = composeTransform(bx, sampleGroundY(bx, bz), bz, 0, brot, 0);
      for (const side of [-1, 1]) {
        colorPool.addBox(0x272a2f, 0.85, 0.65, 0.85, side * 4.5, 0.32, 0, 0, 0, 0, grpM);
        colorPool.add(folColTpl, 0x20572c, composeTransform(side * 4.5, 2.5, 0).premultiply(grpM));
        for (let fi = 0; fi < 5; fi++) {
          colorPool.add(
            flowerTpl,
            0xe11d74,
            composeTransform(
              side * 4.5 + Math.cos(fi * 1.4) * 0.28,
              1.4 + fi * 0.62,
              Math.sin(fi * 1.4) * 0.28,
            ).premultiply(grpM),
          );
        }
      }
      if (ci === 0) {
        colorPool.addBox(0x154734, 5.2, 0.22, 1.8, -6.4, 3.1, 0, 0, 0, 0.22, grpM);
        colorPool.addBox(standPalette[ci % 3], 1.4, 1.9, 2.4, 5.4, 0.95, 2.2, 0, 0, 0, grpM);
      }
    }
    flowerTpl.dispose();
    folColTpl.dispose();

    // Cobblestone ribbons merged into 1 single draw call
    let cobbleTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const cc = document.createElement('canvas');
      cc.width = 256;
      cc.height = 256;
      const ctx = cc.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#473c36';
        ctx.fillRect(0, 0, 256, 256);
        for (let row = 0; row < 16; row++) {
          const offset = (row % 2) * 16;
          for (let col = -1; col < 9; col++) {
            const tone = 122 + ((row * 17 + col * 31) & 31);
            const warm = 14 + (((row * 7 + col * 13) % 3) * 8);
            ctx.fillStyle = `rgb(${tone + warm}, ${tone + 2}, ${tone - 6})`;
            ctx.fillRect(col * 32 + offset + 2, row * 16 + 2, 28, 12);
          }
        }
        cobbleTex = new THREE.CanvasTexture(cc);
        cobbleTex.colorSpace = THREE.SRGBColorSpace;
        cobbleTex.wrapS = THREE.RepeatWrapping;
        cobbleTex.wrapT = THREE.RepeatWrapping;
        this.track(cobbleTex);
      }
    }
    const cobbleMat = this.track(
      new THREE.MeshStandardMaterial(
        cobbleTex
          ? {
              map: cobbleTex,
              color: 0xffffff,
              roughness: 0.80,
              metalness: 0.04,
              polygonOffset: true,
              polygonOffsetFactor: -4,
              polygonOffsetUnits: -4,
            }
          : {
              color: 0x8d786c,
              roughness: 0.80,
              metalness: 0.04,
              polygonOffset: true,
              polygonOffsetFactor: -4,
              polygonOffsetUnits: -4,
            },
      ),
    );

    const cobbleParts: THREE.BufferGeometry[] = [];
    for (const line of stPaulPolylines) {
      cobbleParts.push(this.buildTerrainRibbonGeometry(line, 6.4, sampleGroundY, 0.095, 4.0, 2.2, 5.5));
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i];
        const [bx, bz] = line[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const count = Math.max(1, Math.floor(len / 44));
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          addFestiveSpan(ax + (bx - ax) * t, az + (bz - az) * t, bx - ax, bz - az);
        }
      }
    }
    postTpl.dispose();
    garlandTpl.dispose();
    flagArmTpl.dispose();
    bulbTpl.dispose();
    bowTpl.dispose();
    flagTpl.dispose();

    // Flush ALL 460+ Old Montreal festive meshes into ONLY 5 draw calls!
    polePool.flush(microGroup, (o) => this.track(o));
    colorPool.flush(microGroup, vMatteMat, (o) => this.track(o), { castShadow: true });
    microGroup.add(new THREE.Mesh(this.track(mergeGeometries(bulbParts, false, false)), lightGoldMat));
    microGroup.add(new THREE.Mesh(this.track(mergeGeometries(flagParts, true, false)), flagMat));
    const cobbleMesh = new THREE.Mesh(this.track(mergeGeometries(cobbleParts, true, false)), cobbleMat);
    cobbleMesh.name = 'rue-saint-paul-cobbles';
    cobbleMesh.receiveShadow = true;
    microGroup.add(cobbleMesh);

    root.add(microGroup);
    this.microCullZones.push({ obj: microGroup, x: 1135, z: -155 });
    this.group.add(root);
  }

  // =========================================================================
  // 6. RUE SAINTE-CATHERINE COMMERCIAL CORRIDOR BANNERS & LES ANNEAUX (15 -> 3 dc!)
  // =========================================================================
  private buildSainteCatherineBanners(sampleGroundY: (x: number, z: number) => number): void {
    const bannersGroup = new THREE.Group();
    bannersGroup.name = 'sainte-catherine-banners';

    const tex = createSignTex('SAINTE-CATHERINE · MONTRÉAL', '#d92d38', '#ffffff', '#ffd166');
    if (tex) this.track(tex);
    const mat = this.track(
      tex
        ? new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
        : new THREE.MeshBasicMaterial({ color: 0xd92d38, side: THREE.DoubleSide }),
    );
    const poleMat = this.track(new THREE.MeshStandardMaterial({ color: 0x222730, roughness: 0.5, metalness: 0.6 }));
    const poleTpl = new THREE.CylinderGeometry(0.14, 0.16, 7.6, 8);
    const bannerTpl = new THREE.PlaneGeometry(7.2, 1.25);

    const poleParts: THREE.BufferGeometry[] = [];
    const bannerParts: THREE.BufferGeometry[] = [];

    const spots: ReadonlyArray<[number, number, number]> = [
      [-186.8, 271.0, -2.175],
      [-307.8, 444.3, -2.158],
      [166.2, -279.9, -2.12],
      [-689.8, 996.0, -2.193],
    ];
    for (const [x, z, rotY] of spots) {
      const am = composeTransform(x, sampleGroundY(x, z), z, 0, rotY + Math.PI * 0.5, 0);
      const pL = poleTpl.clone();
      pL.applyMatrix4(composeTransform(-4.2, 3.8, 0).premultiply(am));
      const pR = poleTpl.clone();
      pR.applyMatrix4(composeTransform(4.2, 3.8, 0).premultiply(am));
      const b = bannerTpl.clone();
      b.applyMatrix4(composeTransform(0, 6.7, 0).premultiply(am));
      poleParts.push(pL, pR);
      bannerParts.push(b);
    }
    poleTpl.dispose();
    bannerTpl.dispose();

    const ringMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.90,
        roughness: 0.16,
        emissive: 0x94a3b8,
        emissiveIntensity: 0.25,
      }),
    );
    const ringTpl = new THREE.TorusGeometry(4.6, 0.19, 10, 40);
    const ringParts: THREE.BufferGeometry[] = [];
    const ringSpots: ReadonlyArray<[number, number, number]> = [
      [-196.0, 286.0, -0.62],
      [-262.0, 380.0, -0.62],
      [-340.0, 492.0, -0.62],
    ];
    for (const [rx, rz, rrot] of ringSpots) {
      const r = ringTpl.clone();
      r.applyMatrix4(composeTransform(rx, sampleGroundY(rx, rz) + 4.8, rz, 0, rrot, 0));
      ringParts.push(r);
    }
    ringTpl.dispose();

    bannersGroup.add(new THREE.Mesh(this.track(mergeGeometries(poleParts, false, false)), poleMat));
    bannersGroup.add(new THREE.Mesh(this.track(mergeGeometries(bannerParts, true, false)), mat));
    const ringsMesh = new THREE.Mesh(this.track(mergeGeometries(ringParts, false, false)), ringMat);
    ringsMesh.castShadow = true;
    bannersGroup.add(ringsMesh);

    this.group.add(bannersGroup);
    this.microCullZones.push({ obj: bannersGroup, x: -240, z: 340 });
  }

  update(dt: number, twilightFactor: number, season?: WorldSeason): void {
    this.elapsed += dt;
    if (season) this.setSeason(season);

    // Gentle real-speed rotation of La Grande Roue (keeping all 42 glass gondolas upright in 2 InstancedMeshes!)
    if (this.wheelHub) {
      const angle = this.elapsed * 0.085;
      this.wheelHub.rotation.x = angle;
      this.updateGondolaTransforms(angle);
    }

    // Strictly twilight-gated warm-white & pastel LED accents on La Grande Roue:
    // ZERO neon in daylight (smoothstep(0.08, 0.28, 0.85) === 0 -> hidden!), luminous at golden/blue-hour/night!
    const ledFactor = smoothstep(twilightFactor, 0.28, 0.85);
    if (this.wheelLedGroup) {
      this.wheelLedGroup.visible = ledFactor > 0.005;
    }
    if (ledFactor > 0.005 && this.wheelLedMatA && this.wheelLedMatB && this.wheelLedMatRim) {
      const nightBoost = 1.05 + ledFactor * 0.65;
      const hueA = (0.91 + Math.sin(this.elapsed * 0.30) * 0.04) % 1; // pastel rose-gold / warm pink
      const hueB = (0.55 + Math.cos(this.elapsed * 0.25) * 0.04) % 1; // pastel ice-blue / aqua
      this.tmpColor.setHSL(hueA, 0.72, 0.66).multiplyScalar(nightBoost);
      this.wheelLedMatA.color.copy(this.tmpColor);
      this.wheelLedMatA.opacity = ledFactor * 0.92;

      this.tmpColor.setHSL(hueB, 0.72, 0.68).multiplyScalar(nightBoost);
      this.wheelLedMatB.color.copy(this.tmpColor);
      this.wheelLedMatB.opacity = ledFactor * 0.92;

      this.tmpColor.setHex(0xffebd0).multiplyScalar(1.15 + ledFactor * 0.55);
      this.wheelLedMatRim.color.copy(this.tmpColor);
      this.wheelLedMatRim.opacity = ledFactor * 0.96;
    }

    // 2-level base pavilion glass glow (cool dark glass in day, warm café interior at twilight)
    if (this.pavGlassMat) {
      this.pavGlassMat.emissiveIntensity = 0.08 + ledFactor * 0.78;
    }

    // Twinkling Christmas tree lights (when visible in winter or Esplanade)
    if (this.xmasGoldMat && this.xmasRedMat) {
      const twinkleG = 0.85 + Math.sin(this.elapsed * 3.8) * 0.25 + twilightFactor * 0.5;
      const twinkleR = 0.85 + Math.cos(this.elapsed * 3.2) * 0.25 + twilightFactor * 0.5;
      this.xmasGoldMat.color.setHex(0xffd56a).multiplyScalar(twinkleG);
      this.xmasRedMat.color.setHex(0xff2b47).multiplyScalar(twinkleR);
    }

    // Smooth figure-8 ice skaters on Esplanade Tranquille rink (skip when culled >600 m!)
    if (this.skaterSpecs.length > 0 && (!this.esplanadeMicroGroup || this.esplanadeMicroGroup.visible)) {
      this.updateSkaters(this.elapsed);
    }

    if (this.rinkStringMat) {
      const sGain = 0.8 + twilightFactor * 0.9;
      this.rinkStringMat.color.setHex(0xffe4a8).multiplyScalar(sGain);
    }
    if (this.marketGlowMat) {
      this.marketGlowMat.emissiveIntensity = 0.55 + twilightFactor * 1.1;
    }

    // Animated frisbee arcing gracefully between students playing on McGill Lower Field (skip when culled!)
    if (this.frisbeeMesh && (!this.mcgillMicroGroup || this.mcgillMicroGroup.visible)) {
      const phase = (this.elapsed * 0.72) % 2;
      const u = phase <= 1 ? phase : 2 - phase;
      const arc = Math.sin(u * Math.PI) * 2.6;
      this.frisbeeMesh.position.x = -612 + u * 22;
      this.frisbeeMesh.position.z = 54 + u * 16;
      this.frisbeeMesh.position.y = this.frisbeeBaseY + 1.4 + arc;
      this.frisbeeMesh.rotation.y = this.elapsed * 12;
    }

    if (this.atriumGlowMat) {
      this.atriumGlowMat.emissiveIntensity = 0.22 + twilightFactor * 0.85;
    }
    if (this.lampGlowMat) {
      this.lampGlowMat.color.setHex(twilightFactor > 0.28 ? 0xffe29c : 0xeef3f8);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.realisticTrees?.dispose();
    this.realisticTrees = null;
  }
}
