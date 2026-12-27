import type { RoadSegmentIndex } from '../chunkBuilder';

/** Canonical sidewalk elevation offset above terrain (matches chunkBuffers.ts). */
export const Y_OFF_SIDEWALK = 0.20;
/** Canonical crosswalk stripe elevation offset above terrain (matches chunkBuffers.ts). */
export const Y_OFF_CROSSWALK = 0.155;

export interface SidewalkPoint {
  x: number;
  z: number;
}

export interface SidewalkNode {
  id: number;
  x: number;
  z: number;
  edges: SidewalkEdge[];
}

export interface SidewalkEdge {
  id: number;
  seg: RoadSegmentIndex;
  fromNode: number;
  toNode: number;
  length: number;
  halfW: number;
  sideOffset: number;
  /** Unit vector pointing from seg.x1,z1 to seg.x2,z2. */
  dirX: number;
  dirZ: number;
  /** Unit right vector (-dirZ, dirX) independent of travel direction. */
  rightX: number;
  rightZ: number;
}

export interface SidewalkRouteStep {
  edge: SidewalkEdge;
  /** 1 = travel fromNode -> toNode (t: 0 -> 1); -1 = toNode -> fromNode (t: 1 -> 0). */
  dir: 1 | -1;
}

export interface SidewalkSignalQuery {
  isWalkGreen?: (x: number, z: number, dirX: number, dirZ: number) => boolean;
}

const ENDPOINT_SNAP_M = 8.5;
const GRID_CELL_M = 12.0;
const MIN_DEST_M = 150;
const MAX_DEST_M = 400;
const MAX_TURN_RAD_S = 6.0;
const SHARP_TURN_SPEED_MS = 0.6;
const CORNER_ARC_M = 3.2;

function cellKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function normalizeAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Rotate `currentYaw` toward `targetYaw` capped at `maxRateRadS` (default 6 rad/s)
 * so pedestrians never snap 180 degrees in a single frame.
 */
export function rotateYawCapped(
  currentYaw: number,
  targetYaw: number,
  dt: number,
  maxRateRadS = MAX_TURN_RAD_S,
): number {
  const diff = normalizeAngleDiff(targetYaw, currentYaw);
  const maxStep = Math.max(0, maxRateRadS * dt);
  if (Math.abs(diff) <= maxStep) return targetYaw;
  return currentYaw + Math.sign(diff) * maxStep;
}

/**
 * Smoothly blend height offset between sidewalk (+0.20) and crosswalk (+0.155)
 * across the curb transition zone (`curbT` in [0, 1], where 0 = roadbed, 1 = sidewalk).
 */
export function blendCurbOffset(curbT: number): number {
  const t = Math.max(0, Math.min(1, curbT));
  const smooth = t * t * (3 - 2 * t);
  return Y_OFF_CROSSWALK + (Y_OFF_SIDEWALK - Y_OFF_CROSSWALK) * smooth;
}

/**
 * Compute sidewalk centerline position for an edge at parametric `t` ∈ [0, 1]
 * on side `sideSign` (1 = right of segment, -1 = left of segment).
 */
export function sampleSidewalkEdgePoint(
  edge: SidewalkEdge,
  t: number,
  sideSign: 1 | -1,
  extraLateral = 0,
): SidewalkPoint {
  const off = (edge.sideOffset + extraLateral) * sideSign;
  return {
    x: edge.seg.x1 + (edge.seg.x2 - edge.seg.x1) * t + edge.rightX * off,
    z: edge.seg.z1 + (edge.seg.z2 - edge.seg.z1) * t + edge.rightZ * off,
  };
}

/**
 * Build a connected sidewalk node graph from loaded `RoadSegmentIndex` entries.
 * Reuses intersection endpoint snapping (spatial hash within 8.5 m) so walkers can
 * route multi-block trips instead of ping-ponging on a single segment.
 */
export class SidewalkGraph {
  readonly nodes: SidewalkNode[] = [];
  readonly edges: SidewalkEdge[] = [];
  private readonly cellMap = new Map<string, number[]>();
  private signature = '';

  get nodeCount(): number {
    return this.nodes.length;
  }

  get edgeCount(): number {
    return this.edges.length;
  }

  /**
   * Rebuild graph only when road set actually changes (fast signature check).
   */
  rebuildIfNeeded(
    roads: readonly RoadSegmentIndex[],
    isWater?: (x: number, z: number) => boolean,
  ): boolean {
    const first = roads[0];
    const last = roads[roads.length - 1];
    const sig = first && last
      ? `${roads.length}|${first.x1.toFixed(0)},${first.z1.toFixed(0)}|${last.x2.toFixed(0)},${last.z2.toFixed(0)}`
      : '0';
    if (sig === this.signature && this.edges.length > 0) return false;
    this.signature = sig;
    this.rebuild(roads, isWater);
    return true;
  }

  rebuild(
    roads: readonly RoadSegmentIndex[],
    isWater?: (x: number, z: number) => boolean,
  ): void {
    this.nodes.length = 0;
    this.edges.length = 0;
    this.cellMap.clear();

    const snapSq = ENDPOINT_SNAP_M * ENDPOINT_SNAP_M;

    const getOrCreateNode = (x: number, z: number): number => {
      const cx = Math.floor(x / GRID_CELL_M);
      const cz = Math.floor(z / GRID_CELL_M);
      let bestId = -1;
      let bestDSq = snapSq;

      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.cellMap.get(cellKey(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const nid = bucket[i];
            const n = this.nodes[nid];
            const dSq = (n.x - x) ** 2 + (n.z - z) ** 2;
            if (dSq < bestDSq) {
              bestDSq = dSq;
              bestId = nid;
            }
          }
        }
      }

      if (bestId >= 0) return bestId;
      const id = this.nodes.length;
      this.nodes.push({ id, x, z, edges: [] });
      const key = cellKey(cx, cz);
      let bucket = this.cellMap.get(key);
      if (!bucket) {
        bucket = [];
        this.cellMap.set(key, bucket);
      }
      bucket.push(id);
      return id;
    };

    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      if (seg.kind === 0 || seg.kind >= 4) continue;
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const length = Math.hypot(dx, dz);
      if (length < 10) continue;

      if (isWater) {
        let wet = false;
        for (const f of [0, 0.25, 0.5, 0.75, 1]) {
          if (isWater(seg.x1 + dx * f, seg.z1 + dz * f)) {
            wet = true;
            break;
          }
        }
        if (wet) continue;
      }

      const fromNode = getOrCreateNode(seg.x1, seg.z1);
      const toNode = getOrCreateNode(seg.x2, seg.z2);
      if (fromNode === toNode) continue;

      const widthM = (seg as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
      const halfW = widthM * 0.5;
      const dirX = dx / length;
      const dirZ = dz / length;

      const edge: SidewalkEdge = {
        id: this.edges.length,
        seg,
        fromNode,
        toNode,
        length,
        halfW,
        sideOffset: halfW + 1.5,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
      };
      this.edges.push(edge);
      this.nodes[fromNode].edges.push(edge);
      this.nodes[toNode].edges.push(edge);
    }
  }

  /**
   * Find the nearest graph node to `(x, z)` within `maxDistM`.
   */
  findNearestNode(x: number, z: number, maxDistM = 120): SidewalkNode | null {
    let best: SidewalkNode | null = null;
    let bestDSq = maxDistM * maxDistM;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.edges.length === 0) continue;
      const dSq = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = n;
      }
    }
    return best;
  }

  /**
   * Find the graph edge corresponding to a given `RoadSegmentIndex` (or nearest match).
   */
  findEdgeForSegment(seg: RoadSegmentIndex): SidewalkEdge | null {
    for (let i = 0; i < this.edges.length; i++) {
      if (this.edges[i].seg === seg) return this.edges[i];
    }
    const mx = (seg.x1 + seg.x2) * 0.5;
    const mz = (seg.z1 + seg.z2) * 0.5;
    let best: SidewalkEdge | null = null;
    let bestDSq = 25;
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const emx = (e.seg.x1 + e.seg.x2) * 0.5;
      const emz = (e.seg.z1 + e.seg.z2) * 0.5;
      const dSq = (emx - mx) ** 2 + (emz - mz) ** 2;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = e;
      }
    }
    return best;
  }

  /**
   * Pick a connected destination 150–400 m away (preferring provided POIs like cafés,
   * shops, metro entrances, or parks when any lie in range) and return a shortest-path route.
   */
  planRouteFromNode(
    startNodeId: number,
    opts?: {
      minDistM?: number;
      maxDistM?: number;
      pois?: ReadonlyArray<SidewalkPoint>;
      avoidEdgeId?: number;
      rng?: () => number;
    },
  ): SidewalkRouteStep[] {
    const startNode = this.nodes[startNodeId];
    if (!startNode || startNode.edges.length === 0) return [];

    const minDist = opts?.minDistM ?? MIN_DEST_M;
    const maxDist = opts?.maxDistM ?? MAX_DEST_M;
    const rng = opts?.rng ?? Math.random;

    // Bounded Dijkstra from startNode up to maxDist * 1.45 path length.
    const maxPathCost = maxDist * 1.45;
    const dist = new Map<number, number>();
    const prev = new Map<number, { from: number; edge: SidewalkEdge; dir: 1 | -1 }>();
    const visited = new Set<number>();
    const queue: Array<{ id: number; cost: number }> = [{ id: startNodeId, cost: 0 }];
    dist.set(startNodeId, 0);

    const inRangeNodes: number[] = [];
    let furthestNode = startNodeId;
    let furthestDist = 0;

    while (queue.length > 0 && visited.size < 220) {
      let bestIdx = 0;
      for (let i = 1; i < queue.length; i++) {
        if (queue[i].cost < queue[bestIdx].cost) bestIdx = i;
      }
      const cur = queue[bestIdx];
      queue.splice(bestIdx, 1);
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);

      const node = this.nodes[cur.id];
      const straight = Math.hypot(node.x - startNode.x, node.z - startNode.z);
      if (cur.id !== startNodeId && straight >= furthestDist) {
        furthestDist = straight;
        furthestNode = cur.id;
      }
      if (straight >= minDist && straight <= maxDist) {
        inRangeNodes.push(cur.id);
      }

      if (cur.cost >= maxPathCost) continue;
      for (let i = 0; i < node.edges.length; i++) {
        const edge = node.edges[i];
        const nextId = edge.fromNode === cur.id ? edge.toNode : edge.fromNode;
        if (visited.has(nextId)) continue;
        const dir: 1 | -1 = edge.fromNode === cur.id ? 1 : -1;
        const penalty =
          cur.id === startNodeId && edge.id === opts?.avoidEdgeId && node.edges.length > 1
            ? edge.length * 2.5
            : 0;
        const nextCost = cur.cost + edge.length + penalty;
        const known = dist.get(nextId);
        if (known === undefined || nextCost < known) {
          dist.set(nextId, nextCost);
          prev.set(nextId, { from: cur.id, edge, dir });
          queue.push({ id: nextId, cost: nextCost });
        }
      }
    }

    let targetNodeId = -1;

    // Prefer a reachable POI (shop/café/metro/park) 150–400 m away when provided.
    if (opts?.pois && opts.pois.length > 0 && inRangeNodes.length > 0) {
      const poiCandidates: number[] = [];
      for (let i = 0; i < opts.pois.length; i++) {
        const poi = opts.pois[i];
        const sd = Math.hypot(poi.x - startNode.x, poi.z - startNode.z);
        if (sd < minDist || sd > maxDist) continue;
        const nn = this.findNearestNode(poi.x, poi.z, 35);
        if (nn && prev.has(nn.id)) {
          poiCandidates.push(nn.id);
        }
      }
      if (poiCandidates.length > 0) {
        targetNodeId = poiCandidates[Math.floor(rng() * poiCandidates.length)];
      }
    }

    if (targetNodeId < 0) {
      if (inRangeNodes.length > 0) {
        targetNodeId = inRangeNodes[Math.floor(rng() * inRangeNodes.length)];
      } else if (furthestNode !== startNodeId && prev.has(furthestNode)) {
        targetNodeId = furthestNode;
      }
    }

    if (targetNodeId < 0 || !prev.has(targetNodeId)) return [];

    // Reconstruct path from startNode -> targetNode.
    const route: SidewalkRouteStep[] = [];
    let cursor = targetNodeId;
    let guard = 0;
    while (cursor !== startNodeId && guard++ < 120) {
      const step = prev.get(cursor);
      if (!step) break;
      route.push({ edge: step.edge, dir: step.dir });
      cursor = step.from;
    }
    route.reverse();
    return route;
  }

  /**
   * Pick a smooth continuation edge at an intersection when a planned route ends
   * or gets invalidated by chunk streaming. Reverses ONLY at a true dead end.
   */
  pickContinuationEdge(
    nodeId: number,
    prevEdge: SidewalkEdge,
    fwdX: number,
    fwdZ: number,
    rng: () => number = Math.random,
  ): SidewalkRouteStep | null {
    const node = this.nodes[nodeId];
    if (!node || node.edges.length === 0) return null;
    if (node.edges.length === 1) {
      const only = node.edges[0];
      return { edge: only, dir: only.fromNode === nodeId ? 1 : -1 };
    }

    // Prefer forward/turning edges other than the one we just arrived on.
    const cands: Array<{ step: SidewalkRouteStep; weight: number }> = [];
    for (let i = 0; i < node.edges.length; i++) {
      const e = node.edges[i];
      if (e.id === prevEdge.id) continue;
      const dir: 1 | -1 = e.fromNode === nodeId ? 1 : -1;
      const dot = e.dirX * dir * fwdX + e.dirZ * dir * fwdZ;
      cands.push({ step: { edge: e, dir }, weight: Math.max(0.15, dot + 1.15) });
    }
    if (cands.length === 0) {
      return { edge: prevEdge, dir: prevEdge.fromNode === nodeId ? 1 : -1 };
    }
    let total = 0;
    for (const c of cands) total += c.weight;
    let r = rng() * total;
    for (const c of cands) {
      r -= c.weight;
      if (r <= 0) return c.step;
    }
    return cands[cands.length - 1].step;
  }
}

/**
 * Compute target speed factor around sharp corners so walkers slow to ~0.6 m/s
 * when turning more than ~45 degrees onto a cross street.
 */
export function cornerAdjustedSpeed(
  baseSpeedMs: number,
  distToCornerM: number,
  nextEdge: SidewalkEdge | null,
  nextDir: 1 | -1,
  curFwdX: number,
  curFwdZ: number,
): number {
  if (!nextEdge || distToCornerM > 5.5) return baseSpeedMs;
  const nfx = nextEdge.dirX * nextDir;
  const nfz = nextEdge.dirZ * nextDir;
  const dot = curFwdX * nfx + curFwdZ * nfz;
  if (dot >= 0.72) return baseSpeedMs; // gentle bend or straight
  const t = Math.max(0, Math.min(1, distToCornerM / 5.5));
  const target = Math.min(baseSpeedMs, SHARP_TURN_SPEED_MS);
  return target + (baseSpeedMs - target) * t;
}

/**
 * Evaluate a smooth quadratic Bezier corner arc near an intersection when rounding
 * from `curEdge` onto `nextEdge` without crossing the road.
 */
export function evaluateCornerArc(
  curEdge: SidewalkEdge,
  curDir: 1 | -1,
  nextEdge: SidewalkEdge,
  nextDir: 1 | -1,
  sideSign: 1 | -1,
  nextSideSign: 1 | -1,
  arcU: number,
  extraLateral = 0,
): SidewalkPoint {
  const u = Math.max(0, Math.min(1, arcU));
  const endT = curDir === 1 ? 1 - Math.min(0.45, CORNER_ARC_M / curEdge.length) : Math.min(0.45, CORNER_ARC_M / curEdge.length);
  const startNextT = nextDir === 1 ? Math.min(0.45, CORNER_ARC_M / nextEdge.length) : 1 - Math.min(0.45, CORNER_ARC_M / nextEdge.length);

  const p0 = sampleSidewalkEdgePoint(curEdge, endT, sideSign, extraLateral);
  const p2 = sampleSidewalkEdgePoint(nextEdge, startNextT, nextSideSign, extraLateral);
  const pc1 = sampleSidewalkEdgePoint(curEdge, curDir === 1 ? 1 : 0, sideSign, extraLateral);
  const pc2 = sampleSidewalkEdgePoint(nextEdge, nextDir === 1 ? 0 : 1, nextSideSign, extraLateral);
  const px = (pc1.x + pc2.x) * 0.5;
  const pz = (pc1.z + pc2.z) * 0.5;

  const inv = 1 - u;
  return {
    x: inv * inv * p0.x + 2 * inv * u * px + u * u * p2.x,
    z: inv * inv * p0.z + 2 * inv * u * pz + u * u * p2.z,
  };
}
