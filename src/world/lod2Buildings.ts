import * as THREE from 'three';

export const LOD2_MAGIC = 0x32444f4c; // "LOD2" little-endian

export type Lod2FootprintBox = readonly [minX: number, minZ: number, maxX: number, maxZ: number];

export interface Lod2ChunkIndexEntry {
  bin: string;
  atlases: string[];
  buildingCount: number;
  footprints: Lod2FootprintBox[];
}

export interface Lod2Index {
  version: number;
  source: string;
  chunks: Record<string, Lod2ChunkIndexEntry>;
}

export interface ParsedLod2Submesh {
  atlasIdx: number;
  vertCount: number;
  indexCount: number;
  positions: Float32Array;
  normals: Int8Array;
  uvs: Uint16Array;
  indices: Uint32Array;
}

export interface Lod2BuildingManagerOptions {
  fetchImpl?: typeof fetch;
  onChunkVisualAttached?: (chunkKey: string) => void;
}

interface AttachedLod2Chunk {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.MeshStandardMaterial[];
  textures: THREE.Texture[];
}

interface InFlightLod2Load {
  ac: AbortController;
  token: number;
  promise: Promise<void>;
}

function resolveBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(normalized, document.baseURI).href;
    } catch {
      // Fallback to raw relative path
    }
  }
  return normalized;
}

/**
 * Parse a little-endian City of Montreal LOD2 binary chunk file (`public/lod2/{key}.bin`).
 * Copies each typed array into a fresh aligned ArrayBuffer so unaligned submesh offsets
 * (caused by 3-byte-per-vertex Int8 normals) never trigger TypedArray alignment RangeErrors.
 */
export function parseLod2Binary(buffer: ArrayBuffer): ParsedLod2Submesh[] {
  if (buffer.byteLength < 8) return [];
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const magic = view.getUint32(0, true);
  if (magic !== LOD2_MAGIC) return [];

  const numSubmeshes = view.getUint32(4, true);
  const submeshes: ParsedLod2Submesh[] = [];
  let off = 8;

  for (let s = 0; s < numSubmeshes; s++) {
    if (off + 12 > buffer.byteLength) return [];
    const atlasIdx = view.getUint32(off, true);
    const vertCount = view.getUint32(off + 4, true);
    const indexCount = view.getUint32(off + 8, true);
    off += 12;

    const posBytes = vertCount * 3 * 4;
    const normBytes = vertCount * 3;
    const uvBytes = vertCount * 2 * 2;
    const idxBytes = indexCount * 4;
    const totalBytes = posBytes + normBytes + uvBytes + idxBytes;
    if (off + totalBytes > buffer.byteLength) return [];

    const positions = new Float32Array(vertCount * 3);
    new Uint8Array(positions.buffer).set(bytes.subarray(off, off + posBytes));
    off += posBytes;

    const normals = new Int8Array(vertCount * 3);
    new Uint8Array(normals.buffer).set(bytes.subarray(off, off + normBytes));
    off += normBytes;

    const uvs = new Uint16Array(vertCount * 2);
    new Uint8Array(uvs.buffer).set(bytes.subarray(off, off + uvBytes));
    off += uvBytes;

    const indices = new Uint32Array(indexCount);
    new Uint8Array(indices.buffer).set(bytes.subarray(off, off + idxBytes));
    off += idxBytes;

    submeshes.push({
      atlasIdx,
      vertCount,
      indexCount,
      positions,
      normals,
      uvs,
      indices,
    });
  }

  return submeshes;
}

function loadWebpTexture(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<THREE.Texture | null> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }

  return fetchImpl(url, { signal })
    .then((res) => {
      if (!res.ok || signal.aborted) return null;
      return res.blob();
    })
    .then((blob) => {
      if (!blob || signal.aborted) return null;
      return new Promise<THREE.Texture | null>((resolve) => {
        const objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.decoding = 'async';

        const cleanup = () => {
          URL.revokeObjectURL(objectUrl);
          signal.removeEventListener('abort', onAbort);
        };

        const onAbort = () => {
          img.onload = null;
          img.onerror = null;
          cleanup();
          resolve(null);
        };

        if (signal.aborted) {
          cleanup();
          resolve(null);
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });

        img.onload = () => {
          cleanup();
          if (signal.aborted) {
            resolve(null);
            return;
          }
          const tex = new THREE.Texture(img);
          // City of Montreal LOD2 mega-atlas UVs are baked for flipY = true
          tex.flipY = true;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          resolve(tex);
        };

        img.onerror = () => {
          cleanup();
          resolve(null);
        };

        img.src = objectUrl;
      });
    })
    .catch(() => null);
}

/**
 * Streams and manages official City of Montréal LOD2 photographed 3D buildings
 * (`public/lod2/index.json`, `{key}.bin`, `{key}_a*.webp`), with full cancellation,
 * mood tinting, and deterministic GPU disposal.
 */
export class Lod2BuildingManager {
  readonly root = new THREE.Group();

  private readonly fetchImpl: typeof fetch | null;
  private readonly onChunkVisualAttached?: (chunkKey: string) => void;

  private baseUrl = './lod2/';
  private index: Lod2Index | null = null;
  private indexPromise: Promise<void> | null = null;
  private _isLoaded = false;

  private readonly attached = new Map<string, AttachedLod2Chunk>();
  private readonly inFlight = new Map<string, InFlightLod2Load>();
  private nextToken = 1;
  private disposed = false;

  // Shared mood state applied to both live and newly attached LOD2 materials
  private moodIsNight = false;
  private moodIsGolden = false;
  private moodSnowFactor = 0;
  private readonly tintColor = new THREE.Color(0xffffff);
  private readonly emissiveColor = new THREE.Color(0x000000);
  private emissiveIntensity = 0;

  constructor(opts?: Lod2BuildingManagerOptions) {
    this.root.name = 'lod2-buildings';
    this.fetchImpl =
      opts?.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    this.onChunkVisualAttached = opts?.onChunkVisualAttached;
    this.recomputeMoodColors();
  }

  get isLoaded(): boolean {
    return this._isLoaded;
  }

  get attachedCount(): number {
    return this.attached.size;
  }

  /**
   * Gracefully load `./lod2/index.json`. If unavailable or invalid (e.g. headless Vitest),
   * silently operates as a no-op with zero errors.
   */
  loadIndex(baseUrl = './lod2/'): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.indexPromise) return this.indexPromise;

    this.baseUrl = resolveBaseUrl(baseUrl);
    if (!this.fetchImpl) {
      this.indexPromise = Promise.resolve();
      return this.indexPromise;
    }

    const fetchFn = this.fetchImpl;
    this.indexPromise = (async () => {
      try {
        const res = await fetchFn(`${this.baseUrl}index.json`);
        if (this.disposed || !res.ok) return;
        const parsed = (await res.json()) as Partial<Lod2Index> | null;
        if (this.disposed || !parsed || typeof parsed !== 'object' || !parsed.chunks) return;
        this.index = {
          version: typeof parsed.version === 'number' ? parsed.version : 1,
          source: typeof parsed.source === 'string' ? parsed.source : '',
          chunks: parsed.chunks,
        };
        this._isLoaded = true;
      } catch {
        // Silent no-op when LOD2 assets are absent or running headless
      }
    })();

    return this.indexPromise;
  }

  hasChunk(chunkKey: string): boolean {
    return Boolean(this.index?.chunks && Object.prototype.hasOwnProperty.call(this.index.chunks, chunkKey));
  }

  getFootprints(chunkKey: string): ReadonlyArray<readonly [number, number, number, number]> | undefined {
    const entry = this.index?.chunks?.[chunkKey];
    return entry && entry.footprints.length > 0 ? entry.footprints : undefined;
  }

  attachChunk(chunkKey: string): Promise<void> {
    if (this.disposed || !this.fetchImpl || this.attached.has(chunkKey)) {
      return Promise.resolve();
    }
    const entry = this.index?.chunks?.[chunkKey];
    if (!entry) return Promise.resolve();

    const existing = this.inFlight.get(chunkKey);
    if (existing) return existing.promise;

    const ac = new AbortController();
    const token = this.nextToken++;
    const fetchFn = this.fetchImpl;
    const binUrl = `${this.baseUrl}${entry.bin}`;
    const atlasUrls = entry.atlases.map((name) => `${this.baseUrl}${name}`);

    const promise = (async () => {
      const createdTextures: THREE.Texture[] = [];
      const createdGeos: THREE.BufferGeometry[] = [];
      const createdMats: THREE.MeshStandardMaterial[] = [];

      const disposeDraft = () => {
        for (const g of createdGeos) g.dispose();
        for (const m of createdMats) m.dispose();
        for (const t of createdTextures) t.dispose();
      };

      try {
        const [binRes, atlasResults] = await Promise.all([
          fetchFn(binUrl, { signal: ac.signal }).then((r) => (r.ok ? r.arrayBuffer() : null)),
          Promise.all(atlasUrls.map((u) => loadWebpTexture(u, fetchFn, ac.signal))),
        ]);

        for (const tex of atlasResults) {
          if (tex) createdTextures.push(tex);
        }

        const currentFlight = this.inFlight.get(chunkKey);
        if (
          this.disposed ||
          ac.signal.aborted ||
          !currentFlight ||
          currentFlight.token !== token ||
          this.attached.has(chunkKey) ||
          !binRes
        ) {
          disposeDraft();
          return;
        }

        const submeshes = parseLod2Binary(binRes);
        if (submeshes.length === 0) {
          disposeDraft();
          return;
        }

        const chunkGroup = new THREE.Group();
        chunkGroup.name = `lod2-${chunkKey}`;

        // One material per atlas slot (reused if multiple submeshes reference the same atlas)
        const matByAtlas = new Map<number, THREE.MeshStandardMaterial>();
        const getMaterialForAtlas = (atlasIdx: number): THREE.MeshStandardMaterial => {
          const cached = matByAtlas.get(atlasIdx);
          if (cached) return cached;
          const tex = atlasResults[atlasIdx] ?? null;
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            color: this.tintColor.clone(),
            roughness: 0.85,
            metalness: 0.04,
            envMapIntensity: 0.55,
            emissive: this.emissiveColor.clone(),
            emissiveMap: tex,
            emissiveIntensity: tex ? this.emissiveIntensity : 0,
          });
          matByAtlas.set(atlasIdx, mat);
          createdMats.push(mat);
          return mat;
        };

        for (let i = 0; i < submeshes.length; i++) {
          const sm = submeshes[i];
          if (sm.vertCount === 0 || sm.indexCount === 0) continue;

          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(sm.positions, 3));
          geo.setAttribute('normal', new THREE.BufferAttribute(sm.normals, 3, true));
          geo.setAttribute('uv', new THREE.BufferAttribute(sm.uvs, 2, true));
          geo.setIndex(new THREE.BufferAttribute(sm.indices, 1));
          geo.computeBoundingSphere();
          geo.computeBoundingBox();
          createdGeos.push(geo);

          const mat = getMaterialForAtlas(sm.atlasIdx);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          chunkGroup.add(mesh);
        }

        if (createdGeos.length === 0) {
          disposeDraft();
          return;
        }

        this.attached.set(chunkKey, {
          group: chunkGroup,
          geometries: createdGeos,
          materials: createdMats,
          textures: createdTextures,
        });
        this.root.add(chunkGroup);
        this.onChunkVisualAttached?.(chunkKey);
      } catch {
        disposeDraft();
      } finally {
        const cur = this.inFlight.get(chunkKey);
        if (cur && cur.token === token) {
          this.inFlight.delete(chunkKey);
        }
      }
    })();

    this.inFlight.set(chunkKey, { ac, token, promise });
    return promise;
  }

  detachChunk(chunkKey: string): void {
    const flight = this.inFlight.get(chunkKey);
    if (flight) {
      this.inFlight.delete(chunkKey);
      flight.ac.abort();
    }

    const entry = this.attached.get(chunkKey);
    if (!entry) return;

    this.attached.delete(chunkKey);
    this.root.remove(entry.group);

    for (const g of entry.geometries) g.dispose();
    for (const m of entry.materials) m.dispose();
    for (const t of entry.textures) t.dispose();
  }

  private recomputeMoodColors(): void {
    const snow = Math.max(0, Math.min(1, this.moodSnowFactor));
    if (this.moodIsNight) {
      // Cool dim dusk-blue with subtle self-luminance floor via emissiveMap so real facades stay legible
      this.tintColor.setHex(0x8298ba);
      this.emissiveColor.setHex(0x4a6084);
      this.emissiveIntensity = 0.28 + snow * 0.06;
    } else if (this.moodIsGolden) {
      // Warm late-afternoon Montreal golden glow
      this.tintColor.setHex(0xffe9cf);
      this.emissiveColor.setHex(0x422a16);
      this.emissiveIntensity = 0.06;
    } else {
      // Crisp daylight with subtle cool winter lift under snow
      this.tintColor.setHex(0xffffff);
      if (snow > 0.01) {
        this.tintColor.lerp(new THREE.Color(0xf2f6fc), snow * 0.35);
      }
      this.emissiveColor.setHex(0x000000);
      this.emissiveIntensity = 0;
    }
  }

  updateMood(isNight: boolean, isGolden: boolean, snowFactor: number): void {
    if (this.disposed) return;
    if (
      this.moodIsNight === isNight &&
      this.moodIsGolden === isGolden &&
      Math.abs(this.moodSnowFactor - snowFactor) < 0.02
    ) {
      return;
    }

    this.moodIsNight = isNight;
    this.moodIsGolden = isGolden;
    this.moodSnowFactor = snowFactor;
    this.recomputeMoodColors();

    for (const entry of this.attached.values()) {
      for (let i = 0; i < entry.materials.length; i++) {
        const mat = entry.materials[i];
        mat.color.copy(this.tintColor);
        mat.emissive.copy(this.emissiveColor);
        mat.emissiveIntensity = mat.emissiveMap ? this.emissiveIntensity : 0;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const flight of this.inFlight.values()) {
      flight.ac.abort();
    }
    this.inFlight.clear();

    for (const key of Array.from(this.attached.keys())) {
      this.detachChunk(key);
    }

    this.index = null;
    this._isLoaded = false;
  }
}
