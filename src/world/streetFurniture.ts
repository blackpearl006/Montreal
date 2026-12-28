import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import { pointInPolygonXZ, type BuildingCollider } from './collision';
import { isOldMontrealCobbles } from './neighborhoods';
import { isInOldPortWater } from './oldPort';
import { applyWeatheredMetalPBR } from './pbrWeathering';
import {
  ARRET_SIGN_CENTER_Y,
  ARRET_SIGN_FACE_Z,
  ARRET_SIGN_RADIUS,
  createArretFaceGeometry,
  createArretHardwareGeometry,
  createArretSignTexture,
} from './traffic/TrafficSignals';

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

const MAX_CORNERS_PER_CHUNK = 18;
const MAX_HYDRANTS_PER_CHUNK = 46;
const MAX_BENCHES_PER_CHUNK = 44;
const MAX_BINS_PER_CHUNK = 56;
const MAX_BIKE_RACKS_PER_CHUNK = 44;
const MAX_LAMPS_PER_CHUNK = 76;
const MAX_BUS_SHELTERS_PER_CHUNK = 12;
const MAX_PAY_STATIONS_PER_CHUNK = 24;
const MAX_BOLLARDS_PER_CHUNK = 64;
const MAX_PLANTERS_PER_CHUNK = 32;
const BUS_SHELTER_MIN_SPACING_M = 42;
const SIDEWALK_Y_OFFSET = 0.20;
const ROAD_GRID_CELL_M = 32;

const COMMERCIAL_AVENUE_RE =
  /sainte-?catherine|ste-?catherine|saint-?laurent|st-?laurent|mont-?royal|saint-?paul|st-?paul|mcgill|peel|sherbrooke|ren[eé]-?l[eé]vesque|mais?onneuve|notre-?dame|saint-?denis|st-?denis|crescent|saint-?jacques|st-?jacques|bishop|guy|metcalfe/i;
const PLANTER_AVENUE_RE =
  /sainte-?catherine|ste-?catherine|saint-?laurent|st-?laurent|mont-?royal|saint-?paul|st-?paul|mcgill\s+college|saint-?denis|st-?denis|crescent|notre-?dame/i;

function isCommercialSidewalkSpot(x: number, z: number, roadName: string): boolean {
  if (COMMERCIAL_AVENUE_RE.test(roadName)) return true;
  if (isOldMontrealCobbles(x, z)) return true;
  // Downtown Ville-Marie commercial core & Plateau Main corridors
  if (x >= -1050 && x <= 620 && z >= -520 && z <= 980) return true;
  if (x >= -1200 && x <= 420 && z >= -2200 && z <= -850) return true;
  return false;
}

function isPlanterAvenueSpot(x: number, z: number, roadName: string): boolean {
  if (PLANTER_AVENUE_RE.test(roadName)) return true;
  if (isOldMontrealCobbles(x, z) && COMMERCIAL_AVENUE_RE.test(roadName)) return true;
  return false;
}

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
  if (kind === 2) return 9;
  return 6.5;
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
      if (a.nx * b.nx + a.nz * b.nz < -0.35) return true;
    }
  }
  return false;
}

/**
 * Merge multiple BufferGeometries with per-part solid colors and optional ground-level
 * weathering/grime darkening (adapted from boris-bikes clutter dirt technique, MIT).
 */
function mergeColoredParts(
  parts: { geo: THREE.BufferGeometry; color: number }[],
  groundGrimeY = 0,
  groundGrimeAmt = 0,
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
  const grimeCol = new THREE.Color(0x3a362e);
  const tmpCol = new THREE.Color();

  let offset = 0;
  for (const { g, color } of expanded) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    for (let i = 0; i < p.count; i++) {
      const ci = (offset + i) * 3;
      if (groundGrimeY > 0 && groundGrimeAmt > 0) {
        const y = p.getY(i);
        if (y < groundGrimeY) {
          const factor = Math.max(0, 1 - Math.max(0, y) / groundGrimeY);
          tmpCol.copy(color).lerp(grimeCol, groundGrimeAmt * factor * factor);
          col[ci] = tmpCol.r;
          col[ci + 1] = tmpCol.g;
          col[ci + 2] = tmpCol.b;
          continue;
        }
      }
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

function mergePlainGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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

function createCurveTube(
  pts: ReadonlyArray<readonly [number, number, number]>,
  radius: number,
  tubularSegments: number,
  radialSegments: number,
): THREE.TubeGeometry {
  const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

function createLatheProfile(
  pts: ReadonlyArray<readonly [number, number]>,
  segments: number,
): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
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
  halfOffset = 0.016,
  rearUv?: { u0: number; v0: number; u1: number; v1: number },
): void {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);

  const emitFace = (
    nx: number,
    ny: number,
    nz: number,
    flip: boolean,
    fu0: number,
    fv0: number,
    fu1: number,
    fv1: number,
  ) => {
    const base = pos.length / 3;
    const localX = [-hw, hw, hw, -hw];
    const localY = [-hh, -hh, hh, hh];
    const localZ = flip ? -halfOffset : halfOffset;
    const uCoords = [fu0, fu1, fu1, fu0];
    const vCoords = [fv0, fv0, fv1, fv1];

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

  emitFace(sin, 0, cos, false, u0, v0, u1, v1);
  const ru = rearUv ?? { u0, v0, u1, v1 };
  emitFace(-sin, 0, -cos, true, ru.u0, ru.v0, ru.u1, ru.v1);
}

/**
 * Infer twilight/night intensity [0..1] directly from scene fog/background luminance
 * so streetlamps and backlit STM shelter displays glow automatically at dusk & night.
 */
function sampleSceneNightFactor(scene: THREE.Scene): number {
  const fog = scene.fog as THREE.Fog | THREE.FogExp2 | null;
  const col = fog?.color ?? (scene.background instanceof THREE.Color ? scene.background : null);
  if (!col) return 0;
  const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
  return THREE.MathUtils.clamp((0.52 - lum) / 0.36, 0, 1);
}

/**
 * Manages authentic Montréal street furniture per loaded chunk using compact instancing:
 * - Dark Montréal street-sign poles + #0f5c3a green enamel bilingual odonym blades (1×512×512 atlas/chunk)
 * - Iconic red octagonal Québec ARRÊT stop signs (suppressed at signalized intersections)
 * - Sculpted Montréal red & silver/yellow/red fire hydrants (borne-fontaine)
 * - Contoured wooden-slat & cast-iron Montréal sidewalk benches
 * - Brushed-steel Ville de Montréal dual-stream trash & recycling bins
 * - U-shaped Montréal bike racks (arceaux à vélo)
 * - Modern Montréal cobrahead & historic Old Montréal acorn lamp posts with warm night glow
 * - Authentic Agence de mobilité durable parking pay-stations (borne de paiement)
 * - Heritage cast-iron street bollards (Old Montréal, plazas & pedestrian corners)
 * - Sidewalk cedar/granite planter boxes with shrubs along commercial avenues
 * - Authentic STM dark-grey aluminum & clear-glass bus shelters (abribus) with glowing route map,
 *   roof glass, bench, and crisp STM blue/white stop post (preserving BusStopIndex & right-hand placement)
 */
export class StreetFurnitureManager {
  readonly root = new THREE.Group();
  private readonly terrain: TerrainSampler;
  private readonly chunks = new Map<string, ChunkFurnitureEntry>();
  private busStopsCache: BusStopEntry[] = [];
  private busStopsDirty = false;
  private lastNightSyncMs = -1;

  // Shared geometries, materials, and textures across all active chunks
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly arretHardwareGeo: THREE.BufferGeometry;
  private readonly arretHardwareMat: THREE.MeshStandardMaterial;
  private readonly arretGeo: THREE.BufferGeometry;
  private readonly arretTex: THREE.CanvasTexture | null;
  private readonly arretMat: THREE.MeshStandardMaterial;
  private readonly hydrantBodyGeo: THREE.BufferGeometry;
  private readonly hydrantBodyMat: THREE.MeshStandardMaterial;
  private readonly hydrantCapGeo: THREE.BufferGeometry;
  private readonly hydrantCapMat: THREE.MeshStandardMaterial;
  private readonly benchGeo: THREE.BufferGeometry;
  private readonly benchMat: THREE.MeshStandardMaterial;
  private readonly binGeo: THREE.BufferGeometry;
  private readonly binMat: THREE.MeshStandardMaterial;
  private readonly bikeRackGeo: THREE.BufferGeometry;
  private readonly bikeRackMat: THREE.MeshStandardMaterial;
  private readonly cobraLampGeo: THREE.BufferGeometry;
  private readonly cobraLampMat: THREE.MeshStandardMaterial;
  private readonly cobraGlowGeo: THREE.BufferGeometry;
  private readonly cobraGlowMat: THREE.MeshStandardMaterial;
  private readonly acornLampGeo: THREE.BufferGeometry;
  private readonly acornLampMat: THREE.MeshStandardMaterial;
  private readonly acornGlowGeo: THREE.BufferGeometry;
  private readonly acornGlowMat: THREE.MeshStandardMaterial;
  private readonly payStationGeo: THREE.BufferGeometry;
  private readonly payStationMat: THREE.MeshStandardMaterial;
  private readonly bollardGeo: THREE.BufferGeometry;
  private readonly bollardMat: THREE.MeshStandardMaterial;
  private readonly planterGeo: THREE.BufferGeometry;
  private readonly planterMat: THREE.MeshStandardMaterial;
  // Shared STM bus shelter (abribus) assets
  private readonly shelterFrameGeo: THREE.BufferGeometry;
  private readonly shelterFrameMat: THREE.MeshStandardMaterial;
  private readonly shelterGlassGeo: THREE.BufferGeometry;
  private readonly shelterGlassMat: THREE.MeshPhysicalMaterial;
  private readonly shelterLightGeo: THREE.BufferGeometry;
  private readonly shelterLightMat: THREE.MeshStandardMaterial;
  private readonly shelterAdGeo: THREE.BufferGeometry;
  private readonly shelterAdTex: THREE.CanvasTexture | null;
  private readonly shelterAdMat: THREE.MeshStandardMaterial;
  private readonly shelterSignGeo: THREE.BufferGeometry;
  private readonly shelterSignTex: THREE.CanvasTexture | null;
  private readonly shelterSignMat: THREE.MeshStandardMaterial;

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;

    this.poleGeo = this.createSignPoleGeometry();
    this.poleMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.44,
        metalness: 0.62,
      }),
      { rustAmount: 0.42, baseSplashY: 0.55, creviceRust: 0.45, bareRoughness: 0.34, rustRoughness: 0.88, saltAmount: 0.25 },
    );

    this.arretHardwareGeo = createArretHardwareGeometry(ARRET_SIGN_RADIUS);
    this.arretHardwareMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.54,
    });

    this.arretTex = createArretSignTexture();
    this.arretGeo = createArretFaceGeometry(
      ARRET_SIGN_RADIUS,
      ARRET_SIGN_CENTER_Y,
      ARRET_SIGN_FACE_Z,
    );
    this.arretMat = new THREE.MeshStandardMaterial({
      color: this.arretTex ? 0xffffff : 0xc81422,
      map: this.arretTex,
      roughness: 0.28,
      metalness: 0.08,
    });

    const hydrantParts = this.createHydrantGeometries();
    this.hydrantBodyGeo = hydrantParts.bodyGeo;
    this.hydrantCapGeo = hydrantParts.capGeo;
    this.hydrantBodyMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.36,
        metalness: 0.44,
      }),
      { rustAmount: 0.55, baseSplashY: 0.45, creviceRust: 0.55, bareRoughness: 0.28, rustRoughness: 0.90, saltAmount: 0.30, paintScratch: 0.32 },
    );
    this.hydrantCapMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.30,
        metalness: 0.48,
      }),
      { rustAmount: 0.35, baseSplashY: 0.0, creviceRust: 0.45, bareRoughness: 0.28, rustRoughness: 0.86, saltAmount: 0.08, paintScratch: 0.28 },
    );

    this.benchGeo = this.createBenchGeometry();
    this.benchMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.26,
    });

    this.binGeo = this.createTrashRecyclingBinGeometry();
    this.binMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.68,
      }),
      { rustAmount: 0.38, baseSplashY: 0.40, creviceRust: 0.35, bareRoughness: 0.28, rustRoughness: 0.88, saltAmount: 0.28, paintScratch: 0.22 },
    );

    this.bikeRackGeo = this.createBikeRackGeometry();
    this.bikeRackMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.72,
      }),
      { rustAmount: 0.52, baseSplashY: 0.45, creviceRust: 0.50, bareRoughness: 0.28, rustRoughness: 0.90, saltAmount: 0.26, paintScratch: 0.38 },
    );

    this.cobraLampGeo = this.createCobraLampGeometry();
    this.cobraLampMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.72,
      }),
      { rustAmount: 0.38, baseSplashY: 0.85, creviceRust: 0.40, bareRoughness: 0.30, rustRoughness: 0.88, saltAmount: 0.28 },
    );
    this.cobraGlowGeo = this.createCobraGlowGeometry();
    this.cobraGlowMat = new THREE.MeshStandardMaterial({
      color: 0xf1efe8,
      emissive: 0xffd280,
      emissiveIntensity: 0.32,
      roughness: 0.25,
      metalness: 0.05,
    });

    this.acornLampGeo = this.createAcornLampGeometry();
    this.acornLampMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.64,
      }),
      { rustAmount: 0.56, baseSplashY: 0.90, creviceRust: 0.58, bareRoughness: 0.32, rustRoughness: 0.92, saltAmount: 0.24 },
    );
    this.acornGlowGeo = this.createAcornGlowGeometry();
    this.acornGlowMat = new THREE.MeshStandardMaterial({
      color: 0xf7f1e1,
      emissive: 0xffc966,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.05,
    });

    this.payStationGeo = this.createPayStationGeometry();
    this.payStationMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.36,
        metalness: 0.58,
      }),
      { rustAmount: 0.26, baseSplashY: 0.42, creviceRust: 0.28, bareRoughness: 0.30, rustRoughness: 0.84, saltAmount: 0.24, paintScratch: 0.16 },
    );

    this.bollardGeo = this.createBollardGeometry();
    this.bollardMat = applyWeatheredMetalPBR(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.66,
      }),
      { rustAmount: 0.60, baseSplashY: 0.48, creviceRust: 0.62, bareRoughness: 0.30, rustRoughness: 0.92, saltAmount: 0.34, paintScratch: 0.26 },
    );

    this.planterGeo = this.createPlanterBoxGeometry();
    this.planterMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.06,
    });

    this.shelterFrameGeo = this.createBusShelterFrameGeometry();
    this.shelterFrameMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.62,
    });

    this.shelterGlassGeo = this.createBusShelterGlassGeometry();
    this.shelterGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2e2ef,
      transparent: true,
      opacity: 0.34,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.shelterLightGeo = this.createBusShelterLightGeometry();
    this.shelterLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e4,
      emissive: 0xffe4b5,
      emissiveIntensity: 0.52,
      roughness: 0.2,
    });

    this.shelterAdTex = this.createBusShelterAdTexture();
    this.shelterAdGeo = this.createBusShelterAdGeometry();
    this.shelterAdMat = new THREE.MeshStandardMaterial({
      map: this.shelterAdTex,
      emissive: 0xfff0d8,
      emissiveMap: this.shelterAdTex,
      emissiveIntensity: 0.42,
      roughness: 0.24,
      metalness: 0.06,
    });

    this.shelterSignTex = this.createStmStopSignTexture();
    this.shelterSignGeo = this.createStmStopSignGeometry();
    this.shelterSignMat = new THREE.MeshStandardMaterial({
      color: this.shelterSignTex ? 0xffffff : 0x0066b3,
      map: this.shelterSignTex,
      roughness: 0.28,
      metalness: 0.14,
    });
  }

  private syncNightMaterials(scene: THREE.Scene): void {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now - this.lastNightSyncMs < 120) return;
    this.lastNightSyncMs = now;
    const n = sampleSceneNightFactor(scene);
    this.cobraGlowMat.emissiveIntensity = 0.28 + n * 3.1;
    this.cobraGlowMat.color.setHex(n > 0.35 ? 0xffe8b8 : 0xeef1f5);
    this.acornGlowMat.emissiveIntensity = 0.4 + n * 3.4;
    this.acornGlowMat.color.setHex(n > 0.35 ? 0xffe4a8 : 0xf5efe0);
    this.shelterAdMat.emissiveIntensity = 0.38 + n * 1.15;
    this.shelterLightMat.emissiveIntensity = 0.42 + n * 2.2;
  }

  private createSignPoleGeometry(): THREE.BufferGeometry {
    const DARK = 0x222830;
    const COLLAR = 0x38404a;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const base = new THREE.CylinderGeometry(0.088, 0.11, 0.16, 8);
    base.translate(0, 0.08, 0);
    parts.push({ geo: base, color: COLLAR });

    const shaft = new THREE.CylinderGeometry(0.048, 0.06, 3.55, 8);
    shaft.translate(0, 1.93, 0);
    parts.push({ geo: shaft, color: DARK });

    const collar = new THREE.CylinderGeometry(0.066, 0.066, 0.07, 8);
    collar.translate(0, 3.16, 0);
    parts.push({ geo: collar, color: COLLAR });

    const finial = createLatheProfile(
      [
        [0.056, 3.68],
        [0.062, 3.71],
        [0.036, 3.75],
        [0.018, 3.81],
        [0.001, 3.84],
      ],
      8,
    );
    parts.push({ geo: finial, color: COLLAR });

    return mergeColoredParts(parts, 0.4, 0.38);
  }

  /**
   * Classic Montréal red cast-iron fire hydrant (borne-fontaine) split into barrel body
   * and flow-rated cap/bonnet so per-instance `setColorAt` renders authentic red/silver/yellow/orange caps.
   */
  private createHydrantGeometries(): {
    bodyGeo: THREE.BufferGeometry;
    capGeo: THREE.BufferGeometry;
  } {
    const RED = 0xc81e1e;
    const DEEP_RED = 0x991616;
    const CAP_BASE = 0xf4f6f8;
    const CAP_NUT = 0xd0d6dd;
    const bodyParts: { geo: THREE.BufferGeometry; color: number }[] = [];
    const capParts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const baseSkirt = createLatheProfile(
      [
        [0.24, 0.0],
        [0.24, 0.055],
        [0.20, 0.075],
        [0.19, 0.13],
        [0.155, 0.16],
      ],
      8,
    );
    bodyParts.push({ geo: baseSkirt, color: DEEP_RED });

    const barrel = createLatheProfile(
      [
        [0.155, 0.15],
        [0.148, 0.34],
        [0.162, 0.355],
        [0.162, 0.385],
        [0.146, 0.40],
        [0.142, 0.65],
        [0.175, 0.675],
        [0.175, 0.71],
      ],
      8,
    );
    bodyParts.push({ geo: barrel, color: RED });

    const bonnet = createLatheProfile(
      [
        [0.188, 0.705],
        [0.188, 0.755],
        [0.152, 0.768],
        [0.144, 0.82],
        [0.115, 0.875],
        [0.068, 0.905],
        [0.055, 0.912],
      ],
      8,
    );
    capParts.push({ geo: bonnet, color: CAP_BASE });

    const topNut = new THREE.CylinderGeometry(0.044, 0.052, 0.075, 5);
    topNut.translate(0, 0.945, 0);
    capParts.push({ geo: topNut, color: CAP_NUT });

    for (const sx of [-1, 1]) {
      const noz = new THREE.CylinderGeometry(0.056, 0.064, 0.11, 6);
      noz.rotateZ(Math.PI / 2);
      noz.translate(sx * 0.175, 0.56, 0);
      bodyParts.push({ geo: noz, color: DEEP_RED });

      const cap = new THREE.CylinderGeometry(0.064, 0.064, 0.032, 6);
      cap.rotateZ(Math.PI / 2);
      cap.translate(sx * 0.235, 0.56, 0);
      capParts.push({ geo: cap, color: CAP_BASE });
    }

    const pumper = new THREE.CylinderGeometry(0.078, 0.086, 0.12, 6);
    pumper.rotateX(Math.PI / 2);
    pumper.translate(0, 0.50, 0.175);
    bodyParts.push({ geo: pumper, color: DEEP_RED });

    const pumperCap = new THREE.CylinderGeometry(0.084, 0.084, 0.034, 6);
    pumperCap.rotateX(Math.PI / 2);
    pumperCap.translate(0, 0.50, 0.24);
    capParts.push({ geo: pumperCap, color: CAP_BASE });

    return {
      bodyGeo: mergeColoredParts(bodyParts, 0.26, 0.42),
      capGeo: mergeColoredParts(capParts, 0, 0),
    };
  }

  /**
   * Contoured Montréal sidewalk/park bench: curved cast-iron end frames with armrests,
   * 5 ergonomic warm cedar seat slats & 3 angled backrest slats.
   */
  private createBenchGeometry(): THREE.BufferGeometry {
    const IRON = 0x1d232b;
    const BOLT = 0x3b424c;
    const WOOD_A = 0xa06a3d;
    const WOOD_B = 0x8b5830;
    const WOOD_C = 0x946036;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    for (const lx of [-0.79, 0.79]) {
      const frontLeg = createCurveTube(
        [
          [lx, 0.0, 0.27],
          [lx, 0.22, 0.22],
          [lx, 0.43, 0.23],
          [lx, 0.62, 0.21],
          [lx, 0.63, -0.02],
          [lx, 0.60, -0.22],
        ],
        0.024,
        6,
        4,
      );
      parts.push({ geo: frontLeg, color: IRON });

      const fPad = new THREE.BoxGeometry(0.08, 0.026, 0.10);
      fPad.translate(lx, 0.013, 0.27);
      parts.push({ geo: fPad, color: IRON });

      const rearLeg = createCurveTube(
        [
          [lx, 0.0, -0.29],
          [lx, 0.21, -0.21],
          [lx, 0.42, -0.18],
          [lx, 0.66, -0.24],
          [lx, 0.87, -0.31],
        ],
        0.024,
        6,
        4,
      );
      parts.push({ geo: rearLeg, color: IRON });

      const rPad = new THREE.BoxGeometry(0.08, 0.026, 0.10);
      rPad.translate(lx, 0.013, -0.29);
      parts.push({ geo: rPad, color: IRON });

      const brace = new THREE.BoxGeometry(0.045, 0.045, 0.46);
      brace.translate(lx, 0.40, 0.02);
      parts.push({ geo: brace, color: IRON });
    }

    const midTie = new THREE.CylinderGeometry(0.014, 0.014, 1.56, 6);
    midTie.rotateZ(Math.PI / 2);
    midTie.translate(0, 0.30, -0.02);
    parts.push({ geo: midTie, color: IRON });

    const seatSpec: ReadonlyArray<readonly [number, number, number]> = [
      [0.24, 0.445, 0.12],
      [0.14, 0.442, 0.02],
      [0.04, 0.434, -0.02],
      [-0.06, 0.432, -0.05],
      [-0.16, 0.438, -0.08],
    ];
    for (let s = 0; s < seatSpec.length; s++) {
      const [z, y, rx] = seatSpec[s];
      const slat = new THREE.BoxGeometry(1.76, 0.036, 0.084);
      slat.rotateX(rx);
      slat.translate(0, y, z);
      parts.push({ geo: slat, color: s % 3 === 0 ? WOOD_A : s % 3 === 1 ? WOOD_B : WOOD_C });
    }

    const backSpec: ReadonlyArray<readonly [number, number]> = [
      [0.57, -0.22],
      [0.70, -0.26],
      [0.83, -0.30],
    ];
    for (let s = 0; s < backSpec.length; s++) {
      const [y, z] = backSpec[s];
      const slat = new THREE.BoxGeometry(1.76, 0.105, 0.034);
      slat.rotateX(-0.24);
      slat.translate(0, y, z);
      parts.push({ geo: slat, color: s === 1 ? WOOD_A : WOOD_B });
    }

    for (const bx of [-0.79, 0.79]) {
      const bolt = new THREE.BoxGeometry(0.03, 0.03, 0.042);
      bolt.translate(bx, 0.83, -0.295);
      parts.push({ geo: bolt, color: BOLT });
    }

    return mergeColoredParts(parts, 0.22, 0.35);
  }

  /**
   * Authentic brushed-steel Ville de Montréal municipal trash & recycling bin.
   */
  private createTrashRecyclingBinGeometry(): THREE.BufferGeometry {
    const STEEL = 0xb4bdc6;
    const STEEL_DARK = 0x86909a;
    const CHARCOAL = 0x22272f;
    const VOID = 0x090b0d;
    const RECYCLE_BLUE = 0x0078c8;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const plinth = new THREE.CylinderGeometry(0.28, 0.30, 0.09, 8);
    plinth.translate(0, 0.045, 0);
    parts.push({ geo: plinth, color: CHARCOAL });

    const drum = new THREE.CylinderGeometry(0.255, 0.25, 0.68, 8);
    drum.translate(0, 0.43, 0);
    parts.push({ geo: drum, color: STEEL });

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rib = new THREE.BoxGeometry(0.024, 0.64, 0.022);
      rib.rotateY(-a);
      rib.translate(Math.sin(a) * 0.256, 0.43, Math.cos(a) * 0.256);
      parts.push({ geo: rib, color: CHARCOAL });
    }

    const blueBand = new THREE.CylinderGeometry(0.264, 0.264, 0.085, 8, 1, false, -Math.PI * 0.5, Math.PI);
    blueBand.translate(0, 0.74, 0);
    parts.push({ geo: blueBand, color: RECYCLE_BLUE });

    const wasteBand = new THREE.CylinderGeometry(0.264, 0.264, 0.085, 8, 1, false, Math.PI * 0.5, Math.PI);
    wasteBand.translate(0, 0.74, 0);
    parts.push({ geo: wasteBand, color: CHARCOAL });

    const throat = new THREE.CylinderGeometry(0.228, 0.232, 0.20, 8);
    throat.translate(0, 0.87, 0);
    parts.push({ geo: throat, color: VOID });

    for (const sx of [-1, 1]) {
      const cheek = new THREE.BoxGeometry(0.07, 0.22, 0.20);
      cheek.translate(sx * 0.23, 0.88, 0);
      parts.push({ geo: cheek, color: CHARCOAL });
    }

    const hood = createLatheProfile(
      [
        [0.29, 0.96],
        [0.295, 0.99],
        [0.25, 1.055],
        [0.16, 1.10],
        [0.05, 1.12],
        [0.001, 1.125],
      ],
      8,
    );
    parts.push({ geo: hood, color: STEEL_DARK });

    const topCap = new THREE.CylinderGeometry(0.07, 0.08, 0.025, 6);
    topCap.translate(0, 1.13, 0);
    parts.push({ geo: topCap, color: CHARCOAL });

    return mergeColoredParts(parts, 0.30, 0.42);
  }

  /**
   * Authentic Montréal U-shaped bike rack cluster (2 parallel inverted-U steel staples
   * with bolted base plates & Ville de Montréal central lock-ring crossbars).
   */
  private createBikeRackGeometry(): THREE.BufferGeometry {
    const HOOP_STEEL = 0x2a313a;
    const RING_SILVER = 0x9aa4ae;
    const PLATE = 0x4b535c;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    for (const xOff of [-0.42, 0.42]) {
      const hoop = createCurveTube(
        [
          [xOff, 0.0, -0.38],
          [xOff, 0.44, -0.38],
          [xOff, 0.72, -0.36],
          [xOff, 0.81, -0.25],
          [xOff, 0.825, 0.0],
          [xOff, 0.81, 0.25],
          [xOff, 0.72, 0.36],
          [xOff, 0.44, 0.38],
          [xOff, 0.0, 0.38],
        ],
        0.026,
        10,
        5,
      );
      parts.push({ geo: hoop, color: HOOP_STEEL });

      const crossbar = new THREE.CylinderGeometry(0.014, 0.014, 0.74, 5);
      crossbar.rotateX(Math.PI / 2);
      crossbar.translate(xOff, 0.58, 0);
      parts.push({ geo: crossbar, color: HOOP_STEEL });

      const emblemRing = new THREE.TorusGeometry(0.11, 0.015, 4, 8);
      emblemRing.rotateY(Math.PI / 2);
      emblemRing.translate(xOff, 0.58, 0);
      parts.push({ geo: emblemRing, color: RING_SILVER });

      for (const zf of [-0.38, 0.38]) {
        const foot = new THREE.CylinderGeometry(0.068, 0.076, 0.02, 6);
        foot.translate(xOff, 0.01, zf);
        parts.push({ geo: foot, color: PLATE });
      }
    }

    return mergeColoredParts(parts, 0.22, 0.35);
  }

  /**
   * Modern Montréal cobrahead street lamp post projecting toward local +Z (the roadway).
   */
  private createCobraLampGeometry(): THREE.BufferGeometry {
    const CONCRETE = 0x7b8085;
    const ALUM = 0x8e98a3;
    const ALUM_DARK = 0x5c6670;
    const HOUSING = 0x78828d;
    const HEAT_SINK = 0x2c333c;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const plinth = new THREE.CylinderGeometry(0.20, 0.23, 0.36, 6);
    plinth.translate(0, 0.18, 0);
    parts.push({ geo: plinth, color: CONCRETE });

    const flange = new THREE.CylinderGeometry(0.16, 0.175, 0.06, 6);
    flange.translate(0, 0.39, 0);
    parts.push({ geo: flange, color: ALUM_DARK });

    const shaft = new THREE.CylinderGeometry(0.062, 0.115, 6.20, 6);
    shaft.translate(0, 3.50, 0);
    parts.push({ geo: shaft, color: ALUM });

    const hatch = new THREE.BoxGeometry(0.09, 0.28, 0.03);
    hatch.translate(0, 0.92, -0.108);
    parts.push({ geo: hatch, color: ALUM_DARK });

    const arm = createCurveTube(
      [
        [0, 6.48, 0.0],
        [0, 6.84, 0.28],
        [0, 7.06, 0.84],
        [0, 7.12, 1.48],
        [0, 7.08, 1.82],
      ],
      0.042,
      8,
      5,
    );
    parts.push({ geo: arm, color: ALUM });

    const headBody = new THREE.BoxGeometry(0.32, 0.11, 0.68);
    headBody.translate(0, 7.10, 2.08);
    parts.push({ geo: headBody, color: HOUSING });

    const headCrown = new THREE.CylinderGeometry(0.11, 0.18, 0.10, 6);
    headCrown.scale(0.95, 1.0, 2.1);
    headCrown.translate(0, 7.16, 2.10);
    parts.push({ geo: headCrown, color: ALUM });

    const bezel = new THREE.BoxGeometry(0.29, 0.035, 0.56);
    bezel.translate(0, 7.04, 2.12);
    parts.push({ geo: bezel, color: HEAT_SINK });

    return mergeColoredParts(parts, 0.55, 0.36);
  }

  private createCobraGlowGeometry(): THREE.BufferGeometry {
    const lens = new THREE.SphereGeometry(0.16, 6, 4, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    lens.scale(0.82, 0.42, 1.55);
    lens.translate(0, 7.03, 2.12);
    return lens;
  }

  /**
   * Historic Old Montréal cast-iron acorn lamp post (lampadaire du Vieux-Montréal).
   */
  private createAcornLampGeometry(): THREE.BufferGeometry {
    const IRON = 0x1a2024;
    const IRON_TRIM = 0x2c353a;
    const BRONZE = 0x5d4c35;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const plinth = new THREE.CylinderGeometry(0.21, 0.25, 0.24, 8);
    plinth.translate(0, 0.12, 0);
    parts.push({ geo: plinth, color: IRON });

    const bellBase = createLatheProfile(
      [
        [0.21, 0.24],
        [0.19, 0.34],
        [0.145, 0.56],
        [0.155, 0.62],
        [0.12, 0.72],
        [0.095, 0.96],
        [0.118, 1.01],
        [0.088, 1.08],
      ],
      8,
    );
    parts.push({ geo: bellBase, color: IRON });

    const shaft = new THREE.CylinderGeometry(0.052, 0.082, 2.72, 8);
    shaft.translate(0, 2.42, 0);
    parts.push({ geo: shaft, color: IRON });

    const capital = createLatheProfile(
      [
        [0.056, 3.74],
        [0.082, 3.80],
        [0.062, 3.87],
        [0.088, 3.94],
        [0.145, 4.02],
        [0.125, 4.05],
      ],
      8,
    );
    parts.push({ geo: capital, color: IRON_TRIM });

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const rib = createCurveTube(
        [
          [Math.cos(a) * 0.06, 3.84, Math.sin(a) * 0.06],
          [Math.cos(a) * 0.14, 3.92, Math.sin(a) * 0.14],
          [Math.cos(a) * 0.15, 4.04, Math.sin(a) * 0.15],
        ],
        0.011,
        4,
        3,
      );
      parts.push({ geo: rib, color: BRONZE });
    }

    const cap = createLatheProfile(
      [
        [0.195, 4.54],
        [0.175, 4.60],
        [0.10, 4.67],
        [0.032, 4.73],
        [0.042, 4.77],
        [0.018, 4.84],
        [0.001, 4.92],
      ],
      8,
    );
    parts.push({ geo: cap, color: IRON_TRIM });

    return mergeColoredParts(parts, 0.5, 0.36);
  }

  private createAcornGlowGeometry(): THREE.BufferGeometry {
    return createLatheProfile(
      [
        [0.095, 4.03],
        [0.148, 4.10],
        [0.188, 4.24],
        [0.192, 4.38],
        [0.172, 4.50],
        [0.145, 4.55],
      ],
      8,
    );
  }

  /**
   * Authentic Agence de mobilité durable (Stationnement de Montréal) solar parking pay-station
   * ("borne de paiement") — dark slate aluminum monolith, signature teal/lime header band,
   * pale keypad/LCD bezel, receipt slot, and tilted rooftop solar cap.
   */
  private createPayStationGeometry(): THREE.BufferGeometry {
    const SLATE = 0x262e38;
    const DARK_BASE = 0x1a2027;
    const ALUMINUM = 0x8d97a2;
    const TEAL = 0x008b8b;
    const LIME = 0x7cb518;
    const SCREEN = 0xc9dce6;
    const SOLAR = 0x14263b;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const plinth = new THREE.BoxGeometry(0.42, 0.09, 0.34);
    plinth.translate(0, 0.045, 0);
    parts.push({ geo: plinth, color: DARK_BASE });

    const body = new THREE.BoxGeometry(0.34, 1.38, 0.26);
    body.translate(0, 0.78, 0);
    parts.push({ geo: body, color: SLATE });

    const sideRib = new THREE.BoxGeometry(0.365, 1.24, 0.08);
    sideRib.translate(0, 0.80, -0.02);
    parts.push({ geo: sideRib, color: ALUMINUM });

    // Agence de mobilité durable teal + lime header band on top front
    const tealBand = new THREE.BoxGeometry(0.35, 0.22, 0.27);
    tealBand.translate(0, 1.38, 0);
    parts.push({ geo: tealBand, color: TEAL });

    const limeStripe = new THREE.BoxGeometry(0.356, 0.045, 0.276);
    limeStripe.translate(0, 1.25, 0);
    parts.push({ geo: limeStripe, color: LIME });

    // Recessed pale LCD display + stainless keypad face facing +Z (sidewalk user)
    const panel = new THREE.BoxGeometry(0.24, 0.42, 0.032);
    panel.translate(0, 1.00, 0.125);
    parts.push({ geo: panel, color: ALUMINUM });

    const screen = new THREE.BoxGeometry(0.18, 0.11, 0.022);
    screen.translate(0, 1.12, 0.136);
    parts.push({ geo: screen, color: SCREEN });

    const slot = new THREE.BoxGeometry(0.12, 0.06, 0.028);
    slot.translate(0, 0.66, 0.126);
    parts.push({ geo: slot, color: DARK_BASE });

    // Tilted photovoltaic solar cap + stub cellular antenna
    const cap = new THREE.BoxGeometry(0.38, 0.075, 0.34);
    cap.rotateX(0.22);
    cap.translate(0, 1.56, 0.01);
    parts.push({ geo: cap, color: DARK_BASE });

    const solar = new THREE.BoxGeometry(0.32, 0.018, 0.28);
    solar.rotateX(0.22);
    solar.translate(0, 1.605, 0.015);
    parts.push({ geo: solar, color: SOLAR });

    const antenna = new THREE.CylinderGeometry(0.012, 0.016, 0.18, 5);
    antenna.translate(0.10, 1.68, -0.08);
    parts.push({ geo: antenna, color: DARK_BASE });

    return mergeColoredParts(parts, 0.35, 0.34);
  }

  /**
   * Heritage cast-iron Montréal street bollard (borne d'amarrage / potelet Vieux-Montréal)
   * with fluted octagonal base skirt, twin collar rings, tapered shaft, and domed finial.
   */
  private createBollardGeometry(): THREE.BufferGeometry {
    const IRON = 0x1f252c;
    const IRON_TRIM = 0x353e48;
    const BRONZE = 0x735b3c;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const profile = createLatheProfile(
      [
        [0.14, 0.0],
        [0.14, 0.06],
        [0.115, 0.09],
        [0.105, 0.20],
        [0.12, 0.225],
        [0.095, 0.25],
        [0.082, 0.64],
        [0.102, 0.665],
        [0.08, 0.69],
        [0.092, 0.78],
        [0.088, 0.84],
        [0.056, 0.895],
        [0.02, 0.92],
        [0.001, 0.928],
      ],
      8,
    );
    parts.push({ geo: profile, color: IRON });

    const ring = new THREE.TorusGeometry(0.092, 0.012, 4, 8);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, 0.72, 0);
    parts.push({ geo: ring, color: BRONZE });

    const baseCap = new THREE.CylinderGeometry(0.112, 0.132, 0.05, 8);
    baseCap.translate(0, 0.025, 0);
    parts.push({ geo: baseCap, color: IRON_TRIM });

    return mergeColoredParts(parts, 0.36, 0.42);
  }

  /**
   * Sidewalk cedar & granite planter box with sculpted multi-lobe evergreen/deciduous shrub clusters
   * (zero alpha-cutout overdraw, 1 draw call per chunk).
   */
  private createPlanterBoxGeometry(): THREE.BufferGeometry {
    const GRANITE = 0x8b8e90;
    const GRANITE_DARK = 0x676b6f;
    const CEDAR_A = 0xa86f3e;
    const CEDAR_B = 0x8f5b31;
    const IRON = 0x22272f;
    const SOIL = 0x3b2a1e;
    const SHRUB_DARK = 0x2b4e27;
    const SHRUB_MID = 0x3e6b32;
    const SHRUB_LIGHT = 0x58863d;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    // Grounded granite curb base
    const base = new THREE.BoxGeometry(1.44, 0.16, 0.62);
    base.translate(0, 0.08, 0);
    parts.push({ geo: base, color: GRANITE_DARK });

    // Horizontal warm cedar slat body
    for (let s = 0; s < 3; s++) {
      const slat = new THREE.BoxGeometry(1.38, 0.13, 0.56);
      slat.translate(0, 0.23 + s * 0.145, 0);
      parts.push({ geo: slat, color: s % 2 === 0 ? CEDAR_A : CEDAR_B });
    }

    // Dressed granite top coping rim
    const rim = new THREE.BoxGeometry(1.46, 0.055, 0.64);
    rim.translate(0, 0.625, 0);
    parts.push({ geo: rim, color: GRANITE });

    // Dark iron corner straps
    for (const sx of [-0.69, 0.69]) {
      for (const sz of [-0.28, 0.28]) {
        const strap = new THREE.BoxGeometry(0.04, 0.48, 0.04);
        strap.translate(sx, 0.39, sz);
        parts.push({ geo: strap, color: IRON });
      }
    }

    // Rich mulch soil bed
    const soil = new THREE.BoxGeometry(1.30, 0.04, 0.48);
    soil.translate(0, 0.645, 0);
    parts.push({ geo: soil, color: SOIL });

    // Multi-lobe organic shrub clusters baked with sunlit gradient tones
    const lobes: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
      [-0.42, 0.84, 0.02, 0.26, 0.24, 0.22, SHRUB_DARK],
      [-0.22, 0.90, -0.05, 0.22, 0.26, 0.20, SHRUB_MID],
      [0.02, 0.95, 0.03, 0.28, 0.30, 0.23, SHRUB_MID],
      [0.14, 1.05, -0.03, 0.19, 0.20, 0.18, SHRUB_LIGHT],
      [0.34, 0.86, 0.02, 0.25, 0.25, 0.21, SHRUB_DARK],
      [0.46, 0.82, -0.04, 0.20, 0.20, 0.19, SHRUB_LIGHT],
      [-0.36, 0.96, 0.04, 0.17, 0.18, 0.16, SHRUB_LIGHT],
    ];
    for (const [lx, ly, lz, sx, sy, sz, col] of lobes) {
      const lobe = new THREE.DodecahedronGeometry(1, 0);
      lobe.scale(sx, sy, sz);
      lobe.translate(lx, ly, lz);
      parts.push({ geo: lobe, color: col });
    }

    return mergeColoredParts(parts, 0.18, 0.30);
  }

  /**
   * Sculpted STM glass bus shelter (abribus) dark-grey anodized aluminum frame (3.6m × 2.58m × 1.56m).
   */
  private createBusShelterFrameGeometry(): THREE.BufferGeometry {
    const CHARCOAL = 0x252b34;
    const DARK_ALU = 0x1b2027;
    const BRUSHED_ALU = 0x9aa4af;
    const WOOD_A = 0xa06a3d;
    const WOOD_B = 0x87552e;
    const STM_BLUE = 0x009ee0;
    const parts: { geo: THREE.BufferGeometry; color: number }[] = [];

    const postPositions: ReadonlyArray<readonly [number, number]> = [
      [-1.72, -0.72],
      [1.72, -0.72],
      [-1.72, 0.56],
      [1.72, 0.56],
      [0, -0.72],
    ];
    for (const [cx, cz] of postPositions) {
      const col = new THREE.BoxGeometry(0.088, 2.52, 0.088);
      col.translate(cx, 1.26, cz);
      parts.push({ geo: col, color: CHARCOAL });

      const boot = new THREE.BoxGeometry(0.16, 0.06, 0.16);
      boot.translate(cx, 0.03, cz);
      parts.push({ geo: boot, color: DARK_ALU });
    }

    const rearTop = new THREE.BoxGeometry(3.52, 0.095, 0.092);
    rearTop.translate(0, 2.48, -0.72);
    parts.push({ geo: rearTop, color: CHARCOAL });

    const rearBot = new THREE.BoxGeometry(3.52, 0.07, 0.08);
    rearBot.translate(0, 0.16, -0.72);
    parts.push({ geo: rearBot, color: CHARCOAL });

    for (const sx of [-1.72, 1.72]) {
      const sideTop = new THREE.BoxGeometry(0.088, 0.095, 1.38);
      sideTop.translate(sx, 2.48, -0.08);
      parts.push({ geo: sideTop, color: CHARCOAL });

      const sideBot = new THREE.BoxGeometry(0.08, 0.07, 1.38);
      sideBot.translate(sx, 0.16, -0.08);
      parts.push({ geo: sideBot, color: CHARCOAL });
    }

    for (const cy of [0.56, 1.98]) {
      for (const cx of [-1.66, -0.06, 0.06, 1.66]) {
        const clamp = new THREE.BoxGeometry(0.065, 0.055, 0.048);
        clamp.translate(cx, cy, -0.72);
        parts.push({ geo: clamp, color: BRUSHED_ALU });
      }
      for (const cz of [-0.66, 0.50]) {
        const sClamp = new THREE.BoxGeometry(0.048, 0.055, 0.065);
        sClamp.translate(1.72, cy, cz);
        parts.push({ geo: sClamp, color: BRUSHED_ALU });
      }
    }

    // Open perimeter aluminum canopy frame surrounding roof glass skylights
    const frontBeam = new THREE.BoxGeometry(3.76, 0.11, 0.14);
    frontBeam.translate(0, 2.57, 0.84);
    parts.push({ geo: frontBeam, color: DARK_ALU });

    const backBeam = new THREE.BoxGeometry(3.76, 0.11, 0.14);
    backBeam.translate(0, 2.57, -0.78);
    parts.push({ geo: backBeam, color: DARK_ALU });

    for (const sx of [-1.81, 1.81]) {
      const sideBeam = new THREE.BoxGeometry(0.14, 0.11, 1.74);
      sideBeam.translate(sx, 2.57, 0.03);
      parts.push({ geo: sideBeam, color: DARK_ALU });
    }

    for (const rx of [-0.88, 0.0, 0.88]) {
      const rafter = new THREE.BoxGeometry(0.065, 0.085, 1.62);
      rafter.translate(rx, 2.57, 0.03);
      parts.push({ geo: rafter, color: CHARCOAL });
    }

    const fascia = new THREE.BoxGeometry(3.78, 0.042, 0.032);
    fascia.translate(0, 2.57, 0.92);
    parts.push({ geo: fascia, color: STM_BLUE });

    const lightBar = new THREE.BoxGeometry(2.65, 0.035, 0.13);
    lightBar.translate(0.18, 2.52, -0.22);
    parts.push({ geo: lightBar, color: BRUSHED_ALU });

    const adBox = new THREE.BoxGeometry(0.15, 1.94, 1.24);
    adBox.translate(-1.72, 1.29, -0.08);
    parts.push({ geo: adBox, color: DARK_ALU });

    const adTrimTop = new THREE.BoxGeometry(0.17, 0.04, 1.28);
    adTrimTop.translate(-1.72, 2.27, -0.08);
    parts.push({ geo: adTrimTop, color: BRUSHED_ALU });

    for (const bx of [-0.86, 0.0, 0.86]) {
      const leg = new THREE.BoxGeometry(0.06, 0.44, 0.36);
      leg.translate(bx, 0.22, -0.35);
      parts.push({ geo: leg, color: CHARCOAL });

      const arm = new THREE.BoxGeometry(0.042, 0.036, 0.36);
      arm.translate(bx, 0.60, -0.35);
      parts.push({ geo: arm, color: BRUSHED_ALU });
    }
    for (let s = 0; s < 3; s++) {
      const slat = new THREE.BoxGeometry(2.14, 0.042, 0.11);
      slat.translate(0.05, 0.46, -0.47 + s * 0.125);
      parts.push({ geo: slat, color: s % 2 === 0 ? WOOD_A : WOOD_B });
    }
    const backRail = new THREE.BoxGeometry(2.14, 0.12, 0.035);
    backRail.translate(0.05, 0.72, -0.57);
    parts.push({ geo: backRail, color: WOOD_B });

    const poleBoot = new THREE.CylinderGeometry(0.085, 0.10, 0.08, 8);
    poleBoot.translate(2.16, 0.04, 0.44);
    parts.push({ geo: poleBoot, color: DARK_ALU });

    const pole = new THREE.CylinderGeometry(0.042, 0.048, 3.12, 8);
    pole.translate(2.16, 1.58, 0.44);
    parts.push({ geo: pole, color: CHARCOAL });

    const schedTube = new THREE.CylinderGeometry(0.068, 0.068, 0.44, 8);
    schedTube.translate(2.16, 1.46, 0.44);
    parts.push({ geo: schedTube, color: BRUSHED_ALU });

    for (const cy of [1.24, 1.68, 2.46, 3.04]) {
      const clamp = new THREE.CylinderGeometry(0.056, 0.056, 0.036, 8);
      clamp.translate(2.16, cy, 0.44);
      parts.push({ geo: clamp, color: STM_BLUE });
    }

    return mergeColoredParts(parts, 0.35, 0.34);
  }

  private createBusShelterGlassGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const backL = new THREE.BoxGeometry(1.62, 2.24, 0.022);
    backL.translate(-0.86, 1.32, -0.72);
    parts.push(backL);

    const backR = new THREE.BoxGeometry(1.62, 2.24, 0.022);
    backR.translate(0.86, 1.32, -0.72);
    parts.push(backR);

    const right = new THREE.BoxGeometry(0.022, 2.24, 1.22);
    right.translate(1.72, 1.32, -0.08);
    parts.push(right);

    const roofGlass = new THREE.BoxGeometry(3.48, 0.022, 1.48);
    roofGlass.translate(0, 2.605, 0.03);
    parts.push(roofGlass);

    return mergePlainGeometries(parts);
  }

  private createBusShelterLightGeometry(): THREE.BufferGeometry {
    const strip = new THREE.BoxGeometry(2.54, 0.024, 0.085);
    strip.translate(0.18, 2.495, -0.22);
    return strip;
  }

  private createBusShelterAdTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // LEFT HALF (0..512): STM Montréal Route Map & Schedules (faces inside shelter)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 768);

    ctx.fillStyle = '#005792';
    ctx.fillRect(0, 0, 512, 86);
    ctx.fillStyle = '#009ee0';
    ctx.fillRect(0, 76, 512, 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 34px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('STM · RÉSEAU', 24, 54);
    ctx.font = '700 22px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('MONTRÉAL', 488, 52);

    ctx.fillStyle = '#edf3f7';
    ctx.fillRect(20, 104, 472, 404);

    ctx.strokeStyle = '#93c5e6';
    ctx.lineWidth = 42;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(20, 475);
    ctx.quadraticCurveTo(240, 445, 492, 365);
    ctx.stroke();

    ctx.fillStyle = '#b5d9a8';
    ctx.beginPath();
    ctx.ellipse(195, 250, 68, 44, -0.35, 0, Math.PI * 2);
    ctx.fill();

    const drawLine = (pts: ReadonlyArray<readonly [number, number]>, color: string, lw = 9) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    };
    drawLine([[64, 415], [175, 360], [285, 315], [360, 275], [462, 185]], '#009e49', 10);
    drawLine([[120, 140], [180, 200], [260, 250], [340, 310], [265, 375], [140, 445]], '#f08122', 10);
    drawLine([[92, 232], [208, 178], [348, 138]], '#0088d6', 8);
    drawLine([[340, 310], [418, 395], [462, 445]], '#eab308', 9);

    const stations: ReadonlyArray<readonly [number, number, string]> = [
      [252, 328, 'McGill'],
      [340, 310, 'Berri-UQAM'],
      [180, 200, 'Mont-Royal'],
      [140, 445, 'Lionel-Groulx'],
    ];
    ctx.font = '700 15px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'left';
    for (const [sx, sy, label] of stations) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillText(label, sx + 12, sy + 5);
    }

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(198, 272, 128, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Vous êtes ici', 262, 291);

    const routes: ReadonlyArray<readonly [string, string, string]> = [
      ['24', 'SHERBROOKE', '5 · 12 · 19 min'],
      ['55', 'BOUL. ST-LAURENT', '3 · 10 · 18 min'],
      ['80', 'AV. DU PARC', '4 · 11 · 17 min'],
      ['97', 'AV. DU MONT-ROYAL', '6 · 14 · 22 min'],
    ];
    for (let i = 0; i < routes.length; i++) {
      const [num, name, freq] = routes[i];
      const ry = 528 + i * 54;
      ctx.fillStyle = i % 2 === 0 ? '#e2eef7' : '#f1f5f9';
      ctx.fillRect(20, ry, 472, 46);
      ctx.fillStyle = '#0066b3';
      ctx.fillRect(24, ry + 5, 62, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 24px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(num, 55, ry + 31);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 18px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(name, 98, ry + 29);
      ctx.fillStyle = '#0369a1';
      ctx.font = '700 16px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(freq, 482, ry + 29);
    }

    // RIGHT HALF (512..1024): Outward Montréal Culture Poster
    const ox = 512;
    const grad = ctx.createLinearGradient(ox, 0, ox, 768);
    grad.addColorStop(0, '#0c2340');
    grad.addColorStop(0.55, '#164572');
    grad.addColorStop(1, '#09192b');
    ctx.fillStyle = grad;
    ctx.fillRect(ox, 0, 512, 768);

    ctx.fillStyle = '#f8f2e6';
    ctx.fillRect(ox + 28, 28, 456, 488);

    ctx.fillStyle = '#009ee0';
    ctx.fillRect(ox + 28, 28, 456, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 50px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MONTRÉAL', ox + 256, 100);

    ctx.fillStyle = '#f58220';
    ctx.beginPath();
    ctx.arc(ox + 256, 300, 104, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#009e49';
    ctx.beginPath();
    ctx.arc(ox + 324, 368, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#005792';
    ctx.beginPath();
    ctx.moveTo(ox + 28, 516);
    ctx.lineTo(ox + 185, 340);
    ctx.lineTo(ox + 340, 445);
    ctx.lineTo(ox + 484, 375);
    ctx.lineTo(ox + 484, 516);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 38px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('QUARTIER DES', ox + 256, 588);
    ctx.fillText('SPECTACLES', ox + 256, 636);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 24px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('BONJOUR · stm.info · 24/7', ox + 256, 704);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createBusShelterAdGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    pushBladeQuads(
      pos,
      norm,
      uv,
      idx,
      -1.72,
      1.29,
      -0.08,
      Math.PI * 0.5,
      1.14,
      1.78,
      0.0,
      0.0,
      0.5,
      1.0,
      0.082,
      { u0: 0.5, v0: 0.0, u1: 1.0, v1: 1.0 },
    );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  private createStmStopSignTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 768);

    ctx.fillStyle = '#009ee0';
    ctx.fillRect(0, 0, 512, 260);
    ctx.fillStyle = '#005792';
    ctx.fillRect(0, 210, 512, 58);

    ctx.strokeStyle = '#005792';
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, 494, 750);

    // Authentic single-deck Montréal Nova Bus front pictogram
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(166, 36, 180, 122, 20);
    ctx.fill();
    ctx.fillStyle = '#009ee0';
    ctx.beginPath();
    ctx.roundRect(184, 54, 144, 52, 8);
    ctx.fill();
    ctx.fillStyle = '#005792';
    ctx.beginPath();
    ctx.arc(198, 132, 11, 0, Math.PI * 2);
    ctx.arc(314, 132, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(186, 158, 28, 22);
    ctx.fillRect(298, 158, 28, 22);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STM · MONTRÉAL', 256, 254);

    ctx.fillStyle = '#0b1e36';
    ctx.font = '800 84px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('24 · 55', 256, 392);
    ctx.fillText('80 · 97', 256, 492);

    ctx.fillStyle = '#009ee0';
    ctx.beginPath();
    ctx.roundRect(116, 534, 280, 62, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 36px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('150 · 747', 256, 577);

    ctx.fillStyle = '#005792';
    ctx.fillRect(36, 634, 440, 88);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('ARRÊT · 52341', 256, 691);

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
    pushBladeQuads(pos, norm, uv, idx, 2.16, 2.75, 0.44, Math.PI * 0.5, 0.40, 0.60, 0, 0, 1, 1, 0.018);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  private createChunkBladeAtlas(labels: string[]): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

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

      ctx.fillStyle = '#0f5c3a';
      ctx.fillRect(sx, sy, slotW, slotH);

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(sx + 2.5, sy + 2.5, slotW - 5, slotH - 5);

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
        const groundY = this.terrain.getHeight(px, pz);
        if (
          !isInOldPortWater(px, pz, groundY) &&
          !isInsideCollider(px, pz, colliders, 0.5) &&
          !isInsideAnyRoadCorridor(px, pz, roadGrid, 1.15) &&
          !isOnRoadMedian(px, pz, roadGrid)
        ) {
          poleX = px;
          poleZ = pz;
          foundPole = true;
          break;
        }
      }
      if (!foundPole) continue;

      const hasSignalized = cell.segs.some((seg) => seg.kind <= 1);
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
        if (Math.hypot(c.poleX - ex.poleX, c.poleZ - ex.poleZ) < 42) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) chosen.push(c);
    }

    return chosen;
  }

  /**
   * Populate street signs, ARRÊT stop signs, red/silver fire hydrants, benches,
   * brushed-steel trash/recycling bins, U-shaped bike racks, cobrahead/acorn lamp posts,
   * and STM glass bus shelters evenly across the entire loaded chunk.
   */
  addChunkFurniture(
    chunkKey: string,
    roads: StreetFurnitureRoadInput[],
    colliders?: BuildingCollider[],
  ): void {
    if (this.chunks.has(chunkKey)) {
      this.removeChunkFurniture(chunkKey);
    }
    if (!roads || roads.length === 0) return;

    const group = new THREE.Group();
    const disposables: { dispose: () => void }[] = [];
    const dummy = new THREE.Object3D();
    const roadGrid = buildRoadClearanceGrid(roads);

    // --- 1. Deduplicated intersections: Poles + Green Blades + ARRÊT (suppressed at signalized!) ---
    const corners = this.extractCorners(roads, roadGrid, colliders);
    if (corners.length > 0) {
      const poleInst = new THREE.InstancedMesh(this.poleGeo, this.poleMat, corners.length);
      const tmpPoleCol = new THREE.Color();
      const bladeLabels: string[] = [];
      const bPos: number[] = [];
      const bNorm: number[] = [];
      const bUv: number[] = [];
      const bIdx: number[] = [];
      const arretMatrices: THREE.Matrix4[] = [];

      for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        const py = this.terrain.getHeight(c.poleX, c.poleZ) + SIDEWALK_Y_OFFSET;

        const pHash = Math.sin(c.poleX * 12.9898 + c.poleZ * 78.233) * 43758.5453;
        const pRand = pHash - Math.floor(pHash);
        dummy.position.set(c.poleX, py, c.poleZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.98 + pRand * 0.04, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);
        const pLum = 0.88 + pRand * 0.18;
        tmpPoleCol.setRGB(pLum, pLum * 1.0, pLum * (0.98 + pRand * 0.04));
        poleInst.setColorAt(i, tmpPoleCol);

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

        // Iconic red octagonal Québec ARRÊT stop sign on its own strictly plumb galvanized post
        // (unsignalized residential intersections ONLY, offset cleanly on the sidewalk corner clear of asphalt)
        if (c.hasMinor && !c.hasSignalized) {
          const approach = c.a.kind === 2 ? c.a : c.b;
          const cross = approach === c.a ? c.b : c.a;
          const outSign = (c.poleX - c.x) * approach.ux + (c.poleZ - c.z) * approach.uz >= 0 ? 1 : -1;
          const faceX = approach.ux * outSign;
          const faceZ = approach.uz * outSign;
          const crossSign = (c.poleX - c.x) * cross.ux + (c.poleZ - c.z) * cross.uz >= 0 ? 1 : -1;

          const postOffsets: ReadonlyArray<readonly [number, number]> = [
            [c.poleX + faceX * 1.15, c.poleZ + faceZ * 1.15],
            [c.poleX + faceX * 0.80, c.poleZ + faceZ * 0.80],
            [c.poleX + cross.ux * crossSign * 1.15, c.poleZ + cross.uz * crossSign * 1.15],
            [c.poleX + cross.ux * crossSign * 0.80, c.poleZ + cross.uz * crossSign * 0.80],
          ];

          for (let k = 0; k < postOffsets.length; k++) {
            const [sx, sz] = postOffsets[k];
            const syGround = this.terrain.getHeight(sx, sz);
            if (
              !isInOldPortWater(sx, sz, syGround) &&
              !isInsideCollider(sx, sz, colliders, 0.45) &&
              !isInsideAnyRoadCorridor(sx, sz, roadGrid, 1.10) &&
              !isOnRoadMedian(sx, sz, roadGrid)
            ) {
              dummy.position.set(sx, syGround + SIDEWALK_Y_OFFSET, sz);
              // Strictly plumb (rotation.x = 0, rotation.z = 0; pure yaw facing oncoming traffic)
              dummy.rotation.set(0, Math.atan2(faceX, faceZ), 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              arretMatrices.push(dummy.matrix.clone());
              break;
            }
          }
        }
      }

      poleInst.instanceMatrix.needsUpdate = true;
      if (poleInst.instanceColor) poleInst.instanceColor.needsUpdate = true;
      poleInst.computeBoundingSphere();
      group.add(poleInst);
      disposables.push(poleInst);

      if (bIdx.length > 0 && bladeLabels.length > 0) {
        const bladeAtlas = this.createChunkBladeAtlas(bladeLabels);
        const bladeMat = new THREE.MeshStandardMaterial({
          color: bladeAtlas ? 0xffffff : 0x0f5c3a,
          map: bladeAtlas,
          roughness: 0.34,
          metalness: 0.12,
          side: THREE.FrontSide,
        });
        const bladeGeo = new THREE.BufferGeometry();
        bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
        bladeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
        bladeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
        bladeGeo.setIndex(bIdx);
        bladeGeo.computeBoundingSphere();

        group.add(new THREE.Mesh(bladeGeo, bladeMat));
        if (bladeAtlas) disposables.push(bladeAtlas);
        disposables.push(bladeMat, bladeGeo);
      }

      if (arretMatrices.length > 0) {
        const arretHwInst = new THREE.InstancedMesh(
          this.arretHardwareGeo,
          this.arretHardwareMat,
          arretMatrices.length,
        );
        const arretFaceInst = new THREE.InstancedMesh(
          this.arretGeo,
          this.arretMat,
          arretMatrices.length,
        );
        for (let i = 0; i < arretMatrices.length; i++) {
          arretHwInst.setMatrixAt(i, arretMatrices[i]);
          arretFaceInst.setMatrixAt(i, arretMatrices[i]);
        }
        arretHwInst.instanceMatrix.needsUpdate = true;
        arretFaceInst.instanceMatrix.needsUpdate = true;
        arretHwInst.computeBoundingSphere();
        arretFaceInst.computeBoundingSphere();
        group.add(arretHwInst);
        group.add(arretFaceInst);
        disposables.push(arretHwInst, arretFaceInst);
      }
    }

    // --- 2. Curbside props distributed evenly across ALL segments & long avenues ---
    interface PropPlacement {
      x: number;
      z: number;
      rotY: number;
      tiltX?: number;
      tiltZ?: number;
      scaleXZ?: number;
      scaleY?: number;
      color?: number;
      capColor?: number;
    }

    const hydrantPlacements: PropPlacement[] = [];
    const benchPlacements: PropPlacement[] = [];
    const binPlacements: PropPlacement[] = [];
    const bikeRackPlacements: PropPlacement[] = [];
    const cobraLampPlacements: PropPlacement[] = [];
    const acornLampPlacements: PropPlacement[] = [];
    const shelterPlacements: PropPlacement[] = [];
    const payStationPlacements: PropPlacement[] = [];
    const bollardPlacements: PropPlacement[] = [];
    const planterPlacements: PropPlacement[] = [];
    const chunkBusStops: BusStopEntry[] = [];

    const tooCloseToCorner = (x: number, z: number, minDist: number): boolean => {
      for (let i = 0; i < corners.length; i++) {
        if (Math.hypot(x - corners[i].poleX, z - corners[i].poleZ) < minDist) return true;
      }
      return false;
    };

    const tooCloseToShelter = (x: number, z: number, minDist: number): boolean => {
      for (let i = 0; i < shelterPlacements.length; i++) {
        if (Math.hypot(x - shelterPlacements[i].x, z - shelterPlacements[i].z) < minDist) return true;
      }
      return false;
    };

    const isSafeSidewalkSpot = (
      x: number,
      z: number,
      roadClearM: number,
      bldgMarginM: number,
    ): boolean => {
      const groundY = this.terrain.getHeight(x, z);
      if (isInOldPortWater(x, z, groundY)) return false;
      if (isInsideCollider(x, z, colliders, bldgMarginM)) return false;
      if (isInsideAnyRoadCorridor(x, z, roadGrid, roadClearM)) return false;
      if (isOnRoadMedian(x, z, roadGrid)) return false;
      return true;
    };

    const shelterFootprintClear = (bx: number, bz: number, rotY: number): boolean => {
      if (!isSafeSidewalkSpot(bx, bz, 1.5, 1.2)) return false;
      const sinR = Math.sin(rotY);
      const cosR = Math.cos(rotY);
      const samplePts: ReadonlyArray<[number, number]> = [
        [-1.85, 0.92],
        [1.85, 0.92],
        [-1.85, -0.82],
        [1.85, -0.82],
        [2.16, 0.44],
      ];
      for (let p = 0; p < samplePts.length; p++) {
        const [lx, lz] = samplePts[p];
        const wx = bx + lx * cosR + lz * sinR;
        const wz = bz - lx * sinR + lz * cosR;
        const wy = this.terrain.getHeight(wx, wz);
        if (isInOldPortWater(wx, wz, wy)) return false;
        if (isInsideAnyRoadCorridor(wx, wz, roadGrid, 0.92)) return false;
        if (isInsideCollider(wx, wz, colliders, 0.6)) return false;
        if (isOnRoadMedian(wx, wz, roadGrid)) return false;
      }
      return true;
    };

    let rng = hashSeed(chunkKey);
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    const microLean = (amp: number) => (nextRand() - 0.5) * 2 * amp;

    // Deterministic shuffled order prioritizing arterials/collectors so props spread evenly across entire 600m chunk
    const orderedIndices: number[] = [];
    for (let i = 0; i < roads.length; i++) {
      if (roads[i].kind >= 1 && roads[i].kind <= 3) orderedIndices.push(i);
    }
    orderedIndices.sort((ia, ib) => {
      const ka = roads[ia].kind;
      const kb = roads[ib].kind;
      if (ka !== kb) return ka - kb;
      const ha = ((ia * 2654435761) ^ rng) >>> 0;
      const hb = ((ib * 2654435761) ^ rng) >>> 0;
      return ha - hb;
    });

    // Pass A: Place STM bus shelters along arterials/collectors (including multiple stops on long avenues)
    for (let oi = 0; oi < orderedIndices.length && shelterPlacements.length < MAX_BUS_SHELTERS_PER_CHUNK; oi++) {
      const i = orderedIndices[oi];
      const r = roads[i];
      if (r.kind !== 1 && r.kind !== 2) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 24) continue;

      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const widthM = r.widthM ?? defaultRoadWidth(r.kind);

      // Right-hand side for the segment's travel direction (ux, uz) — preserves BusStopIndex contract!
      const sSide: 1 = 1;
      const sLat = (widthM * 0.5 + 2.22) * sSide;
      const sRotY = Math.atan2(-nx * sSide, -nz * sSide);
      const stopsOnSeg = Math.max(1, Math.min(3, Math.floor(len / 85)));

      for (let k = 0; k < stopsOnSeg && shelterPlacements.length < MAX_BUS_SHELTERS_PER_CHUNK; k++) {
        const st = (k + 0.35 + nextRand() * 0.30) / stopsOnSeg;
        const sx = r.x1 + dx * st + nx * sLat;
        const sz = r.z1 + dz * st + nz * sLat;
        if (isOldMontrealCobbles(sx, sz)) continue;
        if (
          !tooCloseToCorner(sx, sz, 12) &&
          shelterFootprintClear(sx, sz, sRotY) &&
          shelterPlacements.every((s) => Math.hypot(sx - s.x, sz - s.z) >= BUS_SHELTER_MIN_SPACING_M)
        ) {
          shelterPlacements.push({ x: sx, z: sz, rotY: sRotY });
          chunkBusStops.push({
            x: sx,
            z: sz,
            dirX: ux,
            dirZ: uz,
            segId: k === 0 ? `${chunkKey}:${i}` : `${chunkKey}:${i}:${k}`,
            side: sSide,
          });
        }
      }
    }

    // Pass B: Populate lamps, hydrants, bins, benches, bike racks, pay-stations, bollards & planters
    const HYDRANT_CAP_PALETTE = [0xe4e8ec, 0xe4e8ec, 0xf2bf24, 0xf2bf24, 0xd42c24, 0xe36b1c] as const;

    // Corner heritage cast-iron bollards in Old Montreal & downtown pedestrian intersections
    for (let ci = 0; ci < corners.length && bollardPlacements.length < MAX_BOLLARDS_PER_CHUNK; ci++) {
      const c = corners[ci];
      const inOld = isOldMontrealCobbles(c.poleX, c.poleZ);
      if (!inOld && !isCommercialSidewalkSpot(c.poleX, c.poleZ, c.a.name)) continue;
      const outA = (c.poleX - c.x) * c.a.ux + (c.poleZ - c.z) * c.a.uz >= 0 ? 1 : -1;
      const outB = (c.poleX - c.x) * c.b.ux + (c.poleZ - c.z) * c.b.uz >= 0 ? 1 : -1;
      const pairCount = inOld ? 3 : 2;
      for (let bi = 0; bi < pairCount && bollardPlacements.length < MAX_BOLLARDS_PER_CHUNK; bi++) {
        const useA = bi % 2 === 0;
        const step = 1.65 + Math.floor(bi / 2) * 1.75;
        const bx = c.poleX + (useA ? c.a.ux * outA : c.b.ux * outB) * step;
        const bz = c.poleZ + (useA ? c.a.uz * outA : c.b.uz * outB) * step;
        if (
          isSafeSidewalkSpot(bx, bz, inOld ? 0.72 : 0.85, 0.35) &&
          bollardPlacements.every((p) => Math.hypot(bx - p.x, bz - p.z) > 1.35)
        ) {
          bollardPlacements.push({
            x: bx,
            z: bz,
            rotY: nextRand() * Math.PI * 2,
            tiltX: microLean(0.012),
            tiltZ: microLean(0.012),
            scaleXZ: 0.96 + nextRand() * 0.08,
            scaleY: 0.95 + nextRand() * 0.10,
          });
        }
      }
    }

    for (let oi = 0; oi < orderedIndices.length; oi++) {
      const totalLamps = cobraLampPlacements.length + acornLampPlacements.length;
      if (
        hydrantPlacements.length >= MAX_HYDRANTS_PER_CHUNK &&
        benchPlacements.length >= MAX_BENCHES_PER_CHUNK &&
        binPlacements.length >= MAX_BINS_PER_CHUNK &&
        bikeRackPlacements.length >= MAX_BIKE_RACKS_PER_CHUNK &&
        payStationPlacements.length >= MAX_PAY_STATIONS_PER_CHUNK &&
        bollardPlacements.length >= MAX_BOLLARDS_PER_CHUNK &&
        planterPlacements.length >= MAX_PLANTERS_PER_CHUNK &&
        totalLamps >= MAX_LAMPS_PER_CHUNK
      ) {
        break;
      }

      const i = orderedIndices[oi];
      const r = roads[i];
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 14) continue;

      const mx = (r.x1 + r.x2) * 0.5;
      const mz = (r.z1 + r.z2) * 0.5;
      const inOldMtl = isOldMontrealCobbles(mx, mz);
      const isCommercial = isCommercialSidewalkSpot(mx, mz, r.name || '');
      const isPlanterAve = isPlanterAvenueSpot(mx, mz, r.name || '');
      // Allow kind 3 pedestrian/cobble streets in Old Montreal; otherwise stick to kind 1-2
      if (r.kind > 2 && !inOldMtl) continue;

      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const widthM = r.widthM ?? defaultRoadWidth(r.kind);
      const baseSide = nextRand() < 0.5 ? 1 : -1;

      // Sub-sample long avenues every ~34m so 300m-600m streets are richly lined, not empty!
      const stations = Math.max(1, Math.min(8, Math.floor(len / 34)));
      const curbClear = inOldMtl ? 0.78 : 0.92;
      const bldgClear = inOldMtl ? 0.35 : 0.50;

      for (let stIdx = 0; stIdx < stations; stIdx++) {
        const segT0 = (stIdx + 0.15) / stations;
        const segT1 = (stIdx + 0.85) / stations;
        const side = stIdx % 2 === 0 ? baseSide : -baseSide;

        // 1. Cobrahead & Historic Old Montréal Acorn Lamp Posts (facing toward the roadway)
        if (cobraLampPlacements.length + acornLampPlacements.length < MAX_LAMPS_PER_CHUNK) {
          const lt = segT0 + nextRand() * (segT1 - segT0);
          const lLat = (widthM * 0.5 + (inOldMtl ? 1.02 : 1.15)) * side;
          const lx = r.x1 + dx * lt + nx * lLat;
          const lz = r.z1 + dz * lt + nz * lLat;
          const isOld = isOldMontrealCobbles(lx, lz);
          const minLampGap = isOld ? 15 : 24;
          const farEnough =
            cobraLampPlacements.every((l) => Math.hypot(lx - l.x, lz - l.z) > minLampGap) &&
            acornLampPlacements.every((l) => Math.hypot(lx - l.x, lz - l.z) > minLampGap);
          if (
            farEnough &&
            !tooCloseToCorner(lx, lz, 8) &&
            !tooCloseToShelter(lx, lz, 5.2) &&
            isSafeSidewalkSpot(lx, lz, curbClear, bldgClear)
          ) {
            const placement: PropPlacement = {
              x: lx,
              z: lz,
              rotY: Math.atan2(-nx * side, -nz * side) + microLean(0.018),
              tiltX: microLean(0.006),
              tiltZ: microLean(0.006),
              scaleXZ: 0.97 + nextRand() * 0.06,
              scaleY: 0.96 + nextRand() * 0.08,
            };
            if (isOld) acornLampPlacements.push(placement);
            else cobraLampPlacements.push(placement);
          }
        }

        // 2. Classic Montréal Red Fire Hydrants with authentic red/silver/yellow/orange caps near curb edge
        if (hydrantPlacements.length < MAX_HYDRANTS_PER_CHUNK && nextRand() < 0.54) {
          const ht = segT0 + nextRand() * (segT1 - segT0);
          const hLat = (widthM * 0.5 + 0.96) * side;
          const hx = r.x1 + dx * ht + nx * hLat;
          const hz = r.z1 + dz * ht + nz * hLat;
          if (
            !tooCloseToCorner(hx, hz, 7) &&
            !tooCloseToShelter(hx, hz, 4.5) &&
            isSafeSidewalkSpot(hx, hz, 0.80, 0.40) &&
            hydrantPlacements.every((h) => Math.hypot(hx - h.x, hz - h.z) > 28)
          ) {
            hydrantPlacements.push({
              x: hx,
              z: hz,
              rotY: Math.atan2(-nx * side, -nz * side) + microLean(0.05),
              tiltX: microLean(0.009),
              tiltZ: microLean(0.009),
              scaleXZ: 0.96 + nextRand() * 0.08,
              scaleY: 0.96 + nextRand() * 0.09,
              capColor: HYDRANT_CAP_PALETTE[Math.floor(nextRand() * HYDRANT_CAP_PALETTE.length)],
            });
          }
        }

        // 3. Brushed-Steel Montréal Trash & Recycling Bins
        if (binPlacements.length < MAX_BINS_PER_CHUNK && nextRand() < 0.60) {
          const bt = segT0 + nextRand() * (segT1 - segT0);
          const bSide = -side;
          const bLat = (widthM * 0.5 + (inOldMtl ? 1.10 : 1.26)) * bSide;
          const tx = r.x1 + dx * bt + nx * bLat;
          const tz = r.z1 + dz * bt + nz * bLat;
          if (
            !tooCloseToCorner(tx, tz, 5.5) &&
            !tooCloseToShelter(tx, tz, 3.6) &&
            isSafeSidewalkSpot(tx, tz, curbClear, bldgClear) &&
            binPlacements.every((b) => Math.hypot(tx - b.x, tz - b.z) > 24) &&
            hydrantPlacements.every((h) => Math.hypot(tx - h.x, tz - h.z) > 3.2)
          ) {
            binPlacements.push({
              x: tx,
              z: tz,
              rotY: Math.atan2(-nx * bSide, -nz * bSide) + microLean(0.06),
              tiltX: microLean(0.011),
              tiltZ: microLean(0.011),
              scaleXZ: 0.96 + nextRand() * 0.08,
              scaleY: 0.96 + nextRand() * 0.08,
            });
          }
        }

        // 4. Contoured Montréal Wooden-Slat Sidewalk Benches
        if (benchPlacements.length < MAX_BENCHES_PER_CHUNK && nextRand() < 0.48) {
          const bt = segT0 + nextRand() * (segT1 - segT0);
          const bLat = (widthM * 0.5 + (inOldMtl ? 1.65 : 2.02)) * -side;
          const bx = r.x1 + dx * bt + nx * bLat;
          const bz = r.z1 + dz * bt + nz * bLat;
          if (
            !tooCloseToCorner(bx, bz, 8.5) &&
            !tooCloseToShelter(bx, bz, 5.5) &&
            isSafeSidewalkSpot(bx, bz, 1.05, 0.62) &&
            benchPlacements.every((b) => Math.hypot(bx - b.x, bz - b.z) > 30)
          ) {
            benchPlacements.push({
              x: bx,
              z: bz,
              rotY: Math.atan2(nx * side, nz * side) + microLean(0.03),
              scaleXZ: 0.96 + nextRand() * 0.08,
              scaleY: 0.97 + nextRand() * 0.06,
            });
          }
        }

        // 5. U-Shaped Montréal Bike Racks (arceaux à vélo)
        if (bikeRackPlacements.length < MAX_BIKE_RACKS_PER_CHUNK && nextRand() < 0.50) {
          const rt = segT0 + nextRand() * (segT1 - segT0);
          const rLat = (widthM * 0.5 + (inOldMtl ? 1.18 : 1.38)) * side;
          const rx = r.x1 + dx * rt + nx * rLat;
          const rz = r.z1 + dz * rt + nz * rLat;
          if (
            !tooCloseToCorner(rx, rz, 8.0) &&
            !tooCloseToShelter(rx, rz, 5.2) &&
            isSafeSidewalkSpot(rx, rz, 0.95, 0.58) &&
            bikeRackPlacements.every((b) => Math.hypot(rx - b.x, rz - b.z) > 28) &&
            hydrantPlacements.every((h) => Math.hypot(rx - h.x, rz - h.z) > 3.6)
          ) {
            bikeRackPlacements.push({
              x: rx,
              z: rz,
              rotY: Math.atan2(-nx * side, -nz * side) + microLean(0.035),
              tiltX: microLean(0.006),
              tiltZ: microLean(0.006),
              scaleXZ: 0.96 + nextRand() * 0.08,
              scaleY: 0.96 + nextRand() * 0.08,
            });
          }
        }

        // 6. Agence de mobilité durable parking pay-stations ("borne de paiement")
        if (
          payStationPlacements.length < MAX_PAY_STATIONS_PER_CHUNK &&
          isCommercial &&
          r.kind <= 2 &&
          nextRand() < 0.42
        ) {
          const pt = segT0 + nextRand() * (segT1 - segT0);
          const pLat = (widthM * 0.5 + 1.18) * side;
          const px = r.x1 + dx * pt + nx * pLat;
          const pz = r.z1 + dz * pt + nz * pLat;
          if (
            !tooCloseToCorner(px, pz, 8.5) &&
            !tooCloseToShelter(px, pz, 5.0) &&
            isSafeSidewalkSpot(px, pz, curbClear, bldgClear) &&
            payStationPlacements.every((p) => Math.hypot(px - p.x, pz - p.z) > 36) &&
            hydrantPlacements.every((h) => Math.hypot(px - h.x, pz - h.z) > 3.8) &&
            binPlacements.every((b) => Math.hypot(px - b.x, pz - b.z) > 3.0)
          ) {
            payStationPlacements.push({
              x: px,
              z: pz,
              rotY: Math.atan2(nx * side, nz * side) + microLean(0.025),
              tiltX: microLean(0.006),
              tiltZ: microLean(0.006),
              scaleXZ: 0.98 + nextRand() * 0.04,
              scaleY: 0.98 + nextRand() * 0.04,
            });
          }
        }

        // 7. Heritage Cast-Iron Street Bollards along Old Montréal & narrow pedestrian curbs
        if (
          bollardPlacements.length < MAX_BOLLARDS_PER_CHUNK &&
          inOldMtl &&
          nextRand() < 0.62
        ) {
          const bt = segT0 + nextRand() * (segT1 - segT0);
          const bLat = (widthM * 0.5 + 0.88) * side;
          const bx = r.x1 + dx * bt + nx * bLat;
          const bz = r.z1 + dz * bt + nz * bLat;
          if (
            !tooCloseToCorner(bx, bz, 4.5) &&
            !tooCloseToShelter(bx, bz, 4.2) &&
            isSafeSidewalkSpot(bx, bz, 0.72, 0.35) &&
            bollardPlacements.every((p) => Math.hypot(bx - p.x, bz - p.z) > 10)
          ) {
            bollardPlacements.push({
              x: bx,
              z: bz,
              rotY: nextRand() * Math.PI * 2,
              tiltX: microLean(0.012),
              tiltZ: microLean(0.012),
              scaleXZ: 0.95 + nextRand() * 0.10,
              scaleY: 0.95 + nextRand() * 0.10,
            });
          }
        }

        // 8. Sidewalk Cedar/Granite Planter Boxes with Shrubs along commercial avenues
        if (
          planterPlacements.length < MAX_PLANTERS_PER_CHUNK &&
          (isPlanterAve || (isCommercial && r.kind === 1 && nextRand() < 0.25)) &&
          nextRand() < 0.68
        ) {
          const plt = segT0 + nextRand() * (segT1 - segT0);
          const plSide = -side;
          const plLat = (widthM * 0.5 + (inOldMtl ? 1.48 : 1.72)) * plSide;
          const plx = r.x1 + dx * plt + nx * plLat;
          const plz = r.z1 + dz * plt + nz * plLat;
          if (
            !tooCloseToCorner(plx, plz, 9.0) &&
            !tooCloseToShelter(plx, plz, 5.8) &&
            isSafeSidewalkSpot(plx, plz, 1.02, 0.62) &&
            planterPlacements.every((p) => Math.hypot(plx - p.x, plz - p.z) > 18) &&
            benchPlacements.every((b) => Math.hypot(plx - b.x, plz - b.z) > 3.2) &&
            hydrantPlacements.every((h) => Math.hypot(plx - h.x, plz - h.z) > 3.6)
          ) {
            planterPlacements.push({
              x: plx,
              z: plz,
              rotY: Math.atan2(-uz, ux) + microLean(0.06),
              scaleXZ: 0.92 + nextRand() * 0.16,
              scaleY: 0.90 + nextRand() * 0.20,
            });
          }
        }
      }
    }

    const tmpColor = new THREE.Color();
    const addInstanced = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      list: PropPlacement[],
      castShadow = false,
      nightSyncHook = false,
      colorFn?: (i: number, p: PropPlacement, out: THREE.Color) => void,
    ): THREE.InstancedMesh | null => {
      if (list.length === 0) return null;
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + SIDEWALK_Y_OFFSET, p.z);
        dummy.rotation.set(p.tiltX ?? 0, p.rotY, p.tiltZ ?? 0);
        const sxz = p.scaleXZ ?? 1;
        const sy = p.scaleY ?? 1;
        dummy.scale.set(sxz, sy, sxz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        if (colorFn) {
          colorFn(i, p, tmpColor);
          inst.setColorAt(i, tmpColor);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = castShadow;
      inst.receiveShadow = castShadow;
      if (nightSyncHook) {
        inst.onBeforeRender = (_r, scene) => this.syncNightMaterials(scene);
      }
      group.add(inst);
      disposables.push(inst);
      return inst;
    };

    const detRand = (x: number, z: number, salt: number): number => {
      const h = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
      return h - Math.floor(h);
    };

    if (hydrantPlacements.length > 0) {
      addInstanced(this.hydrantBodyGeo, this.hydrantBodyMat, hydrantPlacements, false, false, (i, p, c) => {
        const t = detRand(p.x, p.z, i + 1);
        c.setRGB(0.90 + t * 0.16, 0.84 + t * 0.16, 0.82 + t * 0.14);
      });
      addInstanced(this.hydrantCapGeo, this.hydrantCapMat, hydrantPlacements, false, false, (_i, p, c) => {
        c.setHex(p.capColor ?? 0xe4e8ec);
      });
    }
    addInstanced(this.benchGeo, this.benchMat, benchPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 2);
      // Sun-bleached vs oiled cedar tone variation
      c.setRGB(0.86 + t * 0.20, 0.84 + t * 0.18, 0.78 + t * 0.18);
    });
    addInstanced(this.binGeo, this.binMat, binPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 3);
      const lum = 0.86 + t * 0.17;
      c.setRGB(lum * 0.99, lum, lum * (1.01 - t * 0.03));
    });
    addInstanced(this.bikeRackGeo, this.bikeRackMat, bikeRackPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 4);
      const lum = 0.84 + t * 0.22;
      c.setRGB(lum, lum * 0.99, lum * 1.02);
    });

    if (cobraLampPlacements.length > 0) {
      addInstanced(this.cobraLampGeo, this.cobraLampMat, cobraLampPlacements, false, false, (i, p, c) => {
        const t = detRand(p.x, p.z, i + 5);
        const lum = 0.88 + t * 0.16;
        c.setRGB(lum, lum * 1.0, lum * 1.02);
      });
      addInstanced(this.cobraGlowGeo, this.cobraGlowMat, cobraLampPlacements, false, true);
    }

    if (acornLampPlacements.length > 0) {
      addInstanced(this.acornLampGeo, this.acornLampMat, acornLampPlacements, false, false, (i, p, c) => {
        const t = detRand(p.x, p.z, i + 6);
        c.setRGB(0.86 + t * 0.18, 0.88 + t * 0.16, 0.86 + t * 0.14);
      });
      addInstanced(this.acornGlowGeo, this.acornGlowMat, acornLampPlacements, false, true);
    }

    addInstanced(this.payStationGeo, this.payStationMat, payStationPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 7);
      const lum = 0.90 + t * 0.14;
      c.setRGB(lum, lum, lum * 1.02);
    });
    addInstanced(this.bollardGeo, this.bollardMat, bollardPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 8);
      c.setRGB(0.84 + t * 0.20, 0.82 + t * 0.18, 0.80 + t * 0.16);
    });
    addInstanced(this.planterGeo, this.planterMat, planterPlacements, false, false, (i, p, c) => {
      const t = detRand(p.x, p.z, i + 9);
      c.setRGB(0.86 + t * 0.20, 0.88 + t * 0.18, 0.82 + t * 0.16);
    });

    if (shelterPlacements.length > 0) {
      addInstanced(this.shelterFrameGeo, this.shelterFrameMat, shelterPlacements, true);
      addInstanced(this.shelterGlassGeo, this.shelterGlassMat, shelterPlacements, false);
      addInstanced(this.shelterLightGeo, this.shelterLightMat, shelterPlacements, false, true);
      addInstanced(this.shelterAdGeo, this.shelterAdMat, shelterPlacements, false);
      addInstanced(this.shelterSignGeo, this.shelterSignMat, shelterPlacements, false);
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
    this.arretHardwareGeo.dispose();
    this.arretHardwareMat.dispose();
    this.arretGeo.dispose();
    this.arretTex?.dispose();
    this.arretMat.dispose();
    this.hydrantBodyGeo.dispose();
    this.hydrantBodyMat.dispose();
    this.hydrantCapGeo.dispose();
    this.hydrantCapMat.dispose();
    this.benchGeo.dispose();
    this.benchMat.dispose();
    this.binGeo.dispose();
    this.binMat.dispose();
    this.bikeRackGeo.dispose();
    this.bikeRackMat.dispose();
    this.cobraLampGeo.dispose();
    this.cobraLampMat.dispose();
    this.cobraGlowGeo.dispose();
    this.cobraGlowMat.dispose();
    this.acornLampGeo.dispose();
    this.acornLampMat.dispose();
    this.acornGlowGeo.dispose();
    this.acornGlowMat.dispose();
    this.payStationGeo.dispose();
    this.payStationMat.dispose();
    this.bollardGeo.dispose();
    this.bollardMat.dispose();
    this.planterGeo.dispose();
    this.planterMat.dispose();
    this.shelterFrameGeo.dispose();
    this.shelterFrameMat.dispose();
    this.shelterGlassGeo.dispose();
    this.shelterGlassMat.dispose();
    this.shelterLightGeo.dispose();
    this.shelterLightMat.dispose();
    this.shelterAdGeo.dispose();
    this.shelterAdTex?.dispose();
    this.shelterAdMat.dispose();
    this.shelterSignGeo.dispose();
    this.shelterSignTex?.dispose();
    this.shelterSignMat.dispose();
  }
}
