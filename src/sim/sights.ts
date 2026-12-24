import type { GroundDef, GroundKind } from './ground';
import { vec } from './math';
import { createRng } from './rng';
import { type Part, type Prop, type Tint, WORKS } from './scenery';
import type { Theme } from './themes';

/** Things far too big to be there, one to a hill, so that there is always somewhere to fly to next. */
interface Design {
  name: string;
  about: string;
  build(roll: () => number): Part[];
}

/** One of them, where it stands on a planet. */
export interface SightDef {
  id: string;
  design: string;
  x: number;
  z: number;
  /** Which way it is turned, in quarters. */
  turn: number;
}

export interface Sight {
  id: string;
  name: string;
  description: string;
  x: number;
  z: number;
  /** The height of the ground it stands on, and of its top above that. */
  floor: number;
  tall: number;
  /** How far it reaches from its middle. */
  radius: number;
  props: Prop[];
}

/** The land is level this far from the middle of each. */
export const SIGHT_ROOM = 330;
/** How many there are on a planet. */
export const SIGHTS = 5;

// Shapes made out of simple ones ---------------------------------------------------------------

const TURN = Math.PI * 2;
const around = <T>(count: number, make: (angle: number, i: number) => T[]): T[] => Array.from({ length: count }, (_, i) => make((i / count) * TURN, i)).flat();
const row = <T>(count: number, make: (i: number) => T[]): T[] => Array.from({ length: count }, (_, i) => make(i)).flat();

const ball = (x: number, y: number, z: number, r: number, tint: Tint, sides = 12, rings = 6): Part[] => row(rings, (i) => {
  const [a, b] = [Math.max(0.12, (i / rings) * Math.PI), Math.min(Math.PI - 0.12, ((i + 1) / rings) * Math.PI)];
  const [low, high] = [Math.cos(a), Math.cos(b)];
  return [{ x, z, y: y - low * r, wide: Math.sin(a) * r, tall: (low - high) * r, top: Math.sin(b) / Math.sin(a), tint, sides }];
});

/** A curve from the ground, up and back down again, wide enough to fly through. */
const arch = (half: number, high: number, thick: number, paint: (t: number) => Tint, count = 17, z = 0): Part[] => row(count, (i) => {
  const at = (n: number): [number, number, number] => { const t = (n / count) * Math.PI; return [Math.cos(t) * half, Math.sin(t) * high, thick * (1.25 - Math.sin(t) * 0.4)]; };
  // Each piece leans from its lower end towards its upper one, and those near the top are wide enough to meet.
  const [a, b] = [at(i), at(i + 1)].sort((p, q) => p[1] - q[1]) as [[number, number, number], [number, number, number]];
  const [across, up] = [b[0] - a[0], b[1] - a[1]];
  const flat = Math.abs(across) > up * 1.4;
  return [flat
    ? { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - thick * 0.8, z, wide: Math.max(thick, Math.abs(across) * 0.62), tall: thick * 1.6, top: 0.96, tint: paint((i + 0.5) / count), sides: 7 }
    : { x: a[0], y: a[1], z, wide: a[2], tall: up + thick * 0.2, top: b[2] / a[2], lean: across, leanZ: 0, tint: paint((i + 0.5) / count), sides: 7 }];
});

const mix = (a: Tint, b: Tint, t: number): Tint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const block = (x: number, y: number, z: number, wide: number, tall: number, tint: Tint, top = 1): Part => ({ x, y, z, wide, tall, top, tint, sides: 4 });
const post = (x: number, y: number, z: number, wide: number, tall: number, tint: Tint, top = 1, sides = 10): Part => ({ x, y, z, wide, tall, top, tint, sides });

const [STONE, PALE, DARK, GOLD, WHITE, WOOD, BARK, LEAF, RED, LAMP]: Tint[] = [
  [0.56, 0.54, 0.5], [0.82, 0.78, 0.7], [0.17, 0.16, 0.18], [1.05, 0.74, 0.24], [0.95, 0.94, 0.9], [0.5, 0.35, 0.21], [0.33, 0.24, 0.17], [0.2, 0.42, 0.14], [0.78, 0.16, 0.12], [2.4, 1.6, 0.6],
];
const ICE: Tint = [0.62, 0.88, 1.08];
const EMBER: Tint = [2.6, 0.8, 0.15];

// What the people of each system have built ----------------------------------------------------

const HEROES: Record<Theme, Design> = {
  frontier: { name: 'The Old Rig', about: 'It drilled for six years and found one spoon. Nobody will say whose.', build: () => [
    ...row(9, (i) => { const w = 92 - i * 8.6; return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => ({ ...block(x! * w, i * 38, z! * w, 7, 40, WOOD!), lean: -x! * 8.6, leanZ: -z! * 8.6 })); }),
    ...row(8, (i) => { const w = 88 - i * 8.6; return row(5, (n) => [-1, 1].flatMap((s) => [block((n - 2) * w * 0.5, 36 + i * 38, s * w, w * 0.25, 4, BARK!), block(s * w, 36 + i * 38, (n - 2) * w * 0.5, w * 0.25, 4, BARK!)])); }),
    post(0, 0, 0, 9, 350, DARK!, 0.8), block(0, 342, 0, 28, 14, WOOD!), post(0, 356, 0, 11, 26, LAMP!, 0.4), block(150, 0, 60, 46, 44, WOOD!), block(150, 44, 60, 54, 30, BARK!, 0.1),
  ] },
  ice: { name: 'The Frozen Crown', about: 'Eleven spires round a light that has never gone out. The Warm Hands meet here once a year and mostly talk about socks.', build: (roll) => [
    ...around(11, (a, i) => { const tall = 210 + (i % 3) * 70 + roll() * 40; return [{ ...post(Math.cos(a) * 150, 0, Math.sin(a) * 150, 34, tall, i % 2 ? ICE : [0.8, 0.86, 1.12], 0, 6), lean: Math.cos(a) * 70, leanZ: Math.sin(a) * 70 }]; }),
    ...around(11, (a) => [{ ...post(Math.cos(a + 0.28) * 118, 0, Math.sin(a + 0.28) * 118, 16, 90, [0.5, 0.78, 1.05], 0, 6), lean: Math.cos(a) * 26, leanZ: Math.sin(a) * 26 }]),
    ...ball(0, 86, 0, 44, [1.2, 2.1, 2.6]),
  ] },
  fire: { name: 'The Great Anvil', about: 'The first thing the Foundry ever made. They needed it to make the second thing.', build: () => [
    block(0, 0, 0, 128, 46, DARK!, 0.86), block(0, 46, 0, 84, 78, [0.24, 0.21, 0.21], 0.72), block(0, 124, 0, 70, 30, DARK!, 1.5),
    ...row(9, (i) => [block((i - 4) * 44, 154, 0, i < 2 ? 30 : 58, i < 2 ? 40 : 66, i > 4 && i < 7 ? EMBER : [0.3, 0.27, 0.27])]),
    { ...post(196, 0, 120, 15, 330, WOOD!, 0.9), lean: -110, leanZ: -86 }, ...row(3, (i) => [block(60 + i * 26, 322, 34, 42, 74, [0.4, 0.38, 0.4])]),
    ...[-1, 1].flatMap((s) => [post(s * 190, 0, -170, 30, 250, [0.22, 0.17, 0.16], 0.62), post(s * 190, 246, -170, 17, 18, EMBER)]),
  ] },
  cloud: { name: 'The Stepping Islands', about: 'Six islands that float, and a teapot on the last one. It is still warm.', build: (roll) => row(6, (i) => {
    const [a, y, r] = [i * 1.05, 40 + i * 62, 62 - i * 4];
    const [x, z] = [Math.cos(a) * 150, Math.sin(a) * 150];
    return [
      post(x, y, z, r * 0.12, r * 1.15, [0.62, 0.55, 0.58], 8.3, 9), post(x, y + r * 1.15, z, r, 9, [0.5, 0.7, 0.4], 0.92, 9),
      ...row(3, (n) => { const [tx, tz] = [x + Math.cos(n * 2.1 + i) * r * 0.5, z + Math.sin(n * 2.1 + i) * r * 0.5]; return [{ ...post(tx, y + r * 1.15 + 6, tz, 3, 20, BARK!, 0.7, 5) }, ...ball(tx, y + r * 1.15 + 34, tz, 15 + roll() * 5, n % 2 ? [1.02, 0.66, 0.78] : [0.98, 0.82, 0.88], 8, 4)]; }),
      ...(i === 5 ? [...ball(x, y + r * 1.15 + 26, z, 20, WHITE!), post(x, y + r * 1.15 + 45, z, 4, 8, GOLD!, 0.4)] : []),
    ];
  }) },
  forest: { name: 'Grandmother', about: 'The oldest tree anybody knows of. People leave lamps in her branches, and apples, in case.', build: (roll) => [
    post(0, 0, 0, 66, 60, BARK!, 0.6, 11), post(0, 58, 0, 40, 190, BARK!, 0.66, 11),
    ...around(9, (a) => [{ ...post(Math.cos(a) * 90, 0, Math.sin(a) * 90, 17, 56, BARK!, 0.6, 6), lean: -Math.cos(a) * 58, leanZ: -Math.sin(a) * 58 }]),
    ...around(7, (a, i) => [{ ...post(Math.cos(a) * 20, 170 + (i % 3) * 18, Math.sin(a) * 20, 13, 100, BARK!, 0.5, 6), lean: Math.cos(a) * 118, leanZ: Math.sin(a) * 118 },
      ...ball(Math.cos(a) * 142, 282 + (i % 3) * 22, Math.sin(a) * 142, 74 + roll() * 16, mix(LEAF!, [0.34, 0.5, 0.16], roll()), 9, 5),
      post(Math.cos(a) * 160, 176 + (i % 2) * 22, Math.sin(a) * 160, 5, 11, LAMP!, 0.7, 6), post(Math.cos(a) * 160, 186 + (i % 2) * 22, Math.sin(a) * 160, 0.9, 40, BARK!, 1, 4)]),
    ...ball(0, 356, 0, 122, [0.24, 0.47, 0.16], 11, 6),
  ] },
  buddhist: { name: 'The Quiet Bell', about: 'It is rung once a year, very gently. The rest of the time people come and listen to it not ringing.', build: () => [
    block(0, 0, 0, 196, 12, PALE!, 0.96), ...[-1, 1].flatMap((s) => [post(s * 132, 12, 0, 21, 280, RED!, 0.86), post(s * 132, 12, 0, 28, 20, [0.4, 0.34, 0.3], 0.9)]),
    ...row(9, (i) => [block((i - 4) * 44, 268 + Math.abs(i - 4) ** 2 * 1.6, 0, 24, 24, RED!), block((i - 4) * 48, 296 + Math.abs(i - 4) ** 2 * 2.2, 0, 34, 15, [0.24, 0.3, 0.3], 0.6)]),
    post(0, 236, 0, 5, 36, DARK!), post(0, 84, 0, 82, 22, [0.86, 0.56, 0.2], 0.9, 16), post(0, 106, 0, 73, 80, [0.72, 0.5, 0.22], 0.86, 16), post(0, 186, 0, 63, 34, [0.8, 0.54, 0.22], 0.62, 16), post(0, 220, 0, 38, 20, GOLD!, 0.3, 16),
    ...around(12, (a) => [post(Math.cos(a) * 232, 0, Math.sin(a) * 232, 9, 24, PALE!, 0.8, 6), post(Math.cos(a) * 232, 24, Math.sin(a) * 232, 11, 14, LAMP!, 0.3, 6)]),
  ] },
  maya: { name: 'The Stair to the Sun', about: 'Three hundred and sixty-five steps, one for each day. People born in a leap year get to jump the last one.', build: () => [
    ...row(9, (i) => [block(0, i * 27, 0, 200 - i * 19, 27, i % 2 ? [0.7, 0.62, 0.46] : [0.62, 0.55, 0.42], 0.96)]),
    ...row(18, (i) => [block(0, i * 13.5, 206 - i * 9.6, 26, 14, PALE!)]), block(0, 243, 0, 34, 40, RED!, 0.9), block(0, 283, 0, 42, 12, PALE!, 0.8),
    ...ball(0, 346, 0, 46, [2.3, 1.5, 0.35], 14), ...around(12, (a) => row(3, (n) => [block(Math.cos(a) * (66 + n * 17), 346 - 8 + Math.sin(a) * (66 + n * 17), 0, 9 - n * 2, 17 - n * 4, GOLD!)])),
  ] },
  roman: { name: 'The Round House', about: 'It seats fifty thousand. They put it up for an argument about where to put it.', build: (roll) => [
    ...row(3, (level) => around(34, (a, i) => {
      if (i > 24 - level * 3 && i < 31 + level && level > 0) return [];
      const [x, z] = [Math.cos(a) * (218 - level * 4), Math.sin(a) * (178 - level * 4)];
      return [post(x, level * 62, z, 8, 50, PALE!, 0.88, 8), { ...block(x, level * 62 + 50, z, 21, 12, mix(PALE!, STONE!, roll() * 0.4)), turn: -a }];
    })),
    ...row(4, (i) => around(24, (a) => [{ ...block(Math.cos(a) * (120 + i * 25), 0, Math.sin(a) * (92 + i * 21), 19, 16 + i * 17, i % 2 ? PALE! : [0.74, 0.7, 0.62]), turn: -a }])),
    post(0, 0, 0, 14, 90, PALE!, 0.8), ...ball(0, 104, 0, 15, GOLD!),
  ] },
  harbour: { name: 'The Big Light', about: 'You can see it from the next system, which is confusing for everybody in the next system.', build: () => [
    post(0, 0, 0, 120, 26, STONE!, 0.8, 9), ...row(9, (i) => [post(0, 26 + i * 34, 0, 58 - i * 3.4, 34, i % 2 ? RED! : WHITE!, (54.6 - i * 3.4) / (58 - i * 3.4), 14)]),
    post(0, 332, 0, 40, 9, DARK!, 1, 14), post(0, 341, 0, 22, 42, [2.6, 2.3, 1.3], 1, 12), post(0, 383, 0, 34, 34, RED!, 0, 14),
    ...[-1, 0, 1].flatMap((i) => [block(150 + Math.abs(i) * 14, 0, i * 62, 22, 26, [[0.3, 0.52, 0.62], [0.86, 0.74, 0.42], [0.74, 0.4, 0.34]][i + 1] as Tint), block(150 + Math.abs(i) * 14, 26, i * 62, 27, 20, DARK!, 0.1)]),
  ] },
  egyptian: { name: 'The One Who Waits', about: 'She asks everybody the same riddle. The answer is “a very long time”.', build: () => {
    const [sand, blue]: Tint[] = [[0.84, 0.69, 0.45], [0.16, 0.34, 0.66]];
    return [
      ...row(6, (i) => [block(0, 0, -150 + i * 46, 62, 96 - (i > 3 ? (i - 3) * 14 : 0), sand!, 0.9)]), ...[-1, 1].flatMap((s) => row(5, (i) => [block(s * 46, 0, 104 + i * 38, 22, 34, sand!, 0.94)])),
      block(0, 60, 84, 52, 92, sand!, 0.8), ...row(5, (i) => [block(0, 146 + i * 22, 88, 74 - Math.abs(i - 1.4) * 9, 22, i % 2 ? blue! : GOLD!, 0.94)]),
      block(0, 150, 122, 40, 88, sand!, 0.92), ...[-1, 1].map((s) => block(s * 17, 200, 158, 7, 7, DARK!)), block(0, 180, 160, 7, 18, sand!), block(0, 168, 160, 16, 4, [0.6, 0.42, 0.28]), post(0, 254, 116, 9, 34, GOLD!, 0.3, 6),
      ...[-1, 1].flatMap((s) => [block(s * 230, 0, 230, 13, 190, sand!, 0.66), block(s * 230, 190, 230, 8.6, 22, GOLD!, 0)]),
    ];
  } },
  neon: { name: 'The Lucky Hoop', about: 'Fly through it for good luck. The odds are four to one, and the Narrows will take your money either way.', build: () => [
    ...around(40, (a, i) => [{ ...block(Math.cos(a) * 158, 178 + Math.sin(a) * 158, 0, 15, 26, [[2.5, 0.3, 1.6], [0.2, 2, 2.5], [2.4, 2, 0.3], [1, 0.5, 2.6]][Math.floor(i / 5) % 4] as Tint) }]),
    ...[-1, 1].flatMap((s) => [block(s * 210, 0, 0, 26, 260, [0.12, 0.12, 0.2], 0.7), ...row(6, (i) => [block(s * 210, 30 + i * 38, 0, 27 - i * 1.1, 5, i % 2 ? [2.5, 0.3, 1.6] : [0.2, 2, 2.5])])]),
    block(0, 0, 0, 150, 10, [0.14, 0.13, 0.22], 0.9),
  ] },
  safari: { name: 'Old Stretch', about: 'A wooden giraffe, for the real ones to look up to.', build: () => {
    const [coat, patch]: Tint[] = [[0.86, 0.64, 0.3], [0.48, 0.28, 0.14]];
    return [
      ...[[-32, -62], [32, -62], [-32, 56], [32, 56]].flatMap(([x, z]) => [post(x!, 0, z!, 13, 150, coat!, 0.9), post(x!, 0, z!, 15, 16, DARK!, 0.9)]),
      ...row(5, (i) => [block(0, 140 + i * 5, -64 + i * 32, 46, 74, i % 2 ? patch! : coat!, 0.86)]),
      ...row(8, (i) => [{ ...post(0, 200 + i * 26, 72 + i * 9, 27 - i * 1.4, 28, i % 2 ? patch! : coat!, 0.95), leanZ: 9 }]),
      block(0, 404, 152, 24, 34, coat!, 0.9), block(0, 402, 184, 17, 22, [0.9, 0.76, 0.5]), ...[-1, 1].flatMap((s) => [post(s * 11, 438, 144, 3.4, 20, patch!), ...ball(s * 11, 460, 144, 6, DARK!, 8, 4), block(s * 32, 424, 142, 9, 10, coat!), block(s * 24.6, 418, 160, 2.6, 7, DARK!)]),
      { ...post(0, 100, -88, 3, 70, BARK!, 1), leanZ: 6 },
    ];
  } },
  machine: { name: 'The Answer', about: 'It finished thinking years ago. Nobody wrote down the question, so it is waiting to be asked again.', build: () => [
    block(0, 0, 0, 150, 8, [0.86, 0.9, 0.93]), ...row(4, (i) => [{ ...block(0, 30 + i * 88, 0, 62 - i * 9, 74, [0.88, 0.92, 0.95]), turn: i * 0.3927 }, { ...block(0, 106 + i * 88, 0, 40 - i * 6, 10, [0.3, 1.9, 2.5]), turn: i * 0.3927 }]),
    ...around(12, (a, i) => [{ ...block(Math.cos(a) * 128, 60 + i * 24, Math.sin(a) * 128, 11, 22, i % 3 ? [0.86, 0.9, 0.93] : [0.3, 1.9, 2.5]), turn: -a }]),
  ] },
  toy: { name: 'Jack', about: 'He came out of his box in the year it was made, and nobody has been strong enough to put him back.', build: () => {
    const bright: Tint[] = [RED!, [0.12, 0.36, 0.84], [0.96, 0.78, 0.1], [0.14, 0.62, 0.28]];
    return [
      block(0, 0, 0, 92, 134, bright[1]!), block(0, 20, 0, 94, 14, bright[2]!), block(0, 104, 0, 94, 14, bright[2]!), { ...block(0, 128, -150, 88, 9, bright[0]!) },
      ...row(9, (i) => [post(Math.sin(i * 0.9) * 9, 134 + i * 13, 0, 36, 6, [0.72, 0.74, 0.78], 1, 14)]),
      post(0, 250, 0, 58, 24, bright[0]!, 0.8, 14), ...ball(0, 316, 0, 54, [0.98, 0.84, 0.7], 14), ...ball(0, 314, 55, 10, RED!, 8, 4), ...[-1, 1].flatMap((s) => [...ball(s * 20, 332, 46, 7, DARK!, 8, 4), { ...post(s * 22, 356, 0, 26, 84, bright[s > 0 ? 3 : 2]!, 0.1, 9), lean: s * 52 }, ...ball(s * 76, 440, 0, 12, GOLD!, 8, 4)]),
    ];
  } },
  living: { name: 'The Cathedral', about: 'It grew like this. If you stop your engine you can hear it breathing in.', build: () => {
    const [bone, flesh]: Tint[] = [[0.94, 0.88, 0.78], [0.78, 0.3, 0.32]];
    return [
      ...row(9, (i) => { const size = 1 - Math.abs(i - 4) * 0.09; return arch(132 * size, 230 * size, 11, () => bone!, 15, (i - 4) * 52); }),
      ...row(12, (i) => [post(0, 226 * (1 - Math.abs(i - 5.5) * 0.073) - 12, (i - 5.5) * 42, 17, 26, bone!, 0.6, 7)]), ...ball(0, 74, 0, 46, flesh!, 14), ...ball(18, 104, 20, 24, [1, 0.42, 0.42]),
    ];
  } },
  football: { name: 'The Big Cup', about: 'Everybody in the system has won it at least once, according to everybody in the system.', build: () => [
    block(0, 0, 0, 84, 38, DARK!, 0.9), block(0, 38, 0, 66, 22, [0.36, 0.22, 0.14], 0.92), post(0, 60, 0, 46, 24, GOLD!, 0.36, 16), post(0, 84, 0, 16, 60, GOLD!, 0.9, 16), ...ball(0, 124, 0, 25, GOLD!),
    post(0, 144, 0, 18, 62, GOLD!, 4.4, 18), post(0, 206, 0, 79, 108, GOLD!, 1.14, 18), post(0, 314, 0, 97, 10, [1.3, 1, 0.5], 1, 18),
    ...[-1, 1].flatMap((s) => row(9, (i) => { const t = -1.45 + (i / 8) * 2.9; return [block(s * (88 + Math.cos(t) * 48), 246 + Math.sin(t) * 56, 0, 8, 22, GOLD!)]; })),
    ...around(4, (a) => ball(Math.cos(a + 0.78) * 176, 24, Math.sin(a + 0.78) * 176, 24, WHITE!)),
  ] },
  cats: { name: 'The Sitting Cat', about: 'It has seen you. It has decided not to do anything about it.', build: () => [
    post(0, 0, 0, 108, 130, WHITE!, 0.72, 14), post(0, 124, 10, 78, 88, WHITE!, 0.62, 14), ...ball(0, 262, 26, 68, WHITE!, 14), ...ball(-30, 278, 18, 50, DARK!, 12),
    ...[-1, 1].flatMap((s) => [{ ...post(s * 40, 306, 22, 24, 52, s < 0 ? DARK! : WHITE!, 0, 4), lean: s * 10 }, ...ball(s * 25, 270, 86, 9, [0.6, 2, 0.8], 8, 4), post(s * 36, 0, 92, 26, 66, WHITE!, 0.7), block(s * 64, 246, 78, 26, 1.6, DARK!)]), ...ball(0, 250, 92, 7, [1, 0.55, 0.62], 8, 4),
    ...row(9, (i) => ball(110 + Math.sin(i * 0.35) * 40, 16 + i ** 2 * 2.1, -20 - i * 6, 19, i > 6 ? WHITE! : DARK!, 8, 4)),
  ] },
  lions: { name: 'The Lion on the Hill', about: 'He is there so that anybody who feels small can look up and see somebody on their side.', build: () => {
    const [coat, mane, muzzle]: Tint[] = [[0.9, 0.66, 0.3], [0.56, 0.28, 0.1], [0.98, 0.86, 0.62]];
    return [
      block(0, 0, 0, 130, 36, STONE!, 0.93), post(0, 36, -34, 82, 110, coat!, 0.76, 13), post(0, 60, 12, 66, 138, coat!, 0.74, 13), ...[-1, 1].flatMap((s) => [post(s * 36, 36, 66, 20, 128, coat!, 0.9), block(s * 36, 36, 84, 24, 20, muzzle!, 0.86), ...ball(s * 66, 68, -30, 40, coat!, 10, 5)]),
      ...around(14, (a) => ball(Math.cos(a) * 58, 244 + Math.sin(a) * 58, 30, 35, mix(mane!, coat!, Math.max(0, Math.sin(a)) * 0.35), 8, 4)), ...ball(0, 244, 48, 62, coat!, 14), ...ball(0, 226, 98, 29, muzzle!), ...ball(0, 240, 124, 9, DARK!, 8, 4),
      ...[-1, 1].flatMap((s) => [...ball(s * 24, 264, 100, 8, DARK!, 8, 4), ...ball(s * 52, 302, 34, 19, coat!, 8, 4)]),
      ...row(8, (i) => ball(-70 - Math.sin(i * 0.5) * 34, 50 + i * 15, -92, 10, coat!, 7, 4)), ...ball(-94, 172, -92, 22, mane!, 8, 4),
    ];
  } },
  hindu: { name: 'The Lotus of Lamps', about: 'One lamp for everybody who has ever sat here. When you leave, count them again.', build: () => [
    post(0, 0, 0, 232, 9, [0.24, 0.5, 0.56], 0.97, 24),
    ...row(3, (ring) => around(12, (a, i) => { const [b, r] = [a + (ring % 2) * 0.262, 128 - ring * 38]; return [{ ...post(Math.cos(b) * r, 6, Math.sin(b) * r, 33 - ring * 3, 100 + ring * 46, i % 2 ? [1.04, 0.58, 0.72] : [1.08, 0.7, 0.8], 0.06, 7), lean: Math.cos(b) * (92 - ring * 34), leanZ: Math.sin(b) * (92 - ring * 34) }]; })),
    post(0, 6, 0, 32, 120, GOLD!, 0.8, 14), ...ball(0, 146, 0, 30, [2.4, 1.6, 0.6], 12),
    ...around(20, (a) => [post(Math.cos(a) * 214, 8, Math.sin(a) * 214, 8, 8, GOLD!, 1.3, 8), post(Math.cos(a) * 214, 16, Math.sin(a) * 214, 4.6, 15, LAMP!, 0, 6)]),
  ] },
  gothic: { name: 'The Clock With No Hands', about: 'It strikes whenever it feels ready. The whole town has stopped being late.', build: () => {
    const [stone, slate]: Tint[] = [[0.5, 0.47, 0.55], [0.22, 0.22, 0.31]];
    return [
      block(0, 0, 0, 84, 60, stone!, 0.88), block(0, 60, 0, 62, 220, stone!, 0.94), block(0, 280, 0, 68, 70, stone!), ...[0, 1, 2, 3].map((i) => post(Math.sin(i * 1.5708) * 58, 288, Math.cos(i * 1.5708) * 58, 34, 54, [2.3, 1.7, 0.9], 1, 16)),
      block(0, 350, 0, 72, 9, slate!), block(0, 359, 0, 60, 130, slate!, 0), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [block(x! * 66, 0, z! * 66, 15, 330, stone!, 0.8), block(x! * 66, 330, z! * 66, 13, 66, slate!, 0), { ...block(x! * 128, 0, z! * 128, 12, 150, stone!, 0.8), lean: -x! * 56, leanZ: -z! * 56 }]),
      ...row(4, (i) => [-1, 1].flatMap((s) => [block(s * 26, 90 + i * 46, 62, 7, 28, [2, 1.2, 0.5]), block(s * 26, 90 + i * 46, -62, 7, 28, [2, 1.2, 0.5])])),
    ];
  } },
};

/** The small things people build, done once by somebody who did not know when to stop. */
const GRAND: Record<Theme, Pick<Design, 'name' | 'about'>> = {
  frontier: { name: 'The First Homestead', about: 'The first house anybody built here. They were worried it would look small.' },
  ice: { name: 'The Glass Teeth', about: 'They grow a little every winter. It is always winter.' },
  fire: { name: 'The Four Chimneys', about: 'Named after the first four people to complain about them.' },
  cloud: { name: 'The Long Legs', about: 'Pillars with gardens on top. The gardeners come down on Sundays.' },
  forest: { name: 'The Four Sisters', about: 'Four trees that all say they are the tallest. Nobody dares to measure.' },
  buddhist: { name: 'The White Dome', about: 'Walk round it three times and you will feel better. Most of that is the walking.' },
  maya: { name: 'The Painted House', about: 'A pyramid with a red house on top. The view is wonderful and the shopping is terrible.' },
  roman: { name: 'The Broken Avenue', about: 'It used to lead somewhere important. Now it leads to a nice view.' },
  harbour: { name: 'The Harbour Master’s House', about: 'With its own lighthouse. The harbour master likes to know where the harbour is.' },
  egyptian: { name: 'The Smooth Pyramid', about: 'You can slide down it, if you are quick and nobody is looking.' },
  neon: { name: 'Little Downtown', about: 'All of the lights and none of the shops.' },
  safari: { name: 'The Shade Trees', about: 'Every animal for a hundred miles has had a nap here.' },
  machine: { name: 'The Grid', about: 'Nine blocks, evenly spaced. The machines find it very moving.' },
  toy: { name: 'The Brick Castle', about: 'There is one brick missing. It is under somebody’s foot.' },
  living: { name: 'The Old Ribs', about: 'Something enormous lay down here for a rest. It says it will be up in a minute.' },
  football: { name: 'The Giants’ Pitch', about: 'Full size, for somebody. The goalkeeper must have been worth seeing.' },
  cats: { name: 'The Scratching Posts', about: 'Do not ask how big the cat is.' },
  lions: { name: 'The Warm Rocks', about: 'The best place to lie down in the whole system. There is a queue.' },
  hindu: { name: 'The Temple of the Open Door', about: 'It has no door. That is the idea.' },
  gothic: { name: 'The Tall Chapel', about: 'The spire was meant to be a bit shorter. Somebody spilled tea on the plans.' },
};
const GRAND_SIZE = 3.1;

// What the land has made by itself --------------------------------------------------------------

const rock = (roll: () => number, tint: Tint): Tint => mix(tint, [tint[0] * 0.7, tint[1] * 0.7, tint[2] * 0.7], roll());
const natural = (tint: Tint, cap: Tint): Record<'arch' | 'stacks', (roll: () => number) => Part[]> => ({
  arch: (roll) => [...arch(172, 236, 44, (t) => mix(rock(roll, tint), cap, t > 0.3 && t < 0.7 ? 0.5 : 0), 19), ...row(5, (i) => [post((i - 2) * 48, 262 - Math.abs(i - 2) * 9, 0, 40, 18, cap, 0.7, 7)])],
  stacks: (roll) => row(8, (i) => {
    const [a, r, tall, wide] = [i * 2.4, 34 + i * 27, 120 + roll() * 190, 21 + roll() * 14];
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    return [post(x, 0, z, wide, tall, rock(roll, tint), 0.52, 8), post(x, tall - 4, z, wide * 0.52, 24, rock(roll, tint), 2.6, 8), post(x, tall + 20, z, wide * 1.35, 20, cap, 0.6, 8)];
  }),
});
const [GREEN, SAND, FROST, ASH, PASTEL] = [
  natural([0.5, 0.47, 0.43], [0.3, 0.46, 0.2]), natural([0.72, 0.36, 0.2], [0.86, 0.56, 0.32]), natural([0.5, 0.74, 0.92], [0.94, 0.97, 1]), natural([0.2, 0.17, 0.17], [0.42, 0.22, 0.14]), natural([0.64, 0.56, 0.6], [0.62, 0.74, 0.5]),
];

const WONDERS: Record<GroundKind, Record<string, Design>> = {
  terran: {
    keyhole: { name: 'The Keyhole', about: 'The sea made it, then went home. It is just the right size for a ship.', build: GREEN!.arch },
    toadstools: { name: 'The Toadstools', about: 'Do not eat them. It would take you years.', build: (roll) => row(7, (i) => {
      const [x, z, tall, wide] = [Math.cos(i * 2.4) * (24 + i * 30), Math.sin(i * 2.4) * (24 + i * 30), 90 + roll() * 170, 48 + roll() * 34];
      return [post(x, 0, z, wide * 0.32, tall, [0.92, 0.88, 0.78], 0.66, 10), post(x, tall - 12, z, wide * 1.05, 12, [0.94, 0.82, 0.7], 1.04, 13), post(x, tall, z, wide * 1.1, 26, i % 3 ? RED! : [0.86, 0.46, 0.14], 0.72, 13), post(x, tall + 26, z, wide * 0.79, 20, i % 3 ? RED! : [0.86, 0.46, 0.14], 0.3, 13),
        ...around(6, (a) => ball(x + Math.cos(a) * wide * 0.78, tall + 22, z + Math.sin(a) * wide * 0.78, wide * 0.11, WHITE!, 6, 3))];
    }) },
    meeting: { name: 'The Long Meeting', about: 'Twelve stones that stood up to discuss something. They are still on the first item.', build: (roll) => [
      ...around(12, (a, i) => [{ ...block(Math.cos(a) * 186, 0, Math.sin(a) * 186, 27, 150 + roll() * 50, rock(roll, [0.6, 0.58, 0.54]), 0.84), turn: -a }, ...(i % 3 ? [] : [{ ...block(Math.cos(a + 0.26) * 186, 172, Math.sin(a + 0.26) * 186, 44, 24, rock(roll, [0.6, 0.58, 0.54])), turn: -a - 0.26 }])]), block(0, 0, 0, 40, 34, [0.5, 0.56, 0.42], 0.9),
    ] },
    stacks: { name: 'The Bus Queue', about: 'Eight pillars of rock, waiting. The first one has its hand out.', build: GREEN!.stacks },
  },
  desert: {
    eye: { name: 'The Needle’s Eye', about: 'Ten thousand years of wind went into this. You can fly through it in one second.', build: SAND!.arch },
    committee: { name: 'The Committee', about: 'Rocks with flat heads. They have looked into it, and they are against it.', build: SAND!.stacks },
    somebody: { name: 'Somebody Big', about: 'Nobody knows who they were, but they had lovely teeth.', build: () => {
      const bone: Tint = [0.92, 0.87, 0.74];
      return [
        ...row(8, (i) => { const size = 1 - i * 0.075; return arch(92 * size, 150 * size, 8.5, () => bone, 13, 40 - i * 40); }), ...row(17, (i) => [post(0, Math.max(0, 146 - i * 8), 70 - i * 26, 13 - i * 0.5, 15, bone, 0.7, 6)]),
        ...ball(0, 60, 176, 62, bone, 12), block(0, 14, 236, 38, 40, bone, 0.9), ...[-1, 1].map((s) => post(s * 26, 62, 224, 15, 26, DARK!, 0.9, 9)), ...row(6, (i) => [block((i - 2.5) * 12, 0, 272, 4.6, 18, WHITE!, 0.5)]),
      ];
    } },
  },
  ice: {
    arch: { name: 'The Blue Arch', about: 'It creaks. That is normal. It has always been normal so far.', build: FROST!.arch },
    wave: { name: 'The Frozen Wave', about: 'It was about to break when the cold came. Whoever was surfing got away.', build: () => row(6, (n) => row(9, (i) => {
      const [x, tall] = [(i - 4) * 56, 300 - Math.abs(i - 4) * 34 - n * 44];
      if (tall < 25) return [];
      return [{ ...post(x, 0, -110 + n * 42, 44 - n * 3, tall, mix([0.3, 0.62, 0.9], [0.86, 0.96, 1.08], n / 6), n < 2 ? 0.3 : 0.5, 6), leanZ: 40 + (5 - n) * 26 }];
    })) },
    garden: { name: 'The Glass Garden', about: 'Flowers made of ice. They smell of nothing, very strongly.', build: (roll) => row(7, (i) => {
      const [x, z, tall] = [Math.cos(i * 2.4) * (20 + i * 31), Math.sin(i * 2.4) * (20 + i * 31), 70 + roll() * 170];
      const petal = ([[1.05, 0.72, 0.92], [0.7, 0.84, 1.15], [0.88, 0.74, 1.15]] as Tint[])[i % 3]!;
      return [post(x, 0, z, 7, tall, [0.6, 0.92, 0.94], 0.7, 6), ...around(7, (a) => [{ ...post(x + Math.cos(a) * 8, tall - 6, z + Math.sin(a) * 8, 13, 56, petal, 0.05, 5), lean: Math.cos(a) * 46, leanZ: Math.sin(a) * 46 }]), ...ball(x, tall + 12, z, 13, [1.6, 1.5, 0.8], 8, 4)];
    }) },
    stacks: { name: 'The Snowball Shop', about: 'Pillars with snow on top, ready to go. Please help yourself.', build: FROST!.stacks },
  },
  lava: {
    organ: { name: 'The Organ', about: 'When the wind is right it plays one very low note. It has been practising.', build: (roll) => row(5, (n) => row(9, (i) => {
      const hot = roll() < 0.16;
      const tall = Math.max(24, 330 - Math.abs(i - 4) * 38 - n * 52) + roll() * 26;
      return [post((i - 4) * 45 + (n % 2) * 22, 0, -80 + n * 39, 25, tall, rock(roll, [0.26, 0.23, 0.24]), 1, 6), ...(hot ? [post((i - 4) * 45 + (n % 2) * 22, tall, -80 + n * 39, 21, 3, EMBER, 1, 6)] : [])];
    })) },
    ember: { name: 'The Ember Gate', about: 'An arch that never cooled down. Fly through the middle. The middle.', build: (roll) => [...arch(172, 236, 40, (t) => (Math.floor(t * 18) % 4 === 2 ? EMBER : rock(roll, [0.2, 0.16, 0.16])), 19)] },
    crown: { name: 'The Burnt Crown', about: 'Whoever wore it was tall, and is now gone.', build: (roll) => [
      ...around(14, (a, i) => [{ ...post(Math.cos(a) * 168, 0, Math.sin(a) * 168, 32, 150 + (i % 2) * 110 + roll() * 30, rock(roll, [0.22, 0.18, 0.19]), 0.05, 5), lean: Math.cos(a) * 34, leanZ: Math.sin(a) * 34 }]), post(0, 0, 0, 122, 12, EMBER, 0.95, 14), post(0, 0, 0, 38, 110, [0.18, 0.15, 0.15], 0.3, 7), post(0, 106, 0, 13, 14, EMBER, 0.3, 7),
    ] },
    stacks: { name: 'The Burnt Toast', about: 'Somebody left it in too long. About a million years.', build: ASH!.stacks },
  },
  cloud: {
    arch: { name: 'The Soft Door', about: 'Clouds go in one side and come out of the other looking pleased.', build: PASTEL!.arch },
    hanging: { name: 'The Hanging Stones', about: 'They do not fall. Nobody has pointed out to them that they should.', build: (roll) => row(15, (i) => {
      const [a, r, y, wide] = [i * 2.4, 20 + i * 14, 40 + roll() * 260, 16 + roll() * 26];
      return [post(Math.cos(a) * r, y, Math.sin(a) * r, wide * 0.14, wide * 1.3, rock(roll, [0.66, 0.58, 0.62]), 7.1, 7), post(Math.cos(a) * r, y + wide * 1.3, Math.sin(a) * r, wide, wide * 0.3, [0.6, 0.74, 0.48], 0.8, 7)];
    }) },
    steps: { name: 'The Rainbow Steps', about: 'There is no gold at the end. There is a bench, which is better.', build: () => row(14, (i) => [post(-240 + i * 37, 0, Math.sin(i * 0.4) * 60, 17, 40 + i * 22, ([[1, 0.5, 0.5], [1, 0.7, 0.44], [1, 0.92, 0.5], [0.56, 0.88, 0.56], [0.5, 0.74, 1], [0.6, 0.56, 1], [0.86, 0.56, 1]] as Tint[])[i % 7]!, 0.94, 8)]) },
  },
};

// Things nobody can explain ---------------------------------------------------------------------

const ODDITIES: Record<string, Design> = {
  door: { name: 'The Door', about: 'It is locked, from both sides.', build: () => [
    ...[-1, 1].map((s) => block(s * 96, 0, 0, 20, 330, WHITE!)), ...row(6, (i) => [block((i - 2.5) * 38, 330, 0, 21, 34, WHITE!)]), ...row(4, (i) => row(8, (n) => [block((i - 1.5) * 40, 4 + n * 40, 0, 20, 40, (n === 2 || n === 5) && i > 0 && i < 3 ? [0.13, 0.3, 0.42] : [0.18, 0.42, 0.58])])),
    ...ball(58, 158, 28, 12, GOLD!, 10, 5), ...row(5, (i) => [block((i - 2) * 40, 0, 62, 20, 7, [0.62, 0.42, 0.26])]),
  ] },
  chair: { name: 'The Chair', about: 'Somebody very tall is coming back for this.', build: () => [
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => post(x! * 88, 0, z! * 88, 15, 172, WOOD!, 0.9)), block(0, 168, 0, 106, 22, [0.6, 0.42, 0.25]), block(0, 190, 0, 90, 12, [0.7, 0.2, 0.18], 0.94),
    ...[-1, 1].map((s) => post(s * 88, 186, -92, 13, 214, WOOD!, 0.9)), ...row(4, (i) => row(5, (n) => [block((n - 2) * 38, 226 + i * 44, -92, 20, 22, [0.6, 0.42, 0.25])])),
  ] },
  moon: { name: 'The Fallen Moon', about: 'It came down one night and nobody has asked for it back.', build: (roll) => [
    ...ball(0, 118, 0, 170, [0.74, 0.73, 0.7], 18, 9), ...row(12, (i) => { const [a, up] = [i * 2.4, 0.05 + ((i * 0.37) % 0.85)]; const r = 170 * Math.sqrt(1 - up ** 2); return ball(Math.cos(a) * r * 0.97, 118 + up * 166, Math.sin(a) * r * 0.97, 13 + roll() * 16, [0.56, 0.55, 0.54], 8, 4); }),
    ...around(18, (a) => [{ ...post(Math.cos(a) * 226, 0, Math.sin(a) * 226, 36, 26 + roll() * 34, [0.42, 0.37, 0.31], 0.2, 6), lean: Math.cos(a) * 26, leanZ: Math.sin(a) * 26 }]),
  ] },
  hand: { name: 'The Hand', about: 'Either it is waving or it has a question.', build: () => {
    const stone: Tint = [0.72, 0.69, 0.64];
    return [
      post(0, 0, 0, 62, 96, stone, 0.92, 10), block(0, 88, 0, 72, 112, stone, 1.06),
      ...[[-60, 150, -20], [-20, 186, -6], [20, 176, 7], [60, 132, 22]].flatMap(([x, long, lean]) => row(3, (i) => [{ ...post(x! + (lean! * i) / 3, 196 + (long! * i) / 3, 0, 19 - i * 2, long! / 3 + 3, i % 2 ? [0.76, 0.73, 0.68] : stone, 0.92, 9), lean: lean! / 3 }])),
      { ...post(76, 110, 0, 22, 64, stone, 0.9, 9), lean: 52 }, { ...post(128, 172, 0, 19, 58, stone, 0.7, 9), lean: 16 },
    ];
  } },
  heads: { name: 'The Neighbours', about: 'Five faces, all looking the same way. It is worth looking that way too.', build: (roll) => row(5, (i) => {
    const [x, s] = [(i - 2) * 112, 0.8 + roll() * 0.4];
    const face = rock(roll, [0.58, 0.55, 0.5]);
    return [block(x, 0, 0, 38 * s, 60 * s, face, 0.86), block(x, 60 * s, 0, 34 * s, 176 * s, face, 0.9), block(x, 176 * s, 12 * s, 36 * s, 18 * s, face), block(x, 104 * s, 34 * s, 8 * s, 74 * s, face, 0.6), block(x, 78 * s, 26 * s, 17 * s, 7 * s, DARK!), block(x, 236 * s, 0, 30 * s, 30 * s, [0.56, 0.26, 0.18], 0.9),
      ...[-1, 1].map((e) => block(x + e * 16 * s, 158 * s, 31 * s, 8 * s, 13 * s, DARK!))];
  }) },
  spoon: { name: 'The Spoon', about: 'The soup must have been something.', build: () => [
    ...row(8, (i) => [{ ...post(0, i * 34, -60 + i * 7, 12 - i * 0.3, 36, [0.82, 0.84, 0.88], 0.96, 10), leanZ: 7 }]), ...row(7, (i) => { const t = ((i + 0.5) / 7) * 2 - 1; return [post(0, 268 + i * 21, 2 + i * 3, 52 * Math.sqrt(1 - t * t * 0.9), 22, [0.9, 0.92, 0.96], 0.98, 14)]; }),
    ...around(9, (a) => [{ ...post(Math.cos(a) * 60, 0, -60 + Math.sin(a) * 60, 24, 22, [0.42, 0.37, 0.31], 0.3, 6) }]),
  ] },
};

const designOf = (name: string, kind: GroundKind, theme: Theme | undefined): Design => {
  if (name === 'hero' && theme) return HEROES[theme];
  if (name === 'grand' && theme) {
    const grow = (n: number | undefined): number => (n ?? 0) * GRAND_SIZE;
    return { ...GRAND[theme], build: (roll) => WORKS[theme](roll).map((p) => ({ ...p, x: grow(p.x), y: grow(p.y), z: grow(p.z), wide: grow(p.wide), tall: grow(p.tall), lean: grow(p.lean) })) };
  }
  return WONDERS[kind][name] ?? ODDITIES[name]!;
};

/** What one of the sights of a planet is called, and what people say about it, from its id. */
export const describeSight = (id: string, kind: GroundKind, theme: Theme | undefined): { name: string; about: string } | null => {
  const design = designOf(id.replace(/^sight-/, ''), kind, theme) as Design | undefined;
  return design ? { name: design.name, about: design.about } : null;
};

/** Every design there is that could stand on a planet like this, for checking them all. */
export const designsFor = (kind: GroundKind, theme?: Theme): string[] => [...(theme ? ['hero', 'grand'] : []), ...Object.keys(WONDERS[kind]), ...Object.keys(ODDITIES)];

const hash = (text: string): number => [...text].reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0, 7);

/** How far out each is looked for, in metres, nearest first. */
const RINGS = [4600, 7200, 9600, 12_000, 14_200];

/**
 * Picks what stands on a planet, and where. `turn` is which of its system's planets it is, so that no two of them have
 * the same things on.
 */
export const placeSights = ({ kind, theme, seed, system, pads }: Pick<GroundDef, 'kind' | 'theme' | 'seed' | 'system' | 'pads'>, turn: number, height: (x: number, z: number) => number): SightDef[] => {
  const roll = createRng(seed ^ 0x51_67_48);
  const [wonders, odd, from] = [Object.keys(WONDERS[kind]), Object.keys(ODDITIES), hash(system)];
  const built = theme ? [turn === 0 ? 'hero' : turn === 1 ? 'grand' : null] : [];
  const pick = (list: string[], n: number): string => list[(from + turn * 2 + n) % list.length]!;
  const names = [...new Set([...built.filter((n) => n !== null), pick(wonders, 0), pick(odd, 0), pick(wonders, 1), pick(odd, 1), pick(wonders, 2), pick(wonders, 3)])].slice(0, SIGHTS);
  const sights: SightDef[] = [];
  let angle = roll() * TURN;
  names.forEach((design, i) => {
    angle += 2.4;
    let best: { x: number; z: number; score: number } | null = null;
    // Dry, level ground if there is any near by. Out at sea the land comes up to meet it.
    for (let n = 0; n < 40; n++) {
      const [a, r] = [angle + (roll() - 0.5) * 1.5, RINGS[i]! * (0.86 + roll() * 0.28)];
      const [x, z] = [Math.round(Math.sin(a) * r), Math.round(Math.cos(a) * r)];
      if (Math.hypot(x, z + 8500) < 1600) continue;
      if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1500) || sights.some((s) => Math.hypot(s.x - x, s.z - z) < 3200)) continue;
      const h = height(x, z);
      const least = h < 20 ? 400 : h > 900 ? 300 : 0;
      if (best && least >= best.score) continue;
      const rough = Math.max(...[[500, 0], [-500, 0], [0, 500], [0, -500]].map(([dx, dz]) => Math.abs(height(x + dx!, z + dz!) - h)));
      if (!best || least + rough < best.score) best = { x, z, score: least + rough };
    }
    if (best) sights.push({ id: `sight-${design}`, design, x: best.x, z: best.z, turn: Math.floor(roll() * 4) });
  });
  return sights;
};

/** Stands them on the ground. */
export const buildSights = (def: GroundDef, height: (x: number, z: number) => number): Sight[] => def.sights.map(({ id, design: name, x, z, turn }) => {
  const design = designOf(name, def.kind, def.theme);
  const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn]!;
  const swing = (a = 0, b = 0): [number, number] => [a * cos! - b * sin!, a * sin! + b * cos!];
  const floor = Math.max(0, height(x, z));
  let [tall, radius] = [0, 0];
  const props = design.build(createRng(def.seed ^ hash(name))).map(({ x: px, y = 0, z: pz, top = 0, lean = 0, leanZ, turn: spin = 0, tree = false, ...part }): Prop => {
    const [dx, dz] = swing(px, pz);
    const [lx, lz] = swing(lean, leanZ ?? lean * 0.4);
    // What stands on the ground goes down into it.
    const sunk = y === 0 ? 12 : 0;
    const base = y === 0 ? Math.max(0, height(x + dx, z + dz)) : floor + y;
    tall = Math.max(tall, y + part.tall);
    radius = Math.max(radius, Math.hypot(dx, dz) + part.wide * Math.max(1, top));
    return { ...part, foot: vec(x + dx, base - sunk, z + dz), tall: part.tall + sunk, top, lean: lx, leanZ: lz, turn: spin, tree, shade: 0.5 };
  });
  return { id, name: design.name, description: design.about, x, z, floor, tall, radius, props };
});
