import { CAST_MEN } from './castMen';
import { CAST_WOMEN } from './castWomen';

export type GaitStyle =
  | 'walk'
  | 'brisk'
  | 'jog'
  | 'casual'
  | 'measured'
  | 'neutral'
  | 'neutral_fr'
  | 'rushed'
  | 'old'
  | 'walkingStick'
  | 'handsInPockets'
  | 'onPhoneRight'
  | 'proud'
  | 'depressed'
  | 'strutting'
  | 'elated';
export type CarryProp = 'cup' | 'phone' | 'bag' | 'none';
export type CastArchetype = 'ped_woman' | 'ped_man' | 'ped_young' | 'ped_city';

export interface OutfitPalette {
  hair?: number;
  top?: number;
  jacket?: number;
  bottom?: number;
  shoes?: number;
  acc?: number;
  acc2?: number;
}

export interface CastMemberDef {
  id: string;
  file: string;
  as: CastArchetype;
  gender: 'woman' | 'man';
  speedRange: readonly [number, number];
  colourways: OutfitPalette[];
  canCarry: readonly CarryProp[];
  gaitStyle?: GaitStyle;
  /** Baked skin tone from the staged MakeHuman atlas so tinting stays natural. */
  baseSkinHex: number;
  /** Keep richly baked atlases near their natural tone to prevent upward clipping. */
  darkBakedSkin?: boolean;
  /** Non-woven outer garment slot index (shell, leather, technical sports fabric). */
  smoothSlot?: number;
  /** Optional stride length multiplier. */
  gait?: number;
  /** Optional torso stoop factor. */
  stoop?: number;
}

/**
 * Unified pedestrian cast registry combining women (`castWomen.ts`) and men (`castMen.ts`).
 * Future cast additions only need to append entries to those two files.
 */
export const CAST_REGISTRY: readonly CastMemberDef[] = [...CAST_WOMEN, ...CAST_MEN];

export const CAST_BY_ID: ReadonlyMap<string, CastMemberDef> = new Map(
  CAST_REGISTRY.map((entry) => [entry.id, entry]),
);

export const BODY_IDS: readonly string[] = CAST_REGISTRY.map((entry) => entry.id);

export type BodyId = string;

export function getCastMember(id: string): CastMemberDef | undefined {
  return CAST_BY_ID.get(id);
}

const BLK = 0x222328;
const INK = 0x18191d;
const OBSIDIAN = 0x1d1e22;
const GRAPHITE = 0x2c2e34;

/** Plateau Mont-Royal black-on-black minimalist outfits. */
export const PLATEAU_OUTFITS: readonly OutfitPalette[] = [
  { top: INK, jacket: OBSIDIAN, bottom: INK, shoes: 0x1a1b1f, acc: 0x32343b, acc2: 0x1f2024 },
  { top: BLK, jacket: GRAPHITE, bottom: INK, shoes: 0x202126, acc: 0x56232c, acc2: INK },
  { top: 0x292b31, jacket: INK, bottom: OBSIDIAN, shoes: 0x1c1d21, acc: 0x3a3c42, acc2: 0x242529 },
  { top: OBSIDIAN, jacket: 0x24262c, bottom: BLK, shoes: 0xd8d6d0, acc: 0x2c2e34, acc2: INK },
  { top: 0x34363c, jacket: INK, bottom: INK, shoes: 0x191a1e, acc: 0x444240, acc2: 0x232428 },
];

/** Authentic Montréal skin tones: ~65% fair-to-olive Québécois/European, ~35% diverse Montréalais. */
export const QUEBECOIS_SKINS: readonly number[] = [
  0xf0cbb4,
  0xe8bfa3,
  0xe2b495,
  0xdba98c,
  0xd4a083,
  0xcf9b7d,
  0xc89373,
];

export const DIVERSE_SKINS: readonly number[] = [
  0xc68f68,
  0xbd855d, // Maghrebi / Mediterranean olive-bronze
  0xebd0b0,
  0xe1bf9a, // East Asian warm ivory-to-gold
  0xaf7b52,
  0x8c5b3b, // South Asian warm tan-to-rich brown
  0xc48c60,
  0xa8714a, // Latino golden-olive-to-bronze
  0x6f4832,
  0x5a3927,
  0x462c1e, // Black / Haitian-Montréalais deep brown
];

export const DARK_HAIR_TONES: readonly number[] = [
  0x1c1816,
  0x26201c,
  0x332720,
  0x463224,
  0x161414,
];

export const LIGHT_HAIR_TONES: readonly number[] = [
  0x6e4a30,
  0x8f623c,
  0xb88f58,
  0x9c4d2e,
  0x4f3a2a,
  0xc8ab7a,
];
