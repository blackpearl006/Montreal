import { useEffect, useState } from 'react';

export type ScreenClass =
  | 'compact-portrait'
  | 'phone-landscape'
  | 'phone-portrait'
  | 'tablet'
  | 'laptop'
  | 'ultrawide';

export interface ViewportProfileInput {
  width: number;
  height: number;
  hasCoarsePointer: boolean;
  hasKeyboardUsed: boolean;
}

export interface ViewportProfile {
  width: number;
  height: number;
  aspect: number;
  screenClass: ScreenClass;
  hasTouch: boolean;
  isPhone: boolean;
  showTouchControls: boolean;
  isCompactTopBar: boolean;
  showTopPlacesStrip: boolean;
  minimapPx: number;
  maxHudWidthPx: number;
}

/**
 * Pure geometry-based screen classifier so layout rules never flip based on
 * pointer heuristics alone.
 */
export function classifyScreenClass(width: number, height: number): ScreenClass {
  const w = Math.max(1, Number.isFinite(width) ? width : 1440);
  const h = Math.max(1, Number.isFinite(height) ? height : 900);

  if (h <= 500 && w > h) return 'phone-landscape';
  if (w < 390 && h >= w) return 'compact-portrait';
  if (w < 768) return 'phone-portrait';
  if (w >= 2000 || w / h >= 2.05) return 'ultrawide';
  if (w < 1180) return 'tablet';
  return 'laptop';
}

const MINIMAP_PX_BY_CLASS: Record<ScreenClass, number> = {
  'phone-landscape': 56,
  'compact-portrait': 64,
  'phone-portrait': 72,
  tablet: 88,
  laptop: 104,
  ultrawide: 112,
};

/**
 * Derives responsive HUD geometry and touch-control visibility from viewport
 * dimensions and active input modality.
 */
export function deriveViewportProfile({
  width,
  height,
  hasCoarsePointer,
  hasKeyboardUsed,
}: ViewportProfileInput): ViewportProfile {
  const w = Math.max(1, Number.isFinite(width) ? width : 1440);
  const h = Math.max(1, Number.isFinite(height) ? height : 900);
  const aspect = w / h;

  let screenClass = classifyScreenClass(w, h);
  if (screenClass === 'tablet' && !(hasCoarsePointer || h > w)) {
    screenClass = 'laptop';
  }

  const isPhone =
    screenClass === 'compact-portrait' ||
    screenClass === 'phone-portrait' ||
    screenClass === 'phone-landscape';

  const hasTouch = Boolean(hasCoarsePointer);

  // Mobile dimensions or coarse pointers show touch controls unless the user
  // actively switched to keyboard riding on a non-phone or tablet keyboard setup.
  const showTouchControls =
    screenClass === 'phone-landscape'
      ? hasTouch || !hasKeyboardUsed
      : isPhone
        ? !hasKeyboardUsed || hasTouch
        : hasTouch && !hasKeyboardUsed;

  const isCompactTopBar = isPhone || w < 900;
  const showTopPlacesStrip =
    screenClass === 'compact-portrait' || screenClass === 'phone-portrait';

  const minimapPx = MINIMAP_PX_BY_CLASS[screenClass];
  const maxHudWidthPx =
    screenClass === 'ultrawide' ? 1600 : screenClass === 'laptop' ? 1440 : w;

  return {
    width: w,
    height: h,
    aspect,
    screenClass,
    hasTouch,
    isPhone,
    showTouchControls,
    isCompactTopBar,
    showTopPlacesStrip,
    minimapPx,
    maxHudWidthPx,
  };
}

/**
 * Desktop floating PlaceCard requires a non-phone viewport with enough vertical
 * clearance (>= 500px) so iPhone Landscape (844x390) always uses the modal bottom sheet.
 */
export function shouldUseDesktopPlaceCard(
  profile: Pick<ViewportProfile, 'isPhone' | 'height'>,
): boolean {
  return !profile.isPhone && profile.height >= 500;
}

const KEYBOARD_RIDE_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function readWindowViewport(): { width: number; height: number; hasCoarsePointer: boolean } {
  if (typeof window === 'undefined') {
    return { width: 1440, height: 900, hasCoarsePointer: false };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    hasCoarsePointer: window.matchMedia('(pointer: coarse)').matches,
  };
}

/**
 * Reactive viewport and input-modality hook for multi-screen HUD adaptation.
 */
export function useViewportProfile(): ViewportProfile {
  const [state, setState] = useState(() => ({
    ...readWindowViewport(),
    hasKeyboardUsed: false,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const coarseMql = window.matchMedia('(pointer: coarse)');

    const syncViewport = () => {
      const next = readWindowViewport();
      setState((prev) => {
        if (
          prev.width === next.width &&
          prev.height === next.height &&
          prev.hasCoarsePointer === next.hasCoarsePointer
        ) {
          return prev;
        }
        return { ...prev, ...next };
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!KEYBOARD_RIDE_CODES.has(e.code)) return;
      setState((prev) => (prev.hasKeyboardUsed ? prev : { ...prev, hasKeyboardUsed: true }));
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      setState((prev) => (prev.hasKeyboardUsed ? { ...prev, hasKeyboardUsed: false } : prev));
    };

    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    coarseMql.addEventListener('change', syncViewport);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      coarseMql.removeEventListener('change', syncViewport);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return deriveViewportProfile(state);
}
