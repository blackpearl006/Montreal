import * as THREE from 'three';

export type ShopCategory = 'bakery' | 'cafe' | 'bistro' | 'bookshop' | 'florist' | 'epicerie' | 'records';

export interface HeroShopDef {
  id: string;
  nameFr: string;
  taglineEn: string;
  taglineFr: string;
  category: ShopCategory;
  neighborhoodEn: string;
  neighborhoodFr: string;
  /** Front-center sidewalk anchor facing the road along local +Z */
  x: number;
  z: number;
  rotY: number;
  awningHex: string;
  trimHex: string;
  chalkboardFr: string;
  chalkboardEn: string;
  /** Real OSM / curated status */
  isRealSpot?: boolean;
}

/**
 * 47 foundational handcrafted 3D enclosed "Look-Inside" French Montreal shops & bakeries
 * snapped cleanly along verified road sidewalks across Rue Sainte-Catherine Ouest,
 * Plateau Mont-Royal (Avenue du Mont-Royal Est), Old Montreal (Rue Saint-Paul Est &
 * Place Jacques-Cartier), and Boulevard Saint-Laurent / Concordia.
 */
const BASE_HERO_MONTREAL_SHOPS: readonly HeroShopDef[] = [
  // === RUE SAINTE-CATHERINE OUEST (Place des Arts, Complexe Desjardins, Eaton Centre & McGill: 16 shops) ===
  {
    id: 'shop-fournil-ste-cath',
    nameFr: 'Fournil Sainte-Catherine',
    taglineEn: 'Artisan sourdough & warm butter croissants since 1984',
    taglineFr: 'Pain au levain artisanal et croissants au beurre chauds',
    category: 'bakery',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -179.4,
    z: 276.0,
    rotY: -2.175,
    awningHex: '#8f2424',
    trimHex: '#2b241d',
    chalkboardFr: 'Croissants chauds · 2,75 $',
    chalkboardEn: 'Fresh croissants · $2.75',
  },
  {
    id: 'shop-patisserie-eaton',
    nameFr: 'Pâtisserie Rue Sainte-Catherine',
    taglineEn: 'Flaky mille-feuille & seasonal fruit tarts steps from Eaton Centre',
    taglineFr: 'Mille-feuilles croustillants et tartes aux fruits près du Centre Eaton',
    category: 'bakery',
    neighborhoodEn: 'Downtown · Eaton Centre',
    neighborhoodFr: 'Centre-ville · Centre Eaton',
    x: -175.6,
    z: 270.4,
    rotY: -2.175,
    awningHex: '#6b2338',
    trimHex: '#241e20',
    chalkboardFr: 'Mille-feuille & Macarons',
    chalkboardEn: 'Mille-feuille & Macarons',
  },
  {
    id: 'shop-boutique-maison-mode',
    nameFr: 'Atelier Mode Montréal',
    taglineEn: 'Tailored wool coats & Quebec independent fashion',
    taglineFr: 'Manteaux en laine et mode indépendante québécoise',
    category: 'bookshop',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -171.7,
    z: 264.8,
    rotY: -2.175,
    awningHex: '#1f2836',
    trimHex: '#1d2026',
    chalkboardFr: 'Prêt-à-porter montréalais',
    chalkboardEn: 'Montreal ready-to-wear',
  },
  {
    id: 'shop-chocolaterie-st-cath',
    nameFr: 'Chocolaterie Sainte-Catherine',
    taglineEn: 'Hand-tempered truffles, ganache & spiced hot cocoa',
    taglineFr: 'Truffes artisanales, ganache et chocolat chaud épicé',
    category: 'bakery',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -167.8,
    z: 259.2,
    rotY: -2.175,
    awningHex: '#4f2c1f',
    trimHex: '#261a14',
    chalkboardFr: 'Truffes à l’érable · 12 $',
    chalkboardEn: 'Maple truffles · $12',
  },
  {
    id: 'shop-au-pain-dore',
    nameFr: 'Boulangerie Au Pain Doré',
    taglineEn: 'Classic Montreal French bakery & espresso counter',
    taglineFr: 'Boulangerie montréalaise classique et comptoir espresso',
    category: 'bakery',
    neighborhoodEn: 'Downtown · McGill',
    neighborhoodFr: 'Centre-ville · McGill',
    x: -300.5,
    z: 449.2,
    rotY: -2.158,
    awningHex: '#1f4d3b',
    trimHex: '#33261b',
    chalkboardFr: 'Baguettes & Café filtre · 3,50 $',
    chalkboardEn: 'Baguettes & filter coffee · $3.50',
    isRealSpot: true,
  },
  {
    id: 'shop-librairie-indigo-mcgill',
    nameFr: 'Librairie du Centre',
    taglineEn: 'French & English literature, design books & stationery',
    taglineFr: 'Littérature franco-anglaise, livres de design et papeterie',
    category: 'bookshop',
    neighborhoodEn: 'Downtown · McGill',
    neighborhoodFr: 'Centre-ville · McGill',
    x: -296.6,
    z: 443.6,
    rotY: -2.158,
    awningHex: '#283d59',
    trimHex: '#1f242c',
    chalkboardFr: 'Romans québécois · Nouveautés',
    chalkboardEn: 'Quebec fiction · New arrivals',
  },
  {
    id: 'shop-pharmacie-mcgill',
    nameFr: 'Pharmacie & Apothicaire McGill',
    taglineEn: 'Heritage neighborhood apothecary & botanical soaps',
    taglineFr: 'Apothicaire de quartier et savons botaniques',
    category: 'epicerie',
    neighborhoodEn: 'Downtown · McGill',
    neighborhoodFr: 'Centre-ville · McGill',
    x: -292.9,
    z: 437.9,
    rotY: -2.158,
    awningHex: '#215743',
    trimHex: '#1e2925',
    chalkboardFr: 'Savons artisanaux & Tisanes',
    chalkboardEn: 'Artisan soaps & herbal teas',
  },
  {
    id: 'shop-disquaire-ste-cath',
    nameFr: 'Disquaire Sainte-Catherine',
    taglineEn: 'Quebec indie vinyl, jazz & listening bar',
    taglineFr: 'Vinyles indépendants québécois, jazz et écoute',
    category: 'records',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -402.2,
    z: 597.2,
    rotY: -2.175,
    awningHex: '#1d324d',
    trimHex: '#1e222b',
    chalkboardFr: 'Vinyles locaux · Jazz en soirée',
    chalkboardEn: 'Local vinyl · Evening jazz',
  },
  {
    id: 'shop-cafe-olimpico-dt',
    nameFr: 'Café Olimpico',
    taglineEn: 'Iconic Montreal Italian-style café & open-air terrace',
    taglineFr: 'Café montréalais mythique et espresso à l’italienne',
    category: 'cafe',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -109.8,
    z: 174.8,
    rotY: -2.17,
    awningHex: '#243a2e',
    trimHex: '#26201a',
    chalkboardFr: 'Espresso allongé · Cannoli',
    chalkboardEn: 'Espresso allongé · Cannoli',
    isRealSpot: true,
  },
  {
    id: 'shop-fleuriste-centre-ville',
    nameFr: 'Fleuriste Sainte-Catherine',
    taglineEn: 'Seasonal bouquets, dried lavender & potted plants',
    taglineFr: 'Bouquets de saison, lavande séchée et plantes en pot',
    category: 'florist',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -106.0,
    z: 169.2,
    rotY: -2.17,
    awningHex: '#823452',
    trimHex: '#2b1e23',
    chalkboardFr: 'Roses & Bouquets frais',
    chalkboardEn: 'Roses & fresh bouquets',
  },
  {
    id: 'shop-bistro-centre-eaton',
    nameFr: 'Bistro Le Quartier',
    taglineEn: 'French onion soup, steak frites & evening vin chaud',
    taglineFr: 'Soupe à l’oignon, steak frites et vin chaud en soirée',
    category: 'bistro',
    neighborhoodEn: 'Downtown · Ste-Catherine',
    neighborhoodFr: 'Centre-ville · Ste-Catherine',
    x: -102.2,
    z: 163.5,
    rotY: -2.17,
    awningHex: '#7a2520',
    trimHex: '#2a1d1b',
    chalkboardFr: 'Steak frites · Soupe gratinée',
    chalkboardEn: 'Steak frites · French onion soup',
  },
  {
    id: 'shop-creperie-arts',
    nameFr: 'Crêperie des Arts',
    taglineEn: 'Breton buckwheat galettes near Place des Arts',
    taglineFr: 'Galettes bretonnes près de la Place des Arts',
    category: 'bistro',
    neighborhoodEn: 'Quartier des Spectacles',
    neighborhoodFr: 'Quartier des Spectacles',
    x: -29.5,
    z: 51.9,
    rotY: -2.142,
    awningHex: '#9c4e1c',
    trimHex: '#2d2219',
    chalkboardFr: 'Crêpes au sirop d’érable · 9 $',
    chalkboardEn: 'Maple syrup crêpes · $9',
  },
  {
    id: 'shop-cafe-spectacles',
    nameFr: 'Brûlerie Place des Arts',
    taglineEn: 'Small-batch roasters serving cortados before showtime',
    taglineFr: 'Torréfaction artisanale avant le spectacle',
    category: 'cafe',
    neighborhoodEn: 'Place des Arts',
    neighborhoodFr: 'Place des Arts',
    x: -25.8,
    z: 46.2,
    rotY: -2.142,
    awningHex: '#2e4036',
    trimHex: '#23201c',
    chalkboardFr: 'Cortado & Brioche · 5,50 $',
    chalkboardEn: 'Cortado & brioche · $5.50',
  },
  {
    id: 'shop-disquaire-arts',
    nameFr: 'Disquaire du Festival',
    taglineEn: 'Jazz fest recordings, turntables & concert posters',
    taglineFr: 'Disques du festival de jazz, platines et affiches',
    category: 'records',
    neighborhoodEn: 'Place des Arts',
    neighborhoodFr: 'Place des Arts',
    x: -22.1,
    z: 40.5,
    rotY: -2.142,
    awningHex: '#1f2c4a',
    trimHex: '#1c1f29',
    chalkboardFr: 'Vinyles Jazz · Affiches',
    chalkboardEn: 'Jazz vinyl · Posters',
  },
  {
    id: 'shop-patisserie-mie-dor',
    nameFr: 'Pâtisserie La Mie d’Or',
    taglineEn: 'Fine French tarts, éclairs & morning brioche',
    taglineFr: 'Tartelettes, éclairs et brioches du matin',
    category: 'bakery',
    neighborhoodEn: 'Complexe Desjardins',
    neighborhoodFr: 'Complexe Desjardins',
    x: 172.3,
    z: -275.9,
    rotY: -2.12,
    awningHex: '#7c1f36',
    trimHex: '#2c2224',
    chalkboardFr: 'Éclairs pistache & Chocolatines',
    chalkboardEn: 'Pistachio éclairs & chocolatines',
  },
  {
    id: 'shop-bistro-erable',
    nameFr: 'Bistro L’Érable',
    taglineEn: 'Seasonal Quebec bistro right on Ste-Catherine Est',
    taglineFr: 'Bistro québécois de saison sur Ste-Catherine Est',
    category: 'bistro',
    neighborhoodEn: 'Quartier des Spectacles',
    neighborhoodFr: 'Quartier des Spectacles',
    x: 350.2,
    z: -562.5,
    rotY: -2.127,
    awningHex: '#274359',
    trimHex: '#21262d',
    chalkboardFr: 'Table d’hôte midi · 18 $',
    chalkboardEn: 'Lunch table d’hôte · $18',
  },

  // === PLATEAU MONT-ROYAL · AVENUE DU MONT-ROYAL EST (14 wall-to-wall indie shops) ===
  {
    id: 'shop-fromagerie-plateau',
    nameFr: 'Fromagerie Hamel',
    taglineEn: 'Iconic Montreal cheesemonger with aged Quebec Oka & terrines',
    taglineFr: 'Fromagerie emblématique, Oka affiné et terrines du terroir',
    category: 'epicerie',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -840.0,
    z: -2591.7,
    rotY: -2.151,
    awningHex: '#23594a',
    trimHex: '#222b28',
    chalkboardFr: 'Fromages d’ici · Plateau apéro',
    chalkboardEn: 'Quebec cheeses · Aperitif board',
    isRealSpot: true,
  },
  {
    id: 'shop-boulangerie-automne',
    nameFr: 'Boulangerie Automne',
    taglineEn: 'Acclaimed Plateau sourdough loaves & laminated viennoiserie',
    taglineFr: 'Pains au levain réputés et viennoiseries feuilletées du Plateau',
    category: 'bakery',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -836.3,
    z: -2597.4,
    rotY: -2.151,
    awningHex: '#8a3d1f',
    trimHex: '#2e1f17',
    chalkboardFr: 'Micha au levain · Kouign',
    chalkboardEn: 'Sourdough boule · Pastries',
    isRealSpot: true,
  },
  {
    id: 'shop-st-viateur-bagel',
    nameFr: 'St-Viateur Bagel',
    taglineEn: 'Wood-fired sesame Montreal bagels baked 24 hours a day',
    taglineFr: 'Bagels montréalais au sésame cuits au four à bois',
    category: 'bakery',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -832.6,
    z: -2603.1,
    rotY: -2.151,
    awningHex: '#942828',
    trimHex: '#2c1e1d',
    chalkboardFr: 'Bagels chauds au sésame!',
    chalkboardEn: 'Hot sesame bagels!',
    isRealSpot: true,
  },
  {
    id: 'shop-fairmount-bagel',
    nameFr: 'Fairmount Bagel',
    taglineEn: 'Legendary honey-boiled wood-oven bagels since 1919',
    taglineFr: 'Bagels légendaires bouillis au miel depuis 1919',
    category: 'bakery',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -828.9,
    z: -2608.8,
    rotY: -2.151,
    awningHex: '#1e3f66',
    trimHex: '#1c242e',
    chalkboardFr: 'Four à bois · Depuis 1919',
    chalkboardEn: 'Wood oven · Since 1919',
    isRealSpot: true,
  },
  {
    id: 'shop-cafe-myriade',
    nameFr: 'Café Myriade',
    taglineEn: 'Third-wave espresso bar & velvety flat whites',
    taglineFr: 'Bar espresso troisième vague et cafés de spécialité',
    category: 'cafe',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -825.1,
    z: -2614.5,
    rotY: -2.151,
    awningHex: '#25282c',
    trimHex: '#1d2023',
    chalkboardFr: 'Espresso · Latte avoine',
    chalkboardEn: 'Espresso · Oat latte',
    isRealSpot: true,
  },
  {
    id: 'shop-librairie-dq',
    nameFr: 'Librairie Drawn & Quarterly',
    taglineEn: 'Beloved indie bookstore, graphic novels & literary events',
    taglineFr: 'Librairie indépendante, bandes dessinées et rencontres littéraires',
    category: 'bookshop',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -821.4,
    z: -2620.2,
    rotY: -2.151,
    awningHex: '#2e5942',
    trimHex: '#202b24',
    chalkboardFr: 'BD · Romans · Poésie',
    chalkboardEn: 'Comics · Fiction · Poetry',
    isRealSpot: true,
  },
  {
    id: 'shop-fleuriste-mont-royal',
    nameFr: 'Fleuriste Mont-Royal',
    taglineEn: 'Wildflower bundles, cedar wreaths & sunlit plant studio',
    taglineFr: 'Bouquets champêtres, couronnes et atelier de plantes',
    category: 'florist',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -843.8,
    z: -2586.0,
    rotY: -2.151,
    awningHex: '#8a3958',
    trimHex: '#2b1e23',
    chalkboardFr: 'Fleurs coupées & Plantes',
    chalkboardEn: 'Cut flowers & houseplants',
  },
  {
    id: 'shop-kouign-amann',
    nameFr: 'Pâtisserie Kouign-Amann',
    taglineEn: 'Caramelized Breton pastry icon of the Plateau',
    taglineFr: 'La célèbre pâtisserie bretonne caramélisée du Plateau',
    category: 'bakery',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -889.9,
    z: -2516.0,
    rotY: -2.155,
    awningHex: '#a34a1a',
    trimHex: '#332016',
    chalkboardFr: 'Kouign-Amann tout chaud!',
    chalkboardEn: 'Warm Kouign-Amann!',
    isRealSpot: true,
  },
  {
    id: 'shop-friperie-plateau',
    nameFr: 'Friperie Plateau',
    taglineEn: 'Curated vintage wool coats, denim & Montreal retro finds',
    taglineFr: 'Manteaux vintage, denim et trouvailles rétro du Plateau',
    category: 'bookshop',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -886.2,
    z: -2521.7,
    rotY: -2.155,
    awningHex: '#634824',
    trimHex: '#2c2218',
    chalkboardFr: 'Vintage · Pièces uniques',
    chalkboardEn: 'Vintage · One-of-a-kind',
  },
  {
    id: 'shop-cafe-olimpico-mile-end',
    nameFr: 'Café Olimpico Mile End',
    taglineEn: 'Late-night espresso institution & neighborhood hangout',
    taglineFr: 'Institution espresso nocturne et rendez-vous de quartier',
    category: 'cafe',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -882.4,
    z: -2527.4,
    rotY: -2.155,
    awningHex: '#1f362b',
    trimHex: '#202621',
    chalkboardFr: 'Espresso · Caffè latte',
    chalkboardEn: 'Espresso · Caffè latte',
    isRealSpot: true,
  },
  {
    id: 'shop-bistro-lexpress',
    nameFr: "Bistro L'Express",
    taglineEn: 'Timeless Parisian bistro on the Plateau with classic tile floors',
    taglineFr: 'Bistro parisien intemporel et grand comptoir en zinc',
    category: 'bistro',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -878.7,
    z: -2533.0,
    rotY: -2.155,
    awningHex: '#691b22',
    trimHex: '#281819',
    chalkboardFr: 'Confit de canard · Vin nature',
    chalkboardEn: 'Duck confit · Natural wine',
    isRealSpot: true,
  },
  {
    id: 'shop-epicerie-latina',
    nameFr: 'Épicerie Latina',
    taglineEn: 'Fine European groceries, charcuterie & fresh produce',
    taglineFr: 'Épicerie fine européenne, charcuterie et produits frais',
    category: 'epicerie',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -874.9,
    z: -2538.7,
    rotY: -2.155,
    awningHex: '#2c5935',
    trimHex: '#1e2b21',
    chalkboardFr: 'Pâtes fraîches & Antipasti',
    chalkboardEn: 'Fresh pasta & antipasti',
    isRealSpot: true,
  },
  {
    id: 'shop-chocolaterie-plateau',
    nameFr: 'Chocolaterie Plateau',
    taglineEn: 'Bean-to-bar dark chocolate, pralines & spiced drinking cocoa',
    taglineFr: 'Chocolat noir artisanal, pralines et chocolat chaud',
    category: 'bakery',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -893.7,
    z: -2510.3,
    rotY: -2.155,
    awningHex: '#4f2a1d',
    trimHex: '#241712',
    chalkboardFr: 'Chocolats fins · Érable',
    chalkboardEn: 'Fine chocolate · Maple',
  },
  {
    id: 'shop-disquaire-atom-heart',
    nameFr: 'Disquaire Atom Heart',
    taglineEn: 'Iconic Plateau record store for electronic, indie & soul vinyl',
    taglineFr: 'Disquaire culte du Plateau : vinyles indie, électro et soul',
    category: 'records',
    neighborhoodEn: 'Plateau-Mont-Royal',
    neighborhoodFr: 'Plateau-Mont-Royal',
    x: -897.4,
    z: -2504.7,
    rotY: -2.155,
    awningHex: '#1f324d',
    trimHex: '#1c212b',
    chalkboardFr: 'Vinyles neufs & d’occasion',
    chalkboardEn: 'New & used vinyl',
    isRealSpot: true,
  },

  // === OLD MONTREAL · RUE SAINT-PAUL EST & PLACE JACQUES-CARTIER (10 shops) ===
  {
    id: 'shop-croissanterie-st-paul',
    nameFr: 'Maison Saint-Paul · Mode',
    taglineEn: 'European luxury fashion & coats on cobblestone Saint-Paul',
    taglineFr: 'Boutique de mode européenne de luxe sur la rue pavée Saint-Paul',
    category: 'bookshop',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1184.7,
    z: -237.2,
    rotY: 1.22,
    awningHex: '#1f232c',
    trimHex: '#201e1c',
    chalkboardFr: 'Collection Hiver · Luxe',
    chalkboardEn: 'Winter Luxury Collection',
  },
  {
    id: 'shop-cafe-st-paul',
    nameFr: 'Café de la Place',
    taglineEn: 'Cobblestone terrace café with croissants & café au lait',
    taglineFr: 'Café en terrasse sur les pavés, croissants et café au lait',
    category: 'cafe',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1182.3,
    z: -231.0,
    rotY: 1.22,
    awningHex: '#284537',
    trimHex: '#212622',
    chalkboardFr: 'Café au lait · Croissant',
    chalkboardEn: 'Café au lait · Croissant',
  },
  {
    id: 'shop-galerie-st-paul',
    nameFr: 'Galerie d’Art Saint-Paul',
    taglineEn: 'Quebec contemporary paintings, prints & bronze sculptures',
    taglineFr: 'Peintures québécoises contemporaines, gravures et sculptures',
    category: 'bookshop',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1173.0,
    z: -205.8,
    rotY: 1.22,
    awningHex: '#312f3d',
    trimHex: '#222126',
    chalkboardFr: 'Exposition automne · Art local',
    chalkboardEn: 'Autumn show · Local art',
  },
  {
    id: 'shop-bistro-jacques-cartier',
    nameFr: 'Bistro Jacques-Cartier',
    taglineEn: 'Candlelit Old Montreal bistro steps from the cobblestone square',
    taglineFr: 'Bistro chaleureux du Vieux-Montréal près de la place',
    category: 'bistro',
    neighborhoodEn: 'Place Jacques-Cartier',
    neighborhoodFr: 'Place Jacques-Cartier',
    x: 1170.7,
    z: -199.5,
    rotY: 1.22,
    awningHex: '#7d2028',
    trimHex: '#2a1c1d',
    chalkboardFr: 'Moules frites · Vin rouge',
    chalkboardEn: 'Moules frites · Red wine',
  },
  {
    id: 'shop-brulerie-vieux-port',
    nameFr: 'Joaillerie Royale · Montréal',
    taglineEn: 'Fine jewelry & European watchmaker steps from Place Jacques-Cartier',
    taglineFr: 'Haute joaillerie et horlogerie européenne près de la place Jacques-Cartier',
    category: 'bookshop',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1143.4,
    z: -148.2,
    rotY: 1.048,
    awningHex: '#162840',
    trimHex: '#1a2029',
    chalkboardFr: 'Bijoux fins · Cadeaux',
    chalkboardEn: 'Fine Jewelry · Gifts',
  },
  {
    id: 'shop-chocolaterie-jc',
    nameFr: 'Café & Chocolaterie Jacques-Cartier',
    taglineEn: 'Old Europe hot chocolate, maple pralines & espresso terrace',
    taglineFr: 'Chocolat chaud européen, pralines à l’érable et terrasse espresso',
    category: 'bakery',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1133.3,
    z: -130.8,
    rotY: 1.048,
    awningHex: '#4a2b20',
    trimHex: '#241813',
    chalkboardFr: 'Chocolat chaud érable · 5 $',
    chalkboardEn: 'Maple hot chocolate · $5',
  },
  {
    id: 'shop-patisserie-vieux-montreal',
    nameFr: 'Pâtisserie du Vieux-Port',
    taglineEn: 'Canele, lemon tarts & morning brioches near the river',
    taglineFr: 'Cannelés, tartes au citron et brioches près du fleuve',
    category: 'bakery',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1130.0,
    z: -125.0,
    rotY: 1.048,
    awningHex: '#8a4a24',
    trimHex: '#2e2018',
    chalkboardFr: 'Cannelés & Tarte citron',
    chalkboardEn: 'Cannelés & lemon tart',
  },
  {
    id: 'shop-librairie-st-paul',
    nameFr: 'Souvenirs du Vieux-Montréal',
    taglineEn: 'Quebec maple gifts, local art prints & festive ornaments',
    taglineFr: 'Cadeaux à l’érable, affiches locales et ornements des fêtes',
    category: 'bookshop',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1109.8,
    z: -86.1,
    rotY: 1.132,
    awningHex: '#7d2020',
    trimHex: '#29221c',
    chalkboardFr: 'Cadeaux & Sirop d’érable',
    chalkboardEn: 'Gifts & Maple Syrup',
  },
  {
    id: 'shop-fleuriste-st-paul',
    nameFr: 'Fleuriste du Vieux-Montréal',
    taglineEn: 'European flower cart & botanical gifts along Rue Saint-Paul',
    taglineFr: 'Fleuriste de charme sur la rue Saint-Paul',
    category: 'florist',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1106.9,
    z: -80.1,
    rotY: 1.132,
    awningHex: '#78344b',
    trimHex: '#281d21',
    chalkboardFr: 'Pivoines & Bouquets d’automne',
    chalkboardEn: 'Peonies & autumn bouquets',
  },
  {
    id: 'shop-epicerie-vieux-port',
    nameFr: 'Épicerie Fine Saint-Paul',
    taglineEn: 'Maple syrup tins, Quebec ciders & artisanal preserves',
    taglineFr: 'Conserves à l’érable, cidres du Québec et produits fins',
    category: 'epicerie',
    neighborhoodEn: 'Old Montreal',
    neighborhoodFr: 'Vieux-Montréal',
    x: 1126.4,
    z: -118.8,
    rotY: 1.048,
    awningHex: '#294d3b',
    trimHex: '#1f2622',
    chalkboardFr: 'Sirop d’érable & Cidres',
    chalkboardEn: 'Maple syrup & ciders',
  },

  // === BOULEVARD SAINT-LAURENT & CONCORDIA (7 shops) ===
  {
    id: 'shop-fleuriste-st-laurent',
    nameFr: 'Fleuriste Saint-Laurent',
    taglineEn: 'Neighborhood florist & corner bouquet stand on the Main',
    taglineFr: 'Fleuriste de quartier sur le boulevard Saint-Laurent',
    category: 'florist',
    neighborhoodEn: 'Saint-Laurent · Main',
    neighborhoodFr: 'Saint-Laurent · La Main',
    x: -224.0,
    z: -914.3,
    rotY: -0.575,
    awningHex: '#8f3a5b',
    trimHex: '#2c1e24',
    chalkboardFr: 'Bouquets frais · Tulipes 12 $',
    chalkboardEn: 'Fresh bouquets · Tulips $12',
  },
  {
    id: 'shop-schwartzs-deli',
    nameFr: "Schwartz's Deli",
    taglineEn: 'World-famous Montreal smoked meat deli on the Main since 1928',
    taglineFr: 'La célèbre charcuterie montréalaise de viande fumée depuis 1928',
    category: 'bistro',
    neighborhoodEn: 'Saint-Laurent · Main',
    neighborhoodFr: 'Saint-Laurent · La Main',
    x: -229.6,
    z: -918.1,
    rotY: -0.575,
    awningHex: '#9e2620',
    trimHex: '#2b1b19',
    chalkboardFr: 'Viande fumée · Seigle · Cornichon',
    chalkboardEn: 'Smoked meat · Rye · Pickle',
    isRealSpot: true,
  },
  {
    id: 'shop-boulangerie-main',
    nameFr: 'Boulangerie de la Main',
    taglineEn: 'Crusty baguettes, babka & morning espresso on Saint-Laurent',
    taglineFr: 'Baguettes croustillantes, babka et espresso du matin',
    category: 'bakery',
    neighborhoodEn: 'Saint-Laurent · Main',
    neighborhoodFr: 'Saint-Laurent · La Main',
    x: -235.3,
    z: -921.8,
    rotY: -0.575,
    awningHex: '#7d4d1f',
    trimHex: '#2b2016',
    chalkboardFr: 'Babka chocolat & Baguettes',
    chalkboardEn: 'Chocolate babka & baguettes',
  },
  {
    id: 'shop-ramen-st-laurent',
    nameFr: 'Ramen & Bistro Saint-Laurent',
    taglineEn: 'Steaming tonkotsu broth & late-night noodles along the Main',
    taglineFr: 'Bouillon fumant et nouilles artisanales sur La Main',
    category: 'bistro',
    neighborhoodEn: 'Saint-Laurent · Main',
    neighborhoodFr: 'Saint-Laurent · La Main',
    x: -241.1,
    z: -925.5,
    rotY: -0.575,
    awningHex: '#212d3d',
    trimHex: '#1b2026',
    chalkboardFr: 'Ramen maison · Bouillon chaud',
    chalkboardEn: 'House ramen · Hot broth',
  },
  {
    id: 'shop-epicerie-concordia',
    nameFr: 'Épicerie Fine Concordia',
    taglineEn: 'Late-night student provisions, cheeses & espresso',
    taglineFr: 'Provisions étudiantes, fromages et espresso tardif',
    category: 'epicerie',
    neighborhoodEn: 'Concordia · Ste-Catherine',
    neighborhoodFr: 'Concordia · Ste-Catherine',
    x: -682.5,
    z: 1001.2,
    rotY: -2.193,
    awningHex: '#335c3a',
    trimHex: '#25261f',
    chalkboardFr: 'Sandwiches baguette · 7,50 $',
    chalkboardEn: 'Baguette sandwiches · $7.50',
  },
  {
    id: 'shop-copains-dabord',
    nameFr: 'Les Co’Pains d’Abord',
    taglineEn: 'Beloved Montreal neighborhood boulangerie & cakes',
    taglineFr: 'Boulangerie de quartier adorée et viennoiseries',
    category: 'bakery',
    neighborhoodEn: 'Concordia · Ste-Catherine',
    neighborhoodFr: 'Concordia · Ste-Catherine',
    x: -729.3,
    z: 1067.7,
    rotY: -2.178,
    awningHex: '#a36522',
    trimHex: '#342417',
    chalkboardFr: 'Pain campagne · Brioches',
    chalkboardEn: 'Country loaf · Brioches',
    isRealSpot: true,
  },
  {
    id: 'shop-cafe-etudiant',
    nameFr: 'Café de la Bibliothèque',
    taglineEn: 'Cozy study café between Hall & EV buildings',
    taglineFr: 'Café d’étude chaleureux entre les pavillons H et EV',
    category: 'cafe',
    neighborhoodEn: 'Concordia · Guy',
    neighborhoodFr: 'Concordia · Guy',
    x: -815.7,
    z: 1180.1,
    rotY: -2.257,
    awningHex: '#5c1f2e',
    trimHex: '#291e21',
    chalkboardFr: 'Spécial étudiant · Latte 4 $',
    chalkboardEn: 'Student special · Latte $4',
  },
];

interface FrenchShopArchetype {
  nameFr: string;
  taglineEn: string;
  taglineFr: string;
  category: ShopCategory;
  awningHex: string;
  trimHex: string;
  chalkboardFr: string;
  chalkboardEn: string;
}

/**
 * 24 curated repeating Montréal French storefront archetypes spanning all 12 classic
 * commercial types: Boulangerie, Pâtisserie, Café, Dépanneur, Librairie, Pharmacie,
 * Fleuriste, Bistro, Fromagerie, Boutique de souvenirs, Friperie, and Crèmerie.
 */
const CURATED_FRENCH_ARCHETYPES: readonly FrenchShopArchetype[] = [
  // 0: Boulangerie
  {
    nameFr: 'Boulangerie du Quartier',
    taglineEn: 'Crusty baguettes, pain de campagne & warm butter croissants',
    taglineFr: 'Baguettes croustillantes, pain de campagne et croissants chauds',
    category: 'bakery',
    awningHex: '#8f2424',
    trimHex: '#2b241d',
    chalkboardFr: 'Baguettes chaudes · 3,25 $',
    chalkboardEn: 'Warm baguettes · $3.25',
  },
  // 1: Pâtisserie
  {
    nameFr: 'Pâtisserie des Érables',
    taglineEn: 'Fine French tarts, éclairs & maple-glazed choux pastries',
    taglineFr: 'Tartelettes fines, éclairs et choux glacés à l’érable',
    category: 'bakery',
    awningHex: '#6b2338',
    trimHex: '#241e20',
    chalkboardFr: 'Tartes & Éclairs maison',
    chalkboardEn: 'House tarts & éclairs',
  },
  // 2: Café
  {
    nameFr: 'Café Boréal',
    taglineEn: 'Montréal third-wave espresso, cortados & sunny window counter',
    taglineFr: 'Espresso montréalais, cortados et comptoir ensoleillé',
    category: 'cafe',
    awningHex: '#243a2e',
    trimHex: '#23201c',
    chalkboardFr: 'Espresso · Cortado 4,25 $',
    chalkboardEn: 'Espresso · Cortado $4.25',
  },
  // 3: Dépanneur
  {
    nameFr: 'Dépanneur du Coin',
    taglineEn: 'Classic Montréal corner dépanneur with craft brews, milk & snacks',
    taglineFr: 'Dépanneur montréalais de quartier, bières locales et essentiels',
    category: 'epicerie',
    awningHex: '#1e3f66',
    trimHex: '#1c242e',
    chalkboardFr: 'Bières locales · Ouvert tard',
    chalkboardEn: 'Craft beers · Open late',
  },
  // 4: Librairie
  {
    nameFr: 'Librairie Francophone',
    taglineEn: 'Québec literature, essays, poetry & independent graphic novels',
    taglineFr: 'Littérature québécoise, essais, poésie et bandes dessinées',
    category: 'bookshop',
    awningHex: '#283d59',
    trimHex: '#1f242c',
    chalkboardFr: 'Romans d’ici · Coups de cœur',
    chalkboardEn: 'Québec novels · Staff picks',
  },
  // 5: Pharmacie
  {
    nameFr: 'Pharmacie du Quartier',
    taglineEn: 'Neighborhood pharmacy, botanical care & wellness essentials',
    taglineFr: 'Pharmacie de quartier, soins botaniques et essentiels santé',
    category: 'epicerie',
    awningHex: '#215743',
    trimHex: '#1e2925',
    chalkboardFr: 'Santé · Conseils & Soins',
    chalkboardEn: 'Health · Pharmacy & care',
  },
  // 6: Fleuriste
  {
    nameFr: 'Fleuriste La Pivoine',
    taglineEn: 'Fresh-cut seasonal bouquets, eucalyptus & terracotta planters',
    taglineFr: 'Bouquets frais de saison, eucalyptus et plantes en terre cuite',
    category: 'florist',
    awningHex: '#823452',
    trimHex: '#2b1e23',
    chalkboardFr: 'Pivoines & Bouquets du jour',
    chalkboardEn: 'Peonies & daily bouquets',
  },
  // 7: Bistro
  {
    nameFr: 'Bistro du Terroir',
    taglineEn: 'Québec seasonal plates, tartare, fries & lively wine counter',
    taglineFr: 'Cuisine du terroir québécois, tartare et comptoir à vins',
    category: 'bistro',
    awningHex: '#7a2520',
    trimHex: '#2a1d1b',
    chalkboardFr: 'Menu du midi · 19 $',
    chalkboardEn: 'Lunch special · $19',
  },
  // 8: Fromagerie
  {
    nameFr: 'Fromagerie du Terroir',
    taglineEn: 'Artisanal Québec cheeses, aged Oka, charcuterie & warm baguettes',
    taglineFr: 'Fromages fins du Québec, Oka affiné et charcuteries',
    category: 'epicerie',
    awningHex: '#23594a',
    trimHex: '#222b28',
    chalkboardFr: 'Fromages fins du Québec',
    chalkboardEn: 'Artisan Québec cheeses',
  },
  // 9: Boutique de souvenirs
  {
    nameFr: 'Boutique de Souvenirs',
    taglineEn: 'Pure maple syrup tins, Québec prints & handcrafted winter knits',
    taglineFr: 'Sirop d’érable pur, affiches montréalaises et artisanat d’ici',
    category: 'bookshop',
    awningHex: '#7d2020',
    trimHex: '#29221c',
    chalkboardFr: 'Sirop d’érable & Souvenirs',
    chalkboardEn: 'Maple syrup & Montreal gifts',
  },
  // 10: Friperie
  {
    nameFr: 'Friperie Vintage Montréal',
    taglineEn: 'Curated retro denim, wool coats & neighborhood vintage treasures',
    taglineFr: 'Denim rétro, manteaux de laine et trésors vintage montréalais',
    category: 'bookshop',
    awningHex: '#634824',
    trimHex: '#2c2218',
    chalkboardFr: 'Arrivages vintage · Friperie',
    chalkboardEn: 'Vintage arrivals · Thrift',
  },
  // 11: Crèmerie
  {
    nameFr: 'Crèmerie Glacée',
    taglineEn: 'Soft-serve dipped in dark chocolate, maple cones & fruit sorbets',
    taglineFr: 'Crème glacée molle enrobée, cornets à l’érable et sorbets',
    category: 'bakery',
    awningHex: '#9c4e1c',
    trimHex: '#2d2219',
    chalkboardFr: 'Cornets érable & Chocolat',
    chalkboardEn: 'Maple cones & dipped soft-serve',
  },
  // 12: Boulangerie #2
  {
    nameFr: 'Le Fournil Québécois',
    taglineEn: 'Hearth-baked sourdough, chocolatines & flaky almond croissants',
    taglineFr: 'Levain sur pierre, chocolatines et croissants aux amandes',
    category: 'bakery',
    awningHex: '#8a3d1f',
    trimHex: '#2e1f17',
    chalkboardFr: 'Chocolatines sorties du four',
    chalkboardEn: 'Oven-warm chocolatines',
  },
  // 13: Pâtisserie #2
  {
    nameFr: 'Pâtisserie Dorée',
    taglineEn: 'Mille-feuille, Paris-Brest, macarons & festive gift boxes',
    taglineFr: 'Mille-feuilles, Paris-Brest, macarons et boîtes cadeaux',
    category: 'bakery',
    awningHex: '#7c1f36',
    trimHex: '#2c2224',
    chalkboardFr: 'Macarons & Mille-feuilles',
    chalkboardEn: 'Macarons & Mille-feuille',
  },
  // 14: Café #2
  {
    nameFr: 'Café du Matin',
    taglineEn: 'Roastery-fresh filter coffee, oat lattes & flaky brioches',
    taglineFr: 'Café torréfié sur place, lattes à l’avoine et brioches',
    category: 'cafe',
    awningHex: '#2e4036',
    trimHex: '#23201c',
    chalkboardFr: 'Latte & Croissant · 6,50 $',
    chalkboardEn: 'Latte & croissant · $6.50',
  },
  // 15: Dépanneur #2
  {
    nameFr: 'Dépanneur Beau-Soir',
    taglineEn: 'Friendly late-night neighborhood dépanneur for groceries & sodas',
    taglineFr: 'Dépanneur de quartier ouvert tard, épicerie et breuvages',
    category: 'epicerie',
    awningHex: '#1f324d',
    trimHex: '#1c212b',
    chalkboardFr: 'Ouvert 7 jours · Épicerie',
    chalkboardEn: 'Open 7 days · Corner store',
  },
  // 16: Librairie #2
  {
    nameFr: 'Librairie des Lettres',
    taglineEn: 'Independent bookshop with art monographs, maps & fine stationery',
    taglineFr: 'Librairie indépendante, beaux livres, cartes et papeterie',
    category: 'bookshop',
    awningHex: '#2e5942',
    trimHex: '#202b24',
    chalkboardFr: 'Livres d’art & Papeterie',
    chalkboardEn: 'Art books & stationery',
  },
  // 17: Pharmacie #2
  {
    nameFr: 'Apothicaire Santé',
    taglineEn: 'Neighborhood apothecary, herbal remedies & artisanal Québec soaps',
    taglineFr: 'Apothicaire de quartier, tisanes et savons artisanaux du Québec',
    category: 'epicerie',
    awningHex: '#294d3b',
    trimHex: '#1f2622',
    chalkboardFr: 'Tisanes & Soins naturels',
    chalkboardEn: 'Herbal teas & natural care',
  },
  // 18: Fleuriste #2
  {
    nameFr: 'Atelier Floral Montréal',
    taglineEn: 'Botanical studio with wildflowers, dried grasses & orchids',
    taglineFr: 'Atelier floral, fleurs champêtres, bouquets séchés et orchidées',
    category: 'florist',
    awningHex: '#8a3958',
    trimHex: '#2b1e23',
    chalkboardFr: 'Fleurs fraîches & Plantes',
    chalkboardEn: 'Fresh flowers & plants',
  },
  // 19: Bistro #2
  {
    nameFr: 'Brasserie Montréalaise',
    taglineEn: 'Bustling zinc-bar brasserie serving steak frites & local ales',
    taglineFr: 'Brasserie animée au comptoir en zinc, steak frites et bières d’ici',
    category: 'bistro',
    awningHex: '#691b22',
    trimHex: '#281819',
    chalkboardFr: 'Steak frites · 5 à 7',
    chalkboardEn: 'Steak frites · Happy hour',
  },
  // 20: Fromagerie #2
  {
    nameFr: 'Fromagerie & Charcuterie',
    taglineEn: 'Fine Québec farmstead cheeses, duck rillettes & cider pairings',
    taglineFr: 'Fromages fermiers du Québec, rillettes et cidres du terroir',
    category: 'epicerie',
    awningHex: '#2c5935',
    trimHex: '#1e2b21',
    chalkboardFr: 'Plateaux apéro · Terroir',
    chalkboardEn: 'Aperitif boards · Local',
  },
  // 21: Boutique de souvenirs #2
  {
    nameFr: 'Trésors d’Érable',
    taglineEn: 'Artisanal maple butter, ice cider gifts & Old Montréal lithographs',
    taglineFr: 'Beurre d’érable artisanal, cadeaux du terroir et gravures',
    category: 'bookshop',
    awningHex: '#162840',
    trimHex: '#1a2029',
    chalkboardFr: 'Beurre d’érable & Cadeaux',
    chalkboardEn: 'Maple butter & artisan gifts',
  },
  // 22: Friperie #2
  {
    nameFr: 'Friperie du Mile End',
    taglineEn: 'Curated vintage jackets, scarves & classic Montréal street style',
    taglineFr: 'Vestes vintage, foulards et trouvailles rétro du quartier',
    category: 'bookshop',
    awningHex: '#4f2a1d',
    trimHex: '#241712',
    chalkboardFr: 'Mode vintage · Pièces rares',
    chalkboardEn: 'Vintage fashion · Rare finds',
  },
  // 23: Crèmerie #2
  {
    nameFr: 'Crèmerie à l’Érable',
    taglineEn: 'Small-batch Québec maple gelato, berry sorbets & waffle cones',
    taglineFr: 'Gelato à l’érable du Québec, sorbets aux petits fruits et cornets',
    category: 'bakery',
    awningHex: '#a36522',
    trimHex: '#342417',
    chalkboardFr: 'Gelato érable & Bleuets',
    chalkboardEn: 'Maple & blueberry gelato',
  },
];

const COMMERCIAL_NEIGHBORHOODS: readonly [en: string, fr: string][] = [
  ['Downtown · Ste-Catherine', 'Centre-ville · Ste-Catherine'], // 0
  ['Quartier des Spectacles', 'Quartier des Spectacles'], // 1
  ['Saint-Laurent · Main', 'Saint-Laurent · La Main'], // 2
  ['Saint-Laurent · Plateau', 'Saint-Laurent · Plateau'], // 3
  ['Plateau-Mont-Royal', 'Plateau-Mont-Royal'], // 4
  ['Quartier Latin · St-Denis', 'Quartier Latin · St-Denis'], // 5
  ['Plateau · Rue Saint-Denis', 'Plateau · Rue Saint-Denis'], // 6
  ['Old Montreal', 'Vieux-Montréal'], // 7
  ['Griffintown · Notre-Dame', 'Griffintown · Notre-Dame'], // 8
  ['Concordia · Guy', 'Concordia · Guy'], // 9
];

/**
 * 126 ray-verified building-flush French storefronts lining Rue Sainte-Catherine,
 * Boul. Saint-Laurent, Av. du Mont-Royal, Rue Saint-Denis, Rue Saint-Paul,
 * Rue Notre-Dame Ouest, and Guy/Concordia — all strictly clear of roadways,
 * protected REV cycling tracks, STM Metro entrances, and landmark plazas.
 * Tuple: [id, archetypeIdx, neighborhoodIdx, x, z, rotY]
 */
const CONTINUOUS_STRIP_SPECS: readonly [string, number, number, number, number, number][] = [
  // Rue Sainte-Catherine Ouest & Est (Downtown · McGill · Place des Arts · Peel · Quartier des Spectacles)
  ['shop-sc-dt-01', 0, 0, -194.4, 296.7, -2.175],
  ['shop-sc-dt-02', 2, 0, -190.4, 291, -2.175],
  ['shop-sc-dt-03', 5, 0, -207.4, 279.2, 0.967],
  ['shop-sc-dt-04', 1, 0, -186.4, 285.2, -2.175],
  ['shop-sc-dt-05', 4, 0, -203.4, 273.4, 0.967],
  ['shop-sc-dt-06', 3, 0, -199.5, 267.7, 0.967],
  ['shop-sc-dt-07', 7, 0, -242.5, 365.3, -2.198],
  ['shop-sc-dt-08', 11, 0, -195.8, 261.7, 0.967],
  ['shop-sc-dt-09', 6, 0, -246.6, 370.9, -2.198],
  ['shop-sc-dt-10', 14, 0, -191.8, 255.9, 0.967],
  ['shop-sc-dt-11', 17, 0, -250.7, 376.6, -2.198],
  ['shop-sc-dt-12', 13, 0, -187.9, 250.2, 0.967],
  ['shop-sc-pda-01', 2, 1, 87.5, -168.4, 1.021],
  ['shop-sc-pda-02', 7, 1, 91.5, -174.1, 1.021],
  ['shop-sc-pda-03', 1, 1, 83.9, -162.4, 1.021],
  ['shop-sc-pda-04', 4, 1, 95.2, -180.1, 1.021],
  ['shop-sc-pda-05', 11, 1, 98.9, -186.1, 1.021],
  ['shop-sc-pda-06', 6, 1, 102.5, -192.1, 1.021],
  ['shop-sc-peel-01', 12, 0, -525.1, 738, 0.959],
  ['shop-sc-peel-02', 15, 0, -521.1, 732.3, 0.959],
  ['shop-sc-peel-03', 19, 0, -529.1, 743.8, 0.959],
  ['shop-sc-peel-04', 10, 0, -517, 726.6, 0.959],
  ['shop-sc-peel-05', 8, 0, -532.8, 749.7, 0.959],
  ['shop-sc-peel-06', 23, 0, -505.5, 751.8, -2.183],
  ['shop-sc-est-01', 0, 1, 361.9, -579.1, -2.127],
  ['shop-sc-est-02', 19, 1, 357.8, -573.4, -2.127],
  ['shop-sc-est-03', 14, 1, 345, -589.6, 1.014],
  ['shop-sc-est-04', 3, 1, 341.3, -583.7, 1.014],
  ['shop-sc-est-05', 5, 1, 337.6, -577.7, 1.014],
  ['shop-sc-est-06', 13, 1, 374.2, -600.8, -2.115],
  ['shop-sc-est-07', 16, 1, 333.9, -571.8, 1.014],
  ['shop-sc-est-08', 18, 1, 346.4, -555.7, -2.127],

  // Boulevard Saint-Laurent (Lower Main & Napoléon / Plateau MURAL Festival strip)
  ['shop-sl-main-01', 7, 2, -298.4, -939.8, 2.567],
  ['shop-sl-main-02', 2, 2, -299.1, -964.4, -0.575],
  ['shop-sl-main-03', 10, 2, -287, -957.5, -0.575],
  ['shop-sl-main-04', 0, 2, -292.6, -936, 2.567],
  ['shop-sl-main-05', 11, 2, -281.1, -953.7, -0.575],
  ['shop-sl-main-06', 3, 2, -286.7, -932.2, 2.567],
  ['shop-sl-main-07', 8, 2, -310.9, -972.1, -0.575],
  ['shop-sl-main-08', 14, 2, -275.2, -949.9, -0.575],
  ['shop-sl-main-09', 19, 2, -280.8, -928.4, 2.567],
  ['shop-sl-main-10', 22, 2, -328.7, -957.5, 2.567],
  ['shop-sl-main-11', 1, 2, -316.8, -975.9, -0.575],
  ['shop-sl-main-12', 6, 2, -274.9, -924.6, 2.567],
  ['shop-sl-main-13', 15, 2, -334.3, -961.6, 2.567],
  ['shop-sl-main-14', 23, 2, -322.9, -979.3, -0.575],
  ['shop-sl-nap-01', 10, 3, -816.4, -1294.4, -0.57],
  ['shop-sl-nap-02', 2, 3, -822.3, -1298.2, -0.57],
  ['shop-sl-nap-03', 0, 3, -810.3, -1290.9, -0.57],
  ['shop-sl-nap-04', 8, 3, -827.1, -1277.6, 2.572],
  ['shop-sl-nap-05', 7, 3, -827.9, -1302.3, -0.57],
  ['shop-sl-nap-06', 22, 3, -833, -1281.4, 2.572],
  ['shop-sl-nap-07', 11, 3, -804.4, -1287.2, -0.57],
  ['shop-sl-nap-08', 4, 3, -838.9, -1285.2, 2.572],
  ['shop-sl-nap-09', 3, 3, -833.8, -1306, -0.57],
  ['shop-sl-nap-10', 14, 3, -798.3, -1283.7, -0.57],

  // Avenue du Mont-Royal Est (Plateau commercial core & Saint-Denis junction)
  ['shop-mr-core-01', 0, 4, -820.2, -2654.2, 0.994],
  ['shop-mr-core-02', 8, 4, -805.2, -2644.5, -2.147],
  ['shop-mr-core-03', 2, 4, -835.5, -2632.9, 0.99],
  ['shop-mr-core-04', 10, 4, -816.4, -2660.1, 0.994],
  ['shop-mr-core-05', 1, 4, -801.4, -2650.3, -2.147],
  ['shop-mr-core-06', 6, 4, -839.4, -2627, 0.99],
  ['shop-mr-core-07', 4, 4, -812.6, -2665.9, 0.994],
  ['shop-mr-core-08', 11, 4, -797.6, -2656.2, -2.147],
  ['shop-mr-core-09', 7, 4, -843.2, -2621.2, 0.99],
  ['shop-mr-core-10', 12, 4, -809.1, -2672, 0.994],
  ['shop-mr-sd-01', 20, 4, -1067, -2237.6, -2.124],
  ['shop-mr-sd-02', 14, 4, -1094.4, -2238, 1.018],
  ['shop-mr-sd-03', 22, 4, -1090.7, -2243.9, 1.018],
  ['shop-mr-sd-04', 18, 4, -1063.4, -2243.5, -2.124],
  ['shop-mr-sd-05', 23, 4, -1116.9, -2208.4, 1.017],
  ['shop-mr-sd-06', 16, 4, -1120.6, -2202.5, 1.017],

  // Rue Saint-Denis (Quartier Latin & Plateau)
  ['shop-sd-lat-01', 4, 5, 201.3, -1231.6, -0.572],
  ['shop-sd-lat-02', 2, 5, 195.1, -1209.1, 2.569],
  ['shop-sd-lat-03', 7, 5, 189.5, -1213.2, 2.569],
  ['shop-sd-lat-04', 16, 5, 195.4, -1235.4, -0.572],
  ['shop-sd-lat-05', 0, 5, 183.6, -1217, 2.569],
  ['shop-sd-lat-06', 11, 5, 189.5, -1239.2, -0.572],
  ['shop-sd-lat-07', 3, 5, 177.7, -1220.8, 2.569],
  ['shop-sd-lat-08', 14, 5, 183.7, -1243, -0.572],
  ['shop-sd-lat-09', 19, 5, 228.3, -1219, -0.576],
  ['shop-sd-plt-01', 10, 6, -832.1, -1906.6, -0.578],
  ['shop-sd-plt-02', 8, 6, -826.2, -1902.8, -0.578],
  ['shop-sd-plt-03', 2, 6, -837.9, -1910.4, -0.578],
  ['shop-sd-plt-04', 0, 6, -843.8, -1914.3, -0.578],
  ['shop-sd-plt-05', 6, 6, -810.7, -1892.9, -0.562],
  ['shop-sd-plt-06', 11, 6, -849.7, -1918.1, -0.578],
  ['shop-sd-plt-07', 4, 6, -804.8, -1889.2, -0.562],
  ['shop-sd-plt-08', 7, 6, -855.5, -1921.9, -0.578],
  ['shop-sd-plt-09', 22, 6, -798.9, -1885.4, -0.562],

  // Rue Saint-Paul Est & Ouest (Old Montréal greystone strips)
  ['shop-sp-est-01', 9, 7, 1196.3, -227, -1.922],
  ['shop-sp-est-02', 1, 7, 1193.9, -220.4, -1.922],
  ['shop-sp-est-03', 7, 7, 1157.8, -170, 1.048],
  ['shop-sp-est-04', 8, 7, 1154.3, -163.9, 1.048],
  ['shop-sp-est-05', 21, 7, 1150.8, -157.8, 1.048],
  ['shop-sp-est-06', 2, 7, 1236.5, -382.9, 1.251],
  ['shop-sp-o-01', 6, 7, 1051.5, 56.9, 1.249],
  ['shop-sp-o-02', 13, 7, 1054.1, 50.4, 1.249],
  ['shop-sp-o-03', 20, 7, 1056.3, 43.7, 1.249],
  ['shop-sp-o-04', 19, 7, 1070.4, 6.5, 1.158],
  ['shop-sp-o-05', 0, 7, 1072.9, -0.1, 1.158],
  ['shop-sp-o-06', 18, 7, 1075.7, -6.5, 1.158],
  ['shop-sp-o-07', 4, 7, 1078.1, -13.1, 1.158],
  ['shop-sp-o-08', 14, 7, 839.1, 560.5, -2.244],

  // Rue Notre-Dame Ouest (Old Montréal Place d'Armes -> Griffintown)
  ['shop-nd-vm-01', 9, 7, 791.4, 207.4, -2.053],
  ['shop-nd-vm-02', 1, 7, 788.1, 213.6, -2.053],
  ['shop-nd-vm-03', 21, 7, 794.2, 201, -2.053],
  ['shop-nd-vm-04', 7, 7, 784.9, 219.8, -2.053],
  ['shop-nd-vm-05', 8, 7, 797.5, 194.8, -2.053],
  ['shop-nd-vm-06', 2, 7, 800.4, 188.4, -2.053],
  ['shop-nd-vm-07', 13, 7, 786.7, 181.3, 1.089],
  ['shop-nd-vm-08', 6, 7, 773.4, 237.5, -2.053],
  ['shop-nd-gr-01', 2, 8, 487.6, 791.8, 1.201],
  ['shop-nd-gr-02', 0, 8, 490.1, 785.3, 1.201],
  ['shop-nd-gr-03', 7, 8, 485.1, 798.3, 1.201],
  ['shop-nd-gr-04', 3, 8, 482.5, 804.9, 1.201],

  // Guy / Concordia (Rue Guy, Boul. De Maisonneuve Ouest & Rue Sainte-Catherine Ouest)
  ['shop-con-01', 2, 9, -808.5, 1067.6, -0.549],
  ['shop-con-02', 3, 9, -802.5, 1071.3, -0.549],
  ['shop-con-03', 0, 9, -814.3, 1063.6, -0.549],
  ['shop-con-04', 5, 9, -820, 1059.6, -0.549],
  ['shop-con-05', 14, 9, -796.8, 1075.3, -0.549],
  ['shop-con-06', 15, 9, -790.8, 1078.9, -0.549],
  ['shop-con-07', 7, 9, -825.8, 1055.6, -0.549],
  ['shop-con-08', 4, 9, -785.1, 1082.9, -0.549],
  ['shop-con-09', 11, 9, -752.1, 1065.5, 0.964],
  ['shop-con-10', 17, 9, -756.1, 1071.3, 0.964],
];

/**
 * 173 curated 3D "Look-Inside" French Montréal storefronts forming continuous
 * commercial strips across Rue Sainte-Catherine, Boul. Saint-Laurent,
 * Av. du Mont-Royal, Rue Saint-Denis, Rue Saint-Paul, Rue Notre-Dame Ouest,
 * and Guy/Concordia.
 */
export const HERO_MONTREAL_SHOPS: readonly HeroShopDef[] = [
  ...BASE_HERO_MONTREAL_SHOPS,
  ...CONTINUOUS_STRIP_SPECS.map(([id, archIdx, nhIdx, x, z, rotY]): HeroShopDef => {
    const a = CURATED_FRENCH_ARCHETYPES[archIdx];
    const [neighborhoodEn, neighborhoodFr] = COMMERCIAL_NEIGHBORHOODS[nhIdx];
    return {
      id,
      nameFr: a.nameFr,
      taglineEn: a.taglineEn,
      taglineFr: a.taglineFr,
      category: a.category,
      neighborhoodEn,
      neighborhoodFr,
      x,
      z,
      rotY,
      awningHex: a.awningHex,
      trimHex: a.trimHex,
      chalkboardFr: a.chalkboardFr,
      chalkboardEn: a.chalkboardEn,
    };
  }),
];

function createCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

type UvRect = readonly [uMin: number, vMin: number, uMax: number, vMax: number];

/**
 * Pack every distinct awning color into a single striped atlas texture so ALL 173
 * shopfront awnings share 1 material and merge into 1 draw call per spatial cell.
 */
function createAwningAtlas(
  uniqueHexes: readonly string[],
): { tex: THREE.CanvasTexture | null; uvByHex: Map<string, UvRect> } {
  const bandH = 32;
  let atlasH = 64;
  while (atlasH < uniqueHexes.length * bandH) atlasH *= 2;
  const uvByHex = new Map<string, UvRect>();
  for (let i = 0; i < uniqueHexes.length; i++) {
    const y0 = i * bandH + 3;
    const y1 = (i + 1) * bandH - 3;
    uvByHex.set(uniqueHexes[i], [0, 1 - y1 / atlasH, 1, 1 - y0 / atlasH]);
  }

  const canvas = createCanvas(256, atlasH);
  if (!canvas) return { tex: null, uvByHex };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { tex: null, uvByHex };

  const stripeW = 32;
  for (let i = 0; i < uniqueHexes.length; i++) {
    const hex = uniqueHexes[i];
    const y0 = i * bandH;
    for (let x = 0; x < 256; x += stripeW) {
      ctx.fillStyle = (x / stripeW) % 2 === 0 ? hex : '#f5ede0';
      ctx.fillRect(x, y0, stripeW, bandH);
    }
    // Subtle scalloped bottom shade along lower edge of each band
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, y0 + bandH - 6, 256, 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, uvByHex };
}

function createGreystoneTexture(): THREE.CanvasTexture | null {
  const canvas = createCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#5c5b55';
  ctx.fillRect(0, 0, 256, 256);

  let s = 48271;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    let x = r % 2 === 0 ? 0 : -24;
    while (x < 256) {
      const bw = 38 + Math.floor(rnd() * 34);
      const tone = 114 + Math.floor(rnd() * 36);
      const warm = Math.floor(rnd() * 8) - 2;
      ctx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.5)}, ${tone - 5})`;
      ctx.fillRect(x + 2, r * rh + 2, bw - 3, rh - 3);
      ctx.fillStyle = 'rgba(255,252,244,0.12)';
      ctx.fillRect(x + 2, r * rh + 2, bw - 3, 2);
      ctx.fillStyle = 'rgba(30,28,24,0.18)';
      ctx.fillRect(x + 2, (r + 1) * rh - 3, bw - 3, 2);
      x += bw;
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.2);
  tex.anisotropy = 4;
  return tex;
}

function createCheckFloorTexture(): THREE.CanvasTexture | null {
  const canvas = createCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const sq = 32;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ede4d4' : '#3a342e';
      ctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy, maxWidth);
      line = words[i];
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy, maxWidth);
}

interface SignTileSpec {
  key: string;
  nameFr: string;
  trimHex: string;
  awningHex: string;
  chalkboardFr: string;
  chalkboardEn: string;
}

interface PackedSignMapping {
  atlasIdx: number;
  fasciaUv: UvRect;
  bladeUv: UvRect;
  chalkUv: UvRect;
}

const SIGN_ATLAS_W = 2048;
const SIGN_ATLAS_H = 2048;
const SIGN_TILE_W = 512;
const SIGN_TILE_H = 224;
const SIGN_COLS = 4;
const SIGN_ROWS = 9;
const SIGN_TILES_PER_ATLAS = SIGN_COLS * SIGN_ROWS; // 36 tiles -> 2 atlases cover 72 unique shops!

function rectToUv(px: number, py: number, pw: number, ph: number): UvRect {
  return [
    px / SIGN_ATLAS_W,
    1 - (py + ph) / SIGN_ATLAS_H,
    (px + pw) / SIGN_ATLAS_W,
    1 - py / SIGN_ATLAS_H,
  ];
}

function drawSignTile(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: SignTileSpec): void {
  ctx.save();
  ctx.translate(ox, oy);

  ctx.fillStyle = s.trimHex;
  ctx.fillRect(0, 0, SIGN_TILE_W, SIGN_TILE_H);

  // 1. Top strip (4, 4, 504, 72): Crisp French Loi 101 fascia signboard
  ctx.fillStyle = s.trimHex;
  ctx.fillRect(4, 4, 504, 72);
  ctx.strokeStyle = '#d9b56a';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 496, 64);
  ctx.fillStyle = s.awningHex;
  ctx.fillRect(10, 60, 492, 10);
  ctx.fillStyle = '#fdf4e2';
  ctx.font = '700 28px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.nameFr, 256, 36, 472);

  // 2. Bottom-left (6, 84, 244, 130): Perpendicular hanging blade sign
  ctx.save();
  ctx.translate(6, 84);
  ctx.fillStyle = s.awningHex;
  ctx.fillRect(0, 0, 244, 130);
  ctx.strokeStyle = '#e7c982';
  ctx.lineWidth = 5;
  ctx.strokeRect(7, 7, 230, 116);
  ctx.fillStyle = '#fff7e8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = s.nameFr.split(' ');
  const line1 = words.slice(0, Math.min(2, words.length)).join(' ');
  const line2 = words.slice(2).join(' ');
  ctx.font = '700 26px Georgia, serif';
  if (line2) {
    ctx.fillText(line1, 122, 48, 212);
    ctx.font = '600 21px Georgia, serif';
    ctx.fillText(line2, 122, 84, 212);
  } else {
    ctx.fillText(line1, 122, 65, 212);
  }
  ctx.restore();

  // 3. Bottom-right (262, 84, 244, 132): Sidewalk wood-framed A-frame chalkboard
  ctx.save();
  ctx.translate(262, 84);
  ctx.fillStyle = '#5c3c24';
  ctx.fillRect(0, 0, 244, 132);
  ctx.fillStyle = '#1f2624';
  ctx.fillRect(10, 10, 224, 112);
  ctx.fillStyle = '#f5ecd7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'italic 600 17px Georgia, serif';
  ctx.fillText('OUVERT · BONJOUR', 122, 32, 206);
  ctx.strokeStyle = 'rgba(245,236,215,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(28, 40);
  ctx.lineTo(216, 40);
  ctx.stroke();
  ctx.fillStyle = '#ffe29c';
  ctx.font = '700 18px system-ui, sans-serif';
  wrapText(ctx, s.chalkboardFr, 122, 64, 204, 21);
  ctx.fillStyle = 'rgba(245,236,215,0.8)';
  ctx.font = '500 14px system-ui, sans-serif';
  wrapText(ctx, s.chalkboardEn, 122, 104, 204, 17);
  ctx.restore();

  ctx.restore();
}

/**
 * Pack all unique French Loi 101 shop sign designs into compact 2048x2048 atlases
 * (36 shops/atlas -> 2 textures total for all 173 Montreal storefronts).
 */
function buildShopSignAtlases(shops: readonly HeroShopDef[]): {
  textures: THREE.CanvasTexture[];
  mappingByKey: Map<string, PackedSignMapping>;
} {
  const uniqueSpecs: SignTileSpec[] = [];
  const mappingByKey = new Map<string, PackedSignMapping>();

  for (let i = 0; i < shops.length; i++) {
    const s = shops[i];
    const key = `${s.nameFr}|${s.trimHex}|${s.awningHex}|${s.chalkboardFr}`;
    if (mappingByKey.has(key)) continue;
    const idx = uniqueSpecs.length;
    uniqueSpecs.push({
      key,
      nameFr: s.nameFr,
      trimHex: s.trimHex,
      awningHex: s.awningHex,
      chalkboardFr: s.chalkboardFr,
      chalkboardEn: s.chalkboardEn,
    });
    const atlasIdx = Math.floor(idx / SIGN_TILES_PER_ATLAS);
    const localIdx = idx % SIGN_TILES_PER_ATLAS;
    const col = localIdx % SIGN_COLS;
    const row = Math.floor(localIdx / SIGN_COLS);
    const ox = col * SIGN_TILE_W;
    const oy = row * SIGN_TILE_H;
    mappingByKey.set(key, {
      atlasIdx,
      fasciaUv: rectToUv(ox + 4, oy + 4, 504, 72),
      bladeUv: rectToUv(ox + 6, oy + 84, 244, 130),
      chalkUv: rectToUv(ox + 262, oy + 84, 244, 132),
    });
  }

  const atlasCount = Math.ceil(uniqueSpecs.length / SIGN_TILES_PER_ATLAS);
  const textures: THREE.CanvasTexture[] = [];
  for (let a = 0; a < atlasCount; a++) {
    const canvas = createCanvas(SIGN_ATLAS_W, SIGN_ATLAS_H);
    if (!canvas) break;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#1f2421';
    ctx.fillRect(0, 0, SIGN_ATLAS_W, SIGN_ATLAS_H);
    const start = a * SIGN_TILES_PER_ATLAS;
    const end = Math.min(uniqueSpecs.length, start + SIGN_TILES_PER_ATLAS);
    for (let idx = start; idx < end; idx++) {
      const localIdx = idx - start;
      const ox = (localIdx % SIGN_COLS) * SIGN_TILE_W;
      const oy = Math.floor(localIdx / SIGN_COLS) * SIGN_TILE_H;
      drawSignTile(ctx, ox, oy, uniqueSpecs[idx]);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textures.push(tex);
  }

  return { textures, mappingByKey };
}

interface StaticGeoPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  uvRect?: UvRect;
}

interface ColoredGeoPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  color: number;
}

interface PreColoredGeoPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
}

const _tmpVec = new THREE.Vector3();
const _tmpNorm = new THREE.Vector3();
const _tmpNormMat = new THREE.Matrix3();
const _tmpColor = new THREE.Color();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();

function makePartMatrix(
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  _tmpPos.set(px, py, pz);
  _tmpEuler.set(rx, ry, rz, 'XYZ');
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_tmpPos, _tmpQuat, _tmpScale);
}

function mergeStaticTexturedGeos(parts: readonly StaticGeoPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasUv = false;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    const vCount = g.attributes.position.count;
    totalVerts += vCount;
    totalIndices += g.index ? g.index.count : vCount;
    if (g.attributes.uv) hasUv = true;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let p = 0; p < parts.length; p++) {
    const { geo, matrix, uvRect } = parts[p];
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const vCount = posAttr.count;
    _tmpNormMat.getNormalMatrix(matrix);

    const uMin = uvRect ? uvRect[0] : 0;
    const vMin = uvRect ? uvRect[1] : 0;
    const uSpan = uvRect ? uvRect[2] - uvRect[0] : 1;
    const vSpan = uvRect ? uvRect[3] - uvRect[1] : 1;

    for (let i = 0; i < vCount; i++) {
      _tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      const dst3 = (vOffset + i) * 3;
      positions[dst3] = _tmpVec.x;
      positions[dst3 + 1] = _tmpVec.y;
      positions[dst3 + 2] = _tmpVec.z;

      if (normAttr) {
        _tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(_tmpNormMat).normalize();
      } else {
        _tmpNorm.set(0, 1, 0);
      }
      normals[dst3] = _tmpNorm.x;
      normals[dst3 + 1] = _tmpNorm.y;
      normals[dst3 + 2] = _tmpNorm.z;

      if (uvs) {
        const dst2 = (vOffset + i) * 2;
        const u = uvAttr ? uvAttr.getX(i) : 0;
        const v = uvAttr ? uvAttr.getY(i) : 0;
        uvs[dst2] = uMin + u * uSpan;
        uvs[dst2 + 1] = vMin + v * vSpan;
      }
    }

    if (geo.index) {
      const idxAttr = geo.index;
      for (let i = 0; i < idxAttr.count; i++) {
        indices[iOffset++] = idxAttr.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < vCount; i++) {
        indices[iOffset++] = vOffset + i;
      }
    }
    vOffset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

function mergeStaticColoredGeos(parts: readonly ColoredGeoPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    const vCount = g.attributes.position.count;
    totalVerts += vCount;
    totalIndices += g.index ? g.index.count : vCount;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let p = 0; p < parts.length; p++) {
    const { geo, matrix, color } = parts[p];
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const vCount = posAttr.count;
    _tmpNormMat.getNormalMatrix(matrix);
    _tmpColor.setHex(color);

    for (let i = 0; i < vCount; i++) {
      _tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      const dst3 = (vOffset + i) * 3;
      positions[dst3] = _tmpVec.x;
      positions[dst3 + 1] = _tmpVec.y;
      positions[dst3 + 2] = _tmpVec.z;

      if (normAttr) {
        _tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(_tmpNormMat).normalize();
      } else {
        _tmpNorm.set(0, 1, 0);
      }
      normals[dst3] = _tmpNorm.x;
      normals[dst3 + 1] = _tmpNorm.y;
      normals[dst3 + 2] = _tmpNorm.z;

      colors[dst3] = _tmpColor.r;
      colors[dst3 + 1] = _tmpColor.g;
      colors[dst3 + 2] = _tmpColor.b;
    }

    if (geo.index) {
      const idxAttr = geo.index;
      for (let i = 0; i < idxAttr.count; i++) {
        indices[iOffset++] = idxAttr.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < vCount; i++) {
        indices[iOffset++] = vOffset + i;
      }
    }
    vOffset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

function mergePreColoredGeos(parts: readonly PreColoredGeoPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    const vCount = g.attributes.position.count;
    totalVerts += vCount;
    totalIndices += g.index ? g.index.count : vCount;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let p = 0; p < parts.length; p++) {
    const { geo, matrix } = parts[p];
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const colAttr = geo.attributes.color as THREE.BufferAttribute;
    const vCount = posAttr.count;
    _tmpNormMat.getNormalMatrix(matrix);

    for (let i = 0; i < vCount; i++) {
      _tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      const dst3 = (vOffset + i) * 3;
      positions[dst3] = _tmpVec.x;
      positions[dst3 + 1] = _tmpVec.y;
      positions[dst3 + 2] = _tmpVec.z;

      if (normAttr) {
        _tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(_tmpNormMat).normalize();
      } else {
        _tmpNorm.set(0, 1, 0);
      }
      normals[dst3] = _tmpNorm.x;
      normals[dst3 + 1] = _tmpNorm.y;
      normals[dst3 + 2] = _tmpNorm.z;

      colors[dst3] = colAttr.getX(i);
      colors[dst3 + 1] = colAttr.getY(i);
      colors[dst3 + 2] = colAttr.getZ(i);
    }

    if (geo.index) {
      const idxAttr = geo.index;
      for (let i = 0; i < idxAttr.count; i++) {
        indices[iOffset++] = idxAttr.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < vCount; i++) {
        indices[iOffset++] = vOffset + i;
      }
    }
    vOffset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

function parseHexColor(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) || 0x2b241d;
}

const SHOP_CELL_SIZE_M = 180;
const SHOP_CULL_DIST_M = 220;
const SHOP_INTERIOR_CULL_DIST_M = 120;
const SHOP_CULL_DIST_SQ = SHOP_CULL_DIST_M * SHOP_CULL_DIST_M;
const SHOP_INTERIOR_CULL_DIST_SQ = SHOP_INTERIOR_CULL_DIST_M * SHOP_INTERIOR_CULL_DIST_M;

interface ShopCellEntry {
  root: THREE.Group;
  detail: THREE.Group;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Manages 173 recessed 3D "Look-Inside" French Montréal storefronts along continuous
 * commercial strips, merged into 180 m spatial cells by shared material with a unified
 * awning atlas + 2 packed Loi 101 sign atlases (~20–35 draw calls visible at any time)
 * and zero-allocation distance culling (`220 m` full cell, `120 m` interior details).
 */
export class MontrealShopsManager {
  readonly group = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly cellEntries: ShopCellEntry[] = [];
  private readonly lampMat: THREE.MeshStandardMaterial;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly interiorWallMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly signAtlasMats: THREE.MeshStandardMaterial[];

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-look-inside-shops';

    // Shared materials across all 173 shops
    const floorTex = createCheckFloorTexture();
    if (floorTex) this.disposables.push(floorTex);

    this.floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0x3b2a17,
      emissiveIntensity: 0.16,
    });
    const floorMat = this.floorMat;
    this.interiorWallMat = new THREE.MeshStandardMaterial({
      color: 0xf4e3c6,
      roughness: 0.85,
      emissive: 0xffc87a,
      emissiveIntensity: 0.34,
    });
    const shellSolidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.1,
    });
    const interiorPropsMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.22,
      emissive: 0x261708,
      emissiveIntensity: 0.12,
    });
    this.lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c8,
      emissive: 0xffc966,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    });
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6f2ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const greystoneTex = createGreystoneTexture();
    if (greystoneTex) this.disposables.push(greystoneTex);
    const oldMontrealGreystoneMat = new THREE.MeshStandardMaterial({
      map: greystoneTex,
      color: 0xc2c0b8,
      roughness: 0.9,
      metalness: 0.04,
    });

    // Build 1 unified striped awning atlas for every distinct awningHex
    const uniqueAwnings = Array.from(new Set(HERO_MONTREAL_SHOPS.map((s) => s.awningHex)));
    const { tex: awningAtlasTex, uvByHex: awningUvByHex } = createAwningAtlas(uniqueAwnings);
    if (awningAtlasTex) this.disposables.push(awningAtlasTex);
    const awningAtlasMat = new THREE.MeshStandardMaterial({
      map: awningAtlasTex,
      color: 0xffffff,
      roughness: 0.88,
    });

    // Build compact shared French Loi 101 signage atlases (2 textures for all 173 shops!)
    const { textures: signAtlasTextures, mappingByKey: signMappingByKey } =
      buildShopSignAtlases(HERO_MONTREAL_SHOPS);
    this.signAtlasMats = signAtlasTextures.map((tex) => {
      this.disposables.push(tex);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.46,
        emissive: 0xffe4b3,
        emissiveMap: tex,
        emissiveIntensity: 0.14,
      });
      this.disposables.push(mat);
      return mat;
    });
    const signAtlasMats = this.signAtlasMats;

    this.disposables.push(
      floorMat,
      this.interiorWallMat,
      shellSolidMat,
      interiorPropsMat,
      this.lampMat,
      this.glassMat,
      oldMontrealGreystoneMat,
      awningAtlasMat,
    );

    // Template primitive geometries (baked into per-cell merged buffers, then disposed)
    const interiorW = 5.6;
    const interiorH = 3.5;
    const interiorD = 3.2;

    const floorGeo = new THREE.BoxGeometry(interiorW, 0.12, interiorD);
    const backWallGeo = new THREE.BoxGeometry(interiorW, interiorH, 0.16);
    const sideWallGeo = new THREE.BoxGeometry(0.16, interiorH, interiorD);
    const ceilGeo = new THREE.BoxGeometry(interiorW, 0.16, interiorD);
    const counterGeo = new THREE.BoxGeometry(3.2, 0.96, 0.78);
    const sneezeGlassGeo = new THREE.BoxGeometry(3.16, 0.42, 0.74);
    const baguetteGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.52, 8);
    baguetteGeo.rotateZ(Math.PI / 2);
    const croissantGeo = new THREE.TorusGeometry(0.075, 0.032, 6, 10, Math.PI * 1.45);
    const loafGeo = new THREE.SphereGeometry(0.13, 10, 8);
    loafGeo.scale(1.15, 0.68, 0.92);
    const lampCordGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.92, 6);
    const lampShadeGeo = new THREE.ConeGeometry(0.24, 0.22, 12);
    const lampBulbGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const espressoGeo = new THREE.BoxGeometry(0.72, 0.48, 0.46);
    const menuWallGeo = new THREE.BoxGeometry(2.8, 1.0, 0.06);
    const mullionVGeo = new THREE.BoxGeometry(0.12, interiorH, 0.18);
    const mullionHGeo = new THREE.BoxGeometry(interiorW + 0.24, 0.22, 0.24);
    const kickplateGeo = new THREE.BoxGeometry(interiorW + 0.24, 0.62, 0.22);
    const glassPaneGeo = new THREE.PlaneGeometry(interiorW - 0.1, interiorH - 0.7);
    const awningGeo = new THREE.BoxGeometry(interiorW + 0.35, 0.09, 1.32);
    const fasciaGeo = new THREE.BoxGeometry(interiorW + 0.32, 0.76, 0.18);
    const bladeBracketGeo = new THREE.BoxGeometry(0.06, 0.06, 1.15);
    const bladeSignGeo = new THREE.BoxGeometry(0.06, 0.48, 0.88);
    const aFrameGeo = new THREE.BoxGeometry(0.58, 0.82, 0.06);
    const bistroTopGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.05, 12);
    const bistroLegGeo = new THREE.CylinderGeometry(0.04, 0.06, 0.74, 8);
    const patronTorsoGeo = new THREE.CapsuleGeometry(0.18, 0.36, 4, 8);
    const patronHeadGeo = new THREE.SphereGeometry(0.12, 8, 8);
    const flowerPlanterGeo = new THREE.BoxGeometry(1.4, 0.22, 0.26);
    const geraniumGeo = new THREE.SphereGeometry(0.11, 6, 6);
    const shelfBookGeo = new THREE.BoxGeometry(0.28, 0.32, 0.18);
    const cupGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.09, 6);
    const extBackGeo = new THREE.BoxGeometry(interiorW + 0.34, interiorH + 0.28, 0.14);
    const extSideGeo = new THREE.BoxGeometry(0.14, interiorH + 0.28, interiorD + 0.22);
    const extRoofGeo = new THREE.BoxGeometry(interiorW + 0.44, 0.22, interiorD + 0.34);
    const extPlinthGeo = new THREE.BoxGeometry(interiorW + 0.36, 1.24, interiorD + 0.28);
    const stonePierGeo = new THREE.BoxGeometry(0.62, interiorH + 0.85, 0.52);
    const carvedLintelGeo = new THREE.BoxGeometry(interiorW + 1.18, 0.46, 0.56);
    const keystoneGeo = new THREE.BoxGeometry(0.46, 0.62, 0.62);
    const stoneCorniceGeo = new THREE.BoxGeometry(interiorW + 1.4, 0.26, 0.66);
    const brassStripGeo = new THREE.BoxGeometry(interiorW + 0.16, 0.055, 0.24);
    const brassKickRailGeo = new THREE.BoxGeometry(interiorW + 0.12, 0.06, 0.06);

    // Pre-merged per-shop unit templates (used as inputs to spatial-cell batching)
    const sharedInteriorRoomGeo = mergeStaticTexturedGeos([
      { geo: backWallGeo, matrix: makePartMatrix(0, interiorH * 0.5, -interiorD) },
      { geo: sideWallGeo, matrix: makePartMatrix(-interiorW * 0.5, interiorH * 0.5, -interiorD * 0.5) },
      { geo: sideWallGeo, matrix: makePartMatrix(interiorW * 0.5, interiorH * 0.5, -interiorD * 0.5) },
      { geo: ceilGeo, matrix: makePartMatrix(0, interiorH, -interiorD * 0.5) },
    ]);
    const sharedLampBulbsGeo = mergeStaticTexturedGeos([
      { geo: lampBulbGeo, matrix: makePartMatrix(-1.45, 2.34, -1.2) },
      { geo: lampBulbGeo, matrix: makePartMatrix(0.0, 2.34, -1.2) },
      { geo: lampBulbGeo, matrix: makePartMatrix(1.45, 2.34, -1.2) },
    ]);
    const sharedGlassBasicGeo = mergeStaticTexturedGeos([
      { geo: glassPaneGeo, matrix: makePartMatrix(0, 0.62 + (interiorH - 0.7) * 0.5, 0.0) },
    ]);
    const sharedGlassBakeryGeo = mergeStaticTexturedGeos([
      { geo: glassPaneGeo, matrix: makePartMatrix(0, 0.62 + (interiorH - 0.7) * 0.5, 0.0) },
      { geo: sneezeGlassGeo, matrix: makePartMatrix(-0.55, 1.22, -1.65) },
    ]);
    const sharedOldMtlGreystoneGeo = mergeStaticTexturedGeos([
      { geo: extBackGeo, matrix: makePartMatrix(0, interiorH * 0.5 + 0.08, -interiorD - 0.15) },
      {
        geo: extSideGeo,
        matrix: makePartMatrix(-interiorW * 0.5 - 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04),
      },
      {
        geo: extSideGeo,
        matrix: makePartMatrix(interiorW * 0.5 + 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04),
      },
      { geo: extPlinthGeo, matrix: makePartMatrix(0, -0.6, -interiorD * 0.5 - 0.04) },
      { geo: stonePierGeo, matrix: makePartMatrix(-interiorW * 0.5 - 0.24, interiorH * 0.5 + 0.34, 0.06) },
      { geo: stonePierGeo, matrix: makePartMatrix(interiorW * 0.5 + 0.24, interiorH * 0.5 + 0.34, 0.06) },
    ]);

    const localFloorM = makePartMatrix(0, 0.06, -interiorD * 0.5);
    const localAwningM = makePartMatrix(0, interiorH - 0.18, 0.68, 0.28, 0, 0);
    const localFasciaM = makePartMatrix(0, interiorH + 0.34, 0.12);
    const localBladeM = makePartMatrix(-interiorW * 0.5 + 0.2, interiorH - 0.18, 0.72);
    const localAFrameM = makePartMatrix(2.15, 0.41, 0.88, -0.18, -0.3, 0);

    const buildInteriorMicroGeo = (variant: 'bakery' | 'florist' | 'bookshop'): THREE.BufferGeometry => {
      const parts: ColoredGeoPart[] = [];
      parts.push({ geo: counterGeo, matrix: makePartMatrix(-0.55, 0.54, -1.65), color: 0x7c502e });

      if (variant === 'bakery') {
        for (let i = 0; i < 4; i++) {
          parts.push({
            geo: baguetteGeo,
            matrix: makePartMatrix(-1.65 + i * 0.65, 1.09, -1.56, 0, i % 2 === 0 ? 0.25 : -0.2, 0),
            color: 0xd99438,
          });
          parts.push({
            geo: croissantGeo,
            matrix: makePartMatrix(-1.7 + i * 0.34, 1.06, -1.78, Math.PI * 0.45, 0, 0),
            color: 0xd99438,
          });
        }
        parts.push({ geo: loafGeo, matrix: makePartMatrix(0.42, 1.11, -1.58), color: 0xd99438 });
        parts.push({ geo: espressoGeo, matrix: makePartMatrix(0.65, 1.26, -1.85), color: 0xd9a84e });
      } else {
        for (let row = 0; row < 2; row++) {
          for (let i = 0; i < 6; i++) {
            const col = (i + row) % 2 === 0 ? 0x8f2d2d : variant === 'florist' ? 0xd93b55 : 0x2a5470;
            parts.push({
              geo: shelfBookGeo,
              matrix: makePartMatrix(-1.8 + i * 0.56, 1.18 + row * 0.52, -2.85),
              color: col,
            });
          }
        }
      }

      parts.push({ geo: menuWallGeo, matrix: makePartMatrix(-0.2, 2.28, -interiorD + 0.14), color: 0x1b2421 });

      for (const lx of [-1.45, 0.0, 1.45]) {
        parts.push({ geo: lampCordGeo, matrix: makePartMatrix(lx, 2.95, -1.2), color: 0x20242b });
        parts.push({ geo: lampShadeGeo, matrix: makePartMatrix(lx, 2.48, -1.2), color: 0x20242b });
      }

      parts.push({ geo: bistroLegGeo, matrix: makePartMatrix(1.75, 0.42, -0.95), color: 0x20242b });
      parts.push({ geo: bistroTopGeo, matrix: makePartMatrix(1.75, 0.78, -0.95), color: 0x7c502e });
      parts.push({ geo: cupGeo, matrix: makePartMatrix(1.72, 0.85, -0.92), color: 0xf7f2e8 });
      parts.push({ geo: patronTorsoGeo, matrix: makePartMatrix(2.22, 0.78, -0.95), color: 0x3c4b66 });
      parts.push({ geo: patronHeadGeo, matrix: makePartMatrix(2.22, 1.24, -0.95), color: 0xd6ad8d });

      return mergeStaticColoredGeos(parts);
    };

    const sharedBakeryInteriorGeo = buildInteriorMicroGeo('bakery');
    const sharedFloristInteriorGeo = buildInteriorMicroGeo('florist');
    const sharedBookInteriorGeo = buildInteriorMicroGeo('bookshop');

    const shellGeoCache = new Map<string, THREE.BufferGeometry>();
    const getShellSolidGeo = (isOldMontreal: boolean, trimHex: string): THREE.BufferGeometry => {
      const cacheKey = isOldMontreal ? 'old-mtl' : trimHex;
      const existing = shellGeoCache.get(cacheKey);
      if (existing) return existing;

      const trimCol = isOldMontreal ? 0x261f1a : parseHexColor(trimHex);
      const parts: ColoredGeoPart[] = [];

      if (isOldMontreal) {
        parts.push(
          { geo: extRoofGeo, matrix: makePartMatrix(0, interiorH + 0.62, -interiorD * 0.5 - 0.02), color: 0x9b998f },
          { geo: carvedLintelGeo, matrix: makePartMatrix(0, interiorH + 0.72, 0.08), color: 0x9b998f },
          { geo: keystoneGeo, matrix: makePartMatrix(0, interiorH + 0.76, 0.12), color: 0x9b998f },
          { geo: stoneCorniceGeo, matrix: makePartMatrix(0, interiorH + 1.02, 0.16), color: 0x9b998f },
          { geo: brassStripGeo, matrix: makePartMatrix(0, interiorH - 0.22, 0.12), color: 0xd9a84e },
          { geo: brassKickRailGeo, matrix: makePartMatrix(0, 0.66, 0.14), color: 0xd9a84e },
        );
      } else {
        parts.push(
          { geo: extBackGeo, matrix: makePartMatrix(0, interiorH * 0.5 + 0.08, -interiorD - 0.15), color: 0x7a5c4c },
          {
            geo: extSideGeo,
            matrix: makePartMatrix(-interiorW * 0.5 - 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04),
            color: 0x7a5c4c,
          },
          {
            geo: extSideGeo,
            matrix: makePartMatrix(interiorW * 0.5 + 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04),
            color: 0x7a5c4c,
          },
          { geo: extRoofGeo, matrix: makePartMatrix(0, interiorH + 0.62, -interiorD * 0.5 - 0.02), color: 0x4b4a46 },
          { geo: extPlinthGeo, matrix: makePartMatrix(0, -0.6, -interiorD * 0.5 - 0.04), color: 0x4b4a46 },
        );
      }

      parts.push(
        { geo: kickplateGeo, matrix: makePartMatrix(0, 0.31, 0.02), color: trimCol },
        { geo: mullionHGeo, matrix: makePartMatrix(0, interiorH - 0.1, 0.02), color: trimCol },
        { geo: mullionVGeo, matrix: makePartMatrix(-interiorW * 0.5, interiorH * 0.5, 0.02), color: trimCol },
        { geo: mullionVGeo, matrix: makePartMatrix(interiorW * 0.5, interiorH * 0.5, 0.02), color: trimCol },
        {
          geo: mullionVGeo,
          matrix: makePartMatrix(1.05, interiorH * 0.5, 0.02, 0, 0, 0, 0.65, 1, 0.65),
          color: trimCol,
        },
        { geo: bladeBracketGeo, matrix: makePartMatrix(-interiorW * 0.5 + 0.2, interiorH + 0.1, 0.65), color: 0x20242b },
      );

      parts.push({ geo: flowerPlanterGeo, matrix: makePartMatrix(-1.35, 0.72, 0.22), color: 0x3b2a1e });
      for (let g = 0; g < 5; g++) {
        parts.push({
          geo: geraniumGeo,
          matrix: makePartMatrix(-1.85 + g * 0.26, 0.9, 0.22 + (g % 2) * 0.04),
          color: g % 2 === 0 ? 0xd93b55 : 0x2e6b32,
        });
      }

      const geo = mergeStaticColoredGeos(parts);
      shellGeoCache.set(cacheKey, geo);
      return geo;
    };

    // Group shops into 180 m spatial cells so each visible commercial strip renders in ~8-10 draw calls!
    const cells = new Map<string, HeroShopDef[]>();
    for (let i = 0; i < HERO_MONTREAL_SHOPS.length; i++) {
      const shop = HERO_MONTREAL_SHOPS[i];
      const key = `${Math.floor(shop.x / SHOP_CELL_SIZE_M)}_${Math.floor(shop.z / SHOP_CELL_SIZE_M)}`;
      let list = cells.get(key);
      if (!list) {
        list = [];
        cells.set(key, list);
      }
      list.push(shop);
    }

    for (const [cellKey, cellShops] of cells) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      const shellParts: PreColoredGeoPart[] = [];
      const greyParts: StaticGeoPart[] = [];
      const roomParts: StaticGeoPart[] = [];
      const lampParts: StaticGeoPart[] = [];
      const awningParts: StaticGeoPart[] = [];
      const glassParts: StaticGeoPart[] = [];
      const signPartsByAtlas: StaticGeoPart[][] = signAtlasMats.map(() => []);
      const floorParts: StaticGeoPart[] = [];
      const microParts: PreColoredGeoPart[] = [];

      for (let i = 0; i < cellShops.length; i++) {
        const shop = cellShops[i];
        if (shop.x - 4 < minX) minX = shop.x - 4;
        if (shop.x + 4 > maxX) maxX = shop.x + 4;
        if (shop.z - 4 < minZ) minZ = shop.z - 4;
        if (shop.z + 4 > maxZ) maxZ = shop.z + 4;

        const isOldMontreal =
          shop.neighborhoodEn === 'Old Montreal' || shop.neighborhoodEn === 'Place Jacques-Cartier';
        const isBakeryLike =
          shop.category === 'bakery' || shop.category === 'cafe' || shop.category === 'epicerie';
        const gy = sampleGroundY(shop.x, shop.z);
        const shopMat = makePartMatrix(shop.x, gy, shop.z, 0, shop.rotY, 0);

        shellParts.push({ geo: getShellSolidGeo(isOldMontreal, shop.trimHex), matrix: shopMat });
        if (isOldMontreal) {
          greyParts.push({ geo: sharedOldMtlGreystoneGeo, matrix: shopMat });
        }
        roomParts.push({ geo: sharedInteriorRoomGeo, matrix: shopMat });
        lampParts.push({ geo: sharedLampBulbsGeo, matrix: shopMat });

        const awningM = new THREE.Matrix4().multiplyMatrices(shopMat, localAwningM);
        awningParts.push({
          geo: awningGeo,
          matrix: awningM,
          uvRect: awningUvByHex.get(shop.awningHex),
        });

        glassParts.push({
          geo: isBakeryLike ? sharedGlassBakeryGeo : sharedGlassBasicGeo,
          matrix: shopMat,
        });

        if (signAtlasMats.length > 0) {
          const signKey = `${shop.nameFr}|${shop.trimHex}|${shop.awningHex}|${shop.chalkboardFr}`;
          const signMap = signMappingByKey.get(signKey);
          if (signMap && signPartsByAtlas[signMap.atlasIdx]) {
            const bucket = signPartsByAtlas[signMap.atlasIdx];
            bucket.push(
              {
                geo: fasciaGeo,
                matrix: new THREE.Matrix4().multiplyMatrices(shopMat, localFasciaM),
                uvRect: signMap.fasciaUv,
              },
              {
                geo: bladeSignGeo,
                matrix: new THREE.Matrix4().multiplyMatrices(shopMat, localBladeM),
                uvRect: signMap.bladeUv,
              },
              {
                geo: aFrameGeo,
                matrix: new THREE.Matrix4().multiplyMatrices(shopMat, localAFrameM),
                uvRect: signMap.chalkUv,
              },
            );
          }
        }

        floorParts.push({
          geo: floorGeo,
          matrix: new THREE.Matrix4().multiplyMatrices(shopMat, localFloorM),
        });
        const microGeo = isBakeryLike
          ? sharedBakeryInteriorGeo
          : shop.category === 'florist'
            ? sharedFloristInteriorGeo
            : sharedBookInteriorGeo;
        microParts.push({ geo: microGeo, matrix: shopMat });
      }

      const cellRoot = new THREE.Group();
      cellRoot.name = `shops-cell-${cellKey}`;

      const addMerged = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material,
        target: THREE.Group,
        castShadow = false,
      ): void => {
        this.disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = castShadow;
        target.add(mesh);
      };

      addMerged(mergePreColoredGeos(shellParts), shellSolidMat, cellRoot);
      if (greyParts.length > 0) {
        addMerged(mergeStaticTexturedGeos(greyParts), oldMontrealGreystoneMat, cellRoot);
      }
      addMerged(mergeStaticTexturedGeos(roomParts), this.interiorWallMat, cellRoot);
      addMerged(mergeStaticTexturedGeos(lampParts), this.lampMat, cellRoot);
      addMerged(mergeStaticTexturedGeos(awningParts), awningAtlasMat, cellRoot, true);
      addMerged(mergeStaticTexturedGeos(glassParts), this.glassMat, cellRoot);

      for (let a = 0; a < signPartsByAtlas.length; a++) {
        if (signPartsByAtlas[a].length > 0) {
          addMerged(mergeStaticTexturedGeos(signPartsByAtlas[a]), signAtlasMats[a], cellRoot);
        }
      }

      const detailGroup = new THREE.Group();
      detailGroup.name = `shops-cell-${cellKey}-interior`;
      addMerged(mergeStaticTexturedGeos(floorParts), floorMat, detailGroup);
      addMerged(mergePreColoredGeos(microParts), interiorPropsMat, detailGroup);
      cellRoot.add(detailGroup);

      this.group.add(cellRoot);
      this.cellEntries.push({
        root: cellRoot,
        detail: detailGroup,
        minX,
        maxX,
        minZ,
        maxZ,
      });
    }

    // Dispose all transient template geometries that were baked into cell buffers
    for (const g of shellGeoCache.values()) g.dispose();
    for (const tmpGeo of [
      floorGeo,
      backWallGeo,
      sideWallGeo,
      ceilGeo,
      counterGeo,
      sneezeGlassGeo,
      baguetteGeo,
      croissantGeo,
      loafGeo,
      lampCordGeo,
      lampShadeGeo,
      lampBulbGeo,
      espressoGeo,
      menuWallGeo,
      mullionVGeo,
      mullionHGeo,
      kickplateGeo,
      glassPaneGeo,
      awningGeo,
      fasciaGeo,
      bladeBracketGeo,
      bladeSignGeo,
      aFrameGeo,
      bistroTopGeo,
      bistroLegGeo,
      patronTorsoGeo,
      patronHeadGeo,
      flowerPlanterGeo,
      geraniumGeo,
      shelfBookGeo,
      cupGeo,
      extBackGeo,
      extSideGeo,
      extRoofGeo,
      extPlinthGeo,
      stonePierGeo,
      carvedLintelGeo,
      keystoneGeo,
      stoneCorniceGeo,
      brassStripGeo,
      brassKickRailGeo,
      sharedInteriorRoomGeo,
      sharedLampBulbsGeo,
      sharedGlassBasicGeo,
      sharedGlassBakeryGeo,
      sharedOldMtlGreystoneGeo,
      sharedBakeryInteriorGeo,
      sharedFloristInteriorGeo,
      sharedBookInteriorGeo,
    ]) {
      tmpGeo.dispose();
    }
  }

  /**
   * Distance-cull each 180 m shop cell beyond 220 m and interior micro-details
   * beyond 120 m using exact AABB distance (zero per-frame allocations).
   */
  updateVisibility(camX: number, camZ: number): void {
    const entries = this.cellEntries;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const dx = camX < e.minX ? e.minX - camX : camX > e.maxX ? camX - e.maxX : 0;
      const dz = camZ < e.minZ ? e.minZ - camZ : camZ > e.maxZ ? camZ - e.maxZ : 0;
      const distSq = dx * dx + dz * dz;
      const showCell = distSq <= SHOP_CULL_DIST_SQ;
      e.root.visible = showCell;
      if (showCell) {
        e.detail.visible = distSq <= SHOP_INTERIOR_CULL_DIST_SQ;
      }
    }
  }

  updateMood(isNight: boolean, isGolden: boolean, isBlueHour = false): void {
    // HDR emissive intensities calibrated for UnrealBloomPass (day < 1.12, golden >= 0.94, blue/night >= 0.72)
    const lampGlow = isNight ? 2.75 : isBlueHour ? 2.55 : isGolden ? 1.75 : 0.85;
    const wallGlow = isNight ? 1.55 : isBlueHour ? 1.38 : isGolden ? 0.68 : 0.18;
    const signGlow = isNight ? 1.88 : isBlueHour ? 1.62 : isGolden ? 0.78 : 0.14;
    const floorGlow = isNight ? 0.75 : isBlueHour ? 0.62 : isGolden ? 0.34 : 0.12;
    this.lampMat.emissiveIntensity = lampGlow;
    this.interiorWallMat.emissiveIntensity = wallGlow;
    this.floorMat.emissiveIntensity = floorGlow;
    for (let i = 0; i < this.signAtlasMats.length; i++) {
      this.signAtlasMats[i].emissiveIntensity = signGlow;
    }
    this.glassMat.opacity = isNight || isBlueHour ? 0.14 : isGolden ? 0.2 : 0.24;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.cellEntries.length = 0;
    this.group.clear();
  }
}
