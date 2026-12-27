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
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform vec3 cloudColor;
  uniform float cloudOpacity;
  uniform float starVisibility;
  uniform float uTime;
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

  void main() {
    vec3 dir = normalize(vWorldPos);
    float h = dir.y;
    vec3 col = h >= 0.0
      ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.52))
      : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));

    // Sun glow halo & crisp solar disc
    vec3 sd = normalize(sunDir);
    float sunDot = max(dot(dir, sd), 0.0);
    if (sd.y > -0.15) {
      float haloVis = smoothstep(-0.15, 0.12, sd.y);
      col += sunColor * pow(sunDot, 12.0) * 0.28 * haloVis;
      col += sunColor * pow(sunDot, 96.0) * 0.55 * haloVis;
      col += sunColor * smoothstep(0.9988, 0.9996, sunDot) * 1.45 * haloVis;
    }

    // Layered sunlit cirrus / cumulus fBm clouds
    if (h > 0.015 && cloudOpacity > 0.01) {
      vec2 cuv = dir.xz / (h + 0.18) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
      float c1 = skyFbm(cuv);
      float c2 = skyFbm(cuv * 2.15 + vec2(4.2, -2.7));
      float dens = smoothstep(0.46, 0.78, c1 * 0.7 + c2 * 0.3);
      float rim = pow(sunDot, 3.0) * 0.45 + smoothstep(0.42, 0.76, c2) * 0.22;
      vec3 litCloud = mix(cloudColor * 0.78, cloudColor * 1.18 + sunColor * 0.26, clamp(rim + 0.3, 0.0, 1.0));
      float fade = smoothstep(0.015, 0.16, h) * (1.0 - smoothstep(0.86, 1.0, h) * 0.15);
      col = mix(col, litCloud, dens * cloudOpacity * fade);
    }

    // Twinkling stars at blue hour & night
    if (h > 0.06 && starVisibility > 0.01) {
      vec2 suv = floor(dir.xz / (h + 0.08) * 185.0);
      float st = skyHash(suv);
      if (st > 0.9945) {
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.6 + st * 900.0);
        float alpha = smoothstep(0.06, 0.35, h) * starVisibility * twinkle;
        col += vec3(0.95, 0.96, 1.0) * alpha * 0.95;
      }
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Isolated linear HDR sky shader for PMREM baking (omits tonemapping & colorspace chunks
 * so PMREM prefilters true linear radiance without double-tonemapping).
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

function maxColorDelta(a: THREE.Color, b: THREE.Color): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

export class AtmosphereSystem {
  private readonly scene: THREE.Scene;
  private readonly waterMat: THREE.MeshStandardMaterial | null;
  private readonly onMaterialsMood?: (opts: AtmosphereMoodPayload) => void;
  private readonly onGroundColors?: (snowFactor: number, isNight: boolean, season: WorldSeason) => void;

  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyDome: THREE.Mesh;
  private readonly fog: THREE.FogExp2;

  // Isolated linear PMREM procedural sky environment + progressive Poly Haven HDRI
  private pmrem: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene | null = null;
  private envSkyGeo: THREE.SphereGeometry | null = null;
  private envSkyMat: THREE.ShaderMaterial | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private hdriRT: THREE.WebGLRenderTarget | null = null;
  private hdriLoaded = false;
  private readonly lastEnvTop = new THREE.Color(-1, -1, -1);
  private readonly lastEnvHorizon = new THREE.Color(-1, -1, -1);
  private readonly lastEnvBottom = new THREE.Color(-1, -1, -1);
  private lastEnvBakeAt = -Infinity;
  private currentEnvIntensity = 0.78;
  private _season: WorldSeason = 'autumn';

  // Instanced fluffy Montreal clouds (64 puffs -> 1 draw call)
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly cloudMat: THREE.MeshStandardMaterial;
  private readonly cloudBaseColor = new THREE.Color(0xffffff);

  // Soft-round 3D snow/rain particles with drawRange quality scaling
  private readonly precipPoints: THREE.Points;
  private readonly precipMat: THREE.PointsMaterial;
  private readonly precipTexture: THREE.CanvasTexture | null;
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
    top: new THREE.Color(0x367fd1),
    horizon: new THREE.Color(0xd6e8f8),
    bottom: new THREE.Color(0xc8d9e6),
    fog: new THREE.Color(0xd5e6f5),
    fogDensity: 0.00046,
    sun: new THREE.Color(0xfff3df),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color(0xd8ecff),
    hemiGround: new THREE.Color(0x636b64),
    hemiIntensity: 0.68,
    water: new THREE.Color(0x528fb8),
    cloudTint: new THREE.Color(0xffffff),
    cloudOpacity: 0.55,
    sunDir: new THREE.Vector3(0.55, 0.62, 0.45).normalize(),
    starVisibility: 0.0,
    envIntensity: 0.85,
    snowFactor: 0,
    twilight: 0,
    isNight: false,
    isGolden: false,
    isBlueHour: false,
    isRain: false,
  };

  private _snowFactor = 0;
  private _twilight = 0;
  private lastAppliedSnowFactor = -1;
  private lastAppliedNight = false;
  private lastAppliedGolden = false;
  private lastAppliedBlueHour = false;
  private lastAppliedRain = false;
  private lastAppliedSeason: WorldSeason = 'autumn';

  // Shadow texel-snapping tracking
  private shadowFrustumHalf: number;
  private readonly shadowMapSize = 1024;
  private lastSunSnapX = NaN;
  private lastSunSnapZ = NaN;
  private lastSunGolden = false;

  private disposed = false;

  constructor(opts: AtmosphereSystemOptions) {
    this.scene = opts.scene;
    this.waterMat = opts.waterMat ?? null;
    this.onMaterialsMood = opts.onMaterialsMood;
    this.onGroundColors = opts.onGroundColors;
    const isMobile = opts.isMobile ?? false;

    // 1. Clean Sunlit Sky Dome with tonemapping & sRGB parity with FogExp2
    const topUniform = { value: new THREE.Color(0x367fd1) };
    const horizonUniform = { value: new THREE.Color(0xd6e8f8) };
    const bottomUniform = { value: new THREE.Color(0xc8d9e6) };

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: topUniform,
        horizonColor: horizonUniform,
        bottomColor: bottomUniform,
        sunDir: { value: new THREE.Vector3(0.55, 0.62, 0.45).normalize() },
        sunColor: { value: new THREE.Color(0xfff1d6) },
        cloudColor: { value: new THREE.Color(0xffffff) },
        cloudOpacity: { value: 0.52 },
        starVisibility: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_VISIBLE,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(3600, 24, 16), this.skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    this.fog = new THREE.FogExp2(0xd5e6f5, 0.00046);
    this.scene.fog = this.fog;

    // 2. Isolated Linear PMREM Procedural Sky EnvMap (shares exact THREE.Color uniform instances)
    if (opts.renderer) {
      try {
        this.pmrem = new THREE.PMREMGenerator(opts.renderer);
        this.pmrem.compileCubemapShader();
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
      this.waterMat.roughness = 0.1;
      this.waterMat.metalness = 0.04;
      this.waterMat.envMapIntensity = 1.35;
    }

    // 3. Filmic Daylight Sun + Hemisphere Lighting (calibrated for Poly Haven PBR & LOD2 facades)
    this.hemiLight = new THREE.HemisphereLight(0xd8ecff, 0x636b64, 0.68);
    this.scene.add(this.hemiLight);

    this.shadowFrustumHalf = isMobile ? 130 : 175;
    this.sunLight = new THREE.DirectionalLight(0xfff3df, 2.15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = this.shadowMapSize;
    this.sunLight.shadow.mapSize.height = this.shadowMapSize;
    this.sunLight.shadow.camera.near = 18;
    this.sunLight.shadow.camera.far = 650;
    this.applyShadowFrustum(this.shadowFrustumHalf);
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight, this.sunLight.target);

    // 4. Instanced Fluffy Multi-Puff Clouds (16 clusters x 4 puffs = 64 instances, 1 draw call)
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

    // Bake initial sunlit sky PMREM environment map immediately (safe in headless/minimal WebGL)
    try {
      this.refreshSkyEnvMap(true, 0);
    } catch {
      this.disposeEnvPmrem();
    }

    // Progressively load Poly Haven CC0 1K HDRI for photoreal specular IBL on glass, cars & wet roads
    if (opts.renderer && this.pmrem && typeof window !== 'undefined' && typeof fetch === 'function') {
      const pmremRef = this.pmrem;
      const rgbeLoader = new RGBELoader();
      rgbeLoader.load(
        './textures/hdri/montreal_sky_1k.hdr',
        (hdrTex) => {
          if (this.disposed || this.pmrem !== pmremRef) {
            hdrTex.dispose();
            return;
          }
          try {
            hdrTex.mapping = THREE.EquirectangularReflectionMapping;
            const rt = pmremRef.fromEquirectangular(hdrTex);
            hdrTex.dispose();
            this.hdriRT?.dispose();
            this.hdriRT = rt;
            this.hdriLoaded = true;
            if (!this.atmoTarget.isNight && !this.atmoTarget.isBlueHour) {
              this.scene.environment = rt.texture;
              this.scene.environmentIntensity = this.currentEnvIntensity;
            }
          } catch {
            hdrTex.dispose();
          }
        },
        undefined,
        () => {
          // Keep procedural sky PMREM fallback silently if offline/blocked
        },
      );
    }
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

  setSeason(season: WorldSeason): void {
    if (this._season === season) return;
    this._season = season;
    this.lastAppliedSeason = 'autumn' === season ? 'summer' : 'autumn'; // force callback emit on next step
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

  setShadowFrustum(halfSize: number): void {
    if (Math.abs(halfSize - this.shadowFrustumHalf) < 1) return;
    this.shadowFrustumHalf = halfSize;
    this.applyShadowFrustum(halfSize);
  }

  private applyShadowFrustum(d: number): void {
    const cam = this.sunLight.shadow.camera;
    cam.left = -d;
    cam.right = d;
    cam.top = d;
    cam.bottom = -d;
    cam.updateProjectionMatrix();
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
    const isNight = effective === 'night';
    const isBlueHour = effective === 'blue-hour';
    const isGolden = effective === 'golden';
    const isRain = effective === 'rain' || precip === 'rain';

    this._precipKind = precip;
    this.precipPoints.visible = precip !== 'none' && this.activePrecipCount > 0;
    this.precipMat.color.setHex(precip === 'snow' ? 0xffffff : 0xc4ddf4);
    this.precipMat.size = precip === 'snow' ? 0.68 : 0.34;
    this.precipMat.opacity = precip === 'snow' ? 0.92 : 0.6;

    const t = this.atmoTarget;
    t.isNight = isNight;
    t.isGolden = isGolden;
    t.isBlueHour = isBlueHour;
    t.isRain = isRain;
    t.snowFactor = snowFactor;
    t.twilight = isNight ? 1.0 : isBlueHour ? 0.85 : isGolden ? 0.62 : 0.08;

    if (isBlueHour) {
      t.top.setHex(0x283268);
      t.horizon.setHex(0xd496b2);
      t.bottom.setHex(0x4b476e);
      t.fog.setHex(0x6e5f87);
      t.fogDensity = 0.00046;
      t.sun.setHex(0xffb8cf);
      t.sunIntensity = 1.65;
      t.hemiSky.setHex(0x8e9cd6);
      t.hemiGround.setHex(0x4a4661);
      t.hemiIntensity = 1.38;
      t.water.setHex(0x3a5b88);
      t.cloudTint.setHex(0xe0a8c2);
      t.cloudOpacity = 0.45;
      t.sunDir.set(-0.78, 0.08, 0.42).normalize();
      t.starVisibility = 0.85;
      t.envIntensity = 1.08;
      this.cloudMesh.visible = false;
    } else if (isNight) {
      t.top.setHex(0x070f20);
      t.horizon.setHex(0x1b2e4d);
      t.bottom.setHex(0x0e1626);
      t.fog.setHex(0x172740);
      t.fogDensity = 0.00068;
      t.sun.setHex(0x9bc2f7);
      t.sunIntensity = 0.82;
      t.hemiSky.setHex(0x334d7a);
      t.hemiGround.setHex(0x161c28);
      t.hemiIntensity = 0.56;
      t.water.setHex(0x162f48);
      t.cloudTint.setHex(0x364760);
      t.cloudOpacity = 0.18;
      t.sunDir.set(-0.4, -0.3, 0.4).normalize();
      t.starVisibility = 1.0;
      t.envIntensity = 0.42;
      this.cloudMesh.visible = false;
    } else if (isGolden) {
      t.top.setHex(0x2f5597);
      t.horizon.setHex(0xf7b279);
      t.bottom.setHex(0xc98f74);
      t.fog.setHex(0xebb78d);
      t.fogDensity = 0.00050;
      t.sun.setHex(0xffb970);
      t.sunIntensity = 2.45;
      t.hemiSky.setHex(0x9fb8e0);
      t.hemiGround.setHex(0x594a44);
      t.hemiIntensity = 0.66;
      t.water.setHex(0x56789c);
      t.cloudTint.setHex(0xffd7b5);
      t.cloudOpacity = 0.58;
      t.sunDir.set(-0.82, 0.19, 0.36).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.82;
      this.cloudMesh.visible = false;
    } else if (effective === 'snow') {
      t.top.setHex(0x8ba7bf);
      t.horizon.setHex(0xe0ebf5);
      t.bottom.setHex(0xd0dce6);
      t.fog.setHex(0xdce6f0);
      t.fogDensity = 0.00082;
      t.sun.setHex(0xf0f6ff);
      t.sunIntensity = 1.38;
      t.hemiSky.setHex(0xdce8f4);
      t.hemiGround.setHex(0x9aa9b8);
      t.hemiIntensity = 0.90;
      t.water.setHex(0x5e829e);
      t.cloudTint.setHex(0xe6edf4);
      t.cloudOpacity = 0.84;
      t.sunDir.set(0.42, 0.52, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.78;
      this.cloudMesh.visible = false;
    } else if (effective === 'rain') {
      t.top.setHex(0x4b5f75);
      t.horizon.setHex(0x94a7ba);
      t.bottom.setHex(0x788899);
      t.fog.setHex(0x93a6b8);
      t.fogDensity = 0.00078;
      t.sun.setHex(0xcfe0f2);
      t.sunIntensity = 1.15;
      t.hemiSky.setHex(0x9db4cc);
      t.hemiGround.setHex(0x4d555e);
      t.hemiIntensity = 0.78;
      t.water.setHex(0x3f617d);
      t.cloudTint.setHex(0x9caab8);
      t.cloudOpacity = 0.92;
      t.sunDir.set(0.35, 0.58, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.72;
      this.cloudMesh.visible = false;
    } else {
      t.top.setHex(0x2d74c7);
      t.horizon.setHex(0xd6e8f8);
      t.bottom.setHex(0xc8d9e6);
      t.fog.setHex(0xd4e5f5);
      t.fogDensity = 0.00042;
      t.sun.setHex(0xfff3df);
      t.sunIntensity = 2.25;
      t.hemiSky.setHex(0xd8ecff);
      t.hemiGround.setHex(0x636b64);
      t.hemiIntensity = 0.72;
      t.water.setHex(0x366d96);
      t.cloudTint.setHex(0xffffff);
      t.cloudOpacity = 0.52;
      t.sunDir.set(0.55, 0.62, 0.45).normalize();
      t.starVisibility = 0.0;
      t.envIntensity = 0.92;
      this.cloudMesh.visible = false;
    }

    // Use real Poly Haven HDRI during day/golden/blue-hour/rain/snow; sky PMREM during deep night
    if (this.hdriLoaded && this.hdriRT) {
      this.scene.environment = t.isNight && !t.isBlueHour && this.envRT ? this.envRT.texture : this.hdriRT.texture;
    }
  }

  /**
   * Re-bake isolated linear sky PMREM environment map when sky colors shift meaningfully (> 0.045),
   * throttled to >= 350ms, atomically swapping & disposing the previous render target.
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
    // Only bind procedural sky PMREM when HDRI isn't active (or during night/blue-hour)
    if (!this.hdriLoaded || this.atmoTarget.isNight) {
      this.scene.environment = next.texture;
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

    // 2. Smooth ~10-12s exponential crossfade for sky, fog, sun, hemi, water, clouds, envIntensity & snow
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

    // Sync upgraded sky shader uniforms (sun, fBm clouds, stars, time)
    const skyU = this.skyMat.uniforms;
    (skyU.sunDir.value as THREE.Vector3).lerp(t.sunDir, k).normalize();
    (skyU.sunColor.value as THREE.Color).lerp(t.sun, k);
    (skyU.cloudColor.value as THREE.Color).lerp(t.cloudTint, k);
    skyU.cloudOpacity.value += (t.cloudOpacity - skyU.cloudOpacity.value) * k;
    skyU.starVisibility.value += (t.starVisibility - skyU.starVisibility.value) * k;
    if (!reducedMotion) {
      skyU.uTime.value = now * 0.001;
    }

    if (this.waterMat) {
      this.waterMat.color.lerp(t.water, k);
      const targetWaterRoughness = t.isRain ? 0.14 : 0.1;
      this.waterMat.roughness += (targetWaterRoughness - this.waterMat.roughness) * k;
    }

    this.currentEnvIntensity += (t.envIntensity - this.currentEnvIntensity) * k;
    if (this.scene.environment) {
      this.scene.environmentIntensity = this.currentEnvIntensity;
    }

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

    // 3. Anchor sky dome to camera & texel-snap sun shadow camera around rider
    this.skyDome.position.copy(cameraPos);

    const texelWorld = (this.shadowFrustumHalf * 2) / this.shadowMapSize;
    const snapX = Math.round(riderX / texelWorld) * texelWorld;
    const snapZ = Math.round(riderZ / texelWorld) * texelWorld;
    const shadowDirty =
      snapX !== this.lastSunSnapX ||
      snapZ !== this.lastSunSnapZ ||
      t.isGolden !== this.lastSunGolden;

    this.lastSunSnapX = snapX;
    this.lastSunSnapZ = snapZ;
    this.lastSunGolden = t.isGolden;

    this.sunLight.position.set(
      snapX + (t.isGolden ? -320 : 190),
      gy + (t.isGolden ? 130 : 320),
      snapZ + (t.isGolden ? 140 : 170),
    );
    this.sunLight.target.position.set(snapX, gy, snapZ);
    this.sunLight.target.updateMatrixWorld();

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
    if (
      this.scene.environment === this.envRT?.texture ||
      this.scene.environment === this.hdriRT?.texture
    ) {
      this.scene.environment = null;
    }
    this.envRT?.dispose();
    this.envRT = null;
    this.hdriRT?.dispose();
    this.hdriRT = null;
    this.hdriLoaded = false;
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

    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMat.dispose();
    this.precipPoints.geometry.dispose();
    this.precipMat.dispose();
    this.precipTexture?.dispose();
  }
}
