import type { ProjectedLandmarkLabel } from '../../world/engine/BuildingPicker';
import type { Locale } from '../../world/types';

type LandmarkFrameSink = (labels: ProjectedLandmarkLabel[]) => void;

let activeSink: LandmarkFrameSink | null = null;
let activeLocale: Locale = 'en';

/**
 * Zero-GC bridge allowing MontrealWorldEngine's rAF loop to push projected
 * landmark screen coordinates directly to LandmarkLabels DOM refs at 60 fps
 * without triggering React re-renders or defeating lazy Three.js splitting.
 */
export function setLandmarkFrameSink(sink: LandmarkFrameSink | null): void {
  activeSink = sink;
}

export function hasLandmarkFrameSink(): boolean {
  return activeSink !== null;
}

export function emitLandmarkFrame(labels: ProjectedLandmarkLabel[]): void {
  if (activeSink) activeSink(labels);
}

export function setLandmarkLocale(locale: Locale): void {
  activeLocale = locale;
}

export function getLandmarkLocale(): Locale {
  return activeLocale;
}
