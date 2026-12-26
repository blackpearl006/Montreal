import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import { sampleLachineCanalCopingY } from './lachineCanal';
import { computeStereoPan } from './ambientZones';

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

/** Warm welcoming Montreal bell greetings (Gentle default mode: realMontreal === false). */
const WARM_BELL_LINES: [string, string][] = [
  ['Bonjour! Belle balade en BIXI!', 'Bonjour! Lovely BIXI ride!'],
  ['Bienvenue à Montréal! Profitez du café!', 'Welcome to Montreal! Enjoy the cafés!'],
  ['Allô! Super belle journée pour pédaler!', 'Hey there! What a gorgeous day to ride!'],
  ['Salut! Bonne visite du quartier!', 'Hi! Enjoy exploring the neighbourhood!'],
  ['Profitez du café et des murales!', 'Enjoy the cafés and street murals!'],
  ['Bonjour! Un petit croissant au coin?', 'Bonjour! Grabbing a croissant around the corner?'],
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

/** Warm neighborhood chatter (Gentle default mode: zero STM delays, zero orange cones). */
const WARM_CHATTER_LINES: [string, string][] = [
  ['Un café pis un bagel St-Viateur?', 'Coffee and a St-Viateur bagel?'],
  ['St-Viateur ou Fairmount? Le grand débat montréalais!', 'St-Viateur or Fairmount? The eternal Montreal bagel debate!'],
  ['Un cortado troisième vague au lait d’avoine — classique Montréal!', 'Third-wave oat-milk cortado — peak Montreal!'],
  ['Belle journée pour un BIXI!', 'Lovely day for a BIXI!'],
  ['Regarde la murale sur le coin!', 'Check out the mural on the corner!'],
  ['Allô! Bienvenue à Montréal!', 'Hey! Welcome to Montreal!'],
];

/** Full Real Montreal chatter adding classic STM & orange cone banter (realMontreal === true). */
const REAL_CHATTER_LINES: [string, string][] = [
  ...WARM_CHATTER_LINES,
  ['40 minutes d’attente pis 3 autobus STM arrivent en même temps!', 'Wait 40 minutes and 3 STM buses arrive back-to-back!'],
  ['Les cônes orange se multiplient pendant la nuit, je te jure!', 'I swear the orange cones multiply overnight!'],
];

const SNOW_LINES: [string, string][] = [
  ['Un BIXI dans la neige?! T’es ben brave!', 'A BIXI in the snow?! You’re brave!'],
  ['Y fait frette aujourd’hui, hein!', 'Freezing out today, eh!'],
  ['Attention, ça glisse sur la sloche!', 'Careful, slippery slush ahead!'],
];

const RAIN_LINES: [string, string][] = [
  ['Y mouille à siaux! Beau courage en BIXI!', 'It’s pouring buckets! Brave BIXI ride!'],
  ['Attention, l’asphalte est glissante sous la pluie!', 'Careful, slick asphalt in the rain!'],
  ['T’as pas de parapluie sur ton BIXI, hein?', 'No umbrella on that BIXI, eh?'],
  ['Pluie à Montréal — au moins y’a moins de trafic!', 'Rain in Montreal — at least less traffic!'],
];

/** Warm evening lines (Gentle default mode: zero pothole warning). */
const WARM_NIGHT_LINES: [string, string][] = [
  ['Allume ta lumière, il fait noir ce soir!', 'Check your light, it’s dark out tonight!'],
  ['Belle ride de soir dans le centre-ville!', 'Nice evening ride through downtown!'],
  ['Montréal brille ben fort la nuit, hein?', 'Montreal sure shines bright at night, eh?'],
];

/** Real Montreal night lines including dark pothole warning (realMontreal === true). */
const REAL_NIGHT_LINES: [string, string][] = [
  ...WARM_NIGHT_LINES,
  ['Attention aux nids-de-poule dans le noir!', 'Watch for potholes in the dark!'],
];

/** Orange construction cone banter (Real Montreal mode ONLY: realMontreal === true). */
const CONE_LINES: [string, string][] = [
  ['Encore des cônes orange… bienvenue à Montréal!', 'Orange cones again… welcome to Montreal!'],
  ['Détour! Toujours en construction icitte!', 'Detour! Forever under construction!'],
  ['Classique Montréal : un cône pour surveiller les autres cônes!', 'Classic Montreal: one cone just to supervise the other cones!'],
];

const HILL_LINES: [string, string][] = [
  ['Allez, lâche pas la côte du mont Royal!', 'Come on, don’t give up on Mount Royal!'],
  ['Ça brûle les mollets, hein?', 'Feeling it in the calves, eh?'],
];

const SQUIRREL_LINES: [string, string][] = [
  ['Regarde cet écureuil — trois bagels St-Viateur dans le bedon!', 'Look at that absolute unit of a squirrel — three St-Viateur bagels deep!'],
  ['Les écureuils de Montréal sont rendus gros comme des chats cette année!', 'Montreal squirrels are literally cat-sized this year!'],
  ['Y’a volé un bagel au sésame entier! Zéro peur!', 'It stole an entire sesame bagel and has zero fear!'],
  ['Écureuil de Montréal : trop dodu pour grimper, il te fixe.', 'Montreal squirrel: too chonky to climb, just staring you down.'],
];

type CultureCategory = 'canal' | 'church' | 'conference' | 'nightlife';

const CULTURE_LINES: Record<CultureCategory, [string, string][]> = {
  canal: [
    ['15°C au Canal de Lachine — tout Montréal est sur le gazon!', '15°C at Lachine Canal — all of Montreal is picnicking on the grass!'],
    ['Un café glacé au bord du canal, c’est imbattable!', 'Iced coffee by the Lachine Canal — unbeatable!'],
  ],
  church: [
    ['La ville aux cent clochers — lève les yeux!', 'The City of a Hundred Steeples — look up!'],
    ['La basilique Notre-Dame est magnifique!', 'Notre-Dame Basilica looks breathtaking!'],
  ],
  conference: [
    ['Tu vas au talk de Computer Vision ou à l’after-party Startupfest?', 'Heading to the Computer Vision talk or the Startupfest after-party?'],
    ['Tout Mila et ALL IN AI sont au café du coin!', 'Half of Mila and ALL IN AI is working from that corner café!'],
    ['Pitch de startup sur la terrasse après le demo day!', 'Startup pitch on the terrasse right after demo day!'],
  ],
  nightlife: [
    ['Saint-Laurent ou Crescent pour le party ce soir?', 'Saint-Laurent or Crescent for nightlife tonight?'],
    ['Ça brasse au Quartier des Spectacles ce soir!', 'Quartier des Spectacles is buzzing with live music tonight!'],
    ['On se rejoint aux Tam-Tams dimanche ou à Piknic Électronik!', 'See you at Sunday Tam-Tams or Piknic Électronik!'],
  ],
};

interface CulturalHotspotDef {
  id: string;
  category: CultureCategory;
  x: number;
  z: number;
  radius: number;
  preferredLineIdx?: number;
}

const CULTURAL_HOTSPOTS: CulturalHotspotDef[] = [
  // Lachine Canal grassy banks & Peel Basin (re-aligned to new lachine-canal spawn)
  { id: 'canal-west', category: 'canal', x: 345, z: 1968, radius: 135 },
  { id: 'canal-mid', category: 'canal', x: 560, z: 1825, radius: 135 },
  { id: 'canal-east', category: 'canal', x: 720, z: 1690, radius: 135 },
  { id: 'canal-peel', category: 'canal', x: 351, z: 1556, radius: 120 },

  // Iconic Montreal Churches ("La ville aux cent clochers")
  { id: 'church-notre-dame', category: 'church', x: 928, z: 56, radius: 95, preferredLineIdx: 1 },
  { id: 'church-christ-church', category: 'church', x: -164, z: 145, radius: 75, preferredLineIdx: 0 },
  { id: 'church-mary-queen', category: 'church', x: -23, z: 645, radius: 85, preferredLineIdx: 0 },
  { id: 'church-st-patricks', category: 'church', x: 265, z: 156, radius: 80, preferredLineIdx: 0 },
  { id: 'church-st-jean-baptiste', category: 'church', x: -640, z: -1711, radius: 95, preferredLineIdx: 0 },
  { id: 'church-oratory', category: 'church', x: -3807, z: 1456, radius: 240, preferredLineIdx: 0 },

  // Startup & Computer Vision Conferences (Palais des congrès, Old Port Startupfest, Downtown tech corridor)
  { id: 'conf-palais', category: 'conference', x: 624, z: 66, radius: 105, preferredLineIdx: 0 },
  { id: 'conf-startupfest', category: 'conference', x: 1275, z: 248, radius: 115, preferredLineIdx: 2 },
  { id: 'conf-downtown-ai', category: 'conference', x: -205, z: 335, radius: 80, preferredLineIdx: 1 },

  // Nightlife, Festivals & Sunday Tam-Tams
  { id: 'night-qds', category: 'nightlife', x: 109, z: -311, radius: 115, preferredLineIdx: 1 },
  { id: 'night-st-laurent', category: 'nightlife', x: -468, z: -944, radius: 115, preferredLineIdx: 0 },
  { id: 'night-crescent', category: 'nightlife', x: -648, z: 789, radius: 105, preferredLineIdx: 0 },
  { id: 'night-tamtams', category: 'nightlife', x: -1430, z: -1105, radius: 135, preferredLineIdx: 2 },
];

/**
 * 46 programmatically verified zero-collision Montreal squirrel coordinates
 * (verified against all 130 chunks: zero building interiors, zero car/bike lanes, zero water,
 * with 2–5 visible in the opening 18–72m sightline of all 6 Montreal spawns).
 */
export const SQUIRREL_SPOTS: readonly SquirrelSpotDef[] = [
  // 00–09: Downtown Avenue McGill College, Christ Church, Square Dorchester & McGill Roddick Gates
  { x: -224.5, z: 351.7, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.45 },
  { x: -221.9, z: 340.9, morph: 'black', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.35 },
  { x: -227.8, z: 349.4, morph: 'black', hasBagel: false, scale: 1.6, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.45 },
  { x: -249.3, z: 334.8, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -262.0, z: 326.1, morph: 'black', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -270.9, z: 306.3, morph: 'grey', hasBagel: false, scale: 1.56, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.35 },
  { x: -158.0, z: 128.0, morph: 'grey', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 0.9 },
  { x: -205.0, z: 590.0, morph: 'black', hasBagel: true, scale: 1.64, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -172.0, z: 608.0, morph: 'grey', hasBagel: false, scale: 1.56, surface: 'park', yOffset: 0.06, scamperRadius: 1.0 },
  { x: -520.0, z: 88.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },

  // 10–19: Lachine Canal emerald banks & north dressed greystone coping (spawn + Griffintown + Passerelle Hall)
  { x: 710.6, z: 1686.0, morph: 'grey', hasBagel: true, scale: 1.68, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 724.0, z: 1677.3, morph: 'black', hasBagel: false, scale: 1.6, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 743.6, z: 1675.4, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'coping', yOffset: 1.986, scamperRadius: 0.0 },
  { x: 750.6, z: 1656.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.7 },
  { x: 771.2, z: 1655.6, morph: 'black', hasBagel: false, scale: 1.62, surface: 'coping', yOffset: 2.071, scamperRadius: 0.0 },
  { x: 606.4, z: 1780.1, morph: 'grey', hasBagel: false, scale: 1.62, surface: 'coping', yOffset: 1.708, scamperRadius: 0.0 },
  { x: 576.0, z: 1780.0, morph: 'black', hasBagel: false, scale: 1.58, surface: 'canal_grass', yOffset: 0.055, scamperRadius: 0.9 },
  { x: 522.6, z: 1847.5, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'coping', yOffset: 1.426, scamperRadius: 0.0 },
  { x: 476.7, z: 1856.1, morph: 'black', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 0.9 },
  { x: 360.1, z: 1990.8, morph: 'grey', hasBagel: false, scale: 1.6, surface: 'coping', yOffset: 1.434, scamperRadius: 0.0 },

  // 20–29: Mount Royal Chemin Olmsted (uphill & downhill), Belvédère Kondiaronk, Croix du Mont-Royal & Parc Jeanne-Mance
  { x: -1122.9, z: -903.6, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1141.1, z: -907.4, morph: 'black', hasBagel: false, scale: 1.6, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1148.9, z: -925.6, morph: 'grey', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1091.9, z: -855.0, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1085.1, z: -859.3, morph: 'black', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 0.8 },
  { x: -1495.0, z: 173.0, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -1482.0, z: 165.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'park', yOffset: 0.06, scamperRadius: 1.0 },
  { x: -1534.0, z: -445.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'plaza', yOffset: 0.0, scamperRadius: 1.0 },
  { x: -1420.0, z: -1095.0, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: -1465.0, z: -1125.0, morph: 'black', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },

  // 30–33: Boulevard Saint-Laurent Murals corridor & pocket park
  { x: -248.2, z: -911.0, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -253.0, z: -929.4, morph: 'black', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -267.8, z: -923.6, morph: 'grey', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -380.0, z: -900.8, morph: 'black', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 1.0 },

  // 34–37: Plateau Avenue du Mont-Royal & Parc La Fontaine
  { x: -838.1, z: -2600.7, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -841.2, z: -2619.6, morph: 'black', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: -822.4, z: -2624.2, morph: 'grey', hasBagel: false, scale: 1.58, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.2 },
  { x: -190.0, z: -2380.0, morph: 'black', hasBagel: true, scale: 1.64, surface: 'park', yOffset: 0.06, scamperRadius: 1.2 },

  // 38–45: Old Montreal Rue Notre-Dame, Place d'Armes & Vieux-Port
  { x: 700.0, z: 351.7, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.2 },
  { x: 716.8, z: 342.4, morph: 'black', hasBagel: false, scale: 1.56, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.0 },
  { x: 780.0, z: 222.2, morph: 'grey', hasBagel: false, scale: 1.56, surface: 'sidewalk', yOffset: 0.2, scamperRadius: 0.3 },
  { x: 834.0, z: 12.0, morph: 'grey', hasBagel: true, scale: 1.66, surface: 'plaza', yOffset: 0.0, scamperRadius: 1.1 },
  { x: 846.0, z: 24.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'plaza', yOffset: 0.0, scamperRadius: 1.1 },
  { x: 878.0, z: 36.8, morph: 'grey', hasBagel: true, scale: 1.64, surface: 'plaza', yOffset: 0.0, scamperRadius: 0.8 },
  { x: 895.0, z: 118.0, morph: 'black', hasBagel: false, scale: 1.6, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
  { x: 1195.0, z: 145.0, morph: 'grey', hasBagel: false, scale: 1.58, surface: 'park', yOffset: 0.06, scamperRadius: 1.1 },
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
  // Quartier des Spectacles — 6 festival/partygoers swaying to music
  { x: 109, z: -311, count: 6, radius: 4.4, theme: 'festival', yOffset: 0.21 },
  // Boulevard Saint-Laurent & Rue Crescent — 8 nightlife revelers outside clubs/patios
  { x: -468, z: -944, count: 4, radius: 3.4, theme: 'nightlife', yOffset: 0.21 },
  { x: -648, z: 789, count: 4, radius: 3.4, theme: 'nightlife', yOffset: 0.21 },
  // Palais des congrès & Old Port Startupfest — 6 conference attendees with lanyards/totes
  { x: 624, z: 66, count: 3, radius: 3.1, theme: 'conference', yOffset: 0.21 },
  { x: 1275, z: 248, count: 3, radius: 3.2, theme: 'conference', yOffset: 0.21 },
  // Lachine Canal grassy banks — 6 relaxed Montrealers on verified dry north emerald strip
  { x: 448.0, z: 1900.0, count: 3, radius: 3.5, theme: 'canal', yOffset: 0.06 },
  { x: 726.0, z: 1682.0, count: 3, radius: 3.5, theme: 'canal', yOffset: 0.06 },
  // Parc Jeanne-Mance / Tam-Tams — 6 drum-circle & park revelers swaying to beats
  { x: -1435, z: -1108, count: 6, radius: 4.2, theme: 'tamtams', yOffset: 0.09 },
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
 * Merge multiple BufferGeometries (pos + normal) into a single non-indexed BufferGeometry.
 * Disposes every input geometry after copying so transient buffers never leak.
 */
function mergePlainGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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

  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    offset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Sculpted tapered Montreal coat/jacket torso with natural shoulder slope & subtle turned-up collar.
 * Local origin at torso center (hem y=-0.35, shoulders y=+0.24..0.30, collar y=+0.29..0.36).
 */
function buildSculptedTorsoGeo(): THREE.BufferGeometry {
  const coatProfile = [
    new THREE.Vector2(0.001, -0.35),
    new THREE.Vector2(0.188, -0.345),
    new THREE.Vector2(0.182, -0.22),
    new THREE.Vector2(0.164, -0.05),
    new THREE.Vector2(0.194, 0.1),
    new THREE.Vector2(0.214, 0.2),
    new THREE.Vector2(0.196, 0.258),
    new THREE.Vector2(0.132, 0.292),
    new THREE.Vector2(0.084, 0.304),
    new THREE.Vector2(0.001, 0.306),
  ];
  const body = new THREE.LatheGeometry(coatProfile, 12);
  body.scale(1.0, 1.0, 0.72);

  // Subtle sculpted standing jacket collar hugging the neck
  const collarProfile = [
    new THREE.Vector2(0.082, 0.285),
    new THREE.Vector2(0.104, 0.295),
    new THREE.Vector2(0.112, 0.348),
    new THREE.Vector2(0.094, 0.355),
    new THREE.Vector2(0.076, 0.31),
  ];
  const collar = new THREE.LatheGeometry(collarProfile, 12);
  collar.scale(0.96, 1.0, 0.88);
  collar.rotateX(-0.08);
  collar.translate(0, 0, -0.008);

  return mergePlainGeometries([body, collar]);
}

/**
 * Sculpted ovoid human head with gently tapered lower jawline & chin.
 */
function buildSculptedHeadGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.138, 12, 10);
  geo.scale(0.92, 1.08, 0.98);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < -0.01) {
      // Gentle natural jawline taper below cheekbones
      const jawT = Math.min(1, (-y - 0.01) / 0.14);
      const narrowX = 1 - jawT * 0.22;
      const chinZ = z > 0 ? 1 + jawT * 0.06 : 1 - jawT * 0.14;
      pos.setXYZ(i, x * narrowX, y, z * chinZ);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * 4 varied sculpted Montreal hair silhouettes (short crop, layered bob, high bun, curly crown),
 * all authored in headGroup local space around (0, 0, 0).
 */
function buildSculptedHairGeos(): THREE.BufferGeometry[] {
  // 0: Short cropped / wavy hair cap with subtle nape
  const shortCrown = new THREE.SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  shortCrown.scale(0.95, 1.04, 1.02);
  shortCrown.translate(0, 0.016, -0.014);
  const shortNape = new THREE.SphereGeometry(0.105, 8, 6);
  shortNape.scale(1.04, 0.78, 0.76);
  shortNape.translate(0, -0.032, -0.066);
  const shortGeo = mergePlainGeometries([shortCrown, shortNape]);

  // 1: Layered shoulder-length Montreal bob framing sides & back (face completely open)
  const bobCrown = new THREE.SphereGeometry(0.148, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6);
  bobCrown.scale(0.97, 1.05, 1.03);
  bobCrown.translate(0, 0.02, -0.012);
  const bobBack = new THREE.CapsuleGeometry(0.088, 0.14, 4, 8);
  bobBack.scale(1.22, 1.0, 0.72);
  bobBack.translate(0, -0.068, -0.072);
  const bobLeft = new THREE.CapsuleGeometry(0.044, 0.135, 4, 6);
  bobLeft.rotateZ(0.1);
  bobLeft.translate(-0.112, -0.052, -0.008);
  const bobRight = new THREE.CapsuleGeometry(0.044, 0.135, 4, 6);
  bobRight.rotateZ(-0.1);
  bobRight.translate(0.112, -0.052, -0.008);
  const bobGeo = mergePlainGeometries([bobCrown, bobBack, bobLeft, bobRight]);

  // 2: Sleek pulled-back crown + sculpted high bun
  const bunCrown = new THREE.SphereGeometry(0.144, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  bunCrown.scale(0.94, 1.03, 1.01);
  bunCrown.translate(0, 0.016, -0.012);
  const bunKnot = new THREE.SphereGeometry(0.064, 9, 7);
  bunKnot.scale(1.0, 0.92, 1.0);
  bunKnot.translate(0, 0.142, -0.088);
  const bunGeo = mergePlainGeometries([bunCrown, bunKnot]);

  // 3: Voluminous curly crown silhouette
  const curlyMain = new THREE.SphereGeometry(0.162, 10, 8);
  curlyMain.scale(1.02, 1.0, 1.0);
  curlyMain.translate(0, 0.046, -0.026);
  const curlyLeft = new THREE.SphereGeometry(0.086, 8, 6);
  curlyLeft.translate(-0.095, 0.015, -0.025);
  const curlyRight = new THREE.SphereGeometry(0.086, 8, 6);
  curlyRight.translate(0.095, 0.015, -0.025);
  const curlyGeo = mergePlainGeometries([curlyMain, curlyLeft, curlyRight]);

  return [shortGeo, bobGeo, bunGeo, curlyGeo];
}

/**
 * Cozy Montreal knit beanie (tuque!) with folded cuff, soft knit dome & top pom-pom.
 */
function buildSculptedTuqueGeo(): THREE.BufferGeometry {
  const cuff = new THREE.TorusGeometry(0.132, 0.025, 7, 16);
  cuff.rotateX(Math.PI / 2);
  cuff.scale(0.95, 1.0, 1.04);
  cuff.translate(0, 0.056, -0.008);

  const domeProfile = [
    new THREE.Vector2(0.138, 0.05),
    new THREE.Vector2(0.144, 0.1),
    new THREE.Vector2(0.122, 0.15),
    new THREE.Vector2(0.068, 0.184),
    new THREE.Vector2(0.001, 0.194),
  ];
  const dome = new THREE.LatheGeometry(domeProfile, 12);
  dome.scale(0.95, 1.0, 1.03);
  dome.rotateX(-0.14);
  dome.translate(0, 0.004, -0.014);

  const pom = new THREE.SphereGeometry(0.04, 8, 6);
  pom.translate(0, 0.205, -0.045);

  return mergePlainGeometries([cuff, dome, pom]);
}

/**
 * Casual sculpted baseball cap with curved forward visor brim.
 */
function buildBaseballCapGeo(): THREE.BufferGeometry {
  const crown = new THREE.SphereGeometry(0.145, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.54);
  crown.scale(0.95, 0.96, 1.03);
  crown.translate(0, 0.046, -0.006);

  const brim = new THREE.CylinderGeometry(0.124, 0.128, 0.014, 12, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
  brim.scale(0.96, 1.0, 1.24);
  brim.rotateX(0.14);
  brim.translate(0, 0.052, 0.072);

  return mergePlainGeometries([crown, brim]);
}

/**
 * Tapered trouser leg authored from hip pivot y=0 down to ankle cuff y=-0.715.
 */
function buildTaperedLegGeo(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0.032),
    new THREE.Vector2(0.068, 0.022),
    new THREE.Vector2(0.077, -0.14),
    new THREE.Vector2(0.064, -0.35),
    new THREE.Vector2(0.057, -0.53),
    new THREE.Vector2(0.048, -0.71),
    new THREE.Vector2(0.001, -0.715),
  ];
  const geo = new THREE.LatheGeometry(profile, 10);
  geo.scale(0.96, 1.0, 1.04);
  return geo;
}

/**
 * Distinct rounded sculpted shoe with sole strictly grounded at local y = 0.000.
 * Attached at y = -0.78 inside a hip-pivot leg at y = 0.78 -> exact y = 0.000 ground contact.
 */
function buildRoundedShoeGeo(): THREE.BufferGeometry {
  const sole = new THREE.CylinderGeometry(0.052, 0.054, 0.022, 10);
  sole.scale(1.0, 1.0, 2.05);
  sole.translate(0, 0.011, 0.042);

  const heel = new THREE.SphereGeometry(0.05, 8, 6);
  heel.scale(0.98, 0.82, 1.15);
  heel.translate(0, 0.048, -0.012);

  const vamp = new THREE.SphereGeometry(0.051, 10, 7);
  vamp.scale(0.98, 0.66, 1.72);
  vamp.translate(0, 0.043, 0.056);

  const merged = mergePlainGeometries([sole, heel, vamp]);
  const pos = merged.attributes.position as THREE.BufferAttribute;
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
  }
  if (Number.isFinite(minY) && Math.abs(minY) > 1e-6) {
    merged.translate(0, -minY, 0);
  }
  return merged;
}

/**
 * Tapered coat sleeve authored from shoulder pivot y=0 down to wrist cuff y=-0.495.
 */
function buildTaperedArmGeo(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0.032),
    new THREE.Vector2(0.058, 0.018),
    new THREE.Vector2(0.056, -0.14),
    new THREE.Vector2(0.048, -0.28),
    new THREE.Vector2(0.04, -0.49),
    new THREE.Vector2(0.001, -0.495),
  ];
  return new THREE.LatheGeometry(profile, 8);
}

/**
 * Vertex-colored Montreal takeaway coffee cup (white paper cup + warm kraft sleeve + dome lid).
 */
function buildMontrealCoffeeCupGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    makeColoredPart(new THREE.CylinderGeometry(0.041, 0.029, 0.122, 8), 0xf8fafc, {
      pos: [0, 0, 0],
    }),
    makeColoredPart(new THREE.CylinderGeometry(0.039, 0.034, 0.054, 8), 0xb88652, {
      pos: [0, -0.004, 0],
    }),
    makeColoredPart(new THREE.CylinderGeometry(0.044, 0.044, 0.018, 8), 0x1e242c, {
      pos: [0, 0.068, 0],
    }),
  ]);
}

/**
 * Sculpted soft-edged crossbody tote bag + diagonal shoulder strap in upperBody local space.
 */
function buildCrossbodyBagParts(): {
  bagGeo: THREE.BufferGeometry;
  strapGeo: THREE.BufferGeometry;
} {
  const bagCore = new THREE.BoxGeometry(0.095, 0.26, 0.25);
  const bagBottom = new THREE.CylinderGeometry(0.048, 0.048, 0.25, 8);
  bagBottom.rotateX(Math.PI / 2);
  bagBottom.translate(0, -0.13, 0);
  const bagGeo = mergePlainGeometries([bagCore, bagBottom]);

  // Diagonal crossbody strap looping from left shoulder across chest/back to right hip bag
  const strapCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.14, 0.59, 0.02),
      new THREE.Vector3(0.02, 0.34, 0.165),
      new THREE.Vector3(0.22, 0.06, 0.04),
      new THREE.Vector3(0.22, 0.04, -0.06),
      new THREE.Vector3(0.04, 0.32, -0.165),
      new THREE.Vector3(-0.14, 0.57, -0.04),
    ],
    true,
  );
  const strapGeo = new THREE.TubeGeometry(strapCurve, 22, 0.013, 5, true);
  return { bagGeo, strapGeo };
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
  group: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tuque: THREE.Mesh;
  cap: THREE.Mesh | null;
  hair: THREE.Mesh;
  hairHidesUnderHat: boolean;
  alwaysTuque: boolean;
  hasCup: boolean;
  seg: RoadSegmentIndex;
  t: number;
  dir: 1 | -1;
  speedMs: number;
  sideSign: 1 | -1;
  sidestep: number;
  walkPhase: number;
  breathPhase: number;
  waveTimer: number;
  cooldownUntil: number;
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
  group: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tuque: THREE.Mesh;
  cap: THREE.Mesh | null;
  hair: THREE.Mesh;
  hairHidesUnderHat: boolean;
  alwaysTuque: boolean;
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
}

interface SculptedPersonRig {
  group: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tuque: THREE.Mesh;
  cap: THREE.Mesh | null;
  hair: THREE.Mesh;
  hairHidesUnderHat: boolean;
  alwaysTuque: boolean;
}

export class MontrealSoulManager {
  readonly root = new THREE.Group();
  readonly muralGroup = new THREE.Group();
  readonly coneGroup = new THREE.Group();
  readonly pedGroup = new THREE.Group();
  readonly squirrelGroup = new THREE.Group();
  readonly crowdGroup = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly isLowQuality: boolean;
  private readonly muralMats: THREE.MeshStandardMaterial[];
  private readonly sharedPed: {
    headGeo: THREE.BufferGeometry;
    neckGeo: THREE.CylinderGeometry;
    hairGeos: THREE.BufferGeometry[];
    tuqueGeo: THREE.BufferGeometry;
    capGeo: THREE.BufferGeometry;
    torsoGeo: THREE.BufferGeometry;
    limbGeo: THREE.BufferGeometry;
    handGeo: THREE.SphereGeometry;
    legGeo: THREE.BufferGeometry;
    shoeGeo: THREE.BufferGeometry;
    scarfGeo: THREE.TorusGeometry;
    crossbodyBagGeo: THREE.BufferGeometry;
    crossbodyStrapGeo: THREE.BufferGeometry;
    dogBodyGeo: THREE.BoxGeometry;
    dogHeadGeo: THREE.SphereGeometry;
    cupGeo: THREE.BufferGeometry;
    skinMats: THREE.MeshStandardMaterial[];
    hairMats: THREE.MeshStandardMaterial[];
    capMats: THREE.MeshStandardMaterial[];
    pantsMats: THREE.MeshStandardMaterial[];
    shoeMats: THREE.MeshStandardMaterial[];
    bagMats: THREE.MeshStandardMaterial[];
    dogMat: THREE.MeshStandardMaterial;
    cupMat: THREE.MeshStandardMaterial;
    coatMats: THREE.MeshStandardMaterial[];
    scarfMats: THREE.MeshStandardMaterial[];
  };
  private readonly squirrelAssets: SquirrelInstancedAssets;
  private readonly sharedCrowd: {
    lanyardGeo: THREE.TorusGeometry;
    badgeGeo: THREE.BoxGeometry;
    toteGeo: THREE.BoxGeometry;
    toteStrapGeo: THREE.TorusGeometry;
    drumBodyGeo: THREE.CylinderGeometry;
    drumHeadGeo: THREE.CylinderGeometry;
    eveningCoatMats: THREE.MeshStandardMaterial[];
    lanyardMats: THREE.MeshStandardMaterial[];
    badgeMat: THREE.MeshStandardMaterial;
    toteMats: THREE.MeshStandardMaterial[];
    drumMat: THREE.MeshStandardMaterial;
    drumHeadMat: THREE.MeshStandardMaterial;
  };
  private readonly chunkMuralMeshes = new Map<string, THREE.Mesh[]>();
  private readonly conePositions: { x: number; z: number }[] = [];
  private peds: PedestrianAgent[] = [];
  private squirrels: SquirrelAgent[] = [];
  private crowd: CrowdAgent[] = [];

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
  private bubbleSeq = 0;
  private lastSquirrelLineIdx = -1;
  private lastHillShoutAt = 0;
  private lastConeShoutAt = 0;
  private lastSquirrelShoutAt = 0;
  private lastSquirrelChitterAt = 0;
  private lastCultureShoutAt = 0;
  private readonly cultureCategoryCooldowns: Record<CultureCategory, number> = {
    canal: 0,
    church: 0,
    conference: 0,
    nightlife: 0,
  };
  private readonly lastCultureLineByCategory: Record<CultureCategory, number> = {
    canal: -1,
    church: -1,
    conference: -1,
    nightlife: -1,
  };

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

    const coatColors = [
      0x1e3a5f, // Montreal navy wool
      0x8f2424, // Deep burgundy overcoat
      0x2c5649, // Evergreen parka
      0xba8238, // Warm camel coat
      0x343f4f, // Charcoal blazer/jacket
      0x5b3a78, // Aubergine wool
      0x9e3053, // Berry trench
      0x914624, // Rust autumn jacket
    ];
    const scarfColors = [0xd9465f, 0xe8ad38, 0x3b96c8, 0xf1ece2, 0x268b6d, 0xb85239];
    const skinColors = [0xf2ccb0, 0xe4b594, 0xd0976e, 0xb2764c, 0x8c5636, 0x5d3724];
    const hairColors = [0x1c1917, 0x3b2618, 0x6e351e, 0x8a6139, 0xc49c5a, 0x8e959e];
    const capColors = [0x1d3557, 0x7f1d1d, 0x2a4d3e, 0x2b2d34];
    const pantsColors = [0x1f2937, 0x273c5e, 0x5b4d3e, 0x2f3c33, 0x181c22];
    const shoeColors = [0x181a1f, 0x634027, 0xe2e6eb, 0x451b21];
    const bagColors = [0xe8dcc4, 0x2a3b4f, 0x6e4228, 0x2d4a3e];

    const scarfGeo = new THREE.TorusGeometry(0.118, 0.036, 7, 14);
    scarfGeo.rotateX(Math.PI / 2);
    const handGeo = new THREE.SphereGeometry(0.039, 8, 6);
    handGeo.scale(0.82, 1.18, 0.96);
    const crossbody = buildCrossbodyBagParts();

    this.sharedPed = {
      headGeo: buildSculptedHeadGeo(),
      neckGeo: new THREE.CylinderGeometry(0.048, 0.06, 0.115, 8),
      hairGeos: buildSculptedHairGeos(),
      tuqueGeo: buildSculptedTuqueGeo(),
      capGeo: buildBaseballCapGeo(),
      torsoGeo: buildSculptedTorsoGeo(),
      limbGeo: buildTaperedArmGeo(),
      handGeo,
      legGeo: buildTaperedLegGeo(),
      shoeGeo: buildRoundedShoeGeo(),
      scarfGeo,
      crossbodyBagGeo: crossbody.bagGeo,
      crossbodyStrapGeo: crossbody.strapGeo,
      dogBodyGeo: new THREE.BoxGeometry(0.24, 0.24, 0.52),
      dogHeadGeo: new THREE.SphereGeometry(0.13, 6, 5),
      cupGeo: buildMontrealCoffeeCupGeo(),
      skinMats: skinColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 })),
      hairMats: hairColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 })),
      capMats: capColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 })),
      pantsMats: pantsColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 })),
      shoeMats: shoeColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 })),
      bagMats: bagColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 })),
      dogMat: new THREE.MeshStandardMaterial({ color: 0xb6814c, roughness: 0.85 }),
      cupMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }),
      coatMats: coatColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 })),
      scarfMats: scarfColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 })),
    };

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
    const eveningColors = [0xc026d3, 0x2563eb, 0xd97706, 0x059669, 0xe11d48, 0x0d9488, 0x7c3aed, 0x1e293b];
    const lanyardColors = [0x0ea5e9, 0xf97316, 0x10b981, 0xec4899];
    const toteColors = [0xf5ebd6, 0x1e3a5f, 0x14532d, 0x9f1239];
    this.sharedCrowd = {
      lanyardGeo,
      badgeGeo: new THREE.BoxGeometry(0.11, 0.145, 0.018),
      toteGeo: new THREE.BoxGeometry(0.11, 0.32, 0.28),
      toteStrapGeo: new THREE.TorusGeometry(0.085, 0.012, 5, 10, Math.PI),
      drumBodyGeo: new THREE.CylinderGeometry(0.14, 0.095, 0.36, 10),
      drumHeadGeo: new THREE.CylinderGeometry(0.142, 0.142, 0.025, 10),
      eveningCoatMats: eveningColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 })),
      lanyardMats: lanyardColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 })),
      badgeMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
      toteMats: toteColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })),
      drumMat: new THREE.MeshStandardMaterial({ color: 0x8a4f24, roughness: 0.82 }),
      drumHeadMat: new THREE.MeshStandardMaterial({ color: 0xeed9b7, roughness: 0.78 }),
    };

    // Default Gentle Montreal: zero orange construction cones visible until toggled ON
    this.coneGroup.visible = false;

    this.root.add(this.muralGroup, this.coneGroup, this.pedGroup, this.squirrelGroup, this.crowdGroup);
    this.buildSignatureLandmarkMurals();
    this.buildOrangeConeClusters();
    this.buildChonkySquirrels();
    this.buildCrowdClusters();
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

  /**
   * Build an organic articulated Montreal human character with sculpted tapered coat & collar,
   * ovoid head, diverse skin tones, varied hair/knit tuque/baseball cap, tapered trouser legs
   * with strictly grounded shoes at y = 0.000, and tapered swinging arms with sculpted hands.
   */
  private createSculptedPerson(opts: {
    seed: number;
    coatMat: THREE.MeshStandardMaterial;
    scarfMat: THREE.MeshStandardMaterial;
    includeScarf: boolean;
    includeCrossbodyBag: boolean;
    hasCup: boolean;
    allowCap: boolean;
  }): SculptedPersonRig {
    const sp = this.sharedPed;
    const { seed, coatMat, scarfMat, includeScarf, includeCrossbodyBag, hasCup, allowCap } = opts;

    const skinMat = sp.skinMats[(seed * 5 + 1) % sp.skinMats.length];
    const hairMat = sp.hairMats[(seed * 3 + 2) % sp.hairMats.length];
    const pantsMat = sp.pantsMats[(seed * 7 + 3) % sp.pantsMats.length];
    const shoeMat = sp.shoeMats[(seed * 11 + 1) % sp.shoeMats.length];
    const hairIdx = (seed * 3) % sp.hairGeos.length;

    const grp = new THREE.Group();
    // Subtle organic human stature variation (0.94..1.05) — uniform scale from y=0 preserves exact shoe grounding
    const heightScale = 0.94 + ((seed * 19) % 12) * 0.01;
    grp.scale.setScalar(heightScale);

    // Hip pivots at y = 0.78: tapered trouser leg + distinct rounded shoe strictly grounded at y = 0.000
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.095, 0.78, 0);
    const leftLegMesh = new THREE.Mesh(sp.legGeo, pantsMat);
    const leftShoe = new THREE.Mesh(sp.shoeGeo, shoeMat);
    leftShoe.position.set(0, -0.78, 0);
    leftLeg.add(leftLegMesh, leftShoe);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.095, 0.78, 0);
    const rightLegMesh = new THREE.Mesh(sp.legGeo, pantsMat);
    const rightShoe = new THREE.Mesh(sp.shoeGeo, shoeMat);
    rightShoe.position.set(0, -0.78, 0);
    rightLeg.add(rightLegMesh, rightShoe);

    // Upper body pivots at pelvis/waist y = 0.78 for natural breathing, torso twist & groove sway
    const upperBody = new THREE.Group();
    upperBody.position.set(0, 0.78, 0);

    const torso = new THREE.Mesh(sp.torsoGeo, coatMat);
    torso.position.set(0, 0.3, 0);
    torso.castShadow = !this.isLowQuality;
    upperBody.add(torso);

    const neck = new THREE.Mesh(sp.neckGeo, skinMat);
    neck.position.set(0, 0.64, -0.006);
    upperBody.add(neck);

    if (includeScarf) {
      const scarf = new THREE.Mesh(sp.scarfGeo, scarfMat);
      scarf.position.set(0, 0.625, 0.004);
      upperBody.add(scarf);
    }

    if (includeCrossbodyBag) {
      const bagMat = sp.bagMats[(seed * 5) % sp.bagMats.length];
      const bag = new THREE.Mesh(sp.crossbodyBagGeo, bagMat);
      bag.position.set(0.22, 0.05, -0.02);
      const strap = new THREE.Mesh(sp.crossbodyStrapGeo, bagMat);
      upperBody.add(bag, strap);
    }

    // Shoulder pivots at (±0.228, 0.56, 0) inside upperBody (world local y = 1.34)
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.228, 0.56, 0);
    leftArm.rotation.z = -0.06;
    const leftArmMesh = new THREE.Mesh(sp.limbGeo, coatMat);
    const leftHand = new THREE.Mesh(sp.handGeo, skinMat);
    leftHand.position.set(0, -0.525, 0.006);
    leftArm.add(leftArmMesh, leftHand);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.228, 0.56, 0);
    rightArm.rotation.z = 0.06;
    const rightArmMesh = new THREE.Mesh(sp.limbGeo, coatMat);
    const rightHand = new THREE.Mesh(sp.handGeo, skinMat);
    rightHand.position.set(0, -0.525, 0.006);
    rightArm.add(rightArmMesh, rightHand);

    if (hasCup) {
      const cup = new THREE.Mesh(sp.cupGeo, sp.cupMat);
      cup.position.set(0.008, -0.52, 0.065);
      cup.rotation.x = 0.55;
      leftArm.add(cup);
      leftArm.rotation.x = -0.58;
    }

    upperBody.add(leftArm, rightArm);

    // Sculpted ovoid head with varied hair, cozy knit tuque & optional baseball cap
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.78, 0);
    const head = new THREE.Mesh(sp.headGeo, skinMat);
    headGroup.add(head);

    const hair = new THREE.Mesh(sp.hairGeos[hairIdx], hairMat);
    headGroup.add(hair);

    const alwaysTuque = seed % 5 === 1;
    const hasCap = allowCap && !alwaysTuque && seed % 5 === 3;
    const hairHidesUnderHat = hairIdx !== 1; // Bob hair peeks cleanly beneath tuques & caps

    let cap: THREE.Mesh | null = null;
    if (hasCap) {
      const capMat = sp.capMats[seed % sp.capMats.length];
      cap = new THREE.Mesh(sp.capGeo, capMat);
      headGroup.add(cap);
    }

    const tuque = new THREE.Mesh(sp.tuqueGeo, scarfMat);
    tuque.visible = alwaysTuque;
    headGroup.add(tuque);

    if (alwaysTuque) {
      if (cap) cap.visible = false;
      if (hairHidesUnderHat) hair.visible = false;
    } else if (cap) {
      if (hairHidesUnderHat) hair.visible = false;
    }

    upperBody.add(headGroup);
    grp.add(leftLeg, rightLeg, upperBody);

    return {
      group: grp,
      upperBody,
      headGroup,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      tuque,
      cap,
      hair,
      hairHidesUnderHat,
      alwaysTuque,
    };
  }

  /**
   * Populate vibrant mingling & swaying Montreal crowd clusters across Quartier des Spectacles,
   * Saint-Laurent, Rue Crescent, Palais des congrès, Old Port Startupfest, Lachine Canal, and Tam-Tams.
   */
  private buildCrowdClusters(): void {
    const sp = this.sharedPed;
    const sc = this.sharedCrowd;
    let personIdx = 0;

    for (const cluster of CROWD_CLUSTERS) {
      for (let i = 0; i < cluster.count; i++) {
        const angle = (i / cluster.count) * Math.PI * 2 + (personIdx % 3) * 0.22;
        const dist = cluster.radius * (0.42 + ((i * 37 + personIdx * 13) % 10) * 0.058);
        const px = cluster.x + Math.cos(angle) * dist;
        const pz = cluster.z + Math.sin(angle) * dist;
        const py = this.terrain.getHeight(px, pz) + cluster.yOffset;
        // Face inward toward the mingling circle with slight organic variation
        const baseRotY = Math.atan2(cluster.x - px, cluster.z - pz) + (i % 2 === 0 ? 1 : -1) * 0.25;

        const coatPool =
          cluster.theme === 'festival' || cluster.theme === 'nightlife'
            ? sc.eveningCoatMats
            : sp.coatMats;
        const coatMat = coatPool[personIdx % coatPool.length];
        const scarfMat = sp.scarfMats[personIdx % sp.scarfMats.length];

        const hasDrum = cluster.theme === 'tamtams' && i < 2;
        const hasCup =
          !hasDrum &&
          (cluster.theme === 'canal' ||
            (cluster.theme === 'conference' && i % 2 === 1) ||
            (cluster.theme === 'nightlife' && i % 2 === 0));

        const rig = this.createSculptedPerson({
          seed: personIdx + 17,
          coatMat,
          scarfMat,
          includeScarf: cluster.theme !== 'conference',
          includeCrossbodyBag: cluster.theme === 'canal' && i % 2 === 0,
          hasCup,
          allowCap: cluster.theme !== 'nightlife',
        });

        const { group: grp, upperBody, headGroup, leftArm, rightArm, tuque, cap, hair, hairHidesUnderHat, alwaysTuque } = rig;
        grp.position.set(px, py, pz);
        grp.rotation.y = baseRotY;

        if (cluster.theme === 'conference') {
          // Conference lanyard + crisp name badge on chest (in upperBody space)
          const lanyardMat = sc.lanyardMats[personIdx % sc.lanyardMats.length];
          const lanyard = new THREE.Mesh(sc.lanyardGeo, lanyardMat);
          lanyard.position.set(0, 0.56, 0.045);
          const badge = new THREE.Mesh(sc.badgeGeo, sc.badgeMat);
          badge.position.set(0, 0.36, 0.168);
          upperBody.add(lanyard, badge);

          // Conference canvas tote bag hanging at side on alternating attendees
          if (i % 2 === 0) {
            const toteMat = sc.toteMats[personIdx % sc.toteMats.length];
            const tote = new THREE.Mesh(sc.toteGeo, toteMat);
            tote.position.set(-0.06, -0.56, 0.02);
            const strap = new THREE.Mesh(sc.toteStrapGeo, toteMat);
            strap.position.set(-0.06, -0.4, 0.02);
            strap.rotation.y = Math.PI / 2;
            leftArm.add(tote, strap);
          }
        }

        if (hasDrum) {
          const drumBody = new THREE.Mesh(sc.drumBodyGeo, sc.drumMat);
          drumBody.position.set(0, 0.84, 0.34);
          drumBody.rotation.x = 0.22;
          const drumHead = new THREE.Mesh(sc.drumHeadGeo, sc.drumHeadMat);
          drumHead.position.set(0, 1.02, 0.38);
          drumHead.rotation.x = 0.22;
          grp.add(drumBody, drumHead);
        }

        this.crowdGroup.add(grp);
        this.crowd.push({
          group: grp,
          upperBody,
          headGroup,
          leftArm,
          rightArm,
          tuque,
          cap,
          hair,
          hairHidesUnderHat,
          alwaysTuque,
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
        });
        personIdx++;
      }
    }
  }

  /**
   * Populate lively sculpted Montreal pedestrians (some with takeaway coffee, crossbody totes,
   * or walking cute little dogs!) concentrated right along sidewalks within 8m–145m of the rider!
   */
  syncPedestrians(roads: RoadSegmentIndex[], riderX: number, riderZ: number): void {
    const TARGET = 30;
    if (roads.length === 0) return;

    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      if (Math.hypot(p.group.position.x - riderX, p.group.position.z - riderZ) > 190) {
        this.pedGroup.remove(p.group);
        this.peds.splice(i, 1);
      }
    }

    const nearbyRoads = roads.filter((r) => {
      if (r.kind === 0) return false;
      const mx = (r.x1 + r.x2) * 0.5;
      const mz = (r.z1 + r.z2) * 0.5;
      const d = Math.hypot(mx - riderX, mz - riderZ);
      return d >= 8 && d <= 145 && Math.hypot(r.x2 - r.x1, r.z2 - r.z1) > 12;
    });
    if (nearbyRoads.length === 0) return;

    const sp = this.sharedPed;
    let guard = 0;
    while (this.peds.length < TARGET && guard++ < 60) {
      const seg = nearbyRoads[Math.floor(Math.random() * nearbyRoads.length)];
      const idx = this.peds.length;
      const seed = idx + Math.floor(Math.abs(seg.x1 + seg.z1));
      const coatMat = sp.coatMats[seed % sp.coatMats.length];
      const scarfMat = sp.scarfMats[seed % sp.scarfMats.length];
      const hasCup = idx % 3 === 0;
      const includeCrossbodyBag = !hasCup && idx % 3 === 1;

      const rig = this.createSculptedPerson({
        seed,
        coatMat,
        scarfMat,
        includeScarf: idx % 4 !== 2,
        includeCrossbodyBag,
        hasCup,
        allowCap: true,
      });

      const {
        group: grp,
        upperBody,
        headGroup,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        tuque,
        cap,
        hair,
        hairHidesUnderHat,
        alwaysTuque,
      } = rig;

      if (idx % 5 === 0) {
        const dogBody = new THREE.Mesh(sp.dogBodyGeo, sp.dogMat);
        dogBody.position.set(0.55, 0.14, 0.45);
        const dogHead = new THREE.Mesh(sp.dogHeadGeo, sp.dogMat);
        dogHead.position.set(0.55, 0.28, 0.72);
        grp.add(dogBody, dogHead);
      }

      this.pedGroup.add(grp);

      this.peds.push({
        group: grp,
        upperBody,
        headGroup,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        tuque,
        cap,
        hair,
        hairHidesUnderHat,
        alwaysTuque,
        hasCup,
        seg,
        t: Math.random(),
        dir: Math.random() > 0.5 ? 1 : -1,
        speedMs: 1.1 + Math.random() * 0.45,
        sideSign: Math.random() > 0.5 ? 1 : -1,
        sidestep: 0,
        walkPhase: Math.random() * Math.PI * 2,
        breathPhase: Math.random() * Math.PI * 2,
        waveTimer: 0,
        cooldownUntil: 0,
      });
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
      const d = Math.hypot(p.group.position.x - riderX, p.group.position.z - riderZ);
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
    const pool = this.realMontreal ? SCOLD_BELL_LINES : WARM_BELL_LINES;
    const [fr, en] = pool[this.bubbleSeq++ % pool.length];
    this.lastBubbleAt = now;
    return { id: `mtl-${this.bubbleSeq}`, fr, en, speaker: 'pedestrian', createdAt: now };
  }

  /**
   * Animate walking Montrealers, 46 instanced chonky squirrels & crowd clusters, and return
   * a fresh French speech bubble (plus optional 18m squirrel chitter cue callback) if triggered.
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

    for (const p of this.peds) {
      const dx = p.seg.x2 - p.seg.x1;
      const dz = p.seg.z2 - p.seg.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      p.t += (p.dir * p.speedMs * dt) / len;
      if (p.t > 0.96) {
        p.t = 0.96;
        p.dir = -1;
      } else if (p.t < 0.04) {
        p.t = 0.04;
        p.dir = 1;
      }

      // Direction-independent segment perpendicular so reversing p.dir never teleports across the street
      const segRightX = -dz / len;
      const segRightZ = dx / len;
      const fwdX = (dx / len) * p.dir;
      const fwdZ = (dz / len) * p.dir;
      const targetStep = p.waveTimer > 0 ? 1.15 : 0;
      p.sidestep += (targetStep - p.sidestep) * Math.min(1, dt * 6);
      const segWidth = (p.seg as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
      const sideOffset = segWidth * 0.5 + 1.5 + p.sidestep;
      const px = p.seg.x1 + dx * p.t + segRightX * (sideOffset * p.sideSign);
      const pz = p.seg.z1 + dz * p.t + segRightZ * (sideOffset * p.sideSign);
      const py = this.terrain.getHeight(px, pz) + 0.22;

      // Distance-synchronized natural stride phase + biomechanical mid-stance bounce (shoes stay >= ground!)
      p.walkPhase += p.speedMs * dt * 3.2;
      const strideSin = Math.sin(p.walkPhase);
      const stride = strideSin * 0.44;
      const walkBob = (1 - Math.abs(strideSin)) * 0.022;
      const breath = Math.sin(t * 2.1 + p.breathPhase) * 0.007;

      p.group.position.set(px, py, pz);
      const showTuque = isSnowing || p.alwaysTuque;
      p.tuque.visible = showTuque;
      if (p.cap) p.cap.visible = !showTuque;
      if (p.hairHidesUnderHat) p.hair.visible = !showTuque && !p.cap;

      const distToRider = Math.hypot(px - riderX, pz - riderZ);

      // Smooth articulated hip swing + subtle torso counter-twist & breathing bounce
      p.leftLeg.rotation.x = stride;
      p.rightLeg.rotation.x = -stride;
      p.upperBody.position.y = 0.78 + walkBob + breath;
      p.upperBody.rotation.y = -stride * 0.14;
      p.upperBody.rotation.z = strideSin * 0.022;
      p.leftArm.rotation.x = p.hasCup ? -0.58 + stride * 0.1 : -stride * 0.6;

      if (p.waveTimer > 0) {
        p.waveTimer = Math.max(0, p.waveTimer - dt);
        // Face rider: warm friendly wave in Gentle mode, dramatic scolding wave in Real Montreal
        p.group.rotation.y = Math.atan2(riderX - px, riderZ - pz);
        p.upperBody.rotation.y = 0;
        p.headGroup.rotation.y = Math.sin(now * 0.008) * 0.1;
        p.headGroup.rotation.x = -0.05;
        p.rightArm.rotation.x = this.realMontreal
          ? -2.4 + Math.sin(now * 0.025) * 0.45
          : -2.05 + Math.sin(now * 0.015) * 0.28;
      } else {
        p.group.rotation.y = Math.atan2(fwdX, fwdZ);
        p.headGroup.rotation.y = Math.sin(t * 0.9 + p.breathPhase) * 0.12;
        p.headGroup.rotation.x = Math.sin(p.walkPhase * 2) * 0.025;
        p.rightArm.rotation.x = stride * 0.6;
      }

      // Trigger warm greetings (Gentle) or spicy French scolding (Real Montreal) near pedestrians
      const closePass = distToRider < 13 && speedKmh > 9;
      const bellNear = bellJustRung && distToRider < 28;
      if ((bellNear || closePass) && now > p.cooldownUntil && now - this.lastBubbleAt > 5200 && !triggered) {
        p.waveTimer = 2.4;
        p.cooldownUntil = now + 18000;
        const pool = bellNear
          ? this.realMontreal
            ? SCOLD_BELL_LINES
            : WARM_BELL_LINES
          : isSnowing
            ? SNOW_LINES
            : isRaining
              ? RAIN_LINES
              : this.realMontreal && speedKmh > 17
                ? SCOLD_BELL_LINES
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

    const lx = listenerX ?? riderX;
    const lz = listenerZ ?? riderZ;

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

    if (
      !triggered &&
      closestSquirrel &&
      now - this.lastSquirrelShoutAt > 18000 &&
      now - this.lastBubbleAt > 6500
    ) {
      closestSquirrel.cooldownUntil = now + 45000;
      this.lastSquirrelShoutAt = now;
      let lineIdx: number;
      if (closestSquirrel.hasBagel && this.lastSquirrelLineIdx !== 2) {
        lineIdx = 2;
      } else {
        lineIdx = (this.lastSquirrelLineIdx + 1) % SQUIRREL_LINES.length;
        if (!closestSquirrel.hasBagel && lineIdx === 2) {
          lineIdx = 3;
        }
      }
      this.lastSquirrelLineIdx = lineIdx;
      const [fr, en] = SQUIRREL_LINES[lineIdx];
      this.lastBubbleAt = now;
      triggered = { id: `mtl-${++this.bubbleSeq}`, fr, en, speaker: 'squirrel', createdAt: now };
    }

    // Animate vibrant nightlife, conference, canal & Tam-Tams crowd clusters
    for (const c of this.crowd) {
      const dist = Math.hypot(c.baseX - riderX, c.baseZ - riderZ);
      if (dist > 165) continue;

      const showTuque = isSnowing || c.alwaysTuque;
      c.tuque.visible = showTuque;
      if (c.cap) c.cap.visible = !showTuque;
      if (c.hairHidesUnderHat) c.hair.visible = !showTuque && !c.cap;

      // Subtle organic breathing rise on upper body (keeps grounded shoes strictly planted at y = 0!)
      const breath = Math.sin(t * 2.0 + c.phase) * 0.008;
      c.upperBody.position.y = 0.78 + breath;

      if (bellJustRung && dist < 24) {
        c.waveTimer = 2.4;
      }

      if (c.waveTimer > 0) {
        c.waveTimer = Math.max(0, c.waveTimer - dt);
        const faceRider = Math.atan2(riderX - c.baseX, riderZ - c.baseZ);
        const diff = Math.atan2(Math.sin(faceRider - c.currentRotY), Math.cos(faceRider - c.currentRotY));
        c.currentRotY += diff * Math.min(1, dt * 6);
        c.group.rotation.y = c.currentRotY;
        c.upperBody.rotation.z = 0;
        c.headGroup.rotation.y = Math.sin(now * 0.008 + c.phase) * 0.1;
        c.headGroup.rotation.x = -0.04;
        c.rightArm.rotation.x = -2.35 + Math.sin(now * 0.022 + c.phase) * 0.4;
        c.leftArm.rotation.x = c.hasCup ? -0.58 : -0.15;
        continue;
      }

      const backDiff = Math.atan2(Math.sin(c.baseRotY - c.currentRotY), Math.cos(c.baseRotY - c.currentRotY));
      c.currentRotY += backDiff * Math.min(1, dt * 3);
      c.group.rotation.y = c.currentRotY;

      if (c.theme === 'festival' || c.theme === 'nightlife') {
        // Grooving & swaying to Quartier des Spectacles / Saint-Laurent / Crescent beats
        const groove = Math.sin(t * 4.2 + c.phase);
        c.upperBody.rotation.z = groove * 0.065;
        c.upperBody.position.y = 0.78 + Math.abs(groove) * 0.018 + breath;
        c.headGroup.rotation.x = Math.abs(groove) * 0.08;
        c.headGroup.rotation.y = groove * 0.14;
        c.rightArm.rotation.x = -0.85 - Math.abs(groove) * 0.55;
        c.leftArm.rotation.x = c.hasCup ? -0.58 + groove * 0.12 : -0.45 + groove * 0.35;
      } else if (c.theme === 'tamtams') {
        const beat = Math.sin(t * 5.2 + c.phase);
        c.upperBody.rotation.z = Math.sin(t * 2.6 + c.phase) * 0.055;
        c.headGroup.rotation.x = Math.abs(beat) * 0.09;
        c.headGroup.rotation.y = Math.sin(t * 1.3 + c.phase) * 0.16;
        if (c.hasDrum) {
          c.leftArm.rotation.x = -0.78 + beat * 0.24;
          c.rightArm.rotation.x = -0.78 - beat * 0.24;
        } else {
          c.rightArm.rotation.x = -0.7 + beat * 0.35;
          c.leftArm.rotation.x = c.hasCup ? -0.58 : -0.4 - beat * 0.25;
        }
      } else if (c.theme === 'conference') {
        // Lively networking & demo-day pitch gestures
        const talk = Math.sin(t * 2.8 + c.phase);
        c.upperBody.rotation.z = Math.sin(t * 1.4 + c.phase) * 0.025;
        c.headGroup.rotation.y = Math.sin(t * 1.6 + c.phase) * 0.18;
        c.headGroup.rotation.x = Math.sin(t * 3.2 + c.phase) * 0.04;
        c.rightArm.rotation.x = -0.55 + talk * 0.28;
        c.leftArm.rotation.x = c.hasCup ? -0.58 : -0.12 + talk * 0.08;
      } else {
        // Relaxed Lachine Canal lounging & chatting
        const sway = Math.sin(t * 1.7 + c.phase);
        c.upperBody.rotation.z = sway * 0.03;
        c.headGroup.rotation.y = Math.sin(t * 0.9 + c.phase) * 0.2;
        c.headGroup.rotation.x = sway * 0.03;
        c.rightArm.rotation.x = -0.22 + sway * 0.18;
        c.leftArm.rotation.x = c.hasCup ? -0.58 + sway * 0.08 : -0.15;
      }
    }

    // Check proximity to authentic Montreal cultural hotspots (Canal, Churches, Conferences, Nightlife)
    if (!triggered && now - this.lastCultureShoutAt > 20000 && now - this.lastBubbleAt > 7500) {
      for (const spot of CULTURAL_HOTSPOTS) {
        if (now < this.cultureCategoryCooldowns[spot.category]) continue;
        if (Math.hypot(spot.x - riderX, spot.z - riderZ) < spot.radius) {
          const pool = CULTURE_LINES[spot.category];
          const prevIdx = this.lastCultureLineByCategory[spot.category];
          const lineIdx =
            spot.preferredLineIdx !== undefined && prevIdx !== spot.preferredLineIdx % pool.length
              ? spot.preferredLineIdx % pool.length
              : (prevIdx + 1) % pool.length;
          this.lastCultureLineByCategory[spot.category] = lineIdx;
          const [fr, en] = pool[lineIdx];
          this.cultureCategoryCooldowns[spot.category] = now + 45000;
          this.lastCultureShoutAt = now;
          this.lastBubbleAt = now;
          triggered = { id: `mtl-${++this.bubbleSeq}`, fr, en, speaker: 'culture', createdAt: now };
          break;
        }
      }
    }

    // Check proximity to iconic Montreal orange cones (Real Montreal mode ONLY)
    if (
      this.realMontreal &&
      this.coneGroup.visible &&
      !triggered &&
      now - this.lastConeShoutAt > 24000 &&
      now - this.lastBubbleAt > 7500
    ) {
      for (const c of this.conePositions) {
        if (Math.hypot(c.x - riderX, c.z - riderZ) < 16) {
          this.lastConeShoutAt = now;
          triggered = emitBubble(CONE_LINES, 'cone');
          break;
        }
      }
    }

    // Check Mount Royal climb encouragement
    if (!triggered && gradePct >= 6 && speedKmh > 5 && now - this.lastHillShoutAt > 28000 && now - this.lastBubbleAt > 8000) {
      this.lastHillShoutAt = now;
      triggered = emitBubble(HILL_LINES, 'hill');
    }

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

    // Dispose shared pedestrian geometries & materials
    const sp = this.sharedPed;
    sp.headGeo.dispose();
    sp.neckGeo.dispose();
    for (const g of sp.hairGeos) g.dispose();
    sp.tuqueGeo.dispose();
    sp.capGeo.dispose();
    sp.torsoGeo.dispose();
    sp.limbGeo.dispose();
    sp.handGeo.dispose();
    sp.legGeo.dispose();
    sp.shoeGeo.dispose();
    sp.scarfGeo.dispose();
    sp.crossbodyBagGeo.dispose();
    sp.crossbodyStrapGeo.dispose();
    sp.dogBodyGeo.dispose();
    sp.dogHeadGeo.dispose();
    sp.cupGeo.dispose();
    for (const m of sp.skinMats) m.dispose();
    for (const m of sp.hairMats) m.dispose();
    for (const m of sp.capMats) m.dispose();
    for (const m of sp.pantsMats) m.dispose();
    for (const m of sp.shoeMats) m.dispose();
    for (const m of sp.bagMats) m.dispose();
    sp.dogMat.dispose();
    sp.cupMat.dispose();
    for (const m of sp.coatMats) m.dispose();
    for (const m of sp.scarfMats) m.dispose();
    this.peds = [];
    this.pedGroup.clear();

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
    for (const m of sc.eveningCoatMats) m.dispose();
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
