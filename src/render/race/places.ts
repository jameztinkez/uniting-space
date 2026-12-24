import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, add, lerp, scale, vec } from '../../sim/math';
import type { RacePlace } from '../../sim/race/events';
import type { Stand } from '../../sim/race/land';
import type { Race } from '../../sim/race/race';
import type { Spot, Track } from '../../sim/race/track';
import { createRng } from '../../sim/rng';
import { Kit, from } from './kit';
import { type Scenery, buildCanyon, buildPads, buildRoad, chevrons, gantry, seats } from './scenery';
import type { Mood, RacePaints } from './shaders';

/** What a race looks like: its light, and everything round its track. */
export interface Place {
  mood: Mood;
  sun: Vector3;
  build(scene: Scene, race: Race, paints: RacePaints): Scenery;
}

const TURN = Math.PI * 2;
type Rng = () => number;
const upright = (position: Vec3, facing = 0): Stand => ({
  position, up: vec(0, 1, 0), right: vec(Math.cos(facing), 0, -Math.sin(facing)), forward: vec(Math.sin(facing), 0, Math.cos(facing)),
});

/** A wide sheet, with smaller pieces near the middle, for the sea far below. */
const buildSea = (scene: Scene, paints: RacePaints, kind: 'melt' | 'clouds', height: number): Mesh => {
  const N = kind === 'clouds' ? 88 : 24;
  const positions: number[] = [];
  const indices: number[] = [];
  const spread = (i: number): number => {
    const t = (i / N) * 2 - 1;
    return Math.sign(t) * (Math.abs(t) * 1500 + Math.abs(t) ** 3 * 5200);
  };
  for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
    positions.push(spread(a), 0, spread(b));
    if (a === N || b === N) continue;
    const i = b * (N + 1) + a;
    indices.push(i, i + 1, i + N + 1, i + 1, i + N + 2, i + N + 1);
  }
  const mesh = new Mesh('race-sea', scene);
  const data = new VertexData();
  Object.assign(data, { positions, indices });
  data.applyToMesh(mesh);
  mesh.material = paints.sea(kind, height);
  return mesh;
};

/** Metres from a place to the nearest bit of track, whatever the height, less half its width. */
const roomAt = (track: Track, x: number, z: number): number => {
  let least = Infinity;
  for (let i = 0; i < track.spots.length; i += 5) {
    const { position: p, half } = track.spots[i]!;
    least = Math.min(least, Math.hypot(p.x - x, p.z - z) - half);
  }
  return least;
};

/** Places scattered round the track, none too near it or to each other. */
const scatter = (track: Track, rng: Rng, count: number, near: number, far: number, apart: number): Vec3[] => {
  const found: Vec3[] = [];
  for (let tries = 0; found.length < count && tries < count * 40; tries++) {
    const { position: p, half } = track.spots[Math.floor(rng() * track.spots.length)]!;
    const [a, out] = [rng() * TURN, half + near + rng() * (far - near)];
    const [x, z] = [p.x + Math.sin(a) * out, p.z + Math.cos(a) * out];
    if (roomAt(track, x, z) < near || found.some((f) => Math.hypot(f.x - x, f.z - z) < apart)) continue;
    found.push(vec(x, p.y, z));
  }
  return found;
};

/** True where the track is about the right way up. */
const isUp = (spot: Spot): boolean => spot.up.y > 0.55;

const finish = (scene: Scene, kit: Kit, name: string, material: ReturnType<RacePaints['solid']>): Mesh => {
  const mesh = kit.build(name, scene);
  mesh.material = material;
  return mesh;
};

/** Hoops all the way round the track, closer together where it turns over. `each` draws one. */
const hoops = (track: Track, each: (spot: Spot, i: number) => void): void => {
  let next = 260;
  let i = 0;
  for (let s = 0; s < track.length - 60; s += track.gap) {
    if (s < next) continue;
    const spot = track.at(s);
    each(spot, i++);
    next = s + (spot.up.y < 0.75 ? 84 : 250);
  }
};

/** The parts every place has: people by the start, lights over it, the road and what is painted on it. */
const common = (scene: Scene, track: Track, paints: RacePaints, kit: Kit, rng: Rng, stone: readonly [string, string, string]): { meshes: Mesh[]; lights: Vec3[] } => {
  const crowd = new Kit();
  for (const [start, count, side] of [[-70, 5, 1], [-28, 6, -1]] as const) seats(kit, crowd, track, start, count, side, rng, paints.mood, stone);
  const lights = gantry(kit, track);
  chevrons(kit, track, 1 / 330);
  const people = finish(scene, crowd, 'race-crowd', paints.solid());
  return { meshes: [buildRoad(scene, track, paints), people, buildPads(scene, track, paints)], lights };
};

/* ---------------------------------------------------------------- The Foundry ------------------------------------- */

const FORGE: Mood = {
  zenith: '#0a0810', middle: '#34131c', horizon: '#c8481c', sun: '#ff8a40',
  rock: ['#1a1416', '#2a1d1e', '#3a2726', '#4c322c'], left: '#ff7a1c', right: '#2ee6ff', haze: 1500,
  road: { colour: '#17171f', marble: false }, heaven: 'smoke',
};
const IRON = '#4a3f45';
const STEEL = '#6b6068';
const RUST = '#7c4630';
const HOT = '#ff8a2c';
const MELT = -190;

/** A gear lying in its own X and Y, `r` across the middle. */
const gear = (kit: Kit, r: number, teeth: number, thick: number, hex: string): void => {
  const at = (a: number, d: number, z: number): Vec3 => vec(Math.sin(a) * d, Math.cos(a) * d, z);
  const step = TURN / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    // Half a tooth, then half a gap.
    for (const [b, c, d] of [[a, a + step * 0.5, r * 1.12], [a + step * 0.5, a + step, r]] as const) {
      for (const z of [-thick, thick]) kit.face([at(b, r * 0.72, z), at(c, r * 0.72, z), at(c, d, z), at(b, d, z)], hex);
      kit.face([at(b, d, -thick), at(c, d, -thick), at(c, d, thick), at(b, d, thick)], hex);
      kit.face([at(b, r * 0.72, -thick), at(c, r * 0.72, -thick), at(c, r * 0.72, thick), at(b, r * 0.72, thick)], HOT, 0.7);
    }
    kit.face([at(a, r, -thick), at(a, r * 1.12, -thick), at(a, r * 1.12, thick), at(a, r, thick)], hex);
    kit.face([at(a + step * 0.5, r, -thick), at(a + step * 0.5, r * 1.12, -thick), at(a + step * 0.5, r * 1.12, thick), at(a + step * 0.5, r, thick)], hex);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TURN;
    const w = 0.09;
    for (const z of [-thick * 0.6, thick * 0.6]) kit.face([at(a - w * 2.4, r * 0.2, z), at(a + w * 2.4, r * 0.2, z), at(a + w, r * 0.74, z), at(a - w, r * 0.74, z)], IRON);
  }
  for (const z of [-thick * 1.3, thick * 1.3]) kit.face(Array.from({ length: 10 }, (_, i) => at((i / 10) * TURN, r * 0.24, z)), RUST);
};

/** A chimney with a collar of windows and a hot mouth. */
const chimney = (kit: Kit, { x, z }: Vec3, tall: number, r: number, rng: Rng): void => {
  const stand = upright(vec(x, MELT - 10, z), rng() * TURN);
  const h = tall - MELT;
  kit.lathe(stand, [0, 0, 0], [[0, r * 1.5], [h * 0.12, r * 1.12], [h * 0.5, r * 0.9], [h * 0.9, r * 0.8], [h * 0.93, r * 1.02], [h, r * 1.02]], 10, rng() < 0.5 ? IRON : RUST);
  kit.lathe(stand, [0, 0, 0], [[h * 0.985, r * 0.98], [h * 0.97, r * 0.2]], 10, HOT, 1);
  for (const share of [0.3, 0.52, 0.74]) {
    kit.lathe(stand, [0, 0, 0], [[h * share, r * 1.06], [h * share + 3, r * 1.12], [h * share + 6, r * 1.06]], 10, STEEL);
    for (let i = 0; i < 10; i++) {
      if (rng() < 0.3) continue;
      const a = ((i + 0.5) / 10) * TURN;
      const out = r * 1.02;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const p = (w: number, y: number): Vec3 => from(stand, s * out + c * w, h * share + y, c * out - s * w);
      kit.face([p(-1.6, 12), p(1.6, 12), p(1.6, 19), p(-1.6, 19)], rng() < 0.75 ? '#ffb35c' : '#5cf0ff', 1);
    }
  }
};

/** A great bucket on a gantry, always pouring. */
const crucible = (kit: Kit, pours: Kit, at: Vec3, tall: number, rng: Rng): void => {
  const stand = upright(vec(at.x, MELT, at.z), rng() * TURN);
  const h = tall - MELT;
  for (const x of [-46, 46]) {
    for (const z of [-14, 14]) kit.box(stand, [x, 0, z], [6, h + 20, 6], IRON);
    for (let y = 30; y < h; y += 46) kit.box(stand, [x, y, 0], [5, 4, 26], RUST);
  }
  kit.box(stand, [0, h + 14, 0], [104, 9, 36], STEEL);
  kit.box(stand, [0, h + 12.4, -18.4], [98, 1.6, 0.6], '#2ee6ff', 1);
  kit.lathe(stand, [0, h - 40, 0], [[0, 12], [6, 21], [40, 27], [44, 29]], 12, RUST);
  kit.lathe(stand, [0, h - 40, 0], [[41, 26], [40, 1]], 12, '#ffb14a', 1);
  kit.box(stand, [0, h - 12, 0], [66, 5, 5], STEEL);
  // Over the lip and down.
  const [top, w] = [h + 2, 5.5];
  for (const [a, b] of [[1, 0], [0, 1]] as const) {
    pours.face([from(stand, -a * w, 0, 31 - b * w), from(stand, a * w, 0, 31 + b * w), from(stand, a * w * 0.7, top, 29 + b * w * 0.7), from(stand, -a * w * 0.7, top, 29 - b * w * 0.7)], HOT, 1, [-1, 0, 1, 0, 1, top / 60, -1, top / 60]);
  }
  kit.lathe(stand, [0, 0, 31], [[2, 24], [7, 9]], 10, '#ffd08a', 1);
};

const forge: Place = {
  mood: FORGE,
  sun: new Vector3(0.66, 0.34, 0.56).normalize(),
  build: (scene, { track }, paints) => {
    const rng = createRng(77);
    const kit = new Kit();
    const pours = new Kit();
    const { meshes, lights } = common(scene, track, paints, kit, rng, ['#574a50', '#413840', '#2b272f']);
    // Magnets that hold the racers on.
    hoops(track, (spot, i) => {
      const [r, n] = [spot.half + 9, 8];
      const hex = i % 2 ? FORGE.left : FORGE.right;
      const p = (k: number, d: number, z: number): Vec3 => {
        const a = ((k + 0.5) / n) * TURN;
        return from(spot, Math.sin(a) * d, Math.cos(a) * d * 0.86 + 5, z);
      };
      for (let k = 0; k < n; k++) {
        for (const z of [-2.2, 2.2]) kit.face([p(k, r, z), p(k + 1, r, z), p(k + 1, r + 3.4, z), p(k, r + 3.4, z)], IRON);
        kit.face([p(k, r + 3.4, -2.2), p(k + 1, r + 3.4, -2.2), p(k + 1, r + 3.4, 2.2), p(k, r + 3.4, 2.2)], RUST);
        kit.face([p(k, r, -1.1), p(k + 1, r, -1.1), p(k + 1, r, 1.1), p(k, r, 1.1)], hex, 1);
        // A coil at every corner.
        const c = p(k, r + 1.7, 0);
        kit.box({ ...spot, position: c }, [0, -2.2, 0], [4.4, 4.4, 7], STEEL);
      }
    });
    // Legs, wherever there is nothing underneath.
    for (let s = 80; s < track.length; s += 150) {
      const spot = track.at(s);
      if (!isUp(spot)) continue;
      const crossed = track.spots.some(({ position: p, half }) => p.y < spot.position.y - 8 && Math.hypot(p.x - spot.position.x, p.z - spot.position.z) < half + 14);
      if (crossed) continue;
      const stand = upright(vec(spot.position.x, MELT, spot.position.z), Math.atan2(spot.forward.x, spot.forward.z));
      const h = spot.position.y - 4 - MELT;
      kit.box(stand, [0, 0, 0], [9, h, 9], IRON);
      for (let y = 40; y < h - 20; y += 60) kit.box(stand, [0, y, 0], [11, 5, 11], RUST);
      kit.box(spot, [0, -6.5, 0], [spot.half * 1.7, 3.2, 8], STEEL);
    }
    for (const p of scatter(track, rng, 34, 44, 420, 95)) chimney(kit, p, p.y + 40 + rng() * 230, 17 + rng() * 20, rng);
    for (const p of scatter(track, rng, 9, 70, 210, 260)) crucible(kit, pours, p, p.y + 50 + rng() * 60, rng);
    // Far away there is only more of the same.
    for (let i = 0; i < 26; i++) {
      const [a, out] = [rng() * TURN, 1700 + rng() * 900];
      chimney(kit, vec(Math.sin(a) * out, 0, Math.cos(a) * out), 260 + rng() * 420, 50 + rng() * 60, rng);
    }
    // Sparks that rise and fall.
    const sparks = new Kit();
    for (let i = 0; i < 520; i++) {
      const spot = track.at(rng() * track.length);
      const at = add(spot.position, vec((rng() - 0.5) * 240, (rng() - 0.35) * 90, (rng() - 0.5) * 240));
      const size = 0.3 + rng() * 0.6;
      sparks.box(upright(at), [0, 0, 0], [size, size, size], rng() < 0.7 ? '#ffb04a' : '#ff6a2a', 1, [9 + rng() * 16, rng() * 60]);
    }
    const gears = scatter(track, rng, 7, 118, 200, 420).map((p, i) => {
      const r = 80 + rng() * 34;
      const wheel = new Kit();
      gear(wheel, r, 18, 7, i % 2 ? RUST : STEEL);
      const mesh = finish(scene, wheel, 'race-gear', paints.solid(0.2));
      mesh.position.set(p.x, p.y + 10, p.z);
      mesh.rotation.y = rng() * TURN;
      const post = upright(vec(p.x, MELT, p.z), mesh.rotation.y);
      for (const z of [-15, 15]) kit.box(post, [0, 0, z], [12, p.y + 16 - MELT, 6], IRON);
      kit.box(post, [0, p.y + 4 - MELT, 0], [9, 9, 34], STEEL);
      return { mesh, pace: (i % 2 ? 1 : -1) * (0.16 + rng() * 0.16) };
    });
    const streams = pours.build('race-pours', scene);
    streams.hasVertexAlpha = true;
    streams.material = paints.glow('pour', 1);
    const solid = paints.solid(0.16);
    return {
      meshes: [buildSea(scene, paints, 'melt', MELT), ...meshes, finish(scene, kit, 'race-built', solid), finish(scene, sparks, 'race-sparks', paints.solid()), streams, ...gears.map((g) => g.mesh)],
      lights,
      tick: (time) => gears.forEach(({ mesh, pace }) => (mesh.rotation.z = time * pace)),
    };
  },
};

/* ---------------------------------------------------------------- Vrindavan --------------------------------------- */

const DAWN: Mood = {
  zenith: '#27337e', middle: '#a46fb4', horizon: '#ffd3a2', sun: '#ffe2ac',
  rock: ['#5a4a6a', '#7a6a72', '#8fae6a', '#a8cc7a'], left: '#ffb02e', right: '#22d6bc', haze: 2300,
  road: { colour: '#8f8698', marble: true }, heaven: 'dawn',
};
const GOLD = '#e8b23c';
const PETAL = ['#ffe3ee', '#ff9cc0', '#e8568e'] as const;
const CLOUDS = -210;

/** One petal: broad in the middle, cupped, and pointed at the end. Leans out by `open` radians. */
const petal = (kit: Kit, stand: Stand, turn: number, r: number, long: number, wide: number, open: number, hexes: readonly string[]): void => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const ROWS = 5;
  const point = (row: number, side: number): Vec3 => {
    const t = row / ROWS;
    const bend = open * (0.45 + 0.75 * t);
    const [out, up] = [r + Math.sin(bend) * long * t, Math.cos(bend) * long * t];
    const w = wide * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.84)) ** 0.8 * (t === 1 ? 0.02 : 1);
    const cup = Math.abs(side) * w * 0.32;
    return from(stand, s * (out - cup) + c * side * w, up + cup * 0.4, c * (out - cup) - s * side * w);
  };
  for (let row = 0; row < ROWS; row++) for (const [a, b] of [[-1, 0], [0, 1]] as const) {
    kit.face([point(row, a), point(row, b), point(row + 1, b), point(row + 1, a)], hexes[Math.min(hexes.length - 1, Math.floor((row / ROWS) * hexes.length))]!, 0.22);
  }
};

const lotus = (kit: Kit, position: Vec3, size: number, turn: number, hexes: readonly string[] = PETAL, tilt?: Stand): void => {
  const stand = tilt ?? upright(position, turn);
  for (const [n, r, long, wide, open, off] of [[12, 0.2, 1, 0.24, 1.2, 0], [10, 0.16, 0.92, 0.22, 0.86, 0.5], [8, 0.1, 0.8, 0.19, 0.48, 0.2]] as const) {
    for (let i = 0; i < n; i++) petal(kit, stand, ((i + off) / n) * TURN, r * size, long * size, wide * size, open, hexes);
  }
  kit.lathe(stand, [0, 0, 0], [[0, size * 0.2], [size * 0.16, size * 0.2], [size * 0.2, size * 0.15]], 12, GOLD, 0.35);
  kit.lathe(stand, [0, 0, 0], [[size * 0.2, size * 0.15], [size * 0.21, 0.1]], 12, '#ffe08a', 0.9);
};

/** A temple: curved towers with gold on top, over a hall of pillars. */
const temple = (kit: Kit, stand: Stand, size: number, hex: string): void => {
  const tower = (x: number, z: number, y: number, r: number, h: number): void => {
    // The sides curve in towards the top, with ribs all the way up.
    const rings: [number, number][] = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      rings.push([h * t, r * (1 - t ** 2.1 * 0.78) * (k % 2 ? 1 : 0.955)]);
    }
    kit.lathe(stand, [x, y, z], rings, 8, hex);
    kit.lathe(stand, [x, y + h, z], [[0, r * 0.2], [r * 0.1, r * 0.4], [r * 0.24, r * 0.4], [r * 0.34, r * 0.18]], 12, '#f3e2c4');
    kit.lathe(stand, [x, y + h + r * 0.34, z], [[0, r * 0.1], [r * 0.16, r * 0.18], [r * 0.3, r * 0.1], [r * 0.62, 0.05]], 8, GOLD, 0.45);
  };
  const s = size;
  for (const [w, y, h] of [[1.5, 0, 0.06], [1.36, 0.06, 0.06], [1.22, 0.12, 0.06]] as const) kit.box(stand, [0, y * s, 0], [w * s, h * s, w * s], '#e9d9bf');
  kit.box(stand, [0, 0.18 * s, 0], [0.8 * s, 0.34 * s, 0.8 * s], hex);
  for (const x of [-1, 1]) for (let k = -2; k <= 2; k++) for (const [a, b] of [[x * 0.54, k * 0.27], [k * 0.27, x * 0.54]] as const) {
    kit.lathe(stand, [a * s, 0.18 * s, b * s], [[0, 0.034 * s], [0.02 * s, 0.022 * s], [0.3 * s, 0.022 * s], [0.34 * s, 0.036 * s]], 6, '#f6ead2');
  }
  kit.box(stand, [0, 0.52 * s, 0], [1.24 * s, 0.05 * s, 1.24 * s], '#e9d9bf');
  // A warm light inside.
  for (const [x, z, w, l] of [[0, 0.405, 0.2, 0.01], [0, -0.405, 0.2, 0.01], [0.405, 0, 0.01, 0.2], [-0.405, 0, 0.01, 0.2]] as const) kit.box(stand, [x * s, 0.18 * s, z * s], [w * s, 0.26 * s, l * s], '#ffc868', 1);
  tower(0, 0, 0.57 * s, 0.34 * s, 1.15 * s);
  for (const x of [-1, 1]) for (const z of [-1, 1]) tower(x * 0.45 * s, z * 0.45 * s, 0.57 * s, 0.16 * s, 0.48 * s);
};

/** A white cow with a garland on. */
const cow = (kit: Kit, stand: Stand, x: number, z: number, y = 0): void => {
  const white = '#f8f4ea';
  kit.box(stand, [x, y + 1.1, z], [1.3, 1.4, 2.7], white);
  for (const a of [-0.42, 0.42]) for (const b of [-1, 1]) kit.box(stand, [x + a, y, z + b], [0.32, 1.2, 0.32], white);
  kit.box(stand, [x, y + 2.1, z + 1.75], [0.78, 0.85, 1.05], white);
  kit.box(stand, [x, y + 2.05, z + 2.3], [0.6, 0.45, 0.3], '#e8a9a0');
  kit.box(stand, [x, y + 1.7, z + 1.28], [1.5, 1.2, 0.3], '#ff9a2c', 0.3);
  for (const a of [-0.45, 0.45]) kit.box(stand, [x + a, y + 2.9, z + 1.6], [0.14, 0.6, 0.14], GOLD, 0.3);
  kit.box(stand, [x, y + 2.5, z - 0.6], [0.8, 0.45, 0.9], white);
};

/** An island in the air, green on top, with rock hanging under it. Gives back where the grass is. */
const island = (kit: Kit, p: Vec3, r: number, rng: Rng): Stand => {
  const stand = upright(p, rng() * TURN);
  const N = 14;
  const edge = Array.from({ length: N }, () => 0.86 + rng() * 0.26);
  const at = (i: number, d: number, y: number): Vec3 => {
    const a = (i / N) * TURN;
    const e = edge[i % N]!;
    return from(stand, Math.sin(a) * r * d * e, y, Math.cos(a) * r * d * e);
  };
  const levels = [[1, 0], [1.03, -r * 0.08], [0.82, -r * 0.34], [0.5, -r * 0.62 - rng() * r * 0.1], [0.2, -r * 0.94], [0.02, -r * 1.2]] as const;
  for (let i = 0; i < N; i++) {
    kit.face([at(i, 0, 0), at(i + 1, 1, 0), at(i, 1, 0)], i % 2 ? '#7fb555' : '#8cc25e');
    for (let k = 1; k < levels.length; k++) {
      const [[a, b], [c, d]] = [levels[k - 1]!, levels[k]!];
      kit.face([at(i, a, b), at(i + 1, a, b), at(i + 1, c, d), at(i, c, d)], k === 1 ? '#5f8f48' : ['#8d7a86', '#76657a', '#69597a', '#584a6c'][(k + i) % 4]!);
    }
  }
  return stand;
};

const tree = (kit: Kit, stand: Stand, x: number, z: number, h: number, blossom: string): void => {
  kit.lathe(stand, [x, 0, z], [[0, h * 0.09], [h * 0.4, h * 0.05], [h * 0.62, h * 0.05]], 6, '#6e4a34');
  kit.lathe(stand, [x, h * 0.42, z], [[0, h * 0.12], [h * 0.12, h * 0.4], [h * 0.34, h * 0.44], [h * 0.52, h * 0.26], [h * 0.6, 0.1]], 8, '#4f8c4a', 0, 0.5);
  for (let i = 0; i < 9; i++) {
    const [a, y] = [i * 2.4, 0.1 + (i / 9) * 0.38];
    kit.lathe(stand, [x + Math.sin(a) * h * 0.4, h * (0.42 + y), z + Math.cos(a) * h * 0.4], [[0, 0.1], [h * 0.045, h * 0.055], [h * 0.09, 0.1]], 5, blossom, 0.5);
  }
};

const vrindavan: Place = {
  mood: DAWN,
  sun: new Vector3(0.5, 0.24, -0.83).normalize(),
  build: (scene, { track }, paints) => {
    const rng = createRng(108);
    const kit = new Kit();
    const flowers = new Kit();
    const falls = new Kit();
    const { meshes, lights } = common(scene, track, paints, kit, rng, ['#efe0c6', '#dcc6a4', '#c4783c']);

    // Flowers to fly through. Their petals open outwards, all the way round.
    hoops(track, (spot, i) => {
      const r = spot.half + 8;
      const N = 14;
      const p = (k: number, d: number, z: number): Vec3 => {
        const a = (k / N) * TURN;
        return from(spot, Math.sin(a) * d, Math.cos(a) * d * 0.88 + 4.6, z);
      };
      const pinks = i % 3 === 2 ? ['#d7fff4', '#74e8d4', '#22b8b0'] : PETAL;
      for (let k = 0; k < N; k++) {
        kit.face([p(k, r, -1), p(k + 1, r, -1), p(k + 1, r, 1), p(k, r, 1)], '#ffe9a8', 1);
        for (const z of [-1, 1]) kit.face([p(k, r, z), p(k + 1, r, z), p(k + 1, r + 1.3, z), p(k, r + 1.3, z)], GOLD, 0.3);
        kit.face([p(k, r + 1.3, -1), p(k + 1, r + 1.3, -1), p(k + 1, r + 1.3, 1), p(k, r + 1.3, 1)], GOLD, 0.2);
        const m = k + 0.5;
        flowers.face([p(k + 0.06, r + 1.2, 0), p(k + 0.94, r + 1.2, 0), p(m + 0.56, r + 5.5, 1.4), p(m - 0.56, r + 5.5, 1.4)], pinks[0]!, 0.3);
        flowers.face([p(m - 0.56, r + 5.5, 1.4), p(m + 0.56, r + 5.5, 1.4), p(m, r + 11.5, 4.6)], pinks[1]!, 0.35);
      }
    });

    // Posts with lamps, and marigolds strung between them.
    const EVERY = 44;
    for (let s = 90; s < track.length - 90; s += EVERY) {
      const [a, b] = [track.at(s), track.at(s + EVERY)];
      if (!isUp(a) || !isUp(b)) continue;
      for (const side of [-1, 1]) {
        const post = (spot: Spot, y: number): Vec3 => from(spot, side * (spot.half + 3.2), y, 0);
        kit.box(a, [side * (a.half + 3.2), -2, 0], [0.7, 11, 0.7], '#f3e2c4');
        kit.lathe({ ...a, position: post(a, 9) }, [0, 0, 0], [[0, 0.5], [0.6, 1.4], [1, 1.5]], 8, GOLD, 0.3);
        kit.lathe({ ...a, position: post(a, 10) }, [0, 0, 0], [[0, 0.7], [1.2, 0.8], [3, 0.05]], 5, '#ffd27a', 1);
        for (let k = 1; k < 12; k++) {
          const t = k / 12;
          const at = add(lerp(post(a, 8.4), post(b, 8.4), t), scale(a.up, -Math.sin(t * Math.PI) * 4.2));
          kit.box({ ...a, position: at }, [0, 0, 0], [1.05, 1.05, 1.05], k % 3 === 0 ? '#ffd83c' : '#ff8a1e', 0.35);
        }
      }
    }

    // In the middle of it all, one flower as big as a town.
    lotus(flowers, vec(0, CLOUDS + 130, 0), 430, 0.2);
    lotus(flowers, vec(0, CLOUDS + 190, 0), 230, 0.5, ['#fff6fa', '#ffc7dc', '#ff8fb8']);
    temple(kit, upright(vec(0, CLOUDS + 235, 0), 0.4), 120, '#fbe7d0');
    // Others further off, and small ones close by.
    for (const p of scatter(track, rng, 16, 70, 330, 170)) lotus(flowers, vec(p.x, p.y - 60 - rng() * 60, p.z), 38 + rng() * 50, rng() * TURN, rng() < 0.3 ? ['#eef6ff', '#a9c4ff', '#6c86ea'] : PETAL);
    for (let i = 0; i < 12; i++) {
      const [a, out] = [(i / 12) * TURN + rng() * 0.3, 1750 + rng() * 600];
      lotus(flowers, vec(Math.sin(a) * out, CLOUDS + 70 + rng() * 60, Math.cos(a) * out), 260 + rng() * 170, rng() * TURN);
    }

    // Islands with temples, trees, and cows.
    for (const [i, p] of scatter(track, rng, 15, 96, 260, 210).entries()) {
      const r = 46 + rng() * 38;
      const stand = island(kit, vec(p.x, p.y - 12 + rng() * 50, p.z), r, rng);
      if (i % 2 === 0) temple(kit, stand, r * 0.62, ['#f6d9b8', '#f3c9c0', '#fbeed8'][(i / 2) % 3]!);
      for (let k = 0; k < 7; k++) {
        const [a, d] = [(k / 7) * TURN + rng() * 0.5, r * (0.62 + rng() * 0.2)];
        const [x, z] = [Math.sin(a) * d, Math.cos(a) * d];
        if (rng() < 0.62) tree(kit, stand, x, z, 13 + rng() * 11, ['#ffc24a', '#ff9cc0', '#fff2a8'][k % 3]!);
        else for (const o of [-2.4, 2.4]) cow(kit, stand, x * 0.86 + o, z * 0.86);
      }
      // Water that falls all the way to the clouds.
      if (i % 3 === 0) {
        const [w, deep] = [5, stand.position.y - CLOUDS + 20];
        falls.face([from(stand, -w, 0.6, r * 0.9), from(stand, w, 0.6, r * 0.9), from(stand, w * 1.5, -deep, r * 1.16), from(stand, -w * 1.5, -deep, r * 1.16)], '#a8f4ff', 0.8, [-1, deep / 70, 1, deep / 70, 1, 0, -1, 0]);
      }
    }

    // Lamps that people have let go, rising and falling.
    const lamps = new Kit();
    for (let i = 0; i < 460; i++) {
      const spot = track.at(rng() * track.length);
      const at = add(spot.position, vec((rng() - 0.5) * 330, (rng() - 0.45) * 120, (rng() - 0.5) * 330));
      if (roomAt(track, at.x, at.z) < 8) continue;
      const stand = upright(at);
      const sway: [number, number] = [1.6 + rng() * 2, rng() * 60];
      lamps.box(stand, [0, 0, 0], [1.7, 0.5, 1.7], '#c8762c', 0.4, sway);
      lamps.box(stand, [0, 0.5, 0], [0.5, 1.3, 0.5], '#ffe28a', 1, sway);
    }

    const water = falls.build('race-falls', scene);
    water.hasVertexAlpha = true;
    water.material = paints.glow('pour', 0.7);
    const solid = paints.solid(0.12);
    return {
      meshes: [buildSea(scene, paints, 'clouds', CLOUDS), ...meshes, finish(scene, kit, 'race-built', solid), finish(scene, flowers, 'race-flowers', paints.solid(0.1)), finish(scene, lamps, 'race-lamps', paints.solid()), water],
      lights, tick: () => {},
    };
  },
};

/* ---------------------------------------------------------------- Grandstand -------------------------------------- */

const canyon: Place = {
  mood: {
    zenith: '#1a1540', middle: '#8a3f74', horizon: '#ffa673', sun: '#ffbe7a',
    rock: ['#6b2a34', '#a5452f', '#d06a42', '#eba36c'], left: '#ff2f86', right: '#22d8ff', haze: 1250,
  },
  // Low over the canyon, so that the cliffs throw long light.
  sun: new Vector3(-0.78, 0.2, 0.42).normalize(),
  build: (scene, { track, obstacles }, paints) => buildCanyon(scene, track, obstacles!.land, paints, 1066),
};

export const PLACES: Record<RacePlace, Place> = { canyon, forge, vrindavan };
