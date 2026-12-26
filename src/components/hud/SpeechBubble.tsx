import { memo, useEffect, useRef, useState } from 'react';
import type { FrenchBubble } from '../../world/montrealSoul';
import type { CameraMode, Locale, TourMomentId } from '../../world/types';
import { MONTREAL_TOUR_MOMENTS } from '../../world/types';
import { getViewModeLabel, glassSurfaceClass } from './types';

export interface SpeechBubbleProps {
  bubble: FrenchBubble | null;
  locale: Locale;
  isDark: boolean;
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
const PROXIMITY_DWELL_MS = 400;
const PROXIMITY_COOLDOWN_MS = 8000;

export const SpeechBubble = memo(function SpeechBubble({
  bubble,
  locale,
  isDark,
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

  const lastBubbleIdRef = useRef<string | null>(null);
  const lastBubbleAtRef = useRef<number>(0);
  const prevUnlockedRef = useRef<Set<TourMomentId>>(new Set(unlockedMoments ?? []));
  const prevPostcardRef = useRef<string | null>(postcardToast ?? null);
  const prevEbikeRef = useRef<boolean | undefined>(isEbike);
  const prevCruiseRef = useRef<boolean | undefined>(isCruising);
  const prevViewModeRef = useRef<CameraMode | undefined>(viewMode);
  const lastProximityAtRef = useRef<number>(0);
  const lastProximityKeyRef = useRef<string | null>(null);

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
      const def = MONTREAL_TOUR_MOMENTS.find((m) => m.id === newlyUnlocked[0]);
      if (def) {
        const title = locale === 'fr' ? def.titleFr : def.titleEn;
        setLiveAnnouncement(
          locale === 'fr'
            ? `Défi débloqué : ${title}, ${unlockedMoments.length} sur ${MONTREAL_TOUR_MOMENTS.length}`
            : `Tour unlocked: ${title}, ${unlockedMoments.length} of ${MONTREAL_TOUR_MOMENTS.length}`,
        );
      }
    }
    prevUnlockedRef.current = new Set(unlockedMoments);
  }, [unlockedMoments, locale]);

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

  return (
    <>
      {/* Single persistent non-spamming screen-reader milestone & bubble announcer */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Visual floating Québécois speech bubble */}
      {bubble && (
        <div
          key={bubble.id}
          role="status"
          className="pointer-events-none flex w-full justify-center px-4"
        >
          <div
            className={`apple-bubble max-w-xs rounded-2xl px-4 py-2.5 text-center sm:max-w-sm ${glassClass}`}
          >
            <div className="text-[13px] font-semibold leading-snug tracking-[-0.01em]">
              “{bubble.fr}”
            </div>
            {locale === 'en' && (
              <div
                className={`mt-0.5 text-[11px] ${isDark ? 'text-slate-300' : 'text-[#48484a]'}`}
              >
                {bubble.en}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
});
