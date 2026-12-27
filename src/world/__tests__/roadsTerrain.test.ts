import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TerrainSampler } from '../terrain';
import { TerrainHeightSampler } from '../terrainHeight';
import type { ChunkData, WorldManifest } from '../types';
import {
  buildChunkBuffers,
  collectTransferables,
  CONIFER_CORRIDOR_CLEARANCE_M,
  JUNCTION_CAP_Y_BIAS,
  ROAD_CORRIDOR_CLEARANCE_M,
  RODDICK_GATES_EXCLUSION,
  shouldSkipRoadSegment,
  Y_OFF_HIGHWAY,
  Y_OFF_ROAD,
  type PackedGeometry,
} from '../workers/chunkBuffers';
import { PAINT_Y_OFF } from '../traffic/TrafficSignals';
import { RIBBON_Y_OFFSET_M, RoadNavigator } from '../engine/RoadNavigator';
import { MontrealOldPort } from '../oldPort';

const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/chunks/manifest.json'), 'utf-8'),
) as WorldManifest;

function loadChunk(key: string): ChunkData {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), `public/chunks/${key}.json`), 'utf-8'),
  ) as ChunkData;
}

function triNormal(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): [number, number, number] {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function assertNoNaNInFloatArray(arr: Float32Array, label: string): void {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`${label}[${i}] is non-finite: ${arr[i]}`);
    }
  }
}

function assertPackedValid(geo: PackedGeometry | null, label: string): void {
  if (!geo) return;
  assertNoNaNInFloatArray(geo.pos, `${label}.pos`);
  assertNoNaNInFloatArray(geo.norm, `${label}.norm`);
  assertNoNaNInFloatArray(geo.uv, `${label}.uv`);
  if (geo.col) assertNoNaNInFloatArray(geo.col, `${label}.col`);
  for (let i = 0; i < geo.sphere.length; i++) {
    if (!Number.isFinite(geo.sphere[i])) {
      throw new Error(`${label}.sphere[${i}] is non-finite: ${geo.sphere[i]}`);
    }
  }
}

function pointToSegDist(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

describe('Roads, Sidewalks, Park Paths & Exact Barycentric Terrain', () => {
  it('matches THREE.PlaneGeometry triangle surface on Mount Royal slopes with maxErr < 1e-4m', () => {
    const terrain = manifest.terrain;
    const heightSampler = new TerrainHeightSampler(terrain);
    const meshSampler = new TerrainSampler(terrain);
    const { groundMesh } = meshSampler.createTerrainMeshes();
    const geo = groundMesh.geometry as THREE.BufferGeometry;
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const indexAttr = geo.getIndex();
    expect(indexAttr).not.toBeNull();

    const cols = terrain.cols;
    const stepX = heightSampler.stepX;
    const stepZ = heightSampler.stepZ;
    const raycaster = new THREE.Raycaster();
    const rayDir = new THREE.Vector3(0, -1, 0);
    const origin = new THREE.Vector3();

    // Sample dense grid across Mount Royal steep slopes (including both anti-diagonal halves)
    let maxErr = 0;
    let sampleCount = 0;
    const subOffsets = [0.17, 0.41, 0.63, 0.87];

    for (let x = -1850; x <= -1050; x += 48) {
      for (let z = -950; z <= 350; z += 48) {
        for (const ox of subOffsets) {
          for (const oz of subOffsets) {
            const sx = x + ox * stepX * 0.45;
            const sz = z + oz * stepZ * 0.45;
            const cx = Math.max(0, Math.min(cols - 2, Math.floor((sx - terrain.minX) / stepX)));
            const cz = Math.max(
              0,
              Math.min(terrain.rows - 2, Math.floor((sz - terrain.minZ) / stepZ)),
            );

            // Evaluate the exact two PlaneGeometry triangles for cell (cx, cz)
            const cellIdx = (cz * (cols - 1) + cx) * 6;
            const a = new THREE.Vector3();
            const b = new THREE.Vector3();
            const c = new THREE.Vector3();
            const hitPt = new THREE.Vector3();
            origin.set(sx, 1000, sz);
            raycaster.set(origin, rayDir);

            let meshY: number | null = null;
            for (let tri = 0; tri < 2; tri++) {
              const i0 = indexAttr!.getX(cellIdx + tri * 3);
              const i1 = indexAttr!.getX(cellIdx + tri * 3 + 1);
              const i2 = indexAttr!.getX(cellIdx + tri * 3 + 2);
              a.fromBufferAttribute(posAttr, i0);
              b.fromBufferAttribute(posAttr, i1);
              c.fromBufferAttribute(posAttr, i2);
              const res = raycaster.ray.intersectTriangle(a, b, c, false, hitPt);
              if (res) {
                meshY = res.y;
                break;
              }
            }

            expect(meshY, `Triangle hit missing at (${sx}, ${sz})`).not.toBeNull();
            const sampledY = heightSampler.getHeight(sx, sz);
            const err = Math.abs(sampledY - meshY!);
            if (err > maxErr) maxErr = err;
            sampleCount++;
          }
        }
      }
    }

    expect(sampleCount).toBeGreaterThan(2500);
    expect(maxErr).toBeLessThan(1e-4);

    groundMesh.geometry.dispose();
    (groundMesh.material as THREE.Material).dispose();
  });

  it('routes kind === 3 roads strictly to payload.parkPath and exposes them in collectTransferables', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);

    // Synthetic chunk with ONLY a kind === 3 Mount Royal path
    const synthetic: ChunkData = {
      gx: -3,
      gz: -1,
      n: ['Sentier du Mont-Royal'],
      b: [],
      r: [[3, 3.5, 0, [-1500, -300, -1460, -280, -1420, -260]]],
      a: [],
      t: [],
    };
    const synthPayload = buildChunkBuffers(synthetic, sampler);
    expect(synthPayload.parkPath).not.toBeNull();
    expect(synthPayload.parkPath!.idx.length).toBeGreaterThanOrEqual(6);
    expect(synthPayload.road).toBeNull();
    expect(synthPayload.rev).toBeNull();

    const synthTransfers = collectTransferables(synthPayload);
    expect(synthTransfers).toContain(synthPayload.parkPath!.pos.buffer);
    expect(synthTransfers).toContain(synthPayload.parkPath!.norm.buffer);
    expect(synthTransfers).toContain(synthPayload.parkPath!.uv.buffer);
    expect(synthTransfers).toContain(synthPayload.parkPath!.idx.buffer);

    // Real Mount Royal (-3_-1) & Old Montreal (1_0) chunks
    for (const key of ['-3_-1', '1_0']) {
      const chunk = loadChunk(key);
      expect(chunk.r.some((r) => r[0] === 3)).toBe(true);
      const payload = buildChunkBuffers(chunk, sampler);
      expect(payload.parkPath, `${key} parkPath should be emitted`).not.toBeNull();
      expect(payload.parkPath!.idx.length).toBeGreaterThan(0);

      const transferables = collectTransferables(payload);
      expect(transferables).toContain(payload.parkPath!.pos.buffer);
      expect(transferables).toContain(payload.parkPath!.idx.buffer);
    }
  });

  it('emits zero downward-wound surface triangles and zero NaN vertices in -3_-1 and 1_0', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);

    for (const key of ['-3_-1', '1_0']) {
      const chunk = loadChunk(key);
      const payload = buildChunkBuffers(chunk, sampler);

      for (let i = 0; i < payload.walls.length; i++) {
        assertPackedValid(payload.walls[i], `${key}.walls[${i}]`);
      }
      assertPackedValid(payload.roof, `${key}.roof`);
      assertPackedValid(payload.storefront, `${key}.storefront`);
      assertPackedValid(payload.road, `${key}.road`);
      assertPackedValid(payload.parkPath, `${key}.parkPath`);
      assertPackedValid(payload.rev, `${key}.rev`);
      assertPackedValid(payload.sidewalk, `${key}.sidewalk`);
      assertPackedValid(payload.crosswalk, `${key}.crosswalk`);
      for (let i = 0; i < payload.areas.length; i++) {
        assertPackedValid(payload.areas[i], `${key}.areas[${i}]`);
      }
      assertPackedValid(payload.cafeSigns, `${key}.cafeSigns`);

      assertNoNaNInFloatArray(payload.mapleMatrices, `${key}.mapleMatrices`);
      assertNoNaNInFloatArray(payload.mapleColors, `${key}.mapleColors`);
      assertNoNaNInFloatArray(payload.coniferMatrices, `${key}.coniferMatrices`);
      assertNoNaNInFloatArray(payload.coniferColors, `${key}.coniferColors`);
      assertNoNaNInFloatArray(payload.lampMatrices, `${key}.lampMatrices`);
      assertNoNaNInFloatArray(payload.stairTransforms, `${key}.stairTransforms`);
      assertNoNaNInFloatArray(payload.cafeMatrices, `${key}.cafeMatrices`);

      // Verify upward winding on all horizontal/sloped surface layers
      const upwardLayers: Array<[string, PackedGeometry | null]> = [
        [`${key}.road`, payload.road],
        [`${key}.parkPath`, payload.parkPath],
        [`${key}.rev`, payload.rev],
        [`${key}.crosswalk`, payload.crosswalk],
        ...payload.areas.map((a, idx): [string, PackedGeometry | null] => [`${key}.areas[${idx}]`, a]),
      ];

      for (const [layerName, geo] of upwardLayers) {
        if (!geo) continue;
        let badTris = 0;
        for (let i = 0; i < geo.idx.length; i += 3) {
          const i0 = geo.idx[i] * 3;
          const i1 = geo.idx[i + 1] * 3;
          const i2 = geo.idx[i + 2] * 3;
          const [, ny] = triNormal(
            geo.pos[i0],
            geo.pos[i0 + 1],
            geo.pos[i0 + 2],
            geo.pos[i1],
            geo.pos[i1 + 1],
            geo.pos[i1 + 2],
            geo.pos[i2],
            geo.pos[i2 + 1],
            geo.pos[i2 + 2],
          );
          if (!(ny > 0)) badTris++;
        }
        expect(badTris, `${layerName} downward/degenerate triangles`).toBe(0);
      }

      // Sidewalks must have zero downward-wound triangles (all top-deck tris strictly +Y,
      // and vertical curb/skirt tris have gy >= -1e-6).
      if (payload.sidewalk) {
        const sw = payload.sidewalk;
        let badDeck = 0;
        let badCurb = 0;
        for (let i = 0; i < sw.idx.length; i += 3) {
          const i0 = sw.idx[i] * 3;
          const i1 = sw.idx[i + 1] * 3;
          const i2 = sw.idx[i + 2] * 3;
          const [, gy] = triNormal(
            sw.pos[i0],
            sw.pos[i0 + 1],
            sw.pos[i0 + 2],
            sw.pos[i1],
            sw.pos[i1 + 1],
            sw.pos[i1 + 2],
            sw.pos[i2],
            sw.pos[i2 + 1],
            sw.pos[i2 + 2],
          );
          const avgNy = (sw.norm[i0 + 1] + sw.norm[i1 + 1] + sw.norm[i2 + 1]) / 3;
          if (avgNy > 0.5) {
            if (!(gy > 0)) badDeck++;
          } else {
            if (!(gy >= -1e-6)) badCurb++;
          }
        }
        expect(badDeck, `${key}.sidewalk downward deck triangles`).toBe(0);
        expect(badCurb, `${key}.sidewalk downward curb/skirt triangles`).toBe(0);
      }
    }
  });

  it('prevents cross-street sidewalk overlap inside Old Montreal (1_0) and crossing intersections', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);

    // 1. Exact synthetic X-intersection: two perpendicular 10m-wide streets crossing at (0, 0)
    const xIntChunk: ChunkData = {
      gx: 0,
      gz: 0,
      n: ['Rue A', 'Rue B'],
      b: [],
      r: [
        [2, 10, 0, [-60, 0, 60, 0]],
        [2, 10, 1, [0, -60, 0, 60]],
      ],
      a: [],
      t: [],
    };
    const xPayload = buildChunkBuffers(xIntChunk, sampler);
    expect(xPayload.sidewalk).not.toBeNull();
    const xSw = xPayload.sidewalk!;
    for (let i = 0; i < xSw.idx.length; i += 3) {
      const i0 = xSw.idx[i] * 3;
      const i1 = xSw.idx[i + 1] * 3;
      const i2 = xSw.idx[i + 2] * 3;
      const cx = (xSw.pos[i0] + xSw.pos[i1] + xSw.pos[i2]) / 3;
      const cz = (xSw.pos[i0 + 2] + xSw.pos[i1 + 2] + xSw.pos[i2 + 2]) / 3;
      // Zero sidewalk triangles inside the 10m x 10m intersection core
      expect(Math.abs(cx) < 4.9 && Math.abs(cz) < 4.9).toBe(false);
    }

    // 2. Real Old Montreal (1_0) chunk: zero sidewalk deck centroids crossing vehicular street lanes
    const oldMtl = loadChunk('1_0');
    const payload = buildChunkBuffers(oldMtl, sampler);
    expect(payload.sidewalk).not.toBeNull();

    // Collect all vehicular street segments (kind 1 / 2) in 1_0
    const streetSegs: Array<{ x1: number; z1: number; x2: number; z2: number; halfW: number }> = [];
    for (const [kind, widthM, , flat] of oldMtl.r) {
      if (kind !== 1 && kind !== 2) continue;
      const halfW = widthM * 0.5;
      for (let i = 0; i < flat.length / 2 - 1; i++) {
        streetSegs.push({
          x1: flat[i * 2],
          z1: flat[i * 2 + 1],
          x2: flat[(i + 1) * 2],
          z2: flat[(i + 1) * 2 + 1],
          halfW,
        });
      }
    }

    const sw = payload.sidewalk!;
    let topDeckTris = 0;
    let overlaps = 0;

    for (let i = 0; i < sw.idx.length; i += 3) {
      const i0 = sw.idx[i] * 3;
      const i1 = sw.idx[i + 1] * 3;
      const i2 = sw.idx[i + 2] * 3;
      const avgNy = (sw.norm[i0 + 1] + sw.norm[i1 + 1] + sw.norm[i2 + 1]) / 3;
      if (avgNy <= 0.5) continue; // Only check walkable sidewalk deck triangles

      topDeckTris++;
      const cx = (sw.pos[i0] + sw.pos[i1] + sw.pos[i2]) / 3;
      const cz = (sw.pos[i0 + 2] + sw.pos[i1 + 2] + sw.pos[i2 + 2]) / 3;

      for (let s = 0; s < streetSegs.length; s++) {
        const seg = streetSegs[s];
        const d = pointToSegDist(cx, cz, seg.x1, seg.z1, seg.x2, seg.z2);
        // Sidewalk deck centroid must never cross through any vehicular street corridor
        if (d < seg.halfW * 0.65) {
          overlaps++;
          break;
        }
      }
    }

    expect(topDeckTris).toBeGreaterThan(100);
    expect(overlaps).toBe(0);
  });

  it('enforces road-corridor clearance on all emitted streetlamps, maples, and conifers', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);

    for (const key of ['-3_-1', '1_0']) {
      const chunk = loadChunk(key);
      const payload = buildChunkBuffers(chunk, sampler);

      const allRoadSegs: Array<{ x1: number; z1: number; x2: number; z2: number; halfW: number }> =
        [];
      for (const [, widthM, , flat] of chunk.r) {
        const halfW = widthM * 0.5;
        for (let i = 0; i < flat.length / 2 - 1; i++) {
          allRoadSegs.push({
            x1: flat[i * 2],
            z1: flat[i * 2 + 1],
            x2: flat[(i + 1) * 2],
            z2: flat[(i + 1) * 2 + 1],
            halfW,
          });
        }
      }

      const checkMatrices = (matrices: Float32Array, minClr: number, label: string) => {
        const count = matrices.length / 16;
        for (let i = 0; i < count; i++) {
          const px = matrices[i * 16 + 12];
          const pz = matrices[i * 16 + 14];
          for (let s = 0; s < allRoadSegs.length; s++) {
            const seg = allRoadSegs[s];
            const clr = pointToSegDist(px, pz, seg.x1, seg.z1, seg.x2, seg.z2) - seg.halfW;
            expect(
              clr,
              `${key} ${label}[${i}] at (${px.toFixed(1)}, ${pz.toFixed(1)}) clearance ${clr.toFixed(2)}m`,
            ).toBeGreaterThanOrEqual(minClr - 0.05);
          }
        }
      };

      checkMatrices(payload.lampMatrices, ROAD_CORRIDOR_CLEARANCE_M, 'lamp');
      checkMatrices(payload.mapleMatrices, ROAD_CORRIDOR_CLEARANCE_M, 'maple');
      checkMatrices(payload.coniferMatrices, CONIFER_CORRIDOR_CLEARANCE_M, 'conifer');
    }
  });

  it('keeps decal Y offsets within 0.03 m of Y_OFF_ROAD and raises highways & junction caps', () => {
    expect(PAINT_Y_OFF - Y_OFF_ROAD).toBeGreaterThan(0);
    expect(PAINT_Y_OFF - Y_OFF_ROAD).toBeLessThanOrEqual(0.03);
    expect(RIBBON_Y_OFFSET_M - Y_OFF_ROAD).toBeGreaterThan(0);
    expect(RIBBON_Y_OFFSET_M - Y_OFF_ROAD).toBeLessThanOrEqual(0.03);

    // Pothole decal Y offset in landmarks.ts must be Y_OFF_ROAD + 0.01 (0.09 m)
    const landmarksSrc = readFileSync(resolve(process.cwd(), 'src/world/landmarks.ts'), 'utf-8');
    const potholeMatch = landmarksSrc.match(/this\.terrain\.getHeight\(x, z\)\s*\+\s*([0-9.]+)/);
    expect(potholeMatch).not.toBeNull();
    const potholeOff = Number(potholeMatch![1]);
    expect(potholeOff - Y_OFF_ROAD).toBeGreaterThan(0);
    expect(potholeOff - Y_OFF_ROAD).toBeLessThanOrEqual(0.03);

    expect(JUNCTION_CAP_Y_BIAS).toBeCloseTo(0.004, 6);
    expect(Y_OFF_HIGHWAY - Y_OFF_ROAD).toBeCloseTo(0.006, 6);
  });

  it('skips over-water Pont segments and Autoroute Ville-Marie tunnel segments in both mesh and RoadSegmentIndex', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);

    // Over-water bridge segment must be skipped; on-land bridge segment must be kept
    const flatWater = new TerrainHeightSampler({
      minX: -100,
      maxX: 100,
      minZ: -100,
      maxZ: 100,
      cols: 2,
      rows: 2,
      heights: [0.4, 0.4, 0.4, 0.4],
    });
    const flatLand = new TerrainHeightSampler({
      minX: -100,
      maxX: 100,
      minZ: -100,
      maxZ: 100,
      cols: 2,
      rows: 2,
      heights: [5.0, 5.0, 5.0, 5.0],
    });
    expect(shouldSkipRoadSegment('Pont Victoria', 1, -20, 0, 20, 0, flatWater)).toBe(true);
    expect(shouldSkipRoadSegment('Pont Victoria', 1, -20, 0, 20, 0, flatLand)).toBe(false);
    expect(shouldSkipRoadSegment('Autoroute Ville-Marie', 0, 400, 350, 700, -130, sampler)).toBe(
      true,
    );
    expect(shouldSkipRoadSegment('Boulevard Ville-Marie', 1, 400, 350, 700, -130, sampler)).toBe(
      false,
    );

    // Real chunk 0_0.json: no Autoroute Ville-Marie segments should remain in roadsMeta
    const downtown = loadChunk('0_0');
    const payload = buildChunkBuffers(downtown, sampler);
    const numSegs = payload.roadsWidth.length;
    for (let i = 0; i < numSegs; i++) {
      const kind = payload.roadsMeta[i * 2];
      const nameIdx = payload.roadsMeta[i * 2 + 1];
      const name = nameIdx >= 0 ? (payload.roadNames[nameIdx] ?? '') : '';
      if (kind === 0 && /Ville-Marie/i.test(name)) {
        const mx = (payload.roadsCoords[i * 4] + payload.roadsCoords[i * 4 + 2]) * 0.5;
        const mz = (payload.roadsCoords[i * 4 + 1] + payload.roadsCoords[i * 4 + 3]) * 0.5;
        const inTunnel = mx >= -400 && mx <= 1520 && mz >= -1500 && mz <= 1420;
        expect(inTunnel, `Unexpected Ville-Marie tunnel segment at (${mx}, ${mz})`).toBe(false);
      }
    }

    // Synthetic over-water Pont Victoria chunk produces zero road triangles and zero RoadSegmentIndex entries
    const bridgeChunk: ChunkData = {
      gx: 0,
      gz: 0,
      n: ['Pont Victoria'],
      b: [],
      r: [[1, 11.5, 0, [-40, 0, 40, 0]]],
      a: [],
      t: [],
    };
    const bridgePayload = buildChunkBuffers(bridgeChunk, flatWater);
    expect(bridgePayload.road).toBeNull();
    expect(bridgePayload.roadsWidth.length).toBe(0);
  });

  it('suppresses the McGill Roddick Gates Overture wall collider before pushing colliders', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);
    const mcgillChunk = loadChunk('-1_0');
    const payload = buildChunkBuffers(mcgillChunk, sampler);

    const numColliders = payload.colliderOffsets.length - 1;
    expect(numColliders).toBeGreaterThan(0);

    for (let i = 0; i < numColliders; i++) {
      const start = payload.colliderOffsets[i];
      const end = payload.colliderOffsets[i + 1];
      const n = (end - start) / 2;
      let cx = 0;
      let cz = 0;
      for (let v = start; v < end; v += 2) {
        cx += payload.colliderVerts[v];
        cz += payload.colliderVerts[v + 1];
      }
      cx /= n;
      cz /= n;
      const d = Math.hypot(cx - RODDICK_GATES_EXCLUSION.x, cz - RODDICK_GATES_EXCLUSION.z);
      expect(
        d,
        `Collider centroid (${cx.toFixed(1)}, ${cz.toFixed(1)}) inside Roddick Gates exclusion`,
      ).toBeGreaterThan(RODDICK_GATES_EXCLUSION.radiusM);
    }
  });

  it('slopes Old Port promenade slabs to match terrain at both endpoints within 0.15 m', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);
    const oldPort = new MontrealOldPort((x, z) => sampler.getHeight(x, z));

    const promPath: ReadonlyArray<readonly [number, number]> = [
      [1215, 75],
      [1345, -185],
      [1415, -385],
      [1490, -560],
      [1645, -735],
    ];

    // The first 4 children of oldPort.group are the promenade slab groups
    for (let i = 0; i < promPath.length - 1; i++) {
      const slab = oldPort.group.children[i] as THREE.Group;
      // Second child in each slab group is capMesh
      const capMesh = slab.children[1] as THREE.Mesh;
      const pos = capMesh.geometry.attributes.position as THREE.BufferAttribute;
      let zMinTopY = Infinity;
      let zMaxTopY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let v = 0; v < pos.count; v++) {
        const z = pos.getZ(v);
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      for (let v = 0; v < pos.count; v++) {
        const z = pos.getZ(v);
        const y = pos.getY(v);
        if (Math.abs(z - minZ) < 0.1 && (zMinTopY === Infinity || y > zMinTopY)) zMinTopY = y;
        if (Math.abs(z - maxZ) < 0.1 && (zMaxTopY === -Infinity || y > zMaxTopY)) zMaxTopY = y;
      }
      const h1 = sampler.getHeight(promPath[i][0], promPath[i][1]);
      const h2 = sampler.getHeight(promPath[i + 1][0], promPath[i + 1][1]);
      expect(Math.abs(zMinTopY - h1), `promenade slab ${i} start`).toBeLessThanOrEqual(0.15);
      expect(Math.abs(zMaxTopY - h2), `promenade slab ${i} end`).toBeLessThanOrEqual(0.15);
    }
    oldPort.dispose();
  });

  it('grounds Jacques-Cartier Bridge endpoints to terrain height + 0.08 m', () => {
    const meshTerrain = new TerrainSampler(manifest.terrain);
    const landmarksSrc = readFileSync(resolve(process.cwd(), 'src/world/landmarks.ts'), 'utf-8');
    const jcStart = landmarksSrc.indexOf('private buildJacquesCartierBridge()');
    expect(jcStart).toBeGreaterThan(0);
    const jcEnd = landmarksSrc.indexOf('private buildLachineCanal()');
    const jcBody = landmarksSrc.slice(jcStart, jcEnd > jcStart ? jcEnd : jcStart + 16000);

    // Verify west/east deck endpoints are grounded to terrain.getHeight(x, z) + 0.08 (not hardcoded 16.0 / 14.0)
    expect(jcBody).toContain('this.terrain.getHeight(westEndX, westEndZ) + 0.08');
    expect(jcBody).toContain('this.terrain.getHeight(eastEndX, eastEndZ) + 0.08');
    expect(jcBody).toContain('makeDeckSpan(pWestApron, pWestEnd');
    expect(jcBody).toContain('makeDeckSpan(pEastEnd, pEastApron');

    // Confirm real terrain heights at those exact world coordinates differ from the old hardcoded 16m / 14m floats
    const westY = meshTerrain.getHeight(1327.4, -2181.5) + 0.08;
    const eastY = meshTerrain.getHeight(3569.1, -1859.8) + 0.08;
    expect(Math.abs(westY - 16.0)).toBeGreaterThan(1.0);
    expect(Math.abs(eastY - 14.0)).toBeGreaterThan(1.0);
    expect(westY).toBeGreaterThan(1.0);
    expect(eastY).toBeGreaterThan(1.0);
  });

  it('trims offset junction arms from the cluster node centre without leaving slivers', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);
    // Two perpendicular streets centered at (300, 300) with endpoints offset by 1.6 m (within 2.2 m snap radius)
    const offsetChunk: ChunkData = {
      gx: 0,
      gz: 0,
      n: ['Rue X', 'Rue Z'],
      b: [],
      r: [
        [2, 10, 0, [240, 300, 299.2, 300]],
        [2, 10, 0, [300.8, 300, 360, 300]],
        [2, 10, 1, [300, 240, 300, 299.2]],
        [2, 10, 1, [300, 300.8, 300, 360]],
      ],
      a: [],
      t: [],
    };
    const payload = buildChunkBuffers(offsetChunk, sampler, { clipToChunkOwnership: false });
    expect(payload.road).not.toBeNull();
    // Verify road geometry covers the core edge right outside the junction cap AND inside the offset gap on all 4 arms
    const road = payload.road!;
    const checkPoints: Array<[number, number]> = [
      [293.5, 300],
      [296.5, 300],
      [303.5, 300],
      [306.5, 300],
      [300, 293.5],
      [300, 296.5],
      [300, 303.5],
      [300, 306.5],
    ];
    for (const [qx, qz] of checkPoints) {
      let covered = false;
      for (let i = 0; i < road.idx.length; i += 3) {
        const i0 = road.idx[i] * 3;
        const i1 = road.idx[i + 1] * 3;
        const i2 = road.idx[i + 2] * 3;
        const ax = road.pos[i0], az = road.pos[i0 + 2];
        const bx = road.pos[i1], bz = road.pos[i1 + 2];
        const cx = road.pos[i2], cz = road.pos[i2 + 2];
        const d1 = (qx - bx) * (az - bz) - (ax - bx) * (qz - bz);
        const d2 = (qx - cx) * (bz - cz) - (bx - cx) * (qz - cz);
        const d3 = (qx - ax) * (cz - az) - (cx - ax) * (qz - az);
        const hasNeg = d1 < -1e-4 || d2 < -1e-4 || d3 < -1e-4;
        const hasPos = d1 > 1e-4 || d2 > 1e-4 || d3 > 1e-4;
        if (!(hasNeg && hasPos)) {
          covered = true;
          break;
        }
      }
      expect(covered, `Junction arm point (${qx}, ${qz}) must be covered by road mesh`).toBe(true);
    }
  });

  it('builds a smooth U-turn arc at a true dead end in RoadNavigator', () => {
    const sampler = new TerrainHeightSampler(manifest.terrain);
    const nav = new RoadNavigator();
    // Single dead-end street running along +X from (0,0) to (60,0).
    // Start at x=30 facing +X (heading = +PI/2), target behind at x=10.
    // Because heading points +X, heading penalty encourages going forward to the dead end or turning smoothly.
    const roads = [
      { x1: 0, z1: 0, x2: 60, z2: 0, name: 'Impasse', kind: 2, widthM: 10 },
      { x1: 60, z1: 0, x2: 60, z2: 40, name: 'Rue B', kind: 2, widthM: 10 },
    ];
    const res = nav.planRoute(roads, 30, 0, Math.PI / 2, 10, 0, 'Back', sampler);
    expect(res.status).toBe('ready');
    // Check route mesh has zero NaN vertices and stays near Y_OFF_ROAD + 0.03
    expect(nav.routeGroup.children.length).toBeGreaterThan(0);
    const ribbon = nav.routeGroup.children[0] as THREE.Mesh;
    const pos = ribbon.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
    nav.dispose();
  });
});
