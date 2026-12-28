import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  MOOD_OPTIONS,
  type HudOverlay,
  type HudViewportProfile,
  type ManifestStatus,
  type RideActions,
} from '../components/hud/types';
import type { ViewportProfile } from './useViewportProfile';
import { fetchBixiFallbackDocks, fetchBixiLive } from '../services/bixiService';
import { fetchMontrealWeather, getFallbackWeather } from '../services/weatherService';
import type { BixiStation, LngLat, MontrealWeather, ZoneADataset } from '../types/montreal';
import { extractIslandRings } from '../utils/geo';
import type { MontrealWorldEngine } from '../world/MontrealWorldEngine';
import type { RoadSegmentIndex } from '../world/chunkConstants';
import type {
  HoveredPlace,
  PickedPlace,
  ProjectedLandmarkLabel,
} from '../world/engine/BuildingPicker';
import {
  MONTREAL_SPOTS,
  type CafeEntry,
  type LiveBixiDock,
  type Locale,
  type MontrealMomentDef,
  type NeighborhoodSpot,
  type RideHudSnapshot,
  type VehicleMode,
  type WayfinderState,
  type WaypointTarget,
  type WorldManifest,
  type WorldMood,
  type WorldSeason,
} from '../world/types';

type VehicleModeEngineBridge = MontrealWorldEngine & {
  setVehicleMode?: (mode: VehicleMode) => void;
};

const VEHICLE_MODE_ORDER: readonly VehicleMode[] = ['classic', 'ebike', 'motorcycle'];

export interface PostcardCaptureResult {
  blob: Blob | null;
  dataUrl: string;
  filename: string;
}

type MontrealEngineCtor = typeof MontrealWorldEngine;

function resolveInitialSpot(): NeighborhoodSpot {
  if (typeof window !== 'undefined') {
    const requestedSpotId = new URLSearchParams(window.location.search).get('spot');
    if (requestedSpotId) {
      const match = MONTREAL_SPOTS.find((s) => s.id === requestedSpotId);
      if (match) return match;
    }
  }
  return MONTREAL_SPOTS[0];
}

function buildInitialHudSnapshot(spot: NeighborhoodSpot): RideHudSnapshot {
  return {
    x: spot.x,
    z: spot.z,
    headingRad: (spot.headingDeg * Math.PI) / 180,
    speedKmh: 0,
    elevationM: 28,
    gradePct: 0,
    streetName: 'Avenue McGill College',
    neighborhoodEn: 'Downtown · Ville-Marie',
    neighborhoodFr: 'Centre-ville · Ville-Marie',
    isEbike: false,
    vehicleMode: 'classic',
    isCruising: false,
    viewMode: 'handlebars',
    loadedChunks: 0,
    nearbyBixi: null,
    nearbyMetro: null,
    speechBubble: null,
    driftPhaseEn: 'Sunny',
    driftPhaseFr: 'Soleil',
    unlockedMoments: [],
    wayfinder: null,
  };
}

export interface UseMontrealWorldResult {
  mountRef: RefObject<HTMLDivElement | null>;
  manifestStatus: ManifestStatus;
  manifest: WorldManifest | null;
  retryManifest: () => void;
  weather: MontrealWeather;
  liveDocks: LiveBixiDock[];
  activeSpotId: string | null;
  mood: WorldMood;
  season: WorldSeason;
  isDark: boolean;
  locale: Locale;
  muted: boolean;
  vehicleMode: VehicleMode;
  hasMoved: boolean;
  hud: RideHudSnapshot;
  wayfinder: WayfinderState | null;
  hoveredPlace: HoveredPlace | null;
  selectedPlace: PickedPlace | null;
  landmarkLabels: ProjectedLandmarkLabel[];
  clearSelectedPlace: () => void;
  selectPlaceById: (id: string) => void;
  peekInsideShop: (place: PickedPlace) => void;
  postcardFlash: boolean;
  postcardToast: string | null;
  activeOverlay: HudOverlay;
  activeWaypoint: WaypointTarget | null;
  actions: RideActions;
  getLoadedRoads: () => RoadSegmentIndex[];
  getLoadedCafes: () => CafeEntry[];
  setInputPaused: (paused: boolean) => void;
  savePostcard: () => Promise<void>;
}

export function buildHudViewport(
  viewport: ViewportProfile,
  showTouchControls: boolean,
  requestTouchControls: () => void,
): HudViewportProfile {
  return {
    screenClass: viewport.screenClass,
    showTouchControls,
    useTouchTargets: viewport.hasTouch || viewport.isPhone,
    showTopPlacesStrip: viewport.showTopPlacesStrip,
    constrainHudWidth: viewport.screenClass === 'ultrawide',
    isCompactTopBar:
      viewport.isCompactTopBar ||
      viewport.screenClass === 'phone-landscape' ||
      viewport.screenClass === 'compact-portrait' ||
      viewport.screenClass === 'phone-portrait' ||
      viewport.width < 1024,
    maxHudWidthPx: viewport.maxHudWidthPx,
    minimapSizePx: viewport.minimapPx,
    width: viewport.width,
    height: viewport.height,
    aspect: viewport.aspect,
    hasTouch: viewport.hasTouch,
    hasAnyTouch: viewport.hasTouch,
    activeInput: showTouchControls ? 'touch' : 'keyboard',
    isPhone: viewport.isPhone,
    requestTouchControls,
  };
}

/**
 * Coordinates manifest & lazy Three.js engine startup, live weather/BIXI feeds,
 * HUD snapshot state, overlay routing, wayfinding, and postcard export.
 */
export function useMontrealWorld(): UseMontrealWorldResult {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MontrealWorldEngine | null>(null);
  const initialSpotRef = useRef<NeighborhoodSpot | null>(null);
  if (initialSpotRef.current === null) {
    initialSpotRef.current = resolveInitialSpot();
  }
  const initialSpot = initialSpotRef.current;

  const [manifestStatus, setManifestStatus] = useState<ManifestStatus>('loading');
  const [manifest, setManifest] = useState<WorldManifest | null>(null);
  const [engineCtor, setEngineCtor] = useState<MontrealEngineCtor | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [weather, setWeather] = useState<MontrealWeather>(() => getFallbackWeather());
  const [liveDocks, setLiveDocks] = useState<LiveBixiDock[]>([]);
  const [activeSpotId, setActiveSpotId] = useState<string | null>(initialSpot.id);
  const [mood, setMoodState] = useState<WorldMood>('drift');
  const [season, setSeasonState] = useState<WorldSeason>('autumn');
  const [hoveredPlace, setHoveredPlace] = useState<HoveredPlace | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<PickedPlace | null>(null);
  const [landmarkLabels, setLandmarkLabels] = useState<ProjectedLandmarkLabel[]>([]);
  const [locale, setLocaleState] = useState<Locale>('en');
  const [muted, setMutedState] = useState(false);
  const [vehicleMode, setVehicleModeState] = useState<VehicleMode>('classic');
  const [hasMoved, setHasMoved] = useState(false);
  const [hud, setHud] = useState<RideHudSnapshot>(() => buildInitialHudSnapshot(initialSpot));
  const [postcardFlash, setPostcardFlash] = useState(false);
  const [postcardToast, setPostcardToast] = useState<string | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<HudOverlay>('none');
  const [activeWaypoint, setActiveWaypoint] = useState<WaypointTarget | null>(null);

  const moodRef = useRef(mood);
  moodRef.current = mood;
  const seasonRef = useRef(season);
  seasonRef.current = season;
  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const vehicleModeRef = useRef<VehicleMode>(vehicleMode);
  vehicleModeRef.current = vehicleMode;
  const hudIsEbikeRef = useRef<boolean>(hud.isEbike);
  hudIsEbikeRef.current = hud.isEbike;
  const liveDocksRef = useRef(liveDocks);
  liveDocksRef.current = liveDocks;
  const waypointRef = useRef(activeWaypoint);
  waypointRef.current = activeWaypoint;
  const driftPhaseRef = useRef({ en: hud.driftPhaseEn, fr: hud.driftPhaseFr });
  driftPhaseRef.current = { en: hud.driftPhaseEn, fr: hud.driftPhaseFr };

  const flashTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const inputPausedRef = useRef(false);
  const isMountedRef = useRef(true);

  const isDark = useMemo(() => {
    if (mood === 'night') return true;
    if (mood === 'live' && !weather.isDay) return true;
    return false;
  }, [mood, weather.isDay]);

  const retryManifest = useCallback(() => {
    setManifestStatus('loading');
    setLoadAttempt((n) => n + 1);
  }, []);

  // 1. Fetch manifest (~93 KB) in parallel with lazy-importing the Three.js engine bundle
  useEffect(() => {
    let cancelled = false;
    setManifestStatus('loading');

    const manifestPromise = fetch('./chunks/manifest.json').then(async (res) => {
      if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
      return (await res.json()) as WorldManifest;
    });
    const enginePromise = import('../world/MontrealWorldEngine');

    void Promise.all([manifestPromise, enginePromise])
      .then(([loadedManifest, engineMod]) => {
        if (cancelled) return;
        setEngineCtor(() => engineMod.MontrealWorldEngine);
        setManifest(loadedManifest);
        setManifestStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Montreal world startup failed:', err);
        setManifestStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  // 2. Mount the Three.js MontrealWorldEngine once both manifest and module are ready
  useEffect(() => {
    if (!manifest || !engineCtor || !mountRef.current || engineRef.current) return;

    const touchFirst =
      typeof window !== 'undefined' &&
      (Math.min(window.innerWidth, window.innerHeight) < 768 ||
        window.matchMedia('(pointer: coarse)').matches);

    const engine = new engineCtor({
      container: mountRef.current,
      manifest,
      initialSpot: initialSpotRef.current ?? resolveInitialSpot(),
      autoCruiseOnStart: touchFirst,
      onHudUpdate: (snap) => {
        setHud(snap);
        if (snap.vehicleMode && snap.vehicleMode !== vehicleModeRef.current) {
          vehicleModeRef.current = snap.vehicleMode;
          setVehicleModeState(snap.vehicleMode);
        }
        if (snap.speedKmh >= 4) setHasMoved(true);
        if (engineRef.current && (snap.viewMode === 'orbit' || snap.viewMode === 'drone')) {
          const next = engineRef.current.getProjectedLandmarks(localeRef.current);
          setLandmarkLabels((prev) => {
            if (
              prev.length === next.length &&
              prev.every(
                (p, i) =>
                  p.id === next[i].id &&
                  Math.abs(p.x - next[i].x) < 2 &&
                  Math.abs(p.y - next[i].y) < 2,
              )
            ) {
              return prev;
            }
            return next;
          });
        } else {
          setLandmarkLabels((prev) => (prev.length === 0 ? prev : []));
        }
      },
      onHoverChange: (hover) => {
        setHoveredPlace(hover);
      },
      onSelectPlace: (place) => {
        setSelectedPlace(place);
      },
    });

    engineRef.current = engine;
    engine.applyMood(moodRef.current, weatherRef.current);
    engine.setSeason(seasonRef.current);
    engine.setMuted(mutedRef.current);
    engine.setInputPaused(inputPausedRef.current);
    (engine as VehicleModeEngineBridge).setVehicleMode?.(vehicleModeRef.current);
    if (liveDocksRef.current.length > 0) {
      engine.setLiveBixiDocks(liveDocksRef.current);
    }
    if (waypointRef.current) {
      engine.setWaypoint(waypointRef.current);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [manifest, engineCtor]);

  // 3. Background live Montreal Weather + Live BIXI Docks (60s interval + online auto-recovery)
  useEffect(() => {
    if (!manifest) return;
    let active = true;
    let zoneRings: LngLat[][] | null = null;
    const prevStations = new Map<string, BixiStation>();

    const loadWeather = () => {
      void fetchMontrealWeather()
        .then((w) => {
          if (active) setWeather(w);
        })
        .catch(() => {});
    };

    let hasLiveBixi = false;
    const applyDocks = (mapped: LiveBixiDock[]) => {
      if (!active || mapped.length === 0) return;
      setLiveDocks(mapped);
      engineRef.current?.setLiveBixiDocks(mapped);
    };

    const loadFallbackBixi = async () => {
      if (!active || hasLiveBixi) return;
      try {
        const fallback = await fetchBixiFallbackDocks(manifest);
        applyDocks(fallback);
      } catch {
        // Fallback snapshot unavailable
      }
    };

    const loadLiveBixi = async () => {
      try {
        if (!zoneRings) {
          const zoneRes = await fetch('./data/zone_a.json');
          if (!zoneRes.ok) {
            await loadFallbackBixi();
            return;
          }
          const zoneJson = (await zoneRes.json()) as ZoneADataset;
          zoneRings = extractIslandRings(zoneJson.island);
        }

        const snap = await fetchBixiLive(zoneRings, prevStations);
        if (!active) return;

        prevStations.clear();
        for (const st of snap.stations) {
          prevStations.set(st.stationId, st);
        }

        const mapped: LiveBixiDock[] = [];
        for (const st of snap.stations) {
          const x = (st.lon - manifest.originLon) * manifest.metersPerDegLon;
          const z = -(st.lat - manifest.originLat) * manifest.metersPerDegLat;
          if (
            x >= manifest.bounds.minX + 60 &&
            x <= manifest.bounds.maxX - 60 &&
            z >= manifest.bounds.minZ + 60 &&
            z <= manifest.bounds.maxZ - 60
          ) {
            mapped.push({
              stationId: st.stationId,
              name: st.name,
              x,
              z,
              lon: st.lon,
              lat: st.lat,
              capacity: st.capacity,
              bikesAvailable: st.bikesAvailable,
              ebikesAvailable: st.ebikesAvailable,
              classicBikesAvailable: st.classicBikesAvailable,
              docksAvailable: st.docksAvailable,
            });
          }
        }
        if (mapped.length > 0) {
          hasLiveBixi = true;
          applyDocks(mapped);
        } else {
          await loadFallbackBixi();
        }
      } catch {
        await loadFallbackBixi();
      }
    };

    loadWeather();
    void loadLiveBixi();

    const timer = window.setInterval(() => void loadLiveBixi(), 60_000);
    const onOnline = () => {
      loadWeather();
      void loadLiveBixi();
    };
    window.addEventListener('online', onOnline);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [manifest]);

  // 4. Sync mood and weather changes to engine
  useEffect(() => {
    engineRef.current?.applyMood(mood, weather);
  }, [mood, weather]);

  // Track mounted lifetime and clear pending postcard UI timers on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const savePostcard = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;

    const currentMood = moodRef.current;
    const currentLocale = localeRef.current;
    const weatherLabel =
      currentMood === 'drift'
        ? currentLocale === 'fr'
          ? driftPhaseRef.current.fr
          : driftPhaseRef.current.en
        : (MOOD_OPTIONS.find((m) => m.id === currentMood)?.[currentLocale] ??
          (currentLocale === 'fr' ? 'Soleil' : 'Sunny'));

    const result: PostcardCaptureResult | null = await engine.capturePostcard(
      currentLocale,
      weatherLabel,
    );
    if (!isMountedRef.current || !result) return;

    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    setPostcardFlash(true);
    flashTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setPostcardFlash(false);
      flashTimerRef.current = null;
    }, 160);

    let shared = false;
    if (
      result.blob &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File === 'function'
    ) {
      try {
        const file = new File([result.blob], result.filename, {
          type: result.blob.type || 'image/png',
        });
        if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'Montreal BIXI 3D',
          });
          shared = true;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }

    if (!isMountedRef.current) return;

    if (!shared) {
      const downloadUrl =
        result.dataUrl || (result.blob ? URL.createObjectURL(result.blob) : '');
      if (!downloadUrl) return;
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = result.filename;
      a.click();
      if (!result.dataUrl && result.blob) {
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    }

    if (!isMountedRef.current) return;

    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setPostcardToast(
      currentLocale === 'fr' ? 'Carte postale enregistrée' : 'Postcard saved',
    );
    toastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setPostcardToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const setInputPaused = useCallback((paused: boolean) => {
    inputPausedRef.current = paused;
    engineRef.current?.setInputPaused(paused);
  }, []);

  const getLoadedRoads = useCallback(
    () => engineRef.current?.getLoadedRoads() ?? [],
    [],
  );

  const getLoadedCafes = useCallback(
    () => engineRef.current?.getLoadedCafes() ?? [],
    [],
  );

  const actions = useMemo<RideActions>(
    () => ({
      jumpSpot: (spot) => {
        setActiveSpotId(spot.id);
        setActiveOverlay('none');
        engineRef.current?.jumpToSpot(spot, true);
      },
      jumpXZ: (x, z, headingDeg) => {
        setActiveSpotId(null);
        setActiveOverlay('none');
        engineRef.current?.teleportToXZ(x, z, headingDeg);
      },
      toggleCruise: () => {
        engineRef.current?.toggleCruise();
      },
      setViewMode: (mode) => {
        engineRef.current?.setViewMode(mode);
      },
      cycleViewMode: () => {
        engineRef.current?.cycleViewMode();
      },
      setVehicleMode: (mode) => {
        vehicleModeRef.current = mode;
        setVehicleModeState(mode);
        const eng = engineRef.current as VehicleModeEngineBridge | null;
        if (!eng) return;
        if (typeof eng.setVehicleMode === 'function') {
          eng.setVehicleMode(mode);
        } else {
          const wantEbike = mode !== 'classic';
          if (hudIsEbikeRef.current !== wantEbike) {
            eng.toggleEbike();
          }
        }
      },
      cycleVehicleMode: () => {
        const idx = VEHICLE_MODE_ORDER.indexOf(vehicleModeRef.current);
        const next = VEHICLE_MODE_ORDER[(idx + 1) % VEHICLE_MODE_ORDER.length];
        vehicleModeRef.current = next;
        setVehicleModeState(next);
        const eng = engineRef.current as VehicleModeEngineBridge | null;
        if (!eng) return;
        if (typeof eng.setVehicleMode === 'function') {
          eng.setVehicleMode(next);
        } else {
          const wantEbike = next !== 'classic';
          if (hudIsEbikeRef.current !== wantEbike) {
            eng.toggleEbike();
          }
        }
      },
      toggleEbike: () => {
        const next: VehicleMode = vehicleModeRef.current === 'ebike' ? 'classic' : 'ebike';
        vehicleModeRef.current = next;
        setVehicleModeState(next);
        const eng = engineRef.current as VehicleModeEngineBridge | null;
        if (!eng) return;
        if (typeof eng.setVehicleMode === 'function') {
          eng.setVehicleMode(next);
        } else {
          eng.toggleEbike();
        }
      },
      ringBell: () => {
        engineRef.current?.ringBell();
      },
      setTouchInput: (partial) => {
        engineRef.current?.setTouchInput(partial);
      },
      savePostcard: () => {
        void savePostcard();
      },
      setMood: (nextMood) => {
        setMoodState(nextMood);
      },
      setSeason: (nextSeason) => {
        seasonRef.current = nextSeason;
        setSeasonState(nextSeason);
        engineRef.current?.setSeason(nextSeason);
      },
      applyMoment: (moment: MontrealMomentDef) => {
        setMoodState(moment.mood);
        seasonRef.current = moment.season;
        setSeasonState(moment.season);
        engineRef.current?.setSeason(moment.season);
        engineRef.current?.applyMood(moment.mood, weatherRef.current);
        const spot = MONTREAL_SPOTS.find((s) => s.id === moment.spotId);
        if (spot) {
          setActiveSpotId(spot.id);
          engineRef.current?.jumpToSpot(spot);
        }
        if (moment.viewMode) {
          engineRef.current?.setViewMode(moment.viewMode);
        }
      },
      setMuted: (nextMuted) => {
        mutedRef.current = nextMuted;
        setMutedState(nextMuted);
        if (nextMuted && typeof window !== 'undefined') {
          try {
            window.speechSynthesis?.cancel();
          } catch {
            // Ignore platform speech synthesis errors
          }
        }
        engineRef.current?.setMuted(nextMuted);
      },
      setLocale: (nextLocale) => {
        setLocaleState(nextLocale);
      },
      setWaypoint: (target) => {
        setActiveWaypoint(target);
        engineRef.current?.setWaypoint(target);
      },
      openOverlay: (overlay) => {
        setActiveOverlay(overlay);
      },
      closeOverlay: () => {
        setActiveOverlay('none');
      },
    }),
    [savePostcard],
  );

  // Derive wayfinder fallback when engine hasn't populated hud.wayfinder yet
  const wayfinder = useMemo<WayfinderState | null>(() => {
    if (hud.wayfinder !== undefined) return hud.wayfinder;
    if (!activeWaypoint) return null;
    const dx = activeWaypoint.x - hud.x;
    const dz = activeWaypoint.z - hud.z;
    const distanceM = Math.hypot(dx, dz);
    const bearingRad = Math.atan2(dx, -dz);
    const relativeBearingRad =
      ((bearingRad - hud.headingRad + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return {
      target: activeWaypoint,
      distanceM,
      relativeBearingRad,
      arrived: distanceM <= 28,
    };
  }, [hud.wayfinder, hud.x, hud.z, hud.headingRad, activeWaypoint]);

  const clearSelectedPlace = useCallback(() => {
    setSelectedPlace(null);
    engineRef.current?.clearSelectedPlace();
  }, []);

  const selectPlaceById = useCallback((id: string) => {
    const place = engineRef.current?.selectPlaceById(id) ?? null;
    if (place) setSelectedPlace(place);
  }, []);

  const peekInsideShop = useCallback((place: PickedPlace) => {
    engineRef.current?.peekInsideShop(place);
  }, []);

  return {
    mountRef,
    manifestStatus,
    manifest,
    retryManifest,
    weather,
    liveDocks,
    activeSpotId,
    mood,
    season,
    isDark,
    locale,
    muted,
    vehicleMode: hud.vehicleMode ?? vehicleMode,
    hasMoved,
    hud,
    wayfinder,
    hoveredPlace,
    selectedPlace,
    landmarkLabels,
    clearSelectedPlace,
    selectPlaceById,
    peekInsideShop,
    postcardFlash,
    postcardToast,
    activeOverlay,
    activeWaypoint,
    actions,
    getLoadedRoads,
    getLoadedCafes,
    setInputPaused,
    savePostcard,
  };
}
