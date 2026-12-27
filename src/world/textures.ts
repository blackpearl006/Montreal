import * as THREE from 'three';
import {
  CHUNK_WALL_STYLES,
  FACADE_UNIFORMS,
  applyMontrealFacadeShader,
  createLod2FacadeMaterial,
  createMontrealFacadeMaterial,
  updateFacadeMood,
  type FacadeMoodInput,
} from './facades';

export {
  FACADE_UNIFORMS,
  applyMontrealFacadeShader,
  createLod2FacadeMaterial,
  createMontrealFacadeMaterial,
  updateFacadeMood,
  type FacadeMoodInput,
};

export const ROOF_PALETTE = [0x9e8c82, 0xb8b3aa, 0x8ea0b2, 0xc7c1b8, 0x86746b, 0x67727e] as const;

export interface PbrMapOptions {
  /** Whether a `{prefix}_rough.webp` map exists (default: true). */
  hasRough?: boolean;
  /** Whether to load `{prefix}_diff.webp` (default: true; set false when only normal/roughness are needed). */
  loadDiff?: boolean;
  repeatX?: number;
  repeatY?: number;
  onDiffLoad?: (tex: THREE.Texture) => void;
  onNorLoad?: (tex: THREE.Texture) => void;
  onRoughLoad?: (tex: THREE.Texture) => void;
  onAllLoaded?: (maps: PbrMapSet) => void;
}

export interface PbrMapSet {
  diff: THREE.Texture | null;
  nor: THREE.Texture | null;
  rough: THREE.Texture | null;
  loaded: {
    diff: boolean;
    nor: boolean;
    rough: boolean;
  };
  dispose: () => void;
}

let sharedPbrLoader: THREE.TextureLoader | null = null;

function configurePbrTexture(
  tex: THREE.Texture,
  colorSpace: THREE.ColorSpace,
  repeatX: number,
  repeatY: number,
): THREE.Texture {
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Non-blocking progressive PBR WebP loader relative to `./textures/pbr/${prefix}_{diff,nor,rough}.webp`.
 * Guards safely when running headless (Vitest / SSR) so tests never crash, keeps all loaded GPU
 * textures tracked for clean disposal, and invokes callbacks only once each WebP is decoded.
 */
export function loadPbrMaps(prefix: string, opts?: PbrMapOptions): PbrMapSet {
  const maps: PbrMapSet = {
    diff: null,
    nor: null,
    rough: null,
    loaded: { diff: false, nor: false, rough: false },
    dispose: () => {},
  };

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return maps;
  }

  const hasRough = opts?.hasRough !== false;
  const loadDiff = opts?.loadDiff !== false;
  const repeatX = opts?.repeatX ?? 1;
  const repeatY = opts?.repeatY ?? 1;

  if (!sharedPbrLoader) {
    sharedPbrLoader = new THREE.TextureLoader();
  }
  const loader = sharedPbrLoader;
  const tracked: THREE.Texture[] = [];
  let disposed = false;
  let pending = (loadDiff ? 1 : 0) + 1 + (hasRough ? 1 : 0);

  const checkAllDone = () => {
    pending--;
    if (pending <= 0 && !disposed) {
      opts?.onAllLoaded?.(maps);
    }
  };

  const loadOne = (
    suffix: 'diff' | 'nor' | 'rough',
    colorSpace: THREE.ColorSpace,
    cb?: (tex: THREE.Texture) => void,
  ) => {
    const url = `./textures/pbr/${prefix}_${suffix}.webp`;
    const handle = loader.load(
      url,
      (loadedTex) => {
        if (disposed) {
          loadedTex.dispose();
          return;
        }
        configurePbrTexture(loadedTex, colorSpace, repeatX, repeatY);
        maps[suffix] = loadedTex;
        maps.loaded[suffix] = true;
        cb?.(loadedTex);
        checkAllDone();
      },
      undefined,
      () => {
        // Keep 0ms procedural fallback cleanly if network/file is unavailable
        checkAllDone();
      },
    );
    configurePbrTexture(handle, colorSpace, repeatX, repeatY);
    tracked.push(handle);
  };

  if (loadDiff) {
    loadOne('diff', THREE.SRGBColorSpace, opts?.onDiffLoad);
  }
  loadOne('nor', THREE.NoColorSpace, opts?.onNorLoad);
  if (hasRough) {
    loadOne('rough', THREE.NoColorSpace, opts?.onRoughLoad);
  }

  maps.dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const t of tracked) {
      t.dispose();
    }
    tracked.length = 0;
    maps.diff = null;
    maps.nor = null;
    maps.rough = null;
  };

  return maps;
}

/**
 * Calibrate a scanned Poly Haven diffuse WebP into a bright, neutral-balanced sRGB CanvasTexture
 * so real photographic grain & micro-variation multiply cleanly with material colors (and winter snow)
 * without over-darkening light concrete, Montreal greystone, or snow-covered park turf.
 */
export function createCalibratedPbrDiffTexture(
  img: CanvasImageSource,
  opts: {
    repeatX: number;
    repeatY: number;
    targetMean?: number;
    contrast?: number;
    chromaKeep?: number;
    greenBias?: number;
    warmBias?: number;
  },
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;

  // Compute source mean luminance so calibration adapts cleanly to any scan
  let lumSum = 0;
  const pxCount = size * size;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const srcMean = Math.max(1, lumSum / pxCount);

  const targetMean = (opts.targetMean ?? 0.84) * 255;
  const contrast = opts.contrast ?? 1.0;
  const chromaKeep = opts.chromaKeep ?? 0.35;
  const greenBias = opts.greenBias ?? 0;
  const warmBias = opts.warmBias ?? 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const base = targetMean + (lum - srcMean) * contrast;
    const nr = base + (r - lum) * chromaKeep + warmBias;
    const ng = base + (g - lum) * chromaKeep + greenBias;
    const nb = base + (b - lum) * chromaKeep - warmBias * 0.6;
    data[i] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
    data[i + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
    data[i + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
  }

  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  configurePbrTexture(tex, THREE.SRGBColorSpace, opts.repeatX, opts.repeatY);
  return tex;
}

export interface MoodUpdateOptions {
  isNight: boolean;
  isGolden: boolean;
  isBlueHour?: boolean;
  snowFactor: number;
  isRain?: boolean;
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
}

export interface ArchitecturalMaterialSet {
  /**
   * 6 authentic Montreal architectural materials (with per-building vertexColor tinting!):
   *  0: Warm Montreal Red Brick + Wrought-Iron Balconies
   *  1: Heritage Old Montreal Greystone Ashlar
   *  2: Downtown Blue-Silver Reflective Curtain-Wall Glass
   *  3: Warm Cream Limestone / Modern Condo Facade
   *  4: Deep Terracotta / Plateau Brownstone Triplex
   *  5: Dark Slate / Charcoal Modern Office Tower
   */
  wallMaterials: THREE.MeshStandardMaterial[];
  /** Warm ground-floor Montreal retail storefront band (lit display windows + doors + transoms!) */
  storefrontMat: THREE.MeshStandardMaterial;
  roofMaterials: THREE.MeshStandardMaterial[];
  /** Optional single vertex-colored merged roof material with world-up snow hook (6 -> 1 draw calls) */
  mergedRoofMat?: THREE.MeshStandardMaterial;
  roadMat: THREE.MeshStandardMaterial;
  /** Dedicated warm crushed-limestone material for kind=3 park trails (Chemin Olmsted / Boucle du Sommet) */
  parkPathMat?: THREE.MeshStandardMaterial;
  revBikeMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  /** Optional crisp off-white zebra crosswalk stripe material */
  crosswalkMat?: THREE.MeshStandardMaterial;
  parkMat: THREE.MeshStandardMaterial;
  forestMat: THREE.MeshStandardMaterial;
  waterOverlayMat: THREE.MeshStandardMaterial;
  treeTrunkMat: THREE.MeshStandardMaterial;
  treeFoliageMat: THREE.MeshStandardMaterial;
  /** Optional deep boreal Mount Royal conifer foliage material (vertexColors: true) */
  coniferFoliageMat?: THREE.MeshStandardMaterial;
  lampPoleMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshBasicMaterial;
  updateMood: (opts: MoodUpdateOptions) => void;
  dispose: () => void;
}

function drawAsphaltCanvas(
  ctx: CanvasRenderingContext2D,
  diffImg?: CanvasImageSource,
): void {
  ctx.fillStyle = '#4e555f';
  ctx.fillRect(0, 0, 512, 256);

  if (diffImg) {
    // Composite real scanned weathered Poly Haven asphalt softly beneath crisp road markings
    ctx.save();
    ctx.globalAlpha = 0.84;
    ctx.drawImage(diffImg, 0, 0, 256, 256);
    ctx.drawImage(diffImg, 256, 0, 256, 256);
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#707b8a';
    ctx.fillRect(0, 0, 512, 256);
    ctx.restore();
  } else {
    // Consistent deterministic aggregate grain across both bands + 32px safety gutter
    let s = 1337;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 8400; i++) {
      const x = Math.floor(rnd() * 512);
      const y = Math.floor(rnd() * 256);
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // Left band (px 0..240, U in [0.0, 0.46875]): Marked urban road with symmetric dashes & edge lines
  // Right band (px 272..512, U in [0.53125, 1.0]): Clean unmarked asphalt for junction & dead-end caps
  ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  ctx.fillRect(42, 0, 32, 256);
  ctx.fillRect(166, 0, 32, 256);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.50)';
  ctx.fillRect(6, 0, 3, 256);
  ctx.fillRect(231, 0, 3, 256);

  // Symmetric periodic yellow center dashes (88px dash, 40px gap; exact 128px half-period)
  ctx.fillStyle = 'rgba(250, 204, 21, 0.84)';
  ctx.fillRect(118, 16, 4, 88);
  ctx.fillRect(118, 144, 4, 88);
}

function createAsphaltTexture(): { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  drawAsphaltCanvas(ctx);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, ctx };
}

/**
 * Warm Montreal crushed-limestone / gravel texture ("poussière de roche") for kind=3 park trails
 * (Chemin Olmsted, Boucle du Sommet, Belvédère Kondiaronk). Strictly zero road lines or yellow stripes.
 */
function createParkPathTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Base warm buff limestone-tan
  ctx.fillStyle = '#bdb19c';
  ctx.fillRect(0, 0, 256, 256);

  // Soft earthy compacted gravel edges so trails merge naturally into Mount Royal grass & woods
  const leftEdge = ctx.createLinearGradient(0, 0, 18, 0);
  leftEdge.addColorStop(0, '#9c917d');
  leftEdge.addColorStop(1, 'rgba(156, 145, 125, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 18, 256);

  const rightEdge = ctx.createLinearGradient(238, 0, 256, 0);
  rightEdge.addColorStop(0, 'rgba(156, 145, 125, 0)');
  rightEdge.addColorStop(1, '#9c917d');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(238, 0, 18, 256);

  // Subtle lighter compacted pedestrian/cyclist tread in the center (px 56..200)
  const tread = ctx.createLinearGradient(56, 0, 200, 0);
  tread.addColorStop(0, 'rgba(232, 224, 208, 0)');
  tread.addColorStop(0.25, 'rgba(232, 224, 208, 0.16)');
  tread.addColorStop(0.75, 'rgba(232, 224, 208, 0.16)');
  tread.addColorStop(1, 'rgba(232, 224, 208, 0)');
  ctx.fillStyle = tread;
  ctx.fillRect(56, 0, 144, 256);

  // Multi-scale deterministic limestone aggregate grain + tiny pebbles
  let s = 48271;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const flecks = ['#d6ccb8', '#a69a84', '#8e8370'];
  ctx.globalAlpha = 0.42;
  for (let i = 0; i < 6000; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const sz = 1.5 + rnd() * 1.0;
    ctx.fillStyle = flecks[Math.floor(rnd() * flecks.length)];
    ctx.fillRect(x, y, sz, sz);
  }
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 180; i++) {
    const x = Math.floor(rnd() * 254);
    const y = Math.floor(rnd() * 254);
    const sz = 2.0 + rnd() * 1.6;
    ctx.fillStyle = rnd() > 0.45 ? '#dfd6c4' : '#857a68';
    ctx.fillRect(x, y, sz, sz * 0.85);
  }
  ctx.globalAlpha = 1.0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function drawRevBikeCanvas(
  ctx: CanvasRenderingContext2D,
  diffImg?: CanvasImageSource,
): void {
  // Authentic weathered dark Montreal asphalt (#363b41) — replaces glaring mint-green (#339878)
  ctx.fillStyle = '#363b41';
  ctx.fillRect(0, 0, 512, 256);

  if (diffImg) {
    ctx.save();
    ctx.globalAlpha = 0.76;
    ctx.drawImage(diffImg, 0, 0, 256, 256);
    ctx.drawImage(diffImg, 256, 0, 256, 256);
    ctx.globalAlpha = 0.30;
    ctx.fillStyle = '#363b41';
    ctx.fillRect(0, 0, 512, 256);
    ctx.restore();
  } else {
    // Deterministic weathered asphalt aggregate grain across both bands
    let s = 27182;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 6400; i++) {
      const x = Math.floor(rnd() * 512);
      const y = Math.floor(rnd() * 256);
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.030)' : 'rgba(0,0,0,0.048)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // Left band (px 0..240, U in [0.0, 0.46875]): Weathered dark asphalt with subtle muted REV pine wash
  // Right band (px 272..512, U in [0.53125, 1.0]): Clean dark weathered asphalt for path caps/bevels
  ctx.fillStyle = 'rgba(38, 78, 63, 0.22)';
  ctx.fillRect(14, 0, 212, 256);

  // Subtle cyclist tire-tread darkening in each lane
  ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.fillRect(50, 0, 26, 256);
  ctx.fillRect(164, 0, 26, 256);

  // Crisp weathered off-white outer edge lines
  ctx.fillStyle = 'rgba(242, 245, 248, 0.80)';
  ctx.fillRect(7, 0, 4.5, 256);
  ctx.fillRect(228.5, 0, 4.5, 256);

  // Symmetric periodic yellow/off-white bidirectional centre dashes (84px dash, 44px gap)
  ctx.fillStyle = 'rgba(245, 206, 86, 0.78)';
  ctx.fillRect(118, 16, 4, 84);
  ctx.fillRect(118, 144, 4, 84);
}

function createRevBikeTexture(): { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  drawRevBikeCanvas(ctx);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, ctx };
}

export function createArchitecturalMaterials(): ArchitecturalMaterialSet {
  const { tex: roadTex, ctx: roadCtx } = createAsphaltTexture();
  const parkPathTex = createParkPathTexture();
  const { tex: revTex, ctx: revCtx } = createRevBikeTexture();

  // 6 authentic Montreal procedural + 2K CC0 PBR interior-mapping facade materials
  const wallMaterials = CHUNK_WALL_STYLES.map((style) =>
    createMontrealFacadeMaterial(style.id, { vertexColors: true }),
  );

  // Ground-floor Montreal retail storefronts with 3D raycasted interiors & recessed doorways
  const storefrontMat = createMontrealFacadeMaterial('storefront', { vertexColors: false });

  const roofMaterials = ROOF_PALETTE.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.5,
      }),
  );

  // Single vertex-colored merged roof material with world-up snow hook (parapets & penthouses stay snow-free)
  const roofSnowUniforms = {
    uRoofSnowMix: { value: 0 },
    uRoofSnowColor: { value: new THREE.Color(0xf0f4f8) },
  };
  const mergedRoofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.5,
  });
  mergedRoofMat.customProgramCacheKey = () => 'mtl-roof-snow-v1';
  mergedRoofMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoofSnowMix = roofSnowUniforms.uRoofSnowMix;
    shader.uniforms.uRoofSnowColor = roofSnowUniforms.uRoofSnowColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vRoofUp;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvRoofUp = objectNormal.y;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uRoofSnowMix;\nuniform vec3 uRoofSnowColor;\nvarying float vRoofUp;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uRoofSnowColor, uRoofSnowMix * smoothstep(0.35, 0.75, vRoofUp));',
      );
  };

  // Road asphalt with world-space rain puddle roughness breakup
  const roadPuddleUniforms = { uRainWet: { value: 0.0 } };
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMat.customProgramCacheKey = () => 'mtl-road-puddle-v3';
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRainWet = roadPuddleUniforms.uRainWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uRainWet;
varying vec3 vRoadWorld;
float rdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rdNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rdHash(i), rdHash(i + vec2(1.0, 0.0)), f.x),
             mix(rdHash(i + vec2(0.0, 1.0)), rdHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uRainWet > 0.01) {
  float puddle = smoothstep(0.46, 0.72, rdNoise(vRoadWorld.xz * 0.14) * 0.7 + rdNoise(vRoadWorld.xz * 0.42) * 0.3);
  roughnessFactor = mix(roughnessFactor, 0.07, puddle * uRainWet);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uRainWet > 0.01) {
  float puddleD = smoothstep(0.46, 0.72, rdNoise(vRoadWorld.xz * 0.14) * 0.7 + rdNoise(vRoadWorld.xz * 0.42) * 0.3);
  diffuseColor.rgb *= mix(1.0, 0.62, puddleD * uRainWet * 0.65);
}`,
      );
  };

  const parkPathMat = new THREE.MeshStandardMaterial({
    map: parkPathTex,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.30,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });

  const revBikeMat = new THREE.MeshStandardMaterial({
    map: revTex,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xd0cdc5,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
  });

  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f9,
    roughness: 0.80,
    metalness: 0.0,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x88b377,
    roughness: 0.95,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const forestMat = new THREE.MeshStandardMaterial({
    color: 0x67945c,
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const waterOverlayMat = new THREE.MeshStandardMaterial({
    color: 0x5d98bf,
    roughness: 0.08,
    metalness: 0.08,
    envMapIntensity: 1.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5645,
    roughness: 0.95,
    metalness: 0.0,
  });

  const treeFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const coniferFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x2a313b,
    roughness: 0.45,
    metalness: 0.65,
    envMapIntensity: 0.85,
  });

  const lampBulbMat = new THREE.MeshBasicMaterial({
    color: 0xfff5d6,
  });

  // Reusable scratch colors & disposal guard
  const tmpBase = new THREE.Color();
  const tmpBlend = new THREE.Color();
  let isDisposed = false;
  let latestMood: MoodUpdateOptions = {
    isNight: false,
    isGolden: false,
    isBlueHour: false,
    snowFactor: 0,
    isRain: false,
    season: 'summer',
  };

  // Track progressive PBR textures & loaders so dispose() frees every loaded GPU texture cleanly
  const pbrDisposables: Array<{ dispose: () => void }> = [];
  let roadRoughLoaded = false;
  let gravelRoughLoaded = false;
  let sidewalkRoughLoaded = false;
  let grassRoughLoaded = false;

  const applyPbrWeatherCalibration = () => {
    const rainActive = Boolean(latestMood.isRain);
    const snowClamped = Math.max(0, Math.min(1, latestMood.snowFactor));

    // Road & REV bikeway asphalt: wet rain gleams realistically via roughnessMap * calibrated scalar
    roadMat.roughness = roadRoughLoaded
      ? rainActive
        ? 0.34
        : 1.0 - snowClamped * 0.14
      : rainActive
        ? 0.26
        : 0.92 - snowClamped * 0.12;
    roadMat.envMapIntensity = rainActive ? 0.98 : 0.45;
    if (roadMat.normalMap) {
      const ns = 0.65 * (1 - snowClamped * 0.55);
      roadMat.normalScale.set(ns, ns);
    }
    revBikeMat.roughness = roadRoughLoaded
      ? rainActive
        ? 0.36
        : 1.0 - snowClamped * 0.12
      : rainActive
        ? 0.30
        : 0.88 - snowClamped * 0.10;
    revBikeMat.envMapIntensity = rainActive ? 0.88 : 0.44;
    if (revBikeMat.normalMap) {
      const rns = 0.55 * (1 - snowClamped * 0.55);
      revBikeMat.normalScale.set(rns, rns);
    }

    // Crushed-limestone park paths (Mount Royal poussière de roche)
    parkPathMat.roughness = gravelRoughLoaded
      ? rainActive
        ? 0.86
        : 1.0 - snowClamped * 0.06
      : rainActive
        ? 0.78
        : 0.96 - snowClamped * 0.06;
    parkPathMat.envMapIntensity = rainActive ? 0.36 : 0.24;
    if (parkPathMat.normalMap) {
      const ns = 0.75 * (1 - snowClamped * 0.60);
      parkPathMat.normalScale.set(ns, ns);
    }

    // Concrete sidewalks
    sidewalkMat.roughness = sidewalkRoughLoaded
      ? rainActive
        ? 0.56
        : 1.0 - snowClamped * 0.06
      : rainActive
        ? 0.38
        : 0.95 - snowClamped * 0.05;
    sidewalkMat.envMapIntensity = rainActive ? 0.68 : 0.28;
    if (sidewalkMat.normalMap) {
      const ns = 0.55 * (1 - snowClamped * 0.60);
      sidewalkMat.normalScale.set(ns, ns);
    }

    // Parks & Mount Royal woods turf
    if (grassRoughLoaded) {
      parkMat.roughness = 1.0 - snowClamped * 0.05;
      parkMat.envMapIntensity = 0.28;
      forestMat.roughness = 1.0 - snowClamped * 0.05;
      forestMat.envMapIntensity = 0.25;
    }
    if (parkMat.normalMap) {
      const gns = 0.55 * (1 - snowClamped * 0.62);
      parkMat.normalScale.set(gns, gns);
      forestMat.normalScale.set(gns * 1.1, gns * 1.1);
    }
  };

  // --- Non-blocking progressive real scanned Poly Haven PBR upgrades (0ms procedural fallbacks active on frame 1) ---

  // 1. Road & REV Bikeway Asphalt: composite real scanned asphalt_diff underneath markings + nor/rough
  pbrDisposables.push(
    loadPbrMaps('asphalt', {
      repeatX: 4,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        drawAsphaltCanvas(roadCtx, tex.image as CanvasImageSource);
        roadTex.needsUpdate = true;
        drawRevBikeCanvas(revCtx, tex.image as CanvasImageSource);
        revTex.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        roadMat.normalMap = tex;
        roadMat.normalScale.set(0.65, 0.65);
        revBikeMat.normalMap = tex;
        revBikeMat.normalScale.set(0.55, 0.55);
        applyPbrWeatherCalibration();
        roadMat.needsUpdate = true;
        revBikeMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        roadRoughLoaded = true;
        roadMat.roughnessMap = tex;
        revBikeMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        roadMat.needsUpdate = true;
        revBikeMat.needsUpdate = true;
      },
    }),
  );

  // 2. Park Paths (Chemin Olmsted / Boucle du Sommet): warm crushed limestone gravel (zero yellow dashes)
  pbrDisposables.push(
    loadPbrMaps('gravel', {
      repeatX: 1.5,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const lifted = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 1.5,
          repeatY: 4,
          targetMean: 0.72,
          contrast: 0.95,
          chromaKeep: 0.85,
          warmBias: 5,
        });
        if (lifted) {
          pbrDisposables.push(lifted);
          parkPathMat.map = lifted;
        } else {
          parkPathMat.map = tex;
        }
        parkPathMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        parkPathMat.normalMap = tex;
        parkPathMat.normalScale.set(0.75, 0.75);
        applyPbrWeatherCalibration();
        parkPathMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        gravelRoughLoaded = true;
        parkPathMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        parkPathMat.needsUpdate = true;
      },
    }),
  );

  // 3. Concrete Sidewalks & Curbs: weathered Montreal concrete (calibrated to light concrete albedo)
  pbrDisposables.push(
    loadPbrMaps('sidewalk', {
      repeatX: 1,
      repeatY: 6,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const lifted = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 1,
          repeatY: 6,
          targetMean: 0.86,
          contrast: 1.15,
          chromaKeep: 0.25,
        });
        if (lifted) {
          pbrDisposables.push(lifted);
          sidewalkMat.map = lifted;
        } else {
          sidewalkMat.map = tex;
        }
        sidewalkMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        sidewalkMat.normalMap = tex;
        sidewalkMat.normalScale.set(0.55, 0.55);
        applyPbrWeatherCalibration();
        sidewalkMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        sidewalkRoughLoaded = true;
        sidewalkMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        sidewalkMat.needsUpdate = true;
      },
    }),
  );

  // 4. Parks & Mount Royal Forests: real scanned grass turf (UVs = x*0.02 -> 1 unit = 50m, repeat 4 -> 12.5m/tile)
  pbrDisposables.push(
    loadPbrMaps('grass', {
      repeatX: 4,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 4,
          repeatY: 4,
          targetMean: 0.64,
          contrast: 0.88,
          chromaKeep: 0.68,
          greenBias: 5,
        });
        if (turf) {
          pbrDisposables.push(turf);
          parkMat.map = turf;
          forestMat.map = turf;
        } else {
          parkMat.map = tex;
          forestMat.map = tex;
        }
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        parkMat.normalMap = tex;
        forestMat.normalMap = tex;
        applyPbrWeatherCalibration();
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        grassRoughLoaded = true;
        parkMat.roughnessMap = tex;
        forestMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
    }),
  );

  // 5. Roofs: 2K CC0 scanned slate normal + roughness (building wall 2K PBR maps are managed in src/world/facades)
  pbrDisposables.push(
    loadPbrMaps('roof_slate', {
      loadDiff: false,
      repeatX: 3,
      repeatY: 3,
      onNorLoad: (tex) => {
        if (isDisposed) return;
        mergedRoofMat.normalMap = tex;
        mergedRoofMat.normalScale.set(0.42, 0.42);
        mergedRoofMat.needsUpdate = true;
        for (const rm of roofMaterials) {
          rm.normalMap = tex;
          rm.normalScale.set(0.42, 0.42);
          rm.needsUpdate = true;
        }
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        mergedRoofMat.roughnessMap = tex;
        mergedRoofMat.roughness = 1.0;
        mergedRoofMat.envMapIntensity = 0.38;
        mergedRoofMat.needsUpdate = true;
        for (const rm of roofMaterials) {
          rm.roughnessMap = tex;
          rm.roughness = 1.0;
          rm.envMapIntensity = 0.38;
          rm.needsUpdate = true;
        }
      },
    }),
  );

  // 6. Tree Trunks: real scanned maple bark diffuse + normal
  pbrDisposables.push(
    loadPbrMaps('bark_maple', {
      hasRough: false,
      repeatX: 2,
      repeatY: 3,
      onDiffLoad: (tex) => {
        if (isDisposed) return;
        treeTrunkMat.map = tex;
        treeTrunkMat.color.setHex(0xd8cbb8);
        treeTrunkMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        treeTrunkMat.normalMap = tex;
        treeTrunkMat.normalScale.set(0.65, 0.65);
        treeTrunkMat.needsUpdate = true;
      },
    }),
  );

  const updateMood = ({
    isNight,
    isGolden,
    isBlueHour = false,
    snowFactor,
    isRain = false,
    season = 'summer',
  }: MoodUpdateOptions) => {
    latestMood = { isNight, isGolden, isBlueHour, snowFactor, isRain, season };
    const rainActive = Boolean(isRain);
    const snowClamped = Math.max(0, Math.min(1, snowFactor));

    // Zero-recompile live uniform update for all Montreal wall, storefront, and LOD2 facade shaders
    updateFacadeMood({
      isNight,
      isGolden,
      isBlueHour,
      snowFactor: snowClamped,
      isRain: rainActive,
      season,
    });

    lampBulbMat.color.setHex(isNight || isGolden || isBlueHour || rainActive ? 0xffe4a0 : 0xe2e8f0);

    // Roofs: legacy 6-material array + merged vertex-colored roof material
    tmpBlend.setHex(isNight ? 0x6c7c8f : 0xf0f4f8);
    for (let i = 0; i < roofMaterials.length; i++) {
      tmpBase.setHex(ROOF_PALETTE[i]);
      if (isNight) tmpBase.multiplyScalar(0.45);
      tmpBase.lerp(tmpBlend, snowClamped * 0.82);
      roofMaterials[i].color.copy(tmpBase);
    }
    mergedRoofMat.color.setHex(isNight ? 0x737373 : 0xffffff);
    roofSnowUniforms.uRoofSnowColor.value.setHex(isNight ? 0x6c7c8f : 0xf0f4f8);
    roofSnowUniforms.uRoofSnowMix.value = snowClamped * 0.82;

    // Road asphalt: wet Montreal rain glints realistically via crisp low roughness + puddles under scene.environment
    roadPuddleUniforms.uRainWet.value = rainActive ? 1.0 : 0.0;
    tmpBase.setHex(isNight ? 0x586274 : rainActive ? 0x7c8694 : isGolden ? 0xffe6cf : 0xffffff);
    tmpBlend.setHex(isNight ? 0x6b7a8c : 0xcfd9e3);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    roadMat.color.copy(tmpBase);

    // Warm crushed-limestone park trails (Mount Royal Chemin Olmsted / Boucle du Sommet)
    tmpBase.setHex(isNight ? 0x56595e : rainActive ? 0x8f8a80 : isGolden ? 0xffe8cb : 0xffffff);
    tmpBlend.setHex(isNight ? 0x68788a : 0xdfe8f0);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    parkPathMat.color.copy(tmpBase);

    // REV & Lachine Canal bike lanes (dark weathered asphalt + subtle muted REV green tint)
    tmpBase.setHex(isNight ? 0x586270 : rainActive ? 0x7c8590 : isGolden ? 0xf6e6d4 : 0xffffff);
    tmpBlend.setHex(isNight ? 0x6b7a8c : 0xd2dce6);
    tmpBase.lerp(tmpBlend, snowClamped * 0.82);
    revBikeMat.color.copy(tmpBase);

    // Sidewalks
    tmpBase.setHex(isNight ? 0x353c47 : rainActive ? 0x969ba1 : isGolden ? 0xdbd1c3 : 0xd0cdc5);
    tmpBlend.setHex(isNight ? 0x6a7888 : 0xe5edf5);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    sidewalkMat.color.copy(tmpBase);

    // Sync PBR roughnessMap & normalScale calibration across road, gravel, sidewalk & turf
    applyPbrWeatherCalibration();

    // Crisp off-white zebra crosswalk stripes
    tmpBase.setHex(isNight ? 0x8c96a6 : rainActive ? 0xc6d0dc : isGolden ? 0xf7efe4 : 0xf4f6f9);
    tmpBlend.setHex(isNight ? 0x7a8899 : 0xe6eef6);
    tmpBase.lerp(tmpBlend, snowClamped * 0.45);
    crosswalkMat.color.copy(tmpBase);
    crosswalkMat.roughness = rainActive ? 0.32 : 0.80;
    crosswalkMat.envMapIntensity = rainActive ? 0.85 : 0.55;

    // Parks, Mount Royal Woods & Foliage (season-aware!)
    const parkBaseHex = isNight
      ? season === 'autumn'
        ? 0x2c2419
        : 0x1d3023
      : rainActive
        ? season === 'autumn'
          ? 0x5c5b34
          : 0x456b3d
        : isGolden
          ? season === 'autumn'
            ? 0x806a38
            : 0x5e7d40
          : season === 'autumn'
            ? 0x6c6e37
            : season === 'spring'
              ? 0x5c9145
              : 0x487a3b;
    tmpBase.setHex(parkBaseHex);
    tmpBlend.setHex(isNight ? 0x5e7184 : 0xeaf1f7);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    parkMat.color.copy(tmpBase);

    const forestBaseHex = isNight
      ? 0x16261d
      : rainActive
        ? 0x355432
        : season === 'autumn'
          ? 0x544b2a
          : 0x386130;
    tmpBase.setHex(forestBaseHex);
    tmpBlend.setHex(isNight ? 0x4f6478 : 0xdbe6ef);
    tmpBase.lerp(tmpBlend, snowClamped * 0.78);
    forestMat.color.copy(tmpBase);

    tmpBase.setHex(isNight ? 0x475c4f : rainActive ? 0xcadbd0 : isGolden ? 0xf5d8b2 : 0xffffff);
    tmpBlend.setHex(isNight ? 0x8ea0b2 : 0xf2f7fc);
    tmpBase.lerp(tmpBlend, snowClamped * 0.65);
    treeFoliageMat.color.copy(tmpBase);

    // Boreal Mount Royal conifers stay deeper evergreen even under winter snowfall
    tmpBase.setHex(isNight ? 0x3b4f45 : rainActive ? 0xb8ccc0 : isGolden ? 0xebd7bc : 0xffffff);
    tmpBlend.setHex(isNight ? 0x7a8fa3 : 0xe6eff7);
    tmpBase.lerp(tmpBlend, snowClamped * 0.42);
    coniferFoliageMat.color.copy(tmpBase);

    // Canal & river water overlay synced with St. Lawrence water palette
    tmpBase.setHex(isNight ? 0x18324c : rainActive ? 0x4b6e8a : isGolden ? 0x6b8dab : 0x5d98bf);
    tmpBlend.setHex(isNight ? 0x254059 : 0x6d90ab);
    tmpBase.lerp(tmpBlend, snowClamped * 0.65);
    waterOverlayMat.color.copy(tmpBase);
    waterOverlayMat.roughness = rainActive ? 0.12 : 0.08;
  };

  const dispose = () => {
    isDisposed = true;
    for (const d of pbrDisposables) {
      d.dispose();
    }
    pbrDisposables.length = 0;
    for (const t of [roadTex, parkPathTex, revTex]) {
      t.dispose();
    }
    for (const m of [
      ...wallMaterials,
      storefrontMat,
      ...roofMaterials,
      mergedRoofMat,
      roadMat,
      parkPathMat,
      revBikeMat,
      sidewalkMat,
      crosswalkMat,
      parkMat,
      forestMat,
      waterOverlayMat,
      treeTrunkMat,
      treeFoliageMat,
      coniferFoliageMat,
      lampPoleMat,
      lampBulbMat,
    ]) {
      m.dispose();
    }
  };

  return {
    wallMaterials,
    storefrontMat,
    roofMaterials,
    mergedRoofMat,
    roadMat,
    parkPathMat,
    revBikeMat,
    sidewalkMat,
    crosswalkMat,
    parkMat,
    forestMat,
    waterOverlayMat,
    treeTrunkMat,
    treeFoliageMat,
    coniferFoliageMat,
    lampPoleMat,
    lampBulbMat,
    updateMood,
    dispose,
  };
}
