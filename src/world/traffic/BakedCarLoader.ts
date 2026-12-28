/**
 * High-detail baked automotive loader and photorealistic PBR material suite.
 *
 * Planar zigzag-delta geometry decoder, `aGap` panel-seam shading, metallic paint flop,
 * Fresnel tinted automotive glass, and `.car.json` baked vehicle meshes adapted from
 * `boris-bikes` (terminum-labs, MIT License).
 */
import * as THREE from 'three';

/**
 * Baked MIT car model IDs staged from `boris-bikes` under `./data/vendor/cars/<id>.car.json`.
 */
export type BakedCarId =
  | 'car_grand'
  | 'car_electric'
  | 'car_saloon'
  | 'car_suv'
  | 'car_hatch'
  | 'car_small'
  | 'taxi_electric'
  | 'white_van';

export const BAKED_CAR_IDS: readonly BakedCarId[] = [
  'car_grand',
  'car_electric',
  'car_saloon',
  'car_suv',
  'car_hatch',
  'car_small',
  'taxi_electric',
  'white_van',
] as const;

/** `[y, z, dir, width, x, tiltX]` plate mount tuple from `.car.json` `info.plates`. */
export type BakedPlateMount = readonly [number, number, number, number, number, number];

export interface BakedCarInfo {
  axles: [number, number];
  r: number;
  plates: BakedPlateMount[];
  seat?: [number, number, number];
  L: number;
  W: number;
}

interface BakedCarPartMeta {
  tag: string;
  n: number;
  t: number;
  gap?: boolean;
  same?: string;
  min?: [number, number, number];
  max?: [number, number, number];
  at?: number[];
}

interface BakedCarHeader {
  info: BakedCarInfo;
  parts: BakedCarPartMeta[];
}

export interface BakedCarData {
  id: BakedCarId;
  info: BakedCarInfo;
  /** Decoded geometries keyed by exact `p.tag` (e.g. `root|car`, `front|metal`, `brake|signal`). */
  parts: Map<string, THREE.BufferGeometry>;
  /** Deduplicated list of geometries (safe to dispose once each). */
  uniqueGeos: THREE.BufferGeometry[];
  /** Highest Y coordinate of `root|car` shell (useful for mounting rooftop taxi lanterns/lightbars). */
  bodyMaxY: number;
  /** Lowest Y coordinate of `root|rubber` tires (e.g. +0.011 m in boris bakes; grounded to 0.000). */
  rubberMinY: number;
  /** Bounding box of `brake|signal` lamps for positioning reactive brake glow halos. */
  brakeBounds: { min: [number, number, number]; max: [number, number, number] } | null;
  /** Front headlight cluster position `[absX, y, frontZ]` for night coronas. */
  headlightPos: [number, number, number] | null;
  /** Rear plate mount (`dir > 0`) when present in `info.plates`. */
  rearPlate: BakedPlateMount | null;
}

export interface BakedVehicleVisual {
  root: THREE.Group;
  frontWheel: THREE.Group | null;
  backWheel: THREE.Group | null;
  brakeGroup: THREE.Group | null;
  nightLightsGroup: THREE.Group | null;
  wheelRadius: number;
  halfW: number;
  halfL: number;
  bodyMaxY: number;
  groundOffsetY: number;
  rearPlate: BakedPlateMount | null;
}

const bakedCache = new Map<BakedCarId, BakedCarData>();
const inflightLoads = new Map<BakedCarId, Promise<BakedCarData | null>>();

/** Shared reactive lighting uniforms updated once per lighting mood change (zero allocations). */
const carLightUniforms = {
  uNight: { value: 0.0 },
  uSnow: { value: 0.0 },
};

/**
 * GLSL snippet deriving twilight factor `[0..1]` from both explicit `uNight` and live sun elevation
 * (`directionalLights[0].direction` transformed to world space) so golden hour & blue hour
 * automatically brighten headlights, taillights, and brake lights without extra engine wiring.
 */
const TWILIGHT_GLSL = `
float carTwilight = uNight;
#if NUM_DIR_LIGHTS > 0
  vec3 carSunWorld = (vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz;
  carTwilight = max(carTwilight, smoothstep(0.24, 0.05, carSunWorld.y));
#endif
`;

interface SharedBakedMaterials {
  matte: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  paint: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshStandardMaterial;
  alloyRim: THREE.MeshPhysicalMaterial;
  chrome: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  clear: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshStandardMaterial;
  signal: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  brakeHaloMat: THREE.MeshBasicMaterial;
  brakeHaloGeo: THREE.PlaneGeometry;
  brakeHaloTex: THREE.CanvasTexture | null;
  headlightCoronaMat: THREE.MeshBasicMaterial;
  headlightCoronaGeo: THREE.PlaneGeometry;
  headlightCoronaTex: THREE.CanvasTexture | null;
  headlightBeamMat: THREE.MeshBasicMaterial;
  headlightBeamGeo: THREE.PlaneGeometry;
  headlightBeamTex: THREE.CanvasTexture | null;
  paints: Map<number, THREE.MeshPhysicalMaterial>;
}

let sharedMats: SharedBakedMaterials | null = null;

function createBrakeHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 70, 50, 0.92)');
  g.addColorStop(0.28, 'rgba(255, 24, 24, 0.56)');
  g.addColorStop(0.62, 'rgba(220, 10, 16, 0.16)');
  g.addColorStop(1.0, 'rgba(180, 0, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeadlightCoronaTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255, 252, 240, 1.0)');
  g.addColorStop(0.24, 'rgba(255, 240, 205, 0.68)');
  g.addColorStop(0.58, 'rgba(255, 224, 170, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 210, 140, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 122, 6, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255, 244, 214, 0.50)');
  g.addColorStop(0.35, 'rgba(255, 236, 194, 0.24)');
  g.addColorStop(0.75, 'rgba(255, 224, 170, 0.07)');
  g.addColorStop(1.0, 'rgba(255, 210, 150, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createLinearGradient(0, 0, 0, 128);
  mask.addColorStop(0.0, 'rgba(255,255,255,0)');
  mask.addColorStop(0.22, 'rgba(255,255,255,0.65)');
  mask.addColorStop(0.88, 'rgba(255,255,255,1.0)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Patch reflective tinted automotive glass (`root|clear`) decoding boris-bikes green-channel
 * per-pane opacity (`vColor.g * 20.0`) in a single shared shader program (`mtl-car-glass-v1`):
 * - Headlight polycarbonate covers (`~0.10`) stay crystal-clear so projector lamps & DRLs blaze cleanly.
 * - Windshields (`~0.58`) & rear privacy glass (`~0.86`) render sleek dark laminated automotive glass
 *   with Fresnel grazing opacity & strong HDRI sky reflection.
 */
function enhanceTintedGlassMaterial(mat: THREE.MeshPhysicalMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nfloat carGlassPaneAlpha = 0.55;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          carGlassPaneAlpha = clamp(vColor.g * 20.0, 0.07, 0.92);
          float isWindowPane = smoothstep(0.16, 0.40, carGlassPaneAlpha);
          diffuseColor.rgb = mix(vec3(0.08, 0.095, 0.11), vec3(0.009, 0.015, 0.022), isWindowPane);
          diffuseColor.a = mix(0.08, carGlassPaneAlpha, isWindowPane);
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          float ndv = abs(dot(normalize(geometryNormal), normalize(geometryViewDir)));
          float glassFresnel = pow(1.0 - ndv, 3.4);
          float isWindowPane = smoothstep(0.16, 0.40, carGlassPaneAlpha);
          float specLum = dot(totalSpecular + clearcoatSpecularDirect + clearcoatSpecularIndirect, vec3(0.333));
          diffuseColor.a = clamp(diffuseColor.a + (glassFresnel * 0.46 + specLum * 0.38) * isWindowPane + glassFresnel * 0.10 * (1.0 - isWindowPane), 0.06, 0.95);
          outgoingLight += (clearcoatSpecularDirect + clearcoatSpecularIndirect) * mix(0.25, 0.45 + glassFresnel * 0.85, isWindowPane);
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'mtl-car-glass-v1';
}

/**
 * Single shared twilight-adaptive emissive lamp shader (`mtl-car-lamp-v1`) driven purely by uniforms
 * so headlights, DRLs, taillights, and brake lights all share one GPU pipeline while responding
 * smoothly to day, golden hour, blue hour, night, and snow!
 */
export function applySharedVehicleLampShader(
  mat: THREE.MeshStandardMaterial,
  dayGain: number,
  nightGain: number,
  useVertexColor: boolean,
): void {
  const uDay = { value: dayGain };
  const uNightGain = { value: nightGain };
  const uUseVCol = { value: useVertexColor ? 1.0 : 0.0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = carLightUniforms.uNight;
    shader.uniforms.uSnow = carLightUniforms.uSnow;
    shader.uniforms.uLampDay = uDay;
    shader.uniforms.uLampNight = uNightGain;
    shader.uniforms.uLampUseVCol = uUseVCol;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        uniform float uSnow;
        uniform float uLampDay;
        uniform float uLampNight;
        uniform float uLampUseVCol;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${TWILIGHT_GLSL}
        float lampBoost = max(carTwilight, uSnow * 0.55);
        float lampGain = mix(uLampDay, uLampNight, lampBoost);
        #ifdef USE_COLOR
          vec3 lampSrc = mix(emissive, vColor.rgb, uLampUseVCol);
        #else
          vec3 lampSrc = emissive;
        #endif
        totalEmissiveRadiance = lampSrc * lampGain;`,
      );
  };
  mat.customProgramCacheKey = () => 'mtl-car-lamp-v1';
}

/**
 * Single shared automotive clearcoat metallic paint shader (`mtl-car-paint-v2`) for ALL car colors:
 * - `aGap` panel seams (2.4 mm dark door/hood/trunk gaps + edge bevel normal kick, adapted from boris-bikes)
 * - Viewing-angle metallic flop via uniform `uCarFlop`
 * - High-frequency anisotropic clearcoat micro-scratches & car-wash swirl marks (glinting under sun/streetlights)
 * - Lower-bumper / door-edge scuff scratches exposing primer or bare metal
 * - Montréal road-salt splatter & subtle wheel-arch rust speckles reactive to `uSnow` and `vCarLocalPos.y < 0.42`
 */
function enhanceCarPaintMaterial(mat: THREE.MeshPhysicalMaterial, metallicFlop: number): void {
  const uFlop = { value: metallicFlop };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCarFlop = uFlop;
    shader.uniforms.uSnow = carLightUniforms.uSnow;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aGap;\nvarying vec2 vCarGap;\nvarying vec3 vCarLocalPos;\nvarying vec3 vCarLocalNorm;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCarGap = aGap;\nvCarLocalPos = position;\nvCarLocalNorm = normal;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCarFlop;
        uniform float uSnow;
        varying vec2 vCarGap;
        varying vec3 vCarLocalPos;
        varying vec3 vCarLocalNorm;
        float carGapEdge = 0.0;
        float carGapMask = 0.0;
        float carRoadFilm = 0.0;
        float carSaltMask = 0.0;
        float carRustMask = 0.0;
        float carScuffMask = 0.0;
        float carMicroScratch = 0.0;
        float carSwirl = 0.0;
        vec2 carGapGrad = vec2(0.0);

        float cpHash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float cpNoise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float n000 = cpHash31(i + vec3(0.0, 0.0, 0.0));
          float n100 = cpHash31(i + vec3(1.0, 0.0, 0.0));
          float n010 = cpHash31(i + vec3(0.0, 1.0, 0.0));
          float n110 = cpHash31(i + vec3(1.0, 1.0, 0.0));
          float n001 = cpHash31(i + vec3(0.0, 0.0, 1.0));
          float n101 = cpHash31(i + vec3(1.0, 0.0, 1.0));
          float n011 = cpHash31(i + vec3(0.0, 1.0, 1.0));
          float n111 = cpHash31(i + vec3(1.0, 1.0, 1.0));
          return mix(
            mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
            mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
            f.z
          );
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 lp = vCarLocalPos;
          vec3 ln = normalize(vCarLocalNorm);
          float carDist = length(vViewPosition);
          float closeFade = 1.0 - smoothstep(10.0, 32.0, carDist);

          float gapD = min(abs(vCarGap.x), abs(vCarGap.y)) * 0.02;
          float px = max(length(dFdx(lp)), length(dFdy(lp)));
          float gapP = max(fwidth(gapD), max(0.6 * px, 1e-5));
          carGapGrad = vec2(dFdx(gapD), dFdy(gapD)) / gapP;
          carGapMask = clamp((0.0024 + gapP * 0.5 - gapD) / gapP, 0.0, 1.0) * min(1.0, 0.0046 / gapP);
          carGapEdge = exp(-max(gapD - 0.0022, 0.0) / 0.0032) * (1.0 - carGapMask) * smoothstep(0.0048, 0.0012, gapP);

          float face = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          diffuseColor.rgb *= mix(1.0, mix(0.76, 1.18, face * face), uCarFlop);

          // Lower sill road film (vCarLocalPos.y < 0.42), band-limited against distance aliasing
          float nyqFade = 1.0 - smoothstep(0.015, 0.065, px);
          float lowMask = smoothstep(0.42, 0.08, lp.y);
          float lowSill = exp(-max(lp.y - 0.14, 0.0) * 7.2);
          float downShade = 1.0 + min(ln.y, 0.0) * 0.42;
          float splatter = cpNoise3(lp * 4.8);
          float medNoise = cpNoise3(lp * 11.5 + vec3(2.3, 1.7, 5.1));
          carRoadFilm = clamp(lowSill * 0.28 + lowMask * splatter * 0.08, 0.0, 0.34);

          // Subtle anisotropic clearcoat micro-scratches & concentric car-wash swirl marks
          // Expressed via smooth clearcoatRoughness modulation (zero raw derivative white confetti!)
          vec2 swirlUv = abs(ln.y) > 0.6 ? lp.xz : (abs(ln.x) > 0.6 ? lp.zy : lp.xy);
          float sMaskLow = cpNoise3(lp * 3.2 + vec3(7.1, 2.4, 3.8));
          float microFade = closeFade * nyqFade * (1.0 - carGapMask);
          if (microFade > 0.01) {
            float scA = cpNoise3(vec3(lp.x * 16.0, lp.y * 54.0, lp.z * 6.0));
            float scB = cpNoise3(vec3(lp.x * 7.0, lp.y * 46.0, lp.z * 18.0));
            carMicroScratch = (smoothstep(0.68, 0.92, scA) * 0.6 + smoothstep(0.72, 0.94, scB) * 0.4)
              * smoothstep(0.30, 0.76, sMaskLow) * microFade * 0.55;

            vec2 sCell = fract(swirlUv * 2.8) - 0.5;
            float sDist = length(sCell);
            float swirlRing = 0.5 + 0.5 * sin(sDist * 48.0 + sMaskLow * 6.283);
            carSwirl = swirlRing * smoothstep(0.46, 0.08, sDist) * microFade * (0.25 + 0.75 * face) * 0.45;

            // Subtle lower-bumper & door-edge scuff wear exposing muted primer
            float edgeScuff = carGapEdge * smoothstep(0.62, 0.90, medNoise) * 0.38;
            float bumperScuff = smoothstep(0.30, 0.08, lp.y) * smoothstep(0.70, 0.92, splatter * 0.6 + medNoise * 0.4) * 0.34;
            carScuffMask = clamp((edgeScuff + bumperScuff) * microFade, 0.0, 0.48);
          }

          // Smooth Montréal road-salt winter haze & subtle wheel-arch rust (reactive to uSnow & y < 0.42)
          float archSide = smoothstep(0.42, 0.88, abs(ln.x));
          float archZ = smoothstep(0.56, 0.16, abs(abs(lp.z) - 1.28));
          float saltZone = smoothstep(0.38, 0.06, lp.y) * smoothstep(0.34, 0.78, splatter * 0.7 + medNoise * 0.3) * (0.20 + 0.80 * archSide);
          carSaltMask = clamp(saltZone * mix(0.06, 0.52, uSnow), 0.0, 0.48);

          float rustZone = smoothstep(0.24, 0.07, lp.y) * (0.25 + 0.75 * archZ) * smoothstep(0.68, 0.90, medNoise * 0.65 + splatter * 0.35);
          carRustMask = clamp(rustZone * mix(0.22, 0.62, uSnow) * (1.0 - carGapMask), 0.0, 0.50);

          diffuseColor.rgb = mix(diffuseColor.rgb * downShade, vec3(0.13, 0.125, 0.12), carRoadFilm * 0.45);
          // Muted matte primer shift (no bright white specks on dark paint!)
          vec3 mutedPrimer = mix(diffuseColor.rgb * 0.72, vec3(0.26, 0.27, 0.29), 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, mutedPrimer, carScuffMask * 0.62);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.63, 0.62), carSaltMask * 0.48);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.09, 0.024), carRustMask * 0.78);
          diffuseColor.rgb *= 1.0 - carGapMask * 0.90;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(
          roughnessFactor + carRoadFilm * 0.26 + carGapMask * 0.42 + carSaltMask * 0.46 + carRustMask * 0.62 + carScuffMask * 0.28 + carMicroScratch * 0.06,
          0.04,
          1.0
        );`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `if (carGapEdge > 0.01) {
          vec3 ga = dFdx(-vViewPosition);
          vec3 gb = dFdy(-vViewPosition);
          vec3 gDir = ga * carGapGrad.x / max(dot(ga, ga), 1e-9) + gb * carGapGrad.y / max(dot(gb, gb), 1e-9);
          float gLen = length(gDir);
          if (gLen > 1e-6) {
            normal = normalize(normal - (gDir / gLen) * carGapEdge * 0.55);
          }
        }
        #include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal = normal;
        #endif`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          float ccKeep = (1.0 - carGapMask) * (1.0 - carRoadFilm * 0.64) * (1.0 - carSaltMask * 0.56) * (1.0 - carRustMask * 0.85) * (1.0 - carScuffMask * 0.55);
          material.clearcoat *= ccKeep * (1.0 - carMicroScratch * 0.08);
          material.clearcoatRoughness = min(
            1.0,
            material.clearcoatRoughness + (1.0 - ccKeep) * 0.34 + carMicroScratch * 0.11 + carSwirl * 0.06
          );
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'mtl-car-paint-v2';
}

function getSharedMaterials(): SharedBakedMaterials {
  if (sharedMats) return sharedMats;

  // Built-in PBR (0 extra shader pipelines): tyre sidewall lift & alloy spoke brightness are baked at decode time!
  const rubber = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.65,
  });

  const alloyRim = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.16,
    metalness: 0.9,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.9,
  });

  const clear = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.04,
    metalness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 1.0,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    envMapIntensity: 2.15,
  });
  enhanceTintedGlassMaterial(clear);

  const glow = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.08,
    metalness: 0.12,
    envMapIntensity: 1.8,
  });
  applySharedVehicleLampShader(glow, 0.52, 3.8, true);

  const signal = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0.1,
    envMapIntensity: 1.4,
  });
  applySharedVehicleLampShader(signal, 1.25, 3.2, true);

  const brake = new THREE.MeshStandardMaterial({
    color: 0xff1c1c,
    emissive: 0xff1218,
    emissiveIntensity: 1.0,
    roughness: 0.12,
    metalness: 0.06,
    envMapIntensity: 1.4,
  });
  applySharedVehicleLampShader(brake, 1.95, 4.0, false);

  const brakeHaloTex = createBrakeHaloTexture();
  const brakeHaloMat = new THREE.MeshBasicMaterial({
    map: brakeHaloTex,
    color: 0xff2228,
    transparent: true,
    opacity: 0.66,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const brakeHaloGeo = new THREE.PlaneGeometry(0.46, 0.28);

  // Pure MeshBasicMaterial overlays (0 extra shaders!) toggled cleanly at night/snow
  const headlightCoronaTex = createHeadlightCoronaTexture();
  const headlightCoronaMat = new THREE.MeshBasicMaterial({
    map: headlightCoronaTex,
    color: 0xfff3d8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const headlightCoronaGeo = new THREE.PlaneGeometry(0.54, 0.36);

  const headlightBeamTex = createHeadlightBeamTexture();
  const headlightBeamMat = new THREE.MeshBasicMaterial({
    map: headlightBeamTex,
    color: 0xffe8bd,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const headlightBeamGeo = new THREE.PlaneGeometry(2.6, 5.4);
  headlightBeamGeo.rotateX(-Math.PI / 2);

  sharedMats = {
    matte: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.08,
      envMapIntensity: 0.75,
    }),
    rubber,
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.4,
    }),
    paint: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.28,
      clearcoat: 0.75,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.26,
      metalness: 0.88,
      envMapIntensity: 1.5,
    }),
    alloyRim,
    chrome: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.05,
      metalness: 0.98,
      clearcoat: 0.55,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.1,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.05,
      metalness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.0,
    }),
    clear,
    glow,
    signal,
    brake,
    brakeHaloMat,
    brakeHaloGeo,
    brakeHaloTex,
    headlightCoronaMat,
    headlightCoronaGeo,
    headlightCoronaTex,
    headlightBeamMat,
    headlightBeamGeo,
    headlightBeamTex,
    paints: new Map(),
  };
  return sharedMats;
}

/**
 * Derive physically authentic metallic vs pearlescent clearcoat finish from base paint hex.
 */
function getPaintMaterial(hex: number): THREE.MeshPhysicalMaterial {
  const mats = getSharedMaterials();
  let mat = mats.paints.get(hex);
  if (!mat) {
    const col = new THREE.Color(hex);
    const maxC = Math.max(col.r, col.g, col.b);
    const minC = Math.min(col.r, col.g, col.b);
    const sat = maxC - minC;
    const isWhite = maxC > 0.72 && sat < 0.12;
    const isVeryDark = maxC < 0.05;

    const metalness = isWhite ? 0.18 : isVeryDark ? 0.45 : 0.62;
    const roughness = isWhite ? 0.18 : isVeryDark ? 0.15 : 0.21;
    const clearcoatRoughness = isWhite ? 0.035 : 0.04;
    const envMapIntensity = isWhite ? 1.55 : isVeryDark ? 1.85 : 1.75;
    const flop = isWhite ? 0.2 : 0.6;

    mat = new THREE.MeshPhysicalMaterial({
      color: hex,
      vertexColors: true,
      roughness,
      metalness,
      clearcoat: 1.0,
      clearcoatRoughness,
      ior: 1.52,
      reflectivity: 0.95,
      envMapIntensity,
    });
    enhanceCarPaintMaterial(mat, flop);
    mats.paints.set(hex, mat);
  }
  return mat;
}

/**
 * Node-safe guard: skip network fetches and gzip streaming outside capable browser runtimes.
 */
export function canLoadBakedCars(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof fetch !== 'undefined' &&
    typeof DecompressionStream !== 'undefined' &&
    typeof atob !== 'undefined'
  );
}

/**
 * Returns a previously decoded `BakedCarData` synchronously, or `undefined` if not loaded yet.
 */
export function getCachedBakedCar(id: BakedCarId): BakedCarData | undefined {
  return bakedCache.get(id);
}

/**
 * Adjust baked car emissive lighting intensity & night headlight coronas (zero allocations).
 * Blue hour & golden hour are also tracked continuously in-shader via live sun elevation.
 */
export function setBakedCarLighting(isNight: boolean, isSnowing: boolean): void {
  carLightUniforms.uNight.value = isNight ? 1.0 : 0.0;
  carLightUniforms.uSnow.value = isSnowing ? 1.0 : 0.0;
  if (sharedMats) {
    sharedMats.brakeHaloMat.opacity = isNight ? 0.92 : isSnowing ? 0.78 : 0.64;
    sharedMats.headlightCoronaMat.opacity = isNight ? 0.92 : isSnowing ? 0.34 : 0.0;
    sharedMats.headlightBeamMat.opacity = isNight ? 0.48 : isSnowing ? 0.14 : 0.0;
  }
}

function base64ToUint8Array(b64: string): Uint8Array {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

type IntArrayCtor =
  | Uint16ArrayConstructor
  | Int16ArrayConstructor
  | Uint8ArrayConstructor
  | Int8ArrayConstructor;

/**
 * Planar zigzag-delta decoder matching `boris-bikes/src/models/_car.js` `unpack()`.
 */
function readPlanarZigzag<T extends Uint16Array | Int16Array | Uint8Array | Int8Array>(
  bin: Uint8Array,
  at: number,
  stride: number,
  count: number,
  ArrayCtor: { new (length: number): T },
): T {
  const out = new ArrayCtor(count * stride);
  const hi = at + count * stride;
  for (let c = 0; c < stride; c++) {
    let v = 0;
    for (let i = 0; i < count; i++) {
      const z = bin[at + c * count + i] | (bin[hi + c * count + i] << 8);
      v = (v + (z & 1 ? ~(z >> 1) : z >> 1)) & 65535;
      out[i * stride + c] = v;
    }
  }
  return out;
}

function unpackPartGeometry(bin: Uint8Array, meta: BakedCarPartMeta): THREE.BufferGeometry {
  if (!meta.at || !meta.min || !meta.max) {
    throw new Error(`Baked car part "${meta.tag}" is missing buffer offsets or bounds`);
  }
  const n = meta.n;
  const q = readPlanarZigzag<Uint16Array>(
    bin,
    meta.at[0],
    3,
    n,
    Uint16Array as IntArrayCtor as { new (length: number): Uint16Array },
  );
  const N = readPlanarZigzag<Int16Array>(
    bin,
    meta.at[1],
    3,
    n,
    Int16Array as IntArrayCtor as { new (length: number): Int16Array },
  );
  const c = readPlanarZigzag<Uint8Array>(
    bin,
    meta.at[2],
    3,
    n,
    Uint8Array as IntArrayCtor as { new (length: number): Uint8Array },
  );
  const gapAttr = meta.gap
    ? readPlanarZigzag<Int8Array>(
        bin,
        meta.at[3],
        2,
        n,
        Int8Array as IntArrayCtor as { new (length: number): Int8Array },
      )
    : null;
  const idx = readPlanarZigzag<Uint16Array>(
    bin,
    meta.at[meta.gap ? 4 : 3],
    3,
    meta.t,
    Uint16Array as IntArrayCtor as { new (length: number): Uint16Array },
  );

  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);

  const min = meta.min;
  const span0 = meta.max[0] - min[0];
  const span1 = meta.max[1] - min[1];
  const span2 = meta.max[2] - min[2];

  const isRubber = meta.tag === 'root|rubber';
  const isWheelRim = meta.tag === 'front|metal' || meta.tag === 'back|metal';

  for (let i = 0; i < n; i++) {
    const k = i * 3;
    positions[k] = min[0] + (q[k] / 65535) * span0;
    positions[k + 1] = min[1] + (q[k + 1] / 65535) * span1;
    positions[k + 2] = min[2] + (q[k + 2] / 65535) * span2;

    normals[k] = N[k] / 4095;
    normals[k + 1] = N[k + 1] / 4095;
    normals[k + 2] = N[k + 2] / 4095;

    const r = c[k] / 255;
    const g = c[k + 1] / 255;
    const b = c[k + 2] / 255;
    let lr = r * r;
    let lg = g * g;
    let lb = b * b;

    if (isRubber) {
      // Lift ultra-dark vulcanized rubber slightly so tyre sidewalls & tread geometry read cleanly
      lr = Math.min(1, lr * 1.55 + 0.013);
      lg = Math.min(1, lg * 1.55 + 0.0135);
      lb = Math.min(1, lb * 1.55 + 0.0145);
    } else if (isWheelRim) {
      // Crisp machined-alloy spoke highlight lift while keeping dark inner wheel barrels recessed
      const lum = 0.299 * lr + 0.587 * lg + 0.114 * lb;
      const t = Math.max(0, Math.min(1, (lum - 0.04) / 0.24));
      const lift = 1.05 + t * 0.45;
      lr = Math.min(0.95, lr * lift);
      lg = Math.min(0.95, lg * lift);
      lb = Math.min(0.95, lb * lift);
    }

    colors[k] = lr;
    colors[k + 1] = lg;
    colors[k + 2] = lb;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (gapAttr) {
    geo.setAttribute('aGap', new THREE.BufferAttribute(gapAttr, 2, true));
  } else if (meta.tag.endsWith('|car')) {
    const fallbackGap = new Int8Array(n * 2);
    fallbackGap.fill(127);
    geo.setAttribute('aGap', new THREE.BufferAttribute(fallbackGap, 2, true));
  }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Decode a `.car.json` payload `{ z: base64(gzip([uint32 headerLen][JSON header][binary])) }`.
 */
async function decodeCarPayload(id: BakedCarId, zBase64: string): Promise<BakedCarData> {
  const rawBytes = base64ToUint8Array(zBase64);
  let buf: ArrayBuffer;
  if (rawBytes.length >= 2 && rawBytes[0] === 31 && rawBytes[1] === 139) {
    const blob = new Blob([rawBytes.slice().buffer]);
    buf = await new Response(
      blob.stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
  } else {
    buf = rawBytes.slice().buffer;
  }

  const headerLen = new DataView(buf).getUint32(0, true);
  const headerText = new TextDecoder().decode(new Uint8Array(buf, 4, headerLen));
  const header = JSON.parse(headerText) as BakedCarHeader;
  const bin = new Uint8Array(buf, 4 + headerLen);

  const parts = new Map<string, THREE.BufferGeometry>();
  const uniqueGeos: THREE.BufferGeometry[] = [];

  for (const meta of header.parts) {
    if (meta.same) continue;
    const geo = unpackPartGeometry(bin, meta);
    parts.set(meta.tag, geo);
    uniqueGeos.push(geo);
  }

  for (const meta of header.parts) {
    if (!meta.same) continue;
    const shared = parts.get(meta.same);
    if (shared) {
      parts.set(meta.tag, shared);
    }
  }

  const carMeta = header.parts.find((p) => p.tag === 'root|car');
  const rubberMeta = header.parts.find((p) => p.tag === 'root|rubber');
  const brakeMeta = header.parts.find((p) => p.tag === 'brake|signal');
  const signalMeta = header.parts.find((p) => p.tag === 'root|signal');
  const glowMeta = header.parts.find((p) => p.tag === 'root|glow');
  const bodyMaxY = carMeta?.max ? carMeta.max[1] : 1.45;
  const rubberMinY = rubberMeta?.min ? rubberMeta.min[1] : 0.011;
  const brakeBounds =
    brakeMeta?.min && brakeMeta?.max
      ? { min: brakeMeta.min, max: brakeMeta.max }
      : null;
  let headlightPos: [number, number, number] | null = null;
  const hlSrc = signalMeta?.min && signalMeta?.max ? signalMeta : glowMeta;
  if (hlSrc?.min && hlSrc?.max) {
    const absX = Math.max(0.48, Math.min(header.info.W * 0.8, hlSrc.max[0] - 0.14));
    const y = (hlSrc.min[1] + hlSrc.max[1]) * 0.5;
    const z = hlSrc.min[2];
    headlightPos = [absX, y, z];
  }
  const rearPlate = header.info.plates.find((pl) => pl[2] > 0) ?? null;

  return {
    id,
    info: header.info,
    parts,
    uniqueGeos,
    bodyMaxY,
    rubberMinY,
    brakeBounds,
    headlightPos,
    rearPlate,
  };
}

/**
 * Fetch, decompress, decode, and cache a baked `.car.json` asset once per `BakedCarId`.
 * Returns `null` cleanly in Node or on network/decode failure.
 */
export function loadBakedCar(id: BakedCarId): Promise<BakedCarData | null> {
  const cached = bakedCache.get(id);
  if (cached) return Promise.resolve(cached);
  if (!canLoadBakedCars()) return Promise.resolve(null);

  const existing = inflightLoads.get(id);
  if (existing) return existing;

  const task = fetch(`./data/vendor/cars/${id}.car.json`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading baked car ${id}`);
      }
      const json = (await res.json()) as { z?: string };
      if (!json?.z) {
        throw new Error(`Invalid baked car payload for ${id}`);
      }
      const data = await decodeCarPayload(id, json.z);
      bakedCache.set(id, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflightLoads.delete(id);
    });

  inflightLoads.set(id, task);
  return task;
}

/**
 * Preload a list of baked car models in parallel. Safe to call in Node (resolves to empty map).
 */
export async function preloadBakedCars(
  ids: readonly BakedCarId[] = BAKED_CAR_IDS,
): Promise<Map<BakedCarId, BakedCarData>> {
  const out = new Map<BakedCarId, BakedCarData>();
  if (!canLoadBakedCars()) return out;
  await Promise.all(
    ids.map(async (id) => {
      const data = await loadBakedCar(id);
      if (data) out.set(id, data);
    }),
  );
  return out;
}

function getSlotMaterial(
  mats: SharedBakedMaterials,
  slot: string,
  paintHex: number,
  isWheelJoint = false,
): THREE.Material {
  if (isWheelJoint && slot === 'metal') {
    return mats.alloyRim;
  }
  switch (slot) {
    case 'car':
      return getPaintMaterial(paintHex);
    case 'glass':
      return mats.glass;
    case 'clear':
      return mats.clear;
    case 'chrome':
      return mats.chrome;
    case 'metal':
      return mats.metal;
    case 'rubber':
      return mats.rubber;
    case 'cloth':
      return mats.cloth;
    case 'paint':
      return mats.paint;
    case 'glow':
      return mats.glow;
    case 'signal':
      return mats.signal;
    case 'matte':
    default:
      return mats.matte;
  }
}

/**
 * Build a Three.js visual rig from decoded `BakedCarData`, dressed with clearcoat metallic paint,
 * `aGap` panel seams, Fresnel reflective tinted glass (with crystal-clear headlight lenses),
 * vulcanized tyres, machined alloy rims, twilight-adaptive headlights/taillights, and toggleable
 * crimson reactive brake lights + glow halos.
 */
export function buildBakedVehicleVisual(
  baked: BakedCarData,
  paintHex: number,
): BakedVehicleVisual {
  const mats = getSharedMaterials();
  const root = new THREE.Group();
  root.name = `baked-${baked.id}`;

  // Ground tyre flat-spot directly onto road surface Y = 0 (Y_OFF_ROAD = 0.08 in world)
  const groundOffsetY = -Math.max(0, Math.min(0.025, baked.rubberMinY));
  root.position.y = groundOffsetY;

  let frontWheel: THREE.Group | null = null;
  let backWheel: THREE.Group | null = null;
  let brakeGroup: THREE.Group | null = null;

  for (const [tag, geo] of baked.parts.entries()) {
    const sep = tag.indexOf('|');
    const joint = sep >= 0 ? tag.slice(0, sep) : 'root';
    const slot = sep >= 0 ? tag.slice(sep + 1) : tag;

    if (joint === 'brake') {
      if (!brakeGroup) {
        brakeGroup = new THREE.Group();
        brakeGroup.name = 'baked-brake-lights';
        brakeGroup.visible = false;
        root.add(brakeGroup);
      }
      const mesh = new THREE.Mesh(geo, mats.brake);
      mesh.renderOrder = 2;
      brakeGroup.add(mesh);
      continue;
    }

    if (joint === 'front' || joint === 'back') {
      const mat = getSlotMaterial(mats, slot, paintHex, true);
      const wheelGroup = new THREE.Group();
      wheelGroup.name = joint === 'front' ? 'baked-front-wheel' : 'baked-back-wheel';
      wheelGroup.position.set(
        0,
        baked.info.r,
        joint === 'front' ? baked.info.axles[0] : baked.info.axles[1],
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      wheelGroup.add(mesh);
      root.add(wheelGroup);
      if (joint === 'front') frontWheel = wheelGroup;
      else backWheel = wheelGroup;
      continue;
    }

    const mat = getSlotMaterial(mats, slot, paintHex, false);
    const mesh = new THREE.Mesh(geo, mat);
    if (slot === 'car') {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    } else if (slot === 'matte' || slot === 'metal' || slot === 'rubber') {
      mesh.receiveShadow = true;
    } else if (slot === 'clear') {
      mesh.renderOrder = 1;
    }
    root.add(mesh);
  }

  // Add subtle additive crimson glow halos on left & right brake lamp clusters (0 DC when not braking)
  if (brakeGroup && baked.brakeBounds && mats.brakeHaloTex) {
    const { min, max } = baked.brakeBounds;
    const lampX = Math.max(0.45, Math.min(baked.info.W * 0.82, max[0] - 0.14));
    const lampY = min[1] + (max[1] - min[1]) * 0.28;
    const lampZ = max[2] + 0.028;
    for (const side of [-1, 1] as const) {
      const halo = new THREE.Mesh(mats.brakeHaloGeo, mats.brakeHaloMat);
      halo.position.set(side * lampX, lampY, lampZ);
      halo.renderOrder = 3;
      brakeGroup.add(halo);
    }
  }

  // Night headlight coronas + soft warm forward asphalt wash (enabled only on moving vehicles!)
  let nightLightsGroup: THREE.Group | null = null;
  if (baked.headlightPos && mats.headlightCoronaTex && mats.headlightBeamTex) {
    nightLightsGroup = new THREE.Group();
    nightLightsGroup.name = 'baked-night-headlights';
    nightLightsGroup.visible = false;
    const [hlX, hlY, hlZ] = baked.headlightPos;
    for (const side of [-1, 1] as const) {
      const corona = new THREE.Mesh(mats.headlightCoronaGeo, mats.headlightCoronaMat);
      corona.position.set(side * hlX, hlY, hlZ - 0.045);
      corona.rotation.y = Math.PI;
      corona.renderOrder = 3;
      nightLightsGroup.add(corona);
    }
    const beam = new THREE.Mesh(mats.headlightBeamGeo, mats.headlightBeamMat);
    beam.position.set(0, 0.024 - groundOffsetY, -baked.info.L * 0.5 - 2.65);
    beam.renderOrder = 1;
    nightLightsGroup.add(beam);
    root.add(nightLightsGroup);
  }

  return {
    root,
    frontWheel,
    backWheel,
    brakeGroup,
    nightLightsGroup,
    wheelRadius: baked.info.r,
    halfW: baked.info.W,
    halfL: baked.info.L * 0.5,
    bodyMaxY: baked.bodyMaxY + groundOffsetY,
    groundOffsetY,
    rearPlate: baked.rearPlate,
  };
}

/**
 * Dispose all cached baked car geometries and shared materials.
 */
export function disposeBakedCarCaches(): void {
  for (const data of bakedCache.values()) {
    for (const geo of data.uniqueGeos) {
      geo.dispose();
    }
  }
  bakedCache.clear();
  inflightLoads.clear();

  if (sharedMats) {
    sharedMats.matte.dispose();
    sharedMats.rubber.dispose();
    sharedMats.cloth.dispose();
    sharedMats.paint.dispose();
    sharedMats.metal.dispose();
    sharedMats.alloyRim.dispose();
    sharedMats.chrome.dispose();
    sharedMats.glass.dispose();
    sharedMats.clear.dispose();
    sharedMats.glow.dispose();
    sharedMats.signal.dispose();
    sharedMats.brake.dispose();
    sharedMats.brakeHaloMat.dispose();
    sharedMats.brakeHaloGeo.dispose();
    sharedMats.brakeHaloTex?.dispose();
    sharedMats.headlightCoronaMat.dispose();
    sharedMats.headlightCoronaGeo.dispose();
    sharedMats.headlightCoronaTex?.dispose();
    sharedMats.headlightBeamMat.dispose();
    sharedMats.headlightBeamGeo.dispose();
    sharedMats.headlightBeamTex?.dispose();
    for (const p of sharedMats.paints.values()) {
      p.dispose();
    }
    sharedMats.paints.clear();
    sharedMats = null;
  }
}
