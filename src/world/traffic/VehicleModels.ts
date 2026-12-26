import * as THREE from 'three';
import type { VehicleCollider } from '../collision';

export type VehicleKind = VehicleCollider['kind'];

export interface VehicleInstance {
  group: THREE.Group;
  kind: VehicleKind;
  variant: number;
  halfW: number;
  halfL: number;
  wheelRadius: number;
  wheels: THREE.Mesh[];
  brakeLights: THREE.Mesh[];
  beacon: THREE.Mesh | null;
  setBraking: (braking: boolean) => void;
  setBeaconLit: (lit: boolean) => void;
  spinWheels: (distanceM: number) => void;
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: number;
  matrix?: THREE.Matrix4;
}

const STM_ROUTES = ['80 PARC', '24 SHERBROOKE', '55 ST-LAURENT', '747 YUL'] as const;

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
 * Create a crisp LED route banner texture (`80 PARC`, `24 SHERBROOKE`, `55 ST-LAURENT`, `747 YUL`)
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

  // Sculpted STM Nova Bus LFS pearl-white shell with wheel-arch cutouts & slight upper front rake
  const shellShape = new THREE.Shape();
  traceSillWithWheelArches(shellShape, -5.56, 5.56, 0.34, frontAxleZ, rearAxleZ, archR, wheelRadius);
  shellShape.lineTo(5.56, 3.04);
  shellShape.lineTo(5.38, 3.12);
  shellShape.lineTo(-5.30, 3.12);
  shellShape.lineTo(-5.54, 2.94);
  shellShape.lineTo(-5.60, 1.15);
  shellShape.lineTo(-5.56, 0.34);
  shellShape.closePath();

  const bodyParts: ColoredPart[] = [
    // Main white transit body
    { geo: extrudeSideProfile(shellShape, 2.50, 0.05), color: 0xf4f7fa },
    // Signature STM cyan-blue lower livery band (left, right, rear, front)
    { geo: new THREE.BoxGeometry(2.54, 0.46, 5.10), color: 0x009ee0, matrix: makeTransform(0, 0.96, 0) },
    { geo: new THREE.BoxGeometry(2.54, 0.46, 1.48), color: 0x009ee0, matrix: makeTransform(0, 0.96, -4.82) },
    { geo: new THREE.BoxGeometry(2.54, 0.46, 1.48), color: 0x009ee0, matrix: makeTransform(0, 0.96, 4.82) },
    // Signature STM lime-green hybrid eco stripe above cyan band
    { geo: new THREE.BoxGeometry(2.55, 0.11, 10.95), color: 0x8cc63f, matrix: makeTransform(0, 1.24, 0) },
    // Roof AC / hybrid battery pod with aerodynamic sloped fairing
    { geo: new THREE.BoxGeometry(2.04, 0.24, 6.40), color: 0xe6edf4, matrix: makeTransform(0, 3.24, 0.35) },
    {
      geo: new THREE.BoxGeometry(2.00, 0.18, 0.72),
      color: 0xdbe4ee,
      matrix: makeTransform(0, 3.18, -3.12, -0.25, 0, 0),
    },
    // Rear engine cowl header
    { geo: new THREE.BoxGeometry(2.20, 0.18, 1.40), color: 0x009ee0, matrix: makeTransform(0, 3.16, 4.45) },
  ];

  const trimParts: ColoredPart[] = [
    // Deep recessed dark wheel-well underbody
    { geo: new THREE.BoxGeometry(1.90, 0.65, 10.6), color: 0x15181e, matrix: makeTransform(0, 0.62, 0) },
    // Wrap-around dark tinted passenger side windows (proud cleanly by 0.03m, no z-fighting)
    { geo: new THREE.BoxGeometry(2.56, 1.08, 9.75), color: 0x162230, matrix: makeTransform(0, 2.02, -0.05) },
    // Vertical black window mullions along sides
    ...[-4.2, -2.5, -0.8, 0.9, 2.6, 4.2].map((mz) => ({
      geo: new THREE.BoxGeometry(2.58, 1.12, 0.10),
      color: 0x0f172a,
      matrix: makeTransform(0, 2.02, mz),
    })),
    // Panoramic front windshield (slightly raked)
    {
      geo: new THREE.BoxGeometry(2.36, 1.44, 0.08),
      color: 0x14202e,
      matrix: makeTransform(0, 1.92, -5.60, 0.05, 0, 0),
    },
    // Twin dark bi-fold passenger doors on CURB (+X) side
    { geo: new THREE.BoxGeometry(0.08, 2.15, 1.12), color: 0x1e293b, matrix: makeTransform(1.26, 1.46, -4.45) },
    { geo: new THREE.BoxGeometry(0.08, 2.15, 1.18), color: 0x1e293b, matrix: makeTransform(1.26, 1.46, 0.35) },
    // Heavy black rubber transit bumpers front & rear
    { geo: new THREE.BoxGeometry(2.56, 0.30, 0.22), color: 0x181c22, matrix: makeTransform(0, 0.44, -5.58) },
    { geo: new THREE.BoxGeometry(2.56, 0.32, 0.22), color: 0x181c22, matrix: makeTransform(0, 0.46, 5.58) },
    // Rear engine cooling louvers
    { geo: new THREE.BoxGeometry(1.75, 1.10, 0.07), color: 0x1e2530, matrix: makeTransform(0, 1.38, 5.59) },
    // Forward curb & driver transit mirrors on stalks
    { geo: new THREE.BoxGeometry(0.20, 0.42, 0.14), color: 0x181c22, matrix: makeTransform(-1.38, 2.06, -5.45) },
    { geo: new THREE.BoxGeometry(0.20, 0.42, 0.14), color: 0x181c22, matrix: makeTransform(1.38, 2.06, -5.65) },
    // Upper amber clearance markers
    { geo: new THREE.BoxGeometry(0.14, 0.08, 0.08), color: 0xf59e0b, matrix: makeTransform(-1.12, 3.00, -5.56) },
    { geo: new THREE.BoxGeometry(0.14, 0.08, 0.08), color: 0xf59e0b, matrix: makeTransform(1.12, 3.00, -5.56) },
  ];

  const headlightGeo = mergeColoredParts([
    { geo: new THREE.BoxGeometry(0.38, 0.18, 0.07), color: 0xffffff, matrix: makeTransform(-0.92, 0.72, -5.61) },
    { geo: new THREE.BoxGeometry(0.38, 0.18, 0.07), color: 0xffffff, matrix: makeTransform(0.92, 0.72, -5.61) },
  ]);

  const brakeGeoL = new THREE.BoxGeometry(0.22, 0.62, 0.08);
  brakeGeoL.translate(-1.08, 1.15, 5.61);
  const brakeGeoR = new THREE.BoxGeometry(0.22, 0.62, 0.08);
  brakeGeoR.translate(1.08, 1.15, 5.61);
  const brakeGeoC = new THREE.BoxGeometry(1.10, 0.10, 0.07);
  brakeGeoC.translate(0, 2.84, 5.60);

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

  private readonly carWheelGeo: THREE.BufferGeometry;
  private readonly suvVanWheelGeo: THREE.BufferGeometry;
  private readonly busWheelGeo: THREE.BufferGeometry;
  private readonly plowWheelGeo: THREE.BufferGeometry;

  private readonly busFrontSignGeo: THREE.PlaneGeometry;
  private readonly busSideSignGeo: THREE.PlaneGeometry;
  private readonly taxiBaseGeo: THREE.BoxGeometry;
  private readonly taxiDomeGeo: THREE.BoxGeometry;
  private readonly plowBeaconGeo: THREE.CylinderGeometry;

  private readonly vertexColorBodyMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly wheelMat: THREE.MeshStandardMaterial;
  private readonly headlightMat: THREE.MeshBasicMaterial;
  private readonly brakeIdleMat: THREE.MeshBasicMaterial;
  private readonly brakeActiveMat: THREE.MeshBasicMaterial;
  private readonly beaconOffMat: THREE.MeshBasicMaterial;
  private readonly beaconOnMat: THREE.MeshBasicMaterial;
  private readonly taxiBaseMat: THREE.MeshStandardMaterial;
  private readonly taxiSideMat: THREE.MeshBasicMaterial;
  private readonly taxiDomeMat: THREE.MeshBasicMaterial;
  private readonly taxiDomeMats: THREE.Material[];

  private readonly carMats: THREE.MeshStandardMaterial[];
  private readonly taxiMats: THREE.MeshStandardMaterial[];
  private readonly vanMats: THREE.MeshStandardMaterial[];
  private readonly stmSignMats: THREE.MeshBasicMaterial[];
  private readonly textures: THREE.Texture[] = [];

  constructor() {
    this.sedanGeos = buildSedanGeos();
    this.suvGeos = buildSuvGeos();
    this.vanGeos = buildVanGeos();
    this.busGeos = buildStmBusGeos();
    this.plowGeos = buildSnowplowGeos();

    this.carWheelGeo = buildWheelGeometry(0.33, 0.22);
    this.suvVanWheelGeo = buildWheelGeometry(0.36, 0.24);
    this.busWheelGeo = buildWheelGeometry(0.48, 0.30);
    this.plowWheelGeo = buildWheelGeometry(0.46, 0.32);

    this.busFrontSignGeo = new THREE.PlaneGeometry(1.86, 0.30);
    this.busSideSignGeo = new THREE.PlaneGeometry(1.02, 0.22);
    this.taxiBaseGeo = new THREE.BoxGeometry(0.58, 0.055, 0.22);
    this.taxiDomeGeo = new THREE.BoxGeometry(0.52, 0.18, 0.20);
    this.plowBeaconGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.20, 12);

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

    this.carMats = CAR_PAINTS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.30, metalness: 0.30 }),
    );
    this.taxiMats = TAXI_PAINTS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.28, metalness: 0.32 }),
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

    switch (kind) {
      case 'bus':
        geos = this.busGeos;
        bodyMat = this.vertexColorBodyMat;
        wheelGeo = this.busWheelGeo;
        break;
      case 'snowplow':
        geos = this.plowGeos;
        bodyMat = this.vertexColorBodyMat;
        wheelGeo = this.plowWheelGeo;
        break;
      case 'van':
        geos = this.vanGeos;
        bodyMat = this.vanMats[vIdx % this.vanMats.length];
        wheelGeo = this.suvVanWheelGeo;
        break;
      case 'taxi':
        geos = this.sedanGeos;
        bodyMat = this.taxiMats[vIdx % this.taxiMats.length];
        wheelGeo = this.carWheelGeo;
        break;
      case 'car':
      default: {
        const isSuv = vIdx % 3 === 2;
        geos = isSuv ? this.suvGeos : this.sedanGeos;
        bodyMat = this.carMats[vIdx % this.carMats.length];
        wheelGeo = isSuv ? this.suvVanWheelGeo : this.carWheelGeo;
        break;
      }
    }

    const bodyMesh = new THREE.Mesh(geos.bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    group.add(bodyMesh);

    const trimMesh = new THREE.Mesh(geos.trimGeo, this.trimMat);
    group.add(trimMesh);

    const headMesh = new THREE.Mesh(geos.headlightGeo, this.headlightMat);
    group.add(headMesh);

    // 4 real spinning rubber wheels + silver hubcaps
    const wheels: THREE.Mesh[] = [];
    for (let i = 0; i < geos.axlePositions.length; i++) {
      const [wx, wy, wz] = geos.axlePositions[i];
      const wheel = new THREE.Mesh(wheelGeo, this.wheelMat);
      wheel.position.set(wx, wy, wz);
      group.add(wheel);
      wheels.push(wheel);
    }

    // Separate brake-light meshes that flare bright glowing crimson when braking
    const brakeLights: THREE.Mesh[] = [];
    const blL = new THREE.Mesh(geos.brakeGeoL, this.brakeIdleMat);
    const blR = new THREE.Mesh(geos.brakeGeoR, this.brakeIdleMat);
    group.add(blL, blR);
    brakeLights.push(blL, blR);
    if (geos.brakeGeoC) {
      const blC = new THREE.Mesh(geos.brakeGeoC, this.brakeIdleMat);
      group.add(blC);
      brakeLights.push(blC);
    }

    // Archetype-specific iconic Montreal features
    let beacon: THREE.Mesh | null = null;

    if (kind === 'bus') {
      const signMat = this.stmSignMats[vIdx % this.stmSignMats.length];
      // Front LED destination header facing -Z
      const frontSign = new THREE.Mesh(this.busFrontSignGeo, signMat);
      frontSign.position.set(0, 2.82, -5.62);
      frontSign.rotation.y = Math.PI;
      group.add(frontSign);

      // Curb-side (+X) LED route display facing sidewalk
      const sideSign = new THREE.Mesh(this.busSideSignGeo, signMat);
      sideSign.position.set(1.29, 2.46, -2.35);
      sideSign.rotation.y = Math.PI / 2;
      group.add(sideSign);
    } else if (kind === 'taxi') {
      const base = new THREE.Mesh(this.taxiBaseGeo, this.taxiBaseMat);
      base.position.set(0, 1.49, 0.06);
      const dome = new THREE.Mesh(this.taxiDomeGeo, this.taxiDomeMats);
      dome.position.set(0, 1.60, 0.06);
      group.add(base, dome);
    } else if (kind === 'snowplow') {
      beacon = new THREE.Mesh(this.plowBeaconGeo, this.beaconOnMat);
      beacon.position.set(0, 2.93, -1.35);
      group.add(beacon);
    }

    let brakingState = false;
    let beaconLitState = true;
    const wheelRadius = geos.wheelRadius;

    return {
      group,
      kind,
      variant: vIdx,
      halfW: geos.halfW,
      halfL: geos.halfL,
      wheelRadius,
      wheels,
      brakeLights,
      beacon,
      setBraking: (braking: boolean) => {
        if (braking === brakingState) return;
        brakingState = braking;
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
      spinWheels: (distanceM: number) => {
        if (distanceM === 0) return;
        const deltaAngle = distanceM / wheelRadius;
        for (let i = 0; i < wheels.length; i++) {
          wheels[i].rotation.x -= deltaAngle;
        }
      },
    };
  }

  dispose(): void {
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
    this.taxiBaseGeo.dispose();
    this.taxiDomeGeo.dispose();
    this.plowBeaconGeo.dispose();

    this.vertexColorBodyMat.dispose();
    this.trimMat.dispose();
    this.wheelMat.dispose();
    this.headlightMat.dispose();
    this.brakeIdleMat.dispose();
    this.brakeActiveMat.dispose();
    this.beaconOffMat.dispose();
    this.beaconOnMat.dispose();
    this.taxiBaseMat.dispose();
    this.taxiSideMat.dispose();
    this.taxiDomeMat.dispose();

    for (const m of this.carMats) m.dispose();
    for (const m of this.taxiMats) m.dispose();
    for (const m of this.vanMats) m.dispose();
    for (const m of this.stmSignMats) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
