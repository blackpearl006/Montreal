import * as THREE from 'three';
import type { TerrainGrid, WorldSeason } from './types';
import {
  TerrainHeightSampler,
  WATER_THRESHOLD_M,
  type TerrainSurfaceNormal,
} from './terrainHeight';
import { createCalibratedPbrDiffTexture, loadPbrMaps } from './textures';

export { TerrainHeightSampler, WATER_THRESHOLD_M, type TerrainSurfaceNormal };

export class TerrainSampler extends TerrainHeightSampler {
  constructor(grid: TerrainGrid) {
    super(grid);
  }

  /**
   * Build the continuous Montreal ground terrain mesh + sunlit St. Lawrence water plane.
   *
   * Triangulation invariant: `THREE.PlaneGeometry(width, depth, cols - 1, rows - 1)` rotated
   * `-PI / 2` around X places vertex `cz * cols + cx` at `(minX + cx * stepX, h, minZ + cz * stepZ)`
   * and splits every cell along the anti-diagonal `tx + tz = 1` into triangles `(a,b,d)` and
   * `(b,c,d)`. `TerrainHeightSampler.getHeight()` and `getSurfaceNormal()` rely directly on this
   * exact triangulation for 0.000 m terrain-to-road conformance; do not change cell winding or
   * subdivision orientation without updating `terrainHeight.ts` in lockstep.
   */
  createTerrainMeshes(): {
    groundMesh: THREE.Mesh;
    groundMat: THREE.MeshStandardMaterial;
    waterMesh: THREE.Mesh;
    waterMat: THREE.MeshStandardMaterial;
    updateGroundColors: (snowFactor: number, isNight: boolean, season?: WorldSeason) => void;
    updateWaterTime: (timeSec: number) => void;
  } {
    const g = this.grid;
    const width = g.maxX - g.minX;
    const depth = g.maxZ - g.minZ;
    const geo = new THREE.PlaneGeometry(width, depth, g.cols - 1, g.rows - 1);
    geo.rotateX(-Math.PI / 2);

    const centerX = (g.minX + g.maxX) * 0.5;
    const centerZ = (g.minZ + g.maxZ) * 0.5;
    geo.translate(centerX, 0, centerZ);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const h = g.heights[i] ?? 0;
      pos.setY(i, h);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });

    // World-space macro-noise breakup shader eliminates flat mint planes & tiling seams
    const groundUniforms = {
      uAutumnMix: { value: 0.0 },
      uSnowMix: { value: 0.0 },
    };
    groundMat.customProgramCacheKey = () => 'mtl-ground-macro-v3';
    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uAutumnMix = groundUniforms.uAutumnMix;
      shader.uniforms.uSnowMix = groundUniforms.uSnowMix;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;\nvarying float vGroundUp;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGroundUp = normal.y;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uAutumnMix;
uniform float uSnowMix;
varying vec3 vGroundWorld;
varying float vGroundUp;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x),
             mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  vec2 wp = vGroundWorld.xz;
  float n1 = gNoise(wp * 0.012);
  float n2 = gNoise(wp * 0.048 + vec2(17.3, 9.1));
  float n3 = gNoise(wp * 0.19 - vec2(4.2, 23.7));
  float patchMix = clamp(n1 * 0.55 + n2 * 0.30 + n3 * 0.15, 0.0, 1.0);
  // Subtle organic darkening / sunlit moss variation across Mount Royal & parks
  float hillMask = smoothstep(38.0, 66.0, vGroundWorld.y);
  vec3 mossDark = diffuseColor.rgb * vec3(0.68, 0.78, 0.62);
  vec3 sunGrass = diffuseColor.rgb * vec3(1.06, 1.08, 0.82);
  vec3 varied = mix(mossDark, sunGrass, patchMix);
  // Exposed Mount Royal Laurentian limestone/rock patches on steeper slopes
  float rockMask = hillMask * smoothstep(0.94, 0.76, vGroundUp) * smoothstep(0.42, 0.75, n2);
  varied = mix(varied, vec3(0.36, 0.34, 0.31), rockMask * 0.65);
  // Fallen autumn maple leaf litter tint
  vec3 leafLitter = mix(vec3(0.50, 0.31, 0.14), vec3(0.64, 0.42, 0.16), n2);
  varied = mix(varied, leafLitter, uAutumnMix * hillMask * smoothstep(0.35, 0.78, n1) * 0.52);
  // Crisp snow micro-sparkle breakup
  float snowVar = 0.90 + 0.14 * n3;
  diffuseColor.rgb = mix(varied, diffuseColor.rgb * snowVar, uSnowMix * 0.75);
}`,
        );
    };

    // Progressive Poly Haven scanned turf PBR maps tiled to real-world ~14m squares
    const repeatX = Math.max(1, Math.round(width / 14));
    const repeatY = Math.max(1, Math.round(depth / 14));
    const pbrDisposables: Array<{ dispose: () => void }> = [];
    let groundDisposed = false;
    let latestSnowFactor = 0;
    let latestSeason: WorldSeason = 'summer';
    let grassRoughLoaded = false;

    const syncGroundPbrSnow = () => {
      const snowClamped = Math.max(0, Math.min(1, latestSnowFactor));
      groundUniforms.uSnowMix.value = snowClamped;
      groundUniforms.uAutumnMix.value = latestSeason === 'autumn' ? 1.0 - snowClamped * 0.8 : 0.0;
      if (groundMat.normalMap) {
        const ns = 0.85 * (1 - snowClamped * 0.62);
        groundMat.normalScale.set(ns, ns);
      }
      if (grassRoughLoaded) {
        groundMat.roughness = 1.0 - snowClamped * 0.06;
        groundMat.envMapIntensity = 0.24;
      }
    };

    pbrDisposables.push(
      loadPbrMaps('grass', {
        repeatX,
        repeatY,
        onDiffLoad: (tex) => {
          if (groundDisposed || !tex.image) return;
          const calibrated = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
            repeatX,
            repeatY,
            targetMean: 0.62,
            contrast: 0.88,
            chromaKeep: 0.68,
            greenBias: 5,
          });
          if (calibrated) {
            pbrDisposables.push(calibrated);
            groundMat.map = calibrated;
          } else {
            groundMat.map = tex;
          }
          groundMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (groundDisposed) return;
          groundMat.normalMap = tex;
          syncGroundPbrSnow();
          groundMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (groundDisposed) return;
          grassRoughLoaded = true;
          groundMat.roughnessMap = tex;
          syncGroundPbrSnow();
          groundMat.needsUpdate = true;
        },
      }),
    );

    groundMat.addEventListener('dispose', () => {
      groundDisposed = true;
      for (const d of pbrDisposables) {
        d.dispose();
      }
      pbrDisposables.length = 0;
    });

    const groundMesh = new THREE.Mesh(geo, groundMat);
    groundMesh.receiveShadow = true;

    const updateGroundColors = (snowFactor: number, isNight: boolean, season?: WorldSeason) => {
      if (season) latestSeason = season;
      latestSnowFactor = Math.max(0, Math.min(1, snowFactor));
      syncGroundPbrSnow();
      const colAttr = geo.attributes.color as THREE.BufferAttribute;
      const urbanHex = isNight ? 0x262d38 : latestSeason === 'winter' ? 0xbec7d1 : 0xbab4a8;
      const parkHex = isNight
        ? latestSeason === 'autumn'
          ? 0x2c261c
          : 0x1b2e21
        : latestSeason === 'autumn'
          ? 0x5c6a34
          : latestSeason === 'spring'
            ? 0x52803e
            : latestSeason === 'winter'
              ? 0x7c867b
              : 0x3f6e33;
      const urbanBase = new THREE.Color(urbanHex);
      const parkHill = new THREE.Color(parkHex);
      const snowColor = new THREE.Color(isNight ? 0x5d6e82 : 0xeef3f7);
      const riverBed = new THREE.Color(isNight ? 0x162436 : 0x5f7b8e);
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const h = g.heights[i] ?? 0;
        if (h < WATER_THRESHOLD_M) {
          tmp.copy(riverBed);
        } else {
          // Higher slopes on Mount Royal smoothly shift toward rich natural park turf
          const hillT = Math.max(0, Math.min(1, (h - 42) / 26));
          tmp.copy(urbanBase).lerp(parkHill, hillT * 0.96);
          const effectiveSnow = latestSeason === 'winter' ? Math.max(snowFactor, 0.72) : snowFactor;
          if (effectiveSnow > 0.01) {
            tmp.lerp(snowColor, effectiveSnow * (0.62 + hillT * 0.30));
          }
        }
        colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      colAttr.needsUpdate = true;
    };

    updateGroundColors(0, false, latestSeason);

    // Wide St. Lawrence River water plane with animated ripple shader & Fresnel reflections
    const waterGeo = new THREE.PlaneGeometry(18000, 18000);
    waterGeo.rotateX(-Math.PI / 2);
    const waterUniforms = { uWaterTime: { value: 0 } };
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x366487,
      roughness: 0.08,
      metalness: 0.14,
      envMapIntensity: 1.55,
    });
    waterMat.customProgramCacheKey = () => 'mtl-water-ripples-v3';
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uWaterTime;\nvarying vec3 vWaterWorld;',
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{
  vec2 wp = vWaterWorld.xz;
  float w1 = sin(wp.x * 0.085 + uWaterTime * 1.15 + wp.y * 0.045);
  float w2 = cos(wp.y * 0.115 - uWaterTime * 0.92 + wp.x * 0.032);
  float w3 = sin((wp.x - wp.y) * 0.24 + uWaterTime * 1.65);
  float r = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.035;
  normal = normalize(normal + vec3(r, 0.0, r * 0.85));
}`,
        );
    };
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(centerX, 0.85, centerZ);
    waterMesh.receiveShadow = true;

    const updateWaterTime = (timeSec: number) => {
      waterUniforms.uWaterTime.value = timeSec;
    };

    return { groundMesh, groundMat, waterMesh, waterMat, updateGroundColors, updateWaterTime };
  }
}
