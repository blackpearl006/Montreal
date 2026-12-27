import { memo, useEffect, useState } from 'react';
import { Bike, Compass, Eye, MapPin, Navigation2, X } from 'lucide-react';
import type { PickedPlace } from '../world/engine/BuildingPicker';
import type { Locale } from '../world/types';
import { glassSurfaceClass } from './hud/types';

export interface PlaceCardProps {
  place: PickedPlace;
  locale: Locale;
  isDark: boolean;
  onClose: () => void;
  onRideHere: (place: PickedPlace) => void;
  onJumpHere?: (place: PickedPlace) => void;
  onPeekInside?: (place: PickedPlace) => void;
  onOrbitHere: (place: PickedPlace) => void;
}

const CATEGORY_LABELS: Record<PickedPlace['category'], { en: string; fr: string }> = {
  landmark: { en: 'Landmark', fr: 'Monument' },
  university: { en: 'University', fr: 'Université' },
  plaza: { en: 'Public Square', fr: 'Place publique' },
  shop: { en: 'Shop & Bakery', fr: 'Boutique & Boulangerie' },
};

/**
 * Apple-frosted info card for Montreal landmarks, universities, plazas & shops.
 * - Mobile (< 768px): smooth spring bottom sheet with tap-scrim and Esc to close.
 * - Desktop (>= 768px): floating bottom-left frosted card.
 * - One primary action (#0071e3 Ride Here); secondary actions in a tidy muted row.
 */
export const PlaceCard = memo(function PlaceCard({
  place,
  locale,
  isDark,
  onClose,
  onRideHere,
  onJumpHere,
  onPeekInside,
  onOrbitHere,
}: PlaceCardProps) {
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [place.photoUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const glass = glassSurfaceClass(isDark);
  const muted = isDark ? 'text-slate-300' : 'text-[#52525b]';
  const secondaryBtn = `apple-btn inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium md:min-h-[36px] ${
    isDark
      ? 'bg-white/10 text-white hover:bg-white/18'
      : 'bg-black/6 text-[#1d1d1f] hover:bg-black/12'
  }`;
  const cat = CATEGORY_LABELS[place.category];

  return (
    <>
      {/* Mobile-only soft backdrop scrim so sheet feels modal & never collides with touch controls */}
      <button
        type="button"
        aria-label={locale === 'fr' ? 'Fermer la fiche' : 'Dismiss place card'}
        onClick={onClose}
        className="pointer-events-auto fixed inset-0 z-30 bg-black/25 backdrop-blur-[2px] md:hidden"
      />

      <div
        data-state="open"
        role="dialog"
        aria-label={locale === 'fr' ? place.nameFr : place.name}
        style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
        className={`apple-sheet pointer-events-auto fixed inset-x-0 bottom-0 z-40 max-h-[78dvh] overflow-y-auto rounded-t-[28px] p-4 shadow-2xl thin-scroll md:inset-x-auto md:bottom-24 md:left-6 md:max-h-[calc(100dvh-160px)] md:w-[320px] md:rounded-2xl md:p-4 md:!pb-4 ${glass}`}
      >
        {/* Subtle iOS sheet grab handle (mobile only) */}
        <div
          aria-hidden="true"
          className={`mx-auto mb-3 h-1 w-9 rounded-full md:hidden ${
            isDark ? 'bg-white/30' : 'bg-black/20'
          }`}
        />

        {place.photoUrl && !photoFailed && (
          <div className="relative mb-3 overflow-hidden rounded-xl">
            <img
              src={place.photoUrl}
              alt={locale === 'fr' ? place.nameFr : place.name}
              loading="lazy"
              onError={() => setPhotoFailed(true)}
              className="aspect-[16/9] w-full object-cover"
            />
            <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white backdrop-blur-sm">
              {locale === 'fr' ? 'Photo · Réf. publique' : 'Photo · Public ref'}
            </span>
          </div>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                isDark ? 'bg-[#0071e3]/25 text-[#60a5fa]' : 'bg-[#0071e3]/10 text-[#0071e3]'
              }`}
            >
              <MapPin className="h-3 w-3" aria-hidden="true" />
              {locale === 'fr' ? cat.fr : cat.en}
            </span>
            <h3 className="mt-1.5 text-base font-bold leading-snug tracking-[-0.015em]">
              {locale === 'fr' ? place.nameFr : place.name}
            </h3>
            <p className={`text-[11px] font-medium ${muted}`}>
              {locale === 'fr' ? place.neighborhoodFr : place.neighborhoodEn}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'fr' ? 'Fermer' : 'Close'}
            className={`apple-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full ${
              isDark ? 'bg-white/10 hover:bg-white/18' : 'bg-black/6 hover:bg-black/12'
            }`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className={`mt-2.5 text-xs leading-relaxed ${muted}`}>
          {locale === 'fr' ? place.descriptionFr : place.descriptionEn}
        </p>

        {(place.heightM >= 10 || place.floors) && (
          <div
            className={`mt-3 flex gap-4 border-t pt-2.5 text-[11px] font-semibold ${
              isDark ? 'border-white/12 text-slate-200' : 'border-black/10 text-[#1d1d1f]'
            }`}
          >
            <span>
              {locale === 'fr' ? 'Hauteur' : 'Height'}: {Math.round(place.heightM)} m
            </span>
            {place.floors && (
              <span>
                {place.floors} {locale === 'fr' ? 'étages' : 'floors'}
              </span>
            )}
          </div>
        )}

        {/* One primary action (#0071e3) */}
        <button
          type="button"
          onClick={() => onRideHere(place)}
          className="apple-btn mt-3 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#0071e3] px-3 text-xs font-semibold text-white shadow-sm hover:brightness-110 md:min-h-[38px]"
        >
          <Bike className="h-4 w-4" aria-hidden="true" />
          <span>{locale === 'fr' ? 'Y aller à vélo' : 'Ride Here'}</span>
        </button>

        {/* Tidy muted secondary actions row */}
        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOrbitHere(place)}
            className={secondaryBtn}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === 'fr' ? 'Orbite' : 'Orbit'}</span>
          </button>

          {onJumpHere && (
            <button
              type="button"
              onClick={() => onJumpHere(place)}
              title={locale === 'fr' ? 'Téléporter sur place' : 'Teleport instantly'}
              className={secondaryBtn}
            >
              <Navigation2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'fr' ? 'Sauter' : 'Jump'}</span>
            </button>
          )}

          {place.isLookInsideShop && onPeekInside && (
            <button
              type="button"
              onClick={() => onPeekInside(place)}
              className={secondaryBtn}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'fr' ? 'Intérieur' : 'Inside'}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
});
