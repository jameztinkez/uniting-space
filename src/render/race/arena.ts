import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { type Vec3, add, vec } from '../../sim/math';
import { type Stand, level } from '../../sim/race/land';
import { Kit, from } from './kit';
import { buildWild } from './scenery';
import { type Place, type Rng, TURN, finish, roadside, roomAt, scatter, upright } from './setting';

const CREAM = '#efe2c6';
const STONE = '#d9c4a0';
const SHADE = '#a88e6e';
const TERRACOTTA = '#b5583a';
const GOLD = '#e8b440';
const RED = '#b3202c';
const GREEN = '#1f8a66';

/** A wall with a round-topped way through it. `high` is the whole height, and `wide` the width of the way through. */
const archway = (kit: Kit, stand: Stand, [x, y, z]: [number, number, number], wide: number, high: number, deep: number, pier: number, hex: string): void => {
  const r = wide / 2;
  const spring = high - r - pier * 0.8;
  for (const side of [-1, 1]) kit.box(stand, [x + side * (r + pier / 2), y, z], [pier, high, deep], hex);
  const N = 7;
  const p = (a: number, d: number): Vec3 => from(stand, x + Math.cos(a) * r, y + spring + Math.sin(a) * r, z + d);
  const over = (a: number, d: number): Vec3 => from(stand, x + Math.cos(a) * r, y + high, z + d);
  for (let i = 0; i < N; i++) {
    const [a, b] = [(i / N) * Math.PI, ((i + 1) / N) * Math.PI];
    for (const d of [-deep / 2, deep / 2]) kit.face([p(a, d), p(b, d), over(b, d), over(a, d)], hex);
    kit.face([p(a, -deep / 2), p(b, -deep / 2), p(b, deep / 2), p(a, deep / 2)], SHADE);
  }
  kit.box(stand, [x, y + high, z], [wide + pier * 2.3, pier * 0.35, deep * 1.15], CREAM);
};

const column = (kit: Kit, stand: Stand, x: number, y: number, z: number, h: number, r: number, hex = CREAM): void => {
  kit.box(stand, [x, y, z], [r * 3, h * 0.05, r * 3], hex);
  kit.lathe(stand, [x, y + h * 0.05, z], [[0, r], [h * 0.4, r * 0.96], [h * 0.84, r * 0.8], [h * 0.88, r * 1.3]], 9, hex);
  kit.box(stand, [x, y + h * 0.93, z], [r * 2.9, h * 0.07, r * 2.9], hex);
};

/** Somebody important, holding something up. */
const statue = (kit: Kit, stand: Stand, x: number, y: number, z: number, h: number, hex: string, glow = 0.15): void => {
  kit.lathe(stand, [x, y, z], [[0, h * 0.17], [h * 0.42, h * 0.12], [h * 0.66, h * 0.17], [h * 0.76, h * 0.07]], 7, hex, glow);
  kit.lathe(stand, [x, y + h * 0.75, z], [[0, h * 0.05], [h * 0.05, h * 0.085], [h * 0.14, h * 0.08], [h * 0.19, 0.1]], 7, hex, glow);
  kit.box(stand, [x + h * 0.2, y + h * 0.6, z], [h * 0.07, h * 0.42, h * 0.07], hex, glow);
  kit.lathe(stand, [x + h * 0.2, y + h * 1.02, z], [[0, 0.1], [h * 0.05, h * 0.09], [h * 0.12, 0.1]], 6, GOLD, 0.6);
  kit.box(stand, [x - h * 0.2, y + h * 0.36, z], [h * 0.07, h * 0.3, h * 0.07], hex, glow);
};

/** A roof with two slopes, and gold on top. */
const temple = (kit: Kit, stand: Stand, s: number): void => {
  for (const [k, w] of [[0, 1.2], [1, 1.12], [2, 1.04]] as const) kit.box(stand, [0, k * s * 0.05 - (k ? 0 : 8), 0], [w * s, s * 0.05 + (k ? 0 : 8), w * s * 1.4], STONE);
  const y = s * 0.15;
  const h = s * 0.62;
  kit.box(stand, [0, y, 0], [s * 0.62, h, s * 1.02], '#e4d0ac');
  for (const z of [-1, 1]) kit.box(stand, [0, y, z * s * 0.513], [s * 0.2, h * 0.72, 0.4], '#ffcf80', 1);
  for (let i = 0; i < 6; i++) for (const z of [-1, 1]) column(kit, stand, (i / 5 - 0.5) * s * 0.9, y, z * s * 0.62, h, s * 0.045);
  for (let i = 1; i < 7; i++) for (const x of [-1, 1]) column(kit, stand, x * s * 0.45, y, (i / 7 - 0.5) * s * 1.24, h, s * 0.045);
  kit.box(stand, [0, y + h, 0], [s, s * 0.09, s * 1.36], CREAM);
  const top = y + h + s * 0.09;
  const p = (x: number, up: number, z: number): Vec3 => from(stand, x * s * 0.53, top + up * s * 0.24, z * s * 0.7);
  for (const z of [-1, 1]) {
    kit.face([p(-1, 0, z), p(1, 0, z), p(0, 1, z)], RED);
    kit.lathe(stand, [0, top + s * 0.24, z * s * 0.7], [[0, s * 0.02], [s * 0.05, s * 0.05], [s * 0.12, 0.1]], 6, GOLD, 0.6);
  }
  for (const x of [-1, 1]) kit.face([p(x, 0, -1), p(x, 0, 1), p(0, 1, 1), p(0, 1, -1)], TERRACOTTA);
};

const cypress = (kit: Kit, stand: Stand, h: number, rng: Rng): void => {
  kit.lathe(stand, [0, 0, 0], [[0, h * 0.03], [h * 0.12, h * 0.03]], 5, '#6e4a34');
  kit.lathe(stand, [0, h * 0.1, 0], [[0, h * 0.05], [h * 0.22, h * 0.12], [h * 0.55, h * 0.1], [h * 0.9, 0.05]], 7, ['#3f6a3a', '#4a7540', '#375f38'][Math.floor(rng() * 3)]!, 0, 0.4);
};

/** A pine like an open umbrella. */
const umbrella = (kit: Kit, stand: Stand, h: number, rng: Rng): void => {
  kit.lathe(stand, [0, 0, 0], [[0, h * 0.045], [h * 0.8, h * 0.03]], 5, '#7a5238');
  kit.lathe(stand, [0, h * 0.72, 0], [[0, h * 0.06], [h * 0.08, h * 0.4], [h * 0.18, h * 0.42], [h * 0.3, h * 0.2], [h * 0.33, 0.05]], 9, rng() < 0.5 ? '#5a8a44' : '#4c7a3e', 0, 0.5);
};

/** Casus: an arena with two sides to it, and everything else that both Houses have built to look important. */
export const arena: Place = {
  mood: {
    zenith: '#1f57b0', middle: '#6fa4d8', horizon: '#ffd08c', sun: '#ffcf8c',
    rock: ['#7a4428', '#b06a3c', '#cf9458', '#a8a04e'], left: '#ff4a48', right: '#3cf0a8', haze: 1900,
    road: { colour: '#7a614c', marble: false }, heaven: 'day',
  },
  sun: new Vector3(-0.5, 0.55, -0.62).normalize(),
  build: (scene, { track, obstacles }, paints) => {
    const { land } = obstacles!;
    const on = (x: number, z: number, facing = 0): Stand => upright(vec(x, land.ground(x, z) - 0.5, z), facing);
    return buildWild(scene, track, land, paints, 753, ['#efe0c4', '#e2cba4', '#f2e6d0', '#d9b88a'], TERRACOTTA, (kit, rng) => {
      // The wall of the arena, two arches high, behind the seats and round both ends.
      for (let s = -430; s < 2080; s += 30) {
        const stand = level(track.at(s));
        const x = track.at(s).half + 50;
        const foot = { ...stand, position: vec(stand.position.x, stand.position.y - 14, stand.position.z) };
        for (const up of [0, 27]) archway(kit, foot, [x, up, 0], 15, 26, 9, 7, up ? CREAM : STONE);
        if (Math.round(s / 30) % 2 === 0) statue(kit, foot, x, 56, 0, 13, STONE);
        else {
          kit.box(foot, [x, 54, 0], [0.8, 26, 0.8], SHADE);
          kit.box(foot, [x, 66, 3.6], [0.3, 13, 6.4], Math.round(s / 30) % 4 === 1 ? RED : GREEN, 0.25);
        }
      }
      // Down the middle, between the two straights: what the Houses have won, mostly from each other.
      const middle = upright(vec(150, land.ground(150, -690) + 2, -690), Math.PI / 2);
      kit.box(middle, [0, -14, 0], [34, 20, 1000], STONE);
      kit.box(middle, [0, 6, 0], [38, 1.6, 1006], CREAM);
      for (const [z, h] of [[-330, 74], [0, 118], [330, 74]] as const) {
        kit.box(middle, [0, 7.6, z], [22, 9, 22], CREAM);
        kit.lathe(middle, [0, 16.6, z], [[0, 8], [h * 0.92, 4.6], [h, 0.1]], 4, z ? '#d8a890' : '#e8c8a0', 0, 0);
        kit.lathe(middle, [0, 16.6 + h * 0.92, z], [[0, 4.9], [h * 0.09, 0.1]], 4, GOLD, 0.7);
      }
      for (const [i, z] of [-460, -400, -250, -190, -110, 110, 190, 250, 400, 460].entries()) {
        column(kit, middle, 0, 7.6, z, 34, 3);
        statue(kit, middle, 0, 41.6, z, 20, i % 2 ? '#e0574a' : '#4ab890', 0.2);
      }
      // Seven gold dolphins, to count the laps with. There are only two laps.
      for (const z of [-56, 56]) {
        for (const x of [-10, 10]) for (const y of [-22, 22]) kit.box(middle, [x, 7.6, z + y], [2, 26, 2], CREAM);
        kit.box(middle, [0, 33.6, z], [24, 1.6, 50], CREAM);
        for (let i = 0; i < 7; i++) {
          const at = { ...middle, position: from(middle, 0, 38, z + (i - 3) * 6.6) };
          kit.loft(at, 0, [[-2.6, 0.3, 1.6, 2.4], [-1.6, 0.5, 0.5, 1], [0, 1.1, 1.2, 0], [1.6, 0.9, 0.9, -0.5], [3, 0.2, 0.2, -1.4]], GOLD, 0.6);
        }
      }
      // Arches under the aqueduct, all the way down to the ground.
      for (let s = 0; s < track.length; s += 34) {
        const spot = track.at(s);
        if (spot.position.y < 92 || spot.position.y > 128 || Math.abs(spot.right.y) > 0.5) continue;
        const flat = level(spot);
        const low = Math.min(land.ground(spot.position.x, spot.position.z), spot.position.y - 40) - 8;
        // Along the road, so it is the sides that have the holes in them.
        const side: Stand = { ...flat, right: flat.forward, forward: flat.right, position: vec(spot.position.x, low, spot.position.z) };
        // The road leans in its bends and climbs, so the top stays under the lowest corner of it.
        const h = spot.position.y - 5 - Math.abs(spot.right.y) * spot.half * 0.75 - Math.abs(spot.forward.y) * 13 - low;
        const tier = h * 0.56;
        archway(kit, side, [0, 0, 0], 24, tier, spot.half * 1.5, 5, STONE);
        for (const x of [-8.5, 8.5]) archway(kit, side, [x, tier, 0], 11, h - tier, spot.half * 1.35, 3, CREAM);
      }
      // One great gate on the way out, with four horses that nobody has ever been able to steer.
      const gate = track.at(track.length * 0.505);
      const g = { ...level(gate), position: vec(gate.position.x, gate.position.y - 16, gate.position.z) };
      archway(kit, g, [0, 0, 0], gate.half * 2 + 14, 68, 16, 17, CREAM);
      kit.box(g, [0, 73, 0], [gate.half * 2 + 40, 15, 14], STONE);
      for (const side of [-1, 1]) for (const [y, hex] of [[20, RED], [34, GREEN]] as const) kit.box(g, [side * (gate.half + 15.5), y, -8.4], [10, 11, 0.5], hex, 0.3);
      for (const x of [-9, -3, 3, 9]) {
        const horse = { ...g, position: from(g, x, 91, -2) };
        kit.loft(horse, 0, [[-4, 0.8, 1, 1], [-2, 1.4, 1.8, 0], [2, 1.4, 1.9, 0.6], [4, 0.9, 1.6, 3], [5, 0.6, 0.9, 5.4], [7, 0.4, 0.5, 5]], GOLD, 0.45);
        for (const [z, y] of [[-3, -3], [3, -2]] as const) for (const w of [-0.7, 0.7]) kit.box(horse, [w, y, z], [0.5, 3.4, 0.5], GOLD, 0.45);
      }
      // The country round about.
      for (const stand of roadside(track, land, rng, 170, 24, 170)) cypress(kit, stand, 16 + rng() * 16, rng);
      for (const stand of roadside(track, land, rng, 110, 18, 150)) umbrella(kit, stand, 13 + rng() * 12, rng);
      for (const stand of roadside(track, land, rng, 60, 12, 60)) {
        // Older columns, that have had enough.
        const h = 5 + rng() * 14;
        kit.box(stand, [0, 0, 0], [3.6, 1, 3.6], STONE);
        kit.lathe(stand, [0, 1, 0], [[0, 1.2], [h, 1.05], [h + 0.4, 0.4]], 8, CREAM);
        if (rng() < 0.4) kit.box(stand, [4, 0.2, 1], [2.2, 2, 8], STONE);
      }
      for (const p of scatter(track, rng, 9, 95, 230, 260)) {
        if (p.z < -380 && p.x > -500 && p.x < 1100) continue;
        temple(kit, on(p.x, p.z, rng() * TURN), 44 + rng() * 26);
      }
      // An avenue, all the way home. Each House has planted its own trees, and its own flags.
      for (let s = track.length * 0.42; s < track.length * 0.95; s += 37) {
        const [spot, k] = [track.at(s), Math.round(s / 37)];
        for (const side of [-1, 1]) {
          const at = from(level(spot), side * (spot.half + 10), 0, 0);
          const y = land.ground(at.x, at.z);
          if (Math.abs(spot.position.y - y) > 26 || roomAt(track, at.x, at.z) < 7) continue;
          const here = { ...level(spot), position: vec(at.x, y - 1, at.z) };
          const tall = Math.max(0, spot.position.y - y);
          if (k % 3 === 0) {
            kit.box(here, [0, 0, 0], [5, tall + 2, 5], STONE);
            statue(kit, here, 0, tall + 2, 0, 13, STONE);
          } else if (k % 3 === 1) cypress(kit, here, tall + 24, rng);
          else {
            kit.box(here, [0, 0, 0], [0.8, tall + 24, 0.8], SHADE);
            kit.box(here, [side * 3.4, tall + 11, 0], [6, 12, 0.3], side > 0 ? GREEN : RED, 0.25);
            kit.lathe(here, [0, tall + 24, 0], [[0, 0.3], [0.8, 1.3], [2, 0.1]], 6, GOLD, 0.6);
          }
        }
      }
      // Petals, thrown by both sides, at both sides.
      const petals = new Kit();
      for (let i = 0; i < 900; i++) {
        const spot = track.at(-300 + rng() * 2300);
        const at = add(spot.position, vec((rng() - 0.5) * 110, rng() * 34, (rng() - 0.5) * 110));
        const size = 0.25 + rng() * 0.3;
        petals.box(upright(at, rng() * TURN), [0, 0, 0], [size, 0.06, size], ['#e8404a', '#3cc890', '#fff2dc'][i % 3]!, 0.5, [3 + rng() * 5, rng() * 60]);
      }
      // Doves, going round and round. Somebody let them out too early.
      const doves = Array.from({ length: 9 }, (_, i) => {
        const bird = new Kit();
        const v = (x: number, y: number, z: number): Vec3 => vec(x, y, z);
        for (const side of [-1, 1]) bird.face([v(0, 0, 1), v(side * 2.6, 1.4, 0.2), v(side * 2.2, 1.2, -0.7), v(0, 0, -0.6)], '#ffffff', 0.35);
        bird.face([v(-0.35, 0, 1.4), v(0.35, 0, 1.4), v(0.2, 0, -1.6), v(-0.2, 0, -1.6)], '#f4f4f4', 0.35);
        const mesh = finish(scene, bird, 'race-dove', paints.solid());
        mesh.scaling.setAll(1.4);
        return { mesh, r: 130 + i * 9 + rng() * 40, y: 74 + rng() * 40, starts: i * 0.21 + rng() * 0.1 };
      });
      const heart = middle.position;
      return {
        meshes: [finish(scene, petals, 'race-petals', paints.solid()), ...doves.map((d) => d.mesh)],
        tick: (time) => doves.forEach(({ mesh, r, y, starts }) => {
          const a = time * 0.16 + starts;
          mesh.position.set(heart.x + Math.sin(a) * r * 2.2, y + 40 + Math.sin(time * 0.7 + starts * 9) * 5, heart.z + Math.cos(a) * r);
          mesh.rotation.y = Math.atan2(Math.cos(a) * 2.2, -Math.sin(a));
          mesh.scaling.y = 1.4 * Math.sin(time * 9 + starts * 20);
        }),
      };
    }, [CREAM, STONE, RED]);
  },
};

