import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import { isInOldPortWater, isOnOldPortQuayDeck, OLD_PORT_QUAY_Y } from './oldPort';
import {
  CAST_BY_ID,
  DARK_HAIR_TONES,
  DIVERSE_SKINS,
  LIGHT_HAIR_TONES,
  QUEBECOIS_SKINS,
} from './people/castRegistry';
import {
  BIXI_CYCLE_GEOM,
  createMakeHumanCyclistMaterials,
  createMakeHumanWeaveTexture,
  loadMakeHumanBodyAsset,
  MH_NB,
  MH_PAL_START,
  MH_SLOT_ROUGHNESS,
  MH_TEX_WIDTH,
  solveBixiCyclePose,
  type MakeHumanBodyAsset,
} from './bixiBike';

/**
 * Diverse Montréal NPC BIXI cyclists powered by MakeHuman GPU-skinned cast bodies
 * (`biker_woman`, `office_man`, `student_m`, `student_f`, `hoodie_man`, etc.)
 * and boris-bikes seated cycling IK (`src/people/pose.js`, MIT License).
 */

export interface NpcBixiManagerOptions {
  isLowQuality?: boolean;
  targetCount?: number;
}

const NPC_CYCLIST_BODY_IDS = [
  'biker_woman',
  'office_man',
  'student_m',
  'student_f',
  'hoodie_man',
  'bomber_man',
  'puffer_woman',
  'runner_man',
  'runner_woman',
  'tourist_woman',
] as const;

type NpcCyclistBodyId = (typeof NPC_CYCLIST_BODY_IDS)[number];

const PEOPLE_BASE_URL = './data/vendor/people';
const DEFAULT_TARGET_NPC_BIXIS = 15;
const EVICT_RADIUS_M = 240;
const WHEEL_RADIUS_M = 0.335;
const CRANK_METERS_PER_RAD = 0.69;

const SLOT_NAMES = [
  'fix',
  'skin',
  'hair',
  'top',
  'jacket',
  'bottom',
  'shoes',
  'acc',
  'acc2',
  'held',
  'held2',
] as const;

interface NpcCyclistAgent {
  root: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  crankAssembly: THREE.Group;
  leftPedalPivot: THREE.Group;
  rightPedalPivot: THREE.Group;
  bodyId: NpcCyclistBodyId;
  seed: number;
  seg: RoadSegmentIndex;
  t: number;
  dir: 1 | -1;
  sideOffset: number;
  speedMs: number;
  curSpeedMs: number;
  wheelAngle: number;
  crankAngle: number;
  phase: number;
  waveTimer: number;
  waveBlend: number;
  isEbike: boolean;
}

interface CastRenderEntry {
  id: NpcCyclistBodyId;
  asset: MakeHumanBodyAsset;
  mesh: THREE.InstancedMesh;
  material: THREE.MeshStandardMaterial;
  depthMaterial: THREE.MeshDepthMaterial;
  rowAttr: THREE.InstancedBufferAttribute;
  rowArray: Float32Array;
  count: number;
}

function hash2(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

function mergeStaticParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) {
      const count = out.attributes.position.count;
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return out;
  });
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) throw new Error('Failed to merge NPC BIXI bike geometries');
  return merged;
}

const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

function writeLinearTinted(
  out: Float32Array,
  offset: number,
  hex: number,
  rough: number,
  bright: number,
  sat: number,
): void {
  tmpColorA.setHex(hex);
  const g = (tmpColorA.r * 0.3 + tmpColorA.g * 0.59 + tmpColorA.b * 0.11) * (1 - sat);
  out[offset] = Math.min(0.84, (tmpColorA.r * sat + g) * bright);
  out[offset + 1] = Math.min(0.84, (tmpColorA.g * sat + g) * bright);
  out[offset + 2] = Math.min(0.84, (tmpColorA.b * sat + g) * bright);
  out[offset + 3] = rough;
}

function writeCyclistPalette(
  out: Float32Array,
  offset: number,
  bodyId: NpcCyclistBodyId,
  seed: number,
): void {
  const cast = CAST_BY_ID.get(bodyId);
  const outfits = cast?.colourways ?? [];
  const outfit =
    outfits.length > 0 ? outfits[Math.floor(hash2(seed, 3) * outfits.length) % outfits.length] : {};
  const keepBright = hash2(seed, 71) < 0.16;

  const isDiverse = hash2(seed, 19) >= 0.62;
  const targetSkinHex = isDiverse
    ? DIVERSE_SKINS[Math.floor(hash2(seed, 23) * DIVERSE_SKINS.length) % DIVERSE_SKINS.length]
    : QUEBECOIS_SKINS[Math.floor(hash2(seed, 29) * QUEBECOIS_SKINS.length) % QUEBECOIS_SKINS.length];

  const hairPool = isDiverse
    ? DARK_HAIR_TONES
    : hash2(seed, 31) < 0.58
      ? DARK_HAIR_TONES
      : LIGHT_HAIR_TONES;
  const fallbackHair = hairPool[Math.floor(hash2(seed, 37) * hairPool.length) % hairPool.length];
  const baseSkinHex = cast?.baseSkinHex ?? 0xdba98c;
  const darkBakedSkin = Boolean(cast?.darkBakedSkin);
  const smoothSlot = cast?.smoothSlot ?? -1;

  for (let i = 0; i < SLOT_NAMES.length; i++) {
    const slotName = SLOT_NAMES[i];
    const baseOffset = offset + i * 4;
    const isCloth = i > 2 && i < 9 && i !== 6;
    const rough =
      isCloth && smoothSlot !== i
        ? 2 + MH_SLOT_ROUGHNESS[i]
        : smoothSlot === i
          ? 0.58
          : MH_SLOT_ROUGHNESS[i];

    if (slotName === 'fix') {
      out[baseOffset] = 1;
      out[baseOffset + 1] = 1;
      out[baseOffset + 2] = 1;
      out[baseOffset + 3] = rough;
      continue;
    }

    if (slotName === 'skin') {
      if (darkBakedSkin) {
        const k = 0.88 + hash2(seed, 41) * 0.22;
        out[baseOffset] = clamp(k, 0.8, 1.14);
        out[baseOffset + 1] = clamp(k * (0.97 + hash2(seed, 43) * 0.06), 0.78, 1.12);
        out[baseOffset + 2] = clamp(k * (0.95 + hash2(seed, 47) * 0.08), 0.76, 1.1);
      } else {
        tmpColorA.setHex(targetSkinHex);
        tmpColorB.setHex(baseSkinHex);
        const micro = 0.94 + hash2(seed, 41) * 0.12;
        out[baseOffset] = clamp((tmpColorA.r / Math.max(0.02, tmpColorB.r)) * micro, 0.3, 1.14);
        out[baseOffset + 1] = clamp((tmpColorA.g / Math.max(0.02, tmpColorB.g)) * micro, 0.26, 1.14);
        out[baseOffset + 2] = clamp((tmpColorA.b / Math.max(0.02, tmpColorB.b)) * micro, 0.22, 1.14);
      }
      out[baseOffset + 3] = rough;
      continue;
    }

    let hex = 0x70757e;
    if (slotName === 'hair') hex = outfit.hair ?? fallbackHair;
    else if (slotName === 'top') hex = outfit.top ?? 0x898d93;
    else if (slotName === 'jacket') hex = outfit.jacket ?? 0x3b3f46;
    else if (slotName === 'bottom') hex = outfit.bottom ?? 0x2d333d;
    else if (slotName === 'shoes') hex = outfit.shoes ?? 0x222328;
    else if (slotName === 'acc') hex = outfit.acc ?? 0x6f2632;
    else if (slotName === 'acc2') hex = outfit.acc2 ?? 0x222328;
    else if (slotName === 'held') hex = 0x35363b;
    else if (slotName === 'held2') hex = 0x5d3d28;

    const u = hash2(seed, i + 50);
    const bright = 0.8 + u * 0.26;
    const sat =
      slotName === 'hair'
        ? 0.86
        : isCloth
          ? keepBright
            ? 1.0
            : 0.62 + 0.26 * hash2(seed, i + 80)
          : 1.0;

    writeLinearTinted(out, baseOffset, hex, rough, bright, sat);
  }
}

function createNpcBixiBadgeTexture(isEbike: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = isEbike ? '#0077ed' : '#d92d38';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEbike ? 'BIXI E' : 'BIXI', 64, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(10, 15, 24, 0.46)');
  grad.addColorStop(0.55, 'rgba(10, 15, 24, 0.18)');
  grad.addColorStop(1, 'rgba(10, 15, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Shared fleet of realistic Montréal adult cyclists riding Classic (grey/crimson)
 * and Electric (blue) BIXI bikes across protected bike lanes and city streets.
 * Uses merged per-material bike geometries + GPU-skinned MakeHuman instancing
 * to stay ultra-lightweight (~7 draw calls per NPC bike, 1 draw call per cyclist archetype).
 */
export class NpcBixiManager {
  readonly root = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly isLowQuality: boolean;
  private readonly targetCount: number;
  private readonly maxRows: number;
  private readonly agents: NpcCyclistAgent[] = [];
  private spawnSeq = 0;

  // Shared GPU-skinned MakeHuman cyclist renderer (1 InstancedMesh per cast archetype)
  private readonly boneData: Float32Array;
  private readonly bonesTex: THREE.DataTexture;
  private readonly weaveTex: THREE.DataTexture | null = null;
  private readonly castEntries = new Map<NpcCyclistBodyId, CastRenderEntry>();
  private readonly castList: CastRenderEntry[] = [];
  private readonly hasBrowserDecode: boolean;

  // Reusable zero-allocation scratch transform objects
  private readonly _riderMat = new THREE.Matrix4();
  private readonly _scaleVec = new THREE.Vector3();

  // Merged shared BIXI bike geometries (slashes draw calls from ~26 to 7 per bike!)
  private readonly mergedFrameGeo: THREE.BufferGeometry;
  private readonly mergedDarkGeo: THREE.BufferGeometry;
  private readonly mergedAlloyGeo: THREE.BufferGeometry;
  private readonly mergedBungeeGeo: THREE.BufferGeometry;
  private readonly mergedBadgeGeo: THREE.BufferGeometry;
  private readonly wheelTireGeo: THREE.BufferGeometry;
  private readonly wheelAlloyGeo: THREE.BufferGeometry;
  private readonly crankArmsGeo: THREE.BufferGeometry;
  private readonly pedalGeo: THREE.BoxGeometry;
  private readonly tailLightGeo: THREE.BoxGeometry;
  private readonly headLightGeo: THREE.CylinderGeometry;
  private readonly shadowPlaneGeo: THREE.PlaneGeometry;

  private readonly classicFrameMat: THREE.MeshPhysicalMaterial;
  private readonly ebikeFrameMat: THREE.MeshPhysicalMaterial;
  private readonly classicBungeeMat: THREE.MeshStandardMaterial;
  private readonly ebikeBungeeMat: THREE.MeshStandardMaterial;
  private readonly classicBadgeMat: THREE.MeshStandardMaterial;
  private readonly ebikeBadgeMat: THREE.MeshStandardMaterial;
  private readonly alloyMat: THREE.MeshStandardMaterial;
  private readonly darkMetalMat: THREE.MeshStandardMaterial;
  private readonly rubberMat: THREE.MeshStandardMaterial;
  private readonly tailLightMat: THREE.MeshBasicMaterial;
  private readonly headLightMat: THREE.MeshBasicMaterial;
  private readonly shadowMat: THREE.MeshBasicMaterial | null;
  private readonly ownedTextures: THREE.Texture[] = [];
  private disposed = false;

  constructor(terrain: TerrainSampler, opts?: NpcBixiManagerOptions) {
    this.terrain = terrain;
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.targetCount = opts?.targetCount ?? DEFAULT_TARGET_NPC_BIXIS;
    this.maxRows = Math.max(8, this.targetCount + 4);
    this.hasBrowserDecode =
      typeof window !== 'undefined' && typeof createImageBitmap !== 'undefined';

    this.boneData = new Float32Array(MH_TEX_WIDTH * this.maxRows * 4);
    this.bonesTex = new THREE.DataTexture(
      this.boneData,
      MH_TEX_WIDTH,
      this.maxRows,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.bonesTex.minFilter = THREE.NearestFilter;
    this.bonesTex.magFilter = THREE.NearestFilter;
    this.bonesTex.generateMipmaps = false;
    this.bonesTex.flipY = false;
    this.bonesTex.needsUpdate = true;

    // 1. Merged static painted frame (boomerang + headtube + twin forks + twin stays)
    const frameParts: THREE.BufferGeometry[] = [];
    const mainFrame = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.79, -0.42),
        new THREE.Vector3(0, 0.56, -0.18),
        new THREE.Vector3(0, 0.33, 0.14),
        new THREE.Vector3(0, 0.68, 0.31),
      ]),
      18,
      0.042,
      8,
      false,
    );
    frameParts.push(mainFrame);
    const headTube = new THREE.CylinderGeometry(0.034, 0.038, 0.24, 8);
    headTube.rotateX(0.22);
    headTube.translate(0, 0.77, -0.43);
    frameParts.push(headTube);
    for (const side of [-1, 1]) {
      const fork = new THREE.CylinderGeometry(0.015, 0.013, 0.56, 6);
      fork.rotateX(0.23);
      fork.translate(side * 0.06, 0.57, -0.51);
      frameParts.push(fork);
      const stay = new THREE.CylinderGeometry(0.012, 0.013, 0.44, 6);
      stay.rotateX(-0.68);
      stay.translate(side * 0.068, 0.5, 0.45);
      frameParts.push(stay);
    }
    this.mergedFrameGeo = mergeStaticParts(frameParts);
    for (const g of frameParts) g.dispose();

    // 2. Merged static dark anodized + rubber hardware (stem, grips, saddle, rear fender, open rack rail)
    const darkParts: THREE.BufferGeometry[] = [];
    const stem = new THREE.CylinderGeometry(0.022, 0.026, 0.33, 8);
    stem.rotateX(0.22);
    stem.translate(0, 0.96, -0.41);
    darkParts.push(stem);
    for (const side of [-1, 1]) {
      const grip = new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8);
      grip.rotateZ(Math.PI / 2);
      grip.rotateY(side * -0.78);
      grip.translate(side * 0.295, 1.104, -0.265);
      darkParts.push(grip);
    }
    const saddle = new THREE.SphereGeometry(0.11, 8, 7);
    saddle.scale(1.0, 0.38, 1.15);
    saddle.translate(0, 0.99, 0.39);
    darkParts.push(saddle);
    const rearFender = new THREE.TorusGeometry(0.378, 0.024, 6, 16, Math.PI * 1.05);
    rearFender.rotateY(Math.PI / 2);
    rearFender.translate(0, WHEEL_RADIUS_M, 0.57);
    darkParts.push(rearFender);
    const rackRail = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.16, 0.965, -0.47),
          new THREE.Vector3(-0.168, 0.965, -0.6),
          new THREE.Vector3(-0.15, 0.965, -0.7),
          new THREE.Vector3(0, 0.965, -0.712),
          new THREE.Vector3(0.15, 0.965, -0.7),
          new THREE.Vector3(0.168, 0.965, -0.6),
          new THREE.Vector3(0.16, 0.965, -0.47),
          new THREE.Vector3(0, 0.96, -0.46),
        ],
        true,
      ),
      22,
      0.01,
      6,
      true,
    );
    darkParts.push(rackRail);
    this.mergedDarkGeo = mergeStaticParts(darkParts);
    for (const g of darkParts) g.dispose();

    // 3. Merged static alloy parts (handlebars + seatpost + front rack deck)
    const alloyParts: THREE.BufferGeometry[] = [];
    const bar = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.34, 1.09, -0.22),
        new THREE.Vector3(-0.22, 1.12, -0.34),
        new THREE.Vector3(0.0, 1.12, -0.37),
        new THREE.Vector3(0.22, 1.12, -0.34),
        new THREE.Vector3(0.34, 1.09, -0.22),
      ]),
      18,
      0.013,
      6,
      false,
    );
    alloyParts.push(bar);
    const seatPost = new THREE.CylinderGeometry(0.019, 0.021, 0.34, 8);
    seatPost.rotateX(-0.24);
    seatPost.translate(0, 0.82, 0.355);
    alloyParts.push(seatPost);
    const rackDeck = new THREE.BoxGeometry(0.3, 0.01, 0.22);
    rackDeck.translate(0, 0.88, -0.58);
    alloyParts.push(rackDeck);
    this.mergedAlloyGeo = mergeStaticParts(alloyParts);
    for (const g of alloyParts) g.dispose();

    // 4. Merged crossed elastic bungee cords on front rack
    const bungeeA = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.15, 0.948, -0.475),
        new THREE.Vector3(0, 0.902, -0.588),
        new THREE.Vector3(0.15, 0.948, -0.695),
      ]),
      10,
      0.007,
      5,
      false,
    );
    const bungeeB = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.15, 0.948, -0.475),
        new THREE.Vector3(0, 0.904, -0.588),
        new THREE.Vector3(-0.15, 0.948, -0.695),
      ]),
      10,
      0.007,
      5,
      false,
    );
    this.mergedBungeeGeo = mergeStaticParts([bungeeA, bungeeB]);
    bungeeA.dispose();
    bungeeB.dispose();

    // 5. Merged BIXI livery panels (front plate + left/right rear skirt guards)
    const badgeParts: THREE.BufferGeometry[] = [];
    const plate = new THREE.BoxGeometry(0.2, 0.075, 0.016);
    plate.translate(0, 0.924, -0.715);
    badgeParts.push(plate);
    for (const side of [-1, 1]) {
      const skirt = new THREE.PlaneGeometry(0.4, 0.17);
      skirt.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
      skirt.translate(side * 0.072, 0.52, 0.65);
      badgeParts.push(skirt);
    }
    this.mergedBadgeGeo = mergeStaticParts(badgeParts);
    for (const g of badgeParts) g.dispose();

    // 6. Merged wheel sub-assemblies (1 rubber tire mesh + 1 alloy rim/sidewall/spokes mesh per wheel)
    const tire = new THREE.TorusGeometry(WHEEL_RADIUS_M, 0.035, 8, 22);
    tire.rotateY(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.032, 0.032, 0.095, 8);
    hub.rotateZ(Math.PI / 2);
    this.wheelTireGeo = mergeStaticParts([tire, hub]);
    tire.dispose();
    hub.dispose();

    const wheelAlloyParts: THREE.BufferGeometry[] = [];
    const rim = new THREE.TorusGeometry(0.296, 0.013, 6, 20);
    rim.rotateY(Math.PI / 2);
    wheelAlloyParts.push(rim);
    for (const sx of [-0.028, 0.028]) {
      const sw = new THREE.TorusGeometry(0.315, 0.005, 5, 20);
      sw.rotateY(Math.PI / 2);
      sw.translate(sx, 0, 0);
      wheelAlloyParts.push(sw);
    }
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.BoxGeometry(0.005, 0.56, 0.005);
      sp.rotateX((i / 4) * Math.PI);
      wheelAlloyParts.push(sp);
    }
    this.wheelAlloyGeo = mergeStaticParts(wheelAlloyParts);
    for (const g of wheelAlloyParts) g.dispose();

    // 7. Merged crank arms + individual level pedals + lights + ground contact shadow
    const armL = new THREE.BoxGeometry(0.018, 0.155, 0.024);
    armL.translate(-0.095, -0.07, 0);
    const armR = new THREE.BoxGeometry(0.018, 0.155, 0.024);
    armR.translate(0.095, 0.07, 0);
    this.crankArmsGeo = mergeStaticParts([armL, armR]);
    armL.dispose();
    armR.dispose();

    this.pedalGeo = new THREE.BoxGeometry(0.088, 0.022, 0.072);
    this.tailLightGeo = new THREE.BoxGeometry(0.042, 0.068, 0.024);
    this.headLightGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.032, 8);
    this.headLightGeo.rotateX(Math.PI / 2);
    this.shadowPlaneGeo = new THREE.PlaneGeometry(0.95, 2.05);
    this.shadowPlaneGeo.rotateX(-Math.PI / 2);

    this.classicFrameMat = new THREE.MeshPhysicalMaterial({
      color: 0x4b5563,
      roughness: 0.34,
      metalness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
    });
    this.ebikeFrameMat = new THREE.MeshPhysicalMaterial({
      color: 0x0077ed,
      roughness: 0.28,
      metalness: 0.28,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    });
    this.classicBungeeMat = new THREE.MeshStandardMaterial({ color: 0xd92d38, roughness: 0.72 });
    this.ebikeBungeeMat = new THREE.MeshStandardMaterial({ color: 0x0077ed, roughness: 0.72 });

    const classicTex = createNpcBixiBadgeTexture(false);
    const ebikeTex = createNpcBixiBadgeTexture(true);
    if (classicTex) this.ownedTextures.push(classicTex);
    if (ebikeTex) this.ownedTextures.push(ebikeTex);
    this.classicBadgeMat = new THREE.MeshStandardMaterial(
      classicTex ? { map: classicTex, roughness: 0.4 } : { color: 0xd92d38, roughness: 0.4 },
    );
    this.ebikeBadgeMat = new THREE.MeshStandardMaterial(
      ebikeTex ? { map: ebikeTex, roughness: 0.38 } : { color: 0x0077ed, roughness: 0.38 },
    );
    this.alloyMat = new THREE.MeshStandardMaterial({
      color: 0xcbd2da,
      roughness: 0.28,
      metalness: 0.8,
    });
    this.darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      roughness: 0.44,
      metalness: 0.45,
    });
    this.rubberMat = new THREE.MeshStandardMaterial({ color: 0x191c21, roughness: 0.88 });
    this.tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });
    this.headLightMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });

    const shadowTex = createContactShadowTexture();
    if (shadowTex) {
      this.ownedTextures.push(shadowTex);
      this.shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      });
    } else {
      this.shadowMat = null;
    }

    if (this.hasBrowserDecode) {
      this.weaveTex = createMakeHumanWeaveTexture();
      this.ownedTextures.push(this.weaveTex);
      void this.preloadCyclistBodies();
    }
  }

  private async preloadCyclistBodies(): Promise<void> {
    // LOD 1 (~2k tris) keeps NPC cyclists ultra-crisp at street viewing distance while saving ~65% vertex work
    const results = await Promise.allSettled(
      NPC_CYCLIST_BODY_IDS.map(async (id) => {
        const asset = await loadMakeHumanBodyAsset(`${PEOPLE_BASE_URL}/${id}.json`, { lodLevel: 1 });
        return asset ? { id, asset } : null;
      }),
    );

    if (this.disposed) {
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          r.value.asset.geometry.dispose();
          r.value.asset.albedoTex.dispose();
          r.value.asset.auxTex.dispose();
        }
      }
      return;
    }

    for (const r of results) {
      if (r.status !== 'fulfilled' || !r.value) continue;
      const { id, asset } = r.value;
      const rowArray = new Float32Array(this.maxRows);
      const rowAttr = new THREE.InstancedBufferAttribute(rowArray, 1);
      rowAttr.setUsage(THREE.DynamicDrawUsage);
      asset.geometry.setAttribute('aRow', rowAttr);

      const { material, depthMaterial } = createMakeHumanCyclistMaterials({
        name: `montreal-npc-cyclist-${id}`,
        bonesTex: this.bonesTex,
        albedoTex: asset.albedoTex,
        auxTex: asset.auxTex,
        weaveTex: this.weaveTex!,
        instanced: true,
      });

      const mesh = new THREE.InstancedMesh(asset.geometry, material, this.maxRows);
      mesh.name = `montreal-npc-cyclists-${id}`;
      mesh.customDepthMaterial = depthMaterial;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = !this.isLowQuality;
      mesh.receiveShadow = true;
      mesh.raycast = () => {};

      this.root.add(mesh);
      const entry: CastRenderEntry = {
        id,
        asset,
        mesh,
        material,
        depthMaterial,
        rowAttr,
        rowArray,
        count: 0,
      };
      this.castEntries.set(id, entry);
      this.castList.push(entry);
    }
  }

  get activeCount(): number {
    return this.agents.length;
  }

  private buildWheel(): THREE.Group {
    const grp = new THREE.Group();
    const tire = new THREE.Mesh(this.wheelTireGeo, this.rubberMat);
    tire.castShadow = !this.isLowQuality;
    const alloy = new THREE.Mesh(this.wheelAlloyGeo, this.alloyMat);
    grp.add(tire, alloy);
    return grp;
  }

  private buildNpcBike(
    bodyId: NpcCyclistBodyId,
    seed: number,
    isEbike: boolean,
  ): Omit<
    NpcCyclistAgent,
    | 'seg'
    | 't'
    | 'dir'
    | 'sideOffset'
    | 'speedMs'
    | 'curSpeedMs'
    | 'wheelAngle'
    | 'crankAngle'
    | 'phase'
    | 'waveTimer'
    | 'waveBlend'
  > {
    const root = new THREE.Group();
    const frameMat = isEbike ? this.ebikeFrameMat : this.classicFrameMat;
    const badgeMat = isEbike ? this.ebikeBadgeMat : this.classicBadgeMat;
    const bungeeMat = isEbike ? this.ebikeBungeeMat : this.classicBungeeMat;

    if (this.shadowMat) {
      const shadow = new THREE.Mesh(this.shadowPlaneGeo, this.shadowMat);
      shadow.position.set(0, 0.035, 0.04);
      root.add(shadow);
    }

    const frontWheel = this.buildWheel();
    frontWheel.position.set(0, WHEEL_RADIUS_M, -0.58);
    const rearWheel = this.buildWheel();
    rearWheel.position.set(0, WHEEL_RADIUS_M, 0.57);
    root.add(frontWheel, rearWheel);

    const frameMesh = new THREE.Mesh(this.mergedFrameGeo, frameMat);
    frameMesh.castShadow = !this.isLowQuality;
    const darkMesh = new THREE.Mesh(this.mergedDarkGeo, this.darkMetalMat);
    const alloyMesh = new THREE.Mesh(this.mergedAlloyGeo, this.alloyMat);
    const bungeeMesh = new THREE.Mesh(this.mergedBungeeGeo, bungeeMat);
    const badgeMesh = new THREE.Mesh(this.mergedBadgeGeo, badgeMat);

    const tailLight = new THREE.Mesh(this.tailLightGeo, this.tailLightMat);
    tailLight.position.set(0, 0.5, 0.945);
    const headLight = new THREE.Mesh(this.headLightGeo, this.headLightMat);
    headLight.position.set(0, 0.924, -0.728);
    root.add(frameMesh, darkMesh, alloyMesh, bungeeMesh, badgeMesh, tailLight, headLight);

    const crankAssembly = new THREE.Group();
    crankAssembly.position.set(0, BIXI_CYCLE_GEOM.bb[1], BIXI_CYCLE_GEOM.bb[2]);
    crankAssembly.add(new THREE.Mesh(this.crankArmsGeo, this.alloyMat));
    const leftPedalPivot = new THREE.Group();
    leftPedalPivot.position.set(-BIXI_CYCLE_GEOM.pedalX, -BIXI_CYCLE_GEOM.crankRadius, 0);
    leftPedalPivot.add(new THREE.Mesh(this.pedalGeo, this.rubberMat));
    const rightPedalPivot = new THREE.Group();
    rightPedalPivot.position.set(BIXI_CYCLE_GEOM.pedalX, BIXI_CYCLE_GEOM.crankRadius, 0);
    rightPedalPivot.add(new THREE.Mesh(this.pedalGeo, this.rubberMat));
    crankAssembly.add(leftPedalPivot, rightPedalPivot);
    root.add(crankAssembly);

    if (this.hasBrowserDecode && !this.castEntries.has(bodyId)) {
      root.visible = false;
    }

    return {
      root,
      frontWheel,
      rearWheel,
      crankAssembly,
      leftPedalPivot,
      rightPedalPivot,
      bodyId,
      seed,
      isEbike,
    };
  }

  private isEligibleSegment(seg: RoadSegmentIndex): boolean {
    if (seg.kind === 0) return false;
    if (seg.x1 > 2400 || seg.x2 > 2400) return false;
    if (Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1) < 16) return false;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const sx = seg.x1 + (seg.x2 - seg.x1) * f;
      const sz = seg.z1 + (seg.z2 - seg.z1) * f;
      if (isInOldPortWater(sx, sz, this.terrain.getHeight(sx, sz))) return false;
    }
    return true;
  }

  private sampleGroundY(x: number, z: number): number {
    const raw = this.terrain.getHeight(x, z);
    return isOnOldPortQuayDeck(x, z) ? Math.max(raw, OLD_PORT_QUAY_Y) : raw;
  }

  sync(roads: RoadSegmentIndex[], focusX: number, focusZ: number): void {
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (Math.hypot(a.root.position.x - focusX, a.root.position.z - focusZ) > EVICT_RADIUS_M) {
        this.root.remove(a.root);
        this.agents.splice(i, 1);
      }
    }

    if (roads.length === 0 || this.agents.length >= this.targetCount) return;

    const candidates: Array<{ seg: RoadSegmentIndex; weight: number }> = [];
    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      const mx = (seg.x1 + seg.x2) * 0.5;
      const mz = (seg.z1 + seg.z2) * 0.5;
      const d = Math.hypot(mx - focusX, mz - focusZ);
      if (d < 10 || d > 195) continue;
      if (!this.isEligibleSegment(seg)) continue;
      const weight = seg.kind >= 4 ? 2.5 : 1.0;
      candidates.push({ seg, weight });
    }
    if (candidates.length === 0) return;

    let totalWeight = 0;
    for (const c of candidates) totalWeight += c.weight;

    let guard = 0;
    while (this.agents.length < this.targetCount && guard++ < 60) {
      let r = Math.random() * totalWeight;
      let picked = candidates[0].seg;
      for (const c of candidates) {
        r -= c.weight;
        if (r <= 0) {
          picked = c.seg;
          break;
        }
      }

      const tInit = 0.1 + Math.random() * 0.8;
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const segWidth = (picked as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
      const sideOffset = picked.kind >= 4 ? 0.9 : Math.max(1.2, segWidth * 0.5 - 1.1);
      const dx = picked.x2 - picked.x1;
      const dz = picked.z2 - picked.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const rightX = (-dz / len) * dir;
      const rightZ = (dx / len) * dir;
      const sx = picked.x1 + dx * tInit + rightX * sideOffset;
      const sz = picked.z1 + dz * tInit + rightZ * sideOffset;

      let tooClose = false;
      for (const other of this.agents) {
        if (Math.hypot(other.root.position.x - sx, other.root.position.z - sz) < 12) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const seq = this.spawnSeq++;
      const isEbike = seq % 3 === 1;
      const bodyId = NPC_CYCLIST_BODY_IDS[seq % NPC_CYCLIST_BODY_IDS.length];
      const seed = seq * 13 + 7;
      const built = this.buildNpcBike(bodyId, seed, isEbike);
      const baseSpeed = isEbike ? 5.1 + Math.random() * 1.3 : 4.2 + Math.random() * 1.4;
      const sy = this.sampleGroundY(sx, sz) + 0.14;
      built.root.position.set(sx, sy, sz);
      this.root.add(built.root);

      this.agents.push({
        ...built,
        seg: picked,
        t: tInit,
        dir,
        sideOffset,
        speedMs: baseSpeed,
        curSpeedMs: baseSpeed,
        wheelAngle: Math.random() * Math.PI * 2,
        crankAngle: Math.random() * Math.PI * 2,
        phase: Math.random() * Math.PI * 2,
        waveTimer: 0,
        waveBlend: 0,
      });
    }
  }

  private findConnectedNext(
    roads: readonly RoadSegmentIndex[],
    endX: number,
    endZ: number,
    current: RoadSegmentIndex,
    fwdX: number,
    fwdZ: number,
  ): { seg: RoadSegmentIndex; dir: 1 | -1 } | null {
    let best: { seg: RoadSegmentIndex; dir: 1 | -1; dot: number } | null = null;
    for (let i = 0; i < roads.length; i++) {
      const cand = roads[i];
      if (cand === current || !this.isEligibleSegment(cand)) continue;
      const d1 = Math.hypot(cand.x1 - endX, cand.z1 - endZ);
      const d2 = Math.hypot(cand.x2 - endX, cand.z2 - endZ);
      if (d1 > 6.5 && d2 > 6.5) continue;
      const cdx = cand.x2 - cand.x1;
      const cdz = cand.z2 - cand.z1;
      const clen = Math.max(1, Math.hypot(cdx, cdz));
      const cDir: 1 | -1 = d1 <= d2 ? 1 : -1;
      const dot = ((cdx * cDir) / clen) * fwdX + ((cdz * cDir) / clen) * fwdZ;
      if (dot < -0.35) continue;
      if (!best || dot > best.dot) {
        best = { seg: cand, dir: cDir, dot };
      }
    }
    return best ? { seg: best.seg, dir: best.dir } : null;
  }

  update(params: {
    dt: number;
    now: number;
    riderX: number;
    riderZ: number;
    bellJustRung?: boolean;
    roads?: readonly RoadSegmentIndex[];
  }): void {
    const { dt, now, riderX, riderZ, bellJustRung = false, roads = [] } = params;
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    const tSec = now * 0.001;

    for (let c = 0; c < this.castList.length; c++) {
      this.castList[c].count = 0;
    }
    let activeRow = 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const dx = a.seg.x2 - a.seg.x1;
      const dz = a.seg.z2 - a.seg.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const fwdX = (dx / len) * a.dir;
      const fwdZ = (dz / len) * a.dir;

      const curX = a.root.position.x;
      const curZ = a.root.position.z;
      const distPlayer = Math.hypot(curX - riderX, curZ - riderZ);
      const targetSpeed = distPlayer < 5.5 ? a.speedMs * 0.42 : a.speedMs;
      a.curSpeedMs += (targetSpeed - a.curSpeedMs) * Math.min(1, clampedDt * 5);

      if (bellJustRung && distPlayer < 20) {
        a.waveTimer = 2.0;
      }

      a.t += (a.dir * a.curSpeedMs * clampedDt) / len;
      if (a.t > 0.98 || a.t < 0.02) {
        const endX = a.t > 0.98 ? a.seg.x2 : a.seg.x1;
        const endZ = a.t > 0.98 ? a.seg.z2 : a.seg.z1;
        const next = roads.length > 0 ? this.findConnectedNext(roads, endX, endZ, a.seg, fwdX, fwdZ) : null;
        if (next) {
          a.seg = next.seg;
          a.dir = next.dir;
          a.t = next.dir === 1 ? 0.03 : 0.97;
          const sw = (next.seg as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
          a.sideOffset = next.seg.kind >= 4 ? 0.9 : Math.max(1.2, sw * 0.5 - 1.1);
        } else {
          a.t = Math.max(0.02, Math.min(0.98, a.t));
          a.dir = (a.dir * -1) as 1 | -1;
        }
      }

      const ndx = a.seg.x2 - a.seg.x1;
      const ndz = a.seg.z2 - a.seg.z1;
      const nlen = Math.max(1, Math.hypot(ndx, ndz));
      const nfwdX = (ndx / nlen) * a.dir;
      const nfwdZ = (ndz / nlen) * a.dir;
      const nrightX = -nfwdZ;
      const nrightZ = nfwdX;

      const x = a.seg.x1 + ndx * a.t + nrightX * a.sideOffset;
      const z = a.seg.z1 + ndz * a.t + nrightZ * a.sideOffset;
      const y = this.sampleGroundY(x, z) + 0.14;
      const yF = this.sampleGroundY(x + nfwdX * 0.7, z + nfwdZ * 0.7);
      const yR = this.sampleGroundY(x - nfwdX * 0.7, z - nfwdZ * 0.7);
      const pitch = Math.max(-0.26, Math.min(0.26, Math.atan2(yF - yR, 1.4)));
      const yaw = Math.atan2(-nfwdX, -nfwdZ);

      a.wheelAngle -= (a.curSpeedMs * clampedDt) / WHEEL_RADIUS_M;
      a.crankAngle -= (a.curSpeedMs * clampedDt) / CRANK_METERS_PER_RAD;
      const swayLean = Math.sin(a.crankAngle) * 0.016 * clamp(a.curSpeedMs / 5, 0, 1);

      a.root.position.set(x, y, z);
      a.root.rotation.set(pitch, yaw, swayLean, 'YXZ');

      a.frontWheel.rotation.x = a.wheelAngle;
      a.rearWheel.rotation.x = a.wheelAngle;
      a.crankAssembly.rotation.x = a.crankAngle;
      a.leftPedalPivot.rotation.x = -a.crankAngle;
      a.rightPedalPivot.rotation.x = -a.crankAngle;

      if (a.waveTimer > 0) {
        a.waveTimer = Math.max(0, a.waveTimer - clampedDt);
      }
      const targetWave = a.waveTimer > 0.25 ? 1 : 0;
      a.waveBlend += (targetWave - a.waveBlend) * Math.min(1, clampedDt * 6.5);
      if (a.waveBlend < 0.004) a.waveBlend = 0;

      const entry =
        this.castEntries.get(a.bodyId) ?? this.castList[i % Math.max(1, this.castList.length)];
      if (entry && activeRow < this.maxRows) {
        a.root.visible = true;
        a.root.updateMatrix();
        this._scaleVec.setScalar(entry.asset.bixiScale);
        this._riderMat.copy(a.root.matrix).scale(this._scaleVec);

        const rowBase = activeRow * MH_TEX_WIDTH * 4;
        const boneSlice = this.boneData.subarray(rowBase, rowBase + MH_NB * 12);
        const glanceYaw =
          a.waveBlend > 0.05
            ? Math.sin(tSec * 2.5 + a.phase) * 0.28 * a.waveBlend
            : Math.sin(tSec * 0.65 + a.phase) * 0.1;

        solveBixiCyclePose(
          entry.asset,
          {
            crankRot: a.crankAngle,
            scale: entry.asset.bixiScale,
            steerAngle: 0,
            effort: clamp(a.curSpeedMs / 6.2, 0.35, 1.0),
            timeSec: tSec,
            seed: a.seed,
            lookYaw: glanceYaw,
            waveBlend: a.waveBlend,
            swing: 0.9,
          },
          boneSlice,
        );
        writeCyclistPalette(this.boneData, rowBase + MH_PAL_START * 4, entry.id, a.seed);

        entry.mesh.setMatrixAt(entry.count, this._riderMat);
        entry.rowArray[entry.count] = activeRow;
        entry.count += 1;
        activeRow += 1;
      } else if (this.hasBrowserDecode) {
        a.root.visible = false;
      }
    }

    for (let c = 0; c < this.castList.length; c++) {
      const entry = this.castList[c];
      entry.mesh.count = entry.count;
      entry.mesh.visible = entry.count > 0;
      if (entry.count > 0) {
        entry.mesh.instanceMatrix.clearUpdateRanges();
        entry.mesh.instanceMatrix.addUpdateRange(0, entry.count * 16);
        entry.mesh.instanceMatrix.needsUpdate = true;
        entry.rowAttr.clearUpdateRanges();
        entry.rowAttr.addUpdateRange(0, entry.count);
        entry.rowAttr.needsUpdate = true;
      }
    }
    if (activeRow > 0) {
      this.bonesTex.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.clear();
    this.agents.length = 0;

    for (const entry of this.castList) {
      entry.mesh.dispose();
      entry.asset.geometry.dispose();
      entry.asset.albedoTex.dispose();
      entry.asset.auxTex.dispose();
      entry.material.dispose();
      entry.depthMaterial.dispose();
    }
    this.castList.length = 0;
    this.castEntries.clear();
    this.bonesTex.dispose();

    const geos = [
      this.mergedFrameGeo,
      this.mergedDarkGeo,
      this.mergedAlloyGeo,
      this.mergedBungeeGeo,
      this.mergedBadgeGeo,
      this.wheelTireGeo,
      this.wheelAlloyGeo,
      this.crankArmsGeo,
      this.pedalGeo,
      this.tailLightGeo,
      this.headLightGeo,
      this.shadowPlaneGeo,
    ];
    for (const g of geos) g.dispose();
    for (const t of this.ownedTextures) t.dispose();
    const mats: Array<THREE.Material | null> = [
      this.classicFrameMat,
      this.ebikeFrameMat,
      this.classicBungeeMat,
      this.ebikeBungeeMat,
      this.classicBadgeMat,
      this.ebikeBadgeMat,
      this.alloyMat,
      this.darkMetalMat,
      this.rubberMat,
      this.tailLightMat,
      this.headLightMat,
      this.shadowMat,
    ];
    for (const m of mats) m?.dispose();
  }
}
