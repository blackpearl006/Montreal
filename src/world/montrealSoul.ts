import * as THREE from 'three';
import { isInOldPortWater, isOnOldPortQuayDeck, OLD_PORT_QUAY_Y } from './oldPort';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import { sampleLachineCanalCopingY } from './lachineCanal';
import { computeStereoPan } from './ambientZones';
import { HumanModelLibrary, type RealisticHumanRig } from './humanModels';
import { DOG_BREEDS, type DogBreed } from './dogModels';
import { MakeHumanCrowd, stride, type CrowdPersonSpec } from './external/MakeHumanCrowd';
import { ProceduralDogBridge, type ProceduralDogHandle } from './external/ProceduralDogBridge';
import { YukaCrowdSteering, type SteeringSyncEntry } from './external/YukaCrowdSteering';
import { HERO_MONTREAL_SHOPS } from './montrealShops';
import {
  SidewalkGraph,
  Y_OFF_CROSSWALK,
  Y_OFF_SIDEWALK,
  blendCurbOffset,
  cornerAdjustedSpeed,
  evaluateCornerArc,
  rotateYawCapped,
  sampleSidewalkEdgePoint,
  type SidewalkEdge,
  type SidewalkPoint,
  type SidewalkRouteStep,
} from './people/sidewalkGraph';

export interface PedestrianStats {
  count: number;
  meanSpeed: number;
  meanCyclesPerMetre: number;
  maxFootSlip: number;
  meanDistanceTravelled: number;
}

export interface CrosswalkDef {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  dirX: number;
  dirZ: number;
}

export interface MuralWallCandidate {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
}

export interface FrenchBubble {
  id: string;
  fr: string;
  en: string;
  speaker: 'pedestrian' | 'cone' | 'hill' | 'squirrel' | 'culture';
  createdAt: number;
}

export type SquirrelSurface = 'sidewalk' | 'park' | 'canal_grass' | 'coping' | 'plaza';

export interface SquirrelSpotDef {
  x: number;
  z: number;
  morph: 'grey' | 'black';
  hasBagel: boolean;
  scale: number;
  surface: SquirrelSurface;
  /** Exact canonical surface offset: sidewalk=0.20, park=0.06, canal_grass=0.055, plaza=0.00, coping=dynamic(copingY-terr) */
  yOffset: number;
  /** Safe bounded XZ scamper radius in meters (0 on coping/narrow sidewalks). */
  scamperRadius: number;
}

export interface HeroMuralDef {
  x: number;
  z: number;
  rotY: number;
  w: number;
  h: number;
  baseOffsetY: number;
  matIdx: number;
}

export interface SquirrelChitterCue {
  id: number;
  x: number;
  z: number;
  distM: number;
  pan: number;
  hasBagel: boolean;
  excited: boolean;
}

export interface NearestSquirrelMatch {
  id: number;
  x: number;
  z: number;
  distM: number;
  hasBagel: boolean;
}

export interface MontrealSoulOptions {
  isLowQuality?: boolean;
}

const SQUIRREL_CHITTER_RADIUS_M = 18;
const SQUIRREL_BELL_CHITTER_RADIUS_M = 22;
const SQUIRREL_ANIM_CULL_RADIUS_M = 135;

/** Warm, ultra-friendly Canadian/Montrealer bell greetings (Gentle default mode: realMontreal === false). */
const WARM_BELL_LINES: [string, string][] = [
  ['Allô! Merci pour la p’tite clochette, c’est super gentil — bonne journée!', 'Hey there! Thanks for the polite little bell — have a wonderful day, eh!'],
  ['Oh pardon, excusez-moi! Passez devant, profitez bien de votre balade!', 'Oh sorry, excuse me! Go right ahead — enjoy your ride today!'],
  ['Salut voisin! Quelle belle journée pour pédaler à Montréal!', 'Hey neighbour! What a lovely day for a bike ride around Montreal!'],
  ['Bonjour! Bienvenue dans le quartier — si vous cherchez un bon café, demandez-moi!', 'Bonjour! Welcome to the neighbourhood — happy to point you to a great coffee anytime!'],
  ['Coucou! Magnifique journée, prenez bien soin de vous!', 'Hi friend! Hope you’re having an amazing day out there!'],
];

/** Spicy Québécois scolding bell/speed lines (Real Montreal mode ONLY: realMontreal === true). */
const SCOLD_BELL_LINES: [string, string][] = [
  ['Hé! Doucement le BIXI, là!', 'Hey! Easy on the BIXI!'],
  ['Attention aux piétons, voyons donc!', 'Watch out for pedestrians!'],
  ['C’est une rue icitte, pas une piste de course!', 'This is a street, not a racetrack!'],
  ['Coupe-moi pas comme ça, tabarnouche!', 'Don’t cut me off like that!'],
  ['En français s’il vous plaît! Bonjour!', 'In French please! Bonjour!'],
  ['Hé là! C’est pour moi la sonnette?', 'Hey! Ringing your bell at me?'],
];

/** Warm, ultra-friendly Canadian neighborhood greetings (Gentle default mode). */
const WARM_CHATTER_LINES: [string, string][] = [
  ['Salut! Passe une super belle journée sur ton BIXI!', 'Hey there! Hope you have an awesome ride on that BIXI today!'],
  ['Allô voisin! N’hésite pas si tu veux un bon spot à bagels ou à café!', 'Hey neighbour! Let me know if you need a bagel or coffee recommendation — happy to help!'],
  ['Oh excuse-moi! Bonne route, profite bien du beau temps!', 'Oh sorry there! Safe travels, enjoy the beautiful weather!'],
  ['Bienvenue à Montréal! On est tellement contents de vous voir ici!', 'Welcome to Montreal! So glad you’re here — have the best time exploring!'],
  ['Beau sourire! Tu rends le quartier encore plus joyeux aujourd’hui!', 'Love the good vibes! Have a fantastic rest of your day, friend!'],
  ['Bonjour! Belle journée, hein? Profite de chaque instant!', 'Bonjour! Gorgeous day out, eh? Enjoy every minute of it!'],
];

/** Full Real Montreal chatter adding classic STM & orange cone banter (realMontreal === true). */
const REAL_CHATTER_LINES: [string, string][] = [
  ...WARM_CHATTER_LINES,
  ['40 minutes d’attente pis 3 autobus STM arrivent en même temps!', 'Wait 40 minutes and 3 STM buses arrive back-to-back!'],
  ['Les cônes orange se multiplient pendant la nuit, je te jure!', 'I swear the orange cones multiply overnight!'],
];

const SNOW_LINES: [string, string][] = [
  ['Bravo de pédaler dans la neige — prends un bon chocolat chaud après!', 'Stay warm out there, friend — treat yourself to a hot cocoa after!'],
  ['Allô! Fais bien attention sur la neige, on tient à toi!', 'Hey there! Stay safe on the snowy paths — have a cozy day!'],
  ['Belle détermination aujourd’hui! Merci de sourire même l’hiver!', 'Way to brave the snow today! Keep smiling and stay bundled up, eh!'],
];

const RAIN_LINES: [string, string][] = [
  ['Prends soin de toi sous la pluie — bonne route, voisin!', 'Stay dry out there, friend — safe travels around town!'],
  ['Oh bravo sous la pluie! Un bon thé chaud t’attend sûrement!', 'Respect for riding in the rain! Hope you get a cozy warm drink soon!'],
  ['Attention où c’est glissant, et passe une merveilleuse journée!', 'Watch the slick spots and have a genuinely wonderful day anyway!'],
];

/** Warm evening lines (Gentle default mode: zero pothole warning). */
const WARM_NIGHT_LINES: [string, string][] = [
  ['Bonsoir voisin! Rentre en sécurité, Montréal brille grâce à toi!', 'Good evening neighbour! Get home safe out there — enjoy the city lights!'],
  ['Belle balade de soir! Passe une douce et belle nuit!', 'Lovely evening ride! Wishing you a super relaxing night, friend!'],
  ['Allô! Profite bien de la belle soirée à Montréal!', 'Hey there! Hope you’re having the best night exploring Montreal!'],
];

/** Real Montreal night lines including dark pothole warning (realMontreal === true). */
const REAL_NIGHT_LINES: [string, string][] = [
  ...WARM_NIGHT_LINES,
  ['Attention aux nids-de-poule dans le noir!', 'Watch for potholes in the dark!'],
];

/**
 * 10 subtle park-only Montreal squirrel spots (Mount Royal, Parc Jeanne-Mance & Lachine Canal grass —
 * zero downtown sidewalk squirrels).
 */
export const SQUIRREL_SPOTS: readonly SquirrelSpotDef[] = [
  // Lachine Canal emerald banks
  { x: 710.6, z: 1686.0, morph: 'grey', hasBagel: true, scale: 1.56, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 724.0, z: 1677.3, morph: 'black', hasBagel: false, scale: 1.5, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 576.0, z: 1780.0, morph: 'black', hasBagel: false, scale: 1.5, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.9 },
  { x: 476.7, z: 1856.1, morph: 'black', hasBagel: false, scale: 1.5, surface: 'park', yOffset: 0.06, scamperRadius: 0.9 },

  // Mount Royal Chemin Olmsted & Belvédère Kondiaronk park edges
  { x: -1122.9, z: -903.6, morph: 'grey', hasBagel: true, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1141.1, z: -907.4, morph: 'black', hasBagel: false, scale: 1.5, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1495.0, z: 173.0, morph: 'grey', hasBagel: false, scale: 1.54, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },

  // Parc Jeanne-Mance & Parc La Fontaine
  { x: -1420.0, z: -1095.0, morph: 'grey', hasBagel: true, scale: 1.54, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -1465.0, z: -1125.0, morph: 'black', hasBagel: false, scale: 1.5, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -190.0, z: -2380.0, morph: 'black', hasBagel: true, scale: 1.54, surface: 'park', yOffset: 0.06, scamperRadius: 1.2 },
];

/**
 * 10 ray-verified unoccluded hero Montreal murals snapped +0.24m outside real Overture facades
 * (including 5 bold murals lining both sides of Boulevard Saint-Laurent from 21m to 112m).
 */
export const HERO_MURALS: readonly HeroMuralDef[] = [
  // === BOULEVARD SAINT-LAURENT MURAL FESTIVAL GALLERY (5 unoccluded murals in first 10–22s!) ===
  // 1. RIGHT street facade (-1_-2 b[381], h=10.4m) — 21m ahead RIGHT, visible at t = 0s
  { x: -241.13, z: -928.3, rotY: -0.5641, w: 10.2, h: 7.0, baseOffsetY: 2.4, matIdx: 1 },
  // 2. RIGHT street facade (-1_-2 b[382], h=8.1m) — 33m ahead RIGHT, visible at t = 0s
  { x: -251.23, z: -934.9, rotY: -0.5924, w: 10.6, h: 5.3, baseOffsetY: 2.1, matIdx: 2 },
  // 3. LEFT grand MURAL centerpiece (-1_-2 b[353], h=15.5m) — 40m ahead LEFT, 18x11.2m portrait
  { x: -268.49, z: -920.74, rotY: 2.5753, w: 18.0, h: 11.2, baseOffsetY: 2.8, matIdx: 0 },
  // 4. LEFT street facade (-1_-2 b[174], h=11.6m) — 70m ahead LEFT
  { x: -293.62, z: -936.95, rotY: 2.5592, w: 17.5, h: 8.2, baseOffsetY: 2.4, matIdx: 3 },
  // 5. RIGHT grand 17.5m MURAL billboard (-1_-2 b[163], h=17.5m) — 112m ahead RIGHT
  { x: -317.75, z: -976.22, rotY: -0.564, w: 18.0, h: 12.6, baseOffsetY: 3.2, matIdx: 1 },

  // === DOWNTOWN AVENUE MCGILL COLLEGE (verified 0 occlusion!) ===
  // 6. Right side 52m ahead of Downtown spawn
  { x: -232.2, z: 313.7, rotY: 0.97, w: 11.3, h: 7.5, baseOffsetY: 3.4, matIdx: 0 },

  // === OLD MONTREAL RUE NOTRE-DAME OUEST ===
  // 7. RIGHT facade (1_0 b[55], h=18.4m) — 18m ahead RIGHT
  { x: 710.09, z: 357.68, rotY: -2.0712, w: 11.8, h: 8.8, baseOffsetY: 3.4, matIdx: 2 },
  // 8. LEFT facade (1_0 b[46], h=15.2m) — 20m ahead LEFT
  { x: 698.86, z: 350.16, rotY: 1.1035, w: 10.2, h: 7.8, baseOffsetY: 3.2, matIdx: 3 },

  // === PLATEAU AVENUE DU MONT-ROYAL EST ===
  // 9. LEFT facade (-2_-5 b[239], h=12.7m) — 12m ahead LEFT
  { x: -849.3, z: -2612.32, rotY: 0.9757, w: 6.8, h: 7.4, baseOffsetY: 3.0, matIdx: 3 },
  // 10. RIGHT facade (-2_-5 b[241], h=11.6m) — 27m ahead RIGHT
  { x: -824.55, z: -2614.23, rotY: -2.1406, w: 6.6, h: 6.8, baseOffsetY: 2.8, matIdx: 1 },
];

type CrowdTheme = 'festival' | 'nightlife' | 'conference' | 'canal' | 'tamtams';

interface CrowdClusterDef {
  x: number;
  z: number;
  count: number;
  radius: number;
  theme: CrowdTheme;
  yOffset: number;
}

const CROWD_CLUSTERS: CrowdClusterDef[] = [
  // Quartier des Spectacles / Complexe Desjardins & Place des Arts plaza — lively festival/daytime crowd
  { x: 109, z: -311, count: 7, radius: 7.0, theme: 'festival', yOffset: Y_OFF_SIDEWALK },
  { x: 168, z: -262, count: 5, radius: 5.5, theme: 'festival', yOffset: Y_OFF_SIDEWALK },
  { x: 242, z: -288, count: 6, radius: 7.2, theme: 'canal', yOffset: Y_OFF_SIDEWALK },
  // Rue Sainte-Catherine Ouest commercial corridor (Eaton/McGill -> Peel)
  { x: -186, z: 271, count: 6, radius: 5.6, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  { x: -298, z: 440, count: 6, radius: 5.8, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  { x: -404, z: 590, count: 5, radius: 5.4, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  // McGill University (Roddick Gates shifted (+40, -32) to match (-537.3, 123.5) & Lower Field student crowds)
  { x: -525, z: 116, count: 6, radius: 6.8, theme: 'canal', yOffset: 0.16 },
  { x: -600, z: 63, count: 7, radius: 8.8, theme: 'canal', yOffset: 0.12 },
  { x: -662, z: 10, count: 5, radius: 6.5, theme: 'canal', yOffset: 0.14 },
  // Concordia University (Hall Building lawn plaza, EV & JMSB — strictly off green REV bike lane!)
  { x: -846, z: 874, count: 6, radius: 5.0, theme: 'canal', yOffset: Y_OFF_SIDEWALK },
  { x: -790, z: 970, count: 5, radius: 6.0, theme: 'festival', yOffset: Y_OFF_SIDEWALK },
  { x: -835, z: 1055, count: 5, radius: 6.2, theme: 'canal', yOffset: Y_OFF_SIDEWALK },
  // Old Montreal — Place Jacques-Cartier & Rue Saint-Paul Est bustling crowds!
  { x: 1154.7, z: -311.2, count: 8, radius: 8.6, theme: 'festival', yOffset: Y_OFF_SIDEWALK },
  { x: 1188, z: -242, count: 6, radius: 6.5, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  { x: 1138, z: -146, count: 5, radius: 5.8, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  // La Grande Roue de Montréal / Old Port boardwalk — safely ON the dry wooden island pier (never in water!)
  { x: 1480.0, z: -342.0, count: 6, radius: 4.0, theme: 'festival', yOffset: 1.25 },
  { x: 1485.0, z: -335.0, count: 4, radius: 3.4, theme: 'canal', yOffset: 1.25 },
  // Old Port paved west promenade beside La Grande Roue footbridge
  { x: 1418.0, z: -362.0, count: 6, radius: 5.5, theme: 'canal', yOffset: 0.14 },
  // Montreal Science Centre & IMAX®TELUS plaza (Quai King-Edward)
  { x: 1272.0, z: 28.0, count: 7, radius: 7.5, theme: 'festival', yOffset: 0.14 },
  // Voiles en Voiles pirate-ship park & MTL Zipline / Bungee promenade
  { x: 1555.0, z: -452.0, count: 6, radius: 6.5, theme: 'festival', yOffset: 0.14 },
  // Plage de l'Horloge (Clock Tower Beach) visitors
  { x: 1668.0, z: -685.0, count: 6, radius: 8.0, theme: 'canal', yOffset: 0.14 },
  // Boulevard Saint-Laurent & Rue Crescent — nightlife revelers outside clubs/patios
  { x: -468, z: -944, count: 5, radius: 4.0, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  { x: -648, z: 789, count: 5, radius: 4.0, theme: 'nightlife', yOffset: Y_OFF_SIDEWALK },
  // Palais des congrès & Mila/Startupfest — the only 2 conference clusters with lanyards/totes
  { x: 624, z: 66, count: 4, radius: 4.0, theme: 'conference', yOffset: Y_OFF_SIDEWALK },
  { x: 1275, z: 248, count: 4, radius: 3.8, theme: 'conference', yOffset: Y_OFF_SIDEWALK },
  // Lachine Canal grassy banks — relaxed Montrealers on verified dry north emerald strip
  { x: 448.0, z: 1900.0, count: 4, radius: 4.0, theme: 'canal', yOffset: 0.06 },
  { x: 726.0, z: 1682.0, count: 4, radius: 4.0, theme: 'canal', yOffset: 0.06 },
  // Parc Jeanne-Mance / Tam-Tams — drum-circle & park revelers swaying to beats
  { x: -1435, z: -1108, count: 6, radius: 5.0, theme: 'tamtams', yOffset: 0.09 },
];

/**
 * Merge multiple BufferGeometries (pos + normal + uv) into a single non-indexed BufferGeometry.
 * Disposes every input geometry after copying so transient buffers never leak.
 */
function mergeTexturedGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
  const uv = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const u = g.attributes.uv as THREE.BufferAttribute | undefined;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    if (u) {
      uv.set(u.array as Float32Array, offset * 2);
    }
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Merge multiple BufferGeometries with per-part solid vertex colors into a single draw call.
 * Disposes every input geometry after copying so transient buffers never leak.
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

function makeColoredPart(
  geo: THREE.BufferGeometry,
  color: number,
  opts?: {
    scale?: readonly [number, number, number];
    preTranslate?: readonly [number, number, number];
    rot?: readonly [number, number, number];
    pos?: readonly [number, number, number];
  },
): { geo: THREE.BufferGeometry; color: number } {
  if (opts?.scale) geo.scale(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (opts?.preTranslate) {
    geo.translate(opts.preTranslate[0], opts.preTranslate[1], opts.preTranslate[2]);
  }
  if (opts?.rot) {
    if (opts.rot[0]) geo.rotateX(opts.rot[0]);
    if (opts.rot[1]) geo.rotateY(opts.rot[1]);
    if (opts.rot[2]) geo.rotateZ(opts.rot[2]);
  }
  if (opts?.pos) geo.translate(opts.pos[0], opts.pos[1], opts.pos[2]);
  return { geo, color };
}

function buildSquirrelSubAssemblies(morph: 'grey' | 'black'): {
  bodyGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  tailGeo: THREE.BufferGeometry;
} {
  const isGrey = morph === 'grey';
  const fur = isGrey ? 0x8f6f56 : 0x16171a;
  const backSaddle = isGrey ? 0x72543e : 0x24262b;
  const belly = isGrey ? 0xfff4df : 0xeae0cc;
  const cheek = isGrey ? 0xb59578 : 0x2a2c32;
  const tailRootCol = isGrey ? 0x5c4534 : 0x141518;
  const tailMidCol = isGrey ? 0x8c6b52 : 0x282b31;
  const tailCrestCol = isGrey ? 0xefe3ce : 0x9096a0;
  const tailTipCol = isGrey ? 0xfbf4e6 : 0xd4d8de;
  const pinkNose = 0xf495a4;
  const pinkEar = 0xf29ca8;
  const eyeCol = 0x0a0b0e;
  const catchlightCol = 0xffffff;

  // 1. Plump Body Sub-Assembly (pivot at ground center (0, 0, 0))
  const bodyGeo = mergeColoredGeometries([
    // Left & right chubby hind feet (bottoms sit cleanly at y = 0.000)
    makeColoredPart(new THREE.SphereGeometry(0.048, 6, 5), fur, {
      scale: [0.88, 0.48, 1.48],
      pos: [-0.084, 0.023, 0.045],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.048, 6, 5), fur, {
      scale: [0.88, 0.48, 1.48],
      pos: [0.084, 0.023, 0.045],
    }),
    // Extra-wide pear-shaped haunches
    makeColoredPart(new THREE.SphereGeometry(0.125, 8, 6), fur, {
      scale: [1.26, 0.98, 1.14],
      pos: [0, 0.13, -0.042],
    }),
    // Warm russet / charcoal dorsal back saddle for unmistakable silhouette from behind
    makeColoredPart(new THREE.SphereGeometry(0.104, 8, 6), backSaddle, {
      scale: [1.06, 0.98, 0.82],
      pos: [0, 0.188, -0.052],
    }),
    // Plump upright torso
    makeColoredPart(new THREE.SphereGeometry(0.13, 8, 6), fur, {
      scale: [1.14, 1.12, 1.18],
      pos: [0, 0.168, 0.008],
    }),
    // Wrap-around bright cream belly + high throat bib (reads from front & 3/4 side views!)
    makeColoredPart(new THREE.SphereGeometry(0.116, 8, 6), belly, {
      scale: [1.06, 1.02, 0.86],
      pos: [0, 0.158, 0.088],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.072, 6, 5), belly, {
      scale: [1.05, 0.9, 0.78],
      pos: [0, 0.238, 0.1],
    }),
    // Cute tucked front paws
    makeColoredPart(new THREE.SphereGeometry(0.036, 6, 5), fur, {
      scale: [0.84, 0.78, 1.18],
      rot: [0, 0.3, 0],
      pos: [-0.078, 0.19, 0.145],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.036, 6, 5), fur, {
      scale: [0.84, 0.78, 1.18],
      rot: [0, -0.3, 0],
      pos: [0.078, 0.19, 0.145],
    }),
  ]);

  // 2. Expressive Head Sub-Assembly (pivot at neck (0, 0.296, 0.095))
  const headGeo = mergeColoredGeometries([
    // Cranium
    makeColoredPart(new THREE.SphereGeometry(0.094, 8, 6), fur, {
      scale: [1.08, 0.98, 1.12],
    }),
    // Chubby cheeks & snout
    makeColoredPart(new THREE.SphereGeometry(0.048, 6, 5), cheek, {
      pos: [-0.058, -0.015, 0.048],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.048, 6, 5), cheek, {
      pos: [0.058, -0.015, 0.048],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.04, 6, 5), cheek, {
      scale: [1.0, 0.86, 1.16],
      pos: [0, -0.016, 0.086],
    }),
    // Bright pink nose
    makeColoredPart(new THREE.SphereGeometry(0.02, 6, 5), pinkNose, {
      pos: [0, -0.009, 0.128],
    }),
    // Glossy dark eyes + crisp white specular catchlight dots
    makeColoredPart(new THREE.SphereGeometry(0.022, 6, 5), eyeCol, {
      pos: [-0.056, 0.026, 0.072],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.022, 6, 5), eyeCol, {
      pos: [0.056, 0.026, 0.072],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.008, 5, 4), catchlightCol, {
      pos: [-0.062, 0.035, 0.088],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.008, 5, 4), catchlightCol, {
      pos: [0.062, 0.035, 0.088],
    }),
    // Tall rounded ears + pink inner-ear pads
    makeColoredPart(new THREE.SphereGeometry(0.034, 6, 5), fur, {
      scale: [0.68, 1.32, 0.84],
      preTranslate: [0, 0.026, 0],
      rot: [0, 0, 0.16],
      pos: [-0.058, 0.068, -0.01],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.02, 5, 4), pinkEar, {
      scale: [0.6, 1.18, 0.5],
      preTranslate: [0, 0.024, 0.015],
      rot: [0, 0, 0.16],
      pos: [-0.058, 0.068, -0.01],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.034, 6, 5), fur, {
      scale: [0.68, 1.32, 0.84],
      preTranslate: [0, 0.026, 0],
      rot: [0, 0, -0.16],
      pos: [0.058, 0.068, -0.01],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.02, 5, 4), pinkEar, {
      scale: [0.6, 1.18, 0.5],
      preTranslate: [0, 0.024, 0.015],
      rot: [0, 0, -0.16],
      pos: [0.058, 0.068, -0.01],
    }),
  ]);

  // 3. Oversized Two-Tone Frosted S-Curved Tail Sub-Assembly (pivot at tail root (0, 0.132, -0.148))
  const tailGeo = mergeColoredGeometries([
    makeColoredPart(new THREE.SphereGeometry(0.076, 8, 6), tailRootCol, {
      scale: [0.98, 1.16, 1.2],
      pos: [0, 0.042, -0.045],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.098, 8, 6), tailMidCol, {
      scale: [1.06, 1.28, 1.1],
      pos: [0, 0.155, -0.1],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.114, 8, 6), tailCrestCol, {
      scale: [1.12, 1.24, 1.16],
      pos: [0, 0.292, -0.072],
    }),
    makeColoredPart(new THREE.SphereGeometry(0.092, 8, 6), tailTipCol, {
      scale: [1.02, 1.08, 1.26],
      pos: [0, 0.392, 0.018],
    }),
  ]);

  return { bodyGeo, headGeo, tailGeo };
}

function createBagelTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm golden-amber wood-fired St-Viateur Montreal bagel glaze
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#e69a38');
  grad.addColorStop(0.5, '#f4b656');
  grad.addColorStop(1, '#c87420');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle toasted wood-oven blisters
  for (let i = 0; i < 24; i++) {
    const bx = (i * 53 + 17) % size;
    const by = (i * 37 + 29) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 62, 16, 0.24)' : 'rgba(255, 224, 162, 0.28)';
    ctx.beginPath();
    ctx.ellipse(bx, by, 7 + (i % 5), 4 + (i % 3), (i * 0.7) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // High-contrast toasted sesame seeds with dark-amber drop shadow for crisp mid-distance readability
  for (let i = 0; i < 112; i++) {
    const sx = ((i * 29 + 11) % (size - 6)) + 3;
    const sy = ((i * 47 + 7) % (size - 6)) + 3;
    const angle = (i * 1.13) % Math.PI;

    ctx.save();
    ctx.translate(sx + 1, sy + 1);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(110, 52, 10, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.3, 1.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);
    ctx.fillStyle = i % 3 === 0 ? '#ffeec2' : '#fff9e8';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, 31);
  grad.addColorStop(0.0, 'rgba(14, 18, 24, 0.56)');
  grad.addColorStop(8 / 31, 'rgba(14, 18, 24, 0.56)');
  grad.addColorStop(18 / 31, 'rgba(14, 18, 24, 0.30)');
  grad.addColorStop(1.0, 'rgba(14, 18, 24, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMuralTexture(variant: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (variant === 0) {
    // Tribute to iconic Downtown Montreal Leonard Cohen warm portrait mural
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1e3554');
    grad.addColorStop(0.55, '#c77a42');
    grad.addColorStop(1, '#2a2229');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Warm golden halo behind silhouette
    ctx.fillStyle = '#f4b963';
    ctx.beginPath();
    ctx.arc(256, 210, 148, 0, Math.PI * 2);
    ctx.fill();

    // Stylized fedora hat & shoulders silhouette
    ctx.fillStyle = '#1d1b24';
    ctx.beginPath();
    ctx.ellipse(256, 152, 128, 22, -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(184, 72, 144, 86, [34, 34, 6, 6]);
    ctx.fill();
    // Hat band
    ctx.fillStyle = '#d95b43';
    ctx.fillRect(186, 134, 140, 12);

    // Stylized portrait head & coat collar
    ctx.fillStyle = '#e7c6a5';
    ctx.beginPath();
    ctx.ellipse(256, 232, 66, 78, 0, 0, Math.PI * 2);
    ctx.fill();
    // Sunglasses / warm shadow
    ctx.fillStyle = '#24222c';
    ctx.fillRect(212, 212, 36, 18);
    ctx.fillRect(264, 212, 36, 18);
    ctx.fillRect(248, 217, 16, 4);
    // Coat & scarf
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.moveTo(96, 512);
    ctx.quadraticCurveTo(130, 326, 256, 322);
    ctx.quadraticCurveTo(382, 326, 416, 512);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d95b43';
    ctx.fillRect(232, 322, 48, 128);

    // Subtle graphic subtitle
    ctx.fillStyle = 'rgba(255,244,224,0.88)';
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MONTRÉAL', 256, 480);
  } else if (variant === 1) {
    // Saint-Laurent MURAL Festival vivid botanical & geometric collage
    ctx.fillStyle = '#f5ebd8';
    ctx.fillRect(0, 0, w, h);

    // Bold color blocks
    ctx.fillStyle = '#e05a47';
    ctx.beginPath();
    ctx.arc(140, 150, 145, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1d7a74';
    ctx.beginPath();
    ctx.moveTo(512, 0);
    ctx.lineTo(512, 360);
    ctx.lineTo(220, 512);
    ctx.lineTo(140, 260);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f2b84b';
    ctx.beginPath();
    ctx.arc(380, 140, 96, 0, Math.PI * 2);
    ctx.fill();

    // Stylized botanical leaves
    ctx.fillStyle = '#12394a';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(260, 340);
      ctx.rotate(-0.9 + i * 0.36);
      ctx.beginPath();
      ctx.ellipse(0, -110, 28, 92, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp white graphic rings
    ctx.strokeStyle = '#fff9f0';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(160, 355, 74, 0, Math.PI * 2);
    ctx.stroke();
  } else if (variant === 2) {
    // Quartier des Spectacles Jazz & STM Metro poster art
    ctx.fillStyle = '#17253a';
    ctx.fillRect(0, 0, w, h);

    const stripes = ['#00a859', '#f08122', '#ffd400', '#0095e6'];
    stripes.forEach((col, i) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 28;
      ctx.beginPath();
      ctx.arc(90, 440, 170 + i * 56, -Math.PI * 0.55, 0.1);
      ctx.stroke();
    });

    // Warm sunlit moon & skyline bars
    ctx.fillStyle = '#f8e5c2';
    ctx.beginPath();
    ctx.arc(372, 134, 72, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e85d4a';
    ctx.fillRect(280, 265, 44, 247);
    ctx.fillStyle = '#f4b956';
    ctx.fillRect(338, 220, 52, 292);
    ctx.fillStyle = '#2ab3a6';
    ctx.fillRect(404, 305, 46, 207);
  } else {
    // Mount Royal & Quebec winter graphic mural
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#2a5682');
    grad.addColorStop(0.55, '#f29f74');
    grad.addColorStop(1, '#f7d8b5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#fff7e8';
    ctx.beginPath();
    ctx.arc(256, 170, 88, 0, Math.PI * 2);
    ctx.fill();

    // Mount Royal silhouette
    ctx.fillStyle = '#1f4d4f';
    ctx.beginPath();
    ctx.moveTo(0, 512);
    ctx.lineTo(0, 340);
    ctx.quadraticCurveTo(180, 190, 320, 295);
    ctx.quadraticCurveTo(430, 365, 512, 315);
    ctx.lineTo(512, 512);
    ctx.closePath();
    ctx.fill();

    // Subtle glowing Mount Royal Cross icon
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(204, 218, 6, 46);
    ctx.fillRect(192, 232, 30, 6);
  }

  // Subtle brick texture overlay so mural feels painted onto real Montreal brick!
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < h; y += 10) {
    ctx.fillRect(0, y, w, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface PedestrianAgent {
  id: string;
  steeringId: string;
  seed: number;
  plateauStyle: boolean;
  hasCup: boolean;
  includeScarf: boolean;
  includeCrossbodyBag: boolean;
  /** Lazily created ONLY when MakeHuman cannot render this agent. */
  rig: RealisticHumanRig | null;
  dog: ProceduralDogHandle | null;
  leashMesh: THREE.Mesh | null;
  dogX: number;
  dogZ: number;
  dogY: number;
  dogYaw: number;
  dogVelX: number;
  dogVelZ: number;
  dogPhase: number;
  isJogging: boolean;
  seg: RoadSegmentIndex;
  edge: SidewalkEdge | null;
  route: SidewalkRouteStep[];
  routeIdx: number;
  state: 'walking' | 'idle' | 'crossing';
  idleTimer: number;
  t: number;
  dir: 1 | -1;
  speedMs: number;
  actualSpeedMs: number;
  sideSign: 1 | -1;
  sidestep: number;
  /** Normalized [0, 1) full two-step stride cycle matching MakeHuman. */
  walkPhase: number;
  breathPhase: number;
  waveTimer: number;
  cooldownUntil: number;
  /** Shared ID when walking as a side-by-side friendly pair; null when solo/jogging. */
  pairId: number | null;
  /** 0 = inner sidewalk friend, 1 = outer friend (~0.68m further from curb). */
  pairRole: 0 | 1;
  /** Extra outward lateral offset (0 for solo/inner, +0.68m for paired outer friend). */
  pairLateralOffset: number;
  chatPhase: number;
  currX: number;
  currZ: number;
  currY: number;
  yaw: number;
  velX: number;
  velZ: number;
  distTravelled: number;
  cyclesAccum: number;
  lastFootSlip: number;
  lastMoveDist: number;
  lastCyclesPerMetre: number;
  /** Crossing transition when stepping across a road at an intersection. */
  crossT: number;
  crossLen: number;
  crossFromX: number;
  crossFromZ: number;
  crossToX: number;
  crossToZ: number;
  crossNextEdge: SidewalkEdge | null;
  crossNextDir: 1 | -1;
  crossNextSide: 1 | -1;
  crossWaiting: boolean;
}

interface RoadCrosserAgent {
  id: string;
  seed: number;
  plateauStyle: boolean;
  hasCup: boolean;
  includeScarf: boolean;
  /** Lazily created ONLY when MakeHuman cannot render this agent. */
  rig: RealisticHumanRig | null;
  crosswalk: CrosswalkDef;
  /** Parametric position across crosswalk: <0 or >1 is curb approach/exit; 0..1 is inside roadbed. */
  t: number;
  dir: 1 | -1;
  state: 'approach' | 'waiting' | 'crossing';
  speedMs: number;
  /** Normalized [0, 1) full two-step stride cycle matching MakeHuman. */
  walkPhase: number;
  lookPhase: number;
  waitDwell: number;
  currX: number;
  currZ: number;
  currY: number;
  currYaw: number;
  lookYaw: number;
}

interface SeatedSpotDef {
  x: number;
  z: number;
  rotY: number;
  yOffset: number;
  benchLen: number;
  count: number;
  addBench: boolean;
  dogBreed?: DogBreed;
}

const SEATED_SPOTS: readonly SeatedSpotDef[] = [
  // Downtown — Avenue McGill College plaza edge (visible from opening Downtown ride, verified clear of road!)
  { x: -234.0, z: 316.0, rotY: 1.02, yOffset: 0.2, benchLen: 4.8, count: 3, addBench: true, dogBreed: 'french-bulldog' },
  // McGill University — Lower Field & Roddick Gates lawn stone wall (shifted +40, -32)
  { x: -572.0, z: 80.0, rotY: 0.65, yOffset: 0.12, benchLen: 5.4, count: 4, addBench: true, dogBreed: 'golden-retriever' },
  { x: -622.0, z: 36.0, rotY: -0.4, yOffset: 0.12, benchLen: 4.4, count: 3, addBench: true, dogBreed: 'corgi' },
  // Concordia University — Hall Building plaza edge (verified clear of building & REV bike lane!)
  { x: -828.0, z: 884.0, rotY: 0.9, yOffset: 0.21, benchLen: 4.8, count: 3, addBench: true },
  // Old Montreal — Place Jacques-Cartier & Rue Saint-Paul Est benches (verified clear of street edge!)
  { x: 1166.0, z: -318.0, rotY: -1.1, yOffset: 0.2, benchLen: 4.6, count: 3, addBench: true, dogBreed: 'poodle' },
  { x: 1178.0, z: -252.0, rotY: -0.8, yOffset: 0.2, benchLen: 3.6, count: 2, addBench: true, dogBreed: 'dachshund' },
  // Old Port — Promenade & La Grande Roue boardwalk waterfront benches (dry deck!)
  { x: 1416.0, z: -352.0, rotY: 1.3, yOffset: 0.14, benchLen: 4.8, count: 3, addBench: true, dogBreed: 'golden-retriever' },
  { x: 1492.0, z: -340.0, rotY: -1.4, yOffset: 1.25, benchLen: 3.6, count: 2, addBench: true, dogBreed: 'shiba-inu' },
  // Lachine Canal north emerald bank — sunny lounging & Huskies!
  { x: 730.0, z: 1676.0, rotY: 2.35, yOffset: 0.06, benchLen: 4.4, count: 3, addBench: true, dogBreed: 'siberian-husky' },
  { x: 454.0, z: 1894.0, rotY: 2.4, yOffset: 0.06, benchLen: 3.6, count: 2, addBench: true, dogBreed: 'border-collie' },
];

interface SeatedAgent {
  seed: number;
  plateauStyle: boolean;
  hasPhone: boolean;
  /** Lazily created ONLY when MakeHuman cannot render this agent. */
  rig: RealisticHumanRig | null;
  dog: ProceduralDogHandle | null;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseRotY: number;
  phase: number;
  poseVariant: number;
  hasCup: boolean;
  waveTimer: number;
}

interface ParkDogAgent {
  id: string;
  dog: ProceduralDogHandle;
  centerX: number;
  centerZ: number;
  baseY: number;
  orbitR: number;
  speed: number;
  phase: number;
  seated: boolean;
}

interface SquirrelAgent {
  id: number;
  morph: 'grey' | 'black';
  morphIdx: number;
  bagelIdx: number;
  shadowIdx: number;
  surface: SquirrelSurface;
  yOffset: number;
  copingTopY: number;
  scale: number;
  baseX: number;
  baseZ: number;
  currX: number;
  currZ: number;
  scamperRadius: number;
  scamperAngle: number;
  scamperClock: number;
  baseRotY: number;
  currentRotY: number;
  waddleBlend: number;
  phase: number;
  hasBagel: boolean;
  cooldownUntil: number;
  chatterCooldownUntil: number;
  chatterAnimTimer: number;
}

interface SquirrelInstancedAssets {
  greyBodyGeo: THREE.BufferGeometry;
  blackBodyGeo: THREE.BufferGeometry;
  greyHeadGeo: THREE.BufferGeometry;
  blackHeadGeo: THREE.BufferGeometry;
  greyTailGeo: THREE.BufferGeometry;
  blackTailGeo: THREE.BufferGeometry;
  bagelGeo: THREE.TorusGeometry;
  shadowGeo: THREE.CircleGeometry;
  greyBodyMat: THREE.MeshStandardMaterial;
  blackBodyMat: THREE.MeshStandardMaterial;
  greyHeadMat: THREE.MeshStandardMaterial;
  blackHeadMat: THREE.MeshStandardMaterial;
  greyTailMat: THREE.MeshStandardMaterial;
  blackTailMat: THREE.MeshStandardMaterial;
  bagelTex: THREE.CanvasTexture;
  bagelMat: THREE.MeshStandardMaterial;
  shadowTex: THREE.CanvasTexture;
  shadowMat: THREE.MeshBasicMaterial;
  greyBodyInst: THREE.InstancedMesh;
  blackBodyInst: THREE.InstancedMesh;
  greyHeadInst: THREE.InstancedMesh;
  blackHeadInst: THREE.InstancedMesh;
  greyTailInst: THREE.InstancedMesh;
  blackTailInst: THREE.InstancedMesh;
  bagelInst: THREE.InstancedMesh;
  shadowInst: THREE.InstancedMesh;
}

interface CrowdAgent {
  idx: number;
  seed: number;
  plateauStyle: boolean;
  /** Lazily created ONLY when MakeHuman cannot render this agent (eager for drummers). */
  rig: RealisticHumanRig | null;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseRotY: number;
  currentRotY: number;
  phase: number;
  theme: CrowdTheme;
  hasCup: boolean;
  hasDrum: boolean;
  waveTimer: number;
  lanyardSlot: number;
  hasTote: boolean;
}

const TARGET_CROSSERS = 14;

function hashCrosswalkId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Deterministic fallback walk signal when caller does not supply isWalkGreen. */
function defaultWalkGreen(nowMs: number, cw: CrosswalkDef): boolean {
  const phase = (hashCrosswalkId(cw.id) % 32) * 1000;
  const cycle = ((nowMs + phase) % 32000 + 32000) % 32000;
  return cycle < 18000;
}

export class MontrealSoulManager {
  readonly root = new THREE.Group();
  readonly muralGroup = new THREE.Group();
  readonly coneGroup = new THREE.Group();
  readonly pedGroup = new THREE.Group();
  readonly crosserGroup = new THREE.Group();
  readonly squirrelGroup = new THREE.Group();
  readonly crowdGroup = new THREE.Group();
  readonly seatedGroup = new THREE.Group();
  readonly benchGroup = new THREE.Group();
  readonly parkDogGroup = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly isLowQuality: boolean;
  private readonly humanLib: HumanModelLibrary;
  private readonly makeHumanCrowd: MakeHumanCrowd;
  private readonly proceduralDogs: ProceduralDogBridge;
  private readonly crowdSteering: YukaCrowdSteering;
  private readonly sidewalkGraph = new SidewalkGraph();
  private readonly shopPois: SidewalkPoint[];
  private readonly muralMats: THREE.MeshStandardMaterial[];
  private readonly squirrelAssets: SquirrelInstancedAssets;
  private readonly sharedCrowd: {
    lanyardGeo: THREE.TorusGeometry;
    badgeGeo: THREE.BoxGeometry;
    toteGeo: THREE.BoxGeometry;
    toteStrapGeo: THREE.TorusGeometry;
    drumBodyGeo: THREE.CylinderGeometry;
    drumHeadGeo: THREE.CylinderGeometry;
    lanyardMats: THREE.MeshStandardMaterial[];
    badgeMat: THREE.MeshStandardMaterial;
    toteMats: THREE.MeshStandardMaterial[];
    drumMat: THREE.MeshStandardMaterial;
    drumHeadMat: THREE.MeshStandardMaterial;
  };
  private readonly benchStoneMat: THREE.MeshStandardMaterial;
  private readonly benchWoodMat: THREE.MeshStandardMaterial;
  private readonly chunkMuralMeshes = new Map<string, THREE.Mesh[]>();
  private readonly conePositions: { x: number; z: number }[] = [];
  private peds: PedestrianAgent[] = [];
  private crossers: RoadCrosserAgent[] = [];
  private seated: SeatedAgent[] = [];
  private parkDogs: ParkDogAgent[] = [];
  private squirrels: SquirrelAgent[] = [];
  private crowd: CrowdAgent[] = [];
  private lastRoads: RoadSegmentIndex[] = [];
  private steeringSyncBuf: SteeringSyncEntry[] = [];
  private crossingPosBuf: Array<{ x: number; z: number }> = [];
  private pedSpawnSeq = 0;
  private crosserSeq = 0;
  private pairSeq = 1;

  // Default Gentle Montreal mode: zero orange cones visible, warm greetings, zero scolding
  private realMontreal = false;

  // Pre-allocated scratch math objects for zero-GC instanced squirrel animation
  private readonly sqBodyMat = new THREE.Matrix4();
  private readonly sqSubMat = new THREE.Matrix4();
  private readonly sqLocalMat = new THREE.Matrix4();
  private readonly sqShadowMat = new THREE.Matrix4();
  private readonly sqBagelLocalMat = new THREE.Matrix4();
  private readonly sqPos = new THREE.Vector3();
  private readonly sqScale = new THREE.Vector3();
  private readonly sqQuat = new THREE.Quaternion();
  private readonly sqShadowQuat = new THREE.Quaternion();
  private readonly sqEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly sqUpVec = new THREE.Vector3(0, 1, 0);
  private readonly sqNormVec = new THREE.Vector3(0, 1, 0);

  private lastBubbleAt = 0;
  private nextFriendlyGreetingAt = 0;
  private bubbleSeq = 0;
  private lastSquirrelChitterAt = 0;
  private readonly tmpHandPos = new THREE.Vector3();
  private readonly tmpCollarPos = new THREE.Vector3();
  private readonly tmpRigVec = new THREE.Vector3();
  private readonly pairLeaderMap = new Map<number, PedestrianAgent>();
  private readonly pairSteeringSet = new Set<string>();

  constructor(terrain: TerrainSampler, opts?: MontrealSoulOptions) {
    this.terrain = terrain;
    this.isLowQuality = Boolean(opts?.isLowQuality);

    // Precompute constant bagel local transform in squirrel body space
    this.sqBagelLocalMat.compose(
      new THREE.Vector3(0, 0.198, 0.192),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0.08, 0.06, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    );

    this.muralMats = [0, 1, 2, 3].map(
      (i) =>
        new THREE.MeshStandardMaterial({
          map: createMuralTexture(i),
          roughness: 0.78,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
    );

    this.humanLib = new HumanModelLibrary({ isLowQuality: this.isLowQuality });
    this.makeHumanCrowd = new MakeHumanCrowd({ maxPeople: 180 });
    this.proceduralDogs = new ProceduralDogBridge({ isLowQuality: this.isLowQuality });
    this.crowdSteering = new YukaCrowdSteering();
    this.shopPois = HERO_MONTREAL_SHOPS.map((s) => ({ x: s.x, z: s.z }));
    this.benchStoneMat = new THREE.MeshStandardMaterial({ color: 0xc9c2b5, roughness: 0.86 });
    this.benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7a5638, roughness: 0.78 });

    // 8-Draw-Call Instanced Chonky Montreal Squirrels (46 squirrels collapsed from 622 DCs -> 8 DCs!)
    const greyParts = buildSquirrelSubAssemblies('grey');
    const blackParts = buildSquirrelSubAssemblies('black');
    const bagelGeo = new THREE.TorusGeometry(0.092, 0.036, 10, 18);
    const shadowGeo = new THREE.CircleGeometry(0.32, 16);
    shadowGeo.rotateX(-Math.PI / 2);

    const greyBodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.02,
    });
    const blackBodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.08,
    });
    const greyHeadMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    const blackHeadMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.1,
    });
    const greyTailMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
    });
    const blackTailMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.06,
    });

    const bagelTex = createBagelTexture();
    const bagelMat = new THREE.MeshStandardMaterial({
      map: bagelTex,
      roughness: 0.45,
      metalness: 0.04,
      emissive: 0x241404,
      emissiveIntensity: 0.05,
    });

    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const greyCount = SQUIRREL_SPOTS.filter((s) => s.morph === 'grey').length;
    const blackCount = SQUIRREL_SPOTS.length - greyCount;
    const bagelCount = SQUIRREL_SPOTS.filter((s) => s.hasBagel).length;
    const totalSquirrels = SQUIRREL_SPOTS.length;

    const greyBodyInst = new THREE.InstancedMesh(greyParts.bodyGeo, greyBodyMat, greyCount);
    const blackBodyInst = new THREE.InstancedMesh(blackParts.bodyGeo, blackBodyMat, blackCount);
    const greyHeadInst = new THREE.InstancedMesh(greyParts.headGeo, greyHeadMat, greyCount);
    const blackHeadInst = new THREE.InstancedMesh(blackParts.headGeo, blackHeadMat, blackCount);
    const greyTailInst = new THREE.InstancedMesh(greyParts.tailGeo, greyTailMat, greyCount);
    const blackTailInst = new THREE.InstancedMesh(blackParts.tailGeo, blackTailMat, blackCount);
    const bagelInst = new THREE.InstancedMesh(bagelGeo, bagelMat, bagelCount);
    const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, totalSquirrels);

    greyBodyInst.castShadow = !this.isLowQuality;
    blackBodyInst.castShadow = !this.isLowQuality;
    greyHeadInst.castShadow = false;
    blackHeadInst.castShadow = false;
    greyTailInst.castShadow = false;
    blackTailInst.castShadow = false;
    bagelInst.castShadow = false;
    shadowInst.castShadow = false;
    shadowInst.receiveShadow = false;

    // Instances span the full city; disable origin-centered base-geometry frustum culling
    greyBodyInst.frustumCulled = false;
    blackBodyInst.frustumCulled = false;
    greyHeadInst.frustumCulled = false;
    blackHeadInst.frustumCulled = false;
    greyTailInst.frustumCulled = false;
    blackTailInst.frustumCulled = false;
    bagelInst.frustumCulled = false;
    shadowInst.frustumCulled = false;

    this.squirrelAssets = {
      greyBodyGeo: greyParts.bodyGeo,
      blackBodyGeo: blackParts.bodyGeo,
      greyHeadGeo: greyParts.headGeo,
      blackHeadGeo: blackParts.headGeo,
      greyTailGeo: greyParts.tailGeo,
      blackTailGeo: blackParts.tailGeo,
      bagelGeo,
      shadowGeo,
      greyBodyMat,
      blackBodyMat,
      greyHeadMat,
      blackHeadMat,
      greyTailMat,
      blackTailMat,
      bagelTex,
      bagelMat,
      shadowTex,
      shadowMat,
      greyBodyInst,
      blackBodyInst,
      greyHeadInst,
      blackHeadInst,
      greyTailInst,
      blackTailInst,
      bagelInst,
      shadowInst,
    };

    // Vibrant crowd accessories (nightlife eveningwear, conference lanyards/totes, Tam-Tams drums)
    const lanyardGeo = new THREE.TorusGeometry(0.155, 0.014, 6, 14);
    lanyardGeo.rotateX(Math.PI * 0.44);
    const lanyardColors = [0x0ea5e9, 0xf97316, 0x10b981, 0xec4899];
    const toteColors = [0xf5ebd6, 0x1e3a5f, 0x14532d, 0x9f1239];
    this.sharedCrowd = {
      lanyardGeo,
      badgeGeo: new THREE.BoxGeometry(0.11, 0.145, 0.018),
      toteGeo: new THREE.BoxGeometry(0.11, 0.32, 0.28),
      toteStrapGeo: new THREE.TorusGeometry(0.085, 0.012, 5, 10, Math.PI),
      drumBodyGeo: new THREE.CylinderGeometry(0.14, 0.095, 0.36, 10),
      drumHeadGeo: new THREE.CylinderGeometry(0.142, 0.142, 0.025, 10),
      lanyardMats: lanyardColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 })),
      badgeMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
      toteMats: toteColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })),
      drumMat: new THREE.MeshStandardMaterial({ color: 0x8a4f24, roughness: 0.82 }),
      drumHeadMat: new THREE.MeshStandardMaterial({ color: 0xeed9b7, roughness: 0.78 }),
    };

    // Default Gentle Montreal: zero orange construction cones visible until toggled ON
    this.coneGroup.visible = false;
    // Hide random wall murals visually per user request while keeping HERO_MURALS API intact
    this.muralGroup.visible = false;

    this.root.add(
      this.muralGroup,
      this.coneGroup,
      this.pedGroup,
      this.crosserGroup,
      this.squirrelGroup,
      this.crowdGroup,
      this.benchGroup,
      this.seatedGroup,
      this.parkDogGroup,
      this.makeHumanCrowd.root,
    );
    this.buildSignatureLandmarkMurals();
    this.buildOrangeConeClusters();
    this.buildChonkySquirrels();
    this.buildCrowdClusters();
    this.buildSeatedLoungers();
    this.buildParkDogs();
  }

  /**
   * Toggle between Gentle Montreal (default: warm greetings, zero cones) and
   * "Experience Real Montreal" (orange cone armies, spicy Québécois scolding & banter).
   * Zero-remount live visibility toggle.
   */
  setRealMontreal(enabled: boolean): void {
    this.realMontreal = enabled;
    this.coneGroup.visible = enabled;
  }

  isRealMontreal(): boolean {
    return this.realMontreal;
  }

  /**
   * Check whether the rider is currently close to any of the 46 chonky Montreal squirrels.
   */
  isNearSquirrel(riderX: number, riderZ: number, radiusM = 22): boolean {
    for (let i = 0; i < this.squirrels.length; i++) {
      const s = this.squirrels[i];
      if (Math.hypot(s.currX - riderX, s.currZ - riderZ) < radiusM) {
        return true;
      }
    }
    return false;
  }

  /**
   * Find the nearest Montreal squirrel within `maxDistM` meters of `(x, z)`.
   */
  findNearestSquirrel(x: number, z: number, maxDistM = 22): NearestSquirrelMatch | null {
    let best: SquirrelAgent | null = null;
    let bestDist = maxDistM;
    for (let i = 0; i < this.squirrels.length; i++) {
      const s = this.squirrels[i];
      const d = Math.hypot(s.currX - x, s.currZ - z);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    if (!best) return null;
    return {
      id: best.id,
      x: best.currX,
      z: best.currZ,
      distM: bestDist,
      hasBagel: best.hasBagel,
    };
  }

  /**
   * Call-and-response squirrel chitter when the rider rings their BIXI bell within 22m.
   * Boosts the nearest squirrel's rapid tail-flick & head-bob animation and returns its stereo cue.
   */
  triggerBellSquirrelChitter(
    now: number,
    x: number,
    z: number,
    headingRad: number,
  ): SquirrelChitterCue | null {
    let best: SquirrelAgent | null = null;
    let bestDist = SQUIRREL_BELL_CHITTER_RADIUS_M;
    for (let i = 0; i < this.squirrels.length; i++) {
      const s = this.squirrels[i];
      if (now <= s.chatterCooldownUntil) continue;
      const d = Math.hypot(s.currX - x, s.currZ - z);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    if (!best) return null;

    best.chatterCooldownUntil = now + 15_000;
    best.chatterAnimTimer = 0.65;
    this.lastSquirrelChitterAt = now;
    return {
      id: best.id,
      x: best.currX,
      z: best.currZ,
      distM: bestDist,
      pan: computeStereoPan(x, z, headingRad, best.currX, best.currZ, 0.7),
      hasBagel: best.hasBagel,
      excited: true,
    };
  }

  /**
   * Place 10 ray-verified unoccluded hero Montreal murals across Boulevard Saint-Laurent (5 murals
   * from 21m to 112m ahead), Downtown Avenue McGill College, Old Montreal & Plateau, merged by
   * texture into 4 draw calls total.
   */
  private buildSignatureLandmarkMurals(): void {
    const byMat: THREE.BufferGeometry[][] = [[], [], [], []];
    for (let i = 0; i < HERO_MURALS.length; i++) {
      const hm = HERO_MURALS[i];
      const y = this.terrain.getHeight(hm.x, hm.z);
      const plane = new THREE.PlaneGeometry(hm.w, hm.h);
      plane.rotateY(hm.rotY);
      plane.translate(hm.x, y + hm.h * 0.5 + hm.baseOffsetY, hm.z);
      byMat[hm.matIdx % this.muralMats.length].push(plane);
    }

    for (let matIdx = 0; matIdx < byMat.length; matIdx++) {
      const parts = byMat[matIdx];
      if (parts.length === 0) continue;
      const merged = mergeTexturedGeometries(parts);
      const mesh = new THREE.Mesh(merged, this.muralMats[matIdx]);
      this.muralGroup.add(mesh);
    }
  }

  /**
   * Mount crisp vibrant Montreal murals onto prominent street-facing brick walls in a chunk.
   */
  addChunkMurals(chunkKey: string, walls: MuralWallCandidate[]): void {
    if (this.chunkMuralMeshes.has(chunkKey) || walls.length === 0) return;
    const added: THREE.Mesh[] = [];
    // Pick up to 4 well-spaced prominent walls per 600m chunk
    const picked = walls.slice(0, 4);

    picked.forEach((w, idx) => {
      const muralW = Math.min(w.width * 0.84, 18);
      const muralH = Math.min(w.height - 3.0, Math.min(w.height * 0.72, 16));
      if (muralW < 6 || muralH < 5.5) return;

      const hash = Math.abs(Math.floor(w.x * 0.37 + w.z * 0.61 + idx)) % this.muralMats.length;
      const geo = new THREE.PlaneGeometry(muralW, muralH);
      const mesh = new THREE.Mesh(geo, this.muralMats[hash]);

      // Offset slightly outward from wall normal so zero z-fighting
      mesh.position.set(w.x + w.nx * 0.16, w.y + muralH * 0.5 + 2.2, w.z + w.nz * 0.16);
      mesh.rotation.y = Math.atan2(w.nx, w.nz);
      this.muralGroup.add(mesh);
      added.push(mesh);
    });

    this.chunkMuralMeshes.set(chunkKey, added);
  }

  removeChunkMurals(chunkKey: string): void {
    const meshes = this.chunkMuralMeshes.get(chunkKey);
    if (!meshes) return;
    for (const m of meshes) {
      this.muralGroup.remove(m);
      m.geometry.dispose();
    }
    this.chunkMuralMeshes.delete(chunkKey);
  }

  /**
   * Place iconic bright orange Montreal traffic cones at realistic street corners!
   */
  private buildOrangeConeClusters(): void {
    const clusters = [
      // Right ahead along Downtown McGill College & Sainte-Catherine spawn!
      { x: -222, z: 336, count: 4 },
      { x: -162, z: 238, count: 4 },
      // Boulevard Saint-Laurent MURAL corridor
      { x: -258, z: -926, count: 4 },
      { x: -340, z: -978, count: 3 },
      // Old Montreal Rue Notre-Dame
      { x: 716, z: 332, count: 3 },
      // Plateau Avenue du Mont-Royal
      { x: -822, z: -2558, count: 4 },
      // Downtown Peel corner
      { x: -305, z: 390, count: 3 },
    ];

    const totalCones = clusters.reduce((s, c) => s + c.count, 0);
    const baseGeo = new THREE.BoxGeometry(0.46, 0.08, 0.46);
    baseGeo.translate(0, 0.04, 0);
    const coneGeo = new THREE.ConeGeometry(0.17, 0.78, 10);
    coneGeo.translate(0, 0.45, 0);
    const stripeGeo = new THREE.CylinderGeometry(0.085, 0.12, 0.16, 10);
    stripeGeo.translate(0, 0.54, 0);

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.4 });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      emissive: 0x333333,
    });

    const bases = new THREE.InstancedMesh(baseGeo, baseMat, totalCones);
    const cones = new THREE.InstancedMesh(coneGeo, orangeMat, totalCones);
    const stripes = new THREE.InstancedMesh(stripeGeo, whiteMat, totalCones);
    cones.castShadow = true;
    bases.frustumCulled = false;
    cones.frustumCulled = false;
    stripes.frustumCulled = false;

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const cl of clusters) {
      this.conePositions.push({ x: cl.x, z: cl.z });
      for (let i = 0; i < cl.count; i++) {
        const cx = cl.x + (i - 1) * 1.45;
        const cz = cl.z + (i % 2) * 0.9;
        const cy = this.terrain.getHeight(cx, cz) + 0.08;
        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(0, i * 0.6, 0);
        dummy.updateMatrix();
        bases.setMatrixAt(idx, dummy.matrix);
        cones.setMatrixAt(idx, dummy.matrix);
        stripes.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    bases.instanceMatrix.needsUpdate = true;
    cones.instanceMatrix.needsUpdate = true;
    stripes.instanceMatrix.needsUpdate = true;
    this.coneGroup.add(bases, cones, stripes);
  }

  /**
   * Populate 46 verified zero-collision chonky Montreal squirrels (Eastern Grey & Montreal Black morphs)
   * across all 6 districts into 8 InstancedMesh draw calls total (body/head/tail × 2 morphs + bagels + shadows).
   */
  private buildChonkySquirrels(): void {
    const a = this.squirrelAssets;
    this.squirrelGroup.add(
      a.greyBodyInst,
      a.blackBodyInst,
      a.greyHeadInst,
      a.blackHeadInst,
      a.greyTailInst,
      a.blackTailInst,
      a.bagelInst,
      a.shadowInst,
    );

    let greyIdx = 0;
    let blackIdx = 0;
    let bagelIdx = 0;

    SQUIRREL_SPOTS.forEach((spot, idx) => {
      const morphIdx = spot.morph === 'grey' ? greyIdx++ : blackIdx++;
      const assignedBagelIdx = spot.hasBagel ? bagelIdx++ : -1;
      const baseRotY = ((idx * 1.618) % 1) * Math.PI * 2;
      const copingTopY =
        spot.surface === 'coping'
          ? sampleLachineCanalCopingY(spot.x, spot.z, this.terrain)
          : 0;
      const phase = idx * 1.17;

      const agent: SquirrelAgent = {
        id: idx,
        morph: spot.morph,
        morphIdx,
        bagelIdx: assignedBagelIdx,
        shadowIdx: idx,
        surface: spot.surface,
        yOffset: spot.yOffset,
        copingTopY,
        scale: spot.scale,
        baseX: spot.x,
        baseZ: spot.z,
        currX: spot.x,
        currZ: spot.z,
        scamperRadius: spot.scamperRadius,
        scamperAngle: (idx * 2.39996) % (Math.PI * 2),
        scamperClock: phase,
        baseRotY,
        currentRotY: baseRotY,
        waddleBlend: 1,
        phase,
        hasBagel: spot.hasBagel,
        cooldownUntil: 0,
        chatterCooldownUntil: 0,
        chatterAnimTimer: 0,
      };
      this.squirrels.push(agent);

      // Write initial resting pose so every squirrel is grounded from frame 0 even beyond 135m cull radius
      const groundY =
        agent.surface === 'coping'
          ? agent.copingTopY
          : this.terrain.getHeight(agent.baseX, agent.baseZ) + agent.yOffset;
      this.writeSquirrelInstanceMatrices(agent, agent.baseX, groundY, agent.baseZ, 0, 0, 0, 0.04, 0, 0, 0);
    });

    a.greyBodyInst.instanceMatrix.needsUpdate = true;
    a.blackBodyInst.instanceMatrix.needsUpdate = true;
    a.greyHeadInst.instanceMatrix.needsUpdate = true;
    a.blackHeadInst.instanceMatrix.needsUpdate = true;
    a.greyTailInst.instanceMatrix.needsUpdate = true;
    a.blackTailInst.instanceMatrix.needsUpdate = true;
    a.bagelInst.instanceMatrix.needsUpdate = true;
    a.shadowInst.instanceMatrix.needsUpdate = true;
  }

  private writeSquirrelInstanceMatrices(
    s: SquirrelAgent,
    currX: number,
    groundY: number,
    currZ: number,
    hop: number,
    bodyPitchX: number,
    bodyRollZ: number,
    headPitchX: number,
    headRollZ: number,
    tailPitchX: number,
    tailRollZ: number,
  ): void {
    const a = this.squirrelAssets;

    // 1. World body matrix (ground pivot + hop + yaw/pitch/roll + uniform scale)
    this.sqEuler.set(bodyPitchX, s.currentRotY, bodyRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(currX, groundY + hop, currZ);
    this.sqScale.setScalar(s.scale);
    this.sqBodyMat.compose(this.sqPos, this.sqQuat, this.sqScale);

    const bodyInst = s.morph === 'grey' ? a.greyBodyInst : a.blackBodyInst;
    const headInst = s.morph === 'grey' ? a.greyHeadInst : a.blackHeadInst;
    const tailInst = s.morph === 'grey' ? a.greyTailInst : a.blackTailInst;
    bodyInst.setMatrixAt(s.morphIdx, this.sqBodyMat);

    // 2. Head matrix = bodyMat * localHeadMat (neck pivot (0, 0.296, 0.095))
    this.sqEuler.set(headPitchX, 0, headRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(0, 0.296, 0.095);
    this.sqScale.set(1, 1, 1);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqSubMat.multiplyMatrices(this.sqBodyMat, this.sqLocalMat);
    headInst.setMatrixAt(s.morphIdx, this.sqSubMat);

    // 3. Tail matrix = bodyMat * localTailMat (tail root pivot (0, 0.132, -0.148))
    this.sqEuler.set(tailPitchX, 0, tailRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(0, 0.132, -0.148);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqSubMat.multiplyMatrices(this.sqBodyMat, this.sqLocalMat);
    tailInst.setMatrixAt(s.morphIdx, this.sqSubMat);

    // 4. Optional St-Viateur toasted sesame bagel clutched in paws
    if (s.bagelIdx >= 0) {
      this.sqSubMat.multiplyMatrices(this.sqBodyMat, this.sqBagelLocalMat);
      a.bagelInst.setMatrixAt(s.bagelIdx, this.sqSubMat);
    }

    // 5. Terrain-glued soft radial contact shadow disc (slope-aligned on hills, horizontal on stone coping)
    if (s.surface === 'coping') {
      this.sqShadowQuat.identity();
    } else {
      const n = this.terrain.getSurfaceNormal(currX, currZ);
      this.sqNormVec.set(n.nx, n.ny, n.nz);
      this.sqShadowQuat.setFromUnitVectors(this.sqUpVec, this.sqNormVec);
    }
    const shScale = s.scale * Math.max(0.55, 1.0 - hop * 0.45);
    this.sqPos.set(currX, groundY + 0.012, currZ);
    this.sqScale.set(shScale, 1, shScale);
    this.sqShadowMat.compose(this.sqPos, this.sqShadowQuat, this.sqScale);
    a.shadowInst.setMatrixAt(s.shadowIdx, this.sqShadowMat);
  }

  private sampleDeckY(x: number, z: number, yOffset: number): number {
    const rawGroundY = this.terrain.getHeight(x, z);
    const baseY = isOnOldPortQuayDeck(x, z) ? Math.max(rawGroundY, OLD_PORT_QUAY_Y) : rawGroundY;
    return baseY + yOffset;
  }

  private ensurePedRig(p: PedestrianAgent): RealisticHumanRig {
    if (p.rig) return p.rig;
    const rig = this.humanLib.createHuman({
      seed: p.seed,
      forceAthleisure: p.isJogging,
      includeScarf: p.includeScarf,
      includeCrossbodyBag: p.includeCrossbodyBag,
      hasCup: p.hasCup,
      allowCap: true,
      plateauStyle: p.plateauStyle,
    });
    this.pedGroup.add(rig.group);
    p.rig = rig;
    return rig;
  }

  private ensureCrosserRig(c: RoadCrosserAgent): RealisticHumanRig {
    if (c.rig) return c.rig;
    const rig = this.humanLib.createHuman({
      seed: c.seed,
      includeScarf: c.includeScarf,
      hasCup: c.hasCup,
      allowCap: true,
      plateauStyle: c.plateauStyle,
    });
    this.crosserGroup.add(rig.group);
    c.rig = rig;
    return rig;
  }

  private ensureCrowdRig(c: CrowdAgent): RealisticHumanRig {
    if (c.rig) return c.rig;
    const sc = this.sharedCrowd;
    const rig = this.humanLib.createHuman({
      seed: c.seed,
      includeScarf: c.theme !== 'conference',
      includeCrossbodyBag: c.theme === 'canal' && c.idx % 2 === 0,
      hasCup: c.hasCup,
      allowCap: c.theme !== 'nightlife',
      isEvening: c.theme === 'festival' || c.theme === 'nightlife',
      plateauStyle: c.plateauStyle,
    });
    rig.group.position.set(c.baseX, c.baseY, c.baseZ);
    rig.group.rotation.y = c.currentRotY;

    if (c.theme === 'conference') {
      const lanyardMat = sc.lanyardMats[c.lanyardSlot % sc.lanyardMats.length];
      const lanyard = new THREE.Mesh(sc.lanyardGeo, lanyardMat);
      lanyard.position.set(0, 0.56, 0.045);
      const badge = new THREE.Mesh(sc.badgeGeo, sc.badgeMat);
      badge.position.set(0, 0.36, 0.168);
      rig.upperBody.add(lanyard, badge);

      if (c.hasTote) {
        const toteMat = sc.toteMats[c.lanyardSlot % sc.toteMats.length];
        const tote = new THREE.Mesh(sc.toteGeo, toteMat);
        tote.position.set(-0.04, -0.32, 0.02);
        const strap = new THREE.Mesh(sc.toteStrapGeo, toteMat);
        strap.position.set(-0.04, -0.16, 0.02);
        strap.rotation.y = Math.PI / 2;
        rig.leftElbow.add(tote, strap);
      }
    }

    if (c.hasDrum) {
      const drumBody = new THREE.Mesh(sc.drumBodyGeo, sc.drumMat);
      drumBody.position.set(0, 0.84, 0.34);
      drumBody.rotation.x = 0.22;
      const drumHead = new THREE.Mesh(sc.drumHeadGeo, sc.drumHeadMat);
      drumHead.position.set(0, 1.02, 0.38);
      drumHead.rotation.x = 0.22;
      rig.group.add(drumBody, drumHead);
    }

    this.crowdGroup.add(rig.group);
    c.rig = rig;
    return rig;
  }

  private ensureSeatedRig(s: SeatedAgent): RealisticHumanRig {
    if (s.rig) return s.rig;
    const rig = this.humanLib.createHuman({
      seed: s.seed,
      hasPhone: s.hasPhone,
      hasCup: s.hasCup,
      allowCap: true,
      plateauStyle: s.plateauStyle,
    });
    this.humanLib.applySeatedPose(rig, s.poseVariant);
    rig.group.position.set(s.baseX, s.baseY, s.baseZ);
    rig.group.rotation.y = s.baseRotY;
    this.seatedGroup.add(rig.group);
    s.rig = rig;
    return rig;
  }

  /**
   * Populate vibrant mingling & swaying Montreal crowd clusters across Quartier des Spectacles,
   * Saint-Laurent, Rue Crescent, Palais des congrès, Mila/Startupfest, Lachine Canal, and Tam-Tams.
   * Fallback primitive rigs are created lazily ONLY when MakeHuman cannot render them (except drummers).
   */
  private buildCrowdClusters(): void {
    let personIdx = 0;

    for (const cluster of CROWD_CLUSTERS) {
      for (let i = 0; i < cluster.count; i++) {
        const angle = (i / cluster.count) * Math.PI * 2 + (personIdx % 3) * 0.22;
        const dist = cluster.radius * (0.42 + ((i * 37 + personIdx * 13) % 10) * 0.058);
        const px = cluster.x + Math.cos(angle) * dist;
        const pz = cluster.z + Math.sin(angle) * dist;
        const rawGroundY = this.terrain.getHeight(px, pz);
        if (isInOldPortWater(px, pz, rawGroundY)) continue;
        const onIsland = Math.hypot(px - 1482.3, pz - -355.6) < 36;
        const baseY = onIsland
          ? Math.max(2.0, rawGroundY)
          : isOnOldPortQuayDeck(px, pz)
            ? Math.max(rawGroundY, OLD_PORT_QUAY_Y)
            : rawGroundY;
        const py = baseY + cluster.yOffset;
        const baseRotY = Math.atan2(cluster.x - px, cluster.z - pz) + (i % 2 === 0 ? 1 : -1) * 0.25;

        const hasDrum = cluster.theme === 'tamtams' && i < 2;
        const hasCup =
          !hasDrum &&
          (cluster.theme === 'canal' ||
            (cluster.theme === 'conference' && i % 2 === 1) ||
            (cluster.theme === 'nightlife' && i % 2 === 0));

        const seed = personIdx * 7 + 17;
        const plateauStyle = cluster.z < -1700;
        const agent: CrowdAgent = {
          idx: i,
          seed,
          plateauStyle,
          rig: null,
          baseX: px,
          baseY: py,
          baseZ: pz,
          baseRotY,
          currentRotY: baseRotY,
          phase: personIdx * 0.93,
          theme: cluster.theme,
          hasCup,
          hasDrum,
          waveTimer: 0,
          lanyardSlot: personIdx,
          hasTote: cluster.theme === 'conference' && i % 2 === 0,
        };
        if (hasDrum) {
          this.ensureCrowdRig(agent);
        }
        this.crowd.push(agent);
        personIdx++;
      }
    }
  }

  /**
   * Build seated lounging Montrealers on low dressed-limestone benches & ledges.
   * Fallback primitive rigs are created lazily ONLY when MakeHuman cannot render them.
   */
  private buildSeatedLoungers(): void {
    let seq = 0;
    const benchGeoCache = new Map<string, THREE.BoxGeometry>();
    const getBox = (w: number, h: number, d: number) => {
      const k = `${w}_${h}_${d}`;
      let g = benchGeoCache.get(k);
      if (!g) {
        g = new THREE.BoxGeometry(w, h, d);
        benchGeoCache.set(k, g);
      }
      return g;
    };

    for (const spot of SEATED_SPOTS) {
      const rawY = this.terrain.getHeight(spot.x, spot.z);
      if (isInOldPortWater(spot.x, spot.z, rawY)) continue;
      const onIsland = Math.hypot(spot.x - 1482.3, spot.z - -355.6) < 36;
      const baseY =
        (onIsland
          ? Math.max(2.0, rawY)
          : isOnOldPortQuayDeck(spot.x, spot.z)
            ? Math.max(rawY, OLD_PORT_QUAY_Y)
            : rawY) + spot.yOffset;

      if (spot.addBench) {
        const bGrp = new THREE.Group();
        bGrp.position.set(spot.x, baseY, spot.z);
        bGrp.rotation.y = spot.rotY;
        const base = new THREE.Mesh(getBox(spot.benchLen, 0.44, 0.62), this.benchStoneMat);
        base.position.set(0, 0.22, -0.04);
        base.castShadow = !this.isLowQuality;
        base.receiveShadow = true;
        const top = new THREE.Mesh(getBox(spot.benchLen + 0.16, 0.08, 0.72), this.benchWoodMat);
        top.position.set(0, 0.45, -0.02);
        top.castShadow = !this.isLowQuality;
        bGrp.add(base, top);
        this.benchGroup.add(bGrp);
      }

      const cosR = Math.cos(spot.rotY);
      const sinR = Math.sin(spot.rotY);
      const span = Math.max(1.2, spot.benchLen - 1.1);

      for (let i = 0; i < spot.count; i++) {
        const localX = spot.count === 1 ? 0 : -span * 0.5 + (i / (spot.count - 1)) * span;
        const px = spot.x + localX * cosR;
        const pz = spot.z - localX * sinR;
        const poseVariant = (seq + i) % 3;
        const hasCup = poseVariant === 2 && i % 2 === 0;
        const seed = seq * 19 + 101;
        const plateauStyle = spot.z < -1700;
        const hasPhone = poseVariant === 0;
        const rotY = spot.rotY + ((i % 2 === 0 ? 1 : -1) * 0.12);

        let dog: ProceduralDogHandle | null = null;
        if (spot.dogBreed && i === 0) {
          dog = this.proceduralDogs.createDogMesh(spot.dogBreed, seq);
          const dx = 0.68;
          const dz = 0.48;
          const dCos = Math.cos(rotY);
          const dSin = Math.sin(rotY);
          dog.group.position.set(px + dx * dCos + dz * dSin, baseY, pz - dx * dSin + dz * dCos);
          dog.group.rotation.y = rotY + 0.25;
          this.proceduralDogs.animate(dog, 0, 0, true);
          this.seatedGroup.add(dog.group);
        }

        this.seated.push({
          seed,
          plateauStyle,
          hasPhone,
          rig: null,
          dog,
          baseX: px,
          baseY,
          baseZ: pz,
          baseRotY: rotY,
          phase: seq * 1.17,
          poseVariant,
          hasCup,
          waveTimer: 0,
        });
        seq++;
      }
    }
  }

  /**
   * Populate lively playful dogs of varied breeds around McGill, Old Port, Place Jacques-Cartier
   * & Lachine Canal parks (zero water entry!).
   */
  private buildParkDogs(): void {
    const spots: Array<{ x: number; z: number; breed: DogBreed; yOff: number; orbitR: number; seated: boolean }> = [
      // McGill Lower Field dogs shifted (+40, -32) to match moved Roddick Gates
      { x: -596, z: 64, breed: 'golden-retriever', yOff: 0.12, orbitR: 1.5, seated: false },
      { x: -604, z: 60, breed: 'corgi', yOff: 0.12, orbitR: 1.1, seated: false },
      { x: 1158, z: -308, breed: 'french-bulldog', yOff: Y_OFF_SIDEWALK, orbitR: 0, seated: true },
      { x: 1419, z: -360, breed: 'poodle', yOff: 0.14, orbitR: 1.2, seated: false },
      { x: 1484, z: -338, breed: 'shiba-inu', yOff: 1.25, orbitR: 0, seated: true },
      { x: 1270, z: 26, breed: 'border-collie', yOff: 0.14, orbitR: 1.6, seated: false },
      { x: 724, z: 1682, breed: 'siberian-husky', yOff: 0.06, orbitR: 1.4, seated: false },
      { x: -1432, z: -1106, breed: 'dachshund', yOff: 0.09, orbitR: 1.0, seated: false },
    ];
    spots.forEach((s, idx) => {
      const rawY = this.terrain.getHeight(s.x, s.z);
      if (isInOldPortWater(s.x, s.z, rawY)) return;
      const onIsland = Math.hypot(s.x - 1482.3, s.z - -355.6) < 36;
      const baseY =
        (onIsland
          ? Math.max(2.0, rawY)
          : isOnOldPortQuayDeck(s.x, s.z)
            ? Math.max(rawY, OLD_PORT_QUAY_Y)
            : rawY) + s.yOff;
      const dog = this.proceduralDogs.createDogMesh(s.breed, idx + 3);
      dog.group.position.set(s.x, baseY, s.z);
      this.parkDogGroup.add(dog.group);
      this.parkDogs.push({
        id: `pdog-${idx}`,
        dog,
        centerX: s.x,
        centerZ: s.z,
        baseY,
        orbitR: s.orbitR,
        speed: 0.55 + (idx % 3) * 0.2,
        phase: idx * 1.1,
        seated: s.seated,
      });
    });
  }

  /**
   * Expose live pedestrian gait & locomotion metrics for QA verification.
   */
  getPedestrianStats(): PedestrianStats {
    const count = this.peds.length;
    if (count === 0) {
      return {
        count: 0,
        meanSpeed: 0,
        meanCyclesPerMetre: 0,
        maxFootSlip: 0,
        meanDistanceTravelled: 0,
      };
    }
    let speedSum = 0;
    let cpmSum = 0;
    let cpmCount = 0;
    let maxSlip = 0;
    let distSum = 0;

    for (let i = 0; i < count; i++) {
      const p = this.peds[i];
      speedSum += p.actualSpeedMs;
      distSum += p.distTravelled;
      if (p.lastMoveDist > 1e-4 && p.lastCyclesPerMetre > 0) {
        cpmSum += p.lastCyclesPerMetre;
        cpmCount++;
      }
      if (p.lastFootSlip > maxSlip) maxSlip = p.lastFootSlip;
    }

    return {
      count,
      meanSpeed: speedSum / count,
      meanCyclesPerMetre: cpmCount > 0 ? cpmSum / cpmCount : 0,
      maxFootSlip: maxSlip,
      meanDistanceTravelled: distSum / count,
    };
  }

  private removePedestrianAt(index: number): void {
    const p = this.peds[index];
    if (p.rig) {
      this.pedGroup.remove(p.rig.group);
      p.rig = null;
    }
    if (p.dog) {
      this.pedGroup.remove(p.dog.group);
      p.dog = null;
    }
    if (p.leashMesh) {
      this.pedGroup.remove(p.leashMesh);
      p.leashMesh = null;
    }
    if (p.pairId === null) {
      this.crowdSteering.removeAgent(p.steeringId);
    }
    this.peds.splice(index, 1);
  }

  private planNewPedestrianRoute(p: PedestrianAgent, startNodeId: number, avoidEdgeId?: number): void {
    const route = this.sidewalkGraph.planRouteFromNode(startNodeId, {
      minDistM: 150,
      maxDistM: 400,
      pois: this.shopPois,
      avoidEdgeId,
    });
    if (route.length > 0) {
      p.route = route;
      p.routeIdx = 0;
    } else {
      p.route = [];
      p.routeIdx = 0;
    }
  }

  /**
   * Populate lively realistic Montreal pedestrians (~22% energetic joggers, ~30% walking
   * diverse dog breeds on leashes!) routed across the real connected sidewalk graph.
   * Fallback primitive rigs are created lazily ONLY when MakeHuman cannot render an agent.
   */
  syncPedestrians(roads: RoadSegmentIndex[], riderX: number, riderZ: number): void {
    const TARGET = 40;
    this.lastRoads = roads;
    if (roads.length === 0) return;

    this.sidewalkGraph.rebuildIfNeeded(roads, (x, z) =>
      isInOldPortWater(x, z, this.terrain.getHeight(x, z)),
    );

    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      if (Math.hypot(p.currX - riderX, p.currZ - riderZ) > 190) {
        this.removePedestrianAt(i);
      }
    }

    const nearbyEdges = this.sidewalkGraph.edges.filter((e) => {
      const mx = (e.seg.x1 + e.seg.x2) * 0.5;
      const mz = (e.seg.z1 + e.seg.z2) * 0.5;
      const d = Math.hypot(mx - riderX, mz - riderZ);
      return d >= 8 && d <= 145 && e.length > 12;
    });
    if (nearbyEdges.length === 0) return;

    const isPointOnRoadOrMedian = (px: number, pz: number): boolean => {
      const edges = this.sidewalkGraph.edges;
      const near: { nx: number; nz: number; ux: number; uz: number }[] = [];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const dx = e.seg.x2 - e.seg.x1;
        const dz = e.seg.z2 - e.seg.z1;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-6) continue;
        const t = ((px - e.seg.x1) * dx + (pz - e.seg.z1) * dz) / lenSq;
        if (t < 0 || t > 1) continue;
        const cx = e.seg.x1 + dx * t;
        const cz = e.seg.z1 + dz * t;
        const vx = cx - px;
        const vz = cz - pz;
        const dist = Math.hypot(vx, vz);
        if (dist < e.halfW + 0.55) return true;
        if (dist - e.halfW <= 12.0) {
          near.push({ nx: vx / dist, nz: vz / dist, ux: e.dirX, uz: e.dirZ });
        }
      }
      for (let i = 0; i < near.length; i++) {
        for (let j = i + 1; j < near.length; j++) {
          const a = near[i];
          const b = near[j];
          if (Math.abs(a.ux * b.ux + a.uz * b.uz) >= 0.72 && a.nx * b.nx + a.nz * b.nz < -0.35) {
            return true;
          }
        }
      }
      return false;
    };

    let guard = 0;
    while (this.peds.length < TARGET && guard++ < 90) {
      const edge = nearbyEdges[Math.floor(Math.random() * nearbyEdges.length)];
      const seg = edge.seg;
      const tInit = 0.1 + Math.random() * 0.8;
      let sideSign: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      let pt1 = sampleSidewalkEdgePoint(edge, tInit, sideSign);
      const blocked1 =
        isInOldPortWater(pt1.x, pt1.z, this.terrain.getHeight(pt1.x, pt1.z)) ||
        isPointOnRoadOrMedian(pt1.x, pt1.z);
      if (blocked1) {
        sideSign = (sideSign * -1) as 1 | -1;
        pt1 = sampleSidewalkEdgePoint(edge, tInit, sideSign);
        if (
          isInOldPortWater(pt1.x, pt1.z, this.terrain.getHeight(pt1.x, pt1.z)) ||
          isPointOnRoadOrMedian(pt1.x, pt1.z)
        ) {
          continue;
        }
      }

      const seq = this.pedSpawnSeq++;
      const seed = seq * 13 + Math.floor(Math.abs(seg.x1 + seg.z1));
      const isPlateau = seg.z1 < -1700 || seg.z2 < -1700;
      const isJogging = seq % 9 === 1 || seq % 9 === 5; // ~22% energetic joggers
      const canPair = !isJogging && this.peds.length + 2 <= TARGET && seq % 20 < 7; // ~35% friendly pairs
      const hasDog = !isJogging && !canPair && seq % 10 < 3; // ~30% walking dogs on leashes
      const hasCup = !isJogging && !hasDog && seq % 3 === 0;
      const includeCrossbodyBag = !isJogging && !hasCup && seq % 3 === 1;
      const includeScarf = !isJogging && seq % 4 !== 2;
      const sharedDir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const sharedSpeedMs = isJogging ? 2.6 + Math.random() * 0.7 : 1.15 + Math.random() * 0.45;
      const baseWalkPhase = Math.random(); // normalized [0, 1)
      const sharedChatPhase = Math.random() * Math.PI * 2;
      const initYaw = Math.atan2(edge.dirX * sharedDir, edge.dirZ * sharedDir);
      const initY = this.sampleDeckY(pt1.x, pt1.z, Y_OFF_SIDEWALK);

      const pairOuterPt = sampleSidewalkEdgePoint(edge, tInit, sideSign, 0.68);
      const spawnAsPair =
        canPair &&
        !isInOldPortWater(pairOuterPt.x, pairOuterPt.z, this.terrain.getHeight(pairOuterPt.x, pairOuterPt.z));
      const pairId = spawnAsPair ? this.pairSeq++ : null;
      const steeringId = pairId !== null ? `pair-${pairId}` : `ped-${seq}`;

      let dog: ProceduralDogHandle | null = null;
      let leashMesh: THREE.Mesh | null = null;
      let dogX = pt1.x;
      let dogZ = pt1.z;
      let dogY = initY;
      if (hasDog) {
        const breed = DOG_BREEDS[seq % DOG_BREEDS.length];
        dog = this.proceduralDogs.createDogMesh(breed, seq);
        const fwdX = edge.dirX * sharedDir;
        const fwdZ = edge.dirZ * sharedDir;
        const rightX = -fwdZ;
        const rightZ = fwdX;
        // Place dog ~1.2 m behind/beside owner in world space (spring follower).
        dogX = pt1.x - fwdX * 0.92 + rightX * 0.65;
        dogZ = pt1.z - fwdZ * 0.92 + rightZ * 0.65;
        dogY = this.sampleDeckY(dogX, dogZ, Y_OFF_SIDEWALK);
        dog.group.position.set(dogX, dogY, dogZ);
        dog.group.rotation.y = initYaw;
        this.pedGroup.add(dog.group);
        leashMesh = this.proceduralDogs.fallbackLib.createDynamicLeash(this.pedGroup, dog.rig);
        dog.leashMesh = leashMesh;
      }

      const endNodeId = sharedDir === 1 ? edge.toNode : edge.fromNode;
      const initialRoute = this.sidewalkGraph.planRouteFromNode(endNodeId, {
        minDistM: 150,
        maxDistM: 400,
        pois: this.shopPois,
        avoidEdgeId: edge.id,
      });

      this.peds.push({
        id: `ped-${seq}`,
        steeringId,
        seed,
        plateauStyle: isPlateau,
        hasCup,
        includeScarf,
        includeCrossbodyBag,
        rig: null,
        dog,
        leashMesh,
        dogX,
        dogZ,
        dogY,
        dogYaw: initYaw,
        dogVelX: 0,
        dogVelZ: 0,
        dogPhase: Math.random() * Math.PI * 2,
        isJogging,
        seg,
        edge,
        route: initialRoute,
        routeIdx: 0,
        state: 'walking',
        idleTimer: 0,
        t: tInit,
        dir: sharedDir,
        speedMs: sharedSpeedMs,
        actualSpeedMs: sharedSpeedMs,
        sideSign,
        sidestep: 0,
        walkPhase: baseWalkPhase,
        breathPhase: Math.random() * Math.PI * 2,
        waveTimer: 0,
        cooldownUntil: 0,
        pairId,
        pairRole: 0,
        pairLateralOffset: 0,
        chatPhase: sharedChatPhase,
        currX: pt1.x,
        currZ: pt1.z,
        currY: initY,
        yaw: initYaw,
        velX: edge.dirX * sharedDir * sharedSpeedMs,
        velZ: edge.dirZ * sharedDir * sharedSpeedMs,
        distTravelled: 0,
        cyclesAccum: 0,
        lastFootSlip: 0,
        lastMoveDist: 0,
        lastCyclesPerMetre: 0,
        crossT: 0,
        crossLen: 1,
        crossFromX: pt1.x,
        crossFromZ: pt1.z,
        crossToX: pt1.x,
        crossToZ: pt1.z,
        crossNextEdge: null,
        crossNextDir: sharedDir,
        crossNextSide: sideSign,
        crossWaiting: false,
      });

      if (spawnAsPair) {
        const seq2 = this.pedSpawnSeq++;
        const seed2 = seq2 * 13 + 7 + Math.floor(Math.abs(seg.x2 + seg.z2));
        const hasCup2 = seq2 % 3 === 0;
        const initY2 = this.sampleDeckY(pairOuterPt.x, pairOuterPt.z, Y_OFF_SIDEWALK);
        this.peds.push({
          id: `ped-${seq2}`,
          steeringId, // Shared steering agent ID so partners are never pushed apart!
          seed: seed2,
          plateauStyle: isPlateau,
          hasCup: hasCup2,
          includeScarf: seq2 % 4 !== 1,
          includeCrossbodyBag: !hasCup2 && seq2 % 2 === 0,
          rig: null,
          dog: null,
          leashMesh: null,
          dogX: pairOuterPt.x,
          dogZ: pairOuterPt.z,
          dogY: initY2,
          dogYaw: initYaw,
          dogVelX: 0,
          dogVelZ: 0,
          dogPhase: 0,
          isJogging: false,
          seg,
          edge,
          route: initialRoute,
          routeIdx: 0,
          state: 'walking',
          idleTimer: 0,
          t: tInit,
          dir: sharedDir,
          speedMs: sharedSpeedMs,
          actualSpeedMs: sharedSpeedMs,
          sideSign,
          sidestep: 0,
          walkPhase: (baseWalkPhase + 0.35 + Math.random() * 0.3) % 1,
          breathPhase: Math.random() * Math.PI * 2,
          waveTimer: 0,
          cooldownUntil: 0,
          pairId,
          pairRole: 1,
          pairLateralOffset: 0.68,
          chatPhase: sharedChatPhase + 0.9,
          currX: pairOuterPt.x,
          currZ: pairOuterPt.z,
          currY: initY2,
          yaw: initYaw,
          velX: edge.dirX * sharedDir * sharedSpeedMs,
          velZ: edge.dirZ * sharedDir * sharedSpeedMs,
          distTravelled: 0,
          cyclesAccum: 0,
          lastFootSlip: 0,
          lastMoveDist: 0,
          lastCyclesPerMetre: 0,
          crossT: 0,
          crossLen: 1,
          crossFromX: pairOuterPt.x,
          crossFromZ: pairOuterPt.z,
          crossToX: pairOuterPt.x,
          crossToZ: pairOuterPt.z,
          crossNextEdge: null,
          crossNextDir: sharedDir,
          crossNextSide: sideSign,
          crossWaiting: false,
        });
      }
    }
  }

  /**
   * Immediately trigger a warm Montreal greeting (Gentle mode) or spicy Québécois reaction
   * (Real Montreal mode) when the rider rings their BIXI bell and make the nearest pedestrian wave!
   */
  triggerBellBubble(now: number, riderX: number, riderZ: number): FrenchBubble {
    let nearest: PedestrianAgent | null = null;
    let bestD = 36;
    for (const p of this.peds) {
      const d = Math.hypot(p.currX - riderX, p.currZ - riderZ);
      if (d < bestD) {
        bestD = d;
        nearest = p;
      }
    }
    if (nearest) {
      nearest.waveTimer = 2.6;
      nearest.cooldownUntil = now + 10000;
    }
    for (const c of this.crowd) {
      if (Math.hypot(c.baseX - riderX, c.baseZ - riderZ) < 22) {
        c.waveTimer = 2.4;
      }
    }
    for (const s of this.seated) {
      if (Math.hypot(s.baseX - riderX, s.baseZ - riderZ) < 22) {
        s.waveTimer = 2.4;
      }
    }
    const pool = this.realMontreal ? SCOLD_BELL_LINES : WARM_BELL_LINES;
    const [fr, en] = pool[this.bubbleSeq++ % pool.length];
    this.lastBubbleAt = now;
    return { id: `mtl-${this.bubbleSeq}`, fr, en, speaker: 'pedestrian', createdAt: now };
  }

  /**
   * Return world positions of road-crossing pedestrians currently inside the roadbed
   * so vehicle traffic can yield smoothly.
   */
  getCrossingPedestrians(): ReadonlyArray<{ x: number; z: number }> {
    return this.crossingPosBuf;
  }

  private deriveFallbackCrosswalks(riderX: number, riderZ: number): CrosswalkDef[] {
    const out: CrosswalkDef[] = [];
    for (let i = 0; i < this.lastRoads.length && out.length < 18; i++) {
      const r = this.lastRoads[i];
      if (r.kind === 0 || r.kind >= 4) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const d = Math.hypot(r.x1 - riderX, r.z1 - riderZ);
      if (d < 10 || d > 135) continue;
      const dirX = dx / len;
      const dirZ = dz / len;
      const rightX = -dirZ;
      const rightZ = dirX;
      const widthM = (r as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
      const halfSpan = widthM * 0.5 + 0.8;
      const cx = r.x1 + dirX * 2.2;
      const cz = r.z1 + dirZ * 2.2;
      if (isInOldPortWater(cx, cz, this.terrain.getHeight(cx, cz))) continue;
      out.push({
        id: `auto-cw-${i}`,
        x1: cx - rightX * halfSpan,
        z1: cz - rightZ * halfSpan,
        x2: cx + rightX * halfSpan,
        z2: cz + rightZ * halfSpan,
        dirX,
        dirZ,
      });
    }
    return out;
  }

  private syncRoadCrossers(
    crosswalks: ReadonlyArray<CrosswalkDef>,
    riderX: number,
    riderZ: number,
  ): void {
    for (let i = this.crossers.length - 1; i >= 0; i--) {
      const c = this.crossers[i];
      if (Math.hypot(c.currX - riderX, c.currZ - riderZ) > 180) {
        if (c.rig) {
          this.crosserGroup.remove(c.rig.group);
          c.rig = null;
        }
        this.crossers.splice(i, 1);
      }
    }
    if (crosswalks.length === 0) return;

    const nearby = crosswalks.filter((cw) => {
      const mx = (cw.x1 + cw.x2) * 0.5;
      const mz = (cw.z1 + cw.z2) * 0.5;
      const d = Math.hypot(mx - riderX, mz - riderZ);
      return d <= 155 && Math.hypot(cw.x2 - cw.x1, cw.z2 - cw.z1) >= 4.0;
    });
    if (nearby.length === 0) return;

    let guard = 0;
    while (this.crossers.length < TARGET_CROSSERS && guard++ < 28) {
      const cw = nearby[this.crosserSeq % nearby.length];
      const seq = this.crosserSeq++;
      const seed = 4001 + seq * 29;
      const mx = (cw.x1 + cw.x2) * 0.5;
      const mz = (cw.z1 + cw.z2) * 0.5;
      if (isInOldPortWater(mx, mz, this.terrain.getHeight(mx, mz))) continue;
      const plateauStyle = mz < -1700;
      const hasCup = seq % 4 === 1;
      const includeScarf = seq % 3 !== 0;
      const dir: 1 | -1 = seq % 2 === 0 ? 1 : -1;
      const startT = dir === 1 ? -0.14 : 1.14;
      const startX = cw.x1 + (cw.x2 - cw.x1) * startT;
      const startZ = cw.z1 + (cw.z2 - cw.z1) * startT;
      const startY = this.sampleDeckY(startX, startZ, Y_OFF_SIDEWALK);
      const yaw = Math.atan2((cw.x2 - cw.x1) * dir, (cw.z2 - cw.z1) * dir);

      this.crossers.push({
        id: `crosser-${seq}`,
        seed,
        plateauStyle,
        hasCup,
        includeScarf,
        rig: null,
        crosswalk: cw,
        t: startT,
        dir,
        state: 'approach',
        speedMs: 1.32 + (seq % 5) * 0.08,
        walkPhase: (seq * 0.23) % 1,
        lookPhase: (seq * 2.07) % (Math.PI * 2),
        waitDwell: 0,
        currX: startX,
        currZ: startZ,
        currY: startY,
        currYaw: yaw,
        lookYaw: 0,
      });
    }
  }

  /**
   * Animate walking Montrealers, road-crossing pedestrians, 46 instanced chonky squirrels &
   * crowd clusters, and return a fresh French speech bubble (plus optional 18m squirrel chitter
   * cue callback) if triggered.
   */
  step(params: {
    dt: number;
    now: number;
    riderX: number;
    riderZ: number;
    speedKmh: number;
    gradePct: number;
    isSnowing: boolean;
    isRaining?: boolean;
    isNight?: boolean;
    bellJustRung: boolean;
    listenerX?: number;
    listenerZ?: number;
    listenerHeadingRad?: number;
    listenerAltitudeM?: number;
    crosswalks?: ReadonlyArray<CrosswalkDef>;
    isWalkGreen?: (x: number, z: number, dirX: number, dirZ: number) => boolean;
    onSquirrelChitter?: (cue: SquirrelChitterCue) => void;
  }): FrenchBubble | null {
    const {
      dt,
      now,
      riderX,
      riderZ,
      speedKmh,
      gradePct,
      isSnowing,
      isRaining = false,
      isNight = false,
      bellJustRung,
      listenerX,
      listenerZ,
      listenerHeadingRad = 0,
      listenerAltitudeM = 0,
      crosswalks,
      isWalkGreen,
      onSquirrelChitter,
    } = params;
    let triggered: FrenchBubble | null = null;

    const emitBubble = (
      pool: [string, string][],
      speaker: FrenchBubble['speaker'],
    ): FrenchBubble => {
      const [fr, en] = pool[this.bubbleSeq++ % pool.length];
      this.lastBubbleAt = now;
      return { id: `mtl-${this.bubbleSeq}`, fr, en, speaker, createdAt: now };
    };

    const t = now * 0.001;
    if (this.nextFriendlyGreetingAt === 0) {
      this.nextFriendlyGreetingAt = now + 18000 + Math.random() * 14000;
    }

    const useMakeHuman = this.makeHumanCrowd.isReady;
    if (useMakeHuman) {
      this.makeHumanCrowd.beginFrame();
    }

    // 1. Update local separation steering anchors (pair partners share ONE agent ID!).
    this.steeringSyncBuf.length = 0;
    this.pairSteeringSet.clear();
    this.pairLeaderMap.clear();
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.pairId !== null && p.pairRole === 0) {
        this.pairLeaderMap.set(p.pairId, p);
      }
      if (!Number.isFinite(p.currX) || !Number.isFinite(p.currZ)) continue;
      if (p.pairId !== null) {
        if (this.pairSteeringSet.has(p.steeringId)) continue;
        this.pairSteeringSet.add(p.steeringId);
      }
      this.steeringSyncBuf.push({
        id: p.steeringId,
        x: p.currX,
        z: p.currZ,
        kind: 'pedestrian',
        radius: p.pairId !== null ? 0.95 : 0.85,
        maxOffset: 0.4,
        maxSpeed: p.isJogging ? 1.8 : 1.25,
      });
    }
    for (let i = 0; i < this.parkDogs.length; i++) {
      const pd = this.parkDogs[i];
      if (pd.seated || pd.orbitR <= 0) continue;
      const ang = t * pd.speed + pd.phase;
      this.steeringSyncBuf.push({
        id: pd.id,
        x: pd.centerX + Math.cos(ang) * pd.orbitR,
        z: pd.centerZ + Math.sin(ang) * pd.orbitR,
        kind: 'dog',
        radius: 0.85,
        maxOffset: 1.0,
        maxSpeed: 1.6,
        wanderWeight: 0.2,
      });
    }
    this.crowdSteering.sync(this.steeringSyncBuf);
    this.crowdSteering.step(dt, riderX, riderZ, 3.8);

    const lx = listenerX ?? riderX;
    const lz = listenerZ ?? riderZ;
    const crowdRefX = lx;
    const crowdRefZ = lz;

    // 1b. Sidewalk-graph waypoint walkers with smooth cornering, velocity yaw & speed-locked gait.
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const velAlpha = Math.min(1, safeDt * 7.5);
    const activeWalkSignal = isWalkGreen;

    // Update solo walkers and pair leaders first; pair followers lock seamlessly beside their leader.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.peds.length; i++) {
        const p = this.peds[i];
        const isFollower = p.pairId !== null && p.pairRole === 1 && this.pairLeaderMap.has(p.pairId);
        if ((pass === 0 && isFollower) || (pass === 1 && !isFollower)) continue;

        const prevX = p.currX;
        const prevZ = p.currZ;
        let anchorX = prevX;
        let anchorZ = prevZ;
        let yOffset = Y_OFF_SIDEWALK;
        let targetSpeedMs = 0;

        if (isFollower) {
          const leader = this.pairLeaderMap.get(p.pairId!)!;
          p.edge = leader.edge;
          p.seg = leader.seg;
          p.t = leader.t;
          p.dir = leader.dir;
          p.sideSign = leader.sideSign;
          p.state = leader.state;
          p.idleTimer = leader.idleTimer;
          p.crossT = leader.crossT;
          p.crossWaiting = leader.crossWaiting;

          const lFwdX = Math.sin(leader.yaw);
          const lFwdZ = Math.cos(leader.yaw);
          const lRightX = -lFwdZ;
          const lRightZ = lFwdX;
          anchorX = leader.currX + lRightX * (p.pairLateralOffset * p.sideSign);
          anchorZ = leader.currZ + lRightZ * (p.pairLateralOffset * p.sideSign);
          // Match leader's curb/crosswalk height offset cleanly.
          yOffset = leader.state === 'crossing' ? blendCurbOffset(Math.abs(leader.crossT - 0.5) * 2) : Y_OFF_SIDEWALK;
          targetSpeedMs = leader.actualSpeedMs;
        } else {
          // Ensure edge handle stays valid.
          if (!p.edge) {
            p.edge = this.sidewalkGraph.findEdgeForSegment(p.seg);
          }

          const targetStep = p.waveTimer > 0 ? 0.55 : 0;
          p.sidestep += (targetStep - p.sidestep) * Math.min(1, safeDt * 6);

          if (p.state === 'idle') {
            p.idleTimer -= safeDt;
            targetSpeedMs = 0;
            if (p.idleTimer <= 0 && p.edge) {
              const curNodeId = p.dir === 1 ? p.edge.toNode : p.edge.fromNode;
              this.planNewPedestrianRoute(p, curNodeId, p.edge.id);
              if (p.route.length > 0) {
                const next = p.route[0];
                p.routeIdx = 1;
                p.edge = next.edge;
                p.seg = next.edge.seg;
                p.dir = next.dir;
                p.t = next.dir === 1 ? 0.02 : 0.98;
                p.state = 'walking';
              } else {
                // True dead end — reverse cleanly.
                p.dir = (p.dir * -1) as 1 | -1;
                p.state = 'walking';
              }
            }
            if (p.edge) {
              const pt = sampleSidewalkEdgePoint(p.edge, p.t, p.sideSign, p.sidestep);
              anchorX = pt.x;
              anchorZ = pt.z;
            }
          } else if (p.state === 'crossing') {
            const cwMidX = (p.crossFromX + p.crossToX) * 0.5;
            const cwMidZ = (p.crossFromZ + p.crossToZ) * 0.5;
            const cwDx = p.crossToX - p.crossFromX;
            const cwDz = p.crossToZ - p.crossFromZ;
            const cwDirX = cwDx / Math.max(0.1, p.crossLen);
            const cwDirZ = cwDz / Math.max(0.1, p.crossLen);
            const green = activeWalkSignal
              ? activeWalkSignal(cwMidX, cwMidZ, cwDirX, cwDirZ)
              : true;

            if (p.crossT <= 0.01 && !green) {
              p.crossWaiting = true;
              targetSpeedMs = 0;
            } else {
              p.crossWaiting = false;
              targetSpeedMs = green ? p.speedMs : p.speedMs * 1.22;
              p.crossT += (targetSpeedMs * safeDt) / Math.max(1, p.crossLen);
              if (p.crossT >= 1) {
                p.crossT = 1;
                if (p.crossNextEdge) {
                  p.edge = p.crossNextEdge;
                  p.seg = p.crossNextEdge.seg;
                  p.dir = p.crossNextDir;
                  p.sideSign = p.crossNextSide;
                  p.t = p.dir === 1 ? 0.02 : 0.98;
                }
                p.state = 'walking';
                p.crossWaiting = false;
              }
            }

            const u = Math.max(0, Math.min(1, p.crossT));
            anchorX = p.crossFromX + cwDx * u;
            anchorZ = p.crossFromZ + cwDz * u;
            // Smooth curb blend: 0..0.15 and 0.85..1.0 transition between sidewalk (0.20) and crosswalk (0.155).
            const curbDist = Math.min(u, 1 - u);
            yOffset = curbDist >= 0.15 ? Y_OFF_CROSSWALK : blendCurbOffset(1 - curbDist / 0.15);
          } else if (p.edge) {
            const e = p.edge;
            const fwdX = e.dirX * p.dir;
            const fwdZ = e.dirZ * p.dir;
            const distToEndM = (p.dir === 1 ? 1 - p.t : p.t) * e.length;
            const nextStep = p.routeIdx < p.route.length ? p.route[p.routeIdx] : null;
            targetSpeedMs = cornerAdjustedSpeed(
              p.speedMs,
              distToEndM,
              nextStep?.edge ?? null,
              nextStep?.dir ?? p.dir,
              fwdX,
              fwdZ,
            );

            p.t += (p.dir * targetSpeedMs * safeDt) / Math.max(1, e.length);

            // Check if nearing the intersection end of this edge.
            const cornerZone = Math.min(0.38, 3.2 / Math.max(1, e.length));
            const atEnd = (p.dir === 1 && p.t >= 1) || (p.dir === -1 && p.t <= 0);
            const inCorner =
              !atEnd &&
              nextStep !== null &&
              ((p.dir === 1 && p.t >= 1 - cornerZone) || (p.dir === -1 && p.t <= cornerZone));

            if (atEnd) {
              const arrivedNodeId = p.dir === 1 ? e.toNode : e.fromNode;
              let next: SidewalkRouteStep | null = null;
              if (p.routeIdx < p.route.length) {
                next = p.route[p.routeIdx++];
              } else {
                // Arrived at 150-400 m destination -> pause idle 5-20 s, then pick new route!
                const node = this.sidewalkGraph.nodes[arrivedNodeId];
                if (node && node.edges.length > 1) {
                  p.t = p.dir === 1 ? 0.98 : 0.02;
                  p.state = 'idle';
                  p.idleTimer = 5 + Math.random() * 15;
                  targetSpeedMs = 0;
                } else {
                  next = this.sidewalkGraph.pickContinuationEdge(arrivedNodeId, e, fwdX, fwdZ);
                }
              }

              if (p.state === 'walking') {
                if (!next) {
                  // True dead end fallback — reverse back on same edge.
                  p.t = p.dir === 1 ? 0.98 : 0.02;
                  p.dir = (p.dir * -1) as 1 | -1;
                } else if (next.edge.id === e.id) {
                  // Dead end reversal returned by graph.
                  p.t = p.dir === 1 ? 0.98 : 0.02;
                  p.dir = next.dir;
                } else {
                  // Check whether continuing onto next.edge requires crossing the street.
                  const nfx = next.edge.dirX * next.dir;
                  const nfz = next.edge.dirZ * next.dir;
                  const dot = fwdX * nfx + fwdZ * nfz;
                  const fromPt = sampleSidewalkEdgePoint(e, p.dir === 1 ? 0.98 : 0.02, p.sideSign, p.sidestep);
                  const toSame = sampleSidewalkEdgePoint(next.edge, next.dir === 1 ? 0.02 : 0.98, p.sideSign, p.sidestep);
                  const toFlip = sampleSidewalkEdgePoint(next.edge, next.dir === 1 ? 0.02 : 0.98, (p.sideSign * -1) as 1 | -1, p.sidestep);
                  const dSame = Math.hypot(toSame.x - fromPt.x, toSame.z - fromPt.z);
                  const dFlip = Math.hypot(toFlip.x - fromPt.x, toFlip.z - fromPt.z);
                  const bestSide: 1 | -1 = dSame <= dFlip ? p.sideSign : ((p.sideSign * -1) as 1 | -1);
                  const targetPt = bestSide === p.sideSign ? toSame : toFlip;
                  const jumpDist = Math.min(dSame, dFlip);

                  if (jumpDist > 5.5 && dot > -0.3) {
                    // Cross the road cleanly at this intersection!
                    p.state = 'crossing';
                    p.crossT = 0;
                    p.crossLen = jumpDist;
                    p.crossFromX = fromPt.x;
                    p.crossFromZ = fromPt.z;
                    p.crossToX = targetPt.x;
                    p.crossToZ = targetPt.z;
                    p.crossNextEdge = next.edge;
                    p.crossNextDir = next.dir;
                    p.crossNextSide = bestSide;
                    p.crossWaiting = false;
                  } else {
                    p.edge = next.edge;
                    p.seg = next.edge.seg;
                    p.dir = next.dir;
                    p.sideSign = bestSide;
                    p.t = next.dir === 1 ? 0.02 : 0.98;
                  }
                }
              }
            }

            if (p.state === 'walking' && p.edge) {
              if (inCorner && nextStep) {
                const arcU =
                  p.dir === 1
                    ? (p.t - (1 - cornerZone)) / cornerZone
                    : (cornerZone - p.t) / cornerZone;
                const arcPt = evaluateCornerArc(
                  p.edge,
                  p.dir,
                  nextStep.edge,
                  nextStep.dir,
                  p.sideSign,
                  p.sideSign,
                  arcU * 0.5,
                  p.sidestep,
                );
                anchorX = arcPt.x;
                anchorZ = arcPt.z;
              } else {
                const pt = sampleSidewalkEdgePoint(p.edge, p.t, p.sideSign, p.sidestep);
                anchorX = pt.x;
                anchorZ = pt.z;
              }
            } else if (p.state === 'idle' && p.edge) {
              const pt = sampleSidewalkEdgePoint(p.edge, p.t, p.sideSign, p.sidestep);
              anchorX = pt.x;
              anchorZ = pt.z;
            }
          } else {
            // Fallback single-segment advance if graph hasn't indexed this road yet.
            const dx = p.seg.x2 - p.seg.x1;
            const dz = p.seg.z2 - p.seg.z1;
            const len = Math.max(1, Math.hypot(dx, dz));
            p.t += (p.dir * p.speedMs * safeDt) / len;
            if (p.t > 0.96) { p.t = 0.96; p.dir = -1; }
            else if (p.t < 0.04) { p.t = 0.04; p.dir = 1; }
            const segRightX = -dz / len;
            const segRightZ = dx / len;
            const segWidth = (p.seg as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
            const sideOffset = segWidth * 0.5 + 1.5 + p.pairLateralOffset + p.sidestep;
            anchorX = p.seg.x1 + dx * p.t + segRightX * (sideOffset * p.sideSign);
            anchorZ = p.seg.z1 + dz * p.t + segRightZ * (sideOffset * p.sideSign);
            targetSpeedMs = p.speedMs;
          }
        }

        // Apply bounded shared local separation offset (<= 0.4 m for pedestrians).
        const steer = isFollower ? { dx: 0, dz: 0 } : this.crowdSteering.getOffset(p.steeringId);
        let px = anchorX + steer.dx;
        let pz = anchorZ + steer.dz;
        if (isInOldPortWater(px, pz, this.terrain.getHeight(px, pz))) {
          px = anchorX;
          pz = anchorZ;
          if (isInOldPortWater(px, pz, this.terrain.getHeight(px, pz))) {
            p.sideSign = (p.sideSign * -1) as 1 | -1;
            p.dir = (p.dir * -1) as 1 | -1;
            if (p.rig) p.rig.group.visible = false;
            continue;
          }
        }
        const py = this.sampleDeckY(px, pz, yOffset);

        // Actual ground displacement and smoothed velocity (includes separation offset!).
        const moveDx = px - prevX;
        const moveDz = pz - prevZ;
        const stepDist = safeDt > 0 ? Math.hypot(moveDx, moveDz) : 0;
        const instSpeed = safeDt > 1e-4 ? stepDist / safeDt : 0;
        // Clamp extreme teleport spikes on first frame/re-sync.
        const clampedStepDist = stepDist > p.speedMs * safeDt * 3.5 + 0.2 ? targetSpeedMs * safeDt : stepDist;
        const clampedInstVx = safeDt > 1e-4 && stepDist === clampedStepDist ? moveDx / safeDt : Math.sin(p.yaw) * targetSpeedMs;
        const clampedInstVz = safeDt > 1e-4 && stepDist === clampedStepDist ? moveDz / safeDt : Math.cos(p.yaw) * targetSpeedMs;

        p.velX += (clampedInstVx - p.velX) * velAlpha;
        p.velZ += (clampedInstVz - p.velZ) * velAlpha;
        const smoothSpeed = Math.hypot(p.velX, p.velZ);
        p.actualSpeedMs = targetSpeedMs > 0.05 ? Math.min(p.speedMs * 1.35, Math.max(instSpeed * 0.5 + smoothSpeed * 0.5, 0)) : smoothSpeed;

        // Speed-locked normalized [0, 1) stride phase matching MakeHuman `stride(v)`.
        if (clampedStepDist > 1e-5 && (targetSpeedMs > 0.05 || smoothSpeed > 0.08)) {
          const effSpeed = Math.max(0.15, Math.min(4.0, p.actualSpeedMs || targetSpeedMs));
          const strideLen = stride(effSpeed);
          const dPhase = clampedStepDist / strideLen;
          p.walkPhase = (p.walkPhase + dPhase) % 1;
          p.distTravelled += clampedStepDist;
          p.cyclesAccum += dPhase;
          p.lastMoveDist = clampedStepDist;
          p.lastCyclesPerMetre = dPhase / clampedStepDist;
          p.lastFootSlip = Math.abs(clampedStepDist - dPhase * strideLen);
        } else {
          p.lastMoveDist = 0;
          p.lastFootSlip = 0;
        }

        p.currX = px;
        p.currZ = pz;
        p.currY = py;

        const distToRider = Math.hypot(px - riderX, pz - riderZ);
        const waving = p.waveTimer > 0;
        let desiredYaw = p.yaw;
        let lookYaw: number;
        let nod: number;

        if (waving) {
          p.waveTimer = Math.max(0, p.waveTimer - safeDt);
          desiredYaw = Math.atan2(riderX - px, riderZ - pz);
          lookYaw = Math.sin(now * 0.008) * 0.1;
          nod = -0.05;
        } else if (p.crossWaiting) {
          lookYaw = Math.sin(t * 1.45 + p.breathPhase) * 0.58;
          nod = 0;
        } else if (p.pairId !== null) {
          if (smoothSpeed > 0.08) desiredYaw = Math.atan2(p.velX, p.velZ);
          const towardPartnerSign = p.pairRole === 0 ? -p.sideSign * p.dir : p.sideSign * p.dir;
          const chatWave = Math.sin(t * 0.85 + p.chatPhase);
          const chatEnvelope = Math.max(0, chatWave);
          lookYaw =
            towardPartnerSign * chatEnvelope * 0.42 + Math.sin(t * 1.4 + p.breathPhase) * 0.06;
          nod = Math.sin(p.walkPhase * Math.PI * 4) * 0.025 + chatEnvelope * 0.03;
        } else {
          if (smoothSpeed > 0.08) desiredYaw = Math.atan2(p.velX, p.velZ);
          lookYaw = Math.sin(t * 0.9 + p.breathPhase) * 0.12;
          nod = Math.sin(p.walkPhase * Math.PI * 4) * 0.025;
        }

        // Smooth heading rotation capped at <= 6 rad/s (never instant 180 deg snaps).
        p.yaw = rotateYawCapped(p.yaw, desiredYaw, safeDt, 6.0);

        let submitted = false;
        let usedMakeHumanHand = false;
        if (useMakeHuman && distToRider <= 145) {
          const spec: CrowdPersonSpec = {
            x: px,
            y: py,
            z: pz,
            yaw: p.yaw,
            seed: p.seed,
            walkPhase: p.walkPhase,
            speedMs: p.actualSpeedMs,
            sitting: false,
            waving,
            hasCup: p.hasCup,
            hasLeash: Boolean(p.dog),
            plateauStyle: p.plateauStyle,
            lookYaw,
            nod,
          };
          submitted = this.makeHumanCrowd.submitPerson(spec);
          if (submitted && p.dog) {
            usedMakeHumanHand = this.makeHumanCrowd.getLastHandWorldPos('right', this.tmpHandPos);
          }
        }

        if (submitted) {
          if (p.rig) p.rig.group.visible = false;
        } else if (distToRider <= 145) {
          // Lazily instantiate fallback rig ONLY when MakeHuman cannot render this walker.
          const rig = this.ensurePedRig(p);
          rig.group.visible = true;
          rig.group.position.set(px, py, pz);
          rig.group.rotation.y = p.yaw;

          const showTuque = isSnowing || rig.alwaysTuque;
          rig.tuque.visible = showTuque;
          if (rig.cap) rig.cap.visible = !showTuque;
          if (rig.hairHidesUnderHat) rig.hair.visible = !showTuque && !rig.cap;

          // Fallback primitive rig expects radians (normalized cycle * 2*PI).
          const gaitRad = p.walkPhase * Math.PI * 2;
          if (p.actualSpeedMs > 0.06) {
            this.humanLib.applyGaitPose(rig, gaitRad, p.isJogging, {
              waving,
              realMontreal: this.realMontreal,
              hasLeashHand: Boolean(p.dog),
              timeMs: now,
            });
          } else {
            const breath = Math.sin(t * 2.0 + p.breathPhase) * 0.008;
            rig.upperBody.position.y = 0.8 + breath;
            rig.pelvisMesh.position.y = 0.8 + breath;
            rig.leftHip.rotation.x = 0;
            rig.rightHip.rotation.x = 0;
            rig.leftKnee.rotation.x = 0;
            rig.rightKnee.rotation.x = 0;
            rig.leftShoulder.rotation.x = p.hasCup ? -0.35 : -0.06;
            rig.rightShoulder.rotation.x = waving ? -2.05 : p.dog ? -0.22 : -0.06;
            rig.leftElbow.rotation.x = p.hasCup ? -0.58 : -0.15;
            rig.rightElbow.rotation.x = waving ? -0.35 : p.dog ? -0.42 : -0.15;
          }

          if (waving) {
            rig.upperBody.rotation.y = 0;
            rig.headGroup.rotation.y = lookYaw;
            rig.headGroup.rotation.x = nod;
          } else if (p.pairId !== null) {
            const chatWave = Math.sin(t * 0.85 + p.chatPhase);
            const chatEnvelope = Math.max(0, chatWave);
            rig.headGroup.rotation.y = lookYaw;
            rig.headGroup.rotation.x = nod;
            if (!p.dog && chatEnvelope > 0.35) {
              const gesture = Math.sin(t * 3.8 + p.chatPhase) * 0.18 * chatEnvelope;
              rig.rightShoulder.rotation.x = -0.32 + gesture;
              rig.rightElbow.rotation.x = -0.62 - Math.abs(gesture) * 0.25;
            }
          } else {
            rig.headGroup.rotation.y = lookYaw;
            rig.headGroup.rotation.x = nod;
          }

          if (p.dog) {
            rig.group.updateMatrixWorld(true);
            this.tmpRigVec.set(0, -0.24, 0.02);
            rig.rightElbow.localToWorld(this.tmpRigVec);
            this.tmpHandPos.copy(this.tmpRigVec);
          }
        } else if (p.rig) {
          p.rig.group.visible = false;
        }

        // World-space spring-follower leashed dog (~1.2 m behind/beside owner) with speed-locked trot.
        if (p.dog) {
          const dogVisible = distToRider <= 145;
          p.dog.group.visible = dogVisible;
          if (p.leashMesh) p.leashMesh.visible = dogVisible;
          if (dogVisible) {
            const oFwdX = Math.sin(p.yaw);
            const oFwdZ = Math.cos(p.yaw);
            const oRightX = -oFwdZ;
            const oRightZ = oFwdX;
            const tgtX = px - oFwdX * 0.92 + oRightX * 0.65;
            const tgtZ = pz - oFwdZ * 0.92 + oRightZ * 0.65;

            const kSpring = 18.0;
            const kDamp = 7.5;
            p.dogVelX += ((tgtX - p.dogX) * kSpring - p.dogVelX * kDamp) * safeDt;
            p.dogVelZ += ((tgtZ - p.dogZ) * kSpring - p.dogVelZ * kDamp) * safeDt;
            let nextDogX = p.dogX + p.dogVelX * safeDt;
            let nextDogZ = p.dogZ + p.dogVelZ * safeDt;
            // Hard tether clamp so dog never drifts too far on teleports.
            const tdx = nextDogX - px;
            const tdz = nextDogZ - pz;
            const td = Math.hypot(tdx, tdz);
            if (td > 2.6) {
              const s = 1.25 / td;
              nextDogX = px + tdx * s;
              nextDogZ = pz + tdz * s;
              p.dogVelX = 0;
              p.dogVelZ = 0;
            }
            if (isInOldPortWater(nextDogX, nextDogZ, this.terrain.getHeight(nextDogX, nextDogZ))) {
              nextDogX = px + oRightX * 0.35;
              nextDogZ = pz + oRightZ * 0.35;
            }
            const dogStepDist = Math.hypot(nextDogX - p.dogX, nextDogZ - p.dogZ);
            const dogSpeed = safeDt > 1e-4 ? dogStepDist / safeDt : 0;
            p.dogX = nextDogX;
            p.dogZ = nextDogZ;
            p.dogY = this.sampleDeckY(nextDogX, nextDogZ, yOffset);
            const desiredDogYaw =
              dogSpeed > 0.12 ? Math.atan2(p.dogVelX, p.dogVelZ) : p.yaw;
            p.dogYaw = rotateYawCapped(p.dogYaw, desiredDogYaw, safeDt, 6.0);

            p.dog.group.position.set(p.dogX, p.dogY, p.dogZ);
            p.dog.group.rotation.y = p.dogYaw;

            // Speed-locked dog trot cycle (0.55 m per cycle -> radians).
            p.dogPhase += ((dogSpeed * safeDt) / 0.55) * Math.PI * 2;
            const speedFactor = Math.min(1, dogSpeed / 1.4);
            this.proceduralDogs.animate(p.dog, p.dogPhase, speedFactor, dogSpeed < 0.08 && p.state === 'idle');

            if (p.leashMesh) {
              if (!usedMakeHumanHand && submitted) {
                // Fallback hand estimate anchored to owner world position if bone unavailable.
                this.tmpHandPos.set(px + oRightX * 0.22 + oFwdX * 0.16, py + 0.88, pz + oRightZ * 0.22 + oFwdZ * 0.16);
              }
              const dCos = Math.cos(p.dogYaw);
              const dSin = Math.sin(p.dogYaw);
              const cl = p.dog.collarLocalPos;
              this.tmpCollarPos.set(
                p.dogX + cl.x * dCos + cl.z * dSin,
                p.dogY + cl.y,
                p.dogZ - cl.x * dSin + cl.z * dCos,
              );
              this.proceduralDogs.fallbackLib.updateLeash(
                p.leashMesh,
                this.tmpHandPos,
                this.tmpCollarPos,
              );
            }
          }
        }

        // Randomly and rarely (every 28–48s), a friendly Canadian local waves and says hi!
        const closePass = distToRider < 10.5 && speedKmh > 1.5;
        const bellNear = bellJustRung && distToRider < 28;
        const allowRandomHi =
          now >= this.nextFriendlyGreetingAt && Math.random() < 0.35;
        if (
          !triggered &&
          now > p.cooldownUntil &&
          ((bellNear && now - this.lastBubbleAt > 3500) || (closePass && allowRandomHi))
        ) {
          p.waveTimer = 2.8;
          p.cooldownUntil = now + 24000;
          if (!bellNear) {
            this.nextFriendlyGreetingAt = now + 28000 + Math.random() * 20000;
          }
          const pool = bellNear
            ? this.realMontreal
              ? SCOLD_BELL_LINES
              : WARM_BELL_LINES
            : isSnowing
              ? SNOW_LINES
              : isRaining
                ? RAIN_LINES
                : isNight
                  ? this.realMontreal
                    ? REAL_NIGHT_LINES
                    : WARM_NIGHT_LINES
                  : this.realMontreal
                    ? REAL_CHATTER_LINES
                    : WARM_CHATTER_LINES;
          triggered = emitBubble(pool, 'pedestrian');
        }
      }
    }

    // 2. Road-crossing pedestrians (12–16 active) obeying crosswalk walk signals with smooth curb blend.
    const activeCrosswalks =
      crosswalks && crosswalks.length > 0
        ? crosswalks
        : this.deriveFallbackCrosswalks(riderX, riderZ);
    this.syncRoadCrossers(activeCrosswalks, riderX, riderZ);
    this.crossingPosBuf.length = 0;

    for (let i = 0; i < this.crossers.length; i++) {
      const c = this.crossers[i];
      const cw = c.crosswalk;
      const cdx = cw.x2 - cw.x1;
      const cdz = cw.z2 - cw.z1;
      const cwLen = Math.max(1, Math.hypot(cdx, cdz));
      const midX = (cw.x1 + cw.x2) * 0.5;
      const midZ = (cw.z1 + cw.z2) * 0.5;
      const green = isWalkGreen
        ? isWalkGreen(midX, midZ, cw.dirX, cw.dirZ)
        : defaultWalkGreen(now, cw);

      let movingSpeed = 0;
      if (c.state === 'approach') {
        movingSpeed = c.speedMs * 0.85;
        c.t += (c.dir * movingSpeed * dt) / cwLen;
        if (c.dir === 1 && c.t >= 0) {
          c.t = 0;
          c.state = green ? 'crossing' : 'waiting';
          c.waitDwell = 0;
        } else if (c.dir === -1 && c.t <= 1) {
          c.t = 1;
          c.state = green ? 'crossing' : 'waiting';
          c.waitDwell = 0;
        }
      } else if (c.state === 'waiting') {
        c.waitDwell += dt;
        movingSpeed = 0;
        c.lookYaw = Math.sin(t * 1.45 + c.lookPhase) * 0.58;
        if (green) {
          c.state = 'crossing';
          c.lookYaw = 0;
        }
      } else {
        movingSpeed = green ? c.speedMs : c.speedMs * 1.24;
        c.t += (c.dir * movingSpeed * dt) / cwLen;
        c.lookYaw = Math.sin(t * 1.1 + c.lookPhase) * 0.14;
        if (c.dir === 1 && c.t >= 1.14) {
          c.t = 1.14;
          c.dir = -1;
          c.state = 'approach';
        } else if (c.dir === -1 && c.t <= -0.14) {
          c.t = -0.14;
          c.dir = 1;
          c.state = 'approach';
        }
      }

      const cx = cw.x1 + cdx * c.t;
      const cz = cw.z1 + cdz * c.t;
      const inRoadbed = c.state === 'crossing' && c.t > 0.04 && c.t < 0.96;
      // Smoothly blend height offset across the curb between sidewalk (0.20) and crosswalk (0.155).
      let yOff = Y_OFF_SIDEWALK;
      if (c.t >= 0 && c.t <= 1) {
        const distFromEdgeM = Math.min(c.t, 1 - c.t) * cwLen;
        yOff = distFromEdgeM >= 0.7 ? Y_OFF_CROSSWALK : blendCurbOffset(1 - distFromEdgeM / 0.7);
      }
      const cy = this.sampleDeckY(cx, cz, yOff);
      const targetYaw = Math.atan2(cdx * c.dir, cdz * c.dir);

      c.currX = cx;
      c.currZ = cz;
      c.currY = cy;
      c.currYaw = rotateYawCapped(c.currYaw, targetYaw, safeDt, 6.0);
      if (movingSpeed > 0.05) {
        c.walkPhase = (c.walkPhase + (movingSpeed * safeDt) / stride(movingSpeed)) % 1;
      }

      if (inRoadbed) {
        this.crossingPosBuf.push({ x: cx, z: cz });
      }

      const distSq = (cx - crowdRefX) ** 2 + (cz - crowdRefZ) ** 2;
      if (distSq > 145 * 145) {
        if (c.rig) c.rig.group.visible = false;
        continue;
      }

      let submitted = false;
      if (useMakeHuman) {
        submitted = this.makeHumanCrowd.submitPerson({
          x: cx,
          y: cy,
          z: cz,
          yaw: c.currYaw,
          seed: c.seed,
          walkPhase: c.walkPhase,
          speedMs: movingSpeed,
          sitting: false,
          waving: false,
          hasCup: c.hasCup,
          plateauStyle: c.plateauStyle,
          lookYaw: c.lookYaw,
          nod: movingSpeed > 0.05 ? Math.sin(c.walkPhase * Math.PI * 4) * 0.025 : 0,
        });
      }

      if (submitted) {
        if (c.rig) c.rig.group.visible = false;
      } else {
        const rig = this.ensureCrosserRig(c);
        rig.group.visible = true;
        rig.group.position.set(cx, cy, cz);
        rig.group.rotation.y = c.currYaw;
        const showTuque = isSnowing || rig.alwaysTuque;
        rig.tuque.visible = showTuque;
        if (rig.cap) rig.cap.visible = !showTuque;
        if (rig.hairHidesUnderHat) rig.hair.visible = !showTuque && !rig.cap;
        if (movingSpeed > 0.05) {
          this.humanLib.applyGaitPose(rig, c.walkPhase * Math.PI * 2, false, {
            waving: false,
            realMontreal: this.realMontreal,
            timeMs: now,
          });
        } else {
          const breath = Math.sin(t * 2.0 + c.lookPhase) * 0.008;
          rig.upperBody.position.y = 0.8 + breath;
          rig.pelvisMesh.position.y = 0.8 + breath;
          rig.leftHip.rotation.x = 0;
          rig.rightHip.rotation.x = 0;
          rig.leftKnee.rotation.x = 0;
          rig.rightKnee.rotation.x = 0;
          rig.leftShoulder.rotation.x = -0.06;
          rig.rightShoulder.rotation.x = c.hasCup ? -0.35 : -0.06;
          rig.leftElbow.rotation.x = -0.15;
          rig.rightElbow.rotation.x = c.hasCup ? -0.58 : -0.15;
        }
        rig.headGroup.rotation.y = c.lookYaw;
      }
    }

    // Animate 46 instanced chonky Montreal squirrels (distance-culled to 135m, zero per-frame allocations)
    let closestSquirrel: SquirrelAgent | null = null;
    let closestSquirrelDist = 22;
    let closestChitterSquirrel: SquirrelAgent | null = null;
    let closestChitterDist = SQUIRREL_CHITTER_RADIUS_M;
    const canChitter =
      Boolean(onSquirrelChitter) &&
      listenerAltitudeM < 45 &&
      now - this.lastSquirrelChitterAt > 4_800;

    let greyDirty = false;
    let blackDirty = false;
    let bagelDirty = false;
    let shadowDirty = false;

    for (let i = 0; i < this.squirrels.length; i++) {
      const s = this.squirrels[i];
      if (s.chatterAnimTimer > 0) {
        s.chatterAnimTimer = Math.max(0, s.chatterAnimTimer - dt);
      }

      const riderDist = Math.hypot(s.currX - riderX, s.currZ - riderZ);
      const listenerDist =
        lx === riderX && lz === riderZ
          ? riderDist
          : Math.hypot(s.currX - lx, s.currZ - lz);

      if (Math.min(riderDist, listenerDist) > SQUIRREL_ANIM_CULL_RADIUS_M) {
        continue;
      }

      const staring = riderDist < 16;
      s.waddleBlend += ((staring ? 0 : 1) - s.waddleBlend) * Math.min(1, dt * 7);

      // Bounded park-edge XZ hop/scampering (freezes cleanly in place when staring down cyclist!)
      s.scamperClock += dt * 0.65 * s.waddleBlend;
      const u = ((s.scamperClock % 8.0) + 8.0) % 8.0;

      let currX = s.baseX;
      let currZ = s.baseZ;
      let hop = 0;
      let bodyPitchX = 0;
      let bodyRollZ = 0;
      let isMoving = false;
      let moveDir = 1;

      if (s.scamperRadius > 0) {
        let offset: number;
        let burstPhase = 0;
        if (u < 1.4) {
          burstPhase = u / 1.4;
          const smooth = burstPhase * burstPhase * (3 - 2 * burstPhase);
          offset = (-1 + 2 * smooth) * s.scamperRadius;
          isMoving = true;
          moveDir = 1;
        } else if (u < 4.0) {
          offset = s.scamperRadius;
        } else if (u < 5.4) {
          burstPhase = (u - 4.0) / 1.4;
          const smooth = burstPhase * burstPhase * (3 - 2 * burstPhase);
          offset = (1 - 2 * smooth) * s.scamperRadius;
          isMoving = true;
          moveDir = -1;
        } else {
          offset = -s.scamperRadius;
        }

        currX = s.baseX + Math.cos(s.scamperAngle) * offset;
        currZ = s.baseZ + Math.sin(s.scamperAngle) * offset;

        if (isMoving) {
          const burstEnv = Math.sin(burstPhase * Math.PI);
          hop = Math.abs(Math.sin(burstPhase * Math.PI * 3.0)) * 0.16 * burstEnv * s.waddleBlend;
          bodyPitchX = Math.cos(burstPhase * Math.PI * 3.0) * 0.14 * burstEnv * s.waddleBlend;
          bodyRollZ = Math.sin(burstPhase * Math.PI * 3.0) * 0.075 * burstEnv * s.waddleBlend;
        }
      } else {
        // Anchored on canal stone coping / narrow Old Montreal sidewalk: lively hop-in-place
        hop = Math.abs(Math.sin(t * 2.6 + s.phase)) * 0.08 * s.waddleBlend;
        bodyRollZ = Math.sin(t * 2.6 + s.phase) * 0.07 * s.waddleBlend;
      }

      s.currX = currX;
      s.currZ = currZ;

      const groundY =
        s.surface === 'coping'
          ? s.copingTopY
          : this.terrain.getHeight(currX, currZ) + s.yOffset;

      // Fearless r/montreal stare-down vs travel heading vs alert scanning
      let targetYaw: number;
      if (staring) {
        targetYaw = Math.atan2(riderX - currX, riderZ - currZ);
      } else if (isMoving && s.scamperRadius > 0) {
        targetYaw = Math.atan2(
          Math.cos(s.scamperAngle) * moveDir,
          Math.sin(s.scamperAngle) * moveDir,
        );
      } else {
        targetYaw = s.baseRotY + Math.sin(t * 0.55 + s.phase) * 0.45;
      }
      const yawDiff = Math.atan2(
        Math.sin(targetYaw - s.currentRotY),
        Math.cos(targetYaw - s.currentRotY),
      );
      s.currentRotY += yawDiff * Math.min(1, dt * (staring ? 8 : isMoving ? 6 : 2.5));

      // Bushy tail flick & curious head tilt (boosted energetically during squirrel chitter!)
      const chattering = s.chatterAnimTimer > 0;
      const tailFlick = chattering
        ? Math.sin(t * 9.5 + s.phase) * 0.34
        : Math.sin(t * 4.5 + s.phase) * 0.16 * (staring ? 1.3 : 1.0);
      const tailRoll = Math.cos(t * (chattering ? 6.8 : 3.1) + s.phase) * (chattering ? 0.13 : 0.07);

      const headPitchX =
        (staring ? -0.15 : 0.04) + (chattering ? Math.sin(t * 28 + s.phase) * 0.12 : 0);
      const headRollZ = Math.sin(t * (staring ? 2.1 : 1.3) + s.phase) * (staring ? 0.08 : 0.06);

      this.writeSquirrelInstanceMatrices(
        s,
        currX,
        groundY,
        currZ,
        hop,
        bodyPitchX,
        bodyRollZ,
        headPitchX,
        headRollZ,
        tailFlick,
        tailRoll,
      );

      if (s.morph === 'grey') greyDirty = true;
      else blackDirty = true;
      if (s.bagelIdx >= 0) bagelDirty = true;
      shadowDirty = true;

      const updatedRiderDist = Math.hypot(currX - riderX, currZ - riderZ);
      if (updatedRiderDist < closestSquirrelDist && now > s.cooldownUntil) {
        closestSquirrelDist = updatedRiderDist;
        closestSquirrel = s;
      }

      if (canChitter && now > s.chatterCooldownUntil) {
        const updatedListenerDist =
          lx === riderX && lz === riderZ
            ? updatedRiderDist
            : Math.hypot(currX - lx, currZ - lz);
        if (updatedListenerDist < closestChitterDist) {
          closestChitterDist = updatedListenerDist;
          closestChitterSquirrel = s;
        }
      }
    }

    const sqA = this.squirrelAssets;
    if (greyDirty) {
      sqA.greyBodyInst.instanceMatrix.needsUpdate = true;
      sqA.greyHeadInst.instanceMatrix.needsUpdate = true;
      sqA.greyTailInst.instanceMatrix.needsUpdate = true;
    }
    if (blackDirty) {
      sqA.blackBodyInst.instanceMatrix.needsUpdate = true;
      sqA.blackHeadInst.instanceMatrix.needsUpdate = true;
      sqA.blackTailInst.instanceMatrix.needsUpdate = true;
    }
    if (bagelDirty) {
      sqA.bagelInst.instanceMatrix.needsUpdate = true;
    }
    if (shadowDirty) {
      sqA.shadowInst.instanceMatrix.needsUpdate = true;
    }

    // Trigger spatial squirrel chitter audio cue within 18m (independent of speech-bubble throttling)
    if (closestChitterSquirrel && onSquirrelChitter) {
      closestChitterSquirrel.chatterCooldownUntil = now + 22_000;
      closestChitterSquirrel.chatterAnimTimer = 0.55;
      this.lastSquirrelChitterAt = now;
      onSquirrelChitter({
        id: closestChitterSquirrel.id,
        x: closestChitterSquirrel.currX,
        z: closestChitterSquirrel.currZ,
        distM: closestChitterDist,
        pan: computeStereoPan(
          lx,
          lz,
          listenerHeadingRad,
          closestChitterSquirrel.currX,
          closestChitterSquirrel.currZ,
          0.7,
        ),
        hasBagel: closestChitterSquirrel.hasBagel,
        excited: closestChitterSquirrel.hasBagel || closestChitterDist < 9,
      });
    }

    // Unprompted squirrel quote spam disabled (cute animations + spatial chitter audio remain!)
    void closestSquirrel;

    // Animate vibrant nightlife, conference, canal & Tam-Tams crowd clusters (with distance culling)
    for (const c of this.crowd) {
      const dx = c.baseX - crowdRefX;
      const dz = c.baseZ - crowdRefZ;
      const distSq = dx * dx + dz * dz;
      const visible = distSq <= 135 * 135;
      if (!visible) {
        if (c.rig) c.rig.group.visible = false;
        continue;
      }
      const dist = Math.sqrt(distSq);

      if (bellJustRung && dist < 24) {
        c.waveTimer = 2.4;
      } else if (
        !triggered &&
        dist < 10.0 &&
        c.waveTimer <= 0 &&
        now >= this.nextFriendlyGreetingAt &&
        Math.random() < 0.35
      ) {
        c.waveTimer = 2.8;
        this.nextFriendlyGreetingAt = now + 28000 + Math.random() * 20000;
        const pool = isSnowing
          ? SNOW_LINES
          : isRaining
            ? RAIN_LINES
            : isNight
              ? WARM_NIGHT_LINES
              : WARM_CHATTER_LINES;
        triggered = emitBubble(pool, 'pedestrian');
      }

      const waving = c.waveTimer > 0;
      let lookYaw = 0;
      let nod = 0;
      let sipLift = 0;

      if (waving) {
        c.waveTimer = Math.max(0, c.waveTimer - dt);
        const faceRider = Math.atan2(riderX - c.baseX, riderZ - c.baseZ);
        const diff = Math.atan2(Math.sin(faceRider - c.currentRotY), Math.cos(faceRider - c.currentRotY));
        c.currentRotY += diff * Math.min(1, dt * 6);
        lookYaw = Math.sin(now * 0.008 + c.phase) * 0.1;
        nod = -0.04;
      } else {
        const backDiff = Math.atan2(Math.sin(c.baseRotY - c.currentRotY), Math.cos(c.baseRotY - c.currentRotY));
        c.currentRotY += backDiff * Math.min(1, dt * 3);

        const cyclistDist = Math.hypot(riderX - c.baseX, riderZ - c.baseZ);
        let cyclistGlanceYaw = 0;
        if (cyclistDist < 17 && speedKmh > 2) {
          const rel = Math.atan2(riderX - c.baseX, riderZ - c.baseZ) - c.currentRotY;
          const clampedRel = Math.max(-0.55, Math.min(0.55, Math.atan2(Math.sin(rel), Math.cos(rel))));
          const glanceBlend = Math.max(0, Math.sin(t * 0.7 + c.phase)) * (1 - cyclistDist / 17);
          cyclistGlanceYaw = clampedRel * glanceBlend;
        }
        if (c.hasCup && !c.hasDrum) {
          const sipCycle = ((t * 0.16 + c.phase * 0.37) % 1 + 1) % 1;
          if (sipCycle > 0.76 && sipCycle < 0.94) {
            sipLift = Math.sin(((sipCycle - 0.76) / 0.18) * Math.PI);
          }
        }
        lookYaw = Math.sin(t * 1.1 + c.phase) * 0.16 + cyclistGlanceYaw;
        nod = Math.sin(t * 2.4 + c.phase) * 0.04 - sipLift * 0.14;
      }

      let submitted = false;
      if (useMakeHuman && !c.hasDrum) {
        submitted = this.makeHumanCrowd.submitPerson({
          x: c.baseX,
          y: c.baseY,
          z: c.baseZ,
          yaw: c.currentRotY,
          seed: c.seed,
          walkPhase: 0,
          speedMs: 0,
          sitting: false,
          waving,
          hasCup: c.hasCup,
          plateauStyle: c.plateauStyle,
          lookYaw,
          nod,
          sip: sipLift,
        });
      }

      if (submitted) {
        if (c.rig) c.rig.group.visible = false;
        continue;
      }

      const rig = this.ensureCrowdRig(c);
      rig.group.visible = true;
      const showTuque = isSnowing || rig.alwaysTuque;
      rig.tuque.visible = showTuque;
      if (rig.cap) rig.cap.visible = !showTuque;
      if (rig.hairHidesUnderHat) rig.hair.visible = !showTuque && !rig.cap;

      const breath = Math.sin(t * 2.0 + c.phase) * 0.008;
      rig.upperBody.position.y = 0.8 + breath;
      rig.pelvisMesh.position.y = 0.8 + breath;
      rig.group.rotation.y = c.currentRotY;

      if (waving) {
        rig.upperBody.rotation.z = 0;
        rig.headGroup.rotation.y = lookYaw;
        rig.headGroup.rotation.x = nod;
        rig.rightShoulder.rotation.x = -2.2 + Math.sin(now * 0.022 + c.phase) * 0.32;
        rig.rightElbow.rotation.x = -0.35;
        rig.leftShoulder.rotation.x = c.hasCup ? -0.35 : -0.15;
        rig.leftElbow.rotation.x = c.hasCup ? -0.58 : -0.22;
        continue;
      }

      const shiftYaw = Math.sin(t * 0.65 + c.phase * 1.3) * 0.11;
      rig.upperBody.rotation.y = shiftYaw;

      if (c.theme === 'festival' || c.theme === 'nightlife') {
        const groove = Math.sin(t * 4.2 + c.phase);
        rig.upperBody.rotation.z = groove * 0.065;
        rig.upperBody.position.y = 0.8 + Math.abs(groove) * 0.018 + breath;
        rig.headGroup.rotation.x = Math.abs(groove) * 0.08 - sipLift * 0.14;
        rig.headGroup.rotation.y = groove * 0.14 + (lookYaw - Math.sin(t * 1.1 + c.phase) * 0.16);
        rig.rightShoulder.rotation.x = -0.78 - Math.abs(groove) * 0.45;
        rig.rightElbow.rotation.x = -0.65;
        rig.leftShoulder.rotation.x = c.hasCup ? -0.35 + groove * 0.08 - sipLift * 0.62 : -0.4 + groove * 0.28;
        rig.leftElbow.rotation.x = c.hasCup ? -0.58 - sipLift * 0.68 : -0.5;
      } else if (c.theme === 'tamtams') {
        const beat = Math.sin(t * 5.2 + c.phase);
        rig.upperBody.rotation.z = Math.sin(t * 2.6 + c.phase) * 0.055;
        rig.headGroup.rotation.x = Math.abs(beat) * 0.09 - sipLift * 0.14;
        rig.headGroup.rotation.y = Math.sin(t * 1.3 + c.phase) * 0.16 + (lookYaw - Math.sin(t * 1.1 + c.phase) * 0.16);
        if (c.hasDrum) {
          rig.leftShoulder.rotation.x = -0.65 + beat * 0.22;
          rig.leftElbow.rotation.x = -0.65;
          rig.rightShoulder.rotation.x = -0.65 - beat * 0.22;
          rig.rightElbow.rotation.x = -0.65;
        } else {
          rig.rightShoulder.rotation.x = -0.62 + beat * 0.3;
          rig.rightElbow.rotation.x = -0.5;
          rig.leftShoulder.rotation.x = c.hasCup ? -0.35 - sipLift * 0.62 : -0.36 - beat * 0.2;
          rig.leftElbow.rotation.x = c.hasCup ? -0.58 - sipLift * 0.68 : -0.4;
        }
      } else if (c.theme === 'conference') {
        const talk = Math.sin(t * 2.8 + c.phase);
        rig.upperBody.rotation.z = Math.sin(t * 1.4 + c.phase) * 0.025;
        rig.headGroup.rotation.y = Math.sin(t * 1.6 + c.phase) * 0.18 + (lookYaw - Math.sin(t * 1.1 + c.phase) * 0.16);
        rig.headGroup.rotation.x = Math.sin(t * 3.2 + c.phase) * 0.04 - sipLift * 0.14;
        rig.rightShoulder.rotation.x = -0.45 + talk * 0.24;
        rig.rightElbow.rotation.x = -0.62;
        rig.leftShoulder.rotation.x = c.hasCup ? -0.35 - sipLift * 0.62 : -0.12 + talk * 0.08;
        rig.leftElbow.rotation.x = c.hasCup ? -0.58 - sipLift * 0.68 : -0.26;
      } else {
        const sway = Math.sin(t * 1.7 + c.phase);
        rig.upperBody.rotation.z = sway * 0.03;
        rig.headGroup.rotation.y = Math.sin(t * 0.9 + c.phase) * 0.2 + (lookYaw - Math.sin(t * 1.1 + c.phase) * 0.16);
        rig.headGroup.rotation.x = sway * 0.03 - sipLift * 0.14;
        rig.rightShoulder.rotation.x = -0.22 + sway * 0.16;
        rig.rightElbow.rotation.x = -0.34;
        rig.leftShoulder.rotation.x = c.hasCup ? -0.35 + sway * 0.06 - sipLift * 0.62 : -0.15;
        rig.leftElbow.rotation.x = c.hasCup ? -0.58 - sipLift * 0.68 : -0.25;
      }
    }

    // Animate seated lounging locals (distance-culled, lazy fallback rigs) & companion dogs
    for (const s of this.seated) {
      const distSq = (s.baseX - crowdRefX) ** 2 + (s.baseZ - crowdRefZ) ** 2;
      const visible = distSq <= 140 * 140;
      if (!visible) {
        if (s.rig) s.rig.group.visible = false;
        if (s.dog) s.dog.group.visible = false;
        continue;
      }

      if (bellJustRung && distSq < 22 * 22) {
        s.waveTimer = 2.4;
      }
      const waving = s.waveTimer > 0;
      let sipLift = 0;
      let lookYaw = 0;
      let nod = 0;

      if (waving) {
        s.waveTimer = Math.max(0, s.waveTimer - dt);
        const rel = Math.atan2(riderX - s.baseX, riderZ - s.baseZ) - s.baseRotY;
        const clampedRel = Math.max(-0.7, Math.min(0.7, Math.atan2(Math.sin(rel), Math.cos(rel))));
        lookYaw = clampedRel + Math.sin(t * 2 + s.phase) * 0.1;
        nod = -0.05;
      } else {
        if (s.hasCup) {
          const sipCycle = ((t * 0.15 + s.phase * 0.41) % 1 + 1) % 1;
          if (sipCycle > 0.72 && sipCycle < 0.92) {
            sipLift = Math.sin(((sipCycle - 0.72) / 0.2) * Math.PI);
          }
        }
        const cyclistDist = Math.hypot(riderX - s.baseX, riderZ - s.baseZ);
        let cyclistGlance = 0;
        if (cyclistDist < 15 && speedKmh > 2) {
          const rel = Math.atan2(riderX - s.baseX, riderZ - s.baseZ) - s.baseRotY;
          const clampedRel = Math.max(-0.52, Math.min(0.52, Math.atan2(Math.sin(rel), Math.cos(rel))));
          cyclistGlance = clampedRel * Math.max(0, Math.sin(t * 0.8 + s.phase)) * (1 - cyclistDist / 15);
        }
        lookYaw = Math.sin(t * 0.7 + s.phase) * 0.18 + cyclistGlance;
        nod =
          s.poseVariant === 0
            ? 0.24 + Math.sin(t * 1.4 + s.phase) * 0.04
            : Math.sin(t * 0.9 + s.phase) * 0.03 - sipLift * 0.15;
      }

      let submitted = false;
      if (useMakeHuman) {
        submitted = this.makeHumanCrowd.submitPerson({
          x: s.baseX,
          y: s.baseY,
          z: s.baseZ,
          yaw: s.baseRotY,
          seed: s.seed,
          walkPhase: 0,
          speedMs: 0,
          sitting: true,
          waving,
          hasPhone: s.hasPhone,
          hasCup: s.hasCup,
          plateauStyle: s.plateauStyle,
          lookYaw,
          nod,
          sip: sipLift,
        });
      }

      if (submitted) {
        if (s.rig) s.rig.group.visible = false;
      } else {
        const rig = this.ensureSeatedRig(s);
        rig.group.visible = true;
        const showTuque = isSnowing || rig.alwaysTuque;
        rig.tuque.visible = showTuque;
        if (rig.cap) rig.cap.visible = !showTuque;
        if (rig.hairHidesUnderHat) rig.hair.visible = !showTuque && !rig.cap;

        const breath = Math.sin(t * 1.8 + s.phase) * 0.006;
        rig.upperBody.position.y = 0.47 + breath;
        rig.upperBody.rotation.y = Math.sin(t * 0.48 + s.phase) * 0.08;
        rig.upperBody.rotation.z = Math.sin(t * 0.62 + s.phase * 0.8) * 0.024;

        if (waving) {
          rig.rightShoulder.rotation.x = -2.0 + Math.sin(now * 0.018 + s.phase) * 0.28;
          rig.rightElbow.rotation.x = -0.35;
        } else if (s.hasCup) {
          rig.leftShoulder.rotation.x = -0.42 - sipLift * 0.56;
          rig.leftElbow.rotation.x = -0.85 - sipLift * 0.42;
        } else if (s.poseVariant === 2) {
          rig.rightShoulder.rotation.x = -0.48 + Math.sin(t * 2.1 + s.phase) * 0.08;
        }
        rig.headGroup.rotation.y = lookYaw;
        rig.headGroup.rotation.x = nod;
      }

      if (s.dog) {
        s.dog.group.visible = true;
        this.proceduralDogs.animate(s.dog, t * 2.2 + s.phase, 0, true);
      }
    }

    if (useMakeHuman) {
      this.makeHumanCrowd.endFrame();
    }

    // Animate playful park & plaza dogs with speed-locked trot (0.55 m/cycle -> radians).
    for (const pd of this.parkDogs) {
      const distSq = (pd.centerX - crowdRefX) ** 2 + (pd.centerZ - crowdRefZ) ** 2;
      const visible = distSq <= 140 * 140;
      pd.dog.group.visible = visible;
      if (!visible) continue;
      if (pd.seated || pd.orbitR <= 0) {
        this.proceduralDogs.animate(pd.dog, t * 2.4 + pd.phase, 0, true);
      } else {
        const ang = t * pd.speed + pd.phase;
        const steer = this.crowdSteering.getOffset(pd.id);
        let x = pd.centerX + Math.cos(ang) * pd.orbitR + steer.dx;
        let z = pd.centerZ + Math.sin(ang) * pd.orbitR + steer.dz;
        if (isInOldPortWater(x, z, this.terrain.getHeight(x, z))) {
          x = pd.centerX + Math.cos(ang) * pd.orbitR;
          z = pd.centerZ + Math.sin(ang) * pd.orbitR;
        }
        const dogSpeed = pd.orbitR * pd.speed;
        const stepPhase = ((t * dogSpeed) / 0.55) * Math.PI * 2 + pd.phase;
        pd.dog.group.position.set(x, pd.baseY, z);
        pd.dog.group.rotation.y = Math.atan2(-Math.sin(ang), Math.cos(ang));
        this.proceduralDogs.animate(pd.dog, stepPhase, Math.min(1, dogSpeed / 1.2), false);
      }
    }

    // Unprompted ambient quote popups (cultural hotspots, cones, hill shouts) disabled
    // so the screen stays clean and peaceful except for rare friendly Canadian greetings!
    void gradePct;
    return triggered;
  }

  /**
   * Check whether the rider is currently close to a vibrant Montreal street mural!
   */
  isNearMural(riderX: number, riderZ: number): boolean {
    for (let i = 0; i < HERO_MURALS.length; i++) {
      const hm = HERO_MURALS[i];
      if (Math.hypot(hm.x - riderX, hm.z - riderZ) < 28) {
        return true;
      }
    }
    for (const meshes of this.chunkMuralMeshes.values()) {
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        if (Math.hypot(m.position.x - riderX, m.position.z - riderZ) < 28) {
          return true;
        }
      }
    }
    return false;
  }

  dispose(): void {
    // Dispose merged hero mural geometries + chunk mural plane geometries
    for (const child of [...this.muralGroup.children]) {
      this.muralGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    this.chunkMuralMeshes.clear();

    for (const m of this.muralMats) {
      m.map?.dispose();
      m.dispose();
    }

    // Dispose realistic humans, crowd bridge, procedural dogs, steering, benches & crossers
    this.makeHumanCrowd.dispose();
    this.proceduralDogs.dispose();
    this.crowdSteering.dispose();
    this.humanLib.dispose();
    this.benchStoneMat.dispose();
    this.benchWoodMat.dispose();
    const benchGeos = new Set<THREE.BufferGeometry>();
    this.benchGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) benchGeos.add(obj.geometry);
    });
    for (const g of benchGeos) g.dispose();
    this.benchGroup.clear();
    this.seated = [];
    this.seatedGroup.clear();
    this.parkDogs = [];
    this.parkDogGroup.clear();
    this.peds = [];
    this.pedGroup.clear();
    this.crossers = [];
    this.crosserGroup.clear();
    this.crossingPosBuf.length = 0;
    this.steeringSyncBuf.length = 0;
    this.pairLeaderMap.clear();
    this.pairSteeringSet.clear();

    // Dispose all 8 squirrel InstancedMeshes, merged geometries, materials & textures
    const sq = this.squirrelAssets;
    sq.greyBodyInst.dispose();
    sq.blackBodyInst.dispose();
    sq.greyHeadInst.dispose();
    sq.blackHeadInst.dispose();
    sq.greyTailInst.dispose();
    sq.blackTailInst.dispose();
    sq.bagelInst.dispose();
    sq.shadowInst.dispose();
    sq.greyBodyGeo.dispose();
    sq.blackBodyGeo.dispose();
    sq.greyHeadGeo.dispose();
    sq.blackHeadGeo.dispose();
    sq.greyTailGeo.dispose();
    sq.blackTailGeo.dispose();
    sq.bagelGeo.dispose();
    sq.shadowGeo.dispose();
    sq.greyBodyMat.dispose();
    sq.blackBodyMat.dispose();
    sq.greyHeadMat.dispose();
    sq.blackHeadMat.dispose();
    sq.greyTailMat.dispose();
    sq.blackTailMat.dispose();
    sq.bagelTex.dispose();
    sq.bagelMat.dispose();
    sq.shadowTex.dispose();
    sq.shadowMat.dispose();
    this.squirrels = [];
    this.squirrelGroup.clear();

    // Dispose shared crowd accessory geometries & materials
    const sc = this.sharedCrowd;
    sc.lanyardGeo.dispose();
    sc.badgeGeo.dispose();
    sc.toteGeo.dispose();
    sc.toteStrapGeo.dispose();
    sc.drumBodyGeo.dispose();
    sc.drumHeadGeo.dispose();
    for (const m of sc.lanyardMats) m.dispose();
    sc.badgeMat.dispose();
    for (const m of sc.toteMats) m.dispose();
    sc.drumMat.dispose();
    sc.drumHeadMat.dispose();
    this.crowd = [];
    this.crowdGroup.clear();

    // Dispose orange cone InstancedMesh geometries & materials
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposeGroup = (group: THREE.Group): void => {
      group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat && !disposedMats.has(mat)) {
              disposedMats.add(mat);
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.map?.dispose();
              }
              mat.dispose();
            }
          }
        }
      });
      group.clear();
    };
    disposeGroup(this.coneGroup);
  }
}
