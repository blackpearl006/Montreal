import * as THREE from 'three';
import type { ActiveRouteInfo, NeighborhoodSpot } from '../types';
import type { VehicleCollider } from '../collision';
import { Y_OFF_ROAD } from '../workers/chunkBuffers';
import {
  RoadGraph,
  type RoadEdge,
  type RoadSegmentLike,
} from '../traffic/RoadGraph';

/** Minimal terrain sampler interface (keeps RoadNavigator 100% Node-testable). */
export interface RoadNavigatorTerrain {
  getHeight(x: number, z: number): number;
}

/** Bike kinematic state needed by RoadNavigator. */
export interface RoadNavigatorBikeState {
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
}

/** Returns true when a traffic signal or crosswalk pedestrian requires stopping. */
export type RoadSignalQueryFn = (x: number, z: number, fwdX: number, fwdZ: number) => boolean;

export type RoadRoutePlanResult =
  | {
      status: 'ready';
      info: ActiveRouteInfo;
      distanceM: number;
    }
  | {
      status: 'approach-needed';
      approachX: number;
      approachZ: number;
      approachHeadingDeg: number;
      targetX: number;
      targetZ: number;
      label: string;
    };

export interface RoadNavigatorStepResult {
  /** Steering command in [-1, 1] (+1 = right, -1 = left; matches guide.js). */
  steer: number;
  accel: boolean;
  brake: boolean;
  arrived: boolean;
  info: ActiveRouteInfo | null;
}

interface RoutePoint {
  x: number;
  z: number;
  /** Cumulative distance in metres from route start. */
  m: number;
}

interface NearestEdgeHit {
  edge: RoadEdge;
  /** Distance from edge start node (0..edge.length). */
  s: number;
  x: number;
  z: number;
  dist: number;
}

interface DistanceField {
  D: Float64Array;
  edge: RoadEdge;
  atS: number;
  tx: number;
  tz: number;
}

/** Canonical Hero Zones toured by Auto-Ride (`Visite auto`). */
export const HERO_TOUR_SPOT_IDS: readonly string[] = [
  'mount-royal',
  'desjardins',
  'mcgill',
  'old-montreal',
  'old-port-science',
  'plateau',
] as const;

const UNREACHABLE = 1e9;
const MAX_LOCAL_ROUTE_DIST_M = 900;
const APPROACH_OFFSET_M = 260;
export const RIBBON_Y_OFFSET_M = Y_OFF_ROAD + 0.03;
const RIBBON_HALF_WIDTH_M = 0.56;
const SAMPLE_SPACING_M = 2.0;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Shortest signed angle delta from `a` to `b` in `(-π, π]`. */
function angleTo(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

function edgeCostWeight(origKind: number): number {
  if (origKind === 4) return 0.84; // bike lane / cycleway — preferred
  if (origKind === 3) return 0.88; // park path (e.g. Chemin Olmsted)
  if (origKind === 2) return 1.0;  // local street
  if (origKind === 1) return 1.06; // arterial street
  if (origKind === 5) return 1.45; // footpath / plaza connector
  return 2.0;
}

function computeRoadsSignature(roads: readonly RoadSegmentLike[]): string {
  const n = roads.length;
  if (n === 0) return '0';
  const a = roads[0];
  const mid = roads[n >> 1];
  const z = roads[n - 1];
  return `${n}|${a.x1.toFixed(0)},${a.z1.toFixed(0)}|${mid.x1.toFixed(0)},${mid.z1.toFixed(0)}|${z.x2.toFixed(0)},${z.z2.toFixed(0)}`;
}

/**
 * Min-heap priority queue for Dijkstra over loaded Montreal road intersections.
 */
class MinHeap {
  private readonly nodes: number[] = [];
  private readonly dists: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, dist: number): void {
    const nodes = this.nodes;
    const dists = this.dists;
    let i = nodes.length;
    nodes.push(node);
    dists.push(dist);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (dists[p] <= dists[i]) break;
      const tn = nodes[p];
      const td = dists[p];
      nodes[p] = nodes[i];
      dists[p] = dists[i];
      nodes[i] = tn;
      dists[i] = td;
      i = p;
    }
  }

  pop(): { node: number; dist: number } {
    const nodes = this.nodes;
    const dists = this.dists;
    const node = nodes[0];
    const dist = dists[0];
    const lastN = nodes.pop()!;
    const lastD = dists.pop()!;
    if (nodes.length > 0) {
      nodes[0] = lastN;
      dists[0] = lastD;
      let i = 0;
      const len = nodes.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = i;
        if (l < len && dists[l] < dists[s]) s = l;
        if (r < len && dists[r] < dists[s]) s = r;
        if (s === i) break;
        const tn = nodes[s];
        const td = dists[s];
        nodes[s] = nodes[i];
        dists[s] = dists[i];
        nodes[i] = tn;
        dists[i] = td;
        i = s;
      }
    }
    return { node, dist };
  }
}

/**
 * Road-following bicycle navigator & auto-tour controller.
 * Ports `mumbai-darshan/src/mumbai/guide.js` (Dijkstra distance field, lane sampling,
 * 3x 5-point corner smoothing, look-ahead steering, curvature slowing, traffic passing pull,
 * and stuck recovery) directly atop Montreal's `RoadGraph`, adapted for right-hand cycling.
 *
 * 100% Node-safe: zero `window`/`document` calls.
 */
export class RoadNavigator {
  readonly routeGroup = new THREE.Group();

  private graph = new RoadGraph();
  private graphSig = '';
  private edgeOrigKind: number[] = [];
  private cachedRoads: readonly RoadSegmentLike[] = [];
  private cachedTerrain: RoadNavigatorTerrain | null = null;

  private routePoints: RoutePoint[] | null = null;
  private routeIdx = 0;
  private activeLabel = '';
  private targetX = 0;
  private targetZ = 0;
  private active = false;

  // Trip control state (ported directly from guide.js Trip)
  private offRouteSec = 0;
  private waitSec = 0;
  private passSide = 0;
  private pullOffset = 0;
  private stuckSec = 0;
  private lastAnchor: [number, number] | null = null;
  private ghostSec = 0;

  // Hero Zone auto-tour state
  private tourMode = false;
  private tourQueue: NeighborhoodSpot[] = [];
  private tourVisited = new Set<string>();
  private currentTourSpotId: string | null = null;
  private pendingApproachSpot: NeighborhoodSpot | null = null;

  // 3D glowing cyan-blue route ribbon + target ring
  private ribbonMesh: THREE.Mesh | null = null;
  private beaconMesh: THREE.Mesh | null = null;

  constructor() {
    this.routeGroup.name = 'road-navigator-route';
    this.routeGroup.visible = false;
  }

  get isActive(): boolean {
    return this.active && this.routePoints !== null && this.routePoints.length >= 2;
  }

  get isTourActive(): boolean {
    return this.tourMode;
  }

  get remainingM(): number {
    if (!this.routePoints || this.routePoints.length === 0) return 0;
    const endM = this.routePoints[this.routePoints.length - 1].m;
    const curM = this.routePoints[clamp(this.routeIdx, 0, this.routePoints.length - 1)].m;
    return Math.max(0, endM - curM);
  }

  getActiveInfo(): ActiveRouteInfo | null {
    if (!this.isActive || !this.routePoints) return null;
    const turn = this.computeNextTurn();
    return {
      label: this.activeLabel,
      remainingM: Math.round(this.remainingM),
      turnSide: turn.side,
      turnDistM: Math.round(turn.m),
      isTour: this.tourMode,
    };
  }

  /**
   * Build or reuse `RoadGraph` across loaded streets/bike lanes (`kind >= 1 && kind <= 5`).
   */
  private ensureGraph(roads: readonly RoadSegmentLike[]): void {
    this.cachedRoads = roads;
    const sig = computeRoadsSignature(roads);
    if (sig === this.graphSig && this.graph.edges.length > 0) return;

    this.graphSig = sig;
    const filtered: RoadSegmentLike[] = [];
    const origKindByKey = new Map<string, number>();

    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      if (seg.kind < 1 || seg.kind > 5) continue;
      const key =
        seg.segKey ??
        `${Math.round(seg.x1 * 2)}_${Math.round(seg.z1 * 2)}_${Math.round(seg.x2 * 2)}_${Math.round(seg.z2 * 2)}_${seg.kind}`;
      if (!origKindByKey.has(key)) {
        origKindByKey.set(key, seg.kind);
      }
      // Remap kinds 3..5 to 2 so RoadGraph stitches bike lanes, park paths, and streets together
      filtered.push({
        x1: seg.x1,
        z1: seg.z1,
        x2: seg.x2,
        z2: seg.z2,
        name: seg.name,
        kind: seg.kind <= 2 ? seg.kind : 2,
        widthM: seg.widthM,
        segKey: key,
      });
    }

    this.graph = RoadGraph.build(filtered, {
      snapRadiusM: 5.5,
      minLengthM: 6,
      enableTJunctionSplit: true,
    });

    this.edgeOrigKind = new Array(this.graph.edges.length);
    for (let i = 0; i < this.graph.edges.length; i++) {
      const e = this.graph.edges[i];
      const baseKey = e.segKey.split('#')[0];
      this.edgeOrigKind[i] = origKindByKey.get(baseKey) ?? e.kind;
    }
  }

  private findNearestEdge(
    x: number,
    z: number,
    maxDistM: number,
    preferBikeOrStreet = true,
  ): NearestEdgeHit | null {
    const edges = this.graph.edges;
    let best: NearestEdgeHit | null = null;
    let bestScore = Infinity;
    const maxSq = maxDistM * maxDistM;

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const vx = e.x2 - e.x1;
      const vz = e.z2 - e.z1;
      const lenSq = vx * vx + vz * vz;
      if (lenSq < 1e-4) continue;

      const t = clamp(((x - e.x1) * vx + (z - e.z1) * vz) / lenSq, 0, 1);
      const px = e.x1 + vx * t;
      const pz = e.z1 + vz * t;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq > maxSq) continue;

      const dist = Math.sqrt(dSq);
      const origKind = this.edgeOrigKind[i] ?? e.kind;
      const bias = preferBikeOrStreet && origKind === 5 ? 6 : origKind === 4 ? -1.5 : 0;
      const score = dist + bias;
      if (score < bestScore) {
        bestScore = score;
        best = {
          edge: e,
          s: t * e.length,
          x: px,
          z: pz,
          dist,
        };
      }
    }
    return best;
  }

  /**
   * Reverse Dijkstra distance field from destination `(x, z)` along connected road edges.
   */
  private buildField(targetX: number, targetZ: number): DistanceField | null {
    const hit =
      this.findNearestEdge(targetX, targetZ, 35, true) ??
      this.findNearestEdge(targetX, targetZ, 160, false) ??
      this.findNearestEdge(targetX, targetZ, 420, false);
    if (!hit) return null;

    const nodesCount = this.graph.nodes.length;
    const D = new Float64Array(nodesCount).fill(UNREACHABLE);
    const heap = new MinHeap();
    const seed = (nodeId: number, dist: number) => {
      if (dist < D[nodeId]) {
        D[nodeId] = dist;
        heap.push(nodeId, dist);
      }
    };

    const gEdge = hit.edge;
    seed(gEdge.startNode, hit.s);
    seed(gEdge.endNode, gEdge.length - hit.s);

    while (heap.size > 0) {
      const { node, dist } = heap.pop();
      if (dist > D[node]) continue;
      const nodeObj = this.graph.nodes[node];
      if (!nodeObj) continue;

      for (let i = 0; i < nodeObj.edges.length; i++) {
        const eid = nodeObj.edges[i];
        const e = this.graph.edges[eid];
        if (!e) continue;
        const cost = e.length * edgeCostWeight(this.edgeOrigKind[eid] ?? e.kind);
        if (e.endNode === node) seed(e.startNode, dist + cost);
        if (e.startNode === node) seed(e.endNode, dist + cost);
      }
    }

    return { D, edge: gEdge, atS: hit.s, tx: hit.x, tz: hit.z };
  }

  /** Next road edge to take from intersection `nodeId` toward target field `T`, penalizing U-turns. */
  private nextEdge(
    T: DistanceField,
    nodeId: number,
    prevEdgeId: number,
  ): { edge: RoadEdge; dir: 1 | -1 } | null {
    const node = this.graph.nodes[nodeId];
    if (!node) return null;

    let best: { edge: RoadEdge; dir: 1 | -1 } | null = null;
    let bestScore = UNREACHABLE * 0.5;

    for (let i = 0; i < node.edges.length; i++) {
      const eid = node.edges[i];
      const e = this.graph.edges[eid];
      if (!e) continue;

      for (const dir of [1, -1] as const) {
        const entryNode = dir === 1 ? e.startNode : e.endNode;
        if (entryNode !== nodeId) continue;

        const exitNode = dir === 1 ? e.endNode : e.startNode;
        const backPenalty = eid === prevEdgeId ? 90 : 0;
        const weight = edgeCostWeight(this.edgeOrigKind[eid] ?? e.kind);
        let d = e.length * weight + T.D[exitNode];
        if (eid === T.edge.id) {
          d = Math.min(d, dir === 1 ? T.atS : e.length - T.atS);
        }
        if (d + backPenalty < bestScore) {
          bestScore = d + backPenalty;
          best = { edge: e, dir };
        }
      }
    }
    return best;
  }

  /**
   * Build smoothed right-hand cycling-lane polyline from `(fromX, fromZ)` to target field `T`.
   * Exact port of `guide.js`: 2 m uniform resampling + 3x 5-point moving-average corner smoothing.
   */
  private buildPolyline(
    T: DistanceField,
    fromX: number,
    fromZ: number,
    fromHeadingRad: number,
  ): RoutePoint[] | null {
    const startHit = this.findNearestEdge(fromX, fromZ, 200, false);
    if (!startHit) return null;

    const e0 = startHit.edge;
    const fwdX = Math.sin(fromHeadingRad);
    const fwdZ = -Math.cos(fromHeadingRad);

    // Choose initial travel direction along starting edge (prefer facing direction + shortest field dist)
    const dirCost = (dir: 1 | -1): number => {
      const distToEnd = dir === 1 ? e0.length - startHit.s : startHit.s;
      const exitNode = dir === 1 ? e0.endNode : e0.startNode;
      const sameEdgeBonus =
        e0.id === T.edge.id && (T.atS - startHit.s) * dir > 0
          ? Math.abs(T.atS - startHit.s) - 1e5
          : 0;
      const headingDot = (e0.dx * fwdX + e0.dz * fwdZ) * dir;
      const headingPenalty = headingDot < 0 ? 70 : 0;
      return distToEnd + T.D[exitNode] + sameEdgeBonus + headingPenalty;
    };

    const initDir: 1 | -1 = dirCost(1) <= dirCost(-1) ? 1 : -1;
    const startExitNode = initDir === 1 ? e0.endNode : e0.startNode;
    if (e0.id !== T.edge.id && T.D[startExitNode] >= UNREACHABLE * 0.5) {
      return null;
    }

    const raw: [number, number][] = [];
    const lay = (edge: RoadEdge, dir: 1 | -1, sA: number, sB: number) => {
      const origKind = this.edgeOrigKind[edge.id] ?? edge.kind;
      const laneOffset =
        origKind === 5 ? 0 : Math.min(2.8, Math.max(0.85, edge.widthM * 0.25));
      const steps = Math.max(1, Math.round(Math.abs(sB - sA) / 2.5));
      // Right-hand side in Montreal: right = (-fwdZ, fwdX)
      const rightX = -edge.dz * dir;
      const rightZ = edge.dx * dir;

      for (let i = 0; i <= steps; i++) {
        const s = clamp(sA + ((sB - sA) * i) / steps, 0, edge.length);
        const cx = edge.x1 + edge.dx * s;
        const cz = edge.z1 + edge.dz * s;
        raw.push([cx + rightX * laneOffset, cz + rightZ * laneOffset]);
      }
    };

    let edge = e0;
    let dir: 1 | -1 = initDir;
    let s = startHit.s;

    for (let hop = 0; hop < 180; hop++) {
      if (edge.id === T.edge.id && (T.atS - s) * dir >= 0) {
        lay(edge, dir, s, T.atS);
        break;
      }
      const endS = dir === 1 ? edge.length : 0;
      const next = this.nextEdge(T, dir === 1 ? edge.endNode : edge.startNode, edge.id);
      if (!next) return null;

      // True dead end U-turn: emit a smooth C1-tangent semicircular arc instead of flipping lane sides
      if (next.edge.id === edge.id && next.dir === -dir) {
        const origKind = this.edgeOrigKind[edge.id] ?? edge.kind;
        const laneOffset =
          origKind === 5 ? 0 : Math.min(2.8, Math.max(0.85, edge.widthM * 0.25));
        const canPullBack = laneOffset > 0.1 && Math.abs(endS - s) > laneOffset * 1.1;
        const turnS = canPullBack ? endS - dir * laneOffset : endS;

        lay(edge, dir, s, turnS);

        if (laneOffset > 0.1) {
          const fx = edge.dx * dir;
          const fz = edge.dz * dir;
          const rx = -fz;
          const rz = fx;
          const cx = edge.x1 + edge.dx * turnS;
          const cz = edge.z1 + edge.dz * turnS;
          const arcSteps = 8;
          for (let k = 1; k < arcSteps; k++) {
            const a = (k / arcSteps) * Math.PI;
            const ax = cx + (Math.cos(a) * rx + Math.sin(a) * fx) * laneOffset;
            const az = cz + (Math.cos(a) * rz + Math.sin(a) * fz) * laneOffset;
            raw.push([ax, az]);
          }
        }

        edge = next.edge;
        dir = next.dir;
        s = turnS;
        continue;
      }

      lay(edge, dir, s, endS);
      edge = next.edge;
      dir = next.dir;
      s = dir === 1 ? 0 : edge.length;
    }

    if (raw.length < 2) return null;

    // Resample evenly every 2 m
    const even: [number, number][] = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      let [ax, az] = even[even.length - 1];
      let dx = raw[i][0] - ax;
      let dz = raw[i][1] - az;
      let dist = Math.hypot(dx, dz);
      while (dist >= SAMPLE_SPACING_M) {
        ax += (dx / dist) * SAMPLE_SPACING_M;
        az += (dz / dist) * SAMPLE_SPACING_M;
        even.push([ax, az]);
        dx = raw[i][0] - ax;
        dz = raw[i][1] - az;
        dist = Math.hypot(dx, dz);
      }
    }
    const lastRaw = raw[raw.length - 1];
    const lastEven = even[even.length - 1];
    if (Math.hypot(lastRaw[0] - lastEven[0], lastRaw[1] - lastEven[1]) > 0.5) {
      even.push(lastRaw);
    }

    if (even.length < 2) return null;

    // 3x 5-point moving average so sharp street corners become graceful curves
    let smooth = even;
    for (let pass = 0; pass < 3; pass++) {
      const len = smooth.length;
      const next: [number, number][] = new Array(len);
      for (let i = 0; i < len; i++) {
        if (i === 0 || i === len - 1) {
          next[i] = smooth[i];
          continue;
        }
        const p0 = smooth[Math.max(0, i - 2)];
        const p1 = smooth[Math.max(0, i - 1)];
        const p2 = smooth[i];
        const p3 = smooth[Math.min(len - 1, i + 1)];
        const p4 = smooth[Math.min(len - 1, i + 2)];
        next[i] = [
          (p0[0] + p1[0] + p2[0] + p3[0] + p4[0]) / 5,
          (p0[1] + p1[1] + p2[1] + p3[1] + p4[1]) / 5,
        ];
      }
      smooth = next;
    }

    let cumM = 0;
    const points: RoutePoint[] = new Array(smooth.length);
    for (let i = 0; i < smooth.length; i++) {
      if (i > 0) {
        cumM += Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
      }
      points[i] = { x: smooth[i][0], z: smooth[i][1], m: cumM };
    }
    return points;
  }

  private makeApproachResult(
    fromX: number,
    fromZ: number,
    targetX: number,
    targetZ: number,
    label: string,
  ): RoadRoutePlanResult {
    const dx = fromX - targetX;
    const dz = fromZ - targetZ;
    const d = Math.hypot(dx, dz);
    const ux = d > 1 ? dx / d : 0;
    const uz = d > 1 ? dz / d : 1;
    const offset = Math.min(APPROACH_OFFSET_M, Math.max(80, d * 0.45));
    const approachX = targetX + ux * offset;
    const approachZ = targetZ + uz * offset;
    const headingRad = Math.atan2(targetX - approachX, -(targetZ - approachZ));
    return {
      status: 'approach-needed',
      approachX,
      approachZ,
      approachHeadingDeg: (headingRad * 180) / Math.PI,
      targetX,
      targetZ,
      label,
    };
  }

  /**
   * Plan a real street/bike-lane route from current pose to `(targetX, targetZ)`.
   * Returns `{ status: 'approach-needed', ... }` if target is `> 900 m` away or disconnected
   * from currently loaded chunks so the engine can stream approaching streets seamlessly.
   */
  planRoute(
    roads: readonly RoadSegmentLike[],
    fromX: number,
    fromZ: number,
    fromHeadingRad: number,
    targetX: number,
    targetZ: number,
    label: string,
    terrain: RoadNavigatorTerrain,
    options?: { keepTourState?: boolean },
  ): RoadRoutePlanResult {
    this.cachedTerrain = terrain;
    this.targetX = targetX;
    this.targetZ = targetZ;
    this.activeLabel = label;

    if (!options?.keepTourState) {
      this.tourMode = false;
      this.currentTourSpotId = null;
      this.pendingApproachSpot = null;
    }

    const straightDist = Math.hypot(targetX - fromX, targetZ - fromZ);
    if (straightDist > MAX_LOCAL_ROUTE_DIST_M || roads.length === 0) {
      return this.makeApproachResult(fromX, fromZ, targetX, targetZ, label);
    }

    this.ensureGraph(roads);
    if (this.graph.edges.length === 0) {
      return this.makeApproachResult(fromX, fromZ, targetX, targetZ, label);
    }

    const field = this.buildField(targetX, targetZ);
    if (!field) {
      return this.makeApproachResult(fromX, fromZ, targetX, targetZ, label);
    }

    const points = this.buildPolyline(field, fromX, fromZ, fromHeadingRad);
    if (!points || points.length < 2) {
      return this.makeApproachResult(fromX, fromZ, targetX, targetZ, label);
    }

    this.routePoints = points;
    this.routeIdx = 0;
    this.active = true;
    this.resetTripState();
    this.rebuildRibbon(terrain);

    const totalM = points[points.length - 1].m;
    const info = this.getActiveInfo()!;
    return { status: 'ready', info, distanceM: totalM };
  }

  /**
   * Start or resume the Hero Zone street-by-street Auto-Ride tour.
   */
  startAutoTour(
    spots: readonly NeighborhoodSpot[],
    roads: readonly RoadSegmentLike[],
    fromX: number,
    fromZ: number,
    fromHeadingRad: number,
    terrain: RoadNavigatorTerrain,
  ): RoadRoutePlanResult | null {
    const heroSpots = HERO_TOUR_SPOT_IDS.map((id) => spots.find((s) => s.id === id)).filter(
      (s): s is NeighborhoodSpot => s !== undefined,
    );
    const pool = heroSpots.length > 0 ? heroSpots : [...spots];
    if (pool.length === 0) return null;

    this.tourMode = true;
    this.tourQueue = pool;
    this.tourVisited.clear();
    return this.planNextTourStop(roads, fromX, fromZ, fromHeadingRad, terrain);
  }

  /**
   * Advance Auto-Ride tour to the nearest unvisited Hero Zone (looping smoothly after completing all).
   */
  advanceTour(
    roads: readonly RoadSegmentLike[],
    fromX: number,
    fromZ: number,
    fromHeadingRad: number,
    terrain: RoadNavigatorTerrain,
  ): RoadRoutePlanResult | null {
    if (!this.tourMode || this.tourQueue.length === 0) return null;
    if (this.currentTourSpotId) {
      this.tourVisited.add(this.currentTourSpotId);
    }
    return this.planNextTourStop(roads, fromX, fromZ, fromHeadingRad, terrain);
  }

  private planNextTourStop(
    roads: readonly RoadSegmentLike[],
    fromX: number,
    fromZ: number,
    fromHeadingRad: number,
    terrain: RoadNavigatorTerrain,
  ): RoadRoutePlanResult | null {
    let remaining = this.tourQueue.filter((s) => !this.tourVisited.has(s.id));
    if (remaining.length === 0) {
      this.tourVisited.clear();
      remaining = [...this.tourQueue];
    }

    // Prefer a reachable unvisited stop within loaded chunks; else nearest unvisited hero zone
    let bestSpot = remaining[0];
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i];
      const d = Math.hypot(s.x - fromX, s.z - fromZ);
      if (d < 40) continue; // skip the exact spot we are already standing on
      if (d < bestDist) {
        bestDist = d;
        bestSpot = s;
      }
    }

    this.currentTourSpotId = bestSpot.id;
    this.pendingApproachSpot = bestSpot;
    return this.planRoute(
      roads,
      fromX,
      fromZ,
      fromHeadingRad,
      bestSpot.x,
      bestSpot.z,
      bestSpot.shortEn,
      terrain,
      { keepTourState: true },
    );
  }

  getPendingTourSpot(): NeighborhoodSpot | null {
    return this.pendingApproachSpot;
  }

  cancel(): void {
    this.active = false;
    this.tourMode = false;
    this.currentTourSpotId = null;
    this.pendingApproachSpot = null;
    this.routePoints = null;
    this.routeIdx = 0;
    this.activeLabel = '';
    this.resetTripState();
    this.clearRibbon();
  }

  private resetTripState(): void {
    this.offRouteSec = 0;
    this.waitSec = 0;
    this.passSide = 0;
    this.pullOffset = 0;
    this.stuckSec = 0;
    this.lastAnchor = null;
    this.ghostSec = 0;
  }

  private computeNextTurn(): { side: -1 | 0 | 1; m: number } {
    const P = this.routePoints;
    if (!P || P.length < 3) return { side: 0, m: 0 };

    const headingAt = (i: number): number => {
      const a = P[clamp(i, 0, P.length - 2)];
      const b = P[clamp(i + 1, 1, P.length - 1)];
      return Math.atan2(b.x - a.x, -(b.z - a.z));
    };

    const maxI = Math.min(P.length - 6, this.routeIdx + 90);
    for (let i = this.routeIdx + 1; i < maxI; i++) {
      const delta = angleTo(headingAt(i), headingAt(i + 5));
      if (Math.abs(delta) > 0.7) {
        return {
          side: delta > 0 ? 1 : -1,
          m: Math.max(0, P[i + 2].m - P[this.routeIdx].m),
        };
      }
    }
    return { side: 0, m: this.remainingM };
  }

  /**
   * Step autonomous road-following guidance.
   * Returns `{ steer, accel, brake, arrived, info }` where `steer` follows `guide.js`
   * convention (`+1` = right, `-1` = left).
   */
  step(
    dt: number,
    state: RoadNavigatorBikeState,
    vehicles: readonly VehicleCollider[],
    signalQuery?: RoadSignalQueryFn | null,
  ): RoadNavigatorStepResult {
    const P = this.routePoints;
    if (!this.active || !P || P.length < 2) {
      return { steer: 0, accel: false, brake: false, arrived: false, info: null };
    }

    const { x, z, headingRad } = state;
    const v = Math.max(0, state.speedMs);

    // 1. Track closest point ahead along the smoothed route
    let b = this.routeIdx;
    let bestDist = Infinity;
    const lo = Math.max(0, this.routeIdx - 4);
    const hi = Math.min(P.length, this.routeIdx + 22);
    for (let i = lo; i < hi; i++) {
      const d = Math.hypot(P[i].x - x, P[i].z - z) + Math.max(0, i - this.routeIdx) * 0.1;
      if (d < bestDist) {
        bestDist = d;
        b = i;
      }
    }
    this.routeIdx = b;

    const remM = this.remainingM;
    if (remM < 7 && bestDist < 22) {
      const finalInfo = this.getActiveInfo();
      const wasTour = this.tourMode;
      this.active = false;
      this.routePoints = null;
      this.clearRibbon();
      if (!wasTour) this.activeLabel = '';
      return { steer: 0, accel: false, brake: true, arrived: true, info: finalInfo };
    }

    // 2. Off-route auto-replan
    if (bestDist > 16) {
      this.offRouteSec += dt;
      if (this.offRouteSec > 1.2 && this.cachedTerrain && this.cachedRoads.length > 0) {
        this.offRouteSec = 0;
        const replan = this.planRoute(
          this.cachedRoads,
          x,
          z,
          headingRad,
          this.targetX,
          this.targetZ,
          this.activeLabel,
          this.cachedTerrain,
          { keepTourState: true },
        );
        if (replan.status !== 'ready') {
          return { steer: 0, accel: false, brake: true, arrived: false, info: null };
        }
      }
      return { steer: 0, accel: false, brake: false, arrived: false, info: this.getActiveInfo() };
    }
    this.offRouteSec = 0;

    // 3. Look-ahead steering along the lane curve (guide.js: ahead = 4.5 + v * 0.62)
    const ahead = 4.5 + v * 0.62;
    const aim = Math.min(P.length - 1, b + Math.round(ahead / SAMPLE_SPACING_M));
    const a = P[aim];
    const nextPt = P[Math.min(P.length - 1, aim + 1)];
    const prevPt = P[Math.max(0, aim - 1)];
    const hx = nextPt.x - prevPt.x;
    const hz = nextPt.z - prevPt.z;
    const hl = Math.hypot(hx, hz) || 1;
    // Right-hand lateral passing pull offset
    const tx = a.x - (hz / hl) * this.pullOffset;
    const tz = a.z + (hx / hl) * this.pullOffset;
    const err = angleTo(headingRad, Math.atan2(tx - x, -(tz - z)));
    const steer = clamp(err * 2.6, -1, 1);

    // 4. Target speed: curvature slowing + sharp heading error + gentle arrival deceleration
    let want = 7.2;
    const lookEnd = Math.min(P.length - 4, b + 14);
    for (let i = b + 1; i < lookEnd; i++) {
      const p = P[i];
      const q = P[i + 2];
      const r = P[i + 4];
      const c = Math.abs(
        angleTo(
          Math.atan2(q.x - p.x, -(q.z - p.z)),
          Math.atan2(r.x - q.x, -(r.z - q.z)),
        ),
      );
      want = Math.min(want, Math.max(2.8, 7.4 - c * 9));
    }
    if (Math.abs(err) > 0.6) want = Math.min(want, 2.4);
    want = Math.min(want, 1.8 + remM * 0.32);

    // 5. Traffic-ahead braking & gentle passing pull around stopped vehicles
    const fx = Math.sin(headingRad);
    const fz = -Math.cos(headingRad);
    let held = false;
    let side = 0;

    for (let i = 0; i < vehicles.length; i++) {
      const veh = vehicles[i];
      const dx = veh.x - x;
      const dz = veh.z - z;
      const fwdDist = dx * fx + dz * fz;
      const rightDist = dz * fx - dx * fz;
      const latDist = Math.abs(rightDist);
      const vehHalfL = veh.halfL ?? 2.3;
      const vehHalfW = veh.halfW ?? 1.0;

      if (fwdDist > -1 && fwdDist < 9 + v * 1.4 + vehHalfL && latDist < vehHalfW * 2 + 0.75) {
        const room = fwdDist - vehHalfL - 2.0;
        if (this.ghostSec <= 0) {
          want = Math.min(want, Math.max(0, room * 0.8));
        }
        if (room < 3.5) {
          held = true;
          side = rightDist > 0 ? -1 : 1;
        }
      }
    }

    // 6. Red-light / crosswalk pedestrian pausing
    let waitingAtSignal = false;
    if (signalQuery && signalQuery(x, z, fx, fz)) {
      want = 0;
      waitingAtSignal = true;
    }

    // Wait-and-pass hysteresis (only pass stopped traffic, never run red lights!)
    this.waitSec =
      held && !waitingAtSignal && v < 1.2
        ? this.waitSec + dt
        : Math.max(0, this.waitSec - dt * 0.4);
    const pass = this.waitSec > 1.4;
    if (pass && !this.passSide) this.passSide = side || 1;
    if (!pass && this.waitSec < 0.2) this.passSide = 0;
    const targetPull = this.passSide ? 2.3 * this.passSide : 0;
    this.pullOffset += (targetPull - this.pullOffset) * Math.min(1, dt * 1.1);
    if (pass) want = Math.max(want, 2.4);

    // 7. Ground-measured stuck recovery (never triggers while paused cleanly at a red light)
    if (waitingAtSignal) {
      this.stuckSec = 0;
      this.lastAnchor = [x, z];
    } else if (!this.lastAnchor || Math.hypot(this.lastAnchor[0] - x, this.lastAnchor[1] - z) > 1.6) {
      this.lastAnchor = [x, z];
      this.stuckSec = 0;
    } else {
      this.stuckSec += dt;
    }
    if (this.stuckSec > 3.2) {
      this.lastAnchor = null;
      this.waitSec = 0;
      this.passSide = 0;
      this.ghostSec = 2.6;
      this.stuckSec = 0;
    }
    this.ghostSec = Math.max(0, this.ghostSec - dt);
    if (this.ghostSec > 0 && !waitingAtSignal) {
      want = 3.0;
      this.pullOffset *= 1 - Math.min(1, dt * 3);
    }

    return {
      steer,
      accel: !waitingAtSignal && v < want,
      brake: (waitingAtSignal && v > 0.25) || v > want + 0.9,
      arrived: false,
      info: this.getActiveInfo(),
    };
  }

  private rebuildRibbon(terrain: RoadNavigatorTerrain): void {
    this.clearRibbon();
    const P = this.routePoints;
    if (!P || P.length < 2) return;

    const count = P.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices = new Uint32Array((count - 1) * 6);

    for (let i = 0; i < count; i++) {
      const curr = P[i];
      const prev = P[Math.max(0, i - 1)];
      const next = P[Math.min(count - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const rx = -dz / len;
      const rz = dx / len;
      const y = terrain.getHeight(curr.x, curr.z) + RIBBON_Y_OFFSET_M;

      const vBase = i * 6;
      positions[vBase] = curr.x - rx * RIBBON_HALF_WIDTH_M;
      positions[vBase + 1] = y;
      positions[vBase + 2] = curr.z - rz * RIBBON_HALF_WIDTH_M;
      positions[vBase + 3] = curr.x + rx * RIBBON_HALF_WIDTH_M;
      positions[vBase + 4] = y;
      positions[vBase + 5] = curr.z + rz * RIBBON_HALF_WIDTH_M;

      const uvBase = i * 4;
      const vCoord = curr.m * 0.25;
      uvs[uvBase] = 0;
      uvs[uvBase + 1] = vCoord;
      uvs[uvBase + 2] = 1;
      uvs[uvBase + 3] = vCoord;

      if (i < count - 1) {
        const tri = i * 6;
        const a = i * 2;
        indices[tri] = a;
        indices[tri + 1] = a + 1;
        indices[tri + 2] = a + 2;
        indices[tri + 3] = a + 1;
        indices[tri + 4] = a + 3;
        indices[tri + 5] = a + 2;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    const mat = new THREE.MeshBasicMaterial({
      color: 0x00d2ff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    this.ribbonMesh = mesh;
    this.routeGroup.add(mesh);

    // Subtle glowing arrival ring at route end
    const endPt = P[P.length - 1];
    const endY = terrain.getHeight(endPt.x, endPt.z) + RIBBON_Y_OFFSET_M + 0.04;
    const ringGeo = new THREE.RingGeometry(1.5, 2.25, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beacon = new THREE.Mesh(ringGeo, ringMat);
    beacon.position.set(endPt.x, endY, endPt.z);
    beacon.renderOrder = 4;
    this.beaconMesh = beacon;
    this.routeGroup.add(beacon);

    this.routeGroup.visible = true;
  }

  private clearRibbon(): void {
    if (this.ribbonMesh) {
      this.routeGroup.remove(this.ribbonMesh);
      this.ribbonMesh.geometry.dispose();
      (this.ribbonMesh.material as THREE.Material).dispose();
      this.ribbonMesh = null;
    }
    if (this.beaconMesh) {
      this.routeGroup.remove(this.beaconMesh);
      this.beaconMesh.geometry.dispose();
      (this.beaconMesh.material as THREE.Material).dispose();
      this.beaconMesh = null;
    }
    this.routeGroup.visible = false;
  }

  dispose(): void {
    this.cancel();
    this.cachedRoads = [];
    this.cachedTerrain = null;
  }
}
