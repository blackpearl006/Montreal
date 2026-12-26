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
} from '../../world/types';
import { MONTREAL_SPOTS, MONTREAL_TOUR_MOMENTS } from '../../world/types';
import type { RoadSegmentIndex } from '../../world/chunkBuilder';
import type { MontrealWeather } from '../../types/montreal';
import { Minimap } from '../Minimap';
import { WayfinderChip } from './WayfinderChip';
import {
  MOOD_OPTIONS,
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
  weather: MontrealWeather;
  muted: boolean;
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
    | 'setMuted'
    | 'setLocale'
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

  if (mood === 'snow' || (mood === 'drift' && driftPhaseEn === 'Sudden Snow')) {
    return <CloudSnow className={`h-3.5 w-3.5 ${skyBlue}`} aria-hidden="true" />;
  }
  if (mood === 'rain' || (mood === 'drift' && driftPhaseEn === 'Quick Shower')) {
    return <CloudRain className={`h-3.5 w-3.5 ${skyBlue}`} aria-hidden="true" />;
  }
  if (mood === 'golden' || (mood === 'drift' && driftPhaseEn === 'Golden Hour')) {
    return <Sunset className={`h-3.5 w-3.5 ${warmAmber}`} aria-hidden="true" />;
  }
  if (mood === 'night') {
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
  weather,
  muted,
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

  const handleTourSelect = (spotId: string, momentId: TourMomentId, titleEn: string, titleFr: string) => {
    if (momentId === 'snow') actions.setMood('snow');
    const spot: NeighborhoodSpot | undefined = MONTREAL_SPOTS.find((s) => s.id === spotId);
    if (spot) {
      actions.setWaypoint({
        id: `tour-${momentId}`,
        label: locale === 'fr' ? titleFr : titleEn,
        labelEn: titleEn,
        labelFr: titleFr,
        kind: 'landmark',
        x: spot.x,
        z: spot.z,
        tourMomentId: momentId,
        spotId: spot.id,
      });
      actions.jumpSpot(spot);
    }
    actions.closeOverlay();
  };

  const showLabelsOnControls =
    screenClass === 'laptop' || screenClass === 'ultrawide' || isPhoneLandscape;
  const showDesktopTourInline = !isPortraitPhone;
  const showHelpButton = !showTouchControls;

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
        {MONTREAL_TOUR_MOMENTS.map((m) => {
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

          {/* Top-Right: Weather Mood + Tour + Camera + Map + Help (?) + Mute + EN/FR */}
          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {/* Weather Mood Menu */}
            <div className="relative" data-popover-root>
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
                  className={`apple-popover absolute right-0 top-12 z-40 w-44 origin-top-right rounded-2xl p-1.5 ${
                    isPhoneLandscape ? 'max-h-[240px] overflow-y-auto thin-scroll' : ''
                  } ${glassClass}`}
                >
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
                          actions.closeOverlay();
                        }}
                        style={{ touchAction: 'manipulation' }}
                        className={`apple-btn flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium ${
                          useTouchTargets ? 'min-h-[44px]' : ''
                        } ${focusCls} ${
                          selected
                            ? 'bg-[#0071e3] text-white'
                            : isDark
                              ? 'hover:bg-white/10'
                              : 'hover:bg-black/5'
                        }`}
                      >
                        <span>{locale === 'fr' ? opt.fr : opt.en}</span>
                        {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                    );
                  })}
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
                      ? `Tour de Montréal (${unlockedMoments.length} sur ${MONTREAL_TOUR_MOMENTS.length})`
                      : `Montreal Tour (${unlockedMoments.length} of ${MONTREAL_TOUR_MOMENTS.length})`
                  }
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium tabular-nums ${btnHitSize} ${focusCls} ${glassClass}`}
                >
                  <Compass
                    className={`h-3.5 w-3.5 ${isDark ? 'text-[#60a5fa]' : 'text-[#0051a8]'}`}
                    aria-hidden="true"
                  />
                  <span>
                    {unlockedMoments.length}/{MONTREAL_TOUR_MOMENTS.length}
                  </span>
                </button>

                {tourOpen && (
                  <div
                    id="hud-tour-menu"
                    role="menu"
                    aria-label={locale === 'fr' ? 'Tour de Montréal' : 'Montreal Tour'}
                    onKeyDown={(e) => handleMenuKeyDown(e, () => actions.closeOverlay())}
                    className={`apple-popover absolute right-0 top-12 z-40 origin-top-right rounded-2xl p-2 ${
                      isPhoneLandscape ? 'max-h-[240px] w-72 overflow-y-auto thin-scroll' : 'w-64'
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
              {MONTREAL_SPOTS.slice(0, 5).map((spot) => {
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

            <button
              ref={tourTriggerRef}
              type="button"
              onClick={handleToggleTour}
              aria-expanded={tourOpen}
              aria-haspopup="menu"
              aria-controls="hud-mobile-tour-menu"
              aria-label={
                locale === 'fr'
                  ? `Tour de Montréal (${unlockedMoments.length} sur ${MONTREAL_TOUR_MOMENTS.length})`
                  : `Montreal Tour (${unlockedMoments.length} of ${MONTREAL_TOUR_MOMENTS.length})`
              }
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn pointer-events-auto flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full px-3 text-xs font-medium tabular-nums ${focusCls} ${glassClass}`}
            >
              <Compass
                className={`h-3.5 w-3.5 ${isDark ? 'text-[#60a5fa]' : 'text-[#0051a8]'}`}
                aria-hidden="true"
              />
              <span>
                {unlockedMoments.length}/{MONTREAL_TOUR_MOMENTS.length}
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
