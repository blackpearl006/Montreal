/**
 * Authentic Montréal architectural facade style descriptors & colour palettes.
 *
 * Architectural aging & dulling principles adapted from terminum-labs/boris-bikes
 * (`src/facade/lived.js`, `src/facade/layout.js`), licensed under the MIT License
 * (Copyright (c) terminum-labs).
 *
 * All palettes, storey metrics, and district rules are original to Montréal
 * (Plateau-Mont-Royal triplexes, Old Montréal greystone, Saint-Marc limestone,
 * Ville-Marie curtain-wall towers, brownstone, Griffintown lofts).
 */

import type { MontrealFacadeStyle } from './types';

export interface MontrealStyleSpec {
  id: MontrealFacadeStyle;
  shaderKind: number;
  labelEn: string;
  labelFr: string;
  pbrSet: 'brick' | 'greystone' | 'limestone';
  /** Base roughness for the wall material (overridden per-fragment by shader). */
  roughness: number;
  /** Base metalness for the wall material (overridden per-fragment by shader). */
  metalness: number;
  /** IBL environment reflection multiplier. */
  envMapIntensity: number;
  /** Typical storey height in metres. */
  storeyHeightM: number;
  /** Typical window reveal depth in metres. */
  revealDepthM: number;
}

/**
 * The 6 chunk wall styles matching `ArchitecturalMaterialSet.wallMaterials[0..5]`.
 */
export const CHUNK_WALL_STYLES: readonly MontrealStyleSpec[] = [
  {
    id: 'plateau-brick',
    shaderKind: 0,
    labelEn: 'Plateau Red Brick Triplex',
    labelFr: 'Triplex en brique rouge du Plateau',
    pbrSet: 'brick',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 1.05,
    storeyHeightM: 3.25,
    revealDepthM: 0.18,
  },
  {
    id: 'greystone',
    shaderKind: 1,
    labelEn: 'Old Montréal Greystone Ashlar',
    labelFr: 'Pierre grise du Vieux-Montréal',
    pbrSet: 'greystone',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 1.05,
    storeyHeightM: 3.55,
    revealDepthM: 0.26,
  },
  {
    id: 'curtain-glass',
    shaderKind: 2,
    labelEn: 'Downtown Curtain-Wall Glass Tower',
    labelFr: 'Tour vitrée du centre-ville',
    pbrSet: 'limestone',
    roughness: 0.14,
    metalness: 0.25,
    envMapIntensity: 1.55,
    storeyHeightM: 3.75,
    revealDepthM: 0.12,
  },
  {
    id: 'limestone',
    shaderKind: 3,
    labelEn: 'Saint-Marc Limestone Commercial & Condo',
    labelFr: 'Calcaire Saint-Marc commercial',
    pbrSet: 'limestone',
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 1.10,
    storeyHeightM: 3.55,
    revealDepthM: 0.22,
  },
  {
    id: 'brownstone',
    shaderKind: 4,
    labelEn: 'Plateau Brownstone & Terracotta Triplex',
    labelFr: 'Triplex en brique brune du Plateau',
    pbrSet: 'brick',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 1.05,
    storeyHeightM: 3.25,
    revealDepthM: 0.19,
  },
  {
    id: 'charcoal-tower',
    shaderKind: 5,
    labelEn: 'Charcoal Slate & Griffintown Loft Tower',
    labelFr: 'Tour ardoise et lofts modernes',
    pbrSet: 'limestone',
    roughness: 0.26,
    metalness: 0.22,
    envMapIntensity: 1.45,
    storeyHeightM: 3.65,
    revealDepthM: 0.14,
  },
] as const;

export const STOREFRONT_STYLE: MontrealStyleSpec = {
  id: 'storefront',
  shaderKind: 6,
  labelEn: 'Montréal Ground-Floor Retail Storefront',
  labelFr: 'Vitrine commerciale montréalaise',
  pbrSet: 'greystone',
  roughness: 0.35,
  metalness: 0.08,
  envMapIntensity: 1.25,
  storeyHeightM: 4.1,
  revealDepthM: 0.24,
};

export function getStyleSpec(style: MontrealFacadeStyle): MontrealStyleSpec {
  if (style === 'storefront') return STOREFRONT_STYLE;
  const found = CHUNK_WALL_STYLES.find((s) => s.id === style);
  return found ?? CHUNK_WALL_STYLES[1];
}
