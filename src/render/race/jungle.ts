import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { type Vec3, add, vec } from '../../sim/math';
import { type Stand, level, turned } from '../../sim/race/land';
import { Kit, from } from './kit';
import { buildWild } from './scenery';
import { type Place, type Rng, TURN, finish, roadside, scatter, upright } from './setting';

const STONE = '#b9b094';
const MOSS = '#7d9a5c';
const DARK = '#5e6a4c';
const JADE = '#3cf0b0';
const GOLD = '#ffc83c';
const LEAVES = ['#2f7a3a', '#3c8f42', '#4fa048', '#27683a'] as const;

/** Steps all the way up, and a house on top with a light on. `half` is half as wide as the bottom. */
const pyramid = (kit: Kit, stand: Stand, half: number, high: number, top: number, house = true): void => {
  const STEPS = 7;
  for (let i = 0; i < STEPS; i++) {
    const w = half + ((top - half) * i) / STEPS;
    const h = high / STEPS;
    kit.box(stand, [0, i * h - (i ? 0 : 20), 0], [w * 2, h + (i ? 0 : 20), w * 2], i % 2 ? STONE : '#a89f82');
    // Things grow on anything that stands still.
    kit.box(stand, [0, (i + 1) * h, 0], [w * 2 + 0.8, 0.8, w * 2 + 0.8], MOSS);
    for (const side of [-1, 1]) for (const [a, b] of [[side, 0], [0, side]] as const) {
      kit.box(stand, [a * (w + 0.3) + b * w * 0.55, i * h + h * 0.35, b * (w + 0.3) + a * w * 0.55], [a ? 0.8 : h * 0.5, h * 0.36, b ? 0.8 : h * 0.5], (i + (side > 0 ? 1 : 0)) % 3 ? DARK : JADE, (i + (side > 0 ? 1 : 0)) % 3 ? 0 : 0.8);
    }
  }
  // Stairs up all four sides, too steep for anybody's knees.
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const w = half * 0.17;
    const p = (out: number, y: number, x: number): Vec3 => from(stand, a * out + b * x, y, b * out + a * x);
    for (const [from_, to, hex] of [[-w, w, '#d8cfb0'], [-w - 2.4, -w, DARK], [w, w + 2.4, DARK]] as const) {
      const lift = hex === DARK ? 3.4 : 1.6;
      kit.face([p(half + 7, 0, from_), p(half + 7, 0, to), p(top + 1.5, high + lift, to), p(top + 1.5, high + lift, from_)], hex);
    }
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      kit.box({ ...stand, position: p(half + 7 + (top - half - 5.5) * t, high * t + 1.6, 0) }, [0, 0, 0], [a ? 0.7 : w * 2, 0.5, b ? 0.7 : w * 2], '#8f876c');
    }
  }
  if (!house) return;
  const s = top * 1.25;
  kit.box(stand, [0, high, 0], [s, s * 0.6, s], STONE);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) kit.box(stand, [a * s * 0.505, high, b * s * 0.505], [a ? 0.5 : s * 0.26, s * 0.42, b ? 0.5 : s * 0.26], '#ffb84a', 1);
  kit.box(stand, [0, high + s * 0.6, 0], [s * 1.14, s * 0.12, s * 1.14], '#d8cfb0');
  kit.box(stand, [0, high + s * 0.72, 0], [s * 0.7, s * 0.55, s * 0.18], '#c4704a');
  for (let k = -2; k <= 2; k++) kit.box(stand, [k * s * 0.13, high + s * 0.78, 0], [s * 0.07, s * 0.36, s * 0.2], k % 2 ? GOLD : JADE, 0.7);
};

const crown = (kit: Kit, stand: Stand, x: number, y: number, z: number, r: number, rng: Rng): void => {
  const hex = LEAVES[Math.floor(rng() * LEAVES.length)]!;
  kit.lathe(stand, [x, y, z], [[-r * 0.12, r * 0.3], [0, r * 0.95], [r * 0.24, r], [r * 0.5, r * 0.62], [r * 0.62, r * 0.05]], 8, hex, 0, rng());
};

/** Tall, bare most of the way up, with a crown at the top and roots like walls. */
const giant = (kit: Kit, stand: Stand, h: number, rng: Rng): void => {
  const bark = rng() < 0.5 ? '#7a6248' : '#8a7458';
  kit.lathe(stand, [0, -4, 0], [[0, h * 0.06], [h * 0.2, h * 0.035], [h, h * 0.024]], 6, bark);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TURN + rng();
    const [c, s] = [Math.cos(a), Math.sin(a)];
    kit.face([from(stand, s * h * 0.02, h * 0.2, c * h * 0.02), from(stand, s * h * 0.02, -3, c * h * 0.02), from(stand, s * h * 0.15, -3, c * h * 0.15)], bark);
  }
  crown(kit, stand, 0, h * 0.84, 0, h * 0.3, rng);
  for (let i = 0; i < 2; i++) {
    const a = rng() * TURN;
    crown(kit, stand, Math.sin(a) * h * 0.18, h * (0.62 + rng() * 0.14), Math.cos(a) * h * 0.18, h * 0.17, rng);
  }
};

const palm = (kit: Kit, stand: Stand, h: number, rng: Rng): void => {
  const lean = (rng() - 0.5) * 0.3;
  const at = (t: number): Vec3 => from(stand, lean * h * t * t, h * t, 0);
  for (let k = 0; k < 4; k++) {
    const [a, b] = [at(k / 4), at((k + 1) / 4)];
    const w = 0.55;
    for (const [x, z] of [[1, 0], [0, 1]] as const) kit.face([add(a, vec(-x * w, 0, -z * w)), add(a, vec(x * w, 0, z * w)), add(b, vec(x * w, 0, z * w)), add(b, vec(-x * w, 0, -z * w))], '#8f7452');
  }
  const top = at(1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TURN + rng() * 0.3;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (out: number, up: number, side: number): Vec3 => add(top, vec(s * out + c * side, up, c * out - s * side));
    const long = h * 0.42;
    kit.face([p(0, 0, 0), p(long * 0.5, long * 0.2, 1.1), p(long * 0.5, long * 0.3, 0), p(long * 0.5, long * 0.2, -1.1)], LEAVES[i % 4]!);
    kit.face([p(long * 0.5, long * 0.2, 1.1), p(long * 0.5, long * 0.3, 0), p(long * 0.5, long * 0.2, -1.1), p(long, -long * 0.3, 0)], LEAVES[(i + 1) % 4]!);
  }
};

/** A big round head with its eyes shut. It is not asleep, it is thinking. */
const head = (kit: Kit, stand: Stand, s: number): void => {
  kit.lathe(stand, [0, -s * 0.2, 0], [[0, s * 0.7], [s * 0.4, s * 0.94], [s * 1.1, s * 0.96], [s * 1.6, s * 0.74], [s * 1.85, 0.1]], 10, STONE, 0, 0.5);
  kit.lathe(stand, [0, s * 1.05, 0], [[0, s * 1.02], [s * 0.3, s * 0.98]], 10, MOSS, 0, 0.5);
  kit.box(stand, [0, s * 0.5, s * 0.92], [s * 0.3, s * 0.5, s * 0.34], '#a89f82');
  kit.box(stand, [0, s * 0.18, s * 0.86], [s * 0.72, s * 0.16, s * 0.2], DARK);
  for (const x of [-1, 1]) {
    kit.box(stand, [x * s * 0.42, s * 0.82, s * 0.82], [s * 0.36, s * 0.08, s * 0.2], DARK);
    kit.box(stand, [x * s * 0.98, s * 0.4, 0], [s * 0.16, s * 0.6, s * 0.34], '#a89f82');
    kit.box(stand, [x * s * 1.08, s * 0.32, 0], [s * 0.1, s * 0.2, s * 0.2], JADE, 0.8);
  }
};

/** Sitting up, and pleased about something. */
const frog = (kit: Kit, stand: Stand, s: number): void => {
  const glow = 0.45;
  kit.box(stand, [0, -2, 0], [s * 2.6, 2.6 + s * 0.3, s * 2.6], STONE);
  const here = { ...stand, position: from(stand, 0, 0.6 + s * 0.3, 0) };
  kit.loft(here, 0, [[-s, s * 0.5, s * 0.3, s * 0.34], [-s * 0.4, s * 0.86, s * 0.52, s * 0.6], [s * 0.4, s * 0.8, s * 0.56, s * 0.9], [s, s * 0.62, s * 0.3, s * 1.02], [s * 1.2, s * 0.3, s * 0.12, s * 0.98]], GOLD, glow);
  for (const x of [-1, 1]) {
    kit.lathe(here, [x * s * 0.46, s * 1.3, s * 0.55], [[0, s * 0.24], [s * 0.2, s * 0.26], [s * 0.36, 0.05]], 7, GOLD, glow);
    kit.box(here, [x * s * 0.5, s * 1.4, s * 0.78], [s * 0.14, s * 0.2, s * 0.12], '#16301f');
    kit.loft(here, x * s * 0.86, [[-s * 0.9, s * 0.2, s * 0.2, s * 0.2], [-s * 0.3, s * 0.3, s * 0.42, s * 0.42], [s * 0.3, s * 0.16, s * 0.12, s * 0.12]], GOLD, glow);
    kit.box(here, [x * s * 0.62, 0, s * 0.74], [s * 0.2, s * 0.8, s * 0.2], GOLD, glow);
    kit.box(here, [x * s * 0.7, 0, s * 0.98], [s * 0.42, s * 0.1, s * 0.5], GOLD, glow);
  }
};

/** Ceiba: a jungle, the pyramids it has nearly swallowed, and the tree that the planet is named after. */
export const jungle: Place = {
  mood: {
    zenith: '#1c5a78', middle: '#6aa88c', horizon: '#f4e3a0', sun: '#ffe29a',
    rock: ['#3c4030', '#5a6640', '#5f8a3c', '#78a844'], left: '#ffc02e', right: '#2effb4', haze: 1150,
    road: { colour: '#4c4a40', marble: false }, heaven: 'day',
  },
  sun: new Vector3(0.56, 0.4, 0.72).normalize(),
  build: (scene, { track, obstacles }, paints) => {
    const { land } = obstacles!;
    return buildWild(scene, track, land, paints, 1492, ['#d8c39a', '#c8a878', '#e4d4ae', '#b98d5e'], '#a8803c', (kit, rng) => {
      for (const stand of roadside(track, land, rng, 260, 14, 200)) giant(kit, stand, 34 + rng() * 44, rng);
      for (const stand of roadside(track, land, rng, 150, 9, 70)) palm(kit, stand, 11 + rng() * 12, rng);
      // Ferns, wherever there is any room left.
      for (const stand of roadside(track, land, rng, 340, 6, 46)) {
        const s = 2 + rng() * 3.4;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TURN;
          const [c, d] = [Math.cos(a), Math.sin(a)];
          kit.face([from(stand, 0, 0.4, 0), from(stand, d * s * 0.6 + c * s * 0.22, s * 0.7, c * s * 0.6 - d * s * 0.22), from(stand, d * s * 1.2, s * 0.3, c * s * 1.2), from(stand, d * s * 0.6 - c * s * 0.22, s * 0.7, c * s * 0.6 + d * s * 0.22)], LEAVES[i % 4]!);
        }
      }
      // The pyramid that the road goes over.
      const crest = track.spots.reduce((a, b) => (b.position.y > a.position.y ? b : a));
      const big = upright(vec(crest.position.x, 16, crest.position.z), Math.atan2(crest.forward.x, crest.forward.z));
      pyramid(kit, big, 190, crest.position.y - 26, 44, false);
      for (const side of [-1, 1]) for (const z of [-28, 28]) frog(kit, { ...big, position: from(big, side * 37, crest.position.y - 26, z) }, 5.4);
      // Others, further into the trees.
      for (const p of scatter(track, rng, 8, 125, 290, 270)) {
        if (Math.hypot(p.x - 100, p.z + 560) < 230) continue;
        const half = 52 + rng() * 38;
        pyramid(kit, upright(vec(p.x, land.ground(p.x, p.z) - 6, p.z), rng() * TURN), half, half * (1 + rng() * 0.35), half * 0.24);
      }
      // The great tree. It holds up the sky, and there are people living in it.
      const root = upright(vec(100, land.ground(100, -560) - 6, -560));
      kit.lathe(root, [0, 0, 0], [[0, 62], [26, 36], [90, 25], [210, 22], [270, 34]], 12, '#9a8464', 0, 0.3);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TURN;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        for (const w of [-2.4, 2.4]) kit.face([from(root, s * 22 + c * w, 96, c * 22 - s * w), from(root, s * 22 + c * w, 0, c * 22 - s * w), from(root, s * 104 + c * w, 0, c * 104 - s * w), from(root, s * 52 + c * w, 34, c * 52 - s * w)], '#8a7456');
        // A branch, and what is on the end of it.
        const [out, up] = [120 + (i % 3) * 34, 262 + (i % 2) * 34];
        kit.face([from(root, c * 9, 226, -s * 9), from(root, -c * 9, 226, s * 9), from(root, s * out - c * 4, up, c * out + s * 4), from(root, s * out + c * 4, up, c * out - s * 4)], '#8a7456');
        kit.face([from(root, 0, 236, 0), from(root, 0, 214, 0), from(root, s * out, up - 6, c * out), from(root, s * out, up + 4, c * out)], '#9a8464');
        crown(kit, root, s * out, up, c * out, 74 + (i % 4) * 12, rng);
      }
      crown(kit, root, 0, 300, 0, 128, rng);
      for (let i = 0; i < 46; i++) {
        const [a, y] = [i * 2.4, 40 + (i / 46) * 180];
        const r = 25 + Math.max(0, 1 - y / 90) * 10;
        kit.box({ ...root, position: from(root, Math.sin(a) * r, y, Math.cos(a) * r) }, [0, 0, 0], [4.4, 5.4, 4.4], i % 5 ? '#ffc86a' : JADE, 1);
      }
      // Stones with carvings, facing whoever comes past.
      for (let s = 60; s < track.length; s += 118) {
        const spot = track.at(s);
        const side = Math.round(s / 118) % 2 ? 1 : -1;
        const at = from(level(spot), side * (spot.half + 11), 0, 0);
        const y = land.ground(at.x, at.z);
        if (spot.position.y - y > 22) continue;
        const stone = turned({ ...level(spot), position: vec(at.x, y - 2, at.z) }, side * -0.5);
        kit.box(stone, [0, 0, 0], [6.4, 17, 2.6], STONE);
        kit.box(stone, [0, 17, 0], [7.4, 1.6, 3.4], MOSS);
        for (let k = 0; k < 4; k++) for (const x of [-1.5, 1.5]) kit.box(stone, [x, 3.2 + k * 3.4, -1.4], [2, 2.2 - ((k + (x > 0 ? 1 : 0)) % 2) * 0.9, 0.3], (k + s) % 3 ? JADE : GOLD, 0.8);
      }
      for (const stand of roadside(track, land, rng, 14, 18, 50)) head(kit, stand, 5 + rng() * 5);
      for (const stand of roadside(track, land, rng, 12, 10, 24)) frog(kit, stand, 2 + rng() * 1.4);
      // The smallest museum in the galaxy, with its door open.
      const start = level(track.at(66));
      const p = from(start, -(track.at(66).half + 20), 0, 0);
      const museum = { ...start, position: vec(p.x, land.ground(p.x, p.z) - 1, p.z) };
      kit.box(museum, [0, 0, 0], [9, 8, 9], '#e8d8b4');
      kit.box(museum, [0, 8, 0], [11, 1.2, 11], '#c4704a');
      kit.box(museum, [4.6, 0, 0], [0.4, 5.6, 3], '#ffc86a', 1);
      kit.box(museum, [5.4, 9.2, 0], [0.6, 3.4, 8], GOLD, 0.7);
      // Fireflies, that have not noticed that it is daytime.
      const flies = new Kit();
      for (let i = 0; i < 900; i++) {
        const at = add(track.at(rng() * track.length).position, vec((rng() - 0.5) * 130, rng() * 32 - 4, (rng() - 0.5) * 130));
        const size = 0.16 + rng() * 0.22;
        flies.box(upright(at), [0, 0, 0], [size, size, size], rng() < 0.7 ? '#e8ff8a' : JADE, 1, [2 + rng() * 5, rng() * 60]);
      }
      // Macaws, in a hurry, and never quite together.
      const macaws = Array.from({ length: 12 }, (_, i) => {
        const bird = new Kit();
        const body = i % 3 === 0 ? '#2f6fe0' : '#e0342c';
        for (const side of [-1, 1]) {
          bird.face([vec(0, 0, 1), vec(side * 1.8, 0.9, 0.5), vec(side * 1.8, 0.9, -0.7), vec(0, 0, -0.8)], body, 0.3);
          bird.face([vec(side * 1.8, 0.9, 0.5), vec(side * 3.4, 1.9, -0.4), vec(side * 1.8, 0.9, -0.7)], '#ffd23f', 0.3);
        }
        bird.face([vec(-0.4, 0, 1.6), vec(0.4, 0, 1.6), vec(0.15, 0, -3.6), vec(-0.15, 0, -3.6)], body, 0.3);
        const mesh = finish(scene, bird, 'race-macaw', paints.solid());
        return { mesh, starts: track.length * ((i % 3) / 3) + (i >> 1) * 13 + rng() * 9, side: (rng() - 0.5) * 34, y: 23 + rng() * 11, beat: 11 + rng() * 3 };
      });
      return {
        meshes: [finish(scene, flies, 'race-flies', paints.solid()), ...macaws.map((m) => m.mesh)],
        tick: (time) => macaws.forEach(({ mesh, starts, side, y, beat }) => {
          const spot = track.at(starts + time * 34);
          const at = from(level(spot), side, y + Math.sin(time * 1.3 + starts) * 2, 0);
          mesh.position.set(at.x, at.y, at.z);
          mesh.rotation.y = Math.atan2(spot.forward.x, spot.forward.z);
          mesh.scaling.y = Math.sin(time * beat + starts);
        }),
      };
    });
  },
};
