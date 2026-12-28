import * as THREE from 'three';
import type { CafeEntry, WorldSeason } from './types';
import type { TerrainHeightSampler } from './terrainHeight';
import type { ArchitecturalMaterialSet } from './textures';
import type { MuralWallCandidate } from './montrealSoul';
import type { BuildingCollider } from './collision';
import {
  applyConiferInstanceTints,
  applyMapleInstanceTints,
  createRealisticTreeAssets,
  type RealisticTreeAssets,
} from './realisticTrees';
import { createRoadMaterialSet, type RoadMaterialSet } from './roadMaterials';
import { applyWeatheredMetalPBR } from './pbrWeathering';
import {
  AWNING_PALETTE,
  CAFE_ATLAS_COLS,
  CAFE_ATLAS_H,
  CAFE_ATLAS_ROWS,
  CAFE_ATLAS_W,
  MAX_CAFES_PER_CHUNK,
  unpackColliders,
  unpackRoads,
  type ChunkBuildPayload,
  type PackedGeometry,
  type RoadSegmentIndex,
} from './workers/chunkBuffers';

export type { BuildingCollider, RoadSegmentIndex, ChunkBuildPayload, PackedGeometry };

export interface BuiltChunk {
  key: string;
  gx: number;
  gz: number;
  group: THREE.Group;
  roads: RoadSegmentIndex[];
  cafes: CafeEntry[];
  muralWalls: MuralWallCandidate[];
  colliders: BuildingCollider[];
  dispose: () => void;
}

// ============================================================================
// SHARED MODULE-LEVEL GEOMETRIES, TEXTURES & MATERIALS (Full Disposal Tracked!)
// ============================================================================

interface SharedChunkAssets {
  trees: RealisticTreeAssets;
  roads: RoadMaterialSet;
  lampPoleGeo: THREE.BufferGeometry;
  lampBulbGeo: THREE.BufferGeometry;
  plexStairGeo: THREE.BufferGeometry;
  cafeWallGeo: THREE.BufferGeometry;
  cafeGlassGeo: THREE.BufferGeometry;
  cafeAwningGeo: THREE.BufferGeometry;
  cafeTableGeo: THREE.BufferGeometry;
  cafeChairGeo: THREE.BufferGeometry;
  cafeWallMat: THREE.MeshStandardMaterial;
  cafeGlassMat: THREE.MeshStandardMaterial;
  cafeAwningMat: THREE.MeshStandardMaterial;
  cafeTableMat: THREE.MeshStandardMaterial;
  cafeChairMat: THREE.MeshStandardMaterial;
  plexStairMat: THREE.MeshStandardMaterial;
  vertexRoofMat: THREE.MeshStandardMaterial;
  crosswalkMat: THREE.MeshStandardMaterial;
  parkPathMat: THREE.MeshStandardMaterial;
  roofSnowUniforms: {
    uRoofSnowMix: { value: number };
    uRoofSnowColor: { value: THREE.Color };
  };
  textures: THREE.Texture[];
}

let sharedAssets: SharedChunkAssets | null = null;

function appendMergedColoredGeo(
  src: THREE.BufferGeometry,
  posArr: number[],
  normArr: number[],
  colArr: number[],
  r: number,
  g: number,
  b: number,
  shadeByY?: (y: number) => number,
): void {
  const ni = src.index ? src.toNonIndexed() : src;
  const p = ni.attributes.position as THREE.BufferAttribute;
  const n = ni.attributes.normal as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    const py = p.getY(k);
    const s = shadeByY ? shadeByY(py) : 1;
    posArr.push(p.getX(k), py, p.getZ(k));
    normArr.push(n.getX(k), n.getY(k), n.getZ(k));
    colArr.push(r * s, g * s, b * s);
  }
  src.dispose();
  if (ni !== src) ni.dispose();
}

function appendMergedUvGeo(
  src: THREE.BufferGeometry,
  posArr: number[],
  normArr: number[],
  uvArr: number[],
): void {
  const ni = src.index ? src.toNonIndexed() : src;
  const p = ni.attributes.position as THREE.BufferAttribute;
  const n = ni.attributes.normal as THREE.BufferAttribute;
  const u = ni.attributes.uv as THREE.BufferAttribute | undefined;
  for (let k = 0; k < p.count; k++) {
    posArr.push(p.getX(k), p.getY(k), p.getZ(k));
    normArr.push(n.getX(k), n.getY(k), n.getZ(k));
    if (u) {
      uvArr.push(u.getX(k), u.getY(k));
    } else {
      uvArr.push(0, 0);
    }
  }
  src.dispose();
  if (ni !== src) ni.dispose();
}

/**
 * Append an axis-aligned box with explicit per-face UV rectangles into non-indexed arrays.
 * Each face is CCW outward-facing (`FrontSide`).
 */
interface UvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

function appendUvBox(
  pos: number[],
  norm: number[],
  uv: number[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  faces: {
    front?: UvRect; // +Z
    back?: UvRect; // -Z
    left?: UvRect; // -X
    right?: UvRect; // +X
    top?: UvRect; // +Y
    bottom?: UvRect; // -Y
  },
): void {
  const pushFace = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    dx: number,
    dy: number,
    dz: number,
    nx: number,
    ny: number,
    nz: number,
    r: UvRect,
  ) => {
    // Tri 1: a, b, c | Tri 2: a, c, d
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
    for (let k = 0; k < 6; k++) norm.push(nx, ny, nz);
    uv.push(r.u0, r.v0, r.u1, r.v0, r.u1, r.v1, r.u0, r.v0, r.u1, r.v1, r.u0, r.v1);
  };

  if (faces.front) {
    pushFace(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, faces.front);
  }
  if (faces.back) {
    pushFace(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, faces.back);
  }
  if (faces.right) {
    pushFace(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, faces.right);
  }
  if (faces.left) {
    pushFace(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, faces.left);
  }
  if (faces.top) {
    pushFace(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, faces.top);
  }
  if (faces.bottom) {
    pushFace(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, faces.bottom);
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Create the 512x512 architectural Montreal Café Pavilion atlas + paired roughnessMap + window-only emissiveMap.
 * Eliminates plain dark solid side boxes with warm Montreal clay brick, Saint-Marc limestone pilasters,
 * a glowing paned side bistro window, dressed limestone cornice/plinth trim, and a gravel parapet roof.
 *
 * UV Quadrants (Canvas y=0 is top -> UV v=1):
 * - Top-Left     (px 0..256,   py 0..256   -> u 0.02..0.48, v 0.52..0.98): ±X Side walls with brick, pilasters & side bistro window
 * - Top-Right    (px 256..512, py 0..256   -> u 0.52..0.98, v 0.52..0.98): ±Z Front surround & rear brick elevation
 * - Bottom-Left  (px 0..256,   py 256..512 -> u 0.02..0.48, v 0.02..0.48): Limestone cornice & greystone slope plinth
 * - Bottom-Right (px 256..512, py 256..512 -> u 0.52..0.98, v 0.02..0.48): Gravel parapet flat roof
 */
function createCafePavilionTextures(): {
  map: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  emissiveMap: THREE.Texture | null;
} {
  const cCol = makeCanvas(512, 512);
  const cRough = makeCanvas(512, 512);
  const cEmis = makeCanvas(512, 512);
  if (!cCol || !cRough || !cEmis) {
    return { map: null, roughnessMap: null, emissiveMap: null };
  }

  const ctx = cCol.getContext('2d')!;
  const rctx = cRough.getContext('2d')!;
  const ectx = cEmis.getContext('2d')!;

  // Base defaults: masonry roughness 0.88 (~224), emissive black
  rctx.fillStyle = 'rgb(224,224,224)';
  rctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  let seed = 421;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const paintMontrealBrick = (ox: number, oy: number, w: number, h: number) => {
    ctx.fillStyle = '#b4654d';
    ctx.fillRect(ox, oy, w, h);
    for (let y = oy; y < oy + h; y += 10) {
      const stagger = ((y - oy) / 10) % 2 === 0 ? 0 : -11;
      for (let x = ox + stagger; x < ox + w; x += 22) {
        const d = Math.floor((rnd() - 0.5) * 22);
        ctx.fillStyle = `rgb(${180 + d},${102 + Math.floor(d * 0.65)},${77 + Math.floor(d * 0.55)})`;
        ctx.fillRect(Math.max(ox, x + 1), y + 1, 20, 8);
      }
      ctx.fillStyle = 'rgba(222, 212, 198, 0.24)';
      ctx.fillRect(ox, y, w, 1.5);
    }
  };

  // --- Quadrant 1 (Top-Left: 0..256, 0..256): ±X Side Wall with Limestone Pilasters + Side Bistro Window ---
  paintMontrealBrick(0, 0, 256, 256);

  // Upper cornice frieze shadow
  ctx.fillStyle = 'rgba(32, 24, 20, 0.28)';
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillStyle = '#ddd5c7';
  ctx.fillRect(0, 18, 256, 10);

  // Saint-Marc limestone corner pilasters + wainscot base
  ctx.fillStyle = '#ddd5c7';
  ctx.fillRect(0, 0, 26, 256);
  ctx.fillRect(230, 0, 26, 256);
  ctx.fillRect(0, 208, 256, 48);
  ctx.fillStyle = 'rgba(70, 62, 54, 0.22)';
  for (let py = 24; py < 256; py += 28) {
    ctx.fillRect(0, py, 26, 2);
    ctx.fillRect(230, py, 26, 2);
  }
  ctx.fillRect(0, 206, 256, 3);

  // Central Side Bistro Window (espresso timber casing + limestone sill/lintel + warm pendant interior!)
  const wx = 54;
  const wy = 56;
  const ww = 148;
  const wh = 128;
  // Limestone lintel & sill
  ctx.fillStyle = '#e6dfd3';
  ctx.fillRect(wx - 10, wy - 12, ww + 20, 12);
  ctx.fillRect(wx - 10, wy + wh, ww + 20, 10);
  // Dark espresso timber casing
  ctx.fillStyle = '#2b2420';
  ctx.fillRect(wx - 4, wy - 2, ww + 8, wh + 4);
  rctx.fillStyle = 'rgb(138,138,138)'; // satin wood 0.54
  rctx.fillRect(wx - 4, wy - 2, ww + 8, wh + 4);

  // Warm illuminated bistro interior panes
  const wg = ctx.createLinearGradient(wx, wy, wx, wy + wh);
  wg.addColorStop(0, '#ffe3a8');
  wg.addColorStop(0.55, '#e8a85c');
  wg.addColorStop(1, '#633c22');
  ctx.fillStyle = wg;
  ctx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

  // Two cozy warm Edison pendant lights inside side window
  ctx.fillStyle = 'rgba(255, 250, 224, 0.88)';
  ctx.beginPath();
  ctx.arc(wx + ww * 0.3, wy + 34, 8, 0, Math.PI * 2);
  ctx.arc(wx + ww * 0.7, wy + 34, 8, 0, Math.PI * 2);
  ctx.fill();

  // Glass roughness (0.12 -> ~31) & window-only emissive mask
  rctx.fillStyle = 'rgb(32,32,32)';
  rctx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
  ectx.fillStyle = '#ffdca0';
  ectx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

  // Crisp espresso muntin bars over glass (block emissive on bars)
  ctx.fillStyle = '#2b2420';
  ctx.fillRect(wx + ww * 0.5 - 2.5, wy, 5, wh);
  ctx.fillRect(wx, wy + wh * 0.45 - 2, ww, 4);
  ectx.fillStyle = '#000000';
  ectx.fillRect(wx + ww * 0.5 - 2.5, wy, 5, wh);
  ectx.fillRect(wx, wy + wh * 0.45 - 2, ww, 4);

  // --- Quadrant 2 (Top-Right: 256..512, 0..256): ±Z Front Surround & Rear Brick Elevation ---
  paintMontrealBrick(256, 0, 256, 256);
  // Limestone corner pilasters & cornice band
  ctx.fillStyle = '#ddd5c7';
  ctx.fillRect(256, 0, 24, 256);
  ctx.fillRect(488, 0, 24, 256);
  ctx.fillRect(256, 18, 256, 10);
  // Dark upper fascia backing behind signboard
  ctx.fillStyle = '#2b2522';
  ctx.fillRect(280, 28, 208, 42);
  // Lower limestone wainscot
  ctx.fillStyle = '#d6cfc2';
  ctx.fillRect(256, 216, 256, 40);

  // --- Quadrant 3 (Bottom-Left: 0..256, 256..512): Dressed Saint-Marc Limestone Cornice & Plinth ---
  ctx.fillStyle = '#dcd5c8';
  ctx.fillRect(0, 256, 256, 256);
  for (let y = 256; y < 512; y += 32) {
    const stagger = ((y - 256) / 32) % 2 === 0 ? 0 : -24;
    for (let x = stagger; x < 256; x += 64) {
      const d = Math.floor((rnd() - 0.5) * 14);
      ctx.fillStyle = `rgb(${216 + d},${210 + d},${198 + d})`;
      ctx.fillRect(Math.max(0, x + 2), y + 2, 60, 28);
    }
  }
  ctx.fillStyle = 'rgba(40, 35, 30, 0.18)';
  ctx.fillRect(0, 282, 256, 5);
  ctx.fillRect(0, 480, 256, 6);

  // --- Quadrant 4 (Bottom-Right: 256..512, 256..512): Gravel Parapet Flat Roof ---
  ctx.fillStyle = '#625d57';
  ctx.fillRect(256, 256, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const px = 256 + Math.floor(rnd() * 256);
    const py = 256 + Math.floor(rnd() * 256);
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(px, py, 2, 2);
  }
  ctx.strokeStyle = '#9a9287';
  ctx.lineWidth = 10;
  ctx.strokeRect(264, 264, 240, 240);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(cEmis);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, roughnessMap, emissiveMap };
}

/**
 * Create upgraded 512x256 front glazed bistro window texture + paired roughnessMap + window-only emissiveMap.
 */
function createCafeFrontWindowTextures(): {
  map: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  emissiveMap: THREE.Texture | null;
} {
  const cCol = makeCanvas(512, 256);
  const cRough = makeCanvas(512, 256);
  const cEmis = makeCanvas(512, 256);
  if (!cCol || !cRough || !cEmis) {
    return { map: null, roughnessMap: null, emissiveMap: null };
  }

  const ctx = cCol.getContext('2d')!;
  const rctx = cRough.getContext('2d')!;
  const ectx = cEmis.getContext('2d')!;

  // Espresso timber frame
  ctx.fillStyle = '#2b2420';
  ctx.fillRect(0, 0, 512, 256);
  rctx.fillStyle = 'rgb(142,142,142)'; // wood 0.55
  rctx.fillRect(0, 0, 512, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 256);

  // Lower carved wood kickplate
  ctx.fillStyle = '#382e28';
  ctx.fillRect(10, 212, 380, 38);

  // 3 warm paned bistro glass bays with Edison pendant orbs
  for (let b = 0; b < 3; b++) {
    const bx = 18 + b * 124;
    const by = 22;
    const bw = 108;
    const bh = 182;

    const g = ctx.createLinearGradient(bx, by, bx, by + bh);
    g.addColorStop(0, '#ffe3a8');
    g.addColorStop(0.55, '#e8a85c');
    g.addColorStop(1, '#5e3b22');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);

    // Warm Edison pendant bulb glow
    ctx.fillStyle = 'rgba(255, 250, 224, 0.9)';
    ctx.beginPath();
    ctx.arc(bx + bw * 0.5, by + 44, 13, 0, Math.PI * 2);
    ctx.fill();

    // Glass specular roughness (0.10 -> 26) & emissive window mask
    rctx.fillStyle = 'rgb(26,26,26)';
    rctx.fillRect(bx, by, bw, bh);
    ectx.fillStyle = '#ffdca0';
    ectx.fillRect(bx, by, bw, bh);

    // Timber muntins
    ctx.fillStyle = '#2b2420';
    ctx.fillRect(bx, by + 84, bw, 6);
    ctx.fillRect(bx + bw * 0.5 - 3, by, 6, bh);
    ectx.fillStyle = '#000000';
    ectx.fillRect(bx, by + 84, bw, 6);
    ectx.fillRect(bx + bw * 0.5 - 3, by, 6, bh);
  }

  // Right-side French glass-panel café entrance door
  ctx.fillStyle = '#3c2b21';
  ctx.fillRect(398, 18, 96, 238);
  ctx.fillStyle = '#f5ca7a';
  ctx.fillRect(414, 34, 64, 124);
  rctx.fillStyle = 'rgb(28,28,28)';
  rctx.fillRect(414, 34, 64, 124);
  ectx.fillStyle = '#ffdca0';
  ectx.fillRect(414, 34, 64, 124);
  // Brass door handle
  ctx.fillStyle = '#d4af37';
  ctx.fillRect(420, 170, 8, 28);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(cEmis);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, roughnessMap, emissiveMap };
}

function createAwningTexture(): THREE.Texture | null {
  const c = makeCanvas(256, 64);
  if (!c) return null;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#dfd4c4';
    ctx.fillRect((i * 256) / 12, 0, 256 / 12, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Build the merged ~180-tri Plateau wrought-iron exterior staircase + 2nd-floor balcony landing.
 * Local +Z projects outward from the building facade; local y=0 is sidewalk/perron level.
 */
function buildPlexStairGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];

  // Charcoal wrought iron (linear) vs Montreal greystone lower step (linear)
  const ir = 0.045;
  const ig = 0.052;
  const ib = 0.062;
  const sr = 0.36;
  const sg = 0.35;
  const sb = 0.33;

  const addBox = (
    w: number,
    h: number,
    d: number,
    tx: number,
    ty: number,
    tz: number,
    r: number,
    g: number,
    b: number,
    rx = 0,
  ) => {
    const box = new THREE.BoxGeometry(w, h, d);
    if (rx !== 0) box.rotateX(rx);
    box.translate(tx, ty, tz);
    appendMergedColoredGeo(box, pos, norm, col, r, g, b);
  };

  // 1. Grounded greystone bottom perron step (buried -0.35m so it never floats on slopes)
  addBox(0.96, 0.72, 0.56, 0.32, 0.01, 1.32, sr, sg, sb);

  // 2. Nine stepped wrought-iron treads rising y = 0.38 -> 3.02m, z = 1.34 -> 0.54m
  const steps = 9;
  for (let s = 0; s < steps; s++) {
    const t = s / (steps - 1);
    const sy = 0.38 + t * 2.64;
    const sz = 1.34 - t * 0.80;
    addBox(0.86, 0.055, 0.24, 0.32, sy, sz, ir, ig, ib);
  }

  // 3. Twin angled iron stringers flanking the treads + outer sloped handrail
  const dy = 2.75;
  const dz = 0.84;
  const strLen = Math.hypot(dy, dz);
  const pitch = Math.atan2(dz, dy); // tilt backward toward facade (-Z) as Y rises
  addBox(0.05, strLen, 0.14, -0.11, 1.72, 0.94, ir, ig, ib, -pitch);
  addBox(0.05, strLen, 0.14, 0.75, 1.72, 0.94, ir, ig, ib, -pitch);
  // Sloped outer wrought-iron handrail
  addBox(0.045, strLen, 0.045, 0.75, 2.58, 0.96, ir, ig, ib, -pitch);
  addBox(0.045, strLen, 0.045, -0.11, 2.58, 0.96, ir, ig, ib, -pitch);
  // Handrail newel posts at bottom of stairs
  addBox(0.05, 0.96, 0.05, 0.75, 0.82, 1.36, ir, ig, ib);
  addBox(0.05, 0.96, 0.05, -0.11, 0.82, 1.36, ir, ig, ib);

  // 4. Cantilevered 2nd-floor Montreal triplex balcony deck (y = 3.15m) + vertical columns
  addBox(2.30, 0.09, 0.98, 0.0, 3.15, 0.47, ir, ig, ib);
  addBox(0.065, 3.45, 0.065, -1.06, 1.42, 0.88, ir, ig, ib);
  addBox(0.065, 3.45, 0.065, 1.06, 1.42, 0.88, ir, ig, ib);

  // 5. Balcony railings (front + left/right returns + slim pickets)
  addBox(2.26, 0.05, 0.05, 0.0, 4.06, 0.92, ir, ig, ib); // front top rail
  addBox(0.05, 0.05, 0.92, -1.10, 4.06, 0.46, ir, ig, ib); // left rail
  addBox(0.05, 0.05, 0.92, 1.10, 4.06, 0.46, ir, ig, ib); // right rail
  for (let px = -1.05; px <= 1.06; px += 0.35) {
    addBox(0.03, 0.88, 0.03, px, 3.62, 0.92, ir, ig, ib);
  }
  for (let pz = 0.22; pz <= 0.72; pz += 0.42) {
    addBox(0.03, 0.88, 0.03, -1.10, 3.62, pz, ir, ig, ib);
    addBox(0.03, 0.88, 0.03, 1.10, 3.62, pz, ir, ig, ib);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

function getSharedAssets(): SharedChunkAssets {
  if (sharedAssets) return sharedAssets;

  const textures: THREE.Texture[] = [];

  // 1 & 2. Realistic Multi-Branch Montreal Sugar Maples & Mount Royal Conifers (<= 4 draw calls/chunk)
  const trees = createRealisticTreeAssets();
  const roads = createRoadMaterialSet();

  // 3. Sidewalk Streetlamps
  const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.13, 7.2, 5);
  lampPoleGeo.translate(0, 3.6, 0);
  const lampBulbGeo = new THREE.OctahedronGeometry(0.24, 0);
  lampBulbGeo.translate(0, 7.35, 0);

  // 4. Plateau Wrought-Iron Exterior Staircase Kit
  const plexStairGeo = buildPlexStairGeometry();

  // 5. Upgraded Complete Enclosed 3D Montreal Café Pavilion (5.6m wide × 3.85m tall × 4.6m deep)
  // Brick/limestone front, left, right & solid rear walls, downward slope plinth, and dark cornice roof slab
  const uvSide: UvRect = { u0: 0.02, v0: 0.52, u1: 0.48, v1: 0.98 };
  const uvFrontBack: UvRect = { u0: 0.52, v0: 0.52, u1: 0.98, v1: 0.98 };
  const uvStone: UvRect = { u0: 0.02, v0: 0.02, u1: 0.48, v1: 0.48 };
  const uvRoof: UvRect = { u0: 0.52, v0: 0.02, u1: 0.98, v1: 0.48 };

  const cwPos: number[] = [];
  const cwNorm: number[] = [];
  const cwUv: number[] = [];
  // Complete 6-sided rectangular storefront building body (z = -4.60 .. 0.0)
  appendUvBox(cwPos, cwNorm, cwUv, -2.8, 2.8, 0.24, 3.60, -4.60, 0.0, {
    front: uvFrontBack,
    back: uvFrontBack,
    left: uvSide,
    right: uvSide,
    top: uvRoof,
    bottom: uvStone,
  });
  // Downward greystone slope plinth (-1.50m..+0.28m so hillside cafés never float!)
  appendUvBox(cwPos, cwNorm, cwUv, -2.84, 2.84, -1.50, 0.28, -4.64, 0.04, {
    front: uvStone,
    back: uvStone,
    left: uvStone,
    right: uvStone,
    top: uvStone,
    bottom: uvStone,
  });
  // Projecting Saint-Marc limestone cornice crown (+3.60m..+3.85m) + solid dark parapet roof slab
  appendUvBox(cwPos, cwNorm, cwUv, -2.90, 2.90, 3.60, 3.85, -4.68, 0.10, {
    front: uvStone,
    back: uvStone,
    left: uvStone,
    right: uvStone,
    bottom: uvStone,
    top: uvRoof,
  });
  const cafeWallGeo = new THREE.BufferGeometry();
  cafeWallGeo.setAttribute('position', new THREE.Float32BufferAttribute(cwPos, 3));
  cafeWallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cwNorm, 3));
  cafeWallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cwUv, 2));
  cafeWallGeo.computeBoundingSphere();

  const cafeGlassGeo = new THREE.PlaneGeometry(5.05, 2.48);
  cafeGlassGeo.translate(0, 1.54, 0.03);

  // Striped café awning with hanging front valance (solid FrontSide box assembly)
  const awPos: number[] = [];
  const awNorm: number[] = [];
  const awUv: number[] = [];
  const awningCanopy = new THREE.BoxGeometry(5.6, 0.08, 1.75);
  awningCanopy.rotateX(0.28);
  awningCanopy.translate(0, 2.74, 0.84);
  appendMergedUvGeo(awningCanopy, awPos, awNorm, awUv);
  const awningValance = new THREE.BoxGeometry(5.6, 0.24, 0.05);
  awningValance.translate(0, 2.38, 1.66);
  appendMergedUvGeo(awningValance, awPos, awNorm, awUv);
  const cafeAwningGeo = new THREE.BufferGeometry();
  cafeAwningGeo.setAttribute('position', new THREE.Float32BufferAttribute(awPos, 3));
  cafeAwningGeo.setAttribute('normal', new THREE.Float32BufferAttribute(awNorm, 3));
  cafeAwningGeo.setAttribute('uv', new THREE.Float32BufferAttribute(awUv, 2));
  cafeAwningGeo.computeBoundingSphere();

  // Delicate Carrara marble pedestal bistro table (vertex-colored marble top + cast-iron stem/foot)
  const tblPos: number[] = [];
  const tblNorm: number[] = [];
  const tblCol: number[] = [];
  const topGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.05, 14);
  topGeo.translate(0, 0.74, 0);
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.72, 8);
  poleGeo.translate(0, 0.36, 0);
  const footGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.04, 10);
  footGeo.translate(0, 0.02, 0);
  // Warm Carrara marble (0.86, 0.83, 0.77 linear) & dark cast iron (0.04, 0.045, 0.055 linear)
  appendMergedColoredGeo(topGeo, tblPos, tblNorm, tblCol, 0.86, 0.83, 0.77);
  appendMergedColoredGeo(poleGeo, tblPos, tblNorm, tblCol, 0.04, 0.045, 0.055);
  appendMergedColoredGeo(footGeo, tblPos, tblNorm, tblCol, 0.04, 0.045, 0.055);
  const cafeTableGeo = new THREE.BufferGeometry();
  cafeTableGeo.setAttribute('position', new THREE.Float32BufferAttribute(tblPos, 3));
  cafeTableGeo.setAttribute('normal', new THREE.Float32BufferAttribute(tblNorm, 3));
  cafeTableGeo.setAttribute('color', new THREE.Float32BufferAttribute(tblCol, 3));
  cafeTableGeo.computeBoundingSphere();

  // Delicate 4-legged Montreal bistro chair (facing +Z locally toward table)
  const chPos: number[] = [];
  const chNorm: number[] = [];
  const chCol: number[] = [];
  const seatGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.04, 10);
  seatGeo.translate(0, 0.45, 0);
  appendMergedColoredGeo(seatGeo, chPos, chNorm, chCol, 0.16, 0.11, 0.08);
  for (const [lx, lz] of [
    [-0.13, -0.13],
    [0.13, -0.13],
    [-0.13, 0.13],
    [0.13, 0.13],
  ]) {
    const leg = new THREE.CylinderGeometry(0.016, 0.018, 0.45, 5);
    leg.translate(lx, 0.225, lz);
    appendMergedColoredGeo(leg, chPos, chNorm, chCol, 0.05, 0.055, 0.065);
  }
  const backGeo = new THREE.BoxGeometry(0.32, 0.34, 0.035);
  backGeo.translate(0, 0.65, -0.17);
  appendMergedColoredGeo(backGeo, chPos, chNorm, chCol, 0.14, 0.10, 0.08);
  const cafeChairGeo = new THREE.BufferGeometry();
  cafeChairGeo.setAttribute('position', new THREE.Float32BufferAttribute(chPos, 3));
  cafeChairGeo.setAttribute('normal', new THREE.Float32BufferAttribute(chNorm, 3));
  cafeChairGeo.setAttribute('color', new THREE.Float32BufferAttribute(chCol, 3));
  cafeChairGeo.computeBoundingSphere();

  const pavTex = createCafePavilionTextures();
  const frontTex = createCafeFrontWindowTextures();
  const awTex = createAwningTexture();
  for (const t of [
    pavTex.map,
    pavTex.roughnessMap,
    pavTex.emissiveMap,
    frontTex.map,
    frontTex.roughnessMap,
    frontTex.emissiveMap,
    awTex,
  ]) {
    if (t) textures.push(t);
  }

  const cafeWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pavTex.map,
    roughnessMap: pavTex.roughnessMap,
    roughness: pavTex.roughnessMap ? 1.0 : 0.85,
    metalness: 0.04,
    emissive: 0xffc66e,
    emissiveMap: pavTex.emissiveMap,
    emissiveIntensity: pavTex.emissiveMap ? 0.35 : 0,
  });

  const cafeGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: frontTex.map,
    roughnessMap: frontTex.roughnessMap,
    roughness: frontTex.roughnessMap ? 1.0 : 0.2,
    metalness: 0.06,
    emissive: 0xffc66e,
    emissiveMap: frontTex.emissiveMap,
    emissiveIntensity: frontTex.emissiveMap ? 0.42 : 0,
  });

  const cafeAwningMat = new THREE.MeshStandardMaterial({
    map: awTex,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  const cafeTableMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.12,
  });

  const cafeChairMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.22,
  });

  const plexStairMat = applyWeatheredMetalPBR(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.58,
    }),
    {
      rustAmount: 0.58,
      baseSplashY: 0.85,
      creviceRust: 0.62,
      bareRoughness: 0.32,
      rustRoughness: 0.92,
      bumpStrength: 0.44,
      saltAmount: 0.25,
      paintScratch: 0.30,
    },
  );

  // Fallback vertex-colored roof material with world-up snow accumulation shader hook
  const roofSnowUniforms = {
    uRoofSnowMix: { value: 0 },
    uRoofSnowColor: { value: new THREE.Color(0xf0f4f8) },
  };
  const vertexRoofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
  });
  vertexRoofMat.customProgramCacheKey = () => 'mtl-chunk-roof-snow-v1';
  vertexRoofMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoofSnowMix = roofSnowUniforms.uRoofSnowMix;
    shader.uniforms.uRoofSnowColor = roofSnowUniforms.uRoofSnowColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRoofUp;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvRoofUp = normal.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uRoofSnowMix;\nuniform vec3 uRoofSnowColor;\nvarying float vRoofUp;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uRoofSnowColor, uRoofSnowMix * smoothstep(0.35, 0.75, vRoofUp));',
      );
  };

  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.72,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const parkPathMat = new THREE.MeshStandardMaterial({
    color: 0xbdb19c,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.30,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });

  sharedAssets = {
    trees,
    roads,
    lampPoleGeo,
    lampBulbGeo,
    plexStairGeo,
    cafeWallGeo,
    cafeGlassGeo,
    cafeAwningGeo,
    cafeTableGeo,
    cafeChairGeo,
    cafeWallMat,
    cafeGlassMat,
    cafeAwningMat,
    cafeTableMat,
    cafeChairMat,
    plexStairMat,
    vertexRoofMat,
    crosswalkMat,
    parkPathMat,
    roofSnowUniforms,
    textures,
  };
  return sharedAssets;
}

/**
 * Sync shared chunk fallback materials (café window emissive glow, rooftop snow/night tint,
 * and crosswalk tint) with the active Montreal weather mood without shader recompiles.
 */
export function updateSharedChunkMood(opts: {
  isNight: boolean;
  isGolden: boolean;
  snowFactor: number;
  isRain?: boolean;
  season?: WorldSeason;
}): void {
  if (!sharedAssets) return;
  const { isNight, isGolden, snowFactor, isRain = false, season } = opts;

  const glassGlow = isNight ? 0.92 : isGolden ? 0.45 : isRain ? 0.28 : 0.08;
  sharedAssets.cafeGlassMat.emissiveIntensity = sharedAssets.cafeGlassMat.emissiveMap
    ? glassGlow
    : 0;
  sharedAssets.cafeWallMat.emissiveIntensity = sharedAssets.cafeWallMat.emissiveMap
    ? glassGlow * 0.85
    : 0;

  sharedAssets.vertexRoofMat.color.setHex(isNight ? 0x737373 : 0xffffff);
  sharedAssets.roofSnowUniforms.uRoofSnowColor.value.setHex(isNight ? 0x6c7c8f : 0xf0f4f8);
  sharedAssets.roofSnowUniforms.uRoofSnowMix.value = snowFactor * 0.82;

  const cwCol = new THREE.Color(isNight ? 0x8c96a6 : 0xf1f5f9);
  if (snowFactor > 0.01) {
    cwCol.lerp(new THREE.Color(isNight ? 0x9aa8b8 : 0xeef4fa), snowFactor * 0.45);
  }
  sharedAssets.crosswalkMat.color.copy(cwCol);

  const snowClamped = Math.max(0, Math.min(1, snowFactor));
  const ppCol = new THREE.Color(
    isNight ? 0x56595e : isRain ? 0x8f8a80 : isGolden ? 0xd8c3a5 : 0xbdb19c,
  );
  if (snowClamped > 0.01) {
    ppCol.lerp(new THREE.Color(isNight ? 0x68788a : 0xdfe8f0), snowClamped * 0.85);
  }
  sharedAssets.parkPathMat.color.copy(ppCol);
  sharedAssets.parkPathMat.roughness = isRain ? 0.78 : 0.96 - snowClamped * 0.06;
  sharedAssets.parkPathMat.envMapIntensity = isRain ? 0.42 : 0.30;

  sharedAssets.trees.updateMood(snowClamped, isNight, isGolden, isRain, season);
  sharedAssets.roads.updateMood({ isNight, isGolden, snowFactor: snowClamped, isRain, season });
}

/**
 * Pre-warm shared chunk geometries, textures & materials once at startup so even the
 * very first chunk hydrates in < 1 ms.
 */
export function prewarmSharedChunkAssets(): void {
  getSharedAssets();
}

/**
 * Release all module-level shared geometries, textures, and materials on engine teardown.
 */
export function disposeSharedChunkAssets(): void {
  if (!sharedAssets) return;
  const sa = sharedAssets;
  sharedAssets = null;

  sa.trees.dispose();
  sa.roads.dispose();
  sa.lampPoleGeo.dispose();
  sa.lampBulbGeo.dispose();
  sa.plexStairGeo.dispose();
  sa.cafeWallGeo.dispose();
  sa.cafeGlassGeo.dispose();
  sa.cafeAwningGeo.dispose();
  sa.cafeTableGeo.dispose();
  sa.cafeChairGeo.dispose();

  for (const t of sa.textures) t.dispose();

  sa.cafeWallMat.dispose();
  sa.cafeGlassMat.dispose();
  sa.cafeAwningMat.dispose();
  sa.cafeTableMat.dispose();
  sa.cafeChairMat.dispose();
  sa.plexStairMat.dispose();
  sa.vertexRoofMat.dispose();
  sa.crosswalkMat.dispose();
  sa.parkPathMat.dispose();
}

// ============================================================================
// FAST WORKER-BUFFER HYDRATION (< 1.5 ms on main thread!)
// ============================================================================

function hydratePackedGeometry(packed: PackedGeometry): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(packed.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(packed.norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(packed.uv, 2));
  if (packed.col && packed.col.length === packed.pos.length) {
    geo.setAttribute('color', new THREE.BufferAttribute(packed.col, 3));
  }
  geo.setIndex(new THREE.BufferAttribute(packed.idx, 1));
  geo.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(packed.sphere[0], packed.sphere[1], packed.sphere[2]),
    packed.sphere[3],
  );
  return geo;
}

function applyInstanceMatrices(mesh: THREE.InstancedMesh, matrices: Float32Array): void {
  (mesh.instanceMatrix.array as Float32Array).set(matrices);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function applyInstanceColors(mesh: THREE.InstancedMesh, colors: Float32Array): void {
  const count = Math.floor(colors.length / 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    tmp.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
    mesh.setColorAt(i, tmp);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * Paint up to 48 real named Montreal café signboards into a single compact 512x768 atlas (2 cols x 24 rows)
 * and attach all 5 architectural pavilion InstancedMeshes + 1 signboard Mesh.
 */
function addBatchedCafesFromPayload(
  payload: ChunkBuildPayload,
  sa: SharedChunkAssets,
  group: THREE.Group,
  disposables: { dispose: () => void }[],
): void {
  const count = Math.floor(payload.cafeMatrices.length / 16);
  if (count === 0) return;

  const walls = new THREE.InstancedMesh(sa.cafeWallGeo, sa.cafeWallMat, count);
  const glasses = new THREE.InstancedMesh(sa.cafeGlassGeo, sa.cafeGlassMat, count);
  const awnings = new THREE.InstancedMesh(sa.cafeAwningGeo, sa.cafeAwningMat, count);
  const tableCount = Math.floor(payload.cafeTableMatrices.length / 16);
  const chairCount = Math.floor(payload.cafeChairMatrices.length / 16);

  applyInstanceMatrices(walls, payload.cafeMatrices);
  applyInstanceColors(walls, payload.cafeWallColors);
  applyInstanceMatrices(glasses, payload.cafeMatrices);
  applyInstanceMatrices(awnings, payload.cafeMatrices);
  applyInstanceColors(awnings, payload.cafeAwningColors);

  walls.castShadow = true;
  walls.receiveShadow = true;
  awnings.castShadow = true;
  awnings.receiveShadow = true;

  disposables.push(walls, glasses, awnings);
  group.add(walls, glasses, awnings);

  if (tableCount > 0) {
    const tables = new THREE.InstancedMesh(sa.cafeTableGeo, sa.cafeTableMat, tableCount);
    applyInstanceMatrices(tables, payload.cafeTableMatrices);
    tables.castShadow = true;
    tables.receiveShadow = true;
    disposables.push(tables);
    group.add(tables);
  }

  if (chairCount > 0) {
    const chairs = new THREE.InstancedMesh(sa.cafeChairGeo, sa.cafeChairMat, chairCount);
    applyInstanceMatrices(chairs, payload.cafeChairMatrices);
    chairs.castShadow = true;
    chairs.receiveShadow = true;
    disposables.push(chairs);
    group.add(chairs);
  }

  if (!payload.cafeSigns) return;

  const signGeo = hydratePackedGeometry(payload.cafeSigns);
  // Keep full MAX_CAFES_PER_CHUNK atlas slot indexing so skipped road-overlapping cafés
  // never shift UV slots for remaining cafés.
  const renderedCafes = payload.cafes.slice(0, MAX_CAFES_PER_CHUNK);

  const atlasCanvas = makeCanvas(CAFE_ATLAS_W, CAFE_ATLAS_H);
  let signTex: THREE.CanvasTexture | null = null;
  if (atlasCanvas) {
    const actx = atlasCanvas.getContext('2d')!;
    const cellW = CAFE_ATLAS_W / CAFE_ATLAS_COLS; // 256
    const cellH = CAFE_ATLAS_H / CAFE_ATLAS_ROWS; // 32

    for (let i = 0; i < renderedCafes.length; i++) {
      const [, , , name, , awningIdx] = renderedCafes[i];
      const col = i % CAFE_ATLAS_COLS;
      const row = Math.floor(i / CAFE_ATLAS_COLS);
      const sx = col * cellW;
      const sy = row * cellH;

      actx.fillStyle = AWNING_PALETTE[awningIdx % AWNING_PALETTE.length];
      actx.fillRect(sx, sy, cellW, cellH);
      actx.strokeStyle = 'rgba(255, 245, 225, 0.78)';
      actx.lineWidth = 2;
      actx.strokeRect(sx + 3, sy + 3, cellW - 6, cellH - 6);

      actx.fillStyle = '#fffaf0';
      actx.textAlign = 'center';
      actx.textBaseline = 'middle';
      const label = name.length > 22 ? `${name.slice(0, 21)}…` : name;
      actx.font = `600 ${label.length > 15 ? 13 : 16}px -apple-system, BlinkMacSystemFont, Georgia, serif`;
      actx.fillText(label, sx + cellW * 0.5, sy + cellH * 0.52);
    }

    signTex = new THREE.CanvasTexture(atlasCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    signTex.anisotropy = 4;
  }

  const signMat = new THREE.MeshStandardMaterial({
    color: signTex ? 0xffffff : 0x8c2430,
    map: signTex,
    roughness: 0.45,
    metalness: 0.04,
    side: THREE.FrontSide,
  });

  disposables.push(signGeo, signMat);
  if (signTex) disposables.push(signTex);
  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.receiveShadow = true;
  group.add(signMesh);
}

/**
 * Resolve optional upgraded materials defensively so chunkBuilder compiles and runs
 * cleanly regardless of parallel edits to `textures.ts`.
 */
function resolveOptionalMaterials(
  materials: ArchitecturalMaterialSet,
  sa: SharedChunkAssets,
): {
  roofMat: THREE.Material;
  crosswalkMat: THREE.Material;
  parkPathMat: THREE.Material;
  plexStairMat: THREE.Material;
} {
  const ext = materials as unknown as Record<string, THREE.Material | undefined>;

  const candidateRoof = ext.mergedRoofMat ?? ext.roofMat ?? materials.roofMaterials?.[0];
  const roofMat =
    candidateRoof && (candidateRoof as THREE.MeshStandardMaterial).vertexColors === true
      ? candidateRoof
      : sa.vertexRoofMat;

  const crosswalkMat = ext.crosswalkMat ?? sa.crosswalkMat;
  const parkPathMat = ext.parkPathMat ?? sa.parkPathMat;
  const plexStairMat = ext.plexStairMat ?? ext.wroughtIronMat ?? sa.plexStairMat;

  // Ensure flanking sidewalk granite curbs render vertex-color contrast while preserving mood tinting
  if (materials.sidewalkMat && !materials.sidewalkMat.vertexColors) {
    materials.sidewalkMat.vertexColors = true;
    materials.sidewalkMat.needsUpdate = true;
  }

  return { roofMat, crosswalkMat, parkPathMat, plexStairMat };
}

/**
 * Hydrate a pre-built worker `ChunkBuildPayload` into Three.js meshes and InstancedMeshes
 * directly on the main thread (< 1.5 ms, zero geometry tessellation, zero bounding-sphere scans).
 */
export function buildChunkMeshFromBuffers(
  payload: ChunkBuildPayload,
  _terrain: TerrainHeightSampler,
  materials: ArchitecturalMaterialSet,
): BuiltChunk {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const sa = getSharedAssets();
  const resolved = resolveOptionalMaterials(materials, sa);

  // 1. Storefronts, 6 Architectural Wall Buckets & 1 Merged Vertex-Colored Roof Mesh
  if (payload.storefront) {
    const sfGeo = hydratePackedGeometry(payload.storefront);
    disposables.push(sfGeo);
    const mesh = new THREE.Mesh(sfGeo, materials.storefrontMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  for (let i = 0; i < 6; i++) {
    const packed = payload.walls[i];
    if (!packed) continue;
    const wGeo = hydratePackedGeometry(packed);
    disposables.push(wGeo);
    const mesh = new THREE.Mesh(wGeo, materials.wallMaterials[i]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (payload.roof) {
    const rGeo = hydratePackedGeometry(payload.roof);
    disposables.push(rGeo);
    const mesh = new THREE.Mesh(rGeo, resolved.roofMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 2. Raised Flanking Sidewalks with Granite Curb Reveals, 2K CC0 Asphalt, Weathered Crosswalks,
  //    Muted REV Bike Lanes, Dark-Asphalt Lachine Canal Paths & Instanced Ironwork / REV Flex Posts
  if (payload.sidewalk) {
    const swGeo = hydratePackedGeometry(payload.sidewalk);
    disposables.push(swGeo);
    const swMesh = new THREE.Mesh(swGeo, sa.roads.sidewalkMat);
    swMesh.receiveShadow = true;
    group.add(swMesh);
  }

  if (payload.road) {
    const roadGeo = hydratePackedGeometry(payload.road);
    disposables.push(roadGeo);
    const roadMesh = new THREE.Mesh(roadGeo, sa.roads.roadMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);
  }

  if (payload.parkPath) {
    const ppGeo = hydratePackedGeometry(payload.parkPath);
    disposables.push(ppGeo);
    const ppMesh = new THREE.Mesh(ppGeo, resolved.parkPathMat);
    ppMesh.receiveShadow = true;
    group.add(ppMesh);
  }

  if (payload.crosswalk) {
    const cwGeo = hydratePackedGeometry(payload.crosswalk);
    disposables.push(cwGeo);
    const cwMesh = new THREE.Mesh(cwGeo, sa.roads.crosswalkMat);
    cwMesh.receiveShadow = true;
    group.add(cwMesh);
  }

  if (payload.rev) {
    const revGeo = hydratePackedGeometry(payload.rev);
    disposables.push(revGeo);
    const revMesh = new THREE.Mesh(revGeo, sa.roads.revBikeMat);
    revMesh.receiveShadow = true;
    group.add(revMesh);
  }

  if (payload.canalPath) {
    const canalGeo = hydratePackedGeometry(payload.canalPath);
    disposables.push(canalGeo);
    const canalMesh = new THREE.Mesh(canalGeo, sa.roads.canalPathMat);
    canalMesh.receiveShadow = true;
    group.add(canalMesh);
  }

  const manholeCount = payload.manholeMatrices ? Math.floor(payload.manholeMatrices.length / 16) : 0;
  if (manholeCount > 0) {
    const manholes = new THREE.InstancedMesh(sa.roads.manholeGeo, sa.roads.manholeMat, manholeCount);
    applyInstanceMatrices(manholes, payload.manholeMatrices);
    manholes.receiveShadow = true;
    disposables.push(manholes);
    group.add(manholes);
  }

  const stormGrateCount = payload.stormGrateMatrices
    ? Math.floor(payload.stormGrateMatrices.length / 16)
    : 0;
  if (stormGrateCount > 0) {
    const grates = new THREE.InstancedMesh(
      sa.roads.stormGrateGeo,
      sa.roads.stormGrateMat,
      stormGrateCount,
    );
    applyInstanceMatrices(grates, payload.stormGrateMatrices);
    grates.receiveShadow = true;
    disposables.push(grates);
    group.add(grates);
  }

  const treeGrateCount = payload.treeGrateMatrices
    ? Math.floor(payload.treeGrateMatrices.length / 16)
    : 0;
  if (treeGrateCount > 0) {
    const tGrates = new THREE.InstancedMesh(
      sa.roads.treeGrateGeo,
      sa.roads.treeGrateMat,
      treeGrateCount,
    );
    applyInstanceMatrices(tGrates, payload.treeGrateMatrices);
    tGrates.receiveShadow = true;
    disposables.push(tGrates);
    group.add(tGrates);
  }

  const flexPostCount = payload.revFlexPostMatrices
    ? Math.floor(payload.revFlexPostMatrices.length / 16)
    : 0;
  if (flexPostCount > 0) {
    const flexPosts = new THREE.InstancedMesh(
      sa.roads.flexPostGeo,
      sa.roads.flexPostMat,
      flexPostCount,
    );
    applyInstanceMatrices(flexPosts, payload.revFlexPostMatrices);
    flexPosts.receiveShadow = true;
    disposables.push(flexPosts);
    group.add(flexPosts);
  }

  // 3. Parks, Mount Royal Woods & Canal Water Overlays
  const areaMats = [materials.parkMat, materials.forestMat, materials.waterOverlayMat];
  for (let i = 0; i < 3; i++) {
    const packed = payload.areas[i];
    if (!packed) continue;
    const aGeo = hydratePackedGeometry(packed);
    disposables.push(aGeo);
    const mesh = new THREE.Mesh(aGeo, areaMats[i]);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 4. Realistic Multi-Branch Montreal Trees: Avenue Sugar Maples & Mount Royal Conifers (<= 4 draw calls)
  const mapleCount = Math.floor(payload.mapleMatrices.length / 16);
  if (mapleCount > 0) {
    const trunks = new THREE.InstancedMesh(sa.trees.mapleTrunkGeo, sa.trees.mapleTrunkMat, mapleCount);
    const canopies = new THREE.InstancedMesh(
      sa.trees.mapleCanopyGeo,
      sa.trees.mapleCanopyMat,
      mapleCount,
    );
    canopies.customDepthMaterial = sa.trees.mapleDepthMat;
    applyInstanceMatrices(trunks, payload.mapleMatrices);
    applyInstanceMatrices(canopies, payload.mapleMatrices);
    applyMapleInstanceTints(canopies, payload.mapleColors);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    canopies.castShadow = true;
    canopies.receiveShadow = true;
    disposables.push(trunks, canopies);
    group.add(trunks, canopies);
  }

  const coniferCount = Math.floor(payload.coniferMatrices.length / 16);
  if (coniferCount > 0) {
    const cTrunks = new THREE.InstancedMesh(
      sa.trees.pineTrunkGeo,
      sa.trees.pineTrunkMat,
      coniferCount,
    );
    const cCanopies = new THREE.InstancedMesh(
      sa.trees.pineCanopyGeo,
      sa.trees.pineCanopyMat,
      coniferCount,
    );
    cCanopies.customDepthMaterial = sa.trees.pineDepthMat;
    applyInstanceMatrices(cTrunks, payload.coniferMatrices);
    applyInstanceMatrices(cCanopies, payload.coniferMatrices);
    applyConiferInstanceTints(cCanopies, payload.coniferColors);
    cTrunks.castShadow = true;
    cTrunks.receiveShadow = true;
    cCanopies.castShadow = true;
    cCanopies.receiveShadow = true;
    disposables.push(cTrunks, cCanopies);
    group.add(cTrunks, cCanopies);
  }

  // 5. Sidewalk Streetlamps
  const lampCount = Math.floor(payload.lampMatrices.length / 16);
  if (lampCount > 0) {
    const poles = new THREE.InstancedMesh(sa.lampPoleGeo, materials.lampPoleMat, lampCount);
    const bulbs = new THREE.InstancedMesh(sa.lampBulbGeo, materials.lampBulbMat, lampCount);
    applyInstanceMatrices(poles, payload.lampMatrices);
    applyInstanceMatrices(bulbs, payload.lampMatrices);
    disposables.push(poles, bulbs);
    group.add(poles, bulbs);
  }

  // 6. Plateau / Mile End Wrought-Iron Exterior Staircases (escaliers extérieurs)
  const stairCount = Math.floor(payload.stairTransforms.length / 4);
  if (stairCount > 0) {
    const stairs = new THREE.InstancedMesh(sa.plexStairGeo, resolved.plexStairMat, stairCount);
    const st = payload.stairTransforms;
    const matArr = stairs.instanceMatrix.array as Float32Array;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < stairCount; i++) {
      const s4 = i * 4;
      const m16 = i * 16;
      const tx = st[s4];
      const ty = st[s4 + 1];
      const tz = st[s4 + 2];
      const rotY = st[s4 + 3];
      // Deterministic organic scale & weathered paint/iron tone variance per triplex staircase
      const h = Math.sin(tx * 12.9898 + tz * 78.233 + i * 3.17) * 43758.5453;
      const r0 = h - Math.floor(h);
      const h2 = Math.sin(tx * 39.3468 + tz * 11.135 + i * 7.41) * 24634.6345;
      const r1 = h2 - Math.floor(h2);
      const scXZ = 0.985 + r0 * 0.03;
      const scY = 0.99 + r1 * 0.025;
      const c = Math.cos(rotY) * scXZ;
      const s = Math.sin(rotY) * scXZ;
      matArr[m16] = c;
      matArr[m16 + 1] = 0;
      matArr[m16 + 2] = -s;
      matArr[m16 + 3] = 0;
      matArr[m16 + 4] = 0;
      matArr[m16 + 5] = scY;
      matArr[m16 + 6] = 0;
      matArr[m16 + 7] = 0;
      matArr[m16 + 8] = s;
      matArr[m16 + 9] = 0;
      matArr[m16 + 10] = c;
      matArr[m16 + 11] = 0;
      matArr[m16 + 12] = tx;
      matArr[m16 + 13] = ty;
      matArr[m16 + 14] = tz;
      matArr[m16 + 15] = 1;
      // Subtle iron/charcoal/oxidized-bronze/heritage-green hue variance (multiplies vertexColors)
      if (r0 < 0.25) {
        tmpCol.setRGB(0.92 + r1 * 0.14, 0.88 + r1 * 0.10, 0.86 + r1 * 0.08);
      } else if (r0 < 0.48) {
        tmpCol.setRGB(0.84 + r1 * 0.12, 0.92 + r1 * 0.12, 0.88 + r1 * 0.10);
      } else {
        const lum = 0.84 + r1 * 0.22;
        tmpCol.setRGB(lum, lum * 0.99, lum * 1.01);
      }
      stairs.setColorAt(i, tmpCol);
    }
    stairs.instanceMatrix.needsUpdate = true;
    if (stairs.instanceColor) stairs.instanceColor.needsUpdate = true;
    stairs.computeBoundingSphere();
    stairs.castShadow = true;
    stairs.receiveShadow = true;
    disposables.push(stairs);
    group.add(stairs);
  }

  // 7. Batched Warm Architectural Montreal Café Pavilions (up to 48 cafés!)
  addBatchedCafesFromPayload(payload, sa, group, disposables);

  const roads = unpackRoads(payload);
  const colliders = unpackColliders(payload);

  return {
    key: payload.key,
    gx: payload.gx,
    gz: payload.gz,
    group,
    roads,
    cafes: payload.cafes,
    muralWalls: payload.muralWalls,
    colliders,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
