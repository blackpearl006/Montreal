import { memo } from 'react';
import type { LiveBixiDock, Locale, MetroEntrance, VehicleMode } from '../../world/types';
import { StmLineBadge, StmMetroLogo } from '../StmLineBadge';
import { glassSurfaceClass } from './types';

export interface ContextToastProps {
  locale: Locale;
  isDark: boolean;
  vehicleMode: VehicleMode;
  useTouchTargets?: boolean;
  nearbyBixi: LiveBixiDock | null;
  nearbyMetro: MetroEntrance | null;
  postcardToast: string | null;
  onCycleVehicleMode: () => void;
  onOpenMap: () => void;
}

export const ContextToast = memo(function ContextToast({
  locale,
  isDark,
  vehicleMode,
  useTouchTargets = false,
  nearbyBixi,
  nearbyMetro,
  postcardToast,
  onCycleVehicleMode,
  onOpenMap,
}: ContextToastProps) {
  const glassClass = glassSurfaceClass(isDark);
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]';

  const ctaBtnCls = `apple-btn -my-1.5 -mr-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full px-1 ${focusCls}`;
  const ctaPillCls = `inline-flex items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-semibold text-white shadow-xs ${
    useTouchTargets ? 'h-8 px-3' : 'h-7 px-2.5'
  }`;
  const mutedCls = isDark ? 'text-slate-300' : 'text-[#48484a]';

  if (!postcardToast && !nearbyBixi && !nearbyMetro) {
    return null;
  }

  return (
    <div
      className="pointer-events-none flex w-full flex-col items-center gap-2"
      style={{
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
      }}
    >
      {/* Postcard Saved Toast */}
      {postcardToast && (
        <div className={`apple-bubble rounded-full px-3.5 py-1.5 text-xs font-medium ${glassClass}`}>
          {postcardToast}
        </div>
      )}

      {/* Contextual Live BIXI Dock or STM Metro Action Pill */}
      {nearbyBixi ? (
        <div
          className={`pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full py-1.5 pl-3.5 pr-2 text-xs ${glassClass}`}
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
            onClick={onCycleVehicleMode}
            style={{ touchAction: 'manipulation' }}
            className={ctaBtnCls}
          >
            <span className={ctaPillCls}>
              {vehicleMode === 'classic'
                ? locale === 'fr'
                  ? 'E-BIXI'
                  : 'E-BIXI'
                : vehicleMode === 'ebike'
                  ? 'Moto'
                  : 'BIXI'}
            </span>
          </button>
        </div>
      ) : nearbyMetro ? (
        <div
          className={`pointer-events-auto flex max-w-full items-center gap-2 rounded-full py-1.5 pl-3.5 pr-2 text-xs ${glassClass}`}
        >
          <span className="flex shrink-0 items-center gap-1">
            <StmMetroLogo size={18} />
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
            className={ctaBtnCls}
          >
            <span className={ctaPillCls}>
              {locale === 'fr' ? 'Changer de quartier' : 'Ride Metro'}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
});
