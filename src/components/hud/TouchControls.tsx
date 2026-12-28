import { memo, useEffect, useRef, type PointerEvent } from 'react';
import {
  ArrowDown,
  Bell,
  Bike,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Footprints,
  Navigation,
  Orbit,
  Plane,
  Route,
  Zap,
} from 'lucide-react';
import type { CameraMode, Locale, VehicleMode } from '../../world/types';
import {
  getVehicleModeLabel,
  getVehicleModeShortLabel,
  glassSurfaceClass,
  type HudViewportProfile,
  type RideActions,
} from './types';

export interface TouchControlsProps {
  locale: Locale;
  isDark: boolean;
  viewport: HudViewportProfile;
  speedKmh: number;
  cameraAltitudeM?: number;
  vehicleMode: VehicleMode;
  isCruising: boolean;
  isAutoTourActive?: boolean;
  onToggleAutoTour?: () => void;
  viewMode: CameraMode;
  actions: Pick<
    RideActions,
    | 'setTouchInput'
    | 'cycleViewMode'
    | 'ringBell'
    | 'toggleCruise'
    | 'cycleVehicleMode'
  >;
}

function TouchVehicleGlyph({ mode }: { mode: VehicleMode }) {
  if (mode === 'ebike') return <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />;
  if (mode === 'motorcycle') {
    return (
      <svg
        className="h-4 w-4 shrink-0"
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
  return <Bike className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

function ViewModeGlyph({ mode }: { mode: CameraMode }) {
  switch (mode) {
    case 'orbit':
      return <Orbit className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />;
    case 'drone':
      return <Plane className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />;
    case 'stroll':
      return <Footprints className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />;
    case 'chase':
      return <Compass className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />;
    case 'handlebars':
    default:
      return <Eye className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />;
  }
}

type TouchRole = 'left' | 'right' | 'pedal' | 'brake';

export const TouchControls = memo(function TouchControls({
  locale,
  isDark,
  viewport,
  speedKmh,
  cameraAltitudeM,
  vehicleMode,
  isCruising,
  isAutoTourActive = false,
  onToggleAutoTour,
  viewMode,
  actions,
}: TouchControlsProps) {
  const { screenClass } = viewport;
  const isLandscape = screenClass === 'phone-landscape';
  const isTablet = screenClass === 'tablet';
  const inlineRightCluster = isLandscape || isTablet;
  const glassClass = glassSurfaceClass(isDark);

  const activePointersRef = useRef<Map<number, TouchRole>>(new Map());

  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0051a8]';

  const emitActiveTouchInput = () => {
    let steer: -1 | 0 | 1 = 0;
    let pedal = false;
    let brake = false;
    for (const role of activePointersRef.current.values()) {
      if (role === 'left') steer = -1;
      else if (role === 'right') steer = 1;
      else if (role === 'pedal') pedal = true;
      else if (role === 'brake') brake = true;
    }
    actions.setTouchInput({ steer, pedal, brake });
  };

  // Fail-safe reset on window blur / tab switch so steering, brake, or pedal never gets stuck
  useEffect(() => {
    const clearAll = () => {
      if (activePointersRef.current.size > 0) {
        activePointersRef.current.clear();
        actions.setTouchInput({ steer: 0, pedal: false, brake: false });
      }
    };
    const onVisibility = () => {
      if (document.hidden) clearAll();
    };
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', onVisibility);
      clearAll();
    };
  }, [actions]);

  const handlePointerRoleDown =
    (role: TouchRole) => (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active pointer
      }
      // Delete and re-insert so the most recent active steer pointer wins in iteration order
      activePointersRef.current.delete(e.pointerId);
      activePointersRef.current.set(e.pointerId, role);
      emitActiveTouchInput();
    };

  const handlePointerRoleEnd = (e: PointerEvent<HTMLButtonElement>) => {
    if (activePointersRef.current.delete(e.pointerId)) {
      emitActiveTouchInput();
    }
  };

  const btnHeight = 'min-h-[44px] h-11';
  const steerSize = isLandscape ? 'min-h-[44px] min-w-[44px] h-11 w-11' : 'min-h-[44px] min-w-[44px] h-11 w-11';
  const subBtnBg = isDark
    ? 'bg-white/10 active:bg-white/25'
    : 'bg-black/6 active:bg-black/15';

  const readoutLabel =
    viewMode === 'drone' && cameraAltitudeM !== undefined
      ? `${Math.round(cameraAltitudeM)}m`
      : `${speedKmh}`;

  const cruiseButton = (
    <button
      type="button"
      onClick={actions.toggleCruise}
      aria-pressed={isCruising}
      aria-label={locale === 'fr' ? 'Mode croisière' : 'Cruise mode'}
      title={locale === 'fr' ? 'Mode croisière' : 'Cruise mode'}
      style={{ touchAction: 'manipulation' }}
      className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${btnHeight} min-w-[44px] w-11 ${focusCls} ${
        isCruising
          ? 'bg-[#0071e3] text-white'
          : inlineRightCluster
            ? subBtnBg
            : glassClass
      }`}
    >
      <Navigation className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  const autoRideButton = onToggleAutoTour ? (
    <button
      type="button"
      onClick={onToggleAutoTour}
      aria-pressed={isAutoTourActive}
      aria-label={locale === 'fr' ? 'Visite guidée auto' : 'Auto-Ride tour'}
      title={locale === 'fr' ? 'Visite guidée auto' : 'Auto-Ride tour'}
      style={{ touchAction: 'manipulation' }}
      className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${btnHeight} min-w-[44px] w-11 ${focusCls} ${
        isAutoTourActive
          ? 'bg-[#0071e3] text-white'
          : inlineRightCluster
            ? subBtnBg
            : glassClass
      }`}
    >
      <Route className="h-4 w-4" aria-hidden="true" />
    </button>
  ) : null;

  const vehicleModeLabel = getVehicleModeLabel(vehicleMode, locale);
  const vehicleShortLabel = getVehicleModeShortLabel(vehicleMode, locale);
  const isPoweredVehicle = vehicleMode !== 'classic';

  const vehicleButton = (
    <button
      type="button"
      onClick={actions.cycleVehicleMode}
      aria-label={
        locale === 'fr'
          ? `Véhicule : ${vehicleModeLabel}. Appuyer pour changer (BIXI, E-BIXI, Moto)`
          : `Vehicle: ${vehicleModeLabel}. Tap to switch (BIXI, E-BIXI, Moto)`
      }
      title={`${vehicleModeLabel} (E)`}
      style={{ touchAction: 'manipulation' }}
      className={`apple-btn flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full ${btnHeight} min-w-[44px] px-3 text-[11px] font-semibold ${focusCls} ${
        vehicleMode === 'motorcycle'
          ? 'bg-[#0071e3] text-white'
          : isPoweredVehicle
            ? isDark
              ? 'bg-[#60a5fa]/25 text-[#93c5fd]'
              : 'bg-[#0051a8]/15 text-[#0051a8]'
            : inlineRightCluster
              ? subBtnBg
              : glassClass
      }`}
    >
      <TouchVehicleGlyph mode={vehicleMode} />
      <span>{vehicleShortLabel}</span>
    </button>
  );

  const brakeButton = (
    <button
      type="button"
      aria-label={locale === 'fr' ? 'Freiner ou reculer' : 'Brake / Reverse'}
      title={locale === 'fr' ? 'Frein / Marche arrière (S)' : 'Brake / Reverse (S)'}
      onPointerDown={handlePointerRoleDown('brake')}
      onPointerUp={handlePointerRoleEnd}
      onPointerCancel={handlePointerRoleEnd}
      onLostPointerCapture={handlePointerRoleEnd}
      className={`apple-btn touch-none flex ${btnHeight} min-w-[44px] w-11 cursor-pointer items-center justify-center rounded-full ${subBtnBg} ${focusCls}`}
    >
      <ArrowDown className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  return (
    <div
      className="mx-auto flex w-full max-w-[1600px] items-end justify-between gap-2"
      style={{
        paddingBottom: isLandscape
          ? 'max(8px, env(safe-area-inset-bottom))'
          : 'max(12px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
      }}
    >
      {/* Left Thumb: Smooth Zero-Latency Steer Left / Right (>= 44x44px, touch-none) */}
      <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
        <button
          type="button"
          aria-label={locale === 'fr' ? 'Tourner à gauche' : 'Steer left'}
          onPointerDown={handlePointerRoleDown('left')}
          onPointerUp={handlePointerRoleEnd}
          onPointerCancel={handlePointerRoleEnd}
          onLostPointerCapture={handlePointerRoleEnd}
          className={`apple-btn touch-none flex cursor-pointer items-center justify-center rounded-full ${steerSize} ${subBtnBg} ${focusCls}`}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label={locale === 'fr' ? 'Tourner à droite' : 'Steer right'}
          onPointerDown={handlePointerRoleDown('right')}
          onPointerUp={handlePointerRoleEnd}
          onPointerCancel={handlePointerRoleEnd}
          onLostPointerCapture={handlePointerRoleEnd}
          className={`apple-btn touch-none flex cursor-pointer items-center justify-center rounded-full ${steerSize} ${subBtnBg} ${focusCls}`}
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Right Thumb: Preserves wide open center gap over BIXI handlebars! */}
      <div className={`flex flex-col items-end ${isLandscape ? 'gap-1.5' : 'gap-2'}`}>
        {/* Portrait Phone: Stack Cruise + Auto-Ride + 3-Mode Vehicle Pill */}
        {!inlineRightCluster && (
          <div className="pointer-events-auto flex items-center gap-1.5">
            {cruiseButton}
            {autoRideButton}
            {vehicleButton}
          </div>
        )}

        {/* Phone Landscape: Compact Cruise + Auto-Ride + 3-Mode Vehicle pill stacked above right thumb pill */}
        {isLandscape && (
          <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
            {cruiseButton}
            {autoRideButton}
            {vehicleButton}
          </div>
        )}

        <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
          {isTablet && (
            <>
              {cruiseButton}
              {autoRideButton}
              {vehicleButton}
            </>
          )}

          <button
            type="button"
            onClick={actions.cycleViewMode}
            aria-label={locale === 'fr' ? 'Changer de vue' : 'Switch camera view'}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn flex ${btnHeight} min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums ${subBtnBg} ${focusCls}`}
          >
            <span>{readoutLabel}</span>
            <ViewModeGlyph mode={viewMode} />
          </button>

          <button
            type="button"
            onClick={actions.ringBell}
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
            className={`apple-btn flex ${btnHeight} min-w-[44px] w-11 cursor-pointer items-center justify-center rounded-full ${subBtnBg} ${focusCls}`}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
          </button>

          {brakeButton}

          <button
            type="button"
            aria-label={
              vehicleMode === 'motorcycle'
                ? locale === 'fr'
                  ? 'Maintenir pour accélérer'
                  : 'Hold for throttle'
                : locale === 'fr'
                  ? 'Maintenir pour pédaler'
                  : 'Hold to pedal'
            }
            onPointerDown={handlePointerRoleDown('pedal')}
            onPointerUp={handlePointerRoleEnd}
            onPointerCancel={handlePointerRoleEnd}
            onLostPointerCapture={handlePointerRoleEnd}
            className={`apple-btn touch-none flex ${btnHeight} min-w-[58px] cursor-pointer items-center justify-center rounded-full bg-[#1d1d1f] px-3.5 text-xs font-semibold text-white ${focusCls}`}
          >
            {vehicleMode === 'motorcycle'
              ? locale === 'fr'
                ? 'Gaz'
                : 'Gas'
              : locale === 'fr'
                ? 'Pédaler'
                : 'Pedal'}
          </button>
        </div>
      </div>
    </div>
  );
});
