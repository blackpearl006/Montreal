import * as THREE from 'three';
import {
  buildLachineCanalStations,
  ECLUSE_SAINT_GABRIEL,
  evaluateArchedBridgeLocalDeckY,
  LACHINE_CANAL_BRIDGES,
  LACHINE_CANAL_CTRL,
  projectPointOntoCanalArcLength,
  sampleLachineCanalCopingY,
  sampleLachineCanalNearest,
  type CanalBridgeSpec,
  type LachineCanalStation,
} from './lachineCanal';
import type { TerrainSampler } from './terrain';
import { createCalibratedPbrDiffTexture, loadPbrMaps } from './textures';

export { LACHINE_CANAL_CTRL, sampleLachineCanalCopingY };

export interface PotholeSpot {
  id: string;
  x: number;
  z: number;
  radius: number;
  cooldownUntil: number;
}

/**
 * Merge multiple BufferGeometries into a single non-indexed geometry (pos + normal + optional uv).
 * Disposes every input geometry after copying so callers never leak transient buffers.
 */
function mergeGeometries(parts: THREE.BufferGeometry[], includeUv = false): THREE.BufferGeometry {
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

  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    if (uv) {
      const u = g.attributes.uv as THREE.BufferAttribute | undefined;
      if (u) {
        uv.set(u.array as Float32Array, offset * 2);
      }
    }
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Generate uniform local/world-scale box-projected UVs from vertex positions & normals
 * so merged masonry geometries receive unstretched real-world PBR stone/slate tiling.
 */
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

/**
 * Merge multiple BufferGeometries with per-part solid vertex colors into a single draw call.
 * Disposes every input geometry after copying so callers never leak transient buffers.
 */
function mergeColoredGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; color: number | THREE.Color }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    prepared.push({
      g,
      c: part.color instanceof THREE.Color ? part.color : new THREE.Color(part.color),
    });
    if (g !== part.geo) part.geo.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const { g, c } of prepared) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    for (let i = 0; i < p.count; i++) {
      const idx = (offset + i) * 3;
      col[idx] = c.r;
      col[idx + 1] = c.g;
      col[idx + 2] = c.b;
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

interface BannerLine {
  text: string;
  font: string;
  color: string;
  glow?: string;
  y: number;
}

/**
 * Render a crisp high-contrast glowing marquee/neon banner CanvasTexture.
 */
function createBannerTexture(
  lines: BannerLine[],
  opts: {
    width?: number;
    height?: number;
    bgTop: string;
    bgBottom: string;
    borderColor?: string;
    accentStripe?: string;
  },
): THREE.CanvasTexture {
  const w = opts.width ?? 512;
  const h = opts.height ?? 144;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, opts.bgTop);
  grad.addColorStop(1, opts.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (opts.accentStripe) {
    ctx.fillStyle = opts.accentStripe;
    ctx.fillRect(0, 0, w, 7);
    ctx.fillRect(0, h - 7, w, 7);
  }

  if (opts.borderColor) {
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const line of lines) {
    ctx.font = line.font;
    if (line.glow) {
      ctx.shadowColor = line.glow;
      ctx.shadowBlur = 18;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, w * 0.5, line.y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Render a glowing circular clock dial texture (for Atwater Market & St. Patrick's).
 */
function createClockFaceTexture(artDeco: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(c, c, 12, c, c, c - 6);
  grad.addColorStop(0, '#fff9e6');
  grad.addColorStop(0.78, '#f5e4bc');
  grad.addColorStop(1, '#cbb384');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, c - 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = artDeco ? '#2d6352' : '#2d3138';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(c, c, c - 10, 0, Math.PI * 2);
  ctx.stroke();

  // 12 hour markers
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 3 === 0;
    const r0 = isMajor ? c - 44 : c - 34;
    const r1 = c - 18;
    ctx.strokeStyle = artDeco ? '#1e3f35' : '#24272d';
    ctx.lineWidth = isMajor ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Classic 10:10 clock hands
  ctx.strokeStyle = '#1b1f24';
  ctx.lineCap = 'round';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c - 44, c - 26);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + 58, c - 36);
  ctx.stroke();

  ctx.fillStyle = '#c9973b';
  ctx.beginPath();
  ctx.arc(c, c, 8, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Render a glowing neo-Gothic stained-glass rose window CanvasTexture.
 */
function createRoseWindowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const bg = ctx.createRadialGradient(c, c, 6, c, c, c - 8);
  bg.addColorStop(0, '#ffe899');
  bg.addColorStop(0.35, '#e86f2c');
  bg.addColorStop(0.68, '#2b55c7');
  bg.addColorStop(1, '#1d2d6b');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(c, c, c - 8, 0, Math.PI * 2);
  ctx.fill();

  // 12 stained-glass petals
  const palette = ['#ffb732', '#e84158', '#3395ff', '#f5d469', '#8a4fff', '#2dc7a6'];
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 0.82) / 12) * Math.PI * 2;
    ctx.fillStyle = palette[i % palette.length];
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c - 20, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // Dark Gothic stone tracery spokes & concentric rings
  ctx.strokeStyle = '#1f232b';
  ctx.lineWidth = 6;
  for (const r of [c - 10, c * 0.62, c * 0.28]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * (c - 10), c + Math.sin(a) * (c - 10));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Tileable procedural water ripple normal/bump texture for shimmering Lachine Canal water.
 */
function createWaterRippleTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Subtle overlapping directional canal ripple bands
  for (let y = 0; y < size; y += 6) {
    const phase = (y / size) * Math.PI * 6;
    const v = Math.round(128 + Math.sin(phase) * 34);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 4);
  }
  for (let i = 0; i < 90; i++) {
    const rx = ((i * 73) % size);
    const ry = ((i * 41) % size);
    const rw = 18 + (i % 24);
    const rh = 3 + (i % 4);
    const bright = i % 2 === 0 ? 185 : 75;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.35)`;
    ctx.fillRect(rx, ry, rw, rh);
    if (rx + rw > size) ctx.fillRect(rx - size, ry, rw, rh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 52);
  return tex;
}

interface CanalBoatState {
  mesh: THREE.InstancedMesh;
  topMesh: THREE.InstancedMesh;
  index: number;
  x: number;
  baseY: number;
  z: number;
  yaw: number;
  phase: number;
  bobAmp: number;
}

/**
 * Build a rectangular beam connecting two 3D points (p0 -> p1) with specified cross-section.
 */
function makeBeam(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  width: number,
  depth: number,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(width, Math.max(0.01, len), depth);
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Build a sloped rectangular roadway segment from world/local point p0 to p1.
 */
function makeDeckSpan(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  width: number,
  thickness: number,
): THREE.BufferGeometry {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const len = Math.hypot(dx, dy, dz);
  const geo = new THREE.BoxGeometry(len, thickness, width);
  const yaw = -Math.atan2(dz, dx);
  const horiz = Math.hypot(dx, dz);
  const pitch = Math.atan2(dy, Math.max(0.001, horiz));
  const euler = new THREE.Euler(0, yaw, pitch, 'YXZ');
  const mid = new THREE.Vector3(
    (p0.x + p1.x) * 0.5,
    (p0.y + p1.y) * 0.5 - thickness * 0.5,
    (p0.z + p1.z) * 0.5,
  );
  const mat = new THREE.Matrix4().compose(
    mid,
    new THREE.Quaternion().setFromEuler(euler),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Unmistakable sculpted Montreal skyline icons at their true GPS coordinates
 * plus playful street-level Montreal potholes ("nids-de-poule") you can bunny-hop over!
 */
export class MontrealLandmarks {
  readonly root = new THREE.Group();
  readonly potholeGroup = new THREE.Group();
  private realMontreal = false;
  private readonly terrain: TerrainSampler;
  private readonly pvmBeaconGroup = new THREE.Group();
  private readonly pvmBeamHolder = new THREE.Group();
  private pvmHubMat!: THREE.MeshStandardMaterial;
  private readonly pvmBeamMat: THREE.MeshBasicMaterial;
  private readonly crossMat: THREE.MeshStandardMaterial;
  private readonly fiveRosesMat: THREE.MeshBasicMaterial;
  private readonly oratoryLanternMat: THREE.MeshStandardMaterial;
  private readonly oratoryHillMat: THREE.MeshStandardMaterial;
  private readonly canalParkMat: THREE.MeshStandardMaterial;
  private readonly bridgeLedMat: THREE.MeshBasicMaterial;
  private biosphereGlowMat: THREE.MeshStandardMaterial | null = null;
  private habitatWinMat: THREE.MeshStandardMaterial | null = null;
  private readonly canalWaterMat: THREE.MeshPhysicalMaterial;
  private readonly canalWaterRippleTex: THREE.CanvasTexture;
  private readonly warmLanternMat: THREE.MeshStandardMaterial;
  private readonly stainedGlassMat: THREE.MeshStandardMaterial;
  private readonly notreDamePortalMat: THREE.MeshStandardMaterial;
  private readonly clockGlowMat: THREE.MeshStandardMaterial;
  private readonly palaisGlassMat: THREE.MeshStandardMaterial;
  private readonly festivalAccentMatA: THREE.MeshStandardMaterial;
  private readonly festivalAccentMatB: THREE.MeshStandardMaterial;
  private readonly marqueeMats: THREE.MeshBasicMaterial[] = [];
  private readonly twilightGlowMats: Array<{
    mat: THREE.MeshStandardMaterial;
    base: number;
    boost: number;
  }> = [];
  private readonly canalBoats: CanalBoatState[] = [];
  private readonly boatInstMeshes: THREE.InstancedMesh[] = [];
  private readonly boatDummy = new THREE.Object3D();
  private readonly potholes: PotholeSpot[] = [];
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly stonePbrTargets: Array<{ mat: THREE.MeshStandardMaterial; normalScale: number }> = [];
  private readonly slatePbrTargets: THREE.MeshStandardMaterial[] = [];
  private landmarksDisposed = false;
  private currentSnowFactor = 0;
  private elapsed = 0;

  private static readonly ORATORY_HILL_GREEN = new THREE.Color(0x7c9b6b);
  private static readonly ORATORY_HILL_SNOW = new THREE.Color(0xeef3f7);
  private static readonly CANAL_PARK_GREEN = new THREE.Color(0x66a35e);
  private static readonly CANAL_PARK_SNOW = new THREE.Color(0xebf1f6);
  private static readonly CANAL_WATER_DAY = new THREE.Color(0x14709e);
  private static readonly CANAL_WATER_NIGHT = new THREE.Color(0x0d3049);
  private static readonly CANAL_WATER_EMISSIVE_DAY = new THREE.Color(0x0d5478);
  private static readonly CANAL_WATER_EMISSIVE_NIGHT = new THREE.Color(0x104062);
  private static readonly TMP_COLOR = new THREE.Color();

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;

    this.pvmBeamMat = new THREE.MeshBasicMaterial({
      color: 0xf8fbff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.crossMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3cc,
      emissiveIntensity: 0.95,
      roughness: 0.25,
    });

    this.fiveRosesMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.FrontSide,
      transparent: true,
      alphaTest: 0.05,
      toneMapped: false,
    });

    this.oratoryLanternMat = new THREE.MeshStandardMaterial({
      color: 0xf6eedb,
      emissive: 0xffdf9e,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    this.oratoryHillMat = new THREE.MeshStandardMaterial({
      color: 0x7c9b6b,
      roughness: 0.94,
      metalness: 0.0,
    });

    this.canalParkMat = new THREE.MeshStandardMaterial({
      color: 0x66a35e,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: false,
    });

    this.bridgeLedMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      fog: false,
      toneMapped: false,
    });

    this.canalWaterRippleTex = createWaterRippleTexture();
    this.canalWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x14709e,
      emissive: 0x0d5478,
      emissiveIntensity: 0.34,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.32,
      clearcoatRoughness: 0.22,
      ior: 1.333,
      reflectivity: 0.55,
      envMapIntensity: 0.65,
      bumpMap: this.canalWaterRippleTex,
      bumpScale: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.warmLanternMat = new THREE.MeshStandardMaterial({
      color: 0xfff2cc,
      emissive: 0xffbe55,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });

    this.stainedGlassMat = new THREE.MeshStandardMaterial({
      color: 0xf4c977,
      emissive: 0xff9f38,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.1,
    });

    this.notreDamePortalMat = new THREE.MeshStandardMaterial({
      color: 0x2b5ce0,
      emissive: 0x3b7bff,
      emissiveIntensity: 0.32,
      roughness: 0.28,
    });

    this.clockGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: 0xffdf9a,
      emissiveIntensity: 0.32,
      roughness: 0.3,
    });

    this.palaisGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0xffffff,
      emissiveIntensity: 0.22,
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.3,
    });

    this.festivalAccentMatA = new THREE.MeshStandardMaterial({
      color: 0xff3ea5,
      emissive: 0xff3ea5,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });

    this.festivalAccentMatB = new THREE.MeshStandardMaterial({
      color: 0x24d8ff,
      emissive: 0x24d8ff,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });

    this.potholeGroup.visible = false; // Default Gentle Montreal: zero potholes visible
    this.root.add(this.potholeGroup);

    this.buildMountRoyalCross();
    this.buildMountRoyalChaletAndBelvedere();
    this.buildPlaceVilleMarieBeacon();
    this.buildBiosphere();
    this.buildHabitat67();
    this.buildFarineFiveRoses();
    this.buildSaintJosephOratory();
    this.buildJacquesCartierBridge();
    this.buildLachineCanal();
    this.buildMontrealChurches();
    this.buildSkylineCrowns();
    this.buildConferenceHubs();
    this.buildNightlifeDistricts();
    this.buildMontrealPotholes();
    this.attachProgressivePbrMaps();
  }

  /**
   * Non-blocking progressive Poly Haven PBR upgrade for landmark park turf,
   * Lachine Canal greystone retaining walls, Marché Bonsecours, Notre-Dame,
   * church masonry, and Saint Joseph's Oratory.
   */
  private attachProgressivePbrMaps(): void {
    // 1. Lachine Canal park banks (world-space 14m UVs baked on bankGeo -> repeat 1x1)
    this.disposables.push(
      loadPbrMaps('grass', {
        repeatX: 1,
        repeatY: 1,
        onDiffLoad: (tex) => {
          if (this.landmarksDisposed || !tex.image) return;
          const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
            repeatX: 1,
            repeatY: 1,
            targetMean: 0.90,
            contrast: 0.85,
            chromaKeep: 0.24,
            greenBias: 6,
          });
          if (turf) {
            this.disposables.push(turf);
            this.canalParkMat.map = turf;
          } else {
            this.canalParkMat.map = tex;
          }
          this.canalParkMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.canalParkMat.normalMap = tex;
          const t = Math.max(0, Math.min(1, this.currentSnowFactor * 0.85));
          const ns = 0.58 * (1 - t * 0.62);
          this.canalParkMat.normalScale.set(ns, ns);
          this.canalParkMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.canalParkMat.roughnessMap = tex;
          this.canalParkMat.roughness = 1.0;
          this.canalParkMat.envMapIntensity = 0.28;
          this.canalParkMat.needsUpdate = true;
        },
      }),
    );

    // 2. Saint Joseph's Oratory hillside skirt (CylinderGeometry UVs -> repeat 48x14)
    this.disposables.push(
      loadPbrMaps('grass', {
        repeatX: 48,
        repeatY: 14,
        onDiffLoad: (tex) => {
          if (this.landmarksDisposed || !tex.image) return;
          const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
            repeatX: 48,
            repeatY: 14,
            targetMean: 0.88,
            contrast: 0.80,
            chromaKeep: 0.22,
            greenBias: 5,
          });
          if (turf) {
            this.disposables.push(turf);
            this.oratoryHillMat.map = turf;
          } else {
            this.oratoryHillMat.map = tex;
          }
          this.oratoryHillMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.oratoryHillMat.normalMap = tex;
          const t = Math.max(0, Math.min(1, this.currentSnowFactor * 0.85));
          const ns = 0.54 * (1 - t * 0.62);
          this.oratoryHillMat.normalScale.set(ns, ns);
          this.oratoryHillMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.oratoryHillMat.roughnessMap = tex;
          this.oratoryHillMat.roughness = 1.0;
          this.oratoryHillMat.envMapIntensity = 0.28;
          this.oratoryHillMat.needsUpdate = true;
        },
      }),
    );

    // 3. Shared Montreal dressed greystone & limestone masonry across Canal walls, Churches, Marché Bonsecours & Oratory
    if (this.stonePbrTargets.length > 0) {
      this.disposables.push(
        loadPbrMaps('stone', {
          repeatX: 1,
          repeatY: 1,
          onDiffLoad: (tex) => {
            if (this.landmarksDisposed || !tex.image) return;
            const stoneTex = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
              repeatX: 1,
              repeatY: 1,
              targetMean: 0.85,
              contrast: 0.95,
              chromaKeep: 0.30,
            });
            const finalTex = stoneTex ?? tex;
            if (stoneTex) this.disposables.push(stoneTex);
            for (const target of this.stonePbrTargets) {
              target.mat.map = finalTex;
              target.mat.needsUpdate = true;
            }
          },
          onNorLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const target of this.stonePbrTargets) {
              target.mat.normalMap = tex;
              target.mat.normalScale.set(target.normalScale, target.normalScale);
              target.mat.needsUpdate = true;
            }
          },
          onRoughLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const target of this.stonePbrTargets) {
              target.mat.roughnessMap = tex;
              target.mat.roughness = 1.0;
              target.mat.envMapIntensity = 0.38;
              target.mat.needsUpdate = true;
            }
          },
        }),
      );
    }

    // 4. Shared church slate roofs (normal + roughness only, preserving crisp dark slate tint)
    if (this.slatePbrTargets.length > 0) {
      this.disposables.push(
        loadPbrMaps('roof_slate', {
          loadDiff: false,
          repeatX: 1,
          repeatY: 1,
          onNorLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const mat of this.slatePbrTargets) {
              mat.normalMap = tex;
              mat.normalScale.set(0.45, 0.45);
              mat.needsUpdate = true;
            }
          },
          onRoughLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const mat of this.slatePbrTargets) {
              mat.roughnessMap = tex;
              mat.roughness = 0.95;
              mat.envMapIntensity = 0.42;
              mat.needsUpdate = true;
            }
          },
        }),
      );
    }
  }

  /**
   * 1. Illuminated Mount Royal Cross at the real summit (45.5089, -73.5878 -> -1544.8, -433.4, 209.6m)
   * Framed straight down Avenue McGill College!
   */
  private buildMountRoyalCross(): void {
    const cx = -1544.8;
    const cz = -433.4;
    const cy = this.terrain.getHeight(cx, cz);

    const grp = new THREE.Group();
    grp.position.set(cx, cy, cz);
    grp.rotation.y = 1.04;

    const mastGeo = new THREE.BoxGeometry(2.8, 38, 2.8);
    const armGeo = new THREE.BoxGeometry(15.5, 2.8, 2.8);
    const mast = new THREE.Mesh(mastGeo, this.crossMat);
    mast.position.y = 19;
    const arm = new THREE.Mesh(armGeo, this.crossMat);
    arm.position.y = 29;
    grp.add(mast, arm);

    // Subtle warm beacon halo sprite visible down Avenue McGill College
    if (typeof document !== 'undefined') {
      const haloCanvas = document.createElement('canvas');
      haloCanvas.width = 64;
      haloCanvas.height = 64;
      const hctx = haloCanvas.getContext('2d')!;
      const grad = hctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255, 248, 220, 0.85)');
      grad.addColorStop(0.45, 'rgba(255, 238, 185, 0.28)');
      grad.addColorStop(1, 'rgba(255, 238, 185, 0)');
      hctx.fillStyle = grad;
      hctx.fillRect(0, 0, 64, 64);
      const haloTex = new THREE.CanvasTexture(haloCanvas);
      const haloMat = new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(0, 29, 0);
      halo.scale.set(42, 42, 1);
      grp.add(halo);
      this.disposables.push(haloTex, haloMat);
    }

    this.disposables.push(mastGeo, armGeo);
    this.root.add(grp);
  }

  /**
   * 1b. Grand Beaux-Arts Chalet du Mont-Royal & Belvédère Kondiaronk overlook balustrade
   * Facing SE directly across downtown Montreal & Place Ville Marie's 188 m cruciform tower!
   */
  private buildMountRoyalChaletAndBelvedere(): void {
    const chaletX = -1540.9;
    const chaletZ = 150.0;
    const chaletY = this.terrain.getHeight(chaletX, chaletZ);

    const lookX = -1458.9;
    const lookZ = 188.9;
    const lookY = this.terrain.getHeight(lookX, lookZ);
    const viewYaw = Math.atan2(lookX - chaletX, lookZ - chaletZ); // ~1.128 rad facing SE

    // Dressed Montreal limestone & arched Beaux-Arts mullion window texture
    let facadeTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 192;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#d3cbbd';
        ctx.fillRect(0, 0, 512, 192);
        // Subtle ashlar stone joints
        ctx.strokeStyle = 'rgba(110, 102, 88, 0.25)';
        ctx.lineWidth = 1.5;
        for (let y = 0; y < 192; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(512, y);
          ctx.stroke();
        }
        // Horizontal stone stringcourse
        ctx.fillStyle = '#bdb4a4';
        ctx.fillRect(0, 32, 512, 8);
        ctx.fillRect(0, 152, 512, 10);
        // 7 arched French Beaux-Arts windows
        for (let i = 0; i < 7; i++) {
          const cx = 36 + i * 73;
          ctx.fillStyle = '#25313d';
          ctx.beginPath();
          ctx.arc(cx, 78, 20, Math.PI, 0);
          ctx.lineTo(cx + 20, 146);
          ctx.lineTo(cx - 20, 146);
          ctx.closePath();
          ctx.fill();
          // Warm interior reflection tint
          ctx.fillStyle = 'rgba(255, 224, 165, 0.28)';
          ctx.fillRect(cx - 16, 78, 32, 64);
          // White French mullions
          ctx.strokeStyle = '#ebe5d8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(cx, 58);
          ctx.lineTo(cx, 146);
          ctx.moveTo(cx - 20, 96);
          ctx.lineTo(cx + 20, 96);
          ctx.moveTo(cx - 20, 120);
          ctx.lineTo(cx + 20, 120);
          ctx.stroke();
        }
        facadeTex = new THREE.CanvasTexture(c);
        facadeTex.colorSpace = THREE.SRGBColorSpace;
        facadeTex.anisotropy = 4;
      }
    }

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd3cbbd, roughness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xbdb4a4, roughness: 0.82 });
    const wallMat = new THREE.MeshStandardMaterial({
      ...(facadeTex ? { map: facadeTex } : {}),
      color: facadeTex ? 0xffffff : 0xd3cbbd,
      roughness: 0.8,
    });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a434c, roughness: 0.72, metalness: 0.16 });
    const copperMat = new THREE.MeshStandardMaterial({ color: 0x4b7f6d, roughness: 0.48, metalness: 0.38 });

    const chalet = new THREE.Group();
    chalet.name = 'chalet-du-mont-royal';
    chalet.position.set(chaletX, chaletY, chaletZ);
    chalet.rotation.y = viewYaw;

    // Deep grounded plinth skirt so Chalet never floats on Mount Royal slopes
    const plinthGeo = new THREE.BoxGeometry(50, 12, 22);
    const plinth = new THREE.Mesh(plinthGeo, trimMat);
    plinth.position.set(0, -5.2, 0);
    chalet.add(plinth);

    const bodyGeo = new THREE.BoxGeometry(44, 11.2, 16);
    const body = new THREE.Mesh(bodyGeo, wallMat);
    body.position.set(0, 5.6, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    chalet.add(body);

    // Twin projecting Beaux-Arts end pavilions
    const wingGeo = new THREE.BoxGeometry(9.5, 12.2, 18.4);
    for (const sx of [-19.2, 19.2]) {
      const wing = new THREE.Mesh(wingGeo, stoneMat);
      wing.position.set(sx, 6.1, 0.2);
      wing.castShadow = true;
      chalet.add(wing);
    }

    // Colonnaded grand loggia piers + entablature cornice facing downtown
    const corniceGeo = new THREE.BoxGeometry(48.5, 1.4, 19.6);
    const cornice = new THREE.Mesh(corniceGeo, trimMat);
    cornice.position.set(0, 11.6, 0.2);
    chalet.add(cornice);

    const colGeo = new THREE.CylinderGeometry(0.45, 0.52, 8.6, 10);
    for (const cx of [-12, -6, 0, 6, 12]) {
      const col = new THREE.Mesh(colGeo, trimMat);
      col.position.set(cx, 4.3, 8.8);
      col.castShadow = true;
      chalet.add(col);
    }
    const loggiaRoofGeo = new THREE.BoxGeometry(28.5, 1.1, 3.2);
    const loggiaRoof = new THREE.Mesh(loggiaRoofGeo, trimMat);
    loggiaRoof.position.set(0, 9.0, 8.4);
    chalet.add(loggiaRoof);

    // Pitched slate hip roof + verdigris copper ridge crest + stone chimneys
    const roofGeo = new THREE.ConeGeometry(28, 7.6, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1.18, 1.0, 0.48);
    const roof = new THREE.Mesh(roofGeo, slateRoofMat);
    roof.position.set(0, 15.8, 0.1);
    roof.castShadow = true;
    const ridgeGeo = new THREE.BoxGeometry(28, 0.6, 0.8);
    const ridge = new THREE.Mesh(ridgeGeo, copperMat);
    ridge.position.set(0, 19.4, 0.1);
    const chimGeo = new THREE.BoxGeometry(1.8, 4.6, 1.8);
    for (const cx of [-18.5, 18.5]) {
      const chim = new THREE.Mesh(chimGeo, stoneMat);
      chim.position.set(cx, 15.8, -1.5);
      chalet.add(chim);
    }
    chalet.add(roof, ridge);
    this.root.add(chalet);

    // Belvédère Kondiaronk terraced semicircular stone overlook plaza facing Place Ville Marie
    const belv = new THREE.Group();
    belv.name = 'belvedere-kondiaronk';
    belv.position.set(lookX, lookY, lookZ);
    belv.rotation.y = viewYaw;

    const deckRadius = 32;
    const deckWallGeo = new THREE.CylinderGeometry(deckRadius, deckRadius + 1.8, 22, 24, 1, false, -Math.PI * 0.5, Math.PI);
    const deckWall = new THREE.Mesh(deckWallGeo, stoneMat);
    deckWall.position.set(0, -10.8, 0);
    deckWall.receiveShadow = true;
    belv.add(deckWall);

    const plazaFloorGeo = new THREE.CylinderGeometry(deckRadius + 0.3, deckRadius + 0.3, 0.45, 24, 1, false, -Math.PI * 0.5, Math.PI);
    const plazaFloor = new THREE.Mesh(plazaFloorGeo, trimMat);
    plazaFloor.position.set(0, 0.22, 0);
    plazaFloor.receiveShadow = true;
    belv.add(plazaFloor);

    // Rear apron connecting smoothly back toward Chalet du Mont-Royal
    const rearApronGeo = new THREE.BoxGeometry(deckRadius * 1.9, 10, 42);
    const rearApron = new THREE.Mesh(rearApronGeo, trimMat);
    rearApron.position.set(0, -4.6, -21);
    belv.add(rearApron);

    // Dressed-limestone parapet balustrade arc + stone piers + warm heritage lamp standards
    const balSegGeo = new THREE.BoxGeometry(5.6, 1.15, 0.95);
    const capSegGeo = new THREE.BoxGeometry(5.8, 0.26, 1.2);
    const pierGeo = new THREE.BoxGeometry(1.45, 1.65, 1.45);
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 3.8, 8);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffd27a,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    this.twilightGlowMats.push({ mat: lampMat, base: 0.25, boost: 1.45 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x242a30, roughness: 0.5, metalness: 0.72 });
    const globeGeo = new THREE.SphereGeometry(0.32, 8, 8);

    const segCount = 12;
    for (let i = 0; i <= segCount; i++) {
      const a = -Math.PI * 0.48 + (i / segCount) * Math.PI * 0.96;
      const px = Math.sin(a) * (deckRadius - 0.8);
      const pz = Math.cos(a) * (deckRadius - 0.8);
      const pier = new THREE.Mesh(pierGeo, stoneMat);
      pier.position.set(px, 1.15, pz);
      pier.rotation.y = a;
      belv.add(pier);

      if (i % 3 === 0) {
        const pole = new THREE.Mesh(poleGeo, ironMat);
        pole.position.set(px, 3.8, pz);
        const globe = new THREE.Mesh(globeGeo, lampMat);
        globe.position.set(px, 5.8, pz);
        belv.add(pole, globe);
      }

      if (i < segCount) {
        const aMid = a + (0.5 / segCount) * Math.PI * 0.96;
        const bx = Math.sin(aMid) * (deckRadius - 0.8);
        const bz = Math.cos(aMid) * (deckRadius - 0.8);
        const rail = new THREE.Mesh(balSegGeo, trimMat);
        rail.position.set(bx, 0.9, bz);
        rail.rotation.y = aMid;
        const cap = new THREE.Mesh(capSegGeo, stoneMat);
        cap.position.set(bx, 1.56, bz);
        cap.rotation.y = aMid;
        belv.add(rail, cap);
      }
    }

    this.root.add(belv);
    this.disposables.push(
      ...(facadeTex ? [facadeTex] : []),
      stoneMat,
      trimMat,
      wallMat,
      slateRoofMat,
      copperMat,
      plinthGeo,
      bodyGeo,
      wingGeo,
      corniceGeo,
      colGeo,
      loggiaRoofGeo,
      roofGeo,
      ridgeGeo,
      chimGeo,
      deckWallGeo,
      plazaFloorGeo,
      rearApronGeo,
      balSegGeo,
      capSegGeo,
      pierGeo,
      poleGeo,
      lampMat,
      ironMat,
      globeGeo,
    );
  }

  /**
   * 2. Place Ville Marie: I.M. Pei's 43-storey 188 m cruciform skyscraper (45.5017, -73.5686)
   * directly underneath the iconic 4-beam rotating rooftop searchlight beacon!
   */
  private buildPlaceVilleMarieBeacon(): void {
    const px = -46.8;
    const pz = 366.7;
    const gy = this.terrain.getHeight(px, pz);
    const towerH = 188;
    const py = gy + towerH + 2;

    // Non-rotating skyscraper group directly on this.root so only the top beacon spins!
    const towerGrp = new THREE.Group();
    towerGrp.name = 'place-ville-marie-tower';
    towerGrp.position.set(px, gy, pz);
    towerGrp.rotation.y = 0.56;

    // Crisp horizontal brushed-aluminum spandrels + dark reflective ribbon glass CanvasTexture
    let facadeTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#dde4ec';
        ctx.fillRect(0, 0, 256, 512);
        const rows = 32;
        const rh = 512 / rows;
        for (let r = 0; r < rows; r++) {
          const y0 = r * rh;
          // Crisp bright aluminum horizontal spandrel band
          ctx.fillStyle = '#e4eaf0';
          ctx.fillRect(0, y0, 256, rh * 0.42);
          ctx.fillStyle = '#b9c4d0';
          ctx.fillRect(0, y0 + rh * 0.40, 256, 1.5);
          // Dark reflective blue-charcoal ribbon glazing
          ctx.fillStyle = '#1e2c3a';
          ctx.fillRect(0, y0 + rh * 0.42, 256, rh * 0.54);
          // Subtle sky reflection gradient & occasional warmly lit office bays
          for (let col = 0; col < 12; col++) {
            const bx = col * (256 / 12);
            const seed = (r * 31 + col * 17) % 19;
            if (seed === 0 || seed === 5) {
              ctx.fillStyle = 'rgba(255, 232, 182, 0.35)';
              ctx.fillRect(bx + 2, y0 + rh * 0.45, 256 / 12 - 4, rh * 0.48);
            } else if (seed % 3 === 0) {
              ctx.fillStyle = 'rgba(130, 175, 215, 0.22)';
              ctx.fillRect(bx + 2, y0 + rh * 0.45, 256 / 12 - 4, rh * 0.48);
            }
            // Crisp narrow vertical aluminum mullion
            ctx.fillStyle = '#ced6df';
            ctx.fillRect(bx, y0 + rh * 0.42, 2.2, rh * 0.54);
          }
        }
        facadeTex = new THREE.CanvasTexture(c);
        facadeTex.colorSpace = THREE.SRGBColorSpace;
        facadeTex.wrapS = THREE.RepeatWrapping;
        facadeTex.wrapT = THREE.RepeatWrapping;
        facadeTex.repeat.set(1, 1.35);
        facadeTex.anisotropy = 4;
      }
    }

    const wingMat = new THREE.MeshStandardMaterial({
      ...(facadeTex ? { map: facadeTex } : {}),
      color: facadeTex ? 0xffffff : 0xdde4ec,
      roughness: 0.28,
      metalness: 0.45,
      envMapIntensity: 1.25,
      fog: false, // Clearly legible beneath the 4 rays from Mount Royal Belvédère!
    });
    const alumMat = new THREE.MeshStandardMaterial({
      color: 0xe6ebf1,
      roughness: 0.30,
      metalness: 0.58,
      fog: false,
    });
    const podiumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.84,
      metalness: 0.08,
    });
    const lobbyGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2a3c4f,
      emissive: 0xffd18c,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.4,
    });
    this.twilightGlowMats.push({ mat: lobbyGlassMat, base: 0.18, boost: 0.95 });

    // Solid ground plaza podium (deep skirt to -8 m so it sits solidly on downtown slope)
    const plazaGeo = new THREE.BoxGeometry(68, 16, 68);
    const plaza = new THREE.Mesh(plazaGeo, podiumMat);
    plaza.position.y = -2; // -10 to +6
    plaza.receiveShadow = true;
    towerGrp.add(plaza);

    const lobbyGeo = new THREE.BoxGeometry(58, 7.5, 58);
    const lobby = new THREE.Mesh(lobbyGeo, lobbyGlassMat);
    lobby.position.y = 9.5;
    towerGrp.add(lobby);

    const podiumDeckGeo = new THREE.BoxGeometry(62, 1.8, 62);
    const podiumDeck = new THREE.Mesh(podiumDeckGeo, alumMat);
    podiumDeck.position.y = 13.8;
    towerGrp.add(podiumDeck);

    // 4 symmetrical intersecting aluminum-and-glass cross wings (16 m × 56 m cruciform plan!)
    const mainH = towerH - 12; // 176 m shaft above podium -> 188 m total
    const wingAGeo = new THREE.BoxGeometry(16, mainH, 56);
    const wingBGeo = new THREE.BoxGeometry(56, mainH, 16);
    const wingA = new THREE.Mesh(wingAGeo, wingMat);
    wingA.position.y = mainH * 0.5 + 8;
    wingA.castShadow = true;
    wingA.receiveShadow = true;
    const wingB = new THREE.Mesh(wingBGeo, wingMat);
    wingB.position.y = mainH * 0.5 + 8;
    wingB.castShadow = true;
    wingB.receiveShadow = true;
    towerGrp.add(wingA, wingB);

    // Vertical aluminum structural corner pilasters framing the crisp cruciform silhouette
    const finParts: THREE.BufferGeometry[] = [];
    for (const sx of [-8, 8]) {
      for (const sz of [-28, 28]) {
        const finA = new THREE.BoxGeometry(1.15, mainH + 2, 1.15);
        finA.translate(sx, mainH * 0.5 + 8, sz);
        finParts.push(finA);
        const finB = new THREE.BoxGeometry(1.15, mainH + 2, 1.15);
        finB.translate(sz, mainH * 0.5 + 8, sx);
        finParts.push(finB);
      }
    }
    const finsGeo = mergeGeometries(finParts);
    towerGrp.add(new THREE.Mesh(finsGeo, alumMat));

    // Illuminated penthouse mechanical & Au Sommet observation gallery ring (gy + 180 to gy + 188)
    const obsRingMat = new THREE.MeshStandardMaterial({
      color: 0xeaf4ff,
      emissive: 0xffe4aa,
      emissiveIntensity: 0.72,
      roughness: 0.2,
      fog: false,
    });
    this.twilightGlowMats.push({ mat: obsRingMat, base: 0.35, boost: 1.35 });

    const obsBaseGeo = new THREE.CylinderGeometry(16.5, 16.5, 4.2, 24);
    const obsBase = new THREE.Mesh(obsBaseGeo, obsRingMat);
    obsBase.position.y = towerH - 3.6;
    const obsCapGeo = new THREE.CylinderGeometry(17.2, 17.2, 2.2, 24);
    const obsCap = new THREE.Mesh(obsCapGeo, alumMat);
    obsCap.position.y = towerH - 0.5;
    const mechCrownGeo = new THREE.BoxGeometry(18, 3.6, 18);
    const mechCrown = new THREE.Mesh(mechCrownGeo, alumMat);
    mechCrown.position.y = towerH + 1.0;
    towerGrp.add(obsBase, obsCap, mechCrown);

    this.root.add(towerGrp);

    // Rotating 4-ray rooftop searchlight beacon hub seated cleanly on top of Place Ville Marie!
    this.pvmBeaconGroup.position.set(px, py, pz);

    const hubGeo = new THREE.CylinderGeometry(3.2, 3.6, 4.5, 12);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf8fbff,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      fog: false,
    });
    this.pvmHubMat = hubMat;
    this.pvmBeaconGroup.add(new THREE.Mesh(hubGeo, hubMat));

    // 4 sweeping volumetric cones radiating horizontally at 90 deg intervals with baked upward pitch
    const coneGeo = new THREE.ConeGeometry(18, 420, 12, 1, true);
    coneGeo.translate(0, -210, 0);
    coneGeo.rotateX(Math.PI / 2 + 0.04);

    this.pvmBeamHolder.visible = false; // Hidden in daylight; enabled only when twilightFactor > 0.35
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(coneGeo, this.pvmBeamMat);
      beam.rotation.y = (i * Math.PI) / 2;
      this.pvmBeamHolder.add(beam);
    }
    this.pvmBeaconGroup.add(this.pvmBeamHolder);

    this.disposables.push(
      ...(facadeTex ? [facadeTex] : []),
      wingMat,
      alumMat,
      podiumMat,
      lobbyGlassMat,
      plazaGeo,
      lobbyGeo,
      podiumDeckGeo,
      wingAGeo,
      wingBGeo,
      finsGeo,
      obsRingMat,
      obsBaseGeo,
      obsCapGeo,
      mechCrownGeo,
      hubGeo,
      hubMat,
      coneGeo,
    );
    this.root.add(this.pvmBeaconGroup);
  }

  /**
   * 3. Buckminster Fuller's Biosphère geodesic dome on Parc Jean-Drapeau (45.5142, -73.5314)
   * Upgraded monumental 76 m diameter 3D steel-strut geodesic sphere with translucent
   * iridescent outer shell and glowing cantilevered exhibition pavilions visible from Old Port!
   */
  private buildBiosphere(): void {
    const bx = 2855.5;
    const bz = -1022.4;
    const by = Math.max(4.0, this.terrain.getHeight(bx, bz));

    const grp = new THREE.Group();
    grp.name = 'la-biosphere';
    grp.position.set(bx, by, bz);

    // Circular waterfront stone plinth raising La Biosphère prominently above the island trees
    const plinthGeo = new THREE.CylinderGeometry(42, 46, 8, 24);
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = 4;
    grp.add(plinth);

    // Outer 3D structural steel geodesic lattice built from merged solid struts (readable 1.5 km away!)
    const ico = new THREE.IcosahedronGeometry(38, 2);
    const edges = new THREE.EdgesGeometry(ico, 1);
    const ePos = edges.attributes.position as THREE.BufferAttribute;
    const strutParts: THREE.BufferGeometry[] = [];
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    for (let i = 0; i < ePos.count; i += 2) {
      va.fromBufferAttribute(ePos, i);
      vb.fromBufferAttribute(ePos, i + 1);
      // Trim the bottom buried cap slightly so the sphere rests naturally on the plinth
      if (va.y < -22 && vb.y < -22) continue;
      strutParts.push(makeBeam(va, vb, 0.72, 0.72));
    }
    const latticeGeo = mergeGeometries(strutParts);
    const latticeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.65,
      roughness: 0.24,
      emissive: 0x93c5fd,
      emissiveIntensity: 0.62,
      fog: false,
    });
    const lattice = new THREE.Mesh(latticeGeo, latticeMat);
    lattice.position.y = 32;
    grp.add(lattice);

    // Subtle gleaming translucent inner geodesic dome catching sunlight & twilight glow from Old Port
    const innerGeo = new THREE.IcosahedronGeometry(36.9, 2);
    this.biosphereGlowMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.52,
      metalness: 0.35,
      roughness: 0.16,
      transparent: true,
      opacity: 0.38,
      fog: false,
    });
    const innerShell = new THREE.Mesh(innerGeo, this.biosphereGlowMat);
    innerShell.position.y = 32;
    grp.add(innerShell);

    // Multi-tier Brutalist concrete interior exhibition decks + glowing glass galleries
    const deckParts: THREE.BufferGeometry[] = [];
    const glassParts: THREE.BufferGeometry[] = [];
    const tiers = [
      { w: 40, h: 4.5, d: 28, y: 12 },
      { w: 34, h: 4.0, d: 22, y: 24 },
      { w: 26, h: 3.5, d: 18, y: 36 },
    ];
    for (const t of tiers) {
      const slab = new THREE.BoxGeometry(t.w, t.h, t.d);
      slab.translate(0, t.y, 0);
      deckParts.push(slab);
      const gl = new THREE.BoxGeometry(t.w - 3, t.h + 4.5, t.d - 3);
      gl.translate(0, t.y + 4.2, 0);
      glassParts.push(gl);
    }
    const core = new THREE.BoxGeometry(10, 42, 10);
    core.translate(0, 26, 0);
    deckParts.push(core);

    const decksGeo = mergeGeometries(deckParts);
    const decksMat = new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.86 });
    grp.add(new THREE.Mesh(decksGeo, decksMat));

    const glGeo = mergeGeometries(glassParts);
    const glMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd088,
      emissiveIntensity: 1.25,
      roughness: 0.2,
      fog: false,
    });
    grp.add(new THREE.Mesh(glGeo, glMat));
    this.twilightGlowMats.push({ mat: glMat, base: 0.45, boost: 1.35 });

    ico.dispose();
    edges.dispose();
    this.disposables.push(
      plinthGeo,
      plinthMat,
      latticeGeo,
      latticeMat,
      innerGeo,
      this.biosphereGlowMat,
      decksGeo,
      decksMat,
      glGeo,
      glMat,
    );
    this.root.add(grp);
  }

  /**
   * 4. Moshe Safdie's iconic Habitat 67 interlocking orthogonal Brutalist terraces (45.5001, -73.5436)
   * Aligned strictly to the same 2 orthogonal axes (0.56 rad & 0.56 + PI/2) with precast concrete
   * modules, recessed dark-framed windows, roof parapets, green terrace planters, solid stair cores,
   * and covered pedestrian skywalks grounded on a stone waterfront seawall.
   */
  private buildHabitat67(): void {
    const hx = 1903.6;
    const hz = 544.5;
    const baseY = Math.max(2.1, this.terrain.getHeight(hx, hz));
    const BASE_ROT = 0.56;

    const grp = new THREE.Group();
    grp.name = 'habitat-67';
    grp.position.set(hx, baseY, hz);
    grp.rotation.y = BASE_ROT; // Align ENTIRE complex cleanly to one orthogonal grid!

    // Authentic weathered warm-taupe precast concrete CanvasTexture
    let concreteTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#c8bfb0';
        ctx.fillRect(0, 0, 256, 128);
        // Subtle precast board/formwork grain
        for (let i = 0; i < 160; i++) {
          const rx = (i * 53) % 256;
          const ry = (i * 29) % 128;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(92,84,72,0.08)' : 'rgba(255,250,240,0.09)';
          ctx.fillRect(rx, ry, 18, 5);
        }
        ctx.strokeStyle = 'rgba(85, 78, 68, 0.24)';
        ctx.lineWidth = 2;
        ctx.strokeRect(2, 2, 252, 124);
        ctx.beginPath();
        ctx.moveTo(0, 64);
        ctx.lineTo(256, 64);
        ctx.stroke();
        concreteTex = new THREE.CanvasTexture(c);
        concreteTex.colorSpace = THREE.SRGBColorSpace;
        concreteTex.anisotropy = 4;
      }
    }

    // Waterfront dressed-stone seawall plinth grounding all 3 Habitat 67 clusters
    const seawallGeo = new THREE.BoxGeometry(96, 5.2, 142);
    const seawallMat = new THREE.MeshStandardMaterial({ color: 0x6f7479, roughness: 0.92 });
    const seawall = new THREE.Mesh(seawallGeo, seawallMat);
    seawall.position.y = -0.2;
    seawall.receiveShadow = true;
    grp.add(seawall);

    const modMat = new THREE.MeshStandardMaterial({
      ...(concreteTex ? { map: concreteTex } : {}),
      color: concreteTex ? 0xffffff : 0xc8bfb0,
      roughness: 0.88,
      metalness: 0.04,
      fog: false,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      color: 0xb7ae9e,
      roughness: 0.9,
      fog: false,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2a2e33,
      roughness: 0.55,
      metalness: 0.45,
      fog: false,
    });
    // Realistic dark reflective glass bays in daytime, gently warming only at dusk/night!
    this.habitatWinMat = new THREE.MeshStandardMaterial({
      color: 0x22303c,
      emissive: 0xffc668,
      emissiveIntensity: 0.06,
      roughness: 0.16,
      metalness: 0.35,
      fog: false,
    });
    const planterBoxMat = new THREE.MeshStandardMaterial({
      color: 0xa89f90,
      roughness: 0.9,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x4c6e3b,
      roughness: 0.88,
      fog: false,
    });

    // Exact cantilevered precast concrete apartment module: 11.6 m × 3.8 m × 6.0 m
    const mw = 11.6;
    const mh = 3.8;
    const md = 6.0;
    const modGeo = new THREE.BoxGeometry(mw, mh, md);

    // Crisp recessed dark-framed window bays (dark frame sits flush; glass recessed inside!)
    const fZ = new THREE.BoxGeometry(mw * 0.72, mh * 0.62, md + 0.06);
    const fX = new THREE.BoxGeometry(mw + 0.06, mh * 0.56, md * 0.64);
    const frameGeo = mergeGeometries([fZ, fX]);

    const gZ = new THREE.BoxGeometry(mw * 0.64, mh * 0.52, md + 0.10);
    const gX = new THREE.BoxGeometry(mw + 0.10, mh * 0.46, md * 0.54);
    const winGeo = mergeGeometries([gZ, gX]);

    // Raised crisp concrete roof parapets framing each rooftop terrace
    const pN = new THREE.BoxGeometry(mw, 0.52, 0.42);
    pN.translate(0, mh * 0.5 + 0.26, -md * 0.5 + 0.21);
    const pS = pN.clone();
    pS.translate(0, 0, md - 0.42);
    const pW = new THREE.BoxGeometry(0.42, 0.52, md - 0.84);
    pW.translate(-mw * 0.5 + 0.21, mh * 0.5 + 0.26, 0);
    const pE = pW.clone();
    pE.translate(mw - 0.42, 0, 0);
    const parapetGeo = mergeGeometries([pN, pS, pW, pE]);

    const planterGeo = new THREE.BoxGeometry(mw * 0.78, 0.46, md * 0.66);
    const shrubGeo = new THREE.DodecahedronGeometry(0.95, 0);

    // 3 stepped pyramids laid cleanly along the single orthogonal grid (local Z axis)
    const transforms: Array<{ x: number; y: number; z: number; rot: number; hasPlanter: boolean }> = [];
    for (let tower = -1; tower <= 1; tower++) {
      const tx = tower * 6.0;
      const tz = tower * 40.0;
      for (let level = 0; level < 11; level++) {
        const span = Math.max(1, 4 - Math.floor(level / 3));
        const perp = level % 2 === 1;
        for (let i = 0; i < span; i++) {
          const offset = (i - (span - 1) * 0.5) * (perp ? 7.6 : 10.6);
          const stagger = ((level + i) % 2 === 0 ? -1 : 1) * 2.4;
          const mx = tx + (perp ? stagger : offset);
          const mz = tz + (perp ? offset : stagger);
          const my = 4.3 + level * mh;
          // Strictly orthogonal local angles: 0 or Math.PI / 2 (world: 0.56 or 0.56 + Math.PI / 2)!
          const rot = perp ? Math.PI * 0.5 : 0;
          transforms.push({
            x: mx,
            y: my,
            z: mz,
            rot,
            hasPlanter: level >= 1 && (i + level + tower) % 2 === 0,
          });
        }
      }
    }

    const modInst = new THREE.InstancedMesh(modGeo, modMat, transforms.length);
    const frameInst = new THREE.InstancedMesh(frameGeo, frameMat, transforms.length);
    const winInst = new THREE.InstancedMesh(winGeo, this.habitatWinMat, transforms.length);
    const parapetInst = new THREE.InstancedMesh(parapetGeo, parapetMat, transforms.length);
    const planterTargets = transforms.filter((t) => t.hasPlanter);
    const planterInst = new THREE.InstancedMesh(planterGeo, planterBoxMat, planterTargets.length);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, foliageMat, planterTargets.length * 2);

    const dummy = new THREE.Object3D();
    let pIdx = 0;
    let sIdx = 0;
    transforms.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      modInst.setMatrixAt(idx, dummy.matrix);
      frameInst.setMatrixAt(idx, dummy.matrix);
      winInst.setMatrixAt(idx, dummy.matrix);
      parapetInst.setMatrixAt(idx, dummy.matrix);
      if (t.hasPlanter) {
        dummy.position.set(t.x, t.y + mh * 0.5 + 0.24, t.z);
        dummy.updateMatrix();
        planterInst.setMatrixAt(pIdx++, dummy.matrix);
        for (const sx of [-2.0, 2.0]) {
          const ox = t.rot === 0 ? sx : 0;
          const oz = t.rot === 0 ? 0 : sx;
          dummy.position.set(t.x + ox, t.y + mh * 0.5 + 0.92, t.z + oz);
          dummy.scale.set(1.25, 0.72, 1.05);
          dummy.updateMatrix();
          shrubInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
    });
    modInst.instanceMatrix.needsUpdate = true;
    frameInst.instanceMatrix.needsUpdate = true;
    winInst.instanceMatrix.needsUpdate = true;
    parapetInst.instanceMatrix.needsUpdate = true;
    planterInst.instanceMatrix.needsUpdate = true;
    shrubInst.instanceMatrix.needsUpdate = true;
    grp.add(modInst, frameInst, winInst, parapetInst, planterInst, shrubInst);

    // 3 solid orthogonal concrete elevator/stair cores + covered pedestrian skywalks linking all 3 pyramids
    const coreParts: THREE.BufferGeometry[] = [];
    for (let tower = -1; tower <= 1; tower++) {
      const tx = tower * 6.0;
      const tz = tower * 40.0;
      const shaft = new THREE.BoxGeometry(6.4, 46, 6.4);
      shaft.translate(tx - 6.8, 25.0, tz);
      coreParts.push(shaft);
    }
    for (const y of [17.5, 29.0, 36.6]) {
      const walkDeck = new THREE.BoxGeometry(4.2, 3.2, 86);
      walkDeck.translate(-6.8, y, 0);
      coreParts.push(walkDeck);
    }
    const coresGeo = mergeGeometries(coreParts);
    const coresMat = new THREE.MeshStandardMaterial({
      color: 0xbcb3a4,
      roughness: 0.9,
      fog: false,
    });
    grp.add(new THREE.Mesh(coresGeo, coresMat));

    this.disposables.push(
      ...(concreteTex ? [concreteTex] : []),
      seawallGeo,
      seawallMat,
      modGeo,
      modMat,
      frameGeo,
      frameMat,
      winGeo,
      this.habitatWinMat,
      parapetGeo,
      parapetMat,
      planterGeo,
      planterBoxMat,
      shrubGeo,
      foliageMat,
      modInst,
      frameInst,
      winInst,
      parapetInst,
      planterInst,
      shrubInst,
      coresGeo,
      coresMat,
    );
    this.root.add(grp);
  }

  /**
   * 5. Iconic glowing red neon "FARINE FIVE ROSES" rooftop heritage sign
   * Verified GPS (45.49391, -73.55341) -> (1138.3, 1232.4), elevated atop the 74 m silo
   * on an open dark-steel roof truss facing NW toward Downtown & Old Montreal (rotY = -2.30 rad).
   */
  private buildFarineFiveRoses(): void {
    const fx = 1138.3;
    const fz = 1232.4;
    const fy = this.terrain.getHeight(fx, fz);

    const grp = new THREE.Group();
    grp.position.set(fx, fy, fz);

    // Concrete grain elevator massing inside Overture footprint (visible when chunk 1_2 unloads)
    const siloGeo = new THREE.BoxGeometry(28, 73.6, 68);
    const siloMat = new THREE.MeshStandardMaterial({ color: 0xbcb6aa, roughness: 0.92 });
    const silo = new THREE.Mesh(siloGeo, siloMat);
    silo.position.y = 36.8;
    silo.rotation.y = -0.176;
    grp.add(silo);

    // Roof-mounted sign + open steel truss facing cleanly NW (-2.30 rad)
    const signGroup = new THREE.Group();
    signGroup.position.set(0, 74.5, 0);
    signGroup.rotation.y = -2.30;

    // Transparent red neon lettering canvas (no billboard slab or border!)
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 240;
    const sctx = signCanvas.getContext('2d')!;
    sctx.clearRect(0, 0, 512, 240);

    // Crisp dark neon tube backing rim so letters pop against bright daytime skies
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.lineJoin = 'round';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.lineWidth = 10;
    sctx.strokeStyle = 'rgba(42, 10, 10, 0.95)';
    sctx.strokeText('FARINE', 256, 76);

    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.lineWidth = 9;
    sctx.strokeText('FIVE ROSES', 256, 168);

    // Outer neon bloom + bright crimson tube core
    sctx.shadowColor = '#ff1f1f';
    sctx.shadowBlur = 22;
    sctx.fillStyle = '#ff362e';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FARINE', 256, 76);
    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FIVE ROSES', 256, 168);

    // Hot pink-white inner neon filament highlight
    sctx.shadowBlur = 6;
    sctx.fillStyle = '#ff6b5c';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FARINE', 256, 76);
    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FIVE ROSES', 256, 168);

    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    signTex.anisotropy = 4;
    this.fiveRosesMat.map = signTex;

    const signGeo = new THREE.PlaneGeometry(32, 15);
    const sign = new THREE.Mesh(signGeo, this.fiveRosesMat);
    sign.position.set(0, 8.0, 0);
    signGroup.add(sign);

    // Open dark-steel rear truss frame directly behind neon plane (z = -0.6 m)
    const trussParts: THREE.BufferGeometry[] = [];
    const trussZ = -0.6;
    const colsX = [-15.2, -7.6, 0, 7.6, 15.2];
    const rowsY = [0.2, 5.2, 10.4, 15.4];

    for (const x of colsX) {
      // Vertical main truss mast
      trussParts.push(
        makeBeam(new THREE.Vector3(x, 0, trussZ), new THREE.Vector3(x, 15.6, trussZ), 0.42, 0.42),
      );
      // Angled rear A-frame brace anchored onto silo roof
      trussParts.push(
        makeBeam(
          new THREE.Vector3(x, 13.0, trussZ),
          new THREE.Vector3(x, 0, trussZ - 5.2),
          0.32,
          0.32,
        ),
      );
      // Lower tie back
      trussParts.push(
        makeBeam(
          new THREE.Vector3(x, 0.2, trussZ),
          new THREE.Vector3(x, 0.2, trussZ - 5.2),
          0.28,
          0.28,
        ),
      );
    }

    for (const y of rowsY) {
      trussParts.push(
        makeBeam(
          new THREE.Vector3(-15.4, y, trussZ),
          new THREE.Vector3(15.4, y, trussZ),
          0.36,
          0.36,
        ),
      );
    }

    // Diagonal X-bracing between columns
    for (let i = 0; i < colsX.length - 1; i++) {
      const x0 = colsX[i];
      const x1 = colsX[i + 1];
      for (let j = 0; j < rowsY.length - 1; j++) {
        const y0 = rowsY[j];
        const y1 = rowsY[j + 1];
        trussParts.push(
          makeBeam(
            new THREE.Vector3(x0, y0, trussZ),
            new THREE.Vector3(x1, y1, trussZ),
            0.2,
            0.2,
          ),
        );
        trussParts.push(
          makeBeam(
            new THREE.Vector3(x1, y0, trussZ),
            new THREE.Vector3(x0, y1, trussZ),
            0.2,
            0.2,
          ),
        );
      }
    }

    const trussGeo = mergeGeometries(trussParts);
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      metalness: 0.72,
      roughness: 0.52,
    });
    const trussMesh = new THREE.Mesh(trussGeo, trussMat);
    signGroup.add(trussMesh);

    grp.add(signGroup);
    this.disposables.push(siloGeo, siloMat, signGeo, signTex, trussGeo, trussMat);
    this.root.add(grp);
  }

  /**
   * 6. Saint Joseph's Oratory of Mount Royal (Oratoire Saint-Joseph)
   * Verified GPS (45.4919, -73.6168) -> (-3807.3, 1455.8), yBase = 165.0 m, rotY = -2.20 rad.
   * ≤ 4 draw calls: hillside skirt, merged limestone basilica/drum/portico/steps,
   * oxidized verdigris copper dome, lit lantern cupola + cross.
   */
  private buildSaintJosephOratory(): void {
    const ox = -3807.3;
    const oz = 1455.8;
    const yBase = 165.0;

    const grp = new THREE.Group();
    grp.position.set(ox, yBase, oz);
    grp.rotation.y = -2.20;

    // DC 1: Sculpted hillside skirt overlapping east past manifest.bounds.minX (-3600)
    const hillGeo = new THREE.CylinderGeometry(110, 380, 165, 16);
    hillGeo.scale(1.05, 1, 1.15);
    const hillMesh = new THREE.Mesh(hillGeo, this.oratoryHillMat);
    hillMesh.position.y = -82.5; // Spans world y = 0..165 m
    grp.add(hillMesh);

    // DC 2: Merged limestone cruciform nave + transept + portico + pediment + steps + drum
    const stoneParts: THREE.BufferGeometry[] = [];

    const terrace = new THREE.BoxGeometry(86, 18, 122);
    terrace.translate(0, -9, 6);
    stoneParts.push(terrace);

    const nave = new THREE.BoxGeometry(64, 38, 100);
    nave.translate(0, 19, 0);
    stoneParts.push(nave);

    const transept = new THREE.BoxGeometry(88, 36, 40);
    transept.translate(0, 18, -4);
    stoneParts.push(transept);

    // Classical front pediment & entablature facing local +Z (Chemin Queen-Mary)
    const entablature = new THREE.BoxGeometry(56, 6, 14);
    entablature.translate(0, 33, 54);
    stoneParts.push(entablature);

    const pedimentShape = new THREE.Shape();
    pedimentShape.moveTo(-29, 0);
    pedimentShape.lineTo(29, 0);
    pedimentShape.lineTo(0, 12);
    pedimentShape.closePath();
    const pediment = new THREE.ExtrudeGeometry(pedimentShape, { depth: 10, bevelEnabled: false });
    pediment.translate(0, 36, 51);
    stoneParts.push(pediment);

    // 6 iconic colonnade portico columns
    for (let i = 0; i < 6; i++) {
      const colX = -22 + i * 8.8;
      const col = new THREE.CylinderGeometry(1.75, 2.0, 29, 10);
      col.translate(colX, 15.5, 58);
      stoneParts.push(col);
    }

    // Grand NW 283-step terraced approach staircase cascading toward Queen-Mary
    for (let s = 0; s < 5; s++) {
      const stepW = 46 + s * 6;
      const step = new THREE.BoxGeometry(stepW, 7, 13);
      step.translate(0, -3.5 - s * 6.5, 68 + s * 11);
      stoneParts.push(step);
    }

    // Cylindrical tambour / drum supporting the massive copper dome (y = 38..64 m)
    const drum = new THREE.CylinderGeometry(21, 22.5, 26, 24);
    drum.translate(0, 51, -2);
    stoneParts.push(drum);

    const drumCornice = new THREE.CylinderGeometry(22.8, 22.2, 3.0, 24);
    drumCornice.translate(0, 63.5, -2);
    stoneParts.push(drumCornice);

    // Subtle vertical buttress pilasters around the drum
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const pil = new THREE.BoxGeometry(2.6, 24, 2.4);
      pil.rotateY(-ang);
      pil.translate(Math.cos(ang) * 21.4, 50.5, -2 + Math.sin(ang) * 21.4);
      stoneParts.push(pil);
    }

    const stoneGeo = assignBoxUVs(mergeGeometries(stoneParts), 8.0);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xd8d3c8,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.stonePbrTargets.push({ mat: stoneMat, normalScale: 0.36 });
    grp.add(new THREE.Mesh(stoneGeo, stoneMat));

    // DC 3: Oxidized verdigris copper dome (r = 19.5 m, y = 64..92 m)
    const domeGeo = new THREE.SphereGeometry(19.5, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
    domeGeo.scale(1, 28 / 19.5, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x4e8f7a,
      roughness: 0.48,
      metalness: 0.34,
    });
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.position.set(0, 64, -2);
    grp.add(domeMesh);

    // DC 4: Lit lantern cupola + rooftop cross (y = 92..104 m, apex ~269 m ASL)
    const lanternParts: THREE.BufferGeometry[] = [];
    const lanternBase = new THREE.CylinderGeometry(4.2, 4.6, 7.2, 12);
    lanternBase.translate(0, 95.2, -2);
    lanternParts.push(lanternBase);
    const lanternCap = new THREE.ConeGeometry(4.4, 3.0, 12);
    lanternCap.translate(0, 100.3, -2);
    lanternParts.push(lanternCap);
    const crossMast = new THREE.BoxGeometry(0.9, 5.2, 0.9);
    crossMast.translate(0, 102.6, -2);
    lanternParts.push(crossMast);
    const crossArm = new THREE.BoxGeometry(3.2, 0.9, 0.9);
    crossArm.translate(0, 103.4, -2);
    lanternParts.push(crossArm);

    const lanternGeo = mergeGeometries(lanternParts);
    grp.add(new THREE.Mesh(lanternGeo, this.oratoryLanternMat));

    this.disposables.push(hillGeo, stoneGeo, stoneMat, domeGeo, domeMat, lanternGeo);
    this.root.add(grp);
  }

  /**
   * 7. Jacques-Cartier Bridge (Pont Jacques-Cartier)
   * Main steel cantilever arch span at (2050.7, -1867.5), rotY = -0.2474 rad,
   * real 334.4 m main span + 2×128 m anchor arms (590.4 m cantilever), deck at y=50 m,
   * towers peaking at y=104 m, twin granite/concrete piers & sloped approaches.
   * ≤ 4 draw calls: masonry piers, steel truss superstructure, roadway deck, LED accents.
   */
  private buildJacquesCartierBridge(): void {
    const midX = 2050.7;
    const midZ = -1867.5;
    const mainRotY = -0.2474;
    const deckY = 50.0;
    const deckW = 22.0;
    const trussHalfZ = 11.4;

    const bridgeRoot = new THREE.Group();
    bridgeRoot.position.set(midX, 0, midZ);

    // Local transform matching the main cantilever span axis
    const mainMat = new THREE.Matrix4().makeRotationY(mainRotY);
    const toWorldLocal = (x: number, y: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(x, y, z).applyMatrix4(mainMat);

    // Real main span upper chord profile: anchor arms -> 104 m towers -> 66 m midspan curve
    const getUpperY = (s: number): number => {
      const a = Math.abs(s);
      if (a <= 167.2) {
        // Suspended main span parabolic sweep dipping to 66 m at s=0
        const t = a / 167.2;
        return 66.0 + 38.0 * (t * t);
      }
      // Anchor arm descending cleanly from tower peak (104 m) to anchor pier (62 m)
      const t = Math.min(1, (a - 167.2) / 128.0);
      return 104.0 - 42.0 * Math.pow(t, 0.85);
    };

    // Subtle under-deck cantilever arch silhouette beneath deckY
    const getLowerY = (s: number): number => {
      const a = Math.abs(s);
      if (a <= 167.2) {
        const t = a / 167.2;
        return 46.5 - 15.5 * Math.pow(t, 2.2);
      }
      const t = Math.min(1, (a - 167.2) / 128.0);
      return 31.0 + 16.0 * t;
    };

    // DC 1: Granite/concrete masonry piers (Piers 23, 24, 25, 26 + approach bents)
    const pierParts: THREE.BufferGeometry[] = [];
    const addTwinPier = (center: THREE.Vector3, topY: number, rotY: number, heavy: boolean): void => {
      const pm = new THREE.Matrix4().makeRotationY(rotY);
      const shaftW = heavy ? 11.5 : 5.5;
      const shaftD = heavy ? 9.5 : 4.5;
      const spacing = heavy ? 11.4 : 9.0;

      for (const side of [-1, 1]) {
        const off = new THREE.Vector3(0, topY * 0.5, side * spacing).applyMatrix4(pm);
        const shaft = new THREE.BoxGeometry(shaftW, topY, shaftD);
        shaft.rotateY(rotY);
        shaft.translate(center.x + off.x, off.y, center.z + off.z);
        pierParts.push(shaft);
      }

      // Solid masonry base plinth / cutwater in river water (y = 0..10 m)
      const base = new THREE.BoxGeometry(shaftW + 3.0, Math.min(10, topY * 0.3), spacing * 2 + shaftD + 2.0);
      base.rotateY(rotY);
      base.translate(center.x, Math.min(5, topY * 0.15), center.z);
      pierParts.push(base);

      // Transverse cross-cap beam directly below deck
      const cap = new THREE.BoxGeometry(shaftW * 0.82, 3.6, spacing * 2 + shaftD * 0.7);
      cap.rotateY(rotY);
      cap.translate(center.x, topY - 1.8, center.z);
      pierParts.push(cap);
    };

    const mainStations = [-295.2, -167.2, 167.2, 295.2];
    for (const s of mainStations) {
      const p = toWorldLocal(s, 0, 0);
      addTwinPier(p, deckY - 0.6, mainRotY, Math.abs(s) < 200);
    }

    // Approach coordinates relative to bridgeRoot (midX, 0, midZ)
    const westEndX = 1327.4;
    const westEndZ = -2181.5;
    const eastEndX = 3569.1;
    const eastEndZ = -1859.8;
    const pWestEnd = new THREE.Vector3(
      westEndX - midX,
      this.terrain.getHeight(westEndX, westEndZ) + 0.08,
      westEndZ - midZ,
    );
    const p23 = toWorldLocal(-295.2, deckY, 0);
    const p26 = toWorldLocal(295.2, deckY, 0);
    const pEastMid = new THREE.Vector3(2596.7 - midX, 38.0, -1743.7 - midZ);
    const pEastEnd = new THREE.Vector3(
      eastEndX - midX,
      this.terrain.getHeight(eastEndX, eastEndZ) + 0.08,
      eastEndZ - midZ,
    );

    const westRot = -Math.atan2(p23.z - pWestEnd.z, p23.x - pWestEnd.x);
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const pt = new THREE.Vector3().lerpVectors(pWestEnd, p23, t);
      addTwinPier(new THREE.Vector3(pt.x, 0, pt.z), pt.y - 0.6, westRot, false);
    }

    const east1Rot = -Math.atan2(pEastMid.z - p26.z, pEastMid.x - p26.x);
    addTwinPier(
      new THREE.Vector3(pEastMid.x, 0, pEastMid.z),
      pEastMid.y - 0.6,
      east1Rot,
      false,
    );

    const east2Rot = 0.1188;
    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const pt = new THREE.Vector3().lerpVectors(pEastMid, pEastEnd, t);
      addTwinPier(new THREE.Vector3(pt.x, 0, pt.z), pt.y - 0.6, east2Rot, false);
    }

    const pierGeo = mergeGeometries(pierParts);
    const pierMat = new THREE.MeshStandardMaterial({
      color: 0xa6a197,
      roughness: 0.9,
      metalness: 0.04,
    });
    bridgeRoot.add(new THREE.Mesh(pierGeo, pierMat));

    // DC 2: Steel cantilever truss superstructure (towers, parabolic chords, diagonals, sway bracing)
    const steelParts: THREE.BufferGeometry[] = [];
    const ledParts: THREE.BufferGeometry[] = [];
    const panelStations = [
      -295.2, -263.2, -231.2, -199.2, -167.2, -133.8, -100.3, -66.9, -33.4, 0,
      33.4, 66.9, 100.3, 133.8, 167.2, 199.2, 231.2, 263.2, 295.2,
    ];

    for (const side of [-1, 1]) {
      const z = side * trussHalfZ;
      for (let i = 0; i < panelStations.length; i++) {
        const s = panelStations[i];
        const yTop = getUpperY(s);
        const yBot = getLowerY(s);
        const isTower = Math.abs(Math.abs(s) - 167.2) < 1;

        // Vertical post (beefed up for iconic main cantilever towers!)
        const pTop = toWorldLocal(s, yTop, z);
        const pBot = toWorldLocal(s, yBot, z);
        steelParts.push(makeBeam(pBot, pTop, isTower ? 3.2 : 1.15, isTower ? 3.0 : 1.0));
        if (isTower) {
          ledParts.push(
            makeBeam(
              toWorldLocal(s, yBot + 10, z + side * 2.2),
              toWorldLocal(s, yTop + 2.0, z + side * 2.2),
              3.4,
              2.6,
            ),
          );
        }

        if (i < panelStations.length - 1) {
          const sNext = panelStations[i + 1];
          const yTopN = getUpperY(sNext);
          const yBotN = getLowerY(sNext);
          const pTopN = toWorldLocal(sNext, yTopN, z);
          const pBotN = toWorldLocal(sNext, yBotN, z);
          const pDeck = toWorldLocal(s, deckY, z);
          const pDeckN = toWorldLocal(sNext, deckY, z);

          // Upper parabolic chord + lower cantilever chord
          steelParts.push(makeBeam(pTop, pTopN, 1.85, 1.7));
          steelParts.push(makeBeam(pBot, pBotN, 1.45, 1.4));

          // Moment Factory "Connexions vivantes" bold LED ribbons (visible 2 km across river from Old Port!)
          ledParts.push(
            makeBeam(
              toWorldLocal(s, yTop + 0.6, z + side * 1.35),
              toWorldLocal(sNext, yTopN + 0.6, z + side * 1.35),
              3.2,
              2.8,
            ),
          );
          ledParts.push(
            makeBeam(
              toWorldLocal(s, deckY + 0.8, z + side * 1.35),
              toWorldLocal(sNext, deckY + 0.8, z + side * 1.35),
              2.4,
              2.2,
            ),
          );

          // Warren/Pratt diagonal steel bracing above and below deck
          if (i % 2 === 0) {
            steelParts.push(makeBeam(pDeck, pTopN, 0.9, 0.9));
            steelParts.push(makeBeam(pBot, pDeckN, 0.85, 0.85));
          } else {
            steelParts.push(makeBeam(pTop, pDeckN, 0.9, 0.9));
            steelParts.push(makeBeam(pDeck, pBotN, 0.85, 0.85));
          }
        }
      }
    }

    // Overhead portal cross-bracing between left & right truss planes
    for (let i = 0; i < panelStations.length; i++) {
      const s = panelStations[i];
      const yTop = getUpperY(s);
      const isTower = Math.abs(Math.abs(s) - 167.2) < 1;
      const pL = toWorldLocal(s, yTop, -trussHalfZ);
      const pR = toWorldLocal(s, yTop, trussHalfZ);
      steelParts.push(makeBeam(pL, pR, isTower ? 2.4 : 1.05, isTower ? 2.2 : 0.95));

      if (isTower) {
        // Double portal cross-beam and X-bracing at the two main river towers
        const yMid = 78.0;
        const mL = toWorldLocal(s, yMid, -trussHalfZ);
        const mR = toWorldLocal(s, yMid, trussHalfZ);
        steelParts.push(makeBeam(mL, mR, 1.9, 1.7));
        steelParts.push(makeBeam(mL, pR, 1.1, 1.0));
        steelParts.push(makeBeam(mR, pL, 1.1, 1.0));
        ledParts.push(
          makeBeam(
            toWorldLocal(s, yTop + 0.4, -trussHalfZ),
            toWorldLocal(s, yTop + 0.4, trussHalfZ),
            0.55,
            0.55,
          ),
        );
      }
    }

    const steelGeo = mergeGeometries(steelParts);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x5d6975,
      metalness: 0.64,
      roughness: 0.46,
    });
    bridgeRoot.add(new THREE.Mesh(steelGeo, steelMat));

    // DC 3: Roadway decks (main cantilever + west/east approach viaducts + sloped aprons to grade)
    const westDir = new THREE.Vector3(pWestEnd.x - p23.x, 0, pWestEnd.z - p23.z).normalize();
    const westApronX = westEndX + westDir.x * 28.0;
    const westApronZ = westEndZ + westDir.z * 28.0;
    const pWestApron = new THREE.Vector3(
      westApronX - midX,
      this.terrain.getHeight(westApronX, westApronZ) - 0.15,
      westApronZ - midZ,
    );
    const eastDir = new THREE.Vector3(pEastEnd.x - pEastMid.x, 0, pEastEnd.z - pEastMid.z).normalize();
    const eastApronX = eastEndX + eastDir.x * 28.0;
    const eastApronZ = eastEndZ + eastDir.z * 28.0;
    const pEastApron = new THREE.Vector3(
      eastApronX - midX,
      this.terrain.getHeight(eastApronX, eastApronZ) - 0.15,
      eastApronZ - midZ,
    );
    const deckParts: THREE.BufferGeometry[] = [
      makeDeckSpan(toWorldLocal(-295.2, deckY, 0), toWorldLocal(295.2, deckY, 0), deckW, 1.8),
      makeDeckSpan(pWestApron, pWestEnd, deckW * 0.92, 1.6),
      makeDeckSpan(pWestEnd, p23, deckW * 0.92, 1.6),
      makeDeckSpan(p26, pEastMid, deckW * 0.92, 1.6),
      makeDeckSpan(pEastMid, pEastEnd, deckW * 0.9, 1.6),
      makeDeckSpan(pEastEnd, pEastApron, deckW * 0.9, 1.6),
    ];
    const deckGeo = mergeGeometries(deckParts);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x525962,
      roughness: 0.86,
      metalness: 0.08,
    });
    bridgeRoot.add(new THREE.Mesh(deckGeo, deckMat));

    // DC 4: "Living Connections" LED truss accent strips
    const ledGeo = mergeGeometries(ledParts);
    bridgeRoot.add(new THREE.Mesh(ledGeo, this.bridgeLedMat));

    this.disposables.push(pierGeo, pierMat, steelGeo, steelMat, deckGeo, deckMat, ledGeo);
    this.root.add(bridgeRoot);
  }

  /**
   * 8. Lachine Canal Waterfront Suite (single source of truth from `./lachineCanal`):
   * - Exact 16-point zero-building centerline (`[-308, 2672]` -> `[975, 1542]`, `z <= 2680`)
   * - Continuous shimmering turquoise-blue waterway ribbon (5-point `max + 0.22 m` water height)
   * - Subdivided emerald-green canal park bank strips (`~9 m × 5.5 m`, `polygonOffset: false`)
   * - Dressed Montreal greystone retaining walls + western headwall + clean gaps at Écluse
   *   Saint-Gabriel (`±17.5 m`), Pont / Rue Wellington (`±11.5 m`), and Rue des Seigneurs (`±6 m`)
   * - Flush Écluse Saint-Gabriel historic timber mitre lock chamber `(266, 2085)` (`lockHalfW = st.hw`)
   * - Terrain-grounded twin-pier arched footbridges matching `evaluateArchedBridgeLocalDeckY`:
   *   Passerelle des Seigneurs / Hall `(342, 2036)` & Pont / Passerelle Wellington `(832, 1638)`
   * - 10 colorful bobbing kayaks & pedal boats, 14 grassy-bank picnic blankets, 2-segment bistro lights
   * - Relocated Marché Atwater Art-Deco 38 m green-copper clock tower at `(-655, 2660)`
   */
  private buildLachineCanal(): void {
    const stations: LachineCanalStation[] = buildLachineCanalStations(this.terrain);
    const segCount = stations.length - 1;

    // 1. Continuous shimmering turquoise-blue Fresnel-reflective Lachine Canal waterway ribbon
    const waterPos = new Float32Array(segCount * 6 * 3);
    const waterNorm = new Float32Array(segCount * 6 * 3);
    const waterUv = new Float32Array(segCount * 6 * 2);
    let wp = 0;
    let wu = 0;
    const pushWVert = (x: number, y: number, z: number, u: number, v: number): void => {
      waterPos[wp] = x;
      waterPos[wp + 1] = y;
      waterPos[wp + 2] = z;
      waterNorm[wp] = 0;
      waterNorm[wp + 1] = 1;
      waterNorm[wp + 2] = 0;
      wp += 3;
      waterUv[wu] = u;
      waterUv[wu + 1] = v;
      wu += 2;
    };

    for (let i = 0; i < segCount; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      const laX = a.x - a.nx * a.hw;
      const laZ = a.z - a.nz * a.hw;
      const raX = a.x + a.nx * a.hw;
      const raZ = a.z + a.nz * a.hw;
      const lbX = b.x - b.nx * b.hw;
      const lbZ = b.z - b.nz * b.hw;
      const rbX = b.x + b.nx * b.hw;
      const rbZ = b.z + b.nz * b.hw;
      const va = a.dist / 36;
      const vb = b.dist / 36;

      // CCW upward (+Y) facing ribbon quad
      pushWVert(laX, a.y, laZ, 0, va);
      pushWVert(raX, a.y, raZ, 1, va);
      pushWVert(lbX, b.y, lbZ, 0, vb);

      pushWVert(raX, a.y, raZ, 1, va);
      pushWVert(rbX, b.y, rbZ, 1, vb);
      pushWVert(lbX, b.y, lbZ, 0, vb);
    }

    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.BufferAttribute(waterPos, 3));
    waterGeo.setAttribute('normal', new THREE.BufferAttribute(waterNorm, 3));
    waterGeo.setAttribute('uv', new THREE.BufferAttribute(waterUv, 2));
    waterGeo.computeBoundingSphere();
    const waterMesh = new THREE.Mesh(waterGeo, this.canalWaterMat);
    waterMesh.receiveShadow = true;
    this.root.add(waterMesh);
    this.disposables.push(waterGeo);

    // 1b. Subdivided emerald-green grassy linear park strips (~9m × 5.5m grid, +0.055m below asphalt)
    {
      const longSteps = 2;
      const transSteps = 3;
      const wellingtonBridgeS = projectPointOntoCanalArcLength(stations, 832.0, 1638.0);
      const wellingtonRoadS = projectPointOntoCanalArcLength(stations, 830.6, 1639.0);
      const getBankWidth = (hw: number): number => {
        if (hw <= 6.0) return 4.0;
        if (hw >= 14.0) return 16.5;
        return 4.0 + ((hw - 6.0) / 8.0) * (16.5 - 4.0);
      };

      const maxVerts = Math.max(1, segCount - 1) * 2 * longSteps * transSteps * 6;
      const bankPos = new Float32Array(maxVerts * 3);
      const bankNorm = new Float32Array(maxVerts * 3);
      const bankUv = new Float32Array(maxVerts * 2);
      let bp = 0;
      let bu = 0;
      const pushBVert = (x: number, y: number, z: number): void => {
        bankPos[bp] = x;
        bankPos[bp + 1] = y;
        bankPos[bp + 2] = z;
        bankNorm[bp] = 0;
        bankNorm[bp + 1] = 1;
        bankNorm[bp + 2] = 0;
        bp += 3;
        bankUv[bu] = x / 14;
        bankUv[bu + 1] = z / 14;
        bu += 2;
      };

      const sampleBankPoint = (
        a: LachineCanalStation,
        b: LachineCanalStation,
        u: number,
        side: number,
        v: number,
      ): [number, number, number] => {
        const cx = a.x + (b.x - a.x) * u;
        const cz = a.z + (b.z - a.z) * u;
        const hw = a.hw + (b.hw - a.hw) * u;
        let nx = a.nx + (b.nx - a.nx) * u;
        let nz = a.nz + (b.nz - a.nz) * u;
        const nLen = Math.hypot(nx, nz) || 1;
        nx /= nLen;
        nz /= nLen;
        const stripW = getBankWidth(hw);
        const offInner = side * (hw + 1.2);
        const offOuter = side * (hw + 1.2 + stripW);
        const sMin = Math.min(offInner, offOuter);
        const sMax = Math.max(offInner, offOuter);
        const off = sMin + (sMax - sMin) * v;
        const px = cx + nx * off;
        const pz = cz + nz * off;
        const py = this.terrain.getHeight(px, pz) + 0.055;
        return [px, py, pz];
      };

      for (let i = 0; i < segCount - 1; i++) {
        const a = stations[i];
        const b = stations[i + 1];
        for (let lu = 0; lu < longSteps; lu++) {
          const u0 = lu / longSteps;
          const u1 = (lu + 1) / longSteps;
          const uMid = (u0 + u1) * 0.5;
          const midS = a.dist + (b.dist - a.dist) * uMid;
          const midX = a.x + (b.x - a.x) * uMid;
          const midZ = a.z + (b.z - a.z) * uMid;
          // Skip emerald grass across the Rue Wellington road crossing corridor (±12m)
          if (
            Math.abs(midS - wellingtonBridgeS) < 12.0 ||
            Math.abs(midS - wellingtonRoadS) < 12.0 ||
            Math.hypot(midX - 832.0, midZ - 1638.0) < 12.0
          ) {
            continue;
          }

          for (const side of [-1, 1]) {
            for (let lv = 0; lv < transSteps; lv++) {
              const v0 = lv / transSteps;
              const v1 = (lv + 1) / transSteps;
              const p00 = sampleBankPoint(a, b, u0, side, v0);
              const p01 = sampleBankPoint(a, b, u0, side, v1);
              const p10 = sampleBankPoint(a, b, u1, side, v0);
              const p11 = sampleBankPoint(a, b, u1, side, v1);

              // CCW upward (+Y) triangles (v increases along +N, u increases along +T)
              pushBVert(p00[0], p00[1], p00[2]);
              pushBVert(p01[0], p01[1], p01[2]);
              pushBVert(p10[0], p10[1], p10[2]);

              pushBVert(p01[0], p01[1], p01[2]);
              pushBVert(p11[0], p11[1], p11[2]);
              pushBVert(p10[0], p10[1], p10[2]);
            }
          }
        }
      }

      const bankGeo = new THREE.BufferGeometry();
      bankGeo.setAttribute('position', new THREE.BufferAttribute(bankPos.subarray(0, bp), 3));
      bankGeo.setAttribute('normal', new THREE.BufferAttribute(bankNorm.subarray(0, bp), 3));
      bankGeo.setAttribute('uv', new THREE.BufferAttribute(bankUv.subarray(0, bu), 2));
      bankGeo.computeBoundingSphere();
      const bankMesh = new THREE.Mesh(bankGeo, this.canalParkMat);
      bankMesh.receiveShadow = true;
      this.root.add(bankMesh);
      this.disposables.push(bankGeo);
    }

    // 2. Dressed Montreal greystone canal retaining walls + western headwall + clean bridge/lock gaps
    const stoneWallParts: THREE.BufferGeometry[] = [];
    const stoneCopingParts: THREE.BufferGeometry[] = [];
    const canalIronParts: THREE.BufferGeometry[] = [];

    // Close the western terminus cleanly at stations[0] so the canal doesn't end in an open knife-edge
    {
      const st0 = stations[0];
      const hw0 = st0.hw + 0.6;
      const pL = new THREE.Vector3(st0.x - st0.nx * hw0, st0.y + 1.04, st0.z - st0.nz * hw0);
      const pR = new THREE.Vector3(st0.x + st0.nx * hw0, st0.y + 1.04, st0.z + st0.nz * hw0);
      stoneWallParts.push(makeDeckSpan(pL, pR, 1.15, 1.26));
      stoneCopingParts.push(
        makeDeckSpan(
          new THREE.Vector3(pL.x, st0.y + 1.22, pL.z),
          new THREE.Vector3(pR.x, st0.y + 1.22, pR.z),
          1.4,
          0.22,
        ),
      );
    }

    // Exact arc-length wall exclusion intervals: Écluse Saint-Gabriel (±17.5m), Pont/Rue Wellington (±11.5m), Rue des Seigneurs (±6m)
    const rawWallGaps: Array<{ start: number; end: number }> = [];
    {
      const lockS = projectPointOntoCanalArcLength(
        stations,
        ECLUSE_SAINT_GABRIEL.x,
        ECLUSE_SAINT_GABRIEL.z,
      );
      rawWallGaps.push({
        start: lockS - ECLUSE_SAINT_GABRIEL.wallGapRadiusM,
        end: lockS + ECLUSE_SAINT_GABRIEL.wallGapRadiusM,
      });

      const seigneursCrossS = projectPointOntoCanalArcLength(stations, 142.0, 2180.0);
      rawWallGaps.push({ start: seigneursCrossS - 6.0, end: seigneursCrossS + 6.0 });

      for (const b of LACHINE_CANAL_BRIDGES) {
        if (!b.pauseVisualWall) continue;
        const bs = projectPointOntoCanalArcLength(stations, b.x, b.z);
        rawWallGaps.push({ start: bs - 11.5, end: bs + 11.5 });
      }
      rawWallGaps.sort((g0, g1) => g0.start - g1.start);
    }

    const mergedWallGaps: Array<{ start: number; end: number }> = [];
    for (const g of rawWallGaps) {
      const prev = mergedWallGaps[mergedWallGaps.length - 1];
      if (prev && g.start <= prev.end + 0.1) {
        prev.end = Math.max(prev.end, g.end);
      } else {
        mergedWallGaps.push({ start: g.start, end: g.end });
      }
    }

    const lerpCanalPt = (
      a: LachineCanalStation,
      b: LachineCanalStation,
      t: number,
      side: number,
    ): { x: number; y: number; z: number } => {
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const y = a.y + (b.y - a.y) * t;
      const hw = a.hw + (b.hw - a.hw) * t;
      let nx = a.nx + (b.nx - a.nx) * t;
      let nz = a.nz + (b.nz - a.nz) * t;
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;
      const off = side * (hw + 0.6);
      return { x: x + nx * off, y, z: z + nz * off };
    };

    for (let i = 0; i < segCount - 1; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      const segSpan = b.dist - a.dist;
      if (segSpan <= 1e-4) continue;

      // Subtract merged exclusion gaps from [a.dist, b.dist] so wall cuts land flush at lock & bridges
      let spans: Array<[number, number]> = [[a.dist, b.dist]];
      for (const gap of mergedWallGaps) {
        if (gap.end <= a.dist || gap.start >= b.dist) continue;
        const nextSpans: Array<[number, number]> = [];
        for (const [s0, s1] of spans) {
          if (gap.end <= s0 || gap.start >= s1) {
            nextSpans.push([s0, s1]);
          } else {
            if (gap.start > s0) nextSpans.push([s0, gap.start]);
            if (gap.end < s1) nextSpans.push([gap.end, s1]);
          }
        }
        spans = nextSpans;
        if (spans.length === 0) break;
      }

      for (const [s0, s1] of spans) {
        if (s1 - s0 < 0.25) continue;
        const t0 = (s0 - a.dist) / segSpan;
        const t1 = (s1 - a.dist) / segSpan;
        for (const side of [-1, 1]) {
          const w0 = lerpCanalPt(a, b, t0, side);
          const w1 = lerpCanalPt(a, b, t1, side);
          const p0 = new THREE.Vector3(w0.x, w0.y + 1.04, w0.z);
          const p1 = new THREE.Vector3(w1.x, w1.y + 1.04, w1.z);
          stoneWallParts.push(makeDeckSpan(p0, p1, 1.15, 1.26));

          const c0 = new THREE.Vector3(w0.x, w0.y + 1.22, w0.z);
          const c1 = new THREE.Vector3(w1.x, w1.y + 1.22, w1.z);
          stoneCopingParts.push(makeDeckSpan(c0, c1, 1.4, 0.22));

          // Historic cast-iron canal mooring bollards every other station when station start is clear
          if (i % 2 === 0 && t0 <= 0.001) {
            const bol = new THREE.CylinderGeometry(0.18, 0.24, 0.68, 8);
            bol.translate(w0.x, w0.y + 1.56, w0.z);
            canalIronParts.push(bol);
            const cap = new THREE.CylinderGeometry(0.24, 0.18, 0.14, 8);
            cap.translate(w0.x, w0.y + 1.93, w0.z);
            canalIronParts.push(cap);
          }
        }
      }
    }

    const greystoneMat = new THREE.MeshStandardMaterial({
      color: 0x9b978e,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.stonePbrTargets.push({ mat: greystoneMat, normalScale: 0.65 });
    const copingMat = new THREE.MeshStandardMaterial({
      color: 0xb1ada3,
      roughness: 0.84,
      metalness: 0.05,
    });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: 0x262b31,
      roughness: 0.52,
      metalness: 0.72,
    });

    const wallGeo = assignBoxUVs(mergeGeometries(stoneWallParts), 4.5);
    const copingGeo = mergeGeometries(stoneCopingParts);
    const wallMesh = new THREE.Mesh(wallGeo, greystoneMat);
    wallMesh.receiveShadow = true;
    const copingMesh = new THREE.Mesh(copingGeo, copingMat);
    this.root.add(wallMesh, copingMesh);
    this.disposables.push(wallGeo, copingGeo, greystoneMat, copingMat, darkIronMat);

    // 3. Écluse Saint-Gabriel (Historic Timber Lock Gates) flush on canal centerline (266.0, 2085.0)
    {
      const st = sampleLachineCanalNearest(
        ECLUSE_SAINT_GABRIEL.x,
        ECLUSE_SAINT_GABRIEL.z,
        stations,
      );
      const lockGrp = new THREE.Group();
      lockGrp.position.set(st.centerX, st.waterY, st.centerZ);
      // Local +X runs downstream along canal tangent (tx, tz); local +Z runs across canal (nx, nz)
      lockGrp.rotation.y = -Math.atan2(st.tz, st.tx);

      const lockStoneParts: THREE.BufferGeometry[] = [];
      const timberParts: THREE.BufferGeometry[] = [];
      const lockIronParts: THREE.BufferGeometry[] = [];
      const lockHalfW = st.hw; // Inner water face sits 100% flush with ±st.hw canal walls
      const pierLen = ECLUSE_SAINT_GABRIEL.wallGapRadiusM * 2; // 35.0m matches ±17.5m wall gap flush!

      // Massive dressed-stone lock chamber piers framing both banks (inner face flush at ±lockHalfW)
      for (const side of [-1, 1]) {
        const pier = new THREE.BoxGeometry(pierLen, 2.3, 4.8);
        pier.translate(0, 0.95, side * (lockHalfW + 2.4));
        lockStoneParts.push(pier);

        const cap = new THREE.BoxGeometry(pierLen + 0.6, 0.35, 5.3);
        cap.translate(0, 2.18, side * (lockHalfW + 2.4));
        lockStoneParts.push(cap);
      }

      // Twin V-shaped historic dark-oak mitre lock gates anchored flush to the pier faces (±lockHalfW)
      for (const gateX of [-12.0, 12.0]) {
        const mitreApexX = gateX - 5.2; // Chevron pointing upstream against water pressure
        for (const side of [-1, 1]) {
          const hinge = new THREE.Vector3(gateX, 0, side * lockHalfW);
          const apex = new THREE.Vector3(mitreApexX, 0, 0);
          const leafVec = new THREE.Vector3().subVectors(apex, hinge);
          const leafLen = leafVec.length();
          const leafYaw = -Math.atan2(leafVec.z, leafVec.x);
          const mid = new THREE.Vector3().addVectors(hinge, apex).multiplyScalar(0.5);

          // Heavy oak timber leaf wall
          const leaf = new THREE.BoxGeometry(leafLen, 2.55, 0.72);
          leaf.rotateY(leafYaw);
          leaf.translate(mid.x, 1.15, mid.z);
          timberParts.push(leaf);

          // Top wooden lock-keeper footwalk deck
          const walk = new THREE.BoxGeometry(leafLen, 0.16, 1.35);
          walk.rotateY(leafYaw);
          walk.translate(mid.x, 2.5, mid.z);
          timberParts.push(walk);

          // Iconic cantilevered balance beam extending past the hinge onto the stone pier
          const beamDir = leafVec.clone().normalize();
          const beamOuter = hinge.clone().addScaledVector(beamDir, -7.2);
          beamOuter.y = 3.05;
          const beamInner = hinge.clone().addScaledVector(beamDir, 2.6);
          beamInner.y = 2.65;
          timberParts.push(makeBeam(beamOuter, beamInner, 0.42, 0.48));

          // Forged-iron hinge straps, sluice cranks & walkway railings
          lockIronParts.push(
            makeBeam(
              new THREE.Vector3(hinge.x, 0.4, hinge.z),
              new THREE.Vector3(hinge.x, 2.9, hinge.z),
              0.3,
              0.3,
            ),
          );
          const rail0 = new THREE.Vector3(hinge.x, 3.35, hinge.z);
          const rail1 = new THREE.Vector3(apex.x, 3.35, apex.z);
          lockIronParts.push(makeBeam(rail0, rail1, 0.08, 0.08));
          // Vertical sluice-gate crank rod at mid-leaf
          lockIronParts.push(
            makeBeam(
              new THREE.Vector3(mid.x, 2.5, mid.z),
              new THREE.Vector3(mid.x, 3.65, mid.z),
              0.12,
              0.12,
            ),
          );
          const wheel = new THREE.TorusGeometry(0.32, 0.06, 6, 12);
          wheel.translate(mid.x, 3.65, mid.z);
          lockIronParts.push(wheel);
        }
      }

      const timberMat = new THREE.MeshStandardMaterial({
        color: 0x3f2d21,
        roughness: 0.9,
        metalness: 0.05,
      });
      const lsGeo = assignBoxUVs(mergeGeometries(lockStoneParts), 4.5);
      const ltGeo = mergeGeometries(timberParts);
      const liGeo = mergeGeometries(lockIronParts);
      lockGrp.add(
        new THREE.Mesh(lsGeo, greystoneMat),
        new THREE.Mesh(ltGeo, timberMat),
        new THREE.Mesh(liGeo, darkIronMat),
      );
      this.root.add(lockGrp);
      this.disposables.push(lsGeo, ltGeo, liGeo, timberMat);
    }

    // 4. Twin-Pier Terrain-Grounded Arched Footbridges matching `evaluateArchedBridgeLocalDeckY`
    const buildCanalFootbridge = (
      spec: CanalBridgeSpec,
      style: {
        archHex: number;
        secondaryHex: number;
        deckHex: number;
        hangingLanterns: boolean;
      },
    ): void => {
      const st = sampleLachineCanalNearest(spec.x, spec.z, stations);
      const halfSpan = st.hw + 4.25; // Matches `lachineCanal.ts` getFootbridgeFrames() verbatim
      const span = halfSpan * 2;
      const deckClearance = spec.deckClearanceM;
      const deckW = spec.deckWidthM;
      const halfW = deckW * 0.5;
      const archHeight = spec.archHeightM;

      const grp = new THREE.Group();
      grp.position.set(st.centerX, st.waterY, st.centerZ);
      // Local +X spans perpendicular across the canal along (nx, nz)
      grp.rotation.y = -Math.atan2(st.nz, st.nx);

      const archParts: THREE.BufferGeometry[] = [];
      const trimParts: THREE.BufferGeometry[] = [];
      const deckParts: THREE.BufferGeometry[] = [];
      const lightParts: THREE.BufferGeometry[] = [];

      const getDeckY = (u: number): number =>
        evaluateArchedBridgeLocalDeckY(Math.abs(u), halfSpan, deckClearance);

      // Parabolic bowstring arch profile
      const getArchY = (u: number): number => {
        const t = Math.min(1, Math.abs(u) / halfSpan);
        return 1.35 + (archHeight - 1.35) * (1 - t * t);
      };

      const steps = 14;
      const stepLen = span / steps;
      const endDeckY = getDeckY(halfSpan);

      // Twin flanking masonry piers (leaving the full deckW walkway 100% unobstructed!) + terrain-grounded approach ramps
      for (const end of [-1, 1]) {
        const pierH = endDeckY + 0.9;
        for (const side of [-1, 1]) {
          const pier = new THREE.BoxGeometry(3.6, pierH, 1.3);
          pier.translate(end * (halfSpan + 1.2), pierH * 0.5 - 0.2, side * (halfW + 0.75));
          trimParts.push(pier);
        }

        // Under-deck support sill capped strictly below deck underside (y = endDeckY - 0.35)
        const sillTopY = Math.max(0.4, endDeckY - 0.35);
        const sill = new THREE.BoxGeometry(3.2, sillTopY + 0.2, deckW + 0.4);
        sill.translate(end * (halfSpan + 1.2), (sillTopY - 0.2) * 0.5, 0);
        trimParts.push(sill);

        // Terrain-grounded approach ramp down to bank path (exact match to sampleLachineBridgeDeckY)
        const tipDist = halfSpan + 11.0;
        const tipX = st.centerX + st.nx * end * tipDist;
        const tipZ = st.centerZ + st.nz * end * tipDist;
        const tipLocalY = Math.max(0.08, this.terrain.getHeight(tipX, tipZ) + 0.08 - st.waterY);
        deckParts.push(
          makeDeckSpan(
            new THREE.Vector3(end * halfSpan, endDeckY, 0),
            new THREE.Vector3(end * tipDist, tipLocalY, 0),
            deckW,
            0.36,
          ),
        );
        for (const side of [-1, 1]) {
          const z = side * halfW;
          trimParts.push(
            makeBeam(
              new THREE.Vector3(end * halfSpan, endDeckY + 1.15, z),
              new THREE.Vector3(end * tipDist, tipLocalY + 1.15, z),
              0.1,
              0.1,
            ),
          );
          trimParts.push(
            makeBeam(
              new THREE.Vector3(end * tipDist, tipLocalY, z),
              new THREE.Vector3(end * tipDist, tipLocalY + 1.15, z),
              0.12,
              0.12,
            ),
          );
        }
      }

      for (let i = 0; i < steps; i++) {
        const u0 = -halfSpan + i * stepLen;
        const u1 = u0 + stepLen;
        const d0 = getDeckY(u0);
        const d1 = getDeckY(u1);
        const a0 = getArchY(u0);
        const a1 = getArchY(u1);

        // Timber/asphalt pedestrian walkway deck span
        deckParts.push(
          makeDeckSpan(new THREE.Vector3(u0, d0, 0), new THREE.Vector3(u1, d1, 0), deckW, 0.42),
        );

        for (const side of [-1, 1]) {
          const z = side * halfW;
          const zArch = side * (halfW + 0.22);

          // Twin parabolic main steel arch ribs
          archParts.push(
            makeBeam(
              new THREE.Vector3(u0, a0, zArch),
              new THREE.Vector3(u1, a1, zArch),
              0.52,
              0.46,
            ),
          );
          // Lower chord deck girder & safety handrail
          trimParts.push(
            makeBeam(
              new THREE.Vector3(u0, d0 - 0.12, z),
              new THREE.Vector3(u1, d1 - 0.12, z),
              0.28,
              0.36,
            ),
          );
          trimParts.push(
            makeBeam(
              new THREE.Vector3(u0, d0 + 1.15, z),
              new THREE.Vector3(u1, d1 + 1.15, z),
              0.1,
              0.1,
            ),
          );

          // Vertical & subtle diagonal truss hanger rods connecting arch to deck
          if (i > 0 && a0 > d0 + 0.35) {
            trimParts.push(
              makeBeam(
                new THREE.Vector3(u0, d0, zArch),
                new THREE.Vector3(u0, a0, zArch),
                0.14,
                0.14,
              ),
            );
            if (i < steps - 1 && a1 > d1 + 0.4) {
              trimParts.push(
                makeBeam(
                  new THREE.Vector3(u0, d0 + 0.1, zArch),
                  new THREE.Vector3(u1, a1 - 0.1, zArch),
                  0.09,
                  0.09,
                ),
              );
            }
          }

          // Glowing warm bollards (Seigneurs/Hall) or hanging lanterns (Wellington)
          if (i % 2 === 1) {
            if (style.hangingLanterns) {
              const post = new THREE.BoxGeometry(0.14, 2.75, 0.14);
              post.translate(u0, d0 + 1.38, z);
              trimParts.push(post);
              const lamp = new THREE.SphereGeometry(0.24, 8, 6);
              lamp.translate(u0, d0 + 2.8, z - side * 0.24);
              lightParts.push(lamp);
            } else {
              const bollardPost = new THREE.CylinderGeometry(0.11, 0.13, 0.95, 8);
              bollardPost.translate(u0, d0 + 0.48, z - side * 0.15);
              trimParts.push(bollardPost);
              const bollardGlow = new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8);
              bollardGlow.translate(u0, d0 + 1.05, z - side * 0.15);
              lightParts.push(bollardGlow);
            }
          }
        }

        // Overhead cross-portal bracing between arches across upper center
        if (i >= 3 && i <= steps - 3 && a0 > d0 + 2.8) {
          archParts.push(
            makeBeam(
              new THREE.Vector3(u0, a0, -(halfW + 0.22)),
              new THREE.Vector3(u0, a0, halfW + 0.22),
              0.32,
              0.32,
            ),
          );
          if (i < steps - 3) {
            archParts.push(
              makeBeam(
                new THREE.Vector3(u0, a0, -(halfW + 0.22)),
                new THREE.Vector3(u1, a1, halfW + 0.22),
                0.18,
                0.18,
              ),
            );
          }
        }
      }

      const archMat = new THREE.MeshStandardMaterial({
        color: style.archHex,
        roughness: 0.36,
        metalness: 0.56,
      });
      const trimMat = new THREE.MeshStandardMaterial({
        color: style.secondaryHex,
        roughness: 0.48,
        metalness: 0.58,
      });
      const deckMat = new THREE.MeshStandardMaterial({
        color: style.deckHex,
        roughness: 0.86,
        metalness: 0.04,
      });

      const aGeo = mergeGeometries(archParts);
      const tGeo = mergeGeometries(trimParts);
      const dGeo = mergeGeometries(deckParts);
      const lGeo = mergeGeometries(lightParts);
      grp.add(
        new THREE.Mesh(aGeo, archMat),
        new THREE.Mesh(tGeo, trimMat),
        new THREE.Mesh(dGeo, deckMat),
        new THREE.Mesh(lGeo, this.warmLanternMat),
      );
      this.root.add(grp);
      this.disposables.push(aGeo, tGeo, dGeo, lGeo, archMat, trimMat, deckMat);
    };

    for (const bridgeSpec of LACHINE_CANAL_BRIDGES) {
      if (!bridgeSpec.isArchedFootbridge) continue;
      if (bridgeSpec.id === 'passerelle-wellington') {
        // Pont / Passerelle Wellington (832, 1638): signature red-oxide / charcoal steel arch & warm lanterns
        buildCanalFootbridge(bridgeSpec, {
          archHex: 0xa63a2b,
          secondaryHex: 0x2c333c,
          deckHex: 0x6f6860,
          hangingLanterns: true,
        });
      } else {
        // Passerelle des Seigneurs / Hall (342, 2036): white / steel-blue parabolic bowstring arch & cedar deck
        buildCanalFootbridge(bridgeSpec, {
          archHex: 0xdce8f4,
          secondaryHex: 0x4f789a,
          deckHex: 0x9b724a,
          hangingLanterns: false,
        });
      }
    }

    // 5. 10 Re-Aligned Colorful Moored Kayaks & Pedal Boats (with 2 hero boats in spawn sightline!)
    {
      const boatSpecs: Array<{
        x: number;
        z: number;
        lateralOffset: number;
        isPedal: boolean;
        color: number;
        yawJitter: number;
      }> = [
        { x: 365, z: 2016, lateralOffset: -8.5, isPedal: false, color: 0x1da1f2, yawJitter: 0.14 },
        { x: 415, z: 1966, lateralOffset: -9.5, isPedal: true, color: 0xffd12b, yawJitter: -0.08 },
        { x: 465, z: 1924, lateralOffset: 7.5, isPedal: false, color: 0xff6b35, yawJitter: 0.22 },
        { x: 520, z: 1878, lateralOffset: -8.2, isPedal: true, color: 0xe63946, yawJitter: 0.06 },
        { x: 575, z: 1833, lateralOffset: 6.0, isPedal: false, color: 0x2ec4b6, yawJitter: -0.18 },
        { x: 635, z: 1785, lateralOffset: -9.5, isPedal: false, color: 0x8ac926, yawJitter: 0.12 },
        { x: 695, z: 1738, lateralOffset: 8.5, isPedal: true, color: 0xffca18, yawJitter: -0.15 },
        { x: 745, z: 1702, lateralOffset: -9.0, isPedal: false, color: 0xff4d6d, yawJitter: 0.18 },
        { x: 775, z: 1680, lateralOffset: -8.0, isPedal: true, color: 0xffd12b, yawJitter: -0.1 },
        { x: 805, z: 1658, lateralOffset: 8.0, isPedal: false, color: 0x2ec4b6, yawJitter: 0.08 },
      ];

      // Sleek pointed kayak hull (local +X bow-stern)
      const kayakHullGeo = new THREE.CylinderGeometry(0.45, 0.45, 3.8, 8);
      kayakHullGeo.rotateZ(Math.PI / 2);
      kayakHullGeo.scale(1.0, 0.42, 0.78);
      const kayakTopGeo = new THREE.BoxGeometry(1.1, 0.18, 0.52);
      kayakTopGeo.translate(0, 0.2, 0);

      // Wide pontoon pedal-boat hull + shade canopy top
      const pedalHullGeo = new THREE.BoxGeometry(3.4, 0.56, 1.95);
      pedalHullGeo.translate(0, 0.18, 0);
      const canopyParts: THREE.BufferGeometry[] = [];
      const canopyRoof = new THREE.BoxGeometry(2.05, 0.12, 1.85);
      canopyRoof.translate(-0.15, 1.55, 0);
      canopyParts.push(canopyRoof);
      for (const sx of [-0.95, 0.65]) {
        for (const sz of [-0.78, 0.78]) {
          const strut = new THREE.CylinderGeometry(0.035, 0.035, 1.15, 6);
          strut.translate(sx, 0.96, sz);
          canopyParts.push(strut);
        }
      }
      const pedalTopGeo = mergeGeometries(canopyParts);

      const boatHullMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.34,
        metalness: 0.08,
      });
      const boatAccentMat = new THREE.MeshStandardMaterial({
        color: 0xf5f7fa,
        roughness: 0.5,
        metalness: 0.1,
      });

      const kayakCount = boatSpecs.filter((b) => !b.isPedal).length;
      const pedalCount = boatSpecs.filter((b) => b.isPedal).length;

      const kayakHullInst = new THREE.InstancedMesh(kayakHullGeo, boatHullMat, kayakCount);
      const kayakTopInst = new THREE.InstancedMesh(kayakTopGeo, boatAccentMat, kayakCount);
      const pedalHullInst = new THREE.InstancedMesh(pedalHullGeo, boatHullMat, pedalCount);
      const pedalTopInst = new THREE.InstancedMesh(pedalTopGeo, boatAccentMat, pedalCount);

      let kIdx = 0;
      let pIdx = 0;
      const tmpCol = new THREE.Color();

      boatSpecs.forEach((b, globalIdx) => {
        const st = sampleLachineCanalNearest(b.x, b.z, stations);
        const bx = st.centerX + st.nx * b.lateralOffset;
        const bz = st.centerZ + st.nz * b.lateralOffset;
        const baseY = st.waterY + 0.06;
        const yaw = -Math.atan2(st.tz, st.tx) + b.yawJitter;

        this.boatDummy.position.set(bx, baseY, bz);
        this.boatDummy.rotation.set(0, yaw, 0);
        this.boatDummy.updateMatrix();
        tmpCol.setHex(b.color);

        if (b.isPedal) {
          pedalHullInst.setMatrixAt(pIdx, this.boatDummy.matrix);
          pedalHullInst.setColorAt(pIdx, tmpCol);
          pedalTopInst.setMatrixAt(pIdx, this.boatDummy.matrix);
          this.canalBoats.push({
            mesh: pedalHullInst,
            topMesh: pedalTopInst,
            index: pIdx,
            x: bx,
            baseY,
            z: bz,
            yaw,
            phase: globalIdx,
            bobAmp: 0.075,
          });
          pIdx++;
        } else {
          kayakHullInst.setMatrixAt(kIdx, this.boatDummy.matrix);
          kayakHullInst.setColorAt(kIdx, tmpCol);
          kayakTopInst.setMatrixAt(kIdx, this.boatDummy.matrix);
          this.canalBoats.push({
            mesh: kayakHullInst,
            topMesh: kayakTopInst,
            index: kIdx,
            x: bx,
            baseY,
            z: bz,
            yaw,
            phase: globalIdx,
            bobAmp: 0.095,
          });
          kIdx++;
        }
      });

      kayakHullInst.instanceMatrix.needsUpdate = true;
      kayakTopInst.instanceMatrix.needsUpdate = true;
      pedalHullInst.instanceMatrix.needsUpdate = true;
      pedalTopInst.instanceMatrix.needsUpdate = true;
      if (kayakHullInst.instanceColor) kayakHullInst.instanceColor.needsUpdate = true;
      if (pedalHullInst.instanceColor) pedalHullInst.instanceColor.needsUpdate = true;

      this.boatInstMeshes.push(kayakHullInst, kayakTopInst, pedalHullInst, pedalTopInst);
      this.root.add(kayakHullInst, kayakTopInst, pedalHullInst, pedalTopInst);
      this.disposables.push(
        kayakHullGeo,
        kayakTopGeo,
        pedalHullGeo,
        pedalTopGeo,
        boatHullMat,
        boatAccentMat,
        kayakHullInst,
        kayakTopInst,
        pedalHullInst,
        pedalTopInst,
      );
    }

    // 6. Atwater Market Art-Deco Clock Tower (Marché Atwater) relocated to verified open plaza (-655.0, 2660.0)
    {
      const ax = -655.0;
      const az = 2660.0;
      const ay = this.terrain.getHeight(ax, az);
      const grp = new THREE.Group();
      grp.position.set(ax, ay, az);
      // Aligned cleanly with Avenue Atwater & Rue De Lévis
      grp.rotation.y = 0.72;

      const brickParts: THREE.BufferGeometry[] = [];
      const trimParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];

      // Grounded stone market apron slab (top at +0.26m, skirt down to -0.46m so sloped corners stay grounded)
      const apronSlab = new THREE.BoxGeometry(40, 0.72, 28);
      apronSlab.translate(0, -0.1, 0);
      trimParts.push(apronSlab);

      // Cream-brick Art-Deco market hall flanking wings + central stepped pavilion
      const baseHall = new THREE.BoxGeometry(34, 11.5, 22);
      baseHall.translate(0, 5.75, 0);
      brickParts.push(baseHall);

      const cornice = new THREE.BoxGeometry(35.2, 1.0, 23.2);
      cornice.translate(0, 11.8, 0);
      trimParts.push(cornice);

      // Art-Deco stepped central square brick clock tower rising to y = 29m
      const towerLower = new THREE.BoxGeometry(10.8, 12.5, 10.8);
      towerLower.translate(0, 17.5, 0);
      brickParts.push(towerLower);

      const towerMidTrim = new THREE.BoxGeometry(11.4, 0.85, 11.4);
      towerMidTrim.translate(0, 23.8, 0);
      trimParts.push(towerMidTrim);

      const towerClockStage = new THREE.BoxGeometry(9.2, 5.6, 9.2);
      towerClockStage.translate(0, 26.8, 0);
      brickParts.push(towerClockStage);

      // Corner Art-Deco stone pilasters framing the clock tower
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pil = new THREE.BoxGeometry(1.3, 18.2, 1.3);
          pil.translate(sx * 4.7, 20.4, sz * 4.7);
          trimParts.push(pil);
        }
      }

      // Iconic oxidized green-copper Art-Deco stepped cap, lantern & spire reaching 38m!
      const roofWing = new THREE.BoxGeometry(32, 1.6, 19.5);
      roofWing.translate(0, 12.9, 0);
      copperParts.push(roofWing);

      // Market green awnings along front/back stalls
      for (const sz of [-1, 1]) {
        const awning = new THREE.BoxGeometry(30, 0.35, 3.2);
        awning.rotateX(sz * 0.24);
        awning.translate(0, 4.4, sz * 12.2);
        copperParts.push(awning);
      }

      const copperCollar = new THREE.BoxGeometry(9.8, 1.2, 9.8);
      copperCollar.translate(0, 30.1, 0);
      copperParts.push(copperCollar);

      const copperLantern = new THREE.CylinderGeometry(3.2, 4.4, 4.0, 4);
      copperLantern.rotateY(Math.PI / 4);
      copperLantern.translate(0, 32.7, 0);
      copperParts.push(copperLantern);

      const copperSpire = new THREE.ConeGeometry(2.5, 3.8, 4);
      copperSpire.rotateY(Math.PI / 4);
      copperSpire.translate(0, 36.4, 0);
      copperParts.push(copperSpire);

      const finial = new THREE.CylinderGeometry(0.14, 0.22, 1.8, 6);
      finial.translate(0, 38.0, 0);
      copperParts.push(finial);

      // Warm lit Art-Deco tall market arched windows on ground & tower sides
      for (const sx of [-11, -5.5, 5.5, 11]) {
        for (const sz of [-1, 1]) {
          const w = new THREE.BoxGeometry(2.8, 4.4, 0.3);
          w.translate(sx, 7.6, sz * 11.05);
          winParts.push(w);
        }
      }
      for (const side of [0, 1, 2, 3]) {
        const a = (side * Math.PI) / 2;
        const tw = new THREE.BoxGeometry(2.1, 6.2, 0.3);
        tw.rotateY(a);
        tw.translate(Math.sin(a) * 5.45, 18.2, Math.cos(a) * 5.45);
        winParts.push(tw);
      }

      const brickMat = new THREE.MeshStandardMaterial({ color: 0xe5d3b0, roughness: 0.86 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xcfc1a3, roughness: 0.82 });
      const copperMat = new THREE.MeshStandardMaterial({
        color: 0x458b76,
        roughness: 0.44,
        metalness: 0.38,
      });

      const bGeo = mergeGeometries(brickParts);
      const tGeo = mergeGeometries(trimParts);
      const cGeo = mergeGeometries(copperParts);
      const wGeo = mergeGeometries(winParts);
      grp.add(
        new THREE.Mesh(bGeo, brickMat),
        new THREE.Mesh(tGeo, trimMat),
        new THREE.Mesh(cGeo, copperMat),
        new THREE.Mesh(wGeo, this.stainedGlassMat),
      );

      // 4 glowing Art-Deco clock faces on all 4 sides of the clock stage (y = 26.8m)
      const clockTex = createClockFaceTexture(true);
      const clockMat = this.clockGlowMat.clone();
      clockMat.map = clockTex;
      clockMat.emissiveMap = clockTex;
      this.twilightGlowMats.push({ mat: clockMat, base: 0.28, boost: 1.45 });
      const clockFaceParts: THREE.BufferGeometry[] = [];
      for (let s = 0; s < 4; s++) {
        const ang = (s * Math.PI) / 2;
        const face = new THREE.CircleGeometry(2.75, 24);
        face.rotateY(ang);
        face.translate(Math.sin(ang) * 4.72, 26.8, Math.cos(ang) * 4.72);
        clockFaceParts.push(face);
      }
      const clockGeo = mergeGeometries(clockFaceParts, true);
      grp.add(new THREE.Mesh(clockGeo, clockMat));

      // Glowing Art-Deco MARCHÉ ATWATER banner cornice facing canal & Avenue Atwater
      const atwaterTex = createBannerTexture(
        [
          {
            text: 'MARCHÉ ATWATER',
            font: '800 48px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff6dc',
            glow: '#f2b84b',
            y: 52,
          },
          {
            text: 'CANAL DE LACHINE · 1933',
            font: '600 24px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#8fe3c5',
            y: 96,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: '#1d4037',
          bgBottom: '#132a24',
          borderColor: '#d9b566',
        },
      );
      const atwaterMat = new THREE.MeshBasicMaterial({ map: atwaterTex, toneMapped: false });
      this.marqueeMats.push(atwaterMat);
      const signGeo = new THREE.PlaneGeometry(14.5, 3.6);
      const signFront = new THREE.Mesh(signGeo, atwaterMat);
      signFront.position.set(0, 12.6, 11.75);
      const signBack = new THREE.Mesh(signGeo, atwaterMat);
      signBack.position.set(0, 12.6, -11.75);
      signBack.rotation.y = Math.PI;
      grp.add(signFront, signBack);

      this.root.add(grp);
      this.disposables.push(
        bGeo,
        tGeo,
        cGeo,
        wGeo,
        brickMat,
        trimMat,
        copperMat,
        clockTex,
        clockMat,
        clockGeo,
        atwaterTex,
        atwaterMat,
        signGeo,
      );
    }

    // 7. Re-Aligned Grassy Bank Picnic Blankets (+ coolers) & 2-Segment Griffintown Bistro String Lights
    {
      const picnicParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      const blanketPalette = [0xd94848, 0x5ab89d, 0xf2c14e, 0x7494ea, 0xe87ea1, 0x95d5b2];
      const coolerPalette = [0xe63946, 0x2a9d8f, 0x457b9d, 0xf4a261];

      // 14 verified zero-collision picnic blankets along north & south emerald canal park strips
      const picnicSpots: Array<{ x: number; z: number; bankOffset: number; yaw: number }> = [
        // North bank (10)
        { x: 360, z: 2020, bankOffset: -26.5, yaw: 0.35 },
        { x: 405, z: 1980, bankOffset: -28.0, yaw: -0.45 },
        { x: 448, z: 1938, bankOffset: -28.5, yaw: 0.8 },
        { x: 490, z: 1904, bankOffset: -29.0, yaw: 0.12 },
        { x: 532, z: 1868, bankOffset: -28.5, yaw: -0.6 },
        { x: 575, z: 1834, bankOffset: -29.0, yaw: 0.42 },
        { x: 618, z: 1798, bankOffset: -28.0, yaw: -0.2 },
        { x: 660, z: 1765, bankOffset: -28.5, yaw: 0.95 },
        { x: 718, z: 1720, bankOffset: -27.5, yaw: 0.15 },
        { x: 752, z: 1695, bankOffset: -27.0, yaw: -0.7 },
        // South bank (4)
        { x: 410, z: 1972, bankOffset: 28.5, yaw: 0.5 },
        { x: 485, z: 1906, bankOffset: 29.5, yaw: -0.35 },
        { x: 565, z: 1840, bankOffset: 28.5, yaw: 0.25 },
        { x: 725, z: 1715, bankOffset: 28.5, yaw: -0.8 },
      ];

      picnicSpots.forEach((sp, i) => {
        const st = sampleLachineCanalNearest(sp.x, sp.z, stations);
        const px = st.centerX + st.nx * sp.bankOffset;
        const pz = st.centerZ + st.nz * sp.bankOffset;
        const py = this.terrain.getHeight(px, pz) + 0.08;
        const mainCol = blanketPalette[i % blanketPalette.length];

        // Checkered quilt base + contrasting pastel center border
        const matBase = new THREE.BoxGeometry(2.8, 0.06, 2.2);
        matBase.rotateY(sp.yaw);
        matBase.translate(px, py, pz);
        picnicParts.push({ geo: matBase, color: mainCol });

        const stripeA = new THREE.BoxGeometry(2.4, 0.07, 0.55);
        stripeA.rotateY(sp.yaw);
        stripeA.translate(px, py + 0.01, pz);
        picnicParts.push({ geo: stripeA, color: 0xfbf8f1 });

        const stripeB = new THREE.BoxGeometry(0.55, 0.07, 1.9);
        stripeB.rotateY(sp.yaw);
        stripeB.translate(px, py + 0.01, pz);
        picnicParts.push({ geo: stripeB, color: 0xfbf8f1 });

        // Tiny retro picnic cooler + crisp white lid sitting on the corner of the mat
        const cx = px + Math.cos(sp.yaw) * 0.85;
        const cz = pz - Math.sin(sp.yaw) * 0.85;
        const coolerBody = new THREE.BoxGeometry(0.58, 0.42, 0.4);
        coolerBody.rotateY(sp.yaw + 0.25);
        coolerBody.translate(cx, py + 0.24, cz);
        picnicParts.push({ geo: coolerBody, color: coolerPalette[i % coolerPalette.length] });

        const coolerLid = new THREE.BoxGeometry(0.61, 0.09, 0.43);
        coolerLid.rotateY(sp.yaw + 0.25);
        coolerLid.translate(cx, py + 0.48, cz);
        picnicParts.push({ geo: coolerLid, color: 0xf8fafc });
      });

      const picnicGeo = mergeColoredGeometries(picnicParts);
      const picnicMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.9,
      });
      this.root.add(new THREE.Mesh(picnicGeo, picnicMat));
      this.disposables.push(picnicGeo, picnicMat);

      // 2-segment overhead bistro string lights along Griffintown's north waterfront promenade (zero basin/building collisions)
      const bistroStations: LachineCanalStation[] = stations.filter(
        (st) => (st.x >= 355 && st.x <= 565) || (st.x >= 695 && st.x <= 765),
      );
      const bulbPositions: THREE.Vector3[] = [];
      for (let i = 0; i < bistroStations.length; i++) {
        const st = bistroStations[i];
        const innerOff = -(st.hw + 2.4);
        const outerOff = -(st.hw + 8.8);
        const pIn = new THREE.Vector3(
          st.x + st.nx * innerOff,
          this.terrain.getHeight(st.x + st.nx * innerOff, st.z + st.nz * innerOff),
          st.z + st.nz * innerOff,
        );
        const pOut = new THREE.Vector3(
          st.x + st.nx * outerOff,
          this.terrain.getHeight(st.x + st.nx * outerOff, st.z + st.nz * outerOff),
          st.z + st.nz * outerOff,
        );
        const topIn = new THREE.Vector3(pIn.x, pIn.y + 4.5, pIn.z);
        const topOut = new THREE.Vector3(pOut.x, pOut.y + 4.5, pOut.z);

        // Dark iron bistro light poles flanking the Griffintown promenade
        canalIronParts.push(makeBeam(pIn, topIn, 0.14, 0.14));
        canalIronParts.push(makeBeam(pOut, topOut, 0.14, 0.14));

        // Cross-promenade catenary bistro string
        const crossSteps = 5;
        let prevPt = topIn;
        for (let k = 1; k <= crossSteps; k++) {
          const t = k / crossSteps;
          const pt = new THREE.Vector3().lerpVectors(topIn, topOut, t);
          pt.y -= Math.sin(t * Math.PI) * 0.48;
          canalIronParts.push(makeBeam(prevPt, pt, 0.04, 0.04));
          if (k < crossSteps) bulbPositions.push(pt.clone().add(new THREE.Vector3(0, -0.12, 0)));
          prevPt = pt;
        }

        // Diagonal zig-zag bistro string to next station ONLY within the same contiguous stretch (< 30m)
        if (i < bistroStations.length - 1) {
          const nst = bistroStations[i + 1];
          if (Math.hypot(nst.x - st.x, nst.z - st.z) < 30) {
            const nextOff = i % 2 === 0 ? -(nst.hw + 8.8) : -(nst.hw + 2.4);
            const nextStart = i % 2 === 0 ? topIn : topOut;
            const nxPt = nst.x + nst.nx * nextOff;
            const nzPt = nst.z + nst.nz * nextOff;
            const nextEnd = new THREE.Vector3(
              nxPt,
              this.terrain.getHeight(nxPt, nzPt) + 4.5,
              nzPt,
            );
            const diagSteps = 6;
            let prevD = nextStart;
            for (let k = 1; k <= diagSteps; k++) {
              const t = k / diagSteps;
              const pt = new THREE.Vector3().lerpVectors(nextStart, nextEnd, t);
              pt.y -= Math.sin(t * Math.PI) * 0.58;
              canalIronParts.push(makeBeam(prevD, pt, 0.035, 0.035));
              if (k < diagSteps) bulbPositions.push(pt.clone().add(new THREE.Vector3(0, -0.12, 0)));
              prevD = pt;
            }
          }
        }
      }

      if (bulbPositions.length > 0) {
        const bulbGeo = new THREE.SphereGeometry(0.16, 6, 5);
        const bulbInst = new THREE.InstancedMesh(bulbGeo, this.warmLanternMat, bulbPositions.length);
        const d = new THREE.Object3D();
        bulbPositions.forEach((p, idx) => {
          d.position.copy(p);
          d.updateMatrix();
          bulbInst.setMatrixAt(idx, d.matrix);
        });
        bulbInst.instanceMatrix.needsUpdate = true;
        this.root.add(bulbInst);
        this.disposables.push(bulbGeo, bulbInst);
      }
    }

    // Flush merged canal ironwork (mooring bollards + Griffintown bistro posts & cables)
    const ironGeo = mergeGeometries(canalIronParts);
    this.root.add(new THREE.Mesh(ironGeo, darkIronMat));
    this.disposables.push(ironGeo);
  }

  /**
   * 9. Montreal — "La ville aux cent clochers" (5 Iconic Sculpted Churches over exact Overture footprints):
   * - Notre-Dame Basilica (919.9, 58.8) — twin 69m Gothic towers, Rose Window, cobalt/gold triple portals
   * - Mary, Queen of the World Cathedral (-22.9, 644.5) — 77m verdigris-copper St. Peter's dome & portico
   * - Christ Church Cathedral (-166.7, 138.6) — 70m verdigris-copper Gothic needle spire & lancet windows
   * - St. Patrick's Basilica (239.3, 160.3) — 69m emerald-copper steeple & limestone clock tower
   * - Saint-Jean-Baptiste Church (-827.8, -1763.2) — Baroque-Revival twin 54m copper-domed bell towers
   */
  private buildMontrealChurches(): void {
    const greystoneMat = new THREE.MeshStandardMaterial({
      color: 0xc2bcb0,
      roughness: 0.88,
      metalness: 0.04,
    });
    const warmLimestoneMat = new THREE.MeshStandardMaterial({
      color: 0xd9d3c6,
      roughness: 0.86,
      metalness: 0.04,
    });
    const verdigrisCopperMat = new THREE.MeshStandardMaterial({
      color: 0x478a78,
      roughness: 0.44,
      metalness: 0.36,
    });
    const emeraldCopperMat = new THREE.MeshStandardMaterial({
      color: 0x3a8a68,
      roughness: 0.42,
      metalness: 0.38,
    });
    const slateRoofMat = new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.78,
      metalness: 0.14,
    });
    this.stonePbrTargets.push(
      { mat: greystoneMat, normalScale: 0.55 },
      { mat: warmLimestoneMat, normalScale: 0.42 },
    );
    this.slatePbrTargets.push(slateRoofMat);
    const darkLouverMat = new THREE.MeshStandardMaterial({
      color: 0x1d222a,
      roughness: 0.82,
      metalness: 0.18,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf0c24b,
      emissive: 0x996d1a,
      emissiveIntensity: 0.25,
      roughness: 0.26,
      metalness: 0.85,
    });

    const roseTex = createRoseWindowTexture();
    const roseMat = this.stainedGlassMat.clone();
    roseMat.map = roseTex;
    roseMat.emissiveMap = roseTex;
    roseMat.color.setHex(0xffffff);
    roseMat.emissive.setHex(0xffc978);
    this.twilightGlowMats.push({ mat: roseMat, base: 0.35, boost: 1.75 });

    const gothicClockTex = createClockFaceTexture(false);
    const gothicClockMat = this.clockGlowMat.clone();
    gothicClockMat.map = gothicClockTex;
    gothicClockMat.emissiveMap = gothicClockTex;
    this.twilightGlowMats.push({ mat: gothicClockMat, base: 0.28, boost: 1.45 });

    this.disposables.push(
      greystoneMat,
      warmLimestoneMat,
      verdigrisCopperMat,
      emeraldCopperMat,
      slateRoofMat,
      darkLouverMat,
      goldMat,
      roseTex,
      roseMat,
      gothicClockTex,
      gothicClockMat,
    );

    const addCross = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, h: number): void => {
      const mast = new THREE.BoxGeometry(h * 0.14, h, h * 0.14);
      mast.translate(x, y + h * 0.5, z);
      parts.push(mast);
      const arm = new THREE.BoxGeometry(h * 0.62, h * 0.14, h * 0.14);
      arm.translate(x, y + h * 0.72, z);
      parts.push(arm);
    };

    // 9a. Notre-Dame Basilica (919.9, 58.8) — existing Overture nave h=24m, facing NW toward Place d'Armes
    {
      const nx = 919.9;
      const nz = 58.8;
      const ny = this.terrain.getHeight(nx, nz);
      const grp = new THREE.Group();
      grp.position.set(nx, ny, nz);
      // Local +Z faces WNW/NW straight toward Place d'Armes & Rue Notre-Dame Ouest
      grp.rotation.y = -2.03;

      const stoneParts: THREE.BufferGeometry[] = [];
      const louverParts: THREE.BufferGeometry[] = [];
      const slateParts: THREE.BufferGeometry[] = [];
      const portalParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];
      const facadeZ = 34.0;

      // Twin soaring 69m neo-Gothic towers: Persévérance (west) & Tempérance (east), spaced ±15m
      for (const side of [-1, 1]) {
        const tx = side * 15.0;
        // Stage 1: heavy buttressed limestone base (0..38m)
        const s1 = new THREE.BoxGeometry(11.8, 38, 11.8);
        s1.translate(tx, 19, facadeZ);
        stoneParts.push(s1);

        // Stage 2: slightly recessed mid-belfry (38..53m)
        const s2 = new THREE.BoxGeometry(10.6, 15, 10.6);
        s2.translate(tx, 45.5, facadeZ);
        stoneParts.push(s2);

        // Stage 3: upper Gothic bell chamber (53..63.5m) + crenellated stone cornice
        const s3 = new THREE.BoxGeometry(9.6, 10.5, 9.6);
        s3.translate(tx, 58.25, facadeZ);
        stoneParts.push(s3);

        const parapet = new THREE.BoxGeometry(10.4, 1.8, 10.4);
        parapet.translate(tx, 63.8, facadeZ);
        stoneParts.push(parapet);

        // Octagonal rooftop turret cap reaching ~67.5m + golden cross to 69m
        const cap = new THREE.CylinderGeometry(3.2, 3.6, 3.2, 8);
        cap.translate(tx, 65.8, facadeZ);
        stoneParts.push(cap);
        addCross(goldParts, tx, 67.2, facadeZ, 2.2);

        // 4 pointed Gothic corner pinnacles crowning each tower + vertical corner buttresses
        for (const cx of [-1, 1]) {
          for (const cz of [-1, 1]) {
            const butt = new THREE.BoxGeometry(1.7, 63.5, 1.7);
            butt.translate(tx + cx * 5.2, 31.75, facadeZ + cz * 5.2);
            stoneParts.push(butt);

            const pinnBase = new THREE.BoxGeometry(1.4, 3.0, 1.4);
            pinnBase.translate(tx + cx * 4.5, 65.4, facadeZ + cz * 4.5);
            stoneParts.push(pinnBase);

            const pinnSpire = new THREE.ConeGeometry(0.95, 3.6, 4);
            pinnSpire.rotateY(Math.PI / 4);
            pinnSpire.translate(tx + cx * 4.5, 68.5, facadeZ + cz * 4.5);
            stoneParts.push(pinnSpire);
          }
        }

        // Recessed dark Gothic arched belfry louvers on all 4 sides of stages 2 & 3
        for (let f = 0; f < 4; f++) {
          const ang = (f * Math.PI) / 2;
          const rMid = 5.38;
          const rTop = 4.88;
          for (const bx of [-2.0, 2.0]) {
            const lMid = new THREE.BoxGeometry(2.2, 9.5, 0.35);
            lMid.translate(bx, 45.5, rMid);
            lMid.rotateY(ang);
            lMid.translate(tx, 0, facadeZ);
            louverParts.push(lMid);
          }
          const lTop = new THREE.BoxGeometry(3.8, 6.8, 0.35);
          lTop.translate(0, 58.2, rTop);
          lTop.rotateY(ang);
          lTop.translate(tx, 0, facadeZ);
          louverParts.push(lTop);
        }
      }

      // Central Gothic connecting bay & gable linking Persévérance and Tempérance (y = 0..40m)
      const centerWall = new THREE.BoxGeometry(20.0, 36.0, 9.6);
      centerWall.translate(0, 18.0, facadeZ - 0.8);
      stoneParts.push(centerWall);

      const gableShape = new THREE.Shape();
      gableShape.moveTo(-10.2, 0);
      gableShape.lineTo(10.2, 0);
      gableShape.lineTo(0, 8.2);
      gableShape.closePath();
      const gable = new THREE.ExtrudeGeometry(gableShape, { depth: 3.4, bevelEnabled: false });
      gable.translate(0, 35.8, facadeZ - 1.2);
      stoneParts.push(gable);
      // Iconic rooftop golden cross crowning the central Gothic gable!
      addCross(goldParts, 0, 43.8, facadeZ + 0.5, 3.8);

      // Pitched slate Gothic nave roof rising above existing 24m Overture nave
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-18.5, 0);
      roofShape.lineTo(18.5, 0);
      roofShape.lineTo(0, 11.5);
      roofShape.closePath();
      const naveRoof = new THREE.ExtrudeGeometry(roofShape, { depth: 66, bevelEnabled: false });
      naveRoof.translate(0, 23.8, facadeZ - 67.5);
      slateParts.push(naveRoof);

      // Three pointed Gothic arch portals with cobalt-blue/gold interior glow at street level!
      for (const px of [-6.4, 0, 6.4]) {
        const portalW = px === 0 ? 5.2 : 4.2;
        const portalH = px === 0 ? 11.4 : 10.2;
        const archShape = new THREE.Shape();
        archShape.moveTo(-portalW * 0.5, 0);
        archShape.lineTo(portalW * 0.5, 0);
        archShape.lineTo(portalW * 0.5, portalH * 0.65);
        archShape.quadraticCurveTo(portalW * 0.45, portalH * 0.9, 0, portalH);
        archShape.quadraticCurveTo(-portalW * 0.45, portalH * 0.9, -portalW * 0.5, portalH * 0.65);
        archShape.closePath();
        const portal = new THREE.ExtrudeGeometry(archShape, { depth: 1.4, bevelEnabled: false });
        portal.translate(px, 0.2, facadeZ + 3.4);
        portalParts.push(portal);

        // Pointed Gothic gablet trim & golden accent framing each portal
        const goldRim = new THREE.BoxGeometry(portalW * 0.35, 0.5, 0.5);
        goldRim.translate(px, portalH + 0.6, facadeZ + 4.8);
        goldParts.push(goldRim);
      }

      // Glowing stained-glass Rose Window centered above the triple Gothic portals
      const roseGeo = new THREE.CircleGeometry(4.4, 28);
      roseGeo.translate(0, 25.5, facadeZ + 4.3);
      const roseMesh = new THREE.Mesh(roseGeo, roseMat);
      grp.add(roseMesh);

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const lGeo = mergeGeometries(louverParts);
      const slGeo = assignBoxUVs(mergeGeometries(slateParts), 6.0);
      const pGeo = mergeGeometries(portalParts);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, greystoneMat),
        new THREE.Mesh(lGeo, darkLouverMat),
        new THREE.Mesh(slGeo, slateRoofMat),
        new THREE.Mesh(pGeo, this.notreDamePortalMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, lGeo, slGeo, pGeo, gGeo, roseGeo);
    }

    // 9b. Mary, Queen of the World Cathedral (-22.9, 644.5) — 77m oxidized verdigris-copper St. Peter's dome
    {
      const mx = -22.9;
      const mz = 644.5;
      const my = this.terrain.getHeight(mx, mz);
      const grp = new THREE.Group();
      grp.position.set(mx, my, mz);
      // Local +Z faces René-Lévesque / Dorchester Square
      grp.rotation.y = -2.54;

      const stoneParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // Classical octagonal plinth + cylindrical drum cleanly enveloping the Overture 63m white core (r=12.4m -> r=14.0m)
      const plinth = new THREE.CylinderGeometry(15.2, 15.6, 4.5, 16);
      plinth.translate(0, 34.5, 0);
      stoneParts.push(plinth);

      const drum = new THREE.CylinderGeometry(14.0, 14.3, 18.5, 28);
      drum.translate(0, 45.8, 0);
      stoneParts.push(drum);

      const drumCornice = new THREE.CylinderGeometry(15.1, 14.4, 2.2, 28);
      drumCornice.translate(0, 55.6, 0);
      stoneParts.push(drumCornice);

      // 16 paired Corinthian buttress pilasters & recessed dark arched windows ringing the drum
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const pil = new THREE.BoxGeometry(1.35, 17.5, 1.8);
        pil.rotateY(-ang);
        pil.translate(Math.cos(ang) * 14.35, 45.8, Math.sin(ang) * 14.35);
        stoneParts.push(pil);

        const midAng = ((i + 0.5) / 16) * Math.PI * 2;
        const win = new THREE.BoxGeometry(1.9, 9.2, 0.5);
        win.rotateY(-midAng + Math.PI / 2);
        win.translate(Math.cos(midAng) * 14.12, 46.2, Math.sin(midAng) * 14.12);
        winParts.push(win);
      }

      // Iconic scaled St. Peter's oxidized verdigris-copper dome rising from y=56m cleanly past 75m (apex ~77m)
      const dome = new THREE.SphereGeometry(13.8, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
      dome.scale(1, 20.5 / 13.8, 1);
      dome.translate(0, 56.2, 0);
      copperParts.push(dome);

      // 16 raised sculptural copper ribs curving up the dome
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        for (let s = 0; s < 5; s++) {
          const p0 = (s / 5) * Math.PI * 0.48;
          const p1 = ((s + 1) / 5) * Math.PI * 0.48;
          const v0 = new THREE.Vector3(
            Math.cos(ang) * Math.cos(p0) * 14.0,
            56.2 + Math.sin(p0) * 20.7,
            Math.sin(ang) * Math.cos(p0) * 14.0,
          );
          const v1 = new THREE.Vector3(
            Math.cos(ang) * Math.cos(p1) * 14.0,
            56.2 + Math.sin(p1) * 20.7,
            Math.sin(ang) * Math.cos(p1) * 14.0,
          );
          copperParts.push(makeBeam(v0, v1, 0.42, 0.42));
        }
      }

      // Gilded classical lantern cupola (enveloping Overture 77m top core) + golden orb & cross!
      const lanternBase = new THREE.CylinderGeometry(3.7, 4.1, 6.2, 14);
      lanternBase.translate(0, 77.6, 0);
      stoneParts.push(lanternBase);

      const lanternRoof = new THREE.ConeGeometry(3.8, 3.2, 14);
      lanternRoof.translate(0, 82.2, 0);
      goldParts.push(lanternRoof);

      const orb = new THREE.SphereGeometry(1.15, 10, 8);
      orb.translate(0, 84.3, 0);
      goldParts.push(orb);
      addCross(goldParts, 0, 85.1, 0, 4.4);

      // Neoclassical front portico colonnade + pediment facing René-Lévesque / Dorchester Square
      const porticoZ = 34.0;
      const porticoEntab = new THREE.BoxGeometry(28, 3.6, 8.5);
      porticoEntab.translate(0, 21.5, porticoZ);
      stoneParts.push(porticoEntab);

      const pedShape = new THREE.Shape();
      pedShape.moveTo(-14.5, 0);
      pedShape.lineTo(14.5, 0);
      pedShape.lineTo(0, 6.4);
      pedShape.closePath();
      const pediment = new THREE.ExtrudeGeometry(pedShape, { depth: 7.4, bevelEnabled: false });
      pediment.translate(0, 23.2, porticoZ - 3.7);
      stoneParts.push(pediment);

      for (let i = 0; i < 6; i++) {
        const cx = -11.0 + i * 4.4;
        const col = new THREE.CylinderGeometry(0.95, 1.1, 19.8, 10);
        col.translate(cx, 9.9, porticoZ + 2.8);
        stoneParts.push(col);
      }
      // Subtle silhouette of the iconic rooftop patron-saint statues crowning the parapet
      for (let i = -3; i <= 3; i++) {
        const statue = new THREE.CylinderGeometry(0.42, 0.55, 3.4, 6);
        statue.translate(i * 3.8, 25.0 + (i === 0 ? 5.6 : 0), porticoZ + 3.4);
        stoneParts.push(statue);
      }

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const wGeo = mergeGeometries(winParts);
      const cGeo = mergeGeometries(copperParts);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, warmLimestoneMat),
        new THREE.Mesh(wGeo, darkLouverMat),
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, wGeo, cGeo, gGeo);
    }

    // 9c. Christ Church Cathedral (-166.7, 138.6) — 70m oxidized verdigris-copper Gothic needle spire!
    {
      const cx = -166.7;
      const cz = 138.6;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.599;

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const slateParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // Steep Gothic slate nave & transept roofs crowning the 12.5m Overture cruciform base
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-9.6, 0);
      roofShape.lineTo(9.6, 0);
      roofShape.lineTo(0, 11.2);
      roofShape.closePath();
      const naveRoof = new THREE.ExtrudeGeometry(roofShape, { depth: 46, bevelEnabled: false });
      naveRoof.translate(0, 12.2, -23);
      slateParts.push(naveRoof);

      const transeptRoof = new THREE.ExtrudeGeometry(roofShape, { depth: 32, bevelEnabled: false });
      transeptRoof.rotateY(Math.PI / 2);
      transeptRoof.translate(-16, 12.2, 0);
      slateParts.push(transeptRoof);

      // Central Gothic limestone crossing tower rising cleanly from ground to 35m
      const towerLower = new THREE.BoxGeometry(11.4, 24.5, 11.4);
      towerLower.translate(0, 12.25, 0);
      stoneParts.push(towerLower);

      const towerBelfry = new THREE.BoxGeometry(10.0, 11.5, 10.0);
      towerBelfry.translate(0, 29.8, 0);
      stoneParts.push(towerBelfry);

      // 4 Gothic corner buttresses & spirelet pinnacles framing the base of the needle spire
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const butt = new THREE.BoxGeometry(1.5, 35.5, 1.5);
          butt.translate(sx * 4.8, 17.75, sz * 4.8);
          stoneParts.push(butt);

          const pin = new THREE.ConeGeometry(1.05, 5.8, 4);
          pin.rotateY(Math.PI / 4);
          pin.translate(sx * 4.6, 38.4, sz * 4.6);
          stoneParts.push(pin);
        }
      }

      // Glowing Gothic lancet stained-glass windows on all 4 sides of the tower + gable ends
      for (let f = 0; f < 4; f++) {
        const ang = (f * Math.PI) / 2;
        for (const wx of [-1.8, 1.8]) {
          const lancet = new THREE.BoxGeometry(1.45, 7.2, 0.35);
          lancet.translate(wx, 29.5, 5.08);
          lancet.rotateY(ang);
          glassParts.push(lancet);
        }
      }
      for (const gz of [-23.1, 23.1]) {
        const gw = new THREE.BoxGeometry(4.4, 8.2, 0.35);
        gw.translate(0, 15.6, gz);
        glassParts.push(gw);
      }

      // Unmistakable soaring 70m oxidized verdigris-copper octagonal Gothic needle spire!
      const spireBase = new THREE.CylinderGeometry(4.2, 4.9, 4.0, 8);
      spireBase.translate(0, 37.2, 0);
      copperParts.push(spireBase);

      const needleSpire = new THREE.ConeGeometry(4.25, 31.2, 8);
      needleSpire.translate(0, 54.6, 0); // Apex reaches 70.2m!
      copperParts.push(needleSpire);
      addCross(goldParts, 0, 69.8, 0, 2.8);

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts);
      const slGeo = assignBoxUVs(mergeGeometries(slateParts), 6.0);
      const glGeo = mergeGeometries(glassParts);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, greystoneMat),
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(slGeo, slateRoofMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, slGeo, glGeo, gGeo);
    }

    // 9d. St. Patrick's Basilica (239.3, 160.3) — 69m emerald-copper Gothic steeple, clock tower & gable
    {
      const sx = 239.3;
      const sz = 160.3;
      const sy = this.terrain.getHeight(sx, sz);
      const grp = new THREE.Group();
      grp.position.set(sx, sy, sz);
      grp.rotation.y = 2.724 - Math.PI / 2;

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // Pointed Gothic gable & steep emerald-patinated nave roof rising over the 15.5m Overture base
      const gableShape = new THREE.Shape();
      gableShape.moveTo(-14.5, 0);
      gableShape.lineTo(14.5, 0);
      gableShape.lineTo(0, 14.0);
      gableShape.closePath();
      const frontGable = new THREE.ExtrudeGeometry(gableShape, { depth: 3.5, bevelEnabled: false });
      frontGable.translate(0, 15.2, 22.5);
      stoneParts.push(frontGable);

      const naveRoof = new THREE.ExtrudeGeometry(gableShape, { depth: 50, bevelEnabled: false });
      naveRoof.translate(0, 15.2, -26.5);
      copperParts.push(naveRoof);

      // Limestone front Gothic clock tower (y = 0..41m)
      const towerBase = new THREE.BoxGeometry(11.6, 41.0, 11.6);
      towerBase.translate(0, 20.5, 22.0);
      stoneParts.push(towerBase);

      for (const bx of [-1, 1]) {
        for (const bz of [-1, 1]) {
          const butt = new THREE.BoxGeometry(1.8, 41.5, 1.8);
          butt.translate(bx * 5.4, 20.75, 22.0 + bz * 5.4);
          stoneParts.push(butt);
          const pinn = new THREE.ConeGeometry(1.15, 5.2, 4);
          pinn.rotateY(Math.PI / 4);
          pinn.translate(bx * 5.2, 44.0, 22.0 + bz * 5.2);
          stoneParts.push(pinn);
        }
      }

      // Warm Gothic lancet stained-glass windows on tower front & sides
      const mainLancet = new THREE.BoxGeometry(3.2, 10.2, 0.4);
      mainLancet.translate(0, 22.5, 27.95);
      glassParts.push(mainLancet);
      for (const side of [-1, 1]) {
        const sWin = new THREE.BoxGeometry(0.4, 8.2, 2.6);
        sWin.translate(side * 5.95, 24.5, 22.0);
        glassParts.push(sWin);
      }

      // Soaring 69m emerald-copper Gothic steeple + gilded cross
      const steepleCollar = new THREE.CylinderGeometry(4.4, 5.2, 3.6, 8);
      steepleCollar.translate(0, 42.6, 22.0);
      copperParts.push(steepleCollar);

      const steeple = new THREE.ConeGeometry(4.45, 25.0, 8);
      steeple.translate(0, 56.5, 22.0); // Apex reaches 69.0m!
      copperParts.push(steeple);
      addCross(goldParts, 0, 68.8, 22.0, 2.8);

      // 4 glowing tower clock dials at y = 35.8m
      const clockParts: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 4; f++) {
        const ang = (f * Math.PI) / 2;
        const dial = new THREE.CircleGeometry(2.35, 20);
        dial.rotateY(ang);
        dial.translate(Math.sin(ang) * 5.92, 35.8, 22.0 + Math.cos(ang) * 5.92);
        clockParts.push(dial);
      }

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts);
      const glGeo = mergeGeometries(glassParts);
      const gGeo = mergeGeometries(goldParts);
      const clGeo = mergeGeometries(clockParts, true);
      grp.add(
        new THREE.Mesh(sGeo, greystoneMat),
        new THREE.Mesh(cGeo, emeraldCopperMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
        new THREE.Mesh(clGeo, gothicClockMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, glGeo, gGeo, clGeo);
    }

    // 9e. Saint-Jean-Baptiste Church (Plateau) (-827.8, -1763.2) — Baroque-Revival twin 54m copper-domed towers + central dome
    {
      const jx = -827.8;
      const jz = -1763.2;
      const jy = this.terrain.getHeight(jx, jz);
      const grp = new THREE.Group();
      grp.position.set(jx, jy, jz);
      // Local +Z faces NW directly toward Rue Rachel Est
      grp.rotation.y = -2.145;

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // Baroque-Revival pedimented frontispiece linking the twin bell towers
      const frontWall = new THREE.BoxGeometry(28.0, 24.5, 9.0);
      frontWall.translate(0, 12.25, 22.0);
      stoneParts.push(frontWall);

      const barPedShape = new THREE.Shape();
      barPedShape.moveTo(-11.5, 0);
      barPedShape.lineTo(11.5, 0);
      barPedShape.lineTo(0, 6.2);
      barPedShape.closePath();
      const barPed = new THREE.ExtrudeGeometry(barPedShape, { depth: 3.0, bevelEnabled: false });
      barPed.translate(0, 24.2, 24.2);
      stoneParts.push(barPed);

      // Twin 54m Baroque-Revival copper-domed bell towers
      for (const side of [-1, 1]) {
        const tx = side * 14.5;
        const shaft = new THREE.BoxGeometry(9.6, 34.0, 9.6);
        shaft.translate(tx, 17.0, 22.0);
        stoneParts.push(shaft);

        const belfry = new THREE.CylinderGeometry(4.2, 4.6, 7.0, 8);
        belfry.translate(tx, 37.5, 22.0);
        stoneParts.push(belfry);

        // Baroque ogee verdigris-copper bell dome + lantern cupola peaking at 54m
        const tDome = new THREE.SphereGeometry(4.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
        tDome.scale(1, 7.6 / 4.5, 1);
        tDome.translate(tx, 41.0, 22.0);
        copperParts.push(tDome);

        const tLantern = new THREE.CylinderGeometry(1.25, 1.45, 3.2, 8);
        tLantern.translate(tx, 49.6, 22.0);
        stoneParts.push(tLantern);

        const tCap = new THREE.ConeGeometry(1.35, 2.4, 8);
        tCap.translate(tx, 52.4, 22.0);
        copperParts.push(tCap);
        addCross(goldParts, tx, 53.4, 22.0, 2.2);

        // Warm lit belfry arch windows
        const win = new THREE.BoxGeometry(2.2, 5.2, 0.4);
        win.translate(tx, 37.4, 26.5);
        glassParts.push(win);
      }

      // Central Baroque domed sanctuary rising above the 17.7m Plateau nave
      const sancDrum = new THREE.CylinderGeometry(11.6, 12.2, 12.5, 24);
      sancDrum.translate(0, 24.0, -4.0);
      stoneParts.push(sancDrum);

      const sancCornice = new THREE.CylinderGeometry(12.6, 12.0, 1.6, 24);
      sancCornice.translate(0, 30.8, -4.0);
      stoneParts.push(sancCornice);

      const sancDome = new THREE.SphereGeometry(11.4, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
      sancDome.scale(1, 14.0 / 11.4, 1);
      sancDome.translate(0, 31.4, -4.0);
      copperParts.push(sancDome);

      const sancLantern = new THREE.CylinderGeometry(2.4, 2.8, 4.2, 10);
      sancLantern.translate(0, 46.8, -4.0);
      stoneParts.push(sancLantern);
      addCross(goldParts, 0, 48.8, -4.0, 3.0);

      // Central warm stained-glass facade rose & arched clerestory glow
      const frontWin = new THREE.CylinderGeometry(3.2, 3.2, 0.4, 20);
      frontWin.rotateX(Math.PI / 2);
      frontWin.translate(0, 18.2, 26.6);
      glassParts.push(frontWin);

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts);
      const glGeo = mergeGeometries(glassParts);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, warmLimestoneMat),
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, glGeo, gGeo);
    }
  }

  /**
   * 9b. Three Iconic Montreal Skyline Crowns (11 merged draw calls total):
   * - 1000 De La Gauchetière (132.1, 752.9, rotY = -0.6109): verdigris-copper pyramid crown
   *   (197.5..225.5m), 4 granite+copper corner turrets (164..208m), skylight chevrons & spire (-> 244m) [4 DCs]
   * - Marché Bonsecours (1285.7, -435.0, rotY = +1.2235): 148×22m Montreal greystone neoclassical hall,
   *   twin Doric porticos, 24 warm lit arched windows, silver ribbed dome & cupola (-> 47.5m) [4 DCs]
   * - Aldred Building (878.6, -29.5, rotY = -0.5079): 1931 Art-Deco Indiana limestone 3-tier setback
   *   crown (80.2..98.8m), flanking 70.2m shoulder parapets, bronze spandrels, warm window slits & spire (-> 112m) [3 DCs]
   */
  private buildSkylineCrowns(): void {
    // === 1. 1000 De La Gauchetière (4 DCs) ===
    {
      const cx = 132.1;
      const cz = 752.9;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.6109;

      const copperParts: THREE.BufferGeometry[] = [];
      const graniteParts: THREE.BufferGeometry[] = [];
      const skylightParts: THREE.BufferGeometry[] = [];
      const spireParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];

      // Inset solid granite shaft grounding the copper pyramid crown even from Mount Royal (~1.9 km away)
      const mainShaft = new THREE.BoxGeometry(37.4, 198.0, 46.0);
      mainShaft.translate(0, 99.0, 0);
      graniteParts.push(mainShaft);

      // DC 1: Oxidized verdigris-copper fascia collar, transverse postmodern gable dormers,
      // 4-sided pyramid crown (200.5..225.5m), 4 conical corner caps & diagonal hip ribs
      const collar = new THREE.BoxGeometry(39.4, 4.6, 48.0);
      collar.translate(0, 199.5, 0);
      copperParts.push(collar);

      // Transverse postmodern copper gable dormer cleanly enveloping Overture's 205m inner slab ([-18.9..18.6] × [-5.7..5.6])
      const dormerBase = new THREE.BoxGeometry(39.8, 7.6, 12.6);
      dormerBase.translate(0, 202.0, 0);
      copperParts.push(dormerBase);

      const dormerShape = new THREE.Shape();
      dormerShape.moveTo(-6.3, 0);
      dormerShape.lineTo(6.3, 0);
      dormerShape.lineTo(0, 5.4);
      dormerShape.closePath();
      const dormerRoof = new THREE.ExtrudeGeometry(dormerShape, {
        depth: 39.8,
        bevelEnabled: false,
      });
      dormerRoof.rotateY(Math.PI / 2);
      dormerRoof.translate(-19.9, 205.7, 0);
      copperParts.push(dormerRoof);

      // Signature 4-sided pyramidal copper crown (y = 200.5..225.5m; base 39.2m × 47.7m)
      const pyramid = new THREE.CylinderGeometry(2.6, 27.2, 25.0, 4);
      pyramid.rotateY(Math.PI / 4);
      pyramid.scale(1.02, 1.0, 1.24);
      pyramid.translate(0, 213.0, 0);
      copperParts.push(pyramid);

      // 4 cylindrical granite+copper corner rotunda turrets rising cleanly above 165m notches
      const hx0 = 19.62;
      const hz0 = 23.85;
      const hx1 = 1.88;
      const hz1 = 2.28;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = sx * 19.4;
          const tz = sz * 23.4;

          // Granite cylindrical corner drum (164..199m)
          const drum = new THREE.CylinderGeometry(4.6, 4.6, 35.0, 16);
          drum.translate(tx, 181.5, tz);
          graniteParts.push(drum);

          // Copper eaves collar ring & conical cap (198.5..208.0m)
          const eaves = new THREE.CylinderGeometry(5.05, 5.15, 0.9, 16);
          eaves.translate(tx, 198.6, tz);
          copperParts.push(eaves);

          const cap = new THREE.ConeGeometry(4.9, 9.5, 16);
          cap.translate(tx, 203.25, tz);
          copperParts.push(cap);

          // Heavy diagonal copper hip ridge rib tracing pyramid corner edge
          copperParts.push(
            makeBeam(
              new THREE.Vector3(sx * hx0, 200.5, sz * hz0),
              new THREE.Vector3(sx * hx1, 225.5, sz * hz1),
              0.72,
              0.72,
            ),
          );
        }
      }

      // Horizontal copper cornice ribs banding the pyramid at y = 208m & y = 216m
      for (const bandY of [208.0, 216.0]) {
        const t = (bandY - 200.5) / 25.0;
        const bx = hx0 + (hx1 - hx0) * t + 0.16;
        const bz = hz0 + (hz1 - hz0) * t + 0.16;
        for (const sz of [-1, 1]) {
          copperParts.push(
            makeBeam(
              new THREE.Vector3(-bx, bandY, sz * bz),
              new THREE.Vector3(bx, bandY, sz * bz),
              0.42,
              0.42,
            ),
          );
        }
        for (const sx of [-1, 1]) {
          copperParts.push(
            makeBeam(
              new THREE.Vector3(sx * bx, bandY, -bz),
              new THREE.Vector3(sx * bx, bandY, bz),
              0.42,
              0.42,
            ),
          );
        }
      }

      // Vertical granite mullion pilasters framing the upper crown collar
      for (const sx of [-12, -4, 4, 12]) {
        for (const sz of [-1, 1]) {
          const mul = new THREE.BoxGeometry(0.9, 5.2, 0.7);
          mul.translate(sx, 199.4, sz * 24.1);
          graniteParts.push(mul);
        }
      }
      for (const sz of [-15, -8, 8, 15]) {
        for (const sx of [-1, 1]) {
          const mul = new THREE.BoxGeometry(0.7, 5.2, 0.9);
          mul.translate(sx * 19.8, 199.4, sz);
          graniteParts.push(mul);
        }
      }

      // DC 3: Glowing skylight chevrons on all 4 pyramid slopes + glowing gable pediment inserts + apex lantern
      const addSlopeChevron = (
        yBot: number,
        yTop: number,
        widthFrac: number,
        axis: 'z' | 'x',
        sign: number,
      ): void => {
        const tBot = (yBot - 200.5) / 25.0;
        const tTop = (yTop - 200.5) / 25.0;
        if (axis === 'z') {
          const zBot = sign * (hz0 + (hz1 - hz0) * tBot + 0.34);
          const zTop = sign * (hz0 + (hz1 - hz0) * tTop + 0.34);
          const halfW = (hx0 + (hx1 - hx0) * tBot) * widthFrac;
          const apex = new THREE.Vector3(0, yTop, zTop);
          skylightParts.push(
            makeBeam(new THREE.Vector3(-halfW, yBot, zBot), apex, 0.56, 0.44),
            makeBeam(new THREE.Vector3(halfW, yBot, zBot), apex, 0.56, 0.44),
            makeBeam(
              new THREE.Vector3(-halfW * 0.92, yBot, zBot),
              new THREE.Vector3(halfW * 0.92, yBot, zBot),
              0.46,
              0.4,
            ),
          );
        } else {
          const xBot = sign * (hx0 + (hx1 - hx0) * tBot + 0.34);
          const xTop = sign * (hx0 + (hx1 - hx0) * tTop + 0.34);
          const halfW = (hz0 + (hz1 - hz0) * tBot) * widthFrac;
          const apex = new THREE.Vector3(xTop, yTop, 0);
          skylightParts.push(
            makeBeam(new THREE.Vector3(xBot, yBot, -halfW), apex, 0.56, 0.44),
            makeBeam(new THREE.Vector3(xBot, yBot, halfW), apex, 0.56, 0.44),
            makeBeam(
              new THREE.Vector3(xBot, yBot, -halfW * 0.92),
              new THREE.Vector3(xBot, yBot, halfW * 0.92),
              0.46,
              0.4,
            ),
          );
        }
      };

      for (const sign of [-1, 1]) {
        // ±Z broad slopes: 3 stacked luminous skylight chevrons (203..223.5m)
        addSlopeChevron(203.0, 211.5, 0.54, 'z', sign);
        addSlopeChevron(210.0, 217.8, 0.56, 'z', sign);
        addSlopeChevron(216.8, 223.4, 0.58, 'z', sign);

        // ±X slopes above transverse dormer + luminous pediment chevron on gable end
        addSlopeChevron(209.5, 217.5, 0.56, 'x', sign);
        addSlopeChevron(216.6, 223.4, 0.58, 'x', sign);
        const gx = sign * 20.02;
        skylightParts.push(
          makeBeam(
            new THREE.Vector3(gx, 206.1, -4.6),
            new THREE.Vector3(gx, 209.8, 0),
            0.44,
            0.32,
          ),
          makeBeam(
            new THREE.Vector3(gx, 206.1, 4.6),
            new THREE.Vector3(gx, 209.8, 0),
            0.44,
            0.32,
          ),
          makeBeam(
            new THREE.Vector3(gx, 206.1, -4.3),
            new THREE.Vector3(gx, 206.1, 4.3),
            0.4,
            0.32,
          ),
        );
      }

      // Illuminated glass apex lantern cube (y = 225.0..229.5m)
      const apexLantern = new THREE.BoxGeometry(4.4, 4.5, 4.4);
      apexLantern.translate(0, 227.25, 0);
      skylightParts.push(apexLantern);

      // DC 4: Broadcast mast spire (-> 244m) & red aviation beacon
      const mast = new THREE.CylinderGeometry(0.18, 0.75, 14.5, 8);
      mast.translate(0, 236.75, 0);
      spireParts.push({ geo: mast, color: 0xe5ecf2 });

      const beacon = new THREE.SphereGeometry(0.55, 8, 6);
      beacon.translate(0, 244.2, 0);
      spireParts.push({ geo: beacon, color: 0xff2a2a });

      const copperMat = new THREE.MeshStandardMaterial({
        color: 0x4b937d,
        roughness: 0.42,
        metalness: 0.42,
      });
      const graniteMat = new THREE.MeshStandardMaterial({
        color: 0xc8c2b8,
        roughness: 0.78,
        metalness: 0.08,
      });
      const skylightMat = new THREE.MeshStandardMaterial({
        color: 0xe6f2ff,
        emissive: 0xcce4ff,
        emissiveIntensity: 0.25,
        roughness: 0.2,
        metalness: 0.2,
      });
      this.twilightGlowMats.push({ mat: skylightMat, base: 0.25, boost: 1.55 });
      const spireMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.55,
      });

      const copperGeo = mergeGeometries(copperParts);
      const graniteGeo = mergeGeometries(graniteParts);
      const skylightGeo = mergeGeometries(skylightParts);
      const spireGeo = mergeColoredGeometries(spireParts);
      grp.add(
        new THREE.Mesh(copperGeo, copperMat),
        new THREE.Mesh(graniteGeo, graniteMat),
        new THREE.Mesh(skylightGeo, skylightMat),
        new THREE.Mesh(spireGeo, spireMat),
      );

      this.root.add(grp);
      this.disposables.push(
        copperGeo,
        copperMat,
        graniteGeo,
        graniteMat,
        skylightGeo,
        skylightMat,
        spireGeo,
        spireMat,
      );
    }

    // === 2. Marché Bonsecours (4 DCs) ===
    {
      const cx = 1285.7;
      const cz = -435.0;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = 1.2235;

      const stoneParts: THREE.BufferGeometry[] = [];
      const silverParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];

      // DC 1: Montreal greystone Palladian hall (148×22m), twin Doric porticos & classical dome drum
      const plinth = new THREE.BoxGeometry(150.0, 1.8, 23.4);
      plinth.translate(0, 0.5, 0); // Skirt extends -0.4m into ground, top flush at +1.4m
      stoneParts.push(plinth);

      const mainHall = new THREE.BoxGeometry(148.0, 14.2, 22.0);
      mainHall.translate(0, 7.1, 0);
      stoneParts.push(mainHall);

      const cornice = new THREE.BoxGeometry(150.4, 1.1, 23.6);
      cornice.translate(0, 14.4, 0);
      stoneParts.push(cornice);

      // Projecting end pavilions & central projecting pavilion
      for (const sx of [-1, 1]) {
        const endPav = new THREE.BoxGeometry(18.0, 15.2, 23.8);
        endPav.translate(sx * 65.0, 7.6, 0);
        stoneParts.push(endPav);
      }
      const centerPav = new THREE.BoxGeometry(28.0, 16.0, 24.4);
      centerPav.translate(0, 8.0, 0);
      stoneParts.push(centerPav);

      // Twin Doric porticos facing both Rue Saint-Paul Est (-Z) and Rue de la Commune Est (+Z)
      for (const side of [-1, 1]) {
        const pz = side * 13.2;
        for (let i = 0; i < 6; i++) {
          const colX = -8.5 + i * 3.4;
          const col = new THREE.CylinderGeometry(0.45, 0.52, 12.6, 10);
          col.translate(colX, 7.7, pz);
          stoneParts.push(col);
        }
        const entab = new THREE.BoxGeometry(20.5, 1.6, 3.8);
        entab.translate(0, 14.6, pz);
        stoneParts.push(entab);

        const pedShape = new THREE.Shape();
        pedShape.moveTo(-10.5, 0);
        pedShape.lineTo(10.5, 0);
        pedShape.lineTo(0, 3.8);
        pedShape.closePath();
        const ped = new THREE.ExtrudeGeometry(pedShape, { depth: 3.6, bevelEnabled: false });
        ped.translate(0, 15.4, side > 0 ? 11.4 : -15.0);
        stoneParts.push(ped);
      }

      // Cylindrical classical dome drum (y = 16.5..25.6m) + 12 vertical pilasters + projecting cornice
      const drum = new THREE.CylinderGeometry(9.2, 9.5, 9.1, 24);
      drum.translate(0, 21.05, 0);
      stoneParts.push(drum);

      const drumCornice = new THREE.CylinderGeometry(10.0, 9.7, 0.9, 24);
      drumCornice.translate(0, 25.4, 0);
      stoneParts.push(drumCornice);

      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const pil = new THREE.BoxGeometry(0.65, 8.6, 0.8);
        pil.rotateY(-ang);
        pil.translate(Math.cos(ang) * 9.45, 21.0, Math.sin(ang) * 9.45);
        stoneParts.push(pil);

        // 12 warm lit drum clerestory windows centered between pilasters
        const midAng = ((i + 0.5) / 12) * Math.PI * 2;
        const cWin = new THREE.BoxGeometry(1.55, 4.2, 0.28);
        cWin.rotateY(-midAng + Math.PI / 2);
        cWin.translate(Math.cos(midAng) * 9.38, 21.0, Math.sin(midAng) * 9.38);
        winParts.push(cWin);
      }

      // DC 2: Gleaming metallic silver-tin dome, 12 standing-seam ribs, cupola cap, finial (-> 47.5m) & wing roofs
      const dome = new THREE.SphereGeometry(9.0, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
      dome.scale(1.0, 1.36, 1.0);
      dome.translate(0, 25.2, 0);
      silverParts.push(dome);

      for (let i = 0; i < 12; i++) {
        const rib = new THREE.TorusGeometry(9.12, 0.14, 5, 16, Math.PI * 0.5);
        rib.scale(1.0, 1.36, 1.0);
        rib.rotateY((i / 12) * Math.PI * 2);
        rib.translate(0, 25.2, 0);
        silverParts.push(rib);
      }

      const cupolaBase = new THREE.CylinderGeometry(2.6, 2.8, 0.6, 16);
      cupolaBase.translate(0, 37.5, 0);
      silverParts.push(cupolaBase);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const colonnette = new THREE.CylinderGeometry(0.14, 0.14, 4.6, 6);
        colonnette.translate(Math.cos(ang) * 2.25, 39.6, Math.sin(ang) * 2.25);
        silverParts.push(colonnette);
      }

      const cupolaCap = new THREE.SphereGeometry(2.6, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
      cupolaCap.translate(0, 41.8, 0);
      silverParts.push(cupolaCap);

      const finialSpire = new THREE.ConeGeometry(0.45, 4.4, 8);
      finialSpire.translate(0, 45.3, 0); // Apex reaches 47.5m!
      silverParts.push(finialSpire);

      // Pitched silver-tin roofs covering both long market wings (y = 14.8..17.6m)
      const wingRoofShape = new THREE.Shape();
      wingRoofShape.moveTo(-10.8, 0);
      wingRoofShape.lineTo(10.8, 0);
      wingRoofShape.lineTo(0, 2.8);
      wingRoofShape.closePath();
      for (const sx of [-1, 1]) {
        const wingRoof = new THREE.ExtrudeGeometry(wingRoofShape, {
          depth: 44.0,
          bevelEnabled: false,
        });
        wingRoof.rotateY(Math.PI / 2);
        wingRoof.translate(sx > 0 ? 15.0 : -59.0, 14.8, 0);
        silverParts.push(wingRoof);
      }

      // DC 3: 24 warm lit arched market windows (12 per facade, upper + ground arcade) + glowing cupola lantern
      const winXs = [-58, -50, -42, -34, -26, -18, 18, 26, 34, 42, 50, 58];
      for (const side of [-1, 1]) {
        const wz = side * 11.15;
        for (const wx of winXs) {
          const upper = new THREE.BoxGeometry(2.2, 4.6, 0.24);
          upper.translate(wx, 10.4, wz);
          winParts.push(upper);

          const ground = new THREE.BoxGeometry(2.4, 3.8, 0.24);
          ground.translate(wx, 4.2, wz);
          winParts.push(ground);
        }
      }
      const lanternCore = new THREE.CylinderGeometry(1.9, 1.9, 4.4, 12);
      lanternCore.translate(0, 39.6, 0);
      winParts.push(lanternCore);

      // DC 4: Double-sided MARCHÉ BONSECOURS · 1847 heritage cornice plaque merged into 1 draw call
      const bannerTex = createBannerTexture(
        [
          {
            text: 'MARCHÉ BONSECOURS',
            font: '800 42px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff6dc',
            glow: '#f2c96b',
            y: 48,
          },
          {
            text: 'VIEUX-MONTRÉAL · 1847',
            font: '600 24px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#d9b566',
            y: 94,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: '#19352e',
          bgBottom: '#10221e',
          borderColor: '#d9b566',
        },
      );
      const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, toneMapped: false });
      this.marqueeMats.push(bannerMat);

      const frontBanner = new THREE.PlaneGeometry(14.0, 2.2);
      frontBanner.translate(0, 14.6, 15.18);
      const backBanner = new THREE.PlaneGeometry(14.0, 2.2);
      backBanner.rotateY(Math.PI);
      backBanner.translate(0, 14.6, -15.18);
      const bannerGeo = mergeGeometries([frontBanner, backBanner], true);

      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0xd2cdc1,
        roughness: 0.84,
        metalness: 0.04,
      });
      this.stonePbrTargets.push({ mat: stoneMat, normalScale: 0.48 });
      const silverMat = new THREE.MeshStandardMaterial({
        color: 0xdde5ee,
        roughness: 0.24,
        metalness: 0.78,
        envMapIntensity: 1.35,
      });
      const winMat = new THREE.MeshStandardMaterial({
        color: 0xffe8b8,
        emissive: 0xffb84d,
        emissiveIntensity: 0.26,
        roughness: 0.28,
      });
      this.twilightGlowMats.push({ mat: winMat, base: 0.26, boost: 1.6 });

      const stoneGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.0);
      const silverGeo = mergeGeometries(silverParts);
      const winGeo = mergeGeometries(winParts);
      grp.add(
        new THREE.Mesh(stoneGeo, stoneMat),
        new THREE.Mesh(silverGeo, silverMat),
        new THREE.Mesh(winGeo, winMat),
        new THREE.Mesh(bannerGeo, bannerMat),
      );

      this.root.add(grp);
      this.disposables.push(
        stoneGeo,
        stoneMat,
        silverGeo,
        silverMat,
        winGeo,
        winMat,
        bannerGeo,
        bannerTex,
        bannerMat,
      );
    }

    // === 3. Aldred Building — 1931 Art-Deco Indiana Limestone Setback Crown (3 DCs) ===
    {
      const cx = 878.6;
      const cz = -29.5;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.5079;

      const ox = -0.2; // Exact local-X center matching Overture b[3, 6, 7, 13]
      const stoneParts: THREE.BufferGeometry[] = [];
      const bronzeParts: THREE.BufferGeometry[] = [];
      const slitParts: THREE.BufferGeometry[] = [];

      // Inset solid Indiana limestone base shaft grounding the Art-Deco setback crown from afar
      const baseShaft = new THREE.BoxGeometry(14.8, 70.2, 31.6);
      baseShaft.translate(ox, 35.1, 0);
      stoneParts.push(baseShaft);

      // DC 1: Warm Indiana limestone flanking shoulder parapets (70.2m) + 3-tier setbacks (80.2..98.8m) + stepped pyramid cap
      for (const sz of [-1, 1]) {
        const shZ = sz * 11.65;
        const shoulder = new THREE.BoxGeometry(15.2, 4.5, 9.6);
        shoulder.translate(ox, 72.25, shZ);
        stoneParts.push(shoulder);

        // Bronze chevron cornice capping each flanking shoulder parapet
        const shBronze = new THREE.BoxGeometry(15.5, 0.55, 9.9);
        shBronze.translate(ox, 74.2, shZ);
        bronzeParts.push(shBronze);

        // Corner Art-Deco limestone obelisk piers rising to 76.5m
        for (const sx of [-1, 1]) {
          const obelisk = new THREE.BoxGeometry(1.1, 6.5, 1.1);
          obelisk.translate(ox + sx * 6.9, 73.25, shZ + sz * 4.1);
          stoneParts.push(obelisk);
        }
      }

      // Main Setback Tier 1 (y = 80.2..87.4m) cleanly enveloping Overture's 80.6m & 84.0m cores
      const tier1 = new THREE.BoxGeometry(15.4, 7.2, 15.0);
      tier1.translate(ox, 83.8, 0);
      stoneParts.push(tier1);

      // 16 vertical projecting Art-Deco fluted limestone piers & stepped corner buttresses on Tier 1
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cornerButt = new THREE.BoxGeometry(1.5, 8.2, 1.5);
          cornerButt.translate(ox + sx * 7.25, 84.3, sz * 7.05);
          stoneParts.push(cornerButt);
        }
      }
      for (const p of [-4.4, -1.5, 1.5, 4.4]) {
        for (const side of [-1, 1]) {
          const pilZ = new THREE.BoxGeometry(0.85, 7.8, 0.85);
          pilZ.translate(ox + p, 84.1, side * 7.52);
          stoneParts.push(pilZ);

          const pilX = new THREE.BoxGeometry(0.85, 7.8, 0.85);
          pilX.translate(ox + side * 7.72, 84.1, p);
          stoneParts.push(pilX);
        }
      }

      // Main Setback Tier 2 (y = 87.4..93.8m)
      const tier2 = new THREE.BoxGeometry(11.4, 6.4, 11.2);
      tier2.translate(ox, 90.6, 0);
      stoneParts.push(tier2);
      for (const p of [-3.2, 0, 3.2]) {
        for (const side of [-1, 1]) {
          const ribZ = new THREE.BoxGeometry(0.75, 6.8, 0.72);
          ribZ.translate(ox + p, 90.8, side * 5.65);
          stoneParts.push(ribZ);

          const ribX = new THREE.BoxGeometry(0.72, 6.8, 0.75);
          ribX.translate(ox + side * 5.75, 90.8, p);
          stoneParts.push(ribX);
        }
      }

      // Setback Tier 3 Lantern Crown (y = 93.8..98.8m) + corner cresting piers
      const tier3 = new THREE.BoxGeometry(7.4, 5.0, 7.4);
      tier3.translate(ox, 96.3, 0);
      stoneParts.push(tier3);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const crest = new THREE.BoxGeometry(0.95, 5.8, 0.95);
          crest.translate(ox + sx * 3.45, 96.7, sz * 3.45);
          stoneParts.push(crest);
        }
      }

      // Stepped ziggurat pyramid cap (y = 98.8..102.6m)
      const zig1 = new THREE.BoxGeometry(6.2, 1.3, 6.2);
      zig1.translate(ox, 99.45, 0);
      const zig2 = new THREE.BoxGeometry(4.4, 1.3, 4.4);
      zig2.translate(ox, 100.75, 0);
      const zig3 = new THREE.BoxGeometry(2.6, 1.2, 2.6);
      zig3.translate(ox, 102.0, 0);
      stoneParts.push(zig1, zig2, zig3);

      // DC 2: Dark patinated bronze chevron cornice bands & gleaming metallic spire (-> 112m)
      const bBand1 = new THREE.BoxGeometry(15.8, 0.55, 15.4);
      bBand1.translate(ox, 87.2, 0);
      const bBand2 = new THREE.BoxGeometry(11.8, 0.5, 11.6);
      bBand2.translate(ox, 93.6, 0);
      const bBand3 = new THREE.BoxGeometry(7.8, 0.45, 7.8);
      bBand3.translate(ox, 98.6, 0);
      const spireBase = new THREE.CylinderGeometry(0.7, 0.9, 0.8, 8);
      spireBase.translate(ox, 102.8, 0);
      const spire = new THREE.CylinderGeometry(0.1, 0.42, 9.5, 8);
      spire.translate(ox, 107.25, 0); // Reaches 112.0m!
      bronzeParts.push(bBand1, bBand2, bBand3, spireBase, spire);

      // DC 3: Warm illuminated Art-Deco vertical window slits across all 3 tiers
      for (const side of [-1, 1]) {
        // Tier 1 lancet slits (y = 81.2..86.4m)
        for (const p of [-5.65, -2.95, 0, 2.95, 5.65]) {
          const sZ = new THREE.BoxGeometry(1.1, 5.2, 0.24);
          sZ.translate(ox + p, 83.8, side * 7.56);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 5.2, 1.1);
          sX.translate(ox + side * 7.76, 83.8, p);
          slitParts.push(sX);
        }
        // Tier 2 lancet slits (y = 88.2..92.8m)
        for (const p of [-4.4, -1.6, 1.6, 4.4]) {
          const sZ = new THREE.BoxGeometry(0.95, 4.6, 0.24);
          sZ.translate(ox + p, 90.5, side * 5.66);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 4.6, 0.95);
          sX.translate(ox + side * 5.76, 90.5, p);
          slitParts.push(sX);
        }
        // Tier 3 lantern slits (y = 94.4..97.8m)
        for (const p of [-1.7, 0, 1.7]) {
          const sZ = new THREE.BoxGeometry(0.75, 3.4, 0.24);
          sZ.translate(ox + p, 96.1, side * 3.76);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 3.4, 0.75);
          sX.translate(ox + side * 3.76, 96.1, p);
          slitParts.push(sX);
        }
      }

      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0xddd2be,
        roughness: 0.78,
        metalness: 0.05,
      });
      const bronzeMat = new THREE.MeshStandardMaterial({
        color: 0x3b352e,
        roughness: 0.36,
        metalness: 0.72,
      });
      const slitMat = new THREE.MeshStandardMaterial({
        color: 0xffe4aa,
        emissive: 0xffb946,
        emissiveIntensity: 0.24,
        roughness: 0.25,
      });
      this.twilightGlowMats.push({ mat: slitMat, base: 0.24, boost: 1.75 });

      const stoneGeo = mergeGeometries(stoneParts);
      const bronzeGeo = mergeGeometries(bronzeParts);
      const slitGeo = mergeGeometries(slitParts);
      grp.add(
        new THREE.Mesh(stoneGeo, stoneMat),
        new THREE.Mesh(bronzeGeo, bronzeMat),
        new THREE.Mesh(slitGeo, slitMat),
      );

      this.root.add(grp);
      this.disposables.push(stoneGeo, stoneMat, bronzeGeo, bronzeMat, slitGeo, slitMat);
    }
  }

  /**
   * 10. Startup & Computer Vision Conference Venues:
   * - Palais des congrès de Montréal (624.1, 66.7): iconic multi-colored rainbow stained-glass
   *   curtain wall (magenta, emerald, cyan, amber, cobalt) + glowing conference marquee banners
   *   ("ALL IN · AI MONTRÉAL", "COMPUTER VISION & MILA", "STARTUPFEST")
   * - Old Port Startupfest & Igloofest Waterfront Village (1285, 240): white peak-roofed
   *   startup festival tents ("The Village") + glowing neon "STARTUPFEST · IGLOOFEST" arch
   */
  private buildConferenceHubs(): void {
    // 10a. Palais des congrès de Montréal (624.1, 66.7)
    {
      const px = 624.1;
      const pz = 66.7;
      const py = this.terrain.getHeight(px, pz);
      const grp = new THREE.Group();
      grp.position.set(px, py, pz);
      // Long facade parallel to Rue Saint-Antoine (-59.4 deg), facing both Place Riopelle (-Z) & Saint-Antoine (+Z)
      grp.rotation.y = 1.037;

      const hallW = 70.0;
      const hallD = 30.0;
      const hallH = 21.0;

      // Dark architectural core + sleek aluminum curtain-wall roof fascia & vertical mullions
      const frameParts: THREE.BufferGeometry[] = [];
      const core = new THREE.BoxGeometry(hallW - 1.2, hallH - 1.0, hallD - 1.6);
      core.translate(0, hallH * 0.5, 0);
      frameParts.push(core);

      const roofCanopy = new THREE.BoxGeometry(hallW + 3.4, 1.8, hallD + 3.8);
      roofCanopy.translate(0, hallH + 0.8, 0);
      frameParts.push(roofCanopy);

      const lowerPlinth = new THREE.BoxGeometry(hallW + 1.6, 3.2, hallD + 1.6);
      lowerPlinth.translate(0, 1.6, 0);
      frameParts.push(lowerPlinth);

      // Curtain-wall vertical mullions & horizontal transoms across both long facades
      const cols = 20;
      const rows = 5;
      const paneW = hallW / cols;
      const paneH = (hallH - 4.0) / rows;

      for (const side of [-1, 1]) {
        const fz = side * (hallD * 0.5 + 0.15);
        for (let c = 0; c <= cols; c++) {
          const mx = -hallW * 0.5 + c * paneW;
          const mullion = new THREE.BoxGeometry(0.24, hallH - 3.0, 0.42);
          mullion.translate(mx, 3.2 + (hallH - 3.0) * 0.5, fz);
          frameParts.push(mullion);
        }
        for (let r = 0; r <= rows; r++) {
          const my = 3.2 + r * paneH;
          const transom = new THREE.BoxGeometry(hallW, 0.22, 0.42);
          transom.translate(0, my, fz);
          frameParts.push(transom);
        }
      }

      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x252c36,
        roughness: 0.42,
        metalness: 0.65,
      });
      const frameGeo = mergeGeometries(frameParts);
      grp.add(new THREE.Mesh(frameGeo, frameMat));

      // Signature technicolor rainbow stained-glass curtain wall panes (Hal Ingberg / Palais des congrès palette)
      const rainbowPalette = [
        0xe81e78, // magenta
        0x16b868, // emerald
        0x14b8e8, // cyan
        0xf7a818, // amber
        0x2262ec, // cobalt
        0x9b3cf0, // ultraviolet
        0xf24638, // coral-red
      ];
      const glassParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      for (const side of [-1, 1]) {
        const gz = side * (hallD * 0.5 + 0.08);
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            const colorIdx = (c * 3 + r * 2 + (side > 0 ? 1 : 4)) % rainbowPalette.length;
            const pane = new THREE.BoxGeometry(paneW - 0.24, paneH - 0.22, 0.18);
            pane.translate(
              -hallW * 0.5 + (c + 0.5) * paneW,
              3.2 + (r + 0.5) * paneH,
              gz,
            );
            glassParts.push({ geo: pane, color: rainbowPalette[colorIdx] });
          }
        }
      }
      // End-wall stained-glass vertical ribbons facing SW/NE
      for (const end of [-1, 1]) {
        const ex = end * (hallW * 0.5 + 0.08);
        for (let k = 0; k < 7; k++) {
          const pane = new THREE.BoxGeometry(0.18, hallH - 4.4, (hallD - 2) / 7 - 0.25);
          pane.translate(
            ex,
            3.4 + (hallH - 4.4) * 0.5,
            -(hallD - 2) * 0.5 + (k + 0.5) * ((hallD - 2) / 7),
          );
          glassParts.push({ geo: pane, color: rainbowPalette[(k * 2) % rainbowPalette.length] });
        }
      }

      const glassGeo = mergeColoredGeometries(glassParts);
      grp.add(new THREE.Mesh(glassGeo, this.palaisGlassMat));

      // Iconic Palais des congrès hot-pink "Lipstick Forest" sculptural colonnade along the Place Riopelle apron
      const pinkParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const lx = -25 + i * 10;
        const trunk = new THREE.CylinderGeometry(0.55, 0.72, 10.5, 10);
        trunk.translate(lx, 5.25, -(hallD * 0.5 + 3.2));
        pinkParts.push(trunk);
      }
      const pinkGeo = mergeGeometries(pinkParts);
      const pinkMat = new THREE.MeshStandardMaterial({
        color: 0xff3b9a,
        emissive: 0x701040,
        emissiveIntensity: 0.22,
        roughness: 0.28,
        metalness: 0.15,
      });
      grp.add(new THREE.Mesh(pinkGeo, pinkMat));

      // 3 crisp canvas-textured glowing conference marquee banners facing both Place Riopelle & Saint-Antoine
      const bannerConfigs: Array<{
        x: number;
        title: string;
        sub: string;
        bgTop: string;
        bgBottom: string;
        accent: string;
        glow: string;
      }> = [
        {
          x: -22.5,
          title: 'ALL IN · AI MONTRÉAL',
          sub: 'CANADA’S LARGEST AI SUMMIT',
          bgTop: '#0b1838',
          bgBottom: '#132d5e',
          accent: '#18d8ff',
          glow: '#18d8ff',
        },
        {
          x: 0,
          title: 'COMPUTER VISION & MILA',
          sub: 'PALAIS DES CONGRÈS · MONTRÉAL',
          bgTop: '#1f0d3b',
          bgBottom: '#3c1466',
          accent: '#ff3ba7',
          glow: '#ff52b8',
        },
        {
          x: 22.5,
          title: 'STARTUPFEST',
          sub: 'FOUNDERS · INVESTORS · TECH',
          bgTop: '#2b1218',
          bgBottom: '#4a1b24',
          accent: '#ffae2b',
          glow: '#ff8c2b',
        },
      ];

      const bannerGeo = new THREE.PlaneGeometry(20.5, 4.8);
      for (const cfg of bannerConfigs) {
        const tex = createBannerTexture(
          [
            {
              text: cfg.title,
              font: '800 36px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
              color: '#ffffff',
              glow: cfg.glow,
              y: 52,
            },
            {
              text: cfg.sub,
              font: '600 20px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
              color: cfg.accent,
              y: 96,
            },
          ],
          {
            width: 512,
            height: 128,
            bgTop: cfg.bgTop,
            bgBottom: cfg.bgBottom,
            borderColor: cfg.accent,
            accentStripe: cfg.accent,
          },
        );
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        this.marqueeMats.push(mat);

        const mFront = new THREE.Mesh(bannerGeo, mat);
        mFront.position.set(cfg.x, hallH + 3.2, hallD * 0.5 + 1.95);
        const mBack = new THREE.Mesh(bannerGeo, mat);
        mBack.position.set(cfg.x, hallH + 3.2, -(hallD * 0.5 + 1.95));
        mBack.rotation.y = Math.PI;
        grp.add(mFront, mBack);
        this.disposables.push(tex, mat);
      }

      this.root.add(grp);
      this.disposables.push(frameGeo, frameMat, glassGeo, pinkGeo, pinkMat, bannerGeo);
    }

    // 10b. Old Port Startupfest & Igloofest Waterfront Village (1285, 240)
    {
      const vx = 1285;
      const vz = 240;
      const vy = this.terrain.getHeight(vx, vz);
      const grp = new THREE.Group();
      grp.position.set(vx, vy, vz);
      // Aligned cleanly with Old Port pier axis (-6.1 deg)
      grp.rotation.y = 0.106;

      // Crisp white peak-roofed tension-membrane startup festival tents ("The Village") perched cleanly on the 4.3m quay terrace
      const terraceY = 4.35;
      const tentParts: THREE.BufferGeometry[] = [];
      const poleParts: THREE.BufferGeometry[] = [];
      const flagParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      const flagColors = [0xff4769, 0x18c4f4, 0xffbe2e, 0x22d18b, 0x9b5de5];

      const tentCoords: Array<[number, number, number]> = [
        [-22, -4, 7.6],
        [-12, -4, 7.6],
        [-2, -4, 9.2], // Main Startupfest Pitch Tent
        [9, -4, 7.6],
        [19, -4, 7.6],
        [-16, 8, 7.2],
        [-2, 8, 8.2],
        [12, 8, 7.2],
      ];

      tentCoords.forEach(([tx, tz, size], i) => {
        const half = size * 0.5;
        // High-peak sculptural tension tent roof
        const peak = new THREE.ConeGeometry(size * 0.72, size * 0.58, 4);
        peak.rotateY(Math.PI / 4);
        peak.translate(tx, terraceY + 2.8 + size * 0.29, tz);
        tentParts.push(peak);

        // Crisp white valance fascia skirt
        const valance = new THREE.BoxGeometry(size, 0.55, size);
        valance.translate(tx, terraceY + 2.65, tz);
        tentParts.push(valance);

        // 4 sleek corner tent poles
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const pole = new THREE.CylinderGeometry(0.11, 0.12, 2.75, 6);
            pole.translate(tx + sx * (half - 0.18), terraceY + 1.38, tz + sz * (half - 0.18));
            poleParts.push(pole);
          }
        }

        // Colorful festival pennant flag atop each tent peak
        const mast = new THREE.CylinderGeometry(0.05, 0.05, 1.5, 5);
        mast.translate(tx, terraceY + 2.8 + size * 0.58 + 0.6, tz);
        poleParts.push(mast);
        const pennant = new THREE.BoxGeometry(1.1, 0.52, 0.08);
        pennant.translate(tx + 0.55, terraceY + 2.8 + size * 0.58 + 1.05, tz);
        flagParts.push({ geo: pennant, color: flagColors[i % flagColors.length] });
      });

      const tentMat = new THREE.MeshStandardMaterial({
        color: 0xf7f9fc,
        emissive: 0xffe4b8,
        emissiveIntensity: 0.12,
        roughness: 0.52,
      });
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x2f3844,
        roughness: 0.45,
        metalness: 0.68,
      });
      const flagMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.6,
      });

      const tGeo = mergeGeometries(tentParts);
      const pGeo = mergeGeometries(poleParts);
      const fGeo = mergeColoredGeometries(flagParts);
      grp.add(
        new THREE.Mesh(tGeo, tentMat),
        new THREE.Mesh(pGeo, poleMat),
        new THREE.Mesh(fGeo, flagMat),
      );

      // Glowing neon STARTUPFEST · IGLOOFEST illuminated arch on the open Old Port promenade facing the waterfront
      const archZ = -18.5;
      const archFrameParts: THREE.BufferGeometry[] = [];
      const archNeonParts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        const leg = new THREE.BoxGeometry(1.1, 10.2, 1.1);
        leg.translate(side * 9.5, 5.1, archZ);
        archFrameParts.push(leg);

        const neonStrip = new THREE.BoxGeometry(0.28, 9.6, 1.24);
        neonStrip.translate(side * 8.95, 5.1, archZ);
        archNeonParts.push(neonStrip);
      }
      const archHeader = new THREE.BoxGeometry(20.4, 3.8, 1.2);
      archHeader.translate(0, 10.6, archZ);
      archFrameParts.push(archHeader);

      const topNeon = new THREE.BoxGeometry(20.8, 0.34, 1.38);
      topNeon.translate(0, 12.6, archZ);
      archNeonParts.push(topNeon);
      const botNeon = new THREE.BoxGeometry(20.8, 0.34, 1.38);
      botNeon.translate(0, 8.6, archZ);
      archNeonParts.push(botNeon);

      const archFrameGeo = mergeGeometries(archFrameParts);
      const archNeonGeo = mergeGeometries(archNeonParts);
      grp.add(
        new THREE.Mesh(archFrameGeo, poleMat),
        new THREE.Mesh(archNeonGeo, this.festivalAccentMatB),
      );

      const sfTex = createBannerTexture(
        [
          {
            text: 'STARTUPFEST · IGLOOFEST',
            font: '800 36px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#ffffff',
            glow: '#24e2ff',
            y: 48,
          },
          {
            text: 'OLD PORT · THE VILLAGE · MONTRÉAL',
            font: '700 20px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#ffdf6b',
            y: 92,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: '#0c1c3d',
          bgBottom: '#2b0f47',
          borderColor: '#24e2ff',
          accentStripe: '#ff3fa4',
        },
      );
      const sfMat = new THREE.MeshBasicMaterial({ map: sfTex, toneMapped: false });
      this.marqueeMats.push(sfMat);
      const sfPlaneGeo = new THREE.PlaneGeometry(18.6, 3.3);
      const sfFront = new THREE.Mesh(sfPlaneGeo, sfMat);
      sfFront.position.set(0, 10.6, archZ - 0.66);
      sfFront.rotation.y = Math.PI;
      const sfBack = new THREE.Mesh(sfPlaneGeo, sfMat);
      sfBack.position.set(0, 10.6, archZ + 0.66);
      grp.add(sfFront, sfBack);

      this.root.add(grp);
      this.disposables.push(
        tGeo,
        pGeo,
        fGeo,
        tentMat,
        poleMat,
        flagMat,
        archFrameGeo,
        archNeonGeo,
        sfTex,
        sfMat,
        sfPlaneGeo,
      );
    }
  }

  /**
   * 11. Montreal Nightlife, Festivals & Party Hubs:
   * - Quartier des Spectacles / Place des Festivals (109, -311): 6 sculptural illuminated festival
   *   arches, outdoor concert stage with glowing "QUARTIER DES SPECTACLES · JAZZ · MURAL" backdrop,
   *   and animated color-shifting party accent lights
   * - Boulevard Saint-Laurent ("The Main" Nightlife) along (-468, -944) & Rue Crescent (-648, 789):
   *   overhead warm amber terrasse festoon string lights (7m+ clearance above buses) + glowing
   *   neon marquee signs ("ST-LAURENT · LIVE DJ · BAR", "SCHWARTZ'S · DELI", "CRESCENT · PUBS & NIGHTLIFE")
   */
  private buildNightlifeDistricts(): void {
    // 11a. Quartier des Spectacles / Place des Festivals (109, -311)
    {
      // Open pedestrian festival plaza right beside Place des Arts — shifted ~7m NNW off Rue Sainte-Catherine Ouest
      const qx = 148.3;
      const qz = -313.9;
      const qy = this.terrain.getHeight(qx, qz);
      const grp = new THREE.Group();
      grp.position.set(qx, qy, qz);
      // Aligned cleanly with Rue Sainte-Catherine Ouest (-58.5 deg)
      grp.rotation.y = 0.56;

      const whiteArchParts: THREE.BufferGeometry[] = [];
      const neonA: THREE.BufferGeometry[] = [];
      const neonB: THREE.BufferGeometry[] = [];
      const stageTrussParts: THREE.BufferGeometry[] = [];

      // 6 sculptural illuminated white/neon-accented festival arches lining the open plaza
      for (let i = 0; i < 6; i++) {
        const az = -30.0 + i * 10.5;
        const archHalfW = 7.4;
        const archPeakY = 9.8;
        const segs = 12;

        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI;
          const a1 = ((s + 1) / segs) * Math.PI;
          const p0 = new THREE.Vector3(
            Math.cos(a0) * archHalfW,
            2.2 + Math.sin(a0) * (archPeakY - 2.2),
            az,
          );
          const p1 = new THREE.Vector3(
            Math.cos(a1) * archHalfW,
            2.2 + Math.sin(a1) * (archPeakY - 2.2),
            az,
          );
          whiteArchParts.push(makeBeam(p0, p1, 0.72, 0.92));

          // Glowing animated neon inner & outer light ribbons along every arch
          const in0 = new THREE.Vector3(
            Math.cos(a0) * (archHalfW - 0.48),
            2.2 + Math.sin(a0) * (archPeakY - 2.68),
            az,
          );
          const in1 = new THREE.Vector3(
            Math.cos(a1) * (archHalfW - 0.48),
            2.2 + Math.sin(a1) * (archPeakY - 2.68),
            az,
          );
          (i % 2 === 0 ? neonA : neonB).push(makeBeam(in0, in1, 0.24, 0.34));
        }

        // Sleek illuminated plinth legs
        for (const side of [-1, 1]) {
          const leg = new THREE.BoxGeometry(0.95, 2.6, 1.1);
          leg.translate(side * archHalfW, 1.3, az);
          whiteArchParts.push(leg);
        }
      }

      // Outdoor Festival Stage anchoring the south end of the arch promenade
      // Deep foundation skirt drops to y = -3.8 m so the downhill stage NEVER floats above the plaza!
      const stageZ = 33.5;
      const stageSkirt = new THREE.BoxGeometry(19.0, 5.3, 11.0);
      stageSkirt.translate(0, -1.15, stageZ);
      stageTrussParts.push(stageSkirt);

      const stageCanopy = new THREE.BoxGeometry(19.6, 1.1, 11.6);
      stageCanopy.translate(0, 10.6, stageZ);
      stageTrussParts.push(stageCanopy);

      // Stage rigging towers & speaker line arrays
      for (const sx of [-9.2, 9.2]) {
        for (const sz of [-5.0, 5.0]) {
          const col = new THREE.BoxGeometry(0.65, 10.0, 0.65);
          col.translate(sx, 5.5, stageZ + sz);
          stageTrussParts.push(col);
        }
        // Hanging festival PA speaker array
        const spk = new THREE.BoxGeometry(1.4, 3.6, 1.3);
        spk.translate(sx * 0.88, 7.6, stageZ - 4.4);
        stageTrussParts.push(spk);
      }

      // Animated party light bars across the stage canopy & Place des Arts focal rooftop beacon at (109, -311)
      neonA.push(
        makeBeam(
          new THREE.Vector3(-9.4, 10.0, stageZ - 5.9),
          new THREE.Vector3(9.4, 10.0, stageZ - 5.9),
          0.32,
          0.32,
        ),
      );
      neonB.push(
        makeBeam(
          new THREE.Vector3(-9.4, 11.2, stageZ - 5.9),
          new THREE.Vector3(9.4, 11.2, stageZ - 5.9),
          0.32,
          0.32,
        ),
      );

      const whiteArchMat = new THREE.MeshStandardMaterial({
        color: 0xf4f7fb,
        emissive: 0xdbeafe,
        emissiveIntensity: 0.25,
        roughness: 0.3,
        metalness: 0.15,
      });
      const stageMat = new THREE.MeshStandardMaterial({
        color: 0x1d232c,
        roughness: 0.56,
        metalness: 0.68,
      });

      const waGeo = mergeGeometries(whiteArchParts);
      const naGeo = mergeGeometries(neonA);
      const nbGeo = mergeGeometries(neonB);
      const stGeo = mergeGeometries(stageTrussParts);
      grp.add(
        new THREE.Mesh(waGeo, whiteArchMat),
        new THREE.Mesh(naGeo, this.festivalAccentMatA),
        new THREE.Mesh(nbGeo, this.festivalAccentMatB),
        new THREE.Mesh(stGeo, stageMat),
      );

      // Glowing festival stage backdrop: QUARTIER DES SPECTACLES · JAZZ · MURAL
      const qdsTex = createBannerTexture(
        [
          {
            text: 'QUARTIER DES SPECTACLES',
            font: '800 34px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#ffffff',
            glow: '#ff3ea5',
            y: 52,
          },
          {
            text: 'JAZZ · MURAL · FRANCOFOLIES · LIVE',
            font: '700 22px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#4de8ff',
            glow: '#24d8ff',
            y: 102,
          },
        ],
        {
          width: 512,
          height: 160,
          bgTop: '#16072b',
          bgBottom: '#2d0c42',
          borderColor: '#ff3ea5',
          accentStripe: '#24d8ff',
        },
      );
      const qdsMat = new THREE.MeshBasicMaterial({ map: qdsTex, toneMapped: false });
      this.marqueeMats.push(qdsMat);
      const qdsGeo = new THREE.PlaneGeometry(16.8, 6.2);
      const qdsBack = new THREE.Mesh(qdsGeo, qdsMat);
      qdsBack.position.set(0, 5.4, stageZ + 4.3);
      qdsBack.rotation.y = Math.PI;
      const qdsRear = new THREE.Mesh(qdsGeo, qdsMat);
      qdsRear.position.set(0, 5.4, stageZ + 5.75);
      grp.add(qdsBack, qdsRear);

      // Luminous rooftop beacon crown directly at Place des Arts anchor (109, -311)
      const pdaCrownGeo = new THREE.BoxGeometry(24, 0.7, 0.7);
      const pdaCrown = new THREE.Mesh(pdaCrownGeo, this.festivalAccentMatA);
      pdaCrown.position.set(109, this.terrain.getHeight(109, -311) + 15.6, -311);
      pdaCrown.rotation.y = 0.56;
      this.root.add(pdaCrown);

      this.root.add(grp);
      this.disposables.push(
        waGeo,
        naGeo,
        nbGeo,
        stGeo,
        whiteArchMat,
        stageMat,
        qdsTex,
        qdsMat,
        qdsGeo,
        pdaCrownGeo,
      );
    }

    // 11b. Shared overhead street festoon + glowing neon marquee builder (7.2m+ bus clearance!)
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x1f242c,
      roughness: 0.48,
      metalness: 0.72,
    });
    const festoonIronParts: THREE.BufferGeometry[] = [];
    const festoonBulbs: THREE.Vector3[] = [];
    this.disposables.push(poleMat);

    const addFestoonCorridor = (
      pStart: [number, number],
      pEnd: [number, number],
      spanHalfW: number,
      bayCount: number,
      clearanceY = 7.6,
    ): void => {
      const dx = pEnd[0] - pStart[0];
      const dz = pEnd[1] - pStart[1];
      const len = Math.hypot(dx, dz) || 1;
      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const leftTops: THREE.Vector3[] = [];
      const rightTops: THREE.Vector3[] = [];

      for (let i = 0; i <= bayCount; i++) {
        const t = i / bayCount;
        const cx = pStart[0] + dx * t;
        const cz = pStart[1] + dz * t;
        const lx = cx - nx * spanHalfW;
        const lz = cz - nz * spanHalfW;
        const rx = cx + nx * spanHalfW;
        const rz = cz + nz * spanHalfW;
        const ly = this.terrain.getHeight(lx, lz);
        const ry = this.terrain.getHeight(rx, rz);
        const topY = Math.max(ly, ry) + clearanceY;

        const lBot = new THREE.Vector3(lx, ly, lz);
        const lTop = new THREE.Vector3(lx, topY, lz);
        const rBot = new THREE.Vector3(rx, ry, rz);
        const rTop = new THREE.Vector3(rx, topY, rz);

        festoonIronParts.push(makeBeam(lBot, lTop, 0.16, 0.16));
        festoonIronParts.push(makeBeam(rBot, rTop, 0.16, 0.16));
        leftTops.push(lTop);
        rightTops.push(rTop);

        // Straight transverse catenary strand across the street (lowest sag >= 7.05m above road!)
        const segs = 6;
        let prev = lTop;
        for (let k = 1; k <= segs; k++) {
          const u = k / segs;
          const pt = new THREE.Vector3().lerpVectors(lTop, rTop, u);
          pt.y -= Math.sin(u * Math.PI) * 0.48;
          festoonIronParts.push(makeBeam(prev, pt, 0.04, 0.04));
          if (k < segs) festoonBulbs.push(pt.clone().add(new THREE.Vector3(0, -0.14, 0)));
          prev = pt;
        }
      }

      // Criss-cross overhead party festoons between bays
      for (let i = 0; i < bayCount; i++) {
        const a = i % 2 === 0 ? leftTops[i] : rightTops[i];
        const b = i % 2 === 0 ? rightTops[i + 1] : leftTops[i + 1];
        const segs = 7;
        let prev = a;
        for (let k = 1; k <= segs; k++) {
          const u = k / segs;
          const pt = new THREE.Vector3().lerpVectors(a, b, u);
          pt.y -= Math.sin(u * Math.PI) * 0.54;
          festoonIronParts.push(makeBeam(prev, pt, 0.035, 0.035));
          if (k < segs) festoonBulbs.push(pt.clone().add(new THREE.Vector3(0, -0.14, 0)));
          prev = pt;
        }
      }
    };

    const addNeonMarqueeSign = (opts: {
      x: number;
      z: number;
      rotY: number;
      width: number;
      height: number;
      mountY: number;
      line1: string;
      line2: string;
      bgTop: string;
      bgBottom: string;
      border: string;
      textGlow: string;
      subColor: string;
    }): void => {
      const y = this.terrain.getHeight(opts.x, opts.z);
      const grp = new THREE.Group();
      grp.position.set(opts.x, y, opts.z);
      grp.rotation.y = opts.rotY;

      // Double-sided glowing marquee box cleanly mounted above street clearance
      const boxGeo = new THREE.BoxGeometry(opts.width + 0.4, opts.height + 0.36, 0.42);
      const box = new THREE.Mesh(boxGeo, poleMat);
      box.position.y = opts.mountY;
      grp.add(box);

      // Twin slim support columns framing the marquee cleanly at street edges
      const legHalf = opts.width * 0.5 + 0.35;
      const legGeo = new THREE.BoxGeometry(0.24, opts.mountY + opts.height * 0.45, 0.24);
      const legL = new THREE.Mesh(legGeo, poleMat);
      legL.position.set(-legHalf, (opts.mountY + opts.height * 0.45) * 0.5, 0);
      const legR = new THREE.Mesh(legGeo, poleMat);
      legR.position.set(legHalf, (opts.mountY + opts.height * 0.45) * 0.5, 0);
      grp.add(legL, legR);

      const tex = createBannerTexture(
        [
          {
            text: opts.line1,
            font: '800 40px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff8ec',
            glow: opts.textGlow,
            y: 48,
          },
          {
            text: opts.line2,
            font: '700 22px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: opts.subColor,
            y: 94,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: opts.bgTop,
          bgBottom: opts.bgBottom,
          borderColor: opts.border,
          accentStripe: opts.border,
        },
      );
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      this.marqueeMats.push(mat);

      const planeGeo = new THREE.PlaneGeometry(opts.width, opts.height);
      const front = new THREE.Mesh(planeGeo, mat);
      front.position.set(0, opts.mountY, 0.24);
      const back = new THREE.Mesh(planeGeo, mat);
      back.position.set(0, opts.mountY, -0.24);
      back.rotation.y = Math.PI;
      grp.add(front, back);

      this.root.add(grp);
      this.disposables.push(boxGeo, legGeo, tex, mat, planeGeo);
    };

    // Boulevard Saint-Laurent ("The Main" Nightlife) along (-468, -944) + adjacent Rue Clark / Boul. St-Laurent block
    addFestoonCorridor([-495, -994], [-405, -936], 6.4, 6, 7.6);
    addFestoonCorridor([-365, -994], [-465, -1059], 6.8, 6, 7.7);

    // ST-LAURENT · LIVE DJ · BAR glowing neon marquee overhead portal
    addNeonMarqueeSign({
      x: -453.4,
      z: -967.2,
      rotY: 0.99,
      width: 11.4,
      height: 2.6,
      mountY: 8.6,
      line1: 'ST-LAURENT · LIVE DJ · BAR',
      line2: 'THE MAIN · TERRASSES & CLUBS',
      bgTop: '#1a092b',
      bgBottom: '#35104a',
      border: '#ff3fa4',
      textGlow: '#ff3fa4',
      subColor: '#4be3ff',
    });

    // SCHWARTZ'S · DELI iconic red/gold neon marquee on Boulevard Saint-Laurent
    addNeonMarqueeSign({
      x: -414.6,
      z: -1026.5,
      rotY: 0.99,
      width: 11.8,
      height: 2.7,
      mountY: 8.7,
      line1: "SCHWARTZ'S · DELI",
      line2: 'SMOKED MEAT · BOUL. SAINT-LAURENT · 1928',
      bgTop: '#36090b',
      bgBottom: '#5e1116',
      border: '#ffbe33',
      textGlow: '#ff3b30',
      subColor: '#ffe07a',
    });

    // Rue Crescent (Downtown Nightlife) along (-648, 789) -> exact Rue Crescent centerline (-726, 782) to (-612, 861)
    addFestoonCorridor([-726, 782], [-612, 861], 6.6, 8, 7.6);

    // CRESCENT · PUBS & NIGHTLIFE glowing neon portal right over Rue Crescent near (-648, 789)
    addNeonMarqueeSign({
      x: -670.0,
      z: 820.7,
      rotY: 0.965,
      width: 11.8,
      height: 2.65,
      mountY: 8.6,
      line1: 'CRESCENT · PUBS & NIGHTLIFE',
      line2: 'DOWNTOWN · TERRASSES · LIVE MUSIC',
      bgTop: '#0d1e2b',
      bgBottom: '#1a384d',
      border: '#ffb838',
      textGlow: '#ffae2b',
      subColor: '#72ebff',
    });

    const fIronGeo = mergeGeometries(festoonIronParts);
    this.root.add(new THREE.Mesh(fIronGeo, poleMat));
    this.disposables.push(fIronGeo);

    if (festoonBulbs.length > 0) {
      const fBulbGeo = new THREE.SphereGeometry(0.18, 6, 5);
      const fBulbInst = new THREE.InstancedMesh(fBulbGeo, this.warmLanternMat, festoonBulbs.length);
      const d = new THREE.Object3D();
      festoonBulbs.forEach((p, idx) => {
        d.position.copy(p);
        d.updateMatrix();
        fBulbInst.setMatrixAt(idx, d.matrix);
      });
      fBulbInst.instanceMatrix.needsUpdate = true;
      this.root.add(fBulbInst);
      this.disposables.push(fBulbGeo, fBulbInst);
    }
  }

  /**
   * 12. Playful Montreal street potholes ("nids-de-poule") you can bunny-hop (Space) over!
   */
  private buildMontrealPotholes(): void {
    const spots: [number, number][] = [
      // Right along Avenue McGill College (~35m ahead of Downtown spawn!)
      [-230.5, 341.0],
      [-262.0, 319.5],
      // Rue Sainte-Catherine Ouest
      [-156.0, 226.0],
      // Boulevard Saint-Laurent MURAL corridor
      [-255.0, -922.0],
      [-298.0, -948.0],
      // Old Montreal Rue Notre-Dame
      [712.0, 340.0],
      // Plateau Avenue du Mont-Royal (between Café Rico & Mr. Chou!)
      [-825.0, -2632.0],
      [-796.0, -2674.0],
    ];

    const pCanvas = document.createElement('canvas');
    pCanvas.width = 128;
    pCanvas.height = 128;
    const pctx = pCanvas.getContext('2d')!;
    // Cracked asphalt outer halo
    pctx.strokeStyle = 'rgba(20, 24, 30, 0.72)';
    pctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.2;
      pctx.beginPath();
      pctx.moveTo(64, 64);
      pctx.lineTo(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 52);
      pctx.stroke();
    }
    // Irregular recessed asphalt pit
    const grad = pctx.createRadialGradient(64, 64, 8, 64, 64, 42);
    grad.addColorStop(0, 'rgba(12, 15, 20, 0.94)');
    grad.addColorStop(0.68, 'rgba(28, 32, 38, 0.88)');
    grad.addColorStop(0.85, 'rgba(130, 134, 140, 0.55)');
    grad.addColorStop(1, 'rgba(130, 134, 140, 0)');
    pctx.fillStyle = grad;
    pctx.beginPath();
    pctx.ellipse(64, 64, 46, 36, 0.2, 0, Math.PI * 2);
    pctx.fill();

    const pTex = new THREE.CanvasTexture(pCanvas);
    pTex.colorSpace = THREE.SRGBColorSpace;
    const pMat = new THREE.MeshBasicMaterial({
      map: pTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const pGeo = new THREE.PlaneGeometry(2.6, 2.1);
    pGeo.rotateX(-Math.PI / 2);

    spots.forEach(([x, z], idx) => {
      // Canonical curb stack: road +0.08, potholes +0.09 (Y_OFF_ROAD + 0.01), REV +0.13, crosswalks +0.155, sidewalks +0.20
      const y = this.terrain.getHeight(x, z) + 0.09;
      const m = new THREE.Mesh(pGeo, pMat);
      m.position.set(x, y, z);
      m.rotation.y = idx * 0.85;
      this.potholeGroup.add(m);
      this.potholes.push({ id: `ph-${idx}`, x, z, radius: 1.45, cooldownUntil: 0 });
    });

    this.disposables.push(pTex, pMat, pGeo);
  }

  /**
   * Toggle "Real Montreal" mode (pothole visuals & collision checks).
   */
  setRealMontreal(enabled: boolean): void {
    this.realMontreal = enabled;
    this.potholeGroup.visible = enabled;
  }

  isRealMontreal(): boolean {
    return this.realMontreal;
  }

  /**
   * Optional weather sync for Saint Joseph's Oratory hillside skirt & Lachine Canal bank lawns.
   */
  setSnowFactor(snowFactor: number): void {
    this.currentSnowFactor = snowFactor;
    const t = Math.max(0, Math.min(1, snowFactor * 0.85));
    this.oratoryHillMat.color
      .copy(MontrealLandmarks.ORATORY_HILL_GREEN)
      .lerp(MontrealLandmarks.ORATORY_HILL_SNOW, t);
    this.canalParkMat.color
      .copy(MontrealLandmarks.CANAL_PARK_GREEN)
      .lerp(MontrealLandmarks.CANAL_PARK_SNOW, t);
    if (this.oratoryHillMat.normalMap) {
      const ons = 0.54 * (1 - t * 0.62);
      this.oratoryHillMat.normalScale.set(ons, ons);
    }
    if (this.canalParkMat.normalMap) {
      const cns = 0.58 * (1 - t * 0.62);
      this.canalParkMat.normalScale.set(cns, cns);
    }
  }

  /**
   * Check whether the rider just rolled into a Montreal pothole or cleanly bunny-hopped over it!
   */
  checkPothole(
    riderX: number,
    riderZ: number,
    hopY: number,
    speedMs: number,
    now: number,
  ): 'hit' | 'hopped' | null {
    if (!this.realMontreal || !this.potholeGroup.visible || speedMs < 1.8) return null;
    for (const p of this.potholes) {
      if (now < p.cooldownUntil) continue;
      if (Math.hypot(riderX - p.x, riderZ - p.z) < p.radius) {
        p.cooldownUntil = now + 5000;
        return hopY >= 0.18 ? 'hopped' : 'hit';
      }
    }
    return null;
  }

  update(dt: number, twilightFactor: number): void {
    this.elapsed += dt;

    // Place Ville Marie 4-beam rotating rooftop searchlight: ONLY visible at dusk/twilight/night!
    const beamStrength = THREE.MathUtils.smoothstep(twilightFactor, 0.35, 0.92);
    const beamsActive = twilightFactor > 0.35 && beamStrength > 0.002;
    this.pvmBeamHolder.visible = beamsActive;
    if (beamsActive) {
      this.pvmBeaconGroup.rotation.y += dt * 0.35;
      this.pvmBeamMat.opacity = beamStrength * 0.32; // 0.00 in daylight, ~0.12 golden, 0.32 night
    } else {
      this.pvmBeamMat.opacity = 0;
    }
    this.pvmHubMat.emissiveIntensity = 0.15 + beamStrength * 1.15;
    this.crossMat.emissiveIntensity = 0.85 + twilightFactor * 0.9;
    // Farine Five Roses bright crimson neon boost at dusk/night
    const neonBoost = 0.95 + twilightFactor * 0.55;
    this.fiveRosesMat.color.setRGB(neonBoost, neonBoost * 0.96, neonBoost * 0.96);
    // Saint Joseph's Oratory lantern cupola + Jacques-Cartier Bridge Moment Factory animated LEDs!
    this.oratoryLanternMat.emissiveIntensity = 0.25 + twilightFactor * 1.45;
    const bridgeHue = (0.50 + Math.sin(this.elapsed * 0.22) * 0.16 + 1.0) % 1.0; // turquoise -> emerald -> violet sweep
    const bridgeGain = 0.95 + twilightFactor * 0.55;
    this.bridgeLedMat.color.setHSL(bridgeHue, 0.92, 0.58).multiplyScalar(bridgeGain);
    if (this.biosphereGlowMat) {
      this.biosphereGlowMat.emissiveIntensity = 0.52 + twilightFactor * 1.15;
    }
    if (this.habitatWinMat) {
      this.habitatWinMat.emissiveIntensity = 0.06 + twilightFactor * 1.15;
    }

    // Shimmering Lachine Canal turquoise Fresnel ripple scroll & twilight tone
    this.canalWaterRippleTex.offset.y -= dt * 0.045;
    this.canalWaterRippleTex.offset.x += dt * 0.012;
    this.canalWaterMat.color
      .copy(MontrealLandmarks.CANAL_WATER_DAY)
      .lerp(MontrealLandmarks.CANAL_WATER_NIGHT, twilightFactor * 0.82);
    this.canalWaterMat.emissive
      .copy(MontrealLandmarks.CANAL_WATER_EMISSIVE_DAY)
      .lerp(MontrealLandmarks.CANAL_WATER_EMISSIVE_NIGHT, twilightFactor);
    this.canalWaterMat.emissiveIntensity = 0.34 + twilightFactor * 0.24 + Math.sin(this.elapsed * 1.3) * 0.03;

    // Gentle wave bobbing for the 10 moored kayaks & pedal boats on the Lachine Canal
    if (this.canalBoats.length > 0) {
      for (let i = 0; i < this.canalBoats.length; i++) {
        const b = this.canalBoats[i];
        const wave = Math.sin(this.elapsed * 1.4 + b.phase);
        const roll = Math.sin(this.elapsed * 1.15 + b.phase * 1.7) * 0.045;
        const pitch = Math.cos(this.elapsed * 0.95 + b.phase * 1.3) * 0.025;
        this.boatDummy.position.set(b.x, b.baseY + wave * b.bobAmp, b.z);
        this.boatDummy.rotation.set(roll, b.yaw, pitch);
        this.boatDummy.updateMatrix();
        b.mesh.setMatrixAt(b.index, this.boatDummy.matrix);
        b.topMesh.setMatrixAt(b.index, this.boatDummy.matrix);
      }
      for (let i = 0; i < this.boatInstMeshes.length; i++) {
        this.boatInstMeshes[i].instanceMatrix.needsUpdate = true;
      }
    }

    // Warm lanterns, bistro strings, street festoons, church stained glass, clocks & Palais rainbow glow
    this.warmLanternMat.emissiveIntensity = 0.35 + twilightFactor * 1.85;
    this.stainedGlassMat.emissiveIntensity = 0.2 + twilightFactor * 1.65;
    this.notreDamePortalMat.emissiveIntensity = 0.24 + twilightFactor * 1.95;
    this.clockGlowMat.emissiveIntensity = 0.28 + twilightFactor * 1.35;
    this.palaisGlassMat.emissiveIntensity = 0.24 + twilightFactor * 1.5;
    for (let i = 0; i < this.twilightGlowMats.length; i++) {
      const g = this.twilightGlowMats[i];
      g.mat.emissiveIntensity = g.base + twilightFactor * g.boost;
    }

    // Quartier des Spectacles & Startupfest animated color-shifting party lights
    const hueA = (this.elapsed * 0.085) % 1;
    const hueB = (hueA + 0.34) % 1;
    MontrealLandmarks.TMP_COLOR.setHSL(hueA, 0.92, 0.56);
    this.festivalAccentMatA.color.copy(MontrealLandmarks.TMP_COLOR);
    this.festivalAccentMatA.emissive.copy(MontrealLandmarks.TMP_COLOR);
    this.festivalAccentMatA.emissiveIntensity =
      0.55 + twilightFactor * 2.1 + Math.sin(this.elapsed * 2.2) * 0.14;

    MontrealLandmarks.TMP_COLOR.setHSL(hueB, 0.92, 0.58);
    this.festivalAccentMatB.color.copy(MontrealLandmarks.TMP_COLOR);
    this.festivalAccentMatB.emissive.copy(MontrealLandmarks.TMP_COLOR);
    this.festivalAccentMatB.emissiveIntensity =
      0.55 + twilightFactor * 2.1 + Math.cos(this.elapsed * 2.2) * 0.14;

    // Conference & nightlife neon marquee daytime readability -> dramatic twilight/night pop
    const marqueeGain = 0.9 + twilightFactor * 0.62;
    for (let i = 0; i < this.marqueeMats.length; i++) {
      this.marqueeMats[i].color.setRGB(marqueeGain, marqueeGain, marqueeGain);
    }
  }

  dispose(): void {
    this.landmarksDisposed = true;
    this.pvmBeamMat.dispose();
    this.crossMat.dispose();
    this.fiveRosesMat.dispose();
    this.oratoryLanternMat.dispose();
    this.oratoryHillMat.dispose();
    this.canalParkMat.dispose();
    this.bridgeLedMat.dispose();
    this.canalWaterMat.dispose();
    this.canalWaterRippleTex.dispose();
    this.warmLanternMat.dispose();
    this.stainedGlassMat.dispose();
    this.notreDamePortalMat.dispose();
    this.clockGlowMat.dispose();
    this.palaisGlassMat.dispose();
    this.festivalAccentMatA.dispose();
    this.festivalAccentMatB.dispose();
    this.potholeGroup.clear();
    this.pvmBeamHolder.clear();
    for (const d of this.disposables) d.dispose();
  }
}
