import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import { ArrowUp, CornerUpLeft, CornerUpRight, X } from 'lucide-react';
import { Minimap } from './components/Minimap';
import { PlaceCard } from './components/PlaceCard';
import { ContextToast } from './components/hud/ContextToast';
import { DesktopDock } from './components/hud/DesktopDock';
import { LandmarkLabels } from './components/hud/LandmarkLabels';
import { LoadingOverlay } from './components/hud/LoadingOverlay';
import { SpeechBubble } from './components/hud/SpeechBubble';
import { TopBar } from './components/hud/TopBar';
import { TouchControls } from './components/hud/TouchControls';
import { formatDistanceM, glassSurfaceClass } from './components/hud/types';
import { buildHudViewport, useMontrealWorld } from './hooks/useMontrealWorld';
import { useViewportProfile } from './hooks/useViewportProfile';
import { MONTREAL_SPOTS } from './world/types';

const prefetchMapModal = () => import('./components/MapModal');
const prefetchHelpModal = () => import('./components/KeyboardHelpModal');

const LazyMapModal = lazy(() => prefetchMapModal().then((m) => ({ default: m.MapModal })));
const LazyKeyboardHelpModal = lazy(() =>
  prefetchHelpModal().then((m) => ({ default: m.KeyboardHelpModal })),
);

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  );
}

export default function App() {
  const viewport = useViewportProfile();
  const [touchOverride, setTouchOverride] = useState(false);
  const [mapMounted, setMapMounted] = useState(false);
  const [helpMounted, setHelpMounted] = useState(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const prevAnyModalOpenRef = useRef(false);
  const spotParamAppliedRef = useRef(false);

  const world = useMontrealWorld();
  const {
    mountRef, manifestStatus, manifest, retryManifest, weather, liveDocks,
    activeSpotId, mood, season, isDark, locale, muted, realMontreal, hasMoved, hud, wayfinder,
    hoveredPlace, selectedPlace, landmarkLabels, clearSelectedPlace, selectPlaceById, peekInsideShop,
    postcardFlash, postcardToast, activeOverlay, activeWaypoint,
    actions, getLoadedRoads, getLoadedCafes, setInputPaused,
  } = world;

  const anyModalOpen = (activeOverlay === 'map' && manifest !== null) || activeOverlay === 'help';
  const showTouchControls = viewport.showTouchControls || touchOverride;

  const hudActions = useMemo(
    () => ({
      ...actions,
      openOverlay: (overlay: Parameters<typeof actions.openOverlay>[0]) => {
        if (overlay === 'map' && !manifest) return;
        if ((overlay === 'map' || overlay === 'help') && !anyModalOpen) {
          lastTriggerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }
        actions.openOverlay(overlay);
      },
    }),
    [actions, manifest, anyModalOpen],
  );

  // URL ?spot=<id> is resolved eagerly in useMontrealWorld before engine creation;
  // this effect stays as a safe no-op guard unless activeSpotId somehow differs.
  useEffect(() => {
    if (!manifest || spotParamAppliedRef.current) return;
    spotParamAppliedRef.current = true;
    const requestedSpotId = new URLSearchParams(window.location.search).get('spot');
    if (!requestedSpotId) return;
    const match = MONTREAL_SPOTS.find((s) => s.id === requestedSpotId);
    if (match && match.id !== activeSpotId) {
      actions.jumpSpot(match);
    }
  }, [manifest, activeSpotId, actions]);

  useEffect(() => { setInputPaused(anyModalOpen); }, [anyModalOpen, setInputPaused]);
  useEffect(() => {
    const wasOpen = prevAnyModalOpenRef.current;
    prevAnyModalOpenRef.current = anyModalOpen;
    if (wasOpen && !anyModalOpen) {
      const target = lastTriggerRef.current;
      lastTriggerRef.current = null;
      if (target && target.isConnected) {
        const rafId = window.requestAnimationFrame(() => {
          if (target.isConnected && !target.closest('[inert]')) {
            target.focus({ preventScroll: true });
          }
        });
        return () => window.cancelAnimationFrame(rafId);
      }
    }
  }, [anyModalOpen]);
  useEffect(() => {
    if (activeOverlay === 'map' && manifest) setMapMounted(true);
    else if (activeOverlay === 'help') setHelpMounted(true);
  }, [activeOverlay, manifest]);
  useEffect(() => {
    if (viewport.showTouchControls) setTouchOverride(false);
  }, [viewport.showTouchControls]);

  const hudViewport = useMemo(
    () => buildHudViewport(viewport, showTouchControls, () => setTouchOverride(true)),
    [viewport, showTouchControls],
  );

  // Capture-phase dismissal of non-modal popovers when clicking outside [data-popover-root]
  useEffect(() => {
    if (activeOverlay !== 'mood' && activeOverlay !== 'tour' && activeOverlay !== 'view') return;
    const onPointerDownCapture = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-popover-root]')) return;
      actions.closeOverlay();
    };
    window.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
    return () => window.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
  }, [activeOverlay, actions]);

  // Global keyboard shortcuts (M map, ? help, E e-bike, P postcard, R Real Montreal, Esc close overlay)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeOverlay !== 'none') hudActions.closeOverlay();
        return;
      }
      if (e.repeat) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;

      const k = e.key.toLowerCase();
      if (k === 'm') {
        if (activeOverlay === 'map') hudActions.closeOverlay();
        else {
          if (!manifest) return;
          hudActions.openOverlay('map');
        }
        return;
      }
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        if (activeOverlay === 'help') hudActions.closeOverlay();
        else hudActions.openOverlay('help');
        return;
      }
      if (anyModalOpen) return;

      if (k === 'e') hudActions.toggleEbike();
      else if (k === 'p') hudActions.savePostcard();
      else if (k === 'r') hudActions.toggleRealMontreal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeOverlay, anyModalOpen, hudActions, manifest]);

  const handlePrefetchTrigger = useCallback((e: SyntheticEvent) => {
    const label = (e.target as HTMLElement | null)?.closest('button')?.getAttribute('aria-label')?.toLowerCase() ?? '';
    if (label.includes('map') || label.includes('carte')) void prefetchMapModal();
    else if (label.includes('shortcut') || label.includes('raccourci')) void prefetchHelpModal();
  }, []);

  const roads = getLoadedRoads();
  const activeTarget = wayfinder?.target ?? activeWaypoint;
  const activeRoute = hud.activeRoute ?? null;

  const dispatchRoadNav = useCallback(
    (
      detail:
        | { action: 'ride'; x: number; z: number; label: string }
        | { action: 'tour' }
        | { action: 'stop' },
    ) => {
      window.dispatchEvent(new CustomEvent('mtl-road-nav', { detail }));
    },
    [],
  );

  const handleToggleAutoTour = useCallback(() => {
    if (activeRoute?.isTour) {
      dispatchRoadNav({ action: 'stop' });
    } else {
      dispatchRoadNav({ action: 'tour' });
    }
  }, [activeRoute?.isTour, dispatchRoadNav]);

  return (
    <>
      <main
        inert={anyModalOpen}
        aria-hidden={anyModalOpen}
        className="relative h-[100dvh] w-screen overflow-hidden select-none"
      >
        <div
          ref={mountRef}
          style={{ touchAction: 'none' }}
          className="h-full w-full cursor-grab active:cursor-grabbing"
        />

        {postcardFlash && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-white/70 transition-opacity duration-150" />
        )}

        <LoadingOverlay status={manifestStatus} locale={locale} isDark={isDark} onRetry={retryManifest} />

        <LandmarkLabels
          labels={landmarkLabels}
          hovered={hoveredPlace}
          isDark={isDark}
          onSelectLabel={selectPlaceById}
        />

        {selectedPlace && (
          <PlaceCard
            place={selectedPlace}
            locale={locale}
            isDark={isDark}
            onClose={clearSelectedPlace}
            onRideHere={(place) => {
              dispatchRoadNav({
                action: 'ride',
                x: place.x,
                z: place.z,
                label: locale === 'fr' ? place.nameFr : place.name,
              });
              hudActions.setViewMode('handlebars');
              clearSelectedPlace();
            }}
            onJumpHere={(place) => {
              hudActions.jumpXZ(place.x, place.z);
              hudActions.setViewMode('handlebars');
              clearSelectedPlace();
            }}
            onPeekInside={(place) => {
              peekInsideShop(place);
            }}
            onOrbitHere={(place) => {
              hudActions.jumpXZ(place.x, place.z);
              hudActions.setViewMode('orbit');
            }}
          />
        )}

        {activeRoute && (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto fixed left-1/2 top-[76px] z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-lg ${glassSurfaceClass(isDark)} ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-400">
              {activeRoute.turnSide < 0 ? (
                <CornerUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
              ) : activeRoute.turnSide > 0 ? (
                <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </span>
            <span className="max-w-[180px] truncate">{activeRoute.label}</span>
            <span className={`tabular-nums text-[11px] font-medium ${isDark ? 'text-cyan-200/90' : 'text-sky-700'}`}>
              {formatDistanceM(activeRoute.remainingM)}
            </span>
            <button
              type="button"
              onClick={() => dispatchRoadNav({ action: 'stop' })}
              aria-label={locale === 'fr' ? 'Arrêter la navigation' : 'Cancel route'}
              className={`ml-0.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full transition ${
                isDark ? 'hover:bg-white/15' : 'hover:bg-slate-900/10'
              }`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
          <div
            className="flex flex-col gap-2"
            onPointerOverCapture={handlePrefetchTrigger}
            onFocusCapture={handlePrefetchTrigger}
          >
            <TopBar
              locale={locale} isDark={isDark} viewport={hudViewport} mood={mood} season={season} weather={weather}
              muted={muted} realMontreal={realMontreal}
              effectiveWeatherEn={hud.effectiveWeatherEn} effectiveWeatherFr={hud.effectiveWeatherFr}
              driftPhaseEn={hud.driftPhaseEn} driftPhaseFr={hud.driftPhaseFr}
              activeSpotId={activeSpotId} streetName={hud.streetName}
              neighborhoodEn={hud.neighborhoodEn} neighborhoodFr={hud.neighborhoodFr}
              gradePct={hud.gradePct} unlockedMoments={hud.unlockedMoments}
              activeOverlay={activeOverlay} wayfinder={wayfinder}
              riderX={hud.x} riderZ={hud.z} headingRad={hud.headingRad} roads={roads}
              bixiDocks={liveDocks} metroEntrances={manifest?.metroEntrances ?? []}
              minimap={
                <Minimap
                  riderX={hud.x} riderZ={hud.z} headingRad={hud.headingRad} roads={roads}
                  bixiDocks={liveDocks} metroEntrances={manifest?.metroEntrances ?? []}
                  isDark={isDark} sizePx={hudViewport.minimapSizePx}
                  waypoint={activeTarget} locale={locale}
                  onClick={() => hudActions.openOverlay('map')}
                />
              }
              actions={hudActions}
            />
            <SpeechBubble
              bubble={hud.speechBubble} locale={locale} isDark={isDark}
              realMontreal={realMontreal}
              unlockedMoments={hud.unlockedMoments} postcardToast={postcardToast}
              isEbike={hud.isEbike} isCruising={hud.isCruising} viewMode={hud.viewMode}
              nearbyBixiName={hud.nearbyBixi?.name ?? null}
              nearbyBixiCount={hud.nearbyBixi?.bikesAvailable}
              nearbyMetroName={hud.nearbyMetro?.name ?? null}
            />
          </div>

          <div
            className="flex flex-col gap-2"
            style={{
              paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
              paddingLeft: 'max(12px, env(safe-area-inset-left))',
              paddingRight: 'max(12px, env(safe-area-inset-right))',
            }}
          >
            <ContextToast
              locale={locale} isDark={isDark} isEbike={hud.isEbike}
              useTouchTargets={hudViewport.useTouchTargets}
              nearbyBixi={hud.nearbyBixi} nearbyMetro={hud.nearbyMetro}
              postcardToast={postcardToast}
              onToggleEbike={hudActions.toggleEbike}
              onOpenMap={() => hudActions.openOverlay('map')}
            />
            {showTouchControls ? (
              <TouchControls
                locale={locale} isDark={isDark} viewport={hudViewport}
                speedKmh={hud.speedKmh} cameraAltitudeM={hud.cameraAltitudeM}
                isEbike={hud.isEbike} isCruising={hud.isCruising}
                viewMode={hud.viewMode} actions={hudActions}
              />
            ) : (
              <DesktopDock
                locale={locale} isDark={isDark} viewport={hudViewport}
                activeSpotId={activeSpotId} hasMoved={hasMoved}
                speedKmh={hud.speedKmh} cameraAltitudeM={hud.cameraAltitudeM}
                isEbike={hud.isEbike} isCruising={hud.isCruising}
                isAutoTourActive={Boolean(activeRoute?.isTour)}
                onToggleAutoTour={handleToggleAutoTour}
                viewMode={hud.viewMode} activeOverlay={activeOverlay} actions={hudActions}
              />
            )}
          </div>
        </div>
      </main>

      <Suspense fallback={null}>
        {manifest && (activeOverlay === 'map' || mapMounted) && (
          <LazyMapModal
            open={activeOverlay === 'map'} locale={locale} isDark={isDark} manifest={manifest}
            riderX={hud.x} riderZ={hud.z} riderHeadingRad={hud.headingRad} roads={roads}
            bixiDocks={liveDocks} loadedCafes={getLoadedCafes()}
            activeWaypoint={activeTarget} onPinWaypoint={actions.setWaypoint}
            onClose={actions.closeOverlay} onJumpSpot={actions.jumpSpot}
            onJumpXZ={(x, z, headingDeg) => actions.jumpXZ(x, z, headingDeg)}
          />
        )}
        {(activeOverlay === 'help' || helpMounted) && (
          <LazyKeyboardHelpModal
            open={activeOverlay === 'help'} locale={locale} isDark={isDark}
            onClose={actions.closeOverlay}
          />
        )}
      </Suspense>
    </>
  );
}
