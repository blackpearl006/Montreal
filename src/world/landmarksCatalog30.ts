import * as THREE from 'three';
import type { BuildingCollider } from './collision';

export type Landmark30Category = 'landmark' | 'university' | 'plaza';

export interface MontrealLandmark30Entry {
  id: string;
  slug: string;
  name: string;
  nameFr: string;
  category: Landmark30Category;
  address: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
  heightM: number;
  floors?: number;
  halfW: number;
  halfD: number;
  neighborhoodEn: string;
  neighborhoodFr: string;
  descriptionEn: string;
  descriptionFr: string;
  photoUrl: string;
  isNewHero?: boolean;
}

/**
 * Unified 30-landmark catalog populated with verified WGS84 coordinates & exact
 * local-meter world projection (`ORIGIN_LAT = 45.5050`, `ORIGIN_LON = -73.5680`,
 * `METERS_PER_DEG_LAT = 111132.0`, `METERS_PER_DEG_LON = 78018.29013141559`).
 *
 * Open-source contributor guide (see `CONTRIBUTING.md` & `THIRD_PARTY_LICENSES.md`):
 *   1. Verify exact WGS84 `(lat, lon)` via OpenStreetMap / Wikidata and compute `(x, z)`.
 *   2. Add a Public Domain, CC0, or CC BY 2.0/3.0/4.0 photo (`800px` JPEG, `<= 85 KB`)
 *      at `public/data/landmark-photos/<slug>.jpg` and credit it in both
 *      `THIRD_PARTY_LICENSES.md` and `src/components/creditsData.ts`.
 *   3. Add merged-geometry 3D builder (`<= 4` draw calls, `-2.5 m` foundation skirt,
 *      `950 m` distance cull, solid `BuildingCollider` in `getColliders()`, never
 *      `transmission > 0`).
 *   4. Add the footprint exclusion AABB to `NEW_HERO_EXCLUSION_AABBS` below,
 *      `src/world/workers/chunkBuffers.ts`, and `scripts/build_lod2_chunks.py`.
 */
export const MONTREAL_30_LANDMARKS: readonly MontrealLandmark30Entry[] = [
  {
    id: 'lm-notre-dame',
    slug: 'notre-dame',
    name: 'Notre-Dame Basilica',
    nameFr: 'Basilique Notre-Dame de Montréal',
    category: 'landmark',
    address: '110 Rue Notre-Dame O.',
    lat: 45.504436,
    lon: -73.55599,
    x: 919.9,
    z: 58.8,
    heightM: 69,
    halfW: 30,
    halfD: 36,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    descriptionEn: 'Gothic Revival masterpiece on Place d’Armes famed for its deep blue vaulted ceiling and twin bell towers.',
    descriptionFr: 'Chef-d’œuvre néogothique de la place d’Armes, célèbre pour sa voûte étoilée bleu nuit et ses deux tours.',
    photoUrl: './data/landmark-photos/notre-dame.jpg',
  },
  {
    id: 'lm-marche-bonsecours',
    slug: 'marche-bonsecours',
    name: 'Marché Bonsecours',
    nameFr: 'Marché Bonsecours',
    category: 'landmark',
    address: '350 Rue Saint-Paul E.',
    lat: 45.508946,
    lon: -73.551527,
    x: 1285.7,
    z: -435.0,
    heightM: 32,
    halfW: 38,
    halfD: 20,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    descriptionEn: 'Iconic silver-domed 1847 public market hall overlooking the Old Port and Rue Saint-Paul.',
    descriptionFr: 'Emblématique marché public de 1847 coiffé d’un dôme argenté face au Vieux-Port.',
    photoUrl: './data/landmark-photos/marche-bonsecours.jpg',
  },
  {
    id: 'lm-grande-roue',
    slug: 'grande-roue',
    name: 'La Grande Roue de Montréal',
    nameFr: 'La Grande Roue de Montréal',
    category: 'landmark',
    address: 'Bassin Bonsecours, Old Port',
    lat: 45.508482,
    lon: -73.548658,
    x: 1482.3,
    z: -355.6,
    heightM: 60,
    halfW: 22,
    halfD: 36,
    neighborhoodEn: 'Old Port · Bassin Bonsecours',
    neighborhoodFr: 'Vieux-Port · Bassin Bonsecours',
    descriptionEn: 'Canada’s tallest observation wheel (60 m) set on a water-surrounded island strip in Bassin Bonsecours with a timber footbridge and bistro pavilion.',
    descriptionFr: 'La plus grande roue d’observation au Canada (60 m) sur un îlot entouré d’eau au bassin Bonsecours, relié par une passerelle piétonne.',
    photoUrl: './data/landmark-photos/grande-roue.jpg',
  },
  {
    id: 'lm-clock-tower',
    slug: 'clock-tower',
    name: 'Clock Tower & Clock Tower Beach',
    nameFr: 'Tour de l’Horloge & Plage de l’Horloge',
    category: 'landmark',
    address: 'Quai de l’Horloge',
    lat: 45.512244,
    lon: -73.5457,
    x: 1732.0,
    z: -800.2,
    heightM: 45,
    halfW: 16,
    halfD: 16,
    neighborhoodEn: 'Old Port · Quai de l’Horloge',
    neighborhoodFr: 'Vieux-Port · Quai de l’Horloge',
    descriptionEn: 'Iconic 1922 white maritime memorial clock tower rising 45 m above the St. Lawrence beside Plage de l’Horloge.',
    descriptionFr: 'Emblématique tour commémorative blanche de 1922 haute de 45 m, voisine de la plage de l’Horloge.',
    photoUrl: './data/landmark-photos/clock-tower.jpg',
  },
  {
    id: 'lm-science-imax',
    slug: 'science-imax',
    name: 'Montreal Science Centre & IMAX',
    nameFr: 'Centre des sciences de Montréal et IMAX',
    category: 'landmark',
    address: 'Quai King-Edward',
    lat: 45.504652,
    lon: -73.55135,
    x: 1287.3,
    z: 22.2,
    heightM: 20,
    halfW: 32,
    halfD: 74,
    neighborhoodEn: 'Old Port · Quai King-Edward',
    neighborhoodFr: 'Vieux-Port · Quai King-Edward',
    descriptionEn: 'Interactive science museum and giant-screen IMAX®TELUS theatre spanning Quai King-Edward facing Habitat 67.',
    descriptionFr: 'Musée scientifique interactif et cinéma IMAX®TELUS sur le quai King-Edward face à Habitat 67.',
    photoUrl: './data/landmark-photos/science-imax.jpg',
  },
  {
    id: 'lm-place-jc',
    slug: 'place-jc',
    name: 'Place Jacques-Cartier & Nelson’s Column',
    nameFr: 'Place Jacques-Cartier et colonne Nelson',
    category: 'plaza',
    address: 'Place Jacques-Cartier',
    lat: 45.507936,
    lon: -73.552958,
    x: 1154.7,
    z: -311.2,
    heightM: 22,
    halfW: 24,
    halfD: 28,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    descriptionEn: 'Sloped cobblestone square illuminated with golden garlands, outdoor cafés, heritage greystone facades, and Nelson’s Column.',
    descriptionFr: 'Place pavée illuminée de guirlandes dorées, terrasses, façades en pierre grise et colonne Nelson.',
    photoUrl: './data/landmark-photos/place-jc.jpg',
  },
  {
    id: 'lm-city-hall',
    slug: 'city-hall',
    name: 'Montréal City Hall / Hôtel de Ville',
    nameFr: 'Hôtel de Ville de Montréal',
    category: 'landmark',
    address: '275 Rue Notre-Dame E.',
    lat: 45.508838,
    lon: -73.554142,
    x: 1081.2,
    z: -426.5,
    heightM: 39,
    floors: 5,
    halfW: 38,
    halfD: 18,
    neighborhoodEn: 'Old Montreal · Place Jacques-Cartier',
    neighborhoodFr: 'Vieux-Montréal · Place Jacques-Cartier',
    descriptionEn: 'Grand Second Empire French limestone seat of municipal government crowned by slate mansard roofs, dormers, ceremonial balcony, and bronze clock campanile.',
    descriptionFr: 'Majestueux édifice Second Empire en calcaire orné de toits mansardés en ardoise, lucarnes, balcon d’honneur et campanile de bronze.',
    photoUrl: './data/landmark-photos/city-hall.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-chateau-ramezay',
    slug: 'chateau-ramezay',
    name: 'Château Ramezay',
    nameFr: 'Château Ramezay',
    category: 'landmark',
    address: '280 Rue Notre-Dame E.',
    lat: 45.508764,
    lon: -73.553169,
    x: 1157.1,
    z: -418.3,
    heightM: 14,
    floors: 2,
    halfW: 22,
    halfD: 11,
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    descriptionEn: '1705 French Regime fieldstone manor featuring crimson-red wooden shutters, steep gabled grey roof with dormers, stone end chimneys, and corner turret.',
    descriptionFr: 'Manoir de 1705 en pierre des champs avec volets rouge cramoisi, toit à pignons gris à lucarnes, cheminées en pierre et tourelle d’angle.',
    photoUrl: './data/landmark-photos/chateau-ramezay.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-habitat-67',
    slug: 'habitat-67',
    name: 'Habitat 67',
    nameFr: 'Habitat 67',
    category: 'landmark',
    address: '2600 Av. Pierre-Dupuy',
    lat: 45.499878,
    lon: -73.543792,
    x: 1903.6,
    z: 544.5,
    heightM: 48,
    floors: 12,
    halfW: 52,
    halfD: 68,
    neighborhoodEn: 'Cité du Havre',
    neighborhoodFr: 'Cité du Havre',
    descriptionEn: 'Moshe Safdie’s world-famous cascading Expo 67 residential ziggurat with landscaped roof terraces along the St. Lawrence.',
    descriptionFr: 'Célèbre complexe résidentiel d’Expo 67 signé Moshe Safdie avec terrasses verdoyantes sur le fleuve.',
    photoUrl: './data/landmark-photos/habitat-67.jpg',
  },
  {
    id: 'lm-biosphere',
    slug: 'biosphere',
    name: 'La Biosphère',
    nameFr: 'La Biosphère de Montréal',
    category: 'landmark',
    address: 'Parc Jean-Drapeau, Île Sainte-Hélène',
    lat: 45.514086,
    lon: -73.531427,
    x: 2853.4,
    z: -1009.8,
    heightM: 62,
    halfW: 42,
    halfD: 42,
    neighborhoodEn: 'Parc Jean-Drapeau · Île Sainte-Hélène',
    neighborhoodFr: 'Parc Jean-Drapeau · Île Sainte-Hélène',
    descriptionEn: 'Buckminster Fuller’s iconic Expo 67 steel geodesic dome gleaming across the St. Lawrence River from Old Port.',
    descriptionFr: 'Le dôme géodésique d’Expo 67 de Buckminster Fuller qui brille face au Vieux-Port.',
    photoUrl: './data/landmark-photos/biosphere.jpg',
  },
  {
    id: 'lm-place-ville-marie',
    slug: 'place-ville-marie',
    name: 'Place Ville Marie',
    nameFr: 'Place Ville Marie',
    category: 'landmark',
    address: '1 Place Ville Marie',
    lat: 45.501584,
    lon: -73.568634,
    x: -46.8,
    z: 366.7,
    heightM: 188,
    floors: 42,
    halfW: 38,
    halfD: 38,
    neighborhoodEn: 'Downtown',
    neighborhoodFr: 'Centre-ville',
    descriptionEn: 'I.M. Pei’s 1962 cruciform aluminum-and-glass skyscraper crowned by Montreal’s iconic 4-beam rotating sky beacon.',
    descriptionFr: 'Tour cruciforme de 1962 signée I.M. Pei, couronnée du célèbre phare rotatif à quatre faisceaux.',
    photoUrl: './data/landmark-photos/place-ville-marie.jpg',
  },
  {
    id: 'lm-1000-dlg',
    slug: '1000-dlg',
    name: '1000 De La Gauchetière',
    nameFr: '1000 De La Gauchetière',
    category: 'landmark',
    address: '1000 Rue De La Gauchetière O.',
    lat: 45.498201,
    lon: -73.566247,
    x: 132.1,
    z: 752.9,
    heightM: 205,
    floors: 51,
    halfW: 34,
    halfD: 34,
    neighborhoodEn: 'Downtown',
    neighborhoodFr: 'Centre-ville',
    descriptionEn: 'Montreal’s tallest building (205 m), topped by a postmodern verdigris-copper stepped pyramid and spire.',
    descriptionFr: 'Plus haut gratte-ciel de Montréal (205 m), surmonté d’une pyramide postmoderne en cuivre vert-de-gris.',
    photoUrl: './data/landmark-photos/1000-dlg.jpg',
  },
  {
    id: 'lm-sun-life',
    slug: 'sun-life',
    name: 'Sun Life Building',
    nameFr: 'Édifice Sun Life',
    category: 'landmark',
    address: '1155 Rue Metcalfe',
    lat: 45.500202,
    lon: -73.570196,
    x: -171.4,
    z: 533.2,
    heightM: 122,
    floors: 24,
    halfW: 42,
    halfD: 34,
    neighborhoodEn: 'Downtown · Dorchester Square',
    neighborhoodFr: 'Centre-ville · Square Dorchester',
    descriptionEn: 'Monumental 1931 Beaux-Arts pale Stanstead granite fortress with 3-tier symmetrical setbacks and a giant-order Corinthian colonnade facing Dorchester Square.',
    descriptionFr: 'Monumental édifice Beaux-Arts de 1931 en granit clair de Stanstead, avec retraits symétriques à trois niveaux et colonnade corinthienne face au square Dorchester.',
    photoUrl: './data/landmark-photos/sun-life.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-mary-queen',
    slug: 'mary-queen',
    name: 'Mary, Queen of the World Cathedral',
    nameFr: 'Cathédrale Marie-Reine-du-Monde',
    category: 'landmark',
    address: '1085 Rue de la Cathédrale',
    lat: 45.49942,
    lon: -73.568852,
    x: -22.9,
    z: 644.5,
    heightM: 77,
    halfW: 32,
    halfD: 40,
    neighborhoodEn: 'Downtown · Place du Canada',
    neighborhoodFr: 'Centre-ville · Place du Canada',
    descriptionEn: 'One-third-scale homage to St. Peter’s Basilica in Rome crowned by a 77 m verdigris-copper dome and 13 roofline statues.',
    descriptionFr: 'Réplique au tiers de Saint-Pierre de Rome coiffée d’un dôme en cuivre vert-de-gris de 77 m.',
    photoUrl: './data/landmark-photos/mary-queen.jpg',
  },
  {
    id: 'lm-christ-church',
    slug: 'christ-church',
    name: 'Christ Church Cathedral',
    nameFr: 'Cathédrale Christ Church',
    category: 'landmark',
    address: '635 Rue Sainte-Catherine O.',
    lat: 45.503705,
    lon: -73.570106,
    x: -166.7,
    z: 138.6,
    heightM: 70,
    halfW: 22,
    halfD: 28,
    neighborhoodEn: 'Downtown · Rue Sainte-Catherine O.',
    neighborhoodFr: 'Centre-ville · Rue Sainte-Catherine O.',
    descriptionEn: 'Delicate 1859 Gothic Revival Anglican cathedral whose emerald-copper needle spire rises beside modern glass towers.',
    descriptionFr: 'Délicate cathédrale anglicane néogothique de 1859 dont la fine flèche en cuivre s’élève rue Sainte-Catherine.',
    photoUrl: './data/landmark-photos/christ-church.jpg',
  },
  {
    id: 'lm-st-patricks',
    slug: 'st-patricks',
    name: 'St. Patrick’s Basilica',
    nameFr: 'Basilique Saint-Patrick',
    category: 'landmark',
    address: '460 Boul. René-Lévesque O.',
    lat: 45.503544,
    lon: -73.56479,
    x: 239.3,
    z: 160.3,
    heightM: 69,
    halfW: 24,
    halfD: 28,
    neighborhoodEn: 'Downtown · Quartier international',
    neighborhoodFr: 'Centre-ville · Quartier international',
    descriptionEn: 'Historic 1847 Gothic Revival basilica of Montreal’s Irish community with a soaring emerald-copper steeple.',
    descriptionFr: 'Basilique néogothique historique de 1847 coiffée d’un clocher en cuivre émeraude.',
    photoUrl: './data/landmark-photos/st-patricks.jpg',
  },
  {
    id: 'lm-palais-congres',
    slug: 'palais-congres',
    name: 'Palais des congrès',
    nameFr: 'Palais des congrès de Montréal',
    category: 'landmark',
    address: '1001 Place Jean-Paul-Riopelle',
    lat: 45.505125,
    lon: -73.560705,
    x: 624.1,
    z: 66.7,
    heightM: 28,
    halfW: 44,
    halfD: 36,
    neighborhoodEn: 'Quartier international',
    neighborhoodFr: 'Quartier international',
    descriptionEn: 'Montreal’s rainbow-glass convention centre hosting ALL IN AI, CV & startup summits.',
    descriptionFr: 'Le célèbre palais au mur-rideau multicolore accueillant conférences en IA et festivals.',
    photoUrl: './data/landmark-photos/palais-congres.jpg',
  },
  {
    id: 'lm-aldred',
    slug: 'aldred',
    name: 'Aldred Building',
    nameFr: 'Édifice Aldred',
    category: 'landmark',
    address: '507 Place d’Armes',
    lat: 45.505298,
    lon: -73.556671,
    x: 878.6,
    z: -29.5,
    heightM: 96,
    floors: 23,
    halfW: 20,
    halfD: 22,
    neighborhoodEn: 'Old Montreal · Place d’Armes',
    neighborhoodFr: 'Vieux-Montréal · Place d’Armes',
    descriptionEn: 'Slender 1931 Art Deco limestone tower overlooking Place d’Armes with stepped ziggurat setbacks.',
    descriptionFr: 'Élégante tour Art déco de 1931 en calcaire à retraits étagés surplombant la place d’Armes.',
    photoUrl: './data/landmark-photos/aldred.jpg',
  },
  {
    id: 'lm-windsor-station',
    slug: 'windsor-station',
    name: 'Windsor Station',
    nameFr: 'Gare Windsor',
    category: 'landmark',
    address: '1100 Av. des Canadiens-de-Montréal',
    lat: 45.497461,
    lon: -73.568661,
    x: -51.6,
    z: 837.8,
    heightM: 52,
    floors: 8,
    halfW: 46,
    halfD: 28,
    neighborhoodEn: 'Downtown · Av. des Canadiens-de-Montréal',
    neighborhoodFr: 'Centre-ville · Av. des Canadiens-de-Montréal',
    descriptionEn: '1889 Richardsonian Romanesque CP rail terminus crafted from rusticated greystone, round corner turrets with conical copper roofs, arched portico, and clock tower.',
    descriptionFr: 'Ancienne gare du Canadien Pacifique (1889) de style roman richardsonien en pierre grise rustiquée, tourelles coniques en cuivre, portique à arcades et tour d’horloge.',
    photoUrl: './data/landmark-photos/windsor-station.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-bell-centre',
    slug: 'bell-centre',
    name: 'Bell Centre / Centre Bell',
    nameFr: 'Centre Bell',
    category: 'landmark',
    address: '1909 Av. des Canadiens-de-Montréal',
    lat: 45.496036,
    lon: -73.569203,
    x: -93.8,
    z: 996.2,
    heightM: 42,
    halfW: 62,
    halfD: 48,
    neighborhoodEn: 'Downtown · Av. des Canadiens-de-Montréal',
    neighborhoodFr: 'Centre-ville · Av. des Canadiens-de-Montréal',
    descriptionEn: 'Home of the Montreal Canadiens featuring terracotta-brick heritage piers, dark louver penthouse, glazed corner rotunda, and glowing backlit Centre Bell marquee.',
    descriptionFr: 'Domicile des Canadiens de Montréal reconnaissable à son socle en brique terre cuite, sa rotonde vitrée et son enseigne lumineuse Centre Bell.',
    photoUrl: './data/landmark-photos/bell-centre.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-mount-royal-cross',
    slug: 'mount-royal-cross',
    name: 'Mount Royal Cross',
    nameFr: 'Croix du mont Royal',
    category: 'landmark',
    address: 'Parc du Mont-Royal',
    lat: 45.508839,
    lon: -73.587902,
    x: -1544.8,
    z: -433.4,
    heightM: 31,
    halfW: 14,
    halfD: 14,
    neighborhoodEn: 'Parc du Mont-Royal',
    neighborhoodFr: 'Parc du Mont-Royal',
    descriptionEn: 'Illuminated 31-metre steel cross standing watch over Montreal’s skyline since 1924.',
    descriptionFr: 'Croix d’acier illuminée de 31 mètres qui veille sur le ciel montréalais depuis 1924.',
    photoUrl: './data/landmark-photos/mount-royal-cross.jpg',
  },
  {
    id: 'lm-kondiaronk',
    slug: 'kondiaronk',
    name: 'Chalet du Mont-Royal & Kondiaronk Belvedere',
    nameFr: 'Chalet du Mont-Royal et Belvédère Kondiaronk',
    category: 'plaza',
    address: '1196 Voie Camillien-Houde',
    lat: 45.503904,
    lon: -73.58751,
    x: -1540.9,
    z: 150.0,
    heightM: 18,
    halfW: 40,
    halfD: 24,
    neighborhoodEn: 'Parc du Mont-Royal',
    neighborhoodFr: 'Parc du Mont-Royal',
    descriptionEn: '1932 Beaux-Arts stone pavilion and semicircular panoramic terrace overlooking Downtown Montreal and the St. Lawrence.',
    descriptionFr: 'Pavillon Beaux-Arts de 1932 et terrasse panoramique semi-circulaire surplombant le centre-ville et le fleuve.',
    photoUrl: './data/landmark-photos/kondiaronk.jpg',
  },
  {
    id: 'lm-st-joseph-oratory',
    slug: 'st-joseph-oratory',
    name: 'Saint Joseph’s Oratory',
    nameFr: 'Oratoire Saint-Joseph du Mont-Royal',
    category: 'landmark',
    address: '3800 Ch. Queen-Mary',
    lat: 45.492052,
    lon: -73.616699,
    x: -3807.3,
    z: 1455.8,
    heightM: 97,
    halfW: 52,
    halfD: 60,
    neighborhoodEn: 'Côte-des-Neiges · Mont-Royal',
    neighborhoodFr: 'Côte-des-Neiges · Mont-Royal',
    descriptionEn: 'Canada’s largest church, crowned by one of the world’s largest Renaissance-Revival copper domes.',
    descriptionFr: 'La plus grande église du Canada, surmontée d’un immense dôme en cuivre Renaissance.',
    photoUrl: './data/landmark-photos/st-joseph-oratory.jpg',
  },
  {
    id: 'lm-mcgill',
    slug: 'mcgill',
    name: 'McGill University · Arts Building',
    nameFr: 'Université McGill · Pavillon des Arts',
    category: 'university',
    address: '853 Rue Sherbrooke O.',
    lat: 45.505189,
    lon: -73.577703,
    x: -757.0,
    z: -21.0,
    heightM: 36,
    floors: 5,
    halfW: 36,
    halfD: 22,
    neighborhoodEn: 'McGill · Sherbrooke O.',
    neighborhoodFr: 'McGill · Sherbrooke O.',
    descriptionEn: 'Founded in 1821: pale greystone neoclassical Arts Building with portico, copper cupola, and Lower Field.',
    descriptionFr: 'Fondée en 1821 : pavillon des Arts néoclassique en pierre grise avec portique et coupole en cuivre.',
    photoUrl: './data/landmark-photos/mcgill.jpg',
  },
  {
    id: 'lm-concordia-hall',
    slug: 'concordia-hall',
    name: 'Concordia University · Hall Building',
    nameFr: 'Université Concordia · Pavillon H',
    category: 'university',
    address: '1455 Boul. de Maisonneuve O.',
    lat: 45.497485,
    lon: -73.578475,
    x: -851.4,
    z: 854.1,
    heightM: 52,
    floors: 12,
    halfW: 34,
    halfD: 30,
    neighborhoodEn: 'Guy-Concordia · De Maisonneuve',
    neighborhoodFr: 'Guy-Concordia · De Maisonneuve',
    descriptionEn: 'Iconic white precast concrete waffle-grid tower rising above a recessed dark charcoal stone arcade.',
    descriptionFr: 'Célèbre pavillon en grille de béton blanc préfabriqué s’élevant au-dessus d’une arcade anthracite.',
    photoUrl: './data/landmark-photos/concordia-hall.jpg',
  },
  {
    id: 'lm-mbam',
    slug: 'mbam',
    name: 'Montreal Museum of Fine Arts (MBAM)',
    nameFr: 'Musée des beaux-arts de Montréal (MBAM)',
    category: 'landmark',
    address: '1379 Rue Sherbrooke O.',
    lat: 45.498813,
    lon: -73.580169,
    x: -949.4,
    z: 687.6,
    heightM: 26,
    floors: 3,
    halfW: 32,
    halfD: 22,
    neighborhoodEn: 'Golden Square Mile · Sherbrooke O.',
    neighborhoodFr: 'Mille carré doré · Sherbrooke O.',
    descriptionEn: '1912 Beaux-Arts Hornstein Pavilion clad in white Vermont marble with flat cornice parapet, 4 fluted Ionic columns, 3 arched walnut doors, and grand granite stairs.',
    descriptionFr: 'Pavillon Hornstein (1912) en marbre blanc du Vermont avec corniche plate, 4 colonnes ioniques cannelées, 3 portes cintrées en noyer et grand escalier en granit.',
    photoUrl: './data/landmark-photos/mbam.jpg',
    isNewHero: true,
  },
  {
    id: 'lm-place-des-arts',
    slug: 'place-des-arts',
    name: 'Place des Arts & Complexe Desjardins',
    nameFr: 'Place des Arts et Complexe Desjardins',
    category: 'plaza',
    address: 'Quartier des Spectacles',
    lat: 45.508405,
    lon: -73.566543,
    x: 155.4,
    z: -349.9,
    heightM: 22,
    halfW: 36,
    halfD: 26,
    neighborhoodEn: 'Quartier des Spectacles · Ste-Catherine',
    neighborhoodFr: 'Quartier des Spectacles · Ste-Catherine',
    descriptionEn: 'Montréal’s premier performing arts complex featuring a stepped granite esplanade, reflecting pool, and adjacent Complexe Desjardins.',
    descriptionFr: 'Haut lieu des arts de la scène à Montréal, doté d’une esplanade en granit et d’un bassin miroir.',
    photoUrl: './data/landmark-photos/place-des-arts.jpg',
  },
  {
    id: 'lm-jacques-cartier',
    slug: 'jacques-cartier',
    name: 'Jacques-Cartier Bridge',
    nameFr: 'Pont Jacques-Cartier',
    category: 'landmark',
    address: 'Pont Jacques-Cartier',
    lat: 45.520833,
    lon: -73.535,
    x: 2050.7,
    z: -1867.5,
    heightM: 104,
    halfW: 48,
    halfD: 120,
    neighborhoodEn: 'St. Lawrence River · Île Sainte-Hélène',
    neighborhoodFr: 'Fleuve Saint-Laurent · Île Sainte-Hélène',
    descriptionEn: 'Iconic 1930 cantilever steel truss bridge lit at night with programmable multi-color Moment Factory LEDs.',
    descriptionFr: 'Emblématique pont cantilever en acier de 1930 illuminé la nuit par des DEL multicolores.',
    photoUrl: './data/landmark-photos/jacques-cartier.jpg',
  },
  {
    id: 'lm-farine-five-roses',
    slug: 'farine-five-roses',
    name: 'Farine Five Roses Sign & Grain Silo',
    nameFr: 'Enseigne Farine Five Roses et silo',
    category: 'landmark',
    address: '990 Rue Mill',
    lat: 45.491967,
    lon: -73.550675,
    x: 1138.3,
    z: 1232.4,
    heightM: 75,
    halfW: 42,
    halfD: 24,
    neighborhoodEn: 'Peel Basin · Griffintown',
    neighborhoodFr: 'Bassin Peel · Griffintown',
    descriptionEn: 'Beloved 1948 ruby-red neon sign soaring atop massive cylindrical concrete grain silos overlooking Peel Basin.',
    descriptionFr: 'Légendaire enseigne au néon rouge de 1948 couronnant les silos à grains du bassin Peel.',
    photoUrl: './data/landmark-photos/farine-five-roses.jpg',
  },
  {
    id: 'lm-marche-atwater',
    slug: 'marche-atwater',
    name: 'Marché Atwater',
    nameFr: 'Marché Atwater',
    category: 'landmark',
    address: '138 Av. Atwater, Lachine Canal',
    lat: 45.479644,
    lon: -73.576781,
    x: -655.0,
    z: 2660.0,
    heightM: 32,
    halfW: 26,
    halfD: 34,
    neighborhoodEn: 'Little Burgundy · Lachine Canal',
    neighborhoodFr: 'Petite-Bourgogne · Canal de Lachine',
    descriptionEn: '1933 Art Deco public market hall in warm buff brick and copper trim with a central four-faced clock tower.',
    descriptionFr: 'Marché public Art déco de 1933 en brique chamois et cuivre surmonté d’une tour d’horloge à quatre cadrans.',
    photoUrl: './data/landmark-photos/marche-atwater.jpg',
  },
];

/**
 * Exact exclusion footprints (AABBs [minX, minZ, maxX, maxZ]) for the 6 new 3D hero landmarks.
 * Mirrors src/world/workers/chunkBuffers.ts and scripts/build_lod2_chunks.py.
 */
export const NEW_HERO_EXCLUSION_AABBS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1038.0, -450.0, 1124.0, -402.0], // Montréal City Hall (lm-city-hall)
  [1128.0, -437.0, 1186.0, -399.0], // Château Ramezay (lm-chateau-ramezay, +3m eave margin)
  [-218.0, 495.0, -124.0, 571.0],   // Sun Life Building (lm-sun-life)
  [-103.0, 804.0, 0.0, 872.0],      // Windsor Station (lm-windsor-station)
  [-160.0, 944.0, -28.0, 1048.0],   // Bell Centre (lm-bell-centre)
  [-989.0, 658.0, -909.0, 717.0],   // Montreal Museum of Fine Arts (lm-mbam, +3m eave margin)
];

/**
 * Distance-cull radius (meters) and slope foundation skirt (meters) for the 6 new hero landmarks.
 */
export const LANDMARK_30_CULL_RADIUS_M = 950;
export const LANDMARK_30_FOUNDATION_SKIRT_M = 2.5;

const IS_DOM_AVAILABLE =
  typeof document !== 'undefined' && typeof window !== 'undefined';

function detHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Merge multiple BufferGeometries into a single non-indexed geometry (pos + normal + uv).
 * Disposes every input geometry after copying so zero transient buffers leak.
 */
export function mergeLandmarkGeometries(
  parts: THREE.BufferGeometry[],
): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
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
    const u = g.attributes.uv as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    uv.set(u.array as Float32Array, offset * 2);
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
 * Assign world-scale box-projected UVs so stone/marble/slate/brick tile without stretching.
 */
export function assignLandmarkBoxUVs(
  geo: THREE.BufferGeometry,
  tileSizeM = 6.0,
): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / Math.max(0.1, tileSizeM);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = z * inv;
    } else if (ax >= az) {
      uv[i * 2] = z * inv;
      uv[i * 2 + 1] = y * inv;
    } else {
      uv[i * 2] = x * inv;
      uv[i * 2 + 1] = y * inv;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Build an exact oriented-rectangle BuildingCollider (4-corner XZ polygon + tight AABB).
 */
export function makeOrientedLandmarkCollider(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  rotY = 0,
): BuildingCollider {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const corners: Array<[number, number]> = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ];
  const flat: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [lx, lz] of corners) {
    const wx = cx + lx * c + lz * s;
    const wz = cz - lx * s + lz * c;
    flat.push(wx, wz);
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  }
  return { minX, maxX, minZ, maxZ, flat };
}

function addBox(
  arr: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  arr.push(g);
}

function addCyl(
  arr: THREE.BufferGeometry[],
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  arr.push(g);
}

function addClockDial(
  arr: THREE.BufferGeometry[],
  radius: number,
  depth: number,
  seg: number,
  x: number,
  y: number,
  z: number,
): void {
  const g = new THREE.CylinderGeometry(radius, radius, depth, seg);
  g.rotateX(Math.PI * 0.5);
  g.translate(x, y, z);
  arr.push(g);
}

function addGablePrism(
  arr: THREE.BufferGeometry[],
  widthX: number,
  heightY: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
  alongX = true,
): void {
  const shape = new THREE.Shape();
  const span = alongX ? depthZ : widthX;
  const extrudeLen = alongX ? widthX : depthZ;
  shape.moveTo(-span * 0.5, 0);
  shape.lineTo(span * 0.5, 0);
  shape.lineTo(0, heightY);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeLen,
    bevelEnabled: false,
  });
  if (alongX) {
    g.rotateY(Math.PI * 0.5);
    g.translate(x - extrudeLen * 0.5, yBase, z);
  } else {
    g.translate(x, yBase, z - extrudeLen * 0.5);
  }
  arr.push(g);
}

function createProceduralTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeat = false,
  isColor = true,
): THREE.CanvasTexture | null {
  if (!IS_DOM_AVAILABLE) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeMasonryTexture(
  baseHex: string,
  mortarHex: string,
  variation: number,
  rows: number,
  cols: number,
): THREE.CanvasTexture | null {
  return createProceduralTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = mortarHex;
      ctx.fillRect(0, 0, w, h);
      const r = parseInt(baseHex.slice(1, 3), 16);
      const g = parseInt(baseHex.slice(3, 5), 16);
      const b = parseInt(baseHex.slice(5, 7), 16);
      const ch = h / rows;
      const cw = w / cols;
      for (let row = 0; row < rows; row++) {
        const shift = (row % 2) * (cw * 0.5);
        for (let col = -1; col <= cols; col++) {
          const d = (detHash(row * 19.3 + col * 7.7) - 0.5) * variation;
          const dw = (detHash(row * 5.1 + col * 13.7 + 2.3) - 0.5) * (variation * 0.35);
          const rr = Math.max(0, Math.min(255, Math.round(r + d + dw)));
          const gg = Math.max(0, Math.min(255, Math.round(g + d * 0.96)));
          const bb = Math.max(0, Math.min(255, Math.round(b + d * 0.9 - dw)));
          ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
          ctx.fillRect(col * cw + shift + 1, row * ch + 1, cw - 2, ch - 2);
        }
      }
    },
    true, // RepeatWrapping: essential for box-projected UVs across large walls!
    true,
  );
}

/**
 * Crisp mullioned architectural window pane texture (dark reflective glass + mullions + subtle variation).
 * Used as both `map` and `emissiveMap` so daytime windows look crisp & dark while night windows glow warmly.
 */
function makeWindowPaneTexture(
  frameHex: string,
  panesX = 2,
  panesY = 3,
): THREE.CanvasTexture | null {
  return createProceduralTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = frameHex;
      ctx.fillRect(0, 0, w, h);
      const pad = 8;
      const innerW = w - pad * 2;
      const innerH = h - pad * 2;
      const pw = innerW / panesX;
      const ph = innerH / panesY;
      for (let py = 0; py < panesY; py++) {
        for (let px = 0; px < panesX; px++) {
          const shade = 26 + Math.round(detHash(px * 11.3 + py * 7.1) * 28);
          ctx.fillStyle = `rgb(${shade},${shade + 10},${shade + 22})`;
          ctx.fillRect(pad + px * pw + 2, pad + py * ph + 2, pw - 4, ph - 4);
          // Subtle glass diagonal reflection highlight
          ctx.fillStyle = 'rgba(180,205,230,0.16)';
          ctx.fillRect(pad + px * pw + 4, pad + py * ph + 4, (pw - 8) * 0.45, ph - 8);
        }
      }
    },
    true,
    true,
  );
}

function makeBellCentreMarqueeTexture(): THREE.CanvasTexture | null {
  return createProceduralTexture(
    512,
    256,
    (ctx, w, h) => {
      // Precast stone backdrop matching bell-centre.jpg pylon
      ctx.fillStyle = '#cfccc4';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(90,88,82,0.35)';
      ctx.lineWidth = 2;
      for (let y = 32; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      // Subtle glow frame
      ctx.strokeStyle = '#d4202f';
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      // Iconic Centre Bell yellow swoosh
      ctx.strokeStyle = '#f5c018';
      ctx.lineWidth = 16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(64, 152);
      ctx.quadraticCurveTo(385, 160, 428, 108);
      ctx.stroke();
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(286, 84);
      ctx.quadraticCurveTo(445, 78, 434, 126);
      ctx.stroke();
      // Bold italic blue lettering
      ctx.fillStyle = '#0c479d';
      ctx.font = 'italic bold 66px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Centre', 196, 86);
      ctx.font = 'italic bold 78px sans-serif';
      ctx.fillText('Bell', 214, 146);
      // Canadiens CH emblem bar below
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(256, 206, 54, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#c8102e';
      ctx.stroke();
      ctx.fillStyle = '#0c479d';
      ctx.font = '900 32px sans-serif';
      ctx.fillText('CH', 256, 217);
    },
    false,
    true,
  );
}

function makeMbamFriezeTexture(): THREE.CanvasTexture | null {
  return createProceduralTexture(
    1024,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#ebe7de';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2d3138';
      ctx.fillRect(0, 0, w, 6);
      ctx.fillRect(0, h - 6, w, 6);
      ctx.font = 'bold 31px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MUSÉE DES BEAUX-ARTS DE MONTRÉAL', 286, h * 0.5);
      ctx.font = '900 54px sans-serif';
      ctx.fillText('M', 562, h * 0.52);
      ctx.font = 'bold 29px serif';
      ctx.fillText('THE MONTREAL MUSEUM OF FINE ARTS', 792, h * 0.5);
    },
    false,
    true,
  );
}

interface LandmarkInstanceRecord {
  id: string;
  x: number;
  z: number;
  root: THREE.Group;
}

/**
 * Museum-grade, merged-geometry, low-draw-call (<= 4 draw calls each) builder for the
 * 6 new iconic Montréal hero landmarks:
 *   - Montréal City Hall (`lm-city-hall`)
 *   - Château Ramezay (`lm-chateau-ramezay`)
 *   - Sun Life Building (`lm-sun-life`)
 *   - Windsor Station (`lm-windsor-station`)
 *   - Bell Centre (`lm-bell-centre`)
 *   - Montreal Museum of Fine Arts (`lm-mbam`)
 */
export class MontrealLandmarks30 {
  readonly group = new THREE.Group();
  private readonly items: LandmarkInstanceRecord[] = [];
  private readonly colliders: BuildingCollider[] = [];
  private readonly glowMats: Array<{ mat: THREE.MeshStandardMaterial; base: number; boost: number }> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly sampleTerrainY: (x: number, z: number) => number;
  private readonly textures: Record<string, THREE.CanvasTexture | null> = {};

  constructor(sampleTerrainY: (x: number, z: number) => number) {
    this.sampleTerrainY = sampleTerrainY;
    this.group.name = 'montreal-landmarks-30';

    this.textures.limestone = makeMasonryTexture('#c9c2b5', '#9e9688', 24, 12, 6);
    this.textures.fieldstone = makeMasonryTexture('#8d867a', '#5f594f', 32, 12, 6);
    this.textures.greystone = makeMasonryTexture('#7f7a72', '#524e48', 26, 12, 6);
    this.textures.granite = makeMasonryTexture('#cfc9be', '#aca598', 18, 14, 7);
    this.textures.marble = makeMasonryTexture('#e4dfd5', '#c8c2b6', 12, 10, 5);
    this.textures.slate = makeMasonryTexture('#424a56', '#2a3038', 18, 16, 10);
    this.textures.brick = makeMasonryTexture('#9c4d37', '#673629', 26, 16, 8);
    this.textures.windowLight = makeWindowPaneTexture('#e2ded4', 2, 3);
    this.textures.windowDark = makeWindowPaneTexture('#3d3831', 2, 3);
    this.textures.bellMarquee = makeBellCentreMarqueeTexture();
    this.textures.mbamFrieze = makeMbamFriezeTexture();
    for (const tex of Object.values(this.textures)) {
      if (tex) this.disposables.push(tex);
    }

    this.buildCityHall();
    this.buildChateauRamezay();
    this.buildSunLife();
    this.buildWindsorStation();
    this.buildBellCentre();
    this.buildMbam();
  }

  private trackGlowMat(
    mat: THREE.MeshStandardMaterial,
    base: number,
    boost: number,
  ): THREE.MeshStandardMaterial {
    this.glowMats.push({ mat, base, boost });
    this.disposables.push(mat);
    return mat;
  }

  private registerLandmark(
    id: string,
    x: number,
    z: number,
    root: THREE.Group,
    halfW: number,
    halfD: number,
    rotY = 0,
  ): void {
    root.name = `hero30-${id}`;
    const gy = this.sampleTerrainY(x, z);
    root.position.set(x, gy, z);
    root.rotation.y = rotY;
    this.group.add(root);
    this.items.push({ id, x, z, root });
    this.colliders.push(makeOrientedLandmarkCollider(x, z, halfW, halfD, rotY));
  }

  private addMergedMesh(
    root: THREE.Group,
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
    tileM = 6.0,
    castShadow = true,
  ): THREE.Mesh {
    const geo = assignLandmarkBoxUVs(mergeLandmarkGeometries(parts), tileM);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  /**
   * 1. Montréal City Hall / Hôtel de Ville (`lm-city-hall`, 4 draw calls)
   * Reference: Second Empire dressed Montreal limestone, dark bronze/copper mansard roofs
   * with arched pedimented dormers, projecting corner pavilions, ceremonial balcony portico,
   * central octagonal bronze clock campanile with spire.
   */
  private buildCityHall(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const stone: THREE.BufferGeometry[] = [];
    const roof: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const trim: THREE.BufferGeometry[] = [];

    // Rusticated ground base + main 5-storey body
    addBox(stone, 74, 5.5 + sk, 34, 0, (5.5 - sk) * 0.5, 0);
    addBox(stone, 72, 14.5, 32, 0, 12.75, 0);
    // Projecting corner end pavilions + central ceremonial pavilion
    for (const sx of [-28, 28]) {
      addBox(stone, 18, 21.5 + sk, 35.5, sx, (21.5 - sk) * 0.5, 0);
      // Corner pavilion mansard roof
      addCyl(roof, 8.8, 12.8, 6.2, 4, sx, 24.6, 0, Math.PI * 0.25);
      // Cresting rail
      addBox(trim, 12.6, 0.7, 0.35, sx, 27.9, 6.0);
      addBox(trim, 12.6, 0.7, 0.35, sx, 27.9, -6.0);
      // Corner dormer pediments
      for (const sz of [-15.8, 15.8]) {
        addBox(stone, 2.8, 3.6, 1.8, sx - 3.6, 23.0, sz);
        addBox(stone, 2.8, 3.6, 1.8, sx + 3.6, 23.0, sz);
        addBox(glow, 1.6, 2.3, 0.4, sx - 3.6, 22.9, sz + (sz > 0 ? 0.85 : -0.85));
        addBox(glow, 1.6, 2.3, 0.4, sx + 3.6, 22.9, sz + (sz > 0 ? 0.85 : -0.85));
      }
    }
    // Central projecting pavilion + portico columns & ceremonial balcony
    addBox(stone, 18, 22.5 + sk, 36.5, 0, (22.5 - sk) * 0.5, 0);
    addBox(stone, 14, 1.4, 5.2, 0, 5.8, 19.6);
    for (const cx of [-5.2, -1.8, 1.8, 5.2]) {
      addCyl(trim, 0.58, 0.68, 7.6, 10, cx, 10.2, 20.6);
    }
    addBox(stone, 14.5, 1.6, 5.2, 0, 14.5, 19.6);
    // Cornice band wrapping whole facade
    addBox(trim, 76, 1.1, 36.2, 0, 20.2, 0);
    // Main wing mansard roofs + dormers
    addBox(roof, 40, 4.8, 28, 0, 22.8, 0);
    addCyl(roof, 8.8, 12.6, 6.4, 4, 0, 25.4, 0, Math.PI * 0.25);
    for (const dx of [-17, -12, 12, 17]) {
      for (const sz of [-14.2, 14.2]) {
        addBox(stone, 2.2, 2.8, 1.6, dx, 22.2, sz);
        addBox(glow, 1.2, 1.9, 0.3, dx, 22.2, sz + (sz > 0 ? 0.78 : -0.78));
      }
    }
    // Iconic central brown-bronze clock campanile & spire (total height ~39 m)
    addBox(roof, 7.6, 6.2, 7.6, 0, 27.6, 0);
    addCyl(roof, 2.8, 3.3, 6.8, 8, 0, 32.5, 0);
    addCyl(roof, 0.9, 2.9, 3.2, 8, 0, 36.6, 0);
    addCyl(trim, 0.14, 0.36, 4.2, 6, 0, 39.2, 0);
    // Glowing clock dials (south & north, vertical face)
    addClockDial(glow, 1.45, 0.3, 16, 0, 28.4, 3.85);
    addClockDial(glow, 1.45, 0.3, 16, 0, 28.4, -3.85);
    // Rows of warm arched facade windows (south + north)
    for (const sz of [16.2, -16.2]) {
      const zOff = sz > 0 ? 0.15 : -0.15;
      for (const floorY of [3.2, 8.6, 13.6, 17.8]) {
        for (const wx of [-31, -25, -18, -13, -7, 0, 7, 13, 18, 25, 31]) {
          const isProj = Math.abs(wx) >= 24 || Math.abs(wx) <= 7;
          const wz = sz + (isProj ? (sz > 0 ? 1.8 : -1.8) : 0) + zOff;
          addBox(glow, 1.65, floorY === 8.6 ? 3.2 : 2.6, 0.32, wx, floorY, wz);
        }
      }
    }
    // Side wing windows
    for (const sx of [-37.1, 37.1]) {
      for (const floorY of [8.6, 13.6, 17.8]) {
        for (const wz of [-10, -4, 4, 10]) {
          addBox(glow, 0.32, 2.6, 1.65, sx, floorY, wz);
        }
      }
    }

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xd0c9bc,
      ...(this.textures.limestone ? { map: this.textures.limestone } : {}),
      roughness: 0.8,
      metalness: 0.04,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x5c473e, // aged brown-bronze/copper Second Empire mansard & campanile
      ...(this.textures.slate ? { map: this.textures.slate } : {}),
      roughness: 0.56,
      metalness: 0.32,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xc8c1b3,
      roughness: 0.72,
      metalness: 0.1,
    });
    const glowMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0x62707e,
        ...(this.textures.windowLight ? { map: this.textures.windowLight, emissiveMap: this.textures.windowLight } : {}),
        emissive: 0xffc66e,
        emissiveIntensity: 0.04,
        roughness: 0.22,
        metalness: 0.42,
      }),
      0.04,
      1.65,
    );
    this.disposables.push(stoneMat, roofMat, trimMat);

    this.addMergedMesh(root, stone, stoneMat, 7.0);
    this.addMergedMesh(root, roof, roofMat, 6.0);
    this.addMergedMesh(root, trim, trimMat, 5.0);
    this.addMergedMesh(root, glow, glowMat, 4.0, false);
    this.registerLandmark('lm-city-hall', 1081.2, -426.5, root, 38, 18);
  }

  /**
   * 2. Château Ramezay (`lm-chateau-ramezay`, 4 draw calls)
   * Reference (`chateau-ramezay.jpg`): 1705 rough-coursed Montreal fieldstone,
   * steep light-grey gabled roof with 5 white dormers per side, stone end chimneys,
   * rounded corner stone turret, and unmistakable CRIMSON-RED wooden shutters!
   */
  private buildChateauRamezay(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const stone: THREE.BufferGeometry[] = [];
    const roof: THREE.BufferGeometry[] = [];
    const shutters: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];

    // Main fieldstone manor body + low garden perimeter wall + front stoop
    addBox(stone, 42, 5.6 + sk, 16, 0, (5.6 - sk) * 0.5, 0);
    addBox(stone, 40, 1.1, 0.7, 0, 0.55, 11.4); // low garden wall
    addBox(stone, 5.5, 0.9, 3.0, 0, 0.45, 9.2); // entrance stoop
    // Rounded 1895 corner stone turret (east-south corner)
    addCyl(stone, 3.1, 3.3, 9.8 + sk, 14, -19.2, (9.8 - sk) * 0.5, 6.4);
    addCyl(roof, 0.2, 3.55, 4.5, 14, -19.2, 12.05, 6.4);
    // Steeply pitched weathered grey gabled roof
    addGablePrism(roof, 43.2, 5.8, 17.6, 0, 5.6, 0, true);
    // 3 tall fieldstone chimneys piercing the ridge
    for (const cx of [-16.5, -2.0, 16.0]) {
      addBox(stone, 1.8, 4.2, 1.5, cx, 11.5, 0);
    }
    // 5 dormers per long face + glowing attic windows
    for (const sz of [5.4, -5.4]) {
      const zOut = sz > 0 ? 0.9 : -0.9;
      for (const dx of [-13.5, -6.75, 0, 6.75, 13.5]) {
        addBox(roof, 1.9, 2.3, 1.8, dx, 7.6, sz);
        addBox(glow, 1.1, 1.5, 0.25, dx, 7.5, sz + zOut);
      }
    }
    // Signature crimson-red wooden shutters & central colonial door
    for (const sz of [8.08, -8.08]) {
      const dir = sz > 0 ? 1 : -1;
      for (const wx of [-14.0, -9.8, -5.6, 5.6, 9.8, 14.0]) {
        addBox(glow, 1.6, 2.7, 0.24, wx, 2.7, sz);
        addBox(shutters, 0.72, 2.75, 0.16, wx - 1.2, 2.7, sz + dir * 0.08);
        addBox(shutters, 0.72, 2.75, 0.16, wx + 1.2, 2.7, sz + dir * 0.08);
      }
      // Central entrance door + transom window
      addBox(shutters, 1.8, 3.0, 0.24, 0, 2.2, sz + dir * 0.05);
      addBox(glow, 1.5, 0.75, 0.28, 0, 4.05, sz + dir * 0.05);
    }
    // Warm stoop lanterns
    addBox(glow, 0.4, 0.65, 0.4, -2.4, 2.8, 8.6);
    addBox(glow, 0.4, 0.65, 0.4, 2.4, 2.8, 8.6);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xdcd6cb,
      ...(this.textures.fieldstone ? { map: this.textures.fieldstone } : {}),
      roughness: 0.9,
      metalness: 0.02,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x8f949a, // weathered grey gabled roof per chateau-ramezay.jpg
      ...(this.textures.slate ? { map: this.textures.slate } : {}),
      roughness: 0.72,
      metalness: 0.16,
    });
    const shutterMat = new THREE.MeshStandardMaterial({
      color: 0x9e2420, // unmistakable crimson-red wooden shutters
      roughness: 0.68,
      metalness: 0.04,
    });
    const glowMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0xaab4be,
        ...(this.textures.windowLight ? { map: this.textures.windowLight, emissiveMap: this.textures.windowLight } : {}),
        emissive: 0xffc160,
        emissiveIntensity: 0.05,
        roughness: 0.24,
        metalness: 0.28,
      }),
      0.05,
      1.55,
    );
    this.disposables.push(stoneMat, roofMat, shutterMat);

    this.addMergedMesh(root, stone, stoneMat, 5.0);
    this.addMergedMesh(root, roof, roofMat, 5.5);
    this.addMergedMesh(root, shutters, shutterMat, 4.0);
    this.addMergedMesh(root, glow, glowMat, 3.0, false);
    this.registerLandmark('lm-chateau-ramezay', 1157.1, -418.3, root, 22, 11);
  }

  /**
   * 3. Sun Life Building / Édifice Sun Life (`lm-sun-life`, 3 draw calls)
   * Reference (`sun-life.jpg`): monumental 1931 Beaux-Arts pale Stanstead granite fortress,
   * 3-tier symmetrical setbacks, giant-order Corinthian colonnade across upper shaft,
   * stepped flat attic tiers with balustrades & 3 rooftop flagpoles.
   */
  private buildSunLife(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const granite: THREE.BufferGeometry[] = [];
    const bronze: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];

    // Tier 1: Wide podium base (82 x 64 m)
    addBox(granite, 82, 34 + sk, 64, 0, (34 - sk) * 0.5, 0);
    // Flanking setback shoulder wings
    addBox(granite, 72, 22, 46, 0, 45, 0);
    // Tier 2: Soaring central Beaux-Arts shaft (50 x 44 m, y = 34 -> 96)
    addBox(granite, 50, 62, 44, 0, 65, 0);
    // Giant-order Corinthian colonnade wrapping upper shaft (y = 74 -> 94)
    for (const sz of [22.4, -22.4]) {
      for (let i = -4; i <= 4; i++) {
        addCyl(granite, 0.92, 1.08, 19.5, 10, i * 5.2, 83.8, sz);
      }
    }
    for (const sx of [-25.4, 25.4]) {
      for (let i = -3; i <= 3; i++) {
        addCyl(granite, 0.92, 1.08, 19.5, 10, sx, 83.8, i * 5.4);
      }
    }
    // Tier 3: Stepped neoclassical attic crowns & cornices
    addBox(granite, 46, 10, 40, 0, 101, 0);
    addBox(granite, 38, 9, 32, 0, 110.5, 0);
    addBox(granite, 28, 7, 22, 0, 118.5, 0);
    // Projecting classical cornices & balustrade bands (bronze/dark granite accent)
    addBox(bronze, 84, 1.8, 66, 0, 34.4, 0);
    addBox(bronze, 52.6, 2.0, 46.6, 0, 95.8, 0);
    addBox(bronze, 48.2, 1.4, 42.2, 0, 106.2, 0);
    addBox(bronze, 40.2, 1.2, 34.2, 0, 115.2, 0);
    // 3 rooftop flagpoles
    for (const fx of [-8, 0, 8]) {
      addCyl(bronze, 0.14, 0.22, 9.0, 6, fx, 126.5, 0);
    }
    // Warm recessed window ribbons & grand lobby glow
    for (const sz of [32.15, -32.15]) {
      for (let i = -5; i <= 5; i++) {
        addBox(glow, 4.0, 5.2, 0.3, i * 6.8, 4.2, sz); // grand arched lobby
        addBox(glow, 3.6, 22.0, 0.25, i * 6.8, 20.5, sz);
      }
    }
    for (const sz of [22.12, -22.12]) {
      for (const fy of [44, 54, 64, 74, 84]) {
        for (let i = -4; i <= 4; i++) {
          addBox(glow, 3.0, 6.2, 0.25, i * 5.0, fy, sz);
        }
      }
      // Upper attic porthole glow windows
      for (let i = -3; i <= 3; i++) {
        addBox(glow, 2.0, 2.4, 0.25, i * 5.2, 101, sz > 0 ? 20.12 : -20.12);
      }
    }
    for (const sx of [-25.12, 25.12]) {
      for (const fy of [44, 54, 64, 74, 84]) {
        for (let i = -3; i <= 3; i++) {
          addBox(glow, 0.25, 6.2, 3.0, sx, fy, i * 5.4);
        }
      }
    }

    const graniteMat = new THREE.MeshStandardMaterial({
      color: 0xd4cfc4,
      ...(this.textures.granite ? { map: this.textures.granite } : {}),
      roughness: 0.76,
      metalness: 0.05,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0x524c42,
      roughness: 0.48,
      metalness: 0.42,
    });
    const glowMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0x45505e,
        ...(this.textures.windowDark ? { map: this.textures.windowDark, emissiveMap: this.textures.windowDark } : {}),
        emissive: 0xffcb80,
        emissiveIntensity: 0.04,
        roughness: 0.2,
        metalness: 0.45,
      }),
      0.04,
      1.55,
    );
    this.disposables.push(graniteMat, bronzeMat);

    this.addMergedMesh(root, granite, graniteMat, 8.0);
    this.addMergedMesh(root, bronze, bronzeMat, 6.0);
    this.addMergedMesh(root, glow, glowMat, 6.0, false);
    this.registerLandmark('lm-sun-life', -171.4, 533.2, root, 42, 34);
  }

  /**
   * 4. Windsor Station / Gare Windsor (`lm-windsor-station`, 4 draw calls)
   * Reference (`windsor-station.jpg`): 1889 Richardsonian Romanesque rusticated greystone,
   * massive round corner turrets with conical oxidized copper roofs, triangular stone gables,
   * arched train-shed portico, tall square central clock tower with triple belfry & glowing dial.
   */
  private buildWindsorStation(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const stone: THREE.BufferGeometry[] = [];
    const copperRoof: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const dial: THREE.BufferGeometry[] = [];

    // Main massive Romanesque greystone terminus (90 x 52 m)
    addBox(stone, 90, 23 + sk, 52, 0, (23 - sk) * 0.5, 0);
    // Steep dark-slate/copper pitched roof
    addGablePrism(copperRoof, 88, 9.5, 50, 0, 23, 0, true);
    // 4 massive round corner stone turrets with conical oxidized copper roofs
    for (const sx of [-44, 44]) {
      for (const sz of [-25, 25]) {
        addCyl(stone, 5.2, 5.5, 28 + sk, 16, sx, (28 - sk) * 0.5, sz);
        addCyl(copperRoof, 0.3, 6.0, 10.5, 16, sx, 33.25, sz);
      }
    }
    // Tall square central Richardsonian clock/bell tower (total height 52 m)
    addBox(stone, 13.5, 28, 13.5, 0, 34, 18.5);
    addBox(stone, 15.0, 2.2, 15.0, 0, 47.4, 18.5); // corbeled cornice
    addCyl(copperRoof, 0.4, 9.4, 4.8, 4, 0, 50.8, 18.5, Math.PI * 0.25);
    // Triangular Romanesque wall gables along long facade
    for (const gx of [-26, -13, 13, 26]) {
      addGablePrism(stone, 9.0, 6.5, 2.2, gx, 23, 26.2, false);
      addGablePrism(stone, 9.0, 6.5, 2.2, gx, 23, -26.2, false);
    }
    // Grand Romanesque arched train-shed portico openings & mullioned windows
    for (const sz of [26.15, -26.15]) {
      for (const fy of [5.5, 12.8, 19.2]) {
        for (let i = -5; i <= 5; i++) {
          if (i === 0 && sz > 0 && fy === 5.5) {
            addBox(glow, 8.2, 7.6, 0.4, 0, 4.4, sz); // grand entrance arch
          } else {
            addBox(glow, 4.2, fy === 19.2 ? 3.2 : 4.2, 0.32, i * 7.2, fy, sz);
          }
        }
      }
    }
    // Triple arched belfry openings on clock tower
    for (const bx of [-3.4, 0, 3.4]) {
      addBox(glow, 1.8, 4.6, 0.35, bx, 40.5, 25.35);
      addBox(glow, 1.8, 4.6, 0.35, bx, 40.5, 11.65);
    }
    // Illuminated round clock oculus dials (vertical face)
    addClockDial(dial, 2.1, 0.35, 18, 0, 32.8, 25.4);
    addClockDial(dial, 2.1, 0.35, 18, 0, 32.8, 11.6);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(this.textures.greystone ? { map: this.textures.greystone } : {}),
      roughness: 0.86,
      metalness: 0.04,
    });
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0x4f7c72, // oxidized verdigris copper turret cones & flashing
      ...(this.textures.slate ? { map: this.textures.slate } : {}),
      roughness: 0.54,
      metalness: 0.38,
    });
    const glowMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0x474f59,
        ...(this.textures.windowDark ? { map: this.textures.windowDark, emissiveMap: this.textures.windowDark } : {}),
        emissive: 0xffc670,
        emissiveIntensity: 0.05,
        roughness: 0.24,
        metalness: 0.35,
      }),
      0.05,
      1.65,
    );
    const dialMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4ead2,
        emissive: 0xffe4a0,
        emissiveIntensity: 0.38,
        roughness: 0.3,
        metalness: 0.1,
      }),
      0.38,
      1.85,
    );
    this.disposables.push(stoneMat, copperMat);

    this.addMergedMesh(root, stone, stoneMat, 6.5);
    this.addMergedMesh(root, copperRoof, copperMat, 6.0);
    this.addMergedMesh(root, glow, glowMat, 5.0, false);
    this.addMergedMesh(root, dial, dialMat, 4.0, false);
    this.registerLandmark('lm-windsor-station', -51.6, 837.8, root, 46, 28);
  }

  /**
   * 5. Bell Centre / Centre Bell (`lm-bell-centre`, 4 draw calls)
   * Reference (`bell-centre.jpg`): terracotta-brick heritage podium panels with precast concrete
   * bands, dark charcoal horizontal louver penthouse, sweeping blue-tinted glazed corner rotunda,
   * and iconic backlit yellow/blue `Centre Bell` + red/white/blue CH Canadiens marquee!
   */
  private buildBellCentre(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const brickPodium: THREE.BufferGeometry[] = [];
    const steelRoof: THREE.BufferGeometry[] = [];
    const glassRotunda: THREE.BufferGeometry[] = [];

    // Terracotta brick podium + pale concrete top band
    addBox(brickPodium, 118, 22 + sk, 90, 0, (22 - sk) * 0.5, 0);
    // Tall central sign pylon matching bell-centre.jpg
    addBox(brickPodium, 22, 16, 10, 0, 29.5, -42.5);
    addBox(brickPodium, 22, 16, 10, 0, 29.5, 42.5);
    // Dark charcoal horizontal louver penthouse & gently arched steel arena roof
    addBox(steelRoof, 112, 11.5, 84, 0, 27.75, 0);
    addBox(steelRoof, 106, 4.2, 68, 0, 35.6, 0);
    addBox(steelRoof, 96, 3.0, 44, 0, 39.2, 0);
    // Rooftop HVAC clusters
    for (const hx of [-28, 0, 28]) {
      addBox(steelRoof, 9, 2.4, 8, hx, 41.4, -12);
    }
    // Sweeping glazed blue-tinted corner rotunda overlooking Av. des Canadiens-de-Montréal
    addCyl(glassRotunda, 15.5, 16.0, 24 + sk, 20, -49, (24 - sk) * 0.5, -36);
    addCyl(steelRoof, 16.4, 16.4, 1.8, 20, -49, 24.4, -36);
    // Narrow vertical glass slots dividing terracotta brick facade panels
    for (const sz of [45.2, -45.2]) {
      for (const gx of [-42, -26, -10, 10, 26, 42]) {
        addBox(glassRotunda, 1.2, 18.5, 0.35, gx, 11.2, sz);
      }
    }
    for (const sx of [-59.2, 59.2]) {
      for (const gz of [-26, -10, 10, 26]) {
        addBox(glassRotunda, 0.35, 18.5, 1.2, sx, 11.2, gz);
      }
    }

    const brickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(this.textures.brick ? { map: this.textures.brick } : {}),
      roughness: 0.84,
      metalness: 0.04,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x3b424c, // dark charcoal horizontal louver penthouse & steel arena bowl
      roughness: 0.48,
      metalness: 0.55,
    });
    const glassMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0x456b8e,
        emissive: 0x8cc6ff,
        emissiveIntensity: 0.22,
        roughness: 0.14,
        metalness: 0.72,
      }),
      0.22,
      1.65,
    );
    const marqueeMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        ...(this.textures.bellMarquee ? { map: this.textures.bellMarquee, emissiveMap: this.textures.bellMarquee } : {}),
        emissive: 0xffffff,
        emissiveIntensity: 0.55,
        roughness: 0.32,
        metalness: 0.1,
      }),
      0.55,
      2.1, // HDR bloom at night/rain!
    );
    this.disposables.push(brickMat, steelMat);

    this.addMergedMesh(root, brickPodium, brickMat, 7.5);
    this.addMergedMesh(root, steelRoof, steelMat, 8.0);
    this.addMergedMesh(root, glassRotunda, glassMat, 5.0, false);

    // 1 merged marquee plane mesh (north + south faces of pylon)
    const signParts: THREE.BufferGeometry[] = [];
    const northSign = new THREE.PlaneGeometry(20, 10.5);
    northSign.rotateY(Math.PI);
    northSign.translate(0, 30.2, -47.7);
    signParts.push(northSign);
    const southSign = new THREE.PlaneGeometry(20, 10.5);
    southSign.translate(0, 30.2, 47.7);
    signParts.push(southSign);
    const signMesh = new THREE.Mesh(mergeLandmarkGeometries(signParts), marqueeMat);
    root.add(signMesh);

    this.registerLandmark('lm-bell-centre', -93.8, 996.2, root, 62, 48);
  }

  /**
   * 6. Montreal Museum of Fine Arts — Hornstein Pavilion (`lm-mbam`, 4 draw calls)
   * Reference (`mbam.jpg`): 1912 Beaux-Arts white Vermont marble facade, FLAT cornice parapet
   * (NO triangular pediment!), oxidized green copper parapet flashing, 4 fluted Ionic columns,
   * 3 arched walnut entrance doors, grand grey granite stair, inscribed bilingual frieze,
   * and 3 rooftop flagpoles.
   */
  private buildMbam(): void {
    const root = new THREE.Group();
    const sk = LANDMARK_30_FOUNDATION_SKIRT_M;
    const marble: THREE.BufferGeometry[] = [];
    const bronzeTrim: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];

    // White Vermont marble main pavilion volume
    addBox(marble, 60, 19.5 + sk, 38, 0, (19.5 - sk) * 0.5, 0);
    // Flat classical entablature cornice & parapet (NO pediment per mbam.jpg!)
    addBox(marble, 62.4, 2.2, 40.4, 0, 20.4, 0);
    addBox(marble, 61.6, 2.6, 39.6, 0, 22.8, 0);
    // Oxidized green copper flashing capping the parapet
    addBox(bronzeTrim, 62.0, 0.55, 40.0, 0, 24.3, 0);
    // Recessed central portico with 4 fluted Ionic columns (bases + shafts + volute capitals)
    for (const cx of [-10.8, -3.6, 3.6, 10.8]) {
      addBox(marble, 2.1, 0.9, 2.1, cx, 3.0, 20.8);
      addCyl(marble, 0.72, 0.84, 13.8, 12, cx, 10.35, 20.8);
      addBox(marble, 2.1, 1.0, 1.9, cx, 17.7, 20.8);
    }
    // Grand stepped grey granite approach staircase (south Sherbrooke side, in light stone mesh)
    for (let s = 0; s < 6; s++) {
      const h = (s + 1) * 0.45;
      addBox(marble, 30, h + sk * 0.4, 1.6, 0, (h - sk * 0.4) * 0.5, 28.5 - s * 1.45);
    }
    // 3 arched dark-walnut entrance double doors inside portico
    for (const dx of [-7.2, 0, 7.2]) {
      addBox(bronzeTrim, 3.2, 5.4, 0.5, dx, 5.6, 19.1);
    }
    // Flanking tall bronze-framed gallery windows + classical bas-relief panels above
    for (const wx of [-22.5, 22.5]) {
      addBox(marble, 7.2, 2.6, 0.8, wx, 15.8, 19.25); // relief panel frame
      addBox(glow, 3.6, 6.8, 0.35, wx, 8.6, 19.15);
      addBox(glow, 3.6, 6.8, 0.35, wx, 8.6, -19.15);
    }
    // Rear & side gallery glow windows
    for (const sx of [-30.15, 30.15]) {
      for (const wz of [-10, 0, 10]) {
        addBox(glow, 0.35, 6.2, 3.4, sx, 9.2, wz);
      }
    }
    // 3 rooftop flagpoles (Canada, Québec, Montréal)
    for (const fx of [-8.0, 0, 8.0]) {
      addCyl(bronzeTrim, 0.1, 0.16, 7.5, 6, fx, 28.0, 14.0);
    }

    const marbleMat = new THREE.MeshStandardMaterial({
      color: 0xe6e1d7,
      ...(this.textures.marble ? { map: this.textures.marble } : {}),
      roughness: 0.64,
      metalness: 0.04,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c52, // oxidized copper flashing, walnut/bronze doors & flagpoles
      roughness: 0.54,
      metalness: 0.35,
    });
    const glowMat = this.trackGlowMat(
      new THREE.MeshStandardMaterial({
        color: 0x454a52,
        ...(this.textures.windowDark ? { map: this.textures.windowDark, emissiveMap: this.textures.windowDark } : {}),
        emissive: 0xffcf88,
        emissiveIntensity: 0.05,
        roughness: 0.24,
        metalness: 0.32,
      }),
      0.05,
      1.65,
    );
    const friezeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(this.textures.mbamFrieze ? { map: this.textures.mbamFrieze } : {}),
      roughness: 0.64,
      metalness: 0.02,
    });
    this.disposables.push(marbleMat, trimMat, friezeMat);

    this.addMergedMesh(root, marble, marbleMat, 6.0);
    this.addMergedMesh(root, bronzeTrim, trimMat, 5.0);
    this.addMergedMesh(root, glow, glowMat, 4.0, false);

    // Inscribed bilingual frieze plane across front entablature
    const friezePlane = new THREE.PlaneGeometry(34, 3.1);
    friezePlane.translate(0, 22.8, 20.0);
    const friezeMesh = new THREE.Mesh(friezePlane, friezeMat);
    root.add(friezeMesh);

    this.registerLandmark('lm-mbam', -949.4, 687.6, root, 32, 22);
  }

  /**
   * Solid XZ footprint colliders for all 6 new hero landmarks so the rider never clips inside.
   */
  getColliders(): readonly BuildingCollider[] {
    return this.colliders;
  }

  update(_timeSec: number, twilight: number): void {
    const t = Math.max(0, Math.min(1, twilight));
    for (let i = 0; i < this.glowMats.length; i++) {
      const g = this.glowMats[i];
      g.mat.emissiveIntensity = g.base + t * g.boost;
    }
  }

  updateVisibility(camX: number, camZ: number): void {
    const maxSq = LANDMARK_30_CULL_RADIUS_M * LANDMARK_30_CULL_RADIUS_M;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const dx = camX - item.x;
      const dz = camZ - item.z;
      item.root.visible = dx * dx + dz * dz <= maxSq;
    }
  }

  dispose(): void {
    for (const item of this.items) {
      item.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const m = mesh.material;
          if (Array.isArray(m)) {
            m.forEach((mm) => mm.dispose());
          } else if (m) {
            m.dispose();
          }
        }
      });
    }
    this.group.clear();
    for (const d of this.disposables) d.dispose();
    this.items.length = 0;
    this.colliders.length = 0;
    this.glowMats.length = 0;
  }
}
