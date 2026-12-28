/**
 * Photorealistic Montréal Road, Sidewalk, REV Bikeway, Lachine Canal Path & Cast-Iron Detail Materials.
 *
 * Adapted & ported shader/relief techniques from `terminum-labs/boris-bikes` (MIT License):
 *   - `src/road/shade.js` (dual-angle anti-tiling asphalt, tire tracks, gutter darkening & grit,
 *     per-slab concrete joints & shade variation, granite curb reveal, weathered thermoplastic paint)
 *   - `src/road/decals/covers.js` (cast-iron manhole & storm-drain gully relief patterns)
 * All markings strictly follow Montréal / Québec MTQ road conventions (yellow dashed/double centre
 * lines, white edge lines, muted REV green lanes, dark asphalt Lachine Canal path — zero UK markings).
 *
 * PBR Scans (CC0 1.0 Public Domain, Poly Haven):
 *   - `road_asphalt_{2k,1k}_{diff,nor,rough}.webp`: Poly Haven `asphalt_01` (Charlotte Baglioni & Dario Barresi)
 *   - `sw_concrete_{2k,1k}_{diff,nor,rough}.webp`: Poly Haven `concrete_pavement` (Charlotte Baglioni)
 */
import * as THREE from 'three';
import type { QualityTier, WorldSeason } from './types';

export interface RoadMoodUpdate {
  isNight: boolean;
  isGolden: boolean;
  snowFactor: number;
  isRain?: boolean;
  season?: WorldSeason;
}

export interface RoadMaterialSet {
  roadMat: THREE.MeshStandardMaterial;
  revBikeMat: THREE.MeshStandardMaterial;
  canalPathMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  crosswalkMat: THREE.MeshStandardMaterial;
  manholeGeo: THREE.BufferGeometry;
  manholeMat: THREE.MeshStandardMaterial;
  stormGrateGeo: THREE.BufferGeometry;
  stormGrateMat: THREE.MeshStandardMaterial;
  treeGrateGeo: THREE.BufferGeometry;
  treeGrateMat: THREE.MeshStandardMaterial;
  flexPostGeo: THREE.BufferGeometry;
  flexPostMat: THREE.MeshStandardMaterial;
  updateMood: (opts: RoadMoodUpdate) => void;
  setQualityTier: (tier: QualityTier) => void;
  dispose: () => void;
}

// ============================================================================
// Shared Planar Reflection Uniforms & Material Registry (zero chunkBuilder edit)
// ============================================================================

const PLANAR_FALLBACK_TEX = (() => {
  const data = new Uint8Array([0, 0, 0, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
})();

const SHARED_PLANAR_UNIFORMS = {
  uPlanarTex: { value: PLANAR_FALLBACK_TEX as THREE.Texture },
  uPlanarStrength: { value: 0.0 },
  uPlanarViewport: { value: new THREE.Vector2(1, 1) },
  uPlanarTime: { value: 0.0 },
};

const ACTIVE_PLANAR_EXCLUDE_MATERIALS = new Set<THREE.Material>();

/**
 * Updates shared screen-space planar reflection uniforms across every active chunk's
 * road, REV bikeway, Lachine Canal path, and sidewalk material with zero shader recompiles.
 */
export function setRoadPlanarReflection(
  tex: THREE.Texture | null,
  strength: number,
  viewportWidth: number,
  viewportHeight: number,
  timeSec = 0,
): void {
  SHARED_PLANAR_UNIFORMS.uPlanarTex.value = tex ?? PLANAR_FALLBACK_TEX;
  SHARED_PLANAR_UNIFORMS.uPlanarStrength.value = Math.max(0, Math.min(1, strength));
  SHARED_PLANAR_UNIFORMS.uPlanarViewport.value.set(
    Math.max(1, viewportWidth),
    Math.max(1, viewportHeight),
  );
  SHARED_PLANAR_UNIFORMS.uPlanarTime.value = timeSec;
}

export function getRoadPlanarStrength(): number {
  return SHARED_PLANAR_UNIFORMS.uPlanarStrength.value;
}

/** Active road/sidewalk/crosswalk materials to hide during the planar reflection pass. */
export function getActiveRoadPlanarMaterials(): ReadonlySet<THREE.Material> {
  return ACTIVE_PLANAR_EXCLUDE_MATERIALS;
}

function buildPlanarReflectionGlsl(
  worldPosVar: string,
  roughVar: string,
  norXZVar: string,
  surfScale: number,
  topFaceOnly = false,
): string {
  const guard = topFaceOnly
    ? 'if (vSwNormW.y > 0.5 && uPlanarStrength > 0.015)'
    : 'if (uPlanarStrength > 0.015)';
  return `
{
  ${guard} {
    vec2 pW = ${worldPosVar}.xz;
    vec3 pV = normalize(vViewPosition);
    vec3 pN = normalize(normal);
    float pNdv = clamp(dot(pN, pV), 0.0, 1.0);
    // Dielectric asphalt/water Fresnel Schlick curve (F0 = 0.04)
    float pFresnel = 0.04 + 0.96 * pow(1.0 - pNdv, 4.0);
    float pNoise = rdVNoise(pW * 0.11) * 0.52 + rdVNoise(pW * 0.34 + 5.2) * 0.34;
    float pPuddle = smoothstep(0.46, 0.58, pNoise);
    float pRipple = sin(pW.x * 9.5 + uPlanarTime * 4.2 + pNoise * 6.0) * 0.0022 * uRainWet;
    vec2 pDistort = (${norXZVar} * 0.018 + vec2(pRipple, -pRipple * 0.7)) * mix(0.65, 0.25, pPuddle);
    vec2 pUv = clamp(
      vec2(gl_FragCoord.x / max(uPlanarViewport.x, 1.0), 1.0 - gl_FragCoord.y / max(uPlanarViewport.y, 1.0)) + pDistort,
      vec2(0.002),
      vec2(0.998)
    );
    vec3 pRefl = min(texture2D(uPlanarTex, pUv).rgb, vec3(2.2));
    float pRoughMax = mix(0.92, 0.72, uRainWet);
    float pRoughAtten = 1.0 - smoothstep(0.06, pRoughMax, ${roughVar});
    float pWetBoost = mix(mix(0.42, 0.88, pPuddle), 1.0, uRainWet);
    float pMix = clamp(uPlanarStrength * pFresnel * pRoughAtten * pWetBoost * ${surfScale.toFixed(2)}, 0.0, 0.68);
    outgoingLight = mix(outgoingLight, pRefl * 0.92, pMix) + pRefl * (pMix * 0.14);
  }
}
#include <opaque_fragment>`;
}

// ============================================================================
// Sin-free World-Space GLSL Noise & Dual-Angle Anti-Tiling (WebGL2 / Metal safe)
// ============================================================================

const ROAD_GLSL_COMMON = /* glsl */ `
float rdHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float rdVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = rdHash12(i);
  float b = rdHash12(i + vec2(1.0, 0.0));
  float c = rdHash12(i + vec2(0.0, 1.0));
  float d = rdHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float rdFbm2(vec2 p) {
  return rdVNoise(p) * 0.65 + rdVNoise(p * 2.13 + vec2(17.3, 9.1)) * 0.35;
}

// Dual-angle tile blending adapted from boris-bikes src/road/shade.js (MIT)
const mat2 RD_ROT = mat2(0.819, 0.574, -0.574, 0.819);

vec3 rdSampleAntiTileRgb(sampler2D tex, vec2 w, float tileM, float blendW) {
  vec2 uv1 = w / tileM;
  vec2 uv2 = (RD_ROT * w) / (tileM * 1.13) + vec2(0.37, 0.71);
  vec3 c1 = texture2D(tex, uv1).rgb;
  vec3 c2 = texture2D(tex, uv2).rgb;
  return mix(c1, c2, blendW);
}

vec2 rdSampleAntiTileNor(sampler2D tex, vec2 w, float tileM, float blendW) {
  vec2 uv1 = w / tileM;
  vec2 uv2 = (RD_ROT * w) / (tileM * 1.13) + vec2(0.37, 0.71);
  vec2 n1 = texture2D(tex, uv1).xy * 2.0 - 1.0;
  vec2 n2Raw = texture2D(tex, uv2).xy * 2.0 - 1.0;
  // Rotate secondary tangent normal back into world XZ frame
  vec2 n2 = vec2(RD_ROT[0][0] * n2Raw.x + RD_ROT[0][1] * n2Raw.y,
                 RD_ROT[1][0] * n2Raw.x + RD_ROT[1][1] * n2Raw.y);
  return mix(n1, n2, blendW);
}

float rdSampleAntiTileR(sampler2D tex, vec2 w, float tileM, float blendW) {
  vec2 uv1 = w / tileM;
  vec2 uv2 = (RD_ROT * w) / (tileM * 1.13) + vec2(0.37, 0.71);
  return mix(texture2D(tex, uv1).r, texture2D(tex, uv2).r, blendW);
}
`;

// ============================================================================
// Procedural Fallback Textures (0ms frame-1 rendering + Node/Vitest safe)
// ============================================================================

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeSolidDataTex(r: number, g: number, b: number, srgb: boolean): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralAsphaltFallback(): {
  diff: THREE.Texture;
  nor: THREE.Texture;
  rough: THREE.Texture;
} {
  const c = makeCanvas(256, 256);
  if (!c) {
    return {
      diff: makeSolidDataTex(92, 92, 88, true),
      nor: makeSolidDataTex(128, 128, 255, false),
      rough: makeSolidDataTex(218, 218, 218, false),
    };
  }
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5a5a56';
  ctx.fillRect(0, 0, 256, 256);
  let s = 49157;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const v = Math.floor(66 + rnd() * 58);
    ctx.fillStyle = `rgb(${v},${v},${Math.max(0, v - 3)})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const diff = new THREE.CanvasTexture(c);
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.wrapS = THREE.RepeatWrapping;
  diff.wrapT = THREE.RepeatWrapping;
  diff.anisotropy = 4;

  return {
    diff,
    nor: makeSolidDataTex(128, 128, 255, false),
    rough: makeSolidDataTex(215, 215, 215, false),
  };
}

function createProceduralConcreteFallback(): {
  diff: THREE.Texture;
  nor: THREE.Texture;
  rough: THREE.Texture;
} {
  const c = makeCanvas(256, 256);
  if (!c) {
    return {
      diff: makeSolidDataTex(132, 124, 114, true),
      nor: makeSolidDataTex(128, 128, 255, false),
      rough: makeSolidDataTex(228, 228, 228, false),
    };
  }
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#847c72';
  ctx.fillRect(0, 0, 256, 256);
  let s = 98317;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const v = Math.floor(114 + rnd() * 34);
    ctx.fillStyle = `rgb(${v + 4},${v},${v - 6})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const diff = new THREE.CanvasTexture(c);
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.wrapS = THREE.RepeatWrapping;
  diff.wrapT = THREE.RepeatWrapping;
  diff.anisotropy = 4;

  return {
    diff,
    nor: makeSolidDataTex(128, 128, 255, false),
    rough: makeSolidDataTex(226, 226, 226, false),
  };
}

// ============================================================================
// Cast-Iron Detail Textures (adapted from boris-bikes src/road/decals/covers.js, MIT)
// ============================================================================

function heightCanvasToNormalTex(
  hCanvas: HTMLCanvasElement,
  strength: number,
  anisotropy: number,
): THREE.DataTexture {
  const w = hCanvas.width;
  const h = hCanvas.height;
  const ctx = hCanvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const sampleH = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return src[(cy * w + cx) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * strength;
      const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const q = ((h - 1 - y) * w + x) * 4;
      out[q] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[q + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[q + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[q + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function addIronPatina(ctx: CanvasRenderingContext2D, w: number, h: number, seedInit: number): void {
  let s = seedInit;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 800; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${Math.floor(v * 0.94)},${Math.floor(v * 0.88)},${0.11 * rnd()})`;
    const sz = 1 + rnd() * 2.5;
    ctx.fillRect(rnd() * w, rnd() * h, sz, sz);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 7; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const g = ctx.createRadialGradient(x, y, 0, x, y, w * 0.28);
    const rusty = rnd() < 0.55;
    g.addColorStop(0, rusty ? 'rgba(98,62,36,0.34)' : 'rgba(155,150,142,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function createManholeTextures(anisotropy: number): {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
} {
  const c = makeCanvas(256, 256);
  const hc = makeCanvas(256, 256);
  if (!c || !hc) return { map: null, normalMap: null };

  const ctx = c.getContext('2d')!;
  const hctx = hc.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  // Dark asphalt bedding collar + cast-iron rim
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(20,19,18,0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy, 125, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#504c47';
  ctx.beginPath();
  ctx.arc(cx, cy, 117, 0, Math.PI * 2);
  ctx.fill();

  hctx.fillStyle = '#5a5a5a';
  hctx.fillRect(0, 0, 256, 256);

  const drawTread = (g: CanvasRenderingContext2D, color: string) => {
    g.save();
    g.beginPath();
    g.arc(cx, cy, 102, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = color;
    const n = 11;
    const step = 256 / n;
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        g.save();
        g.translate((ix + 0.5) * step, (iy + 0.5) * step);
        g.rotate(((ix + iy) & 1 ? 1 : -1) * (Math.PI / 4));
        g.fillRect(-step * 0.36, -step * 0.11, step * 0.72, step * 0.22);
        g.restore();
      }
    }
    g.restore();
  };

  drawTread(ctx, 'rgba(176,170,158,0.34)');
  drawTread(hctx, '#dcdcdc');

  // Concentric iron rings & central Montréal medallion ring
  for (const [r, lw] of [
    [108, 5],
    [42, 4],
  ] as const) {
    ctx.strokeStyle = 'rgba(170,165,155,0.42)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    hctx.strokeStyle = '#d4d4d4';
    hctx.lineWidth = lw;
    hctx.beginPath();
    hctx.arc(cx, cy, r, 0, Math.PI * 2);
    hctx.stroke();
  }

  addIronPatina(ctx, 256, 256, 701);

  // Dark recessed seam + lifting keyholes
  ctx.strokeStyle = '#0d0c0b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 117, 0, Math.PI * 2);
  ctx.stroke();

  hctx.strokeStyle = '#050505';
  hctx.lineWidth = 6;
  hctx.beginPath();
  hctx.arc(cx, cy, 117, 0, Math.PI * 2);
  hctx.stroke();

  for (const s of [-1, 1]) {
    ctx.fillStyle = '#0a0908';
    ctx.fillRect(cx + s * 76 - 9, cy - 4, 18, 8);
    hctx.fillStyle = '#000000';
    hctx.fillRect(cx + s * 76 - 9, cy - 4, 18, 8);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTex(hc, 2.2, anisotropy);
  return { map, normalMap };
}

function createStormGrateTextures(anisotropy: number): {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
} {
  const c = makeCanvas(256, 256);
  const hc = makeCanvas(256, 256);
  if (!c || !hc) return { map: null, normalMap: null };

  const ctx = c.getContext('2d')!;
  const hctx = hc.getContext('2d')!;

  // Heavy outer iron frame
  ctx.fillStyle = '#22201e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#4c4843';
  ctx.fillRect(12, 12, 232, 232);

  hctx.fillStyle = '#a8a8a8';
  hctx.fillRect(0, 0, 256, 256);
  hctx.strokeStyle = '#202020';
  hctx.lineWidth = 8;
  hctx.strokeRect(10, 10, 236, 236);

  // Deep black slotted drainage openings (2 columns x 7 bars)
  ctx.fillStyle = '#070708';
  hctx.fillStyle = '#000000';
  for (let i = 0; i < 7; i++) {
    const sy = 26 + i * 30;
    ctx.fillRect(26, sy, 90, 17);
    ctx.fillRect(140, sy, 90, 17);
    hctx.fillRect(26, sy, 90, 17);
    hctx.fillRect(140, sy, 90, 17);
  }

  addIronPatina(ctx, 256, 256, 907);

  // Subtle metallic highlight along iron rib tops
  ctx.fillStyle = 'rgba(180,175,165,0.16)';
  for (let i = 0; i < 6; i++) {
    const ry = 44 + i * 30;
    ctx.fillRect(24, ry, 208, 4);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTex(hc, 2.8, anisotropy);
  return { map, normalMap };
}

function createTreeGrateTextures(anisotropy: number): {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
} {
  const c = makeCanvas(256, 256);
  const hc = makeCanvas(256, 256);
  if (!c || !hc) return { map: null, normalMap: null };

  const ctx = c.getContext('2d')!;
  const hctx = hc.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  // Cast-iron square sidewalk tree-pit grate with soil visible through radial slots
  ctx.fillStyle = '#262320';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#3d3935';
  ctx.fillRect(8, 8, 240, 240);

  // Dark earth / mulch recessed beneath iron slots
  ctx.fillStyle = '#201b16';
  ctx.fillRect(22, 22, 212, 212);

  hctx.fillStyle = '#202020';
  hctx.fillRect(0, 0, 256, 256);

  // Outer perimeter iron frame + center split seam
  ctx.strokeStyle = '#534f4a';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 232, 232);
  hctx.strokeStyle = '#d0d0d0';
  hctx.lineWidth = 18;
  hctx.strokeRect(12, 12, 232, 232);

  // Concentric iron rings + radial bars
  const drawBars = (g: CanvasRenderingContext2D, color: string) => {
    g.strokeStyle = color;
    for (const [rad, lw] of [
      [50, 9],
      [76, 7],
      [102, 7],
    ] as const) {
      g.lineWidth = lw;
      g.beginPath();
      g.arc(cx, cy, rad, 0, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 7;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46);
      g.lineTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
      g.stroke();
    }
    // Corner mounting bolts
    g.fillStyle = color;
    for (const [bx, by] of [
      [20, 20],
      [236, 20],
      [20, 236],
      [236, 236],
    ] as const) {
      g.beginPath();
      g.arc(bx, by, 6, 0, Math.PI * 2);
      g.fill();
    }
  };

  drawBars(ctx, '#58544f');
  drawBars(hctx, '#d4d4d4');

  addIronPatina(ctx, 256, 256, 1201);

  // Central circular soil opening for the maple trunk
  ctx.fillStyle = '#251d16';
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#181614';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 45, 0, Math.PI * 2);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTex(hc, 2.5, anisotropy);
  return { map, normalMap };
}

// ============================================================================
// Subtle Montréal REV Flexible Bollard Geometry (1 InstancedMesh per chunk)
// ============================================================================

function appendColoredPart(
  src: THREE.BufferGeometry,
  pos: number[],
  norm: number[],
  col: number[],
  r: number,
  g: number,
  b: number,
): void {
  const ni = src.index ? src.toNonIndexed() : src;
  const p = ni.attributes.position as THREE.BufferAttribute;
  const n = ni.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    pos.push(p.getX(i), p.getY(i), p.getZ(i));
    norm.push(n.getX(i), n.getY(i), n.getZ(i));
    col.push(r, g, b);
  }
  src.dispose();
  if (ni !== src) ni.dispose();
}

function buildRevFlexPostGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];

  // Dark rubber curb base plate (linear RGB)
  const base = new THREE.CylinderGeometry(0.085, 0.105, 0.055, 8);
  base.translate(0, 0.0275, 0);
  appendColoredPart(base, pos, norm, col, 0.045, 0.048, 0.052);

  // Slim Montréal REV white/sage flexible delineator tube (h = 0.78m)
  const shaft = new THREE.CylinderGeometry(0.036, 0.042, 0.74, 8);
  shaft.translate(0, 0.41, 0);
  appendColoredPart(shaft, pos, norm, col, 0.64, 0.68, 0.66);

  // Two crisp reflective REV collars near the top (muted Montreal green + bright white reflective band)
  const band1 = new THREE.CylinderGeometry(0.039, 0.039, 0.085, 8);
  band1.translate(0, 0.66, 0);
  appendColoredPart(band1, pos, norm, col, 0.86, 0.88, 0.88);

  const band2 = new THREE.CylinderGeometry(0.039, 0.039, 0.075, 8);
  band2.translate(0, 0.54, 0);
  appendColoredPart(band2, pos, norm, col, 0.10, 0.25, 0.19);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// Progressive 2K Desktop / 1K Mobile PBR Texture Streamer
// ============================================================================

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    window.innerWidth < 820 ||
    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  );
}

interface ProgressiveUniformSlots {
  diff: { value: THREE.Texture };
  nor: { value: THREE.Texture };
  rough: { value: THREE.Texture };
}

function streamRoadPbrSet(
  prefix: 'road_asphalt' | 'sw_concrete',
  resTag: '2k' | '1k',
  anisotropy: number,
  targets: ProgressiveUniformSlots[],
  disposables: THREE.Texture[],
  isDisposed: () => boolean,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const loader = new THREE.TextureLoader();

  const loadSlot = (suffix: 'diff' | 'nor' | 'rough', srgb: boolean) => {
    const url = `./textures/pbr/${prefix}_${resTag}_${suffix}.webp`;
    const handle = loader.load(
      url,
      (loaded) => {
        if (isDisposed()) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.RepeatWrapping;
        loaded.generateMipmaps = true;
        loaded.minFilter = THREE.LinearMipmapLinearFilter;
        loaded.magFilter = THREE.LinearFilter;
        loaded.anisotropy = anisotropy;
        loaded.needsUpdate = true;
        for (const t of targets) {
          t[suffix].value = loaded;
        }
      },
      undefined,
      () => {
        // Keep 0ms procedural fallback safely if unavailable
      },
    );
    disposables.push(handle);
  };

  loadSlot('diff', true);
  loadSlot('nor', false);
  loadSlot('rough', false);
}

// ============================================================================
// Main Factory: createRoadMaterialSet()
// ============================================================================

export function createRoadMaterialSet(): RoadMaterialSet {
  const isMobile = detectMobileDevice();
  const anisotropy = isMobile ? 4 : 8;
  let currentResTag: '2k' | '1k' = isMobile ? '1k' : '2k';
  let disposed = false;

  const textures: THREE.Texture[] = [];
  const asphaltFallback = createProceduralAsphaltFallback();
  const concreteFallback = createProceduralConcreteFallback();
  textures.push(
    asphaltFallback.diff,
    asphaltFallback.nor,
    asphaltFallback.rough,
    concreteFallback.diff,
    concreteFallback.nor,
    concreteFallback.rough,
  );

  // Shared reactive weather/mood uniforms (zero shader recompiles!)
  const sharedMoodUniforms = {
    uRainWet: { value: 0.0 },
    uSnowMix: { value: 0.0 },
    uNightMix: { value: 0.0 },
    uGoldenMix: { value: 0.0 },
  };

  const asphaltUniforms: ProgressiveUniformSlots = {
    diff: { value: asphaltFallback.diff },
    nor: { value: asphaltFallback.nor },
    rough: { value: asphaltFallback.rough },
  };

  const concreteUniforms: ProgressiveUniformSlots = {
    diff: { value: concreteFallback.diff },
    nor: { value: concreteFallback.nor },
    rough: { value: concreteFallback.rough },
  };

  const loadForRes = (tag: '2k' | '1k') => {
    streamRoadPbrSet('road_asphalt', tag, anisotropy, [asphaltUniforms], textures, () => disposed);
    streamRoadPbrSet('sw_concrete', tag, anisotropy, [concreteUniforms], textures, () => disposed);
  };
  loadForRes(currentResTag);

  // --------------------------------------------------------------------------
  // 1. Urban Road Asphalt Material (2K/1K CC0 + macro breakup + tire tracks +
  //    curb gutters + weathered Montréal yellow centre & white edge lines)
  // --------------------------------------------------------------------------
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMat.customProgramCacheKey = () => 'mtl-road-asphalt-v5';
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDiffMap = asphaltUniforms.diff;
    shader.uniforms.uNorMap = asphaltUniforms.nor;
    shader.uniforms.uRoughMap = asphaltUniforms.rough;
    shader.uniforms.uRainWet = sharedMoodUniforms.uRainWet;
    shader.uniforms.uSnowMix = sharedMoodUniforms.uSnowMix;
    shader.uniforms.uNightMix = sharedMoodUniforms.uNightMix;
    shader.uniforms.uGoldenMix = sharedMoodUniforms.uGoldenMix;
    shader.uniforms.uPlanarTex = SHARED_PLANAR_UNIFORMS.uPlanarTex;
    shader.uniforms.uPlanarStrength = SHARED_PLANAR_UNIFORMS.uPlanarStrength;
    shader.uniforms.uPlanarViewport = SHARED_PLANAR_UNIFORMS.uPlanarViewport;
    shader.uniforms.uPlanarTime = SHARED_PLANAR_UNIFORMS.uPlanarTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vRoadW;\nvarying vec2 vRoadUv;',
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRoadW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadUv = uv;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDiffMap;
uniform sampler2D uNorMap;
uniform sampler2D uRoughMap;
uniform float uRainWet;
uniform float uSnowMix;
uniform float uNightMix;
uniform float uGoldenMix;
uniform sampler2D uPlanarTex;
uniform float uPlanarStrength;
uniform vec2 uPlanarViewport;
uniform float uPlanarTime;
varying vec3 vRoadW;
varying vec2 vRoadUv;
${ROAD_GLSL_COMMON}
float rdG_Rough = 0.88;
vec2 rdG_NorXZ = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vRoadW.xz;
  // Multi-scale macro noise breaking up tiling across avenues (adapted from boris-bikes ROAD)
  float nMacro = rdFbm2(w * 0.022);      // ~45m resurfacing / street age
  float nMed   = rdFbm2(w * 0.085 + 7.1);// ~12m wear patches
  float nFine  = rdVNoise(w * 0.45 + 3.3);// ~2.2m grit & scuffing
  float nMicro = rdVNoise(w * 2.4 + 11.7);// ~0.4m paint fraying
  float tileBlend = smoothstep(0.36, 0.64, nMed);

  // 2K/1K Poly Haven CC0 asphalt sampled in world space with dual-angle anti-tiling
  vec3 aspRaw = rdSampleAntiTileRgb(uDiffMap, w, 4.4, tileBlend);
  vec2 aspN = rdSampleAntiTileNor(uNorMap, w, 4.4, tileBlend);
  float aspR = rdSampleAntiTileR(uRoughMap, w, 4.4, tileBlend);

  // Neutralize warm brown bias toward realistic Montréal weathered charcoal-slate asphalt
  vec3 asp = aspRaw * vec3(0.92, 0.96, 1.05);
  vec3 ageTint = mix(vec3(0.92, 0.95, 1.02), vec3(1.20, 1.16, 1.10), smoothstep(0.18, 0.84, nMacro));
  vec3 c = asp * 0.90 * ageTint * mix(0.80, 1.22, nMed) * mix(0.93, 1.07, nFine);
  float rgh = clamp(aspR * 0.92 + 0.14 + (nMacro - 0.5) * 0.10, 0.58, 0.95);
  float bumpStr = 0.72;

  // Sparse hairline tar-sealed Montréal winter cracks (boris-bikes sealed seams)
  float crackField = abs(rdVNoise(vec2(w.x * 0.12, w.y * 0.12 + rdVNoise(w * 0.30) * 1.25)) - 0.5);
  float crackMask = smoothstep(0.0055, 0.0012, crackField) * smoothstep(0.64, 0.82, nMacro) * smoothstep(0.45, 0.68, nFine);
  c = mix(c, vec3(0.020, 0.021, 0.023), crackMask * 0.68);
  rgh = mix(rgh, 0.74, crackMask * 0.6);
  bumpStr *= (1.0 - 0.45 * crackMask);

  // Marked road ribbons (u < 0.50) vs unmarked intersection caps (u >= 0.50)
  float isRibbon = 1.0 - step(0.50, vRoadUv.x);
  float ru = clamp(vRoadUv.x / 0.46875, 0.0, 1.0);
  float pxU = max(fwidth(ru), 0.0012);

  // Subtle tire-track polish & lane-center oil darkening (boris-bikes trk/mid)
  float trkL = exp(-pow((ru - 0.18) / 0.058, 2.0)) + exp(-pow((ru - 0.34) / 0.058, 2.0));
  float trkR = exp(-pow((ru - 0.66) / 0.058, 2.0)) + exp(-pow((ru - 0.82) / 0.058, 2.0));
  float trk = clamp(trkL + trkR, 0.0, 1.0) * isRibbon * mix(0.70, 1.20, nMed);
  float oilBand = (exp(-pow((ru - 0.26) / 0.055, 2.0)) + exp(-pow((ru - 0.74) / 0.055, 2.0))) * isRibbon;

  // Tires gently scrub aggregate slightly paler and lower roughness for subtle sheen variation
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(lum * 1.18), trk * 0.32);
  rgh -= trk * 0.14;
  bumpStr *= (1.0 - 0.18 * trk);

  // Subtle dark engine-drip center band
  c *= (1.0 - oilBand * (0.10 + 0.10 * nFine));
  rgh -= oilBand * 0.05;

  // Curb gutter darkening + subtle pale grit/salt drift along both road edges (boris-bikes gut/dust)
  float edgeDist = min(ru, 1.0 - ru);
  float gd = edgeDist + (nFine - 0.5) * 0.012;
  float gutter = smoothstep(0.036, 0.004, gd) * isRibbon;
  float gritDrift = smoothstep(0.11, 0.032, gd) * (1.0 - gutter) * isRibbon;
  c = mix(c, vec3(0.125, 0.118, 0.106) * (0.78 + 0.44 * nFine), gritDrift * 0.22);
  c = mix(c, vec3(0.032, 0.030, 0.028) * (0.78 + 0.44 * nFine), gutter * 0.42);
  rgh = mix(rgh, 0.95, gutter * 0.55);

  // Weathered Montréal thermoplastic markings (NO UK double yellow edges!)
  // 1) Crisp white solid edge lines
  float fray = (nMicro - 0.5) * 0.0020;
  float edgeLineL = 1.0 - smoothstep(0.0046 - pxU * 0.5, 0.0046 + pxU * 0.8, abs(ru - 0.030) + fray);
  float edgeLineR = 1.0 - smoothstep(0.0046 - pxU * 0.5, 0.0046 + pxU * 0.8, abs(ru - 0.970) + fray);
  float whiteEdge = max(edgeLineL, edgeLineR) * isRibbon;

  // 2) Authentic Québec MTQ yellow dashed centre line (3.2m dash / 5.8m gap = 9m = 0.5 UV period)
  float dashPhase = fract(vRoadUv.y * 2.0);
  float pxV = max(fwidth(vRoadUv.y * 2.0), 0.005);
  float inDash = smoothstep(0.08 - pxV, 0.08 + pxV, dashPhase) *
                 (1.0 - smoothstep(0.44 - pxV, 0.44 + pxV, dashPhase));
  float centerDist = abs(ru - 0.50) + fray;
  float yellowCenter = (1.0 - smoothstep(0.0076 - pxU * 0.5, 0.0076 + pxU * 0.8, centerDist)) * inDash * isRibbon;

  // Thermoplastic abrasion & grime (boris-bikes PAINT)
  float paintWear = smoothstep(0.15, 0.33, nMed * 0.45 + nFine * 0.35 + nMicro * 0.20);
  vec3 paintWhite = vec3(0.68, 0.69, 0.66) * mix(0.84, 1.04, nFine);
  vec3 paintYellow = vec3(0.84, 0.56, 0.035) * mix(0.84, 1.06, nFine);

  float aWhite = whiteEdge * paintWear * 0.72;
  float aYellow = yellowCenter * paintWear * 0.88;
  c = mix(c, paintWhite, aWhite);
  c = mix(c, paintYellow, aYellow);
  rgh = mix(rgh, 0.64, max(aWhite, aYellow) * 0.75);

  // Rain wetness & puddle pooling in depressions, gutters & wheel ruts (boris-bikes WETTEN)
  if (uRainWet > 0.01) {
    float pNoise = rdVNoise(w * 0.11) * 0.52 + rdVNoise(w * 0.34 + 5.2) * 0.34 + nFine * 0.14;
    float puddle = smoothstep(0.50, 0.57, pNoise + 0.14 * gutter + 0.05 * trk);
    c *= mix(1.0, mix(0.54, 0.40, puddle), uRainWet);
    rgh = mix(rgh, mix(0.24, 0.055, puddle), uRainWet);
    bumpStr *= mix(1.0, mix(0.42, 0.06, puddle), uRainWet);
  }

  // Winter snow / salty curb slush accumulation
  if (uSnowMix > 0.01) {
    float snowMask = clamp((gutter * 1.15 + gritDrift * 0.55 + smoothstep(0.46, 0.78, nMed * 0.6 + nFine * 0.4) * 0.55) * uSnowMix, 0.0, 0.90);
    vec3 snowCol = mix(vec3(0.72, 0.78, 0.85), vec3(0.26, 0.32, 0.40), uNightMix);
    c = mix(c, snowCol, snowMask);
    rgh = mix(rgh, 0.86, snowMask);
    bumpStr *= (1.0 - snowMask * 0.65);
  }

  // Subtle golden-hour warmth & night luminance balance
  c *= mix(vec3(1.0), vec3(1.08, 0.96, 0.86), uGoldenMix * 0.65);
  c *= mix(1.0, 0.58, uNightMix);

  diffuseColor.rgb *= c;
  rdG_Rough = clamp(rgh, 0.05, 0.98);
  rdG_NorXZ = aspN * bumpStr;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = rdG_Rough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 rdPerturbV = (viewMatrix * vec4(rdG_NorXZ.x, 0.0, rdG_NorXZ.y, 0.0)).xyz;
  normal = normalize(normal + rdPerturbV);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        buildPlanarReflectionGlsl('vRoadW', 'rdG_Rough', 'rdG_NorXZ', 1.0),
      );
  };

  // --------------------------------------------------------------------------
  // 2. Montréal REV Protected Bike Lane Material (Muted weathered pine-slate
  //    green over real 2K/1K asphalt + crisp weathered white edges & divider)
  // --------------------------------------------------------------------------
  const revBikeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  revBikeMat.customProgramCacheKey = () => 'mtl-rev-bikelane-v5';
  revBikeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDiffMap = asphaltUniforms.diff;
    shader.uniforms.uNorMap = asphaltUniforms.nor;
    shader.uniforms.uRoughMap = asphaltUniforms.rough;
    shader.uniforms.uRainWet = sharedMoodUniforms.uRainWet;
    shader.uniforms.uSnowMix = sharedMoodUniforms.uSnowMix;
    shader.uniforms.uNightMix = sharedMoodUniforms.uNightMix;
    shader.uniforms.uGoldenMix = sharedMoodUniforms.uGoldenMix;
    shader.uniforms.uPlanarTex = SHARED_PLANAR_UNIFORMS.uPlanarTex;
    shader.uniforms.uPlanarStrength = SHARED_PLANAR_UNIFORMS.uPlanarStrength;
    shader.uniforms.uPlanarViewport = SHARED_PLANAR_UNIFORMS.uPlanarViewport;
    shader.uniforms.uPlanarTime = SHARED_PLANAR_UNIFORMS.uPlanarTime;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRevW;\nvarying vec2 vRevUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRevW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRevUv = uv;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDiffMap;
uniform sampler2D uNorMap;
uniform sampler2D uRoughMap;
uniform float uRainWet;
uniform float uSnowMix;
uniform float uNightMix;
uniform float uGoldenMix;
uniform sampler2D uPlanarTex;
uniform float uPlanarStrength;
uniform vec2 uPlanarViewport;
uniform float uPlanarTime;
varying vec3 vRevW;
varying vec2 vRevUv;
${ROAD_GLSL_COMMON}
float revG_Rough = 0.84;
vec2 revG_NorXZ = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vRevW.xz;
  float nMacro = rdFbm2(w * 0.032);
  float nMed   = rdFbm2(w * 0.11 + 4.2);
  float nFine  = rdVNoise(w * 0.55 + 9.4);
  float nMicro = rdVNoise(w * 2.6 + 2.1);
  float tileBlend = smoothstep(0.36, 0.64, nMed);

  vec3 asp = rdSampleAntiTileRgb(uDiffMap, w, 3.6, tileBlend) * vec3(0.92, 0.96, 1.05);
  vec2 aspN = rdSampleAntiTileNor(uNorMap, w, 3.6, tileBlend);
  float aspR = rdSampleAntiTileR(uRoughMap, w, 3.6, tileBlend);

  // Muted, grounded Montréal REV dark forest-slate green weathered into real dark asphalt
  // (replaces glaring #339878 mint green with realistic worn thermoplastic/tinted surface)
  vec3 rawAsphalt = asp * 0.88;
  float aspLum = dot(rawAsphalt, vec3(0.299, 0.587, 0.114));
  vec3 mutedRevGreen = vec3(0.030, 0.082, 0.058) * (0.66 + 0.72 * (aspLum / 0.090));
  // Subtle bike-tire wear reveals slightly more dark grey asphalt along riding lines
  float isRibbon = 1.0 - step(0.50, vRevUv.x);
  float ru = clamp(vRevUv.x / 0.46875, 0.0, 1.0);
  float pxU = max(fwidth(ru), 0.002);
  float bikeTrack = (exp(-pow((ru - 0.28) / 0.11, 2.0)) + exp(-pow((ru - 0.72) / 0.11, 2.0))) * isRibbon;
  float paintFade = clamp(0.62 - 0.16 * bikeTrack + (nMacro - 0.5) * 0.18 + (nFine - 0.5) * 0.10, 0.34, 0.74);

  vec3 c = mix(rawAsphalt, mutedRevGreen, paintFade) * mix(0.90, 1.10, nMed);
  float rgh = clamp(aspR * 0.88 + 0.14 - bikeTrack * 0.06, 0.62, 0.94);
  float bumpStr = 0.52;

  // Subtle curb-side grit darkening on edges
  float edgeDist = min(ru, 1.0 - ru);
  float edgeGrit = smoothstep(0.08, 0.005, edgeDist) * isRibbon;
  c = mix(c, vec3(0.055, 0.054, 0.050), edgeGrit * 0.42);

  // Crisp weathered white solid edge lines + subtle white dashed centre divider
  float fray = (nMicro - 0.5) * 0.003;
  float edgeL = 1.0 - smoothstep(0.012 - pxU * 0.5, 0.012 + pxU * 0.8, abs(ru - 0.052) + fray);
  float edgeR = 1.0 - smoothstep(0.012 - pxU * 0.5, 0.012 + pxU * 0.8, abs(ru - 0.948) + fray);
  float dashPhase = fract(vRevUv.y * 2.0);
  float pxV = max(fwidth(vRevUv.y * 2.0), 0.006);
  float inDash = smoothstep(0.10 - pxV, 0.10 + pxV, dashPhase) *
                 (1.0 - smoothstep(0.45 - pxV, 0.45 + pxV, dashPhase));
  float centerLine = (1.0 - smoothstep(0.0085 - pxU * 0.5, 0.0085 + pxU * 0.8, abs(ru - 0.50) + fray)) * inDash;

  float paintWear = smoothstep(0.14, 0.32, nMed * 0.45 + nFine * 0.35 + nMicro * 0.20);
  float whiteMask = max(max(edgeL, edgeR) * 0.82, centerLine * 0.52) * isRibbon * paintWear;
  vec3 whiteCol = vec3(0.68, 0.70, 0.68) * mix(0.86, 1.04, nFine);
  c = mix(c, whiteCol, whiteMask);
  rgh = mix(rgh, 0.62, whiteMask * 0.7);

  if (uRainWet > 0.01) {
    float pNoise = rdVNoise(w * 0.14) * 0.6 + nFine * 0.4;
    float puddle = smoothstep(0.52, 0.60, pNoise + edgeGrit * 0.12);
    c *= mix(1.0, mix(0.58, 0.44, puddle), uRainWet);
    rgh = mix(rgh, mix(0.24, 0.06, puddle), uRainWet);
    bumpStr *= mix(1.0, 0.35, uRainWet);
  }
  if (uSnowMix > 0.01) {
    float snowMask = clamp((edgeGrit * 0.9 + smoothstep(0.42, 0.78, nMed) * 0.6) * uSnowMix, 0.0, 0.86);
    vec3 snowCol = mix(vec3(0.72, 0.78, 0.85), vec3(0.26, 0.32, 0.40), uNightMix);
    c = mix(c, snowCol, snowMask);
    rgh = mix(rgh, 0.88, snowMask);
  }

  c *= mix(vec3(1.0), vec3(1.06, 0.97, 0.88), uGoldenMix * 0.55);
  c *= mix(1.0, 0.62, uNightMix);

  diffuseColor.rgb *= c;
  revG_Rough = clamp(rgh, 0.06, 0.96);
  revG_NorXZ = aspN * bumpStr;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = revG_Rough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 revPerturbV = (viewMatrix * vec4(revG_NorXZ.x, 0.0, revG_NorXZ.y, 0.0)).xyz;
  normal = normalize(normal + revPerturbV);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        buildPlanarReflectionGlsl('vRevW', 'revG_Rough', 'revG_NorXZ', 0.78),
      );
  };

  // --------------------------------------------------------------------------
  // 3. Lachine Canal Multi-Use Path Material (Weathered dark Parks Canada
  //    asphalt + crisp white edges + subtle weathered yellow dashed centerline)
  // --------------------------------------------------------------------------
  const canalPathMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.46,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  canalPathMat.customProgramCacheKey = () => 'mtl-canal-path-v5';
  canalPathMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDiffMap = asphaltUniforms.diff;
    shader.uniforms.uNorMap = asphaltUniforms.nor;
    shader.uniforms.uRoughMap = asphaltUniforms.rough;
    shader.uniforms.uRainWet = sharedMoodUniforms.uRainWet;
    shader.uniforms.uSnowMix = sharedMoodUniforms.uSnowMix;
    shader.uniforms.uNightMix = sharedMoodUniforms.uNightMix;
    shader.uniforms.uGoldenMix = sharedMoodUniforms.uGoldenMix;
    shader.uniforms.uPlanarTex = SHARED_PLANAR_UNIFORMS.uPlanarTex;
    shader.uniforms.uPlanarStrength = SHARED_PLANAR_UNIFORMS.uPlanarStrength;
    shader.uniforms.uPlanarViewport = SHARED_PLANAR_UNIFORMS.uPlanarViewport;
    shader.uniforms.uPlanarTime = SHARED_PLANAR_UNIFORMS.uPlanarTime;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCanW;\nvarying vec2 vCanUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvCanW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCanUv = uv;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDiffMap;
uniform sampler2D uNorMap;
uniform sampler2D uRoughMap;
uniform float uRainWet;
uniform float uSnowMix;
uniform float uNightMix;
uniform float uGoldenMix;
uniform sampler2D uPlanarTex;
uniform float uPlanarStrength;
uniform vec2 uPlanarViewport;
uniform float uPlanarTime;
varying vec3 vCanW;
varying vec2 vCanUv;
${ROAD_GLSL_COMMON}
float canG_Rough = 0.88;
vec2 canG_NorXZ = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vCanW.xz;
  float nMacro = rdFbm2(w * 0.028);
  float nMed   = rdFbm2(w * 0.10 + 13.7);
  float nFine  = rdVNoise(w * 0.52 + 6.3);
  float nMicro = rdVNoise(w * 2.5 + 8.9);
  float tileBlend = smoothstep(0.36, 0.64, nMed);

  vec3 asp = rdSampleAntiTileRgb(uDiffMap, w, 3.8, tileBlend) * vec3(0.92, 0.96, 1.05);
  vec2 aspN = rdSampleAntiTileNor(uNorMap, w, 3.8, tileBlend);
  float aspR = rdSampleAntiTileR(uRoughMap, w, 3.8, tileBlend);

  // Authentic Parks Canada Lachine Canal weathered dark charcoal asphalt (ZERO neon green!)
  vec3 c = asp * 0.84 * mix(vec3(0.94, 0.96, 1.00), vec3(1.14, 1.12, 1.08), nMacro) * mix(0.88, 1.14, nMed);
  float rgh = clamp(aspR * 0.94 + 0.14, 0.66, 0.96);
  float bumpStr = 0.56;

  float isRibbon = 1.0 - step(0.50, vCanUv.x);
  float ru = clamp(vCanUv.x / 0.46875, 0.0, 1.0);
  float pxU = max(fwidth(ru), 0.002);

  // Subtle earthy grass/soil shoulder feathering at the very edge of the canal path
  float edgeDist = min(ru, 1.0 - ru);
  float shoulder = smoothstep(0.06, 0.004, edgeDist + (nFine - 0.5) * 0.018) * isRibbon;
  c = mix(c, vec3(0.085, 0.082, 0.068) * (0.75 + 0.5 * nFine), shoulder * 0.48);

  // Crisp weathered white edge lines + subtle Parks Canada yellow dashed centreline
  float fray = (nMicro - 0.5) * 0.003;
  float edgeL = 1.0 - smoothstep(0.011 - pxU * 0.5, 0.011 + pxU * 0.8, abs(ru - 0.055) + fray);
  float edgeR = 1.0 - smoothstep(0.011 - pxU * 0.5, 0.011 + pxU * 0.8, abs(ru - 0.945) + fray);
  float dashPhase = fract(vCanUv.y * 2.5);
  float pxV = max(fwidth(vCanUv.y * 2.5), 0.006);
  float inDash = smoothstep(0.12 - pxV, 0.12 + pxV, dashPhase) *
                 (1.0 - smoothstep(0.46 - pxV, 0.46 + pxV, dashPhase));
  float centerDash = (1.0 - smoothstep(0.009 - pxU * 0.5, 0.009 + pxU * 0.8, abs(ru - 0.50) + fray)) * inDash;

  float paintWear = smoothstep(0.15, 0.34, nMed * 0.45 + nFine * 0.35 + nMicro * 0.20);
  float aWhite = max(edgeL, edgeR) * isRibbon * paintWear * 0.82;
  float aYellow = centerDash * isRibbon * paintWear * 0.78;
  c = mix(c, vec3(0.66, 0.67, 0.65) * mix(0.86, 1.04, nFine), aWhite);
  c = mix(c, vec3(0.70, 0.48, 0.05) * mix(0.84, 1.04, nFine), aYellow);
  rgh = mix(rgh, 0.65, max(aWhite, aYellow) * 0.7);

  if (uRainWet > 0.01) {
    float pNoise = rdVNoise(w * 0.13) * 0.58 + nFine * 0.42;
    float puddle = smoothstep(0.51, 0.59, pNoise);
    c *= mix(1.0, mix(0.55, 0.42, puddle), uRainWet);
    rgh = mix(rgh, mix(0.24, 0.06, puddle), uRainWet);
    bumpStr *= mix(1.0, 0.32, uRainWet);
  }
  if (uSnowMix > 0.01) {
    float snowMask = clamp((shoulder * 1.1 + smoothstep(0.44, 0.78, nMed) * 0.62) * uSnowMix, 0.0, 0.88);
    vec3 snowCol = mix(vec3(0.72, 0.78, 0.85), vec3(0.26, 0.32, 0.40), uNightMix);
    c = mix(c, snowCol, snowMask);
    rgh = mix(rgh, 0.88, snowMask);
  }

  c *= mix(vec3(1.0), vec3(1.08, 0.96, 0.86), uGoldenMix * 0.6);
  c *= mix(1.0, 0.58, uNightMix);

  diffuseColor.rgb *= c;
  canG_Rough = clamp(rgh, 0.06, 0.96);
  canG_NorXZ = aspN * bumpStr;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = canG_Rough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 canPerturbV = (viewMatrix * vec4(canG_NorXZ.x, 0.0, canG_NorXZ.y, 0.0)).xyz;
  normal = normalize(normal + canPerturbV);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        buildPlanarReflectionGlsl('vCanW', 'canG_Rough', 'canG_NorXZ', 0.85),
      );
  };

  // --------------------------------------------------------------------------
  // 4. Montréal Concrete Sidewalk & Granite Curb Reveal Material
  //    (2K/1K CC0 concrete_pavement + boris-bikes FLAGS expansion joints,
  //     per-slab shade & UV offset, granite curbstone reveal, subtle grime)
  // --------------------------------------------------------------------------
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.34,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
  });
  sidewalkMat.customProgramCacheKey = () => 'mtl-sidewalk-concrete-v5';
  sidewalkMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDiffMap = concreteUniforms.diff;
    shader.uniforms.uNorMap = concreteUniforms.nor;
    shader.uniforms.uRoughMap = concreteUniforms.rough;
    shader.uniforms.uRainWet = sharedMoodUniforms.uRainWet;
    shader.uniforms.uSnowMix = sharedMoodUniforms.uSnowMix;
    shader.uniforms.uNightMix = sharedMoodUniforms.uNightMix;
    shader.uniforms.uGoldenMix = sharedMoodUniforms.uGoldenMix;
    shader.uniforms.uPlanarTex = SHARED_PLANAR_UNIFORMS.uPlanarTex;
    shader.uniforms.uPlanarStrength = SHARED_PLANAR_UNIFORMS.uPlanarStrength;
    shader.uniforms.uPlanarViewport = SHARED_PLANAR_UNIFORMS.uPlanarViewport;
    shader.uniforms.uPlanarTime = SHARED_PLANAR_UNIFORMS.uPlanarTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vSwW;\nvarying vec2 vSwUv;\nvarying vec3 vSwNormW;',
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvSwW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSwUv = uv;\nvSwNormW = normalize(mat3(modelMatrix) * objectNormal);',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDiffMap;
uniform sampler2D uNorMap;
uniform sampler2D uRoughMap;
uniform float uRainWet;
uniform float uSnowMix;
uniform float uNightMix;
uniform float uGoldenMix;
uniform sampler2D uPlanarTex;
uniform float uPlanarStrength;
uniform vec2 uPlanarViewport;
uniform float uPlanarTime;
varying vec3 vSwW;
varying vec2 vSwUv;
varying vec3 vSwNormW;
${ROAD_GLSL_COMMON}
float swG_Rough = 0.90;
vec2 swG_NorXZ = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vSwW.xz;
  float nMacro = rdFbm2(w * 0.035);
  float nMed   = rdFbm2(w * 0.14 + 5.7);
  float nFine  = rdVNoise(w * 0.65 + 2.3);
  float nMicro = rdVNoise(w * 3.1 + 14.2);

  // Sidewalk UV convention: u in [0, 1] across 3.0m width (u=0 road curb edge, u=1 building edge),
  // v = distance along street / 12.0m -> vM = v * 12.0 metres along street.
  float uM = vSwUv.x * 3.0;
  float vM = vSwUv.y * 12.0;
  float pxU = max(fwidth(uM), 0.004);
  float pxV = max(fwidth(vM), 0.004);
  float px = max(pxU, pxV);

  vec3 c;
  float rgh = 0.90;
  vec2 norXZ = vec2(0.0);

  if (vSwNormW.y > 0.5) {
    // --- TOP WALKABLE DECK ---
    // 1) Dressed Montréal granite curbstone top reveal (0 .. 0.22m from road edge)
    float isCurbTop = 1.0 - smoothstep(0.215, 0.235, uM);
    // 2) Poured concrete slabs behind the curb (2 rows across width x 1.50m along street)
    float slabU = max(0.0, uM - 0.22);
    float colIdx = floor(slabU / 1.39);
    float rowIdx = floor(vM / 1.50);
    vec2 slabId = vec2(colIdx, rowIdx);

    // Per-slab deterministic UV offset & subtle tone variation (boris-bikes FLAGS shade1)
    float hA = rdHash12(slabId + vec2(31.7, 73.1));
    float hB = rdHash12(slabId + vec2(119.3, 17.9));
    float hC = rdHash12(slabId + vec2(211.1, 97.3));

    vec2 slabOff = vec2(hA * 5.7, hB * 5.7);
    vec2 concUv = (w + slabOff) / 2.8;
    vec3 conc = texture2D(uDiffMap, concUv).rgb;
    vec2 concN = texture2D(uNorMap, concUv).xy * 2.0 - 1.0;
    float concR = texture2D(uRoughMap, concUv).r;

    // Calibrate neutral-cool Montréal poured concrete (removes warm-tan cast & flat-white look)
    float slabShade = 0.90 + 0.18 * hA;
    if (hC > 0.94) slabShade *= 1.12;       // occasional newer replacement concrete slab
    else if (hC < 0.08) slabShade *= 0.85;  // older weathered slab
    vec3 slabWarmth = mix(vec3(1.02, 1.00, 0.96), vec3(0.96, 0.99, 1.03), hB);
    c = conc * vec3(0.93, 0.98, 1.06) * 1.18 * slabShade * slabWarmth * mix(0.90, 1.12, nMacro) * mix(0.94, 1.06, nMed);
    rgh = clamp(concR * 0.72 + 0.34, 0.76, 0.96);
    norXZ = concN * 0.45;

    // Crisp concrete expansion joints (1.50m transverse + 1.39m longitudinal + curb back seam)
    float wob = (nMicro - 0.5) * 0.008;
    float fU = fract(slabU / 1.39);
    float fV = fract(vM / 1.50);
    float dTrans = min(fV, 1.0 - fV) * 1.50 + wob;
    float dLong  = min(fU, 1.0 - fU) * 1.39 + wob;
    float dCurbSeam = abs(uM - 0.22) + wob * 0.5;
    float dJoint = min(min(dTrans, dLong), dCurbSeam);

    float jWidth = 0.0095;
    float jVis = min(1.0, (jWidth * 2.5) / max(px, 0.003));
    float inJoint = (1.0 - smoothstep(jWidth - px * 0.35, jWidth + px * 0.65, dJoint)) * jVis;
    // Subtle chamfered joint edge shadow (boris-bikes edge bevel)
    float bevelAO = smoothstep(0.050, 0.008, dJoint) * (0.40 + 0.55 * nFine) * smoothstep(0.18, 0.02, px);
    vec3 mortarCol = vec3(0.095, 0.092, 0.088) * (0.78 + 0.44 * nMicro);
    c *= (1.0 - 0.14 * bevelAO);
    c = mix(c, mortarCol, inJoint * 0.74);
    rgh = mix(rgh, 0.97, inJoint);

    // Granite curbstone top reveal (0 .. 0.22m): individual ~1.05m dressed granite blocks
    if (isCurbTop > 0.01) {
      float kIdx = floor(vM / 1.05);
      float kFrac = fract(vM / 1.05);
      float kH = rdHash12(vec2(kIdx, 43.1));
      float kH2 = rdHash12(vec2(kIdx, 89.7));
      vec3 gran = conc * vec3(0.92, 0.97, 1.05) * 0.96 * (0.84 + 0.24 * kH) * mix(vec3(1.02, 1.00, 0.96), vec3(0.95, 0.98, 1.04), kH2);
      float kJointD = min(kFrac, 1.0 - kFrac) * 1.05;
      float kJoint = (1.0 - smoothstep(0.006, 0.012 + pxV * 0.5, kJointD)) * min(1.0, 0.024 / max(pxV, 0.003));
      // Rubbed pale arris right at the road lip (uM < 0.04)
      float arris = smoothstep(0.045, 0.004, uM);
      gran *= (1.0 + 0.11 * arris);
      gran = mix(gran, vec3(0.068, 0.066, 0.062), kJoint * 0.78);
      c = mix(c, gran, isCurbTop);
      rgh = mix(rgh, mix(0.76, 0.60, arris), isCurbTop);
    }

    // Subtle urban staining: water runoff, grime near curb & building wall, faint chewing-gum/drip speckles
    float wallGrime = smoothstep(2.45, 2.98, uM + (nFine - 0.5) * 0.25) * 0.22;
    float curbGrime = smoothstep(0.42, 0.18, uM + (nFine - 0.5) * 0.15) * (1.0 - isCurbTop) * 0.16;
    float stain = smoothstep(0.58, 0.78, nMed * 0.62 + nFine * 0.38) * 0.18;
    c *= (1.0 - wallGrime - curbGrime - stain);
  } else {
    // --- VERTICAL GRANITE CURB FACE & SIDEWALK SKIRT (adapted from boris-bikes KERBS) ---
    // vSwUv.x * 12 = metres along curb (aligns 1:1 with top granite joints); vSwUv.y = 0 bottom -> 1 top
    float curbAlongM = vSwUv.x * 12.0;
    float pxAlong = max(fwidth(curbAlongM), 0.004);
    float kIdx = floor(curbAlongM / 1.05);
    float kFrac = fract(curbAlongM / 1.05);
    float kH = rdHash12(vec2(kIdx, 43.1));
    vec3 conc = texture2D(uDiffMap, vec2(curbAlongM, vSwW.y) * 0.45).rgb * vec3(0.92, 0.97, 1.05);
    c = conc * 1.04 * (0.82 + 0.26 * kH) * mix(0.90, 1.10, nMed);

    // Vertical stone joints between ~1.05m granite curb blocks
    float kJointD = min(kFrac, 1.0 - kFrac) * 1.05;
    float kJoint = (1.0 - smoothstep(0.006, 0.014 + pxAlong * 0.5, kJointD)) * min(1.0, 0.024 / max(pxAlong, 0.003));
    c = mix(c, vec3(0.050, 0.048, 0.045), kJoint * 0.85);

    // Lower gutter-splash AO darkening at bottom (vSwUv.y -> 0) + rubbed pale top arris (vSwUv.y -> 1)
    float lowerSplash = smoothstep(0.55, 0.05, vSwUv.y) * 0.36;
    float topArris = smoothstep(0.84, 0.99, vSwUv.y) * 0.10;
    float scuff = smoothstep(0.56, 0.76, nFine) * 0.32;
    c *= (1.0 - lowerSplash + topArris);
    c = mix(c, vec3(0.036, 0.036, 0.038), scuff);
    rgh = 0.80;
    norXZ = vec2(0.0);
  }

  // Rain wetness (darker soaked concrete & curb)
  if (uRainWet > 0.01) {
    float pNoise = rdVNoise(w * 0.18) * 0.55 + nFine * 0.45;
    float damp = smoothstep(0.48, 0.62, pNoise);
    c *= mix(1.0, mix(0.62, 0.48, damp), uRainWet);
    rgh = mix(rgh, mix(0.38, 0.14, damp), uRainWet);
    norXZ *= mix(1.0, 0.45, uRainWet);
  }

  // Winter snow accumulation on top sidewalk deck
  if (uSnowMix > 0.01 && vSwNormW.y > 0.5) {
    float snowMask = clamp((0.35 + smoothstep(0.32, 0.72, nMed) * 0.55) * uSnowMix, 0.0, 0.88);
    vec3 snowCol = mix(vec3(0.76, 0.81, 0.88), vec3(0.28, 0.34, 0.42), uNightMix);
    c = mix(c, snowCol, snowMask);
    rgh = mix(rgh, 0.88, snowMask);
    norXZ *= (1.0 - snowMask * 0.65);
  }

  c *= mix(vec3(1.0), vec3(1.07, 0.96, 0.86), uGoldenMix * 0.65);
  c *= mix(1.0, 0.54, uNightMix);

  diffuseColor.rgb *= c;
  swG_Rough = clamp(rgh, 0.10, 0.98);
  swG_NorXZ = norXZ;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = swG_Rough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (vSwNormW.y > 0.5) {
  vec3 swPerturbV = (viewMatrix * vec4(swG_NorXZ.x, 0.0, swG_NorXZ.y, 0.0)).xyz;
  normal = normalize(normal + swPerturbV);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        buildPlanarReflectionGlsl('vSwW', 'swG_Rough', 'swG_NorXZ', 0.42, true),
      );
  };

  // --------------------------------------------------------------------------
  // 5. Weathered Montréal Thermoplastic Crosswalk Material (boris-bikes PAINT)
  // --------------------------------------------------------------------------
  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  crosswalkMat.customProgramCacheKey = () => 'mtl-crosswalk-paint-v4';
  crosswalkMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNorMap = asphaltUniforms.nor;
    shader.uniforms.uRainWet = sharedMoodUniforms.uRainWet;
    shader.uniforms.uSnowMix = sharedMoodUniforms.uSnowMix;
    shader.uniforms.uNightMix = sharedMoodUniforms.uNightMix;
    shader.uniforms.uGoldenMix = sharedMoodUniforms.uGoldenMix;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwW;\nvarying vec2 vCwUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvCwW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCwUv = uv;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uNorMap;
uniform float uRainWet;
uniform float uSnowMix;
uniform float uNightMix;
uniform float uGoldenMix;
varying vec3 vCwW;
varying vec2 vCwUv;
${ROAD_GLSL_COMMON}
float cwG_Rough = 0.72;
vec2 cwG_NorXZ = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vCwW.xz;
  float nMed  = rdFbm2(w * 0.22 + 3.1);
  float nFine = rdVNoise(w * 1.15 + 7.7);
  float nMicro = rdVNoise(w * 4.5 + 1.9);

  // Subtle thermoplastic tire scuffing & asphalt show-through in the worn centre of stripes
  float wear = smoothstep(0.28, 0.78, nMed * 0.55 + nFine * 0.30 + nMicro * 0.15);
  vec3 paintCol = vec3(0.76, 0.77, 0.74) * mix(0.84, 1.03, nFine);
  vec3 scuffedAsp = vec3(0.16, 0.16, 0.165);
  float centerWear = sin(vCwUv.y * 3.14159) * (1.0 - wear) * 0.42;
  vec3 c = mix(paintCol, scuffedAsp, centerWear);

  // Grime mottling
  c *= mix(1.0, 0.80, smoothstep(0.55, 0.82, nMed) * 0.55);

  float rgh = mix(0.70, 0.84, centerWear);
  if (uRainWet > 0.01) {
    c *= mix(1.0, 0.76, uRainWet);
    rgh = mix(rgh, 0.26, uRainWet);
  }
  if (uSnowMix > 0.01) {
    c = mix(c, mix(vec3(0.78, 0.82, 0.88), vec3(0.32, 0.38, 0.46), uNightMix), uSnowMix * 0.45);
  }
  c *= mix(vec3(1.0), vec3(1.06, 0.96, 0.86), uGoldenMix * 0.55);
  c *= mix(1.0, 0.56, uNightMix);

  diffuseColor.rgb *= c;
  cwG_Rough = rgh;
  cwG_NorXZ = (texture2D(uNorMap, w / 4.0).xy * 2.0 - 1.0) * 0.32;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = cwG_Rough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 cwPerturbV = (viewMatrix * vec4(cwG_NorXZ.x, 0.0, cwG_NorXZ.y, 0.0)).xyz;
  normal = normalize(normal + cwPerturbV);
}`,
      );
  };

  // --------------------------------------------------------------------------
  // 6. Instanced Cast-Iron Manholes, Storm Drain Grates, Tree-Pit Grates & REV Flex Posts
  // --------------------------------------------------------------------------
  const manholeTex = createManholeTextures(anisotropy);
  const stormGrateTex = createStormGrateTextures(anisotropy);
  const treeGrateTex = createTreeGrateTextures(anisotropy);
  for (const t of [
    manholeTex.map,
    manholeTex.normalMap,
    stormGrateTex.map,
    stormGrateTex.normalMap,
    treeGrateTex.map,
    treeGrateTex.normalMap,
  ]) {
    if (t) textures.push(t);
  }

  const manholeGeo = new THREE.CircleGeometry(0.40, 16);
  manholeGeo.rotateX(-Math.PI / 2);
  const manholeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: manholeTex.map,
    normalMap: manholeTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.60,
    metalness: 0.36,
    envMapIntensity: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const stormGrateGeo = new THREE.PlaneGeometry(0.50, 0.74);
  stormGrateGeo.rotateX(-Math.PI / 2);
  const stormGrateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: stormGrateTex.map,
    normalMap: stormGrateTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.58,
    metalness: 0.38,
    envMapIntensity: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const treeGrateGeo = new THREE.PlaneGeometry(1.48, 1.48);
  treeGrateGeo.rotateX(-Math.PI / 2);
  const treeGrateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: treeGrateTex.map,
    normalMap: treeGrateTex.normalMap,
    normalScale: new THREE.Vector2(0.90, 0.90),
    roughness: 0.72,
    metalness: 0.30,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const flexPostGeo = buildRevFlexPostGeometry();
  const flexPostMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.44,
    metalness: 0.08,
    envMapIntensity: 0.65,
  });

  const updateMood = ({ isNight, isGolden, snowFactor, isRain = false }: RoadMoodUpdate) => {
    const rainVal = isRain ? 1.0 : 0.0;
    const snowVal = Math.max(0, Math.min(1, snowFactor));
    sharedMoodUniforms.uRainWet.value = rainVal;
    sharedMoodUniforms.uSnowMix.value = snowVal;
    sharedMoodUniforms.uNightMix.value = isNight ? 1.0 : 0.0;
    sharedMoodUniforms.uGoldenMix.value = isGolden ? 1.0 : 0.0;

    roadMat.envMapIntensity = isRain ? 1.15 : 0.52;
    revBikeMat.envMapIntensity = isRain ? 0.95 : 0.48;
    canalPathMat.envMapIntensity = isRain ? 0.95 : 0.46;
    sidewalkMat.envMapIntensity = isRain ? 0.72 : 0.34;
    crosswalkMat.envMapIntensity = isRain ? 0.90 : 0.52;

    const ironTint = isNight ? 0x7b8594 : isRain ? 0x9aa2ad : isGolden ? 0xf5e3ce : 0xffffff;
    manholeMat.color.setHex(ironTint);
    manholeMat.roughness = isRain ? 0.28 : 0.64;
    stormGrateMat.color.setHex(ironTint);
    stormGrateMat.roughness = isRain ? 0.28 : 0.62;
    treeGrateMat.color.setHex(ironTint);
    treeGrateMat.roughness = isRain ? 0.34 : 0.72;
    flexPostMat.color.setHex(isNight ? 0x98a8b8 : isGolden ? 0xfff0dc : 0xffffff);
  };

  const setQualityTier = (tier: QualityTier) => {
    const desired: '2k' | '1k' = isMobile || tier === 'low' ? '1k' : '2k';
    if (desired !== currentResTag) {
      currentResTag = desired;
      loadForRes(desired);
    }
  };

  ACTIVE_PLANAR_EXCLUDE_MATERIALS.add(roadMat);
  ACTIVE_PLANAR_EXCLUDE_MATERIALS.add(revBikeMat);
  ACTIVE_PLANAR_EXCLUDE_MATERIALS.add(canalPathMat);
  ACTIVE_PLANAR_EXCLUDE_MATERIALS.add(sidewalkMat);
  ACTIVE_PLANAR_EXCLUDE_MATERIALS.add(crosswalkMat);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    ACTIVE_PLANAR_EXCLUDE_MATERIALS.delete(roadMat);
    ACTIVE_PLANAR_EXCLUDE_MATERIALS.delete(revBikeMat);
    ACTIVE_PLANAR_EXCLUDE_MATERIALS.delete(canalPathMat);
    ACTIVE_PLANAR_EXCLUDE_MATERIALS.delete(sidewalkMat);
    ACTIVE_PLANAR_EXCLUDE_MATERIALS.delete(crosswalkMat);
    for (const t of textures) t.dispose();
    textures.length = 0;
    roadMat.dispose();
    revBikeMat.dispose();
    canalPathMat.dispose();
    sidewalkMat.dispose();
    crosswalkMat.dispose();
    manholeGeo.dispose();
    manholeMat.dispose();
    stormGrateGeo.dispose();
    stormGrateMat.dispose();
    treeGrateGeo.dispose();
    treeGrateMat.dispose();
    flexPostGeo.dispose();
    flexPostMat.dispose();
  };

  return {
    roadMat,
    revBikeMat,
    canalPathMat,
    sidewalkMat,
    crosswalkMat,
    manholeGeo,
    manholeMat,
    stormGrateGeo,
    stormGrateMat,
    treeGrateGeo,
    treeGrateMat,
    flexPostGeo,
    flexPostMat,
    updateMood,
    setQualityTier,
    dispose,
  };
}
