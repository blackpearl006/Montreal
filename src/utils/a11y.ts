import type { MetroLine, MotionPolicy } from '../world/types';

export type { MotionPolicy };

export interface StmLineMeta {
  num: string;
  color: string;
  textColor: string;
  labelEn: string;
  labelFr: string;
  shape: 'circle' | 'square' | 'diamond' | 'rounded';
}

/**
 * Resolves the 3D engine and UI motion policy from prefers-reduced-motion.
 */
export function resolveMotionPolicy(reducedMotion: boolean): MotionPolicy {
  return {
    reducedMotion,
    enableDynamicFov: !reducedMotion,
    enableCameraShake: !reducedMotion,
    enableIntroSwoop: !reducedMotion,
    enableWeatherParticles: !reducedMotion,
    enableSpringTransitions: !reducedMotion,
  };
}

/**
 * Official Montreal STM metro line metadata with distinct shapes, line numbers,
 * and WCAG AA (>= 4.5:1) foreground/background contrast pairs.
 */
export const STM_LINE_META: Record<MetroLine, StmLineMeta> = {
  green: {
    num: '1',
    color: '#007d3a',
    textColor: '#ffffff',
    labelEn: 'Line 1 Green',
    labelFr: 'Ligne 1 verte',
    shape: 'circle',
  },
  orange: {
    num: '2',
    color: '#f08122',
    textColor: '#111111',
    labelEn: 'Line 2 Orange',
    labelFr: 'Ligne 2 orange',
    shape: 'square',
  },
  yellow: {
    num: '4',
    color: '#eab308',
    textColor: '#111111',
    labelEn: 'Line 4 Yellow',
    labelFr: 'Ligne 4 jaune',
    shape: 'diamond',
  },
  blue: {
    num: '5',
    color: '#006fb3',
    textColor: '#ffffff',
    labelEn: 'Line 5 Blue',
    labelFr: 'Ligne 5 bleue',
    shape: 'rounded',
  },
};

/**
 * Strips Unicode combining diacritics (NFD) and lowercases text for bilingual
 * café / Metro search (e.g. "cafe" matches "Café Rico").
 */
export function normalizeDiacritics(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
