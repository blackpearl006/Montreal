import {
  resolveRiderCollisions,
  type BuildingCollider,
  type VehicleCollider,
} from '../collision';
import { isOnF1Circuit, normalizeAngleRad } from '../neighborhoods';
import type { CameraMode } from '../types';
import type { VehicleMode } from '../bixiBike';

export type { VehicleMode };

export const RIDE_THROTTLE_KEYS: ReadonlySet<string> = new Set(['w', 'arrowup']);
export const RIDE_BRAKE_KEYS: ReadonlySet<string> = new Set(['s', 'arrowdown']);
export const RIDE_STEER_KEYS: ReadonlySet<string> = new Set([
  'a',
  'd',
  'arrowleft',
  'arrowright',
]);
export const RIDE_MOVE_KEYS: ReadonlySet<string> = new Set([
  ...RIDE_THROTTLE_KEYS,
  ...RIDE_BRAKE_KEYS,
  ...RIDE_STEER_KEYS,
]);

/**
 * ONLY S / ArrowDown (brake) disengages Cruise among movement keys.
 * Lateral steering (A/D/ArrowLeft/ArrowRight) and throttle boost (W/ArrowUp) NEVER cancel Cruise
 * (including in Stroll+Cruise).
 * In Drone mode, movement keys fly the drone and never touch bike Cruise.
 */
export function shouldCancelCruiseOnKey(key: string, viewMode: CameraMode): boolean {
  if (viewMode === 'drone') return false;
  return RIDE_BRAKE_KEYS.has(key.toLowerCase());
}

export interface TouchInputState {
  steer: number; // -1 (left) .. 0 .. +1 (right)
  pedal: boolean;
  brake: boolean;
}

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RideRoadSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: number;
  name?: string;
}

export interface RidePhysicsState {
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  steerAngle: number;
  hopY: number;
  hopVel: number;
  isEbike: boolean;
  vehicleMode: VehicleMode;
  isCruising: boolean;
  potholeJolt: number;
}

export interface RideStepParams {
  dt: number;
  grade: number;
  accel?: boolean;
  brake?: boolean;
  left?: boolean;
  right?: boolean;
  sprint?: boolean;
  /** Optional pre-combined steer input in [-1, +1] where +1 = left, -1 = right. */
  manualSteer?: number;
  bounds?: WorldBounds;
  boundsMargin?: number;
  roadsInChunk?: readonly RideRoadSegment[];
  buildings?: readonly BuildingCollider[];
  vehicles?: readonly VehicleCollider[];
}

export interface RideStepResult {
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  speedKmh: number;
  steerAngle: number;
  hopY: number;
  potholeJolt: number;
  grade: number;
  pedaling: boolean;
  braking: boolean;
  hitWall: boolean;
  hitVehicle: VehicleCollider['kind'] | null;
  impactSpeed: number;
  nearMissKind: VehicleCollider['kind'] | null;
  /** 0..1 on the single edge-triggered impact transition frame; 0 while locked or cooling down. */
  wallImpact: number;
  /** True on the frame a head-on solid impact triggers a calm stop + bounce-back. */
  headOnStop: boolean;
  /** True while wall-contact lock is active. */
  wallLocked: boolean;
  /** Outward contact normal X while wall-locked, else 0. */
  blockNx: number;
  /** Outward contact normal Z while wall-locked, else 0. */
  blockNz: number;
  /** True on the single step frame immediately following a triggered bunny-hop. */
  justHopped?: boolean;
}

export interface RidePhysicsInit {
  x?: number;
  z?: number;
  headingDeg?: number;
  isEbike?: boolean;
  vehicleMode?: VehicleMode;
  isCruising?: boolean;
}

const RIDER_RADIUS_M = 0.72;
const DEFAULT_BOUNDS_MARGIN_M = 120;
const MAX_STEP_DT_SEC = 0.1;
const HOP_COOLDOWN_SEC = 0.25;

// Montréal Motorcycle 80 km/h (22.22 m/s) physics constants
export const MOTORCYCLE_MAX_SPEED_MS = 80 / 3.6; // 22.2222... m/s (80.0 km/h)
const MOTO_ACCEL_MS2 = 9.0;
const MOTO_BRAKE_DECEL_MS2 = 18.5;
const MOTO_CRUISE_ACCEL_MS2 = 7.4;
const MOTO_CRUISE_DECEL_MS2 = 13.5;

// Cruise + steering grace window & gentle progressive touch steering
const CRUISE_MANUAL_COOLDOWN_SEC = 1.25; // Hold manually steered heading before autopilot resumes
const CRUISE_AUTOPILOT_RAMP_RATE = 2.0;  // 0.5s smooth blend-in after cooldown
const TOUCH_STEER_BASE = 0.58;           // Gentle micro-correction on quick thumb taps
const TOUCH_STEER_MAX = 0.76;            // Full comfortable turn authority when held
const TOUCH_STEER_RAMP_SEC = 0.45;       // Progressive touch ramp duration
const TOUCH_STEER_SLEW = 5.4;            // Soft handlebar slew for touch steering
const KEY_CRUISE_STEER_SLEW = 8.5;       // Crisp keyboard steering in Cruise
const KEY_MANUAL_STEER_SLEW = 9.5;       // Crisp keyboard steering in Manual

// Zero-vibration wall bounce-back & calm stop state machine
const WALL_BOUNCE_MIN_M = 0.32;
const WALL_BOUNCE_MAX_M = 0.41;         // ~0.38m at 4 m/s -> 0.72 + 0.38 = 1.10m > 0.951m BIXI front wheel
const WALL_BOUNCE_RATE = 18.0;          // 95% settled in 0.17s; snaps < 0.0005m by ~0.37s
const WALL_BOUNCE_EPS_M = 0.0005;       // 0.5mm snap guarantees 0.000000m settled jitter
const WALL_BLOCK_MIN_SEC = 0.25;        // Minimum 0.25s wall-lock grace hold
const WALL_HEAD_ON_DOT = 0.50;          // -(fwd · N) >= 0.50 triggers bounce-back + calm stop
const WALL_RELEASE_DOT = 0.25;          // dot(fwd, blockN) > 0.25 immediately releases wall lock
const WALL_PROBE_DIST_M = 0.62;         // 1.10m - 0.62m = 0.48m < 0.72m -> detects wall/stopped bus
const WALL_IMPACT_MIN_SPEED = 0.65;     // m/s minimum impact for audio/camera thud
const WALL_IMPACT_COOLDOWN_SEC = 0.65;  // Prevents repeating bump audio
const WALL_PIVOT_TURN_SCALE = 2.6;      // ~1.25 rad/s at full steer -> turns clear in ~1.0–1.5s
const WALL_REVERSE_MAX_MS = 1.6;        // Gentle reverse walk-back speed when S held after wall hit
const WALL_REVERSE_ACCEL = 6.0;         // Smooth ramp to reverse walk-back

/**
 * Pure, DOM-free and Three.js-free BIXI bicycle kinematics, Cruise road-following,
 * wall-lock & one-time bounce-back stop, building/vehicle collision sliding,
 * bunny-hop arc, and near-miss detection.
 */
export class RidePhysics {
  private x: number;
  private z: number;
  private headingRad: number;
  private speedMs = 0;
  private steerAngle = 0;
  private hopY = 0;
  private hopVel = 0;
  private hopCooldownSec = 0;
  private pendingHopEvent = false;
  private isEbike: boolean;
  private vehicleMode: VehicleMode;
  private isCruising: boolean;
  private potholeJolt = 0;
  private touchInput: TouchInputState = { steer: 0, pedal: false, brake: false };

  // Cruise steering grace window & touch steering progression
  private cruiseManualCooldownSec = 0;
  private cruiseAutopilotBlend = 1;
  private touchSteerHoldSec = 0;

  // Wall-lock & one-time exponential bounce-back state
  private blockNx = 0;
  private blockNz = 0;
  private blockHoldTimerSec = 0;
  private blockSource: 'wall' | 'vehicle' | null = null;
  private bounceActive = false;
  private bounceRemX = 0;
  private bounceRemZ = 0;
  private wallImpactCooldownSec = 0;
  private grazeTurnSign: 1 | -1 = 1;
  private reverseWalkActive = false;
  private reverseSpeedMs = 0;

  constructor(init: RidePhysicsInit = {}) {
    this.x = init.x ?? -186.8;
    this.z = init.z ?? 271.0;
    this.headingRad = ((init.headingDeg ?? 34.6) * Math.PI) / 180;
    this.vehicleMode = init.vehicleMode ?? (init.isEbike ? 'ebike' : 'classic');
    this.isEbike = this.vehicleMode === 'ebike';
    this.isCruising = init.isCruising ?? false;
    if (this.isCruising) {
      this.speedMs = this.vehicleMode === 'motorcycle' ? 11.0 : 4.2;
    }
  }

  getState(): Readonly<RidePhysicsState> {
    return {
      x: this.x,
      z: this.z,
      headingRad: this.headingRad,
      speedMs: this.speedMs,
      steerAngle: this.steerAngle,
      hopY: this.hopY,
      hopVel: this.hopVel,
      isEbike: this.isEbike,
      vehicleMode: this.vehicleMode,
      isCruising: this.isCruising,
      potholeJolt: this.potholeJolt,
    };
  }

  getTouchInput(): Readonly<TouchInputState> {
    return { ...this.touchInput };
  }

  setTouchInput(partial: Partial<TouchInputState>): void {
    this.touchInput = { ...this.touchInput, ...partial };
    if (partial.brake) {
      this.isCruising = false;
      this.cruiseManualCooldownSec = 0;
      this.cruiseAutopilotBlend = 1;
    }
  }

  jumpTo(
    x: number,
    z: number,
    headingDeg: number,
    opts?: { ebike?: boolean; vehicleMode?: VehicleMode; cruise?: boolean },
  ): void {
    this.x = x;
    this.z = z;
    this.headingRad = (headingDeg * Math.PI) / 180;
    if (opts?.vehicleMode !== undefined) {
      this.vehicleMode = opts.vehicleMode;
      this.isEbike = opts.vehicleMode === 'ebike';
    } else if (opts?.ebike !== undefined) {
      this.vehicleMode = opts.ebike ? 'ebike' : 'classic';
      this.isEbike = opts.ebike;
    }
    if (opts?.cruise !== undefined) this.isCruising = opts.cruise;
    this.speedMs = this.isCruising ? (this.vehicleMode === 'motorcycle' ? 11.0 : 4.8) : 0;
    this.steerAngle = 0;
    this.hopY = 0;
    this.hopVel = 0;
    this.potholeJolt = 0;
    this.resetTransientMotionState();
  }

  getVehicleMode(): VehicleMode {
    return this.vehicleMode;
  }

  setVehicleMode(mode: VehicleMode): VehicleMode {
    this.vehicleMode = mode;
    this.isEbike = mode === 'ebike';
    // Clamp down cleanly if switching from 80 km/h motorcycle back to BIXI/E-BIXI
    if (mode !== 'motorcycle') {
      const cap = mode === 'ebike' ? 10.5 : 8.6;
      if (this.speedMs > cap) this.speedMs = cap;
    }
    return this.vehicleMode;
  }

  setEbike(enabled: boolean): boolean {
    this.setVehicleMode(enabled ? 'ebike' : 'classic');
    return this.isEbike;
  }

  toggleEbike(): boolean {
    return this.setEbike(!this.isEbike);
  }

  setCruising(enabled: boolean): boolean {
    this.isCruising = enabled;
    if (enabled) {
      this.cruiseManualCooldownSec = 0;
      this.cruiseAutopilotBlend = 1;
      const blockedAhead =
        this.blockSource !== null &&
        Math.sin(this.headingRad) * this.blockNx + -Math.cos(this.headingRad) * this.blockNz <=
          WALL_RELEASE_DOT;
      if (!blockedAhead) {
        if (this.vehicleMode === 'motorcycle') {
          if (this.speedMs < 10.0) this.speedMs = 10.0;
        } else if (this.speedMs < 4) {
          this.speedMs = 5.2;
        }
      }
    }
    return this.isCruising;
  }

  toggleCruise(): boolean {
    return this.setCruising(!this.isCruising);
  }

  /**
   * Triggers a BIXI bunny-hop when grounded and off cooldown.
   * Returns false if already airborne or within the 0.25 s post-landing cooldown.
   */
  triggerHop(): boolean {
    if (this.hopY > 0.01 || this.hopVel > 0 || this.hopCooldownSec > 0) return false;
    this.hopVel = 3.2;
    this.pendingHopEvent = true;
    return true;
  }

  /**
   * Applies tactile Montreal pothole impact impulse and camera jolt.
   */
  applyPotholeHit(): void {
    this.potholeJolt = 1.0;
    this.speedMs = Math.max(1.2, this.speedMs * 0.72);
  }

  /**
   * Clears any active pothole camera jolt immediately (e.g., when switching to Gentle mode).
   */
  clearPotholeJolt(): void {
    this.potholeJolt = 0;
  }

  private clearWallLock(): void {
    this.blockNx = 0;
    this.blockNz = 0;
    this.blockHoldTimerSec = 0;
    this.blockSource = null;
  }

  private resetTransientMotionState(): void {
    this.cruiseManualCooldownSec = 0;
    this.cruiseAutopilotBlend = 1;
    this.touchSteerHoldSec = 0;
    this.clearWallLock();
    this.bounceActive = false;
    this.bounceRemX = 0;
    this.bounceRemZ = 0;
    this.wallImpactCooldownSec = 0;
    this.grazeTurnSign = 1;
    this.reverseWalkActive = false;
    this.reverseSpeedMs = 0;
    this.hopCooldownSec = 0;
    this.pendingHopEvent = false;
  }

  private applyClampedPosition(
    cx: number,
    cz: number,
    bounds?: WorldBounds,
    boundsMargin?: number,
  ): void {
    if (bounds) {
      const margin = boundsMargin ?? DEFAULT_BOUNDS_MARGIN_M;
      const effMarginX = bounds.maxX - bounds.minX > margin * 2 ? margin : 0;
      const effMarginZ = bounds.maxZ - bounds.minZ > margin * 2 ? margin : 0;
      this.x = Math.max(bounds.minX + effMarginX, Math.min(bounds.maxX - effMarginX, cx));
      this.z = Math.max(bounds.minZ + effMarginZ, Math.min(bounds.maxZ - effMarginZ, cz));
    } else {
      this.x = cx;
      this.z = cz;
    }
  }

  step(params: RideStepParams): RideStepResult {
    const dt = Number.isFinite(params.dt)
      ? Math.max(0, Math.min(MAX_STEP_DT_SEC, params.dt))
      : 0;
    const grade = Number.isFinite(params.grade) ? params.grade : 0;
    const justHopped = this.pendingHopEvent;
    this.pendingHopEvent = false;
    const accelPressed = Boolean(params.accel) || this.touchInput.pedal;
    const brakePressed = Boolean(params.brake) || this.touchInput.brake;
    const sprintPressed = Boolean(params.sprint);
    const buildings = params.buildings ?? [];
    const vehicles = params.vehicles ?? [];

    // 1. Decay timers
    this.wallImpactCooldownSec = Math.max(0, this.wallImpactCooldownSec - dt);
    this.blockHoldTimerSec = Math.max(0, this.blockHoldTimerSec - dt);

    let wallImpact = 0;
    let headOnStop = false;
    let hitWall = false;
    let hitVehicle: VehicleCollider['kind'] | null = null;
    let impactSpeed = 0;

    // 2. Brake ALWAYS disengages Cruise (keyboard S/ArrowDown or touch brake)
    if (brakePressed && this.isCruising) {
      this.isCruising = false;
      this.cruiseManualCooldownSec = 0;
      this.cruiseAutopilotBlend = 1;
    }

    // Separate keyboard and progressive gentle touch steering
    const kbSteer =
      params.manualSteer !== undefined
        ? params.manualSteer
        : (params.left ? 1 : 0) - (params.right ? 1 : 0);

    const rawTouchSteer = -this.touchInput.steer; // +1 = left, -1 = right
    if (Math.abs(rawTouchSteer) > 0.05) {
      this.touchSteerHoldSec = Math.min(TOUCH_STEER_RAMP_SEC, this.touchSteerHoldSec + dt);
    } else {
      this.touchSteerHoldSec = 0;
    }
    const touchRamp = Math.min(1, this.touchSteerHoldSec / TOUCH_STEER_RAMP_SEC);
    const touchGain = TOUCH_STEER_BASE + (TOUCH_STEER_MAX - TOUCH_STEER_BASE) * touchRamp;
    const effectiveTouchSteer = rawTouchSteer * touchGain;

    const isTouchOnlySteer = Math.abs(kbSteer) <= 0.05 && Math.abs(rawTouchSteer) > 0.05;
    const manualSteerInput = Math.max(-1, Math.min(1, kbSteer + effectiveTouchSteer));

    // 3. Wall-lock release checks (BEFORE speed integration)
    const curFwdX = Math.sin(this.headingRad);
    const curFwdZ = -Math.cos(this.headingRad);

    // Reverse walk-back release on S (ONLY while wall-locked — open-space braking stays at 0)
    if (this.blockSource !== null && brakePressed) {
      this.clearWallLock();
      this.reverseWalkActive = true;
    }
    if (!brakePressed) {
      this.reverseWalkActive = false;
      this.reverseSpeedMs = 0;
    }

    // Steer-away release (dot(heading, blockN) > 0.25) or dynamic obstacle cleared probe
    if (this.blockSource !== null) {
      const fwdDotN = curFwdX * this.blockNx + curFwdZ * this.blockNz;
      if (fwdDotN > WALL_RELEASE_DOT) {
        this.clearWallLock();
      } else if (this.blockHoldTimerSec <= 0) {
        const probeX = this.x - this.blockNx * WALL_PROBE_DIST_M;
        const probeZ = this.z - this.blockNz * WALL_PROBE_DIST_M;
        if (this.blockSource === 'wall' && buildings.length > 0) {
          const probe = resolveRiderCollisions(probeX, probeZ, 0, 0, RIDER_RADIUS_M, buildings, []);
          if (!probe.hitWall) {
            this.clearWallLock();
          }
        } else if (this.blockSource === 'vehicle' && vehicles.length > 0) {
          const probe = resolveRiderCollisions(probeX, probeZ, 0, 0, RIDER_RADIUS_M, [], vehicles);
          if (probe.hitVehicle === null) {
            this.clearWallLock();
          }
        }
      }
    }

    // 4. One-time smooth exponential bounce-back step
    if (this.bounceActive && dt > 0) {
      const alpha = 1 - Math.exp(-WALL_BOUNCE_RATE * dt);
      let bx = this.bounceRemX * alpha;
      let bz = this.bounceRemZ * alpha;
      this.bounceRemX -= bx;
      this.bounceRemZ -= bz;
      if (Math.hypot(this.bounceRemX, this.bounceRemZ) < WALL_BOUNCE_EPS_M) {
        bx += this.bounceRemX;
        bz += this.bounceRemZ;
        this.bounceRemX = 0;
        this.bounceRemZ = 0;
        this.bounceActive = false;
      }
      const bCol = resolveRiderCollisions(
        this.x + bx,
        this.z + bz,
        0,
        0,
        RIDER_RADIUS_M,
        buildings,
        vehicles,
      );
      this.applyClampedPosition(bCol.x, bCol.z, params.bounds, params.boundsMargin);
      if (bCol.hitWall || bCol.hitVehicle !== null) {
        // Narrow alley / rear obstacle guard: stop rebound cleanly with zero pinch
        this.bounceRemX = 0;
        this.bounceRemZ = 0;
        this.bounceActive = false;
      }
    }

    // 5. Steering, speed integration & wall-lock acceleration clamp
    const isMoto = this.vehicleMode === 'motorcycle';
    const onF1Track = isOnF1Circuit(this.x, this.z);
    const maxSpeed = isMoto
      ? MOTORCYCLE_MAX_SPEED_MS
      : onF1Track
        ? 14.5
        : this.isEbike
          ? sprintPressed
            ? 10.5
            : 8.8
          : sprintPressed
            ? 8.6
            : 6.7;

    const lockedIntoWall =
      this.blockSource !== null &&
      curFwdX * this.blockNx + curFwdZ * this.blockNz <= WALL_RELEASE_DOT;

    if (lockedIntoWall) {
      // Clamp speed & forward acceleration strictly to 0 -> 0.000m jitter while holding W or on hills
      this.speedMs = 0;
      if (this.isCruising) {
        // User explicitly re-engaged Cruise while facing a wall: gently pivot clear until released
        const cross = curFwdX * this.blockNz - curFwdZ * this.blockNx;
        if (Math.abs(cross) >= 0.08) {
          this.grazeTurnSign = cross >= 0 ? 1 : -1;
        }
        this.headingRad += this.grazeTurnSign * 1.4 * dt;
        this.steerAngle +=
          (-this.grazeTurnSign * 0.38 - this.steerAngle) * Math.min(1, dt * 8.0);
      } else {
        const steerSlew = isTouchOnlySteer ? TOUCH_STEER_SLEW : KEY_MANUAL_STEER_SLEW;
        this.steerAngle += (manualSteerInput * 0.48 - this.steerAngle) * Math.min(1, dt * steerSlew);
        const turnRate = this.steerAngle * WALL_PIVOT_TURN_SCALE;
        this.headingRad -= turnRate * dt;
      }

      // Immediately release lock once heading clears the wall normal
      if (
        Math.sin(this.headingRad) * this.blockNx + -Math.cos(this.headingRad) * this.blockNz >
        WALL_RELEASE_DOT
      ) {
        this.clearWallLock();
      }
    } else if (this.reverseWalkActive && brakePressed) {
      // Smooth collision-checked reverse walk-back when S is held after a wall stop
      this.speedMs = 0;
      this.reverseSpeedMs = Math.min(WALL_REVERSE_MAX_MS, this.reverseSpeedMs + WALL_REVERSE_ACCEL * dt);
      const steerSlew = isTouchOnlySteer ? TOUCH_STEER_SLEW : KEY_MANUAL_STEER_SLEW;
      this.steerAngle += (manualSteerInput * 0.48 - this.steerAngle) * Math.min(1, dt * steerSlew);
      this.headingRad += this.steerAngle * 0.65 * dt;

      const revFwdX = Math.sin(this.headingRad);
      const revFwdZ = -Math.cos(this.headingRad);
      const revCol = resolveRiderCollisions(
        this.x - revFwdX * this.reverseSpeedMs * dt,
        this.z - revFwdZ * this.reverseSpeedMs * dt,
        -revFwdX * this.reverseSpeedMs,
        -revFwdZ * this.reverseSpeedMs,
        RIDER_RADIUS_M,
        buildings,
        vehicles,
      );
      this.applyClampedPosition(revCol.x, revCol.z, params.bounds, params.boundsMargin);
      hitWall = revCol.hitWall;
      hitVehicle = revCol.hitVehicle;
      impactSpeed = revCol.impactSpeed;
      if (revCol.hitWall || revCol.hitVehicle !== null) {
        this.reverseSpeedMs = Math.min(this.reverseSpeedMs, Math.hypot(revCol.vx, revCol.vz));
      }
    } else {
      // Normal Cruise or Manual riding
      const maxSteer = isMoto
        ? 0.48 / (1 + this.speedMs * 0.085)
        : 0.48 / (1 + this.speedMs * 0.075);
      const motoHighSpeedSlewScale = isMoto
        ? Math.max(0.68, 1 - Math.max(0, this.speedMs - 8) * 0.022)
        : 1;

      if (this.isCruising) {
        if (isMoto) {
          // 80 km/h (22.22 m/s) Motorcycle Cruise with smooth hill-torque & corner easing
          const gradeScale = Math.max(0.78, Math.min(1.0, 1 - Math.max(0, grade) * 0.65));
          const turnScale = Math.max(0.54, 1 - Math.abs(this.steerAngle) * 1.45);
          const cruiseTarget = MOTORCYCLE_MAX_SPEED_MS * gradeScale * turnScale;
          if (accelPressed) {
            const gravityAccel = -grade * 7.5;
            const drag = 0.06 * this.speedMs + 0.0045 * this.speedMs * this.speedMs;
            this.speedMs += (MOTO_ACCEL_MS2 + gravityAccel - drag * 0.5) * dt;
            this.speedMs = Math.max(0, Math.min(MOTORCYCLE_MAX_SPEED_MS, this.speedMs));
          } else {
            const speedDelta = cruiseTarget - this.speedMs;
            const rate = speedDelta >= 0 ? MOTO_CRUISE_ACCEL_MS2 : MOTO_CRUISE_DECEL_MS2;
            this.speedMs += Math.sign(speedDelta) * Math.min(Math.abs(speedDelta), rate * dt);
            this.speedMs = Math.max(0, Math.min(MOTORCYCLE_MAX_SPEED_MS, this.speedMs));
          }
        } else {
          const baseCruiseTarget = onF1Track ? 10.5 : this.isEbike ? 6.6 : 5.2;
          const gradeScale = Math.max(0.55, Math.min(1.35, 1 - grade * 2.2));
          const cruiseTarget = baseCruiseTarget * gradeScale;
          if (accelPressed) {
            // Allow W / Pedal to boost above Cruise target without cancelling Cruise
            const pedalPower = onF1Track ? 11.5 : this.isEbike ? 8.0 : sprintPressed ? 6.8 : 5.2;
            const gravityAccel = -grade * 14.0;
            const drag = 0.15 * this.speedMs + 0.014 * this.speedMs * this.speedMs;
            this.speedMs += (pedalPower + gravityAccel - drag * 0.5) * dt;
            const downhillBonus = Math.max(0, -grade * 4.5);
            this.speedMs = Math.max(0, Math.min(maxSpeed + downhillBonus, this.speedMs));
          } else {
            this.speedMs += (cruiseTarget - this.speedMs) * Math.min(1, dt * 2.5);
          }
        }

        let steerTarget: number;
        let steerSlew: number;
        if (Math.abs(manualSteerInput) > 0.02) {
          // Active manual steering overrides autopilot completely and arms post-steer grace window
          this.cruiseManualCooldownSec = CRUISE_MANUAL_COOLDOWN_SEC;
          this.cruiseAutopilotBlend = 0;
          steerTarget = manualSteerInput * maxSteer;
          steerSlew = (isTouchOnlySteer ? TOUCH_STEER_SLEW : KEY_CRUISE_STEER_SLEW) * motoHighSpeedSlewScale;
        } else if (this.cruiseManualCooldownSec > 0) {
          // Post-steer grace window: straighten bars and hold rider's chosen heading cleanly
          this.cruiseManualCooldownSec = Math.max(0, this.cruiseManualCooldownSec - dt);
          steerTarget = 0;
          steerSlew = 8.0;
        } else {
          // Smooth 0.5s autopilot blend-in so Cruise never jerks or snaps back
          this.cruiseAutopilotBlend = Math.min(
            1,
            this.cruiseAutopilotBlend + dt * CRUISE_AUTOPILOT_RAMP_RATE,
          );
          const rawAutoSteer =
            this.computeCruiseSteering(params.roadsInChunk ?? []) * this.cruiseAutopilotBlend;
          steerTarget = isMoto
            ? Math.max(-maxSteer, Math.min(maxSteer, rawAutoSteer))
            : rawAutoSteer;
          steerSlew = 5.5 * motoHighSpeedSlewScale;
        }
        this.steerAngle += (steerTarget - this.steerAngle) * Math.min(1, dt * steerSlew);
      } else {
        if (isMoto) {
          const gravityAccel = -grade * 7.5;
          const drag = 0.22 * this.speedMs + 0.008 * this.speedMs * this.speedMs;
          if (accelPressed) {
            const driveDrag = 0.06 * this.speedMs + 0.0045 * this.speedMs * this.speedMs;
            this.speedMs += (MOTO_ACCEL_MS2 + gravityAccel - driveDrag * 0.5) * dt;
          } else if (brakePressed) {
            this.speedMs -= MOTO_BRAKE_DECEL_MS2 * dt;
          } else {
            this.speedMs += (gravityAccel - drag) * dt;
          }
          this.speedMs = Math.max(0, Math.min(MOTORCYCLE_MAX_SPEED_MS, this.speedMs));
        } else {
          const pedalPower = onF1Track ? 11.5 : this.isEbike ? 8.0 : sprintPressed ? 6.8 : 5.2;
          const gravityAccel = -grade * 14.0;
          const drag = 0.15 * this.speedMs + 0.014 * this.speedMs * this.speedMs;

          if (accelPressed) {
            this.speedMs += (pedalPower + gravityAccel - drag * 0.5) * dt;
          } else if (brakePressed) {
            this.speedMs -= 11.5 * dt;
          } else {
            this.speedMs += (gravityAccel - drag) * dt;
          }

          const downhillBonus = Math.max(0, -grade * 4.5);
          this.speedMs = Math.max(0, Math.min(maxSpeed + downhillBonus, this.speedMs));
        }

        const targetSteer = manualSteerInput * maxSteer;
        const steerSlew =
          (isTouchOnlySteer ? TOUCH_STEER_SLEW : KEY_MANUAL_STEER_SLEW) * motoHighSpeedSlewScale;
        this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerSlew);
      }

      const turnRate = isMoto
        ? this.steerAngle *
          Math.min(2.6, 0.45 + this.speedMs * 0.32) *
          (1 / (1 + Math.max(0, this.speedMs - 8) * 0.065))
        : this.steerAngle * Math.min(1.4, 0.35 + this.speedMs * 0.24);
      this.headingRad -= turnRate * dt;

      // 6. Forward integration & collision resolution
      const fwdX = Math.sin(this.headingRad);
      const fwdZ = -Math.cos(this.headingRad);
      const proposedX = this.x + fwdX * this.speedMs * dt;
      const proposedZ = this.z + fwdZ * this.speedMs * dt;

      const col = resolveRiderCollisions(
        proposedX,
        proposedZ,
        fwdX * this.speedMs,
        fwdZ * this.speedMs,
        RIDER_RADIUS_M,
        buildings,
        vehicles,
      );

      this.applyClampedPosition(col.x, col.z, params.bounds, params.boundsMargin);
      hitWall = col.hitWall;
      hitVehicle = col.hitVehicle;
      impactSpeed = col.impactSpeed;

      if (col.hitWall || col.hitVehicle !== null) {
        const nx = col.normalX;
        const nz = col.normalZ;
        const hasNormal = nx !== 0 || nz !== 0;
        const intoDot = hasNormal ? -(fwdX * nx + fwdZ * nz) : 1.0;

        if (intoDot >= WALL_HEAD_ON_DOT) {
          // Head-on / steep impact (>= 30° into wall): smooth one-time bounce-back + calm stop
          this.speedMs = 0;
          if (this.isCruising) {
            this.isCruising = false;
            this.cruiseManualCooldownSec = 0;
            this.cruiseAutopilotBlend = 1;
          }
          headOnStop = true;

          this.blockNx = nx;
          this.blockNz = nz;
          this.blockHoldTimerSec = WALL_BLOCK_MIN_SEC;
          this.blockSource = col.hitVehicle !== null ? 'vehicle' : 'wall';

          if (hasNormal) {
            const bounceDist = Math.max(
              WALL_BOUNCE_MIN_M,
              Math.min(WALL_BOUNCE_MAX_M, WALL_BOUNCE_MIN_M + 0.015 * Math.min(col.impactSpeed, 6.0)),
            );
            this.bounceRemX = nx * bounceDist;
            this.bounceRemZ = nz * bounceDist;
            this.bounceActive = true;
          }

          if (this.wallImpactCooldownSec <= 0 && col.impactSpeed >= WALL_IMPACT_MIN_SPEED) {
            wallImpact = Math.max(0.25, Math.min(1.0, col.impactSpeed / 5.5));
            this.wallImpactCooldownSec = WALL_IMPACT_COOLDOWN_SEC;
          }
        } else {
          // Shallow graze (< 30° into wall): smooth dt-scaled tangential facade slide (Cruise stays ON)
          const slideSpeed = Math.hypot(col.vx, col.vz);
          this.speedMs = Math.min(this.speedMs, slideSpeed * Math.exp(-1.5 * dt));

          // Turn Cruise heading AWAY from the grazed wall (d(fwd · N)/dθ = fwdX*nz - fwdZ*nx = cross)
          if (this.isCruising && hasNormal) {
            const cross = fwdX * nz - fwdZ * nx;
            if (Math.abs(cross) >= 0.08) {
              this.grazeTurnSign = cross >= 0 ? 1 : -1;
            }
            this.headingRad += this.grazeTurnSign * dt * 1.8;
          }

          if (this.wallImpactCooldownSec <= 0 && col.impactSpeed >= 1.6) {
            wallImpact = Math.max(0.25, Math.min(0.6, col.impactSpeed / 6.0));
            this.wallImpactCooldownSec = WALL_IMPACT_COOLDOWN_SEC;
          }
        }
      }
    }

    if (dt > 0) {
      if (this.hopY > 0 || this.hopVel > 0) {
        this.hopY += this.hopVel * dt;
        this.hopVel -= 14.5 * dt;
        if (this.hopY <= 0) {
          this.hopY = 0;
          this.hopVel = 0;
          this.hopCooldownSec = HOP_COOLDOWN_SEC;
        }
      } else if (this.hopCooldownSec > 0) {
        this.hopCooldownSec = Math.max(0, this.hopCooldownSec - dt);
      }
    }

    if (this.potholeJolt > 0) {
      this.potholeJolt = Math.max(0, this.potholeJolt - dt * 4.5);
    }

    const speedKmh = this.speedMs * 3.6;

    // Detect close-shave near-miss when swooshing past an STM bus, taxi, van, or car at speed
    let nearMissKind: VehicleCollider['kind'] | null = null;
    if (hitVehicle === null && speedKmh >= 16) {
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        const d = Math.hypot(this.x - v.x, this.z - v.z);
        if (d < v.halfL + 1.8 && d > v.halfW + 0.6) {
          nearMissKind = v.kind;
          break;
        }
      }
    }

    const wallLocked = this.blockSource !== null;
    return {
      x: this.x,
      z: this.z,
      headingRad: this.headingRad,
      speedMs: this.speedMs,
      speedKmh,
      steerAngle: this.steerAngle,
      hopY: this.hopY,
      potholeJolt: this.potholeJolt,
      grade,
      pedaling: !wallLocked && !this.reverseWalkActive && (accelPressed || this.isCruising),
      braking: brakePressed,
      hitWall,
      hitVehicle,
      impactSpeed,
      nearMissKind,
      wallImpact,
      headOnStop,
      wallLocked,
      blockNx: wallLocked ? this.blockNx : 0,
      blockNz: wallLocked ? this.blockNz : 0,
      justHopped,
    };
  }

  private computeCruiseSteering(roads: readonly RideRoadSegment[]): number {
    if (roads.length === 0) return 0;

    let bestSteer = 0;
    let bestScore = Infinity;
    const fwdX = Math.sin(this.headingRad);
    const fwdZ = -Math.cos(this.headingRad);

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind === 0) continue; // Never follow elevated highways

      const rdx = r.x2 - r.x1;
      const rdz = r.z2 - r.z1;
      const lenSq = rdx * rdx + rdz * rdz;
      if (lenSq < 25) continue; // < 5m segment

      // Exact point-to-segment distance (catches long streets whose midpoint is > 34m away)
      const t = Math.max(0, Math.min(1, ((this.x - r.x1) * rdx + (this.z - r.z1) * rdz) / lenSq));
      const cx = r.x1 + rdx * t;
      const cz = r.z1 + rdz * t;
      const dist = Math.hypot(this.x - cx, this.z - cz);
      if (dist > 28) continue;

      const rlen = Math.sqrt(lenSq);
      const ux = rdx / rlen;
      const uz = rdz / rlen;
      const dot = ux * fwdX + uz * fwdZ;
      const dir = dot >= 0 ? 1 : -1;
      const dirX = ux * dir;
      const dirZ = uz * dir;

      const targetHeading = Math.atan2(dirX, -dirZ);
      const diff = normalizeAngleRad(targetHeading - this.headingRad);
      // 0.78 rad (~45°) capture cone prevents snapping back to old street after a manual turn
      if (Math.abs(diff) > 0.78) continue;

      const score = dist + Math.abs(diff) * 18 - (r.kind >= 4 ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        // Subtle cross-track centering toward street centerline when 1.5..18m off-center:
        // Right vector of road direction = (-dirZ, dirX); positive latErr => right of centerline => steer left (+steer)
        const latErr = (this.x - cx) * -dirZ + (this.z - cz) * dirX;
        const centerBias =
          dist > 1.5 && dist <= 18
            ? Math.max(-0.12, Math.min(0.12, latErr * 0.02))
            : 0;
        bestSteer = Math.max(-0.34, Math.min(0.34, -diff * 0.65 + centerBias));
      }
    }

    return bestSteer;
  }
}
