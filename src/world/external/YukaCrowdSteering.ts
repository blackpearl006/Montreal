export type SteeringAgentKind = 'pedestrian' | 'dog';

export interface SteeringAgentOptions {
  kind?: SteeringAgentKind;
  /** Personal-space radius used for neighbor separation (meters). */
  radius?: number;
  /** Maximum lateral offset allowed from the agent's anchor/path position (meters). */
  maxOffset?: number;
  /** Maximum steering offset speed (m/s). */
  maxSpeed?: number;
  /** Optional gentle wander weight for playful park dogs. */
  wanderWeight?: number;
}

export interface SteeringSyncEntry extends SteeringAgentOptions {
  id: string;
  /** Anchor / unsteered path X position (meters). */
  x: number;
  /** Anchor / unsteered path Z position (meters). */
  z: number;
}

interface ManagedAgent {
  id: string;
  kind: SteeringAgentKind;
  anchorX: number;
  anchorZ: number;
  offsetX: number;
  offsetZ: number;
  maxOffset: number;
  radius: number;
  maxSpeed: number;
  wanderWeight: number;
  phase: number;
}

const ZERO_OFFSET = Object.freeze({ dx: 0, dz: 0 });
const PEDESTRIAN_MAX_OFFSET_M = 0.4;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clampFinite(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < min ? min : value > max ? max : value;
}

function idPhase(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 6283) * 0.001;
}

/**
 * Lightweight, dependency-free, Node-safe local separation & BIXI avoidance solver.
 * Replaces Yuka with a clean bounded ~30-line pairwise separation pass so pedestrians
 * keep personal space, pair partners can share a single agent ID without drifting apart,
 * and lateral offset stays strictly capped (<= 0.4 m for pedestrians).
 */
export class YukaCrowdSteering {
  private readonly agents = new Map<string, ManagedAgent>();
  private readonly agentList: ManagedAgent[] = [];
  private readonly activeIdsBuf = new Set<string>();
  private readonly tmpOffset = { dx: 0, dz: 0 };
  private clock = 0;
  private disposed = false;

  get agentCount(): number {
    return this.agents.size;
  }

  upsertAgent(id: string, x: number, z: number, opts?: SteeringAgentOptions): void {
    if (this.disposed || !id) return;
    const ax = finiteOr(x, 0);
    const az = finiteOr(z, 0);
    const kind: SteeringAgentKind = opts?.kind ?? 'pedestrian';
    const radius = clampFinite(opts?.radius ?? (kind === 'dog' ? 0.9 : 0.95), 0.25, 4.0);
    const rawMaxOff = opts?.maxOffset ?? (kind === 'dog' ? 1.1 : PEDESTRIAN_MAX_OFFSET_M);
    const maxOffset =
      kind === 'pedestrian'
        ? clampFinite(rawMaxOff, 0.05, PEDESTRIAN_MAX_OFFSET_M)
        : clampFinite(rawMaxOff, 0.1, 2.0);
    const maxSpeed = clampFinite(opts?.maxSpeed ?? (kind === 'dog' ? 1.6 : 1.25), 0.1, 6.0);
    const wanderWeight = clampFinite(opts?.wanderWeight ?? (kind === 'dog' ? 0.2 : 0), 0, 2.0);

    const existing = this.agents.get(id);
    if (existing) {
      existing.anchorX = ax;
      existing.anchorZ = az;
      existing.kind = kind;
      existing.radius = radius;
      existing.maxOffset = maxOffset;
      existing.maxSpeed = maxSpeed;
      existing.wanderWeight = wanderWeight;
      return;
    }

    const agent: ManagedAgent = {
      id,
      kind,
      anchorX: ax,
      anchorZ: az,
      offsetX: 0,
      offsetZ: 0,
      maxOffset,
      radius,
      maxSpeed,
      wanderWeight,
      phase: idPhase(id),
    };
    this.agents.set(id, agent);
    this.agentList.push(agent);
  }

  removeAgent(id: string): void {
    const entry = this.agents.get(id);
    if (!entry) return;
    this.agents.delete(id);
    const idx = this.agentList.indexOf(entry);
    if (idx >= 0) this.agentList.splice(idx, 1);
  }

  sync(entries: ReadonlyArray<SteeringSyncEntry>): void {
    if (this.disposed) return;
    this.activeIdsBuf.clear();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e.id) continue;
      this.activeIdsBuf.add(e.id);
      this.upsertAgent(e.id, e.x, e.z, e);
    }
    for (let i = this.agentList.length - 1; i >= 0; i--) {
      const id = this.agentList[i].id;
      if (!this.activeIdsBuf.has(id)) {
        this.agents.delete(id);
        this.agentList.splice(i, 1);
      }
    }
  }

  step(dt: number, riderX: number, riderZ: number, riderRadius = 3.8): void {
    if (this.disposed || this.agentList.length === 0) return;
    const safeDt = clampFinite(dt, 0, 0.1);
    if (safeDt <= 0) return;
    this.clock += safeDt;

    const rx = finiteOr(riderX, 0);
    const rz = finiteOr(riderZ, 0);
    const avoidR = clampFinite(riderRadius, 0.8, 12.0);
    const damp = Math.exp(-safeDt * 3.0);
    const list = this.agentList;
    const n = list.length;

    // 1. Relax existing offsets smoothly toward zero (+ gentle wander for park dogs).
    for (let i = 0; i < n; i++) {
      const a = list[i];
      a.offsetX *= damp;
      a.offsetZ *= damp;
      if (a.wanderWeight > 0) {
        a.offsetX += Math.cos(this.clock * 1.15 + a.phase) * a.wanderWeight * safeDt * 0.65;
        a.offsetZ += Math.sin(this.clock * 0.91 + a.phase * 1.3) * a.wanderWeight * safeDt * 0.65;
      }
    }

    // 2. Pairwise local separation push between nearby agents.
    for (let i = 0; i < n; i++) {
      const a = list[i];
      const ax = a.anchorX + a.offsetX;
      const az = a.anchorZ + a.offsetZ;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        const minDist = a.radius + b.radius;
        const dx = ax - (b.anchorX + b.offsetX);
        const dz = az - (b.anchorZ + b.offsetZ);
        const dSq = dx * dx + dz * dz;
        if (dSq >= minDist * minDist) continue;
        const d = Math.sqrt(dSq);
        const nx = d > 1e-4 ? dx / d : (i & 1 ? 1 : -1);
        const nz = d > 1e-4 ? dz / d : 0;
        const push = (1 - d / minDist) * 1.45 * safeDt;
        a.offsetX += nx * push;
        a.offsetZ += nz * push;
        b.offsetX -= nx * push;
        b.offsetZ -= nz * push;
      }
    }

    // 3. Smooth BIXI rider sidestep + strict maxOffset clamping.
    for (let i = 0; i < n; i++) {
      const a = list[i];
      const dxR = a.anchorX + a.offsetX - rx;
      const dzR = a.anchorZ + a.offsetZ - rz;
      const dRSq = dxR * dxR + dzR * dzR;
      if (dRSq < avoidR * avoidR) {
        const dR = Math.sqrt(dRSq);
        const nx = dR > 1e-4 ? dxR / dR : (a.phase > 3.14 ? 1 : -1);
        const nz = dR > 1e-4 ? dzR / dR : 0;
        const push = (1 - dR / avoidR) * (a.kind === 'dog' ? 2.1 : 1.7) * safeDt * 1.9;
        a.offsetX += nx * push;
        a.offsetZ += nz * push;
      }
      const len = Math.hypot(a.offsetX, a.offsetZ);
      if (len > a.maxOffset && len > 1e-6) {
        const s = a.maxOffset / len;
        a.offsetX *= s;
        a.offsetZ *= s;
      }
      a.offsetX = finiteOr(a.offsetX, 0);
      a.offsetZ = finiteOr(a.offsetZ, 0);
    }
  }

  getOffset(id: string): { dx: number; dz: number } {
    const entry = this.agents.get(id);
    if (!entry) return ZERO_OFFSET;
    this.tmpOffset.dx = finiteOr(entry.offsetX, 0);
    this.tmpOffset.dz = finiteOr(entry.offsetZ, 0);
    return this.tmpOffset;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.agents.clear();
    this.agentList.length = 0;
    this.activeIdsBuf.clear();
  }
}
