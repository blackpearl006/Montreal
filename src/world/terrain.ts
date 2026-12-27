/**
 * Montreal ground terrain, 2K CC0 PBR macro-breakup shader, GPU-instanced
 * park grass blades & fallen autumn maple leaves, and St. Lawrence / Lachine
 * Canal water shaders.
 *
 * Adapted techniques (MIT License — terminum-labs/boris-bikes):
 *  - World-space multi-scale lawn macro-noise breakup & dry/clover/worn-earth
 *    variation adapted from `src/ground.js` and `src/green/lawn.js`.
 *  - Near-rider instanced grass tuft & fallen-leaf scatter concept adapted
 *    from `src/green/lawn.js`.
 *  - Multi-octave scrolling wave-normal ripples, calm wind slicks & grazing
 *    Fresnel reflection attenuation adapted from `src/road/water.js`.
 *
 * Textures (CC0 1.0 Public Domain — Poly Haven):
 *  - `grass_{diff,nor,rough}.webp` (leafy_grass 2K)
 *  - `leaf_litter_{diff,nor,rough}.webp` (forest_leaves_02 2K)
 *  - `soil_{diff,nor,rough}.webp` (park_dirt 2K)
 */
import * as THREE from 'three';
import type { TerrainGrid, WorldSeason } from './types';
import {
  TerrainHeightSampler,
  WATER_THRESHOLD_M,
  type TerrainSurfaceNormal,
} from './terrainHeight';
import { loadPbrMaps } from './textures';
import { computeParkWeight, distanceToLachineCanalEdgeM } from './ambientZones';

export { TerrainHeightSampler, WATER_THRESHOLD_M, type TerrainSurfaceNormal };

const WATER_LEVEL_Y = 0.85;

// ============================================================================
// Procedural Seamless Noise, Wave-Normal & Terrain-Depth DataTextures (0 ms)
// ============================================================================

function hash2D(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicValueNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/**
 * 256×256 seamless tileable 4-channel macro-noise DataTexture:
 * R: broad organic patches, G: medium blotches, B: crisp fine grain, A: ridge/vein noise.
 */
function createSeamlessNoiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r = periodicFbm(u, v, 4, 3, 17);
      const g = periodicFbm(u, v, 8, 3, 73);
      const b = periodicFbm(u, v, 24, 2, 139);
      const ridge = 1.0 - Math.abs(periodicFbm(u, v, 6, 3, 211) * 2.0 - 1.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.max(0, Math.min(255, r * 255)));
      data[idx + 1] = Math.round(Math.max(0, Math.min(255, g * 255)));
      data[idx + 2] = Math.round(Math.max(0, Math.min(255, b * 255)));
      data[idx + 3] = Math.round(Math.max(0, Math.min(255, ridge * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 256×256 seamless periodic water wave-normal DataTexture (RG = tangent slope XY in [0,1]).
 * Sampled at 4 rotated/scrolling world octaves for crisp, alias-free St. Lawrence & Lachine ripples.
 */
function createSeamlessWaveNormalTexture(size = 256): THREE.DataTexture {
  const hField = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Blend directional capillary ripples + isotropic periodic fBm for natural river chop
      const fbm = periodicFbm(u, v, 6, 4, 307);
      const swell1 = Math.sin((u * 4 + v * 2) * Math.PI * 2 + fbm * 2.2) * 0.22;
      const swell2 = Math.cos((u * 3 - v * 5) * Math.PI * 2 - fbm * 1.6) * 0.16;
      const chop = periodicFbm(u, v, 16, 3, 521) * 0.34;
      hField[y * size + x] = fbm * 0.55 + swell1 + swell2 + chop;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 2.8;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dhdx = (hField[y * size + xp] - hField[y * size + xm]) * strength;
      const dhdy = (hField[yp * size + x] - hField[ym * size + x]) * strength;
      const invL = 1 / Math.hypot(dhdx, dhdy, 1);
      const nx = -dhdx * invL;
      const ny = -dhdy * invL;
      const nz = invL;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Packs the 145×129 TerrainGrid into a tiny RGBA DataTexture encoding elevation
 * near/below water level (`R` = clamp((h + 2) / 14, 0, 1)) for real shoreline depth tinting.
 */
function createTerrainDepthTexture(grid: TerrainGrid): THREE.DataTexture {
  const { cols, rows, heights } = grid;
  const data = new Uint8Array(cols * rows * 4);
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const h = heights[cz * cols + cx] ?? 0;
      const encH = Math.max(0, Math.min(1, (h + 2.0) / 14.0));
      // Approximate local slope/shallowness proximity in G channel
      const depth = Math.max(0, WATER_LEVEL_Y - h);
      const shallow = Math.max(0, Math.min(1, 1.0 - depth / 0.75));
      const idx = (cz * cols + cx) * 4;
      data[idx] = Math.round(encH * 255);
      data[idx + 1] = Math.round(shallow * 255);
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolidFallbackTexture(r: number, g: number, b: number): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Procedural Sugar Maple Leaf Silhouette Texture + 3D Grass Tuft & Leaf Geometries
// ============================================================================

/**
 * Crisp 256×256 procedural 5-lobed Quebec sugar maple leaf silhouette with central stem & veins.
 */
function createMapleLeafTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Subtle organic radial luminance gradient so per-instance color tints richly
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 120, 118);
  grad.addColorStop(0, '#f4ede2');
  grad.addColorStop(0.55, '#dfd6c8');
  grad.addColorStop(1, '#b6aa98');
  ctx.fillStyle = grad;

  // Classic 5-lobed Acer saccharum (sugar maple) leaf outline
  ctx.beginPath();
  ctx.moveTo(128, 224);
  ctx.lineTo(122, 198);
  // Lower-left lobe
  ctx.lineTo(86, 206);
  ctx.lineTo(94, 184);
  ctx.lineTo(44, 174);
  ctx.lineTo(66, 152);
  ctx.lineTo(28, 126);
  ctx.lineTo(62, 114);
  // Mid-left lobe
  ctx.lineTo(42, 74);
  ctx.lineTo(78, 84);
  ctx.lineTo(86, 56);
  ctx.lineTo(106, 86);
  // Central pointed sugar-maple crown lobe
  ctx.lineTo(102, 46);
  ctx.lineTo(118, 56);
  ctx.lineTo(128, 16);
  ctx.lineTo(138, 56);
  ctx.lineTo(154, 46);
  ctx.lineTo(150, 86);
  // Mid-right lobe
  ctx.lineTo(170, 56);
  ctx.lineTo(178, 84);
  ctx.lineTo(214, 74);
  ctx.lineTo(194, 114);
  // Lower-right lobe
  ctx.lineTo(228, 126);
  ctx.lineTo(190, 152);
  ctx.lineTo(212, 174);
  ctx.lineTo(162, 184);
  ctx.lineTo(170, 206);
  ctx.lineTo(134, 198);
  ctx.closePath();
  ctx.fill();

  // Petiole stem
  ctx.strokeStyle = '#7a6855';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 196);
  ctx.quadraticCurveTo(132, 224, 124, 248);
  ctx.stroke();

  // Subtle darker primary leaf veins for close-up realism
  ctx.strokeStyle = 'rgba(72, 48, 30, 0.34)';
  ctx.lineWidth = 2.6;
  const veins: Array<[number, number]> = [
    [128, 30],
    [60, 86],
    [196, 86],
    [52, 148],
    [204, 148],
  ];
  for (const [vx, vy] of veins) {
    ctx.beginPath();
    ctx.moveTo(128, 190);
    ctx.lineTo(vx, vy);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multi-blade 3D grass tuft cluster (9 tapered, arched blades fanned radially).
 * Vertex colors encode rich base AO darkening -> sunlit tip gradient so tufts blend
 * seamlessly into the 2K PBR terrain below with zero harsh seam.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const bladeCount = 10;
  // Each blade: 5 vertices (base L/R, mid L/R, tip), 3 triangles (30 tris/tuft)
  const vertsPerBlade = 5;
  const positions = new Float32Array(bladeCount * vertsPerBlade * 3);
  const normals = new Float32Array(bladeCount * vertsPerBlade * 3);
  const colors = new Float32Array(bladeCount * vertsPerBlade * 3);
  const indices: number[] = [];

  let seed = 419;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let vOff = 0;
  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (rnd() - 0.5) * 0.65;
    const rad = 0.04 + rnd() * 0.46;
    const ox = Math.cos(angle) * rad;
    const oz = Math.sin(angle) * rad;

    // Blade yaw & soft natural outward arch (boris-bikes lawn.js inspired: low, lush, never spiky)
    const yaw = angle + (rnd() - 0.5) * 1.35;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const height = 0.055 + rnd() * 0.072; // 5.5–12.7 cm natural park grass blades
    const halfW = 0.014 + rnd() * 0.008;
    const leanMid = 0.030 + rnd() * 0.036;
    const leanTip = leanMid * 2.35 + rnd() * 0.04;

    // Rich natural base-to-tip gradient matched to Mount Royal / Montreal park turf
    const isDry = rnd() < 0.20;
    const shade = 0.90 + rnd() * 0.18;
    const rootR = (isDry ? 0.78 : 0.66) * shade;
    const rootG = (isDry ? 0.70 : 0.76) * shade;
    const rootB = (isDry ? 0.46 : 0.50) * shade;
    const midR = (isDry ? 0.96 : 0.84) * shade;
    const midG = (isDry ? 0.86 : 0.94) * shade;
    const midB = (isDry ? 0.56 : 0.62) * shade;
    const tipR = (isDry ? 1.12 : 0.98) * shade;
    const tipG = (isDry ? 0.98 : 1.08) * shade;
    const tipB = (isDry ? 0.64 : 0.70) * shade;

    const tx = -sinY;
    const tz = cosY;
    const nx = cosY * 0.18;
    const ny = 0.98;
    const nz = sinY * 0.18;

    const baseIdx = vOff;
    const pushVert = (px: number, py: number, pz: number, cr: number, cg: number, cb: number) => {
      const p3 = vOff * 3;
      positions[p3] = px;
      positions[p3 + 1] = py;
      positions[p3 + 2] = pz;
      normals[p3] = nx;
      normals[p3 + 1] = ny;
      normals[p3 + 2] = nz;
      colors[p3] = cr;
      colors[p3 + 1] = cg;
      colors[p3 + 2] = cb;
      vOff++;
    };

    // Sink base 1.0 cm into terrain so sloped hills never expose floating blade roots
    pushVert(ox - tx * halfW, -0.01, oz - tz * halfW, rootR, rootG, rootB);
    pushVert(ox + tx * halfW, -0.01, oz + tz * halfW, rootR, rootG, rootB);
    const midW = halfW * 0.64;
    pushVert(
      ox + cosY * leanMid - tx * midW,
      height * 0.54,
      oz + sinY * leanMid - tz * midW,
      midR,
      midG,
      midB,
    );
    pushVert(
      ox + cosY * leanMid + tx * midW,
      height * 0.54,
      oz + sinY * leanMid + tz * midW,
      midR,
      midG,
      midB,
    );
    pushVert(
      ox + cosY * leanTip,
      height,
      oz + sinY * leanTip,
      tipR,
      tipG,
      tipB,
    );

    indices.push(
      baseIdx,
      baseIdx + 1,
      baseIdx + 2,
      baseIdx + 1,
      baseIdx + 3,
      baseIdx + 2,
      baseIdx + 2,
      baseIdx + 3,
      baseIdx + 4,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Cluster of 5 curled 3D fallen autumn maple leaves resting organically on the turf.
 * Strictly upward (+Y) CCW winding so top leaf faces catch direct sun & sky hemisphere light.
 */
function createFallenLeafClusterGeometry(): THREE.BufferGeometry {
  const leafCount = 5;
  const positions = new Float32Array(leafCount * 4 * 3);
  const normals = new Float32Array(leafCount * 4 * 3);
  const uvs = new Float32Array(leafCount * 4 * 2);
  const indices: number[] = [];

  let seed = 887;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < leafCount; i++) {
    const angle = (i / leafCount) * Math.PI * 2 + (rnd() - 0.5) * 0.7;
    const dist = i === 0 ? 0.04 : 0.16 + rnd() * 0.36;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const cy = 0.022 + rnd() * 0.016;
    const yaw = rnd() * Math.PI * 2;
    const halfS = 0.068 + rnd() * 0.042; // 14–22 cm realistic sugar maple leaves
    const curl = 0.012 + rnd() * 0.014;
    const tiltX = (rnd() - 0.5) * 0.14;
    const tiltZ = (rnd() - 0.5) * 0.14;

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // CCW when viewed from +Y: (-X,-Z) -> (-X,+Z) -> (+X,+Z) -> (+X,-Z)
    const corners: Array<[number, number, number, number, number]> = [
      [-halfS, curl, -halfS, 0, 0],
      [-halfS, -curl * 0.3, halfS, 0, 1],
      [halfS, curl, halfS, 1, 1],
      [halfS, -curl * 0.3, -halfS, 1, 0],
    ];

    const base = i * 4;
    for (let k = 0; k < 4; k++) {
      const [lx, ly, lz, u, v] = corners[k];
      const wx = cx + lx * c - lz * s;
      const wz = cz + lx * s + lz * c;
      const wy = cy + ly + lx * tiltX + lz * tiltZ;
      const p3 = (base + k) * 3;
      positions[p3] = wx;
      positions[p3 + 1] = wy;
      positions[p3 + 2] = wz;
      normals[p3] = tiltX;
      normals[p3 + 1] = 1.0;
      normals[p3 + 2] = tiltZ;
      const u2 = (base + k) * 2;
      uvs[u2] = u;
      uvs[u2 + 1] = v;
    }

    // Upward (+Y) front-facing winding
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// Fast 2D Surface Exclusion Rasterizer for Near-Rider Grass & Fallen Leaves
// ============================================================================

const SURFACE_GRID_N = 96; // 96×96 grid at 1.0 m resolution (covers ±48 m around focus)
const SURFACE_HALF_M = 48;
const CELL_OPEN = 0;
const CELL_PARK_OVERLAY = 1;
const CELL_BLOCKED = 2;

const IGNORED_ANCESTOR_NAMES = new Set([
  'montreal-birds',
  'montreal-makehuman-crowd',
  'MontrealTrafficSignals',
  'bixiStations',
  'opencities-hover-highlight',
]);

function isExcludedFromRaster(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.name && IGNORED_ANCESTOR_NAMES.has(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Extra Montreal waterfront & campus park lawn zones not fully covered by `ambientZones`
 * (e.g. Old Port sloped green bank & La Grande Roue foreground park lawn).
 */
function computeGroundParkMask(x: number, z: number, elevM: number): number {
  let w = computeParkWeight(x, z, elevM);
  // Old Port sloped waterfront lawn & Grande Roue green promenade verge
  if (x >= 1110 && x <= 1465 && z >= -490 && z <= 135) {
    const fx = Math.min(1, Math.min((x - 1110) / 35, (1465 - x) / 35));
    const fz = Math.min(1, Math.min((z + 490) / 35, (135 - z) / 35));
    w = Math.max(w, Math.min(fx, fz) * 0.78);
  }
  // Mount Royal upper slopes & parkland always strongly green
  const hillT = Math.max(0, Math.min(1, (elevM - 42) / 26));
  return Math.max(w, hillT);
}

// ============================================================================
// TerrainSampler
// ============================================================================

export class TerrainSampler extends TerrainHeightSampler {
  constructor(grid: TerrainGrid) {
    super(grid);
  }

  /**
   * Build the continuous Montreal ground terrain mesh + sunlit St. Lawrence water plane
   * + GPU-instanced park grass blades & fallen autumn maple leaves around the rider.
   *
   * Triangulation invariant: `THREE.PlaneGeometry(width, depth, cols - 1, rows - 1)` rotated
   * `-PI / 2` around X places vertex `cz * cols + cx` at `(minX + cx * stepX, h, minZ + cz * stepZ)`
   * and splits every cell along the anti-diagonal `tx + tz = 1` into triangles `(a,b,d)` and
   * `(b,c,d)`. `TerrainHeightSampler.getHeight()` and `getSurfaceNormal()` rely directly on this
   * exact triangulation for 0.000 m terrain-to-road conformance; do not change cell winding or
   * subdivision orientation without updating `terrainHeight.ts` in lockstep.
   */
  createTerrainMeshes(): {
    groundMesh: THREE.Mesh;
    groundMat: THREE.MeshStandardMaterial;
    waterMesh: THREE.Mesh;
    waterMat: THREE.MeshStandardMaterial;
    updateGroundColors: (snowFactor: number, isNight: boolean, season?: WorldSeason) => void;
    updateWaterTime: (timeSec: number) => void;
  } {
    const g = this.grid;
    const width = g.maxX - g.minX;
    const depth = g.maxZ - g.minZ;
    const geo = new THREE.PlaneGeometry(width, depth, g.cols - 1, g.rows - 1);
    geo.rotateX(-Math.PI / 2);

    const centerX = (g.minX + g.maxX) * 0.5;
    const centerZ = (g.minZ + g.maxZ) * 0.5;
    geo.translate(centerX, 0, centerZ);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const h = g.heights[i] ?? 0;
      pos.setY(i, h);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    // Shared procedural seamless GPU lookup textures (zero network delay)
    const pbrDisposables: Array<{ dispose: () => void }> = [];
    const noiseTex = createSeamlessNoiseTexture(256);
    const waveTex = createSeamlessWaveNormalTexture(256);
    const terrainDepthTex = createTerrainDepthTexture(g);
    const leafFallbackTex = createSolidFallbackTexture(142, 112, 58);
    const soilFallbackTex = createSolidFallbackTexture(121, 100, 60);
    pbrDisposables.push(noiseTex, waveTex, terrainDepthTex, leafFallbackTex, soilFallbackTex);

    // ------------------------------------------------------------------------
    // 1. Ground Material — 2K CC0 PBR + Dual-Scale Macro Noise + Seasonal Blend
    // ------------------------------------------------------------------------
    const groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.24,
    });

    const groundUniforms = {
      tNoise: { value: noiseTex as THREE.Texture },
      tLeafLitter: { value: leafFallbackTex as THREE.Texture },
      tSoil: { value: soilFallbackTex as THREE.Texture },
      uHasLeafLitter: { value: 0.0 },
      uHasSoil: { value: 0.0 },
      uAutumnMix: { value: 1.0 },
      uSpringMix: { value: 0.0 },
      uWinterMix: { value: 0.0 },
      uSnowMix: { value: 0.0 },
      uIsNight: { value: 0.0 },
    };

    groundMat.customProgramCacheKey = () => 'mtl-ground-pbr-macro-v4';
    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.tNoise = groundUniforms.tNoise;
      shader.uniforms.tLeafLitter = groundUniforms.tLeafLitter;
      shader.uniforms.tSoil = groundUniforms.tSoil;
      shader.uniforms.uHasLeafLitter = groundUniforms.uHasLeafLitter;
      shader.uniforms.uHasSoil = groundUniforms.uHasSoil;
      shader.uniforms.uAutumnMix = groundUniforms.uAutumnMix;
      shader.uniforms.uSpringMix = groundUniforms.uSpringMix;
      shader.uniforms.uWinterMix = groundUniforms.uWinterMix;
      shader.uniforms.uSnowMix = groundUniforms.uSnowMix;
      shader.uniforms.uIsNight = groundUniforms.uIsNight;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vGroundWorld;\nvarying float vGroundUp;',
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vGroundUp = normal.y;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D tNoise;
uniform sampler2D tLeafLitter;
uniform sampler2D tSoil;
uniform float uHasLeafLitter;
uniform float uHasSoil;
uniform float uAutumnMix;
uniform float uSpringMix;
uniform float uWinterMix;
uniform float uSnowMix;
uniform float uIsNight;
varying vec3 vGroundWorld;
varying float vGroundUp;
float gRoughVar;
vec2 gRot37(vec2 p) {
  return vec2(p.x * 0.7986355 - p.y * 0.6018150, p.x * 0.6018150 + p.y * 0.7986355);
}`,
        )
        // World-space dual-scale rotated 2K PBR grass sampling (eliminates repeating grid seams)
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
{
  vec2 wp = vGroundWorld.xz;
  float far = length(vViewPosition);
  vec4 nm = texture2D(tNoise, wp / 53.0);
  vec2 uvNear = wp / 5.4;
  vec2 uvMacro = gRot37(wp + vec2(37.2, -19.4)) / 16.8;
  float blend = clamp(0.32 + 0.42 * nm.r + 0.24 * smoothstep(24.0, 140.0, far), 0.15, 0.85);
  vec3 gNear = texture2D(map, uvNear).rgb;
  vec3 gMacro = texture2D(map, uvMacro).rgb;
  vec3 gTex = mix(gNear, gMacro, blend);
  // Preserve crisp 2K micro-contrast while lifting linear albedo so park turf & snow read richly
  float gLum = dot(gTex, vec3(0.299, 0.587, 0.114));
  vec3 gCal = mix(vec3(gLum), gTex, 0.62) * 1.92 + vec3(0.10, 0.13, 0.09);
  gCal = clamp(gCal, vec3(0.18), vec3(1.28));
  diffuseColor.rgb *= mix(gCal, vec3(0.86 + 0.28 * gLum), uSnowMix * 0.72);
}
#endif`,
        )
        // Multi-scale organic lawn breakup, clover, dry straw, 2K soil, 2K autumn leaf litter, rock & snow
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  vec2 wp = vGroundWorld.xz;
  float far = length(vViewPosition);
  // 3 compact 4-channel seamless noise taps cover 5 spatial octaves (saves 50% bandwidth!)
  vec4 nA = texture2D(tNoise, wp / 137.0);
  vec4 nB = texture2D(tNoise, wp / 31.0 + vec2(0.19, 0.47));
  vec4 nC = texture2D(tNoise, wp.yx / 4.2 - vec2(0.31, 0.13));
  gRoughVar = nB.g;

  // Detect green park/hillside turf vs neutral grey urban ground from vertex color greenness
  float greenExcess = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.88) * 5.2, 0.0, 1.0);
  float hillMask = smoothstep(34.0, 62.0, vGroundWorld.y);
  float parkMask = clamp(max(hillMask, greenExcess * 1.15), 0.0, 1.0);
  float nightDim = mix(1.0, 0.42, uIsNight);

  // Organic tufts & sunlit/shaded meadow hollows (adapted from boris-bikes lawn.js)
  float patchMacro = nA.r * 0.52 + nB.g * 0.33 + nC.r * 0.15;
  float microTuft = mix(0.84 + 0.32 * nC.g, 0.74 + 0.50 * nC.b, smoothstep(38.0, 4.0, far));
  vec3 c = diffuseColor.rgb;
  vec3 mossShade = c * vec3(0.64, 0.84, 0.58);
  vec3 sunTurf = c * vec3(1.08, 1.14, 0.78);
  c = mix(c, mix(mossShade, sunTurf, smoothstep(0.24, 0.78, patchMacro)) * microTuft, parkMask * 0.90);

  // Subtle clover patches & sun-dried golden meadow grass
  float clover = smoothstep(0.55, 0.72, nB.r * 0.55 + nC.g * 0.45) * parkMask;
  c = mix(c, c * vec3(0.74, 0.98, 0.80), clover * (0.48 - uAutumnMix * 0.16));
  float dryPatch = smoothstep(0.58, 0.84, nA.g * 0.48 + (1.0 - nB.g) * 0.34 + nC.b * 0.18) * parkMask;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(lum * 1.38, lum * 1.18, lum * 0.64), dryPatch * (0.30 + uAutumnMix * 0.18));

  // Worn earth / natural park soil breakup (branch-guarded 2K Poly Haven park_dirt)
  float wornTrack = 1.0 - smoothstep(0.010, 0.040 + nC.r * 0.022, abs(nA.a - 0.52));
  float soilAmt = parkMask * clamp(
    smoothstep(0.70, 0.84, nB.r * 0.52 + nC.g * 0.32 + nC.b * 0.16) * 0.58 +
    wornTrack * smoothstep(0.40, 0.70, nB.g) * 0.38,
    0.0, 0.64
  ) * (1.0 - uSnowMix * 0.8);
  if (soilAmt > 0.01) {
    vec3 soilTex = uHasSoil > 0.5
      ? mix(texture2D(tSoil, wp / 4.2).rgb, texture2D(tSoil, gRot37(wp) / 13.5).rgb, 0.42) * 1.25 * nightDim
      : vec3(0.22, 0.17, 0.11) * (0.7 + 0.5 * nC.b) * nightDim;
    c = mix(c, soilTex, soilAmt);
  }

  // Exposed Mount Royal Laurentian limestone & bedrock on steeper hillsides
  float rockMask = hillMask * smoothstep(0.945, 0.76, vGroundUp) * smoothstep(0.36, 0.74, nB.g * 0.65 + nC.a * 0.35);
  if (rockMask > 0.01) {
    vec3 limestone = vec3(0.35, 0.33, 0.30) * (0.72 + 0.52 * nC.b) * nightDim;
    c = mix(c, limestone, rockMask * 0.70);
  }

  // Fallen autumn maple leaf litter carpet (branch-guarded 2K Poly Haven forest_leaves_02)
  float leafWeight = clamp(uAutumnMix * 1.0 + uWinterMix * 0.25 + uSpringMix * 0.12, 0.0, 1.0);
  float leafPatch = smoothstep(0.42, 0.76, nA.r * 0.40 + nB.g * 0.38 + nC.r * 0.22);
  float leafZone = clamp(hillMask * 0.95 + parkMask * 0.60, 0.0, 1.0);
  float leafAmt = leafWeight * leafZone * leafPatch * 0.58 * (1.0 - uSnowMix * 0.78);
  if (leafAmt > 0.01) {
    vec3 leafTex = uHasLeafLitter > 0.5
      ? mix(texture2D(tLeafLitter, wp / 3.4).rgb, texture2D(tLeafLitter, gRot37(wp) / 10.5).rgb, 0.40) * 1.42 * nightDim
      : mix(vec3(0.46, 0.25, 0.09), vec3(0.64, 0.36, 0.11), nC.g) * nightDim;
    vec3 crimsonTint = mix(vec3(1.08, 0.86, 0.66), vec3(1.24, 0.68, 0.40), smoothstep(0.45, 0.82, nB.a));
    c = mix(c, leafTex * crimsonTint, leafAmt);
  }

  // Winter wind-swept snow drifts & micro-sparkle (exposing dark limestone & leaf pockets on steep slopes)
  float effSnow = max(uSnowMix, uWinterMix * 0.68);
  if (effSnow > 0.01) {
    float driftNoise = nA.r * 0.45 + nB.g * 0.35 + nC.r * 0.20;
    float slopeHold = smoothstep(0.74, 0.93, vGroundUp);
    float snowMask = clamp(smoothstep(0.28 - effSnow * 0.26, 0.72 - effSnow * 0.42, driftNoise) * slopeHold * effSnow * 1.15, 0.0, 0.94);
    vec3 snowCol = mix(vec3(0.84, 0.89, 0.95), vec3(0.95, 0.97, 1.00), nC.b) * nightDim;
    snowCol *= 0.94 + 0.12 * nC.a;
    c = mix(c, snowCol, snowMask);
  }

  diffuseColor.rgb = c;
}`,
        )
        // Keep grass realistically matte (never glossy plastic), reusing gRoughVar (zero extra texture fetch!)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(max(roughnessFactor, 0.86), 0.76, uSnowMix * 0.55) + (gRoughVar - 0.5) * 0.08, 0.68, 0.98);`,
        );
    };

    // Progressive 2K CC0 Poly Haven PBR loads (zero 512px downsampling!)
    const repeatX = Math.max(1, Math.round(width / 12));
    const repeatY = Math.max(1, Math.round(depth / 12));
    let groundDisposed = false;
    let latestSnowFactor = 0;
    let latestIsNight = false;
    // Match AtmosphereSystem's default season ('autumn') so Mount Royal & parks show rich autumn immediately
    let latestSeason: WorldSeason = 'autumn';
    let grassRoughLoaded = false;

    const syncGroundSeasonUniforms = () => {
      const snowClamped = Math.max(0, Math.min(1, latestSnowFactor));
      groundUniforms.uSnowMix.value = snowClamped;
      groundUniforms.uAutumnMix.value = latestSeason === 'autumn' ? 1.0 - snowClamped * 0.82 : 0.0;
      groundUniforms.uSpringMix.value = latestSeason === 'spring' ? 1.0 - snowClamped * 0.8 : 0.0;
      groundUniforms.uWinterMix.value = latestSeason === 'winter' ? 1.0 : 0.0;
      groundUniforms.uIsNight.value = latestIsNight ? 1.0 : 0.0;
      if (groundMat.normalMap) {
        const ns = 0.78 * (1 - snowClamped * 0.58);
        groundMat.normalScale.set(ns, ns);
      }
      if (grassRoughLoaded) {
        groundMat.roughness = 0.96 - snowClamped * 0.08;
        groundMat.envMapIntensity = 0.22;
      }
    };

    pbrDisposables.push(
      loadPbrMaps('grass', {
        repeatX,
        repeatY,
        onDiffLoad: (tex) => {
          if (groundDisposed) return;
          tex.anisotropy = 8;
          groundMat.map = tex;
          groundMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (groundDisposed) return;
          tex.anisotropy = 4;
          groundMat.normalMap = tex;
          syncGroundSeasonUniforms();
          groundMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (groundDisposed) return;
          grassRoughLoaded = true;
          groundMat.roughnessMap = tex;
          syncGroundSeasonUniforms();
          groundMat.needsUpdate = true;
        },
      }),
    );

    // Progressive 2K fallen autumn leaf-litter & natural park soil diffuse-only loads
    // (avoids uploading unused 2K normal/roughness maps to GPU VRAM!)
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const auxLoader = new THREE.TextureLoader();
      const loadDiffuseOnly = (
        url: string,
        aniso: number,
        onLoad: (tex: THREE.Texture) => void,
      ) => {
        const handle = auxLoader.load(
          url,
          (tex) => {
            if (groundDisposed) {
              tex.dispose();
              return;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = aniso;
            onLoad(tex);
          },
          undefined,
          () => {
            // Keep 0ms fallback cleanly on failure
          },
        );
        handle.colorSpace = THREE.SRGBColorSpace;
        handle.wrapS = THREE.RepeatWrapping;
        handle.wrapT = THREE.RepeatWrapping;
        pbrDisposables.push(handle);
      };
      loadDiffuseOnly('./textures/pbr/leaf_litter_diff.webp', 8, (tex) => {
        groundUniforms.tLeafLitter.value = tex;
        groundUniforms.uHasLeafLitter.value = 1.0;
      });
      loadDiffuseOnly('./textures/pbr/soil_diff.webp', 4, (tex) => {
        groundUniforms.tSoil.value = tex;
        groundUniforms.uHasSoil.value = 1.0;
      });
    }

    const groundMesh = new THREE.Mesh(geo, groundMat);
    groundMesh.name = 'montreal-ground-terrain';
    groundMesh.receiveShadow = true;

    // ------------------------------------------------------------------------
    // 2. GPU-Instanced 3D Grass Blades & Fallen Autumn Maple Leaves (~40 m band)
    // ------------------------------------------------------------------------
    const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const isMobileLike =
      isBrowser &&
      ((window.innerWidth > 0 && window.innerWidth <= 768) ||
        /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent));

    const maxGrassInstances = isMobileLike ? 700 : 1850;
    const maxLeafInstances = isMobileLike ? 450 : 1250;

    const foliageUniforms = {
      uTime: { value: 0 },
      uCamXZ: { value: new THREE.Vector2(0, 0) },
      uSnowHide: { value: 0 },
      uSeasonTint: { value: new THREE.Color(0x6d7d3d) },
    };

    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.32,
      side: THREE.DoubleSide,
    });
    grassMat.customProgramCacheKey = () => 'mtl-grass-tufts-v3';
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = foliageUniforms.uTime;
      shader.uniforms.uCamXZ = foliageUniforms.uCamXZ;
      shader.uniforms.uSnowHide = foliageUniforms.uSnowHide;
      shader.uniforms.uSeasonTint = foliageUniforms.uSeasonTint;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
uniform vec2 uCamXZ;
uniform float uSnowHide;
varying float vBladeTip;
varying vec3 vGrassUpView;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vBladeTip = clamp(position.y / 0.11, 0.0, 1.0);
vec3 upWorldG = vec3(normal.x * 0.14, 1.0, normal.z * 0.14);
#ifdef USE_INSTANCING
  vec3 instPos = instanceMatrix[3].xyz;
  float distCam = length(instPos.xz - uCamXZ);
  float distFade = smoothstep(42.0, 28.0, distCam) * (1.0 - uSnowHide * 0.72);
  transformed.y *= distFade;
  transformed.xz *= mix(0.65, 1.0, distFade);
  float gust = sin(uTime * 1.85 + instPos.x * 0.23 + instPos.z * 0.19) * 0.65
             + sin(uTime * 3.10 + instPos.x * 0.51 - instPos.z * 0.37) * 0.35;
  float sway = vBladeTip * vBladeTip * 0.028 * distFade;
  transformed.x += gust * sway;
  transformed.z += gust * sway * 0.6;
  upWorldG = normalize(mat3(instanceMatrix) * upWorldG);
#endif
vGrassUpView = normalize((viewMatrix * vec4(upWorldG, 0.0)).xyz);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uSeasonTint;\nvarying float vBladeTip;\nvarying vec3 vGrassUpView;',
        )
        // Always orient blade shading skyward so backfaces never flip dark into the ground!
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
normal = normalize(vGrassUpView);`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
// Rich ground-matched grass color with natural sunlit warm tip highlight
diffuseColor.rgb *= mix(uSeasonTint * 0.94, uSeasonTint * 1.44, vBladeTip);`,
        )
        // Subtle subsurface sun-through-grass warmth on blade tips (boris-bikes mat.js inspired)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * (0.06 + 0.11 * vBladeTip);`,
        );
    };

    const grassTuftMesh = new THREE.InstancedMesh(grassGeo, grassMat, maxGrassInstances);
    grassTuftMesh.name = 'montreal-grass-tufts';
    // Pre-allocate instanceColor BEFORE first render so Three.js compiles USE_INSTANCING_COLOR cleanly
    grassTuftMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    grassTuftMesh.count = 0;
    grassTuftMesh.frustumCulled = false;
    grassTuftMesh.castShadow = false;
    grassTuftMesh.receiveShadow = false;

    const leafTex = createMapleLeafTexture();
    const leafGeo = createFallenLeafClusterGeometry();
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: leafTex,
      alphaTest: 0.42,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.30,
      side: THREE.DoubleSide,
    });
    leafMat.customProgramCacheKey = () => 'mtl-fallen-leaves-v3';
    leafMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCamXZ = foliageUniforms.uCamXZ;
      shader.uniforms.uSnowHide = foliageUniforms.uSnowHide;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec2 uCamXZ;\nuniform float uSnowHide;\nvarying vec3 vLeafUpView;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vec3 upWorldL = vec3(0.0, 1.0, 0.0);
#ifdef USE_INSTANCING
  vec3 lPos = instanceMatrix[3].xyz;
  float lDist = length(lPos.xz - uCamXZ);
  float lFade = smoothstep(40.0, 26.0, lDist) * smoothstep(0.88, 0.35, uSnowHide);
  transformed *= lFade;
  upWorldL = normalize(mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0));
#endif
vLeafUpView = normalize((viewMatrix * vec4(upWorldL, 0.0)).xyz);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLeafUpView;')
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
normal = normalize(vLeafUpView);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * 0.14;`,
        );
    };

    const mapleLeafMesh = new THREE.InstancedMesh(leafGeo, leafMat, maxLeafInstances);
    mapleLeafMesh.name = 'montreal-fallen-maple-leaves';
    // Pre-allocate instanceColor BEFORE first render so Three.js compiles USE_INSTANCING_COLOR cleanly
    mapleLeafMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mapleLeafMesh.count = 0;
    mapleLeafMesh.frustumCulled = false;
    mapleLeafMesh.castShadow = false;
    mapleLeafMesh.receiveShadow = false;

    pbrDisposables.push(grassGeo, grassMat, leafGeo, leafMat);
    if (leafTex) pbrDisposables.push(leafTex);

    if (isBrowser) {
      groundMesh.add(grassTuftMesh, mapleLeafMesh);
    }

    // 96×96 (1 m cell) exclusion & park-overlay height rasterizer around rider focus
    const surfaceCells = new Uint8Array(SURFACE_GRID_N * SURFACE_GRID_N);
    const overlayYOffs = new Float32Array(SURFACE_GRID_N * SURFACE_GRID_N);
    let lastGridX = Number.NaN;
    let lastGridZ = Number.NaN;
    let lastSceneMeshCount = -1;
    let lastFoliageSeason: WorldSeason = latestSeason;
    let lastFoliageSnowBucket = -1;

    // Reusable scratch objects (zero per-frame allocations!)
    const scratchCamDir = new THREE.Vector3();
    const scratchBox = new THREE.Box3();
    const scratchLocalBox = new THREE.Box3();
    const scratchV0 = new THREE.Vector3();
    const scratchV1 = new THREE.Vector3();
    const scratchV2 = new THREE.Vector3();
    const scratchMat4 = new THREE.Matrix4();
    const scratchPos = new THREE.Vector3();
    const scratchQuat = new THREE.Quaternion();
    const scratchScale = new THREE.Vector3();
    const scratchUp = new THREE.Vector3(0, 1, 0);
    const scratchNorm = new THREE.Vector3();
    const scratchYawQuat = new THREE.Quaternion();
    const scratchTiltQuat = new THREE.Quaternion();
    const scratchCol = new THREE.Color();

    const AUTUMN_LEAF_PALETTE = [
      new THREE.Color(0xeb4524), // Québec sugar-maple crimson
      new THREE.Color(0xf77b24), // Burnt maple orange
      new THREE.Color(0xf7c234), // Golden autumn ochre
      new THREE.Color(0xc96528), // Russet forest leaf
      new THREE.Color(0xf09b2e), // Warm amber maple
    ];
    const SUMMER_LEAF_PALETTE = [
      new THREE.Color(0x9a7d48),
      new THREE.Color(0xa88b50),
      new THREE.Color(0x887242),
    ];

    const rasterizeTriangleToGrid = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      cx: number,
      cz: number,
      minX: number,
      minZ: number,
      cellType: number,
      yOff: number,
      padCells: number,
    ) => {
      const tMinX = Math.min(ax, bx, cx);
      const tMaxX = Math.max(ax, bx, cx);
      const tMinZ = Math.min(az, bz, cz);
      const tMaxZ = Math.max(az, bz, cz);
      const ix0 = Math.max(0, Math.floor(tMinX - minX) - padCells);
      const ix1 = Math.min(SURFACE_GRID_N - 1, Math.ceil(tMaxX - minX) + padCells);
      const iz0 = Math.max(0, Math.floor(tMinZ - minZ) - padCells);
      const iz1 = Math.min(SURFACE_GRID_N - 1, Math.ceil(tMaxZ - minZ) + padCells);
      if (ix0 > ix1 || iz0 > iz1) return;

      // Signed area for point-in-triangle check
      const denom = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const tiny = Math.abs(denom) < 1e-4;
      const expand = padCells > 0 ? 0.85 : 0.0;

      for (let iz = iz0; iz <= iz1; iz++) {
        const pz = minZ + iz + 0.5;
        const rowOff = iz * SURFACE_GRID_N;
        for (let ix = ix0; ix <= ix1; ix++) {
          const px = minX + ix + 0.5;
          let inside = false;
          if (tiny) {
            inside = true;
          } else {
            const w0 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / denom;
            const w1 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / denom;
            const w2 = 1.0 - w0 - w1;
            const eps = expand > 0 ? -0.18 : -0.02;
            inside = w0 >= eps && w1 >= eps && w2 >= eps;
          }
          if (!inside) continue;
          const idx = rowOff + ix;
          if (cellType === CELL_BLOCKED) {
            surfaceCells[idx] = CELL_BLOCKED;
          } else if (surfaceCells[idx] !== CELL_BLOCKED) {
            surfaceCells[idx] = CELL_PARK_OVERLAY;
            if (yOff > overlayYOffs[idx]) overlayYOffs[idx] = yOff;
          }
        }
      }
    };

    const rebuildNearRiderFoliage = (scene: THREE.Scene, centerXFocus: number, centerZFocus: number) => {
      surfaceCells.fill(CELL_OPEN);
      overlayYOffs.fill(0);

      const minX = centerXFocus - SURFACE_HALF_M;
      const maxX = centerXFocus + SURFACE_HALF_M;
      const minZ = centerZFocus - SURFACE_HALF_M;
      const maxZ = centerZFocus + SURFACE_HALF_M;

      // 1. Rasterize nearby static scene meshes onto the 96×96 exclusion / park-overlay grid
      scene.traverse((obj) => {
        if (!obj.visible) return;
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh === groundMesh || mesh === waterMesh || mesh === grassTuftMesh || mesh === mapleLeafMesh) {
          return;
        }
        // Skip instanced trees, lamps, cars, pedestrians, clouds, birds & sky dome
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) return;
        if (isExcludedFromRaster(mesh)) return;

        const mGeo = mesh.geometry;
        if (!mGeo) return;
        const posAttr = mGeo.attributes.position as THREE.BufferAttribute | undefined;
        if (!posAttr || posAttr.count < 3) return;

        if (!mGeo.boundingBox) {
          mGeo.computeBoundingBox();
        }
        if (!mGeo.boundingBox) return;
        scratchLocalBox.copy(mGeo.boundingBox);
        scratchBox.copy(scratchLocalBox).applyMatrix4(mesh.matrixWorld);

        // Skip huge global meshes (e.g. sky dome) and out-of-range chunks immediately
        if (scratchBox.max.x - scratchBox.min.x > 1600) return;
        if (
          scratchBox.max.x < minX - 2 ||
          scratchBox.min.x > maxX + 2 ||
          scratchBox.max.z < minZ - 2 ||
          scratchBox.min.z > maxZ + 2
        ) {
          return;
        }

        const idxAttr = mGeo.getIndex();
        const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
        // Guard against dense decorative statues/vehicles; roads/sidewalks/buildings/parks are low-poly
        if (triCount > 45000) return;

        // Detect green park/forest/canal-bank materials so non-green roads/paths are NEVER treated as park grass
        const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const stdCol = (rawMat as THREE.MeshStandardMaterial | undefined)?.color;
        const isGreenParkMat = Boolean(
          stdCol &&
            stdCol.g > stdCol.r * 1.06 &&
            stdCol.g > stdCol.b * 1.12 &&
            stdCol.g > 0.16,
        );

        const mw = mesh.matrixWorld;
        for (let t = 0; t < triCount; t++) {
          const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
          const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

          scratchV0.fromBufferAttribute(posAttr, i0).applyMatrix4(mw);
          scratchV1.fromBufferAttribute(posAttr, i1).applyMatrix4(mw);
          scratchV2.fromBufferAttribute(posAttr, i2).applyMatrix4(mw);

          const ax = scratchV0.x;
          const az = scratchV0.z;
          const bx = scratchV1.x;
          const bz = scratchV1.z;
          const cx = scratchV2.x;
          const cz = scratchV2.z;

          if (
            Math.max(ax, bx, cx) < minX - 1 ||
            Math.min(ax, bx, cx) > maxX + 1 ||
            Math.max(az, bz, cz) < minZ - 1 ||
            Math.min(az, bz, cz) > maxZ + 1
          ) {
            continue;
          }

          // Exact per-vertex elevation offset above terrain (100% invariant to hillside curvature!)
          const dy0 = scratchV0.y - this.getHeight(ax, az);
          const dy1 = scratchV1.y - this.getHeight(bx, bz);
          const dy2 = scratchV2.y - this.getHeight(cx, cz);
          const minDy = Math.min(dy0, dy1, dy2);
          const maxDy = Math.max(dy0, dy1, dy2);
          const vertexDy = (dy0 + dy1 + dy2) / 3;

          // Park overlay (Y_OFF_PARK 0.06), forest overlay (0.072), Lachine Canal grass banks (0.055)
          const isCanalGrassBank = vertexDy >= 0.045 && vertexDy <= 0.066 && maxDy - minDy < 0.25 && distanceToLachineCanalEdgeM((ax + bx + cx) / 3, (az + bz + cz) / 3) < 26;
          if ((isGreenParkMat || isCanalGrassBank) && vertexDy >= 0.032 && maxDy < 0.076 && maxDy - minDy < 0.8) {
            rasterizeTriangleToGrid(ax, az, bx, bz, cx, cz, minX, minZ, CELL_PARK_OVERLAY, vertexDy, 0);
            continue;
          }

          // Roads (0.08), park paths (0.085), REV (0.13), crosswalks (0.155), water overlays (0.175),
          // sidewalks (0.20), canal water & stone walls, Old Port promenade slabs, plaza decks
          if (maxDy >= 0.074 && minDy <= 3.5) {
            rasterizeTriangleToGrid(ax, az, bx, bz, cx, cz, minX, minZ, CELL_BLOCKED, 0, 1);
            continue;
          }

          // Building roofs & solid overhangs (>3.5m high, area > 6 m² — skips thin bistro wires / cables)
          if (vertexDy > 3.5 && maxDy < 220) {
            const area2D = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) * 0.5;
            if (area2D > 6.0) {
              rasterizeTriangleToGrid(ax, az, bx, bz, cx, cz, minX, minZ, CELL_BLOCKED, 0, 1);
            }
          }
        }
      });

      const isCellSafe = (px: number, pz: number): { ok: boolean; yOff: number; isOverlay: boolean } => {
        const gx = Math.floor(px - minX);
        const gz = Math.floor(pz - minZ);
        if (gx < 1 || gx >= SURFACE_GRID_N - 1 || gz < 1 || gz >= SURFACE_GRID_N - 1) {
          return { ok: false, yOff: 0, isOverlay: false };
        }
        const idx = gz * SURFACE_GRID_N + gx;
        // Check center + 4 cardinal neighbors so blades never clip road/path/curb edges
        if (
          surfaceCells[idx] === CELL_BLOCKED ||
          surfaceCells[idx - 1] === CELL_BLOCKED ||
          surfaceCells[idx + 1] === CELL_BLOCKED ||
          surfaceCells[idx - SURFACE_GRID_N] === CELL_BLOCKED ||
          surfaceCells[idx + SURFACE_GRID_N] === CELL_BLOCKED
        ) {
          return { ok: false, yOff: 0, isOverlay: false };
        }
        return {
          ok: true,
          yOff: surfaceCells[idx] === CELL_PARK_OVERLAY ? overlayYOffs[idx] : 0,
          isOverlay: surfaceCells[idx] === CELL_PARK_OVERLAY,
        };
      };

      // 2. Populate deterministic world-locked 3D grass tufts within 41 m radius
      const grassStep = isMobileLike ? 1.85 : 1.35;
      const grassRadius = 41.0;
      const gi0 = Math.floor((centerXFocus - grassRadius) / grassStep);
      const gi1 = Math.ceil((centerXFocus + grassRadius) / grassStep);
      const gj0 = Math.floor((centerZFocus - grassRadius) / grassStep);
      const gj1 = Math.ceil((centerZFocus + grassRadius) / grassStep);

      let gCount = 0;
      const hideGrass = latestSnowFactor >= 0.88;
      if (!hideGrass) {
        for (let gj = gj0; gj <= gj1 && gCount < maxGrassInstances; gj++) {
          for (let gi = gi0; gi <= gi1 && gCount < maxGrassInstances; gi++) {
            const jx = hash2D(gi, gj, 101);
            const jz = hash2D(gi, gj, 211);
            const px = (gi + 0.15 + jx * 0.7) * grassStep;
            const pz = (gj + 0.15 + jz * 0.7) * grassStep;
            const dx = px - centerXFocus;
            const dz = pz - centerZFocus;
            if (dx * dx + dz * dz > grassRadius * grassRadius) continue;

            const h = this.getHeight(px, pz);
            if (h < WATER_THRESHOLD_M + 0.45) continue;
            if (distanceToLachineCanalEdgeM(px, pz) < 2.6) continue;

            const safe = isCellSafe(px, pz);
            if (!safe.ok) continue;

            const parkW = computeGroundParkMask(px, pz, h);
            if (!safe.isOverlay && parkW < 0.46) continue;

            const sn = this.getSurfaceNormal(px, pz);
            if (sn.ny < 0.82) continue;

            // Natural organic clumping: skip ~22% in low-density patches so turf looks varied, not uniform
            const clump = hash2D(Math.floor(px * 0.18), Math.floor(pz * 0.18), 313);
            const rPick = hash2D(gi, gj, 419);
            if (rPick > 0.65 + clump * 0.35) continue;

            const py = h + safe.yOff;
            scratchPos.set(px, py, pz);
            scratchNorm.set(sn.nx, sn.ny, sn.nz).normalize();
            scratchTiltQuat.setFromUnitVectors(scratchUp, scratchNorm);
            scratchYawQuat.setFromAxisAngle(scratchUp, hash2D(gi, gj, 523) * Math.PI * 2);
            scratchQuat.multiplyQuaternions(scratchTiltQuat, scratchYawQuat);

            const sVar = 0.78 + hash2D(gi, gj, 631) * 0.62;
            const tallBoost = h > 45 ? 1.18 : 0.92; // Slightly taller meadow grass on Mount Royal slopes
            scratchScale.set(sVar, sVar * tallBoost * (0.85 + clump * 0.35), sVar);
            scratchMat4.compose(scratchPos, scratchQuat, scratchScale);
            grassTuftMesh.setMatrixAt(gCount, scratchMat4);

            // Subtle per-tuft color variation
            const cSeed = hash2D(gi, gj, 739);
            const warm = latestSeason === 'autumn' ? 0.08 : 0.0;
            scratchCol.setRGB(
              0.84 + cSeed * 0.28 + warm,
              0.88 + (1.0 - cSeed) * 0.22,
              0.78 + cSeed * 0.18,
            );
            grassTuftMesh.setColorAt(gCount, scratchCol);
            gCount++;
          }
        }
      }
      grassTuftMesh.count = gCount;
      grassTuftMesh.instanceMatrix.needsUpdate = true;
      if (grassTuftMesh.instanceColor) grassTuftMesh.instanceColor.needsUpdate = true;

      // 3. Populate deterministic world-locked fallen autumn maple leaf clusters within 41 m radius
      const leafStep = isMobileLike ? 2.0 : 1.42;
      const leafRadius = 41.0;
      const li0 = Math.floor((centerXFocus - leafRadius) / leafStep);
      const li1 = Math.ceil((centerXFocus + leafRadius) / leafStep);
      const lj0 = Math.floor((centerZFocus - leafRadius) / leafStep);
      const lj1 = Math.ceil((centerZFocus + leafRadius) / leafStep);

      const leafDensity =
        latestSeason === 'autumn'
          ? 0.84
          : latestSeason === 'winter'
            ? 0.24
            : 0.18; // Sparse dry leaves in spring/summer
      const leafPalette =
        latestSeason === 'autumn' || latestSeason === 'winter'
          ? AUTUMN_LEAF_PALETTE
          : SUMMER_LEAF_PALETTE;

      let lCount = 0;
      const hideLeaves = latestSnowFactor >= 0.85;
      if (!hideLeaves) {
        for (let lj = lj0; lj <= lj1 && lCount < maxLeafInstances; lj++) {
          for (let li = li0; li <= li1 && lCount < maxLeafInstances; li++) {
            const pick = hash2D(li, lj, 853);
            if (pick > leafDensity) continue;

            const px = (li + 0.12 + hash2D(li, lj, 911) * 0.76) * leafStep;
            const pz = (lj + 0.12 + hash2D(li, lj, 977) * 0.76) * leafStep;
            const dx = px - centerXFocus;
            const dz = pz - centerZFocus;
            if (dx * dx + dz * dz > leafRadius * leafRadius) continue;

            // Organic wind-drifted leaf pockets (natural clusters rather than uniform confetti)
            const pocket = hash2D(Math.floor(px * 0.14), Math.floor(pz * 0.14), 1031);
            if (pocket < 0.26 && latestSeason === 'autumn') continue;

            const h = this.getHeight(px, pz);
            if (h < WATER_THRESHOLD_M + 0.45) continue;
            if (distanceToLachineCanalEdgeM(px, pz) < 2.6) continue;

            const safe = isCellSafe(px, pz);
            if (!safe.ok) continue;

            const parkW = computeGroundParkMask(px, pz, h);
            if (!safe.isOverlay && parkW < 0.44) continue;

            const sn = this.getSurfaceNormal(px, pz);
            if (sn.ny < 0.80) continue;

            const py = h + safe.yOff + 0.006;
            scratchPos.set(px, py, pz);
            scratchNorm.set(sn.nx, sn.ny, sn.nz).normalize();
            scratchTiltQuat.setFromUnitVectors(scratchUp, scratchNorm);
            scratchYawQuat.setFromAxisAngle(scratchUp, hash2D(li, lj, 1103) * Math.PI * 2);
            scratchQuat.multiplyQuaternions(scratchTiltQuat, scratchYawQuat);

            const sVar = 0.75 + hash2D(li, lj, 1217) * 0.65;
            scratchScale.set(sVar, sVar, sVar);
            scratchMat4.compose(scratchPos, scratchQuat, scratchScale);
            mapleLeafMesh.setMatrixAt(lCount, scratchMat4);

            const palIdx = Math.floor(hash2D(li, lj, 1301) * leafPalette.length) % leafPalette.length;
            const shade = (latestIsNight ? 0.42 : 0.86) + hash2D(li, lj, 1423) * 0.24;
            scratchCol.copy(leafPalette[palIdx]).multiplyScalar(shade);
            mapleLeafMesh.setColorAt(lCount, scratchCol);
            lCount++;
          }
        }
      }
      mapleLeafMesh.count = lCount;
      mapleLeafMesh.instanceMatrix.needsUpdate = true;
      if (mapleLeafMesh.instanceColor) mapleLeafMesh.instanceColor.needsUpdate = true;
    };

    if (isBrowser) {
      let frameCounter = 0;
      groundMesh.onBeforeRender = (_renderer, scene, camera) => {
        if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
        // Aim focus slightly ahead of camera so Behind/Handlebars/Stroll views center on rider
        camera.getWorldDirection(scratchCamDir);
        const focusX = camera.position.x + scratchCamDir.x * 11.0;
        const focusZ = camera.position.z + scratchCamDir.z * 11.0;
        foliageUniforms.uCamXZ.value.set(focusX, focusZ);

        // O(1) top-level scene + chunk group child count check (zero scene.traverse on steady frames)
        frameCounter++;
        let meshCountChanged = false;
        if (frameCounter % 45 === 1) {
          let sig = scene.children.length;
          for (let i = 0; i < scene.children.length; i++) {
            sig += scene.children[i].children.length * 7;
          }
          if (sig !== lastSceneMeshCount) {
            lastSceneMeshCount = sig;
            meshCountChanged = true;
          }
        }

        const snowBucket = Math.round(latestSnowFactor * 5);
        const moved =
          Number.isNaN(lastGridX) ||
          Math.hypot(focusX - lastGridX, focusZ - lastGridZ) > 10.0;

        if (
          moved ||
          meshCountChanged ||
          lastFoliageSeason !== latestSeason ||
          lastFoliageSnowBucket !== snowBucket
        ) {
          lastGridX = Math.round(focusX / 4) * 4;
          lastGridZ = Math.round(focusZ / 4) * 4;
          lastFoliageSeason = latestSeason;
          lastFoliageSnowBucket = snowBucket;
          rebuildNearRiderFoliage(scene, lastGridX, lastGridZ);
        }
      };
    }

    groundMat.addEventListener('dispose', () => {
      groundDisposed = true;
      for (const d of pbrDisposables) {
        d.dispose();
      }
      pbrDisposables.length = 0;
    });

    // ------------------------------------------------------------------------
    // 3. Seasonal Ground Vertex Color Updater (Mount Royal + Parks + Urban)
    // ------------------------------------------------------------------------
    const updateGroundColors = (snowFactor: number, isNight: boolean, season?: WorldSeason) => {
      if (season) latestSeason = season;
      latestSnowFactor = Math.max(0, Math.min(1, snowFactor));
      latestIsNight = isNight;
      syncGroundSeasonUniforms();

      // Sync instanced grass seasonal palette & snow burial (calibrated bright to blend with 2K ground)
      foliageUniforms.uSnowHide.value =
        latestSeason === 'winter' ? Math.max(latestSnowFactor, 0.55) : latestSnowFactor;
      const tuftHex = isNight
        ? latestSeason === 'autumn'
          ? 0x3a4822
          : 0x264226
        : latestSeason === 'autumn'
          ? 0x76913f
          : latestSeason === 'spring'
            ? 0x69a544
            : latestSeason === 'winter'
              ? 0x9aa28a
              : 0x55913a;
      foliageUniforms.uSeasonTint.value.setHex(tuftHex);

      const colAttr = geo.attributes.color as THREE.BufferAttribute;
      const urbanHex = isNight ? 0x262d38 : latestSeason === 'winter' ? 0xbec7d1 : 0xb5afa3;
      const parkHex = isNight
        ? latestSeason === 'autumn'
          ? 0x2a311c
          : 0x1b2e21
        : latestSeason === 'autumn'
          ? 0x547034
          : latestSeason === 'spring'
            ? 0x50813d
            : latestSeason === 'winter'
              ? 0x788276
              : 0x3e6f33;
      const urbanBase = new THREE.Color(urbanHex);
      const parkHill = new THREE.Color(parkHex);
      const snowColor = new THREE.Color(isNight ? 0x5d6e82 : 0xeef3f7);
      const riverBed = new THREE.Color(isNight ? 0x132234 : 0x3e5e73);
      const tmp = new THREE.Color();

      for (let cz = 0; cz < g.rows; cz++) {
        const wz = g.minZ + cz * this.stepZ;
        for (let cx = 0; cx < g.cols; cx++) {
          const i = cz * g.cols + cx;
          const h = g.heights[i] ?? 0;
          if (h < WATER_THRESHOLD_M) {
            tmp.copy(riverBed);
          } else {
            const wx = g.minX + cx * this.stepX;
            const parkT = computeGroundParkMask(wx, wz, h);
            tmp.copy(urbanBase).lerp(parkHill, parkT * 0.96);
            const effectiveSnow = latestSeason === 'winter' ? Math.max(latestSnowFactor, 0.72) : latestSnowFactor;
            if (effectiveSnow > 0.01) {
              tmp.lerp(snowColor, effectiveSnow * (0.58 + parkT * 0.30));
            }
          }
          colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
        }
      }
      colAttr.needsUpdate = true;
    };

    updateGroundColors(0, false, latestSeason);

    // ------------------------------------------------------------------------
    // 4. St. Lawrence River & Lachine Canal Water Shaders
    // ------------------------------------------------------------------------
    const waterGeo = new THREE.PlaneGeometry(18000, 18000);
    waterGeo.rotateX(-Math.PI / 2);

    const waterUniforms = {
      uWaterTime: { value: 0 },
      tWave: { value: waveTex as THREE.Texture },
      tNoise: { value: noiseTex as THREE.Texture },
      tTerrainDepth: { value: terrainDepthTex as THREE.Texture },
      uTerrainBounds: {
        value: new THREE.Vector4(g.minX, g.minZ, 1 / Math.max(1, width), 1 / Math.max(1, depth)),
      },
      uSunDir: { value: new THREE.Vector3(0.55, 0.62, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1d6) },
      uWaterNight: { value: 0.0 },
    };

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x265475,
      roughness: 0.08,
      metalness: 0.04,
      envMapIntensity: 1.52,
    });

    waterMat.customProgramCacheKey = () => 'mtl-stlawrence-water-v4';
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
      shader.uniforms.tWave = waterUniforms.tWave;
      shader.uniforms.tNoise = waterUniforms.tNoise;
      shader.uniforms.tTerrainDepth = waterUniforms.tTerrainDepth;
      shader.uniforms.uTerrainBounds = waterUniforms.uTerrainBounds;
      shader.uniforms.uSunDir = waterUniforms.uSunDir;
      shader.uniforms.uSunColor = waterUniforms.uSunColor;
      shader.uniforms.uWaterNight = waterUniforms.uWaterNight;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWaterTime;
uniform sampler2D tWave;
uniform sampler2D tNoise;
uniform sampler2D tTerrainDepth;
uniform vec4 uTerrainBounds;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uWaterNight;
varying vec3 vWaterWorld;
float wCalm;
float wFoam;
vec3 wWorldNorm;`,
        )
        // Shoreline depth tinting, deep St. Lawrence channel color & delicate shore-lap foam
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  vec2 wp = vWaterWorld.xz;
  vec2 flow = vec2(0.62, -0.78);
  vec4 n1 = texture2D(tNoise, wp / 210.0 + uWaterTime * 0.0005);
  vec4 n2 = texture2D(tNoise, wp / 46.0 - uWaterTime * flow * 0.005);
  vec4 n3 = texture2D(tNoise, wp / 9.5 - uWaterTime * flow * 0.025);
  wCalm = smoothstep(0.42, 0.64, n1.r * 0.55 + n2.g * 0.45);

  // Sample real TerrainGrid depth for shoreline depth tinting & lapping foam
  vec2 tuv = (wp - uTerrainBounds.xy) * uTerrainBounds.zw;
  float inGrid = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
  vec2 depthSample = texture2D(tTerrainDepth, clamp(tuv, 0.002, 0.998)).rg;
  float bedH = depthSample.r * 14.0 - 2.0;
  float depthM = max(0.0, ${WATER_LEVEL_Y.toFixed(2)} - bedH);
  float shallowT = inGrid * (1.0 - smoothstep(0.06, 0.68, depthM));

  // Deep cold St. Lawrence steel-blue offshore -> emerald-turquoise shallow quays & islands
  vec3 moodBase = diffuseColor.rgb;
  vec3 deepWater = moodBase * vec3(0.42, 0.58, 0.76);
  vec3 shallowWater = mix(moodBase * vec3(0.68, 1.04, 0.98), vec3(0.11, 0.34, 0.36), 0.42 * (1.0 - uWaterNight));
  vec3 waterCol = mix(deepWater, shallowWater, shallowT);
  // Subtle wind-band color variation across open river
  waterCol *= 0.84 + 0.28 * smoothstep(0.26, 0.78, n1.g * 0.5 + n2.r * 0.5);

  // Delicate animated shoreline lap foam right where terrain meets water level
  float lap = sin(uWaterTime * 1.15 + n2.r * 14.0) * 0.05;
  float shoreLine = inGrid * smoothstep(0.20, 0.01, abs(depthM + lap)) * smoothstep(0.38, 0.72, n3.r * 0.6 + n2.b * 0.4);
  wFoam = clamp(shoreLine * 0.65, 0.0, 0.72);
  vec3 foamCol = mix(vec3(0.76, 0.82, 0.86), vec3(0.26, 0.32, 0.40), uWaterNight);
  diffuseColor.rgb = mix(waterCol, foamCol, wFoam * 0.68);
}`,
        )
        // Calm wind-slicks stay glassy (low roughness), chopped patches & foam slightly rougher
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
{
  float far = length(vWaterWorld - cameraPosition);
  float distRough = mix(0.055, 0.16, smoothstep(25.0, 260.0, far));
  roughnessFactor = mix(max(roughnessFactor * 0.92, distRough), 0.042, wCalm * 0.55);
  roughnessFactor = mix(roughnessFactor, 0.58, wFoam);
}`,
        )
        // 4-octave animated scrolling normal ripples (adapted from boris-bikes water.js)
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{
  vec2 wp = vWaterWorld.xz;
  float far = length(vWaterWorld - cameraPosition);
  vec2 flow = vec2(0.62, -0.78);
  vec2 q = wp - flow * uWaterTime * 0.55;
  vec2 drift = uWaterTime * vec2(0.26, 0.17);
  vec2 a = texture2D(tWave, q / 27.0 + drift * 0.035).xy * 2.0 - 1.0;
  vec2 b = texture2D(tWave, q.yx / 9.4 - drift.yx * 0.095).yx * 2.0 - 1.0;
  vec2 c = texture2D(tWave, q / 3.3 + drift.yx * 0.145).xy * 2.0 - 1.0;
  vec2 d = texture2D(tWave, wp / 74.0 - drift * 0.012).xy * 2.0 - 1.0;
  float k1 = smoothstep(280.0, 35.0, far);
  float k2 = smoothstep(85.0, 12.0, far);
  vec2 slope = (
    a * 0.58 * mix(1.0, 0.50, wCalm) +
    b * 0.48 * k1 * mix(1.0, 0.36, wCalm) +
    c * 0.32 * k2 * mix(1.0, 0.28, wCalm) +
    d * 0.46
  ) * 0.245;
  wWorldNorm = normalize(vec3(slope.x, 1.0, slope.y));
  vec3 vNormPerturb = normalize((viewMatrix * vec4(wWorldNorm, 0.0)).xyz);
  normal = normalize(mix(normal, vNormPerturb, 0.95));
}`,
        )
        // Grazing dielectric Fresnel sky/environment reflections (boris-bikes water.js grazing damping) + sun sparkle
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
{
  vec3 viewW = normalize(cameraPosition - vWaterWorld);
  float ndv = clamp(dot(wWorldNorm, viewW), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.5);
  // Damp far-horizon flat glare (boris-bikes water.js) so wave facets & deep river blue stay rich
  float grazeDamp = mix(0.58, 1.0, smoothstep(0.03, 0.32, clamp(viewW.y, 0.0, 1.0)));
  reflectedLight.directDiffuse *= mix(0.82, 0.36, fresnel);
  reflectedLight.indirectDiffuse *= mix(0.86, 0.44, fresnel);
  reflectedLight.indirectSpecular *= mix(0.72, 1.24, fresnel) * grazeDamp * (1.0 - wFoam * 0.72);

  // Gentle micro-wave sun sparkle (kept calibrated below HDR bloom blow-out threshold)
  vec3 halfV = normalize(normalize(uSunDir) + viewW);
  float specSharp = pow(max(dot(wWorldNorm, halfV), 0.0), 260.0);
  float specBroad = pow(max(dot(wWorldNorm, halfV), 0.0), 44.0);
  float sunElev = smoothstep(-0.02, 0.18, uSunDir.y);
  float sparkle = (specSharp * 0.85 + specBroad * 0.13) * sunElev * (1.0 - wFoam * 0.85);
  reflectedLight.directSpecular += uSunColor * sparkle;
}`,
        );
    };

    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.name = 'montreal-st-lawrence-water';
    waterMesh.position.set(centerX, WATER_LEVEL_Y, centerZ);
    waterMesh.receiveShadow = true;

    // Runtime Lachine Canal water material upgrade (zero edits outside terrain.ts!)
    let cachedSunLight: THREE.DirectionalLight | null = null;
    let canalEnhanced = false;

    const enhanceLachineCanalWater = (scene: THREE.Scene) => {
      if (canalEnhanced) return;
      scene.traverse((obj) => {
        const m = (obj as THREE.Mesh).material;
        if (!m || !(m instanceof THREE.MeshPhysicalMaterial)) return;
        if (Math.abs(m.ior - 1.333) > 0.015 || m.userData.mtlCanalWaterV4) return;

        m.userData.mtlCanalWaterV4 = true;
        canalEnhanced = true;
        m.roughness = 0.09;
        m.metalness = 0.04;
        m.clearcoat = 0.88;
        m.clearcoatRoughness = 0.07;
        m.envMapIntensity = 1.48;
        m.bumpScale = 0.04;

        m.customProgramCacheKey = () => 'mtl-lachine-canal-water-v4';
        m.onBeforeCompile = (shader) => {
          shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
          shader.uniforms.tWave = waterUniforms.tWave;
          shader.uniforms.tNoise = waterUniforms.tNoise;
          shader.uniforms.uSunDir = waterUniforms.uSunDir;
          shader.uniforms.uSunColor = waterUniforms.uSunColor;
          shader.uniforms.uWaterNight = waterUniforms.uWaterNight;

          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              '#include <common>\nvarying vec3 vCanalWorld;\nvarying vec2 vCanalUv;',
            )
            .replace(
              '#include <worldpos_vertex>',
              `#include <worldpos_vertex>
vCanalWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vCanalUv = uv;`,
            );

          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
uniform float uWaterTime;
uniform sampler2D tWave;
uniform sampler2D tNoise;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uWaterNight;
varying vec3 vCanalWorld;
varying vec2 vCanalUv;
float cEdge;
vec3 cWorldNorm;`,
            )
            // Bank-edge depth tinting (uv.x = 0 left stone wall, 1 right stone wall) + rich canal teal-blue
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
{
  vec2 wp = vCanalWorld.xz;
  float bankDist = min(vCanalUv.x, 1.0 - vCanalUv.x);
  cEdge = 1.0 - smoothstep(0.01, 0.22, bankDist);
  vec4 cn = texture2D(tNoise, wp / 28.0 - vec2(uWaterTime * 0.004, -uWaterTime * 0.003));
  vec3 deepCanal = diffuseColor.rgb * vec3(0.46, 0.64, 0.72);
  vec3 bankShade = diffuseColor.rgb * vec3(0.32, 0.50, 0.44);
  diffuseColor.rgb = mix(deepCanal, bankShade, cEdge * 0.78) * (0.88 + 0.22 * cn.g);
}`,
            )
            // Dial back flat daytime emissive so real Fresnel HDRI reflections & water depth read crisply
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
totalEmissiveRadiance *= mix(0.24, 0.72, uWaterNight);`,
            )
            // 3-octave animated sheltered canal normal ripples
            .replace(
              '#include <normal_fragment_maps>',
              `#include <normal_fragment_maps>
{
  vec2 wp = vCanalWorld.xz;
  float far = length(vCanalWorld - cameraPosition);
  vec2 flow = vec2(0.75, -0.66);
  vec2 q = wp - flow * uWaterTime * 0.18;
  vec2 drift = uWaterTime * vec2(0.16, 0.12);
  vec2 a = texture2D(tWave, q / 16.0 + drift * 0.04).xy * 2.0 - 1.0;
  vec2 b = texture2D(tWave, q.yx / 5.8 - drift.yx * 0.09).yx * 2.0 - 1.0;
  vec2 c = texture2D(tWave, q / 2.2 + drift.yx * 0.14).xy * 2.0 - 1.0;
  float k1 = smoothstep(180.0, 20.0, far);
  float k2 = smoothstep(55.0, 8.0, far);
  vec2 slope = (a * 0.50 + b * 0.42 * k1 + c * 0.26 * k2) * mix(0.095, 0.055, cEdge);
  cWorldNorm = normalize(vec3(slope.x, 1.0, slope.y));
  vec3 vNormP = normalize((viewMatrix * vec4(cWorldNorm, 0.0)).xyz);
  normal = normalize(mix(normal, vNormP, 0.88));
}`,
            )
            // Fresnel sky/city reflection boost + gentle sun sparkle on Lachine Canal
            .replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
{
  vec3 viewW = normalize(cameraPosition - vCanalWorld);
  float ndv = clamp(dot(cWorldNorm, viewW), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  reflectedLight.indirectSpecular *= mix(0.92, 1.48, fresnel);
  vec3 halfV = normalize(normalize(uSunDir) + viewW);
  float specSharp = pow(max(dot(cWorldNorm, halfV), 0.0), 280.0);
  float specSoft = pow(max(dot(cWorldNorm, halfV), 0.0), 42.0);
  float sunElev = smoothstep(-0.02, 0.18, uSunDir.y);
  reflectedLight.directSpecular += uSunColor * (specSharp * 0.68 + specSoft * 0.09) * sunElev;
}`,
            );
        };
        m.needsUpdate = true;
      });
    };

    if (isBrowser) {
      waterMesh.onBeforeRender = (_renderer, scene, camera) => {
        if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
        if (!canalEnhanced) {
          enhanceLachineCanalWater(scene);
        }
        if (!cachedSunLight) {
          for (let i = 0; i < scene.children.length; i++) {
            const c = scene.children[i];
            if ((c as THREE.DirectionalLight).isDirectionalLight) {
              cachedSunLight = c as THREE.DirectionalLight;
              break;
            }
          }
        }
        if (cachedSunLight) {
          scratchPos
            .copy(cachedSunLight.position)
            .sub(cachedSunLight.target.position)
            .normalize();
          waterUniforms.uSunDir.value.copy(scratchPos);
          waterUniforms.uSunColor.value.copy(cachedSunLight.color);
          waterUniforms.uWaterNight.value = cachedSunLight.intensity < 0.55 ? 1.0 : 0.0;
        }
      };
    }

    const updateWaterTime = (timeSec: number) => {
      waterUniforms.uWaterTime.value = timeSec;
      foliageUniforms.uTime.value = timeSec;
    };

    return { groundMesh, groundMat, waterMesh, waterMat, updateGroundColors, updateWaterTime };
  }
}
