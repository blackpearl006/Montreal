import type { LngLat, SimpleFeatureCollection } from '../types/montreal';

/**
 * Fast ray-casting point-in-ring test for Zone A Montreal Island clipping.
 */
export function pointInRing(lon: number, lat: number, ring: readonly LngLat[]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInZoneA(
  lon: number,
  lat: number,
  islandRings: readonly (readonly LngLat[])[],
): boolean {
  if (islandRings.length === 0) {
    // Sensible bounding box fallback if Zone A GeoJSON hasn't loaded yet
    return lon >= -73.98 && lon <= -73.47 && lat >= 45.41 && lat <= 45.71;
  }
  for (const ring of islandRings) {
    if (pointInRing(lon, lat, ring)) return true;
  }
  return false;
}

export function extractIslandRings(islandFc: SimpleFeatureCollection): LngLat[][] {
  const rings: LngLat[][] = [];
  if (!islandFc || !Array.isArray(islandFc.features)) return rings;
  for (const feat of islandFc.features) {
    const geom = feat?.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon') {
      const outer = geom.coordinates?.[0];
      if (outer && outer.length >= 3) {
        rings.push(outer);
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates ?? []) {
        const outer = poly?.[0];
        if (outer && outer.length >= 3) {
          rings.push(outer);
        }
      }
    }
  }
  return rings;
}
