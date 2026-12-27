import * as THREE from 'three';

export const ROOF_PALETTE = [0x9e8c82, 0xb8b3aa, 0x8ea0b2, 0xc7c1b8, 0x86746b, 0x67727e] as const;

export interface PbrMapOptions {
  /** Whether a `{prefix}_rough.webp` map exists (default: true). */
  hasRough?: boolean;
  /** Whether to load `{prefix}_diff.webp` (default: true; set false when only normal/roughness are needed). */
  loadDiff?: boolean;
  repeatX?: number;
  repeatY?: number;
  onDiffLoad?: (tex: THREE.Texture) => void;
  onNorLoad?: (tex: THREE.Texture) => void;
  onRoughLoad?: (tex: THREE.Texture) => void;
  onAllLoaded?: (maps: PbrMapSet) => void;
}

export interface PbrMapSet {
  diff: THREE.Texture | null;
  nor: THREE.Texture | null;
  rough: THREE.Texture | null;
  loaded: {
    diff: boolean;
    nor: boolean;
    rough: boolean;
  };
  dispose: () => void;
}

let sharedPbrLoader: THREE.TextureLoader | null = null;

function configurePbrTexture(
  tex: THREE.Texture,
  colorSpace: THREE.ColorSpace,
  repeatX: number,
  repeatY: number,
): THREE.Texture {
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Non-blocking progressive PBR WebP loader relative to `./textures/pbr/${prefix}_{diff,nor,rough}.webp`.
 * Guards safely when running headless (Vitest / SSR) so tests never crash, keeps all loaded GPU
 * textures tracked for clean disposal, and invokes callbacks only once each WebP is decoded.
 */
export function loadPbrMaps(prefix: string, opts?: PbrMapOptions): PbrMapSet {
  const maps: PbrMapSet = {
    diff: null,
    nor: null,
    rough: null,
    loaded: { diff: false, nor: false, rough: false },
    dispose: () => {},
  };

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return maps;
  }

  const hasRough = opts?.hasRough !== false;
  const loadDiff = opts?.loadDiff !== false;
  const repeatX = opts?.repeatX ?? 1;
  const repeatY = opts?.repeatY ?? 1;

  if (!sharedPbrLoader) {
    sharedPbrLoader = new THREE.TextureLoader();
  }
  const loader = sharedPbrLoader;
  const tracked: THREE.Texture[] = [];
  let disposed = false;
  let pending = (loadDiff ? 1 : 0) + 1 + (hasRough ? 1 : 0);

  const checkAllDone = () => {
    pending--;
    if (pending <= 0 && !disposed) {
      opts?.onAllLoaded?.(maps);
    }
  };

  const loadOne = (
    suffix: 'diff' | 'nor' | 'rough',
    colorSpace: THREE.ColorSpace,
    cb?: (tex: THREE.Texture) => void,
  ) => {
    const url = `./textures/pbr/${prefix}_${suffix}.webp`;
    const handle = loader.load(
      url,
      (loadedTex) => {
        if (disposed) {
          loadedTex.dispose();
          return;
        }
        configurePbrTexture(loadedTex, colorSpace, repeatX, repeatY);
        maps[suffix] = loadedTex;
        maps.loaded[suffix] = true;
        cb?.(loadedTex);
        checkAllDone();
      },
      undefined,
      () => {
        // Keep 0ms procedural fallback cleanly if network/file is unavailable
        checkAllDone();
      },
    );
    configurePbrTexture(handle, colorSpace, repeatX, repeatY);
    tracked.push(handle);
  };

  if (loadDiff) {
    loadOne('diff', THREE.SRGBColorSpace, opts?.onDiffLoad);
  }
  loadOne('nor', THREE.NoColorSpace, opts?.onNorLoad);
  if (hasRough) {
    loadOne('rough', THREE.NoColorSpace, opts?.onRoughLoad);
  }

  maps.dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const t of tracked) {
      t.dispose();
    }
    tracked.length = 0;
    maps.diff = null;
    maps.nor = null;
    maps.rough = null;
  };

  return maps;
}

/**
 * Progressive PBR loader for Old Montreal cobblestone accents (`cobble_{diff,nor,rough}.webp`).
 */
export function loadCobblePbrMaps(opts?: PbrMapOptions): PbrMapSet {
  return loadPbrMaps('cobble', opts);
}

/**
 * Calibrate a scanned Poly Haven diffuse WebP into a bright, neutral-balanced sRGB CanvasTexture
 * so real photographic grain & micro-variation multiply cleanly with material colors (and winter snow)
 * without over-darkening light concrete, Montreal greystone, or snow-covered park turf.
 */
export function createCalibratedPbrDiffTexture(
  img: CanvasImageSource,
  opts: {
    repeatX: number;
    repeatY: number;
    targetMean?: number;
    contrast?: number;
    chromaKeep?: number;
    greenBias?: number;
    warmBias?: number;
  },
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;

  // Compute source mean luminance so calibration adapts cleanly to any scan
  let lumSum = 0;
  const pxCount = size * size;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const srcMean = Math.max(1, lumSum / pxCount);

  const targetMean = (opts.targetMean ?? 0.84) * 255;
  const contrast = opts.contrast ?? 1.0;
  const chromaKeep = opts.chromaKeep ?? 0.35;
  const greenBias = opts.greenBias ?? 0;
  const warmBias = opts.warmBias ?? 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const base = targetMean + (lum - srcMean) * contrast;
    const nr = base + (r - lum) * chromaKeep + warmBias;
    const ng = base + (g - lum) * chromaKeep + greenBias;
    const nb = base + (b - lum) * chromaKeep - warmBias * 0.6;
    data[i] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
    data[i + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
    data[i + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
  }

  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  configurePbrTexture(tex, THREE.SRGBColorSpace, opts.repeatX, opts.repeatY);
  return tex;
}

export interface MoodUpdateOptions {
  isNight: boolean;
  isGolden: boolean;
  isBlueHour?: boolean;
  snowFactor: number;
  isRain?: boolean;
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
}

export interface ArchitecturalMaterialSet {
  /**
   * 6 authentic Montreal architectural materials (with per-building vertexColor tinting!):
   *  0: Warm Montreal Red Brick + Wrought-Iron Balconies
   *  1: Heritage Old Montreal Greystone Ashlar
   *  2: Downtown Blue-Silver Reflective Curtain-Wall Glass
   *  3: Warm Cream Limestone / Modern Condo Facade
   *  4: Deep Terracotta / Plateau Brownstone Triplex
   *  5: Dark Slate / Charcoal Modern Office Tower
   */
  wallMaterials: THREE.MeshStandardMaterial[];
  /** Warm ground-floor Montreal retail storefront band (lit display windows + doors + transoms!) */
  storefrontMat: THREE.MeshStandardMaterial;
  roofMaterials: THREE.MeshStandardMaterial[];
  /** Optional single vertex-colored merged roof material with world-up snow hook (6 -> 1 draw calls) */
  mergedRoofMat?: THREE.MeshStandardMaterial;
  roadMat: THREE.MeshStandardMaterial;
  /** Dedicated warm crushed-limestone material for kind=3 park trails (Chemin Olmsted / Boucle du Sommet) */
  parkPathMat?: THREE.MeshStandardMaterial;
  revBikeMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  /** Optional crisp off-white zebra crosswalk stripe material */
  crosswalkMat?: THREE.MeshStandardMaterial;
  parkMat: THREE.MeshStandardMaterial;
  forestMat: THREE.MeshStandardMaterial;
  waterOverlayMat: THREE.MeshStandardMaterial;
  treeTrunkMat: THREE.MeshStandardMaterial;
  treeFoliageMat: THREE.MeshStandardMaterial;
  /** Optional deep boreal Mount Royal conifer foliage material (vertexColors: true) */
  coniferFoliageMat?: THREE.MeshStandardMaterial;
  lampPoleMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshBasicMaterial;
  updateMood: (opts: MoodUpdateOptions) => void;
  dispose: () => void;
}

function createFacadeTexture(
  kind: 'brick' | 'greystone' | 'glass' | 'stucco' | 'brownstone' | 'charcoal',
  nightGlow: boolean,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  let seed =
    kind === 'brick' ? 11 : kind === 'greystone' ? 23 : kind === 'glass' ? 37 : kind === 'stucco' ? 53 : kind === 'brownstone' ? 71 : 89;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (kind === 'brick' || kind === 'brownstone') {
    const baseR = kind === 'brick' ? 186 : 148;
    const baseG = kind === 'brick' ? 112 : 96;
    const baseB = kind === 'brick' ? 88 : 82;
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 12) {
      for (let x = (y % 24 === 0 ? 0 : -14); x < size; x += 28) {
        const d = Math.floor((rand() - 0.5) * 20);
        ctx.fillStyle = `rgb(${baseR + d},${baseG + Math.floor(d * 0.65)},${baseB + Math.floor(d * 0.55)})`;
        ctx.fillRect(x + 1, y + 1, 26, 10);
      }
      ctx.fillStyle = 'rgba(235, 224, 210, 0.22)';
      ctx.fillRect(0, y, size, 1.5);
    }

    const cols = 4;
    const rows = 3;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = '#ddd4c6';
      ctx.fillRect(0, r * rh + 6, size, 7);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, r * rh + 13, size, 4);
      for (let c = 0; c < cols; c++) {
        const wx = c * cw + 28;
        const wy = r * rh + 32;
        const ww = cw - 56;
        const wh = rh - 62;
        ctx.fillStyle = '#e5ded1';
        ctx.fillRect(wx - 6, wy - 7, ww + 12, 7);
        ctx.fillRect(wx - 6, wy + wh, ww + 12, 6);
        ctx.fillStyle = '#f2efe9';
        ctx.fillRect(wx - 4, wy - 2, ww + 8, wh + 4);

        const lit = nightGlow && rand() > 0.44;
        ctx.fillStyle = lit ? '#ffd98a' : '#2b3c4f';
        ctx.fillRect(wx, wy, ww, wh);
        if (!lit) {
          const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          g.addColorStop(0, 'rgba(185, 218, 245, 0.28)');
          g.addColorStop(1, 'rgba(18, 28, 40, 0.22)');
          ctx.fillStyle = g;
          ctx.fillRect(wx, wy, ww, wh);
        }
        ctx.fillStyle = '#ece9e2';
        ctx.fillRect(wx, wy + wh * 0.48, ww, 3.5);
        ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);

        // Iconic Montreal wrought-iron balcony railing
        if ((c + r) % 2 === 0) {
          const by = wy + wh - 22;
          ctx.fillStyle = '#1d2228';
          ctx.fillRect(wx - 12, by, ww + 24, 3);
          ctx.fillRect(wx - 12, by + 24, ww + 24, 4);
          for (let bx = wx - 10; bx <= wx + ww + 10; bx += 9) {
            ctx.fillRect(bx, by, 2, 26);
          }
        }
      }
    }
  } else if (kind === 'greystone') {
    ctx.fillStyle = '#cdc7bd';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 28) {
      for (let x = (y % 56 === 0 ? 0 : -24); x < size; x += 56) {
        const d = Math.floor((rand() - 0.5) * 16);
        ctx.fillStyle = `rgb(${205 + d},${200 + d},${190 + d})`;
        ctx.fillRect(x + 1.5, y + 1.5, 53, 25);
      }
    }
    const cols = 4;
    const rows = 3;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = '#e6e1d7';
      ctx.fillRect(0, r * rh + 5, size, 7);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, r * rh + 12, size, 3);
      for (let c = 0; c < cols; c++) {
        const wx = c * cw + 28;
        const wy = r * rh + 30;
        const ww = cw - 56;
        const wh = rh - 52;
        ctx.fillStyle = '#e2ddd3';
        ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
        const lit = nightGlow && rand() > 0.48;
        ctx.fillStyle = lit ? '#ffe09b' : '#263544';
        ctx.fillRect(wx, wy, ww, wh);
        if (!lit) {
          const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          g.addColorStop(0, 'rgba(190, 222, 248, 0.28)');
          g.addColorStop(1, 'rgba(20, 30, 42, 0.16)');
          ctx.fillStyle = g;
          ctx.fillRect(wx, wy, ww, wh);
        }
        ctx.fillStyle = 'rgba(225, 220, 212, 0.75)';
        ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
        ctx.fillRect(wx, wy + wh * 0.46, ww, 3);
      }
    }
  } else if (kind === 'glass' || kind === 'charcoal') {
    const isDarkTower = kind === 'charcoal';
    ctx.fillStyle = isDarkTower ? '#3c4654' : '#6485a3';
    ctx.fillRect(0, 0, size, size);
    const cols = 6;
    const rows = 4;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = isDarkTower ? '#2b323d' : '#40566b';
      ctx.fillRect(0, r * rh, size, 22);
      ctx.fillStyle = 'rgba(225, 238, 250, 0.32)';
      ctx.fillRect(0, r * rh + 22, size, 2.5);
      for (let c = 0; c < cols; c++) {
        const wx = c * cw + 4;
        const wy = r * rh + 25;
        const ww = cw - 8;
        const wh = rh - 29;
        const lit = nightGlow && rand() > 0.4;
        if (lit) {
          ctx.fillStyle = rand() > 0.35 ? '#ffe3a6' : '#d2ecff';
          ctx.fillRect(wx, wy, ww, wh);
        } else {
          const shade = isDarkTower ? Math.floor(66 + rand() * 28) : Math.floor(118 + rand() * 40);
          const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          g.addColorStop(0, `rgb(${shade + 10},${shade + 26},${shade + 46})`);
          g.addColorStop(1, `rgb(${shade - 20},${shade - 4},${shade + 16})`);
          ctx.fillStyle = g;
          ctx.fillRect(wx, wy, ww, wh);
        }
      }
    }
    ctx.fillStyle = isDarkTower ? 'rgba(180,192,208,0.42)' : 'rgba(232,240,248,0.58)';
    for (let c = 0; c <= cols; c++) {
      ctx.fillRect(c * cw - 1.5, 0, 3, size);
    }
  } else {
    ctx.fillStyle = '#e2ddd4';
    ctx.fillRect(0, 0, size, size);
    const cols = 4;
    const rows = 3;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = 'rgba(120, 114, 104, 0.16)';
      ctx.fillRect(0, r * rh, size, 6);
      for (let c = 0; c < cols; c++) {
        const wx = c * cw + 22;
        const wy = r * rh + 32;
        const ww = cw - 44;
        const wh = rh - 56;
        const lit = nightGlow && rand() > 0.5;
        ctx.fillStyle = lit ? '#ffdf9a' : '#3d5164';
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = 'rgba(245, 243, 238, 0.5)';
        ctx.fillRect(wx - 4, wy + wh - 14, ww + 8, 3);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Ground-floor Montreal retail storefront texture (warm display windows, entry doors, transom glass & lintels!)
 */
function createStorefrontTexture(nightGlow: boolean): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark stone/painted wood storefront surround
  ctx.fillStyle = '#333840';
  ctx.fillRect(0, 0, w, h);

  // Upper signboard fascia band
  ctx.fillStyle = '#252a32';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = 'rgba(232, 224, 210, 0.42)';
  ctx.fillRect(0, 46, w, 5);

  // Two cozy retail shop bays per repeat (12m wide)
  const bays = [
    { x: 14, width: 228, interior: nightGlow ? '#ffcf7d' : '#d6c6a8', awning: '#8c2d2d' },
    { x: 270, width: 228, interior: nightGlow ? '#ffe2a8' : '#c8d2d9', awning: '#265c4b' },
  ];

  for (const b of bays) {
    // Storefront glass window
    const g = ctx.createLinearGradient(b.x, 58, b.x, 224);
    g.addColorStop(0, nightGlow ? '#ffd88a' : '#7ea2be');
    g.addColorStop(0.35, b.interior);
    g.addColorStop(1, nightGlow ? '#d48a42' : '#4a5562');
    ctx.fillStyle = g;
    ctx.fillRect(b.x, 58, b.width - 62, 162);

    // Subtle interior warm glow / display silhouette
    ctx.fillStyle = nightGlow ? 'rgba(255,244,210,0.45)' : 'rgba(255,248,232,0.22)';
    ctx.fillRect(b.x + 12, 86, b.width - 86, 80);

    // Shop wooden entrance door
    ctx.fillStyle = '#2c2520';
    ctx.fillRect(b.x + b.width - 54, 64, 52, 192);
    ctx.fillStyle = nightGlow ? '#ffe4a8' : '#7b9ab2';
    ctx.fillRect(b.x + b.width - 44, 76, 32, 114);

    // Crisp slim awning shadow bar right above window
    ctx.fillStyle = b.awning;
    ctx.fillRect(b.x - 4, 48, b.width + 8, 16);

    // Low stone kickplate under window
    ctx.fillStyle = '#484d54';
    ctx.fillRect(b.x, 220, b.width - 62, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function drawAsphaltCanvas(
  ctx: CanvasRenderingContext2D,
  diffImg?: CanvasImageSource,
): void {
  ctx.fillStyle = '#4e555f';
  ctx.fillRect(0, 0, 512, 256);

  if (diffImg) {
    // Composite real scanned weathered Poly Haven asphalt softly beneath crisp road markings
    ctx.save();
    ctx.globalAlpha = 0.84;
    ctx.drawImage(diffImg, 0, 0, 256, 256);
    ctx.drawImage(diffImg, 256, 0, 256, 256);
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#707b8a';
    ctx.fillRect(0, 0, 512, 256);
    ctx.restore();
  } else {
    // Consistent deterministic aggregate grain across both bands + 32px safety gutter
    let s = 1337;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 8400; i++) {
      const x = Math.floor(rnd() * 512);
      const y = Math.floor(rnd() * 256);
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // Left band (px 0..240, U in [0.0, 0.46875]): Marked urban road with symmetric dashes & edge lines
  // Right band (px 272..512, U in [0.53125, 1.0]): Clean unmarked asphalt for junction & dead-end caps
  ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  ctx.fillRect(42, 0, 32, 256);
  ctx.fillRect(166, 0, 32, 256);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.50)';
  ctx.fillRect(6, 0, 3, 256);
  ctx.fillRect(231, 0, 3, 256);

  // Symmetric periodic yellow center dashes (88px dash, 40px gap; exact 128px half-period)
  ctx.fillStyle = 'rgba(250, 204, 21, 0.84)';
  ctx.fillRect(118, 16, 4, 88);
  ctx.fillRect(118, 144, 4, 88);
}

function createAsphaltTexture(): { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  drawAsphaltCanvas(ctx);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, ctx };
}

/**
 * Warm Montreal crushed-limestone / gravel texture ("poussière de roche") for kind=3 park trails
 * (Chemin Olmsted, Boucle du Sommet, Belvédère Kondiaronk). Strictly zero road lines or yellow stripes.
 */
function createParkPathTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Base warm buff limestone-tan
  ctx.fillStyle = '#bdb19c';
  ctx.fillRect(0, 0, 256, 256);

  // Soft earthy compacted gravel edges so trails merge naturally into Mount Royal grass & woods
  const leftEdge = ctx.createLinearGradient(0, 0, 18, 0);
  leftEdge.addColorStop(0, '#9c917d');
  leftEdge.addColorStop(1, 'rgba(156, 145, 125, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 18, 256);

  const rightEdge = ctx.createLinearGradient(238, 0, 256, 0);
  rightEdge.addColorStop(0, 'rgba(156, 145, 125, 0)');
  rightEdge.addColorStop(1, '#9c917d');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(238, 0, 18, 256);

  // Subtle lighter compacted pedestrian/cyclist tread in the center (px 56..200)
  const tread = ctx.createLinearGradient(56, 0, 200, 0);
  tread.addColorStop(0, 'rgba(232, 224, 208, 0)');
  tread.addColorStop(0.25, 'rgba(232, 224, 208, 0.16)');
  tread.addColorStop(0.75, 'rgba(232, 224, 208, 0.16)');
  tread.addColorStop(1, 'rgba(232, 224, 208, 0)');
  ctx.fillStyle = tread;
  ctx.fillRect(56, 0, 144, 256);

  // Multi-scale deterministic limestone aggregate grain + tiny pebbles
  let s = 48271;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const flecks = ['#d6ccb8', '#a69a84', '#8e8370'];
  ctx.globalAlpha = 0.42;
  for (let i = 0; i < 6000; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const sz = 1.5 + rnd() * 1.0;
    ctx.fillStyle = flecks[Math.floor(rnd() * flecks.length)];
    ctx.fillRect(x, y, sz, sz);
  }
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 180; i++) {
    const x = Math.floor(rnd() * 254);
    const y = Math.floor(rnd() * 254);
    const sz = 2.0 + rnd() * 1.6;
    ctx.fillStyle = rnd() > 0.45 ? '#dfd6c4' : '#857a68';
    ctx.fillRect(x, y, sz, sz * 0.85);
  }
  ctx.globalAlpha = 1.0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRevBikeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#339878';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle aggregate grain across both marked and unmarked teal bands
  let s = 27182;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rnd() * 512);
    const y = Math.floor(rnd() * 256);
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.032)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Left band (px 0..240, U in [0.0, 0.46875]): Marked emerald-teal REV bikeway
  // Right band (px 272..512, U in [0.53125, 1.0]): Clean unmarked teal for bikeway caps/bevels
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fillRect(7, 0, 5, 256);
  ctx.fillRect(228, 0, 5, 256);

  // Symmetric periodic white center dashes (84px dash, 44px gap; exact 128px half-period)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(118, 16, 4, 84);
  ctx.fillRect(118, 144, 4, 84);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createArchitecturalMaterials(): ArchitecturalMaterialSet {
  const kinds = ['brick', 'greystone', 'glass', 'stucco', 'brownstone', 'charcoal'] as const;
  const dayTextures = kinds.map((k) => createFacadeTexture(k, false));
  let nightTextures: THREE.CanvasTexture[] | null = null;
  const storeDayTex = createStorefrontTexture(false);
  let storeNightTex: THREE.CanvasTexture | null = null;
  const { tex: roadTex, ctx: roadCtx } = createAsphaltTexture();
  const parkPathTex = createParkPathTexture();
  const revTex = createRevBikeTexture();

  const ensureNightTextures = () => {
    if (!nightTextures) nightTextures = kinds.map((k) => createFacadeTexture(k, true));
    return nightTextures;
  };
  const ensureStoreNightTex = () => {
    if (!storeNightTex) storeNightTex = createStorefrontTexture(true);
    return storeNightTex;
  };

  // Note: Three.js r176 applies `scene.environmentIntensity` directly whenever `scene.environment`
  // is set (and `material.envMap === null`), so specular vs matte separation relies on calibrated
  // `roughness` and `metalness`: crisp reflective curtain-wall glass (2) & F1/office charcoal (5)
  // vs warm matte brick/greystone/stucco/brownstone masonry (0, 1, 3, 4).
  // Lightweight world-space parallax interior room-depth shader on building walls
  const facadeInteriorUniforms = {
    uInteriorGlow: { value: 0.0 },
  };
  const wallMaterials = dayTextures.map((tex, idx) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      vertexColors: true, // Enables real Overture facade_color & per-building architectural tinting!
      roughness: idx === 2 ? 0.10 : idx === 5 ? 0.16 : 0.90,
      metalness: idx === 2 ? 0.34 : idx === 5 ? 0.24 : 0.0,
      envMapIntensity: idx === 2 || idx === 5 ? 1.55 : 0.52,
    });
    m.customProgramCacheKey = () => `mtl-facade-interior-v3-${idx}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uInteriorGlow = facadeInteriorUniforms.uInteriorGlow;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFacWorld;\nvarying vec3 vFacNorm;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvFacWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFacNorm = normalize(mat3(modelMatrix) * normal);',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uInteriorGlow;
varying vec3 vFacWorld;
varying vec3 vFacNorm;
float facHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
if (abs(vFacNorm.y) < 0.35 && uInteriorGlow > 0.01) {
  vec2 horiz = abs(vFacNorm.x) > abs(vFacNorm.z) ? vFacWorld.zy : vFacWorld.xy;
  // Subtle room-by-room depth parallax shift using view vector
  vec3 viewDirW = normalize(cameraPosition - vFacWorld);
  vec2 cell = floor(horiz * vec2(0.28, 0.27));
  vec2 f = fract(horiz * vec2(0.28, 0.27));
  float roomSeed = facHash(cell);
  // Window opening mask with recessed lintel/blinds shading
  float inWin = step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.84);
  float blind = step(roomSeed * 0.65 + 0.25, f.y);
  float parallaxShift = clamp((viewDirW.y * 0.28 + 0.12), -0.35, 0.35);
  float ceiling = smoothstep(0.68 + parallaxShift * 0.25, 0.84, f.y);
  // Warm amber apartments/offices vs cool monitor/blue office rooms
  float isLit = step(0.42, roomSeed);
  vec3 warmRoom = mix(vec3(0.95, 0.66, 0.34), vec3(1.0, 0.84, 0.56), ceiling);
  vec3 coolOffice = vec3(0.62, 0.78, 0.96);
  vec3 roomCol = roomSeed > 0.82 ? coolOffice : warmRoom;
  roomCol *= (0.55 + 0.45 * (1.0 - blind * 0.45));
  totalEmissiveRadiance += roomCol * inWin * isLit * uInteriorGlow * 0.52;
}`,
        );
    };
    return m;
  });

  const storefrontMat = new THREE.MeshStandardMaterial({
    map: storeDayTex,
    roughness: 0.30,
    metalness: 0.10,
    envMapIntensity: 0.95,
  });

  const roofMaterials = ROOF_PALETTE.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.5,
      }),
  );

  // Single vertex-colored merged roof material with world-up snow hook (parapets & penthouses stay snow-free)
  const roofSnowUniforms = {
    uRoofSnowMix: { value: 0 },
    uRoofSnowColor: { value: new THREE.Color(0xf0f4f8) },
  };
  const mergedRoofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.5,
  });
  mergedRoofMat.customProgramCacheKey = () => 'mtl-roof-snow-v1';
  mergedRoofMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoofSnowMix = roofSnowUniforms.uRoofSnowMix;
    shader.uniforms.uRoofSnowColor = roofSnowUniforms.uRoofSnowColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vRoofUp;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvRoofUp = objectNormal.y;',
      );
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

  // Road asphalt with world-space rain puddle roughness breakup
  const roadPuddleUniforms = { uRainWet: { value: 0.0 } };
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMat.customProgramCacheKey = () => 'mtl-road-puddle-v3';
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRainWet = roadPuddleUniforms.uRainWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uRainWet;
varying vec3 vRoadWorld;
float rdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rdNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rdHash(i), rdHash(i + vec2(1.0, 0.0)), f.x),
             mix(rdHash(i + vec2(0.0, 1.0)), rdHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uRainWet > 0.01) {
  float puddle = smoothstep(0.46, 0.72, rdNoise(vRoadWorld.xz * 0.14) * 0.7 + rdNoise(vRoadWorld.xz * 0.42) * 0.3);
  roughnessFactor = mix(roughnessFactor, 0.07, puddle * uRainWet);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uRainWet > 0.01) {
  float puddleD = smoothstep(0.46, 0.72, rdNoise(vRoadWorld.xz * 0.14) * 0.7 + rdNoise(vRoadWorld.xz * 0.42) * 0.3);
  diffuseColor.rgb *= mix(1.0, 0.62, puddleD * uRainWet * 0.65);
}`,
      );
  };

  const parkPathMat = new THREE.MeshStandardMaterial({
    map: parkPathTex,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.30,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });

  const revBikeMat = new THREE.MeshStandardMaterial({
    map: revTex,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xd0cdc5,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
  });

  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f9,
    roughness: 0.80,
    metalness: 0.0,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x88b377,
    roughness: 0.95,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const forestMat = new THREE.MeshStandardMaterial({
    color: 0x67945c,
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const waterOverlayMat = new THREE.MeshStandardMaterial({
    color: 0x5d98bf,
    roughness: 0.08,
    metalness: 0.08,
    envMapIntensity: 1.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5645,
    roughness: 0.95,
    metalness: 0.0,
  });

  const treeFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const coniferFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x2a313b,
    roughness: 0.45,
    metalness: 0.65,
    envMapIntensity: 0.85,
  });

  const lampBulbMat = new THREE.MeshBasicMaterial({
    color: 0xfff5d6,
  });

  // Reusable scratch colors & shader-recompile state guards
  const tmpBase = new THREE.Color();
  const tmpBlend = new THREE.Color();
  let prevWallNight: boolean | null = null;
  let prevStoreLit: boolean | null = null;
  let isDisposed = false;
  let latestMood: MoodUpdateOptions = {
    isNight: false,
    isGolden: false,
    snowFactor: 0,
    isRain: false,
  };

  // Track progressive PBR textures & loaders so dispose() frees every loaded GPU texture cleanly
  const pbrDisposables: Array<{ dispose: () => void }> = [];
  let roadRoughLoaded = false;
  let gravelRoughLoaded = false;
  let sidewalkRoughLoaded = false;
  let grassRoughLoaded = false;

  const applyPbrWeatherCalibration = () => {
    const rainActive = Boolean(latestMood.isRain);
    const snowClamped = Math.max(0, Math.min(1, latestMood.snowFactor));

    // Road asphalt: wet rain gleams realistically via roughnessMap * calibrated scalar
    roadMat.roughness = roadRoughLoaded
      ? rainActive
        ? 0.34
        : 1.0 - snowClamped * 0.14
      : rainActive
        ? 0.26
        : 0.92 - snowClamped * 0.12;
    roadMat.envMapIntensity = rainActive ? 0.98 : 0.45;
    if (roadMat.normalMap) {
      const ns = 0.65 * (1 - snowClamped * 0.55);
      roadMat.normalScale.set(ns, ns);
    }

    // Crushed-limestone park paths (Mount Royal poussière de roche)
    parkPathMat.roughness = gravelRoughLoaded
      ? rainActive
        ? 0.86
        : 1.0 - snowClamped * 0.06
      : rainActive
        ? 0.78
        : 0.96 - snowClamped * 0.06;
    parkPathMat.envMapIntensity = rainActive ? 0.36 : 0.24;
    if (parkPathMat.normalMap) {
      const ns = 0.75 * (1 - snowClamped * 0.60);
      parkPathMat.normalScale.set(ns, ns);
    }

    // Concrete sidewalks
    sidewalkMat.roughness = sidewalkRoughLoaded
      ? rainActive
        ? 0.56
        : 1.0 - snowClamped * 0.06
      : rainActive
        ? 0.38
        : 0.95 - snowClamped * 0.05;
    sidewalkMat.envMapIntensity = rainActive ? 0.68 : 0.28;
    if (sidewalkMat.normalMap) {
      const ns = 0.55 * (1 - snowClamped * 0.60);
      sidewalkMat.normalScale.set(ns, ns);
    }

    // Parks & Mount Royal woods turf
    if (grassRoughLoaded) {
      parkMat.roughness = 1.0 - snowClamped * 0.05;
      parkMat.envMapIntensity = 0.28;
      forestMat.roughness = 1.0 - snowClamped * 0.05;
      forestMat.envMapIntensity = 0.25;
    }
    if (parkMat.normalMap) {
      const gns = 0.55 * (1 - snowClamped * 0.62);
      parkMat.normalScale.set(gns, gns);
      forestMat.normalScale.set(gns * 1.1, gns * 1.1);
    }
  };

  // --- Non-blocking progressive real scanned Poly Haven PBR upgrades (0ms procedural fallbacks active on frame 1) ---

  // 1. Road Asphalt: composite real scanned asphalt_diff underneath razor-sharp road markings + nor/rough
  pbrDisposables.push(
    loadPbrMaps('asphalt', {
      repeatX: 4,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        drawAsphaltCanvas(roadCtx, tex.image as CanvasImageSource);
        roadTex.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        roadMat.normalMap = tex;
        roadMat.normalScale.set(0.65, 0.65);
        applyPbrWeatherCalibration();
        roadMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        roadRoughLoaded = true;
        roadMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        roadMat.needsUpdate = true;
      },
    }),
  );

  // 2. Park Paths (Chemin Olmsted / Boucle du Sommet): warm crushed limestone gravel (zero yellow dashes)
  pbrDisposables.push(
    loadPbrMaps('gravel', {
      repeatX: 1.5,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const lifted = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 1.5,
          repeatY: 4,
          targetMean: 0.72,
          contrast: 0.95,
          chromaKeep: 0.85,
          warmBias: 5,
        });
        if (lifted) {
          pbrDisposables.push(lifted);
          parkPathMat.map = lifted;
        } else {
          parkPathMat.map = tex;
        }
        parkPathMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        parkPathMat.normalMap = tex;
        parkPathMat.normalScale.set(0.75, 0.75);
        applyPbrWeatherCalibration();
        parkPathMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        gravelRoughLoaded = true;
        parkPathMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        parkPathMat.needsUpdate = true;
      },
    }),
  );

  // 3. Concrete Sidewalks & Curbs: weathered Montreal concrete (calibrated to light concrete albedo)
  pbrDisposables.push(
    loadPbrMaps('sidewalk', {
      repeatX: 1,
      repeatY: 6,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const lifted = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 1,
          repeatY: 6,
          targetMean: 0.86,
          contrast: 1.15,
          chromaKeep: 0.25,
        });
        if (lifted) {
          pbrDisposables.push(lifted);
          sidewalkMat.map = lifted;
        } else {
          sidewalkMat.map = tex;
        }
        sidewalkMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        sidewalkMat.normalMap = tex;
        sidewalkMat.normalScale.set(0.55, 0.55);
        applyPbrWeatherCalibration();
        sidewalkMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        sidewalkRoughLoaded = true;
        sidewalkMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        sidewalkMat.needsUpdate = true;
      },
    }),
  );

  // 4. Parks & Mount Royal Forests: real scanned grass turf (UVs = x*0.02 -> 1 unit = 50m, repeat 4 -> 12.5m/tile)
  pbrDisposables.push(
    loadPbrMaps('grass', {
      repeatX: 4,
      repeatY: 4,
      onDiffLoad: (tex) => {
        if (isDisposed || !tex.image) return;
        const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
          repeatX: 4,
          repeatY: 4,
          targetMean: 0.64,
          contrast: 0.88,
          chromaKeep: 0.68,
          greenBias: 5,
        });
        if (turf) {
          pbrDisposables.push(turf);
          parkMat.map = turf;
          forestMat.map = turf;
        } else {
          parkMat.map = tex;
          forestMat.map = tex;
        }
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        parkMat.normalMap = tex;
        forestMat.normalMap = tex;
        applyPbrWeatherCalibration();
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        grassRoughLoaded = true;
        parkMat.roughnessMap = tex;
        forestMat.roughnessMap = tex;
        applyPbrWeatherCalibration();
        parkMat.needsUpdate = true;
        forestMat.needsUpdate = true;
      },
    }),
  );

  // 5. Procedural Building Masonry & Roofs: subtle scanned normal + roughness preserving window facades & snow shaders
  pbrDisposables.push(
    loadPbrMaps('brick', {
      loadDiff: false,
      repeatX: 3,
      repeatY: 3,
      onNorLoad: (tex) => {
        if (isDisposed) return;
        // 0: Red Brick, 4: Plateau Brownstone
        wallMaterials[0].normalMap = tex;
        wallMaterials[0].normalScale.set(0.38, 0.38);
        wallMaterials[0].needsUpdate = true;
        wallMaterials[4].normalMap = tex;
        wallMaterials[4].normalScale.set(0.36, 0.36);
        wallMaterials[4].needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        wallMaterials[0].roughnessMap = tex;
        wallMaterials[0].roughness = 0.96;
        wallMaterials[0].needsUpdate = true;
        wallMaterials[4].roughnessMap = tex;
        wallMaterials[4].roughness = 0.96;
        wallMaterials[4].needsUpdate = true;
      },
    }),
  );

  pbrDisposables.push(
    loadPbrMaps('stone', {
      loadDiff: false,
      repeatX: 3,
      repeatY: 3,
      onNorLoad: (tex) => {
        if (isDisposed) return;
        // 1: Old Montreal Greystone, 3: Warm Cream Limestone
        wallMaterials[1].normalMap = tex;
        wallMaterials[1].normalScale.set(0.42, 0.42);
        wallMaterials[1].needsUpdate = true;
        wallMaterials[3].normalMap = tex;
        wallMaterials[3].normalScale.set(0.20, 0.20);
        wallMaterials[3].needsUpdate = true;
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        wallMaterials[1].roughnessMap = tex;
        wallMaterials[1].roughness = 1.0;
        wallMaterials[1].needsUpdate = true;
        wallMaterials[3].roughnessMap = tex;
        wallMaterials[3].roughness = 1.0;
        wallMaterials[3].needsUpdate = true;
      },
    }),
  );

  pbrDisposables.push(
    loadPbrMaps('roof_slate', {
      loadDiff: false,
      repeatX: 3,
      repeatY: 3,
      onNorLoad: (tex) => {
        if (isDisposed) return;
        mergedRoofMat.normalMap = tex;
        mergedRoofMat.normalScale.set(0.42, 0.42);
        mergedRoofMat.needsUpdate = true;
        for (const rm of roofMaterials) {
          rm.normalMap = tex;
          rm.normalScale.set(0.42, 0.42);
          rm.needsUpdate = true;
        }
      },
      onRoughLoad: (tex) => {
        if (isDisposed) return;
        mergedRoofMat.roughnessMap = tex;
        mergedRoofMat.roughness = 1.0;
        mergedRoofMat.envMapIntensity = 0.38;
        mergedRoofMat.needsUpdate = true;
        for (const rm of roofMaterials) {
          rm.roughnessMap = tex;
          rm.roughness = 1.0;
          rm.envMapIntensity = 0.38;
          rm.needsUpdate = true;
        }
      },
    }),
  );

  // 6. Tree Trunks: real scanned maple bark diffuse + normal
  pbrDisposables.push(
    loadPbrMaps('bark_maple', {
      hasRough: false,
      repeatX: 2,
      repeatY: 3,
      onDiffLoad: (tex) => {
        if (isDisposed) return;
        treeTrunkMat.map = tex;
        treeTrunkMat.color.setHex(0xd8cbb8);
        treeTrunkMat.needsUpdate = true;
      },
      onNorLoad: (tex) => {
        if (isDisposed) return;
        treeTrunkMat.normalMap = tex;
        treeTrunkMat.normalScale.set(0.65, 0.65);
        treeTrunkMat.needsUpdate = true;
      },
    }),
  );

  const updateMood = ({ isNight, isGolden, snowFactor, isRain = false }: MoodUpdateOptions) => {
    latestMood = { isNight, isGolden, snowFactor, isRain };
    const rainActive = Boolean(isRain);
    const snowClamped = Math.max(0, Math.min(1, snowFactor));

    const wallNightChanged = prevWallNight !== isNight;
    prevWallNight = isNight;
    const nightTexList = isNight ? ensureNightTextures() : null;
    for (let i = 0; i < wallMaterials.length; i++) {
      const m = wallMaterials[i];
      if (wallNightChanged) {
        m.map = nightTexList ? nightTexList[i] : dayTextures[i];
        if (nightTexList) {
          m.emissive.setHex(0x2d261d);
          m.emissiveMap = nightTexList[i];
          m.emissiveIntensity = 0.78;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveMap = null;
          m.emissiveIntensity = 0;
        }
        m.needsUpdate = true;
      }
    }

    const storeLit = isNight || isGolden || rainActive;
    const storeLitChanged = prevStoreLit !== storeLit;
    prevStoreLit = storeLit;
    const activeStoreTex = storeLit ? ensureStoreNightTex() : storeDayTex;
    storefrontMat.map = activeStoreTex;
    storefrontMat.emissive.setHex(isNight ? 0x6b4e24 : isGolden ? 0x3b2a14 : rainActive ? 0x2d2215 : 0x000000);
    storefrontMat.emissiveMap = storeLit ? activeStoreTex : null;
    storefrontMat.emissiveIntensity = isNight ? 0.95 : isGolden ? 0.45 : rainActive ? 0.28 : 0;
    if (storeLitChanged) {
      storefrontMat.needsUpdate = true;
    }

    lampBulbMat.color.setHex(isNight || isGolden || rainActive ? 0xffe4a0 : 0xe2e8f0);

    // Roofs: legacy 6-material array + merged vertex-colored roof material
    tmpBlend.setHex(isNight ? 0x6c7c8f : 0xf0f4f8);
    for (let i = 0; i < roofMaterials.length; i++) {
      tmpBase.setHex(ROOF_PALETTE[i]);
      if (isNight) tmpBase.multiplyScalar(0.45);
      tmpBase.lerp(tmpBlend, snowClamped * 0.82);
      roofMaterials[i].color.copy(tmpBase);
    }
    mergedRoofMat.color.setHex(isNight ? 0x737373 : 0xffffff);
    roofSnowUniforms.uRoofSnowColor.value.setHex(isNight ? 0x6c7c8f : 0xf0f4f8);
    roofSnowUniforms.uRoofSnowMix.value = snowClamped * 0.82;

    // Road asphalt: wet Montreal rain glints realistically via crisp low roughness + puddles under scene.environment
    roadPuddleUniforms.uRainWet.value = rainActive ? 1.0 : 0.0;
    facadeInteriorUniforms.uInteriorGlow.value = isNight
      ? 1.0
      : latestMood.isBlueHour
        ? 0.92
        : isGolden
          ? 0.48
          : rainActive
            ? 0.22
            : 0.0;
    tmpBase.setHex(isNight ? 0x586274 : rainActive ? 0x7c8694 : isGolden ? 0xffe6cf : 0xffffff);
    tmpBlend.setHex(isNight ? 0x6b7a8c : 0xcfd9e3);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    roadMat.color.copy(tmpBase);

    // Warm crushed-limestone park trails (Mount Royal Chemin Olmsted / Boucle du Sommet)
    tmpBase.setHex(isNight ? 0x56595e : rainActive ? 0x8f8a80 : isGolden ? 0xffe8cb : 0xffffff);
    tmpBlend.setHex(isNight ? 0x68788a : 0xdfe8f0);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    parkPathMat.color.copy(tmpBase);

    // REV bike lanes
    tmpBase.setHex(isNight ? 0x698a7e : rainActive ? 0xa8c2b8 : isGolden ? 0xf5eadc : 0xffffff);
    tmpBlend.setHex(isNight ? 0x7a968e : 0xd2e4df);
    tmpBase.lerp(tmpBlend, snowClamped * 0.82);
    revBikeMat.color.copy(tmpBase);
    revBikeMat.roughness = rainActive ? 0.34 : 0.84;
    revBikeMat.envMapIntensity = rainActive ? 0.78 : 0.5;

    // Sidewalks
    tmpBase.setHex(isNight ? 0x353c47 : rainActive ? 0x969ba1 : isGolden ? 0xdbd1c3 : 0xd0cdc5);
    tmpBlend.setHex(isNight ? 0x6a7888 : 0xe5edf5);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    sidewalkMat.color.copy(tmpBase);

    // Sync PBR roughnessMap & normalScale calibration across road, gravel, sidewalk & turf
    applyPbrWeatherCalibration();

    // Crisp off-white zebra crosswalk stripes
    tmpBase.setHex(isNight ? 0x8c96a6 : rainActive ? 0xc6d0dc : isGolden ? 0xf7efe4 : 0xf4f6f9);
    tmpBlend.setHex(isNight ? 0x7a8899 : 0xe6eef6);
    tmpBase.lerp(tmpBlend, snowClamped * 0.45);
    crosswalkMat.color.copy(tmpBase);
    crosswalkMat.roughness = rainActive ? 0.32 : 0.80;
    crosswalkMat.envMapIntensity = rainActive ? 0.85 : 0.55;

    // Parks, Mount Royal Woods & Foliage (season-aware!)
    const season = latestMood.season ?? 'summer';
    const parkBaseHex = isNight
      ? season === 'autumn'
        ? 0x2c2419
        : 0x1d3023
      : rainActive
        ? season === 'autumn'
          ? 0x5c5b34
          : 0x456b3d
        : isGolden
          ? season === 'autumn'
            ? 0x806a38
            : 0x5e7d40
          : season === 'autumn'
            ? 0x6c6e37
            : season === 'spring'
              ? 0x5c9145
              : 0x487a3b;
    tmpBase.setHex(parkBaseHex);
    tmpBlend.setHex(isNight ? 0x5e7184 : 0xeaf1f7);
    tmpBase.lerp(tmpBlend, snowClamped * 0.85);
    parkMat.color.copy(tmpBase);

    const forestBaseHex = isNight
      ? 0x16261d
      : rainActive
        ? 0x355432
        : season === 'autumn'
          ? 0x544b2a
          : 0x386130;
    tmpBase.setHex(forestBaseHex);
    tmpBlend.setHex(isNight ? 0x4f6478 : 0xdbe6ef);
    tmpBase.lerp(tmpBlend, snowClamped * 0.78);
    forestMat.color.copy(tmpBase);

    tmpBase.setHex(isNight ? 0x475c4f : rainActive ? 0xcadbd0 : isGolden ? 0xf5d8b2 : 0xffffff);
    tmpBlend.setHex(isNight ? 0x8ea0b2 : 0xf2f7fc);
    tmpBase.lerp(tmpBlend, snowClamped * 0.65);
    treeFoliageMat.color.copy(tmpBase);

    // Boreal Mount Royal conifers stay deeper evergreen even under winter snowfall
    tmpBase.setHex(isNight ? 0x3b4f45 : rainActive ? 0xb8ccc0 : isGolden ? 0xebd7bc : 0xffffff);
    tmpBlend.setHex(isNight ? 0x7a8fa3 : 0xe6eff7);
    tmpBase.lerp(tmpBlend, snowClamped * 0.42);
    coniferFoliageMat.color.copy(tmpBase);

    // Canal & river water overlay synced with St. Lawrence water palette
    tmpBase.setHex(isNight ? 0x18324c : rainActive ? 0x4b6e8a : isGolden ? 0x6b8dab : 0x5d98bf);
    tmpBlend.setHex(isNight ? 0x254059 : 0x6d90ab);
    tmpBase.lerp(tmpBlend, snowClamped * 0.65);
    waterOverlayMat.color.copy(tmpBase);
    waterOverlayMat.roughness = rainActive ? 0.12 : 0.08;
  };

  const dispose = () => {
    isDisposed = true;
    for (const d of pbrDisposables) {
      d.dispose();
    }
    pbrDisposables.length = 0;
    for (const t of [
      ...dayTextures,
      ...(nightTextures ?? []),
      storeDayTex,
      ...(storeNightTex ? [storeNightTex] : []),
      roadTex,
      parkPathTex,
      revTex,
    ]) {
      t.dispose();
    }
    for (const m of [
      ...wallMaterials,
      storefrontMat,
      ...roofMaterials,
      mergedRoofMat,
      roadMat,
      parkPathMat,
      revBikeMat,
      sidewalkMat,
      crosswalkMat,
      parkMat,
      forestMat,
      waterOverlayMat,
      treeTrunkMat,
      treeFoliageMat,
      coniferFoliageMat,
      lampPoleMat,
      lampBulbMat,
    ]) {
      m.dispose();
    }
  };

  return {
    wallMaterials,
    storefrontMat,
    roofMaterials,
    mergedRoofMat,
    roadMat,
    parkPathMat,
    revBikeMat,
    sidewalkMat,
    crosswalkMat,
    parkMat,
    forestMat,
    waterOverlayMat,
    treeTrunkMat,
    treeFoliageMat,
    coniferFoliageMat,
    lampPoleMat,
    lampBulbMat,
    updateMood,
    dispose,
  };
}
