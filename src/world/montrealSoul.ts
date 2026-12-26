import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';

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

const SCOLD_BELL_LINES: [string, string][] = [
  ['Hé! Doucement le BIXI, là!', 'Hey! Easy on the BIXI!'],
  ['Attention aux piétons, voyons donc!', 'Watch out for pedestrians!'],
  ['C’est une rue icitte, pas une piste de course!', 'This is a street, not a racetrack!'],
  ['Coupe-moi pas comme ça, tabarnouche!', 'Don’t cut me off like that!'],
  ['En français s’il vous plaît! Bonjour!', 'In French please! Bonjour!'],
  ['Hé là! C’est pour moi la sonnette?', 'Hey! Ringing your bell at me?'],
];

const CHATTER_LINES: [string, string][] = [
  ['Un café pis un bagel St-Viateur?', 'Coffee and a St-Viateur bagel?'],
  ['40 minutes d’attente pis 3 autobus STM arrivent en même temps!', 'Wait 40 minutes and 3 STM buses arrive back-to-back!'],
  ['St-Viateur ou Fairmount? Le grand débat montréalais!', 'St-Viateur or Fairmount? The eternal Montreal bagel debate!'],
  ['Un cortado troisième vague au lait d’avoine — classique Montréal!', 'Third-wave oat-milk cortado — peak Montreal!'],
  ['Les cônes orange se multiplient pendant la nuit, je te jure!', 'I swear the orange cones multiply overnight!'],
  ['Belle journée pour un BIXI!', 'Lovely day for a BIXI!'],
  ['Regarde la murale sur le coin!', 'Check out the mural on the corner!'],
  ['Allô! Bienvenue à Montréal!', 'Hey! Welcome to Montreal!'],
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

const NIGHT_LINES: [string, string][] = [
  ['Allume ta lumière, il fait noir ce soir!', 'Check your light, it’s dark out tonight!'],
  ['Belle ride de soir dans le centre-ville!', 'Nice evening ride through downtown!'],
  ['Attention aux nids-de-poule dans le noir!', 'Watch for potholes in the dark!'],
  ['Montréal brille ben fort la nuit, hein?', 'Montreal sure shines bright at night, eh?'],
];

const CONE_LINES: [string, string][] = [
  ['Encore des cônes orange… bienvenue à Montréal!', 'Orange cones again… welcome to Montreal!'],
  ['Détour! Toujours en construction icitte!', 'Detour! Forever under construction!'],
  ['Les cônes orange se sont encore multipliés pendant la nuit!', 'The orange cones multiplied overnight again!'],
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
    ['La basilique Notre-Dame est incroyable ce soir!', 'Notre-Dame Basilica looks breathtaking!'],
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
  // Lachine Canal grassy banks & Peel Basin
  { id: 'canal-west', category: 'canal', x: 345, z: 1968, radius: 135 },
  { id: 'canal-mid', category: 'canal', x: 560, z: 1825, radius: 135 },
  { id: 'canal-east', category: 'canal', x: 780, z: 1650, radius: 130 },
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

interface SquirrelSpotDef {
  x: number;
  z: number;
  morph: 'grey' | 'black';
  hasBagel: boolean;
  scale: number;
  yOffset: number;
}

const SQUIRREL_SPOTS: SquirrelSpotDef[] = [
  // 4 right near Downtown Avenue McGill College / McGill Roddick Gates (includes a Bagel Squirrel!)
  { x: -176, z: 36, morph: 'grey', hasBagel: true, scale: 1.56, yOffset: 0.20 },
  { x: -202, z: -32, morph: 'black', hasBagel: false, scale: 1.52, yOffset: 0.20 },
  { x: -255, z: -110, morph: 'grey', hasBagel: false, scale: 1.48, yOffset: 0.12 },
  { x: -520, z: 88, morph: 'black', hasBagel: false, scale: 1.58, yOffset: 0.10 },

  // 4 at Square Dorchester & Christ Church Cathedral lawn
  { x: -158, z: 128, morph: 'grey', hasBagel: false, scale: 1.50, yOffset: 0.10 },
  { x: -145, z: 595, morph: 'black', hasBagel: true, scale: 1.58, yOffset: 0.09 },
  { x: -125, z: 622, morph: 'grey', hasBagel: false, scale: 1.46, yOffset: 0.09 },
  { x: -172, z: 608, morph: 'black', hasBagel: false, scale: 1.54, yOffset: 0.09 },

  // 6 along the Lachine Canal grassy banks
  { x: 280, z: 2005, morph: 'grey', hasBagel: false, scale: 1.52, yOffset: 0.09 },
  { x: 345, z: 1968, morph: 'black', hasBagel: true, scale: 1.60, yOffset: 0.09 },
  { x: 425, z: 1910, morph: 'grey', hasBagel: false, scale: 1.48, yOffset: 0.09 },
  { x: 530, z: 1845, morph: 'black', hasBagel: false, scale: 1.55, yOffset: 0.09 },
  { x: 670, z: 1740, morph: 'grey', hasBagel: false, scale: 1.50, yOffset: 0.09 },
  { x: 810, z: 1635, morph: 'black', hasBagel: false, scale: 1.54, yOffset: 0.09 },

  // 5 at Parc Jeanne-Mance / Mount Royal / Tam-Tams
  { x: -1420, z: -1095, morph: 'grey', hasBagel: true, scale: 1.62, yOffset: 0.09 },
  { x: -1465, z: -1125, morph: 'black', hasBagel: false, scale: 1.52, yOffset: 0.09 },
  { x: -1235, z: -355, morph: 'grey', hasBagel: false, scale: 1.50, yOffset: 0.09 },
  { x: -1275, z: -320, morph: 'black', hasBagel: false, scale: 1.56, yOffset: 0.09 },
  { x: -1340, z: -410, morph: 'grey', hasBagel: false, scale: 1.48, yOffset: 0.09 },

  // 5 along Plateau / Saint-Laurent / Parc La Fontaine
  { x: -455, z: -920, morph: 'grey', hasBagel: true, scale: 1.58, yOffset: 0.16 },
  { x: -510, z: -1080, morph: 'black', hasBagel: false, scale: 1.50, yOffset: 0.12 },
  { x: -190, z: -2380, morph: 'grey', hasBagel: false, scale: 1.54, yOffset: 0.09 },
  { x: -810, z: -1740, morph: 'black', hasBagel: false, scale: 1.48, yOffset: 0.10 },
  { x: -610, z: -1350, morph: 'grey', hasBagel: false, scale: 1.52, yOffset: 0.10 },

  // 4 in Old Montreal / Place d'Armes (Notre-Dame) & Palais des congrès
  { x: 905, z: 92, morph: 'grey', hasBagel: true, scale: 1.56, yOffset: 0.20 },
  { x: 885, z: 70, morph: 'black', hasBagel: false, scale: 1.50, yOffset: 0.20 },
  { x: 655, z: 42, morph: 'grey', hasBagel: false, scale: 1.48, yOffset: 0.20 },
  { x: 1195, z: 145, morph: 'black', hasBagel: false, scale: 1.54, yOffset: 0.20 },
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
  // Lachine Canal grassy banks — 6 relaxed Montrealers hanging out by the canal
  { x: 380, z: 1955, count: 3, radius: 3.5, theme: 'canal', yOffset: 0.09 },
  { x: 560, z: 1825, count: 3, radius: 3.5, theme: 'canal', yOffset: 0.09 },
  // Parc Jeanne-Mance / Tam-Tams — 6 drum-circle & park revelers swaying to beats
  { x: -1435, z: -1108, count: 6, radius: 4.2, theme: 'tamtams', yOffset: 0.09 },
];

function createBagelTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Wood-fired golden-brown Montreal bagel crust
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#c87e2e');
  grad.addColorStop(0.5, '#da9745');
  grad.addColorStop(1, '#b66920');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle toasted wood-oven blisters
  for (let i = 0; i < 24; i++) {
    const bx = ((i * 53 + 17) % size);
    const by = ((i * 37 + 29) % size);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 62, 16, 0.26)' : 'rgba(246, 198, 128, 0.22)';
    ctx.beginPath();
    ctx.ellipse(bx, by, 7 + (i % 5), 4 + (i % 3), (i * 0.7) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Generous toasted sesame seeds (St-Viateur / Fairmount style!)
  for (let i = 0; i < 96; i++) {
    const sx = ((i * 29 + 11) % (size - 4)) + 2;
    const sy = ((i * 47 + 7) % (size - 4)) + 2;
    const angle = (i * 1.13) % Math.PI;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);
    ctx.fillStyle = i % 4 === 0 ? '#e7c98f' : '#fdf2d6';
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
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tuque: THREE.Mesh;
  hasCup: boolean;
  seg: RoadSegmentIndex;
  t: number;
  dir: 1 | -1;
  speedMs: number;
  sideSign: 1 | -1;
  sidestep: number;
  waveTimer: number;
  cooldownUntil: number;
}

interface SquirrelAgent {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  tailPivot: THREE.Group;
  headGroup: THREE.Group;
  leftEar: THREE.Group;
  rightEar: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseRotY: number;
  currentRotY: number;
  waddleBlend: number;
  phase: number;
  hasBagel: boolean;
  cooldownUntil: number;
}

interface CrowdAgent {
  group: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tuque: THREE.Mesh;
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

export class MontrealSoulManager {
  readonly root = new THREE.Group();
  readonly muralGroup = new THREE.Group();
  readonly coneGroup = new THREE.Group();
  readonly pedGroup = new THREE.Group();
  readonly squirrelGroup = new THREE.Group();
  readonly crowdGroup = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly muralMats: THREE.MeshStandardMaterial[];
  private readonly sharedPed: {
    headGeo: THREE.SphereGeometry;
    tuqueGeo: THREE.SphereGeometry;
    torsoGeo: THREE.CapsuleGeometry;
    limbGeo: THREE.CapsuleGeometry;
    legGeo: THREE.CapsuleGeometry;
    shoeGeo: THREE.BoxGeometry;
    scarfGeo: THREE.TorusGeometry;
    dogBodyGeo: THREE.BoxGeometry;
    dogHeadGeo: THREE.SphereGeometry;
    cupGeo: THREE.CylinderGeometry;
    skinMat: THREE.MeshStandardMaterial;
    pantsMat: THREE.MeshStandardMaterial;
    shoeMat: THREE.MeshStandardMaterial;
    dogMat: THREE.MeshStandardMaterial;
    cupMat: THREE.MeshStandardMaterial;
    coatMats: THREE.MeshStandardMaterial[];
    scarfMats: THREE.MeshStandardMaterial[];
  };
  private readonly sharedSquirrel: {
    torsoGeo: THREE.SphereGeometry;
    haunchGeo: THREE.SphereGeometry;
    bellyGeo: THREE.SphereGeometry;
    hindFootGeo: THREE.SphereGeometry;
    pawGeo: THREE.SphereGeometry;
    headGeo: THREE.SphereGeometry;
    cheekGeo: THREE.SphereGeometry;
    snoutGeo: THREE.SphereGeometry;
    noseGeo: THREE.SphereGeometry;
    eyeGeo: THREE.SphereGeometry;
    earGeo: THREE.SphereGeometry;
    innerEarGeo: THREE.SphereGeometry;
    tailBaseGeo: THREE.SphereGeometry;
    tailMidGeo: THREE.SphereGeometry;
    tailCrestGeo: THREE.SphereGeometry;
    tailTipGeo: THREE.SphereGeometry;
    bagelGeo: THREE.TorusGeometry;
    greyFurMat: THREE.MeshStandardMaterial;
    greyTailMat: THREE.MeshStandardMaterial;
    greyBellyMat: THREE.MeshStandardMaterial;
    blackFurMat: THREE.MeshStandardMaterial;
    blackTailMat: THREE.MeshStandardMaterial;
    blackBellyMat: THREE.MeshStandardMaterial;
    noseMat: THREE.MeshStandardMaterial;
    eyeMat: THREE.MeshStandardMaterial;
    bagelTex: THREE.CanvasTexture;
    bagelMat: THREE.MeshStandardMaterial;
  };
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
  private lastBubbleAt = 0;
  private bubbleSeq = 0;
  private lastSquirrelLineIdx = -1;
  private lastHillShoutAt = 0;
  private lastConeShoutAt = 0;
  private lastSquirrelShoutAt = 0;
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

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;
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

    const coatColors = [0x1e3a5f, 0x991b1b, 0x2f5d50, 0xc98a2e, 0x334155, 0x6d28d9, 0xbe185d, 0x9a3412];
    const scarfColors = [0xf43f5e, 0xfbbf24, 0x38bdf8, 0xf8fafc, 0x10b981];
    // Joint-origin limb geometries: shoulder/hip pivot sits at local y = 0
    const limbGeo = new THREE.CapsuleGeometry(0.068, 0.48, 3, 5);
    limbGeo.translate(0, -0.24, 0);
    const legGeo = new THREE.CapsuleGeometry(0.072, 0.58, 3, 5);
    legGeo.translate(0, -0.29, 0);
    const scarfGeo = new THREE.TorusGeometry(0.16, 0.048, 6, 12);
    scarfGeo.rotateX(Math.PI / 2);

    this.sharedPed = {
      headGeo: new THREE.SphereGeometry(0.18, 8, 6),
      tuqueGeo: new THREE.SphereGeometry(0.19, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55),
      torsoGeo: new THREE.CapsuleGeometry(0.21, 0.52, 4, 6),
      limbGeo,
      legGeo,
      shoeGeo: new THREE.BoxGeometry(0.13, 0.09, 0.22),
      scarfGeo,
      dogBodyGeo: new THREE.BoxGeometry(0.24, 0.24, 0.52),
      dogHeadGeo: new THREE.SphereGeometry(0.13, 6, 5),
      cupGeo: new THREE.CylinderGeometry(0.045, 0.035, 0.13, 6),
      skinMat: new THREE.MeshStandardMaterial({ color: 0xe6bfa0, roughness: 0.75 }),
      pantsMat: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.9 }),
      shoeMat: new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }),
      dogMat: new THREE.MeshStandardMaterial({ color: 0xb6814c, roughness: 0.85 }),
      cupMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }),
      coatMats: coatColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 })),
      scarfMats: scarfColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })),
    };

    // Exceptionally chonky Montreal Squirrel shared geometry & material pool
    const sqTorsoGeo = new THREE.SphereGeometry(0.125, 12, 10);
    sqTorsoGeo.scale(1.12, 1.08, 1.18);
    const sqHaunchGeo = new THREE.SphereGeometry(0.115, 12, 10);
    sqHaunchGeo.scale(1.24, 0.96, 1.12);
    const sqBellyGeo = new THREE.SphereGeometry(0.105, 10, 8);
    sqBellyGeo.scale(0.95, 0.96, 0.72);
    const sqHindFootGeo = new THREE.SphereGeometry(0.045, 8, 6);
    sqHindFootGeo.scale(0.85, 0.48, 1.45);
    const sqPawGeo = new THREE.SphereGeometry(0.034, 8, 6);
    sqPawGeo.scale(0.82, 0.76, 1.15);
    const sqHeadGeo = new THREE.SphereGeometry(0.088, 12, 10);
    sqHeadGeo.scale(1.06, 0.96, 1.10);
    const sqSnoutGeo = new THREE.SphereGeometry(0.038, 8, 6);
    sqSnoutGeo.scale(1.0, 0.86, 1.15);
    const sqEarGeo = new THREE.SphereGeometry(0.030, 8, 6);
    sqEarGeo.scale(0.65, 1.25, 0.82);
    sqEarGeo.translate(0, 0.022, 0);
    const sqInnerEarGeo = new THREE.SphereGeometry(0.017, 6, 5);
    sqInnerEarGeo.scale(0.6, 1.15, 0.5);
    sqInnerEarGeo.translate(0, 0.020, 0.014);
    const sqTailBaseGeo = new THREE.SphereGeometry(0.068, 10, 8);
    sqTailBaseGeo.scale(0.95, 1.15, 1.18);
    const sqTailMidGeo = new THREE.SphereGeometry(0.088, 10, 8);
    sqTailMidGeo.scale(1.02, 1.25, 1.08);
    const sqTailCrestGeo = new THREE.SphereGeometry(0.102, 10, 8);
    sqTailCrestGeo.scale(1.06, 1.20, 1.12);
    const sqTailTipGeo = new THREE.SphereGeometry(0.082, 10, 8);
    sqTailTipGeo.scale(0.98, 1.04, 1.22);

    const bagelTex = createBagelTexture();
    this.sharedSquirrel = {
      torsoGeo: sqTorsoGeo,
      haunchGeo: sqHaunchGeo,
      bellyGeo: sqBellyGeo,
      hindFootGeo: sqHindFootGeo,
      pawGeo: sqPawGeo,
      headGeo: sqHeadGeo,
      cheekGeo: new THREE.SphereGeometry(0.044, 8, 6),
      snoutGeo: sqSnoutGeo,
      noseGeo: new THREE.SphereGeometry(0.018, 8, 6),
      eyeGeo: new THREE.SphereGeometry(0.018, 8, 6),
      earGeo: sqEarGeo,
      innerEarGeo: sqInnerEarGeo,
      tailBaseGeo: sqTailBaseGeo,
      tailMidGeo: sqTailMidGeo,
      tailCrestGeo: sqTailCrestGeo,
      tailTipGeo: sqTailTipGeo,
      bagelGeo: new THREE.TorusGeometry(0.082, 0.031, 10, 18),
      greyFurMat: new THREE.MeshStandardMaterial({ color: 0x7a7874, roughness: 0.88 }),
      greyTailMat: new THREE.MeshStandardMaterial({ color: 0x97948e, roughness: 0.92 }),
      greyBellyMat: new THREE.MeshStandardMaterial({ color: 0xefe4d0, roughness: 0.86 }),
      blackFurMat: new THREE.MeshStandardMaterial({ color: 0x2a2829, roughness: 0.82 }),
      blackTailMat: new THREE.MeshStandardMaterial({ color: 0x3b383a, roughness: 0.86 }),
      blackBellyMat: new THREE.MeshStandardMaterial({ color: 0x766e68, roughness: 0.85 }),
      noseMat: new THREE.MeshStandardMaterial({ color: 0xf29ca8, roughness: 0.35 }),
      eyeMat: new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.08, metalness: 0.25 }),
      bagelTex,
      bagelMat: new THREE.MeshStandardMaterial({ map: bagelTex, roughness: 0.62, metalness: 0.02 }),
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

    this.root.add(this.muralGroup, this.coneGroup, this.pedGroup, this.squirrelGroup, this.crowdGroup);
    this.buildSignatureLandmarkMurals();
    this.buildOrangeConeClusters();
    this.buildChonkySquirrels();
    this.buildCrowdClusters();
  }

  /**
   * Place iconic hero Montreal murals right along Downtown Sainte-Catherine & Boulevard Saint-Laurent
   * so visitors spot vibrant Montreal street art immediately!
   */
  private buildSignatureLandmarkMurals(): void {
    // True outward-facing exterior walls snapped 0.28m outside real Overture building facades
    const heroMurals = [
      // Downtown Avenue McGill College (52m ahead right, dot=0.92!)
      { x: -232.2, z: 313.7, rotY: 0.97, w: 11.3, h: 7.5, matIdx: 0 },
      // Boulevard Saint-Laurent MURAL Festival corridor (57m ahead, dot=0.96!)
      { x: -288.7, z: -919.7, rotY: 1.082, w: 15.0, h: 7.5, matIdx: 1 },
      // Old Montreal Rue Notre-Dame artistic facade (49m ahead right, dot=0.96!)
      { x: 734.6, z: 336.2, rotY: -0.555, w: 15.0, h: 9.0, matIdx: 2 },
      // Plateau Avenue du Mont-Royal right beside Café Rico (31m ahead left, dot=0.83!)
      { x: -848.6, z: -2634.5, rotY: -0.59, w: 14.5, h: 8.2, matIdx: 3 },
    ];
    for (const hm of heroMurals) {
      const y = this.terrain.getHeight(hm.x, hm.z);
      const art = new THREE.Mesh(new THREE.PlaneGeometry(hm.w, hm.h), this.muralMats[hm.matIdx]);
      art.position.set(hm.x, y + hm.h * 0.5 + 3.4, hm.z);
      art.rotation.y = hm.rotY;
      this.muralGroup.add(art);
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
      const muralH = Math.min(w.height * 0.72, 18);
      if (muralW < 6 || muralH < 6) return;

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
   * Build 28 hilariously chonky Montreal squirrels (Eastern Grey & Montreal Black morphs),
   * including 6 legendary Bagel Squirrels clutching whole toasted sesame Montreal bagels!
   */
  private buildChonkySquirrels(): void {
    const sq = this.sharedSquirrel;

    SQUIRREL_SPOTS.forEach((spot, idx) => {
      const isGrey = spot.morph === 'grey';
      const furMat = isGrey ? sq.greyFurMat : sq.blackFurMat;
      const tailMat = isGrey ? sq.greyTailMat : sq.blackTailMat;
      const bellyMat = isGrey ? sq.greyBellyMat : sq.blackBellyMat;

      const group = new THREE.Group();
      const baseY = this.terrain.getHeight(spot.x, spot.z) + spot.yOffset;
      const baseRotY = ((idx * 1.618) % 1) * Math.PI * 2;
      group.position.set(spot.x, baseY, spot.z);
      group.rotation.y = baseRotY;
      group.scale.setScalar(spot.scale);

      const bodyGroup = new THREE.Group();

      // Grounded chubby hind feet
      const leftFoot = new THREE.Mesh(sq.hindFootGeo, furMat);
      leftFoot.position.set(-0.08, 0.022, 0.04);
      const rightFoot = new THREE.Mesh(sq.hindFootGeo, furMat);
      rightFoot.position.set(0.08, 0.022, 0.04);

      // Extra-round pear-shaped chonky torso & wide haunches
      const haunch = new THREE.Mesh(sq.haunchGeo, furMat);
      haunch.position.set(0, 0.125, -0.045);
      haunch.castShadow = true;

      const torso = new THREE.Mesh(sq.torsoGeo, furMat);
      torso.position.set(0, 0.155, 0.005);
      torso.castShadow = true;

      // Pale cream belly patch
      const belly = new THREE.Mesh(sq.bellyGeo, bellyMat);
      belly.position.set(0, 0.145, 0.095);

      // Tiny front paws tucked in front of chubby belly (or clutching a sesame bagel!)
      const leftPaw = new THREE.Mesh(sq.pawGeo, furMat);
      leftPaw.position.set(-0.074, 0.18, 0.135);
      leftPaw.rotation.y = 0.3;
      const rightPaw = new THREE.Mesh(sq.pawGeo, furMat);
      rightPaw.position.set(0.074, 0.18, 0.135);
      rightPaw.rotation.y = -0.3;

      // Cute round head with chubby cheeks, dark glossy eyes, twitching rounded ears & pink nose
      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.278, 0.092);

      const headMesh = new THREE.Mesh(sq.headGeo, furMat);
      headMesh.castShadow = true;
      const leftCheek = new THREE.Mesh(sq.cheekGeo, furMat);
      leftCheek.position.set(-0.056, -0.014, 0.045);
      const rightCheek = new THREE.Mesh(sq.cheekGeo, furMat);
      rightCheek.position.set(0.056, -0.014, 0.045);
      const snout = new THREE.Mesh(sq.snoutGeo, furMat);
      snout.position.set(0, -0.016, 0.082);
      const nose = new THREE.Mesh(sq.noseGeo, sq.noseMat);
      nose.position.set(0, -0.010, 0.122);

      const leftEye = new THREE.Mesh(sq.eyeGeo, sq.eyeMat);
      leftEye.position.set(-0.054, 0.024, 0.068);
      const rightEye = new THREE.Mesh(sq.eyeGeo, sq.eyeMat);
      rightEye.position.set(0.054, 0.024, 0.068);

      const leftEar = new THREE.Group();
      leftEar.position.set(-0.056, 0.068, -0.012);
      leftEar.rotation.z = 0.14;
      leftEar.add(new THREE.Mesh(sq.earGeo, furMat), new THREE.Mesh(sq.innerEarGeo, sq.noseMat));

      const rightEar = new THREE.Group();
      rightEar.position.set(0.056, 0.068, -0.012);
      rightEar.rotation.z = -0.14;
      rightEar.add(new THREE.Mesh(sq.earGeo, furMat), new THREE.Mesh(sq.innerEarGeo, sq.noseMat));

      headGroup.add(headMesh, leftCheek, rightCheek, snout, nose, leftEye, rightEye, leftEar, rightEar);

      // Iconic large fluffy S-curved bushy tail rising proudly behind their plump backside
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.125, -0.14);

      const tailBase = new THREE.Mesh(sq.tailBaseGeo, furMat);
      tailBase.position.set(0, 0.035, -0.04);
      const tailMid = new THREE.Mesh(sq.tailMidGeo, tailMat);
      tailMid.position.set(0, 0.135, -0.09);
      tailMid.castShadow = true;
      const tailCrest = new THREE.Mesh(sq.tailCrestGeo, tailMat);
      tailCrest.position.set(0, 0.255, -0.065);
      tailCrest.castShadow = true;
      const tailTip = new THREE.Mesh(sq.tailTipGeo, tailMat);
      tailTip.position.set(0, 0.34, 0.015);
      tailPivot.add(tailBase, tailMid, tailCrest, tailTip);

      bodyGroup.add(leftFoot, rightFoot, haunch, torso, belly, leftPaw, rightPaw, headGroup, tailPivot);

      // Legendary Montreal Bagel Squirrel: clutching a toasted sesame St-Viateur bagel!
      if (spot.hasBagel) {
        const bagel = new THREE.Mesh(sq.bagelGeo, sq.bagelMat);
        bagel.position.set(0, 0.188, 0.178);
        bagel.rotation.set(0.24, 0.1, 0.08);
        bagel.castShadow = true;
        bodyGroup.add(bagel);
      }

      group.add(bodyGroup);
      this.squirrelGroup.add(group);

      this.squirrels.push({
        group,
        bodyGroup,
        tailPivot,
        headGroup,
        leftEar,
        rightEar,
        baseX: spot.x,
        baseY,
        baseZ: spot.z,
        baseRotY,
        currentRotY: baseRotY,
        waddleBlend: 1,
        phase: idx * 1.17,
        hasBagel: spot.hasBagel,
        cooldownUntil: 0,
      });
    });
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
        const baseRotY = Math.atan2(cluster.x - px, cluster.z - pz) + ((i % 2 === 0 ? 1 : -1) * 0.25);

        const coatPool =
          cluster.theme === 'festival' || cluster.theme === 'nightlife'
            ? sc.eveningCoatMats
            : sp.coatMats;
        const coatMat = coatPool[personIdx % coatPool.length];
        const scarfMat = sp.scarfMats[personIdx % sp.scarfMats.length];

        const grp = new THREE.Group();
        grp.position.set(px, py, pz);
        grp.rotation.y = baseRotY;

        // Grounded hip-pivot legs (shoe soles cleanly at y = 0.000)
        const leftLeg = new THREE.Group();
        leftLeg.position.set(-0.1, 0.72, 0);
        leftLeg.add(new THREE.Mesh(sp.legGeo, sp.pantsMat));
        const leftShoe = new THREE.Mesh(sp.shoeGeo, sp.shoeMat);
        leftShoe.position.set(0, -0.675, 0.04);
        leftLeg.add(leftShoe);

        const rightLeg = new THREE.Group();
        rightLeg.position.set(0.1, 0.72, 0);
        rightLeg.add(new THREE.Mesh(sp.legGeo, sp.pantsMat));
        const rightShoe = new THREE.Mesh(sp.shoeGeo, sp.shoeMat);
        rightShoe.position.set(0, -0.675, 0.04);
        rightLeg.add(rightShoe);

        const torso = new THREE.Mesh(sp.torsoGeo, coatMat);
        torso.position.set(0, 1.04, 0);
        torso.castShadow = true;

        const leftArm = new THREE.Group();
        leftArm.position.set(-0.26, 1.32, 0);
        leftArm.add(new THREE.Mesh(sp.limbGeo, coatMat));

        const rightArm = new THREE.Group();
        rightArm.position.set(0.26, 1.32, 0);
        rightArm.add(new THREE.Mesh(sp.limbGeo, coatMat));

        const head = new THREE.Mesh(sp.headGeo, sp.skinMat);
        head.position.set(0, 1.6, 0);
        const tuque = new THREE.Mesh(sp.tuqueGeo, scarfMat);
        tuque.position.set(0, 1.65, 0);
        tuque.visible = false;

        grp.add(leftLeg, rightLeg, torso, leftArm, rightArm, head, tuque);

        if (cluster.theme === 'conference') {
          // Conference lanyard + crisp name badge on chest
          const lanyardMat = sc.lanyardMats[personIdx % sc.lanyardMats.length];
          const lanyard = new THREE.Mesh(sc.lanyardGeo, lanyardMat);
          lanyard.position.set(0, 1.36, 0.05);
          const badge = new THREE.Mesh(sc.badgeGeo, sc.badgeMat);
          badge.position.set(0, 1.15, 0.22);
          grp.add(lanyard, badge);

          // Conference canvas tote bag hanging at side on alternating attendees
          if (i % 2 === 0) {
            const toteMat = sc.toteMats[personIdx % sc.toteMats.length];
            const tote = new THREE.Mesh(sc.toteGeo, toteMat);
            tote.position.set(-0.07, -0.52, 0.02);
            const strap = new THREE.Mesh(sc.toteStrapGeo, toteMat);
            strap.position.set(-0.07, -0.35, 0.02);
            strap.rotation.y = Math.PI / 2;
            leftArm.add(tote, strap);
          }
        } else {
          // Stylish Montreal scarf accent on non-conference crowds
          const scarf = new THREE.Mesh(sp.scarfGeo, scarfMat);
          scarf.position.set(0, 1.44, 0);
          grp.add(scarf);
        }

        const hasDrum = cluster.theme === 'tamtams' && i < 2;
        if (hasDrum) {
          const drumBody = new THREE.Mesh(sc.drumBodyGeo, sc.drumMat);
          drumBody.position.set(0, 0.84, 0.34);
          drumBody.rotation.x = 0.22;
          const drumHead = new THREE.Mesh(sc.drumHeadGeo, sc.drumHeadMat);
          drumHead.position.set(0, 1.02, 0.38);
          drumHead.rotation.x = 0.22;
          grp.add(drumBody, drumHead);
        }

        const hasCup =
          !hasDrum &&
          (cluster.theme === 'canal' ||
            (cluster.theme === 'conference' && i % 2 === 1) ||
            (cluster.theme === 'nightlife' && i % 2 === 0));
        if (hasCup) {
          const cup = new THREE.Mesh(sp.cupGeo, sp.cupMat);
          cup.position.set(0, -0.46, 0.08);
          cup.rotation.x = 0.55;
          leftArm.add(cup);
          leftArm.rotation.x = -0.55;
        }

        this.crowdGroup.add(grp);
        this.crowd.push({
          group: grp,
          leftArm,
          rightArm,
          tuque,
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
   * Populate 48 lively stylized Montreal pedestrians (some walking cute little dogs!)
   * concentrated right along the sidewalks within 10m–155m of the rider!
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
      const coatMat = sp.coatMats[idx % sp.coatMats.length];
      const scarfMat = sp.scarfMats[idx % sp.scarfMats.length];

      const grp = new THREE.Group();

      // Hip pivots at y = 0.72: leg spans down to ~0.07, shoe sole sits cleanly at y = 0.000
      const leftLeg = new THREE.Group();
      leftLeg.position.set(-0.1, 0.72, 0);
      const leftLegMesh = new THREE.Mesh(sp.legGeo, sp.pantsMat);
      const leftShoe = new THREE.Mesh(sp.shoeGeo, sp.shoeMat);
      leftShoe.position.set(0, -0.675, 0.04);
      leftLeg.add(leftLegMesh, leftShoe);

      const rightLeg = new THREE.Group();
      rightLeg.position.set(0.1, 0.72, 0);
      const rightLegMesh = new THREE.Mesh(sp.legGeo, sp.pantsMat);
      const rightShoe = new THREE.Mesh(sp.shoeGeo, sp.shoeMat);
      rightShoe.position.set(0, -0.675, 0.04);
      rightLeg.add(rightLegMesh, rightShoe);

      const torso = new THREE.Mesh(sp.torsoGeo, coatMat);
      torso.position.set(0, 1.04, 0);
      torso.castShadow = true;

      const scarf = new THREE.Mesh(sp.scarfGeo, scarfMat);
      scarf.position.set(0, 1.44, 0);

      // Shoulder pivots at y = 1.32 so walking strides & waves pivot naturally from the shoulder
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.26, 1.32, 0);
      const leftArmMesh = new THREE.Mesh(sp.limbGeo, coatMat);
      leftArm.add(leftArmMesh);

      const rightArm = new THREE.Group();
      rightArm.position.set(0.26, 1.32, 0);
      const rightArmMesh = new THREE.Mesh(sp.limbGeo, coatMat);
      rightArm.add(rightArmMesh);

      const head = new THREE.Mesh(sp.headGeo, sp.skinMat);
      head.position.set(0, 1.6, 0);
      const tuque = new THREE.Mesh(sp.tuqueGeo, scarfMat);
      tuque.position.set(0, 1.65, 0);
      tuque.visible = false;

      grp.add(leftLeg, rightLeg, torso, scarf, leftArm, rightArm, head, tuque);

      const hasCup = idx % 3 === 0;
      if (hasCup) {
        const cup = new THREE.Mesh(sp.cupGeo, sp.cupMat);
        cup.position.set(0, -0.46, 0.08);
        cup.rotation.x = 0.55;
        leftArm.add(cup);
        leftArm.rotation.x = -0.55;
      }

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
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        tuque,
        hasCup,
        seg,
        t: Math.random(),
        dir: Math.random() > 0.5 ? 1 : -1,
        speedMs: 1.1 + Math.random() * 0.45,
        sideSign: Math.random() > 0.5 ? 1 : -1,
        sidestep: 0,
        waveTimer: 0,
        cooldownUntil: 0,
      });
    }
  }

  /**
   * Immediately trigger a playful Québécois French reaction when the rider rings their BIXI bell
   * (zero-latency Apple feedback!) and make the nearest pedestrian wave!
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
    const [fr, en] = SCOLD_BELL_LINES[this.bubbleSeq++ % SCOLD_BELL_LINES.length];
    this.lastBubbleAt = now;
    return { id: `mtl-${this.bubbleSeq}`, fr, en, speaker: 'pedestrian', createdAt: now };
  }

  /**
   * Animate walking Montrealers and return a fresh French speech bubble if triggered!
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

      p.group.position.set(px, py, pz);
      p.tuque.visible = isSnowing;

      const distToRider = Math.hypot(px - riderX, pz - riderZ);

      // Walk stride animation (natural hip/shoulder pivots)
      const stride = Math.sin(now * 0.008 + p.t * 30) * 0.42;
      p.leftLeg.rotation.x = stride;
      p.rightLeg.rotation.x = -stride;
      p.leftArm.rotation.x = p.hasCup ? -0.55 : -stride * 0.55;

      if (p.waveTimer > 0) {
        p.waveTimer = Math.max(0, p.waveTimer - dt);
        // Face rider and wave hand dramatically overhead from the shoulder while scolding in French!
        p.group.rotation.y = Math.atan2(riderX - px, riderZ - pz);
        p.rightArm.rotation.x = -2.4 + Math.sin(now * 0.025) * 0.45;
      } else {
        p.group.rotation.y = Math.atan2(fwdX, fwdZ);
        p.rightArm.rotation.x = stride * 0.55;
      }

      // Trigger playful French scolding when ringing bell near someone OR swooshing close past them!
      const closePass = distToRider < 13 && speedKmh > 9;
      const bellNear = bellJustRung && distToRider < 28;
      if ((bellNear || closePass) && now > p.cooldownUntil && now - this.lastBubbleAt > 5200 && !triggered) {
        p.waveTimer = 2.4;
        p.cooldownUntil = now + 18000;
        const pool = bellNear
          ? SCOLD_BELL_LINES
          : isSnowing
            ? SNOW_LINES
            : isRaining
              ? RAIN_LINES
              : speedKmh > 17
                ? SCOLD_BELL_LINES
                : isNight
                  ? NIGHT_LINES
                  : CHATTER_LINES;
        triggered = emitBubble(pool, 'pedestrian');
      }
    }

    const t = now * 0.001;

    // Animate exceptionally chonky Montreal squirrels & trigger fearless stare-downs + bubbles
    let closestSquirrel: SquirrelAgent | null = null;
    let closestSquirrelDist = 22;
    for (const s of this.squirrels) {
      const dist = Math.hypot(s.baseX - riderX, s.baseZ - riderZ);
      if (dist > 165) continue;

      const staring = dist < 16;
      s.waddleBlend += ((staring ? 0 : 1) - s.waddleBlend) * Math.min(1, dt * 7);

      // Cute gentle chonky waddle/hop (stops cleanly when fearlessly staring down the cyclist!)
      const hop = Math.abs(Math.sin(t * 2.6 + s.phase)) * 0.14 * s.waddleBlend;
      s.group.position.y = s.baseY + hop;
      s.bodyGroup.rotation.z = Math.sin(t * 2.6 + s.phase) * 0.085 * s.waddleBlend;

      // Bushy tail flick + subtle twitching ears
      const tailFlick = Math.sin(t * 4.5 + s.phase) * 0.16;
      s.tailPivot.rotation.x = tailFlick * (staring ? 1.3 : 1.0);
      s.tailPivot.rotation.z = Math.cos(t * 3.1 + s.phase) * 0.07;

      const earTwitch = Math.pow(Math.max(0, Math.sin(t * 3.7 + s.phase * 1.9)), 8) * 0.25;
      s.leftEar.rotation.z = 0.14 + earTwitch;
      s.rightEar.rotation.z = -0.14 - earTwitch * 0.7;
      s.headGroup.rotation.x = staring ? -0.14 : 0.04;
      s.headGroup.rotation.z = Math.sin(t * (staring ? 2.1 : 1.3) + s.phase) * 0.07;

      // Fearless r/montreal stare-down: smoothly pivot to lock eyes with the BIXI rider
      const targetYaw = staring
        ? Math.atan2(riderX - s.baseX, riderZ - s.baseZ)
        : s.baseRotY + Math.sin(t * 0.55 + s.phase) * 0.45;
      const yawDiff = Math.atan2(Math.sin(targetYaw - s.currentRotY), Math.cos(targetYaw - s.currentRotY));
      s.currentRotY += yawDiff * Math.min(1, dt * (staring ? 8 : 2.5));
      s.group.rotation.y = s.currentRotY;

      if (dist < closestSquirrelDist && now > s.cooldownUntil) {
        closestSquirrelDist = dist;
        closestSquirrel = s;
      }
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

      c.tuque.visible = isSnowing;
      if (bellJustRung && dist < 24) {
        c.waveTimer = 2.4;
      }

      if (c.waveTimer > 0) {
        c.waveTimer = Math.max(0, c.waveTimer - dt);
        const faceRider = Math.atan2(riderX - c.baseX, riderZ - c.baseZ);
        const diff = Math.atan2(Math.sin(faceRider - c.currentRotY), Math.cos(faceRider - c.currentRotY));
        c.currentRotY += diff * Math.min(1, dt * 6);
        c.group.rotation.y = c.currentRotY;
        c.group.rotation.z = 0;
        c.rightArm.rotation.x = -2.35 + Math.sin(now * 0.022 + c.phase) * 0.4;
        c.leftArm.rotation.x = c.hasCup ? -0.55 : -0.15;
        continue;
      }

      const backDiff = Math.atan2(Math.sin(c.baseRotY - c.currentRotY), Math.cos(c.baseRotY - c.currentRotY));
      c.currentRotY += backDiff * Math.min(1, dt * 3);
      c.group.rotation.y = c.currentRotY;

      if (c.theme === 'festival' || c.theme === 'nightlife') {
        // Grooving & swaying to Quartier des Spectacles / Saint-Laurent / Crescent beats
        const groove = Math.sin(t * 4.2 + c.phase);
        c.group.rotation.z = groove * 0.055;
        c.rightArm.rotation.x = -0.85 - Math.abs(groove) * 0.55;
        c.leftArm.rotation.x = c.hasCup ? -0.55 + groove * 0.12 : -0.45 + groove * 0.35;
      } else if (c.theme === 'tamtams') {
        const beat = Math.sin(t * 5.2 + c.phase);
        c.group.rotation.z = Math.sin(t * 2.6 + c.phase) * 0.05;
        if (c.hasDrum) {
          c.leftArm.rotation.x = -0.78 + beat * 0.24;
          c.rightArm.rotation.x = -0.78 - beat * 0.24;
        } else {
          c.rightArm.rotation.x = -0.7 + beat * 0.35;
          c.leftArm.rotation.x = c.hasCup ? -0.55 : -0.4 - beat * 0.25;
        }
      } else if (c.theme === 'conference') {
        // Lively networking & demo-day pitch gestures
        const talk = Math.sin(t * 2.8 + c.phase);
        c.group.rotation.z = Math.sin(t * 1.4 + c.phase) * 0.02;
        c.rightArm.rotation.x = -0.55 + talk * 0.28;
        c.leftArm.rotation.x = c.hasCup ? -0.55 : -0.12 + talk * 0.08;
      } else {
        // Relaxed Lachine Canal lounging & chatting
        const sway = Math.sin(t * 1.7 + c.phase);
        c.group.rotation.z = sway * 0.025;
        c.rightArm.rotation.x = -0.22 + sway * 0.18;
        c.leftArm.rotation.x = c.hasCup ? -0.55 + sway * 0.08 : -0.15;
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

    // Check proximity to iconic Montreal orange cones
    if (!triggered && now - this.lastConeShoutAt > 24000 && now - this.lastBubbleAt > 7500) {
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
    for (const m of this.muralGroup.children) {
      if (Math.hypot(m.position.x - riderX, m.position.z - riderZ) < 28) {
        return true;
      }
    }
    return false;
  }

  dispose(): void {
    // Dispose hero + chunk mural plane geometries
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
    sp.tuqueGeo.dispose();
    sp.torsoGeo.dispose();
    sp.limbGeo.dispose();
    sp.legGeo.dispose();
    sp.shoeGeo.dispose();
    sp.scarfGeo.dispose();
    sp.dogBodyGeo.dispose();
    sp.dogHeadGeo.dispose();
    sp.cupGeo.dispose();
    sp.skinMat.dispose();
    sp.pantsMat.dispose();
    sp.shoeMat.dispose();
    sp.dogMat.dispose();
    sp.cupMat.dispose();
    for (const m of sp.coatMats) m.dispose();
    for (const m of sp.scarfMats) m.dispose();
    this.peds = [];
    this.pedGroup.clear();

    // Dispose shared squirrel geometries, materials & sesame bagel texture
    const sq = this.sharedSquirrel;
    sq.torsoGeo.dispose();
    sq.haunchGeo.dispose();
    sq.bellyGeo.dispose();
    sq.hindFootGeo.dispose();
    sq.pawGeo.dispose();
    sq.headGeo.dispose();
    sq.cheekGeo.dispose();
    sq.snoutGeo.dispose();
    sq.noseGeo.dispose();
    sq.eyeGeo.dispose();
    sq.earGeo.dispose();
    sq.innerEarGeo.dispose();
    sq.tailBaseGeo.dispose();
    sq.tailMidGeo.dispose();
    sq.tailCrestGeo.dispose();
    sq.tailTipGeo.dispose();
    sq.bagelGeo.dispose();
    sq.greyFurMat.dispose();
    sq.greyTailMat.dispose();
    sq.greyBellyMat.dispose();
    sq.blackFurMat.dispose();
    sq.blackTailMat.dispose();
    sq.blackBellyMat.dispose();
    sq.noseMat.dispose();
    sq.eyeMat.dispose();
    sq.bagelTex.dispose();
    sq.bagelMat.dispose();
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
