import type { TerrainGrid } from './types';

/**
 * Elevation threshold (meters above St. Lawrence datum) below which terrain is
 * treated as St. Lawrence River water (matches terrain river-bed shading & map water guard).
 */
export const WATER_THRESHOLD_M = 1.2;

export interface TerrainSurfaceNormal {
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Pure, DOM-free and Three.js-free terrain height sampler safe for Web Workers.
 */
export class TerrainHeightSampler {
  readonly grid: TerrainGrid;
  readonly stepX: number;
  readonly stepZ: number;

  constructor(grid: TerrainGrid) {
    this.grid = grid;
    this.stepX = grid.cols > 1 ? (grid.maxX - grid.minX) / (grid.cols - 1) : 1;
    this.stepZ = grid.rows > 1 ? (grid.maxZ - grid.minZ) / (grid.rows - 1) : 1;
  }

  /**
   * Exact piecewise-linear barycentric terrain elevation (meters above St. Lawrence datum)
   * matching THREE.PlaneGeometry's (a,b,d)/(b,c,d) anti-diagonal (tx + tz = 1) triangulation
   * in Three.js r176. Out-of-bounds coordinates clamp cleanly to the nearest grid edge.
   */
  getHeight(x: number, z: number): number {
    const g = this.grid;
    if (g.cols < 2 || g.rows < 2 || g.heights.length === 0) {
      return g.heights[0] ?? 0;
    }

    const fx = this.stepX !== 0 ? (x - g.minX) / this.stepX : 0;
    const fz = this.stepZ !== 0 ? (z - g.minZ) / this.stepZ : 0;
    const cx = Math.max(0, Math.min(g.cols - 2, Math.floor(fx)));
    const cz = Math.max(0, Math.min(g.rows - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - cx));
    const tz = Math.max(0, Math.min(1, fz - cz));

    const idx00 = cz * g.cols + cx;
    const h00 = g.heights[idx00];
    const h10 = g.heights[idx00 + 1];
    const h01 = g.heights[idx00 + g.cols];
    const h11 = g.heights[idx00 + g.cols + 1];

    if (tx + tz <= 1) {
      // PlaneGeometry triangle 1: (0,0)-(0,1)-(1,0)
      return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    }
    // PlaneGeometry triangle 2: (0,1)-(1,1)-(1,0)
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  /**
   * Exact unit upward surface normal (+Y > 0) of the active PlaneGeometry terrain triangle at (x, z).
   */
  getSurfaceNormal(x: number, z: number): TerrainSurfaceNormal {
    const g = this.grid;
    if (
      g.cols < 2 ||
      g.rows < 2 ||
      g.heights.length === 0 ||
      this.stepX === 0 ||
      this.stepZ === 0
    ) {
      return { nx: 0, ny: 1, nz: 0 };
    }

    const fx = (x - g.minX) / this.stepX;
    const fz = (z - g.minZ) / this.stepZ;
    const cx = Math.max(0, Math.min(g.cols - 2, Math.floor(fx)));
    const cz = Math.max(0, Math.min(g.rows - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - cx));
    const tz = Math.max(0, Math.min(1, fz - cz));

    const idx00 = cz * g.cols + cx;
    const h00 = g.heights[idx00];
    const h10 = g.heights[idx00 + 1];
    const h01 = g.heights[idx00 + g.cols];
    const h11 = g.heights[idx00 + g.cols + 1];

    let dhdx: number;
    let dhdz: number;
    if (tx + tz <= 1) {
      dhdx = (h10 - h00) / this.stepX;
      dhdz = (h01 - h00) / this.stepZ;
    } else {
      dhdx = (h11 - h01) / this.stepX;
      dhdz = (h11 - h10) / this.stepZ;
    }

    const invLen = 1 / Math.hypot(-dhdx, 1, -dhdz);
    return {
      nx: -dhdx * invLen,
      ny: invLen,
      nz: -dhdz * invLen,
    };
  }

  /**
   * Forward grade ratio (dh / ds) along heading (0 = North -Z, pi/2 = East +X).
   */
  getForwardGrade(x: number, z: number, headingRad: number): number {
    const sampleDist = 12;
    const dx = Math.sin(headingRad) * sampleDist;
    const dz = -Math.cos(headingRad) * sampleDist;
    const hAhead = this.getHeight(x + dx, z + dz);
    const hBehind = this.getHeight(x - dx, z - dz);
    return (hAhead - hBehind) / (sampleDist * 2);
  }

  /**
   * Returns true when terrain elevation at (x, z) falls below the St. Lawrence water threshold.
   */
  isWater(x: number, z: number): boolean {
    return this.getHeight(x, z) < WATER_THRESHOLD_M;
  }
}
