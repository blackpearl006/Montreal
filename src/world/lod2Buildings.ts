import * as THREE from 'three';
import { createLod2FacadeMaterial, updateFacadeMood } from './facades/index';

export const LOD2_MAGIC = 0x32444f4c; // "LOD2" little-endian
export const LOD2_SUBMESH_WALL = 0;
export const LOD2_SUBMESH_ROOF = 1;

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

export interface Lod2FacadeMoodInput {
  isNight: boolean;
  isGolden: boolean;
  snowFactor: number;
  isBlueHour?: boolean;
  isRain?: boolean;
}

export interface Lod2FacadeProvider {
  createLod2FacadeMaterial?: (opts?: {
    side?: THREE.Side;
    surface?: 'auto' | 'wall' | 'roof';
    useEncodedBuildingUv?: boolean;
  }) => THREE.MeshStandardMaterial;
  updateFacadeMood?: (mood: Lod2FacadeMoodInput) => void;
}

export interface Lod2BuildingManagerOptions {
  fetchImpl?: typeof fetch;
  onChunkVisualAttached?: (chunkKey: string) => void;
  facadeProvider?: Lod2FacadeProvider | null;
  maxConcurrentLoads?: number;
}

interface AttachedLod2Chunk {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
}

interface InFlightLod2Load {
  ac: AbortController;
  token: number;
  promise: Promise<void>;
}

interface QueuedLod2Load {
  chunkKey: string;
  token: number;
  resolve: () => void;
  promise: Promise<void>;
}

const CHUNK_SIZE_M = 600;
const DEFAULT_MAX_CONCURRENT_LOADS = 3;

// Runtime safety exclusions (mirrored in scripts/build_lod2_chunks.py and chunkBuffers.ts)
// Only evaluated for chunks whose 600x600 bounds actually intersect an exclusion zone.
const HERO_EXCL_AABB: ReadonlyArray<readonly [number, number, number, number]> = [
  [161, -391, 397, -154],    // Complexe Desjardins full block (all 3 towers + mall podium)
  [-892, 816, -810, 892],    // Concordia Hall Building
  [1430, -520, 1620, -290],  // La Grande Roue + Bassin Bonsecours + Voiles en Voiles
  [1228, -60, 1340, 110],    // Montreal Science Centre & IMAX pier (incl. west severed stub at x=1231..1244)
  [1630, -835, 1770, -640],  // Tour de l'Horloge & Plage de l'Horloge
  [1835, 455, 1995, 695],    // Habitat 67
];

const HERO_EXCL_CIRC: ReadonlyArray<readonly [number, number, number]> = [
  [-537.3, 123.5, 22],       // McGill Roddick Gates (NEVER block hero gates & campus drive!)
  [-757.0, -21.0, 44],       // McGill Arts Building
  [-717.8, 22.2, 24],        // McGill Lower Campus Drive plaza
  [-851.4, 854.1, 44],       // Concordia Hall Building
  [-802.1, 1046.8, 38],      // Concordia EV Building
  [-868.2, 1079.7, 35],      // Concordia JMSB (MB)
  [-1540.9, 150.0, 46],      // Chalet du Mont-Royal & Belvédère
  [-1544.8, -433.4, 22],     // Mount Royal Cross
  [2824.0, -1011.0, 52],     // La Biosphère
  [1138.3, 1232.4, 46],      // Farine Five Roses
];

const DEFAULT_FACADE_PROVIDER: Lod2FacadeProvider = {
  createLod2FacadeMaterial,
  updateFacadeMood,
};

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

function chunkMayIntersectHeroExclusion(chunkKey: string): boolean {
  const sep = chunkKey.indexOf('_');
  if (sep < 0) return true;
  const gx = Number(chunkKey.slice(0, sep));
  const gz = Number(chunkKey.slice(sep + 1));
  if (!Number.isFinite(gx) || !Number.isFinite(gz)) return true;

  // Pad by 80 m to cover buildings near chunk borders
  const pad = 80;
  const cMinX = gx * CHUNK_SIZE_M - pad;
  const cMaxX = (gx + 1) * CHUNK_SIZE_M + pad;
  const cMinZ = gz * CHUNK_SIZE_M - pad;
  const cMaxZ = (gz + 1) * CHUNK_SIZE_M + pad;

  for (let i = 0; i < HERO_EXCL_AABB.length; i++) {
    const [minX, minZ, maxX, maxZ] = HERO_EXCL_AABB[i];
    if (cMaxX >= minX && cMinX <= maxX && cMaxZ >= minZ && cMinZ <= maxZ) {
      return true;
    }
  }
  for (let i = 0; i < HERO_EXCL_CIRC.length; i++) {
    const [ex, ez, er] = HERO_EXCL_CIRC[i];
    if (cMaxX >= ex - er && cMinX <= ex + er && cMaxZ >= ez - er && cMinZ <= ez + er) {
      return true;
    }
  }
  return false;
}

function filterSubmeshIndices(sm: ParsedLod2Submesh): Uint32Array {
  const pos = sm.positions;
  const idx = sm.indices;
  const out = new Uint32Array(idx.length);
  let write = 0;

  for (let t = 0; t + 2 < idx.length; t += 3) {
    const ia = idx[t];
    const ib = idx[t + 1];
    const ic = idx[t + 2];
    const a = ia * 3;
    const b = ib * 3;
    const c = ic * 3;
    const cx = (pos[a] + pos[b] + pos[c]) / 3;
    const cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;

    let skip = false;
    for (let e = 0; e < HERO_EXCL_AABB.length; e++) {
      const [minX, minZ, maxX, maxZ] = HERO_EXCL_AABB[e];
      if (cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ) {
        skip = true;
        break;
      }
    }
    if (!skip) {
      for (let e = 0; e < HERO_EXCL_CIRC.length; e++) {
        const [ex, ez, er] = HERO_EXCL_CIRC[e];
        const dx = cx - ex;
        const dz = cz - ez;
        if (dx * dx + dz * dz < er * er) {
          skip = true;
          break;
        }
      }
    }
    if (!skip) {
      out[write++] = ia;
      out[write++] = ib;
      out[write++] = ic;
    }
  }
  return write === idx.length ? idx : out.subarray(0, write);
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

/**
 * Streams and manages official City of Montréal LOD2 3D buildings
 * (`public/lod2/index.json`, `{key}.bin`) using architectural PBR + interior-mapping shaders
 * (auto-binding `src/world/facades/index.ts` when available, with a matching standalone PBR
 * fallback), progressive concurrency-throttled streaming, and deterministic GPU disposal.
 */
export class Lod2BuildingManager {
  readonly root = new THREE.Group();

  private readonly fetchImpl: typeof fetch | null;
  private readonly onChunkVisualAttached?: (chunkKey: string) => void;
  private readonly facadeProvider: Lod2FacadeProvider | null;
  private readonly maxConcurrentLoads: number;
  private readonly archUniforms = {
    uLod2Glow: { value: 0.0 },
    uLod2Snow: { value: 0.0 },
  };

  private baseUrl = './lod2/';
  private index: Lod2Index | null = null;
  private indexPromise: Promise<void> | null = null;
  private _isLoaded = false;

  // Persistent shared PBR materials reused across all attached LOD2 chunks (zero per-chunk shader compile!)
  private sharedWallMat: THREE.MeshStandardMaterial | null = null;
  private sharedRoofMat: THREE.MeshStandardMaterial | null = null;
  private sharedAutoMat: THREE.MeshStandardMaterial | null = null;

  private readonly attached = new Map<string, AttachedLod2Chunk>();
  private readonly inFlight = new Map<string, InFlightLod2Load>();
  private readonly loadQueue: QueuedLod2Load[] = [];
  private nextToken = 1;
  private disposed = false;

  // Shared mood state applied to live LOD2 architectural shaders
  private moodIsNight = false;
  private moodIsGolden = false;
  private moodSnowFactor = 0;

  constructor(opts?: Lod2BuildingManagerOptions) {
    this.root.name = 'lod2-buildings';
    this.fetchImpl =
      opts?.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    this.onChunkVisualAttached = opts?.onChunkVisualAttached;
    this.facadeProvider =
      opts?.facadeProvider !== undefined ? opts.facadeProvider : DEFAULT_FACADE_PROVIDER;
    this.maxConcurrentLoads = Math.max(1, opts?.maxConcurrentLoads ?? DEFAULT_MAX_CONCURRENT_LOADS);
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

  private getSharedMaterial(surface: 'wall' | 'roof' | 'auto'): THREE.MeshStandardMaterial {
    if (surface === 'wall' && this.sharedWallMat) return this.sharedWallMat;
    if (surface === 'roof' && this.sharedRoofMat) return this.sharedRoofMat;
    if (surface === 'auto' && this.sharedAutoMat) return this.sharedAutoMat;

    const extCreate = this.facadeProvider?.createLod2FacadeMaterial;
    if (typeof extCreate === 'function') {
      // CityGML LOD2 shells contain occasional inverted face windings and open party walls
      // (especially around Old Montreal / Old Port); DoubleSide + gl_FrontFacing normal flip
      // renders every wall & roof solidly without z-fighting on closed boxes.
      const mat = extCreate({
        side: THREE.DoubleSide,
        surface,
        useEncodedBuildingUv: surface === 'wall',
      });
      if (surface === 'wall') this.sharedWallMat = mat;
      else if (surface === 'roof') this.sharedRoofMat = mat;
      else this.sharedAutoMat = mat;
      return mat;
    }

    const mat = this.createStandaloneMaterial(surface);
    if (surface === 'wall') this.sharedWallMat = mat;
    else if (surface === 'roof') this.sharedRoofMat = mat;
    else this.sharedAutoMat = mat;
    return mat;
  }

  /**
   * Standalone architectural PBR + 3D interior-mapping shader used when `src/world/facades`
   * is not yet mounted; automatically deferred to `createLod2FacadeMaterial` once merged.
   */
  private createStandaloneMaterial(surface: 'wall' | 'roof' | 'auto'): THREE.MeshStandardMaterial {
    const isRoofOnly = surface === 'roof';
    const isWallOnly = surface === 'wall';
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: isRoofOnly ? 0.84 : 0.74,
      metalness: isRoofOnly ? 0.08 : 0.12,
      envMapIntensity: isRoofOnly ? 0.68 : 1.05,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0x000000),
    });

    mat.customProgramCacheKey = () => `mtl-lod2-arch-pbr-v4-${surface}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uLod2Glow = this.archUniforms.uLod2Glow;
      shader.uniforms.uLod2Snow = this.archUniforms.uLod2Snow;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vL2World;
varying vec3 vL2Norm;
varying vec2 vL2Meta;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vL2World = (modelMatrix * vec4(transformed, 1.0)).xyz;
vL2Norm = normalize(mat3(modelMatrix) * normal);
vL2Meta = uv;`,
        );

      const surfaceModeDefine = isRoofOnly
        ? '#define LOD2_SURFACE_ROOF 1\n'
        : isWallOnly
          ? '#define LOD2_SURFACE_WALL 1\n'
          : '#define LOD2_SURFACE_AUTO 1\n';

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
${surfaceModeDefine}
uniform float uLod2Glow;
uniform float uLod2Snow;
varying vec3 vL2World;
varying vec3 vL2Norm;
varying vec2 vL2Meta;
// Fast ALU hash (zero trig sin() for high mobile/desktop fps)
float l2Hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float l2Noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(l2Hash(i), l2Hash(i + vec2(1.0, 0.0)), f.x),
    mix(l2Hash(i + vec2(0.0, 1.0)), l2Hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float l2GlassMask = 0.0;
float l2IsRoof = 0.0;
{
  vec3 nrm = normalize(vL2Norm);
  if (!gl_FrontFacing) nrm = -nrm;
  float upAmt = clamp(nrm.y, 0.0, 1.0);
  #ifdef LOD2_SURFACE_ROOF
    l2IsRoof = 1.0;
  #elif defined(LOD2_SURFACE_WALL)
    l2IsRoof = 0.0;
  #else
    l2IsRoof = step(0.55, upAmt);
  #endif

  float bSeed = floor(vL2Meta.x * 65535.0 + 0.5) / 65535.0;
  float hEnc = vL2Meta.y * 64.0;
  // Detect tall skyscrapers (>64m) where uv.y clamps at 1.0 on upper vertices:
  // if d(hEnc)/d(worldY) < 0.85 or hEnc > 60.0, use exact worldY so floors never stretch!
  float dwy = abs(dFdy(vL2World.y));
  float dhe = abs(dFdy(hEnc));
  bool tallClamped = (hEnc > 60.0) || (dwy > 0.002 && dhe < dwy * 0.82);
  float hAbove = tallClamped ? max(4.2, vL2World.y) : hEnc;
  #ifdef LOD2_SURFACE_AUTO
    bSeed = l2Hash(floor(vL2World.xz * 0.04));
    hAbove = max(0.0, vL2World.y - 12.0);
  #endif

  if (l2IsRoof > 0.5) {
    // Authentic Montreal pitched slate / standing-seam mansard / flat tar-gravel roofs
    float isSteep = 1.0 - smoothstep(0.72, 0.92, upAmt);
    vec2 rCoord = abs(nrm.x) > abs(nrm.z) ? vL2World.zy : vL2World.xy;
    float grain = l2Noise(vL2World.xz * 0.55) * 0.16;
    float seam = step(0.90, fract(rCoord.x * 1.15)) * 0.12;
    float shingleRow = step(0.86, fract(rCoord.y * 2.6)) * 0.10;
    vec3 flatRoof = vec3(0.24, 0.25, 0.27) * (0.88 + grain);
    // Occasional patinated copper / zinc mansard accents on heritage buildings
    bool copperRoof = (bSeed > 0.66 && bSeed < 0.72);
    vec3 slateBase = copperRoof
      ? vec3(0.24, 0.38, 0.34)
      : mix(vec3(0.18, 0.20, 0.24), vec3(0.29, 0.28, 0.30), fract(bSeed * 11.3));
    vec3 pitchedRoof = slateBase * (1.0 - seam - shingleRow) * (0.93 + 0.14 * grain);
    vec3 roofCol = mix(flatRoof, pitchedRoof, isSteep);
    float snowMask = uLod2Snow * mix(0.85, 0.35, isSteep) * smoothstep(0.20, 0.82, upAmt);
    diffuseColor.rgb = mix(roofCol, vec3(0.91, 0.94, 0.97), clamp(snowMask, 0.0, 0.95));
  } else {
    // Wall triplanar coordinates anchored to building street grade via hAbove
    bool xMajor = abs(nrm.x) > abs(nrm.z);
    float uCoord = xMajor ? vL2World.z : vL2World.x;
    float vCoord = hAbove;
    float isStorefront = step(hAbove, 3.85) * step(0.18, fract(bSeed * 7.1)) * (tallClamped ? 0.0 : 1.0);
    float isGlassTower = step(0.72, bSeed);
    float isGreystone = step(0.37, bSeed) * (1.0 - isGlassTower);

    // Bay & floor grid (authentic 3.25m storey height, 2.75-3.45m bay spacing)
    float bayW = mix(2.75, 3.45, fract(bSeed * 5.3));
    float floorH = isGlassTower > 0.5 ? 3.55 : 3.25;
    float upperY = max(0.0, hAbove - 3.85);
    float localY = isStorefront > 0.5 ? (hAbove / 3.85) : fract(upperY / floorH);
    float floorIdx = isStorefront > 0.5 ? 0.0 : (1.0 + floor(upperY / floorH));
    float bayIdx = floor(uCoord / bayW);
    float bx = fract(uCoord / bayW);
    float by = localY;

    // Window opening bounds per architectural style
    float wMinX = isGlassTower > 0.5 ? 0.06 : (isStorefront > 0.5 ? 0.08 : 0.21);
    float wMaxX = 1.0 - wMinX;
    float wMinY = isGlassTower > 0.5 ? 0.24 : (isStorefront > 0.5 ? 0.14 : 0.26);
    float wMaxY = isGlassTower > 0.5 ? 0.93 : (isStorefront > 0.5 ? 0.86 : 0.83);

    float inWin = step(wMinX, bx) * step(bx, wMaxX) * step(wMinY, by) * step(by, wMaxY);
    vec2 winUv = clamp(vec2((bx - wMinX) / max(0.01, wMaxX - wMinX), (by - wMinY) / max(0.01, wMaxY - wMinY)), 0.0, 1.0);

    // Frame & mullions inside window opening
    float frameX = step(winUv.x, 0.065) + step(0.935, winUv.x);
    float frameY = step(winUv.y, 0.06) + step(0.94, winUv.y);
    float mullionV = isGlassTower > 0.5 ? step(abs(winUv.x - 0.5), 0.018) : step(abs(winUv.x - 0.5), 0.025);
    float mullionH = isStorefront > 0.5 ? step(abs(winUv.y - 0.78), 0.028) : step(abs(winUv.y - 0.52), 0.022);
    float isFrame = clamp(frameX + frameY + mullionV + mullionH, 0.0, 1.0);
    l2GlassMask = inWin * (1.0 - isFrame);

    // Masonry relief: Plateau running-bond brick vs Montreal greystone ashlar vs curtain-wall spandrel
    float toneVar = fract(bSeed * 17.3);
    vec3 masonryCol;
    if (isGlassTower > 0.5) {
      vec3 spandrel = mix(vec3(0.24, 0.27, 0.31), vec3(0.46, 0.49, 0.53), toneVar);
      float panelSeam = step(0.96, fract(uCoord / bayW)) * 0.14;
      masonryCol = spandrel * (1.0 - panelSeam);
    } else if (isGreystone > 0.5) {
      // Coursed Montreal greystone / Saint-Marc limestone ashlar
      float courseY = floor(vCoord * 2.6);
      float courseX = floor(uCoord * 1.05 + mod(courseY, 2.0) * 0.5);
      float mortarH = step(0.92, fract(vCoord * 2.6));
      float mortarV = step(0.95, fract(uCoord * 1.05 + mod(courseY, 2.0) * 0.5));
      float blockShade = 0.90 + 0.18 * l2Hash(vec2(courseX, courseY));
      vec3 stoneTint = mix(vec3(0.54, 0.52, 0.48), vec3(0.72, 0.69, 0.63), toneVar);
      masonryCol = stoneTint * blockShade * (1.0 - 0.15 * max(mortarH, mortarV));
    } else {
      // Authentic Plateau / Mile End triplex brick (terracotta, burnt sienna, brownstone, ochre)
      float bRow = floor(vCoord * 7.5);
      float bCol = floor(uCoord * 3.2 + mod(bRow, 2.0) * 0.5);
      float mH = step(0.86, fract(vCoord * 7.5));
      float mV = step(0.91, fract(uCoord * 3.2 + mod(bRow, 2.0) * 0.5));
      float bVar = 0.87 + 0.22 * l2Hash(vec2(bCol, bRow));
      vec3 brickA = vec3(0.52, 0.23, 0.17);
      vec3 brickB = vec3(0.60, 0.35, 0.21);
      vec3 brickC = vec3(0.41, 0.28, 0.22);
      vec3 brickBase = toneVar < 0.5
        ? mix(brickA, brickB, toneVar * 2.0)
        : mix(brickB, brickC, (toneVar - 0.5) * 2.0);
      vec3 mortarCol = vec3(0.62, 0.59, 0.54);
      masonryCol = mix(brickBase * bVar, mortarCol, max(mH, mV) * 0.38);
    }

    // Storefront dark charcoal / painted timber commercial ground floor
    if (isStorefront > 0.5 && isGlassTower < 0.5) {
      vec3 shopTrim = mix(vec3(0.16, 0.18, 0.21), vec3(0.24, 0.19, 0.16), fract(bSeed * 13.7));
      masonryCol = mix(masonryCol, shopTrim, 0.78);
    }

    // Dressed stone sills, lintels & floor stringcourse bands
    float sill = step(wMinX - 0.03, bx) * step(bx, wMaxX + 0.03) * step(wMinY - 0.055, by) * step(by, wMinY);
    float lintel = step(wMinX - 0.02, bx) * step(bx, wMaxX + 0.02) * step(wMaxY, by) * step(by, wMaxY + 0.065);
    float band = step(0.955, by) * (1.0 - isGlassTower);
    vec3 trimStone = vec3(0.73, 0.70, 0.64);
    masonryCol = mix(masonryCol, trimStone, clamp((sill + lintel) * (1.0 - isGlassTower) * 0.78 + band * 0.32, 0.0, 0.85));

    // Ground-level sidewalk splash AO + subtle macro weathering
    float groundAo = mix(0.72, 1.0, smoothstep(0.0, 1.8, hAbove));
    float macroDirt = 0.91 + 0.14 * l2Noise(vec2(uCoord, vCoord) * 0.09);
    masonryCol *= groundAo * macroDirt;

    // 3D Interior-mapping window depth (view-dependent room parallax!)
    vec2 roomCell = vec2(bayIdx, floorIdx);
    float rHash = l2Hash(roomCell + floor(bSeed * 100.0));
    vec3 viewToSurf = normalize(vL2World - cameraPosition);
    vec3 tRight = xMajor ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    float vx = dot(viewToSurf, tRight);
    float vy = viewToSurf.y;
    float vz = max(0.22, abs(dot(viewToSurf, nrm)));
    vec2 parallax = vec2(vx, vy) / vz * 0.32;
    vec2 roomUv = clamp(winUv + parallax, 0.0, 1.0);

    // Subtle interior room ceiling/wall/floor shading + Venetian blinds / curtains
    float blindCut = 0.20 + 0.45 * fract(rHash * 7.3);
    float hasBlind = step(0.42, fract(rHash * 3.7)) * step(1.0 - blindCut, winUv.y);
    float backWallShade = mix(0.24, 0.54, smoothstep(0.10, 0.90, roomUv.y));
    vec3 roomTint = mix(vec3(0.25, 0.30, 0.37), vec3(0.46, 0.41, 0.34), fract(rHash * 5.9));
    vec3 interiorCol = roomTint * backWallShade;
    interiorCol = mix(interiorCol, vec3(0.76, 0.73, 0.68) * 0.58, hasBlind * 0.74);
    // Fresnel grazing sky reflection tint on glass
    float fresnel = pow(1.0 - clamp(abs(dot(-viewToSurf, nrm)), 0.0, 1.0), 2.6);
    vec3 skyRefl = mix(vec3(0.32, 0.42, 0.54), vec3(0.64, 0.74, 0.85), fresnel);
    vec3 glassCol = mix(interiorCol, skyRefl, clamp(0.32 + fresnel * 0.54, 0.0, 0.88));

    vec3 frameCol = isGlassTower > 0.5 ? vec3(0.18, 0.21, 0.25) : mix(vec3(0.15, 0.16, 0.18), vec3(0.82, 0.80, 0.76), step(0.55, fract(bSeed * 9.1)));
    vec3 winTotal = mix(glassCol, frameCol, isFrame);
    diffuseColor.rgb = mix(masonryCol, winTotal, inWin);
  }
}`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.12, l2GlassMask);`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.32, l2GlassMask);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
if (l2GlassMask > 0.25 && uLod2Glow > 0.01) {
  vec3 nrmE = normalize(vL2Norm);
  if (!gl_FrontFacing) nrmE = -nrmE;
  bool xMajorE = abs(nrmE.x) > abs(nrmE.z);
  float uCoordE = xMajorE ? vL2World.z : vL2World.x;
  float bSeedE = floor(vL2Meta.x * 65535.0 + 0.5) / 65535.0;
  float hAboveE = vL2Meta.y > 0.94 ? max(4.2, vL2World.y) : (vL2Meta.y * 64.0);
  float isGlassE = step(0.72, bSeedE);
  float bayWE = mix(2.75, 3.45, fract(bSeedE * 5.3));
  float floorHE = isGlassE > 0.5 ? 3.55 : 3.25;
  float floorIdxE = hAboveE < 3.85 ? 0.0 : (1.0 + floor((hAboveE - 3.85) / floorHE));
  vec2 cellE = vec2(floor(uCoordE / bayWE), floorIdxE);
  float r = l2Hash(cellE + floor(bSeedE * 100.0));
  float lit = step(hAboveE < 3.85 ? 0.30 : 0.46, r);
  vec3 warm = mix(vec3(1.0, 0.74, 0.38), vec3(0.78, 0.88, 1.0), step(0.84, r));
  totalEmissiveRadiance += warm * l2GlassMask * lit * uLod2Glow * 0.72;
}`,
        );
    };

    return mat;
  }

  attachChunk(chunkKey: string): Promise<void> {
    if (this.disposed || !this.fetchImpl || this.attached.has(chunkKey)) {
      return Promise.resolve();
    }
    const entry = this.index?.chunks?.[chunkKey];
    if (!entry) return Promise.resolve();

    const existingFlight = this.inFlight.get(chunkKey);
    if (existingFlight) return existingFlight.promise;

    const existingQueued = this.loadQueue.find((q) => q.chunkKey === chunkKey);
    if (existingQueued) return existingQueued.promise;

    const token = this.nextToken++;
    let resolveQueued!: () => void;
    const queuedPromise = new Promise<void>((res) => {
      resolveQueued = res;
    });

    this.loadQueue.push({
      chunkKey,
      token,
      resolve: resolveQueued,
      promise: queuedPromise,
    });
    this.pumpQueue();
    return queuedPromise;
  }

  private pumpQueue(): void {
    if (this.disposed || !this.fetchImpl) return;

    while (this.inFlight.size < this.maxConcurrentLoads && this.loadQueue.length > 0) {
      const next = this.loadQueue.shift()!;
      if (this.disposed || this.attached.has(next.chunkKey)) {
        next.resolve();
        continue;
      }
      const entry = this.index?.chunks?.[next.chunkKey];
      if (!entry) {
        next.resolve();
        continue;
      }
      this.startChunkLoad(next.chunkKey, entry, next.token, next.resolve);
    }
  }

  private startChunkLoad(
    chunkKey: string,
    entry: Lod2ChunkIndexEntry,
    token: number,
    onSettled: () => void,
  ): void {
    const fetchFn = this.fetchImpl!;
    const ac = new AbortController();
    const binUrl = `${this.baseUrl}${entry.bin}`;
    const isV2 = (this.index?.version ?? 1) >= 2;
    const needsHeroFilter = chunkMayIntersectHeroExclusion(chunkKey);

    const promise = (async () => {
      const createdGeos: THREE.BufferGeometry[] = [];
      const disposeDraft = () => {
        for (const g of createdGeos) g.dispose();
      };

      try {
        const binRes = await fetchFn(binUrl, { signal: ac.signal }).then((r) =>
          r.ok ? r.arrayBuffer() : null,
        );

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

        // Yield once before GPU buffer build when multiple chunks stream in parallel on browser
        if (typeof window !== 'undefined' && typeof setTimeout === 'function' && this.attached.size > 0) {
          await new Promise<void>((r) => setTimeout(r, 0));
          const postYieldFlight = this.inFlight.get(chunkKey);
          if (
            this.disposed ||
            ac.signal.aborted ||
            !postYieldFlight ||
            postYieldFlight.token !== token ||
            this.attached.has(chunkKey)
          ) {
            disposeDraft();
            return;
          }
        }

        const chunkGroup = new THREE.Group();
        chunkGroup.name = `lod2-${chunkKey}`;

        for (let i = 0; i < submeshes.length; i++) {
          const sm = submeshes[i];
          if (sm.vertCount === 0 || sm.indexCount === 0) continue;

          const indices = needsHeroFilter ? filterSubmeshIndices(sm) : sm.indices;
          if (indices.length === 0) continue;

          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(sm.positions, 3));
          geo.setAttribute('normal', new THREE.BufferAttribute(sm.normals, 3, true));
          geo.setAttribute('uv', new THREE.BufferAttribute(sm.uvs, 2, true));
          geo.setIndex(new THREE.BufferAttribute(indices, 1));
          geo.computeBoundingSphere();
          geo.computeBoundingBox();
          createdGeos.push(geo);

          const surface: 'wall' | 'roof' | 'auto' = isV2
            ? sm.atlasIdx === LOD2_SUBMESH_ROOF
              ? 'roof'
              : 'wall'
            : 'auto';
          const mat = this.getSharedMaterial(surface);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = surface !== 'roof';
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
        onSettled();
        this.pumpQueue();
      }
    })();

    this.inFlight.set(chunkKey, { ac, token, promise });
  }

  detachChunk(chunkKey: string): void {
    for (let i = this.loadQueue.length - 1; i >= 0; i--) {
      if (this.loadQueue[i].chunkKey === chunkKey) {
        const removed = this.loadQueue.splice(i, 1)[0];
        removed.resolve();
      }
    }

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
    this.archUniforms.uLod2Glow.value = isNight ? 1.0 : isGolden ? 0.45 : 0.0;
    this.archUniforms.uLod2Snow.value = Math.max(0, Math.min(1, snowFactor));
    this.facadeProvider?.updateFacadeMood?.({
      isNight,
      isGolden,
      snowFactor: this.archUniforms.uLod2Snow.value,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    while (this.loadQueue.length > 0) {
      this.loadQueue.shift()!.resolve();
    }

    for (const flight of this.inFlight.values()) {
      flight.ac.abort();
    }
    this.inFlight.clear();

    for (const key of Array.from(this.attached.keys())) {
      this.detachChunk(key);
    }

    this.sharedWallMat?.dispose();
    this.sharedWallMat = null;
    this.sharedRoofMat?.dispose();
    this.sharedRoofMat = null;
    this.sharedAutoMat?.dispose();
    this.sharedAutoMat = null;

    this.index = null;
    this._isLoaded = false;
  }
}
