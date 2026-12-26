import {
  resolveRiderCollisions,
  type BuildingCollider,
  type VehicleCollider,
} from '../collision';
import { isOnF1Circuit, normalizeAngleRad } from '../neighborhoods';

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
}

export interface RidePhysicsInit {
  x?: number;
  z?: number;
  headingDeg?: number;
  isEbike?: boolean;
  isCruising?: boolean;
}

const RIDER_RADIUS_M = 0.72;
const DEFAULT_BOUNDS_MARGIN_M = 120;
const MAX_STEP_DT_SEC = 0.1;

/**
 * Pure, DOM-free and Three.js-free BIXI bicycle kinematics, Cruise road-following,
 * building/vehicle collision sliding, bunny-hop arc, and near-miss detection.
 */
export class RidePhysics {
  private x: number;
  private z: number;
  private headingRad: number;
  private speedMs = 0;
  private steerAngle = 0;
  private hopY = 0;
  private hopVel = 0;
  private isEbike: boolean;
  private isCruising: boolean;
  private potholeJolt = 0;
  private touchInput: TouchInputState = { steer: 0, pedal: false, brake: false };

  constructor(init: RidePhysicsInit = {}) {
    this.x = init.x ?? -186.8;
    this.z = init.z ?? 271.0;
    this.headingRad = ((init.headingDeg ?? 34.6) * Math.PI) / 180;
    this.isEbike = init.isEbike ?? false;
    this.isCruising = init.isCruising ?? false;
    if (this.isCruising) {
      this.speedMs = 4.2;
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
    }
  }

  jumpTo(
    x: number,
    z: number,
    headingDeg: number,
    opts?: { ebike?: boolean; cruise?: boolean },
  ): void {
    this.x = x;
    this.z = z;
    this.headingRad = (headingDeg * Math.PI) / 180;
    if (opts?.ebike !== undefined) this.isEbike = opts.ebike;
    if (opts?.cruise !== undefined) this.isCruising = opts.cruise;
    this.speedMs = this.isCruising ? 4.8 : 0;
    this.steerAngle = 0;
    this.hopY = 0;
    this.hopVel = 0;
    this.potholeJolt = 0;
  }

  setEbike(enabled: boolean): boolean {
    this.isEbike = enabled;
    return this.isEbike;
  }

  toggleEbike(): boolean {
    this.isEbike = !this.isEbike;
    return this.isEbike;
  }

  setCruising(enabled: boolean): boolean {
    this.isCruising = enabled;
    if (this.isCruising && this.speedMs < 4) {
      this.speedMs = 5.2;
    }
    return this.isCruising;
  }

  toggleCruise(): boolean {
    return this.setCruising(!this.isCruising);
  }

  /**
   * Triggers a BIXI bunny-hop when grounded. Returns false if already airborne.
   */
  triggerHop(): boolean {
    if (this.hopY > 0.01) return false;
    this.hopVel = 3.2;
    return true;
  }

  /**
   * Applies tactile Montreal pothole impact impulse and camera jolt.
   */
  applyPotholeHit(): void {
    this.potholeJolt = 1.0;
    this.speedMs = Math.max(1.2, this.speedMs * 0.72);
  }

  step(params: RideStepParams): RideStepResult {
    const dt = Number.isFinite(params.dt)
      ? Math.max(0, Math.min(MAX_STEP_DT_SEC, params.dt))
      : 0;
    const grade = Number.isFinite(params.grade) ? params.grade : 0;
    const accelPressed = Boolean(params.accel) || this.touchInput.pedal;
    const brakePressed = Boolean(params.brake) || this.touchInput.brake;
    const sprintPressed = Boolean(params.sprint);

    const rawSteer =
      params.manualSteer !== undefined
        ? params.manualSteer - this.touchInput.steer
        : (params.left ? 1 : 0) - (params.right ? 1 : 0) - this.touchInput.steer;
    const manualSteerInput = Math.max(-1, Math.min(1, rawSteer));

    const onF1Track = isOnF1Circuit(this.x, this.z);
    const maxSpeed = onF1Track
      ? 14.5
      : this.isEbike
        ? sprintPressed
          ? 10.5
          : 8.8
        : sprintPressed
          ? 8.6
          : 6.7;

    if (this.isCruising && !accelPressed && !brakePressed) {
      const targetSpeed = onF1Track ? 10.5 : this.isEbike ? 6.6 : 5.2;
      this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 2.5);
      const steerTarget =
        Math.abs(manualSteerInput) > 0.05
          ? manualSteerInput * 0.42
          : this.computeCruiseSteering(params.roadsInChunk ?? []);
      this.steerAngle += (steerTarget - this.steerAngle) * Math.min(1, dt * 5.5);
    } else {
      const pedalPower = onF1Track ? 11.5 : this.isEbike ? 8.0 : sprintPressed ? 6.8 : 5.2;
      const gravityAccel = -grade * 8.0;
      const drag = 0.24 * this.speedMs + 0.014 * this.speedMs * this.speedMs;

      if (accelPressed) {
        this.speedMs += (pedalPower + gravityAccel - drag * 0.5) * dt;
      } else if (brakePressed) {
        this.speedMs -= 11.5 * dt;
      } else {
        this.speedMs += (gravityAccel - drag) * dt;
      }

      const downhillBonus = Math.max(0, -grade * 4.5);
      this.speedMs = Math.max(0, Math.min(maxSpeed + downhillBonus, this.speedMs));

      const maxSteer = 0.48 / (1 + this.speedMs * 0.075);
      const targetSteer = manualSteerInput * maxSteer;
      this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 9.5);
    }

    const turnRate = this.steerAngle * Math.min(1.4, 0.35 + this.speedMs * 0.24);
    this.headingRad -= turnRate * dt;

    const fwdX = Math.sin(this.headingRad);
    const fwdZ = -Math.cos(this.headingRad);
    const proposedX = this.x + fwdX * this.speedMs * dt;
    const proposedZ = this.z + fwdZ * this.speedMs * dt;

    const buildings = params.buildings ?? [];
    const vehicles = params.vehicles ?? [];
    const col = resolveRiderCollisions(
      proposedX,
      proposedZ,
      fwdX * this.speedMs,
      fwdZ * this.speedMs,
      RIDER_RADIUS_M,
      buildings,
      vehicles,
    );

    if (params.bounds) {
      const margin = params.boundsMargin ?? DEFAULT_BOUNDS_MARGIN_M;
      const effMarginX =
        params.bounds.maxX - params.bounds.minX > margin * 2 ? margin : 0;
      const effMarginZ =
        params.bounds.maxZ - params.bounds.minZ > margin * 2 ? margin : 0;
      this.x = Math.max(
        params.bounds.minX + effMarginX,
        Math.min(params.bounds.maxX - effMarginX, col.x),
      );
      this.z = Math.max(
        params.bounds.minZ + effMarginZ,
        Math.min(params.bounds.maxZ - effMarginZ, col.z),
      );
    } else {
      this.x = col.x;
      this.z = col.z;
    }

    if (col.hitWall || col.hitVehicle) {
      // Smooth wall-sliding speed: grazing glances along facades; head-on stops cleanly
      const slideSpeed = Math.hypot(col.vx, col.vz);
      this.speedMs = Math.min(this.speedMs, slideSpeed * 0.88);
      if (col.impactSpeed > 1.8 && this.speedMs < 1.2) {
        this.speedMs = 0;
      }

      // Gently nudge Cruise heading away from wall/vehicle so autopilot never gets wedged
      if (this.isCruising && (col.normalX !== 0 || col.normalZ !== 0)) {
        const cross = fwdX * col.normalZ - fwdZ * col.normalX;
        this.headingRad += (cross >= 0 ? -1 : 1) * dt * 2.2;
      }
    }

    if (this.hopY > 0 || this.hopVel > 0) {
      this.hopY += this.hopVel * dt;
      this.hopVel -= 14.5 * dt;
      if (this.hopY < 0) {
        this.hopY = 0;
        this.hopVel = 0;
      }
    }

    if (this.potholeJolt > 0) {
      this.potholeJolt = Math.max(0, this.potholeJolt - dt * 4.5);
    }

    const speedKmh = this.speedMs * 3.6;

    // Detect close-shave near-miss when swooshing past an STM bus, taxi, van, or car at speed
    let nearMissKind: VehicleCollider['kind'] | null = null;
    if (!col.hitVehicle && speedKmh >= 16) {
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        const d = Math.hypot(this.x - v.x, this.z - v.z);
        if (d < v.halfL + 1.8 && d > v.halfW + 0.6) {
          nearMissKind = v.kind;
          break;
        }
      }
    }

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
      pedaling: accelPressed || this.isCruising,
      braking: brakePressed,
      hitWall: col.hitWall,
      hitVehicle: col.hitVehicle,
      impactSpeed: col.impactSpeed,
      nearMissKind,
    };
  }

  private computeCruiseSteering(roads: readonly RideRoadSegment[]): number {
    if (roads.length === 0) return 0;

    let bestAngleDiff = 0;
    let bestScore = Infinity;
    const fwdX = Math.sin(this.headingRad);
    const fwdZ = -Math.cos(this.headingRad);

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind === 0) continue;
      const mx = (r.x1 + r.x2) * 0.5;
      const mz = (r.z1 + r.z2) * 0.5;
      const dist = Math.hypot(mx - this.x, mz - this.z);
      if (dist > 34) continue;

      const rdx = r.x2 - r.x1;
      const rdz = r.z2 - r.z1;
      const rlen = Math.hypot(rdx, rdz);
      if (rlen < 5) continue;

      const dot = (rdx / rlen) * fwdX + (rdz / rlen) * fwdZ;
      const dir = dot >= 0 ? 1 : -1;
      const targetHeading = Math.atan2((rdx / rlen) * dir, -(rdz / rlen) * dir);
      const diff = normalizeAngleRad(targetHeading - this.headingRad);
      if (Math.abs(diff) > 1.05) continue;

      const score = dist + Math.abs(diff) * 18 - (r.kind >= 4 ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestAngleDiff = diff;
      }
    }

    return Math.max(-0.34, Math.min(0.34, -bestAngleDiff * 0.65));
  }
}
