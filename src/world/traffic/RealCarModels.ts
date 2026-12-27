import * as THREE from 'three';

export interface RealCarModelDef {
  id: 'porsche911' | 'hondacity' | 'bmwm3' | 'mercedesg63' | 'teslamodel3' | 'toyotarav4';
  brand: string;
  model: string;
  displayName: string;
  paints: readonly number[];
  halfW: number;
  halfL: number;
  wheelRadius: number;
  plateY: number;
  plateZ?: number;
  badgeY: number;
  badgeZ?: number;
  grilleY: number;
  grilleZ?: number;
  grilleW: number;
  grilleH: number;
  useEmbeddedGrilleAndBadge?: boolean;
  axlePositions: [number, number, number][];
  bodyGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  headlightGeo: THREE.BufferGeometry;
  brakeGeoL: THREE.BufferGeometry;
  brakeGeoR: THREE.BufferGeometry;
  brakeGeoC?: THREE.BufferGeometry;
  frontGrilleGeo: THREE.PlaneGeometry;
  rearBadgeGeo: THREE.PlaneGeometry;
  frontGrilleMat: THREE.MeshBasicMaterial;
  rearBadgeMat: THREE.MeshBasicMaterial;
  paintMats: THREE.MeshPhysicalMaterial[];
  extraGeos: THREE.BufferGeometry[];
  extraMats: THREE.Material[];
  textures: THREE.Texture[];
  addExtras?: (group: THREE.Group, def: RealCarModelDef) => void;
}

interface PlacedGeo {
  geo: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: number;
  matrix?: THREE.Matrix4;
}

interface ExtraLayer {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function makeTransform(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function makeBeamBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  widthX: number,
  thickZ: number,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const geo = new THREE.BoxGeometry(widthX, len, thickZ);
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Merge multiple geometries into a single non-indexed BufferGeometry (position + normal only).
 * Disposes temporary input geometries cleanly.
 */
function mergeSimple(parts: PlacedGeo[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    return empty;
  }

  let totalVerts = 0;
  const expanded = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g !== p.geo) p.geo.dispose();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    totalVerts += pos.count;
    return {
      g,
      pos,
      norm,
      count: pos.count,
      matrix: p.matrix,
      normalMatrix: p.matrix ? new THREE.Matrix3().getNormalMatrix(p.matrix) : undefined,
    };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  let off = 0;

  for (const item of expanded) {
    for (let i = 0; i < item.count; i++) {
      v.fromBufferAttribute(item.pos, i);
      n.fromBufferAttribute(item.norm, i);
      if (item.matrix) v.applyMatrix4(item.matrix);
      if (item.normalMatrix) n.applyMatrix3(item.normalMatrix).normalize();
      const idx = (off + i) * 3;
      positions[idx] = v.x;
      positions[idx + 1] = v.y;
      positions[idx + 2] = v.z;
      normals[idx] = n.x;
      normals[idx + 1] = n.y;
      normals[idx + 2] = n.z;
    }
    off += item.count;
    item.g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

function mergeParts(parts: ColoredPart[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
    return empty;
  }

  let totalVerts = 0;
  const expanded = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g !== p.geo) p.geo.dispose();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    totalVerts += pos.count;
    return {
      g,
      pos,
      norm,
      count: pos.count,
      color: new THREE.Color(p.color),
      matrix: p.matrix,
      normalMatrix: p.matrix ? new THREE.Matrix3().getNormalMatrix(p.matrix) : undefined,
    };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  let off = 0;
  for (const item of expanded) {
    for (let i = 0; i < item.count; i++) {
      v.fromBufferAttribute(item.pos, i);
      n.fromBufferAttribute(item.norm, i);
      if (item.matrix) v.applyMatrix4(item.matrix);
      if (item.normalMatrix) n.applyMatrix3(item.normalMatrix).normalize();
      const idx = (off + i) * 3;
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
    off += item.count;
    item.g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Smooth parametric indexed curved panel — guarantees silky automotive clearcoat reflections
 * across curved roofs, panoramic glass domes, power-dome hoods, and wraparound windshields.
 */
function buildCurvedPanel(
  nx: number,
  nz: number,
  sample: (u: number, v: number) => [number, number, number],
  flipWinding = false,
): THREE.BufferGeometry {
  const verts = new Float32Array((nx + 1) * (nz + 1) * 3);
  let ptr = 0;
  for (let iz = 0; iz <= nz; iz++) {
    const v = iz / nz;
    for (let ix = 0; ix <= nx; ix++) {
      const u = ix / nx;
      const [x, y, z] = sample(u, v);
      verts[ptr++] = x;
      verts[ptr++] = y;
      verts[ptr++] = z;
    }
  }
  const indices: number[] = [];
  const stride = nx + 1;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flipWinding) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solid curved shell formed by top + bottom sheets stitched cleanly around all 4 edges.
 */
function buildCurvedSlab(
  nx: number,
  nz: number,
  thickness: number,
  sample: (u: number, v: number) => [number, number, number],
): THREE.BufferGeometry {
  const top = buildCurvedPanel(nx, nz, (u, v) => {
    const [x, y, z] = sample(u, v);
    return [x, y, z];
  }, false);
  const bot = buildCurvedPanel(nx, nz, (u, v) => {
    const [x, y, z] = sample(u, v);
    return [x, y - thickness, z];
  }, true);

  const edgeParts: PlacedGeo[] = [{ geo: top }, { geo: bot }];
  // Front edge (v = 0)
  edgeParts.push({
    geo: buildCurvedPanel(nx, 1, (u, t) => {
      const [x, y, z] = sample(u, 0);
      return [x, y - t * thickness, z];
    }, true),
  });
  // Rear edge (v = 1)
  edgeParts.push({
    geo: buildCurvedPanel(nx, 1, (u, t) => {
      const [x, y, z] = sample(u, 1);
      return [x, y - t * thickness, z];
    }, false),
  });
  // Left edge (u = 0)
  edgeParts.push({
    geo: buildCurvedPanel(1, nz, (t, v) => {
      const [x, y, z] = sample(0, v);
      return [x, y - t * thickness, z];
    }, false),
  });
  // Right edge (u = 1)
  edgeParts.push({
    geo: buildCurvedPanel(1, nz, (t, v) => {
      const [x, y, z] = sample(1, v);
      return [x, y - t * thickness, z];
    }, true),
  });

  return mergeSimple(edgeParts);
}

/**
 * Extrude a 2D side-view silhouette `(z, y)` centered along vehicle X width.
 * Shape X maps directly to vehicle Z (`-halfL` = front nose, `+halfL` = rear),
 * Shape Y maps directly to vehicle Y (`0` = tire contact plane).
 */
function extrudeProfile(
  shape: THREE.Shape,
  totalWidth: number,
  bevel = 0.04,
  curveSegments = 14,
): THREE.BufferGeometry {
  const innerDepth = Math.max(0.05, totalWidth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0.002,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Trace bottom sill with accurate circular wheel-arch cutouts computed mathematically
 * from axle height and sill height so arches hug tires cleanly without vertical glitches.
 */
function traceSill(
  shape: THREE.Shape,
  frontZ: number,
  rearZ: number,
  sillY: number,
  frontAxleZ: number,
  rearAxleZ: number,
  archR: number,
  axleY: number,
): void {
  const dy = Math.max(-archR * 0.85, Math.min(archR * 0.85, sillY - axleY));
  const halfChord = Math.sqrt(Math.max(0.01, archR * archR - dy * dy));
  const startAngle = Math.atan2(dy, -halfChord); // ~PI when sill == axleY
  const endAngle = Math.atan2(dy, halfChord); // ~0 when sill == axleY

  shape.moveTo(frontZ, sillY);
  shape.lineTo(frontAxleZ - halfChord, sillY);
  shape.absarc(frontAxleZ, axleY, archR, startAngle, endAngle, true);
  shape.lineTo(rearAxleZ - halfChord, sillY);
  shape.absarc(rearAxleZ, axleY, archR, startAngle, endAngle, true);
  shape.lineTo(rearZ, sillY);
}

interface LowerSculptOpts {
  halfW: number;
  frontZ: number;
  rearZ: number;
  sillY: number;
  beltY: number;
  frontWrapLen?: number;
  frontWrapTaper?: number;
  rearWrapLen?: number;
  rearWrapTaper?: number;
  rockerPinch?: number;
  shoulderPinch?: number;
  doorBulge?: number;
  rearHaunchZ?: number;
  rearHaunchLen?: number;
  rearHaunchFlare?: number;
  frontFenderZ?: number;
  frontFenderLen?: number;
  frontFenderFlare?: number;
  hoodMaxZ?: number;
  hoodCrownY?: number;
  powerDome?: boolean;
  fenderArchPods?: { z: number; xOffset: number; len: number; liftY: number };
}

/**
 * Post-sculpts an extruded lower body with real automotive surface curvature:
 * wraparound nose/tail plan-view taper, lower rocker pinch, crowned door skin,
 * shoulder crease, wide rear haunches, hood crown / power dome, and raised front fenders.
 */
function sculptLowerBody(geo: THREE.BufferGeometry, o: LowerSculptOpts): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const frontWrapLen = o.frontWrapLen ?? 0.56;
  const frontWrapTaper = o.frontWrapTaper ?? 0.16;
  const rearWrapLen = o.rearWrapLen ?? 0.50;
  const rearWrapTaper = o.rearWrapTaper ?? 0.13;
  const rockerPinch = o.rockerPinch ?? 0.045;
  const shoulderPinch = o.shoulderPinch ?? 0.075;
  const doorBulge = o.doorBulge ?? 0.032;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);

    const sign = x >= 0 ? 1 : -1;
    const ax = Math.abs(x);
    const normX = Math.min(1, ax / Math.max(0.2, o.halfW));
    const yT = Math.max(0, Math.min(1, (y - o.sillY) / Math.max(0.2, o.beltY - o.sillY)));

    let scaleX = 1.0;

    // Plan-view corner wraparound taper at nose and tail (eliminates flat Lego corners)
    if (z < o.frontZ + frontWrapLen) {
      const u = Math.max(0, Math.min(1, (o.frontZ + frontWrapLen - z) / frontWrapLen));
      scaleX *= 1 - frontWrapTaper * u * u;
    }
    if (z > o.rearZ - rearWrapLen) {
      const u = Math.max(0, Math.min(1, (z - (o.rearZ - rearWrapLen)) / rearWrapLen));
      scaleX *= 1 - rearWrapTaper * u * u;
    }

    // Subtle side-body rocker tuck + mid-door crown + upper beltline tumblehome
    let sideDelta = 0;
    if (yT < 0.28) {
      const u = 1 - yT / 0.28;
      sideDelta -= rockerPinch * u * u;
    }
    sideDelta += doorBulge * Math.sin(Math.PI * Math.pow(yT, 0.9));
    if (yT > 0.72) {
      const u = (yT - 0.72) / 0.28;
      sideDelta -= shoulderPinch * u * u;
    }

    // Wide muscular rear haunches (e.g. Porsche 911 / BMW M3)
    if (o.rearHaunchZ !== undefined && o.rearHaunchFlare && o.rearHaunchLen) {
      const d = (z - o.rearHaunchZ) / o.rearHaunchLen;
      if (Math.abs(d) < 1) {
        const w = Math.cos(d * Math.PI * 0.5);
        sideDelta += o.rearHaunchFlare * w * w * Math.sin(Math.PI * Math.min(1, yT * 1.15));
      }
    }
    // Muscular front fender swell
    if (o.frontFenderZ !== undefined && o.frontFenderFlare && o.frontFenderLen) {
      const d = (z - o.frontFenderZ) / o.frontFenderLen;
      if (Math.abs(d) < 1) {
        const w = Math.cos(d * Math.PI * 0.5);
        sideDelta += o.frontFenderFlare * w * w * Math.sin(Math.PI * Math.min(1, yT * 1.15));
      }
    }

    x = sign * Math.max(0, ax * scaleX + sideDelta * Math.pow(normX, 1.35));

    // Hood crown / power-dome / raised Porsche frog-eye front fender arches
    if (o.hoodMaxZ !== undefined && z < o.hoodMaxZ && y > o.beltY - 0.28) {
      const zFade = Math.max(0, Math.min(1, (z - (o.frontZ + 0.08)) / 0.26));
      const zBack = Math.max(0, Math.min(1, (o.hoodMaxZ - z) / 0.28));
      const hoodBlend = Math.min(zFade, zBack);
      if (o.hoodCrownY) {
        y += o.hoodCrownY * (1 - normX * normX) * hoodBlend;
      }
      if (o.powerDome && normX < 0.42) {
        const dome = Math.cos((normX / 0.42) * Math.PI * 0.5);
        y += 0.055 * dome * hoodBlend;
      }
    }
    if (o.fenderArchPods && y > o.beltY - 0.30) {
      const p = o.fenderArchPods;
      const dz = (z - p.z) / p.len;
      const dx = (ax - p.xOffset) / 0.25;
      if (Math.abs(dz) < 1 && Math.abs(dx) < 1) {
        const wz = Math.cos(dz * Math.PI * 0.5);
        const wx = Math.cos(dx * Math.PI * 0.5);
        y += p.liftY * wz * wz * wx * wx;
      }
    }

    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Recessed dark inner wheel-well arch liner so tires nestle inside deep crisp shadow arches.
 */
function buildWheelWellLiners(
  axles: [number, number, number][],
  archR: number,
  width = 0.38,
): PlacedGeo[] {
  const parts: PlacedGeo[] = [];
  for (const [ax, ay, az] of axles) {
    const sign = ax >= 0 ? 1 : -1;
    // Half-cylinder theta=[0,PI] lies in x>=0; rotateZ(+PI/2) moves +X to +Y (upper arch!)
    const shell = new THREE.CylinderGeometry(archR, archR, width, 16, 1, true, 0, Math.PI);
    shell.rotateZ(Math.PI / 2);
    parts.push({
      geo: shell,
      matrix: makeTransform(ax - sign * 0.08, ay, az),
    });
    // Inner circular backing disc so viewer can never see through the car under the arch
    const disc = new THREE.CircleGeometry(archR, 14, 0, Math.PI);
    disc.rotateY(sign > 0 ? Math.PI / 2 : -Math.PI / 2);
    parts.push({
      geo: disc,
      matrix: makeTransform(ax - sign * (width * 0.5 + 0.07), ay, az),
    });
  }
  return parts;
}

/**
 * Build sculpted automotive wing mirror (matte black stalk + painted aerodynamic mirror cap + subtle glass).
 */
function addWingMirrors(
  bodyParts: PlacedGeo[],
  matteParts: PlacedGeo[],
  glassParts: PlacedGeo[],
  xBase: number,
  y: number,
  z: number,
  capW = 0.19,
  capH = 0.095,
  capL = 0.13,
  boxy = false,
): void {
  for (const s of [-1, 1]) {
    // Angled matte-black stalk mounting onto front door shoulder
    matteParts.push({
      geo: makeBeamBetween(
        new THREE.Vector3(s * (xBase - 0.05), y - 0.055, z + 0.03),
        new THREE.Vector3(s * (xBase + 0.10), y, z),
        0.04,
        0.048,
      ),
    });
    if (boxy) {
      bodyParts.push({
        geo: new THREE.BoxGeometry(capW, capH, capL),
        matrix: makeTransform(s * (xBase + capW * 0.58), y + 0.025, z, 0, s * -0.10, 0),
      });
    } else {
      bodyParts.push({
        geo: new THREE.SphereGeometry(1, 10, 8),
        matrix: makeTransform(
          s * (xBase + capW * 0.56),
          y + 0.02,
          z + 0.01,
          0,
          s * -0.16,
          0,
          capW * 0.54,
          capH * 0.54,
          capL * 0.62,
        ),
      });
    }
    // Mirror reflective glass facing rear (+Z)
    glassParts.push({
      geo: new THREE.PlaneGeometry(capW * 0.78, capH * 0.72),
      matrix: makeTransform(
        s * (xBase + capW * 0.58),
        y + 0.02,
        z + (boxy ? capL * 0.52 : capL * 0.56),
        0,
        s * -0.14,
        0,
      ),
    });
  }
}

/**
 * Shared reusable material factory per car model so every car gets genuine PBR glass,
 * brushed chrome, matte black cladding, gloss black aero, and amber lenses, all cleanly disposed.
 */
function createCarMaterialSet() {
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1522,
    roughness: 0.05,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
    reflectivity: 1.0,
    side: THREE.DoubleSide,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    roughness: 0.15,
    metalness: 0.94,
    envMapIntensity: 1.6,
  });
  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    roughness: 0.84,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x11151c,
    roughness: 0.16,
    metalness: 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.5,
  });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xff9d0a });
  const redAccentMat = new THREE.MeshBasicMaterial({ color: 0xc81e24 });
  const silverSkidMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.34,
    metalness: 0.72,
  });

  return {
    glassMat,
    chromeMat,
    matteBlackMat,
    glossBlackMat,
    amberMat,
    redAccentMat,
    silverSkidMat,
    all: [glassMat, chromeMat, matteBlackMat, glossBlackMat, amberMat, redAccentMat, silverSkidMat],
  };
}

/**
 * Helper to create an open-backed tubular exhaust tip with dark inner bore.
 */
function addExhaustTip(
  chromeParts: PlacedGeo[],
  matteParts: PlacedGeo[],
  x: number,
  y: number,
  z: number,
  radius: number,
  len = 0.15,
): void {
  chromeParts.push({
    geo: new THREE.CylinderGeometry(radius, radius * 1.04, len, 12, 1, true),
    matrix: makeTransform(x, y, z, Math.PI / 2, 0, 0),
  });
  chromeParts.push({
    geo: new THREE.TorusGeometry(radius, radius * 0.14, 6, 12),
    matrix: makeTransform(x, y, z + len * 0.5),
  });
  matteParts.push({
    geo: new THREE.CircleGeometry(radius * 0.86, 10),
    matrix: makeTransform(x, y, z + len * 0.42),
  });
}

function createRearBadgeTex(
  id: RealCarModelDef['id'],
  brand: string,
  model: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 64);

  if (id === 'bmwm3') {
    ctx.fillStyle = '#00a0e3';
    ctx.fillRect(28, 16, 9, 32);
    ctx.fillStyle = '#1b3d8f';
    ctx.fillRect(38, 16, 9, 32);
    ctx.fillStyle = '#e11d2a';
    ctx.fillRect(48, 16, 9, 32);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 32px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('M3', 66, 33);
  } else {
    ctx.fillStyle = id === 'porsche911' ? '#f8fafc' : '#e2e8f0';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${brand}  ${model}`, 128, 33, 232);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFrontGrilleTex(id: RealCarModelDef['id']): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0b0f16';
  ctx.fillRect(0, 0, 256, 96);

  if (id === 'porsche911') {
    ctx.fillStyle = '#252b35';
    for (let y = 16; y <= 80; y += 14) ctx.fillRect(6, y, 244, 4);
  } else if (id === 'hondacity') {
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(0, 8, 256, 20);
    ctx.fillStyle = '#1f2937';
    for (let y = 40; y <= 82; y += 12) ctx.fillRect(8, y, 240, 4);
  } else if (id === 'bmwm3') {
    ctx.fillStyle = '#05070b';
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = '#1e242f';
    for (let y = 14; y <= 84; y += 12) ctx.fillRect(10, y, 236, 4);
  } else if (id === 'mercedesg63') {
    ctx.fillStyle = '#d1d5db';
    for (let x = 18; x < 244; x += 22) ctx.fillRect(x, 6, 5, 84);
  } else if (id === 'teslamodel3') {
    ctx.fillStyle = '#1e2633';
    for (let y = 20; y <= 76; y += 14) ctx.fillRect(12, y, 232, 3);
  } else {
    ctx.fillStyle = '#242c38';
    for (let y = 14; y <= 82; y += 14) ctx.fillRect(10, y, 236, 5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePaintedMats(paints: readonly number[], clearcoat = 0.92): THREE.MeshPhysicalMaterial[] {
  return paints.map(
    (c) =>
      new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.18,
        metalness: 0.38,
        clearcoat,
        clearcoatRoughness: 0.09,
        envMapIntensity: 1.5,
      }),
  );
}

function buildExtraLayersAdder(layers: ExtraLayer[]) {
  return (group: THREE.Group) => {
    for (const layer of layers) {
      const mesh = new THREE.Mesh(layer.geo, layer.mat);
      if (layer.castShadow) mesh.castShadow = true;
      if (layer.receiveShadow) mesh.receiveShadow = true;
      group.add(mesh);
    }
  };
}

/**
 * Helper to create a clean badge/crest canvas decal for trunk/nose accents.
 */
function createCrestTex(id: 'porsche911' | 'bmwm3' | 'hondacity' | 'teslamodel3' | 'toyotarav4'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 64);

  if (id === 'porsche911') {
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(14, 8);
    ctx.lineTo(50, 8);
    ctx.lineTo(48, 38);
    ctx.quadraticCurveTo(32, 58, 32, 58);
    ctx.quadraticCurveTo(32, 58, 16, 38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(16, 10, 16, 15);
    ctx.fillRect(32, 25, 14, 14);
    ctx.fillStyle = '#111827';
    ctx.fillRect(32, 10, 16, 15);
    ctx.fillRect(16, 25, 16, 14);
  } else if (id === 'bmwm3') {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(32, 32, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(32, 32);
    ctx.arc(32, 32, 21, Math.PI, Math.PI * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(32, 32);
    ctx.arc(32, 32, 21, 0, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
  } else if (id === 'hondacity') {
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, 44, 44);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '900 38px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', 32, 34);
  } else if (id === 'teslamodel3') {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(10, 14, 44, 7);
    ctx.fillRect(28, 22, 8, 32);
  } else {
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(32, 32, 24, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(32, 32, 8, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(32, 24, 18, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds all 6 unmistakable real-world Montreal cars with genuine dual-width sculpted
 * automotive geometry: full-width lower body with beveled wheel arches, narrower tumbled-home
 * greenhouse cabin with distinct A/B/C pillars & reflective tinted glass, body-colored wing
 * mirrors, recessed 3D grilles, splitters, diffusers, and chrome exhaust tips.
 */
export function buildRealCarModels(): RealCarModelDef[] {
  const models: RealCarModelDef[] = [];

  const finalize = (
    cfg: Omit<
      RealCarModelDef,
      | 'frontGrilleGeo'
      | 'rearBadgeGeo'
      | 'frontGrilleMat'
      | 'rearBadgeMat'
      | 'paintMats'
      | 'extraGeos'
      | 'extraMats'
      | 'textures'
    > & {
      extraGeos?: THREE.BufferGeometry[];
      extraMats?: THREE.Material[];
      extraTextures?: THREE.Texture[];
    },
  ): RealCarModelDef => {
    const textures: THREE.Texture[] = [...(cfg.extraTextures ?? [])];
    const grilleTex = createFrontGrilleTex(cfg.id);
    if (grilleTex) textures.push(grilleTex);
    const badgeTex = createRearBadgeTex(cfg.id, cfg.brand, cfg.model);
    if (badgeTex) textures.push(badgeTex);

    return {
      ...cfg,
      frontGrilleGeo: new THREE.PlaneGeometry(cfg.grilleW, cfg.grilleH),
      rearBadgeGeo: new THREE.PlaneGeometry(0.56, 0.14),
      frontGrilleMat: new THREE.MeshBasicMaterial(
        grilleTex ? { map: grilleTex } : { color: 0x11151b },
      ),
      rearBadgeMat: new THREE.MeshBasicMaterial(
        badgeTex
          ? { map: badgeTex, transparent: true, depthWrite: false }
          : { color: 0xe2e8f0 },
      ),
      paintMats: makePaintedMats(cfg.paints),
      extraGeos: cfg.extraGeos ?? [],
      extraMats: cfg.extraMats ?? [],
      textures,
    };
  };

  // =========================================================================
  // 0. PORSCHE 911 (992 Carrera / GT-inspired sculpted fastback coupe)
  // =========================================================================
  {
    const halfW = 0.97;
    const halfL = 2.26;
    const wr = 0.35;
    const fa = -1.25;
    const ra = 1.22;
    const mats = createCarMaterialSet();
    const extraTextures: THREE.Texture[] = [];

    const s = new THREE.Shape();
    traceSill(s, -2.20, 2.18, 0.16, fa, ra, wr + 0.055, wr);
    // Crisp low rear fascia -> decklid -> sculpted shoulder -> sloping hood -> low nose
    s.lineTo(2.22, 0.44);
    s.quadraticCurveTo(2.24, 0.72, 2.02, 0.84);
    s.lineTo(1.22, 0.90);
    s.lineTo(-0.98, 0.84);
    s.quadraticCurveTo(-1.58, 0.76, -2.06, 0.56);
    s.quadraticCurveTo(-2.24, 0.44, -2.20, 0.16);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.84, 0.04, 16), {
      halfW: 0.92,
      frontZ: -2.20,
      rearZ: 2.22,
      sillY: 0.16,
      beltY: 0.88,
      frontWrapLen: 0.62,
      frontWrapTaper: 0.19,
      rearWrapLen: 0.56,
      rearWrapTaper: 0.14,
      rockerPinch: 0.05,
      shoulderPinch: 0.08,
      doorBulge: 0.042,
      rearHaunchZ: ra,
      rearHaunchLen: 0.92,
      rearHaunchFlare: 0.095, // Iconic wide 911 rear hips!
      frontFenderZ: fa,
      frontFenderLen: 0.68,
      frontFenderFlare: 0.04,
      hoodMaxZ: -0.92,
      hoodCrownY: -0.025, // Slightly recessed center trunk hood between raised front fenders
      fenderArchPods: { z: -1.52, xOffset: 0.68, len: 0.64, liftY: 0.11 }, // Classic frog-eye fenders!
    });

    // Iconic sweeping teardrop fastback roofline curve (from windshield header smoothly to decklid)
    const roofProfile = (v: number): { y: number; z: number; halfW: number } => {
      const z = -0.34 + v * 2.18; // -0.34 to +1.84
      // Crown peaks at v=0.22 (z=0.14, y=1.29), sweeps gracefully down into tail
      let y: number;
      if (v < 0.25) {
        const t = v / 0.25;
        y = 1.24 + 0.05 * Math.sin(t * Math.PI * 0.5);
      } else {
        const t = (v - 0.25) / 0.75;
        y = 1.29 - 0.45 * Math.pow(t, 1.45);
      }
      const hw = 0.61 - 0.06 * v * v;
      return { y, z, halfW: hw };
    };

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Smooth curved fastback roof shell (narrower tumbled-home greenhouse!)
    bodyParts.push({
      geo: buildCurvedSlab(12, 18, 0.048, (u, v) => {
        const xNorm = u * 2 - 1;
        const p = roofProfile(v);
        const crown = 0.032 * (1 - xNorm * xNorm);
        return [xNorm * p.halfW, p.y + crown, p.z];
      }),
    });

    // Raised body-colored side cant rails & angled A/B/C pillars framing recessed glass
    for (const sgn of [-1, 1]) {
      // Sleek A-pillar sweeping from front beltline up to windshield header
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.74, 0.86, -0.96),
          new THREE.Vector3(sgn * 0.60, 1.23, -0.33),
          0.055,
          0.06,
        ),
      });
      // Sweeping fastback C-pillar / haunch buttress
      const cPts = [0.42, 0.62, 0.82, 1.0].map((v) => {
        const p = roofProfile(v);
        return new THREE.Vector3(sgn * (p.halfW + 0.03 + v * 0.08), p.y - 0.02, p.z);
      });
      for (let i = 0; i < cPts.length - 1; i++) {
        bodyParts.push({
          geo: makeBeamBetween(cPts[i], cPts[i + 1], 0.075, 0.095),
        });
      }
      // Curved raised frog-eye headlight fender pods
      bodyParts.push({
        geo: new THREE.CylinderGeometry(0.165, 0.19, 0.34, 16),
        matrix: makeTransform(sgn * 0.68, 0.69, -1.78, Math.PI / 2 - 0.34, sgn * -0.06, 0),
      });
    }

    // Sculpted rear ducktail + swan-neck Carrera/GT3 wing blade (body-colored!)
    bodyParts.push({
      geo: buildCurvedSlab(12, 4, 0.042, (u, v) => {
        const xNorm = u * 2 - 1;
        const z = 1.88 + v * 0.28;
        const droop = -0.035 * xNorm * xNorm;
        return [xNorm * 0.78, 1.05 + droop + v * 0.025, z];
      }),
    });

    const matteParts: PlacedGeo[] = [
      // Dark underbody & wheel-well liners
      { geo: new THREE.BoxGeometry(1.34, 0.32, 3.65), matrix: makeTransform(0, 0.32, 0) },
      ...buildWheelWellLiners(
        [
          [-0.86, wr, fa],
          [0.86, wr, fa],
          [-0.90, wr, ra],
          [0.90, wr, ra],
        ],
        wr + 0.05,
        0.34,
      ),
      // Aggressive front splitter lip + triple lower radiator intakes
      { geo: new THREE.BoxGeometry(1.66, 0.055, 0.24), matrix: makeTransform(0, 0.16, -2.14) },
      { geo: new THREE.BoxGeometry(1.42, 0.19, 0.12), matrix: makeTransform(0, 0.30, -2.17) },
      // Side rocker skirts
      { geo: new THREE.BoxGeometry(0.09, 0.065, 1.82), matrix: makeTransform(-0.87, 0.17, 0) },
      { geo: new THREE.BoxGeometry(0.09, 0.065, 1.82), matrix: makeTransform(0.87, 0.17, 0) },
      // Rear lower diffuser + vertical strakes
      { geo: new THREE.BoxGeometry(1.46, 0.22, 0.18), matrix: makeTransform(0, 0.26, 2.15) },
      ...[-0.50, -0.25, 0, 0.25, 0.50].map((fx) => ({
        geo: new THREE.BoxGeometry(0.028, 0.16, 0.14),
        matrix: makeTransform(fx, 0.23, 2.21),
      })),
      // Engine decklid black cooling louvers
      { geo: new THREE.BoxGeometry(0.92, 0.025, 0.42), matrix: makeTransform(0, 0.89, 1.56, 0.20, 0, 0) },
      // Thin dark B-pillar frames inside glasshouse
      { geo: makeBeamBetween(new THREE.Vector3(-0.71, 0.88, 0.28), new THREE.Vector3(-0.60, 1.26, 0.32), 0.032, 0.045) },
      { geo: makeBeamBetween(new THREE.Vector3(0.71, 0.88, 0.28), new THREE.Vector3(0.60, 1.26, 0.32), 0.032, 0.045) },
      // Recessed dark headlight barrels
      { geo: new THREE.CylinderGeometry(0.145, 0.145, 0.08, 16), matrix: makeTransform(-0.68, 0.70, -1.94, Math.PI / 2 - 0.34, 0, 0) },
      { geo: new THREE.CylinderGeometry(0.145, 0.145, 0.08, 16), matrix: makeTransform(0.68, 0.70, -1.94, Math.PI / 2 - 0.34, 0, 0) },
    ];

    const glossParts: PlacedGeo[] = [
      // Swan-neck rear wing uprights & side endplates
      { geo: new THREE.BoxGeometry(0.045, 0.20, 0.16), matrix: makeTransform(-0.46, 0.94, 1.98, 0.15, 0, 0) },
      { geo: new THREE.BoxGeometry(0.045, 0.20, 0.16), matrix: makeTransform(0.46, 0.94, 1.98, 0.15, 0, 0) },
      { geo: new THREE.BoxGeometry(0.025, 0.13, 0.34), matrix: makeTransform(-0.79, 1.03, 2.02) },
      { geo: new THREE.BoxGeometry(0.025, 0.13, 0.34), matrix: makeTransform(0.79, 1.03, 2.02) },
      // Full-width taillight dark housing strip
      { geo: new THREE.BoxGeometry(1.62, 0.11, 0.09), matrix: makeTransform(0, 0.74, 2.18) },
      // Front bumper splitter winglets / intake slats
      { geo: new THREE.BoxGeometry(1.38, 0.025, 0.10), matrix: makeTransform(0, 0.33, -2.21) },
    ];

    const glassParts: PlacedGeo[] = [
      // Curved raked front windshield
      {
        geo: buildCurvedPanel(10, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = -0.98 + v * 0.65;
          const y = 0.85 + v * 0.39 + 0.02 * (1 - xNorm * xNorm);
          const hw = 0.73 - v * 0.13;
          return [xNorm * hw, y, z - 0.04 * (1 - xNorm * xNorm)];
        }),
      },
      // Sweeping rear fastback glass window
      {
        geo: buildCurvedPanel(10, 10, (u, v) => {
          const xNorm = u * 2 - 1;
          const p = roofProfile(0.28 + v * 0.56);
          return [xNorm * (p.halfW - 0.03), p.y - 0.008 + 0.025 * (1 - xNorm * xNorm), p.z + 0.01];
        }),
      },
      // Recessed left & right teardrop side windows (true tumblehome!)
      ...[-1, 1].map((sgn) => ({
        geo: buildCurvedPanel(
          1,
          10,
          (u, v) => {
            const z = -0.84 + v * 2.06; // -0.84 to +1.22
            const yBot = 0.86 + 0.02 * v;
            let yTop: number;
            if (v < 0.24) {
              yTop = 0.86 + (v / 0.24) * 0.37;
            } else {
              const t = (v - 0.24) / 0.76;
              yTop = 1.23 + 0.03 * Math.sin(t * Math.PI * 0.4) - 0.31 * Math.pow(t, 1.55);
            }
            const y = yBot + (yTop - yBot) * u;
            const xBase = 0.74 - 0.08 * Math.pow(Math.max(0, v - 0.6), 2);
            const x = sgn * (xBase - 0.14 * u * ((yTop - yBot) / 0.38));
            return [x, y, z];
          },
          sgn > 0,
        ),
      })),
    ];

    const chromeParts: PlacedGeo[] = [];
    // Quad sport exhaust tips in rear diffuser
    addExhaustTip(chromeParts, matteParts, -0.46, 0.26, 2.20, 0.045, 0.12);
    addExhaustTip(chromeParts, matteParts, -0.34, 0.26, 2.20, 0.045, 0.12);
    addExhaustTip(chromeParts, matteParts, 0.34, 0.26, 2.20, 0.045, 0.12);
    addExhaustTip(chromeParts, matteParts, 0.46, 0.26, 2.20, 0.045, 0.12);
    // Bright chrome bezels around iconic frog-eye round headlights
    for (const sgn of [-1, 1]) {
      chromeParts.push({
        geo: new THREE.TorusGeometry(0.135, 0.016, 8, 18),
        matrix: makeTransform(sgn * 0.68, 0.70, -1.96, -0.34, 0, 0),
      });
    }

    // Body-colored sculpted side wing mirrors!
    addWingMirrors(bodyParts, matteParts, glassParts, 0.80, 0.90, -0.58, 0.19, 0.085, 0.125);

    // Porsche hood crest decal placed flush on the sloping front nose
    const crestTex = createCrestTex('porsche911');
    const extraGeos: THREE.BufferGeometry[] = [];
    const extraMats: THREE.Material[] = [...mats.all];
    const layers: ExtraLayer[] = [];

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gGloss = mergeSimple(glossParts);
    const gChrome = mergeSimple(chromeParts);
    extraGeos.push(gGlass, gMatte, gGloss, gChrome);
    layers.push(
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gGloss, mat: mats.glossBlackMat },
      { geo: gChrome, mat: mats.chromeMat },
    );

    if (crestTex) {
      extraTextures.push(crestTex);
      const crestGeo = new THREE.PlaneGeometry(0.13, 0.14);
      crestGeo.rotateX(-Math.PI / 2 - 0.34);
      crestGeo.translate(0, 0.61, -1.92);
      const crestMat = new THREE.MeshBasicMaterial({ map: crestTex, transparent: true });
      extraGeos.push(crestGeo);
      extraMats.push(crestMat);
      layers.push({ geo: crestGeo, mat: crestMat });
    }

    // Round frog-eye projector headlights
    const headlightGeo = mergeParts([
      { geo: new THREE.CylinderGeometry(0.118, 0.118, 0.06, 16), color: 0xfffce0, matrix: makeTransform(-0.68, 0.70, -1.95, Math.PI / 2 - 0.34, 0, 0) },
      { geo: new THREE.CylinderGeometry(0.118, 0.118, 0.06, 16), color: 0xfffce0, matrix: makeTransform(0.68, 0.70, -1.95, Math.PI / 2 - 0.34, 0, 0) },
      // Lower bumper LED DRL blades
      { geo: new THREE.BoxGeometry(0.32, 0.032, 0.06), color: 0xf8fafc, matrix: makeTransform(-0.64, 0.42, -2.18) },
      { geo: new THREE.BoxGeometry(0.32, 0.032, 0.06), color: 0xf8fafc, matrix: makeTransform(0.64, 0.42, -2.18) },
    ]);

    // Iconic full-width crimson LED lightbar across the rear tail!
    const brakeGeoL = new THREE.BoxGeometry(0.48, 0.065, 0.05);
    brakeGeoL.translate(-0.56, 0.74, 2.21);
    const brakeGeoR = new THREE.BoxGeometry(0.48, 0.065, 0.05);
    brakeGeoR.translate(0.56, 0.74, 2.21);
    const brakeGeoC = new THREE.BoxGeometry(0.84, 0.048, 0.05);
    brakeGeoC.translate(0, 0.74, 2.215);

    models.push(
      finalize({
        id: 'porsche911',
        brand: 'PORSCHE',
        model: '911',
        displayName: 'Porsche 911',
        paints: [0xf2c21a, 0xd61f26, 0xcad2dc, 0x0096c7], // Racing Yellow, Guards Red, GT Silver, Miami Blue
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.46,
        plateZ: 2.23,
        badgeY: 0.65,
        badgeZ: 2.235,
        grilleY: 0.30,
        grilleZ: -2.23,
        grilleW: 1.24,
        grilleH: 0.16,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.86, wr, fa],
          [0.86, wr, fa],
          [-0.90, wr, ra],
          [0.90, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        brakeGeoC,
        extraGeos,
        extraMats,
        extraTextures,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  // =========================================================================
  // 1. HONDA CITY (Sleek modern 4-door compact sedan + Solid-Wing chrome bar)
  // =========================================================================
  {
    const halfW = 0.89;
    const halfL = 2.27;
    const wr = 0.33;
    const fa = -1.32;
    const ra = 1.28;
    const mats = createCarMaterialSet();
    const extraTextures: THREE.Texture[] = [];

    const s = new THREE.Shape();
    traceSill(s, -2.20, 2.20, 0.19, fa, ra, wr + 0.055, wr);
    s.lineTo(2.22, 0.56);
    s.lineTo(2.14, 0.88);
    s.lineTo(1.50, 0.94); // Clean angled trunk deck
    s.lineTo(-1.08, 0.88);
    s.lineTo(-1.98, 0.74);
    s.quadraticCurveTo(-2.22, 0.62, -2.20, 0.19);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.74, 0.04, 14), {
      halfW: 0.87,
      frontZ: -2.20,
      rearZ: 2.22,
      sillY: 0.19,
      beltY: 0.90,
      frontWrapLen: 0.50,
      frontWrapTaper: 0.15,
      rearWrapLen: 0.48,
      rearWrapTaper: 0.12,
      rockerPinch: 0.04,
      shoulderPinch: 0.065,
      doorBulge: 0.036, // Crisp sculpted side beltline crease!
      hoodMaxZ: -1.02,
      hoodCrownY: 0.032,
    });

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Narrower tumbled-home upper cabin roof panel
    bodyParts.push({
      geo: buildCurvedSlab(10, 12, 0.048, (u, v) => {
        const xNorm = u * 2 - 1;
        const z = -0.34 + v * 1.24; // -0.34 to +0.90
        const crown = 0.035 * (1 - xNorm * xNorm) + 0.018 * Math.sin(v * Math.PI);
        return [xNorm * 0.61, 1.44 + crown, z];
      }),
    });

    // Distinct sculpted A-pillars & clean angled C-pillars
    for (const sgn of [-1, 1]) {
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.73, 0.88, -1.04),
          new THREE.Vector3(sgn * 0.59, 1.42, -0.33),
          0.055,
          0.06,
        ),
      });
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.72, 0.92, 1.48),
          new THREE.Vector3(sgn * 0.59, 1.42, 0.88),
          0.075,
          0.085,
        ),
      });
    }

    const matteParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(1.30, 0.34, 3.70), matrix: makeTransform(0, 0.36, 0) },
      ...buildWheelWellLiners(
        [
          [-0.80, wr, fa],
          [0.80, wr, fa],
          [-0.80, wr, ra],
          [0.80, wr, ra],
        ],
        wr + 0.05,
        0.32,
      ),
      // Front bumper lower intake grille & subtle fog-light pockets
      { geo: new THREE.BoxGeometry(1.18, 0.16, 0.10), matrix: makeTransform(0, 0.34, -2.19) },
      { geo: new THREE.BoxGeometry(0.24, 0.15, 0.10), matrix: makeTransform(-0.62, 0.36, -2.15, 0, 0.25, 0) },
      { geo: new THREE.BoxGeometry(0.24, 0.15, 0.10), matrix: makeTransform(0.62, 0.36, -2.15, 0, -0.25, 0) },
      // Rear lower valance + single discreet side exhaust tip
      { geo: new THREE.BoxGeometry(1.32, 0.15, 0.12), matrix: makeTransform(0, 0.30, 2.20) },
      // Rocker sills
      { geo: new THREE.BoxGeometry(0.08, 0.055, 1.88), matrix: makeTransform(-0.83, 0.21, -0.02) },
      { geo: new THREE.BoxGeometry(0.08, 0.055, 1.88), matrix: makeTransform(0.83, 0.21, -0.02) },
      // B-pillars between front and rear doors
      { geo: makeBeamBetween(new THREE.Vector3(-0.71, 0.90, 0.24), new THREE.Vector3(-0.59, 1.42, 0.26), 0.042, 0.05) },
      { geo: makeBeamBetween(new THREE.Vector3(0.71, 0.90, 0.24), new THREE.Vector3(0.59, 1.42, 0.26), 0.042, 0.05) },
      // Upper front grille recess
      { geo: new THREE.BoxGeometry(1.06, 0.22, 0.09), matrix: makeTransform(0, 0.62, -2.18) },
      // Recessed headlight housings
      { geo: new THREE.BoxGeometry(0.38, 0.10, 0.08), matrix: makeTransform(-0.60, 0.70, -2.16, 0, 0.22, 0) },
      { geo: new THREE.BoxGeometry(0.38, 0.10, 0.08), matrix: makeTransform(0.60, 0.70, -2.16, 0, -0.22, 0) },
      // Subtle body side door handles (dark accent)
      { geo: new THREE.BoxGeometry(0.03, 0.04, 0.18), matrix: makeTransform(-0.86, 0.78, -0.06) },
      { geo: new THREE.BoxGeometry(0.03, 0.04, 0.18), matrix: makeTransform(0.86, 0.78, -0.06) },
      { geo: new THREE.BoxGeometry(0.03, 0.04, 0.18), matrix: makeTransform(-0.86, 0.79, 0.82) },
      { geo: new THREE.BoxGeometry(0.03, 0.04, 0.18), matrix: makeTransform(0.86, 0.79, 0.82) },
    ];

    const chromeParts: PlacedGeo[] = [
      // SIGNATURE thick Honda Solid-Wing front chrome grille bar spanning headlight to headlight!
      { geo: new THREE.BoxGeometry(1.48, 0.082, 0.095), matrix: makeTransform(0, 0.71, -2.21) },
      { geo: new THREE.BoxGeometry(0.42, 0.024, 0.08), matrix: makeTransform(0, 0.60, -2.22) },
      // Chrome lower window beltline trim
      { geo: new THREE.BoxGeometry(0.025, 0.026, 2.28), matrix: makeTransform(-0.74, 0.90, 0.22) },
      { geo: new THREE.BoxGeometry(0.025, 0.026, 2.28), matrix: makeTransform(0.74, 0.90, 0.22) },
      // Chrome rear trunk trim bar
      { geo: new THREE.BoxGeometry(0.76, 0.03, 0.05), matrix: makeTransform(0, 0.86, 2.19) },
    ];
    addExhaustTip(chromeParts, matteParts, 0.50, 0.28, 2.22, 0.042, 0.11);

    const glassParts: PlacedGeo[] = [
      // Sloped curved front windshield
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = -1.04 + v * 0.72;
          const y = 0.88 + v * 0.54 + 0.02 * (1 - xNorm * xNorm);
          const hw = 0.71 - v * 0.13;
          return [xNorm * hw, y, z - 0.035 * (1 - xNorm * xNorm)];
        }),
      },
      // Clean angled rear window
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = 0.88 + v * 0.60;
          const y = 1.42 - v * 0.49 + 0.015 * (1 - xNorm * xNorm);
          const hw = 0.58 + v * 0.12;
          return [xNorm * hw, y, z + 0.025 * (1 - xNorm * xNorm)];
        }),
      },
      // Tumbled-home side windows
      ...[-1, 1].map((sgn) => ({
        geo: buildCurvedPanel(
          1,
          8,
          (u, v) => {
            const z = -0.96 + v * 2.38;
            const yBot = 0.89 + 0.02 * v;
            let yTop: number;
            if (v < 0.26) yTop = 0.89 + (v / 0.26) * 0.53;
            else if (v > 0.74) yTop = 1.42 - ((v - 0.74) / 0.26) * 0.49;
            else yTop = 1.42;
            const y = yBot + (yTop - yBot) * u;
            const x = sgn * (0.72 - 0.13 * u * ((yTop - yBot) / 0.53));
            return [x, y, z];
          },
          sgn > 0,
        ),
      })),
    ];

    addWingMirrors(bodyParts, matteParts, glassParts, 0.80, 0.94, -0.66, 0.18, 0.095, 0.125);

    const extraGeos: THREE.BufferGeometry[] = [];
    const extraMats: THREE.Material[] = [...mats.all];
    const layers: ExtraLayer[] = [];

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gChrome = mergeSimple(chromeParts);
    extraGeos.push(gGlass, gMatte, gChrome);
    layers.push(
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gChrome, mat: mats.chromeMat },
    );

    const crestTex = createCrestTex('hondacity');
    if (crestTex) {
      extraTextures.push(crestTex);
      const crestGeo = new THREE.PlaneGeometry(0.16, 0.15);
      crestGeo.rotateY(Math.PI);
      crestGeo.translate(0, 0.70, -2.265);
      const crestMat = new THREE.MeshBasicMaterial({ map: crestTex, transparent: true });
      extraGeos.push(crestGeo);
      extraMats.push(crestMat);
      layers.push({ geo: crestGeo, mat: crestMat });
    }

    const headlightGeo = mergeParts([
      { geo: new THREE.BoxGeometry(0.35, 0.058, 0.06), color: 0xffffff, matrix: makeTransform(-0.60, 0.69, -2.20, 0, 0.22, 0) },
      { geo: new THREE.BoxGeometry(0.35, 0.058, 0.06), color: 0xffffff, matrix: makeTransform(0.60, 0.69, -2.20, 0, -0.22, 0) },
    ]);

    const brakeGeoL = new THREE.BoxGeometry(0.42, 0.11, 0.06);
    brakeGeoL.translate(-0.58, 0.78, 2.21);
    const brakeGeoR = new THREE.BoxGeometry(0.42, 0.11, 0.06);
    brakeGeoR.translate(0.58, 0.78, 2.21);

    models.push(
      finalize({
        id: 'hondacity',
        brand: 'HONDA',
        model: 'CITY',
        displayName: 'Honda City',
        paints: [0xf2f5f8, 0xa61c24, 0x5c646e, 0xc4ccd6], // Platinum White, Radiant Red, Modern Steel, Lunar Silver
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.48,
        plateZ: 2.24,
        badgeY: 0.80,
        badgeZ: 2.215,
        grilleY: 0.56,
        grilleZ: -2.23,
        grilleW: 0.98,
        grilleH: 0.18,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.80, wr, fa],
          [0.80, wr, fa],
          [-0.80, wr, ra],
          [0.80, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        extraGeos,
        extraMats,
        extraTextures,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  // =========================================================================
  // 2. BMW M3 (G80 muscular 3-box sport sedan, twin tall kidney grilles, Hofmeister kink!)
  // =========================================================================
  {
    const halfW = 0.95;
    const halfL = 2.39;
    const wr = 0.35;
    const fa = -1.42;
    const ra = 1.38;
    const mats = createCarMaterialSet();
    const extraTextures: THREE.Texture[] = [];

    const s = new THREE.Shape();
    traceSill(s, -2.32, 2.30, 0.18, fa, ra, wr + 0.06, wr);
    s.lineTo(2.34, 0.58);
    s.lineTo(2.26, 0.92);
    s.lineTo(1.56, 0.96);
    s.lineTo(-1.04, 0.91);
    s.lineTo(-2.14, 0.78);
    s.quadraticCurveTo(-2.36, 0.64, -2.32, 0.18);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.88, 0.042, 14), {
      halfW: 0.94,
      frontZ: -2.32,
      rearZ: 2.34,
      sillY: 0.18,
      beltY: 0.93,
      frontWrapLen: 0.54,
      frontWrapTaper: 0.15,
      rearWrapLen: 0.50,
      rearWrapTaper: 0.12,
      rockerPinch: 0.048,
      shoulderPinch: 0.072,
      doorBulge: 0.04,
      rearHaunchZ: ra,
      rearHaunchLen: 0.85,
      rearHaunchFlare: 0.06, // Flared G80 M3 rear fenders!
      frontFenderZ: fa,
      frontFenderLen: 0.75,
      frontFenderFlare: 0.048, // Flared front fenders!
      hoodMaxZ: -1.04,
      hoodCrownY: 0.02,
      powerDome: true, // Unmistakable BMW M power-dome hood!
    });

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Narrower tumbled-home cabin roof edge rails (center is carbon-fiber gloss black!)
    for (const sgn of [-1, 1]) {
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.75, 0.90, -1.00),
          new THREE.Vector3(sgn * 0.61, 1.40, -0.32),
          0.055,
          0.062,
        ),
      });
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.61, 1.40, -0.34),
          new THREE.Vector3(sgn * 0.61, 1.40, 0.90),
          0.05,
          0.048,
        ),
      });
      // Signature Hofmeister-kink C-pillar!
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.74, 0.93, 1.50),
          new THREE.Vector3(sgn * 0.61, 1.40, 0.88),
          0.088,
          0.095,
        ),
      });
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.74, 0.93, 1.38),
          new THREE.Vector3(sgn * 0.68, 1.04, 1.30),
          0.06,
          0.075,
        ),
      });
    }

    const matteParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(1.42, 0.35, 3.92), matrix: makeTransform(0, 0.36, 0) },
      ...buildWheelWellLiners(
        [
          [-0.86, wr, fa],
          [0.86, wr, fa],
          [-0.86, wr, ra],
          [0.86, wr, ra],
        ],
        wr + 0.055,
        0.34,
      ),
      // Aggressive front M splitter + outer side brake cooling ducts
      { geo: new THREE.BoxGeometry(1.74, 0.055, 0.22), matrix: makeTransform(0, 0.19, -2.28) },
      { geo: new THREE.BoxGeometry(0.42, 0.26, 0.12), matrix: makeTransform(-0.62, 0.38, -2.26, 0, 0.24, 0) },
      { geo: new THREE.BoxGeometry(0.42, 0.26, 0.12), matrix: makeTransform(0.62, 0.38, -2.26, 0, -0.24, 0) },
      // Deep twin tall kidney grille cutouts
      { geo: new THREE.BoxGeometry(0.28, 0.44, 0.10), matrix: makeTransform(-0.18, 0.50, -2.31) },
      { geo: new THREE.BoxGeometry(0.28, 0.44, 0.10), matrix: makeTransform(0.18, 0.50, -2.31) },
      // Side M rocker skirts
      { geo: new THREE.BoxGeometry(0.09, 0.06, 2.02), matrix: makeTransform(-0.88, 0.20, 0) },
      { geo: new THREE.BoxGeometry(0.09, 0.06, 2.02), matrix: makeTransform(0.88, 0.20, 0) },
      // Rear M diffuser + fins
      { geo: new THREE.BoxGeometry(1.52, 0.22, 0.16), matrix: makeTransform(0, 0.29, 2.28) },
      ...[-0.22, 0, 0.22].map((fx) => ({
        geo: new THREE.BoxGeometry(0.03, 0.17, 0.14),
        matrix: makeTransform(fx, 0.26, 2.34),
      })),
      // Black B-pillars
      { geo: makeBeamBetween(new THREE.Vector3(-0.73, 0.92, 0.24), new THREE.Vector3(-0.61, 1.40, 0.26), 0.045, 0.05) },
      { geo: makeBeamBetween(new THREE.Vector3(0.73, 0.92, 0.24), new THREE.Vector3(0.61, 1.40, 0.26), 0.045, 0.05) },
      // Dark headlight projector recesses
      { geo: new THREE.BoxGeometry(0.42, 0.11, 0.08), matrix: makeTransform(-0.64, 0.69, -2.28, 0, 0.18, 0) },
      { geo: new THREE.BoxGeometry(0.42, 0.11, 0.08), matrix: makeTransform(0.64, 0.69, -2.28, 0, -0.18, 0) },
    ];

    const glossParts: PlacedGeo[] = [
      // Signature G80 M3 glossy dark carbon-fiber roof panel!
      {
        geo: buildCurvedSlab(10, 12, 0.045, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = -0.34 + v * 1.24;
          const crown = 0.034 * (1 - xNorm * xNorm) + 0.016 * Math.sin(v * Math.PI);
          return [xNorm * 0.59, 1.425 + crown, z];
        }),
      },
      // M decklid gloss-black lip spoiler!
      { geo: new THREE.BoxGeometry(1.42, 0.042, 0.13), matrix: makeTransform(0, 0.955, 2.26) },
      // Horizontal slats inside both tall vertical kidney grilles
      ...[-0.18, 0.18].flatMap((kx) =>
        [0.34, 0.42, 0.50, 0.58, 0.66].map((ky) => ({
          geo: new THREE.BoxGeometry(0.25, 0.018, 0.06),
          matrix: makeTransform(kx, ky, -2.35),
        })),
      ),
    ];

    const chromeParts: PlacedGeo[] = [
      // Thin bright surrounds around twin vertical kidney grilles
      ...[-0.18, 0.18].flatMap((kx) => [
        { geo: new THREE.BoxGeometry(0.31, 0.025, 0.06), matrix: makeTransform(kx, 0.72, -2.35) },
        { geo: new THREE.BoxGeometry(0.31, 0.025, 0.06), matrix: makeTransform(kx, 0.28, -2.35) },
        { geo: new THREE.BoxGeometry(0.025, 0.46, 0.06), matrix: makeTransform(kx - 0.145, 0.50, -2.35) },
        { geo: new THREE.BoxGeometry(0.025, 0.46, 0.06), matrix: makeTransform(kx + 0.145, 0.50, -2.35) },
      ]),
    ];
    // Iconic QUAD chrome M exhaust pipes!
    addExhaustTip(chromeParts, matteParts, -0.58, 0.28, 2.31, 0.048, 0.14);
    addExhaustTip(chromeParts, matteParts, -0.44, 0.28, 2.31, 0.048, 0.14);
    addExhaustTip(chromeParts, matteParts, 0.44, 0.28, 2.31, 0.048, 0.14);
    addExhaustTip(chromeParts, matteParts, 0.58, 0.28, 2.31, 0.048, 0.14);

    const glassParts: PlacedGeo[] = [
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = -1.02 + v * 0.70;
          const y = 0.90 + v * 0.50 + 0.02 * (1 - xNorm * xNorm);
          const hw = 0.73 - v * 0.13;
          return [xNorm * hw, y, z - 0.03 * (1 - xNorm * xNorm)];
        }),
      },
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = 0.88 + v * 0.62;
          const y = 1.40 - v * 0.45 + 0.015 * (1 - xNorm * xNorm);
          const hw = 0.59 + v * 0.13;
          return [xNorm * hw, y, z + 0.025 * (1 - xNorm * xNorm)];
        }),
      },
      ...[-1, 1].map((sgn) => ({
        geo: buildCurvedPanel(
          1,
          8,
          (u, v) => {
            const z = -0.94 + v * 2.40;
            const yBot = 0.91 + 0.02 * v;
            let yTop: number;
            if (v < 0.26) yTop = 0.91 + (v / 0.26) * 0.49;
            else if (v > 0.74) yTop = 1.40 - ((v - 0.74) / 0.26) * 0.45;
            else yTop = 1.40;
            const y = yBot + (yTop - yBot) * u;
            const x = sgn * (0.74 - 0.13 * u * ((yTop - yBot) / 0.49));
            return [x, y, z];
          },
          sgn > 0,
        ),
      })),
    ];

    addWingMirrors(bodyParts, matteParts, glassParts, 0.82, 0.96, -0.62, 0.20, 0.095, 0.13);

    const extraGeos: THREE.BufferGeometry[] = [];
    const extraMats: THREE.Material[] = [...mats.all];
    const layers: ExtraLayer[] = [];

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gGloss = mergeSimple(glossParts);
    const gChrome = mergeSimple(chromeParts);
    extraGeos.push(gGlass, gMatte, gGloss, gChrome);
    layers.push(
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gGloss, mat: mats.glossBlackMat },
      { geo: gChrome, mat: mats.chromeMat },
    );

    const crestTex = createCrestTex('bmwm3');
    if (crestTex) {
      extraTextures.push(crestTex);
      const crestGeo = new THREE.PlaneGeometry(0.14, 0.14);
      crestGeo.rotateX(-Math.PI / 2 - 0.25);
      crestGeo.translate(0, 0.785, -2.23);
      const crestMat = new THREE.MeshBasicMaterial({ map: crestTex, transparent: true });
      extraGeos.push(crestGeo);
      extraMats.push(crestMat);
      layers.push({ geo: crestGeo, mat: crestMat });
    }

    // Crisp laser-LED dual DRL headlight blades
    const headlightGeo = mergeParts([
      { geo: new THREE.BoxGeometry(0.15, 0.055, 0.06), color: 0xe8f6ff, matrix: makeTransform(-0.56, 0.68, -2.31, 0, 0.16, 0) },
      { geo: new THREE.BoxGeometry(0.15, 0.055, 0.06), color: 0xe8f6ff, matrix: makeTransform(-0.73, 0.685, -2.28, 0, 0.22, 0) },
      { geo: new THREE.BoxGeometry(0.15, 0.055, 0.06), color: 0xe8f6ff, matrix: makeTransform(0.56, 0.68, -2.31, 0, -0.16, 0) },
      { geo: new THREE.BoxGeometry(0.15, 0.055, 0.06), color: 0xe8f6ff, matrix: makeTransform(0.73, 0.685, -2.28, 0, -0.22, 0) },
    ]);

    // L-shaped sculpted crimson M3 taillights
    const brakeGeoL = mergeParts([
      { geo: new THREE.BoxGeometry(0.46, 0.06, 0.06), color: 0xff1f2d, matrix: makeTransform(-0.62, 0.80, 2.32) },
      { geo: new THREE.BoxGeometry(0.10, 0.11, 0.06), color: 0xff1f2d, matrix: makeTransform(-0.80, 0.83, 2.31) },
    ]);
    const brakeGeoR = mergeParts([
      { geo: new THREE.BoxGeometry(0.46, 0.06, 0.06), color: 0xff1f2d, matrix: makeTransform(0.62, 0.80, 2.32) },
      { geo: new THREE.BoxGeometry(0.10, 0.11, 0.06), color: 0xff1f2d, matrix: makeTransform(0.80, 0.83, 2.31) },
    ]);

    models.push(
      finalize({
        id: 'bmwm3',
        brand: 'BMW',
        model: 'M3',
        displayName: 'BMW M3',
        paints: [0x115e46, 0x1b4d8f, 0xf4f7fb, 0x8d96a0], // Isle of Man Green, Portimao Blue, Alpine White, Brooklyn Grey
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.48,
        plateZ: 2.35,
        badgeY: 0.80,
        badgeZ: 2.33,
        grilleY: 0.50,
        grilleZ: -2.35,
        grilleW: 0.66,
        grilleH: 0.40,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.86, wr, fa],
          [0.86, wr, fa],
          [-0.86, wr, ra],
          [0.86, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        extraGeos,
        extraMats,
        extraTextures,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  // =========================================================================
  // 3. MERCEDES-BENZ G 63 (Unmistakable boxy luxury off-road SUV + spare tire + star!)
  // =========================================================================
  {
    const halfW = 0.98;
    const halfL = 2.42;
    const wr = 0.41;
    const fa = -1.42;
    const ra = 1.42;
    const mats = createCarMaterialSet();

    // Lower boxy body stops at beltline (1.22m), upper greenhouse slightly tumbled-home with iconic thick pillars!
    const s = new THREE.Shape();
    traceSill(s, -2.26, 2.18, 0.31, fa, ra, wr + 0.08, wr);
    s.lineTo(2.18, 1.24);
    s.lineTo(-2.22, 1.22);
    s.lineTo(-2.26, 0.60);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.80, 0.032, 12), {
      halfW: 0.90,
      frontZ: -2.26,
      rearZ: 2.18,
      sillY: 0.31,
      beltY: 1.22,
      frontWrapLen: 0.22,
      frontWrapTaper: 0.04,
      rearWrapLen: 0.16,
      rearWrapTaper: 0.03,
      rockerPinch: 0.02,
      shoulderPinch: 0.02,
      doorBulge: 0.015,
      hoodMaxZ: -1.04,
      hoodCrownY: 0.045, // Raised classic G-Wagon flat central hood bulge
    });

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Narrower squared upper G-Wagon roof cap + authentic thick boxy A/B/C/D pillars
    bodyParts.push({
      geo: new THREE.BoxGeometry(1.66, 0.085, 2.94),
      matrix: makeTransform(0, 1.92, 0.72),
    });
    for (const sgn of [-1, 1]) {
      // Steep upright windshield A-pillar
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.85, 1.22, -1.02),
          new THREE.Vector3(sgn * 0.80, 1.92, -0.74),
          0.08,
          0.085,
        ),
      });
      // Squared vertical B, C, D pillars
      for (const pz of [0.12, 1.06, 2.12]) {
        bodyParts.push({
          geo: makeBeamBetween(
            new THREE.Vector3(sgn * 0.85, 1.22, pz),
            new THREE.Vector3(sgn * 0.80, 1.92, pz),
            pz === 2.12 ? 0.11 : 0.075,
            0.09,
          ),
        });
      }
    }
    // Body-colored outer shell of the rear tailgate spare-tire carrier center disc
    bodyParts.push({
      geo: new THREE.CylinderGeometry(0.41, 0.41, 0.27, 22),
      matrix: makeTransform(0, 1.16, 2.30, Math.PI / 2, 0, 0),
    });

    const matteParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(1.44, 0.46, 3.85), matrix: makeTransform(0, 0.54, -0.02) },
      ...buildWheelWellLiners(
        [
          [-0.89, wr, fa],
          [0.89, wr, fa],
          [-0.89, wr, ra],
          [0.89, wr, ra],
        ],
        wr + 0.075,
        0.38,
      ),
      // Iconic WIDE squared matte-black flared AMG fender arches!
      ...[-1, 1].flatMap((sgn) => [
        // Front flare
        { geo: new THREE.BoxGeometry(0.16, 0.10, 0.96), matrix: makeTransform(sgn * 0.91, 0.92, fa) },
        { geo: new THREE.BoxGeometry(0.16, 0.34, 0.14), matrix: makeTransform(sgn * 0.91, 0.72, fa - 0.48, 0.24, 0, 0) },
        { geo: new THREE.BoxGeometry(0.16, 0.34, 0.14), matrix: makeTransform(sgn * 0.91, 0.72, fa + 0.48, -0.24, 0, 0) },
        // Rear flare
        { geo: new THREE.BoxGeometry(0.16, 0.10, 0.96), matrix: makeTransform(sgn * 0.91, 0.92, ra) },
        { geo: new THREE.BoxGeometry(0.16, 0.34, 0.14), matrix: makeTransform(sgn * 0.91, 0.72, ra - 0.48, 0.24, 0, 0) },
        { geo: new THREE.BoxGeometry(0.16, 0.34, 0.14), matrix: makeTransform(sgn * 0.91, 0.72, ra + 0.48, -0.24, 0, 0) },
      ]),
      // Heavy front off-road bumper + deep intake openings + rear step bumper
      { geo: new THREE.BoxGeometry(1.90, 0.30, 0.22), matrix: makeTransform(0, 0.48, -2.26) },
      { geo: new THREE.BoxGeometry(1.90, 0.28, 0.20), matrix: makeTransform(0, 0.48, 2.20) },
      // Side running boards
      { geo: new THREE.BoxGeometry(0.20, 0.065, 1.94), matrix: makeTransform(-0.92, 0.34, 0) },
      { geo: new THREE.BoxGeometry(0.20, 0.065, 1.94), matrix: makeTransform(0.92, 0.34, 0) },
      // Black rub strips along both doors
      { geo: new THREE.BoxGeometry(0.03, 0.045, 4.18), matrix: makeTransform(-0.91, 0.98, -0.02) },
      { geo: new THREE.BoxGeometry(0.03, 0.045, 4.18), matrix: makeTransform(0.91, 0.98, -0.02) },
      // Deep black Panamericana radiator grille backing
      { geo: new THREE.BoxGeometry(1.06, 0.38, 0.10), matrix: makeTransform(0, 0.90, -2.25) },
      // Exposed protruding front-fender turn-signal pod bases!
      { geo: new THREE.BoxGeometry(0.12, 0.055, 0.22), matrix: makeTransform(-0.79, 1.25, -1.94) },
      { geo: new THREE.BoxGeometry(0.12, 0.055, 0.22), matrix: makeTransform(0.79, 1.25, -1.94) },
    ];

    const chromeParts: PlacedGeo[] = [
      // Iconic VERTICAL-SLAT AMG Panamericana chrome grille!
      { geo: new THREE.BoxGeometry(1.10, 0.03, 0.08), matrix: makeTransform(0, 1.09, -2.29) },
      { geo: new THREE.BoxGeometry(1.10, 0.03, 0.08), matrix: makeTransform(0, 0.71, -2.29) },
      ...[-0.46, -0.37, -0.28, -0.19, 0.19, 0.28, 0.37, 0.46].map((gx) => ({
        geo: new THREE.BoxGeometry(0.022, 0.37, 0.06),
        matrix: makeTransform(gx, 0.90, -2.29),
      })),
      // 3D Mercedes-Benz three-pointed star & outer ring badge!
      { geo: new THREE.TorusGeometry(0.145, 0.018, 8, 22), matrix: makeTransform(0, 0.90, -2.32) },
      ...[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((ang) => ({
        geo: new THREE.BoxGeometry(0.026, 0.135, 0.026),
        matrix: makeTransform(
          Math.sin(ang) * 0.066,
          0.90 + Math.cos(ang) * 0.066,
          -2.32,
          0,
          0,
          -ang,
        ),
      })),
      // Stainless chrome spare-tire outer surround ring on rear tailgate!
      { geo: new THREE.TorusGeometry(0.42, 0.032, 10, 24), matrix: makeTransform(0, 1.16, 2.41) },
      // Chrome circular headlight outer bezels
      { geo: new THREE.TorusGeometry(0.155, 0.018, 8, 18), matrix: makeTransform(-0.70, 0.90, -2.28) },
      { geo: new THREE.TorusGeometry(0.155, 0.018, 8, 18), matrix: makeTransform(0.70, 0.90, -2.28) },
      // Chrome running board outer trim strip
      { geo: new THREE.BoxGeometry(0.03, 0.035, 1.92), matrix: makeTransform(-1.01, 0.34, 0) },
      { geo: new THREE.BoxGeometry(0.03, 0.035, 1.92), matrix: makeTransform(1.01, 0.34, 0) },
      // Authentic AMG G 63 dual SIDE-EXIT chrome exhaust pipes tucked under running boards!
      ...[-1, 1].flatMap((sgn) => [
        {
          geo: new THREE.CylinderGeometry(0.042, 0.042, 0.18, 10),
          matrix: makeTransform(sgn * 0.95, 0.32, 0.72, 0, 0, Math.PI / 2),
        },
        {
          geo: new THREE.CylinderGeometry(0.042, 0.042, 0.18, 10),
          matrix: makeTransform(sgn * 0.95, 0.32, 0.85, 0, 0, Math.PI / 2),
        },
      ]),
    ];

    const glassParts: PlacedGeo[] = [
      // Steep flat iconic G-Class windshield
      { geo: new THREE.BoxGeometry(1.56, 0.68, 0.04), matrix: makeTransform(0, 1.56, -0.89, -0.37, 0, 0) },
      // Side greenhouse windows (inset cleanly between thick upright pillars!)
      { geo: new THREE.BoxGeometry(0.04, 0.60, 2.74), matrix: makeTransform(-0.80, 1.56, 0.68) },
      { geo: new THREE.BoxGeometry(0.04, 0.60, 2.74), matrix: makeTransform(0.80, 1.56, 0.68) },
      // Rear vertical tailgate window
      { geo: new THREE.BoxGeometry(1.48, 0.54, 0.04), matrix: makeTransform(0, 1.58, 2.13) },
    ];

    // Iconic protruding amber front-fender turn-signal lenses!
    const amberParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(0.11, 0.065, 0.19), matrix: makeTransform(-0.79, 1.29, -1.94) },
      { geo: new THREE.BoxGeometry(0.11, 0.065, 0.19), matrix: makeTransform(0.79, 1.29, -1.94) },
    ];

    addWingMirrors(bodyParts, matteParts, glassParts, 0.88, 1.26, -0.78, 0.21, 0.13, 0.14, true);

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gChrome = mergeSimple(chromeParts);
    const gAmber = mergeSimple(amberParts);
    const extraGeos = [gGlass, gMatte, gChrome, gAmber];
    const extraMats = [...mats.all];
    const layers: ExtraLayer[] = [
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gChrome, mat: mats.chromeMat },
      { geo: gAmber, mat: mats.amberMat },
    ];

    // Signature round LED DRL ring headlights!
    const headlightGeo = mergeParts([
      { geo: new THREE.TorusGeometry(0.125, 0.024, 8, 18), color: 0xffffff, matrix: makeTransform(-0.70, 0.90, -2.29) },
      { geo: new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12), color: 0xfffce0, matrix: makeTransform(-0.70, 0.90, -2.28, Math.PI / 2, 0, 0) },
      { geo: new THREE.TorusGeometry(0.125, 0.024, 8, 18), color: 0xffffff, matrix: makeTransform(0.70, 0.90, -2.29) },
      { geo: new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12), color: 0xfffce0, matrix: makeTransform(0.70, 0.90, -2.28, Math.PI / 2, 0, 0) },
    ]);

    const brakeGeoL = new THREE.BoxGeometry(0.30, 0.12, 0.07);
    brakeGeoL.translate(-0.72, 0.72, 2.24);
    const brakeGeoR = new THREE.BoxGeometry(0.30, 0.12, 0.07);
    brakeGeoR.translate(0.72, 0.72, 2.24);

    models.push(
      finalize({
        id: 'mercedesg63',
        brand: 'MERCEDES',
        model: 'G 63',
        displayName: 'Mercedes-Benz G 63',
        paints: [0x1b2028, 0xf1f4f8, 0x6b7280, 0x1a3a30], // Obsidian Black, Polar White, Selenite Grey, Emerald Green
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.48,
        plateZ: 2.31,
        badgeY: 1.72,
        badgeZ: 2.18,
        grilleY: 0.90,
        grilleZ: -2.30,
        grilleW: 1.02,
        grilleH: 0.34,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.89, wr, fa],
          [0.89, wr, fa],
          [-0.89, wr, ra],
          [0.89, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        extraGeos,
        extraMats,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  // =========================================================================
  // 4. TESLA MODEL 3 (Ultra-clean grille-less duckbill nose + panoramic glass roof!)
  // =========================================================================
  {
    const halfW = 0.93;
    const halfL = 2.35;
    const wr = 0.34;
    const fa = -1.40;
    const ra = 1.38;
    const mats = createCarMaterialSet();
    const extraTextures: THREE.Texture[] = [];

    const s = new THREE.Shape();
    traceSill(s, -2.28, 2.26, 0.19, fa, ra, wr + 0.055, wr);
    s.lineTo(2.30, 0.56);
    s.lineTo(2.18, 0.92);
    s.lineTo(1.66, 0.96);
    s.lineTo(-1.10, 0.87);
    s.quadraticCurveTo(-1.76, 0.74, -2.22, 0.54); // Ultra-clean aerodynamic duckbill nose!
    s.quadraticCurveTo(-2.34, 0.42, -2.28, 0.19);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.84, 0.048, 16), {
      halfW: 0.92,
      frontZ: -2.28,
      rearZ: 2.30,
      sillY: 0.19,
      beltY: 0.92,
      frontWrapLen: 0.60,
      frontWrapTaper: 0.19,
      rearWrapLen: 0.54,
      rearWrapTaper: 0.15,
      rockerPinch: 0.046,
      shoulderPinch: 0.075,
      doorBulge: 0.038,
      hoodMaxZ: -1.04,
      hoodCrownY: -0.015, // Clean low duckbill center hood
    });

    // Sweeping panoramic glass dome curve spanning windshield header -> rear decklid
    const domeProfile = (v: number): { y: number; z: number; hw: number } => {
      const z = -1.08 + v * 2.74; // -1.08 to +1.66
      const y = 0.88 + 0.57 * Math.sin(Math.pow(v, 0.84) * Math.PI);
      const hw = 0.73 - 0.12 * Math.sin(v * Math.PI);
      return { y, z, hw };
    };

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Body-colored side roof cant rails framing the seamless all-glass panoramic roof!
    for (const sgn of [-1, 1]) {
      const steps = 10;
      for (let i = 0; i < steps; i++) {
        const p0 = domeProfile(i / steps);
        const p1 = domeProfile((i + 1) / steps);
        bodyParts.push({
          geo: makeBeamBetween(
            new THREE.Vector3(sgn * p0.hw, p0.y, p0.z),
            new THREE.Vector3(sgn * p1.hw, p1.y, p1.z),
            0.048,
            0.052,
          ),
        });
      }
    }

    const matteParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(1.38, 0.34, 3.85), matrix: makeTransform(0, 0.36, 0) },
      ...buildWheelWellLiners(
        [
          [-0.84, wr, fa],
          [0.84, wr, fa],
          [-0.84, wr, ra],
          [0.84, wr, ra],
        ],
        wr + 0.052,
        0.33,
      ),
      // Clean minimalist lower bumper intake slot (NO upper grille!)
      { geo: new THREE.BoxGeometry(1.22, 0.13, 0.10), matrix: makeTransform(0, 0.28, -2.26) },
      // Sleek rear lower aero diffuser
      { geo: new THREE.BoxGeometry(1.40, 0.18, 0.14), matrix: makeTransform(0, 0.28, 2.26) },
      // Flush black door handles (Tesla signature!)
      { geo: new THREE.BoxGeometry(0.02, 0.028, 0.18), matrix: makeTransform(-0.89, 0.80, -0.08) },
      { geo: new THREE.BoxGeometry(0.02, 0.028, 0.18), matrix: makeTransform(0.89, 0.80, -0.08) },
      { geo: new THREE.BoxGeometry(0.02, 0.028, 0.18), matrix: makeTransform(-0.89, 0.81, 0.82) },
      { geo: new THREE.BoxGeometry(0.02, 0.028, 0.18), matrix: makeTransform(0.89, 0.81, 0.82) },
      // Subtle recessed black headlight housings
      { geo: new THREE.BoxGeometry(0.42, 0.09, 0.08), matrix: makeTransform(-0.60, 0.64, -2.18, 0, 0.28, 0) },
      { geo: new THREE.BoxGeometry(0.42, 0.09, 0.08), matrix: makeTransform(0.60, 0.64, -2.18, 0, -0.28, 0) },
    ];

    const glossParts: PlacedGeo[] = [
      // Gloss-black Tesla B-pillar blackout divider
      { geo: makeBeamBetween(new THREE.Vector3(-0.73, 0.90, 0.22), new THREE.Vector3(-0.61, 1.44, 0.24), 0.045, 0.05) },
      { geo: makeBeamBetween(new THREE.Vector3(0.73, 0.90, 0.22), new THREE.Vector3(0.61, 1.44, 0.24), 0.045, 0.05) },
      // Minimalist black window trim
      { geo: new THREE.BoxGeometry(0.02, 0.022, 2.38), matrix: makeTransform(-0.73, 0.91, 0.24) },
      { geo: new THREE.BoxGeometry(0.02, 0.022, 2.38), matrix: makeTransform(0.73, 0.91, 0.24) },
    ];

    const glassParts: PlacedGeo[] = [
      // Iconic CONTINUOUS sweeping panoramic all-glass roof dome!
      {
        geo: buildCurvedSlab(12, 22, 0.035, (u, v) => {
          const xNorm = u * 2 - 1;
          const p = domeProfile(v);
          const crown = 0.03 * (1 - xNorm * xNorm);
          return [xNorm * (p.hw - 0.015), p.y + crown, p.z];
        }),
      },
      // Recessed tumbled-home side windows
      ...[-1, 1].map((sgn) => ({
        geo: buildCurvedPanel(
          1,
          14,
          (u, v) => {
            const p = domeProfile(0.04 + v * 0.92);
            const yBot = 0.90 + 0.02 * v;
            const yTop = Math.max(yBot + 0.02, p.y - 0.02);
            const y = yBot + (yTop - yBot) * u;
            const x = sgn * (0.74 + (p.hw - 0.74) * u);
            return [x, y, p.z];
          },
          sgn > 0,
        ),
      })),
    ];

    addWingMirrors(bodyParts, matteParts, glassParts, 0.81, 0.92, -0.68, 0.19, 0.088, 0.125);

    const extraGeos: THREE.BufferGeometry[] = [];
    const extraMats: THREE.Material[] = [...mats.all];
    const layers: ExtraLayer[] = [];

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gGloss = mergeSimple(glossParts);
    extraGeos.push(gGlass, gMatte, gGloss);
    layers.push(
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gGloss, mat: mats.glossBlackMat },
    );

    // Crisp silver Tesla T emblem on the duckbill nose!
    const crestTex = createCrestTex('teslamodel3');
    if (crestTex) {
      extraTextures.push(crestTex);
      const crestGeo = new THREE.PlaneGeometry(0.14, 0.14);
      crestGeo.rotateX(-Math.PI / 2 - 0.44);
      crestGeo.translate(0, 0.625, -2.06);
      const crestMat = new THREE.MeshBasicMaterial({ map: crestTex, transparent: true });
      extraGeos.push(crestGeo);
      extraMats.push(crestMat);
      layers.push({ geo: crestGeo, mat: crestMat });
    }

    const headlightGeo = mergeParts([
      { geo: new THREE.BoxGeometry(0.39, 0.052, 0.06), color: 0xf8fafc, matrix: makeTransform(-0.60, 0.64, -2.21, 0, 0.28, 0) },
      { geo: new THREE.BoxGeometry(0.39, 0.052, 0.06), color: 0xf8fafc, matrix: makeTransform(0.60, 0.64, -2.21, 0, -0.28, 0) },
    ]);

    // Sleek boomerang LED taillights!
    const brakeGeoL = mergeParts([
      { geo: new THREE.BoxGeometry(0.46, 0.06, 0.06), color: 0xff1f2d, matrix: makeTransform(-0.60, 0.80, 2.27) },
      { geo: new THREE.BoxGeometry(0.12, 0.12, 0.07), color: 0xff1f2d, matrix: makeTransform(-0.79, 0.82, 2.25, 0, -0.25, 0) },
    ]);
    const brakeGeoR = mergeParts([
      { geo: new THREE.BoxGeometry(0.46, 0.06, 0.06), color: 0xff1f2d, matrix: makeTransform(0.60, 0.80, 2.27) },
      { geo: new THREE.BoxGeometry(0.12, 0.12, 0.07), color: 0xff1f2d, matrix: makeTransform(0.79, 0.82, 2.25, 0, 0.25, 0) },
    ]);

    models.push(
      finalize({
        id: 'teslamodel3',
        brand: 'TESLA',
        model: 'MODEL 3',
        displayName: 'Tesla Model 3',
        paints: [0xf3f6fa, 0x1c3a6b, 0xb81d24, 0x464e59], // Pearl White, Deep Blue, Ultra Red, Stealth Grey
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.48,
        plateZ: 2.31,
        badgeY: 0.80,
        badgeZ: 2.28,
        grilleY: 0.28,
        grilleZ: -2.29,
        grilleW: 0.90,
        grilleH: 0.12,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.84, wr, fa],
          [0.84, wr, fa],
          [-0.84, wr, ra],
          [0.84, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        extraGeos,
        extraMats,
        extraTextures,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  // =========================================================================
  // 5. TOYOTA RAV4 (Angular modern crossover SUV + trapezoidal black cladding + roof rails!)
  // =========================================================================
  {
    const halfW = 0.93;
    const halfL = 2.30;
    const wr = 0.38;
    const fa = -1.36;
    const ra = 1.32;
    const mats = createCarMaterialSet();
    const extraTextures: THREE.Texture[] = [];

    const s = new THREE.Shape();
    traceSill(s, -2.22, 2.22, 0.26, fa, ra, wr + 0.07, wr);
    s.lineTo(2.24, 0.66);
    s.lineTo(2.18, 1.06);
    s.lineTo(-1.12, 1.01);
    s.lineTo(-2.10, 0.89);
    s.lineTo(-2.22, 0.56);
    s.closePath();

    const lowerBody = sculptLowerBody(extrudeProfile(s, 1.80, 0.04, 14), {
      halfW: 0.90,
      frontZ: -2.22,
      rearZ: 2.24,
      sillY: 0.26,
      beltY: 1.03,
      frontWrapLen: 0.44,
      frontWrapTaper: 0.14,
      rearWrapLen: 0.40,
      rearWrapTaper: 0.10,
      rockerPinch: 0.035,
      shoulderPinch: 0.06,
      doorBulge: 0.038,
      hoodMaxZ: -1.08,
      hoodCrownY: 0.035,
    });

    const bodyParts: PlacedGeo[] = [{ geo: lowerBody }];

    // Narrower tumbled-home SUV roof panel + rear tailgate spoiler!
    bodyParts.push({
      geo: buildCurvedSlab(10, 14, 0.055, (u, v) => {
        const xNorm = u * 2 - 1;
        const z = -0.44 + v * 2.38; // -0.44 to +1.94
        const crown = 0.032 * (1 - xNorm * xNorm) + 0.015 * Math.sin(v * Math.PI);
        return [xNorm * 0.66, 1.66 + crown, z];
      }),
    });
    // Rear tailgate roof spoiler
    bodyParts.push({
      geo: new THREE.BoxGeometry(1.36, 0.075, 0.24),
      matrix: makeTransform(0, 1.65, 2.02, -0.08, 0, 0),
    });

    // Distinct sculpted SUV A-pillars & angular upswept C-pillars
    for (const sgn of [-1, 1]) {
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.78, 1.01, -1.12),
          new THREE.Vector3(sgn * 0.65, 1.64, -0.42),
          0.062,
          0.068,
        ),
      });
      bodyParts.push({
        geo: makeBeamBetween(
          new THREE.Vector3(sgn * 0.78, 1.05, 1.88),
          new THREE.Vector3(sgn * 0.65, 1.64, 1.66),
          0.095,
          0.11,
        ),
      });
    }

    const matteParts: PlacedGeo[] = [
      { geo: new THREE.BoxGeometry(1.42, 0.42, 3.74), matrix: makeTransform(0, 0.48, 0) },
      ...buildWheelWellLiners(
        [
          [-0.85, wr, fa],
          [0.85, wr, fa],
          [-0.85, wr, ra],
          [0.85, wr, ra],
        ],
        wr + 0.065,
        0.36,
      ),
      // Bold TRAPEZOIDAL matte-black RAV4 wheel-arch cladding + lower rocker cladding!
      ...[-1, 1].flatMap((sgn) => [
        { geo: new THREE.BoxGeometry(0.10, 0.11, 0.68), matrix: makeTransform(sgn * 0.89, 0.85, fa) },
        { geo: new THREE.BoxGeometry(0.10, 0.34, 0.14), matrix: makeTransform(sgn * 0.89, 0.66, fa - 0.40, 0.35, 0, 0) },
        { geo: new THREE.BoxGeometry(0.10, 0.34, 0.14), matrix: makeTransform(sgn * 0.89, 0.66, fa + 0.40, -0.35, 0, 0) },
        { geo: new THREE.BoxGeometry(0.10, 0.11, 0.68), matrix: makeTransform(sgn * 0.89, 0.85, ra) },
        { geo: new THREE.BoxGeometry(0.10, 0.34, 0.14), matrix: makeTransform(sgn * 0.89, 0.66, ra - 0.40, 0.35, 0, 0) },
        { geo: new THREE.BoxGeometry(0.10, 0.34, 0.14), matrix: makeTransform(sgn * 0.89, 0.66, ra + 0.40, -0.35, 0, 0) },
        { geo: new THREE.BoxGeometry(0.10, 0.16, 1.78), matrix: makeTransform(sgn * 0.89, 0.32, -0.02) },
      ]),
      // Rugged hexagonal front grille cutout
      { geo: new THREE.BoxGeometry(1.12, 0.36, 0.10), matrix: makeTransform(0, 0.68, -2.21) },
      // Horizontal grille bars
      ...[0.56, 0.68, 0.80].map((gy) => ({
        geo: new THREE.BoxGeometry(1.06, 0.032, 0.06),
        matrix: makeTransform(0, gy, -2.25),
      })),
      // Raised matte-black roof rails!
      ...[-0.62, 0.62].flatMap((rx) => [
        { geo: new THREE.BoxGeometry(0.055, 0.045, 2.02), matrix: makeTransform(rx, 1.74, 0.72) },
        { geo: new THREE.BoxGeometry(0.055, 0.08, 0.12), matrix: makeTransform(rx, 1.70, -0.18) },
        { geo: new THREE.BoxGeometry(0.055, 0.08, 0.12), matrix: makeTransform(rx, 1.70, 0.72) },
        { geo: new THREE.BoxGeometry(0.055, 0.08, 0.12), matrix: makeTransform(rx, 1.70, 1.62) },
      ]),
      // B & D pillar blackouts ("floating roof" look)
      { geo: makeBeamBetween(new THREE.Vector3(-0.78, 1.03, 0.24), new THREE.Vector3(-0.65, 1.64, 0.26), 0.055, 0.05) },
      { geo: makeBeamBetween(new THREE.Vector3(0.78, 1.03, 0.24), new THREE.Vector3(0.65, 1.64, 0.26), 0.055, 0.05) },
      // Front/rear lower bumper fascia
      { geo: new THREE.BoxGeometry(1.76, 0.18, 0.14), matrix: makeTransform(0, 0.34, -2.19) },
      { geo: new THREE.BoxGeometry(1.76, 0.18, 0.14), matrix: makeTransform(0, 0.35, 2.21) },
    ];

    const skidParts: PlacedGeo[] = [
      // Silver front & rear skid plates
      { geo: new THREE.BoxGeometry(1.10, 0.10, 0.10), matrix: makeTransform(0, 0.33, -2.24) },
      { geo: new THREE.BoxGeometry(1.10, 0.10, 0.10), matrix: makeTransform(0, 0.34, 2.26) },
    ];

    const chromeParts: PlacedGeo[] = [
      // Rear chrome tailgate accent strip
      { geo: new THREE.BoxGeometry(0.92, 0.032, 0.05), matrix: makeTransform(0, 1.04, 2.23) },
    ];
    addExhaustTip(chromeParts, matteParts, -0.58, 0.34, 2.24, 0.044, 0.12);
    addExhaustTip(chromeParts, matteParts, 0.58, 0.34, 2.24, 0.044, 0.12);

    const glassParts: PlacedGeo[] = [
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = -1.12 + v * 0.70;
          const y = 1.01 + v * 0.63 + 0.02 * (1 - xNorm * xNorm);
          const hw = 0.76 - v * 0.12;
          return [xNorm * hw, y, z - 0.03 * (1 - xNorm * xNorm)];
        }),
      },
      {
        geo: buildCurvedPanel(8, 6, (u, v) => {
          const xNorm = u * 2 - 1;
          const z = 1.92 + v * 0.28;
          const y = 1.63 - v * 0.56 + 0.015 * (1 - xNorm * xNorm);
          const hw = 0.64 + v * 0.12;
          return [xNorm * hw, y, z + 0.02 * (1 - xNorm * xNorm)];
        }),
      },
      ...[-1, 1].map((sgn) => ({
        geo: buildCurvedPanel(
          1,
          10,
          (u, v) => {
            const z = -1.04 + v * 2.94;
            const yBot = 1.02 + 0.03 * v;
            let yTop: number;
            if (v < 0.22) yTop = 1.02 + (v / 0.22) * 0.62;
            else if (v > 0.88) yTop = 1.64 - ((v - 0.88) / 0.12) * 0.58;
            else yTop = 1.64;
            const y = yBot + (yTop - yBot) * u;
            const x = sgn * (0.78 - 0.13 * u * ((yTop - yBot) / 0.62));
            return [x, y, z];
          },
          sgn > 0,
        ),
      })),
    ];

    addWingMirrors(bodyParts, matteParts, glassParts, 0.84, 1.08, -0.78, 0.20, 0.11, 0.135);

    const extraGeos: THREE.BufferGeometry[] = [];
    const extraMats: THREE.Material[] = [...mats.all];
    const layers: ExtraLayer[] = [];

    const gGlass = mergeSimple(glassParts);
    const gMatte = mergeSimple(matteParts);
    const gSkid = mergeSimple(skidParts);
    const gChrome = mergeSimple(chromeParts);
    extraGeos.push(gGlass, gMatte, gSkid, gChrome);
    layers.push(
      { geo: gGlass, mat: mats.glassMat },
      { geo: gMatte, mat: mats.matteBlackMat, castShadow: true },
      { geo: gSkid, mat: mats.silverSkidMat },
      { geo: gChrome, mat: mats.chromeMat },
    );

    const crestTex = createCrestTex('toyotarav4');
    if (crestTex) {
      extraTextures.push(crestTex);
      const crestGeo = new THREE.PlaneGeometry(0.18, 0.14);
      crestGeo.rotateY(Math.PI);
      crestGeo.translate(0, 0.83, -2.265);
      const crestMat = new THREE.MeshBasicMaterial({ map: crestTex, transparent: true });
      extraGeos.push(crestGeo);
      extraMats.push(crestMat);
      layers.push({ geo: crestGeo, mat: crestMat });
    }

    const headlightGeo = mergeParts([
      { geo: new THREE.BoxGeometry(0.40, 0.085, 0.07), color: 0xffffff, matrix: makeTransform(-0.62, 0.84, -2.22, 0, 0.20, 0) },
      { geo: new THREE.BoxGeometry(0.40, 0.085, 0.07), color: 0xffffff, matrix: makeTransform(0.62, 0.84, -2.22, 0, -0.20, 0) },
    ]);

    const brakeGeoL = new THREE.BoxGeometry(0.42, 0.12, 0.07);
    brakeGeoL.translate(-0.64, 1.01, 2.24);
    const brakeGeoR = new THREE.BoxGeometry(0.42, 0.12, 0.07);
    brakeGeoR.translate(0.64, 1.01, 2.24);

    models.push(
      finalize({
        id: 'toyotarav4',
        brand: 'TOYOTA',
        model: 'RAV4',
        displayName: 'Toyota RAV4',
        paints: [0x213b5c, 0xb8c2cc, 0xf0f3f7, 0x8e1e2b], // Blueprint Navy, Silver Sky, Ice Cap White, Ruby Flare
        halfW,
        halfL,
        wheelRadius: wr,
        plateY: 0.56,
        plateZ: 2.26,
        badgeY: 0.96,
        badgeZ: 2.245,
        grilleY: 0.68,
        grilleZ: -2.26,
        grilleW: 1.04,
        grilleH: 0.30,
        useEmbeddedGrilleAndBadge: true,
        axlePositions: [
          [-0.85, wr, fa],
          [0.85, wr, fa],
          [-0.85, wr, ra],
          [0.85, wr, ra],
        ],
        bodyGeo: mergeSimple(bodyParts),
        trimGeo: mergeParts([]),
        headlightGeo,
        brakeGeoL,
        brakeGeoR,
        extraGeos,
        extraMats,
        extraTextures,
        addExtras: buildExtraLayersAdder(layers),
      }),
    );
  }

  return models;
}
