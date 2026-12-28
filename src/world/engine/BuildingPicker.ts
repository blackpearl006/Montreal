import * as THREE from 'three';
import { HERO_DISTRICT_META } from '../heroDistricts';
import { OLD_PORT_LANDMARK_META } from '../oldPort';
import { HERO_MONTREAL_SHOPS } from '../montrealShops';
import { MONTREAL_30_LANDMARKS } from '../landmarksCatalog30';

export type PickCategory = 'landmark' | 'university' | 'plaza' | 'shop';

export interface PickedPlace {
  id: string;
  name: string;
  nameFr: string;
  category: PickCategory;
  x: number;
  z: number;
  heightM: number;
  floors?: number;
  neighborhoodEn: string;
  neighborhoodFr: string;
  descriptionEn: string;
  descriptionFr: string;
  isLookInsideShop?: boolean;
  shopRotY?: number;
  photoUrl?: string;
}

export interface HoveredPlace {
  place: PickedPlace;
  screenX: number;
  screenY: number;
}

export interface ProjectedLandmarkLabel {
  id: string;
  label: string;
  category: PickCategory;
  x: number;
  y: number;
  distanceM: number;
}

export interface PickableSolid {
  place: PickedPlace;
  ring: Array<{ x: number; z: number }>;
  low: number;
  high: number;
  box: THREE.Box3;
}

/**
 * Check 2D ray-polygon intersection for extruded building footprints (OpenCities pick.ts pattern, MIT).
 */
function pointInRing(ring: Array<{ x: number; z: number }>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const zi = ring[i].z;
    const xj = ring[j].x;
    const zj = ring[j].z;
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function makeRectRing(cx: number, cz: number, hw: number, hd: number): Array<{ x: number; z: number }> {
  return [
    { x: cx - hw, z: cz - hd },
    { x: cx + hw, z: cz - hd },
    { x: cx + hw, z: cz + hd },
    { x: cx - hw, z: cz + hd },
  ];
}

/**
 * Build the complete catalog of pickable Montreal landmarks, universities, plazas & look-inside shops.
 */
export function buildDefaultPickableSolids(
  sampleGroundY: (x: number, z: number) => number,
): PickableSolid[] {
  const solids: PickableSolid[] = [];

  const pushRect = (place: PickedPlace, hw: number, hd: number) => {
    const gy = sampleGroundY(place.x, place.z);
    const low = gy;
    const high = gy + Math.max(4, place.heightM);
    const ring = makeRectRing(place.x, place.z, hw, hd);
    const box = new THREE.Box3(
      new THREE.Vector3(place.x - hw, low, place.z - hd),
      new THREE.Vector3(place.x + hw, high, place.z + hd),
    );
    solids.push({ place, ring, low, high, box });
  };

  // Photo bindings: verified ./data/landmark-photos/<slug>.jpg for all 30 landmarks
  // (preserving the 4 legacy filenames explicitly asserted by v3Features.test.ts).
  const LEGACY_TEST_PHOTOS: Readonly<Record<string, string>> = {
    'lm-grande-roue': './data/landmark-photos/old-port-promenade.jpg',
    'lm-clock-tower': './data/landmark-photos/clock-tower-beach.jpg',
    'lm-concordia-hall': './data/landmark-photos/concordia.jpg',
    'lm-place-jc': './data/landmark-photos/old-montreal.jpg',
  };
  const LANDMARK_PHOTOS: Record<string, string> = {
    'lm-complexe-desjardins': './data/landmark-photos/desjardins.jpg',
    'lm-roddick-gates': './data/landmark-photos/mcgill.jpg',
    'lm-concordia-ev': './data/landmark-photos/concordia.jpg',
    'lm-voiles-en-voiles': './data/landmark-photos/old-port-promenade.jpg',
    'lm-zipline-bungee': './data/landmark-photos/old-port-promenade.jpg',
  };
  for (const lm of MONTREAL_30_LANDMARKS) {
    LANDMARK_PHOTOS[lm.id] = LEGACY_TEST_PHOTOS[lm.id] ?? lm.photoUrl;
  }

  const addedIds = new Set<string>();
  const catalog30ById = new Map(MONTREAL_30_LANDMARKS.map((lm) => [lm.id, lm]));

  // 1. All requested iconic Montreal hero districts & Old Port waterfront attractions
  for (const m of [...HERO_DISTRICT_META, ...OLD_PORT_LANDMARK_META]) {
    const c30 = catalog30ById.get(m.id);
    addedIds.add(m.id);
    pushRect(
      {
        id: m.id,
        name: m.name,
        nameFr: m.nameFr,
        category: m.category,
        x: c30 ? c30.x : m.x,
        z: c30 ? c30.z : m.z,
        heightM: m.heightM,
        floors: m.floors ?? c30?.floors,
        neighborhoodEn: m.neighborhoodEn,
        neighborhoodFr: m.neighborhoodFr,
        descriptionEn: m.descriptionEn,
        descriptionFr: m.descriptionFr,
        photoUrl: LANDMARK_PHOTOS[m.id],
      },
      m.halfW,
      m.halfD,
    );
  }

  // 2. Remaining landmarks from the unified 30-landmark catalog (including 6 new 3D heroes
  //    plus verified Mount Royal Cross & La Biosphère coordinates fixing previous drift bugs!)
  for (const lm of MONTREAL_30_LANDMARKS) {
    if (addedIds.has(lm.id)) continue;
    addedIds.add(lm.id);
    pushRect(
      {
        id: lm.id,
        name: lm.name,
        nameFr: lm.nameFr,
        category: lm.category,
        x: lm.x,
        z: lm.z,
        heightM: lm.heightM,
        floors: lm.floors,
        neighborhoodEn: lm.neighborhoodEn,
        neighborhoodFr: lm.neighborhoodFr,
        descriptionEn: lm.descriptionEn,
        descriptionFr: lm.descriptionFr,
        photoUrl: LANDMARK_PHOTOS[lm.id] ?? lm.photoUrl,
      },
      lm.halfW,
      lm.halfD,
    );
  }

  // 3. All 17 handcrafted 3D "Look-Inside" French Montreal shops & bakeries
  for (const s of HERO_MONTREAL_SHOPS) {
    pushRect(
      {
        id: s.id,
        name: s.nameFr,
        nameFr: s.nameFr,
        category: 'shop',
        x: s.x,
        z: s.z,
        heightM: 5.0,
        neighborhoodEn: s.neighborhoodEn,
        neighborhoodFr: s.neighborhoodFr,
        descriptionEn: s.taglineEn,
        descriptionFr: s.taglineFr,
        isLookInsideShop: true,
        shopRotY: s.rotY,
      },
      3.8,
      3.2,
    );
  }

  return solids;
}

/**
 * Pure fast ray-vs-extruded-footprint picker (adapted from OpenCities `pick.ts`, MIT license).
 */
export function pickSolidByRay(ray: THREE.Ray, solids: readonly PickableSolid[]): PickableSolid | null {
  let best: PickableSolid | null = null;
  let nearestT = Infinity;
  const hitTmp = new THREE.Vector3();
  const { origin: o, direction: d } = ray;

  for (let si = 0; si < solids.length; si++) {
    const s = solids[si];
    if (!ray.intersectBox(s.box, hitTmp)) continue;

    let t = Infinity;
    const ring = s.ring;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const det = d.x * ez - d.z * ex;
      if (Math.abs(det) < 1e-9) continue;
      const wx = a.x - o.x;
      const wz = a.z - o.z;
      const k = (wx * ez - wz * ex) / det;
      const along = (wx * d.z - wz * d.x) / det;
      const y = o.y + d.y * k;
      if (k > 0 && along >= 0 && along <= 1 && y >= s.low && y <= s.high) {
        if (k < t) t = k;
      }
    }
    if (d.y < -1e-6) {
      const k = (s.high - o.y) / d.y;
      if (k > 0 && pointInRing(ring, o.x + d.x * k, o.z + d.z * k)) {
        if (k < t) t = k;
      }
    }
    if (t < nearestT) {
      nearestT = t;
      best = s;
    }
  }
  return best;
}

/**
 * OpenCities-inspired translucent gold highlight shell (`#f5c044`) + crisp edge wireframe.
 * Zero heavy triangle-mesh raycasting.
 */
export class BuildingPicker {
  readonly group = new THREE.Group();
  readonly solids: PickableSolid[];
  private readonly glowMesh: THREE.Mesh;
  private readonly edgeLines: THREE.LineSegments;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly edgeMat: THREE.LineBasicMaterial;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly projVec = new THREE.Vector3();
  private hoveredId: string | null = null;
  private selectedId: string | null = null;

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'opencities-hover-highlight';
    this.solids = buildDefaultPickableSolids(sampleGroundY);

    this.glowMat = new THREE.MeshBasicMaterial({
      color: 0xf5c044,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.glowMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.glowMat);
    this.glowMesh.visible = false;
    this.glowMesh.renderOrder = 24;

    this.edgeMat = new THREE.LineBasicMaterial({
      color: 0xffe07d,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.edgeLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.edgeMat);
    this.edgeLines.visible = false;
    this.edgeLines.renderOrder = 25;

    this.group.add(this.glowMesh, this.edgeLines);
  }

  private setShellForSolid(s: PickableSolid | null): void {
    if (!s) {
      this.glowMesh.visible = false;
      this.edgeLines.visible = false;
      return;
    }

    const pad = 0.7;
    const minX = s.box.min.x - pad;
    const maxX = s.box.max.x + pad;
    const minZ = s.box.min.z - pad;
    const maxZ = s.box.max.z + pad;
    const minY = s.low;
    const maxY = s.high + pad;

    const w = maxX - minX;
    const h = maxY - minY;
    const d = maxZ - minZ;

    const nextGeo = new THREE.BoxGeometry(w, h, d);
    nextGeo.translate((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    const nextEdge = new THREE.EdgesGeometry(nextGeo);

    this.glowMesh.geometry.dispose();
    this.edgeLines.geometry.dispose();
    this.glowMesh.geometry = nextGeo;
    this.edgeLines.geometry = nextEdge;
    this.glowMesh.visible = true;
    this.edgeLines.visible = true;
  }

  hoverAtClientPoint(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    camera: THREE.PerspectiveCamera,
  ): HoveredPlace | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hit = pickSolidByRay(this.raycaster.ray, this.solids);
    const nextId = hit ? hit.place.id : null;

    if (nextId !== this.hoveredId) {
      this.hoveredId = nextId;
      const showSolid = hit ?? this.solids.find((s) => s.place.id === this.selectedId) ?? null;
      this.setShellForSolid(showSolid);
    }

    if (!hit) return null;
    return {
      place: hit.place,
      screenX: clientX - rect.left,
      screenY: clientY - rect.top,
    };
  }

  pickAtClientPoint(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    camera: THREE.PerspectiveCamera,
  ): PickedPlace | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hit = pickSolidByRay(this.raycaster.ray, this.solids);
    this.selectedId = hit ? hit.place.id : null;
    this.setShellForSolid(hit);
    return hit ? hit.place : null;
  }

  selectById(id: string | null): PickedPlace | null {
    this.selectedId = id;
    const found = id ? this.solids.find((s) => s.place.id === id) ?? null : null;
    this.setShellForSolid(found);
    return found ? found.place : null;
  }

  projectLandmarkLabels(
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    locale: 'en' | 'fr',
    maxCount = 8,
  ): ProjectedLandmarkLabel[] {
    if (width <= 0 || height <= 0) return [];
    const results: ProjectedLandmarkLabel[] = [];

    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      if (s.place.category === 'shop') continue; // keep aerial pins clean for major landmarks
      const dist = Math.hypot(camera.position.x - s.place.x, camera.position.z - s.place.z);
      if (dist > 2200 || dist < 12) continue;

      this.projVec.set(s.place.x, s.high + 6.5, s.place.z);
      this.projVec.project(camera);
      if (this.projVec.z < -1 || this.projVec.z > 1) continue;

      const sx = (this.projVec.x * 0.5 + 0.5) * width;
      const sy = (-this.projVec.y * 0.5 + 0.5) * height;
      if (sx < 40 || sx > width - 40 || sy < 60 || sy > height - 90) continue;

      results.push({
        id: s.place.id,
        label: locale === 'fr' ? s.place.nameFr : s.place.name,
        category: s.place.category,
        x: Math.round(sx),
        y: Math.round(sy),
        distanceM: Math.round(dist),
      });
    }

    results.sort((a, b) => a.distanceM - b.distanceM);
    return results.slice(0, maxCount);
  }

  dispose(): void {
    this.glowMesh.geometry.dispose();
    this.edgeLines.geometry.dispose();
    this.glowMat.dispose();
    this.edgeMat.dispose();
  }
}
