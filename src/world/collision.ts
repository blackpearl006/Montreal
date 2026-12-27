export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  flat: number[];
}

export interface VehicleCollider {
  x: number;
  z: number;
  fwdX: number;
  fwdZ: number;
  halfW: number;
  halfL: number;
  vx?: number;
  vz?: number;
  kind: 'bus' | 'taxi' | 'van' | 'car' | 'snowplow' | 'police';
}

export interface CollisionPush {
  hit: boolean;
  pushX: number;
  pushZ: number;
  nx: number;
  nz: number;
}

export interface ResolvedRideMove {
  x: number;
  z: number;
  vx: number;
  vz: number;
  hitWall: boolean;
  hitVehicle: VehicleCollider['kind'] | null;
  impactSpeed: number;
  normalX: number;
  normalZ: number;
}

const OUTSIDE_SKIN_EPS_M = 0.0005; // 0.5mm clearance -> post-push hit === false without 2-3cm sawtooth jumps
const INSIDE_EJECT_EPS_M = 0.005;  // 5mm deep-interior recovery margin

export function pointInPolygonXZ(x: number, z: number, flat: ArrayLike<number>): boolean {
  let inside = false;
  const n = Math.floor(flat.length / 2);
  if (n < 3) return false;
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

/**
 * Exact Circle vs Building Polygon collision in XZ.
 * Pushes the rider cleanly outside with radius clearance whether grazing from outside
 * or recovering from deep overlap.
 */
export function resolveCirclePolygonCollision(
  x: number,
  z: number,
  radius: number,
  b: BuildingCollider,
): CollisionPush {
  if (
    x < b.minX - radius ||
    x > b.maxX + radius ||
    z < b.minZ - radius ||
    z > b.maxZ + radius
  ) {
    return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };
  }

  const flat = b.flat;
  const n = flat.length / 2;
  if (n < 3) return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };

  let bestDistSq = Infinity;
  let closestX = x;
  let closestZ = z;
  let bestEdgeNx = 0;
  let bestEdgeNz = 1;
  let signedArea2 = 0;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = flat[i * 2];
    const z0 = flat[i * 2 + 1];
    const x1 = flat[j * 2];
    const z1 = flat[j * 2 + 1];
    signedArea2 += x0 * z1 - x1 * z0;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) continue;

    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / lenSq));
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      closestX = px;
      closestZ = pz;
      const len = Math.sqrt(lenSq);
      // Outward normal for CW (negative signed area) footprint polygon
      bestEdgeNx = -dz / len;
      bestEdgeNz = dx / len;
    }
  }

  // Flip outward normal when polygon winding is CCW (positive signed area)
  if (signedArea2 > 0) {
    bestEdgeNx = -bestEdgeNx;
    bestEdgeNz = -bestEdgeNz;
  }

  const inside = pointInPolygonXZ(x, z, flat);
  if (!inside && bestDistSq >= radius * radius) {
    return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };
  }

  const dist = Math.sqrt(bestDistSq);
  if (inside) {
    // Push straight out across the nearest perimeter edge + full radius clearance
    let nx = dist > 1e-4 ? (closestX - x) / dist : bestEdgeNx;
    let nz = dist > 1e-4 ? (closestZ - z) / dist : bestEdgeNz;
    // Double-check normal direction matches outward edge normal if nearly on edge
    if (nx * bestEdgeNx + nz * bestEdgeNz < 0) {
      nx = bestEdgeNx;
      nz = bestEdgeNz;
    }
    const pen = dist + radius + INSIDE_EJECT_EPS_M;
    return { hit: true, pushX: nx * pen, pushZ: nz * pen, nx, nz };
  }

  const nx = dist > 1e-4 ? (x - closestX) / dist : bestEdgeNx;
  const nz = dist > 1e-4 ? (z - closestZ) / dist : bestEdgeNz;
  const pen = radius - dist + OUTSIDE_SKIN_EPS_M;
  return { hit: true, pushX: nx * pen, pushZ: nz * pen, nx, nz };
}

/**
 * Exact Circle vs Oriented Bounding Box (OBB) collision for STM buses, taxis, vans & cars.
 */
export function resolveCircleOBBCollision(
  x: number,
  z: number,
  radius: number,
  v: VehicleCollider,
): CollisionPush {
  const maxReach = v.halfL + v.halfW + radius;
  const dx = x - v.x;
  const dz = z - v.z;
  if (Math.abs(dx) > maxReach || Math.abs(dz) > maxReach) {
    return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };
  }

  // Local vehicle basis: fwd = (fwdX, fwdZ), right = (-fwdZ, fwdX)
  const rightX = -v.fwdZ;
  const rightZ = v.fwdX;
  const localR = dx * rightX + dz * rightZ;
  const localF = dx * v.fwdX + dz * v.fwdZ;

  const clampedR = Math.max(-v.halfW, Math.min(v.halfW, localR));
  const clampedF = Math.max(-v.halfL, Math.min(v.halfL, localF));
  const diffR = localR - clampedR;
  const diffF = localF - clampedF;
  const distSq = diffR * diffR + diffF * diffF;

  if (distSq >= radius * radius) {
    return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };
  }

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const lnx = diffR / dist;
    const lnz = diffF / dist;
    const nx = lnx * rightX + lnz * v.fwdX;
    const nz = lnx * rightZ + lnz * v.fwdZ;
    const pen = radius - dist + OUTSIDE_SKIN_EPS_M;
    return { hit: true, pushX: nx * pen, pushZ: nz * pen, nx, nz };
  }

  // Rider center is inside OBB: eject through the nearest face
  const overlapR = v.halfW - Math.abs(localR);
  const overlapF = v.halfL - Math.abs(localF);
  if (overlapR <= overlapF) {
    const sign = localR >= 0 ? 1 : -1;
    const nx = sign * rightX;
    const nz = sign * rightZ;
    const pen = overlapR + radius + INSIDE_EJECT_EPS_M;
    return { hit: true, pushX: nx * pen, pushZ: nz * pen, nx, nz };
  }
  const sign = localF >= 0 ? 1 : -1;
  const nx = sign * v.fwdX;
  const nz = sign * v.fwdZ;
  const pen = overlapF + radius + INSIDE_EJECT_EPS_M;
  return { hit: true, pushX: nx * pen, pushZ: nz * pen, nx, nz };
}

/**
 * Multi-pass iterative collision resolution with smooth wall/bumper sliding,
 * moving-bumper relative velocity impact, and static-building anti-pinch containment.
 * Guarantees the rider never passes through buildings or vehicles and never snags on corners.
 */
export function resolveRiderCollisions(
  startX: number,
  startZ: number,
  vx: number,
  vz: number,
  radius: number,
  buildings: readonly BuildingCollider[],
  vehicles: readonly VehicleCollider[],
): ResolvedRideMove {
  let x = startX;
  let z = startZ;
  let curVx = vx;
  let curVz = vz;
  let hitWall = false;
  let hitVehicle: VehicleCollider['kind'] | null = null;
  let maxImpact = 0;
  let lastNx = 0;
  let lastNz = 0;
  let hasContact = false;
  let wallHitCount = 0;
  let lastWallNx = 0;
  let lastWallNz = 0;

  const applyBuildingPass = (): boolean => {
    let anyBuildingHit = false;
    for (let i = 0; i < buildings.length; i++) {
      const res = resolveCirclePolygonCollision(x, z, radius, buildings[i]);
      if (res.hit) {
        x += res.pushX;
        z += res.pushZ;
        hitWall = true;
        anyBuildingHit = true;
        wallHitCount++;
        lastWallNx = res.nx;
        lastWallNz = res.nz;
        const vn = curVx * res.nx + curVz * res.nz;
        if (vn < 0) {
          const impact = -vn;
          if (!hasContact || impact > maxImpact) {
            lastNx = res.nx;
            lastNz = res.nz;
          }
          hasContact = true;
          maxImpact = Math.max(maxImpact, impact);
          // Strip inward velocity so the BIXI glides smoothly along the building facade
          curVx -= vn * res.nx;
          curVz -= vn * res.nz;
        } else if (!hasContact) {
          lastNx = res.nx;
          lastNz = res.nz;
          hasContact = true;
        }
      }
    }
    return anyBuildingHit;
  };

  for (let pass = 0; pass < 4; pass++) {
    let anyHit = applyBuildingPass();

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const res = resolveCircleOBBCollision(x, z, radius, v);
      if (res.hit) {
        x += res.pushX;
        z += res.pushZ;
        hitVehicle = v.kind;
        anyHit = true;
        const relVn = (curVx - (v.vx ?? 0)) * res.nx + (curVz - (v.vz ?? 0)) * res.nz;
        if (relVn < 0) {
          const impact = -relVn;
          if (!hasContact || impact > maxImpact) {
            lastNx = res.nx;
            lastNz = res.nz;
          }
          hasContact = true;
          maxImpact = Math.max(maxImpact, impact);
          // Strip relative inward velocity so rider normal velocity matches the moving bumper
          curVx -= relVn * res.nx;
          curVz -= relVn * res.nz;
        } else if (!hasContact) {
          lastNx = res.nx;
          lastNz = res.nz;
          hasContact = true;
        }
      }
    }

    if (!anyHit) break;
  }

  // Final static-building separation pass: guarantees neither a moving vehicle nor an acute
  // multi-building corner can ever pinch the rider inside a building polygon.
  if ((hitVehicle !== null || wallHitCount > 1) && buildings.length > 0) {
    for (let pinPass = 0; pinPass < 2; pinPass++) {
      if (!applyBuildingPass()) break;
    }
  }

  // Net-pushout normal stabilization: equals exact edge normal on a single wall and produces
  // a clean ~45° diagonal outward unit normal when simultaneously touching 2 walls at a 90° corner.
  let normalX = lastNx;
  let normalZ = lastNz;
  const netX = x - startX;
  const netZ = z - startZ;
  const netLen = Math.hypot(netX, netZ);
  if (netLen > 1e-4 && !(hitWall && hitVehicle !== null)) {
    normalX = netX / netLen;
    normalZ = netZ / netLen;
  } else if (hitWall && hitVehicle !== null && (lastWallNx !== 0 || lastWallNz !== 0)) {
    // Anti-pinch between vehicle and building: outward normal must point away from static building
    normalX = lastWallNx;
    normalZ = lastWallNz;
  }

  return {
    x,
    z,
    vx: curVx,
    vz: curVz,
    hitWall,
    hitVehicle,
    impactSpeed: maxImpact,
    normalX,
    normalZ,
  };
}
