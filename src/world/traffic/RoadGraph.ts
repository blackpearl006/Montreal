/**
 * Pure TypeScript Montreal Road Network Graph (ZERO Three.js imports — 100% Node unit-testable).
 *
 * Stitches disconnected per-chunk road segments (`kind <= 2`, non-F1 `x < 2500`, `length >= 10m`)
 * into connected intersection nodes via anchor-locked spatial-hash endpoint snapping (`<= 4.5m`)
 * plus T-junction interior edge splitting, and provides smooth quadratic Bézier turn arcs.
 */

export interface RoadSegmentLike {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  name: string;
  kind: number;
  widthM?: number;
  segKey?: string;
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  /** Incident edge IDs connected to this intersection node */
  edges: number[];
}

export interface RoadEdge {
  id: number;
  segKey: string;
  startNode: number;
  endNode: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  length: number;
  /** Unit vector from (x1, z1) -> (x2, z2) */
  dx: number;
  dz: number;
  name: string;
  kind: number;
  widthM: number;
}

export interface SampledRoadPose {
  x: number;
  z: number;
  fwdX: number;
  fwdZ: number;
  rightX: number;
  rightZ: number;
}

export interface SpawnPick {
  edge: RoadEdge;
  t: number;
  dir: 1 | -1;
  x: number;
  z: number;
  fwdX: number;
  fwdZ: number;
}

export interface NextEdgeChoice {
  edge: RoadEdge;
  dir: 1 | -1;
  startT: number;
  dot: number;
  nodeId: number;
}

export interface TurnArc {
  p0x: number;
  p0z: number;
  p1x: number;
  p1z: number;
  p2x: number;
  p2z: number;
  arcLength: number;
  inDirX: number;
  inDirZ: number;
  outDirX: number;
  outDirZ: number;
  dot: number;
  nextEdge: RoadEdge;
  nextDir: 1 | -1;
  /** Distance from the entry node of `nextEdge` where `p2` lands */
  nextStartS: number;
  nextLaneOffset: number;
  isUTurn: boolean;
}

export interface RoadGraphBuildOptions {
  snapRadiusM?: number;
  minLengthM?: number;
  maxF1X?: number;
  enableTJunctionSplit?: boolean;
}

export interface SpawnPickOptions {
  preferArterial?: boolean;
  maxKind?: number;
  minWidthM?: number;
  minLengthM?: number;
  rng?: () => number;
}

export interface ChooseNextOptions {
  vehicleKind?: 'bus' | 'taxi' | 'van' | 'car' | 'snowplow';
  rng?: () => number;
}

export const DEFAULT_SNAP_RADIUS_M = 4.5;
export const DEFAULT_MIN_LENGTH_M = 10;
export const DEFAULT_MAX_F1_X = 2500;

/**
 * Width-clamped right-hand lane offset guaranteeing even wide STM buses and snowplows
 * stay >= 0.15m inside road curbs on narrow Montreal streets.
 */
export function computeLaneOffset(widthM: number, halfW: number): number {
  const safeWidth = Number.isFinite(widthM) && widthM > 0 ? widthM : 9;
  const maxOff = Math.max(0.35, safeWidth * 0.5 - halfW - 0.15);
  return Math.min(maxOff, Math.max(0.35, safeWidth * 0.25));
}

/**
 * Setback distance before/after an intersection node where a quadratic Bézier turn arc begins/ends.
 */
export function computeTurnSetback(edge: RoadEdge, laneOffset: number): number {
  return Math.min(edge.length * 0.42, Math.max(laneOffset * 1.35, edge.widthM * 0.55, 2.2));
}

function quantizeCoord(v: number): number {
  return Math.round(v * 2); // 0.5m quantization for stable fallback keys
}

function makeFallbackSegKey(seg: RoadSegmentLike): string {
  return `${quantizeCoord(seg.x1)}_${quantizeCoord(seg.z1)}_${quantizeCoord(seg.x2)}_${quantizeCoord(seg.z2)}_${seg.kind}`;
}

function approximateQuadraticArcLength(
  p0x: number,
  p0z: number,
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  steps = 8,
): number {
  let len = 0;
  let prevX = p0x;
  let prevZ = p0z;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const om = 1 - u;
    const x = om * om * p0x + 2 * om * u * p1x + u * u * p2x;
    const z = om * om * p0z + 2 * om * u * p1z + u * u * p2z;
    len += Math.hypot(x - prevX, z - prevZ);
    prevX = x;
    prevZ = z;
  }
  return Math.max(0.25, len);
}

export class RoadGraph {
  nodes: RoadNode[] = [];
  edges: RoadEdge[] = [];
  private edgeByKey = new Map<string, RoadEdge>();

  static build(roads: readonly RoadSegmentLike[], options?: RoadGraphBuildOptions): RoadGraph {
    return new RoadGraph().build(roads, options);
  }

  /**
   * Build connected intersection nodes and road edges from raw `RoadSegmentIndex[]`.
   */
  build(roads: readonly RoadSegmentLike[], options?: RoadGraphBuildOptions): this {
    const snapRadiusM = options?.snapRadiusM ?? DEFAULT_SNAP_RADIUS_M;
    const minLengthM = options?.minLengthM ?? DEFAULT_MIN_LENGTH_M;
    const maxF1X = options?.maxF1X ?? DEFAULT_MAX_F1_X;
    const enableTJunctionSplit = options?.enableTJunctionSplit ?? true;
    const snapSq = snapRadiusM * snapRadiusM;

    const nodes: RoadNode[] = [];
    const edges: RoadEdge[] = [];
    const edgeByKey = new Map<string, RoadEdge>();

    // Pass 1: Anchor-locked spatial-hash endpoint snapping (cell size = snapRadiusM)
    const nodeGrid = new Map<string, number[]>();
    const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

    const getOrCreateNode = (x: number, z: number): number => {
      const cx = Math.floor(x / snapRadiusM);
      const cz = Math.floor(z / snapRadiusM);
      let bestId = -1;
      let bestDistSq = snapSq;

      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gz = cz - 1; gz <= cz + 1; gz++) {
          const bucket = nodeGrid.get(cellKey(gx, gz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const nid = bucket[i];
            const n = nodes[nid];
            const dSq = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
            if (dSq <= bestDistSq) {
              bestDistSq = dSq;
              bestId = nid;
            }
          }
        }
      }

      if (bestId >= 0) return bestId;

      const id = nodes.length;
      nodes.push({ id, x, z, edges: [] });
      const key = cellKey(cx, cz);
      let bucket = nodeGrid.get(key);
      if (!bucket) {
        bucket = [];
        nodeGrid.set(key, bucket);
      }
      bucket.push(id);
      return id;
    };

    // Deduplicate identical node-pair segments that may occur across chunk seams
    const seenPairs = new Set<string>();

    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      if (seg.kind > 2) continue;

      const mx = (seg.x1 + seg.x2) * 0.5;
      const mz = (seg.z1 + seg.z2) * 0.5;
      // Exclude Parc Jean-Drapeau / Circuit Gilles-Villeneuve F1 island
      if (mx >= maxF1X || (mx > 2600 && mz > -900 && mz < 1100)) continue;

      const rawLen = Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1);
      if (!Number.isFinite(rawLen) || rawLen < minLengthM) continue;

      const startNode = getOrCreateNode(seg.x1, seg.z1);
      const endNode = getOrCreateNode(seg.x2, seg.z2);
      if (startNode === endNode) continue;

      const nA = nodes[startNode];
      const nB = nodes[endNode];
      const dxRaw = nB.x - nA.x;
      const dzRaw = nB.z - nA.z;
      const snappedLen = Math.hypot(dxRaw, dzRaw);
      if (snappedLen < 2.0) continue;

      const lo = startNode < endNode ? startNode : endNode;
      const hi = startNode < endNode ? endNode : startNode;
      const pairKey = `${lo}_${hi}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const rawWidth = seg.widthM;
      const widthM = typeof rawWidth === 'number' && Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 9;
      const segKey = seg.segKey ?? makeFallbackSegKey(seg);

      const edge: RoadEdge = {
        id: edges.length,
        segKey,
        startNode,
        endNode,
        x1: nA.x,
        z1: nA.z,
        x2: nB.x,
        z2: nB.z,
        length: snappedLen,
        dx: dxRaw / snappedLen,
        dz: dzRaw / snappedLen,
        name: seg.name ?? '',
        kind: seg.kind,
        widthM,
      };
      edges.push(edge);
      nA.edges.push(edge.id);
      nB.edges.push(edge.id);
      if (!edgeByKey.has(segKey)) {
        edgeByKey.set(segKey, edge);
      }
    }

    // Pass 2: T-junction split — connect degree-1 endpoints that land within snapRadiusM
    // of another edge's interior, keeping main arterials straight while joining side streets.
    if (enableTJunctionSplit && edges.length > 1) {
      const SEG_CELL = 24;
      const segGrid = new Map<string, number[]>();
      const indexEdge = (e: RoadEdge): void => {
        const minCx = Math.floor((Math.min(e.x1, e.x2) - snapRadiusM) / SEG_CELL);
        const maxCx = Math.floor((Math.max(e.x1, e.x2) + snapRadiusM) / SEG_CELL);
        const minCz = Math.floor((Math.min(e.z1, e.z2) - snapRadiusM) / SEG_CELL);
        const maxCz = Math.floor((Math.max(e.z1, e.z2) + snapRadiusM) / SEG_CELL);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const k = `${cx},${cz}`;
            let b = segGrid.get(k);
            if (!b) {
              b = [];
              segGrid.set(k, b);
            }
            b.push(e.id);
          }
        }
      };

      for (let i = 0; i < edges.length; i++) {
        indexEdge(edges[i]);
      }

      const initialNodeCount = nodes.length;
      for (let nid = 0; nid < initialNodeCount; nid++) {
        const node = nodes[nid];
        if (node.edges.length !== 1) continue;

        const ownEdgeId = node.edges[0];
        const cx = Math.floor(node.x / SEG_CELL);
        const cz = Math.floor(node.z / SEG_CELL);
        const candidates = segGrid.get(`${cx},${cz}`);
        if (!candidates || candidates.length === 0) continue;

        let bestEdge: RoadEdge | null = null;
        let bestDistSq = snapSq;
        let bestProjX = 0;
        let bestProjZ = 0;

        for (let ci = 0; ci < candidates.length; ci++) {
          const eid = candidates[ci];
          if (eid === ownEdgeId) continue;
          const e = edges[eid];
          if (e.startNode === nid || e.endNode === nid) continue;
          if (e.length < 10) continue;

          const vx = e.x2 - e.x1;
          const vz = e.z2 - e.z1;
          const lenSq = vx * vx + vz * vz;
          if (lenSq < 1e-4) continue;

          const t = ((node.x - e.x1) * vx + (node.z - e.z1) * vz) / lenSq;
          if (t < 0.08 || t > 0.92) continue;

          const lenA = t * e.length;
          const lenB = (1 - t) * e.length;
          if (lenA < 4.0 || lenB < 4.0) continue;

          const px = e.x1 + vx * t;
          const pz = e.z1 + vz * t;
          const dSq = (node.x - px) * (node.x - px) + (node.z - pz) * (node.z - pz);
          if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            bestEdge = e;
            bestProjX = px;
            bestProjZ = pz;
          }
        }

        if (!bestEdge) continue;

        // Check that snapping the degree-1 side-street node onto the arterial keeps side street valid
        const ownEdge = edges[ownEdgeId];
        const otherNodeId = ownEdge.startNode === nid ? ownEdge.endNode : ownEdge.startNode;
        const otherNode = nodes[otherNodeId];
        const newOwnLen = Math.hypot(bestProjX - otherNode.x, bestProjZ - otherNode.z);
        if (newOwnLen < 5.0) continue;

        // Validate split segment lengths before mutating node/ownEdge
        const origEndNodeId = bestEdge.endNode;
        const origEndNode = nodes[origEndNodeId];
        const origX2 = bestEdge.x2;
        const origZ2 = bestEdge.z2;

        const len1 = Math.hypot(bestProjX - bestEdge.x1, bestProjZ - bestEdge.z1);
        const len2 = Math.hypot(origX2 - bestProjX, origZ2 - bestProjZ);
        if (len1 < 3.5 || len2 < 3.5) continue;

        // Snap the T-junction node cleanly onto the main road centerline
        node.x = bestProjX;
        node.z = bestProjZ;
        if (ownEdge.startNode === nid) {
          ownEdge.x1 = bestProjX;
          ownEdge.z1 = bestProjZ;
        } else {
          ownEdge.x2 = bestProjX;
          ownEdge.z2 = bestProjZ;
        }
        ownEdge.length = newOwnLen;
        ownEdge.dx = (ownEdge.x2 - ownEdge.x1) / newOwnLen;
        ownEdge.dz = (ownEdge.z2 - ownEdge.z1) / newOwnLen;

        // Update first half in place
        bestEdge.endNode = nid;
        bestEdge.x2 = bestProjX;
        bestEdge.z2 = bestProjZ;
        bestEdge.length = len1;
        bestEdge.dx = (bestProjX - bestEdge.x1) / len1;
        bestEdge.dz = (bestProjZ - bestEdge.z1) / len1;

        // Create second half edge
        const secondEdge: RoadEdge = {
          id: edges.length,
          segKey: `${bestEdge.segKey}#b${edges.length}`,
          startNode: nid,
          endNode: origEndNodeId,
          x1: bestProjX,
          z1: bestProjZ,
          x2: origX2,
          z2: origZ2,
          length: len2,
          dx: (origX2 - bestProjX) / len2,
          dz: (origZ2 - bestProjZ) / len2,
          name: bestEdge.name,
          kind: bestEdge.kind,
          widthM: bestEdge.widthM,
        };
        edges.push(secondEdge);
        if (!edgeByKey.has(secondEdge.segKey)) {
          edgeByKey.set(secondEdge.segKey, secondEdge);
        }

        // Rewire adjacency on `origEndNode` and `node`
        const idxInEnd = origEndNode.edges.indexOf(bestEdge.id);
        if (idxInEnd >= 0) {
          origEndNode.edges[idxInEnd] = secondEdge.id;
        } else {
          origEndNode.edges.push(secondEdge.id);
        }
        node.edges.push(bestEdge.id, secondEdge.id);
        indexEdge(secondEdge);
      }
    }

    this.nodes = nodes;
    this.edges = edges;
    this.edgeByKey = edgeByKey;
    return this;
  }

  findEdgeByKey(segKey: string): RoadEdge | null {
    return this.edgeByKey.get(segKey) ?? null;
  }

  /**
   * Find the closest matching edge near `(x, z)` aligned with `(fwdX, fwdZ)` for graph-rebuild remapping.
   * When two split/adjacent edges tie at a shared junction node, prefers the edge with greater
   * forward remaining travel distance so remapped agents never land on an exhausted stub.
   */
  findNearestEdge(
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    maxDistM = 6.0,
  ): { edge: RoadEdge; t: number; dir: 1 | -1 } | null {
    const fwdLen = Math.hypot(fwdX, fwdZ);
    if (fwdLen < 1e-5) return null;
    const nfX = fwdX / fwdLen;
    const nfZ = fwdZ / fwdLen;

    const maxDistSq = maxDistM * maxDistM;
    let bestEdge: RoadEdge | null = null;
    let bestT = 0.5;
    let bestDir: 1 | -1 = 1;
    let bestDistSq = maxDistSq;
    let bestRemaining = -1;
    let bestAbsDot = -1;

    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const vx = e.x2 - e.x1;
      const vz = e.z2 - e.z1;
      const lenSq = vx * vx + vz * vz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - e.x1) * vx + (z - e.z1) * vz) / lenSq));
      const px = e.x1 + vx * t;
      const pz = e.z1 + vz * t;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq > maxDistSq) continue;

      const dot = e.dx * nfX + e.dz * nfZ;
      const absDot = Math.abs(dot);
      if (absDot < 0.5) continue;

      const dir: 1 | -1 = dot >= 0 ? 1 : -1;
      const remaining = dir === 1 ? (1 - t) * e.length : t * e.length;

      const isBetter =
        bestEdge === null ||
        dSq < bestDistSq - 1e-4 ||
        (Math.abs(dSq - bestDistSq) <= 1e-4 &&
          (remaining > bestRemaining + 1e-4 ||
            (Math.abs(remaining - bestRemaining) <= 1e-4 && absDot > bestAbsDot)));

      if (isBetter) {
        bestDistSq = dSq;
        bestEdge = e;
        bestT = t;
        bestDir = dir;
        bestRemaining = remaining;
        bestAbsDot = absDot;
      }
    }

    return bestEdge ? { edge: bestEdge, t: bestT, dir: bestDir } : null;
  }

  /**
   * Pick a random valid spawn edge and parametric position within `[minDist, maxDist]` of the rider.
   */
  pickRandomSpawn(
    riderX: number,
    riderZ: number,
    minDist = 16,
    maxDist = 210,
    options?: SpawnPickOptions,
  ): SpawnPick | null {
    if (this.edges.length === 0) return null;
    const rng = options?.rng ?? Math.random;
    const maxKind = options?.maxKind ?? 2;
    const minWidthM = options?.minWidthM ?? 0;
    const preferLen = options?.minLengthM ?? 22;
    const preferArterial = options?.preferArterial ?? false;

    const primary: RoadEdge[] = [];
    const fallback: RoadEdge[] = [];

    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      if (e.kind > maxKind) continue;
      if (e.widthM < minWidthM) continue;

      const mx = (e.x1 + e.x2) * 0.5;
      const mz = (e.z1 + e.z2) * 0.5;
      const d = Math.hypot(mx - riderX, mz - riderZ);
      if (d < minDist || d > maxDist) continue;

      if (e.length >= preferLen) {
        if (!preferArterial || e.kind <= 1) {
          primary.push(e);
        } else {
          fallback.push(e);
        }
      } else {
        fallback.push(e);
      }
    }

    const pool = primary.length > 0 ? primary : fallback;
    if (pool.length === 0) return null;

    const edge = pool[Math.floor(rng() * pool.length)];
    const t = 0.15 + rng() * 0.7;
    const dir: 1 | -1 = rng() >= 0.5 ? 1 : -1;
    const pose = this.samplePosition(edge, t, dir, 0);

    return {
      edge,
      t,
      dir,
      x: pose.x,
      z: pose.z,
      fwdX: pose.fwdX,
      fwdZ: pose.fwdZ,
    };
  }

  /**
   * Choose the next connected road edge at an intersection node, weighting straight-through
   * continuation and same-street names highest, followed by smooth turns. Returns `null` at dead ends.
   */
  chooseNextEdge(
    currentEdge: RoadEdge,
    dir: 1 | -1,
    atEnd: boolean = dir === 1,
    options?: ChooseNextOptions,
  ): NextEdgeChoice | null {
    const nodeId = atEnd ? currentEdge.endNode : currentEdge.startNode;
    const node = this.nodes[nodeId];
    if (!node || node.edges.length <= 1) return null;

    const inX = currentEdge.dx * dir;
    const inZ = currentEdge.dz * dir;
    const isHeavy = options?.vehicleKind === 'bus' || options?.vehicleKind === 'snowplow';
    const rng = options?.rng ?? Math.random;

    const candidates: { choice: NextEdgeChoice; weight: number }[] = [];
    let totalWeight = 0;

    for (let i = 0; i < node.edges.length; i++) {
      const eid = node.edges[i];
      if (eid === currentEdge.id) continue;
      const cand = this.edges[eid];
      if (!cand) continue;

      const nextDir: 1 | -1 = cand.startNode === nodeId ? 1 : -1;
      const startT = nextDir === 1 ? 0 : 1;
      const outX = cand.dx * nextDir;
      const outZ = cand.dz * nextDir;
      const dot = Math.max(-1, Math.min(1, inX * outX + inZ * outZ));

      let weight: number;
      if (dot >= 0.85) {
        weight = 4.0;
        if (currentEdge.name && cand.name === currentEdge.name) {
          weight += 2.0;
        }
        if (isHeavy && cand.kind <= 1) {
          weight += 1.5;
        }
      } else if (dot >= -0.35) {
        weight = 1.5;
        if (isHeavy && cand.kind === 2) {
          weight *= 0.35;
        }
      } else {
        weight = 0.15;
      }

      totalWeight += weight;
      candidates.push({
        choice: { edge: cand, dir: nextDir, startT, dot, nodeId },
        weight,
      });
    }

    if (candidates.length === 0 || totalWeight <= 0) return null;

    let r = rng() * totalWeight;
    for (let i = 0; i < candidates.length; i++) {
      r -= candidates[i].weight;
      if (r <= 0) return candidates[i].choice;
    }
    return candidates[candidates.length - 1].choice;
  }

  /**
   * Sample world XZ position and tangent frame along an edge at `t ∈ [0, 1]`
   * offset to the right-hand driving lane (`right = (-fwdZ, fwdX)`).
   */
  samplePosition(
    edge: RoadEdge,
    t: number,
    dir: 1 | -1,
    laneOffset: number,
  ): SampledRoadPose {
    const ct = Math.max(0, Math.min(1, t));
    const cx = edge.x1 + (edge.x2 - edge.x1) * ct;
    const cz = edge.z1 + (edge.z2 - edge.z1) * ct;
    const fwdX = edge.dx * dir;
    const fwdZ = edge.dz * dir;
    const rightX = -fwdZ;
    const rightZ = fwdX;
    return {
      x: cx + rightX * laneOffset,
      z: cz + rightZ * laneOffset,
      fwdX,
      fwdZ,
      rightX,
      rightZ,
    };
  }

  /**
   * Construct a smooth quadratic Bézier turn arc from `inEdge` onto `outEdge` across their shared node.
   */
  buildTurnArc(
    inEdge: RoadEdge,
    inDir: 1 | -1,
    outEdge: RoadEdge,
    outDir: 1 | -1,
    inLaneOffset: number,
    outLaneOffset: number,
    nodeId: number,
  ): TurnArc {
    const inDirX = inEdge.dx * inDir;
    const inDirZ = inEdge.dz * inDir;
    const outDirX = outEdge.dx * outDir;
    const outDirZ = outEdge.dz * outDir;
    const dot = Math.max(-1, Math.min(1, inDirX * outDirX + inDirZ * outDirZ));

    const dIn = computeTurnSetback(inEdge, inLaneOffset);
    const dOut = computeTurnSetback(outEdge, outLaneOffset);

    const tIn = inDir === 1 ? (inEdge.length - dIn) / inEdge.length : dIn / inEdge.length;
    const tOut = outDir === 1 ? dOut / outEdge.length : (outEdge.length - dOut) / outEdge.length;

    const p0 = this.samplePosition(inEdge, tIn, inDir, inLaneOffset);
    const p2 = this.samplePosition(outEdge, tOut, outDir, outLaneOffset);

    // Intersect incoming lane ray (p0 + alpha * inDir) with outgoing lane ray (p2 - beta * outDir)
    const det = inDirX * outDirZ - inDirZ * outDirX;
    const dx = p2.x - p0.x;
    const dz = p2.z - p0.z;

    let p1x = (p0.x + p2.x) * 0.5;
    let p1z = (p0.z + p2.z) * 0.5;

    const node = this.nodes[nodeId];
    const maxRadius = 1.6 * Math.max(dIn, dOut);

    if (Math.abs(det) > 0.08) {
      const alpha = (dx * outDirZ - dz * outDirX) / det;
      const beta = (inDirX * dz - inDirZ * dx) / det;
      if (alpha > 0.2 && beta > 0.2) {
        let cx = p0.x + inDirX * alpha;
        let cz = p0.z + inDirZ * alpha;
        if (node) {
          const ndx = cx - node.x;
          const ndz = cz - node.z;
          const nd = Math.hypot(ndx, ndz);
          if (nd > maxRadius && nd > 1e-4) {
            const s = maxRadius / nd;
            cx = node.x + ndx * s;
            cz = node.z + ndz * s;
          }
        }
        p1x = cx;
        p1z = cz;
      }
    }

    const arcLength = approximateQuadraticArcLength(p0.x, p0.z, p1x, p1z, p2.x, p2.z, 8);

    return {
      p0x: p0.x,
      p0z: p0.z,
      p1x,
      p1z,
      p2x: p2.x,
      p2z: p2.z,
      arcLength,
      inDirX,
      inDirZ,
      outDirX,
      outDirZ,
      dot,
      nextEdge: outEdge,
      nextDir: outDir,
      nextStartS: dOut,
      nextLaneOffset: outLaneOffset,
      isUTurn: false,
    };
  }

  /**
   * Construct a smooth slow U-turn quadratic Bézier arc at a dead-end node (never 1-frame lateral teleport).
   */
  buildUTurnArc(edge: RoadEdge, dir: 1 | -1, laneOffset: number): TurnArc {
    const inDirX = edge.dx * dir;
    const inDirZ = edge.dz * dir;
    const nextDir: 1 | -1 = dir === 1 ? -1 : 1;
    const outDirX = -inDirX;
    const outDirZ = -inDirZ;

    const setback = Math.min(edge.length * 0.35, Math.max(2.5, laneOffset * 1.4));
    const tIn = dir === 1 ? (edge.length - setback) / edge.length : setback / edge.length;
    const p0 = this.samplePosition(edge, tIn, dir, laneOffset);
    const p2 = this.samplePosition(edge, tIn, nextDir, laneOffset);

    const loopDepth = Math.max(3.2, laneOffset * 2.1);
    const p1x = (p0.x + p2.x) * 0.5 + inDirX * loopDepth;
    const p1z = (p0.z + p2.z) * 0.5 + inDirZ * loopDepth;
    const arcLength = approximateQuadraticArcLength(p0.x, p0.z, p1x, p1z, p2.x, p2.z, 8);

    return {
      p0x: p0.x,
      p0z: p0.z,
      p1x,
      p1z,
      p2x: p2.x,
      p2z: p2.z,
      arcLength,
      inDirX,
      inDirZ,
      outDirX,
      outDirZ,
      dot: -1,
      nextEdge: edge,
      nextDir,
      nextStartS: setback,
      nextLaneOffset: laneOffset,
      isUTurn: true,
    };
  }

  /**
   * Evaluate position and normalized tangent along a quadratic Bézier `TurnArc` for `u ∈ [0, 1]`.
   */
  sampleTurn(turn: TurnArc, u: number): SampledRoadPose {
    const cu = Math.max(0, Math.min(1, u));
    const om = 1 - cu;

    const x = om * om * turn.p0x + 2 * om * cu * turn.p1x + cu * cu * turn.p2x;
    const z = om * om * turn.p0z + 2 * om * cu * turn.p1z + cu * cu * turn.p2z;

    const tx = 2 * om * (turn.p1x - turn.p0x) + 2 * cu * (turn.p2x - turn.p1x);
    const tz = 2 * om * (turn.p1z - turn.p0z) + 2 * cu * (turn.p2z - turn.p1z);
    const tLen = Math.hypot(tx, tz);

    let fwdX: number;
    let fwdZ: number;
    if (tLen > 1e-5) {
      fwdX = tx / tLen;
      fwdZ = tz / tLen;
    } else {
      const lx = turn.inDirX * om + turn.outDirX * cu;
      const lz = turn.inDirZ * om + turn.outDirZ * cu;
      const lLen = Math.hypot(lx, lz);
      if (lLen > 1e-5) {
        fwdX = lx / lLen;
        fwdZ = lz / lLen;
      } else {
        fwdX = turn.outDirX;
        fwdZ = turn.outDirZ;
      }
    }

    return {
      x,
      z,
      fwdX,
      fwdZ,
      rightX: -fwdZ,
      rightZ: fwdX,
    };
  }
}
