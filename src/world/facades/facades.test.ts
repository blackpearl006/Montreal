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
import { LOD2_MAGIC, LOD2_SUBMESH_ROOF, LOD2_SUBMESH_WALL, Lod2BuildingManager } from '../lod2Buildings';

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
        let minDepth = 0;
        for (let i = 0; i < src.length; i++) {
          if (src[i] === '{') depth++;
          else if (src[i] === '}') {
            depth--;
            if (depth < minDepth) minDepth = depth;
          }
        }
        expect(minDepth).toBeGreaterThanOrEqual(0);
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

  it('uses exact per-style PBR linear mean albedos, smooth distance blends, and quantized LOD2 seeds (zero riding color shift)', () => {
    const compileFrag = (mat: THREE.MeshStandardMaterial): string => {
      const shader = {
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      mat.onBeforeCompile(
        shader as unknown as THREE.WebGLProgramParametersWithUniforms,
        null as unknown as THREE.WebGLRenderer,
      );
      mat.dispose();
      return shader.fragmentShader;
    };

    const brickFrag = compileFrag(createMontrealFacadeMaterial('plateau-brick'));
    const lodWallFrag = compileFrag(createLod2FacadeMaterial({ surface: 'wall' }));
    const lodRoofFrag = compileFrag(createLod2FacadeMaterial({ surface: 'roof' }));

    // Exact per-style linear RGB means & smoothstep(90, 118) transition prevent color shifts while riding
    for (const frag of [brickFrag, lodWallFrag]) {
      expect(frag).toContain('vec3(0.1263, 0.0511, 0.0196)');
      expect(frag).toContain('vec3(0.0488, 0.0277, 0.0128)');
      expect(frag).toContain('vec3(0.5626, 0.3802, 0.2169)');
      expect(frag).toContain('smoothstep(90.0, 118.0, facDist)');
      expect(frag).toContain('smoothstep(50.0, 68.0, facDist)');
      // Never clamp greystone luminance above its true 0.0323 mean
      expect(frag).not.toContain('max(0.05, dot(texCol');
      expect(frag).not.toContain('vec3(0.423)');
    }

    // LOD2 walls quantize uint16 building seed so perspective interpolation never flips building style/color
    expect(lodWallFrag).toContain('floor(vFacUv.x * 65535.0 + 0.5) / 65535.0');
    expect(lodWallFrag).toContain('if (!gl_FrontFacing) wn = -wn;');
    expect(lodRoofFrag).toContain('vec3(0.1627, 0.1563, 0.1368)');
    expect(lodRoofFrag).toContain('smoothstep(90.0, 118.0, facDist)');
  });

  it('renders LOD2 wall and roof submeshes with DoubleSide and trims severed IMAX pier stub', async () => {
    // Build a minimal valid v2 LOD2 binary with 1 wall tri in Old Montreal + 1 severed stub tri at x=1234, z=40 + 1 roof tri
    const makeSubmesh = (atlasIdx: number, verts: number[], indices: number[]) => {
      const vCount = verts.length / 3;
      const iCount = indices.length;
      const buf = new ArrayBuffer(12 + vCount * 12 + vCount * 3 + vCount * 4 + iCount * 4);
      const dv = new DataView(buf);
      let off = 0;
      dv.setUint32(off, atlasIdx, true);
      dv.setUint32(off + 4, vCount, true);
      dv.setUint32(off + 8, iCount, true);
      off += 12;
      new Float32Array(buf, off, verts.length).set(verts);
      off += vCount * 12;
      const nrm = new Int8Array(buf, off, vCount * 3);
      for (let i = 0; i < vCount; i++) {
        nrm[i * 3 + 1] = atlasIdx === LOD2_SUBMESH_ROOF ? 127 : 0;
        nrm[i * 3 + 2] = atlasIdx === LOD2_SUBMESH_ROOF ? 0 : 127;
      }
      off += vCount * 3;
      for (let i = 0; i < vCount; i++) {
        dv.setUint16(off + i * 4, 32768, true);
        dv.setUint16(off + i * 4 + 2, 4096, true);
      }
      off += vCount * 4;
      for (let i = 0; i < iCount; i++) {
        dv.setUint32(off + i * 4, indices[i], true);
      }
      return new Uint8Array(buf);
    };

    const wallSm = makeSubmesh(
      LOD2_SUBMESH_WALL,
      [
        // Valid Old Montreal wall tri
        1180, 10, -180, 1190, 10, -180, 1185, 25, -180,
        // Severed IMAX pier stub tri (must be excluded by [1228, -60, 1340, 110])
        1232, 8, 40, 1239, 8, 40, 1235, 16, 42,
      ],
      [0, 1, 2, 3, 4, 5],
    );
    const roofSm = makeSubmesh(LOD2_SUBMESH_ROOF, [1180, 25, -180, 1190, 25, -180, 1185, 25, -170], [0, 1, 2]);
    const bin = new Uint8Array(8 + wallSm.byteLength + roofSm.byteLength);
    const hdr = new DataView(bin.buffer);
    hdr.setUint32(0, LOD2_MAGIC, true);
    hdr.setUint32(4, 2, true);
    bin.set(wallSm, 8);
    bin.set(roofSm, 8 + wallSm.byteLength);

    const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('index.json')) {
        return new Response(
          JSON.stringify({
            version: 2,
            source: 'test',
            chunks: {
              '2_-1': { bin: '2_-1.bin', atlases: [], buildingCount: 1, footprints: [] },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(bin.buffer, { status: 200 });
    }) as typeof fetch;

    for (const provider of [undefined, null] as const) {
      const mgr = new Lod2BuildingManager({ fetchImpl: mockFetch, facadeProvider: provider });
      await mgr.loadIndex('./lod2/');
      await mgr.attachChunk('2_-1');
      expect(mgr.attachedCount).toBe(1);

      const meshes: THREE.Mesh[] = [];
      mgr.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      expect(meshes.length).toBe(2);
      for (const mesh of meshes) {
        expect((mesh.material as THREE.MeshStandardMaterial).side).toBe(THREE.DoubleSide);
      }
      // Wall submesh should have kept only the 1 valid Old Montreal tri (3 indices), dropping the severed stub
      expect(meshes[0].geometry.getIndex()?.count).toBe(3);
      mgr.dispose();
    }
  });
});
