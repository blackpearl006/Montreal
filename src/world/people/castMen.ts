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
const SKY = 0xb0c6db;
const TAN = 0x915c35;
const BRN = 0x4c3221;

export const CAST_MEN: readonly CastMemberDef[] = [
  {
    id: 'runner_man',
    file: 'runner_man.json',
    as: 'ped_young',
    gender: 'man',
    speedRange: [2.55, 3.4],
    canCarry: ['phone', 'none'],
    gaitStyle: 'jog',
    baseSkinHex: 0xcf9a7c,
    smoothSlot: 3,
    colourways: [
      { hair: 0x725234, top: 0x3780ac, bottom: BLK, shoes: 0xe66f38, acc2: BLK },
      { hair: 0x35261d, top: 0xd6cf38, bottom: NAVY, shoes: 0x4595ca, acc2: 0x30333a },
      { hair: 0x96754c, top: 0xc44434, bottom: CHAR, shoes: WHITE, acc2: BLK },
    ],
  },
  {
    id: 'student_m',
    file: 'student_m.json',
    as: 'ped_young',
    gender: 'man',
    speedRange: [1.2, 1.6],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'brisk',
    baseSkinHex: 0xd6a583,
    colourways: [
      { hair: 0x28211e, top: WHITE, jacket: OLIVE, bottom: DEN3, shoes: WHITE, acc: BLK, acc2: BLK },
      { hair: 0x28211e, top: RUST, jacket: NAVY, bottom: DEN2, shoes: 0xc6c0b2, acc: GREY, acc2: WHITE },
      { hair: 0x442f22, top: GREY, jacket: BLK, bottom: DEN, shoes: BLK, acc: FOREST, acc2: 0x7a2630 },
      { hair: 0x2a201b, top: SKY, jacket: 0xb39f79, bottom: BLK, shoes: WHITE, acc: NAVY, acc2: BLK },
    ],
  },
  {
    id: 'office_man',
    file: 'office_man.json',
    as: 'ped_city',
    gender: 'man',
    speedRange: [1.22, 1.56],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'walk',
    baseSkinHex: 0xcb987c,
    colourways: [
      { hair: 0x523c2c, top: WHITE, jacket: 0x535760, bottom: 0x444851, shoes: BRN, acc: 0x7a2636 },
      { hair: 0x35261d, top: SKY, jacket: NAVY, bottom: 0x353d4e, shoes: 0x241e1b, acc: 0x31506e },
      { hair: 0x827870, top: WHITE, jacket: CAMEL, bottom: CHAR, shoes: BRN, acc: FOREST },
      { hair: 0x463223, top: CREAM, jacket: 0x645544, bottom: 0x504943, shoes: TAN, acc: MUST },
    ],
  },
  {
    id: 'hoodie_man',
    file: 'hoodie_man.json',
    as: 'ped_young',
    gender: 'man',
    speedRange: [1.14, 1.48],
    canCarry: ['cup', 'phone', 'none'],
    gaitStyle: 'casual',
    baseSkinHex: 0x7d543c,
    darkBakedSkin: true,
    colourways: [
      { hair: 0x221b18, top: GREY, bottom: BLK, shoes: WHITE, acc: BLK },
      { hair: 0x221b18, top: FOREST, bottom: BLK, shoes: WHITE, acc: CREAM },
      { hair: 0x261f1b, top: BURG, bottom: CHAR, shoes: 0xb8b4aa, acc: BLK },
      { hair: 0x221b18, top: CREAM, bottom: OLIVE, shoes: WHITE, acc: NAVY },
    ],
  },
  {
    id: 'bomber_man',
    file: 'bomber_man.json',
    as: 'ped_man',
    gender: 'man',
    speedRange: [1.18, 1.54],
    canCarry: ['cup', 'phone', 'none'],
    gaitStyle: 'walk',
    baseSkinHex: 0xa8754f,
    smoothSlot: 4,
    colourways: [
      { top: WHITE, jacket: OLIVE, bottom: DEN, shoes: WHITE, hair: 0x27201c },
      { top: GREY, jacket: BLK, bottom: DEN3, shoes: BLK, hair: 0x27201c },
      { top: WHITE, jacket: BURG, bottom: BLK, shoes: WHITE, hair: 0x463024 },
      { top: BLK, jacket: NAVY, bottom: DEN2, shoes: 0xb6b2a8, hair: 0x27201c },
    ],
  },
  {
    id: 'tourist_man',
    file: 'tourist_man.json',
    as: 'ped_man',
    gender: 'man',
    speedRange: [1.0, 1.34],
    canCarry: ['cup', 'phone', 'bag'],
    gaitStyle: 'casual',
    baseSkinHex: 0xd4a083,
    smoothSlot: 4,
    colourways: [
      { hair: 0x94867a, top: 0x96b0cc, jacket: 0xac362c, bottom: STONE, shoes: GREY, acc: CHAR, acc2: NAVY },
      { hair: 0xb2aaa2, top: CREAM, jacket: 0x2f5c86, bottom: 0x666052, shoes: BRN, acc: 0x475645, acc2: CREAM },
      { hair: 0x826a4b, top: 0xb4c4a4, jacket: 0x506438, bottom: DEN, shoes: GREY, acc: BLK, acc2: OLIVE },
    ],
  },
];
