import * as THREE from 'three';
import type { VehicleCollider } from '../collision';
import { buildRealCarModels, type RealCarModelDef } from './RealCarModels';
import {
  buildBakedVehicleVisual,
  canLoadBakedCars,
  disposeBakedCarCaches,
  getCachedBakedCar,
  loadBakedCar,
  setBakedCarLighting,
  type BakedCarData,
  type BakedCarId,
  type BakedVehicleVisual,
} from './MumbaiCarLoader';

export type VehicleKind = VehicleCollider['kind'];

export interface VehicleInstance {
  group: THREE.Group;
  kind: VehicleKind;
  variant: number;
  modelName?: string;
  halfW: number;
  halfL: number;
  wheelRadius: number;
  wheels: THREE.Mesh[];
  brakeLights: THREE.Mesh[];
  beacon: THREE.Mesh | null;
  setBraking: (braking: boolean) => void;
  setBeaconLit: (lit: boolean) => void;
  setHazardLit?: (lit: boolean) => void;
  setPolicePhase?: (phase: number) => void;
  spinWheels: (distanceM: number) => void;
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: number;
  matrix?: THREE.Matrix4;
}

const CAR_VARIANT_TO_BAKED_ID: readonly BakedCarId[] = [
  'car_grand',    // 0: Porsche 911
  'car_saloon',   // 1: Honda City
  'car_saloon',   // 2: BMW M3 (sport paint)
  'car_suv',      // 3: Mercedes-Benz G 63
  'car_electric', // 4: Tesla Model 3
  'car_hatch',    // 5: Toyota RAV4
] as const;

const PRELOAD_BAKED_IDS: readonly BakedCarId[] = [
  'car_grand',
  'car_saloon',
  'car_suv',
  'car_electric',
  'car_hatch',
  'taxi_electric',
  'white_van',
] as const;

function resolveBakedCarId(kind: VehicleKind, variantIdx: number): BakedCarId | null {
  switch (kind) {
    case 'car':
      return CAR_VARIANT_TO_BAKED_ID[variantIdx % CAR_VARIANT_TO_BAKED_ID.length];
    case 'taxi':
      return 'taxi_electric';
    case 'van':
      return 'white_van';
    default:
      return null;
  }
}

const STM_ROUTES = ['80 DU PARC', '24 SHERBROOKE', '55 ST-LAURENT', '747 YUL'] as const;

const CAR_PAINTS = [
  0xeef2f6, // Pearl white
  0xb4beca, // Titanium silver
  0x475569, // Slate grey
  0x242c37, // Midnight charcoal
  0x1e3a5f, // Quebec navy
  0x7f1d28, // Muted burgundy
  0x24423b, // Forest spruce
  0x6b6257, // Warm graphite-taupe
] as const;

const TAXI_PAINTS = [0x1b2432, 0x252f3f, 0x161e2a] as const;

const VAN_PAINTS = [0xf1f5f9, 0xdbe2ea, 0x1f3654, 0x3b4756] as const;

/**
 * Merge multiple geometries into a single non-indexed vertex-colored BufferGeometry,
 * transforming positions and normals cleanly and disposing temporary inputs.
 */
function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const expanded: {
    pos: THREE.BufferAttribute;
    norm: THREE.BufferAttribute;
    count: number;
    color: THREE.Color;
    matrix?: THREE.Matrix4;
    normalMatrix?: THREE.Matrix3;
  }[] = [];

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const count = pos.count;
    const normalMatrix = part.matrix ? new THREE.Matrix3().getNormalMatrix(part.matrix) : undefined;
    expanded.push({
      pos,
      norm,
      count,
      color: new THREE.Color(part.color),
      matrix: part.matrix,
      normalMatrix,
    });
    totalVerts += count;
    if (g !== part.geo) {
      part.geo.dispose();
    }
    // Keep `g` alive only until copied below, then dispose
    (expanded[expanded.length - 1] as { _src?: THREE.BufferGeometry })._src = g;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  let offset = 0;
  for (const item of expanded) {
    for (let i = 0; i < item.count; i++) {
      v.fromBufferAttribute(item.pos, i);
      n.fromBufferAttribute(item.norm, i);
      if (item.matrix) {
        v.applyMatrix4(item.matrix);
      }
      if (item.normalMatrix) {
        n.applyMatrix3(item.normalMatrix).normalize();
      }
      const idx = (offset + i) * 3;
      positions[idx] = v.x;
      positions[idx + 1] = v.y;
      positions[idx + 2] = v.z;

      normals[idx] = n.x;
      normals[idx + 1] = n.y;
      normals[idx + 2] = n.z;

      colors[idx] = item.color.r;
      colors[idx + 1] = item.color.g;
      colors[idx + 2] = item.color.b;
    }
    offset += item.count;
    (item as { _src?: THREE.BufferGeometry })._src?.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Helper to create a positioned/rotated Matrix4 for geometry baking.
 */
function makeTransform(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  return m;
}

/**
 * Extrude a 2D side-view silhouette `(z, y)` centered along vehicle X width.
 * Shape X maps directly to vehicle Z (`-halfL` = front nose, `+halfL` = rear),
 * Shape Y maps directly to vehicle Y (`0` = tire contact plane).
 */
function extrudeSideProfile(
  shape: THREE.Shape,
  totalWidth: number,
  bevel = 0.055,
): THREE.BufferGeometry {
  const innerDepth = Math.max(0.05, totalWidth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0.002,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Add wheel-arch cutouts along the bottom sill of a CCW 2D side profile going from front (`-z`) to rear (`+z`).
 */
function traceSillWithWheelArches(
  shape: THREE.Shape,
  frontZ: number,
  rearZ: number,
  sillY: number,
  frontAxleZ: number,
  rearAxleZ: number,
  archRadius: number,
  axleY: number,
): void {
  shape.moveTo(frontZ, sillY);
  // Front wheel arch (clockwise semicircular cutout upward)
  const faStart = frontAxleZ - archRadius;
  const faEnd = frontAxleZ + archRadius;
  if (faStart > frontZ + 0.05) {
    shape.lineTo(faStart, sillY);
  }
  shape.absarc(frontAxleZ, axleY, archRadius, Math.PI, 0, true);
  shape.lineTo(faEnd, sillY);

  // Rear wheel arch
  const raStart = rearAxleZ - archRadius;
  const raEnd = rearAxleZ + archRadius;
  shape.lineTo(raStart, sillY);
  shape.absarc(rearAxleZ, axleY, archRadius, Math.PI, 0, true);
  shape.lineTo(raEnd, sillY);
  shape.lineTo(rearZ, sillY);
}

/**
 * Build a single spinning rubber wheel + dual-sided metallic silver 5-spoke hubcap geometry.
 * Centered at `(0, 0, 0)`, axle along X so `wheel.rotation.x` spins smoothly!
 */
function buildWheelGeometry(radius: number, tireWidth: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Black rubber tire tread & sidewall
  const tireGeo = new THREE.CylinderGeometry(radius, radius, tireWidth, 16);
  tireGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: tireGeo, color: 0x171a20 });

  // Slightly recessed inner sidewall shadow ring
  const rimRecessGeo = new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, tireWidth + 0.012, 14);
  rimRecessGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: rimRecessGeo, color: 0x262d38 });

  // Outer silver metallic alloy rim ring
  const alloyRimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, tireWidth + 0.022, 14);
  alloyRimGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: alloyRimGeo, color: 0xcbd5e1 });

  // Dark inner brake-rotor backing so 5 silver spokes stand out sharply when spinning!
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.50, radius * 0.50, tireWidth + 0.028, 12);
  rotorGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: rotorGeo, color: 0x2d3748 });

  // 5 radial silver spokes across both sides (makes spinning unmistakable up close!)
  const spokeLen = radius * 0.96;
  const spokeThick = Math.max(0.032, radius * 0.12);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI;
    const spokeGeo = new THREE.BoxGeometry(tireWidth + 0.036, spokeLen, spokeThick);
    parts.push({
      geo: spokeGeo,
      color: 0xe2e8f0,
      matrix: makeTransform(0, 0, 0, angle, 0, 0),
    });
  }

  // Center lug cap
  const centerCapGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, tireWidth + 0.044, 10);
  centerCapGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: centerCapGeo, color: 0x475569 });

  return mergeColoredParts(parts);
}

/**
 * Build a heavy-duty multi-bolt transit bus wheel geometry (10-lug hub, deep-dish steel rim, chunky tire).
 */
function buildBusWheelGeometry(radius: number, tireWidth: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Heavy rubber tire casing
  const tireGeo = new THREE.CylinderGeometry(radius, radius, tireWidth, 20);
  tireGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: tireGeo, color: 0x15181e });

  // Slightly proud sculpted rubber sidewall bead rings
  const beadGeo = new THREE.CylinderGeometry(radius * 0.88, radius * 0.88, tireWidth + 0.014, 18);
  beadGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: beadGeo, color: 0x1e222a });

  // Deep-dish heavy commercial brushed steel rim
  const rimGeo = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, tireWidth + 0.024, 18);
  rimGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: rimGeo, color: 0xc8d2de });

  // Inner dark recessed wheel dish
  const dishGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, tireWidth + 0.030, 16);
  dishGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: dishGeo, color: 0x384150 });

  // Raised center axle hub barrel
  const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, tireWidth + 0.068, 12);
  hubGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: hubGeo, color: 0x94a3b8 });

  // Hub end cap + 2 cross ridges so wheel rotation reads unmistakably up close
  const capGeo = new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, tireWidth + 0.082, 10);
  capGeo.rotateZ(Math.PI / 2);
  parts.push({ geo: capGeo, color: 0x1f2937 });

  // 10-bolt heavy commercial lug ring (both sides!)
  const boltR = radius * 0.36;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const by = Math.sin(a) * boltR;
    const bz = Math.cos(a) * boltR;
    const boltGeo = new THREE.CylinderGeometry(0.019, 0.019, tireWidth + 0.056, 6);
    boltGeo.rotateZ(Math.PI / 2);
    parts.push({
      geo: boltGeo,
      color: 0xe2e8f0,
      matrix: makeTransform(0, by, bz),
    });
  }

  return mergeColoredParts(parts);
}

/**
 * Create authentic Montreal STM Nova Bus LFS side body livery texture:
 * crisp white body with turquoise-blue & navy chevron swoosh, hybrid green badge, STM wordmark.
 */
function createStmSideLiveryTexture(mirrorRight: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  if (mirrorRight) {
    // Flip horizontally so chevrons always sweep cleanly forward-to-back on both sides
    ctx.translate(1024, 0);
    ctx.scale(-1, 1);
  }

  // Crisp pearl-white Nova Bus lower body
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#f8fafc');
  bg.addColorStop(0.85, '#eef3f8');
  bg.addColorStop(1, '#dce4ee');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  // Subtle horizontal panel seam lines
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
  ctx.lineWidth = 2;
  for (const sx of [160, 320, 480, 640, 800, 910]) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 256);
    ctx.stroke();
  }

  // Signature deep STM navy chevron band along lower skirt
  ctx.fillStyle = '#004b87';
  ctx.beginPath();
  ctx.moveTo(0, 178);
  ctx.lineTo(1024, 152);
  ctx.lineTo(1024, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  // Iconic STM turquoise-blue sweeping mid-body band & dynamic chevrons!
  ctx.fillStyle = '#009ee0';
  ctx.beginPath();
  ctx.moveTo(0, 112);
  ctx.lineTo(1024, 92);
  ctx.lineTo(1024, 166);
  ctx.lineTo(0, 186);
  ctx.closePath();
  ctx.fill();

  // Forward-swept white/turquoise/navy chevrons inspired by Montreal STM Société de transport livery
  const chevrons: [number, string, number][] = [
    [130, '#009ee0', 38],
    [190, '#004b87', 34],
    [248, '#f8fafc', 22],
    [282, '#8cc63f', 18],
    [720, '#004b87', 36],
    [774, '#f8fafc', 18],
    [806, '#009ee0', 34],
  ];
  for (const [cx, color, w] of chevrons) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx + 42, 0);
    ctx.lineTo(cx + 42 + w, 0);
    ctx.lineTo(cx + w, 128);
    ctx.lineTo(cx + 42 + w, 256);
    ctx.lineTo(cx + 42, 256);
    ctx.lineTo(cx, 128);
    ctx.closePath();
    ctx.fill();
  }

  // Crisp STM eco-hybrid lime accent pinstripe
  ctx.fillStyle = '#8cc63f';
  ctx.fillRect(0, 82, 1024, 12);

  // Subtle dark lower rubber rub rail
  ctx.fillStyle = '#1e2530';
  ctx.fillRect(0, 226, 1024, 14);

  // Un-flip text so STM lettering always reads left-to-right!
  ctx.restore();

  // Bold STM wordmark + unit number
  ctx.fillStyle = '#004b87';
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('STM', mirrorRight ? 620 : 340, 44);
  ctx.fillStyle = '#009ee0';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('hybride', mirrorRight ? 726 : 446, 48);

  // Fleet ID number
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 20px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = mirrorRight ? 'left' : 'right';
  ctx.fillText('34-108', mirrorRight ? 54 : 970, 200);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create dark-tinted panoramic STM side window strip texture showing subtle blue passenger
 * seat-backs, yellow grab stanchions, black mullions, and diagonal daylight reflection sheen.
 */
function createStmSideWindowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Deep tinted automotive transit glass base
  const g = ctx.createLinearGradient(0, 0, 0, 192);
  g.addColorStop(0, '#0a1420');
  g.addColorStop(0.45, '#122234');
  g.addColorStop(1, '#0c1826');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 192);

  // Subtle rows of iconic Montreal STM blue upholstered passenger seat-backs inside!
  for (let sx = 44; sx < 970; sx += 78) {
    ctx.fillStyle = 'rgba(0, 130, 198, 0.34)';
    ctx.fillRect(sx, 110, 38, 66);
    ctx.fillStyle = 'rgba(0, 168, 232, 0.25)';
    ctx.fillRect(sx + 2, 104, 34, 12);
    // Faint chrome/yellow vertical grab pole
    if ((sx / 78) % 2 < 1) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
      ctx.fillRect(sx - 10, 16, 4, 170);
    }
  }

  // Diagonal glossy glass sky reflection sweep
  const sheen = ctx.createLinearGradient(120, 0, 560, 192);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.45, 'rgba(205,230,255,0.11)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  sheen.addColorStop(0.66, 'rgba(205,230,255,0.05)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 1024, 192);

  // Crisp upper/lower black gasket frame & vertical Nova Bus LFS window mullions
  ctx.fillStyle = '#090e16';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.fillRect(0, 178, 1024, 14);
  for (const mx of [0, 164, 336, 512, 688, 860, 1010]) {
    ctx.fillRect(mx, 0, 16, 192);
  }

  // Upper horizontal hopper-vent line
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.fillRect(0, 44, 1024, 5);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a crisp LED route banner texture (`80 DU PARC`, `24 SHERBROOKE`, `55 ST-LAURENT`, `747 YUL`)
 * for STM Nova Bus LFS destination signs.
 */
function createStmRouteTexture(routeLabel: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Matte black LED bezel
  ctx.fillStyle = '#090c12';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  // Subtle LED matrix grid sheen
  ctx.fillStyle = 'rgba(255, 174, 26, 0.08)';
  for (let y = 8; y < 56; y += 6) {
    ctx.fillRect(8, y, 240, 2);
  }

  // Glowing amber-gold LED route number + street name
  ctx.font = 'bold 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff8c00';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffb923';
  ctx.fillText(routeLabel, 128, 34);
  ctx.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a crisp Québec license plate texture ("⚜ Québec · Je me souviens").
 */
function createQuebecPlateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1b3160';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 120);
  ctx.fillStyle = '#1b3160';
  ctx.textAlign = 'center';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('⚜ Québec', 128, 34);
  ctx.font = '800 50px system-ui, sans-serif';
  ctx.fillText('MTL 45B', 128, 82);
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('Je me souviens', 128, 108);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Create crisp SPVM Montreal Police door livery decal ("SPVM · 911").
 */
function createSpvmDecalTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#122954';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#e6b83a';
  ctx.fillRect(0, 74, 256, 12);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.fillText('SPVM', 94, 52);
  ctx.fillStyle = '#e6b83a';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText('· 911', 196, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial ground contact shadow texture for grounded vehicles (eliminates floating look).
 */
function createVehicleShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10,14,22,0.52)');
  grad.addColorStop(0.55, 'rgba(10,14,22,0.32)');
  grad.addColorStop(1, 'rgba(10,14,22,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Create the iconic Montreal illuminated `BONJOUR` rooftop taxi lantern texture.
 */
function createBonjourTaxiTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm illuminated cream-amber translucent lantern housing
  const grad = ctx.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, '#fffdf0');
  grad.addColorStop(0.5, '#fef3c7');
  grad.addColorStop(1, '#fde68a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 96);

  // Iconic Montreal cyan-blue accent stripe along bottom of lantern
  ctx.fillStyle = '#009ee0';
  ctx.fillRect(0, 74, 256, 22);

  // Crisp BONJOUR lettering
  ctx.font = '900 42px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111827';
  ctx.fillText('BONJOUR', 128, 42);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface ArchetypeGeos {
  bodyGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  headlightGeo: THREE.BufferGeometry;
  brakeGeoL: THREE.BufferGeometry;
  brakeGeoR: THREE.BufferGeometry;
  brakeGeoC?: THREE.BufferGeometry;
  wheelRadius: number;
  axlePositions: [number, number, number][];
  halfW: number;
  halfL: number;
}

function buildSedanGeos(): ArchetypeGeos {
  const halfW = 0.98;
  const halfL = 2.24;
  const wheelRadius = 0.33;
  const frontAxleZ = -1.34;
  const rearAxleZ = 1.34;
  const archR = wheelRadius + 0.07;

  // Lower sculpted body (full width with curved wheel-arch cutouts & hood/trunk taper)
  const lowerShape = new THREE.Shape();
  traceSillWithWheelArches(lowerShape, -2.18, 2.18, 0.24, frontAxleZ, rearAxleZ, archR, wheelRadius);
  lowerShape.lineTo(2.18, 0.84);
  lowerShape.lineTo(2.06, 0.94);
  lowerShape.lineTo(1.38, 0.96);
  lowerShape.lineTo(-1.12, 0.93);
  lowerShape.lineTo(-2.02, 0.82);
  lowerShape.lineTo(-2.18, 0.62);
  lowerShape.closePath();

  // Tapered upper greenhouse cabin (sloped 38° windshield + crowned roof + sloped rear glass)
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.15, 0.88);
  cabinShape.lineTo(1.52, 0.90);
  cabinShape.lineTo(1.06, 1.44);
  cabinShape.lineTo(0.32, 1.47);
  cabinShape.lineTo(-0.36, 1.45);
  cabinShape.closePath();

  const bodyGeo = mergeColoredParts([
    { geo: extrudeSideProfile(lowerShape, 1.88, 0.055), color: 0xffffff },
    { geo: extrudeSideProfile(cabinShape, 1.54, 0.06), color: 0xffffff },
  ]);

  const trimParts: ColoredPart[] = [
    // Recessed dark underbody / wheel-well core so tires sit inside deep shadows
    { geo: new THREE.BoxGeometry(1.42, 0.42, 3.85), color: 0x15181e, matrix: makeTransform(0, 0.46, 0) },
    // Front & rear stepped matte-charcoal bumpers
    { geo: new THREE.BoxGeometry(1.90, 0.24, 0.22), color: 0x1f242c, matrix: makeTransform(0, 0.34, -2.16) },
    { geo: new THREE.BoxGeometry(1.90, 0.25, 0.20), color: 0x1f242c, matrix: makeTransform(0, 0.36, 2.16) },
    // Recessed front grille + horizontal chrome-slate slats
    { geo: new THREE.BoxGeometry(1.04, 0.24, 0.08), color: 0x14171d, matrix: makeTransform(0, 0.56, -2.20) },
    { geo: new THREE.BoxGeometry(0.94, 0.035, 0.09), color: 0x94a3b8, matrix: makeTransform(0, 0.60, -2.21) },
    { geo: new THREE.BoxGeometry(0.94, 0.035, 0.09), color: 0x94a3b8, matrix: makeTransform(0, 0.52, -2.21) },
    // Sloped front windshield glass (proud cleanly on tapered cabin)
    {
      geo: new THREE.BoxGeometry(1.44, 0.04, 0.92),
      color: 0x1a2636,
      matrix: makeTransform(0, 1.18, -0.77, -0.63, 0, 0),
    },
    // Sloped rear window glass
    {
      geo: new THREE.BoxGeometry(1.42, 0.04, 0.72),
      color: 0x1a2636,
      matrix: makeTransform(0, 1.19, 1.30, 0.82, 0, 0),
    },
    // Left & right tinted side window ribbons
    { geo: new THREE.BoxGeometry(1.58, 0.42, 1.62), color: 0x1b2738, matrix: makeTransform(0, 1.18, 0.22) },
    // Side mirrors
    { geo: new THREE.BoxGeometry(0.22, 0.11, 0.14), color: 0x1f2937, matrix: makeTransform(-0.98, 0.96, -0.68) },
    { geo: new THREE.BoxGeometry(0.22, 0.11, 0.14), color: 0x1f2937, matrix: makeTransform(0.98, 0.96, -0.68) },
  ];

  const headlightGeo = mergeColoredParts([
    { geo: new THREE.BoxGeometry(0.32, 0.14, 0.07), color: 0xffffff, matrix: makeTransform(-0.68, 0.66, -2.20) },
    { geo: new THREE.BoxGeometry(0.32, 0.14, 0.07), color: 0xffffff, matrix: makeTransform(0.68, 0.66, -2.20) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.36, 0.14, 0.07);
  brakeGeoL.translate(-0.66, 0.72, 2.20);
  const brakeGeoR = new THREE.BoxGeometry(0.36, 0.14, 0.07);
  brakeGeoR.translate(0.66, 0.72, 2.20);
  const brakeGeoC = new THREE.BoxGeometry(0.46, 0.055, 0.05);
  brakeGeoC.translate(0, 1.39, 1.12);

  return {
    bodyGeo,
    trimGeo: mergeColoredParts(trimParts),
    headlightGeo,
    brakeGeoL,
    brakeGeoR,
    brakeGeoC,
    wheelRadius,
    axlePositions: [
      [-0.82, wheelRadius, frontAxleZ],
      [0.82, wheelRadius, frontAxleZ],
      [-0.82, wheelRadius, rearAxleZ],
      [0.82, wheelRadius, rearAxleZ],
    ],
    halfW,
    halfL,
  };
}

function buildSuvGeos(): ArchetypeGeos {
  const halfW = 1.03;
  const halfL = 2.38;
  const wheelRadius = 0.36;
  const frontAxleZ = -1.42;
  const rearAxleZ = 1.42;
  const archR = wheelRadius + 0.08;

  const lowerShape = new THREE.Shape();
  traceSillWithWheelArches(lowerShape, -2.30, 2.30, 0.28, frontAxleZ, rearAxleZ, archR, wheelRadius);
  lowerShape.lineTo(2.30, 1.04);
  lowerShape.lineTo(-1.14, 1.04);
  lowerShape.lineTo(-2.14, 0.94);
  lowerShape.lineTo(-2.30, 0.70);
  lowerShape.closePath();

  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.18, 0.98);
  cabinShape.lineTo(2.24, 0.98);
  cabinShape.lineTo(2.02, 1.70);
  cabinShape.lineTo(-0.48, 1.72);
  cabinShape.closePath();

  const bodyGeo = mergeColoredParts([
    { geo: extrudeSideProfile(lowerShape, 1.98, 0.06), color: 0xffffff },
    { geo: extrudeSideProfile(cabinShape, 1.68, 0.065), color: 0xffffff },
  ]);

  const trimParts: ColoredPart[] = [
    { geo: new THREE.BoxGeometry(1.50, 0.48, 4.10), color: 0x15181e, matrix: makeTransform(0, 0.50, 0) },
    // Rugged black SUV lower body cladding + bumpers
    { geo: new THREE.BoxGeometry(2.00, 0.26, 0.24), color: 0x1f242c, matrix: makeTransform(0, 0.38, -2.28) },
    { geo: new THREE.BoxGeometry(2.00, 0.26, 0.22), color: 0x1f242c, matrix: makeTransform(0, 0.40, 2.28) },
    // Bold SUV grille
    { geo: new THREE.BoxGeometry(1.12, 0.32, 0.09), color: 0x14171d, matrix: makeTransform(0, 0.68, -2.32) },
    { geo: new THREE.BoxGeometry(1.02, 0.04, 0.10), color: 0x94a3b8, matrix: makeTransform(0, 0.74, -2.33) },
    { geo: new THREE.BoxGeometry(1.02, 0.04, 0.10), color: 0x94a3b8, matrix: makeTransform(0, 0.62, -2.33) },
    // Sloped front windshield (30° SUV rake)
    {
      geo: new THREE.BoxGeometry(1.58, 0.04, 0.98),
      color: 0x1a2636,
      matrix: makeTransform(0, 1.36, -0.84, -0.78, 0, 0),
    },
    // Rear hatch glass
    {
      geo: new THREE.BoxGeometry(1.54, 0.04, 0.70),
      color: 0x1a2636,
      matrix: makeTransform(0, 1.38, 2.15, 1.25, 0, 0),
    },
    // Long side greenhouse glass
    { geo: new THREE.BoxGeometry(1.72, 0.50, 2.48), color: 0x1b2738, matrix: makeTransform(0, 1.38, 0.56) },
    // Roof rails (SUV signature)
    { geo: new THREE.BoxGeometry(0.06, 0.07, 2.10), color: 0x64748b, matrix: makeTransform(-0.68, 1.76, 0.62) },
    { geo: new THREE.BoxGeometry(0.06, 0.07, 2.10), color: 0x64748b, matrix: makeTransform(0.68, 1.76, 0.62) },
    // Side mirrors
    { geo: new THREE.BoxGeometry(0.24, 0.13, 0.16), color: 0x1f2937, matrix: makeTransform(-1.05, 1.12, -0.78) },
    { geo: new THREE.BoxGeometry(0.24, 0.13, 0.16), color: 0x1f2937, matrix: makeTransform(1.05, 1.12, -0.78) },
  ];

  const headlightGeo = mergeColoredParts([
    { geo: new THREE.BoxGeometry(0.34, 0.16, 0.07), color: 0xffffff, matrix: makeTransform(-0.72, 0.76, -2.32) },
    { geo: new THREE.BoxGeometry(0.34, 0.16, 0.07), color: 0xffffff, matrix: makeTransform(0.72, 0.76, -2.32) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.38, 0.18, 0.07);
  brakeGeoL.translate(-0.72, 0.88, 2.33);
  const brakeGeoR = new THREE.BoxGeometry(0.38, 0.18, 0.07);
  brakeGeoR.translate(0.72, 0.88, 2.33);
  const brakeGeoC = new THREE.BoxGeometry(0.48, 0.06, 0.05);
  brakeGeoC.translate(0, 1.66, 2.08);

  return {
    bodyGeo,
    trimGeo: mergeColoredParts(trimParts),
    headlightGeo,
    brakeGeoL,
    brakeGeoR,
    brakeGeoC,
    wheelRadius,
    axlePositions: [
      [-0.87, wheelRadius, frontAxleZ],
      [0.87, wheelRadius, frontAxleZ],
      [-0.87, wheelRadius, rearAxleZ],
      [0.87, wheelRadius, rearAxleZ],
    ],
    halfW,
    halfL,
  };
}

function buildVanGeos(): ArchetypeGeos {
  const halfW = 1.08;
  const halfL = 2.66;
  const wheelRadius = 0.36;
  const frontAxleZ = -1.58;
  const rearAxleZ = 1.58;
  const archR = wheelRadius + 0.08;

  // High-roof urban delivery van profile (cab-forward hood + sloped 25° windshield + tall cargo box)
  const vanShape = new THREE.Shape();
  traceSillWithWheelArches(vanShape, -2.56, 2.58, 0.28, frontAxleZ, rearAxleZ, archR, wheelRadius);
  vanShape.lineTo(2.58, 2.08);
  vanShape.lineTo(2.44, 2.16);
  vanShape.lineTo(-1.12, 2.16);
  vanShape.lineTo(-1.58, 2.06);
  vanShape.lineTo(-2.12, 1.16);
  vanShape.lineTo(-2.52, 1.02);
  vanShape.lineTo(-2.58, 0.64);
  vanShape.closePath();

  const bodyGeo = mergeColoredParts([
    { geo: extrudeSideProfile(vanShape, 2.06, 0.06), color: 0xffffff },
  ]);

  const trimParts: ColoredPart[] = [
    { geo: new THREE.BoxGeometry(1.56, 0.48, 4.60), color: 0x15181e, matrix: makeTransform(0, 0.50, 0) },
    // Matte commercial bumpers
    { geo: new THREE.BoxGeometry(2.08, 0.28, 0.22), color: 0x1f242c, matrix: makeTransform(0, 0.40, -2.56) },
    { geo: new THREE.BoxGeometry(2.08, 0.28, 0.22), color: 0x1f242c, matrix: makeTransform(0, 0.40, 2.56) },
    // Wide commercial grille
    { geo: new THREE.BoxGeometry(1.24, 0.34, 0.09), color: 0x14171d, matrix: makeTransform(0, 0.74, -2.59) },
    { geo: new THREE.BoxGeometry(1.12, 0.04, 0.10), color: 0x64748b, matrix: makeTransform(0, 0.80, -2.60) },
    { geo: new THREE.BoxGeometry(1.12, 0.04, 0.10), color: 0x64748b, matrix: makeTransform(0, 0.68, -2.60) },
    // Sloped front windshield (25° commercial rake)
    {
      geo: new THREE.BoxGeometry(1.80, 0.05, 1.06),
      color: 0x1a2636,
      matrix: makeTransform(0, 1.62, -1.86, -1.02, 0, 0),
    },
    // Front cab side windows only (solid commercial cargo rear flanks)
    { geo: new THREE.BoxGeometry(2.10, 0.66, 0.95), color: 0x1b2738, matrix: makeTransform(0, 1.56, -1.24) },
    // Rear cargo door center vertical seam + side rub strip
    { geo: new THREE.BoxGeometry(0.05, 1.54, 0.05), color: 0x334155, matrix: makeTransform(0, 1.32, 2.60) },
    { geo: new THREE.BoxGeometry(2.10, 0.09, 3.60), color: 0x262f3c, matrix: makeTransform(0, 0.62, 0.35) },
    // Roof utility rack crossbars
    { geo: new THREE.BoxGeometry(1.64, 0.06, 0.08), color: 0x475569, matrix: makeTransform(0, 2.22, -0.6) },
    { geo: new THREE.BoxGeometry(1.64, 0.06, 0.08), color: 0x475569, matrix: makeTransform(0, 2.22, 0.65) },
    { geo: new THREE.BoxGeometry(1.64, 0.06, 0.08), color: 0x475569, matrix: makeTransform(0, 2.22, 1.9) },
    // Tall commercial side mirrors
    { geo: new THREE.BoxGeometry(0.24, 0.28, 0.14), color: 0x1f2937, matrix: makeTransform(-1.12, 1.44, -1.64) },
    { geo: new THREE.BoxGeometry(0.24, 0.28, 0.14), color: 0x1f2937, matrix: makeTransform(1.12, 1.44, -1.64) },
  ];

  const headlightGeo = mergeColoredParts([
    { geo: new THREE.BoxGeometry(0.32, 0.20, 0.07), color: 0xffffff, matrix: makeTransform(-0.78, 0.78, -2.59) },
    { geo: new THREE.BoxGeometry(0.32, 0.20, 0.07), color: 0xffffff, matrix: makeTransform(0.78, 0.78, -2.59) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.20, 0.54, 0.07);
  brakeGeoL.translate(-0.88, 1.06, 2.61);
  const brakeGeoR = new THREE.BoxGeometry(0.20, 0.54, 0.07);
  brakeGeoR.translate(0.88, 1.06, 2.61);
  const brakeGeoC = new THREE.BoxGeometry(0.44, 0.07, 0.05);
  brakeGeoC.translate(0, 2.08, 2.60);

  return {
    bodyGeo,
    trimGeo: mergeColoredParts(trimParts),
    headlightGeo,
    brakeGeoL,
    brakeGeoR,
    brakeGeoC,
    wheelRadius,
    axlePositions: [
      [-0.91, wheelRadius, frontAxleZ],
      [0.91, wheelRadius, frontAxleZ],
      [-0.91, wheelRadius, rearAxleZ],
      [0.91, wheelRadius, rearAxleZ],
    ],
    halfW,
    halfL,
  };
}

function buildStmBusGeos(): ArchetypeGeos {
  const halfW = 1.32;
  const halfL = 5.65;
  const wheelRadius = 0.48;
  const frontAxleZ = -3.35;
  const rearAxleZ = 3.35;
  const archR = wheelRadius + 0.09;

  // Sculpted STM Nova Bus LFS pearl-white shell with smooth rounded aerodynamic front roof cap!
  // Recessed slightly at the front windshield bay (-5.42) so the driver alcove & glowing amber
  // LED destination sign sit cleanly behind the wrap-around clearcoat panoramic glass!
  const shellShape = new THREE.Shape();
  traceSillWithWheelArches(shellShape, -5.54, 5.54, 0.34, frontAxleZ, rearAxleZ, archR, wheelRadius);
  shellShape.lineTo(5.54, 3.00);
  shellShape.quadraticCurveTo(5.52, 3.16, 5.30, 3.16);
  shellShape.lineTo(-4.95, 3.16);
  // Smooth rounded aerodynamic Nova Bus LFS front roof cap curving down above windshield
  shellShape.quadraticCurveTo(-5.38, 3.16, -5.50, 2.90);
  shellShape.lineTo(-5.42, 2.76);
  shellShape.lineTo(-5.42, 1.15);
  shellShape.lineTo(-5.54, 1.06);
  shellShape.lineTo(-5.54, 0.34);
  shellShape.closePath();

  const bodyParts: ColoredPart[] = [
    // Crisp pearl-white Nova Bus transit shell
    { geo: extrudeSideProfile(shellShape, 2.50, 0.055), color: 0xf6f8fb },
    // Deep turquoise-blue rounded aerodynamic upper header accent stripe wrapping front cap
    { geo: new THREE.BoxGeometry(2.44, 0.16, 0.42), color: 0x009ee0, matrix: makeTransform(0, 3.08, -5.18, 0.28, 0, 0) },
    // Navy wraparound lower bumper valance cap
    { geo: new THREE.BoxGeometry(2.52, 0.26, 0.22), color: 0x004b87, matrix: makeTransform(0, 0.62, -5.52) },
    { geo: new THREE.BoxGeometry(2.52, 0.28, 0.22), color: 0x004b87, matrix: makeTransform(0, 0.64, 5.52) },
    // Subtle STM rear turquoise & navy livery header band
    { geo: new THREE.BoxGeometry(2.50, 0.42, 0.14), color: 0x009ee0, matrix: makeTransform(0, 2.52, 5.51) },
    { geo: new THREE.BoxGeometry(2.50, 0.10, 0.14), color: 0x8cc63f, matrix: makeTransform(0, 2.26, 5.51) },
    // Sculpted multi-tier rooftop HVAC / hybrid battery pod with aerodynamic front & rear fairings!
    { geo: new THREE.BoxGeometry(1.98, 0.22, 6.20), color: 0xe6edf4, matrix: makeTransform(0, 3.27, 0.45) },
    { geo: new THREE.BoxGeometry(1.70, 0.10, 4.60), color: 0xd7e0ea, matrix: makeTransform(0, 3.40, 0.62) },
    {
      geo: new THREE.BoxGeometry(1.96, 0.19, 0.86),
      color: 0xdce5ef,
      matrix: makeTransform(0, 3.21, -2.98, -0.24, 0, 0),
    },
    {
      geo: new THREE.BoxGeometry(1.96, 0.19, 0.80),
      color: 0xdce5ef,
      matrix: makeTransform(0, 3.21, 3.92, 0.24, 0, 0),
    },
    // Rear aerodynamic engine roof cowl
    { geo: new THREE.BoxGeometry(2.16, 0.18, 1.15), color: 0x009ee0, matrix: makeTransform(0, 3.20, 4.86) },
    // Interior subtle driver seat headrest & passenger blue seat-backs visible through front glass!
    { geo: new THREE.BoxGeometry(0.42, 0.56, 0.16), color: 0x0066a6, matrix: makeTransform(-0.68, 1.48, -4.55) },
    ...[-0.78, -0.34, 0.34, 0.78].map((sx) => ({
      geo: new THREE.BoxGeometry(0.36, 0.42, 0.10),
      color: 0x0077b6,
      matrix: makeTransform(sx, 1.44, -3.20),
    })),
  ];

  // Recessed dark wheel-well arch liners wrapping all 4 heavy bus tires!
  const wheelArchParts: ColoredPart[] = [];
  for (const [ax, ay, az] of [
    [-1.12, wheelRadius, frontAxleZ],
    [1.12, wheelRadius, frontAxleZ],
    [-1.12, wheelRadius, rearAxleZ],
    [1.12, wheelRadius, rearAxleZ],
  ] as const) {
    const sign = ax >= 0 ? 1 : -1;
    const archShell = new THREE.CylinderGeometry(archR, archR, 0.46, 18, 1, true, 0, Math.PI);
    archShell.rotateZ(Math.PI / 2);
    wheelArchParts.push({
      geo: archShell,
      color: 0x0d1016,
      matrix: makeTransform(ax - sign * 0.10, ay, az),
    });
  }

  const trimParts: ColoredPart[] = [
    // Deep recessed dark wheel-well underbody
    { geo: new THREE.BoxGeometry(1.82, 0.68, 10.55), color: 0x101319, matrix: makeTransform(0, 0.64, 0) },
    ...wheelArchParts,
    // Dark recessed front cabin alcove (dashboard + steering wheel + driver silhouette!)
    { geo: new THREE.BoxGeometry(2.38, 1.66, 0.24), color: 0x0b1119, matrix: makeTransform(0, 1.98, -5.42) },
    { geo: new THREE.BoxGeometry(2.26, 0.42, 0.28), color: 0x1e293b, matrix: makeTransform(0, 1.24, -5.46) },
    // Steering wheel ring
    { geo: new THREE.TorusGeometry(0.16, 0.022, 6, 14), color: 0x3b495e, matrix: makeTransform(-0.68, 1.50, -5.51, -0.68, 0, 0) },
    // Subtle driver torso & head silhouette seated on left (-X)
    { geo: new THREE.BoxGeometry(0.42, 0.56, 0.16), color: 0x253347, matrix: makeTransform(-0.68, 1.52, -5.48) },
    { geo: new THREE.SphereGeometry(0.145, 10, 8), color: 0x475569, matrix: makeTransform(-0.68, 1.92, -5.48) },
    // Faint blue passenger seat-backs visible inside front windshield alcove
    ...[-0.12, 0.34, 0.78].map((sx) => ({
      geo: new THREE.BoxGeometry(0.32, 0.36, 0.08),
      color: 0x0a4d7a,
      matrix: makeTransform(sx, 1.56, -5.45),
    })),
    // Twin dark recessed HVAC roof cooling fan grilles
    { geo: new THREE.BoxGeometry(1.36, 0.04, 0.90), color: 0x1e2530, matrix: makeTransform(0, 3.46, -0.65) },
    { geo: new THREE.BoxGeometry(1.36, 0.04, 0.90), color: 0x1e2530, matrix: makeTransform(0, 3.46, 1.65) },
    // Twin black windshield wipers angled cleanly across lower front glass!
    { geo: new THREE.BoxGeometry(0.032, 0.88, 0.03), color: 0x0b0e14, matrix: makeTransform(-0.62, 1.52, -5.66, 0.04, 0, -0.58) },
    { geo: new THREE.BoxGeometry(0.032, 0.88, 0.03), color: 0x0b0e14, matrix: makeTransform(0.32, 1.52, -5.66, 0.04, 0, -0.58) },
    // Twin dark bi-fold passenger doors on CURB (+X) side
    { geo: new THREE.BoxGeometry(0.06, 2.18, 1.12), color: 0x141d2b, matrix: makeTransform(1.255, 1.46, -4.45) },
    { geo: new THREE.BoxGeometry(0.06, 2.18, 1.18), color: 0x141d2b, matrix: makeTransform(1.255, 1.46, 0.35) },
    // Heavy black rubber transit bumpers front & rear
    { geo: new THREE.BoxGeometry(2.56, 0.28, 0.22), color: 0x14181e, matrix: makeTransform(0, 0.42, -5.60) },
    { geo: new THREE.BoxGeometry(2.56, 0.30, 0.22), color: 0x14181e, matrix: makeTransform(0, 0.44, 5.58) },
    // Authentic Montreal STM FRONT-BUMPER FOLDED BICYCLE RACK (Sportworks 2-bike steel rack!)
    { geo: new THREE.BoxGeometry(1.78, 0.055, 0.14), color: 0x1f252e, matrix: makeTransform(0, 0.48, -5.78) },
    { geo: new THREE.BoxGeometry(0.06, 0.56, 0.06), color: 0x262f3c, matrix: makeTransform(-0.84, 0.72, -5.78) },
    { geo: new THREE.BoxGeometry(0.06, 0.56, 0.06), color: 0x262f3c, matrix: makeTransform(0.84, 0.72, -5.78) },
    { geo: new THREE.BoxGeometry(1.74, 0.05, 0.05), color: 0x262f3c, matrix: makeTransform(0, 0.98, -5.78) },
    { geo: new THREE.BoxGeometry(0.46, 0.04, 0.05), color: 0x334155, matrix: makeTransform(-0.42, 0.74, -5.78) },
    { geo: new THREE.BoxGeometry(0.46, 0.04, 0.05), color: 0x334155, matrix: makeTransform(0.42, 0.74, -5.78) },
    { geo: new THREE.BoxGeometry(0.06, 0.08, 0.20), color: 0x11151b, matrix: makeTransform(-0.56, 0.46, -5.70) },
    { geo: new THREE.BoxGeometry(0.06, 0.08, 0.20), color: 0x11151b, matrix: makeTransform(0.56, 0.46, -5.70) },
    // Rear engine cooling louvers
    { geo: new THREE.BoxGeometry(1.78, 1.06, 0.07), color: 0x1a222e, matrix: makeTransform(0, 1.38, 5.58) },
    // Forward curb & driver transit mirrors on sculpted arms
    { geo: new THREE.BoxGeometry(0.18, 0.44, 0.14), color: 0x14181e, matrix: makeTransform(-1.38, 2.04, -5.42) },
    { geo: new THREE.BoxGeometry(0.05, 0.05, 0.28), color: 0x1f252e, matrix: makeTransform(-1.30, 2.18, -5.32) },
    { geo: new THREE.BoxGeometry(0.18, 0.44, 0.14), color: 0x14181e, matrix: makeTransform(1.38, 2.04, -5.66) },
    { geo: new THREE.BoxGeometry(0.05, 0.05, 0.34), color: 0x1f252e, matrix: makeTransform(1.30, 2.18, -5.52) },
    // Amber front roofline + SIDE clearance marker lights!
    ...[-1.12, -0.58, 0, 0.58, 1.12].map((mx) => ({
      geo: new THREE.BoxGeometry(0.12, 0.06, 0.06),
      color: 0xf59e0b,
      matrix: makeTransform(mx, 3.04, -5.46),
    })),
    ...[-1, 1].flatMap((sgn) =>
      [-4.9, -2.0, 0.4, 2.8, 5.0].map((mz) => ({
        geo: new THREE.BoxGeometry(0.04, 0.065, 0.13),
        color: mz > 4.2 ? 0xdc2626 : 0xf59e0b,
        matrix: makeTransform(sgn * 1.275, 0.58, mz),
      })),
    ),
    // Recessed dark rear taillight bezels
    { geo: new THREE.BoxGeometry(0.28, 0.72, 0.06), color: 0x11151b, matrix: makeTransform(-1.08, 1.18, 5.58) },
    { geo: new THREE.BoxGeometry(0.28, 0.72, 0.06), color: 0x11151b, matrix: makeTransform(1.08, 1.18, 5.58) },
  ];

  const headlightGeo = mergeColoredParts([
    // Crisp glowing LED headlights + lower round fog lamps
    { geo: new THREE.BoxGeometry(0.36, 0.14, 0.07), color: 0xffffff, matrix: makeTransform(-0.92, 0.78, -5.60) },
    { geo: new THREE.BoxGeometry(0.36, 0.14, 0.07), color: 0xffffff, matrix: makeTransform(0.92, 0.78, -5.60) },
    { geo: new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10), color: 0xfff8dc, matrix: makeTransform(-0.92, 0.56, -5.62, Math.PI / 2, 0, 0) },
    { geo: new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10), color: 0xfff8dc, matrix: makeTransform(0.92, 0.56, -5.62, Math.PI / 2, 0, 0) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.20, 0.62, 0.08);
  brakeGeoL.translate(-1.08, 1.18, 5.61);
  const brakeGeoR = new THREE.BoxGeometry(0.20, 0.62, 0.08);
  brakeGeoR.translate(1.08, 1.18, 5.61);
  const brakeGeoC = new THREE.BoxGeometry(1.18, 0.095, 0.07);
  brakeGeoC.translate(0, 2.86, 5.59);

  return {
    bodyGeo: mergeColoredParts(bodyParts),
    trimGeo: mergeColoredParts(trimParts),
    headlightGeo,
    brakeGeoL,
    brakeGeoR,
    brakeGeoC,
    wheelRadius,
    axlePositions: [
      [-1.12, wheelRadius, frontAxleZ],
      [1.12, wheelRadius, frontAxleZ],
      [-1.12, wheelRadius, rearAxleZ],
      [1.12, wheelRadius, rearAxleZ],
    ],
    halfW,
    halfL,
  };
}

function buildSnowplowGeos(): ArchetypeGeos {
  const halfW = 1.38;
  const halfL = 3.85;
  const wheelRadius = 0.46;
  const frontAxleZ = -1.65;
  const rearAxleZ = 1.65;

  // Municipal orange cab + galvanized steel salt hopper + angled 24° yellow front plow blade!
  const bodyParts: ColoredPart[] = [
    // Municipal safety-orange heavy truck cab + nose hood
    { geo: new THREE.BoxGeometry(2.28, 1.68, 1.95), color: 0xea580c, matrix: makeTransform(0, 1.92, -1.25) },
    { geo: new THREE.BoxGeometry(1.96, 0.96, 1.12), color: 0xea580c, matrix: makeTransform(0, 1.44, -2.56) },
    // Orange front wheel fenders
    { geo: new THREE.BoxGeometry(2.38, 0.24, 1.30), color: 0xd94808, matrix: makeTransform(0, 1.06, -1.78) },
    // Galvanized steel V-hopper salt/grit spreader body in rear
    { geo: new THREE.BoxGeometry(2.34, 1.38, 3.35), color: 0x94a3b8, matrix: makeTransform(0, 1.72, 1.48) },
    // Salt hopper flared upper lip + white winter salt mound peeking out!
    { geo: new THREE.BoxGeometry(2.44, 0.16, 3.45), color: 0x64748b, matrix: makeTransform(0, 2.44, 1.48) },
    { geo: new THREE.BoxGeometry(1.95, 0.26, 2.95), color: 0xe2e8f0, matrix: makeTransform(0, 2.54, 1.48) },
    // Orange municipal rear stripe on hopper
    { geo: new THREE.BoxGeometry(2.38, 0.22, 3.38), color: 0xea580c, matrix: makeTransform(0, 1.18, 1.48) },
    // Angled 24° yellow steel moldboard front plow blade (deflects snow toward curb +X!)
    {
      geo: new THREE.BoxGeometry(2.96, 0.92, 0.16),
      color: 0xfacc15,
      matrix: makeTransform(0.06, 0.58, -3.58, 0.18, -0.42, 0),
    },
    // Upper curved yellow plow snow deflector hood
    {
      geo: new THREE.BoxGeometry(2.96, 0.28, 0.28),
      color: 0xeab308,
      matrix: makeTransform(0.06, 1.06, -3.50, -0.45, -0.42, 0),
    },
    // Bright orange blade-edge sight marker wands
    {
      geo: new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6),
      color: 0xf97316,
      matrix: makeTransform(-1.26, 1.32, -4.16),
    },
    {
      geo: new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6),
      color: 0xf97316,
      matrix: makeTransform(1.38, 1.32, -3.00),
    },
  ];

  const trimParts: ColoredPart[] = [
    // Heavy black truck chassis frame rails
    { geo: new THREE.BoxGeometry(1.60, 0.42, 5.95), color: 0x181c22, matrix: makeTransform(0, 0.80, 0.05) },
    // Heavy hydraulic A-frame plow push arms connecting front bumper to blade
    {
      geo: new THREE.BoxGeometry(0.18, 0.22, 1.15),
      color: 0x1f242c,
      matrix: makeTransform(-0.55, 0.56, -3.15, 0, -0.25, 0),
    },
    {
      geo: new THREE.BoxGeometry(0.18, 0.22, 1.15),
      color: 0x1f242c,
      matrix: makeTransform(0.55, 0.56, -3.15, 0, 0.25, 0),
    },
    // Black rubber bottom scraper edge along plow blade
    {
      geo: new THREE.BoxGeometry(2.98, 0.16, 0.14),
      color: 0x18181b,
      matrix: makeTransform(0.06, 0.14, -3.65, 0.08, -0.42, 0),
    },
    // Heavy front grille & dark bumper
    { geo: new THREE.BoxGeometry(1.46, 0.62, 0.09), color: 0x181c22, matrix: makeTransform(0, 1.44, -3.13) },
    { geo: new THREE.BoxGeometry(2.32, 0.28, 0.24), color: 0x1f242c, matrix: makeTransform(0, 0.96, -3.12) },
    // Cab front windshield + side windows
    {
      geo: new THREE.BoxGeometry(2.06, 0.72, 0.08),
      color: 0x1a2636,
      matrix: makeTransform(0, 2.24, -2.24, 0.14, 0, 0),
    },
    { geo: new THREE.BoxGeometry(2.32, 0.68, 1.38), color: 0x1a2636, matrix: makeTransform(0, 2.24, -1.25) },
    // Vertical chrome exhaust stack behind cab + rear salt spreader chute
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 2.10, 8), color: 0x94a3b8, matrix: makeTransform(-1.18, 2.05, -0.22) },
    { geo: new THREE.BoxGeometry(0.72, 0.68, 0.42), color: 0x334155, matrix: makeTransform(0, 0.74, 3.24) },
    // Heavy commercial side mirrors + roof beacon mounting bar
    { geo: new THREE.BoxGeometry(0.24, 0.44, 0.14), color: 0x181c22, matrix: makeTransform(-1.26, 2.12, -1.90) },
    { geo: new THREE.BoxGeometry(0.24, 0.44, 0.14), color: 0x181c22, matrix: makeTransform(1.26, 2.12, -1.90) },
    { geo: new THREE.BoxGeometry(1.45, 0.08, 0.26), color: 0x1f242c, matrix: makeTransform(0, 2.79, -1.35) },
  ];

  const headlightGeo = mergeColoredParts([
    // Elevated winter plow headlamps (high above blade so plow doesn't block beams!)
    { geo: new THREE.BoxGeometry(0.32, 0.18, 0.08), color: 0xffffff, matrix: makeTransform(-0.84, 1.62, -3.14) },
    { geo: new THREE.BoxGeometry(0.32, 0.18, 0.08), color: 0xffffff, matrix: makeTransform(0.84, 1.62, -3.14) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.26, 0.26, 0.08);
  brakeGeoL.translate(-0.96, 1.04, 3.20);
  const brakeGeoR = new THREE.BoxGeometry(0.26, 0.26, 0.08);
  brakeGeoR.translate(0.96, 1.04, 3.20);

  return {
    bodyGeo: mergeColoredParts(bodyParts),
    trimGeo: mergeColoredParts(trimParts),
    headlightGeo,
    brakeGeoL,
    brakeGeoR,
    wheelRadius,
    axlePositions: [
      [-1.08, wheelRadius, frontAxleZ],
      [1.08, wheelRadius, frontAxleZ],
      [-1.08, wheelRadius, rearAxleZ],
      [1.08, wheelRadius, rearAxleZ],
    ],
    halfW,
    halfL,
  };
}

/**
 * Shared-geometry sculpted 3D Montreal vehicle factory with 4 spinning wheels + silver hubcaps,
 * glowing crimson brake lights, STM LED route banners, BONJOUR taxi lanterns, and winter snowplows.
 */
export class VehicleModelLibrary {
  private readonly sedanGeos: ArchetypeGeos;
  private readonly suvGeos: ArchetypeGeos;
  private readonly vanGeos: ArchetypeGeos;
  private readonly busGeos: ArchetypeGeos;
  private readonly plowGeos: ArchetypeGeos;
  private readonly realCars: RealCarModelDef[];

  private readonly carWheelGeo: THREE.BufferGeometry;
  private readonly suvVanWheelGeo: THREE.BufferGeometry;
  private readonly busWheelGeo: THREE.BufferGeometry;
  private readonly plowWheelGeo: THREE.BufferGeometry;

  private readonly busFrontSignGeo: THREE.PlaneGeometry;
  private readonly busSideSignGeo: THREE.PlaneGeometry;
  private readonly busSideLiveryGeo: THREE.PlaneGeometry;
  private readonly busSideWindowGeo: THREE.PlaneGeometry;
  private readonly busFrontGlassGeo: THREE.PlaneGeometry;
  private readonly taxiBaseGeo: THREE.BoxGeometry;
  private readonly taxiDomeGeo: THREE.BoxGeometry;
  private readonly plowBeaconGeo: THREE.CylinderGeometry;
  private readonly busHazardGeo: THREE.BufferGeometry;
  private readonly plateGeo: THREE.PlaneGeometry;
  private readonly spvmDecalGeo: THREE.PlaneGeometry;
  private readonly spvmLightbarBaseGeo: THREE.BoxGeometry;
  private readonly spvmStrobeGeo: THREE.BoxGeometry;
  private readonly spvmPushBarGeo: THREE.BoxGeometry;
  private readonly shadowPlaneGeo: THREE.PlaneGeometry;

  private readonly vertexColorBodyMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly wheelMat: THREE.MeshStandardMaterial;
  private readonly headlightMat: THREE.MeshBasicMaterial;
  private readonly brakeIdleMat: THREE.MeshBasicMaterial;
  private readonly brakeActiveMat: THREE.MeshBasicMaterial;
  private readonly beaconOffMat: THREE.MeshBasicMaterial;
  private readonly beaconOnMat: THREE.MeshBasicMaterial;
  private readonly hazardOnMat: THREE.MeshBasicMaterial;
  private readonly spvmBodyMat: THREE.MeshPhysicalMaterial;
  private readonly spvmDecalMat: THREE.MeshBasicMaterial;
  private readonly spvmPushBarMat: THREE.MeshStandardMaterial;
  private readonly plateMat: THREE.MeshBasicMaterial;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly taxiBaseMat: THREE.MeshStandardMaterial;
  private readonly taxiSideMat: THREE.MeshBasicMaterial;
  private readonly taxiDomeMat: THREE.MeshBasicMaterial;
  private readonly taxiDomeMats: THREE.Material[];

  private readonly carMats: THREE.MeshPhysicalMaterial[];
  private readonly taxiMats: THREE.MeshPhysicalMaterial[];
  private readonly vanMats: THREE.MeshStandardMaterial[];
  private readonly stmSignMats: THREE.MeshBasicMaterial[];
  private readonly stmLiveryLeftMat: THREE.MeshStandardMaterial;
  private readonly stmLiveryRightMat: THREE.MeshStandardMaterial;
  private readonly stmSideWindowMat: THREE.MeshPhysicalMaterial;
  private readonly stmFrontGlassMat: THREE.MeshPhysicalMaterial;
  private readonly textures: THREE.Texture[] = [];
  private readonly pendingBakedUpgrades = new Map<BakedCarId, Array<(data: BakedCarData) => void>>();
  private disposed = false;

  constructor() {
    this.sedanGeos = buildSedanGeos();
    this.suvGeos = buildSuvGeos();
    this.vanGeos = buildVanGeos();
    this.busGeos = buildStmBusGeos();
    this.plowGeos = buildSnowplowGeos();
    this.realCars = buildRealCarModels();

    this.carWheelGeo = buildWheelGeometry(0.33, 0.22);
    this.suvVanWheelGeo = buildWheelGeometry(0.36, 0.24);
    this.busWheelGeo = buildBusWheelGeometry(0.48, 0.30);
    this.plowWheelGeo = buildWheelGeometry(0.46, 0.32);

    this.busFrontSignGeo = new THREE.PlaneGeometry(1.92, 0.28);
    this.busSideSignGeo = new THREE.PlaneGeometry(1.06, 0.22);
    // Split middle side livery band cleanly between wheel arches (avoids covering circular cutouts!)
    this.busSideLiveryGeo = new THREE.PlaneGeometry(5.52, 0.92);
    this.busSideWindowGeo = new THREE.PlaneGeometry(9.64, 1.08);
    this.busFrontGlassGeo = new THREE.PlaneGeometry(2.38, 1.66);
    this.taxiBaseGeo = new THREE.BoxGeometry(0.58, 0.055, 0.22);
    this.taxiDomeGeo = new THREE.BoxGeometry(0.52, 0.18, 0.20);
    this.plowBeaconGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.20, 12);
    this.busHazardGeo = mergeColoredParts([
      { geo: new THREE.BoxGeometry(0.18, 0.13, 0.07), color: 0xffffff, matrix: makeTransform(-1.14, 0.78, -5.61) },
      { geo: new THREE.BoxGeometry(0.18, 0.13, 0.07), color: 0xffffff, matrix: makeTransform(1.14, 0.78, -5.61) },
      { geo: new THREE.BoxGeometry(0.18, 0.14, 0.08), color: 0xffffff, matrix: makeTransform(-1.08, 0.76, 5.61) },
      { geo: new THREE.BoxGeometry(0.18, 0.14, 0.08), color: 0xffffff, matrix: makeTransform(1.08, 0.76, 5.61) },
    ]);
    this.plateGeo = new THREE.PlaneGeometry(0.38, 0.19);
    this.spvmDecalGeo = new THREE.PlaneGeometry(1.55, 0.56);
    this.spvmLightbarBaseGeo = new THREE.BoxGeometry(1.18, 0.08, 0.28);
    this.spvmStrobeGeo = new THREE.BoxGeometry(0.46, 0.11, 0.22);
    this.spvmPushBarGeo = new THREE.BoxGeometry(1.08, 0.52, 0.14);
    this.shadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowPlaneGeo.rotateX(-Math.PI / 2);

    this.vertexColorBodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.18,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.38,
    });
    this.wheelMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.25,
    });
    this.headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    this.brakeIdleMat = new THREE.MeshBasicMaterial({ color: 0x7a1218 });
    this.brakeActiveMat = new THREE.MeshBasicMaterial({ color: 0xff1624 });
    this.beaconOffMat = new THREE.MeshBasicMaterial({ color: 0x6b3d08 });
    this.beaconOnMat = new THREE.MeshBasicMaterial({ color: 0xffc312 });
    this.hazardOnMat = new THREE.MeshBasicMaterial({ color: 0xffb703 });
    this.taxiBaseMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.65 });
    this.taxiSideMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });

    const taxiTex = createBonjourTaxiTexture();
    if (taxiTex) this.textures.push(taxiTex);
    this.taxiDomeMat = taxiTex
      ? new THREE.MeshBasicMaterial({ color: 0xffffff, map: taxiTex })
      : new THREE.MeshBasicMaterial({ color: 0xfef08a });
    this.taxiDomeMats = [
      this.taxiSideMat,
      this.taxiSideMat,
      this.taxiSideMat,
      this.taxiSideMat,
      this.taxiDomeMat,
      this.taxiDomeMat,
    ];

    const qcPlateTex = createQuebecPlateTexture();
    if (qcPlateTex) this.textures.push(qcPlateTex);
    this.plateMat = qcPlateTex
      ? new THREE.MeshBasicMaterial({ map: qcPlateTex })
      : new THREE.MeshBasicMaterial({ color: 0xf4f6f9 });

    const spvmTex = createSpvmDecalTexture();
    if (spvmTex) this.textures.push(spvmTex);
    this.spvmDecalMat = spvmTex
      ? new THREE.MeshBasicMaterial({ map: spvmTex })
      : new THREE.MeshBasicMaterial({ color: 0x122954 });

    const shadowTex = createVehicleShadowTexture();
    if (shadowTex) this.textures.push(shadowTex);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: shadowTex ? 0.85 : 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    this.spvmBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f6f8,
      roughness: 0.22,
      metalness: 0.18,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.25,
    });
    this.spvmPushBarMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.55,
      metalness: 0.7,
    });

    this.carMats = CAR_PAINTS.map(
      (c) =>
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.24,
          metalness: 0.34,
          clearcoat: 0.75,
          clearcoatRoughness: 0.16,
          envMapIntensity: 1.2,
        }),
    );
    this.taxiMats = TAXI_PAINTS.map(
      (c) =>
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.24,
          metalness: 0.32,
          clearcoat: 0.7,
          clearcoatRoughness: 0.18,
          envMapIntensity: 1.15,
        }),
    );
    this.vanMats = VAN_PAINTS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.42, metalness: 0.15 }),
    );

    this.stmSignMats = STM_ROUTES.map((route) => {
      const tex = createStmRouteTexture(route);
      if (tex) this.textures.push(tex);
      return tex
        ? new THREE.MeshBasicMaterial({ color: 0xffffff, map: tex })
        : new THREE.MeshBasicMaterial({ color: 0xffb923 });
    });

    const stmLivL = createStmSideLiveryTexture(false);
    if (stmLivL) this.textures.push(stmLivL);
    const stmLivR = createStmSideLiveryTexture(true);
    if (stmLivR) this.textures.push(stmLivR);
    const stmWinTex = createStmSideWindowTexture();
    if (stmWinTex) this.textures.push(stmWinTex);

    this.stmLiveryLeftMat = new THREE.MeshStandardMaterial({
      color: stmLivL ? 0xffffff : 0x009ee0,
      ...(stmLivL ? { map: stmLivL } : {}),
      roughness: 0.30,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.stmLiveryRightMat = new THREE.MeshStandardMaterial({
      color: stmLivR ? 0xffffff : 0x009ee0,
      ...(stmLivR ? { map: stmLivR } : {}),
      roughness: 0.30,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.stmSideWindowMat = new THREE.MeshPhysicalMaterial({
      color: stmWinTex ? 0xffffff : 0x101d2b,
      ...(stmWinTex ? { map: stmWinTex } : {}),
      roughness: 0.08,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.8,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.stmFrontGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x102030,
      roughness: 0.06,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      transparent: true,
      opacity: 0.56,
      envMapIntensity: 2.0,
      depthWrite: false,
    });

    this.preloadBakedCars();
  }

  /**
   * Kick off non-blocking browser preload of MIT-licensed baked high-poly cars from `boris-bikes`.
   * Safely no-ops under Node/Vitest where `window` / `DecompressionStream` are unavailable.
   */
  private preloadBakedCars(): void {
    if (!canLoadBakedCars()) return;
    for (const id of PRELOAD_BAKED_IDS) {
      void loadBakedCar(id).then((data) => {
        if (!data || this.disposed) {
          this.pendingBakedUpgrades.delete(id);
          return;
        }
        const callbacks = this.pendingBakedUpgrades.get(id);
        this.pendingBakedUpgrades.delete(id);
        if (!callbacks) return;
        for (let i = 0; i < callbacks.length; i++) {
          callbacks[i](data);
        }
      });
    }
  }

  /**
   * Adjust emissive/basic brightness slightly for night or snow visibility (zero allocations).
   */
  setEnvLighting(isNight: boolean, isSnowing: boolean): void {
    const boost = isNight || isSnowing;
    this.headlightMat.color.setHex(boost ? 0xfffff0 : 0xfff3cf);
    this.brakeIdleMat.color.setHex(isNight ? 0xaa171f : 0x741218);
    if (this.taxiDomeMat.map) {
      this.taxiDomeMat.color.setHex(boost ? 0xffffff : 0xf2eedc);
    }
    this.taxiSideMat.color.setHex(boost ? 0xfff7d1 : 0xf2e4b0);
    setBakedCarLighting(isNight, isSnowing);
  }

  /**
   * Instantiate a sculpted Montreal vehicle sharing cached geometries, materials & textures.
   */
  createVehicle(kind: VehicleKind, variant = 0): VehicleInstance {
    const vIdx = Math.abs(Math.floor(variant));
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';

    let geos: ArchetypeGeos;
    let bodyMat: THREE.Material;
    let wheelGeo: THREE.BufferGeometry;
    let realCarDef: RealCarModelDef | null = null;
    let modelName: string | undefined;

    switch (kind) {
      case 'bus':
        geos = this.busGeos;
        bodyMat = this.vertexColorBodyMat;
        wheelGeo = this.busWheelGeo;
        modelName = 'STM Nova Bus LFS';
        break;
      case 'snowplow':
        geos = this.plowGeos;
        bodyMat = this.vertexColorBodyMat;
        wheelGeo = this.plowWheelGeo;
        modelName = 'Montreal Snowplow';
        break;
      case 'van':
        geos = this.vanGeos;
        bodyMat = this.vanMats[vIdx % this.vanMats.length];
        wheelGeo = this.suvVanWheelGeo;
        modelName = 'Delivery Van';
        break;
      case 'taxi':
        geos = this.sedanGeos;
        bodyMat = this.taxiMats[vIdx % this.taxiMats.length];
        wheelGeo = this.carWheelGeo;
        modelName = 'Bonjour Taxi';
        break;
      case 'police':
        geos = this.suvGeos;
        bodyMat = this.spvmBodyMat;
        wheelGeo = this.suvVanWheelGeo;
        modelName = 'SPVM Police Interceptor';
        break;
      case 'car':
      default: {
        realCarDef = this.realCars[vIdx % this.realCars.length];
        geos = realCarDef;
        bodyMat = realCarDef.paintMats[Math.floor(vIdx / this.realCars.length) % realCarDef.paintMats.length];
        wheelGeo =
          realCarDef.id === 'mercedesg63' || realCarDef.id === 'toyotarav4'
            ? this.suvVanWheelGeo
            : this.carWheelGeo;
        modelName = realCarDef.displayName;
        break;
      }
    }

    const fallbackGroup = new THREE.Group();
    fallbackGroup.name = 'fallback-body';
    group.add(fallbackGroup);

    const bodyMesh = new THREE.Mesh(geos.bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fallbackGroup.add(bodyMesh);

    // Soft grounded contact shadow underneath every vehicle (flush just above Y_OFF_ROAD asphalt)
    const cShadow = new THREE.Mesh(this.shadowPlaneGeo, this.shadowMat);
    cShadow.scale.set(geos.halfW * 2.45, 1, geos.halfL * 2.35);
    cShadow.position.y = 0.005;
    group.add(cShadow);

    // Rear Québec license plate ("⚜ Québec · Je me souviens") on passenger & service vehicles
    let plateMesh: THREE.Mesh | null = null;
    if (kind !== 'bus' && kind !== 'snowplow') {
      plateMesh = new THREE.Mesh(this.plateGeo, this.plateMat);
      plateMesh.position.set(
        0,
        realCarDef ? realCarDef.plateY : 0.56,
        realCarDef?.plateZ ?? geos.halfL + 0.015,
      );
      group.add(plateMesh);
    }

    // Distinct real-car flush front grille/emblem (only when not built as 3D sculpted grille) & rear Make/Model trunk badge!
    if (realCarDef) {
      if (!realCarDef.useEmbeddedGrilleAndBadge) {
        const frontGrille = new THREE.Mesh(realCarDef.frontGrilleGeo, realCarDef.frontGrilleMat);
        frontGrille.position.set(0, realCarDef.grilleY, realCarDef.grilleZ ?? -geos.halfL - 0.01);
        frontGrille.rotation.y = Math.PI;
        fallbackGroup.add(frontGrille);
      }
      const rearBadge = new THREE.Mesh(realCarDef.rearBadgeGeo, realCarDef.rearBadgeMat);
      rearBadge.position.set(0, realCarDef.badgeY, realCarDef.badgeZ ?? geos.halfL + 0.01);
      fallbackGroup.add(rearBadge);
    }

    const trimMesh = new THREE.Mesh(geos.trimGeo, this.trimMat);
    fallbackGroup.add(trimMesh);

    const headMesh = new THREE.Mesh(geos.headlightGeo, this.headlightMat);
    fallbackGroup.add(headMesh);

    // Dual-width sculpted automotive extras (reflective tinted glass, chrome, matte flares, crests!)
    realCarDef?.addExtras?.(fallbackGroup, realCarDef);

    // 4 real spinning rubber wheels + silver hubcaps (scaled cleanly in Y/Z for exact tire contact!)
    const baseWheelR =
      wheelGeo === this.busWheelGeo
        ? 0.48
        : wheelGeo === this.plowWheelGeo
          ? 0.46
          : wheelGeo === this.suvVanWheelGeo
            ? 0.36
            : 0.33;
    const wheelScaleR = realCarDef ? geos.wheelRadius / baseWheelR : 1;
    const wheels: THREE.Mesh[] = [];
    for (let i = 0; i < geos.axlePositions.length; i++) {
      const [wx, wy, wz] = geos.axlePositions[i];
      const wheel = new THREE.Mesh(wheelGeo, this.wheelMat);
      wheel.position.set(wx, wy, wz);
      if (wheelScaleR !== 1) {
        wheel.scale.set(1, wheelScaleR, wheelScaleR);
      }
      fallbackGroup.add(wheel);
      wheels.push(wheel);
    }

    // Separate brake-light meshes that flare bright glowing crimson when braking
    const brakeLights: THREE.Mesh[] = [];
    const blL = new THREE.Mesh(geos.brakeGeoL, this.brakeIdleMat);
    const blR = new THREE.Mesh(geos.brakeGeoR, this.brakeIdleMat);
    fallbackGroup.add(blL, blR);
    brakeLights.push(blL, blR);
    if (geos.brakeGeoC) {
      const blC = new THREE.Mesh(geos.brakeGeoC, this.brakeIdleMat);
      fallbackGroup.add(blC);
      brakeLights.push(blC);
    }

    // Archetype-specific iconic Montreal features
    let beacon: THREE.Mesh | null = null;
    let hazardMesh: THREE.Mesh | null = null;
    let taxiBaseMesh: THREE.Mesh | null = null;
    let taxiDomeMesh: THREE.Mesh | null = null;
    let policeRedMat: THREE.MeshBasicMaterial | null = null;
    let policeBlueMat: THREE.MeshBasicMaterial | null = null;

    if (kind === 'bus') {
      const signMat = this.stmSignMats[vIdx % this.stmSignMats.length];

      // Authentic Montreal STM white/turquoise/navy chevron side livery panels (between wheel arches)
      const livL = new THREE.Mesh(this.busSideLiveryGeo, this.stmLiveryLeftMat);
      livL.position.set(-1.262, 0.90, 0);
      livL.rotation.y = -Math.PI / 2;
      const livR = new THREE.Mesh(this.busSideLiveryGeo, this.stmLiveryRightMat);
      livR.position.set(1.262, 0.90, 0);
      livR.rotation.y = Math.PI / 2;
      group.add(livL, livR);

      // Large dark-tinted panoramic side windows with subtle blue passenger seat-backs visible inside
      const winL = new THREE.Mesh(this.busSideWindowGeo, this.stmSideWindowMat);
      winL.position.set(-1.262, 2.02, -0.02);
      winL.rotation.y = -Math.PI / 2;
      const winR = new THREE.Mesh(this.busSideWindowGeo, this.stmSideWindowMat);
      winR.position.set(1.262, 2.02, -0.02);
      winR.rotation.y = Math.PI / 2;
      group.add(winL, winR);

      // Crisp backlit amber LED destination sign recessed cleanly behind the upper front glass
      const frontSign = new THREE.Mesh(this.busFrontSignGeo, signMat);
      frontSign.position.set(0, 2.60, -5.565);
      frontSign.rotation.y = Math.PI;
      group.add(frontSign);

      // Semi-transparent clearcoat wraparound panoramic windshield in front of driver & route sign
      const frontGlass = new THREE.Mesh(this.busFrontGlassGeo, this.stmFrontGlassMat);
      frontGlass.position.set(0, 1.98, -5.625);
      frontGlass.rotation.y = Math.PI;
      frontGlass.rotation.x = -0.04;
      group.add(frontGlass);

      // Curb-side (+X) LED route display facing sidewalk
      const sideSign = new THREE.Mesh(this.busSideSignGeo, signMat);
      sideSign.position.set(1.275, 2.48, -2.35);
      sideSign.rotation.y = Math.PI / 2;
      group.add(sideSign);

      // Amber 4-corner hazard flashers (toggled while dwelling at STM bus stops; 0 DC when off)
      hazardMesh = new THREE.Mesh(this.busHazardGeo, this.hazardOnMat);
      hazardMesh.visible = false;
      group.add(hazardMesh);
    } else if (kind === 'taxi') {
      taxiBaseMesh = new THREE.Mesh(this.taxiBaseGeo, this.taxiBaseMat);
      taxiBaseMesh.position.set(0, 1.49, 0.06);
      taxiDomeMesh = new THREE.Mesh(this.taxiDomeGeo, this.taxiDomeMats);
      taxiDomeMesh.position.set(0, 1.60, 0.06);
      group.add(taxiBaseMesh, taxiDomeMesh);
    } else if (kind === 'snowplow') {
      beacon = new THREE.Mesh(this.plowBeaconGeo, this.beaconOnMat);
      beacon.position.set(0, 2.93, -1.35);
      group.add(beacon);
    } else if (kind === 'police') {
      // Iconic SPVM Montreal police SUV livery: navy/gold side panels, push bar & red/blue strobe bar
      const decalL = new THREE.Mesh(this.spvmDecalGeo, this.spvmDecalMat);
      decalL.position.set(-geos.halfW - 0.005, 0.78, 0.0);
      decalL.rotation.y = -Math.PI / 2;
      const decalR = new THREE.Mesh(this.spvmDecalGeo, this.spvmDecalMat);
      decalR.position.set(geos.halfW + 0.005, 0.78, 0.0);
      decalR.rotation.y = Math.PI / 2;
      const pushBar = new THREE.Mesh(this.spvmPushBarGeo, this.spvmPushBarMat);
      pushBar.position.set(0, 0.56, -geos.halfL - 0.07);

      const barBase = new THREE.Mesh(this.spvmLightbarBaseGeo, this.spvmPushBarMat);
      barBase.position.set(0, 1.79, -0.05);
      policeRedMat = new THREE.MeshBasicMaterial({ color: 0xff1f2d });
      policeBlueMat = new THREE.MeshBasicMaterial({ color: 0x1e6bff });
      const strobeRed = new THREE.Mesh(this.spvmStrobeGeo, policeRedMat);
      strobeRed.position.set(-0.31, 1.84, -0.05);
      const strobeBlue = new THREE.Mesh(this.spvmStrobeGeo, policeBlueMat);
      strobeBlue.position.set(0.31, 1.84, -0.05);
      group.add(decalL, decalR, pushBar, barBase, strobeRed, strobeBlue);
    }

    let brakingState = false;
    let beaconLitState = true;
    let hazardLitState = false;
    const wheelRadius = geos.wheelRadius;
    let bakedVisual: BakedVehicleVisual | null = null;

    const applyBakedUpgrade = (baked: BakedCarData): void => {
      if (this.disposed || bakedVisual) return;
      const paintHex =
        bodyMat instanceof THREE.MeshStandardMaterial ? bodyMat.color.getHex() : 0xeef2f6;
      const visual = buildBakedVehicleVisual(baked, paintHex);
      bakedVisual = visual;

      group.remove(fallbackGroup);
      group.add(visual.root);

      cShadow.scale.set(visual.halfW * 2.45, 1, visual.halfL * 2.35);

      if (plateMesh) {
        if (visual.rearPlate) {
          const [py, pz, , , px, ptilt] = visual.rearPlate;
          plateMesh.position.set(px, py, pz + 0.014);
          plateMesh.rotation.set(ptilt, 0, 0);
        } else {
          plateMesh.position.set(0, 0.68, visual.halfL + 0.015);
          plateMesh.rotation.set(0, 0, 0);
        }
      }

      if (taxiBaseMesh && taxiDomeMesh) {
        const roofY = visual.bodyMaxY;
        taxiBaseMesh.position.set(0, roofY + 0.015, 0.02);
        taxiDomeMesh.position.set(0, roofY + 0.125, 0.02);
      }

      if (visual.brakeGroup) {
        visual.brakeGroup.visible = brakingState;
      }
    };

    const bakedId = resolveBakedCarId(kind, vIdx);
    if (bakedId && canLoadBakedCars()) {
      const cached = getCachedBakedCar(bakedId);
      if (cached) {
        applyBakedUpgrade(cached);
      } else {
        let list = this.pendingBakedUpgrades.get(bakedId);
        if (!list) {
          list = [];
          this.pendingBakedUpgrades.set(bakedId, list);
        }
        list.push(applyBakedUpgrade);
      }
    }

    return {
      group,
      kind,
      variant: vIdx,
      modelName,
      halfW: geos.halfW,
      halfL: geos.halfL,
      wheelRadius,
      wheels,
      brakeLights,
      beacon,
      setBraking: (braking: boolean) => {
        if (braking === brakingState) return;
        brakingState = braking;
        if (bakedVisual?.brakeGroup) {
          bakedVisual.brakeGroup.visible = braking;
          return;
        }
        const mat = braking ? this.brakeActiveMat : this.brakeIdleMat;
        for (let i = 0; i < brakeLights.length; i++) {
          brakeLights[i].material = mat;
        }
      },
      setBeaconLit: (lit: boolean) => {
        if (!beacon || lit === beaconLitState) return;
        beaconLitState = lit;
        beacon.material = lit ? this.beaconOnMat : this.beaconOffMat;
      },
      setHazardLit: (lit: boolean) => {
        if (!hazardMesh || lit === hazardLitState) return;
        hazardLitState = lit;
        hazardMesh.visible = lit;
      },
      setPolicePhase:
        policeRedMat && policeBlueMat
          ? (phase: number) => {
              const p = phase % 1;
              const redOn = p < 0.25 || (p >= 0.35 && p < 0.48);
              const blueOn = (p >= 0.5 && p < 0.75) || (p >= 0.85 && p < 0.98);
              policeRedMat!.color.setHex(redOn ? 0xff1e2d : 0x450b10);
              policeBlueMat!.color.setHex(blueOn ? 0x1a75ff : 0x0b1f48);
            }
          : undefined,
      spinWheels: (distanceM: number) => {
        if (distanceM === 0) return;
        if (bakedVisual) {
          const deltaAngle = distanceM / bakedVisual.wheelRadius;
          if (bakedVisual.frontWheel) bakedVisual.frontWheel.rotation.x -= deltaAngle;
          if (bakedVisual.backWheel) bakedVisual.backWheel.rotation.x -= deltaAngle;
          return;
        }
        const deltaAngle = distanceM / wheelRadius;
        for (let i = 0; i < wheels.length; i++) {
          wheels[i].rotation.x -= deltaAngle;
        }
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    this.pendingBakedUpgrades.clear();
    disposeBakedCarCaches();
    const archetypes = [
      this.sedanGeos,
      this.suvGeos,
      this.vanGeos,
      this.busGeos,
      this.plowGeos,
    ];
    for (const a of archetypes) {
      a.bodyGeo.dispose();
      a.trimGeo.dispose();
      a.headlightGeo.dispose();
      a.brakeGeoL.dispose();
      a.brakeGeoR.dispose();
      a.brakeGeoC?.dispose();
    }

    this.carWheelGeo.dispose();
    this.suvVanWheelGeo.dispose();
    this.busWheelGeo.dispose();
    this.plowWheelGeo.dispose();

    this.busFrontSignGeo.dispose();
    this.busSideSignGeo.dispose();
    this.busSideLiveryGeo.dispose();
    this.busSideWindowGeo.dispose();
    this.busFrontGlassGeo.dispose();
    this.taxiBaseGeo.dispose();
    this.taxiDomeGeo.dispose();
    this.plowBeaconGeo.dispose();
    this.busHazardGeo.dispose();
    this.plateGeo.dispose();
    this.spvmDecalGeo.dispose();
    this.spvmLightbarBaseGeo.dispose();
    this.spvmStrobeGeo.dispose();
    this.spvmPushBarGeo.dispose();
    this.shadowPlaneGeo.dispose();

    this.vertexColorBodyMat.dispose();
    this.trimMat.dispose();
    this.wheelMat.dispose();
    this.headlightMat.dispose();
    this.brakeIdleMat.dispose();
    this.brakeActiveMat.dispose();
    this.beaconOffMat.dispose();
    this.beaconOnMat.dispose();
    this.hazardOnMat.dispose();
    this.spvmBodyMat.dispose();
    this.spvmDecalMat.dispose();
    this.spvmPushBarMat.dispose();
    this.plateMat.dispose();
    this.shadowMat.dispose();
    this.taxiBaseMat.dispose();
    this.taxiSideMat.dispose();
    this.taxiDomeMat.dispose();

    for (const m of this.carMats) m.dispose();
    for (const m of this.taxiMats) m.dispose();
    for (const m of this.vanMats) m.dispose();
    for (const m of this.stmSignMats) m.dispose();
    this.stmLiveryLeftMat.dispose();
    this.stmLiveryRightMat.dispose();
    this.stmSideWindowMat.dispose();
    this.stmFrontGlassMat.dispose();
    for (const rc of this.realCars) {
      rc.bodyGeo.dispose();
      rc.trimGeo.dispose();
      rc.headlightGeo.dispose();
      rc.brakeGeoL.dispose();
      rc.brakeGeoR.dispose();
      rc.brakeGeoC?.dispose();
      rc.frontGrilleGeo.dispose();
      rc.rearBadgeGeo.dispose();
      rc.frontGrilleMat.dispose();
      rc.rearBadgeMat.dispose();
      for (const pm of rc.paintMats) pm.dispose();
      for (const eg of rc.extraGeos) eg.dispose();
      for (const em of rc.extraMats) em.dispose();
      for (const t of rc.textures) t.dispose();
    }
    for (const t of this.textures) t.dispose();
  }
}
