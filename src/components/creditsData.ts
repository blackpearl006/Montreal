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
    titleEn: 'Engines, Post-Processing & References',
    titleFr: 'Moteurs, post-traitement et références',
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
 * Keep strictly in sync with README.md ("References, Open Data & Attribution").
 */
export const MONTREAL_CREDITS: readonly CreditEntry[] = [
  // --- Open Data & 3D City Models ---
  {
    id: 'montreal-lod2',
    category: 'data',
    name: 'Maquette numérique 3D (Bâtiments LOD2 CityGML)',
    by: 'Ville de Montréal — Données ouvertes',
    licence: 'CC-BY 4.0',
    url: 'https://donnees.montreal.ca/',
    changedEn:
      '25,805 real Montréal LOD2 buildings converted into 106 streamed geometry-only chunks (split WallSurface/RoofSurface) shaded with procedural Montreal PBR & 3D interior-mapping facades',
    changedFr:
      '25 805 bâtiments LOD2 réels de Montréal convertis en 106 blocs binaires (murs et toits séparés) habillés de façades PBR montréalaises et d’intérieurs 3D',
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
    changedEn: 'Live curb-snapped dock stations and real-time classic & E-BIXI bike availability',
    changedFr: 'Stations alignées sur les bordures et disponibilité en temps réel des BIXI classiques et électriques',
  },
  {
    id: 'stm-gtfs',
    category: 'data',
    name: 'STM Metro Network (GTFS)',
    by: 'Société de transport de Montréal',
    licence: 'Open Data',
    licenceUrl: 'https://www.stm.info/en/about/developers',
    url: 'https://www.stm.info/',
    changedEn: 'Modernist STM Metro pavilions, glowing M totems, and Green/Orange/Yellow/Blue line badges',
    changedFr: 'Édicules modernistes du métro STM, totems « M » lumineux et badges des lignes verte, orange, jaune et bleue',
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
    id: 'polyhaven-hdri-skies',
    category: 'textures',
    name: 'Pure Sky 2K HDRIs & Photographed Sky Domes (5 skies)',
    by: 'Greg Zaal, Jarod Guest & Sergej Majboroda (Poly Haven)',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/hdris',
    changedEn:
      'kloofendal_48d_partly_cloudy_puresky, kloofendal_38d_partly_cloudy_puresky, kloppenheim_07_puresky, evening_road_01_puresky & overcast_soil_puresky — mood-matched 2K PMREM IBL maps + upper-hemisphere sky domes',
    changedFr:
      'kloofendal_48d_partly_cloudy_puresky, kloofendal_38d_partly_cloudy_puresky, kloppenheim_07_puresky, evening_road_01_puresky et overcast_soil_puresky — cartes IBL PMREM 2K par ambiance et dômes de ciel photographiés',
  },
  {
    id: 'polyhaven-roads-sidewalks',
    category: 'textures',
    name: 'Road, Sidewalk & Paving PBR Scans (2K/1K)',
    by: 'Charlotte Baglioni, Dario Barresi, Rob Tuytel & Poly Haven contributors',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/textures',
    changedEn:
      'asphalt_01, concrete_pavement, asphalt_02, cobblestone_floor_04, rocky_trail & concrete_floor_worn_001 — progressive 2K desktop / 1K mobile WebP diffuse, normal & roughness maps',
    changedFr:
      'asphalt_01, concrete_pavement, asphalt_02, cobblestone_floor_04, rocky_trail et concrete_floor_worn_001 — cartes WebP 2K bureau / 1K mobile (albedo, normales, rugosité)',
  },
  {
    id: 'polyhaven-architecture',
    category: 'textures',
    name: 'Montreal Architectural Masonry & Roof PBR Scans (2K)',
    by: 'Poly Haven artists',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/textures',
    changedEn:
      'red_bricks_04, red_brick, stone_block_wall, rustic_stone_wall_02, sandstone_blocks_04, roof_slates_03 & castle_wall_slates — Plateau brick, Old Montreal greystone, Saint-Marc limestone & heritage roofs',
    changedFr:
      'red_bricks_04, red_brick, stone_block_wall, rustic_stone_wall_02, sandstone_blocks_04, roof_slates_03 et castle_wall_slates — brique du Plateau, pierre grise du Vieux-Montréal, calcaire et ardoise',
  },
  {
    id: 'polyhaven-nature',
    category: 'textures',
    name: 'Park Ground & Tree Bark PBR Scans (2K)',
    by: 'Poly Haven artists',
    licence: 'CC0 1.0',
    url: 'https://polyhaven.com/textures',
    changedEn:
      'leafy_grass, forest_leaves_02, park_dirt, bark_brown_02 & pine_bark — Mount Royal & Lachine Canal lawns, autumn leaf litter, Sugar Maple & Eastern White Pine bark',
    changedFr:
      'leafy_grass, forest_leaves_02, park_dirt, bark_brown_02 et pine_bark — pelouses du mont Royal et du canal de Lachine, feuilles d’automne, écorces d’érable à sucre et de pin blanc',
  },

  // --- 3D Models, Crowds & Motion ---
  {
    id: 'boris-bikes',
    category: 'models',
    name: 'boris-bikes (Shaders, Trees, Crowds, Vehicles & Wildlife)',
    by: 'terminum-labs/boris-bikes',
    licence: 'MIT',
    url: 'https://github.com/terminum-labs/boris-bikes',
    changedEn:
      'Ported/adapted for Montréal (zero London data): facade interior-mapping/relief/lived shaders, organic tree growth & foliage mipmaps, ground/water breakup, road anti-tiling & ironwork, photographed sky & shadow texel snapping, 30-bone pose/cycling IK & hero-grip hands, baked vehicle decoder/meshes, sculpted squirrel/pigeon/gull/quadruped lofting, street-furniture detailing & credits layout',
    changedFr:
      'Porté/adapté pour Montréal (aucune donnée londonienne) : shaders de façades/intérieurs 3D, arbres organiques et feuillage, pelouses/eau, routes et regards, dômes de ciel et ombres, squelette 30 os/IK vélo et mains en vue guidon, véhicules précalculés, écureuils/pigeons/goélands/chiens, mobilier urbain et structure de crédits',
  },
  {
    id: 'comrade1280-cars',
    category: 'models',
    name: 'Generic passenger car pack',
    by: 'Comrade1280 (via boris-bikes baked vehicles)',
    licence: 'CC-BY 4.0',
    url: 'https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5',
    changedEn:
      'Saloon, hatchback, and SUV meshes split into clearcoat paint, panel gaps, tinted glass, machined alloy rims & reactive lamps for right-hand Montreal streets',
    changedFr:
      'Berline, hayon et VUS découpés en peinture vernie, joints de carrosserie, vitres teintées, jantes alliage et feux réactifs pour Montréal',
  },
  {
    id: 'makehuman-mpfb2',
    category: 'models',
    name: 'MakeHuman / MPFB2 Base Meshes & Rig Weights',
    by: 'MakeHuman Community',
    licence: 'CC0 1.0',
    url: 'https://github.com/makehumancommunity/mpfb2',
    changedEn:
      '51 realistic adult human meshes (50 diverse Montreal pedestrians + player & NPC BIXI cyclists) shaped from body/face morph targets with 1024px atlases and GPU skinning weights',
    changedFr:
      '51 maillages humains adultes réalistes (50 piétons montréalais diversifiés + cycliste joueur et cyclistes BIXI) avec cibles morphologiques, textures 1024px et skinning GPU',
  },
  {
    id: '100style-motion',
    category: 'models',
    name: '100STYLE Motion Capture Dataset',
    by: 'Ian Mason, Sebastian Starke, Taku Komura (I3D 2022)',
    licence: 'CC-BY 4.0',
    url: 'https://www.ianmason.com/100style/',
    changedEn:
      'Real-Time Style Modelling of Human Locomotion — 15 extracted BVH clips (11 walking styles + 4 idles) calibrated to our 30-bone rig with zero-foot-slip IK',
    changedFr:
      'Real-Time Style Modelling of Human Locomotion — 15 séquences BVH extraites (11 allures de marche + 4 postures au repos) calibrées sur notre squelette 30 os sans glissement de pied',
  },
  {
    id: 'procedural-animals',
    category: 'models',
    name: 'threejs-procedural-animals',
    by: 'Majid Manzarpour',
    licence: 'MIT',
    url: 'https://github.com/majidmanzarpour/threejs-procedural-animals',
    changedEn: 'Procedural dog sculpting & IK locomotion reference for Montreal park dogs',
    changedFr: 'Référence de sculpture et locomotion procédurale canine pour les chiens des parcs montréalais',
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

  // --- Engines, Post-Processing & References ---
  {
    id: 'threejs',
    category: 'libraries',
    name: 'Three.js',
    by: 'Three.js contributors',
    licence: 'MIT',
    url: 'https://threejs.org/',
    changedEn: 'WebGL 3D engine, EffectComposer (UnrealBloom, SMAA, ACESFilmic OutputPass), instancing & PBR pipeline',
    changedFr: 'Moteur 3D WebGL, EffectComposer (UnrealBloom, SMAA, ACESFilmic OutputPass), instanciation et pipeline PBR',
  },
  {
    id: 'n8ao',
    category: 'libraries',
    name: 'N8AO (Real-Time Screen-Space Ambient Occlusion)',
    by: 'N8python',
    licence: 'CC0 1.0',
    url: 'https://github.com/N8python/n8ao',
    changedEn: 'High-tier desktop half-resolution contact ambient occlusion pass grounding buildings, wheels, curbs & crowds',
    changedFr: 'Passe d’occlusion ambiante demi-résolution sur ordinateur ancrant bâtiments, roues, trottoirs et piétons',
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
    name: 'Montreal 30-Landmark Reference Photographs (86 curated images)',
    by: 'Wikimedia Commons contributors (Public Domain, CC0 1.0, CC BY 2.0/3.0/4.0)',
    licence: 'CC0 1.0',
    licenceUrl: 'https://commons.wikimedia.org/',
    url: 'https://commons.wikimedia.org/',
    changedEn:
      '30 compact 800px architectural photos & 86 reference views (20/30 primary PD/CC0, 10/30 CC BY 2.0–4.0 — zero NC/ND/copyrighted images) informing all 30 Montreal landmarks, including Montréal City Hall, Château Ramezay, Sun Life, Windsor Station, Bell Centre & MBAM; coordinates cross-verified against OpenStreetMap Nominatim & Wikipedia',
    changedFr:
      '30 photographies architecturales 800px et 86 vues de référence (20/30 principales DP/CC0, 10/30 CC BY 2.0–4.0 — aucune image NC/ND) guidant les 30 repères montréalais, dont l’Hôtel de Ville, Château Ramezay, Sun Life, Gare Windsor, Centre Bell et le MBAM; coordonnées vérifiées via OpenStreetMap et Wikipédia',
  },
];
