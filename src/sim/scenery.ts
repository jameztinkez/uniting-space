import { type Vec3, add, dot, normalize, scale, vec } from './math';
import type { Ground, GroundDef } from './ground';
import { createRng } from './rng';
import type { Theme } from './themes';

/** Scenery is made for one square of land at a time, this many metres wide. */
export const PLOT = 800;
/** Trees or rocks tried for in each. */
const TRIES = 150;
/** Plots kept in memory. More than are ever drawn at once. */
const KEPT = 600;
/** Nothing stands taller than this, so ships any higher need not look. */
const TALLEST = 125;
/** Room a ship needs beside a trunk or a rock. */
const ROOM = 8;

export type Tint = [number, number, number];

/** A tree, spire, boulder or part of something built: a cone standing up, perhaps with its point cut off, perhaps leaning. */
export interface Prop {
  /** Its foot, a little under the ground. */
  foot: Vec3;
  wide: number;
  tall: number;
  /** How wide its top is, as a share of its foot, and how far that leans over. */
  top: number;
  lean: number;
  /** The same, the other way. Without it, a little of the first. */
  leanZ?: number;
  /** How far it is turned round, in radians. */
  turn?: number;
  tree: boolean;
  /** From 0 to 1, for small differences in colour. */
  shade: number;
  /** For anything that is not the colour of the trees and rocks around it. Above 1 it shines. */
  tint?: Tint;
  /** How many sides it has, if not five. */
  sides?: number;
  /** Drawn as this many steps instead of a smooth slope. */
  steps?: number;
}

export type Scenery = (px: number, pz: number) => Prop[];

/** Slow changes over the land: how wet it is, from 0 to 1. */
export const damp = (x: number, z: number): number =>
  0.5 + 0.25 * Math.sin(x / 1130 + 1.7 * Math.sin(z / 1710)) + 0.25 * Math.sin(z / 890 + 1.3 * Math.sin(x / 2030 + 2));

/** Plots with something built or grown on them that belongs to the theme, out of one. */
const LANDMARKED = 0.55;

export type Part = Omit<Prop, 'foot' | 'top' | 'lean' | 'tree' | 'shade'> & { x?: number; y?: number; z?: number; top?: number; lean?: number; tree?: boolean };

const [MARBLE, GOLD, WHITE, RED]: Tint[] = [[0.86, 0.82, 0.74], [1.05, 0.72, 0.2], [0.95, 0.93, 0.88], [0.62, 0.16, 0.1]];
const FLAGS: Tint[] = [[0.2, 0.42, 0.85], [0.95, 0.95, 0.95], [0.85, 0.2, 0.14], [0.2, 0.6, 0.26], [0.95, 0.75, 0.15]];

/** What people of each theme leave about the land. Everything is beside the middle of the plot, in metres. */
export const WORKS: Record<Theme, (roll: () => number) => Part[]> = {
  ice: (roll) => Array.from({ length: 5 }, (_, i) => ({
    x: Math.cos(i * 1.9) * i * 9, z: Math.sin(i * 1.9) * i * 9, wide: 8 + roll() * 8, tall: 40 + roll() * 75, lean: (roll() - 0.5) * 50, sides: 6,
    tint: i % 2 ? [0.5, 0.85, 1.1] : [0.72, 0.74, 1.1],
  })),
  fire: (roll) => Array.from({ length: 4 }, (_, i) => {
    const [x, z, tall] = [Math.cos(i * 2.2) * i * 22, Math.sin(i * 2.2) * i * 22, 34 + roll() * 60];
    return [
      { x, z, wide: 17, tall, top: 0.34, tint: [0.16, 0.12, 0.11] as Tint, sides: 7 },
      { x, z, y: tall - 6, wide: 5.4, tall: 12 + roll() * 12, tint: [2.6, 0.9, 0.2] as Tint },
    ];
  }).flat(),
  cloud: (roll) => Array.from({ length: 4 }, (_, i) => {
    const [x, z, tall] = [Math.cos(i * 2) * i * 26, Math.sin(i * 2) * i * 26, 45 + roll() * 55];
    return [
      { x, z, wide: 13, tall, top: 0.8, tint: [0.66, 0.6, 0.6] as Tint, sides: 7 },
      { x, z, y: tall - 4, wide: 15, tall: 12, top: 0.4, tint: [0.42, 0.62, 0.36] as Tint, tree: true },
      { x: x + 4, z, y: tall + 4, wide: 6, tall: 14, tint: [0.95, 0.62, 0.74] as Tint, tree: true },
    ];
  }).flat(),
  forest: (roll) => Array.from({ length: 4 }, (_, i) => {
    const [x, z, tall] = [Math.cos(i * 1.8) * i * 24, Math.sin(i * 1.8) * i * 24, 78 + roll() * 40];
    const leaf: Tint = [0.1 + roll() * 0.12, 0.26 + roll() * 0.14, 0.09];
    return [
      { x, z, wide: 5.5, tall, top: 0.4, tint: [0.3, 0.2, 0.13] as Tint, tree: true },
      ...[0.32, 0.52, 0.72].map((up, n) => ({ x, z, y: tall * up, wide: 25 - n * 6, tall: 34 - n * 4, tint: leaf, tree: true, sides: 7 })),
    ];
  }).flat(),
  // A white dome on its terraces, with a gold spire, and poles of coloured flags round it.
  buddhist: () => [
    { wide: 40, tall: 9, top: 0.86, tint: [0.7, 0.62, 0.5], sides: 4, steps: 2 },
    { y: 9, wide: 26, tall: 5, top: 0.96, tint: MARBLE!, sides: 12 }, { y: 14, wide: 23, tall: 13, top: 0.86, tint: WHITE!, sides: 12 },
    { y: 27, wide: 19.8, tall: 10, top: 0.42, tint: WHITE!, sides: 12 }, { y: 37, wide: 6, tall: 7, top: 1, tint: GOLD!, sides: 4 }, { y: 44, wide: 6, tall: 24, tint: GOLD!, sides: 8 },
    ...Array.from({ length: 10 }, (_, i) => ({ x: Math.sin(i * 0.628) * 66, z: Math.cos(i * 0.628) * 66, wide: 1.3, tall: 26, top: 0.9, tint: FLAGS[i % 5]! })),
  ],
  // A stepped pyramid with a painted house on top, and two carved stones before it.
  maya: (roll) => {
    const tall = 38 + roll() * 22;
    return [
      { wide: 50, tall, top: 0.3, tint: [0.66, 0.6, 0.47], sides: 4, steps: 7 }, { y: tall, wide: 12, tall: 11, top: 0.92, tint: RED!, sides: 4 },
      { y: tall + 11, wide: 9, tall: 12, top: 0.8, tint: [0.76, 0.7, 0.56], sides: 4 },
      ...[-22, 22].map((x) => ({ x, z: 72, wide: 5, tall: 17, top: 0.85, tint: [0.4, 0.62, 0.5] as Tint, sides: 4 })),
    ];
  },
  // Two rows of columns, some of them broken, leading to an obelisk.
  roman: (roll) => [
    ...Array.from({ length: 12 }, (_, i) => {
      const [x, z, whole] = [i % 2 ? 24 : -24, (Math.floor(i / 2) - 2.5) * 24, roll() < 0.72];
      const tall = whole ? 32 : 7 + roll() * 16;
      return [{ x, z, wide: 3.4, tall, top: 0.84, tint: MARBLE!, sides: 8 }, ...(whole ? [{ x, z, y: tall, wide: 4.6, tall: 3, top: 1, tint: MARBLE!, sides: 4 }] : [])];
    }).flat(),
    { z: -98, wide: 12, tall: 8, top: 0.8, tint: MARBLE!, sides: 4, steps: 2 }, { z: -98, y: 8, wide: 5, tall: 52, top: 0.6, tint: [0.7, 0.42, 0.34], sides: 4 },
    { z: -98, y: 60, wide: 3, tall: 6, tint: GOLD!, sides: 4 },
  ],
  // A homestead: a water tower, two cabins, a fence and a fire that somebody has left burning.
  frontier: (roll) => {
    const [plank, roof]: Tint[] = [[0.5, 0.36, 0.22], [0.36, 0.22, 0.16]];
    return [
      ...[[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([x, z]) => ({ x: x!, z: z!, wide: 1.6, tall: 32, top: 0.9, tint: plank!, sides: 4 })),
      { y: 31, wide: 14, tall: 20, top: 1, tint: [0.6, 0.42, 0.26], sides: 10 }, { y: 51, wide: 16, tall: 9, tint: roof!, sides: 10 },
      ...[[52, 14], [44, -44]].flatMap(([x, z]) => [
        { x: x!, z: z!, wide: 15, tall: 14 + roll() * 6, top: 1, tint: plank!, sides: 4 }, { x: x!, z: z!, y: 14, wide: 20, tall: 16, tint: roof!, sides: 4 },
      ]),
      ...Array.from({ length: 12 }, (_, i) => ({ x: Math.sin(i * 0.4) * 88, z: Math.cos(i * 0.4) * 88, wide: 1.3, tall: 9, top: 0.9, tint: plank!, sides: 4 })),
      { x: 8, z: 48, wide: 3.4, tall: 8, tint: [2.4, 1, 0.25] },
    ];
  },
  // A small lighthouse in red and white, and huts on legs.
  harbour: (roll) => {
    const wall: Tint = [0.95, 0.93, 0.88];
    return [
      ...Array.from({ length: 5 }, (_, i) => ({ y: i * 13, wide: 11 - i * 1.1, tall: 13, top: (9.9 - i * 1.1) / (11 - i * 1.1), tint: i % 2 ? [0.72, 0.16, 0.13] as Tint : wall, sides: 10 })),
      { y: 65, wide: 8, tall: 2, top: 1, tint: [0.3, 0.32, 0.36], sides: 10 }, { y: 67, wide: 4.2, tall: 8, top: 1, tint: [2.4, 2, 1.1], sides: 8 },
      { y: 75, wide: 6.4, tall: 7, tint: [0.72, 0.16, 0.13], sides: 10 },
      ...Array.from({ length: 4 }, (_, i) => {
        const [x, z] = [Math.sin(i * 1.3 + 0.6) * 58, Math.cos(i * 1.3 + 0.6) * 58];
        const paint: Tint = ([[0.3, 0.52, 0.62], [0.86, 0.74, 0.42], [0.74, 0.4, 0.34], [0.84, 0.86, 0.84]] as Tint[])[Math.floor(roll() * 4)]!;
        return [
          { x, z, wide: 5, tall: 9, top: 1, tint: [0.36, 0.28, 0.22] as Tint, sides: 4 }, { x, z, y: 9, wide: 11, tall: 11, top: 1, tint: paint, sides: 4 },
          { x, z, y: 20, wide: 14, tall: 10, tint: [0.34, 0.36, 0.4] as Tint, sides: 4 },
        ];
      }).flat(),
    ];
  },
  // A smooth pyramid with a gold point, at the end of a road of obelisks.
  egyptian: (roll) => {
    const [stone, tall]: [Tint, number] = [[0.84, 0.7, 0.46], 52 + roll() * 28];
    return [
      { wide: 52, tall: tall * 0.86, top: 0.14, tint: stone, sides: 4 }, { y: tall * 0.86, wide: 7.3, tall: tall * 0.14, tint: GOLD!, sides: 4 },
      ...[92, 128, 164].flatMap((z) => [-20, 20].flatMap((x) => [
        { x, z, wide: 4.2, tall: 34, top: 0.68, tint: [0.72, 0.5, 0.38] as Tint, sides: 4 }, { x, z, y: 34, wide: 2.9, tall: 5, tint: GOLD!, sides: 4 },
      ])),
    ];
  },
  // Dark towers ringed with coloured light.
  neon: (roll) => Array.from({ length: 5 }, (_, i) => {
    const [x, z, tall] = [Math.cos(i * 1.7) * i * 17, Math.sin(i * 1.7) * i * 17, 34 + roll() * 62];
    const light = ([[2.4, 0.3, 1.5], [0.2, 1.9, 2.4], [2.3, 1.9, 0.3], [0.9, 0.5, 2.5]] as Tint[])[Math.floor(roll() * 4)]!;
    return [
      { x, z, wide: 9, tall, top: 0.86, tint: [0.12, 0.12, 0.2] as Tint, sides: 6 },
      ...[0.35, 0.6, 0.85].map((up) => ({ x, z, y: tall * up, wide: 9.6, tall: 2.6, top: 1, tint: light, sides: 6 })), { x, z, y: tall, wide: 1.5, tall: 14, tint: light, sides: 4 },
    ];
  }).flat(),
  // Trees as flat as tables, a thatched hut or two, and a tower of earth that ants made.
  safari: (roll) => [
    ...Array.from({ length: 4 }, (_, i) => {
      const [x, z, tall] = [Math.cos(i * 1.7 + 0.5) * (18 + i * 17), Math.sin(i * 1.7 + 0.5) * (18 + i * 17), 27 + roll() * 16];
      const leaf: Tint = [0.32 + roll() * 0.1, 0.4 + roll() * 0.08, 0.14];
      return [
        { x, z, wide: 2.4, tall, top: 0.6, tint: [0.36, 0.26, 0.18] as Tint, tree: true }, { x, z, y: tall - 3, wide: 23, tall: 6, top: 0.72, tint: leaf, tree: true, sides: 9 },
        { x: x + 5, z: z + 3, y: tall + 3, wide: 14, tall: 5, top: 0.6, tint: leaf, tree: true, sides: 9 },
      ];
    }).flat(),
    ...[[-34, 40], [-58, 18]].flatMap(([x, z]) => [
      { x: x!, z: z!, wide: 9, tall: 9, top: 1, tint: [0.62, 0.44, 0.28] as Tint, sides: 10 }, { x: x!, z: z!, y: 8, wide: 14, tall: 14, tint: [0.76, 0.62, 0.34] as Tint, sides: 10 },
    ]),
    { x: 58, z: -52, wide: 9, tall: 22 + roll() * 12, top: 0.25, lean: 4, tint: [0.56, 0.32, 0.2], sides: 7 },
  ],
  // White blocks and drums, all the same distance apart, that light up for nobody.
  machine: () => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => {
    const [x, z, tall] = [i * 38, j * 38, 18 + ((i + j + 4) % 3) * 16];
    return [
      { x, z, wide: 11, tall, top: 1, tint: [0.86, 0.9, 0.93] as Tint, sides: (i + j) % 2 ? 16 : 4 },
      { x, z, y: tall, wide: 11.4, tall: 1.6, top: 1, tint: [0.3, 1.7, 2.3] as Tint, sides: (i + j) % 2 ? 16 : 4 },
    ];
  })),
  // Ribs that nobody has asked about, and something round that breathes.
  living: (roll) => [
    ...[-1, 1].flatMap((s) => [-2, -1, 0, 1, 2].map((i) => ({ x: s * 30, z: i * 24, wide: 5, tall: 58 - Math.abs(i) * 9, top: 0.12, lean: -s * 9, tint: [0.93, 0.87, 0.78] as Tint, sides: 9 }))),
    { wide: 15, tall: 13, top: 0.6, tint: [0.74, 0.26, 0.3], sides: 14 }, { y: 13, wide: 9, tall: 6 + roll() * 6, top: 0.3, tint: [0.9, 0.42, 0.42], sides: 14 },
  ],
  // A castle of coloured bricks, and skittles standing in a row.
  toy: (roll) => {
    const bright: Tint[] = [[0.86, 0.16, 0.12], [0.12, 0.36, 0.82], [0.95, 0.76, 0.1], [0.12, 0.6, 0.26]];
    return [
      ...[[-26, -26], [26, -26], [-26, 26], [26, 26]].flatMap(([x, z], i) => [0, 1, 2].map((n) => ({ x: x!, z: z!, y: n * 15, wide: 10, tall: 15, top: 1, tint: bright[(i + n) % 4]!, sides: 4 }))
        .concat([{ x: x!, z: z!, y: 45, wide: 13, tall: 18, top: 0, tint: bright[(i + 3) % 4]!, sides: 12 }])),
      { wide: 22, tall: 26, top: 1, tint: bright[Math.floor(roll() * 4)]!, sides: 4 },
      ...Array.from({ length: 6 }, (_, i) => ({ x: -50 + i * 20, z: 74, wide: 4.6, tall: 17, top: 0.35, tint: i % 2 ? [0.95, 0.93, 0.88] as Tint : bright[0]!, sides: 12 })),
    ];
  },
  // A pitch with nobody on it: a goal at each end, a floodlight in each corner, and somewhere to stand in the rain.
  football: (roll) => {
    const [post, steel, light, seat]: Tint[] = [[0.98, 0.98, 0.96], [0.5, 0.54, 0.58], [2.2, 2.1, 1.7], roll() < 0.5 ? [0.8, 0.1, 0.12] : [0.1, 0.28, 0.72]];
    return [
      // The posts are tall, and the bar is a row of short ones.
      ...[-62, 62].flatMap((z) => [...[-13, 13].map((x) => ({ x, z, wide: 1.3, tall: 17, top: 1, tint: post!, sides: 8 })),
        ...Array.from({ length: 9 }, (_, i) => ({ x: (i - 4) * 3.2, z, y: 16, wide: 2.3, tall: 1.6, top: 1, tint: post!, sides: 4 }))]),
      ...[-46, 46].flatMap((x) => [-70, 70].flatMap((z) => [{ x, z, wide: 1.8, tall: 58, top: 0.6, tint: steel!, sides: 6 }, { x, z, y: 56, wide: 8, tall: 9, top: 1, tint: light!, sides: 4 }])),
      ...[-30, -10, 10, 30].flatMap((z) => [{ x: 56, z, wide: 13, tall: 7, top: 1, tint: seat!, sides: 4 }, { x: 66, z, wide: 13, tall: 14, top: 1, tint: seat!, sides: 4 }]),
      { y: 0.5, wide: 3, tall: 5, top: 0.7, tint: post!, sides: 12 },
    ];
  },
  // Flat rocks to lie on, a tree to lie under, and a stone lion on a block.
  // A small temple with a curved tower, lamps along the way to it, and heaps of marigolds.
  hindu: (roll) => {
    const [stone, gold, saffron]: Tint[] = [[0.86, 0.7, 0.5], [1.15, 0.78, 0.22], [1.1, 0.52, 0.1]];
    return [
      { wide: 44, tall: 5, top: 0.96, tint: stone!, sides: 4 }, { y: 5, wide: 26, tall: 15, top: 0.96, tint: stone!, sides: 4 },
      ...[0, 1, 2, 3].map((i) => ({ y: 20 + i * 8, wide: 25 - i * 3.6 - i * i * 0.7, tall: 9, top: 0.8 - i * 0.05, tint: stone!, sides: 12 })),
      { y: 51, wide: 11, tall: 5, top: 0.7, tint: gold!, sides: 12 }, { y: 55, wide: 4, tall: 12 + roll() * 4, top: 0, tint: gold!, sides: 8 },
      ...[0, 1, 2].flatMap((i) => [-1, 1].flatMap((s) => [
        { x: s * 15, z: 36 + i * 20, wide: 2, tall: 13, top: 0.7, tint: stone!, sides: 8 }, { x: s * 15, z: 36 + i * 20, y: 13, wide: 4, tall: 4, top: 0.2, tint: [2.2, 1.5, 0.5] as Tint, sides: 8 },
      ])),
      ...[[-32, 8], [31, -12], [-26, -28]].map(([x, z]) => ({ x: x!, z: z!, wide: 11, tall: 5 + roll() * 3, top: 0.25, tint: saffron!, sides: 9 })),
    ];
  },
  lions: (roll) => {
    const [rock, gold, mane]: Tint[] = [[0.66, 0.46, 0.28], [0.8, 0.58, 0.26], [0.45, 0.24, 0.1]];
    return [
      ...[[-40, 26, 34], [34, -34, 26]].flatMap(([x, z, wide]) => [
        { x: x!, z: z!, wide: wide!, tall: 7 + roll() * 4, top: 0.84, tint: rock!, sides: 8 }, { x: x! + 3, z: z! - 2, y: 6, wide: wide! * 0.66, tall: 7 + roll() * 5, top: 0.86, tint: rock!, sides: 7 },
      ]),
      { x: -30, z: -40, wide: 2.6, tall: 30, top: 0.6, tint: [0.36, 0.26, 0.18] as Tint, tree: true }, { x: -30, z: -40, y: 27, wide: 28, tall: 7, top: 0.72, tint: [0.42, 0.44, 0.15] as Tint, tree: true, sides: 9 },
      { x: 36, z: 34, wide: 22, tall: 12, top: 0.92, tint: rock!, sides: 4 }, { x: 36, z: 34, y: 12, wide: 11, tall: 14, top: 0.8, tint: gold!, sides: 8 },
      { x: 36, z: 34, y: 23, wide: 17, tall: 13, top: 0.8, tint: mane!, sides: 9 }, { x: 36, z: 39, y: 25, wide: 9, tall: 9, top: 0.9, tint: gold!, sides: 8 },
    ];
  },
  // Scratching posts, and wool that has been played with.
  cats: (roll) => {
    const [white, black, rope]: Tint[] = [[0.95, 0.95, 0.94], [0.06, 0.06, 0.07], [0.6, 0.58, 0.54]];
    return [[-34, 10], [6, -20], [40, 24]].flatMap(([x, z], i) => {
      const tall = 26 + roll() * 34;
      return [{ x: x!, z: z!, wide: 13, tall: 4, top: 1, tint: black!, sides: 4 }, { x: x!, z: z!, y: 3, wide: 4, tall, top: 1, tint: rope!, sides: 12 },
        { x: x!, z: z!, y: 3 + tall, wide: 11, tall: 3, top: 1, tint: i % 2 ? black! : white!, sides: 12 }];
    });
  },
  // A chapel with a tall spire and its windows lit, and what is left of an older one.
  gothic: (roll) => {
    const [stone, slate, window]: Tint[] = [[0.52, 0.49, 0.56], [0.24, 0.24, 0.33], [2.1, 1.35, 0.6]];
    return [
      ...[0, -18, -36].flatMap((z) => [{ z, wide: 12, tall: 24, top: 1, tint: stone!, sides: 4 }, { z, y: 24, wide: 13, tall: 18, top: 0.1, tint: slate!, sides: 4 }]),
      { z: 20, wide: 11, tall: 48, top: 0.94, tint: stone!, sides: 4 }, { z: 20, y: 30, wide: 11, tall: 9, top: 1, tint: window!, sides: 4 }, { z: 20, y: 48, wide: 11.5, tall: 50, tint: slate!, sides: 4 },
      ...[-10, 10].flatMap((x) => [10, 30].map((z) => ({ x, z, y: 46, wide: 2.6, tall: 17, tint: stone!, sides: 4 }))),
      ...Array.from({ length: 8 }, (_, i) => ({ x: i % 2 ? 72 : 52, z: (Math.floor(i / 2) - 1.5) * 24, wide: 3, tall: 10 + roll() * 24, top: 0.7, tint: stone!, sides: 6 })),
    ];
  },
};

/** Metres between the lamps on the way from one sight to the next. */
const LAMPS = 230;
const LAMP_LIGHT: Partial<Record<Theme, Tint>> = { ice: [0.5, 1.7, 2.4], neon: [2.3, 0.3, 1.6], machine: [0.3, 1.8, 2.4], forest: [1.4, 2.1, 0.6], cloud: [2.3, 1.3, 1.7], maya: [0.5, 2.1, 1.6], living: [2.3, 0.8, 0.7] };

/** Lamps on poles, all the way round everything there is to see. Over water they stand in it. */
const lamps = ({ trail, theme, pads }: GroundDef, height: Ground['height'], px: number, pz: number): Prop[] => {
  const light: Tint = (theme && LAMP_LIGHT[theme]) ?? [2.5, 1.6, 0.6];
  const props: Prop[] = [];
  for (let i = 1; i < trail.length; i++) {
    const [[ax, az], [bx, bz]] = [trail[i - 1]!, trail[i]!];
    const [dx, dz] = [bx - ax, bz - az];
    const count = Math.floor(Math.hypot(dx, dz) / LAMPS);
    for (let n = 1; n < count; n++) {
      const [x, z] = [ax + (dx * n) / count, az + (dz * n) / count];
      if (Math.floor(x / PLOT) !== px || Math.floor(z / PLOT) !== pz || pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius)) continue;
      const foot = vec(x, Math.max(0, height(x, z)) - 4, z);
      props.push({ foot, wide: 1.5, tall: 30, top: 0.8, lean: 0, tree: false, shade: 0.5, tint: [0.3, 0.27, 0.25], sides: 5 }, { foot: vec(x, foot.y + 29, z), wide: 4.4, tall: 8, top: 0.7, lean: 0, tree: false, shade: 0.5, tint: light, sides: 6 });
    }
  }
  return props;
};

const works = ({ theme, seed, pads }: GroundDef, height: Ground['height'], px: number, pz: number): Prop[] => {
  if (!theme) return [];
  const roll = createRng(seed ^ Math.imul(px + 911, 83_492_791) ^ Math.imul(pz - 377, 29_986_577));
  if (roll() > LANDMARKED) return [];
  const [x, z] = [(px + 0.2 + roll() * 0.6) * PLOT, (pz + 0.2 + roll() * 0.6) * PLOT];
  const h = height(x, z);
  if (h < 14 || pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius * 1.5 + 100)) return [];
  if ([-60, 60].some((d) => Math.abs(height(x + d, z) - h) > 26 || Math.abs(height(x, z + d) - h) > 26)) return [];
  // Nothing is built out in the water.
  const isDry = ({ x: dx = 0, z: dz = 0 }: Part): boolean => height(x + dx, z + dz) > 9;
  return WORKS[theme](roll).filter(isDry).map(({ x: dx = 0, y = 0, z: dz = 0, top = 0, lean = 0, tree = false, ...part }) => {
    // What stands on the ground goes down into it, as the ground is not quite flat.
    const sunk = y === 0 ? 5 : 0;
    const foot = vec(x + dx, height(x + dx, z + dz) + y - sunk, z + dz);
    return { ...part, foot, tall: part.tall + sunk, top, lean, tree, shade: 0.5 };
  });
};

const plant = ({ kind, rows, seed, pads, theme }: GroundDef, height: Ground['height'], px: number, pz: number): Prop[] => {
  const props: Prop[] = [];
  const green = kind === 'terran' || kind === 'cloud';
  const roll = createRng(seed ^ Math.imul(px, 73_856_093) ^ Math.imul(pz, 19_349_663));
  for (let n = 0; n < TRIES; n++) {
    const [a, b, c, d] = [roll(), roll(), roll(), roll()];
    // An orchard is planted in lines. Everything else grows where it likes.
    const x = (px + (rows ? (Math.floor(n / 25) + 0.5) / 6 : a)) * PLOT;
    const z = (pz + (rows ? ((n % 25) + 0.5) / 25 : b)) * PLOT;
    if (green ? !rows && damp(x, z) < (theme === 'forest' ? 0.12 : 0.35) + c * 0.4 : c > (kind === 'ice' ? 0.22 : 0.28)) continue;
    if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius * 1.15)) continue;
    const h = height(x, z);
    if (h < 9 || (kind === 'terran' && h > 760)) continue;
    const steep = Math.hypot(height(x + 10, z) - h, height(x, z + 10) - h) / 10;
    if (steep > (green ? 0.5 : 0.9)) continue;
    const stand = (wide: number, tall: number, top: number, lean: number): void => void props.push({ foot: vec(x, h - 3, z), wide, tall, top, lean, tree: green, shade: a });
    if (green) {
      // Forests grow tall, and the trees along Roman roads grow thin.
      const tall = rows ? 24 : theme === 'forest' ? 24 + d * d * 46 : theme === 'roman' ? 20 + d * 16 : 15 + d * 17;
      stand(tall * (theme === 'roman' ? 0.15 : 0.3), tall, 0, 0);
    } else if (kind === 'desert') stand(8 + d * 16, 18 + d * d * 95, 0.45, (a - 0.5) * 12);
    else if (kind === 'ice') stand(5 + d * 9, 22 + d * d * 80, 0, (a - 0.5) * 36);
    else stand(9 + d * 12, 14 + d * 60, 0.8, 0);
  }
  return props;
};

/** What stands on each plot of land. The same every time, for drawing as well as for flying into. */
export const createScenery = (def: GroundDef, height: Ground['height']): Scenery => {
  const plots = new Map<string, Prop[]>();
  return (px, pz) => {
    const key = `${px},${pz}`;
    let props = plots.get(key);
    if (!props) {
      props = [...works(def, height, px, pz), ...lamps(def, height, px, pz), ...plant(def, height, px, pz)];
      plots.set(key, props);
      if (plots.size > KEPT) plots.delete(plots.keys().next().value!);
    }
    return props;
  };
};

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/**
 * Keeps something out of the scenery. A rock turns it aside and takes most of its speed; a treetop throws it up and
 * over, and takes less. Returns how fast it was going into whatever it hit.
 */
export const brush = (ground: Ground, mover: Mover): number => {
  const { x, y, z } = mover.position;
  let worst = 0;
  for (const sight of ground.sights) {
    if (Math.hypot(x - sight.x, z - sight.z) > sight.radius + 60 || y > sight.floor + sight.tall + ROOM) continue;
    for (const prop of sight.props) worst = Math.max(worst, strike(prop, mover));
  }
  if (y > ground.surface(x, z) + TALLEST + ROOM + 60) return worst;
  const reach = 45;
  for (let px = Math.floor((x - reach) / PLOT); px <= Math.floor((x + reach) / PLOT); px++) {
    for (let pz = Math.floor((z - reach) / PLOT); pz <= Math.floor((z + reach) / PLOT); pz++) {
      for (const prop of ground.scenery(px, pz)) worst = Math.max(worst, strike(prop, mover));
    }
  }
  return worst;
};

const strike = ({ foot, wide, tall, top, lean, leanZ = lean * 0.4, tree }: Prop, mover: Mover): number => {
  const { x, y, z } = mover.position;
  const widest = wide * Math.max(1, top) + ROOM;
  if (Math.abs(x - foot.x) > widest + Math.abs(lean) || Math.abs(z - foot.z) > widest + Math.abs(leanZ)) return 0;
  // There is room to fly underneath whatever is held up in the air.
  if (y < foot.y - ROOM) return 0;
  const over = foot.y + tall + ROOM - y;
  if (over <= 0) return 0;
  const up = Math.min(1, Math.max(0, (y - foot.y) / tall));
  const [dx, dz] = [x - foot.x - lean * up, z - foot.z - leanZ * up];
  const range = Math.hypot(dx, dz);
  const deep = wide * (1 + (top - 1) * up) + ROOM - range;
  if (deep <= 0) return 0;
  // Dead centre, the way out is the way in.
  const { velocity } = mover;
  const [sx, sz] = range > 0.01 ? [dx / range, dz / range] : [-velocity.x, -velocity.z];
  const flat = Math.hypot(sx, sz) || 1;
  const [along, rise] = tree ? [0.5, 0.86] : [0.88, 0.47];
  const out = normalize(vec((sx / flat) * along, rise, (sz / flat) * along));
  const inward = Math.max(0, -dot(velocity, out));
  mover.position = add(mover.position, scale(out, Math.min(deep * along, over / rise)));
  mover.velocity = add(velocity, scale(out, inward));
  return inward;
};
