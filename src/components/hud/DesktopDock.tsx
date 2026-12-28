import { memo, useEffect, useRef, type KeyboardEvent } from 'react';
import {
  Bell,
  Bike,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Footprints,
  Navigation,
  Orbit,
  Plane,
  Route,
  Smartphone,
  Zap,
} from 'lucide-react';
import type { CameraMode, Locale, VehicleMode } from '../../world/types';
import { MONTREAL_SPOTS } from '../../world/types';
import {
  VEHICLE_MODE_OPTIONS,
  VIEW_MODE_OPTIONS,
  getViewModeLabel,
  glassSurfaceClass,
  type HudOverlay,
  type HudViewportProfile,
  type RideActions,
} from './types';
import { useHorizontalScrollHints } from './useHorizontalScrollHints';

export interface DesktopDockProps {
  locale: Locale;
  isDark: boolean;
  viewport: HudViewportProfile;
  activeSpotId: string | null;
  hasMoved: boolean;
  speedKmh: number;
  cameraAltitudeM?: number;
  vehicleMode: VehicleMode;
  isCruising: boolean;
  isAutoTourActive?: boolean;
  onToggleAutoTour?: () => void;
  viewMode: CameraMode;
  activeOverlay: HudOverlay;
  actions: Pick<
    RideActions,
    | 'jumpSpot'
    | 'toggleCruise'
    | 'setViewMode'
    | 'setVehicleMode'
    | 'ringBell'
    | 'openOverlay'
    | 'closeOverlay'
  >;
}

function VehicleModeGlyph({ mode }: { mode: VehicleMode }) {
  if (mode === 'ebike') return <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (mode === 'motorcycle') {
    return (
      <svg
        className="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="5.5" cy="17.5" r="3" />
        <circle cx="18.5" cy="17.5" r="3" />
        <path d="M5.5 17.5h6l3-6.5h3.5" />
        <path d="M9 11h4.5l1.5-3h3" />
        <path d="M16 11l2.5 6.5" />
      </svg>
    );
  }
  return <Bike className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function ViewModeIcon({ mode }: { mode: CameraMode }) {
  switch (mode) {
    case 'orbit':
      return <Orbit className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'drone':
      return <Plane className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'stroll':
      return <Footprints className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'chase':
      return <Compass className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'handlebars':
    default:
      return <Eye className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export const DesktopDock = memo(function DesktopDock({
  locale,
  isDark,
  viewport,
  activeSpotId,
  hasMoved,
  speedKmh,
  cameraAltitudeM,
  vehicleMode,
  isCruising,
  isAutoTourActive = false,
  onToggleAutoTour,
  viewMode,
  activeOverlay,
  actions,
}: DesktopDockProps) {
  const { useTouchTargets, hasAnyTouch, requestTouchControls } = viewport;
  const glassClass = glassSurfaceClass(isDark);
  const viewMenuOpen = activeOverlay === 'view';
  const viewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const prevOverlayRef = useRef<HudOverlay>(activeOverlay);
  const desktopPlacesScroll = useHorizontalScrollHints(activeSpotId, 24);

  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0051a8]';

  useEffect(() => {
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = activeOverlay;
    if (prev === 'view' && activeOverlay === 'none') {
      viewTriggerRef.current?.focus();
    }
  }, [activeOverlay]);

  const handleViewMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      actions.closeOverlay();
      return;
    }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const controlBtnHeight = useTouchTargets ? 'min-h-[44px]' : 'py-1.5';
  const bellBtnSize = useTouchTargets ? 'h-11 w-11' : 'h-7 w-7';
  const hoverCls = isDark ? 'hover:bg-white/10' : 'hover:bg-black/6';

  return (
    <div className="mx-auto flex w-full max-w-[1600px] items-end justify-between gap-4">
      {/* Bottom-Left: Quiet 1-Tap Montreal Places Pill */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <nav
          aria-label={locale === 'fr' ? 'Quartiers de Montréal' : 'Montreal neighborhoods'}
          className={`pointer-events-auto flex min-w-0 items-center rounded-full p-1 ${glassClass}`}
        >
          {desktopPlacesScroll.canScrollLeft && (
            <button
              type="button"
              onClick={() => desktopPlacesScroll.nudge(-1)}
              aria-label={
                locale === 'fr'
                  ? 'Défiler les quartiers vers la gauche'
                  : 'Scroll neighborhoods left'
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full ${focusCls} ${hoverCls}`}
            >
              <ChevronLeft className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>
          )}

          <div
            ref={desktopPlacesScroll.scrollerRef}
            style={{
              touchAction: 'pan-x',
              WebkitOverflowScrolling: 'touch',
              maskImage: desktopPlacesScroll.maskImage,
              WebkitMaskImage: desktopPlacesScroll.maskImage,
            }}
            className="thin-scroll flex min-w-0 items-center gap-0.5 overflow-x-auto"
          >
            {MONTREAL_SPOTS.map((spot) => {
              const active = activeSpotId === spot.id;
              return (
                <button
                  key={spot.id}
                  data-spot-id={spot.id}
                  type="button"
                  onClick={() => actions.jumpSpot(spot)}
                  aria-current={active ? 'location' : undefined}
                  style={{ touchAction: 'pan-x' }}
                  className={`apple-btn shrink-0 cursor-pointer whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium ${controlBtnHeight} ${focusCls} ${
                    active ? 'bg-[#0071e3] text-white' : hoverCls
                  }`}
                >
                  {locale === 'fr' ? spot.shortFr : spot.shortEn}
                </button>
              );
            })}
          </div>

          {desktopPlacesScroll.canScrollRight && (
            <button
              type="button"
              onClick={() => desktopPlacesScroll.nudge(1)}
              aria-label={
                locale === 'fr'
                  ? 'Défiler les quartiers vers la droite'
                  : 'Scroll neighborhoods right'
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full ${focusCls} ${hoverCls}`}
            >
              <ChevronRight className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>
          )}
        </nav>

        {hasAnyTouch && requestTouchControls && (
          <button
            type="button"
            onClick={requestTouchControls}
            aria-label={
              locale === 'fr' ? 'Afficher les commandes tactiles' : 'Show touch controls'
            }
            title={locale === 'fr' ? 'Commandes tactiles' : 'Touch controls'}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn pointer-events-auto flex cursor-pointer items-center justify-center rounded-full px-2.5 text-xs ${
              useTouchTargets ? 'h-11 w-11' : 'h-9 w-9'
            } ${focusCls} ${glassClass}`}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Bottom-Right: Onboarding Hint + Speedometer & Tactile Bike Controls */}
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {!hasMoved && activeOverlay !== 'view' && (
          <div
            className={`rounded-full px-3 py-1 text-[11px] font-medium ${
              isDark ? 'bg-black/65 text-white' : 'bg-white/90 text-[#1d1d1f]'
            }`}
          >
            {locale === 'fr'
              ? 'W A S D ou ↑ ↓ ← → pour rouler · E véhicule · B cloche · Glisser regarder'
              : 'W A S D or Arrow keys to ride · E vehicle · B bell · Drag to look'}
          </div>
        )}

        <div className={`pointer-events-auto flex items-center gap-1.5 rounded-full px-3.5 py-1.5 ${glassClass}`}>
          <div className="flex items-baseline gap-1 pr-1.5">
            <span className="tabular-nums text-base font-semibold tracking-tight">
              {viewMode === 'drone' && cameraAltitudeM !== undefined
                ? Math.round(cameraAltitudeM)
                : speedKmh}
            </span>
            <span className={`text-[10px] ${isDark ? 'text-slate-300' : 'text-[#48484a]'}`}>
              {viewMode === 'drone' && cameraAltitudeM !== undefined ? 'm' : 'km/h'}
            </span>
          </div>

          <div
            aria-hidden="true"
            className={`h-4 w-px ${isDark ? 'bg-white/15' : 'bg-black/10'}`}
          />

          <button
            type="button"
            onClick={actions.toggleCruise}
            aria-pressed={isCruising}
            title={locale === 'fr' ? 'Mode croisière (C)' : 'Cruise mode (C)'}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium ${controlBtnHeight} ${focusCls} ${
              isCruising ? 'bg-[#0071e3] text-white' : hoverCls
            }`}
          >
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === 'fr' ? 'Croisière' : 'Cruise'}</span>
          </button>

          {onToggleAutoTour && (
            <button
              type="button"
              onClick={onToggleAutoTour}
              aria-pressed={isAutoTourActive}
              title={
                locale === 'fr'
                  ? 'Visite guidée auto des quartiers'
                  : 'Guided street-by-street Auto-Ride tour'
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium ${controlBtnHeight} ${focusCls} ${
                isAutoTourActive ? 'bg-[#0071e3] text-white' : hoverCls
              }`}
            >
              <Route className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'fr' ? 'Visite auto' : 'Auto-Ride'}</span>
            </button>
          )}

          {/* 5-Mode View Switcher Pill + Origin-Aware bottom-right Popover */}
          <div className="relative" data-popover-root>
            <button
              ref={viewTriggerRef}
              type="button"
              onClick={() => {
                if (viewMenuOpen) actions.closeOverlay();
                else actions.openOverlay('view');
              }}
              aria-expanded={viewMenuOpen}
              aria-haspopup="menu"
              aria-controls="hud-view-menu"
              aria-label={
                locale === 'fr'
                  ? `Vue caméra : ${getViewModeLabel(viewMode, locale)}`
                  : `Camera view: ${getViewModeLabel(viewMode, locale)}`
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium ${controlBtnHeight} ${focusCls} ${hoverCls}`}
            >
              <ViewModeIcon mode={viewMode} />
              <span>{getViewModeLabel(viewMode, locale)}</span>
            </button>

            {viewMenuOpen && (
              <div
                id="hud-view-menu"
                role="menu"
                aria-label={locale === 'fr' ? 'Modes de caméra' : 'Camera modes'}
                onKeyDown={handleViewMenuKeyDown}
                style={{ transformOrigin: 'bottom right' }}
                className={`apple-popover absolute bottom-12 right-0 z-40 w-48 rounded-2xl p-1.5 ${glassClass}`}
              >
                {VIEW_MODE_OPTIONS.map((opt) => {
                  const selected = viewMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        actions.setViewMode(opt.id);
                        actions.closeOverlay();
                      }}
                      style={{ touchAction: 'manipulation' }}
                      className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 text-left text-xs font-medium ${
                        useTouchTargets ? 'min-h-[44px]' : 'h-9'
                      } ${focusCls} ${selected ? 'bg-[#0071e3] text-white' : hoverCls}`}
                    >
                      <span className="flex items-center gap-2">
                        <ViewModeIcon mode={opt.id} />
                        <span>{locale === 'fr' ? opt.fr : opt.en}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {selected && <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />}
                        <kbd
                          className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded px-1 font-mono text-[10px] font-semibold ${
                            selected
                              ? 'bg-white/20 text-white'
                              : isDark
                                ? 'bg-white/10 text-slate-300'
                                : 'bg-black/6 text-[#48484a]'
                          }`}
                        >
                          {opt.keycap}
                        </kbd>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3-Mode Vehicle Switcher: BIXI -> E-BIXI -> Moto (80 km/h) */}
          <div
            role="radiogroup"
            aria-label={locale === 'fr' ? 'Mode de véhicule' : 'Vehicle mode'}
            className={`flex items-center rounded-full p-0.5 ${
              isDark ? 'bg-white/10' : 'bg-black/[0.06]'
            }`}
          >
            {VEHICLE_MODE_OPTIONS.map((opt) => {
              const active = vehicleMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => actions.setVehicleMode(opt.id)}
                  title={`${locale === 'fr' ? opt.labelFr : opt.labelEn} · ${opt.speedHint} (E)`}
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold transition-colors ${
                    useTouchTargets ? 'min-h-[40px]' : 'h-7'
                  } ${focusCls} ${
                    active
                      ? 'bg-[#0071e3] text-white shadow-xs'
                      : isDark
                        ? 'text-slate-200 hover:bg-white/10'
                        : 'text-[#1d1d1f] hover:bg-black/6'
                  }`}
                >
                  <VehicleModeGlyph mode={opt.id} />
                  <span>{locale === 'fr' ? opt.shortFr : opt.shortEn}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={actions.ringBell}
            title={
              vehicleMode === 'motorcycle'
                ? locale === 'fr'
                  ? 'Klaxon / Cloche (B)'
                  : 'Horn / Bell (B)'
                : locale === 'fr'
                  ? 'Sonner la cloche (B)'
                  : 'Ring Bell (B)'
            }
            aria-label={
              vehicleMode === 'motorcycle'
                ? locale === 'fr'
                  ? 'Klaxonner'
                  : 'Sound horn'
                : locale === 'fr'
                  ? 'Sonner la cloche BIXI'
                  : 'Ring BIXI bell'
            }
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${bellBtnSize} ${focusCls} ${hoverCls}`}
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
