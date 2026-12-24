import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { type Vec3, add, vec } from '../../sim/math';
import { type Stand, level } from '../../sim/race/land';
import type { Spot } from '../../sim/race/track';
import { createRng } from '../../sim/rng';
import { Kit, from } from './kit';
import { type Place, type Rng, TURN, buildSea, common, finish, hoops, isUp, roomAt, scatter, upright } from './setting';

const WATER = -34;
const PAPER = ['#ffcf7a', '#ff9a4a', '#ff6f5a', '#ffe6b0'] as const;
const WOOD = '#5a4232';
const PLANK = '#7a5a40';
const WHITE = '#e8ecf4';
const RED = '#c8342c';

/** A paper lantern, round, with a light in it. */
const lantern = (kit: Kit, stand: Stand, x: number, y: number, z: number, s: number, hex: string): void => {
  kit.lathe(stand, [x, y, z], [[-s, s * 0.4], [-s * 0.5, s * 0.92], [0, s], [s * 0.5, s * 0.92], [s, s * 0.4]], 8, hex, 0.95);
  kit.lathe(stand, [x, y, z], [[s, s * 0.44], [s * 1.2, s * 0.44]], 8, '#3a2620');
  kit.lathe(stand, [x, y, z], [[-s * 1.2, s * 0.44], [-s, s * 0.44]], 8, '#3a2620');
};

/** Rock with grass on top, coming up out of the sea. Gives back the top of it. */
const islet = (kit: Kit, x: number, z: number, r: number, high: number, rng: Rng): Stand => {
  const stand = upright(vec(x, WATER - 12, z), rng() * TURN);
  kit.lathe(stand, [0, 0, 0], [[0, r * 1.25], [12, r * 1.12], [12 + high * 0.6, r * 1.02], [12 + high, r * 0.9]], 11, '#3c4458', 0, 0.35);
  kit.lathe(stand, [0, 12 + high, 0], [[0, r * 0.92], [r * 0.05, r * 0.8], [r * 0.07, 0.1]], 11, '#2f5a50', 0, 0.35);
  kit.lathe(stand, [0, 11.4, 0], [[0, r * 1.2], [0.6, r * 1.13]], 11, '#9fd8e8', 0.35);
  return { ...stand, position: vec(x, WATER + high, z) };
};

const lighthouse = (kit: Kit, stand: Stand, h: number): Vec3 => {
  const r = h * 0.11;
  for (let i = 0; i < 6; i++) {
    const [a, b] = [i / 6, (i + 1) / 6];
    kit.lathe(stand, [0, -2, 0], [[h * a, r * (1 - a * 0.42)], [h * b, r * (1 - b * 0.42)]], 14, i % 2 ? RED : WHITE, 0.05);
  }
  for (let i = 1; i < 6; i++) {
    const a = i * 1.7;
    const d = r * (1 - (i / 6) * 0.42) + 0.1;
    kit.box({ ...stand, position: from(stand, Math.sin(a) * d, h * (i / 6) - 5, Math.cos(a) * d) }, [0, 0, 0], [1.4, 2.6, 1.4], '#ffcf7a', 1);
  }
  kit.lathe(stand, [0, h - 2, 0], [[0, r * 0.6], [1.4, r * 0.95], [2.4, r * 0.95]], 14, '#23283a');
  kit.lathe(stand, [0, h + 0.4, 0], [[0, r * 0.5], [h * 0.09, r * 0.5]], 10, '#fff2c8', 1);
  kit.lathe(stand, [0, h + 0.4 + h * 0.09, 0], [[0, r * 0.75], [h * 0.05, r * 0.4], [h * 0.08, 0.1]], 14, RED);
  return from(stand, 0, h + h * 0.045, 0);
};

/** A house on legs, because the tide does come in, whatever they say. */
const stilts = (kit: Kit, x: number, z: number, rng: Rng): void => {
  const stand = upright(vec(x, WATER, z), rng() * TURN);
  const [w, l, y] = [9 + rng() * 5, 11 + rng() * 6, 9 + rng() * 5];
  for (const a of [-1, 1]) for (const b of [-1, 0, 1]) kit.box(stand, [a * w * 0.45, -10, b * l * 0.45], [0.9, y + 10, 0.9], WOOD);
  kit.box(stand, [0, y, 0], [w + 5, 0.8, l + 5], PLANK);
  kit.box(stand, [0, y + 0.8, 0], [w, 7, l], rng() < 0.5 ? '#6f4e44' : '#4a5a6e');
  for (const s of [-1, 1]) {
    kit.face([from(stand, s * (w * 0.5 + 2), y + 7, -l / 2 - 2), from(stand, s * (w * 0.5 + 2), y + 7, l / 2 + 2), from(stand, 0, y + 13.4, l / 2 + 2), from(stand, 0, y + 13.4, -l / 2 - 2)], '#2f3448');
    for (const k of [-0.25, 0.25]) kit.box(stand, [s * w * 0.505, y + 3, k * l], [0.3, 2.6, 2.4], '#ffc05c', 1);
    kit.box(stand, [0, y + 1, s * l * 0.505], [2.6, 5, 0.3], '#ff9a4a', 1);
    lantern(kit, stand, s * (w * 0.5 + 1.6), y + 5, l * 0.5 + 1.6, 1.1, PAPER[Math.floor(rng() * 4)]!);
  }
};

const boat = (kit: Kit, rng: Rng): void => {
  const stand = upright(vec());
  kit.loft(stand, 0, [[-7, 1.2, 1, 1.4], [-4, 2.3, 1.3, 0.8], [2, 2.4, 1.3, 0.8], [6, 1.1, 1, 1.5], [8, 0.2, 0.5, 2.3]], ['#2f6f7a', '#8a3a34', '#3d4f8a', '#7a6a3a'][Math.floor(rng() * 4)]!);
  kit.box(stand, [0, 1.6, -2.4], [2.6, 3, 3.4], '#d8cbb0');
  kit.box(stand, [0, 2.6, -0.6], [1.6, 1.3, 0.3], '#ffcf7a', 1);
  kit.box(stand, [0, 2, 2], [0.3, 9, 0.3], WOOD);
  lantern(kit, stand, 0, 10.4, 2, 1.5, PAPER[Math.floor(rng() * 4)]!);
};

/** Saltmere: one island with a town on it, a great many without, and a light on every one. */
export const lamps: Place = {
  mood: {
    zenith: '#050a24', middle: '#12305c', horizon: '#3f6f8f', sun: '#bcd4ff',
    rock: ['#1c2438', '#2f3a52', '#3f5a5a', '#4f7a68'], left: '#ffb45c', right: '#4ae0ff', haze: 1900,
    road: { colour: '#1a2434', marble: false }, heaven: 'dawn',
  },
  // The moon is the light here, so this is where it is.
  sun: new Vector3(-0.62, 0.42, 0.55).normalize(),
  build: (scene, { track }, paints) => {
    const rng = createRng(1883);
    const kit = new Kit();
    const { meshes, lights } = common(scene, track, paints, kit, rng, ['#6a7088', '#4a5270', '#23283a']);
    // Rings of lanterns.
    hoops(track, (spot: Spot, i) => {
      const [r, N] = [spot.half + 8, 12];
      const p = (k: number, d: number, z: number): Vec3 => from(spot, Math.sin((k / N) * TURN) * d, Math.cos((k / N) * TURN) * d * 0.88 + 4.8, z);
      for (let k = 0; k < N; k++) {
        for (const z of [-0.8, 0.8]) kit.face([p(k, r, z), p(k + 1, r, z), p(k + 1, r + 1.6, z), p(k, r + 1.6, z)], PLANK);
        kit.face([p(k, r, -0.8), p(k + 1, r, -0.8), p(k + 1, r, 0.8), p(k, r, 0.8)], i % 2 ? '#ffb45c' : '#4ae0ff', 1);
        lantern(kit, { ...spot, position: p(k, r + 3.8, 0) }, 0, 0, 0, 2.1, PAPER[(k + i) % 4]!);
      }
    });
    // It stands on posts, as long as there is only water underneath.
    for (let s = 60; s < track.length; s += 62) {
      const spot = track.at(s);
      if (!isUp(spot) || spot.position.y > 140) continue;
      if (track.spots.some(({ position: p, half }) => p.y < spot.position.y - 8 && Math.hypot(p.x - spot.position.x, p.z - spot.position.z) < half + 14)) continue;
      const flat = level(spot);
      for (const side of [-1, 1]) {
        const at = from(spot, side * spot.half * 0.7, -2, 0);
        kit.box({ ...flat, position: vec(at.x, WATER - 6, at.z) }, [0, 0, 0], [2.2, at.y - WATER + 6, 2.2], WOOD);
      }
      kit.box({ ...flat, position: vec(spot.position.x, spot.position.y - 12 - Math.abs(spot.right.y) * spot.half * 0.8, spot.position.z) }, [0, 0, 0], [spot.half * 1.5, 1.4, 1.6], PLANK);
      for (const side of [-1, 1]) {
        kit.box(spot, [side * (spot.half + 3), -2, 0], [0.5, 9, 0.5], WOOD);
        lantern(kit, spot, side * (spot.half + 3), 8, 0, 1.2, PAPER[Math.round(s / 62) % 4]!);
      }
    }
    // Wide ribbons of water, winding round where the track rolls over.
    const water = new Kit();
    let from_ = -1;
    for (let i = 0; i <= track.spots.length; i++) {
      const over = i < track.spots.length && track.spots[i]!.up.y < 0.4 && Math.abs(track.spots[i]!.forward.y) < 0.45;
      if (over && from_ < 0) from_ = i;
      if (over || from_ < 0) continue;
      const [a, b] = [track.at((from_ - 16) * track.gap), track.at((i + 16) * track.gap)];
      const long = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
      const mids = track.spots.slice(from_, i);
      from_ = -1;
      if (long < 300) continue;
      const mid = mids.reduce((sum, s) => sum + s.position.y, 0) / mids.length;
      const way = Math.atan2(b.position.x - a.position.x, b.position.z - a.position.z);
      const axis = upright(vec(a.position.x, mid - 14, a.position.z), way);
      const RIBBONS = 7;
      const STEPS = 34;
      for (let k = 0; k < RIBBONS; k++) for (let n = 0; n < STEPS; n++) {
        const p = (t: number, w: number): Vec3 => {
          const turn = (k / RIBBONS + t * 1.5 + w * 0.05) * TURN;
          const r = 82 + Math.cos(t * Math.PI * 2) * 16;
          return from(axis, Math.sin(turn) * r, Math.cos(turn) * r, t * long);
        };
        const [t, u] = [n / STEPS, (n + 1) / STEPS];
        water.face([p(t, -1), p(t, 1), p(u, 1), p(u, -1)], k % 2 ? '#1f8fb8' : '#38c8d8', 0.6, [-1, (t * long) / 60, 1, (t * long) / 60, 1, (u * long) / 60, -1, (u * long) / 60]);
      }
    }
    // Lighthouses, each on a rock of its own, with a beam going round.
    const beams = scatter(track, rng, 7, 85, 250, 420).map((p, i) => {
      const top = lighthouse(kit, islet(kit, p.x, p.z, 26 + rng() * 12, 12 + rng() * 14, rng), 74 + rng() * 60);
      const beam = new Kit();
      const stand = upright(vec());
      for (const way of [-1, 1]) for (const [x, y] of [[1, 0], [0, 1]] as const) {
        beam.face([from(stand, -x * 2, -y * 2, 0), from(stand, x * 2, y * 2, 0), from(stand, x * 24, y * 24, way * 420), from(stand, -x * 24, -y * 24, way * 420)], '#5a4e34', 0.35, [-1, 0, 1, 0, 1, 1, -1, 1]);
      }
      const mesh = beam.build('race-beam', scene);
      mesh.hasVertexAlpha = true;
      mesh.position.set(top.x, top.y, top.z);
      return { mesh, pace: (i % 2 ? 1 : -1) * (0.3 + rng() * 0.2), starts: rng() * TURN };
    });
    // Islands with palms and houses. The other islands get upset if you mention the big one.
    for (const [i, p] of scatter(track, rng, 24, 60, 330, 130).entries()) {
      const r = 18 + rng() * 26;
      const top = islet(kit, p.x, p.z, r, 5 + rng() * 14, rng);
      for (let k = 0; k < 5; k++) {
        const [a, d] = [(k / 5) * TURN + rng(), r * (0.3 + rng() * 0.35)];
        const h = 11 + rng() * 9;
        const [x, z] = [Math.sin(a) * d, Math.cos(a) * d];
        kit.lathe(top, [x, 0, z], [[0, 0.7], [h, 0.4]], 5, '#6a5440');
        for (let n = 0; n < 7; n++) {
          const t = (n / 7) * TURN;
          const [s, c] = [Math.sin(t), Math.cos(t)];
          const l = h * 0.46;
          kit.face([from(top, x, h, z), from(top, x + s * l * 0.55 + c * 0.9, h + l * 0.16, z + c * l * 0.55 - s * 0.9), from(top, x + s * l, h - l * 0.34, z + c * l), from(top, x + s * l * 0.55 - c * 0.9, h + l * 0.16, z + c * l * 0.55 + s * 0.9)], n % 2 ? '#2f6a56' : '#3a7a60');
        }
      }
      for (let k = 0; k < 3 + (i % 3); k++) {
        const [a, d] = [rng() * TURN, r * 1.2 + 14 + rng() * 26];
        const [x, z] = [p.x + Math.sin(a) * d, p.z + Math.cos(a) * d];
        if (roomAt(track, x, z) > 20) stilts(kit, x, z, rng);
      }
    }
    // The pier, with the light at the end of it.
    const start = level(track.at(20));
    const pier = { ...start, position: vec(start.position.x, WATER, start.position.z) };
    const out = -(track.at(20).half + 60);
    kit.box(pier, [out, 10, 60], [12, 1, 300], PLANK);
    for (let z = -80; z <= 200; z += 20) for (const x of [-5, 5]) {
      kit.box(pier, [out + x, -8, z], [1, 22, 1], WOOD);
      lantern(kit, pier, out + x, 15, z, 1.1, PAPER[Math.abs(z / 20) % 4]!);
    }
    const end = from(pier, out, 0, 246);
    lighthouse(kit, islet(kit, end.x, end.z, 30, 11, rng), 58);
    // Forty boats, on their way home.
    const boats = scatter(track, rng, 40, 26, 280, 46).map((p) => {
      const own = new Kit();
      boat(own, rng);
      return { mesh: finish(scene, own, 'race-boat', paints.solid(0.1)), at: vec(p.x, WATER + 0.4, p.z), starts: rng() * 60, turn: rng() * TURN };
    });
    // Fish. They only jump when Tui has looked away.
    const fish = Array.from({ length: 14 }, (_, i) => {
      const own = new Kit();
      own.loft(upright(vec()), 0, [[-2.6, 0.1, 1.3, 0], [-1.6, 0.2, 0.3, 0], [0, 0.6, 0.9, 0], [1.6, 0.5, 0.7, 0], [2.4, 0.1, 0.2, 0]], i % 3 ? '#7fe8ff' : '#ffd27a', 0.8);
      const spot = level(track.at(track.length * ((i + 0.4) / 14)));
      const side = i % 2 ? 1 : -1;
      const at = from(spot, side * (track.at(0).half + 24 + rng() * 30), 0, 0);
      const mesh = finish(scene, own, 'race-fish', paints.solid(0.4));
      mesh.scaling.setAll(2.2);
      return { mesh, at, turn: rng() * TURN, starts: rng() * 9, clear: roomAt(track, at.x, at.z) > 12 };
    });
    // Lanterns that people have let go, for whoever is not back yet.
    const floating = new Kit();
    for (let i = 0; i < 420; i++) {
      const spot = track.at(rng() * track.length);
      const at = add(vec(spot.position.x, WATER + 10 + rng() * 210, spot.position.z), vec((rng() - 0.5) * 460, 0, (rng() - 0.5) * 460));
      if (roomAt(track, at.x, at.z) < 9) continue;
      const s = 1.1 + rng() * 1.3;
      const sway: [number, number] = [2 + rng() * 4, rng() * 60];
      floating.box(upright(at, rng() * TURN), [0, 0, 0], [s, s * 1.5, s], PAPER[i % 4]!, 0.95, sway);
    }
    const spouts = water.build('race-spout', scene);
    spouts.hasVertexAlpha = true;
    spouts.material = paints.glow('pour', 0.5);
    const light = paints.glow('flame', 0.55);
    for (const { mesh } of beams) mesh.material = light;
    return {
      meshes: [buildSea(scene, paints, 'water', WATER), ...meshes, finish(scene, kit, 'race-built', paints.solid(0.14)), finish(scene, floating, 'race-floating', paints.solid()), spouts, ...beams.map((b) => b.mesh), ...boats.map((b) => b.mesh), ...fish.map((f) => f.mesh)],
      lights,
      tick: (time) => {
        for (const { mesh, pace, starts } of beams) mesh.rotation.y = starts + time * pace;
        for (const { mesh, at, starts, turn } of boats) {
          mesh.position.set(at.x, at.y + Math.sin(time * 0.9 + starts) * 0.7, at.z);
          mesh.rotation.set(Math.sin(time * 0.7 + starts) * 0.05, turn, Math.sin(time * 1.1 + starts * 2) * 0.07);
        }
        for (const { mesh, at, turn, starts, clear } of fish) {
          const t = ((time + starts) % 5) / 1.7;
          mesh.isVisible = clear && t < 1;
          mesh.position.set(at.x + Math.sin(turn) * (t - 0.5) * 26, WATER - 3 + Math.sin(t * Math.PI) * 20, at.z + Math.cos(turn) * (t - 0.5) * 26);
          mesh.rotation.set((t - 0.5) * 2.2, turn, 0);
        }
      },
    };
  },
};
