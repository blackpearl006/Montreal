// @ts-expect-error -- yuka 0.7.8 ships without bundled TypeScript declarations
import { EntityManager, SeparationBehavior, Vector3, Vehicle, WanderBehavior } from 'yuka';

export type SteeringAgentKind = 'pedestrian' | 'dog';

export interface SteeringAgentOptions {
  kind?: SteeringAgentKind;
  /** Personal-space radius used for neighbor separation (meters). */
  radius?: number;
  /** Maximum lateral offset allowed from the agent's anchor/path position (meters). */
  maxOffset?: number;
  /** Maximum steering offset speed (m/s). */
  maxSpeed?: number;
  /** Weight for gentle Yuka WanderBehavior (mainly for playful park dogs). */
  wanderWeight?: number;
}

export interface SteeringSyncEntry extends SteeringAgentOptions {
  id: string;
  /** Anchor / unsteered path X position (meters). */
  x: number;
  /** Anchor / unsteered path Z position (meters). */
  z: number;
}

interface YukaVec3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): YukaVec3;
  copy(v: YukaVec3): YukaVec3;
}

interface YukaBehavior {
  active: boolean;
  weight: number;
  radius?: number;
  distance?: number;
  jitter?: number;
}

interface YukaVehicle {
  position: YukaVec3;
  velocity: YukaVec3;
  maxSpeed: number;
  maxForce: number;
  mass: number;
  boundingRadius: number;
  neighborhoodRadius: number;
  updateNeighborhood: boolean;
  steering: {
    add(behavior: YukaBehavior): void;
    clear(): void;
  };
}

interface YukaEntityManager {
  add(entity: YukaVehicle): void;
  remove(entity: YukaVehicle): void;
  clear(): void;
  update(delta: number): void;
}

interface ManagedAgent {
  id: string;
  kind: SteeringAgentKind;
  vehicle: YukaVehicle;
  separation: YukaBehavior;
  wander: YukaBehavior | null;
  anchorX: number;
  anchorZ: number;
  offsetX: number;
  offsetZ: number;
  maxOffset: number;
  radius: number;
  maxSpeed: number;
}

const ZERO_OFFSET = Object.freeze({ dx: 0, dz: 0 });

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clampFinite(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < min ? min : value > max ? max : value;
}

/**
 * Lightweight, Node-safe wrapper around Yuka's EntityManager + Vehicle + SeparationBehavior
 * (and optional WanderBehavior for park dogs).
 *
 * Computes bounded local (dx, dz) sidestep offsets relative to each agent's canonical
 * sidewalk/path anchor so walkers maintain personal space and smoothly yield around the
 * player's BIXI without ever drifting off sidewalks into buildings or water.
 */
export class YukaCrowdSteering {
  private readonly manager: YukaEntityManager;
  private readonly agents = new Map<string, ManagedAgent>();
  private readonly activeIdsBuf = new Set<string>();
  private readonly tmpOffset = { dx: 0, dz: 0 };
  private disposed = false;

  constructor() {
    this.manager = new EntityManager() as YukaEntityManager;
    // Keep Vector3 referenced from the verified yuka import for future target behaviors.
    void Vector3;
  }

  get agentCount(): number {
    return this.agents.size;
  }

  /**
   * Add or update an agent's canonical anchor position and steering parameters.
   */
  upsertAgent(id: string, x: number, z: number, opts?: SteeringAgentOptions): void {
    if (this.disposed || !id) return;
    const ax = finiteOr(x, 0);
    const az = finiteOr(z, 0);
    const kind: SteeringAgentKind = opts?.kind ?? 'pedestrian';
    const radius = clampFinite(opts?.radius ?? (kind === 'dog' ? 0.95 : 1.15), 0.3, 6.0);
    const maxOffset = clampFinite(opts?.maxOffset ?? (kind === 'dog' ? 1.4 : 0.95), 0.1, 4.0);
    const maxSpeed = clampFinite(opts?.maxSpeed ?? (kind === 'dog' ? 1.8 : 1.35), 0.1, 6.0);
    const wanderWeight = clampFinite(opts?.wanderWeight ?? (kind === 'dog' ? 0.25 : 0), 0, 2.0);

    const existing = this.agents.get(id);
    if (existing) {
      existing.anchorX = ax;
      existing.anchorZ = az;
      existing.kind = kind;
      existing.radius = radius;
      existing.maxOffset = maxOffset;
      existing.maxSpeed = maxSpeed;
      existing.vehicle.boundingRadius = radius * 0.5;
      existing.vehicle.neighborhoodRadius = Math.max(2.2, radius * 2.8);
      existing.vehicle.maxSpeed = maxSpeed;
      existing.vehicle.position.set(ax + existing.offsetX, 0, az + existing.offsetZ);
      if (existing.wander) {
        existing.wander.active = wanderWeight > 0;
        existing.wander.weight = wanderWeight;
      }
      return;
    }

    const vehicle = new Vehicle() as YukaVehicle;
    vehicle.position.set(ax, 0, az);
    vehicle.velocity.set(0, 0, 0);
    vehicle.mass = 1;
    vehicle.maxSpeed = maxSpeed;
    vehicle.maxForce = kind === 'dog' ? 5.5 : 4.2;
    vehicle.boundingRadius = radius * 0.5;
    vehicle.neighborhoodRadius = Math.max(2.2, radius * 2.8);
    vehicle.updateNeighborhood = true;

    const separation = new SeparationBehavior() as YukaBehavior;
    separation.active = true;
    separation.weight = kind === 'dog' ? 1.25 : 1.5;
    vehicle.steering.add(separation);

    let wander: YukaBehavior | null = null;
    if (wanderWeight > 0) {
      wander = new WanderBehavior() as YukaBehavior;
      wander.active = true;
      wander.weight = wanderWeight;
      wander.radius = 0.6;
      wander.distance = 1.4;
      wander.jitter = 1.2;
      vehicle.steering.add(wander);
    }

    this.manager.add(vehicle);
    this.agents.set(id, {
      id,
      kind,
      vehicle,
      separation,
      wander,
      anchorX: ax,
      anchorZ: az,
      offsetX: 0,
      offsetZ: 0,
      maxOffset,
      radius,
      maxSpeed,
    });
  }

  /**
   * Remove a single steering agent cleanly.
   */
  removeAgent(id: string): void {
    const entry = this.agents.get(id);
    if (!entry) return;
    entry.vehicle.steering.clear();
    this.manager.remove(entry.vehicle);
    this.agents.delete(id);
  }

  /**
   * Reconcile the active set of steering agents with the provided list.
   * Updates anchors for present agents, adds new ones, and removes stale entries.
   */
  sync(entries: ReadonlyArray<SteeringSyncEntry>): void {
    if (this.disposed) return;
    this.activeIdsBuf.clear();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e.id) continue;
      this.activeIdsBuf.add(e.id);
      this.upsertAgent(e.id, e.x, e.z, e);
    }
    for (const id of this.agents.keys()) {
      if (!this.activeIdsBuf.has(id)) {
        this.removeAgent(id);
      }
    }
  }

  /**
   * Advance Yuka neighborhood separation + smooth BIXI rider sidestepping.
   * Always safe against non-finite inputs and oversized frame deltas.
   */
  step(dt: number, riderX: number, riderZ: number, riderRadius = 3.8): void {
    if (this.disposed || this.agents.size === 0) return;
    const safeDt = clampFinite(dt, 0, 0.1);
    if (safeDt <= 0) return;

    const rx = finiteOr(riderX, 0);
    const rz = finiteOr(riderZ, 0);
    const avoidR = clampFinite(riderRadius, 0.8, 12.0);
    const avoidRSq = avoidR * avoidR;

    // 1. Place each Yuka vehicle at its current steered world position before neighbor evaluation.
    for (const a of this.agents.values()) {
      const px = finiteOr(a.anchorX + a.offsetX, a.anchorX);
      const pz = finiteOr(a.anchorZ + a.offsetZ, a.anchorZ);
      a.vehicle.position.set(px, 0, pz);
      if (
        !Number.isFinite(a.vehicle.velocity.x) ||
        !Number.isFinite(a.vehicle.velocity.z)
      ) {
        a.vehicle.velocity.set(0, 0, 0);
      }
      a.vehicle.velocity.y = 0;
    }

    // 2. Let Yuka compute separation (and optional dog wander) forces across all active vehicles.
    this.manager.update(safeDt);

    // 3. Fold Yuka displacement + smooth BIXI avoidance into bounded anchor-relative offsets.
    const relaxRate = Math.min(1, safeDt * 2.8);
    const damp = Math.max(0, 1 - relaxRate);

    for (const a of this.agents.values()) {
      const vx = finiteOr(a.vehicle.position.x, a.anchorX);
      const vz = finiteOr(a.vehicle.position.z, a.anchorZ);

      // Extract the incremental steering delta Yuka applied on top of anchor.
      let dx = (vx - a.anchorX) * damp;
      let dz = (vz - a.anchorZ) * damp;

      // Extra smooth sidestep impulse away from the player's BIXI.
      const wx = a.anchorX + dx;
      const wz = a.anchorZ + dz;
      const toAgentX = wx - rx;
      const toAgentZ = wz - rz;
      const distSq = toAgentX * toAgentX + toAgentZ * toAgentZ;
      if (distSq < avoidRSq) {
        const dist = Math.sqrt(distSq);
        const strength = (1 - dist / avoidR) * (a.kind === 'dog' ? 2.4 : 1.9);
        let nx: number;
        let nz: number;
        if (dist > 1e-4) {
          nx = toAgentX / dist;
          nz = toAgentZ / dist;
        } else {
          // Deterministic lateral tie-break if directly overlapping rider center.
          const hash = a.id.charCodeAt(a.id.length - 1) & 1;
          nx = hash === 0 ? 1 : -1;
          nz = 0;
        }
        dx += nx * strength * safeDt * 2.2;
        dz += nz * strength * safeDt * 2.2;
      }

      // Clamp offset inside maxOffset circle to keep walkers on sidewalks / parks.
      const offLen = Math.hypot(dx, dz);
      if (offLen > a.maxOffset && offLen > 1e-6) {
        const s = a.maxOffset / offLen;
        dx *= s;
        dz *= s;
      }

      a.offsetX = finiteOr(dx, 0);
      a.offsetZ = finiteOr(dz, 0);

      // Re-clamp Yuka internal position onto the flat plane to prevent any numerical drift.
      a.vehicle.position.set(a.anchorX + a.offsetX, 0, a.anchorZ + a.offsetZ);
      a.vehicle.velocity.y = 0;
      if (
        !Number.isFinite(a.vehicle.velocity.x) ||
        !Number.isFinite(a.vehicle.velocity.z)
      ) {
        a.vehicle.velocity.set(0, 0, 0);
      } else {
        a.vehicle.velocity.x *= damp;
        a.vehicle.velocity.z *= damp;
      }
    }
  }

  /**
   * Read the current finite (dx, dz) offset for an agent. Returns { dx: 0, dz: 0 } if unknown.
   */
  getOffset(id: string): { dx: number; dz: number } {
    const entry = this.agents.get(id);
    if (!entry) return ZERO_OFFSET;
    const dx = finiteOr(entry.offsetX, 0);
    const dz = finiteOr(entry.offsetZ, 0);
    this.tmpOffset.dx = dx;
    this.tmpOffset.dz = dz;
    return this.tmpOffset;
  }

  /**
   * Release all Yuka entities and steering behaviors.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const a of this.agents.values()) {
      a.vehicle.steering.clear();
    }
    this.manager.clear();
    this.agents.clear();
    this.activeIdsBuf.clear();
  }
}
