import { memo, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  CloudSnow,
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
  ActiveRouteInfo,
  LiveBixiDock,
  Locale,
  MetroEntrance,
  WayfinderState,
  WorldMood,
  WorldSeason,
} from '../../world/types';
import { MONTREAL_SPOTS } from '../../world/types';
import type { RoadSegmentIndex } from '../../world/chunkBuilder';
import type { MontrealWeather } from '../../types/montreal';
import { Minimap } from '../Minimap';
import { WayfinderChip } from './WayfinderChip';
import { useHorizontalScrollHints } from './useHorizontalScrollHints';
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
  activeOverlay: HudOverlay;
  wayfinder?: WayfinderState | null;
  activeRoute?: ActiveRouteInfo | null;
  onCancelRoute?: () => void;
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
  const accent = isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]';

  if (mood === 'snow' || (mood === 'drift' && driftPhaseEn === 'Light Flurries')) {
    return <CloudSnow className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
  }
  if (mood === 'rain' || (mood === 'drift' && driftPhaseEn === 'Passing Shower')) {
    return <CloudRain className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
  }
  if (mood === 'golden' || (mood === 'drift' && driftPhaseEn === 'Golden Hour')) {
    return <Sunset className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
  }
  if (mood === 'night' || mood === 'blue-hour') {
    return <Moon className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
  }
  if (mood === 'drift') {
    return <Sparkles className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
  }
  return <Sun className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />;
}

function handleMenuKeyDown(e: KeyboardEvent<HTMLDivElement>, onEscape: () => void) {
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

/**
 * Uncluttered Apple-frosted TopBar.
 * Top-right contains ONLY: Real Montréal · Weather · Map · ••• (at all viewports).
 * Postcard, Mute, EN/FR Language, and Help live inside •••.
 * Navigation chip (active route OR pinned waypoint) sits cleanly inside <header> flow.
 */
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
  activeOverlay,
  wayfinder,
  activeRoute,
  onCancelRoute,
  riderX,
  riderZ,
  headingRad,
  roads,
  bixiDocks,
  metroEntrances,
  minimap,
  actions,
}: TopBarProps) {
  const { screenClass, useTouchTargets, showTopPlacesStrip } = viewport;
  const isPhoneLandscape = screenClass === 'phone-landscape';
  const isPortraitPhone = screenClass === 'compact-portrait' || screenClass === 'phone-portrait';
  const showPlacesInTopBar = showTopPlacesStrip || isPhoneLandscape;
  const minimapSizePx = viewport.minimapSizePx ?? getMinimapSizePx(screenClass);
  const glassClass = glassSurfaceClass(isDark);

  const [moreOpen, setMoreOpen] = useState(false);
  const moodTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreRootRef = useRef<HTMLDivElement | null>(null);
  const prevOverlayRef = useRef<HudOverlay>(activeOverlay);
  const mobilePlacesScroll = useHorizontalScrollHints(
    showPlacesInTopBar ? activeSpotId : null,
    14,
  );

  const moodOpen = activeOverlay === 'mood';

  // Close local `More` popover whenever a shared overlay opens; restore focus when mood closes
  useEffect(() => {
    if (activeOverlay !== 'none') setMoreOpen(false);
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = activeOverlay;
    if (prev === 'mood' && activeOverlay === 'none') {
      moodTriggerRef.current?.focus();
    }
  }, [activeOverlay]);

  // Outside-click handler scoped ONLY to local `moreOpen` (shared overlays handled in App.tsx)
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && moreRootRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, { capture: true });
    return () => window.removeEventListener('pointerdown', onPointerDown, { capture: true });
  }, [moreOpen]);

  // Dismiss local `moreOpen` on Escape
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        moreTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const activeWeatherLabel = useMemo(() => {
    if (mood === 'drift') return locale === 'fr' ? driftPhaseFr : driftPhaseEn;
    const found = MOOD_OPTIONS.find((m) => m.id === mood);
    return (locale === 'fr' ? found?.fr : found?.en) ?? '';
  }, [mood, locale, driftPhaseEn, driftPhaseFr]);

  const btnHitSize = useTouchTargets ? 'min-h-[44px] min-w-[44px]' : 'h-9 min-w-[36px]';
  const squareBtnSize = useTouchTargets ? 'h-11 w-11' : 'h-9 w-9';
  const mutedTextCls = isDark ? 'text-slate-300' : 'text-[#52525b]';
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]';

  const handleToggleMood = () => {
    setMoreOpen(false);
    if (moodOpen) actions.closeOverlay();
    else actions.openOverlay('mood');
  };

  const showLabelsOnControls = screenClass === 'laptop' || screenClass === 'ultrawide';
  const showRealMontrealInRow2 = showTopPlacesStrip;
  const showRealMontrealInRow1 = !showTopPlacesStrip;
  const hasNavChip = Boolean(activeRoute || wayfinder);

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
      } ${useTouchTargets ? 'min-h-[44px]' : 'h-9'} ${focusCls} ${glassClass} ${
        realMontreal ? (isDark ? 'border-[#60a5fa]/50' : 'border-[#0071e3]/45') : ''
      }`}
    >
      <TrafficCone
        className={`h-3.5 w-3.5 shrink-0 ${
          realMontreal
            ? isDark
              ? 'text-[#60a5fa]'
              : 'text-[#0071e3]'
            : mutedTextCls
        }`}
        aria-hidden="true"
      />
      <span>{locale === 'fr' ? 'Vrai Montréal' : 'Real Montreal'}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-[16px] w-[26px] shrink-0 items-center rounded-full transition-colors duration-150 motion-reduce:transition-none ${
          realMontreal
            ? 'bg-[#0071e3]'
            : isDark
              ? 'bg-white/22'
              : 'bg-black/15'
        }`}
      >
        <span
          className={`h-[12px] w-[12px] rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none ${
            realMontreal ? 'translate-x-[12px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );

  const placesStripNav = (
    <nav
      aria-label={locale === 'fr' ? 'Quartiers de Montréal' : 'Montreal neighborhoods'}
      className={`pointer-events-auto relative flex min-h-[44px] min-w-0 flex-1 items-center rounded-full px-0.5 ${glassClass}`}
    >
      {mobilePlacesScroll.canScrollLeft && (
        <button
          type="button"
          onClick={() => mobilePlacesScroll.nudge(-1)}
          aria-label={
            locale === 'fr'
              ? 'Défiler les quartiers vers la gauche'
              : 'Scroll neighborhoods left'
          }
          style={{ touchAction: 'manipulation' }}
          className={`apple-btn relative z-10 -ml-1.5 -mr-2.5 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full ${mutedTextCls} ${focusCls}`}
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              isDark ? 'hover:bg-white/12' : 'hover:bg-black/8'
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>
      )}

      <div
        ref={mobilePlacesScroll.scrollerRef}
        className="thin-scroll flex min-w-0 flex-1 items-center overflow-x-auto"
        style={{
          touchAction: 'pan-x',
          WebkitOverflowScrolling: 'touch',
          scrollSnapType: 'x proximity',
          maskImage: mobilePlacesScroll.maskImage,
          WebkitMaskImage: mobilePlacesScroll.maskImage,
        }}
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
              style={{ touchAction: 'pan-x', scrollSnapAlign: 'center' }}
              className={`apple-btn inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-0.5 text-[11px] font-medium ${focusCls}`}
            >
              <span
                className={`inline-flex items-center justify-center rounded-full px-2.5 ${
                  isPhoneLandscape ? 'h-7' : 'h-8'
                } ${
                  active
                    ? 'bg-[#0071e3] text-white'
                    : isDark
                      ? 'hover:bg-white/10'
                      : 'hover:bg-black/6'
                }`}
              >
                {locale === 'fr' ? spot.shortFr : spot.shortEn}
              </span>
            </button>
          );
        })}
      </div>

      {mobilePlacesScroll.canScrollRight && (
        <button
          type="button"
          onClick={() => mobilePlacesScroll.nudge(1)}
          aria-label={
            locale === 'fr'
              ? 'Défiler les quartiers vers la droite'
              : 'Scroll neighborhoods right'
          }
          style={{ touchAction: 'manipulation' }}
          className={`apple-btn relative z-10 -ml-2.5 -mr-1.5 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full ${mutedTextCls} ${focusCls}`}
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              isDark ? 'hover:bg-white/12' : 'hover:bg-black/8'
            }`}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>
      )}
    </nav>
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
      <div className={`mx-auto flex w-full max-w-[1600px] flex-col ${isPhoneLandscape ? 'gap-1.5' : 'gap-2'}`}>
        {/* Row 1: Primary Top Bar */}
        <div className="flex items-center justify-between gap-2">
          {/* Top-Left: Minimap + Neighborhood/Street/Grade + Unified Navigation Chip */}
          <div
            className={`flex min-w-0 items-center ${
              isPhoneLandscape
                ? 'shrink-0 gap-2'
                : isPortraitPhone
                  ? 'flex-1 gap-2'
                  : 'flex-1 gap-2.5'
            }`}
          >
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
                  isPhoneLandscape ? 'max-w-[136px] px-2.5 py-1' : 'px-3 py-1.5'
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
                          ? 'bg-[#0071e3]/25 text-[#60a5fa]'
                          : 'bg-[#0071e3]/12 text-[#0071e3]'
                      }`}
                    >
                      {gradePct > 0 ? `+${gradePct}%` : `${gradePct}%`}
                    </span>
                  )}
                </div>
              </div>

              {!isPortraitPhone && !isPhoneLandscape && hasNavChip && (
                <WayfinderChip
                  wayfinder={wayfinder}
                  activeRoute={activeRoute}
                  locale={locale}
                  isDark={isDark}
                  compact={false}
                  touchTargets={useTouchTargets}
                  onOpenMap={() => actions.openOverlay('map')}
                  onClear={() => actions.setWaypoint(null)}
                  onCancelRoute={onCancelRoute}
                />
              )}
            </div>
          </div>

          {/* Center (Phone Landscape ONLY): Compact 1-tap Places strip right in Row 1 with zero extra height */}
          {isPhoneLandscape && (
            <div className="flex min-w-0 flex-1 items-center">{placesStripNav}</div>
          )}

          {/* Top-Right: ONLY Real Montréal · Weather · Map · ••• */}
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
                  className={`apple-popover absolute right-0 top-12 z-[90] w-60 origin-top-right rounded-2xl p-2 shadow-2xl ${glassClass} ${
                    isPhoneLandscape
                      ? 'max-h-[min(240px,calc(100dvh-96px))] overflow-y-auto thin-scroll'
                      : 'max-h-[calc(100dvh-100px)] overflow-y-auto thin-scroll'
                  }`}
                >
                  <div className={`px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider ${mutedTextCls}`}>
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
                          className={`apple-btn flex min-h-[44px] min-w-[44px] w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium ${focusCls} ${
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
                      <div
                        className={`mt-2 border-t px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider ${mutedTextCls} ${
                          isDark ? 'border-white/12' : 'border-black/10'
                        }`}
                      >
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
                              style={{ touchAction: 'manipulation' }}
                              className={`apple-btn flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl px-2.5 py-1.5 text-center text-[11px] font-medium ${focusCls} ${
                                selected
                                  ? 'bg-[#0071e3] text-white'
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
                </div>
              )}
            </div>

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

            {/* Overflow ••• Menu at ALL viewport sizes: Postcard, Mute, EN/FR, Help */}
            <div ref={moreRootRef} className="relative z-[80]">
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
                title={locale === 'fr' ? 'Plus d’options' : 'More options'}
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
                  className={`apple-popover absolute right-0 top-12 z-[90] w-52 origin-top-right rounded-2xl p-1.5 shadow-2xl ${glassClass}`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      actions.savePostcard();
                    }}
                    style={{ touchAction: 'manipulation' }}
                    className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-3 text-left text-xs font-medium ${
                      useTouchTargets ? 'min-h-[44px]' : 'h-9'
                    } ${focusCls} ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Camera className="h-4 w-4 opacity-80" aria-hidden="true" />
                      <span>{locale === 'fr' ? 'Carte postale' : 'Save Postcard'}</span>
                    </span>
                    <kbd className={`hidden rounded px-1 font-mono text-[10px] sm:inline-block ${isDark ? 'bg-white/10 text-slate-300' : 'bg-black/6 text-[#52525b]'}`}>
                      P
                    </kbd>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      actions.setMuted(!muted);
                      setMoreOpen(false);
                    }}
                    style={{ touchAction: 'manipulation' }}
                    className={`apple-btn flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium ${
                      useTouchTargets ? 'min-h-[44px]' : 'h-9'
                    } ${focusCls} ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4 opacity-80" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-4 w-4 opacity-80" aria-hidden="true" />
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
                    className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-3 text-left text-xs font-medium ${
                      useTouchTargets ? 'min-h-[44px]' : 'h-9'
                    } ${focusCls} ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
                  >
                    <span>{locale === 'fr' ? 'Langue' : 'Language'}</span>
                    <span
                      className={`font-semibold ${
                        isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]'
                      }`}
                    >
                      {locale === 'fr' ? 'EN' : 'FR'}
                    </span>
                  </button>

                  <div className={`my-1 h-px ${isDark ? 'bg-white/12' : 'bg-black/8'}`} />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      actions.openOverlay('help');
                    }}
                    style={{ touchAction: 'manipulation' }}
                    className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-3 text-left text-xs font-medium ${
                      useTouchTargets ? 'min-h-[44px]' : 'h-9'
                    } ${focusCls} ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <HelpCircle className="h-4 w-4 opacity-80" aria-hidden="true" />
                      <span>{locale === 'fr' ? 'Aide & Crédits' : 'Help & Credits'}</span>
                    </span>
                    <kbd className={`hidden rounded px-1 font-mono text-[10px] sm:inline-block ${isDark ? 'bg-white/10 text-slate-300' : 'bg-black/6 text-[#52525b]'}`}>
                      ?
                    </kbd>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2 (Phone Portrait / Compact Portrait ONLY): Unified frosted Places capsule + Real Montréal switch */}
        {showTopPlacesStrip && (
          <div className="flex items-center gap-2">
            {placesStripNav}
            {showRealMontrealInRow2 && realMontrealSwitch}
          </div>
        )}

        {/* Mobile Unified Navigation Chip (in header flow, zero overlap on portrait & landscape) */}
        {(isPortraitPhone || isPhoneLandscape) && hasNavChip && (
          <div className="flex justify-center">
            <WayfinderChip
              wayfinder={wayfinder}
              activeRoute={activeRoute}
              locale={locale}
              isDark={isDark}
              compact
              touchTargets={useTouchTargets}
              onOpenMap={() => actions.openOverlay('map')}
              onClear={() => actions.setWaypoint(null)}
              onCancelRoute={onCancelRoute}
            />
          </div>
        )}
      </div>
    </header>
  );
});
