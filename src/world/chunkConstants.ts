/**
 * Lightweight shared chunk geometry elevation offsets and pure road-segment index type.
 * Zero Three.js / DOM / earcut dependencies so main-thread modules avoid pulling
 * the heavy `workers/chunkBuffers.ts` geometry builder into the initial bundle.
 */
export interface RoadSegmentIndex {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  name: string;
  kind: number;
  widthM: number;
}

export const Y_OFF_PARK = 0.06;
export const Y_OFF_FOREST = 0.072;
export const Y_OFF_ROAD = 0.08;
export const Y_OFF_HIGHWAY = Y_OFF_ROAD + 0.006;
export const Y_OFF_PARK_PATH = 0.085;
export const Y_OFF_REV = 0.13;
export const Y_OFF_CROSSWALK = 0.155;
export const Y_OFF_WATER = 0.175;
export const Y_OFF_SIDEWALK = 0.2;
