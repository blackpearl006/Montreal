/**
 * PlanarReflectionSystem — Desktop-only mirrored virtual PerspectiveCamera planar reflections
 * with Lengyel oblique near-plane clipping for wet Montréal streets.
 *
 * - Renders into a low-overhead WebGLRenderTarget (0.35x viewport, clamped max 640x360,
 *   LinearFilter, no MSAA, no mipmaps, zero shadow-map recomputation during reflection pass).
 * - Dynamically anchors to riderGroundY on flat/gently-sloped streets (|slope| < 0.045, y < 72m)
 *   and smoothly fades to 0 on steep Mount Royal hills.
 * - Skips the render pass completely (0 ms) on mobile, low quality tier, or when strength < 0.015.
 * - Hides ground/road/sidewalk/water surfaces during the reflection pass to prevent self-reflection.
 * - 100% Node/Vitest safe when `document`/`window` are undefined.
 */
import * as THREE from 'three';

export type PlanarMoodKey = 'day' | 'golden' | 'blue-hour' | 'rain' | 'night' | 'snow';

export interface PlanarReflectionInput {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  riderX: number;
  riderZ: number;
  riderGroundY: number;
  sampleHeight: (x: number, z: number) => number;
  mood: PlanarMoodKey;
  /** Objects to hide strictly during the reflection render pass (ground, water, volumetric beams). */
  alwaysHide?: readonly THREE.Object3D[];
  /** Root whose meshes using road/sidewalk/rev/canal materials should be hidden during reflection pass. */
  chunksRoot?: THREE.Object3D;
  /** Materials whose meshes must not self-reflect in the planar pass. */
  excludeMaterials?: ReadonlySet<THREE.Material>;
  timeSec?: number;
}

export interface PlanarReflectionStats {
  enabled: boolean;
  didRender: boolean;
  strength: number;
  planeY: number;
  slope: number;
  targetWidth: number;
  targetHeight: number;
}

const MAX_TARGET_W = 640;
const MAX_TARGET_H = 360;
const MIN_TARGET_DIM = 64;
const RESOLUTION_SCALE = 0.35;
const MIN_ACTIVE_STRENGTH = 0.015;
const CLIP_BIAS = 0.002;

/** Pure helper returning mood-driven base planar reflection intensity. */
export function getPlanarMoodStrength(mood: PlanarMoodKey): number {
  switch (mood) {
    case 'rain':
      return 0.92;
    case 'night':
      return 0.56;
    case 'blue-hour':
      return 0.46;
    case 'golden':
      return 0.24;
    case 'snow':
      return 0.16;
    case 'day':
    default:
      return 0.0;
  }
}

/** Pure smoothstep helper (matches GLSL smoothstep). */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure helper computing terrain slope and fade attenuation for planar reflection anchoring.
 * Fades smoothly to 0 as |slope| approaches 0.045 or groundY approaches 72m (Mount Royal hills).
 */
export function computePlanarStrength(
  mood: PlanarMoodKey,
  groundY: number,
  slope: number,
  camHeightAbovePlane: number,
): number {
  const base = getPlanarMoodStrength(mood);
  if (base <= 0) return 0;
  const slopeFade = 1 - smoothstep(0.025, 0.045, Math.abs(slope));
  const elevFade = 1 - smoothstep(56, 72, groundY);
  const camFade = smoothstep(0.25, 0.95, camHeightAbovePlane);
  return base * slopeFade * elevFade * camFade;
}

/**
 * Pure helper clamping planar reflection target dimensions to 0.35x viewport, max 640x360.
 */
export function computePlanarTargetSize(
  viewportWidth: number,
  viewportHeight: number,
): { width: number; height: number } {
  const rawW = Math.round(Math.max(1, viewportWidth) * RESOLUTION_SCALE);
  const rawH = Math.round(Math.max(1, viewportHeight) * RESOLUTION_SCALE);
  const aspect = rawW / Math.max(1, rawH);
  let width = Math.min(MAX_TARGET_W, Math.max(MIN_TARGET_DIM, rawW));
  let height = Math.min(MAX_TARGET_H, Math.max(MIN_TARGET_DIM, rawH));
  if (rawW > MAX_TARGET_W || rawH > MAX_TARGET_H) {
    const scale = Math.min(MAX_TARGET_W / rawW, MAX_TARGET_H / rawH);
    width = Math.max(MIN_TARGET_DIM, Math.round(rawW * scale));
    height = Math.max(MIN_TARGET_DIM, Math.round(rawH * scale));
  } else if (!Number.isFinite(aspect)) {
    width = MIN_TARGET_DIM;
    height = MIN_TARGET_DIM;
  }
  return { width, height };
}

/**
 * Applies Lengyel's oblique near-plane clipping modification to a PerspectiveCamera projection matrix
 * so geometry below `planeWorld` is clipped by the GPU during the mirrored reflection pass.
 */
export function applyObliqueNearPlane(
  virtualCamera: THREE.PerspectiveCamera,
  planeWorld: THREE.Plane,
  tmpClipPlane: THREE.Plane,
  tmpQ: THREE.Vector4,
  tmpC: THREE.Vector4,
  clipBias = CLIP_BIAS,
): void {
  tmpClipPlane.copy(planeWorld).applyMatrix4(virtualCamera.matrixWorldInverse);
  tmpC.set(
    tmpClipPlane.normal.x,
    tmpClipPlane.normal.y,
    tmpClipPlane.normal.z,
    tmpClipPlane.constant,
  );

  const el = virtualCamera.projectionMatrix.elements;
  tmpQ.x = (Math.sign(tmpC.x) + el[8]) / el[0];
  tmpQ.y = (Math.sign(tmpC.y) + el[9]) / el[5];
  tmpQ.z = -1.0;
  tmpQ.w = (1.0 + el[10]) / el[14];

  const denom = tmpC.dot(tmpQ);
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-6) return;

  tmpC.multiplyScalar(2.0 / denom);
  el[2] = tmpC.x;
  el[6] = tmpC.y;
  el[10] = tmpC.z + 1.0 - clipBias;
  el[14] = tmpC.w;
}

export class PlanarReflectionSystem {
  private target: THREE.WebGLRenderTarget | null = null;
  private targetW = 0;
  private targetH = 0;
  private enabled = false;
  private smoothedStrength = 0;
  private _didRenderLastFrame = false;
  private _lastPlaneY = 0;
  private _lastSlope = 0;
  private disposed = false;

  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly planeWorld = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly tmpClipPlane = new THREE.Plane();
  private readonly tmpQ = new THREE.Vector4();
  private readonly tmpC = new THREE.Vector4();
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpCamFwd = new THREE.Vector3();
  private readonly tmpCamUp = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpDrawingSize = new THREE.Vector2(1, 1);
  private readonly hiddenBuffer: THREE.Object3D[] = [];

  get texture(): THREE.Texture | null {
    return this.target ? this.target.texture : null;
  }

  get isEnabled(): boolean {
    return this.enabled && !this.disposed;
  }

  get didRenderLastFrame(): boolean {
    return this._didRenderLastFrame;
  }

  get strength(): number {
    return this.smoothedStrength;
  }

  get drawingWidth(): number {
    return this.tmpDrawingSize.x;
  }

  get drawingHeight(): number {
    return this.tmpDrawingSize.y;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.smoothedStrength = 0;
      this._didRenderLastFrame = false;
    }
  }

  private ensureTarget(viewportWidth: number, viewportHeight: number): THREE.WebGLRenderTarget {
    const { width, height } = computePlanarTargetSize(viewportWidth, viewportHeight);
    if (!this.target || this.targetW !== width || this.targetH !== height) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(width, height, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
        generateMipmaps: false,
      });
      this.target.texture.colorSpace = THREE.NoColorSpace;
      this.target.texture.wrapS = THREE.ClampToEdgeWrapping;
      this.target.texture.wrapT = THREE.ClampToEdgeWrapping;
      this.targetW = width;
      this.targetH = height;
    }
    return this.target;
  }

  updateAndRender(input: PlanarReflectionInput): PlanarReflectionStats {
    this._didRenderLastFrame = false;
    const { renderer, scene, camera, riderX, riderZ, riderGroundY, sampleHeight, mood } = input;

    renderer.getDrawingBufferSize(this.tmpDrawingSize);
    const vpW = Math.max(1, this.tmpDrawingSize.x);
    const vpH = Math.max(1, this.tmpDrawingSize.y);

    if (this.disposed || !this.enabled) {
      this.smoothedStrength = 0;
      return {
        enabled: false,
        didRender: false,
        strength: 0,
        planeY: riderGroundY,
        slope: 0,
        targetWidth: this.targetW,
        targetHeight: this.targetH,
      };
    }

    // Estimate local terrain slope via central finite differences (+/- 2.5m)
    const dhx = (sampleHeight(riderX + 2.5, riderZ) - sampleHeight(riderX - 2.5, riderZ)) / 5.0;
    const dhz = (sampleHeight(riderX, riderZ + 2.5) - sampleHeight(riderX, riderZ - 2.5)) / 5.0;
    const slope = Math.max(Math.abs(dhx), Math.abs(dhz));
    this._lastSlope = slope;

    const planeY = riderGroundY + 0.08;
    this._lastPlaneY = planeY;

    camera.getWorldPosition(this.tmpCamPos);
    const camHeightAbovePlane = this.tmpCamPos.y - planeY;
    const targetStrength = computePlanarStrength(mood, riderGroundY, slope, camHeightAbovePlane);

    // Smooth crossfade (avoid snapping when riding onto Mount Royal hills or switching moods)
    this.smoothedStrength += (targetStrength - this.smoothedStrength) * 0.14;
    if (Math.abs(targetStrength - this.smoothedStrength) < 0.004) {
      this.smoothedStrength = targetStrength;
    }

    if (this.smoothedStrength < MIN_ACTIVE_STRENGTH || camHeightAbovePlane <= 0.15) {
      return {
        enabled: true,
        didRender: false,
        strength: this.smoothedStrength,
        planeY,
        slope,
        targetWidth: this.targetW,
        targetHeight: this.targetH,
      };
    }

    const rt = this.ensureTarget(vpW, vpH);

    // Compute exact mirrored virtual PerspectiveCamera preserving horizontal right-handedness
    camera.getWorldDirection(this.tmpCamFwd);
    this.tmpCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    const vCam = this.virtualCamera;
    vCam.fov = camera.fov;
    vCam.aspect = camera.aspect;
    vCam.near = camera.near;
    vCam.far = camera.far;
    vCam.position.set(this.tmpCamPos.x, 2 * planeY - this.tmpCamPos.y, this.tmpCamPos.z);

    // Mirror forward direction across horizontal plane; negate horizontal up components so right vector stays unflipped
    this.tmpLookTarget.set(
      vCam.position.x + this.tmpCamFwd.x * 20,
      vCam.position.y - this.tmpCamFwd.y * 20,
      vCam.position.z + this.tmpCamFwd.z * 20,
    );
    vCam.up.set(-this.tmpCamUp.x, this.tmpCamUp.y, -this.tmpCamUp.z).normalize();
    vCam.lookAt(this.tmpLookTarget);
    vCam.updateMatrixWorld(true);
    vCam.updateProjectionMatrix();

    // Slightly lower clip plane by 0.06m so curbs & base building trims grounded at y=planeY remain crisp
    this.planeWorld.set(new THREE.Vector3(0, 1, 0), -(planeY - 0.06));
    applyObliqueNearPlane(vCam, this.planeWorld, this.tmpClipPlane, this.tmpQ, this.tmpC);

    // Hide road/ground/water/volumetric surfaces during reflection pass to prevent self-reflection
    const hidden = this.hiddenBuffer;
    hidden.length = 0;

    if (input.alwaysHide) {
      for (let i = 0; i < input.alwaysHide.length; i++) {
        const obj = input.alwaysHide[i];
        if (obj.visible) {
          obj.visible = false;
          hidden.push(obj);
        }
      }
    }

    if (input.chunksRoot && input.excludeMaterials && input.excludeMaterials.size > 0) {
      const excl = input.excludeMaterials;
      input.chunksRoot.traverse((obj) => {
        if (!obj.visible) return;
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && excl.has(mesh.material)) {
          mesh.visible = false;
          hidden.push(mesh);
        }
      });
    }

    // Preserve renderer state cleanly (keep shadowMap.enabled intact to avoid shader recompiles,
    // while ensuring autoUpdate/needsUpdate are false so zero shadow passes run)
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevShadowNeeds = renderer.shadowMap.needsUpdate;
    const prevInfoAutoReset = renderer.info.autoReset;

    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      renderer.info.autoReset = false;
      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, vCam);
      this._didRenderLastFrame = true;
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.shadowMap.needsUpdate = prevShadowNeeds;
      renderer.info.autoReset = prevInfoAutoReset;

      for (let i = 0; i < hidden.length; i++) {
        hidden[i].visible = true;
      }
      hidden.length = 0;
    }

    return {
      enabled: true,
      didRender: true,
      strength: this.smoothedStrength,
      planeY,
      slope,
      targetWidth: this.targetW,
      targetHeight: this.targetH,
    };
  }

  getStats(): PlanarReflectionStats {
    return {
      enabled: this.isEnabled,
      didRender: this._didRenderLastFrame,
      strength: this.smoothedStrength,
      planeY: this._lastPlaneY,
      slope: this._lastSlope,
      targetWidth: this.targetW,
      targetHeight: this.targetH,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    this.smoothedStrength = 0;
    this._didRenderLastFrame = false;
    this.target?.dispose();
    this.target = null;
    this.targetW = 0;
    this.targetH = 0;
  }
}
