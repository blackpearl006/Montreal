import * as THREE from 'three';

export const SKYLINE_MAGIC = 0x594b534d; // "MSKY" little-endian
export const SKYLINE_VERSION = 1;
export const SKYLINE_MASK_SIZE = 16;
export const SKYLINE_MASK_OFFSET = 8; // maps chunk grid [-8..+7] -> [0..15]
export const SKYLINE_OUTER_CHUNK = 127;

const HEADER_BYTES = 32;
const OBB_STRIDE = 28;
const POLY_VERT_STRIDE = 28;
const SKIRT_VERT_STRIDE = 20;

export interface ParsedSkylineData {
  version: number;
  obbCount: number;
  polyVertCount: number;
  polyIndexCount: number;
  skirtVertCount: number;
  skirtIndexCount: number;
  realBuildingCount: number;
  /** Per-instance [cx, baseY, cz, yawRad] */
  obbOriginYaw: Float32Array;
  /** Per-instance [width, height, depth] */
  obbSize: Float32Array;
  /** Per-instance normalized RGBA: [r, g, b, styleSeedByte] */
  obbColorStyle: Uint8Array;
  /** Per-instance chunk grid [gx, gz] */
  obbChunkGrid: Float32Array;
  /** Merged real-polygon building buffers */
  polyPos: Float32Array;
  polyNorm: Float32Array;
  polyArchUv: Float32Array;
  polyColorStyle: Uint8Array;
  polyChunkGrid: Float32Array;
  polyIndices: Uint32Array;
  /** Outer horizon landmass & South Shore riverbank skirt */
  skirtPos: Float32Array;
  skirtNorm: Float32Array;
  skirtColor: Float32Array;
  skirtIndices: Uint32Array;
}

export interface SkylineBackdropOptions {
  /** URL to baked `montreal_skyline.bin` (default: `./data/montreal_skyline.bin`). */
  url?: string;
  /** Optional custom fetch implementation (handy in headless/Node tests). */
  fetchImpl?: typeof fetch;
}

function resolveSkylineUrl(url: string): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(url, document.baseURI).href;
    } catch {
      // Fallback to raw path
    }
  }
  return url;
}

function srgbByteToLinear(v: number): number {
  const c = v / 255;
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

/**
 * Parse `public/data/montreal_skyline.bin` (`MSKY` v1) into aligned typed arrays ready
 * for 3-draw-call GPU upload (`InstancedBufferGeometry` OBBs + merged real-polygon towers
 * + outer horizon landmass skirt).
 */
export function parseSkylineBinary(buffer: ArrayBuffer): ParsedSkylineData | null {
  if (buffer.byteLength < HEADER_BYTES) return null;
  const view = new DataView(buffer);

  const magic = view.getUint32(0, true);
  if (magic !== SKYLINE_MAGIC) return null;

  const version = view.getUint32(4, true);
  if (version !== SKYLINE_VERSION) return null;

  const obbCount = view.getUint32(8, true);
  const polyVertCount = view.getUint32(12, true);
  const polyIndexCount = view.getUint32(16, true);
  const skirtVertCount = view.getUint32(20, true);
  const skirtIndexCount = view.getUint32(24, true);
  const realBuildingCount = view.getUint32(28, true);

  const expectedBytes =
    HEADER_BYTES +
    obbCount * OBB_STRIDE +
    polyVertCount * POLY_VERT_STRIDE +
    polyIndexCount * 4 +
    skirtVertCount * SKIRT_VERT_STRIDE +
    skirtIndexCount * 4;

  if (buffer.byteLength < expectedBytes) return null;

  // 1. Unpack OBB instances (28 bytes each)
  const obbOriginYaw = new Float32Array(obbCount * 4);
  const obbSize = new Float32Array(obbCount * 3);
  const obbColorStyle = new Uint8Array(obbCount * 4);
  const obbChunkGrid = new Float32Array(obbCount * 2);

  let off = HEADER_BYTES;
  const yawScale = Math.PI / 32767;
  for (let i = 0; i < obbCount; i++) {
    const cx = view.getFloat32(off, true);
    const cz = view.getFloat32(off + 4, true);
    const baseY = view.getFloat32(off + 8, true);
    const h = view.getUint16(off + 12, true) * 0.05;
    const w = view.getUint16(off + 14, true) * 0.05;
    const d = view.getUint16(off + 16, true) * 0.05;
    const yaw = view.getInt16(off + 18, true) * yawScale;
    const gx = view.getInt8(off + 20);
    const gz = view.getInt8(off + 21);
    const r = view.getUint8(off + 22);
    const g = view.getUint8(off + 23);
    const b = view.getUint8(off + 24);
    const styleSeed = view.getUint8(off + 25);
    off += OBB_STRIDE;

    const i4 = i * 4;
    const i3 = i * 3;
    const i2 = i * 2;
    obbOriginYaw[i4] = cx;
    obbOriginYaw[i4 + 1] = baseY;
    obbOriginYaw[i4 + 2] = cz;
    obbOriginYaw[i4 + 3] = yaw;

    obbSize[i3] = w;
    obbSize[i3 + 1] = h;
    obbSize[i3 + 2] = d;

    obbColorStyle[i4] = r;
    obbColorStyle[i4 + 1] = g;
    obbColorStyle[i4 + 2] = b;
    obbColorStyle[i4 + 3] = styleSeed;

    obbChunkGrid[i2] = gx;
    obbChunkGrid[i2 + 1] = gz;
  }

  // 2. Unpack merged real-polygon tall & complex buildings (28 bytes/vert + uint32 indices)
  const polyPos = new Float32Array(polyVertCount * 3);
  const polyNorm = new Float32Array(polyVertCount * 3);
  const polyArchUv = new Float32Array(polyVertCount * 2);
  const polyColorStyle = new Uint8Array(polyVertCount * 4);
  const polyChunkGrid = new Float32Array(polyVertCount * 2);

  const inv127 = 1 / 127;
  for (let i = 0; i < polyVertCount; i++) {
    const x = view.getFloat32(off, true);
    const y = view.getFloat32(off + 4, true);
    const z = view.getFloat32(off + 8, true);
    const nx = view.getInt8(off + 12) * inv127;
    const ny = view.getInt8(off + 13) * inv127;
    const nz = view.getInt8(off + 14) * inv127;
    const styleSeed = view.getUint8(off + 15);
    const uM = view.getInt16(off + 16, true) * 0.1;
    const vM = view.getInt16(off + 18, true) * 0.1;
    const r = view.getUint8(off + 20);
    const g = view.getUint8(off + 21);
    const b = view.getUint8(off + 22);
    const gx = view.getInt8(off + 23);
    const gz = view.getInt8(off + 24);
    off += POLY_VERT_STRIDE;

    const i3 = i * 3;
    const i2 = i * 2;
    const i4 = i * 4;
    polyPos[i3] = x;
    polyPos[i3 + 1] = y;
    polyPos[i3 + 2] = z;

    const nLen = Math.hypot(nx, ny, nz) || 1;
    polyNorm[i3] = nx / nLen;
    polyNorm[i3 + 1] = ny / nLen;
    polyNorm[i3 + 2] = nz / nLen;

    polyArchUv[i2] = uM;
    polyArchUv[i2 + 1] = vM;

    polyColorStyle[i4] = r;
    polyColorStyle[i4 + 1] = g;
    polyColorStyle[i4 + 2] = b;
    polyColorStyle[i4 + 3] = styleSeed;

    polyChunkGrid[i2] = gx;
    polyChunkGrid[i2 + 1] = gz;
  }

  const polyIndices = new Uint32Array(polyIndexCount);
  for (let i = 0; i < polyIndexCount; i++) {
    polyIndices[i] = view.getUint32(off, true);
    off += 4;
  }

  // 3. Unpack outer horizon landmass & South Shore riverbank skirt (20 bytes/vert + uint32 indices)
  const skirtPos = new Float32Array(skirtVertCount * 3);
  const skirtNorm = new Float32Array(skirtVertCount * 3);
  const skirtColor = new Float32Array(skirtVertCount * 3);

  for (let i = 0; i < skirtVertCount; i++) {
    const x = view.getFloat32(off, true);
    const y = view.getFloat32(off + 4, true);
    const z = view.getFloat32(off + 8, true);
    const nx = view.getInt8(off + 12) * inv127;
    const ny = view.getInt8(off + 13) * inv127;
    const nz = view.getInt8(off + 14) * inv127;
    const r = view.getUint8(off + 16);
    const g = view.getUint8(off + 17);
    const b = view.getUint8(off + 18);
    off += SKIRT_VERT_STRIDE;

    const i3 = i * 3;
    skirtPos[i3] = x;
    skirtPos[i3 + 1] = y;
    skirtPos[i3 + 2] = z;

    const nLen = Math.hypot(nx, ny, nz) || 1;
    skirtNorm[i3] = nx / nLen;
    skirtNorm[i3 + 1] = ny / nLen;
    skirtNorm[i3 + 2] = nz / nLen;

    skirtColor[i3] = srgbByteToLinear(r);
    skirtColor[i3 + 1] = srgbByteToLinear(g);
    skirtColor[i3 + 2] = srgbByteToLinear(b);
  }

  const skirtIndices = new Uint32Array(skirtIndexCount);
  for (let i = 0; i < skirtIndexCount; i++) {
    skirtIndices[i] = view.getUint32(off, true);
    off += 4;
  }

  return {
    version,
    obbCount,
    polyVertCount,
    polyIndexCount,
    skirtVertCount,
    skirtIndexCount,
    realBuildingCount,
    obbOriginYaw,
    obbSize,
    obbColorStyle,
    obbChunkGrid,
    polyPos,
    polyNorm,
    polyArchUv,
    polyColorStyle,
    polyChunkGrid,
    polyIndices,
    skirtPos,
    skirtNorm,
    skirtColor,
    skirtIndices,
  };
}

/**
 * Unit box `[-0.5..0.5] x [0..1] x [-0.5..0.5]` with 4 side faces + 1 top roof (20 verts, 10 tris,
 * outward FrontSide winding, no bottom face). `aFaceAxis` encodes: 0 = width wall (±Z), 1 = depth
 * wall (±X), 2 = flat top roof (+Y).
 */
function createUnitBuildingInstancedGeometry(data: ParsedSkylineData): THREE.InstancedBufferGeometry {
  // 20 vertices (5 quads × 4 verts)
  const pos = new Float32Array([
    // +Z front wall (outward +Z, horizontal = width)
    -0.5, 0, 0.5,   0.5, 0, 0.5,   0.5, 1, 0.5,  -0.5, 1, 0.5,
    // -Z back wall (outward -Z, horizontal = width)
     0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, -0.5,  0.5, 1, -0.5,
    // +X right wall (outward +X, horizontal = depth)
     0.5, 0, 0.5,   0.5, 0, -0.5,  0.5, 1, -0.5,  0.5, 1, 0.5,
    // -X left wall (outward -X, horizontal = depth)
    -0.5, 0, -0.5, -0.5, 0, 0.5,  -0.5, 1, 0.5,  -0.5, 1, -0.5,
    // +Y top roof (outward +Y)
    -0.5, 1, 0.5,   0.5, 1, 0.5,   0.5, 1, -0.5, -0.5, 1, -0.5,
  ]);
  const norm = new Float32Array([
    0, 0, 1,  0, 0, 1,  0, 0, 1,  0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    1, 0, 0,  1, 0, 0,  1, 0, 0,  1, 0, 0,
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
    0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
  ]);
  const uv = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const faceAxis = new Float32Array([
    0, 0, 0, 0,
    0, 0, 0, 0,
    1, 1, 1, 1,
    1, 1, 1, 1,
    2, 2, 2, 2,
  ]);
  const idx = new Uint16Array([
    0, 1, 2,  0, 2, 3,
    4, 5, 6,  4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
    16, 17, 18, 16, 18, 19,
  ]);

  const geo = new THREE.InstancedBufferGeometry();
  geo.instanceCount = data.obbCount;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aFaceAxis', new THREE.BufferAttribute(faceAxis, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  geo.setAttribute('aInstOriginYaw', new THREE.InstancedBufferAttribute(data.obbOriginYaw, 4));
  geo.setAttribute('aInstSize', new THREE.InstancedBufferAttribute(data.obbSize, 3));
  geo.setAttribute(
    'aInstColorStyle',
    new THREE.InstancedBufferAttribute(data.obbColorStyle, 4, true),
  );
  geo.setAttribute('aChunkGrid', new THREE.InstancedBufferAttribute(data.obbChunkGrid, 2));
  return geo;
}

// ============================================================================
// Shared Procedural Distant Facade & Chunk-Mask GLSL
// ============================================================================

const CHUNK_MASK_GLSL = /* glsl */ `
uniform sampler2D uLoadedChunkMask;

float sampleSkylineChunkLoaded(vec2 chunkGrid) {
  vec2 idx = floor(chunkGrid + ${(SKYLINE_MASK_OFFSET + 0.5).toFixed(1)});
  if (idx.x < 0.0 || idx.x >= ${SKYLINE_MASK_SIZE.toFixed(1)} || idx.y < 0.0 || idx.y >= ${SKYLINE_MASK_SIZE.toFixed(1)}) {
    return 0.0;
  }
  vec2 mUv = (idx + 0.5) / ${SKYLINE_MASK_SIZE.toFixed(1)};
  return texture2D(uLoadedChunkMask, mUv).r;
}
`;

const SKYLINE_FRAG_COMMON_GLSL = /* glsl */ `
${CHUNK_MASK_GLSL}
uniform float uTwilight;
uniform vec3 uSkySunDir;

varying vec3 vSkyWorldPos;
varying vec3 vSkyWorldNorm;
varying vec2 vSkyArchUv;
varying vec3 vSkyBaseCol;
varying vec3 vSkyStyleSeed;
varying vec2 vSkyChunkGrid;
varying float vSkyChunkLoaded;
varying float vSkyRoofEdge;
varying float vSkyBldgH;

float skyHash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float skyHash3(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
}

struct SkylineSurface {
  vec3 albedo;
  vec3 emissive;
  float roughness;
  float metalness;
};

SkylineSurface evalSkylineSurface() {
  SkylineSurface outS;
  int styleId = int(floor(vSkyStyleSeed.x + 0.5));
  float roofCapFlag = vSkyStyleSeed.y;
  float bSeed = vSkyStyleSeed.z;
  vec3 wn = normalize(vSkyWorldNorm);

  // 1. Roof & sloped spire/gable surfaces (any face tilted > ~18° skyward)
  if (wn.y > 0.30) {
    // Authentic Montreal roof palette: weathered tar-gravel charcoal, warm slate, limestone deck, copper accent
    vec3 roofBase;
    if (styleId == 2 || styleId == 5) {
      roofBase = mix(vec3(0.08, 0.09, 0.11), vec3(0.13, 0.14, 0.16), bSeed);
    } else if (styleId == 1) {
      roofBase = mix(vec3(0.12, 0.13, 0.13), vec3(0.10, 0.18, 0.16), step(0.74, bSeed));
    } else if (styleId == 3) {
      roofBase = mix(vec3(0.15, 0.14, 0.13), vec3(0.11, 0.11, 0.10), bSeed);
    } else {
      roofBase = mix(vec3(0.10, 0.09, 0.08), vec3(0.15, 0.13, 0.12), bSeed);
    }

    // Subtle rooftop gravel/tar macro breakup + crisp raised parapet border
    float grain = (skyHash2(floor(vSkyWorldPos.xz * 0.22)) - 0.5) * 0.18
                + (skyHash2(floor(vSkyWorldPos.xz * 0.06)) - 0.5) * 0.12;
    float parapet = 1.0 - smoothstep(0.0, 1.35, vSkyRoofEdge);
    vec3 parapetCol = mix(vSkyBaseCol * 0.78, vec3(0.20, 0.19, 0.18), 0.35);
    outS.albedo = mix(roofBase * (1.0 + grain), parapetCol, parapet * 0.58);
    outS.roughness = 0.90;
    outS.metalness = 0.04;
    outS.emissive = vec3(0.0);
    return outS;
  }

  // 2. Vertical facade walls — procedural anti-aliased window grid, architectural detail & evening glow
  float uM = vSkyArchUv.x;
  float vDown = max(0.0, -vSkyArchUv.y); // 0 at roof eave -> increases downward to building base
  float camDist = length(vSkyWorldPos - cameraPosition);

  // Subtle vertical weathering gradient (crisp top cornice, subtly grounded street base)
  float heightNorm = clamp(1.0 - vDown / max(6.0, vSkyBldgH), 0.0, 1.0);
  float baseAO = mix(0.78, 1.04, smoothstep(0.0, 0.35, heightNorm));

  // Roofline parapet / cornice cap band (top 1.4m of every building reads sharply on skyline)
  float corniceMask = 1.0 - smoothstep(0.95, 1.85, vDown);
  // Subtle horizontal facade patina so large walls never look flat
  float wallNoise = skyHash2(floor(vec2(uM * 0.16, vDown * 0.16) + bSeed * 19.3));
  vec3 wallCol = vSkyBaseCol * baseAO * (0.93 + 0.14 * wallNoise);

  // Rooftop mechanical penthouses (roofCapFlag > 0.5) use clean louvered stone/metal trim
  if (roofCapFlag > 0.5) {
    float louver = 0.86 + 0.14 * sin(vDown * 6.5);
    outS.albedo = mix(wallCol * 0.84 * louver, wallCol * 0.96, corniceMask * 0.6);
    outS.roughness = (styleId == 2 || styleId == 5) ? 0.55 : 0.82;
    outS.metalness = (styleId == 2 || styleId == 5) ? 0.25 : 0.05;
    // Delicate crown uplight ONLY on true Downtown supertall spires (> 175m world elevation)
    float crownGlow = smoothstep(0.45, 0.98, uTwilight) * smoothstep(175.0, 225.0, vSkyWorldPos.y);
    outS.emissive = vec3(1.0, 0.84, 0.58) * crownGlow * 0.14 * (1.0 - corniceMask * 0.5);
    return outS;
  }

  bool isGlassTower = (styleId == 2);
  bool isCharcoalTower = (styleId == 5);
  bool isModernTower = (isGlassTower || isCharcoalTower);

  // Authentic Montreal floor-to-floor & bay metrics
  float fh = isModernTower ? mix(3.55, 3.95, bSeed) : (styleId == 1 || styleId == 3 ? mix(3.40, 3.75, bSeed) : mix(3.15, 3.45, bSeed));
  float bw = isGlassTower ? mix(1.85, 2.35, bSeed) : (isCharcoalTower ? mix(2.20, 2.75, bSeed) : mix(2.55, 3.15, bSeed));

  vec2 cellCoord = vec2(uM / bw, vDown / fh);
  vec2 cellId = floor(cellCoord);
  vec2 cellF = fract(cellCoord);

  // Screen-space filter width prevents moire shimmering at 1.5–7.5 km while keeping crisp bands!
  vec2 fw = fwidth(cellCoord);
  float aaX = clamp(fw.x * 1.15, 0.015, 0.45);
  float aaY = clamp(fw.y * 1.15, 0.015, 0.45);
  float distFadeFine = 1.0 - smoothstep(1800.0, 4800.0, camDist);

  float winMask = 0.0;
  float spandrelBand = 0.0;
  vec3 surfCol = wallCol;
  float rough = 0.86;
  float metal = 0.02;

  if (isModernTower) {
    // Curtain-wall glass & charcoal office towers: continuous floor ribbons + vertical mullions + structural fins
    float spandrelFrac = isGlassTower ? 0.28 : 0.36;
    float mullFrac = isGlassTower ? 0.11 : 0.18;

    float inGlassY = smoothstep(spandrelFrac - aaY, spandrelFrac + aaY, cellF.y)
                   * (1.0 - smoothstep(0.96 - aaY, 0.96 + aaY, cellF.y));
    float edgeX = min(cellF.x, 1.0 - cellF.x);
    float inGlassX = smoothstep(mullFrac * 0.5 - aaX, mullFrac * 0.5 + aaX, edgeX);

    // At far range (>2.5 km) where individual mullions sub-pixel, average gracefully into authentic ribbon windows
    float filteredX = mix(1.0 - mullFrac, inGlassX, clamp(1.0 - fw.x * 1.6, 0.0, 1.0));
    winMask = inGlassY * filteredX * (1.0 - corniceMask * 0.9);
    spandrelBand = 1.0 - inGlassY;

    // Every 4th vertical bay has a crisp structural fin/pilaster
    float finBay = step(3.5, mod(cellId.x, 4.0)) * smoothstep(0.16, 0.04, edgeX) * distFadeFine;

    // Per-suite glass variation + cool sky/sun grazing sheen
    float suiteId = floor(cellId.x * 0.5);
    float paneVar = 0.84 + 0.30 * skyHash3(vec3(suiteId, cellId.y, bSeed * 29.0));
    float blindPulled = step(0.64, skyHash3(vec3(suiteId + 7.1, cellId.y, bSeed * 13.0))) * distFadeFine;

    vec3 glassCol = isGlassTower
      ? mix(wallCol * 0.78, vec3(0.13, 0.22, 0.32), 0.50) * paneVar
      : mix(wallCol * 0.56, vec3(0.10, 0.14, 0.19), 0.50) * paneVar;
    glassCol = mix(glassCol, glassCol + vec3(0.09, 0.09, 0.08), blindPulled * 0.42);

    // Grazing sunlit sky glint on reflective glass towers (warm sunset amber during golden hour!)
    vec3 viewDir = normalize(cameraPosition - vSkyWorldPos);
    vec3 halfV = normalize(normalize(uSkySunDir) + viewDir);
    float fresnel = pow(1.0 - clamp(dot(wn, viewDir), 0.0, 1.0), 2.8);
    float goldenBand = smoothstep(0.30, 0.62, uTwilight) * (1.0 - smoothstep(0.72, 0.95, uTwilight));
    float nightDim = 1.0 - smoothstep(0.75, 0.98, uTwilight) * 0.75;
    float sunGlint = pow(max(dot(wn, halfV), 0.0), 24.0) * max(0.0, uSkySunDir.y * 1.8) * nightDim;
    vec3 skyReflect = mix(vec3(0.16, 0.26, 0.40), vec3(0.62, 0.34, 0.14), goldenBand) * nightDim;
    vec3 glintCol = mix(vec3(0.95, 0.90, 0.80), vec3(1.00, 0.62, 0.28), goldenBand);
    glassCol += skyReflect * fresnel * (isGlassTower ? 0.50 : 0.32) + glintCol * sunGlint * (isGlassTower ? 0.42 : 0.24);

    vec3 spandrelCol = isGlassTower
      ? wallCol * mix(0.92, 1.18, bSeed)
      : wallCol * mix(1.02, 1.24, bSeed);
    vec3 finCol = isGlassTower ? wallCol * 1.22 : wallCol * 0.86;

    surfCol = mix(spandrelCol, glassCol, winMask);
    surfCol = mix(surfCol, finCol, finBay * 0.75);
    // Crisp rooftop crown/parapet trim
    surfCol = mix(surfCol, spandrelCol * 1.14, corniceMask * 0.85);

    rough = mix(isGlassTower ? 0.38 : 0.58, isGlassTower ? 0.13 : 0.20, winMask);
    metal = mix(isGlassTower ? 0.24 : 0.16, isGlassTower ? 0.34 : 0.26, winMask);
  } else {
    // Authentic masonry Montreal buildings (Plateau red brick, brownstone, Old Montreal greystone, limestone)
    float padX = (styleId == 3) ? 0.18 : 0.24;
    float padTop = 0.16;
    float padBot = 0.24;

    float inWinX = smoothstep(padX - aaX, padX + aaX, cellF.x)
                 * (1.0 - smoothstep(1.0 - padX - aaX, 1.0 - padX + aaX, cellF.x));
    float inWinY = smoothstep(padTop - aaY, padTop + aaY, cellF.y)
                 * (1.0 - smoothstep(1.0 - padBot - aaY, 1.0 - padBot + aaY, cellF.y));

    // Smooth anti-aliased window density at long range so neighborhoods show authentic rhythmic texture
    float avgWin = (1.0 - 2.0 * padX) * (1.0 - padTop - padBot);
    float rawWin = inWinX * inWinY;
    float filterBlend = clamp(max(fw.x, fw.y) * 1.4, 0.0, 1.0);
    winMask = mix(rawWin, avgWin * 0.78, filterBlend * 0.82) * (1.0 - corniceMask * 0.95);

    // Subtle limestone string-course band & window lintel highlight
    float stringCourse = (1.0 - smoothstep(0.0, 0.09 + aaY, cellF.y)) * (1.0 - filterBlend * 0.7);
    vec3 trimCol = (styleId == 0 || styleId == 4) ? vec3(0.38, 0.35, 0.31) : wallCol * 1.14;

    // Dark recessed window glass with slight blue-grey sky tint
    float paneVar = 0.82 + 0.36 * skyHash3(vec3(cellId.x, cellId.y, bSeed * 37.0));
    vec3 darkGlass = vec3(0.045, 0.062, 0.082) * paneVar;

    surfCol = mix(wallCol, trimCol, stringCourse * 0.34);
    surfCol = mix(surfCol, darkGlass, winMask * 0.88);
    // Heritage roofline cornice trim
    surfCol = mix(surfCol, trimCol * 0.94, corniceMask * 0.78);

    rough = mix(0.88, 0.22, winMask);
    metal = mix(0.0, 0.14, winMask);
  }

  // 3. Twilight / Golden Hour / Blue Hour / Night illuminated windows
  // Calibrated so Golden Hour shows warm subtle amber accents (never harsh white static),
  // Blue Hour glows richly against indigo dusk, and Night sparkles like real Montréal!
  vec3 emis = vec3(0.0);
  float goldenGlow = smoothstep(0.45, 0.78, uTwilight) * 0.22;
  float nightGlow = smoothstep(0.68, 0.98, uTwilight) * 0.78;
  float glowFactor = goldenGlow + nightGlow;
  if (glowFactor > 0.005 && winMask > 0.02) {
    float roomRand = skyHash3(vec3(cellId.x + bSeed * 71.0, cellId.y, floor(vSkyWorldPos.x * 0.04) + floor(vSkyWorldPos.z * 0.04)));
    float floorActive = skyHash2(vec2(cellId.y + bSeed * 31.0, bSeed * 17.0));
    float bldgOcc = 0.65 + 0.35 * skyHash2(vec2(bSeed * 19.3, floor(vSkyWorldPos.x * 0.02)));

    // Realistic occupancy: sparser at golden hour (~14–22%), richer at blue hour & night (~24–42%)
    float duskRamp = smoothstep(0.50, 0.95, uTwilight);
    float litProb = isModernTower
      ? mix(0.10, 0.44, smoothstep(0.38, 0.86, floorActive)) * mix(0.55, 1.0, duskRamp) * bldgOcc
      : mix(0.14, 0.34, duskRamp) * bldgOcc;
    float isLit = step(1.0 - litProb, roomRand);

    // Subtle interior pane divider so lit office windows read as fine warm bands, never chunky white blocks
    float finePaneX = 1.0 - 0.30 * (1.0 - smoothstep(0.04, 0.14, min(cellF.x, 1.0 - cellF.x))) * distFadeFine;
    float finePaneY = 0.76 + 0.24 * smoothstep(0.32, 0.85, cellF.y);

    float warmth = skyHash3(vec3(cellId.x, cellId.y + 11.0, bSeed * 43.0));
    vec3 litCol = isModernTower
      ? mix(vec3(1.00, 0.76, 0.42), vec3(0.92, 0.86, 0.74), step(0.52, warmth))
      : mix(vec3(1.00, 0.62, 0.26), vec3(1.00, 0.78, 0.44), warmth);
    // Occasional soft cool-blue modern office bay on downtown glass towers at full night
    if (isGlassTower && warmth > 0.82 && duskRamp > 0.5) {
      litCol = mix(litCol, vec3(0.68, 0.80, 0.94), 0.75 * duskRamp);
    }
    float dimVar = 0.42 + 0.58 * skyHash3(vec3(cellId.x + 3.1, cellId.y + 5.7, bSeed * 53.0));
    float intensity = dimVar * (isModernTower ? 0.68 : 0.58) * finePaneX * finePaneY;
    emis = litCol * isLit * winMask * glowFactor * intensity;
  }

  outS.albedo = surfCol;
  outS.emissive = emis;
  outS.roughness = rough;
  outS.metalness = metal;
  return outS;
}
`;

function createSkylineMaterial(
  mode: 'obb' | 'poly',
  sharedUniforms: {
    uLoadedChunkMask: { value: THREE.DataTexture };
    uTwilight: { value: number };
    uSunDir: { value: THREE.Vector3 };
  },
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.06,
    envMapIntensity: 1.15,
    side: THREE.FrontSide,
  });

  mat.customProgramCacheKey = () => `mtl-skyline-${mode}-v1`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLoadedChunkMask = sharedUniforms.uLoadedChunkMask;
    shader.uniforms.uTwilight = sharedUniforms.uTwilight;
    shader.uniforms.uSkySunDir = sharedUniforms.uSunDir;

    if (mode === 'obb') {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
${CHUNK_MASK_GLSL}
attribute float aFaceAxis;
attribute vec4 aInstOriginYaw;
attribute vec3 aInstSize;
attribute vec4 aInstColorStyle;
attribute vec2 aChunkGrid;

varying vec3 vSkyWorldPos;
varying vec3 vSkyWorldNorm;
varying vec2 vSkyArchUv;
varying vec3 vSkyBaseCol;
varying vec3 vSkyStyleSeed;
varying vec2 vSkyChunkGrid;
varying float vSkyChunkLoaded;
varying float vSkyRoofEdge;
varying float vSkyBldgH;
`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
float instYaw = aInstOriginYaw.w;
float instCos = cos(instYaw);
float instSin = sin(instYaw);
objectNormal = vec3(
  normal.x * instCos + normal.z * instSin,
  normal.y,
  -normal.x * instSin + normal.z * instCos
);
vSkyWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vec3 scaledLocal = vec3(
  position.x * aInstSize.x,
  position.y * aInstSize.y,
  position.z * aInstSize.z
);
vec3 rotLocal = vec3(
  scaledLocal.x * instCos + scaledLocal.z * instSin,
  scaledLocal.y,
  -scaledLocal.x * instSin + scaledLocal.z * instCos
);
transformed = rotLocal + aInstOriginYaw.xyz;
vSkyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;

// Architectural UVs: horizontal meters along facade, vertical meters down from roof eave (0 at top, -H at base)
float spanM = aFaceAxis < 0.5 ? aInstSize.x : aInstSize.z;
vSkyArchUv = vec2(uv.x * spanM, (position.y - 1.0) * aInstSize.y);
vSkyRoofEdge = aFaceAxis > 1.5
  ? min(min(uv.x, 1.0 - uv.x) * aInstSize.x, min(uv.y, 1.0 - uv.y) * aInstSize.z)
  : 0.0;
vSkyBldgH = aInstSize.y;

// Decode sRGB color to linear & unpack exact styleId / roofCap / seed byte in vertex shader
vSkyBaseCol = pow(max(aInstColorStyle.rgb, vec3(0.0)), vec3(2.2));
float sByte = floor(aInstColorStyle.a * 255.0 + 0.5);
vSkyStyleSeed = vec3(
  mod(sByte, 8.0),
  floor(mod(sByte * 0.125, 2.0)),
  floor(sByte * 0.0625) / 15.0
);

vSkyChunkGrid = aChunkGrid;
vSkyChunkLoaded = sampleSkylineChunkLoaded(aChunkGrid);
`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
if (vSkyChunkLoaded > 0.5) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`,
        );
    } else {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
${CHUNK_MASK_GLSL}
attribute vec2 aArchUv;
attribute vec4 aColorStyle;
attribute vec2 aChunkGrid;

varying vec3 vSkyWorldPos;
varying vec3 vSkyWorldNorm;
varying vec2 vSkyArchUv;
varying vec3 vSkyBaseCol;
varying vec3 vSkyStyleSeed;
varying vec2 vSkyChunkGrid;
varying float vSkyChunkLoaded;
varying float vSkyRoofEdge;
varying float vSkyBldgH;
`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
vSkyWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vSkyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSkyArchUv = aArchUv;
vSkyRoofEdge = 2.0;
vSkyBldgH = max(12.0, -aArchUv.y);

vSkyBaseCol = pow(max(aColorStyle.rgb, vec3(0.0)), vec3(2.2));
float sByte = floor(aColorStyle.a * 255.0 + 0.5);
vSkyStyleSeed = vec3(
  mod(sByte, 8.0),
  floor(mod(sByte * 0.125, 2.0)),
  floor(sByte * 0.0625) / 15.0
);

vSkyChunkGrid = aChunkGrid;
vSkyChunkLoaded = sampleSkylineChunkLoaded(aChunkGrid);
`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
if (vSkyChunkLoaded > 0.5) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`,
        );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${SKYLINE_FRAG_COMMON_GLSL}
SkylineSurface gSkySurf;
`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (vSkyChunkLoaded > 0.5 || sampleSkylineChunkLoaded(vSkyChunkGrid) > 0.5) discard;
gSkySurf = evalSkylineSurface();
diffuseColor.rgb = gSkySurf.albedo;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = gSkySurf.roughness;
`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = gSkySurf.metalness;
`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += gSkySurf.emissive;
`,
      );
  };

  return mat;
}

/**
 * Full-island real-building panoramic skyline backdrop (`public/data/montreal_skyline.bin`).
 * Renders ALL 37,797+ real Montréal buildings across all 130 chunks + St. Lawrence South Shore
 * & outer horizon ring (3.5–7.5 km out) in **3 draw calls total** from frame 1, with seamless
 * zero-z-fighting chunk handoff via a `16×16` GPU mask texture (`setLoadedChunks`).
 */
export class SkylineBackdrop {
  readonly group = new THREE.Group();

  private readonly defaultUrl: string;
  private readonly fetchImpl: typeof fetch | null;

  private readonly loadedMaskData = new Uint8Array(SKYLINE_MASK_SIZE * SKYLINE_MASK_SIZE * 4);
  private readonly loadedMaskScratch = new Uint8Array(SKYLINE_MASK_SIZE * SKYLINE_MASK_SIZE);
  private readonly loadedMaskTex: THREE.DataTexture;

  private readonly sharedUniforms: {
    uLoadedChunkMask: { value: THREE.DataTexture };
    uTwilight: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };

  private obbMesh: THREE.Mesh | null = null;
  private polyMesh: THREE.Mesh | null = null;
  private skirtMesh: THREE.Mesh | null = null;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private loadPromise: Promise<boolean> | null = null;
  private _isLoaded = false;
  private _drawCallCount = 0;
  private _obbCount = 0;
  private _realBuildingCount = 0;
  private disposed = false;

  constructor(opts: SkylineBackdropOptions = {}) {
    this.group.name = 'montreal-skyline-backdrop';
    this.defaultUrl = opts.url ?? './data/montreal_skyline.bin';
    this.fetchImpl =
      opts.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

    // Initialize alpha channel to 255, R channel to 0 (no chunks loaded yet -> full skyline visible frame 1)
    for (let i = 0; i < SKYLINE_MASK_SIZE * SKYLINE_MASK_SIZE; i++) {
      this.loadedMaskData[i * 4 + 3] = 255;
    }

    const maskTex = new THREE.DataTexture(
      this.loadedMaskData,
      SKYLINE_MASK_SIZE,
      SKYLINE_MASK_SIZE,
      THREE.RGBAFormat,
    );
    maskTex.magFilter = THREE.NearestFilter;
    maskTex.minFilter = THREE.NearestFilter;
    maskTex.wrapS = THREE.ClampToEdgeWrapping;
    maskTex.wrapT = THREE.ClampToEdgeWrapping;
    maskTex.generateMipmaps = false;
    maskTex.flipY = false;
    maskTex.colorSpace = THREE.NoColorSpace;
    maskTex.needsUpdate = true;
    this.loadedMaskTex = maskTex;

    this.sharedUniforms = {
      uLoadedChunkMask: { value: maskTex },
      uTwilight: { value: 0.08 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.62, 0.45).normalize() },
    };
  }

  get isLoaded(): boolean {
    return this._isLoaded;
  }

  get drawCallCount(): number {
    return this._drawCallCount;
  }

  get obbCount(): number {
    return this._obbCount;
  }

  get realBuildingCount(): number {
    return this._realBuildingCount;
  }

  get loadedChunkMaskTexture(): THREE.DataTexture {
    return this.loadedMaskTex;
  }

  /**
   * Fetch and build the 3-draw-call panoramic skyline from `montreal_skyline.bin`.
   * Safe to call multiple times (returns cached/in-flight promise) and Node/SSR-safe.
   */
  load(url?: string): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    if (this._isLoaded) return Promise.resolve(true);
    if (this.loadPromise) return this.loadPromise;
    if (!this.fetchImpl) return Promise.resolve(false);

    const targetUrl = resolveSkylineUrl(url ?? this.defaultUrl);
    const fetcher = this.fetchImpl;

    this.loadPromise = fetcher(targetUrl)
      .then((res) => {
        if (!res.ok) return null;
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (this.disposed || !buf) return false;
        const parsed = parseSkylineBinary(buf);
        if (!parsed) return false;
        return this.buildFromParsed(parsed);
      })
      .catch(() => false);

    return this.loadPromise;
  }

  /**
   * Synchronously build GPU meshes from an already-fetched `ArrayBuffer` (useful in tests or preloaders).
   */
  loadFromBuffer(buffer: ArrayBuffer): boolean {
    if (this.disposed) return false;
    if (this._isLoaded) return true;
    const parsed = parseSkylineBinary(buffer);
    if (!parsed) return false;
    return this.buildFromParsed(parsed);
  }

  private buildFromParsed(parsed: ParsedSkylineData): boolean {
    if (this.disposed) return false;

    let drawCalls = 0;

    // Draw Call 1: Instanced OBB buildings (real low-rise fabric + stepped crowns + South Shore / outer ring)
    if (parsed.obbCount > 0) {
      const obbGeo = createUnitBuildingInstancedGeometry(parsed);
      const obbMat = createSkylineMaterial('obb', this.sharedUniforms);
      const mesh = new THREE.Mesh(obbGeo, obbMat);
      mesh.name = 'skyline-obb-buildings';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.obbMesh = mesh;
      this.disposables.push(obbGeo, obbMat);
      drawCalls++;
    }

    // Draw Call 2: Merged real-polygon tall & complex buildings (Place Ville Marie, Downtown towers, heritage)
    if (parsed.polyVertCount > 0 && parsed.polyIndexCount > 0) {
      const polyGeo = new THREE.BufferGeometry();
      polyGeo.setAttribute('position', new THREE.BufferAttribute(parsed.polyPos, 3));
      polyGeo.setAttribute('normal', new THREE.BufferAttribute(parsed.polyNorm, 3));
      polyGeo.setAttribute('aArchUv', new THREE.BufferAttribute(parsed.polyArchUv, 2));
      polyGeo.setAttribute('aColorStyle', new THREE.BufferAttribute(parsed.polyColorStyle, 4, true));
      polyGeo.setAttribute('aChunkGrid', new THREE.BufferAttribute(parsed.polyChunkGrid, 2));
      polyGeo.setIndex(new THREE.BufferAttribute(parsed.polyIndices, 1));

      const polyMat = createSkylineMaterial('poly', this.sharedUniforms);
      const mesh = new THREE.Mesh(polyGeo, polyMat);
      mesh.name = 'skyline-poly-towers';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.polyMesh = mesh;
      this.disposables.push(polyGeo, polyMat);
      drawCalls++;
    }

    // Draw Call 3: Outer horizon landmass & South Shore riverbank skirt
    if (parsed.skirtVertCount > 0 && parsed.skirtIndexCount > 0) {
      const skirtGeo = new THREE.BufferGeometry();
      skirtGeo.setAttribute('position', new THREE.BufferAttribute(parsed.skirtPos, 3));
      skirtGeo.setAttribute('normal', new THREE.BufferAttribute(parsed.skirtNorm, 3));
      skirtGeo.setAttribute('color', new THREE.BufferAttribute(parsed.skirtColor, 3));
      skirtGeo.setIndex(new THREE.BufferAttribute(parsed.skirtIndices, 1));

      const skirtMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.25,
        side: THREE.FrontSide,
      });
      const mesh = new THREE.Mesh(skirtGeo, skirtMat);
      mesh.name = 'skyline-outer-landmass';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.skirtMesh = mesh;
      this.disposables.push(skirtGeo, skirtMat);
      drawCalls++;
    }

    this._obbCount = parsed.obbCount;
    this._realBuildingCount = parsed.realBuildingCount;
    this._drawCallCount = drawCalls;
    this._isLoaded = drawCalls > 0;
    return this._isLoaded;
  }

  /**
   * Update the `16×16` loaded-chunk GPU mask so every chunk currently attached in high-detail
   * `ChunkWorldStore` / `Lod2BuildingManager` is cleanly discarded by the skyline shader
   * (zero z-fighting, zero double buildings). Safe to call before or after `load()`.
   */
  setLoadedChunks(keys: Iterable<string>): void {
    if (this.disposed) return;

    const scratch = this.loadedMaskScratch;
    scratch.fill(0);

    for (const key of keys) {
      const sep = key.indexOf('_');
      if (sep <= 0) continue;
      const gx = Number(key.slice(0, sep));
      const gz = Number(key.slice(sep + 1));
      if (!Number.isInteger(gx) || !Number.isInteger(gz)) continue;
      const tx = gx + SKYLINE_MASK_OFFSET;
      const tz = gz + SKYLINE_MASK_OFFSET;
      if (tx < 0 || tx >= SKYLINE_MASK_SIZE || tz < 0 || tz >= SKYLINE_MASK_SIZE) continue;
      scratch[tz * SKYLINE_MASK_SIZE + tx] = 255;
    }

    const data = this.loadedMaskData;
    let dirty = false;
    for (let i = 0; i < SKYLINE_MASK_SIZE * SKYLINE_MASK_SIZE; i++) {
      const next = scratch[i];
      const off = i * 4;
      if (data[off] !== next) {
        data[off] = next;
        dirty = true;
      }
    }

    if (dirty) {
      this.loadedMaskTex.needsUpdate = true;
    }
  }

  /**
   * Update evening/night window glow and sunlit glass-tower grazing reflections.
   */
  update(twilightFactor: number, sunDir?: THREE.Vector3): void {
    if (this.disposed) return;
    if (Number.isFinite(twilightFactor)) {
      this.sharedUniforms.uTwilight.value = Math.max(0, Math.min(1, twilightFactor));
    }
    if (sunDir && sunDir.lengthSq() > 1e-6) {
      this.sharedUniforms.uSunDir.value.copy(sunDir).normalize();
    }
  }

  /**
   * Full GPU teardown (geometries, materials, and `16×16` chunk-mask texture).
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this._isLoaded = false;
    this._drawCallCount = 0;

    if (this.obbMesh) {
      this.group.remove(this.obbMesh);
      this.obbMesh = null;
    }
    if (this.polyMesh) {
      this.group.remove(this.polyMesh);
      this.polyMesh = null;
    }
    if (this.skirtMesh) {
      this.group.remove(this.skirtMesh);
      this.skirtMesh = null;
    }

    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
    this.loadedMaskTex.dispose();
  }
}
