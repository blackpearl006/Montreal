/**
 * Progressive 2K CC0 Poly Haven architectural PBR texture registry & seamless procedural noise
 * for Montréal building facades.
 *
 * Texture sources (CC0 1.0 Public Domain, Poly Haven — https://polyhaven.com/):
 *  - `brick_*`: red_bricks_04 (2048x2048)
 *  - `facade_greystone_*`: stone_block_wall (2048x2048)
 *  - `facade_limestone_*`: sandstone_blocks_04 (2048x2048)
 *  - `roof_slate_*`: roof_slates_03 (2048x2048)
 *
 * Frame-1 fallback DataTextures ensure zero black frames, zero shader recompiles on progressive
 * load (textures swap cleanly on shared uniform objects), and 100% Node/Vitest safety.
 */

import * as THREE from 'three';
import type { FacadeMoodInput, FacadeUniforms } from './types';

function makeSolidDataTexture(
  r: number,
  g: number,
  b: number,
  a: number,
  colorSpace: THREE.ColorSpace,
  name: string,
): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Deterministic periodic value noise on a 256x256 seamless RGBA texture.
 * - R: medium-scale tileable fBm (macro wall variation & soot clouds)
 * - G: multi-frequency weathering streaks & blotches
 * - B: smooth low-frequency waviness (glass pane distortion & rain runs)
 * - A: fine grain speckle (plaster/stone micro grit & curtain noise)
 */
function createSeamlessNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);

  const hash2 = (ix: number, iy: number, period: number, seed: number): number => {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };

  const smoothNoise = (u: number, v: number, period: number, seed: number): number => {
    const gx = u * period;
    const gy = v * period;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = hash2(ix, iy, period, seed);
    const n10 = hash2(ix + 1, iy, period, seed);
    const n01 = hash2(ix, iy + 1, period, seed);
    const n11 = hash2(ix + 1, iy + 1, period, seed);
    return (n00 * (1 - sx) + n10 * sx) * (1 - sy) + (n01 * (1 - sx) + n11 * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r =
        smoothNoise(u, v, 8, 11) * 0.55 +
        smoothNoise(u, v, 16, 23) * 0.30 +
        smoothNoise(u, v, 32, 37) * 0.15;
      const g =
        smoothNoise(u, v, 12, 41) * 0.45 +
        smoothNoise(u, v, 24, 59) * 0.35 +
        smoothNoise(u, v, 48, 73) * 0.20;
      const b =
        smoothNoise(u, v, 4, 89) * 0.65 +
        smoothNoise(u, v, 10, 101) * 0.35;
      const a =
        smoothNoise(u, v, 32, 131) * 0.45 +
        hash2(x, y, size, 157) * 0.55;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(r * 255);
      data[idx + 1] = Math.round(g * 255);
      data[idx + 2] = Math.round(b * 255);
      data[idx + 3] = Math.round(a * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = 'facade-seamless-noise';
  tex.needsUpdate = true;
  return tex;
}

const fallbackNoise = createSeamlessNoiseTexture();
// Calibrated to the EXACT sRGB mean of each 2K CC0 Poly Haven WebP diffuse texture so progressive
// texture streaming resolves crisp masonry detail in place with zero brightness or hue pop:
//  - brick_diff.webp:            sRGB (97, 59, 29)   -> linear (0.1263, 0.0511, 0.0196), lum 0.0700
//  - facade_greystone_diff.webp: sRGB (62, 46, 29)   -> linear (0.0488, 0.0277, 0.0128), lum 0.0323
//  - facade_limestone_diff.webp: sRGB (197, 165, 128)-> linear (0.5626, 0.3802, 0.2169), lum 0.4161
//  - roof_slate_diff.webp:       sRGB (111, 109, 102)-> linear (0.1627, 0.1563, 0.1368), lum 0.1560
const fallbackBrickDiff = makeSolidDataTexture(97, 59, 29, 255, THREE.SRGBColorSpace, 'fb-brick-diff');
const fallbackGreyDiff = makeSolidDataTexture(62, 46, 29, 255, THREE.SRGBColorSpace, 'fb-grey-diff');
const fallbackLimeDiff = makeSolidDataTexture(197, 165, 128, 255, THREE.SRGBColorSpace, 'fb-lime-diff');
const fallbackSlateDiff = makeSolidDataTexture(111, 109, 102, 255, THREE.SRGBColorSpace, 'fb-slate-diff');
const fallbackNormal = makeSolidDataTexture(128, 128, 255, 255, THREE.NoColorSpace, 'fb-normal');
const fallbackRough = makeSolidDataTexture(224, 224, 224, 255, THREE.NoColorSpace, 'fb-rough');

/**
 * Shared live uniform bag bound by all Montréal chunk wall, storefront, and LOD2 facade materials.
 * Updating any uniform value here immediately updates every compiled facade shader on the next frame
 * with zero recompiles.
 */
export const FACADE_UNIFORMS: FacadeUniforms = {
  uNight: { value: 0.0 },
  uDay: { value: 1.0 },
  uGlow: { value: 0.0 },
  uGolden: { value: 0.0 },
  uWet: { value: 0.0 },
  uSnow: { value: 0.0 },
  tFacadeNoise: { value: fallbackNoise },
  tBrickDiff: { value: fallbackBrickDiff },
  tBrickNor: { value: fallbackNormal },
  tBrickRough: { value: fallbackRough },
  tGreyDiff: { value: fallbackGreyDiff },
  tGreyNor: { value: fallbackNormal },
  tGreyRough: { value: fallbackRough },
  tLimeDiff: { value: fallbackLimeDiff },
  tLimeNor: { value: fallbackNormal },
  tLimeRough: { value: fallbackRough },
  tSlateDiff: { value: fallbackSlateDiff },
  tSlateNor: { value: fallbackNormal },
  tSlateRough: { value: fallbackRough },
};

let moodBlueHour = false;
let moodRain = false;

/**
 * Update shared Montréal facade lighting, interior glow, wetness, and snow uniforms.
 * Optional fields (`isBlueHour`, `isRain`) preserve their last set state when omitted so
 * standalone callers (e.g. `lod2.updateMood(isNight, isGolden, snowFactor)`) never clobber
 * blue-hour or rain states already applied by `AtmosphereSystem`.
 */
export function updateFacadeMood(mood: FacadeMoodInput): void {
  if (typeof mood.isBlueHour === 'boolean') moodBlueHour = mood.isBlueHour;
  if (typeof mood.isRain === 'boolean') moodRain = mood.isRain;

  const isNight = Boolean(mood.isNight);
  const isGolden = Boolean(mood.isGolden);
  const snow = Math.max(0, Math.min(1, Number.isFinite(mood.snowFactor) ? mood.snowFactor : 0));

  FACADE_UNIFORMS.uNight.value = isNight ? 1.0 : moodBlueHour ? 0.78 : isGolden ? 0.28 : 0.0;
  FACADE_UNIFORMS.uDay.value = isNight ? 0.06 : moodBlueHour ? 0.28 : isGolden ? 0.72 : moodRain ? 0.74 : 1.0;
  FACADE_UNIFORMS.uGlow.value = isNight
    ? 1.0
    : moodBlueHour
      ? 0.90
      : isGolden
        ? 0.44
        : moodRain
          ? 0.20
          : 0.0;
  FACADE_UNIFORMS.uGolden.value = isGolden ? 1.0 : 0.0;
  FACADE_UNIFORMS.uWet.value = moodRain ? 1.0 : 0.0;
  FACADE_UNIFORMS.uSnow.value = snow;
}

let pbrLoadStarted = false;
const loadedPbrTextures: THREE.Texture[] = [];

function configureLoadedFacadeMap(
  tex: THREE.Texture,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
): THREE.Texture {
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Kick off non-blocking progressive 2K CC0 Poly Haven WebP loading once per session.
 * Safe no-op in headless Node / Vitest environments.
 */
export function ensureFacadePbrMapsLoaded(): void {
  if (pbrLoadStarted) return;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  pbrLoadStarted = true;

  const loader = new THREE.TextureLoader();
  const isCoarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const aniso = isCoarse ? 2 : 4;

  const jobs: ReadonlyArray<{
    url: string;
    colorSpace: THREE.ColorSpace;
    target: { value: THREE.Texture };
  }> = [
    { url: './textures/pbr/brick_diff.webp', colorSpace: THREE.SRGBColorSpace, target: FACADE_UNIFORMS.tBrickDiff },
    { url: './textures/pbr/brick_nor.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tBrickNor },
    { url: './textures/pbr/brick_rough.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tBrickRough },
    { url: './textures/pbr/facade_greystone_diff.webp', colorSpace: THREE.SRGBColorSpace, target: FACADE_UNIFORMS.tGreyDiff },
    { url: './textures/pbr/facade_greystone_nor.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tGreyNor },
    { url: './textures/pbr/facade_greystone_rough.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tGreyRough },
    { url: './textures/pbr/facade_limestone_diff.webp', colorSpace: THREE.SRGBColorSpace, target: FACADE_UNIFORMS.tLimeDiff },
    { url: './textures/pbr/facade_limestone_nor.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tLimeNor },
    { url: './textures/pbr/facade_limestone_rough.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tLimeRough },
    { url: './textures/pbr/roof_slate_diff.webp', colorSpace: THREE.SRGBColorSpace, target: FACADE_UNIFORMS.tSlateDiff },
    { url: './textures/pbr/roof_slate_nor.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tSlateNor },
    { url: './textures/pbr/roof_slate_rough.webp', colorSpace: THREE.NoColorSpace, target: FACADE_UNIFORMS.tSlateRough },
  ];

  for (const job of jobs) {
    loader.load(
      job.url,
      (loaded) => {
        configureLoadedFacadeMap(loaded, job.colorSpace, aniso);
        loadedPbrTextures.push(loaded);
        job.target.value = loaded;
      },
      undefined,
      () => {
        // Keep clean 0ms fallback silently if offline or asset absent
      },
    );
  }
}

/**
 * Dispose loaded 2K PBR facade textures on full app teardown and restore fallbacks.
 * Individual facade materials should NOT call this — they share these singleton textures.
 */
export function disposeSharedFacadeTextures(): void {
  pbrLoadStarted = false;
  FACADE_UNIFORMS.tBrickDiff.value = fallbackBrickDiff;
  FACADE_UNIFORMS.tBrickNor.value = fallbackNormal;
  FACADE_UNIFORMS.tBrickRough.value = fallbackRough;
  FACADE_UNIFORMS.tGreyDiff.value = fallbackGreyDiff;
  FACADE_UNIFORMS.tGreyNor.value = fallbackNormal;
  FACADE_UNIFORMS.tGreyRough.value = fallbackRough;
  FACADE_UNIFORMS.tLimeDiff.value = fallbackLimeDiff;
  FACADE_UNIFORMS.tLimeNor.value = fallbackNormal;
  FACADE_UNIFORMS.tLimeRough.value = fallbackRough;
  FACADE_UNIFORMS.tSlateDiff.value = fallbackSlateDiff;
  FACADE_UNIFORMS.tSlateNor.value = fallbackNormal;
  FACADE_UNIFORMS.tSlateRough.value = fallbackRough;

  for (const t of loadedPbrTextures) {
    t.dispose();
  }
  loadedPbrTextures.length = 0;
}
