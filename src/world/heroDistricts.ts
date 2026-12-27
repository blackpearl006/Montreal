import * as THREE from 'three';
import type { BuildingCollider } from './collision';
import {
  applyMapleInstanceTints,
  createRealisticTreeAssets,
  type RealisticTreeAssets,
} from './realisticTrees';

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
      'Canada’s tallest observation wheel (60 m) set on a narrow water-surrounded island strip in Bassin Bonsecours, reached via a walk-only footbridge with a grand Christmas tree & ticketing centre.',
    descriptionFr:
      'La plus grande roue d’observation au Canada (60 m) sur un îlot entouré d’eau au bassin Bonsecours, accessible par une passerelle piétonne avec un grand sapin illuminé et billetterie.',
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
  // Authentic Montreal greystone masonry courses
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
  // Horizontal dressed stone belt courses
  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 124, 512, 8);
  ctx.fillRect(0, 252, 512, 8);
  // Recessed multi-pane heritage windows (3 rows × 6 cols)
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
      // Stone lintel & sill
      ctx.fillStyle = '#d4cfc4';
      ctx.fillRect(wx - 4, wy - 7, ww + 8, 7);
      ctx.fillRect(wx - 5, wy + wh, ww + 10, 6);
      // Dark recessed glass
      ctx.fillStyle = '#1b2631';
      ctx.fillRect(wx, wy, ww, wh);
      // Subtle interior warmth variation
      if ((r * 7 + col * 5) % 4 === 0) {
        ctx.fillStyle = 'rgba(255, 224, 168, 0.25)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      } else {
        ctx.fillStyle = 'rgba(135, 170, 200, 0.14)';
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh * 0.45);
      }
      // Crisp white multi-pane Georgian mullions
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
      // Thin inner window mullion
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

/**
 * Photo-matched hero architectural districts for Montréal in 3D:
 * - Complexe Desjardins (shopping mall podium + 3 taupe towers + GREEN Desjardins crowns & logos!)
 * - McGill University (curved limestone Roddick Gates colonnades, hot dog cart, playing students, neoclassical Arts Building w/ copper cupola!)
 * - La Grande Roue de Montréal (narrow island SURROUNDED BY WATER, walk-only wooden footbridge, 12m Christmas tree, ticketing centre!)
 * - Old Montreal Rue Saint-Paul & Place Jacques-Cartier (overhead Christmas string lights, garlands, Québec flags, European feel!)
 * - Concordia University (white precast concrete waffle-grid Hall Building + EV + JMSB!)
 */
export class MontrealHeroDistricts {
  readonly group = new THREE.Group();
  readonly roddickGatesColliders: BuildingCollider[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private realisticTrees: RealisticTreeAssets | null = null;

  // Animated handles
  private wheelHub: THREE.Group | null = null;
  private readonly gondolaPivots: THREE.Object3D[] = [];
  private wheelLedMatA: THREE.MeshBasicMaterial | null = null;
  private wheelLedMatB: THREE.MeshBasicMaterial | null = null;
  private wheelLedMatRim: THREE.MeshBasicMaterial | null = null;
  private xmasGoldMat: THREE.MeshBasicMaterial | null = null;
  private xmasRedMat: THREE.MeshBasicMaterial | null = null;
  private desjardinsGreenMat: THREE.MeshStandardMaterial | null = null;
  private atriumGlowMat: THREE.MeshStandardMaterial | null = null;
  private lampGlowMat: THREE.MeshBasicMaterial | null = null;
  private frisbeeMesh: THREE.Mesh | null = null;
  private frisbeeBaseY = 42.0;
  private readonly skaters: Array<{
    group: THREE.Group;
    leftLeg: THREE.Mesh;
    rightLeg: THREE.Mesh;
    phase: number;
    speed: number;
    ampX: number;
    ampZ: number;
  }> = [];
  private rinkStringMat: THREE.MeshBasicMaterial | null = null;
  private marketGlowMat: THREE.MeshStandardMaterial | null = null;
  private elapsed = 0;
  private readonly tmpColor = new THREE.Color();

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-hero-districts';
    this.buildLaGrandeRoue(sampleGroundY);
    this.buildComplexeDesjardins(sampleGroundY);
    this.buildSainteCatherineShowcase(sampleGroundY);
    this.buildMcGillCampus(sampleGroundY);
    this.buildConcordiaCampus(sampleGroundY);
    this.buildOldMontrealFestive(sampleGroundY);
    this.buildSainteCatherineBanners(sampleGroundY);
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
   * Builds an oriented rectangle BuildingCollider in world XZ.
   */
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

  /**
   * Builds a subdivided terrain-following ribbon BufferGeometry along a polyline in XZ.
   * Each vertex sits cleanly at `sampleGroundY(x, z) + yOffset` with mitered normals and
   * arc-length-scaled UVs so textures never stretch or float above sloped ground.
   */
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
    // Subdivide every polyline segment to <= maxStep meters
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
      // Left/right perpendicular unit vector in XZ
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
    return this.track(geo);
  }

  // =========================================================================
  // 1. LA GRANDE ROUE DE MONTRÉAL (Island surrounded by water, walk-only bridge,
  //    large glowing Christmas tree & modern glass ticketing centre!)
  // =========================================================================
  private buildLaGrandeRoue(sampleGroundY: (x: number, z: number) => number): void {
    const cx = 1482.3;
    const cz = -355.6;
    const gy = Math.max(2.0, sampleGroundY(cx, cz));
    const root = new THREE.Group();
    root.name = 'la-grande-roue';
    root.position.set(cx, gy, cz);
    root.rotation.y = 0.42;

    const stoneMat = this.track(new THREE.MeshStandardMaterial({ color: 0xb4b8be, roughness: 0.86 }));
    const darkStoneMat = this.track(new THREE.MeshStandardMaterial({ color: 0x6f7378, roughness: 0.92 }));
    const woodMat = this.track(new THREE.MeshStandardMaterial({ color: 0x825a3a, roughness: 0.82 }));
    const railMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.45, metalness: 0.72 }));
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
    const legAccentMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x991f35, roughness: 0.42, metalness: 0.35 }),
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
    this.wheelLedMatA = this.track(new THREE.MeshBasicMaterial({ color: 0xff70b8 }));
    this.wheelLedMatB = this.track(new THREE.MeshBasicMaterial({ color: 0x62e5ff }));
    this.wheelLedMatRim = this.track(new THREE.MeshBasicMaterial({ color: 0xffeef8 }));
    this.lampGlowMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));
    this.xmasGoldMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffd56a }));
    this.xmasRedMat = this.track(new THREE.MeshBasicMaterial({ color: 0xff2b47 }));

    // A. Concrete harbor quay rim opening cleanly on the east (+X) side into the St. Lawrence River
    const westQuayWall = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.0, 2.8, 108)), darkStoneMat);
    westQuayWall.position.set(-30, -0.35, 0);
    westQuayWall.receiveShadow = true;
    const northQuayWall = new THREE.Mesh(this.track(new THREE.BoxGeometry(74, 2.8, 3.2)), darkStoneMat);
    northQuayWall.position.set(6, -0.35, -52.5);
    northQuayWall.receiveShadow = true;
    const southQuayWall = new THREE.Mesh(this.track(new THREE.BoxGeometry(74, 2.8, 3.2)), darkStoneMat);
    southQuayWall.position.set(6, -0.35, 52.5);
    southQuayWall.receiveShadow = true;
    root.add(westQuayWall, northQuayWall, southQuayWall);

    const waterPlane = new THREE.Mesh(this.track(new THREE.PlaneGeometry(72, 104)), waterMoatMat);
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.set(6, 0.18, 0);
    root.add(waterPlane);

    // B. Narrow stone-walled island strip sitting right in the middle of the water!
    const pier = new THREE.Mesh(this.track(new THREE.BoxGeometry(30, 1.9, 64)), stoneMat);
    pier.position.y = 0.25;
    pier.receiveShadow = true;
    root.add(pier);

    const deck = new THREE.Mesh(this.track(new THREE.BoxGeometry(27, 0.22, 60)), woodMat);
    deck.position.y = 1.25;
    deck.receiveShadow = true;
    root.add(deck);

    // Perimeter safety railings around the narrow island strip
    const railBarGeoZ = this.track(new THREE.BoxGeometry(0.18, 0.95, 60));
    const railBarGeoX = this.track(new THREE.BoxGeometry(27, 0.95, 0.18));
    for (const sx of [-13.4, 13.4]) {
      const rb = new THREE.Mesh(railBarGeoZ, railMat);
      rb.position.set(sx, 1.72, 0);
      root.add(rb);
    }
    const rbBack = new THREE.Mesh(railBarGeoX, railMat);
    rbBack.position.set(0, 1.72, -29.9);
    root.add(rbBack);

    // C. Walk-only arched pedestrian wooden footbridge connecting shore (-X side) to the island!
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-34, 0, 10);
    const bridgeDeck = new THREE.Mesh(this.track(new THREE.BoxGeometry(42, 0.45, 6.2)), woodMat);
    bridgeDeck.position.set(0, 1.45, 0);
    bridgeDeck.receiveShadow = true;
    const bridgeArch = new THREE.Mesh(this.track(new THREE.BoxGeometry(42, 0.25, 0.22)), railMat);
    for (const rz of [-2.95, 2.95]) {
      const rail = bridgeArch.clone();
      rail.position.set(0, 2.45, rz);
      bridgeGroup.add(rail);
      for (let p = -18; p <= 18; p += 6) {
        const post = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6)), railMat);
        post.position.set(p, 2.9, rz);
        const bulb = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.24, 8, 8)), this.lampGlowMat);
        bulb.position.set(p, 4.6, rz);
        bridgeGroup.add(post, bulb);
      }
    }
    bridgeGroup.add(bridgeDeck);
    // Walk-only signage right at the bridge entrance
    const pedSignTex = createSignTex('PASSERELLE PIÉTONNE · WALK ONLY', '#0f2d4a', '#ffffff', '#ffd56a');
    if (pedSignTex) {
      this.track(pedSignTex);
      const pMat = this.track(new THREE.MeshBasicMaterial({ map: pedSignTex, side: THREE.DoubleSide }));
      const pSign = new THREE.Mesh(this.track(new THREE.PlaneGeometry(5.6, 1.05)), pMat);
      pSign.position.set(-20.2, 4.2, 0);
      pSign.rotation.y = -Math.PI / 2;
      bridgeGroup.add(pSign);
    }
    root.add(bridgeGroup);

    // Warm waterfront globe lamp posts ringing the island strip
    const poleGeo = this.track(new THREE.CylinderGeometry(0.11, 0.14, 4.0, 8));
    const globeGeo = this.track(new THREE.SphereGeometry(0.30, 8, 8));
    for (let i = -2; i <= 2; i++) {
      for (const sx of [-12.2, 12.2]) {
        const pole = new THREE.Mesh(poleGeo, railMat);
        pole.position.set(sx, 3.2, i * 11.5);
        const globe = new THREE.Mesh(globeGeo, this.lampGlowMat);
        globe.position.set(sx, 5.3, i * 11.5);
        root.add(pole, globe);
      }
    }

    // D. LARGE 12 m illuminated Christmas Tree right in front of La Grande Roue!
    const treeGroup = new THREE.Group();
    treeGroup.position.set(-6.8, 1.35, 16.5);
    const trunk = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.45, 0.65, 2.2, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x4a311e, roughness: 0.95 })),
    );
    trunk.position.y = 1.1;
    treeGroup.add(trunk);

    const spruceMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1a4d2b, roughness: 0.85 }));
    const tiers = [
      { r: 4.3, h: 3.4, y: 3.4 },
      { r: 3.5, h: 3.0, y: 5.4 },
      { r: 2.7, h: 2.7, y: 7.2 },
      { r: 1.9, h: 2.3, y: 8.8 },
      { r: 1.15, h: 1.9, y: 10.2 },
    ];
    const bulbGeo = this.track(new THREE.SphereGeometry(0.18, 6, 6));
    for (let ti = 0; ti < tiers.length; ti++) {
      const t = tiers[ti];
      const cone = new THREE.Mesh(this.track(new THREE.ConeGeometry(t.r, t.h, 12)), spruceMat);
      cone.position.y = t.y;
      cone.castShadow = true;
      treeGroup.add(cone);

      const nBulbs = 12 - ti * 2;
      for (let bi = 0; bi < nBulbs; bi++) {
        const a = (bi / nBulbs) * Math.PI * 2 + ti * 0.5;
        const bx = Math.cos(a) * (t.r * 0.86);
        const bz = Math.sin(a) * (t.r * 0.86);
        const bMat = (bi + ti) % 2 === 0 ? this.xmasGoldMat : this.xmasRedMat;
        const bulb = new THREE.Mesh(bulbGeo, bMat);
        bulb.position.set(bx, t.y - t.h * 0.25, bz);
        treeGroup.add(bulb);
      }
    }
    // Glowing golden star crowning the tree!
    const star = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.75, 0)), this.xmasGoldMat);
    star.position.y = 11.75;
    treeGroup.add(star);
    root.add(treeGroup);

    // E. Modern glazed Ticketing Centre & Café Pavilion
    const tickGroup = new THREE.Group();
    tickGroup.position.set(5.6, 1.35, 20.5);
    const tBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(12.2, 4.2, 8.2)), stoneMat);
    tBase.position.y = 2.1;
    tBase.castShadow = true;
    const tGlass = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(11.6, 3.0, 8.35)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: 0xdff2ff,
          emissive: 0xffd088,
          emissiveIntensity: 0.72,
          roughness: 0.14,
          metalness: 0.25,
        }),
      ),
    );
    tGlass.position.y = 1.9;
    const tRoof = new THREE.Mesh(this.track(new THREE.BoxGeometry(13.6, 0.55, 9.6)), woodMat);
    tRoof.position.y = 4.4;
    tRoof.castShadow = true;
    tickGroup.add(tBase, tGlass, tRoof);

    const tSignTex = createSignTex('BILLETS · TICKETS · GRANDE ROUE', '#122038', '#ffffff', '#ff70b8');
    if (tSignTex) {
      this.track(tSignTex);
      const tMat = this.track(new THREE.MeshBasicMaterial({ map: tSignTex, side: THREE.DoubleSide }));
      const tSign = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11.2, 1.8)), tMat);
      tSign.position.set(0, 5.4, 4.5);
      const tSignB = tSign.clone();
      tSignB.position.set(0, 5.4, -4.5);
      tSignB.rotation.y = Math.PI;
      tickGroup.add(tSign, tSignB);
    }
    root.add(tickGroup);

    // F. Twin A-frame support legs + 60 m rotating Ferris wheel with 42 upright glass gondolas!
    const wheelRadius = 27.5;
    const hubY = 34.0;
    const legGeo = this.track(new THREE.CylinderGeometry(0.55, 0.95, 36.5, 10));
    for (const sx of [-4.6, 4.6]) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, whiteSteelMat);
        leg.position.set(sx, hubY * 0.5, side * 9.5 - 6);
        leg.rotation.x = side * -0.44;
        leg.castShadow = true;
        root.add(leg);
        const foot = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.6, 1.8, 3.2)), legAccentMat);
        foot.position.set(sx, 1.8, side * 16.8 - 6);
        root.add(foot);
      }
    }

    const hub = new THREE.Group();
    hub.position.set(0, hubY, -6);
    this.wheelHub = hub;
    root.add(hub);

    const axle = new THREE.Mesh(this.track(new THREE.CylinderGeometry(2.2, 2.2, 10.6, 16)), whiteSteelMat);
    axle.rotation.z = Math.PI / 2;
    hub.add(axle);

    const outerRimGeo = this.track(new THREE.TorusGeometry(wheelRadius, 0.55, 10, 56));
    const innerRimGeo = this.track(new THREE.TorusGeometry(wheelRadius * 0.86, 0.28, 8, 56));
    const ledRimGeo = this.track(new THREE.TorusGeometry(wheelRadius + 0.1, 0.34, 8, 56));
    for (const sx of [-2.4, 2.4]) {
      const oRim = new THREE.Mesh(outerRimGeo, whiteSteelMat);
      oRim.position.x = sx;
      oRim.rotation.y = Math.PI / 2;
      const iRim = new THREE.Mesh(innerRimGeo, whiteSteelMat);
      iRim.position.x = sx;
      iRim.rotation.y = Math.PI / 2;
      const ledRim = new THREE.Mesh(ledRimGeo, this.wheelLedMatRim);
      ledRim.position.x = sx * 1.05;
      ledRim.rotation.y = Math.PI / 2;
      hub.add(oRim, iRim, ledRim);
    }

    const spokeCount = 42;
    const spokeGeo = this.track(new THREE.CylinderGeometry(0.11, 0.11, wheelRadius, 6));
    const gondolaBodyGeo = this.track(new THREE.BoxGeometry(2.2, 1.9, 1.7));
    const gondolaCapGeo = this.track(new THREE.BoxGeometry(2.4, 0.28, 1.9));
    const hangerGeo = this.track(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 6));
    for (let i = 0; i < spokeCount; i++) {
      const ang = (i / spokeCount) * Math.PI * 2;
      const mat = i % 2 === 0 ? this.wheelLedMatA : this.wheelLedMatB;
      for (const sx of [-2.4, 2.4]) {
        const spoke = new THREE.Mesh(spokeGeo, mat);
        spoke.position.set(sx, Math.cos(ang) * wheelRadius * 0.5, Math.sin(ang) * wheelRadius * 0.5);
        spoke.rotation.x = ang;
        hub.add(spoke);
      }
      const pivot = new THREE.Group();
      pivot.position.set(0, Math.cos(ang) * wheelRadius, Math.sin(ang) * wheelRadius);
      const hanger = new THREE.Mesh(hangerGeo, whiteSteelMat);
      hanger.position.y = -0.5;
      const cabin = new THREE.Mesh(gondolaBodyGeo, gondolaGlassMat);
      cabin.position.y = -1.65;
      const cap = new THREE.Mesh(gondolaCapGeo, whiteSteelMat);
      cap.position.y = -0.7;
      pivot.add(hanger, cabin, cap);
      hub.add(pivot);
      this.gondolaPivots.push(pivot);
    }

    this.group.add(root);
  }

  // =========================================================================
  // 2. COMPLEXE DESJARDINS (Matched to real photo: refined glazed mall atrium
  //    w/ precast limestone fins + 3 beveled taupe towers + restrained emerald
  //    Desjardins crown bands & solid-backed hexagonal logos!)
  // =========================================================================
  private buildComplexeDesjardins(sampleGroundY: (x: number, z: number) => number): void {
    const cx = 265.3;
    const cz = -311.2;
    const gy = sampleGroundY(cx, cz);

    const taupeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xa49483, roughness: 0.8, metalness: 0.06 }),
    );
    const finMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xbcb0a0, roughness: 0.78, metalness: 0.05 }),
    );
    const darkMullionMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.48, metalness: 0.55 }),
    );
    const mallGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc2e2f7,
        emissive: 0xffd18c,
        emissiveIntensity: 0.38,
        roughness: 0.14,
        metalness: 0.35,
      }),
    );
    // Authentic staggered Brutalist precast concrete square-window facade (matched to desjardins.jpg!)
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
    this.desjardinsGreenMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x008f47,
        emissive: 0x00a854,
        emissiveIntensity: 0.25,
        roughness: 0.42,
        metalness: 0.14,
      }),
    );
    this.atriumGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd9eefb,
        emissive: 0xffd088,
        emissiveIntensity: 0.36,
        roughness: 0.14,
        metalness: 0.32,
        transparent: true,
        opacity: 0.88,
      }),
    );

    const logoTex = createDesjardinsLogoTex();
    const logoFaceMat = logoTex
      ? this.track(new THREE.MeshBasicMaterial({ map: logoTex }))
      : this.desjardinsGreenMat;
    if (logoTex) this.track(logoTex);
    const logoBackingMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x0b5230, roughness: 0.5, metalness: 0.2 }),
    );
    const signBackingMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1b2129, roughness: 0.5, metalness: 0.55 }),
    );

    const specs: ReadonlyArray<{ x: number; z: number; w: number; d: number; h: number }> = [
      { x: 276.1, z: -345.3, w: 31, d: 32, h: 108 }, // Tour Nord
      { x: 335.7, z: -286.3, w: 31, d: 32, h: 130 }, // Tour Est
      { x: 307.0, z: -207.0, w: 31, d: 32, h: 152 }, // Tour Sud (flagship real centroid)
    ];

    const root = new THREE.Group();
    root.name = 'complexe-desjardins';
    const darkRoofMat = this.track(new THREE.MeshStandardMaterial({ color: 0x383d44, roughness: 0.9 }));

    for (const s of specs) {
      const baseY = sampleGroundY(s.x, s.z);
      const tGrp = new THREE.Group();
      tGrp.position.set(s.x, baseY, s.z);
      tGrp.rotation.y = 1.0;

      const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(s.w, s.h, s.d)), towerMat);
      body.position.y = s.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      tGrp.add(body);

      // Crisp beveled precast corner pilasters matching Complexe Desjardins chamfered profile
      const chamferGeo = this.track(new THREE.BoxGeometry(2.6, s.h + 1.0, 2.6));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const ch = new THREE.Mesh(chamferGeo, finMat);
          ch.position.set(sx * (s.w * 0.5 - 0.55), s.h * 0.5, sz * (s.d * 0.5 - 0.55));
          ch.rotation.y = Math.PI / 4;
          tGrp.add(ch);
        }
      }

      // Clean dark parapet rooftop (no glowing green crown band)
      const roofCap = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(s.w + 0.9, 2.4, s.d + 0.9)),
        darkRoofMat,
      );
      roofCap.position.y = s.h + 1.2;
      tGrp.add(roofCap);

      // One subtle small hexagonal Desjardins logo on the front upper facade (flagship Tour Sud)
      if (s.h >= 150) {
        const logoGeo = this.track(new THREE.BoxGeometry(5.6, 5.6, 0.35));
        const logoMats = [
          logoBackingMat,
          logoBackingMat,
          logoBackingMat,
          logoBackingMat,
          logoFaceMat,
          logoBackingMat,
        ];
        const lg = new THREE.Mesh(logoGeo, logoMats);
        lg.position.set(0, s.h - 4.8, s.d * 0.5 + 0.25);
        tGrp.add(lg);
      }

      root.add(tGrp);
    }

    // Refined multi-storey Sainte-Catherine shopping mall atrium podium with vertical precast fins
    const podiumGrp = new THREE.Group();
    podiumGrp.position.set(cx + 8, gy, cz + 12);
    podiumGrp.rotation.y = 1.0;

    const podiumCore = new THREE.Mesh(this.track(new THREE.BoxGeometry(82, 16, 70)), taupeMat);
    podiumCore.position.y = 8;
    podiumCore.receiveShadow = true;
    podiumGrp.add(podiumCore);

    // Double-height glazed retail gallery band + dark horizontal mullion cornice
    const galleryBand = new THREE.Mesh(this.track(new THREE.BoxGeometry(83.2, 8.2, 71.2)), mallGlassMat);
    galleryBand.position.y = 6.2;
    const mallCornice = new THREE.Mesh(this.track(new THREE.BoxGeometry(84.4, 1.4, 72.4)), darkMullionMat);
    mallCornice.position.y = 10.6;
    const mallParapet = new THREE.Mesh(this.track(new THREE.BoxGeometry(84.2, 2.2, 72.2)), finMat);
    mallParapet.position.y = 15.6;
    podiumGrp.add(galleryBand, mallCornice, mallParapet);

    // Crisp vertical precast concrete fins wrapping the Sainte-Catherine mall facade
    const finGeo = this.track(new THREE.BoxGeometry(1.1, 14.5, 1.2));
    for (let fx = -36; fx <= 36; fx += 9) {
      const fS = new THREE.Mesh(finGeo, finMat);
      fS.position.set(fx, 7.6, 35.8);
      const fN = new THREE.Mesh(finGeo, finMat);
      fN.position.set(fx, 7.6, -35.8);
      podiumGrp.add(fS, fN);
    }
    for (let fz = -30; fz <= 30; fz += 10) {
      const fW = new THREE.Mesh(finGeo, finMat);
      fW.position.set(-41.8, 7.6, fz);
      const fE = new THREE.Mesh(finGeo, finMat);
      fE.position.set(41.8, 7.6, fz);
      podiumGrp.add(fW, fE);
    }

    // Sloped glazed Grande-Place skylight atrium framed in dark aluminum ribs
    const atrium = new THREE.Mesh(this.track(new THREE.BoxGeometry(50, 9.5, 44)), this.atriumGlowMat);
    atrium.position.set(-6, 19.2, -4);
    atrium.rotation.x = 0.12;
    const atriumFrame = new THREE.Mesh(this.track(new THREE.BoxGeometry(51.4, 1.0, 45.4)), darkMullionMat);
    atriumFrame.position.set(-6, 23.6, -4);
    atriumFrame.rotation.x = 0.12;
    podiumGrp.add(atrium, atriumFrame);

    root.add(podiumGrp);

    const addSolidHeroSign = (
      parent: THREE.Object3D,
      text: string,
      bg: string,
      fg: string,
      accent: string,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      rotY: number,
    ) => {
      const tex = createSignTex(text, bg, fg, accent, 512, 88);
      if (!tex) return;
      this.track(tex);
      const fMat = this.track(new THREE.MeshBasicMaterial({ map: tex }));
      const box = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, 0.42)), [
        signBackingMat,
        signBackingMat,
        signBackingMat,
        signBackingMat,
        fMat,
        fMat,
      ]);
      box.position.set(x, y, z);
      box.rotation.y = rotY;
      parent.add(box);
    };

    // Single clean main fascia sign mounted on the Complexe Desjardins podium front (local +Z = Ste-Catherine)
    addSolidHeroSign(podiumGrp, 'COMPLEXE DESJARDINS · GALERIES', '#007a3d', '#ffffff', '#00e070', 26, 4.0, 0, 15.8, 36.4, 0);

    // White-and-red vertical plaza sign totems framing the entrance apron
    const totemBodyMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
    const totemRedMat = this.track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 }));
    for (const tx of [-12, 0, 12]) {
      const tPost = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.9, 5.2, 0.35)), totemBodyMat);
      tPost.position.set(tx, 2.6, 39.2);
      const tCap = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.94, 0.8, 0.38)), totemRedMat);
      tCap.position.set(tx, 4.4, 39.2);
      podiumGrp.add(tPost, tCap);
    }

    this.group.add(root);
  }

  // =========================================================================
  // 2b. RUE SAINTE-CATHERINE SHOWCASE:
  //     - Esplanade Tranquille (28x18 m glossy ice rink, 8 animated skaters,
  //       timber-and-glass Pavillon chalet, 8 Grand Marché de Noël chalets + tree!)
  //     - Place des Arts modern glazed cultural hall w/ solid illuminated frieze
  //     - Montreal Eaton Centre sleek retail glass facade & illuminated canopy
  // =========================================================================
  private buildSainteCatherineShowcase(sampleGroundY: (x: number, z: number) => number): void {
    const showcase = new THREE.Group();
    showcase.name = 'sainte-catherine-showcase';

    const timberMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8b5a34, roughness: 0.78 }));
    const darkTimberMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.84 }));
    const limestoneMat = this.track(new THREE.MeshStandardMaterial({ color: 0xcfc9bc, roughness: 0.82 }));
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.48, metalness: 0.7 }));
    const pineMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.9 }));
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
        emissiveIntensity: 0.88,
        roughness: 0.28,
      }),
    );
    this.rinkStringMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffe4a8 }));

    const signBackMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x192028, roughness: 0.5, metalness: 0.6 }),
    );
    const makeSolidSign = (
      parent: THREE.Object3D,
      text: string,
      bg: string,
      fg: string,
      accent: string,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      rotY = 0,
    ) => {
      const tex = createSignTex(text, bg, fg, accent, 512, 96);
      if (!tex) return;
      this.track(tex);
      const fm = this.track(new THREE.MeshBasicMaterial({ map: tex }));
      const m = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, 0.44)), [
        signBackMat,
        signBackMat,
        signBackMat,
        signBackMat,
        fm,
        fm,
      ]);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      parent.add(m);
    };

    // --- A. ESPLANADE TRANQUILLE (Ice Skating Rink + Pavilion + Christmas Market) ---
    const ex = 115.0;
    const ez = -295.0;
    const egy = sampleGroundY(ex, ez);
    const esp = new THREE.Group();
    esp.name = 'esplanade-tranquille';
    esp.position.set(ex, egy, ez);
    esp.rotation.y = 0.98;

    // Level stone plaza apron grounding the rink & market cleanly over street grade
    const apron = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(58, 4.0, 48)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x626973, roughness: 0.88 })),
    );
    apron.position.y = -1.91;
    apron.receiveShadow = true;
    esp.add(apron);

    // Glossy 28 m × 18 m outdoor ice skating rink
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
    const ice = new THREE.Mesh(this.track(new THREE.BoxGeometry(28, 0.24, 18)), iceMat);
    ice.position.set(-6, 0.42, -2);
    ice.receiveShadow = true;
    esp.add(ice);

    // White dasher boards with red top rail & blue kickplate around all 4 sides
    const boardMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.42 }));
    const railRedMat = this.track(new THREE.MeshStandardMaterial({ color: 0xd92d38, roughness: 0.48 }));
    const kickBlueMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.52 }));
    const rinkSides: ReadonlyArray<{ w: number; d: number; x: number; z: number }> = [
      { w: 28.6, d: 0.35, x: -6, z: -11.1 },
      { w: 28.6, d: 0.35, x: -6, z: 7.1 },
      { w: 0.35, d: 18.2, x: -20.1, z: -2 },
      { w: 0.35, d: 18.2, x: 8.1, z: -2 },
    ];
    for (const s of rinkSides) {
      const b = new THREE.Mesh(this.track(new THREE.BoxGeometry(s.w, 1.05, s.d)), boardMat);
      b.position.set(s.x, 0.90, s.z);
      const r = new THREE.Mesh(this.track(new THREE.BoxGeometry(s.w + 0.08, 0.14, s.d + 0.08)), railRedMat);
      r.position.set(s.x, 1.46, s.z);
      const k = new THREE.Mesh(this.track(new THREE.BoxGeometry(s.w + 0.06, 0.20, s.d + 0.06)), kickBlueMat);
      k.position.set(s.x, 0.46, s.z);
      esp.add(b, r, k);
    }

    // Steel corner light masts + overhead warm catenary string lights across the rink
    const mastGeo = this.track(new THREE.CylinderGeometry(0.11, 0.15, 7.6, 8));
    const bulbGeo = this.track(new THREE.SphereGeometry(0.15, 6, 6));
    const mastPts: ReadonlyArray<[number, number]> = [
      [-19.6, -10.6],
      [7.6, -10.6],
      [7.6, 6.6],
      [-19.6, 6.6],
    ];
    for (const [mx, mz] of mastPts) {
      const m = new THREE.Mesh(mastGeo, steelMat);
      m.position.set(mx, 3.8, mz);
      esp.add(m);
    }
    const wireSpans: ReadonlyArray<[number, number, number, number]> = [
      [-19.6, -10.6, 7.6, 6.6],
      [-19.6, 6.6, 7.6, -10.6],
      [-19.6, -2.0, 7.6, -2.0],
    ];
    for (const [ax, az, bx, bz] of wireSpans) {
      const len = Math.hypot(bx - ax, bz - az);
      const wire = new THREE.Mesh(this.track(new THREE.BoxGeometry(len, 0.05, 0.05)), steelMat);
      wire.position.set((ax + bx) * 0.5, 6.9, (az + bz) * 0.5);
      wire.rotation.y = -Math.atan2(bz - az, bx - ax);
      esp.add(wire);
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        const sag = Math.sin(t * Math.PI) * 0.72;
        const bulb = new THREE.Mesh(bulbGeo, this.rinkStringMat);
        bulb.position.set(ax + (bx - ax) * t, 6.82 - sag, az + (bz - az) * t);
        esp.add(bulb);
      }
    }

    // 8 animated skaters gliding smoothly in figure-8 loops across the ice rink!
    const coatColors = [0xdc2626, 0x0284c7, 0x16a34a, 0x7c3aed, 0xf59e0b, 0xec4899, 0x0f766e, 0xea580c];
    const pantsMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }));
    const skinMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf0c29e, roughness: 0.78 }));
    const torsoGeo = this.track(new THREE.CapsuleGeometry(0.24, 0.52, 4, 8));
    const headGeo = this.track(new THREE.SphereGeometry(0.18, 8, 8));
    const toqueGeo = this.track(new THREE.ConeGeometry(0.19, 0.22, 8));
    const legGeo = this.track(new THREE.BoxGeometry(0.14, 0.62, 0.16));

    for (let i = 0; i < 8; i++) {
      const sk = new THREE.Group();
      const coatMat = this.track(new THREE.MeshStandardMaterial({ color: coatColors[i], roughness: 0.68 }));
      const toqueMat = this.track(
        new THREE.MeshStandardMaterial({ color: coatColors[(i + 3) % coatColors.length], roughness: 0.8 }),
      );
      const torso = new THREE.Mesh(torsoGeo, coatMat);
      torso.position.y = 1.02;
      torso.castShadow = true;
      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.56;
      const toque = new THREE.Mesh(toqueGeo, toqueMat);
      toque.position.y = 1.72;
      const leftLeg = new THREE.Mesh(legGeo, pantsMat);
      leftLeg.position.set(-0.11, 0.42, 0);
      const rightLeg = new THREE.Mesh(legGeo, pantsMat);
      rightLeg.position.set(0.11, 0.42, 0);
      sk.add(torso, head, toque, leftLeg, rightLeg);
      esp.add(sk);
      this.skaters.push({
        group: sk,
        leftLeg,
        rightLeg,
        phase: (i / 8) * Math.PI * 2,
        speed: 0.34 + (i % 3) * 0.06,
        ampX: 8.6 + (i % 2) * 2.2,
        ampZ: 4.8 + ((i + 1) % 2) * 1.4,
      });
    }

    // Warm timber & glass Pavillon Esplanade Tranquille chalet beside the rink (+X side)
    const pav = new THREE.Group();
    pav.position.set(17.5, 0.2, -3.5);
    const pavGlass = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(10.5, 6.2, 16.5)),
      this.marketGlowMat,
    );
    pavGlass.position.y = 3.1;
    const pavFrame = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.4, 0.9, 17.6)), timberMat);
    pavFrame.position.y = 6.5;
    const pavRoof = new THREE.Mesh(this.track(new THREE.BoxGeometry(13.2, 0.85, 19.6)), darkTimberMat);
    pavRoof.position.y = 7.2;
    pavRoof.castShadow = true;
    pav.add(pavGlass, pavFrame, pavRoof);
    for (let fz = -7.5; fz <= 7.5; fz += 2.5) {
      const fin = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.35, 6.4, 0.45)), timberMat);
      fin.position.set(-5.45, 3.2, fz);
      pav.add(fin);
    }
    makeSolidSign(pav, 'ESPLANADE TRANQUILLE', '#2e1d12', '#fff8eb', '#38bdf8', 11.2, 1.45, -5.8, 6.9, 0, -Math.PI / 2);
    esp.add(pav);

    // Grand Marché de Noël (8 charming timber A-frame market chalets + glowing Christmas tree!)
    const chaletWallGeo = this.track(new THREE.BoxGeometry(3.4, 2.3, 2.8));
    const chaletWinGeo = this.track(new THREE.BoxGeometry(2.3, 1.25, 0.2));
    const chaletRoofGeo = this.track(new THREE.ConeGeometry(2.85, 2.15, 4));
    chaletRoofGeo.rotateY(Math.PI / 4);
    const garlandGeo = this.track(new THREE.BoxGeometry(3.55, 0.24, 0.26));

    for (let i = 0; i < 8; i++) {
      const row = i < 4 ? 0 : 1;
      const col = i % 4;
      const ch = new THREE.Group();
      ch.position.set(-18 + col * 7.2, 0.2, 12.2 + row * 6.4);
      const body = new THREE.Mesh(chaletWallGeo, timberMat);
      body.position.y = 1.15;
      body.castShadow = true;
      const win = new THREE.Mesh(chaletWinGeo, this.marketGlowMat);
      win.position.set(0, 1.32, -1.42);
      const roof = new THREE.Mesh(chaletRoofGeo, darkTimberMat);
      roof.position.y = 3.25;
      roof.castShadow = true;
      const awning = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.1, 0.14, 1.25)), awningMat);
      awning.position.set(0, 2.15, -1.85);
      awning.rotation.x = 0.42;
      const garland = new THREE.Mesh(garlandGeo, pineMat);
      garland.position.set(0, 2.35, -1.48);
      ch.add(body, win, roof, awning, garland);
      esp.add(ch);
    }

    // Glowing Sainte-Catherine Christmas tree with golden star topper
    const treeX = 12.0;
    const treeZ = 14.5;
    const trunk = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.32, 0.44, 2.0, 8)), darkTimberMat);
    trunk.position.set(treeX, 1.2, treeZ);
    esp.add(trunk);
    const tiers: ReadonlyArray<[number, number, number]> = [
      [3.2, 3.8, 3.2],
      [2.5, 3.4, 5.4],
      [1.8, 3.0, 7.4],
      [1.05, 2.4, 9.2],
    ];
    for (const [rad, th, ty] of tiers) {
      const cone = new THREE.Mesh(this.track(new THREE.ConeGeometry(rad, th, 10)), pineMat);
      cone.position.set(treeX, ty, treeZ);
      cone.castShadow = true;
      esp.add(cone);
    }
    const orbGeo = this.track(new THREE.SphereGeometry(0.18, 6, 6));
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const h = 2.6 + (k % 4) * 1.9;
      const r = 2.8 - (k % 4) * 0.62;
      const orb = new THREE.Mesh(orbGeo, k % 2 === 0 ? this.xmasGoldMat! : this.xmasRedMat!);
      orb.position.set(treeX + Math.cos(a) * r, h, treeZ + Math.sin(a) * r);
      esp.add(orb);
    }
    const star = new THREE.Mesh(
      this.track(new THREE.OctahedronGeometry(0.68, 0)),
      this.xmasGoldMat!,
    );
    star.position.set(treeX, 10.85, treeZ);
    esp.add(star);

    showcase.add(esp);

    // --- B. PLACE DES ARTS (Modern Glazed Cultural Hall @ 160, -370) ---
    const pdx = 160.0;
    const pdz = -370.0;
    const pdgy = sampleGroundY(pdx, pdz);
    const pda = new THREE.Group();
    pda.name = 'place-des-arts';
    pda.position.set(pdx, pdgy, pdz);
    pda.rotation.y = 0.98;

    const pdaPlinth = new THREE.Mesh(this.track(new THREE.BoxGeometry(58, 10, 32)), limestoneMat);
    pdaPlinth.position.y = -3.6;
    pdaPlinth.receiveShadow = true;
    const pdaGlass = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(52, 13.5, 26)),
      this.atriumGlowMat!,
    );
    pdaGlass.position.y = 7.8;
    const pdaCanopy = new THREE.Mesh(this.track(new THREE.BoxGeometry(58, 1.8, 34)), limestoneMat);
    pdaCanopy.position.y = 15.2;
    pdaCanopy.castShadow = true;
    const pdaSoffit = new THREE.Mesh(this.track(new THREE.BoxGeometry(56, 0.5, 32)), timberMat);
    pdaSoffit.position.y = 14.2;
    const pdaRoofBox = new THREE.Mesh(this.track(new THREE.BoxGeometry(38, 6.2, 18)), limestoneMat);
    pdaRoofBox.position.set(0, 19.2, -2);
    pda.add(pdaPlinth, pdaGlass, pdaCanopy, pdaSoffit, pdaRoofBox);

    const pdaColGeo = this.track(new THREE.BoxGeometry(0.95, 13.6, 0.95));
    for (let cxCol = -24; cxCol <= 24; cxCol += 8) {
      const col = new THREE.Mesh(pdaColGeo, limestoneMat);
      col.position.set(cxCol, 7.6, 15.4);
      col.castShadow = true;
      pda.add(col);
    }
    makeSolidSign(pda, 'PLACE DES ARTS', '#111827', '#ffffff', '#ff3ea5', 24, 3.2, 0, 15.6, 17.3, 0);
    showcase.add(pda);

    // --- C. MONTREAL EATON CENTRE (Sleek Glass & Stone Retail Hub @ -235, 315) ---
    const ecx = -235.0;
    const ecz = 315.0;
    const ecgy = sampleGroundY(ecx, ecz);
    const eaton = new THREE.Group();
    eaton.name = 'montreal-eaton-centre';
    eaton.position.set(ecx, ecgy, ecz);
    eaton.rotation.y = 0.98;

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

    const ecBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(44, 10, 28)), limestoneMat);
    ecBase.position.y = -3.8;
    const ecBody = new THREE.Mesh(this.track(new THREE.BoxGeometry(42, 24, 26)), eatonWallMat);
    ecBody.position.y = 12.2;
    ecBody.castShadow = true;
    ecBody.receiveShadow = true;
    // Level charcoal-granite paved plaza apron under Quartier des Spectacles stage & chalets
    const qdsX = 162.0;
    const qdsZ = -278.0;
    const qdsY = sampleGroundY(qdsX, qdsZ);
    const qdsApron = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(72, 4.0, 68)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x585f69, roughness: 0.88, metalness: 0.05 })),
    );
    qdsApron.position.set(qdsX, qdsY - 1.94, qdsZ);
    qdsApron.rotation.y = 0.98;
    qdsApron.receiveShadow = true;
    showcase.add(qdsApron);

    // Opaque architectural dark glass corner atrium (flush inside Eaton Centre, clears crosswalk!)
    const eatonAtriumMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1d3247,
        roughness: 0.22,
        metalness: 0.52,
      }),
    );
    const ecAtrium = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.5, 22.0, 14.5)), eatonAtriumMat);
    ecAtrium.position.set(-13.2, 11.4, 5.0);
    const ecCornice = new THREE.Mesh(this.track(new THREE.BoxGeometry(43.2, 1.4, 27.2)), steelMat);
    ecCornice.position.y = 24.8;
    const ecCanopy = new THREE.Mesh(this.track(new THREE.BoxGeometry(22, 1.1, 6.5)), steelMat);
    ecCanopy.position.set(-6, 6.2, 15.6);
    ecCanopy.castShadow = true;
    eaton.add(ecBase, ecBody, ecAtrium, ecCornice, ecCanopy);

    makeSolidSign(eaton, 'CENTRE EATON DE MONTRÉAL', '#0f172a', '#ffffff', '#f59e0b', 16.5, 2.5, -10.5, 7.6, 18.9, 0);
    showcase.add(eaton);

    this.group.add(showcase);
  }

  // =========================================================================
  // 3. McGILL UNIVERSITY (Matched to real photos: curved limestone Roddick Gates
  //    colonnades, approach walkway, HOT DOG CART, students playing frisbee,
  //    and neoclassical pale-greystone Arts Building w/ copper cupola & flowerbed!)
  // =========================================================================
  private buildMcGillCampus(sampleGroundY: (x: number, z: number) => number): void {
    const limestoneMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xc5bfb3, roughness: 0.85, metalness: 0.04 }),
    );
    const stoneTrimMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd6d0c4, roughness: 0.8, metalness: 0.04 }),
    );
    const ironMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.46, metalness: 0.78 }),
    );
    const bronzeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x8f6b36, roughness: 0.36, metalness: 0.72 }),
    );
    const roofCopperMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x4b7f6e, roughness: 0.45, metalness: 0.42 }),
    );
    const slateRoofMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3b434c, roughness: 0.74, metalness: 0.14 }),
    );
    const mcgillRedMat = this.track(new THREE.MeshStandardMaterial({ color: 0xed1b2f, roughness: 0.65 }));
    const spruceMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1d4d2c, roughness: 0.88 }));
    const winTex = createGreystoneWindowTex();
    if (winTex) this.track(winTex);
    const artsWallMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(winTex ? { map: winTex } : {}),
        color: winTex ? 0xffffff : 0xb8b4ab,
        roughness: 0.82,
      }),
    );
    const clockTex = createClockFaceTex();
    const clockMat = clockTex ? this.track(new THREE.MeshBasicMaterial({ map: clockTex })) : limestoneMat;
    if (clockTex) this.track(clockTex);
    const friezeTex = createLimestoneFriezeTex('McGILL UNIVERSITY');
    const friezeMat = friezeTex
      ? this.track(new THREE.MeshStandardMaterial({ map: friezeTex, roughness: 0.8 }))
      : stoneTrimMat;
    if (friezeTex) this.track(friezeTex);

    const root = new THREE.Group();
    root.name = 'mcgill-university';

    // A. Faithfully rebuilt RODDICK GATES: smooth curved Doric colonnades, 10 fluted columns,
    //    solid sculpted clock piers (front & back clocks!), open wrought-iron picket gates,
    //    carved McGILL UNIVERSITY frieze & realistic Sugar Maple flanking trees!
    const gx = -537.3;
    const gz = 123.5;
    const ggy = sampleGroundY(gx, gz);
    const gateRotY = 0.96;
    const gates = new THREE.Group();
    gates.name = 'roddick-gates';
    gates.position.set(gx, ggy, gz);
    gates.rotation.y = gateRotY;

    const toWorldXZ = (lx: number, lz: number): [number, number] => {
      const c = Math.cos(gateRotY);
      const s = Math.sin(gateRotY);
      return [gx + lx * c + lz * s, gz - lx * s + lz * c];
    };

    const colShaftGeo = this.track(new THREE.CylinderGeometry(0.38, 0.45, 5.4, 12));
    const colBaseGeo = this.track(new THREE.BoxGeometry(1.12, 0.34, 1.12));
    const colCapGeo = this.track(new THREE.CylinderGeometry(0.56, 0.40, 0.28, 12));
    const colAbacusGeo = this.track(new THREE.BoxGeometry(1.18, 0.24, 1.18));

    const curveRadius = 15.5;
    const wingCurveAmp = 8.5; // real wing tips sit ~6.9 m forward of centre
    const treePlacements: Array<{ wx: number; wz: number; scale: number; yaw: number }> = [];

    for (const side of [-1, 1]) {
      // Smooth continuous curved limestone plinth wall + curved entablature arc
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
        const lowWall = new THREE.Mesh(this.track(new THREE.BoxGeometry(len, 0.95, 1.35)), limestoneMat);
        lowWall.position.set(mx, 0.47, mz);
        lowWall.rotation.y = yaw;
        const entab = new THREE.Mesh(this.track(new THREE.BoxGeometry(len, 1.05, 1.55)), stoneTrimMat);
        entab.position.set(mx, 6.75, mz);
        entab.rotation.y = yaw;
        const cornice = new THREE.Mesh(this.track(new THREE.BoxGeometry(len + 0.1, 0.34, 1.92)), limestoneMat);
        cornice.position.set(mx, 7.42, mz);
        cornice.rotation.y = yaw;
        lowWall.castShadow = true;
        entab.castShadow = true;
        gates.add(lowWall, entab, cornice);

        // Expose world-space wing segment collider
        const [cwx, cwz] = toWorldXZ(mx, mz);
        this.roddickGatesColliders.push(
          this.makeOrientedBoxCollider(cwx, cwz, len * 0.5, 0.85, gateRotY + yaw),
        );
      }

      // 5 fluted Doric columns per wing (= 10 total!) with square bases & capitals
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const a = 0.28 + t * 0.92;
        const wx = side * (6.2 + (1 - Math.cos(a - 0.28)) * curveRadius * 1.65);
        const wz = Math.sin(a - 0.28) * wingCurveAmp;
        const cBase = new THREE.Mesh(colBaseGeo, stoneTrimMat);
        cBase.position.set(wx, 1.12, wz);
        const cShaft = new THREE.Mesh(colShaftGeo, limestoneMat);
        cShaft.position.set(wx, 3.85, wz);
        cShaft.castShadow = true;
        const cCap = new THREE.Mesh(colCapGeo, stoneTrimMat);
        cCap.position.set(wx, 6.08, wz);
        const cAb = new THREE.Mesh(colAbacusGeo, stoneTrimMat);
        cAb.position.set(wx, 6.26, wz);
        gates.add(cBase, cShaft, cCap, cAb);
      }

      // Solid sculpted inner & outer limestone gate piers (clocks on BOTH front & back!)
      const [px, pz] = [side * 5.2, 0];
      const pier = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.6, 9.6, 2.6)), limestoneMat);
      pier.position.set(px, 4.8, pz);
      pier.castShadow = true;
      const pBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.2, 1.2, 3.2)), stoneTrimMat);
      pBase.position.set(px, 0.6, pz);
      const pCap = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.3, 0.8, 3.3)), stoneTrimMat);
      pCap.position.set(px, 9.8, pz);
      const finial = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.45, 10, 10)), bronzeMat);
      finial.position.set(px, 10.65, pz);
      // Solid 3D bronze clock faces on BOTH front (+Z) and back (-Z)!
      const clockGeo = this.track(new THREE.CylinderGeometry(0.88, 0.88, 0.16, 18));
      clockGeo.rotateX(Math.PI / 2);
      const clockFront = new THREE.Mesh(clockGeo, [bronzeMat, clockMat, clockMat]);
      clockFront.position.set(px, 7.6, pz + 1.36);
      const clockBack = new THREE.Mesh(clockGeo, [bronzeMat, clockMat, clockMat]);
      clockBack.position.set(px, 7.6, pz - 1.36);
      gates.add(pier, pBase, pCap, finial, clockFront, clockBack);

      // Expose world-space pier base collider
      const [pwx, pwz] = toWorldXZ(px, pz);
      this.roddickGatesColliders.push(this.makeOrientedBoxCollider(pwx, pwz, 1.65, 1.65, gateRotY));

      // Solid carved McGILL UNIVERSITY frieze plaque following curved wing tangent
      const midIdx = Math.floor(arcSegs * 0.5);
      const [fx, fz] = plinthCurve[midIdx];
      const [fx0, fz0] = plinthCurve[midIdx - 1];
      const [fx1, fz1] = plinthCurve[midIdx + 1];
      const fYaw = -Math.atan2(fz1 - fz0, fx1 - fx0);
      const fBox = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.6, 0.78, 0.24)), [
        stoneTrimMat,
        stoneTrimMat,
        stoneTrimMat,
        stoneTrimMat,
        friezeMat,
        friezeMat,
      ]);
      fBox.position.set(fx, 6.8, fz + 0.92);
      fBox.rotation.y = fYaw;
      gates.add(fBox);

      // Open wrought-iron picket gates (NO solid black slab!), swung back against the piers
      const leafGrp = new THREE.Group();
      leafGrp.position.set(side * 3.6, 0, 0.0);
      leafGrp.rotation.y = side * 1.3;
      const picketGeo = this.track(new THREE.CylinderGeometry(0.04, 0.04, 4.1, 6));
      for (let b = 0; b <= 6; b++) {
        const picket = new THREE.Mesh(picketGeo, ironMat);
        picket.position.set(side * (0.18 + b * 0.42), 2.25, 0);
        picket.castShadow = true;
        leafGrp.add(picket);
      }
      const railGeo = this.track(new THREE.BoxGeometry(2.75, 0.12, 0.1));
      const topBar = new THREE.Mesh(railGeo, bronzeMat);
      topBar.position.set(side * 1.44, 4.1, 0);
      const midBar = new THREE.Mesh(railGeo, ironMat);
      midBar.position.set(side * 1.44, 2.2, 0);
      const botBar = new THREE.Mesh(railGeo, ironMat);
      botBar.position.set(side * 1.44, 0.55, 0);
      leafGrp.add(topBar, midBar, botBar);
      gates.add(leafGrp);

      // Record realistic Sugar Maple tree placements flanking the Roddick Gates lawn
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
    root.add(gates);

    // Build realistic multi-branch Sugar Maple trees from realisticTrees.ts (2 InstancedMesh draw calls)
    if (treePlacements.length > 0) {
      const trees = createRealisticTreeAssets();
      this.realisticTrees = trees;
      const n = treePlacements.length;
      const trunkMesh = new THREE.InstancedMesh(trees.mapleTrunkGeo, trees.mapleTrunkMat, n);
      const canopyMesh = new THREE.InstancedMesh(trees.mapleCanopyGeo, trees.mapleCanopyMat, n);
      trunkMesh.name = 'mcgill-gate-tree-trunks';
      canopyMesh.name = 'mcgill-gate-tree-canopies';
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      canopyMesh.castShadow = true;
      canopyMesh.receiveShadow = true;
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
        // Subtle 25% autumn-amber sugar maple accent among lush summer maples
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
      root.add(trunkMesh, canopyMesh);
    }

    // B. Terrain-following 9 m wide McGill Campus Drive (granite pavers + darker drainage curbs)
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
    const driveGeo = this.buildTerrainRibbonGeometry(
      drivePolyline,
      9.0,
      sampleGroundY,
      0.10,
      4.0,
      2.6,
      6.0,
    );
    const driveMesh = new THREE.Mesh(driveGeo, driveMat);
    driveMesh.name = 'mcgill-campus-drive';
    driveMesh.receiveShadow = true;
    root.add(driveMesh);
    for (const edgeSide of [-1, 1]) {
      const curbGeo = this.buildTerrainRibbonGeometry(
        drivePolyline,
        0.38,
        sampleGroundY,
        0.13,
        4.0,
        1.0,
        6.0,
        edgeSide * 4.5,
      );
      const curbMesh = new THREE.Mesh(curbGeo, curbMat);
      curbMesh.receiveShadow = true;
      root.add(curbMesh);
    }

    // C. Classic Montreal HOT DOG CART parked cleanly BESIDE the McGill approach road (shifted +40, -32)
    const cart = new THREE.Group();
    cart.position.set(-566.0, sampleGroundY(-566.0, 94.0), 94.0);
    cart.rotation.y = 0.96;
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.82 }));
    const cartBody = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.1, 1.05, 1.0)), steelMat);
    cartBody.position.y = 0.72;
    cartBody.castShadow = true;
    const wheelGeo = this.track(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 10));
    wheelGeo.rotateZ(Math.PI / 2);
    const tireMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.8 }));
    for (const wz of [-0.35, 0.35]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(-1.12, 0.28, wz);
      cart.add(w);
    }
    const umbPole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6)), steelMat);
    umbPole.position.y = 1.9;
    const umbTop = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(1.75, 0.72, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.72 })),
    );
    umbTop.position.y = 3.05;
    umbTop.castShadow = true;
    const hdSign = createSignTex('HOT-DOGS · STEAMÉ', '#ffd166', '#9b1c1c', '#e63946', 256, 72);
    if (hdSign) {
      this.track(hdSign);
      const hdMat = this.track(new THREE.MeshBasicMaterial({ map: hdSign }));
      const sign = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1.9, 0.55)), hdMat);
      sign.position.set(0, 0.85, 0.52);
      cart.add(sign);
    }
    cart.add(cartBody, umbPole, umbTop);
    root.add(cart);

    // D. Animated bright flying frisbee tossed between students playing on Lower Field (shifted +40, -32)
    this.frisbeeBaseY = sampleGroundY(-602, 63);
    this.frisbeeMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.28, 0.30, 0.06, 12)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xff5a1f })),
    );
    this.frisbeeMesh.position.set(-602, this.frisbeeBaseY + 2.2, 63);
    root.add(this.frisbeeMesh);

    // E. Photo-matched Neoclassical McGILL ARTS BUILDING + triangular pediment + copper cupola!
    const ax = -757.0;
    const az = -21.0;
    const agy = sampleGroundY(ax, az);
    const arts = new THREE.Group();
    arts.position.set(ax, agy, az);
    arts.rotation.y = 0.96;

    // Symmetrical left & right 2-story greystone wings w/ dark slate roofs & stone balustrades
    const leftWing = new THREE.Mesh(this.track(new THREE.BoxGeometry(24, 12.5, 19)), artsWallMat);
    leftWing.position.set(-22, 6.25, -1.5);
    leftWing.castShadow = true;
    const leftRoof = new THREE.Mesh(this.track(new THREE.BoxGeometry(24.8, 1.2, 19.8)), slateRoofMat);
    leftRoof.position.set(-22, 13.0, -1.5);
    const leftBal = new THREE.Mesh(this.track(new THREE.BoxGeometry(24.2, 1.15, 0.55)), stoneTrimMat);
    leftBal.position.set(-22, 13.8, 8.0);
    const rightWing = leftWing.clone();
    rightWing.position.x = 22;
    const rightRoof = leftRoof.clone();
    rightRoof.position.x = 22;
    const rightBal = leftBal.clone();
    rightBal.position.x = 22;
    arts.add(leftWing, leftRoof, leftBal, rightWing, rightRoof, rightBal);

    // Projecting 3-story central pavilion w/ deep foundation skirt
    const artsBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(72, 4.0, 26)), limestoneMat);
    artsBase.position.set(0, -1.6, -0.5);
    const centerPav = new THREE.Mesh(this.track(new THREE.BoxGeometry(22, 17.2, 23)), artsWallMat);
    centerPav.position.set(0, 8.6, 0);
    centerPav.castShadow = true;
    centerPav.receiveShadow = true;
    const centerRoof = new THREE.Mesh(this.track(new THREE.BoxGeometry(23.2, 1.4, 24.2)), slateRoofMat);
    centerRoof.position.set(0, 17.6, 0);
    arts.add(artsBase, centerPav, centerRoof);

    // Triangular classical pediment crowning the center pavilion & portico
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-11.4, 0);
    pedShape.lineTo(11.4, 0);
    pedShape.lineTo(0, 4.8);
    pedShape.closePath();
    const pedGeo = this.track(new THREE.ExtrudeGeometry(pedShape, { depth: 3.8, bevelEnabled: false }));
    const pediment = new THREE.Mesh(pedGeo, stoneTrimMat);
    pediment.position.set(0, 17.2, 9.6);
    arts.add(pediment);

    // 4-column classical portico w/ capitals, entablature frieze & grand entrance steps
    const pColGeo = this.track(new THREE.CylinderGeometry(0.46, 0.56, 8.2, 12));
    const pCapGeo = this.track(new THREE.BoxGeometry(1.28, 0.34, 1.28));
    for (const cx of [-6.0, -2.0, 2.0, 6.0]) {
      const c = new THREE.Mesh(pColGeo, limestoneMat);
      c.position.set(cx, 5.1, 13.8);
      c.castShadow = true;
      const cp = new THREE.Mesh(pCapGeo, stoneTrimMat);
      cp.position.set(cx, 9.3, 13.8);
      arts.add(c, cp);
    }
    const porticoRoof = new THREE.Mesh(this.track(new THREE.BoxGeometry(15.6, 1.4, 5.2)), stoneTrimMat);
    porticoRoof.position.set(0, 10.1, 12.6);
    const stepA = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.8, 0.6, 6.0)), limestoneMat);
    stepA.position.set(0, 0.3, 15.0);
    const stepB = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.2, 0.6, 4.6)), stoneTrimMat);
    stepB.position.set(0, 0.9, 14.3);
    arts.add(porticoRoof, stepA, stepB);

    // Twin iconic evergreen spruces framing the Arts Building entrance
    for (const sx of [-13.5, 13.5]) {
      const sp = new THREE.Mesh(this.track(new THREE.ConeGeometry(3.2, 11.5, 10)), spruceMat);
      sp.position.set(sx, 6.2, 13.2);
      sp.castShadow = true;
      arts.add(sp);
    }

    // Circular floral garden bed directly in front of the portico steps
    const flowerRing = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.2, 4.4, 0.55, 16)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xd93850, roughness: 0.85 })),
    );
    flowerRing.position.set(0, 0.28, 22.5);
    arts.add(flowerRing);

    // Iconic two-tier octagonal dark cupola + weathered verdigris copper dome + McGill flag!
    const cupolaBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(7.2, 4.2, 7.2)), limestoneMat);
    cupolaBase.position.y = 20.8;
    const cupolaDrum = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.4, 3.6, 5.2, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.8 })),
    );
    cupolaDrum.position.y = 25.0;
    const cupolaDome = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(3.5, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      roofCopperMat,
    );
    cupolaDome.position.y = 27.6;
    const flagPole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.11, 0.11, 6.8, 6)), limestoneMat);
    flagPole.position.y = 33.4;
    const flag = new THREE.Mesh(this.track(new THREE.PlaneGeometry(3.2, 1.8)), mcgillRedMat);
    flag.position.set(1.6, 35.8, 0);
    arts.add(cupolaBase, cupolaDrum, cupolaDome, flagPole, flag);

    root.add(arts);
    this.group.add(root);
  }

  // =========================================================================
  // 4. CONCORDIA UNIVERSITY (Matched to real photo: white precast waffle-grid
  //    Hall Building over dark charcoal arcade + EV & JMSB towers!)
  // =========================================================================
  private buildConcordiaCampus(sampleGroundY: (x: number, z: number) => number): void {
    const burgundyMat = this.track(new THREE.MeshStandardMaterial({ color: 0x912338, roughness: 0.6 }));
    const whiteTrimMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.72 }));

    // Crisp bright white vertical precast concrete fin waffle-grid (exact match to concordia_hall.jpg!)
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
    const hGrp = new THREE.Group();
    hGrp.position.set(hx, hgy, hz);
    hGrp.rotation.y = 0.97;

    // Recessed dark-glass mullioned lobby core fronted by 24 sculpted concrete arcade columns (matches real photo!)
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
          : {
              color: 0x132232,
              roughness: 0.14,
              metalness: 0.55,
            },
      ),
    );
    const arcadeLobby = new THREE.Mesh(this.track(new THREE.BoxGeometry(49, 10, 41)), lobbyGlassMat);
    arcadeLobby.position.y = 5;
    hGrp.add(arcadeLobby);

    const colGeo = this.track(new THREE.BoxGeometry(1.15, 10.2, 1.15));
    const colPositionsX = [-27.5, -18.3, -9.2, 0, 9.2, 18.3, 27.5];
    const colPositionsZ = [-23.5, -11.75, 0, 11.75, 23.5];
    for (const cx of colPositionsX) {
      for (const cz of [-23.5, 23.5]) {
        const col = new THREE.Mesh(colGeo, whiteTrimMat);
        col.position.set(cx, 5.1, cz);
        col.castShadow = true;
        hGrp.add(col);
      }
    }
    for (const cz of colPositionsZ.slice(1, -1)) {
      for (const cx of [-27.5, 27.5]) {
        const col = new THREE.Mesh(colGeo, whiteTrimMat);
        col.position.set(cx, 5.1, cz);
        col.castShadow = true;
        hGrp.add(col);
      }
    }
    const overhang = new THREE.Mesh(this.track(new THREE.BoxGeometry(59.5, 2.6, 51.5)), whiteTrimMat);
    overhang.position.y = 11.2;
    const hallUpper = new THREE.Mesh(this.track(new THREE.BoxGeometry(58, 40, 50)), hallMat);
    hallUpper.position.y = 32.5;
    hallUpper.castShadow = true;
    hallUpper.receiveShadow = true;
    const hCap = new THREE.Mesh(this.track(new THREE.BoxGeometry(59, 1.8, 51)), burgundyMat);
    hCap.position.y = 53.2;
    hGrp.add(overhang, hallUpper, hCap);

    const hSign = createSignTex('CONCORDIA · PAVILLON H', '#912338', '#ffffff', '#e6b83a');
    if (hSign) {
      this.track(hSign);
      const sMat = this.track(new THREE.MeshBasicMaterial({ map: hSign }));
      const banner = new THREE.Mesh(this.track(new THREE.PlaneGeometry(22, 3.6)), sMat);
      banner.position.set(0, 11.2, 26.2);
      hGrp.add(banner);
    }
    root.add(hGrp);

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

    // Sweeping curved silver cantilevered canopy & orange-accented Pavillon GM / Métro Guy-Concordia entrance!
    const gmX = -834.0;
    const gmZ = 886.0;
    const gmY = sampleGroundY(gmX, gmZ);
    const gm = new THREE.Group();
    gm.position.set(gmX, gmY, gmZ);
    gm.rotation.y = 0.97;
    const silverCanopyMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.72 }),
    );
    const orangeAccentMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.25 }),
    );
    const gmPoleMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.7 }),
    );
    const canopy = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(7.2, 7.2, 0.48, 20, 1, false, -Math.PI / 2, Math.PI)),
      silverCanopyMat,
    );
    canopy.position.set(0, 4.6, 0);
    // Support columns grounding the canopy cleanly to the plaza
    for (const px of [-5.2, 5.2]) {
      const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.18, 0.20, 4.6, 8)), gmPoleMat);
      col.position.set(px, 2.3, 1.8);
      gm.add(col);
    }
    const orangeBand = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.6, 0.46, 0.8)), orangeAccentMat);
    orangeBand.position.set(0, 5.05, 0.4);
    const gmSign = createSignTex('MÉTRO GUY-CONCORDIA · PAVILLON GM', '#0055a4', '#ffffff', '#ef4444', 512, 80);
    if (gmSign) {
      this.track(gmSign);
      const gmMat = this.track(new THREE.MeshBasicMaterial({ map: gmSign }));
      const gBannerF = new THREE.Mesh(this.track(new THREE.PlaneGeometry(10.5, 1.65)), gmMat);
      gBannerF.position.set(0, 4.9, 7.55);
      const gBannerB = new THREE.Mesh(this.track(new THREE.PlaneGeometry(10.5, 1.65)), gmMat);
      gBannerB.position.set(0, 4.9, 7.45);
      gBannerB.rotation.y = Math.PI;
      gm.add(gBannerF, gBannerB);
    }
    gm.add(canopy, orangeBand);
    root.add(gm);

    this.group.add(root);
  }

  // =========================================================================
  // 5. OLD MONTREAL — OLD EUROPE COBBLESTONES, QUÉBEC FLAGS & FESTIVE CHRISTMAS LIGHTS!
  // =========================================================================
  private buildOldMontrealFestive(sampleGroundY: (x: number, z: number) => number): void {
    const px = 1154.7;
    const pz = -311.2;
    const gy = sampleGroundY(px, pz);

    const root = new THREE.Group();
    root.name = 'place-jacques-cartier-festive';

    const graniteMat = this.track(new THREE.MeshStandardMaterial({ color: 0xa29d94, roughness: 0.85 }));
    const poleMat = this.track(new THREE.MeshStandardMaterial({ color: 0x20252d, roughness: 0.48, metalness: 0.65 }));
    const garlandMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1b522c, roughness: 0.9 }));
    const lightGoldMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffdc7a }));
    const ribbonRedMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc91d32, roughness: 0.6 }));

    // Nelson's Column & festive Old Montreal café terrasse umbrellas
    const sq = new THREE.Group();
    sq.position.set(px, gy, pz);
    const ped = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.2, 4.4, 5.2)), graniteMat);
    ped.position.y = 2.2;
    ped.castShadow = true;
    const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.15, 1.45, 15.5, 16)), graniteMat);
    col.position.y = 12.1;
    col.castShadow = true;
    const statue = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.65, 2.2, 6, 8)), graniteMat);
    statue.position.y = 21.4;
    sq.add(ped, col, statue);

    const umbColors = [0x8f1d24, 0x1b523b, 0xc78122, 0x1d3b66];
    const umbMats = umbColors.map((hex) =>
      this.track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82 })),
    );
    const umbTopGeo = this.track(new THREE.ConeGeometry(2.3, 0.85, 8));
    const umbPoleGeo = this.track(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6));
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const idx = Math.floor(i / 2);
      const uPole = new THREE.Mesh(umbPoleGeo, poleMat);
      uPole.position.set(side * 12.5, 1.4, -14 + idx * 9.5);
      const uTop = new THREE.Mesh(umbTopGeo, umbMats[i % umbMats.length]);
      uTop.position.set(side * 12.5, 2.85, -14 + idx * 9.5);
      uTop.castShadow = true;
      sq.add(uPole, uTop);
    }
    root.add(sq);

    // Overhead warm golden Christmas string lights, evergreen garlands & waving Québec flags
    // CENTERED directly over the verified Rue Saint-Paul Est & Ouest polylines!
    const flagTex = createQuebecFlagTex();
    const flagMat = flagTex
      ? this.track(new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide }))
      : ribbonRedMat;
    if (flagTex) this.track(flagTex);

    // Build festive spans directly along exact road centerline segments (local z = 0, perpendicular span)
    const addFestiveSpan = (x: number, z: number, roadDirX: number, roadDirZ: number) => {
      const sy = sampleGroundY(x, z);
      const rotY = Math.atan2(roadDirX, roadDirZ); // local +Z aligns with road, local +X spans across street!
      const span = new THREE.Group();
      span.position.set(x, sy, z);
      span.rotation.y = rotY;

      // Twin subtle wrought-iron anchor posts framing the cobblestone street
      const postL = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.10, 0.13, 6.6, 6)), poleMat);
      postL.position.set(-5.6, 3.3, 0);
      const postR = postL.clone();
      postR.position.x = 5.6;
      span.add(postL, postR);

      // Lush evergreen festive garland arching cleanly over the street centerline (z = 0)
      const garland = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.26, 0.26, 11.4, 8)), garlandMat);
      garland.rotation.z = Math.PI / 2;
      garland.position.set(0, 6.3, 0);
      span.add(garland);

      // Twinkling warm golden string-light bulbs draped across the road
      for (let b = -5; b <= 5; b++) {
        const dip = Math.cos((b / 5) * Math.PI * 0.5) * 0.55;
        const bulb = new THREE.Mesh(bulbGeo, lightGoldMat);
        bulb.position.set(b * 1.02, 5.95 - dip, 0);
        span.add(bulb);
      }
      const centerBow = new THREE.Mesh(bowGeo, ribbonRedMat);
      centerBow.position.set(0, 5.82, 0);
      span.add(centerBow);

      // Twin waving blue-and-white Québec fleur-de-lis flags mounted cleanly on horizontal top arms (never crossing the flag!)
      for (const side of [-1, 1]) {
        const flagArm = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.04, 0.04, 1.85, 6)), poleMat);
        flagArm.rotation.z = Math.PI / 2;
        flagArm.position.set(side * 4.55, 5.66, 0);
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.position.set(side * 4.35, 5.05, 0);
        span.add(flagArm, flag);
      }

      root.add(span);
    };

    const stPaulPolylines: ReadonlyArray<ReadonlyArray<[number, number]>> = [
      // Rue Saint-Paul Est (past Place Jacques-Cartier!)
      [
        [1291.4, -528.0],
        [1217.4, -304.9],
        [1209.9, -282.7],
        [1174.4, -185.8],
        [1126.5, -102.7],
        [1107.6, -62.4],
      ],
      // Rue Saint-Paul Ouest
      [
        [1107.6, -62.4],
        [1069.4, 24.9],
        [1048.7, 86.9],
        [991.6, 250.5],
        [916.4, 420.2],
      ],
    ];
    const bulbGeo = this.track(new THREE.SphereGeometry(0.22, 6, 6));
    const flagGeo = this.track(new THREE.PlaneGeometry(1.75, 1.18));
    const bowGeo = this.track(new THREE.SphereGeometry(0.32, 6, 6));

    // Warm dusty-rose / terracotta-grey European granite-sett cobblestones (matched to old-montreal.jpg!)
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

    // Hot-pink bougainvillea floral columns, dark-green Café Olimpico awning & souvenir stands (matched to old-montreal.jpg!)
    const flowerPinkMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe11d74, roughness: 0.78 }));
    const foliageMat = this.track(new THREE.MeshStandardMaterial({ color: 0x20572c, roughness: 0.9 }));
    const planterMat = this.track(new THREE.MeshStandardMaterial({ color: 0x272a2f, roughness: 0.85 }));
    const olimpicoAwningMat = this.track(new THREE.MeshStandardMaterial({ color: 0x154734, roughness: 0.8 }));
    const flowerGeo = this.track(new THREE.DodecahedronGeometry(0.46, 0));
    const standPalette = [0xfacc15, 0xef4444, 0x3b82f6];
    const cornerSpots: ReadonlyArray<[number, number, number]> = [
      [1184.0, -212.0, 0.36],
      [1156.0, -148.0, 0.50],
      [1128.0, -100.0, 0.44],
    ];
    for (let ci = 0; ci < cornerSpots.length; ci++) {
      const [bx, bz, brot] = cornerSpots[ci];
      const by = sampleGroundY(bx, bz);
      const grp = new THREE.Group();
      grp.position.set(bx, by, bz);
      grp.rotation.y = brot;
      for (const side of [-1, 1]) {
        const box = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.85, 0.65, 0.85)), planterMat);
        box.position.set(side * 4.5, 0.32, 0);
        const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.24, 0.28, 3.8, 6)), foliageMat);
        col.position.set(side * 4.5, 2.5, 0);
        grp.add(box, col);
        for (let fi = 0; fi < 5; fi++) {
          const bloom = new THREE.Mesh(flowerGeo, flowerPinkMat);
          bloom.position.set(
            side * 4.5 + Math.cos(fi * 1.4) * 0.28,
            1.4 + fi * 0.62,
            Math.sin(fi * 1.4) * 0.28,
          );
          grp.add(bloom);
        }
      }
      if (ci === 0) {
        // Dark-green Café Olimpico curved awning + vibrant postcard/souvenir sidewalk stand
        const awning = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.2, 0.22, 1.8)), olimpicoAwningMat);
        awning.position.set(-6.4, 3.1, 0);
        awning.rotation.z = 0.22;
        const stand = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(1.4, 1.9, 2.4)),
          this.track(new THREE.MeshStandardMaterial({ color: standPalette[ci % 3], roughness: 0.7 })),
        );
        stand.position.set(5.4, 0.95, 2.2);
        grp.add(awning, stand);
      }
      root.add(grp);
    }

    for (const line of stPaulPolylines) {
      // Terrain-following cobblestone ribbon constrained to roadway width (6.4 m < 6.8 m road)
      const ribbonGeo = this.buildTerrainRibbonGeometry(
        line,
        6.4,
        sampleGroundY,
        0.095,
        4.0,
        2.2,
        5.5,
      );
      const ribbonMesh = new THREE.Mesh(ribbonGeo, cobbleMat);
      ribbonMesh.name = 'rue-saint-paul-cobbles';
      ribbonMesh.receiveShadow = true;
      root.add(ribbonMesh);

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

    this.group.add(root);
  }

  // =========================================================================
  // 6. RUE SAINTE-CATHERINE COMMERCIAL CORRIDOR BANNERS
  // =========================================================================
  private buildSainteCatherineBanners(sampleGroundY: (x: number, z: number) => number): void {
    const tex = createSignTex('SAINTE-CATHERINE · MONTRÉAL', '#d92d38', '#ffffff', '#ffd166');
    if (!tex) return;
    this.track(tex);
    const mat = this.track(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const poleMat = this.track(new THREE.MeshStandardMaterial({ color: 0x222730, roughness: 0.5, metalness: 0.6 }));
    const poleGeo = this.track(new THREE.CylinderGeometry(0.14, 0.16, 7.6, 8));
    const bannerGeo = this.track(new THREE.PlaneGeometry(7.2, 1.25));

    const spots: ReadonlyArray<[number, number, number]> = [
      [-186.8, 271.0, -2.175],
      [-307.8, 444.3, -2.158],
      [166.2, -279.9, -2.12],
      [-689.8, 996.0, -2.193],
    ];
    for (const [x, z, rotY] of spots) {
      const gy = sampleGroundY(x, z);
      const arch = new THREE.Group();
      arch.position.set(x, gy, z);
      arch.rotation.y = rotY + Math.PI * 0.5;
      const pL = new THREE.Mesh(poleGeo, poleMat);
      pL.position.set(-4.2, 3.8, 0);
      const pR = new THREE.Mesh(poleGeo, poleMat);
      pR.position.set(4.2, 3.8, 0);
      const b = new THREE.Mesh(bannerGeo, mat);
      b.position.set(0, 6.7, 0);
      arch.add(pL, pR, b);
      this.group.add(arch);
    }

    // Iconic brushed-steel luminous circular pedestrian street-art rings ("Les Anneaux") on Rue Sainte-Catherine!
    const ringMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.90,
        roughness: 0.16,
        emissive: 0x94a3b8,
        emissiveIntensity: 0.25,
      }),
    );
    const ringGeo = this.track(new THREE.TorusGeometry(4.6, 0.19, 10, 40));
    const ringSpots: ReadonlyArray<[number, number, number]> = [
      [-196.0, 286.0, -0.62],
      [-262.0, 380.0, -0.62],
      [-340.0, 492.0, -0.62],
    ];
    for (const [rx, rz, rrot] of ringSpots) {
      const rgy = sampleGroundY(rx, rz);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(rx, rgy + 4.8, rz);
      ring.rotation.y = rrot;
      ring.castShadow = true;
      this.group.add(ring);
    }
  }

  update(dt: number, twilightFactor: number): void {
    this.elapsed += dt;

    // Gentle real-speed rotation of La Grande Roue (keeping every glass gondola upright!)
    if (this.wheelHub) {
      const angle = this.elapsed * 0.085;
      this.wheelHub.rotation.x = angle;
      for (let i = 0; i < this.gondolaPivots.length; i++) {
        this.gondolaPivots[i].rotation.x = -angle;
      }
    }

    // Dynamic pink / cyan / warm-white LED glow on La Grande Roue
    const ledBoost = 0.6 + twilightFactor * 1.45;
    if (this.wheelLedMatA && this.wheelLedMatB && this.wheelLedMatRim) {
      const hueA = (0.86 + Math.sin(this.elapsed * 0.35) * 0.06) % 1;
      const hueB = (0.54 + Math.cos(this.elapsed * 0.28) * 0.05) % 1;
      this.tmpColor.setHSL(hueA, 0.92, 0.52 + twilightFactor * 0.14).multiplyScalar(ledBoost);
      this.wheelLedMatA.color.copy(this.tmpColor);
      this.tmpColor.setHSL(hueB, 0.92, 0.54 + twilightFactor * 0.14).multiplyScalar(ledBoost);
      this.wheelLedMatB.color.copy(this.tmpColor);
      this.tmpColor.setHex(0xffeaf6).multiplyScalar(0.65 + twilightFactor * 0.95);
      this.wheelLedMatRim.color.copy(this.tmpColor);
    }

    // Twinkling Christmas tree lights on La Grande Roue island!
    if (this.xmasGoldMat && this.xmasRedMat) {
      const twinkleG = 0.85 + Math.sin(this.elapsed * 3.8) * 0.25 + twilightFactor * 0.5;
      const twinkleR = 0.85 + Math.cos(this.elapsed * 3.2) * 0.25 + twilightFactor * 0.5;
      this.xmasGoldMat.color.setHex(0xffd56a).multiplyScalar(twinkleG);
      this.xmasRedMat.color.setHex(0xff2b47).multiplyScalar(twinkleR);
    }

    // Subtle Desjardins emerald accent (no glowing crown band)
    if (this.desjardinsGreenMat) {
      this.desjardinsGreenMat.emissiveIntensity = 0.18 + twilightFactor * 0.35;
    }

    // Smooth figure-8 ice skaters on Esplanade Tranquille rink!
    if (this.skaters.length > 0) {
      for (let i = 0; i < this.skaters.length; i++) {
        const sk = this.skaters[i];
        const t = this.elapsed * sk.speed + sk.phase;
        const x = -6 + Math.sin(t) * sk.ampX;
        const z = -2 + Math.sin(t * 2) * sk.ampZ * 0.6;
        const dx = Math.cos(t) * sk.ampX * sk.speed;
        const dz = Math.cos(t * 2) * 2 * sk.ampZ * 0.6 * sk.speed;
        sk.group.position.set(x, 0.52, z);
        sk.group.rotation.y = Math.atan2(dx, dz);
        const stride = Math.sin(t * 5.2 + i) * 0.42;
        sk.leftLeg.rotation.x = stride;
        sk.rightLeg.rotation.x = -stride;
      }
    }

    if (this.rinkStringMat) {
      const sGain = 0.8 + twilightFactor * 0.9;
      this.rinkStringMat.color.setHex(0xffe4a8).multiplyScalar(sGain);
    }
    if (this.marketGlowMat) {
      this.marketGlowMat.emissiveIntensity = 0.55 + twilightFactor * 1.1;
    }

    // Animated frisbee arcing gracefully between students playing on McGill Lower Field (shifted +40, -32)
    if (this.frisbeeMesh) {
      const phase = (this.elapsed * 0.72) % 2;
      const u = phase <= 1 ? phase : 2 - phase;
      const arc = Math.sin(u * Math.PI) * 2.6;
      this.frisbeeMesh.position.x = -612 + u * 22;
      this.frisbeeMesh.position.z = 54 + u * 16;
      this.frisbeeMesh.position.y = this.frisbeeBaseY + 1.4 + arc;
      this.frisbeeMesh.rotation.y = this.elapsed * 12;
    }

    if (this.atriumGlowMat) {
      this.atriumGlowMat.emissiveIntensity = 0.28 + twilightFactor * 0.95;
    }
    if (this.lampGlowMat) {
      this.lampGlowMat.color.setHex(twilightFactor > 0.25 ? 0xffe29c : 0xeef3f8);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.realisticTrees?.dispose();
    this.realisticTrees = null;
  }
}
