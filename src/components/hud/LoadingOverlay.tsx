import { memo } from 'react';
import { AlertCircle, Bike, RefreshCw } from 'lucide-react';
import type { Locale } from '../../world/types';
import { glassSurfaceClass, type ManifestStatus } from './types';

export interface LoadingOverlayProps {
  status: ManifestStatus;
  locale: Locale;
  isDark?: boolean;
  onRetry: () => void;
}

export const LoadingOverlay = memo(function LoadingOverlay({
  status,
  locale,
  isDark = false,
  onRetry,
}: LoadingOverlayProps) {
  if (status === 'ready') return null;

  const glassClass = glassSurfaceClass(isDark);
  const bgStyle = isDark ? 'bg-[#141923]' : 'bg-[#dcebf7]';
  const mutedCls = isDark ? 'text-slate-300' : 'text-[#48484a]';

  if (status === 'error') {
    return (
      <div
        role="alert"
        className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${bgStyle}`}
      >
        <div className={`apple-modal w-full max-w-sm rounded-3xl p-6 text-center ${glassClass}`}>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-600">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-base font-semibold tracking-[-0.01em]">
            {locale === 'fr'
              ? 'Impossible de charger Montréal 3D'
              : 'Unable to load Montreal 3D'}
          </h1>
          <p className={`mt-1.5 text-xs leading-relaxed ${mutedCls}`}>
            {locale === 'fr'
              ? 'Vérifiez votre connexion réseau puis réessayez.'
              : 'Check your network connection and try again.'}
          </p>
          <button
            type="button"
            onClick={onRetry}
            style={{ touchAction: 'manipulation' }}
            className="apple-btn mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0071e3] px-5 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === 'fr' ? 'Réessayer' : 'Retry'}</span>
          </button>
        </div>
      </div>
    );
  }

  // Zero-CLS #dcebf7 startup indicator while manifest (~93 KB) loads
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed inset-0 z-40 flex items-center justify-center ${bgStyle}`}
    >
      <div className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-xs font-semibold ${glassClass}`}>
        <Bike className="h-4 w-4 text-[#0071e3] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        <span>{locale === 'fr' ? 'Chargement de Montréal…' : 'Loading Montreal…'}</span>
      </div>
    </div>
  );
});
