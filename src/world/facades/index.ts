/**
 * Public entry point for the Montréal architectural facade & interior-mapping shader system.
 * Used by both chunk buildings (`src/world/textures.ts`) and City of Montréal LOD2 buildings
 * (`src/world/lod2Buildings.ts`).
 */

export {
  applyMontrealFacadeShader,
  createLod2FacadeMaterial,
  createMontrealFacadeMaterial,
} from './facadeShader';
export {
  FACADE_UNIFORMS,
  disposeSharedFacadeTextures,
  ensureFacadePbrMapsLoaded,
  updateFacadeMood,
} from './facadeTextures';
export {
  CHUNK_WALL_STYLES,
  STOREFRONT_STYLE,
  getStyleSpec,
  type MontrealStyleSpec,
} from './montrealStyles';
export type {
  FacadeMoodInput,
  FacadeShaderOptions,
  FacadeUniforms,
  Lod2FacadeMaterialOptions,
  Lod2SurfaceMode,
  MontrealFacadeStyle,
} from './types';
