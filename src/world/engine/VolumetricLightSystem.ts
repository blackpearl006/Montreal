/**
 * VolumetricLightSystem — <= 4 draw calls additive volumetric light shafts & mist cones.
 *
 * Draw call budget (strictly <= 4 on desktop high/medium, 2 on mobile/low):
 *   1. InstancedMesh (max 53 instances): up to 48 nearest streetlamp warm mist cones
 *      + 5 subtle upward volumetric landmark beams (Mount Royal Cross, Notre-Dame twin towers,
 *      Clock Tower, Biosphère). Hidden on mobile/low.
 *   2. Mesh: Place Ville Marie 4-way rotating sky searchlight at (-46.8, terrainY+188, 366.7).
 *   3. InstancedMesh (8 instances): golden-hour / low-sun crepuscular sun shafts around rider vista
 *      modulated by camera-to-sun alignment. Hidden on mobile/low.
 *   4. Mesh: BIXI headlamp volumetric beam cone at twilight/night/rain.
 *
 * All cones use AdditiveBlending, depthWrite: false, smooth view-normal Fresnel edge fade,
 * vertical & distance attenuation, and slow animated 3D mist noise.
 * 100% Node/Vitest safe when `document`/`window` are undefined.
 */
import * as THREE from 'three';
import type { RoadSegmentIndex } from '../chunkConstants';

export type VolumetricMoodKey = 'day' | 'golden' | 'blue-hour' | 'rain' | 'night' | 'snow';

export interface VolumetricUpdateInput {
  dt: number;
  timeSec: number;
  mood: VolumetricMoodKey;
  twilight: number;
  riderX: number;
  riderY: number;
  riderZ: number;
  riderHeadingRad: number;
  riderGrade: number;
  camera: THREE.PerspectiveCamera;
  sunDirection: THREE.Vector3;
  roads: readonly RoadSegmentIndex[];
  sampleHeight: (x: number, z: number) => number;
  reducedMotion?: boolean;
  fullQuality?: boolean;
}

const MAX_STREETLAMPS = 48;
const LANDMARK_BEAM_COUNT = 5;
const TOTAL_POOL_INSTANCES = MAX_STREETLAMPS + LANDMARK_BEAM_COUNT;
const SUN_SHAFT_COUNT = 8;

const PVM_X = -46.8;
const PVM_Z = 366.7;
const PVM_HEIGHT_OFFSET = 188;

interface StaticLandmarkBeam {
  x: number;
  z: number;
  heightOffset: number;
  beamLength: number;
  beamRadius: number;
  colorHex: number;
  intensity: number;
}

const STATIC_LANDMARK_BEAMS: readonly StaticLandmarkBeam[] = [
  // Mount Royal Cross (-1544.8, -433.4)
  { x: -1544.8, z: -433.4, heightOffset: 6.0, beamLength: 92, beamRadius: 12, colorHex: 0xfff0d2, intensity: 0.24 },
  // Notre-Dame Basilica twin Gothic towers (919.9, 58.8)
  { x: 919.9 - 10.5, z: 58.8, heightOffset: 58.0, beamLength: 64, beamRadius: 9, colorHex: 0xd4e4ff, intensity: 0.20 },
  { x: 919.9 + 10.5, z: 58.8, heightOffset: 58.0, beamLength: 64, beamRadius: 9, colorHex: 0xd4e4ff, intensity: 0.20 },
  // Old Port Clock Tower (1732.0, -800.2)
  { x: 1732.0, z: -800.2, heightOffset: 38.0, beamLength: 58, beamRadius: 8, colorHex: 0xffe4b8, intensity: 0.22 },
  // Buckminster Fuller Biosphère (2853.4, -1009.8 — reconciled with OSM/LANDMARKS_30)
  { x: 2853.4, z: -1009.8, heightOffset: 24.0, beamLength: 76, beamRadius: 24, colorHex: 0x99d6ff, intensity: 0.18 },
];

const VOL_VERTEX_SHADER = /* glsl */ `
varying vec3 vVolNormalV;
varying vec3 vVolViewPos;
varying vec3 vVolWorldPos;
varying vec2 vVolUv;
varying vec3 vInstColor;

void main() {
  vVolUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vInstColor = instanceColor;
  #else
    vInstColor = vec3(1.0);
  #endif

  vec4 localPos = vec4(position, 1.0);
  vec3 localNorm = normal;
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    localNorm = mat3(instanceMatrix) * localNorm;
  #endif

  vec4 worldPos = modelMatrix * localPos;
  vec4 mvPos = viewMatrix * worldPos;
  vVolWorldPos = worldPos.xyz;
  vVolViewPos = -mvPos.xyz;
  vVolNormalV = normalize(mat3(viewMatrix) * mat3(modelMatrix) * localNorm);
  gl_Position = projectionMatrix * mvPos;
}
`;

const VOL_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uNoiseAmp;
uniform float uPower;
uniform float uFlipAxial;

varying vec3 vVolNormalV;
varying vec3 vVolViewPos;
varying vec3 vVolWorldPos;
varying vec2 vVolUv;
varying vec3 vInstColor;

float volHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float volNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(volHash31(i), volHash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(volHash31(i + vec3(0.0, 1.0, 0.0)), volHash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(volHash31(i + vec3(0.0, 0.0, 1.0)), volHash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(volHash31(i + vec3(0.0, 1.0, 1.0)), volHash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

void main() {
  float dist = length(vVolViewPos);
  vec3 vDir = vVolViewPos / max(dist, 0.001);
  float edge = pow(abs(dot(normalize(vVolNormalV), vDir)), uPower);

  // Normalized axial t: 0.0 at light source apex, 1.0 at far flared end
  float t = mix(1.0 - vVolUv.y, vVolUv.y, uFlipAxial);
  float vert = smoothstep(0.0, 0.09, t) * pow(smoothstep(0.96, 0.12, t), 1.75);
  // Subtle near-camera and far-distance fade so cones never pop or hard-clip
  float dFade = smoothstep(uFadeNear, uFadeNear + 6.0, dist) * (1.0 - smoothstep(uFadeFar * 0.72, uFadeFar, dist));

  // Slow animated 3D mist noise
  vec3 np = vVolWorldPos * 0.045 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.06);
  float mist = mix(1.0, 0.62 + 0.76 * volNoise3(np), uNoiseAmp);

  float alpha = edge * vert * dFade * mist * uOpacity;
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(uColor * vInstColor, alpha);
}
`;

function createVolumetricMaterial(opts: {
  color: number;
  opacity: number;
  fadeNear: number;
  fadeFar: number;
  noiseAmp: number;
  power?: number;
  flipAxial?: boolean;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(opts.color) },
      uOpacity: { value: opts.opacity },
      uTime: { value: 0 },
      uFadeNear: { value: opts.fadeNear },
      uFadeFar: { value: opts.fadeFar },
      uNoiseAmp: { value: opts.noiseAmp },
      uPower: { value: opts.power ?? 2.1 },
      uFlipAxial: { value: opts.flipAxial ? 1.0 : 0.0 },
    },
    vertexShader: VOL_VERTEX_SHADER,
    fragmentShader: VOL_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
}

function buildPvmFourWayGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const template = new THREE.CylinderGeometry(18, 2.8, 380, 12, 1, true);
  // Pivot at bottom apex (y=0), extend outward/upward along +Y then tilt outward
  template.translate(0, 190, 0);
  template.rotateX(Math.PI / 2 - 0.14);

  const tPos = template.attributes.position as THREE.BufferAttribute;
  const tNorm = template.attributes.normal as THREE.BufferAttribute;
  const tUv = template.attributes.uv as THREE.BufferAttribute;
  const tIdx = template.index;
  const m = new THREE.Matrix4();
  const nMat = new THREE.Matrix3();
  const v = new THREE.Vector3();

  for (let arm = 0; arm < 4; arm++) {
    const yaw = (arm * Math.PI) / 2;
    m.makeRotationY(yaw);
    nMat.getNormalMatrix(m);
    const baseOffset = pos.length / 3;

    for (let i = 0; i < tPos.count; i++) {
      v.fromBufferAttribute(tPos, i).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(tNorm, i).applyMatrix3(nMat).normalize();
      norm.push(v.x, v.y, v.z);
      uvs.push(tUv.getX(i), tUv.getY(i));
    }
    if (tIdx) {
      for (let i = 0; i < tIdx.count; i++) {
        indices.push(baseOffset + tIdx.getX(i));
      }
    }
  }
  template.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

interface LampCandidate {
  x: number;
  z: number;
  distSq: number;
}

export class VolumetricLightSystem {
  readonly group = new THREE.Group();

  // Draw call 1: streetlamp mist cones + static upward landmark beams
  private readonly lampPoolMesh: THREE.InstancedMesh;
  private readonly lampPoolMat: THREE.ShaderMaterial;
  private readonly lampConeGeo: THREE.CylinderGeometry;
  private activeLampCount = 0;

  // Draw call 2: Place Ville Marie 4-way rotating sky searchlight
  private readonly pvmBeamMesh: THREE.Mesh;
  private readonly pvmBeamMat: THREE.ShaderMaterial;
  private readonly pvmBeamGeo: THREE.BufferGeometry;

  // Draw call 3: Golden-hour / low-sun crepuscular sun shafts
  private readonly sunShaftMesh: THREE.InstancedMesh;
  private readonly sunShaftMat: THREE.ShaderMaterial;
  private readonly sunShaftGeo: THREE.CylinderGeometry;

  // Draw call 4: BIXI headlamp volumetric beam cone
  private readonly headlampMesh: THREE.Mesh;
  private readonly headlampMat: THREE.ShaderMaterial;
  private readonly headlampGeo: THREE.CylinderGeometry;

  private lastLampQueryPos = { x: 1e9, z: 1e9 };
  private lastRoadsCount = -1;
  private landmarkPositionsBaked = false;
  private pvmPositioned = false;
  private pvmAngle = 0.25;
  private fullQuality = true;
  private _visibleBeamCount = 0;
  private disposed = false;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpCamFwd = new THREE.Vector3();
  private readonly lampCandidates: LampCandidate[] = [];

  constructor() {
    this.group.name = 'volumetric-light-system';

    // Unit downward cone: top radius 0.08 at y=0, bottom radius 1.0 at y=-1 (flipped smoothly per instance)
    this.lampConeGeo = new THREE.CylinderGeometry(0.12, 1.0, 1.0, 12, 1, true);
    this.lampConeGeo.translate(0, -0.5, 0);
    this.lampPoolMat = createVolumetricMaterial({
      color: 0xffffff,
      opacity: 0.45,
      fadeNear: 2.0,
      fadeFar: 320,
      noiseAmp: 0.35,
      power: 2.2,
    });
    this.lampPoolMesh = new THREE.InstancedMesh(
      this.lampConeGeo,
      this.lampPoolMat,
      TOTAL_POOL_INSTANCES,
    );
    this.lampPoolMesh.frustumCulled = false;
    this.lampPoolMesh.renderOrder = 6;
    this.lampPoolMesh.visible = false;
    // Initialize instanceColor buffer safely before first draw
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < TOTAL_POOL_INSTANCES; i++) {
      this.lampPoolMesh.setColorAt(i, white);
      this.lampPoolMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    }
    this.lampPoolMesh.count = 0;
    this.group.add(this.lampPoolMesh);

    // Draw call 2: Place Ville Marie 4-way rotating sky searchlight
    this.pvmBeamGeo = buildPvmFourWayGeometry();
    this.pvmBeamMat = createVolumetricMaterial({
      color: 0xeef5ff,
      opacity: 0.24,
      fadeNear: 20,
      fadeFar: 3200,
      noiseAmp: 0.28,
      power: 2.45,
      flipAxial: true,
    });
    this.pvmBeamMesh = new THREE.Mesh(this.pvmBeamGeo, this.pvmBeamMat);
    this.pvmBeamMesh.frustumCulled = false;
    this.pvmBeamMesh.renderOrder = 7;
    this.pvmBeamMesh.visible = false;
    this.group.add(this.pvmBeamMesh);

    // Draw call 3: Golden-hour crepuscular sun shafts
    this.sunShaftGeo = new THREE.CylinderGeometry(4.5, 22.0, 220, 10, 1, true);
    this.sunShaftMat = createVolumetricMaterial({
      color: 0xffd292,
      opacity: 0.14,
      fadeNear: 12,
      fadeFar: 1100,
      noiseAmp: 0.42,
      power: 1.9,
    });
    this.sunShaftMesh = new THREE.InstancedMesh(this.sunShaftGeo, this.sunShaftMat, SUN_SHAFT_COUNT);
    this.sunShaftMesh.frustumCulled = false;
    this.sunShaftMesh.renderOrder = 5;
    this.sunShaftMesh.visible = false;
    for (let i = 0; i < SUN_SHAFT_COUNT; i++) {
      this.sunShaftMesh.setColorAt(i, white);
    }
    this.group.add(this.sunShaftMesh);

    // Draw call 4: BIXI headlamp volumetric beam cone
    this.headlampGeo = new THREE.CylinderGeometry(0.11, 1.85, 11.5, 12, 1, true);
    // Pivot at front lamp aperture (y=0), extend forward along -Z
    this.headlampGeo.translate(0, -5.75, 0);
    this.headlampGeo.rotateX(Math.PI / 2);
    this.headlampMat = createVolumetricMaterial({
      color: 0xfff3d8,
      opacity: 0.22,
      fadeNear: 0.4,
      fadeFar: 90,
      noiseAmp: 0.28,
      power: 2.15,
    });
    this.headlampMesh = new THREE.Mesh(this.headlampGeo, this.headlampMat);
    this.headlampMesh.frustumCulled = false;
    this.headlampMesh.renderOrder = 8;
    this.headlampMesh.visible = false;
    this.group.add(this.headlampMesh);
  }

  setFullQuality(full: boolean): void {
    this.fullQuality = full;
  }

  getVisibleBeamCount(): number {
    return this._visibleBeamCount;
  }

  getDrawCallCount(): number {
    return (
      (this.lampPoolMesh.visible ? 1 : 0) +
      (this.pvmBeamMesh.visible ? 1 : 0) +
      (this.sunShaftMesh.visible ? 1 : 0) +
      (this.headlampMesh.visible ? 1 : 0)
    );
  }

  private queryStreetlamps(
    roads: readonly RoadSegmentIndex[],
    riderX: number,
    riderZ: number,
    sampleHeight: (x: number, z: number) => number,
    lampStrength: number,
    landmarkStrength: number,
  ): void {
    this.lastLampQueryPos.x = riderX;
    this.lastLampQueryPos.z = riderZ;
    this.lastRoadsCount = roads.length;

    const candidates = this.lampCandidates;
    candidates.length = 0;

    // Sample deterministic streetlamp posts along nearby roads (<= 170m around rider)
    const maxDistSq = 170 * 170;
    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      if (seg.kind > 2) continue;
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;

      const midX = (seg.x1 + seg.x2) * 0.5;
      const midZ = (seg.z1 + seg.z2) * 0.5;
      if ((midX - riderX) * (midX - riderX) + (midZ - riderZ) * (midZ - riderZ) > (maxDistSq + len * len * 0.35)) {
        continue;
      }

      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const offset = (seg.widthM || 9) * 0.5 + 0.8;
      const spacing = seg.kind === 0 ? 28 : seg.kind === 1 ? 30 : 34;
      const count = Math.min(4, Math.floor(len / spacing));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const side = (k + i) % 2 === 0 ? 1 : -1;
        const lx = seg.x1 + dx * t + nx * offset * side;
        const lz = seg.z1 + dz * t + nz * offset * side;
        const dSq = (lx - riderX) * (lx - riderX) + (lz - riderZ) * (lz - riderZ);
        if (dSq <= maxDistSq) {
          candidates.push({ x: lx, z: lz, distSq: dSq });
        }
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    const lampCount = Math.min(MAX_STREETLAMPS, candidates.length);
    this.activeLampCount = lampCount;
    let idx = 0;

    // Warm sodium/amber-LED Montreal streetlamp cones
    this.tmpColor.setHex(0xffbe74).multiplyScalar(lampStrength);
    this.tmpQuat.identity();

    for (let i = 0; i < lampCount; i++) {
      const c = candidates[i];
      const gy = sampleHeight(c.x, c.z);
      this.tmpPos.set(c.x, gy + 7.2, c.z);
      this.tmpScale.set(3.4, 7.6, 3.4);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.lampPoolMesh.setMatrixAt(idx, this.tmpMat);
      this.lampPoolMesh.setColorAt(idx, this.tmpColor);
      idx++;
    }

    // 5 upward volumetric landmark beams (flipped upside down so cone flares upward!)
    this.tmpQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    for (let i = 0; i < LANDMARK_BEAM_COUNT; i++) {
      const lm = STATIC_LANDMARK_BEAMS[i];
      const gy = sampleHeight(lm.x, lm.z);
      this.tmpPos.set(lm.x, gy + lm.heightOffset, lm.z);
      this.tmpScale.set(lm.beamRadius, lm.beamLength, lm.beamRadius);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.lampPoolMesh.setMatrixAt(idx, this.tmpMat);
      this.tmpColor.setHex(lm.colorHex).multiplyScalar(lm.intensity * landmarkStrength);
      this.lampPoolMesh.setColorAt(idx, this.tmpColor);
      idx++;
    }

    this.lampPoolMesh.count = idx;
    this.lampPoolMesh.instanceMatrix.needsUpdate = true;
    if (this.lampPoolMesh.instanceColor) {
      this.lampPoolMesh.instanceColor.needsUpdate = true;
    }
    this.landmarkPositionsBaked = true;
  }

  update(input: VolumetricUpdateInput): void {
    if (this.disposed) return;

    const { dt, timeSec, mood, twilight, riderX, riderY, riderZ, riderHeadingRad, riderGrade, camera, sunDirection, roads, sampleHeight } = input;
    const reduced = Boolean(input.reducedMotion);
    const full = input.fullQuality !== undefined ? input.fullQuality : this.fullQuality;

    // 1. Place Ville Marie 4-way rotating sky searchlight
    if (!this.pvmPositioned) {
      const pvmY = sampleHeight(PVM_X, PVM_Z) + PVM_HEIGHT_OFFSET;
      this.pvmBeamMesh.position.set(PVM_X, pvmY, PVM_Z);
      this.pvmPositioned = true;
    }
    const pvmVis = mood === 'night' ? 0.24 : mood === 'blue-hour' ? 0.16 : mood === 'rain' ? 0.08 : twilight > 0.45 ? 0.14 : 0;
    this.pvmBeamMesh.visible = pvmVis > 0.01;
    if (this.pvmBeamMesh.visible) {
      if (!reduced) this.pvmAngle += dt * 0.22;
      this.pvmBeamMesh.rotation.y = this.pvmAngle;
      this.pvmBeamMat.uniforms.uOpacity.value = pvmVis;
      this.pvmBeamMat.uniforms.uTime.value = timeSec;
    }

    // 2. Streetlamp mist cones + static upward landmark beams (desktop high/medium)
    const lampStrength =
      mood === 'rain' ? 0.62 :
      mood === 'night' ? 0.52 :
      mood === 'blue-hour' ? 0.44 :
      mood === 'snow' ? 0.36 :
      mood === 'golden' ? 0.16 :
      0;
    const landmarkStrength =
      mood === 'night' ? 1.0 :
      mood === 'blue-hour' ? 0.72 :
      mood === 'rain' ? 0.45 :
      mood === 'golden' ? 0.2 :
      0;

    const showPool = full && (lampStrength > 0.01 || landmarkStrength > 0.01);
    this.lampPoolMesh.visible = showPool;
    if (showPool) {
      const moved = Math.hypot(riderX - this.lastLampQueryPos.x, riderZ - this.lastLampQueryPos.z);
      if (!this.landmarkPositionsBaked || moved > 20 || roads.length !== this.lastRoadsCount) {
        this.queryStreetlamps(roads, riderX, riderZ, sampleHeight, 1.0, 1.0);
      }
      this.lampPoolMat.uniforms.uOpacity.value = Math.max(lampStrength, landmarkStrength * 0.48) * 0.55;
      this.lampPoolMat.uniforms.uTime.value = timeSec;
    }

    // 3. Golden-hour / low-sun crepuscular sun shafts (desktop high/medium)
    const isLowSun = mood === 'golden' || mood === 'blue-hour';
    camera.getWorldDirection(this.tmpCamFwd);
    const sunAlign = Math.max(0, this.tmpCamFwd.dot(sunDirection));
    const shaftOpacity = full && isLowSun ? (mood === 'golden' ? 0.15 : 0.08) * (0.35 + 0.65 * sunAlign * sunAlign) : 0;
    this.sunShaftMesh.visible = shaftOpacity > 0.012;
    if (this.sunShaftMesh.visible) {
      this.tmpDir.copy(sunDirection).normalize();
      this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpDir);
      this.sunShaftMat.uniforms.uColor.value.setHex(mood === 'golden' ? 0xffcb80 : 0xc89ab8);
      this.sunShaftMat.uniforms.uOpacity.value = shaftOpacity;
      this.sunShaftMat.uniforms.uTime.value = timeSec;

      for (let i = 0; i < SUN_SHAFT_COUNT; i++) {
        const ang = (i / SUN_SHAFT_COUNT) * Math.PI * 1.1 - Math.PI * 0.55;
        const r = 95 + (i % 3) * 58;
        const sx = riderX + Math.sin(ang + Math.atan2(this.tmpDir.x, this.tmpDir.z)) * r;
        const sz = riderZ + Math.cos(ang + Math.atan2(this.tmpDir.x, this.tmpDir.z)) * r;
        const sy = sampleHeight(sx, sz) + 72 + (i % 2) * 28;
        this.tmpPos.set(sx, sy, sz);
        this.tmpScale.set(0.75 + (i % 3) * 0.35, 1.0, 0.75 + (i % 3) * 0.35);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.sunShaftMesh.setMatrixAt(i, this.tmpMat);
      }
      this.sunShaftMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. BIXI headlamp volumetric beam cone (always enabled at twilight/night/rain)
    const lampConeOpacity =
      mood === 'night' ? 0.24 :
      mood === 'rain' ? 0.20 :
      mood === 'blue-hour' ? 0.16 :
      twilight > 0.5 ? 0.14 :
      0;
    this.headlampMesh.visible = lampConeOpacity > 0.01;
    if (this.headlampMesh.visible) {
      const fwdX = Math.sin(riderHeadingRad);
      const fwdZ = -Math.cos(riderHeadingRad);
      this.headlampMesh.position.set(riderX + fwdX * 0.92, riderY + 0.96, riderZ + fwdZ * 0.92);
      // Slight downward tilt matching bike headlamp aiming onto asphalt
      this.headlampMesh.rotation.set(Math.atan(riderGrade) * 0.8 - 0.10, -riderHeadingRad, 0, 'YXZ');
      this.headlampMat.uniforms.uOpacity.value = lampConeOpacity;
      this.headlampMat.uniforms.uTime.value = timeSec;
    }

    this._visibleBeamCount =
      (this.lampPoolMesh.visible ? this.activeLampCount + LANDMARK_BEAM_COUNT : 0) +
      (this.pvmBeamMesh.visible ? 4 : 0) +
      (this.sunShaftMesh.visible ? SUN_SHAFT_COUNT : 0) +
      (this.headlampMesh.visible ? 1 : 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.lampConeGeo.dispose();
    this.lampPoolMat.dispose();
    this.pvmBeamGeo.dispose();
    this.pvmBeamMat.dispose();
    this.sunShaftGeo.dispose();
    this.sunShaftMat.dispose();
    this.headlampGeo.dispose();
    this.headlampMat.dispose();
    this.group.clear();
  }
}
