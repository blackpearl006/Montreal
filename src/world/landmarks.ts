import * as THREE from 'three';
import type { BuildingCollider } from './collision';
import {
  buildLachineCanalStations,
  ECLUSE_SAINT_GABRIEL,
  evaluateArchedBridgeLocalDeckY,
  LACHINE_CANAL_BRIDGES,
  LACHINE_CANAL_CTRL,
  projectPointOntoCanalArcLength,
  sampleLachineCanalCopingY,
  sampleLachineCanalNearest,
  type CanalBridgeSpec,
  type LachineCanalStation,
} from './lachineCanal';
import type { TerrainSampler } from './terrain';
import { createCalibratedPbrDiffTexture, loadPbrMaps } from './textures';

export { LACHINE_CANAL_CTRL, sampleLachineCanalCopingY };

export interface PotholeSpot {
  id: string;
  x: number;
  z: number;
  radius: number;
  cooldownUntil: number;
}

/**
 * Merge multiple BufferGeometries into a single non-indexed geometry (pos + normal + optional uv).
 * Disposes every input geometry after copying so callers never leak transient buffers.
 */
function mergeGeometries(parts: THREE.BufferGeometry[], includeUv = false): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    nonIndexed.push(g);
    if (g !== raw) raw.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = includeUv ? new Float32Array(totalVerts * 2) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    if (uv) {
      const u = g.attributes.uv as THREE.BufferAttribute | undefined;
      if (u) {
        uv.set(u.array as Float32Array, offset * 2);
      }
    }
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Generate uniform local/world-scale box-projected UVs from vertex positions & normals
 * so merged masonry geometries receive unstretched real-world PBR stone/slate tiling.
 */
function assignBoxUVs(geo: THREE.BufferGeometry, tileSizeM: number): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / Math.max(0.1, tileSizeM);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = z * inv;
    } else if (ax >= az) {
      uv[i * 2] = z * inv;
      uv[i * 2 + 1] = y * inv;
    } else {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = y * inv;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Scale an existing BufferGeometry's UV attribute (for radial domes, spires, and planes)
 * so standing-seam copper and architectural textures tile cleanly without distortion.
 */
function scaleUVs(geo: THREE.BufferGeometry, su: number, sv: number): THREE.BufferGeometry {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Deterministic 2D hash noise in [0, 1] for seamless procedural PBR maps.
 */
function tileHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Smooth periodic value noise in [0, 1] for tileable architectural PBR textures.
 */
function periodicNoise(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = tileHash(x0, y0, freq, seed);
  const n10 = tileHash(x0 + 1, y0, freq, seed);
  const n01 = tileHash(x0, y0 + 1, freq, seed);
  const n11 = tileHash(x0 + 1, y0 + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Convert a tileable scalar heightfield [0..1] into a crisp tangent-space normal CanvasTexture.
 */
function buildHeightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

interface ProceduralPbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Procedural standing-seam mottled verdigris copper PBR maps (albedo multiplier + normal + roughness)
 * for Montréal's historic copper domes, church spires & Chalet roof crest.
 */
function createCopperPbrMaps(): ProceduralPbrSet | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const seamPeriod = 16; // 16 crisp standing-seam ribs per tile
  const height = new Float32Array(size * size);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const diffCtx = diffCanvas.getContext('2d')!;
  const diffImg = diffCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const colIdx = Math.floor(x / seamPeriod);
      const inPan = (x % seamPeriod) / seamPeriod; // 0..1 across each copper sheet pan

      // Raised standing-seam ridge centered near inPan = 0 / 1, gentle oil-canning across pan
      const distEdge = Math.min(inPan, 1 - inPan);
      const seamRidge = Math.max(0, 1 - distEdge / 0.14);
      const seamSharp = seamRidge * seamRidge;

      // Staggered horizontal cross-lock fold seam per pan column
      const lockY = ((y + (colIdx % 2) * 64) % 128) / 128;
      const lockDist = Math.min(lockY, 1 - lockY);
      const lockCrease = Math.max(0, 1 - lockDist / 0.032);

      // Multi-octave organic verdigris oxidation & rainwater streak mottling
      const nMacro = periodicNoise(u, v, 4, 11);
      const nMid = periodicNoise(u, v, 12, 29);
      const nStreak = periodicNoise(u * 2.0, v * 0.5, 16, 47);
      const nFine = periodicNoise(u, v, 32, 73);
      const patina = nMacro * 0.45 + nMid * 0.30 + nStreak * 0.15 + nFine * 0.10;
      const oilCan = Math.sin(inPan * Math.PI) * 0.12;

      height[y * size + x] =
        0.35 +
        seamSharp * 0.52 +
        oilCan -
        lockCrease * 0.18 +
        (nMid - 0.5) * 0.09 +
        (nFine - 0.5) * 0.05;

      // Neutral-bright mottled patina multiplier so verdigris/emerald/Oratory base tints stay true
      const shadowCrease = 1 - seamRidge * 0.18 - lockCrease * 0.16;
      const chalkBloom = Math.max(0, patina - 0.52) * 0.36; // Pale oxidized turquoise-sage patches
      const tarnish = Math.max(0, 0.46 - patina) * 0.32; // Slightly darker bronze-olive wash
      const r = Math.min(255, Math.max(120, Math.round((224 + chalkBloom * 30 - tarnish * 42) * shadowCrease)));
      const g = Math.min(255, Math.max(132, Math.round((236 + chalkBloom * 44 - tarnish * 48) * shadowCrease)));
      const b = Math.min(255, Math.max(126, Math.round((230 + chalkBloom * 40 - tarnish * 56) * shadowCrease)));

      const idx = (y * size + x) * 4;
      diffImg.data[idx] = r;
      diffImg.data[idx + 1] = g;
      diffImg.data[idx + 2] = b;
      diffImg.data[idx + 3] = 255;

      // Roughness: matte chalky verdigris (~0.76) vs rain-washed/burnished seam ridges (~0.36)
      const roughVal = Math.min(
        0.92,
        Math.max(0.28, 0.52 + (patina - 0.45) * 0.55 - seamSharp * 0.18 + lockCrease * 0.2),
      );
      const rv = Math.round(roughVal * 255);
      roughImg.data[idx] = rv;
      roughImg.data[idx + 1] = rv;
      roughImg.data[idx + 2] = rv;
      roughImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const normalMap = buildHeightToNormalTexture(height, size, 3.6);
  return { map, normalMap, roughnessMap };
}

/**
 * Procedural leaded Gothic lancet stained-glass CanvasTexture (dark stone mullions +
 * jewel ruby, Chartres sapphire, golden amber & emerald glass quarries; warm backlit at night).
 */
function createLancetStainedGlassTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep dressed-stone surround & spandrel dark frame
  ctx.fillStyle = '#181c24';
  ctx.fillRect(0, 0, w, h);

  // Clip to pointed Gothic lancet arch window opening
  const padX = 20;
  const archSpringY = 165;
  const padBot = 16;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(padX, h - padBot);
  ctx.lineTo(padX, archSpringY);
  ctx.quadraticCurveTo(padX + 6, 62, w * 0.5, 16);
  ctx.quadraticCurveTo(w - padX - 6, 62, w - padX, archSpringY);
  ctx.lineTo(w - padX, h - padBot);
  ctx.closePath();
  ctx.clip();

  // Warm radial cathedral interior backlight base
  const bg = ctx.createLinearGradient(0, 16, 0, h);
  bg.addColorStop(0, '#2a4cb8');
  bg.addColorStop(0.32, '#8b2442');
  bg.addColorStop(0.65, '#1e3e94');
  bg.addColorStop(1, '#5c1f35');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Leaded jewel-toned diamond & rectangular quarry grid
  const jewelPalette = [
    '#b81d38', // ruby crimson
    '#1f4ec2', // Chartres sapphire
    '#e39b1e', // golden amber
    '#2a6de0', // cobalt blue
    '#d42b48', // bright ruby
    '#1d7c64', // deep emerald
    '#f2be42', // honey gold
    '#6630a8', // royal amethyst
  ];
  const cellW = 24;
  const cellH = 28;
  for (let row = 0; row < Math.ceil(h / cellH) + 1; row++) {
    for (let col = 0; col < Math.ceil(w / cellW) + 1; col++) {
      const cx = col * cellW + (row % 2 === 0 ? 0 : cellW * 0.5);
      const cy = row * cellH;
      const seed = (row * 17 + col * 31) % jewelPalette.length;
      ctx.fillStyle = jewelPalette[seed];
      ctx.beginPath();
      ctx.moveTo(cx, cy - cellH * 0.54);
      ctx.lineTo(cx + cellW * 0.54, cy);
      ctx.lineTo(cx, cy + cellH * 0.54);
      ctx.lineTo(cx - cellW * 0.54, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#12151b';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // Jewel-toned central stained-glass narrative medallions in each lancet light
  const medallionYs = [225, 325, 425];
  for (let m = 0; m < medallionYs.length; m++) {
    const my = medallionYs[m];
    for (const mx of [w * 0.31, w * 0.69]) {
      const rad = ctx.createRadialGradient(mx, my, 4, mx, my, 26);
      rad.addColorStop(0, '#ffe48f');
      rad.addColorStop(0.52, m % 2 === 0 ? '#d92b45' : '#2665db');
      rad.addColorStop(1, '#182452');
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(mx, my, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14171e';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
  }

  // Upper Gothic trefoil / rose tracery oculus in the pointed arch head
  const roseY = 104;
  const roseR = 40;
  const rGrad = ctx.createRadialGradient(w * 0.5, roseY, 4, w * 0.5, roseY, roseR);
  rGrad.addColorStop(0, '#ffea9c');
  rGrad.addColorStop(0.42, '#e87424');
  rGrad.addColorStop(0.76, '#c4213d');
  rGrad.addColorStop(1, '#1d44a8');
  ctx.fillStyle = rGrad;
  ctx.beginPath();
  ctx.arc(w * 0.5, roseY, roseR, 0, Math.PI * 2);
  ctx.fill();

  // Dark stone Gothic tracery mullions, transom bars & twin pointed sub-arches
  ctx.strokeStyle = '#191d25';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(w * 0.5, roseY, roseR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 5;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, roseY);
    ctx.lineTo(w * 0.5 + Math.cos(a) * roseR, roseY + Math.sin(a) * roseR);
    ctx.stroke();
  }

  // Central vertical stone mullion + twin pointed sub-arch cusps
  ctx.fillStyle = '#191d25';
  ctx.fillRect(w * 0.5 - 7, 152, 14, h - 152);
  ctx.strokeStyle = '#191d25';
  ctx.lineWidth = 9;
  for (const side of [0, 1]) {
    const x0 = side === 0 ? padX : w * 0.5;
    const x1 = side === 0 ? w * 0.5 : w - padX;
    const xm = (x0 + x1) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x0, 210);
    ctx.quadraticCurveTo(x0 + 4, 174, xm, 156);
    ctx.quadraticCurveTo(x1 - 4, 174, x1, 210);
    ctx.stroke();
  }

  // Horizontal iron saddle/transom bars
  ctx.fillStyle = '#151920';
  for (const ty of [275, 375, 465]) {
    ctx.fillRect(padX, ty - 4, w - padX * 2, 8);
  }
  ctx.restore();

  // Crisp outer Gothic stone arch molding frame
  ctx.strokeStyle = '#252a33';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(padX, h - padBot);
  ctx.lineTo(padX, archSpringY);
  ctx.quadraticCurveTo(padX + 6, 62, w * 0.5, 16);
  ctx.quadraticCurveTo(w - padX - 6, 62, w - padX, archSpringY);
  ctx.lineTo(w - padX, h - padBot);
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural carved dark-oak Gothic double doors CanvasTexture for Notre-Dame Basilica portals.
 */
function createDarkOakDoorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich weathered dark walnut/oak timber base
  const woodGrad = ctx.createLinearGradient(0, 0, w, 0);
  woodGrad.addColorStop(0, '#2a1c13');
  woodGrad.addColorStop(0.5, '#3b271a');
  woodGrad.addColorStop(1, '#261911');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical oak planks & timber grain
  for (let x = 0; x < w; x += 16) {
    ctx.fillStyle = x % 32 === 0 ? 'rgba(18, 10, 6, 0.28)' : 'rgba(92, 62, 42, 0.14)';
    ctx.fillRect(x, 0, 2, h);
    for (let g = 0; g < 6; g++) {
      ctx.fillStyle = 'rgba(20, 12, 7, 0.12)';
      ctx.fillRect(x + ((g * 5) % 14), 0, 1, h);
    }
  }

  // Deep central double-door astragal split + recessed Gothic carved leaf panels
  ctx.fillStyle = '#140c08';
  ctx.fillRect(w * 0.5 - 4, 0, 8, h);

  for (const side of [0, 1]) {
    const px = side === 0 ? 18 : w * 0.5 + 14;
    const pw = w * 0.5 - 32;
    // Upper pointed Gothic blind-tracery panel
    ctx.strokeStyle = '#180f0a';
    ctx.lineWidth = 6;
    ctx.fillStyle = '#241710';
    ctx.beginPath();
    ctx.moveTo(px, 278);
    ctx.lineTo(px, 118);
    ctx.quadraticCurveTo(px + 6, 70, px + pw * 0.5, 42);
    ctx.quadraticCurveTo(px + pw - 6, 70, px + pw, 118);
    ctx.lineTo(px + pw, 278);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner bevel gold/bronze highlight line
    ctx.strokeStyle = 'rgba(128, 92, 58, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Lower carved oak linenfold panel
    ctx.fillStyle = '#21150e';
    ctx.fillRect(px, 310, pw, 168);
    ctx.strokeStyle = '#150d08';
    ctx.lineWidth = 5;
    ctx.strokeRect(px, 310, pw, 168);

    // Forged dark wrought-iron fleur-de-lis hinge straps
    ctx.fillStyle = '#111419';
    for (const hy of [146, 360, 444]) {
      const sx = side === 0 ? 4 : w * 0.5 + 4;
      ctx.fillRect(sx, hy - 5, pw * 0.85, 10);
      ctx.beginPath();
      ctx.arc(sx + (side === 0 ? pw * 0.85 : 0), hy, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Aged bronze ring pull handle near center meeting stile
    const hx = side === 0 ? w * 0.5 - 20 : w * 0.5 + 20;
    ctx.strokeStyle = '#a88446';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(hx, 305, 9, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural Montreal limestone flagstone / ashlar paver PBR maps for Kondiaronk Belvedere
 * plaza and the extended Chalet du Mont-Royal esplanade.
 */
function createLimestonePaverPbrMaps(): ProceduralPbrSet | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const height = new Float32Array(size * size);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const diffCtx = diffCanvas.getContext('2d')!;
  const diffImg = diffCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  const rows = 8; // 8 courses per tile
  const rowH = size / rows;

  for (let y = 0; y < size; y++) {
    const rowIdx = Math.floor(y / rowH);
    const inRow = (y % rowH) / rowH;
    const cols = rowIdx % 2 === 0 ? 4 : 5; // Alternating ashlar flagstone proportions
    const colW = size / cols;
    const xOffset = (rowIdx * 37) % size;

    for (let x = 0; x < size; x++) {
      const sx = (x + xOffset) % size;
      const colIdx = Math.floor(sx / colW);
      const inCol = (sx % colW) / colW;

      const u = x / size;
      const v = y / size;

      // Crisp chamfered ashlar mortar groove along slab edges
      const dEdgeY = Math.min(inRow, 1 - inRow) * rowH;
      const dEdgeX = Math.min(inCol, 1 - inCol) * colW;
      const dEdge = Math.min(dEdgeX, dEdgeY);
      const isJoint = dEdge < 1.8;
      const bevel = Math.min(1, Math.max(0, (dEdge - 1.2) / 2.2));

      // Per-flagstone warm-cool Montreal limestone tone variation
      const stoneSeed = tileHash(colIdx, rowIdx, 16, 101);
      const grain = periodicNoise(u, v, 16, 53) * 0.6 + periodicNoise(u, v, 32, 89) * 0.4;
      const speck = periodicNoise(u, v, 64, 131);

      height[y * size + x] =
        (isJoint ? 0.12 : 0.45 + bevel * 0.35) + (grain - 0.5) * 0.14 + (speck - 0.5) * 0.06;

      // Buff-grey dressed Montreal limestone flagstones (#c6bfb2 .. #dcd6c9)
      const baseLum = isJoint
        ? 138 + grain * 16
        : 196 + (stoneSeed - 0.5) * 28 + (grain - 0.5) * 18 + (bevel - 1) * 18;
      const warmTint = (stoneSeed - 0.45) * 9;
      const idx = (y * size + x) * 4;
      diffImg.data[idx] = Math.min(255, Math.max(95, Math.round(baseLum + 6 + warmTint)));
      diffImg.data[idx + 1] = Math.min(255, Math.max(95, Math.round(baseLum + 2 + warmTint * 0.5)));
      diffImg.data[idx + 2] = Math.min(255, Math.max(90, Math.round(baseLum - 6 - warmTint * 0.4)));
      diffImg.data[idx + 3] = 255;

      const rough = isJoint ? 0.94 : Math.min(0.88, Math.max(0.62, 0.72 + (grain - 0.5) * 0.18));
      const rv = Math.round(rough * 255);
      roughImg.data[idx] = rv;
      roughImg.data[idx + 1] = rv;
      roughImg.data[idx + 2] = rv;
      roughImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const normalMap = buildHeightToNormalTexture(height, size, 2.8);
  return { map, normalMap, roughnessMap };
}

/**
 * Procedural Habitat 67 cooler weathered taupe-grey precast concrete (#b8b0a3)
 * with architectural formwork panel seams, recessed tie-rod cones & rain-wash streaks.
 */
function createPrecastConcretePbrMaps(): ProceduralPbrSet | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const height = new Float32Array(size * size);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const diffCtx = diffCanvas.getContext('2d')!;
  const diffImg = diffCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Horizontal formwork lift joints every 64px (4 panels high)
    const inH = (y % 64) / 64;
    const hDist = Math.min(inH, 1 - inH) * 64;
    const hSeam = Math.max(0, 1 - hDist / 1.8);
    // Subtle vertical weathering rain wash just below horizontal reveals
    const streakFade = Math.exp(-inH * 4.5);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Vertical precast panel seam every 128px
      const inV = (x % 128) / 128;
      const vDist = Math.min(inV, 1 - inV) * 128;
      const vSeam = Math.max(0, 1 - vDist / 1.6);

      // Recessed Brutalist formwork tie-rod cone holes (grid at x = 32, 96, 160, 224; y = 32, 96, 160, 224)
      const tx = ((x + 32) % 64) - 32;
      const ty = ((y + 32) % 64) - 32;
      const tieDist = Math.hypot(tx, ty);
      const tieHole = tieDist < 3.4 ? 1 - tieDist / 3.4 : 0;

      const nMacro = periodicNoise(u, v, 4, 211);
      const nStreak = periodicNoise(u * 3.0, v * 0.5, 16, 223);
      const nAgg = periodicNoise(u, v, 32, 239) * 0.6 + periodicNoise(u, v, 64, 251) * 0.4;

      const rainWash = streakFade * nStreak * 0.14;
      height[y * size + x] =
        0.52 -
        hSeam * 0.30 -
        vSeam * 0.24 -
        tieHole * 0.36 +
        (nAgg - 0.5) * 0.14 +
        (nMacro - 0.5) * 0.08;

      // Cooler weathered taupe-grey concrete base (#b8b0a3 = rgb(184, 176, 163))
      const tone = 1 + (nMacro - 0.5) * 0.11 + (nAgg - 0.5) * 0.09 - rainWash - hSeam * 0.16 - vSeam * 0.13 - tieHole * 0.26;
      const idx = (y * size + x) * 4;
      diffImg.data[idx] = Math.min(255, Math.max(92, Math.round(184 * tone)));
      diffImg.data[idx + 1] = Math.min(255, Math.max(90, Math.round(176 * tone)));
      diffImg.data[idx + 2] = Math.min(255, Math.max(85, Math.round(163 * tone)));
      diffImg.data[idx + 3] = 255;

      const rough = Math.min(
        0.96,
        Math.max(0.70, 0.84 + (nAgg - 0.5) * 0.16 + hSeam * 0.09 + tieHole * 0.10 - rainWash * 0.2),
      );
      const rv = Math.round(rough * 255);
      roughImg.data[idx] = rv;
      roughImg.data[idx + 1] = rv;
      roughImg.data[idx + 2] = rv;
      roughImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const normalMap = buildHeightToNormalTexture(height, size, 3.0);
  return { map, normalMap, roughnessMap };
}

/**
 * Merge multiple BufferGeometries with per-part solid vertex colors into a single draw call.
 * Disposes every input geometry after copying so callers never leak transient buffers.
 */
function mergeColoredGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; color: number | THREE.Color }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    prepared.push({
      g,
      c: part.color instanceof THREE.Color ? part.color : new THREE.Color(part.color),
    });
    if (g !== part.geo) part.geo.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const { g, c } of prepared) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    for (let i = 0; i < p.count; i++) {
      const idx = (offset + i) * 3;
      col[idx] = c.r;
      col[idx + 1] = c.g;
      col[idx + 2] = c.b;
    }
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

interface BannerLine {
  text: string;
  font: string;
  color: string;
  glow?: string;
  y: number;
}

/**
 * Render a crisp high-contrast glowing marquee/neon banner CanvasTexture.
 */
function createBannerTexture(
  lines: BannerLine[],
  opts: {
    width?: number;
    height?: number;
    bgTop: string;
    bgBottom: string;
    borderColor?: string;
    accentStripe?: string;
  },
): THREE.CanvasTexture {
  const w = opts.width ?? 512;
  const h = opts.height ?? 144;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, opts.bgTop);
  grad.addColorStop(1, opts.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (opts.accentStripe) {
    ctx.fillStyle = opts.accentStripe;
    ctx.fillRect(0, 0, w, 7);
    ctx.fillRect(0, h - 7, w, 7);
  }

  if (opts.borderColor) {
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const line of lines) {
    ctx.font = line.font;
    if (line.glow) {
      ctx.shadowColor = line.glow;
      ctx.shadowBlur = 18;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, w * 0.5, line.y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Render a glowing circular clock dial texture (for Atwater Market & St. Patrick's).
 */
function createClockFaceTexture(artDeco: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(c, c, 12, c, c, c - 6);
  grad.addColorStop(0, '#fff9e6');
  grad.addColorStop(0.78, '#f5e4bc');
  grad.addColorStop(1, '#cbb384');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, c - 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = artDeco ? '#2d6352' : '#2d3138';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(c, c, c - 10, 0, Math.PI * 2);
  ctx.stroke();

  // 12 hour markers
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 3 === 0;
    const r0 = isMajor ? c - 44 : c - 34;
    const r1 = c - 18;
    ctx.strokeStyle = artDeco ? '#1e3f35' : '#24272d';
    ctx.lineWidth = isMajor ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Classic 10:10 clock hands
  ctx.strokeStyle = '#1b1f24';
  ctx.lineCap = 'round';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c - 44, c - 26);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + 58, c - 36);
  ctx.stroke();

  ctx.fillStyle = '#c9973b';
  ctx.beginPath();
  ctx.arc(c, c, 8, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Render a crisp 512px leaded neo-Gothic stained-glass rose window CanvasTexture.
 * Authentic exterior daylight appearance: deep cathedral cobalt, garnet & aged amber leaded
 * quarries behind dark dressed-stone Gothic tracery (subtly specular by day, warm backlit at dusk).
 */
function createRoseWindowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const bg = ctx.createRadialGradient(c, c, 10, c, c, c - 12);
  bg.addColorStop(0, '#c89b4b');
  bg.addColorStop(0.22, '#6b2832');
  bg.addColorStop(0.55, '#1d3268');
  bg.addColorStop(0.84, '#132046');
  bg.addColorStop(1, '#0d1428');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(c, c, c - 12, 0, Math.PI * 2);
  ctx.fill();

  // 12 outer Gothic lancet petals in restrained historic stained-glass tones
  const palette = ['#213b78', '#6f2233', '#1c446b', '#875b24', '#263a72', '#5b2138', '#1d4d59', '#6e4526'];
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 0.88) / 12) * Math.PI * 2;
    ctx.fillStyle = palette[i % palette.length];
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c - 24, a0, a1);
    ctx.closePath();
    ctx.fill();

    // Outer Gothic quatrefoil oculus medallion in each petal
    const am = (a0 + a1) * 0.5;
    const ox = c + Math.cos(am) * (c * 0.72);
    const oy = c + Math.sin(am) * (c * 0.72);
    ctx.fillStyle = i % 2 === 0 ? '#8c2d3e' : '#254a96';
    ctx.beginPath();
    ctx.arc(ox, oy, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181c22';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Inner muted amber/sapphire trefoil pearl
    const ix = c + Math.cos(am) * (c * 0.42);
    const iy = c + Math.sin(am) * (c * 0.42);
    ctx.fillStyle = i % 2 === 0 ? '#b68336' : '#32528f';
    ctx.beginPath();
    ctx.arc(ix, iy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181c22';
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  // Dark weathered limestone tracery spokes, cusped arches & concentric molded rings
  ctx.strokeStyle = '#1f232a';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(c, c, c - 14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#2b2f37';
  ctx.lineWidth = 11;
  for (const r of [c * 0.84, c * 0.56, c * 0.27]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 8;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * (c - 14), c + Math.sin(a) * (c - 14));
    ctx.stroke();
  }
  // Fine secondary radial lead cames
  ctx.strokeStyle = '#14171d';
  ctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * (c * 0.27), c + Math.sin(a) * (c * 0.27));
    ctx.lineTo(c + Math.cos(a) * (c - 14), c + Math.sin(a) * (c - 14));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Render the gilded Neo-Gothic tower clock dial of Notre-Dame Basilica de Montréal
 * (deep midnight-slate face, gleaming gilded Roman numerals XII..XI, ornate gold chapter
 * rings and trefoil hands).
 */
function createNotreDameClockTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const bg = ctx.createRadialGradient(c, c, 18, c, c, c - 12);
  bg.addColorStop(0, '#1e283b');
  bg.addColorStop(0.75, '#131a28');
  bg.addColorStop(1, '#0c101a');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(c, c, c - 10, 0, Math.PI * 2);
  ctx.fill();

  // Ornate gilded outer bezel & twin concentric gold chapter rings
  ctx.strokeStyle = '#e5b84b';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(c, c, c - 16, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#d4a33b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(c, c, c - 38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, c - 112, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle gilded inner quatrefoil rosette center
  ctx.strokeStyle = 'rgba(229, 184, 75, 0.42)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 28, c + Math.sin(a) * 28);
    ctx.lineTo(c + Math.cos(a) * (c - 114), c + Math.sin(a) * (c - 114));
    ctx.stroke();
  }

  // Gilded Roman numerals around the chapter ring
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#f2ca5c';
  ctx.font = '700 40px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const r = c - 75;
    ctx.save();
    ctx.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(numerals[i], 0, 0);
    ctx.restore();
  }

  // Ornate gilded clock hands (10:10 readable heritage silhouette)
  ctx.strokeStyle = '#f6d269';
  ctx.lineCap = 'round';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c - 86, c - 50);
  ctx.stroke();

  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + 122, c - 74);
  ctx.stroke();

  ctx.fillStyle = '#f8da7e';
  ctx.beginPath();
  ctx.arc(c, c, 16, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Tileable procedural water ripple normal/bump texture for shimmering Lachine Canal water.
 */
function createWaterRippleTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Subtle overlapping directional canal ripple bands
  for (let y = 0; y < size; y += 6) {
    const phase = (y / size) * Math.PI * 6;
    const v = Math.round(128 + Math.sin(phase) * 34);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 4);
  }
  for (let i = 0; i < 90; i++) {
    const rx = ((i * 73) % size);
    const ry = ((i * 41) % size);
    const rw = 18 + (i % 24);
    const rh = 3 + (i % 4);
    const bright = i % 2 === 0 ? 185 : 75;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.35)`;
    ctx.fillRect(rx, ry, rw, rh);
    if (rx + rw > size) ctx.fillRect(rx - size, ry, rw, rh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 52);
  return tex;
}

interface CanalBoatState {
  mesh: THREE.InstancedMesh;
  topMesh: THREE.InstancedMesh;
  index: number;
  x: number;
  baseY: number;
  z: number;
  yaw: number;
  phase: number;
  bobAmp: number;
  /** Optional smooth canal-channel cruising parameters (0 = moored at dock). */
  arcS?: number;
  arcMin?: number;
  arcMax?: number;
  lateralOffset?: number;
  speedMs?: number;
  dir?: 1 | -1;
}

interface CanalMoverState {
  bodyIndex: number;
  legBaseIndex: number;
  dogIndex?: number;
  arcS: number;
  arcMin: number;
  arcMax: number;
  lateralOffset: number;
  speedMs: number;
  dir: 1 | -1;
  isJogger: boolean;
  phase: number;
}

/**
 * Build a rectangular beam connecting two 3D points (p0 -> p1) with specified cross-section.
 */
function makeBeam(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  width: number,
  depth: number,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(width, Math.max(0.01, len), depth);
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Build a sloped rectangular roadway segment from world/local point p0 to p1.
 */
function makeDeckSpan(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  width: number,
  thickness: number,
): THREE.BufferGeometry {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const len = Math.hypot(dx, dy, dz);
  const geo = new THREE.BoxGeometry(len, thickness, width);
  const yaw = -Math.atan2(dz, dx);
  const horiz = Math.hypot(dx, dz);
  const pitch = Math.atan2(dy, Math.max(0.001, horiz));
  const euler = new THREE.Euler(0, yaw, pitch, 'YXZ');
  const mid = new THREE.Vector3(
    (p0.x + p1.x) * 0.5,
    (p0.y + p1.y) * 0.5 - thickness * 0.5,
    (p0.z + p1.z) * 0.5,
  );
  const mat = new THREE.Matrix4().compose(
    mid,
    new THREE.Quaternion().setFromEuler(euler),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Unmistakable sculpted Montreal skyline icons at their true GPS coordinates
 * plus playful street-level Montreal potholes ("nids-de-poule") you can bunny-hop over!
 */
export class MontrealLandmarks {
  readonly root = new THREE.Group();
  readonly potholeGroup = new THREE.Group();
  private realMontreal = false;
  private readonly terrain: TerrainSampler;
  private readonly pvmBeaconGroup = new THREE.Group();
  private readonly pvmBeamHolder = new THREE.Group();
  private pvmHubMat!: THREE.MeshStandardMaterial;
  private readonly pvmBeamMat: THREE.MeshBasicMaterial;
  private readonly crossMat: THREE.MeshStandardMaterial;
  private crossHaloMat: THREE.SpriteMaterial | null = null;
  private crossHaloSprite: THREE.Sprite | null = null;
  private readonly copperPbr: ProceduralPbrSet | null;
  private readonly fiveRosesMat: THREE.MeshBasicMaterial;
  private readonly oratoryLanternMat: THREE.MeshStandardMaterial;
  private readonly oratoryHillMat: THREE.MeshStandardMaterial;
  private readonly canalParkMat: THREE.MeshStandardMaterial;
  private habitatGrassMat: THREE.MeshStandardMaterial | null = null;
  private readonly bridgeLedMat: THREE.MeshBasicMaterial;
  private habitatWinMat: THREE.MeshStandardMaterial | null = null;
  private readonly canalWaterMat: THREE.MeshPhysicalMaterial;
  private readonly canalWaterRippleTex: THREE.CanvasTexture;
  private readonly warmLanternMat: THREE.MeshStandardMaterial;
  private readonly stainedGlassMat: THREE.MeshStandardMaterial;
  private readonly notreDamePortalMat: THREE.MeshStandardMaterial;
  private readonly clockGlowMat: THREE.MeshStandardMaterial;
  private readonly palaisGlassMat: THREE.MeshStandardMaterial;
  private readonly marqueeMats: THREE.MeshBasicMaterial[] = [];
  private readonly twilightGlowMats: Array<{
    mat: THREE.MeshStandardMaterial;
    base: number;
    boost: number;
  }> = [];
  private readonly fineDetailGroups: Array<{
    obj: THREE.Object3D;
    x: number;
    z: number;
    maxDistSq: number;
  }> = [];
  private canalBoatsGroup: THREE.Group | null = null;
  private canalStationsCache: readonly LachineCanalStation[] = [];
  private readonly canalBoats: CanalBoatState[] = [];
  private readonly boatInstMeshes: THREE.InstancedMesh[] = [];
  private canalLifeGroup: THREE.Group | null = null;
  private canalPeopleBodyInst: THREE.InstancedMesh | null = null;
  private canalPeopleLegInst: THREE.InstancedMesh | null = null;
  private canalDogInst: THREE.InstancedMesh | null = null;
  private canalLeashInst: THREE.InstancedMesh | null = null;
  private readonly canalMovers: CanalMoverState[] = [];
  private readonly boatDummy = new THREE.Object3D();
  private readonly potholes: PotholeSpot[] = [];
  private readonly colliders: BuildingCollider[] = [];
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly stonePbrTargets: Array<{ mat: THREE.MeshStandardMaterial; normalScale: number }> = [];
  private readonly slatePbrTargets: THREE.MeshStandardMaterial[] = [];
  private landmarksDisposed = false;
  private currentSnowFactor = 0;
  private elapsed = 0;

  private static readonly ORATORY_HILL_GREEN = new THREE.Color(0x7c9b6b);
  private static readonly ORATORY_HILL_SNOW = new THREE.Color(0xeef3f7);
  private static readonly CANAL_PARK_GREEN = new THREE.Color(0x66a35e);
  private static readonly CANAL_PARK_SNOW = new THREE.Color(0xebf1f6);
  private static readonly HABITAT_GRASS_GREEN = new THREE.Color(0x557f44);
  private static readonly HABITAT_GRASS_SNOW = new THREE.Color(0xe9eff5);
  private static readonly CANAL_WATER_DAY = new THREE.Color(0x14709e);
  private static readonly CANAL_WATER_NIGHT = new THREE.Color(0x0d3049);
  private static readonly CANAL_WATER_EMISSIVE_DAY = new THREE.Color(0x0d5478);
  private static readonly CANAL_WATER_EMISSIVE_NIGHT = new THREE.Color(0x104062);

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;

    this.copperPbr = createCopperPbrMaps();
    if (this.copperPbr) {
      this.disposables.push(
        this.copperPbr.map,
        this.copperPbr.normalMap,
        this.copperPbr.roughnessMap,
      );
    }

    this.pvmBeamMat = new THREE.MeshBasicMaterial({
      color: 0xf8fbff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Mount Royal Cross twilight-gated LED luminaire material (crisp brushed housing in daylight, glowing warmly at dusk/night!)
    this.crossMat = new THREE.MeshStandardMaterial({
      color: 0xe4e9ef,
      emissive: 0xfff1c4,
      emissiveIntensity: 0.0,
      roughness: 0.3,
      metalness: 0.45,
    });

    this.fiveRosesMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.FrontSide,
      transparent: true,
      alphaTest: 0.05,
      toneMapped: false,
    });

    this.oratoryLanternMat = new THREE.MeshStandardMaterial({
      color: 0xf6eedb,
      emissive: 0xffdf9e,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    this.oratoryHillMat = new THREE.MeshStandardMaterial({
      color: 0x7c9b6b,
      roughness: 0.94,
      metalness: 0.0,
    });

    this.canalParkMat = new THREE.MeshStandardMaterial({
      color: 0x66a35e,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: false,
    });

    this.bridgeLedMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      fog: false,
      toneMapped: false,
    });

    this.canalWaterRippleTex = createWaterRippleTexture();
    this.canalWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x14709e,
      emissive: 0x0d5478,
      emissiveIntensity: 0.34,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.32,
      clearcoatRoughness: 0.22,
      ior: 1.333,
      reflectivity: 0.55,
      envMapIntensity: 0.65,
      bumpMap: this.canalWaterRippleTex,
      bumpScale: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.warmLanternMat = new THREE.MeshStandardMaterial({
      color: 0xfff2cc,
      emissive: 0xffbe55,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });

    const lancetTex = createLancetStainedGlassTexture();
    if (lancetTex) this.disposables.push(lancetTex);
    this.stainedGlassMat = new THREE.MeshStandardMaterial({
      ...(lancetTex ? { map: lancetTex, emissiveMap: lancetTex } : {}),
      color: lancetTex ? 0xe4e0d8 : 0xf4c977,
      emissive: 0xffd28a,
      emissiveIntensity: 0.22,
      roughness: 0.22,
      metalness: 0.14,
      envMapIntensity: 1.05,
    });

    // Warm recessed sanctuary tympanum / transom leaded glow above Notre-Dame's dark-oak doors
    this.notreDamePortalMat = new THREE.MeshStandardMaterial({
      ...(lancetTex ? { map: lancetTex, emissiveMap: lancetTex } : {}),
      color: lancetTex ? 0x8e8c88 : 0x453b2c,
      emissive: 0xffc66e,
      emissiveIntensity: 0.05,
      roughness: 0.24,
      metalness: 0.16,
    });

    this.clockGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: 0xffdf9a,
      emissiveIntensity: 0.32,
      roughness: 0.3,
    });

    this.palaisGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0xffffff,
      emissiveIntensity: 0.16,
      roughness: 0.12,
      metalness: 0.18,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.45,
    });
    // Multiply emissive by per-pane vertex color so Palais glows vivid technicolor rainbow at night (not flat white!)
    this.palaisGlassMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
          totalEmissiveRadiance *= vColor.rgb;
        #endif`,
      );
    };
    this.palaisGlassMat.customProgramCacheKey = () => 'palais-rainbow-emissive-v1';

    this.potholeGroup.visible = false; // Default Gentle Montreal: zero potholes visible
    this.root.add(this.potholeGroup);

    this.buildMountRoyalCross();
    this.buildMountRoyalChaletAndBelvedere();
    this.buildPlaceVilleMarieBeacon();
    this.buildBiosphere();
    this.buildHabitat67();
    this.buildFarineFiveRoses();
    this.buildSaintJosephOratory();
    this.buildJacquesCartierBridge();
    this.buildLachineCanal();
    this.buildMontrealChurches();
    this.buildSkylineCrowns();
    this.buildConferenceHubs();
    this.buildNightlifeDistricts();
    this.buildMontrealPotholes();
    this.attachProgressivePbrMaps();
  }

  /**
   * Non-blocking progressive Poly Haven PBR upgrade for landmark park turf,
   * Lachine Canal greystone retaining walls, Marché Bonsecours, Notre-Dame,
   * church masonry, and Saint Joseph's Oratory.
   */
  /**
   * Solid obstacle colliders for major Montreal landmarks (Chalet du Mont-Royal, Kondiaronk Belvedere
   * balustrade leaving the 16 m NW ramp entrance open, Place Ville Marie, Biosphère core, Habitat 67,
   * Farine Five Roses silo, Marché Atwater, Notre-Dame Basilica, churches, 1000 DLG, Marché Bonsecours,
   * Aldred Building, Palais des congrès).
   */
  getColliders(): readonly BuildingCollider[] {
    return this.colliders;
  }

  private addOrientedCollider(cx: number, cz: number, halfW: number, halfD: number, rotY: number): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const corners: ReadonlyArray<[number, number]> = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const flat: number[] = [];
    for (const [lx, lz] of corners) {
      const wx = cx + lx * c + lz * s;
      const wz = cz - lx * s + lz * c;
      flat.push(wx, wz);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    this.colliders.push({ minX, maxX, minZ, maxZ, flat });
  }

  private attachProgressivePbrMaps(): void {
    // 1. Lachine Canal park banks (world-space 14m UVs baked on bankGeo -> repeat 1x1)
    this.disposables.push(
      loadPbrMaps('grass', {
        repeatX: 1,
        repeatY: 1,
        onDiffLoad: (tex) => {
          if (this.landmarksDisposed || !tex.image) return;
          const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
            repeatX: 1,
            repeatY: 1,
            targetMean: 0.90,
            contrast: 0.85,
            chromaKeep: 0.24,
            greenBias: 6,
          });
          if (turf) {
            this.disposables.push(turf);
            this.canalParkMat.map = turf;
          } else {
            this.canalParkMat.map = tex;
          }
          this.canalParkMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.canalParkMat.normalMap = tex;
          const t = Math.max(0, Math.min(1, this.currentSnowFactor * 0.85));
          const ns = 0.58 * (1 - t * 0.62);
          this.canalParkMat.normalScale.set(ns, ns);
          this.canalParkMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.canalParkMat.roughnessMap = tex;
          this.canalParkMat.roughness = 1.0;
          this.canalParkMat.envMapIntensity = 0.28;
          this.canalParkMat.needsUpdate = true;
        },
      }),
    );

    // 2. Saint Joseph's Oratory hillside skirt (CylinderGeometry UVs -> repeat 48x14)
    this.disposables.push(
      loadPbrMaps('grass', {
        repeatX: 48,
        repeatY: 14,
        onDiffLoad: (tex) => {
          if (this.landmarksDisposed || !tex.image) return;
          const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
            repeatX: 48,
            repeatY: 14,
            targetMean: 0.88,
            contrast: 0.80,
            chromaKeep: 0.22,
            greenBias: 5,
          });
          if (turf) {
            this.disposables.push(turf);
            this.oratoryHillMat.map = turf;
          } else {
            this.oratoryHillMat.map = tex;
          }
          this.oratoryHillMat.needsUpdate = true;
        },
        onNorLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.oratoryHillMat.normalMap = tex;
          const t = Math.max(0, Math.min(1, this.currentSnowFactor * 0.85));
          const ns = 0.54 * (1 - t * 0.62);
          this.oratoryHillMat.normalScale.set(ns, ns);
          this.oratoryHillMat.needsUpdate = true;
        },
        onRoughLoad: (tex) => {
          if (this.landmarksDisposed) return;
          this.oratoryHillMat.roughnessMap = tex;
          this.oratoryHillMat.roughness = 1.0;
          this.oratoryHillMat.envMapIntensity = 0.28;
          this.oratoryHillMat.needsUpdate = true;
        },
      }),
    );

    // 3. Habitat 67 sloped grassy embankment (world-space 12m UVs baked on embankmentGeo -> repeat 1x1)
    if (this.habitatGrassMat) {
      const habGrass = this.habitatGrassMat;
      this.disposables.push(
        loadPbrMaps('grass', {
          repeatX: 1,
          repeatY: 1,
          onDiffLoad: (tex) => {
            if (this.landmarksDisposed || !tex.image) return;
            const turf = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
              repeatX: 1,
              repeatY: 1,
              targetMean: 0.86,
              contrast: 0.84,
              chromaKeep: 0.24,
              greenBias: 5,
            });
            if (turf) {
              this.disposables.push(turf);
              habGrass.map = turf;
            } else {
              habGrass.map = tex;
            }
            habGrass.needsUpdate = true;
          },
          onNorLoad: (tex) => {
            if (this.landmarksDisposed) return;
            habGrass.normalMap = tex;
            const t = Math.max(0, Math.min(1, this.currentSnowFactor * 0.85));
            const ns = 0.56 * (1 - t * 0.62);
            habGrass.normalScale.set(ns, ns);
            habGrass.needsUpdate = true;
          },
          onRoughLoad: (tex) => {
            if (this.landmarksDisposed) return;
            habGrass.roughnessMap = tex;
            habGrass.roughness = 1.0;
            habGrass.envMapIntensity = 0.26;
            habGrass.needsUpdate = true;
          },
        }),
      );
    }

    // 4. Shared Montreal dressed greystone & limestone masonry across Canal walls, Churches, Marché Bonsecours & Oratory
    if (this.stonePbrTargets.length > 0) {
      this.disposables.push(
        loadPbrMaps('stone', {
          repeatX: 1,
          repeatY: 1,
          onDiffLoad: (tex) => {
            if (this.landmarksDisposed || !tex.image) return;
            const stoneTex = createCalibratedPbrDiffTexture(tex.image as CanvasImageSource, {
              repeatX: 1,
              repeatY: 1,
              targetMean: 0.85,
              contrast: 0.95,
              chromaKeep: 0.30,
            });
            const finalTex = stoneTex ?? tex;
            if (stoneTex) this.disposables.push(stoneTex);
            for (const target of this.stonePbrTargets) {
              target.mat.map = finalTex;
              target.mat.needsUpdate = true;
            }
          },
          onNorLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const target of this.stonePbrTargets) {
              target.mat.normalMap = tex;
              target.mat.normalScale.set(target.normalScale, target.normalScale);
              target.mat.needsUpdate = true;
            }
          },
          onRoughLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const target of this.stonePbrTargets) {
              target.mat.roughnessMap = tex;
              target.mat.roughness = 1.0;
              target.mat.envMapIntensity = 0.38;
              target.mat.needsUpdate = true;
            }
          },
        }),
      );
    }

    // 4. Shared church slate roofs (normal + roughness only, preserving crisp dark slate tint)
    if (this.slatePbrTargets.length > 0) {
      this.disposables.push(
        loadPbrMaps('roof_slate', {
          loadDiff: false,
          repeatX: 1,
          repeatY: 1,
          onNorLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const mat of this.slatePbrTargets) {
              mat.normalMap = tex;
              mat.normalScale.set(0.45, 0.45);
              mat.needsUpdate = true;
            }
          },
          onRoughLoad: (tex) => {
            if (this.landmarksDisposed) return;
            for (const mat of this.slatePbrTargets) {
              mat.roughnessMap = tex;
              mat.roughness = 0.95;
              mat.envMapIntensity = 0.42;
              mat.needsUpdate = true;
            }
          },
        }),
      );
    }
  }

  /**
   * Register a fine close-range sub-prop group to be culled beyond `maxDistM` (default 900 m)
   * while preserving skyline icons, church spires, Cross & silhouette structures at all distances.
   */
  private registerFineDetail(obj: THREE.Object3D, wx: number, wz: number, maxDistM = 900): void {
    this.fineDetailGroups.push({
      obj,
      x: wx,
      z: wz,
      maxDistSq: maxDistM * maxDistM,
    });
  }

  /**
   * Apply the shared procedural standing-seam mottled verdigris copper PBR maps to a copper material.
   */
  private applyCopperPbr(mat: THREE.MeshStandardMaterial, normalScale = 0.72): void {
    if (!this.copperPbr) return;
    mat.map = this.copperPbr.map;
    mat.normalMap = this.copperPbr.normalMap;
    mat.normalScale.set(normalScale, normalScale);
    mat.roughnessMap = this.copperPbr.roughnessMap;
    mat.roughness = 0.96;
    mat.envMapIntensity = 1.15;
  }

  /**
   * 1. Mount Royal Cross at the real summit (45.5089, -73.5878 -> -1544.8, -433.4, 209.25 m)
   * Open-lattice galvanized steel truss (4 corner chords + X-bracing) on a grounded concrete pad,
   * with twilight-gated LEDs (crisp architectural steel in daylight, glowing warmly at dusk/night!).
   */
  private buildMountRoyalCross(): void {
    const cx = -1544.8;
    const cz = -433.4;
    const cy = this.terrain.getHeight(cx, cz);

    const grp = new THREE.Group();
    grp.name = 'mount-royal-cross';
    grp.position.set(cx, cy, cz);
    grp.rotation.y = 1.04;

    // Grounded stepped concrete foundation pad extending -3.6 m into summit rock so zero float
    const padParts: THREE.BufferGeometry[] = [];
    const padFoot = new THREE.BoxGeometry(6.8, 5.2, 6.8);
    padFoot.translate(0, -1.0, 0); // Spans y = -3.6..+1.6 m
    padParts.push(padFoot);
    const padPlinth = new THREE.BoxGeometry(4.6, 0.9, 4.6);
    padPlinth.translate(0, 1.85, 0); // Spans y = +1.4..+2.3 m
    padParts.push(padPlinth);
    const padGeo = assignBoxUVs(mergeGeometries(padParts), 3.0);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xbab6ae,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.stonePbrTargets.push({ mat: padMat, normalScale: 0.35 });
    const padMesh = new THREE.Mesh(padGeo, padMat);
    padMesh.receiveShadow = true;
    grp.add(padMesh);

    // Open-lattice galvanized steel truss superstructure (mast y = 2.0..38.0 m, arm x = -7.8..+7.8 m at y = 27.6..30.2 m)
    const steelParts: THREE.BufferGeometry[] = [];
    const ledParts: THREE.BufferGeometry[] = [];

    const hw = 1.32; // Half-width of square mast truss (2.64 m × 2.64 m)
    const y0 = 2.0;
    const yTop = 38.0;
    const mastBays = 12;
    const bayH = (yTop - y0) / mastBays; // 3.0 m per bay

    // 4 continuous vertical corner angle chords + flared base anchor gussets
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        steelParts.push(
          makeBeam(
            new THREE.Vector3(sx * hw, y0, sz * hw),
            new THREE.Vector3(sx * hw, yTop, sz * hw),
            0.24,
            0.24,
          ),
        );
        // Anchored base gusset knee bracing onto concrete plinth
        steelParts.push(
          makeBeam(
            new THREE.Vector3(sx * (hw + 0.65), y0 + 0.1, sz * (hw + 0.65)),
            new THREE.Vector3(sx * hw, y0 + 2.4, sz * hw),
            0.18,
            0.18,
          ),
        );
      }
    }

    // Mast horizontal tie rings + full X-bracing diagonals on all 4 faces
    const corners = [
      [-hw, -hw],
      [hw, -hw],
      [hw, hw],
      [-hw, hw],
    ] as const;

    for (let b = 0; b <= mastBays; b++) {
      const y = y0 + b * bayH;
      for (let f = 0; f < 4; f++) {
        const [xA, zA] = corners[f];
        const [xB, zB] = corners[(f + 1) % 4];
        steelParts.push(
          makeBeam(new THREE.Vector3(xA, y, zA), new THREE.Vector3(xB, y, zB), 0.16, 0.16),
        );
      }
      if (b < mastBays) {
        const yNext = y0 + (b + 1) * bayH;
        for (let f = 0; f < 4; f++) {
          const [xA, zA] = corners[f];
          const [xB, zB] = corners[(f + 1) % 4];
          steelParts.push(
            makeBeam(new THREE.Vector3(xA, y, zA), new THREE.Vector3(xB, yNext, zB), 0.12, 0.12),
            makeBeam(new THREE.Vector3(xB, y, zB), new THREE.Vector3(xA, yNext, zA), 0.12, 0.12),
          );
        }
      }
    }

    // Horizontal cross-arm open lattice (x = -7.8..+7.8 m, y = 27.6..30.2 m, z = -1.32..+1.32 m)
    const armHalfSpan = 7.8;
    const armY0 = 27.6;
    const armY1 = 30.2;
    const armStations = [-armHalfSpan, -5.6, -3.45, -hw, hw, 3.45, 5.6, armHalfSpan];

    // 4 continuous horizontal arm corner chords
    for (const sy of [armY0, armY1]) {
      for (const sz of [-hw, hw]) {
        steelParts.push(
          makeBeam(
            new THREE.Vector3(-armHalfSpan, sy, sz),
            new THREE.Vector3(armHalfSpan, sy, sz),
            0.22,
            0.22,
          ),
        );
      }
    }

    // Arm vertical frames & full X-bracing on front, back, top & bottom faces
    for (let i = 0; i < armStations.length; i++) {
      const x = armStations[i];
      steelParts.push(
        makeBeam(new THREE.Vector3(x, armY0, -hw), new THREE.Vector3(x, armY1, -hw), 0.15, 0.15),
        makeBeam(new THREE.Vector3(x, armY0, hw), new THREE.Vector3(x, armY1, hw), 0.15, 0.15),
        makeBeam(new THREE.Vector3(x, armY0, -hw), new THREE.Vector3(x, armY0, hw), 0.15, 0.15),
        makeBeam(new THREE.Vector3(x, armY1, -hw), new THREE.Vector3(x, armY1, hw), 0.15, 0.15),
      );
      if (i < armStations.length - 1 && i !== 3) {
        const xN = armStations[i + 1];
        for (const sz of [-hw, hw]) {
          steelParts.push(
            makeBeam(new THREE.Vector3(x, armY0, sz), new THREE.Vector3(xN, armY1, sz), 0.11, 0.11),
            makeBeam(new THREE.Vector3(x, armY1, sz), new THREE.Vector3(xN, armY0, sz), 0.11, 0.11),
          );
        }
        for (const sy of [armY0, armY1]) {
          steelParts.push(
            makeBeam(new THREE.Vector3(x, sy, -hw), new THREE.Vector3(xN, sy, hw), 0.11, 0.11),
            makeBeam(new THREE.Vector3(x, sy, hw), new THREE.Vector3(xN, sy, -hw), 0.11, 0.11),
          );
        }
      }
    }

    // Twilight-gated LED luminaire bars mounted along all 4 lattice faces so Cross glows warmly from every angle at night!
    for (const sz of [-1, 1]) {
      const zLed = sz * (hw + 0.16);
      for (const sx of [-0.72, 0.72]) {
        const mastStrip = new THREE.BoxGeometry(0.22, yTop - y0 - 1.0, 0.18);
        mastStrip.translate(sx, (y0 + yTop) * 0.5 + 0.4, zLed);
        ledParts.push(mastStrip);
      }
      for (const sy of [armY0 + 0.48, armY1 - 0.48]) {
        const armStrip = new THREE.BoxGeometry(armHalfSpan * 2 - 0.4, 0.22, 0.18);
        armStrip.translate(0, sy, zLed);
        ledParts.push(armStrip);
      }
      // Discrete perimeter LED lamp nodes along mast & cross-arm edges
      for (let y = y0 + 2.2; y <= yTop - 0.4; y += 2.2) {
        const bulb = new THREE.BoxGeometry(0.32, 0.32, 0.26);
        bulb.translate(0, y, zLed);
        ledParts.push(bulb);
      }
      for (let x = -armHalfSpan + 0.5; x <= armHalfSpan - 0.4; x += 2.0) {
        if (Math.abs(x) < 1.1) continue;
        const bulb = new THREE.BoxGeometry(0.32, 0.32, 0.26);
        bulb.translate(x, (armY0 + armY1) * 0.5, zLed);
        ledParts.push(bulb);
      }
    }
    for (const sx of [-1, 1]) {
      const xLed = sx * (hw + 0.16);
      const sideStrip = new THREE.BoxGeometry(0.16, yTop - y0 - 1.2, 0.22);
      sideStrip.translate(xLed, (y0 + yTop) * 0.5 + 0.4, 0);
      ledParts.push(sideStrip);
    }

    const steelGeo = mergeGeometries(steelParts);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xcbd2da,
      roughness: 0.42,
      metalness: 0.74,
      envMapIntensity: 1.15,
    });
    const steelMesh = new THREE.Mesh(steelGeo, steelMat);
    steelMesh.castShadow = true;
    grp.add(steelMesh);

    const ledGeo = mergeGeometries(ledParts);
    grp.add(new THREE.Mesh(ledGeo, this.crossMat));

    // Warm beacon halo sprite gated strictly to twilight/night (hidden in crisp daylight!)
    if (typeof document !== 'undefined') {
      const haloCanvas = document.createElement('canvas');
      haloCanvas.width = 64;
      haloCanvas.height = 64;
      const hctx = haloCanvas.getContext('2d')!;
      const grad = hctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255, 248, 220, 0.85)');
      grad.addColorStop(0.45, 'rgba(255, 238, 185, 0.28)');
      grad.addColorStop(1, 'rgba(255, 238, 185, 0)');
      hctx.fillStyle = grad;
      hctx.fillRect(0, 0, 64, 64);
      const haloTex = new THREE.CanvasTexture(haloCanvas);
      const haloMat = new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(0, 29, 0);
      halo.scale.set(42, 42, 1);
      halo.visible = false;
      this.crossHaloMat = haloMat;
      this.crossHaloSprite = halo;
      grp.add(halo);
      this.disposables.push(haloTex, haloMat);
    }

    this.disposables.push(padGeo, padMat, steelGeo, steelMat, ledGeo);
    this.root.add(grp);
  }

  /**
   * 1b. Grand Beaux-Arts Chalet du Mont-Royal & Belvédère Kondiaronk overlook plaza
   * Unified level limestone esplanade (+40 m back to join Chalet loggia steps!), open classical
   * stone balusters + molded coping rails, ashlar flagstone PBR paving, and merged static geometry (65 -> 8 dc).
   */
  private buildMountRoyalChaletAndBelvedere(): void {
    const chaletX = -1540.9;
    const chaletZ = 150.0;
    const chaletY = this.terrain.getHeight(chaletX, chaletZ);

    const lookX = -1458.9;
    const lookZ = 188.9;
    const lookY = this.terrain.getHeight(lookX, lookZ);
    const chaletDist = Math.hypot(lookX - chaletX, lookZ - chaletZ); // ~90.76 m
    const viewYaw = Math.atan2(lookX - chaletX, lookZ - chaletZ); // ~1.128 rad facing SE

    // Keep Kondiaronk Belvedere terrace level with the Chalet esplanade (0.85 m below Chalet floor = 4 grand steps!)
    const terraceY = Math.max(lookY, chaletY - 0.85);
    const chaletOffY = chaletY - terraceY;
    const chaletOffZ = -chaletDist;

    // Dressed Montreal limestone & arched Beaux-Arts mullion window texture
    let facadeTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 192;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#d3cbbd';
        ctx.fillRect(0, 0, 512, 192);
        // Subtle ashlar stone joints
        ctx.strokeStyle = 'rgba(110, 102, 88, 0.25)';
        ctx.lineWidth = 1.5;
        for (let y = 0; y < 192; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(512, y);
          ctx.stroke();
        }
        // Horizontal stone stringcourse
        ctx.fillStyle = '#bdb4a4';
        ctx.fillRect(0, 32, 512, 8);
        ctx.fillRect(0, 152, 512, 10);
        // 7 arched French Beaux-Arts windows
        for (let i = 0; i < 7; i++) {
          const wx = 36 + i * 73;
          ctx.fillStyle = '#25313d';
          ctx.beginPath();
          ctx.arc(wx, 78, 20, Math.PI, 0);
          ctx.lineTo(wx + 20, 146);
          ctx.lineTo(wx - 20, 146);
          ctx.closePath();
          ctx.fill();
          // Warm interior reflection tint
          ctx.fillStyle = 'rgba(255, 224, 165, 0.28)';
          ctx.fillRect(wx - 16, 78, 32, 64);
          // White French mullions
          ctx.strokeStyle = '#ebe5d8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(wx, 58);
          ctx.lineTo(wx, 146);
          ctx.moveTo(wx - 20, 96);
          ctx.lineTo(wx + 20, 96);
          ctx.moveTo(wx - 20, 120);
          ctx.lineTo(wx + 20, 120);
          ctx.stroke();
        }
        facadeTex = new THREE.CanvasTexture(c);
        facadeTex.colorSpace = THREE.SRGBColorSpace;
        facadeTex.anisotropy = 4;
      }
    }

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd3cbbd, roughness: 0.85, metalness: 0.04 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xbdb4a4, roughness: 0.82, metalness: 0.04 });
    this.stonePbrTargets.push(
      { mat: stoneMat, normalScale: 0.48 },
      { mat: trimMat, normalScale: 0.42 },
    );

    const wallMat = new THREE.MeshStandardMaterial({
      ...(facadeTex ? { map: facadeTex } : {}),
      color: facadeTex ? 0xffffff : 0xd3cbbd,
      roughness: 0.8,
    });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a434c, roughness: 0.72, metalness: 0.16 });
    this.slatePbrTargets.push(slateRoofMat);

    const copperMat = new THREE.MeshStandardMaterial({ color: 0x4b7f6d, roughness: 0.48, metalness: 0.38 });
    this.applyCopperPbr(copperMat, 0.65);

    const paverPbr = createLimestonePaverPbrMaps();
    const plazaPaverMat = new THREE.MeshStandardMaterial({
      ...(paverPbr
        ? {
            map: paverPbr.map,
            normalMap: paverPbr.normalMap,
            normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: paverPbr.roughnessMap,
          }
        : {}),
      color: paverPbr ? 0xffffff : 0xcbc3b4,
      roughness: paverPbr ? 0.96 : 0.84,
      metalness: 0.03,
    });

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffd27a,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    this.twilightGlowMats.push({ mat: lampMat, base: 0.2, boost: 1.9 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x242a30, roughness: 0.5, metalness: 0.72 });

    // Unified parent group anchored at Belvédère Kondiaronk facing SE toward Place Ville Marie
    const grp = new THREE.Group();
    grp.name = 'belvedere-kondiaronk';
    grp.position.set(lookX, terraceY, lookZ);
    grp.rotation.y = viewYaw;

    const stoneParts: THREE.BufferGeometry[] = [];
    const trimParts: THREE.BufferGeometry[] = [];
    const plazaParts: THREE.BufferGeometry[] = [];
    const ironParts: THREE.BufferGeometry[] = [];
    const lampParts: THREE.BufferGeometry[] = [];

    // --- A. Chalet du Mont-Royal (placed at z = chaletOffZ, y = chaletOffY inside unified group) ---
    // Deep grounded plinth skirt so Chalet never floats on Mount Royal slopes
    const plinthGeo = new THREE.BoxGeometry(50, 14, 22);
    plinthGeo.translate(0, chaletOffY - 6.2, chaletOffZ);
    trimParts.push(plinthGeo);

    // Beaux-Arts arched-window main hall (kept separate to preserve its 7-window facade CanvasTexture)
    const bodyGeo = new THREE.BoxGeometry(44, 11.2, 16);
    bodyGeo.translate(0, chaletOffY + 5.6, chaletOffZ);
    const bodyMesh = new THREE.Mesh(bodyGeo, wallMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    grp.add(bodyMesh);

    // Twin projecting Beaux-Arts end pavilions
    for (const sx of [-19.2, 19.2]) {
      const wing = new THREE.BoxGeometry(9.5, 12.2, 18.4);
      wing.translate(sx, chaletOffY + 6.1, chaletOffZ + 0.2);
      stoneParts.push(wing);
    }

    // Entablature cornice + colonnaded grand loggia piers with classical bases & capitals
    const cornice = new THREE.BoxGeometry(48.5, 1.4, 19.6);
    cornice.translate(0, chaletOffY + 11.6, chaletOffZ + 0.2);
    trimParts.push(cornice);

    for (const cx of [-12, -6, 0, 6, 12]) {
      const cz = chaletOffZ + 8.8;
      const colBase = new THREE.BoxGeometry(1.35, 0.55, 1.35);
      colBase.translate(cx, chaletOffY + 0.28, cz);
      const col = new THREE.CylinderGeometry(0.45, 0.52, 7.6, 10);
      col.translate(cx, chaletOffY + 4.35, cz);
      const colCap = new THREE.CylinderGeometry(0.72, 0.48, 0.65, 10);
      colCap.translate(cx, chaletOffY + 8.35, cz);
      const colAbacus = new THREE.BoxGeometry(1.42, 0.28, 1.42);
      colAbacus.translate(cx, chaletOffY + 8.75, cz);
      trimParts.push(colBase, col, colCap, colAbacus);
    }

    const loggiaRoof = new THREE.BoxGeometry(28.5, 1.1, 3.6);
    loggiaRoof.translate(0, chaletOffY + 9.25, chaletOffZ + 8.4);
    trimParts.push(loggiaRoof);

    // Grand wide Beaux-Arts limestone loggia entrance steps descending seamlessly onto the extended esplanade!
    const stepCount = 4;
    for (let s = 0; s < stepCount; s++) {
      const t = (s + 1) / stepCount;
      const stepH = Math.max(0.22, chaletOffY * (1 - s / stepCount) + 0.25);
      const stepW = 29.0 + s * 1.4;
      const step = new THREE.BoxGeometry(stepW, stepH, 1.15);
      step.translate(0, stepH * 0.5, chaletOffZ + 9.4 + t * 3.6);
      trimParts.push(step);
    }

    // Authentic Beaux-Arts hipped slate roof (wide horizontal ridge matching Chalet proportions, zero floating bar!)
    const roofGeo = new THREE.BufferGeometry();
    {
      const bx = 24.4;
      const bz = 9.8;
      const rx = 13.5;
      const rz = 0.65;
      const yB = chaletOffY + 12.1;
      const yT = chaletOffY + 19.2;
      const cz = chaletOffZ + 0.2;
      // 4 hipped roof planes + top ridge cap (all outward CCW normals)
      const bNW = [-bx, yB, cz - bz];
      const bNE = [bx, yB, cz - bz];
      const bSE = [bx, yB, cz + bz];
      const bSW = [-bx, yB, cz + bz];
      const tNW = [-rx, yT, cz - rz];
      const tNE = [rx, yT, cz - rz];
      const tSE = [rx, yT, cz + rz];
      const tSW = [-rx, yT, cz + rz];
      const verts = new Float32Array([
        // South slope (+Z facing Belvedere)
        ...bSW, ...bSE, ...tSE, ...bSW, ...tSE, ...tSW,
        // North slope (-Z)
        ...bNE, ...bNW, ...tNW, ...bNE, ...tNW, ...tNE,
        // West hip (-X)
        ...bNW, ...bSW, ...tSW, ...bNW, ...tSW, ...tNW,
        // East hip (+X)
        ...bSE, ...bNE, ...tNE, ...bSE, ...tNE, ...tSE,
        // Top flat ridge deck
        ...tSW, ...tSE, ...tNE, ...tSW, ...tNE, ...tNW,
      ]);
      roofGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      roofGeo.computeVertexNormals();
      assignBoxUVs(roofGeo, 5.0);
    }
    const roofMesh = new THREE.Mesh(roofGeo, slateRoofMat);
    roofMesh.castShadow = true;
    grp.add(roofMesh);

    const ridgeGeo = new THREE.BoxGeometry(27.2, 0.72, 1.35);
    ridgeGeo.translate(0, chaletOffY + 19.35, chaletOffZ + 0.2);
    assignBoxUVs(ridgeGeo, 3.5);
    grp.add(new THREE.Mesh(ridgeGeo, copperMat));

    for (const cx of [-18.5, 18.5]) {
      const chim = new THREE.BoxGeometry(1.8, 4.6, 1.8);
      chim.translate(cx, chaletOffY + 15.8, chaletOffZ - 1.5);
      stoneParts.push(chim);
    }

    // --- B. Belvédère Kondiaronk semicircular overlook + extended 82 m paved esplanade (+40 m back!) ---
    const deckRadius = 32;
    const esplanadeLen = 82.0; // Extends 40 m further back than old 42 m apron -> joins Chalet loggia steps cleanly!
    const esplanadeHalfW = 27.0;

    // Deep battered dressed-limestone semicircular cliff retaining wall grounded cleanly into mountainside
    const deckWall = new THREE.CylinderGeometry(
      deckRadius,
      deckRadius + 2.4,
      38,
      28,
      1,
      false,
      -Math.PI * 0.5,
      Math.PI,
    );
    deckWall.translate(0, -18.8, 0);
    stoneParts.push(deckWall);

    // Dressed-limestone retaining foundation underneath the entire extended 82 m esplanade
    const esplanadeSub = new THREE.BoxGeometry(esplanadeHalfW * 2, 28, esplanadeLen);
    esplanadeSub.translate(0, -13.9, -esplanadeLen * 0.5);
    stoneParts.push(esplanadeSub);

    // Side transition flare walls bridging esplanade (±27 m) cleanly into semicircle (±32 m)
    for (const side of [-1, 1]) {
      const flareSub = new THREE.BoxGeometry(5.5, 28, 8.0);
      flareSub.translate(side * (esplanadeHalfW + 2.5), -13.9, -3.5);
      stoneParts.push(flareSub);
    }

    // Semicircular limestone flagstone plaza floor (z >= 0) + extended 82 m flagstone esplanade (z <= 0)
    const plazaFloor = new THREE.CylinderGeometry(
      deckRadius + 0.3,
      deckRadius + 0.3,
      0.45,
      28,
      1,
      false,
      -Math.PI * 0.5,
      Math.PI,
    );
    plazaFloor.translate(0, 0.22, 0);
    plazaParts.push(plazaFloor);

    const esplanadeFloor = new THREE.BoxGeometry(esplanadeHalfW * 2 + 0.6, 0.45, esplanadeLen);
    esplanadeFloor.translate(0, 0.22, -esplanadeLen * 0.5);
    plazaParts.push(esplanadeFloor);

    for (const side of [-1, 1]) {
      const flareFloor = new THREE.BoxGeometry(5.6, 0.45, 7.2);
      flareFloor.translate(side * (esplanadeHalfW + 2.4), 0.22, -3.6);
      plazaParts.push(flareFloor);
    }

    // Helper: append one open classical stone balustrade bay (plinth rail + sculpted turned balusters + molded coping rail)
    // Lowered cleanly to authentic waist height (~1.05 m above plaza floor top y=0.445 -> top coping at y=1.495 m!)
    const addClassicalBalustradeBay = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      balusterCount: number,
    ): void => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 1.0) return;
      const yaw = Math.atan2(dx, dz);
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;

      // Molded bottom plinth rail
      const botRail = new THREE.BoxGeometry(0.68, 0.22, len);
      botRail.rotateY(yaw);
      botRail.translate(mx, 0.55, mz);
      trimParts.push(botRail);

      // Sculpted open classical stone balusters (square foot + vase-turned belly + slim neck)
      for (let k = 1; k <= balusterCount; k++) {
        const u = k / (balusterCount + 1);
        const bx = x0 + dx * u;
        const bz = z0 + dz * u;

        const bFoot = new THREE.BoxGeometry(0.26, 0.12, 0.26);
        bFoot.rotateY(yaw);
        bFoot.translate(bx, 0.72, bz);
        const bBelly = new THREE.CylinderGeometry(0.11, 0.14, 0.28, 6);
        bBelly.translate(bx, 0.92, bz);
        const bNeck = new THREE.CylinderGeometry(0.13, 0.09, 0.22, 6);
        bNeck.translate(bx, 1.17, bz);
        trimParts.push(bFoot, bBelly, bNeck);
      }

      // Molded overhanging top coping rail (sub-fillet + wide chamfered cap -> total ~1.05 m waist height!)
      const subCoping = new THREE.BoxGeometry(0.76, 0.1, len + 0.08);
      subCoping.rotateY(yaw);
      subCoping.translate(mx, 1.32, mz);
      trimParts.push(subCoping);

      const topCoping = new THREE.BoxGeometry(0.98, 0.16, len + 0.14);
      topCoping.rotateY(yaw);
      topCoping.translate(mx, 1.43, mz);
      stoneParts.push(topCoping);
    };

    // Helper: append one sculpted Beaux-Arts stone balustrade pier (molded base + dressed shaft + cornice cap)
    const addStonePier = (px: number, pz: number, rotY: number): void => {
      const pBase = new THREE.BoxGeometry(1.62, 0.34, 1.62);
      pBase.rotateY(rotY);
      pBase.translate(px, 0.60, pz);
      const pShaft = new THREE.BoxGeometry(1.36, 1.04, 1.36);
      pShaft.rotateY(rotY);
      pShaft.translate(px, 1.28, pz);
      const pCap = new THREE.BoxGeometry(1.68, 0.24, 1.68);
      pCap.rotateY(rotY);
      pCap.translate(px, 1.88, pz);
      trimParts.push(pBase);
      stoneParts.push(pShaft, pCap);
    };

    // Helper: append a Mount Royal heritage cast-iron lamp standard atop a pier
    const addHeritageLamp = (px: number, pz: number): void => {
      const base = new THREE.CylinderGeometry(0.16, 0.24, 0.7, 8);
      base.translate(px, 2.34, pz);
      const pole = new THREE.CylinderGeometry(0.10, 0.14, 3.3, 8);
      pole.translate(px, 4.25, pz);
      const collar = new THREE.CylinderGeometry(0.24, 0.14, 0.24, 8);
      collar.translate(px, 5.88, pz);
      ironParts.push(base, pole, collar);

      const globe = new THREE.SphereGeometry(0.32, 8, 8);
      globe.translate(px, 6.24, pz);
      lampParts.push(globe);
    };

    // Helper: convert Belvedere local (lx, lz) to world XZ
    const belCos = Math.cos(viewYaw);
    const belSin = Math.sin(viewYaw);
    const belToWorld = (lx: number, lz: number): [number, number] => [
      lookX + lx * belCos + lz * belSin,
      lookZ - lx * belSin + lz * belCos,
    ];

    // Solid collider for Chalet du Mont-Royal main hall (leaving loggia steps & esplanade freely rideable!)
    {
      const [chWx, chWz] = belToWorld(0, chaletOffZ);
      this.addOrientedCollider(chWx, chWz, 25.0, 9.6, viewYaw);
    }

    // Semicircular Kondiaronk Belvedere open classical balustrade arc (12 bays, 13 stone piers, 5 heritage lamps)
    const segCount = 12;
    const arcR = deckRadius - 0.85;
    const arcPts: Array<{ x: number; z: number; a: number }> = [];
    for (let i = 0; i <= segCount; i++) {
      const a = -Math.PI * 0.48 + (i / segCount) * Math.PI * 0.96;
      const px = Math.sin(a) * arcR;
      const pz = Math.cos(a) * arcR;
      arcPts.push({ x: px, z: pz, a });
      addStonePier(px, pz, a);
      if (i % 3 === 0) addHeritageLamp(px, pz);
    }
    for (let i = 0; i < segCount; i++) {
      const p0 = arcPts[i];
      const p1 = arcPts[i + 1];
      addClassicalBalustradeBay(p0.x, p0.z, p1.x, p1.z, 7);
      const [wmx, wmz] = belToWorld((p0.x + p1.x) * 0.5, (p0.z + p1.z) * 0.5);
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const segYaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      this.addOrientedCollider(wmx, wmz, 0.58, segLen * 0.52, viewYaw + segYaw);
    }

    // Flanking side open classical balustrades lining both edges of the extended 82 m esplanade back to Chalet
    // NOTE: Leaves a generous 16 m wide welcoming grand entrance opening on side = +1 (lx = +26.15, lz in [-42.0, -26.0])
    // aligned cleanly with MontrealWorldEngine.sampleKondiaronkDeckY's NW access ramp (lx in (27.3, 47.3], lz in [-44, -24])!
    const sideBays = 9;
    const sideZStart = -6.0;
    const sideZEnd = -74.0;
    const openZMin = -42.5;
    const openZMax = -25.5;
    for (const side of [-1, 1]) {
      const sx = side * (esplanadeHalfW - 0.85);
      const arcCorner = side < 0 ? arcPts[0] : arcPts[arcPts.length - 1];
      addClassicalBalustradeBay(arcCorner.x, arcCorner.z, sx, sideZStart, 6);
      {
        const [wmx, wmz] = belToWorld((arcCorner.x + sx) * 0.5, (arcCorner.z + sideZStart) * 0.5);
        const segLen = Math.hypot(sx - arcCorner.x, sideZStart - arcCorner.z);
        const segYaw = Math.atan2(sx - arcCorner.x, sideZStart - arcCorner.z);
        this.addOrientedCollider(wmx, wmz, 0.58, segLen * 0.52, viewYaw + segYaw);
      }
      for (let i = 0; i <= sideBays; i++) {
        const z = sideZStart + (i / sideBays) * (sideZEnd - sideZStart);
        const inOpening = side === 1 && z > openZMin && z < openZMax;
        if (!inOpening) {
          addStonePier(sx, z, 0);
          if (i % 3 === 0 && i > 0) addHeritageLamp(sx, z);
        }
        if (i < sideBays) {
          const zNext = sideZStart + ((i + 1) / sideBays) * (sideZEnd - sideZStart);
          const midZ = (z + zNext) * 0.5;
          if (side === 1 && midZ > openZMin && midZ < openZMax) continue;
          addClassicalBalustradeBay(sx, z, sx, zNext, 7);
          const [wmx, wmz] = belToWorld(sx, midZ);
          this.addOrientedCollider(wmx, wmz, 0.58, Math.abs(zNext - z) * 0.5, viewYaw);
        }
      }
    }

    // Grand entrance flanking Beaux-Arts stone piers + rideable solid granite ramp (side = +1, lx = [27.0..47.0], lz = [-42.0..-26.0])
    const rampZCenter = -34.0;
    const rampHalfW = 7.6;
    const rampStartLx = 27.0;
    const rampEndLx = 47.0;
    const rampLen = rampEndLx - rampStartLx;
    const [endWx, endWz] = belToWorld(rampEndLx, rampZCenter);
    const rampEndRelY = Math.min(-0.15, this.terrain.getHeight(endWx, endWz) - terraceY + 0.08);
    const rampTopRelY = 0.44;
    // Sample lowest hillside elevation along both ramp flanks so retaining cheek walls anchor deeply into terrain!
    let rampMinRelY = Math.min(rampEndRelY, -2.0);
    for (const czOff of [-rampHalfW - 0.55, 0, rampHalfW + 0.55]) {
      for (let i = 0; i <= 5; i++) {
        const lx = rampStartLx + (i / 5) * rampLen;
        const [swx, swz] = belToWorld(lx, rampZCenter + czOff);
        rampMinRelY = Math.min(rampMinRelY, this.terrain.getHeight(swx, swz) - terraceY);
      }
    }
    const foundationBotY = rampMinRelY - 2.5;
    // Continuous smooth cubic-sloped granite ramp deck extruded along Z (zero stair-stepped side seams!)
    {
      const rampShape = new THREE.Shape();
      rampShape.moveTo(rampStartLx - 0.2, foundationBotY);
      rampShape.lineTo(rampStartLx - 0.2, rampTopRelY);
      const segs = 16;
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const cubic = t * t * (3 - 2 * t);
        rampShape.lineTo(rampStartLx + t * rampLen, rampTopRelY + (rampEndRelY - rampTopRelY) * cubic);
      }
      rampShape.lineTo(rampEndLx, foundationBotY);
      rampShape.closePath();
      const rampGeo = new THREE.ExtrudeGeometry(rampShape, {
        depth: rampHalfW * 2,
        bevelEnabled: false,
      });
      rampGeo.translate(0, 0, rampZCenter - rampHalfW);
      plazaParts.push(rampGeo);
    }
    // Solid grounded granite retaining cheek walls + coping rails framing both sides of the ramp (zero floating curb!)
    for (const czOff of [-rampHalfW - 0.55, rampHalfW + 0.55]) {
      const pz = rampZCenter + czOff;
      const pBase = new THREE.BoxGeometry(2.1, 0.5, 2.1);
      pBase.translate(rampStartLx - 0.4, 0.65, pz);
      const pShaft = new THREE.BoxGeometry(1.75, 2.1, 1.75);
      pShaft.translate(rampStartLx - 0.4, 1.9, pz);
      const pCap = new THREE.BoxGeometry(2.2, 0.34, 2.2);
      pCap.translate(rampStartLx - 0.4, 3.08, pz);
      trimParts.push(pBase);
      stoneParts.push(pShaft, pCap);
      addHeritageLamp(rampStartLx - 0.4, pz);

      const cheekShape = new THREE.Shape();
      cheekShape.moveTo(rampStartLx, foundationBotY);
      cheekShape.lineTo(rampStartLx, rampTopRelY + 0.92);
      const segs = 16;
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const cubic = t * t * (3 - 2 * t);
        const yDeck = rampTopRelY + (rampEndRelY - rampTopRelY) * cubic;
        cheekShape.lineTo(rampStartLx + t * rampLen, yDeck + 0.92 - t * 0.2);
      }
      cheekShape.lineTo(rampEndLx, foundationBotY);
      cheekShape.closePath();
      const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
        depth: 0.96,
        bevelEnabled: false,
      });
      cheekGeo.translate(0, 0, pz - 0.48);
      stoneParts.push(cheekGeo);

      const [cWx, cWz] = belToWorld((rampStartLx + rampEndLx) * 0.5, pz);
      this.addOrientedCollider(cWx, cWz, rampLen * 0.5, 0.52, viewYaw);
    }

    // Crisp heritage wayfinding sign mounted cleanly on the downhill entrance pier face (clear of lamp post!)
    const belSignTex = createBannerTexture(
      [
        {
          text: 'BELVÉDÈRE KONDIARONK',
          font: '800 34px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
          color: '#fff6dc',
          glow: '#e5c16a',
          y: 48,
        },
        {
          text: 'CHALET DU MONT-ROYAL',
          font: '600 22px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
          color: '#cbd5e1',
          y: 92,
        },
      ],
      {
        width: 512,
        height: 128,
        bgTop: '#1d2d25',
        bgBottom: '#111c17',
        borderColor: '#c9a66b',
      },
    );
    const belSignMat = new THREE.MeshBasicMaterial({ map: belSignTex, side: THREE.DoubleSide });
    const belSignGeo = new THREE.PlaneGeometry(4.0, 1.0);
    const belSignMesh = new THREE.Mesh(belSignGeo, belSignMat);
    belSignMesh.position.set(rampStartLx + 0.95, 1.95, rampZCenter + rampHalfW + 0.55);
    belSignMesh.rotation.y = Math.PI * 0.5;
    grp.add(belSignMesh);
    this.disposables.push(belSignTex, belSignMat, belSignGeo);

    // 2 bronze panoramic viewfinder binoculars + 1 slanted bronze skyline orientation plaque facing Place Ville Marie!
    const bronzeParts: THREE.BufferGeometry[] = [];
    for (const ang of [-0.24, 0.24]) {
      const bx = Math.sin(ang) * (arcR - 1.75);
      const bz = Math.cos(ang) * (arcR - 1.75);
      const basePlate = new THREE.CylinderGeometry(0.28, 0.34, 0.14, 10);
      basePlate.translate(bx, 0.52, bz);
      const post = new THREE.CylinderGeometry(0.085, 0.11, 1.08, 10);
      post.translate(bx, 1.08, bz);
      const yoke = new THREE.BoxGeometry(0.18, 0.2, 0.14);
      yoke.rotateY(ang);
      yoke.translate(bx, 1.66, bz);
      // Twin binocular barrels aimed SE across Downtown Montreal & Place Ville Marie
      for (const sideOff of [-0.08, 0.08]) {
        const barrel = new THREE.CylinderGeometry(0.055, 0.075, 0.44, 8);
        barrel.rotateX(Math.PI * 0.5 + 0.08);
        barrel.translate(sideOff, 0, 0.08);
        barrel.rotateY(ang);
        barrel.translate(bx, 1.74, bz);
        bronzeParts.push(barrel);
      }
      bronzeParts.push(basePlate, post, yoke);
    }
    // Slanted bronze skyline orientation plaque centered at front rail facing Downtown
    {
      const ox = 0;
      const oz = arcR - 2.25;
      const stand = new THREE.BoxGeometry(1.1, 0.88, 0.42);
      stand.translate(ox, 0.88, oz);
      const plaque = new THREE.BoxGeometry(2.15, 0.08, 0.82);
      plaque.rotateX(0.45);
      plaque.translate(ox, 1.36, oz + 0.06);
      bronzeParts.push(stand, plaque);
    }
    const bronzeGeo = mergeGeometries(bronzeParts);
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0x6b5336,
      metalness: 0.78,
      roughness: 0.34,
    });
    const bronzeMesh = new THREE.Mesh(bronzeGeo, bronzeMat);
    bronzeMesh.castShadow = true;
    grp.add(bronzeMesh);
    this.disposables.push(bronzeGeo, bronzeMat);

    // Merge all static Chalet & Belvedere geometries by shared material (total: 8 draw calls!)
    const stoneGeo = assignBoxUVs(mergeGeometries(stoneParts), 5.5);
    const trimGeo = assignBoxUVs(mergeGeometries(trimParts), 5.0);
    const plazaGeo = assignBoxUVs(mergeGeometries(plazaParts), 7.5);
    const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
    stoneMesh.castShadow = true;
    stoneMesh.receiveShadow = true;
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    const plazaMesh = new THREE.Mesh(plazaGeo, plazaPaverMat);
    plazaMesh.receiveShadow = true;
    grp.add(stoneMesh, trimMesh, plazaMesh);

    // Fine close-range heritage cast-iron lampposts + glass globes (2 dc, culled >900 m)
    const lampFineGroup = new THREE.Group();
    const ironGeo = mergeGeometries(ironParts);
    const lampGeo = mergeGeometries(lampParts);
    lampFineGroup.add(new THREE.Mesh(ironGeo, ironMat), new THREE.Mesh(lampGeo, lampMat));
    grp.add(lampFineGroup);
    this.registerFineDetail(lampFineGroup, lookX, lookZ, 900);

    this.root.add(grp);
    this.disposables.push(
      ...(facadeTex ? [facadeTex] : []),
      ...(paverPbr ? [paverPbr.map, paverPbr.normalMap, paverPbr.roughnessMap] : []),
      stoneMat,
      trimMat,
      wallMat,
      slateRoofMat,
      copperMat,
      plazaPaverMat,
      lampMat,
      ironMat,
      bodyGeo,
      roofGeo,
      ridgeGeo,
      stoneGeo,
      trimGeo,
      plazaGeo,
      ironGeo,
      lampGeo,
    );
  }

  /**
   * 2. Place Ville Marie: I.M. Pei's 43-storey 188 m cruciform skyscraper (45.5017, -73.5686)
   * directly underneath the iconic 4-beam rotating rooftop searchlight beacon!
   */
  private buildPlaceVilleMarieBeacon(): void {
    const px = -46.8;
    const pz = 366.7;
    const gy = this.terrain.getHeight(px, pz);
    const towerH = 188;
    const py = gy + towerH + 2;

    // Non-rotating skyscraper group directly on this.root so only the top beacon spins!
    const towerGrp = new THREE.Group();
    towerGrp.name = 'place-ville-marie-tower';
    towerGrp.position.set(px, gy, pz);
    towerGrp.rotation.y = 0.98;

    // Crisp horizontal brushed-aluminum spandrels + dark reflective ribbon glass CanvasTexture
    let facadeTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#dde4ec';
        ctx.fillRect(0, 0, 256, 512);
        const rows = 32;
        const rh = 512 / rows;
        for (let r = 0; r < rows; r++) {
          const y0 = r * rh;
          // Crisp bright aluminum horizontal spandrel band
          ctx.fillStyle = '#e4eaf0';
          ctx.fillRect(0, y0, 256, rh * 0.42);
          ctx.fillStyle = '#b9c4d0';
          ctx.fillRect(0, y0 + rh * 0.40, 256, 1.5);
          // Dark reflective blue-charcoal ribbon glazing
          ctx.fillStyle = '#1e2c3a';
          ctx.fillRect(0, y0 + rh * 0.42, 256, rh * 0.54);
          // Subtle sky reflection gradient & occasional warmly lit office bays
          for (let col = 0; col < 12; col++) {
            const bx = col * (256 / 12);
            const seed = (r * 31 + col * 17) % 19;
            if (seed === 0 || seed === 5) {
              ctx.fillStyle = 'rgba(255, 232, 182, 0.35)';
              ctx.fillRect(bx + 2, y0 + rh * 0.45, 256 / 12 - 4, rh * 0.48);
            } else if (seed % 3 === 0) {
              ctx.fillStyle = 'rgba(130, 175, 215, 0.22)';
              ctx.fillRect(bx + 2, y0 + rh * 0.45, 256 / 12 - 4, rh * 0.48);
            }
            // Crisp narrow vertical aluminum mullion
            ctx.fillStyle = '#ced6df';
            ctx.fillRect(bx, y0 + rh * 0.42, 2.2, rh * 0.54);
          }
        }
        facadeTex = new THREE.CanvasTexture(c);
        facadeTex.colorSpace = THREE.SRGBColorSpace;
        facadeTex.wrapS = THREE.RepeatWrapping;
        facadeTex.wrapT = THREE.RepeatWrapping;
        facadeTex.repeat.set(1, 1.35);
        facadeTex.anisotropy = 4;
      }
    }

    const wingMat = new THREE.MeshStandardMaterial({
      ...(facadeTex ? { map: facadeTex } : {}),
      color: facadeTex ? 0xffffff : 0xdde4ec,
      roughness: 0.28,
      metalness: 0.45,
      envMapIntensity: 1.25,
      fog: false, // Clearly legible beneath the 4 rays from Mount Royal Belvédère!
    });
    const alumMat = new THREE.MeshStandardMaterial({
      color: 0xe8edf3,
      roughness: 0.24,
      metalness: 0.68,
      envMapIntensity: 1.4,
      fog: false,
    });
    const podiumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.84,
      metalness: 0.08,
    });
    const lobbyGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2a3c4f,
      emissive: 0xffd18c,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.4,
    });
    this.twilightGlowMats.push({ mat: lobbyGlassMat, base: 0.16, boost: 1.48 });

    // Solid ground plaza podium (deep skirt to -8 m so it sits solidly on downtown slope)
    const plazaGeo = new THREE.BoxGeometry(68, 16, 68);
    const plaza = new THREE.Mesh(plazaGeo, podiumMat);
    plaza.position.y = -2; // -10 to +6
    plaza.receiveShadow = true;
    towerGrp.add(plaza);

    const lobbyGeo = new THREE.BoxGeometry(58, 7.5, 58);
    const lobby = new THREE.Mesh(lobbyGeo, lobbyGlassMat);
    lobby.position.y = 9.5;
    towerGrp.add(lobby);

    const podiumDeckGeo = new THREE.BoxGeometry(62, 1.8, 62);
    const podiumDeck = new THREE.Mesh(podiumDeckGeo, alumMat);
    podiumDeck.position.y = 13.8;
    towerGrp.add(podiumDeck);

    // 4 symmetrical intersecting aluminum-and-glass cross wings (16 m × 56 m cruciform plan!)
    const mainH = towerH - 12; // 176 m shaft above podium -> 188 m total
    const wingAGeo = new THREE.BoxGeometry(16, mainH, 56);
    const wingBGeo = new THREE.BoxGeometry(56, mainH, 16);
    const wingA = new THREE.Mesh(wingAGeo, wingMat);
    wingA.position.y = mainH * 0.5 + 8;
    wingA.castShadow = true;
    wingA.receiveShadow = true;
    const wingB = new THREE.Mesh(wingBGeo, wingMat);
    wingB.position.y = mainH * 0.5 + 8;
    wingB.castShadow = true;
    wingB.receiveShadow = true;
    towerGrp.add(wingA, wingB);

    // Vertical aluminum structural corner pilasters framing the crisp cruciform silhouette
    const finParts: THREE.BufferGeometry[] = [];
    for (const sx of [-8, 8]) {
      for (const sz of [-28, 28]) {
        const finA = new THREE.BoxGeometry(1.15, mainH + 2, 1.15);
        finA.translate(sx, mainH * 0.5 + 8, sz);
        finParts.push(finA);
        const finB = new THREE.BoxGeometry(1.15, mainH + 2, 1.15);
        finB.translate(sz, mainH * 0.5 + 8, sx);
        finParts.push(finB);
      }
    }
    const finsGeo = mergeGeometries(finParts);
    towerGrp.add(new THREE.Mesh(finsGeo, alumMat));

    // Illuminated penthouse mechanical & Au Sommet observation gallery ring (gy + 180 to gy + 188)
    const obsRingMat = new THREE.MeshStandardMaterial({
      color: 0xeaf4ff,
      emissive: 0xffe4aa,
      emissiveIntensity: 0.42,
      roughness: 0.18,
      fog: false,
    });
    this.twilightGlowMats.push({ mat: obsRingMat, base: 0.26, boost: 1.88 });

    const obsBaseGeo = new THREE.CylinderGeometry(16.5, 16.5, 4.2, 24);
    const obsBase = new THREE.Mesh(obsBaseGeo, obsRingMat);
    obsBase.position.y = towerH - 3.6;
    const obsCapGeo = new THREE.CylinderGeometry(17.2, 17.2, 2.2, 24);
    const obsCap = new THREE.Mesh(obsCapGeo, alumMat);
    obsCap.position.y = towerH - 0.5;
    // Illuminated crown frieze ring wrapping top of cruciform wings (gy + 182.8 m)
    const crownFriezeParts: THREE.BufferGeometry[] = [];
    const frA = new THREE.BoxGeometry(16.35, 1.35, 56.35);
    frA.translate(0, towerH - 5.8, 0);
    const frB = new THREE.BoxGeometry(56.35, 1.35, 16.35);
    frB.translate(0, towerH - 5.8, 0);
    crownFriezeParts.push(frA, frB);
    const crownFriezeGeo = mergeGeometries(crownFriezeParts);
    const crownFrieze = new THREE.Mesh(crownFriezeGeo, obsRingMat);
    const mechCrownGeo = new THREE.BoxGeometry(18, 3.6, 18);
    const mechCrown = new THREE.Mesh(mechCrownGeo, alumMat);
    mechCrown.position.y = towerH + 1.0;
    towerGrp.add(obsBase, obsCap, crownFrieze, mechCrown);
    this.addOrientedCollider(px, pz, 28.5, 8.5, 0.98);
    this.addOrientedCollider(px, pz, 8.5, 28.5, 0.98);

    this.root.add(towerGrp);

    // Rotating 4-ray rooftop searchlight beacon hub seated cleanly on top of Place Ville Marie!
    this.pvmBeaconGroup.position.set(px, py, pz);

    const hubGeo = new THREE.CylinderGeometry(3.2, 3.6, 4.5, 12);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf8fbff,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      fog: false,
    });
    this.pvmHubMat = hubMat;
    this.pvmBeaconGroup.add(new THREE.Mesh(hubGeo, hubMat));

    // 4 sweeping volumetric cones radiating horizontally at 90 deg intervals with baked upward pitch
    const coneGeo = new THREE.ConeGeometry(18, 420, 12, 1, true);
    coneGeo.translate(0, -210, 0);
    coneGeo.rotateX(Math.PI / 2 + 0.04);

    this.pvmBeamHolder.visible = false; // Hidden in daylight; enabled only when twilightFactor > 0.35
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(coneGeo, this.pvmBeamMat);
      beam.rotation.y = (i * Math.PI) / 2;
      this.pvmBeamHolder.add(beam);
    }
    this.pvmBeaconGroup.add(this.pvmBeamHolder);

    this.disposables.push(
      ...(facadeTex ? [facadeTex] : []),
      wingMat,
      alumMat,
      podiumMat,
      lobbyGlassMat,
      plazaGeo,
      lobbyGeo,
      podiumDeckGeo,
      wingAGeo,
      wingBGeo,
      finsGeo,
      obsRingMat,
      obsBaseGeo,
      obsCapGeo,
      crownFriezeGeo,
      mechCrownGeo,
      hubGeo,
      hubMat,
      coneGeo,
    );
    this.root.add(this.pvmBeaconGroup);
  }

  /**
   * 3. Buckminster Fuller's Biosphère geodesic dome on Parc Jean-Drapeau (45.5142, -73.5314)
   * Bare silver-white steel double-layer geodesic dome (62 m tall × 76 m diameter) seated
   * directly at grade with fine detail-3 triangulated lattice struts and concrete interior decks.
   */
  private buildBiosphere(): void {
    const bx = 2853.4;
    const bz = -1009.8;
    const by = this.terrain.getHeight(bx, bz);

    const grp = new THREE.Group();
    grp.name = 'la-biosphere';
    grp.position.set(bx, by, bz);

    // Subtle low concrete base curb flush at grade (no 8 m plinth)
    const curbGeo = new THREE.CylinderGeometry(31.2, 32.2, 1.2, 32);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xc2c0ba, roughness: 0.9 });
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.y = 0.1; // -0.5 to +0.7 m so it hugs slope cleanly at grade
    grp.add(curb);

    // Fine double-layer Buckminster Fuller geodesic lattice (detail 3, radius 38 m -> 76 m diameter,
    // centered at y = 24 m and trimmed below y < -24 m so dome stands 62 m tall directly at grade).
    const sphereCenterY = 24;
    const outerRadius = 38.0;
    const innerRadius = 36.85;
    const trimY = -24.0;
    const ico = new THREE.IcosahedronGeometry(outerRadius, 3);
    const edges = new THREE.EdgesGeometry(ico, 1);
    const ePos = edges.attributes.position as THREE.BufferAttribute;

    const strutTransforms: THREE.Matrix4[] = [];
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const innerA = new THREE.Vector3();
    const innerB = new THREE.Vector3();
    const seenVerts = new Set<string>();
    const nodePositions: THREE.Vector3[] = [];

    const pushStrut = (a: THREE.Vector3, b: THREE.Vector3, thickness: number): void => {
      dir.subVectors(b, a);
      const len = dir.length();
      if (len < 0.05) return;
      mid.addVectors(a, b).multiplyScalar(0.5);
      dir.normalize();
      quat.setFromUnitVectors(up, dir);
      scale.set(thickness, len, thickness);
      const m = new THREE.Matrix4();
      m.compose(mid, quat, scale);
      strutTransforms.push(m);
    };

    const innerScale = innerRadius / outerRadius;
    for (let i = 0; i < ePos.count; i += 2) {
      va.fromBufferAttribute(ePos, i);
      vb.fromBufferAttribute(ePos, i + 1);
      if (va.y < trimY && vb.y < trimY) continue;
      // Outer triangulated steel chord
      pushStrut(va, vb, 0.28);
      // Inner space-frame chord
      innerA.copy(va).multiplyScalar(innerScale);
      innerB.copy(vb).multiplyScalar(innerScale);
      pushStrut(innerA, innerB, 0.20);

      for (const v of [va, vb]) {
        const key = `${Math.round(v.x * 10)},${Math.round(v.y * 10)},${Math.round(v.z * 10)}`;
        if (!seenVerts.has(key)) {
          seenVerts.add(key);
          nodePositions.push(v.clone());
          // Radial space-frame web strut connecting outer & inner lattice shells
          innerA.copy(v).multiplyScalar(innerScale);
          pushStrut(innerA, v, 0.16);
        }
      }
    }

    // Bare painted white/silver steel (emissive: 0, no translucent inner shell)
    const strutGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.0, 5);
    const latticeMat = new THREE.MeshStandardMaterial({
      color: 0xeef2f6,
      metalness: 0.66,
      roughness: 0.28,
      envMapIntensity: 1.38,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const latticeInst = new THREE.InstancedMesh(strutGeo, latticeMat, strutTransforms.length);
    for (let i = 0; i < strutTransforms.length; i++) {
      latticeInst.setMatrixAt(i, strutTransforms[i]);
    }
    latticeInst.instanceMatrix.needsUpdate = true;
    latticeInst.position.y = sphereCenterY;
    latticeInst.castShadow = true;
    grp.add(latticeInst);

    const nodeGeo = new THREE.SphereGeometry(0.28, 6, 5);
    const nodeInst = new THREE.InstancedMesh(nodeGeo, latticeMat, nodePositions.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nodePositions.length; i++) {
      dummy.position.copy(nodePositions[i]);
      dummy.updateMatrix();
      nodeInst.setMatrixAt(i, dummy.matrix);
    }
    nodeInst.instanceMatrix.needsUpdate = true;
    nodeInst.position.y = sphereCenterY;
    grp.add(nodeInst);

    // Multi-tier Brutalist concrete interior exhibition decks + restrained glass galleries
    const deckParts: THREE.BufferGeometry[] = [];
    const glassParts: THREE.BufferGeometry[] = [];
    const entryBase = new THREE.BoxGeometry(28, 5.2, 22);
    entryBase.translate(0, 2.4, 0);
    deckParts.push(entryBase);
    const tiers = [
      { w: 36, h: 3.6, d: 24, y: 11 },
      { w: 30, h: 3.2, d: 20, y: 21 },
      { w: 22, h: 2.8, d: 16, y: 31 },
    ];
    for (const t of tiers) {
      const slab = new THREE.BoxGeometry(t.w, t.h, t.d);
      slab.translate(0, t.y, 0);
      deckParts.push(slab);
      const gl = new THREE.BoxGeometry(t.w - 3.5, t.h + 3.0, t.d - 3.5);
      gl.translate(0, t.y + 3.4, 0);
      glassParts.push(gl);
    }
    const core = new THREE.BoxGeometry(8.5, 36, 8.5);
    core.translate(0, 18, 0);
    deckParts.push(core);

    const decksGeo = mergeGeometries(deckParts);
    const decksMat = new THREE.MeshStandardMaterial({ color: 0xd4d0c8, roughness: 0.88 });
    grp.add(new THREE.Mesh(decksGeo, decksMat));

    const glGeo = mergeGeometries(glassParts);
    const glMat = new THREE.MeshStandardMaterial({
      color: 0xdce6ee,
      emissive: 0xffd088,
      emissiveIntensity: 0.22,
      roughness: 0.18,
      metalness: 0.16,
      envMapIntensity: 1.3,
    });
    grp.add(new THREE.Mesh(glGeo, glMat));
    this.twilightGlowMats.push({ mat: glMat, base: 0.1, boost: 1.55 });

    ico.dispose();
    edges.dispose();
    this.disposables.push(
      curbGeo,
      curbMat,
      strutGeo,
      latticeMat,
      latticeInst,
      nodeGeo,
      nodeInst,
      decksGeo,
      decksMat,
      glGeo,
      glMat,
    );
    this.addOrientedCollider(bx, bz, 16.0, 13.0, 0);
    this.root.add(grp);
  }

  /**
   * 4. Moshe Safdie's iconic Habitat 67 interlocking orthogonal Brutalist terraces (45.5001, -73.5436)
   * Aligned strictly to 2 orthogonal axes (0.56 rad & 0.56 + PI/2) with cooler weathered taupe-grey
   * precast concrete formwork PBR, recessed dark reflective glass inside proud charcoal frames +
   * vertical mullions, slotted skywalks with curved glazed sun-canopies, layered organic terrace
   * foliage, sloped grassy shoreline embankment & mature boulevard/shoreline trees (full atmospheric fog!).
   */
  private buildHabitat67(): void {
    const hx = 1903.6;
    const hz = 544.5;
    const baseY = Math.max(2.1, this.terrain.getHeight(hx, hz));
    const BASE_ROT = 0.56;

    const grp = new THREE.Group();
    grp.name = 'habitat-67';
    grp.position.set(hx, baseY, hz);
    grp.rotation.y = BASE_ROT; // Align ENTIRE complex cleanly to one orthogonal grid!

    // Cooler weathered taupe-grey precast concrete (#b8b0a3) with procedural formwork normal & roughness PBR
    const concretePbr = createPrecastConcretePbrMaps();

    // Recessed architectural concrete garden terrace & low street retaining wall (softened by grassy embankment!)
    const wallParts: THREE.BufferGeometry[] = [];
    const innerBase = new THREE.BoxGeometry(74, 4.4, 130);
    innerBase.translate(0, -0.35, 0); // Spans y = -2.55..+1.85 m
    wallParts.push(innerBase);

    // Low Brutalist perimeter garden retaining wall & shoreline riprap shelf
    const lowCurbN = new THREE.BoxGeometry(80, 1.35, 1.2);
    lowCurbN.translate(0, 1.55, -66.2);
    const lowCurbS = lowCurbN.clone();
    lowCurbS.translate(0, 0, 132.4);
    const lowCurbW = new THREE.BoxGeometry(1.2, 1.35, 133.6);
    lowCurbW.translate(-39.6, 1.55, 0);
    const lowCurbE = lowCurbW.clone();
    lowCurbE.translate(79.2, 0, 0);
    wallParts.push(lowCurbN, lowCurbS, lowCurbW, lowCurbE);

    const seawallGeo = assignBoxUVs(mergeGeometries(wallParts), 6.0);
    const seawallMat = new THREE.MeshStandardMaterial({
      ...(concretePbr
        ? {
            normalMap: concretePbr.normalMap,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: concretePbr.roughnessMap,
          }
        : {}),
      color: 0x8b867d,
      roughness: 0.92,
      metalness: 0.03,
    });
    const seawall = new THREE.Mesh(seawallGeo, seawallMat);
    seawall.receiveShadow = true;
    grp.add(seawall);

    // Sloped grassy embankment softening all 4 sides of the waterfront peninsula (matching Cité du Havre!)
    const grassParts: THREE.BufferGeometry[] = [];
    // Broad upper lawn shelf framing the base of the concrete clusters
    const lawnTop = new THREE.BoxGeometry(84, 0.55, 138);
    lawnTop.translate(0, 1.68, 0);
    grassParts.push(lawnTop);

    // 4 tapered sloped green turf berm aprons descending gracefully to the shoreline/roadside (-2.4 m)
    const addSlopedBerm = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      outX: number,
      outZ: number,
    ): void => {
      const geo = new THREE.BufferGeometry();
      const yTop = 1.92;
      const yBot = -2.35;
      const ax = x0;
      const az = z0;
      const bx = x1;
      const bz = z1;
      const cx = x1 + outX;
      const cz = z1 + outZ;
      const dx = x0 + outX;
      const dz = z0 + outZ;
      // 2 triangles forming a clean outward-sloping grassy bank (counter-clockwise facing up/out)
      const verts = new Float32Array([
        ax, yTop, az,  dx, yBot, dz,  cx, yBot, cz,
        ax, yTop, az,  cx, yBot, cz,  bx, yTop, bz,
      ]);
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      grassParts.push(geo);
    };
    const bw = 42.0;
    const bd = 69.0;
    const slopeOut = 13.5;
    // West (-X), East (+X), North (-Z), South (+Z) sloped embankments + corner bevel fans
    addSlopedBerm(-bw, bd, -bw, -bd, -slopeOut, 0);
    addSlopedBerm(bw, -bd, bw, bd, slopeOut, 0);
    addSlopedBerm(-bw, -bd, bw, -bd, 0, -slopeOut);
    addSlopedBerm(bw, bd, -bw, bd, 0, slopeOut);
    // Corner triangular fill wedges connecting adjacent sloped faces seamlessly
    const corners: Array<[number, number, number, number]> = [
      [-bw, -bd, -slopeOut, -slopeOut],
      [bw, -bd, slopeOut, -slopeOut],
      [bw, bd, slopeOut, slopeOut],
      [-bw, bd, -slopeOut, slopeOut],
    ];
    for (const [kx, kz, ox, oz] of corners) {
      const cornerGeo = new THREE.BufferGeometry();
      const yT = 1.92;
      const yB = -2.35;
      const pTop = [kx, yT, kz];
      const pA = [kx + ox, yB, kz];
      const pB = [kx + ox * 0.78, yB, kz + oz * 0.78];
      const pC = [kx, yB, kz + oz];
      const flip = ox * oz > 0;
      const v = flip
        ? new Float32Array([...pTop, ...pC, ...pB, ...pTop, ...pB, ...pA])
        : new Float32Array([...pTop, ...pA, ...pB, ...pTop, ...pB, ...pC]);
      cornerGeo.setAttribute('position', new THREE.BufferAttribute(v, 3));
      cornerGeo.computeVertexNormals();
      grassParts.push(cornerGeo);
    }

    const embankmentGeo = assignBoxUVs(mergeGeometries(grassParts), 12.0);
    const habitatGrassMat = new THREE.MeshStandardMaterial({
      color: 0x557f44,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.habitatGrassMat = habitatGrassMat;
    const embankmentMesh = new THREE.Mesh(embankmentGeo, habitatGrassMat);
    embankmentMesh.receiveShadow = true;
    grp.add(embankmentMesh);

    // 18 mature shoreline & boulevard trees softening Habitat 67's perimeter (rich ruffled multi-lobe canopies, 2 merged draw calls!)
    const treeTrunkParts: THREE.BufferGeometry[] = [];
    const treeLeafParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
    const treeSpecs: Array<[number, number, number, number]> = [
      // West boulevard side (Pierre-Dupuy grassy embankment, framing without blocking center silhouette)
      [-43.5, -58, 10.5, 4.4],
      [-44.0, -34, 12.0, 4.8],
      [-43.0, -14, 9.2, 3.8],
      [-43.5, 16, 11.4, 4.6],
      [-44.0, 38, 12.2, 5.0],
      [-42.5, 59, 9.8, 4.2],
      // North & South peninsula tips
      [-24.0, -70.5, 11.0, 4.5],
      [2.0, -71.5, 9.5, 4.0],
      [26.0, -69.5, 11.6, 4.8],
      [-22.0, 70.5, 10.6, 4.4],
      [6.0, 71.0, 11.8, 4.9],
      [28.0, 69.5, 10.2, 4.2],
      // East river shoreline embankment
      [42.5, -52, 11.2, 4.6],
      [44.0, -26, 10.0, 4.1],
      [43.5, -2, 12.5, 5.2],
      [43.0, 22, 10.8, 4.4],
      [44.0, 44, 11.6, 4.7],
      [42.0, 62, 9.4, 3.9],
    ];
    const leafPalette = [0x2f5226, 0x3b642e, 0x4a7638, 0x588741, 0x26441f, 0x678f46];

    treeSpecs.forEach(([tx, tz, h, crownR], idx) => {
      const groundY = 1.05;
      const trunkH = h * 0.46;
      const trunk = new THREE.CylinderGeometry(0.18, 0.34, trunkH, 6);
      trunk.translate(tx, groundY + trunkH * 0.5, tz);
      treeTrunkParts.push(trunk);

      // 3 forked structural limbs reaching into the irregular leafy crown
      for (let b = 0; b < 3; b++) {
        const bAng = idx * 1.7 + (b * Math.PI * 2) / 3;
        treeTrunkParts.push(
          makeBeam(
            new THREE.Vector3(tx, groundY + trunkH * 0.7, tz),
            new THREE.Vector3(
              tx + Math.cos(bAng) * crownR * 0.52,
              groundY + trunkH + crownR * 0.42,
              tz + Math.sin(bAng) * crownR * 0.52,
            ),
            0.12,
            0.12,
          ),
        );
      }

      // Layered organic leafy crown: 11 varied smaller ruffled foliage clusters (never smooth round spheres!)
      const crownBaseY = groundY + trunkH + crownR * 0.28;
      for (let li = 0; li < 11; li++) {
        const isTop = li >= 8;
        const ringAng = (li / 8) * Math.PI * 2 + idx * 0.73;
        const radDist = isTop ? crownR * 0.24 : crownR * (0.46 + ((li + idx) % 3) * 0.14);
        const oy = isTop
          ? crownR * (0.45 + (li - 8) * 0.14)
          : crownR * (-0.12 + ((li * 7 + idx) % 5) * 0.11);
        const rSub = crownR * (isTop ? 0.42 : 0.36 + ((li + idx) % 3) * 0.08);
        const lobe = new THREE.DodecahedronGeometry(rSub, 1);
        // Subtle organic jitter on vertices for naturalistic leafy silhouette
        const lp = lobe.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < lp.count; vi++) {
          const vx = lp.getX(vi);
          const vy = lp.getY(vi);
          const vz = lp.getZ(vi);
          const n = 0.86 + (((vi * 19 + idx * 7 + li * 13) % 11) / 11) * 0.28;
          lp.setXYZ(vi, vx * n * 1.12, vy * n * 0.82, vz * n * 1.06);
        }
        lobe.computeVertexNormals();
        lobe.translate(
          tx + Math.cos(ringAng) * radDist,
          crownBaseY + oy,
          tz + Math.sin(ringAng) * radDist,
        );
        treeLeafParts.push({
          geo: lobe,
          color: leafPalette[(idx + li) % leafPalette.length],
        });
      }
    });

    // Organic low embankment border shrubbery clusters along the retaining curb (matching Cité du Havre landscaping!)
    for (let s = 0; s < 14; s++) {
      const side = s < 7 ? -1 : 1;
      const sz = -54 + (s % 7) * 18;
      const sx = side * 40.4;
      for (let k = 0; k < 3; k++) {
        const bush = new THREE.DodecahedronGeometry(1.15 + (k % 2) * 0.35, 1);
        bush.scale(1.3, 0.78, 1.45);
        bush.translate(sx + side * (k * 0.35), 2.15, sz + (k - 1) * 1.5);
        treeLeafParts.push({
          geo: bush,
          color: leafPalette[(s + k) % leafPalette.length],
        });
      }
    }

    const treeTrunksGeo = mergeGeometries(treeTrunkParts);
    const treeBarkMat = new THREE.MeshStandardMaterial({ color: 0x4c4034, roughness: 0.92 });
    const treeLeavesGeo = mergeColoredGeometries(treeLeafParts);
    const treeLeafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
    });
    const treeTrunksMesh = new THREE.Mesh(treeTrunksGeo, treeBarkMat);
    treeTrunksMesh.castShadow = true;
    const treeLeavesMesh = new THREE.Mesh(treeLeavesGeo, treeLeafMat);
    treeLeavesMesh.castShadow = true;
    treeLeavesMesh.receiveShadow = true;
    grp.add(treeTrunksMesh, treeLeavesMesh);

    // ALL Habitat 67 materials keep fog: true (default) so atmospheric depth matches Old Port!
    const modMat = new THREE.MeshStandardMaterial({
      ...(concretePbr
        ? {
            map: concretePbr.map,
            normalMap: concretePbr.normalMap,
            normalScale: new THREE.Vector2(0.58, 0.58),
            roughnessMap: concretePbr.roughnessMap,
          }
        : {}),
      color: concretePbr ? 0xf8f3eb : 0xb8b0a3,
      roughness: concretePbr ? 0.95 : 0.88,
      metalness: 0.04,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      ...(concretePbr
        ? {
            normalMap: concretePbr.normalMap,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: concretePbr.roughnessMap,
          }
        : {}),
      color: 0xafa79a,
      roughness: 0.92,
      metalness: 0.03,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161a1f,
      roughness: 0.44,
      metalness: 0.58,
    });
    // Deep reflective dark charcoal-slate architectural glazing in daylight (zero orange/brown cast!),
    // warming softly only once dusk/night arrives!
    let habGlassTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const gc = document.createElement('canvas');
      gc.width = 128;
      gc.height = 128;
      const gctx = gc.getContext('2d')!;
      const gg = gctx.createLinearGradient(0, 0, 0, 128);
      gg.addColorStop(0, '#2a3e50'); // subtle upper sky reflection
      gg.addColorStop(0.42, '#15202b');
      gg.addColorStop(1, '#0e161f'); // deep interior shadow
      gctx.fillStyle = gg;
      gctx.fillRect(0, 0, 128, 128);
      // Faint diagonal glass specular reflection streak + subtle interior ceiling recess
      gctx.fillStyle = 'rgba(175, 205, 232, 0.14)';
      gctx.beginPath();
      gctx.moveTo(0, 0);
      gctx.lineTo(54, 0);
      gctx.lineTo(18, 128);
      gctx.lineTo(0, 128);
      gctx.closePath();
      gctx.fill();
      habGlassTex = new THREE.CanvasTexture(gc);
      habGlassTex.colorSpace = THREE.SRGBColorSpace;
      this.disposables.push(habGlassTex);
    }
    this.habitatWinMat = new THREE.MeshStandardMaterial({
      ...(habGlassTex ? { map: habGlassTex } : {}),
      color: habGlassTex ? 0xffffff : 0x16222c,
      emissive: 0xffd082,
      emissiveIntensity: 0.0,
      roughness: 0.1,
      metalness: 0.52,
      envMapIntensity: 1.5,
    });
    const planterBoxMat = new THREE.MeshStandardMaterial({
      color: 0xa29a8d,
      roughness: 0.9,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
    });

    // Exact cantilevered precast concrete apartment module: 11.6 m × 3.8 m × 6.0 m
    const mw = 11.6;
    const mh = 3.8;
    const md = 6.0;
    const modGeo = assignBoxUVs(new THREE.BoxGeometry(mw, mh, md), 5.8);

    // Deep reflective dark glass RECESSED cleanly at +0.02 (just +0.01 m proud of concrete face!)
    const gZ = new THREE.BoxGeometry(mw * 0.68, mh * 0.56, md + 0.02);
    const gX = new THREE.BoxGeometry(mw + 0.02, mh * 0.52, md * 0.60);
    const winGeo = mergeGeometries([gZ, gX], true);

    // Proud dark charcoal picture-frame + crisp vertical mullions OUTSIDE at +0.08 (+0.04 m proud of concrete -> 3 cm in front of recessed glass!)
    const frameParts: THREE.BufferGeometry[] = [];
    const barT = 0.16;
    const mullT = 0.11;
    const frameDepth = 0.08;
    // ±Z broad window frames (each with top lintel, bottom sill, left/right jambs & 2 vertical mullions -> 3 glazing bays!)
    const zwW = mw * 0.72;
    const zwH = mh * 0.60;
    for (const sz of [-1, 1]) {
      const fz = sz * (md * 0.5 + 0.0); // Depth 0.08 spans md/2 - 0.04 .. md/2 + 0.04 (outer width = md + 0.08!)
      const top = new THREE.BoxGeometry(zwW, barT, frameDepth);
      top.translate(0, zwH * 0.5 - barT * 0.5, fz);
      const bot = new THREE.BoxGeometry(zwW, barT * 1.15, frameDepth + 0.02);
      bot.translate(0, -zwH * 0.5 + barT * 0.5, fz);
      const left = new THREE.BoxGeometry(barT, zwH, frameDepth);
      left.translate(-zwW * 0.5 + barT * 0.5, 0, fz);
      const right = new THREE.BoxGeometry(barT, zwH, frameDepth);
      right.translate(zwW * 0.5 - barT * 0.5, 0, fz);
      frameParts.push(top, bot, left, right);
      for (const mx of [-zwW / 6, zwW / 6]) {
        const mull = new THREE.BoxGeometry(mullT, zwH - barT * 1.5, frameDepth);
        mull.translate(mx, 0, fz);
        frameParts.push(mull);
      }
    }
    // ±X end window frames (top lintel, bottom sill, jambs & 1 central vertical mullion -> 2 glazing bays!)
    const xwW = md * 0.64;
    const xwH = mh * 0.56;
    for (const sx of [-1, 1]) {
      const fx = sx * (mw * 0.5 + 0.0); // Spans mw/2 - 0.04 .. mw/2 + 0.04 (outer width = mw + 0.08!)
      const top = new THREE.BoxGeometry(frameDepth, barT, xwW);
      top.translate(fx, xwH * 0.5 - barT * 0.5, 0);
      const bot = new THREE.BoxGeometry(frameDepth + 0.02, barT * 1.15, xwW);
      bot.translate(fx, -xwH * 0.5 + barT * 0.5, 0);
      const left = new THREE.BoxGeometry(frameDepth, xwH, barT);
      left.translate(fx, 0, -xwW * 0.5 + barT * 0.5);
      const right = new THREE.BoxGeometry(frameDepth, xwH, barT);
      right.translate(fx, 0, xwW * 0.5 - barT * 0.5);
      const mull = new THREE.BoxGeometry(frameDepth, xwH - barT * 1.5, mullT);
      mull.translate(fx, 0, 0);
      frameParts.push(top, bot, left, right, mull);
    }
    const frameGeo = mergeGeometries(frameParts);

    // Raised crisp concrete roof parapets framing each rooftop terrace
    const pN = new THREE.BoxGeometry(mw, 0.52, 0.42);
    pN.translate(0, mh * 0.5 + 0.26, -md * 0.5 + 0.21);
    const pS = pN.clone();
    pS.translate(0, 0, md - 0.42);
    const pW = new THREE.BoxGeometry(0.42, 0.52, md - 0.84);
    pW.translate(-mw * 0.5 + 0.21, mh * 0.5 + 0.26, 0);
    const pE = pW.clone();
    pE.translate(mw - 0.42, 0, 0);
    const parapetGeo = assignBoxUVs(mergeGeometries([pN, pS, pW, pE]), 4.5);

    const planterGeo = new THREE.BoxGeometry(mw * 0.78, 0.46, md * 0.66);

    // Layered organic multi-lobed terrace foliage clusters (replaces blocky DodecahedronGeometry!)
    const shrubLobeParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
    const shrubLobes: Array<[number, number, number, number, number, number, number]> = [
      [0.0, 0.26, 0.0, 0.72, 0.54, 0.68, 0x3b612e],
      [-0.58, 0.14, 0.22, 0.56, 0.44, 0.52, 0x2f5025],
      [0.54, 0.18, -0.18, 0.58, 0.48, 0.54, 0x487237],
      [0.14, 0.52, 0.10, 0.46, 0.42, 0.44, 0x578342],
      [-0.24, 0.40, -0.26, 0.42, 0.36, 0.40, 0x4e793b],
      [0.32, 0.12, 0.38, 0.44, 0.34, 0.42, 0x345829],
    ];
    for (const [lx, ly, lz, rx, ry, rz, col] of shrubLobes) {
      const lobe = new THREE.IcosahedronGeometry(1.0, 1);
      lobe.scale(rx, ry, rz);
      lobe.translate(lx, ly, lz);
      shrubLobeParts.push({ geo: lobe, color: col });
    }
    const shrubGeo = mergeColoredGeometries(shrubLobeParts);

    // 3 stepped pyramids laid cleanly along the single orthogonal grid (local Z axis)
    const transforms: Array<{ x: number; y: number; z: number; rot: number; hasPlanter: boolean }> = [];
    for (let tower = -1; tower <= 1; tower++) {
      const tx = tower * 6.0;
      const tz = tower * 40.0;
      for (let level = 0; level < 11; level++) {
        const span = Math.max(1, 4 - Math.floor(level / 3));
        const perp = level % 2 === 1;
        for (let i = 0; i < span; i++) {
          const offset = (i - (span - 1) * 0.5) * (perp ? 7.6 : 10.6);
          const stagger = ((level + i) % 2 === 0 ? -1 : 1) * 2.4;
          const mx = tx + (perp ? stagger : offset);
          const mz = tz + (perp ? offset : stagger);
          const my = 4.3 + level * mh;
          // Strictly orthogonal local angles: 0 or Math.PI / 2 (world: 0.56 or 0.56 + Math.PI / 2)!
          const rot = perp ? Math.PI * 0.5 : 0;
          transforms.push({
            x: mx,
            y: my,
            z: mz,
            rot,
            hasPlanter: level >= 1 && (i + level + tower) % 2 === 0,
          });
        }
      }
    }

    const modInst = new THREE.InstancedMesh(modGeo, modMat, transforms.length);
    const frameInst = new THREE.InstancedMesh(frameGeo, frameMat, transforms.length);
    const winInst = new THREE.InstancedMesh(winGeo, this.habitatWinMat, transforms.length);
    const parapetInst = new THREE.InstancedMesh(parapetGeo, parapetMat, transforms.length);
    const planterTargets = transforms.filter((t) => t.hasPlanter);
    const planterInst = new THREE.InstancedMesh(planterGeo, planterBoxMat, planterTargets.length);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, foliageMat, planterTargets.length * 2);

    const dummy = new THREE.Object3D();
    let pIdx = 0;
    let sIdx = 0;
    transforms.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      modInst.setMatrixAt(idx, dummy.matrix);
      frameInst.setMatrixAt(idx, dummy.matrix);
      winInst.setMatrixAt(idx, dummy.matrix);
      parapetInst.setMatrixAt(idx, dummy.matrix);
      if (t.hasPlanter) {
        dummy.position.set(t.x, t.y + mh * 0.5 + 0.24, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        planterInst.setMatrixAt(pIdx++, dummy.matrix);
        for (let si = 0; si < 2; si++) {
          const sx = si === 0 ? -2.1 : 2.1;
          const ox = t.rot === 0 ? sx : 0;
          const oz = t.rot === 0 ? 0 : sx;
          const vScale = 0.92 + ((idx + si * 3) % 5) * 0.11;
          dummy.position.set(t.x + ox, t.y + mh * 0.5 + 0.52, t.z + oz);
          dummy.rotation.set(0, t.rot + (idx * 1.1 + si * 2.3), 0);
          dummy.scale.set(vScale * 1.15, vScale * 0.95, vScale * 1.05);
          dummy.updateMatrix();
          shrubInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
    });
    modInst.instanceMatrix.needsUpdate = true;
    frameInst.instanceMatrix.needsUpdate = true;
    winInst.instanceMatrix.needsUpdate = true;
    parapetInst.instanceMatrix.needsUpdate = true;
    planterInst.instanceMatrix.needsUpdate = true;
    shrubInst.instanceMatrix.needsUpdate = true;
    grp.add(modInst, frameInst, winInst, parapetInst);

    // 3 solid orthogonal concrete elevator/stair cores + 3 pedestrian skywalks with
    // horizontal slotted parapet openings & curved glazed sun-canopy strips!
    const coreParts: THREE.BufferGeometry[] = [];
    const canopyGlassParts: THREE.BufferGeometry[] = [];
    const canopyRibParts: THREE.BufferGeometry[] = [];

    for (let tower = -1; tower <= 1; tower++) {
      const tx = tower * 6.0;
      const tz = tower * 40.0;
      const shaft = new THREE.BoxGeometry(6.4, 46, 6.4);
      shaft.translate(tx - 6.8, 25.0, tz);
      coreParts.push(shaft);
    }

    const walkLen = 86;
    const walkX = -6.8;
    const walkHalfW = 2.15;
    const pierStep = 4.5;
    for (const y of [17.5, 29.0, 36.6]) {
      // Concrete pedestrian deck slab
      const deckSlab = new THREE.BoxGeometry(walkHalfW * 2 + 0.3, 0.55, walkLen);
      deckSlab.translate(walkX, y - 1.32, 0);
      coreParts.push(deckSlab);

      // Slotted concrete parapet walls on both sides: solid lower curb + upper fascia rail + repeating vertical piers!
      for (const side of [-1, 1]) {
        const px = walkX + side * (walkHalfW - 0.16);
        const lowCurb = new THREE.BoxGeometry(0.36, 0.88, walkLen);
        lowCurb.translate(px, y - 0.62, 0);
        coreParts.push(lowCurb);

        const topFascia = new THREE.BoxGeometry(0.36, 0.42, walkLen);
        topFascia.translate(px, y + 0.46, 0);
        coreParts.push(topFascia);

        for (let z = -walkLen * 0.5 + 1.5; z <= walkLen * 0.5 - 1.0; z += pierStep) {
          const pier = new THREE.BoxGeometry(0.36, 0.72, 0.48);
          pier.translate(px, y + 0.02, z);
          coreParts.push(pier);
        }
      }

      // Curved glazed acrylic sun-canopy barrel vault arcing UPWARD over each pedestrian skywalk
      const vault = new THREE.CylinderGeometry(
        walkHalfW,
        walkHalfW,
        walkLen - 0.6,
        12,
        1,
        true,
        -Math.PI * 0.42,
        Math.PI * 0.84,
      );
      vault.rotateX(-Math.PI * 0.5);
      vault.scale(1.0, 0.68, 1.0);
      vault.translate(walkX, y + 0.42, 0);
      canopyGlassParts.push(vault);

      // Slim dark-aluminum curved canopy rib arches matching the parapet pier rhythm
      for (let z = -walkLen * 0.5 + 1.5; z <= walkLen * 0.5 - 1.0; z += pierStep) {
        const rib = new THREE.TorusGeometry(walkHalfW + 0.04, 0.06, 5, 12, Math.PI * 0.84);
        rib.rotateZ(Math.PI * 0.08);
        rib.scale(1.0, 0.68, 1.0);
        rib.translate(walkX, y + 0.42, z);
        canopyRibParts.push(rib);
      }
    }

    const coresGeo = assignBoxUVs(mergeGeometries(coreParts), 5.8);
    const coresMat = new THREE.MeshStandardMaterial({
      ...(concretePbr
        ? {
            map: concretePbr.map,
            normalMap: concretePbr.normalMap,
            normalScale: new THREE.Vector2(0.5, 0.5),
            roughnessMap: concretePbr.roughnessMap,
          }
        : {}),
      color: concretePbr ? 0xf6f4f0 : 0xb3aba0,
      roughness: concretePbr ? 0.96 : 0.9,
      metalness: 0.04,
    });
    grp.add(new THREE.Mesh(coresGeo, coresMat));

    const canopyGlassGeo = mergeGeometries(canopyGlassParts);
    const canopyGlassMat = new THREE.MeshStandardMaterial({
      color: 0x5c7484,
      roughness: 0.16,
      metalness: 0.24,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
      envMapIntensity: 1.2,
    });
    const canopyRibsGeo = mergeGeometries(canopyRibParts);

    // Fine close-range terrace planters, organic shrubs & skywalk glazed canopies (culled >900 m; visible from Old Port at ~690 m!)
    const habitatFineGroup = new THREE.Group();
    habitatFineGroup.add(
      planterInst,
      shrubInst,
      new THREE.Mesh(canopyGlassGeo, canopyGlassMat),
      new THREE.Mesh(canopyRibsGeo, frameMat),
    );
    grp.add(habitatFineGroup);
    this.registerFineDetail(habitatFineGroup, hx, hz, 900);

    this.disposables.push(
      ...(concretePbr ? [concretePbr.map, concretePbr.normalMap, concretePbr.roughnessMap] : []),
      seawallGeo,
      seawallMat,
      embankmentGeo,
      habitatGrassMat,
      treeTrunksGeo,
      treeBarkMat,
      treeLeavesGeo,
      treeLeafMat,
      modGeo,
      modMat,
      frameGeo,
      frameMat,
      winGeo,
      this.habitatWinMat,
      parapetGeo,
      parapetMat,
      planterGeo,
      planterBoxMat,
      shrubGeo,
      foliageMat,
      modInst,
      frameInst,
      winInst,
      parapetInst,
      planterInst,
      shrubInst,
      coresGeo,
      coresMat,
      canopyGlassGeo,
      canopyGlassMat,
      canopyRibsGeo,
    );
    this.root.add(grp);
  }

  /**
   * 5. Iconic glowing red neon "FARINE FIVE ROSES" rooftop heritage sign
   * Verified GPS (45.49391, -73.55341) -> (1138.3, 1232.4), elevated atop the 74 m silo
   * on an open dark-steel roof truss facing NW toward Downtown & Old Montreal (rotY = -2.30 rad).
   */
  private buildFarineFiveRoses(): void {
    const fx = 1138.3;
    const fz = 1232.4;
    const fy = this.terrain.getHeight(fx, fz);

    const grp = new THREE.Group();
    grp.position.set(fx, fy, fz);

    // Weathered fluted concrete grain elevator massing inside Overture footprint (visible when chunk 1_2 unloads)
    const siloParts: THREE.BufferGeometry[] = [];
    const siloBody = new THREE.BoxGeometry(28, 73.6, 68);
    siloBody.translate(0, 36.8, 0);
    siloParts.push(siloBody);
    // Vertical fluted cylindrical grain bins along both long flanks (+0 extra draw calls!)
    for (let i = -3; i <= 3; i++) {
      const bz = i * 9.0;
      for (const sx of [-1, 1]) {
        const bin = new THREE.CylinderGeometry(3.8, 3.8, 71.0, 12);
        bin.translate(sx * 12.6, 35.5, bz);
        siloParts.push(bin);
      }
    }
    const siloCap = new THREE.BoxGeometry(30.4, 2.4, 70.0);
    siloCap.translate(0, 73.2, 0);
    siloParts.push(siloCap);
    const siloGeo = mergeGeometries(siloParts);
    const siloMat = new THREE.MeshStandardMaterial({
      color: 0xb1aa9d,
      roughness: 0.94,
      metalness: 0.04,
    });
    const silo = new THREE.Mesh(siloGeo, siloMat);
    silo.rotation.y = -0.176;
    grp.add(silo);

    // Roof-mounted sign + open steel truss facing cleanly NW (-2.30 rad)
    const signGroup = new THREE.Group();
    signGroup.position.set(0, 74.5, 0);
    signGroup.rotation.y = -2.30;

    // Transparent red neon lettering canvas (no billboard slab or border!)
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 240;
    const sctx = signCanvas.getContext('2d')!;
    sctx.clearRect(0, 0, 512, 240);

    // Crisp dark neon tube backing rim so letters pop against bright daytime skies
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.lineJoin = 'round';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.lineWidth = 10;
    sctx.strokeStyle = 'rgba(42, 10, 10, 0.95)';
    sctx.strokeText('FARINE', 256, 76);

    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.lineWidth = 9;
    sctx.strokeText('FIVE ROSES', 256, 168);

    // Outer neon bloom + bright crimson tube core
    sctx.shadowColor = '#ff1f1f';
    sctx.shadowBlur = 22;
    sctx.fillStyle = '#ff362e';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FARINE', 256, 76);
    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FIVE ROSES', 256, 168);

    // Hot pink-white inner neon filament highlight
    sctx.shadowBlur = 6;
    sctx.fillStyle = '#ff6b5c';
    sctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FARINE', 256, 76);
    sctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
    sctx.fillText('FIVE ROSES', 256, 168);

    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    signTex.anisotropy = 4;
    this.fiveRosesMat.map = signTex;

    const signGeo = new THREE.PlaneGeometry(32, 15);
    const sign = new THREE.Mesh(signGeo, this.fiveRosesMat);
    sign.position.set(0, 8.0, 0);
    signGroup.add(sign);

    // Open dark-steel rear truss frame directly behind neon plane (z = -0.6 m)
    const trussParts: THREE.BufferGeometry[] = [];
    const trussZ = -0.6;
    const colsX = [-15.2, -7.6, 0, 7.6, 15.2];
    const rowsY = [0.2, 5.2, 10.4, 15.4];

    for (const x of colsX) {
      // Vertical main truss mast
      trussParts.push(
        makeBeam(new THREE.Vector3(x, 0, trussZ), new THREE.Vector3(x, 15.6, trussZ), 0.42, 0.42),
      );
      // Angled rear A-frame brace anchored onto silo roof
      trussParts.push(
        makeBeam(
          new THREE.Vector3(x, 13.0, trussZ),
          new THREE.Vector3(x, 0, trussZ - 5.2),
          0.32,
          0.32,
        ),
      );
      // Lower tie back
      trussParts.push(
        makeBeam(
          new THREE.Vector3(x, 0.2, trussZ),
          new THREE.Vector3(x, 0.2, trussZ - 5.2),
          0.28,
          0.28,
        ),
      );
    }

    for (const y of rowsY) {
      trussParts.push(
        makeBeam(
          new THREE.Vector3(-15.4, y, trussZ),
          new THREE.Vector3(15.4, y, trussZ),
          0.36,
          0.36,
        ),
      );
    }

    // Diagonal X-bracing between columns
    for (let i = 0; i < colsX.length - 1; i++) {
      const x0 = colsX[i];
      const x1 = colsX[i + 1];
      for (let j = 0; j < rowsY.length - 1; j++) {
        const y0 = rowsY[j];
        const y1 = rowsY[j + 1];
        trussParts.push(
          makeBeam(
            new THREE.Vector3(x0, y0, trussZ),
            new THREE.Vector3(x1, y1, trussZ),
            0.2,
            0.2,
          ),
        );
        trussParts.push(
          makeBeam(
            new THREE.Vector3(x1, y0, trussZ),
            new THREE.Vector3(x0, y1, trussZ),
            0.2,
            0.2,
          ),
        );
      }
    }

    const trussGeo = mergeGeometries(trussParts);
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a24, // subtly oxidized weathered steel roof truss
      metalness: 0.68,
      roughness: 0.62,
    });
    const trussMesh = new THREE.Mesh(trussGeo, trussMat);
    signGroup.add(trussMesh);

    grp.add(signGroup);
    this.disposables.push(siloGeo, siloMat, signGeo, signTex, trussGeo, trussMat);
    this.addOrientedCollider(fx, fz, 14.5, 34.5, -0.176);
    this.root.add(grp);
  }

  /**
   * 6. Saint Joseph's Oratory of Mount Royal (Oratoire Saint-Joseph)
   * Verified GPS (45.4919, -73.6168) -> (-3807.3, 1455.8), yBase = 165.0 m, rotY = -2.20 rad.
   * ≤ 4 draw calls: hillside skirt, merged limestone basilica/drum/portico/steps,
   * oxidized verdigris copper dome, lit lantern cupola + cross.
   */
  private buildSaintJosephOratory(): void {
    const ox = -3807.3;
    const oz = 1455.8;
    const yBase = 165.0;

    const grp = new THREE.Group();
    grp.position.set(ox, yBase, oz);
    grp.rotation.y = -2.20;

    // DC 1: Sculpted hillside skirt seated cleanly under the basilica so the NW monumental staircases
    // cascade dramatically down the front slope (top plateau ends cleanly at z = +60 m!)
    const hillGeo = new THREE.CylinderGeometry(64, 380, 165, 24);
    hillGeo.scale(1.06, 1, 1.04);
    const hillMesh = new THREE.Mesh(hillGeo, this.oratoryHillMat);
    hillMesh.position.set(0, -82.5, -8); // Front rim begins sloping right at z = 58.6 m where grand stairs begin!
    grp.add(hillMesh);

    // DC 2: Merged limestone cruciform nave + transept + portico + pediment + steps + drum
    const stoneParts: THREE.BufferGeometry[] = [];

    const terrace = new THREE.BoxGeometry(86, 18, 122);
    terrace.translate(0, -9, 6);
    stoneParts.push(terrace);

    const nave = new THREE.BoxGeometry(64, 38, 100);
    nave.translate(0, 19, 0);
    stoneParts.push(nave);

    const transept = new THREE.BoxGeometry(88, 36, 40);
    transept.translate(0, 18, -4);
    stoneParts.push(transept);

    // Classical front pediment & entablature facing local +Z (Chemin Queen-Mary)
    const entablature = new THREE.BoxGeometry(56, 6, 14);
    entablature.translate(0, 33, 54);
    stoneParts.push(entablature);

    const pedimentShape = new THREE.Shape();
    pedimentShape.moveTo(-29, 0);
    pedimentShape.lineTo(29, 0);
    pedimentShape.lineTo(0, 12);
    pedimentShape.closePath();
    const pediment = new THREE.ExtrudeGeometry(pedimentShape, { depth: 10, bevelEnabled: false });
    pediment.translate(0, 36, 51);
    stoneParts.push(pediment);

    // 6 iconic colonnade portico columns with sculpted classical bases & Corinthian capitals
    for (let i = 0; i < 6; i++) {
      const colX = -22 + i * 8.8;
      const colPlinth = new THREE.BoxGeometry(4.8, 1.4, 4.8);
      colPlinth.translate(colX, 0.7, 58);
      const colBase = new THREE.CylinderGeometry(2.15, 2.35, 1.1, 12);
      colBase.translate(colX, 1.9, 58);
      const col = new THREE.CylinderGeometry(1.75, 2.0, 26.2, 12);
      col.translate(colX, 15.5, 58);
      const colCap = new THREE.CylinderGeometry(2.55, 1.8, 1.8, 12);
      colCap.translate(colX, 29.4, 58);
      const colAbacus = new THREE.BoxGeometry(5.1, 0.85, 5.1);
      colAbacus.translate(colX, 30.6, 58);
      stoneParts.push(colPlinth, colBase, col, colCap, colAbacus);
    }

    // Grand NW 283-step terraced approach: flanked broad twin side staircases + central balustrade landings!
    const oratoryFlights = 4;
    for (let f = 0; f < oratoryFlights; f++) {
      const yTop = -f * 7.2;
      const yBot = -(f + 1) * 7.2;
      const zBack = 63 + f * 13.5;
      const zFront = zBack + 13.5;
      const landingHalfW = 11.2 + f * 1.4;
      const sideStairW = 13.5 + f * 1.2;

      // Grounded central terrace landing deck + solid retaining masonry foundation descending deep into hill
      const foundationH = 16.0;
      const centralSub = new THREE.BoxGeometry(landingHalfW * 2, foundationH, 14.0);
      centralSub.translate(0, yTop - foundationH * 0.5, (zBack + zFront) * 0.5);
      stoneParts.push(centralSub);

      // Central monumental balustrade landing front parapet: molded plinth + open balusters + overhanging coping rail + corner piers
      const balZ = zFront - 0.8;
      const balW = landingHalfW * 2 - 2.4;
      const balPlinth = new THREE.BoxGeometry(balW, 0.55, 0.9);
      balPlinth.translate(0, yTop + 0.28, balZ);
      const balCap = new THREE.BoxGeometry(balW + 0.5, 0.42, 1.25);
      balCap.translate(0, yTop + 2.05, balZ);
      stoneParts.push(balPlinth, balCap);

      const balCount = Math.max(8, Math.floor(balW / 1.45));
      for (let b = 0; b < balCount; b++) {
        const bx = -balW * 0.46 + (b / (balCount - 1)) * (balW * 0.92);
        const baluster = new THREE.CylinderGeometry(0.18, 0.24, 1.35, 6);
        baluster.translate(bx, yTop + 1.2, balZ);
        stoneParts.push(baluster);
      }

      // Flanking stone balustrade piers & blind-arched retaining wall pilasters across the central terrace face
      for (const sx of [-1, 1]) {
        const pier = new THREE.BoxGeometry(2.1, 2.75, 2.1);
        pier.translate(sx * (landingHalfW - 0.6), yTop + 1.35, balZ);
        const pierCap = new THREE.BoxGeometry(2.5, 0.42, 2.5);
        pierCap.translate(sx * (landingHalfW - 0.6), yTop + 2.88, balZ);
        stoneParts.push(pier, pierCap);
      }
      for (const px of [-landingHalfW * 0.52, 0, landingHalfW * 0.52]) {
        const wallPil = new THREE.BoxGeometry(1.5, 7.2, 1.1);
        wallPil.translate(px, (yTop + yBot) * 0.5, zFront + 0.35);
        stoneParts.push(wallPil);
      }

      // Flanking broad twin monumental side staircases (4 crisp stepped stone risers per flight + sloped cheek stringers!)
      const subSteps = 4;
      for (const side of [-1, 1]) {
        const stairCenterX = side * (landingHalfW + sideStairW * 0.5 + 0.6);
        for (let r = 0; r < subSteps; r++) {
          const frac = (r + 1) / subSteps;
          const stepY = yTop - frac * 7.2;
          const stepZ = zBack + (r + 0.5) * (13.5 / subSteps);
          const riserH = 11.5;
          const tread = new THREE.BoxGeometry(sideStairW, riserH, 13.5 / subSteps + 0.35);
          tread.translate(stairCenterX, stepY - riserH * 0.5 + 1.8, stepZ);
          stoneParts.push(tread);
        }

        // Outer & inner sloped stone balustrade stringer cheek walls framing each flanking staircase
        for (const edge of [-1, 1]) {
          const wallX = stairCenterX + edge * (sideStairW * 0.5 + 0.45);
          stoneParts.push(
            makeBeam(
              new THREE.Vector3(wallX, yTop + 1.8, zBack),
              new THREE.Vector3(wallX, yBot + 1.8, zFront),
              1.1,
              2.6,
            ),
          );
          const endNewel = new THREE.BoxGeometry(1.85, 3.0, 1.85);
          endNewel.translate(wallX, yBot + 1.4, zFront + 0.4);
          stoneParts.push(endNewel);
        }
      }
    }

    // Cylindrical tambour / drum supporting the massive copper dome (y = 38..64 m)
    const drum = new THREE.CylinderGeometry(21, 22.5, 26, 24);
    drum.translate(0, 51, -2);
    stoneParts.push(drum);

    const drumCornice = new THREE.CylinderGeometry(22.8, 22.2, 3.0, 24);
    drumCornice.translate(0, 63.5, -2);
    stoneParts.push(drumCornice);

    // Subtle vertical buttress pilasters around the drum
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const pil = new THREE.BoxGeometry(2.6, 24, 2.4);
      pil.rotateY(-ang);
      pil.translate(Math.cos(ang) * 21.4, 50.5, -2 + Math.sin(ang) * 21.4);
      stoneParts.push(pil);
    }

    const stoneGeo = assignBoxUVs(mergeGeometries(stoneParts), 8.0);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xd8d3c8,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.stonePbrTargets.push({ mat: stoneMat, normalScale: 0.36 });
    grp.add(new THREE.Mesh(stoneGeo, stoneMat));

    // Recessed dark bronze-oak sanctuary portals behind the 6 colossal portico columns
    const oratoryPortals: THREE.BufferGeometry[] = [];
    for (const px of [-13.5, 0, 13.5]) {
      const pw = px === 0 ? 7.2 : 5.4;
      const ph = px === 0 ? 13.5 : 11.2;
      const pDoor = new THREE.BoxGeometry(pw, ph, 0.8);
      pDoor.translate(px, ph * 0.5, 50.25);
      oratoryPortals.push(pDoor);
    }
    const oratoryPortalGeo = mergeGeometries(oratoryPortals);
    const oratoryPortalMat = new THREE.MeshStandardMaterial({
      color: 0x241c16,
      roughness: 0.72,
      metalness: 0.18,
    });
    const oratoryPortalMesh = new THREE.Mesh(oratoryPortalGeo, oratoryPortalMat);
    grp.add(oratoryPortalMesh);
    this.registerFineDetail(oratoryPortalMesh, ox, oz, 900);
    this.disposables.push(oratoryPortalGeo, oratoryPortalMat);

    // DC 3: Standing-seam mottled verdigris copper dome (r = 19.5 m, y = 64..92 m)
    const domeGeo = scaleUVs(
      new THREE.SphereGeometry(19.5, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52),
      10,
      3.5,
    );
    domeGeo.scale(1, 28 / 19.5, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x52947f,
      roughness: 0.48,
      metalness: 0.38,
    });
    this.applyCopperPbr(domeMat, 0.76);
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.position.set(0, 64, -2);
    grp.add(domeMesh);

    // DC 4: Lit lantern cupola + rooftop cross (y = 92..104 m, apex ~269 m ASL)
    const lanternParts: THREE.BufferGeometry[] = [];
    const lanternBase = new THREE.CylinderGeometry(4.2, 4.6, 7.2, 12);
    lanternBase.translate(0, 95.2, -2);
    lanternParts.push(lanternBase);
    const lanternCap = new THREE.ConeGeometry(4.4, 3.0, 12);
    lanternCap.translate(0, 100.3, -2);
    lanternParts.push(lanternCap);
    const crossMast = new THREE.BoxGeometry(0.9, 5.2, 0.9);
    crossMast.translate(0, 102.6, -2);
    lanternParts.push(crossMast);
    const crossArm = new THREE.BoxGeometry(3.2, 0.9, 0.9);
    crossArm.translate(0, 103.4, -2);
    lanternParts.push(crossArm);

    const lanternGeo = mergeGeometries(lanternParts);
    grp.add(new THREE.Mesh(lanternGeo, this.oratoryLanternMat));

    this.disposables.push(hillGeo, stoneGeo, stoneMat, domeGeo, domeMat, lanternGeo);
    this.root.add(grp);
  }

  /**
   * 7. Jacques-Cartier Bridge (Pont Jacques-Cartier)
   * Main steel cantilever arch span at (2050.7, -1867.5), rotY = -0.2474 rad,
   * real 334.4 m main span + 2×128 m anchor arms (590.4 m cantilever), deck at y=50 m,
   * towers peaking at y=104 m, twin granite/concrete piers & sloped approaches.
   * ≤ 4 draw calls: masonry piers, steel truss superstructure, roadway deck, LED accents.
   */
  private buildJacquesCartierBridge(): void {
    const midX = 2050.7;
    const midZ = -1867.5;
    const mainRotY = -0.2474;
    const deckY = 50.0;
    const deckW = 22.0;
    const trussHalfZ = 11.4;

    const bridgeRoot = new THREE.Group();
    bridgeRoot.position.set(midX, 0, midZ);

    // Local transform matching the main cantilever span axis
    const mainMat = new THREE.Matrix4().makeRotationY(mainRotY);
    const toWorldLocal = (x: number, y: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(x, y, z).applyMatrix4(mainMat);

    // Real main span upper chord profile: anchor arms -> 104 m towers -> 66 m midspan curve
    const getUpperY = (s: number): number => {
      const a = Math.abs(s);
      if (a <= 167.2) {
        // Suspended main span parabolic sweep dipping to 66 m at s=0
        const t = a / 167.2;
        return 66.0 + 38.0 * (t * t);
      }
      // Anchor arm descending cleanly from tower peak (104 m) to anchor pier (62 m)
      const t = Math.min(1, (a - 167.2) / 128.0);
      return 104.0 - 42.0 * Math.pow(t, 0.85);
    };

    // Subtle under-deck cantilever arch silhouette beneath deckY
    const getLowerY = (s: number): number => {
      const a = Math.abs(s);
      if (a <= 167.2) {
        const t = a / 167.2;
        return 46.5 - 15.5 * Math.pow(t, 2.2);
      }
      const t = Math.min(1, (a - 167.2) / 128.0);
      return 31.0 + 16.0 * t;
    };

    // DC 1: Granite/concrete masonry piers (Piers 23, 24, 25, 26 + approach bents)
    const pierParts: THREE.BufferGeometry[] = [];
    const addTwinPier = (center: THREE.Vector3, topY: number, rotY: number, heavy: boolean): void => {
      const pm = new THREE.Matrix4().makeRotationY(rotY);
      const shaftW = heavy ? 11.5 : 5.5;
      const shaftD = heavy ? 9.5 : 4.5;
      const spacing = heavy ? 11.4 : 9.0;

      for (const side of [-1, 1]) {
        const off = new THREE.Vector3(0, topY * 0.5, side * spacing).applyMatrix4(pm);
        const shaft = new THREE.BoxGeometry(shaftW, topY, shaftD);
        shaft.rotateY(rotY);
        shaft.translate(center.x + off.x, off.y, center.z + off.z);
        pierParts.push(shaft);
      }

      // Solid masonry base plinth / cutwater in river water (y = 0..10 m)
      const base = new THREE.BoxGeometry(shaftW + 3.0, Math.min(10, topY * 0.3), spacing * 2 + shaftD + 2.0);
      base.rotateY(rotY);
      base.translate(center.x, Math.min(5, topY * 0.15), center.z);
      pierParts.push(base);

      // Transverse cross-cap beam directly below deck
      const cap = new THREE.BoxGeometry(shaftW * 0.82, 3.6, spacing * 2 + shaftD * 0.7);
      cap.rotateY(rotY);
      cap.translate(center.x, topY - 1.8, center.z);
      pierParts.push(cap);
    };

    const mainStations = [-295.2, -167.2, 167.2, 295.2];
    for (const s of mainStations) {
      const p = toWorldLocal(s, 0, 0);
      addTwinPier(p, deckY - 0.6, mainRotY, Math.abs(s) < 200);
    }

    // Approach coordinates relative to bridgeRoot (midX, 0, midZ)
    const westEndX = 1327.4;
    const westEndZ = -2181.5;
    const eastEndX = 3569.1;
    const eastEndZ = -1859.8;
    const pWestEnd = new THREE.Vector3(
      westEndX - midX,
      this.terrain.getHeight(westEndX, westEndZ) + 0.08,
      westEndZ - midZ,
    );
    const p23 = toWorldLocal(-295.2, deckY, 0);
    const p26 = toWorldLocal(295.2, deckY, 0);
    const pEastMid = new THREE.Vector3(2596.7 - midX, 38.0, -1743.7 - midZ);
    const pEastEnd = new THREE.Vector3(
      eastEndX - midX,
      this.terrain.getHeight(eastEndX, eastEndZ) + 0.08,
      eastEndZ - midZ,
    );

    const westRot = -Math.atan2(p23.z - pWestEnd.z, p23.x - pWestEnd.x);
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const pt = new THREE.Vector3().lerpVectors(pWestEnd, p23, t);
      addTwinPier(new THREE.Vector3(pt.x, 0, pt.z), pt.y - 0.6, westRot, false);
    }

    const east1Rot = -Math.atan2(pEastMid.z - p26.z, pEastMid.x - p26.x);
    addTwinPier(
      new THREE.Vector3(pEastMid.x, 0, pEastMid.z),
      pEastMid.y - 0.6,
      east1Rot,
      false,
    );

    const east2Rot = 0.1188;
    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const pt = new THREE.Vector3().lerpVectors(pEastMid, pEastEnd, t);
      addTwinPier(new THREE.Vector3(pt.x, 0, pt.z), pt.y - 0.6, east2Rot, false);
    }

    const pierGeo = mergeGeometries(pierParts);
    const pierMat = new THREE.MeshStandardMaterial({
      color: 0xa6a197,
      roughness: 0.9,
      metalness: 0.04,
    });
    bridgeRoot.add(new THREE.Mesh(pierGeo, pierMat));

    // DC 2: Steel cantilever truss superstructure (towers, parabolic chords, diagonals, sway bracing)
    const steelParts: THREE.BufferGeometry[] = [];
    const ledParts: THREE.BufferGeometry[] = [];
    const panelStations = [
      -295.2, -263.2, -231.2, -199.2, -167.2, -133.8, -100.3, -66.9, -33.4, 0,
      33.4, 66.9, 100.3, 133.8, 167.2, 199.2, 231.2, 263.2, 295.2,
    ];

    for (const side of [-1, 1]) {
      const z = side * trussHalfZ;
      for (let i = 0; i < panelStations.length; i++) {
        const s = panelStations[i];
        const yTop = getUpperY(s);
        const yBot = getLowerY(s);
        const isTower = Math.abs(Math.abs(s) - 167.2) < 1;

        // Vertical post (beefed up for iconic main cantilever towers!)
        const pTop = toWorldLocal(s, yTop, z);
        const pBot = toWorldLocal(s, yBot, z);
        steelParts.push(makeBeam(pBot, pTop, isTower ? 3.2 : 1.15, isTower ? 3.0 : 1.0));
        if (isTower) {
          ledParts.push(
            makeBeam(
              toWorldLocal(s, yBot + 10, z + side * 2.2),
              toWorldLocal(s, yTop + 2.0, z + side * 2.2),
              3.4,
              2.6,
            ),
          );
        }

        if (i < panelStations.length - 1) {
          const sNext = panelStations[i + 1];
          const yTopN = getUpperY(sNext);
          const yBotN = getLowerY(sNext);
          const pTopN = toWorldLocal(sNext, yTopN, z);
          const pBotN = toWorldLocal(sNext, yBotN, z);
          const pDeck = toWorldLocal(s, deckY, z);
          const pDeckN = toWorldLocal(sNext, deckY, z);

          // Upper parabolic chord + lower cantilever chord
          steelParts.push(makeBeam(pTop, pTopN, 1.85, 1.7));
          steelParts.push(makeBeam(pBot, pBotN, 1.45, 1.4));

          // Moment Factory "Connexions vivantes" bold LED ribbons (visible 2 km across river from Old Port!)
          ledParts.push(
            makeBeam(
              toWorldLocal(s, yTop + 0.6, z + side * 1.35),
              toWorldLocal(sNext, yTopN + 0.6, z + side * 1.35),
              3.2,
              2.8,
            ),
          );
          ledParts.push(
            makeBeam(
              toWorldLocal(s, deckY + 0.8, z + side * 1.35),
              toWorldLocal(sNext, deckY + 0.8, z + side * 1.35),
              2.4,
              2.2,
            ),
          );

          // Warren/Pratt diagonal steel bracing above and below deck
          if (i % 2 === 0) {
            steelParts.push(makeBeam(pDeck, pTopN, 0.9, 0.9));
            steelParts.push(makeBeam(pBot, pDeckN, 0.85, 0.85));
          } else {
            steelParts.push(makeBeam(pTop, pDeckN, 0.9, 0.9));
            steelParts.push(makeBeam(pDeck, pBotN, 0.85, 0.85));
          }
        }
      }
    }

    // Overhead portal cross-bracing between left & right truss planes
    for (let i = 0; i < panelStations.length; i++) {
      const s = panelStations[i];
      const yTop = getUpperY(s);
      const isTower = Math.abs(Math.abs(s) - 167.2) < 1;
      const pL = toWorldLocal(s, yTop, -trussHalfZ);
      const pR = toWorldLocal(s, yTop, trussHalfZ);
      steelParts.push(makeBeam(pL, pR, isTower ? 2.4 : 1.05, isTower ? 2.2 : 0.95));

      if (isTower) {
        // Double portal cross-beam and X-bracing at the two main river towers
        const yMid = 78.0;
        const mL = toWorldLocal(s, yMid, -trussHalfZ);
        const mR = toWorldLocal(s, yMid, trussHalfZ);
        steelParts.push(makeBeam(mL, mR, 1.9, 1.7));
        steelParts.push(makeBeam(mL, pR, 1.1, 1.0));
        steelParts.push(makeBeam(mR, pL, 1.1, 1.0));
        ledParts.push(
          makeBeam(
            toWorldLocal(s, yTop + 0.4, -trussHalfZ),
            toWorldLocal(s, yTop + 0.4, trussHalfZ),
            0.55,
            0.55,
          ),
        );
      }
    }

    const steelGeo = mergeGeometries(steelParts);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x5c6872,
      metalness: 0.72,
      roughness: 0.42,
      envMapIntensity: 1.25,
    });
    bridgeRoot.add(new THREE.Mesh(steelGeo, steelMat));

    // DC 3: Roadway decks (main cantilever + west/east approach viaducts + sloped aprons to grade)
    const westDir = new THREE.Vector3(pWestEnd.x - p23.x, 0, pWestEnd.z - p23.z).normalize();
    const westApronX = westEndX + westDir.x * 28.0;
    const westApronZ = westEndZ + westDir.z * 28.0;
    const pWestApron = new THREE.Vector3(
      westApronX - midX,
      this.terrain.getHeight(westApronX, westApronZ) - 0.15,
      westApronZ - midZ,
    );
    const eastDir = new THREE.Vector3(pEastEnd.x - pEastMid.x, 0, pEastEnd.z - pEastMid.z).normalize();
    const eastApronX = eastEndX + eastDir.x * 28.0;
    const eastApronZ = eastEndZ + eastDir.z * 28.0;
    const pEastApron = new THREE.Vector3(
      eastApronX - midX,
      this.terrain.getHeight(eastApronX, eastApronZ) - 0.15,
      eastApronZ - midZ,
    );
    const deckParts: THREE.BufferGeometry[] = [
      makeDeckSpan(toWorldLocal(-295.2, deckY, 0), toWorldLocal(295.2, deckY, 0), deckW, 1.8),
      makeDeckSpan(pWestApron, pWestEnd, deckW * 0.92, 1.6),
      makeDeckSpan(pWestEnd, p23, deckW * 0.92, 1.6),
      makeDeckSpan(p26, pEastMid, deckW * 0.92, 1.6),
      makeDeckSpan(pEastMid, pEastEnd, deckW * 0.9, 1.6),
      makeDeckSpan(pEastEnd, pEastApron, deckW * 0.9, 1.6),
    ];
    const deckGeo = mergeGeometries(deckParts);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x525962,
      roughness: 0.86,
      metalness: 0.08,
    });
    bridgeRoot.add(new THREE.Mesh(deckGeo, deckMat));

    // DC 4: "Living Connections" LED truss accent strips
    const ledGeo = mergeGeometries(ledParts);
    bridgeRoot.add(new THREE.Mesh(ledGeo, this.bridgeLedMat));

    this.disposables.push(pierGeo, pierMat, steelGeo, steelMat, deckGeo, deckMat, ledGeo);
    this.root.add(bridgeRoot);
  }

  /**
   * 8. Lachine Canal Waterfront Suite (single source of truth from `./lachineCanal`):
   * - Exact 16-point zero-building centerline (`[-308, 2672]` -> `[975, 1542]`, `z <= 2680`)
   * - Continuous shimmering turquoise-blue waterway ribbon (5-point `max + 0.22 m` water height)
   * - Subdivided emerald-green canal park bank strips (`~9 m × 5.5 m`, `polygonOffset: false`)
   * - Dressed Montreal greystone retaining walls + western headwall + clean gaps at Écluse
   *   Saint-Gabriel (`±17.5 m`), Pont / Rue Wellington (`±11.5 m`), and Rue des Seigneurs (`±6 m`)
   * - Flush Écluse Saint-Gabriel historic timber mitre lock chamber `(266, 2085)` (`lockHalfW = st.hw`)
   * - Terrain-grounded twin-pier arched footbridges matching `evaluateArchedBridgeLocalDeckY`:
   *   Passerelle des Seigneurs / Hall `(342, 2036)` & Pont / Passerelle Wellington `(832, 1638)`
   * - 10 colorful bobbing kayaks & pedal boats, 14 grassy-bank picnic blankets, 2-segment bistro lights
   * - Relocated Marché Atwater Art-Deco 38 m green-copper clock tower at `(-655, 2660)`
   */
  private buildLachineCanal(): void {
    const stations: LachineCanalStation[] = buildLachineCanalStations(this.terrain);
    this.canalStationsCache = stations;
    const segCount = stations.length - 1;

    // 1. Continuous shimmering turquoise-blue Fresnel-reflective Lachine Canal waterway ribbon
    const waterPos = new Float32Array(segCount * 6 * 3);
    const waterNorm = new Float32Array(segCount * 6 * 3);
    const waterUv = new Float32Array(segCount * 6 * 2);
    let wp = 0;
    let wu = 0;
    const pushWVert = (x: number, y: number, z: number, u: number, v: number): void => {
      waterPos[wp] = x;
      waterPos[wp + 1] = y;
      waterPos[wp + 2] = z;
      waterNorm[wp] = 0;
      waterNorm[wp + 1] = 1;
      waterNorm[wp + 2] = 0;
      wp += 3;
      waterUv[wu] = u;
      waterUv[wu + 1] = v;
      wu += 2;
    };

    for (let i = 0; i < segCount; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      const laX = a.x - a.nx * a.hw;
      const laZ = a.z - a.nz * a.hw;
      const raX = a.x + a.nx * a.hw;
      const raZ = a.z + a.nz * a.hw;
      const lbX = b.x - b.nx * b.hw;
      const lbZ = b.z - b.nz * b.hw;
      const rbX = b.x + b.nx * b.hw;
      const rbZ = b.z + b.nz * b.hw;
      const va = a.dist / 36;
      const vb = b.dist / 36;

      // CCW upward (+Y) facing ribbon quad
      pushWVert(laX, a.y, laZ, 0, va);
      pushWVert(raX, a.y, raZ, 1, va);
      pushWVert(lbX, b.y, lbZ, 0, vb);

      pushWVert(raX, a.y, raZ, 1, va);
      pushWVert(rbX, b.y, rbZ, 1, vb);
      pushWVert(lbX, b.y, lbZ, 0, vb);
    }

    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.BufferAttribute(waterPos, 3));
    waterGeo.setAttribute('normal', new THREE.BufferAttribute(waterNorm, 3));
    waterGeo.setAttribute('uv', new THREE.BufferAttribute(waterUv, 2));
    waterGeo.computeBoundingSphere();
    const waterMesh = new THREE.Mesh(waterGeo, this.canalWaterMat);
    waterMesh.receiveShadow = true;
    this.root.add(waterMesh);
    this.disposables.push(waterGeo);

    // 1b. Subdivided emerald-green grassy linear park strips (~9m × 5.5m grid, +0.055m below asphalt)
    {
      const longSteps = 2;
      const transSteps = 3;
      const wellingtonBridgeS = projectPointOntoCanalArcLength(stations, 832.0, 1638.0);
      const wellingtonRoadS = projectPointOntoCanalArcLength(stations, 830.6, 1639.0);
      const getBankWidth = (hw: number): number => {
        if (hw <= 6.0) return 4.0;
        if (hw >= 14.0) return 16.5;
        return 4.0 + ((hw - 6.0) / 8.0) * (16.5 - 4.0);
      };

      const maxVerts = Math.max(1, segCount - 1) * 2 * longSteps * transSteps * 6;
      const bankPos = new Float32Array(maxVerts * 3);
      const bankNorm = new Float32Array(maxVerts * 3);
      const bankUv = new Float32Array(maxVerts * 2);
      let bp = 0;
      let bu = 0;
      const pushBVert = (x: number, y: number, z: number): void => {
        bankPos[bp] = x;
        bankPos[bp + 1] = y;
        bankPos[bp + 2] = z;
        bankNorm[bp] = 0;
        bankNorm[bp + 1] = 1;
        bankNorm[bp + 2] = 0;
        bp += 3;
        bankUv[bu] = x / 14;
        bankUv[bu + 1] = z / 14;
        bu += 2;
      };

      const sampleBankPoint = (
        a: LachineCanalStation,
        b: LachineCanalStation,
        u: number,
        side: number,
        v: number,
      ): [number, number, number] => {
        const cx = a.x + (b.x - a.x) * u;
        const cz = a.z + (b.z - a.z) * u;
        const hw = a.hw + (b.hw - a.hw) * u;
        let nx = a.nx + (b.nx - a.nx) * u;
        let nz = a.nz + (b.nz - a.nz) * u;
        const nLen = Math.hypot(nx, nz) || 1;
        nx /= nLen;
        nz /= nLen;
        const stripW = getBankWidth(hw);
        const offInner = side * (hw + 1.2);
        const offOuter = side * (hw + 1.2 + stripW);
        const sMin = Math.min(offInner, offOuter);
        const sMax = Math.max(offInner, offOuter);
        const off = sMin + (sMax - sMin) * v;
        const px = cx + nx * off;
        const pz = cz + nz * off;
        const py = this.terrain.getHeight(px, pz) + 0.055;
        return [px, py, pz];
      };

      for (let i = 0; i < segCount - 1; i++) {
        const a = stations[i];
        const b = stations[i + 1];
        for (let lu = 0; lu < longSteps; lu++) {
          const u0 = lu / longSteps;
          const u1 = (lu + 1) / longSteps;
          const uMid = (u0 + u1) * 0.5;
          const midS = a.dist + (b.dist - a.dist) * uMid;
          const midX = a.x + (b.x - a.x) * uMid;
          const midZ = a.z + (b.z - a.z) * uMid;
          // Skip emerald grass across the Rue Wellington road crossing corridor (±12m)
          if (
            Math.abs(midS - wellingtonBridgeS) < 12.0 ||
            Math.abs(midS - wellingtonRoadS) < 12.0 ||
            Math.hypot(midX - 832.0, midZ - 1638.0) < 12.0
          ) {
            continue;
          }

          for (const side of [-1, 1]) {
            for (let lv = 0; lv < transSteps; lv++) {
              const v0 = lv / transSteps;
              const v1 = (lv + 1) / transSteps;
              const p00 = sampleBankPoint(a, b, u0, side, v0);
              const p01 = sampleBankPoint(a, b, u0, side, v1);
              const p10 = sampleBankPoint(a, b, u1, side, v0);
              const p11 = sampleBankPoint(a, b, u1, side, v1);

              // CCW upward (+Y) triangles (v increases along +N, u increases along +T)
              pushBVert(p00[0], p00[1], p00[2]);
              pushBVert(p01[0], p01[1], p01[2]);
              pushBVert(p10[0], p10[1], p10[2]);

              pushBVert(p01[0], p01[1], p01[2]);
              pushBVert(p11[0], p11[1], p11[2]);
              pushBVert(p10[0], p10[1], p10[2]);
            }
          }
        }
      }

      const bankGeo = new THREE.BufferGeometry();
      bankGeo.setAttribute('position', new THREE.BufferAttribute(bankPos.subarray(0, bp), 3));
      bankGeo.setAttribute('normal', new THREE.BufferAttribute(bankNorm.subarray(0, bp), 3));
      bankGeo.setAttribute('uv', new THREE.BufferAttribute(bankUv.subarray(0, bu), 2));
      bankGeo.computeBoundingSphere();
      const bankMesh = new THREE.Mesh(bankGeo, this.canalParkMat);
      bankMesh.receiveShadow = true;
      this.root.add(bankMesh);
      this.disposables.push(bankGeo);
    }

    // 2. Dressed Montreal greystone canal retaining walls + western headwall + clean bridge/lock gaps
    const stoneWallParts: THREE.BufferGeometry[] = [];
    const stoneCopingParts: THREE.BufferGeometry[] = [];
    const canalIronParts: THREE.BufferGeometry[] = [];

    // Close the western terminus cleanly at stations[0] so the canal doesn't end in an open knife-edge
    {
      const st0 = stations[0];
      const hw0 = st0.hw + 0.6;
      const pL = new THREE.Vector3(st0.x - st0.nx * hw0, st0.y + 1.04, st0.z - st0.nz * hw0);
      const pR = new THREE.Vector3(st0.x + st0.nx * hw0, st0.y + 1.04, st0.z + st0.nz * hw0);
      stoneWallParts.push(makeDeckSpan(pL, pR, 1.15, 1.26));
      stoneCopingParts.push(
        makeDeckSpan(
          new THREE.Vector3(pL.x, st0.y + 1.22, pL.z),
          new THREE.Vector3(pR.x, st0.y + 1.22, pR.z),
          1.4,
          0.22,
        ),
      );
    }

    // Exact arc-length wall exclusion intervals: Écluse Saint-Gabriel (±17.5m), Pont/Rue Wellington (±11.5m), Rue des Seigneurs (±6m)
    const rawWallGaps: Array<{ start: number; end: number }> = [];
    {
      const lockS = projectPointOntoCanalArcLength(
        stations,
        ECLUSE_SAINT_GABRIEL.x,
        ECLUSE_SAINT_GABRIEL.z,
      );
      rawWallGaps.push({
        start: lockS - ECLUSE_SAINT_GABRIEL.wallGapRadiusM,
        end: lockS + ECLUSE_SAINT_GABRIEL.wallGapRadiusM,
      });

      const seigneursCrossS = projectPointOntoCanalArcLength(stations, 142.0, 2180.0);
      rawWallGaps.push({ start: seigneursCrossS - 6.0, end: seigneursCrossS + 6.0 });

      for (const b of LACHINE_CANAL_BRIDGES) {
        if (!b.pauseVisualWall) continue;
        const bs = projectPointOntoCanalArcLength(stations, b.x, b.z);
        rawWallGaps.push({ start: bs - 11.5, end: bs + 11.5 });
      }
      rawWallGaps.sort((g0, g1) => g0.start - g1.start);
    }

    const mergedWallGaps: Array<{ start: number; end: number }> = [];
    for (const g of rawWallGaps) {
      const prev = mergedWallGaps[mergedWallGaps.length - 1];
      if (prev && g.start <= prev.end + 0.1) {
        prev.end = Math.max(prev.end, g.end);
      } else {
        mergedWallGaps.push({ start: g.start, end: g.end });
      }
    }

    const lerpCanalPt = (
      a: LachineCanalStation,
      b: LachineCanalStation,
      t: number,
      side: number,
    ): { x: number; y: number; z: number } => {
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const y = a.y + (b.y - a.y) * t;
      const hw = a.hw + (b.hw - a.hw) * t;
      let nx = a.nx + (b.nx - a.nx) * t;
      let nz = a.nz + (b.nz - a.nz) * t;
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;
      const off = side * (hw + 0.6);
      return { x: x + nx * off, y, z: z + nz * off };
    };

    for (let i = 0; i < segCount - 1; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      const segSpan = b.dist - a.dist;
      if (segSpan <= 1e-4) continue;

      // Subtract merged exclusion gaps from [a.dist, b.dist] so wall cuts land flush at lock & bridges
      let spans: Array<[number, number]> = [[a.dist, b.dist]];
      for (const gap of mergedWallGaps) {
        if (gap.end <= a.dist || gap.start >= b.dist) continue;
        const nextSpans: Array<[number, number]> = [];
        for (const [s0, s1] of spans) {
          if (gap.end <= s0 || gap.start >= s1) {
            nextSpans.push([s0, s1]);
          } else {
            if (gap.start > s0) nextSpans.push([s0, gap.start]);
            if (gap.end < s1) nextSpans.push([gap.end, s1]);
          }
        }
        spans = nextSpans;
        if (spans.length === 0) break;
      }

      for (const [s0, s1] of spans) {
        if (s1 - s0 < 0.25) continue;
        const t0 = (s0 - a.dist) / segSpan;
        const t1 = (s1 - a.dist) / segSpan;
        for (const side of [-1, 1]) {
          const w0 = lerpCanalPt(a, b, t0, side);
          const w1 = lerpCanalPt(a, b, t1, side);
          const p0 = new THREE.Vector3(w0.x, w0.y + 1.04, w0.z);
          const p1 = new THREE.Vector3(w1.x, w1.y + 1.04, w1.z);
          stoneWallParts.push(makeDeckSpan(p0, p1, 1.15, 1.26));

          const c0 = new THREE.Vector3(w0.x, w0.y + 1.22, w0.z);
          const c1 = new THREE.Vector3(w1.x, w1.y + 1.22, w1.z);
          stoneCopingParts.push(makeDeckSpan(c0, c1, 1.4, 0.22));

          // Historic cast-iron canal mooring bollards every other station when station start is clear
          if (i % 2 === 0 && t0 <= 0.001) {
            const bol = new THREE.CylinderGeometry(0.18, 0.24, 0.68, 8);
            bol.translate(w0.x, w0.y + 1.56, w0.z);
            canalIronParts.push(bol);
            const cap = new THREE.CylinderGeometry(0.24, 0.18, 0.14, 8);
            cap.translate(w0.x, w0.y + 1.93, w0.z);
            canalIronParts.push(cap);
          }
        }
      }
    }

    const greystoneMat = new THREE.MeshStandardMaterial({
      color: 0x9b978e,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.stonePbrTargets.push({ mat: greystoneMat, normalScale: 0.65 });
    const copingMat = new THREE.MeshStandardMaterial({
      color: 0xb1ada3,
      roughness: 0.84,
      metalness: 0.05,
    });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: 0x262b31,
      roughness: 0.52,
      metalness: 0.72,
    });

    const wallGeo = assignBoxUVs(mergeGeometries(stoneWallParts), 4.5);
    const copingGeo = mergeGeometries(stoneCopingParts);
    const wallMesh = new THREE.Mesh(wallGeo, greystoneMat);
    wallMesh.receiveShadow = true;
    const copingMesh = new THREE.Mesh(copingGeo, copingMat);
    this.root.add(wallMesh, copingMesh);
    this.disposables.push(wallGeo, copingGeo, greystoneMat, copingMat, darkIronMat);

    // 3. Écluse Saint-Gabriel (Historic Timber Lock Gates) flush on canal centerline (266.0, 2085.0)
    {
      const st = sampleLachineCanalNearest(
        ECLUSE_SAINT_GABRIEL.x,
        ECLUSE_SAINT_GABRIEL.z,
        stations,
      );
      const lockGrp = new THREE.Group();
      lockGrp.position.set(st.centerX, st.waterY, st.centerZ);
      // Local +X runs downstream along canal tangent (tx, tz); local +Z runs across canal (nx, nz)
      lockGrp.rotation.y = -Math.atan2(st.tz, st.tx);

      const lockStoneParts: THREE.BufferGeometry[] = [];
      const timberParts: THREE.BufferGeometry[] = [];
      const lockIronParts: THREE.BufferGeometry[] = [];
      const lockHalfW = st.hw; // Inner water face sits 100% flush with ±st.hw canal walls
      const pierLen = ECLUSE_SAINT_GABRIEL.wallGapRadiusM * 2; // 35.0m matches ±17.5m wall gap flush!

      // Massive dressed-stone lock chamber piers framing both banks (inner face flush at ±lockHalfW)
      for (const side of [-1, 1]) {
        const pier = new THREE.BoxGeometry(pierLen, 2.3, 4.8);
        pier.translate(0, 0.95, side * (lockHalfW + 2.4));
        lockStoneParts.push(pier);

        const cap = new THREE.BoxGeometry(pierLen + 0.6, 0.35, 5.3);
        cap.translate(0, 2.18, side * (lockHalfW + 2.4));
        lockStoneParts.push(cap);
      }

      // Twin V-shaped historic dark-oak mitre lock gates anchored flush to the pier faces (±lockHalfW)
      for (const gateX of [-12.0, 12.0]) {
        const mitreApexX = gateX - 5.2; // Chevron pointing upstream against water pressure
        for (const side of [-1, 1]) {
          const hinge = new THREE.Vector3(gateX, 0, side * lockHalfW);
          const apex = new THREE.Vector3(mitreApexX, 0, 0);
          const leafVec = new THREE.Vector3().subVectors(apex, hinge);
          const leafLen = leafVec.length();
          const leafYaw = -Math.atan2(leafVec.z, leafVec.x);
          const mid = new THREE.Vector3().addVectors(hinge, apex).multiplyScalar(0.5);

          // Heavy oak timber leaf wall
          const leaf = new THREE.BoxGeometry(leafLen, 2.55, 0.72);
          leaf.rotateY(leafYaw);
          leaf.translate(mid.x, 1.15, mid.z);
          timberParts.push(leaf);

          // Top wooden lock-keeper footwalk deck
          const walk = new THREE.BoxGeometry(leafLen, 0.16, 1.35);
          walk.rotateY(leafYaw);
          walk.translate(mid.x, 2.5, mid.z);
          timberParts.push(walk);

          // Iconic cantilevered balance beam extending past the hinge onto the stone pier
          const beamDir = leafVec.clone().normalize();
          const beamOuter = hinge.clone().addScaledVector(beamDir, -7.2);
          beamOuter.y = 3.05;
          const beamInner = hinge.clone().addScaledVector(beamDir, 2.6);
          beamInner.y = 2.65;
          timberParts.push(makeBeam(beamOuter, beamInner, 0.42, 0.48));

          // Forged-iron hinge straps, sluice cranks & walkway railings
          lockIronParts.push(
            makeBeam(
              new THREE.Vector3(hinge.x, 0.4, hinge.z),
              new THREE.Vector3(hinge.x, 2.9, hinge.z),
              0.3,
              0.3,
            ),
          );
          const rail0 = new THREE.Vector3(hinge.x, 3.35, hinge.z);
          const rail1 = new THREE.Vector3(apex.x, 3.35, apex.z);
          lockIronParts.push(makeBeam(rail0, rail1, 0.08, 0.08));
          // Vertical sluice-gate crank rod at mid-leaf
          lockIronParts.push(
            makeBeam(
              new THREE.Vector3(mid.x, 2.5, mid.z),
              new THREE.Vector3(mid.x, 3.65, mid.z),
              0.12,
              0.12,
            ),
          );
          const wheel = new THREE.TorusGeometry(0.32, 0.06, 6, 12);
          wheel.translate(mid.x, 3.65, mid.z);
          lockIronParts.push(wheel);
        }
      }

      const timberMat = new THREE.MeshStandardMaterial({
        color: 0x3f2d21,
        roughness: 0.9,
        metalness: 0.05,
      });
      const lsGeo = assignBoxUVs(mergeGeometries(lockStoneParts), 4.5);
      const ltGeo = mergeGeometries(timberParts);
      const liGeo = mergeGeometries(lockIronParts);
      lockGrp.add(
        new THREE.Mesh(lsGeo, greystoneMat),
        new THREE.Mesh(ltGeo, timberMat),
        new THREE.Mesh(liGeo, darkIronMat),
      );
      this.root.add(lockGrp);
      this.registerFineDetail(lockGrp, ECLUSE_SAINT_GABRIEL.x, ECLUSE_SAINT_GABRIEL.z, 900);
      this.disposables.push(lsGeo, ltGeo, liGeo, timberMat);
    }

    // 4. Twin-Pier Terrain-Grounded Arched Footbridges matching `evaluateArchedBridgeLocalDeckY`
    const buildCanalFootbridge = (
      spec: CanalBridgeSpec,
      style: {
        archHex: number;
        secondaryHex: number;
        deckHex: number;
        hangingLanterns: boolean;
      },
    ): void => {
      const st = sampleLachineCanalNearest(spec.x, spec.z, stations);
      const halfSpan = st.hw + 4.25; // Matches `lachineCanal.ts` getFootbridgeFrames() verbatim
      const span = halfSpan * 2;
      const deckClearance = spec.deckClearanceM;
      const deckW = spec.deckWidthM;
      const halfW = deckW * 0.5;
      const archHeight = spec.archHeightM;

      const grp = new THREE.Group();
      grp.position.set(st.centerX, st.waterY, st.centerZ);
      // Local +X spans perpendicular across the canal along (nx, nz)
      grp.rotation.y = -Math.atan2(st.nz, st.nx);

      const archParts: THREE.BufferGeometry[] = [];
      const trimParts: THREE.BufferGeometry[] = [];
      const deckParts: THREE.BufferGeometry[] = [];
      const lightParts: THREE.BufferGeometry[] = [];

      const getDeckY = (u: number): number =>
        evaluateArchedBridgeLocalDeckY(Math.abs(u), halfSpan, deckClearance);

      // Parabolic bowstring arch profile
      const getArchY = (u: number): number => {
        const t = Math.min(1, Math.abs(u) / halfSpan);
        return 1.35 + (archHeight - 1.35) * (1 - t * t);
      };

      const steps = 14;
      const stepLen = span / steps;
      const endDeckY = getDeckY(halfSpan);

      // Twin flanking masonry piers (leaving the full deckW walkway 100% unobstructed!) + SOLID grounded approach abutments
      for (const end of [-1, 1]) {
        const tipDist = halfSpan + 11.0;
        const tipX = st.centerX + st.nx * end * tipDist;
        const tipZ = st.centerZ + st.nz * end * tipDist;
        const tipLocalY = this.terrain.getHeight(tipX, tipZ) + 0.04 - st.waterY;
        const baseEmbedY = Math.min(tipLocalY, -0.5) - 4.2;

        // Deeply embedded masonry bridge piers (never float above sloped canal banks!)
        const pierTopY = endDeckY + 0.7;
        const pierH = pierTopY - baseEmbedY;
        for (const side of [-1, 1]) {
          const pier = new THREE.BoxGeometry(3.8, pierH, 1.38);
          pier.translate(end * (halfSpan + 1.2), baseEmbedY + pierH * 0.5, side * (halfW + 0.75));
          trimParts.push(pier);
        }

        // Under-deck solid masonry support sill grounded deep into bank/canal bed
        const sillTopY = Math.max(0.4, endDeckY - 0.32);
        const sillH = sillTopY - baseEmbedY;
        const sill = new THREE.BoxGeometry(3.4, sillH, deckW + 0.5);
        sill.translate(end * (halfSpan + 1.2), baseEmbedY + sillH * 0.5, 0);
        trimParts.push(sill);

        // Solid tapered stone/concrete abutment wedge supporting the entire approach ramp down into terrain
        const uInner = end * halfSpan;
        const uOuter = end * tipDist;
        const wedgeShape = new THREE.Shape();
        const xA = Math.min(uInner, uOuter);
        const xB = Math.max(uInner, uOuter);
        const yTopA = end > 0 ? endDeckY - 0.12 : tipLocalY - 0.08;
        const yTopB = end > 0 ? tipLocalY - 0.08 : endDeckY - 0.12;
        wedgeShape.moveTo(xA, baseEmbedY);
        wedgeShape.lineTo(xB, baseEmbedY);
        wedgeShape.lineTo(xB, yTopB);
        wedgeShape.lineTo(xA, yTopA);
        wedgeShape.closePath();
        const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
          depth: deckW + 0.24,
          bevelEnabled: false,
        });
        wedgeGeo.translate(0, 0, -(deckW + 0.24) * 0.5);
        trimParts.push(wedgeGeo);

        // Terrain-grounded approach ramp deck down to bank path (exact match to sampleLachineBridgeDeckY)
        deckParts.push(
          makeDeckSpan(
            new THREE.Vector3(end * halfSpan, endDeckY, 0),
            new THREE.Vector3(end * tipDist, tipLocalY, 0),
            deckW,
            0.38,
          ),
        );
        for (const side of [-1, 1]) {
          const z = side * halfW;
          trimParts.push(
            makeBeam(
              new THREE.Vector3(end * halfSpan, endDeckY + 1.15, z),
              new THREE.Vector3(end * tipDist, tipLocalY + 1.15, z),
              0.1,
              0.1,
            ),
          );
          trimParts.push(
            makeBeam(
              new THREE.Vector3(end * tipDist, tipLocalY, z),
              new THREE.Vector3(end * tipDist, tipLocalY + 1.15, z),
              0.12,
              0.12,
            ),
          );
          // Mid-ramp intermediate railing stanchion
          const midU = end * (halfSpan + 5.5);
          const midY = (endDeckY + tipLocalY) * 0.5;
          trimParts.push(
            makeBeam(
              new THREE.Vector3(midU, midY, z),
              new THREE.Vector3(midU, midY + 1.15, z),
              0.1,
              0.1,
            ),
          );
        }
      }

      for (let i = 0; i < steps; i++) {
        const u0 = -halfSpan + i * stepLen;
        const u1 = u0 + stepLen;
        const d0 = getDeckY(u0);
        const d1 = getDeckY(u1);
        const a0 = getArchY(u0);
        const a1 = getArchY(u1);

        // Timber/asphalt pedestrian walkway deck span
        deckParts.push(
          makeDeckSpan(new THREE.Vector3(u0, d0, 0), new THREE.Vector3(u1, d1, 0), deckW, 0.42),
        );

        for (const side of [-1, 1]) {
          const z = side * halfW;
          const zArch = side * (halfW + 0.22);

          // Twin parabolic main steel arch ribs
          archParts.push(
            makeBeam(
              new THREE.Vector3(u0, a0, zArch),
              new THREE.Vector3(u1, a1, zArch),
              0.52,
              0.46,
            ),
          );
          // Lower chord deck girder & safety handrail
          trimParts.push(
            makeBeam(
              new THREE.Vector3(u0, d0 - 0.12, z),
              new THREE.Vector3(u1, d1 - 0.12, z),
              0.28,
              0.36,
            ),
          );
          trimParts.push(
            makeBeam(
              new THREE.Vector3(u0, d0 + 1.15, z),
              new THREE.Vector3(u1, d1 + 1.15, z),
              0.1,
              0.1,
            ),
          );

          // Vertical & subtle diagonal truss hanger rods connecting arch to deck
          if (i > 0 && a0 > d0 + 0.35) {
            trimParts.push(
              makeBeam(
                new THREE.Vector3(u0, d0, zArch),
                new THREE.Vector3(u0, a0, zArch),
                0.14,
                0.14,
              ),
            );
            if (i < steps - 1 && a1 > d1 + 0.4) {
              trimParts.push(
                makeBeam(
                  new THREE.Vector3(u0, d0 + 0.1, zArch),
                  new THREE.Vector3(u1, a1 - 0.1, zArch),
                  0.09,
                  0.09,
                ),
              );
            }
          }

          // Glowing warm bollards (Seigneurs/Hall) or hanging lanterns (Wellington)
          if (i % 2 === 1) {
            if (style.hangingLanterns) {
              const post = new THREE.BoxGeometry(0.14, 2.75, 0.14);
              post.translate(u0, d0 + 1.38, z);
              trimParts.push(post);
              const lamp = new THREE.SphereGeometry(0.24, 8, 6);
              lamp.translate(u0, d0 + 2.8, z - side * 0.24);
              lightParts.push(lamp);
            } else {
              const bollardPost = new THREE.CylinderGeometry(0.11, 0.13, 0.95, 8);
              bollardPost.translate(u0, d0 + 0.48, z - side * 0.15);
              trimParts.push(bollardPost);
              const bollardGlow = new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8);
              bollardGlow.translate(u0, d0 + 1.05, z - side * 0.15);
              lightParts.push(bollardGlow);
            }
          }
        }

        // Overhead cross-portal bracing between arches across upper center
        if (i >= 3 && i <= steps - 3 && a0 > d0 + 2.8) {
          archParts.push(
            makeBeam(
              new THREE.Vector3(u0, a0, -(halfW + 0.22)),
              new THREE.Vector3(u0, a0, halfW + 0.22),
              0.32,
              0.32,
            ),
          );
          if (i < steps - 3) {
            archParts.push(
              makeBeam(
                new THREE.Vector3(u0, a0, -(halfW + 0.22)),
                new THREE.Vector3(u1, a1, halfW + 0.22),
                0.18,
                0.18,
              ),
            );
          }
        }
      }

      const archMat = new THREE.MeshStandardMaterial({
        color: style.archHex,
        roughness: 0.36,
        metalness: 0.56,
      });
      const trimMat = new THREE.MeshStandardMaterial({
        color: style.secondaryHex,
        roughness: 0.48,
        metalness: 0.58,
      });
      const deckMat = new THREE.MeshStandardMaterial({
        color: style.deckHex,
        roughness: 0.86,
        metalness: 0.04,
      });

      const aGeo = mergeGeometries(archParts);
      const tGeo = mergeGeometries(trimParts);
      const dGeo = mergeGeometries(deckParts);
      const lGeo = mergeGeometries(lightParts);
      grp.add(
        new THREE.Mesh(aGeo, archMat),
        new THREE.Mesh(tGeo, trimMat),
        new THREE.Mesh(dGeo, deckMat),
        new THREE.Mesh(lGeo, this.warmLanternMat),
      );
      this.root.add(grp);
      this.registerFineDetail(grp, st.centerX, st.centerZ, 900);
      this.disposables.push(aGeo, tGeo, dGeo, lGeo, archMat, trimMat, deckMat);
    };

    for (const bridgeSpec of LACHINE_CANAL_BRIDGES) {
      if (!bridgeSpec.isArchedFootbridge) continue;
      if (bridgeSpec.id === 'passerelle-wellington') {
        // Pont / Passerelle Wellington (832, 1638): signature red-oxide / charcoal steel arch & warm lanterns
        buildCanalFootbridge(bridgeSpec, {
          archHex: 0xa63a2b,
          secondaryHex: 0x2c333c,
          deckHex: 0x6f6860,
          hangingLanterns: true,
        });
      } else {
        // Passerelle des Seigneurs / Hall (342, 2036): white / steel-blue parabolic bowstring arch & cedar deck
        buildCanalFootbridge(bridgeSpec, {
          archHex: 0xdce8f4,
          secondaryHex: 0x4f789a,
          deckHex: 0x9b724a,
          hangingLanterns: false,
        });
      }
    }

    // 5. 22 Lively Lachine Canal Watercraft (cruising kayaks, canopy pédalos, white swan pedal boats,
    //    stand-up paddleboards & electric pleasure boats) + Floating Wooden Rental Dock (`Aventures H2O`)!
    {
      const totalArc = stations[stations.length - 1]?.dist ?? 1500;
      const sampleAtArc = (arcS: number): LachineCanalStation => {
        const clamped = Math.max(0, Math.min(totalArc, arcS));
        for (let i = 0; i < stations.length - 1; i++) {
          const a = stations[i];
          const b = stations[i + 1];
          if (clamped <= b.dist || i === stations.length - 2) {
            const span = Math.max(0.001, b.dist - a.dist);
            const t = Math.max(0, Math.min(1, (clamped - a.dist) / span));
            return {
              x: a.x + (b.x - a.x) * t,
              z: a.z + (b.z - a.z) * t,
              hw: a.hw + (b.hw - a.hw) * t,
              y: a.y + (b.y - a.y) * t,
              copingY: a.copingY + (b.copingY - a.copingY) * t,
              tx: a.tx + (b.tx - a.tx) * t,
              tz: a.tz + (b.tz - a.tz) * t,
              nx: a.nx + (b.nx - a.nx) * t,
              nz: a.nz + (b.nz - a.nz) * t,
              dist: clamped,
            };
          }
        }
        return stations[0];
      };

      type BoatKind = 'kayak' | 'pedal' | 'swan' | 'sup' | 'electric';
      const boatSpecs: Array<{
        arcS: number;
        lateralOffset: number;
        kind: BoatKind;
        color: number;
        speedMs: number;
        dir: 1 | -1;
      }> = [
        // Hero boats directly visible from Lachine Canal spawn & bridges!
        { arcS: 1215, lateralOffset: -6.5, kind: 'swan', color: 0xf8fafc, speedMs: 1.15, dir: 1 },
        { arcS: 1255, lateralOffset: 5.5, kind: 'pedal', color: 0xffd12b, speedMs: 1.35, dir: -1 },
        { arcS: 1285, lateralOffset: -2.0, kind: 'kayak', color: 0x1da1f2, speedMs: 2.1, dir: 1 },
        { arcS: 1315, lateralOffset: 8.5, kind: 'sup', color: 0xff6b35, speedMs: 1.05, dir: -1 },
        { arcS: 1345, lateralOffset: 0.5, kind: 'electric', color: 0x1d3557, speedMs: 2.6, dir: 1 },
        { arcS: 1180, lateralOffset: 7.0, kind: 'kayak', color: 0xe63946, speedMs: 2.25, dir: -1 },
        { arcS: 1145, lateralOffset: -8.0, kind: 'pedal', color: 0x2ec4b6, speedMs: 1.4, dir: 1 },
        { arcS: 1110, lateralOffset: 3.0, kind: 'swan', color: 0xffffff, speedMs: 1.05, dir: -1 },
        // Mid Griffintown & Passerelle des Seigneurs stretch
        { arcS: 1055, lateralOffset: -5.5, kind: 'sup', color: 0x8ac926, speedMs: 1.15, dir: 1 },
        { arcS: 1010, lateralOffset: 6.5, kind: 'kayak', color: 0xff4d6d, speedMs: 2.0, dir: -1 },
        { arcS: 965, lateralOffset: -3.5, kind: 'pedal', color: 0xffca18, speedMs: 1.3, dir: 1 },
        { arcS: 915, lateralOffset: 4.5, kind: 'electric', color: 0xb91c1c, speedMs: 2.45, dir: -1 },
        { arcS: 870, lateralOffset: -7.5, kind: 'kayak', color: 0x0ea5e9, speedMs: 2.15, dir: 1 },
        { arcS: 825, lateralOffset: 6.0, kind: 'swan', color: 0xf8fafc, speedMs: 1.1, dir: -1 },
        { arcS: 785, lateralOffset: -4.0, kind: 'pedal', color: 0xf97316, speedMs: 1.25, dir: 1 },
        { arcS: 740, lateralOffset: 8.0, kind: 'sup', color: 0x06b6d4, speedMs: 1.0, dir: -1 },
        // Moored colorful rental fleet right beside the floating Aventures H2O dock!
        { arcS: 1230, lateralOffset: 14.0, kind: 'kayak', color: 0xf43f5e, speedMs: 0, dir: 1 },
        { arcS: 1236, lateralOffset: 14.2, kind: 'kayak', color: 0x22c55e, speedMs: 0, dir: 1 },
        { arcS: 1244, lateralOffset: 13.8, kind: 'pedal', color: 0xfacc15, speedMs: 0, dir: 1 },
        { arcS: 1252, lateralOffset: 13.8, kind: 'pedal', color: 0x3b82f6, speedMs: 0, dir: 1 },
        { arcS: 1260, lateralOffset: 14.0, kind: 'swan', color: 0xffffff, speedMs: 0, dir: 1 },
        { arcS: 1266, lateralOffset: 14.5, kind: 'sup', color: 0xa855f7, speedMs: 0, dir: 1 },
      ];

      // 1) Sleek kayak hull + seated paddler & paddle
      const kayakHullGeo = new THREE.CylinderGeometry(0.45, 0.45, 4.0, 8);
      kayakHullGeo.rotateZ(Math.PI / 2);
      kayakHullGeo.scale(1.0, 0.42, 0.78);
      const kayakTopParts: THREE.BufferGeometry[] = [];
      const kCockpit = new THREE.BoxGeometry(1.15, 0.16, 0.56);
      kCockpit.translate(0, 0.18, 0);
      const kPaddler = new THREE.CapsuleGeometry(0.2, 0.42, 4, 6);
      kPaddler.translate(-0.1, 0.58, 0);
      const kHead = new THREE.SphereGeometry(0.15, 6, 6);
      kHead.translate(-0.1, 0.98, 0);
      const kPaddle = new THREE.CylinderGeometry(0.025, 0.025, 2.2, 5);
      kPaddle.rotateX(Math.PI / 2);
      kPaddle.translate(0.15, 0.55, 0);
      kayakTopParts.push(kCockpit, kPaddler, kHead, kPaddle);
      const kayakTopGeo = mergeGeometries(kayakTopParts);

      // 2) Wide canopy pedal-boat (`pédalo`) hull + striped shade canopy & seats
      const pedalHullGeo = new THREE.BoxGeometry(3.5, 0.56, 2.05);
      pedalHullGeo.translate(0, 0.18, 0);
      const canopyParts: THREE.BufferGeometry[] = [];
      const canopyRoof = new THREE.BoxGeometry(2.15, 0.12, 1.95);
      canopyRoof.translate(-0.15, 1.58, 0);
      canopyParts.push(canopyRoof);
      for (const sx of [-0.98, 0.68]) {
        for (const sz of [-0.82, 0.82]) {
          const strut = new THREE.CylinderGeometry(0.035, 0.035, 1.18, 6);
          strut.translate(sx, 0.98, sz);
          canopyParts.push(strut);
        }
      }
      const pedalTopGeo = mergeGeometries(canopyParts);

      // 3) Iconic white swan pedal boat (`pédalo cygne`)
      const swanHullParts: THREE.BufferGeometry[] = [];
      const sBody = new THREE.SphereGeometry(1.25, 10, 8);
      sBody.scale(1.35, 0.55, 0.88);
      sBody.translate(0, 0.36, 0);
      const sNeck = new THREE.CylinderGeometry(0.16, 0.24, 1.45, 7);
      sNeck.rotateZ(-0.22);
      sNeck.translate(1.25, 1.25, 0);
      const sHead = new THREE.SphereGeometry(0.24, 8, 6);
      sHead.translate(1.42, 1.96, 0);
      swanHullParts.push(sBody, sNeck, sHead);
      const swanHullGeo = mergeGeometries(swanHullParts);
      const swanAccentGeo = new THREE.ConeGeometry(0.11, 0.32, 6);
      swanAccentGeo.rotateZ(-Math.PI / 2);
      swanAccentGeo.translate(1.74, 1.94, 0);

      // 4) Stand-up paddleboard (SUP) + standing paddler
      const supHullGeo = new THREE.BoxGeometry(3.3, 0.14, 0.86);
      supHullGeo.translate(0, 0.07, 0);
      const supTopParts: THREE.BufferGeometry[] = [];
      const supTorso = new THREE.CapsuleGeometry(0.2, 0.62, 4, 6);
      supTorso.translate(0, 1.12, 0);
      const supHead = new THREE.SphereGeometry(0.15, 6, 6);
      supHead.translate(0, 1.66, 0);
      const supLegs = new THREE.BoxGeometry(0.24, 0.72, 0.34);
      supLegs.translate(0, 0.46, 0);
      const supOar = new THREE.CylinderGeometry(0.025, 0.025, 1.85, 5);
      supOar.rotateX(0.18);
      supOar.translate(0.15, 0.85, 0.45);
      supTopParts.push(supTorso, supHead, supLegs, supOar);
      const supTopGeo = mergeGeometries(supTopParts);

      // 5) Sleek electric pleasure boat (`bateau électrique`)
      const elecHullGeo = new THREE.BoxGeometry(5.6, 0.78, 2.35);
      elecHullGeo.translate(0, 0.32, 0);
      const elecTopParts: THREE.BufferGeometry[] = [];
      const eWind = new THREE.BoxGeometry(1.1, 0.65, 2.1);
      eWind.translate(0.85, 0.98, 0);
      const eBimini = new THREE.BoxGeometry(2.6, 0.1, 2.15);
      eBimini.translate(-0.7, 1.85, 0);
      for (const sx of [-1.85, 0.45]) {
        for (const sz of [-0.98, 0.98]) {
          const p = new THREE.CylinderGeometry(0.035, 0.035, 1.15, 5);
          p.translate(sx, 1.28, sz);
          elecTopParts.push(p);
        }
      }
      elecTopParts.push(eWind, eBimini);
      const elecTopGeo = mergeGeometries(elecTopParts);

      const boatHullMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.08 });
      const boatAccentMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.52, metalness: 0.1 });
      const swanBeakMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45, metalness: 0.05 });

      const byKind = (k: BoatKind) => boatSpecs.filter((b) => b.kind === k);
      const makePair = (hullGeo: THREE.BufferGeometry, topGeo: THREE.BufferGeometry, topMat: THREE.Material, n: number) => ({
        hull: new THREE.InstancedMesh(hullGeo, boatHullMat, Math.max(1, n)),
        top: new THREE.InstancedMesh(topGeo, topMat, Math.max(1, n)),
        idx: 0,
      });

      const pairs: Record<BoatKind, { hull: THREE.InstancedMesh; top: THREE.InstancedMesh; idx: number }> = {
        kayak: makePair(kayakHullGeo, kayakTopGeo, boatAccentMat, byKind('kayak').length),
        pedal: makePair(pedalHullGeo, pedalTopGeo, boatAccentMat, byKind('pedal').length),
        swan: makePair(swanHullGeo, swanAccentGeo, swanBeakMat, byKind('swan').length),
        sup: makePair(supHullGeo, supTopGeo, boatAccentMat, byKind('sup').length),
        electric: makePair(elecHullGeo, elecTopGeo, boatAccentMat, byKind('electric').length),
      };

      const tmpCol = new THREE.Color();
      boatSpecs.forEach((b, globalIdx) => {
        const st = sampleAtArc(b.arcS);
        const bx = st.x + st.nx * b.lateralOffset;
        const bz = st.z + st.nz * b.lateralOffset;
        const baseY = st.y + 0.06;
        const yaw = -Math.atan2(st.tz * b.dir, st.tx * b.dir);
        const pair = pairs[b.kind];
        const idx = pair.idx++;

        this.boatDummy.position.set(bx, baseY, bz);
        this.boatDummy.rotation.set(0, yaw, 0);
        this.boatDummy.updateMatrix();
        tmpCol.setHex(b.color);
        pair.hull.setMatrixAt(idx, this.boatDummy.matrix);
        pair.hull.setColorAt(idx, tmpCol);
        pair.top.setMatrixAt(idx, this.boatDummy.matrix);

        this.canalBoats.push({
          mesh: pair.hull,
          topMesh: pair.top,
          index: idx,
          x: bx,
          baseY,
          z: bz,
          yaw,
          phase: globalIdx * 0.9,
          bobAmp: b.kind === 'sup' ? 0.05 : b.kind === 'electric' ? 0.045 : 0.075,
          arcS: b.arcS,
          arcMin: 710,
          arcMax: Math.min(totalArc - 40, 1390),
          lateralOffset: b.lateralOffset,
          speedMs: b.speedMs,
          dir: b.dir,
        });
      });

      const boatsGroup = new THREE.Group();
      for (const pair of Object.values(pairs)) {
        pair.hull.instanceMatrix.needsUpdate = true;
        pair.top.instanceMatrix.needsUpdate = true;
        if (pair.hull.instanceColor) pair.hull.instanceColor.needsUpdate = true;
        this.boatInstMeshes.push(pair.hull, pair.top);
        boatsGroup.add(pair.hull, pair.top);
      }

      // Floating wooden boat rental dock (`Aventures H2O · Quai Lachine`) right in the spawn sightline!
      {
        const dockSt = sampleAtArc(1248);
        const dockGrp = new THREE.Group();
        const dockX = dockSt.x + dockSt.nx * (dockSt.hw - 2.6);
        const dockZ = dockSt.z + dockSt.nz * (dockSt.hw - 2.6);
        dockGrp.position.set(dockX, dockSt.y, dockZ);
        dockGrp.rotation.y = -Math.atan2(dockSt.tz, dockSt.tx);

        const woodParts: THREE.BufferGeometry[] = [];
        const awningParts: THREE.BufferGeometry[] = [];
        const deck = new THREE.BoxGeometry(36.0, 0.34, 4.4);
        deck.translate(0, 0.24, 0);
        woodParts.push(deck);
        // Connecting gangway ramp back to south bank stone wall
        const gangway = new THREE.BoxGeometry(5.5, 0.24, 4.6);
        gangway.translate(0, 0.62, 3.8);
        woodParts.push(gangway);
        // Deep timber pilings embedded into canal bed
        for (let px = -16.5; px <= 16.5; px += 5.5) {
          for (const pz of [-1.95, 1.95]) {
            const pile = new THREE.CylinderGeometry(0.18, 0.21, 5.4, 7);
            pile.translate(px, -1.2, pz);
            woodParts.push(pile);
          }
        }
        // Rental kiosk pavilion on the bank side of the dock
        const kiosk = new THREE.BoxGeometry(7.2, 2.8, 3.4);
        kiosk.translate(-4.0, 1.8, 4.8);
        woodParts.push(kiosk);
        const awning = new THREE.BoxGeometry(8.2, 0.24, 4.4);
        awning.translate(-4.0, 3.32, 4.6);
        awningParts.push(awning);

        const dockWoodMat = new THREE.MeshStandardMaterial({ color: 0x8b6745, roughness: 0.84, metalness: 0.04 });
        const dockAwningMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.55, metalness: 0.08 });
        const dockWoodGeo = mergeGeometries(woodParts);
        const dockAwningGeo = mergeGeometries(awningParts);
        const dockWoodMesh = new THREE.Mesh(dockWoodGeo, dockWoodMat);
        dockWoodMesh.castShadow = true;
        dockWoodMesh.receiveShadow = true;
        dockGrp.add(dockWoodMesh, new THREE.Mesh(dockAwningGeo, dockAwningMat));
        boatsGroup.add(dockGrp);
        this.disposables.push(dockWoodGeo, dockAwningGeo, dockWoodMat, dockAwningMat);
      }

      this.canalBoatsGroup = boatsGroup;
      this.root.add(boatsGroup);
      this.registerFineDetail(boatsGroup, 680, 1750, 950);
      this.disposables.push(
        kayakHullGeo, kayakTopGeo, pedalHullGeo, pedalTopGeo,
        swanHullGeo, swanAccentGeo, supHullGeo, supTopGeo, elecHullGeo, elecTopGeo,
        boatHullMat, boatAccentMat, swanBeakMat,
      );

      // 5B. Lively Opposite (South) Bank Pointe-Saint-Charles / Rue Saint-Patrick Waterfront:
      //     6 industrial-heritage red-brick canal lofts (w/ solid colliders!) + south promenade, benches & trees
      {
        const southGroup = new THREE.Group();
        const loftBrickParts: THREE.BufferGeometry[] = [];
        const loftTrimParts: THREE.BufferGeometry[] = [];
        const loftWinParts: THREE.BufferGeometry[] = [];
        const trunkParts: THREE.BufferGeometry[] = [];
        const canopyParts: THREE.BufferGeometry[] = [];

        const loftSpecs = [
          { arcS: 800, offset: 48, w: 34, h: 16, d: 18 },
          { arcS: 895, offset: 52, w: 42, h: 20, d: 20 },
          { arcS: 995, offset: 50, w: 36, h: 15, d: 18 },
          { arcS: 1095, offset: 52, w: 46, h: 22, d: 20 },
          { arcS: 1200, offset: 50, w: 38, h: 17, d: 18 },
          { arcS: 1300, offset: 54, w: 44, h: 19, d: 20 },
        ];

        for (const l of loftSpecs) {
          const st = sampleAtArc(l.arcS);
          const lx = st.x + st.nx * (st.hw + l.offset);
          const lz = st.z + st.nz * (st.hw + l.offset);
          const ly = this.terrain.getHeight(lx, lz);
          const yaw = -Math.atan2(st.tz, st.tx);
          const rotM = new THREE.Matrix4().makeRotationY(yaw);
          const trM = new THREE.Matrix4().makeTranslation(lx, ly, lz);
          const m = trM.multiply(rotM);

          // Grounded brick loft massing (-3.5 m skirt)
          const body = new THREE.BoxGeometry(l.w, l.h + 3.5, l.d);
          body.translate(0, (l.h - 3.5) * 0.5, 0);
          body.applyMatrix4(m);
          loftBrickParts.push(body);

          // Heritage cornice + industrial rooftop penthouse
          const cornice = new THREE.BoxGeometry(l.w + 0.8, 0.9, l.d + 0.8);
          cornice.translate(0, l.h + 0.35, 0);
          cornice.applyMatrix4(m);
          const pent = new THREE.BoxGeometry(l.w * 0.32, 3.4, l.d * 0.42);
          pent.translate(0, l.h + 2.2, 0);
          pent.applyMatrix4(m);
          loftTrimParts.push(cornice, pent);

          // Warm evening industrial loft window bays facing the canal
          const floors = Math.max(3, Math.floor(l.h / 4.2));
          for (let fl = 0; fl < floors; fl++) {
            const wy = 2.6 + fl * 3.8;
            const winStrip = new THREE.BoxGeometry(l.w - 3.0, 2.0, l.d + 0.24);
            winStrip.translate(0, wy, 0);
            winStrip.applyMatrix4(m);
            loftWinParts.push(winStrip);
          }

          // Register solid collider so riders crossing the bridge never clip into south-bank lofts!
          const hw = l.w * 0.5;
          const hd = l.d * 0.5;
          const cY = Math.cos(yaw);
          const sY = Math.sin(yaw);
          const corners: Array<[number, number]> = [
            [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd],
          ].map(([cx, cz]) => [lx + cx * cY + cz * sY, lz - cx * sY + cz * cY]);
          const flat = corners.flat();
          this.colliders.push({
            minX: Math.min(...corners.map((p) => p[0])),
            maxX: Math.max(...corners.map((p) => p[0])),
            minZ: Math.min(...corners.map((p) => p[1])),
            maxZ: Math.max(...corners.map((p) => p[1])),
            flat,
          });
        }

        // South-bank park trees & cedar benches lining the promenade opposite the spawn
        for (let arc = 760; arc <= 1360; arc += 34) {
          const st = sampleAtArc(arc);
          const tx = st.x + st.nx * (st.hw + 14.5 + ((arc * 7) % 9));
          const tz = st.z + st.nz * (st.hw + 14.5 + ((arc * 7) % 9));
          const ty = this.terrain.getHeight(tx, tz);
          const tr = new THREE.CylinderGeometry(0.24, 0.36, 4.4, 6);
          tr.translate(tx, ty + 2.0, tz);
          trunkParts.push(tr);
          const can = new THREE.DodecahedronGeometry(3.4 + (arc % 3) * 0.5, 1);
          can.scale(1.0, 0.82, 1.0);
          can.translate(tx, ty + 5.6, tz);
          canopyParts.push(can);

          // Park bench facing the canal water
          const bx = st.x + st.nx * (st.hw + 6.2);
          const bz = st.z + st.nz * (st.hw + 6.2);
          const by = this.terrain.getHeight(bx, bz);
          const bench = new THREE.BoxGeometry(2.2, 0.48, 0.65);
          bench.rotateY(-Math.atan2(st.tz, st.tx));
          bench.translate(bx, by + 0.35, bz);
          loftTrimParts.push(bench);
        }

        const loftBrickMat = new THREE.MeshStandardMaterial({ color: 0x8f4534, roughness: 0.86, metalness: 0.04 });
        const loftTrimMat = new THREE.MeshStandardMaterial({ color: 0x565c64, roughness: 0.78, metalness: 0.14 });
        const loftWinMat = new THREE.MeshStandardMaterial({
          color: 0x263241,
          emissive: 0xffc878,
          emissiveIntensity: 0.18,
          roughness: 0.18,
          metalness: 0.35,
        });
        this.twilightGlowMats.push({ mat: loftWinMat, base: 0.08, boost: 1.45 });
        const barkMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.92 });
        const foliageMat = new THREE.MeshStandardMaterial({ color: 0x4d7c3f, roughness: 0.82 });

        const lbGeo = mergeGeometries(loftBrickParts);
        const ltGeo = mergeGeometries(loftTrimParts);
        const lwGeo = mergeGeometries(loftWinParts);
        const trGeo = mergeGeometries(trunkParts);
        const cnGeo = mergeGeometries(canopyParts);

        const lbMesh = new THREE.Mesh(lbGeo, loftBrickMat);
        lbMesh.castShadow = true;
        lbMesh.receiveShadow = true;
        southGroup.add(
          lbMesh,
          new THREE.Mesh(ltGeo, loftTrimMat),
          new THREE.Mesh(lwGeo, loftWinMat),
          new THREE.Mesh(trGeo, barkMat),
          new THREE.Mesh(cnGeo, foliageMat),
        );
        this.root.add(southGroup);
        this.registerFineDetail(southGroup, 680, 1750, 1150);
        this.disposables.push(
          lbGeo, ltGeo, lwGeo, trGeo, cnGeo,
          loftBrickMat, loftTrimMat, loftWinMat, barkMat, foliageMat,
        );
      }

      // 5C. 12 Animated Joggers/Runners & 8 Animated Dog Walkers (with sculpted trotting dogs + leashes)
      //     along BOTH North & South Lachine Canal paths (4 lean InstancedMesh draw calls, culled > 950 m!)
      {
        const totalMovers = 20; // 12 joggers + 8 dog walkers
        const dogCount = 8;

        // Articulated person torso + head (legs instanced separately for brisk running / walking stride!)
        const pParts: THREE.BufferGeometry[] = [];
        const torso = new THREE.CapsuleGeometry(0.21, 0.50, 4, 7);
        torso.translate(0, 1.05, 0);
        const head = new THREE.SphereGeometry(0.16, 7, 6);
        head.translate(0, 1.56, 0);
        const armL = new THREE.CapsuleGeometry(0.065, 0.36, 3, 5);
        armL.rotateX(0.45);
        armL.translate(-0.28, 1.02, 0.08);
        const armR = new THREE.CapsuleGeometry(0.065, 0.36, 3, 5);
        armR.rotateX(-0.45);
        armR.translate(0.28, 1.02, -0.08);
        pParts.push(torso, head, armL, armR);
        const personBodyGeo = mergeGeometries(pParts);
        const personLegGeo = new THREE.BoxGeometry(0.13, 0.68, 0.15);

        // Sculpted trotting dog silhouette (torso + head + ears + tail + 4 legs)
        const dParts: THREE.BufferGeometry[] = [];
        const dBody = new THREE.CapsuleGeometry(0.16, 0.42, 4, 6);
        dBody.rotateX(Math.PI / 2);
        dBody.translate(0, 0.42, 0);
        const dHead = new THREE.SphereGeometry(0.14, 6, 6);
        dHead.translate(0, 0.56, 0.34);
        const dSnout = new THREE.BoxGeometry(0.12, 0.10, 0.16);
        dSnout.translate(0, 0.52, 0.48);
        const dTail = new THREE.CylinderGeometry(0.03, 0.04, 0.30, 5);
        dTail.rotateX(-0.55);
        dTail.translate(0, 0.54, -0.34);
        for (const dx of [-0.09, 0.09]) {
          for (const dz of [-0.18, 0.18]) {
            const dLeg = new THREE.CylinderGeometry(0.035, 0.03, 0.34, 5);
            dLeg.translate(dx, 0.17, dz);
            dParts.push(dLeg);
          }
        }
        dParts.push(dBody, dHead, dSnout, dTail);
        const dogGeo = mergeGeometries(dParts);
        const leashGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.25, 4);
        leashGeo.rotateX(Math.PI / 2);

        const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
        const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 });
        const dogMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
        const leashMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });

        const bodyInst = new THREE.InstancedMesh(personBodyGeo, bodyMat, totalMovers);
        bodyInst.castShadow = true;
        const legInst = new THREE.InstancedMesh(personLegGeo, legMat, totalMovers * 2);
        const dogInst = new THREE.InstancedMesh(dogGeo, dogMat, dogCount);
        dogInst.castShadow = true;
        const leashInst = new THREE.InstancedMesh(leashGeo, leashMat, dogCount);

        const runnerColors = [
          0xef4444, 0x0ea5e9, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899,
          0x14b8a6, 0xf97316, 0x3b82f6, 0x84cc16, 0xe11d48, 0x6366f1,
        ];
        const dogColors = [0xd4a359, 0x8b5a2b, 0x2c2a29, 0xe5d3b3, 0xa0522d, 0x6b7280, 0xc98a4b, 0x3f2e21];

        let dIdx = 0;
        for (let i = 0; i < totalMovers; i++) {
          const isJogger = i < 12;
          const bankSign = i % 2 === 0 ? -1 : 1; // Half on Griffintown north path, half on south bank path!
          const arcS = 780 + (i / totalMovers) * 580;
          const lateralOffset = bankSign * (25.0 + (i % 3) * 2.2);
          const dir: 1 | -1 = i % 3 === 0 ? -1 : 1;

          bodyInst.setColorAt(i, tmpCol.setHex(runnerColors[i % runnerColors.length]));
          let dogIndex: number | undefined;
          if (!isJogger) {
            dogIndex = dIdx;
            dogInst.setColorAt(dIdx, tmpCol.setHex(dogColors[dIdx % dogColors.length]));
            dIdx++;
          }
          this.canalMovers.push({
            bodyIndex: i,
            legBaseIndex: i * 2,
            dogIndex,
            arcS,
            arcMin: 720,
            arcMax: Math.min(totalArc - 35, 1395),
            lateralOffset,
            speedMs: isJogger ? 2.9 + (i % 3) * 0.35 : 1.15 + (i % 2) * 0.2,
            dir,
            isJogger,
            phase: i * 1.17,
          });
        }

        if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
        if (dogInst.instanceColor) dogInst.instanceColor.needsUpdate = true;
        this.canalPeopleBodyInst = bodyInst;
        this.canalPeopleLegInst = legInst;
        this.canalDogInst = dogInst;
        this.canalLeashInst = leashInst;

        const lifeGroup = new THREE.Group();
        lifeGroup.add(bodyInst, legInst, dogInst, leashInst);
        this.canalLifeGroup = lifeGroup;
        this.root.add(lifeGroup);
        this.registerFineDetail(lifeGroup, 680, 1750, 950);
        this.disposables.push(
          personBodyGeo, personLegGeo, dogGeo, leashGeo,
          bodyMat, legMat, dogMat, leashMat,
        );
      }
    }

    // 6. Atwater Market Art-Deco Clock Tower (Marché Atwater) relocated to verified open plaza (-655.0, 2660.0)
    {
      const ax = -655.0;
      const az = 2660.0;
      const ay = this.terrain.getHeight(ax, az);
      const grp = new THREE.Group();
      grp.position.set(ax, ay, az);
      // Aligned cleanly with Avenue Atwater & Rue De Lévis
      grp.rotation.y = 0.72;

      const brickParts: THREE.BufferGeometry[] = [];
      const trimParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];

      // Grounded stone market apron slab (top at +0.26m, skirt down to -0.46m so sloped corners stay grounded)
      const apronSlab = new THREE.BoxGeometry(40, 0.72, 28);
      apronSlab.translate(0, -0.1, 0);
      trimParts.push(apronSlab);

      // Cream-brick Art-Deco market hall flanking wings + central stepped pavilion
      const baseHall = new THREE.BoxGeometry(34, 11.5, 22);
      baseHall.translate(0, 5.75, 0);
      brickParts.push(baseHall);

      const cornice = new THREE.BoxGeometry(35.2, 1.0, 23.2);
      cornice.translate(0, 11.8, 0);
      trimParts.push(cornice);

      // Art-Deco stepped central square brick clock tower rising to y = 29m
      const towerLower = new THREE.BoxGeometry(10.8, 12.5, 10.8);
      towerLower.translate(0, 17.5, 0);
      brickParts.push(towerLower);

      const towerMidTrim = new THREE.BoxGeometry(11.4, 0.85, 11.4);
      towerMidTrim.translate(0, 23.8, 0);
      trimParts.push(towerMidTrim);

      const towerClockStage = new THREE.BoxGeometry(9.2, 5.6, 9.2);
      towerClockStage.translate(0, 26.8, 0);
      brickParts.push(towerClockStage);

      // Corner Art-Deco stone pilasters framing the clock tower
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pil = new THREE.BoxGeometry(1.3, 18.2, 1.3);
          pil.translate(sx * 4.7, 20.4, sz * 4.7);
          trimParts.push(pil);
        }
      }

      // Iconic oxidized green-copper Art-Deco stepped cap, lantern & spire reaching 38m!
      const roofWing = new THREE.BoxGeometry(32, 1.6, 19.5);
      roofWing.translate(0, 12.9, 0);
      copperParts.push(roofWing);

      // Market green awnings along front/back stalls
      for (const sz of [-1, 1]) {
        const awning = new THREE.BoxGeometry(30, 0.35, 3.2);
        awning.rotateX(sz * 0.24);
        awning.translate(0, 4.4, sz * 12.2);
        copperParts.push(awning);
      }

      const copperCollar = new THREE.BoxGeometry(9.8, 1.2, 9.8);
      copperCollar.translate(0, 30.1, 0);
      copperParts.push(copperCollar);

      const copperLantern = new THREE.CylinderGeometry(3.2, 4.4, 4.0, 4);
      copperLantern.rotateY(Math.PI / 4);
      copperLantern.translate(0, 32.7, 0);
      copperParts.push(copperLantern);

      const copperSpire = new THREE.ConeGeometry(2.5, 3.8, 4);
      copperSpire.rotateY(Math.PI / 4);
      copperSpire.translate(0, 36.4, 0);
      copperParts.push(copperSpire);

      const finial = new THREE.CylinderGeometry(0.14, 0.22, 1.8, 6);
      finial.translate(0, 38.0, 0);
      copperParts.push(finial);

      // Art-Deco vertical brick pilaster piers dividing the market hall bays (+0 draw calls)
      for (const sx of [-14.2, -8.3, -2.8, 2.8, 8.3, 14.2]) {
        for (const sz of [-1, 1]) {
          const pil = new THREE.BoxGeometry(0.95, 11.2, 0.7);
          pil.translate(sx, 5.6, sz * 11.15);
          brickParts.push(pil);
          const cap = new THREE.BoxGeometry(1.18, 0.6, 0.88);
          cap.translate(sx, 11.2, sz * 11.18);
          trimParts.push(cap);
        }
      }

      // Warm lit Art-Deco tall market arched windows on ground & tower sides
      for (const sx of [-11, -5.5, 5.5, 11]) {
        for (const sz of [-1, 1]) {
          const w = new THREE.BoxGeometry(2.8, 4.4, 0.3);
          w.translate(sx, 7.6, sz * 11.05);
          winParts.push(w);
        }
      }
      for (const side of [0, 1, 2, 3]) {
        const a = (side * Math.PI) / 2;
        const tw = new THREE.BoxGeometry(2.1, 6.2, 0.3);
        tw.rotateY(a);
        tw.translate(Math.sin(a) * 5.45, 18.2, Math.cos(a) * 5.45);
        winParts.push(tw);
      }

      const brickMat = new THREE.MeshStandardMaterial({ color: 0xe3cfab, roughness: 0.88 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xd0c2a5, roughness: 0.82 });
      const copperMat = new THREE.MeshStandardMaterial({
        color: 0x458b76,
        roughness: 0.44,
        metalness: 0.42,
      });
      this.applyCopperPbr(copperMat, 0.62);
      const atwaterWinMat = new THREE.MeshStandardMaterial({
        color: 0xf4c977,
        emissive: 0xffa442,
        emissiveIntensity: 0.18,
        roughness: 0.24,
        metalness: 0.1,
      });
      this.twilightGlowMats.push({ mat: atwaterWinMat, base: 0.18, boost: 1.72 });

      // Warm café string-light bulbs along both front & back market awning eaves (+1 instanced draw call)
      const bulbGeo = new THREE.SphereGeometry(0.14, 6, 5);
      const bulbCount = 2 * 15;
      const atwaterBulbs = new THREE.InstancedMesh(bulbGeo, this.warmLanternMat, bulbCount);
      const bulbDummy = new THREE.Object3D();
      let bIdx = 0;
      for (const sz of [-1, 1]) {
        for (let i = 0; i < 15; i++) {
          const bx = -14 + i * 2.0;
          bulbDummy.position.set(bx, 3.85, sz * 13.65);
          bulbDummy.updateMatrix();
          atwaterBulbs.setMatrixAt(bIdx++, bulbDummy.matrix);
        }
      }
      atwaterBulbs.instanceMatrix.needsUpdate = true;
      grp.add(atwaterBulbs);
      this.disposables.push(bulbGeo, atwaterBulbs);

      const bGeo = mergeGeometries(brickParts);
      const tGeo = mergeGeometries(trimParts);
      const cGeo = mergeGeometries(copperParts);
      const wGeo = mergeGeometries(winParts);
      grp.add(
        new THREE.Mesh(bGeo, brickMat),
        new THREE.Mesh(tGeo, trimMat),
        new THREE.Mesh(cGeo, copperMat),
        new THREE.Mesh(wGeo, atwaterWinMat),
      );

      // 4 glowing Art-Deco clock faces on all 4 sides of the clock stage (y = 26.8m)
      const clockTex = createClockFaceTexture(true);
      const clockMat = this.clockGlowMat.clone();
      clockMat.map = clockTex;
      clockMat.emissiveMap = clockTex;
      this.twilightGlowMats.push({ mat: clockMat, base: 0.2, boost: 1.95 });
      const clockFaceParts: THREE.BufferGeometry[] = [];
      for (let s = 0; s < 4; s++) {
        const ang = (s * Math.PI) / 2;
        const face = new THREE.CircleGeometry(2.75, 24);
        face.rotateY(ang);
        face.translate(Math.sin(ang) * 4.72, 26.8, Math.cos(ang) * 4.72);
        clockFaceParts.push(face);
      }
      const clockGeo = mergeGeometries(clockFaceParts, true);
      grp.add(new THREE.Mesh(clockGeo, clockMat));

      // Glowing Art-Deco MARCHÉ ATWATER banner cornice facing canal & Avenue Atwater
      const atwaterTex = createBannerTexture(
        [
          {
            text: 'MARCHÉ ATWATER',
            font: '800 48px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff6dc',
            glow: '#f2b84b',
            y: 52,
          },
          {
            text: 'CANAL DE LACHINE · 1933',
            font: '600 24px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#8fe3c5',
            y: 96,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: '#1d4037',
          bgBottom: '#132a24',
          borderColor: '#d9b566',
        },
      );
      const atwaterMat = new THREE.MeshBasicMaterial({ map: atwaterTex, toneMapped: false });
      this.marqueeMats.push(atwaterMat);
      const signGeo = new THREE.PlaneGeometry(14.5, 3.6);
      const signFront = new THREE.Mesh(signGeo, atwaterMat);
      signFront.position.set(0, 12.6, 11.75);
      const signBack = new THREE.Mesh(signGeo, atwaterMat);
      signBack.position.set(0, 12.6, -11.75);
      signBack.rotation.y = Math.PI;
      const atwaterSignFine = new THREE.Group();
      atwaterSignFine.add(signFront, signBack);
      grp.add(atwaterSignFine);
      this.registerFineDetail(atwaterSignFine, ax, az, 900);

      this.addOrientedCollider(ax, az, 17.5, 11.5, 0.72);
      this.root.add(grp);
      this.disposables.push(
        bGeo,
        tGeo,
        cGeo,
        wGeo,
        brickMat,
        trimMat,
        copperMat,
        atwaterWinMat,
        clockTex,
        clockMat,
        clockGeo,
        atwaterTex,
        atwaterMat,
        signGeo,
      );
    }

    // 7. Re-Aligned Grassy Bank Picnic Blankets (woven gingham canvas + coolers) & Bistro String Lights
    {
      const coolerParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      const blanketHexPalette = ['#c94040', '#4d8f7e', '#c99b3b', '#5274b8', '#b85c7e', '#5a8f6a'];
      const coolerPalette = [0xd64545, 0x2f7f78, 0x456b8e, 0xd48e4d];

      const makeGinghamTexture = (accentHex: string): THREE.CanvasTexture => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d')!;
        // Soft natural unbleached linen base
        ctx.fillStyle = '#f2ede1';
        ctx.fillRect(0, 0, 128, 128);
        // Classic translucent gingham stripes (overlap creates authentic deeper plaid squares!)
        ctx.globalAlpha = 0.48;
        ctx.fillStyle = accentHex;
        const step = 16;
        for (let x = 0; x < 128; x += step * 2) ctx.fillRect(x, 0, step, 128);
        for (let y = 0; y < 128; y += step * 2) ctx.fillRect(0, y, 128, step);
        // Subtle woven linen thread texture
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = '#2b2620';
        for (let k = 0; k < 128; k += 4) {
          ctx.fillRect(k, 0, 1, 128);
          ctx.fillRect(0, k, 128, 1);
        }
        ctx.globalAlpha = 1.0;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 1.5);
        return tex;
      };

      const blanketMats = blanketHexPalette.map((hex) => {
        const tex = makeGinghamTexture(hex);
        const mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.96,
          metalness: 0.0,
        });
        this.disposables.push(tex, mat);
        return mat;
      });
      const blanketGeo = new THREE.BoxGeometry(2.8, 0.04, 2.2);
      this.disposables.push(blanketGeo);

      // 14 verified zero-collision picnic blankets along north & south emerald canal park strips
      const picnicSpots: Array<{ x: number; z: number; bankOffset: number; yaw: number }> = [
        // North bank (10)
        { x: 360, z: 2020, bankOffset: -26.5, yaw: 0.35 },
        { x: 405, z: 1980, bankOffset: -28.0, yaw: -0.45 },
        { x: 448, z: 1938, bankOffset: -28.5, yaw: 0.8 },
        { x: 490, z: 1904, bankOffset: -29.0, yaw: 0.12 },
        { x: 532, z: 1868, bankOffset: -28.5, yaw: -0.6 },
        { x: 575, z: 1834, bankOffset: -29.0, yaw: 0.42 },
        { x: 618, z: 1798, bankOffset: -28.0, yaw: -0.2 },
        { x: 660, z: 1765, bankOffset: -28.5, yaw: 0.95 },
        { x: 718, z: 1720, bankOffset: -27.5, yaw: 0.15 },
        { x: 752, z: 1695, bankOffset: -27.0, yaw: -0.7 },
        // South bank (4)
        { x: 410, z: 1972, bankOffset: 28.5, yaw: 0.5 },
        { x: 485, z: 1906, bankOffset: 29.5, yaw: -0.35 },
        { x: 565, z: 1840, bankOffset: 28.5, yaw: 0.25 },
        { x: 725, z: 1715, bankOffset: 28.5, yaw: -0.8 },
      ];

      const canalPicnicGroup = new THREE.Group();
      picnicSpots.forEach((sp, i) => {
        const st = sampleLachineCanalNearest(sp.x, sp.z, stations);
        const px = st.centerX + st.nx * sp.bankOffset;
        const pz = st.centerZ + st.nz * sp.bankOffset;
        const py = this.terrain.getHeight(px, pz) + 0.08;

        const blanket = new THREE.Mesh(blanketGeo, blanketMats[i % blanketMats.length]);
        blanket.position.set(px, py, pz);
        blanket.rotation.y = sp.yaw;
        blanket.receiveShadow = true;
        canalPicnicGroup.add(blanket);

        // Tiny retro picnic cooler + crisp white lid sitting on the corner of the mat
        const cx = px + Math.cos(sp.yaw) * 0.85;
        const cz = pz - Math.sin(sp.yaw) * 0.85;
        const coolerBody = new THREE.BoxGeometry(0.58, 0.42, 0.4);
        coolerBody.rotateY(sp.yaw + 0.25);
        coolerBody.translate(cx, py + 0.22, cz);
        coolerParts.push({ geo: coolerBody, color: coolerPalette[i % coolerPalette.length] });

        const coolerLid = new THREE.BoxGeometry(0.61, 0.09, 0.43);
        coolerLid.rotateY(sp.yaw + 0.25);
        coolerLid.translate(cx, py + 0.46, cz);
        coolerParts.push({ geo: coolerLid, color: 0xf8fafc });
      });

      const coolerGeo = mergeColoredGeometries(coolerParts);
      const coolerMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.85,
      });
      canalPicnicGroup.add(new THREE.Mesh(coolerGeo, coolerMat));
      this.root.add(canalPicnicGroup);
      this.registerFineDetail(canalPicnicGroup, 560, 1860, 900);
      this.disposables.push(coolerGeo, coolerMat);

      // 2-segment overhead bistro string lights along Griffintown's north waterfront promenade (zero basin/building collisions)
      const bistroStations: LachineCanalStation[] = stations.filter(
        (st) => (st.x >= 355 && st.x <= 565) || (st.x >= 695 && st.x <= 765),
      );
      const bulbPositions: THREE.Vector3[] = [];
      for (let i = 0; i < bistroStations.length; i++) {
        const st = bistroStations[i];
        const innerOff = -(st.hw + 2.4);
        const outerOff = -(st.hw + 8.8);
        const pIn = new THREE.Vector3(
          st.x + st.nx * innerOff,
          this.terrain.getHeight(st.x + st.nx * innerOff, st.z + st.nz * innerOff),
          st.z + st.nz * innerOff,
        );
        const pOut = new THREE.Vector3(
          st.x + st.nx * outerOff,
          this.terrain.getHeight(st.x + st.nx * outerOff, st.z + st.nz * outerOff),
          st.z + st.nz * outerOff,
        );
        const topIn = new THREE.Vector3(pIn.x, pIn.y + 4.5, pIn.z);
        const topOut = new THREE.Vector3(pOut.x, pOut.y + 4.5, pOut.z);

        // Dark iron bistro light poles flanking the Griffintown promenade
        canalIronParts.push(makeBeam(pIn, topIn, 0.14, 0.14));
        canalIronParts.push(makeBeam(pOut, topOut, 0.14, 0.14));

        // Cross-promenade catenary bistro string
        const crossSteps = 5;
        let prevPt = topIn;
        for (let k = 1; k <= crossSteps; k++) {
          const t = k / crossSteps;
          const pt = new THREE.Vector3().lerpVectors(topIn, topOut, t);
          pt.y -= Math.sin(t * Math.PI) * 0.48;
          canalIronParts.push(makeBeam(prevPt, pt, 0.04, 0.04));
          if (k < crossSteps) bulbPositions.push(pt.clone().add(new THREE.Vector3(0, -0.12, 0)));
          prevPt = pt;
        }

        // Diagonal zig-zag bistro string to next station ONLY within the same contiguous stretch (< 30m)
        if (i < bistroStations.length - 1) {
          const nst = bistroStations[i + 1];
          if (Math.hypot(nst.x - st.x, nst.z - st.z) < 30) {
            const nextOff = i % 2 === 0 ? -(nst.hw + 8.8) : -(nst.hw + 2.4);
            const nextStart = i % 2 === 0 ? topIn : topOut;
            const nxPt = nst.x + nst.nx * nextOff;
            const nzPt = nst.z + nst.nz * nextOff;
            const nextEnd = new THREE.Vector3(
              nxPt,
              this.terrain.getHeight(nxPt, nzPt) + 4.5,
              nzPt,
            );
            const diagSteps = 6;
            let prevD = nextStart;
            for (let k = 1; k <= diagSteps; k++) {
              const t = k / diagSteps;
              const pt = new THREE.Vector3().lerpVectors(nextStart, nextEnd, t);
              pt.y -= Math.sin(t * Math.PI) * 0.58;
              canalIronParts.push(makeBeam(prevD, pt, 0.035, 0.035));
              if (k < diagSteps) bulbPositions.push(pt.clone().add(new THREE.Vector3(0, -0.12, 0)));
              prevD = pt;
            }
          }
        }
      }

      if (bulbPositions.length > 0) {
        const bulbGeo = new THREE.SphereGeometry(0.16, 6, 5);
        const bulbInst = new THREE.InstancedMesh(bulbGeo, this.warmLanternMat, bulbPositions.length);
        const d = new THREE.Object3D();
        bulbPositions.forEach((p, idx) => {
          d.position.copy(p);
          d.updateMatrix();
          bulbInst.setMatrixAt(idx, d.matrix);
        });
        bulbInst.instanceMatrix.needsUpdate = true;
        this.root.add(bulbInst);
        this.registerFineDetail(bulbInst, 550, 1860, 900);
        this.disposables.push(bulbGeo, bulbInst);
      }
    }

    // Flush merged canal ironwork (mooring bollards + Griffintown bistro posts & cables)
    const ironGeo = mergeGeometries(canalIronParts);
    const canalIronMesh = new THREE.Mesh(ironGeo, darkIronMat);
    this.root.add(canalIronMesh);
    this.registerFineDetail(canalIronMesh, 540, 1880, 900);
    this.disposables.push(ironGeo);
  }

  /**
   * 9. Montreal — "La ville aux cent clochers" (5 Iconic Sculpted Churches over exact Overture footprints):
   * - Notre-Dame Basilica (919.9, 58.8) — twin 69m Gothic towers, Rose Window, cobalt/gold triple portals
   * - Mary, Queen of the World Cathedral (-22.9, 644.5) — 77m verdigris-copper St. Peter's dome & portico
   * - Christ Church Cathedral (-166.7, 138.6) — 70m verdigris-copper Gothic needle spire & lancet windows
   * - St. Patrick's Basilica (239.3, 160.3) — 69m emerald-copper steeple & limestone clock tower
   * - Saint-Jean-Baptiste Church (-827.8, -1763.2) — Baroque-Revival twin 54m copper-domed bell towers
   */
  private buildMontrealChurches(): void {
    const greystoneMat = new THREE.MeshStandardMaterial({
      color: 0xc2bcb0,
      roughness: 0.88,
      metalness: 0.04,
    });
    const warmLimestoneMat = new THREE.MeshStandardMaterial({
      color: 0xd9d3c6,
      roughness: 0.86,
      metalness: 0.04,
    });
    const verdigrisCopperMat = new THREE.MeshStandardMaterial({
      color: 0x4f9280,
      roughness: 0.44,
      metalness: 0.38,
    });
    this.applyCopperPbr(verdigrisCopperMat, 0.72);
    const emeraldCopperMat = new THREE.MeshStandardMaterial({
      color: 0x3e906e,
      roughness: 0.42,
      metalness: 0.4,
    });
    this.applyCopperPbr(emeraldCopperMat, 0.72);
    const slateRoofMat = new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.78,
      metalness: 0.14,
    });
    this.stonePbrTargets.push(
      { mat: greystoneMat, normalScale: 0.55 },
      { mat: warmLimestoneMat, normalScale: 0.42 },
    );
    this.slatePbrTargets.push(slateRoofMat);
    const darkLouverMat = new THREE.MeshStandardMaterial({
      color: 0x1d222a,
      roughness: 0.82,
      metalness: 0.18,
    });
    const darkOakTex = createDarkOakDoorTexture();
    const darkOakMat = new THREE.MeshStandardMaterial({
      ...(darkOakTex ? { map: darkOakTex } : {}),
      color: darkOakTex ? 0xffffff : 0x322117,
      roughness: 0.68,
      metalness: 0.12,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf0c24b,
      emissive: 0x996d1a,
      emissiveIntensity: 0.25,
      roughness: 0.26,
      metalness: 0.85,
    });

    const roseTex = createRoseWindowTexture();
    const roseMat = this.stainedGlassMat.clone();
    roseMat.map = roseTex;
    roseMat.emissiveMap = roseTex;
    roseMat.color.setHex(0xd8d4cc);
    roseMat.emissive.setHex(0xffcb78);
    roseMat.emissiveIntensity = 0.06;
    roseMat.roughness = 0.22;
    roseMat.metalness = 0.18;
    this.twilightGlowMats.push({ mat: roseMat, base: 0.06, boost: 1.88 });

    const ndClockTex = createNotreDameClockTexture();
    const ndClockMat = new THREE.MeshStandardMaterial({
      ...(ndClockTex ? { map: ndClockTex, emissiveMap: ndClockTex } : {}),
      color: ndClockTex ? 0xf5f2ea : 0x1a2234,
      emissive: 0xffd57a,
      emissiveIntensity: 0.12,
      roughness: 0.32,
      metalness: 0.28,
    });
    this.twilightGlowMats.push({ mat: ndClockMat, base: 0.12, boost: 1.78 });

    // Dedicated warm buff-grey post-restoration Montréal limestone & carved trim for Notre-Dame Basilica
    const ndLimestoneMat = new THREE.MeshStandardMaterial({
      color: 0xd3ccc0,
      roughness: 0.86,
      metalness: 0.04,
    });
    const ndCarvedTrimMat = new THREE.MeshStandardMaterial({
      color: 0xe4ddd0,
      roughness: 0.84,
      metalness: 0.04,
    });
    this.stonePbrTargets.push(
      { mat: ndLimestoneMat, normalScale: 0.5 },
      { mat: ndCarvedTrimMat, normalScale: 0.38 },
    );
    // Authentic dark exterior leaded Gothic stained glass for Notre-Dame lancets (deep by day, jewel-lit at dusk!)
    const ndLancetMat = this.stainedGlassMat.clone();
    ndLancetMat.color.setHex(0x8c929e);
    ndLancetMat.emissive.setHex(0xffcf82);
    ndLancetMat.emissiveIntensity = 0.04;
    ndLancetMat.roughness = 0.18;
    ndLancetMat.metalness = 0.22;
    this.twilightGlowMats.push({ mat: ndLancetMat, base: 0.04, boost: 1.85 });

    const gothicClockTex = createClockFaceTexture(false);
    const gothicClockMat = this.clockGlowMat.clone();
    gothicClockMat.map = gothicClockTex;
    gothicClockMat.emissiveMap = gothicClockTex;
    this.twilightGlowMats.push({ mat: gothicClockMat, base: 0.22, boost: 1.8 });

    this.disposables.push(
      greystoneMat,
      warmLimestoneMat,
      ndLimestoneMat,
      ndCarvedTrimMat,
      ndLancetMat,
      verdigrisCopperMat,
      emeraldCopperMat,
      slateRoofMat,
      darkLouverMat,
      ...(darkOakTex ? [darkOakTex] : []),
      darkOakMat,
      goldMat,
      roseTex,
      roseMat,
      ...(ndClockTex ? [ndClockTex] : []),
      ndClockMat,
      gothicClockTex,
      gothicClockMat,
    );

    const addCross = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, h: number): void => {
      const mast = new THREE.BoxGeometry(h * 0.14, h, h * 0.14);
      mast.translate(x, y + h * 0.5, z);
      parts.push(mast);
      const arm = new THREE.BoxGeometry(h * 0.62, h * 0.14, h * 0.14);
      arm.translate(x, y + h * 0.72, z);
      parts.push(arm);
    };

    /**
     * Helper: build a hollow pointed Gothic stone archivolt arch ring (3D extruded arch border
     * with open interior so recessed dark-oak doors & tympanum sit authentically inside!).
     */
    const makePointedArchivolt = (
      outerW: number,
      outerH: number,
      ringThick: number,
      depth: number,
    ): THREE.BufferGeometry => {
      const hw = outerW * 0.5;
      const springY = outerH * 0.62;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, 0);
      shape.lineTo(-hw, springY);
      shape.quadraticCurveTo(-hw * 0.92, outerH * 0.88, 0, outerH);
      shape.quadraticCurveTo(hw * 0.92, outerH * 0.88, hw, springY);
      shape.lineTo(hw, 0);
      const ihw = Math.max(0.3, hw - ringThick);
      const ih = Math.max(springY + 0.4, outerH - ringThick * 1.15);
      shape.lineTo(ihw, 0);
      shape.lineTo(ihw, springY);
      shape.quadraticCurveTo(ihw * 0.92, ih * 0.88, 0, ih);
      shape.quadraticCurveTo(-ihw * 0.92, ih * 0.88, -ihw, springY);
      shape.lineTo(-ihw, 0);
      shape.closePath();
      return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
    };

    // 9a. Notre-Dame Basilica (110 Rue Notre-Dame Ouest, Place d'Armes — 919.9, 58.8)
    // Photorealistic Neo-Gothic buff-grey Montréal limestone rebuild matching exact Overture footprint
    // (local X = -24.9..+16.7, Z = -73.3..+36.7, centered at cx = -4.2):
    // - Twin 69 m towers (Tempérance east / left & Persévérance west / right) w/ 4 octagonal corner
    //   turret pinnacles, stepped angle buttresses, open crenellated parapets & 3D louvered belfries
    // - Prominent gilded tower clock on Persévérance (west tower)
    // - Deeply recessed triple Gothic pointed-arch entry arcade (triple portail) w/ carved dark-oak
    //   double doors, leaded tympanums, gablets & 3 Gothic canopy statue niches
    // - Central leaded Rose Window in sculpted concentric stone frame & 3D Gothic tracery
    // - Full buttressed limestone nave, steep pitched slate roof w/ 6 pairs of dormer vents & copper crest
    // - Rear Notre-Dame-du-Sacré-Cœur apse chapel w/ verdigris-copper flèche spirelet
    // - Terrain-conforming dressed-limestone parvis & Place d'Armes square border (strictly off Rue Notre-Dame!)
    {
      const nx = 919.9;
      const nz = 58.8;
      const ny = this.terrain.getHeight(nx, nz);
      const rotY = -2.03;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const grp = new THREE.Group();
      grp.position.set(nx, ny, nz);
      // Local +Z faces NW straight toward Rue Notre-Dame Ouest & Place d'Armes
      grp.rotation.y = rotY;
      this.addOrientedCollider(nx, nz, 21.0, 54.5, rotY);

      const sampleLocalRelY = (lx: number, lz: number): number => {
        const wx = nx + lx * cosR + lz * sinR;
        const wz = nz - lx * sinR + lz * cosR;
        return this.terrain.getHeight(wx, wz) - ny;
      };

      const stoneParts: THREE.BufferGeometry[] = [];
      const trimParts: THREE.BufferGeometry[] = [];
      const louverParts: THREE.BufferGeometry[] = [];
      const slateParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const lancetParts: THREE.BufferGeometry[] = [];
      const oakDoorParts: THREE.BufferGeometry[] = [];
      const tympanumParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      const cx = -4.2; // Exact center of Overture footprint [-24.9 .. +16.7]
      const facadeZ = 36.2; // Strictly ahead of Overture footprint max Z (36.7) while steps (<=44.2) & parvis (<=48.2) stay well clear of Rue Notre-Dame (54.6)!
      const deckY = 1.25; // Monumental terrace base clear of east slope (+1.0 m) while grounded deep into west slope

      // Helper: pointed Gothic stone hood molding / blind arch recess on any cardinal face
      const addTowerLancet = (
        centerX: number,
        baseY: number,
        centerZ: number,
        yaw: number,
        w: number,
        h: number,
        mode: 'louver' | 'stained',
      ): void => {
        const halfD = 0.28;
        // Recessed dark or stained-glass backing slab
        const back = new THREE.BoxGeometry(w - 0.42, h - 0.45, 0.28);
        back.translate(0, baseY + (h - 0.45) * 0.5, 0.04);
        back.rotateY(yaw);
        back.translate(centerX, 0, centerZ);
        if (mode === 'stained') {
          lancetParts.push(back);
        } else {
          louverParts.push(back);
          // 3D horizontal slatted belfry louvers recessed inside the opening
          const slatCount = Math.max(4, Math.floor((h - 1.4) / 0.85));
          for (let s = 0; s < slatCount; s++) {
            const sy = baseY + 0.55 + (s + 0.5) * ((h - 1.6) / slatCount);
            const slat = new THREE.BoxGeometry(w - 0.48, 0.14, 0.34);
            slat.rotateX(0.38);
            slat.translate(0, sy, 0.16);
            slat.rotateY(yaw);
            slat.translate(centerX, 0, centerZ);
            louverParts.push(slat);
          }
        }

        // Carved limestone pointed Gothic archivolt surround + central stone mullion + sill
        const arch = makePointedArchivolt(w, h, 0.34, 0.44);
        arch.translate(0, baseY, 0.02);
        arch.rotateY(yaw);
        arch.translate(centerX, 0, centerZ);
        trimParts.push(arch);

        const sill = new THREE.BoxGeometry(w + 0.48, 0.32, halfD * 2.2);
        sill.translate(0, baseY - 0.14, 0.18);
        sill.rotateY(yaw);
        sill.translate(centerX, 0, centerZ);
        trimParts.push(sill);

        if (w >= 2.2) {
          const mullion = new THREE.BoxGeometry(0.22, h * 0.78, 0.34);
          mullion.translate(0, baseY + h * 0.39, 0.18);
          mullion.rotateY(yaw);
          mullion.translate(centerX, 0, centerZ);
          trimParts.push(mullion);
        }
      };

      // 1. Sunken monumental limestone foundation plinth grounding the entire 111 m Basilica & Chapel on slope
      const navePlinth = new THREE.BoxGeometry(42.2, 5.2, 92.0);
      navePlinth.translate(cx, deckY - 2.6, -10.0); // Spans Z = -56..+36, y = -3.95..+1.25 m
      stoneParts.push(navePlinth);

      const chapelPlinth = new THREE.BoxGeometry(32.4, 5.2, 22.0);
      chapelPlinth.translate(cx, deckY - 2.6, -63.5); // Spans Z = -74.5..-52.5
      stoneParts.push(chapelPlinth);

      const frontPlinth = new THREE.BoxGeometry(42.6, 5.2, 6.2);
      frontPlinth.translate(cx, deckY - 2.6, facadeZ + 2.4); // Front terrace ledge under triple portal
      stoneParts.push(frontPlinth);

      // 4 grand carved limestone entrance steps descending from triple portal porch onto parvis (Z = 39.2..42.4)
      for (let s = 0; s < 4; s++) {
        const stepH = deckY - s * 0.24;
        const step = new THREE.BoxGeometry(22.4 + s * 1.1, stepH + 2.8, 1.05);
        step.translate(cx, (stepH - 2.8) * 0.5, facadeZ + 4.95 + s * 0.85);
        trimParts.push(step);
      }

      // 2. Twin soaring 69 m Neo-Gothic buff-grey limestone towers:
      //    East Tower "La Tempérance" (cx - 14.8 = -19.0, beside Rue Saint-Sulpice)
      //    West Tower "La Persévérance" (cx + 14.8 = +10.6, bearing the historic gilded tower clock!)
      const towerOffset = 14.8;
      for (const side of [-1, 1]) {
        const tx = cx + side * towerOffset;
        const isPerseverance = side === 1;

        // Stage 1: heavy dressed-limestone tower base (y = deckY .. 16.0 m)
        const s1H = 16.0 - deckY;
        const s1 = new THREE.BoxGeometry(11.4, s1H, 11.4);
        s1.translate(tx, deckY + s1H * 0.5, facadeZ - 1.2);
        stoneParts.push(s1);

        // Beveled water-table plinth molding around tower base
        const wt = new THREE.BoxGeometry(12.2, 1.2, 12.2);
        wt.translate(tx, deckY + 0.6, facadeZ - 1.2);
        trimParts.push(wt);

        // Stage 2: lower Gothic gallery shaft (16.0 .. 31.2 m)
        const s2 = new THREE.BoxGeometry(11.0, 15.2, 11.0);
        s2.translate(tx, 23.6, facadeZ - 1.2);
        stoneParts.push(s2);

        // Stage 3: mid-belfry stage (31.2 .. 45.2 m)
        const s3 = new THREE.BoxGeometry(10.3, 14.0, 10.3);
        s3.translate(tx, 38.2, facadeZ - 1.2);
        stoneParts.push(s3);

        // Stage 4: upper grand bell chamber (45.2 .. 58.2 m)
        const s4 = new THREE.BoxGeometry(9.5, 13.0, 9.5);
        s4.translate(tx, 51.7, facadeZ - 1.2);
        stoneParts.push(s4);

        // Continuous projecting carved limestone stringcourse cornices dividing all 4 tower stages
        for (const [cy, cw, ch] of [
          [16.0, 12.2, 0.85],
          [31.2, 11.7, 0.9],
          [45.2, 11.1, 0.95],
          [58.1, 10.5, 1.05],
        ]) {
          const corn = new THREE.BoxGeometry(cw, ch, cw);
          corn.translate(tx, cy, facadeZ - 1.2);
          trimParts.push(corn);
        }

        // Open crenellated Gothic stone parapet balustrade around tower deck (y = 58.6 .. 60.6 m)
        for (let f = 0; f < 4; f++) {
          const ang = (f * Math.PI) / 2;
          // Continuous parapet wall base
          const pBase = new THREE.BoxGeometry(8.2, 1.05, 0.65);
          pBase.translate(0, 59.1, 4.6);
          pBase.rotateY(ang);
          pBase.translate(tx, 0, facadeZ - 1.2);
          trimParts.push(pBase);
          // 5 crisp Gothic merlons / battlements along each parapet face
          for (let m = -2; m <= 2; m++) {
            const merlon = new THREE.BoxGeometry(0.95, 0.95, 0.68);
            merlon.translate(m * 1.65, 60.05, 4.6);
            merlon.rotateY(ang);
            merlon.translate(tx, 0, facadeZ - 1.2);
            trimParts.push(merlon);
          }
        }

        // Stepped Gothic corner buttresses transitioning into 4 soaring OCTAGONAL CORNER TURRET PINNACLES (up to 69 m!)
        for (const bx of [-1, 1]) {
          for (const bz of [-1, 1]) {
            // Lower heavy square buttress pier (deckY .. 31.2 m)
            const b1 = new THREE.BoxGeometry(1.95, 31.2 - deckY, 1.95);
            b1.translate(tx + bx * 5.25, deckY + (31.2 - deckY) * 0.5, facadeZ - 1.2 + bz * 5.25);
            stoneParts.push(b1);

            // Sloped weathering cap at y = 31.4 m
            const cap1 = new THREE.ConeGeometry(1.42, 0.9, 4);
            cap1.rotateY(Math.PI / 4);
            cap1.translate(tx + bx * 5.25, 31.65, facadeZ - 1.2 + bz * 5.25);
            trimParts.push(cap1);

            // Mid-stage engaged octagonal buttress turret (31.2 .. 45.2 m)
            const b2 = new THREE.CylinderGeometry(1.02, 1.12, 14.2, 8);
            b2.translate(tx + bx * 4.95, 38.3, facadeZ - 1.2 + bz * 4.95);
            stoneParts.push(b2);

            // Upper engaged octagonal corner turret (45.2 .. 58.6 m)
            const b3 = new THREE.CylinderGeometry(0.92, 1.0, 13.4, 8);
            b3.translate(tx + bx * 4.62, 51.9, facadeZ - 1.2 + bz * 4.62);
            stoneParts.push(b3);

            // Soaring freestanding octagonal corner turret pinnacle rising above the parapet (58.6 .. 69.0 m!)
            const px = tx + bx * 4.58;
            const pz = facadeZ - 1.2 + bz * 4.58;
            const turShaft = new THREE.CylinderGeometry(0.86, 0.94, 4.4, 8);
            turShaft.translate(px, 60.8, pz);
            trimParts.push(turShaft);

            // Carved octagonal collar ring & miniature gablets
            const turCollar = new THREE.CylinderGeometry(1.06, 0.98, 0.55, 8);
            turCollar.translate(px, 63.15, pz);
            trimParts.push(turCollar);

            // Steep octagonal Gothic spirelet reaching y = 68.4 m
            const turSpire = new THREE.ConeGeometry(0.92, 5.2, 8);
            turSpire.translate(px, 65.95, pz);
            trimParts.push(turSpire);

            // Gilded finial fleur-de-lis tip reaching ~69.2 m!
            const finialBall = new THREE.SphereGeometry(0.19, 8, 6);
            finialBall.translate(px, 68.65, pz);
            const finialTip = new THREE.ConeGeometry(0.14, 0.72, 6);
            finialTip.translate(px, 69.05, pz);
            goldParts.push(finialBall, finialTip);
          }
        }

        // Recessed octagonal rooftop bell-lantern turret + patinated copper cap + gilded cross on tower deck
        const roofCap = new THREE.CylinderGeometry(2.6, 2.9, 2.4, 8);
        roofCap.translate(tx, 59.4, facadeZ - 1.2);
        stoneParts.push(roofCap);
        const copperCone = new THREE.ConeGeometry(2.75, 2.6, 8);
        copperCone.translate(tx, 61.85, facadeZ - 1.2);
        copperParts.push(copperCone);
        addCross(goldParts, tx, 63.1, facadeZ - 1.2, 2.4);

        // Ground-floor recessed Gothic pointed-arch blind lancet & carved oak side entry on each tower base
        {
          const pZ = facadeZ + 4.5;
          for (let step = 0; step < 2; step++) {
            const arch = makePointedArchivolt(4.4 - step * 0.58, 10.2 - step * 0.42, 0.34, 0.48);
            arch.translate(tx, deckY, pZ + 0.48 - step * 0.36);
            trimParts.push(arch);
          }
          const sideDoor = new THREE.BoxGeometry(2.9, 5.8, 0.34);
          sideDoor.translate(tx, deckY + 2.9, pZ + 0.14);
          oakDoorParts.push(sideDoor);
          const sideLintel = new THREE.BoxGeometry(3.3, 0.32, 0.52);
          sideLintel.translate(tx, deckY + 5.95, pZ + 0.22);
          trimParts.push(sideLintel);
          // Carved Gothic recessed stone lancet tympanum above side door (lets the central triple portail shine!)
          const sideBack = new THREE.BoxGeometry(2.5, 2.7, 0.24);
          sideBack.translate(tx, deckY + 7.45, pZ + 0.1);
          louverParts.push(sideBack);
          const sideMull = new THREE.BoxGeometry(0.18, 2.5, 0.32);
          sideMull.translate(tx, deckY + 7.45, pZ + 0.18);
          trimParts.push(sideMull);
        }

        // Stage 2 (16.5 .. 30.2 m): Tall paired pointed stained-glass lancets on front & outer flank
        for (const faceAng of [0, side * (Math.PI / 2)]) {
          for (const ox of [-2.05, 2.05]) {
            const localPos = new THREE.Vector3(ox, 0, 5.52).applyAxisAngle(new THREE.Vector3(0, 1, 0), faceAng);
            addTowerLancet(tx + localPos.x, 17.6, facadeZ - 1.2 + localPos.z, faceAng, 2.55, 11.4, 'stained');
          }
        }

        // Stage 3 (32.0 .. 44.2 m): Tall louvered Gothic belfry lancets on all 4 sides
        // (On Persévérance front face: iconic GILDED TOWER CLOCK centered above paired blind lancets!)
        for (let f = 0; f < 4; f++) {
          const ang = (f * Math.PI) / 2;
          if (f === 0 && isPerseverance) {
            // Carved circular limestone clock frame + gilded bezel + 512px gilded Roman-numeral clock dial!
            const clockY = 38.2;
            const clockZ = facadeZ - 1.2 + 5.24;
            const stoneRing = new THREE.TorusGeometry(2.72, 0.34, 10, 32);
            stoneRing.translate(tx, clockY, clockZ + 0.08);
            trimParts.push(stoneRing);
            const goldBezel = new THREE.TorusGeometry(2.42, 0.14, 8, 32);
            goldBezel.translate(tx, clockY, clockZ + 0.18);
            goldParts.push(goldBezel);
            const clockBacking = new THREE.CylinderGeometry(2.46, 2.46, 0.24, 28);
            clockBacking.rotateX(Math.PI / 2);
            clockBacking.translate(tx, clockY, clockZ + 0.02);
            stoneParts.push(clockBacking);

            const clockFaceGeo = new THREE.CircleGeometry(2.38, 32);
            clockFaceGeo.translate(tx, clockY, clockZ + 0.2);
            const clockFaceMesh = new THREE.Mesh(clockFaceGeo, ndClockMat);
            grp.add(clockFaceMesh);
            this.disposables.push(clockFaceGeo);

            // Narrow flanking Gothic lancets framing the clock
            for (const ox of [-3.4, 3.4]) {
              addTowerLancet(tx + ox, 33.4, facadeZ - 1.2 + 5.18, 0, 1.45, 9.2, 'louver');
            }
          } else {
            for (const ox of [-1.95, 1.95]) {
              const lp = new THREE.Vector3(ox, 0, 5.18).applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
              addTowerLancet(tx + lp.x, 32.8, facadeZ - 1.2 + lp.z, ang, 2.55, 10.6, 'louver');
            }
          }
        }

        // Stage 4 (46.0 .. 57.2 m): Grand twin-light louvered belfry lancet on all 4 sides of upper bell chamber!
        for (let f = 0; f < 4; f++) {
          const ang = (f * Math.PI) / 2;
          const lp = new THREE.Vector3(0, 0, 4.78).applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
          addTowerLancet(tx + lp.x, 46.6, facadeZ - 1.2 + lp.z, ang, 4.5, 9.8, 'louver');
        }
      }

      // 3. Central Neo-Gothic Connecting Bay (X = cx - 9.2 .. cx + 9.2, y = deckY .. 48 m)
      // Recessed main facade wall behind the triple-portal porch arcade so the arcade has real 2.6 m shadow depth!
      const centerUpperWall = new THREE.BoxGeometry(19.2, 20.6, 8.8);
      centerUpperWall.translate(cx, 15.8 + 10.3, facadeZ - 1.0); // y = 15.8..36.4, front face z = facadeZ + 3.4
      stoneParts.push(centerUpperWall);

      // Deeply recessed lower porch back-wall (behind the 3 grand Gothic entry arches!)
      const porchBackWall = new THREE.BoxGeometry(19.0, 15.0 - deckY, 6.4);
      porchBackWall.translate(cx, deckY + (15.0 - deckY) * 0.5, facadeZ - 1.8); // front face at z = facadeZ + 1.4
      stoneParts.push(porchBackWall);

      // Vaulted porch ceiling soffit slab closing the top of the recessed triple-portal arcade
      const porchCeiling = new THREE.BoxGeometry(19.4, 1.1, 4.2);
      porchCeiling.translate(cx, 15.25, facadeZ + 2.4);
      stoneParts.push(porchCeiling);

      // Dark shadowed recessed porch side cheeks inside the 3 arcade bays
      for (const pierX of [-8.85, -3.15, 3.15, 8.85]) {
        const pier = new THREE.BoxGeometry(1.35, 15.0 - deckY, 3.2);
        pier.translate(cx + pierX, deckY + (15.0 - deckY) * 0.5, facadeZ + 2.95);
        stoneParts.push(pier);

        // Molded Gothic pier plinth base & capital
        const pBase = new THREE.BoxGeometry(1.72, 1.0, 3.55);
        pBase.translate(cx + pierX, deckY + 0.5, facadeZ + 2.95);
        const pCap = new THREE.BoxGeometry(1.68, 0.72, 3.48);
        pCap.translate(cx + pierX, 9.6, facadeZ + 2.95);
        trimParts.push(pBase, pCap);
      }

      // 3a. Recessed Triple Gothic Pointed-Arch Entry Arcade (*Triple Portail*)
      const portalSpecs: ReadonlyArray<{ ox: number; w: number; h: number }> = [
        { ox: -6.0, w: 5.1, h: 12.2 },
        { ox: 0.0, w: 6.1, h: 13.4 },
        { ox: 6.0, w: 5.1, h: 12.2 },
      ];
      for (const ps of portalSpecs) {
        const px = cx + ps.ox;

        // 3 receding stepped pointed stone archivolts framing the outer porch arcade (z = facadeZ + 4.55 -> +3.1)
        for (let step = 0; step < 3; step++) {
          const w = ps.w - step * 0.58;
          const h = ps.h - step * 0.44;
          const arch = makePointedArchivolt(w, h, 0.38, 0.62);
          arch.translate(px, deckY, facadeZ + 4.15 - step * 0.52);
          trimParts.push(arch);

          // Slim clustered Gothic jamb colonnettes tucked into each archivolt order
          for (const side of [-1, 1]) {
            const col = new THREE.CylinderGeometry(0.13, 0.15, h * 0.61, 6);
            col.translate(px + side * (w * 0.5 - 0.22), deckY + h * 0.305, facadeZ + 4.46 - step * 0.52);
            trimParts.push(col);
          }
        }

        // Steep carved Gothic gablet hood (wimperg) + gilded finial crowning each portal arch
        const gHalf = ps.w * 0.52;
        trimParts.push(
          makeBeam(
            new THREE.Vector3(px - gHalf, deckY + ps.h * 0.64, facadeZ + 4.65),
            new THREE.Vector3(px, deckY + ps.h + 1.35, facadeZ + 4.65),
            0.34,
            0.44,
          ),
          makeBeam(
            new THREE.Vector3(px + gHalf, deckY + ps.h * 0.64, facadeZ + 4.65),
            new THREE.Vector3(px, deckY + ps.h + 1.35, facadeZ + 4.65),
            0.34,
            0.44,
          ),
        );
        const finial = new THREE.ConeGeometry(0.22, 0.85, 4);
        finial.translate(px, deckY + ps.h + 1.78, facadeZ + 4.65);
        goldParts.push(finial);

        // Deeply recessed carved dark-oak Gothic double doors set cleanly against porchBackWall (z = facadeZ + 1.55)
        const doorW = ps.w - 1.72;
        const doorH = ps.h * 0.59;
        const doorBox = new THREE.BoxGeometry(doorW, doorH, 0.38);
        doorBox.translate(px, deckY + doorH * 0.5, facadeZ + 1.62);
        oakDoorParts.push(doorBox);

        // Carved limestone transom bar + recessed Gothic stained-glass tympanum above each double door
        const lintel = new THREE.BoxGeometry(doorW + 0.45, 0.36, 0.55);
        lintel.translate(px, deckY + doorH + 0.16, facadeZ + 1.72);
        trimParts.push(lintel);

        const tympH = ps.h - 1.35 - doorH;
        const tympBox = new THREE.BoxGeometry(doorW * 0.86, Math.max(1.5, tympH), 0.28);
        tympBox.translate(px, deckY + doorH + tympH * 0.46, facadeZ + 1.58);
        tympanumParts.push(tympBox);

        // Inner recessed pointed stone door-surround arch against porch back wall
        const innerArch = makePointedArchivolt(ps.w - 1.1, ps.h - 0.85, 0.3, 0.36);
        innerArch.translate(px, deckY, facadeZ + 1.55);
        trimParts.push(innerArch);
      }

      // 3b. Sculpted Gallery Balustrade & 3 Gothic Canopy Statue Niches (St. Joseph, Virgin Mary, St. John the Baptist)
      const galleryLedge = new THREE.BoxGeometry(19.8, 0.95, 2.2);
      galleryLedge.translate(cx, 16.05, facadeZ + 3.9);
      trimParts.push(galleryLedge);

      // Carved stone balustrade parapet along the gallery ledge
      for (let bx = -8.4; bx <= 8.4; bx += 1.4) {
        const bal = new THREE.BoxGeometry(0.28, 0.95, 0.32);
        bal.translate(cx + bx, 17.0, facadeZ + 4.75);
        trimParts.push(bal);
      }
      const galleryRail = new THREE.BoxGeometry(19.6, 0.26, 0.44);
      galleryRail.translate(cx, 17.55, facadeZ + 4.75);
      trimParts.push(galleryRail);

      for (const [ox, statueScale] of [[-5.9, 0.95], [0, 1.12], [5.9, 0.95]] as const) {
        const sx = cx + ox;
        // Recessed pointed limestone niche back & twin flanking colonnettes
        const nicheBack = new THREE.BoxGeometry(1.75, 4.1, 0.32);
        nicheBack.translate(sx, 19.3, facadeZ + 3.52);
        louverParts.push(nicheBack);

        const nicheArch = makePointedArchivolt(2.25, 4.4, 0.26, 0.65);
        nicheArch.translate(sx, 17.25, facadeZ + 3.45);
        trimParts.push(nicheArch);

        const nichePed = new THREE.BoxGeometry(1.45, 0.9, 0.95);
        nichePed.translate(sx, 17.35, facadeZ + 3.85);
        trimParts.push(nichePed);

        // Tall pierced Gothic spirelet canopy hood (baldaquin) crowning each statue niche
        const canopyBase = new THREE.BoxGeometry(1.9, 0.65, 1.15);
        canopyBase.translate(sx, 21.85, facadeZ + 3.9);
        const canopySpire = new THREE.ConeGeometry(0.92, 2.45, 4);
        canopySpire.rotateY(Math.PI / 4);
        canopySpire.translate(sx, 23.35, facadeZ + 3.9);
        trimParts.push(canopyBase, canopySpire);

        // Sculpted gilded bronze statue silhouette inside the niche
        const robe = new THREE.CylinderGeometry(0.28 * statueScale, 0.42 * statueScale, 2.35 * statueScale, 8);
        robe.translate(sx, 17.85 + 1.18 * statueScale, facadeZ + 3.88);
        const shoulders = new THREE.SphereGeometry(0.32 * statueScale, 8, 6);
        shoulders.scale(1.15, 0.72, 0.85);
        shoulders.translate(sx, 17.85 + 2.28 * statueScale, facadeZ + 3.88);
        const head = new THREE.SphereGeometry(0.23 * statueScale, 8, 6);
        head.translate(sx, 17.85 + 2.68 * statueScale, facadeZ + 3.88);
        goldParts.push(robe, shoulders, head);
      }

      // 3c. Central Leaded Rose Window in Deeply Sculpted Carved Stone Frame & 3D Radial Tracery (y = 29.2 m)
      const roseY = 29.2;
      const roseZ = facadeZ + 3.55;
      // Outer pointed Gothic enframement arch enclosing the rose window
      const roseHood = makePointedArchivolt(10.8, 11.4, 0.56, 0.72);
      roseHood.translate(cx, 23.6, facadeZ + 3.38);
      trimParts.push(roseHood);

      // Sculpted concentric stone torus rings & closed cylindrical collar (no open cylinder shell!)
      const roseOuterTorus = new THREE.TorusGeometry(4.42, 0.46, 12, 36);
      roseOuterTorus.translate(cx, roseY, roseZ + 0.32);
      const roseInnerTorus = new THREE.TorusGeometry(3.98, 0.22, 10, 32);
      roseInnerTorus.translate(cx, roseY, roseZ + 0.2);
      const roseHub = new THREE.CylinderGeometry(0.58, 0.58, 0.36, 12);
      roseHub.rotateX(Math.PI / 2);
      roseHub.translate(cx, roseY, roseZ + 0.16);
      trimParts.push(roseOuterTorus, roseInnerTorus, roseHub);

      // 12 real 3D carved limestone radial Gothic tracery spokes in front of the leaded rose glass!
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const spoke = new THREE.BoxGeometry(0.14, 3.88, 0.22);
        spoke.translate(0, 1.94, 0);
        spoke.rotateZ(a);
        spoke.translate(cx, roseY, roseZ + 0.18);
        trimParts.push(spoke);
      }

      // Glowing 512px leaded Rose Window recessed cleanly inside the sculpted stone tracery frame
      const roseGeo = new THREE.CircleGeometry(4.02, 36);
      roseGeo.translate(cx, roseY, roseZ + 0.08);
      const roseMesh = new THREE.Mesh(roseGeo, roseMat);
      grp.add(roseMesh);
      this.disposables.push(roseGeo);

      // Flanking blind Gothic lancet panels bridging the Rose Window bay smoothly into the twin towers
      for (const sx of [-7.45, 7.45]) {
        const blindArch = makePointedArchivolt(2.4, 9.4, 0.28, 0.42);
        blindArch.translate(cx + sx, 24.5, facadeZ + 3.35);
        trimParts.push(blindArch);
      }

      // 3d. Upper Central Balustrade, Pointed Gothic Gable, Twin Gable Pinnacles & Gilded Rooftop Cross
      const upperCornice = new THREE.BoxGeometry(19.8, 1.0, 1.8);
      upperCornice.translate(cx, 36.2, facadeZ + 3.55);
      trimParts.push(upperCornice);

      for (let bx = -7.8; bx <= 7.8; bx += 1.3) {
        const merlon = new THREE.BoxGeometry(0.55, 1.15, 0.48);
        merlon.translate(cx + bx, 37.25, facadeZ + 4.15);
        trimParts.push(merlon);
      }

      const gableShape = new THREE.Shape();
      gableShape.moveTo(-9.6, 0);
      gableShape.lineTo(9.6, 0);
      gableShape.lineTo(0, 8.6);
      gableShape.closePath();
      const gable = new THREE.ExtrudeGeometry(gableShape, { depth: 3.2, bevelEnabled: false });
      gable.translate(cx, 36.4, facadeZ + 0.6);
      stoneParts.push(gable);

      // Raking limestone gable coping beams & central pointed Gothic gable trefoil lancet
      trimParts.push(
        makeBeam(
          new THREE.Vector3(cx - 9.75, 36.4, facadeZ + 3.85),
          new THREE.Vector3(cx, 45.2, facadeZ + 3.85),
          0.46,
          0.62,
        ),
        makeBeam(
          new THREE.Vector3(cx + 9.75, 36.4, facadeZ + 3.85),
          new THREE.Vector3(cx, 45.2, facadeZ + 3.85),
          0.46,
          0.62,
        ),
      );
      addTowerLancet(cx, 37.5, facadeZ + 3.85, 0, 2.3, 4.8, 'louver');

      // Twin slender octagonal pinnacles flanking the central gable
      for (const side of [-1, 1]) {
        const gp = new THREE.CylinderGeometry(0.58, 0.66, 3.8, 8);
        gp.translate(cx + side * 8.95, 38.4, facadeZ + 3.65);
        const gs = new THREE.ConeGeometry(0.62, 2.6, 8);
        gs.translate(cx + side * 8.95, 41.6, facadeZ + 3.65);
        trimParts.push(gp, gs);
      }
      // Iconic gilded rooftop cross crowning the central Gothic gable!
      addCross(goldParts, cx, 45.1, facadeZ + 3.65, 3.8);

      // 4. Full Buttressed Limestone Nave (Z = +32 .. -54 m) Completely Enveloping Overture Footprint
      const naveLen = 86.0;
      const naveCenterZ = -11.0; // Z = -54 .. +32 (seamlessly meets central facade wall & twin towers!)
      const naveW = 39.6;
      const naveH = 25.0 - deckY;
      const naveBody = new THREE.BoxGeometry(naveW, naveH, naveLen);
      naveBody.translate(cx, deckY + naveH * 0.5, naveCenterZ);
      stoneParts.push(naveBody);

      // Molded eaves cornice & battlemented limestone parapet along both nave flanks
      for (const side of [-1, 1]) {
        const eaves = new THREE.BoxGeometry(1.15, 0.9, naveLen + 0.6);
        eaves.translate(cx + side * (naveW * 0.5 + 0.15), 25.1, naveCenterZ);
        const parapet = new THREE.BoxGeometry(0.55, 1.35, naveLen + 0.2);
        parapet.translate(cx + side * (naveW * 0.5 + 0.1), 26.15, naveCenterZ);
        trimParts.push(eaves, parapet);

        // 7 rhythmic Gothic nave bays: stepped side buttresses w/ pinnacles & tall stained-glass lancets
        for (let b = 0; b < 7; b++) {
          const bz = 24.0 - b * 12.0;
          // Buttress pier between windows
          const buttZ = bz - 6.0;
          const bLow = new THREE.BoxGeometry(1.45, 16.0 - deckY, 1.55);
          bLow.translate(cx + side * (naveW * 0.5 + 0.62), deckY + (16.0 - deckY) * 0.5, buttZ);
          const bHigh = new THREE.BoxGeometry(1.05, 10.6, 1.35);
          bHigh.translate(cx + side * (naveW * 0.5 + 0.42), 21.3, buttZ);
          const bPinn = new THREE.ConeGeometry(0.68, 2.4, 4);
          bPinn.rotateY(Math.PI / 4);
          bPinn.translate(cx + side * (naveW * 0.5 + 0.42), 27.8, buttZ);
          stoneParts.push(bLow, bHigh);
          trimParts.push(bPinn);

          // Tall pointed Gothic stained-glass nave lancet window (y = 6.5 .. 22.0 m)
          addTowerLancet(
            cx + side * (naveW * 0.5 + 0.04),
            6.8,
            bz,
            side * (Math.PI / 2),
            3.6,
            14.4,
            'stained',
          );
        }
      }

      // 5. Steep Pitched Slate Nave Roof (y = 24.8 .. 38.4 m) with Copper Ridge Cresting & 6 Pairs of Dormer Vents
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-18.8, 0);
      roofShape.lineTo(18.8, 0);
      roofShape.lineTo(0, 13.6);
      roofShape.closePath();
      const naveRoof = new THREE.ExtrudeGeometry(roofShape, { depth: naveLen, bevelEnabled: false });
      naveRoof.translate(cx, 24.8, -54.0);
      slateParts.push(naveRoof);

      // Patinated verdigris-copper ridge crest beam crowning the steep slate roof
      const ridgeBeam = new THREE.BoxGeometry(0.55, 0.85, naveLen + 0.4);
      ridgeBeam.translate(cx, 38.55, naveCenterZ);
      copperParts.push(ridgeBeam);

      // 6 pairs of pitched Gothic slate roof dormer vents (lucarnes) along both slopes of the nave roof!
      for (let d = 0; d < 6; d++) {
        const dz = 18.0 - d * 12.0;
        for (const side of [-1, 1]) {
          const dx = cx + side * 11.4;
          const dy = 29.8;
          // Solid dormer housing embedded cleanly into roof slope
          const dormBody = new THREE.BoxGeometry(3.8, 2.5, 2.3);
          dormBody.translate(dx - side * 1.1, dy, dz);
          slateParts.push(dormBody);
          // Mini pitched triangular dormer gable hood
          const dormRoof = new THREE.ConeGeometry(1.75, 1.55, 4);
          dormRoof.rotateY(Math.PI / 4);
          dormRoof.scale(1.5, 1.0, 0.95);
          dormRoof.translate(dx - side * 0.9, dy + 2.0, dz);
          slateParts.push(dormRoof);
          // Recessed dark louvered dormer vent face
          const dormVent = new THREE.BoxGeometry(0.24, 1.75, 1.45);
          dormVent.translate(dx + side * 0.82, dy, dz);
          louverParts.push(dormVent);
          // Delicate copper dormer finial spire
          const dormFin = new THREE.CylinderGeometry(0.05, 0.08, 1.1, 5);
          dormFin.translate(dx + side * 0.4, dy + 3.1, dz);
          copperParts.push(dormFin);
        }
      }

      // 6. Rear Notre-Dame-du-Sacré-Cœur Apse Chapel (Z = -54 .. -73.5 m) & Verdigris-Copper Flèche Spirelet
      const chapelW = 30.8;
      const chapelH = 21.2 - deckY;
      const chapelBody = new THREE.BoxGeometry(chapelW, chapelH, 16.5);
      chapelBody.translate(cx, deckY + chapelH * 0.5, -62.0); // Z = -70.25 .. -53.75
      stoneParts.push(chapelBody);

      // Polygonal sanctuary apse projecting cleanly to Z = -73.6 m
      const apseCyl = new THREE.CylinderGeometry(10.8, 11.2, chapelH, 8);
      apseCyl.rotateY(Math.PI / 8);
      apseCyl.translate(cx, deckY + chapelH * 0.5, -66.8);
      stoneParts.push(apseCyl);

      // Chapel eaves cornice & steep pitched slate chapel roof + polygonal apse cone roof
      const chapCornice = new THREE.BoxGeometry(chapelW + 1.0, 0.85, 17.2);
      chapCornice.translate(cx, 21.3, -62.0);
      trimParts.push(chapCornice);

      const chapRoofShape = new THREE.Shape();
      chapRoofShape.moveTo(-15.0, 0);
      chapRoofShape.lineTo(15.0, 0);
      chapRoofShape.lineTo(0, 10.6);
      chapRoofShape.closePath();
      const chapRoof = new THREE.ExtrudeGeometry(chapRoofShape, { depth: 16.4, bevelEnabled: false });
      chapRoof.translate(cx, 21.2, -70.2);
      slateParts.push(chapRoof);

      const apseRoof = new THREE.ConeGeometry(11.1, 10.8, 8);
      apseRoof.rotateY(Math.PI / 8);
      apseRoof.translate(cx, 21.2 + 5.4, -66.8);
      slateParts.push(apseRoof);

      // Tall stained-glass Gothic lancets on rear Sacré-Cœur Chapel flanks & polygonal sanctuary apse
      for (const side of [-1, 1]) {
        addTowerLancet(cx + side * (chapelW * 0.5 + 0.04), 5.6, -59.5, side * (Math.PI / 2), 3.1, 12.2, 'stained');
        addTowerLancet(cx + side * (chapelW * 0.5 + 0.04), 5.6, -66.2, side * (Math.PI / 2), 3.1, 12.2, 'stained');
      }
      for (const apseAng of [Math.PI, Math.PI * 0.78, Math.PI * 1.22]) {
        const ax = cx + Math.sin(apseAng) * 10.6;
        const az = -66.8 + Math.cos(apseAng) * 10.6;
        addTowerLancet(ax, 5.6, az, apseAng, 2.7, 11.8, 'stained');
      }

      // Slender verdigris-copper Gothic flèche spirelet crowning the Sacré-Cœur Chapel ridge (y = 31.6 .. 45.5 m!)
      const flecheBase = new THREE.CylinderGeometry(1.45, 1.75, 4.2, 8);
      flecheBase.translate(cx, 33.4, -62.5);
      const flecheSpire = new THREE.ConeGeometry(1.45, 9.2, 8);
      flecheSpire.translate(cx, 40.1, -62.5);
      copperParts.push(flecheBase, flecheSpire);
      addCross(goldParts, cx, 44.6, -62.5, 2.4);

      // 7. Clean Terrain-Conforming Paved Parvis Forecourt & Place d'Armes Square Border
      //    Strictly OFF Rue Notre-Dame Ouest (centerline Z = +54.6, halfW = 2.6..4.1 m)!
      //    - Basilica Parvis:  X = [-25.4 .. +17.0], Z = [+35.8 .. +48.2] (>= 2.2 m clear of Rue Notre-Dame!)
      //    - Place d'Armes:    X = [-13.6 .. +21.6], Z = [+68.4 .. +109.4] (>= 3.8 m clear of ALL roads!)
      const buildTerrainPavedPad = (
        xMin: number,
        xMax: number,
        zMin: number,
        zMax: number,
        topBiasM: number,
        skirtDepthM: number,
      ): THREE.BufferGeometry => {
        const w = xMax - xMin;
        const d = zMax - zMin;
        const g = new THREE.BoxGeometry(w, 1.0, d, 4, 1, 4);
        const p = g.attributes.position as THREE.BufferAttribute;
        const midX = (xMin + xMax) * 0.5;
        const midZ = (zMin + zMax) * 0.5;
        for (let i = 0; i < p.count; i++) {
          const vx = p.getX(i) + midX;
          const vy = p.getY(i);
          const vz = p.getZ(i) + midZ;
          const surfY = sampleLocalRelY(vx, vz) + topBiasM;
          p.setXYZ(i, vx, vy > 0 ? surfY : surfY - skirtDepthM, vz);
        }
        g.computeVertexNormals();
        return g;
      };

      const paverParts: THREE.BufferGeometry[] = [
        buildTerrainPavedPad(cx - 21.2, cx + 21.2, facadeZ + 1.4, 48.2, 0.14, 1.8),
        buildTerrainPavedPad(-13.6, 21.6, 68.4, 109.4, 0.13, 1.8),
      ];

      // Clean low dressed-granite border curbing around Parvis front & Place d'Armes square perimeter
      const addCurbSegment = (x1: number, z1: number, x2: number, z2: number, width = 0.52, height = 0.34): void => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const mx = (x1 + x2) * 0.5;
        const mz = (z1 + z2) * 0.5;
        const y1 = sampleLocalRelY(x1, z1) + 0.14;
        const y2 = sampleLocalRelY(x2, z2) + 0.14;
        const yaw = Math.atan2(x2 - x1, z2 - z1);
        const curb = new THREE.BoxGeometry(width, height + 0.6, len);
        curb.rotateX(-Math.atan2(y2 - y1, len));
        curb.rotateY(yaw);
        curb.translate(mx, (y1 + y2) * 0.5 + height * 0.5 - 0.3, mz);
        trimParts.push(curb);
      };
      // Parvis front granite curb border (strictly at Z = 48.2, clear of Rue Notre-Dame!)
      addCurbSegment(cx - 21.2, 48.2, cx + 21.2, 48.2, 0.55, 0.24);
      // Place d'Armes square border curbing (strictly inside pedestrian square!)
      addCurbSegment(-13.6, 68.4, 21.6, 68.4, 0.58, 0.28);
      addCurbSegment(-13.6, 109.4, 21.6, 109.4, 0.58, 0.28);
      addCurbSegment(-13.6, 68.4, -13.6, 109.4, 0.58, 0.28);
      addCurbSegment(21.6, 68.4, 21.6, 109.4, 0.58, 0.28);

      // Historic Place d'Armes central Maisonneuve Monument stepped granite plinth & bronze column (at 4.0, 88.9)
      const monX = 4.0;
      const monZ = 88.9;
      const monBaseY = sampleLocalRelY(monX, monZ) + 0.14;
      const monStep1 = new THREE.CylinderGeometry(4.2, 4.5, 1.4, 8);
      monStep1.translate(monX, monBaseY + 0.2, monZ);
      const monStep2 = new THREE.CylinderGeometry(2.9, 3.2, 1.1, 8);
      monStep2.translate(monX, monBaseY + 1.35, monZ);
      const monPed = new THREE.BoxGeometry(2.4, 4.2, 2.4);
      monPed.translate(monX, monBaseY + 3.9, monZ);
      const monCap = new THREE.BoxGeometry(2.85, 0.45, 2.85);
      monCap.translate(monX, monBaseY + 6.15, monZ);
      trimParts.push(monStep1, monStep2, monPed, monCap);

      const monStatue = new THREE.CylinderGeometry(0.38, 0.54, 3.1, 8);
      monStatue.translate(monX, monBaseY + 7.9, monZ);
      const monHead = new THREE.SphereGeometry(0.28, 8, 6);
      monHead.translate(monX, monBaseY + 9.65, monZ);
      copperParts.push(monStatue, monHead);

      // Flush merged geometries cleanly into minimal draw calls (~10 total, fine props distance-culled!)
      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 5.8);
      const trGeo = assignBoxUVs(mergeGeometries(trimParts), 4.6);
      const lGeo = mergeGeometries(louverParts);
      const slGeo = assignBoxUVs(mergeGeometries(slateParts), 5.5);
      const cuGeo = assignBoxUVs(mergeGeometries(copperParts), 4.0);
      const lanGeo = mergeGeometries(lancetParts, true);
      const dGeo = mergeGeometries(oakDoorParts, true);
      const tGeo = mergeGeometries(tympanumParts, true);
      const gGeo = mergeGeometries(goldParts);
      const pavGeo = assignBoxUVs(mergeGeometries(paverParts), 4.2);

      const paverPbr = createLimestonePaverPbrMaps();
      const ndPaverMat = new THREE.MeshStandardMaterial({
        ...(paverPbr
          ? { map: paverPbr.map, normalMap: paverPbr.normalMap, roughnessMap: paverPbr.roughnessMap }
          : {}),
        color: paverPbr ? 0xd8d3c9 : 0xc5bfb3,
        roughness: 0.86,
        metalness: 0.04,
      });
      if (paverPbr) {
        this.disposables.push(paverPbr.map, paverPbr.normalMap, paverPbr.roughnessMap);
      }

      const ndFineGroup = new THREE.Group();
      ndFineGroup.add(
        new THREE.Mesh(lGeo, darkLouverMat),
        new THREE.Mesh(dGeo, darkOakMat),
        new THREE.Mesh(pavGeo, ndPaverMat),
      );
      grp.add(
        new THREE.Mesh(sGeo, ndLimestoneMat),
        new THREE.Mesh(trGeo, ndCarvedTrimMat),
        new THREE.Mesh(slGeo, slateRoofMat),
        new THREE.Mesh(cuGeo, verdigrisCopperMat),
        new THREE.Mesh(lanGeo, ndLancetMat),
        new THREE.Mesh(tGeo, this.notreDamePortalMat),
        new THREE.Mesh(gGeo, goldMat),
        ndFineGroup,
      );
      this.registerFineDetail(ndFineGroup, nx, nz, 900);
      this.root.add(grp);
      this.disposables.push(
        sGeo,
        trGeo,
        lGeo,
        slGeo,
        cuGeo,
        lanGeo,
        dGeo,
        tGeo,
        gGeo,
        pavGeo,
        ndPaverMat,
      );
    }

    // 9b. Mary, Queen of the World Cathedral (-22.9, 644.5) — 77m standing-seam verdigris-copper dome,
    // Corinthian column capitals & bases, 13 sculpted roof patron-saint statues & -3 m sunken foundation skirt
    {
      const mx = -22.9;
      const mz = 644.5;
      const my = this.terrain.getHeight(mx, mz);
      const grp = new THREE.Group();
      grp.position.set(mx, my, mz);
      // Local +Z faces René-Lévesque / Dorchester Square
      grp.rotation.y = -2.54;
      this.addOrientedCollider(mx, mz, 24.0, 46.0, -2.54);

      const stoneParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // -3.2 m sunken greystone foundation plinth skirts under main cathedral body & front portico + entrance steps
      const navePlinth = new THREE.BoxGeometry(33.0, 3.8, 66.0);
      navePlinth.translate(0, -1.3, 4.0); // Spans y = -3.2..+0.6 m
      const porticoPlinth = new THREE.BoxGeometry(32.0, 4.0, 12.5);
      porticoPlinth.translate(0, -1.2, 35.5);
      stoneParts.push(navePlinth, porticoPlinth);
      for (let s = 0; s < 3; s++) {
        const step = new THREE.BoxGeometry(28.5 + s * 1.2, 3.4 - s * 0.25, 1.3);
        step.translate(0, -1.4 - s * 0.12, 41.2 + s * 1.0);
        stoneParts.push(step);
      }

      // Classical octagonal plinth + cylindrical drum cleanly enveloping the Overture 63m white core
      const plinth = new THREE.CylinderGeometry(15.6, 16.0, 4.5, 16);
      plinth.translate(0, 34.5, 0);
      stoneParts.push(plinth);

      const drum = new THREE.CylinderGeometry(14.5, 14.8, 18.5, 28);
      drum.translate(0, 45.8, 0);
      stoneParts.push(drum);

      const drumCornice = new THREE.CylinderGeometry(15.6, 14.9, 2.2, 28);
      drumCornice.translate(0, 55.6, 0);
      stoneParts.push(drumCornice);

      // 16 paired Corinthian buttress pilasters (with molded bases & capitals!) & recessed arched windows ringing the drum
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const pil = new THREE.BoxGeometry(1.35, 16.2, 1.8);
        pil.rotateY(-ang);
        pil.translate(Math.cos(ang) * 14.85, 45.8, Math.sin(ang) * 14.85);
        const pilBase = new THREE.BoxGeometry(1.75, 0.9, 2.15);
        pilBase.rotateY(-ang);
        pilBase.translate(Math.cos(ang) * 14.9, 37.3, Math.sin(ang) * 14.9);
        const pilCap = new THREE.BoxGeometry(1.85, 0.95, 2.2);
        pilCap.rotateY(-ang);
        pilCap.translate(Math.cos(ang) * 14.9, 54.1, Math.sin(ang) * 14.9);
        stoneParts.push(pil, pilBase, pilCap);

        const midAng = ((i + 0.5) / 16) * Math.PI * 2;
        const win = new THREE.BoxGeometry(1.9, 9.2, 0.5);
        win.rotateY(-midAng + Math.PI / 2);
        win.translate(Math.cos(midAng) * 14.62, 46.2, Math.sin(midAng) * 14.62);
        winParts.push(win);
      }

      // Iconic scaled St. Peter's standing-seam verdigris-copper dome rising from y=56m cleanly past 75m (enveloping Overture core cleanly!)
      const dome = scaleUVs(
        new THREE.SphereGeometry(14.4, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52),
        8,
        3,
      );
      dome.scale(1, 20.8 / 14.4, 1);
      dome.translate(0, 56.2, 0);
      copperParts.push(dome);

      // 16 raised sculptural copper ribs curving up the dome
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        for (let s = 0; s < 5; s++) {
          const p0 = (s / 5) * Math.PI * 0.48;
          const p1 = ((s + 1) / 5) * Math.PI * 0.48;
          const v0 = new THREE.Vector3(
            Math.cos(ang) * Math.cos(p0) * 14.55,
            56.2 + Math.sin(p0) * 21.0,
            Math.sin(ang) * Math.cos(p0) * 14.55,
          );
          const v1 = new THREE.Vector3(
            Math.cos(ang) * Math.cos(p1) * 14.55,
            56.2 + Math.sin(p1) * 21.0,
            Math.sin(ang) * Math.cos(p1) * 14.55,
          );
          copperParts.push(makeBeam(v0, v1, 0.42, 0.42));
        }
      }

      // Gilded classical lantern cupola (enveloping Overture 77m top core) + golden orb & cross!
      const lanternBase = new THREE.CylinderGeometry(3.7, 4.1, 6.2, 14);
      lanternBase.translate(0, 77.6, 0);
      stoneParts.push(lanternBase);

      const lanternRoof = new THREE.ConeGeometry(3.8, 3.2, 14);
      lanternRoof.translate(0, 82.2, 0);
      goldParts.push(lanternRoof);

      const orb = new THREE.SphereGeometry(1.15, 10, 8);
      orb.translate(0, 84.3, 0);
      goldParts.push(orb);
      addCross(goldParts, 0, 85.1, 0, 4.4);

      // Neoclassical front portico colonnade + pediment facing René-Lévesque / Dorchester Square
      const porticoZ = 34.0;
      const porticoEntab = new THREE.BoxGeometry(28.6, 3.6, 8.8);
      porticoEntab.translate(0, 21.6, porticoZ);
      const porticoBalustrade = new THREE.BoxGeometry(28.8, 1.35, 1.1);
      porticoBalustrade.translate(0, 23.9, porticoZ + 3.5);
      stoneParts.push(porticoEntab, porticoBalustrade);

      const pedShape = new THREE.Shape();
      pedShape.moveTo(-14.5, 0);
      pedShape.lineTo(14.5, 0);
      pedShape.lineTo(0, 6.4);
      pedShape.closePath();
      const pediment = new THREE.ExtrudeGeometry(pedShape, { depth: 7.4, bevelEnabled: false });
      pediment.translate(0, 23.3, porticoZ - 3.7);
      stoneParts.push(pediment);

      // 6 colossal portico columns with sculpted square plinths, Attic torus bases, flared Corinthian capitals & abaci!
      for (let i = 0; i < 6; i++) {
        const cx = -11.0 + i * 4.4;
        const cz = porticoZ + 2.8;
        const colPlinth = new THREE.BoxGeometry(2.75, 0.85, 2.75);
        colPlinth.translate(cx, 1.0, cz);
        const colTorus = new THREE.CylinderGeometry(1.26, 1.42, 0.65, 12);
        colTorus.translate(cx, 1.72, cz);
        const colShaft = new THREE.CylinderGeometry(0.95, 1.12, 16.4, 12);
        colShaft.translate(cx, 10.2, cz);
        const colNeck = new THREE.TorusGeometry(1.0, 0.12, 6, 12);
        colNeck.rotateX(Math.PI / 2);
        colNeck.translate(cx, 18.35, cz);
        const colCap = new THREE.CylinderGeometry(1.48, 0.96, 1.25, 12);
        colCap.translate(cx, 18.95, cz);
        const colAbacus = new THREE.BoxGeometry(2.8, 0.45, 2.8);
        colAbacus.translate(cx, 19.75, cz);
        stoneParts.push(colPlinth, colTorus, colShaft, colNeck, colCap, colAbacus);
      }

      // 13 iconic sculpted patron-saint statues crowning the horizontal roofline balustrade (patinated bronze-copper on solid limestone pedestals!)
      for (let i = -6; i <= 6; i++) {
        const sx = i * 2.25;
        const baseY = 24.5;
        const pedH = i === 0 ? 1.85 : 1.25;
        const sz = porticoZ + 3.45;

        const pedestal = new THREE.BoxGeometry(1.05, pedH, 1.05);
        pedestal.translate(sx, baseY + pedH * 0.5, sz);
        const pedCap = new THREE.BoxGeometry(1.22, 0.22, 1.22);
        pedCap.translate(sx, baseY + pedH + 0.11, sz);
        stoneParts.push(pedestal, pedCap);

        // Sculpted multi-part classical saint silhouette (robed skirt + draped mantle/shoulders + sculpted head + staff/gesture)
        const sy0 = baseY + pedH + 0.22;
        const skirt = new THREE.CylinderGeometry(0.32, 0.48, 1.95, 8);
        skirt.translate(sx, sy0 + 0.98, sz);
        const torso = new THREE.BoxGeometry(0.82, 0.95, 0.46);
        torso.rotateY((i % 3 - 1) * 0.22);
        torso.translate(sx, sy0 + 2.35, sz);
        const head = new THREE.SphereGeometry(0.28, 8, 6);
        head.translate(sx, sy0 + 3.06, sz);
        // Subtle raised arm or bishop's crosier silhouette giving each patron saint distinct posture
        const armSide = i % 2 === 0 ? 1 : -1;
        const arm = new THREE.BoxGeometry(0.18, 0.9, 0.18);
        arm.rotateZ(armSide * -0.45);
        arm.translate(sx + armSide * 0.48, sy0 + 2.55, sz + 0.12);
        copperParts.push(skirt, torso, head, arm);
      }

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const wGeo = mergeGeometries(winParts);
      const cGeo = mergeGeometries(copperParts, true);
      const gGeo = mergeGeometries(goldParts);
      const mqFineGroup = new THREE.Group();
      mqFineGroup.add(new THREE.Mesh(wGeo, darkLouverMat));
      grp.add(
        new THREE.Mesh(sGeo, warmLimestoneMat),
        mqFineGroup,
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.registerFineDetail(mqFineGroup, mx, mz, 900);
      this.root.add(grp);
      this.disposables.push(sGeo, wGeo, cGeo, gGeo);
    }

    // 9c. Christ Church Cathedral (-166.7, 138.6) — 70m standing-seam verdigris-copper Gothic needle spire,
    // leaded Gothic lancet stained glass & -3 m sunken cruciform foundation skirt
    {
      const cx = -166.7;
      const cz = 138.6;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.599;
      this.addOrientedCollider(cx, cz, 14.5, 29.0, -0.599);

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const slateParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // -3.2 m sunken cruciform greystone foundation plinth skirt grounding Christ Church on Ste-Catherine slopes
      const navePlinth = new THREE.BoxGeometry(20.6, 3.8, 47.2);
      navePlinth.translate(0, -1.3, 0);
      const tranPlinth = new THREE.BoxGeometry(33.2, 3.8, 20.4);
      tranPlinth.translate(0, -1.3, 0);
      stoneParts.push(navePlinth, tranPlinth);

      // Steep Gothic slate nave & transept roofs crowning the 12.5m Overture cruciform base
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-9.6, 0);
      roofShape.lineTo(9.6, 0);
      roofShape.lineTo(0, 11.2);
      roofShape.closePath();
      const naveRoof = new THREE.ExtrudeGeometry(roofShape, { depth: 46, bevelEnabled: false });
      naveRoof.translate(0, 12.2, -23);
      slateParts.push(naveRoof);

      const transeptRoof = new THREE.ExtrudeGeometry(roofShape, { depth: 32, bevelEnabled: false });
      transeptRoof.rotateY(Math.PI / 2);
      transeptRoof.translate(-16, 12.2, 0);
      slateParts.push(transeptRoof);

      // Central Gothic limestone crossing tower rising cleanly from ground to 35m
      const towerLower = new THREE.BoxGeometry(11.4, 24.5, 11.4);
      towerLower.translate(0, 12.25, 0);
      stoneParts.push(towerLower);

      const towerBelfry = new THREE.BoxGeometry(10.0, 11.5, 10.0);
      towerBelfry.translate(0, 29.8, 0);
      stoneParts.push(towerBelfry);

      // 4 Gothic corner buttresses & spirelet pinnacles framing the base of the needle spire
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const butt = new THREE.BoxGeometry(1.5, 35.5, 1.5);
          butt.translate(sx * 4.8, 17.75, sz * 4.8);
          stoneParts.push(butt);

          const pin = new THREE.ConeGeometry(1.05, 5.8, 4);
          pin.rotateY(Math.PI / 4);
          pin.translate(sx * 4.6, 38.4, sz * 4.6);
          stoneParts.push(pin);
        }
      }

      // Glowing leaded Gothic lancet stained-glass windows on all 4 sides of the tower + gable ends
      for (let f = 0; f < 4; f++) {
        const ang = (f * Math.PI) / 2;
        for (const wx of [-1.8, 1.8]) {
          const lancet = new THREE.BoxGeometry(1.55, 7.4, 0.35);
          lancet.translate(wx, 29.5, 5.08);
          lancet.rotateY(ang);
          glassParts.push(lancet);
        }
      }
      for (const gz of [-23.1, 23.1]) {
        const gw = new THREE.BoxGeometry(4.6, 8.6, 0.35);
        gw.translate(0, 15.6, gz);
        glassParts.push(gw);
      }

      // Unmistakable soaring 70m standing-seam verdigris-copper octagonal Gothic needle spire!
      const spireBase = scaleUVs(new THREE.CylinderGeometry(4.2, 4.9, 4.0, 8), 4, 1);
      spireBase.translate(0, 37.2, 0);
      copperParts.push(spireBase);

      const needleSpire = scaleUVs(new THREE.ConeGeometry(4.25, 31.2, 8), 4, 5);
      needleSpire.translate(0, 54.6, 0); // Apex reaches 70.2m!
      copperParts.push(needleSpire);
      addCross(goldParts, 0, 69.8, 0, 2.8);

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts, true);
      const slGeo = assignBoxUVs(mergeGeometries(slateParts), 6.0);
      const glGeo = mergeGeometries(glassParts, true);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, greystoneMat),
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(slGeo, slateRoofMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, slGeo, glGeo, gGeo);
    }

    // 9d. St. Patrick's Basilica (239.3, 160.3) — 69m standing-seam emerald-copper Gothic steeple,
    // leaded Gothic lancet stained glass, clock tower & -3 m sunken foundation skirt
    {
      const sx = 239.3;
      const sz = 160.3;
      const sy = this.terrain.getHeight(sx, sz);
      const grp = new THREE.Group();
      grp.position.set(sx, sy, sz);
      grp.rotation.y = 2.724 - Math.PI / 2;
      this.addOrientedCollider(sx, sz, 15.0, 31.0, 2.724 - Math.PI / 2);

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // -3.2 m sunken greystone foundation plinth skirt + front threshold grounding St. Patrick's on René-Lévesque hill
      const stpPlinth = new THREE.BoxGeometry(30.4, 3.8, 56.8);
      stpPlinth.translate(0, -1.3, 0.6);
      const stpEntry = new THREE.BoxGeometry(15.0, 3.8, 6.2);
      stpEntry.translate(0, -1.3, 27.6);
      stoneParts.push(stpPlinth, stpEntry);

      // Pointed Gothic gable & steep emerald-patinated nave roof rising over the 15.5m Overture base
      const gableShape = new THREE.Shape();
      gableShape.moveTo(-14.5, 0);
      gableShape.lineTo(14.5, 0);
      gableShape.lineTo(0, 14.0);
      gableShape.closePath();
      const frontGable = new THREE.ExtrudeGeometry(gableShape, { depth: 3.5, bevelEnabled: false });
      frontGable.translate(0, 15.2, 22.5);
      stoneParts.push(frontGable);

      const naveRoof = assignBoxUVs(
        new THREE.ExtrudeGeometry(gableShape, { depth: 50, bevelEnabled: false }),
        5.0,
      );
      naveRoof.translate(0, 15.2, -26.5);
      copperParts.push(naveRoof);

      // Limestone front Gothic clock tower (y = 0..41m)
      const towerBase = new THREE.BoxGeometry(11.6, 41.0, 11.6);
      towerBase.translate(0, 20.5, 22.0);
      stoneParts.push(towerBase);

      for (const bx of [-1, 1]) {
        for (const bz of [-1, 1]) {
          const butt = new THREE.BoxGeometry(1.8, 41.5, 1.8);
          butt.translate(bx * 5.4, 20.75, 22.0 + bz * 5.4);
          stoneParts.push(butt);
          const pinn = new THREE.ConeGeometry(1.15, 5.2, 4);
          pinn.rotateY(Math.PI / 4);
          pinn.translate(bx * 5.2, 44.0, 22.0 + bz * 5.2);
          stoneParts.push(pinn);
        }
      }

      // Warm leaded Gothic lancet stained-glass windows on tower front & sides
      const mainLancet = new THREE.BoxGeometry(3.4, 10.6, 0.4);
      mainLancet.translate(0, 22.5, 27.95);
      glassParts.push(mainLancet);
      for (const side of [-1, 1]) {
        const sWin = new THREE.BoxGeometry(0.4, 8.4, 2.8);
        sWin.translate(side * 5.95, 24.5, 22.0);
        glassParts.push(sWin);
      }

      // Soaring 69m standing-seam emerald-copper Gothic steeple + gilded cross
      const steepleCollar = scaleUVs(new THREE.CylinderGeometry(4.4, 5.2, 3.6, 8), 4, 1);
      steepleCollar.translate(0, 42.6, 22.0);
      copperParts.push(steepleCollar);

      const steeple = scaleUVs(new THREE.ConeGeometry(4.45, 25.0, 8), 4, 4.5);
      steeple.translate(0, 56.5, 22.0); // Apex reaches 69.0m!
      copperParts.push(steeple);
      addCross(goldParts, 0, 68.8, 22.0, 2.8);

      // 4 glowing tower clock dials at y = 35.8m
      const clockParts: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 4; f++) {
        const ang = (f * Math.PI) / 2;
        const dial = new THREE.CircleGeometry(2.35, 20);
        dial.rotateY(ang);
        dial.translate(Math.sin(ang) * 5.92, 35.8, 22.0 + Math.cos(ang) * 5.92);
        clockParts.push(dial);
      }

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts, true);
      const glGeo = mergeGeometries(glassParts, true);
      const gGeo = mergeGeometries(goldParts);
      const clGeo = mergeGeometries(clockParts, true);
      const clockMesh = new THREE.Mesh(clGeo, gothicClockMat);
      grp.add(
        new THREE.Mesh(sGeo, greystoneMat),
        new THREE.Mesh(cGeo, emeraldCopperMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
        clockMesh,
      );
      this.registerFineDetail(clockMesh, sx, sz, 900);
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, glGeo, gGeo, clGeo);
    }

    // 9e. Saint-Jean-Baptiste Church (Plateau) (-827.8, -1763.2) — Baroque-Revival twin 54m standing-seam
    // copper-domed towers, central dome, leaded stained glass & -3 m sunken foundation skirt
    {
      const jx = -827.8;
      const jz = -1763.2;
      const jy = this.terrain.getHeight(jx, jz);
      const grp = new THREE.Group();
      grp.position.set(jx, jy, jz);
      // Local +Z faces NW directly toward Rue Rachel Est
      grp.rotation.y = -2.145;
      this.addOrientedCollider(jx, jz, 17.0, 33.0, -2.145);

      const stoneParts: THREE.BufferGeometry[] = [];
      const copperParts: THREE.BufferGeometry[] = [];
      const glassParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];

      // -3.2 m sunken greystone foundation plinth skirt + entrance apron grounding Saint-Jean-Baptiste on Rue Rachel
      const sjbPlinth = new THREE.BoxGeometry(40.6, 3.8, 54.0);
      sjbPlinth.translate(0, -1.3, 2.0);
      const sjbSteps = new THREE.BoxGeometry(28.0, 3.8, 5.2);
      sjbSteps.translate(0, -1.3, 27.6);
      stoneParts.push(sjbPlinth, sjbSteps);

      // Baroque-Revival pedimented frontispiece linking the twin bell towers
      const frontWall = new THREE.BoxGeometry(28.0, 24.5, 9.0);
      frontWall.translate(0, 12.25, 22.0);
      stoneParts.push(frontWall);

      const barPedShape = new THREE.Shape();
      barPedShape.moveTo(-11.5, 0);
      barPedShape.lineTo(11.5, 0);
      barPedShape.lineTo(0, 6.2);
      barPedShape.closePath();
      const barPed = new THREE.ExtrudeGeometry(barPedShape, { depth: 3.0, bevelEnabled: false });
      barPed.translate(0, 24.2, 24.2);
      stoneParts.push(barPed);

      // Twin 54m Baroque-Revival standing-seam copper-domed bell towers
      for (const side of [-1, 1]) {
        const tx = side * 14.5;
        const shaft = new THREE.BoxGeometry(9.6, 34.0, 9.6);
        shaft.translate(tx, 17.0, 22.0);
        stoneParts.push(shaft);

        const belfry = new THREE.CylinderGeometry(4.2, 4.6, 7.0, 8);
        belfry.translate(tx, 37.5, 22.0);
        stoneParts.push(belfry);

        // Baroque ogee verdigris-copper bell dome + lantern cupola peaking at 54m
        const tDome = scaleUVs(
          new THREE.SphereGeometry(4.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
          3.5,
          2,
        );
        tDome.scale(1, 7.6 / 4.5, 1);
        tDome.translate(tx, 41.0, 22.0);
        copperParts.push(tDome);

        const tLantern = new THREE.CylinderGeometry(1.25, 1.45, 3.2, 8);
        tLantern.translate(tx, 49.6, 22.0);
        stoneParts.push(tLantern);

        const tCap = scaleUVs(new THREE.ConeGeometry(1.35, 2.4, 8), 2, 1.5);
        tCap.translate(tx, 52.4, 22.0);
        copperParts.push(tCap);
        addCross(goldParts, tx, 53.4, 22.0, 2.2);

        // Warm lit leaded Gothic lancet belfry arch windows
        const win = new THREE.BoxGeometry(2.4, 5.4, 0.4);
        win.translate(tx, 37.4, 26.5);
        glassParts.push(win);
      }

      // Central Baroque domed sanctuary rising above the 17.7m Plateau nave
      const sancDrum = new THREE.CylinderGeometry(11.6, 12.2, 12.5, 24);
      sancDrum.translate(0, 24.0, -4.0);
      stoneParts.push(sancDrum);

      const sancCornice = new THREE.CylinderGeometry(12.6, 12.0, 1.6, 24);
      sancCornice.translate(0, 30.8, -4.0);
      stoneParts.push(sancCornice);

      const sancDome = scaleUVs(
        new THREE.SphereGeometry(11.4, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
        7,
        3,
      );
      sancDome.scale(1, 14.0 / 11.4, 1);
      sancDome.translate(0, 31.4, -4.0);
      copperParts.push(sancDome);

      const sancLantern = new THREE.CylinderGeometry(2.4, 2.8, 4.2, 10);
      sancLantern.translate(0, 46.8, -4.0);
      stoneParts.push(sancLantern);
      addCross(goldParts, 0, 48.8, -4.0, 3.0);

      // Sculpted stone torus surround + leaded stained-glass facade rose window
      const sjbRoseTorus = new THREE.TorusGeometry(3.35, 0.34, 8, 24);
      sjbRoseTorus.translate(0, 18.2, 26.62);
      stoneParts.push(sjbRoseTorus);
      const frontRoseGeo = new THREE.CircleGeometry(3.2, 24);
      frontRoseGeo.translate(0, 18.2, 26.58);
      grp.add(new THREE.Mesh(frontRoseGeo, roseMat));

      const sGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.5);
      const cGeo = mergeGeometries(copperParts, true);
      const glGeo = mergeGeometries(glassParts, true);
      const gGeo = mergeGeometries(goldParts);
      grp.add(
        new THREE.Mesh(sGeo, warmLimestoneMat),
        new THREE.Mesh(cGeo, verdigrisCopperMat),
        new THREE.Mesh(glGeo, this.stainedGlassMat),
        new THREE.Mesh(gGeo, goldMat),
      );
      this.root.add(grp);
      this.disposables.push(sGeo, cGeo, glGeo, gGeo, frontRoseGeo);
    }
  }

  /**
   * 9b. Three Iconic Montreal Skyline Crowns (11 merged draw calls total):
   * - 1000 De La Gauchetière (132.1, 752.9, rotY = -0.6109): verdigris-copper pyramid crown
   *   (197.5..225.5m), 4 granite+copper corner turrets (164..208m), skylight chevrons & spire (-> 244m) [4 DCs]
   * - Marché Bonsecours (1285.7, -435.0, rotY = +1.2235): 148×22m Montreal greystone neoclassical hall,
   *   twin Doric porticos, 24 warm lit arched windows, silver ribbed dome & cupola (-> 47.5m) [4 DCs]
   * - Aldred Building (878.6, -29.5, rotY = -0.5079): 1931 Art-Deco Indiana limestone 3-tier setback
   *   crown (80.2..98.8m), flanking 70.2m shoulder parapets, bronze spandrels, warm window slits & spire (-> 112m) [3 DCs]
   */
  private buildSkylineCrowns(): void {
    // === 1. 1000 De La Gauchetière (4 DCs) ===
    {
      const cx = 132.1;
      const cz = 752.9;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.6109;
      this.addOrientedCollider(cx, cz, 19.2, 23.4, -0.6109);

      const copperParts: THREE.BufferGeometry[] = [];
      const graniteParts: THREE.BufferGeometry[] = [];
      const skylightParts: THREE.BufferGeometry[] = [];
      const spireParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];

      // Inset solid granite shaft grounding the copper pyramid crown even from Mount Royal (~1.9 km away)
      const mainShaft = new THREE.BoxGeometry(37.4, 198.0, 46.0);
      mainShaft.translate(0, 99.0, 0);
      graniteParts.push(mainShaft);

      // DC 1: Oxidized verdigris-copper fascia collar, transverse postmodern gable dormers,
      // 4-sided pyramid crown (200.5..225.5m), 4 conical corner caps & diagonal hip ribs
      const collar = new THREE.BoxGeometry(39.4, 4.6, 48.0);
      collar.translate(0, 199.5, 0);
      copperParts.push(collar);

      // Transverse postmodern copper gable dormer cleanly enveloping Overture's 205m inner slab ([-18.9..18.6] × [-5.7..5.6])
      const dormerBase = new THREE.BoxGeometry(39.8, 7.6, 12.6);
      dormerBase.translate(0, 202.0, 0);
      copperParts.push(dormerBase);

      const dormerShape = new THREE.Shape();
      dormerShape.moveTo(-6.3, 0);
      dormerShape.lineTo(6.3, 0);
      dormerShape.lineTo(0, 5.4);
      dormerShape.closePath();
      const dormerRoof = new THREE.ExtrudeGeometry(dormerShape, {
        depth: 39.8,
        bevelEnabled: false,
      });
      dormerRoof.rotateY(Math.PI / 2);
      dormerRoof.translate(-19.9, 205.7, 0);
      copperParts.push(dormerRoof);

      // Signature 4-sided pyramidal copper crown (y = 200.5..225.5m; base 39.2m × 47.7m)
      const pyramid = new THREE.CylinderGeometry(2.6, 27.2, 25.0, 4);
      pyramid.rotateY(Math.PI / 4);
      pyramid.scale(1.02, 1.0, 1.24);
      pyramid.translate(0, 213.0, 0);
      copperParts.push(pyramid);

      // 4 cylindrical granite+copper corner rotunda turrets rising cleanly above 165m notches
      const hx0 = 19.62;
      const hz0 = 23.85;
      const hx1 = 1.88;
      const hz1 = 2.28;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = sx * 19.4;
          const tz = sz * 23.4;

          // Granite cylindrical corner drum (164..199m)
          const drum = new THREE.CylinderGeometry(4.6, 4.6, 35.0, 16);
          drum.translate(tx, 181.5, tz);
          graniteParts.push(drum);

          // Copper eaves collar ring & conical cap (198.5..208.0m)
          const eaves = new THREE.CylinderGeometry(5.05, 5.15, 0.9, 16);
          eaves.translate(tx, 198.6, tz);
          copperParts.push(eaves);

          const cap = new THREE.ConeGeometry(4.9, 9.5, 16);
          cap.translate(tx, 203.25, tz);
          copperParts.push(cap);

          // Heavy diagonal copper hip ridge rib tracing pyramid corner edge
          copperParts.push(
            makeBeam(
              new THREE.Vector3(sx * hx0, 200.5, sz * hz0),
              new THREE.Vector3(sx * hx1, 225.5, sz * hz1),
              0.72,
              0.72,
            ),
          );
        }
      }

      // Horizontal copper cornice ribs banding the pyramid at y = 208m & y = 216m
      for (const bandY of [208.0, 216.0]) {
        const t = (bandY - 200.5) / 25.0;
        const bx = hx0 + (hx1 - hx0) * t + 0.16;
        const bz = hz0 + (hz1 - hz0) * t + 0.16;
        for (const sz of [-1, 1]) {
          copperParts.push(
            makeBeam(
              new THREE.Vector3(-bx, bandY, sz * bz),
              new THREE.Vector3(bx, bandY, sz * bz),
              0.42,
              0.42,
            ),
          );
        }
        for (const sx of [-1, 1]) {
          copperParts.push(
            makeBeam(
              new THREE.Vector3(sx * bx, bandY, -bz),
              new THREE.Vector3(sx * bx, bandY, bz),
              0.42,
              0.42,
            ),
          );
        }
      }

      // Vertical granite mullion pilasters framing the upper crown collar
      for (const sx of [-12, -4, 4, 12]) {
        for (const sz of [-1, 1]) {
          const mul = new THREE.BoxGeometry(0.9, 5.2, 0.7);
          mul.translate(sx, 199.4, sz * 24.1);
          graniteParts.push(mul);
        }
      }
      for (const sz of [-15, -8, 8, 15]) {
        for (const sx of [-1, 1]) {
          const mul = new THREE.BoxGeometry(0.7, 5.2, 0.9);
          mul.translate(sx * 19.8, 199.4, sz);
          graniteParts.push(mul);
        }
      }

      // DC 3: Glowing skylight chevrons on all 4 pyramid slopes + glowing gable pediment inserts + apex lantern
      const addSlopeChevron = (
        yBot: number,
        yTop: number,
        widthFrac: number,
        axis: 'z' | 'x',
        sign: number,
      ): void => {
        const tBot = (yBot - 200.5) / 25.0;
        const tTop = (yTop - 200.5) / 25.0;
        if (axis === 'z') {
          const zBot = sign * (hz0 + (hz1 - hz0) * tBot + 0.34);
          const zTop = sign * (hz0 + (hz1 - hz0) * tTop + 0.34);
          const halfW = (hx0 + (hx1 - hx0) * tBot) * widthFrac;
          const apex = new THREE.Vector3(0, yTop, zTop);
          skylightParts.push(
            makeBeam(new THREE.Vector3(-halfW, yBot, zBot), apex, 0.56, 0.44),
            makeBeam(new THREE.Vector3(halfW, yBot, zBot), apex, 0.56, 0.44),
            makeBeam(
              new THREE.Vector3(-halfW * 0.92, yBot, zBot),
              new THREE.Vector3(halfW * 0.92, yBot, zBot),
              0.46,
              0.4,
            ),
          );
        } else {
          const xBot = sign * (hx0 + (hx1 - hx0) * tBot + 0.34);
          const xTop = sign * (hx0 + (hx1 - hx0) * tTop + 0.34);
          const halfW = (hz0 + (hz1 - hz0) * tBot) * widthFrac;
          const apex = new THREE.Vector3(xTop, yTop, 0);
          skylightParts.push(
            makeBeam(new THREE.Vector3(xBot, yBot, -halfW), apex, 0.56, 0.44),
            makeBeam(new THREE.Vector3(xBot, yBot, halfW), apex, 0.56, 0.44),
            makeBeam(
              new THREE.Vector3(xBot, yBot, -halfW * 0.92),
              new THREE.Vector3(xBot, yBot, halfW * 0.92),
              0.46,
              0.4,
            ),
          );
        }
      };

      for (const sign of [-1, 1]) {
        // ±Z broad slopes: 3 stacked luminous skylight chevrons (203..223.5m)
        addSlopeChevron(203.0, 211.5, 0.54, 'z', sign);
        addSlopeChevron(210.0, 217.8, 0.56, 'z', sign);
        addSlopeChevron(216.8, 223.4, 0.58, 'z', sign);

        // ±X slopes above transverse dormer + luminous pediment chevron on gable end
        addSlopeChevron(209.5, 217.5, 0.56, 'x', sign);
        addSlopeChevron(216.6, 223.4, 0.58, 'x', sign);
        const gx = sign * 20.02;
        skylightParts.push(
          makeBeam(
            new THREE.Vector3(gx, 206.1, -4.6),
            new THREE.Vector3(gx, 209.8, 0),
            0.44,
            0.32,
          ),
          makeBeam(
            new THREE.Vector3(gx, 206.1, 4.6),
            new THREE.Vector3(gx, 209.8, 0),
            0.44,
            0.32,
          ),
          makeBeam(
            new THREE.Vector3(gx, 206.1, -4.3),
            new THREE.Vector3(gx, 206.1, 4.3),
            0.4,
            0.32,
          ),
        );
      }

      // Illuminated glass apex lantern cube (y = 225.0..229.5m)
      const apexLantern = new THREE.BoxGeometry(4.4, 4.5, 4.4);
      apexLantern.translate(0, 227.25, 0);
      skylightParts.push(apexLantern);

      // DC 4: Broadcast mast spire (-> 244m) & red aviation beacon
      const mast = new THREE.CylinderGeometry(0.18, 0.75, 14.5, 8);
      mast.translate(0, 236.75, 0);
      spireParts.push({ geo: mast, color: 0xe5ecf2 });

      const beacon = new THREE.SphereGeometry(0.55, 8, 6);
      beacon.translate(0, 244.2, 0);
      spireParts.push({ geo: beacon, color: 0xff2a2a });

      const copperMat = new THREE.MeshStandardMaterial({
        color: 0x4b937d,
        roughness: 0.42,
        metalness: 0.44,
      });
      this.applyCopperPbr(copperMat, 0.68);
      const graniteMat = new THREE.MeshStandardMaterial({
        color: 0xc8c2b8,
        roughness: 0.78,
        metalness: 0.08,
      });
      const skylightMat = new THREE.MeshStandardMaterial({
        color: 0xe6f2ff,
        emissive: 0xcce4ff,
        emissiveIntensity: 0.2,
        roughness: 0.18,
        metalness: 0.22,
      });
      this.twilightGlowMats.push({ mat: skylightMat, base: 0.2, boost: 1.98 });
      const spireMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.55,
      });

      const copperGeo = mergeGeometries(copperParts);
      const graniteGeo = mergeGeometries(graniteParts);
      const skylightGeo = mergeGeometries(skylightParts);
      const spireGeo = mergeColoredGeometries(spireParts);
      grp.add(
        new THREE.Mesh(copperGeo, copperMat),
        new THREE.Mesh(graniteGeo, graniteMat),
        new THREE.Mesh(skylightGeo, skylightMat),
        new THREE.Mesh(spireGeo, spireMat),
      );

      this.root.add(grp);
      this.disposables.push(
        copperGeo,
        copperMat,
        graniteGeo,
        graniteMat,
        skylightGeo,
        skylightMat,
        spireGeo,
        spireMat,
      );
    }

    // === 2. Marché Bonsecours (4 DCs) ===
    {
      const cx = 1285.7;
      const cz = -435.0;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = 1.2235;
      this.addOrientedCollider(cx, cz, 74.5, 11.8, 1.2235);

      const stoneParts: THREE.BufferGeometry[] = [];
      const silverParts: THREE.BufferGeometry[] = [];
      const winParts: THREE.BufferGeometry[] = [];

      // DC 1: Montreal greystone Palladian hall (148×22m), twin Doric porticos & classical dome drum
      const plinth = new THREE.BoxGeometry(150.0, 1.8, 23.4);
      plinth.translate(0, 0.5, 0); // Skirt extends -0.4m into ground, top flush at +1.4m
      stoneParts.push(plinth);

      const mainHall = new THREE.BoxGeometry(148.0, 14.2, 22.0);
      mainHall.translate(0, 7.1, 0);
      stoneParts.push(mainHall);

      const cornice = new THREE.BoxGeometry(150.4, 1.1, 23.6);
      cornice.translate(0, 14.4, 0);
      stoneParts.push(cornice);

      // Projecting end pavilions & central projecting pavilion
      for (const sx of [-1, 1]) {
        const endPav = new THREE.BoxGeometry(18.0, 15.2, 23.8);
        endPav.translate(sx * 65.0, 7.6, 0);
        stoneParts.push(endPav);
      }
      const centerPav = new THREE.BoxGeometry(28.0, 16.0, 24.4);
      centerPav.translate(0, 8.0, 0);
      stoneParts.push(centerPav);

      // Twin Doric porticos facing both Rue Saint-Paul Est (-Z) and Rue de la Commune Est (+Z)
      for (const side of [-1, 1]) {
        const pz = side * 13.2;
        for (let i = 0; i < 6; i++) {
          const colX = -8.5 + i * 3.4;
          const col = new THREE.CylinderGeometry(0.45, 0.52, 12.6, 10);
          col.translate(colX, 7.7, pz);
          stoneParts.push(col);
        }
        const entab = new THREE.BoxGeometry(20.5, 1.6, 3.8);
        entab.translate(0, 14.6, pz);
        stoneParts.push(entab);

        const pedShape = new THREE.Shape();
        pedShape.moveTo(-10.5, 0);
        pedShape.lineTo(10.5, 0);
        pedShape.lineTo(0, 3.8);
        pedShape.closePath();
        const ped = new THREE.ExtrudeGeometry(pedShape, { depth: 3.6, bevelEnabled: false });
        ped.translate(0, 15.4, side > 0 ? 11.4 : -15.0);
        stoneParts.push(ped);
      }

      // Cylindrical classical dome drum (y = 16.5..25.6m) + 12 vertical pilasters + projecting cornice
      const drum = new THREE.CylinderGeometry(9.2, 9.5, 9.1, 24);
      drum.translate(0, 21.05, 0);
      stoneParts.push(drum);

      const drumCornice = new THREE.CylinderGeometry(10.0, 9.7, 0.9, 24);
      drumCornice.translate(0, 25.4, 0);
      stoneParts.push(drumCornice);

      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const pil = new THREE.BoxGeometry(0.65, 8.6, 0.8);
        pil.rotateY(-ang);
        pil.translate(Math.cos(ang) * 9.45, 21.0, Math.sin(ang) * 9.45);
        stoneParts.push(pil);

        // 12 warm lit drum clerestory windows centered between pilasters
        const midAng = ((i + 0.5) / 12) * Math.PI * 2;
        const cWin = new THREE.BoxGeometry(1.55, 4.2, 0.28);
        cWin.rotateY(-midAng + Math.PI / 2);
        cWin.translate(Math.cos(midAng) * 9.38, 21.0, Math.sin(midAng) * 9.38);
        winParts.push(cWin);
      }

      // DC 2: Gleaming metallic silver-tin dome, 12 standing-seam ribs, cupola cap, finial (-> 47.5m) & wing roofs
      const dome = new THREE.SphereGeometry(9.0, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
      dome.scale(1.0, 1.36, 1.0);
      dome.translate(0, 25.2, 0);
      silverParts.push(dome);

      for (let i = 0; i < 12; i++) {
        const rib = new THREE.TorusGeometry(9.12, 0.14, 5, 16, Math.PI * 0.5);
        rib.scale(1.0, 1.36, 1.0);
        rib.rotateY((i / 12) * Math.PI * 2);
        rib.translate(0, 25.2, 0);
        silverParts.push(rib);
      }

      const cupolaBase = new THREE.CylinderGeometry(2.6, 2.8, 0.6, 16);
      cupolaBase.translate(0, 37.5, 0);
      silverParts.push(cupolaBase);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const colonnette = new THREE.CylinderGeometry(0.14, 0.14, 4.6, 6);
        colonnette.translate(Math.cos(ang) * 2.25, 39.6, Math.sin(ang) * 2.25);
        silverParts.push(colonnette);
      }

      const cupolaCap = new THREE.SphereGeometry(2.6, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
      cupolaCap.translate(0, 41.8, 0);
      silverParts.push(cupolaCap);

      const finialSpire = new THREE.ConeGeometry(0.45, 4.4, 8);
      finialSpire.translate(0, 45.3, 0); // Apex reaches 47.5m!
      silverParts.push(finialSpire);

      // Pitched silver-tin roofs covering both long market wings (y = 14.8..17.6m)
      const wingRoofShape = new THREE.Shape();
      wingRoofShape.moveTo(-10.8, 0);
      wingRoofShape.lineTo(10.8, 0);
      wingRoofShape.lineTo(0, 2.8);
      wingRoofShape.closePath();
      for (const sx of [-1, 1]) {
        const wingRoof = new THREE.ExtrudeGeometry(wingRoofShape, {
          depth: 44.0,
          bevelEnabled: false,
        });
        wingRoof.rotateY(Math.PI / 2);
        wingRoof.translate(sx > 0 ? 15.0 : -59.0, 14.8, 0);
        silverParts.push(wingRoof);
      }

      // DC 3: 24 warm lit arched market windows (12 per facade, upper + ground arcade) + glowing cupola lantern
      const winXs = [-58, -50, -42, -34, -26, -18, 18, 26, 34, 42, 50, 58];
      for (const side of [-1, 1]) {
        const wz = side * 11.15;
        for (const wx of winXs) {
          const upper = new THREE.BoxGeometry(2.2, 4.6, 0.24);
          upper.translate(wx, 10.4, wz);
          winParts.push(upper);

          const ground = new THREE.BoxGeometry(2.4, 3.8, 0.24);
          ground.translate(wx, 4.2, wz);
          winParts.push(ground);
        }
      }
      const lanternCore = new THREE.CylinderGeometry(1.9, 1.9, 4.4, 12);
      lanternCore.translate(0, 39.6, 0);
      winParts.push(lanternCore);

      // DC 4: Double-sided MARCHÉ BONSECOURS · 1847 heritage cornice plaque merged into 1 draw call
      const bannerTex = createBannerTexture(
        [
          {
            text: 'MARCHÉ BONSECOURS',
            font: '800 42px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff6dc',
            glow: '#f2c96b',
            y: 48,
          },
          {
            text: 'VIEUX-MONTRÉAL · 1847',
            font: '600 24px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#d9b566',
            y: 94,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: '#19352e',
          bgBottom: '#10221e',
          borderColor: '#d9b566',
        },
      );
      const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, toneMapped: false });
      this.marqueeMats.push(bannerMat);

      const frontBanner = new THREE.PlaneGeometry(14.0, 2.2);
      frontBanner.translate(0, 14.6, 15.18);
      const backBanner = new THREE.PlaneGeometry(14.0, 2.2);
      backBanner.rotateY(Math.PI);
      backBanner.translate(0, 14.6, -15.18);
      const bannerGeo = mergeGeometries([frontBanner, backBanner], true);

      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0xd2cdc1,
        roughness: 0.84,
        metalness: 0.04,
      });
      this.stonePbrTargets.push({ mat: stoneMat, normalScale: 0.48 });
      const silverMat = new THREE.MeshStandardMaterial({
        color: 0xe2eaf2,
        roughness: 0.2,
        metalness: 0.86,
        envMapIntensity: 1.55,
      });
      const winMat = new THREE.MeshStandardMaterial({
        color: 0xffe8b8,
        emissive: 0xffb84d,
        emissiveIntensity: 0.22,
        roughness: 0.24,
      });
      this.twilightGlowMats.push({ mat: winMat, base: 0.22, boost: 1.82 });

      const stoneGeo = assignBoxUVs(mergeGeometries(stoneParts), 6.0);
      const silverGeo = mergeGeometries(silverParts);
      const winGeo = mergeGeometries(winParts);
      grp.add(
        new THREE.Mesh(stoneGeo, stoneMat),
        new THREE.Mesh(silverGeo, silverMat),
        new THREE.Mesh(winGeo, winMat),
        new THREE.Mesh(bannerGeo, bannerMat),
      );

      this.root.add(grp);
      this.disposables.push(
        stoneGeo,
        stoneMat,
        silverGeo,
        silverMat,
        winGeo,
        winMat,
        bannerGeo,
        bannerTex,
        bannerMat,
      );
    }

    // === 3. Aldred Building — 1931 Art-Deco Indiana Limestone Setback Crown (3 DCs) ===
    {
      const cx = 878.6;
      const cz = -29.5;
      const cy = this.terrain.getHeight(cx, cz);
      const grp = new THREE.Group();
      grp.position.set(cx, cy, cz);
      grp.rotation.y = -0.5079;
      this.addOrientedCollider(cx, cz, 15.5, 15.5, -0.5079);

      const ox = -0.2; // Exact local-X center matching Overture b[3, 6, 7, 13]
      const stoneParts: THREE.BufferGeometry[] = [];
      const bronzeParts: THREE.BufferGeometry[] = [];
      const slitParts: THREE.BufferGeometry[] = [];

      // Inset solid Indiana limestone base shaft grounding the Art-Deco setback crown from afar
      const baseShaft = new THREE.BoxGeometry(14.8, 70.2, 31.6);
      baseShaft.translate(ox, 35.1, 0);
      stoneParts.push(baseShaft);

      // DC 1: Warm Indiana limestone flanking shoulder parapets (70.2m) + 3-tier setbacks (80.2..98.8m) + stepped pyramid cap
      for (const sz of [-1, 1]) {
        const shZ = sz * 11.65;
        const shoulder = new THREE.BoxGeometry(15.2, 4.5, 9.6);
        shoulder.translate(ox, 72.25, shZ);
        stoneParts.push(shoulder);

        // Bronze chevron cornice capping each flanking shoulder parapet
        const shBronze = new THREE.BoxGeometry(15.5, 0.55, 9.9);
        shBronze.translate(ox, 74.2, shZ);
        bronzeParts.push(shBronze);

        // Corner Art-Deco limestone obelisk piers rising to 76.5m
        for (const sx of [-1, 1]) {
          const obelisk = new THREE.BoxGeometry(1.1, 6.5, 1.1);
          obelisk.translate(ox + sx * 6.9, 73.25, shZ + sz * 4.1);
          stoneParts.push(obelisk);
        }
      }

      // Main Setback Tier 1 (y = 80.2..87.4m) cleanly enveloping Overture's 80.6m & 84.0m cores
      const tier1 = new THREE.BoxGeometry(15.4, 7.2, 15.0);
      tier1.translate(ox, 83.8, 0);
      stoneParts.push(tier1);

      // 16 vertical projecting Art-Deco fluted limestone piers & stepped corner buttresses on Tier 1
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cornerButt = new THREE.BoxGeometry(1.5, 8.2, 1.5);
          cornerButt.translate(ox + sx * 7.25, 84.3, sz * 7.05);
          stoneParts.push(cornerButt);
        }
      }
      for (const p of [-4.4, -1.5, 1.5, 4.4]) {
        for (const side of [-1, 1]) {
          const pilZ = new THREE.BoxGeometry(0.85, 7.8, 0.85);
          pilZ.translate(ox + p, 84.1, side * 7.52);
          stoneParts.push(pilZ);

          const pilX = new THREE.BoxGeometry(0.85, 7.8, 0.85);
          pilX.translate(ox + side * 7.72, 84.1, p);
          stoneParts.push(pilX);
        }
      }

      // Main Setback Tier 2 (y = 87.4..93.8m)
      const tier2 = new THREE.BoxGeometry(11.4, 6.4, 11.2);
      tier2.translate(ox, 90.6, 0);
      stoneParts.push(tier2);
      for (const p of [-3.2, 0, 3.2]) {
        for (const side of [-1, 1]) {
          const ribZ = new THREE.BoxGeometry(0.75, 6.8, 0.72);
          ribZ.translate(ox + p, 90.8, side * 5.65);
          stoneParts.push(ribZ);

          const ribX = new THREE.BoxGeometry(0.72, 6.8, 0.75);
          ribX.translate(ox + side * 5.75, 90.8, p);
          stoneParts.push(ribX);
        }
      }

      // Setback Tier 3 Lantern Crown (y = 93.8..98.8m) + corner cresting piers
      const tier3 = new THREE.BoxGeometry(7.4, 5.0, 7.4);
      tier3.translate(ox, 96.3, 0);
      stoneParts.push(tier3);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const crest = new THREE.BoxGeometry(0.95, 5.8, 0.95);
          crest.translate(ox + sx * 3.45, 96.7, sz * 3.45);
          stoneParts.push(crest);
        }
      }

      // Stepped ziggurat pyramid cap (y = 98.8..102.6m)
      const zig1 = new THREE.BoxGeometry(6.2, 1.3, 6.2);
      zig1.translate(ox, 99.45, 0);
      const zig2 = new THREE.BoxGeometry(4.4, 1.3, 4.4);
      zig2.translate(ox, 100.75, 0);
      const zig3 = new THREE.BoxGeometry(2.6, 1.2, 2.6);
      zig3.translate(ox, 102.0, 0);
      stoneParts.push(zig1, zig2, zig3);

      // DC 2: Dark patinated bronze chevron cornice bands & gleaming metallic spire (-> 112m)
      const bBand1 = new THREE.BoxGeometry(15.8, 0.55, 15.4);
      bBand1.translate(ox, 87.2, 0);
      const bBand2 = new THREE.BoxGeometry(11.8, 0.5, 11.6);
      bBand2.translate(ox, 93.6, 0);
      const bBand3 = new THREE.BoxGeometry(7.8, 0.45, 7.8);
      bBand3.translate(ox, 98.6, 0);
      const spireBase = new THREE.CylinderGeometry(0.7, 0.9, 0.8, 8);
      spireBase.translate(ox, 102.8, 0);
      const spire = new THREE.CylinderGeometry(0.1, 0.42, 9.5, 8);
      spire.translate(ox, 107.25, 0); // Reaches 112.0m!
      bronzeParts.push(bBand1, bBand2, bBand3, spireBase, spire);

      // DC 3: Warm illuminated Art-Deco vertical window slits across all 3 tiers
      for (const side of [-1, 1]) {
        // Tier 1 lancet slits (y = 81.2..86.4m)
        for (const p of [-5.65, -2.95, 0, 2.95, 5.65]) {
          const sZ = new THREE.BoxGeometry(1.1, 5.2, 0.24);
          sZ.translate(ox + p, 83.8, side * 7.56);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 5.2, 1.1);
          sX.translate(ox + side * 7.76, 83.8, p);
          slitParts.push(sX);
        }
        // Tier 2 lancet slits (y = 88.2..92.8m)
        for (const p of [-4.4, -1.6, 1.6, 4.4]) {
          const sZ = new THREE.BoxGeometry(0.95, 4.6, 0.24);
          sZ.translate(ox + p, 90.5, side * 5.66);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 4.6, 0.95);
          sX.translate(ox + side * 5.76, 90.5, p);
          slitParts.push(sX);
        }
        // Tier 3 lantern slits (y = 94.4..97.8m)
        for (const p of [-1.7, 0, 1.7]) {
          const sZ = new THREE.BoxGeometry(0.75, 3.4, 0.24);
          sZ.translate(ox + p, 96.1, side * 3.76);
          slitParts.push(sZ);

          const sX = new THREE.BoxGeometry(0.24, 3.4, 0.75);
          sX.translate(ox + side * 3.76, 96.1, p);
          slitParts.push(sX);
        }
      }

      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0xddd2be,
        roughness: 0.78,
        metalness: 0.05,
      });
      const bronzeMat = new THREE.MeshStandardMaterial({
        color: 0x3b352e,
        roughness: 0.36,
        metalness: 0.72,
      });
      const slitMat = new THREE.MeshStandardMaterial({
        color: 0xffe4aa,
        emissive: 0xffb946,
        emissiveIntensity: 0.2,
        roughness: 0.22,
      });
      this.twilightGlowMats.push({ mat: slitMat, base: 0.2, boost: 1.98 });

      const stoneGeo = mergeGeometries(stoneParts);
      const bronzeGeo = mergeGeometries(bronzeParts);
      const slitGeo = mergeGeometries(slitParts);
      grp.add(
        new THREE.Mesh(stoneGeo, stoneMat),
        new THREE.Mesh(bronzeGeo, bronzeMat),
        new THREE.Mesh(slitGeo, slitMat),
      );

      this.root.add(grp);
      this.disposables.push(stoneGeo, stoneMat, bronzeGeo, bronzeMat, slitGeo, slitMat);
    }
  }

  /**
   * 10. Startup & Computer Vision Conference Venues:
   * - Palais des congrès de Montréal (624.1, 66.7): iconic multi-colored rainbow stained-glass
   *   curtain wall (magenta, emerald, cyan, amber, cobalt) + glowing conference marquee banners
   *   ("ALL IN · AI MONTRÉAL", "COMPUTER VISION & MILA", "STARTUPFEST")
   * - Old Port Startupfest & Igloofest Waterfront Village (1285, 240): white peak-roofed
   *   startup festival tents ("The Village") + glowing neon "STARTUPFEST · IGLOOFEST" arch
   */
  private buildConferenceHubs(): void {
    // 10a. Palais des congrès de Montréal (624.1, 66.7)
    {
      const px = 624.1;
      const pz = 66.7;
      const py = this.terrain.getHeight(px, pz);
      const grp = new THREE.Group();
      grp.position.set(px, py, pz);
      // Long facade parallel to Rue Saint-Antoine (-59.4 deg), facing both Place Riopelle (-Z) & Saint-Antoine (+Z)
      grp.rotation.y = 1.037;
      this.addOrientedCollider(px, pz, 35.5, 15.5, 1.037);

      const hallW = 70.0;
      const hallD = 30.0;
      const hallH = 21.0;

      // Dark architectural core + sleek aluminum curtain-wall roof fascia & vertical mullions
      const frameParts: THREE.BufferGeometry[] = [];
      const core = new THREE.BoxGeometry(hallW - 1.2, hallH - 1.0, hallD - 1.6);
      core.translate(0, hallH * 0.5, 0);
      frameParts.push(core);

      const roofCanopy = new THREE.BoxGeometry(hallW + 3.4, 1.8, hallD + 3.8);
      roofCanopy.translate(0, hallH + 0.8, 0);
      frameParts.push(roofCanopy);

      const lowerPlinth = new THREE.BoxGeometry(hallW + 1.6, 3.2, hallD + 1.6);
      lowerPlinth.translate(0, 1.6, 0);
      frameParts.push(lowerPlinth);

      // Curtain-wall vertical mullions & horizontal transoms across both long facades
      const cols = 20;
      const rows = 5;
      const paneW = hallW / cols;
      const paneH = (hallH - 4.0) / rows;

      for (const side of [-1, 1]) {
        const fz = side * (hallD * 0.5 + 0.15);
        for (let c = 0; c <= cols; c++) {
          const mx = -hallW * 0.5 + c * paneW;
          const mullion = new THREE.BoxGeometry(0.24, hallH - 3.0, 0.42);
          mullion.translate(mx, 3.2 + (hallH - 3.0) * 0.5, fz);
          frameParts.push(mullion);
        }
        for (let r = 0; r <= rows; r++) {
          const my = 3.2 + r * paneH;
          const transom = new THREE.BoxGeometry(hallW, 0.22, 0.42);
          transom.translate(0, my, fz);
          frameParts.push(transom);
        }
      }

      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x252c36,
        roughness: 0.42,
        metalness: 0.65,
      });
      const frameGeo = mergeGeometries(frameParts);
      grp.add(new THREE.Mesh(frameGeo, frameMat));

      // Signature technicolor rainbow stained-glass curtain wall panes (Hal Ingberg / Palais des congrès palette)
      const rainbowPalette = [
        0xe81e78, // magenta
        0x16b868, // emerald
        0x14b8e8, // cyan
        0xf7a818, // amber
        0x2262ec, // cobalt
        0x9b3cf0, // ultraviolet
        0xf24638, // coral-red
      ];
      const glassParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      for (const side of [-1, 1]) {
        const gz = side * (hallD * 0.5 + 0.08);
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            const colorIdx = (c * 3 + r * 2 + (side > 0 ? 1 : 4)) % rainbowPalette.length;
            const pane = new THREE.BoxGeometry(paneW - 0.24, paneH - 0.22, 0.18);
            pane.translate(
              -hallW * 0.5 + (c + 0.5) * paneW,
              3.2 + (r + 0.5) * paneH,
              gz,
            );
            glassParts.push({ geo: pane, color: rainbowPalette[colorIdx] });
          }
        }
      }
      // End-wall stained-glass vertical ribbons facing SW/NE
      for (const end of [-1, 1]) {
        const ex = end * (hallW * 0.5 + 0.08);
        for (let k = 0; k < 7; k++) {
          const pane = new THREE.BoxGeometry(0.18, hallH - 4.4, (hallD - 2) / 7 - 0.25);
          pane.translate(
            ex,
            3.4 + (hallH - 4.4) * 0.5,
            -(hallD - 2) * 0.5 + (k + 0.5) * ((hallD - 2) / 7),
          );
          glassParts.push({ geo: pane, color: rainbowPalette[(k * 2) % rainbowPalette.length] });
        }
      }

      const glassGeo = mergeColoredGeometries(glassParts);
      grp.add(new THREE.Mesh(glassGeo, this.palaisGlassMat));

      // Iconic Palais des congrès hot-pink "Lipstick Forest" sculptural colonnade along the Place Riopelle apron
      const pinkParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const lx = -25 + i * 10;
        const trunk = new THREE.CylinderGeometry(0.55, 0.72, 10.5, 10);
        trunk.translate(lx, 5.25, -(hallD * 0.5 + 3.2));
        pinkParts.push(trunk);
      }
      const pinkGeo = mergeGeometries(pinkParts);
      const pinkMat = new THREE.MeshStandardMaterial({
        color: 0xff3b9a,
        emissive: 0xff2b8e,
        emissiveIntensity: 0.14,
        roughness: 0.26,
        metalness: 0.16,
      });
      this.twilightGlowMats.push({ mat: pinkMat, base: 0.12, boost: 1.5 });
      const pinkMesh = new THREE.Mesh(pinkGeo, pinkMat);
      const palaisFineGroup = new THREE.Group();
      palaisFineGroup.add(pinkMesh);

      // Single clean architectural Palais des congrès venue sign (no stacked ad-copy banners)
      const bannerConfigs: Array<{
        x: number;
        title: string;
        sub: string;
        bgTop: string;
        bgBottom: string;
        accent: string;
        glow: string;
      }> = [
        {
          x: 0,
          title: 'PALAIS DES CONGRÈS',
          sub: 'MONTRÉAL',
          bgTop: '#141d29',
          bgBottom: '#1e2c3e',
          accent: '#e2e8f0',
          glow: '#cbd5e1',
        },
      ];

      const bannerGeo = new THREE.PlaneGeometry(20.5, 4.8);
      for (const cfg of bannerConfigs) {
        const tex = createBannerTexture(
          [
            {
              text: cfg.title,
              font: '800 36px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
              color: '#ffffff',
              glow: cfg.glow,
              y: 52,
            },
            {
              text: cfg.sub,
              font: '600 20px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
              color: cfg.accent,
              y: 96,
            },
          ],
          {
            width: 512,
            height: 128,
            bgTop: cfg.bgTop,
            bgBottom: cfg.bgBottom,
            borderColor: cfg.accent,
            accentStripe: cfg.accent,
          },
        );
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        this.marqueeMats.push(mat);

        const mFront = new THREE.Mesh(bannerGeo, mat);
        mFront.position.set(cfg.x, hallH + 3.2, hallD * 0.5 + 1.95);
        const mBack = new THREE.Mesh(bannerGeo, mat);
        mBack.position.set(cfg.x, hallH + 3.2, -(hallD * 0.5 + 1.95));
        mBack.rotation.y = Math.PI;
        palaisFineGroup.add(mFront, mBack);
        this.disposables.push(tex, mat);
      }

      grp.add(palaisFineGroup);
      this.registerFineDetail(palaisFineGroup, px, pz, 900);
      this.root.add(grp);
      this.disposables.push(frameGeo, frameMat, glassGeo, pinkGeo, pinkMat, bannerGeo);
    }

    // 10b. Old Port Startupfest & Igloofest Waterfront Village (1285, 240)
    {
      const vx = 1285;
      const vz = 240;
      const vy = this.terrain.getHeight(vx, vz);
      const grp = new THREE.Group();
      grp.position.set(vx, vy, vz);
      // Aligned cleanly with Old Port pier axis (-6.1 deg)
      grp.rotation.y = 0.106;

      // Crisp white peak-roofed tension-membrane startup festival tents ("The Village") perched cleanly on the 4.3m quay terrace
      const terraceY = 4.35;
      const tentParts: THREE.BufferGeometry[] = [];
      const poleParts: THREE.BufferGeometry[] = [];
      const flagParts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];
      const flagColors = [0xff4769, 0x18c4f4, 0xffbe2e, 0x22d18b, 0x9b5de5];

      const tentCoords: Array<[number, number, number]> = [
        [-22, -4, 7.6],
        [-12, -4, 7.6],
        [-2, -4, 9.2], // Main Startupfest Pitch Tent
        [9, -4, 7.6],
        [19, -4, 7.6],
        [-16, 8, 7.2],
        [-2, 8, 8.2],
        [12, 8, 7.2],
      ];

      tentCoords.forEach(([tx, tz, size], i) => {
        const half = size * 0.5;
        // High-peak sculptural tension tent roof
        const peak = new THREE.ConeGeometry(size * 0.72, size * 0.58, 4);
        peak.rotateY(Math.PI / 4);
        peak.translate(tx, terraceY + 2.8 + size * 0.29, tz);
        tentParts.push(peak);

        // Crisp white valance fascia skirt
        const valance = new THREE.BoxGeometry(size, 0.55, size);
        valance.translate(tx, terraceY + 2.65, tz);
        tentParts.push(valance);

        // 4 sleek corner tent poles
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const pole = new THREE.CylinderGeometry(0.11, 0.12, 2.75, 6);
            pole.translate(tx + sx * (half - 0.18), terraceY + 1.38, tz + sz * (half - 0.18));
            poleParts.push(pole);
          }
        }

        // Colorful festival pennant flag atop each tent peak
        const mast = new THREE.CylinderGeometry(0.05, 0.05, 1.5, 5);
        mast.translate(tx, terraceY + 2.8 + size * 0.58 + 0.6, tz);
        poleParts.push(mast);
        const pennant = new THREE.BoxGeometry(1.1, 0.52, 0.08);
        pennant.translate(tx + 0.55, terraceY + 2.8 + size * 0.58 + 1.05, tz);
        flagParts.push({ geo: pennant, color: flagColors[i % flagColors.length] });
      });

      const tentMat = new THREE.MeshStandardMaterial({
        color: 0xf7f9fc,
        emissive: 0xffe4b8,
        emissiveIntensity: 0.12,
        roughness: 0.52,
      });
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x2f3844,
        roughness: 0.45,
        metalness: 0.68,
      });
      const flagMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.6,
      });

      const tGeo = mergeGeometries(tentParts);
      const pGeo = mergeGeometries(poleParts);
      const fGeo = mergeColoredGeometries(flagParts);
      grp.add(
        new THREE.Mesh(tGeo, tentMat),
        new THREE.Mesh(pGeo, poleMat),
        new THREE.Mesh(fGeo, flagMat),
      );

      this.root.add(grp);
      this.registerFineDetail(grp, vx, vz, 900);
      this.disposables.push(tGeo, pGeo, fGeo, tentMat, poleMat, flagMat);
    }
  }

  /**
   * 11. Montreal Nightlife Corridors:
   * - Boulevard Saint-Laurent ("The Main" Nightlife) along (-468, -944) & Rue Crescent (-648, 789):
   *   overhead warm amber terrasse festoon string lights (7m+ clearance above buses) + understated
   *   street marquee signs ("BOUL. SAINT-LAURENT", "SCHWARTZ'S", "RUE CRESCENT").
   *   (Place des Festivals / Sainte-Catherine stays open & uncluttered around Esplanade Tranquille!)
   */
  private buildNightlifeDistricts(): void {
    // Shared overhead street festoon + understated marquee builder (7.2m+ bus clearance!)
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x1f242c,
      roughness: 0.48,
      metalness: 0.72,
    });
    const festoonIronParts: THREE.BufferGeometry[] = [];
    const festoonBulbs: THREE.Vector3[] = [];
    this.disposables.push(poleMat);

    const addFestoonCorridor = (
      pStart: [number, number],
      pEnd: [number, number],
      spanHalfW: number,
      bayCount: number,
      clearanceY = 7.6,
    ): void => {
      const dx = pEnd[0] - pStart[0];
      const dz = pEnd[1] - pStart[1];
      const len = Math.hypot(dx, dz) || 1;
      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const leftTops: THREE.Vector3[] = [];
      const rightTops: THREE.Vector3[] = [];

      for (let i = 0; i <= bayCount; i++) {
        const t = i / bayCount;
        const cx = pStart[0] + dx * t;
        const cz = pStart[1] + dz * t;
        const lx = cx - nx * spanHalfW;
        const lz = cz - nz * spanHalfW;
        const rx = cx + nx * spanHalfW;
        const rz = cz + nz * spanHalfW;
        const ly = this.terrain.getHeight(lx, lz);
        const ry = this.terrain.getHeight(rx, rz);
        const topY = Math.max(ly, ry) + clearanceY;

        const lBot = new THREE.Vector3(lx, ly, lz);
        const lTop = new THREE.Vector3(lx, topY, lz);
        const rBot = new THREE.Vector3(rx, ry, rz);
        const rTop = new THREE.Vector3(rx, topY, rz);

        festoonIronParts.push(makeBeam(lBot, lTop, 0.16, 0.16));
        festoonIronParts.push(makeBeam(rBot, rTop, 0.16, 0.16));
        leftTops.push(lTop);
        rightTops.push(rTop);

        // Straight transverse catenary strand across the street (lowest sag >= 7.05m above road!)
        const segs = 6;
        let prev = lTop;
        for (let k = 1; k <= segs; k++) {
          const u = k / segs;
          const pt = new THREE.Vector3().lerpVectors(lTop, rTop, u);
          pt.y -= Math.sin(u * Math.PI) * 0.48;
          festoonIronParts.push(makeBeam(prev, pt, 0.04, 0.04));
          if (k < segs) festoonBulbs.push(pt.clone().add(new THREE.Vector3(0, -0.14, 0)));
          prev = pt;
        }
      }

      // Criss-cross overhead party festoons between bays
      for (let i = 0; i < bayCount; i++) {
        const a = i % 2 === 0 ? leftTops[i] : rightTops[i];
        const b = i % 2 === 0 ? rightTops[i + 1] : leftTops[i + 1];
        const segs = 7;
        let prev = a;
        for (let k = 1; k <= segs; k++) {
          const u = k / segs;
          const pt = new THREE.Vector3().lerpVectors(a, b, u);
          pt.y -= Math.sin(u * Math.PI) * 0.54;
          festoonIronParts.push(makeBeam(prev, pt, 0.035, 0.035));
          if (k < segs) festoonBulbs.push(pt.clone().add(new THREE.Vector3(0, -0.14, 0)));
          prev = pt;
        }
      }
    };

    const addNeonMarqueeSign = (opts: {
      x: number;
      z: number;
      rotY: number;
      width: number;
      height: number;
      mountY: number;
      line1: string;
      line2: string;
      bgTop: string;
      bgBottom: string;
      border: string;
      textGlow: string;
      subColor: string;
    }): void => {
      const y = this.terrain.getHeight(opts.x, opts.z);
      const grp = new THREE.Group();
      grp.position.set(opts.x, y, opts.z);
      grp.rotation.y = opts.rotY;

      // Double-sided glowing marquee box cleanly mounted above street clearance
      const boxGeo = new THREE.BoxGeometry(opts.width + 0.4, opts.height + 0.36, 0.42);
      const box = new THREE.Mesh(boxGeo, poleMat);
      box.position.y = opts.mountY;
      grp.add(box);

      // Twin slim support columns framing the marquee cleanly at street edges
      const legHalf = opts.width * 0.5 + 0.35;
      const legGeo = new THREE.BoxGeometry(0.24, opts.mountY + opts.height * 0.45, 0.24);
      const legL = new THREE.Mesh(legGeo, poleMat);
      legL.position.set(-legHalf, (opts.mountY + opts.height * 0.45) * 0.5, 0);
      const legR = new THREE.Mesh(legGeo, poleMat);
      legR.position.set(legHalf, (opts.mountY + opts.height * 0.45) * 0.5, 0);
      grp.add(legL, legR);

      const tex = createBannerTexture(
        [
          {
            text: opts.line1,
            font: '800 40px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: '#fff8ec',
            glow: opts.textGlow,
            y: 48,
          },
          {
            text: opts.line2,
            font: '700 22px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
            color: opts.subColor,
            y: 94,
          },
        ],
        {
          width: 512,
          height: 128,
          bgTop: opts.bgTop,
          bgBottom: opts.bgBottom,
          borderColor: opts.border,
          accentStripe: opts.border,
        },
      );
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      this.marqueeMats.push(mat);

      const planeGeo = new THREE.PlaneGeometry(opts.width, opts.height);
      const front = new THREE.Mesh(planeGeo, mat);
      front.position.set(0, opts.mountY, 0.24);
      const back = new THREE.Mesh(planeGeo, mat);
      back.position.set(0, opts.mountY, -0.24);
      back.rotation.y = Math.PI;
      grp.add(front, back);

      this.root.add(grp);
      this.registerFineDetail(grp, opts.x, opts.z, 900);
      this.disposables.push(boxGeo, legGeo, tex, mat, planeGeo);
    };

    // Boulevard Saint-Laurent ("The Main" Nightlife) along (-468, -944) + adjacent Rue Clark / Boul. St-Laurent block
    const flushFestoonCorridor = (anchorX: number, anchorZ: number): void => {
      if (festoonIronParts.length === 0) return;
      const corridorGroup = new THREE.Group();
      const fIronGeo = mergeGeometries(festoonIronParts);
      festoonIronParts.length = 0;
      corridorGroup.add(new THREE.Mesh(fIronGeo, poleMat));
      this.disposables.push(fIronGeo);
      if (festoonBulbs.length > 0) {
        const fBulbGeo = new THREE.SphereGeometry(0.18, 6, 5);
        const fBulbInst = new THREE.InstancedMesh(fBulbGeo, this.warmLanternMat, festoonBulbs.length);
        const d = new THREE.Object3D();
        festoonBulbs.forEach((p, idx) => {
          d.position.copy(p);
          d.updateMatrix();
          fBulbInst.setMatrixAt(idx, d.matrix);
        });
        fBulbInst.instanceMatrix.needsUpdate = true;
        festoonBulbs.length = 0;
        corridorGroup.add(fBulbInst);
        this.disposables.push(fBulbGeo, fBulbInst);
      }
      this.root.add(corridorGroup);
      this.registerFineDetail(corridorGroup, anchorX, anchorZ, 900);
    };

    addFestoonCorridor([-495, -994], [-405, -936], 6.4, 6, 7.6);
    addFestoonCorridor([-365, -994], [-465, -1059], 6.8, 6, 7.7);
    flushFestoonCorridor(-435, -996);

    // Single clean understated sign per nightlife corridor
    addNeonMarqueeSign({
      x: -453.4,
      z: -967.2,
      rotY: 0.99,
      width: 9.2,
      height: 1.9,
      mountY: 8.6,
      line1: 'BOUL. SAINT-LAURENT',
      line2: 'LA MAIN',
      bgTop: '#191c24',
      bgBottom: '#232833',
      border: '#d6a45a',
      textGlow: '#000000',
      subColor: '#d9d2c4',
    });

    addNeonMarqueeSign({
      x: -414.6,
      z: -1026.5,
      rotY: 0.99,
      width: 9.0,
      height: 1.9,
      mountY: 8.7,
      line1: "SCHWARTZ'S",
      line2: '1928',
      bgTop: '#36090b',
      bgBottom: '#4e0f14',
      border: '#d9a441',
      textGlow: '#c92a2a',
      subColor: '#f3d9a4',
    });

    // Rue Crescent (Downtown Nightlife) along (-648, 789) -> exact Rue Crescent centerline (-726, 782) to (-612, 861)
    addFestoonCorridor([-726, 782], [-612, 861], 6.6, 8, 7.6);
    flushFestoonCorridor(-670, 821);

    addNeonMarqueeSign({
      x: -670.0,
      z: 820.7,
      rotY: 0.965,
      width: 9.0,
      height: 1.9,
      mountY: 8.6,
      line1: 'RUE CRESCENT',
      line2: 'MONTRÉAL',
      bgTop: '#161e26',
      bgBottom: '#202b36',
      border: '#c7a45b',
      textGlow: '#000000',
      subColor: '#cfd8e0',
    });
  }

  /**
   * 12. Playful Montreal street potholes ("nids-de-poule") you can bunny-hop (Space) over!
   */
  private buildMontrealPotholes(): void {
    const spots: [number, number][] = [
      // Right along Avenue McGill College (~35m ahead of Downtown spawn!)
      [-230.5, 341.0],
      [-262.0, 319.5],
      // Rue Sainte-Catherine Ouest
      [-156.0, 226.0],
      // Boulevard Saint-Laurent MURAL corridor
      [-255.0, -922.0],
      [-298.0, -948.0],
      // Old Montreal Rue Notre-Dame
      [712.0, 340.0],
      // Plateau Avenue du Mont-Royal (between Café Rico & Mr. Chou!)
      [-825.0, -2632.0],
      [-796.0, -2674.0],
    ];

    const pCanvas = document.createElement('canvas');
    pCanvas.width = 128;
    pCanvas.height = 128;
    const pctx = pCanvas.getContext('2d')!;
    // Cracked asphalt outer halo
    pctx.strokeStyle = 'rgba(20, 24, 30, 0.72)';
    pctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.2;
      pctx.beginPath();
      pctx.moveTo(64, 64);
      pctx.lineTo(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 52);
      pctx.stroke();
    }
    // Irregular recessed asphalt pit
    const grad = pctx.createRadialGradient(64, 64, 8, 64, 64, 42);
    grad.addColorStop(0, 'rgba(12, 15, 20, 0.94)');
    grad.addColorStop(0.68, 'rgba(28, 32, 38, 0.88)');
    grad.addColorStop(0.85, 'rgba(130, 134, 140, 0.55)');
    grad.addColorStop(1, 'rgba(130, 134, 140, 0)');
    pctx.fillStyle = grad;
    pctx.beginPath();
    pctx.ellipse(64, 64, 46, 36, 0.2, 0, Math.PI * 2);
    pctx.fill();

    const pTex = new THREE.CanvasTexture(pCanvas);
    pTex.colorSpace = THREE.SRGBColorSpace;
    const pMat = new THREE.MeshBasicMaterial({
      map: pTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const pGeo = new THREE.PlaneGeometry(2.6, 2.1);
    pGeo.rotateX(-Math.PI / 2);

    spots.forEach(([x, z], idx) => {
      // Canonical curb stack: road +0.08, potholes +0.09 (Y_OFF_ROAD + 0.01), REV +0.13, crosswalks +0.155, sidewalks +0.20
      const y = this.terrain.getHeight(x, z) + 0.09;
      const m = new THREE.Mesh(pGeo, pMat);
      m.position.set(x, y, z);
      m.rotation.y = idx * 0.85;
      this.potholeGroup.add(m);
      this.potholes.push({ id: `ph-${idx}`, x, z, radius: 1.45, cooldownUntil: 0 });
    });

    this.disposables.push(pTex, pMat, pGeo);
  }

  /**
   * Toggle "Real Montreal" mode (pothole visuals & collision checks).
   */
  setRealMontreal(enabled: boolean): void {
    this.realMontreal = enabled;
    this.potholeGroup.visible = enabled;
  }

  isRealMontreal(): boolean {
    return this.realMontreal;
  }

  /**
   * Distance-cull fine close-range landmark sub-props beyond 900 m while keeping all
   * skyline silhouettes (church spires/domes, Mount Royal Cross, Chalet/Belvedere stone massing,
   * Habitat 67 towers, Place Ville Marie, Biosphère, Oratory, Jacques-Cartier Bridge & Crowns) visible.
   */
  updateVisibility(camX: number, camZ: number): void {
    for (let i = 0; i < this.fineDetailGroups.length; i++) {
      const entry = this.fineDetailGroups[i];
      const dx = camX - entry.x;
      const dz = camZ - entry.z;
      entry.obj.visible = dx * dx + dz * dz <= entry.maxDistSq;
    }
  }

  /**
   * Optional weather sync for Saint Joseph's Oratory hillside skirt, Habitat 67 grassy embankment & Lachine Canal bank lawns.
   */
  setSnowFactor(snowFactor: number): void {
    this.currentSnowFactor = snowFactor;
    const t = Math.max(0, Math.min(1, snowFactor * 0.85));
    this.oratoryHillMat.color
      .copy(MontrealLandmarks.ORATORY_HILL_GREEN)
      .lerp(MontrealLandmarks.ORATORY_HILL_SNOW, t);
    this.canalParkMat.color
      .copy(MontrealLandmarks.CANAL_PARK_GREEN)
      .lerp(MontrealLandmarks.CANAL_PARK_SNOW, t);
    if (this.habitatGrassMat) {
      this.habitatGrassMat.color
        .copy(MontrealLandmarks.HABITAT_GRASS_GREEN)
        .lerp(MontrealLandmarks.HABITAT_GRASS_SNOW, t);
      if (this.habitatGrassMat.normalMap) {
        const hns = 0.56 * (1 - t * 0.62);
        this.habitatGrassMat.normalScale.set(hns, hns);
      }
    }
    if (this.oratoryHillMat.normalMap) {
      const ons = 0.54 * (1 - t * 0.62);
      this.oratoryHillMat.normalScale.set(ons, ons);
    }
    if (this.canalParkMat.normalMap) {
      const cns = 0.58 * (1 - t * 0.62);
      this.canalParkMat.normalScale.set(cns, cns);
    }
  }

  /**
   * Check whether the rider just rolled into a Montreal pothole or cleanly bunny-hopped over it!
   */
  checkPothole(
    riderX: number,
    riderZ: number,
    hopY: number,
    speedMs: number,
    now: number,
  ): 'hit' | 'hopped' | null {
    if (!this.realMontreal || !this.potholeGroup.visible || speedMs < 1.8) return null;
    for (const p of this.potholes) {
      if (now < p.cooldownUntil) continue;
      if (Math.hypot(riderX - p.x, riderZ - p.z) < p.radius) {
        p.cooldownUntil = now + 5000;
        return hopY >= 0.18 ? 'hopped' : 'hit';
      }
    }
    return null;
  }

  update(dt: number, twilightFactor: number): void {
    this.elapsed += dt;

    // Place Ville Marie 4-beam rotating rooftop searchlight cones are now rendered by VolumetricLightSystem
    // (silky Fresnel + axial fade, zero hard circular end cutouts); keep legacy flat cone holder hidden.
    const beamStrength = THREE.MathUtils.smoothstep(twilightFactor, 0.35, 0.92);
    this.pvmBeamHolder.visible = false;
    this.pvmBeamMat.opacity = 0;
    if (beamStrength > 0.002) {
      this.pvmBeaconGroup.rotation.y += dt * 0.35;
    }
    this.pvmHubMat.emissiveIntensity = 0.15 + beamStrength * 2.15;
    // Mount Royal Cross twilight-gated LEDs (crisp galvanized steel in daylight, glowing warmly at dusk/night!)
    const crossGlow = THREE.MathUtils.smoothstep(twilightFactor, 0.22, 0.78);
    this.crossMat.emissiveIntensity = crossGlow * 4.2;
    if (this.crossHaloSprite && this.crossHaloMat) {
      this.crossHaloSprite.visible = crossGlow > 0.01;
      this.crossHaloMat.opacity = crossGlow * 0.42;
    }
    // Farine Five Roses iconic crimson neon HDR bloom at dusk/night/rain (crisp 0.96 in daylight -> 2.8 at night!)
    const neonRamp = THREE.MathUtils.smoothstep(twilightFactor, 0.20, 0.85);
    const neonBoost = 0.96 + neonRamp * 1.84;
    this.fiveRosesMat.color.setRGB(neonBoost, neonBoost * 0.92, neonBoost * 0.92);
    // Saint Joseph's Oratory lantern cupola + Jacques-Cartier Bridge Moment Factory animated HDR LEDs!
    this.oratoryLanternMat.emissiveIntensity = 0.22 + twilightFactor * 2.08;
    const bridgeHue = (0.50 + Math.sin(this.elapsed * 0.22) * 0.18 + 1.0) % 1.0; // turquoise -> emerald -> violet -> magenta sweep
    const bridgeGain = 0.85 + THREE.MathUtils.smoothstep(twilightFactor, 0.20, 0.85) * 1.55;
    this.bridgeLedMat.color.setHSL(bridgeHue, 0.94, 0.56).multiplyScalar(bridgeGain);
    if (this.habitatWinMat) {
      const habNightGlow = THREE.MathUtils.smoothstep(twilightFactor, 0.25, 0.85);
      this.habitatWinMat.emissiveIntensity = habNightGlow * 1.85;
    }

    // Shimmering Lachine Canal turquoise Fresnel ripple scroll & twilight tone
    this.canalWaterRippleTex.offset.y -= dt * 0.045;
    this.canalWaterRippleTex.offset.x += dt * 0.012;
    this.canalWaterMat.color
      .copy(MontrealLandmarks.CANAL_WATER_DAY)
      .lerp(MontrealLandmarks.CANAL_WATER_NIGHT, twilightFactor * 0.82);
    this.canalWaterMat.emissive
      .copy(MontrealLandmarks.CANAL_WATER_EMISSIVE_DAY)
      .lerp(MontrealLandmarks.CANAL_WATER_EMISSIVE_NIGHT, twilightFactor);
    this.canalWaterMat.emissiveIntensity = 0.34 + twilightFactor * 0.24 + Math.sin(this.elapsed * 1.3) * 0.03;

    // Helper: interpolate Lachine Canal station by continuous arc length
    const sampleCanalArc = (arcS: number): LachineCanalStation | null => {
      const sts = this.canalStationsCache;
      if (sts.length < 2) return null;
      const total = sts[sts.length - 1].dist;
      const clamped = Math.max(0, Math.min(total, arcS));
      for (let i = 0; i < sts.length - 1; i++) {
        const a = sts[i];
        const b = sts[i + 1];
        if (clamped <= b.dist || i === sts.length - 2) {
          const span = Math.max(0.001, b.dist - a.dist);
          const t = Math.max(0, Math.min(1, (clamped - a.dist) / span));
          return {
            x: a.x + (b.x - a.x) * t,
            z: a.z + (b.z - a.z) * t,
            hw: a.hw + (b.hw - a.hw) * t,
            y: a.y + (b.y - a.y) * t,
            copingY: a.copingY + (b.copingY - a.copingY) * t,
            tx: a.tx + (b.tx - a.tx) * t,
            tz: a.tz + (b.tz - a.tz) * t,
            nx: a.nx + (b.nx - a.nx) * t,
            nz: a.nz + (b.nz - a.nz) * t,
            dist: clamped,
          };
        }
      }
      return sts[0];
    };

    // Animated cruising kayaks, pédalos, swan boats, SUPs & electric boats on the Lachine Canal (skip when culled >950 m)
    if (this.canalBoats.length > 0 && (!this.canalBoatsGroup || this.canalBoatsGroup.visible)) {
      for (let i = 0; i < this.canalBoats.length; i++) {
        const b = this.canalBoats[i];
        if (b.speedMs && b.speedMs > 0 && b.arcS !== undefined && b.arcMin !== undefined && b.arcMax !== undefined && b.dir) {
          b.arcS += b.speedMs * b.dir * dt;
          if (b.arcS >= b.arcMax) {
            b.arcS = b.arcMax;
            b.dir = -1;
          } else if (b.arcS <= b.arcMin) {
            b.arcS = b.arcMin;
            b.dir = 1;
          }
          const st = sampleCanalArc(b.arcS);
          if (st) {
            const lat = b.lateralOffset ?? 0;
            b.x = st.x + st.nx * lat;
            b.z = st.z + st.nz * lat;
            b.baseY = st.y + 0.06;
            b.yaw = -Math.atan2(st.tz * b.dir, st.tx * b.dir);
          }
        }
        const wave = Math.sin(this.elapsed * 1.45 + b.phase);
        const roll = Math.sin(this.elapsed * 1.15 + b.phase * 1.7) * 0.045;
        const pitch = Math.cos(this.elapsed * 0.95 + b.phase * 1.3) * 0.025;
        this.boatDummy.position.set(b.x, b.baseY + wave * b.bobAmp, b.z);
        this.boatDummy.rotation.set(roll, b.yaw, pitch);
        this.boatDummy.updateMatrix();
        b.mesh.setMatrixAt(b.index, this.boatDummy.matrix);
        b.topMesh.setMatrixAt(b.index, this.boatDummy.matrix);
      }
      for (let i = 0; i < this.boatInstMeshes.length; i++) {
        this.boatInstMeshes[i].instanceMatrix.needsUpdate = true;
      }
    }

    // Animated joggers/runners & dog walkers along BOTH North & South Lachine Canal paths
    if (
      this.canalMovers.length > 0 &&
      this.canalPeopleBodyInst &&
      this.canalPeopleLegInst &&
      (!this.canalLifeGroup || this.canalLifeGroup.visible)
    ) {
      for (let i = 0; i < this.canalMovers.length; i++) {
        const m = this.canalMovers[i];
        m.arcS += m.speedMs * m.dir * dt;
        if (m.arcS >= m.arcMax) {
          m.arcS = m.arcMax;
          m.dir = -1;
        } else if (m.arcS <= m.arcMin) {
          m.arcS = m.arcMin;
          m.dir = 1;
        }
        const st = sampleCanalArc(m.arcS);
        if (!st) continue;
        const px = st.x + st.nx * m.lateralOffset;
        const pz = st.z + st.nz * m.lateralOffset;
        const py = this.terrain.getHeight(px, pz);
        const fx = st.tx * m.dir;
        const fz = st.tz * m.dir;
        const yaw = Math.atan2(fx, fz);
        const strideFreq = m.isJogger ? 9.5 : 4.8;
        const strideAmp = m.isJogger ? 0.62 : 0.34;
        const bounce = m.isJogger ? Math.abs(Math.sin(this.elapsed * strideFreq + m.phase)) * 0.09 : 0.02;

        this.boatDummy.position.set(px, py + bounce, pz);
        this.boatDummy.rotation.set(m.isJogger ? 0.10 : 0, yaw, 0);
        this.boatDummy.scale.set(1, 1, 1);
        this.boatDummy.updateMatrix();
        this.canalPeopleBodyInst.setMatrixAt(m.bodyIndex, this.boatDummy.matrix);

        const stride = Math.sin(this.elapsed * strideFreq + m.phase) * strideAmp;
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        this.boatDummy.position.set(px - 0.11 * cosY, py + 0.36 + bounce * 0.5, pz + 0.11 * sinY);
        this.boatDummy.rotation.set(stride, yaw, 0, 'YXZ');
        this.boatDummy.updateMatrix();
        this.canalPeopleLegInst.setMatrixAt(m.legBaseIndex, this.boatDummy.matrix);

        this.boatDummy.position.set(px + 0.11 * cosY, py + 0.36 + bounce * 0.5, pz - 0.11 * sinY);
        this.boatDummy.rotation.set(-stride, yaw, 0, 'YXZ');
        this.boatDummy.updateMatrix();
        this.canalPeopleLegInst.setMatrixAt(m.legBaseIndex + 1, this.boatDummy.matrix);

        if (m.dogIndex !== undefined && this.canalDogInst && this.canalLeashInst) {
          const dx = px + fx * 1.15 + st.nx * 0.55;
          const dz = pz + fz * 1.15 + st.nz * 0.55;
          const dy = this.terrain.getHeight(dx, dz);
          const trot = Math.abs(Math.sin(this.elapsed * 8.4 + m.phase)) * 0.06;
          this.boatDummy.position.set(dx, dy + trot, dz);
          this.boatDummy.rotation.set(0, yaw, 0);
          this.boatDummy.updateMatrix();
          this.canalDogInst.setMatrixAt(m.dogIndex, this.boatDummy.matrix);

          const lx = (px + dx) * 0.5;
          const lz = (pz + dz) * 0.5;
          const ly = (py + 0.92 + dy + 0.52) * 0.5;
          this.boatDummy.position.set(lx, ly, lz);
          this.boatDummy.rotation.set(0.32, Math.atan2(dx - px, dz - pz), 0, 'YXZ');
          this.boatDummy.updateMatrix();
          this.canalLeashInst.setMatrixAt(m.dogIndex, this.boatDummy.matrix);
        }
      }
      this.canalPeopleBodyInst.instanceMatrix.needsUpdate = true;
      this.canalPeopleLegInst.instanceMatrix.needsUpdate = true;
      if (this.canalDogInst) this.canalDogInst.instanceMatrix.needsUpdate = true;
      if (this.canalLeashInst) this.canalLeashInst.instanceMatrix.needsUpdate = true;
    }

    // Warm lanterns, bistro strings, street festoons, leaded Gothic stained glass, clocks & Palais rainbow HDR glow
    const duskPop = THREE.MathUtils.smoothstep(twilightFactor, 0.2, 0.85);
    this.warmLanternMat.emissiveIntensity = 0.28 + duskPop * 2.35;
    this.stainedGlassMat.emissiveIntensity = 0.14 + duskPop * 1.86;
    this.notreDamePortalMat.emissiveIntensity = 0.05 + duskPop * 1.55;
    this.clockGlowMat.emissiveIntensity = 0.2 + duskPop * 1.75;
    this.palaisGlassMat.emissiveIntensity = 0.14 + duskPop * 1.62;
    for (let i = 0; i < this.twilightGlowMats.length; i++) {
      const g = this.twilightGlowMats[i];
      g.mat.emissiveIntensity = g.base + duskPop * g.boost;
    }

    // Conference & nightlife neon marquee daytime readability -> dramatic cinema HDR bloom at blue-hour/night
    const marqueeGain = 0.92 + duskPop * 1.38;
    for (let i = 0; i < this.marqueeMats.length; i++) {
      this.marqueeMats[i].color.setRGB(marqueeGain, marqueeGain, marqueeGain);
    }
  }

  dispose(): void {
    this.landmarksDisposed = true;
    this.pvmBeamMat.dispose();
    this.crossMat.dispose();
    this.fiveRosesMat.dispose();
    this.oratoryLanternMat.dispose();
    this.oratoryHillMat.dispose();
    this.canalParkMat.dispose();
    this.bridgeLedMat.dispose();
    this.canalWaterMat.dispose();
    this.canalWaterRippleTex.dispose();
    this.warmLanternMat.dispose();
    this.stainedGlassMat.dispose();
    this.notreDamePortalMat.dispose();
    this.clockGlowMat.dispose();
    this.palaisGlassMat.dispose();
    this.potholeGroup.clear();
    this.pvmBeamHolder.clear();
    for (const d of this.disposables) d.dispose();
  }
}
