import type * as THREE from 'three';

/**
 * Authentic Montréal architectural facade styles supported by the shared shader system.
 * Indices 0..5 map 1:1 to `ArchitecturalMaterialSet.wallMaterials[0..5]`.
 */
export type MontrealFacadeStyle =
  | 'plateau-brick'
  | 'greystone'
  | 'curtain-glass'
  | 'limestone'
  | 'brownstone'
  | 'charcoal-tower'
  | 'storefront'
  | 'lod2-auto';

export type Lod2SurfaceMode = 'auto' | 'wall' | 'roof';

export interface FacadeMoodInput {
  isNight: boolean;
  isGolden: boolean;
  isBlueHour?: boolean;
  snowFactor: number;
  isRain?: boolean;
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
}

export interface FacadeUniforms {
  uNight: { value: number };
  uDay: { value: number };
  uGlow: { value: number };
  uGolden: { value: number };
  uWet: { value: number };
  uSnow: { value: number };
  tFacadeNoise: { value: THREE.Texture };
  tBrickDiff: { value: THREE.Texture };
  tBrickNor: { value: THREE.Texture };
  tBrickRough: { value: THREE.Texture };
  tGreyDiff: { value: THREE.Texture };
  tGreyNor: { value: THREE.Texture };
  tGreyRough: { value: THREE.Texture };
  tLimeDiff: { value: THREE.Texture };
  tLimeNor: { value: THREE.Texture };
  tLimeRough: { value: THREE.Texture };
  tSlateDiff: { value: THREE.Texture };
  tSlateNor: { value: THREE.Texture };
  tSlateRough: { value: THREE.Texture };
}

export interface FacadeShaderOptions {
  style: MontrealFacadeStyle;
  /**
   * When true, horizontal/vertical facade coordinates come from mesh UVs
   * (`uv.x * 12.0`, `uv.y * 11.2` for walls or `uv.y * 4.1` for storefronts).
   * When false (e.g. LOD2), horizontal coordinates are projected in world space
   * along the wall tangent `cross(up, normal)`.
   */
  useUvCoords?: boolean;
  /** LOD2 surface specialization: split automatically by normal.y, or force wall / roof. */
  surface?: Lod2SurfaceMode;
  /**
   * For LOD2 wall meshes whose UV encodes `(buildingSeed [0..1], clamp(heightAboveGround / 64, 0..1))`.
   * Defaults to `true` when `surface === 'wall'`, `false` otherwise.
   */
  useEncodedBuildingUv?: boolean;
}

export interface Lod2FacadeMaterialOptions {
  side?: THREE.Side;
  surface?: Lod2SurfaceMode;
  useEncodedBuildingUv?: boolean;
}
