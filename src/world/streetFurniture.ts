import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import { pointInPolygonXZ, type BuildingCollider } from './collision';

export interface StreetFurnitureRoadInput {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  name: string;
  kind: number;
  widthM?: number;
}

export interface BusStopEntry {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  segId: string;
  side: 1 | -1;
}

export type BusStopIndex = readonly BusStopEntry[];

interface ChunkFurnitureEntry {
  group: THREE.Group;
  disposables: { dispose: () => void }[];
  busStops: BusStopEntry[];
}

interface VertexSegRef {
  px: number;
  pz: number;
  ux: number;
  uz: number;
  name: string;
  kind: number;
  widthM: number;
}

interface RoadClearanceSeg {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  ux: number;
  uz: number;
  halfW: number;
}

interface IntersectionCorner {
  x: number;
  z: number;
  poleX: number;
  poleZ: number;
  a: VertexSegRef;
  b: VertexSegRef;
  hasMinor: boolean;
  hasSignalized: boolean;
}

const MAX_CORNERS_PER_CHUNK = 16;
const MAX_HYDRANTS_PER_CHUNK = 16;
const MAX_BENCHES_PER_CHUNK = 16;
const MAX_BUS_SHELTERS_PER_CHUNK = 6;
const BUS_SHELTER_MIN_SPACING_M = 42;
const SIDEWALK_Y_OFFSET = 0.20;
const ROAD_GRID_CELL_M = 32;

/**
 * Format Montreal street names into authentic Ville de Montréal green enamel blade odonyms
 * (e.g. "Rue Sainte-Catherine Ouest" -> "RUE STE-CATHERINE O.").
 */
export function formatMontrealOdonym(raw: string): string {
  let s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return '';
  s = s
    .replace(/^Boulevard\b/i, 'BOUL.')
    .replace(/^Avenue\b/i, 'AV.')
    .replace(/^Chemin\b/i, 'CH.')
    .replace(/^Croissant\b/i, 'CROISS.')
    .replace(/^Rue\b/i, 'RUE')
    .replace(/^Place\b/i, 'PLACE')
    .replace(/\bSainte-/gi, 'STE-')
    .replace(/\bSaint-/gi, 'ST-')
    .replace(/\bOuest$/i, 'O.')
    .replace(/\bEst$/i, 'E.')
    .replace(/\bNord$/i, 'N.')
    .replace(/\bSud$/i, 'S.');
  return s.toUpperCase();
}

function defaultRoadWidth(kind: number): number {
  if (kind <= 0) return 18;
  if (kind === 1) return 13;
  return 9;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function isInsideCollider(
  x: number,
  z: number,
  colliders: BuildingCollider[] | undefined,
  margin: number,
): boolean {
  if (!colliders || colliders.length === 0) return false;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (x < c.minX - margin || x > c.maxX + margin || z < c.minZ - margin || z > c.maxZ + margin) {
      continue;
    }
    if (pointInPolygonXZ(x, z, c.flat)) return true;
  }
  return false;
}

function buildRoadClearanceGrid(
  roads: StreetFurnitureRoadInput[],
): Map<string, RoadClearanceSeg[]> {
  const grid = new Map<string, RoadClearanceSeg[]>();
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    const halfW = (r.widthM ?? defaultRoadWidth(r.kind)) * 0.5;
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    if (len < 1e-3) continue;
    const seg: RoadClearanceSeg = {
      x1: r.x1,
      z1: r.z1,
      x2: r.x2,
      z2: r.z2,
      ux: (r.x2 - r.x1) / len,
      uz: (r.z2 - r.z1) / len,
      halfW,
    };
    const pad = halfW + 14.0;
    const cx0 = Math.floor((Math.min(r.x1, r.x2) - pad) / ROAD_GRID_CELL_M);
    const cx1 = Math.floor((Math.max(r.x1, r.x2) + pad) / ROAD_GRID_CELL_M);
    const cz0 = Math.floor((Math.min(r.z1, r.z2) - pad) / ROAD_GRID_CELL_M);
    const cz1 = Math.floor((Math.max(r.z1, r.z2) + pad) / ROAD_GRID_CELL_M);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = `${cx},${cz}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(seg);
      }
    }
  }
  return grid;
}

function isInsideAnyRoadCorridor(
  x: number,
  z: number,
  roadGrid: Map<string, RoadClearanceSeg[]>,
  minClearanceM: number,
): boolean {
  const gx = Math.floor(x / ROAD_GRID_CELL_M);
  const gz = Math.floor(z / ROAD_GRID_CELL_M);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const segs = roadGrid.get(`${gx + ox},${gz + oz}`);
      if (!segs) continue;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const dx = s.x2 - s.x1;
        const dz = s.z2 - s.z1;
        const lenSq = dx * dx + dz * dz;
        let t = 0;
        if (lenSq > 1e-6) {
          t = ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const cx = s.x1 + dx * t;
        const cz = s.z1 + dz * t;
        const limit = s.halfW + minClearanceM;
        const ddx = x - cx;
        const ddz = z - cz;
        if (ddx * ddx + ddz * ddz < limit * limit) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * True when `(x, z)` sits on a narrow median strip between two nearly-parallel
 * opposite carriageways (e.g. Avenue McGill College or Boulevard René-Lévesque).
 */
function isOnRoadMedian(
  x: number,
  z: number,
  roadGrid: Map<string, RoadClearanceSeg[]>,
  maxEdgeGapM = 12.0,
): boolean {
  const gx = Math.floor(x / ROAD_GRID_CELL_M);
  const gz = Math.floor(z / ROAD_GRID_CELL_M);
  const near: { nx: number; nz: number; ux: number; uz: number }[] = [];
  const seen = new Set<RoadClearanceSeg>();

  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const segs = roadGrid.get(`${gx + ox},${gz + oz}`);
      if (!segs) continue;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (seen.has(s)) continue;
        seen.add(s);
        const dx = s.x2 - s.x1;
        const dz = s.z2 - s.z1;
        const lenSq = dx * dx + dz * dz;
        let t = 0;
        if (lenSq > 1e-6) {
          t = ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq;
          if (t < 0 || t > 1) continue;
        }
        const cx = s.x1 + dx * t;
        const cz = s.z1 + dz * t;
        const vx = cx - x;
        const vz = cz - z;
        const dist = Math.hypot(vx, vz);
        if (dist <= 0.05) return true;
        if (dist - s.halfW > maxEdgeGapM) continue;
        near.push({ nx: vx / dist, nz: vz / dist, ux: s.ux, uz: s.uz });
      }
    }
  }

  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i];
      const b = near[j];
      const parallelDot = Math.abs(a.ux * b.ux + a.uz * b.uz);
      if (parallelDot < 0.72) continue;
      // Opposite sides of point (x, z)
      if (a.nx * b.nx + a.nz * b.nz < -0.35) return true;
    }
  }
  return false;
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
 * Push a dual-sided FrontSide blade quad pair (no mirrored rear text!) into accumulators.
 */
function pushBladeQuads(
  pos: number[],
  norm: number[],
  uv: number[],
  idx: number[],
  cx: number,
  cy: number,
  cz: number,
  rotY: number,
  width: number,
  height: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): void {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const off = 0.016;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);

  const emitFace = (nx: number, ny: number, nz: number, flip: boolean) => {
    const base = pos.length / 3;
    const localX = [-hw, hw, hw, -hw];
    const localY = [-hh, -hh, hh, hh];
    const localZ = flip ? -off : off;
    const uCoords = [u0, u1, u1, u0];
    const vCoords = [v0, v0, v1, v1];

    for (let k = 0; k < 4; k++) {
      const lx = flip ? -localX[k] : localX[k];
      const wx = cx + lx * cos + localZ * sin;
      const wy = cy + localY[k];
      const wz = cz - lx * sin + localZ * cos;
      pos.push(wx, wy, wz);
      norm.push(nx, ny, nz);
      uv.push(uCoords[k], vCoords[k]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Front +Z normal in local blade space -> (sin, 0, cos)
  emitFace(sin, 0, cos, false);
  // Rear -Z normal in local blade space -> (-sin, 0, -cos)
  emitFace(-sin, 0, -cos, true);
}

/**
 * Manages authentic bilingual Montreal street furniture per loaded chunk (≤ 5 draw calls/chunk):
 * - Dark Montreal street-sign poles + #0f5c3a green enamel bilingual odonym blades (1×512×512 atlas/chunk)
 * - Iconic red octagonal ARRÊT stop signs (shared octagon + 256×256 texture)
 * - Instanced classic Montreal red fire hydrants
 * - Instanced wooden-slat cast-iron park/sidewalk benches
 */
export class StreetFurnitureManager {
  readonly root = new THREE.Group();
  private readonly terrain: TerrainSampler;
  private readonly chunks = new Map<string, ChunkFurnitureEntry>();
  private busStopsCache: BusStopEntry[] = [];
  private busStopsDirty = false;

  // Shared geometries, materials, and textures across all active chunks
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly arretGeo: THREE.BufferGeometry;
  private readonly arretTex: THREE.CanvasTexture;
  private readonly arretMat: THREE.MeshStandardMaterial;
  private readonly hydrantGeo: THREE.BufferGeometry;
  private readonly hydrantMat: THREE.MeshStandardMaterial;
  private readonly benchGeo: THREE.BufferGeometry;
  private readonly benchMat: THREE.MeshStandardMaterial;
  // Shared STM bus shelter (abribus) assets (4 draw calls per chunk total for all shelters!)
  private readonly shelterFrameGeo: THREE.BufferGeometry;
  private readonly shelterFrameMat: THREE.MeshStandardMaterial;
  private readonly shelterGlassGeo: THREE.BufferGeometry;
  private readonly shelterGlassMat: THREE.MeshPhysicalMaterial;
  private readonly shelterAdGeo: THREE.BufferGeometry;
  private readonly shelterAdTex: THREE.CanvasTexture;
  private readonly shelterAdMat: THREE.MeshStandardMaterial;
  private readonly shelterSignGeo: THREE.BufferGeometry;
  private readonly shelterSignTex: THREE.CanvasTexture;
  private readonly shelterSignMat: THREE.MeshStandardMaterial;

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;

    // 1. Dark Montreal charcoal street-sign pole (h = 3.65 m)
    const poleCyl = new THREE.CylinderGeometry(0.052, 0.062, 3.65, 8);
    poleCyl.translate(0, 1.825, 0);
    this.poleGeo = poleCyl;
    this.poleMat = new THREE.MeshStandardMaterial({
      color: 0x252b34,
      roughness: 0.48,
      metalness: 0.58,
    });

    // 2. Iconic Montreal red octagonal ARRÊT stop sign (shared 256×256 front/back atlas)
    this.arretTex = this.createArretTexture();
    this.arretGeo = this.createArretGeometry();
    this.arretMat = new THREE.MeshStandardMaterial({
      map: this.arretTex,
      roughness: 0.42,
      metalness: 0.25,
    });

    // 3. Classic Montreal red fire hydrant (sculpted merged BufferGeometry)
    this.hydrantGeo = this.createHydrantGeometry();
    this.hydrantMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.35,
    });

    // 4. Classic Montreal wooden-slat sidewalk/park bench (sculpted merged BufferGeometry)
    this.benchGeo = this.createBenchGeometry();
    this.benchMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.22,
    });

    // 5. Authentic Montreal STM glass bus shelters (abribus) + blue-and-white stop pole
    this.shelterFrameGeo = this.createBusShelterFrameGeometry();
    this.shelterFrameMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.56,
    });

    this.shelterGlassGeo = this.createBusShelterGlassGeometry();
    this.shelterGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xaad4ec,
      transparent: true,
      opacity: 0.36,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.shelterAdTex = this.createBusShelterAdTexture();
    this.shelterAdGeo = this.createBusShelterAdGeometry();
    this.shelterAdMat = new THREE.MeshStandardMaterial({
      map: this.shelterAdTex,
      emissive: 0xffeacc,
      emissiveMap: this.shelterAdTex,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.08,
    });

    this.shelterSignTex = this.createStmStopSignTexture();
    this.shelterSignGeo = this.createStmStopSignGeometry();
    this.shelterSignMat = new THREE.MeshStandardMaterial({
      map: this.shelterSignTex,
      roughness: 0.32,
      metalness: 0.18,
    });
  }

  private createArretTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Bottom-right corner serves as matte steel backplate color
    ctx.fillStyle = '#5f6872';
    ctx.fillRect(0, 0, 256, 256);

    // Draw full crisp octagon centered in the canvas
    const drawOct = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    ctx.fillStyle = '#d62828';
    drawOct(128, 128, 124);
    ctx.fill();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    drawOct(128, 128, 108);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 58px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ARRÊT', 128, 132);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createArretGeometry(): THREE.BufferGeometry {
    const r = 0.34;
    const halfT = 0.016;
    const verts: number[] = [];
    const norms: number[] = [];
    const uvs: number[] = [];

    const ringX: number[] = [];
    const ringY: number[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      ringX.push(Math.cos(a) * r);
      ringY.push(Math.sin(a) * r);
    }

    // Front octagon face (+Z) mapped to full texture
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      verts.push(0, 0, halfT, ringX[i], ringY[i], halfT, ringX[j], ringY[j], halfT);
      norms.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
      uvs.push(
        0.5, 0.5,
        0.5 + (ringX[i] / r) * 0.48, 0.5 + (ringY[i] / r) * 0.48,
        0.5 + (ringX[j] / r) * 0.48, 0.5 + (ringY[j] / r) * 0.48,
      );
    }

    // Rear steel backplate (-Z) mapped to neutral grey corner pixel (0.03, 0.97)
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      verts.push(0, 0, -halfT, ringX[j], ringY[j], -halfT, ringX[i], ringY[i], -halfT);
      norms.push(0, 0, -1, 0, 0, -1, 0, 0, -1);
      uvs.push(0.03, 0.97, 0.03, 0.97, 0.03, 0.97);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeBoundingSphere();
    return geo;
  }

  private createHydrantGeometry(): THREE.BufferGeometry {
    const RED = 0xc81e1e;
    const DARK_RED = 0x991b1b;
    const SILVER = 0xd8dce2;

    const base = new THREE.CylinderGeometry(0.19, 0.23, 0.14, 10);
    base.translate(0, 0.07, 0);

    const barrel = new THREE.CylinderGeometry(0.135, 0.15, 0.58, 10);
    barrel.translate(0, 0.43, 0);

    const flange = new THREE.CylinderGeometry(0.18, 0.18, 0.06, 10);
    flange.translate(0, 0.72, 0);

    const dome = new THREE.SphereGeometry(0.145, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
    dome.translate(0, 0.75, 0);

    const nut = new THREE.CylinderGeometry(0.045, 0.055, 0.08, 6);
    nut.translate(0, 0.91, 0);

    // Side hose nozzles (±X) and front pumper nozzle (+Z)
    const nozL = new THREE.CylinderGeometry(0.055, 0.06, 0.12, 8);
    nozL.rotateZ(Math.PI / 2);
    nozL.translate(-0.18, 0.54, 0);

    const nozR = new THREE.CylinderGeometry(0.055, 0.06, 0.12, 8);
    nozR.rotateZ(Math.PI / 2);
    nozR.translate(0.18, 0.54, 0);

    const nozF = new THREE.CylinderGeometry(0.072, 0.078, 0.13, 8);
    nozF.rotateX(Math.PI / 2);
    nozF.translate(0, 0.48, 0.18);

    return mergeColoredParts([
      { geo: base, color: DARK_RED },
      { geo: barrel, color: RED },
      { geo: flange, color: SILVER },
      { geo: dome, color: RED },
      { geo: nut, color: SILVER },
      { geo: nozL, color: SILVER },
      { geo: nozR, color: SILVER },
      { geo: nozF, color: SILVER },
    ]);
  }

  private createBenchGeometry(): THREE.BufferGeometry {
    const IRON = 0x1f252d;
    const WOOD_A = 0x9b6438;
    const WOOD_B = 0x85522c;

    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    // 3 cast-iron leg frames with armrests
    for (const lx of [-0.78, 0.78]) {
      const frontLeg = new THREE.BoxGeometry(0.07, 0.44, 0.07);
      frontLeg.translate(lx, 0.22, 0.2);
      parts.push({ geo: frontLeg, color: IRON });

      const backLeg = new THREE.BoxGeometry(0.07, 0.84, 0.07);
      backLeg.rotateX(-0.12);
      backLeg.translate(lx, 0.42, -0.2);
      parts.push({ geo: backLeg, color: IRON });

      const seatBar = new THREE.BoxGeometry(0.06, 0.06, 0.48);
      seatBar.translate(lx, 0.41, 0);
      parts.push({ geo: seatBar, color: IRON });

      const armRest = new THREE.BoxGeometry(0.06, 0.045, 0.44);
      armRest.translate(lx, 0.62, 0.02);
      parts.push({ geo: armRest, color: IRON });

      const armPost = new THREE.BoxGeometry(0.05, 0.2, 0.05);
      armPost.translate(lx, 0.52, 0.2);
      parts.push({ geo: armPost, color: IRON });
    }

    // Wooden seat slats (warm alternating cedar/oak tones)
    for (let s = 0; s < 3; s++) {
      const slat = new THREE.BoxGeometry(1.72, 0.045, 0.13);
      slat.translate(0, 0.46, -0.14 + s * 0.15);
      parts.push({ geo: slat, color: s % 2 === 0 ? WOOD_A : WOOD_B });
    }

    // Wooden backrest slats tilted gently back
    for (let s = 0; s < 2; s++) {
      const slat = new THREE.BoxGeometry(1.72, 0.13, 0.04);
      slat.rotateX(-0.14);
      slat.translate(0, 0.64 + s * 0.16, -0.21 - s * 0.02);
      parts.push({ geo: slat, color: s % 2 === 0 ? WOOD_B : WOOD_A });
    }

    return mergeColoredParts(parts);
  }

  /**
   * Sculpted STM glass bus shelter (abribus) charcoal steel frame (3.4m × 2.55m × 1.5m),
   * overhanging canopy roof, interior wooden slat bench, lightbox housing & stop pole.
   * Front opening faces local +Z toward the roadway.
   */
  private createBusShelterFrameGeometry(): THREE.BufferGeometry {
    const CHARCOAL = 0x222830;
    const DARK_ROOF = 0x1a1f26;
    const WOOD_A = 0x9b6438;
    const WOOD_B = 0x824f29;
    const STM_BLUE = 0x0066b3;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    // Four vertical corner steel columns + center rear mullion
    for (const [cx, cz] of [
      [-1.66, -0.71],
      [1.66, -0.71],
      [-1.66, 0.56],
      [1.66, 0.56],
      [0, -0.71],
    ]) {
      const col = new THREE.BoxGeometry(0.085, 2.50, 0.085);
      col.translate(cx, 1.25, cz);
      parts.push({ geo: col, color: CHARCOAL });
    }

    // Bottom sill & top fascia rails along back and sides
    const rearTop = new THREE.BoxGeometry(3.40, 0.09, 0.09);
    rearTop.translate(0, 2.46, -0.71);
    parts.push({ geo: rearTop, color: CHARCOAL });

    const rearBot = new THREE.BoxGeometry(3.40, 0.07, 0.08);
    rearBot.translate(0, 0.14, -0.71);
    parts.push({ geo: rearBot, color: CHARCOAL });

    for (const sx of [-1.66, 1.66]) {
      const sideTop = new THREE.BoxGeometry(0.085, 0.09, 1.36);
      sideTop.translate(sx, 2.46, -0.08);
      parts.push({ geo: sideTop, color: CHARCOAL });

      const sideBot = new THREE.BoxGeometry(0.08, 0.07, 1.36);
      sideBot.translate(sx, 0.14, -0.08);
      parts.push({ geo: sideBot, color: CHARCOAL });
    }

    // Overhanging canopy roof slab (3.62m wide × 1.68m deep, sits at y=2.50..2.60)
    const canopy = new THREE.BoxGeometry(3.62, 0.10, 1.68);
    canopy.translate(0, 2.55, 0.06);
    parts.push({ geo: canopy, color: DARK_ROOF });

    // Subtle STM blue trim stripe along front canopy fascia
    const fascia = new THREE.BoxGeometry(3.64, 0.045, 0.04);
    fascia.translate(0, 2.55, 0.90);
    parts.push({ geo: fascia, color: STM_BLUE });

    // Vertical ad lightbox frame housing on left end wall
    const adBox = new THREE.BoxGeometry(0.14, 1.88, 1.22);
    adBox.translate(-1.66, 1.26, -0.08);
    parts.push({ geo: adBox, color: CHARCOAL });

    // Interior wooden slat bench mounted near rear wall
    for (const bx of [-0.82, 0.82]) {
      const leg = new THREE.BoxGeometry(0.07, 0.44, 0.36);
      leg.translate(bx, 0.22, -0.34);
      parts.push({ geo: leg, color: CHARCOAL });
    }
    for (let s = 0; s < 3; s++) {
      const slat = new THREE.BoxGeometry(2.05, 0.045, 0.115);
      slat.translate(0, 0.46, -0.47 + s * 0.13);
      parts.push({ geo: slat, color: s % 2 === 0 ? WOOD_A : WOOD_B });
    }

    // STM bus-stop steel pole standing at right curb end
    const pole = new THREE.CylinderGeometry(0.042, 0.048, 3.05, 8);
    pole.translate(2.12, 1.525, 0.42);
    parts.push({ geo: pole, color: CHARCOAL });

    return mergeColoredParts(parts);
  }

  private createBusShelterGlassGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    // Back wind panel
    const back = new THREE.BoxGeometry(3.26, 2.26, 0.03);
    back.translate(0, 1.30, -0.71);
    parts.push(back);

    // Right side wind panel
    const right = new THREE.BoxGeometry(0.03, 2.26, 1.22);
    right.translate(1.66, 1.30, -0.08);
    parts.push(right);

    let totalVerts = 0;
    const expanded = parts.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      if (!n.attributes.normal) n.computeVertexNormals();
      totalVerts += n.attributes.position.count;
      if (n !== g) g.dispose();
      return n;
    });
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    let offset = 0;
    for (const g of expanded) {
      pos.set((g.attributes.position as THREE.BufferAttribute).array as Float32Array, offset * 3);
      norm.set((g.attributes.normal as THREE.BufferAttribute).array as Float32Array, offset * 3);
      offset += g.attributes.position.count;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    merged.computeBoundingSphere();
    return merged;
  }

  private createBusShelterAdTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0f2847';
    ctx.fillRect(0, 0, 256, 384);

    // Warm cream poster band
    ctx.fillStyle = '#f6efe2';
    ctx.fillRect(16, 16, 224, 240);

    // Minimalist Montreal Metro / Culture poster artwork
    ctx.fillStyle = '#009ee0';
    ctx.fillRect(16, 16, 224, 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MONTRÉAL', 128, 56);

    ctx.fillStyle = '#f58220';
    ctx.beginPath();
    ctx.arc(128, 162, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#008c45';
    ctx.beginPath();
    ctx.arc(154, 186, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e6f4fb';
    ctx.font = '700 22px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('QUARTIER DES', 128, 304);
    ctx.fillText('SPECTACLES', 128, 334);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 15px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('stm.info · 24/7', 128, 362);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createBusShelterAdGeometry(): THREE.BufferGeometry {
    // Dual outward/inward poster faces mounted flush on left lightbox housing
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    pushBladeQuads(pos, norm, uv, idx, -1.66, 1.26, -0.08, Math.PI * 0.5, 1.12, 1.72, 0, 0, 1, 1);
    // Offset both faces slightly past the 0.14m thick lightbox housing (±0.075m)
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i] < -1.66) pos[i] -= 0.065;
      else pos[i] += 0.065;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  private createStmStopSignTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;

    // Crisp white STM blade background with signature blue header/border
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 384);

    ctx.fillStyle = '#0066b3';
    ctx.fillRect(0, 0, 256, 146);

    ctx.strokeStyle = '#0066b3';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, 244, 372);

    // Simple iconic white bus pictogram
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(88, 28, 80, 62);
    ctx.fillStyle = '#0066b3';
    ctx.fillRect(98, 38, 60, 26);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(106, 94, 8, 0, Math.PI * 2);
    ctx.arc(150, 94, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '800 30px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STM', 128, 134);

    // Route numbers: 24 · 55 · 80 · 150
    ctx.fillStyle = '#0b1e36';
    ctx.font = '800 44px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('24 · 55', 128, 224);
    ctx.fillText('80 · 150', 128, 284);

    ctx.fillStyle = '#0066b3';
    ctx.fillRect(28, 322, 200, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('ARRÊT BUS', 128, 348);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createStmStopSignGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    // Two-sided sign mounted high on the pole facing both directions along the road
    pushBladeQuads(pos, norm, uv, idx, 2.12, 2.74, 0.42, Math.PI * 0.5, 0.36, 0.54, 0, 0, 1, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  /**
   * Build the compact 512×512 per-chunk green enamel street-name atlas (2 cols × 16 rows = 32 slots).
   */
  private createChunkBladeAtlas(labels: string[]): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0f5c3a';
    ctx.fillRect(0, 0, 512, 512);

    const slotW = 256;
    const slotH = 32;
    const maxSlots = Math.min(32, labels.length);

    for (let i = 0; i < maxSlots; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const sx = col * slotW;
      const sy = row * slotH;

      // Iconic Montreal green municipal enamel fill
      ctx.fillStyle = '#0f5c3a';
      ctx.fillRect(sx, sy, slotW, slotH);

      // Subtle glossy horizontal enamel hairline border
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(sx + 2.5, sy + 2.5, slotW - 5, slotH - 5);

      // Compact Ville de Montréal 4-petal rosette mark on left side
      const rx = sx + 15;
      const ry = sy + slotH * 0.5;
      ctx.fillStyle = '#f8fafc';
      for (let p = 0; p < 4; p++) {
        const pa = (p * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(rx + Math.cos(pa) * 3.8, ry + Math.sin(pa) * 3.8, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(rx, ry, 2.0, 0, Math.PI * 2);
      ctx.fill();

      // Condensed crisp uppercase white bilingual odonym
      const text = labels[i];
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      let fontSize = 15;
      ctx.font = `700 ${fontSize}px "Helvetica Neue", Arial, sans-serif`;
      const maxTextW = slotW - 36;
      while (fontSize > 9 && ctx.measureText(text).width > maxTextW) {
        fontSize -= 1;
        ctx.font = `700 ${fontSize}px "Helvetica Neue", Arial, sans-serif`;
      }
      ctx.fillText(text, sx + 26, ry + 0.5, maxTextW);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Extract deduplicated corner intersections from chunk road segments (6 m spatial hash),
   * verifying every sign pole clears both building colliders and ALL road/bikeway corridors.
   */
  private extractCorners(
    roads: StreetFurnitureRoadInput[],
    roadGrid: Map<string, RoadClearanceSeg[]>,
    colliders?: BuildingCollider[],
  ): IntersectionCorner[] {
    const grid = new Map<string, { x: number; z: number; segs: VertexSegRef[] }>();

    const addVertex = (x: number, z: number, ux: number, uz: number, r: StreetFurnitureRoadInput) => {
      if (r.kind > 2) return;
      const name = (r.name || '').trim();
      if (!name) return;
      const key = `${Math.round(x / 6)},${Math.round(z / 6)}`;
      let cell = grid.get(key);
      if (!cell) {
        cell = { x, z, segs: [] };
        grid.set(key, cell);
      }
      cell.segs.push({
        px: x,
        pz: z,
        ux,
        uz,
        name,
        kind: r.kind,
        widthM: r.widthM ?? defaultRoadWidth(r.kind),
      });
    };

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind > 2) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 3) continue;
      const ux = dx / len;
      const uz = dz / len;
      addVertex(r.x1, r.z1, ux, uz, r);
      addVertex(r.x2, r.z2, -ux, -uz, r);
    }

    const candidates: (IntersectionCorner & { priority: number })[] = [];

    for (const cell of grid.values()) {
      if (cell.segs.length < 2) continue;
      // Sort by lowest kind (major arterial intersections first)
      cell.segs.sort((p, q) => p.kind - q.kind);

      const first = cell.segs[0];
      let pickedB: VertexSegRef | null = null;
      let bestCross = 0;

      for (let i = 1; i < cell.segs.length; i++) {
        const s = cell.segs[i];
        if (s.name.toLowerCase() === first.name.toLowerCase()) continue;
        const cross = Math.abs(first.ux * s.uz - first.uz * s.ux);
        if (cross > 0.35 && cross > bestCross) {
          bestCross = cross;
          pickedB = s;
        }
      }
      if (!pickedB) continue;

      // Orient unit tangents along the two intersecting road arms and compute exact 2D line intersection
      // when vertices in the 6m bucket are slightly offset, so corner offsets anchor to true centerlines.
      const uAx = first.ux;
      const uAz = first.uz;
      const uBx = pickedB.ux;
      const uBz = pickedB.uz;
      const det = uAx * uBz - uAz * uBx;
      const s = Math.abs(det);
      if (s < 0.35) continue;

      let jx = (first.px + pickedB.px) * 0.5;
      let jz = (first.pz + pickedB.pz) * 0.5;
      const tInt = ((pickedB.px - first.px) * uBz - (pickedB.pz - first.pz) * uBx) / det;
      const candJx = first.px + tInt * uAx;
      const candJz = first.pz + tInt * uAz;
      if (Math.hypot(candJx - jx, candJz - jz) <= 6.5) {
        jx = candJx;
        jz = candJz;
      }

      // Try all 4 corner quadrants until one clears all road/bikeway corridors (>= hw + 1.15m) & buildings
      const offA = (0.5 * pickedB.widthM + 1.35) / s;
      const offB = (0.5 * first.widthM + 1.35) / s;
      if (offA > 22 || offB > 22) continue;

      const quadrants: readonly [number, number][] = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];
      let poleX = 0;
      let poleZ = 0;
      let foundPole = false;
      for (const [sA, sB] of quadrants) {
        const px = jx + sA * offA * uAx + sB * offB * uBx;
        const pz = jz + sA * offA * uAz + sB * offB * uBz;
        if (
          !isInsideCollider(px, pz, colliders, 0.5) &&
          !isInsideAnyRoadCorridor(px, pz, roadGrid, 1.15)
        ) {
          poleX = px;
          poleZ = pz;
          foundPole = true;
          break;
        }
      }
      if (!foundPole) continue;

      const hasSignalized = cell.segs.some((s) => s.kind <= 1);
      candidates.push({
        x: jx,
        z: jz,
        poleX,
        poleZ,
        a: { ...first, ux: uAx, uz: uAz },
        b: { ...pickedB, ux: uBx, uz: uBz },
        hasMinor: first.kind === 2 || pickedB.kind === 2,
        hasSignalized,
        priority: first.kind + pickedB.kind,
      });
    }

    candidates.sort((p, q) => p.priority - q.priority);

    const chosen: IntersectionCorner[] = [];
    for (const c of candidates) {
      if (chosen.length >= MAX_CORNERS_PER_CHUNK) break;
      let tooClose = false;
      for (const ex of chosen) {
        if (Math.hypot(c.poleX - ex.poleX, c.poleZ - ex.poleZ) < 45) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) chosen.push(c);
    }

    return chosen;
  }

  /**
   * Populate street signs, ARRÊT stop signs, red fire hydrants, and wooden-slat benches
   * for a newly loaded chunk (at most 5 draw calls total per chunk!).
   */
  addChunkFurniture(
    chunkKey: string,
    roads: StreetFurnitureRoadInput[],
    colliders?: BuildingCollider[],
  ): void {
    // Replace cleanly if already present
    if (this.chunks.has(chunkKey)) {
      this.removeChunkFurniture(chunkKey);
    }
    if (!roads || roads.length === 0) return;

    const group = new THREE.Group();
    const disposables: { dispose: () => void }[] = [];
    const dummy = new THREE.Object3D();
    const roadGrid = buildRoadClearanceGrid(roads);

    // --- 1. Deduplicated intersections: Poles (1 DC) + Green Blades (1 DC) + ARRÊT (1 DC) ---
    const corners = this.extractCorners(roads, roadGrid, colliders);
    if (corners.length > 0) {
      const poleInst = new THREE.InstancedMesh(this.poleGeo, this.poleMat, corners.length);
      const bladeLabels: string[] = [];
      const bPos: number[] = [];
      const bNorm: number[] = [];
      const bUv: number[] = [];
      const bIdx: number[] = [];
      const arretMatrices: THREE.Matrix4[] = [];

      for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        const py = this.terrain.getHeight(c.poleX, c.poleZ) + SIDEWALK_Y_OFFSET;

        dummy.position.set(c.poleX, py, c.poleZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        // Dual horizontal #0f5c3a green enamel bilingual blades (y+3.28 m and y+3.54 m)
        const addBlade = (seg: VertexSegRef, yRel: number) => {
          const slot = bladeLabels.length;
          if (slot >= 32) return;
          bladeLabels.push(formatMontrealOdonym(seg.name));
          const col = slot % 2;
          const row = Math.floor(slot / 2);
          const u0 = col * 0.5;
          const u1 = u0 + 0.5;
          const v1 = 1 - row / 16;
          const v0 = 1 - (row + 1) / 16;
          const rotY = -Math.atan2(seg.uz, seg.ux);
          pushBladeQuads(
            bPos, bNorm, bUv, bIdx,
            c.poleX, py + yRel, c.poleZ,
            rotY, 1.05, 0.23,
            u0, v0, u1, v1,
          );
        };
        addBlade(c.a, 3.28);
        addBlade(c.b, 3.54);

        // Iconic red octagonal ARRÊT sign on unsignalized residential intersections only
        if (c.hasMinor && !c.hasSignalized) {
          const approach = c.a.kind === 2 ? c.a : c.b;
          dummy.position.set(
            c.poleX + approach.ux * 0.075,
            py + 2.45,
            c.poleZ + approach.uz * 0.075,
          );
          dummy.rotation.set(0, Math.atan2(approach.ux, approach.uz), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          arretMatrices.push(dummy.matrix.clone());
        }
      }

      poleInst.instanceMatrix.needsUpdate = true;
      group.add(poleInst);
      disposables.push(poleInst);

      if (bIdx.length > 0 && bladeLabels.length > 0) {
        const bladeAtlas = this.createChunkBladeAtlas(bladeLabels);
        const bladeMat = new THREE.MeshStandardMaterial({
          map: bladeAtlas,
          roughness: 0.36,
          metalness: 0.1,
          side: THREE.FrontSide,
        });
        const bladeGeo = new THREE.BufferGeometry();
        bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
        bladeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
        bladeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
        bladeGeo.setIndex(bIdx);
        bladeGeo.computeBoundingSphere();

        group.add(new THREE.Mesh(bladeGeo, bladeMat));
        disposables.push(bladeAtlas, bladeMat, bladeGeo);
      }

      if (arretMatrices.length > 0) {
        const arretInst = new THREE.InstancedMesh(this.arretGeo, this.arretMat, arretMatrices.length);
        for (let i = 0; i < arretMatrices.length; i++) {
          arretInst.setMatrixAt(i, arretMatrices[i]);
        }
        arretInst.instanceMatrix.needsUpdate = true;
        group.add(arretInst);
        disposables.push(arretInst);
      }
    }

    // --- 2. Classic Montreal red fire hydrants (1 DC) + benches (1 DC) + STM bus shelters (4 DCs) ---
    const hydrantPlacements: { x: number; z: number; rotY: number }[] = [];
    const benchPlacements: { x: number; z: number; rotY: number }[] = [];
    const shelterPlacements: { x: number; z: number; rotY: number }[] = [];
    const chunkBusStops: BusStopEntry[] = [];

    const tooCloseToCorner = (x: number, z: number, minDist: number): boolean => {
      for (let i = 0; i < corners.length; i++) {
        if (Math.hypot(x - corners[i].poleX, z - corners[i].poleZ) < minDist) return true;
      }
      return false;
    };

    const shelterFootprintClear = (bx: number, bz: number, rotY: number): boolean => {
      if (isInsideAnyRoadCorridor(bx, bz, roadGrid, 1.5)) return false;
      if (isInsideCollider(bx, bz, colliders, 1.2)) return false;
      const sinR = Math.sin(rotY);
      const cosR = Math.cos(rotY);
      // Verify all canopy corners & stop pole clear roads and building footprints
      const samplePts: ReadonlyArray<[number, number]> = [
        [-1.8, 0.88],
        [1.8, 0.88],
        [-1.8, -0.78],
        [1.8, -0.78],
        [2.12, 0.42],
      ];
      for (let p = 0; p < samplePts.length; p++) {
        const [lx, lz] = samplePts[p];
        const wx = bx + lx * cosR + lz * sinR;
        const wz = bz - lx * sinR + lz * cosR;
        if (isInsideAnyRoadCorridor(wx, wz, roadGrid, 0.9)) return false;
        if (isInsideCollider(wx, wz, colliders, 0.6)) return false;
      }
      return true;
    };

    let rng = hashSeed(chunkKey);
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    for (let i = 0; i < roads.length; i++) {
      if (
        hydrantPlacements.length >= MAX_HYDRANTS_PER_CHUNK &&
        benchPlacements.length >= MAX_BENCHES_PER_CHUNK &&
        shelterPlacements.length >= MAX_BUS_SHELTERS_PER_CHUNK
      ) {
        break;
      }
      const r = roads[i];
      if (r.kind > 2) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 22) continue;

      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const widthM = r.widthM ?? defaultRoadWidth(r.kind);
      const side = nextRand() < 0.5 ? 1 : -1;

      // Authentic STM bus shelter on arterial & collector sidewalks (kind 1 || 2, >= 42m spacing)
      // Placed consistently on the right-hand side for the segment's travel direction (ux, uz)
      if (
        (r.kind === 1 || r.kind === 2) &&
        shelterPlacements.length < MAX_BUS_SHELTERS_PER_CHUNK &&
        len >= 28
      ) {
        const sSide: 1 = 1;
        const st = 0.30 + nextRand() * 0.40;
        const sLat = (widthM * 0.5 + 2.45) * sSide;
        const sx = r.x1 + dx * st + nx * sLat;
        const sz = r.z1 + dz * st + nz * sLat;
        const sRotY = Math.atan2(-nx * sSide, -nz * sSide);
        if (
          !tooCloseToCorner(sx, sz, 14) &&
          shelterFootprintClear(sx, sz, sRotY) &&
          shelterPlacements.every((s) => Math.hypot(sx - s.x, sz - s.z) >= BUS_SHELTER_MIN_SPACING_M)
        ) {
          shelterPlacements.push({ x: sx, z: sz, rotY: sRotY });
          chunkBusStops.push({
            x: sx,
            z: sz,
            dirX: ux,
            dirZ: uz,
            segId: `${chunkKey}:${i}`,
            side: sSide,
          });
        }
      }

      // Hydrant near curb edge (w/2 + 0.95 m), verified clear of all crossing roads & buildings
      if (hydrantPlacements.length < MAX_HYDRANTS_PER_CHUNK && nextRand() < 0.48) {
        const t = 0.16 + nextRand() * 0.68;
        const lat = (widthM * 0.5 + 0.95) * side;
        const hx = r.x1 + dx * t + nx * lat;
        const hz = r.z1 + dz * t + nz * lat;
        if (
          !tooCloseToCorner(hx, hz, 8) &&
          !isInsideCollider(hx, hz, colliders, 0.45) &&
          !isInsideAnyRoadCorridor(hx, hz, roadGrid, 0.85) &&
          !isOnRoadMedian(hx, hz, roadGrid) &&
          hydrantPlacements.every((h) => Math.hypot(hx - h.x, hz - h.z) > 48)
        ) {
          hydrantPlacements.push({
            x: hx,
            z: hz,
            rotY: Math.atan2(-nx * side, -nz * side),
          });
        }
      }

      // Wooden-slat bench set comfortably back on sidewalk (w/2 + 2.05 m), facing street
      if (benchPlacements.length < MAX_BENCHES_PER_CHUNK && nextRand() < 0.42) {
        const t = 0.25 + nextRand() * 0.5;
        const lat = (widthM * 0.5 + 2.05) * -side;
        const bx = r.x1 + dx * t + nx * lat;
        const bz = r.z1 + dz * t + nz * lat;
        if (
          !tooCloseToCorner(bx, bz, 10) &&
          !isInsideCollider(bx, bz, colliders, 0.7) &&
          !isInsideAnyRoadCorridor(bx, bz, roadGrid, 1.15) &&
          !isOnRoadMedian(bx, bz, roadGrid) &&
          benchPlacements.every((b) => Math.hypot(bx - b.x, bz - b.z) > 42)
        ) {
          benchPlacements.push({
            x: bx,
            z: bz,
            rotY: Math.atan2(nx * side, nz * side),
          });
        }
      }
    }

    if (hydrantPlacements.length > 0) {
      const hydInst = new THREE.InstancedMesh(this.hydrantGeo, this.hydrantMat, hydrantPlacements.length);
      for (let i = 0; i < hydrantPlacements.length; i++) {
        const p = hydrantPlacements[i];
        dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + SIDEWALK_Y_OFFSET, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hydInst.setMatrixAt(i, dummy.matrix);
      }
      hydInst.instanceMatrix.needsUpdate = true;
      group.add(hydInst);
      disposables.push(hydInst);
    }

    if (benchPlacements.length > 0) {
      const benchInst = new THREE.InstancedMesh(this.benchGeo, this.benchMat, benchPlacements.length);
      for (let i = 0; i < benchPlacements.length; i++) {
        const p = benchPlacements[i];
        dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + SIDEWALK_Y_OFFSET, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        benchInst.setMatrixAt(i, dummy.matrix);
      }
      benchInst.instanceMatrix.needsUpdate = true;
      group.add(benchInst);
      disposables.push(benchInst);
    }

    if (shelterPlacements.length > 0) {
      const count = shelterPlacements.length;
      const frameInst = new THREE.InstancedMesh(this.shelterFrameGeo, this.shelterFrameMat, count);
      const glassInst = new THREE.InstancedMesh(this.shelterGlassGeo, this.shelterGlassMat, count);
      const adInst = new THREE.InstancedMesh(this.shelterAdGeo, this.shelterAdMat, count);
      const signInst = new THREE.InstancedMesh(this.shelterSignGeo, this.shelterSignMat, count);
      for (let i = 0; i < count; i++) {
        const p = shelterPlacements[i];
        dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + SIDEWALK_Y_OFFSET, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        frameInst.setMatrixAt(i, dummy.matrix);
        glassInst.setMatrixAt(i, dummy.matrix);
        adInst.setMatrixAt(i, dummy.matrix);
        signInst.setMatrixAt(i, dummy.matrix);
      }
      frameInst.instanceMatrix.needsUpdate = true;
      glassInst.instanceMatrix.needsUpdate = true;
      adInst.instanceMatrix.needsUpdate = true;
      signInst.instanceMatrix.needsUpdate = true;
      frameInst.castShadow = true;
      frameInst.receiveShadow = true;
      group.add(frameInst, glassInst, adInst, signInst);
      disposables.push(frameInst, glassInst, adInst, signInst);
    }

    if (group.children.length > 0) {
      this.root.add(group);
      this.chunks.set(chunkKey, { group, disposables, busStops: chunkBusStops });
      if (chunkBusStops.length > 0) {
        this.busStopsDirty = true;
      }
    }
  }

  /**
   * Return a cached read-only index of all STM bus shelters across currently loaded chunks.
   */
  getBusStops(): BusStopIndex {
    if (this.busStopsDirty) {
      const merged: BusStopEntry[] = [];
      for (const entry of this.chunks.values()) {
        for (let i = 0; i < entry.busStops.length; i++) {
          merged.push(entry.busStops[i]);
        }
      }
      this.busStopsCache = merged;
      this.busStopsDirty = false;
    }
    return this.busStopsCache;
  }

  removeChunkFurniture(chunkKey: string): void {
    const entry = this.chunks.get(chunkKey);
    if (!entry) return;
    if (entry.busStops.length > 0) {
      this.busStopsDirty = true;
    }
    this.root.remove(entry.group);
    for (const d of entry.disposables) d.dispose();
    entry.group.clear();
    this.chunks.delete(chunkKey);
  }

  dispose(): void {
    for (const key of Array.from(this.chunks.keys())) {
      this.removeChunkFurniture(key);
    }
    this.busStopsCache = [];
    this.busStopsDirty = false;
    this.poleGeo.dispose();
    this.poleMat.dispose();
    this.arretGeo.dispose();
    this.arretTex.dispose();
    this.arretMat.dispose();
    this.hydrantGeo.dispose();
    this.hydrantMat.dispose();
    this.benchGeo.dispose();
    this.benchMat.dispose();
    this.shelterFrameGeo.dispose();
    this.shelterFrameMat.dispose();
    this.shelterGlassGeo.dispose();
    this.shelterGlassMat.dispose();
    this.shelterAdGeo.dispose();
    this.shelterAdTex.dispose();
    this.shelterAdMat.dispose();
    this.shelterSignGeo.dispose();
    this.shelterSignTex.dispose();
    this.shelterSignMat.dispose();
  }
}
