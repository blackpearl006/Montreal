import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CHUNK_WALL_STYLES,
  FACADE_UNIFORMS,
  STOREFRONT_STYLE,
  applyMontrealFacadeShader,
  createLod2FacadeMaterial,
  createMontrealFacadeMaterial,
  disposeSharedFacadeTextures,
  updateFacadeMood,
} from './index';

describe('Montreal Architectural Facades & Interior-Mapping System', () => {
  it('defines all 6 authentic Montreal wall styles plus ground-floor storefront', () => {
    expect(CHUNK_WALL_STYLES.length).toBe(6);
    const ids = CHUNK_WALL_STYLES.map((s) => s.id);
    expect(ids).toEqual([
      'plateau-brick',
      'greystone',
      'curtain-glass',
      'limestone',
      'brownstone',
      'charcoal-tower',
    ]);
    expect(STOREFRONT_STYLE.id).toBe('storefront');
  });

  it('creates Node-safe chunk wall, storefront, and LOD2 wall/roof/auto materials with unique cache keys', () => {
    const keys = new Set<string>();
    const mats: THREE.MeshStandardMaterial[] = [];

    for (const style of CHUNK_WALL_STYLES) {
      const m = createMontrealFacadeMaterial(style.id);
      expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(m.vertexColors).toBe(true);
      const k = m.customProgramCacheKey();
      expect(keys.has(k)).toBe(false);
      keys.add(k);
      mats.push(m);
    }

    const sf = createMontrealFacadeMaterial('storefront');
    expect(sf.vertexColors).toBe(false);
    keys.add(sf.customProgramCacheKey());
    mats.push(sf);

    const lodAuto = createLod2FacadeMaterial();
    const lodWall = createLod2FacadeMaterial({ surface: 'wall' });
    const lodRoof = createLod2FacadeMaterial({ surface: 'roof' });
    expect(lodAuto.side).toBe(THREE.DoubleSide);
    expect(lodWall.customProgramCacheKey()).not.toBe(lodRoof.customProgramCacheKey());
    expect(lodAuto.customProgramCacheKey()).not.toBe(lodWall.customProgramCacheKey());
    mats.push(lodAuto, lodWall, lodRoof);

    // Custom material injection helper preserves existing material instance
    const custom = new THREE.MeshStandardMaterial();
    expect(applyMontrealFacadeShader(custom, { style: 'greystone', useUvCoords: false })).toBe(custom);
    mats.push(custom);

    // Verify every facade variant produces balanced GLSL with distance-LOD gating & bound uniforms
    for (const m of mats) {
      const shader = {
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
      for (const src of [shader.vertexShader, shader.fragmentShader]) {
        let depth = 0;
        for (let i = 0; i < src.length; i++) {
          if (src[i] === '{') depth++;
          else if (src[i] === '}') depth--;
          expect(depth).toBeGreaterThanOrEqual(0);
        }
        expect(depth).toBe(0);
      }
      expect(shader.fragmentShader).toContain('runMontrealFacade();');
      expect(shader.fragmentShader).toContain('facDist');
      expect(shader.uniforms.uGlow).toBe(FACADE_UNIFORMS.uGlow);
      m.dispose();
    }
    disposeSharedFacadeTextures();
  });

  it('updates shared FACADE_UNIFORMS smoothly across day, golden, blue-hour, night, rain, and snow', () => {
    updateFacadeMood({
      isNight: false,
      isGolden: false,
      isBlueHour: false,
      snowFactor: 0,
      isRain: false,
    });
    expect(FACADE_UNIFORMS.uDay.value).toBe(1.0);
    expect(FACADE_UNIFORMS.uGlow.value).toBe(0.0);
    expect(FACADE_UNIFORMS.uWet.value).toBe(0.0);
    expect(FACADE_UNIFORMS.uSnow.value).toBe(0.0);

    // Blue hour + rain lights warm interiors & darkens wet masonry
    updateFacadeMood({
      isNight: false,
      isGolden: false,
      isBlueHour: true,
      snowFactor: 0,
      isRain: true,
    });
    expect(FACADE_UNIFORMS.uGlow.value).toBeGreaterThan(0.8);
    expect(FACADE_UNIFORMS.uWet.value).toBe(1.0);

    // Omitting optional isBlueHour / isRain (e.g. from LOD2 standalone updateMood) preserves them
    updateFacadeMood({ isNight: false, isGolden: false, snowFactor: 0.75 });
    expect(FACADE_UNIFORMS.uWet.value).toBe(1.0);
    expect(FACADE_UNIFORMS.uSnow.value).toBe(0.75);

    // Night + clear sky
    updateFacadeMood({
      isNight: true,
      isGolden: false,
      isBlueHour: false,
      snowFactor: 0.4,
      isRain: false,
    });
    expect(FACADE_UNIFORMS.uNight.value).toBe(1.0);
    expect(FACADE_UNIFORMS.uGlow.value).toBe(1.0);
    expect(FACADE_UNIFORMS.uWet.value).toBe(0.0);
    expect(FACADE_UNIFORMS.uSnow.value).toBe(0.4);

    // Reset to bright daytime
    updateFacadeMood({
      isNight: false,
      isGolden: false,
      isBlueHour: false,
      snowFactor: 0,
      isRain: false,
    });
  });
});
