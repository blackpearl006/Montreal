import type {
  CameraMode,
  LiveBixiDock,
  Locale,
  MetroEntrance,
  NeighborhoodSpot,
  TourMomentId,
  VehicleMode,
  WaypointTarget,
  WayfinderState,
  WorldMood,
  WorldSeason,
  MontrealMomentDef,
} from '../../world/types';
import type { TouchInputState } from '../../world/MontrealWorldEngine';

export type HudOverlay = 'none' | 'mood' | 'tour' | 'view' | 'map' | 'guide' | 'help';

export type ScreenClass =
  | 'compact-portrait'
  | 'phone-landscape'
  | 'phone-portrait'
  | 'tablet'
  | 'laptop'
  | 'ultrawide';

export type InputMode = 'touch' | 'keyboard';

export type ManifestStatus = 'loading' | 'ready' | 'error';

export interface HudViewportProfile {
  screenClass: ScreenClass;
  showTouchControls: boolean;
  useTouchTargets: boolean;
  showTopPlacesStrip: boolean;
  constrainHudWidth: boolean;
  isCompactTopBar?: boolean;
  maxHudWidthPx?: number;
  minimapSizePx?: number;
  width?: number;
  height?: number;
  aspect?: number;
  hasTouch?: boolean;
  hasAnyTouch?: boolean;
  activeInput?: InputMode;
  isPhone?: boolean;
  prefersReducedMotion?: boolean;
  requestTouchControls?: () => void;
}

export interface RideActions {
  jumpSpot: (spot: NeighborhoodSpot) => void;
  jumpXZ: (x: number, z: number, headingDeg?: number) => void;
  toggleCruise: () => void;
  setViewMode: (mode: CameraMode) => void;
  cycleViewMode: () => void;
  setVehicleMode: (mode: VehicleMode) => void;
  cycleVehicleMode: () => void;
  toggleEbike: () => void;
  ringBell: () => void;
  setTouchInput: (partial: Partial<TouchInputState>) => void;
  savePostcard: () => void;
  setMood: (mood: WorldMood) => void;
  setSeason?: (season: WorldSeason) => void;
  applyMoment?: (moment: MontrealMomentDef) => void;
  setMuted: (muted: boolean) => void;
  setLocale: (locale: Locale) => void;
  setWaypoint: (target: WaypointTarget | null) => void;
  enterObservatoryView?: () => void;
  exitObservatoryView?: () => void;
  openOverlay: (overlay: Exclude<HudOverlay, 'none'>) => void;
  closeOverlay: () => void;
}

export interface MoodOptionDef {
  id: WorldMood;
  en: string;
  fr: string;
}

export const MOOD_OPTIONS: readonly MoodOptionDef[] = [
  { id: 'drift', en: 'Auto Drift', fr: 'Auto Montréal' },
  { id: 'day', en: 'Sunny', fr: 'Soleil' },
  { id: 'golden', en: 'Golden Hour', fr: 'Heure dorée' },
  { id: 'blue-hour', en: 'Blue Hour', fr: 'Heure bleue' },
  { id: 'snow', en: 'Snow', fr: 'Neige' },
  { id: 'rain', en: 'Rain', fr: 'Pluie' },
  { id: 'night', en: 'Night', fr: 'Nuit' },
  { id: 'live', en: 'Live Now', fr: 'En direct' },
];

export interface SeasonOptionDef {
  id: WorldSeason;
  en: string;
  fr: string;
}

export const SEASON_OPTIONS: readonly SeasonOptionDef[] = [
  { id: 'spring', en: 'Spring', fr: 'Printemps' },
  { id: 'summer', en: 'Summer', fr: 'Été' },
  { id: 'autumn', en: 'Autumn', fr: 'Automne' },
  { id: 'winter', en: 'Winter', fr: 'Hiver' },
];

export interface ViewModeOptionDef {
  id: CameraMode;
  keycap: string;
  en: string;
  fr: string;
}

export const VIEW_MODE_OPTIONS: readonly ViewModeOptionDef[] = [
  { id: 'handlebars', keycap: '1', en: 'Handlebars', fr: 'Guidon' },
  { id: 'chase', keycap: '2', en: 'Behind', fr: 'Derrière' },
  { id: 'orbit', keycap: '3', en: 'Orbit', fr: 'Orbite' },
  { id: 'drone', keycap: '4', en: 'Drone', fr: 'Drone' },
  { id: 'stroll', keycap: '5', en: 'Stroll', fr: 'Balade' },
];

export interface VehicleModeOptionDef {
  id: VehicleMode;
  shortEn: string;
  shortFr: string;
  labelEn: string;
  labelFr: string;
  speedHint: string;
}

export const VEHICLE_MODE_OPTIONS: readonly VehicleModeOptionDef[] = [
  {
    id: 'classic',
    shortEn: 'BIXI',
    shortFr: 'BIXI',
    labelEn: 'BIXI Classic',
    labelFr: 'BIXI classique',
    speedHint: '22 km/h',
  },
  {
    id: 'ebike',
    shortEn: 'E-BIXI',
    shortFr: 'E-BIXI',
    labelEn: 'E-BIXI Electric',
    labelFr: 'E-BIXI électrique',
    speedHint: '32 km/h',
  },
  {
    id: 'motorcycle',
    shortEn: 'Moto',
    shortFr: 'Moto',
    labelEn: 'Motorcycle · 80 km/h',
    labelFr: 'Moto · 80 km/h',
    speedHint: '80 km/h',
  },
];

export function getVehicleModeLabel(mode: VehicleMode, locale: Locale): string {
  const found = VEHICLE_MODE_OPTIONS.find((opt) => opt.id === mode) ?? VEHICLE_MODE_OPTIONS[0];
  return locale === 'fr' ? found.labelFr : found.labelEn;
}

export function getVehicleModeShortLabel(mode: VehicleMode, locale: Locale): string {
  const found = VEHICLE_MODE_OPTIONS.find((opt) => opt.id === mode) ?? VEHICLE_MODE_OPTIONS[0];
  return locale === 'fr' ? found.shortFr : found.shortEn;
}

export function getViewModeLabel(mode: CameraMode, locale: Locale): string {
  const found = VIEW_MODE_OPTIONS.find((opt) => opt.id === mode) ?? VIEW_MODE_OPTIONS[0];
  return locale === 'fr' ? found.fr : found.en;
}

export function getMinimapSizePx(screenClass: ScreenClass): number {
  switch (screenClass) {
    case 'compact-portrait':
      return 64;
    case 'phone-portrait':
      return 72;
    case 'phone-landscape':
      return 56;
    case 'tablet':
      return 88;
    case 'ultrawide':
      return 112;
    case 'laptop':
    default:
      return 104;
  }
}

export function formatDistanceM(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

export function glassSurfaceClass(isDark: boolean): string {
  return isDark ? 'apple-glass-dark' : 'apple-glass';
}

export type HudLiveSnapshotSlice = {
  x: number;
  z: number;
  headingRad: number;
  speedKmh: number;
  gradePct: number;
  streetName: string;
  neighborhoodEn: string;
  neighborhoodFr: string;
  isEbike: boolean;
  vehicleMode: VehicleMode;
  isCruising: boolean;
  viewMode: CameraMode;
  nearbyBixi: LiveBixiDock | null;
  nearbyMetro: MetroEntrance | null;
  driftPhaseEn: string;
  driftPhaseFr: string;
  unlockedMoments: TourMomentId[];
  wayfinder?: WayfinderState | null;
  cameraAltitudeM?: number;
};
