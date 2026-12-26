import type { TerrainGrid } from './types';

/**
 * Elevation threshold (meters above St. Lawrence datum) below which terrain is
 * treated as St. Lawrence River water (matches terrain river-bed shading & map water guard).
 */
export const WATER_THRESHOLD_M = 1.2;

/**
 * Pure, DOM-free and Three.js-free terrain height sampler safe for Web Workers.
 */
export class TerrainHeightSampler {
  readonly grid: TerrainGrid;
  private readonly stepX: number;
  private readonly stepZ: number;

  constructor(grid: TerrainGrid) {
    this.grid = grid;
    this.stepX = grid.cols > 1 ? (grid.maxX - grid.minX) / (grid.cols - 1) : 1;
    this.stepZ = grid.rows > 1 ? (grid.maxZ - grid.minZ) / (grid.rows - 1) : 1;
  }

  /**
   * Bilinearly interpolated terrain elevation (meters above St. Lawrence River).
   * Out-of-bounds coordinates clamp cleanly to the nearest grid edge.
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

    const top = h00 + (h10 - h00) * tx;
    const bot = h01 + (h11 - h01) * tx;
    return top + (bot - top) * tz;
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
