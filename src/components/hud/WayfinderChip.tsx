import { memo } from 'react';
import { ArrowUp, Check, CornerUpLeft, CornerUpRight, Navigation2, X } from 'lucide-react';
import type { ActiveRouteInfo, Locale, WayfinderState } from '../../world/types';
import { formatDistanceM, glassSurfaceClass } from './types';

export interface WayfinderChipProps {
  wayfinder?: WayfinderState | null;
  activeRoute?: ActiveRouteInfo | null;
  locale: Locale;
  isDark: boolean;
  compact?: boolean;
  touchTargets?: boolean;
  onOpenMap?: () => void;
  onClear?: () => void;
  onCancelRoute?: () => void;
}

/**
 * Single unified Apple-glass navigation chip placed in header flow.
 * Shows active road-following turn-by-turn route when riding a route,
 * or the pinned waypoint bearing/distance otherwise.
 */
export const WayfinderChip = memo(function WayfinderChip({
  wayfinder,
  activeRoute,
  locale,
  isDark,
  compact = false,
  touchTargets = false,
  onOpenMap,
  onClear,
  onCancelRoute,
}: WayfinderChipProps) {
  if (!activeRoute && !wayfinder) return null;

  const isRoute = Boolean(activeRoute);
  const arrived = !isRoute && Boolean(wayfinder?.arrived);

  const surfaceCls = arrived
    ? 'border border-[#0071e3]/50 bg-[#0071e3] text-white shadow-lg'
    : glassSurfaceClass(isDark);

  const mutedTextCls = arrived
    ? 'text-white/85'
    : isDark
      ? 'text-slate-300'
      : 'text-[#52525b]';

  const focusCls = arrived
    ? 'focus-visible:outline-white'
    : isDark
      ? 'focus-visible:outline-[#60a5fa]'
      : 'focus-visible:outline-[#0071e3]';

  const accentBadgeCls = arrived
    ? 'bg-white/20 text-white'
    : isDark
      ? 'bg-[#0071e3]/30 text-[#60a5fa]'
      : 'bg-[#0071e3]/12 text-[#0071e3]';

  const label = isRoute
    ? activeRoute!.label
    : locale === 'fr'
      ? (wayfinder!.target.labelFr ?? wayfinder!.target.label)
      : (wayfinder!.target.labelEn ?? wayfinder!.target.label);

  const distanceText = isRoute
    ? formatDistanceM(activeRoute!.remainingM)
    : formatDistanceM(wayfinder!.distanceM);

  const arrivedText = locale === 'fr' ? 'Arrivé' : 'Arrived';
  const clearLabel = isRoute
    ? locale === 'fr'
      ? 'Arrêter la navigation'
      : 'Cancel route'
    : locale === 'fr'
      ? `Effacer la destination ${label}`
      : `Clear waypoint ${label}`;

  const handleDismiss = () => {
    if (isRoute) onCancelRoute?.();
    else onClear?.();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-auto inline-flex max-w-full items-center gap-1 rounded-full transition-colors duration-200 motion-reduce:transition-none ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${surfaceCls}`}
    >
      <button
        type="button"
        onClick={onOpenMap}
        disabled={!onOpenMap}
        aria-label={
          arrived
            ? `${arrivedText} · ${label}`
            : locale === 'fr'
              ? `Navigation : ${label}, ${distanceText}`
              : `Navigation: ${label}, ${distanceText}`
        }
        style={{ touchAction: 'manipulation' }}
        className={`flex min-w-0 items-center gap-1.5 rounded-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 ${focusCls} ${
          onOpenMap ? 'cursor-pointer' : 'cursor-default'
        } ${touchTargets ? 'min-h-[36px] px-1' : 'min-h-[26px] px-0.5'}`}
      >
        <span
          aria-hidden="true"
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${accentBadgeCls}`}
        >
          {isRoute ? (
            activeRoute!.turnSide < 0 ? (
              <CornerUpLeft className="h-3 w-3" />
            ) : activeRoute!.turnSide > 0 ? (
              <CornerUpRight className="h-3 w-3" />
            ) : (
              <ArrowUp className="h-3 w-3" />
            )
          ) : arrived ? (
            <Check className="h-3 w-3 stroke-[3]" />
          ) : (
            <Navigation2
              className="h-3 w-3 transition-transform duration-75 motion-reduce:transition-none"
              style={{ transform: `rotate(${wayfinder!.relativeBearingRad}rad)` }}
            />
          )}
        </span>

        <span className="max-w-[140px] truncate font-semibold tracking-[-0.01em] sm:max-w-[200px]">
          {arrived ? `${arrivedText} · ${label}` : label}
        </span>

        {!arrived && (
          <span className={`shrink-0 font-medium tabular-nums ${mutedTextCls}`}>
            · {distanceText}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label={clearLabel}
        title={clearLabel}
        style={{ touchAction: 'manipulation' }}
        className={`apple-btn relative flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${focusCls} ${
          touchTargets
            ? 'h-8 w-8 before:absolute before:-inset-1.5 before:content-[""]'
            : 'h-6 w-6'
        } ${
          arrived
            ? 'text-white/90 hover:bg-white/20'
            : isDark
              ? 'text-slate-300 hover:bg-white/15'
              : 'text-[#52525b] hover:bg-black/8'
        }`}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
});
