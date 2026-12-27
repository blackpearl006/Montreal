export type CreditCategory = 'data' | 'textures' | 'models' | 'libraries';

export interface CreditEntry {
  id: string;
  category: CreditCategory;
  name: string;
  by: string;
  licence: string;
  licenceUrl?: string;
  url: string;
  changedEn: string;
  changedFr: string;
}

export interface CreditSectionMeta {
  id: CreditCategory;
  titleEn: string;
  titleFr: string;
}

export const CREDIT_SECTIONS: readonly CreditSectionMeta[] = [
  { id: 'data', titleEn: 'Open Data & 3D City Models', titleFr: 'Données ouvertes et modèles 3D' },
  {
    id: 'textures',
    titleEn: 'Scanned PBR Surfaces & HDRI Skies',
    titleFr: 'Surfaces PBR numérisées et ciels HDRI',
  },
  {
    id: 'models',
    titleEn: '3D Models, Crowds & Motion',
    titleFr: 'Modèles 3D, foules et animation',
  },
  {
    id: 'libraries',
    titleEn: 'Engines, Controls & References',
    titleFr: 'Moteurs, contrôles et références',
  },
];

const LICENCE_URLS: Record<string, string> = {
  'CC-BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  ODbL: 'https://opendatacommons.org/licenses/odbl/',
  MIT: 'https://opensource.org/licenses/MIT',
  'Open Data': 'https://donnees.montreal.ca/',
};

export function getLicenceUrl(entry: CreditEntry): string | undefined {
  return entry.licenceUrl ?? LICENCE_URLS[entry.licence];
}

/**
 * Structured bilingual credits registry (modeled after boris-bikes/src/credits.js).
 * Keep in sync with README.md ("References, Open Data & Attribution").
 */
export const MONTREAL_CREDITS: readonly CreditEntry[] = [
  // --- Open Data & 3D City Models ---
  {
    id: 'montreal-lod2',
    category: 'data',
    name: 'Maquette numérique 3D (Bâtiments LOD2)',
    by: 'Ville de Montréal — Données ouvertes',
    licence: 'CC-BY 4.0',
    url: 'https://donnees.montreal.ca/',
    changedEn: 'Converted to streamed binary LOD2 geometry chunks with procedural Montreal PBR facades',
    changedFr: 'Converti en blocs binaires LOD2 diffusés avec façades PBR montréalaises',
  },
  {
    id: 'overture-osm',
    category: 'data',
    name: 'Overture Maps & OpenStreetMap',
    by: 'Overture Maps Foundation & OSM contributors',
    licence: 'ODbL',
    url: 'https://www.openstreetmap.org/copyright',
    changedEn: 'Building footprints, heights, road & REV cycling network, cafés, and parks across Zone A',
    changedFr: 'Empreintes et hauteurs de bâtiments, réseau routier et REV, cafés et parcs de la zone A',
  },
  {
    id: 'bixi-gbfs',
    category: 'data',
    name: 'BIXI Montréal GBFS Live Feed',
    by: 'BIXI Montréal',
    licence: 'Open Data',
    licenceUrl: 'https://gbfs.velobixi.com/',
    url: 'https://gbfs.velobixi.com/',
    changedEn: 'Live dock station locations and real-time classic & E-BIXI bike counts',
    changedFr: 'Emplacements de stations et disponibilité en temps réel des BIXI classiques et électriques',
  },
  {
    id: 'stm-gtfs',
    category: 'data',
    name: 'STM Metro Network (GTFS)',
    by: 'Société de transport de Montréal',
    licence: 'Open Data',
    licenceUrl: 'https://www.stm.info/en/about/developers',
    url: 'https://www.stm.info/',
    changedEn: 'Metro entrances and line badges for Green, Orange, Yellow, and Blue lines',
    changedFr: 'Accès au métro et badges des lignes verte, orange, jaune et bleue',
  },
  {
    id: 'open-meteo',
    category: 'data',
    name: 'Open-Meteo Weather API',
    by: 'Open-Meteo',
    licence: 'CC-BY 4.0',
    url: 'https://open-meteo.com/',
    changedEn: 'Live Montreal temperature and atmospheric mood conditions',
    changedFr: 'Température montréalaise en direct et conditions atmosphériques',
  },

  // --- Scanned PBR Surfaces & HDRI Skies ---
  {
    id: 'polyhaven-pbr',
    category: 'textures',
    name: 'Poly Haven Scanned PBR Materials (10 sets)',
    by: 'Poly Haven artists (Rob Tuytel, Dimitrios Savva, Amal Kumar & contributors)',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/textures',
    changedEn:
      'asphalt_02, cobblestone_floor_04, rocky_trail, concrete_floor_worn_001, leafy_grass, red_brick, rustic_stone_wall_02, bark_brown_02, pine_bark, castle_wall_slates — resized & WebP-compressed for WebGL',
    changedFr:
      'asphalt_02, cobblestone_floor_04, rocky_trail, concrete_floor_worn_001, leafy_grass, red_brick, rustic_stone_wall_02, bark_brown_02, pine_bark, castle_wall_slates — redimensionnées et compressées en WebP',
  },
  {
    id: 'polyhaven-hdri',
    category: 'textures',
    name: 'Kloofendal 48d Partly Cloudy (Pure Sky) 1K HDRI',
    by: 'Greg Zaal & Jarod Guest (Poly Haven)',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky',
    changedEn: 'Converted to PMREM environment reflections for Montreal daylight & metallic surfaces',
    changedFr: 'Converti en réflexions d’environnement PMREM pour le ciel et les surfaces métalliques',
  },

  // --- 3D Models, Crowds & Motion ---
  {
    id: 'boris-bikes',
    category: 'models',
    name: 'boris-bikes (Vehicles, Crowd Pipeline & Shaders)',
    by: 'terminum-labs/boris-bikes',
    licence: 'MIT',
    url: 'https://github.com/terminum-labs/boris-bikes',
    changedEn:
      'Baked vehicle decoder & meshes, MakeHuman GPU-skinned crowd pipeline, poses, and credits architecture — adapted for right-hand Montreal traffic',
    changedFr:
      'Décodeur et maillages de véhicules précalculés, pipeline de foules MakeHuman, poses et structure de crédits — adaptés à la conduite à droite montréalaise',
  },
  {
    id: 'comrade1280-cars',
    category: 'models',
    name: 'Generic passenger car pack',
    by: 'Comrade1280 (via boris-bikes baked vehicles)',
    licence: 'CC-BY 4.0',
    url: 'https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5',
    changedEn: 'Saloon, hatchback, and SUV meshes split into paint, glass, trim, and wheels for Montreal streets',
    changedFr: 'Berline, hayon et VUS découpés en peinture, vitres, garnitures et roues pour les rues de Montréal',
  },
  {
    id: 'makehuman-mpfb2',
    category: 'models',
    name: 'MakeHuman / MPFB2 Base Meshes & Rig Weights',
    by: 'MakeHuman Community',
    licence: 'CC0 1.0',
    url: 'https://github.com/makehumancommunity/mpfb2',
    changedEn: 'Realistic adult human proportions, morph targets, and GPU skinning weights for Montreal pedestrians',
    changedFr: 'Proportions humaines adultes réalistes, cibles de morphing et poids de skinning GPU pour les piétons',
  },
  {
    id: '100style-motion',
    category: 'models',
    name: '100STYLE Locomotion Dataset',
    by: 'Ian Mason, Sebastian Starke, Taku Komura (2022)',
    licence: 'CC-BY 4.0',
    url: 'https://www.ianmason.com/100style/',
    changedEn: 'Real-Time Style Modelling of Human Locomotion — stylized walking cycles and gait variations',
    changedFr: 'Real-Time Style Modelling of Human Locomotion — cycles de marche stylisés et variations d’allure',
  },
  {
    id: 'procedural-animals',
    category: 'models',
    name: 'threejs-procedural-animals',
    by: 'Majid Manzarpour',
    licence: 'MIT',
    url: 'https://github.com/majidmanzarpour/threejs-procedural-animals',
    changedEn: 'Procedural dog sculpting & gait locomotion reference adapted for Montreal park dogs',
    changedFr: 'Référence de sculpture et locomotion procédurale canine adaptée aux chiens des parcs montréalais',
  },
  {
    id: 'mumbai-darshan',
    category: 'models',
    name: 'mumbai-darshan (Road Navigation Pattern)',
    by: 'Parthgit0',
    licence: 'MIT',
    url: 'https://github.com/Parthgit0/mumbai-darshan',
    changedEn: 'Road-following Dijkstra routing & guided Auto-Ride pattern adapted to Montreal streets',
    changedFr: 'Routage Dijkstra sur graphe routier et visite guidée Auto-Ride adaptés aux rues de Montréal',
  },

  // --- Engines, Controls & References ---
  {
    id: 'threejs',
    category: 'libraries',
    name: 'Three.js',
    by: 'Three.js contributors',
    licence: 'MIT',
    url: 'https://threejs.org/',
    changedEn: 'WebGL 3D rendering engine, instanced crowds, and PBR material pipeline',
    changedFr: 'Moteur de rendu 3D WebGL, foules instanciées et pipeline de matériaux PBR',
  },
  {
    id: 'camera-controls',
    category: 'libraries',
    name: 'camera-controls',
    by: 'yomotsu',
    licence: 'MIT',
    url: 'https://github.com/yomotsu/camera-controls',
    changedEn: 'SmoothDamp spring-damped camera inertia and orbit transitions',
    changedFr: 'Inertie de caméra amortie par ressort et transitions d’orbite fluides',
  },
  {
    id: 'opencities',
    category: 'libraries',
    name: 'OpenCities',
    by: 'William Wei Zhu',
    licence: 'MIT',
    url: 'https://github.com/william-wei-zhu/opencities',
    changedEn: '2D-outline hover picking pattern, highlight shell, and place card UX inspiration',
    changedFr: 'Inspiration pour la sélection au survol 2D, la mise en évidence et les fiches de lieux',
  },
  {
    id: 'landmark-photos',
    category: 'libraries',
    name: 'Montreal Landmark Reference Photographs',
    by: 'Wikimedia Commons & public Montreal archives',
    licence: 'CC-BY 4.0',
    url: 'https://commons.wikimedia.org/',
    changedEn: 'Curated architectural references for McGill, Biosphère, Habitat 67, Old Port, and Ste-Catherine',
    changedFr: 'Références architecturales pour McGill, la Biosphère, Habitat 67, le Vieux-Port et Sainte-Catherine',
  },
];
