import type { FrenchBubble } from './montrealSoul';

export type Locale = 'en' | 'fr';
export type WorldMood =
  | 'drift'
  | 'day'
  | 'golden'
  | 'blue-hour'
  | 'snow'
  | 'rain'
  | 'night'
  | 'live';
export type WorldSeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type CameraMode = 'handlebars' | 'chase' | 'orbit' | 'drone' | 'stroll';
export type BikeViewMode = CameraMode;
export type VehicleMode = 'classic' | 'ebike' | 'motorcycle';
export type QualityTier = 'high' | 'medium' | 'low';
export type MetroLine = 'green' | 'orange' | 'yellow' | 'blue';
export type PoiKind = 'cafe' | 'metro' | 'landmark' | 'bixi' | 'custom';
export type SearchCategory = 'all' | 'cafe' | 'metro' | 'landmark' | 'bixi';
export type TourMomentId = 'cafe' | 'mural' | 'pothole' | 'summit' | 'canal' | 'snow';
export type GuidebookChapterId =
  | 'iconic-murals'
  | 'mount-royal'
  | 'churches'
  | 'downtown-esplanade'
  | 'old-montreal-waterfront'
  | 'murals'
  | 'downtown'
  | 'old-montreal';

export interface GuidebookEntry {
  id: string;
  chapterId?: GuidebookChapterId;
  titleEn: string;
  titleFr: string;
  subtitleEn?: string;
  subtitleFr?: string;
  descriptionEn: string;
  descriptionFr: string;
  address?: string;
  creator?: string;
  neighborhoodEn?: string;
  neighborhoodFr?: string;
  x: number;
  z: number;
  headingDeg?: number;
  spotId?: string;
  moodHint?: WorldMood;
  tagEn?: string;
  tagFr?: string;
  photoUrl?: string;
}

export interface GuidebookChapter {
  id: GuidebookChapterId;
  number?: string;
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
  entries: readonly GuidebookEntry[];
}

export interface TourMomentDef {
  id: TourMomentId;
  titleEn: string;
  titleFr: string;
  hintEn: string;
  hintFr: string;
  spotId: string;
  /** Optional Gentle Montreal (`realMontreal === false`) display overrides for mode-adaptive slots. */
  gentleTitleEn?: string;
  gentleTitleFr?: string;
  gentleHintEn?: string;
  gentleHintFr?: string;
  gentleSpotId?: string;
}

export const MONTREAL_TOUR_MOMENTS: TourMomentDef[] = [
  {
    id: 'cafe',
    titleEn: 'Terrasse Espresso',
    titleFr: 'Espresso en terrasse',
    hintEn: 'Ring your bell (B) by a real Montreal café',
    hintFr: 'Sonnez la cloche (B) devant un vrai café',
    spotId: 'plateau',
  },
  {
    id: 'mural',
    titleEn: 'MURAL Spotter',
    titleFr: 'Chasseur de murales',
    hintEn: 'Ride past a Montreal street mural',
    hintFr: 'Passez devant une murale montréalaise',
    spotId: 'murals',
  },
  {
    id: 'pothole',
    titleEn: 'Nid-de-poule Hop',
    titleFr: 'Saut de nid-de-poule',
    hintEn: 'Bunny-hop over a Montreal pothole',
    hintFr: 'Sautez par-dessus un nid-de-poule',
    spotId: 'downtown',
    gentleTitleEn: 'Bagel Squirrel',
    gentleTitleFr: 'Écureuil au bagel',
    gentleHintEn: 'Spot a chonky Montreal squirrel up close',
    gentleHintFr: 'Repérez un gros écureuil montréalais de près',
    gentleSpotId: 'downtown',
  },
  {
    id: 'summit',
    titleEn: 'Mount Royal Climb',
    titleFr: 'Sommet du Mont-Royal',
    hintEn: 'Climb Chemin Olmsted above 145 m',
    hintFr: 'Montez le chemin Olmsted à 145 m+',
    spotId: 'mount-royal',
  },
  {
    id: 'canal',
    titleEn: 'Lachine Canal',
    titleFr: 'Canal de Lachine',
    hintEn: 'Cruise the scenic Lachine Canal waterfront path',
    hintFr: 'Longez la piste cyclable du canal de Lachine',
    spotId: 'lachine-canal',
  },
  {
    id: 'snow',
    titleEn: 'Winter BIXI',
    titleFr: 'BIXI dans neige',
    hintEn: 'Pedal through a Montreal snow flurry',
    hintFr: 'Pédalez sous une averse de neige',
    spotId: 'downtown',
  },
];

/**
 * Return the 6-stop Montreal Tour definitions.
 */
export function getTourMoments(realMontreal = false): TourMomentDef[] {
  if (realMontreal) return MONTREAL_TOUR_MOMENTS;
  return MONTREAL_TOUR_MOMENTS.map((m) =>
    m.gentleTitleEn
      ? {
          ...m,
          titleEn: m.gentleTitleEn,
          titleFr: m.gentleTitleFr ?? m.titleFr,
          hintEn: m.gentleHintEn ?? m.hintEn,
          hintFr: m.gentleHintFr ?? m.hintFr,
          spotId: m.gentleSpotId ?? m.spotId,
        }
      : m,
  );
}

export interface WaypointTarget {
  id: string;
  label: string;
  labelEn?: string;
  labelFr?: string;
  kind: PoiKind;
  x: number;
  z: number;
  tourMomentId?: TourMomentId;
  spotId?: string;
}

export interface WayfinderState {
  target: WaypointTarget;
  distanceM: number;
  relativeBearingRad: number;
  arrived: boolean;
}

export interface MotionPolicy {
  reducedMotion: boolean;
  enableDynamicFov: boolean;
  enableCameraShake: boolean;
  enableIntroSwoop: boolean;
  enableWeatherParticles: boolean;
  enableSpringTransitions: boolean;
}

export interface SearchPoi {
  id: string;
  name: string;
  nameFr?: string;
  subtitleEn: string;
  subtitleFr: string;
  kind: 'cafe' | 'metro' | 'landmark' | 'bixi';
  x: number;
  z: number;
  spawnX?: number;
  spawnZ?: number;
  headingDeg?: number;
  lines?: MetroLine[];
  spotId?: string;
  cafeKind?: 0 | 1;
  searchNorm?: string;
}

export interface FeaturedCafe {
  id: string;
  name: string;
  x: number;
  z: number;
  kindCode: 0 | 1; // 0 = cafe, 1 = bakery / bagel shop
  neighborhoodEn: string;
  neighborhoodFr: string;
}

/**
 * 16 verified iconic real Montreal cafés & bakeries with exact XZ coordinates
 * extracted directly from public/chunks/*.json (all verified outside building footprints).
 */
export const FEATURED_MONTREAL_CAFES: FeaturedCafe[] = [
  // Downtown · Ville-Marie (-1_0.json)
  {
    id: 'cafe-hestia',
    name: 'Hestia',
    x: -212.3,
    z: 346.5,
    kindCode: 0,
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
  },
  {
    id: 'cafe-tunnel-espresso',
    name: 'Tunnel espresso bar - RESO',
    x: -221.9,
    z: 353.5,
    kindCode: 0,
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
  },
  {
    id: 'cafe-olimpico-downtown',
    name: 'Café Olimpico',
    x: -221.9,
    z: 138.1,
    kindCode: 0,
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
  },
  {
    id: 'cafe-java-u',
    name: 'Java U Café',
    x: -167.1,
    z: 367.6,
    kindCode: 0,
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
  },
  {
    id: 'cafe-leaves-house',
    name: 'Leaves House',
    x: -354.7,
    z: 276.9,
    kindCode: 0,
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
  },
  // Plateau-Mont-Royal (-2_-5.json)
  {
    id: 'cafe-rico',
    name: 'Café Rico',
    x: -835.5,
    z: -2629.6,
    kindCode: 0,
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
  },
  {
    id: 'cafe-columbus-plateau',
    name: 'Columbus Café & Co',
    x: -808.4,
    z: -2635.5,
    kindCode: 0,
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
  },
  {
    id: 'cafe-mr-chou',
    name: 'Mr. Chou',
    x: -812.9,
    z: -2664.3,
    kindCode: 0,
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
  },
  {
    id: 'cafe-point-g',
    name: 'Point G',
    x: -777.1,
    z: -2718.2,
    kindCode: 1,
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
  },
  {
    id: 'cafe-tommy-plateau',
    name: 'Tommy Café',
    x: -729.5,
    z: -2754.6,
    kindCode: 0,
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
  },
  // Old Montreal (1_0.json)
  {
    id: 'cafe-crew-collective',
    name: 'Crew Collective & Café',
    x: 708.1,
    z: 284.9,
    kindCode: 0,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
  },
  {
    id: 'cafe-structure',
    name: 'Structure torréfacteur',
    x: 712.9,
    z: 478.9,
    kindCode: 0,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
  },
  {
    id: 'cafe-cookie-stefanie',
    name: 'Cookie Stéfanie',
    x: 701.4,
    z: 223.7,
    kindCode: 0,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
  },
  // Saint-Laurent / Quartier des spectacles (-1_-2.json)
  {
    id: 'cafe-osmo',
    name: 'Café Osmo',
    x: -165.4,
    z: -793.2,
    kindCode: 0,
    neighborhoodEn: 'Saint-Laurent · Quartier des spectacles',
    neighborhoodFr: 'Saint-Laurent · Quartier des spectacles',
  },
  // Mile End (-4_-4.json, -5_-4.json)
  {
    id: 'cafe-fairmount-bagel',
    name: 'Fairmount Bagel',
    x: -2129.4,
    z: -1991.6,
    kindCode: 1,
    neighborhoodEn: 'Mile End',
    neighborhoodFr: 'Mile End',
  },
  {
    id: 'cafe-st-viateur-bagel',
    name: 'St-Viateur Bagel',
    x: -2644.3,
    z: -1961.7,
    kindCode: 1,
    neighborhoodEn: 'Mile End',
    neighborhoodFr: 'Mile End',
  },
];

export interface TerrainGrid {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cols: number;
  rows: number;
  heights: number[];
}

export interface MetroEntrance {
  id: string;
  name: string;
  x: number;
  z: number;
  lon: number;
  lat: number;
  lines: MetroLine[];
  isTransfer: boolean;
}

export interface WorldManifest {
  originLat: number;
  originLon: number;
  metersPerDegLat: number;
  metersPerDegLon: number;
  chunkSize: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  chunks: string[];
  terrain: TerrainGrid;
  metroEntrances: MetroEntrance[];
  cafes?: [number, number, string, number][];
}

/**
 * Compact multi-tier Overture Maps building or building_part:
 * [minHeightM, maxHeightM, matCode (0..5), roofCode (0..3), colorTintHexOrEmpty, flatXZ]
 */
export type BuildingEntry = [number, number, number, number, string, number[]];

/**
 * Real named Montreal café / bakery / bagel shop aligned to nearest street:
 * [x, z, rotY, name, kindCode (0=cafe, 1=bakery), awningColorIdx (0..4)]
 */
export type CafeEntry = [number, number, number, string, number, number];

export interface ChunkData {
  gx: number;
  gz: number;
  n: (string | null)[];
  b: BuildingEntry[];
  r: [number, number, number, number[]][]; // [kind, widthM, nameIdx, flatXZ]
  a: [number, number[]][]; // [areaKind, flatXZ]
  t: number[]; // flat tree [x0, z0, ...]
  c?: CafeEntry[]; // real named Montreal cafés & bakeries!
  l?: number[]; // sidewalk streetlamp [x0, z0, ...]
}

export interface LiveBixiDock {
  stationId: string;
  name: string;
  x: number;
  z: number;
  lon: number;
  lat: number;
  capacity: number;
  bikesAvailable: number;
  ebikesAvailable: number;
  classicBikesAvailable: number;
  docksAvailable: number;
}

export interface NeighborhoodSpot {
  id: string;
  nameEn: string;
  nameFr: string;
  shortEn: string;
  shortFr: string;
  subtitleEn?: string;
  subtitleFr?: string;
  x: number;
  z: number;
  headingDeg: number;
  moodHint?: WorldMood;
}

export interface ActiveRouteInfo {
  label: string;
  remainingM: number;
  turnSide: -1 | 0 | 1;
  turnDistM: number;
  isTour: boolean;
}

export interface RideHudSnapshot {
  x: number;
  z: number;
  headingRad: number;
  speedKmh: number;
  elevationM: number;
  gradePct: number;
  streetName: string;
  neighborhoodEn: string;
  neighborhoodFr: string;
  isEbike: boolean;
  vehicleMode?: VehicleMode;
  isCruising: boolean;
  realMontreal?: boolean;
  viewMode: BikeViewMode;
  loadedChunks: number;
  nearbyBixi: LiveBixiDock | null;
  nearbyMetro: MetroEntrance | null;
  nearObservatory?: boolean;
  observatoryViewActive?: boolean;
  speechBubble: FrenchBubble | null;
  driftPhaseEn: string;
  driftPhaseFr: string;
  season?: WorldSeason;
  unlockedMoments: TourMomentId[];
  wayfinder?: WayfinderState | null;
  activeRoute?: ActiveRouteInfo | null;
  qualityTier?: QualityTier;
  isSnowing?: boolean;
  effectiveWeatherEn?: string;
  effectiveWeatherFr?: string;
  cameraAltitudeM?: number;
  cameraTargetXZ?: { x: number; z: number };
}

export interface MontrealMomentDef {
  id: string;
  titleEn: string;
  titleFr: string;
  spotId: string;
  mood: WorldMood;
  season: WorldSeason;
  viewMode?: CameraMode;
}

export const MONTREAL_MOMENTS: readonly MontrealMomentDef[] = [
  {
    id: 'vieux-port-blue-hour',
    titleEn: 'Old Port Blue Hour',
    titleFr: 'Vieux-Port heure bleue',
    spotId: 'la-grande-roue',
    mood: 'blue-hour',
    season: 'summer',
    viewMode: 'orbit',
  },
  {
    id: 'autumn-mcgill',
    titleEn: 'Autumn at McGill',
    titleFr: 'Automne à McGill',
    spotId: 'mcgill',
    mood: 'golden',
    season: 'autumn',
    viewMode: 'chase',
  },
  {
    id: 'ste-catherine-rush',
    titleEn: 'Ste-Catherine Rush',
    titleFr: 'Ste-Catherine animée',
    spotId: 'desjardins',
    mood: 'golden',
    season: 'summer',
    viewMode: 'handlebars',
  },
  {
    id: 'snow-plateau',
    titleEn: 'Snow on the Plateau',
    titleFr: 'Neige sur le Plateau',
    spotId: 'plateau',
    mood: 'snow',
    season: 'winter',
    viewMode: 'chase',
  },
  {
    id: 'concordia-campus',
    titleEn: 'Concordia Campus',
    titleFr: 'Campus Concordia',
    spotId: 'concordia',
    mood: 'day',
    season: 'autumn',
    viewMode: 'chase',
  },
  {
    id: 'old-mtl-st-paul',
    titleEn: 'Old Montreal St-Paul',
    titleFr: 'Rue Saint-Paul Est',
    spotId: 'old-montreal',
    mood: 'golden',
    season: 'autumn',
    viewMode: 'stroll',
  },
];

/**
 * Quick-jump Montréal neighborhood spots shown in the TopBar & Map modal.
 * Contributor tip: verify `(x, z)` lands on a rideable street or plaza outside all building
 * colliders (`x = (lon - -73.5680) * 78018.29013141559`, `z = -(lat - 45.5050) * 111132.0`).
 */
export const MONTREAL_SPOTS: NeighborhoodSpot[] = [
  {
    id: 'mount-royal',
    nameEn: 'Mount Royal · Chemin Olmsted',
    nameFr: 'Mont-Royal · Chemin Olmsted',
    shortEn: 'Mount Royal',
    shortFr: 'Mont-Royal',
    subtitleEn: 'Panoramic showcase overlook facing Place Ville Marie & downtown skyline',
    subtitleFr: 'Panorama surplombant la Place Ville Marie et le centre-ville',
    x: -1105.7,
    z: -879.3,
    headingDeg: 139.6,
  },
  {
    id: 'downtown',
    nameEn: 'Downtown · Ste-Catherine & McGill',
    nameFr: 'Centre-ville · Ste-Catherine',
    shortEn: 'Downtown',
    shortFr: 'Centre-ville',
    x: -201.6,
    z: 360.8,
    headingDeg: 304.4,
  },
  {
    id: 'la-grande-roue',
    nameEn: 'Old Port · La Grande Roue',
    nameFr: 'Vieux-Port · La Grande Roue',
    shortEn: 'Grande Roue',
    shortFr: 'Grande Roue',
    subtitleEn: '60 m Ferris wheel on water island, footbridge, Christmas tree & tickets',
    subtitleFr: 'Grande roue de 60 m sur l’eau, passerelle, sapin de Noël et billetterie',
    x: 1416.0,
    z: -380.0,
    headingDeg: 108.0,
    moodHint: 'blue-hour',
  },
  {
    id: 'desjardins',
    nameEn: 'Sainte-Catherine · Esplanade Tranquille & Place des Arts',
    nameFr: 'Sainte-Catherine · Esplanade Tranquille et Place des Arts',
    shortEn: 'Ste-Catherine',
    shortFr: 'Ste-Catherine',
    subtitleEn: 'Esplanade Tranquille skating rink, Place des Arts & Centre Eaton',
    subtitleFr: 'Patinoire de l’Esplanade Tranquille, Place des Arts et Centre Eaton',
    x: 116.6,
    z: -198.9,
    headingDeg: 31.5,
  },
  {
    id: 'notre-dame',
    nameEn: 'Old Montreal · Notre-Dame Basilica',
    nameFr: 'Vieux-Montréal · Basilique Notre-Dame',
    shortEn: 'Notre-Dame',
    shortFr: 'Notre-Dame',
    subtitleEn: "Place d'Armes facing 110 Rue Notre-Dame Ouest — twin 69 m Neo-Gothic towers",
    subtitleFr: "Place d'Armes face au 110, rue Notre-Dame Ouest — tours néogothiques de 69 m",
    x: 820.0,
    z: 4.0,
    headingDeg: 119.9,
    moodHint: 'golden',
  },
  {
    id: 'mcgill',
    nameEn: 'McGill University · Roddick Gates',
    nameFr: 'Université McGill · Portail Roddick',
    shortEn: 'McGill',
    shortFr: 'McGill',
    subtitleEn: 'Greystone Arts Building, autumn maples & campus crowds',
    subtitleFr: 'Pavillon des Arts en pierre grise, érables et étudiants',
    x: -515.8,
    z: 143.6,
    headingDeg: 305.1,
  },
  {
    id: 'concordia',
    nameEn: 'Concordia · Hall, EV & JMSB',
    nameFr: 'Concordia · Pavillons H, EV & MB',
    shortEn: 'Concordia',
    shortFr: 'Concordia',
    subtitleEn: 'Guy-Concordia student hub, De Maisonneuve & bakeries',
    subtitleFr: 'Carrefour étudiant Guy-Concordia, boulangeries et cafés',
    x: -818.5,
    z: 889.1,
    headingDeg: 215.0,
  },
  {
    id: 'murals',
    nameEn: 'Saint-Laurent · Cafés & Boutiques',
    nameFr: 'Saint-Laurent · Cafés & Boutiques',
    shortEn: 'St-Laurent',
    shortFr: 'St-Laurent',
    x: -229.7,
    z: -906.6,
    headingDeg: 302.9,
  },
  {
    id: 'lachine-canal',
    nameEn: 'Lachine Canal · Griffintown',
    nameFr: 'Canal de Lachine · Griffintown',
    shortEn: 'Lachine Canal',
    shortFr: 'Canal Lachine',
    subtitleEn: 'Waterfront bike path, kayaks, locks & picnic banks',
    subtitleFr: 'Piste du canal, kayaks, écluses et berges',
    x: 690.4,
    z: 1695.7,
    headingDeg: 53.45,
    moodHint: 'golden',
  },
  {
    id: 'old-port-science',
    nameEn: 'Old Port · Science Centre & Skyline',
    nameFr: 'Vieux-Port · Centre des sciences',
    shortEn: 'Old Port',
    shortFr: 'Vieux-Port',
    subtitleEn: 'IMAX®TELUS, Voiles en Voiles, Bungee, Habitat 67 & Biosphère views',
    subtitleFr: 'IMAX®TELUS, Voiles en Voiles, Bungee, Habitat 67 et Biosphère',
    x: 1218.0,
    z: 22.0,
    headingDeg: 18.0,
    moodHint: 'golden',
  },
  {
    id: 'old-montreal',
    nameEn: 'Old Montreal · Rue Saint-Paul Est',
    nameFr: 'Vieux-Montréal · Rue Saint-Paul Est',
    shortEn: 'Old Montreal',
    shortFr: 'Vieux-Mtl',
    subtitleEn: 'Cobblestones, Christmas garlands, Québec flags & European cafés',
    subtitleFr: 'Pavés, guirlandes de Noël, drapeaux du Québec et cafés',
    x: 1174.4,
    z: -185.8,
    headingDeg: 210.0,
    moodHint: 'golden',
  },
  {
    id: 'plateau',
    nameEn: 'Plateau · Av. du Mont-Royal',
    nameFr: 'Plateau · Av. du Mont-Royal',
    shortEn: 'Plateau',
    shortFr: 'Plateau',
    x: -848.1,
    z: -2597.1,
    headingDeg: 33.3,
  },
];
