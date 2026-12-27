import { memo, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import {
  Camera,
  Check,
  CloudRain,
  CloudSnow,
  Compass,
  HelpCircle,
  Map as MapIcon,
  Moon,
  MoreHorizontal,
  Sparkles,
  Sun,
  Sunset,
  TrafficCone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  LiveBixiDock,
  Locale,
  MetroEntrance,
  NeighborhoodSpot,
  TourMomentId,
  WayfinderState,
  WorldMood,
  WorldSeason,
} from '../../world/types';
import { MONTREAL_MOMENTS, MONTREAL_SPOTS, getTourMoments } from '../../world/types';
import type { RoadSegmentIndex } from '../../world/chunkBuilder';
import type { MontrealWeather } from '../../types/montreal';
import { Minimap } from '../Minimap';
import { WayfinderChip } from './WayfinderChip';
import {
  MOOD_OPTIONS,
  SEASON_OPTIONS,
  getMinimapSizePx,
  glassSurfaceClass,
  type HudOverlay,
  type HudViewportProfile,
  type RideActions,
} from './types';

type MinimapWithSizeProps = React.ComponentProps<typeof Minimap> & { sizePx?: number };
const MinimapTyped = Minimap as ComponentType<MinimapWithSizeProps>;

export interface TopBarProps {
  locale: Locale;
  isDark: boolean;
  viewport: HudViewportProfile;
  mood: WorldMood;
  season?: WorldSeason;
  weather: MontrealWeather;
  muted: boolean;
  realMontreal: boolean;
  effectiveWeatherEn?: string;
  effectiveWeatherFr?: string;
  driftPhaseEn: string;
  driftPhaseFr: string;
  activeSpotId: string | null;
  streetName: string;
  neighborhoodEn: string;
  neighborhoodFr: string;
  gradePct: number;
  unlockedMoments: TourMomentId[];
  activeOverlay: HudOverlay;
  wayfinder?: WayfinderState | null;
  riderX: number;
  riderZ: number;
  headingRad: number;
  roads: RoadSegmentIndex[];
  bixiDocks: LiveBixiDock[];
  metroEntrances: MetroEntrance[];
  minimap?: ReactNode;
  actions: Pick<
    RideActions,
    | 'jumpSpot'
    | 'savePostcard'
    | 'setMood'
    | 'setSeason'
    | 'applyMoment'
    | 'setMuted'
    | 'setLocale'
    | 'toggleRealMontreal'
    | 'setWaypoint'
    | 'openOverlay'
    | 'closeOverlay'
  >;
}

function WeatherMoodIcon({
  mood,
  driftPhaseEn,
  isDark,
}: {
  mood: WorldMood;
  driftPhaseEn: string;
  isDark: boolean;
}) {
  const skyBlue = isDark ? 'text-[#60a5fa]' : 'text-[#0051a8]';
  const warmAmber = isDark ? 'text-amber-400' : 'text-amber-600';
  const nightIndigo = isDark ? 'text-indigo-300' : 'text-indigo-600';

  if (mood === 'snow' || (mood === 'drift' && driftPhaseEn === 'Light Flurries')) {
    return <CloudSnow className={`h-3.5 w-3.5 ${skyBlue}`} aria-hidden="true" />;
  }
  if (mood === 'rain' || (mood === 'drift' && driftPhaseEn === 'Passing Shower')) {
    return <CloudRain className={`h-3.5 w-3.5 ${skyBlue}`} aria-hidden="true" />;
  }
  if (mood === 'golden' || (mood === 'drift' && driftPhaseEn === 'Golden Hour')) {
    return <Sunset className={`h-3.5 w-3.5 ${warmAmber}`} aria-hidden="true" />;
  }
  if (mood === 'night' || mood === 'blue-hour') {
    return <Moon className={`h-3.5 w-3.5 ${nightIndigo}`} aria-hidden="true" />;
  }
  if (mood === 'drift') {
    return <Sparkles className={`h-3.5 w-3.5 ${warmAmber}`} aria-hidden="true" />;
  }
  return <Sun className={`h-3.5 w-3.5 ${warmAmber}`} aria-hidden="true" />;
}

function handleMenuKeyDown(
  e: KeyboardEvent<HTMLDivElement>,
  onEscape: () => void,
) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    onEscape();
    return;
  }
  const items = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]'),
  );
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
}

export const TopBar = memo(function TopBar({
  locale,
  isDark,
  viewport,
  mood,
  season = 'autumn',
  weather,
  muted,
  realMontreal = false,
  driftPhaseEn,
  driftPhaseFr,
  activeSpotId,
  streetName,
  neighborhoodEn,
  neighborhoodFr,
  gradePct,
  unlockedMoments,
  activeOverlay,
  wayfinder,
  riderX,
  riderZ,
  headingRad,
  roads,
  bixiDocks,
  metroEntrances,
  minimap,
  actions,
}: TopBarProps) {
  const { screenClass, showTouchControls, useTouchTargets, showTopPlacesStrip } = viewport;
  const isCompactPortrait = screenClass === 'compact-portrait';
  const isPhoneLandscape = screenClass === 'phone-landscape';
  const isPortraitPhone = screenClass === 'compact-portrait' || screenClass === 'phone-portrait';
  const collapseTopRightToMore =
    isCompactPortrait || (isPortraitPhone && (viewport.width ?? 999) < 460);
  const minimapSizePx = viewport.minimapSizePx ?? getMinimapSizePx(screenClass);
  const glassClass = glassSurfaceClass(isDark);

  const [moreOpen, setMoreOpen] = useState(false);
  const moodTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tourTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const prevOverlayRef = useRef<HudOverlay>(activeOverlay);

  const moodOpen = activeOverlay === 'mood';
  const tourOpen = activeOverlay === 'tour';

  // Close local `More` popover whenever a shared overlay opens
  useEffect(() => {
    if (activeOverlay !== 'none') setMoreOpen(false);
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = activeOverlay;
    if (prev === 'mood' && activeOverlay === 'none') {
      moodTriggerRef.current?.focus();
    } else if (prev === 'tour' && activeOverlay === 'none') {
      tourTriggerRef.current?.focus();
    }
  }, [activeOverlay]);

  // Dismiss popovers on outside pointerdown
  useEffect(() => {
    if (!moodOpen && !tourOpen && !moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-popover-root]')) return;
      setMoreOpen(false);
      if (moodOpen || tourOpen) actions.closeOverlay();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [moodOpen, tourOpen, moreOpen, actions]);

  const activeWeatherLabel = useMemo(() => {
    if (mood === 'drift') return locale === 'fr' ? driftPhaseFr : driftPhaseEn;
    const found = MOOD_OPTIONS.find((m) => m.id === mood);
    return (locale === 'fr' ? found?.fr : found?.en) ?? '';
  }, [mood, locale, driftPhaseEn, driftPhaseFr]);

  const btnHitSize = useTouchTargets ? 'min-h-[44px] min-w-[44px]' : 'h-9 min-w-[36px]';
  const squareBtnSize = useTouchTargets ? 'h-11 w-11' : 'h-9 w-9';
  const mutedTextCls = isDark ? 'text-slate-300' : 'text-[#48484a]';
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0051a8]';

  const handleToggleMood = () => {
    setMoreOpen(false);
    if (moodOpen) actions.closeOverlay();
    else actions.openOverlay('mood');
  };

  const handleToggleTour = () => {
    setMoreOpen(false);
    if (tourOpen) actions.closeOverlay();
    else actions.openOverlay('tour');
  };

  const tourMoments = useMemo(() => getTourMoments(realMontreal), [realMontreal]);

  const handleTourSelect = (spotId: string, momentId: TourMomentId, titleEn: string, titleFr: string) => {
    if (momentId === 'snow') actions.setMood('snow');
    const spot: NeighborhoodSpot | undefined = MONTREAL_SPOTS.find((s) => s.id === spotId);
    if (spot) {
      const targetCoords =
        momentId === 'pothole'
          ? realMontreal
            ? { x: -230.5, z: 341.0 }
            : { x: -145, z: 595 }
          : { x: spot.x, z: spot.z };

      actions.setWaypoint({
        id: `tour-${momentId}`,
        label: locale === 'fr' ? titleFr : titleEn,
        labelEn: titleEn,
        labelFr: titleFr,
        kind: 'landmark',
        x: targetCoords.x,
        z: targetCoords.z,
        tourMomentId: momentId,
        spotId: spot.id,
      });
      actions.jumpSpot(spot);
    }
    actions.closeOverlay();
  };

  const showLabelsOnControls =
    screenClass === 'laptop' || screenClass === 'ultrawide';
  const showDesktopTourInline = !isPortraitPhone;
  const showHelpButton = !showTouchControls;
  const showRealMontrealInRow2 = showTopPlacesStrip;
  const showRealMontrealInRow1 = !showTopPlacesStrip;

  const realMontrealSwitch = (
    <button
      type="button"
      role="switch"
      aria-checked={realMontreal}
      aria-label={locale === 'fr' ? 'Vivre le vrai Montréal' : 'Experience Real Montreal'}
      title={
        locale === 'fr'
          ? 'Vivre le vrai Montréal (R) — Cônes orange, nids-de-poule et répliques québécoises'
          : 'Experience Real Montreal (R) — Orange cones, potholes & spicy banter'
      }
      onClick={actions.toggleRealMontreal}
      style={{ touchAction: 'manipulation' }}
      className={`pointer-events-auto apple-btn flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full pl-2.5 pr-2 font-semibold tracking-[-0.01em] ${
        isPortraitPhone || isPhoneLandscape ? 'text-[11px]' : 'text-xs'
      } ${useTouchTargets ? 'min-h-[44px]' : 'h-9'} ${focusCls} ${
        realMontreal
          ? isDark
            ? 'border border-[#fb923c]/55 bg-[#331a0e]/88 text-[#ffedd5] shadow-[0_0_0_1px_rgba(251,146,60,0.4),0_4px_18px_rgba(255,90,31,0.28),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-[18px] backdrop-saturate-[160%] contrast-more:border-2 contrast-more:border-[#fdba74] contrast-more:bg-[#1c0d06] contrast-more:text-white contrast-more:shadow-none'
            : 'border border-[#ea580c]/55 bg-[#fff7ed]/92 text-[#9a3412] shadow-[0_0_0_1px_rgba(234,88,12,0.34),0_4px_16px_rgba(255,90,31,0.22),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-[18px] backdrop-saturate-[180%] contrast-more:border-2 contrast-more:border-[#9a3412] contrast-more:bg-[#fff7ed] contrast-more:text-[#7c2d12] contrast-more:shadow-none'
          : glassClass
      }`}
    >
      <TrafficCone
        className={`h-3.5 w-3.5 shrink-0 ${
          realMontreal
            ? isDark
              ? 'text-[#fb923c]'
              : 'text-[#c2410c]'
            : isDark
              ? 'text-[#fb923c]/80'
              : 'text-[#c2410c]/75'
        }`}
        aria-hidden="true"
      />
      <span>{locale === 'fr' ? 'Vrai Montréal' : 'Real Montreal'}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-[15px] w-[24px] shrink-0 items-center rounded-full transition-colors duration-150 motion-reduce:transition-none ${
          realMontreal
            ? 'bg-[#ea580c]'
            : isDark
              ? 'bg-white/20'
              : 'bg-black/15'
        }`}
      >
        <span
          className={`h-[11px] w-[11px] rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none ${
            realMontreal ? 'translate-x-[11px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );

  const tourChecklistBody = (
    <>
      <div className={`flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide ${mutedTextCls}`}>
        <span>{locale === 'fr' ? 'Tour de Montréal' : 'Montreal Tour'}</span>
        {isPortraitPhone && (
          <button
            type="button"
            onClick={() => actions.closeOverlay()}
            aria-label={locale === 'fr' ? 'Fermer le tour' : 'Close tour'}
            style={{ touchAction: 'manipulation' }}
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full ${focusCls} ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
            }`}
          >
            ✕
          </button>
        )}
      </div>
      <div className={isPortraitPhone ? 'grid grid-cols-2 gap-1' : 'space-y-0.5'}>
        {tourMoments.map((m) => {
          const done = unlockedMoments.includes(m.id);
          return (
            <button
              key={m.id}
              type="button"
              role="menuitem"
              onClick={() => handleTourSelect(m.spotId, m.id, m.titleEn, m.titleFr)}
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex w-full cursor-pointer items-start gap-2 rounded-xl px-2.5 py-2 text-left ${focusCls} ${
                useTouchTargets ? 'min-h-[44px]' : ''
              } ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                  done
                    ? 'bg-[#15803d] text-white'
                    : isDark
                      ? 'border border-white/30'
                      : 'border border-black/25'
                }`}
              >
                {done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              <span className="min-w-0">
                <span className={`block text-xs font-medium ${done ? `${mutedTextCls} line-through` : ''}`}>
                  {locale === 'fr' ? m.titleFr : m.titleEn}
                </span>
                {!isPortraitPhone && (
                  <span className={`block text-[10px] ${mutedTextCls}`}>
                    {locale === 'fr' ? m.hintFr : m.hintEn}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );

  return (
    <header
      className="pointer-events-none w-full"
      style={{
        paddingTop: isPhoneLandscape
          ? 'max(8px, env(safe-area-inset-top))'
          : 'max(12px, env(safe-area-inset-top))',
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
      }}
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2">
        {/* Row 1: Primary Top Bar */}
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left: Minimap + Neighborhood/Street/Grade + WayfinderChip (desktop/landscape) */}
          <div className={`flex min-w-0 flex-1 items-center ${isPortraitPhone ? 'gap-2' : 'gap-2.5'}`}>
            <div
              className="pointer-events-auto shrink-0"
              style={{ width: minimapSizePx, height: minimapSizePx }}
            >
              {minimap ?? (
                <MinimapTyped
                  riderX={riderX}
                  riderZ={riderZ}
                  headingRad={headingRad}
                  roads={roads}
                  bixiDocks={bixiDocks}
                  metroEntrances={metroEntrances}
                  isDark={isDark}
                  sizePx={minimapSizePx}
                  onClick={() => actions.openOverlay('map')}
                />
              )}
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div
                className={`pointer-events-auto min-w-0 rounded-2xl ${
                  isPhoneLandscape ? 'px-2.5 py-1' : 'px-3 py-1.5'
                } ${glassClass}`}
              >
                <div className="truncate text-[12px] font-semibold tracking-[-0.01em] sm:text-[13px]">
                  {locale === 'fr' ? neighborhoodFr : neighborhoodEn}
                </div>
                <div className={`flex items-center gap-1 truncate text-[10px] sm:text-[11px] ${mutedTextCls}`}>
                  <span className="truncate">{streetName || 'Montréal'}</span>
                  {Math.abs(gradePct) >= 3 && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        isDark
                          ? 'bg-[#60a5fa]/20 text-[#93c5fd]'
                          : 'bg-[#0051a8]/15 text-[#0051a8]'
                      }`}
                    >
                      {gradePct > 0 ? `+${gradePct}%` : `${gradePct}%`}
                    </span>
                  )}
                </div>
              </div>

              {!isPortraitPhone && wayfinder && (
                <WayfinderChip
                  wayfinder={wayfinder}
                  locale={locale}
                  isDark={isDark}
                  compact={isPhoneLandscape}
                  touchTargets={useTouchTargets}
                  onOpenMap={() => actions.openOverlay('map')}
                  onClear={() => actions.setWaypoint(null)}
                />
              )}
            </div>
          </div>

          {/* Top-Right: Real Montreal Switch + Weather Mood + Tour + Camera + Map + Help (?) + Mute + EN/FR */}
          <div className={`pointer-events-auto flex shrink-0 items-center ${viewport.isCompactTopBar ? 'gap-1' : 'gap-1.5'}`}>
            {showRealMontrealInRow1 && realMontrealSwitch}
            {/* Weather Mood Menu */}
            <div className="relative z-[80]" data-popover-root>
              <button
                ref={moodTriggerRef}
                type="button"
                onClick={handleToggleMood}
                aria-expanded={moodOpen}
                aria-haspopup="menu"
                aria-controls="hud-mood-menu"
                aria-label={
                  locale === 'fr'
                    ? `Météo : ${Math.round(weather.temperatureC)}°, ${activeWeatherLabel}`
                    : `Weather: ${Math.round(weather.temperatureC)}°, ${activeWeatherLabel}`
                }
                style={{ touchAction: 'manipulation' }}
                className={`apple-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11px] font-medium ${btnHitSize} ${focusCls} ${glassClass}`}
              >
                <WeatherMoodIcon mood={mood} driftPhaseEn={driftPhaseEn} isDark={isDark} />
                <span className="tabular-nums">{Math.round(weather.temperatureC)}°</span>
                {showLabelsOnControls && (
                  <>
                    <span className="opacity-45" aria-hidden="true">
                      ·
                    </span>
                    <span>{activeWeatherLabel}</span>
                  </>
                )}
              </button>

              {moodOpen && (
                <div
                  id="hud-mood-menu"
                  role="menu"
                  aria-label={locale === 'fr' ? 'Ambiance météo' : 'Weather Mood'}
                  onKeyDown={(e) => handleMenuKeyDown(e, () => actions.closeOverlay())}
                  className={`apple-popover absolute right-0 top-12 z-[90] w-60 origin-top-right rounded-2xl border p-2 shadow-2xl backdrop-blur-2xl ${
                    isDark
                      ? 'border-white/20 bg-slate-950/92 text-white'
                      : 'border-black/10 bg-white/95 text-slate-900'
                  } ${
                    isPhoneLandscape ? 'max-h-[min(220px,calc(100dvh-160px))] overflow-y-auto thin-scroll' : 'max-h-[calc(100dvh-100px)] overflow-y-auto thin-scroll'
                  }`}
                >
                  <div className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider opacity-55">
                    {locale === 'fr' ? 'Lumière & Météo' : 'Light & Weather'}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {MOOD_OPTIONS.map((opt) => {
                      const selected = mood === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            actions.setMood(opt.id);
                          }}
                          style={{ touchAction: 'manipulation' }}
                          className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium ${
                            useTouchTargets ? 'min-h-[40px]' : ''
                          } ${focusCls} ${
                            selected
                              ? 'bg-[#0071e3] text-white'
                              : isDark
                                ? 'hover:bg-white/10'
                                : 'hover:bg-black/5'
                          }`}
                        >
                          <span className="truncate">{locale === 'fr' ? opt.fr : opt.en}</span>
                          {selected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>

                  {actions.setSeason && (
                    <>
                      <div className={`mt-2 border-t px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider opacity-55 ${isDark ? 'border-white/10' : 'border-black/10'}`}>
                        {locale === 'fr' ? 'Saison' : 'Season'}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {SEASON_OPTIONS.map((opt) => {
                          const selected = season === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              onClick={() => actions.setSeason?.(opt.id)}
                              className={`apple-btn cursor-pointer rounded-xl px-2.5 py-1.5 text-center text-[11px] font-medium ${focusCls} ${
                                selected
                                  ? 'bg-amber-500 text-slate-950 font-semibold'
                                  : isDark
                                    ? 'bg-white/6 hover:bg-white/12'
                                    : 'bg-black/5 hover:bg-black/10'
                              }`}
                            >
                              {locale === 'fr' ? opt.fr : opt.en}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {actions.applyMoment && (
                    <>
                      <div className={`mt-2 border-t px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider opacity-55 ${isDark ? 'border-white/10' : 'border-black/10'}`}>
                        {locale === 'fr' ? 'Moments montréalais' : 'Montreal Moments'}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {MONTREAL_MOMENTS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              actions.applyMoment?.(m);
                              actions.closeOverlay();
                            }}
                            className={`apple-btn cursor-pointer rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium ${focusCls} ${
                              isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                            }`}
                          >
                            {locale === 'fr' ? m.titleFr : m.titleEn}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Montreal Tour Checklist (Desktop, Tablet, Phone Landscape) */}
            {showDesktopTourInline && (
              <div className="relative" data-popover-root>
                <button
                  ref={tourTriggerRef}
                  type="button"
                  onClick={handleToggleTour}
                  aria-expanded={tourOpen}
                  aria-haspopup="menu"
                  aria-controls="hud-tour-menu"
                  aria-label={
                    locale === 'fr'
                      ? `Tour de Montréal (${unlockedMoments.length} sur ${tourMoments.length})`
                      : `Montreal Tour (${unlockedMoments.length} of ${tourMoments.length})`
                  }
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium tabular-nums ${btnHitSize} ${focusCls} ${glassClass}`}
                >
                  <Compass
                    className={`h-3.5 w-3.5 ${isDark ? 'text-[#60a5fa]' : 'text-[#0051a8]'}`}
                    aria-hidden="true"
                  />
                  <span>
                    {unlockedMoments.length}/{tourMoments.length}
                  </span>
                </button>

                {tourOpen && (
                  <div
                    id="hud-tour-menu"
                    role="menu"
                    aria-label={locale === 'fr' ? 'Tour de Montréal' : 'Montreal Tour'}
                    onKeyDown={(e) => handleMenuKeyDown(e, () => actions.closeOverlay())}
                    className={`apple-popover absolute right-0 top-12 z-40 origin-top-right rounded-2xl p-2 ${
                      isPhoneLandscape ? 'max-h-[min(196px,calc(100dvh-190px))] w-72 overflow-y-auto thin-scroll' : 'w-64'
                    } ${glassClass}`}
                  >
                    {tourChecklistBody}
                  </div>
                )}
              </div>
            )}

            {/* Postcard Camera Button (inline except portrait phone < 460px) */}
            {!collapseTopRightToMore && (
              <button
                type="button"
                onClick={actions.savePostcard}
                aria-label={
                  locale === 'fr' ? 'Enregistrer une carte postale' : 'Save Postcard'
                }
                title={locale === 'fr' ? 'Enregistrer une carte postale' : 'Save Postcard'}
                style={{ touchAction: 'manipulation' }}
                className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${squareBtnSize} ${focusCls} ${glassClass}`}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {/* Map Button */}
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                actions.openOverlay('map');
              }}
              aria-label={locale === 'fr' ? 'Ouvrir la carte' : 'Open Map'}
              title={locale === 'fr' ? 'Carte (M)' : 'Map (M)'}
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn flex cursor-pointer items-center justify-center gap-1.5 rounded-full ${
                showLabelsOnControls ? 'px-3.5 text-xs font-medium' : squareBtnSize
              } ${btnHitSize} ${focusCls} ${glassClass}`}
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              {showLabelsOnControls && <span>{locale === 'fr' ? 'Carte' : 'Map'}</span>}
            </button>

            {/* Keyboard Help (?) Button — Desktop / Keyboard mode */}
            {showHelpButton && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  actions.openOverlay('help');
                }}
                aria-label={locale === 'fr' ? 'Raccourcis clavier' : 'Keyboard shortcuts'}
                title={locale === 'fr' ? 'Raccourcis (?)' : 'Shortcuts (?)'}
                style={{ touchAction: 'manipulation' }}
                className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${squareBtnSize} ${focusCls} ${glassClass}`}
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {/* Mute & EN/FR inline except portrait phone < 460px */}
            {!collapseTopRightToMore && (
              <>
                <button
                  type="button"
                  onClick={() => actions.setMuted(!muted)}
                  aria-pressed={muted}
                  aria-label={
                    muted
                      ? locale === 'fr'
                        ? 'Activer le son'
                        : 'Unmute audio'
                      : locale === 'fr'
                        ? 'Couper le son'
                        : 'Mute audio'
                  }
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${squareBtnSize} ${focusCls} ${glassClass}`}
                >
                  {muted ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => actions.setLocale(locale === 'en' ? 'fr' : 'en')}
                  aria-label={
                    locale === 'fr' ? 'Switch interface to English' : "Passer l'interface en français"
                  }
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center justify-center rounded-full px-3 text-[11px] font-semibold ${btnHitSize} ${focusCls} ${glassClass}`}
                >
                  {locale === 'fr' ? 'EN' : 'FR'}
                </button>
              </>
            )}

            {/* Portrait Phone (< 460px): More ••• Popover holding Postcard, Mute, EN/FR */}
            {collapseTopRightToMore && (
              <div className="relative" data-popover-root>
                <button
                  ref={moreTriggerRef}
                  type="button"
                  onClick={() => {
                    if (activeOverlay !== 'none') actions.closeOverlay();
                    setMoreOpen((v) => !v);
                  }}
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  aria-controls="hud-more-menu"
                  aria-label={locale === 'fr' ? 'Plus d’options' : 'More options'}
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center justify-center rounded-full ${squareBtnSize} ${focusCls} ${glassClass}`}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>

                {moreOpen && (
                  <div
                    id="hud-more-menu"
                    role="menu"
                    aria-label={locale === 'fr' ? 'Options rapides' : 'Quick options'}
                    onKeyDown={(e) =>
                      handleMenuKeyDown(e, () => {
                        setMoreOpen(false);
                        moreTriggerRef.current?.focus();
                      })
                    }
                    className={`apple-popover absolute right-0 top-12 z-40 w-48 origin-top-right rounded-2xl p-1.5 ${glassClass}`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        actions.savePostcard();
                      }}
                      style={{ touchAction: 'manipulation' }}
                      className={`apple-btn flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium ${focusCls} ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                      }`}
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      <span>{locale === 'fr' ? 'Carte postale' : 'Save Postcard'}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        actions.setMuted(!muted);
                        setMoreOpen(false);
                      }}
                      style={{ touchAction: 'manipulation' }}
                      className={`apple-btn flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium ${focusCls} ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                      }`}
                    >
                      {muted ? (
                        <VolumeX className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {muted
                          ? locale === 'fr'
                            ? 'Activer le son'
                            : 'Unmute audio'
                          : locale === 'fr'
                            ? 'Couper le son'
                            : 'Mute audio'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        actions.setLocale(locale === 'en' ? 'fr' : 'en');
                        setMoreOpen(false);
                      }}
                      style={{ touchAction: 'manipulation' }}
                      className={`apple-btn flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-xl px-3 text-left text-xs font-medium ${focusCls} ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                      }`}
                    >
                      <span>{locale === 'fr' ? 'Langue' : 'Language'}</span>
                      <span
                        className={`font-semibold ${
                          isDark ? 'text-[#93c5fd]' : 'text-[#0051a8]'
                        }`}
                      >
                        {locale === 'fr' ? 'EN' : 'FR'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 2 (Phone Portrait / Compact Portrait ONLY): Horizontal scrollable Places + Tour Strip */}
        {showTopPlacesStrip && (
          <div className="flex items-center gap-1.5" data-popover-root>
            <div
              className="thin-scroll pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1 pr-4"
              style={{
                touchAction: 'pan-x',
                WebkitOverflowScrolling: 'touch',
                maskImage: 'linear-gradient(to right, #000 calc(100% - 18px), transparent)',
                WebkitMaskImage: 'linear-gradient(to right, #000 calc(100% - 18px), transparent)',
              }}
            >
              {MONTREAL_SPOTS.map((spot) => {
                const active = activeSpotId === spot.id;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => actions.jumpSpot(spot)}
                    style={{ touchAction: 'pan-x' }}
                    className={`apple-btn min-h-[44px] shrink-0 cursor-pointer rounded-full px-3.5 text-xs font-medium ${focusCls} ${
                      active ? 'bg-[#1d1d1f] text-white' : glassClass
                    }`}
                  >
                    {locale === 'fr' ? spot.shortFr : spot.shortEn}
                  </button>
                );
              })}
            </div>

            {showRealMontrealInRow2 && realMontrealSwitch}

            <button
              ref={tourTriggerRef}
              type="button"
              onClick={handleToggleTour}
              aria-expanded={tourOpen}
              aria-haspopup="menu"
              aria-controls="hud-mobile-tour-menu"
              aria-label={
                locale === 'fr'
                  ? `Tour de Montréal (${unlockedMoments.length} sur ${tourMoments.length})`
                  : `Montreal Tour (${unlockedMoments.length} of ${tourMoments.length})`
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn pointer-events-auto flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full px-3 text-xs font-medium tabular-nums ${focusCls} ${glassClass}`}
            >
              <Compass
                className={`h-3.5 w-3.5 ${isDark ? 'text-[#60a5fa]' : 'text-[#0051a8]'}`}
                aria-hidden="true"
              />
              <span>
                {unlockedMoments.length}/{tourMoments.length}
              </span>
            </button>
          </div>
        )}

        {/* Portrait Mobile Tour Checklist Sheet (in flow, zero overlap) */}
        {isPortraitPhone && tourOpen && (
          <div
            id="hud-mobile-tour-menu"
            role="menu"
            data-popover-root
            aria-label={locale === 'fr' ? 'Tour de Montréal' : 'Montreal Tour'}
            onKeyDown={(e) => handleMenuKeyDown(e, () => actions.closeOverlay())}
            className={`apple-popover pointer-events-auto w-full rounded-2xl p-2 ${glassClass}`}
          >
            {tourChecklistBody}
          </div>
        )}

        {/* Portrait Mobile WayfinderChip (in flow below Places/Tour strip, zero overlap) */}
        {isPortraitPhone && wayfinder && (
          <div className="flex justify-center">
            <WayfinderChip
              wayfinder={wayfinder}
              locale={locale}
              isDark={isDark}
              compact
              touchTargets={useTouchTargets}
              onOpenMap={() => actions.openOverlay('map')}
              onClear={() => actions.setWaypoint(null)}
            />
          </div>
        )}
      </div>
    </header>
  );
});
