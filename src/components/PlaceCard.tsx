import { memo, useEffect, useState } from 'react';
import { Bike, Compass, Eye, MapPin, Navigation2, X } from 'lucide-react';
import type { PickedPlace } from '../world/engine/BuildingPicker';
import type { Locale } from '../world/types';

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
 * OpenCities-inspired Apple-frosted info card opened when hovering & clicking any Montreal
 * landmark, university, plaza, or look-inside French shop.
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

  const glass = isDark ? 'apple-glass-dark text-white' : 'apple-glass text-slate-900';
  const muted = isDark ? 'text-white/70' : 'text-slate-600';
  const cat = CATEGORY_LABELS[place.category];

  return (
    <div
      className={`pointer-events-auto fixed bottom-20 left-4 z-40 w-[min(320px,calc(100vw-2rem))] rounded-2xl p-4 shadow-2xl transition-all sm:bottom-24 sm:left-6 ${glass}`}
      role="dialog"
      aria-label={locale === 'fr' ? place.nameFr : place.name}
    >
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
            {locale === 'fr' ? 'Vue réelle de Montréal' : 'Real Montreal view'}
          </span>
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              isDark ? 'bg-amber-400/20 text-amber-200' : 'bg-amber-500/15 text-amber-800'
            }`}
          >
            <MapPin className="h-3 w-3" />
            {locale === 'fr' ? cat.fr : cat.en}
          </span>
          <h3 className="mt-1.5 text-base font-bold leading-snug">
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
          className={`rounded-full p-1.5 transition ${
            isDark ? 'hover:bg-white/15' : 'hover:bg-slate-900/10'
          }`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className={`mt-2.5 text-xs leading-relaxed ${muted}`}>
        {locale === 'fr' ? place.descriptionFr : place.descriptionEn}
      </p>

      {(place.heightM >= 10 || place.floors) && (
        <div
          className={`mt-3 flex gap-4 border-t pt-2.5 text-[11px] font-semibold ${
            isDark ? 'border-white/10 text-white/85' : 'border-slate-900/10 text-slate-700'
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

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onRideHere(place)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-500"
        >
          <Bike className="h-3.5 w-3.5" />
          {locale === 'fr' ? 'Y aller à vélo' : 'Ride There'}
        </button>

        {onJumpHere && (
          <button
            type="button"
            onClick={() => onJumpHere(place)}
            title={locale === 'fr' ? 'Téléporter sur place' : 'Teleport instantly'}
            className={`inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
              isDark ? 'bg-white/12 text-white hover:bg-white/20' : 'bg-slate-900/8 text-slate-800 hover:bg-slate-900/14'
            }`}
          >
            <Navigation2 className="h-3.5 w-3.5" />
            {locale === 'fr' ? 'Sauter' : 'Jump'}
          </button>
        )}

        {place.isLookInsideShop && onPeekInside && (
          <button
            type="button"
            onClick={() => onPeekInside(place)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-amber-400"
          >
            <Eye className="h-3.5 w-3.5" />
            {locale === 'fr' ? 'Voir dedans' : 'Peek Inside'}
          </button>
        )}

        <button
          type="button"
          onClick={() => onOrbitHere(place)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
            isDark ? 'bg-white/12 text-white hover:bg-white/20' : 'bg-slate-900/8 text-slate-800 hover:bg-slate-900/14'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          360°
        </button>
      </div>
    </div>
  );
});
