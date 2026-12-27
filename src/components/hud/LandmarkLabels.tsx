import { memo, useEffect, useRef, useState } from 'react';
import type { HoveredPlace, ProjectedLandmarkLabel } from '../../world/engine/BuildingPicker';
import type { Locale } from '../../world/types';
import { setLandmarkFrameSink, setLandmarkLocale } from './landmarkFrameBridge';
import { glassSurfaceClass } from './types';

export interface LandmarkLabelsProps {
  labels: ProjectedLandmarkLabel[];
  hovered: HoveredPlace | null;
  locale: Locale;
  isDark: boolean;
  onSelectLabel: (id: string) => void;
}

/**
 * Floating Apple-glass landmark pills projected in Orbit/Drone views at 60 fps.
 * Transforms are mutated directly on DOM refs per rAF tick via landmarkFrameBridge
 * (zero React re-renders while orbiting), plus a locale-aware hover tooltip.
 */
export const LandmarkLabels = memo(function LandmarkLabels({
  labels,
  hovered,
  locale,
  isDark,
  onSelectLabel,
}: LandmarkLabelsProps) {
  const [visibleItems, setVisibleItems] = useState<ProjectedLandmarkLabel[]>(labels);
  const visibleIdsRef = useRef<string>('');
  const elMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const latestMapRef = useRef<Map<string, ProjectedLandmarkLabel>>(new Map());

  useEffect(() => {
    setLandmarkLocale(locale);
  }, [locale]);

  useEffect(() => {
    const syncFrame = (frameLabels: ProjectedLandmarkLabel[]) => {
      const nextIdsKey = frameLabels.map((l) => l.id).join('|');
      latestMapRef.current.clear();
      for (let i = 0; i < frameLabels.length; i++) {
        const item = frameLabels[i];
        latestMapRef.current.set(item.id, item);
        const btn = elMapRef.current.get(item.id);
        if (btn) {
          btn.style.transform = `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -100%)`;
          if (btn.textContent !== item.label) {
            btn.textContent = item.label;
          }
        }
      }
      if (nextIdsKey !== visibleIdsRef.current) {
        visibleIdsRef.current = nextIdsKey;
        setVisibleItems(frameLabels);
      }
    };

    setLandmarkFrameSink(syncFrame);
    return () => {
      setLandmarkFrameSink(null);
    };
  }, []);

  // Apply latest fallback snapshot if bridge has not fired yet (e.g., initial mount)
  useEffect(() => {
    if (visibleIdsRef.current !== '') return;
    setVisibleItems(labels);
    for (let i = 0; i < labels.length; i++) {
      const item = labels[i];
      latestMapRef.current.set(item.id, item);
    }
  }, [labels]);

  // Apply initial transforms immediately when a new set of DOM buttons mounts
  useEffect(() => {
    for (const [id, btn] of elMapRef.current.entries()) {
      const item = latestMapRef.current.get(id);
      if (item) {
        btn.style.transform = `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -100%)`;
        if (btn.textContent !== item.label) {
          btn.textContent = item.label;
        }
      }
    }
  }, [visibleItems]);

  const glassClass = glassSurfaceClass(isDark);
  const hoverLabel = hovered
    ? locale === 'fr'
      ? hovered.place.nameFr
      : hovered.place.name
    : '';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {visibleItems.map((item) => (
        <button
          key={item.id}
          ref={(el) => {
            if (el) elMapRef.current.set(item.id, el);
            else elMapRef.current.delete(item.id);
          }}
          type="button"
          onClick={() => onSelectLabel(item.id)}
          style={{
            transform: `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -100%)`,
            willChange: 'transform',
          }}
          className={`pointer-events-auto apple-btn absolute left-0 top-0 cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[-0.01em] ${glassClass} ${
            isDark
              ? 'hover:border-[#60a5fa]/60 hover:text-[#60a5fa]'
              : 'hover:border-[#0071e3]/50 hover:text-[#0071e3]'
          }`}
        >
          {item.label}
        </button>
      ))}

      {hovered && (
        <div
          style={{
            transform: `translate3d(${Math.min(hovered.screenX + 14, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240)}px, ${Math.max(64, hovered.screenY - 38)}px, 0)`,
          }}
          className={`absolute left-0 top-0 rounded-full px-3 py-1 text-xs font-semibold tracking-[-0.01em] ${glassClass}`}
        >
          <span>{hoverLabel}</span>
          {hovered.place.heightM >= 10 && (
            <span
              className={`ml-1.5 text-[10px] font-medium tabular-nums ${
                isDark ? 'text-slate-300' : 'text-[#52525b]'
              }`}
            >
              · {Math.round(hovered.place.heightM)} m
            </span>
          )}
        </div>
      )}
    </div>
  );
});
