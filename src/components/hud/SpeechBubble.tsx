import { memo, useEffect, useRef, useState } from 'react';
import { ArrowUp, Sparkles, TrafficCone } from 'lucide-react';
import type { FrenchBubble } from '../../world/montrealSoul';
import type { CameraMode, Locale, TourMomentId } from '../../world/types';
import { getTourMoments } from '../../world/types';
import { getViewModeLabel, glassSurfaceClass } from './types';

export interface SpeechBubbleProps {
  bubble: FrenchBubble | null;
  locale: Locale;
  isDark: boolean;
  compact?: boolean;
  hidden?: boolean;
  realMontreal?: boolean;
  unlockedMoments?: TourMomentId[];
  postcardToast?: string | null;
  isEbike?: boolean;
  isCruising?: boolean;
  viewMode?: CameraMode;
  nearbyBixiName?: string | null;
  nearbyBixiCount?: number;
  nearbyMetroName?: string | null;
}

const BUBBLE_MIN_COOLDOWN_MS = 2500;
const BUBBLE_AUTO_DISMISS_MS = 4200;
const PROXIMITY_DWELL_MS = 400;
const PROXIMITY_COOLDOWN_MS = 8000;

export const SpeechBubble = memo(function SpeechBubble({
  bubble,
  locale,
  isDark,
  compact = false,
  hidden = false,
  realMontreal,
  unlockedMoments,
  postcardToast,
  isEbike,
  isCruising,
  viewMode,
  nearbyBixiName,
  nearbyBixiCount,
  nearbyMetroName,
}: SpeechBubbleProps) {
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [visibleBubble, setVisibleBubble] = useState<FrenchBubble | null>(bubble);

  const lastBubbleIdRef = useRef<string | null>(null);
  const lastBubbleAtRef = useRef<number>(0);
  const prevUnlockedRef = useRef<Set<TourMomentId>>(new Set(unlockedMoments ?? []));
  const prevPostcardRef = useRef<string | null>(postcardToast ?? null);
  const prevEbikeRef = useRef<boolean | undefined>(isEbike);
  const prevCruiseRef = useRef<boolean | undefined>(isCruising);
  const prevRealMontrealRef = useRef<boolean | undefined>(realMontreal);
  const prevViewModeRef = useRef<CameraMode | undefined>(viewMode);
  const lastProximityAtRef = useRef<number>(0);
  const lastProximityKeyRef = useRef<string | null>(null);

  // Auto-dismiss visual caption cleanly so banter / pothole-clear toasts never linger
  useEffect(() => {
    if (!bubble) {
      setVisibleBubble(null);
      return;
    }
    setVisibleBubble(bubble);
    const timer = window.setTimeout(() => {
      setVisibleBubble((curr) => (curr?.id === bubble.id ? null : curr));
    }, BUBBLE_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [bubble]);

  // Tier 1: Immediate discrete milestones (never per-frame speed/timer ticks)
  useEffect(() => {
    if (postcardToast && postcardToast !== prevPostcardRef.current) {
      setLiveAnnouncement(postcardToast);
    }
    prevPostcardRef.current = postcardToast ?? null;
  }, [postcardToast]);

  useEffect(() => {
    if (!unlockedMoments) return;
    const prev = prevUnlockedRef.current;
    const newlyUnlocked = unlockedMoments.filter((id) => !prev.has(id));
    if (newlyUnlocked.length > 0) {
      const tourMoments = getTourMoments(realMontreal ?? false);
      const def = tourMoments.find((m) => m.id === newlyUnlocked[0]);
      if (def) {
        const title = locale === 'fr' ? def.titleFr : def.titleEn;
        setLiveAnnouncement(
          locale === 'fr'
            ? `Défi débloqué : ${title}, ${unlockedMoments.length} sur ${tourMoments.length}`
            : `Tour unlocked: ${title}, ${unlockedMoments.length} of ${tourMoments.length}`,
        );
      }
    }
    prevUnlockedRef.current = new Set(unlockedMoments);
  }, [unlockedMoments, locale, realMontreal]);

  useEffect(() => {
    if (
      realMontreal !== undefined &&
      prevRealMontrealRef.current !== undefined &&
      realMontreal !== prevRealMontrealRef.current
    ) {
      setLiveAnnouncement(
        realMontreal
          ? locale === 'fr'
            ? 'Mode Vrai Montréal activé — cônes orange, nids-de-poule et répliques québécoises'
            : 'Real Montreal mode enabled — orange cones, potholes, and Québécois banter'
          : locale === 'fr'
            ? 'Mode Montréal paisible activé'
            : 'Gentle Montreal mode enabled',
      );
    }
    prevRealMontrealRef.current = realMontreal;
  }, [realMontreal, locale]);

  useEffect(() => {
    if (isEbike !== undefined && prevEbikeRef.current !== undefined && isEbike !== prevEbikeRef.current) {
      setLiveAnnouncement(
        isEbike
          ? locale === 'fr'
            ? 'BIXI électrique activé'
            : 'E-Bike mode enabled'
          : locale === 'fr'
            ? 'BIXI classique activé'
            : 'Classic bike mode enabled',
      );
    }
    prevEbikeRef.current = isEbike;
  }, [isEbike, locale]);

  useEffect(() => {
    if (
      isCruising !== undefined &&
      prevCruiseRef.current !== undefined &&
      isCruising !== prevCruiseRef.current
    ) {
      setLiveAnnouncement(
        isCruising
          ? locale === 'fr'
            ? 'Croisière activée'
            : 'Cruise enabled'
          : locale === 'fr'
            ? 'Croisière désactivée'
            : 'Cruise disabled',
      );
    }
    prevCruiseRef.current = isCruising;
  }, [isCruising, locale]);

  useEffect(() => {
    if (
      viewMode !== undefined &&
      prevViewModeRef.current !== undefined &&
      viewMode !== prevViewModeRef.current
    ) {
      setLiveAnnouncement(
        locale === 'fr'
          ? `Vue : ${getViewModeLabel(viewMode, locale)}`
          : `Camera view: ${getViewModeLabel(viewMode, locale)}`,
      );
    }
    prevViewModeRef.current = viewMode;
  }, [viewMode, locale]);

  // Tier 2: Québécois street bubbles (deduped by ID + >= 2.5s cooldown)
  useEffect(() => {
    if (!bubble) return;
    if (bubble.id === lastBubbleIdRef.current) return;
    if (bubble.id.startsWith('real-mtl-')) {
      lastBubbleIdRef.current = bubble.id;
      return;
    }
    const now = Date.now();
    if (now - lastBubbleAtRef.current < BUBBLE_MIN_COOLDOWN_MS) return;

    lastBubbleIdRef.current = bubble.id;
    lastBubbleAtRef.current = now;
    setLiveAnnouncement(locale === 'en' ? `${bubble.fr} (${bubble.en})` : bubble.fr);
  }, [bubble, locale]);

  // Tier 3: Ambient transit proximity (400ms dwell + 8s cooldown, entry-edge only)
  useEffect(() => {
    const key = nearbyBixiName
      ? `bixi:${nearbyBixiName}`
      : nearbyMetroName
        ? `metro:${nearbyMetroName}`
        : null;
    if (!key) {
      lastProximityKeyRef.current = null;
      return;
    }
    if (key === lastProximityKeyRef.current) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      if (now - lastProximityAtRef.current < PROXIMITY_COOLDOWN_MS) return;
      lastProximityKeyRef.current = key;
      lastProximityAtRef.current = now;
      if (nearbyBixiName) {
        const count = nearbyBixiCount ?? 0;
        setLiveAnnouncement(
          locale === 'fr'
            ? `Station BIXI ${nearbyBixiName}, ${count} vélos`
            : `BIXI ${nearbyBixiName}, ${count} bikes`,
        );
      } else if (nearbyMetroName) {
        setLiveAnnouncement(
          locale === 'fr' ? `Métro ${nearbyMetroName}` : `Metro ${nearbyMetroName}`,
        );
      }
    }, PROXIMITY_DWELL_MS);
    return () => window.clearTimeout(timer);
  }, [nearbyBixiName, nearbyBixiCount, nearbyMetroName, locale]);

  const glassClass = glassSurfaceClass(isDark);
  const shownBubble = hidden ? null : visibleBubble;
  const showEnglishGloss =
    shownBubble &&
    locale === 'en' &&
    Boolean(shownBubble.en) &&
    shownBubble.en.trim() !== shownBubble.fr.trim();

  return (
    <>
      {/* Single persistent non-spamming screen-reader milestone & bubble announcer */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Sleek Apple-frosted banter / pothole-hop / bell greeting caption above dock/controls */}
      {shownBubble && (
        <div
          key={shownBubble.id}
          className="pointer-events-none flex w-full justify-center"
          style={{
            paddingLeft: 'max(12px, env(safe-area-inset-left))',
            paddingRight: 'max(12px, env(safe-area-inset-right))',
          }}
        >
          <div
            data-state="open"
            className={`apple-bubble rounded-full text-center shadow-lg ${glassClass} ${
              compact ? 'max-w-[min(86vw,22rem)] px-3 py-1' : 'max-w-[min(92vw,28rem)] px-3.5 py-1.5'
            } ${
              shownBubble.speaker === 'cone'
                ? isDark
                  ? 'ring-1 ring-[#fb923c]/45'
                  : 'ring-1 ring-[#ea580c]/35'
                : shownBubble.speaker === 'hill'
                  ? isDark
                    ? 'ring-1 ring-[#60a5fa]/45'
                    : 'ring-1 ring-[#0071e3]/35'
                  : ''
            }`}
          >
            <div
              className={`font-medium leading-snug tracking-[-0.01em] ${
                compact ? 'text-[11px]' : 'text-xs'
              }`}
            >
              {shownBubble.speaker === 'cone' ? (
                <TrafficCone
                  className={`mr-1.5 -mt-0.5 inline-block h-3.5 w-3.5 ${
                    isDark ? 'text-[#fb923c]' : 'text-[#ea580c]'
                  }`}
                  aria-hidden="true"
                />
              ) : shownBubble.speaker === 'hill' ? (
                <ArrowUp
                  className={`mr-1.5 -mt-0.5 inline-block h-3.5 w-3.5 ${
                    isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]'
                  }`}
                  aria-hidden="true"
                />
              ) : shownBubble.speaker === 'culture' ? (
                <Sparkles
                  className={`mr-1.5 -mt-0.5 inline-block h-3.5 w-3.5 ${
                    isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]'
                  }`}
                  aria-hidden="true"
                />
              ) : shownBubble.speaker === 'squirrel' ? (
                <span className="mr-1.5" aria-hidden="true">🐿️</span>
              ) : (
                <span className="mr-1.5" aria-hidden="true">👋</span>
              )}
              <span>{shownBubble.fr}</span>
              {showEnglishGloss && (
                <span
                  className={`ml-1.5 font-normal ${compact ? 'text-[10px]' : 'text-[11px]'} ${
                    isDark ? 'text-slate-300' : 'text-[#48484a]'
                  }`}
                >
                  · {shownBubble.en}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
