import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bike,
  Check,
  Coffee,
  Compass,
  Landmark,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CafeEntry,
  LiveBixiDock,
  Locale,
  MetroLine,
  MontrealMomentDef,
  NeighborhoodSpot,
  PoiKind,
  SearchCategory,
  TourMomentId,
  WaypointTarget,
  WorldManifest,
} from '../world/types';
import {
  FEATURED_MONTREAL_CAFES,
  MONTREAL_MOMENTS,
  MONTREAL_SPOTS,
  getTourMoments,
} from '../world/types';
import type { RoadSegmentIndex } from '../world/chunkBuilder';
import { TerrainHeightSampler, WATER_THRESHOLD_M } from '../world/terrainHeight';
import { normalizeDiacritics } from '../utils/a11y';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useViewportProfile } from '../hooks/useViewportProfile';
import { StmLineBadge, StmMetroLogo, drawStmMetroCanvasIcon } from './StmLineBadge';

export interface MapModalProps {
  open: boolean;
  locale: Locale;
  isDark: boolean;
  manifest: WorldManifest;
  riderX: number;
  riderZ: number;
  riderHeadingRad?: number;
  roads?: RoadSegmentIndex[];
  bixiDocks: LiveBixiDock[];
  loadedCafes?: CafeEntry[];
  activeWaypoint?: WaypointTarget | null;
  unlockedMoments?: TourMomentId[];
  onSelectMoment?: (moment: MontrealMomentDef) => void;
  onSelectTourMoment?: (
    spotId: string,
    momentId: TourMomentId,
    titleEn: string,
    titleFr: string,
    targetX: number,
    targetZ: number,
  ) => void;
  onPinWaypoint?: (target: WaypointTarget | null) => void;
  onClose: () => void;
  onJumpSpot: (spot: NeighborhoodSpot) => void;
  onJumpXZ: (x: number, z: number, headingDeg?: number) => void;
}

/** Bagel Squirrel tour stop world coordinates in downtown park plaza. */
const SQUIRREL_TOUR_COORDS = { x: -145, z: 595 } as const;

interface MapCamera {
  zoom: number;
  cx: number;
  cz: number;
}

interface StmLinePolyline {
  key: MetroLine;
  color: string;
  pointsXZ: [number, number][];
}

interface MapPoiItem {
  id: string;
  kind: PoiKind;
  labelEn: string;
  labelFr: string;
  subtitleEn: string;
  subtitleFr: string;
  x: number;
  z: number;
  lines?: MetroLine[];
  isTransfer?: boolean;
  spot?: NeighborhoodSpot;
  bixi?: LiveBixiDock;
  cafeKind?: number;
  spawnX?: number;
  spawnZ?: number;
  headingDeg?: number;
  searchNorm: string;
  distanceM: number;
}

interface IconicLandmarkDef {
  id: string;
  nameEn: string;
  nameFr: string;
  subtitleEn: string;
  subtitleFr: string;
  x: number;
  z: number;
  spawnX?: number;
  spawnZ?: number;
  headingDeg?: number;
}

const ICONIC_LANDMARKS: IconicLandmarkDef[] = [
  {
    id: 'lm-biosphere',
    nameEn: 'Biosphère',
    nameFr: 'Biosphère',
    subtitleEn: 'Parc Jean-Drapeau · Geodesic Dome',
    subtitleFr: 'Parc Jean-Drapeau · Dôme géodésique',
    x: 2855.5,
    z: -1022.4,
    spawnX: 2825.7,
    spawnZ: -1093.1,
    headingDeg: 157.1,
  },
  {
    id: 'lm-habitat-67',
    nameEn: 'Habitat 67',
    nameFr: 'Habitat 67',
    subtitleEn: 'Cité-du-Havre · Brutalist Landmark',
    subtitleFr: 'Cité-du-Havre · Architecture emblématique',
    x: 1903.6,
    z: 544.5,
    spawnX: 1840.9,
    spawnZ: 578.4,
    headingDeg: 61.6,
  },
  {
    id: 'lm-farine-five-roses',
    nameEn: 'Farine Five Roses',
    nameFr: 'Farine Five Roses',
    subtitleEn: 'Lachine Canal · Heritage Neon Sign',
    subtitleFr: 'Canal de Lachine · Enseigne lumineuse',
    x: 1131.3,
    z: 1244.7,
    spawnX: 1147.3,
    spawnZ: 1299.0,
    headingDeg: 343.5,
  },
  {
    id: 'lm-oratoire-st-joseph',
    nameEn: 'Oratoire Saint-Joseph',
    nameFr: 'Oratoire Saint-Joseph',
    subtitleEn: 'Côte-des-Neiges · Mount Royal Summit',
    subtitleFr: 'Côte-des-Neiges · Versant du Mont-Royal',
    x: -3520.0,
    z: 1455.0,
    spawnX: -3459.8,
    spawnZ: 1511.9,
    headingDeg: 313.4,
  },
  {
    id: 'lm-pont-jacques-cartier',
    nameEn: 'Pont Jacques-Cartier',
    nameFr: 'Pont Jacques-Cartier',
    subtitleEn: 'Sainte-Catherine · Bridgehead Access',
    subtitleFr: 'Sainte-Catherine · Accès du pont',
    x: 1365.3,
    z: -2167.1,
    spawnX: 1359.9,
    spawnZ: -2211.9,
    headingDeg: 173.1,
  },
  {
    id: 'lm-mount-royal-cross',
    nameEn: 'Croix du Mont-Royal',
    nameFr: 'Croix du Mont-Royal',
    subtitleEn: 'Mount Royal Summit · 209 m',
    subtitleFr: 'Sommet du Mont-Royal · 209 m',
    x: -1544.8,
    z: -433.4,
    spawnX: -1504.4,
    spawnZ: -448.4,
    headingDeg: 249.6,
  },
  {
    id: 'lm-place-ville-marie',
    nameEn: 'Place Ville Marie',
    nameFr: 'Place Ville Marie',
    subtitleEn: 'Downtown · Rooftop Searchlight',
    subtitleFr: 'Centre-ville · Phare rotatif',
    x: -46.8,
    z: 366.7,
    spawnX: 17.2,
    spawnZ: 383.1,
    headingDeg: 284.4,
  },
  {
    id: 'lm-lachine-canal',
    nameEn: 'Lachine Canal · Griffintown',
    nameFr: 'Canal de Lachine · Griffintown',
    subtitleEn: 'Lachine Canal · Waterfront Bike Path',
    subtitleFr: 'Canal de Lachine · Piste cyclable riveraine',
    x: 690.4,
    z: 1695.7,
    spawnX: 690.4,
    spawnZ: 1695.7,
    headingDeg: 53.45,
  },
  {
    id: 'lm-notre-dame-basilica',
    nameEn: 'Notre-Dame Basilica',
    nameFr: 'Basilique Notre-Dame',
    subtitleEn: "Old Montreal · Place d'Armes facing 110 Rue Notre-Dame Ouest",
    subtitleFr: "Vieux-Montréal · Place d'Armes face au 110, rue Notre-Dame Ouest",
    x: 919.9,
    z: 58.8,
    spawnX: 855.0,
    spawnZ: 30.0,
    headingDeg: 113.9,
  },
  {
    id: 'lm-mary-queen-of-the-world',
    nameEn: 'Mary, Queen of the World Cathedral',
    nameFr: 'Cathédrale Marie-Reine-du-Monde',
    subtitleEn: 'Downtown · Monumental Dome Church',
    subtitleFr: 'Centre-ville · Église cathédrale au grand dôme',
    x: -22.9,
    z: 644.5,
    spawnX: -79.0,
    spawnZ: 670.9,
    headingDeg: 64.8,
  },
  {
    id: 'lm-christ-church-cathedral',
    nameEn: 'Christ Church Cathedral',
    nameFr: 'Cathédrale Christ Church',
    subtitleEn: 'Sainte-Catherine · Gothic Spire Church',
    subtitleFr: 'Sainte-Catherine · Église à flèche néogothique',
    x: -166.7,
    z: 138.6,
    spawnX: -174.0,
    spawnZ: 179.8,
    headingDeg: 10.0,
  },
  {
    id: 'lm-st-patricks-basilica',
    nameEn: "St. Patrick's Basilica",
    nameFr: 'Basilique Saint-Patrick',
    subtitleEn: 'Downtown · Historic Green-Copper Church',
    subtitleFr: 'Centre-ville · Église historique au clocher vert',
    x: 239.3,
    z: 160.3,
    spawnX: 280.8,
    spawnZ: 138.9,
    headingDeg: 215.2,
  },
  {
    id: 'lm-saint-jean-baptiste',
    nameEn: 'Saint-Jean-Baptiste Church',
    nameFr: 'Église Saint-Jean-Baptiste',
    subtitleEn: 'Plateau · Twin Copper-Domed Baroque Revival Church',
    subtitleFr: 'Plateau · Église néo-baroque aux dômes de cuivre',
    x: -827.8,
    z: -1763.2,
    spawnX: -868.5,
    spawnZ: -1764.0,
    headingDeg: 63.4,
  },
  {
    id: 'lm-palais-des-congres',
    nameEn: 'Palais des congrès · AI & CV Hub',
    nameFr: 'Palais des congrès · Pôle IA et conférences',
    subtitleEn: 'Quartier international · Technicolor Glass & Conferences',
    subtitleFr: 'Quartier international · Vitraux et grands congrès',
    x: 624.1,
    z: 66.7,
    spawnX: 661.0,
    spawnZ: 88.5,
    headingDeg: 300.6,
  },
  {
    id: 'lm-quartier-des-spectacles',
    nameEn: 'Esplanade Tranquille & Place des Arts',
    nameFr: 'Esplanade Tranquille et Place des Arts',
    subtitleEn: 'Esplanade Tranquille skating rink, Place des Arts & Centre Eaton',
    subtitleFr: 'Patinoire de l’Esplanade Tranquille, Place des Arts et Centre Eaton',
    x: 152.0,
    z: -308.0,
    spawnX: 116.6,
    spawnZ: -198.9,
    headingDeg: 31.5,
  },
  {
    id: 'lm-1000-de-la-gauchetiere',
    nameEn: '1000 De La Gauchetière',
    nameFr: '1000 De La Gauchetière',
    subtitleEn: 'Downtown · Copper Pyramid Skyscraper (205 m)',
    subtitleFr: 'Centre-ville · Gratte-ciel à pyramide de cuivre',
    x: 132.1,
    z: 752.9,
    spawnX: 112.7,
    spawnZ: 676.8,
    headingDeg: 165.7,
  },
  {
    id: 'lm-marche-bonsecours',
    nameEn: 'Marché Bonsecours',
    nameFr: 'Marché Bonsecours',
    subtitleEn: 'Old Montreal · Neoclassical Hall & Silver Dome',
    subtitleFr: 'Vieux-Montréal · Halle néoclassique au dôme argenté',
    x: 1285.7,
    z: -435.0,
    spawnX: 1299.5,
    spawnZ: -403.0,
    headingDeg: 336.7,
  },
  {
    id: 'lm-aldred-building',
    nameEn: 'Aldred Building · Place d’Armes',
    nameFr: 'Édifice Aldred · Place d’Armes',
    subtitleEn: 'Old Montreal · 1931 Art Deco Limestone Tower',
    subtitleFr: 'Vieux-Montréal · Tour Art déco de 1931',
    x: 878.6,
    z: -29.5,
    spawnX: 867.6,
    spawnZ: 23.5,
    headingDeg: 11.8,
  },
  {
    id: 'lm-rue-crescent',
    nameEn: 'Rue Crescent · Nightlife & Pubs',
    nameFr: 'Rue Crescent · Bars et vie nocturne',
    subtitleEn: 'Downtown · Victorian Row, Pubs & Terrasses',
    subtitleFr: 'Centre-ville · Maisons victoriennes, pubs et terrasses',
    x: -648.0,
    z: 789.0,
    spawnX: -670.9,
    spawnZ: 820.0,
    headingDeg: 36.4,
  },
  {
    id: 'lm-saint-laurent-nightlife',
    nameEn: 'Boul. Saint-Laurent · Murals & Clubs',
    nameFr: 'Boul. Saint-Laurent · Murales et clubs',
    subtitleEn: 'The Main · Street Art, Bars & Clubs',
    subtitleFr: 'La Main · Art urbain, bars et clubs',
    x: -468.0,
    z: -945.0,
    spawnX: -415.0,
    spawnZ: -1026.7,
    headingDeg: 302.9,
  },
  {
    id: 'lm-parc-jeanne-mance',
    nameEn: 'Parc Jeanne-Mance · Tam-Tams & Squirrels',
    nameFr: 'Parc Jeanne-Mance · Tam-Tams et écureuils',
    subtitleEn: 'Mount Royal Foot · Sunday Tam-Tams & Fat Squirrels',
    subtitleFr: 'Pied du Mont-Royal · Tam-Tams du dimanche et écureuils',
    x: -1443.0,
    z: -1111.0,
    spawnX: -1481.3,
    spawnZ: -1114.9,
    headingDeg: 95.8,
  },
  {
    id: 'lm-atwater-market',
    nameEn: 'Atwater Market · Lachine Canal',
    nameFr: 'Marché Atwater · Canal de Lachine',
    subtitleEn: 'Saint-Henri · Art Deco Clocktower & Canal',
    subtitleFr: 'Saint-Henri · Tour Art déco et canal',
    x: -655.0,
    z: 2660.0,
    spawnX: -621.0,
    spawnZ: 2621.2,
    headingDeg: 221.3,
  },
];

const LINE_COLOR: Record<MetroLine, string> = {
  green: '#009e49',
  orange: '#f08122',
  yellow: '#eab308',
  blue: '#0088d6',
};

const METRO_LINES_ORDER: MetroLine[] = ['green', 'orange', 'yellow', 'blue'];

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

let stmPolylinesCache: StmLinePolyline[] | null = null;
let stmPolylinesPromise: Promise<StmLinePolyline[] | null> | null = null;

function foldSearch(text: string): string {
  return normalizeDiacritics(text)
    .replace(/['’`-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function clampCamera(cam: MapCamera, manifest: WorldManifest, w: number, h: number): MapCamera {
  const t = manifest.terrain;
  const spanX = t.maxX - t.minX;
  const spanZ = t.maxZ - t.minZ;
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom));
  const baseScale = Math.min(w / spanX, h / spanZ);
  const pxPerM = baseScale * zoom;
  const halfX = (w * 0.5) / pxPerM;
  const halfZ = (h * 0.5) / pxPerM;
  const midX = (t.minX + t.maxX) * 0.5;
  const midZ = (t.minZ + t.maxZ) * 0.5;

  const cx =
    halfX * 2 >= spanX
      ? midX
      : Math.max(t.minX + halfX, Math.min(t.maxX - halfX, cam.cx));
  const cz =
    halfZ * 2 >= spanZ
      ? midZ
      : Math.max(t.minZ + halfZ, Math.min(t.maxZ - halfZ, cam.cz));

  return { zoom, cx, cz };
}

function worldToScreen(
  x: number,
  z: number,
  cam: MapCamera,
  manifest: WorldManifest,
  w: number,
  h: number,
): [number, number] {
  const t = manifest.terrain;
  const baseScale = Math.min(w / (t.maxX - t.minX), h / (t.maxZ - t.minZ));
  const pxPerM = baseScale * cam.zoom;
  return [w * 0.5 + (x - cam.cx) * pxPerM, h * 0.5 + (z - cam.cz) * pxPerM];
}

function screenToWorld(
  sx: number,
  sy: number,
  cam: MapCamera,
  manifest: WorldManifest,
  w: number,
  h: number,
): [number, number] {
  const t = manifest.terrain;
  const baseScale = Math.min(w / (t.maxX - t.minX), h / (t.maxZ - t.minZ));
  const pxPerM = baseScale * cam.zoom;
  return [cam.cx + (sx - w * 0.5) / pxPerM, cam.cz + (sy - h * 0.5) / pxPerM];
}

async function loadStmPolylines(manifest: WorldManifest): Promise<StmLinePolyline[] | null> {
  if (stmPolylinesCache) return stmPolylinesCache;
  if (stmPolylinesPromise) return stmPolylinesPromise;

  stmPolylinesPromise = fetch('./data/stm_metro.json')
    .then((res) => (res.ok ? res.json() : null))
    .then((json: { lines?: Record<string, { color?: string; polyline?: number[][] }> } | null) => {
      if (!json?.lines) return null;
      const out: StmLinePolyline[] = [];
      for (const key of METRO_LINES_ORDER) {
        const line = json.lines[key];
        if (!line?.polyline) continue;
        const pointsXZ: [number, number][] = line.polyline.map(([lon, lat]) => [
          (lon - manifest.originLon) * manifest.metersPerDegLon,
          -(lat - manifest.originLat) * manifest.metersPerDegLat,
        ]);
        out.push({
          key,
          color: LINE_COLOR[key],
          pointsXZ,
        });
      }
      stmPolylinesCache = out;
      return out;
    })
    .catch(() => null);

  return stmPolylinesPromise;
}

export function MapModal({
  open,
  locale,
  isDark,
  manifest,
  riderX,
  riderZ,
  riderHeadingRad,
  roads,
  bixiDocks,
  loadedCafes,
  activeWaypoint,
  unlockedMoments = [],
  onSelectMoment,
  onSelectTourMoment,
  onPinWaypoint,
  onClose,
  onJumpSpot,
  onJumpXZ,
}: MapModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useFocusTrap(dialogRef, open, onClose, searchInputRef);

  const [panelTab, setPanelTab] = useState<'places' | 'moments' | 'tour'>('places');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SearchCategory>('all');
  const [lineFilter, setLineFilter] = useState<MetroLine | null>(null);
  const [stmPolylines, setStmPolylines] = useState<StmLinePolyline[] | null>(stmPolylinesCache);
  const [inspected, setInspected] = useState<MapPoiItem | null>(null);
  const [hoverTip, setHoverTip] = useState<{ item: MapPoiItem; sx: number; sy: number } | null>(
    null,
  );
  const [waterWarning, setWaterWarning] = useState(false);
  const tourMoments = useMemo(() => getTourMoments(false), []);

  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 520, h: 420 });
  const defaultCamera = useMemo<MapCamera>(() => {
    const t = manifest.terrain;
    return {
      zoom: 1,
      cx: (t.minX + t.maxX) * 0.5,
      cz: (t.minZ + t.maxZ) * 0.5,
    };
  }, [manifest.terrain]);

  const [camera, setCamera] = useState<MapCamera>(defaultCamera);
  const cameraRef = useRef<MapCamera>(camera);
  cameraRef.current = camera;

  // Reset transient modal interaction states when reopened
  useEffect(() => {
    if (!open) return;
    setWaterWarning(false);
    setHoverTip(null);
    if (activeWaypoint) {
      setCamera(
        clampCamera(
          { zoom: 2.2, cx: activeWaypoint.x, cz: activeWaypoint.z },
          manifest,
          canvasSize.w,
          canvasSize.h,
        ),
      );
    } else {
      setCamera(defaultCamera);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Lazy-load STM Metro polylines once when modal opens
  useEffect(() => {
    if (!open || stmPolylines) return;
    let active = true;
    void loadStmPolylines(manifest).then((lines) => {
      if (active && lines) setStmPolylines(lines);
    });
    return () => {
      active = false;
    };
  }, [open, manifest, stmPolylines]);

  // Observe canvas container size cleanly
  useEffect(() => {
    if (!open) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;

    const updateSize = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(240, Math.round(rect.width));
      const h = Math.max(220, Math.round(rect.height));
      setCanvasSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    updateSize();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [open]);

  const terrainSampler = useMemo(() => new TerrainHeightSampler(manifest.terrain), [manifest.terrain]);
  const isWaterOrOutOfBounds = (x: number, z: number): boolean => {
    const t = manifest.terrain;
    return (
      x < t.minX ||
      x > t.maxX ||
      z < t.minZ ||
      z > t.maxZ ||
      terrainSampler.isWater(x, z)
    );
  };

  // Cached offscreen terrain bitmap per [manifest.terrain, isDark]
  const terrainOffscreen = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const t = manifest.terrain;
    const cols = Math.max(1, t.cols - 1);
    const rows = Math.max(1, t.rows - 1);
    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d');
    if (!octx) return null;

    const img = octx.createImageData(cols, rows);
    const data = img.data;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i00 = r * t.cols + c;
        const elev =
          (t.heights[i00] +
            t.heights[i00 + 1] +
            t.heights[i00 + t.cols] +
            t.heights[i00 + t.cols + 1]) *
          0.25;

        let rr = 242;
        let gg = 241;
        let bb = 237;
        if (elev < WATER_THRESHOLD_M) {
          if (isDark) {
            rr = 19;
            gg = 36;
            bb = 56;
          } else {
            rr = 201;
            gg = 226;
            bb = 245;
          }
        } else if (elev > 68) {
          const shade = Math.min(1, (elev - 68) / 145);
          if (isDark) {
            rr = Math.round(32 + shade * 18);
            gg = Math.round(58 + shade * 24);
            bb = Math.round(45 + shade * 15);
          } else {
            rr = Math.round(188 - shade * 46);
            gg = Math.round(215 - shade * 35);
            bb = Math.round(176 - shade * 42);
          }
        } else if (isDark) {
          rr = 32;
          gg = 38;
          bb = 49;
        }

        const p = (r * cols + c) * 4;
        data[p] = rr;
        data[p + 1] = gg;
        data[p + 2] = bb;
        data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    return off;
  }, [manifest.terrain, isDark]);

  // Build unified POI catalog across Cafés, STM Metro, Landmarks & Live BIXI
  const allPois = useMemo<MapPoiItem[]>(() => {
    const items: MapPoiItem[] = [];
    const seenCafes = new Set<string>();

    const pushCafe = (
      id: string,
      name: string,
      x: number,
      z: number,
      kindCode: number,
      subEn: string,
      subFr: string,
    ) => {
      const dedupeKey = `${foldSearch(name)}@${Math.round(x / 15)}_${Math.round(z / 15)}`;
      if (seenCafes.has(dedupeKey)) return;
      seenCafes.add(dedupeKey);
      const isBakery = kindCode === 1;
      items.push({
        id,
        kind: 'cafe',
        labelEn: name,
        labelFr: name,
        subtitleEn: subEn || (isBakery ? 'Bakery & Bagels' : 'Montreal Café'),
        subtitleFr: subFr || (isBakery ? 'Boulangerie et bagels' : 'Café montréalais'),
        x,
        z,
        cafeKind: kindCode,
        searchNorm: foldSearch(`${name} ${subEn} ${subFr} cafe bakery boulangerie bagel`),
        distanceM: Math.hypot(x - riderX, z - riderZ),
      });
    };

    for (const c of FEATURED_MONTREAL_CAFES) {
      pushCafe(c.id, c.name, c.x, c.z, c.kindCode, c.neighborhoodEn, c.neighborhoodFr);
    }
    if (manifest.cafes) {
      manifest.cafes.forEach(([x, z, name, kindCode], idx) => {
        pushCafe(`manifest-cafe-${idx}`, name, x, z, kindCode, 'Montreal Café', 'Café montréalais');
      });
    }
    if (loadedCafes) {
      loadedCafes.forEach(([x, z, _rotY, name, kindCode], idx) => {
        pushCafe(`live-cafe-${idx}-${name}`, name, x, z, kindCode, 'Nearby Café', 'Café à proximité');
      });
    }

    for (const m of manifest.metroEntrances) {
      const lineWords = m.lines.join(' ');
      items.push({
        id: m.id,
        kind: 'metro',
        labelEn: m.name,
        labelFr: m.name,
        subtitleEn: m.isTransfer ? 'STM Metro · Transfer Hub' : 'STM Metro Station',
        subtitleFr: m.isTransfer ? 'Métro STM · Correspondance' : 'Station de métro STM',
        x: m.x,
        z: m.z,
        lines: m.lines,
        isTransfer: m.isTransfer,
        searchNorm: foldSearch(`${m.name} metro stm ${lineWords}`),
        distanceM: Math.hypot(m.x - riderX, m.z - riderZ),
      });
    }

    for (const spot of MONTREAL_SPOTS) {
      items.push({
        id: `spot-${spot.id}`,
        kind: 'landmark',
        labelEn: spot.nameEn,
        labelFr: spot.nameFr,
        subtitleEn: 'Featured Neighborhood',
        subtitleFr: 'Quartier vedette',
        x: spot.x,
        z: spot.z,
        spot,
        searchNorm: foldSearch(`${spot.nameEn} ${spot.nameFr} ${spot.shortEn} ${spot.shortFr} landmark`),
        distanceM: Math.hypot(spot.x - riderX, spot.z - riderZ),
      });
    }

    for (const lm of ICONIC_LANDMARKS) {
      if (MONTREAL_SPOTS.some((s) => Math.hypot(s.x - lm.x, s.z - lm.z) < 25)) {
        continue;
      }
      items.push({
        id: lm.id,
        kind: 'landmark',
        labelEn: lm.nameEn,
        labelFr: lm.nameFr,
        subtitleEn: lm.subtitleEn,
        subtitleFr: lm.subtitleFr,
        x: lm.x,
        z: lm.z,
        spawnX: lm.spawnX,
        spawnZ: lm.spawnZ,
        headingDeg: lm.headingDeg,
        searchNorm: foldSearch(`${lm.nameEn} ${lm.nameFr} ${lm.subtitleEn} ${lm.subtitleFr} landmark`),
        distanceM: Math.hypot(lm.x - riderX, lm.z - riderZ),
      });
    }

    for (const d of bixiDocks) {
      items.push({
        id: `bixi-${d.stationId}`,
        kind: 'bixi',
        labelEn: d.name,
        labelFr: d.name,
        subtitleEn: `${d.ebikesAvailable} e-bikes · ${d.classicBikesAvailable} classic · ${d.docksAvailable} docks`,
        subtitleFr: `${d.ebikesAvailable} élec. · ${d.classicBikesAvailable} class. · ${d.docksAvailable} bornes`,
        x: d.x,
        z: d.z,
        bixi: d,
        searchNorm: foldSearch(`${d.name} bixi bike ebike`),
        distanceM: Math.hypot(d.x - riderX, d.z - riderZ),
      });
    }

    return items;
  }, [manifest.cafes, manifest.metroEntrances, loadedCafes, bixiDocks, riderX, riderZ]);

  const queryTokens = useMemo(() => {
    const folded = foldSearch(query);
    return folded ? folded.split(' ') : [];
  }, [query]);

  const filteredPois = useMemo(() => {
    const isFr = locale === 'fr';
    const matches = allPois.filter((item) => {
      if (category !== 'all' && item.kind !== category) return false;
      if (lineFilter && item.kind === 'metro' && !item.lines?.includes(lineFilter)) return false;
      if (lineFilter && category === 'all' && item.kind !== 'metro') return false;
      if (queryTokens.length > 0) {
        for (const tok of queryTokens) {
          if (!item.searchNorm.includes(tok)) return false;
        }
      }
      return true;
    });

    const primaryQuery = queryTokens.join(' ');
    matches.sort((a, b) => {
      if (primaryQuery) {
        const aLabel = foldSearch(isFr ? a.labelFr : a.labelEn);
        const bLabel = foldSearch(isFr ? b.labelFr : b.labelEn);
        const aStarts = aLabel.startsWith(primaryQuery) ? 0 : 1;
        const bStarts = bLabel.startsWith(primaryQuery) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
      }
      return a.distanceM - b.distanceM;
    });
    return matches;
  }, [allPois, category, lineFilter, queryTokens, locale]);

  const matchedIds = useMemo(() => new Set(filteredPois.map((p) => p.id)), [filteredPois]);
  const hasFilterActive = queryTokens.length > 0 || category !== 'all' || lineFilter !== null;

  // Coalesced rAF canvas rendering pipeline
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { w, h } = canvasSize;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = manifest.terrain;
      const [tlX, tlY] = worldToScreen(t.minX, t.minZ, camera, manifest, w, h);
      const [brX, brY] = worldToScreen(t.maxX, t.maxZ, camera, manifest, w, h);

      // Background water fill outside terrain bounds
      ctx.fillStyle = isDark ? '#132438' : '#c9e2f5';
      ctx.fillRect(0, 0, w, h);

      // 1. Blit cached terrain offscreen ImageData
      if (terrainOffscreen) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(terrainOffscreen, tlX, tlY, brX - tlX, brY - tlY);
      }

      // 2. Loaded roads if available (local -> arterial -> REV)
      if (roads && roads.length > 0) {
        const localP = new Path2D();
        const artP = new Path2D();
        const revP = new Path2D();
        for (let i = 0; i < roads.length; i++) {
          const r = roads[i];
          const [x1, y1] = worldToScreen(r.x1, r.z1, camera, manifest, w, h);
          const [x2, y2] = worldToScreen(r.x2, r.z2, camera, manifest, w, h);
          if (Math.max(x1, x2) < -10 || Math.min(x1, x2) > w + 10) continue;
          if (Math.max(y1, y2) < -10 || Math.min(y1, y2) > h + 10) continue;
          const bucket = r.kind >= 4 ? revP : r.kind <= 1 ? artP : localP;
          bucket.moveTo(x1, y1);
          bucket.lineTo(x2, y2);
        }
        if (camera.zoom >= 2.2) {
          ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.25)';
          ctx.lineWidth = 0.9;
          ctx.stroke(localP);
        }
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.48)' : 'rgba(100, 116, 139, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke(artP);

        ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(16, 152, 114, 0.82)';
        ctx.lineWidth = 2.0;
        ctx.stroke(revP);
      }

      // 3. Colored STM Metro Line Polylines
      if (stmPolylines) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const line of stmPolylines) {
          if (line.pointsXZ.length < 2) continue;
          const dimmed = lineFilter !== null && lineFilter !== line.key;
          ctx.save();
          ctx.globalAlpha = dimmed ? 0.22 : 0.88;
          ctx.beginPath();
          const [sx0, sy0] = worldToScreen(
            line.pointsXZ[0][0],
            line.pointsXZ[0][1],
            camera,
            manifest,
            w,
            h,
          );
          ctx.moveTo(sx0, sy0);
          for (let i = 1; i < line.pointsXZ.length; i++) {
            const [sx, sy] = worldToScreen(
              line.pointsXZ[i][0],
              line.pointsXZ[i][1],
              camera,
              manifest,
              w,
              h,
            );
            ctx.lineTo(sx, sy);
          }
          ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.82)';
          ctx.lineWidth = 4.0;
          ctx.stroke();
          ctx.strokeStyle = line.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 4. Live BIXI Docks (3-state colorblind-safe: filled cyan e-bike / coral ring classic / muted empty)
      for (const item of allPois) {
        if (item.kind !== 'bixi' || !item.bixi) continue;
        const [px, py] = worldToScreen(item.x, item.z, camera, manifest, w, h);
        if (px < -12 || px > w + 12 || py < -12 || py > h + 12) continue;
        const dim = hasFilterActive && !matchedIds.has(item.id);
        ctx.save();
        ctx.globalAlpha = dim ? 0.22 : 0.92;
        if (item.bixi.ebikesAvailable > 0) {
          ctx.fillStyle = '#06b6d4';
          ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(px, py, camera.zoom >= 2.2 ? 3.2 : 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (item.bixi.bikesAvailable > 0) {
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, camera.zoom >= 2.2 ? 3.0 : 2.2, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#94a3b8';
          ctx.globalAlpha = dim ? 0.15 : 0.55;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(px, py, 2.0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Cafés (visible on zoom >= 1.8 or when cafe category / query active)
      const showAllCafes = camera.zoom >= 1.8 || category === 'cafe' || queryTokens.length > 0;
      if (showAllCafes) {
        for (const item of allPois) {
          if (item.kind !== 'cafe') continue;
          const isFeatured = !item.id.startsWith('live-cafe-');
          if (!isFeatured && camera.zoom < 2.2 && !matchedIds.has(item.id)) continue;
          const [px, py] = worldToScreen(item.x, item.z, camera, manifest, w, h);
          if (px < -12 || px > w + 12 || py < -12 || py > h + 12) continue;
          const dim = hasFilterActive && !matchedIds.has(item.id);
          ctx.save();
          ctx.globalAlpha = dim ? 0.25 : 0.96;
          ctx.fillStyle = '#d97706';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(px, py, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // Label placement greedy collision boxes
      const labelBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
      const drawLabel = (text: string, px: number, py: number, font: string, color: string) => {
        ctx.font = font;
        const metrics = ctx.measureText(text);
        const tw = Math.ceil(metrics.width);
        const th = 11;
        const padX = 7;
        const rightEdge = px + padX + tw > w - 6;
        const lx = rightEdge ? Math.max(6, px - padX - tw) : Math.max(6, px + padX);
        const ly = Math.max(14, Math.min(h - 6, py + 3));
        const box = { x1: lx - 2, y1: ly - th, x2: lx + tw + 2, y2: ly + 3 };

        for (const b of labelBoxes) {
          if (box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1) {
            return;
          }
        }
        labelBoxes.push(box);

        ctx.textAlign = 'left';
        ctx.lineWidth = 3;
        ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)';
        ctx.strokeText(text, lx, ly);
        ctx.fillStyle = color;
        ctx.fillText(text, lx, ly);
      };

      // 6. Landmarks & Spots
      for (const item of allPois) {
        if (item.kind !== 'landmark') continue;
        const [px, py] = worldToScreen(item.x, item.z, camera, manifest, w, h);
        if (px < -16 || px > w + 16 || py < -16 || py > h + 16) continue;
        const dim = hasFilterActive && !matchedIds.has(item.id);
        ctx.save();
        ctx.globalAlpha = dim ? 0.28 : 1;
        ctx.fillStyle = '#7c3aed';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (!dim && (item.spot || camera.zoom >= 1.6)) {
          drawLabel(
            locale === 'fr' ? item.labelFr : item.labelEn,
            px,
            py,
            '600 10px -apple-system, BlinkMacSystemFont, sans-serif',
            isDark ? '#f8fafc' : '#1d1d1f',
          );
        }
        ctx.restore();
      }

      // 7. 24 STM Metro Stations (official 1962 STM Montréal Métro emblem)
      for (const m of manifest.metroEntrances) {
        const [px, py] = worldToScreen(m.x, m.z, camera, manifest, w, h);
        if (px < -14 || px > w + 14 || py < -14 || py > h + 14) continue;
        const dim = hasFilterActive && !matchedIds.has(m.id);
        ctx.save();
        ctx.globalAlpha = dim ? 0.25 : 1;
        const col = LINE_COLOR[m.lines[0]] ?? '#009ee0';
        const iconR = m.isTransfer ? 7.2 : 5.8;
        drawStmMetroCanvasIcon(ctx, px, py, iconR, col);

        if (m.isTransfer && m.lines.length > 1) {
          ctx.strokeStyle = LINE_COLOR[m.lines[1]] ?? '#ffffff';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(px, py, iconR + 3.0, 0, Math.PI * 2);
          ctx.stroke();
        }

        const keyStation =
          m.isTransfer ||
          ['McGill', 'Mont-Royal', 'Jean-Drapeau', "Place d'Armes"].includes(m.name);
        if (!dim && (keyStation || camera.zoom >= 2.1 || (hasFilterActive && matchedIds.has(m.id)))) {
          drawLabel(
            m.name,
            px,
            py,
            '600 10px -apple-system, BlinkMacSystemFont, sans-serif',
            isDark ? 'rgba(245, 245, 247, 0.94)' : 'rgba(29, 29, 31, 0.9)',
          );
        }
        ctx.restore();
      }

      // 8. Active Waypoint dashed vector + beacon
      const [rx, ry] = worldToScreen(riderX, riderZ, camera, manifest, w, h);
      if (activeWaypoint) {
        const [wx, wy] = worldToScreen(activeWaypoint.x, activeWaypoint.z, camera, manifest, w, h);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(wx, wy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.beginPath();
        ctx.arc(wx, wy, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(wx, wy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Inspected POI / Pin selection halo
      if (inspected) {
        const [ix, iy] = worldToScreen(inspected.x, inspected.z, camera, manifest, w, h);
        ctx.save();
        ctx.strokeStyle = '#0071e3';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ix, iy, 9.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 9. Rider Pin + Optional Heading Chevron
      ctx.save();
      ctx.fillStyle = 'rgba(0, 113, 227, 0.24)';
      ctx.beginPath();
      ctx.arc(rx, ry, 11.5, 0, Math.PI * 2);
      ctx.fill();

      if (riderHeadingRad !== undefined && Number.isFinite(riderHeadingRad)) {
        const hx = rx + Math.sin(riderHeadingRad) * 12;
        const hy = ry - Math.cos(riderHeadingRad) * 12;
        ctx.strokeStyle = '#0071e3';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(hx, hy);
        ctx.stroke();
      }

      ctx.fillStyle = '#0071e3';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(rx, ry, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    open,
    canvasSize,
    camera,
    manifest,
    terrainOffscreen,
    roads,
    stmPolylines,
    lineFilter,
    allPois,
    hasFilterActive,
    matchedIds,
    category,
    queryTokens,
    riderX,
    riderZ,
    riderHeadingRad,
    activeWaypoint,
    inspected,
    isDark,
    locale,
  ]);

  // Non-passive wheel zoom anchored under cursor
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0022);
      const prev = cameraRef.current;
      const [wx, wz] = screenToWorld(sx, sy, prev, manifest, rect.width, rect.height);
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
      const t = manifest.terrain;
      const baseScale = Math.min(
        rect.width / (t.maxX - t.minX),
        rect.height / (t.maxZ - t.minZ),
      );
      const nextPxPerM = baseScale * nextZoom;
      const nextCx = wx - (sx - rect.width * 0.5) / nextPxPerM;
      const nextCz = wz - (sy - rect.height * 0.5) / nextPxPerM;
      setCamera(clampCamera({ zoom: nextZoom, cx: nextCx, cz: nextCz }, manifest, rect.width, rect.height));
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [open, manifest]);

  // Pointer drag pan + 2-finger pinch zoom + hit-test click/dblclick
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startCam: MapCamera;
    pinchDist: number | null;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    startCam: defaultCamera,
    pinchDist: null,
  });

  const hitTestScreen = (sx: number, sy: number, coarse: boolean): MapPoiItem | null => {
    const threshold = coarse ? 16 : 12;
    const cam = cameraRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    const w = rect ? rect.width : canvasSize.w;
    const h = rect ? rect.height : canvasSize.h;
    const showAllCafes = cam.zoom >= 1.8 || category === 'cafe' || queryTokens.length > 0;
    const priority: PoiKind[] = ['landmark', 'metro', 'cafe', 'bixi'];
    for (const kind of priority) {
      let best: MapPoiItem | null = null;
      let bestDist = threshold;
      for (const item of allPois) {
        if (item.kind !== kind) continue;
        if (kind === 'cafe') {
          if (!showAllCafes) continue;
          const isFeatured = !item.id.startsWith('live-cafe-');
          if (!isFeatured && cam.zoom < 2.2 && !matchedIds.has(item.id)) continue;
        }
        const [px, py] = worldToScreen(item.x, item.z, cam, manifest, w, h);
        const d = Math.hypot(px - sx, py - sy);
        if (d <= bestDist) {
          bestDist = d;
          best = item;
        }
      }
      if (best) return best;
    }
    return null;
  };

  const inspectWorldPoint = (wx: number, wz: number) => {
    const isWater = isWaterOrOutOfBounds(wx, wz);
    setWaterWarning(isWater);
    const customItem: MapPoiItem = {
      id: `pin-${Math.round(wx)}-${Math.round(wz)}`,
      kind: 'custom',
      labelEn: isWater ? 'St. Lawrence River' : 'Custom Map Pin',
      labelFr: isWater ? 'Fleuve Saint-Laurent' : 'Repère personnalisé',
      subtitleEn: isWater
        ? 'Water — pick dry land to ride'
        : `${Math.round(terrainSampler.getHeight(wx, wz))} m elevation`,
      subtitleFr: isWater
        ? 'Eau — choisissez la terre ferme'
        : `Altitude ${Math.round(terrainSampler.getHeight(wx, wz))} m`,
      x: wx,
      z: wz,
      searchNorm: '',
      distanceM: Math.hypot(wx - riderX, wz - riderZ),
    };
    setInspected(customItem);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      dragStateRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragStateRef.current.startCam = cameraRef.current;
      dragStateRef.current.moved = true;
      return;
    }

    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startCam: cameraRef.current,
      pinchDist: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch zoom
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const baseDist = dragStateRef.current.pinchDist;
      if (baseDist && baseDist > 8) {
        const midX = (pts[0].x + pts[1].x) * 0.5 - rect.left;
        const midY = (pts[0].y + pts[1].y) * 0.5 - rect.top;
        const prev = dragStateRef.current.startCam;
        const [wx, wz] = screenToWorld(midX, midY, prev, manifest, rect.width, rect.height);
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * (dist / baseDist)));
        const t = manifest.terrain;
        const baseScale = Math.min(
          rect.width / (t.maxX - t.minX),
          rect.height / (t.maxZ - t.minZ),
        );
        const pxPerM = baseScale * nextZoom;
        setCamera(
          clampCamera(
            {
              zoom: nextZoom,
              cx: wx - (midX - rect.width * 0.5) / pxPerM,
              cz: wz - (midY - rect.height * 0.5) / pxPerM,
            },
            manifest,
            rect.width,
            rect.height,
          ),
        );
      }
      return;
    }

    // Drag pan
    if (dragStateRef.current.active) {
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      if (!dragStateRef.current.moved && Math.hypot(dx, dy) > 5) {
        dragStateRef.current.moved = true;
        setHoverTip(null);
      }
      if (dragStateRef.current.moved) {
        const t = manifest.terrain;
        const baseScale = Math.min(
          rect.width / (t.maxX - t.minX),
          rect.height / (t.maxZ - t.minZ),
        );
        const pxPerM = baseScale * dragStateRef.current.startCam.zoom;
        setCamera(
          clampCamera(
            {
              zoom: dragStateRef.current.startCam.zoom,
              cx: dragStateRef.current.startCam.cx - dx / pxPerM,
              cz: dragStateRef.current.startCam.cz - dy / pxPerM,
            },
            manifest,
            rect.width,
            rect.height,
          ),
        );
      }
      return;
    }

    // Desktop hover tooltip
    if (e.pointerType === 'mouse') {
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = hitTestScreen(sx, sy, false);
      if (hit) {
        setHoverTip({ item: hit, sx, sy });
      } else {
        setHoverTip(null);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.active = false;
    dragStateRef.current.pinchDist = null;
    if (wasMoved || e.button !== 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = hitTestScreen(sx, sy, e.pointerType !== 'mouse');
    if (hit) {
      setWaterWarning(isWaterOrOutOfBounds(hit.x, hit.z));
      setInspected(hit);
    } else {
      const [wx, wz] = screenToWorld(sx, sy, cameraRef.current, manifest, rect.width, rect.height);
      inspectWorldPoint(wx, wz);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      dragStateRef.current.active = false;
      dragStateRef.current.moved = false;
      dragStateRef.current.pinchDist = null;
    } else if (pointersRef.current.size === 1) {
      dragStateRef.current.pinchDist = null;
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = hitTestScreen(sx, sy, false);
    if (hit) {
      if (hit.spot) {
        onJumpSpot(hit.spot);
        onClose();
        return;
      }
      const targetX = hit.spawnX ?? hit.x;
      const targetZ = hit.spawnZ ?? hit.z;
      if (!isWaterOrOutOfBounds(targetX, targetZ)) {
        onJumpXZ(targetX, targetZ, hit.headingDeg);
        onClose();
      } else {
        setWaterWarning(true);
        setInspected(hit);
      }
      return;
    }

    const [wx, wz] = screenToWorld(sx, sy, cameraRef.current, manifest, rect.width, rect.height);
    if (isWaterOrOutOfBounds(wx, wz)) {
      inspectWorldPoint(wx, wz);
      return;
    }
    onJumpXZ(wx, wz);
    onClose();
  };

  const handleZoomStep = (factor: number) => {
    const { w, h } = canvasSize;
    const prev = cameraRef.current;
    setCamera(clampCamera({ ...prev, zoom: prev.zoom * factor }, manifest, w, h));
  };

  const handleRecenter = () => {
    const { w, h } = canvasSize;
    const prev = cameraRef.current;
    const nearRider = Math.hypot(prev.cx - riderX, prev.cz - riderZ) < 60 && prev.zoom >= 2.2;
    if (nearRider) {
      setCamera(defaultCamera);
    } else {
      setCamera(
        clampCamera(
          { zoom: Math.max(prev.zoom, 2.5), cx: riderX, cz: riderZ },
          manifest,
          w,
          h,
        ),
      );
    }
  };

  const handleRideInspected = (item: MapPoiItem) => {
    if (item.spot) {
      onJumpSpot(item.spot);
      onClose();
      return;
    }
    const targetX = item.spawnX ?? item.x;
    const targetZ = item.spawnZ ?? item.z;
    if (isWaterOrOutOfBounds(targetX, targetZ)) {
      setInspected(item);
      setWaterWarning(true);
      return;
    }
    onJumpXZ(targetX, targetZ, item.headingDeg);
    onClose();
  };

  const handlePinInspected = (item: MapPoiItem) => {
    if (!onPinWaypoint) return;
    if (activeWaypoint?.id === item.id) {
      onPinWaypoint(null);
      return;
    }
    const target: WaypointTarget = {
      id: item.id,
      label: locale === 'fr' ? item.labelFr : item.labelEn,
      labelEn: item.labelEn,
      labelFr: item.labelFr,
      kind: item.kind,
      x: item.x,
      z: item.z,
      spotId: item.spot?.id,
    };
    onPinWaypoint(target);
    onClose();
  };

  const viewport = useViewportProfile();
  const isPhoneLandscape = viewport.screenClass === 'phone-landscape';

  if (!open || typeof document === 'undefined') return null;

  const isFr = locale === 'fr';
  const inspectedIsWater = inspected ? isWaterOrOutOfBounds(inspected.x, inspected.z) : false;
  const inspectedIsPinned = Boolean(inspected && activeWaypoint?.id === inspected.id);

  const tabs: { id: SearchCategory; labelEn: string; labelFr: string }[] = [
    { id: 'all', labelEn: 'All', labelFr: 'Tout' },
    { id: 'cafe', labelEn: 'Cafés', labelFr: 'Cafés' },
    { id: 'metro', labelEn: 'Metro', labelFr: 'Métro' },
    { id: 'landmark', labelEn: 'Landmarks', labelFr: 'Lieux' },
    { id: 'bixi', labelEn: 'BIXI', labelFr: 'BIXI' },
  ];

  const renderPoiIcon = (kind: PoiKind) => {
    if (kind === 'cafe') return <Coffee className="h-3.5 w-3.5 text-amber-500" />;
    if (kind === 'metro') return <StmMetroLogo size={16} />;
    if (kind === 'bixi') return <Bike className="h-3.5 w-3.5 text-cyan-500" />;
    if (kind === 'landmark') return <Landmark className="h-3.5 w-3.5 text-violet-500" />;
    return <MapPin className="h-3.5 w-3.5 text-[#0071e3]" />;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 backdrop-blur-sm sm:items-center"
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
        className={`apple-modal max-h-[calc(100dvh-16px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-4xl overflow-y-auto rounded-[28px] outline-none thin-scroll ${
          isPhoneLandscape ? 'p-3' : 'p-4 sm:p-6'
        } ${isDark ? 'apple-glass-dark' : 'apple-glass'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-center justify-between gap-2 ${isPhoneLandscape ? 'mb-2' : 'mb-3'}`}>
          <div className="min-w-0">
            <h2
              id={titleId}
              className={`font-semibold tracking-[-0.02em] ${
                isPhoneLandscape ? 'text-base' : 'text-lg sm:text-xl'
              }`}
            >
              {isFr ? 'Explorer Montréal' : 'Explore Montreal'}
            </h2>
            <p
              id={descId}
              className={`truncate text-xs ${isPhoneLandscape ? 'hidden sm:block' : ''} ${
                isDark ? 'text-slate-300' : 'text-[#52525b]'
              }`}
            >
              {isFr
                ? 'Glissez, zoomez ou cherchez un café, métro, BIXI ou lieu.'
                : 'Pan, zoom, or search cafés, STM Metro, BIXI docks & landmarks.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className="apple-btn -mr-1 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-full ${
                isDark ? 'bg-white/10 hover:bg-white/18' : 'bg-black/6 hover:bg-black/12'
              }`}
            >
              <X className="h-4 w-4" />
            </span>
          </button>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-12 ${isPhoneLandscape ? 'gap-3' : 'gap-4'}`}>
          {/* LEFT: Zoomable & Pannable Interactive Map */}
          <div className="flex flex-col md:col-span-7">
            <div
              ref={canvasWrapRef}
              className={`relative aspect-[520/420] w-full overflow-hidden rounded-2xl border border-black/12 shadow-inner landscape:max-h-[45dvh] ${
                isPhoneLandscape ? 'max-h-[45dvh]' : ''
              }`}
            >
              <canvas
                ref={canvasRef}
                role="img"
                aria-label={
                  isFr
                    ? 'Carte interactive de Montréal. Utilisez la recherche et la liste adjacentes pour naviguer au clavier.'
                    : 'Interactive map of Montreal. Use the adjacent search and list for keyboard navigation.'
                }
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onPointerLeave={() => setHoverTip(null)}
                onDoubleClick={handleDoubleClick}
                style={{ touchAction: 'none' }}
                className="block h-full w-full cursor-grab active:cursor-grabbing"
              />

              {/* Apple Map Zoom & Recenter Controls (>=44px touch targets) */}
              <div
                className={`absolute right-2 bottom-2 flex rounded-2xl p-0.5 ${
                  isPhoneLandscape ? 'flex-row gap-0.5' : 'flex-col gap-0.5'
                } ${isDark ? 'apple-glass-dark' : 'apple-glass'}`}
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep(1.5)}
                  aria-label={isFr ? 'Zoomer' : 'Zoom in'}
                  className="apple-btn flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl"
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      isDark ? 'hover:bg-white/12' : 'hover:bg-black/8'
                    }`}
                  >
                    <Plus className="h-4 w-4" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(1 / 1.5)}
                  aria-label={isFr ? 'Dézoomer' : 'Zoom out'}
                  className="apple-btn flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl"
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      isDark ? 'hover:bg-white/12' : 'hover:bg-black/8'
                    }`}
                  >
                    <Minus className="h-4 w-4" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleRecenter}
                  aria-label={isFr ? 'Recentrer sur moi' : 'Recenter on rider'}
                  title={isFr ? 'Recentrer' : 'Recenter'}
                  className="apple-btn flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl text-[#0071e3]"
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      isDark ? 'hover:bg-white/12' : 'hover:bg-black/8'
                    }`}
                  >
                    <LocateFixed className="h-4 w-4" />
                  </span>
                </button>
              </div>

              {/* Hover Callout Tooltip */}
              {hoverTip && (
                <div
                  className={`pointer-events-none absolute z-10 max-w-[220px] -translate-x-1/2 -translate-y-full rounded-xl px-2.5 py-1.5 text-[11px] shadow-md ${
                    isDark ? 'apple-glass-dark' : 'apple-glass'
                  }`}
                  style={{
                    left: Math.max(90, Math.min(canvasSize.w - 90, hoverTip.sx)),
                    top: Math.max(46, hoverTip.sy - 10),
                  }}
                >
                  <div className="truncate font-semibold">
                    {isFr ? hoverTip.item.labelFr : hoverTip.item.labelEn}
                  </div>
                  <div className="truncate text-[10px] opacity-75">
                    {isFr ? hoverTip.item.subtitleFr : hoverTip.item.subtitleEn} ·{' '}
                    {formatDistance(hoverTip.item.distanceM)}
                  </div>
                </div>
              )}

              {/* Compact Bottom-Left Map Legend */}
              <div
                className={`pointer-events-none absolute bottom-2.5 left-2.5 hidden items-center gap-2 rounded-full px-2.5 py-1 text-[10px] font-medium sm:flex ${
                  isDark ? 'apple-glass-dark' : 'apple-glass'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <StmMetroLogo size={12} />
                  STM
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#06b6d4]" />
                  {isFr ? 'Élec.' : 'E-bike'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border border-[#f43f5e]" />
                  BIXI
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#d97706]" />
                  Café
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#0071e3]" />
                  {isFr ? 'Vous' : 'You'}
                </span>
              </div>
            </div>

            {/* Inspect & Action Bar (Ride Here + Pin Waypoint) */}
            {inspected ? (
              <div
                className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${
                  isDark
                    ? 'border-white/12 bg-white/[0.06]'
                    : 'border-black/10 bg-black/[0.03]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {renderPoiIcon(inspected.kind)}
                    <span className="truncate text-xs font-semibold">
                      {isFr ? inspected.labelFr : inspected.labelEn}
                    </span>
                    {inspected.lines && (
                      <span className="flex items-center gap-1">
                        {inspected.lines.map((l) => (
                          <StmLineBadge key={l} line={l} locale={locale} size="sm" />
                        ))}
                      </span>
                    )}
                    <span className="shrink-0 text-[11px] opacity-65 tabular-nums">
                      · {formatDistance(inspected.distanceM)}
                    </span>
                  </div>
                  <div
                    className={`mt-0.5 truncate text-[11px] ${
                      inspectedIsWater || waterWarning
                        ? 'font-medium text-amber-500'
                        : isDark
                          ? 'text-slate-300'
                          : 'text-[#52525b]'
                    }`}
                  >
                    {inspectedIsWater
                      ? isFr
                        ? 'Eau du fleuve Saint-Laurent — choisissez la terre ferme pour rouler.'
                        : 'St. Lawrence water — pick dry land to ride here.'
                      : isFr
                        ? inspected.subtitleFr
                        : inspected.subtitleEn}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {onPinWaypoint && (
                    <button
                      type="button"
                      onClick={() => handlePinInspected(inspected)}
                      className={`apple-btn flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-full px-3 text-xs font-semibold ${
                        inspectedIsPinned
                          ? isDark
                            ? 'bg-white/20 text-white'
                            : 'bg-[#1d1d1f] text-white'
                          : 'bg-[#0071e3] text-white'
                      }`}
                    >
                      {inspectedIsPinned ? (
                        <>
                          <PinOff className="h-3.5 w-3.5" />
                          <span>{isFr ? 'Retirer' : 'Clear Pin'}</span>
                        </>
                      ) : (
                        <>
                          <Pin className="h-3.5 w-3.5" />
                          <span>{isFr ? 'Épingler' : 'Pin Waypoint'}</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={inspectedIsWater}
                    onClick={() => handleRideInspected(inspected)}
                    className={`apple-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 text-xs font-semibold ${
                      inspectedIsWater
                        ? 'cursor-not-allowed opacity-40'
                        : isDark
                          ? 'cursor-pointer bg-white/14 text-white hover:bg-white/22'
                          : 'cursor-pointer bg-black/10 text-[#1d1d1f] hover:bg-black/16'
                    }`}
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>{isFr ? 'Rouler ici' : 'Ride Here'}</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Quick 1-Tap Neighborhood Presets when nothing inspected yet */
              <div className="mt-2 flex flex-wrap gap-0.5">
                {MONTREAL_SPOTS.map((spot) => (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => {
                      onJumpSpot(spot);
                      onClose();
                    }}
                    className="apple-btn inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-0.5 text-xs font-medium"
                  >
                    <span
                      className={`inline-flex h-8 items-center justify-center rounded-full px-3 ${
                        isDark
                          ? 'bg-white/10 text-white hover:bg-white/18'
                          : 'bg-black/6 text-[#1d1d1f] hover:bg-black/10'
                      }`}
                    >
                      {isFr ? spot.nameFr : spot.nameEn}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT: Unified Search + Moments + Tour Checklist */}
          <div className="flex flex-col md:col-span-5">
            {/* Segmented Mode Switcher: Places | Moments | Tour (>=44px targets) */}
            <div
              role="tablist"
              aria-label={isFr ? 'Sections de la carte' : 'Map sections'}
              className={`mb-2 grid grid-cols-3 gap-1 rounded-xl p-0.5 ${
                isDark ? 'bg-white/8' : 'bg-black/6'
              }`}
            >
              {(
                [
                  { id: 'places', en: 'Places', fr: 'Lieux' },
                  { id: 'moments', en: 'Moments', fr: 'Moments' },
                  {
                    id: 'tour',
                    en: `Tour ${unlockedMoments.length}/${tourMoments.length}`,
                    fr: `Tour ${unlockedMoments.length}/${tourMoments.length}`,
                  },
                ] as const
              ).map((seg) => {
                const active = panelTab === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPanelTab(seg.id)}
                    className="apple-btn -my-1 flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg px-0.5 text-[11px] font-semibold tabular-nums"
                  >
                    <span
                      className={`flex h-8 w-full items-center justify-center rounded-lg px-2 ${
                        active
                          ? 'bg-[#0071e3] text-white shadow-sm'
                          : isDark
                            ? 'text-slate-300 hover:bg-white/10'
                            : 'text-[#52525b] hover:bg-black/6'
                      }`}
                    >
                      {isFr ? seg.fr : seg.en}
                    </span>
                  </button>
                );
              })}
            </div>

            {panelTab === 'moments' ? (
              <div
                className={`thin-scroll space-y-1.5 overflow-y-auto pr-1 ${
                  isPhoneLandscape ? 'max-h-[48dvh]' : 'max-h-[260px] sm:max-h-[380px]'
                }`}
              >
                <p className={`px-1 pb-1 text-[11px] ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}>
                  {isFr
                    ? 'Scènes emblématiques de Montréal avec lumière, saison et vue idéales.'
                    : 'Curated Montreal scenes with lighting, season, and camera preset.'}
                </p>
                {MONTREAL_MOMENTS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (onSelectMoment) {
                        onSelectMoment(m);
                      } else {
                        const spot = MONTREAL_SPOTS.find((s) => s.id === m.spotId);
                        if (spot) onJumpSpot(spot);
                      }
                      onClose();
                    }}
                    className={`apple-btn flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ${
                      isDark
                        ? 'bg-white/[0.06] text-white hover:bg-white/12'
                        : 'bg-black/[0.03] text-[#1d1d1f] hover:bg-black/8'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                          isDark ? 'bg-[#0071e3]/25 text-[#60a5fa]' : 'bg-[#0071e3]/10 text-[#0071e3]'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold">
                          {isFr ? m.titleFr : m.titleEn}
                        </span>
                        <span className={`block truncate text-[10px] capitalize ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}>
                          {m.season} · {m.mood}
                        </span>
                      </span>
                    </span>
                    <Navigation className="h-3.5 w-3.5 shrink-0 text-[#0071e3]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : panelTab === 'tour' ? (
              <div
                className={`thin-scroll space-y-1.5 overflow-y-auto pr-1 ${
                  isPhoneLandscape ? 'max-h-[48dvh]' : 'max-h-[260px] sm:max-h-[380px]'
                }`}
              >
                <p className={`px-1 pb-1 text-[11px] ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}>
                  {isFr
                    ? 'Complétez les 6 étapes du tour montréalais.'
                    : 'Check off all 6 signature Montreal stops.'}
                </p>
                {tourMoments.map((m) => {
                  const done = unlockedMoments.includes(m.id);
                  const spot = MONTREAL_SPOTS.find((s) => s.id === m.spotId);
                  const targetCoords =
                    m.id === 'pothole'
                      ? SQUIRREL_TOUR_COORDS
                      : { x: spot?.x ?? 0, z: spot?.z ?? 0 };
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (onSelectTourMoment) {
                          onSelectTourMoment(
                            m.spotId,
                            m.id,
                            m.titleEn,
                            m.titleFr,
                            targetCoords.x,
                            targetCoords.z,
                          );
                        } else if (spot) {
                          onPinWaypoint?.({
                            id: `tour-${m.id}`,
                            label: isFr ? m.titleFr : m.titleEn,
                            labelEn: m.titleEn,
                            labelFr: m.titleFr,
                            kind: 'landmark',
                            x: targetCoords.x,
                            z: targetCoords.z,
                            tourMomentId: m.id,
                            spotId: spot.id,
                          });
                          onJumpSpot(spot);
                        }
                        onClose();
                      }}
                      className={`apple-btn flex min-h-[44px] w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-left ${
                        isDark
                          ? 'bg-white/[0.06] text-white hover:bg-white/12'
                          : 'bg-black/[0.03] text-[#1d1d1f] hover:bg-black/8'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full ${
                          done
                            ? 'bg-[#0071e3] text-white'
                            : isDark
                              ? 'border border-white/30'
                              : 'border border-black/25'
                        }`}
                      >
                        {done && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-xs font-semibold ${
                            done ? 'line-through opacity-65' : ''
                          }`}
                        >
                          {isFr ? m.titleFr : m.titleEn}
                        </span>
                        <span className={`block text-[10px] ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}>
                          {isFr ? m.hintFr : m.hintEn}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
            <>
            {/* Search Input (>=16px on mobile to prevent iOS Safari focus auto-zoom) */}
            <div
              className={`mb-1.5 flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-1.5 focus-within:ring-2 focus-within:ring-[#0071e3] ${
                isDark ? 'bg-white/8 text-white' : 'bg-black/5 text-[#1d1d1f]'
              }`}
            >
              <Search className="h-3.5 w-3.5 shrink-0 opacity-55" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={
                  isFr
                    ? 'Rechercher cafés, métro, lieux ou BIXI'
                    : 'Search cafés, STM Metro, landmarks, or BIXI'
                }
                placeholder={
                  isFr
                    ? 'Café, métro, lieu, BIXI…'
                    : 'Search café, Metro, landmark, BIXI…'
                }
                className={`w-full bg-transparent text-[16px] sm:text-xs outline-none placeholder:opacity-55 focus-visible:outline-none focus-visible:shadow-none ${
                  viewport.isPhone ? '!text-[16px]' : ''
                }`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={isFr ? 'Effacer la recherche' : 'Clear search'}
                  className="-my-2 -mr-2 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full opacity-75 hover:opacity-100"
                >
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full ${
                      isDark ? 'bg-white/12' : 'bg-black/8'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </span>
                </button>
              )}
            </div>

            {/* Category Filter Tabs (>=44px touch targets with sleek visual pills) */}
            <div className="thin-scroll mb-1 flex items-center overflow-x-auto">
              {tabs.map((t) => {
                const active = category === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setCategory(t.id);
                      if (t.id !== 'metro' && t.id !== 'all') setLineFilter(null);
                    }}
                    className="apple-btn inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full px-0.5 text-[11px] font-medium"
                  >
                    <span
                      className={`inline-flex h-7 items-center justify-center rounded-full px-2.5 ${
                        active
                          ? 'bg-[#0071e3] text-white'
                          : isDark
                            ? 'bg-white/8 text-slate-200 hover:bg-white/14'
                            : 'bg-black/6 text-[#1d1d1f] hover:bg-black/10'
                      }`}
                    >
                      {isFr ? t.labelFr : t.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* STM Metro Line Filter Chips (>=44px touch targets) */}
            {(category === 'all' || category === 'metro') && (
              <div className="mb-1 flex items-center gap-0.5">
                <span className={`mr-1 inline-flex items-center gap-1 text-[10px] font-medium ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}>
                  <StmMetroLogo size={14} />
                  <span>{isFr ? 'Ligne :' : 'Line:'}</span>
                </span>
                {METRO_LINES_ORDER.map((line) => {
                  const selected = lineFilter === line;
                  return (
                    <button
                      key={line}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setLineFilter((prev) => (prev === line ? null : line))}
                      className={`apple-btn -my-1.5 flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full transition-opacity ${
                        selected
                          ? 'opacity-100'
                          : lineFilter
                            ? 'opacity-45 hover:opacity-85'
                            : 'opacity-90 hover:opacity-100'
                      }`}
                    >
                      <span
                        className={`flex items-center rounded-full p-0.5 ${
                          selected ? 'ring-2 ring-[#0071e3] ring-offset-1' : ''
                        }`}
                      >
                        <StmLineBadge line={line} locale={locale} size="sm" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Screen-reader live result count */}
            <p role="status" aria-live="polite" className="sr-only">
              {isFr
                ? `${filteredPois.length} résultats trouvés`
                : `${filteredPois.length} places found`}
            </p>

            {/* Distance-sorted Unified Results List */}
            <div
              className={`thin-scroll space-y-1 overflow-y-auto pr-1 ${
                isPhoneLandscape ? 'max-h-[38dvh]' : 'max-h-[220px] sm:max-h-[300px]'
              }`}
            >
              {filteredPois.length === 0 ? (
                <div
                  className={`flex flex-col items-center justify-center rounded-2xl px-4 py-8 text-center text-xs ${
                    isDark ? 'bg-white/[0.04] text-slate-300' : 'bg-black/[0.03] text-[#52525b]'
                  }`}
                >
                  <Compass className="mb-1.5 h-5 w-5 opacity-55" />
                  <p className="font-medium">
                    {isFr ? 'Aucun lieu trouvé à Montréal' : 'No Montreal places matched'}
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-75">
                    {isFr
                      ? 'Essayez un autre mot-clé ou réinitialisez les filtres.'
                      : 'Try another search term or clear filters.'}
                  </p>
                </div>
              ) : (
                filteredPois.slice(0, 60).map((item) => {
                  const isSelected = inspected?.id === item.id;
                  const isPinned = activeWaypoint?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-1 rounded-xl px-2 py-1 text-left text-xs transition-colors ${
                        isSelected
                          ? isDark
                            ? 'bg-white/14'
                            : 'bg-[#0071e3]/10'
                          : isDark
                            ? 'hover:bg-white/10'
                            : 'hover:bg-black/5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setInspected(item);
                          setWaterWarning(isWaterOrOutOfBounds(item.x, item.z));
                          setCamera(
                            clampCamera(
                              { zoom: Math.max(cameraRef.current.zoom, 2.2), cx: item.x, cz: item.z },
                              manifest,
                              canvasSize.w,
                              canvasSize.h,
                            ),
                          );
                        }}
                        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        <span className="shrink-0">{renderPoiIcon(item.kind)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {isFr ? item.labelFr : item.labelEn}
                          </span>
                          <span
                            className={`block truncate text-[10px] ${
                              isDark ? 'text-slate-300' : 'text-[#52525b]'
                            }`}
                          >
                            {isFr ? item.subtitleFr : item.subtitleEn}
                          </span>
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center">
                        {item.lines && (
                          <span className="mr-1 flex items-center gap-0.5">
                            {item.lines.map((l) => (
                              <StmLineBadge key={l} line={l} locale={locale} size="sm" />
                            ))}
                          </span>
                        )}
                        <span className="mr-0.5 text-[10px] opacity-65 tabular-nums">
                          {formatDistance(item.distanceM)}
                        </span>
                        {onPinWaypoint && (
                          <button
                            type="button"
                            onClick={() => handlePinInspected(item)}
                            aria-label={
                              isPinned
                                ? isFr
                                  ? 'Retirer le repère'
                                  : 'Clear waypoint'
                                : isFr
                                  ? `Épingler ${item.labelFr}`
                                  : `Pin ${item.labelEn}`
                            }
                            title={isFr ? 'Épingler comme destination' : 'Pin Waypoint'}
                            className="apple-btn -mx-1 flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full"
                          >
                            <span
                              className={`flex h-8 w-8 items-center justify-center rounded-full ${
                                isPinned
                                  ? isDark
                                    ? 'bg-white/20 text-white'
                                    : 'bg-[#1d1d1f] text-white'
                                  : isDark
                                    ? 'bg-white/10 hover:bg-white/18'
                                    : 'bg-black/6 hover:bg-black/12'
                              }`}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRideInspected(item)}
                          aria-label={
                            isFr ? `Rouler vers ${item.labelFr}` : `Ride to ${item.labelEn}`
                          }
                          title={isFr ? 'Rouler ici' : 'Ride Here'}
                          className="apple-btn -mr-1 flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full"
                        >
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0071e3] text-white">
                            <Navigation className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
