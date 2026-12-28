import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CityPropsManager, findUpcomingBusStop, type BusStopEntry } from '../cityProps';
import type { RoadSegmentIndex } from '../chunkBuilder';
import type { BuildingCollider } from '../collision';
import { RidePhysics } from '../engine/RidePhysics';
import { RoadNavigator } from '../engine/RoadNavigator';
import type { TerrainSampler } from '../terrain';
import type { NeighborhoodSpot } from '../types';
import {
  computeLaneOffset,
  computeTurnSetback,
  DEFAULT_MAX_F1_X,
  DEFAULT_MIN_LENGTH_M,
  DEFAULT_SNAP_RADIUS_M,
  RoadGraph,
  type RoadSegmentLike,
} from '../traffic/RoadGraph';

describe('RoadGraph', () => {
  describe('spatial-hash endpoint snapping & segment filtering', () => {
    it('snaps endpoints within <= 4.5m into a shared intersection node and leaves > 4.5m disconnected', () => {
      const roads: RoadSegmentLike[] = [
        // Segment A ends at (50, 0); Segment B starts 3.81m away at (53.5, 1.5) -> snaps!
        { x1: 0, z1: 0, x2: 50, z2: 0, name: 'Rue Sherbrooke', kind: 1, widthM: 12 },
        { x1: 53.5, z1: 1.5, x2: 100, z2: 0, name: 'Rue Sherbrooke', kind: 1, widthM: 12 },
        // Segment C starts 6.0m away from (100, 0) at (106, 0) -> does NOT snap!
        { x1: 106, z1: 0, x2: 160, z2: 0, name: 'Rue Sherbrooke Est', kind: 1, widthM: 12 },
      ];

      const graph = RoadGraph.build(roads);
      expect(DEFAULT_SNAP_RADIUS_M).toBe(4.5);
      expect(graph.edges).toHaveLength(3);
      // 4 unique nodes: (0,0), shared (50,0), (100,0), disconnected (106,0), (160,0) -> 5 nodes
      expect(graph.nodes).toHaveLength(5);

      const e0 = graph.edges[0];
      const e1 = graph.edges[1];
      const e2 = graph.edges[2];
      expect(e1.startNode).toBe(e0.endNode);
      expect(graph.nodes[e0.endNode].edges).toHaveLength(2);
      expect(e2.startNode).not.toBe(e1.endNode);
      expect(graph.nodes[e1.endNode].edges).toHaveLength(1);
      expect(graph.nodes[e2.startNode].edges).toHaveLength(1);
    });

    it('excludes F1 circuit segments, non-drivable kinds (> 2), and collapsed segments while keeping short non-collapsed pieces by default', () => {
      const roads: RoadSegmentLike[] = [
        // Valid Montreal arterial
        { x1: 0, z1: 0, x2: 80, z2: 0, name: 'Boulevard René-Lévesque', kind: 1, widthM: 14 },
        // F1 Circuit Gilles-Villeneuve segment (midpoint x >= 2500)
        { x1: 2550, z1: 100, x2: 2700, z2: 150, name: 'Circuit Gilles-Villeneuve', kind: 1, widthM: 14 },
        // Exactly at maxF1X boundary
        { x1: DEFAULT_MAX_F1_X, z1: 0, x2: DEFAULT_MAX_F1_X + 60, z2: 0, name: 'Île Notre-Dame', kind: 1, widthM: 12 },
        // Bike path / footway (kind > 2)
        { x1: 0, z1: 20, x2: 80, z2: 20, name: 'Piste cyclable', kind: 4, widthM: 3 },
        // Both endpoints snap to same node (3m <= 4.5m snapRadius) -> dropped
        { x1: 0, z1: 40, x2: 3, z2: 40, name: 'CollapsedStub', kind: 2, widthM: 8 },
        // Short (< 10m) but endpoints do NOT snap to same node (7m > 4.5m) -> kept by default
        { x1: 0, z1: 60, x2: 7, z2: 60, name: 'ShortConnector', kind: 2, widthM: 8 },
      ];

      expect(DEFAULT_MIN_LENGTH_M).toBe(0);
      const graph = RoadGraph.build(roads);
      expect(graph.edges.map((e) => e.name)).toEqual(['Boulevard René-Lévesque', 'ShortConnector']);

      // Explicit minLengthM remains backwards-compatible
      const filtered = RoadGraph.build(roads, { minLengthM: 10 });
      expect(filtered.edges.map((e) => e.name)).toEqual(['Boulevard René-Lévesque']);
    });

    it('merges redundant collinear degree-2 nodes connected by short (< 10m) fragments', () => {
      const graph = RoadGraph.build([
        { x1: 0, z1: 0, x2: 50, z2: 0, name: 'Rue Saint-Denis', kind: 1, widthM: 12 },
        { x1: 50, z1: 0, x2: 57, z2: 0, name: 'Rue Saint-Denis', kind: 1, widthM: 12 },
        { x1: 57, z1: 0, x2: 110, z2: 0, name: 'Rue Saint-Denis', kind: 1, widthM: 12 },
      ]);
      expect(graph.edges).toHaveLength(1);
      expect(graph.nodes).toHaveLength(2);
      expect(graph.edges[0].length).toBeCloseTo(110, 4);
      expect(graph.nodes[0].id).toBe(0);
      expect(graph.nodes[1].id).toBe(1);
      expect(graph.edges[0].id).toBe(0);
    });

    it('keeps dead ends below 260 across real Montreal public/chunks/*.json data', () => {
      const chunksDir = path.resolve(process.cwd(), 'public/chunks');
      const manifest = JSON.parse(fs.readFileSync(path.join(chunksDir, 'manifest.json'), 'utf8')) as {
        chunks: string[];
      };
      const roads: RoadSegmentLike[] = [];
      for (const ck of manifest.chunks) {
        const data = JSON.parse(fs.readFileSync(path.join(chunksDir, `${ck}.json`), 'utf8')) as {
          n?: string[];
          r: Array<[number, number, number, number[]]>;
        };
        const names = data.n ?? [];
        for (const [kind, widthM, nameIdx, rawFlat] of data.r) {
          const rawN = Math.floor(rawFlat.length / 2);
          for (let i = 0; i < rawN - 1; i++) {
            roads.push({
              x1: rawFlat[i * 2],
              z1: rawFlat[i * 2 + 1],
              x2: rawFlat[(i + 1) * 2],
              z2: rawFlat[(i + 1) * 2 + 1],
              name: names[nameIdx] ?? '',
              kind,
              widthM,
            });
          }
        }
      }

      const graph = RoadGraph.build(roads);
      const deadEnds = graph.getDeadEndCount();
      expect(graph.nodes.length).toBeGreaterThan(3000);
      expect(deadEnds).toBeLessThan(260);
      // Verify node/edge index invariants after collinear merge compaction
      for (let i = 0; i < graph.nodes.length; i++) {
        expect(graph.nodes[i].id).toBe(i);
      }
      for (let i = 0; i < graph.edges.length; i++) {
        expect(graph.edges[i].id).toBe(i);
      }
    });
  });

  describe('T-junction interior edge splitting', () => {
    it('splits a main arterial when a side street endpoint lands within <= 4.5m of its interior', () => {
      const roads: RoadSegmentLike[] = [
        { x1: 0, z1: 0, x2: 100, z2: 0, name: 'Rue Sainte-Catherine', kind: 1, widthM: 12 },
        // Side street stops 3.0m shy of the arterial centerline at x = 50
        { x1: 50, z1: 3.0, x2: 50, z2: 60, name: 'Rue Peel', kind: 2, widthM: 9 },
      ];

      const graph = RoadGraph.build(roads);
      // Arterial split into 2 halves + side street = 3 edges
      expect(graph.edges).toHaveLength(3);

      // Find the degree-3 T-junction node
      const tNode = graph.nodes.find((n) => n.edges.length === 3);
      expect(tNode).toBeDefined();
      expect(tNode!.x).toBeCloseTo(50, 4);
      expect(tNode!.z).toBeCloseTo(0, 4);

      // All three incident edges share the snapped T-junction coordinates
      const peelEdge = graph.edges.find((e) => e.name === 'Rue Peel')!;
      expect(peelEdge.startNode === tNode!.id || peelEdge.endNode === tNode!.id).toBe(true);
      expect(peelEdge.length).toBeCloseTo(60, 4);

      const stCathEdges = graph.edges.filter((e) => e.name === 'Rue Sainte-Catherine');
      expect(stCathEdges).toHaveLength(2);
      expect(stCathEdges[0].length + stCathEdges[1].length).toBeCloseTo(100, 4);
    });

    it('leaves edges unsplit when enableTJunctionSplit is false', () => {
      const roads: RoadSegmentLike[] = [
        { x1: 0, z1: 0, x2: 100, z2: 0, name: 'Rue Sainte-Catherine', kind: 1, widthM: 12 },
        { x1: 50, z1: 3.0, x2: 50, z2: 60, name: 'Rue Peel', kind: 2, widthM: 9 },
      ];

      const graph = RoadGraph.build(roads, { enableTJunctionSplit: false });
      expect(graph.edges).toHaveLength(2);
      expect(graph.nodes.every((n) => n.edges.length === 1)).toBe(true);
    });
  });

  describe('straight-through vs 90° Bézier turn continuity', () => {
    function buildIntersectionGraph(): RoadGraph {
      return RoadGraph.build([
        { x1: 0, z1: 0, x2: 50, z2: 0, name: 'Rue Saint-Denis', kind: 1, widthM: 12 },
        { x1: 50, z1: 0, x2: 100, z2: 0, name: 'Rue Saint-Denis', kind: 1, widthM: 12 },
        { x1: 50, z1: 0, x2: 50, z2: 50, name: 'Rue Rachel', kind: 2, widthM: 9 },
      ]);
    }

    it('strongly prefers straight-through same-street continuation over a 90° turn', () => {
      const graph = buildIntersectionGraph();
      const inEdge = graph.edges[0];
      let straightCount = 0;
      let turnCount = 0;

      const samples = 100;
      for (let i = 0; i < samples; i++) {
        const u = (i + 0.5) / samples;
        const choice = graph.chooseNextEdge(inEdge, 1, true, { rng: () => u });
        expect(choice).not.toBeNull();
        if (choice!.dot > 0.9) straightCount++;
        else turnCount++;
      }

      // Weight is 4.0 + 2.0 (same name) = 6.0 for straight vs 1.5 for 90° turn -> 80% straight
      expect(straightCount).toBeGreaterThan(turnCount * 3);
      expect(turnCount).toBeGreaterThan(0);
    });

    it('builds a C1-continuous quadratic Bézier arc for a 90° right turn with exact endpoint matching', () => {
      const graph = buildIntersectionGraph();
      const inEdge = graph.edges[0]; // (0,0) -> (50,0), fwd = (1,0)
      const turnEdge = graph.edges[2]; // (50,0) -> (50,50), fwd = (0,1)
      const sharedNodeId = inEdge.endNode;
      expect(turnEdge.startNode).toBe(sharedNodeId);

      const inLane = computeLaneOffset(inEdge.widthM, 0.95);
      const outLane = computeLaneOffset(turnEdge.widthM, 0.95);
      const turn = graph.buildTurnArc(inEdge, 1, turnEdge, 1, inLane, outLane, sharedNodeId);

      expect(turn.isUTurn).toBe(false);
      expect(turn.dot).toBeCloseTo(0, 5);
      expect(turn.arcLength).toBeGreaterThan(1.0);

      // Start of Bézier arc (u=0) matches exact setback position and tangent on inEdge
      const dIn = computeTurnSetback(inEdge, inLane);
      const expectedStart = graph.samplePosition(inEdge, (inEdge.length - dIn) / inEdge.length, 1, inLane);
      const arcStart = graph.sampleTurn(turn, 0);
      expect(arcStart.x).toBeCloseTo(expectedStart.x, 5);
      expect(arcStart.z).toBeCloseTo(expectedStart.z, 5);
      expect(arcStart.fwdX).toBeCloseTo(1, 3);
      expect(arcStart.fwdZ).toBeCloseTo(0, 3);

      // End of Bézier arc (u=1) matches exact setback position and tangent on turnEdge
      const dOut = computeTurnSetback(turnEdge, outLane);
      const expectedEnd = graph.samplePosition(turnEdge, dOut / turnEdge.length, 1, outLane);
      const arcEnd = graph.sampleTurn(turn, 1);
      expect(arcEnd.x).toBeCloseTo(expectedEnd.x, 5);
      expect(arcEnd.z).toBeCloseTo(expectedEnd.z, 5);
      expect(arcEnd.fwdX).toBeCloseTo(0, 3);
      expect(arcEnd.fwdZ).toBeCloseTo(1, 3);

      // Verify smooth continuity (no jumps, unit-length tangents) across 20 samples
      let prev = arcStart;
      let totalStepDist = 0;
      for (let i = 1; i <= 20; i++) {
        const cur = graph.sampleTurn(turn, i / 20);
        expect(Math.hypot(cur.fwdX, cur.fwdZ)).toBeCloseTo(1, 5);
        const step = Math.hypot(cur.x - prev.x, cur.z - prev.z);
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThan(turn.arcLength * 0.15);
        totalStepDist += step;
        prev = cur;
      }
      expect(totalStepDist).toBeCloseTo(turn.arcLength, 1);
    });

    it('builds a straight collinear transition arc across a straight-through node', () => {
      const graph = buildIntersectionGraph();
      const inEdge = graph.edges[0];
      const straightEdge = graph.edges[1];
      const lane = computeLaneOffset(inEdge.widthM, 0.95);
      const arc = graph.buildTurnArc(inEdge, 1, straightEdge, 1, lane, lane, inEdge.endNode);

      expect(arc.dot).toBeCloseTo(1, 5);
      const mid = graph.sampleTurn(arc, 0.5);
      expect(mid.x).toBeCloseTo(50, 4);
      expect(mid.z).toBeCloseTo(lane, 4);
      expect(mid.fwdX).toBeCloseTo(1, 5);
      expect(mid.fwdZ).toBeCloseTo(0, 5);
    });
  });

  describe('dead-end U-turn', () => {
    it('returns null from chooseNextEdge at a dead end and constructs a smooth reversing Bézier U-turn', () => {
      const graph = RoadGraph.build([
        { x1: 0, z1: 0, x2: 60, z2: 0, name: 'Impasse du Port', kind: 2, widthM: 9 },
      ]);
      const edge = graph.edges[0];
      expect(graph.chooseNextEdge(edge, 1, true)).toBeNull();

      const lane = computeLaneOffset(edge.widthM, 0.95);
      const uturn = graph.buildUTurnArc(edge, 1, lane);

      expect(uturn.isUTurn).toBe(true);
      expect(uturn.dot).toBe(-1);
      expect(uturn.nextEdge).toBe(edge);
      expect(uturn.nextDir).toBe(-1);
      expect(uturn.arcLength).toBeGreaterThan(lane * 2);

      // Starts on outbound right-hand lane (+lane) and finishes on return right-hand lane (-lane)
      const p0 = graph.sampleTurn(uturn, 0);
      const pMid = graph.sampleTurn(uturn, 0.5);
      const p1 = graph.sampleTurn(uturn, 1);

      expect(p0.z).toBeCloseTo(lane, 5);
      expect(p1.z).toBeCloseTo(-lane, 5);
      expect(p0.x).toBeCloseTo(p1.x, 5);
      // Midpoint loops smoothly ahead of the setback rather than teleporting laterally
      expect(pMid.x).toBeGreaterThan(p0.x + 1.0);
      expect(pMid.z).toBeCloseTo(0, 4);
      expect(Math.hypot(pMid.fwdX, pMid.fwdZ)).toBeCloseTo(1, 5);
    });
  });

  describe('lane offsets & road sampling', () => {
    it('clamps right-hand lane offset so wide STM buses and snowplows keep >= 0.15m curb margin', () => {
      // Wide arterial (12m), car (halfW = 0.95) -> 25% of width = 3.0m (curb clearance = 6 - 3 - 0.95 = 2.05m)
      expect(computeLaneOffset(12, 0.95)).toBeCloseTo(3.0, 5);

      // Narrow Montreal street (5.2m), snowplow (halfW = 1.6) -> clamped to halfWidth - halfW - 0.15 = 0.85m
      const plowOff = computeLaneOffset(5.2, 1.6);
      expect(plowOff).toBeCloseTo(0.85, 5);
      expect(plowOff + 1.6).toBeLessThanOrEqual(5.2 * 0.5 - 0.15 + 1e-9);

      // STM bus (halfW = 1.32) on 5.6m street -> clamped to 2.8 - 1.32 - 0.15 = 1.33m
      const busOff = computeLaneOffset(5.6, 1.32);
      expect(busOff).toBeCloseTo(1.33, 5);
      expect(busOff + 1.32).toBeLessThanOrEqual(5.6 * 0.5 - 0.15 + 1e-9);

      // Extremely tight street floors at 0.35m; invalid widths fall back safely to 9m
      expect(computeLaneOffset(2.0, 1.32)).toBe(0.35);
      expect(computeLaneOffset(Number.NaN, 0.95)).toBeCloseTo(2.25, 5);
    });

    it('samples opposite right-hand lanes for dir = +1 vs dir = -1 along an edge', () => {
      const graph = RoadGraph.build([
        { x1: 0, z1: 0, x2: 100, z2: 0, name: 'Boulevard Saint-Laurent', kind: 1, widthM: 10 },
      ]);
      const edge = graph.edges[0];
      const lane = computeLaneOffset(edge.widthM, 0.95);

      const fwdPose = graph.samplePosition(edge, 0.5, 1, lane);
      const revPose = graph.samplePosition(edge, 0.5, -1, lane);

      expect(fwdPose.x).toBeCloseTo(50, 5);
      expect(fwdPose.z).toBeCloseTo(lane, 5);
      expect(revPose.x).toBeCloseTo(50, 5);
      expect(revPose.z).toBeCloseTo(-lane, 5);
      expect(fwdPose.fwdX).toBe(1);
      expect(revPose.fwdX).toBe(-1);
    });
  });

  describe('lookup helpers & deterministic spawn picking', () => {
    function makeMulberry32(seed: number): () => number {
      let a = seed >>> 0;
      return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    it('finds edges by explicit segKey and returns null for unknown keys', () => {
      const graph = RoadGraph.build([
        {
          x1: 0,
          z1: 0,
          x2: 80,
          z2: 0,
          name: 'Rue Sherbrooke Ouest',
          kind: 1,
          widthM: 14,
          segKey: 'sherbrooke-001',
        },
        {
          x1: 80,
          z1: 0,
          x2: 140,
          z2: 0,
          name: 'Rue Sherbrooke Est',
          kind: 1,
          widthM: 14,
        },
      ]);

      const found = graph.findEdgeByKey('sherbrooke-001');
      expect(found).not.toBeNull();
      expect(found!.name).toBe('Rue Sherbrooke Ouest');
      expect(graph.findEdgeByKey('does-not-exist')).toBeNull();
    });

    it('finds the nearest directionally aligned edge and rejects perpendicular or distant queries', () => {
      const graph = RoadGraph.build([
        { x1: 0, z1: 0, x2: 100, z2: 0, name: 'Boulevard Maisonneuve', kind: 1, widthM: 12 },
        { x1: 0, z1: 30, x2: 100, z2: 30, name: 'Rue Sainte-Catherine', kind: 1, widthM: 12 },
      ]);

      // Near Maisonneuve heading East (+X) -> dir = +1
      const fwdMatch = graph.findNearestEdge(40, 2.0, 1, 0, 6.0);
      expect(fwdMatch).not.toBeNull();
      expect(fwdMatch!.edge.name).toBe('Boulevard Maisonneuve');
      expect(fwdMatch!.dir).toBe(1);
      expect(fwdMatch!.t).toBeCloseTo(0.4, 5);

      // Near Sainte-Catherine heading West (-X) -> dir = -1
      const revMatch = graph.findNearestEdge(75, 29.0, -1, 0, 6.0);
      expect(revMatch).not.toBeNull();
      expect(revMatch!.edge.name).toBe('Rue Sainte-Catherine');
      expect(revMatch!.dir).toBe(-1);
      expect(revMatch!.t).toBeCloseTo(0.75, 5);

      // Perpendicular heading rejected (|dot| < 0.5)
      expect(graph.findNearestEdge(40, 1.0, 0, 1, 6.0)).toBeNull();

      // Beyond maxDistM rejected
      expect(graph.findNearestEdge(40, 15.0, 1, 0, 6.0)).toBeNull();
    });

    it('picks deterministic spawns honoring preferArterial, minWidthM, and distance bounds', () => {
      const graph = RoadGraph.build([
        { x1: 20, z1: 0, x2: 80, z2: 0, name: 'Narrow Local', kind: 2, widthM: 6 },
        { x1: 20, z1: 20, x2: 80, z2: 20, name: 'Wide Local', kind: 2, widthM: 11 },
        { x1: 20, z1: 40, x2: 80, z2: 40, name: 'Wide Arterial', kind: 1, widthM: 14 },
        { x1: 300, z1: 0, x2: 360, z2: 0, name: 'Far Arterial', kind: 1, widthM: 16 },
      ]);

      // Empty graph returns null
      expect(RoadGraph.build([]).pickRandomSpawn(0, 0)).toBeNull();

      // Deterministic across identical seeds
      const p1 = graph.pickRandomSpawn(0, 0, 16, 120, { rng: makeMulberry32(1337) });
      const p2 = graph.pickRandomSpawn(0, 0, 16, 120, { rng: makeMulberry32(1337) });
      expect(p1).not.toBeNull();
      expect(p2).toEqual(p1);

      // preferArterial selects kind <= 1 within distance window (never Far Arterial)
      for (let seed = 0; seed < 20; seed++) {
        const pick = graph.pickRandomSpawn(0, 0, 16, 120, {
          preferArterial: true,
          rng: makeMulberry32(seed),
        });
        expect(pick).not.toBeNull();
        expect(pick!.edge.name).toBe('Wide Arterial');
      }

      // minWidthM filters out narrow local streets
      for (let seed = 0; seed < 20; seed++) {
        const pick = graph.pickRandomSpawn(0, 0, 16, 120, {
          minWidthM: 10,
          rng: makeMulberry32(seed + 100),
        });
        expect(pick).not.toBeNull();
        expect(pick!.edge.widthM).toBeGreaterThanOrEqual(10);
        expect(pick!.edge.name).not.toBe('Narrow Local');
      }

      // Out-of-range minDist/maxDist returns null
      expect(graph.pickRandomSpawn(0, 0, 150, 200, { rng: makeMulberry32(1) })).toBeNull();
    });
  });

  describe('STM bus stop detection & dwell behavior', () => {
    it('matches only right-hand same-direction stops 0–30m ahead and respects cooldown', () => {
      const rightStop: BusStopEntry = {
        x: 20,
        z: 6,
        dirX: 1,
        dirZ: 0,
        segId: 'chunk0:0',
        side: 1,
      };
      const leftStop: BusStopEntry = {
        x: 15,
        z: -6,
        dirX: 1,
        dirZ: 0,
        segId: 'chunk0:1',
        side: 1,
      };
      const oppStop: BusStopEntry = {
        x: 18,
        z: 6,
        dirX: -1,
        dirZ: 0,
        segId: 'chunk0:2',
        side: 1,
      };
      const stops = [rightStop, leftStop, oppStop];
      const cooldowns = new Map<string, number>();

      const match = findUpcomingBusStop(0, 2, 1, 0, 5.65, stops, cooldowns, 0);
      expect(match).not.toBeNull();
      expect(match!.stop.segId).toBe('chunk0:0');
      expect(match!.along).toBeCloseTo(20 - 5.65, 4);

      cooldowns.set('chunk0:0', 40);
      expect(findUpcomingBusStop(0, 2, 1, 0, 5.65, stops, cooldowns, 10)).toBeNull();
      expect(findUpcomingBusStop(0, 2, 1, 0, 5.65, stops, cooldowns, 41)?.stop.segId).toBe('chunk0:0');
    });

    it('decelerates an STM bus smoothly to 0 near a right-hand stop and dwells for >= 8s', () => {
      const flatTerrain = {
        getHeight: () => 0,
        getNormal: () => [0, 1, 0] as [number, number, number],
        isReady: () => true,
      } as unknown as TerrainSampler;

      const roads: RoadSegmentIndex[] = [
        { x1: -200, z1: 0, x2: 200, z2: 0, name: 'Rue Sherbrooke', kind: 1, widthM: 12 },
      ];

      const mgr = new CityPropsManager(flatTerrain);
      // Keep rider far from road so rider yielding wedge never interferes
      mgr.syncTraffic(roads, 0, 100);
      const statsInit = mgr.getTrafficStats();
      expect(statsInit.buses).toBeGreaterThanOrEqual(6);

      const agents = mgr.getVehicleColliders() as unknown as Array<{
        kind: string;
        x: number;
        z: number;
        fwdX: number;
        fwdZ: number;
        halfL: number;
        curSpeedMs: number;
      }>;
      const buses = agents.filter((a) => a.kind === 'bus');
      expect(buses.length).toBeGreaterThanOrEqual(6);
      const policeCount = agents.filter((a) => a.kind === 'police').length;
      expect(policeCount).toBeLessThanOrEqual(1);

      // Pick a bus with clear forward runway (far from the ±200m dead ends and not closely tailgating
      // another vehicle) so the test is 100% deterministic across random spawn layouts.
      const bus =
        buses.find((b) => {
          const stopX = b.x + b.fwdX * (b.halfL + 22);
          if (Math.abs(stopX) > 165) return false;
          const blockedAhead = agents.some((other) => {
            if (other === b) return false;
            if (other.fwdX * b.fwdX + other.fwdZ * b.fwdZ < 0.5) return false;
            const along = (other.x - b.x) * b.fwdX + (other.z - b.z) * b.fwdZ;
            return along > 0 && along < b.halfL + other.halfL + 40;
          });
          return !blockedAhead;
        }) ??
        buses.find((b) => Math.abs(b.x + b.fwdX * (b.halfL + 22)) <= 165) ??
        buses[0];
      expect(bus).toBeDefined();

      // Place a right-hand bus stop 22m ahead of the bus's nose matching its travel direction
      const rightX = -bus.fwdZ;
      const rightZ = bus.fwdX;
      const stop: BusStopEntry = {
        x: bus.x + bus.fwdX * (bus.halfL + 22) + rightX * 5.45,
        z: bus.z + bus.fwdZ * (bus.halfL + 22) + rightZ * 5.45,
        dirX: bus.fwdX,
        dirZ: bus.fwdZ,
        segId: 'test:stop-1',
        side: 1,
      };
      mgr.setBusStops([stop]);

      // Step simulation at 20 Hz up to 15s until the bus reaches speed 0 and starts dwelling
      const dt = 0.05;
      let stoppedAtSec = -1;
      for (let step = 0; step < 300; step++) {
        mgr.stepTraffic(dt, 0, 100);
        if (mgr.getTrafficStats().dwelling > 0 && bus.curSpeedMs === 0) {
          stoppedAtSec = (step + 1) * dt;
          break;
        }
      }
      expect(stoppedAtSec).toBeGreaterThan(0);

      // Verify bus remains dwelling at speed 0 for at least 7.9s (dwell target is 8–20s)
      let dwellObservedSec = 0;
      for (let step = 0; step < 500; step++) {
        mgr.stepTraffic(dt, 0, 100);
        if (mgr.getTrafficStats().dwelling > 0) {
          expect(bus.curSpeedMs).toBe(0);
          dwellObservedSec += dt;
        } else if (dwellObservedSec > 0) {
          break;
        }
      }
      expect(dwellObservedSec).toBeGreaterThanOrEqual(7.9);
      mgr.dispose();
    });
  });

  describe('RoadNavigator Auto-Ride recovery, arrival braking & water-safe approach', () => {
    const flatNavTerrain = { getHeight: () => 12 };
    const cornerRoads: RoadSegmentLike[] = [
      { x1: 0, z1: 0, x2: 120, z2: 0, name: 'Rue Sainte-Catherine', kind: 2, widthM: 10 },
      { x1: 120, z1: 0, x2: 120, z2: 120, name: 'Rue Peel', kind: 2, widthM: 10 },
    ];

    it('triggers a brief reverse-steer maneuver and replans on wallLocked or stuck > 1.5s', () => {
      const nav = new RoadNavigator();
      const plan = nav.planRoute(
        cornerRoads,
        10,
        2,
        Math.PI / 2,
        118,
        105,
        'Square Dorchester',
        flatNavTerrain,
      );
      expect(plan.status).toBe('ready');

      // 1) wallLocked passed via step options triggers immediate reverse-steer maneuver (brake:true + non-zero steer)
      const firstRec = nav.step(
        0.05,
        { x: 115, z: 3, headingRad: Math.PI / 2, speedMs: 0 },
        [],
        null,
        { wallLocked: true },
      );
      expect(firstRec.brake).toBe(true);
      expect(firstRec.accel).toBe(false);
      expect(Math.abs(firstRec.steer)).toBeGreaterThan(0.5);
      expect(firstRec.arrived).toBe(false);

      // Holds reverse-steer maneuver through ~0.75s, then replans and resumes forward driving
      for (let i = 0; i < 14; i++) {
        const r = nav.step(
          0.05,
          { x: 113 - i * 0.05, z: 2.5, headingRad: Math.PI / 2 + 0.15, speedMs: 0 },
          [],
          null,
        );
        expect(r.brake).toBe(true);
        expect(r.accel).toBe(false);
      }

      // After recovery completes + replans, navigator resumes accelerating along the replanned route
      const afterReplan = nav.step(
        0.05,
        { x: 112, z: 2.5, headingRad: Math.PI / 2, speedMs: 0.5 },
        [],
        null,
      );
      expect(afterReplan.accel).toBe(true);
      expect(afterReplan.brake).toBe(false);
      expect(nav.isActive).toBe(true);

      // 2) Integrated RidePhysics + RoadNavigator wall-lock test: backs clear of corner wall & resumes moving
      const cornerWall: BuildingCollider = {
        minX: 110,
        maxX: 120,
        minZ: 5,
        maxZ: 15,
        flat: [110, 5, 120, 5, 120, 15, 110, 15],
      };
      const ride = new RidePhysics({ x: 114, z: 2.8, headingDeg: 180 });
      // Drive head-on into cornerWall north face at z = 5 until wallLocked
      let locked = false;
      for (let i = 0; i < 40; i++) {
        const s = ride.step({ dt: 0.05, grade: 0, accel: true, buildings: [cornerWall] });
        if (s.wallLocked) {
          locked = true;
          break;
        }
      }
      expect(locked).toBe(true);
      const lockedZ = ride.getState().z;

      // Let RoadNavigator + RidePhysics run recovery together (passing wallLocked via state)
      let prevWallLocked = true;
      for (let i = 0; i < 20; i++) {
        const st = ride.getState();
        const navCmd = nav.step(
          0.05,
          { ...st, wallLocked: prevWallLocked },
          [],
          null,
          { wallLocked: prevWallLocked },
        );
        const stepRes = ride.step({
          dt: 0.05,
          grade: 0,
          accel: navCmd.accel,
          brake: navCmd.brake,
          manualSteer: -navCmd.steer,
          buildings: [cornerWall],
        });
        prevWallLocked = stepRes.wallLocked;
      }
      // Rider backed north (-Z) away from the wall at z=5 and is no longer wall-locked
      expect(ride.getState().z).toBeLessThan(lockedZ - 0.3);
      expect(prevWallLocked).toBe(false);

      // 3) Stationary stall > 1.5s (without wallLocked, not at red light) also triggers reverse-steer recovery
      const stuckNav = new RoadNavigator();
      stuckNav.planRoute(cornerRoads, 10, 2, Math.PI / 2, 118, 105, 'Stuck Test', flatNavTerrain);
      let triggeredRecovery = false;
      for (let i = 0; i < 36; i++) {
        const r = stuckNav.step(0.05, { x: 40, z: 2, headingRad: Math.PI / 2, speedMs: 0 }, []);
        if (r.brake && !r.accel && Math.abs(r.steer) > 0.5) {
          triggeredRecovery = true;
          break;
        }
      }
      expect(triggeredRecovery).toBe(true);

      // Red-light pause never falsely triggers stuck reverse-steer recovery
      const sigNav = new RoadNavigator();
      sigNav.planRoute(cornerRoads, 10, 2, Math.PI / 2, 118, 105, 'Signal Test', flatNavTerrain);
      for (let i = 0; i < 50; i++) {
        const r = sigNav.step(
          0.05,
          { x: 40, z: 2, headingRad: Math.PI / 2, speedMs: 0 },
          [],
          () => true,
        );
        expect(r.accel).toBe(false);
        expect(r.brake).toBe(false);
      }

      nav.dispose();
      stuckNav.dispose();
      sigNav.dispose();
    });

    it('holds brake:true on arrival until speedMs drops below 0.3 m/s', () => {
      const nav = new RoadNavigator();
      const roads: RoadSegmentLike[] = [
        { x1: 0, z1: 0, x2: 100, z2: 0, name: 'Rue Saint-Paul', kind: 2, widthM: 10 },
      ];
      const plan = nav.planRoute(roads, 0, 2, Math.PI / 2, 95, 2, 'Old Montreal', flatNavTerrain);
      expect(plan.status).toBe('ready');

      // Advance close to destination while moving at 4.2 m/s -> holds brake, stays active, not yet arrived
      const ride = new RidePhysics({ x: 92, z: 2, headingDeg: 90, isCruising: true });
      // Prime routeIdx near destination first
      for (let x = 20; x <= 90; x += 10) {
        nav.step(0.05, { x, z: 2, headingRad: Math.PI / 2, speedMs: 4.5 }, []);
      }

      let brakingFrames = 0;
      let arrivedFrame = -1;
      for (let i = 0; i < 40; i++) {
        const st = ride.getState();
        const cmd = nav.step(0.05, st, []);
        if (cmd.brake && !cmd.arrived) {
          brakingFrames++;
          expect(cmd.accel).toBe(false);
          expect(nav.isActive).toBe(true);
          expect(st.speedMs).toBeGreaterThanOrEqual(0.3);
        }
        ride.step({
          dt: 0.05,
          grade: 0,
          accel: cmd.accel,
          brake: cmd.brake,
          manualSteer: -cmd.steer,
        });
        if (cmd.arrived) {
          arrivedFrame = i;
          expect(cmd.brake).toBe(true);
          expect(st.speedMs).toBeLessThan(0.3);
          expect(nav.isActive).toBe(false);
          break;
        }
      }

      expect(brakingFrames).toBeGreaterThanOrEqual(5);
      expect(arrivedFrame).toBeGreaterThan(0);
      expect(ride.getState().speedMs).toBeLessThan(0.3);
      nav.dispose();
    });

    it('guards approach teleports away from water and stops repeated approach-needed tour skip loops', () => {
      const nav = new RoadNavigator();
      // Target at (0, 0) on dry land; rider coming from East (1500, 0) across St. Lawrence water (x > 30)
      const riverWater = (x: number, _z: number) => x > 30;
      const plan = nav.planRoute(
        [],
        1500,
        0,
        -Math.PI / 2,
        0,
        0,
        'Old Port',
        { getHeight: () => 12, isWater: riverWater },
      );
      expect(plan.status).toBe('approach-needed');
      if (plan.status === 'approach-needed') {
        expect(riverWater(plan.approachX, plan.approachZ)).toBe(false);
        expect(Number.isFinite(plan.approachHeadingDeg)).toBe(true);
      }

      // Explicit isWater option overrides and guards Lachine Canal strip (|z| < 40)
      const canalWater = (_x: number, z: number) => Math.abs(z) < 40;
      const planCanal = nav.planRoute(
        [],
        1200,
        0,
        -Math.PI / 2,
        0,
        0,
        'Lachine Canal',
        flatNavTerrain,
        { isWater: canalWater },
      );
      expect(planCanal.status).toBe('approach-needed');
      if (planCanal.status === 'approach-needed') {
        expect(canalWater(planCanal.approachX, planCanal.approachZ)).toBe(false);
      }

      // Auto-Ride tour stops cleanly instead of looping infinitely when every stop returns approach-needed
      const fakeSpots: NeighborhoodSpot[] = [
        {
          id: 'mount-royal',
          nameEn: 'Mount Royal',
          nameFr: 'Mont-Royal',
          shortEn: 'Mount Royal',
          shortFr: 'Mont-Royal',
          x: -1200,
          z: -200,
          headingDeg: 0,
        },
        {
          id: 'desjardins',
          nameEn: 'Desjardins',
          nameFr: 'Desjardins',
          shortEn: 'Desjardins',
          shortFr: 'Desjardins',
          x: 400,
          z: -200,
          headingDeg: 0,
        },
        {
          id: 'mcgill',
          nameEn: 'McGill',
          nameFr: 'McGill',
          shortEn: 'McGill',
          shortFr: 'McGill',
          x: -600,
          z: 100,
          headingDeg: 0,
        },
        {
          id: 'plateau',
          nameEn: 'Plateau',
          nameFr: 'Plateau',
          shortEn: 'Plateau',
          shortFr: 'Plateau',
          x: 200,
          z: -2200,
          headingDeg: 0,
        },
      ];

      const startRes = nav.startAutoTour(fakeSpots, [], 0, 0, 0, flatNavTerrain);
      expect(startRes?.status).toBe('approach-needed');

      let approachCount = 1;
      let terminated = false;
      for (let i = 0; i < 10; i++) {
        const next = nav.advanceTour([], 0, 0, 0, flatNavTerrain);
        if (next === null) {
          terminated = true;
          break;
        }
        if (next.status === 'approach-needed') approachCount++;
      }

      expect(terminated).toBe(true);
      expect(approachCount).toBeLessThanOrEqual(3);
      expect(nav.isTourActive).toBe(false);
      nav.dispose();
    });
  });
});
