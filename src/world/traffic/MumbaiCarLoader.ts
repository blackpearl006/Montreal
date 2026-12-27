import * as THREE from 'three';

/**
 * Baked MIT car model IDs staged from `boris-bikes` under `./data/vendor/cars/<id>.car.json`.
 */
export type BakedCarId =
  | 'car_grand'
  | 'car_electric'
  | 'car_saloon'
  | 'car_suv'
  | 'car_hatch'
  | 'car_small'
  | 'taxi_electric'
  | 'white_van';

export const BAKED_CAR_IDS: readonly BakedCarId[] = [
  'car_grand',
  'car_electric',
  'car_saloon',
  'car_suv',
  'car_hatch',
  'car_small',
  'taxi_electric',
  'white_van',
] as const;

/** `[y, z, dir, width, x, tiltX]` plate mount tuple from `.car.json` `info.plates`. */
export type BakedPlateMount = readonly [number, number, number, number, number, number];

export interface BakedCarInfo {
  axles: [number, number];
  r: number;
  plates: BakedPlateMount[];
  seat?: [number, number, number];
  L: number;
  W: number;
}

interface BakedCarPartMeta {
  tag: string;
  n: number;
  t: number;
  gap?: boolean;
  same?: string;
  min?: [number, number, number];
  max?: [number, number, number];
  at?: number[];
}

interface BakedCarHeader {
  info: BakedCarInfo;
  parts: BakedCarPartMeta[];
}

export interface BakedCarData {
  id: BakedCarId;
  info: BakedCarInfo;
  /** Decoded geometries keyed by exact `p.tag` (e.g. `root|car`, `front|metal`, `brake|signal`). */
  parts: Map<string, THREE.BufferGeometry>;
  /** Deduplicated list of geometries (safe to dispose once each). */
  uniqueGeos: THREE.BufferGeometry[];
  /** Highest Y coordinate of `root|car` shell (useful for mounting rooftop taxi lanterns). */
  bodyMaxY: number;
  /** Rear plate mount (`dir > 0`) when present in `info.plates`. */
  rearPlate: BakedPlateMount | null;
}

export interface BakedVehicleVisual {
  root: THREE.Group;
  frontWheel: THREE.Group | null;
  backWheel: THREE.Group | null;
  brakeGroup: THREE.Group | null;
  wheelRadius: number;
  halfW: number;
  halfL: number;
  bodyMaxY: number;
  rearPlate: BakedPlateMount | null;
}

const bakedCache = new Map<BakedCarId, BakedCarData>();
const inflightLoads = new Map<BakedCarId, Promise<BakedCarData | null>>();

interface SharedBakedMaterials {
  matte: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  clear: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshBasicMaterial;
  signal: THREE.MeshBasicMaterial;
  brake: THREE.MeshBasicMaterial;
  paints: Map<number, THREE.MeshPhysicalMaterial>;
}

let sharedMats: SharedBakedMaterials | null = null;

function getSharedMaterials(): SharedBakedMaterials {
  if (sharedMats) return sharedMats;
  sharedMats = {
    matte: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.08,
    }),
    rubber: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    }),
    paint: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.18,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.3,
      metalness: 0.88,
      envMapIntensity: 1.25,
    }),
    chrome: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.08,
      metalness: 0.98,
      envMapIntensity: 1.55,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    }),
    // `root|clear` in boris-bikes encodes a green sentinel (`r=26, b=26`) for custom shader tinting;
    // omit vertexColors so windows render as sleek dark reflective automotive glass.
    clear: new THREE.MeshPhysicalMaterial({
      color: 0x0f1c2b,
      roughness: 0.05,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      envMapIntensity: 1.8,
    }),
    // Preserves bright white front headlights (-Z) and crimson rear taillights (+Z) from vertex colors.
    glow: new THREE.MeshBasicMaterial({
      vertexColors: true,
    }),
    signal: new THREE.MeshBasicMaterial({
      vertexColors: true,
    }),
    brake: new THREE.MeshBasicMaterial({
      color: 0xff1624,
    }),
    paints: new Map(),
  };
  return sharedMats;
}

function getPaintMaterial(hex: number): THREE.MeshPhysicalMaterial {
  const mats = getSharedMaterials();
  let mat = mats.paints.get(hex);
  if (!mat) {
    mat = new THREE.MeshPhysicalMaterial({
      color: hex,
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.34,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.25,
    });
    mats.paints.set(hex, mat);
  }
  return mat;
}

/**
 * Node-safe guard: skip network fetches and gzip streaming outside capable browser runtimes.
 */
export function canLoadBakedCars(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof fetch !== 'undefined' &&
    typeof DecompressionStream !== 'undefined' &&
    typeof atob !== 'undefined'
  );
}

/**
 * Returns a previously decoded `BakedCarData` synchronously, or `undefined` if not loaded yet.
 */
export function getCachedBakedCar(id: BakedCarId): BakedCarData | undefined {
  return bakedCache.get(id);
}

/**
 * Adjust baked car light intensity slightly for night / snow visibility (zero allocations).
 */
export function setBakedCarLighting(isNight: boolean, isSnowing: boolean): void {
  if (!sharedMats) return;
  const boost = isNight || isSnowing;
  sharedMats.glow.color.setHex(boost ? 0xffffff : 0xf0ead8);
  sharedMats.signal.color.setHex(boost ? 0xffffff : 0xe6e0d4);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

type IntArrayCtor = Uint16ArrayConstructor | Int16ArrayConstructor | Uint8ArrayConstructor;

/**
 * Planar zigzag-delta decoder matching `boris-bikes/src/models/_car.js` `unpack()`.
 */
function readPlanarZigzag<T extends Uint16Array | Int16Array | Uint8Array>(
  bin: Uint8Array,
  at: number,
  stride: number,
  count: number,
  ArrayCtor: { new (length: number): T },
): T {
  const out = new ArrayCtor(count * stride);
  const hi = at + count * stride;
  for (let c = 0; c < stride; c++) {
    let v = 0;
    for (let i = 0; i < count; i++) {
      const z = bin[at + c * count + i] | (bin[hi + c * count + i] << 8);
      v = (v + (z & 1 ? ~(z >> 1) : z >> 1)) & 65535;
      out[i * stride + c] = v;
    }
  }
  return out;
}

function unpackPartGeometry(
  bin: Uint8Array,
  meta: BakedCarPartMeta,
): THREE.BufferGeometry {
  if (!meta.at || !meta.min || !meta.max) {
    throw new Error(`Baked car part "${meta.tag}" is missing buffer offsets or bounds`);
  }
  const n = meta.n;
  const q = readPlanarZigzag<Uint16Array>(
    bin,
    meta.at[0],
    3,
    n,
    Uint16Array as IntArrayCtor as { new (length: number): Uint16Array },
  );
  const N = readPlanarZigzag<Int16Array>(
    bin,
    meta.at[1],
    3,
    n,
    Int16Array as IntArrayCtor as { new (length: number): Int16Array },
  );
  const c = readPlanarZigzag<Uint8Array>(
    bin,
    meta.at[2],
    3,
    n,
    Uint8Array as IntArrayCtor as { new (length: number): Uint8Array },
  );
  const idx = readPlanarZigzag<Uint16Array>(
    bin,
    meta.at[meta.gap ? 4 : 3],
    3,
    meta.t,
    Uint16Array as IntArrayCtor as { new (length: number): Uint16Array },
  );

  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);

  const min = meta.min;
  const span0 = meta.max[0] - min[0];
  const span1 = meta.max[1] - min[1];
  const span2 = meta.max[2] - min[2];

  for (let i = 0; i < n; i++) {
    const k = i * 3;
    positions[k] = min[0] + (q[k] / 65535) * span0;
    positions[k + 1] = min[1] + (q[k + 1] / 65535) * span1;
    positions[k + 2] = min[2] + (q[k + 2] / 65535) * span2;

    normals[k] = N[k] / 4095;
    normals[k + 1] = N[k + 1] / 4095;
    normals[k + 2] = N[k + 2] / 4095;

    const r = c[k] / 255;
    const g = c[k + 1] / 255;
    const b = c[k + 2] / 255;
    colors[k] = r * r;
    colors[k + 1] = g * g;
    colors[k + 2] = b * b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Decode a `.car.json` payload `{ z: base64(gzip([uint32 headerLen][JSON header][binary])) }`.
 */
async function decodeCarPayload(id: BakedCarId, zBase64: string): Promise<BakedCarData> {
  const rawBytes = base64ToUint8Array(zBase64);
  let buf: ArrayBuffer;
  if (rawBytes.length >= 2 && rawBytes[0] === 31 && rawBytes[1] === 139) {
    const blob = new Blob([rawBytes.slice().buffer]);
    buf = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } else {
    buf = rawBytes.slice().buffer;
  }

  const headerLen = new DataView(buf).getUint32(0, true);
  const headerText = new TextDecoder().decode(new Uint8Array(buf, 4, headerLen));
  const header = JSON.parse(headerText) as BakedCarHeader;
  const bin = new Uint8Array(buf, 4 + headerLen);

  const parts = new Map<string, THREE.BufferGeometry>();
  const uniqueGeos: THREE.BufferGeometry[] = [];

  // Pass 1: decode concrete parts
  for (const meta of header.parts) {
    if (meta.same) continue;
    const geo = unpackPartGeometry(bin, meta);
    parts.set(meta.tag, geo);
    uniqueGeos.push(geo);
  }

  // Pass 2: link aliased parts (e.g. `back|metal` -> `front|metal`)
  for (const meta of header.parts) {
    if (!meta.same) continue;
    const shared = parts.get(meta.same);
    if (shared) {
      parts.set(meta.tag, shared);
    }
  }

  const carMeta = header.parts.find((p) => p.tag === 'root|car');
  const bodyMaxY = carMeta?.max ? carMeta.max[1] : 1.45;
  const rearPlate = header.info.plates.find((pl) => pl[2] > 0) ?? null;

  return {
    id,
    info: header.info,
    parts,
    uniqueGeos,
    bodyMaxY,
    rearPlate,
  };
}

/**
 * Fetch, decompress, decode, and cache a baked `.car.json` asset once per `BakedCarId`.
 * Returns `null` cleanly in Node or on network/decode failure.
 */
export function loadBakedCar(id: BakedCarId): Promise<BakedCarData | null> {
  const cached = bakedCache.get(id);
  if (cached) return Promise.resolve(cached);
  if (!canLoadBakedCars()) return Promise.resolve(null);

  const existing = inflightLoads.get(id);
  if (existing) return existing;

  const task = fetch(`./data/vendor/cars/${id}.car.json`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading baked car ${id}`);
      }
      const json = (await res.json()) as { z?: string };
      if (!json?.z) {
        throw new Error(`Invalid baked car payload for ${id}`);
      }
      const data = await decodeCarPayload(id, json.z);
      bakedCache.set(id, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflightLoads.delete(id);
    });

  inflightLoads.set(id, task);
  return task;
}

/**
 * Preload a list of baked car models in parallel. Safe to call in Node (resolves to empty map).
 */
export async function preloadBakedCars(
  ids: readonly BakedCarId[] = BAKED_CAR_IDS,
): Promise<Map<BakedCarId, BakedCarData>> {
  const out = new Map<BakedCarId, BakedCarData>();
  if (!canLoadBakedCars()) return out;
  await Promise.all(
    ids.map(async (id) => {
      const data = await loadBakedCar(id);
      if (data) out.set(id, data);
    }),
  );
  return out;
}

function getSlotMaterial(
  mats: SharedBakedMaterials,
  slot: string,
  paintHex: number,
): THREE.Material {
  switch (slot) {
    case 'car':
      return getPaintMaterial(paintHex);
    case 'glass':
      return mats.glass;
    case 'clear':
      return mats.clear;
    case 'chrome':
      return mats.chrome;
    case 'metal':
      return mats.metal;
    case 'rubber':
      return mats.rubber;
    case 'cloth':
      return mats.cloth;
    case 'paint':
      return mats.paint;
    case 'glow':
      return mats.glow;
    case 'signal':
      return mats.signal;
    case 'matte':
    default:
      return mats.matte;
  }
}

/**
 * Build a Three.js visual rig from decoded `BakedCarData`, tinted with glossy clearcoat paint,
 * dark reflective glass, chrome trim, glowing headlights/taillights, spinning alloy wheels,
 * and a toggleable crimson `brakeGroup`.
 */
export function buildBakedVehicleVisual(
  baked: BakedCarData,
  paintHex: number,
): BakedVehicleVisual {
  const mats = getSharedMaterials();
  const root = new THREE.Group();
  root.name = `baked-${baked.id}`;

  let frontWheel: THREE.Group | null = null;
  let backWheel: THREE.Group | null = null;
  let brakeGroup: THREE.Group | null = null;

  for (const [tag, geo] of baked.parts.entries()) {
    const sep = tag.indexOf('|');
    const joint = sep >= 0 ? tag.slice(0, sep) : 'root';
    const slot = sep >= 0 ? tag.slice(sep + 1) : tag;

    if (joint === 'brake') {
      if (!brakeGroup) {
        brakeGroup = new THREE.Group();
        brakeGroup.name = 'baked-brake-lights';
        brakeGroup.visible = false;
        root.add(brakeGroup);
      }
      const mesh = new THREE.Mesh(geo, mats.brake);
      mesh.renderOrder = 2;
      brakeGroup.add(mesh);
      continue;
    }

    if (joint === 'front' || joint === 'back') {
      const mat = getSlotMaterial(mats, slot, paintHex);
      const wheelGroup = new THREE.Group();
      wheelGroup.name = joint === 'front' ? 'baked-front-wheel' : 'baked-back-wheel';
      wheelGroup.position.set(0, baked.info.r, joint === 'front' ? baked.info.axles[0] : baked.info.axles[1]);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      wheelGroup.add(mesh);
      root.add(wheelGroup);
      if (joint === 'front') frontWheel = wheelGroup;
      else backWheel = wheelGroup;
      continue;
    }

    const mat = getSlotMaterial(mats, slot, paintHex);
    const mesh = new THREE.Mesh(geo, mat);
    if (slot === 'car') {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    } else if (slot === 'matte' || slot === 'metal' || slot === 'rubber') {
      mesh.receiveShadow = true;
    } else if (slot === 'clear') {
      mesh.renderOrder = 1;
    }
    root.add(mesh);
  }

  return {
    root,
    frontWheel,
    backWheel,
    brakeGroup,
    wheelRadius: baked.info.r,
    halfW: baked.info.W,
    halfL: baked.info.L * 0.5,
    bodyMaxY: baked.bodyMaxY,
    rearPlate: baked.rearPlate,
  };
}

/**
 * Dispose all cached baked car geometries and shared materials.
 */
export function disposeBakedCarCaches(): void {
  for (const data of bakedCache.values()) {
    for (const geo of data.uniqueGeos) {
      geo.dispose();
    }
  }
  bakedCache.clear();
  inflightLoads.clear();

  if (sharedMats) {
    sharedMats.matte.dispose();
    sharedMats.rubber.dispose();
    sharedMats.cloth.dispose();
    sharedMats.paint.dispose();
    sharedMats.metal.dispose();
    sharedMats.chrome.dispose();
    sharedMats.glass.dispose();
    sharedMats.clear.dispose();
    sharedMats.glow.dispose();
    sharedMats.signal.dispose();
    sharedMats.brake.dispose();
    for (const p of sharedMats.paints.values()) {
      p.dispose();
    }
    sharedMats.paints.clear();
    sharedMats = null;
  }
}
