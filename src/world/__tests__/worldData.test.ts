import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChunkData, WorldManifest } from '../types';
import { MONTREAL_SPOTS } from '../types';
import { SQUIRREL_SPOTS } from '../montrealSoul';
import { TerrainSampler } from '../terrain';
import { buildChunkBuffers } from '../workers/chunkBuffers';

const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/chunks/manifest.json'), 'utf-8'),
) as WorldManifest;

function pointInPolyXZ(x: number, z: number, flat: number[]): boolean {
  let inside = false;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2];
    const zi = flat[i * 2 + 1];
    const xj = flat[j * 2];
    const zj = flat[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function triNormal(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
): [number, number, number] {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

describe('Montreal 3D World Chunks & TerrainSampler', () => {
  it('loads valid lazy-chunk manifest with Mount Royal elevation and STM entrances', () => {
    expect(manifest.chunks.length).toBeGreaterThan(100);
    expect(manifest.metroEntrances.length).toBeGreaterThanOrEqual(20);
    expect(manifest.terrain.heights.length).toBe(manifest.terrain.cols * manifest.terrain.rows);

    const sampler = new TerrainSampler(manifest.terrain);
    // Mount Royal peak (~-1500m West, -150m North of origin) rises significantly above Old Port (~950m East)
    const oldPortY = sampler.getHeight(950, 90);
    const mountRoyalY = sampler.getHeight(-1600, -100);
    expect(oldPortY).toBeLessThan(35);
    expect(mountRoyalY).toBeGreaterThan(120);
  });

  it('keeps initial central downtown/Old Montreal chunk lightweight with real buildings and roads', () => {
    const chunk = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/chunks/0_0.json'), 'utf-8'),
    ) as ChunkData;
    expect(chunk.b.length).toBeGreaterThan(50);
    expect(chunk.r.length).toBeGreaterThan(40);
    expect(chunk.n.length).toBeGreaterThan(10);
  });

  it('keeps all 6 Montreal preset spawns clear of Overture building footprints for 30m ahead', () => {
    const cs = manifest.chunkSize;
    for (const spot of MONTREAL_SPOTS) {
      const gx = Math.floor(spot.x / cs);
      const gz = Math.floor(spot.z / cs);
      const chunk = JSON.parse(
        readFileSync(resolve(process.cwd(), `public/chunks/${gx}_${gz}.json`), 'utf-8'),
      ) as ChunkData;
      const rad = (spot.headingDeg * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fz = -Math.cos(rad);
      for (const dist of [0, 10, 20, 30]) {
        const px = spot.x + fx * dist;
        const pz = spot.z + fz * dist;
        const hit = chunk.b.some((b) => pointInPolyXZ(px, pz, b[5]));
        expect(hit, `Spawn ${spot.id} collided with a building at +${dist}m`).toBe(false);
      }
    }
  });

  it('emits upward +Y park normals and triangle winding from buildChunkBuffers for both CW and CCW polygons', () => {
    const sampler = new TerrainSampler(manifest.terrain);
    for (const [label, poly] of [
      ['CW', [0, 10, 10, 10, 10, 0, 0, 0]],
      ['CCW', [0, 0, 10, 0, 10, 10, 0, 10]],
    ] as const) {
      const chunkData: ChunkData = {
        gx: 0,
        gz: 0,
        n: [],
        b: [],
        r: [],
        a: [[0, [...poly]]],
        t: [],
      };
      const payload = buildChunkBuffers(chunkData, sampler);
      const parkGeo = payload.areas[0];
      expect(parkGeo, `${label} park PackedGeometry should be emitted`).not.toBeNull();
      expect(parkGeo!.idx.length).toBeGreaterThanOrEqual(6);

      // Verify emitted vertex normals point strictly upward (+Y)
      for (let i = 0; i < parkGeo!.norm.length; i += 3) {
        expect(parkGeo!.norm[i + 1], `${label} vertex normal Y`).toBeGreaterThan(0.99);
      }

      // Verify every emitted triangle's geometric winding normal points strictly upward (+Y)
      const pt = (idx: number): [number, number, number] => [
        parkGeo!.pos[idx * 3],
        parkGeo!.pos[idx * 3 + 1],
        parkGeo!.pos[idx * 3 + 2],
      ];
      for (let i = 0; i < parkGeo!.idx.length; i += 3) {
        const [, ny] = triNormal(
          pt(parkGeo!.idx[i]),
          pt(parkGeo!.idx[i + 1]),
          pt(parkGeo!.idx[i + 2]),
        );
        expect(ny, `${label} triangle ${i / 3} winding normal Y`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps all real cafés across all 130 chunks outside building interiors', () => {
    const buried: string[] = [];
    let totalCafes = 0;

    for (const chunkKey of manifest.chunks) {
      const fn = `${chunkKey}.json`;
      const chunk = JSON.parse(
        readFileSync(resolve(process.cwd(), `public/chunks/${fn}`), 'utf-8'),
      ) as ChunkData;
      const cafes = chunk.c ?? [];
      totalCafes += cafes.length;
      for (let idx = 0; idx < cafes.length; idx++) {
        const [cx, cz, , name] = cafes[idx];
        if (chunk.b.some((b) => pointInPolyXZ(cx, cz, b[5]))) {
          buried.push(`${fn} c[${idx}] ${name} (${cx}, ${cz})`);
        }
      }
    }

    expect(manifest.chunks.length).toBe(130);
    expect(totalCafes).toBeGreaterThan(400);
    expect(buried, `Buried cafés found: ${buried.join('; ')}`).toEqual([]);
  });

  it('keeps all park SQUIRREL_SPOTS cleanly outside ground-level building polygons across chunks', () => {
    expect(SQUIRREL_SPOTS.length).toBeGreaterThanOrEqual(8);
    expect(SQUIRREL_SPOTS.length).toBeLessThanOrEqual(16);

    const cs = manifest.chunkSize;
    const chunkCache = new Map<string, ChunkData>();
    const getChunk = (gx: number, gz: number): ChunkData | null => {
      const key = `${gx}_${gz}`;
      if (chunkCache.has(key)) return chunkCache.get(key)!;
      if (!manifest.chunks.includes(key)) return null;
      const chunk = JSON.parse(
        readFileSync(resolve(process.cwd(), `public/chunks/${key}.json`), 'utf-8'),
      ) as ChunkData;
      chunkCache.set(key, chunk);
      return chunk;
    };

    const buried: string[] = [];
    for (let idx = 0; idx < SQUIRREL_SPOTS.length; idx++) {
      const s = SQUIRREL_SPOTS[idx];
      const gx = Math.floor(s.x / cs);
      const gz = Math.floor(s.z / cs);
      // Check owning chunk and immediate neighbors in case a spot is near a chunk boundary
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const chunk = getChunk(gx + ox, gz + oz);
          if (!chunk) continue;
          for (let bi = 0; bi < chunk.b.length; bi++) {
            const b = chunk.b[bi];
            const minH = b[3];
            if (minH > 2.5) continue; // Only ground-level building polygons form solid walls
            if (pointInPolyXZ(s.x, s.z, b[5])) {
              buried.push(`spot[${idx}] (${s.x}, ${s.z}) in ${gx + ox}_${gz + oz} b[${bi}]`);
            }
          }
        }
      }
    }

    expect(buried, `Buried squirrels found: ${buried.join('; ')}`).toEqual([]);
  });
});
