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

interface ChunkFurnitureEntry {
  group: THREE.Group;
  disposables: { dispose: () => void }[];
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
}

const MAX_CORNERS_PER_CHUNK = 16;
const MAX_HYDRANTS_PER_CHUNK = 16;
const MAX_BENCHES_PER_CHUNK = 16;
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
    const seg: RoadClearanceSeg = {
      x1: r.x1,
      z1: r.z1,
      x2: r.x2,
      z2: r.z2,
      halfW,
    };
    const pad = halfW + 2.5;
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

      candidates.push({
        x: jx,
        z: jz,
        poleX,
        poleZ,
        a: { ...first, ux: uAx, uz: uAz },
        b: { ...pickedB, ux: uBx, uz: uBz },
        hasMinor: first.kind === 2 || pickedB.kind === 2,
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

        // Iconic red octagonal ARRÊT sign on residential intersections facing oncoming traffic
        if (c.hasMinor) {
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

    // --- 2. Classic Montreal red fire hydrants (1 DC) + wooden-slat sidewalk benches (1 DC) ---
    const hydrantPlacements: { x: number; z: number; rotY: number }[] = [];
    const benchPlacements: { x: number; z: number; rotY: number }[] = [];

    const tooCloseToCorner = (x: number, z: number, minDist: number): boolean => {
      for (let i = 0; i < corners.length; i++) {
        if (Math.hypot(x - corners[i].poleX, z - corners[i].poleZ) < minDist) return true;
      }
      return false;
    };

    let rng = hashSeed(chunkKey);
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    for (let i = 0; i < roads.length; i++) {
      if (hydrantPlacements.length >= MAX_HYDRANTS_PER_CHUNK && benchPlacements.length >= MAX_BENCHES_PER_CHUNK) {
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

    if (group.children.length > 0) {
      this.root.add(group);
      this.chunks.set(chunkKey, { group, disposables });
    }
  }

  removeChunkFurniture(chunkKey: string): void {
    const entry = this.chunks.get(chunkKey);
    if (!entry) return;
    this.root.remove(entry.group);
    for (const d of entry.disposables) d.dispose();
    entry.group.clear();
    this.chunks.delete(chunkKey);
  }

  dispose(): void {
    for (const key of Array.from(this.chunks.keys())) {
      this.removeChunkFurniture(key);
    }
    this.poleGeo.dispose();
    this.poleMat.dispose();
    this.arretGeo.dispose();
    this.arretTex.dispose();
    this.arretMat.dispose();
    this.hydrantGeo.dispose();
    this.hydrantMat.dispose();
    this.benchGeo.dispose();
    this.benchMat.dispose();
  }
}
