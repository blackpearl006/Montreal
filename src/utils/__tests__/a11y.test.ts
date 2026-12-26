import { describe, expect, it } from 'vitest';
import { getNextFocusIndex } from '../../hooks/useFocusTrap';
import type { MetroLine } from '../../world/types';
import {
  normalizeDiacritics,
  resolveMotionPolicy,
  STM_LINE_META,
} from '../a11y';

function hexToLinearChannel(hexByte: number): number {
  const srgb = hexByte / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  expect(clean).toMatch(/^[0-9a-fA-F]{6}$/);
  const r = hexToLinearChannel(parseInt(clean.slice(0, 2), 16));
  const g = hexToLinearChannel(parseInt(clean.slice(2, 4), 16));
  const b = hexToLinearChannel(parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function wcagContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('resolveMotionPolicy', () => {
  it('enables all motion effects when reducedMotion is false', () => {
    expect(resolveMotionPolicy(false)).toEqual({
      reducedMotion: false,
      enableDynamicFov: true,
      enableCameraShake: true,
      enableIntroSwoop: true,
      enableWeatherParticles: true,
      enableSpringTransitions: true,
    });
  });

  it('disables dynamic FOV, shake, intro swoop, weather particles, and springs when reducedMotion is true', () => {
    expect(resolveMotionPolicy(true)).toEqual({
      reducedMotion: true,
      enableDynamicFov: false,
      enableCameraShake: false,
      enableIntroSwoop: false,
      enableWeatherParticles: false,
      enableSpringTransitions: false,
    });
  });
});

describe('STM_LINE_META', () => {
  it('maps official Montreal STM line numbers 1, 2, 4, 5 with unique non-color shapes', () => {
    const expectedNumbers: Record<MetroLine, string> = {
      green: '1',
      orange: '2',
      yellow: '4',
      blue: '5',
    };

    const lines = Object.keys(expectedNumbers) as MetroLine[];
    expect(Object.keys(STM_LINE_META).sort()).toEqual([...lines].sort());

    const shapes = new Set<string>();
    for (const line of lines) {
      const meta = STM_LINE_META[line];
      expect(meta.num).toBe(expectedNumbers[line]);
      expect(meta.labelEn).toContain(meta.num);
      expect(meta.labelFr).toContain(meta.num);
      shapes.add(meta.shape);
    }

    expect(shapes.size).toBe(4);
  });

  it('satisfies WCAG AA contrast ratio (>= 4.5:1) for every line badge pair', () => {
    for (const meta of Object.values(STM_LINE_META)) {
      const ratio = wcagContrastRatio(meta.textColor, meta.color);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('normalizeDiacritics', () => {
  it('strips French accents and lowercases for bilingual search', () => {
    expect(normalizeDiacritics('Café Rico')).toBe('cafe rico');
    expect(normalizeDiacritics('ÉTS — Génie Montréal')).toBe('ets — genie montreal');
    expect(normalizeDiacritics('Crème & Boulangerie')).toBe('creme & boulangerie');
    expect(normalizeDiacritics('McGill')).toBe('mcgill');
  });
});

describe('getNextFocusIndex', () => {
  it('returns -1 when there are no focusable elements', () => {
    expect(getNextFocusIndex(0, 0, false)).toBe(-1);
    expect(getNextFocusIndex(0, 0, true)).toBe(-1);
  });

  it('advances forward and wraps from last element to index 0 on Tab', () => {
    expect(getNextFocusIndex(0, 4, false)).toBe(1);
    expect(getNextFocusIndex(2, 4, false)).toBe(3);
    expect(getNextFocusIndex(3, 4, false)).toBe(0);
    expect(getNextFocusIndex(-1, 4, false)).toBe(0);
    expect(getNextFocusIndex(99, 4, false)).toBe(0);
  });

  it('moves backward and wraps from index 0 to last element on Shift+Tab', () => {
    expect(getNextFocusIndex(3, 4, true)).toBe(2);
    expect(getNextFocusIndex(1, 4, true)).toBe(0);
    expect(getNextFocusIndex(0, 4, true)).toBe(3);
    expect(getNextFocusIndex(-1, 4, true)).toBe(3);
    expect(getNextFocusIndex(99, 4, true)).toBe(3);
  });
});
