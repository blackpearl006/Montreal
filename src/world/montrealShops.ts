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
 * 47 handcrafted 3D enclosed "Look-Inside" French Montreal shops & bakeries
 * snapped cleanly along verified road sidewalks across Rue Sainte-Catherine Ouest,
 * Plateau Mont-Royal (Avenue du Mont-Royal Est), Old Montreal (Rue Saint-Paul Est &
 * Place Jacques-Cartier), and Boulevard Saint-Laurent / Concordia.
 */
export const HERO_MONTREAL_SHOPS: readonly HeroShopDef[] = [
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

function createCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function createStripedAwningTexture(hex: string): THREE.CanvasTexture | null {
  const canvas = createCanvas(256, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const stripeW = 32;
  for (let x = 0; x < 256; x += stripeW) {
    ctx.fillStyle = (x / stripeW) % 2 === 0 ? hex : '#f5ede0';
    ctx.fillRect(x, 0, stripeW, 128);
  }
  // Subtle scalloped bottom trim shade
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 108, 256, 20);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGreystoneTexture(): THREE.CanvasTexture | null {
  const canvas = createCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Mortar joint base
  ctx.fillStyle = '#5c5b55';
  ctx.fillRect(0, 0, 256, 256);

  // Rough-dressed Montreal limestone ashlar courses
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
      // Subtle top highlight / chiseled bottom edge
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

function createShopSignAtlasTexture(
  nameFr: string,
  trimHex: string,
  awningHex: string,
  chalkFr: string,
  chalkEn: string,
): THREE.CanvasTexture | null {
  const canvas = createCanvas(512, 448);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = trimHex;
  ctx.fillRect(0, 0, 512, 448);

  // 1. Top strip (0, 0, 512, 96): Crisp French Loi 101 fascia signboard
  ctx.fillStyle = trimHex;
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#d9b56a';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 80);
  ctx.fillStyle = awningHex;
  ctx.fillRect(10, 74, 492, 12);
  ctx.fillStyle = '#fdf4e2';
  ctx.font = '700 32px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(nameFr, 256, 44, 470);

  // 2. Mid-left (4, 112, 248, 128): Perpendicular hanging blade sign
  ctx.save();
  ctx.translate(4, 112);
  ctx.fillStyle = awningHex;
  ctx.fillRect(0, 0, 248, 128);
  ctx.strokeStyle = '#e7c982';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 232, 112);
  ctx.fillStyle = '#fff7e8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = nameFr.split(' ');
  const line1 = words.slice(0, Math.min(2, words.length)).join(' ');
  const line2 = words.slice(2).join(' ');
  ctx.font = '700 28px Georgia, serif';
  if (line2) {
    ctx.fillText(line1, 124, 48, 216);
    ctx.font = '600 23px Georgia, serif';
    ctx.fillText(line2, 124, 84, 216);
  } else {
    ctx.fillText(line1, 124, 64, 216);
  }
  ctx.restore();

  // 3. Bottom-right (260, 112, 248, 320): Sidewalk wood-framed A-frame chalkboard
  ctx.save();
  ctx.translate(260, 112);
  ctx.fillStyle = '#5c3c24';
  ctx.fillRect(0, 0, 248, 320);
  ctx.fillStyle = '#1f2624';
  ctx.fillRect(16, 16, 216, 288);
  ctx.fillStyle = '#f5ecd7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'italic 600 25px Georgia, serif';
  ctx.fillText('OUVERT · BONJOUR', 124, 68, 196);
  ctx.strokeStyle = 'rgba(245,236,215,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(36, 90);
  ctx.lineTo(212, 90);
  ctx.stroke();
  ctx.fillStyle = '#ffe29c';
  ctx.font = '700 25px system-ui, sans-serif';
  wrapText(ctx, chalkFr, 124, 148, 192, 34);
  ctx.fillStyle = 'rgba(245,236,215,0.78)';
  ctx.font = '500 19px system-ui, sans-serif';
  wrapText(ctx, chalkEn, 124, 236, 192, 28);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface StaticGeoPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  uvRect?: readonly [uMin: number, vMin: number, uMax: number, vMax: number];
}

interface ColoredGeoPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  color: number;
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

function parseHexColor(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) || 0x2b241d;
}

const SHOP_CULL_DIST_M = 220;
const SHOP_INTERIOR_CULL_DIST_M = 120;
const SHOP_CULL_DIST_SQ = SHOP_CULL_DIST_M * SHOP_CULL_DIST_M;
const SHOP_INTERIOR_CULL_DIST_SQ = SHOP_INTERIOR_CULL_DIST_M * SHOP_INTERIOR_CULL_DIST_M;

// Atlas UV rects for 512x448 sign atlas (flipY=true => v = 1 - y/448)
const SIGN_UV_FASCIA = [0 / 512, 1 - 96 / 448, 512 / 512, 1 - 0 / 448] as const;
const SIGN_UV_BLADE = [4 / 512, 1 - 240 / 448, 252 / 512, 1 - 112 / 448] as const;
const SIGN_UV_CHALK = [260 / 512, 1 - 432 / 448, 508 / 512, 1 - 112 / 448] as const;

interface ShopCullEntry {
  root: THREE.Group;
  detail: THREE.Group;
  x: number;
  z: number;
}

/**
 * Manages 47 true 3D recessed "Look-Inside" French Montreal shops & bakeries:
 * static parts are merged by shared material (~57 -> 6-8 meshes/shop) with per-shop
 * Loi 101 signage atlases, transparent reflective glass, night-glow pendant lamps,
 * and distance culling (`220 m` full shop, `120 m` interior micro-details).
 */
export class MontrealShopsManager {
  readonly group = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly shopEntries: ShopCullEntry[] = [];
  private readonly lampMat: THREE.MeshStandardMaterial;
  private readonly interiorWallMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshPhysicalMaterial;

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-look-inside-shops';

    // Shared materials (merged static buckets -> ~6-8 draw calls/shop, high visual richness)
    const floorTex = createCheckFloorTexture();
    if (floorTex) this.disposables.push(floorTex);

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0x3b2a17,
      emissiveIntensity: 0.25,
    });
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

    this.disposables.push(
      floorMat,
      this.interiorWallMat,
      shellSolidMat,
      interiorPropsMat,
      this.lampMat,
      this.glassMat,
      oldMontrealGreystoneMat,
    );

    // Template primitive geometries (merged per shop, disposed after construction loop)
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

    // Reusable merged interior room shell (shared across all 47 shops -> 1 GPU buffer!)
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
      { geo: extSideGeo, matrix: makePartMatrix(-interiorW * 0.5 - 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04) },
      { geo: extSideGeo, matrix: makePartMatrix(interiorW * 0.5 + 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04) },
      { geo: extPlinthGeo, matrix: makePartMatrix(0, -0.6, -interiorD * 0.5 - 0.04) },
      { geo: stonePierGeo, matrix: makePartMatrix(-interiorW * 0.5 - 0.24, interiorH * 0.5 + 0.34, 0.06) },
      { geo: stonePierGeo, matrix: makePartMatrix(interiorW * 0.5 + 0.24, interiorH * 0.5 + 0.34, 0.06) },
    ]);
    const sharedSignsGeo = mergeStaticTexturedGeos([
      { geo: fasciaGeo, matrix: makePartMatrix(0, interiorH + 0.34, 0.12), uvRect: SIGN_UV_FASCIA },
      { geo: bladeSignGeo, matrix: makePartMatrix(-interiorW * 0.5 + 0.2, interiorH - 0.18, 0.72), uvRect: SIGN_UV_BLADE },
      { geo: aFrameGeo, matrix: makePartMatrix(2.15, 0.41, 0.88, -0.18, -0.3, 0), uvRect: SIGN_UV_CHALK },
    ]);

    const buildInteriorMicroGeo = (variant: 'bakery' | 'florist' | 'bookshop'): THREE.BufferGeometry => {
      const parts: ColoredGeoPart[] = [];
      // Counter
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

      // Interior wall chalkboard menu
      parts.push({ geo: menuWallGeo, matrix: makePartMatrix(-0.2, 2.28, -interiorD + 0.14), color: 0x1b2421 });

      // Pendant lamp cords & shades
      for (const lx of [-1.45, 0.0, 1.45]) {
        parts.push({ geo: lampCordGeo, matrix: makePartMatrix(lx, 2.95, -1.2), color: 0x20242b });
        parts.push({ geo: lampShadeGeo, matrix: makePartMatrix(lx, 2.48, -1.2), color: 0x20242b });
      }

      // Bistro table, cup & seated patron silhouette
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

    this.disposables.push(
      floorGeo,
      awningGeo,
      sharedInteriorRoomGeo,
      sharedLampBulbsGeo,
      sharedGlassBasicGeo,
      sharedGlassBakeryGeo,
      sharedOldMtlGreystoneGeo,
      sharedSignsGeo,
      sharedBakeryInteriorGeo,
      sharedFloristInteriorGeo,
      sharedBookInteriorGeo,
    );

    const awningMatCache = new Map<string, THREE.MeshStandardMaterial>();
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
          { geo: extSideGeo, matrix: makePartMatrix(-interiorW * 0.5 - 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04), color: 0x7a5c4c },
          { geo: extSideGeo, matrix: makePartMatrix(interiorW * 0.5 + 0.14, interiorH * 0.5 + 0.08, -interiorD * 0.5 - 0.04), color: 0x7a5c4c },
          { geo: extRoofGeo, matrix: makePartMatrix(0, interiorH + 0.62, -interiorD * 0.5 - 0.02), color: 0x4b4a46 },
          { geo: extPlinthGeo, matrix: makePartMatrix(0, -0.6, -interiorD * 0.5 - 0.04), color: 0x4b4a46 },
        );
      }

      // Storefront timber frame & blade bracket
      parts.push(
        { geo: kickplateGeo, matrix: makePartMatrix(0, 0.31, 0.02), color: trimCol },
        { geo: mullionHGeo, matrix: makePartMatrix(0, interiorH - 0.1, 0.02), color: trimCol },
        { geo: mullionVGeo, matrix: makePartMatrix(-interiorW * 0.5, interiorH * 0.5, 0.02), color: trimCol },
        { geo: mullionVGeo, matrix: makePartMatrix(interiorW * 0.5, interiorH * 0.5, 0.02), color: trimCol },
        { geo: mullionVGeo, matrix: makePartMatrix(1.05, interiorH * 0.5, 0.02, 0, 0, 0, 0.65, 1, 0.65), color: trimCol },
        { geo: bladeBracketGeo, matrix: makePartMatrix(-interiorW * 0.5 + 0.2, interiorH + 0.1, 0.65), color: 0x20242b },
      );

      // Montreal window flower box & red geraniums under sill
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
      this.disposables.push(geo);
      return geo;
    };

    for (const shop of HERO_MONTREAL_SHOPS) {
      const isOldMontreal =
        shop.neighborhoodEn === 'Old Montreal' || shop.neighborhoodEn === 'Place Jacques-Cartier';
      const isBakeryLike =
        shop.category === 'bakery' || shop.category === 'cafe' || shop.category === 'epicerie';
      const gy = sampleGroundY(shop.x, shop.z);

      const shopObj = new THREE.Group();
      shopObj.name = shop.id;
      shopObj.position.set(shop.x, gy, shop.z);
      shopObj.rotation.y = shop.rotY;

      let awningMat = awningMatCache.get(shop.awningHex);
      if (!awningMat) {
        const awTex = createStripedAwningTexture(shop.awningHex);
        if (awTex) this.disposables.push(awTex);
        awningMat = new THREE.MeshStandardMaterial({
          map: awTex,
          color: 0xffffff,
          roughness: 0.88,
        });
        awningMatCache.set(shop.awningHex, awningMat);
        this.disposables.push(awningMat);
      }

      // 1. Merged solid exterior shell + storefront frame + flower box (1 mesh; +1 greystone in Old Montreal)
      const shellMesh = new THREE.Mesh(getShellSolidGeo(isOldMontreal, shop.trimHex), shellSolidMat);
      shopObj.add(shellMesh);
      if (isOldMontreal) {
        const greyMesh = new THREE.Mesh(sharedOldMtlGreystoneGeo, oldMontrealGreystoneMat);
        shopObj.add(greyMesh);
      }

      // 2. Merged warm-glowing recessed interior walls + ceiling (1 mesh)
      const interiorRoomMesh = new THREE.Mesh(sharedInteriorRoomGeo, this.interiorWallMat);
      shopObj.add(interiorRoomMesh);

      // 3. Merged glowing pendant lamp bulbs (1 mesh, stays visible for night ambience up to 220 m)
      const lampBulbsMesh = new THREE.Mesh(sharedLampBulbsGeo, this.lampMat);
      shopObj.add(lampBulbsMesh);

      // 4. Striped sloped awning (1 mesh)
      const awning = new THREE.Mesh(awningGeo, awningMat);
      awning.position.set(0, interiorH - 0.18, 0.68);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      shopObj.add(awning);

      // 5. Merged transparent reflective storefront glass (+ bakery sneeze glass) (1 mesh)
      const glassMesh = new THREE.Mesh(
        isBakeryLike ? sharedGlassBakeryGeo : sharedGlassBasicGeo,
        this.glassMat,
      );
      shopObj.add(glassMesh);

      // 6. Merged per-shop French Loi 101 signage atlas: fascia + blade + sidewalk chalkboard (1 mesh)
      const signAtlasTex = createShopSignAtlasTexture(
        shop.nameFr,
        shop.trimHex,
        shop.awningHex,
        shop.chalkboardFr,
        shop.chalkboardEn,
      );
      if (signAtlasTex) {
        this.disposables.push(signAtlasTex);
        const signMat = new THREE.MeshStandardMaterial({
          map: signAtlasTex,
          roughness: 0.5,
          emissive: 0xffe4b3,
          emissiveMap: signAtlasTex,
          emissiveIntensity: 0.16,
        });
        this.disposables.push(signMat);
        const signsMesh = new THREE.Mesh(sharedSignsGeo, signMat);
        shopObj.add(signsMesh);
      }

      // 7. Interior micro-details subgroup (culled beyond 120 m: checkerboard floor + merged furnishings)
      const detailGroup = new THREE.Group();
      detailGroup.name = `${shop.id}-interior`;
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.position.set(0, 0.06, -interiorD * 0.5);
      const microGeo = isBakeryLike
        ? sharedBakeryInteriorGeo
        : shop.category === 'florist'
          ? sharedFloristInteriorGeo
          : sharedBookInteriorGeo;
      const microMesh = new THREE.Mesh(microGeo, interiorPropsMat);
      detailGroup.add(floor, microMesh);
      shopObj.add(detailGroup);

      this.group.add(shopObj);
      this.shopEntries.push({
        root: shopObj,
        detail: detailGroup,
        x: shop.x,
        z: shop.z,
      });
    }

    // Dispose transient template geometries that were baked into merged buffers
    for (const tmpGeo of [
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
    ]) {
      tmpGeo.dispose();
    }
  }

  /**
   * Distance-cull each shop beyond 220 m and interior micro-details beyond 120 m (zero allocations).
   */
  updateVisibility(camX: number, camZ: number): void {
    const entries = this.shopEntries;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const dx = e.x - camX;
      const dz = e.z - camZ;
      const distSq = dx * dx + dz * dz;
      const showShop = distSq <= SHOP_CULL_DIST_SQ;
      e.root.visible = showShop;
      if (showShop) {
        e.detail.visible = distSq <= SHOP_INTERIOR_CULL_DIST_SQ;
      }
    }
  }

  updateMood(isNight: boolean, isGolden: boolean, isBlueHour = false): void {
    const glow = isNight || isBlueHour ? 2.2 : isGolden ? 1.7 : 1.0;
    this.lampMat.emissiveIntensity = glow;
    this.interiorWallMat.emissiveIntensity = isNight || isBlueHour ? 0.62 : isGolden ? 0.42 : 0.22;
    this.glassMat.opacity = isNight || isBlueHour ? 0.16 : 0.22;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.shopEntries.length = 0;
    this.group.clear();
  }
}
