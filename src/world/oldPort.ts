import * as THREE from 'three';
import { WATER_THRESHOLD_M } from './terrainHeight';

export const OLD_PORT_QUAY_Y = 2.55;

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
 * Unified water-exclusion guard used by pedestrians, crowd clusters, squirrels & pigeons.
 * Guarantees ZERO people or birds ever stand on top of Bassin Bonsecours or St. Lawrence water.
 */
export function isInOldPortWater(x: number, z: number, terrainHeightM: number): boolean {
  if (isInGrandeRoueWaterMoat(x, z)) return true;
  if (terrainHeightM < WATER_THRESHOLD_M + 0.35 && !isOnOldPortQuayDeck(x, z)) return true;
  return false;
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

function createClockFaceTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff9eb';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.fillStyle = '#1e293b';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92, i % 3 === 0 ? 8 : 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128, 52);
  ctx.moveTo(128, 128);
  ctx.lineTo(182, 148);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSlatePaverTex(repeatX = 3, repeatY = 8): THREE.CanvasTexture | null {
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
      const baseR = 92 + shade;
      const baseG = 99 + shade;
      const baseB = 108 + shade;
      ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
      // Subtle top stone bevel highlight
      ctx.fillStyle = 'rgba(220,230,240,0.06)';
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, 2);
    }
  }
  // Subtle dark stone mortar joints
  ctx.strokeStyle = 'rgba(34,38,44,0.55)';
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
  // Subtle horizontal panel seam lines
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

function makeStrut(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  track: <T extends { dispose: () => void }>(o: T) => T,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = track(new THREE.CylinderGeometry(radius, radius, Math.max(0.01, len), 6));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/**
 * Complete Vieux-Port de Montréal (Old Port) waterfront suite:
 * - Continuous paved Promenade du Vieux-Port boardwalk & concrete seawall
 * - Montreal Science Centre & Cinéma IMAX®TELUS (Quai King-Edward)
 * - Voiles en Voiles twin wooden pirate-ship adventure & amusement park
 * - MTL Zipline & cantilevered Bungee Jump tower (with animated riders!)
 * - Tour de l'Horloge (1922 white maritime Clock Tower) & Plage de l'Horloge beach
 */
export class MontrealOldPort {
  readonly group = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Animated handles
  private zipliner: THREE.Group | null = null;
  private bungeeJumper: THREE.Group | null = null;
  private bungeeCord: THREE.Mesh | null = null;
  private imaxGlassMat: THREE.MeshStandardMaterial | null = null;
  private towerLedMat: THREE.MeshBasicMaterial | null = null;
  private lampGlowMat: THREE.MeshBasicMaterial | null = null;
  private clockGlowMat: THREE.MeshBasicMaterial | null = null;
  private slatePaveMat: THREE.MeshStandardMaterial | null = null;
  private signBackMat: THREE.MeshStandardMaterial | null = null;
  private elapsed = 0;

  private readonly zipStart = new THREE.Vector3(1545.0, OLD_PORT_QUAY_Y + 30.5, -415.0);
  private readonly zipEnd = new THREE.Vector3(1432.0, OLD_PORT_QUAY_Y + 9.5, -296.0);

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-old-port';
    const slateTex = createSlatePaverTex(4, 12);
    if (slateTex) this.track(slateTex);
    this.slatePaveMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(slateTex ? { map: slateTex } : {}),
        color: slateTex ? 0xffffff : 0x5c636c,
        roughness: 0.86,
        metalness: 0.06,
      }),
    );
    this.signBackMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.48, metalness: 0.65 }),
    );
    this.buildPromenadeAndQuays(sampleGroundY);
    this.buildScienceCentreAndImax();
    this.buildVoilesEnVoiles();
    this.buildZiplineAndBungeeTower();
    this.buildClockTowerAndBeach();
  }

  /** Solid 3D double-sided boxed sign (zero floating single-sided planes!). */
  private addSolidSignBox(
    parent: THREE.Object3D,
    tex: THREE.CanvasTexture | null,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    fallbackColor = 0x1e293b,
    emissive = false,
  ): THREE.Mesh {
    const faceMat = this.track(
      emissive
        ? new THREE.MeshBasicMaterial(tex ? { map: tex } : { color: fallbackColor })
        : new THREE.MeshStandardMaterial(
            tex ? { map: tex, roughness: 0.45 } : { color: fallbackColor, roughness: 0.55 },
          ),
    );
    const sideMat = this.signBackMat!;
    const mats = [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat];
    const box = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), mats);
    box.position.set(x, y, z);
    box.rotation.y = rotY;
    box.castShadow = true;
    parent.add(box);
    return box;
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }

  private addQuaySlab(
    cx: number,
    cz: number,
    w: number,
    d: number,
    rotY = 0,
    topMat: THREE.Material,
    wallMat: THREE.Material,
    topY = OLD_PORT_QUAY_Y,
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rotY;
    const h = topY + 1.6;
    const wall = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), wallMat);
    wall.position.y = topY - h * 0.5 - 0.14;
    wall.receiveShadow = true;
    const cap = new THREE.Mesh(this.track(new THREE.BoxGeometry(w + 0.5, 0.28, d + 0.5)), topMat);
    cap.position.y = topY - 0.14;
    cap.receiveShadow = true;
    g.add(wall, cap);
    this.group.add(g);
    return g;
  }

  // =========================================================================
  // A. Continuous Paved Promenade du Vieux-Port & Concrete Seawall
  // =========================================================================
  private buildPromenadeAndQuays(sampleGroundY: (x: number, z: number) => number): void {
    const paveMat = this.slatePaveMat!;
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));
    const woodMat = this.track(new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.84 }));
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.48, metalness: 0.7 }));
    this.lampGlowMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));

    const bollardGeo = this.track(new THREE.CylinderGeometry(0.16, 0.20, 0.95, 8));
    const poleGeo = this.track(new THREE.CylinderGeometry(0.10, 0.13, 4.2, 8));
    const globeGeo = this.track(new THREE.SphereGeometry(0.28, 8, 8));
    const benchGeo = this.track(new THREE.BoxGeometry(2.2, 0.5, 0.65));
    const bannerTex = createOldPortSignTex('VIEUX-PORT', 'MONTRÉAL', '#0284c7', '#e0f2fe', '#38bdf8', 128, 256);
    if (bannerTex) this.track(bannerTex);

    // Continuous charcoal-slate waterfront promenade (21 m wide shifted waterward — zero bleed onto Rue de la Commune!)
    // Each slab slopes smoothly from its x1 terrain height to its x2 terrain height (no steps or floating decks).
    for (let i = 0; i < PROMENADE_PATH.length - 1; i++) {
      const [x1, z1] = PROMENADE_PATH[i];
      const [x2, z2] = PROMENADE_PATH[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const segLen = Math.hypot(dx, dz);
      // Outward waterward normal (+east into St. Lawrence River)
      const nx = segLen > 1e-4 ? -dz / segLen : 1;
      const nz = segLen > 1e-4 ? dx / segLen : 0;
      const shiftSign = nx >= 0 ? 1 : -1;
      const mx = (x1 + x2) * 0.5 + nx * shiftSign * 4.5;
      const mz = (z1 + z2) * 0.5 + nz * shiftSign * 4.5;
      const len = segLen + 10;
      const rotY = Math.atan2(dx, dz);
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
      const capMesh = new THREE.Mesh(capGeo, paveMat);
      capMesh.receiveShadow = true;
      slab.add(wallMesh, capMesh);
      this.group.add(slab);

      // Bollards, warm globe lampposts with solid 3D VIEUX-PORT banners & wooden benches
      const steps = Math.max(3, Math.floor(len / 34));
      for (let s = 0; s <= steps; s++) {
        const oz = -len * 0.42 + (s / steps) * len * 0.84;
        const propY = deckYAt(oz);
        const bollard = new THREE.Mesh(bollardGeo, steelMat);
        bollard.position.set(9.2, propY + 0.45, oz);
        slab.add(bollard);

        if (s % 2 === 0) {
          const pole = new THREE.Mesh(poleGeo, steelMat);
          pole.position.set(7.6, propY + 2.1, oz);
          const globe = new THREE.Mesh(globeGeo, this.lampGlowMat);
          globe.position.set(7.6, propY + 4.3, oz);
          slab.add(pole, globe);
          this.addSolidSignBox(slab, bannerTex, 0.62, 1.55, 0.14, 8.0, propY + 3.05, oz, 0, 0x0284c7, true);
        } else {
          const bench = new THREE.Mesh(benchGeo, woodMat);
          bench.position.set(5.8, propY + 0.25, oz);
          slab.add(bench);
        }
      }
    }

    // Grounded charcoal-slate entrance apron at old-port-science (1218, 22) leading into Quai King-Edward / IMAX®TELUS
    const sciApronTopY = Math.max(OLD_PORT_QUAY_Y, sampleGroundY(1218, 22) + 0.16);
    this.addQuaySlab(1232, 22, 46, 82, 0.38, paveMat, seawallMat, sciApronTopY);

    // West harbor plaza apron smoothly tying La Grande Roue footbridge into the slate promenade
    // (shifted waterward at x=1434, width=22 m so zero slab bleeds onto Rue de la Commune!)
    this.addQuaySlab(1434, -356, 22, 146, 0.42, paveMat, seawallMat);

    // 2 Iconic Old Port Food Trucks (all signs solid 3D backed!)
    const truckDefs: ReadonlyArray<{ x: number; z: number; rot: number; color: number; label: string; sub: string; solar?: boolean }> = [
      { x: 1418, z: -332, rot: 0.42, color: 0xe11d48, label: 'CRÈME GLACÉE', sub: 'VIEUX-PORT' },
      { x: 1428, z: -386, rot: 0.42, color: 0xfef3c7, label: 'POUTINE', sub: 'VIEUX-PORT' },
    ];
    const tireMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }));
    const winMat = this.track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.5 }));
    const solarMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.2, metalness: 0.7 }));
    const wheelGeo = this.track(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 10));
    wheelGeo.rotateZ(Math.PI / 2);

    for (const td of truckDefs) {
      const truck = new THREE.Group();
      truck.position.set(td.x, OLD_PORT_QUAY_Y, td.z);
      truck.rotation.y = td.rot;
      const body = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(2.6, 2.8, 6.2)),
        this.track(new THREE.MeshStandardMaterial({ color: td.color, roughness: 0.45, metalness: 0.15 })),
      );
      body.position.y = 1.8;
      body.castShadow = true;
      const cabWin = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.3, 0.9, 0.12)), winMat);
      cabWin.position.set(0, 2.35, -3.12);
      truck.add(body, cabWin);

      for (const [wx, wz] of [[-1.28, -2.0], [1.28, -2.0], [-1.28, 2.0], [1.28, 2.0]]) {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.42, wz);
        truck.add(w);
      }

      if (td.solar) {
        const panel = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.4, 0.1, 3.0)), solarMat);
        panel.position.set(0, 3.65, 0.4);
        panel.rotation.x = 0.28;
        truck.add(panel);
      }

      const sTex = createOldPortSignTex(td.label, td.sub, '#111827', '#ffffff', '#facc15', 256, 80);
      if (sTex) {
        this.track(sTex);
        this.addSolidSignBox(truck, sTex, 4.2, 1.15, 0.16, 1.38, 2.35, 0, Math.PI / 2, 0x111827, true);
        this.addSolidSignBox(truck, sTex, 4.2, 1.15, 0.16, -1.38, 2.35, 0, -Math.PI / 2, 0x111827, true);
      }
      this.group.add(truck);
    }
  }

  // =========================================================================
  // B. Montreal Science Centre & Cinéma IMAX®TELUS (Quai King-Edward)
  //    Authentic red-brick & brushed-silver corrugated maritime pier shed,
  //    pitched clerestory roof monitors, exposed portal trusses, glazed lobby,
  //    and fluted dark-charcoal & silver IMAX®TELUS cube w/ solid 3D roof marquee!
  // =========================================================================
  private buildScienceCentreAndImax(): void {
    const cx = 1287.3;
    const cz = 22.2;
    const paveMat = this.slatePaveMat!;
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));

    const brickTex = createRedBrickTex(7, 2);
    if (brickTex) this.track(brickTex);
    const brickMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(brickTex ? { map: brickTex } : {}),
        color: brickTex ? 0xffffff : 0x9b4634,
        roughness: 0.84,
      }),
    );

    const silverCladTex = createCorrugatedCladdingTex('#b8c2cc', 'rgba(240,246,252,0.45)', 'rgba(55,65,78,0.45)', 5, 1);
    if (silverCladTex) this.track(silverCladTex);
    const silverMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(silverCladTex ? { map: silverCladTex } : {}),
        color: silverCladTex ? 0xffffff : 0xcbd5e1,
        roughness: 0.34,
        metalness: 0.65,
      }),
    );

    const charcoalFlutedTex = createCorrugatedCladdingTex('#252c35', 'rgba(95,108,125,0.4)', 'rgba(10,14,18,0.6)', 4, 1);
    if (charcoalFlutedTex) this.track(charcoalFlutedTex);
    const charcoalCladMat = this.track(
      new THREE.MeshStandardMaterial({
        ...(charcoalFlutedTex ? { map: charcoalFlutedTex } : {}),
        color: charcoalFlutedTex ? 0xffffff : 0x2a313a,
        roughness: 0.42,
        metalness: 0.58,
      }),
    );

    const steelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1f2730, roughness: 0.48, metalness: 0.72 }),
    );
    const blueSteelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x0c66a8, roughness: 0.42, metalness: 0.45 }),
    );
    const redSteelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd92d38, roughness: 0.45, metalness: 0.38 }),
    );
    const interiorGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffecd2,
        emissive: 0xffc675,
        emissiveIntensity: 0.45,
        roughness: 0.8,
      }),
    );
    this.imaxGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7ab4d8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.38,
        roughness: 0.14,
        metalness: 0.35,
        transparent: true,
        opacity: 0.78,
      }),
    );

    // Slate-paved King-Edward pier extending into the St. Lawrence River
    this.addQuaySlab(cx, cz, 66, 152, 0.38, paveMat, seawallMat);

    const root = new THREE.Group();
    root.name = 'science-centre-imax';
    root.position.set(cx, OLD_PORT_QUAY_Y, cz);
    root.rotation.y = 0.38;

    // 1. Long maritime red-brick & corrugated-silver exhibition shed (fully enclosed 360°)
    const shedBody = new THREE.Mesh(this.track(new THREE.BoxGeometry(31, 9.2, 96)), brickMat);
    shedBody.position.set(0, 4.6, 10);
    shedBody.castShadow = true;
    shedBody.receiveShadow = true;
    root.add(shedBody);

    // Brushed-silver corrugated upper fascia band + dark steel cornice cap
    const silverBand = new THREE.Mesh(this.track(new THREE.BoxGeometry(32.0, 3.4, 97.0)), silverMat);
    silverBand.position.set(0, 9.4, 10);
    const roofDeck = new THREE.Mesh(this.track(new THREE.BoxGeometry(32.6, 0.9, 97.8)), charcoalCladMat);
    roofDeck.position.set(0, 11.4, 10);
    root.add(silverBand, roofDeck);

    // Pitched clerestory skylight monitor running down the maritime shed spine
    const monitorBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.6, 2.2, 84)), this.imaxGlassMat);
    monitorBase.position.set(0, 12.8, 10);
    const monitorCapL = new THREE.Mesh(this.track(new THREE.BoxGeometry(6.8, 0.45, 85)), charcoalCladMat);
    monitorCapL.position.set(-3.1, 14.3, 10);
    monitorCapL.rotation.z = 0.24;
    const monitorCapR = new THREE.Mesh(this.track(new THREE.BoxGeometry(6.8, 0.45, 85)), charcoalCladMat);
    monitorCapR.position.set(3.1, 14.3, 10);
    monitorCapR.rotation.z = -0.24;
    root.add(monitorBase, monitorCapL, monitorCapR);

    // Exposed industrial steel portal trusses (solid vertical columns + colorful roof cross-beams)
    const colGeo = this.track(new THREE.BoxGeometry(0.9, 12.0, 0.9));
    const trussGeo = this.track(new THREE.BoxGeometry(34.2, 0.72, 1.0));
    for (let z = -32; z <= 52; z += 14.0) {
      const colL = new THREE.Mesh(colGeo, steelMat);
      colL.position.set(-16.3, 6.0, z);
      const colR = new THREE.Mesh(colGeo, steelMat);
      colR.position.set(16.3, 6.0, z);
      const bar = new THREE.Mesh(trussGeo, (Math.round(z) % 28 === 0) ? blueSteelMat : redSteelMat);
      bar.position.set(0, 11.9, z);
      root.add(colL, colR, bar);
    }

    // Glazed panoramic waterfront lobby facing the St. Lawrence River (+X side & +Z river end)
    const lobbyBacking = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.2, 5.4, 52)), interiorGlowMat);
    lobbyBacking.position.set(15.2, 3.0, 8);
    const lobbyGlass = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.4, 6.0, 54)), this.imaxGlassMat);
    lobbyGlass.position.set(16.0, 3.2, 8);
    const lobbyCanopy = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.2, 0.55, 58)), charcoalCladMat);
    lobbyCanopy.position.set(18.0, 6.4, 8);
    root.add(lobbyBacking, lobbyGlass, lobbyCanopy);

    // 2. Dramatic architectural IMAX®TELUS cube on north end of pier
    const imaxCore = new THREE.Mesh(this.track(new THREE.BoxGeometry(28.5, 19.6, 28.5)), charcoalCladMat);
    imaxCore.position.set(0, 9.8, -48);
    imaxCore.castShadow = true;
    imaxCore.receiveShadow = true;
    root.add(imaxCore);

    // Contrasting brushed-silver vertical cladding panels framing the upper cube
    const silverWrapGeo = this.track(new THREE.BoxGeometry(29.1, 10.6, 25.0));
    const silverWrap = new THREE.Mesh(silverWrapGeo, silverMat);
    silverWrap.position.set(0, 13.8, -48);
    root.add(silverWrap);

    // Real 3D fluted vertical architectural fins around all 4 sides of the IMAX cube
    const finGeo = this.track(new THREE.BoxGeometry(0.45, 18.8, 0.55));
    for (let o = -12; o <= 12; o += 4) {
      const fN = new THREE.Mesh(finGeo, silverMat);
      fN.position.set(o, 9.6, -62.45);
      const fS = new THREE.Mesh(finGeo, silverMat);
      fS.position.set(o, 9.6, -33.55);
      const fW = new THREE.Mesh(finGeo, charcoalCladMat);
      fW.position.set(-14.45, 9.6, -48 + o);
      const fE = new THREE.Mesh(finGeo, charcoalCladMat);
      fE.position.set(14.45, 9.6, -48 + o);
      root.add(fN, fS, fW, fE);
    }

    // Recessed illuminated glass foyer with warm backlit interior core & cantilevered awning
    const foyerBack = new THREE.Mesh(this.track(new THREE.BoxGeometry(22.0, 6.8, 1.0)), interiorGlowMat);
    foyerBack.position.set(0, 3.6, -61.8);
    const foyerGlass = new THREE.Mesh(this.track(new THREE.BoxGeometry(24.0, 7.2, 2.2)), this.imaxGlassMat);
    foyerGlass.position.set(0, 3.6, -62.2);
    const foyerSideGlass = new THREE.Mesh(this.track(new THREE.BoxGeometry(29.6, 7.2, 14.0)), this.imaxGlassMat);
    foyerSideGlass.position.set(0, 3.6, -44);
    const foyerAwning = new THREE.Mesh(this.track(new THREE.BoxGeometry(26.0, 0.75, 5.2)), charcoalCladMat);
    foyerAwning.position.set(0, 7.6, -64.4);
    root.add(foyerBack, foyerGlass, foyerSideGlass, foyerAwning);

    // Dark vertical steel mullions & horizontal transom across IMAX®TELUS glass lobby
    const mullionGeo = this.track(new THREE.BoxGeometry(0.28, 7.3, 0.36));
    for (let mx = -10.5; mx <= 10.5; mx += 3.5) {
      const mFront = new THREE.Mesh(mullionGeo, steelMat);
      mFront.position.set(mx, 3.6, -63.32);
      root.add(mFront);
    }
    const transomFront = new THREE.Mesh(this.track(new THREE.BoxGeometry(24.2, 0.28, 0.38)), steelMat);
    transomFront.position.set(0, 4.9, -63.32);
    root.add(transomFront);
    const sideMullionGeo = this.track(new THREE.BoxGeometry(0.36, 7.3, 0.28));
    for (let mz = -49.5; mz <= -38.5; mz += 2.75) {
      const mW = new THREE.Mesh(sideMullionGeo, steelMat);
      mW.position.set(-14.88, 3.6, mz);
      const mE = new THREE.Mesh(sideMullionGeo, steelMat);
      mE.position.set(14.88, 3.6, mz);
      root.add(mW, mE);
    }
    for (const sx of [-1, 1]) {
      const sideTransom = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.38, 0.28, 14.2)), steelMat);
      sideTransom.position.set(sx * 14.88, 4.9, -44);
      root.add(sideTransom);
    }

    // Single clean facade IMAX® TELUS sign matching the Science Centre reference photo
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
      this.addSolidSignBox(root, imaxSign, 20.5, 4.8, 0.52, -14.7, 14.8, -48, -Math.PI / 2, 0x0b2a4a, true);
    }

    this.group.add(root);
  }

  // =========================================================================
  // C. Voiles en Voiles — Twin Wooden Pirate-Ship Adventure / Amusement Park
  // =========================================================================
  private buildVoilesEnVoiles(): void {
    const cx = 1576.0;
    const cz = -466.8;
    const paveMat = this.slatePaveMat!;
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));
    const hullMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5c361c, roughness: 0.88 }));
    const trimWoodMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8e5d34, roughness: 0.82 }));
    const sailMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf7f2e8, roughness: 0.82 }),
    );
    const ropeMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e1f22, roughness: 0.9 }));
    const pennantColors = [0xe63946, 0xffc83d, 0x0ea5e9, 0x22c55e];
    const pennantMats = pennantColors.map((hex) =>
      this.track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6 })),
    );

    // Concrete harbor quay pad serving both Voiles en Voiles AND MTL Zipline / Bungee
    this.addQuaySlab(1570, -455, 84, 114, 0.36, paveMat, seawallMat);

    const root = new THREE.Group();
    root.position.set(cx, OLD_PORT_QUAY_Y, cz);
    root.rotation.y = 0.36;

    const buildPirateShip = (offsetX: number, offsetZ: number, yaw: number, scale = 1.0) => {
      const ship = new THREE.Group();
      ship.position.set(offsetX, 0, offsetZ);
      ship.rotation.y = yaw;
      ship.scale.setScalar(scale);

      // Sculpted lower hull + raised fore & stern quarterdecks
      const keel = new THREE.Mesh(this.track(new THREE.BoxGeometry(6.8, 3.8, 22)), hullMat);
      keel.position.y = 1.9;
      keel.castShadow = true;
      const bow = new THREE.Mesh(this.track(new THREE.ConeGeometry(3.8, 7.6, 4)), hullMat);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.scale.set(1.22, 1.0, 0.68);
      bow.position.set(0, 2.2, 14.4);
      bow.castShadow = true;
      const bowsprit = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.16, 0.28, 7.5, 6)), trimWoodMat);
      bowsprit.rotation.x = Math.PI * 0.34;
      bowsprit.position.set(0, 5.2, 16.5);

      const sternDeck = new THREE.Mesh(this.track(new THREE.BoxGeometry(7.2, 2.4, 7.2)), trimWoodMat);
      sternDeck.position.set(0, 4.9, -7.8);
      sternDeck.castShadow = true;
      const foreDeck = new THREE.Mesh(this.track(new THREE.BoxGeometry(6.6, 1.6, 5.6)), trimWoodMat);
      foreDeck.position.set(0, 4.5, 8.2);
      ship.add(keel, bow, bowsprit, sternDeck, foreDeck);

      // 3 tall masts with yardarms, billowed white canvas sails & festive pennants!
      const mastSpecs: ReadonlyArray<{ z: number; h: number; w: number }> = [
        { z: -6.5, h: 15.5, w: 7.4 },
        { z: 0.4, h: 19.5, w: 9.2 },
        { z: 7.6, h: 14.5, w: 6.8 },
      ];
      const mastTops: THREE.Vector3[] = [];
      for (let m = 0; m < mastSpecs.length; m++) {
        const ms = mastSpecs[m];
        const mast = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(0.22, 0.38, ms.h, 8)),
          trimWoodMat,
        );
        mast.position.set(0, 3.8 + ms.h * 0.5, ms.z);
        mast.castShadow = true;
        ship.add(mast);

        // Two billowed sails per mast
        for (let tier = 0; tier < 2; tier++) {
          const sy = 9.0 + tier * 5.2;
          const sw = ms.w * (tier === 0 ? 1.0 : 0.72);
          const sh = tier === 0 ? 4.4 : 3.2;
          const yard = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.10, 0.10, sw + 1.0, 6)), trimWoodMat);
          yard.rotation.z = Math.PI / 2;
          yard.position.set(0, sy + sh * 0.48, ms.z + 0.35);
          const sail = new THREE.Mesh(this.track(new THREE.BoxGeometry(sw, sh, 0.14)), sailMat);
          sail.position.set(0, sy, ms.z + 0.75);
          sail.rotation.x = -0.14;
          ship.add(yard, sail);
        }

        // Crow's nest lookout platform
        const nest = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.95, 0.78, 0.65, 8)), hullMat);
        nest.position.set(0, 3.8 + ms.h * 0.68, ms.z);
        ship.add(nest);

        const top = new THREE.Vector3(0, 3.8 + ms.h, ms.z);
        mastTops.push(top);

        // Colorful solid carnival flag waving atop each mast
        const flag = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(2.6, 1.3, 0.08)),
          pennantMats[m % pennantMats.length],
        );
        flag.position.set(1.3, top.y - 0.5, ms.z);
        ship.add(flag);
      }

      // Rigging cables linking masts
      for (let m = 0; m < mastTops.length - 1; m++) {
        ship.add(makeStrut(mastTops[m], mastTops[m + 1], 0.06, ropeMat, (o) => this.track(o)));
      }
      return ship;
    };

    // Twin iconic pirate ships separated clearly side-by-side!
    root.add(buildPirateShip(-15.5, -10, 0.28, 1.05));
    root.add(buildPirateShip(14.5, 10, -0.26, 0.98));

    // Aerial wooden rope bridge linking the two pirate ships
    const linkDeck = new THREE.Mesh(this.track(new THREE.BoxGeometry(24, 0.42, 2.5)), trimWoodMat);
    linkDeck.position.set(-0.5, 9.6, 0);
    linkDeck.rotation.y = 0.56;
    root.add(linkDeck);

    // Mini-amusement park colorful striped kiosk tents & entry arch!
    const tentColors = [0xe63946, 0x0ea5e9, 0xf59e0b];
    for (let i = 0; i < 3; i++) {
      const booth = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(4.2, 2.6, 4.2)),
        this.track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 })),
      );
      booth.position.set(-14 + i * 11, 1.3, -24);
      const canopy = new THREE.Mesh(
        this.track(new THREE.ConeGeometry(3.4, 2.2, 4)),
        this.track(new THREE.MeshStandardMaterial({ color: tentColors[i], roughness: 0.7 })),
      );
      canopy.position.set(-14 + i * 11, 3.6, -24);
      canopy.rotation.y = Math.PI / 4;
      canopy.castShadow = true;
      root.add(booth, canopy);
    }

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
      this.addSolidSignBox(root, vSign, 14, 3.4, 0.42, 0, 8.2, -26, 0, 0x7c2d12, true);
      const pL = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.24, 0.28, 8.5, 8)), hullMat);
      pL.position.set(-7.2, 4.25, -26);
      const pR = pL.clone();
      pR.position.x = 7.2;
      root.add(pL, pR);
    }

    this.group.add(root);
  }

  // =========================================================================
  // D. MTL Zipline & Old Port Bungee Jump Tower (animated riders!)
  // =========================================================================
  private buildZiplineAndBungeeTower(): void {
    const tx = 1545.0;
    const tz = -415.0;
    const towerH = 34.0;
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.45, metalness: 0.72 }));
    const redMat = this.track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.48, metalness: 0.42 }));
    const deckMat = this.track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7, metalness: 0.4 }));
    const cableMat = this.track(new THREE.MeshBasicMaterial({ color: 0x1e293b }));
    const riderCoatMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65 }));
    const skinMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.8 }));
    this.towerLedMat = this.track(new THREE.MeshBasicMaterial({ color: 0x22d3ee }));

    const tower = new THREE.Group();
    tower.position.set(tx, OLD_PORT_QUAY_Y, tz);

    // 4 steel corner legs + cross-bracing every 8.5 m
    const hw = 3.2;
    const corners: ReadonlyArray<[number, number]> = [
      [-hw, -hw],
      [hw, -hw],
      [hw, hw],
      [-hw, hw],
    ];
    for (const [cx, cz] of corners) {
      const leg = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.65, towerH, 0.65)), redMat);
      leg.position.set(cx, towerH * 0.5, cz);
      leg.castShadow = true;
      tower.add(leg);
      const led = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.22, towerH - 2, 0.22)), this.towerLedMat);
      led.position.set(cx * 1.1, towerH * 0.5, cz * 1.1);
      tower.add(led);
    }

    for (let y = 8.5; y <= towerH; y += 8.5) {
      const plat = new THREE.Mesh(this.track(new THREE.BoxGeometry(hw * 2.2, 0.45, hw * 2.2)), deckMat);
      plat.position.y = y;
      tower.add(plat);
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        tower.add(
          makeStrut(
            new THREE.Vector3(ax, y - 8.5, az),
            new THREE.Vector3(bx, y, bz),
            0.14,
            steelMat,
            (o) => this.track(o),
          ),
        );
      }
    }

    // Cantilevered bungee jump crane arm extending over Bassin Bonsecours!
    const armLen = 10.5;
    const arm = new THREE.Mesh(this.track(new THREE.BoxGeometry(armLen, 0.9, 1.4)), redMat);
    arm.position.set(-armLen * 0.5 - 1.0, towerH + 0.5, 0);
    arm.castShadow = true;
    tower.add(arm);

    const zSign = createOldPortSignTex('TYROLIENNE MTL', 'VIEUX-PORT · MONTRÉAL', '#111827', '#ffffff', '#22d3ee', 512, 112);
    if (zSign) {
      this.track(zSign);
      this.addSolidSignBox(tower, zSign, 10.5, 2.4, 0.36, 0, towerH - 2.0, hw + 0.65, 0, 0x111827, true);
      this.addSolidSignBox(tower, zSign, 10.5, 2.4, 0.36, 0, towerH - 2.0, -hw - 0.65, Math.PI, 0x111827, true);
    }

    // Elastic bungee cord + oscillating jumper!
    this.bungeeCord = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xfacc15 })),
    );
    this.bungeeCord.position.set(-armLen + 0.2, towerH - 6, 0);
    tower.add(this.bungeeCord);

    this.bungeeJumper = new THREE.Group();
    const jTorso = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.42, 0.9, 6, 8)), riderCoatMat);
    const jHead = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.28, 8, 8)), skinMat);
    jHead.position.y = -0.85; // diving head-first!
    this.bungeeJumper.add(jTorso, jHead);
    this.bungeeJumper.position.set(-armLen + 0.2, towerH - 14, 0);
    tower.add(this.bungeeJumper);

    this.group.add(tower);

    // Landing tower near west promenade + twin taut inclined steel zip cables across Bassin Bonsecours
    const landX = this.zipEnd.x;
    const landZ = this.zipEnd.z;
    const landTower = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.2, 10.0, 4.2)), steelMat);
    landTower.position.set(landX, OLD_PORT_QUAY_Y + 5.0, landZ);
    landTower.castShadow = true;
    this.group.add(landTower);

    for (const off of [-0.9, 0.9]) {
      const a = this.zipStart.clone().add(new THREE.Vector3(off, 0, off));
      const b = this.zipEnd.clone().add(new THREE.Vector3(off, 0, off));
      this.group.add(makeStrut(a, b, 0.10, cableMat, (o) => this.track(o)));
    }

    // Animated gliding zipliner
    this.zipliner = new THREE.Group();
    const zBody = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.42, 0.85, 6, 8)), riderCoatMat);
    zBody.position.y = -1.3;
    const zHead = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.28, 8, 8)), skinMat);
    zHead.position.y = -0.5;
    const zTrolley = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.55, 0.35, 0.35)), this.towerLedMat);
    this.zipliner.add(zBody, zHead, zTrolley);
    this.zipliner.position.copy(this.zipStart);
    this.group.add(this.zipliner);
  }

  // =========================================================================
  // E. Tour de l'Horloge (1922 Clock Tower) & Plage de l'Horloge Beach
  // =========================================================================
  private buildClockTowerAndBeach(): void {
    const cx = 1732.0;
    const cz = -800.2;
    const paveMat = this.slatePaveMat!;
    const seawallMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92 }));
    const whiteConcreteMat = this.track(new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.78 }));
    const copperMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x4b8773, roughness: 0.44, metalness: 0.42 }),
    );
    const sandMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe6cfa0, roughness: 0.95 }));
    // Exact pale cerulean sky-blue parasols matched to clock-tower/images/198059862161230.jpg!
    const parasolMat = this.track(new THREE.MeshStandardMaterial({ color: 0x53b8f2, roughness: 0.62 }));
    const chairMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 }));
    const clockTex = createClockFaceTex();
    this.clockGlowMat = this.track(
      new THREE.MeshBasicMaterial(
        clockTex ? { map: clockTex, color: 0xfff8e7 } : { color: 0xfff8e7 },
      ),
    );
    if (clockTex) this.track(clockTex);

    // Clock Tower pier
    this.addQuaySlab(cx, cz, 66, 68, 0.36, paveMat, seawallMat);

    const tower = new THREE.Group();
    tower.position.set(cx, OLD_PORT_QUAY_Y, cz);
    tower.rotation.y = 0.36;

    // Stepped maritime memorial plinth -> fluted Art Deco white shaft -> stepped flat crown (no copper roof/spire)
    const trimStoneMat = this.track(new THREE.MeshStandardMaterial({ color: 0xddd8cd, roughness: 0.82 }));
    const flagpoleMat = this.track(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.42, metalness: 0.72 }));

    const plinthSub = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.0, 1.6, 14.0)), trimStoneMat);
    plinthSub.position.y = 0.8;
    plinthSub.receiveShadow = true;
    const base = new THREE.Mesh(this.track(new THREE.BoxGeometry(12.2, 4.6, 12.2)), whiteConcreteMat);
    base.position.y = 3.9;
    base.castShadow = true;
    const baseTrim = new THREE.Mesh(this.track(new THREE.BoxGeometry(13.0, 0.75, 13.0)), trimStoneMat);
    baseTrim.position.y = 6.45;
    const shaft = new THREE.Mesh(this.track(new THREE.BoxGeometry(8.8, 30.2, 8.8)), whiteConcreteMat);
    shaft.position.y = 21.8;
    shaft.castShadow = true;
    tower.add(plinthSub, base, baseTrim, shaft);

    // Fluted vertical Art Deco pilasters along all 4 faces & chamfered corner piers
    const pilasterGeo = this.track(new THREE.BoxGeometry(0.68, 29.6, 0.46));
    const cornerPierGeo = this.track(new THREE.BoxGeometry(1.18, 30.4, 1.18));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cp = new THREE.Mesh(cornerPierGeo, trimStoneMat);
        cp.position.set(sx * 4.18, 21.9, sz * 4.18);
        cp.castShadow = true;
        tower.add(cp);
      }
    }
    for (const off of [-2.4, -0.8, 0.8, 2.4]) {
      const pN = new THREE.Mesh(pilasterGeo, trimStoneMat);
      pN.position.set(off, 21.8, 4.46);
      const pS = new THREE.Mesh(pilasterGeo, trimStoneMat);
      pS.position.set(off, 21.8, -4.46);
      const pE = new THREE.Mesh(pilasterGeo, trimStoneMat);
      pE.rotation.y = Math.PI / 2;
      pE.position.set(4.46, 21.8, off);
      const pW = new THREE.Mesh(pilasterGeo, trimStoneMat);
      pW.rotation.y = Math.PI / 2;
      pW.position.set(-4.46, 21.8, off);
      tower.add(pN, pS, pE, pW);
    }

    // Stepped flat Art Deco crown (3 crisp recessed setbacks around clock tier — matches ref!)
    const crownBand = new THREE.Mesh(this.track(new THREE.BoxGeometry(9.8, 0.9, 9.8)), trimStoneMat);
    crownBand.position.y = 36.2;
    const clockTier = new THREE.Mesh(this.track(new THREE.BoxGeometry(8.5, 5.4, 8.5)), whiteConcreteMat);
    clockTier.position.y = 39.2;
    clockTier.castShadow = true;
    const setback1 = new THREE.Mesh(this.track(new THREE.BoxGeometry(9.2, 0.85, 9.2)), trimStoneMat);
    setback1.position.y = 42.1;
    const setback2 = new THREE.Mesh(this.track(new THREE.BoxGeometry(7.2, 1.8, 7.2)), whiteConcreteMat);
    setback2.position.y = 43.4;
    const setback3 = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.2, 1.2, 5.2)), trimStoneMat);
    setback3.position.y = 44.8;
    // Slender flagpole rising from the stepped flat crown (no copper pyramid or spire)
    const flagPole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.08, 0.13, 6.2, 6)), flagpoleMat);
    flagPole.position.y = 48.5;
    tower.add(crownBand, clockTier, setback1, setback2, setback3, flagPole);

    // 4 illuminated circular clock faces near the crown (~39 m) framed in subtle patina rings
    const clockRimGeo = this.track(new THREE.TorusGeometry(2.2, 0.18, 8, 24));
    const clockGeo = this.track(new THREE.CircleGeometry(2.1, 20));
    const faces: ReadonlyArray<[number, number, number]> = [
      [0, 4.38, 0],
      [0, -4.38, Math.PI],
      [4.38, 0, Math.PI / 2],
      [-4.38, 0, -Math.PI / 2],
    ];
    for (const [fx, fz, fyaw] of faces) {
      const face = new THREE.Mesh(clockGeo, this.clockGlowMat);
      face.position.set(fx, 39.0, fz);
      face.rotation.y = fyaw;
      const rim = new THREE.Mesh(clockRimGeo, copperMat);
      rim.position.set(fx, 39.0, fz);
      rim.rotation.y = fyaw;
      tower.add(face, rim);
    }
    this.group.add(tower);

    // Plage de l'Horloge (golden sandy urban beach with iconic bright-blue parasols!)
    const bx = 1669.6;
    const bz = -689.0;
    this.addQuaySlab(bx, bz, 70, 86, 0.36, sandMat, seawallMat, OLD_PORT_QUAY_Y - 0.12);

    const beach = new THREE.Group();
    beach.position.set(bx, OLD_PORT_QUAY_Y - 0.12, bz);
    beach.rotation.y = 0.36;

    const poleGeo = this.track(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6));
    const topGeo = this.track(new THREE.ConeGeometry(2.15, 0.72, 8));
    const chairGeo = this.track(new THREE.BoxGeometry(0.85, 0.55, 1.45));
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 }));

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const px = -16 + c * 11 + (r % 2) * 2.5;
        const pz = -26 + r * 20;
        const pole = new THREE.Mesh(poleGeo, steelMat);
        pole.position.set(px, 1.35, pz);
        const top = new THREE.Mesh(topGeo, parasolMat);
        top.position.set(px, 2.75, pz);
        top.castShadow = true;
        const chairA = new THREE.Mesh(chairGeo, chairMat);
        chairA.position.set(px - 1.15, 0.3, pz + 0.4);
        const chairB = new THREE.Mesh(chairGeo, chairMat);
        chairB.position.set(px + 1.15, 0.3, pz - 0.4);
        beach.add(pole, top, chairA, chairB);
      }
    }
    // Dark charcoal steel beach-edge safety railing bordering the St. Lawrence River
    const railMat = this.track(new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.48, metalness: 0.7 }));
    const railBar = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.16, 0.14, 84)), railMat);
    railBar.position.set(34.2, 1.15, 0);
    beach.add(railBar);
    const rPostGeo = this.track(new THREE.BoxGeometry(0.12, 1.2, 0.12));
    for (let z = -40; z <= 40; z += 8) {
      const rp = new THREE.Mesh(rPostGeo, railMat);
      rp.position.set(34.2, 0.6, z);
      beach.add(rp);
    }
    this.group.add(beach);

    // Iconic red-brick MOLSON Brewery across the harbor beside Pont Jacques-Cartier (matched to clock-tower ref!)
    const molson = new THREE.Group();
    molson.position.set(2020, 4.0, -1520);
    molson.rotation.y = 0.25;
    const mBrickMat = this.track(new THREE.MeshStandardMaterial({ color: 0x9b3e2f, roughness: 0.85 }));
    const mBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(118, 42, 62)), mBrickMat);
    mBase.position.y = 21;
    const mTower = new THREE.Mesh(this.track(new THREE.BoxGeometry(44, 28, 38)), mBrickMat);
    mTower.position.set(-14, 54, 0);
    molson.add(mBase, mTower);
    const molsonTex = createOldPortSignTex('MOLSON', 'MONTRÉAL · 1786', '#7f1d1d', '#fef3c7', '#eab308', 512, 140);
    if (molsonTex) {
      this.track(molsonTex);
      const mFaceMat = this.track(new THREE.MeshBasicMaterial({ map: molsonTex, fog: false }));
      const mSideMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4a1212, roughness: 0.7, fog: false }));
      const mSignGeo = this.track(new THREE.BoxGeometry(42, 12, 1.4));
      const mSign = new THREE.Mesh(mSignGeo, [mSideMat, mSideMat, mSideMat, mSideMat, mFaceMat, mFaceMat]);
      mSign.position.set(-14, 56, 20.5);
      const mSignB = mSign.clone();
      mSignB.position.z = -20.5;
      mSignB.rotation.y = Math.PI;
      molson.add(mSign, mSignB);
    }
    this.group.add(molson);
  }

  update(dt: number, twilightFactor: number): void {
    this.elapsed += dt;

    // Animated gliding zipliner swooping across Bassin Bonsecours!
    if (this.zipliner) {
      const cycle = (this.elapsed * 0.16) % 1.0;
      const ease = cycle < 0.72 ? cycle / 0.72 : 1.0 - (cycle - 0.72) / 0.28;
      this.zipliner.position.lerpVectors(this.zipStart, this.zipEnd, ease);
    }

    // Animated bungee jumper bouncing dynamically below the cantilevered crane arm!
    if (this.bungeeJumper && this.bungeeCord) {
      const bounce = Math.sin(this.elapsed * 2.15) * 0.5 + 0.5;
      const drop = 5.0 + bounce * 18.5;
      const anchorY = 34.0;
      this.bungeeJumper.position.y = anchorY - drop;
      this.bungeeCord.scale.set(1, drop, 1);
      this.bungeeCord.position.y = anchorY - drop * 0.5;
    }

    if (this.imaxGlassMat) {
      this.imaxGlassMat.emissiveIntensity = 0.38 + twilightFactor * 1.15;
    }
    if (this.towerLedMat) {
      this.towerLedMat.color.setHex(twilightFactor > 0.25 ? 0x22f0ff : 0x0ea5e9);
    }
    if (this.lampGlowMat) {
      this.lampGlowMat.color.setHex(twilightFactor > 0.25 ? 0xffe29c : 0xeef3f8);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
