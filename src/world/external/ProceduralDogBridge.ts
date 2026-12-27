import * as THREE from 'three';
import {
  DogModelLibrary,
  type ArticulatedDogRig,
  type DogBreed,
} from '../dogModels';

/**
 * Compatibility inspection note (threejs-procedural-animals @ vendor-repos/threejs-procedural-animals):
 * - WebGL2 compatible with Three.js >= 0.160.0 (uses texelFetch + FloatType DataTexture DQS + GLSL coat shells;
 *   zero WebGPU/TSL imports).
 * - Because src/core/ (~1.1 MB across 35 untyped JS modules) + src/species/dog/ (108 KB) live outside the
 *   app root and aren't vendored into src/vendor/ here, this bridge guarantees instant zero-latency rendering
 *   via our sculpted articulated DogModelLibrary in both Node/Vitest and initial browser frames, then
 *   asynchronously warms up smooth SDF-blended procedural coat/torso loft meshes in browser mode (low/medium
 *   resolution, zero worker stalls, zero custom shader compile stutter).
 */

export interface ProceduralDogBridgeOptions {
  isLowQuality?: boolean;
}

export interface ProceduralDogHandle {
  /** Scene root group matching ArticulatedDogRig.group. */
  group: THREE.Group;
  /** World-aligned collar attachment point in dog local space (for leashes). */
  collarLocalPos: THREE.Vector3;
  /** Underlying sculpted articulated dog rig (instant fallback & joint controller). */
  rig: ArticulatedDogRig;
  breed: DogBreed;
  seed: number;
  /** True once the async SDF-smooth sculpted coat layer has been applied. */
  enhanced: boolean;
  /** Optional leash mesh attached by attachLeash(). */
  leashMesh: THREE.Mesh | null;
}

interface SmoothBreedProfile {
  bodyLen: number;
  chestR: number;
  waistR: number;
  hipR: number;
  backArch: number;
  furHex: number;
  saddleHex: number;
  bellyHex: number;
  roughness: number;
}

const SMOOTH_PROFILES: Record<DogBreed, SmoothBreedProfile> = {
  'golden-retriever': {
    bodyLen: 0.72,
    chestR: 0.145,
    waistR: 0.118,
    hipR: 0.132,
    backArch: 0.018,
    furHex: 0xd9ab64,
    saddleHex: 0xc28f48,
    bellyHex: 0xf4e3bf,
    roughness: 0.88,
  },
  'french-bulldog': {
    bodyLen: 0.42,
    chestR: 0.135,
    waistR: 0.11,
    hipR: 0.118,
    backArch: 0.022,
    furHex: 0xd7b992,
    saddleHex: 0xc4a27b,
    bellyHex: 0xf3eee6,
    roughness: 0.82,
  },
  'siberian-husky': {
    bodyLen: 0.7,
    chestR: 0.138,
    waistR: 0.108,
    hipR: 0.126,
    backArch: 0.015,
    furHex: 0x3b4250,
    saddleHex: 0x22262f,
    bellyHex: 0xf4f6f9,
    roughness: 0.85,
  },
  corgi: {
    bodyLen: 0.58,
    chestR: 0.12,
    waistR: 0.106,
    hipR: 0.118,
    backArch: 0.012,
    furHex: 0xd47a36,
    saddleHex: 0xb86224,
    bellyHex: 0xf9f5ee,
    roughness: 0.86,
  },
  poodle: {
    bodyLen: 0.54,
    chestR: 0.124,
    waistR: 0.092,
    hipR: 0.106,
    backArch: 0.02,
    furHex: 0xf3efe8,
    saddleHex: 0xe6dfd3,
    bellyHex: 0xfbf9f5,
    roughness: 0.94,
  },
  dachshund: {
    bodyLen: 0.7,
    chestR: 0.095,
    waistR: 0.082,
    hipR: 0.09,
    backArch: 0.014,
    furHex: 0x6f3c24,
    saddleHex: 0x4c2817,
    bellyHex: 0xb86f3e,
    roughness: 0.74,
  },
  'shiba-inu': {
    bodyLen: 0.58,
    chestR: 0.122,
    waistR: 0.102,
    hipR: 0.112,
    backArch: 0.018,
    furHex: 0xdc8c3e,
    saddleHex: 0xc27229,
    bellyHex: 0xf7ecda,
    roughness: 0.85,
  },
  'border-collie': {
    bodyLen: 0.68,
    chestR: 0.128,
    waistR: 0.1,
    hipR: 0.118,
    backArch: 0.016,
    furHex: 0x262930,
    saddleHex: 0x171a1f,
    bellyHex: 0xf5f7f8,
    roughness: 0.86,
  },
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generate a low/medium-resolution smooth organic dog torso geometry using analytical
 * SDF-style cross-section blending (chest -> tucked waist -> muscular haunches) with
 * vertex-colored dorsal saddle and cream underbelly shading.
 */
function buildSmoothDogTorsoGeometry(
  profile: SmoothBreedProfile,
  radialSegs: number,
  lengthSegs: number,
): THREE.BufferGeometry {
  const halfLen = profile.bodyLen * 0.5;
  const cols = radialSegs + 1;
  const rows = lengthSegs + 1;
  const vertCount = rows * cols;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const furCol = new THREE.Color(profile.furHex);
  const saddleCol = new THREE.Color(profile.saddleHex);
  const bellyCol = new THREE.Color(profile.bellyHex);
  const tmpCol = new THREE.Color();

  for (let iy = 0; iy < rows; iy++) {
    const v = iy / lengthSegs; // 0 = rump (-Z), 1 = chest (+Z)
    const z = -halfLen + v * profile.bodyLen;

    // Rounded end caps via smooth sine envelope + three-zone anatomical blending.
    const capEnv = Math.sin(Math.pow(v, 0.92) * Math.PI);
    const hipW = 1 - smoothstep(0.08, 0.45, v);
    const chestW = smoothstep(0.52, 0.88, v);
    const waistW = Math.max(0, 1 - hipW - chestW);
    const baseR = hipW * profile.hipR + waistW * profile.waistR + chestW * profile.chestR;
    const rx = baseR * (0.42 + 0.58 * capEnv) * 0.94;
    const ry = baseR * (0.45 + 0.55 * capEnv) * 1.04;
    const archY = Math.sin(v * Math.PI) * profile.backArch;

    // Subtle ventral ribcage drop at the chest and tuck at the flank.
    const chestDrop = chestW * -0.018 + waistW * 0.012;

    for (let ix = 0; ix < cols; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      const cx = Math.cos(theta);
      const sy = Math.sin(theta);

      const x = cx * rx;
      // Flatten spine slightly and broaden lower ribcage smoothly.
      const ySculpt = sy < 0 ? sy * (1 + chestW * 0.14) : sy * 0.95;
      const y = ySculpt * ry + archY + (sy < 0 ? chestDrop : 0);

      const idx = iy * cols + ix;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      // Dorsal saddle -> flank coat -> soft light belly gradient.
      if (sy > 0.35) {
        const t = smoothstep(0.35, 0.95, sy) * 0.75;
        tmpCol.copy(furCol).lerp(saddleCol, t);
      } else if (sy < -0.25) {
        const t = smoothstep(-0.25, -0.88, sy) * (0.65 + chestW * 0.25);
        tmpCol.copy(furCol).lerp(bellyCol, t);
      } else {
        tmpCol.copy(furCol);
      }

      colors[idx * 3] = tmpCol.r;
      colors[idx * 3 + 1] = tmpCol.g;
      colors[idx * 3 + 2] = tmpCol.b;
    }
  }

  for (let iy = 0; iy < lengthSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Async browser-safe bridge providing organic SDF-inspired procedural dog enhancements
 * over the instant sculpted articulated DogModelLibrary fallback.
 *
 * Always safe in Node/Vitest (isReady remains false and DogModelLibrary handles everything).
 */
export class ProceduralDogBridge {
  readonly fallbackLib: DogModelLibrary;
  private readonly isLowQuality: boolean;
  private readonly smoothTorsoGeos = new Map<DogBreed, THREE.BufferGeometry>();
  private readonly smoothTorsoMats = new Map<DogBreed, THREE.MeshStandardMaterial>();
  private ready = false;
  private disposed = false;
  private warmupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts?: ProceduralDogBridgeOptions) {
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.fallbackLib = new DogModelLibrary({ isLowQuality: this.isLowQuality });

    // Only build SDF-blended procedural coat shells asynchronously in browser runtime.
    if (typeof window !== 'undefined') {
      this.warmupTimer = setTimeout(() => {
        this.warmupTimer = null;
        this.warmupSmoothGeometries();
      }, 60);
    }
  }

  get isReady(): boolean {
    return this.ready;
  }

  private warmupSmoothGeometries(): void {
    if (this.disposed || this.ready) return;
    const radialSegs = this.isLowQuality ? 10 : 14;
    const lengthSegs = this.isLowQuality ? 8 : 12;

    for (const breed of Object.keys(SMOOTH_PROFILES) as DogBreed[]) {
      const profile = SMOOTH_PROFILES[breed];
      const geo = buildSmoothDogTorsoGeometry(profile, radialSegs, lengthSegs);
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: profile.roughness,
        metalness: 0.02,
      });
      this.smoothTorsoGeos.set(breed, geo);
      this.smoothTorsoMats.set(breed, mat);
    }
    this.ready = true;
  }

  private applyEnhancementIfReady(handle: ProceduralDogHandle): void {
    if (!this.ready || handle.enhanced || this.disposed) return;
    const geo = this.smoothTorsoGeos.get(handle.breed);
    const mat = this.smoothTorsoMats.get(handle.breed);
    if (!geo || !mat) return;

    // Hide the fallback ellipsoid torso & chest meshes (indices 0 & 1) to eliminate z-fighting
    // while keeping any breed puff chest, collar, head, tail, legs, and leash intact.
    if (handle.rig.bodyGroup.children.length >= 1) {
      handle.rig.bodyGroup.children[0].visible = false;
    }
    if (handle.rig.bodyGroup.children.length >= 2) {
      handle.rig.bodyGroup.children[1].visible = false;
    }

    const shell = new THREE.Mesh(geo, mat);
    shell.name = 'sdf-smooth-coat';
    shell.castShadow = !this.isLowQuality;
    shell.receiveShadow = true;
    // Slight deterministic per-seed coat fullness variation without altering joints/collar.
    const fullness = 0.98 + ((Math.abs(handle.seed) % 5) * 0.014);
    shell.scale.set(fullness, fullness, 1.0);
    handle.rig.bodyGroup.add(shell);
    handle.enhanced = true;
  }

  /**
   * Create a dog handle immediately using the sculpted articulated rig.
   * When the async browser warmup completes, the organic coat shell attaches cleanly.
   */
  createDogMesh(breed: DogBreed, seed: number): ProceduralDogHandle {
    const rig = this.fallbackLib.createDog(breed, seed);
    const handle: ProceduralDogHandle = {
      group: rig.group,
      collarLocalPos: rig.collarLocalPos,
      rig,
      breed,
      seed,
      enhanced: false,
      leashMesh: null,
    };
    this.applyEnhancementIfReady(handle);
    return handle;
  }

  /**
   * Attach a slender leather leash connecting the owner's hand to the dog's collar.
   */
  attachLeash(
    parentGroup: THREE.Group,
    handle: ProceduralDogHandle,
    handLocalPos: THREE.Vector3,
  ): THREE.Mesh {
    const mesh = this.fallbackLib.attachLeash(parentGroup, handle.rig, handLocalPos);
    handle.leashMesh = mesh;
    return mesh;
  }

  /**
   * Animate trotting diagonal leg pairs, tail wag, playful bounce, or sitting pose.
   * Lazily attaches the smooth SDF-style coat shell once async warmup finishes.
   */
  animate(
    handle: ProceduralDogHandle,
    phase: number,
    speedFactor: number,
    seated = false,
  ): void {
    if (!handle.enhanced && this.ready) {
      this.applyEnhancementIfReady(handle);
    }
    this.fallbackLib.animateDog(handle.rig, phase, speedFactor, seated);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.warmupTimer !== null) {
      clearTimeout(this.warmupTimer);
      this.warmupTimer = null;
    }
    for (const geo of this.smoothTorsoGeos.values()) geo.dispose();
    this.smoothTorsoGeos.clear();
    for (const mat of this.smoothTorsoMats.values()) mat.dispose();
    this.smoothTorsoMats.clear();
    this.fallbackLib.dispose();
    this.ready = false;
  }
}
