import { memo } from 'react';
import { Check, Navigation2, X } from 'lucide-react';
import type { Locale, WayfinderState } from '../../world/types';
import { formatDistanceM, glassSurfaceClass } from './types';

export interface WayfinderChipProps {
  wayfinder: WayfinderState | null | undefined;
  locale: Locale;
  isDark: boolean;
  compact?: boolean;
  touchTargets?: boolean;
  onOpenMap?: () => void;
  onClear: () => void;
}

export const WayfinderChip = memo(function WayfinderChip({
  wayfinder,
  locale,
  isDark,
  compact = false,
  touchTargets = false,
  onOpenMap,
  onClear,
}: WayfinderChipProps) {
  if (!wayfinder) return null;

  const { target, distanceM, relativeBearingRad, arrived } = wayfinder;
  const label =
    locale === 'fr' ? (target.labelFr ?? target.label) : (target.labelEn ?? target.label);
  const arrivedText = locale === 'fr' ? 'Arrivé' : 'Arrived';
  const clearLabel =
    locale === 'fr' ? `Effacer la destination ${label}` : `Clear waypoint ${label}`;
  const openLabel =
    locale === 'fr'
      ? `Destination : ${label}, ${formatDistanceM(distanceM)}. Ouvrir la carte`
      : `Waypoint: ${label}, ${formatDistanceM(distanceM)}. Open map`;

  const surfaceCls = arrived
    ? 'border border-emerald-400/50 bg-[#047857] text-white shadow-lg'
    : glassSurfaceClass(isDark);

  const mutedTextCls = arrived
    ? 'text-emerald-50'
    : isDark
      ? 'text-slate-300'
      : 'text-[#48484a]';

  return (
    <div
      className={`pointer-events-auto inline-flex max-w-full items-center gap-1 rounded-full transition-colors duration-200 motion-reduce:transition-none ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${surfaceCls}`}
    >
      <button
        type="button"
        onClick={onOpenMap}
        disabled={!onOpenMap}
        aria-label={arrived ? `${arrivedText} · ${label}` : openLabel}
        style={{ touchAction: 'manipulation' }}
        className={`flex min-w-0 items-center gap-1.5 rounded-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 ${
          arrived
            ? 'focus-visible:outline-white'
            : isDark
              ? 'focus-visible:outline-[#60a5fa]'
              : 'focus-visible:outline-[#0051a8]'
        } ${onOpenMap ? 'cursor-pointer' : 'cursor-default'} ${
          touchTargets ? 'min-h-[36px] px-1' : 'min-h-[26px] px-0.5'
        }`}
      >
        {arrived ? (
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-white"
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
              isDark ? 'bg-[#60a5fa]/25 text-[#93c5fd]' : 'bg-[#0051a8]/15 text-[#0051a8]'
            }`}
          >
            <Navigation2
              className="h-3 w-3 transition-transform duration-75 motion-reduce:transition-none"
              style={{ transform: `rotate(${relativeBearingRad}rad)` }}
            />
          </span>
        )}

        <span className="truncate font-semibold tracking-[-0.01em] max-w-[140px] sm:max-w-[200px]">
          {arrived ? `${arrivedText} · ${label}` : label}
        </span>

        {!arrived && (
          <span className={`shrink-0 font-medium tabular-nums ${mutedTextCls}`}>
            · {formatDistanceM(distanceM)}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={onClear}
        aria-label={clearLabel}
        title={clearLabel}
        style={{ touchAction: 'manipulation' }}
        className={`apple-btn relative flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
          touchTargets
            ? 'h-8 w-8 before:absolute before:-inset-1.5 before:content-[""]'
            : 'h-6 w-6'
        } ${
          arrived
            ? 'text-white/90 hover:bg-white/20 focus-visible:outline-white'
            : isDark
              ? 'text-slate-300 hover:bg-white/15 focus-visible:outline-[#60a5fa]'
              : 'text-[#48484a] hover:bg-black/8 focus-visible:outline-[#0051a8]'
        }`}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
});
