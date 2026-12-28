/**
 * Photorealistic Montreal sky, atmosphere, IBL (2K Poly Haven CC0 HDRIs), and shadow rig.
 *
 * Photographed sky-dome blending, Mie forward-scatter horizon haze (`hazeAt`), and light-space
 * shadow texel-snapping adapted from boris-bikes (`src/sky.js`, `src/light/chunks.js`, MIT License,
 * Copyright (c) 2026 Boris Bikes contributors).
 *
 * Sky dome photographs & 2K Pure Sky HDRIs from Poly Haven (CC0 1.0 Public Domain):
 * - Kloofendal 48d Partly Cloudy (Pure Sky) by Greg Zaal & Jarod Guest
 * - Evening Road 01 (Pure Sky) by Jarod Guest & Sergej Majboroda
 * - Kloppenheim 07 (Pure Sky) by Greg Zaal & Jarod Guest
 * - Overcast Soil (Pure Sky) by Jarod Guest & Sergej Majboroda
 */
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { MontrealWeather } from '../../types/montreal';
import type { WorldMood, WorldSeason } from '../types';

export type PrecipKind = 'none' | 'snow' | 'rain';

export interface AtmosphereMoodPayload {
  isNight: boolean;
  isGolden: boolean;
  isBlueHour: boolean;
  snowFactor: number;
  isRain: boolean;
  season: WorldSeason;
}

export interface AtmosphereBloomSettings {
  threshold: number;
  strength: number;
  radius: number;
}

export interface AtmosphereSystemOptions {
  scene: THREE.Scene;
  renderer?: THREE.WebGLRenderer;
  waterMat?: THREE.MeshStandardMaterial;
  isMobile?: boolean;
  onMaterialsMood?: (opts: AtmosphereMoodPayload) => void;
  onGroundColors?: (snowFactor: number, isNight: boolean, season: WorldSeason) => void;
}

export interface AtmosphereStepResult {
  precipKind: PrecipKind;
  isSnowing: boolean;
  snowFactor: number;
  twilight: number;
  isNight: boolean;
  isGolden: boolean;
  isBlueHour: boolean;
  isRain: boolean;
  season: WorldSeason;
  driftPhaseEn: string;
  driftPhaseFr: string;
  effectiveWeatherEn: string;
  effectiveWeatherFr: string;
  shadowDirty: boolean;
}

type EffectiveAtmosphere = 'day' | 'golden' | 'blue-hour' | 'snow' | 'rain' | 'night';
type HdriMoodKey = 'day' | 'golden' | 'night' | 'overcast';
type SkyPhotoKey = 'noon' | 'golden' | 'night' | 'rain';

const HDRI_URLS: Readonly<Record<HdriMoodKey, string>> = {
  day: './textures/hdri/montreal_day_2k.hdr',
  golden: './textures/hdri/montreal_golden_2k.hdr',
  night: './textures/hdri/montreal_night_2k.hdr',
  overcast: './textures/hdri/montreal_overcast_2k.hdr',
};

const SKY_PHOTO_URLS: Readonly<Record<SkyPhotoKey, string>> = {
  noon: './data/boris/sky/sky-noon.webp',
  golden: './data/boris/sky/sky-golden.webp',
  night: './data/boris/sky/sky-night.webp',
  rain: './data/boris/sky/sky-rain.webp',
};

// Matches boris-bikes/src/sky.js equirectangular upper-hemisphere seam pad (16 / 4096)
const SKY_PHOTO_PAD = 16 / 4096;

const SKY_VERTEX_SHADER = `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = position;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_VISIBLE = `
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 bottomColor;
  uniform vec3 fogColor;
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform vec3 cloudColor;
  uniform float cloudOpacity;
  uniform float starVisibility;
  uniform float uTime;
  uniform sampler2D uPhotoTex;
  uniform float uPhotoMix;
  uniform float uPhotoTurn;
  uniform vec3 uPhotoGain;
  uniform float uOvercast;
  uniform float uNightFactor;
  varying vec3 vWorldPos;

  float skyHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float skyNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x),
      mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float skyFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * skyNoise(p);
      p = rot * p * 2.03;
      a *= 0.5;
    }
    return v;
  }

  // Atmospheric Mie forward-scatter haze at the horizon (adapted from boris-bikes/src/light/chunks.js)
  vec3 hazeAt(vec3 dir, vec3 base, vec3 sd, vec3 glowCol, float glowStrength) {
    float s = max(dot(dir, sd), 0.0);
    return base + glowCol * (pow(s, 5.0) * 0.24 + pow(s, 36.0) * 0.42) * glowStrength * smoothstep(-0.3, 0.12, dir.y);
  }

  // Photographed upper-hemisphere sky dome with gentle wind sway & dither (adapted from boris-bikes/src/sky.js)
  vec3 sampleSkyPhoto(vec3 dir, float sunDot) {
    vec3 v = normalize(dir + vec3(0.8, 0.0, 0.6) * 0.055 * sin(uTime * 0.008) * (max(dir.y, 0.0) + 0.04) * (1.0 - smoothstep(0.82, 0.985, sunDot)));
    float u = fract((atan(v.x, -v.z) - uPhotoTurn) / 6.2831853 + 0.5) * ${(1 - 2 * SKY_PHOTO_PAD).toFixed(7)} + ${SKY_PHOTO_PAD.toFixed(7)};
    float vCoord = clamp(1.0 - asin(clamp(v.y, 0.0, 1.0)) / 1.5707963, 0.0005, 0.9995);
    vec3 raw = texture2D(uPhotoTex, vec2(u, vCoord)).rgb;
    float dither = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    vec3 p = max(raw + dither, vec3(0.0));
    // Decode sRGB-compressed photo to linear HDR radiance
    p = p * p * 1.38 * uPhotoGain;
    float lum = dot(p, vec3(0.2126, 0.7152, 0.0722));
    float up = 1.0 - uNightFactor;
    float lowSun = 1.0 - smoothstep(0.14, 0.52, max(sunDir.y, 0.0));
    // Recover sunlit cloud highlight dynamic range held back by 8-bit WebP
    p *= mix(1.0, 1.04 + 0.62 * (1.0 - 0.35 * lowSun) * smoothstep(0.34, 1.08, lum) * (1.0 - uOvercast), up);
    // Flatten overcast dome gently while preserving luminous cloud ceiling
    p = mix(p, uPhotoGain * 0.94, uOvercast * 0.28 * up);
    return p;
  }

  void main() {
    vec3 dir = normalize(vWorldPos);
    float h = dir.y;
    vec3 sd = normalize(sunDir);
    float sunDot = max(dot(dir, sd), 0.0);

    // 1. Instant procedural sky gradient + fBm clouds (visible immediately before WebP arrives)
    vec3 drawn = h >= 0.0
      ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.52))
      : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));

    if (sd.y > -0.15) {
      float haloVis = smoothstep(-0.15, 0.12, sd.y) * (1.0 - uOvercast * 0.85);
      drawn += sunColor * pow(sunDot, 12.0) * 0.24 * haloVis;
      drawn += sunColor * pow(sunDot, 96.0) * 0.52 * haloVis;
      drawn += sunColor * smoothstep(0.9988, 0.9996, sunDot) * 1.65 * haloVis;
    }

    if (h > 0.015 && cloudOpacity > 0.01 && uPhotoMix < 0.99) {
      vec2 cuv = dir.xz / (h + 0.18) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
      float c1 = skyFbm(cuv);
      float c2 = skyFbm(cuv * 2.15 + vec2(4.2, -2.7));
      float dens = smoothstep(0.46, 0.78, c1 * 0.7 + c2 * 0.3);
      float rim = pow(sunDot, 3.0) * 0.45 + smoothstep(0.42, 0.76, c2) * 0.22;
      vec3 litCloud = mix(cloudColor * 0.78, cloudColor * 1.16 + sunColor * 0.24, clamp(rim + 0.3, 0.0, 1.0));
      float fade = smoothstep(0.015, 0.16, h) * (1.0 - smoothstep(0.86, 1.0, h) * 0.15);
      drawn = mix(drawn, litCloud, dens * cloudOpacity * fade);
    }

    vec3 col = drawn;

    // 2. Blend photographed Poly Haven sky dome when loaded
    if (uPhotoMix > 0.001 && h > -0.02) {
      vec3 photo = sampleSkyPhoto(dir, sunDot);
      // Add subtle solar disc & corona over clear/golden skies
      if (sd.y > -0.08) {
        float clearSun = smoothstep(-0.08, 0.12, sd.y) * (1.0 - uOvercast * 0.92) * (1.0 - uNightFactor * 0.85);
        float q = length(dir - sd);
        photo += sunColor * clearSun * (
          smoothstep(0.011, 0.007, q) * 2.4 +
          exp(-q * 48.0) * 0.75 +
          exp(-q * 11.0) * 0.22
        );
      }
      col = mix(col, photo, uPhotoMix * smoothstep(-0.02, 0.04, h));
    }

    // 3. Pinpoint twinkling stars at blue hour & night (masked behind bright clouds)
    if (h > 0.08 && starVisibility > 0.01) {
      vec2 suv = dir.xz / (h + 0.08) * 215.0;
      vec2 cell = floor(suv);
      vec2 f = fract(suv) - 0.5;
      float st = skyHash(cell);
      if (st > 0.9948) {
        float starDot = smoothstep(0.32, 0.04, length(f));
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.6 + st * 900.0);
        float skyLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float cloudMask = 1.0 - smoothstep(0.06, 0.22, skyLum);
        float alpha = smoothstep(0.08, 0.36, h) * starVisibility * twinkle * starDot * mix(1.0, cloudMask, uPhotoMix * 0.82);
        col += vec3(0.95, 0.97, 1.0) * alpha * 1.15;
      }
    }

    // 4. Seamless horizon haze fusion with scene FogExp2 + forward sun scatter
    float glowStrength = (1.0 - uOvercast * 0.85) * (1.0 - uNightFactor * 0.75);
    vec3 horizonHaze = hazeAt(dir, fogColor, sd, sunColor, glowStrength);
    float hazeCurve = mix(18.5, 11.5, max(uOvercast, uNightFactor * 0.4));
    if (h >= 0.0) {
      col = mix(col, horizonHaze, exp(-h * hazeCurve));
    } else {
      col = mix(horizonHaze, bottomColor, clamp(-h * 4.5, 0.0, 1.0));
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Isolated linear HDR sky shader for instant procedural PMREM baking (omits tonemapping
 * & colorspace chunks so PMREM prefilters true linear radiance before 2K HDRI arrives).
 */
const SKY_FRAGMENT_ENV = `
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 bottomColor;
  varying vec3 vWorldPos;
  void main() {
    float h = normalize(vWorldPos).y;
    vec3 col = h >= 0.0
      ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.56))
      : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function createDummySkyTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([128, 160, 210, 255]), 1, 1);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSoftParticleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(245,250,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function createRainStreakTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 32, 64);
  const grad = ctx.createLinearGradient(16, 2, 18, 62);
  grad.addColorStop(0, 'rgba(220,235,250,0)');
  grad.addColorStop(0.35, 'rgba(230,242,255,0.75)');
  grad.addColorStop(0.8, 'rgba(240,248,255,0.92)');
  grad.addColorStop(1, 'rgba(220,235,250,0)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(14.5, 4);
  ctx.lineTo(17.5, 60);
  ctx.stroke();
  return new THREE.CanvasTexture(canvas);
}

function maxColorDelta(a: THREE.Color, b: THREE.Color): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

function effectiveToHdriKey(effective: EffectiveAtmosphere): HdriMoodKey {
  if (effective === 'golden') return 'golden';
  if (effective === 'blue-hour' || effective === 'night') return 'night';
  if (effective === 'rain' || effective === 'snow') return 'overcast';
  return 'day';
}

function effectiveToSkyPhotoKey(effective: EffectiveAtmosphere): SkyPhotoKey {
  if (effective === 'golden') return 'golden';
  if (effective === 'blue-hour' || effective === 'night') return 'night';
  if (effective === 'rain' || effective === 'snow') return 'rain';
  return 'noon';
}

export class AtmosphereSystem {
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer | null;
  private readonly waterMat: THREE.MeshStandardMaterial | null;
  private readonly onMaterialsMood?: (opts: AtmosphereMoodPayload) => void;
  private readonly onGroundColors?: (snowFactor: number, isNight: boolean, season: WorldSeason) => void;

  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyDome: THREE.Mesh;
  private readonly fog: THREE.FogExp2;

  // Isolated linear PMREM procedural sky environment + mood-matched 2K Poly Haven CC0 HDRIs
  private pmrem: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene | null = null;
  private envSkyGeo: THREE.SphereGeometry | null = null;
  private envSkyMat: THREE.ShaderMaterial | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly hdriCache = new Map<HdriMoodKey, THREE.WebGLRenderTarget>();
  private readonly hdriLoading = new Set<HdriMoodKey>();
  private activeHdriKey: HdriMoodKey = 'day';
  private readonly lastEnvTop = new THREE.Color(-1, -1, -1);
  private readonly lastEnvHorizon = new THREE.Color(-1, -1, -1);
  private readonly lastEnvBottom = new THREE.Color(-1, -1, -1);
  private lastEnvBakeAt = -Infinity;
  private currentEnvIntensity = 0.92;
  private _season: WorldSeason = 'autumn';

  // Photographed sky domes (boris-bikes Poly Haven CC0 WebPs) with smooth crossfade
  private readonly dummySkyTex: THREE.DataTexture;
  private readonly skyPhotoCache = new Map<SkyPhotoKey, THREE.Texture>();
  private readonly skyPhotoLoading = new Set<SkyPhotoKey>();
  private activeSkyPhotoKey: SkyPhotoKey = 'noon';
  private skyPhotoFade = 0;
  private skyPhotoReady = false;

  // Instanced fluffy Montreal clouds (kept hidden when photographed sky dome is active)
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly cloudMat: THREE.MeshStandardMaterial;
  private readonly cloudBaseColor = new THREE.Color(0xffffff);

  // Soft-round 3D snow & sleek angled rain-streak particles with drawRange quality scaling
  private readonly precipPoints: THREE.Points;
  private readonly precipMat: THREE.PointsMaterial;
  private readonly precipTexture: THREE.CanvasTexture | null;
  private readonly rainStreakTexture: THREE.CanvasTexture | null;
  private readonly precipPositions: Float32Array;
  private readonly maxPrecipCount: number;
  private activePrecipCount: number;
  private _precipKind: PrecipKind = 'none';

  // Mood & Montreal gentle 420s (7-minute) weather drift state
  private _mood: WorldMood = 'drift';
  private driftClockSec = 0;
  private lastAppliedDriftBucket = -1;
  private _driftPhaseEn = 'Sunny';
  private _driftPhaseFr = 'Soleil';
  private _effectiveWeatherEn = 'Sunny';
  private _effectiveWeatherFr = 'Soleil';

  // Smooth ~10-12s atmosphere crossfade state (filmic PBR & LOD2 facade contrast)
  private readonly atmoTarget = {
    top: new THREE.Color(0x1e60b8),
    horizon: new THREE.Color(0xcce2f5),
    bottom: new THREE.Color(0xc0d2e0),
    fog: new THREE.Color(0xcce0f2),
    fogDensity: 0.00020,
    sun: new THREE.Color(0xfff3de),
    sunIntensity: 2.55,
    hemiSky: new THREE.Color(0xc4dfff),
    hemiGround: new THREE.Color(0x586058),
    hemiIntensity: 0.56,
    water: new THREE.Color(0x31668f),
    waterRoughness: 0.09,
    cloudTint: new THREE.Color(0xffffff),
    cloudOpacity: 0.52,
    sunDir: new THREE.Vector3(0.55, 0.62, 0.45).normalize(),
    starVisibility: 0.0,
    envIntensity: 0.95,
    photoGain: new THREE.Vector3(0.96, 1.06, 1.20),
    overcast: 0.0,
    nightFactor: 0.0,
    bloomThreshold: 1.12,
    bloomStrength: 0.15,
    bloomRadius: 0.36,
    snowFactor: 0,
    twilight: 0,
    isNight: false,
    isGolden: false,
    isBlueHour: false,
    isRain: false,
  };

  private readonly currentBloom: AtmosphereBloomSettings = {
    threshold: 1.12,
    strength: 0.15,
    radius: 0.36,
  };

  private _effectiveAtmosphere: EffectiveAtmosphere = 'day';

  private _snowFactor = 0;
  private _twilight = 0;
  private lastAppliedSnowFactor = -1;
  private lastAppliedNight = false;
  private lastAppliedGolden = false;
  private lastAppliedBlueHour = false;
  private lastAppliedRain = false;
  private lastAppliedSeason: WorldSeason = 'autumn';

  // Shadow texel-snapping tracking (light-space orthonormal basis, zero per-frame allocations)
  private shadowFrustumHalf: number;
  private shadowMapSize: number;
  private lastSunSnapR = NaN;
  private lastSunSnapU = NaN;
  private lastSunSnapKey = '';
  private pendingSnapR = NaN;
  private pendingSnapU = NaN;
  private pendingSunKey = '';
  private readonly _sunLightDir = new THREE.Vector3(0.55, 0.62, 0.45).normalize();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _lightRight = new THREE.Vector3();
  private readonly _lightUp = new THREE.Vector3();
  private readonly _snapCenter = new THREE.Vector3();

  private disposed = false;

  constructor(opts: AtmosphereSystemOptions) {
    this.scene = opts.scene;
    this.renderer = opts.renderer ?? null;
    this.waterMat = opts.waterMat ?? null;
    this.onMaterialsMood = opts.onMaterialsMood;
    this.onGroundColors = opts.onGroundColors;
    const isMobile = opts.isMobile ?? false;

    this.dummySkyTex = createDummySkyTexture();

    // 1. Clean Sunlit Sky Dome with photographed sky crossfade & FogExp2 horizon fusion
    const topUniform = { value: new THREE.Color(0x1e60b8) };
    const horizonUniform = { value: new THREE.Color(0xcce2f5) };
    const bottomUniform = { value: new THREE.Color(0xc0d2e0) };

    this.fog = new THREE.FogExp2(0xcce0f2, 0.00020);
    this.scene.fog = this.fog;

    const initialSunDir = new THREE.Vector3(0.55, 0.62, 0.45).normalize();
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: topUniform,
        horizonColor: horizonUniform,
        bottomColor: bottomUniform,
        fogColor: { value: this.fog.color },
        sunDir: { value: initialSunDir.clone() },
        sunColor: { value: new THREE.Color(0xfff1d6) },
        cloudColor: { value: new THREE.Color(0xffffff) },
        cloudOpacity: { value: 0.52 },
        starVisibility: { value: 0.0 },
        uTime: { value: 0.0 },
        uPhotoTex: { value: this.dummySkyTex },
        uPhotoMix: { value: 0.0 },
        uPhotoTurn: { value: Math.atan2(initialSunDir.x, -initialSunDir.z) },
        uPhotoGain: { value: new THREE.Vector3(0.96, 1.06, 1.20) },
        uOvercast: { value: 0.0 },
        uNightFactor: { value: 0.0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_VISIBLE,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(3600, 32, 20), this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);

    // 2. Isolated Linear PMREM Procedural Sky EnvMap (shares exact THREE.Color uniform instances)
    if (this.renderer) {
      try {
        this.pmrem = new THREE.PMREMGenerator(this.renderer);
        this.pmrem.compileCubemapShader();
        this.pmrem.compileEquirectangularShader();
        this.envScene = new THREE.Scene();
        this.envSkyGeo = new THREE.SphereGeometry(10, 16, 12);
        this.envSkyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            topColor: topUniform,
            horizonColor: horizonUniform,
            bottomColor: bottomUniform,
          },
          vertexShader: SKY_VERTEX_SHADER,
          fragmentShader: SKY_FRAGMENT_ENV,
        });
        const envSkyMesh = new THREE.Mesh(this.envSkyGeo, this.envSkyMat);
        this.envScene.add(envSkyMesh);
        this.scene.environmentIntensity = this.currentEnvIntensity;
      } catch {
        this.disposeEnvPmrem();
      }
    }

    // Calibrate St. Lawrence water material for dielectric Fresnel PMREM reflections
    if (this.waterMat) {
      this.waterMat.roughness = 0.09;
      this.waterMat.metalness = 0.04;
      this.waterMat.envMapIntensity = 1.5;
    }

    // 3. Filmic Daylight Sun + Hemisphere Lighting + High-Res Crisp Shadow Rig
    this.hemiLight = new THREE.HemisphereLight(0xc4dfff, 0x586058, 0.56);
    this.scene.add(this.hemiLight);

    this.shadowMapSize = isMobile ? 1024 : 2048;
    this.shadowFrustumHalf = isMobile ? 84 : 78;
    this.sunLight = new THREE.DirectionalLight(0xfff3de, 2.55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = this.shadowMapSize;
    this.sunLight.shadow.mapSize.height = this.shadowMapSize;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    this.applyShadowFrustum(this.shadowFrustumHalf);
    this.sunLight.shadow.bias = -0.00022;
    this.sunLight.shadow.normalBias = 0.032;
    this.sunLight.shadow.radius = 1.85;
    this.scene.add(this.sunLight, this.sunLight.target);

    // 4. Instanced Fluffy Multi-Puff Clouds (64 instances, 1 draw call; hidden when sky photo active)
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const puffGeo = new THREE.IcosahedronGeometry(38, 1);
    puffGeo.scale(1.6, 0.36, 1.15);

    const cloudCount = 16;
    const puffsPerCloud = 4;
    this.cloudMesh = new THREE.InstancedMesh(puffGeo, this.cloudMat, cloudCount * puffsPerCloud);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.visible = false;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < cloudCount; i++) {
      const cx = ((i * 719) % 4800) - 2400;
      const cy = 520 + (i % 4) * 55;
      const cz = ((i * 521) % 4600) - 2300;
      for (let p = 0; p < puffsPerCloud; p++) {
        dummy.position.set(cx + (p - 1.5) * 34, cy + (p % 2) * 8, cz + ((p % 3) - 1) * 16);
        dummy.scale.setScalar(0.65 + ((i * 5 + p * 3) % 5) * 0.14);
        dummy.updateMatrix();
        this.cloudMesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.cloudMesh);

    // 5. Soft-Round 3D Snow / Rain Particles with setDrawRange quality scaling
    this.maxPrecipCount = isMobile ? 900 : 1500;
    this.activePrecipCount = this.maxPrecipCount;
    this.precipPositions = new Float32Array(this.maxPrecipCount * 3);
    for (let i = 0; i < this.maxPrecipCount; i++) {
      this.precipPositions[i * 3] = (Math.random() - 0.5) * 130;
      this.precipPositions[i * 3 + 1] = Math.random() * 58;
      this.precipPositions[i * 3 + 2] = (Math.random() - 0.5) * 130;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.precipPositions, 3));
    pGeo.setDrawRange(0, this.activePrecipCount);

    this.precipTexture = createSoftParticleTexture();
    this.rainStreakTexture = createRainStreakTexture();
    this.precipMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: this.precipTexture,
      size: 0.65,
      transparent: true,
      opacity: 0.9,
      alphaTest: 0.05,
      depthWrite: false,
    });
    this.precipPoints = new THREE.Points(pGeo, this.precipMat);
    this.precipPoints.visible = false;
    this.precipPoints.frustumCulled = false;
    this.scene.add(this.precipPoints);

    // Bake initial sunlit sky PMREM immediately so frame 1 has full specular IBL
    try {
      this.refreshSkyEnvMap(true, 0);
    } catch {
      this.disposeEnvPmrem();
    }

    // Progressively load initial daytime 2K HDRI + photographed sky dome
    this.ensureHdriLoaded('day');
    this.ensureSkyPhotoLoaded('noon');
  }

  get precipKind(): PrecipKind {
    return this._precipKind;
  }

  get snowFactor(): number {
    return this._snowFactor;
  }

  get twilight(): number {
    return this._twilight;
  }

  get isNight(): boolean {
    return this.atmoTarget.isNight;
  }

  get isGolden(): boolean {
    return this.atmoTarget.isGolden;
  }

  get isBlueHour(): boolean {
    return this.atmoTarget.isBlueHour;
  }

  get season(): WorldSeason {
    return this._season;
  }

  /** Normalized direction toward the active sun/moon light source (synced with sky dome & shadows). */
  get sunDirection(): THREE.Vector3 {
    return this._sunLightDir;
  }

  /** Smoothly interpolated UnrealBloomPass parameters for the active mood/drift phase. */
  getBloomSettings(): Readonly<AtmosphereBloomSettings> {
    return this.currentBloom;
  }

  setSeason(season: WorldSeason): void {
    if (this._season === season) return;
    this._season = season;
    this.lastAppliedSeason = 'autumn' === season ? 'summer' : 'autumn';
    if (season === 'winter' && this._mood !== 'snow' && this._mood !== 'night') {
      this.atmoTarget.snowFactor = Math.max(this.atmoTarget.snowFactor, 0.78);
    } else if (season !== 'winter' && this._mood !== 'snow' && this._mood !== 'live') {
      this.atmoTarget.snowFactor = 0;
    }
    this.onMaterialsMood?.({
      isNight: this.atmoTarget.isNight,
      isGolden: this.atmoTarget.isGolden,
      isBlueHour: this.atmoTarget.isBlueHour,
      snowFactor: this._snowFactor,
      isRain: this.atmoTarget.isRain,
      season: this._season,
    });
    this.onGroundColors?.(this._snowFactor, this.atmoTarget.isNight, this._season);
  }

  get isRain(): boolean {
    return this.atmoTarget.isRain;
  }

  get mood(): WorldMood {
    return this._mood;
  }

  /** Resolved effective atmosphere key (including active phase of 'drift' or 'live' mode). */
  get effectiveMood(): EffectiveAtmosphere {
    return this._effectiveAtmosphere;
  }

  get driftPhaseEn(): string {
    return this._driftPhaseEn;
  }

  get driftPhaseFr(): string {
    return this._driftPhaseFr;
  }

  get effectiveWeatherEn(): string {
    return this._effectiveWeatherEn;
  }

  get effectiveWeatherFr(): string {
    return this._effectiveWeatherFr;
  }

  setPrecipBudget(activeCount: number): void {
    const clamped = Math.max(0, Math.min(this.maxPrecipCount, Math.round(activeCount)));
    if (clamped !== this.activePrecipCount) {
      this.activePrecipCount = clamped;
      this.precipPoints.geometry.setDrawRange(0, clamped);
    }
  }

  setShadowEnabled(enabled: boolean): void {
    this.sunLight.castShadow = enabled;
  }

  setShadowMapSize(size: number): void {
    const clamped = Math.max(512, Math.min(4096, Math.round(size)));
    if (clamped === this.shadowMapSize) return;
    this.shadowMapSize = clamped;
    this.sunLight.shadow.mapSize.set(clamped, clamped);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    const shadowAny = this.sunLight.shadow as unknown as {
      mapPass?: THREE.WebGLRenderTarget | null;
    };
    if (shadowAny.mapPass) {
      shadowAny.mapPass.dispose();
      shadowAny.mapPass = null;
    }
    this.lastSunSnapR = NaN;
    this.lastSunSnapU = NaN;
  }

  setShadowFrustum(halfSize: number): void {
    if (Math.abs(halfSize - this.shadowFrustumHalf) < 1) return;
    this.shadowFrustumHalf = halfSize;
    this.applyShadowFrustum(halfSize);
  }

  /**
   * Commits the latest texel-snapped sun shadow transform in lockstep with `renderer.shadowMap.needsUpdate`
   * so directional shadows never slide between throttled shadow map refreshes.
   */
  syncShadowCamera(): void {
    if (Number.isNaN(this.pendingSnapR)) return;
    this.commitShadowTransform(this.pendingSnapR, this.pendingSnapU, this.pendingSunKey);
  }

  private commitShadowTransform(snapR: number, snapU: number, sunKey: string): void {
    this.lastSunSnapR = snapR;
    this.lastSunSnapU = snapU;
    this.lastSunSnapKey = sunKey;
    const sunDist = Math.max(240, this.shadowFrustumHalf * 2.4);
    this.sunLight.target.position.copy(this._snapCenter);
    this.sunLight.position.copy(this._snapCenter).addScaledVector(this._sunLightDir, sunDist);
    this.sunLight.target.updateMatrixWorld();
  }

  private applyShadowFrustum(d: number): void {
    const cam = this.sunLight.shadow.camera;
    cam.left = -d;
    cam.right = d;
    cam.top = d;
    cam.bottom = -d;
    cam.updateProjectionMatrix();
    // Keep contact shadows razor-sharp at street level; gently widen normalBias at high drone altitudes
    this.sunLight.shadow.normalBias = d > 170 ? 0.16 : d > 115 ? 0.065 : 0.035;
    this.sunLight.shadow.bias = d > 170 ? -0.00045 : -0.00025;
  }

  private ensureHdriLoaded(key: HdriMoodKey): void {
    if (this.disposed || !this.renderer || !this.pmrem) return;
    const cached = this.hdriCache.get(key);
    if (cached) {
      if (this.activeHdriKey === key) {
        this.scene.environment = cached.texture;
        this.scene.environmentIntensity = this.currentEnvIntensity;
      }
      return;
    }
    if (this.hdriLoading.has(key)) return;
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;

    const pmremRef = this.pmrem;
    this.hdriLoading.add(key);
    const rgbeLoader = new RGBELoader();
    // Decode as Float32 first so solar-disc radiance (> 65504 HalfFloat max) never overflows to Inf/NaN
    rgbeLoader.setDataType(THREE.FloatType);
    rgbeLoader.load(
      HDRI_URLS[key],
      (hdrTex) => {
        this.hdriLoading.delete(key);
        if (this.disposed || this.pmrem !== pmremRef) {
          hdrTex.dispose();
          return;
        }
        let clampedTex: THREE.DataTexture | null = null;
        try {
          const img = hdrTex.image as { data: Float32Array; width: number; height: number };
          const src = img.data;
          const halfData = new Uint16Array(src.length);
          const maxRadiance = 36.0;
          for (let i = 0; i < src.length; i++) {
            const v = src[i];
            const safe = Number.isFinite(v) ? (v < 0 ? 0 : v > maxRadiance ? maxRadiance : v) : 0;
            halfData[i] = THREE.DataUtils.toHalfFloat(safe);
          }
          clampedTex = new THREE.DataTexture(
            halfData,
            img.width,
            img.height,
            THREE.RGBAFormat,
            THREE.HalfFloatType,
          );
          clampedTex.mapping = THREE.EquirectangularReflectionMapping;
          clampedTex.colorSpace = THREE.LinearSRGBColorSpace;
          clampedTex.magFilter = THREE.LinearFilter;
          clampedTex.minFilter = THREE.LinearFilter;
          clampedTex.generateMipmaps = false;
          // Match RGBELoader's vertical orientation so sky hemisphere sits at +Y in PMREM
          clampedTex.flipY = true;
          clampedTex.needsUpdate = true;

          const rt = pmremRef.fromEquirectangular(clampedTex);
          clampedTex.dispose();
          hdrTex.dispose();
          this.hdriCache.get(key)?.dispose();
          this.hdriCache.set(key, rt);
          if (this.activeHdriKey === key) {
            this.scene.environment = rt.texture;
            this.scene.environmentIntensity = this.currentEnvIntensity;
          }
        } catch {
          clampedTex?.dispose();
          hdrTex.dispose();
        }
      },
      undefined,
      () => {
        this.hdriLoading.delete(key);
        // Keep procedural sky PMREM fallback silently if offline/blocked
      },
    );
  }

  private ensureSkyPhotoLoaded(key: SkyPhotoKey): void {
    if (this.disposed) return;
    const cached = this.skyPhotoCache.get(key);
    if (cached) {
      if (this.activeSkyPhotoKey === key) {
        if (this.skyMat.uniforms.uPhotoTex.value !== cached) {
          this.skyMat.uniforms.uPhotoTex.value = cached;
          this.skyPhotoFade = Math.min(this.skyPhotoFade, 0.35);
        }
        this.skyPhotoReady = true;
      }
      return;
    }
    if (this.skyPhotoLoading.has(key)) return;
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;

    this.skyPhotoLoading.add(key);
    void fetch(SKY_PHOTO_URLS[key])
      .then((res) => {
        if (!res.ok) throw new Error(`sky photo ${res.status}`);
        return res.blob();
      })
      .then(async (blob) => {
        let img: ImageBitmap | HTMLImageElement;
        if (typeof createImageBitmap === 'function') {
          try {
            img = await createImageBitmap(blob, {
              premultiplyAlpha: 'none',
              colorSpaceConversion: 'none',
            });
          } catch {
            img = await this.decodeBlobAsImage(blob);
          }
        } else {
          img = await this.decodeBlobAsImage(blob);
        }
        if (this.disposed) {
          if ('close' in img && typeof img.close === 'function') img.close();
          return;
        }
        const tex = new THREE.Texture(img);
        tex.flipY = false;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        this.renderer?.initTexture(tex);
        this.skyPhotoCache.set(key, tex);
        this.skyPhotoLoading.delete(key);
        if (this.activeSkyPhotoKey === key) {
          this.skyMat.uniforms.uPhotoTex.value = tex;
          this.skyPhotoFade = 0;
          this.skyPhotoReady = true;
        }
      })
      .catch(() => {
        this.skyPhotoLoading.delete(key);
      });
  }

  private decodeBlobAsImage(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  applyMood(mood: WorldMood, weather: MontrealWeather | null): void {
    this._mood = mood;
    this.lastAppliedDriftBucket = -1;

    if (mood === 'drift') {
      this.driftClockSec = 0;
      this.lastAppliedDriftBucket = 0;
      this.applyVisualAtmosphere('day', 'none', 0);
      this._driftPhaseEn = 'Sunny';
      this._driftPhaseFr = 'Soleil';
      this._effectiveWeatherEn = 'Sunny';
      this._effectiveWeatherFr = 'Soleil';
      return;
    }

    if (mood === 'live' && weather) {
      if (!weather.isDay) {
        const isSnow = weather.condition === 'snow' || weather.snowfallCm > 0.05;
        const isRain = weather.condition === 'rain' || weather.condition === 'freezing-rain';
        const snowAmt = isSnow ? 0.85 : weather.temperatureC <= 0 ? 0.55 : 0;
        this.applyVisualAtmosphere('night', isSnow ? 'snow' : isRain ? 'rain' : 'none', snowAmt);
        this._effectiveWeatherEn = isSnow ? 'Snowy Night' : isRain ? 'Rainy Night' : 'Clear Night';
        this._effectiveWeatherFr = isSnow ? 'Nuit enneigée' : isRain ? 'Nuit pluvieuse' : 'Nuit claire';
      } else if (weather.condition === 'snow' || weather.snowfallCm > 0.05) {
        this.applyVisualAtmosphere('snow', 'snow', 0.9);
        this._effectiveWeatherEn = 'Snow';
        this._effectiveWeatherFr = 'Neige';
      } else if (weather.condition === 'rain' || weather.condition === 'freezing-rain') {
        this.applyVisualAtmosphere('rain', 'rain', 0);
        this._effectiveWeatherEn = weather.condition === 'freezing-rain' ? 'Freezing Rain' : 'Rain';
        this._effectiveWeatherFr = weather.condition === 'freezing-rain' ? 'Pluie verglaçante' : 'Pluie';
      } else {
        this.applyVisualAtmosphere('day', 'none', weather.temperatureC <= 0 ? 0.45 : 0);
        if (weather.condition === 'fog') {
          this._effectiveWeatherEn = 'Fog';
          this._effectiveWeatherFr = 'Brouillard';
        } else if (weather.condition === 'cloudy') {
          this._effectiveWeatherEn = 'Cloudy';
          this._effectiveWeatherFr = 'Nuageux';
        } else {
          this._effectiveWeatherEn = 'Sunny';
          this._effectiveWeatherFr = 'Soleil';
        }
      }
      return;
    }

    if (mood === 'golden') {
      this.applyVisualAtmosphere('golden', 'none', this._season === 'winter' ? 0.78 : 0);
      this._effectiveWeatherEn = 'Golden Hour';
      this._effectiveWeatherFr = 'Heure dorée';
    } else if (mood === 'blue-hour') {
      this.applyVisualAtmosphere('blue-hour', 'none', this._season === 'winter' ? 0.82 : 0);
      this._effectiveWeatherEn = 'Blue Hour';
      this._effectiveWeatherFr = 'Heure bleue';
    } else if (mood === 'snow') {
      this.applyVisualAtmosphere('snow', 'snow', 0.92);
      this._effectiveWeatherEn = 'Snow Flurry';
      this._effectiveWeatherFr = 'Averse de neige';
    } else if (mood === 'rain') {
      this.applyVisualAtmosphere('rain', 'rain', 0);
      this._effectiveWeatherEn = 'Montreal Rain';
      this._effectiveWeatherFr = 'Pluie montréalaise';
    } else if (mood === 'night') {
      this.applyVisualAtmosphere('night', 'none', this._season === 'winter' ? 0.85 : 0.25);
      this._effectiveWeatherEn = 'Montreal Night';
      this._effectiveWeatherFr = 'Nuit montréalaise';
    } else {
      this.applyVisualAtmosphere('day', 'none', this._season === 'winter' ? 0.78 : 0);
      this._effectiveWeatherEn = 'Sunny';
      this._effectiveWeatherFr = 'Soleil';
    }
  }

  private applyVisualAtmosphere(
    effective: EffectiveAtmosphere,
    precip: PrecipKind,
    snowFactor: number,
  ): void {
    this._effectiveAtmosphere = effective;
    const isNight = effective === 'night';
    const isBlueHour = effective === 'blue-hour';
    const isGolden = effective === 'golden';
    const isRain = effective === 'rain' || precip === 'rain';

    this._precipKind = precip;
    this.precipPoints.visible = precip !== 'none' && this.activePrecipCount > 0;
    this.precipMat.map = precip === 'rain' ? (this.rainStreakTexture ?? this.precipTexture) : this.precipTexture;
    this.precipMat.needsUpdate = true;
    this.precipMat.color.setHex(precip === 'snow' ? 0xffffff : 0xd4e6f8);
    this.precipMat.size = precip === 'snow' ? 0.62 : 0.72;
    this.precipMat.opacity = precip === 'snow' ? 0.90 : 0.42;

    const t = this.atmoTarget;
    t.isNight = isNight;
    t.isGolden = isGolden;
    t.isBlueHour = isBlueHour;
    t.isRain = isRain;
    t.snowFactor = snowFactor;
    t.twilight = isNight ? 1.0 : isBlueHour ? 0.85 : isGolden ? 0.62 : 0.08;

    if (isBlueHour) {
      t.top.setHex(0x182356);
      t.horizon.setHex(0xc882a6);
      t.bottom.setHex(0x413c60);
      t.fog.setHex(0x5e5078);
      t.fogDensity = 0.00028;
      t.sun.setHex(0xffb4cc);
      t.sunIntensity = 1.58;
      t.hemiSky.setHex(0x8090d1);
      t.hemiGround.setHex(0x3a3750);
      t.hemiIntensity = 0.88;
      t.water.setHex(0x34537e);
      t.waterRoughness = 0.09;
      t.cloudTint.setHex(0xe0a8c2);
      t.cloudOpacity = 0.45;
      t.sunDir.set(-0.78, 0.14, 0.42).normalize();
      t.starVisibility = 0.38;
      t.envIntensity = 0.78;
      t.photoGain.set(0.48, 0.50, 0.84);
      t.overcast = 0.08;
      t.nightFactor = 0.42;
      t.bloomThreshold = 0.80;
      t.bloomStrength = 0.44;
      t.bloomRadius = 0.60;
      this.cloudMesh.visible = false;
    } else if (isNight) {
      t.top.setHex(0x060d1c);
      t.horizon.setHex(0x182a48);
      t.bottom.setHex(0x0d1524);
      t.fog.setHex(0x15243c);
      t.fogDensity = 0.00034;
      t.sun.setHex(0x9bc2f7);
      t.sunIntensity = 0.78;
      t.hemiSky.setHex(0x314b78);
      t.hemiGround.setHex(0x151b26);
      t.hemiIntensity = 0.48;
      t.water.setHex(0x152d46);
      t.waterRoughness = 0.08;
      t.cloudTint.setHex(0x364760);
      t.cloudOpacity = 0.18;
      t.sunDir.set(-0.38, 0.52, 0.44).normalize();
      t.starVisibility = 0.95;
      t.envIntensity = 0.54;
      t.photoGain.set(0.10, 0.13, 0.22);
      t.overcast = 0.05;
      t.nightFactor = 1.0;
      t.bloomThreshold = 0.72;
      t.bloomStrength = 0.54;
      t.bloomRadius = 0.68;
      this.cloudMesh.visible = false;
    } else if (isGolden) {
      t.top.setHex(0x1d3f7d);
      t.horizon.setHex(0xf59d54);
      t.bottom.setHex(0xb87e62);
      t.fog.setHex(0xe2a87b);
      t.fogDensity = 0.00024;
      t.sun.setHex(0xffab52);
      t.sunIntensity = 2.85;
      t.hemiSky.setHex(0x8eaad9);
      t.hemiGround.setHex(0x4d3d35);
      t.hemiIntensity = 0.50;
      t.water.setHex(0x4b6d91);
      t.waterRoughness = 0.09;
      t.cloudTint.setHex(0xffd7b5);
      t.cloudOpacity = 0.58;
      t.sunDir.set(-0.84, 0.24, 0.36).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.86;
      t.photoGain.set(1.26, 1.01, 0.84);
      t.overcast = 0.05;
      t.nightFactor = 0.08;
      t.bloomThreshold = 0.94;
      t.bloomStrength = 0.28;
      t.bloomRadius = 0.48;
      this.cloudMesh.visible = false;
    } else if (effective === 'snow') {
      t.top.setHex(0x88a4bd);
      t.horizon.setHex(0xdde8f2);
      t.bottom.setHex(0xcedae4);
      t.fog.setHex(0xd9e4ee);
      t.fogDensity = 0.00078;
      t.sun.setHex(0xf0f6ff);
      t.sunIntensity = 1.45;
      t.hemiSky.setHex(0xd8e5f2);
      t.hemiGround.setHex(0x94a3b2);
      t.hemiIntensity = 0.85;
      t.water.setHex(0x5a7e99);
      t.waterRoughness = 0.11;
      t.cloudTint.setHex(0xe6edf4);
      t.cloudOpacity = 0.84;
      t.sunDir.set(0.42, 0.54, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.84;
      t.photoGain.set(1.06, 1.12, 1.18);
      t.overcast = 0.78;
      t.nightFactor = 0.0;
      t.bloomThreshold = 1.14;
      t.bloomStrength = 0.14;
      t.bloomRadius = 0.36;
      this.cloudMesh.visible = false;
    } else if (effective === 'rain') {
      t.top.setHex(0x465a70);
      t.horizon.setHex(0x8fa2b5);
      t.bottom.setHex(0x738394);
      t.fog.setHex(0x8ca0b3);
      t.fogDensity = 0.00074;
      t.sun.setHex(0xcfe0f2);
      t.sunIntensity = 1.08;
      t.hemiSky.setHex(0x9ab1c9);
      t.hemiGround.setHex(0x464e56);
      t.hemiIntensity = 0.76;
      t.water.setHex(0x385a75);
      t.waterRoughness = 0.14;
      t.cloudTint.setHex(0x9caab8);
      t.cloudOpacity = 0.92;
      t.sunDir.set(0.35, 0.58, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.82;
      t.photoGain.set(0.64, 0.70, 0.78);
      t.overcast = 0.92;
      t.nightFactor = 0.0;
      t.bloomThreshold = 0.78;
      t.bloomStrength = 0.48;
      t.bloomRadius = 0.64;
      this.cloudMesh.visible = false;
    } else {
      t.top.setHex(0x1e60b8);
      t.horizon.setHex(0xcce2f5);
      t.bottom.setHex(0xc0d2e0);
      t.fog.setHex(0xcce0f2);
      t.fogDensity = 0.00020;
      t.sun.setHex(0xfff3de);
      t.sunIntensity = 2.55;
      t.hemiSky.setHex(0xc4dfff);
      t.hemiGround.setHex(0x586058);
      t.hemiIntensity = 0.56;
      t.water.setHex(0x31668f);
      t.waterRoughness = 0.09;
      t.cloudTint.setHex(0xffffff);
      t.cloudOpacity = 0.52;
      t.sunDir.set(0.55, 0.62, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.95;
      t.photoGain.set(0.96, 1.06, 1.20);
      t.overcast = 0.0;
      t.nightFactor = 0.0;
      t.bloomThreshold = 1.12;
      t.bloomStrength = 0.15;
      t.bloomRadius = 0.36;
      this.cloudMesh.visible = false;
    }

    // Bind mood-matched 2K Poly Haven HDRI (lazy-loaded & PMREM-cached; never nulls scene.environment)
    const nextHdri = effectiveToHdriKey(effective);
    this.activeHdriKey = nextHdri;
    const cachedHdri = this.hdriCache.get(nextHdri);
    if (cachedHdri) {
      this.scene.environment = cachedHdri.texture;
      this.scene.environmentIntensity = this.currentEnvIntensity;
    } else {
      this.ensureHdriLoaded(nextHdri);
    }

    // Bind mood-matched photographed sky dome (boris-bikes Poly Haven WebP)
    const nextPhoto = effectiveToSkyPhotoKey(effective);
    if (nextPhoto !== this.activeSkyPhotoKey) {
      this.activeSkyPhotoKey = nextPhoto;
      this.skyPhotoReady = false;
    }
    this.ensureSkyPhotoLoaded(nextPhoto);
  }

  /**
   * Re-bake isolated linear sky PMREM environment map when sky colors shift meaningfully (> 0.045),
   * throttled to >= 350ms, atomically swapping & disposing the previous render target.
   * Serves as instant frame-1 IBL and fallback whenever the mood's 2K HDRI hasn't arrived yet.
   */
  refreshSkyEnvMap(force = false, now = typeof performance !== 'undefined' ? performance.now() : 0): boolean {
    if (this.disposed || !this.pmrem || !this.envScene) return false;

    const top = this.skyMat.uniforms.topColor.value as THREE.Color;
    const horizon = this.skyMat.uniforms.horizonColor.value as THREE.Color;
    const bottom = this.skyMat.uniforms.bottomColor.value as THREE.Color;

    const delta = Math.max(
      maxColorDelta(top, this.lastEnvTop),
      maxColorDelta(horizon, this.lastEnvHorizon),
      maxColorDelta(bottom, this.lastEnvBottom),
    );

    if (!force && (delta <= 0.045 || now - this.lastEnvBakeAt < 350)) {
      return false;
    }

    const next = this.pmrem.fromScene(this.envScene, 0.04);
    const prev = this.envRT;
    this.envRT = next;
    // Use procedural sky PMREM only until the active mood's 2K HDRI finishes baking
    if (!this.hdriCache.has(this.activeHdriKey)) {
      this.scene.environment = next.texture;
      this.scene.environmentIntensity = this.currentEnvIntensity;
    }
    prev?.dispose();

    this.lastEnvTop.copy(top);
    this.lastEnvHorizon.copy(horizon);
    this.lastEnvBottom.copy(bottom);
    this.lastEnvBakeAt = now;
    return true;
  }

  /**
   * Gentle 420s (7-minute) Montreal weather drift clock (only active in 'drift' mode):
   * Sunny (0..150s) -> Golden Hour (150..260s) -> Light Flurries (260..345s) -> Passing Shower (345..420s).
   * Manual moods ('day', 'golden', 'snow', 'rain', 'night') and 'live' never auto-cycle.
   */
  private stepWeatherDrift(dt: number): void {
    if (this._mood !== 'drift') return;
    this.driftClockSec = (this.driftClockSec + dt) % 420;
    const bucket =
      this.driftClockSec < 150 ? 0 : this.driftClockSec < 260 ? 1 : this.driftClockSec < 345 ? 2 : 3;
    if (bucket !== this.lastAppliedDriftBucket) {
      this.lastAppliedDriftBucket = bucket;
      if (bucket === 0) {
        this.applyVisualAtmosphere('day', 'none', 0);
        this._driftPhaseEn = 'Sunny';
        this._driftPhaseFr = 'Soleil';
      } else if (bucket === 1) {
        this.applyVisualAtmosphere('golden', 'none', 0);
        this._driftPhaseEn = 'Golden Hour';
        this._driftPhaseFr = 'Fin de jour';
      } else if (bucket === 2) {
        this.applyVisualAtmosphere('snow', 'snow', 0.72);
        this._driftPhaseEn = 'Light Flurries';
        this._driftPhaseFr = 'Légère neige';
      } else {
        this.applyVisualAtmosphere('rain', 'rain', 0);
        this._driftPhaseEn = 'Passing Shower';
        this._driftPhaseFr = 'Pluie passagère';
      }
      this._effectiveWeatherEn = this._driftPhaseEn;
      this._effectiveWeatherFr = this._driftPhaseFr;
    }
  }

  step(
    dt: number,
    riderX: number,
    gy: number,
    riderZ: number,
    now: number,
    cameraPos: THREE.Vector3,
    reducedMotion = false,
    qualityParticleRatio = 1,
    lookFwdX = 0,
    lookFwdZ = 0,
    altitudeM = 0,
  ): AtmosphereStepResult {
    if (this.disposed) {
      return {
        precipKind: this._precipKind,
        isSnowing: this._precipKind === 'snow',
        snowFactor: this._snowFactor,
        twilight: this._twilight,
        isNight: this.atmoTarget.isNight,
        isGolden: this.atmoTarget.isGolden,
        isBlueHour: this.atmoTarget.isBlueHour,
        isRain: this.atmoTarget.isRain,
        season: this._season,
        driftPhaseEn: this._driftPhaseEn,
        driftPhaseFr: this._driftPhaseFr,
        effectiveWeatherEn: this._effectiveWeatherEn,
        effectiveWeatherFr: this._effectiveWeatherFr,
        shadowDirty: false,
      };
    }

    // 1. Advance gentle 7-minute weather drift clock (no-op for manual moods and live)
    this.stepWeatherDrift(dt);

    // 2. Smooth exponential crossfade for sky, fog, sun, hemi, water, envIntensity, bloom & snow
    const t = this.atmoTarget;
    const k = 1 - Math.exp(-dt * 0.28);
    const skyTop = this.skyMat.uniforms.topColor.value as THREE.Color;
    const skyHorizon = this.skyMat.uniforms.horizonColor.value as THREE.Color;
    const skyBottom = this.skyMat.uniforms.bottomColor.value as THREE.Color;

    skyTop.lerp(t.top, k);
    skyHorizon.lerp(t.horizon, k);
    skyBottom.lerp(t.bottom, k);

    this.fog.color.lerp(t.fog, k);
    this.fog.density += (t.fogDensity - this.fog.density) * k;

    this.sunLight.color.lerp(t.sun, k);
    this.sunLight.intensity += (t.sunIntensity - this.sunLight.intensity) * k;
    this.hemiLight.color.lerp(t.hemiSky, k);
    this.hemiLight.groundColor.lerp(t.hemiGround, k);
    this.hemiLight.intensity += (t.hemiIntensity - this.hemiLight.intensity) * k;

    this.cloudBaseColor.lerp(t.cloudTint, k);
    this.cloudMat.color.copy(this.cloudBaseColor);

    // Sync sky dome shader uniforms (sun, photographed dome crossfade, overcast, stars, time)
    const skyU = this.skyMat.uniforms;
    const curSunDir = (skyU.sunDir.value as THREE.Vector3).lerp(t.sunDir, k).normalize();
    (skyU.sunColor.value as THREE.Color).lerp(t.sun, k);
    (skyU.cloudColor.value as THREE.Color).lerp(t.cloudTint, k);
    skyU.cloudOpacity.value += (t.cloudOpacity - skyU.cloudOpacity.value) * k;
    skyU.starVisibility.value += (t.starVisibility - skyU.starVisibility.value) * k;
    (skyU.uPhotoGain.value as THREE.Vector3).lerp(t.photoGain, k);
    skyU.uOvercast.value += (t.overcast - skyU.uOvercast.value) * k;
    skyU.uNightFactor.value += (t.nightFactor - skyU.uNightFactor.value) * k;
    skyU.uPhotoTurn.value = Math.atan2(curSunDir.x, -curSunDir.z);

    if (this.skyPhotoReady) {
      this.skyPhotoFade = Math.min(1, this.skyPhotoFade + dt * 2.2);
      const s = this.skyPhotoFade;
      skyU.uPhotoMix.value = s * s * (3 - 2 * s);
    }

    if (!reducedMotion) {
      skyU.uTime.value = now * 0.001;
    }

    if (this.waterMat) {
      this.waterMat.color.lerp(t.water, k);
      this.waterMat.roughness += (t.waterRoughness - this.waterMat.roughness) * k;
    }

    this.currentEnvIntensity += (t.envIntensity - this.currentEnvIntensity) * k;
    if (this.scene.environment) {
      this.scene.environmentIntensity = this.currentEnvIntensity;
    }

    // Smoothly track per-mood UnrealBloomPass tuning
    const bloomK = 1 - Math.exp(-dt * 1.4);
    this.currentBloom.threshold += (t.bloomThreshold - this.currentBloom.threshold) * bloomK;
    this.currentBloom.strength += (t.bloomStrength - this.currentBloom.strength) * bloomK;
    this.currentBloom.radius += (t.bloomRadius - this.currentBloom.radius) * bloomK;

    const snowK = 1 - Math.exp(-dt * 0.22);
    this._snowFactor += (t.snowFactor - this._snowFactor) * snowK;
    this._twilight += (t.twilight - this._twilight) * k;

    // Throttled PMREM sky envMap re-bake when sky delta > 0.045 (>= 350ms)
    this.refreshSkyEnvMap(false, now);

    // Notify materials & terrain only on meaningful snow/mood/season transitions
    if (
      Math.abs(this._snowFactor - this.lastAppliedSnowFactor) > 0.035 ||
      t.isNight !== this.lastAppliedNight ||
      t.isGolden !== this.lastAppliedGolden ||
      t.isBlueHour !== this.lastAppliedBlueHour ||
      t.isRain !== this.lastAppliedRain ||
      this._season !== this.lastAppliedSeason
    ) {
      this.lastAppliedSnowFactor = this._snowFactor;
      this.lastAppliedNight = t.isNight;
      this.lastAppliedGolden = t.isGolden;
      this.lastAppliedBlueHour = t.isBlueHour;
      this.lastAppliedRain = t.isRain;
      this.lastAppliedSeason = this._season;
      this.onMaterialsMood?.({
        isNight: t.isNight,
        isGolden: t.isGolden,
        isBlueHour: t.isBlueHour,
        snowFactor: this._snowFactor,
        isRain: t.isRain,
        season: this._season,
      });
      this.onGroundColors?.(this._snowFactor, t.isNight, this._season);
    }

    // 3. Anchor sky dome to camera & compute shimmer-free light-space shadow box
    this.skyDome.position.copy(cameraPos);

    this._sunLightDir.copy(curSunDir);
    if (this._sunLightDir.y < 0.2) {
      this._sunLightDir.y = 0.2;
      this._sunLightDir.normalize();
    }

    const fwdBias = altitudeM > 22 ? 0 : this.shadowFrustumHalf * 0.38;
    const targetX = riderX + lookFwdX * fwdBias;
    const targetZ = riderZ + lookFwdZ * fwdBias;

    // Orthonormal light basis for shimmer-free texel snapping (adapted from boris-bikes/src/sky.js)
    this._lightRight.crossVectors(this._worldUp, this._sunLightDir).normalize();
    this._lightUp.crossVectors(this._sunLightDir, this._lightRight);

    const texelWorld = (this.shadowFrustumHalf * 2) / this.shadowMapSize;
    this._snapCenter.set(targetX, gy, targetZ);
    const snapR = Math.round(this._snapCenter.dot(this._lightRight) / texelWorld) * texelWorld;
    const snapU = Math.round(this._snapCenter.dot(this._lightUp) / texelWorld) * texelWorld;
    const snapD = this._snapCenter.dot(this._sunLightDir);

    this._snapCenter
      .copy(this._lightRight)
      .multiplyScalar(snapR)
      .addScaledVector(this._lightUp, snapU)
      .addScaledVector(this._sunLightDir, snapD);

    const sunKey = `${Math.round(this._sunLightDir.x * 100)}:${Math.round(this._sunLightDir.y * 100)}:${this.shadowFrustumHalf}`;
    const shadowDirty =
      snapR !== this.lastSunSnapR || snapU !== this.lastSunSnapU || sunKey !== this.lastSunSnapKey;

    if (Number.isNaN(this.lastSunSnapR)) {
      // First frame: immediately position sun light so initial shadow pass is accurate
      this.commitShadowTransform(snapR, snapU, sunKey);
    } else {
      // Store pending snap keys; engine calls syncShadowCamera() right when shadowMap.needsUpdate fires
      this.pendingSnapR = snapR;
      this.pendingSnapU = snapU;
      this.pendingSunKey = sunKey;
    }

    // 4. Drift fluffy clouds gently across sky (frozen under reducedMotion)
    if (!reducedMotion && this.cloudMesh.visible) {
      this.cloudMesh.position.x = ((now * 0.0038) % 1200) - 600;
    }

    // 5. Precipitation drawRange quality scaling + 3D advection (frozen under reducedMotion)
    const ratio = Math.max(0, Math.min(1, qualityParticleRatio));
    this.setPrecipBudget(Math.round(this.maxPrecipCount * ratio));
    this.precipPoints.visible = this._precipKind !== 'none' && this.activePrecipCount > 0;

    if (this.precipPoints.visible) {
      const isSnow = this._precipKind === 'snow';
      const fallSpeed = reducedMotion ? 0 : isSnow ? 4.6 : 26.0;
      const driftX = reducedMotion ? 0 : isSnow ? 2.1 : 3.8;
      const cx = cameraPos.x;
      const cy = cameraPos.y;
      const cz = cameraPos.z;
      const arr = this.precipPositions;
      const limit = this.activePrecipCount * 3;
      let moved = !reducedMotion;

      for (let i = 0; i < limit; i += 3) {
        if (!reducedMotion) {
          arr[i] += (driftX + (isSnow ? Math.sin(now * 0.002 + i) * 1.4 : 0)) * dt;
          arr[i + 1] -= fallSpeed * dt;
        }
        if (arr[i] - cx > 65) {
          arr[i] -= 130 * Math.ceil((arr[i] - cx - 65) / 130);
          moved = true;
        } else if (arr[i] - cx < -65) {
          arr[i] += 130 * Math.ceil((-65 - (arr[i] - cx)) / 130);
          moved = true;
        }
        if (arr[i + 2] - cz > 65) {
          arr[i + 2] -= 130 * Math.ceil((arr[i + 2] - cz - 65) / 130);
          moved = true;
        } else if (arr[i + 2] - cz < -65) {
          arr[i + 2] += 130 * Math.ceil((-65 - (arr[i + 2] - cz)) / 130);
          moved = true;
        }
        if (arr[i + 1] < cy - 10 || arr[i + 1] > cy + 48) {
          arr[i + 1] = cy + 28 + Math.random() * 18;
          moved = true;
        }
      }
      if (moved) {
        (this.precipPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    return {
      precipKind: this._precipKind,
      isSnowing: this._precipKind === 'snow',
      snowFactor: this._snowFactor,
      twilight: this._twilight,
      isNight: t.isNight,
      isGolden: t.isGolden,
      isBlueHour: t.isBlueHour,
      isRain: t.isRain,
      season: this._season,
      driftPhaseEn: this._driftPhaseEn,
      driftPhaseFr: this._driftPhaseFr,
      effectiveWeatherEn: this._effectiveWeatherEn,
      effectiveWeatherFr: this._effectiveWeatherFr,
      shadowDirty,
    };
  }

  private disposeEnvPmrem(): void {
    const currentEnv = this.scene.environment;
    if (currentEnv === this.envRT?.texture) {
      this.scene.environment = null;
    }
    for (const rt of this.hdriCache.values()) {
      if (this.scene.environment === rt.texture) {
        this.scene.environment = null;
      }
      rt.dispose();
    }
    this.hdriCache.clear();
    this.hdriLoading.clear();
    this.envRT?.dispose();
    this.envRT = null;
    this.envSkyGeo?.dispose();
    this.envSkyGeo = null;
    this.envSkyMat?.dispose();
    this.envSkyMat = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    this.envScene = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.scene.remove(
      this.skyDome,
      this.hemiLight,
      this.sunLight,
      this.sunLight.target,
      this.cloudMesh,
      this.precipPoints,
    );
    this.sunLight.dispose();

    this.disposeEnvPmrem();

    for (const tex of this.skyPhotoCache.values()) {
      const img = tex.image as { close?: () => void } | undefined;
      tex.dispose();
      img?.close?.();
    }
    this.skyPhotoCache.clear();
    this.skyPhotoLoading.clear();
    this.dummySkyTex.dispose();

    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMat.dispose();
    this.precipPoints.geometry.dispose();
    this.precipMat.dispose();
    this.precipTexture?.dispose();
    this.rainStreakTexture?.dispose();
  }
}
