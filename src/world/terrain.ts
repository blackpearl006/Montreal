import * as THREE from 'three';
import type { TerrainGrid } from './types';
import {
  TerrainHeightSampler,
  WATER_THRESHOLD_M,
  type TerrainSurfaceNormal,
} from './terrainHeight';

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
    updateGroundColors: (snowFactor: number, isNight: boolean) => void;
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
    });

    const groundMesh = new THREE.Mesh(geo, groundMat);
    groundMesh.receiveShadow = true;

    const updateGroundColors = (snowFactor: number, isNight: boolean) => {
      const colAttr = geo.attributes.color as THREE.BufferAttribute;
      const urbanBase = new THREE.Color(isNight ? 0x262d38 : 0xdad7cf);
      const parkHill = new THREE.Color(isNight ? 0x1e3028 : 0x89a978);
      const snowColor = new THREE.Color(isNight ? 0x627387 : 0xeef3f7);
      const riverBed = new THREE.Color(isNight ? 0x162436 : 0x99b3c4);
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const h = g.heights[i] ?? 0;
        if (h < WATER_THRESHOLD_M) {
          tmp.copy(riverBed);
        } else {
          // Higher slopes on Mount Royal smoothly shift toward hillside park green
          const hillT = Math.max(0, Math.min(1, (h - 52) / 70));
          tmp.copy(urbanBase).lerp(parkHill, hillT * 0.85);
          if (snowFactor > 0.01) {
            tmp.lerp(snowColor, snowFactor * (0.55 + hillT * 0.35));
          }
        }
        colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      colAttr.needsUpdate = true;
    };

    updateGroundColors(0, false);

    // Wide serene St. Lawrence River water plane
    const waterGeo = new THREE.PlaneGeometry(18000, 18000);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x5c96bd,
      roughness: 0.22,
      metalness: 0.28,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(centerX, 0.85, centerZ);
    waterMesh.receiveShadow = true;

    return { groundMesh, groundMat, waterMesh, waterMat, updateGroundColors };
  }
}
