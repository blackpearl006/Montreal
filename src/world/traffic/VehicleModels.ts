import * as THREE from 'three';
import type { VehicleCollider } from '../collision';
import {
  applySharedVehicleLampShader,
  buildBakedVehicleVisual,
  canLoadBakedCars,
  disposeBakedCarCaches,
  getCachedBakedCar,
  loadBakedCar,
  setBakedCarLighting,
  type BakedCarData,
  type BakedCarId,
  type BakedVehicleVisual,
} from './BakedCarLoader';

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
  'car_grand',    // 0: Full-size luxury SUV
  'car_saloon',   // 1: Executive sedan
  'car_small',    // 2: Compact city hatch
  'car_suv',      // 3: Crossover SUV
  'car_electric', // 4: Modern EV fastback
  'car_hatch',    // 5: 5-door hatchback
] as const;

const PRELOAD_BAKED_IDS: readonly BakedCarId[] = [
  'car_grand',
  'car_saloon',
  'car_small',
  'car_suv',
  'car_electric',
  'car_hatch',
  'white_van',
] as const;

function resolveBakedCarId(kind: VehicleKind, variantIdx: number): BakedCarId | null {
  switch (kind) {
    case 'car':
      return CAR_VARIANT_TO_BAKED_ID[variantIdx % CAR_VARIANT_TO_BAKED_ID.length];
    case 'taxi':
      // Authentic Montréal modern sedan / EV taxis with illuminated BONJOUR rooftop dome
      return variantIdx % 2 === 0 ? 'car_saloon' : 'car_electric';
    case 'van':
      return 'white_van';
    case 'police':
      // Authentic SPVM Montreal Police Interceptor SUV
      return 'car_suv';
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

interface SplitWheelGeometry {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
}

/**
 * Build a split spinning rubber tyre + machined 5-spoke metallic alloy rim geometry pair.
 * Centered at `(0, 0, 0)`, axle along X so `wheel.rotation.x` spins smoothly!
 */
function buildWheelGeometry(radius: number, tireWidth: number): SplitWheelGeometry {
  const tireParts: ColoredPart[] = [];
  const rimParts: ColoredPart[] = [];

  // Black vulcanized rubber tire tread & sidewall with sculpted shoulder bevels
  const tireGeo = new THREE.CylinderGeometry(radius, radius, tireWidth, 20);
  tireGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: tireGeo, color: 0x1c1f25 });

  // Slightly proud outer rubber sidewall shoulder ring
  const sidewallGeo = new THREE.CylinderGeometry(radius * 0.87, radius * 0.87, tireWidth + 0.012, 18);
  sidewallGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: sidewallGeo, color: 0x252931 });

  // Recessed inner tyre bead shadow ring
  const rimRecessGeo = new THREE.CylinderGeometry(radius * 0.67, radius * 0.67, tireWidth + 0.016, 16);
  rimRecessGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: rimRecessGeo, color: 0x15181e });

  // Outer machined silver alloy rim lip
  const alloyRimGeo = new THREE.CylinderGeometry(radius * 0.63, radius * 0.63, tireWidth + 0.024, 18);
  alloyRimGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: alloyRimGeo, color: 0xdbe3ec });

  // Dark gunmetal inner brake-rotor backing so 5 diamond-cut spokes pop sharply when spinning!
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.51, radius * 0.51, tireWidth + 0.028, 14);
  rotorGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: rotorGeo, color: 0x2c3442 });

  // 5 radial diamond-cut alloy spokes across both sides
  const spokeLen = radius * 0.98;
  const spokeThick = Math.max(0.032, radius * 0.115);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI;
    const spokeGeo = new THREE.BoxGeometry(tireWidth + 0.036, spokeLen, spokeThick);
    rimParts.push({
      geo: spokeGeo,
      color: 0xeaf0f6,
      matrix: makeTransform(0, 0, 0, angle, 0, 0),
    });
  }

  // Center lug cap
  const centerCapGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, tireWidth + 0.044, 10);
  centerCapGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: centerCapGeo, color: 0x475569 });

  return {
    tireGeo: mergeColoredParts(tireParts),
    rimGeo: mergeColoredParts(rimParts),
  };
}

/**
 * Build a heavy-duty split transit bus wheel geometry pair (vulcanized ribbed tyre + 10-lug brushed steel rim).
 */
function buildBusWheelGeometry(radius: number, tireWidth: number): SplitWheelGeometry {
  const tireParts: ColoredPart[] = [];
  const rimParts: ColoredPart[] = [];

  // Heavy rubber tire casing
  const tireGeo = new THREE.CylinderGeometry(radius, radius, tireWidth, 24);
  tireGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: tireGeo, color: 0x1a1e24 });

  // Sculpted rubber sidewall bead rings
  const beadGeo = new THREE.CylinderGeometry(radius * 0.87, radius * 0.87, tireWidth + 0.016, 22);
  beadGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: beadGeo, color: 0x242933 });

  // Inner dark tire-to-rim seat ring
  const seatGeo = new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, tireWidth + 0.020, 20);
  seatGeo.rotateZ(Math.PI / 2);
  tireParts.push({ geo: seatGeo, color: 0x13161b });

  // Deep-dish heavy commercial brushed steel / aluminum rim
  const rimGeo = new THREE.CylinderGeometry(radius * 0.59, radius * 0.59, tireWidth + 0.026, 20);
  rimGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: rimGeo, color: 0xd5dde7 });

  // Inner dark recessed wheel dish
  const dishGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, tireWidth + 0.032, 18);
  dishGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: dishGeo, color: 0x3a4454 });

  // Raised center axle hub barrel
  const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, tireWidth + 0.068, 14);
  hubGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: hubGeo, color: 0x9aa8ba });

  // Hub end cap
  const capGeo = new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, tireWidth + 0.082, 10);
  capGeo.rotateZ(Math.PI / 2);
  rimParts.push({ geo: capGeo, color: 0x252e3d });

  // 10-bolt heavy commercial lug ring (both sides!) + ventilation slots
  const boltR = radius * 0.36;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const by = Math.sin(a) * boltR;
    const bz = Math.cos(a) * boltR;
    const boltGeo = new THREE.CylinderGeometry(0.019, 0.019, tireWidth + 0.056, 6);
    boltGeo.rotateZ(Math.PI / 2);
    rimParts.push({
      geo: boltGeo,
      color: 0xeef3f8,
      matrix: makeTransform(0, by, bz),
    });
  }

  return {
    tireGeo: mergeColoredParts(tireParts),
    rimGeo: mergeColoredParts(rimParts),
  };
}

/**
 * Create authentic Montreal STM Nova Bus LFS side body livery texture:
 * crisp white body with turquoise-blue & navy chevron swoosh, hybrid green badge, STM wordmark.
 */
function createStmSideLiveryTexture(mirrorRight: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(2, 2);
  if (mirrorRight) {
    // Flip horizontally so chevrons always sweep cleanly forward-to-back on both sides
    ctx.translate(1024, 0);
    ctx.scale(-1, 1);
  }

  // Crisp pearl-white Nova Bus lower body with subtle vertical shading
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#f4f7fb');
  bg.addColorStop(0.78, '#e8eef5');
  bg.addColorStop(1, '#d2dce7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  // Subtle horizontal & vertical Nova Bus LFS body panel seams
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.26)';
  ctx.lineWidth = 1.5;
  for (const sx of [160, 320, 480, 640, 800, 910]) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 256);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.18)';
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(1024, 74);
  ctx.stroke();

  // Signature deep STM navy chevron band along lower skirt
  ctx.fillStyle = '#004680';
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

  // Subtle dark lower rubber rub rail + reflective side markers + slight urban road-spray grounding
  ctx.fillStyle = '#181e27';
  ctx.fillRect(0, 224, 1024, 16);
  ctx.fillStyle = '#f59e0b';
  for (const rx of [92, 502, 912]) {
    ctx.fillRect(rx, 228, 22, 7);
  }
  const grimeGrad = ctx.createLinearGradient(0, 186, 0, 256);
  grimeGrad.addColorStop(0, 'rgba(24, 22, 20, 0.0)');
  grimeGrad.addColorStop(1, 'rgba(24, 22, 20, 0.28)');
  ctx.fillStyle = grimeGrad;
  ctx.fillRect(0, 186, 1024, 70);

  // Un-flip text so STM lettering always reads left-to-right!
  ctx.restore();
  ctx.save();
  ctx.scale(2, 2);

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
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create crisp 2048x384 dark-tinted panoramic STM side window strip texture showing subtle blue
 * passenger seat-backs, yellow grab stanchions, overhead cabin strip, black mullions, and sky sheen.
 */
function createStmSideWindowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 384;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(2, 2);

  // Deep tinted automotive transit glass base
  const g = ctx.createLinearGradient(0, 0, 0, 192);
  g.addColorStop(0, '#070f1a');
  g.addColorStop(0.42, '#0f1f30');
  g.addColorStop(1, '#09131f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 192);

  // Subtle warm interior ceiling light strip visible behind upper glass
  const ceilGlow = ctx.createLinearGradient(0, 14, 0, 56);
  ceilGlow.addColorStop(0, 'rgba(255, 224, 170, 0.24)');
  ceilGlow.addColorStop(1, 'rgba(255, 224, 170, 0.0)');
  ctx.fillStyle = ceilGlow;
  ctx.fillRect(0, 14, 1024, 42);

  // Subtle rows of iconic Montreal STM blue upholstered passenger seat-backs inside!
  for (let sx = 44; sx < 970; sx += 78) {
    ctx.fillStyle = 'rgba(0, 126, 194, 0.34)';
    ctx.fillRect(sx, 112, 36, 64);
    ctx.fillStyle = 'rgba(0, 166, 230, 0.24)';
    ctx.fillRect(sx + 2, 106, 32, 10);
    // Faint chrome/yellow vertical grab pole
    if ((sx / 78) % 2 < 1) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
      ctx.fillRect(sx - 10, 16, 3.5, 170);
    }
  }

  // Diagonal glossy glass sky reflection sweep
  const sheen = ctx.createLinearGradient(120, 0, 560, 192);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.45, 'rgba(205,230,255,0.13)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  sheen.addColorStop(0.66, 'rgba(205,230,255,0.06)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 1024, 192);

  // Crisp upper/lower black gasket frame & vertical Nova Bus LFS window mullions
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.fillRect(0, 178, 1024, 14);
  for (const mx of [0, 164, 336, 512, 688, 860, 1010]) {
    ctx.fillRect(mx, 0, 16, 192);
  }

  // Upper horizontal hopper-vent line
  ctx.fillStyle = 'rgba(10, 16, 26, 0.78)';
  ctx.fillRect(0, 44, 1024, 5);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create warm interior cabin emissive mask for STM bus side windows (glows gently at blue hour/night).
 */
function createStmWindowEmissiveTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 96);

  // Warm transit cabin fluorescent glow inside window bays
  const g = ctx.createLinearGradient(0, 8, 0, 88);
  g.addColorStop(0, '#ffe3b0');
  g.addColorStop(0.32, '#d8a86a');
  g.addColorStop(0.75, '#6e5234');
  g.addColorStop(1, '#261d14');
  ctx.fillStyle = g;
  ctx.fillRect(8, 8, 496, 80);

  // Darken seat-back silhouettes so interior depth reads cleanly at night
  ctx.fillStyle = 'rgba(10, 18, 28, 0.78)';
  for (let sx = 22; sx < 485; sx += 39) {
    ctx.fillRect(sx, 54, 19, 34);
  }

  // Opaque black window mullions & frame gaskets (never glow!)
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 88, 512, 8);
  for (const mx of [0, 82, 168, 256, 344, 430, 504]) {
    ctx.fillRect(mx, 0, 9, 96);
  }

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
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(2, 2);

  // Matte black LED bezel
  ctx.fillStyle = '#070a0f';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1b2430';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 253, 61);

  // Subtle LED matrix grid sheen
  ctx.fillStyle = 'rgba(255, 174, 26, 0.08)';
  for (let y = 8; y < 56; y += 5) {
    ctx.fillRect(8, y, 240, 1.5);
  }

  // Glowing amber-gold LED route number + street name
  ctx.font = '800 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff8c00';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffc130';
  ctx.fillText(routeLabel, 128, 34);
  ctx.shadowBlur = 0;
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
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
 * Sculpted rounded-rectangle automotive ground contact shadow + 4 darker tire contact AO patches
 * (eliminates floating look under chassis sills, bumpers, and all 4 tyres on Y_OFF_ROAD asphalt).
 */
function createVehicleShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  // Normalized chassis rounded-rect half extents inside [0..1] plane (matches ~2.52*halfW x ~2.26*halfL)
  const hx = 0.36;
  const hy = 0.40;
  const cornerR = 0.08;

  for (let py = 0; py < size; py++) {
    const ny = (py + 0.5) / size - 0.5;
    for (let px = 0; px < size; px++) {
      const nx = (px + 0.5) / size - 0.5;

      // Signed distance to rounded rectangle footprint
      const qx = Math.abs(nx) - (hx - cornerR);
      const qy = Math.abs(ny) - (hy - cornerR);
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const sdf = outside + inside - cornerR;

      // Smooth soft penumbra outside the body footprint, rich dark core underneath chassis
      const bodyAo =
        sdf <= 0
          ? 0.84 - 0.14 * Math.min(1, (-sdf) / 0.12) * -1 // deepest near center (0.86..0.90)
          : 0.84 * Math.exp(-Math.pow(sdf / 0.072, 1.75));
      const bodyAlpha = sdf <= 0 ? 0.82 + 0.08 * Math.min(1, -sdf / 0.14) : bodyAo;

      // 4 localized darker wheel-contact shadow patches right under front & rear axles
      let wheelAlpha = 0;
      for (const sx of [-0.33, 0.33]) {
        for (const sy of [-0.27, 0.27]) {
          const dx = (nx - sx) / 0.075;
          const dy = (ny - sy) / 0.095;
          const d2 = dx * dx + dy * dy;
          if (d2 < 3.5) {
            wheelAlpha = Math.max(wheelAlpha, 0.94 * Math.exp(-d2 * 1.45));
          }
        }
      }

      // Smooth edge fade to exact 0 at texture boundary (prevents quad-edge seams)
      const edgeX = Math.max(0, 1 - Math.abs(nx) / 0.49);
      const edgeY = Math.max(0, 1 - Math.abs(ny) / 0.49);
      const edgeFade = Math.min(1, Math.min(edgeX, edgeY) * 8);

      const alpha = Math.max(0, Math.min(0.95, Math.max(bodyAlpha, wheelAlpha) * edgeFade));
      const idx = (py * size + px) * 4;
      data[idx] = 6;
      data[idx + 1] = 8;
      data[idx + 2] = 13;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Additive radial crimson brake-light glow sprite texture (only visible while braking!).
 */
function createBrakeGlowHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 75, 55, 0.94)');
  g.addColorStop(0.3, 'rgba(255, 22, 26, 0.58)');
  g.addColorStop(0.65, 'rgba(215, 10, 16, 0.16)');
  g.addColorStop(1.0, 'rgba(180, 0, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pure white radial glow sprite texture (tinted cleanly via material emissive/color for bus headlights).
 */
function createWhiteRadialGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 252, 244, 0.65)');
  g.addColorStop(0.62, 'rgba(255, 248, 232, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 240, 210, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Shared night/snow state cached for zero-allocation vehicle lighting updates. */
const vehicleLightState = {
  isNight: false,
  isSnowing: false,
};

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
    // Crisp pearl-white Nova Bus transit shell (subtle off-white so highlights catch clearcoat!)
    { geo: extrudeSideProfile(shellShape, 2.50, 0.055), color: 0xeaf0f6 },
    // Deep turquoise-blue rounded aerodynamic upper header accent stripe wrapping front cap
    { geo: new THREE.BoxGeometry(2.44, 0.16, 0.42), color: 0x009ee0, matrix: makeTransform(0, 3.08, -5.18, 0.28, 0, 0) },
    // Navy wraparound lower bumper valance cap
    { geo: new THREE.BoxGeometry(2.52, 0.26, 0.22), color: 0x004680, matrix: makeTransform(0, 0.62, -5.52) },
    { geo: new THREE.BoxGeometry(2.52, 0.28, 0.22), color: 0x004680, matrix: makeTransform(0, 0.64, 5.52) },
    // Subtle STM rear turquoise & navy livery header band
    { geo: new THREE.BoxGeometry(2.50, 0.42, 0.14), color: 0x009ee0, matrix: makeTransform(0, 2.52, 5.51) },
    { geo: new THREE.BoxGeometry(2.50, 0.10, 0.14), color: 0x8cc63f, matrix: makeTransform(0, 2.26, 5.51) },
    // Sculpted multi-tier rooftop HVAC / hybrid battery pod with aerodynamic front & rear fairings!
    { geo: new THREE.BoxGeometry(1.98, 0.22, 6.20), color: 0xdfe7f0, matrix: makeTransform(0, 3.27, 0.45) },
    { geo: new THREE.BoxGeometry(1.70, 0.10, 4.60), color: 0xd0dae5, matrix: makeTransform(0, 3.40, 0.62) },
    {
      geo: new THREE.BoxGeometry(1.96, 0.19, 0.86),
      color: 0xd4dfe9,
      matrix: makeTransform(0, 3.21, -2.98, -0.24, 0, 0),
    },
    {
      geo: new THREE.BoxGeometry(1.96, 0.19, 0.80),
      color: 0xd4dfe9,
      matrix: makeTransform(0, 3.21, 3.92, 0.24, 0, 0),
    },
    // Rear aerodynamic engine roof cowl
    { geo: new THREE.BoxGeometry(2.16, 0.18, 1.15), color: 0x009ee0, matrix: makeTransform(0, 3.20, 4.86) },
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
    // Dark recessed front cabin alcove (dashboard + steering wheel + soft dark driver silhouette)
    { geo: new THREE.BoxGeometry(2.40, 1.70, 0.24), color: 0x090e15, matrix: makeTransform(0, 1.98, -5.42) },
    { geo: new THREE.BoxGeometry(2.26, 0.38, 0.26), color: 0x161f2d, matrix: makeTransform(0, 1.24, -5.45) },
    // Sleek black wraparound Nova Bus LFS front windshield A-pillars, header & sill gasket mask!
    { geo: new THREE.BoxGeometry(0.11, 1.76, 0.16), color: 0x0c1017, matrix: makeTransform(-1.22, 1.98, -5.56) },
    { geo: new THREE.BoxGeometry(0.11, 1.76, 0.16), color: 0x0c1017, matrix: makeTransform(1.22, 1.98, -5.56) },
    { geo: new THREE.BoxGeometry(2.50, 0.12, 0.16), color: 0x0c1017, matrix: makeTransform(0, 2.84, -5.56) },
    { geo: new THREE.BoxGeometry(2.50, 0.10, 0.16), color: 0x0c1017, matrix: makeTransform(0, 1.12, -5.58) },
    // Recessed smoked headlight housings & front lower grille slats between headlamps
    { geo: new THREE.BoxGeometry(0.46, 0.20, 0.08), color: 0x0d1219, matrix: makeTransform(-0.92, 0.78, -5.58) },
    { geo: new THREE.BoxGeometry(0.46, 0.20, 0.08), color: 0x0d1219, matrix: makeTransform(0.92, 0.78, -5.58) },
    { geo: new THREE.BoxGeometry(1.16, 0.16, 0.06), color: 0x111720, matrix: makeTransform(0, 0.78, -5.58) },
    { geo: new THREE.BoxGeometry(1.06, 0.025, 0.07), color: 0x64748b, matrix: makeTransform(0, 0.81, -5.59) },
    { geo: new THREE.BoxGeometry(1.06, 0.025, 0.07), color: 0x64748b, matrix: makeTransform(0, 0.75, -5.59) },
    // Steering wheel ring + subtle dark driver silhouette recessed behind glass
    { geo: new THREE.TorusGeometry(0.16, 0.02, 6, 14), color: 0x263142, matrix: makeTransform(-0.68, 1.48, -5.48, -0.68, 0, 0) },
    { geo: new THREE.BoxGeometry(0.38, 0.48, 0.14), color: 0x151e2c, matrix: makeTransform(-0.68, 1.48, -5.45) },
    { geo: new THREE.SphereGeometry(0.125, 10, 8), color: 0x1e293b, matrix: makeTransform(-0.68, 1.84, -5.45) },
    // Faint blue passenger seat-backs visible inside front windshield alcove
    ...[-0.12, 0.34, 0.78].map((sx) => ({
      geo: new THREE.BoxGeometry(0.30, 0.34, 0.08),
      color: 0x083b5e,
      matrix: makeTransform(sx, 1.52, -5.44),
    })),
    // Twin dark recessed HVAC roof cooling fan grilles
    { geo: new THREE.BoxGeometry(1.36, 0.04, 0.90), color: 0x1e2530, matrix: makeTransform(0, 3.46, -0.65) },
    { geo: new THREE.BoxGeometry(1.36, 0.04, 0.90), color: 0x1e2530, matrix: makeTransform(0, 3.46, 1.65) },
    // Twin black windshield wipers angled cleanly across lower front glass!
    { geo: new THREE.BoxGeometry(0.026, 0.84, 0.025), color: 0x0b0e14, matrix: makeTransform(-0.62, 1.50, -5.66, 0.04, 0, -0.58) },
    { geo: new THREE.BoxGeometry(0.026, 0.84, 0.025), color: 0x0b0e14, matrix: makeTransform(0.32, 1.50, -5.66, 0.04, 0, -0.58) },
    // Twin dark bi-fold passenger doors on CURB (+X) side with subtle frame gasket
    { geo: new THREE.BoxGeometry(0.06, 2.18, 1.12), color: 0x121b28, matrix: makeTransform(1.255, 1.46, -4.45) },
    { geo: new THREE.BoxGeometry(0.06, 2.18, 1.18), color: 0x121b28, matrix: makeTransform(1.255, 1.46, 0.35) },
    // Heavy black rubber transit bumpers front & rear
    { geo: new THREE.BoxGeometry(2.56, 0.28, 0.22), color: 0x14181e, matrix: makeTransform(0, 0.42, -5.60) },
    { geo: new THREE.BoxGeometry(2.56, 0.30, 0.22), color: 0x14181e, matrix: makeTransform(0, 0.44, 5.58) },
    // Sleek authentic Montreal STM FRONT-BUMPER FOLDED BICYCLE RACK (Sportworks 2-bike tubular steel!)
    { geo: new THREE.BoxGeometry(1.70, 0.04, 0.10), color: 0x1a2029, matrix: makeTransform(0, 0.46, -5.75) },
    { geo: new THREE.BoxGeometry(0.036, 0.48, 0.036), color: 0x202834, matrix: makeTransform(-0.80, 0.68, -5.75) },
    { geo: new THREE.BoxGeometry(0.036, 0.48, 0.036), color: 0x202834, matrix: makeTransform(0.80, 0.68, -5.75) },
    { geo: new THREE.BoxGeometry(1.66, 0.034, 0.036), color: 0x202834, matrix: makeTransform(0, 0.90, -5.75) },
    { geo: new THREE.BoxGeometry(0.44, 0.028, 0.034), color: 0x2d3847, matrix: makeTransform(-0.40, 0.69, -5.75) },
    { geo: new THREE.BoxGeometry(0.44, 0.028, 0.034), color: 0x2d3847, matrix: makeTransform(0.40, 0.69, -5.75) },
    { geo: new THREE.BoxGeometry(0.045, 0.06, 0.16), color: 0x11151b, matrix: makeTransform(-0.54, 0.45, -5.68) },
    { geo: new THREE.BoxGeometry(0.045, 0.06, 0.16), color: 0x11151b, matrix: makeTransform(0.54, 0.45, -5.68) },
    // Rear engine cooling louvers
    { geo: new THREE.BoxGeometry(1.78, 1.06, 0.07), color: 0x1a222e, matrix: makeTransform(0, 1.38, 5.58) },
    // Forward curb & driver transit mirrors on sculpted arms
    { geo: new THREE.BoxGeometry(0.18, 0.44, 0.14), color: 0x14181e, matrix: makeTransform(-1.38, 2.04, -5.42) },
    { geo: new THREE.BoxGeometry(0.045, 0.045, 0.28), color: 0x1f252e, matrix: makeTransform(-1.30, 2.18, -5.32) },
    { geo: new THREE.BoxGeometry(0.18, 0.44, 0.14), color: 0x14181e, matrix: makeTransform(1.38, 2.04, -5.66) },
    { geo: new THREE.BoxGeometry(0.045, 0.045, 0.34), color: 0x1f252e, matrix: makeTransform(1.30, 2.18, -5.52) },
    // Recessed dark rear taillight bezels
    { geo: new THREE.BoxGeometry(0.28, 0.72, 0.06), color: 0x11151b, matrix: makeTransform(-1.08, 1.18, 5.58) },
    { geo: new THREE.BoxGeometry(0.28, 0.72, 0.06), color: 0x11151b, matrix: makeTransform(1.08, 1.18, 5.58) },
  ];

  const headlightGeo = mergeColoredParts([
    // Crisp glowing LED projector headlights + slim DRL eyebrow + lower round fog lamps
    { geo: new THREE.CylinderGeometry(0.062, 0.062, 0.06, 12), color: 0xffffff, matrix: makeTransform(-1.01, 0.77, -5.61, Math.PI / 2, 0, 0) },
    { geo: new THREE.CylinderGeometry(0.052, 0.052, 0.06, 12), color: 0xfff6dc, matrix: makeTransform(-0.84, 0.77, -5.61, Math.PI / 2, 0, 0) },
    { geo: new THREE.BoxGeometry(0.38, 0.032, 0.05), color: 0xeef6ff, matrix: makeTransform(-0.92, 0.855, -5.615) },
    { geo: new THREE.CylinderGeometry(0.062, 0.062, 0.06, 12), color: 0xffffff, matrix: makeTransform(1.01, 0.77, -5.61, Math.PI / 2, 0, 0) },
    { geo: new THREE.CylinderGeometry(0.052, 0.052, 0.06, 12), color: 0xfff6dc, matrix: makeTransform(0.84, 0.77, -5.61, Math.PI / 2, 0, 0) },
    { geo: new THREE.BoxGeometry(0.38, 0.032, 0.05), color: 0xeef6ff, matrix: makeTransform(0.92, 0.855, -5.615) },
    { geo: new THREE.CylinderGeometry(0.058, 0.058, 0.06, 12), color: 0xfff4d0, matrix: makeTransform(-0.92, 0.56, -5.62, Math.PI / 2, 0, 0) },
    { geo: new THREE.CylinderGeometry(0.058, 0.058, 0.06, 12), color: 0xfff4d0, matrix: makeTransform(0.92, 0.56, -5.62, Math.PI / 2, 0, 0) },
    // Glowing amber front roofline + side clearance marker LEDs (carried with headlight emissive!)
    ...[-1.12, -0.58, 0, 0.58, 1.12].map((mx) => ({
      geo: new THREE.BoxGeometry(0.11, 0.05, 0.05),
      color: 0xffb020,
      matrix: makeTransform(mx, 3.04, -5.46),
    })),
    ...[-1, 1].flatMap((sgn) =>
      [-4.9, -2.0, 0.4, 2.8, 5.0].map((mz) => ({
        geo: new THREE.BoxGeometry(0.035, 0.055, 0.12),
        color: mz > 4.2 ? 0xff2828 : 0xffb020,
        matrix: makeTransform(sgn * 1.275, 0.58, mz),
      })),
    ),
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

  private readonly carWheelGeo: SplitWheelGeometry;
  private readonly suvVanWheelGeo: SplitWheelGeometry;
  private readonly busWheelGeo: SplitWheelGeometry;
  private readonly plowWheelGeo: SplitWheelGeometry;

  private readonly busFrontSignGeo: THREE.PlaneGeometry;
  private readonly busSideSignGeo: THREE.PlaneGeometry;
  private readonly busSideLiveryGeo: THREE.PlaneGeometry;
  private readonly busSideWindowGeo: THREE.PlaneGeometry;
  private readonly busFrontGlassGeo: THREE.PlaneGeometry;
  private readonly busBrakeHaloGeo: THREE.PlaneGeometry;
  private readonly busHeadlightCoronaGeo: THREE.PlaneGeometry;
  private readonly busHeadlightBeamGeo: THREE.PlaneGeometry;
  private readonly carBrakeHaloGeo: THREE.PlaneGeometry;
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

  private readonly vertexColorBodyMat: THREE.MeshPhysicalMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly wheelRubberMat: THREE.MeshStandardMaterial;
  private readonly wheelRimMat: THREE.MeshPhysicalMaterial;
  private readonly headlightMat: THREE.MeshStandardMaterial;
  private readonly brakeIdleMat: THREE.MeshStandardMaterial;
  private readonly brakeActiveMat: THREE.MeshStandardMaterial;
  private readonly brakeHaloMat: THREE.MeshBasicMaterial;
  private readonly busHeadlightCoronaMat: THREE.MeshBasicMaterial;
  private readonly busHeadlightBeamMat: THREE.MeshBasicMaterial;
  private readonly beaconOffMat: THREE.MeshStandardMaterial;
  private readonly beaconOnMat: THREE.MeshStandardMaterial;
  private readonly hazardOnMat: THREE.MeshStandardMaterial;
  private readonly spvmBodyMat: THREE.MeshPhysicalMaterial;
  private readonly spvmDecalMat: THREE.MeshStandardMaterial;
  private readonly spvmPushBarMat: THREE.MeshStandardMaterial;
  private readonly plateMat: THREE.MeshStandardMaterial;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly taxiBaseMat: THREE.MeshStandardMaterial;
  private readonly taxiSideMat: THREE.MeshStandardMaterial;
  private readonly taxiDomeMat: THREE.MeshStandardMaterial;
  private readonly taxiDomeMats: THREE.Material[];

  private readonly carMats: THREE.MeshPhysicalMaterial[];
  private readonly taxiMats: THREE.MeshPhysicalMaterial[];
  private readonly vanMats: THREE.MeshPhysicalMaterial[];
  private readonly stmSignMats: THREE.MeshStandardMaterial[];
  private readonly stmLiveryLeftMat: THREE.MeshPhysicalMaterial;
  private readonly stmLiveryRightMat: THREE.MeshPhysicalMaterial;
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
    this.busBrakeHaloGeo = new THREE.PlaneGeometry(0.56, 0.86);
    this.busHeadlightCoronaGeo = new THREE.PlaneGeometry(0.62, 0.40);
    this.busHeadlightBeamGeo = new THREE.PlaneGeometry(3.2, 6.8);
    this.busHeadlightBeamGeo.rotateX(-Math.PI / 2);
    this.carBrakeHaloGeo = new THREE.PlaneGeometry(0.46, 0.28);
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

    this.vertexColorBodyMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.14,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
      ior: 1.5,
      envMapIntensity: 1.55,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.28,
      envMapIntensity: 0.95,
    });
    this.wheelRubberMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.03,
      envMapIntensity: 0.55,
    });
    this.wheelRimMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.92,
      clearcoat: 0.6,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.9,
    });

    this.headlightMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.0,
      roughness: 0.08,
      metalness: 0.1,
      envMapIntensity: 1.6,
    });
    // Shares the exact single GPU pipeline `mtl-car-lamp-v1` with baked car lamps (0 extra shaders!)
    applySharedVehicleLampShader(this.headlightMat, 0.65, 3.4, true);

    this.brakeIdleMat = new THREE.MeshStandardMaterial({
      color: 0x641016,
      emissive: 0x9e121a,
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.12,
      envMapIntensity: 1.5,
    });

    this.brakeActiveMat = new THREE.MeshStandardMaterial({
      color: 0xff1e24,
      emissive: 0xff141a,
      emissiveIntensity: 1.95,
      roughness: 0.1,
      metalness: 0.05,
      envMapIntensity: 1.4,
    });

    const brakeHaloTex = createBrakeGlowHaloTexture();
    if (brakeHaloTex) this.textures.push(brakeHaloTex);
    this.brakeHaloMat = new THREE.MeshBasicMaterial({
      map: brakeHaloTex,
      color: 0xff2228,
      transparent: true,
      opacity: brakeHaloTex ? 0.66 : 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Built-in MeshBasicMaterial night headlight coronas & road wash (0 extra shader pipelines!)
    const busCoronaTex = createWhiteRadialGlowTexture();
    if (busCoronaTex) this.textures.push(busCoronaTex);
    this.busHeadlightCoronaMat = new THREE.MeshBasicMaterial({
      map: busCoronaTex,
      color: 0xfff2d2,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.busHeadlightBeamMat = new THREE.MeshBasicMaterial({
      map: busCoronaTex,
      color: 0xffe6b8,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.beaconOffMat = new THREE.MeshStandardMaterial({
      color: 0x6b3d08,
      roughness: 0.24,
      metalness: 0.1,
    });
    this.beaconOnMat = new THREE.MeshStandardMaterial({
      color: 0xffc312,
      emissive: 0xffaa00,
      emissiveIntensity: 1.65,
      roughness: 0.14,
    });

    this.hazardOnMat = new THREE.MeshStandardMaterial({
      color: 0xffb703,
      emissive: 0xff9f00,
      emissiveIntensity: 1.85,
      roughness: 0.14,
    });

    this.taxiBaseMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.62, metalness: 0.12 });
    this.taxiSideMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xffe49e,
      emissiveIntensity: 0.65,
      roughness: 0.28,
    });

    const taxiTex = createBonjourTaxiTexture();
    if (taxiTex) this.textures.push(taxiTex);
    this.taxiDomeMat = taxiTex
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: taxiTex,
          emissive: 0xfff2cc,
          emissiveMap: taxiTex,
          emissiveIntensity: 0.75,
          roughness: 0.22,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xffe680,
          emissiveIntensity: 0.75,
          roughness: 0.22,
        });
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
      ? new THREE.MeshStandardMaterial({ map: qcPlateTex, roughness: 0.34, metalness: 0.12 })
      : new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.34 });

    const spvmTex = createSpvmDecalTexture();
    if (spvmTex) this.textures.push(spvmTex);
    this.spvmDecalMat = spvmTex
      ? new THREE.MeshStandardMaterial({
          map: spvmTex,
          roughness: 0.26,
          metalness: 0.15,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      : new THREE.MeshStandardMaterial({ color: 0x122954, roughness: 0.3 });

    const shadowTex = createVehicleShadowTexture();
    if (shadowTex) this.textures.push(shadowTex);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: shadowTex ? 0.94 : 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    this.spvmBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f6f8,
      roughness: 0.18,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.55,
    });
    this.spvmPushBarMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.45,
      metalness: 0.78,
      envMapIntensity: 1.25,
    });

    this.carMats = CAR_PAINTS.map(
      (c) =>
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.2,
          metalness: 0.56,
          clearcoat: 1.0,
          clearcoatRoughness: 0.045,
          envMapIntensity: 1.7,
        }),
    );
    this.taxiMats = TAXI_PAINTS.map(
      (c) =>
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.18,
          metalness: 0.48,
          clearcoat: 1.0,
          clearcoatRoughness: 0.045,
          envMapIntensity: 1.75,
        }),
    );
    this.vanMats = VAN_PAINTS.map(
      (c) =>
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.28,
          metalness: 0.18,
          clearcoat: 0.8,
          clearcoatRoughness: 0.09,
          envMapIntensity: 1.4,
        }),
    );

    this.stmSignMats = STM_ROUTES.map((route) => {
      const tex = createStmRouteTexture(route);
      if (tex) this.textures.push(tex);
      return tex
        ? new THREE.MeshStandardMaterial({
            color: 0x141820,
            map: tex,
            emissive: 0xffffff,
            emissiveMap: tex,
            emissiveIntensity: 1.35,
            roughness: 0.35,
          })
        : new THREE.MeshStandardMaterial({
            color: 0xffb923,
            emissive: 0xffa600,
            emissiveIntensity: 1.35,
            roughness: 0.35,
          });
    });

    const stmLivL = createStmSideLiveryTexture(false);
    if (stmLivL) this.textures.push(stmLivL);
    const stmLivR = createStmSideLiveryTexture(true);
    if (stmLivR) this.textures.push(stmLivR);
    const stmWinTex = createStmSideWindowTexture();
    if (stmWinTex) this.textures.push(stmWinTex);
    const stmWinEmissiveTex = createStmWindowEmissiveTexture();
    if (stmWinEmissiveTex) this.textures.push(stmWinEmissiveTex);

    this.stmLiveryLeftMat = new THREE.MeshPhysicalMaterial({
      color: stmLivL ? 0xffffff : 0x009ee0,
      ...(stmLivL ? { map: stmLivL } : {}),
      roughness: 0.22,
      metalness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.stmLiveryRightMat = new THREE.MeshPhysicalMaterial({
      color: stmLivR ? 0xffffff : 0x009ee0,
      ...(stmLivR ? { map: stmLivR } : {}),
      roughness: 0.22,
      metalness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.stmSideWindowMat = new THREE.MeshPhysicalMaterial({
      color: stmWinTex ? 0xffffff : 0x0d1a28,
      ...(stmWinTex ? { map: stmWinTex } : {}),
      ...(stmWinEmissiveTex
        ? { emissive: 0xffdfaa, emissiveMap: stmWinEmissiveTex, emissiveIntensity: 0.14 }
        : {}),
      roughness: 0.04,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.52,
      reflectivity: 1.0,
      envMapIntensity: 2.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.stmFrontGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0c1b2b,
      roughness: 0.04,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.52,
      reflectivity: 1.0,
      transparent: true,
      opacity: 0.56,
      envMapIntensity: 2.2,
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
   * Adjust emissive brightness for night or snow visibility (zero allocations).
   * Blue hour & golden hour are also boosted continuously in-shader on headlights & brake lamps.
   */
  setEnvLighting(isNight: boolean, isSnowing: boolean): void {
    vehicleLightState.isNight = isNight;
    vehicleLightState.isSnowing = isSnowing;
    const boost = isNight || isSnowing;
    this.brakeIdleMat.emissiveIntensity = isNight ? 1.45 : isSnowing ? 0.85 : 0.25;
    this.brakeActiveMat.emissiveIntensity = isNight ? 3.6 : isSnowing ? 2.6 : 1.95;
    this.brakeHaloMat.opacity = isNight ? 0.92 : isSnowing ? 0.78 : 0.64;
    this.busHeadlightCoronaMat.opacity = isNight ? 0.90 : isSnowing ? 0.34 : 0.0;
    this.busHeadlightBeamMat.opacity = isNight ? 0.42 : isSnowing ? 0.14 : 0.0;
    this.beaconOnMat.emissiveIntensity = boost ? 3.0 : 1.65;
    this.hazardOnMat.emissiveIntensity = boost ? 3.0 : 1.85;
    this.taxiSideMat.emissiveIntensity = isNight ? 1.9 : isSnowing ? 1.2 : 0.65;
    this.taxiDomeMat.emissiveIntensity = isNight ? 2.2 : isSnowing ? 1.3 : 0.75;
    this.stmSideWindowMat.emissiveIntensity = isNight ? 1.35 : isSnowing ? 0.45 : 0.14;
    const signIntensity = isNight ? 2.4 : isSnowing ? 1.7 : 1.35;
    for (let i = 0; i < this.stmSignMats.length; i++) {
      this.stmSignMats[i].emissiveIntensity = signIntensity;
    }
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
    let wheelGeo: SplitWheelGeometry;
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
        geos = this.sedanGeos;
        bodyMat = this.carMats[vIdx % this.carMats.length];
        wheelGeo = this.carWheelGeo;
        modelName = 'Sedan';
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

    // Sculpted rounded-rect + 4-tyre contact-shadow AO blob directly on Y_OFF_ROAD asphalt
    const cShadow = new THREE.Mesh(this.shadowPlaneGeo, this.shadowMat);
    cShadow.scale.set(geos.halfW * 2.52, 1, geos.halfL * 2.26);
    cShadow.position.y = 0.01;
    cShadow.renderOrder = -1;
    group.add(cShadow);

    // Rear Québec license plate ("⚜ Québec · Je me souviens") on passenger & service vehicles
    let plateMesh: THREE.Mesh | null = null;
    if (kind !== 'bus' && kind !== 'snowplow') {
      plateMesh = new THREE.Mesh(this.plateGeo, this.plateMat);
      plateMesh.position.set(0, 0.56, geos.halfL + 0.015);
      group.add(plateMesh);
    }

    const trimMesh = new THREE.Mesh(geos.trimGeo, this.trimMat);
    fallbackGroup.add(trimMesh);

    const headMesh = new THREE.Mesh(geos.headlightGeo, this.headlightMat);
    fallbackGroup.add(headMesh);

    // 4 real spinning rubber wheels + separate gleaming alloy/steel rim child meshes
    const wheels: THREE.Mesh[] = [];
    for (let i = 0; i < geos.axlePositions.length; i++) {
      const [wx, wy, wz] = geos.axlePositions[i];
      const wheel = new THREE.Mesh(wheelGeo.tireGeo, this.wheelRubberMat);
      wheel.position.set(wx, wy, wz);
      wheel.receiveShadow = true;
      const rim = new THREE.Mesh(wheelGeo.rimGeo, this.wheelRimMat);
      rim.receiveShadow = true;
      wheel.add(rim);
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

    // Additive crimson glow halos behind brake lamps (0 DC when cruising, crisp red flare when braking!)
    const fallbackBrakeHalos = new THREE.Group();
    fallbackBrakeHalos.visible = false;
    const haloGeo = kind === 'bus' ? this.busBrakeHaloGeo : this.carBrakeHaloGeo;
    const haloY = kind === 'bus' ? 1.18 : kind === 'van' ? 1.06 : kind === 'snowplow' ? 1.04 : 0.78;
    const haloX = kind === 'bus' ? 1.08 : geos.halfW * 0.72;
    const haloZ = kind === 'bus' ? 5.67 : geos.halfL + 0.03;
    for (const side of [-1, 1] as const) {
      const halo = new THREE.Mesh(haloGeo, this.brakeHaloMat);
      halo.position.set(side * haloX, haloY, haloZ);
      halo.renderOrder = 3;
      fallbackBrakeHalos.add(halo);
    }
    fallbackGroup.add(fallbackBrakeHalos);

    // Archetype-specific iconic Montreal features
    let beacon: THREE.Mesh | null = null;
    let hazardMesh: THREE.Mesh | null = null;
    let taxiBaseMesh: THREE.Mesh | null = null;
    let taxiDomeMesh: THREE.Mesh | null = null;
    let policeDecalL: THREE.Mesh | null = null;
    let policeDecalR: THREE.Mesh | null = null;
    let policePushBar: THREE.Mesh | null = null;
    let policeBarBase: THREE.Mesh | null = null;
    let policeStrobeRed: THREE.Mesh | null = null;
    let policeStrobeBlue: THREE.Mesh | null = null;
    let policeRedMat: THREE.MeshStandardMaterial | null = null;
    let policeBlueMat: THREE.MeshStandardMaterial | null = null;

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

      // Night / blue-hour headlight coronas + warm forward road wash (0 alpha by day!)
      for (const side of [-1, 1] as const) {
        const hlCorona = new THREE.Mesh(this.busHeadlightCoronaGeo, this.busHeadlightCoronaMat);
        hlCorona.position.set(side * 0.94, 0.77, -5.66);
        hlCorona.rotation.y = Math.PI;
        hlCorona.renderOrder = 3;
        group.add(hlCorona);
      }
      const hlBeam = new THREE.Mesh(this.busHeadlightBeamGeo, this.busHeadlightBeamMat);
      hlBeam.position.set(0, 0.022, -8.8);
      hlBeam.renderOrder = 1;
      group.add(hlBeam);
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
      // Iconic SPVM Montreal police SUV livery: navy/gold side panels, push bar & red/blue LED strobe bar
      policeDecalL = new THREE.Mesh(this.spvmDecalGeo, this.spvmDecalMat);
      policeDecalL.position.set(-geos.halfW - 0.005, 0.78, 0.0);
      policeDecalL.rotation.y = -Math.PI / 2;
      policeDecalR = new THREE.Mesh(this.spvmDecalGeo, this.spvmDecalMat);
      policeDecalR.position.set(geos.halfW + 0.005, 0.78, 0.0);
      policeDecalR.rotation.y = Math.PI / 2;
      policePushBar = new THREE.Mesh(this.spvmPushBarGeo, this.spvmPushBarMat);
      policePushBar.position.set(0, 0.56, -geos.halfL - 0.07);

      policeBarBase = new THREE.Mesh(this.spvmLightbarBaseGeo, this.spvmPushBarMat);
      policeBarBase.position.set(0, 1.79, -0.05);
      policeRedMat = new THREE.MeshStandardMaterial({
        color: 0xff1f2d,
        emissive: 0xff1826,
        emissiveIntensity: 2.2,
        roughness: 0.14,
      });
      policeBlueMat = new THREE.MeshStandardMaterial({
        color: 0x1e6bff,
        emissive: 0x1664ff,
        emissiveIntensity: 2.2,
        roughness: 0.14,
      });
      policeStrobeRed = new THREE.Mesh(this.spvmStrobeGeo, policeRedMat);
      policeStrobeRed.position.set(-0.31, 1.84, -0.05);
      policeStrobeBlue = new THREE.Mesh(this.spvmStrobeGeo, policeBlueMat);
      policeStrobeBlue.position.set(0.31, 1.84, -0.05);
      group.add(
        policeDecalL,
        policeDecalR,
        policePushBar,
        policeBarBase,
        policeStrobeRed,
        policeStrobeBlue,
      );
    }

    let externalBraking = false;
    let decelBrakingUntilMs = 0;
    let busDwellBrakingUntilMs = 0;
    let effectiveBraking = false;
    let hasDriven = false;
    let lastSpinTimeMs = 0;
    let smoothSpeedMs = -1;
    let beaconLitState = true;
    let hazardLitState = false;
    const wheelRadius = geos.wheelRadius;
    let bakedVisual: BakedVehicleVisual | null = null;

    const nowMs = (): number =>
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    const syncBrakeVisuals = (nextBraking: boolean): void => {
      if (nextBraking === effectiveBraking) return;
      effectiveBraking = nextBraking;
      if (bakedVisual?.brakeGroup) {
        bakedVisual.brakeGroup.visible = nextBraking;
        return;
      }
      const mat = nextBraking ? this.brakeActiveMat : this.brakeIdleMat;
      for (let i = 0; i < brakeLights.length; i++) {
        brakeLights[i].material = mat;
      }
      fallbackBrakeHalos.visible = nextBraking;
    };

    const refreshReactiveBrakes = (tMs: number): void => {
      const active =
        externalBraking || tMs < decelBrakingUntilMs || tMs < busDwellBrakingUntilMs;
      syncBrakeVisuals(active);
    };

    const applyBakedUpgrade = (baked: BakedCarData): void => {
      if (this.disposed || bakedVisual) return;
      const paintHex =
        bodyMat instanceof THREE.MeshStandardMaterial ? bodyMat.color.getHex() : 0xeef2f6;
      const visual = buildBakedVehicleVisual(baked, paintHex);
      bakedVisual = visual;

      group.remove(fallbackGroup);
      group.add(visual.root);

      cShadow.scale.set(visual.halfW * 2.52, 1, visual.halfL * 2.26);

      if (plateMesh) {
        if (visual.rearPlate) {
          const [py, pz, , , px, ptilt] = visual.rearPlate;
          plateMesh.position.set(px, py + visual.groundOffsetY, pz + 0.014);
          plateMesh.rotation.set(ptilt, 0, 0);
        } else {
          plateMesh.position.set(0, 0.68 + visual.groundOffsetY, visual.halfL + 0.015);
          plateMesh.rotation.set(0, 0, 0);
        }
      }

      if (taxiBaseMesh && taxiDomeMesh) {
        const roofY = visual.bodyMaxY;
        taxiBaseMesh.position.set(0, roofY + 0.015, 0.02);
        taxiDomeMesh.position.set(0, roofY + 0.125, 0.02);
      }

      if (
        policeDecalL &&
        policeDecalR &&
        policePushBar &&
        policeBarBase &&
        policeStrobeRed &&
        policeStrobeBlue
      ) {
        const roofY = visual.bodyMaxY;
        policeDecalL.position.set(-visual.halfW - 0.012, 0.68, 0.08);
        policeDecalR.position.set(visual.halfW + 0.012, 0.68, 0.08);
        policePushBar.position.set(0, 0.48, -visual.halfL - 0.06);
        policeBarBase.position.set(0, roofY + 0.03, -0.02);
        policeStrobeRed.position.set(-0.31, roofY + 0.08, -0.02);
        policeStrobeBlue.position.set(0.31, roofY + 0.08, -0.02);
      }

      if (visual.brakeGroup) {
        visual.brakeGroup.visible = effectiveBraking;
      }
      if (visual.nightLightsGroup) {
        visual.nightLightsGroup.visible = hasDriven;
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
        externalBraking = braking;
        refreshReactiveBrakes(nowMs());
      },
      setBeaconLit: (lit: boolean) => {
        if (!beacon || lit === beaconLitState) return;
        beaconLitState = lit;
        beacon.material = lit ? this.beaconOnMat : this.beaconOffMat;
      },
      setHazardLit: (lit: boolean) => {
        if (!hazardMesh) return;
        if (lit) {
          // STM bus dwelling at a shelter: hold reactive brake lights steady between hazard blinks
          busDwellBrakingUntilMs = nowMs() + 1200;
          refreshReactiveBrakes(nowMs());
        }
        if (lit === hazardLitState) return;
        hazardLitState = lit;
        hazardMesh.visible = lit;
      },
      setPolicePhase:
        policeRedMat && policeBlueMat
          ? (phase: number) => {
              const p = phase % 1;
              const redOn = p < 0.25 || (p >= 0.35 && p < 0.48);
              const blueOn = (p >= 0.5 && p < 0.75) || (p >= 0.85 && p < 0.98);
              const boost = vehicleLightState.isNight ? 3.4 : 2.1;
              policeRedMat!.color.setHex(redOn ? 0xff1e2d : 0x450b10);
              policeRedMat!.emissiveIntensity = redOn ? boost : 0.05;
              policeBlueMat!.color.setHex(blueOn ? 0x1a75ff : 0x0b1f48);
              policeBlueMat!.emissiveIntensity = blueOn ? boost : 0.05;
            }
          : undefined,
      spinWheels: (distanceM: number) => {
        if (!hasDriven && distanceM !== 0) {
          hasDriven = true;
          if (bakedVisual?.nightLightsGroup) {
            bakedVisual.nightLightsGroup.visible = true;
          }
        }
        const tMs = nowMs();
        if (lastSpinTimeMs > 0) {
          const dtSec = (tMs - lastSpinTimeMs) * 0.001;
          if (dtSec >= 0.004 && dtSec <= 0.25) {
            const instSpeed = Math.abs(distanceM) / dtSec;
            if (smoothSpeedMs < 0) {
              smoothSpeedMs = instSpeed;
            } else {
              const prevSpeed = smoothSpeedMs;
              smoothSpeedMs = prevSpeed + (instSpeed - prevSpeed) * 0.35;
              const estAccel = (smoothSpeedMs - prevSpeed) / dtSec;
              // Detect gentle-to-hard deceleration (including STM bus shelter approaches & cornering)
              if (estAccel < -0.52 && prevSpeed > 0.65) {
                decelBrakingUntilMs = tMs + 360;
              }
            }
          } else if (dtSec > 0.5) {
            smoothSpeedMs = -1;
          }
        }
        lastSpinTimeMs = tMs;
        refreshReactiveBrakes(tMs);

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

    for (const w of [this.carWheelGeo, this.suvVanWheelGeo, this.busWheelGeo, this.plowWheelGeo]) {
      w.tireGeo.dispose();
      w.rimGeo.dispose();
    }

    this.busFrontSignGeo.dispose();
    this.busSideSignGeo.dispose();
    this.busSideLiveryGeo.dispose();
    this.busSideWindowGeo.dispose();
    this.busFrontGlassGeo.dispose();
    this.busBrakeHaloGeo.dispose();
    this.busHeadlightCoronaGeo.dispose();
    this.busHeadlightBeamGeo.dispose();
    this.carBrakeHaloGeo.dispose();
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
    this.wheelRubberMat.dispose();
    this.wheelRimMat.dispose();
    this.headlightMat.dispose();
    this.brakeIdleMat.dispose();
    this.brakeActiveMat.dispose();
    this.brakeHaloMat.dispose();
    this.busHeadlightCoronaMat.dispose();
    this.busHeadlightBeamMat.dispose();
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
    for (const t of this.textures) t.dispose();
  }
}
