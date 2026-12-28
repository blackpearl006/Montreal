import * as THREE from 'three';
import { isInOldPortWater, sampleOldPortSurfaceY } from './oldPort';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import { sampleLachineCanalCopingY } from './lachineCanal';
import { computeStereoPan } from './ambientZones';
import { loadPbrMaps, type PbrMapSet } from './textures';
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
  id?: string;
  title?: string;
  address?: string;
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

/** Warm, polite bilingual Montréal bell greetings. */
const WARM_BELL_LINES: [string, string][] = [
  ['Bonjour! Merci pour la p’tite clochette — bonne journée!', 'Bonjour! Thanks for the polite little bell — have a wonderful day!'],
  ['Salut! Oh pardon, passez devant — profitez bien de votre balade!', 'Hi there! Excuse me, go right ahead — enjoy your ride today!'],
  ['Salut voisin! Belle journée pour rouler à Montréal!', 'Hey neighbour! What a lovely day to explore Montreal!'],
  ['Bonjour! Bienvenue dans le quartier — merci et bonne route!', 'Bonjour! Welcome to the neighbourhood — thanks and safe travels!'],
  ['Allô! Magnifique journée, prenez bien soin de vous!', 'Hello! Gorgeous day out — take good care!'],
];

/** Warm, polite bilingual Montréal neighborhood greetings. */
const WARM_CHATTER_LINES: [string, string][] = [
  ['Bonjour! Belle journée pour profiter de Montréal!', 'Bonjour! Lovely day to enjoy Montreal!'],
  ['Salut! N’hésite pas si tu cherches un bon café ou des bagels chauds!', 'Hi! Let me know if you’re looking for a great café or warm bagels!'],
  ['Allô voisin! Bonne route et profite bien du beau temps!', 'Hey neighbour! Safe travels and enjoy the lovely weather!'],
  ['Bienvenue à Montréal! Merci de votre sourire aujourd’hui!', 'Welcome to Montreal! Thanks for the friendly smile today!'],
  ['Salut! Quelle belle journée dans le quartier, merci!', 'Hi there! What a beautiful day in the neighbourhood, thanks!'],
  ['Bonjour! Belle journée, hein? Profite de chaque instant!', 'Bonjour! Beautiful day out, eh? Enjoy every moment!'],
];

const SNOW_LINES: [string, string][] = [
  ['Bonjour! Bravo dans la neige — prends un bon chocolat chaud après!', 'Bonjour! Way to brave the snow — treat yourself to a hot cocoa after!'],
  ['Salut! Fais bien attention sur la neige, belle journée d’hiver!', 'Hi there! Stay safe on the snowy paths, lovely winter day!'],
  ['Merci de sourire même l’hiver — bonne balade!', 'Thanks for smiling even in winter — enjoy the ride!'],
];

const RAIN_LINES: [string, string][] = [
  ['Bonjour! Prends soin de toi sous la pluie — bonne route!', 'Bonjour! Stay dry out there — safe travels around town!'],
  ['Salut! Un bon café chaud t’attend sûrement bientôt!', 'Hi! Hope a cozy warm coffee is waiting for you soon!'],
  ['Merci et bonne journée malgré la pluie, voisin!', 'Thanks and have a lovely day despite the rain, neighbour!'],
];

/** Warm bilingual evening greetings. */
const WARM_NIGHT_LINES: [string, string][] = [
  ['Bonsoir voisin! Rentre en sécurité, Montréal brille ce soir!', 'Good evening neighbour! Get home safe — Montreal shines tonight!'],
  ['Belle balade de soir! Passe une douce soirée!', 'Lovely evening ride! Wishing you a peaceful night!'],
  ['Salut! Profite bien de la belle soirée à Montréal!', 'Hi! Hope you’re enjoying this lovely evening in Montreal!'],
];

/**
 * 15 park-only Montreal squirrel spots (Mount Royal, McGill Lower Field, Parc Jeanne-Mance,
 * Parc La Fontaine & Lachine Canal emerald banks — zero downtown sidewalk squirrels).
 */
export const SQUIRREL_SPOTS: readonly SquirrelSpotDef[] = [
  // Lachine Canal emerald banks (right on the emerald grass strip beside the bike path!)
  { x: 704.2, z: 1694.8, morph: 'grey', hasBagel: true, scale: 1.62, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.65 },
  { x: 710.6, z: 1686.0, morph: 'grey', hasBagel: true, scale: 1.58, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 724.0, z: 1677.3, morph: 'black', hasBagel: false, scale: 1.52, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 576.0, z: 1780.0, morph: 'black', hasBagel: false, scale: 1.52, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.9 },
  { x: 476.7, z: 1856.1, morph: 'black', hasBagel: false, scale: 1.52, surface: 'park', yOffset: 0.06, scamperRadius: 0.9 },

  // Mount Royal Chemin Olmsted & Belvédère Kondiaronk park edges (including foreground bagel duo!)
  { x: -1099.5, z: -869.0, morph: 'grey', hasBagel: true, scale: 1.62, surface: 'park', yOffset: 0.06, scamperRadius: 0.7 },
  { x: -1094.2, z: -867.8, morph: 'black', hasBagel: false, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1122.9, z: -903.6, morph: 'grey', hasBagel: true, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1141.1, z: -907.4, morph: 'black', hasBagel: false, scale: 1.52, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1495.0, z: 173.0, morph: 'grey', hasBagel: false, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },

  // Iconic bold McGill University Lower Field campus squirrels (on the lawns past Roddick Gates!)
  { x: -545.5, z: 126.5, morph: 'grey', hasBagel: true, scale: 1.62, surface: 'park', yOffset: 0.06, scamperRadius: 0.75 },
  { x: -543.0, z: 112.5, morph: 'black', hasBagel: false, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 0.85 },

  // Parc Jeanne-Mance & Parc La Fontaine
  { x: -1420.0, z: -1095.0, morph: 'grey', hasBagel: true, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -1465.0, z: -1125.0, morph: 'black', hasBagel: false, scale: 1.52, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -190.0, z: -2380.0, morph: 'black', hasBagel: true, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 1.2 },
];

/**
 * 11 ray-verified, unoccluded real-address Montréal murals snapped +0.26 m outside
 * actual Overture building walls:
 * - Tower of Songs (Leonard Cohen, El Mac & Gene Pendon, 2017) on the real 21-storey tower at 1420 Rue Crescent
 * - Leonard Cohen Plateau Mural (Kevin Ledo, 2017) on the real 9-storey Cooper Building at 53 Rue Napoléon / Boul. Saint-Laurent
 * - 9 curated MURAL Festival & MU Montréal fine-art murals along Boul. Saint-Laurent, Plateau, and Downtown
 */
export const HERO_MURALS: readonly HeroMuralDef[] = [
  // 1. Tower of Songs — Leonard Cohen (El Mac & Gene Pendon, MU 2017, 21-storey tower -2_1 b[351], H=70.2m, north gable facing Mount Royal)
  {
    id: 'mural-tower-of-songs',
    title: 'Tower of Songs — Leonard Cohen',
    address: '1420 Rue Crescent',
    x: -676.33,
    z: 844.74,
    rotY: -2.1616,
    w: 18.2,
    h: 48.0,
    baseOffsetY: 18.0,
    matIdx: 0,
  },
  // 2. Leonard Cohen Plateau Mural (Kevin Ledo, MURAL Festival 2017, 9-storey Cooper Building -2_-3 b[17], H=32.2m, facing Boul. Saint-Laurent)
  {
    id: 'mural-cohen-plateau',
    title: 'Leonard Cohen — Plateau Mural',
    address: '53 Rue Napoléon / Boul. Saint-Laurent',
    x: -823.65,
    z: -1299.11,
    rotY: -0.5741,
    w: 18.0,
    h: 21.0,
    baseOffsetY: 9.0,
    matIdx: 1,
  },

  // === BOULEVARD SAINT-LAURENT MURAL FESTIVAL CORRIDOR (Sherbrooke -> Mont-Royal) ===
  // 3. Chromadynamica (Felipe Pantone tribute, 3527 Boul. Saint-Laurent, -1_-2 b[381], H=10.4m)
  {
    id: 'mural-chromadynamica',
    title: 'Chromadynamica',
    address: '3527 Boul. Saint-Laurent',
    x: -241.13,
    z: -928.3,
    rotY: -0.5641,
    w: 10.2,
    h: 6.2,
    baseOffsetY: 4.1,
    matIdx: 4,
  },
  // 4. Mythologie Urbaine (PichiAvo tribute, 3574 Boul. Saint-Laurent, -1_-2 b[353], H=15.5m)
  {
    id: 'mural-pichiavo-st-laurent',
    title: 'Mythologie Urbaine',
    address: '3574 Boul. Saint-Laurent',
    x: -268.49,
    z: -920.74,
    rotY: 2.5753,
    w: 17.6,
    h: 10.6,
    baseOffsetY: 4.2,
    matIdx: 3,
  },
  // 5. La Muse du Boulevard (Miss Van tribute, 3579 Boul. Saint-Laurent, -1_-2 b[163], H=17.5m)
  {
    id: 'mural-miss-van-st-laurent',
    title: 'La Muse du Boulevard',
    address: '3579 Boul. Saint-Laurent',
    x: -317.75,
    z: -976.22,
    rotY: -0.564,
    w: 17.6,
    h: 12.2,
    baseOffsetY: 4.5,
    matIdx: 5,
  },
  // 6. Jardin Boréal (MURAL Festival, 3711 Boul. Saint-Laurent / Av. des Pins, -1_-2 b[649], H=10.5m)
  {
    id: 'mural-jardin-boreal',
    title: 'Jardin Boréal',
    address: '3711 Boul. Saint-Laurent',
    x: -507.7,
    z: -1135.53,
    rotY: 2.5536,
    w: 15.0,
    h: 6.0,
    baseOffsetY: 4.2,
    matIdx: 2,
  },
  // 7. L’Envol Boréal (MURAL Festival, 4050 Boul. Saint-Laurent / Av. Duluth, -2_-3 b[185], H=28.8m)
  {
    id: 'mural-envol-duluth',
    title: 'L’Envol Boréal',
    address: '4050 Boul. Saint-Laurent',
    x: -912.52,
    z: -1300.9,
    rotY: 0.9913,
    w: 18.0,
    h: 19.0,
    baseOffsetY: 6.0,
    matIdx: 6,
  },
  // 8. Harmonie de la Main (MURAL Festival, 4200 Boul. Saint-Laurent / Rue Rachel, -2_-3 b[238], H=16.2m)
  {
    id: 'mural-harmonie-rachel',
    title: 'Harmonie de la Main',
    address: '4200 Boul. Saint-Laurent',
    x: -1104.15,
    z: -1457.43,
    rotY: 2.5602,
    w: 18.0,
    h: 11.2,
    baseOffsetY: 4.3,
    matIdx: 7,
  },

  // === DOWNTOWN & PLATEAU MU MONTRÉAL MURALS ===
  // 9. Damier — Hommage à Françoise Sullivan (MU Montréal 2023, 801 Rue Sainte-Catherine Est, 0_-2 b[88], H=18.4m)
  {
    id: 'mural-damier-sullivan',
    title: 'Damier — Hommage à Françoise Sullivan',
    address: '801 Rue Sainte-Catherine Est',
    x: 461.66,
    z: -1001.25,
    rotY: -2.1202,
    w: 16.0,
    h: 13.0,
    baseOffsetY: 4.5,
    matIdx: 4,
  },
  // 10. Reflets du Plateau (MU Montréal, Av. du Mont-Royal Est, -2_-5 b[303], H=13.4m)
  {
    id: 'mural-reflets-plateau',
    title: 'Reflets du Plateau',
    address: 'Avenue du Mont-Royal Est',
    x: -847.75,
    z: -2549.87,
    rotY: -0.5791,
    w: 14.2,
    h: 8.4,
    baseOffsetY: 4.3,
    matIdx: 2,
  },
  // 11. Élan Automne (MU Montréal, Downtown Av. McGill College / Ste-Catherine, -1_0 b[222], H=39.2m)
  {
    id: 'mural-elan-automne',
    title: 'Élan Automne',
    address: 'Avenue McGill College',
    x: -207.06,
    z: 343.13,
    rotY: -0.6027,
    w: 14.8,
    h: 16.0,
    baseOffsetY: 7.5,
    matIdx: 6,
  },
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

/**
 * Sculpted chonky Montréal squirrel builder (Eastern Grey & Montréal Black morphs).
 * Organic Catmull-Rom lofted coat, alpha-cutout fur-fringe fins, cupped pointed ears,
 * glossy eyes, tucked paws, and double-joint S-curve bushy tail adapted from
 * boris-bikes (MIT, `src/models/squirrel.js` & `src/models/red_fox.js`), oriented +Z forward
 * and tailored for chonky Montréal park squirrels clutching wood-fired sesame bagels.
 */
const SQ_CM = 0.0132;
const SQ_SHOULDER_PIVOT: readonly [number, number, number] = [0, 12.6 * SQ_CM, 0.6 * SQ_CM];
const SQ_NECK_PIVOT: readonly [number, number, number] = [0, 16.0 * SQ_CM, 2.1 * SQ_CM];
const SQ_TAIL_BASE_PIVOT: readonly [number, number, number] = [0, 2.2 * SQ_CM, -5.2 * SQ_CM];

const SQ_TAIL_CURVE: readonly [number, number, number, number, number][] = [
  [0, 1.9, -4.2, 1.05, 1.05],
  [0, 2.1, -7.0, 1.55, 1.45],
  [0, 4.7, -9.5, 1.82, 1.66],
  [0, 8.6, -9.9, 1.98, 1.78],
  [0, 12.6, -9.0, 2.02, 1.82],
  [0, 16.6, -8.5, 1.96, 1.76],
  [0, 19.9, -9.6, 1.86, 1.65],
  [0, 21.8, -12.0, 1.6, 1.4],
  [0, 21.4, -14.7, 1.15, 0.98],
  [0, 19.6, -16.2, 0, 0],
];
const SQ_TAIL_CUT = 0.56;

function sqHash(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function sqClamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function sqSmoothstep(a: number, b: number, x: number): number {
  const t = sqClamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function sqSpline(
  pts: readonly [number, number, number, number, number][],
  t: number,
): [number, number, number, number, number] {
  const n = pts.length - 1;
  const q = sqClamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(q));
  const f = q - i;
  const a = pts[Math.max(0, i - 1)];
  const b = pts[i];
  const c = pts[i + 1];
  const d = pts[Math.min(n, i + 2)];
  const out: number[] = [0, 0, 0, 0, 0];
  for (let j = 0; j < 5; j++) {
    out[j] =
      0.5 *
      (2 * b[j] +
        (c[j] - a[j]) * f +
        (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f +
        (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f * f * f);
  }
  return out as [number, number, number, number, number];
}

const SQ_TAIL_TIP_WORLD = sqSpline(SQ_TAIL_CURVE, SQ_TAIL_CUT);
const SQ_TAIL_TIP_REL_PIVOT: readonly [number, number, number] = [
  (SQ_TAIL_TIP_WORLD[0] - 0) * SQ_CM,
  (SQ_TAIL_TIP_WORLD[1] - 2.2) * SQ_CM,
  (SQ_TAIL_TIP_WORLD[2] - -5.2) * SQ_CM,
];

function createSquirrelFurTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([220, 215, 208, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const Y = (v: number) => (1 - v) * H;
  const gCol = (l: number, a = 1) =>
    `rgba(${(l * 255) | 0},${(l * 250) | 0},${(l * 243) | 0},${a})`;

  // Top half (v > 0.5): transparent background for alpha-cutout fur plume; bottom half: solid coat
  x.fillStyle = gCol(0.8, 0.05);
  x.fillRect(0, 0, W, H);
  x.fillStyle = gCol(0.82);
  x.fillRect(0, Y(0.53), W, H);

  const hair = (u: number, v: number, du: number, dv: number, w: number, l0: number, l1: number, l2: number) => {
    for (const o of [-W, 0, W]) {
      const X = u * W + o;
      const X2 = X + du * W;
      const y = Y(v);
      const y2 = Y(v + dv);
      if (Math.max(X, X2) < 0 || Math.min(X, X2) > W) continue;
      const L = Math.hypot(X2 - X, y2 - y) || 1;
      const nx = (-(y2 - y) / L) * w;
      const ny = ((X2 - X) / L) * w;
      const G = x.createLinearGradient(X, y, X2, y2);
      G.addColorStop(0, gCol(l0));
      G.addColorStop(0.55, gCol(l1));
      G.addColorStop(1, gCol(l2));
      x.fillStyle = G;
      x.beginPath();
      x.moveTo(X - nx, y - ny);
      x.quadraticCurveTo(X + (X2 - X) * 0.5 - nx, y + (y2 - y) * 0.42 - ny, X2, y2);
      x.quadraticCurveTo(X + (X2 - X) * 0.5 + nx, y + (y2 - y) * 0.42 + ny, X + nx, y + ny);
      x.fill();
    }
  };

  x.save();
  x.beginPath();
  x.rect(0, Y(0.52), W, H);
  x.clip();
  for (let i = 0; i < 4200; i++) {
    const l = 0.74 + sqHash(i, 3) * 0.3;
    hair(
      sqHash(i, 1),
      sqHash(i, 2) * 0.54 - 0.01,
      0.07 + sqHash(i, 4) * 0.08,
      (sqHash(i, 5) - 0.5) * 0.026,
      1 + sqHash(i, 6) * 0.9,
      l * 0.8,
      l * 0.9,
      Math.min(1, l * 1.05),
    );
  }
  x.restore();

  for (let i = 0; i < 1500; i++) {
    const q = sqHash(i, 11);
    const n = i / 1500;
    const len = 0.47 - n * 0.3 + (q - 0.5) * 0.06;
    hair(
      sqHash(i, 12),
      0.5 + n * 0.06,
      0.07 + sqHash(i, 13) * 0.1,
      len,
      3.2 - n,
      0.72 + q * 0.1,
      n < 0.6 ? 0.42 + q * 0.2 : 0.6 + q * 0.3,
      0.97,
    );
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createSquirrelFurMaterial(furTex: THREE.Texture, roughness: number, key: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: furTex,
    bumpMap: furTex,
    bumpScale: 0.008,
    vertexColors: true,
    roughness,
    metalness: roughness < 0.85 ? 0.05 : 0.01,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => key;
  // Single-sheet fur fins keep coat normal on both faces and softly fade when viewed edge-on
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      )
      .replace(
        '#include <alphatest_fragment>',
        `if (vMapUv.y > 0.505) {
  vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  diffuseColor.a *= smoothstep(0.05, 0.32, abs(dot(fn, normalize(vViewPosition))));
}
#include <alphatest_fragment>`,
      );
  };
  return mat;
}

interface SquirrelCoatBuilder {
  loft: (
    rows: readonly [number, number, number, number, number][],
    n: number,
    seg: number,
    colorFn: (p: THREE.Vector3, a: number, t: number) => THREE.Color,
    opts?: {
      fins?: number;
      h?: number | ((t: number) => number);
      tip?: (p: THREE.Vector3, a: number, t: number, c: THREE.Color) => THREE.Color;
      uu?: number;
      a0?: number;
      flow?: number;
      lean?: number;
      finScale?: (a: number, t: number) => number;
    },
  ) => SquirrelCoatBuilder;
  addSolidMesh: (geo: THREE.BufferGeometry, color: number) => SquirrelCoatBuilder;
  done: (pivotCm?: readonly [number, number, number]) => THREE.BufferGeometry;
}

function makeSquirrelCoatBuilder(): SquirrelCoatBuilder {
  const P: number[] = [];
  const N: number[] = [];
  const C: number[] = [];
  const T: number[] = [];
  const X = new THREE.Vector3(1, 0, 0);

  const push = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, u: number, v: number) => {
    P.push(p.x, p.y, p.z);
    N.push(n.x, n.y, n.z);
    C.push(c.r, c.g, c.b);
    T.push(u, v);
  };

  const builder: SquirrelCoatBuilder = {
    loft(rows, n, seg, colorFn, opts = {}) {
      const fins = opts.fins ?? 0;
      const hOpt = opts.h ?? 0.8;
      const tipFn = opts.tip ?? null;
      const uu = opts.uu ?? 7;
      const a0 = opts.a0 ?? 0;
      const flow = opts.flow ?? 0.35;
      const lean = opts.lean ?? 0;
      const finScale = opts.finScale ?? null;

      const R = Array.from({ length: n }, (_, i) => sqSpline(rows, i / (n - 1)));
      const at = R.map((r) => new THREE.Vector3(r[0], r[1], r[2]));
      const F = R.map((_r, i) => {
        const t = at[Math.min(n - 1, i + 1)].clone().sub(at[Math.max(0, i - 1)]).normalize();
        const sx = X.clone().addScaledVector(t, -t.x).normalize();
        // Flip cross product order vs -Z squirrel so +Z forward keeps outward normals & front belly alignment!
        const sy = sx.clone().cross(t).normalize();
        return { t, sx, sy };
      });
      let sAcc = 0;
      const U = at.map((p, i) => {
        if (i > 0) sAcc += p.distanceTo(at[i - 1]);
        return sAcc / uu;
      });
      const pt = (i: number, a: number) =>
        at[i]
          .clone()
          .addScaledVector(F[i].sx, Math.cos(a) * Math.max(0.001, R[i][3]))
          .addScaledVector(F[i].sy, Math.sin(a) * Math.max(0.001, R[i][4]));
      const nor = (i: number, a: number) => {
        const q = pt(i, a + 0.05).sub(pt(i, a - 0.05));
        const l = pt(Math.min(n - 1, i + 1), a).sub(pt(Math.max(0, i - 1), a));
        const m = l.normalize().cross(q.normalize());
        if (i === 0) m.addScaledVector(F[0].t, -1.5);
        if (i === n - 1) m.addScaledVector(F[i].t, 1.5);
        return m.normalize();
      };
      const vert = (i: number, j: number): [THREE.Vector3, THREE.Vector3, THREE.Color, number, number] => {
        const a = (j / seg) * Math.PI * 2;
        const p = pt(i, a);
        const q = Math.abs((((j / seg) * 2 + 1.5) % 2) - 1);
        return [p, nor(i, a), colorFn(p, a, i / (n - 1)), U[i], 0.03 + q * 0.43];
      };

      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < seg; j++) {
          const a = vert(i, j);
          const b = vert(i, j + 1);
          const c = vert(i + 1, j);
          const d = vert(i + 1, j + 1);
          if (i > 0 || R[0][3] > 0.1) {
            push(...a);
            push(...c);
            push(...b);
          }
          if (i < n - 2 || R[n - 1][3] > 0.1) {
            push(...b);
            push(...c);
            push(...d);
          }
        }
      }

      for (let f = 0; f < fins; f++) {
        const a = a0 + (f / fins) * Math.PI * 2;
        const edge = (i: number) => {
          const nn = nor(i, a);
          const p = pt(i, a);
          const c = colorFn(p, a, i / (n - 1));
          const t = i / (n - 1);
          const baseH = typeof hOpt === 'function' ? hOpt(t) : hOpt * Math.min(1, 2.2 * Math.sin(Math.PI * t));
          const hh = baseH * (finScale ? finScale(a, t) : 1);
          const r = p.clone().addScaledVector(nn, -0.12);
          const o = p
            .clone()
            .addScaledVector(nn, hh * (1 - lean * 0.35 * Math.abs(Math.sin(a))))
            .addScaledVector(F[i].sx, lean * hh * Math.sin(a) * Math.sin(a) * Math.sign(Math.cos(a)))
            .addScaledVector(F[i].t, hh * flow);
          if (o.y < 0.12) {
            o.lerp(r, sqClamp((0.12 - o.y) / Math.max(0.01, r.y - o.y), 0, 1));
          }
          const tipC = tipFn ? tipFn(p, a, t, c) : c;
          return [
            [r, nn, c, U[i] + f * 0.37, 0.515] as [THREE.Vector3, THREE.Vector3, THREE.Color, number, number],
            [o, nn, tipC, U[i] + f * 0.37, 0.985] as [THREE.Vector3, THREE.Vector3, THREE.Color, number, number],
          ];
        };
        for (let i = 0; i < n - 1; i++) {
          const [a1, b1] = edge(i);
          const [a2, b2] = edge(i + 1);
          for (const q of [a1, b1, a2, b1, b2, a2]) push(...q);
        }
      }
      return builder;
    },
    addSolidMesh(rawGeo, colorHex) {
      const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
      if (g !== rawGeo) rawGeo.dispose();
      if (!g.attributes.normal) g.computeVertexNormals();
      const pos = g.attributes.position as THREE.BufferAttribute;
      const nor = g.attributes.normal as THREE.BufferAttribute;
      const c = new THREE.Color(colorHex);
      for (let i = 0; i < pos.count; i++) {
        P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        N.push(nor.getX(i), nor.getY(i), nor.getZ(i));
        C.push(c.r, c.g, c.b);
        // Solid opaque coat region of fur texture
        T.push(0.25, 0.22);
      }
      g.dispose();
      return builder;
    },
    done(pivotCm = [0, 0, 0]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
      g.translate(-pivotCm[0], -pivotCm[1], -pivotCm[2]);
      g.scale(SQ_CM, SQ_CM, SQ_CM);
      g.computeBoundingSphere();
      return g;
    },
  };
  return builder;
}

function makeSquirrelRodCm(
  a: [number, number, number],
  b: [number, number, number],
  r1: number,
  r2: number,
  seg = 4,
): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r2, r1, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  const mid = A.add(B).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function buildSquirrelEyeNoseGeometry(): THREE.BufferGeometry {
  // Glossy dark eyes + crisp white specular catchlight dots + wet nose, pivoted at SQ_NECK_PIVOT
  const C: readonly [number, number, number] = [0, 18.8, 4.1];
  const NK: readonly [number, number, number] = [0, 16.0, 2.1];
  const parts: Array<{ geo: THREE.BufferGeometry; color: number }> = [];

  for (const s of [-1, 1]) {
    parts.push(
      makeColoredPart(new THREE.SphereGeometry(0.86, 10, 7), 0x070505, {
        pos: [C[0] + s * 2.0, C[1] + 0.58, C[2] + 1.82],
      }),
      makeColoredPart(new THREE.SphereGeometry(0.18, 6, 5), 0xffffff, {
        pos: [C[0] + s * 2.52, C[1] + 1.0, C[2] + 2.38],
      }),
    );
  }
  // Glossy cute nose + philtrum crease
  parts.push(
    makeColoredPart(new THREE.SphereGeometry(0.52, 8, 6), 0x523634, {
      scale: [1.12, 0.82, 0.84],
      pos: [C[0], C[1] - 0.66, C[2] + 4.6],
    }),
  );
  const g = mergeColoredGeometries(parts);
  g.translate(-NK[0], -NK[1], -NK[2]);
  g.scale(SQ_CM, SQ_CM, SQ_CM);
  g.computeBoundingSphere();
  return g;
}

function buildSquirrelSubAssemblies(morph: 'grey' | 'black'): {
  bodyGeo: THREE.BufferGeometry;
  armsGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  tailBaseGeo: THREE.BufferGeometry;
  tailTipGeo: THREE.BufferGeometry;
} {
  const isGrey = morph === 'grey';
  const col = (h: number) => new THREE.Color(h);
  const GREY = isGrey ? col(0xbab5ac) : col(0x2e2c32);
  const BACK = isGrey ? col(0x9e8c77) : col(0x1f1d22);
  const RUST = isGrey ? col(0xc08d60) : col(0x45352c);
  const WHITE = isGrey ? col(0xfffdf6).multiplyScalar(1.24) : col(0x4a4750);
  const DARK = isGrey ? col(0x5e564e) : col(0x18171b);
  const SILVER = isGrey ? col(0xf5f1e8) : col(0x888d98);
  const pawCol = isGrey ? 0xa28c78 : 0x322f36;
  const clawCol = 0x241e1b;
  const eyeRingCol = isGrey ? 0xc2b39a : 0x3b383e;
  const whiskerCol = 0x1a1512;
  const mixC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, sqClamp(t, 0, 1));
  const SIDES = [-1, 1] as const;

  // 1. Plump Pear-Shaped Hunched Body + Muscular Haunches + Long Hind Feet & Toes (ground y = 0)
  const body = makeSquirrelCoatBuilder();
  const pelt = (p: THREE.Vector3, a: number) => {
    // In +Z forward loft: sin(a) > 0 is front/belly, sin(a) < 0 is dorsal back
    const f = Math.sin(a);
    const w = sqSmoothstep(0.45, 0.78, f);
    const r = sqSmoothstep(0.08, 0.48, f) * (1 - w);
    return mixC(mixC(mixC(GREY, BACK, sqSmoothstep(0.1, 1.0, -f)), RUST, r * 0.55), WHITE, w).multiplyScalar(
      0.64 + 0.36 * sqSmoothstep(0, 5, p.y),
    );
  };
  body.loft(
    [
      [0, 0.3, -2.2, 0, 0],
      [0, 0.65, -2.2, 4.2, 4.3],
      [0, 3.3, -2.1, 5.8, 5.7], // Extra-chonky Montréal pear haunches!
      [0, 6.9, -1.6, 5.6, 5.5],
      [0, 10.1, -0.4, 4.65, 4.65],
      [0, 12.8, 0.9, 3.9, 3.8],
      [0, 15.2, 2.0, 3.15, 3.15],
      [0, 17.4, 2.7, 2.4, 2.4],
      [0, 18.2, 3.0, 0, 0],
    ],
    11,
    12,
    pelt,
    {
      fins: 10,
      h: 0.92,
      flow: -0.7,
      a0: Math.PI / 10 + 0.314,
      // Taper fur fins softly over the front cream belly so no center seam card ever shows head-on
      finScale: (a) => 1 - 0.85 * sqSmoothstep(0.55, 0.96, Math.sin(a)),
    },
  );
  for (const s of SIDES) {
    // Rounded thighs
    body.loft(
      [
        [s * 3.3, 3.2, -5.6, 0, 0],
        [s * 3.8, 3.7, -4.6, 2.0, 2.8],
        [s * 4.4, 4.5, -1.6, 2.6, 4.3],
        [s * 4.6, 5.1, 1.6, 2.15, 3.65],
        [s * 4.3, 5.0, 3.9, 1.35, 2.05],
        [s * 4.1, 4.8, 4.7, 0, 0],
      ],
      8,
      8,
      (p) => mixC(mixC(GREY, BACK, 0.35), RUST, sqSmoothstep(0.4, 3.4, p.z) * 0.5 + sqSmoothstep(3.4, 1, p.y) * 0.3),
      { fins: 4, h: 0.62, a0: (Math.PI / 4) * 0.6 },
    );
    // Long planted hind feet
    body.loft(
      [
        [s * 3.8, 0.9, -1.6, 0, 0],
        [s * 3.9, 0.9, -1.0, 1.12, 0.9],
        [s * 4.0, 0.85, 2.0, 1.12, 0.85],
        [s * 4.2, 0.68, 4.6, 1.2, 0.66],
        [s * 4.3, 0.5, 5.9, 0.95, 0.45],
        [s * 4.3, 0.45, 6.3, 0, 0],
      ],
      6,
      8,
      () => mixC(RUST, GREY, 0.55),
    );
    // 4 splayed toes + tiny dark claws per hind foot
    for (const i of [-1.5, -0.5, 0.5, 1.5]) {
      const tx = s * 4.3 + i * 0.5;
      const tip: [number, number, number] = [tx + i * 0.2, 0.4, 7.0 - Math.abs(i) * 0.3];
      body.addSolidMesh(makeSquirrelRodCm([tx, 0.5, 5.5], tip, 0.32, 0.26, 4), pawCol);
      body.addSolidMesh(makeSquirrelRodCm(tip, [tip[0] + i * 0.06, 0.08, tip[2] + 0.55], 0.15, 0.03, 4), clawCol);
    }
  }
  const bodyGeo = body.done([0, 0, 0]);

  // 2. Articulated Tucked Arms & Paws (pivoted at shoulder SQ_SHOULDER_PIVOT)
  const arms = makeSquirrelCoatBuilder();
  const SH: readonly [number, number, number] = [0, 12.6, 0.6];
  const handAt = (s: number): [number, number, number] => [s * 2.75, 12.7, 7.2];
  for (const s of SIDES) {
    const H = handAt(s);
    arms.loft(
      [
        [s * 1.6, 14.2, -0.2, 0, 0],
        [s * 2.35, 13.4, 0.5, 1.75, 1.85],
        [s * 3.85, 10.9, 2.0, 1.62, 1.62],
        [s * 4.15, 9.7, 3.6, 1.24, 1.24],
        [s * 3.35, 11.2, 5.5, 0.9, 0.9],
        [H[0] + s * 0.32, H[1] - 0.15, H[2] - 0.35, 0.68, 0.7],
        [H[0], H[1] + 0.28, H[2], 0, 0],
      ],
      9,
      8,
      (p) => mixC(mixC(GREY, RUST, 0.3), RUST, sqSmoothstep(3, 6, p.z) * 0.42),
      { fins: 4, h: (t) => 0.45 * sqSmoothstep(0.2, 0.4, t) * sqSmoothstep(1, 0.8, t), a0: Math.PI / 4 },
    );
    // Cute curved fingers gripping cleanly around the wood-fired Montréal bagel rim
    for (let fi = 0; fi < 4; fi++) {
      const fy = H[1] + 0.68 - fi * 0.46;
      const a: [number, number, number] = [H[0] + s * 0.04, fy, H[2] + 0.08];
      const b: [number, number, number] = [H[0] - s * 0.22, fy + 0.08, H[2] + 0.88];
      const c: [number, number, number] = [H[0] - s * 0.62, fy - 0.04, H[2] + 1.24];
      arms.addSolidMesh(makeSquirrelRodCm(a, b, 0.26, 0.22, 4), pawCol);
      arms.addSolidMesh(makeSquirrelRodCm(b, c, 0.22, 0.12, 4), pawCol);
    }
  }
  const armsGeo = arms.done(SH);

  // 3. Expressive Sculpted Head + Plump Cheeks + Pointed Fur-Fringed Ears + Whiskers (pivoted at SQ_NECK_PIVOT)
  const head = makeSquirrelCoatBuilder();
  const NK: readonly [number, number, number] = [0, 16.0, 2.1];
  const HC: readonly [number, number, number] = [0, 18.8, 4.1];
  const hp = (x: number, y: number, z: number, rx: number, ry: number): [number, number, number, number, number] => [
    x + HC[0],
    y + HC[1],
    z + HC[2],
    rx,
    ry,
  ];
  const faceCol = (p: THREE.Vector3) => {
    const y = p.y - HC[1];
    const z = p.z - HC[2];
    const low = sqSmoothstep(-0.35, -1.25, y + (z > 2 ? -0.1 : 0));
    return mixC(
      mixC(mixC(GREY, BACK, sqSmoothstep(0.4, 2, y) * 0.8), RUST, sqSmoothstep(1.2, 3.4, z) * 0.5 + sqSmoothstep(0.6, -0.7, y) * 0.3),
      WHITE,
      low,
    );
  };
  head.loft(
    [
      hp(0, 0.2, -2.9, 0, 0),
      hp(0, 0.2, -2.5, 1.55, 1.55),
      hp(0, 0.3, -1.1, 2.7, 2.6),
      hp(0, 0.2, 0.6, 2.95, 2.75),
      hp(0, -0.15, 2.1, 2.48, 2.28),
      hp(0, -0.65, 3.3, 1.62, 1.56),
      hp(0, -0.95, 4.15, 1.05, 1.0),
      hp(0, -1.0, 4.65, 0, 0),
    ],
    11,
    14,
    faceCol,
    { fins: 6, h: (t) => 0.55 * Math.sin(Math.PI * sqClamp(1.15 - t, 0, 1)), a0: 0 },
  );
  for (const s of SIDES) {
    // Plump chipmunk-cute cheeks
    head.loft(
      [
        hp(s * 1.6, -0.9, 0.2, 0, 0),
        hp(s * 1.75, -1.0, 0.85, 1.15, 1.05),
        hp(s * 1.45, -1.2, 2.05, 1.18, 1.02),
        hp(s * 0.82, -1.35, 3.5, 0.82, 0.7),
        hp(s * 0.5, -1.25, 4.35, 0, 0),
      ],
      6,
      8,
      (p) => mixC(faceCol(p), WHITE, 0.36),
    );
    // Tall pointed cupped ears with subtle inner shade & fur-tuft fins
    head.loft(
      [
        hp(s * 1.6, 1.7, -0.5, 0.92, 0.72),
        hp(s * 1.92, 2.75, -0.5, 1.14, 0.46),
        hp(s * 2.12, 3.7, -0.55, 1.02, 0.33),
        hp(s * 2.28, 4.35, -0.65, 0.62, 0.22),
        hp(s * 2.34, 4.65, -0.7, 0, 0),
      ],
      7,
      8,
      (p, a) => {
        const inner = Math.sin(a) > 0.65 && p.y - HC[1] > 2.0 && p.y - HC[1] < 4.1;
        return mixC(mixC(GREY, RUST, 0.42), isGrey ? col(0x8c6862) : DARK, inner ? 0.62 : 0);
      },
      { fins: 2, h: (t) => 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.15)), flow: 0.2 },
    );
    // Pale eye-ring framing glossy eye
    const d = new THREE.Vector3(s * 0.9, 0.18, 0.42).normalize();
    const ring = new THREE.TorusGeometry(0.76, 0.13, 4, 12);
    ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d));
    ring.translate(HC[0] + s * 2.0 + d.x * 0.42, HC[1] + 0.58 + d.y * 0.42, HC[2] + 1.82 + d.z * 0.42);
    head.addSolidMesh(ring, eyeRingCol);
    // Delicate whiskers
    for (let wi = 0; wi < 4; wi++) {
      head.addSolidMesh(
        makeSquirrelRodCm(
          [s * 0.75, HC[1] - 1.0 - wi * 0.12, HC[2] + 3.9],
          [s * (3.2 + wi * 0.26), HC[1] - 0.3 - wi * 0.52, HC[2] + 3.5 + (wi % 2) * 0.7],
          0.036,
          0.014,
          3,
        ),
        whiskerCol,
      );
    }
  }
  const headGeo = head.done(NK);

  // 4 & 5. Iconic Two-Joint Fluffy S-Curve Tail with Radial Alpha Fur-Plume Fins!
  const sampleTailPart = (a: number, b: number, n: number) =>
    Array.from({ length: n }, (_, i) => sqSpline(SQ_TAIL_CURVE, a + (b - a) * (i / (n - 1))));
  const tailCoreCol = () => mixC(mixC(BACK, GREY, 0.35), DARK, 0.42);
  const bushHeight = (t: number) => 1.2 + 2.25 * Math.sin(Math.PI * Math.pow(sqClamp(t * 0.86 + 0.08, 0, 1), 0.8));
  const plumpTail = (rows: [number, number, number, number, number][]) =>
    rows.map((q): [number, number, number, number, number] => [q[0], q[1], q[2], q[3] * 1.45, q[4] * 1.3]);

  const baseRows = plumpTail(
    sampleTailPart(0, SQ_TAIL_CUT + 0.14, 9).map((q, i): [number, number, number, number, number] =>
      i > 6 ? [q[0], q[1], q[2], i > 7 ? 0 : q[3] * 0.82, i > 7 ? 0 : q[4] * 0.82] : q,
    ),
  );
  const tailBaseGeo = makeSquirrelCoatBuilder()
    .loft(baseRows, 10, 8, tailCoreCol, {
      fins: 10,
      h: (t) => bushHeight(t * (SQ_TAIL_CUT + 0.14)) * sqSmoothstep(1.0, 0.68, t) * sqSmoothstep(-0.15, 0.28, t),
      tip: () => SILVER,
      uu: 10,
      flow: 0.55,
      lean: 0.9,
    })
    .done([0, 2.2, -5.2]);

  const tipRows = plumpTail(sampleTailPart(SQ_TAIL_CUT - 0.14, 1, 10)).map(
    (q, i): [number, number, number, number, number] =>
      i > 1 ? q : [q[0], q[1], q[2], i ? q[3] * 0.88 : 0, i ? q[4] * 0.88 : 0],
  );
  const tailTipGeo = makeSquirrelCoatBuilder()
    .loft(tipRows, 11, 8, tailCoreCol, {
      fins: 10,
      h: (t) => bushHeight(SQ_TAIL_CUT - 0.14 + (1 - (SQ_TAIL_CUT - 0.14)) * t) * sqSmoothstep(0.0, 0.26, t),
      tip: () => SILVER,
      uu: 10,
      flow: 0.55,
      lean: 0.9,
    })
    .done([SQ_TAIL_TIP_WORLD[0], SQ_TAIL_TIP_WORLD[1], SQ_TAIL_TIP_WORLD[2]]);

  return { bodyGeo, armsGeo, headGeo, tailBaseGeo, tailTipGeo };
}

function buildMontrealBagelGeometry(): THREE.BufferGeometry {
  // Hand-rolled wood-fired St-Viateur Montréal bagel sized cleanly for squirrel paws (~8.5 cm outer diameter)
  const geo = new THREE.TorusGeometry(0.044, 0.0175, 12, 22);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(y, x);
    // Gentle hand-rolled dough thickness variation + slightly flattened baked bottom
    const wobble = 1 + Math.sin(ang * 3 + 0.7) * 0.045 + Math.cos(ang * 5) * 0.025;
    pos.setXYZ(i, x * wobble, y * wobble, z * (z < 0 ? 0.86 : 1.06));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createBagelTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Seamless golden-amber wood-fired St-Viateur Montreal bagel glaze (symmetric for zero UV seam!)
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#d28228');
  grad.addColorStop(0.35, '#f0b14e');
  grad.addColorStop(0.5, '#f6be62');
  grad.addColorStop(0.65, '#eda946');
  grad.addColorStop(1.0, '#d28228');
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

function isInSaintLaurentMuralCorridor(x: number, z: number): boolean {
  // Boulevard Saint-Laurent MURAL Festival corridor: Chinatown/Quartier des Spectacles -> Plateau/Mile End
  const ax = 280;
  const az = -570;
  const bx = -1380;
  const bz = -1650;
  const vx = bx - ax;
  const vz = bz - az;
  const len2 = vx * vx + vz * vz;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2));
  const px = ax + t * vx;
  const pz = az + t * vz;
  return Math.hypot(x - px, z - pz) <= 42;
}

const MURAL_VARIANT_COUNT = 8;

function createMuralTexture(variant: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  // Tall 768x1024 for the 21-storey 1420 Crescent portrait, 1024x1024 for 53 Napoléon,
  // and crisp 512x512 for the 6 curated MURAL Festival / MU Montréal styles (~14 MB VRAM total).
  const w = variant === 0 ? 768 : variant === 1 ? 1024 : 512;
  const h = variant <= 1 ? 1024 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let rngState = ((variant + 7) * 2654435761) >>> 0;
  const rand = (): number => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  if (variant === 0) {
    // 0: Tower of Songs — Leonard Cohen (El Mac & Gene Pendon, 1420 Rue Crescent, 2017)
    // High-craft sepia/ochre/slate aerosol chiaroscuro with El Mac rippling contour lines; ZERO captions.
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0.0, '#2a3342');
    bg.addColorStop(0.32, '#494e5a');
    bg.addColorStop(0.62, '#8b684d');
    bg.addColorStop(0.86, '#563c30');
    bg.addColorStop(1.0, '#221c1d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle atmospheric mural ground washes (weathered limestone & warm ochre mist)
    for (let i = 0; i < 60; i++) {
      const bx = rand() * w;
      const by = rand() * h;
      const r = 45 + rand() * 145;
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, r);
      const warm = i % 2 === 0;
      g.addColorStop(0, warm ? 'rgba(235, 198, 148, 0.09)' : 'rgba(26, 32, 46, 0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Luminous warm cream/amber halo behind head (subtle painterly bloom, no hard circle)
    const halo = ctx.createRadialGradient(w * 0.5, h * 0.36, 25, w * 0.5, h * 0.36, w * 0.48);
    halo.addColorStop(0.0, 'rgba(246, 226, 186, 0.88)');
    halo.addColorStop(0.45, 'rgba(218, 174, 122, 0.52)');
    halo.addColorStop(0.8, 'rgba(146, 94, 62, 0.18)');
    halo.addColorStop(1.0, 'rgba(146, 94, 62, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.36, w * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Signature El Mac rippling aerosol luminance contour rings radiating softly behind silhouette
    for (let ring = 0; ring < 26; ring++) {
      const rr = 96 + ring * 18;
      ctx.strokeStyle =
        ring % 2 === 0 ? 'rgba(245, 224, 188, 0.11)' : 'rgba(28, 24, 30, 0.12)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.15) {
        const wobble = Math.sin(a * 5 + ring * 0.45) * 4.5 + Math.cos(a * 3 - ring * 0.3) * 3.5;
        const px = w * 0.5 + Math.cos(a) * (rr + wobble);
        const py = h * 0.38 + Math.sin(a) * (rr * 1.18 + wobble);
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Tailored dark charcoal double-breasted overcoat + folded hands gesture
    const coat = ctx.createLinearGradient(w * 0.14, h * 0.58, w * 0.86, h);
    coat.addColorStop(0.0, '#2c313c');
    coat.addColorStop(0.45, '#191d25');
    coat.addColorStop(1.0, '#101218');
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(w * 0.06, h);
    ctx.bezierCurveTo(w * 0.11, h * 0.72, w * 0.25, h * 0.62, w * 0.5, h * 0.605);
    ctx.bezierCurveTo(w * 0.75, h * 0.62, w * 0.89, h * 0.72, w * 0.94, h);
    ctx.closePath();
    ctx.fill();

    // Subtle El Mac diagonal contour highlights across left shoulder & lapel
    for (let s = 0; s < 9; s++) {
      ctx.strokeStyle = `rgba(232, 198, 152, ${0.18 - s * 0.015})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.13 + s * 10, h * 0.96);
      ctx.bezierCurveTo(
        w * 0.17 + s * 10,
        h * 0.75,
        w * 0.27 + s * 8,
        h * 0.66 + s * 4,
        w * 0.42 + s * 5,
        h * 0.63 + s * 7,
      );
      ctx.stroke();
    }

    // Crisp ivory shirt collar & muted dark silk tie
    ctx.fillStyle = '#ddd2be';
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.605);
    ctx.lineTo(w * 0.5, h * 0.76);
    ctx.lineTo(w * 0.58, h * 0.605);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#241e22';
    ctx.beginPath();
    ctx.moveTo(w * 0.482, h * 0.64);
    ctx.lineTo(w * 0.518, h * 0.64);
    ctx.lineTo(w * 0.532, h * 0.88);
    ctx.lineTo(w * 0.468, h * 0.88);
    ctx.closePath();
    ctx.fill();

    // Hand resting softly near chest/heart (iconic Leonard Cohen 1420 Crescent pose)
    const handGrad = ctx.createLinearGradient(w * 0.34, h * 0.78, w * 0.58, h * 0.89);
    handGrad.addColorStop(0.0, '#e3be96');
    handGrad.addColorStop(0.6, '#b78560');
    handGrad.addColorStop(1.0, '#6a4736');
    ctx.fillStyle = handGrad;
    ctx.beginPath();
    ctx.ellipse(w * 0.46, h * 0.84, w * 0.088, h * 0.045, -0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(42, 26, 22, 0.45)';
    ctx.lineWidth = 2.5;
    for (let f = -1; f <= 2; f++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.42, h * 0.835 + f * 9);
      ctx.quadraticCurveTo(w * 0.48, h * 0.822 + f * 9, w * 0.535, h * 0.832 + f * 8);
      ctx.stroke();
    }

    // Neck & deep jaw cast shadow
    ctx.fillStyle = '#92674c';
    ctx.beginPath();
    ctx.roundRect(w * 0.425, h * 0.53, w * 0.15, h * 0.095, 22);
    ctx.fill();
    ctx.fillStyle = 'rgba(26, 18, 20, 0.5)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.562, w * 0.085, h * 0.032, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted portrait head in warm chiaroscuro (ivory-ochre key light left, deep umber shadow right)
    const face = ctx.createLinearGradient(w * 0.32, h * 0.33, w * 0.68, h * 0.53);
    face.addColorStop(0.0, '#edd0ac');
    face.addColorStop(0.42, '#d5a87e');
    face.addColorStop(0.74, '#9a6849');
    face.addColorStop(1.0, '#55372b');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(w * 0.338, h * 0.378);
    ctx.bezierCurveTo(w * 0.33, h * 0.498, w * 0.402, h * 0.578, w * 0.5, h * 0.584);
    ctx.bezierCurveTo(w * 0.598, h * 0.578, w * 0.67, h * 0.498, w * 0.662, h * 0.378);
    ctx.bezierCurveTo(w * 0.652, h * 0.295, w * 0.595, h * 0.278, w * 0.5, h * 0.278);
    ctx.bezierCurveTo(w * 0.405, h * 0.278, w * 0.348, h * 0.295, w * 0.338, h * 0.378);
    ctx.closePath();
    ctx.fill();

    // Subtle El Mac contour lines sculpted across cheekbone & forehead planes
    ctx.save();
    ctx.clip();
    for (let c = 0; c < 14; c++) {
      ctx.strokeStyle =
        c % 2 === 0 ? 'rgba(255, 236, 206, 0.16)' : 'rgba(54, 32, 24, 0.13)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(w * 0.43, h * 0.445, 22 + c * 15, 16 + c * 13, -0.18, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Ears & silver hair at temples
    ctx.fillStyle = '#bc8d68';
    ctx.beginPath();
    ctx.ellipse(w * 0.332, h * 0.438, 15, 34, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#684434';
    ctx.beginPath();
    ctx.ellipse(w * 0.668, h * 0.438, 15, 34, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c8c6c2';
    ctx.beginPath();
    ctx.ellipse(w * 0.348, h * 0.382, 13, 32, -0.12, 0, Math.PI * 2);
    ctx.ellipse(w * 0.652, h * 0.382, 13, 32, 0.12, 0, Math.PI * 2);
    ctx.fill();

    // Deep hat-brim cast shadow over upper brow & eye sockets
    ctx.fillStyle = 'rgba(28, 18, 18, 0.42)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.355, w * 0.165, h * 0.036, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted nose plane & bridge highlight
    ctx.strokeStyle = 'rgba(252, 230, 198, 0.56)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.494, h * 0.398);
    ctx.lineTo(w * 0.492, h * 0.474);
    ctx.stroke();
    ctx.fillStyle = 'rgba(64, 38, 30, 0.46)';
    ctx.beginPath();
    ctx.moveTo(w * 0.504, h * 0.402);
    ctx.lineTo(w * 0.525, h * 0.478);
    ctx.lineTo(w * 0.48, h * 0.486);
    ctx.closePath();
    ctx.fill();

    // Deep-set soulful eyes & dignified brows
    ctx.fillStyle = '#241c20';
    ctx.beginPath();
    ctx.roundRect(w * 0.385, h * 0.394, w * 0.088, 11, 5);
    ctx.roundRect(w * 0.527, h * 0.394, w * 0.088, 11, 5);
    ctx.fill();
    ctx.fillStyle = '#191419';
    ctx.beginPath();
    ctx.ellipse(w * 0.428, h * 0.42, 17, 8.5, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.572, h * 0.42, 17, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(248, 228, 196, 0.65)';
    ctx.beginPath();
    ctx.arc(w * 0.422, h * 0.417, 3, 0, Math.PI * 2);
    ctx.arc(w * 0.566, h * 0.417, 3, 0, Math.PI * 2);
    ctx.fill();

    // Gentle reflective smile & painterly character lines
    ctx.strokeStyle = 'rgba(58, 34, 28, 0.64)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(w * 0.442, h * 0.514);
    ctx.quadraticCurveTo(w * 0.5, h * 0.53, w * 0.558, h * 0.512);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(72, 42, 34, 0.34)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.418, h * 0.47);
    ctx.quadraticCurveTo(w * 0.406, h * 0.504, w * 0.43, h * 0.528);
    ctx.moveTo(w * 0.582, h * 0.47);
    ctx.quadraticCurveTo(w * 0.594, h * 0.504, w * 0.57, h * 0.528);
    ctx.stroke();

    // Signature tilted fedora (sculpted charcoal felt with soft warm highlight edge)
    const hat = ctx.createLinearGradient(w * 0.3, h * 0.14, w * 0.7, h * 0.31);
    hat.addColorStop(0.0, '#3e3d48');
    hat.addColorStop(0.5, '#1e1e26');
    hat.addColorStop(1.0, '#101016');
    ctx.fillStyle = hat;
    ctx.beginPath();
    ctx.moveTo(w * 0.318, h * 0.305);
    ctx.quadraticCurveTo(w * 0.342, h * 0.155, w * 0.448, h * 0.152);
    ctx.quadraticCurveTo(w * 0.5, h * 0.175, w * 0.552, h * 0.152);
    ctx.quadraticCurveTo(w * 0.658, h * 0.158, w * 0.682, h * 0.305);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#332d35';
    ctx.beginPath();
    ctx.moveTo(w * 0.32, h * 0.272);
    ctx.quadraticCurveTo(w * 0.5, h * 0.292, w * 0.68, h * 0.272);
    ctx.lineTo(w * 0.684, h * 0.298);
    ctx.quadraticCurveTo(w * 0.5, h * 0.316, w * 0.316, h * 0.298);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#17161e';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.308, w * 0.33, h * 0.042, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240, 206, 152, 0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.302, w * 0.315, h * 0.034, -0.05, Math.PI * 1.04, Math.PI * 1.72);
    ctx.stroke();
  } else if (variant === 1) {
    // 1: Leonard Cohen Plateau Mural (Kevin Ledo, 53 Rue Napoléon / Boul. Saint-Laurent, 2017)
    // Rich warm Byzantine gold-leaf geometric halo + terracotta/indigo chiaroscuro portrait; ZERO captions.
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0.0, '#1e3248');
    bg.addColorStop(0.45, '#2b4358');
    bg.addColorStop(1.0, '#182433');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Radiant Kevin Ledo Byzantine geometric gold/ochre/terracotta mosaic halo
    const cx = w * 0.5;
    const cy = h * 0.42;
    const haloColors = ['#e8b648', '#d99334', '#c96b32', '#f0cf72', '#a8472e'];
    for (let ring = 5; ring >= 1; ring--) {
      const rOuter = 130 + ring * 64;
      const rInner = rOuter - 58;
      const segs = 12 + ring * 4;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 0.92) / segs) * Math.PI * 2;
        ctx.fillStyle = haloColors[(s + ring) % haloColors.length];
        ctx.globalAlpha = 0.24 + (6 - ring) * 0.13;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, a0, a1);
        ctx.arc(cx, cy, rInner, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1.0;

    // Warm golden glow disc behind head
    const disc = ctx.createRadialGradient(cx, cy, 20, cx, cy, 290);
    disc.addColorStop(0.0, 'rgba(255, 232, 158, 0.96)');
    disc.addColorStop(0.62, 'rgba(232, 168, 72, 0.82)');
    disc.addColorStop(1.0, 'rgba(202, 102, 48, 0.0)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, 290, 0, Math.PI * 2);
    ctx.fill();

    // Subtle diagonal gold leaf geometric rays
    ctx.strokeStyle = 'rgba(255, 236, 178, 0.22)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
      ctx.lineTo(cx + Math.cos(a) * 440, cy + Math.sin(a) * 440);
      ctx.stroke();
    }

    // Painterly charcoal-navy coat shoulders with warm terracotta/amber rim glow
    const coat = ctx.createLinearGradient(180, 620, 840, 1024);
    coat.addColorStop(0.0, '#33292d');
    coat.addColorStop(0.5, '#1d1b24');
    coat.addColorStop(1.0, '#12131b');
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(128, 1024);
    ctx.bezierCurveTo(175, 724, 304, 650, 512, 636);
    ctx.bezierCurveTo(720, 650, 849, 724, 896, 1024);
    ctx.closePath();
    ctx.fill();

    // Warm amber collar glow + crisp open shirt
    ctx.fillStyle = '#f2e4cc';
    ctx.beginPath();
    ctx.moveTo(436, 638);
    ctx.lineTo(512, 764);
    ctx.lineTo(588, 638);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(248, 186, 86, 0.65)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(164, 980);
    ctx.bezierCurveTo(200, 748, 316, 672, 434, 648);
    ctx.stroke();

    // Neck & expressive three-quarter portrait head in warm ochre-vermilion chiaroscuro
    ctx.fillStyle = '#9c6444';
    ctx.beginPath();
    ctx.roundRect(454, 558, 116, 100, 24);
    ctx.fill();

    const face = ctx.createLinearGradient(368, 340, 660, 570);
    face.addColorStop(0.0, '#f8d9ad');
    face.addColorStop(0.45, '#e0a976');
    face.addColorStop(0.76, '#b06d4a');
    face.addColorStop(1.0, '#62382c');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(382, 396);
    ctx.bezierCurveTo(376, 518, 434, 608, 512, 612);
    ctx.bezierCurveTo(590, 608, 648, 518, 642, 396);
    ctx.bezierCurveTo(632, 308, 586, 290, 512, 290);
    ctx.bezierCurveTo(438, 290, 392, 308, 382, 396);
    ctx.closePath();
    ctx.fill();

    // Silver-grey hair swept softly back + warm cheek planes
    ctx.fillStyle = '#d4d0c8';
    ctx.beginPath();
    ctx.ellipse(394, 384, 18, 40, -0.14, 0, Math.PI * 2);
    ctx.ellipse(630, 384, 18, 40, 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 232, 188, 0.4)';
    ctx.beginPath();
    ctx.ellipse(452, 466, 38, 22, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Eyes, brows, sculpted nose & serene contemplative smile
    ctx.fillStyle = '#241b1e';
    ctx.beginPath();
    ctx.roundRect(420, 406, 70, 13, 6);
    ctx.roundRect(534, 406, 70, 13, 6);
    ctx.fill();
    ctx.fillStyle = '#181418';
    ctx.beginPath();
    ctx.ellipse(454, 434, 20, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(570, 434, 20, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 236, 202, 0.55)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(506, 412);
    ctx.lineTo(504, 492);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(66, 36, 28, 0.64)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(466, 538);
    ctx.quadraticCurveTo(512, 554, 558, 536);
    ctx.stroke();

    // Thoughtful hand tucked gently under chin (Kevin Ledo tribute pose)
    const chinHand = ctx.createLinearGradient(360, 560, 480, 690);
    chinHand.addColorStop(0.0, '#eec599');
    chinHand.addColorStop(1.0, '#966143');
    ctx.fillStyle = chinHand;
    ctx.beginPath();
    ctx.ellipse(422, 622, 54, 72, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Tilted dark fedora with crimson-terracotta ribbon
    const hat = ctx.createLinearGradient(354, 146, 668, 318);
    hat.addColorStop(0.0, '#3a3442');
    hat.addColorStop(0.5, '#1d1b24');
    hat.addColorStop(1.0, '#100f15');
    ctx.fillStyle = hat;
    ctx.beginPath();
    ctx.moveTo(366, 312);
    ctx.quadraticCurveTo(386, 158, 468, 154);
    ctx.quadraticCurveTo(512, 178, 556, 154);
    ctx.quadraticCurveTo(638, 158, 658, 312);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b44830';
    ctx.beginPath();
    ctx.moveTo(368, 274);
    ctx.quadraticCurveTo(512, 294, 656, 274);
    ctx.lineTo(660, 302);
    ctx.quadraticCurveTo(512, 322, 364, 302);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#17151f';
    ctx.beginPath();
    ctx.ellipse(512, 314, 252, 44, -0.045, 0, Math.PI * 2);
    ctx.fill();
  } else if (variant === 2) {
    // 2: Jardin Boréal — Painterly botanical & hummingbird surrealism (MURAL Festival)
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0.0, '#f3e5cc');
    bg.addColorStop(0.5, '#e8d5b3');
    bg.addColorStop(1.0, '#d8be96');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const sun = ctx.createRadialGradient(w * 0.28, h * 0.28, 15, w * 0.28, h * 0.28, w * 0.34);
    sun.addColorStop(0.0, '#eb6e46');
    sun.addColorStop(0.75, '#c94332');
    sun.addColorStop(1.0, 'rgba(181, 50, 41, 0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(w * 0.28, h * 0.28, w * 0.34, 0, Math.PI * 2);
    ctx.fill();

    const teal = ctx.createLinearGradient(w * 0.3, h * 0.1, w, h);
    teal.addColorStop(0.0, '#197972');
    teal.addColorStop(0.6, '#105456');
    teal.addColorStop(1.0, '#0a333c');
    ctx.fillStyle = teal;
    ctx.beginPath();
    ctx.moveTo(w, 0);
    ctx.lineTo(w, h * 0.72);
    ctx.lineTo(w * 0.38, h);
    ctx.lineTo(w * 0.24, h * 0.5);
    ctx.closePath();
    ctx.fill();

    // Layered botanical leaves & blossoms
    for (let i = 0; i < 9; i++) {
      ctx.save();
      ctx.translate(w * 0.52, h * 0.68);
      ctx.rotate(-1.2 + i * 0.3);
      ctx.fillStyle = i % 2 === 0 ? '#186352' : '#0f3c4c';
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.22, w * 0.055, h * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 244, 218, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.04);
      ctx.lineTo(0, -h * 0.38);
      ctx.stroke();
      ctx.restore();
    }

    // Stylized ruby-throated hummingbird silhouette hovering upper-right
    ctx.save();
    ctx.translate(w * 0.68, h * 0.3);
    ctx.rotate(-0.28);
    ctx.fillStyle = '#e8b444';
    ctx.beginPath();
    ctx.ellipse(0, 0, 44, 18, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c8f84';
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.quadraticCurveTo(38, -74, 86, -42);
    ctx.quadraticCurveTo(36, -12, 10, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d43f35';
    ctx.beginPath();
    ctx.arc(-32, 4, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1b1d22';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-42, -2);
    ctx.lineTo(-82, -10);
    ctx.stroke();
    ctx.restore();

    // Warm golden rings & delicate pigment flecks
    ctx.strokeStyle = '#fff5e0';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(w * 0.28, h * 0.72, w * 0.14, 0, Math.PI * 2);
    ctx.stroke();
  } else if (variant === 3) {
    // 3: Mythologie Urbaine — PichiAvo-inspired classical marble sculpture over painterly street-art washes
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0.0, '#1e2c44');
    bg.addColorStop(0.5, '#2b3d5a');
    bg.addColorStop(1.0, '#191d2b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Expressive layered color-field & spray-mist background strokes
    const strokes = [
      ['#e0543a', 0.15, 0.22, 0.42, 0.18, -0.32],
      ['#f0b33e', 0.72, 0.24, 0.38, 0.14, 0.26],
      ['#249c96', 0.26, 0.78, 0.48, 0.16, 0.18],
      ['#b83b66', 0.78, 0.72, 0.36, 0.2, -0.24],
    ] as const;
    for (const [col, sx, sy, sw, sh, rot] of strokes) {
      ctx.save();
      ctx.translate(w * sx, h * sy);
      ctx.rotate(rot);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.roundRect(-w * sw * 0.5, -h * sh * 0.5, w * sw, h * sh, 28);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1.0;

    // Soft painterly aerosol clouds
    for (let i = 0; i < 38; i++) {
      const gx = rand() * w;
      const gy = rand() * h;
      const gr = 18 + rand() * 58;
      const g = ctx.createRadialGradient(gx, gy, 2, gx, gy, gr);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(246, 198, 108, 0.24)' : 'rgba(42, 186, 178, 0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Classical alabaster marble bust & draped tunic rendered in cool/warm chiaroscuro
    const marble = ctx.createLinearGradient(w * 0.28, h * 0.18, w * 0.72, h * 0.92);
    marble.addColorStop(0.0, '#f5efe6');
    marble.addColorStop(0.45, '#d8d2ca');
    marble.addColorStop(0.78, '#8d93a1');
    marble.addColorStop(1.0, '#495264');
    ctx.fillStyle = marble;
    // Draped shoulders
    ctx.beginPath();
    ctx.moveTo(w * 0.18, h);
    ctx.bezierCurveTo(w * 0.22, h * 0.72, w * 0.36, h * 0.62, w * 0.5, h * 0.62);
    ctx.bezierCurveTo(w * 0.66, h * 0.62, w * 0.78, h * 0.72, w * 0.82, h);
    ctx.closePath();
    ctx.fill();
    // Neck & classical profile head
    ctx.beginPath();
    ctx.roundRect(w * 0.43, h * 0.48, w * 0.14, h * 0.18, 16);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.36, w * 0.15, h * 0.18, -0.06, 0, Math.PI * 2);
    ctx.fill();
    // Classical laurel & sculpted curls
    ctx.fillStyle = '#c4beb6';
    for (let c = 0; c < 7; c++) {
      const ang = -Math.PI * 0.92 + c * 0.26;
      ctx.beginPath();
      ctx.arc(w * 0.5 + Math.cos(ang) * w * 0.14, h * 0.34 + Math.sin(ang) * h * 0.15, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    // Chiaroscuro marble drapery folds
    ctx.strokeStyle = 'rgba(42, 52, 70, 0.45)';
    ctx.lineWidth = 4;
    for (let f = 0; f < 5; f++) {
      ctx.beginPath();
      ctx.moveTo(w * (0.28 + f * 0.09), h * 0.68);
      ctx.quadraticCurveTo(w * (0.34 + f * 0.08), h * 0.84, w * (0.26 + f * 0.11), h * 0.98);
      ctx.stroke();
    }
  } else if (variant === 4) {
    // 4: Damier / Chromadynamica — Françoise Sullivan & kinetic geometric color-field homage
    ctx.fillStyle = '#ece3d2';
    ctx.fillRect(0, 0, w, h);

    const gridCols = 6;
    const gridRows = 6;
    const cw = w / gridCols;
    const ch = h / gridRows;
    const palette = [
      '#c9382b', '#1b4782', '#e8a82e', '#176b63', '#ebe1ce', '#262b38',
      '#d96234', '#2e7aa8', '#e6c24c', '#7c243b',
    ];
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const col = palette[(r * 3 + c * 2 + ((r + c) % 2) * 4) % palette.length];
        ctx.fillStyle = col;
        ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
        // Inner nested chromatic square or kinetic diagonal refraction band
        if ((r + c) % 2 === 0) {
          ctx.fillStyle = palette[(r * 5 + c + 3) % palette.length];
          ctx.fillRect(c * cw + cw * 0.18, r * ch + ch * 0.18, cw * 0.64, ch * 0.64);
        } else {
          ctx.fillStyle = 'rgba(255, 246, 230, 0.28)';
          ctx.beginPath();
          ctx.moveTo(c * cw + 2, (r + 1) * ch - 2);
          ctx.lineTo((c + 1) * cw - 2, r * ch + 2);
          ctx.lineTo((c + 1) * cw - 2, (r + 1) * ch - 2);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Sweeping architectural optical arc unifying the checkerboard
    ctx.strokeStyle = 'rgba(248, 240, 224, 0.72)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, w * 0.34, 0, Math.PI * 2);
    ctx.stroke();
  } else if (variant === 5) {
    // 5: La Muse du Boulevard — Miss Van-inspired poetic twilight figurative & floral mural
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#132a36');
    bg.addColorStop(0.55, '#1f4552');
    bg.addColorStop(1.0, '#16212c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Luminous ivory harvest moon
    const moon = ctx.createRadialGradient(w * 0.5, h * 0.34, 14, w * 0.5, h * 0.34, w * 0.34);
    moon.addColorStop(0.0, 'rgba(252, 236, 206, 0.96)');
    moon.addColorStop(0.55, 'rgba(238, 186, 134, 0.45)');
    moon.addColorStop(1.0, 'rgba(238, 186, 134, 0)');
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.34, w * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Flowing crimson & coral silk ribbons swirling across frame
    const ribbonCols = ['#b53445', '#d96452', '#e8a862'];
    ribbonCols.forEach((col, i) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 26 - i * 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.08, h * (0.76 - i * 0.08));
      ctx.bezierCurveTo(
        w * 0.32,
        h * (0.48 + i * 0.06),
        w * 0.68,
        h * (0.86 - i * 0.09),
        w * 0.92,
        h * (0.34 + i * 0.08),
      );
      ctx.stroke();
    });

    // Poetic hooded figure silhouette in warm twilight chiaroscuro
    ctx.fillStyle = '#1c1824';
    ctx.beginPath();
    ctx.moveTo(w * 0.24, h);
    ctx.bezierCurveTo(w * 0.28, h * 0.56, w * 0.38, h * 0.28, w * 0.5, h * 0.26);
    ctx.bezierCurveTo(w * 0.62, h * 0.28, w * 0.72, h * 0.56, w * 0.76, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#efd2b8';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.42, w * 0.095, h * 0.115, 0, 0, Math.PI * 2);
    ctx.fill();

    // Painterly blooming peonies along base
    const flowers = [
      [0.24, 0.82, 46, '#d9535e'],
      [0.74, 0.78, 52, '#e27b60'],
      [0.48, 0.88, 42, '#f2c179'],
    ] as const;
    for (const [fx, fy, fr, fc] of flowers) {
      for (let p = 0; p < 7; p++) {
        const a = (p / 7) * Math.PI * 2;
        ctx.fillStyle = fc;
        ctx.globalAlpha = 0.82;
        ctx.beginPath();
        ctx.arc(w * fx + Math.cos(a) * fr * 0.36, h * fy + Math.sin(a) * fr * 0.36, fr * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1.0;
    }
  } else if (variant === 6) {
    // 6: L’Envol Boréal — Jean-Paul Riopelle automatiste palette-knife mosaic impasto
    ctx.fillStyle = '#1b2430';
    ctx.fillRect(0, 0, w, h);

    const mosaicPalette = [
      '#c93f2b', '#e37e32', '#f0bf4c', '#f3ead8', '#1d4f7a', '#185c52', '#26344a', '#912936', '#d4a15e',
    ];
    // Cascading dynamic palette-knife impasto facets sweeping diagonally
    for (let i = 0; i < 240; i++) {
      const px = rand() * w;
      const py = rand() * h;
      const pw = 16 + rand() * 54;
      const ph = 8 + rand() * 24;
      const angle = -0.45 + Math.sin(px * 0.01 + py * 0.008) * 0.55 + (rand() - 0.5) * 0.35;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = mosaicPalette[Math.floor(rand() * mosaicPalette.length)];
      ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
      // Impasto specular knife ridge
      ctx.fillStyle = 'rgba(255, 250, 240, 0.22)';
      ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, 2);
      ctx.fillStyle = 'rgba(12, 16, 22, 0.25)';
      ctx.fillRect(-pw * 0.5, ph * 0.5 - 2, pw, 2);
      ctx.restore();
    }
    // Sweeping birch-white kinetic ribbons echoing bird flight
    ctx.strokeStyle = 'rgba(248, 242, 228, 0.78)';
    ctx.lineWidth = 6;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.moveTo(0, h * (0.28 + r * 0.22));
      ctx.bezierCurveTo(
        w * 0.35,
        h * (0.14 + r * 0.18),
        w * 0.65,
        h * (0.58 + r * 0.12),
        w,
        h * (0.24 + r * 0.24),
      );
      ctx.stroke();
    }
  } else {
    // 7: Harmonie de la Main — Nocturnal ultramarine & antique-gold musical rhythm mural (text-free)
    const night = ctx.createLinearGradient(0, 0, w, h);
    night.addColorStop(0.0, '#101d32');
    night.addColorStop(0.55, '#1c3354');
    night.addColorStop(1.0, '#0f1928');
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, w, h);

    // Warm autumn moon & stage light glow
    const beam = ctx.createRadialGradient(w * 0.72, h * 0.28, 10, w * 0.72, h * 0.28, w * 0.36);
    beam.addColorStop(0.0, 'rgba(255, 236, 186, 0.96)');
    beam.addColorStop(0.45, 'rgba(240, 184, 92, 0.42)');
    beam.addColorStop(1.0, 'rgba(240, 184, 92, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.28, w * 0.36, 0, Math.PI * 2);
    ctx.fill();

    // Sweeping rhythmic concentric arcs in warm heritage colors
    const arcs = ['#1c7d72', '#d97634', '#eab949', '#2b6cb0'];
    arcs.forEach((col, i) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.arc(w * 0.16, h * 0.88, w * (0.32 + i * 0.11), -Math.PI * 0.56, 0.12);
      ctx.stroke();
    });

    // Stylized Montreal mountain & rooftop twilight silhouette at bottom
    ctx.fillStyle = '#0e1824';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.72);
    ctx.quadraticCurveTo(w * 0.34, h * 0.48, w * 0.62, h * 0.64);
    ctx.quadraticCurveTo(w * 0.82, h * 0.74, w, h * 0.62);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Abstract golden jazz brass arc
    ctx.strokeStyle = '#f2c868';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.22, h * 0.22);
    ctx.quadraticCurveTo(w * 0.3, h * 0.45, w * 0.44, h * 0.48);
    ctx.quadraticCurveTo(w * 0.52, h * 0.49, w * 0.5, h * 0.39);
    ctx.stroke();
  }

  // Subtle running-bond Montréal brick mortar relief baked into painted mural
  const courseH = Math.max(8, Math.round(h / 64));
  const brickW = courseH * 3;
  ctx.fillStyle = 'rgba(18, 14, 12, 0.085)';
  for (let row = 0, y = 0; y < h; row++, y += courseH) {
    ctx.fillRect(0, y, w, 1.5);
    const offset = (row % 2) * (brickW * 0.5);
    for (let x = offset; x < w; x += brickW) {
      ctx.fillRect(x, y, 1.2, courseH);
    }
  }
  ctx.fillStyle = 'rgba(255, 248, 236, 0.03)';
  for (let y = 1.5; y < h; y += courseH) {
    ctx.fillRect(0, y, w, 1);
  }

  // Subtle organic painterly tooth & weathered masonry flecks
  for (let i = 0; i < 320; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,242,0.03)' : 'rgba(16,12,14,0.045)';
    ctx.fillRect(rand() * w, rand() * h, 3 + rand() * 12, 2 + rand() * 7);
  }

  // Soft weathered terracotta brick edge vignette so mural blends naturally onto building walls
  const edgeGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.36, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  edgeGrad.addColorStop(0.0, 'rgba(84, 42, 30, 0.0)');
  edgeGrad.addColorStop(0.74, 'rgba(72, 34, 24, 0.14)');
  edgeGrad.addColorStop(1.0, 'rgba(54, 24, 18, 0.54)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
  greyArmsGeo: THREE.BufferGeometry;
  blackArmsGeo: THREE.BufferGeometry;
  greyHeadGeo: THREE.BufferGeometry;
  blackHeadGeo: THREE.BufferGeometry;
  eyeNoseGeo: THREE.BufferGeometry;
  greyTailBaseGeo: THREE.BufferGeometry;
  blackTailBaseGeo: THREE.BufferGeometry;
  greyTailTipGeo: THREE.BufferGeometry;
  blackTailTipGeo: THREE.BufferGeometry;
  bagelGeo: THREE.BufferGeometry;
  shadowGeo: THREE.CircleGeometry;
  furTex: THREE.Texture;
  greyFurMat: THREE.MeshStandardMaterial;
  blackFurMat: THREE.MeshStandardMaterial;
  eyeNoseMat: THREE.MeshStandardMaterial;
  bagelTex: THREE.CanvasTexture;
  bagelMat: THREE.MeshStandardMaterial;
  shadowTex: THREE.CanvasTexture;
  shadowMat: THREE.MeshBasicMaterial;
  greyBodyInst: THREE.InstancedMesh;
  blackBodyInst: THREE.InstancedMesh;
  greyArmsInst: THREE.InstancedMesh;
  blackArmsInst: THREE.InstancedMesh;
  greyHeadInst: THREE.InstancedMesh;
  blackHeadInst: THREE.InstancedMesh;
  eyeNoseInst: THREE.InstancedMesh;
  greyTailBaseInst: THREE.InstancedMesh;
  blackTailBaseInst: THREE.InstancedMesh;
  greyTailTipInst: THREE.InstancedMesh;
  blackTailTipInst: THREE.InstancedMesh;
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
  readonly heroMuralGroup = new THREE.Group();
  readonly chunkMuralGroup = new THREE.Group();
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
  private readonly muralBrickPbr: PbrMapSet;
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

  // Pre-allocated scratch math objects for zero-GC instanced squirrel animation
  private readonly sqBodyMat = new THREE.Matrix4();
  private readonly sqArmsMat = new THREE.Matrix4();
  private readonly sqTailBaseMat = new THREE.Matrix4();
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

    // Precompute constant bagel local transform in squirrel arms space (held cleanly between both paws!)
    this.sqBagelLocalMat.compose(
      new THREE.Vector3(0, 0.45 * SQ_CM, 7.65 * SQ_CM),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, 0.12, 0.08, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    );

    this.muralMats = Array.from({ length: MURAL_VARIANT_COUNT }, (_, i) =>
      new THREE.MeshStandardMaterial({
        map: createMuralTexture(i),
        roughness: 0.84,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.muralBrickPbr = loadPbrMaps('brick', {
      loadDiff: false,
      hasRough: true,
      repeatX: 3.5,
      repeatY: 3.5,
      onNorLoad: (tex) => {
        for (const m of this.muralMats) {
          m.normalMap = tex;
          m.normalScale.set(0.55, 0.55);
          m.needsUpdate = true;
        }
      },
      onRoughLoad: (tex) => {
        for (const m of this.muralMats) {
          m.roughnessMap = tex;
          m.roughness = 0.92;
          m.needsUpdate = true;
        }
      },
    });

    this.humanLib = new HumanModelLibrary({ isLowQuality: this.isLowQuality });
    this.makeHumanCrowd = new MakeHumanCrowd({ maxPeople: 180 });
    this.proceduralDogs = new ProceduralDogBridge({ isLowQuality: this.isLowQuality });
    this.crowdSteering = new YukaCrowdSteering();
    this.shopPois = HERO_MONTREAL_SHOPS.map((s) => ({ x: s.x, z: s.z }));
    this.benchStoneMat = new THREE.MeshStandardMaterial({ color: 0xc9c2b5, roughness: 0.86 });
    this.benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7a5638, roughness: 0.78 });

    // Organic Sculpted Instanced Chonky Montréal Squirrels (fur-fin shader + double-joint S-curve tail + bagels!)
    const greyParts = buildSquirrelSubAssemblies('grey');
    const blackParts = buildSquirrelSubAssemblies('black');
    const eyeNoseGeo = buildSquirrelEyeNoseGeometry();
    const bagelGeo = buildMontrealBagelGeometry();
    const shadowGeo = new THREE.CircleGeometry(0.26, 16);
    shadowGeo.rotateX(-Math.PI / 2);

    const furTex = createSquirrelFurTexture();
    const greyFurMat = createSquirrelFurMaterial(furTex, 0.92, 'mtl-squirrel-fur-grey-v2');
    const blackFurMat = createSquirrelFurMaterial(furTex, 0.78, 'mtl-squirrel-fur-black-v2');
    const eyeNoseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.08,
      metalness: 0.06,
    });

    const bagelTex = createBagelTexture();
    const bagelMat = new THREE.MeshStandardMaterial({
      map: bagelTex,
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0x241404,
      emissiveIntensity: 0.06,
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

    const greyBodyInst = new THREE.InstancedMesh(greyParts.bodyGeo, greyFurMat, greyCount);
    const blackBodyInst = new THREE.InstancedMesh(blackParts.bodyGeo, blackFurMat, blackCount);
    const greyArmsInst = new THREE.InstancedMesh(greyParts.armsGeo, greyFurMat, greyCount);
    const blackArmsInst = new THREE.InstancedMesh(blackParts.armsGeo, blackFurMat, blackCount);
    const greyHeadInst = new THREE.InstancedMesh(greyParts.headGeo, greyFurMat, greyCount);
    const blackHeadInst = new THREE.InstancedMesh(blackParts.headGeo, blackFurMat, blackCount);
    const eyeNoseInst = new THREE.InstancedMesh(eyeNoseGeo, eyeNoseMat, totalSquirrels);
    const greyTailBaseInst = new THREE.InstancedMesh(greyParts.tailBaseGeo, greyFurMat, greyCount);
    const blackTailBaseInst = new THREE.InstancedMesh(blackParts.tailBaseGeo, blackFurMat, blackCount);
    const greyTailTipInst = new THREE.InstancedMesh(greyParts.tailTipGeo, greyFurMat, greyCount);
    const blackTailTipInst = new THREE.InstancedMesh(blackParts.tailTipGeo, blackFurMat, blackCount);
    const bagelInst = new THREE.InstancedMesh(bagelGeo, bagelMat, bagelCount);
    const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, totalSquirrels);

    greyBodyInst.castShadow = !this.isLowQuality;
    blackBodyInst.castShadow = !this.isLowQuality;
    greyArmsInst.castShadow = false;
    blackArmsInst.castShadow = false;
    greyHeadInst.castShadow = false;
    blackHeadInst.castShadow = false;
    eyeNoseInst.castShadow = false;
    greyTailBaseInst.castShadow = false;
    blackTailBaseInst.castShadow = false;
    greyTailTipInst.castShadow = false;
    blackTailTipInst.castShadow = false;
    bagelInst.castShadow = false;
    shadowInst.castShadow = false;
    shadowInst.receiveShadow = false;

    // Instances span the full city; disable origin-centered base-geometry frustum culling
    for (const inst of [
      greyBodyInst,
      blackBodyInst,
      greyArmsInst,
      blackArmsInst,
      greyHeadInst,
      blackHeadInst,
      eyeNoseInst,
      greyTailBaseInst,
      blackTailBaseInst,
      greyTailTipInst,
      blackTailTipInst,
      bagelInst,
      shadowInst,
    ]) {
      inst.frustumCulled = false;
    }

    this.squirrelAssets = {
      greyBodyGeo: greyParts.bodyGeo,
      blackBodyGeo: blackParts.bodyGeo,
      greyArmsGeo: greyParts.armsGeo,
      blackArmsGeo: blackParts.armsGeo,
      greyHeadGeo: greyParts.headGeo,
      blackHeadGeo: blackParts.headGeo,
      eyeNoseGeo,
      greyTailBaseGeo: greyParts.tailBaseGeo,
      blackTailBaseGeo: blackParts.tailBaseGeo,
      greyTailTipGeo: greyParts.tailTipGeo,
      blackTailTipGeo: blackParts.tailTipGeo,
      bagelGeo,
      shadowGeo,
      furTex,
      greyFurMat,
      blackFurMat,
      eyeNoseMat,
      bagelTex,
      bagelMat,
      shadowTex,
      shadowMat,
      greyBodyInst,
      blackBodyInst,
      greyArmsInst,
      blackArmsInst,
      greyHeadInst,
      blackHeadInst,
      eyeNoseInst,
      greyTailBaseInst,
      blackTailBaseInst,
      greyTailTipInst,
      blackTailTipInst,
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

    // Orange construction cones removed permanently; empty group kept hidden for compatibility.
    this.coneGroup.visible = false;
    // Curated real-address HERO_MURALS (1420 Crescent, 53 Napoléon & MURAL Festival gallery)
    // plus non-portrait MURAL Festival dynamic murals along Boulevard Saint-Laurent.
    this.heroMuralGroup.name = 'hero-montreal-murals';
    this.chunkMuralGroup.name = 'st-laurent-chunk-murals';
    this.heroMuralGroup.visible = true;
    this.chunkMuralGroup.visible = true;
    this.muralGroup.visible = true;
    this.muralGroup.add(this.heroMuralGroup, this.chunkMuralGroup);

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
    this.buildChonkySquirrels();
    this.buildCrowdClusters();
    this.buildSeatedLoungers();
    this.buildParkDogs();
  }

  /** @deprecated Real Montreal mode removed; kept as harmless no-op for caller compatibility. */
  setRealMontreal(_enabled: boolean): void {}

  /** @deprecated Real Montreal mode removed; kept as harmless no-op for caller compatibility. */
  setRealMontrealMode(_enabled: boolean): void {}

  isRealMontreal(): boolean {
    return false;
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
   * Place all 11 ray-verified unoccluded real-address Montréal murals (1420 Rue Crescent,
   * 53 Rue Napoléon / Boul. Saint-Laurent, MURAL Festival & MU Montréal), merged by texture.
   */
  private buildSignatureLandmarkMurals(): void {
    const byMat: THREE.BufferGeometry[][] = Array.from(
      { length: this.muralMats.length },
      () => [],
    );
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
      this.heroMuralGroup.add(mesh);
    }
  }

  /**
   * Mount painterly non-portrait MURAL Festival artworks onto prominent street-facing brick walls
   * strictly along the Boulevard Saint-Laurent corridor, raised above ground-floor shopfronts.
   */
  addChunkMurals(chunkKey: string, walls: MuralWallCandidate[]): void {
    if (this.chunkMuralMeshes.has(chunkKey) || walls.length === 0) return;
    const added: THREE.Mesh[] = [];
    const picked: MuralWallCandidate[] = [];

    for (let i = 0; i < walls.length && picked.length < 4; i++) {
      const w = walls[i];
      if (!isInSaintLaurentMuralCorridor(w.x, w.z)) continue;
      // Avoid double-layering on top of our curated HERO_MURALS
      let nearHero = false;
      for (let hIdx = 0; hIdx < HERO_MURALS.length; hIdx++) {
        const hm = HERO_MURALS[hIdx];
        if (Math.hypot(w.x - hm.x, w.z - hm.z) < 26) {
          nearHero = true;
          break;
        }
      }
      if (nearHero) continue;
      picked.push(w);
    }

    // Reserve variants 0 & 1 exclusively for the two real-address Leonard Cohen murals
    const nonPortraitCount = Math.max(1, this.muralMats.length - 2);
    picked.forEach((w, idx) => {
      const muralW = Math.min(w.width * 0.82, 16);
      const muralH = Math.min(w.height - 4.4, Math.min(w.height * 0.66, 15));
      if (muralW < 6 || muralH < 5.0) return;

      const hash = Math.abs(Math.floor(w.x * 0.37 + w.z * 0.61 + idx)) % nonPortraitCount;
      const geo = new THREE.PlaneGeometry(muralW, muralH);
      const mesh = new THREE.Mesh(geo, this.muralMats[2 + hash]);

      // Offset +0.26 m outward and +4.2 m up so zero z-fighting with brick facades or ground-floor shops
      mesh.position.set(w.x + w.nx * 0.26, w.y + muralH * 0.5 + 4.2, w.z + w.nz * 0.26);
      mesh.rotation.y = Math.atan2(w.nx, w.nz);
      this.chunkMuralGroup.add(mesh);
      added.push(mesh);
    });

    if (added.length > 0) {
      this.chunkMuralMeshes.set(chunkKey, added);
    }
  }

  removeChunkMurals(chunkKey: string): void {
    const meshes = this.chunkMuralMeshes.get(chunkKey);
    if (!meshes) return;
    for (const m of meshes) {
      this.chunkMuralGroup.remove(m);
      m.geometry.dispose();
    }
    this.chunkMuralMeshes.delete(chunkKey);
  }

  /**
   * Populate verified zero-collision chonky Montreal squirrels (Eastern Grey & Montreal Black morphs)
   * across park zones into GPU-instanced articulated rigs (body/arms/head/tailBase/tailTip + glossy eyes + bagels + shadows).
   */
  private buildChonkySquirrels(): void {
    const a = this.squirrelAssets;
    this.squirrelGroup.add(
      a.greyBodyInst,
      a.blackBodyInst,
      a.greyArmsInst,
      a.blackArmsInst,
      a.greyHeadInst,
      a.blackHeadInst,
      a.eyeNoseInst,
      a.greyTailBaseInst,
      a.blackTailBaseInst,
      a.greyTailTipInst,
      a.blackTailTipInst,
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
      this.writeSquirrelInstanceMatrices(
        agent,
        agent.baseX,
        groundY,
        agent.baseZ,
        0,
        0,
        0,
        0,
        0.04,
        0,
        0,
        0,
        0,
        0,
        0,
      );
    });

    a.greyBodyInst.instanceMatrix.needsUpdate = true;
    a.blackBodyInst.instanceMatrix.needsUpdate = true;
    a.greyArmsInst.instanceMatrix.needsUpdate = true;
    a.blackArmsInst.instanceMatrix.needsUpdate = true;
    a.greyHeadInst.instanceMatrix.needsUpdate = true;
    a.blackHeadInst.instanceMatrix.needsUpdate = true;
    a.eyeNoseInst.instanceMatrix.needsUpdate = true;
    a.greyTailBaseInst.instanceMatrix.needsUpdate = true;
    a.blackTailBaseInst.instanceMatrix.needsUpdate = true;
    a.greyTailTipInst.instanceMatrix.needsUpdate = true;
    a.blackTailTipInst.instanceMatrix.needsUpdate = true;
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
    armsPitchX: number,
    headPitchX: number,
    headYawY: number,
    headRollZ: number,
    tailBasePitchX: number,
    tailBaseRollZ: number,
    tailTipPitchX: number,
    tailTipRollZ: number,
  ): void {
    const a = this.squirrelAssets;

    // 1. World body matrix (ground pivot + bounding hop + spine flex pitch/roll + uniform scale)
    this.sqEuler.set(bodyPitchX, s.currentRotY, bodyRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(currX, groundY + hop, currZ);
    this.sqScale.setScalar(s.scale);
    this.sqBodyMat.compose(this.sqPos, this.sqQuat, this.sqScale);

    const bodyInst = s.morph === 'grey' ? a.greyBodyInst : a.blackBodyInst;
    const armsInst = s.morph === 'grey' ? a.greyArmsInst : a.blackArmsInst;
    const headInst = s.morph === 'grey' ? a.greyHeadInst : a.blackHeadInst;
    const tailBaseInst = s.morph === 'grey' ? a.greyTailBaseInst : a.blackTailBaseInst;
    const tailTipInst = s.morph === 'grey' ? a.greyTailTipInst : a.blackTailTipInst;
    bodyInst.setMatrixAt(s.morphIdx, this.sqBodyMat);

    // 2. Articulated front arms/paws matrix (shoulder pivot) + attached St-Viateur bagel!
    this.sqEuler.set(armsPitchX, 0, 0, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(SQ_SHOULDER_PIVOT[0], SQ_SHOULDER_PIVOT[1], SQ_SHOULDER_PIVOT[2]);
    this.sqScale.set(1, 1, 1);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqArmsMat.multiplyMatrices(this.sqBodyMat, this.sqLocalMat);
    armsInst.setMatrixAt(s.morphIdx, this.sqArmsMat);

    if (s.bagelIdx >= 0) {
      this.sqSubMat.multiplyMatrices(this.sqArmsMat, this.sqBagelLocalMat);
      a.bagelInst.setMatrixAt(s.bagelIdx, this.sqSubMat);
    }

    // 3. Expressive head + glossy eye/nose matrix (neck pivot)
    this.sqEuler.set(headPitchX, headYawY, headRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(SQ_NECK_PIVOT[0], SQ_NECK_PIVOT[1], SQ_NECK_PIVOT[2]);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqSubMat.multiplyMatrices(this.sqBodyMat, this.sqLocalMat);
    headInst.setMatrixAt(s.morphIdx, this.sqSubMat);
    a.eyeNoseInst.setMatrixAt(s.id, this.sqSubMat);

    // 4. Two-segment S-curve fluffy tail (base joint + phase-lagged whip tip joint!)
    this.sqEuler.set(tailBasePitchX, 0, tailBaseRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(SQ_TAIL_BASE_PIVOT[0], SQ_TAIL_BASE_PIVOT[1], SQ_TAIL_BASE_PIVOT[2]);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqTailBaseMat.multiplyMatrices(this.sqBodyMat, this.sqLocalMat);
    tailBaseInst.setMatrixAt(s.morphIdx, this.sqTailBaseMat);

    this.sqEuler.set(tailTipPitchX, 0, tailTipRollZ, 'YXZ');
    this.sqQuat.setFromEuler(this.sqEuler);
    this.sqPos.set(SQ_TAIL_TIP_REL_PIVOT[0], SQ_TAIL_TIP_REL_PIVOT[1], SQ_TAIL_TIP_REL_PIVOT[2]);
    this.sqLocalMat.compose(this.sqPos, this.sqQuat, this.sqScale);
    this.sqSubMat.multiplyMatrices(this.sqTailBaseMat, this.sqLocalMat);
    tailTipInst.setMatrixAt(s.morphIdx, this.sqSubMat);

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
    return sampleOldPortSurfaceY(x, z, rawGroundY) + yOffset;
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
        const baseY = sampleOldPortSurfaceY(px, pz, rawGroundY);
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
      const baseY = sampleOldPortSurfaceY(spot.x, spot.z, rawY) + spot.yOffset;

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
      const baseY = sampleOldPortSurfaceY(s.x, s.z, rawY) + s.yOff;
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
    const [fr, en] = WARM_BELL_LINES[this.bubbleSeq++ % WARM_BELL_LINES.length];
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
              realMontreal: false,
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
            ? WARM_BELL_LINES
            : isSnowing
              ? SNOW_LINES
              : isRaining
                ? RAIN_LINES
                : isNight
                  ? WARM_NIGHT_LINES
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
            realMontreal: false,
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
      let boundWave = 0;
      let boundEnv = 0;
      let isMoving = false;
      let moveDir = 1;

      if (s.scamperRadius > 0) {
        let offset: number;
        let burstPhase = 0;
        if (u < 1.45) {
          burstPhase = u / 1.45;
          const smooth = burstPhase * burstPhase * (3 - 2 * burstPhase);
          offset = (-1 + 2 * smooth) * s.scamperRadius;
          isMoving = true;
          moveDir = 1;
        } else if (u < 4.2) {
          offset = s.scamperRadius;
        } else if (u < 5.65) {
          burstPhase = (u - 4.2) / 1.45;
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
          // Quadrupedal bounding hop gait & spine flex (boris-bikes fox/squirrel inspired)
          boundEnv = Math.sin(burstPhase * Math.PI) * s.waddleBlend;
          const stridePhase = burstPhase * 3.0;
          const frac = stridePhase - Math.floor(stridePhase);
          const arc = Math.sin(frac * Math.PI);
          hop = arc * 0.145 * boundEnv;
          // Spine leans forward into bound, flexes nose-up on launch and pitches forward over apex
          bodyPitchX = (0.38 + Math.cos(frac * Math.PI * 2) * 0.24) * boundEnv;
          bodyRollZ = Math.sin(stridePhase * Math.PI * 2) * 0.055 * boundEnv;
          boundWave = Math.sin(stridePhase * Math.PI * 2 - 0.7) * boundEnv;
        }
      } else {
        // Anchored on canal stone coping: energetic hop-in-place
        hop = Math.abs(Math.sin(t * 2.6 + s.phase)) * 0.07 * s.waddleBlend;
        bodyRollZ = Math.sin(t * 2.6 + s.phase) * 0.06 * s.waddleBlend;
      }

      s.currX = currX;
      s.currZ = currZ;

      const groundY =
        s.surface === 'coping'
          ? s.copingTopY
          : this.terrain.getHeight(currX, currZ) + s.yOffset;

      // Fearless r/montreal stare-down vs bounding travel heading vs alert scanning
      let targetYaw: number;
      if (staring) {
        targetYaw = Math.atan2(riderX - currX, riderZ - currZ);
      } else if (isMoving && s.scamperRadius > 0) {
        targetYaw = Math.atan2(
          Math.cos(s.scamperAngle) * moveDir,
          Math.sin(s.scamperAngle) * moveDir,
        );
      } else {
        targetYaw = s.baseRotY + Math.sin(t * 0.45 + s.phase) * 0.35;
      }
      const yawDiff = Math.atan2(
        Math.sin(targetYaw - s.currentRotY),
        Math.cos(targetYaw - s.currentRotY),
      );
      s.currentRotY += yawDiff * Math.min(1, dt * (staring ? 8 : isMoving ? 7 : 2.5));

      // Nibble-nibble-freeze-stare cycle + double-joint S-curve fluffy tail flick physics!
      const chattering = s.chatterAnimTimer > 0;
      const cyc = (((t + s.phase) % 7.4) + 7.4) % 7.4;
      const alertUp = Math.max(
        sqSmoothstep(4.4, 4.6, cyc) * (1 - sqSmoothstep(6.7, 7.0, cyc)),
        staring ? 1 : 0,
        boundEnv,
      );
      const munch = (1 - alertUp) * (s.hasBagel ? 1.0 : 0.45);
      const nibble = Math.sin(t * 46 + s.phase) * munch;
      const scanLook =
        (sqSmoothstep(4.75, 4.9, cyc) * (1 - sqSmoothstep(5.6, 5.75, cyc)) -
          sqSmoothstep(5.6, 5.75, cyc) * (1 - sqSmoothstep(6.5, 6.7, cyc)) * 0.72) *
        (1 - boundEnv) *
        (staring ? 0.2 : 1.0);

      // Arms reach during bounding hop, tuck & bob rapidly with bagel during nibbling!
      const armsPitchX =
        -0.34 * boundEnv + (nibble * 0.025 + alertUp * 0.14) * (1 - boundEnv);

      // Head levels smoothly against spine flex while bounding, nibbles down when munching
      const headPitchX =
        -bodyPitchX * 0.62 +
        (0.08 * munch + nibble * 0.032 - alertUp * 0.11) * (1 - boundEnv) +
        (chattering ? Math.sin(t * 28 + s.phase) * 0.11 : 0);
      const headYawY = scanLook * 0.52;
      const headRollZ =
        scanLook * 0.09 + Math.sin(t * (staring ? 2.2 : 1.3) + s.phase) * (staring ? 0.07 : 0.04);

      // Double-joint fluffy S-curve tail flick (tip whips with higher amplitude & phase lag!)
      const pulse = (timeVal: number, period: number, width: number) => {
        const px = ((timeVal % period) + period) % period;
        return px < width ? px / width : 0;
      };
      const f1 = pulse(t + s.phase, chattering ? 0.9 : 3.7, chattering ? 0.7 : 0.75);
      const f2 = pulse(t + s.phase + 1.2, chattering ? 0.9 : 3.7, 0.5);
      const k1 = f1 ? Math.sin(f1 * Math.PI * 6) * (1 - f1) * (chattering ? 1.85 : staring ? 1.35 : 1.0) : 0;
      const k2 = f2 ? Math.sin(f2 * Math.PI * 4) * (1 - f2) * (chattering ? 1.6 : 1.0) : 0;

      // Tail trails backward dynamically during bounding hops, arches & flicks upright when paused
      const tailBasePitchX =
        -0.52 * boundEnv +
        boundWave * 0.14 +
        (k1 * 0.09 + Math.sin(t * 1.4 + s.phase) * 0.025) * (1 - boundEnv);
      const tailBaseRollZ =
        Math.sin(t * 0.95 + s.phase) * 0.045 + k2 * 0.08;
      const tailTipPitchX =
        -0.25 * boundEnv -
        boundWave * 0.24 +
        (-k1 * 0.28 + Math.sin(t * 1.4 + s.phase - 0.8) * 0.065) * (1 - boundEnv);
      const tailTipRollZ =
        Math.sin(t * 0.95 + s.phase - 0.7) * 0.09 + k2 * 0.24;

      this.writeSquirrelInstanceMatrices(
        s,
        currX,
        groundY,
        currZ,
        hop,
        bodyPitchX,
        bodyRollZ,
        armsPitchX,
        headPitchX,
        headYawY,
        headRollZ,
        tailBasePitchX,
        tailBaseRollZ,
        tailTipPitchX,
        tailTipRollZ,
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
      sqA.greyArmsInst.instanceMatrix.needsUpdate = true;
      sqA.greyHeadInst.instanceMatrix.needsUpdate = true;
      sqA.greyTailBaseInst.instanceMatrix.needsUpdate = true;
      sqA.greyTailTipInst.instanceMatrix.needsUpdate = true;
    }
    if (blackDirty) {
      sqA.blackBodyInst.instanceMatrix.needsUpdate = true;
      sqA.blackArmsInst.instanceMatrix.needsUpdate = true;
      sqA.blackHeadInst.instanceMatrix.needsUpdate = true;
      sqA.blackTailBaseInst.instanceMatrix.needsUpdate = true;
      sqA.blackTailTipInst.instanceMatrix.needsUpdate = true;
    }
    if (greyDirty || blackDirty) {
      sqA.eyeNoseInst.instanceMatrix.needsUpdate = true;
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
    // Dispose merged hero mural geometries + Saint-Laurent chunk mural plane geometries
    for (const grp of [this.heroMuralGroup, this.chunkMuralGroup]) {
      for (const child of [...grp.children]) {
        grp.remove(child);
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
        }
      }
    }
    this.chunkMuralMeshes.clear();

    for (const m of this.muralMats) {
      m.map?.dispose();
      m.dispose();
    }
    this.muralBrickPbr.dispose();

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

    // Dispose all squirrel InstancedMeshes, sculpted geometries, fur materials & textures
    const sq = this.squirrelAssets;
    sq.greyBodyInst.dispose();
    sq.blackBodyInst.dispose();
    sq.greyArmsInst.dispose();
    sq.blackArmsInst.dispose();
    sq.greyHeadInst.dispose();
    sq.blackHeadInst.dispose();
    sq.eyeNoseInst.dispose();
    sq.greyTailBaseInst.dispose();
    sq.blackTailBaseInst.dispose();
    sq.greyTailTipInst.dispose();
    sq.blackTailTipInst.dispose();
    sq.bagelInst.dispose();
    sq.shadowInst.dispose();
    sq.greyBodyGeo.dispose();
    sq.blackBodyGeo.dispose();
    sq.greyArmsGeo.dispose();
    sq.blackArmsGeo.dispose();
    sq.greyHeadGeo.dispose();
    sq.blackHeadGeo.dispose();
    sq.eyeNoseGeo.dispose();
    sq.greyTailBaseGeo.dispose();
    sq.blackTailBaseGeo.dispose();
    sq.greyTailTipGeo.dispose();
    sq.blackTailTipGeo.dispose();
    sq.bagelGeo.dispose();
    sq.shadowGeo.dispose();
    sq.furTex.dispose();
    sq.greyFurMat.dispose();
    sq.blackFurMat.dispose();
    sq.eyeNoseMat.dispose();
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

    this.coneGroup.clear();
  }
}
