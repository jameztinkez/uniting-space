import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { type Vec3, add, lerp, scale, vec } from '../../sim/math';
import type { Stand } from '../../sim/race/land';
import type { Spot } from '../../sim/race/track';
import { TEACUP } from '../../sim/race/tracks';
import { createRng } from '../../sim/rng';
import { Kit, from } from './kit';
import { type Place, type Rng, TURN, buildSea, common, finish, hoops, isUp, roomAt, scatter, upright } from './setting';

const CLOUDS = -210;
const CHINA = '#d3dbe8';
const BLUE = '#2a5cb8';
const PALE = '#8fb0e0';
const GOLD = '#e8b84a';
const TEA = '#b8692a';
const SWEETS = ['#ff9cc0', '#ffd87a', '#9fe0c8', '#b9a8f0', '#ff9a7a'] as const;

/** A tube bent through an arc, round the middle of `stand`, in its own right and up. Angles are in turns, from straight up, going right. */
const bent = (kit: Kit, stand: Stand, r: number, tall: number, thick: number, a: number, b: number, hex: string, glow = 0, steps = 16): void => {
  const SIDES = 8;
  const p = (i: number, k: number): Vec3 => {
    const [t, u] = [(a + ((b - a) * i) / steps) * TURN, (k / SIDES) * TURN];
    const d = 1 + (Math.cos(u) * thick) / r;
    return from(stand, Math.sin(t) * r * d, Math.cos(t) * r * tall * d, Math.sin(u) * thick);
  };
  for (let i = 0; i < steps; i++) for (let k = 0; k < SIDES; k++) kit.face([p(i, k), p(i + 1, k), p(i + 1, k + 1), p(i, k + 1)], hex, glow);
};

/** Flowers painted round something, `r` out and `y` up. */
const painted = (kit: Kit, stand: Stand, r: number, y: number, size: number, count: number, slope = 0): void => {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TURN;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (x: number, up: number): Vec3 => from(stand, s * (r + up * slope) + c * x, y + up, c * (r + up * slope) - s * x);
    for (let k = 0; k < 6; k++) {
      const t = (k / 6) * TURN;
      const [u, v] = [Math.sin(t), Math.cos(t)];
      kit.face([p(0, 0), p((u + v * 0.42) * size * 0.6, (v - u * 0.42) * size * 0.6), p(u * size, v * size), p((u - v * 0.42) * size * 0.6, (v + u * 0.42) * size * 0.6)], i % 2 ? BLUE : '#4a7cd0');
    }
    kit.face(Array.from({ length: 7 }, (_, k) => p(Math.sin((k / 7) * TURN) * size * 0.22, Math.cos((k / 7) * TURN) * size * 0.22)), GOLD, 0.3);
  }
};

/** A cup, a saucer, and something hot in it. `handle` is which way the handle points. */
const cup = (kit: Kit, steam: Kit, stand: Stand, s: number, handle: number, flowers: number): void => {
  const sides = s > 100 ? 40 : 18;
  kit.lathe(stand, [0, -s * 0.34, 0], [[0, s * 0.7], [s * 0.05, s * 1.1], [s * 0.18, s * 1.9], [s * 0.2, s * 1.92], [s * 0.1, s * 1.1], [s * 0.1, s * 0.3]], sides, CHINA);
  kit.lathe(stand, [0, -s * 0.34, 0], [[s * 0.165, s * 1.8], [s * 0.196, s * 1.925], [s * 0.208, s * 1.925]], sides, BLUE);
  kit.lathe(stand, [0, -s * 0.26, 0], [[0, s * 0.5], [s * 0.06, s * 0.46], [s * 0.1, s * 0.56], [s * 0.3, s * 0.78], [s * 0.7, s * 0.92], [s * 1.22, s]], sides, CHINA);
  kit.lathe(stand, [0, -s * 0.26, 0], [[s * 1.22, s], [s * 1.24, s * 0.985], [s * 1.22, s * 0.965], [s * 0.6, s * 0.86]], sides, CHINA);
  for (const [y, w, r] of [[1.12, 0.06, 0.988], [0.36, 0.035, 0.815]] as const) kit.lathe(stand, [0, -s * 0.26, 0], [[s * y, s * r], [s * (y + w), s * (r + w * 0.2)]], sides, BLUE);
  kit.lathe(stand, [0, -s * 0.26, 0], [[s * 1.19, s * 1.004], [s * 1.225, s * 1.01]], sides, GOLD, 0.4);
  painted(kit, stand, s * 0.926, s * 0.48, s * 0.17, flowers, 0.14);
  kit.lathe(stand, [0, s * 0.82, 0], [[0, s * 0.95], [0.01, 0.1]], sides, TEA, 0.25);
  // The handle, in the plane that points away from the middle.
  const [c, d] = [Math.cos(handle), Math.sin(handle)];
  const out = from(stand, d * s * 1.24, s * 0.36, c * s * 1.24);
  bent(kit, { position: out, right: vec(d, 0, c), up: vec(0, 1, 0), forward: vec(c, 0, -d) }, s * 0.4, 1.12, s * 0.055, -0.13, 0.62, CHINA, 0, 20);
  for (let i = 0; i < 3; i++) {
    const [a, r, h] = [i * 2.1 + 0.6, s * 0.4, s * (1 + i * 0.3)];
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    const w = s * 0.17;
    for (const [u, v] of [[1, 0], [0, 1]] as const) {
      steam.face([from(stand, x - u * w, s * 0.8 + h, z - v * w), from(stand, x + u * w, s * 0.8 + h, z + v * w), from(stand, x + u * w * 0.5, s * 0.8, z + v * w * 0.5), from(stand, x - u * w * 0.5, s * 0.8, z - v * w * 0.5)], '#c8d4e8', 0.5, [-1, 0, 1, 0, 1, h / (s * 0.6), -1, h / (s * 0.6)]);
    }
  }
};

/** Leaning over, and always pouring. */
const teapot = (kit: Kit, pours: Kit, at: Vec3, s: number, turn: number, hex: string): void => {
  const [c, d] = [Math.cos(turn), Math.sin(turn)];
  const LEAN = 0.42;
  const [lc, ls] = [Math.cos(LEAN), Math.sin(LEAN)];
  // It leans towards its own forward, which is where the spout is.
  const stand: Stand = { position: at, right: vec(c, 0, -d), up: vec(d * ls, lc, c * ls), forward: vec(d * lc, -ls, c * lc) };
  kit.lathe(stand, [0, 0, 0], [[0, s * 0.5], [s * 0.05, s * 0.6], [s * 0.4, s], [s * 0.85, s * 0.96], [s * 1.25, s * 0.5]], 18, hex);
  kit.lathe(stand, [0, s * 1.25, 0], [[0, s * 0.54], [s * 0.05, s * 0.54], [s * 0.2, s * 0.2], [s * 0.26, s * 0.08]], 14, CHINA);
  kit.lathe(stand, [0, s * 1.5, 0], [[0, s * 0.06], [s * 0.09, s * 0.14], [s * 0.2, s * 0.04]], 8, GOLD, 0.4);
  kit.lathe(stand, [0, 0, 0], [[s * 0.52, s * 1.005], [s * 0.6, s * 1.015], [s * 0.68, s * 1.005]], 18, BLUE);
  painted(kit, stand, s * 0.97, s * 0.3, s * 0.14, 12);
  // The spout: rings along a curve.
  const rings = [[0.8, 0.4, 0.24], [1.15, 0.5, 0.17], [1.36, 0.85, 0.12], [1.6, 1.12, 0.1]] as const;
  const ring = ([z, y, r]: readonly [number, number, number], k: number): Vec3 => from(stand, Math.cos((k / 8) * TURN) * r * s, (y + Math.sin((k / 8) * TURN) * r * 0.8) * s, (z - Math.sin((k / 8) * TURN) * r * 0.6) * s);
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < 8; k++) kit.face([ring(rings[i - 1]!, k), ring(rings[i - 1]!, k + 1), ring(rings[i]!, k + 1), ring(rings[i]!, k)], hex);
  bent(kit, { position: from(stand, 0, s * 0.68, -s * 0.98), right: scale(stand.forward, -1), up: stand.up, forward: stand.right }, s * 0.42, 1, s * 0.07, -0.05, 0.55, hex, 0, 12);
  const lip = from(stand, 0, s * 1.1, s * 1.62);
  const drop = lip.y - CLOUDS + 10;
  const w = s * 0.09;
  for (const [u, v] of [[c, -d], [d, c]] as const) {
    pours.face([vec(lip.x - u * w, lip.y, lip.z - v * w), vec(lip.x + u * w, lip.y, lip.z + v * w), vec(lip.x + u * w * 0.8 + d * s * 0.6, lip.y - drop, lip.z + v * w * 0.8 + c * s * 0.6), vec(lip.x - u * w * 0.8 + d * s * 0.6, lip.y - drop, lip.z - v * w * 0.8 + c * s * 0.6)], '#c8742a', 0.8, [-1, drop / 60, 1, drop / 60, 1, 0, -1, 0]);
  }
};

const balloon = (kit: Kit, at: Vec3, s: number, rng: Rng): void => {
  const stand = upright(at, rng() * TURN);
  const [one, two] = [SWEETS[Math.floor(rng() * 5)]!, rng() < 0.5 ? CHINA : SWEETS[Math.floor(rng() * 5)]!];
  const N = 14;
  const rings = [[0, 0.16], [0.35, 0.5], [0.8, 0.88], [1.25, 1], [1.7, 0.82], [1.98, 0.4], [2.06, 0.02]] as const;
  for (let i = 0; i < N; i++) for (let k = 1; k < rings.length; k++) {
    const p = (j: number, m: number): Vec3 => {
      const [y, r] = rings[j]!;
      return from(stand, Math.sin((m / N) * TURN) * r * s, y * s, Math.cos((m / N) * TURN) * r * s);
    };
    kit.face([p(k - 1, i), p(k - 1, i + 1), p(k, i + 1), p(k, i)], i % 2 ? one : two, 0.12);
  }
  kit.box(stand, [0, -s * 0.62, 0], [s * 0.34, s * 0.26, s * 0.34], '#a8743c');
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box(stand, [x * s * 0.15, -s * 0.4, z * s * 0.15], [0.35, s * 0.44, 0.35], '#7a5230');
  kit.lathe(stand, [0, -s * 0.2, 0], [[0, s * 0.03], [s * 0.1, s * 0.06], [s * 0.24, 0.05]], 6, '#ffc04a', 1);
};

/** A plate in the sky with cakes on it, or a mountain top. People live on both. */
const cakes = (kit: Kit, at: Vec3, r: number, rng: Rng): void => {
  const stand = upright(at, rng() * TURN);
  kit.lathe(stand, [0, 0, 0], [[-r * 0.16, r * 0.4], [-r * 0.1, r * 0.6], [0, r], [r * 0.03, r], [0, r * 0.7]], 20, CHINA);
  kit.lathe(stand, [0, 0, 0], [[r * 0.004, r * 0.92], [r * 0.034, r * 1.004]], 20, PALE);
  kit.lathe(stand, [0, 0, 0], [[0, r * 0.7], [0.01, 0.1]], 20, CHINA);
  // A stem underneath, for the whole stand to be picked up by.
  kit.lathe(stand, [0, -r * 0.16, 0], [[0, r * 0.1], [-r * 0.5, r * 0.05], [-r * 0.6, r * 0.12], [-r * 0.72, 0.1]], 8, GOLD, 0.3);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TURN;
    const [x, z] = [Math.sin(a) * r * 0.46, Math.cos(a) * r * 0.46];
    const c = r * 0.19;
    const icing = SWEETS[Math.floor(rng() * 5)]!;
    if (i % 2) {
      // A cupcake, with a cherry.
      kit.lathe(stand, [x, 0, z], [[0, c * 0.6], [c * 0.8, c * 0.9]], 10, '#d89a5a', 0, 0.5);
      kit.lathe(stand, [x, c * 0.8, z], [[0, c], [c * 0.4, c * 0.9], [c * 0.45, c * 0.72], [c * 0.8, c * 0.56], [c * 0.85, c * 0.4], [c * 1.2, 0.05]], 10, icing, 0.12);
      kit.lathe(stand, [x, c * 1.85, z], [[0, c * 0.12], [c * 0.16, c * 0.2], [c * 0.34, 0.05]], 7, '#e0243c', 0.3);
    } else {
      // Two shells with cream in between.
      for (const [y, up] of [[0.02, 1], [0.62, 1]] as const) kit.lathe(stand, [x, c * y, z], [[0, c * 0.86], [c * 0.2 * up, c * 0.96], [c * 0.4, c * 0.8]], 12, icing, 0.1);
      kit.lathe(stand, [x, c * 0.42, z], [[0, c * 0.8], [c * 0.2, c * 0.8]], 12, '#fff6e4', 0.1);
    }
  }
  kit.lathe(stand, [0, 0, 0], [[0, r * 0.2], [r * 0.24, r * 0.2]], 12, '#8a4a2c');
  kit.lathe(stand, [0, r * 0.24, 0], [[-r * 0.05, r * 0.205], [0, r * 0.215], [r * 0.04, r * 0.19], [r * 0.05, 0.05]], 12, SWEETS[0], 0.1);
};

/** Cirrus: somebody ordered a cup, and didn't read the size. */
export const teatime: Place = {
  mood: {
    zenith: '#2f62c4', middle: '#86aee6', horizon: '#f6c6d2', sun: '#f2d2a6',
    rock: ['#7a86a8', '#a4b0cc', '#dfe6f4', '#ffffff'], left: '#ff7ab0', right: '#3cc8ff', haze: 2500,
    road: { colour: '#7e8cab', marble: true }, heaven: 'day',
  },
  sun: new Vector3(-0.62, 0.5, -0.6).normalize(),
  build: (scene, { track }, paints) => {
    const rng = createRng(1530);
    const kit = new Kit();
    const pours = new Kit();
    const steam = new Kit();
    const { meshes, lights } = common(scene, track, paints, kit, rng, ['#c3cde0', '#a3b6d8', BLUE]);
    // The one with the track round it. Its handle has the track running through it, twice.
    cup(kit, steam, upright(vec(TEACUP.x, 58, TEACUP.z)), 232, Math.PI / 2, 14);
    // Iced doughnuts to fly through.
    hoops(track, (spot: Spot, i) => {
      const r = spot.half + 9;
      const [N, SIDES] = [16, 8];
      const thick = 3.4;
      const p = (a: number, b: number, t = thick): Vec3 => {
        const [u, v] = [(a / N) * TURN, (b / SIDES) * TURN];
        const d = r + t + Math.cos(v) * t;
        return from(spot, Math.sin(u) * d, Math.cos(u) * d * 0.88 + 4.8, Math.sin(v) * t);
      };
      const icing = SWEETS[i % 5]!;
      for (let a = 0; a < N; a++) for (let b = 0; b < SIDES; b++) kit.face([p(a, b), p(a + 1, b), p(a + 1, b + 1), p(a, b + 1)], b >= 4 ? icing : '#d8964e', b >= 4 ? 0.3 : 0.05);
      for (let k = 0; k < 44; k++) kit.box({ ...spot, position: p(rng() * N, 4.6 + rng() * 2.8, thick * 1.04) }, [0, 0, 0], [0.35 + rng() * 0.9, 0.35, 0.35 + rng() * 0.6], SWEETS[(i + 1 + k) % 5]!, 0.6);
    });
    // Flags on strings, all the way along where it is the right way up.
    const EVERY = 46;
    for (let s = 90; s < track.length - 90; s += EVERY) {
      const [a, b] = [track.at(s), track.at(s + EVERY)];
      if (!isUp(a) || !isUp(b)) continue;
      for (const side of [-1, 1]) {
        const post = (spot: Spot, y: number): Vec3 => from(spot, side * (spot.half + 3.2), y, 0);
        kit.box(a, [side * (a.half + 3.2), -2, 0], [0.7, 10.6, 0.7], CHINA);
        kit.lathe({ ...a, position: post(a, 8.6) }, [0, 0, 0], [[0, 0.3], [0.6, 0.9], [1.4, 0.1]], 6, GOLD, 0.4);
        const along = (t: number): Vec3 => add(lerp(post(a, 8.2), post(b, 8.2), t), scale(a.up, -Math.sin(t * Math.PI) * 2.8));
        for (let k = 0; k < 8; k++) {
          const [l, r] = [along((k + 0.12) / 8), along((k + 0.88) / 8)];
          kit.face([l, r, add(scale(add(l, r), 0.5), scale(a.up, -3.1))], SWEETS[(k + Math.round(s / EVERY)) % 5]!, 0.3);
        }
      }
    }
    const apart = (p: Vec3): boolean => Math.hypot(p.x - TEACUP.x, p.z - TEACUP.z) > 640;
    for (const [i, p] of scatter(track, rng, 9, 95, 300, 330).filter(apart).entries()) teapot(kit, pours, vec(p.x, p.y - 20 + rng() * 60, p.z), 34 + rng() * 26, rng() * TURN, i % 3 === 0 ? CHINA : i % 3 === 1 ? '#cfe0f8' : '#ffd4de');
    for (const p of scatter(track, rng, 13, 90, 260, 210).filter(apart)) cakes(kit, vec(p.x, p.y - 40 + rng() * 50, p.z), 40 + rng() * 34, rng);
    for (const p of scatter(track, rng, 16, 60, 280, 150).filter(apart)) cup(kit, steam, upright(vec(p.x, p.y - 34 + rng() * 60, p.z), rng() * TURN), 13 + rng() * 17, rng() * TURN, 9);
    // Mountain tops, poking through.
    for (let i = 0; i < 26; i++) {
      const [a, out] = [rng() * TURN, 1500 + rng() * 1300];
      const stand = upright(vec(Math.sin(a) * out, CLOUDS - 40, Math.cos(a) * out), rng() * TURN);
      const h = 260 + rng() * 420;
      // The track goes a long way out, and nobody wants to fly through the inside of one.
      if (roomAt(track, stand.position.x, stand.position.z) < h * 0.72 + 60) continue;
      kit.lathe(stand, [0, 0, 0], [[0, h * 0.72], [h * 0.4, h * 0.42], [h * 0.62, h * 0.24]], 9, '#8494bc', 0, 0.4);
      kit.lathe(stand, [0, h * 0.62, 0], [[0, h * 0.245], [h * 0.2, h * 0.12], [h * 0.38, 0.1]], 9, '#ffffff', 0.05, 0.4);
    }
    // Balloons that bob about, each on its own.
    const balloons = scatter(track, rng, 22, 55, 330, 120).map((p) => {
      const own = new Kit();
      balloon(own, vec(), 17 + rng() * 14, rng);
      const mesh = finish(scene, own, 'race-balloon', paints.solid(0.1));
      return { mesh, at: vec(p.x, p.y + rng() * 130 - 20, p.z), starts: rng() * 60 };
    });
    // Sugar, in the air. It gets everywhere.
    const sugar = new Kit();
    for (let i = 0; i < 620; i++) {
      const at = add(track.at(rng() * track.length).position, vec((rng() - 0.5) * 240, (rng() - 0.4) * 90, (rng() - 0.5) * 240));
      if (roomAt(track, at.x, at.z) < 5) continue;
      const size = 0.4 + rng() * 0.7;
      sugar.box(upright(at, rng() * TURN), [0, 0, 0], [size, size, size], '#ffffff', 0.6, [2 + rng() * 4, rng() * 60]);
    }
    const streams = pours.build('race-pours', scene);
    streams.hasVertexAlpha = true;
    streams.material = paints.glow('pour', 0.8);
    const mist = steam.build('race-steam', scene);
    mist.hasVertexAlpha = true;
    mist.material = paints.glow('pour', 0.045);
    return {
      meshes: [buildSea(scene, paints, 'clouds', CLOUDS), ...meshes, finish(scene, kit, 'race-built', paints.solid(0.2)), finish(scene, sugar, 'race-sugar', paints.solid()), streams, mist, ...balloons.map((b) => b.mesh)],
      lights,
      tick: (time) => balloons.forEach(({ mesh, at, starts }) => {
        mesh.position.set(at.x + Math.sin(time * 0.11 + starts) * 14, at.y + Math.sin(time * 0.35 + starts * 3) * 5, at.z + Math.cos(time * 0.09 + starts) * 14);
        mesh.rotation.y = time * 0.06 + starts;
      }),
    };
  },
};
