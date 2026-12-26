import { memo, useEffect, useRef, type PointerEvent } from 'react';
import {
  ArrowUp,
  Bell,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Footprints,
  Navigation,
  Orbit,
  Plane,
  Zap,
} from 'lucide-react';
import type { CameraMode, Locale } from '../../world/types';
import { glassSurfaceClass, type HudViewportProfile, type RideActions } from './types';

export interface TouchControlsProps {
  locale: Locale;
  isDark: boolean;
  viewport: HudViewportProfile;
  speedKmh: number;
  cameraAltitudeM?: number;
  isEbike: boolean;
  isCruising: boolean;
  viewMode: CameraMode;
  actions: Pick<
    RideActions,
    | 'setTouchInput'
    | 'cycleViewMode'
    | 'ringBell'
    | 'triggerHop'
    | 'toggleCruise'
    | 'toggleEbike'
  >;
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

export const TouchControls = memo(function TouchControls({
  locale,
  isDark,
  viewport,
  speedKmh,
  cameraAltitudeM,
  isEbike,
  isCruising,
  viewMode,
  actions,
}: TouchControlsProps) {
  const { screenClass } = viewport;
  const isLandscape = screenClass === 'phone-landscape';
  const isTablet = screenClass === 'tablet';
  const inlineRightCluster = isLandscape || isTablet;
  const glassClass = glassSurfaceClass(isDark);

  const steerPointerRef = useRef<{ id: number; dir: -1 | 1 } | null>(null);
  const pedalPointerRef = useRef<number | null>(null);

  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0051a8]';

  // Fail-safe reset on window blur / tab switch so steering or pedal never gets stuck
  useEffect(() => {
    const clearAll = () => {
      if (steerPointerRef.current !== null || pedalPointerRef.current !== null) {
        steerPointerRef.current = null;
        pedalPointerRef.current = null;
        actions.setTouchInput({ steer: 0, pedal: false });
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

  const handleSteerDown = (dir: -1 | 1) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
    steerPointerRef.current = { id: e.pointerId, dir };
    actions.setTouchInput({ steer: dir });
  };

  const handleSteerEnd = (e: PointerEvent<HTMLButtonElement>) => {
    if (steerPointerRef.current && steerPointerRef.current.id === e.pointerId) {
      steerPointerRef.current = null;
      actions.setTouchInput({ steer: 0 });
    }
  };

  const handlePedalDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
    pedalPointerRef.current = e.pointerId;
    actions.setTouchInput({ pedal: true });
  };

  const handlePedalEnd = (e: PointerEvent<HTMLButtonElement>) => {
    if (pedalPointerRef.current === e.pointerId) {
      pedalPointerRef.current = null;
      actions.setTouchInput({ pedal: false });
    }
  };

  const btnHeight = isLandscape ? 'h-11' : 'h-12';
  const steerSize = isLandscape ? 'h-11 w-11' : 'h-12 w-12';
  const subBtnBg = isDark
    ? 'bg-white/10 active:bg-white/25'
    : 'bg-black/6 active:bg-black/15';

  const readoutLabel =
    viewMode === 'drone' && cameraAltitudeM !== undefined
      ? `${Math.round(cameraAltitudeM)}m`
      : `${speedKmh}`;

  const hopButton = (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        actions.triggerHop();
      }}
      onClick={(e) => {
        // Keyboard / assistive activation fallback
        if (e.detail === 0) actions.triggerHop();
      }}
      aria-label={locale === 'fr' ? 'Sauter un nid-de-poule' : 'Hop over pothole'}
      title={locale === 'fr' ? 'Saut (Espace)' : 'Hop (Space)'}
      className={`apple-btn touch-none flex cursor-pointer items-center justify-center rounded-full ${
        inlineRightCluster ? `${btnHeight} min-w-[46px] px-2.5` : 'h-11 min-w-[48px] px-3'
      } ${focusCls} ${inlineRightCluster ? subBtnBg : `${glassClass} font-semibold`}`}
    >
      <ArrowUp className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  const cruiseButton = (
    <button
      type="button"
      onClick={actions.toggleCruise}
      aria-pressed={isCruising}
      aria-label={locale === 'fr' ? 'Mode croisière' : 'Cruise mode'}
      style={{ touchAction: 'manipulation' }}
      className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${
        inlineRightCluster ? `${btnHeight} w-11` : 'h-11 w-11'
      } ${focusCls} ${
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

  const ebikeButton = (
    <button
      type="button"
      onClick={actions.toggleEbike}
      aria-pressed={isEbike}
      aria-label={
        isEbike
          ? locale === 'fr'
            ? 'Passer au BIXI classique'
            : 'Switch to Classic BIXI'
          : locale === 'fr'
            ? 'Activer le BIXI électrique'
            : 'Switch to E-Bike BIXI'
      }
      style={{ touchAction: 'manipulation' }}
      className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${
        inlineRightCluster ? `${btnHeight} w-11` : 'h-11 w-11'
      } ${focusCls} ${
        isEbike
          ? isDark
            ? 'bg-[#60a5fa]/25 text-[#93c5fd]'
            : 'bg-[#0051a8]/15 text-[#0051a8]'
          : inlineRightCluster
            ? subBtnBg
            : glassClass
      }`}
    >
      <Zap className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1600px] items-end justify-between gap-2">
      {/* Left Thumb: Smooth Zero-Latency Steer Left / Right (>= 44x44px, touch-none) */}
      <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
        <button
          type="button"
          aria-label={locale === 'fr' ? 'Tourner à gauche' : 'Steer left'}
          onPointerDown={handleSteerDown(-1)}
          onPointerUp={handleSteerEnd}
          onPointerCancel={handleSteerEnd}
          onLostPointerCapture={handleSteerEnd}
          className={`apple-btn touch-none flex cursor-pointer items-center justify-center rounded-full ${steerSize} ${subBtnBg} ${focusCls}`}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label={locale === 'fr' ? 'Tourner à droite' : 'Steer right'}
          onPointerDown={handleSteerDown(1)}
          onPointerUp={handleSteerEnd}
          onPointerCancel={handleSteerEnd}
          onLostPointerCapture={handleSteerEnd}
          className={`apple-btn touch-none flex cursor-pointer items-center justify-center rounded-full ${steerSize} ${subBtnBg} ${focusCls}`}
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Right Thumb: Preserves wide open center gap over BIXI handlebars! */}
      <div className={`flex flex-col items-end ${isLandscape ? 'gap-1.5' : 'gap-2'}`}>
        {/* Portrait Phone: Stack Hop + Cruise + E-Bike neatly above the main thumb pill */}
        {!inlineRightCluster && (
          <div className="pointer-events-auto flex items-center gap-1.5">
            {cruiseButton}
            {ebikeButton}
            {hopButton}
          </div>
        )}

        {/* Phone Landscape: Compact Cruise + E-Bike pill stacked above right thumb pill */}
        {isLandscape && (
          <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
            {cruiseButton}
            {ebikeButton}
          </div>
        )}

        <div className={`pointer-events-auto flex items-center gap-1 rounded-full p-1 ${glassClass}`}>
          {isTablet && (
            <>
              {cruiseButton}
              {ebikeButton}
            </>
          )}

          <button
            type="button"
            onClick={actions.cycleViewMode}
            aria-label={locale === 'fr' ? 'Changer de vue' : 'Switch camera view'}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn flex ${btnHeight} min-w-[46px] cursor-pointer items-center justify-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums ${subBtnBg} ${focusCls}`}
          >
            <span>{readoutLabel}</span>
            <ViewModeGlyph mode={viewMode} />
          </button>

          <button
            type="button"
            onClick={actions.ringBell}
            aria-label={locale === 'fr' ? 'Sonner la cloche BIXI' : 'Ring BIXI bell'}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn flex ${btnHeight} w-11 cursor-pointer items-center justify-center rounded-full ${subBtnBg} ${focusCls}`}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
          </button>

          {inlineRightCluster && hopButton}

          <button
            type="button"
            aria-label={locale === 'fr' ? 'Maintenir pour pédaler' : 'Hold to pedal'}
            onPointerDown={handlePedalDown}
            onPointerUp={handlePedalEnd}
            onPointerCancel={handlePedalEnd}
            onLostPointerCapture={handlePedalEnd}
            className={`apple-btn touch-none flex ${btnHeight} min-w-[60px] cursor-pointer items-center justify-center rounded-full bg-[#1d1d1f] px-4 text-xs font-semibold text-white ${focusCls}`}
          >
            {locale === 'fr' ? 'Pédaler' : 'Pedal'}
          </button>
        </div>
      </div>
    </div>
  );
});
