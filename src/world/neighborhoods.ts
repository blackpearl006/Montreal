/**
 * Pure, DOM-free and Three.js-free Montreal geography & angle helpers.
 * Single source of truth for neighborhood bounds across physics, cobbles, HUD, and postcards.
 */

export interface NeighborhoodLabel {
  en: string;
  fr: string;
}

/**
 * Returns true when (x, z) lies within Circuit Gilles-Villeneuve (Île Notre-Dame F1 circuit).
 */
export function isOnF1Circuit(x: number, z: number): boolean {
  return x > 2600 && z > -900 && z < 1100;
}

/**
 * Returns true when (x, z) lies within the Old Montreal cobblestone historic district.
 */
export function isOldMontrealCobbles(x: number, z: number): boolean {
  return x > 250 && x < 1550 && z > -250 && z < 1100;
}

/**
 * Alias for Old Montreal historic bounds.
 */
export const isInOldMontreal = isOldMontrealCobbles;

/**
 * Infers the bilingual (EN/FR) Montreal neighborhood name for world XZ coordinates.
 */
export function inferNeighborhood(x: number, z: number): NeighborhoodLabel {
  if (x > 1650 && z > -1400 && z < 1200) {
    return { en: 'Parc Jean-Drapeau', fr: 'Parc Jean-Drapeau · Îles' };
  }
  if (x > 1050 && x < 1650 && z > -150 && z < 650) {
    return { en: 'Old Port · Grand Quai', fr: 'Vieux-Port · Grand Quai' };
  }
  if (x > -40 && x < 340 && z > -500 && z < -120) {
    return { en: 'Quartier des Spectacles', fr: 'Quartier des spectacles' };
  }
  if (isOldMontrealCobbles(x, z)) {
    return { en: 'Old Montreal', fr: 'Vieux-Montréal' };
  }
  if (x > -800 && x < -520 && z > 620 && z < 960) {
    return { en: 'Rue Crescent · Downtown', fr: 'Rue Crescent · Centre-ville' };
  }
  if (x > -2400 && x < -650 && z > -1050 && z < 750) {
    return { en: 'Mount Royal', fr: 'Mont-Royal' };
  }
  if (x > -1700 && x < 700 && z <= -850 && z > -2750) {
    return { en: 'Plateau-Mont-Royal', fr: 'Plateau-Mont-Royal' };
  }
  if (x <= -1700 && z <= -950) {
    return { en: 'Mile End & Outremont', fr: 'Mile End et Outremont' };
  }
  if (x > -600 && x < 1150 && z > 1400 && z < 2850) {
    return { en: 'Lachine Canal · Griffintown', fr: 'Canal de Lachine · Griffintown' };
  }
  if (z >= 1100 && x < 600) {
    return { en: 'Lachine Canal · Griffintown', fr: 'Canal de Lachine · Griffintown' };
  }
  return { en: 'Downtown · Ville-Marie', fr: 'Centre-ville · Ville-Marie' };
}

/**
 * Wraps any radian angle (including arbitrarily wound positive or negative values)
 * into [-pi, pi). Returns 0 for non-finite inputs.
 */
export function normalizeAngleRad(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const twoPi = Math.PI * 2;
  const wrapped = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped === 0 ? 0 : wrapped;
}
