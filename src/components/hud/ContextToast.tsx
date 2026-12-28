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
  nearObservatory?: boolean;
  observatoryViewActive?: boolean;
  postcardToast: string | null;
  onCycleVehicleMode: () => void;
  onOpenMap: () => void;
  onEnterObservatoryView?: () => void;
  onExitObservatoryView?: () => void;
}

function PanoramaIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="5.75" cy="12" r="3" />
      <circle cx="14.25" cy="12" r="3" />
      <path d="M8.75 11.5h2.5" />
      <path d="M3.6 9.9 5.5 5.6a1.4 1.4 0 0 1 2.1-.55L9 6.2h2l1.4-1.15a1.4 1.4 0 0 1 2.1.55l1.9 4.3" />
    </svg>
  );
}

function BackToBikeIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12.5 5 7.5 10l5 5" />
      <path d="M8 10h8" />
    </svg>
  );
}

export const ContextToast = memo(function ContextToast({
  locale,
  isDark,
  vehicleMode,
  useTouchTargets = false,
  nearbyBixi,
  nearbyMetro,
  nearObservatory = false,
  observatoryViewActive = false,
  postcardToast,
  onCycleVehicleMode,
  onOpenMap,
  onEnterObservatoryView,
  onExitObservatoryView,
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

  const showObservatoryPill = Boolean(observatoryViewActive || nearObservatory);
  const observatoryIconWrapCls = observatoryViewActive
    ? 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-white shadow-xs'
    : `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
        isDark ? 'bg-[#60a5fa]/20 text-[#93c5fd]' : 'bg-[#0071e3]/12 text-[#0071e3]'
      }`;
  const observatoryLabel = observatoryViewActive
    ? locale === 'fr'
      ? 'Vue centre-ville · Retour au vélo'
      : 'Downtown View · Back to Bike'
    : locale === 'fr'
      ? 'Belvédère · Vue centre-ville'
      : 'Belvédère · Downtown View';

  if (!postcardToast && !showObservatoryPill && !nearbyBixi && !nearbyMetro) {
    return null;
  }

  return (
    <div
      className="pointer-events-none flex w-full flex-col items-center gap-1.5 sm:gap-2"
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

      {/* Contextual Mount Royal Observatory / Kondiaronk Belvedere View Action */}
      {showObservatoryPill && (
        <button
          type="button"
          onClick={observatoryViewActive ? onExitObservatoryView : onEnterObservatoryView}
          style={{ touchAction: 'manipulation' }}
          className={`apple-btn apple-bubble pointer-events-auto inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 rounded-full py-1.5 pl-2.5 pr-4 text-xs font-semibold ${glassClass} ${focusCls}`}
        >
          <span className={observatoryIconWrapCls}>
            {observatoryViewActive ? <BackToBikeIcon /> : <PanoramaIcon />}
          </span>
          <span className="truncate">{observatoryLabel}</span>
        </button>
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
