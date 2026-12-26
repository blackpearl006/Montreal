import { memo } from 'react';
import type { LiveBixiDock, Locale, MetroEntrance } from '../../world/types';
import { StmLineBadge } from '../StmLineBadge';
import { glassSurfaceClass } from './types';

export interface ContextToastProps {
  locale: Locale;
  isDark: boolean;
  isEbike: boolean;
  useTouchTargets?: boolean;
  nearbyBixi: LiveBixiDock | null;
  nearbyMetro: MetroEntrance | null;
  postcardToast: string | null;
  onToggleEbike: () => void;
  onOpenMap: () => void;
}

export const ContextToast = memo(function ContextToast({
  locale,
  isDark,
  isEbike,
  useTouchTargets = false,
  nearbyBixi,
  nearbyMetro,
  postcardToast,
  onToggleEbike,
  onOpenMap,
}: ContextToastProps) {
  const glassClass = glassSurfaceClass(isDark);
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]';

  const ctaHeight = useTouchTargets ? 'min-h-[36px] px-3' : 'px-2.5 py-1';
  const mutedCls = isDark ? 'text-slate-300' : 'text-[#48484a]';

  if (!postcardToast && !nearbyBixi && !nearbyMetro) {
    return null;
  }

  return (
    <div className="pointer-events-none flex w-full flex-col items-center gap-2 px-3">
      {/* Postcard Saved Toast */}
      {postcardToast && (
        <div className={`apple-bubble rounded-full px-3.5 py-1.5 text-xs font-medium ${glassClass}`}>
          {postcardToast}
        </div>
      )}

      {/* Contextual Live BIXI Dock or STM Metro Action Pill */}
      {nearbyBixi ? (
        <div
          className={`pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs ${glassClass}`}
        >
          <span className="max-w-[160px] truncate font-semibold sm:max-w-[260px]">
            BIXI · {nearbyBixi.name}
          </span>
          <span className={`shrink-0 tabular-nums ${mutedCls}`}>
            {nearbyBixi.bikesAvailable}{' '}
            <span aria-hidden="true">🚲</span>
          </span>
          <button
            type="button"
            onClick={onToggleEbike}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn shrink-0 cursor-pointer rounded-full bg-[#0071e3] text-[11px] font-semibold text-white ${ctaHeight} ${focusCls}`}
          >
            {isEbike
              ? locale === 'fr'
                ? 'Classique'
                : 'Classic'
              : locale === 'fr'
                ? 'Électrique'
                : 'E-Bike'}
          </button>
        </div>
      ) : nearbyMetro ? (
        <div
          className={`pointer-events-auto flex max-w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-xs ${glassClass}`}
        >
          <span className="flex shrink-0 items-center gap-1">
            {nearbyMetro.lines.map((line) => (
              <StmLineBadge key={line} line={line} locale={locale} />
            ))}
          </span>
          <span className="max-w-[150px] truncate font-semibold sm:max-w-[240px]">
            {locale === 'fr' ? 'Métro' : 'Metro'} {nearbyMetro.name}
          </span>
          <button
            type="button"
            onClick={onOpenMap}
            style={{ touchAction: 'manipulation' }}
            className={`apple-btn shrink-0 cursor-pointer rounded-full bg-[#0071e3] text-[11px] font-semibold text-white ${ctaHeight} ${focusCls}`}
          >
            {locale === 'fr' ? 'Changer de quartier' : 'Ride Metro'}
          </button>
        </div>
      ) : null}
    </div>
  );
});
