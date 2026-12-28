import type { GuidebookChapter, GuidebookEntry } from '../types';

export type { GuidebookChapter, GuidebookEntry };

/**
 * Curated bilingual (EN/FR) Montréal architectural, mural & heritage guidebook.
 * Every entry's (x, z, headingDeg) is verified on clear road/promenade space
 * facing directly toward the corresponding 3D landmark or real-address mural.
 */
export const GUIDEBOOK_CHAPTERS: readonly GuidebookChapter[] = [
  {
    id: 'iconic-murals',
    number: '01',
    titleEn: 'Iconic Murals',
    titleFr: 'Murales emblématiques',
    subtitleEn: 'Monumental Leonard Cohen tributes, MURAL Festival walls & MU Montréal art',
    subtitleFr: 'Hommages monumentaux à Leonard Cohen, festival MURAL et œuvres de MU Montréal',
    entries: [
      {
        id: 'mural-tower-of-songs',
        titleEn: 'Tower of Songs — Leonard Cohen',
        titleFr: 'Tower of Songs — Hommage à Leonard Cohen',
        address: '1420 Rue Crescent',
        creator: 'El Mac & Gene Pendon · MU Montréal (2017)',
        descriptionEn:
          'Twenty-one-storey chiaroscuro portrait of Montréal’s poet-laureate painted on the north gable wall of 1420 Rue Crescent, gazing toward Mount Royal and visible from the Kondiaronk Belvedere.',
        descriptionFr:
          'Portrait monumental en clair-obscur de 21 étages dédié au poète montréalais sur le mur nord du 1420, rue Crescent, tourné vers le mont Royal et visible depuis le belvédère Kondiaronk.',
        x: -720.0,
        z: 786.0,
        headingDeg: 143.3,
        moodHint: 'golden',
      },
      {
        id: 'mural-cohen-plateau',
        titleEn: 'Leonard Cohen — Plateau Mural',
        titleFr: 'Leonard Cohen — Murale du Plateau',
        address: '53 Rue Napoléon / Boul. Saint-Laurent',
        creator: 'Kevin Ledo · MURAL Festival (2017)',
        descriptionEn:
          'Nine-storey warm mosaic-halo portrait overlooking Boulevard Saint-Laurent on the Cooper Building, steps from Leonard Cohen’s longtime Plateau home near Parc du Portugal.',
        descriptionFr:
          'Portrait chaleureux de neuf étages à halo doré surplombant le boulevard Saint-Laurent sur l’édifice Cooper, à deux pas de l’ancienne demeure du chanteur dans le Plateau.',
        x: -800.0,
        z: -1274.5,
        headingDeg: 316.1,
        moodHint: 'golden',
      },
      {
        id: 'mural-pichiavo-st-laurent',
        titleEn: 'Mythologie Urbaine — MURAL Festival',
        titleFr: 'Mythologie urbaine — Festival MURAL',
        address: '3574 Boul. Saint-Laurent',
        creator: 'PichiAvo · MURAL Festival (2015)',
        descriptionEn:
          'Classical marble chiaroscuro sculpture fused with layered contemporary street-art washes along the lower Boulevard Saint-Laurent gallery corridor near Rue Prince-Arthur.',
        descriptionFr:
          'Sculpture classique en clair-obscur fusionnée à des lavis d’art urbain contemporain le long de la galerie à ciel ouvert du boulevard Saint-Laurent près de Prince-Arthur.',
        x: -236.6,
        z: -911.1,
        headingDeg: 286.7,
        moodHint: 'day',
      },
      {
        id: 'mural-miss-van-st-laurent',
        titleEn: 'La Muse du Boulevard — MURAL Festival',
        titleFr: 'La Muse du Boulevard — Festival MURAL',
        address: '3579 Boul. Saint-Laurent',
        creator: 'Miss Van · MURAL Festival (2016)',
        descriptionEn:
          'Poetic figurative mural draped in deep twilight teal, silk ribbons, and botanical peonies overlooking the lively cafés and boutiques of La Main.',
        descriptionFr:
          'Murale figurative poétique aux teintes de sarcelle crépusculaire, rubans de soie et pivoines surplombant les cafés et boutiques de La Main.',
        x: -296.4,
        z: -949.9,
        headingDeg: 320.9,
        moodHint: 'golden',
      },
      {
        id: 'mural-envol-duluth',
        titleEn: 'L’Envol Boréal — Saint-Laurent & Duluth',
        titleFr: 'L’Envol boréal — Saint-Laurent et Duluth',
        address: '4050 Boul. Saint-Laurent',
        creator: 'MURAL Festival Collective',
        descriptionEn:
          'Expressive Québec automatiste-inspired impasto mosaic rising above the brick facades near Avenue Duluth, celebrating boreal autumn color and movement.',
        descriptionFr:
          'Mosaïque picturale inspirée des automatistes québécois s’élevant au-dessus des façades de brique près de l’avenue Duluth, célébrant les couleurs boréales d’automne.',
        x: -900.9,
        z: -1252.5,
        headingDeg: 346.3,
        moodHint: 'day',
      },
      {
        id: 'mural-harmonie-rachel',
        titleEn: 'Harmonie de la Main — Saint-Laurent & Rachel',
        titleFr: 'Harmonie de La Main — Saint-Laurent et Rachel',
        address: '4200 Boul. Saint-Laurent',
        creator: 'MURAL Festival Montréal',
        descriptionEn:
          'Nocturnal cobalt and antique-gold musical composition anchoring the northern edge of the MURAL Festival strip toward Avenue du Mont-Royal.',
        descriptionFr:
          'Composition musicale nocturne bleu cobalt et or ancien marquant le secteur nord du parcours du festival MURAL vers l’avenue du Mont-Royal.',
        x: -1082.0,
        z: -1475.0,
        headingDeg: 231.6,
        moodHint: 'golden',
      },
      {
        id: 'mural-damier-sullivan',
        titleEn: 'Damier — Hommage à Françoise Sullivan',
        titleFr: 'Damier — Hommage à Françoise Sullivan',
        address: '801 Rue Sainte-Catherine Est',
        creator: 'MU Montréal & Françoise Sullivan (2023)',
        descriptionEn:
          'Luminous chromatic checkerboard mural honoring Québec multidisciplinary pioneer Françoise Sullivan and the Refus global heritage in the Quartier Latin.',
        descriptionFr:
          'Murale chromatique lumineuse rendant hommage à la pionnière multidisciplinaire québécoise Françoise Sullivan et à l’héritage du Refus global dans le Quartier latin.',
        x: 439.4,
        z: -992.3,
        headingDeg: 67.9,
        moodHint: 'day',
      },
    ],
  },
  {
    id: 'mount-royal',
    number: '02',
    titleEn: 'Mount Royal Overlook & Landmarks',
    titleFr: 'Belvédère et repères du Mont-Royal',
    subtitleEn: 'Frederick Law Olmsted’s mountain park, Beaux-Arts Chalet & illuminated Cross',
    subtitleFr: 'Le parc conçu par Frederick Law Olmsted, le Chalet Beaux-Arts et la Croix illuminée',
    entries: [
      {
        id: 'mr-belvedere-kondiaronk',
        titleEn: 'Kondiaronk Belvedere',
        titleFr: 'Belvédère Kondiaronk',
        address: '1196 Voie Camillien-Houde',
        creator: 'Aristide Beaugrand-Champagne (1906)',
        descriptionEn:
          'Semicircular dressed-limestone terrace with classical stone balustrades framing Montréal’s quintessential panoramic view of Place Ville Marie, downtown spires, and the St. Lawrence River.',
        descriptionFr:
          'Terrasse semi-circulaire en pierre calcaire à balustrades classiques offrant la vue panoramique emblématique sur la Place Ville Marie, le centre-ville et le fleuve Saint-Laurent.',
        x: -1446.3,
        z: 194.9,
        headingDeg: 115.4,
        moodHint: 'golden',
      },
      {
        id: 'mr-chalet',
        titleEn: 'Chalet du Mont-Royal',
        titleFr: 'Chalet du Mont-Royal',
        address: '1196 Voie Camillien-Houde',
        creator: 'Aristide Beaugrand-Champagne (1932)',
        descriptionEn:
          'French Beaux-Arts limestone pavilion crowned by a steep hipped slate roof and arched loggia opening directly onto the Kondiaronk esplanade.',
        descriptionFr:
          'Pavillon Beaux-Arts en pierre calcaire coiffé d’un toit en ardoise et bordé d’une loggia à arcades s’ouvrant directement sur l’esplanade Kondiaronk.',
        x: -1491.4,
        z: 173.5,
        headingDeg: 295.4,
        moodHint: 'golden',
      },
      {
        id: 'mr-cross',
        titleEn: 'Mount Royal Cross',
        titleFr: 'Croix du mont Royal',
        address: 'Sommet du Mont-Royal',
        creator: 'Société Saint-Jean-Baptiste (1924)',
        descriptionEn:
          'Thirty-one-metre open-lattice galvanized steel cross crowning the summit of Mount Royal, commemorating the wooden cross erected by Paul de Chomedey de Maisonneuve in 1643.',
        descriptionFr:
          'Croix en treillis d’acier galvanisé de 31 mètres couronnant le sommet du mont Royal en mémoire de la croix de bois érigée par Paul de Chomedey de Maisonneuve en 1643.',
        x: -1497.8,
        z: -402.0,
        headingDeg: 303.8,
        moodHint: 'blue-hour',
      },
      {
        id: 'mr-olmsted-trail',
        titleEn: 'Chemin Olmsted Scenic Trail',
        titleFr: 'Chemin Olmsted',
        address: 'Parc du Mont-Royal · Chemin Olmsted',
        creator: 'Frederick Law Olmsted (1876)',
        descriptionEn:
          'Gently graded winding carriage path designed by Central Park’s creator so cyclists and strollers can ascend through maple groves to dramatic overlooks above the city.',
        descriptionFr:
          'Sentier sinueux à pente douce dessiné par le créateur de Central Park pour grimper à travers les érables jusqu’aux belvédères surplombant la métropole.',
        x: -1105.7,
        z: -879.3,
        headingDeg: 139.6,
        spotId: 'mount-royal',
        moodHint: 'golden',
      },
    ],
  },
  {
    id: 'churches',
    number: '03',
    titleEn: 'Notre-Dame & Churches',
    titleFr: 'Notre-Dame et églises',
    subtitleEn: 'The City of a Hundred Steeples — Neo-Gothic limestone, copper domes & sacred heritage',
    subtitleFr: 'La ville aux cent clochers — pierre grise néogothique, dômes de cuivre et patrimoine',
    entries: [
      {
        id: 'church-notre-dame',
        titleEn: 'Notre-Dame Basilica of Montréal',
        titleFr: 'Basilique Notre-Dame de Montréal',
        address: '110 Rue Notre-Dame Ouest · Place d’Armes',
        creator: 'James O’Donnell & Victor Bourgeau (1829)',
        descriptionEn:
          'Masterpiece of Gothic Revival architecture facing Place d’Armes, defined by twin 69-metre limestone towers (Persévérance & Tempérance), triple pointed-arch portals, and a carved rose window.',
        descriptionFr:
          'Chef-d’œuvre néogothique face à la place d’Armes, reconnu pour ses deux tours de 69 mètres (Persévérance et Tempérance), son triple portail en ogive et sa rosace sculptée.',
        x: 820.0,
        z: 4.0,
        headingDeg: 119.9,
        spotId: 'notre-dame',
        moodHint: 'golden',
      },
      {
        id: 'church-mary-queen',
        titleEn: 'Mary, Queen of the World Cathedral',
        titleFr: 'Cathédrale Marie-Reine-du-Monde',
        address: '1085 Rue de la Cathédrale',
        creator: 'Victor Bourgeau & Joseph Michaud (1894)',
        descriptionEn:
          'One-third-scale homage to St. Peter’s Basilica in Rome crowned by a 77-metre verdigris copper dome and monumental portico statues facing Place du Canada.',
        descriptionFr:
          'Réplique au tiers de la basilique Saint-Pierre de Rome surmontée d’un dôme en cuivre vert-de-gris de 77 mètres et de statues monumentales face à la place du Canada.',
        x: -84.8,
        z: 578.7,
        headingDeg: 136.7,
        moodHint: 'day',
      },
      {
        id: 'church-st-patricks',
        titleEn: 'St. Patrick’s Basilica',
        titleFr: 'Basilique Saint-Patrick',
        address: '460 Boul. René-Lévesque Ouest',
        creator: 'Pierre-Louis Morin & Félix Martin (1847)',
        descriptionEn:
          'Historic Gothic Revival church of Montréal’s Irish community with a soaring 69-metre emerald-copper spire and limestone clock tower framed by downtown skyscrapers.',
        descriptionFr:
          'Église néogothique historique de la communauté irlandaise montréalaise, dotée d’une flèche en cuivre émeraude de 69 mètres et d’un clocher à horloge au cœur du centre-ville.',
        x: 155.4,
        z: 171.9,
        headingDeg: 82.1,
        moodHint: 'golden',
      },
      {
        id: 'church-christ-church',
        titleEn: 'Christ Church Cathedral',
        titleFr: 'Cathédrale Christ Church',
        address: '635 Rue Sainte-Catherine Ouest',
        creator: 'Frank Wills & Thomas Seaton Scott (1859)',
        descriptionEn:
          'Delicate English Neo-Gothic Anglican cathedral whose 70-metre verdigris needle spire rises gracefully beside modern glass towers along Rue Sainte-Catherine.',
        descriptionFr:
          'Élégante cathédrale anglicane néogothique dont la fine flèche vert-de-gris de 70 mètres s’élève au milieu des tours vitrées de la rue Sainte-Catherine.',
        x: -133.0,
        z: 193.0,
        headingDeg: 328.2,
        moodHint: 'day',
      },
      {
        id: 'church-oratory',
        titleEn: 'Saint Joseph’s Oratory of Mount Royal',
        titleFr: 'Oratoire Saint-Joseph du Mont-Royal',
        address: '3800 Chemin Queen-Mary',
        creator: 'Dalbé Viau, Alphonse Venne & Dom Paul Bellot (1904–1967)',
        descriptionEn:
          'Canada’s largest church, perched high on Mount Royal’s western flank with one of the world’s largest Renaissance-Revival copper domes visible across the island.',
        descriptionFr:
          'La plus grande église du Canada, juchée sur le versant ouest du mont Royal et coiffée de l’un des plus vastes dômes de cuivre au monde, visible à des kilomètres.',
        x: -3370.1,
        z: 1325.7,
        headingDeg: 253.4,
        moodHint: 'golden',
      },
    ],
  },
  {
    id: 'downtown-esplanade',
    number: '04',
    titleEn: 'Esplanade Tranquille & Downtown',
    titleFr: 'Esplanade Tranquille et centre-ville',
    subtitleEn: 'The Ring at PVM, McGill & Concordia campuses, skating & Sainte-Catherine retail',
    subtitleFr: 'L’Anneau à la PVM, campus McGill et Concordia, patinoire et rue Sainte-Catherine',
    entries: [
      {
        id: 'dt-the-ring',
        titleEn: 'The Ring (L’Anneau) at Place Ville Marie',
        titleFr: 'L’Anneau — Esplanade Place Ville Marie',
        address: '1 Place Ville Marie · Av. McGill College',
        creator: 'Claude Cormier + Associés (2022)',
        descriptionEn:
          'Thirty-metre brushed stainless-steel architectural ring suspended above the stepped Esplanade Place Ville Marie, perfectly aligned along the Avenue McGill College sightline from Mount Royal.',
        descriptionFr:
          'Anneau architectural en acier inoxydable brossé de 30 mètres suspendu au-dessus de l’esplanade Place Ville Marie, parfaitement aligné dans l’axe de l’avenue McGill College.',
        x: -242.0,
        z: 332.0,
        headingDeg: 123.7,
        moodHint: 'blue-hour',
      },
      {
        id: 'dt-mcgill-roddick',
        titleEn: 'McGill University & Roddick Gates',
        titleFr: 'Université McGill et portail Roddick',
        address: '845 Rue Sherbrooke Ouest',
        creator: 'Grégoire & Roddick · John Ostell (1821 / 1925)',
        descriptionEn:
          'Curved limestone clock-and-bell gates opening onto tree-lined McGill College Avenue, Lower Field lawns, and the 1843 neoclassical greystone Arts Building.',
        descriptionFr:
          'Portail courbe en pierre calcaire orné d’une horloge et de cloches ouvrant sur le campus verdoyant de McGill et le pavillon des Arts néoclassique de 1843.',
        x: -515.9,
        z: 143.7,
        headingDeg: 304.3,
        spotId: 'mcgill',
        moodHint: 'golden',
      },
      {
        id: 'dt-esplanade-tranquille',
        titleEn: 'Esplanade Tranquille & Place des Arts',
        titleFr: 'Esplanade Tranquille et Place des Arts',
        address: '1442 Rue Clark · Rue Sainte-Catherine Ouest',
        creator: 'Les architectes FABG (2022)',
        descriptionEn:
          'Year-round civic plaza in the Quartier des Spectacles featuring a 1,500 m² refrigerated outdoor skating rink, crisp white architectural pavilion, and warm timber Café Tranquille.',
        descriptionFr:
          'Place publique quatre saisons du Quartier des spectacles réunissant une patinoire réfrigérée de 1 500 m², un pavillon blanc épuré et le chaleureux Café Tranquille.',
        x: 72.3,
        z: -227.6,
        headingDeg: 32.4,
        moodHint: 'blue-hour',
      },
      {
        id: 'dt-centre-eaton',
        titleEn: 'Centre Eaton de Montréal',
        titleFr: 'Centre Eaton de Montréal',
        address: '705 Rue Sainte-Catherine Ouest',
        creator: 'Ivanhoé Cambridge · Lemay (1990 / 2020)',
        descriptionEn:
          'Flagship downtown gallery and underground RÉSO hub along bustling Rue Sainte-Catherine, uniting light Montréal limestone with sleek dark-blue curtain-wall glass.',
        descriptionFr:
          'Galerie phare du centre-ville et carrefour du RÉSO souterrain sur la rue Sainte-Catherine, alliant pierre calcaire claire et murs-rideaux de verre bleu profond.',
        x: -206.6,
        z: 357.4,
        headingDeg: 326.2,
        moodHint: 'day',
      },
      {
        id: 'dt-concordia',
        titleEn: 'Concordia University · Hall, EV & JMSB',
        titleFr: 'Université Concordia · Pavillons H, EV et MB',
        address: '1455 Boul. De Maisonneuve Ouest',
        creator: 'Ross, Fish, Duschenes & Barrett / KPMB (1966–2009)',
        descriptionEn:
          'Vibrant Guy-Concordia urban campus anchored by the modernist waffle-grid Henry F. Hall Building, glass EV engineering pavilion, John Molson School of Business, and lively student cafés.',
        descriptionFr:
          'Campus urbain animé de Guy-Concordia articulé autour du pavillon moderniste Henry-F.-Hall, du pavillon vitré EV, de l’école John-Molson et des cafés étudiants.',
        x: -831.4,
        z: 919.8,
        headingDeg: 343.1,
        moodHint: 'day',
      },
    ],
  },
  {
    id: 'old-montreal-waterfront',
    number: '05',
    titleEn: 'Old Montréal & Waterfront',
    titleFr: 'Vieux-Montréal et bord de l’eau',
    subtitleEn: 'Cobblestone Saint-Paul, Old Port piers, Lachine Canal & Expo 67 icons',
    subtitleFr: 'Rue Saint-Paul pavée, quais du Vieux-Port, canal de Lachine et icônes d’Expo 67',
    entries: [
      {
        id: 'wm-grande-roue',
        titleEn: 'La Grande Roue de Montréal',
        titleFr: 'La Grande Roue de Montréal',
        address: '362 Rue de la Commune Est · Bassin Bonsecours',
        creator: 'Dutch Wheels (2017)',
        descriptionEn:
          'Canada’s tallest observation wheel rising 60 metres from a water-surrounded island pier in Bassin Bonsecours, linked to the promenade by a timber pedestrian footbridge.',
        descriptionFr:
          'La plus grande roue d’observation au Canada, haute de 60 mètres sur son îlot du bassin Bonsecours, reliée à la promenade par une passerelle piétonne en bois.',
        x: 1416.0,
        z: -380.0,
        headingDeg: 108.0,
        spotId: 'la-grande-roue',
        moodHint: 'blue-hour',
      },
      {
        id: 'wm-science-centre',
        titleEn: 'Montréal Science Centre & IMAX®TELUS',
        titleFr: 'Centre des sciences & Cinéma IMAX®TELUS',
        address: '2 Rue de la Commune Ouest · Quai King-Edward',
        creator: 'Old Port of Montréal (2000)',
        descriptionEn:
          'Interactive science pavilion and giant-screen IMAX®TELUS theatre stretching along Quai King-Edward with sweeping harbor views toward Habitat 67 and Île Sainte-Hélène.',
        descriptionFr:
          'Pavillon scientifique interactif et cinéma IMAX®TELUS longeant le quai King-Edward avec vue panoramique sur le port, Habitat 67 et l’île Sainte-Hélène.',
        x: 1215.2,
        z: 21.4,
        headingDeg: 90.6,
        moodHint: 'golden',
      },
      {
        id: 'wm-clock-tower',
        titleEn: 'Clock Tower & Clock Tower Beach',
        titleFr: 'Tour de l’Horloge et Plage de l’Horloge',
        address: '1 Rue du Quai de l’Horloge',
        creator: 'Paul Leclaire (1922)',
        descriptionEn:
          'Forty-five-metre white maritime memorial clock tower standing guard at the eastern entrance to the Old Port beside golden sand and bright-blue parasols.',
        descriptionFr:
          'Tour commémorative maritime blanche de 45 mètres veillant à l’entrée est du Vieux-Port, bordée par le sable doré et les parasols bleu vif de la plage de l’Horloge.',
        x: 1668.0,
        z: -685.0,
        headingDeg: 29.1,
        moodHint: 'golden',
      },
      {
        id: 'wm-rue-saint-paul',
        titleEn: 'Rue Saint-Paul & Place Jacques-Cartier',
        titleFr: 'Rue Saint-Paul et place Jacques-Cartier',
        address: 'Rue Saint-Paul Est · Vieux-Montréal',
        creator: 'François Dollier de Casson (1672)',
        descriptionEn:
          'Montréal’s oldest commercial street, paved in cobblestones and lined with 18th- and 19th-century greystone facades, galleries, patisseries, and lively sidewalk terraces.',
        descriptionFr:
          'Plus ancienne artère commerciale de Montréal, pavée de pierre et bordée de façades en pierre grise des XVIIIe et XIXe siècles, galeries, pâtisseries et terrasses.',
        x: 1174.4,
        z: -185.8,
        headingDeg: 210.0,
        spotId: 'old-montreal',
        moodHint: 'golden',
      },
      {
        id: 'wm-lachine-canal',
        titleEn: 'Lachine Canal Bike Path',
        titleFr: 'Piste cyclable du canal de Lachine',
        address: 'Canal de Lachine · Griffintown',
        creator: 'John Richardson & Parks Canada (1825)',
        descriptionEn:
          'Historic industrial waterway transformed into Montréal’s signature waterfront cycling parkway lined with stone lock walls, kayaks, emerald lawns, and heritage brick mills.',
        descriptionFr:
          'Voie navigable historique transformée en piste cyclable riveraine emblématique bordée d’écluses en pierre, kayaks, pelouses verdoyantes et anciens moulins de brique.',
        x: 690.4,
        z: 1695.7,
        headingDeg: 53.45,
        spotId: 'lachine-canal',
        moodHint: 'golden',
      },
      {
        id: 'wm-habitat-67',
        titleEn: 'Habitat 67',
        titleFr: 'Habitat 67',
        address: '2600 Avenue Pierre-Dupuy · Cité du Havre',
        creator: 'Moshe Safdie · Expo 67 (1967)',
        descriptionEn:
          'Visionary Expo 67 modular housing landmark composed of 354 stacked precast concrete volumes and sky-garden terraces overlooking the St. Lawrence River.',
        descriptionFr:
          'Complexe résidentiel visionnaire d’Expo 67 composé de 354 modules préfabriqués empilés et de terrasses-jardins suspendues face au fleuve Saint-Laurent.',
        x: 1265.0,
        z: 95.0,
        headingDeg: 125.1,
        moodHint: 'golden',
        photoUrl: './data/landmark-photos/habitat-67.jpg',
      },
      {
        id: 'wm-city-hall',
        titleEn: 'Montréal City Hall (Hôtel de Ville)',
        titleFr: 'Hôtel de Ville de Montréal',
        address: '275 Rue Notre-Dame Est',
        creator: 'Henri-Maurice Perrault & Alexander Cowper Hutchison (1878 / 1926)',
        descriptionEn:
          'Grand Second Empire French limestone civic palace overlooking Place Jacques-Cartier, topped with slate mansard roofs, dormers, ceremonial balcony, and bronze clock campanile.',
        descriptionFr:
          'Majestueux édifice Second Empire en pierre calcaire surplombant la place Jacques-Cartier, coiffé de toits mansardés en ardoise, lucarnes, balcon d’honneur et campanile de bronze.',
        x: 1081.2,
        z: -400.5,
        headingDeg: 0,
        moodHint: 'golden',
        photoUrl: './data/landmark-photos/city-hall.jpg',
      },
      {
        id: 'wm-chateau-ramezay',
        titleEn: 'Château Ramezay',
        titleFr: 'Château Ramezay',
        address: '280 Rue Notre-Dame Est',
        creator: 'Claude de Ramezay (1705)',
        descriptionEn:
          'Historic French Regime fieldstone manor framed by crimson-red wooden shutters, steep grey gabled roof with dormers, stone chimneys, and rounded corner turret.',
        descriptionFr:
          'Manoir historique du Régime français en pierre des champs, reconnaissable à ses volets rouge cramoisi, son toit gris à lucarnes, ses cheminées et sa tourelle d’angle.',
        x: 1157.1,
        z: -399.5,
        headingDeg: 0,
        moodHint: 'day',
        photoUrl: './data/landmark-photos/chateau-ramezay.jpg',
      },
    ],
  },
  {
    id: 'downtown',
    number: '06',
    titleEn: 'Grand Heritage & Arena Icons',
    titleFr: 'Joyaux patrimoniaux et Centre Bell',
    subtitleEn: 'Sun Life Beaux-Arts, Windsor Station, Bell Centre & Montreal Museum of Fine Arts',
    subtitleFr: 'Édifice Sun Life, Gare Windsor, Centre Bell et Musée des beaux-arts de Montréal',
    entries: [
      {
        id: 'hg-sun-life',
        titleEn: 'Sun Life Building',
        titleFr: 'Édifice Sun Life',
        address: '1155 Rue Metcalfe',
        creator: 'Darling & Pearson (1931)',
        descriptionEn:
          'Monumental pale Stanstead granite Beaux-Arts fortress facing Dorchester Square with three symmetrical setback tiers and a giant-order Corinthian colonnade.',
        descriptionFr:
          'Monumental édifice Beaux-Arts en granit clair de Stanstead face au square Dorchester, doté de retraits symétriques à trois niveaux et d’une colonnade corinthienne.',
        x: -171.4,
        z: 486.0,
        headingDeg: 180,
        moodHint: 'golden',
        photoUrl: './data/landmark-photos/sun-life.jpg',
      },
      {
        id: 'hg-windsor-station',
        titleEn: 'Windsor Station',
        titleFr: 'Gare Windsor',
        address: '1100 Av. des Canadiens-de-Montréal',
        creator: 'Bruce Price (1889)',
        descriptionEn:
          'Richardsonian Romanesque Canadian Pacific railway terminus built from rusticated Montreal greystone with round conical copper turrets, arched portico, and clock tower.',
        descriptionFr:
          'Ancienne gare du Canadien Pacifique de style roman richardsonien en pierre grise rustiquée, avec tourelles coniques en cuivre, portique à arcades et tour d’horloge.',
        x: -51.6,
        z: 798.0,
        headingDeg: 180,
        moodHint: 'blue-hour',
        photoUrl: './data/landmark-photos/windsor-station.jpg',
      },
      {
        id: 'hg-bell-centre',
        titleEn: 'Bell Centre (Centre Bell)',
        titleFr: 'Centre Bell',
        address: '1909 Av. des Canadiens-de-Montréal',
        creator: 'Lemay & associés (1996)',
        descriptionEn:
          'Iconic home of the Montreal Canadiens pairing terracotta-brick podium bays, a sweeping glazed corner rotunda, dark louver penthouse, and backlit Centre Bell marquee.',
        descriptionFr:
          'Domicile emblématique des Canadiens de Montréal mêlant brique terre cuite, rotonde vitrée d’angle, persiennes anthracite et enseigne lumineuse Centre Bell.',
        x: -93.8,
        z: 936.0,
        headingDeg: 180,
        moodHint: 'night',
        photoUrl: './data/landmark-photos/bell-centre.jpg',
      },
      {
        id: 'hg-mbam',
        titleEn: 'Montreal Museum of Fine Arts (MBAM)',
        titleFr: 'Musée des beaux-arts de Montréal (MBAM)',
        address: '1379 Rue Sherbrooke Ouest',
        creator: 'Edward & William Sutherland Maxwell (1912)',
        descriptionEn:
          'White Vermont marble Hornstein Pavilion on Rue Sherbrooke Ouest featuring a flat cornice parapet, four fluted Ionic columns, three arched walnut doors, and grand granite stairs.',
        descriptionFr:
          'Pavillon Hornstein en marbre blanc du Vermont sur la rue Sherbrooke Ouest, orné d’une corniche plate, de quatre colonnes ioniques cannelées, de trois portes cintrées et d’un grand escalier.',
        x: -949.4,
        z: 726.0,
        headingDeg: 0,
        moodHint: 'golden',
        photoUrl: './data/landmark-photos/mbam.jpg',
      },
    ],
  },
];

export const ALL_GUIDEBOOK_ENTRIES: readonly GuidebookEntry[] = GUIDEBOOK_CHAPTERS.flatMap(
  (chapter) => chapter.entries,
);

export function findGuidebookEntry(id: string): GuidebookEntry | undefined {
  return ALL_GUIDEBOOK_ENTRIES.find((entry) => entry.id === id);
}
