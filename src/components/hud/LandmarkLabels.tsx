import { memo } from 'react';
import type { HoveredPlace, ProjectedLandmarkLabel } from '../../world/engine/BuildingPicker';

export interface LandmarkLabelsProps {
  labels: ProjectedLandmarkLabel[];
  hovered: HoveredPlace | null;
  isDark: boolean;
  onSelectLabel: (id: string) => void;
}

/**
 * Floating OpenCities-style landmark pills projected in Explore/Orbit/Drone views,
 * plus the snappy cursor-following hover tooltip when pointing at any building/shop.
 */
export const LandmarkLabels = memo(function LandmarkLabels({ labels, hovered, isDark, onSelectLabel }: LandmarkLabelsProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {labels.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelectLabel(item.id)}
          style={{
            transform: `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -100%)`,
          }}
          className={`pointer-events-auto absolute left-0 top-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-md backdrop-blur-md transition-colors ${
            isDark
              ? 'border border-amber-300/35 bg-slate-950/70 text-amber-100 hover:bg-amber-400/30'
              : 'border border-white/60 bg-white/80 text-slate-900 hover:bg-amber-300/85'
          }`}
        >
          {item.label}
        </button>
      ))}

      {hovered && (
        <div
          style={{
            transform: `translate3d(${Math.min(hovered.screenX + 14, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 220)}px, ${Math.max(56, hovered.screenY - 36)}px, 0)`,
          }}
          className="absolute left-0 top-0 rounded-full border border-amber-300/70 bg-slate-950/88 px-3 py-1 text-xs font-semibold text-amber-100 shadow-xl backdrop-blur-md"
        >
          {hovered.place.nameFr}
          {hovered.place.heightM >= 10 && (
            <span className="ml-1.5 text-[10px] font-medium text-amber-300/85">
              · {Math.round(hovered.place.heightM)} m
            </span>
          )}
        </div>
      )}
    </div>
  );
});
