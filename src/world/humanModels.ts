import * as THREE from 'three';

export type HumanBuild =
  | 'curvy-petite'
  | 'slender-tall'
  | 'athletic-fit'
  | 'average-young'
  | 'broad-strong';

export type HumanOutfit =
  | 'midi-dress'
  | 'crop-skirt'
  | 'athleisure'
  | 'trench-moto'
  | 'knit-skirt'
  | 'tailored-blazer'
  | 'sweater-jeans'
  | 'tee-chinos';

export type HumanHairStyle =
  | 'long-wavy'
  | 'high-ponytail'
  | 'french-bob'
  | 'top-knot'
  | 'curly-afro'
  | 'half-up-waves'
  | 'side-swept-crop'
  | 'modern-fade'
  | 'fringe-bangs';

export type HumanPose = 'standing' | 'walking' | 'jogging' | 'seated' | 'cycling';

export interface HumanCreateOptions {
  seed: number;
  build?: HumanBuild;
  outfit?: HumanOutfit;
  hairStyle?: HumanHairStyle;
  includeScarf?: boolean;
  includeCrossbodyBag?: boolean;
  hasCup?: boolean;
  hasPhone?: boolean;
  allowCap?: boolean;
  forCyclist?: boolean;
  isEvening?: boolean;
  forceAthleisure?: boolean;
  /** Weight styling toward Plateau Mont-Royal black-on-black layers, caps/beanies & fringe bangs. */
  plateauStyle?: boolean;
}

export interface RealisticHumanRig {
  group: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  pelvisMesh: THREE.Mesh;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftFoot: THREE.Group;
  rightFoot: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  tuque: THREE.Mesh;
  cap: THREE.Mesh | null;
  helmet: THREE.Mesh | null;
  hair: THREE.Mesh;
  phoneMesh: THREE.Mesh | null;
  build: HumanBuild;
  outfit: HumanOutfit;
  hairStyle: HumanHairStyle;
  skinToneHex: number;
  hairHidesUnderHat: boolean;
  alwaysTuque: boolean;
  hasCup: boolean;
}

export interface HumanModelLibraryOptions {
  isLowQuality?: boolean;
}

export const HUMAN_BUILDS: readonly HumanBuild[] = [
  'curvy-petite',
  'slender-tall',
  'athletic-fit',
  'average-young',
  'broad-strong',
];

export const HUMAN_OUTFITS: readonly HumanOutfit[] = [
  'midi-dress',
  'crop-skirt',
  'athleisure',
  'trench-moto',
  'knit-skirt',
  'tailored-blazer',
  'sweater-jeans',
  'tee-chinos',
];

export const HUMAN_HAIR_STYLES: readonly HumanHairStyle[] = [
  'long-wavy',
  'high-ponytail',
  'french-bob',
  'top-knot',
  'curly-afro',
  'half-up-waves',
  'side-swept-crop',
  'modern-fade',
  'fringe-bangs',
];

/**
 * 10 authentic Montreal skin tones with weighted demographic distribution (~65% Québécois/European
 * fair-to-olive tones, ~35% Maghrebi/Middle Eastern, East Asian, South Asian, Latino & Black/Haitian).
 */
const UNIQUE_SKIN_HEXES = [
  0xf5d6c1, // 0: porcelain
  0xf0c9b0, // 1: fair-rosy
  0xeac0a0, // 2: warm ivory
  0xe3b48e, // 3: light beige
  0xd8a378, // 4: sunkissed tan
  0xca9469, // 5: Mediterranean olive
  0xc08a5f, // 6: golden-olive (Maghrebi / Middle Eastern)
  0xae764d, // 7: warm bronze (South Asian / Latino)
  0x8b5839, // 8: rich chestnut (Black / Haitian-Montréalais)
  0x5d3925, // 9: deep espresso (Black / Afro-Montréalais)
] as const;

const WEIGHTED_SKIN_INDICES = [
  0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 2, // 13/20 (65%) fair -> olive
  6, 6, 7, 7, 8, 8, 9, // 7/20 (35%) diverse Montreal tones
] as const;

const HAIR_COLORS = [
  0xdcb873, // golden blonde
  0xc79a58, // honey blonde
  0x8f6038, // caramel brunette
  0x5c3a22, // chestnut
  0x362217, // espresso
  0x171413, // jet black
  0x8c3f23, // copper auburn
  0xd8cfc2, // soft platinum
] as const;

const EYE_COLORS = ['#3b5e7a', '#4e6b4a', '#6b4d2e', '#3a2417', '#5a4630'] as const;

const LIP_COLORS_LIGHT = ['#c97b74', '#be6d6a', '#cf847c', '#b46260'] as const;
const LIP_COLORS_DARK = ['#9e5850', '#874842', '#7d443e', '#94524b'] as const;

const DRESS_COLORS = [
  0x115e46, // emerald satin
  0x1b1e24, // Parisian noir
  0x822036, // burgundy velvet
  0xc76d7f, // dusty rose silk
  0x1d4ed8, // cobalt satin
  0xe8dcc8, // champagne cream
  0xb85234, // warm terracotta
  0x5b2c6f, // deep plum
  0x2c6e78, // deep teal
] as const;

const TOP_COLORS = [
  0xf7f4ef, // crisp ivory
  0x181a1f, // jet black
  0xc76d7f, // blush rose
  0x3b5949, // sage
  0x8c2d3e, // wine
  0x2b4263, // cobalt-navy
  0xd6b588, // warm sand
  0xb86240, // terracotta
  0x6b7c59, // olive
] as const;

const ATHLEISURE_COLORS = [
  0x1b1d22, // stealth black
  0x4f6351, // sage gym set
  0x6c2d3e, // berry wine set
  0x3d2e29, // espresso brown set
  0x233c59, // slate navy set
  0x8a7568, // warm taupe set
] as const;

const COAT_COLORS = [
  0xc59a63, // Montreal camel trench
  0xe4ddd1, // ivory wool overcoat
  0x1c3252, // deep navy
  0x483126, // espresso wool
  0x4a5d46, // olive parka
  0x2a313c, // editorial charcoal
  0x7e2238, // berry trench
  0x9a4b2b, // rust wool
  0x23201e, // black leather moto
] as const;

const PANTS_COLORS = [
  0x1c2433, // dark indigo denim
  0x2d4a6e, // medium wash denim
  0x6e8aa8, // vintage light denim
  0x1b1e24, // black tailored
  0x5d4f40, // warm khaki chino
  0x2f3b33, // olive chino
  0xcbc2b5, // cream trouser
] as const;

const SHOE_COLORS = [
  0xf4f6f8, // crisp white sneaker
  0x181a1f, // noir boot/sneaker
  0x5f3d26, // cognac leather boot
  0x3f1e24, // oxblood loafer
  0xd8cfc4, // cream sneaker
] as const;

const SCARF_COLORS = [0xd9465f, 0xe8ad38, 0x3b96c8, 0xf1ece2, 0x268b6d, 0xb85239] as const;
const BERET_COLORS = [0x9f1239, 0x1e2024, 0xd4b895, 0x1e3a5f, 0x4b5d47] as const;
const CAP_COLORS = [0x1d3557, 0x7f1d1d, 0x2a4d3e, 0x2b2d34, 0xd8cfc4] as const;
const HELMET_COLORS = [0xf8fafc, 0x181b20, 0x0ea5e9, 0xd92d38, 0x3b6e5c, 0xe8b948] as const;
const PLATEAU_BLACK_COATS = [0x141619, 0x1c1e22, 0x222428, 0x111214, 0x2a2d32] as const;
const PLATEAU_BLACK_TOPS = [0x15171b, 0x1d2024, 0x26282e, 0x101113, 0x303238] as const;
const PLATEAU_BLACK_PANTS = [0x121417, 0x1a1c20, 0x23262b, 0x151618] as const;
const PLATEAU_BLACK_DRESSES = [0x131519, 0x1b1d22, 0x24262b, 0x101114] as const;
const PLATEAU_BLACK_SHOES = [0x141619, 0x1c1e22, 0x101113, 0x2a2a2d] as const;
const PLATEAU_SCARVES = [0x1c1e22, 0x2b2e33, 0x383a40, 0x18191c, 0x565960] as const;
const PLATEAU_CAPS = [0x15171a, 0x1e2024, 0x282b30, 0x121315, 0x33363b] as const;

const BAG_COLORS = [0x241d19, 0x6e4228, 0xe8dcc4, 0x2a3b4f, 0x7f2035] as const;

function mergePlainGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const expanded: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    expanded.push(g);
    if (g !== raw) raw.dispose();
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const g of expanded) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, off * 3);
    norm.set(n.array as Float32Array, off * 3);
    off += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.computeBoundingSphere();
  return merged;
}

function makeColoredPart(
  geo: THREE.BufferGeometry,
  color: number,
  opts?: {
    scale?: readonly [number, number, number];
    rot?: readonly [number, number, number];
    pos?: readonly [number, number, number];
  },
): { geo: THREE.BufferGeometry; color: number } {
  if (opts?.scale) geo.scale(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (opts?.rot) {
    if (opts.rot[0]) geo.rotateX(opts.rot[0]);
    if (opts.rot[1]) geo.rotateY(opts.rot[1]);
    if (opts.rot[2]) geo.rotateZ(opts.rot[2]);
  }
  if (opts?.pos) geo.translate(opts.pos[0], opts.pos[1], opts.pos[2]);
  return { geo, color };
}

function mergeColoredGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; color: number }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    prepared.push({ g, c: new THREE.Color(part.color) });
    if (g !== part.geo) part.geo.dispose();
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const { g, c } of prepared) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, off * 3);
    norm.set(n.array as Float32Array, off * 3);
    for (let i = 0; i < p.count; i++) {
      const idx = (off + i) * 3;
      col[idx] = c.r;
      col[idx + 1] = c.g;
      col[idx + 2] = c.b;
    }
    off += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function shadeHex(hex: number, mult: number): string {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * mult)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * mult)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * mult)));
  return `rgb(${r},${g},${b})`;
}

/**
 * Paint a natural equirectangular face texture centered on u = 0.5 (x = 128).
 * Paired with `headGeo.rotateY(-Math.PI / 2)` so u = 0.5 maps squarely to +Z (front of head).
 */
function createFaceCanvasTexture(
  skinHex: number,
  variantIdx: number,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const isDark = variantIdx >= 7;
  // Base warm skin tone
  ctx.fillStyle = hexToCss(skinHex);
  ctx.fillRect(0, 0, 256, 256);

  // Subtle ambient neck/chin shadow band (starts below lower lip so mouth/chin stay clean & warm)
  const chinGrad = ctx.createLinearGradient(0, 166, 0, 232);
  chinGrad.addColorStop(0, 'rgba(0,0,0,0)');
  chinGrad.addColorStop(1, 'rgba(35,16,8,0.18)');
  ctx.fillStyle = chinGrad;
  ctx.fillRect(0, 166, 256, 66);

  // Subtle forehead highlight glow
  const foreGrad = ctx.createRadialGradient(128, 102, 4, 128, 102, 34);
  foreGrad.addColorStop(0, isDark ? 'rgba(255,220,190,0.12)' : 'rgba(255,248,242,0.22)');
  foreGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = foreGrad;
  ctx.fillRect(88, 68, 80, 64);

  // Soft youthful rosy cheek blush
  const blushAlpha = isDark ? 0.14 : 0.2;
  for (const cx of [104, 152]) {
    const blush = ctx.createRadialGradient(cx, 137, 2, cx, 137, 15);
    blush.addColorStop(0, `rgba(214, 98, 92, ${blushAlpha})`);
    blush.addColorStop(1, 'rgba(214, 98, 92, 0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.arc(cx, 137, 15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle nose bridge highlight & soft side shadows
  ctx.fillStyle = isDark ? 'rgba(255,215,180,0.10)' : 'rgba(255,250,245,0.24)';
  ctx.beginPath();
  ctx.ellipse(128, 129, 3.2, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(40, 20, 10, 0.20)';
  ctx.beginPath();
  ctx.ellipse(123.5, 139, 3.2, 2.1, -0.2, 0, Math.PI * 2);
  ctx.ellipse(132.5, 139, 3.2, 2.1, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Natural nostrils
  ctx.fillStyle = shadeHex(skinHex, 0.42);
  ctx.beginPath();
  ctx.ellipse(125.5, 140, 1.5, 1.0, 0, 0, Math.PI * 2);
  ctx.ellipse(130.5, 140, 1.5, 1.0, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp expressive eyes (white sclera, colored iris, dark pupil, upper lash, catchlight)
  const iris = EYE_COLORS[variantIdx % EYE_COLORS.length];
  for (const [ex, dir] of [
    [113, -1],
    [143, 1],
  ] as const) {
    // Soft crease above lid
    ctx.strokeStyle = 'rgba(52, 28, 16, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ex, 121.5, 7.2, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    // Sclera
    ctx.fillStyle = '#f6f6f4';
    ctx.beginPath();
    ctx.ellipse(ex, 120, 7.0, 4.0, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iris
    ctx.fillStyle = variantIdx >= 6 ? '#3a2417' : iris;
    ctx.beginPath();
    ctx.arc(ex, 120, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = '#110d0a';
    ctx.beginPath();
    ctx.arc(ex, 120, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Crisp catchlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 1.2, 118.6, 1.0, 0, Math.PI * 2);
    ctx.fill();

    // Upper lash line
    ctx.strokeStyle = '#1b1412';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ex - 7.4, 119.5);
    ctx.quadraticCurveTo(ex, 115.2, ex + 7.4, 119.5);
    ctx.stroke();

    // Soft subtle lower lash definition
    ctx.strokeStyle = 'rgba(42, 26, 20, 0.28)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(ex - 5.2, 122.4);
    ctx.quadraticCurveTo(ex, 124.2, ex + 5.2, 122.4);
    ctx.stroke();

    // Sculpted eyebrow
    ctx.strokeStyle = variantIdx <= 2 ? '#593e28' : '#241812';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 8.2 * dir, 110.5);
    ctx.quadraticCurveTo(ex + 1.5 * dir, 108.0, ex + 7.8 * dir, 111.5);
    ctx.stroke();
  }

  // Warm youthful smiling lips
  const lipColor = isDark
    ? LIP_COLORS_DARK[variantIdx % LIP_COLORS_DARK.length]
    : LIP_COLORS_LIGHT[variantIdx % LIP_COLORS_LIGHT.length];
  ctx.fillStyle = lipColor;
  ctx.beginPath();
  ctx.moveTo(116, 152.5);
  ctx.quadraticCurveTo(123, 149.2, 128, 151.2);
  ctx.quadraticCurveTo(133, 149.2, 140, 152.5);
  ctx.quadraticCurveTo(128, 159.4, 116, 152.5);
  ctx.closePath();
  ctx.fill();

  // Gentle smile crease / hint of white teeth
  ctx.strokeStyle = 'rgba(252,248,244,0.68)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(120, 152.8);
  ctx.quadraticCurveTo(128, 154.6, 136, 152.8);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sculpted ovoid human head oriented so equirectangular UV u = 0.5 faces +Z.
 */
function buildSculptedHeadGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.132, 16, 12);
  // Rotate so phi = pi (u = 0.5) faces +Z instead of +X
  geo.rotateY(-Math.PI / 2);
  geo.scale(0.92, 1.09, 0.99);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < -0.01) {
      const jawT = Math.min(1, (-y - 0.01) / 0.14);
      const narrowX = 1 - jawT * 0.25;
      const chinZ = z > 0 ? 1 + jawT * 0.08 : 1 - jawT * 0.14;
      pos.setXYZ(i, x * narrowX, y, z * chinZ);
    }
    // Slight soft cheekbones
    if (y > -0.03 && y < 0.025 && z > 0.04) {
      pos.setXYZ(i, x * 1.03, y, z * 1.02);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildNoseGeo(): THREE.BufferGeometry {
  const nose = new THREE.ConeGeometry(0.014, 0.042, 6);
  nose.scale(0.82, 1.0, 1.15);
  nose.rotateX(0.42);
  nose.translate(0, -0.012, 0.131);
  return nose;
}

function buildEarsGeo(): THREE.BufferGeometry {
  const l = new THREE.SphereGeometry(0.024, 6, 5);
  l.scale(0.48, 1.18, 0.85);
  l.translate(-0.121, -0.004, -0.008);
  const r = new THREE.SphereGeometry(0.024, 6, 5);
  r.scale(0.48, 1.18, 0.85);
  r.translate(0.121, -0.004, -0.008);
  return mergePlainGeometries([l, r]);
}

function buildTorsoGeos(): Record<'hourglass' | 'athletic' | 'tailored' | 'cropped', THREE.BufferGeometry> {
  // Hourglass / sculpted feminine torso (for dresses, knits, curvy/slender builds)
  const hg = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.32),
      new THREE.Vector2(0.155, -0.30),
      new THREE.Vector2(0.122, -0.14), // snatched waist
      new THREE.Vector2(0.156, 0.04),
      new THREE.Vector2(0.178, 0.13), // bust curve
      new THREE.Vector2(0.176, 0.22),
      new THREE.Vector2(0.156, 0.275),
      new THREE.Vector2(0.088, 0.296),
      new THREE.Vector2(0.001, 0.298),
    ],
    14,
  );
  hg.scale(1.0, 1.0, 0.78);

  // Cropped fitted top (ends slightly above waist belt for chic high-waist look)
  const crop = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.12),
      new THREE.Vector2(0.124, -0.12),
      new THREE.Vector2(0.156, 0.04),
      new THREE.Vector2(0.18, 0.13),
      new THREE.Vector2(0.176, 0.22),
      new THREE.Vector2(0.154, 0.272),
      new THREE.Vector2(0.086, 0.294),
      new THREE.Vector2(0.001, 0.296),
    ],
    14,
  );
  crop.scale(1.0, 1.0, 0.78);

  // Athletic / toned V-taper torso
  const ath = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.34),
      new THREE.Vector2(0.156, -0.33),
      new THREE.Vector2(0.146, -0.12),
      new THREE.Vector2(0.178, 0.08),
      new THREE.Vector2(0.208, 0.21),
      new THREE.Vector2(0.19, 0.265),
      new THREE.Vector2(0.118, 0.296),
      new THREE.Vector2(0.082, 0.305),
      new THREE.Vector2(0.001, 0.306),
    ],
    14,
  );
  ath.scale(1.02, 1.0, 0.74);

  // Tailored Montreal coat / blazer torso with lapels & standing collar
  const body = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.35),
      new THREE.Vector2(0.178, -0.34),
      new THREE.Vector2(0.16, -0.06),
      new THREE.Vector2(0.192, 0.12),
      new THREE.Vector2(0.212, 0.22),
      new THREE.Vector2(0.192, 0.272),
      new THREE.Vector2(0.118, 0.298),
      new THREE.Vector2(0.084, 0.306),
      new THREE.Vector2(0.001, 0.308),
    ],
    14,
  );
  body.scale(1.0, 1.0, 0.74);
  const lapelL = new THREE.BoxGeometry(0.052, 0.24, 0.03);
  lapelL.rotateZ(0.26);
  lapelL.translate(-0.072, 0.18, 0.14);
  const lapelR = new THREE.BoxGeometry(0.052, 0.24, 0.03);
  lapelR.rotateZ(-0.26);
  lapelR.translate(0.072, 0.18, 0.14);
  const collar = new THREE.CylinderGeometry(0.095, 0.102, 0.055, 12);
  collar.scale(0.95, 1.0, 0.85);
  collar.translate(0, 0.315, -0.008);

  return {
    hourglass: hg,
    cropped: crop,
    athletic: ath,
    tailored: mergePlainGeometries([body, lapelL, lapelR, collar]),
  };
}

function buildFlaredSkirtGeo(lengthM: number, bottomRadius: number, pleatAmp: number): THREE.BufferGeometry {
  const segs = 24;
  const rings = 5;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const y = 0.05 - v * lengthM;
    const baseR = 0.142 + (bottomRadius - 0.142) * Math.pow(v, 0.82);
    for (let s = 0; s <= segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const pleat = Math.sin(ang * 12) * pleatAmp * v;
      const rad = baseR + pleat;
      positions.push(Math.cos(ang) * rad, y, Math.sin(ang) * rad * 0.86);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 2-segment anatomical thigh (y=0 to y=-0.39) and calf/shin (y=0 to y=-0.365).
 */
function buildThighGeo(radiusScale = 1): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 0.045),
      new THREE.Vector2(0.072 * radiusScale, 0.03),
      new THREE.Vector2(0.078 * radiusScale, -0.09),
      new THREE.Vector2(0.068 * radiusScale, -0.24),
      new THREE.Vector2(0.056 * radiusScale, -0.37),
      new THREE.Vector2(0.049 * radiusScale, -0.4),
      new THREE.Vector2(0.001, -0.405),
    ],
    10,
  );
  geo.scale(0.95, 1.0, 1.04);
  return geo;
}

function buildShinGeo(radiusScale = 1): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 0.03),
      new THREE.Vector2(0.05 * radiusScale, 0.018),
      new THREE.Vector2(0.056 * radiusScale, -0.105), // sculpted calf muscle!
      new THREE.Vector2(0.048 * radiusScale, -0.22),
      new THREE.Vector2(0.037 * radiusScale, -0.355),
      new THREE.Vector2(0.001, -0.365),
    ],
    10,
  );
  geo.scale(0.95, 1.0, 1.02);
  return geo;
}

/**
 * 2-segment anatomical upper arm (y=0 to y=-0.27) and forearm (y=0 to y=-0.25).
 */
function buildUpperArmGeo(radiusScale = 1): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 0.038),
      new THREE.Vector2(0.052 * radiusScale, 0.025),
      new THREE.Vector2(0.05 * radiusScale, -0.1),
      new THREE.Vector2(0.043 * radiusScale, -0.24),
      new THREE.Vector2(0.038 * radiusScale, -0.275),
      new THREE.Vector2(0.001, -0.28),
    ],
    8,
  );
}

function buildForearmGeo(radiusScale = 1): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 0.025),
      new THREE.Vector2(0.04 * radiusScale, 0.016),
      new THREE.Vector2(0.041 * radiusScale, -0.07),
      new THREE.Vector2(0.032 * radiusScale, -0.22),
      new THREE.Vector2(0.029 * radiusScale, -0.252),
      new THREE.Vector2(0.001, -0.258),
    ],
    8,
  );
}

/**
 * Rounded sneaker/boot grounded strictly at local y = 0.000 (attached at y = -0.41 under knee).
 */
function buildGroundedShoeGeo(): THREE.BufferGeometry {
  const sole = new THREE.CylinderGeometry(0.05, 0.052, 0.022, 10);
  sole.scale(1.0, 1.0, 2.08);
  sole.translate(0, 0.011, 0.042);

  const heel = new THREE.SphereGeometry(0.046, 8, 6);
  heel.scale(0.98, 0.85, 1.15);
  heel.translate(0, 0.046, -0.014);

  const vamp = new THREE.SphereGeometry(0.048, 10, 7);
  vamp.scale(0.96, 0.65, 1.72);
  vamp.translate(0, 0.04, 0.055);

  const merged = mergePlainGeometries([sole, heel, vamp]);
  const pos = merged.attributes.position as THREE.BufferAttribute;
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < minY) minY = pos.getY(i);
  }
  if (Number.isFinite(minY) && Math.abs(minY) > 1e-6) {
    merged.translate(0, -minY, 0);
  }
  return merged;
}

function buildHandGeo(): THREE.BufferGeometry {
  const palm = new THREE.SphereGeometry(0.035, 8, 6);
  palm.scale(0.76, 1.24, 0.96);
  const thumb = new THREE.CapsuleGeometry(0.012, 0.024, 3, 5);
  thumb.rotateZ(0.45);
  thumb.translate(0.024, 0.01, 0.02);
  return mergePlainGeometries([palm, thumb]);
}

function buildHairGeometries(): Record<HumanHairStyle, THREE.BufferGeometry> {
  // 0: Long flowing wavy hair
  const lwCrown = new THREE.SphereGeometry(0.144, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.56);
  lwCrown.scale(0.96, 1.07, 1.05);
  lwCrown.translate(0, 0.024, -0.012);
  const lwBack = new THREE.CapsuleGeometry(0.1, 0.3, 5, 8);
  lwBack.scale(1.34, 1.0, 0.68);
  lwBack.translate(0, -0.15, -0.078);
  const lwL = new THREE.CapsuleGeometry(0.042, 0.25, 4, 6);
  lwL.rotateZ(0.09);
  lwL.translate(-0.114, -0.11, 0.015);
  const lwR = new THREE.CapsuleGeometry(0.042, 0.25, 4, 6);
  lwR.rotateZ(-0.09);
  lwR.translate(0.114, -0.11, 0.015);

  // 1: High energetic ponytail
  const ptCrown = new THREE.SphereGeometry(0.14, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  ptCrown.scale(0.94, 1.06, 1.02);
  ptCrown.translate(0, 0.02, -0.012);
  const ptBand = new THREE.TorusGeometry(0.036, 0.011, 6, 10);
  ptBand.rotateX(0.4);
  ptBand.translate(0, 0.095, -0.125);
  const ptTail = new THREE.CapsuleGeometry(0.046, 0.24, 5, 8);
  ptTail.rotateX(-0.46);
  ptTail.translate(0, -0.02, -0.195);

  // 2: Sleek French bob
  const bobCrown = new THREE.SphereGeometry(0.143, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  bobCrown.scale(0.96, 1.06, 1.04);
  bobCrown.translate(0, 0.022, -0.012);
  const bobBack = new THREE.CapsuleGeometry(0.09, 0.14, 4, 8);
  bobBack.scale(1.22, 1.0, 0.72);
  bobBack.translate(0, -0.068, -0.072);
  const bobL = new THREE.CapsuleGeometry(0.042, 0.13, 4, 6);
  bobL.rotateZ(0.1);
  bobL.translate(-0.108, -0.052, -0.004);
  const bobR = new THREE.CapsuleGeometry(0.042, 0.13, 4, 6);
  bobR.rotateZ(-0.1);
  bobR.translate(0.108, -0.052, -0.004);

  // 3: Chic messy top knot / bun
  const bunCrown = new THREE.SphereGeometry(0.14, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  bunCrown.scale(0.94, 1.05, 1.02);
  bunCrown.translate(0, 0.02, -0.012);
  const bunKnot = new THREE.SphereGeometry(0.064, 9, 7);
  bunKnot.scale(1.04, 0.94, 1.04);
  bunKnot.translate(0, 0.15, -0.082);

  // 4: Voluminous curly afro / natural coils
  const afMain = new THREE.SphereGeometry(0.168, 12, 9);
  afMain.scale(1.04, 1.0, 1.02);
  afMain.translate(0, 0.052, -0.025);
  const afL = new THREE.SphereGeometry(0.088, 8, 6);
  afL.translate(-0.095, 0.015, -0.026);
  const afR = new THREE.SphereGeometry(0.088, 8, 6);
  afR.translate(0.095, 0.015, -0.026);

  // 5: Half-up long waves
  const huCrown = new THREE.SphereGeometry(0.143, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  huCrown.scale(0.96, 1.06, 1.04);
  huCrown.translate(0, 0.022, -0.012);
  const huKnot = new THREE.SphereGeometry(0.044, 7, 6);
  huKnot.translate(0, 0.115, -0.098);
  const huBack = new THREE.CapsuleGeometry(0.086, 0.25, 4, 8);
  huBack.scale(1.26, 1.0, 0.66);
  huBack.translate(0, -0.125, -0.076);

  // 6: Textured side-swept young crop
  const swCrown = new THREE.SphereGeometry(0.142, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.54);
  swCrown.scale(0.95, 1.06, 1.04);
  swCrown.translate(0.006, 0.024, -0.01);
  const swWave = new THREE.CapsuleGeometry(0.052, 0.135, 4, 6);
  swWave.rotateZ(Math.PI * 0.42);
  swWave.rotateY(-0.2);
  swWave.translate(0.02, 0.124, 0.042);
  const swNape = new THREE.SphereGeometry(0.098, 8, 6);
  swNape.scale(1.04, 0.78, 0.74);
  swNape.translate(0, -0.03, -0.068);

  // 7: Clean modern fade / short crop
  const fdCrown = new THREE.SphereGeometry(0.138, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  fdCrown.scale(0.94, 1.06, 1.02);
  fdCrown.translate(0, 0.028, -0.012);
  const fdNape = new THREE.SphereGeometry(0.096, 8, 6);
  fdNape.scale(1.0, 0.72, 0.72);
  fdNape.translate(0, -0.03, -0.062);

  // 8: Stylized textured fringe bangs (great solo or peeking beneath caps/beanies!)
  // Head radii: rx=0.1214, ry=0.1439, rz=0.1307; brows sit at y≈0.0315, eyes at y≈0.014.
  const fbCrown = new THREE.SphereGeometry(0.144, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.56);
  fbCrown.scale(0.96, 1.07, 1.05);
  fbCrown.translate(0, 0.024, -0.01);
  const fbBack = new THREE.CapsuleGeometry(0.092, 0.22, 4, 8);
  fbBack.scale(1.26, 1.0, 0.68);
  fbBack.translate(0, -0.1, -0.075);
  const fbSideL = new THREE.CapsuleGeometry(0.038, 0.16, 4, 6);
  fbSideL.rotateZ(0.08);
  fbSideL.translate(-0.109, -0.055, 0.018);
  const fbSideR = new THREE.CapsuleGeometry(0.038, 0.16, 4, 6);
  fbSideR.rotateZ(-0.08);
  fbSideR.translate(0.109, -0.055, 0.018);

  // Textured feathered front bangs hugging forehead (bottom edge y≈0.040..0.048, above brows!)
  const fbFringeParts: THREE.BufferGeometry[] = [fbCrown, fbBack, fbSideL, fbSideR];
  const bangStrands: ReadonlyArray<{ x: number; y: number; z: number; rx: number; rz: number; r: number; len: number }> = [
    { x: -0.078, y: 0.064, z: 0.098, rx: 0.36, rz: 0.22, r: 0.021, len: 0.042 },
    { x: -0.048, y: 0.071, z: 0.112, rx: 0.34, rz: 0.11, r: 0.022, len: 0.044 },
    { x: -0.018, y: 0.074, z: 0.119, rx: 0.32, rz: 0.05, r: 0.022, len: 0.043 },
    { x: 0.012, y: 0.072, z: 0.12, rx: 0.33, rz: -0.04, r: 0.021, len: 0.045 },
    { x: 0.044, y: 0.069, z: 0.113, rx: 0.34, rz: -0.1, r: 0.022, len: 0.042 },
    { x: 0.075, y: 0.063, z: 0.099, rx: 0.36, rz: -0.21, r: 0.021, len: 0.042 },
  ];
  for (const s of bangStrands) {
    const strand = new THREE.CapsuleGeometry(s.r, s.len, 3, 5);
    strand.scale(1.08, 1.0, 0.62);
    strand.rotateX(s.rx);
    strand.rotateZ(s.rz);
    strand.translate(s.x, s.y, s.z);
    fbFringeParts.push(strand);
  }

  return {
    'long-wavy': mergePlainGeometries([lwCrown, lwBack, lwL, lwR]),
    'high-ponytail': mergePlainGeometries([ptCrown, ptBand, ptTail]),
    'french-bob': mergePlainGeometries([bobCrown, bobBack, bobL, bobR]),
    'top-knot': mergePlainGeometries([bunCrown, bunKnot]),
    'curly-afro': mergePlainGeometries([afMain, afL, afR]),
    'half-up-waves': mergePlainGeometries([huCrown, huKnot, huBack]),
    'side-swept-crop': mergePlainGeometries([swCrown, swWave, swNape]),
    'modern-fade': mergePlainGeometries([fdCrown, fdNape]),
    'fringe-bangs': mergePlainGeometries(fbFringeParts),
  };
}

function buildSunglassesGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.BoxGeometry(0.056, 0.032, 0.014), 0x161414, {
      rot: [0, 0, -0.05],
      pos: [-0.043, 0.016, 0.131],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.056, 0.032, 0.014), 0x161414, {
      rot: [0, 0, 0.05],
      pos: [0.043, 0.016, 0.131],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.03, 0.008, 0.012), 0xd4af37, {
      pos: [0, 0.02, 0.133],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.008, 0.008, 0.12), 0x1b1918, {
      pos: [-0.072, 0.018, 0.074],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.008, 0.008, 0.12), 0x1b1918, {
      pos: [0.072, 0.018, 0.074],
    }),
  ]);
}

function buildBeretGeo(): THREE.BufferGeometry {
  const disc = new THREE.CylinderGeometry(0.16, 0.142, 0.046, 16);
  disc.scale(1.06, 0.85, 1.04);
  disc.translate(0, 0.12, -0.008);
  const stem = new THREE.CylinderGeometry(0.008, 0.01, 0.026, 6);
  stem.translate(0, 0.148, -0.008);
  const merged = mergePlainGeometries([disc, stem]);
  merged.rotateZ(-0.24);
  merged.rotateX(-0.14);
  merged.translate(0.018, 0.014, -0.006);
  return merged;
}

function buildTuqueGeo(): THREE.BufferGeometry {
  const cuff = new THREE.TorusGeometry(0.128, 0.024, 7, 16);
  cuff.rotateX(Math.PI / 2);
  cuff.scale(0.95, 1.0, 1.04);
  cuff.translate(0, 0.06, -0.008);
  const dome = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.134, 0.055),
      new THREE.Vector2(0.14, 0.105),
      new THREE.Vector2(0.12, 0.154),
      new THREE.Vector2(0.066, 0.186),
      new THREE.Vector2(0.001, 0.196),
    ],
    12,
  );
  dome.scale(0.95, 1.0, 1.03);
  dome.rotateX(-0.14);
  dome.translate(0, 0.004, -0.014);
  const pom = new THREE.SphereGeometry(0.038, 8, 6);
  pom.translate(0, 0.205, -0.045);
  return mergePlainGeometries([cuff, dome, pom]);
}

function buildCapGeo(): THREE.BufferGeometry {
  const crown = new THREE.SphereGeometry(0.141, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.54);
  crown.scale(0.95, 0.96, 1.03);
  crown.translate(0, 0.048, -0.006);
  const brim = new THREE.CylinderGeometry(
    0.12,
    0.124,
    0.014,
    12,
    1,
    false,
    -Math.PI * 0.42,
    Math.PI * 0.84,
  );
  brim.scale(0.96, 1.0, 1.24);
  brim.rotateX(0.14);
  brim.translate(0, 0.052, 0.07);
  return mergePlainGeometries([crown, brim]);
}

function buildHelmetGeo(): THREE.BufferGeometry {
  const shell = new THREE.SphereGeometry(0.152, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  shell.scale(0.96, 0.94, 1.08);
  shell.translate(0, 0.044, -0.012);
  const visor = new THREE.CylinderGeometry(
    0.132,
    0.136,
    0.014,
    12,
    1,
    false,
    -Math.PI * 0.36,
    Math.PI * 0.72,
  );
  visor.scale(0.98, 1.0, 1.15);
  visor.rotateX(0.16);
  visor.translate(0, 0.048, 0.056);
  return mergePlainGeometries([shell, visor]);
}

function buildWaistBeltGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.TorusGeometry(0.142, 0.016, 6, 16), 0x261a13, {
      rot: [Math.PI / 2, 0, 0],
      scale: [1.0, 0.78, 1.0],
      pos: [0, 0.04, 0],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.042, 0.032, 0.02), 0xd4af37, {
      pos: [0, 0.04, 0.114],
    }),
  ]);
}

function buildHandbagGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.BoxGeometry(0.088, 0.185, 0.23), 0x2a1c17),
    makeColoredPart(new THREE.TorusGeometry(0.066, 0.009, 5, 10, Math.PI), 0xd4af37, {
      rot: [0, Math.PI / 2, 0],
      pos: [0, 0.092, 0],
    }),
    makeColoredPart(new THREE.BoxGeometry(0.02, 0.02, 0.04), 0xd4af37, {
      pos: [0.046, 0.03, 0],
    }),
  ]);
}

function buildCrossbodyBagParts(): { bagGeo: THREE.BufferGeometry; strapGeo: THREE.BufferGeometry } {
  const bagCore = new THREE.BoxGeometry(0.092, 0.24, 0.23);
  const bagBottom = new THREE.CylinderGeometry(0.046, 0.046, 0.23, 8);
  bagBottom.rotateX(Math.PI / 2);
  bagBottom.translate(0, -0.12, 0);
  const bagGeo = mergePlainGeometries([bagCore, bagBottom]);
  const strapCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.14, 0.58, 0.02),
      new THREE.Vector3(0.02, 0.34, 0.16),
      new THREE.Vector3(0.21, 0.06, 0.04),
      new THREE.Vector3(0.21, 0.04, -0.06),
      new THREE.Vector3(0.04, 0.32, -0.16),
      new THREE.Vector3(-0.14, 0.56, -0.04),
    ],
    true,
  );
  const strapGeo = new THREE.TubeGeometry(strapCurve, 22, 0.012, 5, true);
  return { bagGeo, strapGeo };
}

function buildCoffeeCupGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.CylinderGeometry(0.04, 0.028, 0.118, 8), 0xf8fafc),
    makeColoredPart(new THREE.CylinderGeometry(0.038, 0.033, 0.052, 8), 0xb88652, {
      pos: [0, -0.004, 0],
    }),
    makeColoredPart(new THREE.CylinderGeometry(0.043, 0.043, 0.018, 8), 0x1e242c, {
      pos: [0, 0.066, 0],
    }),
  ]);
}

function buildPhoneGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.BoxGeometry(0.072, 0.145, 0.012), 0x181a1f),
    makeColoredPart(new THREE.BoxGeometry(0.062, 0.128, 0.004), 0x7dd3fc, {
      pos: [0, 0, 0.006],
    }),
  ]);
}

/**
 * Shared library of diverse, anatomically articulated young Montreal human characters
 * featuring painted skin-tone faces, 5 body builds, 2-segment elbows/knees, 8 stylish
 * Montreal fashion archetypes, 8 hair styles, sunglasses, berets, tuques, and helmets.
 */
export class HumanModelLibrary {
  private readonly isLowQuality: boolean;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly noseGeo: THREE.BufferGeometry;
  private readonly earsGeo: THREE.BufferGeometry;
  private readonly neckGeo: THREE.CylinderGeometry;
  private readonly pelvisGeo: THREE.SphereGeometry;
  private readonly torsoGeos: Record<'hourglass' | 'athletic' | 'tailored' | 'cropped', THREE.BufferGeometry>;
  private readonly midiSkirtGeo: THREE.BufferGeometry;
  private readonly miniSkirtGeo: THREE.BufferGeometry;
  private readonly trenchSkirtGeo: THREE.BufferGeometry;
  private readonly thighGeo: THREE.BufferGeometry;
  private readonly slimThighGeo: THREE.BufferGeometry;
  private readonly shinGeo: THREE.BufferGeometry;
  private readonly slimShinGeo: THREE.BufferGeometry;
  private readonly upperArmGeo: THREE.BufferGeometry;
  private readonly slimUpperArmGeo: THREE.BufferGeometry;
  private readonly forearmGeo: THREE.BufferGeometry;
  private readonly slimForearmGeo: THREE.BufferGeometry;
  private readonly handGeo: THREE.BufferGeometry;
  private readonly shoeGeo: THREE.BufferGeometry;
  private readonly hairGeos: Record<HumanHairStyle, THREE.BufferGeometry>;
  private readonly sunglassesGeo: THREE.BufferGeometry;
  private readonly beretGeo: THREE.BufferGeometry;
  private readonly tuqueGeo: THREE.BufferGeometry;
  private readonly capGeo: THREE.BufferGeometry;
  private readonly helmetGeo: THREE.BufferGeometry;
  private readonly scarfGeo: THREE.TorusGeometry;
  private readonly beltGeo: THREE.BufferGeometry;
  private readonly handbagGeo: THREE.BufferGeometry;
  private readonly crossbodyBagGeo: THREE.BufferGeometry;
  private readonly crossbodyStrapGeo: THREE.BufferGeometry;
  private readonly cupGeo: THREE.BufferGeometry;
  private readonly phoneGeo: THREE.BufferGeometry;
  private readonly backpackGeo: THREE.BoxGeometry;

  private readonly skinMats: THREE.MeshStandardMaterial[];
  private readonly faceMats: THREE.MeshStandardMaterial[];
  private readonly faceTextures: THREE.CanvasTexture[] = [];
  private readonly hairMats: THREE.MeshStandardMaterial[];
  private readonly dressMats: THREE.MeshStandardMaterial[];
  private readonly topMats: THREE.MeshStandardMaterial[];
  private readonly athleisureMats: THREE.MeshStandardMaterial[];
  private readonly coatMats: THREE.MeshStandardMaterial[];
  private readonly pantsMats: THREE.MeshStandardMaterial[];
  private readonly shoeMats: THREE.MeshStandardMaterial[];
  private readonly scarfMats: THREE.MeshStandardMaterial[];
  private readonly beretMats: THREE.MeshStandardMaterial[];
  private readonly capMats: THREE.MeshStandardMaterial[];
  private readonly helmetMats: THREE.MeshStandardMaterial[];
  private readonly bagMats: THREE.MeshStandardMaterial[];
  private readonly plateauCoatMats: THREE.MeshStandardMaterial[];
  private readonly plateauTopMats: THREE.MeshStandardMaterial[];
  private readonly plateauPantsMats: THREE.MeshStandardMaterial[];
  private readonly plateauDressMats: THREE.MeshStandardMaterial[];
  private readonly plateauShoeMats: THREE.MeshStandardMaterial[];
  private readonly plateauScarfMats: THREE.MeshStandardMaterial[];
  private readonly plateauCapMats: THREE.MeshStandardMaterial[];
  private readonly tightsMat: THREE.MeshStandardMaterial;
  private readonly sunglassesMat: THREE.MeshStandardMaterial;
  private readonly beltMat: THREE.MeshStandardMaterial;
  private readonly handbagMat: THREE.MeshStandardMaterial;
  private readonly cupMat: THREE.MeshStandardMaterial;
  private readonly phoneMat: THREE.MeshStandardMaterial;
  private disposed = false;

  constructor(opts?: HumanModelLibraryOptions) {
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.headGeo = buildSculptedHeadGeo();
    this.noseGeo = buildNoseGeo();
    this.earsGeo = buildEarsGeo();
    this.neckGeo = new THREE.CylinderGeometry(0.044, 0.056, 0.125, 10);
    this.pelvisGeo = new THREE.SphereGeometry(0.145, 10, 8);
    this.pelvisGeo.scale(1.06, 0.78, 0.88);
    this.torsoGeos = buildTorsoGeos();
    this.midiSkirtGeo = buildFlaredSkirtGeo(0.56, 0.305, 0.022);
    this.miniSkirtGeo = buildFlaredSkirtGeo(0.36, 0.28, 0.026);
    this.trenchSkirtGeo = buildFlaredSkirtGeo(0.42, 0.268, 0.012);
    this.thighGeo = buildThighGeo(1.0);
    this.slimThighGeo = buildThighGeo(0.87);
    this.shinGeo = buildShinGeo(1.0);
    this.slimShinGeo = buildShinGeo(0.86);
    this.upperArmGeo = buildUpperArmGeo(1.0);
    this.slimUpperArmGeo = buildUpperArmGeo(0.85);
    this.forearmGeo = buildForearmGeo(1.0);
    this.slimForearmGeo = buildForearmGeo(0.84);
    this.handGeo = buildHandGeo();
    this.shoeGeo = buildGroundedShoeGeo();
    this.hairGeos = buildHairGeometries();
    this.sunglassesGeo = buildSunglassesGeo();
    this.beretGeo = buildBeretGeo();
    this.tuqueGeo = buildTuqueGeo();
    this.capGeo = buildCapGeo();
    this.helmetGeo = buildHelmetGeo();
    this.scarfGeo = new THREE.TorusGeometry(0.112, 0.032, 7, 14);
    this.scarfGeo.rotateX(Math.PI / 2);
    this.beltGeo = buildWaistBeltGeo();
    this.handbagGeo = buildHandbagGeo();
    const cb = buildCrossbodyBagParts();
    this.crossbodyBagGeo = cb.bagGeo;
    this.crossbodyStrapGeo = cb.strapGeo;
    this.cupGeo = buildCoffeeCupGeo();
    this.phoneGeo = buildPhoneGeo();
    this.backpackGeo = new THREE.BoxGeometry(0.28, 0.38, 0.14);

    this.skinMats = UNIQUE_SKIN_HEXES.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.68 }),
    );
    this.faceMats = UNIQUE_SKIN_HEXES.map((hex, i) => {
      const tex = createFaceCanvasTexture(hex, i);
      if (tex) {
        this.faceTextures.push(tex);
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62 });
      }
      return new THREE.MeshStandardMaterial({ color: hex, roughness: 0.65 });
    });
    this.hairMats = HAIR_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78 }),
    );
    this.dressMats = DRESS_COLORS.map(
      (hex) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.56, side: THREE.DoubleSide }),
    );
    this.topMats = TOP_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.68 }),
    );
    this.athleisureMats = ATHLEISURE_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62 }),
    );
    this.coatMats = COAT_COLORS.map(
      (hex) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.74, side: THREE.DoubleSide }),
    );
    this.pantsMats = PANTS_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84 }),
    );
    this.shoeMats = SHOE_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.58 }),
    );
    this.scarfMats = SCARF_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84 }),
    );
    this.beretMats = BERET_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.86 }),
    );
    this.capMats = CAP_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.76 }),
    );
    this.helmetMats = HELMET_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.14 }),
    );
    this.bagMats = BAG_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72 }),
    );
    this.plateauCoatMats = PLATEAU_BLACK_COATS.map(
      (hex) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.76, side: THREE.DoubleSide }),
    );
    this.plateauTopMats = PLATEAU_BLACK_TOPS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72 }),
    );
    this.plateauPantsMats = PLATEAU_BLACK_PANTS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84 }),
    );
    this.plateauDressMats = PLATEAU_BLACK_DRESSES.map(
      (hex) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62, side: THREE.DoubleSide }),
    );
    this.plateauShoeMats = PLATEAU_BLACK_SHOES.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.56 }),
    );
    this.plateauScarfMats = PLATEAU_SCARVES.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.86 }),
    );
    this.plateauCapMats = PLATEAU_CAPS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78 }),
    );
    this.tightsMat = new THREE.MeshStandardMaterial({ color: 0x1b1a1f, roughness: 0.8 });
    this.sunglassesMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.2,
      metalness: 0.35,
    });
    this.beltMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.25,
    });
    this.handbagMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.2,
    });
    this.cupMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });
    this.phoneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.22,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.28,
    });
  }

  createHuman(opts: HumanCreateOptions): RealisticHumanRig {
    const {
      seed,
      includeScarf = false,
      includeCrossbodyBag = false,
      hasCup = false,
      hasPhone = false,
      allowCap = true,
      forCyclist = false,
      isEvening = false,
      forceAthleisure = false,
      plateauStyle = false,
    } = opts;

    const hash = Math.abs(Math.imul(seed + 11, 2654435761) >>> 0);
    const build: HumanBuild =
      opts.build ?? (forceAthleisure ? 'athletic-fit' : HUMAN_BUILDS[hash % HUMAN_BUILDS.length]);
    const outfit: HumanOutfit =
      opts.outfit ??
      (forceAthleisure
        ? 'athleisure'
        : plateauStyle
          ? (['trench-moto', 'tailored-blazer', 'sweater-jeans', 'knit-skirt', 'trench-moto', 'sweater-jeans', 'midi-dress', 'crop-skirt'] as const)[
              (hash >>> 3) % 8
            ]
          : isEvening && hash % 2 === 0
            ? hash % 4 === 0
              ? 'midi-dress'
              : 'crop-skirt'
            : HUMAN_OUTFITS[(hash >>> 3) % HUMAN_OUTFITS.length]);

    const isFeminineOutfit =
      outfit === 'midi-dress' ||
      outfit === 'crop-skirt' ||
      outfit === 'knit-skirt' ||
      (outfit === 'athleisure' && (hash & 1) === 0);

    const skinIdx = WEIGHTED_SKIN_INDICES[(hash >>> 5) % WEIGHTED_SKIN_INDICES.length];
    const skinToneHex = UNIQUE_SKIN_HEXES[skinIdx];
    const skinMat = this.skinMats[skinIdx];
    const faceMat = this.faceMats[skinIdx];

    // Weight hair tones naturally with skin tones; Plateau leans toward dark/natural espresso & black
    const hairIdxPool = plateauStyle
      ? skinIdx <= 3
        ? [5, 4, 3, 4, 5, 2, 3, 4]
        : [5, 4, 5, 4, 3]
      : skinIdx <= 3
        ? [0, 1, 2, 3, 4, 6, 7, 2, 3]
        : skinIdx <= 6
          ? [3, 4, 5, 2, 4, 5]
          : [5, 5, 4, 5, 4];
    const hairMat = this.hairMats[hairIdxPool[(hash >>> 7) % hairIdxPool.length]];

    const hairStyle: HumanHairStyle =
      opts.hairStyle ??
      (forceAthleisure
        ? 'high-ponytail'
        : plateauStyle && ((hash >>> 9) % 100) < 45
          ? 'fringe-bangs'
          : isFeminineOutfit
            ? (['long-wavy', 'high-ponytail', 'french-bob', 'top-knot', 'half-up-waves', 'curly-afro', 'fringe-bangs'] as const)[
                (hash >>> 9) % 7
              ]
            : (['side-swept-crop', 'modern-fade', 'curly-afro', 'top-knot', 'fringe-bangs'] as const)[
                (hash >>> 9) % 5
              ]);

    const usePlateauPalette = plateauStyle && (hash % 10) < 8; // 80% chic black-on-black minimalist layers
    const dressMat = usePlateauPalette
      ? this.plateauDressMats[(hash >>> 11) % this.plateauDressMats.length]
      : this.dressMats[(hash >>> 11) % this.dressMats.length];
    const topMat = usePlateauPalette
      ? this.plateauTopMats[(hash >>> 12) % this.plateauTopMats.length]
      : this.topMats[(hash >>> 12) % this.topMats.length];
    const athMat = this.athleisureMats[(hash >>> 13) % this.athleisureMats.length];
    const coatMat = usePlateauPalette
      ? this.plateauCoatMats[(hash >>> 14) % this.plateauCoatMats.length]
      : this.coatMats[(hash >>> 14) % this.coatMats.length];
    const pantsMat = usePlateauPalette
      ? this.plateauPantsMats[(hash >>> 15) % this.plateauPantsMats.length]
      : this.pantsMats[(hash >>> 15) % this.pantsMats.length];
    const shoeMat = usePlateauPalette
      ? this.plateauShoeMats[(hash >>> 16) % this.plateauShoeMats.length]
      : this.shoeMats[(hash >>> 16) % this.shoeMats.length];
    const scarfMat = usePlateauPalette
      ? this.plateauScarfMats[(hash >>> 17) % this.plateauScarfMats.length]
      : this.scarfMats[(hash >>> 17) % this.scarfMats.length];

    // Build proportions (uniform Y preserving sole grounding at y=0.000!)
    let hScale = 1.0;
    let wScale = 1.0;
    let dScale = 1.0;
    let slimLimbs = false;
    switch (build) {
      case 'curvy-petite':
        hScale = 0.93 + ((hash % 5) * 0.01);
        wScale = 1.05;
        dScale = 1.04;
        slimLimbs = true;
        break;
      case 'slender-tall':
        hScale = 1.02 + ((hash % 5) * 0.012);
        wScale = 0.92;
        dScale = 0.94;
        slimLimbs = true;
        break;
      case 'athletic-fit':
        hScale = 0.99 + ((hash % 5) * 0.012);
        wScale = 1.01;
        dScale = 1.0;
        break;
      case 'broad-strong':
        hScale = 1.02 + ((hash % 6) * 0.012);
        wScale = 1.1;
        dScale = 1.07;
        break;
      case 'average-young':
      default:
        hScale = 0.96 + ((hash % 6) * 0.01);
        wScale = 0.99;
        dScale = 0.99;
        break;
    }

    const grp = new THREE.Group();
    grp.scale.set(wScale, hScale, dScale);

    // Choose materials per body zone according to outfit
    let torsoMat = coatMat;
    let upperArmMat = coatMat;
    let forearmMat = skinMat;
    let thighMat = pantsMat;
    let shinMat = pantsMat;
    let pelvisMat = pantsMat;
    let torsoGeo = this.torsoGeos.tailored;

    if (outfit === 'midi-dress') {
      torsoGeo = this.torsoGeos.hourglass;
      torsoMat = dressMat;
      upperArmMat = skinMat;
      forearmMat = skinMat;
      thighMat = skinMat;
      shinMat = skinMat;
      pelvisMat = dressMat;
      slimLimbs = true;
    } else if (outfit === 'crop-skirt') {
      torsoGeo = this.torsoGeos.cropped;
      torsoMat = topMat;
      upperArmMat = skinMat;
      forearmMat = skinMat;
      thighMat = skinMat;
      shinMat = skinMat;
      pelvisMat = skinMat;
      slimLimbs = true;
    } else if (outfit === 'athleisure') {
      torsoGeo = isFeminineOutfit ? this.torsoGeos.cropped : this.torsoGeos.athletic;
      torsoMat = isFeminineOutfit ? athMat : topMat;
      upperArmMat = isFeminineOutfit ? skinMat : topMat;
      forearmMat = skinMat;
      thighMat = athMat;
      shinMat = athMat;
      pelvisMat = athMat;
      slimLimbs = isFeminineOutfit;
    } else if (outfit === 'trench-moto') {
      torsoGeo = this.torsoGeos.tailored;
      torsoMat = coatMat;
      upperArmMat = coatMat;
      forearmMat = coatMat;
      thighMat = isFeminineOutfit ? this.tightsMat : pantsMat;
      shinMat = isFeminineOutfit ? this.tightsMat : pantsMat;
      pelvisMat = coatMat;
    } else if (outfit === 'knit-skirt') {
      torsoGeo = this.torsoGeos.hourglass;
      torsoMat = topMat;
      upperArmMat = topMat;
      forearmMat = topMat;
      thighMat = (hash & 2) === 0 ? this.tightsMat : skinMat;
      shinMat = (hash & 2) === 0 ? this.tightsMat : skinMat;
      pelvisMat = dressMat;
      slimLimbs = true;
    } else if (outfit === 'tailored-blazer') {
      torsoGeo = this.torsoGeos.tailored;
      torsoMat = coatMat;
      upperArmMat = coatMat;
      forearmMat = coatMat;
      thighMat = pantsMat;
      shinMat = pantsMat;
      pelvisMat = pantsMat;
    } else if (outfit === 'sweater-jeans') {
      torsoGeo = this.torsoGeos.athletic;
      torsoMat = topMat;
      upperArmMat = topMat;
      forearmMat = topMat;
      thighMat = pantsMat;
      shinMat = pantsMat;
      pelvisMat = pantsMat;
    } else {
      // tee-chinos
      torsoGeo = this.torsoGeos.athletic;
      torsoMat = topMat;
      upperArmMat = topMat;
      forearmMat = skinMat;
      thighMat = pantsMat;
      shinMat = pantsMat;
      pelvisMat = pantsMat;
    }

    const thighGeo = slimLimbs ? this.slimThighGeo : this.thighGeo;
    const shinGeo = slimLimbs ? this.slimShinGeo : this.shinGeo;
    const upperArmGeo = slimLimbs ? this.slimUpperArmGeo : this.upperArmGeo;
    const forearmGeo = slimLimbs ? this.slimForearmGeo : this.forearmGeo;

    // Pelvis at y = 0.80
    const pelvisMesh = new THREE.Mesh(this.pelvisGeo, pelvisMat);
    pelvisMesh.position.set(0, 0.8, 0);
    if (build === 'curvy-petite') {
      pelvisMesh.scale.set(1.14, 0.88, 1.05);
    }
    grp.add(pelvisMesh);

    // 2-segment articulated legs: hip (y=0.80) -> knee (y=-0.39) -> foot (y=-0.41) => sole at y=0.000
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * (slimLimbs ? 0.088 : 0.096), 0.8, 0);
      const thigh = new THREE.Mesh(thighGeo, thighMat);
      thigh.castShadow = !this.isLowQuality;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.39, 0);
      const shin = new THREE.Mesh(shinGeo, shinMat);
      shin.castShadow = !this.isLowQuality;
      knee.add(shin);

      const foot = new THREE.Group();
      foot.position.set(0, -0.41, 0);
      const shoe = new THREE.Mesh(this.shoeGeo, shoeMat);
      foot.add(shoe);
      knee.add(foot);

      hip.add(knee);
      return { hip, knee, foot };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);
    grp.add(leftLeg.hip, rightLeg.hip);

    // Upper body pivot at waist/pelvis y = 0.80
    const upperBody = new THREE.Group();
    upperBody.position.set(0, 0.8, 0);

    const torso = new THREE.Mesh(torsoGeo, torsoMat);
    torso.position.set(0, 0.3, 0);
    torso.castShadow = !this.isLowQuality;
    upperBody.add(torso);

    // Skirts & waist belt accents
    if (outfit === 'midi-dress') {
      const skirt = new THREE.Mesh(this.midiSkirtGeo, dressMat);
      skirt.castShadow = !this.isLowQuality;
      const belt = new THREE.Mesh(this.beltGeo, this.beltMat);
      upperBody.add(skirt, belt);
    } else if (outfit === 'crop-skirt') {
      const skirt = new THREE.Mesh(this.miniSkirtGeo, dressMat);
      skirt.castShadow = !this.isLowQuality;
      const belt = new THREE.Mesh(this.beltGeo, this.beltMat);
      upperBody.add(skirt, belt);
    } else if (outfit === 'knit-skirt') {
      const skirt = new THREE.Mesh(this.midiSkirtGeo, dressMat);
      skirt.castShadow = !this.isLowQuality;
      const belt = new THREE.Mesh(this.beltGeo, this.beltMat);
      upperBody.add(skirt, belt);
    } else if (outfit === 'trench-moto' && isFeminineOutfit) {
      const tSkirt = new THREE.Mesh(this.trenchSkirtGeo, coatMat);
      tSkirt.castShadow = !this.isLowQuality;
      const belt = new THREE.Mesh(this.beltGeo, this.beltMat);
      upperBody.add(tSkirt, belt);
    }

    // Neck
    const neck = new THREE.Mesh(this.neckGeo, skinMat);
    neck.position.set(0, 0.635, -0.004);
    upperBody.add(neck);

    if (includeScarf && !forCyclist && outfit !== 'midi-dress' && outfit !== 'crop-skirt' && outfit !== 'athleisure') {
      const scarf = new THREE.Mesh(this.scarfGeo, scarfMat);
      scarf.position.set(0, 0.615, 0.006);
      upperBody.add(scarf);
    }

    if (includeCrossbodyBag && !forCyclist && !isFeminineOutfit) {
      const bagMat = this.bagMats[(hash >>> 18) % this.bagMats.length];
      const bag = new THREE.Mesh(this.crossbodyBagGeo, bagMat);
      bag.position.set(0.21, 0.06, -0.02);
      const strap = new THREE.Mesh(this.crossbodyStrapGeo, bagMat);
      upperBody.add(bag, strap);
    } else if (forCyclist && (hash & 3) === 0) {
      // Stylish urban cyclist backpack
      const pack = new THREE.Mesh(this.backpackGeo, this.bagMats[(hash >>> 18) % this.bagMats.length]);
      pack.position.set(0, 0.3, -0.2);
      upperBody.add(pack);
    }

    // 2-segment articulated arms: shoulder (y=0.56) -> elbow (y=-0.27) -> hand (y=-0.25)
    const armOffsetX = slimLimbs ? 0.194 : 0.218;
    const buildArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * armOffsetX, 0.555, 0);
      shoulder.rotation.z = side * 0.07;
      const upper = new THREE.Mesh(upperArmGeo, upperArmMat);
      upper.castShadow = !this.isLowQuality;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.27, 0);
      const fore = new THREE.Mesh(forearmGeo, forearmMat);
      fore.castShadow = !this.isLowQuality;
      const hand = new THREE.Mesh(this.handGeo, skinMat);
      hand.position.set(0, -0.255, 0.006);
      elbow.add(fore, hand);
      shoulder.add(elbow);
      return { shoulder, elbow };
    };

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);

    let phoneMesh: THREE.Mesh | null = null;
    if (hasPhone) {
      phoneMesh = new THREE.Mesh(this.phoneGeo, this.phoneMat);
      phoneMesh.position.set(-0.02, -0.255, 0.068);
      phoneMesh.rotation.set(-0.65, 0, 0.12);
      rightArm.elbow.add(phoneMesh);
    } else if (hasCup && !forCyclist) {
      const cup = new THREE.Mesh(this.cupGeo, this.cupMat);
      cup.position.set(0.006, -0.25, 0.055);
      cup.rotation.x = 0.45;
      leftArm.elbow.add(cup);
      leftArm.shoulder.rotation.x = -0.35;
      leftArm.elbow.rotation.x = -0.58;
    } else if (isFeminineOutfit && !forCyclist && outfit !== 'athleisure') {
      const purse = new THREE.Mesh(this.handbagGeo, this.handbagMat);
      purse.position.set(0, -0.34, 0.02);
      leftArm.elbow.add(purse);
    }

    upperBody.add(leftArm.shoulder, rightArm.shoulder);

    // Sculpted ovoid head with painted skin-tone CanvasTexture, nose, ears & hair
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.785, 0);
    const head = new THREE.Mesh(this.headGeo, faceMat);
    const nose = new THREE.Mesh(this.noseGeo, skinMat);
    const ears = new THREE.Mesh(this.earsGeo, skinMat);
    headGroup.add(head, nose, ears);

    if (!forCyclist && (hash & 3) === 0) {
      const shades = new THREE.Mesh(this.sunglassesGeo, this.sunglassesMat);
      headGroup.add(shades);
    } else if (forCyclist && (hash & 7) === 0) {
      const shades = new THREE.Mesh(this.sunglassesGeo, this.sunglassesMat);
      headGroup.add(shades);
    }

    const hair = new THREE.Mesh(this.hairGeos[hairStyle], hairMat);
    headGroup.add(hair);

    const plateauHatRoll = plateauStyle && !forCyclist && allowCap && !forceAthleisure ? ((hash >>> 20) % 100) : 99;
    const alwaysTuque = !forCyclist && !forceAthleisure && (plateauStyle ? plateauHatRoll < 24 : seed % 9 === 4);
    const hasHelmet = forCyclist && (hash % 3 === 0);
    const hasBeret =
      !forCyclist && allowCap && !alwaysTuque && !plateauStyle && isFeminineOutfit && outfit !== 'athleisure' && hash % 7 === 0;
    const hasCap =
      !forCyclist &&
      allowCap &&
      !alwaysTuque &&
      !hasBeret &&
      (plateauStyle ? plateauHatRoll >= 24 && plateauHatRoll < 50 : !isFeminineOutfit && hash % 6 === 2);
    const hairHidesUnderHat =
      hairStyle === 'side-swept-crop' || hairStyle === 'modern-fade' || hairStyle === 'curly-afro';

    let cap: THREE.Mesh | null = null;
    let helmet: THREE.Mesh | null = null;
    if (hasHelmet) {
      helmet = new THREE.Mesh(this.helmetGeo, this.helmetMats[(hash >>> 19) % this.helmetMats.length]);
      headGroup.add(helmet);
      if (hairHidesUnderHat) hair.visible = false;
    } else if (hasBeret) {
      cap = new THREE.Mesh(this.beretGeo, this.beretMats[(hash >>> 19) % this.beretMats.length]);
      headGroup.add(cap);
    } else if (hasCap) {
      const capPool = usePlateauPalette ? this.plateauCapMats : this.capMats;
      cap = new THREE.Mesh(this.capGeo, capPool[(hash >>> 19) % capPool.length]);
      headGroup.add(cap);
      if (hairHidesUnderHat) hair.visible = false;
    }

    const tuque = new THREE.Mesh(this.tuqueGeo, scarfMat);
    tuque.visible = alwaysTuque;
    headGroup.add(tuque);
    if (alwaysTuque) {
      if (cap) cap.visible = false;
      if (hairHidesUnderHat) hair.visible = false;
    }

    upperBody.add(headGroup);
    grp.add(upperBody);

    return {
      group: grp,
      upperBody,
      headGroup,
      pelvisMesh,
      leftHip: leftLeg.hip,
      rightHip: rightLeg.hip,
      leftKnee: leftLeg.knee,
      rightKnee: rightLeg.knee,
      leftFoot: leftLeg.foot,
      rightFoot: rightLeg.foot,
      leftShoulder: leftArm.shoulder,
      rightShoulder: rightArm.shoulder,
      leftElbow: leftArm.elbow,
      rightElbow: rightArm.elbow,
      tuque,
      cap,
      helmet,
      hair,
      phoneMesh,
      build,
      outfit,
      hairStyle,
      skinToneHex,
      hairHidesUnderHat,
      alwaysTuque,
      hasCup,
    };
  }

  /**
   * Apply a natural seated lounging pose (Cambridge reference style: phone scrolling,
   * leaning back hands-on-ledge, or relaxed conversation). Drops hips to y = 0.45m bench height.
   */
  applySeatedPose(rig: RealisticHumanRig, variant: number): void {
    const v = ((variant % 3) + 3) % 3;
    rig.pelvisMesh.position.y = 0.47;
    rig.upperBody.position.y = 0.47;
    rig.leftHip.position.y = 0.47;
    rig.rightHip.position.y = 0.47;

    // Bend thighs forward (-1.48 rad) and shins vertically down (+1.48 rad)
    rig.leftHip.rotation.x = -1.46;
    rig.rightHip.rotation.x = -1.46;
    rig.leftHip.rotation.y = 0.06;
    rig.rightHip.rotation.y = -0.06;
    rig.leftKnee.rotation.x = 1.46;
    rig.rightKnee.rotation.x = 1.46;
    rig.leftFoot.rotation.x = 0.0;
    rig.rightFoot.rotation.x = 0.0;

    if (v === 0) {
      // Scrolling smartphone with both hands
      rig.upperBody.rotation.x = 0.08;
      rig.headGroup.rotation.x = 0.24;
      rig.leftShoulder.rotation.set(-0.55, 0.22, -0.08);
      rig.leftElbow.rotation.x = -1.02;
      rig.rightShoulder.rotation.set(-0.58, -0.22, 0.08);
      rig.rightElbow.rotation.x = -1.06;
    } else if (v === 1) {
      // Relaxed lean back, arms braced lightly behind on the stone ledge
      rig.upperBody.rotation.x = -0.14;
      rig.headGroup.rotation.x = 0.08;
      rig.leftShoulder.rotation.set(0.46, 0.0, -0.18);
      rig.leftElbow.rotation.x = -0.12;
      rig.rightShoulder.rotation.set(0.46, 0.0, 0.18);
      rig.rightElbow.rotation.x = -0.12;
    } else {
      // Relaxed hands resting on lap, chatting
      rig.upperBody.rotation.x = 0.04;
      rig.headGroup.rotation.x = 0.0;
      rig.leftShoulder.rotation.set(-0.42, 0.15, -0.06);
      rig.leftElbow.rotation.x = -0.85;
      rig.rightShoulder.rotation.set(-0.48, -0.18, 0.08);
      rig.rightElbow.rotation.x = -0.92;
    }
  }

  /**
   * Drive smooth walking or jogging gait with bent knees and relaxed bent elbows.
   */
  applyGaitPose(
    rig: RealisticHumanRig,
    walkPhase: number,
    isJogging: boolean,
    opts?: { waving?: boolean; realMontreal?: boolean; hasLeashHand?: boolean; timeMs?: number },
  ): void {
    const strideSin = Math.sin(walkPhase);
    const amp = isJogging ? 0.72 : 0.44;
    const stride = strideSin * amp;
    const walkBob = isJogging
      ? Math.abs(Math.cos(walkPhase)) * 0.055
      : (1 - Math.abs(strideSin)) * 0.022;

    rig.leftHip.rotation.x = stride;
    rig.rightHip.rotation.x = -stride;
    // Bend trailing knee naturally backward (+X rotation bends shin toward +Z behind knee)
    rig.leftKnee.rotation.x = Math.max(0.04, -strideSin * (isJogging ? 0.95 : 0.48));
    rig.rightKnee.rotation.x = Math.max(0.04, strideSin * (isJogging ? 0.95 : 0.48));

    rig.pelvisMesh.position.y = 0.8 + walkBob;
    rig.upperBody.position.y = 0.8 + walkBob;
    rig.upperBody.rotation.x = isJogging ? 0.12 : 0.02;
    rig.upperBody.rotation.y = -stride * (isJogging ? 0.22 : 0.14);
    rig.upperBody.rotation.z = strideSin * 0.02;

    // Left arm
    if (rig.hasCup && !isJogging) {
      rig.leftShoulder.rotation.x = -0.35 + stride * 0.08;
      rig.leftElbow.rotation.x = -0.58;
    } else {
      rig.leftShoulder.rotation.x = -stride * (isJogging ? 0.85 : 0.56);
      rig.leftElbow.rotation.x = isJogging ? -1.15 : -0.26 - Math.max(0, strideSin) * 0.16;
    }

    // Right arm
    if (opts?.waving) {
      const now = opts.timeMs ?? 0;
      rig.rightShoulder.rotation.x = opts.realMontreal
        ? -2.35 + Math.sin(now * 0.025) * 0.42
        : -2.05 + Math.sin(now * 0.015) * 0.28;
      rig.rightElbow.rotation.x = -0.35;
    } else if (opts?.hasLeashHand && !isJogging) {
      rig.rightShoulder.rotation.x = -0.22 + stride * 0.1;
      rig.rightElbow.rotation.x = -0.42;
    } else {
      rig.rightShoulder.rotation.x = stride * (isJogging ? 0.85 : 0.56);
      rig.rightElbow.rotation.x = isJogging ? -1.15 : -0.26 - Math.max(0, -strideSin) * 0.16;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.headGeo.dispose();
    this.noseGeo.dispose();
    this.earsGeo.dispose();
    this.neckGeo.dispose();
    this.pelvisGeo.dispose();
    Object.values(this.torsoGeos).forEach((g) => g.dispose());
    this.midiSkirtGeo.dispose();
    this.miniSkirtGeo.dispose();
    this.trenchSkirtGeo.dispose();
    this.thighGeo.dispose();
    this.slimThighGeo.dispose();
    this.shinGeo.dispose();
    this.slimShinGeo.dispose();
    this.upperArmGeo.dispose();
    this.slimUpperArmGeo.dispose();
    this.forearmGeo.dispose();
    this.slimForearmGeo.dispose();
    this.handGeo.dispose();
    this.shoeGeo.dispose();
    Object.values(this.hairGeos).forEach((g) => g.dispose());
    this.sunglassesGeo.dispose();
    this.beretGeo.dispose();
    this.tuqueGeo.dispose();
    this.capGeo.dispose();
    this.helmetGeo.dispose();
    this.scarfGeo.dispose();
    this.beltGeo.dispose();
    this.handbagGeo.dispose();
    this.crossbodyBagGeo.dispose();
    this.crossbodyStrapGeo.dispose();
    this.cupGeo.dispose();
    this.phoneGeo.dispose();
    this.backpackGeo.dispose();

    for (const tex of this.faceTextures) tex.dispose();
    const matGroups = [
      this.skinMats,
      this.faceMats,
      this.hairMats,
      this.dressMats,
      this.topMats,
      this.athleisureMats,
      this.coatMats,
      this.pantsMats,
      this.shoeMats,
      this.scarfMats,
      this.beretMats,
      this.capMats,
      this.helmetMats,
      this.bagMats,
      this.plateauCoatMats,
      this.plateauTopMats,
      this.plateauPantsMats,
      this.plateauDressMats,
      this.plateauShoeMats,
      this.plateauScarfMats,
      this.plateauCapMats,
    ];
    for (const group of matGroups) {
      for (const m of group) m.dispose();
    }
    this.tightsMat.dispose();
    this.sunglassesMat.dispose();
    this.beltMat.dispose();
    this.handbagMat.dispose();
    this.cupMat.dispose();
    this.phoneMat.dispose();
  }
}
