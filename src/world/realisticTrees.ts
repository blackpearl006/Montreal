import * as THREE from 'three';
import type { WorldSeason } from './types';

/**
 * Shared geometry, material, texture, and shadow assets for realistic multi-branch
 * Montreal Sugar Maples and Mount Royal White Pines / Spruces.
 *
 * Strictly 4 InstancedMesh draw calls per chunk max:
 * `mapleTrunk`, `mapleCanopy`, `pineTrunk`, `pineCanopy`.
 */
export interface RealisticTreeAssets {
  mapleTrunkGeo: THREE.BufferGeometry;
  mapleCanopyGeo: THREE.BufferGeometry;
  pineTrunkGeo: THREE.BufferGeometry;
  pineCanopyGeo: THREE.BufferGeometry;
  mapleTrunkMat: THREE.MeshStandardMaterial;
  mapleCanopyMat: THREE.MeshStandardMaterial;
  mapleDepthMat: THREE.MeshDepthMaterial;
  pineTrunkMat: THREE.MeshStandardMaterial;
  pineCanopyMat: THREE.MeshStandardMaterial;
  pineDepthMat: THREE.MeshDepthMaterial;
  updateMood: (
    snowFactor: number,
    isNight: boolean,
    isGolden?: boolean,
    isRain?: boolean,
    season?: WorldSeason,
  ) => void;
  dispose: () => void;
}

const LEAF_ALPHA_TEST = 0.42;

// ============================================================================
// DETERMINISTIC PRNG & CANVAS HELPERS
// ============================================================================

function makeRng(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Fill transparent pixels (alpha < 8) with a neutral foliage RGB while preserving alpha = 0.
 * Eliminates dark black halos caused by bilinear/mipmap filtering of premultiplied black
 * transparent pixels against alpha-tested leaf edges.
 */
function bleedTransparentRgb(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fillR: number,
  fillG: number,
  fillB: number,
): void {
  if (typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) {
      d[i] = fillR;
      d[i + 1] = fillG;
      d[i + 2] = fillB;
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ============================================================================
// 1. BOTANICAL 512x512 LEAF-CLUSTER ALPHA SPRIG TEXTURES
// ============================================================================

/**
 * Paint a serrated 5-lobed Montreal Sugar Maple leaf (Acer saccharum) centered
 * around its palmate base with 3 major upper lobes, 2 basal lobes, serrated tips,
 * and faint radiating palmate veins.
 */
function drawSugarMapleLeaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angle: number,
  baseColor: string,
  tipColor: string,
  veinColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.scale(size, size);

  // Delicate petiole stalk
  ctx.strokeStyle = '#5c4730';
  ctx.lineWidth = 0.06;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0.34);
  ctx.lineTo(0, 0.06);
  ctx.stroke();

  // 5-lobed serrated Sugar Maple silhouette (local -Y is leaf tip)
  const g = ctx.createLinearGradient(0, 0.25, 0, -1.05);
  g.addColorStop(0, baseColor);
  g.addColorStop(1, tipColor);
  ctx.fillStyle = g;

  ctx.beginPath();
  ctx.moveTo(0, 0.14);
  // Right basal lobe
  ctx.lineTo(0.24, 0.22);
  ctx.lineTo(0.48, 0.14);
  ctx.lineTo(0.36, 0.01);
  // Right sinus -> wide right main lobe with serrated side teeth
  ctx.lineTo(0.56, -0.05);
  ctx.lineTo(0.84, -0.14);
  ctx.lineTo(0.72, -0.26);
  ctx.lineTo(0.92, -0.44);
  ctx.lineTo(0.64, -0.44);
  ctx.lineTo(0.68, -0.58);
  ctx.lineTo(0.42, -0.46);
  // Upper-right sinus -> central main lobe with crisp serrated shoulders
  ctx.lineTo(0.34, -0.66);
  ctx.lineTo(0.44, -0.78);
  ctx.lineTo(0.22, -0.82);
  ctx.lineTo(0, -1.06);
  // Central lobe left side
  ctx.lineTo(-0.22, -0.82);
  ctx.lineTo(-0.44, -0.78);
  ctx.lineTo(-0.34, -0.66);
  // Upper-left sinus -> wide left main lobe
  ctx.lineTo(-0.42, -0.46);
  ctx.lineTo(-0.68, -0.58);
  ctx.lineTo(-0.64, -0.44);
  ctx.lineTo(-0.92, -0.44);
  ctx.lineTo(-0.72, -0.26);
  ctx.lineTo(-0.84, -0.14);
  ctx.lineTo(-0.56, -0.05);
  // Left basal lobe
  ctx.lineTo(-0.36, 0.01);
  ctx.lineTo(-0.48, 0.14);
  ctx.lineTo(-0.24, 0.22);
  ctx.closePath();
  ctx.fill();

  // Subtle dark leaf edge outline for separation inside dense clusters
  ctx.strokeStyle = 'rgba(26, 48, 20, 0.28)';
  ctx.lineWidth = 0.032;
  ctx.stroke();

  // Five faint palmate leaf veins radiating from petiole junction
  ctx.strokeStyle = veinColor;
  ctx.lineWidth = 0.034;
  ctx.beginPath();
  ctx.moveTo(0, 0.06);
  ctx.lineTo(0, -0.92);
  ctx.moveTo(0, 0.02);
  ctx.lineTo(0.76, -0.36);
  ctx.moveTo(0, 0.02);
  ctx.lineTo(-0.76, -0.36);
  ctx.moveTo(0, 0.08);
  ctx.lineTo(0.38, 0.12);
  ctx.moveTo(0, 0.08);
  ctx.lineTo(-0.38, 0.12);
  ctx.stroke();

  ctx.restore();
}

/**
 * Create a 512x512 alpha-tested botanical Montreal Sugar Maple leaf cluster texture:
 * radiating woody brown twigs covered with ~96 overlapping serrated 5-lobed leaves
 * grading from deep forest green interior to sunlit lime/emerald tips with organic sky gaps.
 */
export function createMapleLeafClusterTexture(): THREE.CanvasTexture | null {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(42071);

  // 1. Radiating woody twigs (central stem + 7 forked branches + secondary shoots)
  interface TwigNode {
    x: number;
    y: number;
    ang: number;
    dist: number;
  }
  const twigAnchors: TwigNode[] = [];

  const drawTwig = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w0: number,
    w1: number,
  ) => {
    const mx = (x0 + x1) * 0.5 + (rand() - 0.5) * 18;
    const my = (y0 + y1) * 0.5 + (rand() - 0.5) * 18;
    ctx.strokeStyle = '#4e3927';
    ctx.lineCap = 'round';
    ctx.lineWidth = (w0 + w1) * 0.5 + 1.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();

    ctx.strokeStyle = '#73573d';
    ctx.lineWidth = Math.max(1.2, (w0 + w1) * 0.28);
    ctx.beginPath();
    ctx.moveTo(x0 - 1, y0);
    ctx.quadraticCurveTo(mx - 1, my, x1 - 0.5, y1);
    ctx.stroke();

    const ang = Math.atan2(y1 - y0, x1 - x0);
    const steps = 4;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const it = 1 - t;
      const px = it * it * x0 + 2 * it * t * mx + t * t * x1;
      const py = it * it * y0 + 2 * it * t * my + t * t * y1;
      const dist = Math.hypot(px - 256, py - 246) / 228;
      twigAnchors.push({ x: px, y: py, ang, dist });
    }
  };

  // Main woody shoot entering from bottom center
  drawTwig(256, 476, 256, 256, 8.5, 4.5);
  drawTwig(256, 256, 252, 92, 4.5, 1.8);

  // 6 primary radiating forks leaving organic radial gaps for sky light
  const branchSpecs = [
    { sx: 256, sy: 382, ex: 112, ey: 336, w: 4.5 },
    { sx: 256, sy: 368, ex: 404, ey: 326, w: 4.5 },
    { sx: 256, sy: 298, ex: 78, ey: 204, w: 4.0 },
    { sx: 256, sy: 288, ex: 432, ey: 196, w: 4.0 },
    { sx: 255, sy: 222, ex: 132, ey: 102, w: 3.4 },
    { sx: 255, sy: 214, ex: 386, ey: 98, w: 3.4 },
  ];
  for (const b of branchSpecs) {
    drawTwig(b.sx, b.sy, b.ex, b.ey, b.w, 1.4);
    // Secondary sub-twiglet near midpoint
    const midX = (b.sx + b.ex) * 0.54;
    const midY = (b.sy + b.ey) * 0.54;
    const baseAng = Math.atan2(b.ey - b.sy, b.ex - b.sx);
    const subAng = baseAng + (rand() > 0.5 ? 0.52 : -0.52);
    const len = 56 + rand() * 34;
    drawTwig(midX, midY, midX + Math.cos(subAng) * len, midY + Math.sin(subAng) * len, 2.4, 1.1);
  }

  // 2. Paint 96 overlapping serrated 5-lobed Sugar Maple leaves in 3 depth layers
  const innerPalettes: readonly [string, string, string][] = [
    ['#38692d', '#4c8539', 'rgba(138, 192, 96, 0.34)'],
    ['#417534', '#589440', 'rgba(146, 200, 104, 0.36)'],
    ['#326028', '#467c35', 'rgba(128, 180, 90, 0.32)'],
  ];
  const midPalettes: readonly [string, string, string][] = [
    ['#4e8a3b', '#74b64c', 'rgba(182, 226, 124, 0.42)'],
    ['#599640', '#83c253', 'rgba(194, 234, 134, 0.44)'],
    ['#4a8238', '#6cac48', 'rgba(174, 218, 120, 0.40)'],
    ['#619c44', '#8cc858', 'rgba(202, 238, 142, 0.44)'],
  ];
  const outerPalettes: readonly [string, string, string][] = [
    ['#6dad48', '#a0d864', 'rgba(222, 248, 162, 0.48)'],
    ['#78b84e', '#b0e06e', 'rgba(232, 252, 174, 0.50)'],
    ['#65a445', '#92cf5c', 'rgba(214, 242, 152, 0.46)'],
  ];

  // Keep every leaf cleanly inside [24..488] so card edges never clip harshly
  const clampPos = (v: number, margin: number) => Math.max(margin, Math.min(size - margin, v));

  // Pass A: 28 interior deep forest green leaves
  for (let i = 0; i < 28; i++) {
    const anchor = twigAnchors[Math.floor(rand() * twigAnchors.length)];
    const pull = 0.45 + rand() * 0.42;
    const lx = clampPos(256 + (anchor.x - 256) * pull + (rand() - 0.5) * 46, 56);
    const ly = clampPos(248 + (anchor.y - 248) * pull + (rand() - 0.5) * 46, 56);
    const radialAng = Math.atan2(ly - 262, lx - 256) + Math.PI * 0.5 + (rand() - 0.5) * 1.1;
    const leafSize = 32 + rand() * 16;
    const [bCol, tCol, vCol] = innerPalettes[i % innerPalettes.length];
    drawSugarMapleLeaf(ctx, lx, ly, leafSize, radialAng, bCol, tCol, vCol);
  }

  // Pass B: 40 mid-crown emerald maple leaves distributed along twigs with airy spacing
  for (let i = 0; i < 40; i++) {
    const anchor = twigAnchors[(i * 3 + Math.floor(rand() * 5)) % twigAnchors.length];
    const jitter = 24 + rand() * 26;
    const jAng = rand() * Math.PI * 2;
    const lx = clampPos(anchor.x + Math.cos(jAng) * jitter, 46);
    const ly = clampPos(anchor.y + Math.sin(jAng) * jitter, 46);
    const outAng = Math.atan2(ly - 268, lx - 256) + Math.PI * 0.5 + (rand() - 0.5) * 0.9;
    const leafSize = 28 + rand() * 16;
    const [bCol, tCol, vCol] = midPalettes[i % midPalettes.length];
    drawSugarMapleLeaf(ctx, lx, ly, leafSize, outAng, bCol, tCol, vCol);
  }

  // Pass C: 28 outer sunlit lime/emerald maple tips catching sky light
  for (let i = 0; i < 28; i++) {
    const theta = (i / 28) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    // Slight 5-lobe organic cluster contour so perimeter isn't a mechanical circle
    const rFactor = 0.72 + 0.17 * Math.sin(theta * 5 + 0.6) + (rand() - 0.5) * 0.14;
    const rad = 188 * rFactor;
    const lx = clampPos(256 + Math.cos(theta) * rad, 38);
    const ly = clampPos(244 + Math.sin(theta) * rad * 0.96, 38);
    const outAng = theta + Math.PI * 0.5 + (rand() - 0.5) * 0.65;
    const leafSize = 24 + rand() * 14;
    const [bCol, tCol, vCol] = outerPalettes[i % outerPalettes.length];
    drawSugarMapleLeaf(ctx, lx, ly, leafSize, outAng, bCol, tCol, vCol);
  }

  // Eliminate dark mipmap halo around alpha cutouts
  bleedTransparentRgb(ctx, size, size, 94, 146, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a 512x512 alpha-tested Mount Royal evergreen spruce / Eastern White Pine bough texture:
 * central woody stem + drooping lateral twigs covered with ~700 crisp layered dark-emerald
 * to blue-spruce needles radiating from woody stems.
 * UV convention: v=0 (bottom of canvas, y=512) attaches at the trunk; v=1 (top, y=0) is the outer tip.
 */
export function createPineBoughTexture(): THREE.CanvasTexture | null {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(91813);

  interface NeedleTwig {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    needleLen: number;
    density: number;
  }
  const needleTwigs: NeedleTwig[] = [];

  const addWoodyBranch = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w: number,
    needleLen: number,
    density: number,
  ) => {
    ctx.strokeStyle = '#523a29';
    ctx.lineCap = 'round';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = '#73543d';
    ctx.lineWidth = Math.max(1, w * 0.35);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    needleTwigs.push({ x0, y0, x1, y1, needleLen, density });
  };

  // Main woody pine bough spine running from trunk attachment (y=490) to feathery tip (y=42)
  addWoodyBranch(256, 490, 256, 42, 8.5, 44, 58);

  // 7 pairs of sweeping lateral spruce/pine shoots tapering cleanly toward the outer tip
  const rows = [
    { y: 446, span: 192, drop: -22, w: 5.0, nLen: 46, dens: 36 },
    { y: 392, span: 204, drop: -30, w: 4.8, nLen: 44, dens: 38 },
    { y: 334, span: 186, drop: -38, w: 4.4, nLen: 42, dens: 34 },
    { y: 274, span: 162, drop: -44, w: 3.8, nLen: 38, dens: 30 },
    { y: 214, span: 130, drop: -48, w: 3.2, nLen: 35, dens: 26 },
    { y: 154, span: 94, drop: -46, w: 2.6, nLen: 31, dens: 20 },
    { y: 98, span: 56, drop: -38, w: 2.0, nLen: 26, dens: 14 },
  ];

  for (const r of rows) {
    for (const side of [-1, 1]) {
      const sy = r.y + (rand() - 0.5) * 10;
      const ex = 256 + side * (r.span + (rand() - 0.5) * 14);
      const ey = sy + r.drop + (rand() - 0.5) * 12;
      addWoodyBranch(256, sy, ex, ey, r.w, r.nLen, r.dens);

      // Forked sub-spray mid-way along wider lower boughs for feathery fullness
      if (r.span > 110) {
        const mx = 256 + side * r.span * 0.52;
        const my = sy + r.drop * 0.52;
        const subEx = mx + side * (r.span * 0.34);
        const subEy = my - 34 - rand() * 14;
        addWoodyBranch(mx, my, subEx, subEy, r.w * 0.65, r.nLen * 0.82, Math.floor(r.dens * 0.55));
      }
    }
  }

  // Paint ~700+ crisp layered pine/spruce needles in 3 depth passes (deep shadow -> boreal body -> blue-spruce tips)
  const passes: ReadonlyArray<{
    colors: readonly string[];
    widthMul: number;
    lenMul: number;
    spreadBias: number;
  }> = [
    {
      colors: ['#1e4332', '#244d39', '#295740'],
      widthMul: 3.1,
      lenMul: 1.06,
      spreadBias: 0.78,
    },
    {
      colors: ['#316a4f', '#39775a', '#356f5c', '#418061'],
      widthMul: 2.4,
      lenMul: 0.96,
      spreadBias: 0.62,
    },
    {
      colors: ['#4f9374', '#5ca084', '#66aa90', '#548e7d'],
      widthMul: 1.75,
      lenMul: 0.84,
      spreadBias: 0.46,
    },
  ];

  ctx.lineCap = 'round';
  for (let p = 0; p < passes.length; p++) {
    const pass = passes[p];
    for (let tIdx = 0; tIdx < needleTwigs.length; tIdx++) {
      const tw = needleTwigs[tIdx];
      const baseAng = Math.atan2(tw.y1 - tw.y0, tw.x1 - tw.x0);
      const count = Math.max(8, Math.floor(tw.density * (p === 2 ? 0.65 : 0.9)));
      for (let i = 0; i < count; i++) {
        const u = (i + rand() * 0.7) / count;
        const bx = tw.x0 + (tw.x1 - tw.x0) * u;
        const by = tw.y0 + (tw.y1 - tw.y0) * u;
        const side = i % 2 === 0 ? 1 : -1;
        const flare = pass.spreadBias + (rand() - 0.5) * 0.42;
        const nAng = baseAng + side * flare;
        const taper = 1.0 - u * 0.34;
        const nLen = tw.needleLen * pass.lenMul * taper * (0.78 + rand() * 0.42);
        const nx = Math.max(10, Math.min(size - 10, bx + Math.cos(nAng) * nLen));
        const ny = Math.max(10, Math.min(size - 10, by + Math.sin(nAng) * nLen));

        ctx.strokeStyle = pass.colors[(i + tIdx) % pass.colors.length];
        ctx.lineWidth = pass.widthMul * (0.85 + rand() * 0.35);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }
    }
  }

  // Re-hint woody central spine slightly so woody bough structure peeks through needles
  ctx.strokeStyle = 'rgba(92, 66, 46, 0.62)';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(256, 486);
  ctx.lineTo(256, 150);
  ctx.stroke();

  // Eliminate dark mipmap halo around feathery pine needles
  bleedTransparentRgb(ctx, size, size, 52, 98, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 2. INSTANT PROCEDURAL BARK FALLBACK + PROGRESSIVE POLY HAVEN WEBP LOADER
// ============================================================================

function createProceduralBarkFallback(species: 'maple' | 'pine'): THREE.CanvasTexture | null {
  const w = 128;
  const h = 128;
  const canvas = makeCanvas(w, h);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = makeRng(species === 'maple' ? 5117 : 8329);
  ctx.fillStyle = species === 'maple' ? '#6a594b' : '#5e4535';
  ctx.fillRect(0, 0, w, h);

  // Vertical bark furrows & scales for crisp frame-1 appearance before WebP arrives
  for (let i = 0; i < 420; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const bw = 2 + Math.floor(rand() * (species === 'maple' ? 5 : 8));
    const bh = 14 + Math.floor(rand() * 34);
    const bright = rand() > 0.45;
    if (species === 'maple') {
      ctx.fillStyle = bright ? 'rgba(148, 132, 118, 0.24)' : 'rgba(42, 34, 28, 0.32)';
    } else {
      ctx.fillStyle = bright ? 'rgba(138, 96, 68, 0.26)' : 'rgba(38, 25, 18, 0.34)';
    }
    ctx.fillRect(x, y, bw, bh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function resolvePbrUrl(filename: string): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(`./textures/pbr/${filename}`, document.baseURI).href;
    } catch {
      // fall through to relative path
    }
  }
  return `./textures/pbr/${filename}`;
}

function loadBarkPbrProgressive(
  mat: THREE.MeshStandardMaterial,
  diffFile: string,
  norFile: string,
  normalStrength: number,
  fallbackTex: THREE.CanvasTexture | null,
  trackedTextures: Set<THREE.Texture>,
  isDisposed: () => boolean,
): void {
  // Skip network TextureLoader in headless Node / Vitest environments
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;

  const loader = new THREE.TextureLoader();

  loader.load(
    resolvePbrUrl(diffFile),
    (tex) => {
      if (isDisposed()) {
        tex.dispose();
        return;
      }
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      trackedTextures.add(tex);
      mat.map = tex;
      mat.needsUpdate = true;
      if (fallbackTex && trackedTextures.has(fallbackTex)) {
        trackedTextures.delete(fallbackTex);
        fallbackTex.dispose();
      }
    },
    undefined,
    () => {
      // Keep procedural bark fallback silently if offline or asset unavailable
    },
  );

  loader.load(
    resolvePbrUrl(norFile),
    (tex) => {
      if (isDisposed()) {
        tex.dispose();
        return;
      }
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = 4;
      trackedTextures.add(tex);
      mat.normalMap = tex;
      mat.normalScale.set(normalStrength, normalStrength);
      mat.needsUpdate = true;
    },
    undefined,
    () => {
      // Keep flat normal fallback silently if offline or asset unavailable
    },
  );
}

// ============================================================================
// 3. MULTI-BRANCH TRUNK & CURVED FROND CARD GEOMETRY BUILDERS
// ============================================================================

interface IndexedGeoAcc {
  pos: number[];
  norm: number[];
  uv: number[];
  col?: number[];
  idx: number[];
}

/**
 * Append a smooth tapered branch tube along a 3D spine polyline using parallel-transport
 * frames so bark UVs tile cleanly without twisting and branch tips close neatly.
 */
function appendBranchTube(
  acc: IndexedGeoAcc,
  spine: readonly [number, number, number][],
  radii: readonly number[],
  radialSegs: number,
  uvVScale = 0.65,
): void {
  const ringCount = spine.length;
  if (ringCount < 2) return;

  const pts = spine.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < ringCount; i++) {
    const t = new THREE.Vector3();
    if (i === 0) {
      t.subVectors(pts[1], pts[0]);
    } else if (i === ringCount - 1) {
      t.subVectors(pts[i], pts[i - 1]);
    } else {
      t.subVectors(pts[i + 1], pts[i - 1]);
    }
    if (t.lengthSq() < 1e-8) t.set(0, 1, 0);
    t.normalize();
    tangents.push(t);
  }

  // Initial orthogonal frame
  const refAxis =
    Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const frameN = new THREE.Vector3().crossVectors(tangents[0], refAxis).normalize();
  const frameB = new THREE.Vector3().crossVectors(tangents[0], frameN).normalize();
  const q = new THREE.Quaternion();

  const stride = radialSegs + 1;
  const baseVertex = acc.pos.length / 3;
  let arcLen = 0;

  for (let r = 0; r < ringCount; r++) {
    if (r > 0) {
      arcLen += pts[r].distanceTo(pts[r - 1]);
      q.setFromUnitVectors(tangents[r - 1], tangents[r]);
      frameN.applyQuaternion(q).normalize();
      frameB.crossVectors(tangents[r], frameN).normalize();
    }
    const rad = radii[r];
    const vCoord = arcLen * uvVScale;
    const p = pts[r];

    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);

      const nx = frameN.x * ca + frameB.x * sa;
      const ny = frameN.y * ca + frameB.y * sa;
      const nz = frameN.z * ca + frameB.z * sa;

      acc.pos.push(p.x + nx * rad, p.y + ny * rad, p.z + nz * rad);
      acc.norm.push(nx, ny, nz);
      acc.uv.push(u, vCoord);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = baseVertex + r * stride + s;
      const b = a + 1;
      const c = baseVertex + (r + 1) * stride + s;
      const d = c + 1;
      acc.idx.push(a, b, d, a, d, c);
    }
  }
}

/**
 * Append a 2x2 subdivided curved dome/cup leaf frond card (9 vertices, 8 triangles).
 * Bending across both U and V ensures cards never look flat edge-on from any camera angle.
 * Vertex normals blend 65% outward radial crown direction + 35% curved card normal so
 * intersecting cards shade as one cohesive sunlit foliage volume.
 */
function appendMapleFrondCard(
  acc: IndexedGeoAcc,
  center: readonly [number, number, number],
  width: number,
  height: number,
  yaw: number,
  pitch: number,
  roll: number,
  cupDepth: number,
  crownCenter: readonly [number, number, number],
  crownRadius: number,
): void {
  const euler = new THREE.Euler(pitch, yaw, roll, 'YXZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const offset = new THREE.Vector3(center[0], center[1], center[2]);
  const vPos = new THREE.Vector3();
  const localNorm = new THREE.Vector3();
  const radialNorm = new THREE.Vector3();
  const finalNorm = new THREE.Vector3();

  const seg = 2; // 2x2 grid = 9 verts, 8 tris per curved frond
  const baseVert = acc.pos.length / 3;

  for (let iy = 0; iy <= seg; iy++) {
    const v = iy / seg;
    const ny = (v - 0.5) * 2; // -1..+1
    for (let ix = 0; ix <= seg; ix++) {
      const u = ix / seg;
      const nx = (u - 0.5) * 2; // -1..+1

      // Parabolic dome/cup bend: center bulges +Z, outer corners curve gently back -Z
      const dome = cupDepth * (1.0 - 0.55 * (nx * nx + ny * ny));
      vPos.set(nx * width * 0.5, ny * height * 0.5, dome).applyQuaternion(quat).add(offset);

      // Analytical surface normal of parabolic cup transformed by card rotation
      localNorm
        .set(cupDepth * 1.1 * nx, cupDepth * 1.1 * ny, 1.0)
        .normalize()
        .applyQuaternion(quat);

      // Radial crown normal biased slightly skyward for crisp sunlight + dappled underside
      radialNorm
        .set(
          vPos.x - crownCenter[0],
          (vPos.y - crownCenter[1]) * 1.15 + 0.55,
          vPos.z - crownCenter[2],
        )
        .normalize();

      finalNorm.copy(radialNorm).multiplyScalar(0.68).addScaledVector(localNorm, 0.32).normalize();

      // Subtle grayscale AO: darker interior/underside (0.64) -> bright sunlit crown top (1.12)
      const dx = vPos.x - crownCenter[0];
      const dy = vPos.y - crownCenter[1];
      const dz = vPos.z - crownCenter[2];
      const distNorm = Math.min(1.15, Math.hypot(dx, dy, dz) / crownRadius);
      const heightT = Math.max(0, Math.min(1, (vPos.y - 3.1) / 4.4));
      const ao = 0.62 + distNorm * 0.24 + heightT * 0.28;

      acc.pos.push(vPos.x, vPos.y, vPos.z);
      acc.norm.push(finalNorm.x, finalNorm.y, finalNorm.z);
      acc.uv.push(u, v);
      acc.col!.push(ao, ao, ao);
    }
  }

  const stride = seg + 1;
  for (let iy = 0; iy < seg; iy++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = baseVert + iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      acc.idx.push(a, b, d, a, d, c);
    }
  }
}

/**
 * Append a 2x2 curved drooping pine needle-bough frond anchored at the trunk (v=0)
 * and arcing outward/downward to its feathery tip (v=1).
 */
function appendPineBoughCard(
  acc: IndexedGeoAcc,
  anchorY: number,
  azimuth: number,
  length: number,
  width: number,
  droopRad: number,
  archHeight: number,
  tierT: number,
): void {
  const dirX = Math.cos(azimuth);
  const dirZ = Math.sin(azimuth);
  const sideX = -dirZ;
  const sideZ = dirX;

  const seg = 2; // 9 verts, 8 tris per drooping bough
  const baseVert = acc.pos.length / 3;
  const vNorm = new THREE.Vector3();

  for (let iy = 0; iy <= seg; iy++) {
    const v = iy / seg; // 0 = trunk stem, 1 = outer bough tip
    const along = v * length;
    // Natural spruce bough curve: droops gracefully outward, slight graceful tip lift
    const dropY = -Math.sin(droopRad) * along + archHeight * Math.sin(v * Math.PI);
    const outR = Math.cos(droopRad) * along;

    for (let ix = 0; ix <= seg; ix++) {
      const u = ix / seg;
      const across = (u - 0.5) * 2; // -1..+1
      // Gentle cross-arch so boughs have volumetric profile when viewed edge-on
      const crossDip = -Math.abs(across) * width * 0.14 * (0.4 + 0.6 * v);
      const lateral = across * width * 0.5;

      const px = dirX * outR + sideX * lateral;
      const py = anchorY + dropY + crossDip;
      const pz = dirZ * outR + sideZ * lateral;

      // Blended upward-outward conical evergreen normal so boughs catch sky light softly
      vNorm
        .set(
          dirX * (0.48 + 0.25 * v) + sideX * across * 0.34,
          0.74 - 0.14 * Math.abs(across) + tierT * 0.16,
          dirZ * (0.48 + 0.25 * v) + sideZ * across * 0.34,
        )
        .normalize();

      // Vertex-color AO: darker shaded pine interior near trunk -> sunlit evergreen tips & apex
      const ao = 0.56 + v * 0.34 + tierT * 0.22;

      acc.pos.push(px, py, pz);
      acc.norm.push(vNorm.x, vNorm.y, vNorm.z);
      acc.uv.push(u, v);
      acc.col!.push(ao, ao, ao);
    }
  }

  const stride = seg + 1;
  for (let iy = 0; iy < seg; iy++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = baseVert + iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      acc.idx.push(a, b, d, a, d, c);
    }
  }
}

/**
 * Append an upright curved spire card for the feathery evergreen treetop apex.
 */
function appendPineApexCard(
  acc: IndexedGeoAcc,
  baseY: number,
  height: number,
  width: number,
  yaw: number,
): void {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const seg = 2;
  const baseVert = acc.pos.length / 3;
  const vNorm = new THREE.Vector3();

  for (let iy = 0; iy <= seg; iy++) {
    const v = iy / seg;
    for (let ix = 0; ix <= seg; ix++) {
      const u = ix / seg;
      const across = (u - 0.5) * 2;
      const bulge = (1.0 - across * across) * 0.10;
      const lx = across * width * 0.5;
      const px = lx * cosY - bulge * sinY;
      const py = baseY + v * height;
      const pz = lx * sinY + bulge * cosY;

      vNorm.set(-sinY * 0.45 + across * cosY * 0.35, 0.82, cosY * 0.45 + across * sinY * 0.35).normalize();
      const ao = 0.88 + v * 0.24;

      acc.pos.push(px, py, pz);
      acc.norm.push(vNorm.x, vNorm.y, vNorm.z);
      acc.uv.push(u, v);
      acc.col!.push(ao, ao, ao);
    }
  }

  const stride = seg + 1;
  for (let iy = 0; iy < seg; iy++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = baseVert + iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      acc.idx.push(a, b, d, a, d, c);
    }
  }
}

function finalizeIndexedGeo(acc: IndexedGeoAcc): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  if (acc.col && acc.col.length === acc.pos.length) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  }
  geo.setIndex(acc.idx);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build true multi-branch Montreal Sugar Maple geometry (~7.6m tall at scale=1.0,
 * matching existing chunkBuffers.ts matrix conventions with buried root flare at y=-0.30m):
 * - Trunk: flared base + organic stem + 5 angled ascending main branches (~220 tris).
 * - Canopy: 15 intersecting curved frond cards anchored around branch tips (~120 tris).
 */
function buildSugarMapleGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
} {
  const trunkAcc: IndexedGeoAcc = { pos: [], norm: [], uv: [], idx: [] };

  // Main trunk with flared root collar buried to -0.30m so sloped terrain never exposes roots
  appendBranchTube(
    trunkAcc,
    [
      [0.0, -0.30, 0.0],
      [0.01, 0.35, -0.01],
      [0.04, 1.45, -0.02],
      [0.02, 2.55, 0.02],
      [-0.01, 3.65, 0.03],
      [-0.06, 5.15, 0.05],
    ],
    [0.34, 0.24, 0.20, 0.175, 0.115, 0.045],
    7,
    0.72,
  );

  // 5 angled ascending main branches forming a real Sugar Maple Y / umbrella vase crown
  const branchConfigs = [
    { az: 0.24, forkY: 2.38, midR: 0.92, midY: 3.72, tipR: 1.92, tipY: 5.08, r0: 0.125 },
    { az: 1.48, forkY: 2.52, midR: 0.88, midY: 3.92, tipR: 1.84, tipY: 5.38, r0: 0.120 },
    { az: 2.74, forkY: 2.34, midR: 0.96, midY: 3.68, tipR: 1.98, tipY: 4.98, r0: 0.125 },
    { az: 4.02, forkY: 2.60, midR: 0.84, midY: 4.04, tipR: 1.76, tipY: 5.52, r0: 0.115 },
    { az: 5.26, forkY: 2.44, midR: 0.90, midY: 3.82, tipR: 1.88, tipY: 5.20, r0: 0.120 },
  ];

  for (const b of branchConfigs) {
    const cx = Math.cos(b.az);
    const cz = Math.sin(b.az);
    // Slight lateral S-curve offset for organic asymmetry
    const px = -cz * 0.12;
    const pz = cx * 0.12;
    appendBranchTube(
      trunkAcc,
      [
        [cx * 0.04, b.forkY, cz * 0.04],
        [cx * b.midR + px, b.midY, cz * b.midR + pz],
        [cx * b.tipR - px * 0.5, b.tipY, cz * b.tipR - pz * 0.5],
      ],
      [b.r0, b.r0 * 0.66, 0.038],
      5,
      0.85,
    );
  }

  // Canopy: 15 curved domed frond cards anchored around branch tips + upper crown
  const canopyAcc: IndexedGeoAcc = { pos: [], norm: [], uv: [], col: [], idx: [] };
  const crownCenter: readonly [number, number, number] = [0, 5.15, 0];
  const crownRadius = 2.65;

  // A. 5 outer branch-tip dome fronds (angled outward forming full leafy umbrella perimeter)
  for (let i = 0; i < branchConfigs.length; i++) {
    const b = branchConfigs[i];
    const cx = Math.cos(b.az);
    const cz = Math.sin(b.az);
    const r = b.tipR * 0.94;
    const fy = b.tipY - 0.12;
    // Card +Z points outward/slightly skyward along branch azimuth
    const yaw = Math.atan2(cx, cz);
    const pitch = -0.58 - (i % 2) * 0.14;
    const roll = (i % 2 === 0 ? 1 : -1) * 0.22;
    appendMapleFrondCard(
      canopyAcc,
      [cx * r, fy, cz * r],
      2.58,
      2.46,
      yaw,
      pitch,
      roll,
      0.34,
      crownCenter,
      crownRadius,
    );
  }

  // B. 5 intersecting mid-branch cross-baffle fronds (prevents edge-on gaps from street level)
  for (let i = 0; i < branchConfigs.length; i++) {
    const b = branchConfigs[i];
    const azShift = b.az + 0.56;
    const cx = Math.cos(azShift);
    const cz = Math.sin(azShift);
    const r = 1.24 + (i % 2) * 0.20;
    const fy = 4.65 + (i % 3) * 0.30;
    const yaw = Math.atan2(cx, cz) + Math.PI * 0.42;
    const pitch = -0.34 + (i % 2) * 0.16;
    const roll = (i % 2 === 0 ? -0.28 : 0.26);
    appendMapleFrondCard(
      canopyAcc,
      [cx * r, fy, cz * r],
      2.42,
      2.28,
      yaw,
      pitch,
      roll,
      0.28,
      crownCenter,
      crownRadius,
    );
  }

  // C. 3 upper-shoulder crown fronds bridging side boughs to the sunlit top
  for (let i = 0; i < 3; i++) {
    const az = i * ((Math.PI * 2) / 3) + 0.72;
    const cx = Math.cos(az);
    const cz = Math.sin(az);
    const yaw = Math.atan2(cx, cz);
    appendMapleFrondCard(
      canopyAcc,
      [cx * 1.05, 6.08 + (i % 2) * 0.22, cz * 1.05],
      2.48,
      2.32,
      yaw,
      -0.96,
      (i - 1) * 0.18,
      0.34,
      crownCenter,
      crownRadius,
    );
  }

  // D. 2 crossed crown-crest dome caps (lush irregular top silhouette for drone & elevated views)
  appendMapleFrondCard(
    canopyAcc,
    [0.08, 6.68, -0.06],
    2.62,
    2.50,
    0.35,
    -1.26,
    0.14,
    0.42,
    crownCenter,
    crownRadius,
  );
  appendMapleFrondCard(
    canopyAcc,
    [-0.12, 6.52, 0.10],
    2.48,
    2.38,
    1.85,
    -1.08,
    -0.18,
    0.38,
    crownCenter,
    crownRadius,
  );

  return {
    trunkGeo: finalizeIndexedGeo(trunkAcc),
    canopyGeo: finalizeIndexedGeo(canopyAcc),
  };
}

/**
 * Build Mount Royal Conifer / White Pine geometry (~8.9m tall at scale=1.0,
 * matching existing chunkBuffers.ts matrix conventions with buried root base at y=-0.35m):
 * - Trunk: straight tapered bark stem (~48 tris).
 * - Canopy: 5 tiered whorls of drooping needle-bough cards + 2 crossed apex spire fronds (19 cards = 152 tris).
 */
function buildMountRoyalPineGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
} {
  const trunkAcc: IndexedGeoAcc = { pos: [], norm: [], uv: [], idx: [] };

  // Straight tapered evergreen trunk buried to -0.35m for Mount Royal's steep hillsides
  appendBranchTube(
    trunkAcc,
    [
      [0.0, -0.35, 0.0],
      [0.0, 0.55, 0.0],
      [0.02, 2.85, -0.01],
      [-0.01, 5.40, 0.02],
      [0.0, 7.75, 0.0],
    ],
    [0.24, 0.175, 0.135, 0.075, 0.022],
    6,
    0.78,
  );

  const canopyAcc: IndexedGeoAcc = { pos: [], norm: [], uv: [], col: [], idx: [] };

  // 5 tiered whorls of drooping angled needle-bough cards (17 drooping boughs)
  const whorls = [
    { y: 2.62, count: 4, len: 2.44, w: 1.92, droop: 0.38, arch: 0.24, azOff: 0.18, t: 0.08 },
    { y: 3.74, count: 4, len: 2.16, w: 1.72, droop: 0.34, arch: 0.22, azOff: 0.94, t: 0.30 },
    { y: 4.84, count: 4, len: 1.80, w: 1.48, droop: 0.27, arch: 0.18, azOff: 0.52, t: 0.54 },
    { y: 5.90, count: 3, len: 1.42, w: 1.22, droop: 0.18, arch: 0.14, azOff: 1.18, t: 0.76 },
    { y: 6.86, count: 2, len: 1.04, w: 0.96, droop: 0.04, arch: 0.10, azOff: 0.36, t: 0.92 },
  ];

  for (let wi = 0; wi < whorls.length; wi++) {
    const wh = whorls[wi];
    for (let bi = 0; bi < wh.count; bi++) {
      const az = wh.azOff + (bi / wh.count) * Math.PI * 2 + ((bi + wi) % 2 === 0 ? 0.09 : -0.08);
      const yJitter = ((bi % 2) - 0.5) * 0.22;
      const lenScale = 0.94 + ((bi * 3 + wi) % 3) * 0.06;
      appendPineBoughCard(
        canopyAcc,
        wh.y + yJitter,
        az,
        wh.len * lenScale,
        wh.w,
        wh.droop,
        wh.arch,
        wh.t,
      );
    }
  }

  // 6th crown tier: 2 crossed feathery evergreen spire cards capping the apex (y=7.30..8.92m)
  appendPineApexCard(canopyAcc, 7.28, 1.64, 1.16, 0.28);
  appendPineApexCard(canopyAcc, 7.28, 1.64, 1.16, 0.28 + Math.PI * 0.5);

  return {
    trunkGeo: finalizeIndexedGeo(trunkAcc),
    canopyGeo: finalizeIndexedGeo(canopyAcc),
  };
}

// ============================================================================
// 4. SNOW-DUSTING SHADER HOOK & INSTANCE COLOR CALIBRATION
// ============================================================================

interface FoliageSnowUniforms {
  uTreeSnowMix: { value: number };
  uTreeSnowColor: { value: THREE.Color };
  uSeasonAutumn: { value: number };
  uSeasonSpring: { value: number };
  uSeasonWinterBare: { value: number };
}

function attachUpperBoughSnowHook(
  mat: THREE.MeshStandardMaterial,
  uniforms: FoliageSnowUniforms,
  cacheKey: string,
): void {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeSnowMix = uniforms.uTreeSnowMix;
    shader.uniforms.uTreeSnowColor = uniforms.uTreeSnowColor;
    shader.uniforms.uSeasonAutumn = uniforms.uSeasonAutumn;
    shader.uniforms.uSeasonSpring = uniforms.uSeasonSpring;
    shader.uniforms.uSeasonWinterBare = uniforms.uSeasonWinterBare;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vTreeUp;\nvarying float vTreeInstSeed;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
vTreeUp = objectNormal.y;
#ifdef USE_INSTANCING
  vTreeInstSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
#else
  vTreeInstSeed = 0.5;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTreeSnowMix;
uniform vec3 uTreeSnowColor;
uniform float uSeasonAutumn;
uniform float uSeasonSpring;
uniform float uSeasonWinterBare;
varying float vTreeUp;
varying float vTreeInstSeed;`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `if (uSeasonWinterBare > 0.5 && diffuseColor.a < 0.999) discard;
#include <alphatest_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// Vibrant seasonal maple foliage palette (zero chunk rebuilds)
if (uSeasonAutumn > 0.01) {
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 redMaple = vec3(0.82, 0.18, 0.08) * (0.75 + luma * 1.15);
  vec3 orangeMaple = vec3(0.92, 0.42, 0.10) * (0.75 + luma * 1.05);
  vec3 goldMaple = vec3(0.94, 0.68, 0.14) * (0.72 + luma * 1.02);
  vec3 fallCol = vTreeInstSeed < 0.34 ? redMaple : (vTreeInstSeed < 0.70 ? orangeMaple : goldMaple);
  // Keep ~12% deep green holdout maples for natural Montreal autumn contrast
  float fallWeight = vTreeInstSeed > 0.88 ? 0.25 : 0.94;
  diffuseColor.rgb = mix(diffuseColor.rgb, fallCol, uSeasonAutumn * fallWeight);
} else if (uSeasonSpring > 0.01) {
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 freshGreen = diffuseColor.rgb * vec3(1.06, 1.18, 0.88);
  vec3 blossom = vec3(0.95, 0.78, 0.82) * (0.75 + luma * 0.75);
  vec3 springCol = vTreeInstSeed > 0.84 ? blossom : freshGreen;
  diffuseColor.rgb = mix(diffuseColor.rgb, springCol, uSeasonSpring * 0.72);
}
diffuseColor.rgb = mix(diffuseColor.rgb, uTreeSnowColor, uTreeSnowMix * smoothstep(0.14, 0.72, vTreeUp));`,
      );
  };
}

/**
 * Calibrated per-instance tinting for Sugar Maples: converts `payload.mapleColors`
 * (which stores dark solid-blob palette values from chunkBuffers.ts) into bright,
 * luminous multipliers for our full-color botanical leaf-cluster texture:
 * summer emerald / sunlit lime variations + warm Montreal golden-amber autumn accents.
 */
const MAPLE_TINT_SUMMER: readonly [number, number, number][] = [
  [0.86, 1.00, 0.86], // crisp Montreal emerald
  [0.95, 1.06, 0.88], // vibrant sunlit maple
  [1.04, 1.10, 0.84], // fresh lime-emerald crown
  [0.78, 0.94, 0.82], // deep lush park maple
  [0.92, 1.02, 0.94], // soft sage-emerald
];
const MAPLE_TINT_AMBER: readonly [number, number, number][] = [
  [1.82, 0.84, 0.36], // bright Montreal golden-amber sugar maple
  [1.68, 0.90, 0.40], // warm honey-ochre autumn accent
  [1.88, 0.72, 0.32], // rich copper-gold maple crown
];

export function applyMapleInstanceTints(
  mesh: THREE.InstancedMesh,
  rawLinearColors: Float32Array,
): void {
  const count = Math.floor(rawLinearColors.length / 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = rawLinearColors[i * 3];
    const g = rawLinearColors[i * 3 + 1];
    const b = rawLinearColors[i * 3 + 2];
    const hash = Math.abs(Math.floor(r * 731 + g * 1397 + b * 2113 + i * 31));
    // chunkBuffers.ts marks ~14% Montreal sugar-maple amber accents with r > g (0xa97c46)
    if (r > g) {
      const [ar, ag, ab] = MAPLE_TINT_AMBER[hash % MAPLE_TINT_AMBER.length];
      tmp.setRGB(ar, ag, ab);
    } else {
      const [tr, tg, tb] = MAPLE_TINT_SUMMER[hash % MAPLE_TINT_SUMMER.length];
      tmp.setRGB(tr, tg, tb);
    }
    mesh.setColorAt(i, tmp);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * Calibrated per-instance tinting for Mount Royal Conifers / White Pines:
 * preserves rich evergreen & blue-spruce needle contrast without dark double-multiplication.
 */
const CONIFER_TINT_VARIATIONS: readonly [number, number, number][] = [
  [0.90, 0.98, 0.94], // deep boreal pine
  [0.98, 1.06, 1.00], // sunlit eastern white pine
  [0.88, 1.02, 1.12], // Mount Royal blue-spruce sheen
  [0.82, 0.92, 0.88], // shaded hemlock spruce
];

export function applyConiferInstanceTints(
  mesh: THREE.InstancedMesh,
  rawLinearColors: Float32Array,
): void {
  const count = Math.floor(rawLinearColors.length / 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = rawLinearColors[i * 3];
    const g = rawLinearColors[i * 3 + 1];
    const b = rawLinearColors[i * 3 + 2];
    const hash = Math.abs(Math.floor(r * 911 + g * 1741 + b * 2503 + i * 37));
    const [tr, tg, tb] = CONIFER_TINT_VARIATIONS[hash % CONIFER_TINT_VARIATIONS.length];
    tmp.setRGB(tr, tg, tb);
    mesh.setColorAt(i, tmp);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// ============================================================================
// 5. MAIN FACTORY: createRealisticTreeAssets()
// ============================================================================

export function createRealisticTreeAssets(): RealisticTreeAssets {
  let disposed = false;
  const trackedTextures = new Set<THREE.Texture>();

  const mapleGeos = buildSugarMapleGeometries();
  const pineGeos = buildMountRoyalPineGeometries();

  // Botanical 512x512 alpha leaf cluster & pine bough textures (null in headless Vitest)
  const mapleLeafTex = createMapleLeafClusterTexture();
  const pineBoughTex = createPineBoughTexture();
  if (mapleLeafTex) trackedTextures.add(mapleLeafTex);
  if (pineBoughTex) trackedTextures.add(pineBoughTex);

  // Instant procedural bark fallbacks (upgraded progressively to CC0 Poly Haven WebP PBR)
  const mapleBarkFallback = createProceduralBarkFallback('maple');
  const pineBarkFallback = createProceduralBarkFallback('pine');
  if (mapleBarkFallback) trackedTextures.add(mapleBarkFallback);
  if (pineBarkFallback) trackedTextures.add(pineBarkFallback);

  const mapleTrunkMat = new THREE.MeshStandardMaterial({
    color: mapleBarkFallback ? 0xffffff : 0x6b5645,
    map: mapleBarkFallback,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });

  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: pineBarkFallback ? 0xffffff : 0x5c4332,
    map: pineBarkFallback,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });

  // Progressively load real Poly Haven CC0 bark diffuse + normal maps
  loadBarkPbrProgressive(
    mapleTrunkMat,
    'bark_maple_diff.webp',
    'bark_maple_nor.webp',
    0.85,
    mapleBarkFallback,
    trackedTextures,
    () => disposed,
  );
  loadBarkPbrProgressive(
    pineTrunkMat,
    'bark_pine_diff.webp',
    'bark_pine_nor.webp',
    0.95,
    pineBarkFallback,
    trackedTextures,
    () => disposed,
  );

  // Snow-dusting + seasonal shader uniforms for upper boughs (zero shader recompiles on mood/season changes)
  const mapleSnowUniforms: FoliageSnowUniforms = {
    uTreeSnowMix: { value: 0 },
    uTreeSnowColor: { value: new THREE.Color(0xf2f7fc) },
    uSeasonAutumn: { value: 0 },
    uSeasonSpring: { value: 0 },
    uSeasonWinterBare: { value: 0 },
  };
  const pineSnowUniforms: FoliageSnowUniforms = {
    uTreeSnowMix: { value: 0 },
    uTreeSnowColor: { value: new THREE.Color(0xeaf2fa) },
    uSeasonAutumn: { value: 0 },
    uSeasonSpring: { value: 0 },
    uSeasonWinterBare: { value: 0 },
  };

  const mapleCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mapleLeafTex,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });
  attachUpperBoughSnowHook(mapleCanopyMat, mapleSnowUniforms, 'mtl-maple-snow-v2');

  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pineBoughTex,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });
  attachUpperBoughSnowHook(pineCanopyMat, pineSnowUniforms, 'mtl-pine-snow-v2');

  // Custom alpha-tested depth materials so crisp dappled leaf & needle shadows hit sidewalks
  const mapleDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: mapleLeafTex,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
  });

  const pineDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: pineBoughTex,
    alphaTest: LEAF_ALPHA_TEST,
    side: THREE.DoubleSide,
  });

  // Reusable zero-allocation scratch colors for per-frame mood updates
  const tmpColor = new THREE.Color();
  const tmpFrost = new THREE.Color();

  let lastSeason: WorldSeason = 'summer';
  const updateMood = (
    snowFactor: number,
    isNight: boolean,
    isGolden = false,
    isRain = false,
    season?: WorldSeason,
  ): void => {
    if (season) lastSeason = season;
    const snowClamped = Math.max(0, Math.min(1, snowFactor));
    const isWinter = lastSeason === 'winter';
    const isAutumn = lastSeason === 'autumn';
    const isSpring = lastSeason === 'spring';

    mapleSnowUniforms.uSeasonAutumn.value = isAutumn ? 1.0 : 0.0;
    mapleSnowUniforms.uSeasonSpring.value = isSpring ? 1.0 : 0.0;
    mapleSnowUniforms.uSeasonWinterBare.value = isWinter ? 1.0 : 0.0;
    // Bare maples in winter shouldn't cast dense leaf shadows
    mapleDepthMat.opacity = isWinter ? 0 : 1;

    // Maple canopy: subtle golden-hour warmth, dim atmospheric night fill, frosty upper snow dusting
    tmpColor.setHex(isNight ? 0x4f6659 : isRain ? 0xc8dad0 : isGolden ? 0xffe4c0 : 0xffffff);
    tmpFrost.setHex(isNight ? 0x8ea2b8 : 0xf2f7fc);
    // Light overall winter chill tint + stronger snow dusting on upward-facing upper boughs
    tmpColor.lerp(tmpFrost, snowClamped * 0.24);
    mapleCanopyMat.color.copy(tmpColor);
    mapleCanopyMat.roughness = isRain ? 0.64 : 0.86;
    mapleSnowUniforms.uTreeSnowColor.value.setHex(isNight ? 0x7b90a6 : 0xf3f8fd);
    mapleSnowUniforms.uTreeSnowMix.value = snowClamped * 0.72;

    // Pine canopy: deeper boreal evergreen retained even in winter, frosted snow perched on bough tops
    tmpColor.setHex(isNight ? 0x42574d : isRain ? 0xbfd4c8 : isGolden ? 0xf5dfbe : 0xffffff);
    tmpFrost.setHex(isNight ? 0x7c92a8 : 0xeaf2fa);
    tmpColor.lerp(tmpFrost, snowClamped * 0.16);
    pineCanopyMat.color.copy(tmpColor);
    pineCanopyMat.roughness = isRain ? 0.68 : 0.86;
    pineSnowUniforms.uTreeSnowColor.value.setHex(isNight ? 0x72889e : 0xedf4fb);
    pineSnowUniforms.uTreeSnowMix.value = (isWinter ? Math.max(snowClamped, 0.78) : snowClamped) * 0.68;

    // Bark trunks: dim at night, slightly damp/darker in rain, crisp frosty bark in winter
    const mapleBarkBase = mapleTrunkMat.map ? 0xffffff : 0x6b5645;
    const pineBarkBase = pineTrunkMat.map ? 0xffffff : 0x5c4332;

    tmpColor.setHex(mapleBarkBase);
    if (isNight) tmpColor.multiplyScalar(0.52);
    else if (isRain) tmpColor.multiplyScalar(0.76);
    else if (isGolden) tmpColor.multiply(tmpFrost.setHex(0xffe9cf));
    mapleTrunkMat.color.copy(tmpColor);
    mapleTrunkMat.roughness = isRain ? 0.76 : 0.94;

    tmpColor.setHex(pineBarkBase);
    if (isNight) tmpColor.multiplyScalar(0.50);
    else if (isRain) tmpColor.multiplyScalar(0.74);
    else if (isGolden) tmpColor.multiply(tmpFrost.setHex(0xffe9cf));
    pineTrunkMat.color.copy(tmpColor);
    pineTrunkMat.roughness = isRain ? 0.78 : 0.95;
  };

  const dispose = (): void => {
    disposed = true;
    mapleGeos.trunkGeo.dispose();
    mapleGeos.canopyGeo.dispose();
    pineGeos.trunkGeo.dispose();
    pineGeos.canopyGeo.dispose();

    mapleTrunkMat.dispose();
    mapleCanopyMat.dispose();
    mapleDepthMat.dispose();
    pineTrunkMat.dispose();
    pineCanopyMat.dispose();
    pineDepthMat.dispose();

    for (const tex of trackedTextures) {
      tex.dispose();
    }
    trackedTextures.clear();
  };

  return {
    mapleTrunkGeo: mapleGeos.trunkGeo,
    mapleCanopyGeo: mapleGeos.canopyGeo,
    pineTrunkGeo: pineGeos.trunkGeo,
    pineCanopyGeo: pineGeos.canopyGeo,
    mapleTrunkMat,
    mapleCanopyMat,
    mapleDepthMat,
    pineTrunkMat,
    pineCanopyMat,
    pineDepthMat,
    updateMood,
    dispose,
  };
}
