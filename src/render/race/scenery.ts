import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, add, clamp, normalize, scale, vec } from '../../sim/math';
import { createRng } from '../../sim/rng';
import { PAD, type Spot, type Track } from '../../sim/race/track';
import { Kit, type Stand, from, turned } from './kit';
import type { Mood, RacePaints } from './shaders';

const WALL = 2.6;
/** Metres of open ground beside the track before the cliffs begin. */
const VERGE = 34;
const CELL = 26;
/** How much wider than the track a tube is on each side, and how high. */
const TUBE = { wide: 4.5, high: 21 };
/** How far the land goes past the track. By then the haze has hidden it. */
const REACH = 1500;

const smooth = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Smooth bumps over a plane, 0 to 1. */
const bumps = (seed: number): ((x: number, z: number) => number) => {
  const rng = createRng(seed);
  const grid = Float32Array.from({ length: 4096 }, () => rng());
  const at = (x: number, z: number): number => grid[((z & 63) << 6) + (x & 63)]!;
  return (x, z) => {
    const [ix, iz] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [smooth(0, 1, x - ix), smooth(0, 1, z - iz)];
    const near = at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * u;
    return near + (at(ix, iz + 1) + (at(ix + 1, iz + 1) - at(ix, iz + 1)) * u - near) * v;
  };
};

const level = (spot: Spot): Stand => {
  const forward = normalize(vec(spot.forward.x, 0, spot.forward.z));
  return { position: spot.position, forward, up: vec(0, 1, 0), right: vec(forward.z, 0, -forward.x) };
};

/** The road and its walls. */
export const buildRoad = (scene: Scene, track: Track, paints: RacePaints): Mesh => {
  const { spots, gap } = track;
  const data = new VertexData();
  const [positions, normals, colours, uvs, indices]: number[][] = [[], [], [], [], []];
  const inTube = (s: number): number => (track.tubes.some((t) => s > t.from && s < t.to) ? 1 : 0);
  const strip = (point: (s: Spot, edge: number) => Vec3, normal: (s: Spot) => Vec3, across: (s: Spot, edge: number) => number, kind: (s: Spot) => [number, number, number]): void => {
    const first = positions!.length / 3;
    for (let i = 0; i <= spots.length; i++) {
      const spot = spots[i % spots.length]!;
      const [half, side, wall] = kind(spot);
      for (const edge of [0, 1]) {
        const p = point(spot, edge);
        const n = normal(spot);
        positions!.push(p.x, p.y, p.z);
        normals!.push(n.x, n.y, n.z);
        uvs!.push(across(spot, edge), i * gap);
        colours!.push(half, side, inTube(i * gap), wall);
      }
      if (i > 0) {
        const a = first + (i - 1) * 2;
        indices!.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  };
  // Split down the middle, so that the lean of the track stays smooth.
  for (const [l, r] of [[-1, 0], [0, 1]] as const) {
    const x = (s: Spot, edge: number): number => (edge ? r : l) * s.half;
    strip((s, e) => add(s.position, scale(s.right, x(s, e))), (s) => s.up, x, (s) => [s.half, 0, 0]);
  }
  for (const side of [-1, 1]) {
    const lean = 0.5;
    strip((s, e) => add(add(s.position, scale(s.right, side * (s.half + e * lean))), scale(s.up, e * WALL)), (s) => scale(s.right, -side), (_, e) => e, (s) => [s.half, side > 0 ? 1 : 0, 1]);
    // The top of the wall, and its back.
    strip((s, e) => add(add(s.position, scale(s.right, side * (s.half + lean + e * 0.9))), scale(s.up, WALL)), (s) => s.up, () => 0.7, (s) => [s.half, side > 0 ? 1 : 0, 1]);
    strip((s, e) => add(add(s.position, scale(s.right, side * (s.half + lean + 0.9))), scale(s.up, WALL - e * (WALL + 3.4))), (s) => scale(s.right, side), (_, e) => 0.72 - e * 0.7, (s) => [s.half, side > 0 ? 1 : 0, 1]);
  }
  strip((s, e) => add(add(s.position, scale(s.right, (e ? 1 : -1) * (s.half + 1.4))), scale(s.up, -3.4)), (s) => scale(s.up, -1), () => 0.1, (s) => [s.half, 0, 1]);
  Object.assign(data, { positions, normals, colors: colours, uvs, indices });
  const mesh = new Mesh('race-road', scene);
  data.applyToMesh(mesh);
  mesh.hasVertexAlpha = false;
  mesh.material = paints.track();
  return mesh;
};

export interface Land {
  mesh: Mesh;
  height(x: number, z: number): number;
}

/** Red cliffs, cut by the canyon that the track runs through. */
export const buildLand = (scene: Scene, track: Track, paints: RacePaints, seed: number): Land => {
  const noise = bumps(seed);
  const sparse = track.spots.filter((_, i) => i % 4 === 0).map((s, i) => ({ s, at: (i * 4 * track.gap) / track.length }));
  const nearest = (x: number, z: number): { away: number; right: number; spot: Spot; at: number } => {
    let best = sparse[0]!;
    let least = Infinity;
    for (const one of sparse) {
      const d = (one.s.position.x - x) ** 2 + (one.s.position.z - z) ** 2;
      if (d < least) [least, best] = [d, one];
    }
    const right = (x - best.s.position.x) * best.s.right.x + (z - best.s.position.z) * best.s.right.z;
    return { away: Math.sqrt(least) - best.s.half, right, spot: best.s, at: best.at };
  };
  // Inside a hill, the tube goes on a little past the rock at both ends.
  const buried = (at: number): number => Math.max(0, ...track.tubes.map(({ from: a, to: b }) => {
    const m = at * track.length;
    return smooth(a + 50, a + 75, m) * smooth(b - 50, b - 75, m);
  }));
  /** How much room there is at the start for people to sit. */
  const open = (at: number): number => Math.max(smooth(0.17, 0.12, at), smooth(0.93, 0.98, at));
  const shape = (x: number, z: number): { y: number; glow: number; right: number; bore: [number, number, number] } => {
    const { away, right, spot, at } = nearest(x, z);
    const n = noise(x / 330 + 9, z / 330);
    const fine = noise(x / 95, z / 95 + 20);
    const seats = open(at);
    const start = VERGE + fine * 26 + seats * 95;
    const steep = 45 + n * 60 + seats * 220;
    const top = 30 + smooth(0.25, 0.75, n) * 165 + fine * 26 - seats * 40;
    // Cliffs come in two steps, with a ledge between.
    const rise = smooth(start, start + steep * 0.45, away) * 0.55 + smooth(start + steep * 0.7, start + steep * 1.25, away) * 0.45;
    const far = smooth(500, 1200, away);
    const mesa = smooth(0.56, 0.6, noise(x / 420 + 40, z / 420 + 3)) * (150 + n * 120);
    const floor = Math.min(spot.position.y - 13, spot.position.y - 9 - Math.abs(spot.right.y) * spot.half) - fine * 7;
    let y = floor + (Math.max(20, top) - floor) * rise;
    y = y * (1 - far) + far * (noise(x / 160, z / 160) * 18 - 10 + mesa);
    const under = buried(at);
    if (under > 0) y += (spot.position.y + 74 + fine * 40 + n * 30 - y) * under * smooth(210, 60, away);
    const inTube = track.tubes.some((t) => at * track.length > t.from - 30 && at * track.length < t.to + 30);
    const bore: [number, number, number] = [right / (spot.half + TUBE.wide + 2), (y - spot.position.y - right * spot.right.y) / (TUBE.high + 3), inTube ? 1 : 0];
    return { y, glow: smooth(95, 8, away) * (1 - under), right: right > 0 ? 1 : 0, bore };
  };
  const xs = track.spots.map((s) => s.position.x);
  const zs = track.spots.map((s) => s.position.z);
  const [x0, z0] = [Math.min(...xs) - REACH, Math.min(...zs) - REACH];
  const [nx, nz] = [Math.ceil((Math.max(...xs) + REACH - x0) / CELL), Math.ceil((Math.max(...zs) + REACH - z0) / CELL)];
  const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
  const uvs = new Float32Array((nx + 1) * (nz + 1) * 2);
  const bores = new Float32Array((nx + 1) * (nz + 1) * 3);
  const indices: number[] = [];
  let i = 0;
  for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++, i++) {
    const [x, z] = [x0 + a * CELL, z0 + b * CELL];
    const { y, glow, right, bore } = shape(x, z);
    bores.set(bore, i * 3);
    positions.set([x, y, z], i * 3);
    uvs.set([glow, right], i * 2);
    if (a === nx || b === nz) continue;
    // Turning every other pair stops the squares from lining up.
    const [p, q, r, s] = [i, i + 1, i + nx + 1, i + nx + 2];
    if ((a + b) % 2) indices.push(p, q, r, q, s, r);
    else indices.push(p, q, s, p, s, r);
  }
  const mesh = new Mesh('race-land', scene);
  const data = new VertexData();
  Object.assign(data, { positions, uvs, indices: new Uint32Array(indices) });
  data.applyToMesh(mesh);
  mesh.setVerticesData('bore', bores, false, 3);
  mesh.material = paints.land();
  return { mesh, height: (x, z) => shape(x, z).y };
};

const CROWD = ['#e8504f', '#f0a04b', '#ffe45c', '#5ec8ff', '#f4efe2', '#b678ff', '#6fd38a', '#ff8fc0', '#3a4a7c', '#ffffff'];
const CONCRETE = '#a7867a';
const METAL = '#3c3a4c';

/** Tiers of people, under a roof with lights along it. */
const seats = (kit: Kit, crowd: Kit, track: Track, start: number, count: number, side: -1 | 1, rng: () => number, mood: Mood): void => {
  const BLOCK = 42;
  for (let b = 0; b < count; b++) {
    const stand = level(track.at(start + b * BLOCK));
    const out = track.at(start + b * BLOCK).half + 13;
    const x = (n: number): number => side * (out + n);
    kit.box(stand, [x(9), -16, 0], [21, 17, BLOCK - 3], CONCRETE);
    for (let row = 0; row < 7; row++) {
      const [n, y] = [row * 2.7, 1 + row * 1.7];
      kit.box(stand, [x(n), 0, 0], [2.7, y + 0.6, BLOCK - 3], row % 2 ? CONCRETE : '#8f6f66');
      for (let k = 0; k < 15; k++) {
        if (rng() < 0.24) continue;
        const [z, tall] = [(k - 7) * 2.55 + rng() * 0.8 - 0.4, 1.05 + rng() * 0.45];
        const hex = CROWD[Math.floor(rng() * CROWD.length)]!;
        const phase = rng() * 60;
        crowd.box(stand, [x(n), y + 0.6, z], [0.95, tall, 0.75], hex, 0.12, [0.55, phase]);
        crowd.box(stand, [x(n), y + 0.6 + tall, z], [0.55, 0.55, 0.55], ['#8d5a3c', '#e2b48c', '#5b3826', '#c98f64'][Math.floor(rng() * 4)]!, 0.08, [0.55, phase]);
      }
    }
    // The roof slopes back, and has a strip of light along the front.
    const [a, z] = [BLOCK / 2 - 0.4, 17.5];
    kit.face([from(stand, x(-4), 23, -a), from(stand, x(-4), 23, a), from(stand, x(21), z, a), from(stand, x(21), z, -a)], METAL);
    kit.box(stand, [x(-4), 22.6, 0], [0.5, 0.6, BLOCK - 1], side > 0 ? mood.right : mood.left, 1);
    kit.box(stand, [x(3), 21, 0], [0.5, 0.4, BLOCK - 8], '#ffdca8', 1);
    for (const end of [-1, 1]) kit.box(stand, [x(20.4), -10, end * (a - 0.6)], [0.9, 28, 0.9], METAL);
  }
};

/** The town of balconies behind the seats, climbing up the hill. */
const town = (kit: Kit, track: Track, land: Land, rng: () => number): void => {
  const walls = ['#c98468', '#b86f58', '#d79c78', '#a65e52', '#e0b08a'];
  for (let i = 0; i < 74; i++) {
    const spot = track.at(track.length * (0.955 + rng() * 0.16));
    const side = i % 3 === 0 ? 1 : -1;
    const stand = turned(level(spot), (rng() - 0.5) * 0.5);
    const out = side * (spot.half + 58 + rng() * 150);
    const at = from(stand, out, 0, 0);
    const base = land.height(at.x, at.z) - 8;
    const here: Stand = { ...stand, position: vec(at.x, base, at.z) };
    const [w, h, l] = [12 + rng() * 12, 22 + rng() * 34, 12 + rng() * 14];
    kit.box(here, [0, 0, 0], [w, h, l], walls[Math.floor(rng() * walls.length)]!);
    kit.box(here, [0, h, 0], [w + 1.4, 0.9, l + 1.4], '#6e3f3c');
    if (rng() < 0.4) kit.box(here, [w * 0.2, h, 0], [w * 0.4, 5 + rng() * 6, l * 0.4], walls[Math.floor(rng() * walls.length)]!);
    // Windows, and balconies, on the side that has the view.
    const face = -side;
    for (let y = 11; y < h - 3; y += 5.2) {
      kit.box(here, [(face * w) / 2 + face * 0.9, y - 0.7, 0], [1.8, 0.4, l * 0.86], '#6e3f3c');
      for (let k = -1; k <= 1; k++) if (rng() < 0.75) kit.box(here, [(face * w) / 2 + face * 0.05, y, k * l * 0.28], [0.3, 2.6, l * 0.15], rng() < 0.7 ? '#ffc46e' : '#ff8f5a', 0.9);
    }
  }
};

/** Frames that the track runs through, chevrons that point round the bends, and legs to hold it all up. */
const furniture = (kit: Kit, track: Track, land: Land, mood: Mood): void => {
  const { length, half } = { length: track.length, half: (s: number) => track.at(s).half };
  /** Just past a crest, where everybody is in the air, and an arch would be in the way. */
  const flownOver = (s: number): boolean => Array.from({ length: 27 }, (_, i) => track.at(s - 380 + i * 15).dip).some((dip) => dip < -1 / 600);
  const inTube = (s: number, slack = 30): boolean => track.tubes.some((t) => s > t.from - slack && s < t.to + slack);
  for (let s = 30; s < length; s += 62) {
    if (inTube(s, -60)) continue;
    const spot = track.at(s);
    const stand = level(spot);
    for (const side of [-1, 1]) {
      const p = from(stand, side * spot.half * 0.55, 0, 0);
      const ground = land.height(p.x, p.z) - 6;
      const top = spot.position.y + side * spot.right.y * spot.half * 0.55 - 3;
      if (top - ground > 3) kit.box({ ...stand, position: vec(p.x, ground, p.z) }, [0, 0, 0], [3.2, top - ground, 3.2], '#4d3a40');
    }
  }
  // Frames, tilted with the track.
  for (let s = 940, i = 0; s < length - 260; s += 236, i++) {
    if (inTube(s) || flownOver(s)) continue;
    const spot = track.at(s);
    const h = half(s);
    const tall = 15 + (i % 3) * 3;
    const hex = i % 2 ? mood.left : mood.right;
    for (const side of [-1, 1]) {
      kit.box(spot, [side * (h + 3.4), -5, 0], [2.4, tall + 5, 3], METAL);
      kit.box(spot, [side * (h + 2.1), 2.8, 0], [0.3, tall - 3.4, 0.9], hex, 1);
      kit.box(spot, [side * (h - 1.5), tall - 1.6, 0], [9, 1.4, 2.2], METAL);
    }
    kit.box(spot, [0, tall, 0], [h * 2 + 9.2, 2, 3], METAL);
    kit.box(spot, [0, tall - 0.4, 0], [h * 2 + 3, 0.35, 0.9], hex, 1);
  }
  // Chevrons on the outside of anything sharp.
  for (let s = 0; s < length; s += 27) {
    const spot = track.at(s);
    if (Math.abs(spot.bend) < 1 / 420 || inTube(s)) continue;
    const out = -Math.sign(spot.bend);
    const stand = turned(spot, out * -0.35);
    const [x, y, w] = [out * (spot.half + 3.2), 3.4, 4.2];
    kit.box(spot, [x, -4, 0.3], [0.7, 9, 0.7], METAL);
    kit.face([from(stand, x - w, y, 0), from(stand, x + w, y, 0), from(stand, x + w, y + 6, 0), from(stand, x - w, y + 6, 0)], '#15131f');
    // They point the way the track is about to go.
    const way = -out;
    for (const k of [-1.7, 0.7]) {
      const p = (a: number, b: number): Vec3 => from(stand, x + way * (k + a), y + 3 + b, -0.12);
      kit.face([p(-0.9, 2.3), p(0.6, 2.3), p(2, 0), p(0.5, 0)], '#ffd23f', 1);
      kit.face([p(-0.9, -2.3), p(0.6, -2.3), p(2, 0), p(0.5, 0)], '#ffd23f', 1);
    }
  }
};

/** A tube round the track, with rings of light. */
const tubes = (kit: Kit, track: Track, mood: Mood): void => {
  const SIDES = 14;
  const ring = (s: number, grow = 0): Vec3[] => {
    const spot = track.at(s);
    return Array.from({ length: SIDES + 1 }, (_, i) => {
      const angle = -0.32 + (i / SIDES) * (Math.PI + 0.64);
      return from(spot, Math.cos(angle) * (spot.half + TUBE.wide + grow), Math.sin(angle) * (TUBE.high + grow) + 1, 0);
    });
  };
  for (const { from: a, to: b } of track.tubes) {
    let last = ring(a);
    for (let s = a, i = 0; s < b; s += 12, i++) {
      const next = ring(Math.min(b, s + 12));
      for (let k = 0; k < SIDES; k++) kit.face([last[k]!, last[k + 1]!, next[k + 1]!, next[k]!], (k + i) % 2 ? '#2a2338' : '#332a44', 0.12);
      if (i % 4 === 0) {
        const [p, q] = [ring(s + 0.4, -0.5), ring(s + 2.2, -0.5)];
        for (let k = 0; k < SIDES; k++) kit.face([p[k]!, p[k + 1]!, q[k + 1]!, q[k]!], k < SIDES / 2 ? mood.right : mood.left, 1);
      }
      last = next;
    }
    // A thick collar at each end.
    for (const [s, way] of [[a, -1], [b, 1]] as const) {
      const [p, q, r, t] = [ring(s, -0.4), ring(s, 7), ring(s + way * 5, 7), ring(s + way * 5, -0.4)];
      for (let k = 0; k < SIDES; k++) {
        kit.face([p[k]!, p[k + 1]!, t[k + 1]!, t[k]!], '#ffd9a0', 1);
        kit.face([t[k]!, t[k + 1]!, r[k + 1]!, r[k]!], METAL);
        kit.face([q[k]!, q[k + 1]!, r[k + 1]!, r[k]!], METAL);
      }
    }
  }
};

/** Boards painted once and hung in several places. Each is a quarter of the picture. */
const BOARDS: [string, string, string, string][] = [
  ['#ffe45c', '#241a3a', 'THE GRANDSTAND CUP', 'Everybody else is already here'],
  ['#d8289a', '#fff4e4', 'LONG ODDS CASINO', 'You might.'],
  ['#38c8e8', '#10202c', 'MIND THE WALL', 'A message from the wall'],
  ['#f2f0e8', '#8a2c1d', 'KETTLE’S TEA', 'Still hot. Nobody knows how.'],
];

const boards = (scene: Scene, track: Track, paints: RacePaints): Mesh[] => {
  const picture = new DynamicTexture('race-boards', { width: 1024, height: 1024 }, scene, true);
  const ink = picture.getContext() as unknown as CanvasRenderingContext2D;
  BOARDS.forEach(([back, front, big, small], i) => {
    const y = i * 256;
    ink.fillStyle = back;
    ink.fillRect(0, y, 1024, 256);
    ink.strokeStyle = front;
    ink.lineWidth = 10;
    ink.strokeRect(14, y + 14, 996, 228);
    ink.fillStyle = front;
    ink.textAlign = 'center';
    ink.font = '600 124px "Barlow Condensed", "Arial Narrow", sans-serif';
    ink.fillText(big, 512, y + 138, 960);
    ink.font = '400 58px "Barlow Condensed", "Arial Narrow", sans-serif';
    ink.fillText(small, 512, y + 208, 940);
  });
  picture.update();
  const kit = new Kit();
  const legs = new Kit();
  const hang = (stand: Stand, x: number, y: number, z: number, wide: number, which: number): void => {
    const high = wide / 4;
    const [top, bottom] = [1 - which / 4, 1 - (which + 1) / 4];
    kit.face([from(stand, x - wide / 2, y, z), from(stand, x + wide / 2, y, z), from(stand, x + wide / 2, y + high, z), from(stand, x - wide / 2, y + high, z)], '#ffffff', 1, [0, bottom, 1, bottom, 1, top, 0, top]);
  };
  // Over the track, facing whoever is coming.
  for (const [share, which] of [[0.147, 2], [0.29, 1], [0.425, 3], [0.77, 0], [0.885, 1]] as const) {
    const spot = track.at(share * track.length);
    const wide = spot.half * 1.5;
    hang(spot, 0, 14, -0.4, wide, which);
    legs.box(spot, [0, 13.4, 0.3], [spot.half * 2 + 9, 1, 0.9], METAL);
    legs.box(spot, [0, 14 + wide / 4, 0.3], [wide + 1, 0.8, 0.9], METAL);
    for (const side of [-1, 1]) legs.box(spot, [side * (spot.half + 4), -5, 0.3], [1.6, 19.4, 1.6], METAL);
  }
  // Beside it, turned a little towards them.
  for (const [share, side, which] of [[0.185, -1, 3], [0.34, 1, 2], [0.5, 1, 0], [0.7, 1, 1], [0.815, 1, 2], [0.95, -1, 3]] as const) {
    const spot = track.at(share * track.length);
    const stand = turned(level(spot), side * -0.5);
    const x = side * (spot.half + 24);
    hang(stand, x, 3, 0, 34, which);
    for (const k of [-12, 12]) legs.box(stand, [x + k, -24, 0.6], [1.2, 35, 1], METAL);
  }
  const mesh = kit.build('race-boards', scene);
  mesh.hasVertexAlpha = false;
  mesh.material = paints.board(picture);
  const frames = legs.build('race-board-legs', scene);
  frames.material = paints.solid();
  return [mesh, frames];
};

/** The gantry over the start line, and its three lights. */
const gantry = (kit: Kit, track: Track): Vec3[] => {
  const spot = track.at(3);
  const { half } = spot;
  for (const side of [-1, 1]) {
    kit.box(spot, [side * (half + 5), -8, 0], [5, 34, 6], METAL);
    kit.box(spot, [side * (half + 2.3), 3, 0], [0.4, 18, 2.4], '#ffdca8', 1);
  }
  kit.box(spot, [0, 21, 0], [half * 2 + 15, 7, 6], METAL);
  // Two rows of chequers along the front.
  const wide = 2.2;
  const n = Math.floor((half * 2 + 10) / wide);
  for (let i = 0; i < n; i++) for (const row of [0, 1]) kit.box(spot, [(i - (n - 1) / 2) * wide, 21.3 + row * 4.2, -3], [wide, 2.1, 0.3], (i + row) % 2 ? '#f6f2ea' : '#121118', 0.35);
  kit.box(spot, [0, 16.4, -2], [17, 4.4, 1.6], '#0d0c12');
  return [-5, 0, 5].map((x) => from(spot, x, 18.6, -3.1));
};

/** A fat airship over the straight, watching. */
export const buildAirship = (scene: Scene, paints: RacePaints, mood: Mood): Mesh => {
  const kit = new Kit();
  const stand: Stand = { position: vec(), right: vec(1, 0, 0), up: vec(0, 1, 0), forward: vec(0, 0, 1) };
  kit.loft(stand, 0, [[-52, 2, 2, 0], [-44, 9, 8, 0], [-22, 15, 14, 0], [10, 17, 15, 0], [34, 12, 11, 0], [48, 4, 4, 0]], '#f0d9b8');
  kit.loft(stand, 0, [[-24, 15.6, 5, 0], [10, 17.6, 5.4, 0], [34, 12.6, 4, 0]], '#d8289a');
  kit.loft(stand, 0, [[-8, 3, 2.6, -17], [12, 3.6, 2.8, -17], [18, 2, 1.8, -16.6]], '#3a3650');
  kit.box(stand, [0, -17.4, 4], [7.4, 1.2, 14], '#ffd9a0', 1);
  for (const [x, y] of [[0, 11], [11, -5], [-11, -5]] as const) kit.box(stand, [x, y - 5, -43], [x ? 9 : 1.2, x ? 1.2 : 12, 12], '#d8289a');
  kit.box(stand, [0, 15, -10], [1, 1, 30], mood.left, 1);
  const mesh = kit.build('race-airship', scene);
  mesh.material = paints.solid();
  return mesh;
};

export interface Scenery {
  meshes: Mesh[];
  land: Land;
  /** Where the three lights over the start line are. */
  lights: Vec3[];
}

export const buildScenery = (scene: Scene, track: Track, paints: RacePaints, seed: number): Scenery => {
  const rng = createRng(seed);
  const { mood } = paints;
  const land = buildLand(scene, track, paints, seed);
  const kit = new Kit();
  const crowd = new Kit();
  seats(kit, crowd, track, -110, 9, 1, rng, mood);
  seats(kit, crowd, track, -26, 12, -1, rng, mood);
  // A few people who found a better view.
  seats(kit, crowd, track, track.length * 0.735, 3, 1, rng, mood);
  town(kit, track, land, rng);
  furniture(kit, track, land, mood);
  const lights = gantry(kit, track);
  const solid = paints.solid();
  const built = kit.build('race-built', scene);
  built.material = solid;
  const people = crowd.build('race-crowd', scene);
  people.material = solid;

  const inside = new Kit();
  tubes(inside, track, mood);
  const tube = inside.build('race-tubes', scene);
  tube.material = paints.solid(0.25);

  const strips = new Kit();
  for (const { at, x } of track.pads) {
    // Several short pieces follow the lean and the hills.
    const N = 5;
    for (let i = 0; i < N; i++) {
      const [a, b] = [track.at(at + (i / N) * PAD.length), track.at(at + ((i + 1) / N) * PAD.length)];
      const y = 0.12;
      strips.face([from(a, x - PAD.half, y, 0), from(a, x + PAD.half, y, 0), from(b, x + PAD.half, y, 0), from(b, x - PAD.half, y, 0)], '#4dffc3', 1, [-1, i / N, 1, i / N, 1, (i + 1) / N, -1, (i + 1) / N]);
    }
  }
  const pads = strips.build('race-pads', scene);
  pads.hasVertexAlpha = true;
  pads.material = paints.glow('pad');
  return { meshes: [land.mesh, buildRoad(scene, track, paints), built, people, tube, pads, ...boards(scene, track, paints)], land, lights };
};
