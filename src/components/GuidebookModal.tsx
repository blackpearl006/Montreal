import { useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Compass,
  MapPin,
  Navigation,
  Route,
  X,
} from 'lucide-react';
import type {
  GuidebookChapter,
  GuidebookChapterId,
  GuidebookEntry,
  Locale,
} from '../world/types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useViewportProfile } from '../hooks/useViewportProfile';
import { formatDistanceM } from './hud/types';

/**
 * Self-contained default 5-chapter bilingual Montréal Guidebook catalog.
 * Integrator can pass `chapters` from `src/world/data/guidebookData.ts` directly
 * to override or extend these chapters without modifying modal layout or callbacks.
 */
export const DEFAULT_GUIDEBOOK_CHAPTERS: readonly GuidebookChapter[] = [
  {
    id: 'murals',
    number: '01',
    titleEn: 'Iconic Murals',
    titleFr: 'Murales emblématiques',
    subtitleEn: 'Leonard Cohen tributes & Saint-Laurent open-air gallery',
    subtitleFr: 'Hommages à Leonard Cohen et galerie à ciel ouvert sur Saint-Laurent',
    entries: [
      {
        id: 'guide-cohen-crescent',
        chapterId: 'murals',
        titleEn: 'Leonard Cohen — "Tower of Songs"',
        titleFr: 'Leonard Cohen — « Tower of Songs »',
        subtitleEn: '21-storey tribute by El Mac & Gene Pendon',
        subtitleFr: 'Hommage de 21 étages par El Mac et Gene Pendon',
        descriptionEn:
          'Montreal’s monumental portrait of Leonard Cohen rising above Rue Crescent in the heart of downtown.',
        descriptionFr:
          'Le portrait monumental de Leonard Cohen qui domine la rue Crescent au cœur du centre-ville.',
        address: '1420 Rue Crescent',
        neighborhoodEn: 'Downtown · Ville-Marie',
        neighborhoodFr: 'Centre-ville · Ville-Marie',
        x: -601.6,
        z: 868.1,
        headingDeg: 341.0,
        tagEn: 'Mural',
        tagFr: 'Murale',
      },
      {
        id: 'guide-cohen-napoleon',
        chapterId: 'murals',
        titleEn: 'Leonard Cohen Portrait · Plateau',
        titleFr: 'Portrait de Leonard Cohen · Plateau',
        subtitleEn: 'Nine-storey mural by Kevin Ledo near Boulevard Saint-Laurent',
        subtitleFr: 'Murale de neuf étages par Kevin Ledo près du boulevard Saint-Laurent',
        descriptionEn:
          'Beloved golden-toned tribute painted on the edge of the Plateau just steps from Cohen’s longtime neighbourhood.',
        descriptionFr:
          'Célèbre fresque aux tons dorés peinte en bordure du Plateau, tout près du quartier de l’artiste.',
        address: '53 Rue Napoléon',
        neighborhoodEn: 'Plateau-Mont-Royal',
        neighborhoodFr: 'Plateau-Mont-Royal',
        x: -822.0,
        z: -1432.3,
        headingDeg: 300.0,
        tagEn: 'Mural',
        tagFr: 'Murale',
      },
      {
        id: 'guide-saint-laurent-murals',
        chapterId: 'murals',
        titleEn: 'Boulevard Saint-Laurent Street Art',
        titleFr: 'Art mural du boulevard Saint-Laurent',
        subtitleEn: 'The Main · Continuous French cafés, boutiques & large-scale murals',
        subtitleFr: 'La Main · Cafés, boutiques et fresques grand format',
        descriptionEn:
          'Cruise The Main past vibrant multi-storey murals, espresso counters, and historic greystone storefronts.',
        descriptionFr:
          'Parcourez la Main entre fresques monumentales, comptoirs espresso et vitrines historiques.',
        address: 'Boulevard Saint-Laurent',
        neighborhoodEn: 'Saint-Laurent · Plateau',
        neighborhoodFr: 'Saint-Laurent · Plateau',
        x: -229.7,
        z: -906.6,
        headingDeg: 302.9,
        spotId: 'murals',
        tagEn: 'Corridor',
        tagFr: 'Parcours',
      },
      {
        id: 'guide-plateau-mont-royal',
        chapterId: 'murals',
        titleEn: 'Avenue du Mont-Royal · Plateau',
        titleFr: 'Avenue du Mont-Royal · Plateau',
        subtitleEn: 'Wrought-iron balconies, cafés & neighbourhood murals',
        subtitleFr: 'Balcons en fer forgé, cafés et murales de quartier',
        descriptionEn:
          'Classic Plateau triplexes, bustling patios, bakeries, and alleyway art along Avenue du Mont-Royal Est.',
        descriptionFr:
          'Triplex typiques du Plateau, terrasses animées, boulangeries et art urbain sur l’avenue du Mont-Royal Est.',
        address: 'Avenue du Mont-Royal Est',
        neighborhoodEn: 'Plateau-Mont-Royal',
        neighborhoodFr: 'Plateau-Mont-Royal',
        x: -848.1,
        z: -2597.1,
        headingDeg: 33.3,
        spotId: 'plateau',
        tagEn: 'Plateau',
        tagFr: 'Plateau',
      },
    ],
  },
  {
    id: 'mount-royal',
    number: '02',
    titleEn: 'Mount Royal Overlook',
    titleFr: 'Belvédère du Mont-Royal',
    subtitleEn: 'Panoramic skyline vistas, Olmsted switchbacks & summit heritage',
    subtitleFr: 'Panoramas sur le centre-ville, chemin Olmsted et patrimoine du sommet',
    entries: [
      {
        id: 'guide-mount-royal-overlook',
        chapterId: 'mount-royal',
        titleEn: 'Kondiaronk Overlook & Chemin Olmsted',
        titleFr: 'Belvédère Kondiaronk et chemin Olmsted',
        subtitleEn: 'Iconic skyline lookout above Place Ville Marie & St. Lawrence River',
        subtitleFr: 'Point de vue emblématique sur la Place Ville Marie et le fleuve Saint-Laurent',
        descriptionEn:
          'Designed by Frederick Law Olmsted, this sweeping mountain overlook frames Montreal’s downtown towers and river horizon.',
        descriptionFr:
          'Conçu par Frederick Law Olmsted, ce belvédère surplombe les gratte-ciel du centre-ville et le fleuve Saint-Laurent.',
        address: 'Chemin Olmsted · Parc du Mont-Royal',
        neighborhoodEn: 'Mount Royal Park',
        neighborhoodFr: 'Parc du Mont-Royal',
        x: -1105.7,
        z: -879.3,
        headingDeg: 139.6,
        spotId: 'mount-royal',
        tagEn: 'Panorama',
        tagFr: 'Panorama',
      },
      {
        id: 'guide-mount-royal-cross',
        chapterId: 'mount-royal',
        titleEn: 'Mount Royal Cross',
        titleFr: 'Croix du Mont-Royal',
        subtitleEn: '31.4 m illuminated summit landmark at 209 m elevation',
        subtitleFr: 'Repère illuminé de 31,4 m perché à 209 m d’altitude',
        descriptionEn:
          'Standing guard over the island since 1924, the steel lattice cross glows across Montreal’s evening skyline.',
        descriptionFr:
          'Veillant sur l’île depuis 1924, la croix en treillis d’acier illumine le ciel montréalais dès la tombée du jour.',
        address: 'Sommet du Mont-Royal',
        neighborhoodEn: 'Mount Royal Park',
        neighborhoodFr: 'Parc du Mont-Royal',
        x: -1504.4,
        z: -448.4,
        headingDeg: 249.6,
        tagEn: 'Summit',
        tagFr: 'Sommet',
      },
      {
        id: 'guide-oratory',
        chapterId: 'mount-royal',
        titleEn: "Saint Joseph's Oratory",
        titleFr: 'Oratoire Saint-Joseph',
        subtitleEn: 'Monumental copper dome on Mount Royal’s western slope',
        subtitleFr: 'Dôme de cuivre monumental sur le versant ouest du Mont-Royal',
        descriptionEn:
          'Canada’s largest basilica rises dramatically above Côte-des-Neiges with terraced steps and sweeping mountain views.',
        descriptionFr:
          'La plus grande basilique du Canada domine Côte-des-Neiges avec ses escaliers monumentaux et sa vue sur la montagne.',
        address: '3800 Chemin Queen-Mary',
        neighborhoodEn: 'Côte-des-Neiges · Mount Royal',
        neighborhoodFr: 'Côte-des-Neiges · Mont-Royal',
        x: -3459.8,
        z: 1511.9,
        headingDeg: 313.4,
        tagEn: 'Landmark',
        tagFr: 'Monument',
      },
    ],
  },
  {
    id: 'churches',
    number: '03',
    titleEn: 'Notre-Dame & Churches',
    titleFr: 'Notre-Dame et églises',
    subtitleEn: 'La ville aux cent clochers — Neo-Gothic limestone & copper spires',
    subtitleFr: 'La ville aux cent clochers — pierre grise néogothique et flèches de cuivre',
    entries: [
      {
        id: 'guide-notre-dame',
        chapterId: 'churches',
        titleEn: 'Notre-Dame Basilica',
        titleFr: 'Basilique Notre-Dame',
        subtitleEn: "Place d'Armes · Twin 69 m Neo-Gothic limestone towers",
        subtitleFr: "Place d'Armes · Tours jumelles néogothiques de 69 m",
        descriptionEn:
          'Montreal’s crown jewel of Gothic Revival architecture, with carved triple pointed portals, leaded rose window, and gilded clock.',
        descriptionFr:
          'Joyau de l’architecture néogothique montréalaise avec ses trois portails en ogive, sa rosace vitrée et son horloge dorée.',
        address: '110 Rue Notre-Dame Ouest',
        neighborhoodEn: 'Old Montreal · Place d’Armes',
        neighborhoodFr: 'Vieux-Montréal · Place d’Armes',
        x: 855.0,
        z: 30.0,
        headingDeg: 113.9,
        spotId: 'notre-dame',
        tagEn: 'Featured',
        tagFr: 'À voir',
      },
      {
        id: 'guide-mary-queen',
        chapterId: 'churches',
        titleEn: 'Mary, Queen of the World Cathedral',
        titleFr: 'Cathédrale Marie-Reine-du-Monde',
        subtitleEn: '77 m verdigris-copper dome inspired by St. Peter’s in Rome',
        subtitleFr: 'Dôme de cuivre vert-de-gris de 77 m inspiré de Saint-Pierre de Rome',
        descriptionEn:
          'Monumental Renaissance-Revival cathedral presiding over Dorchester Square in the downtown skyscraper core.',
        descriptionFr:
          'Cathédrale néo-Renaissance monumentale bordant le square Dorchester au cœur des gratte-ciel.',
        address: '1085 Rue de la Cathédrale',
        neighborhoodEn: 'Downtown · Ville-Marie',
        neighborhoodFr: 'Centre-ville · Ville-Marie',
        x: -79.0,
        z: 670.9,
        headingDeg: 64.8,
        tagEn: 'Cathedral',
        tagFr: 'Cathédrale',
      },
      {
        id: 'guide-christ-church',
        chapterId: 'churches',
        titleEn: 'Christ Church Cathedral',
        titleFr: 'Cathédrale Christ Church',
        subtitleEn: '70 m Gothic Revival needle spire on Rue Sainte-Catherine',
        subtitleFr: 'Flèche néogothique de 70 m sur la rue Sainte-Catherine',
        descriptionEn:
          'A quiet limestone Anglican cathedral standing directly along Montreal’s busiest shopping promenade.',
        descriptionFr:
          'Cathédrale anglicane en pierre grise dressée au beau milieu de l’artère commerciale Sainte-Catherine.',
        address: '635 Rue Sainte-Catherine Ouest',
        neighborhoodEn: 'Downtown · Sainte-Catherine',
        neighborhoodFr: 'Centre-ville · Sainte-Catherine',
        x: -174.0,
        z: 179.8,
        headingDeg: 10.0,
        tagEn: 'Gothic',
        tagFr: 'Gothique',
      },
      {
        id: 'guide-st-patricks',
        chapterId: 'churches',
        titleEn: "St. Patrick's Basilica",
        titleFr: 'Basilique Saint-Patrick',
        subtitleEn: '1847 heritage limestone tower & emerald-copper steeple',
        subtitleFr: 'Tour de pierre de 1847 et flèche en cuivre vert',
        descriptionEn:
          'Historic focal point of Montreal’s Irish community with crisp Neo-Gothic buttresses and quiet green lawns.',
        descriptionFr:
          'Haut lieu historique de la communauté irlandaise de Montréal, entouré de contreforts néogothiques et de verdure.',
        address: '460 Boulevard René-Lévesque Ouest',
        neighborhoodEn: 'Downtown · Ville-Marie',
        neighborhoodFr: 'Centre-ville · Ville-Marie',
        x: 280.8,
        z: 138.9,
        headingDeg: 215.2,
        tagEn: 'Basilica',
        tagFr: 'Basilique',
      },
    ],
  },
  {
    id: 'downtown',
    number: '04',
    titleEn: 'Esplanade Tranquille & Downtown',
    titleFr: 'Esplanade Tranquille et centre-ville',
    subtitleEn: 'Skating rink, The Ring (L’Anneau), Centre Eaton & campus avenues',
    subtitleFr: 'Patinoire, L’Anneau, Centre Eaton et avenues universitaires',
    entries: [
      {
        id: 'guide-esplanade-tranquille',
        chapterId: 'downtown',
        titleEn: 'Esplanade Tranquille & Place des Arts',
        titleFr: 'Esplanade Tranquille et Place des Arts',
        subtitleEn: 'Outdoor skating rink, glass pavilion, Place des Arts & Centre Eaton',
        subtitleFr: 'Patinoire extérieure, pavillon vitré, Place des Arts et Centre Eaton',
        descriptionEn:
          'Civic gathering square featuring Montreal’s refrigerated skating rink, warm timber pavilion, and Sainte-Catherine boutiques.',
        descriptionFr:
          'Grande place citoyenne dotée de sa patinoire réfrigérée, de son pavillon vitré et des boutiques de la rue Sainte-Catherine.',
        address: '1442 Rue Clark · Rue Sainte-Catherine',
        neighborhoodEn: 'Downtown · Sainte-Catherine',
        neighborhoodFr: 'Centre-ville · Sainte-Catherine',
        x: 116.6,
        z: -198.9,
        headingDeg: 31.5,
        spotId: 'desjardins',
        tagEn: 'Skating Rink',
        tagFr: 'Patinoire',
      },
      {
        id: 'guide-the-ring',
        chapterId: 'downtown',
        titleEn: "The Ring (L'Anneau) & Place Ville Marie",
        titleFr: "L'Anneau et Place Ville Marie",
        subtitleEn: '30 m brushed-steel installation framing Avenue McGill College',
        subtitleFr: 'Anneau d’acier brossé de 30 m encadrant l’avenue McGill College',
        descriptionEn:
          'Suspended above the stepped Esplanade Place Ville Marie, The Ring creates a dramatic steel portal toward Mount Royal.',
        descriptionFr:
          'Suspendu au-dessus de l’Esplanade Place Ville Marie, L’Anneau crée un cadre monumental vers le mont Royal.',
        address: 'Esplanade Place Ville Marie',
        neighborhoodEn: 'Downtown · McGill College',
        neighborhoodFr: 'Centre-ville · McGill College',
        x: -201.6,
        z: 360.8,
        headingDeg: 304.4,
        spotId: 'downtown',
        tagEn: 'Downtown',
        tagFr: 'Centre-ville',
      },
      {
        id: 'guide-mcgill',
        chapterId: 'downtown',
        titleEn: 'McGill University · Roddick Gates',
        titleFr: 'Université McGill · Portail Roddick',
        subtitleEn: 'Greystone Arts Building & straight vista down McGill College',
        subtitleFr: 'Pavillon des Arts en pierre grise et perspective sur McGill College',
        descriptionEn:
          'Tree-lined historic campus gates with a direct axial view down Avenue McGill College straight through The Ring.',
        descriptionFr:
          'Portail historique bordé d’arbres offrant une perspective directe sur l’avenue McGill College et L’Anneau.',
        address: '845 Rue Sherbrooke Ouest',
        neighborhoodEn: 'McGill · Golden Square Mile',
        neighborhoodFr: 'McGill · Mille carré doré',
        x: -515.8,
        z: 143.6,
        headingDeg: 305.1,
        spotId: 'mcgill',
        tagEn: 'Campus',
        tagFr: 'Campus',
      },
      {
        id: 'guide-concordia',
        chapterId: 'downtown',
        titleEn: 'Concordia · Hall, EV & JMSB',
        titleFr: 'Concordia · Pavillons H, EV et MB',
        subtitleEn: 'Protected De Maisonneuve bike lane, student cafés & bakeries',
        subtitleFr: 'Piste cyclable De Maisonneuve, cafés et boulangeries',
        descriptionEn:
          'Lively downtown university quarter anchored by the Henry F. Hall Building, EV complex, and Guy-Concordia Metro.',
        descriptionFr:
          'Quartier universitaire vibrant autour du pavillon Hall, du complexe EV et de la station Guy-Concordia.',
        address: '1455 Boulevard De Maisonneuve Ouest',
        neighborhoodEn: 'Guy-Concordia · Downtown',
        neighborhoodFr: 'Guy-Concordia · Centre-ville',
        x: -818.5,
        z: 889.1,
        headingDeg: 215.0,
        spotId: 'concordia',
        tagEn: 'Campus',
        tagFr: 'Campus',
      },
    ],
  },
  {
    id: 'old-montreal',
    number: '05',
    titleEn: 'Old Montréal & Waterfront',
    titleFr: 'Vieux-Montréal et fleuve',
    subtitleEn: 'Cobblestone Rue Saint-Paul, Old Port & Lachine Canal bikeway',
    subtitleFr: 'Pavés de la rue Saint-Paul, Vieux-Port et piste du canal de Lachine',
    entries: [
      {
        id: 'guide-saint-paul',
        chapterId: 'old-montreal',
        titleEn: 'Rue Saint-Paul Est & Place Jacques-Cartier',
        titleFr: 'Rue Saint-Paul Est et place Jacques-Cartier',
        subtitleEn: '18th-century greystone facades, cobblestones & bistros',
        subtitleFr: 'Façades en pierre grise du XVIIIe siècle, pavés et bistros',
        descriptionEn:
          'Montreal’s oldest commercial thoroughfare, lined with historic stone warehouses, galleries, and European-style cafés.',
        descriptionFr:
          'La plus ancienne artère commerciale de Montréal, bordée d’entrepôts en pierre, galeries et cafés.',
        address: 'Rue Saint-Paul Est',
        neighborhoodEn: 'Old Montreal',
        neighborhoodFr: 'Vieux-Montréal',
        x: 1174.4,
        z: -185.8,
        headingDeg: 210.0,
        spotId: 'old-montreal',
        tagEn: 'Heritage',
        tagFr: 'Patrimoine',
      },
      {
        id: 'guide-grande-roue',
        chapterId: 'old-montreal',
        titleEn: 'La Grande Roue de Montréal',
        titleFr: 'La Grande Roue de Montréal',
        subtitleEn: '60 m observation wheel on Bassin Bonsecours Island',
        subtitleFr: 'Grande roue d’observation de 60 m sur l’île du bassin Bonsecours',
        descriptionEn:
          'Canada’s tallest observation wheel overlooking the St. Lawrence River, Old Montreal rooftops, and Parc Jean-Drapeau.',
        descriptionFr:
          'La plus haute grande roue au Canada surplombant le fleuve Saint-Laurent, le Vieux-Montréal et le parc Jean-Drapeau.',
        address: '362 Rue de la Commune Est',
        neighborhoodEn: 'Old Port · Bassin Bonsecours',
        neighborhoodFr: 'Vieux-Port · Bassin Bonsecours',
        x: 1416.0,
        z: -380.0,
        headingDeg: 108.0,
        spotId: 'la-grande-roue',
        tagEn: 'Waterfront',
        tagFr: 'Fleuve',
      },
      {
        id: 'guide-science-centre',
        chapterId: 'old-montreal',
        titleEn: 'Montréal Science Centre & IMAX®TELUS',
        titleFr: 'Centre des sciences et IMAX®TELUS',
        subtitleEn: 'Quai King-Edward · Habitat 67 & Biosphère horizon views',
        subtitleFr: 'Quai King-Edward · Vues sur Habitat 67 et la Biosphère',
        descriptionEn:
          'Waterfront piers opening directly onto the St. Lawrence skyline with Habitat 67 and the geodesic Biosphère across the river.',
        descriptionFr:
          'Quais riverains ouvrant directement sur Habitat 67 et le dôme géodésique de la Biosphère au large.',
        address: '2 Rue de la Commune Ouest',
        neighborhoodEn: 'Old Port · Quai King-Edward',
        neighborhoodFr: 'Vieux-Port · Quai King-Edward',
        x: 1218.0,
        z: 22.0,
        headingDeg: 18.0,
        spotId: 'old-port-science',
        tagEn: 'Old Port',
        tagFr: 'Vieux-Port',
      },
      {
        id: 'guide-lachine-canal',
        chapterId: 'old-montreal',
        titleEn: 'Lachine Canal · Griffintown',
        titleFr: 'Canal de Lachine · Griffintown',
        subtitleEn: 'Scenic waterfront cycling path, locks & heritage grain silos',
        subtitleFr: 'Piste cyclable riveraine, écluses et silos patrimoniaux',
        descriptionEn:
          'Ride along one of North America’s premier urban bikeways connecting Old Montreal to Atwater Market.',
        descriptionFr:
          'Roulez sur l’une des plus belles pistes cyclables urbaines d’Amérique du Nord, du Vieux-Montréal au marché Atwater.',
        address: 'Piste du Canal-de-Lachine',
        neighborhoodEn: 'Griffintown · Lachine Canal',
        neighborhoodFr: 'Griffintown · Canal de Lachine',
        x: 690.4,
        z: 1695.7,
        headingDeg: 53.45,
        spotId: 'lachine-canal',
        tagEn: 'Bikeway',
        tagFr: 'Piste',
      },
    ],
  },
];

export interface GuidebookModalProps {
  open: boolean;
  locale: Locale;
  isDark: boolean;
  riderX: number;
  riderZ: number;
  chapters?: readonly GuidebookChapter[];
  isAutoTourActive?: boolean;
  onVisitEntry: (entry: GuidebookEntry) => void;
  onAutoRideEntry: (entry: GuidebookEntry) => void;
  onToggleAutoTour?: () => void;
  onClose: () => void;
}

/**
 * Apple-frosted bilingual Montréal Guidebook ("Book") modal (`G` shortcut).
 * 5 curated chapters with instant Visit teleport and street-by-street Auto-Ride actions.
 */
export function GuidebookModal({
  open,
  locale,
  isDark,
  riderX,
  riderZ,
  chapters = DEFAULT_GUIDEBOOK_CHAPTERS,
  isAutoTourActive = false,
  onVisitEntry,
  onAutoRideEntry,
  onToggleAutoTour,
  onClose,
}: GuidebookModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();
  const viewport = useViewportProfile();

  const [activeChapterId, setActiveChapterId] = useState<GuidebookChapterId>(
    () => chapters[0]?.id ?? 'murals',
  );

  useFocusTrap(dialogRef, open, onClose, closeBtnRef);

  const activeChapter = useMemo(
    () => chapters.find((ch) => ch.id === activeChapterId) ?? chapters[0],
    [chapters, activeChapterId],
  );

  if (!open || typeof document === 'undefined' || !activeChapter) return null;

  const isFr = locale === 'fr';
  const isPhoneLandscape = viewport.screenClass === 'phone-landscape';
  const mutedCls = isDark ? 'text-slate-300' : 'text-[#52525b]';
  const subtleCardCls = isDark
    ? 'border-white/10 bg-white/[0.05]'
    : 'border-black/8 bg-white/65';
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-sm sm:items-center"
      style={{
        paddingTop: 'max(8px, env(safe-area-inset-top))',
        paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(8px, env(safe-area-inset-left))',
        paddingRight: 'max(8px, env(safe-area-inset-right))',
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`apple-modal flex max-h-[calc(100dvh-16px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] outline-none ${
          isPhoneLandscape ? 'p-3' : 'p-4 sm:p-6'
        } ${isDark ? 'apple-glass-dark' : 'apple-glass'}`}
      >
        {/* Header */}
        <div className={`flex items-start justify-between gap-3 ${isPhoneLandscape ? 'mb-2' : 'mb-4'}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                isDark ? 'bg-[#0071e3]/25 text-[#60a5fa]' : 'bg-[#0071e3]/12 text-[#0071e3]'
              }`}
            >
              <BookOpen className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2
                id={titleId}
                className={`truncate font-semibold tracking-[-0.02em] ${
                  isPhoneLandscape ? 'text-base' : 'text-lg sm:text-xl'
                }`}
              >
                {isFr ? 'Guide de Montréal' : 'Montréal Guidebook'}
              </h2>
              <p
                id={descId}
                className={`truncate text-xs ${isPhoneLandscape ? 'hidden sm:block' : ''} ${mutedCls}`}
              >
                {isFr
                  ? '5 chapitres choisis — téléportez-vous ou lancez une Visite auto.'
                  : '5 curated chapters — visit instantly or start an Auto-Ride route.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onToggleAutoTour && (
              <button
                type="button"
                onClick={() => {
                  onToggleAutoTour();
                  onClose();
                }}
                aria-pressed={isAutoTourActive}
                style={{ touchAction: 'manipulation' }}
                className={`apple-btn flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold ${focusCls} ${
                  isAutoTourActive
                    ? 'bg-[#0071e3] text-white'
                    : isDark
                      ? 'bg-white/12 text-white hover:bg-white/18'
                      : 'bg-black/7 text-[#1d1d1f] hover:bg-black/12'
                }`}
              >
                <Route className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {isAutoTourActive
                    ? isFr
                      ? 'Arrêter la visite'
                      : 'Stop Tour'
                    : isFr
                      ? 'Visite auto de la ville'
                      : 'City Auto-Ride Tour'}
                </span>
                <span className="sm:hidden">{isFr ? 'Tour' : 'Tour'}</span>
              </button>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label={isFr ? 'Fermer le guide' : 'Close guidebook'}
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn -mr-1 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full ${focusCls}`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  isDark ? 'bg-white/10 hover:bg-white/18' : 'bg-black/6 hover:bg-black/12'
                }`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Chapter Tabs (horizontal scroll, >= 44px touch targets) */}
        <div
          role="tablist"
          aria-label={isFr ? 'Chapitres du guide' : 'Guidebook chapters'}
          className="thin-scroll -mx-1 mb-2.5 flex items-center gap-1 overflow-x-auto px-1 pb-0.5 md:hidden"
        >
          {chapters.map((ch) => {
            const active = ch.id === activeChapter.id;
            return (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveChapterId(ch.id)}
                style={{ touchAction: 'pan-x' }}
                className={`apple-btn inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold ${focusCls} ${
                  active
                    ? 'bg-[#0071e3] text-white shadow-xs'
                    : isDark
                      ? 'bg-white/8 text-slate-200 hover:bg-white/14'
                      : 'bg-black/6 text-[#1d1d1f] hover:bg-black/10'
                }`}
              >
                <span className="font-mono text-[10px] opacity-75">{ch.number}</span>
                <span>{isFr ? ch.titleFr : ch.titleEn}</span>
              </button>
            );
          })}
        </div>

        {/* Two-Pane Editorial Book Spread (desktop) / Single Scroll Pane (mobile) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-12">
          {/* Desktop Left Spine: Table of Contents */}
          <nav
            aria-label={isFr ? 'Table des matières' : 'Table of contents'}
            className={`hidden flex-col gap-1 overflow-y-auto rounded-2xl border p-2 thin-scroll md:col-span-4 md:flex ${
              isDark ? 'border-white/10 bg-white/[0.03]' : 'border-black/8 bg-black/[0.025]'
            }`}
          >
            <div className={`px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
              {isFr ? 'Chapitres' : 'Chapters'}
            </div>
            {chapters.map((ch) => {
              const active = ch.id === activeChapter.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChapterId(ch.id)}
                  aria-current={active ? 'page' : undefined}
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex min-h-[48px] w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${focusCls} ${
                    active
                      ? 'bg-[#0071e3] text-white shadow-sm'
                      : isDark
                        ? 'text-slate-100 hover:bg-white/10'
                        : 'text-[#1d1d1f] hover:bg-black/6'
                  }`}
                >
                  <span
                    className={`mt-0.5 font-mono text-[11px] font-semibold ${
                      active ? 'text-white/80' : mutedCls
                    }`}
                  >
                    {ch.number}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">
                      {isFr ? ch.titleFr : ch.titleEn}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[10.5px] ${
                        active ? 'text-white/85' : mutedCls
                      }`}
                    >
                      {ch.entries.length}{' '}
                      {isFr ? 'arrêts' : ch.entries.length === 1 ? 'stop' : 'stops'}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right Page: Active Chapter Entries */}
          <section
            aria-label={isFr ? activeChapter.titleFr : activeChapter.titleEn}
            className="thin-scroll flex min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5 md:col-span-8"
          >
            <div className="px-0.5">
              <div className="flex items-baseline gap-2">
                <span className={`font-mono text-xs font-semibold ${isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]'}`}>
                  {isFr ? `Chapitre ${activeChapter.number}` : `Chapter ${activeChapter.number}`}
                </span>
                <span className={`text-[11px] ${mutedCls}`}>
                  · {activeChapter.entries.length}{' '}
                  {isFr ? 'lieux' : 'stops'}
                </span>
              </div>
              <h3 className="mt-0.5 text-base font-bold tracking-[-0.015em] sm:text-lg">
                {isFr ? activeChapter.titleFr : activeChapter.titleEn}
              </h3>
              <p className={`text-xs ${mutedCls}`}>
                {isFr ? activeChapter.subtitleFr : activeChapter.subtitleEn}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {activeChapter.entries.map((entry) => {
                const distM = Math.hypot(entry.x - riderX, entry.z - riderZ);
                return (
                  <article
                    key={entry.id}
                    className={`rounded-2xl border p-3.5 transition-colors ${subtleCardCls}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-semibold tracking-[-0.01em]">
                            {isFr ? entry.titleFr : entry.titleEn}
                          </h4>
                          {(entry.tagEn || entry.tagFr) && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isDark
                                  ? 'bg-[#0071e3]/25 text-[#93c5fd]'
                                  : 'bg-[#0071e3]/10 text-[#0071e3]'
                              }`}
                            >
                              {isFr ? (entry.tagFr ?? entry.tagEn) : (entry.tagEn ?? entry.tagFr)}
                            </span>
                          )}
                        </div>

                        <p className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium ${mutedCls}`}>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                            <span>
                              {isFr ? entry.neighborhoodFr : entry.neighborhoodEn}
                            </span>
                          </span>
                          {entry.address && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{entry.address}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDistanceM(distM)}</span>
                        </p>
                      </div>
                    </div>

                    <p className={`mt-1.5 text-xs leading-relaxed ${mutedCls}`}>
                      {isFr ? entry.descriptionFr : entry.descriptionEn}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onVisitEntry(entry);
                          onClose();
                        }}
                        style={{ touchAction: 'manipulation' }}
                        className={`apple-btn inline-flex min-h-[44px] min-w-[104px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 text-xs font-semibold text-white shadow-xs hover:brightness-110 sm:flex-none ${focusCls}`}
                      >
                        <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isFr ? 'Visiter' : 'Visit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAutoRideEntry(entry);
                          onClose();
                        }}
                        style={{ touchAction: 'manipulation' }}
                        className={`apple-btn inline-flex min-h-[44px] min-w-[116px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold sm:flex-none ${focusCls} ${
                          isDark
                            ? 'bg-white/12 text-white hover:bg-white/20'
                            : 'bg-black/7 text-[#1d1d1f] hover:bg-black/12'
                        }`}
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isFr ? 'Visite auto' : 'Auto-Ride'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
