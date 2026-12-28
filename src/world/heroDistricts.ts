/**
 * Hand-crafted Montréal hero districts & civic plazas (Esplanade Tranquille, Place des Arts,
 * Complexe Desjardins, The Ring / Esplanade PVM, McGill, Concordia, UQAM, Place Jacques-Cartier,
 * and La Grande Roue).
 *
 * Contributor guide for fine-tuning a district or plaza (see `CONTRIBUTING.md`):
 *   - Merge static parts into shared `VColorPool` / `GeoPool` batches to keep draw calls low.
 *   - Register every solid building wall, pavilion, or rink barrier as an oriented
 *     `BuildingCollider` (via `makeOrientedRectCollider`) returned by `getColliders()`.
 *   - Never set `transmission > 0` on `MeshPhysicalMaterial`, and keep all textures/assets
 *     strictly procedural or `CC0` / `Public Domain` / `CC BY 2.0–4.0`.
 */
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
    x: -802.1,
    z: 1046.8,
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
  {
    id: 'lm-the-ring',
    name: 'The Ring · Esplanade Place Ville Marie',
    nameFr: 'L’Anneau · Esplanade Place Ville Marie',
    category: 'landmark',
    x: -163.3,
    z: 393.6,
    heightM: 39,
    halfW: 18,
    halfD: 18,
    neighborhoodEn: 'Downtown · McGill College & Cathcart',
    neighborhoodFr: 'Centre-ville · McGill College & Cathcart',
    descriptionEn:
      'Monumental 30 m diameter brushed stainless-steel public art installation by Claude Cormier (CCxA) suspended above the stepped stone ramp of Esplanade Place Ville Marie along the Avenue McGill College urban axis.',
    descriptionFr:
      'Monumental anneau en acier inoxydable brossé de 30 m de diamètre signé Claude Cormier (CCxA), suspendu au-dessus de l’escalier-rampe de l’Esplanade Place Ville Marie dans l’axe de l’avenue McGill College.',
  },
  {
    id: 'lm-centre-eaton',
    name: 'Centre Eaton de Montréal',
    nameFr: 'Centre Eaton de Montréal',
    category: 'landmark',
    x: -185.3,
    z: 334.6,
    heightM: 48,
    floors: 10,
    halfW: 24,
    halfD: 30,
    neighborhoodEn: 'Downtown · 705 Ste-Catherine O.',
    neighborhoodFr: 'Centre-ville · 705 Ste-Catherine O.',
    descriptionEn:
      'Flagship downtown shopping complex at 705 Rue Sainte-Catherine Ouest blending heritage Montréal limestone piers, dark-blue curtain-glass bays, recessed retail arcades, and the historic 9th-floor Le 9e crown.',
    descriptionFr:
      'Grand complexe commercial au 705, rue Sainte-Catherine Ouest alliant pierre calcaire montréalaise, murs-rideaux bleu nuit, arcades commerciales en retrait et le célèbre 9e étage Art déco.',
  },
  {
    id: 'lm-place-des-arts',
    name: 'Place des Arts',
    nameFr: 'Place des Arts',
    category: 'plaza',
    x: 155.4,
    z: -349.9,
    heightM: 22,
    halfW: 36,
    halfD: 26,
    neighborhoodEn: 'Quartier des Spectacles · Ste-Catherine',
    neighborhoodFr: 'Quartier des Spectacles · Ste-Catherine',
    descriptionEn:
      'Montréal’s premier modernist performing arts complex featuring a stepped Saint-Marc granite Esplanade, black-granite reflecting pool, glazed skylight pyramid, and fluted travertine colonnade.',
    descriptionFr:
      'Haut lieu des arts de la scène à Montréal, doté d’une esplanade en granit de Saint-Marc, d’un bassin miroir en granit noir, d’un puits de lumière vitré et d’une colonnade moderniste.',
  },
  {
    id: 'lm-esplanade-tranquille',
    name: 'Esplanade Tranquille',
    nameFr: 'Esplanade Tranquille',
    category: 'plaza',
    x: 83.5,
    z: -246.5,
    heightM: 12,
    halfW: 18,
    halfD: 42,
    neighborhoodEn: 'Quartier des Spectacles · Ste-Catherine',
    neighborhoodFr: 'Quartier des Spectacles · Ste-Catherine',
    descriptionEn:
      'Year-round Quartier des Spectacles public square featuring a 1,500 m² outdoor refrigerated skating rink and the linear white prefabricated concrete & mass-timber Café Tranquille pavilion by Les architectes FABG.',
    descriptionFr:
      'Place publique quatre saisons du Quartier des spectacles comprenant une patinoire réfrigérée de 1 500 m² et le pavillon linéaire en béton blanc et bois massif du Café Tranquille par Les architectes FABG.',
  },
  {
    id: 'lm-uqam',
    name: 'UQAM · Complexe des sciences',
    nameFr: 'UQAM · Complexe des sciences',
    category: 'university',
    x: 129.4,
    z: -545.5,
    heightM: 24,
    floors: 6,
    halfW: 30,
    halfD: 20,
    neighborhoodEn: 'Quartier des Spectacles · Saint-Urbain',
    neighborhoodFr: 'Quartier des Spectacles · Saint-Urbain',
    descriptionEn:
      'Université du Québec à Montréal campus architecture blending warm Montréal terracotta-brown brick, brutalist concrete slabs, and a glazed science atrium steps from Esplanade Tranquille.',
    descriptionFr:
      'Architecture universitaire de l’UQAM mêlant brique brun terre cuite montréalaise, bandeaux de béton brutaliste et atrium scientifique vitré à deux pas de l’Esplanade Tranquille.',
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

/**
 * Assign uniform local/world-scale box-projected UVs so merged multi-box facades
 * and granite plazas tile at real architectural meters without stretching.
 */
function assignBoxUVs(geo: THREE.BufferGeometry, tileW: number, tileH = tileW): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const invW = 1 / Math.max(0.1, tileW);
  const invH = 1 / Math.max(0.1, tileH);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * invW;
      uv[i * 2 + 1] = z * invH;
    } else if (ax >= az) {
      uv[i * 2] = z * invW;
      uv[i * 2 + 1] = y * invH;
    } else {
      uv[i * 2] = x * invW;
      uv[i * 2 + 1] = y * invH;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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

function createBrushedSteelTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#dde3ea';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle circumferential brushed stainless-steel hairline streaks
  for (let y = 0; y < 256; y++) {
    const v = 216 + (((y * 19 + (y >> 2) * 11) % 17) - 8);
    ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
    ctx.fillRect(0, y, 256, 1);
  }
  // Fine vertical fabricated ring-segment panel weld lines
  ctx.fillStyle = 'rgba(120, 132, 146, 0.34)';
  for (let x = 0; x < 256; x += 32) {
    ctx.fillRect(x, 0, 2, 256);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(x + 2, 0, 1, 256);
    ctx.fillStyle = 'rgba(120, 132, 146, 0.34)';
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 2);
  tex.anisotropy = 4;
  return tex;
}

function createGranitePlazaTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#8b9097';
  ctx.fillRect(0, 0, 256, 256);
  const cols = 4;
  const rows = 4;
  const cw = 256 / cols;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const tone = 192 + (((r * 17 + col * 29) % 13) - 6);
      ctx.fillStyle = `rgb(${tone}, ${tone + 1}, ${tone + 3})`;
      ctx.fillRect(col * cw + 2, r * rh + 2, cw - 4, rh - 4);
      // Subtle Saint-Marc granite mineral fleck
      ctx.fillStyle = 'rgba(110, 118, 128, 0.16)';
      for (let f = 0; f < 10; f++) {
        const fx = col * cw + 5 + ((r * 31 + col * 19 + f * 37) % (cw - 10));
        const fy = r * rh + 5 + ((r * 23 + col * 41 + f * 13) % (rh - 10));
        ctx.fillRect(fx, fy, 2, 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createEatonFacadeTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Refined modern light Montréal limestone base with fine horizontal ashlar coursing
  ctx.fillStyle = '#e7e4dc';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    const shade = ((y / 32) % 2) * 3 - 1;
    ctx.fillStyle = `rgb(${232 + shade}, ${229 + shade}, ${222 + shade})`;
    ctx.fillRect(0, y + 1, 512, 30);
  }
  // 4 storeys × 4 wide crisp dark-blue curtain-glass bays framed by refined light limestone piers
  const rows = 4;
  const cols = 4;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    // Crisp limestone spandrel shadow line
    ctx.fillStyle = '#cbc7be';
    ctx.fillRect(0, r * rh + rh - 8, 512, 2);
    for (let col = 0; col < cols; col++) {
      const gx = col * cw + 12;
      const gy = r * rh + 10;
      const gw = cw - 24;
      const gh = rh - 22;
      // Dark anodized charcoal-blue window recess surround
      ctx.fillStyle = '#141f2d';
      ctx.fillRect(gx - 3, gy - 3, gw + 6, gh + 6);
      // Crisp dark-blue architectural curtain-glass gradient
      const grad = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
      grad.addColorStop(0, '#1f456e');
      grad.addColorStop(0.42, '#132e4f');
      grad.addColorStop(1, '#0c2038');
      ctx.fillStyle = grad;
      ctx.fillRect(gx, gy, gw, gh);
      // Subtle crisp sky reflection sheen & occasional warm illuminated interior depth
      if ((r * 5 + col * 7) % 4 === 0) {
        ctx.fillStyle = 'rgba(255, 232, 188, 0.16)';
        ctx.fillRect(gx + 3, gy + gh * 0.48, gw - 6, gh * 0.48);
      } else {
        ctx.fillStyle = 'rgba(135, 194, 245, 0.24)';
        ctx.fillRect(gx + 3, gy + 3, gw - 6, gh * 0.34);
      }
      // Slender dark-slate aluminum vertical & horizontal mullions
      ctx.fillStyle = '#25384e';
      ctx.fillRect(gx + gw * 0.33, gy, 2, gh);
      ctx.fillRect(gx + gw * 0.66, gy, 2, gh);
      ctx.fillRect(gx, gy + gh * 0.56, gw, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createRefrigeratedIceTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#dcf0fc');
  bg.addColorStop(0.5, '#e8f6ff');
  bg.addColorStop(1, '#d4eaf9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);
  // Subtle Zamboni lengthwise resurfacing passes
  for (let x = 0; x < 512; x += 48) {
    ctx.fillStyle = (x / 48) % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(164,208,236,0.14)';
    ctx.fillRect(x, 0, 48, 512);
  }
  // Delicate skate-blade arcs across the polished ice
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 36; i++) {
    const cx = ((i * 83) % 440) + 36;
    const cy = ((i * 137) % 440) + 36;
    const rad = 26 + (i % 5) * 14;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, (i % 4) * 0.7, (i % 4) * 0.7 + 1.25);
    ctx.stroke();
  }
  // Clean perimeter frosted skating oval boundary line
  ctx.strokeStyle = 'rgba(59, 130, 196, 0.26)';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, 468, 468);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createCurtainGlassTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Crisp dark-blue architectural curtain wall glass with sky reflection & interior floor slabs
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#1c4169');
  bg.addColorStop(0.45, '#122c4a');
  bg.addColorStop(1, '#0c1f36');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  const rows = 4;
  const cols = 6;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    // Subtle dark structural floor slab spandrel band
    ctx.fillStyle = '#0e1d2e';
    ctx.fillRect(0, r * rh, 512, 22);
    ctx.fillStyle = '#294868';
    ctx.fillRect(0, r * rh + 22, 512, 2);
    for (let col = 0; col < cols; col++) {
      const gx = col * cw + 3;
      const gy = r * rh + 25;
      const gw = cw - 6;
      const gh = rh - 28;
      // Subtle diagonal sky sheen variation per pane
      const glint = ((r * 7 + col * 11) % 5) * 0.04;
      ctx.fillStyle = `rgba(145, 204, 255, ${(0.10 + glint).toFixed(2)})`;
      ctx.fillRect(gx, gy, gw, gh * 0.42);
      if ((r * 5 + col * 3) % 4 === 0) {
        ctx.fillStyle = 'rgba(255, 228, 178, 0.14)';
        ctx.fillRect(gx + 2, gy + gh * 0.46, gw - 4, gh * 0.46);
      }
      // Crisp slender dark anodized aluminum vertical mullion
      ctx.fillStyle = '#141e29';
      ctx.fillRect(col * cw, r * rh, 3, rh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createRetailGlassTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Architectural ground-floor retail & Café Tranquille glazing:
  // Deep blue-slate exterior glass revealing warm timber ceiling soffit & cozy interior lighting
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#16283c');
  bg.addColorStop(0.28, '#1e3244');
  bg.addColorStop(0.68, '#2b2824');
  bg.addColorStop(1, '#1a1e24');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Warm illuminated interior ceiling strip & boutique/café display glow behind glass
  const warmTop = ctx.createLinearGradient(0, 48, 0, 260);
  warmTop.addColorStop(0, 'rgba(218, 152, 82, 0.52)');
  warmTop.addColorStop(0.55, 'rgba(244, 198, 126, 0.30)');
  warmTop.addColorStop(1, 'rgba(30, 45, 62, 0.05)');
  ctx.fillStyle = warmTop;
  ctx.fillRect(0, 48, 512, 220);

  // Subtle architectural glass bays & warm interior pendant lamps
  const cols = 4;
  const cw = 512 / cols;
  for (let col = 0; col < cols; col++) {
    const bx = col * cw;
    // Cool upper sky reflection diagonal across the shopfront glass
    ctx.fillStyle = 'rgba(135, 188, 236, 0.16)';
    ctx.beginPath();
    ctx.moveTo(bx + 8, 18);
    ctx.lineTo(bx + cw * 0.72, 18);
    ctx.lineTo(bx + cw * 0.38, 220);
    ctx.lineTo(bx + 8, 220);
    ctx.closePath();
    ctx.fill();

    // Warm silhouetted interior pendant fixture glow
    const px = bx + cw * 0.5;
    const rad = ctx.createRadialGradient(px, 140, 4, px, 140, 44);
    rad.addColorStop(0, 'rgba(255, 234, 180, 0.72)');
    rad.addColorStop(0.5, 'rgba(235, 175, 98, 0.24)');
    rad.addColorStop(1, 'rgba(235, 175, 98, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(px - 44, 96, 88, 88);

    // Interior lower counter / display silhouette
    ctx.fillStyle = 'rgba(22, 26, 32, 0.55)';
    ctx.fillRect(bx + 12, 340, cw - 24, 140);

    // Crisp dark anodized storefront mullions & transom rail
    ctx.fillStyle = '#131922';
    ctx.fillRect(bx, 0, 5, 512);
    ctx.fillRect(bx + cw * 0.5 - 1, 0, 3, 512);
  }
  ctx.fillStyle = '#131922';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 118, 512, 6);
  ctx.fillRect(0, 488, 512, 24);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createUqamBrickTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Warm earthy Montréal UQAM terracotta-brown brick base
  ctx.fillStyle = '#7e4330';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 10) {
    const off = ((y / 10) % 2) * 16;
    for (let x = -16; x < 512; x += 32) {
      const n = ((y * 7 + x * 13) % 15) - 7;
      ctx.fillStyle = `rgb(${140 + n}, ${75 + Math.round(n * 0.6)}, ${54 + Math.round(n * 0.5)})`;
      ctx.fillRect(x + off + 1, y + 1, 30, 8);
    }
  }
  // 4 modernist horizontal concrete slab bands & recessed dark ribbon windows
  const rows = 4;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Exposed brutalist warm-grey concrete floor band
    ctx.fillStyle = '#c4bfb5';
    ctx.fillRect(0, y0, 512, 16);
    ctx.fillStyle = '#9c978d';
    ctx.fillRect(0, y0 + 16, 512, 3);
    // Recessed horizontal dark-bronze university ribbon windows (4 bays)
    for (let col = 0; col < 4; col++) {
      const wx = col * 128 + 14;
      const wy = y0 + 36;
      const ww = 100;
      const wh = rh - 58;
      ctx.fillStyle = '#1b2735';
      ctx.fillRect(wx, wy, ww, wh);
      if ((r * 3 + col * 5) % 4 === 0) {
        ctx.fillStyle = 'rgba(255, 228, 176, 0.24)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      } else {
        ctx.fillStyle = 'rgba(130, 172, 208, 0.14)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh * 0.42);
      }
      ctx.fillStyle = '#313c47';
      ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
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
 * - The Montréal Ring (L’Anneau, 30 m brushed stainless-steel ring & stepped Esplanade Place Ville Marie)
 * - Rue Sainte-Catherine Showcase (Esplanade Tranquille 1,500 m² rink + 10 instanced skaters + FABG pavilion,
 *   modernist Place des Arts & Place des Festivals, refined Centre Eaton de Montréal, and UQAM brick architecture)
 * - McGill University (curved limestone Roddick Gates colonnades, hot dog cart, Arts Building w/ copper cupola)
 * - Concordia University (white precast concrete waffle-grid Hall Building + EV + JMSB + Pavillon GM)
 * - Old Montreal Rue Saint-Paul & Place Jacques-Cartier (merged overhead garlands, lights, Québec flags, cobbles)
 */
export class MontrealHeroDistricts {
  readonly group = new THREE.Group();
  readonly roddickGatesColliders: BuildingCollider[] = [];
  private readonly heroColliders: BuildingCollider[] = [];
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

  // The Montréal Ring (L'Anneau) subtle bottom dusk accent glow
  private ringGlowMesh: THREE.Mesh | null = null;
  private ringGlowMat: THREE.MeshBasicMaterial | null = null;

  // Shared emissive & seasonal animation handles
  private xmasGoldMat: THREE.MeshBasicMaterial | null = null;
  private xmasRedMat: THREE.MeshBasicMaterial | null = null;
  private atriumGlowMat: THREE.MeshStandardMaterial | null = null;
  private lampGlowMat: THREE.MeshBasicMaterial | null = null;
  private frisbeeMesh: THREE.Mesh | null = null;
  private mcgillMicroGroup: THREE.Group | null = null;
  private frisbeeBaseY = 42.0;

  // Instanced Esplanade Tranquille skaters (40+ dc -> 2 dc!)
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
    this.buildMontrealRingAndEsplanadePVM(sampleGroundY);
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
   * Solid obstacle colliders owned by hero districts (Esplanade Tranquille pavilion + rink dasher walls,
   * Place des Arts, Centre Eaton, Complexe Desjardins, UQAM, La Grande Roue pavilion/piers, Roddick Gates,
   * Concordia Hall/EV/JMSB).
   */
  getColliders(): readonly BuildingCollider[] {
    return this.heroColliders;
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

    this.lampGlowMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xeef3f8, toneMapped: false }),
    );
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

    // Solid colliders for La Grande Roue 2-level base pavilion & twin A-frame footings (outer deck stays rideable!)
    {
      const grCos = Math.cos(rotY);
      const grSin = Math.sin(rotY);
      const grToWorld = (lx: number, lz: number): [number, number] => [
        cx + lx * grCos + lz * grSin,
        cz - lx * grSin + lz * grCos,
      ];
      const [pwx, pwz] = grToWorld(4.2, 19.2);
      this.heroColliders.push(this.makeOrientedBoxCollider(pwx, pwz, 7.9, 4.7, rotY));
      for (const sx of [-4.6, 4.6]) {
        for (const side of [-1, 1]) {
          const [fx, fz] = grToWorld(sx, side * 16.8 - 6);
          this.heroColliders.push(this.makeOrientedBoxCollider(fx, fz, 1.4, 1.7, rotY));
        }
      }
    }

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
      this.heroColliders.push(this.makeOrientedBoxCollider(s.x, s.z, s.w * 0.5, s.d * 0.5, 1.0));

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
  // 2a. THE MONTRÉAL RING (L'ANNEAU) & ESPLANADE PLACE VILLE MARIE (3-4 dc!)
  //     - ONE monumental 30 m diameter brushed stainless-steel Ring suspended
  //       directly on the Avenue McGill College axis at Cathcart St so it is
  //       framed dead-ahead looking south from McGill Roddick Gates!
  //     - Grand walkable stepped stone ramp & elevated Esplanade PVM podium.
  // =========================================================================
  private buildMontrealRingAndEsplanadePVM(sampleGroundY: (x: number, z: number) => number): void {
    const root = new THREE.Group();
    root.name = 'montreal-ring-esplanade-pvm';

    // Exact Avenue McGill College & Rue Cathcart intersection & urban axis (rotY = 0.9667 rad):
    // Local +Z points SE straight onto Esplanade PVM; local -Z faces NW dead-center up McGill College Ave!
    const pvmOx = -172.7;
    const pvmOz = 386.9;
    const pvmRotY = 0.9667;
    const gy = sampleGroundY(-162.1, 394.15);
    const pvmM = composeTransform(pvmOx, gy, pvmOz, 0, pvmRotY, 0);

    const brushedTex = createBrushedSteelTex();
    if (brushedTex) this.track(brushedTex);
    const brushedSteelMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(brushedTex ? { map: brushedTex } : {}),
        color: 0xeef3f8,
        metalness: 0.92,
        roughness: 0.19,
        envMapIntensity: 1.7,
      }),
    );

    const graniteTex = createGranitePlazaTex();
    if (graniteTex) this.track(graniteTex);
    const graniteDeckMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(graniteTex ? { map: graniteTex } : {}),
        color: graniteTex ? 0xf2f3f5 : 0xc2c5ca,
        roughness: 0.80,
        metalness: 0.06,
      }),
    );
    const vPvmMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.12 }),
    );
    const glassRailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xaad2ea,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      }),
    );

    const steelPool = new GeoPool();
    const granitePool = new GeoPool();
    const glassRailPool = new GeoPool();
    const vPool = new VColorPool();

    // --- A. ONE Gigantic 30 m Diameter Brushed Stainless-Steel Ring (L'Anneau) ---
    // Center at lx = -0.2, lz = +11.6 (8.1 m clear of Rue Cathcart asphalt, 1.65 m proud of flanking
    // 35 m PVM tower fronts at lz = +13.25..13.48). Bottom edge at gy + 6.85 m (+3.25 m headroom above
    // the 3.60 m elevated Esplanade deck), rising to gy + 38.75 m directly framing McGill College Ave!
    const ringCx = -0.2;
    const ringCy = 22.8;
    const ringCz = 11.6;
    const ringM = composeTransform(ringCx, ringCy, ringCz).premultiply(pvmM);

    const ringGeo = new THREE.TorusGeometry(15.0, 0.95, 24, 96);
    steelPool.addOwned(brushedSteelMat, ringGeo, ringM);

    // 4 structural brushed-steel suspension anchor struts & collars (Claude Cormier + Franz Knoll
    // 4-point lateral suspension into the flanking 2 PVM & 3 PVM modernist tower facades!)
    const collarTpl = new THREE.TorusGeometry(1.04, 0.11, 8, 20);
    const strutTpl = new THREE.CylinderGeometry(0.18, 0.22, 2.75, 10);
    strutTpl.rotateX(Math.PI * 0.5);
    for (const side of [-1, 1] as const) {
      for (const vSign of [-1, 1] as const) {
        const theta = vSign * 0.20;
        const ax = ringCx + side * Math.cos(theta) * 15.0;
        const ay = ringCy + Math.sin(theta) * 15.0;
        // Strut projecting back (+lz) cleanly into the flanking PVM tower front wall (lz = +13.4)
        steelPool.addGeo(brushedSteelMat, strutTpl, composeTransform(ax, ay, ringCz + 1.35).premultiply(pvmM));
        // Anchor mounting flange plate on the PVM facade
        steelPool.addBox(brushedSteelMat, 0.95, 0.95, 0.32, ax, ay, ringCz + 2.55, 0, 0, 0, pvmM);
        // Slim structural collar around the torus tube at the suspension pin
        steelPool.addGeo(
          brushedSteelMat,
          collarTpl,
          composeTransform(ax, ay, ringCz, Math.PI * 0.5, 0, side * theta).premultiply(pvmM),
        );
      }
    }
    collarTpl.dispose();
    strutTpl.dispose();

    // Subtle twilight-gated bottom dusk accent glow (hidden in bright daylight, softly luminous at dusk!)
    this.ringGlowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe9b8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const innerRimGlow = new THREE.TorusGeometry(13.98, 0.16, 8, 96);
    const bottomArcGlow = new THREE.TorusGeometry(15.0, 1.04, 12, 48, Math.PI * 0.56);
    bottomArcGlow.rotateZ(Math.PI * 1.22); // Centered cleanly at 6 o'clock (bottom arc of the Ring!)
    const mergedRingGlow = this.track(mergeGeometries([innerRimGlow, bottomArcGlow], false, false));
    mergedRingGlow.applyMatrix4(ringM);
    this.ringGlowMesh = new THREE.Mesh(mergedRingGlow, this.ringGlowMat);
    this.ringGlowMesh.name = 'montreal-ring-dusk-glow';
    this.ringGlowMesh.visible = false;
    root.add(this.ringGlowMesh);

    // --- B. Grand Walkable Stepped Stone Ramp & Elevated Esplanade Place Ville Marie Podium ---
    // Starts cleanly at lz = +6.5 m (+3.0 m clear of Rue Cathcart asphalt!) and fits cleanly
    // between the two flanking PVM wings (lx = -12.0 .. +11.6 -> 23.6 m wide, zero clipping!).
    const addGraniteSlab = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const box = new THREE.BoxGeometry(w, h, d);
      assignBoxUVs(box, 4.0, 4.0);
      granitePool.addOwned(graniteDeckMat, box, composeTransform(x, y, z).premultiply(pvmM));
    };

    const GRANITE_DARK = 0x5c626b;
    const LIMESTONE_WALL = 0xd6d1c6;
    const CEDAR_BENCH = 0xa9703e;
    const PLANTER_LEAF = 0x3b6e3c;

    // Lower arrival threshold terrace (lz = 6.5 .. 10.0, top y = 0.18 m, deep -2.6 m skirt)
    addGraniteSlab(23.6, 0.24, 3.5, ringCx, 0.06, 8.25);
    vPool.addBox(GRANITE_DARK, 23.8, 2.6, 3.6, ringCx, -1.30, 8.25, 0, 0, 0, pvmM);

    // Grand Monumental Stepped Stone Ramp ("Stramps" & amphitheater seating steps):
    // 15 wide Saint-Marc granite steps ascending smoothly from lz = 10.0 (y = 0.18 m) to lz = 26.0 (y = 3.60 m)
    const stepCount = 15;
    const rampStartZ = 10.0;
    const rampEndZ = 26.0;
    const rampStartY = 0.18;
    const podiumY = 3.60;
    const stepD = (rampEndZ - rampStartZ) / stepCount;
    const stepH = (podiumY - rampStartY) / stepCount;
    for (let i = 0; i < stepCount; i++) {
      const topY = rampStartY + (i + 1) * stepH;
      const sz = rampStartZ + (i + 0.5) * stepD;
      const solidH = topY + 2.4;
      // Honed light-granite tread cap
      addGraniteSlab(23.4, 0.18, stepD + 0.06, ringCx, topY - 0.09, sz);
      // Solid riser mass below tread so zero gaps appear from side angles
      vPool.addBox(0x9ca2aa, 23.3, solidH - 0.18, stepD, ringCx, topY - 0.18 - (solidH - 0.18) * 0.5, sz, 0, 0, 0, pvmM);
      // Alternating warm cedar amphitheater bench seats along the outer 3.5 m flanks (every 2nd step)
      if (i % 2 === 1 && i < stepCount - 1) {
        for (const side of [-1, 1] as const) {
          vPool.addBox(
            CEDAR_BENCH,
            3.5,
            0.14,
            stepD * 1.65,
            ringCx + side * 9.5,
            topY + 0.34,
            sz + stepD * 0.35,
            0,
            0,
            0,
            pvmM,
          );
          vPool.addBox(
            GRANITE_DARK,
            3.4,
            0.30,
            stepD * 1.45,
            ringCx + side * 9.5,
            topY + 0.15,
            sz + stepD * 0.35,
            0,
            0,
            0,
            pvmM,
          );
        }
      }
    }

    // Flanking architectural limestone cheek walls & brushed-stainless handrails ascending the ramp
    const rampSlope = Math.atan2(podiumY - rampStartY, rampEndZ - rampStartZ);
    const rampHyp = Math.hypot(rampEndZ - rampStartZ, podiumY - rampStartY);
    for (const side of [-1, 1] as const) {
      vPool.addBox(
        LIMESTONE_WALL,
        0.72,
        4.4,
        rampEndZ - rampStartZ + 1.0,
        ringCx + side * 11.7,
        1.75,
        (rampStartZ + rampEndZ) * 0.5,
        0,
        0,
        0,
        pvmM,
      );
    }
    for (const rx of [ringCx - 7.2, ringCx, ringCx + 7.2]) {
      // Sloped stainless handrail bar
      steelPool.addBox(
        brushedSteelMat,
        0.07,
        0.07,
        rampHyp,
        rx,
        (rampStartY + podiumY) * 0.5 + 0.96,
        (rampStartZ + rampEndZ) * 0.5,
        -rampSlope,
        0,
        0,
        pvmM,
      );
      // Handrail stanchion posts
      for (let p = 0; p <= 4; p++) {
        const t = p / 4;
        const pz = rampStartZ + t * (rampEndZ - rampStartZ);
        const py = rampStartY + t * (podiumY - rampStartY);
        steelPool.addBox(brushedSteelMat, 0.06, 0.96, 0.06, rx, py + 0.48, pz, 0, 0, 0, pvmM);
      }
    }

    // Elevated Esplanade Place Ville Marie Granite Plaza Podium (y = 3.60 m, solid -4.8 m base skirt):
    // Front bay between flanking towers (lz = 26.0 .. 38.0, w = 23.6 m)
    addGraniteSlab(23.6, 0.30, 12.2, ringCx, podiumY - 0.15, 32.0);
    vPool.addBox(GRANITE_DARK, 23.8, 7.6, 12.2, ringCx, podiumY - 4.1, 32.0, 0, 0, 0, pvmM);
    // Main open Esplanade courtyard behind flanking wings (lz = 38.0 .. 62.0, lx = -20.5 .. +18.5 -> 39.0 m wide!)
    addGraniteSlab(39.0, 0.30, 24.2, -1.0, podiumY - 0.15, 50.0);
    vPool.addBox(GRANITE_DARK, 39.2, 7.6, 24.2, -1.0, podiumY - 4.1, 50.0, 0, 0, 0, pvmM);

    // Dark-granite architectural trim channels, frameless glass balustrades, planters & cedar benches
    vPool.addBox(GRANITE_DARK, 39.4, 0.24, 0.55, -1.0, podiumY + 0.04, 61.9, 0, 0, 0, pvmM);
    glassRailPool.addBox(glassRailMat, 8.2, 1.08, 0.08, -16.2, podiumY + 0.56, 38.1, 0, 0, 0, pvmM);
    glassRailPool.addBox(glassRailMat, 7.0, 1.08, 0.08, 15.0, podiumY + 0.56, 38.1, 0, 0, 0, pvmM);
    glassRailPool.addBox(glassRailMat, 0.08, 1.08, 24.0, -20.4, podiumY + 0.56, 50.0, 0, 0, 0, pvmM);
    glassRailPool.addBox(glassRailMat, 0.08, 1.08, 24.0, 18.4, podiumY + 0.56, 50.0, 0, 0, 0, pvmM);

    // 4 sculptural limestone Esplanade planters + warm cedar benches + sleek lighting bollards
    const planterSpots: ReadonlyArray<[number, number]> = [
      [-14.5, 44.0],
      [12.5, 44.0],
      [-14.5, 56.0],
      [12.5, 56.0],
    ];
    for (const [px, pz] of planterSpots) {
      vPool.addBox(LIMESTONE_WALL, 4.4, 0.72, 2.4, px, podiumY + 0.36, pz, 0, 0, 0, pvmM);
      vPool.addBox(0x3a2e25, 3.9, 0.16, 1.9, px, podiumY + 0.68, pz, 0, 0, 0, pvmM);
      vPool.addBox(PLANTER_LEAF, 3.5, 0.52, 1.5, px, podiumY + 0.96, pz, 0, 0, 0, pvmM);
      vPool.addBox(CEDAR_BENCH, 3.8, 0.12, 0.55, px, podiumY + 0.46, pz - 1.55, 0, 0, 0, pvmM);
    }
    for (const [bx, bz] of [[-9.5, 32.0], [9.1, 32.0], [-11.0, 50.0], [9.0, 50.0]] as const) {
      vPool.addBox(0x262c34, 0.22, 1.05, 0.22, bx, podiumY + 0.52, bz, 0, 0, 0, pvmM);
      vPool.addBox(0xfff1cc, 0.24, 0.18, 0.24, bx, podiumY + 0.96, bz, 0, 0, 0, pvmM);
    }

    // Flush Ring + Esplanade PVM into only 4 lean draw calls (3 in daylight, 4 at dusk!)
    steelPool.flush(root, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    granitePool.flush(root, (o) => this.track(o), { receiveShadow: true });
    vPool.flush(root, vPvmMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    glassRailPool.flush(root, (o) => this.track(o));

    this.group.add(root);
  }

  // =========================================================================
  // 2b. RUE SAINTE-CATHERINE SHOWCASE (merged to ~11 dc total!)
  //     - Refined Centre Eaton de Montréal (705 Rue Sainte-Catherine Ouest)
  //     - Clean modernist Place des Arts Esplanade & Place des Festivals
  //     - Authentic Esplanade Tranquille (1442 Rue Clark: 1,500 m² ice rink +
  //       10 instanced skaters + Les architectes FABG linear pavilion & Café Tranquille)
  //     - UQAM Complexe des sciences & Pavillon Judith-Jasmin brick architecture
  // =========================================================================
  private buildSainteCatherineShowcase(sampleGroundY: (x: number, z: number) => number): void {
    const showcase = new THREE.Group();
    showcase.name = 'sainte-catherine-showcase';

    const vMatteMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
    );
    const graniteTex = createGranitePlazaTex();
    if (graniteTex) this.track(graniteTex);
    const granitePlazaMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(graniteTex ? { map: graniteTex } : {}),
        color: graniteTex ? 0xf2f4f6 : 0xc4c8cd,
        roughness: 0.80,
        metalness: 0.05,
      }),
    );
    const eatonTex = createEatonFacadeTex();
    if (eatonTex) this.track(eatonTex);
    const eatonFacadeMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(eatonTex ? { map: eatonTex } : {}),
        color: eatonTex ? 0xffffff : 0xd9d3c7,
        roughness: 0.36,
        metalness: 0.24,
        envMapIntensity: 1.25,
      }),
    );
    const uqamBrickTex = createUqamBrickTex();
    if (uqamBrickTex) this.track(uqamBrickTex);
    const uqamBrickMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(uqamBrickTex ? { map: uqamBrickTex } : {}),
        color: uqamBrickTex ? 0xffffff : 0x8b4a36,
        roughness: 0.76,
        metalness: 0.08,
      }),
    );
    const curtainGlassTex = createCurtainGlassTex();
    if (curtainGlassTex) this.track(curtainGlassTex);
    const modernGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(curtainGlassTex ? { map: curtainGlassTex } : {}),
        color: curtainGlassTex ? 0xffffff : 0x163554,
        emissive: 0x0d1f36,
        emissiveIntensity: 0.08,
        roughness: 0.14,
        metalness: 0.52,
        envMapIntensity: 1.65,
      }),
    );
    // Warm architectural storefront & Café Tranquille interior glazing (twilight-gated glow!)
    const retailGlassTex = createRetailGlassTex();
    if (retailGlassTex) this.track(retailGlassTex);
    this.marketGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(retailGlassTex ? { map: retailGlassTex } : {}),
        color: retailGlassTex ? 0xffffff : 0x1f364d,
        emissive: 0xffc675,
        emissiveIntensity: 0.06,
        roughness: 0.16,
        metalness: 0.36,
        envMapIntensity: 1.45,
      }),
    );
    const waterMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x162430,
        roughness: 0.06,
        metalness: 0.35,
        envMapIntensity: 1.75,
      }),
    );
    const iceTex = createRefrigeratedIceTex();
    if (iceTex) this.track(iceTex);
    const iceMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(iceTex ? { map: iceTex } : {}),
        color: iceTex ? 0xffffff : 0xdaf0fc,
        emissive: 0x5aaae0,
        emissiveIntensity: 0.10,
        roughness: 0.08,
        metalness: 0.16,
        envMapIntensity: 1.5,
      }),
    );
    this.rinkStringMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffe8b8, toneMapped: false }),
    );

    // Packed 6-sign high-contrast architectural atlas -> 1 single draw call across ALL 5 landmarks!
    const signAtlas = createPackedSignAtlasTex([
      { text: 'CENTRE EATON DE MONTRÉAL', bg: '#101b29', fg: '#f8fafc', accent: '#c9a66b' },
      { text: 'PLACE DES ARTS', bg: '#141820', fg: '#ffffff', accent: '#d6d0c4' },
      { text: 'ESPLANADE TRANQUILLE', bg: '#1b2028', fg: '#f8fafc', accent: '#38bdf8' },
      { text: 'CAFÉ TRANQUILLE', bg: '#2c1e14', fg: '#fef3dc', accent: '#c48a4f' },
      { text: 'UQÀM · COMPLEXE DES SCIENCES', bg: '#005b96', fg: '#ffffff', accent: '#009ee0' },
      { text: 'UQÀM · PAVILLON JUDITH-JASMIN', bg: '#005b96', fg: '#ffffff', accent: '#009ee0' },
    ]);
    if (signAtlas) this.track(signAtlas);
    const signAtlasMat = this.track(
      new THREE.MeshBasicMaterial(signAtlas ? { map: signAtlas } : { color: 0x111827 }),
    );

    const archVPool = new VColorPool();
    const archGeoPool = new GeoPool();
    const signParts: THREE.BufferGeometry[] = [];

    const addBoxTiled = (
      mat: THREE.Material,
      w: number,
      h: number,
      d: number,
      tileW: number,
      tileH: number,
      x: number,
      y: number,
      z: number,
      parentM: THREE.Matrix4,
      rotX = 0,
      rotY = 0,
      rotZ = 0,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      assignBoxUVs(geo, tileW, tileH);
      archGeoPool.addOwned(mat, geo, composeTransform(x, y, z, rotX, rotY, rotZ).premultiply(parentM));
    };

    const addPackedSign = (w: number, h: number, rowIdx: number, worldM: THREE.Matrix4, housingHex = 0x161d26) => {
      archVPool.addBox(housingHex, w, h, 0.38, 0, 0, 0, 0, 0, 0, worldM);
      const face = makeSignFacePairGeo(w, h, 0.38);
      remapUvRow(face, rowIdx, 6);
      face.applyMatrix4(worldM);
      signParts.push(face);
    };

    // -----------------------------------------------------------------------
    // 1. CENTRE EATON DE MONTRÉAL (705 Rue Sainte-Catherine Ouest)
    //    Verified against chunk roads & LOD2: SE corner of McGill College & Ste-Catherine
    //    lx = [16.45..56.55], lz = [6.95..67.15] -> +7.05 m off McGill College, +2.85 m off Ste-Catherine,
    //    +6.35 m off Cathcart; recessed storefront glazing at lx = 17.15 / lz = 7.65 cleanly clears
    //    the underlying LOD2 shell (lx = 17.68 / lz = 8.16) with ZERO z-fighting & ZERO bleed-through!
    // -----------------------------------------------------------------------
    const eatonOx = -236.8;
    const eatonOz = 343.6;
    const eatonRotY = 0.9667;
    const eatonGy = sampleGroundY(-185.3, 334.6);
    const eatonM = composeTransform(eatonOx, eatonGy, eatonOz, 0, eatonRotY, 0);

    const EATON_LIME = 0xe8e5de;
    const EATON_TRIM = 0xd6d1c6;
    const EATON_STEEL = 0x18212d;
    const EATON_GRANITE = 0x464c54;

    // Ground granite foundation plinth (-3.6 to +0.4 m)
    archVPool.addBox(EATON_GRANITE, 40.2, 4.0, 60.2, 36.5, -1.6, 37.05, 0, 0, 0, eatonM);

    // Recessed double-height ground-floor retail arcade vitrines (y = 0.4 .. 6.8 m):
    // Proud of the LOD2 core by +0.50 m yet recessed 0.70 m behind the outer limestone arcade piers!
    addBoxTiled(this.marketGlowMat, 39.2, 6.4, 59.0, 12.8, 6.4, 36.75, 3.6, 37.15, eatonM);
    // Dark granite stallboard kickplate & recessed dark retail header beam
    archVPool.addBox(EATON_GRANITE, 39.3, 0.55, 59.1, 36.75, 0.55, 37.15, 0, 0, 0, eatonM);
    archVPool.addBox(EATON_STEEL, 39.3, 0.45, 59.1, 36.75, 6.55, 37.15, 0, 0, 0, eatonM);

    // Rhythmic pale Montréal limestone arcade piers along Sainte-Catherine (lz = 7.15) & McGill College (lx = 16.65)
    for (let px = 17.15; px <= 56.0; px += 6.45) {
      archVPool.addBox(EATON_LIME, 1.35, 6.8, 1.35, px, 3.6, 7.15, 0, 0, 0, eatonM);
      archVPool.addBox(EATON_LIME, 1.35, 6.8, 1.35, px, 3.6, 66.95, 0, 0, 0, eatonM);
      // Slim dark-bronze retail mullion frame recessed cleanly in front of vitrine glass
      if (px < 54) {
        archVPool.addBox(EATON_STEEL, 0.14, 6.1, 0.22, px + 3.22, 3.55, 7.62, 0, 0, 0, eatonM);
      }
    }
    for (let pz = 14.0; pz <= 61.0; pz += 6.6) {
      archVPool.addBox(EATON_LIME, 1.35, 6.8, 1.35, 16.65, 3.6, pz, 0, 0, 0, eatonM);
      archVPool.addBox(EATON_LIME, 1.35, 6.8, 1.35, 56.35, 3.6, pz, 0, 0, 0, eatonM);
      archVPool.addBox(EATON_STEEL, 0.22, 6.1, 0.14, 17.12, 3.55, pz + 3.3, 0, 0, 0, eatonM);
    }

    // Sleek cantilevered charcoal-steel entrance canopies (strictly inside wide sidewalks, clear of asphalt!)
    // Sainte-Catherine canopy: lz = 5.45..7.25 (+1.35 m clear of Ste-Catherine asphalt!)
    archVPool.addBox(EATON_STEEL, 38.2, 0.52, 1.85, 36.5, 5.95, 6.35, 0, 0, 0, eatonM);
    archVPool.addBox(0xc9a66b, 38.3, 0.09, 0.14, 36.5, 5.68, 5.44, 0, 0, 0, eatonM);
    // McGill College canopy: lx = 14.70..16.75 (+5.3 m clear of McGill College asphalt!)
    archVPool.addBox(EATON_STEEL, 2.05, 0.52, 50.0, 15.72, 5.95, 33.0, 0, 0, 0, eatonM);
    archVPool.addBox(0xc9a66b, 0.14, 0.09, 50.1, 14.70, 5.68, 33.0, 0, 0, 0, eatonM);

    // Main upper Centre Eaton volume (y = 6.8 .. 47.4 m): refined light limestone + crisp dark-blue curtain glass
    addBoxTiled(eatonFacadeMat, 40.1, 40.6, 60.2, 12.5, 14.0, 36.5, 27.1, 37.05, eatonM);

    // Prominent 3-storey crisp dark-blue modern curtain-glass gallery wrapping Ste-Catherine & McGill College
    addBoxTiled(modernGlassMat, 25.0, 12.2, 41.0, 12.0, 12.2, 28.8, 13.0, 27.3, eatonM);
    // Crisp dark anodized vertical & horizontal curtain-wall mullions wrapping the glass gallery
    for (let mx = 16.3; mx <= 41.2; mx += 3.1) {
      archVPool.addBox(EATON_STEEL, 0.16, 12.3, 0.22, mx, 13.0, 6.75, 0, 0, 0, eatonM);
    }
    for (let mz = 7.0; mz <= 47.5; mz += 3.35) {
      archVPool.addBox(EATON_STEEL, 0.22, 12.3, 0.16, 16.25, 13.0, mz, 0, 0, 0, eatonM);
    }
    for (const sy of [10.8, 14.9, 19.0]) {
      archVPool.addBox(0xd4dce4, 25.4, 0.30, 41.4, 28.8, sy, 27.3, 0, 0, 0, eatonM);
    }

    // 3D vertical light-limestone pilasters, horizontal heritage belt courses & Art Deco Le 9e crown parapet
    for (const px of [16.7, 41.4, 56.3]) {
      archVPool.addBox(EATON_LIME, 1.45, 41.0, 1.45, px, 27.2, 7.15, 0, 0, 0, eatonM);
      archVPool.addBox(EATON_LIME, 1.45, 41.0, 1.45, px, 27.2, 66.95, 0, 0, 0, eatonM);
    }
    for (const pz of [48.0, 58.0]) {
      archVPool.addBox(EATON_LIME, 1.35, 41.0, 1.35, 16.65, 27.2, pz, 0, 0, 0, eatonM);
    }
    // Horizontal limestone stringcourses (6.8 m podium, 19.2 m retail gallery, 38.6 m Le 9e frieze, 47.4 m crown)
    for (const by of [6.92, 19.3, 38.8, 47.5]) {
      archVPool.addBox(EATON_TRIM, 40.9, 0.92, 61.0, 36.5, by, 37.05, 0, 0, 0, eatonM);
    }
    // Stepped heritage crown & skylight oculus lantern atop 705 Ste-Catherine
    archVPool.addBox(EATON_LIME, 36.0, 1.6, 54.0, 36.5, 48.2, 37.05, 0, 0, 0, eatonM);
    archGeoPool.addBox(modernGlassMat, 14.5, 2.4, 18.5, 36.5, 49.4, 34.0, 0, 0, 0, eatonM);
    archVPool.addBox(EATON_STEEL, 15.0, 0.35, 19.0, 36.5, 50.65, 34.0, 0, 0, 0, eatonM);

    // Solid collider for Centre Eaton footprint (keeps sidewalks & plazas outside clear)
    {
      const eCos = Math.cos(eatonRotY);
      const eSin = Math.sin(eatonRotY);
      const ex = eatonOx + 36.5 * eCos + 37.05 * eSin;
      const ez = eatonOz - 36.5 * eSin + 37.05 * eCos;
      this.heroColliders.push(this.makeOrientedBoxCollider(ex, ez, 20.1, 30.1, eatonRotY));
    }

    // Clean architectural CENTRE EATON DE MONTRÉAL fascia signs (Ste-Catherine + McGill College facades!)
    addPackedSign(17.6, 1.48, 0, composeTransform(36.5, 6.95, 5.55).premultiply(eatonM));
    addPackedSign(14.4, 1.32, 0, composeTransform(14.70, 6.88, 22.8, 0, Math.PI * 0.5, 0).premultiply(eatonM));

    // -----------------------------------------------------------------------
    // SHARED QUARTIER DES SPECTACLES LOCAL FRAME (origin = desjardins spawn, rotY = 1.020 rad):
    // Local +X runs NE along pedestrian Rue Sainte-Catherine Ouest; local -Z runs NW into the plazas!
    // -----------------------------------------------------------------------
    const qdsOx = 116.6;
    const qdsOz = -198.9;
    const qdsRotY = 1.020;
    const qdsCos = Math.cos(qdsRotY);
    const qdsSin = Math.sin(qdsRotY);
    const qdsToWorldXZ = (lx: number, lz: number): [number, number] => [
      qdsOx + lx * qdsCos + lz * qdsSin,
      qdsOz - lx * qdsSin + lz * qdsCos,
    ];
    const sampleQdsMaxY = (x0: number, x1: number, z0: number, z1: number): number => {
      let maxY = -Infinity;
      for (const lx of [x0, (x0 + x1) * 0.5, x1]) {
        for (const lz of [z0, (z0 + z1) * 0.5, z1]) {
          const [wx, wz] = qdsToWorldXZ(lx, lz);
          const h = sampleGroundY(wx, wz);
          if (h > maxY) maxY = h;
        }
      }
      return maxY;
    };

    // -----------------------------------------------------------------------
    // 2. AUTHENTIC ESPLANADE TRANQUILLE (1,500 m² Outdoor Refrigerated Ice Rink +
    //    Les architectes FABG Linear White Concrete & Aluminum Multi-Story Pavilion +
    //    Warm Mass-Timber Café Tranquille!)
    //    Positioned cleanly on the open Quartier des Spectacles civic square directly framed by
    //    BOTH `Ste-Catherine` (`desjardins`) AND Guidebook `Esplanade Tranquille` (`72.3, -227.6`):
    //    lx = [10.6..40.4], lz = [-98.0..-9.5] -> 0 LOD2 buildings, >= +2.4 m clear of ALL car roads!
    // -----------------------------------------------------------------------
    const espBaseY = sampleQdsMaxY(11.0, 40.0, -70.0, -14.0) + 0.16;
    const espQdsM = composeTransform(qdsOx, espBaseY, qdsOz, 0, qdsRotY, 0);

    // Level Saint-Marc grey granite plaza terrace supporting the 1,500 m² rink & FABG pavilion
    addBoxTiled(granitePlazaMat, 29.8, 0.28, 88.5, 4.0, 4.0, 25.5, -0.14, -53.75, espQdsM);
    archVPool.addBox(0x5c636c, 30.0, 4.4, 88.7, 25.5, -2.46, -53.75, 0, 0, 0, espQdsM);
    // Welcoming stepped granite amphitheater stairs descending gracefully to Sainte-Catherine grade
    const espFrontSteps = 5;
    for (let si = 0; si < espFrontSteps; si++) {
      const sy = -0.34 * (si + 1);
      addBoxTiled(granitePlazaMat, 29.8, 0.28, 0.95, 4.0, 4.0, 25.5, sy, -9.3 + si * 0.48, espQdsM);
    }

    // 1,500 m² Outdoor Refrigerated Ice Skating Rink surface (26.0 m × 56.0 m rounded-corner oval, R = 4.5 m!)
    // Fronts Sainte-Catherine Ouest & Rue Balmoral directly in view of Ste-Catherine & Guidebook spawns!
    const rinkCx = 25.5;
    const rinkCz = -41.5;
    const rinkW = 26.0;
    const rinkL = 56.0;
    const rinkR = 4.5;
    const buildRoundedRectShape = (w: number, l: number, r: number): THREE.Shape => {
      const hw = w * 0.5;
      const hl = l * 0.5;
      const s = new THREE.Shape();
      s.moveTo(-hw + r, -hl);
      s.lineTo(hw - r, -hl);
      s.absarc(hw - r, -hl + r, r, -Math.PI * 0.5, 0, false);
      s.lineTo(hw, hl - r);
      s.absarc(hw - r, hl - r, r, 0, Math.PI * 0.5, false);
      s.lineTo(-hw + r, hl);
      s.absarc(-hw + r, hl - r, r, Math.PI * 0.5, Math.PI, false);
      s.lineTo(-hw, -hl + r);
      s.absarc(-hw + r, -hl + r, r, Math.PI, Math.PI * 1.5, false);
      return s;
    };
    const rinkShape = buildRoundedRectShape(rinkW, rinkL, rinkR);
    const rinkGeo = new THREE.ExtrudeGeometry(rinkShape, { depth: 0.2, bevelEnabled: false, curveSegments: 10 });
    rinkGeo.rotateX(Math.PI * 0.5); // Shape XY -> XZ, depth along -Y
    // Normalize UVs [0..1] across rounded ice surface so Zamboni resurfacing & oval lines map seamlessly!
    {
      const posAttr = rinkGeo.attributes.position as THREE.BufferAttribute;
      const uvs = new Float32Array(posAttr.count * 2);
      for (let i = 0; i < posAttr.count; i++) {
        uvs[i * 2] = (posAttr.getX(i) + rinkW * 0.5) / rinkW;
        uvs[i * 2 + 1] = (posAttr.getZ(i) + rinkL * 0.5) / rinkL;
      }
      rinkGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
    // Ice top sits cleanly at y = +0.22 m (matches base slab + skate contact)
    archGeoPool.addOwned(iceMat, rinkGeo, composeTransform(rinkCx, 0.22, rinkCz).premultiply(espQdsM));
    this.marketGlowMat.emissive.setHex(0xffc97e);

    // Les architectes FABG Pavillon Esplanade Tranquille & Café Tranquille
    // Linear multi-story white prefabricated concrete + white anodized aluminum pavilion spanning the north
    // rim of the rink (lx = 11.2..39.8, lz = -95.0..-73.0) with:
    //  - Recessed ground-floor mullioned curtain glass revealing warm Café Tranquille interior
    //    (espresso counter, oak shelving, warm back wall & hanging Edison pendant globes!)
    //  - Rhythmic ribbed white precast architectural concrete vertical fins/pilasters
    //  - Dramatic cantilevered 2nd/3rd story warm CLT slatted timber soffit & exposed glulam beams
    //  - Exterior architectural staircase + glass balcony railing overlooking the skaters
    //  - Rooftop louvered anodized mechanical penthouse screen & planted sedum green roof
    const FABG_CONCRETE = 0xf0efe9;
    const FABG_ALUM = 0xf6f7f9;
    const FABG_MULLION = 0x1a2029;
    const CLT_TIMBER = 0xc48a4f;
    const CLT_WARM = 0x9c6434;
    const CLT_DARK = 0x6f4321;
    const GREEN_ROOF = 0x3e6d43;
    const GREEN_MOSS = 0x52824b;

    const pavZ = -81.5;
    // Solid structural back wall & deep end shear walls (with architectural horizontal reveal grooves)
    archVPool.addBox(FABG_CONCRETE, 28.6, 11.4, 0.95, 25.5, 5.7, pavZ - 5.6, 0, 0, 0, espQdsM);
    archVPool.addBox(FABG_CONCRETE, 1.15, 11.4, 12.0, 11.4, 5.7, pavZ, 0, 0, 0, espQdsM);
    archVPool.addBox(FABG_CONCRETE, 1.15, 11.4, 12.0, 39.6, 5.7, pavZ, 0, 0, 0, espQdsM);
    // Ribbed white precast concrete architectural vertical fins along both end walls
    for (let fz = -4.5; fz <= 4.5; fz += 2.25) {
      archVPool.addBox(FABG_ALUM, 0.28, 11.2, 0.36, 10.75, 5.7, pavZ + fz, 0, 0, 0, espQdsM);
      archVPool.addBox(FABG_ALUM, 0.28, 11.2, 0.36, 40.25, 5.7, pavZ + fz, 0, 0, 0, espQdsM);
    }

    // Ground floor Café Tranquille interior visible behind recessed transparent curtain glass!
    archVPool.addBox(CLT_WARM, 26.8, 4.1, 0.6, 25.5, 2.05, pavZ - 4.7, 0, 0, 0, espQdsM); // Warm cedar back wall
    // Long white-oak & marble espresso counter facing the rink promenade
    archVPool.addBox(CLT_DARK, 12.0, 1.05, 0.95, 22.0, 0.52, pavZ - 1.4, 0, 0, 0, espQdsM);
    archVPool.addBox(0xece8df, 12.2, 0.10, 1.10, 22.0, 1.08, pavZ - 1.4, 0, 0, 0, espQdsM);
    // Back wood menu shelving bars
    for (const sy of [1.9, 2.6, 3.3]) {
      archVPool.addBox(CLT_TIMBER, 10.6, 0.08, 0.42, 22.0, sy, pavZ - 4.25, 0, 0, 0, espQdsM);
    }
    // Warm glowing interior lobby wash behind glass foyer + recessed mullioned ground curtain wall
    addBoxTiled(this.marketGlowMat, 27.2, 4.0, 0.35, 9.0, 4.0, 25.5, 2.05, pavZ - 0.1, espQdsM);
    addBoxTiled(modernGlassMat, 27.2, 4.05, 0.16, 9.0, 4.05, 25.5, 2.1, pavZ + 4.85, espQdsM);
    for (let gx = 13.0; gx <= 38.0; gx += 2.5) {
      archVPool.addBox(FABG_MULLION, 0.11, 4.15, 0.22, gx, 2.1, pavZ + 4.92, 0, 0, 0, espQdsM);
    }
    archVPool.addBox(FABG_MULLION, 27.4, 0.16, 0.24, 25.5, 4.08, pavZ + 4.92, 0, 0, 0, espQdsM);
    // Rhythmic ribbed white precast concrete structural front colonnade piers
    for (let px = 14.5; px <= 36.5; px += 5.5) {
      archVPool.addBox(FABG_CONCRETE, 0.72, 4.35, 1.15, px, 2.18, pavZ + 5.75, 0, 0, 0, espQdsM);
      archVPool.addBox(FABG_ALUM, 0.26, 4.35, 0.28, px, 2.18, pavZ + 6.38, 0, 0, 0, espQdsM);
    }

    // Dramatic cantilevered upper linear 2nd & 3rd story white precast concrete + aluminum volume (y = 4.3..11.8 m)
    archVPool.addBox(FABG_CONCRETE, 29.8, 0.62, 14.4, 25.5, 4.55, pavZ + 0.9, 0, 0, 0, espQdsM);
    // Slatted warm CLT cross-laminated timber soffit & exposed projecting glulam beams under cantilever!
    for (let bx = 12.2; bx <= 38.8; bx += 2.22) {
      archVPool.addBox(CLT_DARK, 0.24, 0.42, 13.8, bx, 4.05, pavZ + 0.85, 0, 0, 0, espQdsM);
    }
    for (let sz = pavZ - 5.2; sz <= pavZ + 7.2; sz += 0.9) {
      archVPool.addBox(CLT_TIMBER, 28.6, 0.12, 0.56, 25.5, 4.22, sz, 0, 0, 0, espQdsM);
    }
    archVPool.addBox(CLT_WARM, 26.8, 5.2, 1.8, 25.5, 7.45, pavZ - 3.6, 0, 0, 0, espQdsM);
    archVPool.addBox(CLT_TIMBER, 28.2, 0.36, 12.8, 25.5, 10.18, pavZ + 0.6, 0, 0, 0, espQdsM);
    // Panoramic rink-facing Café Tranquille curtain glass (warm dusk glow + crisp mullions!)
    addBoxTiled(this.marketGlowMat, 27.8, 5.3, 12.2, 10.5, 5.3, 25.5, 7.45, pavZ + 0.7, espQdsM);
    for (let mx = 12.2; mx <= 38.8; mx += 2.22) {
      archVPool.addBox(FABG_MULLION, 0.14, 5.4, 0.20, mx, 7.45, pavZ + 6.86, 0, 0, 0, espQdsM);
    }
    archVPool.addBox(FABG_MULLION, 28.0, 0.16, 0.22, 25.5, 7.4, pavZ + 6.86, 0, 0, 0, espQdsM);

    // Exterior architectural stair & glass balcony railing along east flank & rink-facing deck!
    archVPool.addBox(FABG_MULLION, 28.6, 0.10, 0.10, 25.5, 5.95, pavZ + 7.98, 0, 0, 0, espQdsM);
    for (let sx = 12.0; sx <= 39.0; sx += 3.0) {
      archVPool.addBox(FABG_MULLION, 0.08, 1.15, 0.08, sx, 5.40, pavZ + 7.98, 0, 0, 0, espQdsM);
    }
    // East exterior steel stair flight rising from skate deck (y = 0.2) to balcony (y = 4.6)
    for (let st = 0; st < 12; st++) {
      const f = (st + 0.5) / 12;
      archVPool.addBox(FABG_MULLION, 1.55, 0.14, 0.44, 40.9, 0.2 + f * 4.3, pavZ + 6.2 - f * 8.4, 0, 0, 0, espQdsM);
    }
    archVPool.addBox(FABG_MULLION, 0.12, 0.16, 9.4, 41.65, 2.9, pavZ + 2.0, 0.47, 0, 0, espQdsM);
    archVPool.addBox(FABG_MULLION, 0.12, 0.16, 9.4, 40.15, 2.9, pavZ + 2.0, 0.47, 0, 0, espQdsM);

    // Crisp white anodized aluminum linear upper fascia, sedum green roof & louvered rooftop mechanical screen!
    archVPool.addBox(FABG_ALUM, 30.0, 1.55, 14.6, 25.5, 11.12, pavZ + 0.9, 0, 0, 0, espQdsM);
    archVPool.addBox(GREEN_ROOF, 27.6, 0.36, 11.8, 25.5, 11.92, pavZ + 0.6, 0, 0, 0, espQdsM);
    for (const [gx, gz, gw, gd] of [
      [18.0, pavZ + 1.2, 5.2, 3.6],
      [32.5, pavZ - 1.6, 6.0, 3.2],
      [25.2, pavZ + 3.2, 4.4, 2.6],
    ]) {
      archVPool.addBox(GREEN_MOSS, gw, 0.28, gd, gx, 12.16, gz, 0, 0, 0, espQdsM);
    }
    // Louvered rooftop mechanical penthouse screen
    archVPool.addBox(0x3a414a, 9.2, 1.85, 5.2, 25.5, 12.82, pavZ - 2.6, 0, 0, 0, espQdsM);
    for (let lx = 21.6; lx <= 29.4; lx += 0.98) {
      archVPool.addBox(0xc8cfd8, 0.12, 1.7, 5.4, lx, 12.82, pavZ - 2.6, 0, 0, 0, espQdsM);
    }

    // Warm cedar skate-lacing promenade deck between the FABG pavilion and the ice rink
    archVPool.addBox(CLT_TIMBER, 28.4, 0.14, 3.8, 25.5, 0.08, -72.8, 0, 0, 0, espQdsM);

    // Solid colliders for FABG Pavilion + all 4 skating rink dasher board perimeter walls!
    {
      const [pWx, pWz] = qdsToWorldXZ(25.5, pavZ);
      this.heroColliders.push(this.makeOrientedBoxCollider(pWx, pWz, 14.8, 7.0, qdsRotY));
      const [rNorthW, rNorthZ] = qdsToWorldXZ(rinkCx, rinkCz - rinkL * 0.5);
      const [rSouthW, rSouthZ] = qdsToWorldXZ(rinkCx, rinkCz + rinkL * 0.5);
      const [rEastW, rEastZ] = qdsToWorldXZ(rinkCx + rinkW * 0.5, rinkCz);
      const [rWestW, rWestZ] = qdsToWorldXZ(rinkCx - rinkW * 0.5, rinkCz);
      this.heroColliders.push(
        this.makeOrientedBoxCollider(rNorthW, rNorthZ, rinkW * 0.5, 0.55, qdsRotY),
        this.makeOrientedBoxCollider(rSouthW, rSouthZ, rinkW * 0.5, 0.55, qdsRotY),
        this.makeOrientedBoxCollider(rEastW, rEastZ, 0.55, rinkL * 0.5, qdsRotY),
        this.makeOrientedBoxCollider(rWestW, rWestZ, 0.55, rinkL * 0.5, qdsRotY),
      );
    }

    // Clean architectural ESPLANADE TRANQUILLE & CAFÉ TRANQUILLE fascia signage facing the rink & Ste-Catherine!
    // Solid matte dark bezel behind upper sign prevents panoramic glass bloom from bleeding across white lettering.
    archVPool.addBox(0x111820, 17.5, 1.66, 0.52, 25.5, 11.15, pavZ + 8.28, 0, 0, 0, espQdsM);
    addPackedSign(16.6, 1.34, 2, composeTransform(25.5, 11.15, pavZ + 8.58).premultiply(espQdsM), 0x111820);
    addPackedSign(11.5, 1.05, 3, composeTransform(25.5, 4.55, pavZ + 8.22).premultiply(espQdsM), 0x2c1e14);
    // Sleek white-concrete Sainte-Catherine corner welcome monolith at the south-east plaza entrance
    archVPool.addBox(FABG_CONCRETE, 8.8, 2.5, 0.65, 25.5, 1.25, -10.8, 0, 0, 0, espQdsM);
    addPackedSign(8.2, 1.15, 2, composeTransform(25.5, 1.85, -10.42).premultiply(espQdsM));

    // -----------------------------------------------------------------------
    // 3. CLEAN MODERNIST PLACE DES ARTS PLAZA & COLONNADE
    //    lx = [104..182], lz = [-56..-8.5] -> +51.8 m clear of car roads, 0 LOD2 overlap on front Esplanade!
    // -----------------------------------------------------------------------
    const pdaLowerY = sampleQdsMaxY(105, 181, -18.5, -8.5) + 0.12;
    const pdaUpperY = Math.max(pdaLowerY + 1.15, sampleQdsMaxY(105, 181, -37.5, -18.5) + 0.25);
    const pdaLowerM = composeTransform(qdsOx, pdaLowerY, qdsOz, 0, qdsRotY, 0);
    const pdaUpperM = composeTransform(qdsOx, pdaUpperY, qdsOz, 0, qdsRotY, 0);

    // Lower granite Esplanade promenade bordering Sainte-Catherine (lx = 104..182, lz = -18.5..-8.5)
    addBoxTiled(granitePlazaMat, 78.0, 0.26, 10.2, 4.0, 4.0, 143.0, -0.13, -13.5, pdaLowerM);
    archVPool.addBox(0x5c636c, 78.2, 3.0, 10.4, 143.0, -1.72, -13.5, 0, 0, 0, pdaLowerM);

    // Wide minimalist Saint-Marc granite steps rising from lower promenade to upper Place des Arts Esplanade
    const pdaSteps = 5;
    for (let si = 0; si < pdaSteps; si++) {
      const t = (si + 1) / pdaSteps;
      const sy = pdaLowerY + t * (pdaUpperY - pdaLowerY);
      const sm = composeTransform(qdsOx, sy, qdsOz, 0, qdsRotY, 0);
      addBoxTiled(granitePlazaMat, 74.0, 0.22, 0.85, 4.0, 4.0, 143.0, -0.11, -18.2 - si * 0.72, sm);
    }

    // Upper elevated Esplanade de la Place des Arts granite deck (lx = 104..182, lz = -37.5..-20.8)
    addBoxTiled(granitePlazaMat, 78.0, 0.30, 17.5, 4.0, 4.0, 143.0, -0.15, -29.2, pdaUpperM);
    archVPool.addBox(0x5c636c, 78.2, 4.2, 17.7, 143.0, -2.35, -29.2, 0, 0, 0, pdaUpperM);

    // Iconic Black-Granite Reflecting Pool & Flush Triangular Glass Skylight Prism (matches real PDA photo!)
    archVPool.addBox(0x1b2026, 36.0, 0.28, 12.6, 146.0, 0.08, -28.0, 0, 0, 0, pdaUpperM);
    archGeoPool.addBox(waterMat, 34.4, 0.08, 11.2, 146.0, 0.21, -28.0, 0, 0, 0, pdaUpperM);
    // Flush low-profile extruded glass skylight prism rising cleanly from the black-granite basin (zero gap!)
    const skyTri = new THREE.Shape();
    skyTri.moveTo(-3.2, 0);
    skyTri.lineTo(3.2, 0);
    skyTri.lineTo(0, 1.75);
    skyTri.closePath();
    const skyGlassGeo = new THREE.ExtrudeGeometry(skyTri, { depth: 11.2, bevelEnabled: false });
    skyGlassGeo.rotateY(Math.PI * 0.5);
    skyGlassGeo.translate(-5.6, 0.16, 0);
    archGeoPool.addOwned(modernGlassMat, skyGlassGeo, composeTransform(150.0, 0, -28.0).premultiply(pdaUpperM));
    archVPool.addBox(0x1b2129, 11.4, 0.14, 0.18, 150.0, 1.92, -28.0, 0, 0, 0, pdaUpperM);
    archVPool.addBox(0x1b2129, 11.4, 0.20, 6.6, 150.0, 0.22, -28.0, 0, 0, 0, pdaUpperM);
    // Architectural planters along Esplanade border
    for (const px of [112.0, 124.0, 168.0, 177.0]) {
      archVPool.addBox(0x3a4048, 2.6, 0.85, 2.6, px, 0.42, -23.5, 0, 0, 0, pdaUpperM);
      archVPool.addBox(0x3b6e3c, 2.2, 0.48, 2.2, px, 0.96, -23.5, 0, 0, 0, pdaUpperM);
    }

    // Modernist Place des Arts Cultural Pavilion & Travertine Colonnade (lx = 118..176, lz = -56..-36)
    const PDA_TRAV = 0xd9d3c6;
    const PDA_CEDAR = 0x9c6538;
    archVPool.addBox(0x525861, 58.0, 4.5, 20.5, 147.0, -2.2, -46.2, 0, 0, 0, pdaUpperM);
    // Warm glazed modernist concert foyer core (cleanly masks underlying LOD2 terrace stubs)
    archGeoPool.addBox(this.atriumGlowMat!, 54.0, 13.6, 17.8, 147.0, 6.9, -46.4, 0, 0, 0, pdaUpperM);
    // 9 slender modernist fluted travertine columns framing the Esplanade colonnade
    for (let cxCol = 121.0; cxCol <= 173.0; cxCol += 6.5) {
      archVPool.addBox(PDA_TRAV, 0.82, 13.8, 0.88, cxCol, 6.9, -37.1, 0, 0, 0, pdaUpperM);
    }
    // Crisp horizontal cantilevered travertine roof canopy + rich warm cedar ceiling soffit + upper clerestory
    archVPool.addBox(PDA_TRAV, 59.0, 1.75, 22.0, 147.0, 14.65, -45.8, 0, 0, 0, pdaUpperM);
    archVPool.addBox(PDA_CEDAR, 57.6, 0.36, 20.8, 147.0, 13.62, -45.8, 0, 0, 0, pdaUpperM);
    archVPool.addBox(0xcfc9bc, 38.0, 5.4, 14.0, 147.0, 18.2, -48.5, 0, 0, 0, pdaUpperM);
    addPackedSign(22.0, 2.05, 1, composeTransform(147.0, 14.85, -34.55).premultiply(pdaUpperM));
    {
      const [pdaWx, pdaWz] = qdsToWorldXZ(147.0, -46.2);
      this.heroColliders.push(this.makeOrientedBoxCollider(pdaWx, pdaWz, 29.0, 10.2, qdsRotY));
    }

    // -----------------------------------------------------------------------
    // 4. QUARTIER DES SPECTACLES · CLARK TERRACE (1442 Rue Clark civic granite terrace
    //    connecting Rue Sainte-Catherine Ouest directly toward UQAM Complexe des sciences!)
    //    lx = [302.5..342.5], lz = [-130.0..-9.0] -> 0 LOD2 buildings, >= +2.2 m clear of ALL car roads!
    // -----------------------------------------------------------------------
    const clarkY = sampleQdsMaxY(303.0, 342.0, -129.0, -10.0) + 0.16;
    const clarkM = composeTransform(qdsOx, clarkY, qdsOz, 0, qdsRotY, 0);
    addBoxTiled(granitePlazaMat, 40.0, 0.28, 121.0, 4.0, 4.0, 322.5, -0.14, -69.5, clarkM);
    archVPool.addBox(0x5c636c, 40.2, 3.4, 121.2, 322.5, -1.96, -69.5, 0, 0, 0, clarkM);
    // Modernist linear architectural granite planters, cedar bench decks & dark reflecting water channel
    archVPool.addBox(0x262c35, 14.0, 0.22, 46.0, 324.0, 0.08, -46.0, 0, 0, 0, clarkM);
    archGeoPool.addBox(waterMat, 12.8, 0.08, 44.6, 324.0, 0.18, -46.0, 0, 0, 0, clarkM);
    for (const tz of [-102.0, -82.0, -20.0]) {
      archVPool.addBox(CLT_TIMBER, 18.0, 0.46, 3.4, 322.5, 0.23, tz, 0, 0, 0, clarkM);
      archVPool.addBox(0x3a4048, 3.2, 0.78, 3.2, 308.0, 0.39, tz, 0, 0, 0, clarkM);
      archVPool.addBox(GREEN_ROOF, 2.7, 0.48, 2.7, 308.0, 0.90, tz, 0, 0, 0, clarkM);
    }

    // -----------------------------------------------------------------------
    // 5. UQAM ARCHITECTURAL PRESENCE (Complexe des sciences & Pavillon Judith-Jasmin)
    //    Strictly OFF all car roadways!
    // -----------------------------------------------------------------------
    // 5a. UQAM · Complexe des sciences Pierre-Dansereau (directly north of Clark Terrace across De Montigny!)
    //     lx = [272..336], lz = [-188..-152] -> 0 LOD2 buildings, +5.5 m clear of Saint-Urbain, Clark & De Montigny!
    const uqamSciY = sampleQdsMaxY(273, 335, -187, -153) + 0.16;
    const uqamSciM = composeTransform(qdsOx, uqamSciY, qdsOz, 0, qdsRotY, 0);

    const UQAM_CONC = 0xcac5bc;
    const UQAM_BRICK_TRIM = 0x7c3f2d;

    // University brick & granite forecourt terrace
    addBoxTiled(granitePlazaMat, 64.0, 0.28, 36.0, 4.0, 4.0, 304.0, -0.14, -170.0, uqamSciM);
    archVPool.addBox(0x5c626a, 64.2, 3.2, 36.2, 304.0, -1.85, -170.0, 0, 0, 0, uqamSciM);

    // 5-storey warm earthy Montréal terracotta-brown brick & brutalist concrete academic wing (h = 21.5 m)
    addBoxTiled(modernGlassMat, 52.0, 4.6, 24.0, 12.0, 4.6, 304.0, 2.3, -171.5, uqamSciM);
    for (let ux = 278.0; ux <= 330.0; ux += 6.5) {
      archVPool.addBox(UQAM_BRICK_TRIM, 1.15, 4.8, 1.25, ux, 2.4, -159.0, 0, 0, 0, uqamSciM);
    }
    addBoxTiled(uqamBrickMat, 56.0, 16.8, 26.5, 13.0, 13.0, 304.0, 13.2, -172.0, uqamSciM);
    // Bold brutalist exposed architectural concrete slab bands & mechanical crown
    archVPool.addBox(UQAM_CONC, 57.2, 1.15, 27.5, 304.0, 5.1, -172.0, 0, 0, 0, uqamSciM);
    archVPool.addBox(UQAM_CONC, 57.2, 1.25, 27.5, 304.0, 21.7, -172.0, 0, 0, 0, uqamSciM);
    archVPool.addBox(UQAM_BRICK_TRIM, 34.0, 3.2, 16.0, 304.0, 23.8, -173.0, 0, 0, 0, uqamSciM);

    // Cantilevered glass-prow science entrance atrium facing QDS & Esplanade (echoing Pavillon PK!)
    addBoxTiled(modernGlassMat, 18.0, 18.5, 7.5, 10.0, 14.0, 318.0, 10.6, -158.0, uqamSciM);
    archVPool.addBox(0x1f2731, 18.4, 0.5, 7.9, 318.0, 20.0, -158.0, 0, 0, 0, uqamSciM);
    for (let mx = 310.0; mx <= 326.0; mx += 4.0) {
      archVPool.addBox(0x1f2731, 0.22, 19.6, 0.26, mx, 10.0, -154.2, 0, 0, 0, uqamSciM);
    }
    addPackedSign(20.0, 1.85, 4, composeTransform(296.0, 5.25, -158.1).premultiply(uqamSciM), 0x004a7c);
    {
      const [uWx, uWz] = qdsToWorldXZ(304.0, -172.0);
      this.heroColliders.push(this.makeOrientedBoxCollider(uWx, uWz, 28.0, 13.5, qdsRotY));
    }

    // 5b. UQAM · Pavillon Judith-Jasmin / Place Pasteur (405 Rue Sainte-Catherine Est)
    //     origin = (587.5, -971.6), rotY = 1.014, lx = [50..88], lz = [-30.5..-11.0] -> +6.35 m clear of Ste-Cath Est!
    const jjOx = 587.5;
    const jjOz = -971.6;
    const jjRotY = 1.014;
    const jjGy = sampleGroundY(606.1, -1041.3) + 0.16;
    const jjM = composeTransform(jjOx, jjGy, jjOz, 0, jjRotY, 0);

    addBoxTiled(granitePlazaMat, 38.0, 0.26, 19.5, 4.0, 4.0, 69.0, -0.13, -20.75, jjM);
    archVPool.addBox(0x5c626a, 38.2, 2.8, 19.7, 69.0, -1.65, -20.75, 0, 0, 0, jjM);
    // Warm earthy brown-terracotta brick brutalist Agora entrance portal & stepped campus plaza
    addBoxTiled(uqamBrickMat, 28.0, 10.6, 12.2, 12.0, 10.6, 69.0, 5.4, -24.2, jjM);
    addBoxTiled(this.marketGlowMat, 15.0, 5.8, 1.2, 10.0, 5.8, 69.0, 3.0, -18.0, jjM);
    archVPool.addBox(UQAM_CONC, 29.0, 0.95, 13.0, 69.0, 10.9, -24.2, 0, 0, 0, jjM);
    archVPool.addBox(UQAM_BRICK_TRIM, 5.4, 0.85, 2.2, 56.0, 0.42, -13.2, 0, 0, 0, jjM);
    archVPool.addBox(UQAM_BRICK_TRIM, 5.4, 0.85, 2.2, 82.0, 0.42, -13.2, 0, 0, 0, jjM);
    addPackedSign(18.5, 1.75, 5, composeTransform(69.0, 10.95, -17.55).premultiply(jjM), 0x004a7c);
    {
      const jjCos = Math.cos(jjRotY);
      const jjSin = Math.sin(jjRotY);
      const jWx = jjOx + 69.0 * jjCos + -24.2 * jjSin;
      const jWz = jjOz - 69.0 * jjSin + -24.2 * jjCos;
      this.heroColliders.push(this.makeOrientedBoxCollider(jWx, jWz, 14.2, 6.2, jjRotY));
    }

    // Flush ALL always-visible downtown showcase volumes (7 lean draw calls total!)
    archVPool.flush(showcase, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    archGeoPool.flush(showcase, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    showcase.add(new THREE.Mesh(this.track(mergeGeometries(signParts, true, false)), signAtlasMat));

    // -----------------------------------------------------------------------
    // 6. DISTANCE-CULLED ESPLANADE TRANQUILLE RINK DETAILS & 10 SKATERS (5 dc, culled > 600 m!)
    //    Local origin = exact center of the 1,500 m² ice skating rink (lx = 25.5, lz = -41.5)
    // -----------------------------------------------------------------------
    const [rinkWx, rinkWz] = qdsToWorldXZ(rinkCx, rinkCz);
    const espMicro = new THREE.Group();
    espMicro.name = 'esplanade-tranquille-micro';
    espMicro.position.set(rinkWx, espBaseY, rinkWz);
    espMicro.rotation.y = qdsRotY;
    this.esplanadeMicroGroup = espMicro;

    const microVPool = new VColorPool();
    const shieldPool = new GeoPool();
    const bulbParts: THREE.BufferGeometry[] = [];
    const shieldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd8effc,
        roughness: 0.12,
        metalness: 0.18,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );

    // Rounded-corner architectural white dasher boards around the 26 m × 56 m skating rink (R = 4.5 m!)
    // Clean brushed-aluminum top rail, slate-blue kickplate, steel-stanchion clear acrylic shields.
    const halfW = rinkW * 0.5;
    const halfL = rinkL * 0.5;
    const straightW = rinkW - rinkR * 2;
    const straightL = rinkL - rinkR * 2;
    const addDasherSeg = (ax: number, az: number, bx: number, bz: number, withShield: boolean): void => {
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const yaw = -Math.atan2(bz - az, bx - ax);
      microVPool.addBox(0xf3f5f8, len + 0.08, 1.04, 0.28, mx, 0.62, mz, 0, yaw, 0);
      microVPool.addBox(0xcbd5e1, len + 0.12, 0.1, 0.34, mx, 1.18, mz, 0, yaw, 0);
      microVPool.addBox(0x224878, len + 0.1, 0.18, 0.32, mx, 0.16, mz, 0, yaw, 0);
      if (withShield) {
        shieldPool.addBox(shieldMat, len, 1.05, 0.05, mx, 1.72, mz, 0, yaw, 0);
        // Steel stanchion posts framing acrylic shield panels
        microVPool.addBox(0x475569, 0.08, 1.08, 0.1, ax, 1.72, az, 0, yaw, 0);
      }
    };
    // Straight side runs + south end + north end (with 3.6 m skater-entry gap centered at x = 0)
    addDasherSeg(-halfW - 0.14, -halfL + rinkR, -halfW - 0.14, halfL - rinkR, false);
    addDasherSeg(halfW + 0.14, -halfL + rinkR, halfW + 0.14, halfL - rinkR, false);
    addDasherSeg(-halfW + rinkR, halfL + 0.14, halfW - rinkR, halfL + 0.14, true);
    addDasherSeg(-halfW + rinkR, -halfL - 0.14, -1.8, -halfL - 0.14, true);
    addDasherSeg(1.8, -halfL - 0.14, halfW - rinkR, -halfL - 0.14, true);
    // 4 smooth quarter-circle corner arcs (6 chord segments per corner, R = 4.64 m!)
    const arcSegs = 6;
    const boardR = rinkR + 0.14;
    const corners: ReadonlyArray<[number, number, number]> = [
      [halfW - rinkR, -halfL + rinkR, -Math.PI * 0.5],
      [halfW - rinkR, halfL - rinkR, 0],
      [-halfW + rinkR, halfL - rinkR, Math.PI * 0.5],
      [-halfW + rinkR, -halfL + rinkR, Math.PI],
    ];
    for (const [ccx, ccz, aStart] of corners) {
      for (let k = 0; k < arcSegs; k++) {
        const a0 = aStart + (k / arcSegs) * Math.PI * 0.5;
        const a1 = aStart + ((k + 1) / arcSegs) * Math.PI * 0.5;
        addDasherSeg(
          ccx + Math.cos(a0) * boardR,
          ccz + Math.sin(a0) * boardR,
          ccx + Math.cos(a1) * boardR,
          ccz + Math.sin(a1) * boardR,
          true,
        );
      }
    }
    void straightW;
    void straightL;

    // 6 tapered angled dark-graphite lighting masts with dual floodlight heads & warm catenary festoon lights
    const mastGeo = new THREE.CylinderGeometry(0.08, 0.18, 9.2, 8);
    const bulbGeo = new THREE.SphereGeometry(0.14, 6, 6);
    const mastCoords: ReadonlyArray<[number, number, number]> = [
      [-halfW - 0.95, -halfL + 4.5, -0.09],
      [halfW + 0.95, -halfL + 4.5, 0.09],
      [-halfW - 0.95, 0.0, -0.09],
      [halfW + 0.95, 0.0, 0.09],
      [-halfW - 0.95, halfL - 4.5, -0.09],
      [halfW + 0.95, halfL - 4.5, 0.09],
    ];
    const mastTops: Array<[number, number, number]> = [];
    for (const [mx, mz, tiltZ] of mastCoords) {
      microVPool.add(mastGeo, 0x1d232b, composeTransform(mx, 4.55, mz, 0, 0, tiltZ));
      const tx = mx - Math.sin(tiltZ) * 4.55;
      const ty = 8.95;
      mastTops.push([tx, ty, mz]);
      // Dual angled architectural floodlight fixture heads
      microVPool.addBox(0x111827, 0.48, 0.22, 0.36, tx, ty, mz - 0.28, 0, 0, tiltZ * 3);
      microVPool.addBox(0x111827, 0.48, 0.22, 0.36, tx, ty, mz + 0.28, 0, 0, tiltZ * 3);
      const floodL = bulbGeo.clone();
      floodL.scale(1.2, 0.6, 1.0);
      floodL.translate(tx + (tiltZ < 0 ? 0.16 : -0.16), ty - 0.12, mz - 0.28);
      const floodR = floodL.clone();
      floodR.translate(0, 0, 0.56);
      bulbParts.push(floodL, floodR);
    }
    mastGeo.dispose();

    // Warm Edison pendant globes suspended right under the Café Tranquille cantilevered timber soffit
    for (let px = -11.5; px <= 11.5; px += 4.6) {
      const pGlobe = bulbGeo.clone();
      pGlobe.scale(1.15, 1.15, 1.15);
      pGlobe.translate(px, 3.65, -35.8);
      bulbParts.push(pGlobe);
    }

    const wirePairs: ReadonlyArray<[number, number]> = [
      [0, 1],
      [2, 3],
      [4, 5],
      [0, 3],
      [2, 5],
      [1, 2],
    ];
    for (const [ia, ib] of wirePairs) {
      const [ax, ay, az] = mastTops[ia];
      const [bx, by, bz] = mastTops[ib];
      const len = Math.hypot(bx - ax, bz - az);
      microVPool.addBox(
        0x222831,
        len,
        0.045,
        0.045,
        (ax + bx) * 0.5,
        (ay + by) * 0.5 - 0.3,
        (az + bz) * 0.5,
        0,
        -Math.atan2(bz - az, bx - ax),
        0,
      );
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        const sag = Math.sin(t * Math.PI) * 0.72;
        const b = bulbGeo.clone();
        b.translate(ax + (bx - ax) * t, (ay + by) * 0.5 - 0.38 - sag, az + (bz - az) * t);
        bulbParts.push(b);
      }
    }
    bulbGeo.dispose();

    // Real legged Montréal Quartier des Spectacles bright-red bistro chairs, round café tables,
    // slotted cedar skate-lacing benches on steel U-legs, and landscaped concrete/cedar planters!
    const QDS_RED = 0xd62839;
    const QDS_CEDAR = 0xb87e46;
    const QDS_STEEL = 0x1e252e;
    const QDS_PLANTER = 0x8d8980;
    const addBistroChair = (cx: number, cz: number, yaw: number): void => {
      const cm = composeTransform(cx, 0, cz, 0, yaw, 0);
      for (const [lx, lz] of [
        [-0.21, -0.21],
        [0.21, -0.21],
        [-0.21, 0.21],
        [0.21, 0.21],
      ]) {
        microVPool.addBox(QDS_STEEL, 0.045, 0.44, 0.045, lx, 0.22, lz, 0, 0, 0, cm);
      }
      microVPool.addBox(QDS_RED, 0.50, 0.055, 0.48, 0, 0.45, 0, 0, 0, 0, cm);
      microVPool.addBox(QDS_RED, 0.50, 0.14, 0.045, 0, 0.66, 0.22, -0.14, 0, 0, cm);
      microVPool.addBox(QDS_RED, 0.50, 0.14, 0.045, 0, 0.84, 0.25, -0.14, 0, 0, cm);
      microVPool.addBox(QDS_STEEL, 0.04, 0.46, 0.04, -0.22, 0.67, 0.23, -0.14, 0, 0, cm);
      microVPool.addBox(QDS_STEEL, 0.04, 0.46, 0.04, 0.22, 0.67, 0.23, -0.14, 0, 0, cm);
    };
    const addCafeTable = (cx: number, cz: number): void => {
      const ped = new THREE.CylinderGeometry(0.05, 0.06, 0.72, 8);
      microVPool.add(ped, QDS_STEEL, composeTransform(cx, 0.36, cz));
      const base = new THREE.CylinderGeometry(0.32, 0.35, 0.05, 10);
      microVPool.add(base, QDS_STEEL, composeTransform(cx, 0.025, cz));
      const top = new THREE.CylinderGeometry(0.46, 0.46, 0.045, 12);
      microVPool.add(top, 0xf2efe9, composeTransform(cx, 0.74, cz));
      ped.dispose();
      base.dispose();
      top.dispose();
    };
    for (const cx of [-9.5, -3.2, 3.2, 9.5]) {
      // Slotted cedar skate-lacing benches on dark-steel U-legs (z = -30.5)
      for (const lz of [-0.24, 0.0, 0.24]) {
        microVPool.addBox(QDS_CEDAR, 2.7, 0.075, 0.2, cx, 0.44, -30.5 + lz);
      }
      microVPool.addBox(QDS_CEDAR, 2.7, 0.16, 0.06, cx, 0.74, -30.82);
      for (const lx of [-1.05, 1.05]) {
        microVPool.addBox(QDS_STEEL, 0.08, 0.42, 0.62, cx + lx, 0.21, -30.5);
        microVPool.addBox(QDS_STEEL, 0.07, 0.36, 0.07, cx + lx, 0.60, -30.80);
      }
      // Round café tables flanked by paired legged red QDS bistro chairs (z = +29.6)
      addCafeTable(cx, 29.5);
      addBistroChair(cx - 0.72, 29.55, Math.PI * 0.46);
      addBistroChair(cx + 0.72, 29.55, -Math.PI * 0.46);
    }
    // Landscaped concrete & cedar planters with multi-lobe evergreen shrubs along the rink apron
    for (const [px, pz] of [
      [-12.6, 29.8],
      [12.6, 29.8],
      [-12.6, -29.8],
      [12.6, -29.8],
    ]) {
      microVPool.addBox(QDS_PLANTER, 1.9, 0.62, 1.25, px, 0.31, pz);
      microVPool.addBox(QDS_CEDAR, 1.96, 0.08, 1.32, px, 0.64, pz);
      const bush = new THREE.IcosahedronGeometry(0.52, 1);
      bush.scale(1.15, 0.85, 0.9);
      microVPool.add(bush, 0x3b6e3c, composeTransform(px - 0.32, 0.96, pz));
      microVPool.add(bush, 0x4b7e47, composeTransform(px + 0.32, 0.90, pz));
      bush.dispose();
    }

    microVPool.flush(espMicro, vMatteMat, (o) => this.track(o), { castShadow: true, receiveShadow: true });
    shieldPool.flush(espMicro, (o) => this.track(o));
    espMicro.add(new THREE.Mesh(this.track(mergeGeometries(bulbParts, false, false)), this.rinkStringMat));

    // 10 articulated sculpted skaters -> 2 InstancedMeshes (winter coat + scarf + head + knit beanie/pom-pom + bent arms,
    // plus articulated legs + dark skate boots + gleaming silver blades)!
    const skaterCount = 10;
    const coatColors = [
      0xc82333, 0x0284c7, 0x15803d, 0x6d28d9, 0xd97706,
      0xbe185d, 0x0f766e, 0xea580c, 0x1d4ed8, 0x334155,
    ];
    const bodyParts: THREE.BufferGeometry[] = [];
    // Proportioned flared winter coat torso + upper chest + shoulders
    const coatHemP = new THREE.CylinderGeometry(0.18, 0.27, 0.42, 8);
    coatHemP.translate(0, 0.86, 0);
    paintVertexColor(coatHemP, 0xffffff);
    const torsoP = new THREE.CylinderGeometry(0.21, 0.18, 0.38, 8);
    torsoP.translate(0, 1.22, 0);
    paintVertexColor(torsoP, 0xffffff);
    const shoulderP = new THREE.BoxGeometry(0.46, 0.14, 0.22);
    shoulderP.translate(0, 1.38, 0);
    paintVertexColor(shoulderP, 0xffffff);
    // Swinging bent winter coat arms + gloved hands
    const armLP = new THREE.CylinderGeometry(0.065, 0.055, 0.48, 6);
    armLP.rotateX(0.42);
    armLP.rotateZ(0.22);
    armLP.translate(-0.26, 1.18, 0.08);
    paintVertexColor(armLP, 0xffffff);
    const armRP = new THREE.CylinderGeometry(0.065, 0.055, 0.48, 6);
    armRP.rotateX(-0.36);
    armRP.rotateZ(-0.22);
    armRP.translate(0.26, 1.18, -0.06);
    paintVertexColor(armRP, 0xffffff);
    const gloveLP = new THREE.SphereGeometry(0.065, 6, 6);
    gloveLP.translate(-0.31, 0.96, 0.18);
    paintVertexColor(gloveLP, 0x1e293b);
    const gloveRP = new THREE.SphereGeometry(0.065, 6, 6);
    gloveRP.translate(0.31, 0.96, -0.15);
    paintVertexColor(gloveRP, 0x1e293b);
    // Cozy wrapped winter scarf collar + draped tail
    const scarfP = new THREE.TorusGeometry(0.14, 0.052, 6, 10);
    scarfP.rotateX(Math.PI * 0.5);
    scarfP.translate(0, 1.44, 0);
    paintVertexColor(scarfP, 0xf1f5f9);
    const scarfTail = new THREE.BoxGeometry(0.09, 0.32, 0.04);
    scarfTail.rotateZ(0.12);
    scarfTail.translate(0.08, 1.28, -0.16);
    paintVertexColor(scarfTail, 0xf1f5f9);
    // Sculpted head + folded-brim knit beanie + pom-pom
    const headP = new THREE.SphereGeometry(0.145, 8, 8);
    headP.translate(0, 1.59, 0.01);
    paintVertexColor(headP, 0xf0c29e);
    const brimP = new THREE.TorusGeometry(0.145, 0.036, 5, 10);
    brimP.rotateX(Math.PI * 0.5);
    brimP.translate(0, 1.66, 0.0);
    paintVertexColor(brimP, 0xe2e8f0);
    const beanieP = new THREE.SphereGeometry(0.148, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
    beanieP.translate(0, 1.67, -0.01);
    paintVertexColor(beanieP, 0xe2e8f0);
    const pomP = new THREE.SphereGeometry(0.052, 6, 6);
    pomP.translate(0, 1.83, -0.03);
    paintVertexColor(pomP, 0xf8fafc);
    bodyParts.push(
      coatHemP, torsoP, shoulderP, armLP, armRP, gloveLP, gloveRP,
      scarfP, scarfTail, headP, brimP, beanieP, pomP,
    );

    const skaterBodyGeo = this.track(mergeGeometries(bodyParts, false, true));
    const skaterBodyMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
    );
    // Articulated upper/lower leg + dark skate boot + gleaming silver blade
    const legParts: THREE.BufferGeometry[] = [];
    const thighP = new THREE.CylinderGeometry(0.085, 0.072, 0.34, 6);
    thighP.translate(0, 0.16, 0);
    paintVertexColor(thighP, 0x1e293b);
    const shinP = new THREE.CylinderGeometry(0.068, 0.055, 0.30, 6);
    shinP.translate(0, -0.14, -0.03);
    paintVertexColor(shinP, 0x1e293b);
    const bootP = new THREE.BoxGeometry(0.10, 0.12, 0.24);
    bootP.translate(0, -0.32, 0.05);
    paintVertexColor(bootP, 0x0f172a);
    const bladeP = new THREE.BoxGeometry(0.025, 0.04, 0.29);
    bladeP.translate(0, -0.40, 0.05);
    paintVertexColor(bladeP, 0xdce6f2);
    legParts.push(thighP, shinP, bootP, bladeP);
    const skaterLegGeo = this.track(mergeGeometries(legParts, false, true));
    const skaterLegMat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 }),
    );

    this.skaterBodyInst = new THREE.InstancedMesh(skaterBodyGeo, skaterBodyMat, skaterCount);
    this.skaterBodyInst.castShadow = true;
    this.skaterLegInst = new THREE.InstancedMesh(skaterLegGeo, skaterLegMat, skaterCount * 2);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < skaterCount; i++) {
      this.skaterBodyInst.setColorAt(i, tmpCol.setHex(coatColors[i % coatColors.length]));
      this.skaterSpecs.push({
        phase: (i / skaterCount) * Math.PI * 2,
        speed: 0.26 + (i % 4) * 0.045,
        ampX: 6.4 + (i % 3) * 2.0,   // fits cleanly inside 26 m width (halfW = 13.0 m)
        ampZ: 17.0 + (i % 3) * 3.2,  // glides gracefully along 56 m length (halfL = 28.0 m)
      });
    }
    if (this.skaterBodyInst.instanceColor) this.skaterBodyInst.instanceColor.needsUpdate = true;
    espMicro.add(this.skaterBodyInst, this.skaterLegInst);
    this.updateSkaters(0);

    showcase.add(espMicro);
    this.microCullZones.push({ obj: espMicro, x: rinkWx, z: rinkWz });
    this.group.add(showcase);
  }

  private updateSkaters(timeSec: number): void {
    if (!this.skaterBodyInst || !this.skaterLegInst) return;
    const d = this.skaterDummy;
    for (let i = 0; i < this.skaterSpecs.length; i++) {
      const sk = this.skaterSpecs[i];
      const t = timeSec * sk.speed + sk.phase;
      // Graceful mix of full-rink oval laps & sweeping figure-8 carving across the 25 m × 60 m rink
      const isOval = i % 2 === 0;
      const x = Math.sin(t) * sk.ampX;
      const z = isOval ? Math.cos(t) * sk.ampZ : Math.sin(t * 2) * sk.ampZ * 0.85;
      const dx = Math.cos(t) * sk.ampX * sk.speed;
      const dz = isOval
        ? -Math.sin(t) * sk.ampZ * sk.speed
        : Math.cos(t * 2) * 2 * sk.ampZ * 0.85 * sk.speed;
      const yaw = Math.atan2(dx, dz);

      d.position.set(x, 0.24, z);
      d.rotation.set(0, yaw, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.skaterBodyInst.setMatrixAt(i, d.matrix);

      const stride = Math.sin(t * 5.6 + i) * 0.42;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      // Left leg
      d.position.set(x - 0.11 * cosY, 0.66, z + 0.11 * sinY);
      d.rotation.set(stride, yaw, 0, 'YXZ');
      d.updateMatrix();
      this.skaterLegInst.setMatrixAt(i * 2, d.matrix);
      // Right leg
      d.position.set(x + 0.11 * cosY, 0.66, z - 0.11 * sinY);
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
        const wingCol = this.makeOrientedBoxCollider(cwx, cwz, len * 0.5, 0.85, gateRotY + yaw);
        this.roddickGatesColliders.push(wingCol);
        this.heroColliders.push(wingCol);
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
      const pierCol = this.makeOrientedBoxCollider(pwx, pwz, 1.65, 1.65, gateRotY);
      this.roddickGatesColliders.push(pierCol);
      this.heroColliders.push(pierCol);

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
    this.heroColliders.push(
      this.makeOrientedBoxCollider(hx, hz, 29.0, 25.0, 0.97),
      this.makeOrientedBoxCollider(ex, ez, 26.0, 20.0, -0.60),
      this.makeOrientedBoxCollider(mx, mz, 24.0, 19.0, -0.69),
    );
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
  // 6. RUE SAINTE-CATHERINE COMMERCIAL CORRIDOR BANNERS (2 dc, strictly off asphalt!)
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
    const bannerTpl = new THREE.PlaneGeometry(8.4, 1.25);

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
      pL.applyMatrix4(composeTransform(-4.9, 3.8, 0).premultiply(am));
      const pR = poleTpl.clone();
      pR.applyMatrix4(composeTransform(4.9, 3.8, 0).premultiply(am));
      const b = bannerTpl.clone();
      b.applyMatrix4(composeTransform(0, 6.7, 0).premultiply(am));
      poleParts.push(pL, pR);
      bannerParts.push(b);
    }
    poleTpl.dispose();
    bannerTpl.dispose();

    bannersGroup.add(new THREE.Mesh(this.track(mergeGeometries(poleParts, false, false)), poleMat));
    bannersGroup.add(new THREE.Mesh(this.track(mergeGeometries(bannerParts, true, false)), mat));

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
      const nightBoost = 1.15 + ledFactor * 1.45;
      const hueA = (0.91 + Math.sin(this.elapsed * 0.30) * 0.04) % 1; // pastel rose-gold / warm pink
      const hueB = (0.55 + Math.cos(this.elapsed * 0.25) * 0.04) % 1; // pastel ice-blue / aqua
      this.tmpColor.setHSL(hueA, 0.78, 0.65).multiplyScalar(nightBoost);
      this.wheelLedMatA.color.copy(this.tmpColor);
      this.wheelLedMatA.opacity = ledFactor * 0.96;

      this.tmpColor.setHSL(hueB, 0.78, 0.66).multiplyScalar(nightBoost);
      this.wheelLedMatB.color.copy(this.tmpColor);
      this.wheelLedMatB.opacity = ledFactor * 0.96;

      this.tmpColor.setHex(0xffebd0).multiplyScalar(1.25 + ledFactor * 1.25);
      this.wheelLedMatRim.color.copy(this.tmpColor);
      this.wheelLedMatRim.opacity = ledFactor * 0.98;
    }

    // 2-level base pavilion glass glow (cool dark glass in day, warm café interior HDR glow at twilight)
    if (this.pavGlassMat) {
      this.pavGlassMat.emissiveIntensity = 0.08 + ledFactor * 1.52;
    }

    // The Montréal Ring (L'Anneau) luminous twilight-gated bottom dusk accent glow
    const ringGlow = smoothstep(twilightFactor, 0.22, 0.85);
    if (this.ringGlowMesh && this.ringGlowMat) {
      this.ringGlowMesh.visible = ringGlow > 0.005;
      this.ringGlowMat.opacity = ringGlow * 0.92;
      this.ringGlowMat.color.setHex(0xffe9b8).multiplyScalar(1.0 + ringGlow * 1.35);
    }

    // Twinkling Christmas tree lights (when visible in winter on La Grande Roue island)
    if (this.xmasGoldMat && this.xmasRedMat) {
      const twinkleG = 0.85 + Math.sin(this.elapsed * 3.8) * 0.25 + twilightFactor * 1.35;
      const twinkleR = 0.85 + Math.cos(this.elapsed * 3.2) * 0.25 + twilightFactor * 1.35;
      this.xmasGoldMat.color.setHex(0xffd56a).multiplyScalar(twinkleG);
      this.xmasRedMat.color.setHex(0xff2b47).multiplyScalar(twinkleR);
    }

    // Smooth figure-8 ice skaters on Esplanade Tranquille rink (skip when culled >600 m!)
    if (this.skaterSpecs.length > 0 && (!this.esplanadeMicroGroup || this.esplanadeMicroGroup.visible)) {
      this.updateSkaters(this.elapsed);
    }

    if (this.rinkStringMat) {
      const sGain = 0.88 + twilightFactor * 1.52;
      this.rinkStringMat.color.setHex(0xffe4a8).multiplyScalar(sGain);
    }
    if (this.marketGlowMat) {
      // Warm cozy dusk glow without blowing out adjacent ESPLANADE TRANQUILLE signage
      this.marketGlowMat.emissiveIntensity = 0.06 + smoothstep(twilightFactor, 0.22, 0.85) * 0.88;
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
      this.atriumGlowMat.emissiveIntensity = 0.18 + twilightFactor * 1.52;
    }
    if (this.lampGlowMat) {
      if (twilightFactor > 0.26) {
        const gain = 1.0 + smoothstep(twilightFactor, 0.26, 0.85) * 1.25;
        this.lampGlowMat.color.setHex(0xffe29c).multiplyScalar(gain);
      } else {
        this.lampGlowMat.color.setHex(0xeef3f8);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.realisticTrees?.dispose();
    this.realisticTrees = null;
  }
}
