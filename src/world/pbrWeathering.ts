/**
 * Shared procedural PBR weathering shader hooks for Montréal street metal & bicycles.
 *
 * All weathered city metal props (streetlamp bases, fire hydrants, bollards, Plateau
 * wrought-iron staircases, bike racks, parking pay-stations, trash bins) share ONE
 * `customProgramCacheKey` (`'mtl-weathered-metal-v1'`) parameterized purely by uniforms
 * so adding realistic oxidized iron rust, salt crust, and micro-pitted normals causes
 * ZERO shader explosion and zero extra draw calls.
 *
 * 100% pure analytical GLSL — zero `<canvas>`, zero `document`/`window` dependencies,
 * and zero runtime texture allocations (fully Node/Vitest headless safe).
 */

import type * as THREE from 'three';

export interface WeatheredMetalOptions {
  /** Overall Fe2O3 rust intensity [0..1] (default 0.55). */
  rustAmount?: number;
  /** Local height (m) above prop base where winter splash & rust concentrate (default 0.55). */
  baseSplashY?: number;
  /** Crevice/underside/joint rust concentration [0..1] (default 0.48). */
  creviceRust?: number;
  /** Bare brushed/painted metal roughness (default 0.28). */
  bareRoughness?: number;
  /** Powdery iron-oxide rust roughness (default 0.90). */
  rustRoughness?: number;
  /** Micro-pitted derivative bump strength (default 0.42). */
  bumpStrength?: number;
  /** Subtle Montréal winter road-salt residue near base [0..1] (default 0.24). */
  saltAmount?: number;
  /** Sharp chipped-paint / bare-metal edge scratch intensity [0..1] (default 0.0). */
  paintScratch?: number;
}

export interface BrushedMetalWearOptions {
  /** Anisotropic brushed grain contrast [0..1] (default 0.45). */
  brushAmount?: number;
  /** Subtle commuter/lock-scuff hairline scratch intensity [0..1] (default 0.36). */
  scratchAmount?: number;
  /** Clearcoat wear/haze variation on glossy coated frames [0..1] (default 0.32). */
  clearcoatWear?: number;
  /** Derivative micro-scratch bump strength (default 0.24). */
  bumpStrength?: number;
}

export const WEATHERED_METAL_CACHE_KEY = 'mtl-weathered-metal-v1';
export const BRUSHED_WEAR_CACHE_KEY = 'mtl-brushed-wear-v1';

const WEATHERED_METAL_GLSL_HELPERS = /* glsl */ `
float wmHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float wmNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = wmHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = wmHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = wmHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = wmHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = wmHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = wmHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = wmHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = wmHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float wmFbm3(vec3 p) {
  float s = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    s += a * wmNoise3(p);
    p = p * 2.07 + vec3(17.1, 31.7, 11.3);
    a *= 0.48;
  }
  return s;
}
`;

function clamp01(v: number | undefined, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Attach shared world-space oxidized iron rust, salt splash, roughness contrast
 * (default 0.28 bare metal -> 0.90 powdery rust), and micro-pitted normal perturbation
 * to any `MeshStandardMaterial` or `MeshPhysicalMaterial`.
 *
 * Uses one shared `customProgramCacheKey` across every weathered metal asset.
 */
export function applyWeatheredMetalPBR<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: WeatheredMetalOptions = {},
): T {
  const uRustAmount = { value: clamp01(opts.rustAmount, 0.55) };
  const uBaseSplashY = {
    value: typeof opts.baseSplashY === 'number' && Number.isFinite(opts.baseSplashY)
      ? Math.max(0, opts.baseSplashY)
      : 0.55,
  };
  const uCreviceRust = { value: clamp01(opts.creviceRust, 0.48) };
  const uBareRough = { value: clamp01(opts.bareRoughness, 0.28) };
  const uRustRough = { value: clamp01(opts.rustRoughness, 0.90) };
  const uBumpStrength = { value: clamp01(opts.bumpStrength, 0.42) };
  const uSaltAmount = { value: clamp01(opts.saltAmount, 0.24) };
  const uPaintScratch = { value: clamp01(opts.paintScratch, 0.0) };

  mat.customProgramCacheKey = () => WEATHERED_METAL_CACHE_KEY;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWMRustAmount = uRustAmount;
    shader.uniforms.uWMBaseSplashY = uBaseSplashY;
    shader.uniforms.uWMCreviceRust = uCreviceRust;
    shader.uniforms.uWMBareRough = uBareRough;
    shader.uniforms.uWMRustRough = uRustRough;
    shader.uniforms.uWMBumpStrength = uBumpStrength;
    shader.uniforms.uWMSaltAmount = uSaltAmount;
    shader.uniforms.uWMPaintScratch = uPaintScratch;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWmWorldPos;
varying vec3 vWmLocalPos;
varying vec3 vWmWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 wmLocalP = vec4(transformed, 1.0);
vec3 wmLocalN = objectNormal;
#ifdef USE_INSTANCING
  wmLocalP = instanceMatrix * wmLocalP;
  wmLocalN = mat3(instanceMatrix) * wmLocalN;
#endif
vWmWorldPos = (modelMatrix * wmLocalP).xyz;
vWmWorldNorm = normalize(mat3(modelMatrix) * wmLocalN);
vWmLocalPos = transformed;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWMRustAmount;
uniform float uWMBaseSplashY;
uniform float uWMCreviceRust;
uniform float uWMBareRough;
uniform float uWMRustRough;
uniform float uWMBumpStrength;
uniform float uWMSaltAmount;
uniform float uWMPaintScratch;
varying vec3 vWmWorldPos;
varying vec3 vWmLocalPos;
varying vec3 vWmWorldNorm;
float wmRustMask = 0.0;
float wmScratchMask = 0.0;
float wmSaltMask = 0.0;
float wmPitHeight = 0.0;
${WEATHERED_METAL_GLSL_HELPERS}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 wmWp = vWmWorldPos;
  vec3 wmWn = normalize(vWmWorldNorm);
  float wmDist = length(vViewPosition);
  float wmLod = 1.0 - smoothstep(42.0, 95.0, wmDist);

  float nMacro = wmFbm3(wmWp * 1.65);
  float nMed = wmLod > 0.01 ? wmNoise3(wmWp * 8.4) : 0.5;
  float nPit = wmLod > 0.01 ? wmNoise3(wmWp * 29.0) : 0.5;

  // Base winter splash zone (strongest near sidewalk level)
  float splash = uWMBaseSplashY > 0.01
    ? pow(clamp(1.0 - max(0.0, vWmLocalPos.y) / uWMBaseSplashY, 0.0, 1.0), 1.45)
    : 0.0;

  // Crevice / underside / downward lip bias where water lingers and Fe2O3 oxidizes
  float underside = smoothstep(0.32, -0.58, wmWn.y);
  float seamBand = smoothstep(0.68, 0.96, abs(fract(vWmLocalPos.y * 3.1) - 0.5) * 2.0) * 0.45;
  float verticalDrip = wmNoise3(vec3(wmWp.x * 11.0, wmWp.y * 1.4, wmWp.z * 11.0));
  float creviceBias = (underside * 0.65 + seamBand + smoothstep(0.45, 0.85, verticalDrip) * 0.25) * uWMCreviceRust;

  float rustRaw = (splash * 0.82 + creviceBias * 0.72 + (nMacro - 0.34) * 0.95 + (nMed - 0.45) * 0.34) * uWMRustAmount;
  wmRustMask = smoothstep(0.28, 0.68, rustRaw);

  // Authentic Fe2O3 iron oxide ramp (linear RGB: dark umber -> burnt sienna -> warm ochre)
  vec3 rustDark = vec3(0.11, 0.032, 0.012);
  vec3 rustSienna = vec3(0.34, 0.105, 0.026);
  vec3 rustOchre = vec3(0.52, 0.215, 0.048);
  vec3 rustCol = mix(rustDark, rustSienna, smoothstep(0.22, 0.65, nMacro + nPit * 0.22));
  rustCol = mix(rustCol, rustOchre, smoothstep(0.62, 0.90, nMed * 0.75 + nPit * 0.35));

  // Optional sharp chipped-paint scratches exposing bright bare brushed steel underneath
  if (uWMPaintScratch > 0.01 && wmLod > 0.02) {
    float scStreak = wmNoise3(vec3(wmWp.x * 22.0, wmWp.y * 46.0, wmWp.z * 22.0));
    float scBreak = wmNoise3(wmWp * 5.2 + vec3(4.2));
    wmScratchMask = smoothstep(0.84, 0.96, scStreak) * smoothstep(0.48, 0.76, scBreak) * uWMPaintScratch * wmLod * (1.0 - wmRustMask * 0.75);
    vec3 bareSteel = vec3(0.50, 0.52, 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, bareSteel, wmScratchMask * 0.72);
  }

  // Subtle Montréal winter road-salt efflorescence near lowest curb splash zone
  float saltZone = smoothstep(0.36, 0.02, vWmLocalPos.y) * smoothstep(0.38, 0.78, nMacro * 0.65 + nMed * 0.45);
  wmSaltMask = saltZone * uWMSaltAmount * (1.0 - wmScratchMask);
  diffuseColor.rgb = mix(diffuseColor.rgb, rustCol, wmRustMask * 0.92);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.63, 0.61), wmSaltMask * 0.68);

  wmPitHeight = (wmRustMask * (0.45 + 0.55 * nPit) + wmSaltMask * 0.25 - wmScratchMask * 0.35) * wmLod;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
{
  float wmTargetRough = mix(uWMBareRough, uWMRustRough, wmRustMask);
  roughnessFactor = mix(roughnessFactor, wmTargetRough, max(wmRustMask, 0.68));
  roughnessFactor = mix(roughnessFactor, 0.88, wmSaltMask * 0.7);
  roughnessFactor = mix(roughnessFactor, max(0.18, uWMBareRough * 0.82), wmScratchMask * 0.85);
  roughnessFactor = clamp(roughnessFactor, 0.08, 0.98);
}`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
{
  // Oxide rust & road salt are dielectrics; exposed scratches reveal bare metal
  metalnessFactor = mix(metalnessFactor, 0.04, clamp(wmRustMask * 0.94 + wmSaltMask * 0.65, 0.0, 1.0));
  metalnessFactor = mix(metalnessFactor, 0.90, wmScratchMask * 0.85);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (uWMBumpStrength > 0.005) {
  float dhx = dFdx(wmPitHeight);
  float dhy = dFdy(wmPitHeight);
  vec3 wmDx = dFdx(-vViewPosition);
  vec3 wmDy = dFdy(-vViewPosition);
  vec3 wmR1 = cross(wmDy, normal);
  vec3 wmR2 = cross(normal, wmDx);
  float wmDet = dot(wmDx, wmR1);
  if (abs(wmDet) > 1e-8) {
    vec3 wmSurfGrad = sign(wmDet) * (dhx * wmR1 + dhy * wmR2);
    float wmGScale = uWMBumpStrength * 1.45;
    normal = normalize(abs(wmDet) * normal - wmGScale * wmSurfGrad);
  }
}`,
      );
  };

  return mat;
}

/**
 * Attach fine anisotropic brushed-metal micro-scratches and clearcoat wear
 * (e.g. commuter rack lock scuffs, handlebar palm polish, faint hairline swirls)
 * to BIXI bike frame & alloy hardware materials.
 *
 * Uses one shared `customProgramCacheKey` (`'mtl-brushed-wear-v1'`) and never enables `transmission`.
 */
export function applyBrushedMetalWearPBR<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: BrushedMetalWearOptions = {},
): T {
  const uBrushAmount = { value: clamp01(opts.brushAmount, 0.45) };
  const uScratchAmount = { value: clamp01(opts.scratchAmount, 0.36) };
  const uClearcoatWear = { value: clamp01(opts.clearcoatWear, 0.32) };
  const uBumpStrength = { value: clamp01(opts.bumpStrength, 0.24) };

  mat.customProgramCacheKey = () => BRUSHED_WEAR_CACHE_KEY;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBMBrushAmount = uBrushAmount;
    shader.uniforms.uBMScratchAmount = uScratchAmount;
    shader.uniforms.uBMClearcoatWear = uClearcoatWear;
    shader.uniforms.uBMBumpStrength = uBumpStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBmLocalPos;
varying vec3 vBmLocalNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBmLocalPos = transformed;
vBmLocalNorm = objectNormal;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uBMBrushAmount;
uniform float uBMScratchAmount;
uniform float uBMClearcoatWear;
uniform float uBMBumpStrength;
varying vec3 vBmLocalPos;
varying vec3 vBmLocalNorm;
float bmGrain = 0.0;
float bmScratch = 0.0;
float bmWearPatch = 0.0;
float bmBumpH = 0.0;
${WEATHERED_METAL_GLSL_HELPERS}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 bp = vBmLocalPos;
  float bmPx = max(length(dFdx(bp)), length(dFdy(bp)));
  float distFade = (1.0 - smoothstep(3.5, 11.0, length(vViewPosition))) * (1.0 - smoothstep(0.008, 0.032, bmPx));

  // Sleek, subtle anisotropic brushed aluminum grain (smooth continuous streaks, zero blocky lattice patches)
  float axisWave = sin(bp.z * 95.0 + bp.y * 42.0) * 0.5 + 0.5;
  float fineGrain = wmNoise3(vec3(bp.x * 38.0, bp.y * 9.0, bp.z * 11.0));
  bmGrain = ((mix(fineGrain, axisWave, 0.35) - 0.5) * 0.45) * uBMBrushAmount * distFade;

  // Very subtle commuter wear sheen & faint micro-scratches relative to base material tone
  // (never paints bright white blobs onto dark anodized stems or glossy frames!)
  float wearN = wmFbm3(bp * 4.2 + vec3(3.1, 7.4, 1.9));
  float scHair = wmNoise3(vec3((bp.x + bp.z) * 26.0, bp.y * 14.0, (bp.z - bp.x) * 18.0));
  bmWearPatch = smoothstep(0.45, 0.85, wearN) * uBMClearcoatWear * distFade * 0.55;
  bmScratch = smoothstep(0.76, 0.94, scHair) * smoothstep(0.48, 0.82, wearN) * uBMScratchAmount * distFade * 0.42;

  diffuseColor.rgb *= 1.0 + bmGrain * 0.045 + bmScratch * 0.06 - bmWearPatch * 0.025;
  bmBumpH = bmGrain * 0.12;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + bmWearPatch * 0.08 + abs(bmGrain) * 0.05 + bmScratch * 0.10, 0.08, 0.90);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = clamp(metalnessFactor + bmScratch * 0.06, 0.0, 1.0);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
  clearcoatNormal = normal;
#endif`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoatRoughness = clamp(
    material.clearcoatRoughness + bmWearPatch * 0.09 + bmScratch * 0.12 + abs(bmGrain) * 0.04,
    0.04,
    0.75
  );
  material.clearcoat = clamp(material.clearcoat * (1.0 - bmScratch * 0.16), 0.0, 1.0);
#endif`,
      );
  };

  return mat;
}
