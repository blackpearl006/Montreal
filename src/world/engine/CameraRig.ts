import * as THREE from 'three';
import CameraControls from 'camera-controls';
import type { BikeViewMode, MotionPolicy } from '../types';
import {
  resolveCircleOBBCollision,
  resolveCirclePolygonCollision,
  resolveRiderCollisions,
  type BuildingCollider,
  type VehicleCollider,
} from '../collision';
import { isOldMontrealCobbles, normalizeAngleRad } from '../neighborhoods';

let cameraControlsInstalled = false;
function ensureCameraControlsInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  if (!cameraControlsInstalled) {
    CameraControls.install({ THREE });
    cameraControlsInstalled = true;
  }
  return true;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MAX_HFOV_DEG = 98;
const TAN_MAX_HALF_HFOV = Math.tan((MAX_HFOV_DEG * DEG_TO_RAD) / 2);
const TAN_30 = Math.tan(30 * DEG_TO_RAD);

/** Apple UIScrollView-inspired exponential deceleration rate for 3D look inertia. */
export const LOOK_DECELERATION_RATE = 0.994;

/** Grace window (ms) after releasing look drag before handlebars/chase auto-recenters. */
export const RECENTER_GRACE_MS = 600;

/** Minimum panoramic camera far clip plane (meters) so the full Montreal skyline & South Shore horizon never clips. */
export const PANORAMIC_CAMERA_FAR = 16000;

/** Canonical order for cycling camera modes (`V` key / View switcher). */
export const CAMERA_MODE_ORDER: readonly BikeViewMode[] = [
  'handlebars',
  'chase',
  'orbit',
  'drone',
  'stroll',
] as const;

export const DEFAULT_MOTION_POLICY: Readonly<MotionPolicy> = Object.freeze({
  reducedMotion: false,
  enableDynamicFov: true,
  enableCameraShake: true,
  enableIntroSwoop: true,
  enableWeatherParticles: true,
  enableSpringTransitions: true,
});

export function createMotionPolicy(reducedMotion: boolean): MotionPolicy {
  if (reducedMotion) {
    return {
      reducedMotion: true,
      enableDynamicFov: false,
      enableCameraShake: false,
      enableIntroSwoop: false,
      enableWeatherParticles: false,
      enableSpringTransitions: false,
    };
  }
  return { ...DEFAULT_MOTION_POLICY };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function nowTimestampMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Continuous C1 vertical FOV curve across portrait, laptop, and ultrawide screens:
 * - Portrait 9:19.5 (0.462) -> ~74.0°
 * - Laptop 16:9 (1.778) -> 60.0°
 * - Ultrawide 21:9 (2.333–2.389) -> ~51.4°–52.5°
 * - Strictly clamps horizontal FOV <= 98° via smooth minimum (zero snap at any aspect).
 */
export function computeBaseFov(aspect: number): number {
  const a = clamp(Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9, 0.35, 4.5);
  const narrow = smoothstep(16 / 9, 0.45, a);
  const portraitToStd = 60 + 14.0 * narrow;
  const hCapped = (2 * Math.atan(TAN_MAX_HALF_HFOV / a)) * RAD_TO_DEG;

  // Smooth C1 minimum guarantees vFOV <= min(portraitToStd, hCapped), so hFOV <= 98° everywhere.
  const k = 1.6;
  const h = Math.max(k - Math.abs(portraitToStd - hCapped), 0) / k;
  const smin = Math.min(portraitToStd, hCapped) - (h * h * k) / 4;
  return Math.max(35, smin);
}

export interface HandlebarFraming {
  seatBack: number;
  eyeY: number;
  pitchDrop: number;
}

/**
 * Inverse-tan compensated cockpit framing for BIXI handlebars mode.
 * Verified against BixiBikeRig geometry (grips ±0.348m, steered ±0.48 rad,
 * brake levers, rotary bell, 3-speed shifter, tubular front cargo rack, saddle)
 * so the full cockpit sits cleanly in the bottom ~22–26% from 9:19.5 portrait
 * through 16:10/16:9 laptop to 21:9/32:9 ultrawide without ever clipping grips or showing the saddle.
 */
export function computeHandlebarFraming(
  aspect: number,
  baseFovDeg = computeBaseFov(aspect),
): HandlebarFraming {
  const a = clamp(Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9, 0.35, 4.5);
  const fov = clamp(Number.isFinite(baseFovDeg) ? baseFovDeg : computeBaseFov(a), 30, 95);
  const tanHalfV = Math.tan((fov * DEG_TO_RAD) / 2);
  const invTan = TAN_30 / Math.max(0.15, tanHalfV);
  const narrow = smoothstep(1.3, 0.45, a);
  const wide = smoothstep(1.85, 3.55, a);

  const seatBack = clamp(0.64 * (0.4 + 0.6 * invTan) + 0.37 * narrow, 0.54, 0.98);
  const eyeY = clamp(1.68 + 0.14 * narrow - 0.06 * wide, 1.54, 1.84);
  const pitchDrop = clamp(
    2.96 * (0.72 + 0.28 * (tanHalfV / TAN_30)) - 1.38 * narrow - 0.18 * wide,
    1.55,
    3.3,
  );
  return { seatBack, eyeY, pitchDrop };
}

/**
 * Apple WWDC "Designing Fluid Interfaces" exponential momentum projection.
 * Returns the projected displacement (rad) from an initial angular velocity (rad/s).
 */
export function projectMomentum(
  velocityRadPerSec: number,
  decelerationRate = LOOK_DECELERATION_RATE,
): number {
  if (!Number.isFinite(velocityRadPerSec) || velocityRadPerSec === 0) return 0;
  const d = clamp(Number.isFinite(decelerationRate) ? decelerationRate : LOOK_DECELERATION_RATE, 0.001, 0.9999);
  return ((velocityRadPerSec / 1000) * d) / (1 - d);
}

/**
 * Apple soft rubber-band damping past a hard angular boundary.
 * Asymptotically approaches ±|limit| while preserving sign and C∞ smoothness at 0.
 */
export function rubberBand(overshoot: number, limit: number, coefficient = 0.55): number {
  if (!Number.isFinite(overshoot) || !Number.isFinite(limit) || overshoot === 0) return 0;
  const dim = Math.abs(limit);
  if (dim <= 0) return 0;
  const c = Math.max(0, Number.isFinite(coefficient) ? coefficient : 0.55);
  if (c === 0) return 0;
  return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
}

/**
 * Analytic critically damped spring step (ζ = 1, unconditionally stable, zero overshoot).
 */
export function stepCriticallyDampedSpring(
  current: number,
  target: number,
  velocity: number,
  omega: number,
  dt: number,
): { value: number; velocity: number } {
  if (dt <= 0 || omega <= 0) return { value: current, velocity };
  const e = Math.exp(-omega * dt);
  const delta = current - target;
  const tv = (velocity + omega * delta) * dt;
  return {
    value: target + (delta + tv) * e,
    velocity: (velocity - omega * tv) * e,
  };
}

function applySoftBounds(value: number, min: number, max: number, dim: number): number {
  if (value < min) return min + rubberBand(value - min, dim);
  if (value > max) return max + rubberBand(value - max, dim);
  return value;
}

function projectClampedVelocity(
  current: number,
  velocity: number,
  min: number,
  max: number,
  decelRate: number,
): number {
  if (velocity === 0) return 0;
  const projected = current + projectMomentum(velocity, decelRate);
  if (projected >= min && projected <= max) return velocity;
  const bound = projected < min ? min : max;
  const allowedDisp = bound - current;
  // Already past the bound and flicking further outward -> zero outward flick
  if ((allowedDisp <= 0 && velocity < 0) || (allowedDisp >= 0 && velocity > 0)) {
    const unitDisp = projectMomentum(1, decelRate);
    if (unitDisp <= 1e-6) return 0;
    const maxV = allowedDisp / unitDisp;
    return velocity > 0 ? Math.max(0, Math.min(velocity, maxV)) : Math.min(0, Math.max(velocity, maxV));
  }
  return 0;
}

interface DragSample {
  t: number;
  dYaw: number;
  dPitch: number;
}

export interface CameraRigOptions {
  initialMode?: BikeViewMode;
  motionPolicy?: Partial<MotionPolicy>;
  viewportWidthPx?: number;
  domElement?: HTMLElement;
}

export interface CameraRigUpdateInput {
  dt: number;
  nowMs: number;
  aspect?: number;
  riderX: number;
  riderZ: number;
  headingRad: number;
  speedMs: number;
  grade?: number;
  hopY?: number;
  potholeJolt?: number;
  onCobbles?: boolean;
  sampleTerrain: (x: number, z: number) => number;
  nearbyBuildings?: readonly BuildingCollider[];
  nearbyVehicles?: readonly VehicleCollider[];
  worldBounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  droneMove?: { forward: number; right: number; up: number; fast?: boolean };
  strollMove?: { forward: number; right: number; fast?: boolean };
}

export interface CameraRigPose {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
  fov: number;
  focusXZ: { x: number; z: number };
  altitudeM: number;
  bikeVisible: boolean;
  chunkRadius: 1 | 2;
}

const HANDLEBARS_YAW_LIMIT = 1.6;
const HANDLEBARS_PITCH_MIN = -0.3;
const HANDLEBARS_PITCH_MAX = 0.65;
const CHASE_YAW_LIMIT = 1.6;
const CHASE_PITCH_MIN = -0.35;
const CHASE_PITCH_MAX = 0.75;
const ORBIT_PITCH_MIN = 0.08;
const ORBIT_PITCH_MAX = 1.48;
const ORBIT_PITCH_RUBBER_DIM = 0.055; // 1.48 + 0.055 = 1.535 < POLE_PITCH_LIMIT
const ORBIT_RADIUS_MIN = 3.5;
const ORBIT_RADIUS_MAX = 180;
const DRONE_PITCH_MIN = -1.45;
const DRONE_PITCH_MAX = 0.35;
const DRONE_PITCH_RUBBER_DIM = 0.08; // -1.45 - 0.08 = -1.53 > -POLE_PITCH_LIMIT
const POLE_PITCH_LIMIT = Math.PI / 2 - 0.03; // Hard clamp strictly inside (-π/2, +π/2)
const DRONE_MIN_AGL = 3.0;
const DRONE_MAX_AGL = 260;
const DRONE_MAX_WORLD_Y = 495; // Safely below 520m cloud deck
const STROLL_PITCH_MIN = -0.75;
const STROLL_PITCH_MAX = 0.95;

const SPRING_OMEGA = 10.5; // Critically damped ~0.42s 95% settle
const WALL_THUD_OMEGA = 22.0; // Critically damped ζ=1; peak at 45ms, 0 zero-crossings
const WALL_THUD_COOLDOWN_MS = 650;
const INTRO_DURATION_SEC = 0.6;
const MAX_DRAG_SAMPLES = 6;
const DRAG_SAMPLE_WINDOW_MS = 80;
const DRAG_RELEASE_FRESHNESS_MS = 60;
const DECEL_LOG_RATE = -1000 * Math.log(LOOK_DECELERATION_RATE);

/**
 * 5-Mode Spring-Damped CameraRig (`handlebars` | `chase` | `orbit` | `drone` | `stroll`).
 * Owns Apple momentum look inertia, 600ms recenter grace window, critically damped mode transitions,
 * grounded 0.6s intro settle, continuous aspect FOV & cockpit ergonomics, boom clearance,
 * terrain floor safety, and full MotionPolicy reduced-motion gating.
 */
export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly orbitControls: CameraControls | null;
  private currentMode: BikeViewMode;
  private motionPolicy: MotionPolicy;
  private viewportWidthPx: number;
  private viewfinderHold = false;

  // Drag velocity ring buffer & Apple momentum inertia
  private isDragging = false;
  private readonly dragSamples: DragSample[] = [];
  private lastLookReleaseAt = -Infinity;
  private lookVelYaw = 0;
  private lookVelPitch = 0;

  // Per-mode look / spatial state
  private rawLookYaw = 0;
  private rawLookPitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;

  private orbitYaw = 0.55;
  private orbitPitch = 0.38;
  private orbitRawPitch = 0.38;
  private orbitRadius = 6.8;
  private orbitInitialized = false;
  private orbitFocusX = 0;
  private orbitFocusZ = 0;

  private readonly dronePos = new THREE.Vector3();
  private readonly droneVel = new THREE.Vector3();
  private droneYaw = 0;
  private dronePitch = -0.38;
  private droneRawPitch = -0.38;
  private droneInitialized = false;

  private readonly strollPos = new THREE.Vector3();
  private strollYaw = 0;
  private strollPitch = -0.04;
  private strollRawPitch = -0.04;
  private strollWalkPhase = 0;
  private strollInitialized = false;
  private strollDetached = false;

  // Chase/orbit boom smoothing, speed/grade deadbands & zero-oscillation wall thud
  private smoothedBoomDist = 4.8;
  private smoothedOrbitRadius = 6.8;
  private smoothedSpeedMs = 0;
  private dampedGrade = 0;
  private dampedHopY = 0;
  private thudY = 0;
  private thudYVel = 0;
  private thudPitch = 0;
  private thudPitchVel = 0;
  private lastWallThudAt = -Infinity;
  private lastRiderX = 0;
  private lastRiderZ = 0;
  private lastHeadingRad = 0;
  private lastGroundY = 0;
  private lastGrade = 0;
  private lastAltitudeM = 1.7;

  // Intro 0.6s grounded street-level settle
  private introProgress = 1;
  private readonly introFromPos = new THREE.Vector3();
  private readonly introFromLook = new THREE.Vector3();

  // Critically damped analytic spring blending between modes
  private hasPose = false;
  private snapNextFrame = true;
  private springActive = false;
  private readonly curPos = new THREE.Vector3();
  private readonly curLook = new THREE.Vector3();
  private curFov: number;
  private readonly springVelPos = new THREE.Vector3();
  private readonly springVelLook = new THREE.Vector3();
  private springVelFov = 0;

  // Reusable scratch vectors (zero per-frame GC churn)
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly boomPivot = new THREE.Vector3();
  private readonly outPos = new THREE.Vector3();
  private readonly outLook = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, opts: CameraRigOptions = {}) {
    this.camera = camera;
    this.currentMode = opts.initialMode ?? 'handlebars';
    this.viewportWidthPx = Math.max(320, opts.viewportWidthPx ?? 1280);
    const basePolicy = createMotionPolicy(Boolean(opts.motionPolicy?.reducedMotion));
    this.motionPolicy = { ...basePolicy, ...opts.motionPolicy };
    this.curFov = computeBaseFov(camera.aspect || 16 / 9);
    this.camera.fov = this.curFov;
    if (this.camera.far < PANORAMIC_CAMERA_FAR) {
      this.camera.far = PANORAMIC_CAMERA_FAR;
    }
    this.camera.updateProjectionMatrix();

    // Optional browser-only CameraControls enhancement for smooth Orbit damping & swoops
    if (opts.domElement && ensureCameraControlsInstalled()) {
      const cc = new CameraControls(this.camera, opts.domElement);
      cc.enabled = false; // CameraRig owns pointer events; cc drives damped interpolation
      cc.smoothTime = 0.25;
      cc.draggingSmoothTime = 0.14;
      cc.minDistance = ORBIT_RADIUS_MIN;
      cc.maxDistance = ORBIT_RADIUS_MAX;
      this.orbitControls = cc;
    } else {
      this.orbitControls = null;
    }
  }

  dispose(): void {
    this.orbitControls?.dispose();
  }

  get mode(): BikeViewMode {
    return this.currentMode;
  }

  getMode(): BikeViewMode {
    return this.currentMode;
  }

  shouldShowBike(): boolean {
    return this.currentMode !== 'stroll';
  }

  getAltitudeM(): number {
    return this.lastAltitudeM;
  }

  getChunkRadius(isMobile = false): 1 | 2 {
    return isMobile ? 1 : 2;
  }

  getShadowHalfExtent(isMobile = false): number {
    if (isMobile) {
      return 130 + clamp(this.lastAltitudeM * 0.9, 0, 140);
    }
    return 175 + clamp(this.lastAltitudeM * 1.4, 0, 220);
  }

  getFocusXZ(riderX: number, riderZ: number): { x: number; z: number } {
    if (this.currentMode === 'drone' && this.droneInitialized) {
      return { x: this.dronePos.x, z: this.dronePos.z };
    }
    if (this.currentMode === 'stroll' && this.strollInitialized && this.strollDetached) {
      return { x: this.strollPos.x, z: this.strollPos.z };
    }
    if (this.currentMode === 'orbit' && this.orbitInitialized) {
      return { x: this.orbitFocusX, z: this.orbitFocusZ };
    }
    return { x: riderX, z: riderZ };
  }

  getMotionPolicy(): Readonly<MotionPolicy> {
    return this.motionPolicy;
  }

  setMotionPolicy(partial: Partial<MotionPolicy>): void {
    if (partial.reducedMotion !== undefined && partial.reducedMotion !== this.motionPolicy.reducedMotion) {
      const defaults = createMotionPolicy(partial.reducedMotion);
      this.motionPolicy = { ...defaults, ...partial };
    } else {
      this.motionPolicy = { ...this.motionPolicy, ...partial };
    }

    if (this.motionPolicy.reducedMotion) {
      this.lookVelYaw = 0;
      this.lookVelPitch = 0;
      this.dragSamples.length = 0;
      this.clampLookToHardBounds();
    }
    if (this.motionPolicy.reducedMotion || !this.motionPolicy.enableCameraShake) {
      this.resetWallThud();
    }
    if (this.motionPolicy.reducedMotion || !this.motionPolicy.enableIntroSwoop) {
      this.introProgress = 1;
    }
    if (this.motionPolicy.reducedMotion || !this.motionPolicy.enableSpringTransitions) {
      this.cancelSpring();
    }
    if (this.motionPolicy.reducedMotion || !this.motionPolicy.enableDynamicFov) {
      const baseFov = computeBaseFov(this.camera.aspect || 16 / 9);
      this.curFov = baseFov;
      this.camera.fov = baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  setReducedMotion(reduced: boolean): void {
    this.setMotionPolicy(createMotionPolicy(reduced));
  }

  setViewfinderHold(enabled: boolean): void {
    this.viewfinderHold = enabled;
  }

  setMode(mode: BikeViewMode, opts?: { instant?: boolean }): void {
    if (mode === this.currentMode) return;
    const prevMode = this.currentMode;
    this.currentMode = mode;

    // Clear active inertia & transient thud when switching camera paradigms
    this.lookVelYaw = 0;
    this.lookVelPitch = 0;
    this.dragSamples.length = 0;
    this.isDragging = false;
    this.introProgress = 1;
    this.resetWallThud();

    // Initialize target mode anchor seamlessly from last known rider state (or defer until first update)
    if (mode === 'orbit') {
      if (this.hasPose) {
        this.orbitFocusX = this.lastRiderX;
        this.orbitFocusZ = this.lastRiderZ;
        if (!this.orbitInitialized) {
          this.orbitYaw = this.lastHeadingRad + 0.55;
          this.orbitPitch = 0.38;
          this.orbitRawPitch = 0.38;
          this.orbitRadius = (this.camera.aspect || 16 / 9) < 0.85 ? 8.0 : 6.5;
          this.smoothedOrbitRadius = this.orbitRadius;
          this.orbitInitialized = true;
        }
      } else {
        this.orbitInitialized = false;
      }
    } else if (mode === 'drone') {
      if (this.hasPose) {
        const fwdX = Math.sin(this.lastHeadingRad);
        const fwdZ = -Math.cos(this.lastHeadingRad);
        const entryAgl = (this.camera.aspect || 16 / 9) < 0.85 ? 32 : 26;
        this.dronePos.set(
          this.lastRiderX - fwdX * 14,
          Math.min(this.lastGroundY + entryAgl, DRONE_MAX_WORLD_Y),
          this.lastRiderZ - fwdZ * 14,
        );
        this.droneVel.set(0, 0, 0);
        this.droneYaw = this.lastHeadingRad;
        this.dronePitch = -0.38;
        this.droneRawPitch = -0.38;
        this.droneInitialized = true;
      } else {
        this.droneInitialized = false;
      }
    } else if (mode === 'stroll') {
      if (this.hasPose) {
        this.strollPos.set(this.lastRiderX, this.lastGroundY + 1.68, this.lastRiderZ);
        this.strollYaw = this.lastHeadingRad;
        this.strollPitch = -0.04;
        this.strollRawPitch = -0.04;
        this.strollWalkPhase = 0;
        this.strollDetached = false;
        this.strollInitialized = true;
      } else {
        this.strollInitialized = false;
        this.strollDetached = false;
      }
    } else if (prevMode === 'drone' || prevMode === 'stroll' || prevMode === 'orbit') {
      this.lookYaw = 0;
      this.lookPitch = 0;
      this.rawLookYaw = 0;
      this.rawLookPitch = 0;
    }

    const useInstant =
      Boolean(opts?.instant) ||
      this.motionPolicy.reducedMotion ||
      !this.motionPolicy.enableSpringTransitions ||
      !this.hasPose;

    if (useInstant) {
      this.cancelSpring();
      this.snapNextFrame = true;
    } else {
      // Zero accumulated velocity on rapid mid-flight mode switches to avoid overshoot
      if (this.springActive) {
        this.springVelPos.set(0, 0, 0);
        this.springVelLook.set(0, 0, 0);
        this.springVelFov = 0;
      }
      this.springActive = true;
      this.snapNextFrame = false;
    }
  }

  cycleMode(): BikeViewMode {
    const idx = CAMERA_MODE_ORDER.indexOf(this.currentMode);
    const next = CAMERA_MODE_ORDER[(idx + 1) % CAMERA_MODE_ORDER.length];
    this.setMode(next);
    return next;
  }

  onResize(width: number, height: number, speedMs = 0): number {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.viewportWidthPx = Math.max(320, safeW);
    const aspect = safeW / safeH;
    const targetFov = this.computeTargetFov(aspect, speedMs);
    this.camera.aspect = aspect;
    this.camera.fov = targetFov;
    if (this.camera.far < PANORAMIC_CAMERA_FAR) {
      this.camera.far = PANORAMIC_CAMERA_FAR;
    }
    this.curFov = targetFov;
    this.camera.updateProjectionMatrix();
    return targetFov;
  }

  /**
   * Triggers a single-shot critically damped physical thud on solid wall/vehicle contact
   * (ζ = 1, ω = 22 rad/s, 0 zero-crossings, 650ms cooldown, reduced-motion gated).
   */
  triggerWallThud(intensity = 0.7, nowMs = nowTimestampMs()): void {
    if (this.motionPolicy.reducedMotion || !this.motionPolicy.enableCameraShake) return;
    if (nowMs - this.lastWallThudAt < WALL_THUD_COOLDOWN_MS) return;
    this.lastWallThudAt = nowMs;
    const k = clamp(Number.isFinite(intensity) ? intensity : 0.7, 0.2, 1.0);
    // Analytic ζ=1 impulse: peak dip = -1.65/(22*e) ≈ -2.75cm at t=45ms, peak nod ≈ -0.91°, 0 zero-crossings
    this.thudYVel = -1.65 * k;
    this.thudPitchVel = -0.95 * k;
  }

  triggerIntro(
    x: number,
    z: number,
    headingRad: number,
    groundY: number,
    gentleSwoop = true,
  ): void {
    this.lastRiderX = x;
    this.lastRiderZ = z;
    this.lastHeadingRad = headingRad;
    this.lastGroundY = groundY;
    this.lastGrade = 0;
    this.dampedGrade = 0;
    this.orbitFocusX = x;
    this.orbitFocusZ = z;
    this.orbitInitialized = false;
    this.droneInitialized = false;
    this.strollInitialized = false;
    this.strollDetached = false;
    this.resetWallThud();
    this.resetLook();
    this.cancelSpring();

    const allowSwoop =
      gentleSwoop && !this.motionPolicy.reducedMotion && this.motionPolicy.enableIntroSwoop;

    if (!allowSwoop) {
      this.introProgress = 1;
      this.snapNextFrame = true;
      return;
    }

    const fwdX = Math.sin(headingRad);
    const fwdZ = -Math.cos(headingRad);
    this.introFromPos.set(x - fwdX * 4.5, groundY + 3.2, z - fwdZ * 4.5);
    this.introFromLook.set(x + fwdX * 26, groundY + 0.6, z + fwdZ * 26);
    this.curPos.copy(this.introFromPos);
    this.curLook.copy(this.introFromLook);
    this.camera.position.copy(this.introFromPos);
    this.camera.lookAt(this.introFromLook);
    this.hasPose = true;
    this.snapNextFrame = false;
    this.introProgress = 0;
  }

  interruptIntro(): void {
    if (this.introProgress < 1) {
      this.introProgress = 1;
    }
  }

  resetLook(): void {
    this.isDragging = false;
    this.dragSamples.length = 0;
    this.lookVelYaw = 0;
    this.lookVelPitch = 0;
    this.rawLookYaw = 0;
    this.rawLookPitch = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  onDragStart(timestampMs = nowTimestampMs()): void {
    this.isDragging = true;
    this.dragSamples.length = 0;
    this.lookVelYaw = 0;
    this.lookVelPitch = 0;
    this.rawLookYaw = this.lookYaw;
    this.rawLookPitch = this.lookPitch;
    this.orbitRawPitch = this.orbitPitch;
    this.droneRawPitch = this.dronePitch;
    this.strollRawPitch = this.strollPitch;
    this.lastLookReleaseAt = timestampMs;
    this.interruptIntro();
  }

  onDragMove(
    dx: number,
    dy: number,
    timestampMs = nowTimestampMs(),
    viewportWidthPx?: number,
  ): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (!this.isDragging) {
      this.onDragStart(timestampMs);
    }

    const width = Math.max(320, viewportWidthPx ?? this.viewportWidthPx);
    const scale = 1 / width;
    const dYaw = -dx * 2.4 * scale;
    const dPitch = -dy * 1.9 * scale;

    this.dragSamples.push({ t: timestampMs, dYaw, dPitch });
    while (this.dragSamples.length > MAX_DRAG_SAMPLES) {
      this.dragSamples.shift();
    }

    const reduced = this.motionPolicy.reducedMotion;
    if (this.currentMode === 'handlebars') {
      this.rawLookYaw += dYaw;
      this.rawLookPitch += dPitch;
      if (reduced) {
        this.rawLookYaw = clamp(this.rawLookYaw, -HANDLEBARS_YAW_LIMIT, HANDLEBARS_YAW_LIMIT);
        this.rawLookPitch = clamp(this.rawLookPitch, HANDLEBARS_PITCH_MIN, HANDLEBARS_PITCH_MAX);
        this.lookYaw = this.rawLookYaw;
        this.lookPitch = this.rawLookPitch;
      } else {
        this.lookYaw = applySoftBounds(this.rawLookYaw, -HANDLEBARS_YAW_LIMIT, HANDLEBARS_YAW_LIMIT, 0.45);
        this.lookPitch = applySoftBounds(this.rawLookPitch, HANDLEBARS_PITCH_MIN, HANDLEBARS_PITCH_MAX, 0.25);
      }
    } else if (this.currentMode === 'chase') {
      this.rawLookYaw += dYaw;
      this.rawLookPitch += dPitch;
      if (reduced) {
        this.rawLookYaw = clamp(this.rawLookYaw, -CHASE_YAW_LIMIT, CHASE_YAW_LIMIT);
        this.rawLookPitch = clamp(this.rawLookPitch, CHASE_PITCH_MIN, CHASE_PITCH_MAX);
        this.lookYaw = this.rawLookYaw;
        this.lookPitch = this.rawLookPitch;
      } else {
        this.lookYaw = applySoftBounds(this.rawLookYaw, -CHASE_YAW_LIMIT, CHASE_YAW_LIMIT, 0.45);
        this.lookPitch = applySoftBounds(this.rawLookPitch, CHASE_PITCH_MIN, CHASE_PITCH_MAX, 0.25);
      }
    } else if (this.currentMode === 'orbit') {
      this.orbitYaw = normalizeAngleRad(this.orbitYaw + dYaw);
      // Dragging downward lifts the orbit camera higher above the bike
      this.orbitRawPitch -= dPitch;
      if (reduced) {
        this.orbitRawPitch = clamp(this.orbitRawPitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
        this.orbitPitch = clamp(this.orbitRawPitch, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
      } else {
        this.orbitPitch = clamp(
          applySoftBounds(this.orbitRawPitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX, ORBIT_PITCH_RUBBER_DIM),
          -POLE_PITCH_LIMIT,
          POLE_PITCH_LIMIT,
        );
      }
    } else if (this.currentMode === 'drone') {
      this.droneYaw = normalizeAngleRad(this.droneYaw + dYaw);
      this.droneRawPitch += dPitch;
      if (reduced) {
        this.droneRawPitch = clamp(this.droneRawPitch, DRONE_PITCH_MIN, DRONE_PITCH_MAX);
        this.dronePitch = clamp(this.droneRawPitch, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
      } else {
        this.dronePitch = clamp(
          applySoftBounds(this.droneRawPitch, DRONE_PITCH_MIN, DRONE_PITCH_MAX, DRONE_PITCH_RUBBER_DIM),
          -POLE_PITCH_LIMIT,
          POLE_PITCH_LIMIT,
        );
      }
    } else {
      this.strollYaw = normalizeAngleRad(this.strollYaw + dYaw);
      this.strollRawPitch += dPitch;
      if (reduced) {
        this.strollRawPitch = clamp(this.strollRawPitch, STROLL_PITCH_MIN, STROLL_PITCH_MAX);
        this.strollPitch = this.strollRawPitch;
      } else {
        this.strollPitch = applySoftBounds(this.strollRawPitch, STROLL_PITCH_MIN, STROLL_PITCH_MAX, 0.2);
      }
    }
  }

  onDragEnd(timestampMs = nowTimestampMs(), allowFlick = true): void {
    this.isDragging = false;
    this.lastLookReleaseAt = timestampMs;

    if (!allowFlick || this.motionPolicy.reducedMotion) {
      this.dragSamples.length = 0;
      this.lookVelYaw = 0;
      this.lookVelPitch = 0;
      return;
    }

    // Prune stale velocity samples older than 80ms (always slice before clearing the buffer)
    const cutoff = timestampMs - DRAG_SAMPLE_WINDOW_MS;
    let firstValid = 0;
    while (firstValid < this.dragSamples.length && this.dragSamples[firstValid].t < cutoff) {
      firstValid++;
    }
    const fresh = this.dragSamples.slice(firstValid);
    this.dragSamples.length = 0;

    if (fresh.length < 2) {
      this.lookVelYaw = 0;
      this.lookVelPitch = 0;
      return;
    }

    const first = fresh[0];
    const last = fresh[fresh.length - 1];
    if (timestampMs - last.t >= DRAG_RELEASE_FRESHNESS_MS) {
      this.lookVelYaw = 0;
      this.lookVelPitch = 0;
      return;
    }

    // Exclude fresh[0]'s unmeasured pre-window delta so sum matches the [first.t, last.t] interval
    let sumYaw = 0;
    let sumPitch = 0;
    for (let i = 1; i < fresh.length; i++) {
      sumYaw += fresh[i].dYaw;
      sumPitch += fresh[i].dPitch;
    }

    const spanSec = Math.max(0.012, (last.t - first.t) / 1000);
    let vYaw = clamp(sumYaw / spanSec, -6.5, 6.5);
    let vPitch = clamp(sumPitch / spanSec, -4.0, 4.0);

    // Scale initial release velocity so Apple momentum projection lands cleanly inside hard bounds
    if (this.currentMode === 'handlebars') {
      vYaw = projectClampedVelocity(this.lookYaw, vYaw, -HANDLEBARS_YAW_LIMIT, HANDLEBARS_YAW_LIMIT, LOOK_DECELERATION_RATE);
      vPitch = projectClampedVelocity(this.lookPitch, vPitch, HANDLEBARS_PITCH_MIN, HANDLEBARS_PITCH_MAX, LOOK_DECELERATION_RATE);
    } else if (this.currentMode === 'chase') {
      vYaw = projectClampedVelocity(this.lookYaw, vYaw, -CHASE_YAW_LIMIT, CHASE_YAW_LIMIT, LOOK_DECELERATION_RATE);
      vPitch = projectClampedVelocity(this.lookPitch, vPitch, CHASE_PITCH_MIN, CHASE_PITCH_MAX, LOOK_DECELERATION_RATE);
    } else if (this.currentMode === 'orbit') {
      // Note orbitPitch moves with -dPitch
      vPitch = -projectClampedVelocity(this.orbitPitch, -vPitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX, LOOK_DECELERATION_RATE);
    } else if (this.currentMode === 'drone') {
      vPitch = projectClampedVelocity(this.dronePitch, vPitch, DRONE_PITCH_MIN, DRONE_PITCH_MAX, LOOK_DECELERATION_RATE);
    } else {
      vPitch = projectClampedVelocity(this.strollPitch, vPitch, STROLL_PITCH_MIN, STROLL_PITCH_MAX, LOOK_DECELERATION_RATE);
    }

    this.lookVelYaw = vYaw;
    this.lookVelPitch = vPitch;
  }

  onZoomDelta(delta: number): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    if (this.currentMode === 'orbit') {
      const factor = Math.exp(clamp(delta, -400, 400) * 0.0015);
      this.orbitRadius = clamp(this.orbitRadius * factor, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
    } else if (this.currentMode === 'drone' && this.droneInitialized) {
      this.dronePos.y = clamp(this.dronePos.y + delta * 0.04, -50, DRONE_MAX_WORLD_Y);
    }
  }

  /**
   * Executes `fn` with a stabilized camera pose at `targetAspect` (zero cobble/jolt,
   * horizon-leveled handlebars framing, clean base FOV) and restores live camera state afterward.
   */
  withStabilizedPose<T>(targetAspect: number, fn: () => T): T {
    const savedPos = this.camera.position.clone();
    const savedQuat = this.camera.quaternion.clone();
    const savedAspect = this.camera.aspect;
    const savedFov = this.camera.fov;

    try {
      const aspect = clamp(Number.isFinite(targetAspect) && targetAspect > 0 ? targetAspect : savedAspect, 0.35, 4.5);
      const baseFov = computeBaseFov(aspect);
      this.camera.aspect = aspect;
      this.camera.fov = baseFov;

      if (this.currentMode === 'handlebars' && Math.abs(this.lookPitch) < 0.06) {
        // Lift pitch slightly (+3.8°) when near level so Montreal's skyline breathes above the rack,
        // applying the same hill-pitch offset as live handlebars framing on Mount Royal slopes.
        const framing = computeHandlebarFraming(aspect, baseFov);
        const fwdX = Math.sin(this.lastHeadingRad);
        const fwdZ = -Math.cos(this.lastHeadingRad);
        const cfp = 0.75 * Math.atan(this.lastGrade) * 0.85;
        const cosC = Math.cos(cfp);
        const sinC = Math.sin(cfp);
        const relY = framing.eyeY - 0.14;
        const relBack = framing.seatBack;
        const rotY = relY * cosC - relBack * sinC;
        const rotBack = relY * sinC + relBack * cosC;

        const lookYaw = this.lastHeadingRad + this.lookYaw;
        const lookX = Math.sin(lookYaw);
        const lookZ = -Math.cos(lookYaw);
        const camX = this.lastRiderX - fwdX * rotBack;
        const camY = this.lastGroundY + 0.14 + rotY;
        const camZ = this.lastRiderZ - fwdZ * rotBack;
        const basePitchRad = -Math.atan2(framing.pitchDrop, 26);
        const liftedPitch = clamp(basePitchRad + cfp + 3.8 * DEG_TO_RAD + this.lookPitch, -1.1, 1.0);
        const horiz = 26 * Math.cos(liftedPitch);
        const vert = 26 * Math.sin(liftedPitch);
        this.camera.position.set(camX, camY, camZ);
        this.camera.lookAt(camX + lookX * horiz, camY + vert, camZ + lookZ * horiz);
      }

      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      return fn();
    } finally {
      this.camera.position.copy(savedPos);
      this.camera.quaternion.copy(savedQuat);
      this.camera.aspect = savedAspect;
      this.camera.fov = savedFov;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
    }
  }

  update(input: CameraRigUpdateInput): CameraRigPose {
    const dt = clamp(Number.isFinite(input.dt) ? input.dt : 0.016, 0, 0.1);
    const nowMs = input.nowMs;
    const aspect = clamp(
      Number.isFinite(input.aspect) && (input.aspect as number) > 0
        ? (input.aspect as number)
        : this.camera.aspect || 16 / 9,
      0.35,
      4.5,
    );
    const groundY = input.sampleTerrain(input.riderX, input.riderZ);
    const grade = Number.isFinite(input.grade) ? (input.grade as number) : 0;
    const rawSpeedMs = Math.max(0, Number.isFinite(input.speedMs) ? input.speedMs : 0);
    const hopY = Number.isFinite(input.hopY) ? (input.hopY as number) : 0;
    const potholeJolt = Number.isFinite(input.potholeJolt) ? (input.potholeJolt as number) : 0;
    const buildings = input.nearbyBuildings ?? [];
    const vehicles = input.nearbyVehicles ?? [];

    // Smooth speed & hill grade with standstill deadbands so micro-noise never wobbles FOV or pitch
    if (this.snapNextFrame || !this.hasPose) {
      this.smoothedSpeedMs = rawSpeedMs;
      this.dampedGrade = grade;
    } else {
      this.smoothedSpeedMs += (rawSpeedMs - this.smoothedSpeedMs) * (1 - Math.exp(-8 * dt));
      if (rawSpeedMs < 0.05 && this.smoothedSpeedMs < 0.05) {
        this.smoothedSpeedMs = 0;
      }
      const gradeDelta = grade - this.dampedGrade;
      if (rawSpeedMs >= 0.3 || Math.abs(gradeDelta) > 0.003) {
        this.dampedGrade += gradeDelta * (1 - Math.exp(-6 * dt));
      }
    }

    this.lastRiderX = input.riderX;
    this.lastRiderZ = input.riderZ;
    this.lastHeadingRad = input.headingRad;
    this.lastGroundY = groundY;
    this.lastGrade = this.dampedGrade;

    // 1. Step Apple momentum inertia & 600ms recenter grace window
    this.stepLookInertiaAndRecenter(dt, nowMs, this.smoothedSpeedMs);

    // 2. Step zero-oscillation critically damped wall thud & compute mode-native pose
    const shakeAllowed = this.motionPolicy.enableCameraShake && !this.motionPolicy.reducedMotion;
    if (shakeAllowed) {
      if (
        this.thudY !== 0 ||
        this.thudYVel !== 0 ||
        this.thudPitch !== 0 ||
        this.thudPitchVel !== 0
      ) {
        const ty = stepCriticallyDampedSpring(this.thudY, 0, this.thudYVel, WALL_THUD_OMEGA, dt);
        const tp = stepCriticallyDampedSpring(
          this.thudPitch,
          0,
          this.thudPitchVel,
          WALL_THUD_OMEGA,
          dt,
        );
        this.thudY = ty.value;
        this.thudYVel = ty.velocity;
        this.thudPitch = tp.value;
        this.thudPitchVel = tp.velocity;
        if (
          Math.abs(this.thudY) < 1e-4 &&
          Math.abs(this.thudYVel) < 1e-3 &&
          Math.abs(this.thudPitch) < 1e-4 &&
          Math.abs(this.thudPitchVel) < 1e-3
        ) {
          this.resetWallThud();
        }
      }
    } else if (
      this.thudY !== 0 ||
      this.thudYVel !== 0 ||
      this.thudPitch !== 0 ||
      this.thudPitchVel !== 0
    ) {
      this.resetWallThud();
    }

    const onCobbles =
      input.onCobbles !== undefined
        ? input.onCobbles
        : isOldMontrealCobbles(input.riderX, input.riderZ) && rawSpeedMs > 2.2;
    const cobbleBuzz =
      shakeAllowed && onCobbles
        ? Math.sin(nowMs * 0.045) * 0.01 * Math.min(1, rawSpeedMs / 6)
        : 0;
    const joltDip =
      shakeAllowed && potholeJolt > 0
        ? Math.sin(potholeJolt * Math.PI * 2.5) * 0.08 * potholeJolt
        : 0;

    // Frame-rate-independent micro-damping for vertical hopY only (zero horizontal lag!)
    const hopAlpha = 1 - Math.exp(-18 * dt);
    this.dampedHopY += (hopY - this.dampedHopY) * hopAlpha;
    if (hopY === 0 && Math.abs(this.dampedHopY) < 1e-4) {
      this.dampedHopY = 0;
    }

    const targetFov = this.computeTargetFov(aspect, this.smoothedSpeedMs);

    if (this.currentMode === 'handlebars') {
      this.computeHandlebarsTarget(
        aspect,
        computeBaseFov(aspect),
        input.riderX,
        input.riderZ,
        groundY,
        input.headingRad,
        this.dampedGrade,
        cobbleBuzz,
        joltDip,
      );
    } else if (this.currentMode === 'chase') {
      this.computeChaseTarget(
        dt,
        aspect,
        input.riderX,
        input.riderZ,
        groundY,
        input.headingRad,
        input.sampleTerrain,
        buildings,
        vehicles,
      );
    } else if (this.currentMode === 'orbit') {
      this.computeOrbitTarget(
        dt,
        aspect,
        input.riderX,
        input.riderZ,
        groundY,
        input.headingRad,
        input.sampleTerrain,
        buildings,
        vehicles,
      );
    } else if (this.currentMode === 'drone') {
      this.computeDroneTarget(
        dt,
        aspect,
        input.riderX,
        input.riderZ,
        groundY,
        input.headingRad,
        input.sampleTerrain,
        input.worldBounds,
        input.droneMove,
      );
    } else {
      this.computeStrollTarget(
        dt,
        input.riderX,
        input.riderZ,
        input.headingRad,
        input.speedMs,
        shakeAllowed,
        input.sampleTerrain,
        buildings,
        vehicles,
        input.worldBounds,
        input.strollMove,
      );
    }

    // 3. Apply intro settle, critically damped mode transition spring, or mode-native tracking
    if (this.snapNextFrame || !this.hasPose) {
      this.curPos.copy(this.targetPos);
      this.curLook.copy(this.targetLook);
      this.curFov = targetFov;
      this.cancelSpring();
      this.snapNextFrame = false;
      this.hasPose = true;
    } else if (this.introProgress < 1) {
      this.introProgress = Math.min(1, this.introProgress + dt / INTRO_DURATION_SEC);
      const ease = 1 - Math.pow(1 - this.introProgress, 3);
      this.curPos.lerpVectors(this.introFromPos, this.targetPos, ease);
      this.curLook.lerpVectors(this.introFromLook, this.targetLook, ease);
      this.curFov = this.stepFov(this.curFov, targetFov, dt);
    } else if (this.springActive) {
      const px = stepCriticallyDampedSpring(this.curPos.x, this.targetPos.x, this.springVelPos.x, SPRING_OMEGA, dt);
      const py = stepCriticallyDampedSpring(this.curPos.y, this.targetPos.y, this.springVelPos.y, SPRING_OMEGA, dt);
      const pz = stepCriticallyDampedSpring(this.curPos.z, this.targetPos.z, this.springVelPos.z, SPRING_OMEGA, dt);
      this.curPos.set(px.value, py.value, pz.value);
      this.springVelPos.set(px.velocity, py.velocity, pz.velocity);

      const lx = stepCriticallyDampedSpring(this.curLook.x, this.targetLook.x, this.springVelLook.x, SPRING_OMEGA, dt);
      const ly = stepCriticallyDampedSpring(this.curLook.y, this.targetLook.y, this.springVelLook.y, SPRING_OMEGA, dt);
      const lz = stepCriticallyDampedSpring(this.curLook.z, this.targetLook.z, this.springVelLook.z, SPRING_OMEGA, dt);
      this.curLook.set(lx.value, ly.value, lz.value);
      this.springVelLook.set(lx.velocity, ly.velocity, lz.velocity);

      const fv = stepCriticallyDampedSpring(this.curFov, targetFov, this.springVelFov, SPRING_OMEGA, dt);
      this.curFov = fv.value;
      this.springVelFov = fv.velocity;

      // Enforce terrain clearance even mid-transition so spring travel never dips underground!
      const minFloorY = input.sampleTerrain(this.curPos.x, this.curPos.z) + 0.9;
      if (this.curPos.y < minFloorY) {
        this.curPos.y = minFloorY;
        if (this.springVelPos.y < 0) this.springVelPos.y = 0;
      }

      const posErr = this.curPos.distanceTo(this.targetPos);
      const lookErr = this.curLook.distanceTo(this.targetLook);
      if (posErr < 0.02 && lookErr < 0.02 && Math.abs(this.curFov - targetFov) < 0.05) {
        this.curPos.copy(this.targetPos);
        this.curLook.copy(this.targetLook);
        this.curFov = targetFov;
        this.cancelSpring();
      }
    } else if (this.currentMode === 'handlebars' || this.currentMode === 'stroll' || this.currentMode === 'drone') {
      // Rigid tracking in handlebars (zero longitudinal saddle intrusion!), direct in stroll/drone
      this.curPos.copy(this.targetPos);
      this.curLook.copy(this.targetLook);
      this.curFov = this.stepFov(this.curFov, targetFov, dt);
    } else {
      // Smooth exponential follow for chase / orbit with sub-millimeter settle snap
      const posAlpha = 1 - Math.exp(-16 * dt);
      const lookAlpha = 1 - Math.exp(-18 * dt);
      this.curPos.lerp(this.targetPos, posAlpha);
      this.curLook.lerp(this.targetLook, lookAlpha);
      if (this.curPos.distanceTo(this.targetPos) < 0.0004) {
        this.curPos.copy(this.targetPos);
      }
      if (this.curLook.distanceTo(this.targetLook) < 0.0004) {
        this.curLook.copy(this.targetLook);
      }
      const floorClear = this.currentMode === 'orbit' ? 1.2 : 1.1;
      const minY = input.sampleTerrain(this.curPos.x, this.curPos.z) + floorClear;
      if (this.curPos.y < minY) this.curPos.y = minY;
      this.curFov = this.stepFov(this.curFov, targetFov, dt);
    }

    // 4. Write pose to Three.js PerspectiveCamera (optionally smoothed via camera-controls in Orbit)
    if (
      this.orbitControls &&
      this.currentMode === 'orbit' &&
      !this.snapNextFrame &&
      !this.motionPolicy.reducedMotion
    ) {
      this.orbitControls.smoothTime = this.isDragging ? 0.14 : 0.25;
      this.orbitControls.draggingSmoothTime = 0.14;
      void this.orbitControls.setLookAt(
        this.curPos.x,
        this.curPos.y,
        this.curPos.z,
        this.curLook.x,
        this.curLook.y,
        this.curLook.z,
        true,
      );
      this.orbitControls.update(dt);
    } else {
      this.camera.position.copy(this.curPos);
      this.camera.lookAt(this.curLook);
      if (this.orbitControls) {
        void this.orbitControls.setLookAt(
          this.curPos.x,
          this.curPos.y,
          this.curPos.z,
          this.curLook.x,
          this.curLook.y,
          this.curLook.z,
          false,
        );
      }
    }

    let projDirty = false;
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      projDirty = true;
    }
    if (Math.abs(this.camera.fov - this.curFov) > 1e-3) {
      this.camera.fov = this.curFov;
      projDirty = true;
    }
    if (this.camera.far < PANORAMIC_CAMERA_FAR) {
      this.camera.far = PANORAMIC_CAMERA_FAR;
      projDirty = true;
    }
    if (projDirty) {
      this.camera.updateProjectionMatrix();
    }

    const camGroundY = input.sampleTerrain(this.curPos.x, this.curPos.z);
    this.lastAltitudeM = Math.max(0, this.curPos.y - camGroundY);

    this.outPos.copy(this.curPos);
    this.outLook.copy(this.curLook);

    return {
      position: this.outPos,
      lookAt: this.outLook,
      fov: this.curFov,
      focusXZ: this.getFocusXZ(input.riderX, input.riderZ),
      altitudeM: this.lastAltitudeM,
      bikeVisible: this.shouldShowBike(),
      chunkRadius: this.getChunkRadius(false),
    };
  }

  private resetWallThud(): void {
    this.thudY = 0;
    this.thudYVel = 0;
    this.thudPitch = 0;
    this.thudPitchVel = 0;
  }

  private cancelSpring(): void {
    this.springActive = false;
    this.springVelPos.set(0, 0, 0);
    this.springVelLook.set(0, 0, 0);
    this.springVelFov = 0;
  }

  private computeTargetFov(aspect: number, speedMs: number): number {
    const baseFov = computeBaseFov(aspect);
    if (!this.motionPolicy.enableDynamicFov || this.motionPolicy.reducedMotion) {
      return baseFov;
    }
    const effSpeed = Math.max(0, speedMs - 0.65);
    const speedRatio = clamp(effSpeed / (14.5 - 0.65), 0, 1);
    if (this.currentMode === 'handlebars') {
      return baseFov + speedRatio * 5.5;
    }
    if (this.currentMode === 'chase') {
      return baseFov + speedRatio * 2.5;
    }
    return baseFov;
  }

  private stepFov(current: number, target: number, dt: number): number {
    if (Math.abs(target - current) <= 0.05) return target;
    return current + (target - current) * (1 - Math.exp(-5.5 * dt));
  }

  private clampLookToHardBounds(): void {
    if (this.currentMode === 'handlebars') {
      this.lookYaw = clamp(this.lookYaw, -HANDLEBARS_YAW_LIMIT, HANDLEBARS_YAW_LIMIT);
      this.lookPitch = clamp(this.lookPitch, HANDLEBARS_PITCH_MIN, HANDLEBARS_PITCH_MAX);
      this.rawLookYaw = this.lookYaw;
      this.rawLookPitch = this.lookPitch;
    } else if (this.currentMode === 'chase') {
      this.lookYaw = clamp(this.lookYaw, -CHASE_YAW_LIMIT, CHASE_YAW_LIMIT);
      this.lookPitch = clamp(this.lookPitch, CHASE_PITCH_MIN, CHASE_PITCH_MAX);
      this.rawLookYaw = this.lookYaw;
      this.rawLookPitch = this.lookPitch;
    } else if (this.currentMode === 'orbit') {
      this.orbitPitch = clamp(this.orbitPitch, ORBIT_PITCH_MIN, Math.min(ORBIT_PITCH_MAX, POLE_PITCH_LIMIT));
      this.orbitRawPitch = this.orbitPitch;
    } else if (this.currentMode === 'drone') {
      this.dronePitch = clamp(this.dronePitch, Math.max(DRONE_PITCH_MIN, -POLE_PITCH_LIMIT), DRONE_PITCH_MAX);
      this.droneRawPitch = this.dronePitch;
    } else {
      this.strollPitch = clamp(this.strollPitch, STROLL_PITCH_MIN, STROLL_PITCH_MAX);
      this.strollRawPitch = this.strollPitch;
    }
  }

  private stepLookInertiaAndRecenter(dt: number, nowMs: number, speedMs: number): void {
    if (this.isDragging || dt <= 0) return;

    // Zero inertia coasting and zero recenter drift under reduced-motion accessibility mode
    if (this.motionPolicy.reducedMotion) {
      this.lookVelYaw = 0;
      this.lookVelPitch = 0;
      this.clampLookToHardBounds();
      return;
    }

    const decay = Math.pow(LOOK_DECELERATION_RATE, dt * 1000);
    const stepFactor = (1 - decay) / DECEL_LOG_RATE;
    const snapAlpha = 1 - Math.exp(-14 * dt);

    const applyAxisCoast = (
      val: number,
      vel: number,
      min: number | null,
      max: number | null,
    ): { val: number; vel: number } => {
      let nextVal = val;
      let nextVel = vel;
      if (Math.abs(nextVel) >= 0.015) {
        nextVal += nextVel * stepFactor;
        nextVel *= decay;
        if (Math.abs(nextVel) < 0.015) nextVel = 0;
      } else {
        nextVel = 0;
      }

      if (min !== null && nextVal < min) {
        nextVal += (min - nextVal) * snapAlpha;
        if (Math.abs(min - nextVal) < 1e-4) nextVal = min;
        nextVel = 0;
      } else if (max !== null && nextVal > max) {
        nextVal += (max - nextVal) * snapAlpha;
        if (Math.abs(max - nextVal) < 1e-4) nextVal = max;
        nextVel = 0;
      }
      return { val: nextVal, vel: nextVel };
    };

    if (this.currentMode === 'handlebars') {
      const yRes = applyAxisCoast(this.lookYaw, this.lookVelYaw, -HANDLEBARS_YAW_LIMIT, HANDLEBARS_YAW_LIMIT);
      const pRes = applyAxisCoast(this.lookPitch, this.lookVelPitch, HANDLEBARS_PITCH_MIN, HANDLEBARS_PITCH_MAX);
      this.lookYaw = yRes.val;
      this.lookVelYaw = yRes.vel;
      this.lookPitch = pRes.val;
      this.lookVelPitch = pRes.vel;
    } else if (this.currentMode === 'chase') {
      const yRes = applyAxisCoast(this.lookYaw, this.lookVelYaw, -CHASE_YAW_LIMIT, CHASE_YAW_LIMIT);
      const pRes = applyAxisCoast(this.lookPitch, this.lookVelPitch, CHASE_PITCH_MIN, CHASE_PITCH_MAX);
      this.lookYaw = yRes.val;
      this.lookVelYaw = yRes.vel;
      this.lookPitch = pRes.val;
      this.lookVelPitch = pRes.vel;
    } else if (this.currentMode === 'orbit') {
      const yRes = applyAxisCoast(this.orbitYaw, this.lookVelYaw, null, null);
      const pRes = applyAxisCoast(this.orbitPitch, -this.lookVelPitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
      this.orbitYaw = normalizeAngleRad(yRes.val);
      this.lookVelYaw = yRes.vel;
      this.orbitPitch = clamp(pRes.val, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
      this.lookVelPitch = -pRes.vel;
      return; // Never auto-recenter in orbit!
    } else if (this.currentMode === 'drone') {
      const yRes = applyAxisCoast(this.droneYaw, this.lookVelYaw, null, null);
      const pRes = applyAxisCoast(this.dronePitch, this.lookVelPitch, DRONE_PITCH_MIN, DRONE_PITCH_MAX);
      this.droneYaw = normalizeAngleRad(yRes.val);
      this.lookVelYaw = yRes.vel;
      this.dronePitch = clamp(pRes.val, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
      this.lookVelPitch = pRes.vel;
      return; // Never auto-recenter in drone!
    } else {
      const yRes = applyAxisCoast(this.strollYaw, this.lookVelYaw, null, null);
      const pRes = applyAxisCoast(this.strollPitch, this.lookVelPitch, STROLL_PITCH_MIN, STROLL_PITCH_MAX);
      this.strollYaw = normalizeAngleRad(yRes.val);
      this.lookVelYaw = yRes.vel;
      this.strollPitch = pRes.val;
      this.lookVelPitch = pRes.vel;
      return; // Never auto-recenter in stroll!
    }

    // 600ms recenter grace window (handlebars & chase only, suppressed in viewfinder hold)
    if (
      !this.viewfinderHold &&
      speedMs > 1.2 &&
      nowMs - this.lastLookReleaseAt > RECENTER_GRACE_MS &&
      Math.abs(this.lookVelYaw) < 0.05 &&
      Math.abs(this.lookVelPitch) < 0.05
    ) {
      const recenterDecay = Math.exp(-3.0 * dt);
      this.lookYaw *= recenterDecay;
      this.lookPitch *= recenterDecay;
      if (Math.abs(this.lookYaw) < 1e-4) this.lookYaw = 0;
      if (Math.abs(this.lookPitch) < 1e-4) this.lookPitch = 0;
    }
  }

  private computeHandlebarsTarget(
    aspect: number,
    baseFov: number,
    riderX: number,
    riderZ: number,
    groundY: number,
    headingRad: number,
    grade: number,
    cobbleBuzz: number,
    joltDip: number,
  ): void {
    const framing = computeHandlebarFraming(aspect, baseFov);
    const fwdX = Math.sin(headingRad);
    const fwdZ = -Math.cos(headingRad);

    // Couple eye offset subtly with bike pitch on Mount Royal hills so handlebars stay centered
    const cfp = 0.75 * Math.atan(grade) * 0.85;
    const cosC = Math.cos(cfp);
    const sinC = Math.sin(cfp);
    const relY = framing.eyeY - 0.14;
    const relBack = framing.seatBack;
    // Positive grade pitches nose UP (+cfp around +X): rear (+Z) drops slightly and shifts back
    const rotY = relY * cosC - relBack * sinC;
    const rotBack = relY * sinC + relBack * cosC;

    const camX = riderX - fwdX * rotBack;
    const camY = groundY + 0.14 + rotY + this.dampedHopY + cobbleBuzz + joltDip + this.thudY;
    const camZ = riderZ - fwdZ * rotBack;

    const lookYaw = headingRad + this.lookYaw;
    const lookX = Math.sin(lookYaw);
    const lookZ = -Math.cos(lookYaw);
    const lookDist = 26;
    const basePitchRad = -Math.atan2(framing.pitchDrop, lookDist);
    const totalPitch = clamp(basePitchRad + cfp + this.lookPitch + this.thudPitch, -1.2, 1.1);
    const horiz = lookDist * Math.cos(totalPitch);
    const vert = lookDist * Math.sin(totalPitch);

    this.targetPos.set(camX, camY, camZ);
    this.targetLook.set(camX + lookX * horiz, camY + vert, camZ + lookZ * horiz);
  }

  private computeChaseTarget(
    dt: number,
    aspect: number,
    riderX: number,
    riderZ: number,
    groundY: number,
    headingRad: number,
    sampleTerrain: (x: number, z: number) => number,
    buildings: readonly BuildingCollider[],
    vehicles: readonly VehicleCollider[],
  ): void {
    const narrow = smoothstep(1.3, 0.45, aspect);
    const desiredDist = 4.6 + 0.75 * narrow;
    const sideOffset = 0.82 * Math.min(1, aspect / 1.4);

    const lookYaw = headingRad + this.lookYaw;
    const lookX = Math.sin(lookYaw);
    const lookZ = -Math.cos(lookYaw);
    const sideX = Math.cos(lookYaw);
    const sideZ = Math.sin(lookYaw);

    const elevAngle = clamp(0.25 - this.lookPitch * 0.55, 0.06, 0.95);
    const cosE = Math.cos(elevAngle);
    const sinE = Math.sin(elevAngle);

    this.boomPivot.set(riderX, groundY + 1.25 + this.dampedHopY * 0.45, riderZ);

    const rawCamX = this.boomPivot.x - lookX * desiredDist * cosE + sideX * sideOffset;
    const rawCamY = this.boomPivot.y + desiredDist * sinE + 0.35;
    const rawCamZ = this.boomPivot.z - lookZ * desiredDist * cosE + sideZ * sideOffset;

    // Pull boom inward smoothly if a building or STM bus obstructs the ray
    const clearedDist = this.resolveBoomClearance(
      this.boomPivot.x,
      this.boomPivot.z,
      rawCamX,
      rawCamZ,
      desiredDist,
      1.6,
      buildings,
      vehicles,
    );
    if (this.snapNextFrame || !this.hasPose) {
      this.smoothedBoomDist = clearedDist;
    } else {
      const rate = clearedDist < this.smoothedBoomDist ? 20 : 6;
      this.smoothedBoomDist += (clearedDist - this.smoothedBoomDist) * (1 - Math.exp(-rate * dt));
      if (Math.abs(clearedDist - this.smoothedBoomDist) < 0.001) {
        this.smoothedBoomDist = clearedDist;
      }
    }
    const frac = desiredDist > 1e-3 ? clamp(this.smoothedBoomDist / desiredDist, 0.32, 1) : 1;

    const camX = this.boomPivot.x + (rawCamX - this.boomPivot.x) * frac;
    const camZ = this.boomPivot.z + (rawCamZ - this.boomPivot.z) * frac;
    const terrainFloor = sampleTerrain(camX, camZ) + 1.1;
    const camY = Math.max(
      this.boomPivot.y + (rawCamY - this.boomPivot.y) * frac + this.thudY * 0.6,
      terrainFloor,
    );

    this.targetPos.set(camX, camY, camZ);
    this.targetLook.set(
      riderX + lookX * 14,
      groundY + 1.38 + this.lookPitch * 6.5 + this.thudPitch * 14 * 0.6,
      riderZ + lookZ * 14,
    );
  }

  private computeOrbitTarget(
    dt: number,
    aspect: number,
    riderX: number,
    riderZ: number,
    groundY: number,
    headingRad: number,
    sampleTerrain: (x: number, z: number) => number,
    buildings: readonly BuildingCollider[],
    vehicles: readonly VehicleCollider[],
  ): void {
    if (!this.orbitInitialized) {
      this.orbitYaw = headingRad + 0.55;
      this.orbitPitch = 0.38;
      this.orbitRawPitch = 0.38;
      this.orbitRadius = aspect < 0.85 ? 8.0 : 6.5;
      this.smoothedOrbitRadius = this.orbitRadius;
      this.orbitInitialized = true;
    }
    this.orbitFocusX = riderX;
    this.orbitFocusZ = riderZ;

    const pivotY = groundY + 1.15;
    const clampedPitch = clamp(this.orbitPitch, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
    this.orbitPitch = clampedPitch;
    const cosP = Math.cos(clampedPitch);
    const sinP = Math.sin(clampedPitch);
    const dirX = Math.sin(this.orbitYaw);
    const dirZ = -Math.cos(this.orbitYaw);

    const rawCamX = riderX - dirX * this.orbitRadius * cosP;
    const rawCamZ = riderZ - dirZ * this.orbitRadius * cosP;

    let effectiveRadius = this.orbitRadius;
    if (this.orbitRadius <= 24 && (buildings.length > 0 || vehicles.length > 0)) {
      effectiveRadius = this.resolveBoomClearance(
        riderX,
        riderZ,
        rawCamX,
        rawCamZ,
        this.orbitRadius,
        2.0,
        buildings,
        vehicles,
      );
    }

    if (this.snapNextFrame || !this.hasPose) {
      this.smoothedOrbitRadius = effectiveRadius;
    } else {
      const rate = effectiveRadius < this.smoothedOrbitRadius ? 20 : 6;
      this.smoothedOrbitRadius +=
        (effectiveRadius - this.smoothedOrbitRadius) * (1 - Math.exp(-rate * dt));
      if (Math.abs(effectiveRadius - this.smoothedOrbitRadius) < 0.001) {
        this.smoothedOrbitRadius = effectiveRadius;
      }
    }

    const camX = riderX - dirX * this.smoothedOrbitRadius * cosP;
    const camZ = riderZ - dirZ * this.smoothedOrbitRadius * cosP;
    const terrainFloor = sampleTerrain(camX, camZ) + 1.2;
    const camY = Math.max(pivotY + this.smoothedOrbitRadius * sinP, terrainFloor);

    this.targetPos.set(camX, camY, camZ);
    this.targetLook.set(riderX, pivotY, riderZ);
  }

  private computeDroneTarget(
    dt: number,
    aspect: number,
    riderX: number,
    riderZ: number,
    groundY: number,
    headingRad: number,
    sampleTerrain: (x: number, z: number) => number,
    worldBounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
    droneMove?: { forward: number; right: number; up: number; fast?: boolean },
  ): void {
    if (!this.droneInitialized) {
      const fwdX = Math.sin(headingRad);
      const fwdZ = -Math.cos(headingRad);
      const entryAgl = aspect < 0.85 ? 32 : 26;
      this.dronePos.set(
        riderX - fwdX * 14,
        Math.min(groundY + entryAgl, DRONE_MAX_WORLD_Y),
        riderZ - fwdZ * 14,
      );
      this.droneVel.set(0, 0, 0);
      this.droneYaw = headingRad;
      this.dronePitch = -0.38;
      this.droneRawPitch = -0.38;
      this.droneInitialized = true;
    }

    const fwdX = Math.sin(this.droneYaw);
    const fwdZ = -Math.cos(this.droneYaw);
    const rightX = Math.cos(this.droneYaw);
    const rightZ = Math.sin(this.droneYaw);

    const speed = droneMove?.fast ? 38 : 18;
    const targetVx = droneMove ? (fwdX * droneMove.forward + rightX * droneMove.right) * speed : 0;
    const targetVz = droneMove ? (fwdZ * droneMove.forward + rightZ * droneMove.right) * speed : 0;
    const targetVy = droneMove ? droneMove.up * (droneMove.fast ? 24 : 14) : 0;

    const velAlpha = 1 - Math.exp(-7.5 * dt);
    this.droneVel.x += (targetVx - this.droneVel.x) * velAlpha;
    this.droneVel.y += (targetVy - this.droneVel.y) * velAlpha;
    this.droneVel.z += (targetVz - this.droneVel.z) * velAlpha;

    this.dronePos.x += this.droneVel.x * dt;
    this.dronePos.y += this.droneVel.y * dt;
    this.dronePos.z += this.droneVel.z * dt;

    if (worldBounds) {
      this.dronePos.x = clamp(this.dronePos.x, worldBounds.minX + 100, worldBounds.maxX - 100);
      this.dronePos.z = clamp(this.dronePos.z, worldBounds.minZ + 100, worldBounds.maxZ - 100);
    }

    const localGround = sampleTerrain(this.dronePos.x, this.dronePos.z);
    const minY = localGround + DRONE_MIN_AGL;
    const maxY = Math.min(localGround + DRONE_MAX_AGL, DRONE_MAX_WORLD_Y);
    this.dronePos.y = clamp(this.dronePos.y, minY, Math.max(minY, maxY));

    const lookDist = 30;
    const clampedPitch = clamp(this.dronePitch, -POLE_PITCH_LIMIT, POLE_PITCH_LIMIT);
    this.dronePitch = clampedPitch;
    const cosP = Math.cos(clampedPitch);
    const sinP = Math.sin(clampedPitch);

    this.targetPos.copy(this.dronePos);
    this.targetLook.set(
      this.dronePos.x + fwdX * lookDist * cosP,
      this.dronePos.y + lookDist * sinP,
      this.dronePos.z + fwdZ * lookDist * cosP,
    );
  }

  private computeStrollTarget(
    dt: number,
    riderX: number,
    riderZ: number,
    headingRad: number,
    speedMs: number,
    shakeAllowed: boolean,
    sampleTerrain: (x: number, z: number) => number,
    buildings: readonly BuildingCollider[],
    vehicles: readonly VehicleCollider[],
    worldBounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
    strollMove?: { forward: number; right: number; fast?: boolean },
  ): void {
    if (!this.strollInitialized) {
      this.strollPos.set(riderX, sampleTerrain(riderX, riderZ) + 1.68, riderZ);
      this.strollYaw = headingRad;
      this.strollPitch = -0.04;
      this.strollRawPitch = -0.04;
      this.strollWalkPhase = 0;
      this.strollInitialized = true;
    }

    const fwdX = Math.sin(this.strollYaw);
    const fwdZ = -Math.cos(this.strollYaw);
    const rightX = Math.cos(this.strollYaw);
    const rightZ = Math.sin(this.strollYaw);

    let activeWalkSpeed = speedMs;
    if (strollMove) {
      this.strollDetached = true;
      const mag = Math.hypot(strollMove.forward, strollMove.right);
      const walkSpeed = strollMove.fast ? 2.6 : 1.4;
      if (mag > 0.01) {
        const nf = strollMove.forward / Math.max(1, mag);
        const nr = strollMove.right / Math.max(1, mag);
        const vx = (fwdX * nf + rightX * nr) * walkSpeed;
        const vz = (fwdZ * nf + rightZ * nr) * walkSpeed;
        const proposedX = this.strollPos.x + vx * dt;
        const proposedZ = this.strollPos.z + vz * dt;
        const resolved = resolveRiderCollisions(
          proposedX,
          proposedZ,
          vx,
          vz,
          0.35,
          buildings,
          vehicles,
        );
        this.strollPos.x = resolved.x;
        this.strollPos.z = resolved.z;
        if (worldBounds) {
          this.strollPos.x = clamp(this.strollPos.x, worldBounds.minX + 120, worldBounds.maxX - 120);
          this.strollPos.z = clamp(this.strollPos.z, worldBounds.minZ + 120, worldBounds.maxZ - 120);
        }
        activeWalkSpeed = Math.hypot(resolved.vx, resolved.vz);
      } else {
        activeWalkSpeed = 0;
      }
    } else if (!this.strollDetached) {
      this.strollPos.x = riderX;
      this.strollPos.z = riderZ;
    }

    if (activeWalkSpeed > 0.15) {
      this.strollWalkPhase += dt * activeWalkSpeed * 5.2;
    }
    const walkBob = shakeAllowed
      ? Math.sin(this.strollWalkPhase) * 0.015 * smoothstep(0.25, 0.75, activeWalkSpeed)
      : 0;

    const localGround = sampleTerrain(this.strollPos.x, this.strollPos.z);
    const eyeY = localGround + 1.68 + walkBob;
    this.strollPos.y = eyeY;

    const lookDist = 20;
    const cosP = Math.cos(this.strollPitch);
    const sinP = Math.sin(this.strollPitch);

    this.targetPos.set(this.strollPos.x, eyeY, this.strollPos.z);
    this.targetLook.set(
      this.strollPos.x + fwdX * lookDist * cosP,
      eyeY + lookDist * sinP,
      this.strollPos.z + fwdZ * lookDist * cosP,
    );
  }

  private resolveBoomClearance(
    pivotX: number,
    pivotZ: number,
    desiredX: number,
    desiredZ: number,
    fullDist: number,
    minDist: number,
    buildings: readonly BuildingCollider[],
    vehicles: readonly VehicleCollider[],
  ): number {
    if (buildings.length === 0 && vehicles.length === 0) return fullDist;
    const camRadius = 0.45;
    const steps = 12;

    const isObstructed = (t: number): boolean => {
      const sx = pivotX + (desiredX - pivotX) * t;
      const sz = pivotZ + (desiredZ - pivotZ) * t;
      for (let i = 0; i < buildings.length; i++) {
        if (resolveCirclePolygonCollision(sx, sz, camRadius, buildings[i]).hit) {
          return true;
        }
      }
      for (let i = 0; i < vehicles.length; i++) {
        if (resolveCircleOBBCollision(sx, sz, camRadius, vehicles[i]).hit) {
          return true;
        }
      }
      return false;
    };

    for (let s = 1; s <= steps; s++) {
      const hiInit = s / steps;
      if (isObstructed(hiInit)) {
        let lo = (s - 1) / steps;
        let hi = hiInit;
        for (let iter = 0; iter < 4; iter++) {
          const mid = (lo + hi) * 0.5;
          if (isObstructed(mid)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        return Math.max(minDist, fullDist * lo - 0.15);
      }
    }
    return fullDist;
  }
}
