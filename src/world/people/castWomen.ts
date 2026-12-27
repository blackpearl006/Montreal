import type { CastMemberDef } from './castRegistry';

const NAVY = 0x26314a;
const CHAR = 0x3b3f46;
const BLK = 0x222328;
const CAMEL = 0xbc9160;
const OLIVE = 0x5a5d42;
const DEN = 0x475970;
const DEN2 = 0x73869c;
const DEN3 = 0x2d333d;
const STONE = 0xc3b69b;
const BURG = 0x6f2632;
const FOREST = 0x2f483a;
const WHITE = 0xf0efe9;
const CREAM = 0xe5dbc4;
const GREY = 0x898d93;
const MUST = 0xc38b29;
const RUST = 0x9f4b2c;
const PINK = 0xd6a2a5;
const TAN = 0x915c35;
const BRN = 0x4c3221;

export const CAST_WOMEN: readonly CastMemberDef[] = [
  {
    id: 'trench_woman',
    file: 'trench_woman.json',
    as: 'ped_woman',
    gender: 'woman',
    speedRange: [1.12, 1.48],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'walk',
    baseSkinHex: 0xe8bea4,
    colourways: [
      { hair: 0xb46338, top: BLK, jacket: 0xcab28e, shoes: BLK, acc2: BLK },
      { hair: 0x664129, top: WHITE, jacket: 0x444a5a, shoes: BRN, acc2: 0x353032 },
      { hair: 0xa47f50, top: NAVY, jacket: 0x978666, shoes: TAN, acc2: BLK },
      { hair: 0x452f22, top: CREAM, jacket: 0x7c3e35, shoes: BLK, acc2: 0x312d36 },
    ],
  },
  {
    id: 'biker_woman',
    file: 'biker_woman.json',
    as: 'ped_young',
    gender: 'woman',
    speedRange: [1.22, 1.58],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'brisk',
    baseSkinHex: 0xe6bca2,
    smoothSlot: 4,
    colourways: [
      { hair: 0xe6d0a6, top: WHITE, jacket: 0x2b2c30, bottom: BLK, shoes: BLK, acc: BLK },
      { hair: 0xc4728a, top: BLK, jacket: 0x2b2c30, bottom: DEN3, shoes: BLK, acc: BURG },
      { hair: 0x563c2c, top: GREY, jacket: 0x663826, bottom: DEN, shoes: BRN, acc: BRN },
    ],
  },
  {
    id: 'boss_woman',
    file: 'boss_woman.json',
    as: 'ped_city',
    gender: 'woman',
    speedRange: [1.24, 1.55],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'brisk',
    baseSkinHex: 0xdba98c,
    colourways: [
      { hair: 0xd6b47e, top: WHITE, jacket: 0x303238, bottom: 0x36383e, shoes: BLK, acc: TAN },
      { hair: 0xac8656, top: BLK, jacket: 0xd0c4b0, bottom: BLK, shoes: BLK, acc: BLK },
      { hair: 0x845636, top: CREAM, jacket: 0x4a5974, bottom: NAVY, shoes: BRN, acc: BURG },
    ],
  },
  {
    id: 'puffer_woman',
    file: 'puffer_woman.json',
    as: 'ped_young',
    gender: 'woman',
    speedRange: [1.14, 1.46],
    canCarry: ['cup', 'phone', 'none'],
    gaitStyle: 'casual',
    baseSkinHex: 0xa87553,
    smoothSlot: 4,
    colourways: [
      { hair: 0x35251d, top: BLK, jacket: 0x2e3035, bottom: BLK, shoes: WHITE },
      { hair: 0x442c20, top: GREY, jacket: 0x877968, bottom: BLK, shoes: 0xd6d0c2 },
      { hair: 0x2a1e18, top: WHITE, jacket: NAVY, bottom: CHAR, shoes: WHITE },
      { hair: 0x63402a, top: BLK, jacket: 0x6d424c, bottom: BLK, shoes: BLK },
      { hair: 0x35251d, top: BLK, jacket: 0x4a5e4f, bottom: BLK, shoes: WHITE },
    ],
  },
  {
    id: 'runner_woman',
    file: 'runner_woman.json',
    as: 'ped_young',
    gender: 'woman',
    speedRange: [2.45, 3.25],
    canCarry: ['phone', 'none'],
    gaitStyle: 'jog',
    baseSkinHex: 0xdba588,
    smoothSlot: 4,
    colourways: [
      { hair: 0xbf955a, jacket: 0xd66674, bottom: BLK, shoes: WHITE, acc: BLK },
      { hair: 0x553825, jacket: 0x52a294, bottom: 0x30333a, shoes: 0xdf4c86, acc: WHITE },
      { hair: 0x844626, jacket: BLK, bottom: 0x4c3c5a, shoes: 0xd6cf38, acc: BLK },
    ],
  },
  {
    id: 'shopper_woman',
    file: 'shopper_woman.json',
    as: 'ped_woman',
    gender: 'woman',
    speedRange: [1.05, 1.38],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'casual',
    baseSkinHex: 0x5e3d2c,
    darkBakedSkin: true,
    colourways: [
      { hair: 0x261c18, top: BLK, jacket: 0xbf9f78, bottom: 0x7a303d, shoes: BLK, acc: BLK, acc2: BLK },
      { hair: 0x261c18, top: CREAM, jacket: 0x7c8796, bottom: 0x405d79, shoes: BRN, acc: TAN, acc2: 0x352c2e },
      { hair: 0x33221a, top: MUST, jacket: 0x58766c, bottom: 0xad8d54, shoes: TAN, acc: CREAM, acc2: BRN },
    ],
  },
  {
    id: 'student_f',
    file: 'student_f.json',
    as: 'ped_young',
    gender: 'woman',
    speedRange: [1.18, 1.56],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'brisk',
    baseSkinHex: 0xdcab8c,
    smoothSlot: 4,
    colourways: [
      { hair: 0x442e20, top: GREY, jacket: MUST, bottom: DEN, shoes: WHITE, acc: NAVY },
      { hair: 0x2b1e19, top: PINK, jacket: BLK, bottom: DEN2, shoes: WHITE, acc: 0x729383 },
      { hair: 0x825530, top: WHITE, jacket: 0x798fa6, bottom: BLK, shoes: 0xd6d0c2, acc: BURG },
      { hair: 0x662832, top: BLK, jacket: OLIVE, bottom: DEN, shoes: WHITE, acc: MUST },
    ],
  },
  {
    id: 'office_woman',
    file: 'office_woman.json',
    as: 'ped_woman',
    gender: 'woman',
    speedRange: [1.2, 1.52],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'walk',
    baseSkinHex: 0xe0b095,
    colourways: [
      { hair: 0x734b31, top: CREAM, jacket: CAMEL, bottom: BLK, shoes: 0x261f1c, acc: 0x9a3736, acc2: TAN },
      { hair: 0x34241a, top: GREY, jacket: 0x545d6e, bottom: DEN3, shoes: BRN, acc: CREAM, acc2: BLK },
      { hair: 0xb28855, top: WHITE, jacket: BURG, bottom: BLK, shoes: BLK, acc: GREY, acc2: BRN },
      { hair: 0x844426, top: CREAM, jacket: FOREST, bottom: STONE, shoes: TAN, acc: RUST, acc2: TAN },
    ],
  },
  {
    id: 'hijab_woman',
    file: 'hijab_woman.json',
    as: 'ped_woman',
    gender: 'woman',
    speedRange: [1.1, 1.44],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'walk',
    baseSkinHex: 0xcf9a78,
    colourways: [
      { top: BLK, jacket: 0x464a56, bottom: BLK, shoes: BLK, acc: 0xc9a79d, acc2: BLK },
      { top: CREAM, jacket: 0x987d5e, bottom: BRN, shoes: BRN, acc: CREAM, acc2: TAN },
      { top: BLK, jacket: BLK, bottom: BLK, shoes: BLK, acc: 0x4a666f, acc2: BURG },
      { top: NAVY, jacket: NAVY, bottom: DEN3, shoes: BLK, acc: 0x8c97a6, acc2: BRN },
    ],
  },
  {
    id: 'tourist_woman',
    file: 'tourist_woman.json',
    as: 'ped_woman',
    gender: 'woman',
    speedRange: [0.98, 1.32],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'casual',
    baseSkinHex: 0xe2b394,
    colourways: [
      { hair: 0x2b231f, top: WHITE, jacket: DEN2, bottom: STONE, shoes: WHITE, acc: TAN },
      { hair: 0x462d21, top: 0xedd5c5, jacket: DEN, bottom: WHITE, shoes: 0xd6d0c2, acc: BLK },
      { hair: 0x643c25, top: WHITE, jacket: 0x96a5b2, bottom: BLK, shoes: BLK, acc: MUST },
    ],
  },
];
